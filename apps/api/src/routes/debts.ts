import { FastifyInstance } from 'fastify';
import { CategoryKind, DebtDirection, DebtStatus, Prisma, TransactionKind } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { formatDateOnly, getTodayWibString, parseDateOnly } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createDebtSchema = z.object({
  direction: z.enum(['payable', 'receivable']),
  counterparty: z.string().trim().min(1, 'Nama pihak wajib diisi.').max(80),
  principal: z.number().int().positive('Nominal pokok harus lebih dari 0.'),
  startDate: z.string().regex(dateRegex).optional(),
  dueDate: z.string().regex(dateRegex).nullable().optional(),
  monthlyInstallment: z.number().int().positive().nullable().optional(),
  interestRate: z.number().min(0).max(100).nullable().optional(),
  note: z.string().trim().max(300).optional().default(''),
});

const updateDebtSchema = z.object({
  counterparty: z.string().trim().min(1).max(80).optional(),
  principal: z.number().int().positive().optional(),
  dueDate: z.string().regex(dateRegex).nullable().optional(),
  monthlyInstallment: z.number().int().positive().nullable().optional(),
  interestRate: z.number().min(0).max(100).nullable().optional(),
  note: z.string().trim().max(300).optional(),
  status: z.enum(['active', 'paid']).optional(),
});

const addPaymentSchema = z.object({
  amount: z.number().int().positive('Nominal pembayaran harus lebih dari 0.'),
  paidOn: z.string().regex(dateRegex).optional(),
  linkWalletTransaction: z.boolean().default(false),
  walletId: z.string().min(1).optional(),
  receiptId: z.string().min(1).nullable().optional(),
});

export async function debtRoutes(app: FastifyInstance) {
  app.get('/debts', { preHandler: [requireAuthCompleted] }, async (request) => {
    const userId = request.user!.id;
    const todayStr = getTodayWibString();
    const todayMs = parseDateOnly(todayStr).getTime();
    const in30DaysMs = todayMs + 30 * 24 * 60 * 60 * 1000;

    const debts = await prisma.debt.findMany({
      where: { userId },
      include: {
        payments: {
          orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
        },
      },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    let totalActivePayable = 0;
    let totalActiveReceivable = 0;
    let overdueCount = 0;
    let dueSoonCount = 0;

    const items = debts.map((d) => {
      const principal = bigIntToNumber(d.principal);
      const paidAmount = d.payments.reduce((acc, p) => acc + bigIntToNumber(p.amount), 0);
      const remainingAmount = Math.max(0, principal - paidAmount);
      const dueDateStr = d.dueDate ? formatDateOnly(d.dueDate) : null;
      const dueMs = d.dueDate ? d.dueDate.getTime() : null;

      const isOverdue = d.status === DebtStatus.active && dueMs !== null && dueMs < todayMs;
      const isDueSoon =
        d.status === DebtStatus.active &&
        dueMs !== null &&
        dueMs >= todayMs &&
        dueMs <= in30DaysMs;

      if (d.status === DebtStatus.active) {
        if (d.direction === DebtDirection.payable) totalActivePayable += remainingAmount;
        else totalActiveReceivable += remainingAmount;
        if (isOverdue) overdueCount++;
        else if (isDueSoon) dueSoonCount++;
      }

      return {
        id: d.id,
        direction: d.direction,
        counterparty: d.counterparty,
        principal,
        paidAmount,
        remainingAmount,
        startDate: formatDateOnly(d.startDate),
        dueDate: dueDateStr,
        monthlyInstallment: d.monthlyInstallment ? bigIntToNumber(d.monthlyInstallment) : null,
        interestRate: d.interestRate !== null ? Number(d.interestRate) : null,
        status: d.status,
        note: d.note,
        isOverdue,
        isDueSoon,
        payments: d.payments.map((p) => ({
          id: p.id,
          amount: bigIntToNumber(p.amount),
          paidOn: formatDateOnly(p.paidOn),
        })),
      };
    });

    return {
      summary: {
        totalActivePayable,
        totalActiveReceivable,
        overdueCount,
        dueSoonCount,
      },
      debts: items,
    };
  });

  app.post('/debts', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createDebtSchema.parse(request.body);
    const userId = request.user!.id;

    const created = await prisma.debt.create({
      data: {
        userId,
        direction: body.direction as DebtDirection,
        counterparty: body.counterparty,
        principal: BigInt(body.principal),
        startDate: parseDateOnly(body.startDate ?? getTodayWibString()),
        dueDate: body.dueDate ? parseDateOnly(body.dueDate) : null,
        monthlyInstallment:
          body.monthlyInstallment !== undefined && body.monthlyInstallment !== null
            ? BigInt(body.monthlyInstallment)
            : null,
        interestRate:
          body.interestRate !== undefined && body.interestRate !== null
            ? new Prisma.Decimal(body.interestRate)
            : null,
        note: body.note,
      },
    });

    return reply.status(201).send({
      debt: {
        id: created.id,
        direction: created.direction,
        counterparty: created.counterparty,
        principal: bigIntToNumber(created.principal),
        status: created.status,
      },
    });
  });

  app.patch('/debts/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = updateDebtSchema.parse(request.body);
    const userId = request.user!.id;

    const existing = await prisma.debt.findFirst({ where: { id, userId } });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Catatan utang/piutang tidak ditemukan.');

    const updated = await prisma.debt.update({
      where: { id: existing.id },
      data: {
        ...(body.counterparty !== undefined ? { counterparty: body.counterparty } : {}),
        ...(body.principal !== undefined ? { principal: BigInt(body.principal) } : {}),
        ...(body.dueDate !== undefined
          ? { dueDate: body.dueDate ? parseDateOnly(body.dueDate) : null }
          : {}),
        ...(body.monthlyInstallment !== undefined
          ? {
              monthlyInstallment:
                body.monthlyInstallment !== null ? BigInt(body.monthlyInstallment) : null,
            }
          : {}),
        ...(body.interestRate !== undefined
          ? {
              interestRate:
                body.interestRate !== null ? new Prisma.Decimal(body.interestRate) : null,
            }
          : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(body.status !== undefined ? { status: body.status as DebtStatus } : {}),
      },
    });

    return { debt: { id: updated.id, status: updated.status } };
  });

  // FR-DBT-03 & FR-DBT-04: Record payment, auto-mark Lunas when remaining == 0, optional linked wallet transaction
  app.post('/debts/:id/payments', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = addPaymentSchema.parse(request.body);
    const userId = request.user!.id;

    const debt = await prisma.debt.findFirst({ where: { id, userId } });
    if (!debt) throw new AppError(404, 'NOT_FOUND', 'Catatan utang/piutang tidak ditemukan.');

    const paidOnStr = body.paidOn ?? getTodayWibString();
    const paidOn = parseDateOnly(paidOnStr);

    let verifiedReceiptId: string | null = null;
    if (body.receiptId) {
      const receipt = await prisma.receipt.findFirst({ where: { id: body.receiptId, userId } });
      if (!receipt) {
        throw new AppError(400, 'INVALID_RECEIPT', 'Lampiran bukti pembayaran tidak ditemukan.');
      }
      verifiedReceiptId = receipt.id;
    }

    if (body.linkWalletTransaction) {
      if (!body.walletId) {
        throw new AppError(400, 'WALLET_REQUIRED', 'Pilih dompet untuk mencatat transaksi pembayaran.');
      }
      const wallet = await prisma.wallet.findFirst({
        where: { id: body.walletId, userId, isArchived: false },
      });
      if (!wallet) throw new AppError(400, 'INVALID_WALLET', 'Dompet tidak valid.');
    }

    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.debtPayment.create({
        data: {
          debtId: debt.id,
          userId,
          amount: BigInt(body.amount),
          paidOn,
        },
      });

      if (body.linkWalletTransaction && body.walletId) {
        const isPayable = debt.direction === DebtDirection.payable;
        const txKind = isPayable ? TransactionKind.expense : TransactionKind.income;
        const catKind = isPayable ? CategoryKind.expense : CategoryKind.income;
        const preferredName = isPayable ? 'Cicilan' : 'Lainnya';

        let category = await tx.category.findFirst({
          where: { userId, kind: catKind, name: preferredName, isArchived: false },
        });
        if (!category) {
          category = await tx.category.findFirst({
            where: { userId, kind: catKind, isSystem: false, isArchived: false },
            orderBy: { sortOrder: 'asc' },
          });
        }
        if (!category) {
          category = await tx.category.create({
            data: { userId, kind: catKind, name: preferredName, sortOrder: 50 },
          });
        }

        await tx.transaction.create({
          data: {
            userId,
            walletId: body.walletId,
            categoryId: category.id,
            kind: txKind,
            amount: BigInt(body.amount),
            occurredOn: paidOn,
            note: isPayable
              ? `Bayar utang ke ${debt.counterparty}`
              : `Terima piutang dari ${debt.counterparty}`,
            debtPaymentId: payment.id,
            receiptId: verifiedReceiptId,
          },
        });
      }

      const agg = await tx.debtPayment.aggregate({
        where: { debtId: debt.id },
        _sum: { amount: true },
      });
      const totalPaid = agg._sum.amount ?? 0n;
      const nextStatus = totalPaid >= debt.principal ? DebtStatus.paid : DebtStatus.active;

      await tx.debt.update({
        where: { id: debt.id },
        data: { status: nextStatus },
      });

      return {
        payment,
        status: nextStatus,
        remainingAmount: debt.principal > totalPaid ? debt.principal - totalPaid : 0n,
      };
    });

    return reply.status(201).send({
      payment: {
        id: result.payment.id,
        amount: bigIntToNumber(result.payment.amount),
        paidOn: paidOnStr,
      },
      status: result.status,
      remainingAmount: bigIntToNumber(result.remainingAmount),
    });
  });

  app.delete('/debts/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const existing = await prisma.debt.findFirst({
      where: { id, userId: request.user!.id },
    });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Catatan tidak ditemukan.');
    await prisma.debt.delete({ where: { id: existing.id } });
    return { ok: true };
  });
}
