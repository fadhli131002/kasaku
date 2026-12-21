import { FastifyInstance } from 'fastify';
import { DebtDirection, DebtStatus, GoalStatus, GoalType, TransactionKind } from '@prisma/client';
import { bigIntToNumber, calculateWalletBalance, getWalletBalancesMap } from '../lib/balance.js';
import { calculateFinancialHealth } from '../lib/financeMath.js';
import {
  formatDateOnly,
  getCurrentPeriodRange,
  getPeriodRangeForMonth,
  getTodayWibString,
  parseDateOnly,
} from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';
import { getPreviousMonthKey } from './budgets.js';

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function shortMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${SHORT_MONTHS_ID[m - 1]} ${String(y).slice(-2)}`;
}

export async function computeUserFinancialHealth(user: {
  id: string;
  periodStartDay: number;
  budgetWarningThreshold: number;
}) {
  const todayWib = getTodayWibString();
  const todayUtc = parseDateOnly(todayWib);
  const currentPeriod = getCurrentPeriodRange(user.periodStartDay);

  // Check data sufficiency (FR-HLT-04: < 1 month of history -> "Data belum cukup")
  const earliestTx = await prisma.transaction.findFirst({
    where: { userId: user.id, deletedAt: null, isAdjustment: false },
    orderBy: { occurredOn: 'asc' },
    select: { occurredOn: true },
  });

  const daysOfData = earliestTx
    ? Math.floor((todayUtc.getTime() - earliestTx.occurredOn.getTime()) / (24 * 60 * 60 * 1000))
    : 0;

  // Build 6 month keys ending at currentPeriod.monthKey
  const sixMonths: string[] = [];
  let cursor = currentPeriod.monthKey;
  for (let i = 0; i < 6; i++) {
    sixMonths.unshift(cursor);
    cursor = getPreviousMonthKey(cursor);
  }
  const oldestNeeded = getPeriodRangeForMonth(
    getPreviousMonthKey(getPreviousMonthKey(sixMonths[0])),
    user.periodStartDay
  ).startUtc;

  const [wallets, emergencyGoals, activePayables, allRecentTx, allRecentBudgets] =
    await Promise.all([
      prisma.wallet.findMany({
        where: { userId: user.id, isArchived: false },
      }),
      prisma.goal.findMany({
        where: {
          userId: user.id,
          type: GoalType.emergency,
          status: { in: [GoalStatus.active, GoalStatus.paused, GoalStatus.completed] },
        },
        include: { contributions: { select: { amount: true } } },
      }),
      prisma.debt.findMany({
        where: {
          userId: user.id,
          direction: DebtDirection.payable,
          status: DebtStatus.active,
        },
        select: { monthlyInstallment: true },
      }),
      prisma.transaction.findMany({
        where: {
          userId: user.id,
          deletedAt: null,
          isAdjustment: false,
          goalContributionId: null,
          transferPairId: null,
          occurredOn: { gte: oldestNeeded, lte: currentPeriod.endUtc },
        },
        select: { kind: true, amount: true, occurredOn: true, categoryId: true, debtPaymentId: true },
      }),
      prisma.budget.findMany({
        where: {
          userId: user.id,
          month: { in: sixMonths },
          categoryId: { not: null },
        },
        select: { month: true, categoryId: true, amount: true },
      }),
    ]);

  const balancesMap = await getWalletBalancesMap(
    user.id,
    wallets.map((w) => w.id)
  );

  let liquidWalletBalance = 0;
  for (const w of wallets) {
    if (!w.isLiquid) continue;
    const totals = balancesMap.get(w.id) ?? { incomeTotal: 0n, expenseTotal: 0n };
    liquidWalletBalance += bigIntToNumber(
      calculateWalletBalance({
        openingBalance: w.openingBalance,
        incomeTotal: totals.incomeTotal,
        expenseTotal: totals.expenseTotal,
      })
    );
  }

  const emergencyGoalSaved = emergencyGoals.reduce(
    (acc, g) => acc + g.contributions.reduce((s, c) => s + bigIntToNumber(c.amount), 0),
    0
  );

  const scheduledMonthlyDebt = activePayables.reduce(
    (acc, d) => acc + (d.monthlyInstallment ? bigIntToNumber(d.monthlyInstallment) : 0),
    0
  );

  const computeForMonth = (monthKey: string) => {
    const p = getPeriodRangeForMonth(monthKey, user.periodStartDay);
    const m1 = getPreviousMonthKey(monthKey);
    const m2 = getPreviousMonthKey(m1);
    const threeMonthStart = getPeriodRangeForMonth(m2, user.periodStartDay).startUtc;

    let income = 0;
    let expense = 0;
    let actualDebtPaymentsThisPeriod = 0;
    let threeMonthExpenseTotal = 0;
    const catExpense = new Map<string, number>();

    for (const t of allRecentTx) {
      const ts = t.occurredOn.getTime();
      const amt = bigIntToNumber(t.amount);
      if (ts >= threeMonthStart.getTime() && ts <= p.endUtc.getTime() && t.kind === TransactionKind.expense) {
        threeMonthExpenseTotal += amt;
      }
      if (ts >= p.startUtc.getTime() && ts <= p.endUtc.getTime()) {
        if (t.kind === TransactionKind.income) {
          income += amt;
        } else if (t.kind === TransactionKind.expense) {
          expense += amt;
          catExpense.set(t.categoryId, (catExpense.get(t.categoryId) ?? 0) + amt);
          if (t.debtPaymentId) actualDebtPaymentsThisPeriod += amt;
        }
      }
    }

    const avg3MonthExpense = Math.round(threeMonthExpenseTotal / 3);
    const monthBudgets = allRecentBudgets.filter((b) => b.month === monthKey);
    const compliant = monthBudgets.filter((b) => {
      const spent = catExpense.get(b.categoryId!) ?? 0;
      return spent <= bigIntToNumber(b.amount);
    }).length;

    const monthlyDebtInstallment =
      scheduledMonthlyDebt > 0 ? scheduledMonthlyDebt : actualDebtPaymentsThisPeriod;

    return calculateFinancialHealth({
      monthlyIncome: income,
      monthlyExpense: expense,
      liquidWalletBalance,
      emergencyGoalSaved,
      avg3MonthExpense,
      monthlyDebtInstallment,
      budgetedCategoriesTotal: monthBudgets.length,
      budgetedCategoriesCompliant: compliant,
    });
  };

  if (!earliestTx || daysOfData < 28) {
    return {
      insufficientData: true,
      daysOfData,
      daysRequired: 28,
      earliestTransactionDate: earliestTx ? formatDateOnly(earliestTx.occurredOn) : null,
      score: null,
      label: 'Data belum cukup',
      indicators: [],
      recommendations: [
        `Catat transaksi minimal selama 1 bulan (${Math.max(0, 28 - daysOfData)} hari lagi) agar Skor Kesehatan Keuangan dapat dihitung secara akurat.`,
      ],
      sixMonthTrend: [],
    };
  }

  const currentHealth = computeForMonth(currentPeriod.monthKey);
  const sixMonthTrend = sixMonths.map((mk) => {
    const p = getPeriodRangeForMonth(mk, user.periodStartDay);
    const hasDataInOrBefore = earliestTx.occurredOn.getTime() <= p.endUtc.getTime();
    const res = hasDataInOrBefore ? computeForMonth(mk) : null;
    return {
      monthKey: mk,
      label: shortMonth(mk),
      score: res ? res.score : null,
    };
  });

  return {
    insufficientData: false,
    daysOfData,
    daysRequired: 28,
    earliestTransactionDate: formatDateOnly(earliestTx.occurredOn),
    score: currentHealth.score,
    label: currentHealth.label,
    indicators: currentHealth.indicators,
    recommendations: currentHealth.recommendations,
    sixMonthTrend,
  };
}

export async function healthRoutes(app: FastifyInstance) {
  app.get('/reports/financial-health', { preHandler: [requireAuthCompleted] }, async (request) => {
    return computeUserFinancialHealth(request.user!);
  });
}
