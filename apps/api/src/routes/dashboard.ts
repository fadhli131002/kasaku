import { FastifyInstance } from 'fastify';
import { DebtDirection, DebtStatus, GoalStatus, TransactionKind, UserRole } from '@prisma/client';
import { bigIntToNumber, calculateWalletBalance, getWalletBalancesMap } from '../lib/balance.js';
import { formatDateOnly, getCurrentPeriodRange } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';
import { classifyBudgetStatus } from './budgets.js';
import { computeUserFinancialHealth } from './health.js';

export async function dashboardRoutes(app: FastifyInstance) {
  app.get('/dashboard/summary', { preHandler: [requireAuthCompleted] }, async (request) => {
    const user = request.user!;
    const period = getCurrentPeriodRange(user.periodStartDay);

    const [
      wallets,
      periodGrouped,
      periodCategoryExpense,
      monthBudgets,
      recentTransactions,
      lastTransaction,
      activeGoals,
      activeDebts,
      healthSummary,
      sharedWalletsOtherOwners,
      sharedAdminCount,
    ] = await Promise.all([
      prisma.wallet.findMany({
        where: { userId: user.id, isArchived: false },
        orderBy: [{ isFamilyShared: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.transaction.groupBy({
        by: ['kind'],
        where: {
          userId: user.id,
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
      prisma.budget.findMany({
        where: { userId: user.id, month: period.monthKey },
      }),
      prisma.transaction.findMany({
        where: {
          deletedAt: null,
          OR: [
            { userId: user.id },
            { wallet: { isFamilyShared: true, user: { householdId: user.householdId } } },
          ],
        },
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: 5,
        include: {
          wallet: { select: { id: true, name: true, type: true, isFamilyShared: true } },
          category: { select: { id: true, name: true, kind: true, isSystem: true } },
          user: { select: { id: true, displayName: true } },
        },
      }),
      prisma.transaction.findFirst({
        where: { userId: user.id, deletedAt: null, isAdjustment: false },
        orderBy: { createdAt: 'desc' },
        select: { walletId: true },
      }),
      prisma.goal.findMany({
        where: {
          userId: user.id,
          status: { in: [GoalStatus.active, GoalStatus.paused, GoalStatus.completed] },
        },
        include: { contributions: { select: { amount: true } } },
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.debt.findMany({
        where: { userId: user.id, status: DebtStatus.active },
        include: { payments: { select: { amount: true } } },
      }),
      computeUserFinancialHealth(user),
      prisma.wallet.findMany({
        where: {
          userId: { not: user.id },
          isFamilyShared: true,
          isArchived: false,
          user: { householdId: user.householdId },
        },
        include: { user: { select: { displayName: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      user.role === UserRole.member
        ? prisma.user.count({
            where: {
              householdId: user.householdId,
              role: UserRole.admin,
              isActive: true,
              shareOverviewWithMembers: true,
            },
          })
        : Promise.resolve(0),
    ]);

    const allVisibleWalletIds = [
      ...wallets.map((w) => w.id),
      ...sharedWalletsOtherOwners.map((w) => w.id),
    ];
    const balancesMap = await getWalletBalancesMap(user.id, allVisibleWalletIds);

    let totalActiveBalance = 0n;
    let totalLiquidBalance = 0n;

    const walletSummaries = wallets.map((w) => {
      const totals = balancesMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
      const bal = calculateWalletBalance({
        openingBalance: w.openingBalance,
        incomeTotal: totals.incomeTotal,
        expenseTotal: totals.expenseTotal,
      });
      totalActiveBalance += bal;
      if (w.isLiquid) {
        totalLiquidBalance += bal;
      }
      return {
        id: w.id,
        name: w.name,
        institution: w.institution ?? null,
        type: w.type,
        isLiquid: w.isLiquid,
        isFamilyShared: w.isFamilyShared,
        isOwner: true,
        ownerName: user.displayName,
        balance: bigIntToNumber(bal),
      };
    });

    const sharedWalletSummaries = sharedWalletsOtherOwners.map((w) => {
      const totals = balancesMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
      const bal = calculateWalletBalance({
        openingBalance: w.openingBalance,
        incomeTotal: totals.incomeTotal,
        expenseTotal: totals.expenseTotal,
      });
      return {
        id: w.id,
        name: w.name,
        institution: w.institution ?? null,
        type: w.type,
        isLiquid: w.isLiquid,
        isFamilyShared: true,
        isOwner: false,
        ownerName: w.user.displayName,
        balance: bigIntToNumber(bal),
      };
    });

    const allHomeWallets = [...walletSummaries, ...sharedWalletSummaries];

    let periodIncome = 0n;
    let periodExpense = 0n;
    for (const row of periodGrouped) {
      const sum = row._sum.amount ?? 0n;
      if (row.kind === TransactionKind.income) periodIncome += sum;
      if (row.kind === TransactionKind.expense) periodExpense += sum;
    }

    const catSpentMap = new Map<string, number>();
    for (const row of periodCategoryExpense) {
      catSpentMap.set(row.categoryId, bigIntToNumber(row._sum.amount ?? 0n));
    }

    const totalBudgetRow = monthBudgets.find((b) => b.categoryId === null);
    const catBudgets = monthBudgets.filter((b) => b.categoryId !== null);
    let exceededCount = 0;
    let warningCount = 0;
    let sumCategoryLimits = 0;
    for (const b of catBudgets) {
      const limit = bigIntToNumber(b.amount);
      sumCategoryLimits += limit;
      const spent = catSpentMap.get(b.categoryId!) ?? 0;
      const status = classifyBudgetStatus(spent, limit, user.budgetWarningThreshold);
      if (status === 'exceeded') exceededCount++;
      else if (status === 'warning') warningCount++;
    }

    const overallLimit = totalBudgetRow
      ? bigIntToNumber(totalBudgetRow.amount)
      : sumCategoryLimits > 0
        ? sumCategoryLimits
        : null;
    const periodExpenseNum = bigIntToNumber(periodExpense);
    const overallPct =
      overallLimit && overallLimit > 0
        ? Math.round((periodExpenseNum / overallLimit) * 1000) / 10
        : null;

    // Goals summary & primary active goal
    let goalsTotalSaved = 0;
    const goalCards = activeGoals.map((g) => {
      const saved = g.contributions.reduce((acc, c) => acc + bigIntToNumber(c.amount), 0);
      goalsTotalSaved += saved;
      const target = bigIntToNumber(g.targetAmount);
      return {
        id: g.id,
        name: g.name,
        type: g.type,
        status: g.status,
        savedAmount: saved,
        targetAmount: target,
        progressPercentage: target > 0 ? Math.min(100, Math.round((saved / target) * 1000) / 10) : 0,
      };
    });
    const primaryGoal =
      goalCards.find((g) => g.status === GoalStatus.active) ?? goalCards[0] ?? null;

    // Debts summary
    let totalActivePayable = 0;
    let totalActiveReceivable = 0;
    for (const d of activeDebts) {
      const paid = d.payments.reduce((acc, p) => acc + bigIntToNumber(p.amount), 0);
      const rem = Math.max(0, bigIntToNumber(d.principal) - paid);
      if (d.direction === DebtDirection.payable) totalActivePayable += rem;
      else totalActiveReceivable += rem;
    }

    const lastWalletStillActive = wallets.some((w) => w.id === lastTransaction?.walletId);
    const defaultWalletId = lastWalletStillActive
      ? lastTransaction!.walletId
      : (wallets[0]?.id ?? null);

    return {
      period: {
        monthKey: period.monthKey,
        startDate: period.startDate,
        endDate: period.endDate,
        periodStartDay: user.periodStartDay,
      },
      totalActiveBalance: bigIntToNumber(totalActiveBalance),
      totalLiquidBalance: bigIntToNumber(totalLiquidBalance),
      activeWalletCount: wallets.length,
      wallets: allHomeWallets,
      canMonitorFamily: user.role === UserRole.admin || sharedAdminCount > 0,
      goalsTotalSaved,
      primaryGoal,
      debtsSummary: {
        totalActivePayable,
        totalActiveReceivable,
        activeCount: activeDebts.length,
      },
      financialHealth: {
        insufficientData: healthSummary.insufficientData,
        score: healthSummary.score,
        label: healthSummary.label,
      },
      periodIncome: bigIntToNumber(periodIncome),
      periodExpense: periodExpenseNum,
      periodNet: bigIntToNumber(periodIncome - periodExpense),
      budgetSummary: {
        hasBudget: monthBudgets.length > 0,
        overallLimit,
        spent: periodExpenseNum,
        percentage: overallPct,
        status:
          overallLimit !== null
            ? classifyBudgetStatus(periodExpenseNum, overallLimit, user.budgetWarningThreshold)
            : null,
        exceededCount,
        warningCount,
        categoryCount: catBudgets.length,
      },
      defaultWalletId,
      recentTransactions: recentTransactions.map((t) => ({
        id: t.id,
        walletId: t.walletId,
        categoryId: t.categoryId,
        kind: t.kind,
        amount: bigIntToNumber(t.amount),
        occurredOn: formatDateOnly(t.occurredOn),
        note: t.note,
        isAdjustment: t.isAdjustment,
        transferPairId: t.transferPairId,
        receiptId: t.receiptId,
        wallet: t.wallet,
        category: t.category,
        recordedBy: {
          id: t.user.id,
          displayName: t.user.displayName,
          isSelf: t.user.id === user.id,
        },
      })),
    };
  });
}
