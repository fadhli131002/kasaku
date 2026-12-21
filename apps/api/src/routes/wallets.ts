import { FastifyInstance } from 'fastify';
import { CategoryKind, TransactionKind, WalletType } from '@prisma/client';
import { z } from 'zod';
import {
  bigIntToNumber,
  calculateWalletBalance,
  getSingleWalletBalance,
  getWalletBalancesMap,
} from '../lib/balance.js';
import { ADJUSTMENT_CATEGORY_NAME, defaultIsLiquid } from '../lib/defaults.js';
import { AppError } from '../lib/errors.js';
import { getTodayWibString, parseDateOnly } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const walletTypeEnum = z.enum(['cash', 'bank', 'ewallet', 'other']);

const createWalletSchema = z.object({
  name: z.string().trim().min(1, 'Nama dompet wajib diisi.').max(60),
  institution: z.string().trim().max(40).optional().nullable(),
  type: walletTypeEnum,
  openingBalance: z.number().int('Saldo awal harus berupa bilangan bulat Rupiah.').default(0),
  isLiquid: z.boolean().optional(),
  isFamilyShared: z.boolean().optional().default(false),
});

const updateWalletSchema = z.object({
  name: z.string().trim().min(1, 'Nama dompet wajib diisi.').max(60).optional(),
  institution: z.string().trim().max(40).optional().nullable(),
  type: walletTypeEnum.optional(),
  isLiquid: z.boolean().optional(),
  isFamilyShared: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});

const adjustBalanceSchema = z.object({
  targetBalance: z.number().int('Saldo target harus berupa bilangan bulat Rupiah.'),
  occurredOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.')
    .optional(),
  note: z.string().trim().max(200).optional(),
});

export async function walletRoutes(app: FastifyInstance) {
  app.get('/wallets', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        includeArchived: z.enum(['true', 'false']).optional(),
      })
      .parse(request.query);

    const includeArchived = query.includeArchived === 'true';
    const userId = request.user!.id;
    const householdId = request.user!.householdId;

    const wallets = await prisma.wallet.findMany({
      where: {
        OR: [
          {
            userId,
            ...(includeArchived ? {} : { isArchived: false }),
          },
          {
            isFamilyShared: true,
            isArchived: false,
            user: { householdId },
          },
        ],
      },
      include: {
        user: { select: { id: true, displayName: true } },
      },
      orderBy: [{ isArchived: 'asc' }, { isFamilyShared: 'desc' }, { createdAt: 'asc' }],
    });

    const totalsMap = await getWalletBalancesMap(
      userId,
      wallets.map((w) => w.id)
    );

    let totalActiveBalance = 0n;
    let totalLiquidBalance = 0n;
    let totalFamilySharedBalance = 0n;

    const items = wallets.map((w) => {
      const totals = totalsMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
      const balance = calculateWalletBalance({
        openingBalance: w.openingBalance,
        incomeTotal: totals.incomeTotal,
        expenseTotal: totals.expenseTotal,
      });
      const isOwner = w.userId === userId;

      if (!w.isArchived && isOwner) {
        totalActiveBalance += balance;
        if (w.isLiquid) {
          totalLiquidBalance += balance;
        }
      }
      if (!w.isArchived && w.isFamilyShared) {
        totalFamilySharedBalance += balance;
      }

      return {
        id: w.id,
        name: w.name,
        institution: w.institution ?? null,
        type: w.type,
        openingBalance: bigIntToNumber(w.openingBalance),
        balance: bigIntToNumber(balance),
        isLiquid: w.isLiquid,
        isFamilyShared: w.isFamilyShared,
        isOwner,
        ownerName: w.user.displayName,
        isArchived: w.isArchived,
        createdAt: w.createdAt,
      };
    });

    return {
      wallets: items,
      totalActiveBalance: bigIntToNumber(totalActiveBalance),
      totalLiquidBalance: bigIntToNumber(totalLiquidBalance),
      totalFamilySharedBalance: bigIntToNumber(totalFamilySharedBalance),
    };
  });

  app.post('/wallets', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createWalletSchema.parse(request.body);
    const walletType = body.type as WalletType;
    const isLiquid = body.isLiquid ?? defaultIsLiquid(walletType);

    const wallet = await prisma.wallet.create({
      data: {
        userId: request.user!.id,
        name: body.name,
        institution: body.institution?.trim() || null,
        type: walletType,
        openingBalance: BigInt(body.openingBalance),
        isLiquid,
        isFamilyShared: body.isFamilyShared ?? false,
      },
    });

    return reply.status(201).send({
      wallet: {
        id: wallet.id,
        name: wallet.name,
        institution: wallet.institution ?? null,
        type: wallet.type,
        openingBalance: bigIntToNumber(wallet.openingBalance),
        balance: bigIntToNumber(wallet.openingBalance),
        isLiquid: wallet.isLiquid,
        isFamilyShared: wallet.isFamilyShared,
        isOwner: true,
        ownerName: request.user!.displayName,
        isArchived: wallet.isArchived,
        createdAt: wallet.createdAt,
      },
    });
  });

  app.patch('/wallets/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = updateWalletSchema.parse(request.body);
    const userId = request.user!.id;

    const existing = await prisma.wallet.findFirst({ where: { id, userId } });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Dompet tidak ditemukan.');
    }

    const updated = await prisma.wallet.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.institution !== undefined ? { institution: body.institution?.trim() || null } : {}),
        ...(body.type !== undefined ? { type: body.type as WalletType } : {}),
        ...(body.isLiquid !== undefined ? { isLiquid: body.isLiquid } : {}),
        ...(body.isFamilyShared !== undefined ? { isFamilyShared: body.isFamilyShared } : {}),
        ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
      },
    });

    const balance = await getSingleWalletBalance(userId, updated.id, updated.openingBalance);

    return {
      wallet: {
        id: updated.id,
        name: updated.name,
        institution: updated.institution ?? null,
        type: updated.type,
        openingBalance: bigIntToNumber(updated.openingBalance),
        balance: bigIntToNumber(balance),
        isLiquid: updated.isLiquid,
        isFamilyShared: updated.isFamilyShared,
        isOwner: true,
        ownerName: request.user!.displayName,
        isArchived: updated.isArchived,
        createdAt: updated.createdAt,
      },
    };
  });

  app.post('/wallets/:id/adjust', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = adjustBalanceSchema.parse(request.body);
    const userId = request.user!.id;

    const wallet = await prisma.wallet.findFirst({ where: { id, userId } });
    if (!wallet) {
      throw new AppError(404, 'NOT_FOUND', 'Dompet tidak ditemukan.');
    }
    if (wallet.isArchived) {
      throw new AppError(400, 'WALLET_ARCHIVED', 'Aktifkan dompet terlebih dahulu sebelum menyesuaikan saldo.');
    }

    const currentBalance = await getSingleWalletBalance(userId, wallet.id, wallet.openingBalance);
    const targetBalance = BigInt(body.targetBalance);
    const diff = targetBalance - currentBalance;

    if (diff === 0n) {
      throw new AppError(400, 'NO_CHANGE', 'Saldo target sama dengan saldo saat ini.');
    }

    const kind = diff > 0n ? TransactionKind.income : TransactionKind.expense;
    const categoryKind = diff > 0n ? CategoryKind.income : CategoryKind.expense;
    const amount = diff > 0n ? diff : -diff;

    const category = await prisma.category.upsert({
      where: {
        userId_kind_name: {
          userId,
          kind: categoryKind,
          name: ADJUSTMENT_CATEGORY_NAME,
        },
      },
      update: {},
      create: {
        userId,
        kind: categoryKind,
        name: ADJUSTMENT_CATEGORY_NAME,
        isSystem: true,
        sortOrder: 999,
      },
    });

    const occurredOnStr = body.occurredOn ?? getTodayWibString();

    const transaction = await prisma.transaction.create({
      data: {
        userId,
        walletId: wallet.id,
        categoryId: category.id,
        kind,
        amount,
        occurredOn: parseDateOnly(occurredOnStr),
        note: body.note?.trim() || 'Penyesuaian saldo dompet',
        isAdjustment: true,
      },
    });

    return reply.status(201).send({
      wallet: {
        id: wallet.id,
        balance: bigIntToNumber(targetBalance),
      },
      adjustmentTransactionId: transaction.id,
      difference: bigIntToNumber(diff),
    });
  });

  app.delete('/wallets/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const query = z
      .object({
        force: z.enum(['true', 'false']).optional(),
      })
      .parse(request.query);
    const userId = request.user!.id;

    const wallet = await prisma.wallet.findFirst({ where: { id, userId } });
    if (!wallet) {
      throw new AppError(404, 'NOT_FOUND', 'Dompet tidak ditemukan.');
    }

    const activeTxCount = await prisma.transaction.count({
      where: { walletId: wallet.id, deletedAt: null },
    });

    if (activeTxCount > 0 && query.force !== 'true') {
      throw new AppError(
        409,
        'WALLET_HAS_TRANSACTIONS',
        `Dompet "${wallet.name}" masih memiliki ${activeTxCount} transaksi. Pilih hapus permanen untuk menghapus dompet beserta transaksinya, atau gunakan Arsipkan.`
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.goal.updateMany({
        where: { sourceWalletId: wallet.id },
        data: { sourceWalletId: null },
      });
      await tx.transactionTemplate.deleteMany({
        where: { walletId: wallet.id },
      });
      await tx.transaction.deleteMany({
        where: { walletId: wallet.id },
      });
      await tx.wallet.delete({
        where: { id: wallet.id },
      });
    });

    return { ok: true, id: wallet.id, deletedTransactions: activeTxCount };
  });
}
