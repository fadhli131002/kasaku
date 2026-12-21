import { FastifyInstance } from 'fastify';
import { Prisma, RecurringFrequency } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { formatDateOnly, parseDateOnly } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { RecurringTemplateData, runDueRecurringRules } from '../lib/scheduler.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createRecurringSchema = z.object({
  name: z.string().trim().min(1, 'Nama jadwal wajib diisi.').max(80),
  kind: z.enum(['income', 'expense']),
  amount: z.number().int().positive('Nominal harus lebih dari 0.'),
  walletId: z.string().min(1),
  categoryId: z.string().min(1),
  note: z.string().trim().max(300).optional().default(''),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  startOn: z.string().regex(dateRegex, 'Format tanggal mulai harus YYYY-MM-DD.'),
  endOn: z.string().regex(dateRegex).nullable().optional(),
});

const updateRecurringSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  amount: z.number().int().positive().optional(),
  note: z.string().trim().max(300).optional(),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']).optional(),
  nextRunOn: z.string().regex(dateRegex).optional(),
  endOn: z.string().regex(dateRegex).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function recurringRoutes(app: FastifyInstance) {
  app.get('/recurring', { preHandler: [requireAuthCompleted] }, async (request) => {
    const userId = request.user!.id;
    const [rules, wallets, categories] = await Promise.all([
      prisma.recurringRule.findMany({
        where: { userId },
        orderBy: [{ isActive: 'desc' }, { nextRunOn: 'asc' }],
      }),
      prisma.wallet.findMany({ where: { userId }, select: { id: true, name: true } }),
      prisma.category.findMany({ where: { userId }, select: { id: true, name: true } }),
    ]);

    const walletMap = new Map(wallets.map((w) => [w.id, w.name]));
    const catMap = new Map(categories.map((c) => [c.id, c.name]));

    return {
      rules: rules.map((r) => {
        const tpl = r.template as unknown as RecurringTemplateData;
        return {
          id: r.id,
          name: tpl.name,
          kind: tpl.kind,
          amount: tpl.amount,
          walletId: tpl.walletId,
          walletName: walletMap.get(tpl.walletId) ?? 'Dompet',
          categoryId: tpl.categoryId,
          categoryName: catMap.get(tpl.categoryId) ?? 'Kategori',
          note: tpl.note || '',
          frequency: r.frequency,
          nextRunOn: formatDateOnly(r.nextRunOn),
          endOn: r.endOn ? formatDateOnly(r.endOn) : null,
          isActive: r.isActive,
        };
      }),
    };
  });

  app.post('/recurring', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createRecurringSchema.parse(request.body);
    const userId = request.user!.id;

    const [wallet, category] = await Promise.all([
      prisma.wallet.findFirst({ where: { id: body.walletId, userId, isArchived: false } }),
      prisma.category.findFirst({
        where: { id: body.categoryId, userId, isArchived: false, isSystem: false },
      }),
    ]);

    if (!wallet) throw new AppError(400, 'INVALID_WALLET', 'Dompet tidak valid.');
    if (!category || category.kind !== body.kind) {
      throw new AppError(400, 'INVALID_CATEGORY', 'Kategori tidak sesuai jenis transaksi.');
    }

    const anchorDay = Number(body.startOn.split('-')[2]);
    const template: RecurringTemplateData = {
      name: body.name,
      kind: body.kind,
      amount: body.amount,
      walletId: wallet.id,
      categoryId: category.id,
      note: body.note,
      anchorDay,
    };

    const created = await prisma.recurringRule.create({
      data: {
        userId,
        template: template as unknown as Prisma.InputJsonValue,
        frequency: body.frequency as RecurringFrequency,
        nextRunOn: parseDateOnly(body.startOn),
        endOn: body.endOn ? parseDateOnly(body.endOn) : null,
        isActive: true,
      },
    });

    // If startOn <= today, generate immediately!
    const generatedNow = await runDueRecurringRules(userId);

    return reply.status(201).send({
      rule: {
        id: created.id,
        frequency: created.frequency,
        nextRunOn: formatDateOnly(created.nextRunOn),
      },
      generatedNow,
    });
  });

  app.patch('/recurring/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = updateRecurringSchema.parse(request.body);
    const userId = request.user!.id;

    const existing = await prisma.recurringRule.findFirst({ where: { id, userId } });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Aturan transaksi berulang tidak ditemukan.');

    const currentTpl = existing.template as unknown as RecurringTemplateData;
    const nextTpl: RecurringTemplateData = {
      ...currentTpl,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.amount !== undefined ? { amount: body.amount } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
      ...(body.nextRunOn !== undefined ? { anchorDay: Number(body.nextRunOn.split('-')[2]) } : {}),
    };

    const updated = await prisma.recurringRule.update({
      where: { id: existing.id },
      data: {
        template: nextTpl as unknown as Prisma.InputJsonValue,
        ...(body.frequency !== undefined ? { frequency: body.frequency as RecurringFrequency } : {}),
        ...(body.nextRunOn !== undefined ? { nextRunOn: parseDateOnly(body.nextRunOn) } : {}),
        ...(body.endOn !== undefined
          ? { endOn: body.endOn ? parseDateOnly(body.endOn) : null }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });

    return { rule: { id: updated.id, isActive: updated.isActive } };
  });

  app.post('/recurring/run-now', { preHandler: [requireAuthCompleted] }, async (request) => {
    const generated = await runDueRecurringRules(request.user!.id);
    return { ok: true, generated };
  });

  app.delete('/recurring/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const existing = await prisma.recurringRule.findFirst({
      where: { id, userId: request.user!.id },
    });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Aturan tidak ditemukan.');
    await prisma.recurringRule.delete({ where: { id: existing.id } });
    return { ok: true };
  });
}
