import { FastifyInstance } from 'fastify';
import { CategoryKind, TransactionKind } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { getCurrentPeriodRange, getPeriodRangeForMonth } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const monthRegex = /^\d{4}-\d{2}$/;

export function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  return `${prevY}-${String(prevM).padStart(2, '0')}`;
}

export function classifyBudgetStatus(
  spent: number,
  limit: number,
  warningThreshold: number
): 'safe' | 'warning' | 'exceeded' {
  if (limit <= 0) return 'safe';
  const pct = (spent / limit) * 100;
  if (pct >= 100) return 'exceeded';
  if (pct >= warningThreshold) return 'warning';
  return 'safe';
}

const upsertBudgetSchema = z.object({
  month: z.string().regex(monthRegex, 'Format bulan harus YYYY-MM.'),
  categoryId: z.string().min(1).nullable().default(null),
  amount: z.number().int('Nominal anggaran harus bilangan bulat Rupiah.').positive('Nominal harus lebih dari 0.'),
});

const copyPreviousSchema = z.object({
  month: z.string().regex(monthRegex, 'Format bulan harus YYYY-MM.'),
  overwrite: z.boolean().optional().default(false),
});

export async function budgetRoutes(app: FastifyInstance) {
  app.get('/budgets', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        month: z.string().regex(monthRegex).optional(),
      })
      .parse(request.query);

    const user = request.user!;
    const currentPeriod = getCurrentPeriodRange(user.periodStartDay);
    const monthKey = query.month ?? currentPeriod.monthKey;
    const period = getPeriodRangeForMonth(monthKey, user.periodStartDay);

    const [budgets, categories, spentGrouped] = await Promise.all([
      prisma.budget.findMany({
        where: { userId: user.id, month: monthKey },
        include: { category: { select: { id: true, name: true, isArchived: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.category.findMany({
        where: {
          userId: user.id,
          kind: CategoryKind.expense,
          isSystem: false,
          isArchived: false,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.transaction.groupBy({
        by: ['categoryId'],
        where: {
          userId: user.id,
          kind: TransactionKind.expense,
          deletedAt: null,
          isAdjustment: false,
          goalContributionId: null,
          transferPairId: null,
          occurredOn: {
            gte: period.startUtc,
            lte: period.endUtc,
          },
        },
        _sum: { amount: true },
      }),
    ]);

    const spentByCategory = new Map<string, number>();
    let totalMonthExpense = 0;
    for (const row of spentGrouped) {
      const val = bigIntToNumber(row._sum.amount ?? 0n);
      spentByCategory.set(row.categoryId, val);
      totalMonthExpense += val;
    }

    const warningThreshold = user.budgetWarningThreshold;
    const totalBudgetRow = budgets.find((b) => b.categoryId === null) ?? null;
    const categoryBudgetRows = budgets.filter((b) => b.categoryId !== null);

    const items = categoryBudgetRows.map((b) => {
      const limit = bigIntToNumber(b.amount);
      const spent = spentByCategory.get(b.categoryId!) ?? 0;
      const remaining = limit - spent;
      const percentage = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0;
      const status = classifyBudgetStatus(spent, limit, warningThreshold);

      return {
        id: b.id,
        categoryId: b.categoryId!,
        categoryName: b.category?.name ?? 'Kategori',
        amount: limit,
        spent,
        remaining,
        percentage,
        status,
      };
    });

    items.sort((a, b) => b.percentage - a.percentage);

    const budgetedCategoryIds = new Set(items.map((i) => i.categoryId));
    const unbudgetedCategories = categories
      .filter((c) => !budgetedCategoryIds.has(c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        spent: spentByCategory.get(c.id) ?? 0,
      }));

    const totalBudgetLimit = totalBudgetRow ? bigIntToNumber(totalBudgetRow.amount) : null;
    const sumCategoryBudgets = items.reduce((acc, i) => acc + i.amount, 0);

    return {
      month: monthKey,
      period: {
        startDate: period.startDate,
        endDate: period.endDate,
        periodStartDay: user.periodStartDay,
      },
      warningThreshold,
      totalMonthExpense,
      sumCategoryBudgets,
      totalBudget: totalBudgetRow
        ? {
            id: totalBudgetRow.id,
            amount: totalBudgetLimit!,
            spent: totalMonthExpense,
            remaining: totalBudgetLimit! - totalMonthExpense,
            percentage:
              totalBudgetLimit! > 0
                ? Math.round((totalMonthExpense / totalBudgetLimit!) * 1000) / 10
                : 0,
            status: classifyBudgetStatus(totalMonthExpense, totalBudgetLimit!, warningThreshold),
          }
        : null,
      items,
      unbudgetedCategories,
    };
  });

  app.put('/budgets', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = upsertBudgetSchema.parse(request.body);
    const userId = request.user!.id;

    if (body.categoryId !== null) {
      const cat = await prisma.category.findFirst({
        where: {
          id: body.categoryId,
          userId,
          kind: CategoryKind.expense,
          isSystem: false,
        },
      });
      if (!cat) {
        throw new AppError(400, 'INVALID_CATEGORY', 'Kategori pengeluaran tidak ditemukan.');
      }
    }

    // Because Prisma nullable unique constraints differ across NULL handling, findFirst + update/create is safest
    const existing = await prisma.budget.findFirst({
      where: {
        userId,
        month: body.month,
        categoryId: body.categoryId,
      },
    });

    const saved = existing
      ? await prisma.budget.update({
          where: { id: existing.id },
          data: { amount: BigInt(body.amount) },
        })
      : await prisma.budget.create({
          data: {
            userId,
            month: body.month,
            categoryId: body.categoryId,
            amount: BigInt(body.amount),
          },
        });

    return reply.status(existing ? 200 : 201).send({
      budget: {
        id: saved.id,
        month: saved.month,
        categoryId: saved.categoryId,
        amount: bigIntToNumber(saved.amount),
      },
    });
  });

  app.delete('/budgets/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const existing = await prisma.budget.findFirst({
      where: { id, userId: request.user!.id },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Anggaran tidak ditemukan.');
    }
    await prisma.budget.delete({ where: { id: existing.id } });
    return { ok: true };
  });

  app.post('/budgets/copy-previous', { preHandler: [requireAuthCompleted] }, async (request) => {
    const body = copyPreviousSchema.parse(request.body);
    const userId = request.user!.id;
    const prevMonth = getPreviousMonthKey(body.month);

    const prevBudgets = await prisma.budget.findMany({
      where: { userId, month: prevMonth },
    });

    if (prevBudgets.length === 0) {
      throw new AppError(
        404,
        'NO_PREVIOUS_BUDGET',
        'Tidak ada anggaran pada bulan sebelumnya untuk disalin.'
      );
    }

    let copiedCount = 0;
    for (const prev of prevBudgets) {
      const existing = await prisma.budget.findFirst({
        where: { userId, month: body.month, categoryId: prev.categoryId },
      });
      if (existing) {
        if (body.overwrite) {
          await prisma.budget.update({
            where: { id: existing.id },
            data: { amount: prev.amount },
          });
          copiedCount++;
        }
      } else {
        await prisma.budget.create({
          data: {
            userId,
            month: body.month,
            categoryId: prev.categoryId,
            amount: prev.amount,
          },
        });
        copiedCount++;
      }
    }

    return { ok: true, copiedCount, sourceMonth: prevMonth };
  });
}
