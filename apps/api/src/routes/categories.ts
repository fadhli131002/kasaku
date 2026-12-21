import { FastifyInstance } from 'fastify';
import { CategoryKind } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Nama kategori wajib diisi.').max(50),
  kind: z.enum(['income', 'expense']),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(1, 'Nama kategori wajib diisi.').max(50).optional(),
  isArchived: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

export async function categoryRoutes(app: FastifyInstance) {
  app.get('/categories', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        kind: z.enum(['income', 'expense']).optional(),
        includeArchived: z.enum(['true', 'false']).optional(),
        sort: z.enum(['default', 'frequency']).optional(),
      })
      .parse(request.query);

    const userId = request.user!.id;
    const includeArchived = query.includeArchived === 'true';

    const [categories, usageCounts] = await Promise.all([
      prisma.category.findMany({
        where: {
          userId,
          isSystem: false,
          ...(query.kind ? { kind: query.kind as CategoryKind } : {}),
          ...(includeArchived ? {} : { isArchived: false }),
        },
        orderBy: [{ isArchived: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.transaction.groupBy({
        by: ['categoryId'],
        where: { userId, deletedAt: null, isAdjustment: false },
        _count: { _all: true },
      }),
    ]);

    const countMap = new Map<string, number>();
    for (const row of usageCounts) {
      countMap.set(row.categoryId, row._count._all);
    }

    const enriched = categories.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      isArchived: c.isArchived,
      sortOrder: c.sortOrder,
      usageCount: countMap.get(c.id) ?? 0,
    }));

    if (query.sort === 'frequency') {
      enriched.sort((a, b) => b.usageCount - a.usageCount || a.sortOrder - b.sortOrder);
    }

    return { categories: enriched };
  });

  app.post('/categories', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createCategorySchema.parse(request.body);
    const userId = request.user!.id;

    const duplicate = await prisma.category.findFirst({
      where: {
        userId,
        kind: body.kind as CategoryKind,
        name: { equals: body.name, mode: 'insensitive' },
      },
    });
    if (duplicate) {
      throw new AppError(409, 'CATEGORY_EXISTS', 'Kategori dengan nama tersebut sudah ada.');
    }

    const maxOrder = await prisma.category.aggregate({
      where: { userId, kind: body.kind as CategoryKind, isSystem: false },
      _max: { sortOrder: true },
    });

    const created = await prisma.category.create({
      data: {
        userId,
        name: body.name,
        kind: body.kind as CategoryKind,
        sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      },
    });

    return reply.status(201).send({
      category: {
        id: created.id,
        name: created.name,
        kind: created.kind,
        isArchived: created.isArchived,
        sortOrder: created.sortOrder,
        usageCount: 0,
      },
    });
  });

  app.patch('/categories/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = updateCategorySchema.parse(request.body);
    const userId = request.user!.id;

    const existing = await prisma.category.findFirst({
      where: { id, userId, isSystem: false },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Kategori tidak ditemukan.');
    }

    if (body.name && body.name.toLowerCase() !== existing.name.toLowerCase()) {
      const duplicate = await prisma.category.findFirst({
        where: {
          userId,
          kind: existing.kind,
          name: { equals: body.name, mode: 'insensitive' },
          id: { not: existing.id },
        },
      });
      if (duplicate) {
        throw new AppError(409, 'CATEGORY_EXISTS', 'Kategori dengan nama tersebut sudah ada.');
      }
    }

    const updated = await prisma.category.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      },
    });

    return {
      category: {
        id: updated.id,
        name: updated.name,
        kind: updated.kind,
        isArchived: updated.isArchived,
        sortOrder: updated.sortOrder,
      },
    };
  });
}
