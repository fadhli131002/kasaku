import { FastifyInstance } from 'fastify';
import { CategoryKind, GoalStatus, GoalType, Prisma, TransactionKind } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { calculateGoalMetrics, calculateMortgageSimulation } from '../lib/financeMath.js';
import { formatDateOnly, getTodayWibString, parseDateOnly } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createGoalSchema = z.object({
  type: z.enum(['general', 'emergency', 'house']),
  name: z.string().trim().min(1, 'Nama target wajib diisi.').max(80),
  targetAmount: z.number().int().positive('Nominal target harus lebih dari 0.'),
  targetDate: z.string().regex(dateRegex).nullable().optional(),
  sourceWalletId: z.string().min(1).nullable().optional(),
  mortgageParams: z
    .object({
      housePrice: z.number().int().positive(),
      downPaymentPercent: z.number().min(0).max(90),
      tenorYears: z.number().int().min(1).max(35),
      annualInterestRate: z.number().min(0).max(30),
    })
    .nullable()
    .optional(),
});

const updateGoalSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  targetAmount: z.number().int().positive().optional(),
  targetDate: z.string().regex(dateRegex).nullable().optional(),
  sourceWalletId: z.string().min(1).nullable().optional(),
  status: z.enum(['active', 'paused', 'completed', 'archived']).optional(),
  mortgageParams: z
    .object({
      housePrice: z.number().int().positive(),
      downPaymentPercent: z.number().min(0).max(90),
      tenorYears: z.number().int().min(1).max(35),
      annualInterestRate: z.number().min(0).max(30),
    })
    .nullable()
    .optional(),
});

const addContributionSchema = z.object({
  amount: z.number().int().positive('Nominal setoran harus lebih dari 0.'),
  contributedOn: z.string().regex(dateRegex).optional(),
  linkWalletTransaction: z.boolean().default(false),
  walletId: z.string().min(1).optional(),
});

const mortgageSimSchema = z.object({
  housePrice: z.number().int().positive('Harga rumah harus lebih dari 0.'),
  downPaymentPercent: z.number().min(0).max(90),
  tenorYears: z.number().int().min(1).max(35),
  annualInterestRate: z.number().min(0).max(30),
});

export async function goalRoutes(app: FastifyInstance) {
  app.get('/goals', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        includeArchived: z.enum(['true', 'false']).optional(),
      })
      .parse(request.query);

    const userId = request.user!.id;
    const includeArchived = query.includeArchived === 'true';
    const todayWib = getTodayWibString();

    const ninetyDaysAgo = new Date(parseDateOnly(todayWib).getTime() - 90 * 24 * 60 * 60 * 1000);

    const goals = await prisma.goal.findMany({
      where: {
        userId,
        ...(includeArchived ? {} : { status: { not: GoalStatus.archived } }),
      },
      include: {
        sourceWallet: { select: { id: true, name: true } },
        contributions: {
          orderBy: [{ contributedOn: 'desc' }, { createdAt: 'desc' }],
        },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });

    let totalSavedAllActive = 0;

    const items = goals.map((g) => {
      const savedAmount = g.contributions.reduce((acc, c) => acc + bigIntToNumber(c.amount), 0);
      const last3MonthsSavedTotal = g.contributions
        .filter((c) => c.contributedOn.getTime() >= ninetyDaysAgo.getTime())
        .reduce((acc, c) => acc + bigIntToNumber(c.amount), 0);

      if (g.status !== GoalStatus.archived) {
        totalSavedAllActive += savedAmount;
      }

      const targetAmount = bigIntToNumber(g.targetAmount);
      const targetDateStr = g.targetDate ? formatDateOnly(g.targetDate) : null;
      const metrics = calculateGoalMetrics({
        targetAmount,
        savedAmount,
        targetDate: targetDateStr,
        todayWib,
        last3MonthsSavedTotal,
      });

      return {
        id: g.id,
        type: g.type,
        name: g.name,
        targetAmount,
        savedAmount,
        targetDate: targetDateStr,
        status: g.status,
        sourceWalletId: g.sourceWalletId,
        sourceWallet: g.sourceWallet,
        mortgageParams: g.mortgageParams,
        ...metrics,
        contributions: g.contributions.slice(0, 20).map((c) => ({
          id: c.id,
          amount: bigIntToNumber(c.amount),
          contributedOn: formatDateOnly(c.contributedOn),
          createdAt: c.createdAt.toISOString(),
        })),
      };
    });

    return {
      goals: items,
      totalSavedAllActive,
    };
  });

  app.post('/goals', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createGoalSchema.parse(request.body);
    const userId = request.user!.id;

    if (body.sourceWalletId) {
      const wallet = await prisma.wallet.findFirst({
        where: { id: body.sourceWalletId, userId, isArchived: false },
      });
      if (!wallet) throw new AppError(400, 'INVALID_WALLET', 'Dompet sumber tidak ditemukan.');
    }

    const created = await prisma.goal.create({
      data: {
        userId,
        type: body.type as GoalType,
        name: body.name,
        targetAmount: BigInt(body.targetAmount),
        targetDate: body.targetDate ? parseDateOnly(body.targetDate) : null,
        sourceWalletId: body.sourceWalletId ?? null,
        mortgageParams: body.mortgageParams
          ? (body.mortgageParams as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });

    return reply.status(201).send({
      goal: {
        id: created.id,
        type: created.type,
        name: created.name,
        targetAmount: bigIntToNumber(created.targetAmount),
        targetDate: created.targetDate ? formatDateOnly(created.targetDate) : null,
        status: created.status,
      },
    });
  });

  app.patch('/goals/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = updateGoalSchema.parse(request.body);
    const userId = request.user!.id;

    const existing = await prisma.goal.findFirst({ where: { id, userId } });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Target keuangan tidak ditemukan.');

    if (body.sourceWalletId) {
      const wallet = await prisma.wallet.findFirst({
        where: { id: body.sourceWalletId, userId },
      });
      if (!wallet) throw new AppError(400, 'INVALID_WALLET', 'Dompet sumber tidak ditemukan.');
    }

    const updated = await prisma.goal.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.targetAmount !== undefined ? { targetAmount: BigInt(body.targetAmount) } : {}),
        ...(body.targetDate !== undefined
          ? { targetDate: body.targetDate ? parseDateOnly(body.targetDate) : null }
          : {}),
        ...(body.sourceWalletId !== undefined ? { sourceWalletId: body.sourceWalletId } : {}),
        ...(body.status !== undefined ? { status: body.status as GoalStatus } : {}),
        ...(body.mortgageParams !== undefined
          ? {
              mortgageParams: body.mortgageParams
                ? (body.mortgageParams as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
      },
    });

    return {
      goal: {
        id: updated.id,
        name: updated.name,
        targetAmount: bigIntToNumber(updated.targetAmount),
        status: updated.status,
      },
    };
  });

  // FR-GOL-02: Add contribution, optionally linked to source wallet transaction (excluded from budgets & savings ratio)
  app.post('/goals/:id/contributions', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = addContributionSchema.parse(request.body);
    const userId = request.user!.id;

    const goal = await prisma.goal.findFirst({ where: { id, userId } });
    if (!goal) throw new AppError(404, 'NOT_FOUND', 'Target keuangan tidak ditemukan.');

    const contributedOnStr = body.contributedOn ?? getTodayWibString();
    const contributedOn = parseDateOnly(contributedOnStr);

    let linkedWalletId: string | null = null;
    if (body.linkWalletTransaction) {
      const chosenId = body.walletId ?? goal.sourceWalletId;
      if (!chosenId) {
        throw new AppError(400, 'WALLET_REQUIRED', 'Pilih dompet sumber untuk mencatat setoran.');
      }
      const wallet = await prisma.wallet.findFirst({
        where: { id: chosenId, userId, isArchived: false },
      });
      if (!wallet) throw new AppError(400, 'INVALID_WALLET', 'Dompet sumber tidak valid.');
      linkedWalletId = wallet.id;
    }

    const result = await prisma.$transaction(async (tx) => {
      const contrib = await tx.goalContribution.create({
        data: {
          goalId: goal.id,
          userId,
          amount: BigInt(body.amount),
          contributedOn,
        },
      });

      if (linkedWalletId) {
        const goalCategory = await tx.category.upsert({
          where: {
            userId_kind_name: {
              userId,
              kind: CategoryKind.expense,
              name: 'Setoran Target',
            },
          },
          update: {},
          create: {
            userId,
            kind: CategoryKind.expense,
            name: 'Setoran Target',
            isSystem: true,
            sortOrder: 998,
          },
        });

        await tx.transaction.create({
          data: {
            userId,
            walletId: linkedWalletId,
            categoryId: goalCategory.id,
            kind: TransactionKind.expense,
            amount: BigInt(body.amount),
            occurredOn: contributedOn,
            note: `Setoran ke ${goal.name}`,
            goalContributionId: contrib.id,
          },
        });
      }

      // Auto-complete goal if reached while active
      const totalAgg = await tx.goalContribution.aggregate({
        where: { goalId: goal.id },
        _sum: { amount: true },
      });
      const totalSaved = totalAgg._sum.amount ?? 0n;
      if (goal.status === GoalStatus.active && totalSaved >= goal.targetAmount) {
        await tx.goal.update({
          where: { id: goal.id },
          data: { status: GoalStatus.completed },
        });
      }

      return { contrib, totalSaved };
    });

    return reply.status(201).send({
      contribution: {
        id: result.contrib.id,
        amount: bigIntToNumber(result.contrib.amount),
        contributedOn: contributedOnStr,
      },
      totalSaved: bigIntToNumber(result.totalSaved),
    });
  });

  app.delete(
    '/goals/:id/contributions/:contribId',
    { preHandler: [requireAuthCompleted] },
    async (request) => {
      const { id, contribId } = z
        .object({ id: z.string().min(1), contribId: z.string().min(1) })
        .parse(request.params);
      const userId = request.user!.id;

      const contrib = await prisma.goalContribution.findFirst({
        where: { id: contribId, goalId: id, userId },
      });
      if (!contrib) throw new AppError(404, 'NOT_FOUND', 'Riwayat setoran tidak ditemukan.');

      await prisma.$transaction([
        prisma.transaction.updateMany({
          where: { userId, goalContributionId: contrib.id, deletedAt: null },
          data: { deletedAt: new Date() },
        }),
        prisma.goalContribution.delete({ where: { id: contrib.id } }),
      ]);

      return { ok: true };
    }
  );

  // FR-GOL-05: KPR Mortgage Simulation compared against user's 3-month avg income
  app.post('/goals/mortgage-simulation', { preHandler: [requireAuthCompleted] }, async (request) => {
    const body = mortgageSimSchema.parse(request.body);
    const userId = request.user!.id;
    const todayUtc = parseDateOnly(getTodayWibString());
    const ninetyDaysAgo = new Date(todayUtc.getTime() - 90 * 24 * 60 * 60 * 1000);

    const incomeAgg = await prisma.transaction.aggregate({
      where: {
        userId,
        kind: TransactionKind.income,
        deletedAt: null,
        isAdjustment: false,
        occurredOn: { gte: ninetyDaysAgo, lte: todayUtc },
      },
      _sum: { amount: true },
    });

    const avgMonthlyIncome = Math.round(bigIntToNumber(incomeAgg._sum.amount ?? 0n) / 3);

    const simulation = calculateMortgageSimulation({
      ...body,
      averageMonthlyIncome: avgMonthlyIncome,
    });

    return { simulation };
  });
}
