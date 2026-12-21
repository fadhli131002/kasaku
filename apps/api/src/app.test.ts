import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { hashPassword } from './lib/password.js';
import { provisionUserDefaults } from './lib/defaults.js';

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) return '';
  const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
  return arr.map((c) => c.split(';')[0]).join('; ');
}

describe('API integration & user data isolation (PRD 9.5 & 9.6)', () => {
  let app: FastifyInstance;
  let householdId: string;
  let userAId: string;
  let userBId: string;
  let cookieA: string;
  let cookieB: string;

  const suffix = Date.now().toString(36);
  const userAName = `test_a_${suffix}`;
  const userBName = `test_b_${suffix}`;
  const pass = 'TestPassword123!';

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();

    const hh = await prisma.household.create({ data: { name: `Test HH ${suffix}` } });
    householdId = hh.id;

    const hash = await hashPassword(pass);

    const a = await prisma.user.create({
      data: {
        householdId,
        username: userAName,
        displayName: 'User A',
        passwordHash: hash,
        role: 'admin',
        isActive: true,
        mustChangePassword: false,
      },
    });
    const b = await prisma.user.create({
      data: {
        householdId,
        username: userBName,
        displayName: 'User B',
        passwordHash: hash,
        role: 'member',
        isActive: true,
        mustChangePassword: false,
      },
    });
    userAId = a.id;
    userBId = b.id;

    await provisionUserDefaults(prisma, userAId);
    await provisionUserDefaults(prisma, userBId);

    const loginA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: userAName, password: pass },
    });
    expect(loginA.statusCode).toBe(200);
    cookieA = extractCookieHeader(loginA.headers['set-cookie']);

    const loginB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: userBName, password: pass },
    });
    expect(loginB.statusCode).toBe(200);
    cookieB = extractCookieHeader(loginB.headers['set-cookie']);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
    await prisma.household.delete({ where: { id: householdId } }).catch(() => {});
    await app.close();
    await prisma.$disconnect();
  });

  it('enforces strict data isolation between User A (Admin) and User B (Member)', async () => {
    // User B creates a wallet and a transaction
    const wRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers: { cookie: cookieB },
      payload: { name: 'Bank Rahasia B', type: 'bank', openingBalance: 1_000_000 },
    });
    expect(wRes.statusCode).toBe(201);
    const walletB = wRes.json().wallet;

    const catsBRes = await app.inject({
      method: 'GET',
      url: '/api/v1/categories?kind=expense',
      headers: { cookie: cookieB },
    });
    const catB = catsBRes.json().categories[0];

    const trxRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieB },
      payload: {
        kind: 'expense',
        amount: 75_000,
        occurredOn: '2026-12-21',
        walletId: walletB.id,
        categoryId: catB.id,
        note: 'Transaksi pribadi B',
        clientId: `idem-${suffix}`,
      },
    });
    expect(trxRes.statusCode).toBe(201);
    const trxB = trxRes.json().transaction;

    // Idempotent duplicate POST with same clientId returns 200 without duplicating
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieB },
      payload: {
        kind: 'expense',
        amount: 75_000,
        occurredOn: '2026-12-21',
        walletId: walletB.id,
        categoryId: catB.id,
        note: 'Transaksi pribadi B',
        clientId: `idem-${suffix}`,
      },
    });
    expect(dupRes.statusCode).toBe(200);
    expect(dupRes.json().transaction.id).toBe(trxB.id);

    // User A (Admin) can READ User B's transaction (read-only family oversight),
    // but CANNOT update or delete User B's transaction or wallet!
    const aReadTrx = await app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${trxB.id}`,
      headers: { cookie: cookieA },
    });
    expect(aReadTrx.statusCode).toBe(200);
    expect(aReadTrx.json().transaction.recordedBy.isSelf).toBe(false);

    const aDelTrx = await app.inject({
      method: 'DELETE',
      url: `/api/v1/transactions/${trxB.id}`,
      headers: { cookie: cookieA },
    });
    expect(aDelTrx.statusCode).toBe(404);

    const aPatchWallet = await app.inject({
      method: 'PATCH',
      url: `/api/v1/wallets/${walletB.id}`,
      headers: { cookie: cookieA },
      payload: { name: 'Dibajak' },
    });
    expect(aPatchWallet.statusCode).toBe(404);

    const aListWallets = await app.inject({
      method: 'GET',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
    });
    const aWalletIds = aListWallets.json().wallets.map((w: { id: string }) => w.id);
    expect(aWalletIds).not.toContain(walletB.id);
  });

  it('computes wallet balance, excludes balance adjustments from cashflow summary, and supports soft-delete undo', async () => {
    const wRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
      payload: { name: 'Rekening A', type: 'bank', openingBalance: 500_000 },
    });
    expect(wRes.statusCode).toBe(201);
    const walletA = wRes.json().wallet;

    const catsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/categories?kind=expense',
      headers: { cookie: cookieA },
    });
    const expCat = catsRes.json().categories[0];

    const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    // Create expense 100,000 -> balance should be 400,000
    const trxRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieA },
      payload: {
        kind: 'expense',
        amount: 100_000,
        occurredOn: today,
        walletId: walletA.id,
        categoryId: expCat.id,
        note: 'Makan siang',
      },
    });
    expect(trxRes.statusCode).toBe(201);
    const trxId = trxRes.json().transaction.id;

    // Adjust balance to 450,000 (+50,000 correction)
    const adjRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wallets/${walletA.id}/adjust`,
      headers: { cookie: cookieA },
      payload: { targetBalance: 450_000, occurredOn: today, note: 'Koreksi saldo' },
    });
    expect(adjRes.statusCode).toBe(201);
    expect(adjRes.json().difference).toBe(50_000);

    // Dashboard summary must show totalActiveBalance = 450,000, periodExpense = 100,000, periodIncome = 0 (adjustment excluded!)
    const summaryRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/summary',
      headers: { cookie: cookieA },
    });
    expect(summaryRes.statusCode).toBe(200);
    const summary = summaryRes.json();
    expect(summary.totalActiveBalance).toBe(450_000);
    expect(summary.periodIncome).toBe(0);
    expect(summary.periodExpense).toBe(100_000);

    // Soft delete + restore undo
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/transactions/${trxId}`,
      headers: { cookie: cookieA },
    });
    expect(delRes.statusCode).toBe(200);

    const afterDelSummary = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/dashboard/summary',
        headers: { cookie: cookieA },
      })
    ).json();
    expect(afterDelSummary.periodExpense).toBe(0);

    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/v1/transactions/${trxId}/restore`,
      headers: { cookie: cookieA },
    });
    expect(restoreRes.statusCode).toBe(200);

    const afterRestoreSummary = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/dashboard/summary',
        headers: { cookie: cookieA },
      })
    ).json();
    expect(afterRestoreSummary.periodExpense).toBe(100_000);
  });

  it('tracks monthly budgets, copies previous month budgets, and generates monthly report + CSV', async () => {
    const catsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/categories?kind=expense',
      headers: { cookie: cookieA },
    });
    const expCat = catsRes.json().categories[0];
    const currentMonth = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 7);

    // Set category budget = 100,000 (already spent 100,000 in previous test -> exceeded!)
    const putBudget = await app.inject({
      method: 'PUT',
      url: '/api/v1/budgets',
      headers: { cookie: cookieA },
      payload: { month: currentMonth, categoryId: expCat.id, amount: 100_000 },
    });
    expect(putBudget.statusCode).toBe(201);

    const getBudgets = await app.inject({
      method: 'GET',
      url: `/api/v1/budgets?month=${currentMonth}`,
      headers: { cookie: cookieA },
    });
    expect(getBudgets.statusCode).toBe(200);
    const bJson = getBudgets.json();
    expect(bJson.items.length).toBeGreaterThanOrEqual(1);
    const targetItem = bJson.items.find((i: { categoryId: string }) => i.categoryId === expCat.id);
    expect(targetItem.spent).toBe(100_000);
    expect(targetItem.status).toBe('exceeded');

    // Copy to next month
    const [y, m] = currentMonth.split('-').map(Number);
    const nextMonth = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
    const copyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/budgets/copy-previous',
      headers: { cookie: cookieA },
      payload: { month: nextMonth },
    });
    expect(copyRes.statusCode).toBe(200);
    expect(copyRes.json().copiedCount).toBeGreaterThanOrEqual(1);

    // Monthly report JSON & CSV
    const repRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/monthly?month=${currentMonth}`,
      headers: { cookie: cookieA },
    });
    expect(repRes.statusCode).toBe(200);
    const rep = repRes.json();
    expect(rep.summary.totalExpense).toBe(100_000);
    expect(rep.sixMonthTrend.length).toBe(6);
    expect(rep.dailyBalanceTrend.length).toBeGreaterThanOrEqual(28);

    const csvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/monthly/csv?month=${currentMonth}`,
      headers: { cookie: cookieA },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain('RINGKASAN LAPORAN BULANAN');
    expect(csvRes.body).toContain('Total Pengeluaran,100000');

    // User B cannot see User A's budget
    const bBudgets = await app.inject({
      method: 'GET',
      url: `/api/v1/budgets?month=${currentMonth}`,
      headers: { cookie: cookieB },
    });
    expect(bBudgets.json().items.length).toBe(0);
  });

  it('handles goals + wallet-linked contribution (excluded from expenses), KPR sim, debts auto-paid, and financial health', async () => {
    const walletsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
    });
    const walletA = walletsRes.json().wallets[0];

    // 1. Create Emergency Goal + wallet-linked contribution
    const gRes = await app.inject({
      method: 'POST',
      url: '/api/v1/goals',
      headers: { cookie: cookieA },
      payload: {
        type: 'emergency',
        name: 'Dana Darurat A',
        targetAmount: 10_000_000,
        sourceWalletId: walletA.id,
      },
    });
    expect(gRes.statusCode).toBe(201);
    const goalId = gRes.json().goal.id;

    const beforeSummary = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/dashboard/summary',
        headers: { cookie: cookieA },
      })
    ).json();

    const contribRes = await app.inject({
      method: 'POST',
      url: `/api/v1/goals/${goalId}/contributions`,
      headers: { cookie: cookieA },
      payload: {
        amount: 200_000,
        linkWalletTransaction: true,
        walletId: walletA.id,
      },
    });
    expect(contribRes.statusCode).toBe(201);

    const afterSummary = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/dashboard/summary',
        headers: { cookie: cookieA },
      })
    ).json();

    // FR-GOL-02: Wallet balance drops by 200k, goalsTotalSaved increases by 200k, periodExpense UNCHANGED!
    expect(afterSummary.totalActiveBalance).toBe(beforeSummary.totalActiveBalance - 200_000);
    expect(afterSummary.goalsTotalSaved).toBe(beforeSummary.goalsTotalSaved + 200_000);
    expect(afterSummary.periodExpense).toBe(beforeSummary.periodExpense);

    // 2. KPR Simulation
    const kprRes = await app.inject({
      method: 'POST',
      url: '/api/v1/goals/mortgage-simulation',
      headers: { cookie: cookieA },
      payload: {
        housePrice: 500_000_000,
        downPaymentPercent: 20,
        tenorYears: 15,
        annualInterestRate: 9,
      },
    });
    expect(kprRes.statusCode).toBe(200);
    expect(kprRes.json().simulation.loanPrincipal).toBe(400_000_000);
    expect(kprRes.json().simulation.monthlyInstallment).toBeGreaterThan(4_000_000);

    // 3. Debt creation + full payment auto-marks status = paid
    const dRes = await app.inject({
      method: 'POST',
      url: '/api/v1/debts',
      headers: { cookie: cookieA },
      payload: {
        direction: 'payable',
        counterparty: 'Pinjaman Teman',
        principal: 150_000,
        monthlyInstallment: 50_000,
      },
    });
    expect(dRes.statusCode).toBe(201);
    const debtId = dRes.json().debt.id;

    const payRes = await app.inject({
      method: 'POST',
      url: `/api/v1/debts/${debtId}/payments`,
      headers: { cookie: cookieA },
      payload: {
        amount: 150_000,
        linkWalletTransaction: true,
        walletId: walletA.id,
      },
    });
    expect(payRes.statusCode).toBe(201);
    expect(payRes.json().status).toBe('paid');
    expect(payRes.json().remainingAmount).toBe(0);

    // 4. Financial health (< 28 days of data -> insufficientData = true)
    const healthRes = await app.inject({
      method: 'GET',
      url: '/api/v1/reports/financial-health',
      headers: { cookie: cookieA },
    });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().insufficientData).toBe(true);
    expect(healthRes.json().label).toBe('Data belum cukup');

    // User B cannot see User A's goals or debts
    const bGoals = await app.inject({
      method: 'GET',
      url: '/api/v1/goals',
      headers: { cookie: cookieB },
    });
    expect(bGoals.json().goals.length).toBe(0);

    const bDebts = await app.inject({
      method: 'GET',
      url: '/api/v1/debts',
      headers: { cookie: cookieB },
    });
    expect(bDebts.json().debts.length).toBe(0);
  });

  it('supports wallet transfers, recurring transactions, notifications, XLSX export, and monthly PDF report (Fase 2)', async () => {
    // Create second wallet for User A
    const w2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
      payload: { name: 'GoPay A', type: 'ewallet', openingBalance: 100_000 },
    });
    expect(w2Res.statusCode).toBe(201);
    const wallet2 = w2Res.json().wallet;

    const allW = (
      await app.inject({ method: 'GET', url: '/api/v1/wallets', headers: { cookie: cookieA } })
    ).json();
    const wallet1 = allW.wallets.find((w: { id: string }) => w.id !== wallet2.id);

    const beforeSum = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/dashboard/summary',
        headers: { cookie: cookieA },
      })
    ).json();

    const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    // 1. Transfer 50,000 from wallet1 -> wallet2
    const trfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions/transfer',
      headers: { cookie: cookieA },
      payload: {
        fromWalletId: wallet1.id,
        toWalletId: wallet2.id,
        amount: 50_000,
        adminFee: 0,
        occurredOn: today,
        note: 'Top up e-wallet',
      },
    });
    expect(trfRes.statusCode).toBe(201);

    const afterSum = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/dashboard/summary',
        headers: { cookie: cookieA },
      })
    ).json();

    // Total balance and period income/expense must stay unchanged on internal transfer!
    expect(afterSum.totalActiveBalance).toBe(beforeSum.totalActiveBalance);
    expect(afterSum.periodIncome).toBe(beforeSum.periodIncome);
    expect(afterSum.periodExpense).toBe(beforeSum.periodExpense);

    // 2. Recurring transaction due today auto-generates 1 transaction
    const catsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/categories?kind=expense',
      headers: { cookie: cookieA },
    });
    const expCat = catsRes.json().categories[0];

    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/recurring',
      headers: { cookie: cookieA },
      payload: {
        name: 'Internet Bulanan',
        kind: 'expense',
        amount: 250_000,
        walletId: wallet1.id,
        categoryId: expCat.id,
        frequency: 'monthly',
        startOn: today,
      },
    });
    expect(recRes.statusCode).toBe(201);
    expect(recRes.json().generatedNow).toBe(1);

    // 3. Notifications center
    const notifRes = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { cookie: cookieA },
    });
    expect(notifRes.statusCode).toBe(200);
    expect(notifRes.json().notifications.length).toBeGreaterThanOrEqual(1);

    // 4. Export XLSX & Monthly PDF
    const xlsxRes = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/transactions?format=xlsx',
      headers: { cookie: cookieA },
    });
    expect(xlsxRes.statusCode).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml');
    expect(xlsxRes.rawPayload.subarray(0, 2).toString('ascii')).toBe('PK');

    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/monthly/pdf?month=${today.slice(0, 7)}`,
      headers: { cookie: cookieA },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 4).toString('ascii')).toBe('%PDF');
  });

  it('supports Dana Keluarga shared wallets, Admin always monitoring members, and toggleable Admin visibility', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. Admin creates a "Dana Keluarga" shared wallet with Rp 1.000.000
    const createShared = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
      payload: {
        name: 'Dompet Belanja Keluarga',
        type: 'bank',
        openingBalance: 1_000_000,
        isLiquid: true,
        isFamilyShared: true,
      },
    });
    expect(createShared.statusCode).toBe(201);
    const sharedWalletId = createShared.json().wallet.id;
    expect(createShared.json().wallet.isFamilyShared).toBe(true);

    // 2. Member B sees the shared wallet in GET /wallets, but NOT Admin's private wallets
    const walletsB = await app.inject({
      method: 'GET',
      url: '/api/v1/wallets',
      headers: { cookie: cookieB },
    });
    const listB = walletsB.json().wallets as Array<{ id: string; name: string; isFamilyShared: boolean; isOwner: boolean; balance: number }>;
    const sharedInB = listB.find((w) => w.id === sharedWalletId);
    expect(sharedInB).toBeDefined();
    expect(sharedInB?.isFamilyShared).toBe(true);
    expect(sharedInB?.isOwner).toBe(false);
    expect(sharedInB?.balance).toBe(1_000_000);
    // Private admin wallets must NOT leak to Member B
    expect(listB.some((w) => w.name === 'Dompet Pribadi A')).toBe(false);

    // 3. Member B records an expense of Rp 150.000 on the shared Dana Keluarga wallet
    const catsB = await app.inject({
      method: 'GET',
      url: '/api/v1/categories?kind=expense',
      headers: { cookie: cookieB },
    });
    const catBId = catsB.json().categories[0].id;

    const memberSpend = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieB },
      payload: {
        kind: 'expense',
        amount: 150_000,
        occurredOn: today,
        walletId: sharedWalletId,
        categoryId: catBId,
        note: 'Belanja sayur mingguan',
      },
    });
    expect(memberSpend.statusCode).toBe(201);

    // Both Admin A and Member B see synchronized shared wallet balance = 850.000
    const walletsAAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
    });
    const sharedInA = (walletsAAfter.json().wallets as Array<{ id: string; balance: number }>).find(
      (w) => w.id === sharedWalletId
    );
    expect(sharedInA?.balance).toBe(850_000);

    // 4. Admin can ALWAYS monitor Member B's transactions & overview
    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/family/accessible-members',
      headers: { cookie: cookieA },
    });
    expect(adminList.statusCode).toBe(200);
    const memberEntry = (adminList.json().members as Array<{ id: string }>).find((m) => m.id === userBId);
    expect(memberEntry).toBeDefined();

    const adminMonitorB = await app.inject({
      method: 'GET',
      url: `/api/v1/family/members/${userBId}/overview`,
      headers: { cookie: cookieA },
    });
    expect(adminMonitorB.statusCode).toBe(200);
    expect(
      (adminMonitorB.json().transactions as Array<{ note: string }>).some(
        (t) => t.note === 'Belanja sayur mingguan'
      )
    ).toBe(true);

    // 5. Member B CANNOT monitor Admin A while shareOverviewWithMembers is false (default)
    const memberBlocked = await app.inject({
      method: 'GET',
      url: `/api/v1/family/members/${userAId}/overview`,
      headers: { cookie: cookieB },
    });
    expect(memberBlocked.statusCode).toBe(403);

    // 6. Admin toggles shareOverviewWithMembers = true -> Member B can now view Admin's overview!
    const toggleOn = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/profile',
      headers: { cookie: cookieA },
      payload: { shareOverviewWithMembers: true },
    });
    expect(toggleOn.statusCode).toBe(200);
    expect(toggleOn.json().user.shareOverviewWithMembers).toBe(true);

    const memberAllowed = await app.inject({
      method: 'GET',
      url: `/api/v1/family/members/${userAId}/overview`,
      headers: { cookie: cookieB },
    });
    expect(memberAllowed.statusCode).toBe(200);
    expect(memberAllowed.json().member.id).toBe(userAId);
    expect(memberAllowed.json().wallets.length).toBeGreaterThanOrEqual(1);
  });

  it('synchronizes inter-member bank transfers (Admin BCA -> Member Mandiri) and consolidated family report without double-counting', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. Admin creates BCA wallet with Rp 10.000.000, Member creates Mandiri wallet with Rp 0
    const bcaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers: { cookie: cookieA },
      payload: { name: 'BCA Utama', institution: 'BCA', type: 'bank', openingBalance: 10_000_000 },
    });
    expect(bcaRes.statusCode).toBe(201);
    const bcaId = bcaRes.json().wallet.id;
    expect(bcaRes.json().wallet.institution).toBe('BCA');

    const mandiriRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers: { cookie: cookieB },
      payload: { name: 'Mandiri Belanja', institution: 'Mandiri', type: 'bank', openingBalance: 0 },
    });
    expect(mandiriRes.statusCode).toBe(201);
    const mandiriId = mandiriRes.json().wallet.id;

    // 2. Snapshot consolidated family report BEFORE transfer
    const beforeRep = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/family/report?month=${today.slice(0, 7)}`,
        headers: { cookie: cookieA },
      })
    ).json();

    // 3. Admin transfers Rp 3.000.000 + Rp 2.500 admin fee from BCA -> Member's Mandiri
    const ftRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions/family-transfer',
      headers: { cookie: cookieA },
      payload: {
        fromWalletId: bcaId,
        toWalletId: mandiriId,
        amount: 3_000_000,
        adminFee: 2_500,
        occurredOn: today,
        note: 'Uang belanja bulanan',
      },
    });
    expect(ftRes.statusCode).toBe(201);

    // 4. Member spends Rp 200.000 from Mandiri
    const catsB = await app.inject({
      method: 'GET',
      url: '/api/v1/categories?kind=expense',
      headers: { cookie: cookieB },
    });
    const catBId = catsB.json().categories[0].id;

    const spendRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieB },
      payload: {
        kind: 'expense',
        amount: 200_000,
        occurredOn: today,
        walletId: mandiriId,
        categoryId: catBId,
        note: 'Beli beras & lauk',
      },
    });
    expect(spendRes.statusCode).toBe(201);

    // 5. Verify consolidated family report is 100% synchronized!
    const afterRep = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/family/report?month=${today.slice(0, 7)}`,
        headers: { cookie: cookieA },
      })
    ).json();

    // Total family balance dropped ONLY by real spend (200k) + bank fee (2.5k) = 202.5k!
    expect(afterRep.summary.totalFamilyBalance).toBe(beforeRep.summary.totalFamilyBalance - 202_500);
    // Total family expense increased ONLY by 202.5k (NOT 3.202.5k — zero double-counting!)
    expect(afterRep.summary.totalExpense).toBe(beforeRep.summary.totalExpense + 202_500);

    // Exact money locations check
    const locs = afterRep.moneyLocations as Array<{ walletId: string; institution: string | null; balance: number }>;
    expect(locs.find((l) => l.walletId === bcaId)?.balance).toBe(6_997_500);
    expect(locs.find((l) => l.walletId === mandiriId)?.balance).toBe(2_800_000);
    const sumLocs = locs.reduce((acc, l) => acc + l.balance, 0);
    expect(sumLocs).toBe(afterRep.summary.totalFamilyBalance);

    // Transfer log recorded BCA -> Mandiri
    const transfers = afterRep.familyTransfers as Array<{ fromInstitution: string; toInstitution: string; amount: number }>;
    expect(transfers.some((t) => t.fromInstitution === 'BCA' && t.toInstitution === 'Mandiri' && t.amount === 3_000_000)).toBe(true);
  });

  it('supports optional proof/invoice PDF attachment on any transaction and household admin viewing', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const walletsB = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/wallets',
        headers: { cookie: cookieB },
      })
    ).json().wallets;
    const catsB = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/categories?kind=expense',
        headers: { cookie: cookieB },
      })
    ).json().categories;

    // 1. Member uploads an invoice PDF via /receipts/attachment (multipart)
    const boundary = '----KasakuTestBoundary999';
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n', 'utf8');
    const multipartBody = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="invoice-listrik.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
        'utf8'
      ),
      pdfBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]);

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts/attachment',
      headers: {
        cookie: cookieB,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipartBody,
    });
    expect(uploadRes.statusCode).toBe(201);
    const uploadedReceipt = uploadRes.json().receipt;
    expect(uploadedReceipt.mimeType).toBe('application/pdf');

    // 2. Member creates a transaction with the optional invoice attached
    const trxRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieB },
      payload: {
        kind: 'expense',
        amount: 75_000,
        occurredOn: today,
        walletId: walletsB[0].id,
        categoryId: catsB[0].id,
        note: 'Bayar tagihan listrik',
        receiptId: uploadedReceipt.id,
      },
    });
    expect(trxRes.statusCode).toBe(201);
    const createdTrx = trxRes.json().transaction;
    expect(createdTrx.receiptId).toBe(uploadedReceipt.id);
    expect(createdTrx.receiptMimeType).toBe('application/pdf');

    // 3. Both Member (owner) and Admin (same household) can open the invoice file
    const memberView = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${uploadedReceipt.id}/image`,
      headers: { cookie: cookieB },
    });
    expect(memberView.statusCode).toBe(200);
    expect(memberView.headers['content-type']).toContain('application/pdf');

    const adminView = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${uploadedReceipt.id}/image`,
      headers: { cookie: cookieA },
    });
    expect(adminView.statusCode).toBe(200);
    expect(adminView.headers['content-type']).toContain('application/pdf');

    // 4. Deleting the invoice keeps the transaction intact and clears receiptId
    const delProof = await app.inject({
      method: 'DELETE',
      url: `/api/v1/receipts/${uploadedReceipt.id}/image`,
      headers: { cookie: cookieB },
    });
    expect(delProof.statusCode).toBe(200);

    const checkTrx = await app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${createdTrx.id}`,
      headers: { cookie: cookieB },
    });
    expect(checkTrx.statusCode).toBe(200);
    expect(checkTrx.json().transaction.receiptId).toBeNull();
  });

  it('lets Admin see all member transactions in /transactions and control per-transaction visibleToFamily for Admin transactions', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const [walletsA, catsA, walletsB, catsB] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/v1/wallets', headers: { cookie: cookieA } }),
      app.inject({ method: 'GET', url: '/api/v1/categories?kind=expense', headers: { cookie: cookieA } }),
      app.inject({ method: 'GET', url: '/api/v1/wallets', headers: { cookie: cookieB } }),
      app.inject({ method: 'GET', url: '/api/v1/categories?kind=expense', headers: { cookie: cookieB } }),
    ]);

    const walletA = walletsA
      .json()
      .wallets.find((w: { isFamilyShared?: boolean }) => !w.isFamilyShared);
    expect(walletA).toBeTruthy();
    const catA = catsA.json().categories[0];
    const walletB = walletsB
      .json()
      .wallets.find((w: { isFamilyShared?: boolean }) => !w.isFamilyShared);
    expect(walletB).toBeTruthy();
    const catB = catsB.json().categories[0];

    // 1. Member records a transaction -> Admin immediately sees it in /transactions (all & family)
    const memberTrxRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieB },
      payload: {
        kind: 'expense',
        amount: 26_000,
        occurredOn: today,
        walletId: walletB.id,
        categoryId: catB.id,
        note: 'Beli bakso anggota',
      },
    });
    expect(memberTrxRes.statusCode).toBe(201);
    const memberTrxId = memberTrxRes.json().transaction.id;

    const adminListAll = await app.inject({
      method: 'GET',
      url: '/api/v1/transactions?scope=all',
      headers: { cookie: cookieA },
    });
    expect(adminListAll.statusCode).toBe(200);
    expect(
      adminListAll.json().transactions.some((t: { id: string }) => t.id === memberTrxId)
    ).toBe(true);

    // 2. Admin records a PRIVATE transaction (visibleToFamily: false) -> Member CANNOT see it
    const adminPrivRes = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { cookie: cookieA },
      payload: {
        kind: 'expense',
        amount: 333_000,
        occurredOn: today,
        walletId: walletA.id,
        categoryId: catA.id,
        note: 'Rahasia pribadi admin',
        visibleToFamily: false,
      },
    });
    expect(adminPrivRes.statusCode).toBe(201);
    const adminPrivId = adminPrivRes.json().transaction.id;

    const memberListBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/transactions?scope=all',
      headers: { cookie: cookieB },
    });
    expect(
      memberListBefore.json().transactions.some((t: { id: string }) => t.id === adminPrivId)
    ).toBe(false);

    const memberDirectPriv = await app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${adminPrivId}`,
      headers: { cookie: cookieB },
    });
    expect(memberDirectPriv.statusCode).toBe(404);

    // 3. Admin toggles visibleToFamily = true -> Member immediately sees it (read-only)
    const toggleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${adminPrivId}/visibility`,
      headers: { cookie: cookieA },
      payload: { visibleToFamily: true },
    });
    expect(toggleRes.statusCode).toBe(200);
    expect(toggleRes.json().transaction.visibleToFamily).toBe(true);

    const memberListAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/transactions?scope=family',
      headers: { cookie: cookieB },
    });
    expect(
      memberListAfter.json().transactions.some((t: { id: string }) => t.id === adminPrivId)
    ).toBe(true);

    // Member still cannot delete Admin's shared transaction or call /visibility
    const memberDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/transactions/${adminPrivId}`,
      headers: { cookie: cookieB },
    });
    expect(memberDel.statusCode).toBe(404);

    const memberToggle = await app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${memberTrxId}/visibility`,
      headers: { cookie: cookieB },
      payload: { visibleToFamily: false },
    });
    expect(memberToggle.statusCode).toBe(403);
  });
});
