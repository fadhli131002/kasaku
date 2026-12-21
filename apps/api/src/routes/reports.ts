import { FastifyInstance } from 'fastify';
import { TransactionKind, UserRole } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import {
  formatDateOnly,
  getCurrentPeriodRange,
  getPeriodRangeForMonth,
} from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';
import { classifyBudgetStatus, getPreviousMonthKey } from './budgets.js';

const monthRegex = /^\d{4}-\d{2}$/;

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

function formatShortMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${SHORT_MONTHS_ID[m - 1]} ${String(y).slice(-2)}`;
}

function getLastNMonthKeys(endMonthKey: string, count: number): string[] {
  const keys: string[] = [];
  let cursor = endMonthKey;
  for (let i = 0; i < count; i++) {
    keys.unshift(cursor);
    cursor = getPreviousMonthKey(cursor);
  }
  return keys;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function buildMonthlyReportData(user: {
  id: string;
  periodStartDay: number;
  budgetWarningThreshold: number;
}, monthKey: string) {
  const period = getPeriodRangeForMonth(monthKey, user.periodStartDay);
  const prevMonthKey = getPreviousMonthKey(monthKey);
  const prevPeriod = getPeriodRangeForMonth(prevMonthKey, user.periodStartDay);

  const sixMonthKeys = getLastNMonthKeys(monthKey, 6);
  const sixMonthStart = getPeriodRangeForMonth(sixMonthKeys[0], user.periodStartDay).startUtc;

  const [
    periodTransactions,
    prevGrouped,
    sixMonthTransactions,
    budgets,
    activeWallets,
    txBeforePeriod,
    goalContributions,
    debtPayments,
  ] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId: user.id,
        deletedAt: null,
        occurredOn: { gte: period.startUtc, lte: period.endUtc },
      },
      include: {
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
        wallet: { select: { id: true, name: true, type: true } },
      },
      orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.transaction.groupBy({
      by: ['kind'],
      where: {
        userId: user.id,
        deletedAt: null,
        isAdjustment: false,
        goalContributionId: null,
        transferPairId: null,
        occurredOn: { gte: prevPeriod.startUtc, lte: prevPeriod.endUtc },
      },
      _sum: { amount: true },
    }),
    prisma.transaction.findMany({
      where: {
        userId: user.id,
        deletedAt: null,
        isAdjustment: false,
        goalContributionId: null,
        transferPairId: null,
        occurredOn: { gte: sixMonthStart, lte: period.endUtc },
      },
      select: { kind: true, amount: true, occurredOn: true },
    }),
    prisma.budget.findMany({
      where: { userId: user.id, month: monthKey },
      include: { category: { select: { id: true, name: true } } },
    }),
    prisma.wallet.findMany({
      where: { userId: user.id, isArchived: false },
      select: { id: true, openingBalance: true },
    }),
    prisma.transaction.groupBy({
      by: ['kind'],
      where: {
        userId: user.id,
        deletedAt: null,
        wallet: { isArchived: false },
        occurredOn: { lt: period.startUtc },
      },
      _sum: { amount: true },
    }),
    prisma.goalContribution.findMany({
      where: {
        userId: user.id,
        contributedOn: { gte: period.startUtc, lte: period.endUtc },
      },
      include: { goal: { select: { id: true, name: true, targetAmount: true } } },
    }),
    prisma.debtPayment.findMany({
      where: {
        userId: user.id,
        paidOn: { gte: period.startUtc, lte: period.endUtc },
      },
      include: { debt: { select: { id: true, direction: true, counterparty: true } } },
    }),
  ]);

  const nonAdjPeriodTx = periodTransactions.filter(
    (t) => !t.isAdjustment && !t.goalContributionId && !t.transferPairId
  );

  let totalIncome = 0;
  let totalExpense = 0;
  const expenseMap = new Map<
    string,
    { categoryId: string; categoryName: string; amount: number; count: number }
  >();

  for (const t of nonAdjPeriodTx) {
    const amt = bigIntToNumber(t.amount);
    if (t.kind === TransactionKind.income) {
      totalIncome += amt;
    } else if (t.kind === TransactionKind.expense) {
      totalExpense += amt;
      const entry = expenseMap.get(t.categoryId) ?? {
        categoryId: t.categoryId,
        categoryName: t.category.name,
        amount: 0,
        count: 0,
      };
      entry.amount += amt;
      entry.count += 1;
      expenseMap.set(t.categoryId, entry);
    }
  }

  const netCashflow = totalIncome - totalExpense;
  const savingsRatio =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 1000) / 10 : null;

  let prevIncome = 0;
  let prevExpense = 0;
  for (const row of prevGrouped) {
    const val = bigIntToNumber(row._sum.amount ?? 0n);
    if (row.kind === TransactionKind.income) prevIncome += val;
    if (row.kind === TransactionKind.expense) prevExpense += val;
  }

  const pctDiff = (curr: number, prev: number) => {
    if (prev === 0) return curr === 0 ? 0 : null;
    return Math.round(((curr - prev) / prev) * 1000) / 10;
  };

  const expenseByCategory = Array.from(expenseMap.values())
    .sort((a, b) => b.amount - a.amount)
    .map((e) => ({
      ...e,
      percentage: totalExpense > 0 ? Math.round((e.amount / totalExpense) * 1000) / 10 : 0,
    }));

  const topTransactions = [...nonAdjPeriodTx]
    .sort((a, b) => Number(b.amount - a.amount))
    .slice(0, 5)
    .map((t) => ({
      id: t.id,
      kind: t.kind,
      amount: bigIntToNumber(t.amount),
      occurredOn: formatDateOnly(t.occurredOn),
      note: t.note,
      categoryName: t.category.name,
      walletName: t.wallet.name,
    }));

  // Budget realization
  const budgetItems = budgets
    .filter((b) => b.categoryId !== null)
    .map((b) => {
      const limit = bigIntToNumber(b.amount);
      const spent = expenseMap.get(b.categoryId!)?.amount ?? 0;
      const pct = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0;
      return {
        categoryId: b.categoryId!,
        categoryName: b.category?.name ?? 'Kategori',
        budgetAmount: limit,
        spentAmount: spent,
        percentage: pct,
        status: classifyBudgetStatus(spent, limit, user.budgetWarningThreshold),
      };
    })
    .sort((a, b) => b.percentage - a.percentage);

  const totalBudgetRow = budgets.find((b) => b.categoryId === null);

  // 6-month income vs expense trend
  const sixMonthRanges = sixMonthKeys.map((k) => getPeriodRangeForMonth(k, user.periodStartDay));
  const sixMonthTrend = sixMonthRanges.map((r) => {
    let inc = 0;
    let exp = 0;
    for (const t of sixMonthTransactions) {
      const ts = t.occurredOn.getTime();
      if (ts >= r.startUtc.getTime() && ts <= r.endUtc.getTime()) {
        const amt = bigIntToNumber(t.amount);
        if (t.kind === TransactionKind.income) inc += amt;
        if (t.kind === TransactionKind.expense) exp += amt;
      }
    }
    return {
      monthKey: r.monthKey,
      label: formatShortMonthLabel(r.monthKey),
      income: inc,
      expense: exp,
      net: inc - exp,
    };
  });

  // Daily running balance trend across the period
  const activeWalletIdSet = new Set(activeWallets.map((w) => w.id));
  let runningBalance = activeWallets.reduce((acc, w) => acc + bigIntToNumber(w.openingBalance), 0);
  for (const row of txBeforePeriod) {
    const val = bigIntToNumber(row._sum.amount ?? 0n);
    if (row.kind === TransactionKind.income) runningBalance += val;
    if (row.kind === TransactionKind.expense) runningBalance -= val;
  }

  const dailyDelta = new Map<string, number>();
  for (const t of periodTransactions) {
    if (!activeWalletIdSet.has(t.walletId)) continue;
    const key = formatDateOnly(t.occurredOn);
    const amt = bigIntToNumber(t.amount);
    const delta = t.kind === TransactionKind.income ? amt : t.kind === TransactionKind.expense ? -amt : 0;
    dailyDelta.set(key, (dailyDelta.get(key) ?? 0) + delta);
  }

  const dailyBalanceTrend: { date: string; dayLabel: string; balance: number }[] = [];
  const cursorDate = new Date(period.startUtc.getTime());
  while (cursorDate.getTime() <= period.endUtc.getTime()) {
    const key = formatDateOnly(cursorDate);
    runningBalance += dailyDelta.get(key) ?? 0;
    dailyBalanceTrend.push({
      date: key,
      dayLabel: String(cursorDate.getUTCDate()),
      balance: runningBalance,
    });
    cursorDate.setUTCDate(cursorDate.getUTCDate() + 1);
  }

  const goalsContributedTotal = goalContributions.reduce(
    (acc, gc) => acc + bigIntToNumber(gc.amount),
    0
  );
  const debtPaidTotal = debtPayments
    .filter((dp) => dp.debt.direction === 'payable')
    .reduce((acc, dp) => acc + bigIntToNumber(dp.amount), 0);
  const receivableCollectedTotal = debtPayments
    .filter((dp) => dp.debt.direction === 'receivable')
    .reduce((acc, dp) => acc + bigIntToNumber(dp.amount), 0);

  return {
    month: monthKey,
    period: {
      startDate: period.startDate,
      endDate: period.endDate,
      periodStartDay: user.periodStartDay,
    },
    summary: {
      totalIncome,
      totalExpense,
      netCashflow,
      savingsRatio,
    },
    comparison: {
      previousMonth: prevMonthKey,
      previousIncome: prevIncome,
      previousExpense: prevExpense,
      incomeDiff: totalIncome - prevIncome,
      incomeDiffPct: pctDiff(totalIncome, prevIncome),
      expenseDiff: totalExpense - prevExpense,
      expenseDiffPct: pctDiff(totalExpense, prevExpense),
    },
    expenseByCategory,
    topTransactions,
    budgetRealization: {
      overallLimit: totalBudgetRow ? bigIntToNumber(totalBudgetRow.amount) : null,
      items: budgetItems,
    },
    sixMonthTrend,
    dailyBalanceTrend,
    goalsSummary: {
      totalContributedThisMonth: goalsContributedTotal,
      contributionCount: goalContributions.length,
    },
    debtsSummary: {
      debtPaidThisMonth: debtPaidTotal,
      receivableCollectedThisMonth: receivableCollectedTotal,
      paymentCount: debtPayments.length,
    },
    transactionsForCsv: periodTransactions.map((t) => ({
      occurredOn: formatDateOnly(t.occurredOn),
      kind: t.isAdjustment
        ? 'Penyesuaian Saldo'
        : t.kind === TransactionKind.income
          ? 'Pemasukan'
          : 'Pengeluaran',
      category: t.category.name,
      wallet: t.wallet.name,
      amount: bigIntToNumber(t.amount),
      note: t.note,
    })),
  };
}

export interface ReportTargetUser {
  id: string;
  username: string;
  displayName: string;
  periodStartDay: number;
  budgetWarningThreshold: number;
  isSelf: boolean;
}

export async function resolveReportTargetUser(
  current: {
    id: string;
    username: string;
    displayName: string;
    role: UserRole;
    householdId: string;
    periodStartDay: number;
    budgetWarningThreshold: number;
  },
  memberId?: string
): Promise<ReportTargetUser> {
  if (!memberId || memberId === current.id) {
    return {
      id: current.id,
      username: current.username,
      displayName: current.displayName,
      periodStartDay: current.periodStartDay,
      budgetWarningThreshold: current.budgetWarningThreshold,
      isSelf: true,
    };
  }

  if (current.role !== UserRole.admin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Hanya Admin Keluarga yang dapat membuka laporan bulanan milik anggota lain.'
    );
  }

  const target = await prisma.user.findFirst({
    where: { id: memberId, householdId: current.householdId },
    select: {
      id: true,
      username: true,
      displayName: true,
      periodStartDay: true,
      budgetWarningThreshold: true,
    },
  });

  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'Anggota keluarga tidak ditemukan.');
  }

  return { ...target, isSelf: false };
}

export async function reportRoutes(app: FastifyInstance) {
  app.get('/reports/monthly', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        month: z.string().regex(monthRegex).optional(),
        memberId: z.string().min(1).optional(),
      })
      .parse(request.query);

    const target = await resolveReportTargetUser(request.user!, query.memberId);
    const monthKey = query.month ?? getCurrentPeriodRange(target.periodStartDay).monthKey;
    const report = await buildMonthlyReportData(target, monthKey);
    const { transactionsForCsv: _omit, ...publicReport } = report;
    return {
      ...publicReport,
      owner: {
        id: target.id,
        username: target.username,
        displayName: target.displayName,
        isSelf: target.isSelf,
      },
    };
  });

  app.get('/reports/monthly/csv', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const query = z
      .object({
        month: z.string().regex(monthRegex).optional(),
        memberId: z.string().min(1).optional(),
      })
      .parse(request.query);

    const target = await resolveReportTargetUser(request.user!, query.memberId);
    const monthKey = query.month ?? getCurrentPeriodRange(target.periodStartDay).monthKey;
    const report = await buildMonthlyReportData(target, monthKey);

    const lines: string[] = [];
    lines.push('RINGKASAN LAPORAN BULANAN');
    lines.push(`Akun,${escapeCsvCell(`${target.displayName} (@${target.username})`)}`);
    lines.push(`Bulan,${escapeCsvCell(report.month)}`);
    lines.push(`Periode,${escapeCsvCell(`${report.period.startDate} s.d. ${report.period.endDate}`)}`);
    lines.push(`Total Pemasukan,${report.summary.totalIncome}`);
    lines.push(`Total Pengeluaran,${report.summary.totalExpense}`);
    lines.push(`Selisih Bersih,${report.summary.netCashflow}`);
    lines.push(
      `Rasio Tabungan (%),${report.summary.savingsRatio !== null ? report.summary.savingsRatio : '-'}`
    );
    lines.push('');

    lines.push('PENGELUARAN PER KATEGORI');
    lines.push('Kategori,Jumlah Transaksi,Nominal (Rp),Persentase (%)');
    for (const c of report.expenseByCategory) {
      lines.push(
        [
          escapeCsvCell(c.categoryName),
          c.count,
          c.amount,
          c.percentage,
        ].join(',')
      );
    }
    lines.push('');

    lines.push('DAFTAR TRANSAKSI PERIODE');
    lines.push('Tanggal,Jenis,Kategori,Dompet,Nominal (Rp),Catatan');
    for (const t of report.transactionsForCsv) {
      lines.push(
        [
          escapeCsvCell(t.occurredOn),
          escapeCsvCell(t.kind),
          escapeCsvCell(t.category),
          escapeCsvCell(t.wallet),
          t.amount,
          escapeCsvCell(t.note),
        ].join(',')
      );
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const fileSuffix = target.isSelf ? report.month : `${target.username}-${report.month}`;
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header(
      'Content-Disposition',
      `attachment; filename="laporan-keuangan-${fileSuffix}.csv"`
    );
    return reply.send(csvContent);
  });
}
