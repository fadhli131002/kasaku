import { FastifyInstance } from 'fastify';
import { TransactionKind, UserRole } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber, calculateWalletBalance, getWalletBalancesMap } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { formatDateOnly, getCurrentPeriodRange } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

export async function familyRoutes(app: FastifyInstance) {
  /**
   * Lists household members whose finances the current user is allowed to view (read-only):
   * - Admin can ALWAYS view all members in the same household.
   * - Member can view an Admin ONLY when that Admin enabled `shareOverviewWithMembers`.
   * - Member can NEVER view another non-admin member's private finances.
   */
  app.get('/family/accessible-members', { preHandler: [requireAuthCompleted] }, async (request) => {
    const current = request.user!;

    const targets = await prisma.user.findMany({
      where: {
        householdId: current.householdId,
        id: { not: current.id },
        isActive: true,
        ...(current.role === UserRole.admin
          ? {}
          : {
              role: UserRole.admin,
              shareOverviewWithMembers: true,
            }),
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        periodStartDay: true,
      },
    });

    const members = await Promise.all(
      targets.map(async (m) => {
        const period = getCurrentPeriodRange(m.periodStartDay);
        const [wallets, periodGrouped] = await Promise.all([
          prisma.wallet.findMany({
            where: { userId: m.id, isArchived: false },
            select: { id: true, openingBalance: true, isFamilyShared: true },
          }),
          prisma.transaction.groupBy({
            by: ['kind'],
            where: {
              userId: m.id,
              deletedAt: null,
              isAdjustment: false,
              goalContributionId: null,
              transferPairId: null,
              occurredOn: { gte: period.startUtc, lte: period.endUtc },
            },
            _sum: { amount: true },
          }),
        ]);

        const balMap = await getWalletBalancesMap(
          m.id,
          wallets.map((w) => w.id)
        );

        let totalActiveBalance = 0n;
        for (const w of wallets) {
          const t = balMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
          totalActiveBalance += calculateWalletBalance({
            openingBalance: w.openingBalance,
            incomeTotal: t.incomeTotal,
            expenseTotal: t.expenseTotal,
          });
        }

        let periodIncome = 0n;
        let periodExpense = 0n;
        for (const g of periodGrouped) {
          if (g.kind === TransactionKind.income) periodIncome += g._sum.amount ?? 0n;
          else if (g.kind === TransactionKind.expense) periodExpense += g._sum.amount ?? 0n;
        }

        return {
          id: m.id,
          username: m.username,
          displayName: m.displayName,
          role: m.role,
          walletCount: wallets.length,
          totalActiveBalance: bigIntToNumber(totalActiveBalance),
          periodIncome: bigIntToNumber(periodIncome),
          periodExpense: bigIntToNumber(periodExpense),
          periodLabel: `${period.startDate} s.d. ${period.endDate}`,
        };
      })
    );

    return { members };
  });

  /**
   * Read-only financial overview (wallets + period summary + transaction history)
   * of an authorized household member.
   */
  app.get('/family/members/:memberId/overview', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { memberId } = z.object({ memberId: z.string().min(1) }).parse(request.params);
    const query = z
      .object({
        walletId: z.string().optional(),
        search: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(request.query);

    const current = request.user!;
    if (memberId === current.id) {
      throw new AppError(400, 'SELF_LOOKUP', 'Gunakan halaman pribadi untuk melihat akun Anda sendiri.');
    }

    const target = await prisma.user.findFirst({
      where: { id: memberId, householdId: current.householdId },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        isActive: true,
        periodStartDay: true,
        shareOverviewWithMembers: true,
      },
    });

    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Anggota keluarga tidak ditemukan.');
    }

    const isAllowed =
      current.role === UserRole.admin ||
      (target.role === UserRole.admin && target.shareOverviewWithMembers === true);

    if (!isAllowed) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Anda tidak memiliki izin untuk melihat riwayat keuangan akun ini.'
      );
    }

    const period = getCurrentPeriodRange(target.periodStartDay);

    const [wallets, periodGrouped, transactions] = await Promise.all([
      prisma.wallet.findMany({
        where: { userId: target.id, isArchived: false },
        orderBy: [{ isFamilyShared: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.transaction.groupBy({
        by: ['kind'],
        where: {
          userId: target.id,
          deletedAt: null,
          isAdjustment: false,
          goalContributionId: null,
          transferPairId: null,
          occurredOn: { gte: period.startUtc, lte: period.endUtc },
        },
        _sum: { amount: true },
      }),
      prisma.transaction.findMany({
        where: {
          userId: target.id,
          deletedAt: null,
          ...(query.walletId ? { walletId: query.walletId } : {}),
          ...(query.search
            ? {
                OR: [
                  { note: { contains: query.search, mode: 'insensitive' } },
                  { category: { name: { contains: query.search, mode: 'insensitive' } } },
                  { wallet: { name: { contains: query.search, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit,
        include: {
          wallet: { select: { id: true, name: true, type: true, isFamilyShared: true } },
          category: { select: { id: true, name: true, kind: true, isSystem: true } },
        },
      }),
    ]);

    const balMap = await getWalletBalancesMap(
      target.id,
      wallets.map((w) => w.id)
    );

    let totalActiveBalance = 0n;
    let totalLiquidBalance = 0n;

    const walletItems = wallets.map((w) => {
      const totals = balMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
      const balance = calculateWalletBalance({
        openingBalance: w.openingBalance,
        incomeTotal: totals.incomeTotal,
        expenseTotal: totals.expenseTotal,
      });
      totalActiveBalance += balance;
      if (w.isLiquid) totalLiquidBalance += balance;
      return {
        id: w.id,
        name: w.name,
        type: w.type,
        balance: bigIntToNumber(balance),
        isLiquid: w.isLiquid,
        isFamilyShared: w.isFamilyShared,
      };
    });

    let periodIncome = 0n;
    let periodExpense = 0n;
    for (const g of periodGrouped) {
      if (g.kind === TransactionKind.income) periodIncome += g._sum.amount ?? 0n;
      else if (g.kind === TransactionKind.expense) periodExpense += g._sum.amount ?? 0n;
    }

    return {
      member: {
        id: target.id,
        username: target.username,
        displayName: target.displayName,
        role: target.role,
        periodStartDay: target.periodStartDay,
      },
      period: {
        monthKey: period.monthKey,
        startDate: period.startDate,
        endDate: period.endDate,
        periodStartDay: target.periodStartDay,
      },
      summary: {
        totalActiveBalance: bigIntToNumber(totalActiveBalance),
        totalLiquidBalance: bigIntToNumber(totalLiquidBalance),
        periodIncome: bigIntToNumber(periodIncome),
        periodExpense: bigIntToNumber(periodExpense),
        netCashflow: bigIntToNumber(periodIncome - periodExpense),
      },
      wallets: walletItems,
      transactions: transactions.map((t) => ({
        id: t.id,
        kind: t.kind,
        amount: bigIntToNumber(t.amount),
        occurredOn: formatDateOnly(t.occurredOn),
        note: t.note,
        isAdjustment: t.isAdjustment,
        transferPairId: t.transferPairId,
        wallet: t.wallet,
        category: t.category,
      })),
    };
  });
}
