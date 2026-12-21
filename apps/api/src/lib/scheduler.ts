import { DebtStatus, GoalStatus, TransactionKind } from '@prisma/client';
import * as webpush from 'web-push';
import { config } from '../config.js';
import { bigIntToNumber } from './balance.js';
import { calculateGoalMetrics } from './financeMath.js';
import {
  formatDateOnly,
  getCurrentPeriodRange,
  getTodayWibString,
  parseDateOnly,
} from './period.js';
import { prisma } from './prisma.js';
import { advanceRecurringDate } from './recurringMath.js';

export interface RecurringTemplateData {
  name: string;
  kind: 'income' | 'expense';
  amount: number;
  walletId: string;
  categoryId: string;
  note: string;
  anchorDay?: number;
}

let vapidConfigured = false;
if (config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY);
    vapidConfigured = true;
  } catch {
    vapidConfigured = false;
  }
}

export function isWebPushReady(): boolean {
  return vapidConfigured;
}

async function sendWebPushToUser(userId: string, payload: { title: string; body: string; link?: string }) {
  if (!vapidConfigured) return;
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  if (subs.length === 0) return;

  const message = JSON.stringify(payload);
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        message
      );
    } catch (err: unknown) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
      }
    }
  }
}

async function createDedupedNotification(params: {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  dedupeKey: string;
}) {
  const existing = await prisma.notification.findUnique({
    where: {
      userId_dedupeKey: { userId: params.userId, dedupeKey: params.dedupeKey },
    },
  });
  if (existing) return null;

  const created = await prisma.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      link: params.link ?? null,
      dedupeKey: params.dedupeKey,
    },
  });

  await sendWebPushToUser(params.userId, {
    title: created.title,
    body: created.body,
    link: created.link ?? undefined,
  });

  return created;
}

/**
 * FR-REC-02: Generates due transactions for active recurring rules up to today (WIB).
 * Idempotent per ruleId + date via transactions.clientId.
 */
export async function runDueRecurringRules(targetUserId?: string): Promise<number> {
  const todayStr = getTodayWibString();
  const todayUtc = parseDateOnly(todayStr);

  const dueRules = await prisma.recurringRule.findMany({
    where: {
      isActive: true,
      nextRunOn: { lte: todayUtc },
      ...(targetUserId ? { userId: targetUserId } : {}),
    },
  });

  let createdCount = 0;

  for (const rule of dueRules) {
    const tpl = rule.template as unknown as RecurringTemplateData;
    if (!tpl || !tpl.walletId || !tpl.categoryId || !tpl.amount) continue;

    // Verify wallet & category still belong to user
    const [wallet, category] = await Promise.all([
      prisma.wallet.findFirst({ where: { id: tpl.walletId, userId: rule.userId, isArchived: false } }),
      prisma.category.findFirst({
        where: { id: tpl.categoryId, userId: rule.userId, isArchived: false, isSystem: false },
      }),
    ]);

    if (!wallet || !category) continue;

    let runDateStr = formatDateOnly(rule.nextRunOn);
    const endDateStr = rule.endOn ? formatDateOnly(rule.endOn) : null;
    let safetyCounter = 0;

    while (runDateStr <= todayStr && safetyCounter < 12) {
      if (endDateStr && runDateStr > endDateStr) {
        await prisma.recurringRule.update({
          where: { id: rule.id },
          data: { isActive: false },
        });
        break;
      }

      const clientId = `rec:${rule.id}:${runDateStr}`;
      const exists = await prisma.transaction.findUnique({
        where: { userId_clientId: { userId: rule.userId, clientId } },
      });

      if (!exists) {
        await prisma.transaction.create({
          data: {
            userId: rule.userId,
            walletId: wallet.id,
            categoryId: category.id,
            kind: tpl.kind === 'income' ? TransactionKind.income : TransactionKind.expense,
            amount: BigInt(Math.round(tpl.amount)),
            occurredOn: parseDateOnly(runDateStr),
            note: tpl.note || tpl.name || 'Transaksi berulang',
            recurringRuleId: rule.id,
            clientId,
          },
        });
        createdCount++;

        await createDedupedNotification({
          userId: rule.userId,
          type: 'recurring',
          title: `Transaksi berulang tercatat: ${tpl.name}`,
          body: `${tpl.kind === 'income' ? 'Pemasukan' : 'Pengeluaran'} Rp ${new Intl.NumberFormat('id-ID').format(tpl.amount)} dicatat otomatis pada ${runDateStr}.`,
          link: '/transaksi',
          dedupeKey: `rec-notif:${rule.id}:${runDateStr}`,
        });
      }

      runDateStr = advanceRecurringDate(runDateStr, rule.frequency, tpl.anchorDay);
      safetyCounter++;
    }

    const stillActive = !(endDateStr && runDateStr > endDateStr);
    await prisma.recurringRule.update({
      where: { id: rule.id },
      data: {
        nextRunOn: parseDateOnly(runDateStr),
        isActive: stillActive,
      },
    });
  }

  return createdCount;
}

/**
 * FR-NTF-01: Generates reminders for upcoming/overdue debts, budget thresholds, and monthly goal deposits.
 */
export async function generateRemindersForUser(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, periodStartDay: true, budgetWarningThreshold: true },
  });
  if (!user) return;

  const todayStr = getTodayWibString();
  const todayUtc = parseDateOnly(todayStr);
  const in7DaysUtc = new Date(todayUtc.getTime() + 7 * 24 * 60 * 60 * 1000);
  const period = getCurrentPeriodRange(user.periodStartDay);

  // 1. Debt due date reminders (overdue or within 7 days)
  const activeDebts = await prisma.debt.findMany({
    where: {
      userId,
      status: DebtStatus.active,
      dueDate: { lte: in7DaysUtc },
    },
    include: { payments: { select: { amount: true } } },
  });

  for (const d of activeDebts) {
    if (!d.dueDate) continue;
    const paid = d.payments.reduce((acc, p) => acc + bigIntToNumber(p.amount), 0);
    const remaining = Math.max(0, bigIntToNumber(d.principal) - paid);
    if (remaining <= 0) continue;

    const dueStr = formatDateOnly(d.dueDate);
    const isOverdue = d.dueDate.getTime() < todayUtc.getTime();
    const isPayable = d.direction === 'payable';

    await createDedupedNotification({
      userId,
      type: 'debt_due',
      title: isPayable
        ? isOverdue
          ? `Utang melewati tanggal akhir: ${d.counterparty}`
          : `Utang mendekati tanggal akhir: ${d.counterparty}`
        : isOverdue
          ? `Piutang terlambat: ${d.counterparty}`
          : `Piutang segera jatuh tempo: ${d.counterparty}`,
      body: isPayable
        ? `Sisa Rp ${new Intl.NumberFormat('id-ID').format(remaining)} dengan tanggal akhir ${dueStr}.`
        : `Sisa Rp ${new Intl.NumberFormat('id-ID').format(remaining)} dengan jatuh tempo ${dueStr}.`,
      link: '/utang',
      dedupeKey: `debt:${d.id}:${isOverdue ? 'overdue' : 'soon'}:${period.monthKey}`,
    });
  }

  // 2. Budget threshold warnings / exceeded
  const [budgets, spentRows] = await Promise.all([
    prisma.budget.findMany({
      where: { userId, month: period.monthKey, categoryId: { not: null } },
      include: { category: { select: { name: true } } },
    }),
    prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        userId,
        kind: TransactionKind.expense,
        deletedAt: null,
        isAdjustment: false,
        goalContributionId: null,
        transferPairId: null,
        occurredOn: { gte: period.startUtc, lte: period.endUtc },
      },
      _sum: { amount: true },
    }),
  ]);

  const spentMap = new Map<string, number>();
  for (const r of spentRows) {
    spentMap.set(r.categoryId, bigIntToNumber(r._sum.amount ?? 0n));
  }

  for (const b of budgets) {
    const limit = bigIntToNumber(b.amount);
    const spent = spentMap.get(b.categoryId!) ?? 0;
    if (limit <= 0) continue;
    const pct = Math.round((spent / limit) * 100);
    const catName = b.category?.name ?? 'Kategori';

    if (pct >= 100) {
      await createDedupedNotification({
        userId,
        type: 'budget_exceeded',
        title: `Anggaran ${catName} terlampaui (${pct}%)`,
        body: `Pengeluaran Rp ${new Intl.NumberFormat('id-ID').format(spent)} telah melewati batas Rp ${new Intl.NumberFormat('id-ID').format(limit)}.`,
        link: '/anggaran',
        dedupeKey: `budget-100:${b.id}:${period.monthKey}`,
      });
    } else if (pct >= user.budgetWarningThreshold) {
      await createDedupedNotification({
        userId,
        type: 'budget_warning',
        title: `Anggaran ${catName} mencapai ${pct}%`,
        body: `Terpakai Rp ${new Intl.NumberFormat('id-ID').format(spent)} dari batas Rp ${new Intl.NumberFormat('id-ID').format(limit)}.`,
        link: '/anggaran',
        dedupeKey: `budget-warn:${b.id}:${period.monthKey}`,
      });
    }
  }

  // 3. Monthly goal deposit reminder (if active goal with targetDate has no deposit in current period)
  const activeGoals = await prisma.goal.findMany({
    where: { userId, status: GoalStatus.active, targetDate: { not: null } },
    include: { contributions: true },
  });

  for (const g of activeGoals) {
    const saved = g.contributions.reduce((acc, c) => acc + bigIntToNumber(c.amount), 0);
    const hasContribThisPeriod = g.contributions.some(
      (c) =>
        c.contributedOn.getTime() >= period.startUtc.getTime() &&
        c.contributedOn.getTime() <= period.endUtc.getTime()
    );
    if (hasContribThisPeriod) continue;

    const metrics = calculateGoalMetrics({
      targetAmount: bigIntToNumber(g.targetAmount),
      savedAmount: saved,
      targetDate: g.targetDate ? formatDateOnly(g.targetDate) : null,
      todayWib: todayStr,
      last3MonthsSavedTotal: 0,
    });

    if (metrics.requiredMonthlySaving && metrics.requiredMonthlySaving > 0) {
      await createDedupedNotification({
        userId,
        type: 'goal_reminder',
        title: `Pengingat setoran target: ${g.name}`,
        body: `Kebutuhan setoran periode ini Rp ${new Intl.NumberFormat('id-ID').format(metrics.requiredMonthlySaving)} agar sesuai rencana.`,
        link: '/target',
        dedupeKey: `goal-rem:${g.id}:${period.monthKey}`,
      });
    }
  }
}

export function startBackgroundScheduler(logger?: { info: (msg: string) => void; error: (err: unknown) => void }) {
  const tick = async () => {
    try {
      const created = await runDueRecurringRules();
      if (created > 0) {
        logger?.info(`Scheduler: ${created} transaksi berulang dibuat otomatis.`);
      }
      const activeUsers = await prisma.user.findMany({
        where: { isActive: true },
        select: { id: true },
      });
      for (const u of activeUsers) {
        await generateRemindersForUser(u.id);
      }
    } catch (err) {
      logger?.error(err);
    }
  };

  // Run shortly after startup, then every 15 minutes
  const bootTimer = setTimeout(() => {
    void tick();
  }, 3000);
  bootTimer.unref();

  const interval = setInterval(() => {
    void tick();
  }, 15 * 60 * 1000);
  interval.unref();

  return () => {
    clearTimeout(bootTimer);
    clearInterval(interval);
  };
}
