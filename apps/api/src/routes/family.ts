import { FastifyInstance } from 'fastify';
import { TransactionKind, UserRole } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber, calculateWalletBalance, getWalletBalancesMap } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { formatDateOnly, getCurrentPeriodRange, getPeriodRangeForMonth } from '../lib/period.js';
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
          receipt: { select: { id: true, mimeType: true } },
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
        institution: w.institution ?? null,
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
        receiptId: t.receiptId,
        receiptMimeType: t.receipt?.mimeType ?? null,
        wallet: t.wallet,
        category: t.category,
      })),
    };
  });

  /**
   * Lists other active household members & their active wallets (bank/e-wallet)
   * so Admin (or a member) can pick a recipient account when sending funds.
   */
  app.get('/family/transfer-targets', { preHandler: [requireAuthCompleted] }, async (request) => {
    const current = request.user!;

    const members = await prisma.user.findMany({
      where: {
        householdId: current.householdId,
        id: { not: current.id },
        isActive: true,
      },
      orderBy: [{ role: 'asc' }, { displayName: 'asc' }],
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        wallets: {
          where: { isArchived: false },
          orderBy: [{ isFamilyShared: 'desc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            name: true,
            institution: true,
            type: true,
            isFamilyShared: true,
          },
        },
      },
    });

    return { members };
  });

  /**
   * Synchronized Consolidated Household Report (Admin always; Member only when Admin enabled sharing):
   * - Total family money & exact breakdown of where every Rupiah sits (Owner + Bank/E-Wallet)
   * - Combined family cashflow (excluding ALL internal & inter-member transfers so zero double-count!)
   * - Combined expense breakdown by category AND by member ("kepake untuk apa & oleh siapa")
   * - Chronological inter-member transfer distribution log ("uang pindah dari rekening mana ke siapa")
   */
  app.get('/family/report', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      })
      .parse(request.query);

    const current = request.user!;
    const isAdmin = current.role === UserRole.admin;

    if (!isAdmin) {
      const sharedAdmins = await prisma.user.count({
        where: {
          householdId: current.householdId,
          role: UserRole.admin,
          isActive: true,
          shareOverviewWithMembers: true,
        },
      });
      if (sharedAdmins === 0) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Laporan gabungan keluarga hanya tersedia untuk Admin atau saat Admin mengaktifkan visibilitas keluarga.'
        );
      }
    }

    const period = query.month
      ? getPeriodRangeForMonth(query.month, current.periodStartDay)
      : getCurrentPeriodRange(current.periodStartDay);

    const householdUsers = await prisma.user.findMany({
      where: { householdId: current.householdId, isActive: true },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
      },
    });

    const userIds = householdUsers.map((u) => u.id);
    const userMap = new Map(householdUsers.map((u) => [u.id, u]));

    const [allWallets, periodTransactions, familyTransferTxs] = await Promise.all([
      prisma.wallet.findMany({
        where: { userId: { in: userIds }, isArchived: false },
        orderBy: [{ userId: 'asc' }, { isFamilyShared: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.transaction.findMany({
        where: {
          userId: { in: userIds },
          deletedAt: null,
          isAdjustment: false,
          goalContributionId: null,
          transferPairId: null, // Excludes BOTH own internal transfers AND inter-member family transfers!
          occurredOn: { gte: period.startUtc, lte: period.endUtc },
        },
        include: {
          category: { select: { name: true } },
          wallet: { select: { id: true, name: true, institution: true } },
        },
      }),
      prisma.transaction.findMany({
        where: {
          userId: { in: userIds },
          deletedAt: null,
          transferPairId: { startsWith: 'ftrf_' },
          occurredOn: { gte: period.startUtc, lte: period.endUtc },
        },
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
        include: {
          wallet: { select: { id: true, name: true, institution: true, type: true } },
          user: { select: { id: true, displayName: true } },
          receipt: { select: { id: true, mimeType: true } },
        },
      }),
    ]);

    const balancesMap = await getWalletBalancesMap(
      current.id,
      allWallets.map((w) => w.id)
    );

    let totalFamilyBalance = 0n;
    let totalFamilyLiquidBalance = 0n;
    const balanceByUser = new Map<string, bigint>();

    const moneyLocations = allWallets.map((w) => {
      const totals = balancesMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
      const bal = calculateWalletBalance({
        openingBalance: w.openingBalance,
        incomeTotal: totals.incomeTotal,
        expenseTotal: totals.expenseTotal,
      });
      totalFamilyBalance += bal;
      if (w.isLiquid) totalFamilyLiquidBalance += bal;
      balanceByUser.set(w.userId, (balanceByUser.get(w.userId) ?? 0n) + bal);

      const owner = userMap.get(w.userId);
      return {
        walletId: w.id,
        walletName: w.name,
        institution: w.institution ?? null,
        type: w.type,
        isLiquid: w.isLiquid,
        isFamilyShared: w.isFamilyShared,
        balance: bigIntToNumber(bal),
        ownerId: w.userId,
        ownerName: owner?.displayName ?? 'Anggota',
        ownerRole: owner?.role ?? 'member',
      };
    });

    // Aggregate household income, expense, by category, and by member
    let totalIncome = 0n;
    let totalExpense = 0n;
    const catMap = new Map<
      string,
      { amount: bigint; count: number; byMember: Map<string, bigint> }
    >();
    const memberFlow = new Map<string, { income: bigint; expense: bigint; txCount: number }>();

    for (const u of householdUsers) {
      memberFlow.set(u.id, { income: 0n, expense: 0n, txCount: 0 });
    }

    for (const t of periodTransactions) {
      const mf = memberFlow.get(t.userId) ?? { income: 0n, expense: 0n, txCount: 0 };
      mf.txCount += 1;
      if (t.kind === TransactionKind.income) {
        totalIncome += t.amount;
        mf.income += t.amount;
      } else if (t.kind === TransactionKind.expense) {
        totalExpense += t.amount;
        mf.expense += t.amount;

        const catKey = t.category.name;
        const entry = catMap.get(catKey) ?? { amount: 0n, count: 0, byMember: new Map() };
        entry.amount += t.amount;
        entry.count += 1;
        entry.byMember.set(t.userId, (entry.byMember.get(t.userId) ?? 0n) + t.amount);
        catMap.set(catKey, entry);
      }
      memberFlow.set(t.userId, mf);
    }

    const totalExpenseNum = bigIntToNumber(totalExpense);
    const expenseByCategory = Array.from(catMap.entries())
      .map(([categoryName, entry]) => {
        const amt = bigIntToNumber(entry.amount);
        return {
          categoryName,
          amount: amt,
          count: entry.count,
          percentage:
            totalExpenseNum > 0 ? Math.round((amt / totalExpenseNum) * 1000) / 10 : 0,
          byMembers: Array.from(entry.byMember.entries())
            .map(([uid, mAmt]) => ({
              userId: uid,
              displayName: userMap.get(uid)?.displayName ?? 'Anggota',
              amount: bigIntToNumber(mAmt),
            }))
            .sort((a, b) => b.amount - a.amount),
        };
      })
      .sort((a, b) => b.amount - a.amount);

    const memberBreakdown = householdUsers.map((u) => {
      const mf = memberFlow.get(u.id) ?? { income: 0n, expense: 0n, txCount: 0 };
      const bal = balanceByUser.get(u.id) ?? 0n;
      return {
        userId: u.id,
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        totalBalance: bigIntToNumber(bal),
        periodIncome: bigIntToNumber(mf.income),
        periodExpense: bigIntToNumber(mf.expense),
        transactionCount: mf.txCount,
      };
    });

    // Pair up inter-member transfers (ftrf_*) into clean transfer records
    const pairBuckets = new Map<
      string,
      {
        out?: (typeof familyTransferTxs)[number];
        in?: (typeof familyTransferTxs)[number];
      }
    >();
    for (const tx of familyTransferTxs) {
      if (!tx.transferPairId) continue;
      const bucket = pairBuckets.get(tx.transferPairId) ?? {};
      if (tx.kind === TransactionKind.expense) bucket.out = tx;
      else if (tx.kind === TransactionKind.income) bucket.in = tx;
      pairBuckets.set(tx.transferPairId, bucket);
    }

    const familyTransfers = Array.from(pairBuckets.entries())
      .filter(([, b]) => b.out && b.in)
      .map(([pairId, b]) => ({
        pairId,
        occurredOn: formatDateOnly(b.out!.occurredOn),
        amount: bigIntToNumber(b.out!.amount),
        fromOwnerName: b.out!.user.displayName,
        fromWalletName: b.out!.wallet.name,
        fromInstitution: b.out!.wallet.institution ?? null,
        toOwnerName: b.in!.user.displayName,
        toWalletName: b.in!.wallet.name,
        toInstitution: b.in!.wallet.institution ?? null,
        note: b.out!.note,
        receiptId: b.out!.receiptId ?? b.in!.receiptId ?? null,
        receiptMimeType: b.out!.receipt?.mimeType ?? b.in!.receipt?.mimeType ?? null,
      }));

    return {
      month: period.monthKey,
      period: {
        startDate: period.startDate,
        endDate: period.endDate,
        periodStartDay: current.periodStartDay,
      },
      summary: {
        totalFamilyBalance: bigIntToNumber(totalFamilyBalance),
        totalFamilyLiquidBalance: bigIntToNumber(totalFamilyLiquidBalance),
        totalIncome: bigIntToNumber(totalIncome),
        totalExpense: totalExpenseNum,
        netCashflow: bigIntToNumber(totalIncome - totalExpense),
      },
      moneyLocations,
      expenseByCategory,
      memberBreakdown,
      familyTransfers,
    };
  });
}
