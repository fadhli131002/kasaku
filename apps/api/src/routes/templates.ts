import { FastifyInstance } from 'fastify';
import { TransactionKind } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Nama template wajib diisi.').max(60),
  kind: z.enum(['income', 'expense']),
  amount: z.number().int().positive('Nominal harus lebih dari 0.'),
  walletId: z.string().min(1),
  categoryId: z.string().min(1),
  note: z.string().trim().max(300).optional().default(''),
});

export async function templateRoutes(app: FastifyInstance) {
  app.get('/templates', { preHandler: [requireAuthCompleted] }, async (request) => {
    const templates = await prisma.transactionTemplate.findMany({
      where: { userId: request.user!.id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      include: {
        wallet: { select: { id: true, name: true, isArchived: true } },
        category: { select: { id: true, name: true, kind: true, isArchived: true } },
      },
    });

    return {
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        kind: t.kind,
        amount: bigIntToNumber(t.amount),
        walletId: t.walletId,
        categoryId: t.categoryId,
        note: t.note,
        wallet: t.wallet,
        category: t.category,
      })),
    };
  });

  app.post('/templates', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createTemplateSchema.parse(request.body);
    const userId = request.user!.id;

    const [wallet, category] = await Promise.all([
      prisma.wallet.findFirst({ where: { id: body.walletId, userId, isArchived: false } }),
      prisma.category.findFirst({
        where: { id: body.categoryId, userId, isArchived: false, isSystem: false },
      }),
    ]);

    if (!wallet) {
      throw new AppError(400, 'INVALID_WALLET', 'Dompet tidak ditemukan.');
    }
    if (!category || category.kind !== body.kind) {
      throw new AppError(400, 'INVALID_CATEGORY', 'Kategori tidak valid untuk jenis transaksi.');
    }

    const created = await prisma.transactionTemplate.create({
      data: {
        userId,
        name: body.name,
        kind: body.kind as TransactionKind,
        amount: BigInt(body.amount),
        walletId: wallet.id,
        categoryId: category.id,
        note: body.note,
      },
      include: {
        wallet: { select: { id: true, name: true, isArchived: true } },
        category: { select: { id: true, name: true, kind: true, isArchived: true } },
      },
    });

    return reply.status(201).send({
      template: {
        id: created.id,
        name: created.name,
        kind: created.kind,
        amount: bigIntToNumber(created.amount),
        walletId: created.walletId,
        categoryId: created.categoryId,
        note: created.note,
        wallet: created.wallet,
        category: created.category,
      },
    });
  });

  app.delete('/templates/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const existing = await prisma.transactionTemplate.findFirst({
      where: { id, userId: request.user!.id },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Template transaksi tidak ditemukan.');
    }
    await prisma.transactionTemplate.delete({ where: { id: existing.id } });
    return { ok: true };
  });
}
