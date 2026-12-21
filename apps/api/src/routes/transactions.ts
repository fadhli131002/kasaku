import crypto from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { CategoryKind, Prisma, TransactionKind } from '@prisma/client';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { formatDateOnly, parseDateOnly } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createTransactionSchema = z.object({
  kind: z.enum(['income', 'expense']),
  amount: z.number().int('Nominal harus bilangan bulat Rupiah.').positive('Nominal harus lebih dari 0.'),
  occurredOn: z.string().regex(dateRegex, 'Format tanggal harus YYYY-MM-DD.'),
  walletId: z.string().min(1, 'Dompet wajib dipilih.'),
  categoryId: z.string().min(1, 'Kategori wajib dipilih.'),
  note: z.string().trim().max(300).optional().default(''),
  clientId: z.string().trim().min(1).max(100).optional(),
});

const updateTransactionSchema = z.object({
  kind: z.enum(['income', 'expense']).optional(),
  amount: z.number().int().positive('Nominal harus lebih dari 0.').optional(),
  occurredOn: z.string().regex(dateRegex, 'Format tanggal harus YYYY-MM-DD.').optional(),
  walletId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  note: z.string().trim().max(300).optional(),
});

const listQuerySchema = z.object({
  from: z.string().regex(dateRegex).optional(),
  to: z.string().regex(dateRegex).optional(),
  walletId: z.string().optional(),
  categoryId: z.string().optional(),
  kind: z.enum(['income', 'expense']).optional(),
  search: z.string().trim().max(100).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

interface CursorPayload {
  occurredOn: string;
  createdAt: string;
  id: string;
}

function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): CursorPayload | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      typeof parsed?.occurredOn === 'string' &&
      typeof parsed?.createdAt === 'string' &&
      typeof parsed?.id === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function serializeTransaction(
  t: {
    id: string;
    userId: string;
    walletId: string;
    categoryId: string;
    kind: TransactionKind;
    amount: bigint;
    occurredOn: Date;
    note: string;
    isAdjustment: boolean;
    transferPairId: string | null;
    clientId: string | null;
    receiptId: string | null;
    deletedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    wallet: { id: string; name: string; type: string; isFamilyShared?: boolean };
    category: { id: string; name: string; kind: string; isSystem: boolean };
    user?: { id: string; displayName: string };
  },
  currentUserId?: string
) {
  return {
    id: t.id,
    walletId: t.walletId,
    categoryId: t.categoryId,
    kind: t.kind,
    amount: bigIntToNumber(t.amount),
    occurredOn: formatDateOnly(t.occurredOn),
    note: t.note,
    isAdjustment: t.isAdjustment,
    transferPairId: t.transferPairId,
    clientId: t.clientId,
    receiptId: t.receiptId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    wallet: t.wallet,
    category: t.category,
    recordedBy: t.user
      ? {
          id: t.user.id,
          displayName: t.user.displayName,
          isSelf: currentUserId ? t.user.id === currentUserId : true,
        }
      : undefined,
  };
}

export async function transactionRoutes(app: FastifyInstance) {
  app.get('/transactions', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = listQuerySchema.parse(request.query);
    const userId = request.user!.id;
    const householdId = request.user!.householdId;

    const accessFilter: Prisma.TransactionWhereInput = {
      OR: [
        { userId },
        {
          wallet: {
            isFamilyShared: true,
            user: { householdId },
          },
        },
      ],
    };

    const andConditions: Prisma.TransactionWhereInput[] = [accessFilter];

    if (query.search) {
      andConditions.push({
        OR: [
          { note: { contains: query.search, mode: 'insensitive' } },
          { category: { name: { contains: query.search, mode: 'insensitive' } } },
          { wallet: { name: { contains: query.search, mode: 'insensitive' } } },
        ],
      });
    }

    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c) {
        throw new AppError(400, 'INVALID_CURSOR', 'Token paginasi tidak valid.');
      }
      const cDate = parseDateOnly(c.occurredOn);
      const cCreated = new Date(c.createdAt);
      andConditions.push({
        OR: [
          { occurredOn: { lt: cDate } },
          { occurredOn: cDate, createdAt: { lt: cCreated } },
          { occurredOn: cDate, createdAt: cCreated, id: { lt: c.id } },
        ],
      });
    }

    const where: Prisma.TransactionWhereInput = {
      deletedAt: null,
      AND: andConditions,
      ...(query.walletId ? { walletId: query.walletId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.kind ? { kind: query.kind as TransactionKind } : {}),
      ...(query.from || query.to
        ? {
            occurredOn: {
              ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
              ...(query.to ? { lte: parseDateOnly(query.to) } : {}),
            },
          }
        : {}),
    };

    const rows = await prisma.transaction.findMany({
      where,
      take: query.limit + 1,
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      include: {
        wallet: { select: { id: true, name: true, type: true, isFamilyShared: true } },
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
        user: { select: { id: true, displayName: true } },
      },
    });

    const hasMore = rows.length > query.limit;
    const slice = hasMore ? rows.slice(0, query.limit) : rows;
    const last = slice[slice.length - 1];

    const nextCursor =
      hasMore && last
        ? encodeCursor({
            occurredOn: formatDateOnly(last.occurredOn),
            createdAt: last.createdAt.toISOString(),
            id: last.id,
          })
        : null;

    return {
      transactions: slice.map((r) => serializeTransaction(r, userId)),
      nextCursor,
    };
  });

  // FR-QCK-04: Simple keyword-based category suggestion from user's own history
  app.get('/transactions/suggest-category', { preHandler: [requireAuthCompleted] }, async (request) => {
    const query = z
      .object({
        q: z.string().trim().min(2).max(100),
        kind: z.enum(['income', 'expense']),
      })
      .parse(request.query);

    const userId = request.user!.id;
    const tokens = query.q
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 4);

    if (tokens.length === 0) {
      return { suggestedCategoryId: null };
    }

    const matches = await prisma.transaction.findMany({
      where: {
        userId,
        deletedAt: null,
        isAdjustment: false,
        kind: query.kind as TransactionKind,
        category: { isArchived: false, isSystem: false },
        OR: tokens.map((token) => ({
          note: { contains: token, mode: 'insensitive' },
        })),
      },
      select: { categoryId: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    if (matches.length === 0) {
      return { suggestedCategoryId: null };
    }

    const freq = new Map<string, number>();
    for (const m of matches) {
      freq.set(m.categoryId, (freq.get(m.categoryId) ?? 0) + 1);
    }

    let bestId: string | null = null;
    let bestCount = 0;
    for (const [catId, count] of freq.entries()) {
      if (count > bestCount) {
        bestCount = count;
        bestId = catId;
      }
    }

    return { suggestedCategoryId: bestId };
  });

  app.get('/transactions/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const txn = await prisma.transaction.findFirst({
      where: { id, userId: request.user!.id, deletedAt: null },
      include: {
        wallet: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
      },
    });
    if (!txn) {
      throw new AppError(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    }
    return { transaction: serializeTransaction(txn) };
  });

  app.post('/transactions', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = createTransactionSchema.parse(request.body);
    const userId = request.user!.id;

    // Idempotent check for offline sync clientId
    if (body.clientId) {
      const existingByClientId = await prisma.transaction.findUnique({
        where: { userId_clientId: { userId, clientId: body.clientId } },
        include: {
          wallet: { select: { id: true, name: true, type: true } },
          category: { select: { id: true, name: true, kind: true, isSystem: true } },
        },
      });
      if (existingByClientId) {
        return reply.status(200).send({
          transaction: serializeTransaction(existingByClientId),
          deduplicated: true,
        });
      }
    }

    const householdId = request.user!.householdId;
    const [wallet, category] = await Promise.all([
      prisma.wallet.findFirst({
        where: {
          id: body.walletId,
          isArchived: false,
          OR: [{ userId }, { isFamilyShared: true, user: { householdId } }],
        },
      }),
      prisma.category.findFirst({
        where: { id: body.categoryId, userId, isArchived: false, isSystem: false },
      }),
    ]);

    if (!wallet) {
      throw new AppError(400, 'INVALID_WALLET', 'Dompet tidak ditemukan atau sudah diarsipkan.');
    }
    if (!category || category.kind !== body.kind) {
      throw new AppError(
        400,
        'INVALID_CATEGORY',
        'Kategori tidak valid untuk jenis transaksi yang dipilih.'
      );
    }

    const created = await prisma.transaction.create({
      data: {
        userId,
        walletId: wallet.id,
        categoryId: category.id,
        kind: body.kind as TransactionKind,
        amount: BigInt(body.amount),
        occurredOn: parseDateOnly(body.occurredOn),
        note: body.note,
        clientId: body.clientId,
      },
      include: {
        wallet: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
      },
    });

    return reply.status(201).send({ transaction: serializeTransaction(created) });
  });

  app.patch('/transactions/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = updateTransactionSchema.parse(request.body);
    const userId = request.user!.id;

    const existing = await prisma.transaction.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    }
    if (existing.isAdjustment || existing.transferPairId) {
      throw new AppError(
        400,
        'IMMUTABLE_TRANSACTION',
        'Transaksi penyesuaian saldo atau transfer tidak dapat diubah langsung. Hapus lalu buat ulang.'
      );
    }

    const nextKind = (body.kind ?? existing.kind) as TransactionKind;
    const nextWalletId = body.walletId ?? existing.walletId;
    const nextCategoryId = body.categoryId ?? existing.categoryId;

    const householdId = request.user!.householdId;
    const [wallet, category] = await Promise.all([
      prisma.wallet.findFirst({
        where: {
          id: nextWalletId,
          OR: [{ userId }, { isFamilyShared: true, user: { householdId } }],
        },
      }),
      prisma.category.findFirst({ where: { id: nextCategoryId, userId, isSystem: false } }),
    ]);

    if (!wallet) {
      throw new AppError(400, 'INVALID_WALLET', 'Dompet tidak ditemukan.');
    }
    if (!category || category.kind !== nextKind) {
      throw new AppError(400, 'INVALID_CATEGORY', 'Kategori tidak sesuai dengan jenis transaksi.');
    }

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        kind: nextKind,
        walletId: nextWalletId,
        categoryId: nextCategoryId,
        ...(body.amount !== undefined ? { amount: BigInt(body.amount) } : {}),
        ...(body.occurredOn !== undefined ? { occurredOn: parseDateOnly(body.occurredOn) } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
      },
      include: {
        wallet: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
      },
    });

    return { transaction: serializeTransaction(updated) };
  });

  app.delete('/transactions/:id', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const userId = request.user!.id;

    const existing = await prisma.transaction.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    }

    const now = new Date();
    if (existing.transferPairId) {
      if (existing.transferPairId.startsWith('ftrf_')) {
        // Inter-member family transfer: soft-delete BOTH sides atomically so balances stay 100% synced
        await prisma.transaction.updateMany({
          where: { transferPairId: existing.transferPairId, deletedAt: null },
          data: { deletedAt: now },
        });
      } else {
        await prisma.transaction.updateMany({
          where: { userId, transferPairId: existing.transferPairId, deletedAt: null },
          data: { deletedAt: now },
        });
      }
    } else {
      await prisma.transaction.update({
        where: { id: existing.id },
        data: { deletedAt: now },
      });
    }

    return { ok: true, id: existing.id };
  });

  app.post('/transactions/:id/restore', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const userId = request.user!.id;

    const existing = await prisma.transaction.findFirst({
      where: { id, userId, deletedAt: { not: null } },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Transaksi terhapus tidak ditemukan.');
    }

    if (existing.transferPairId) {
      await prisma.transaction.updateMany({
        where: { userId, transferPairId: existing.transferPairId },
        data: { deletedAt: null },
      });
    }

    const restored = await prisma.transaction.update({
      where: { id: existing.id },
      data: { deletedAt: null },
      include: {
        wallet: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
      },
    });

    return { transaction: serializeTransaction(restored) };
  });

  // Fase 2: Transfer antar Dompet (excluded from income/expense reports & budgets via transferPairId)
  app.post('/transactions/transfer', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = z
      .object({
        fromWalletId: z.string().min(1, 'Dompet asal wajib dipilih.'),
        toWalletId: z.string().min(1, 'Dompet tujuan wajib dipilih.'),
        amount: z.number().int().positive('Nominal transfer harus lebih dari 0.'),
        adminFee: z.number().int().min(0).default(0),
        occurredOn: z.string().regex(dateRegex, 'Format tanggal harus YYYY-MM-DD.'),
        note: z.string().trim().max(250).optional().default(''),
      })
      .parse(request.body);

    const userId = request.user!.id;
    if (body.fromWalletId === body.toWalletId) {
      throw new AppError(400, 'SAME_WALLET', 'Dompet asal dan dompet tujuan harus berbeda.');
    }

    const [fromWallet, toWallet] = await Promise.all([
      prisma.wallet.findFirst({ where: { id: body.fromWalletId, userId, isArchived: false } }),
      prisma.wallet.findFirst({ where: { id: body.toWalletId, userId, isArchived: false } }),
    ]);

    if (!fromWallet || !toWallet) {
      throw new AppError(400, 'INVALID_WALLET', 'Dompet asal atau tujuan tidak ditemukan.');
    }

    const occurredOn = parseDateOnly(body.occurredOn);
    const transferPairId = `trf_${crypto.randomBytes(8).toString('hex')}`;

    const result = await prisma.$transaction(async (tx) => {
      const [outCat, inCat] = await Promise.all([
        tx.category.upsert({
          where: { userId_kind_name: { userId, kind: CategoryKind.expense, name: 'Transfer Keluar' } },
          update: {},
          create: { userId, kind: CategoryKind.expense, name: 'Transfer Keluar', isSystem: true, sortOrder: 997 },
        }),
        tx.category.upsert({
          where: { userId_kind_name: { userId, kind: CategoryKind.income, name: 'Transfer Masuk' } },
          update: {},
          create: { userId, kind: CategoryKind.income, name: 'Transfer Masuk', isSystem: true, sortOrder: 997 },
        }),
      ]);

      const noteOut = body.note
        ? `Transfer ke ${toWallet.name}: ${body.note}`
        : `Transfer ke ${toWallet.name}`;
      const noteIn = body.note
        ? `Transfer dari ${fromWallet.name}: ${body.note}`
        : `Transfer dari ${fromWallet.name}`;

      const outTx = await tx.transaction.create({
        data: {
          userId,
          walletId: fromWallet.id,
          categoryId: outCat.id,
          kind: TransactionKind.expense,
          amount: BigInt(body.amount),
          occurredOn,
          note: noteOut,
          transferPairId,
        },
      });

      const inTx = await tx.transaction.create({
        data: {
          userId,
          walletId: toWallet.id,
          categoryId: inCat.id,
          kind: TransactionKind.income,
          amount: BigInt(body.amount),
          occurredOn,
          note: noteIn,
          transferPairId,
        },
      });

      let feeTxId: string | null = null;
      if (body.adminFee > 0) {
        const feeCat =
          (await tx.category.findFirst({
            where: { userId, kind: CategoryKind.expense, name: 'Lainnya', isSystem: false },
          })) ??
          (await tx.category.findFirst({
            where: { userId, kind: CategoryKind.expense, isSystem: false, isArchived: false },
          }));

        if (feeCat) {
          const feeTx = await tx.transaction.create({
            data: {
              userId,
              walletId: fromWallet.id,
              categoryId: feeCat.id,
              kind: TransactionKind.expense,
              amount: BigInt(body.adminFee),
              occurredOn,
              note: `Biaya admin transfer ke ${toWallet.name}`,
            },
          });
          feeTxId = feeTx.id;
        }
      }

      return { outTx, inTx, feeTxId };
    });

    return reply.status(201).send({
      transferPairId,
      outgoingTransactionId: result.outTx.id,
      incomingTransactionId: result.inTx.id,
      feeTransactionId: result.feeTxId,
    });
  });

  // Inter-Member Family Transfer: e.g. Admin (BCA) -> Member (Mandiri/GoPay)
  // Moves balance atomically between accounts in the same household without double-counting in family reports!
  app.post('/transactions/family-transfer', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const body = z
      .object({
        fromWalletId: z.string().min(1, 'Dompet asal wajib dipilih.'),
        toWalletId: z.string().min(1, 'Dompet tujuan anggota wajib dipilih.'),
        amount: z.number().int().positive('Nominal transfer harus lebih dari 0.'),
        adminFee: z.number().int().min(0).default(0),
        occurredOn: z.string().regex(dateRegex, 'Format tanggal harus YYYY-MM-DD.'),
        note: z.string().trim().max(250).optional().default(''),
      })
      .parse(request.body);

    const sender = request.user!;

    const [fromWallet, toWallet] = await Promise.all([
      prisma.wallet.findFirst({
        where: { id: body.fromWalletId, userId: sender.id, isArchived: false },
      }),
      prisma.wallet.findFirst({
        where: {
          id: body.toWalletId,
          isArchived: false,
          userId: { not: sender.id },
          user: { householdId: sender.householdId, isActive: true },
        },
        include: {
          user: { select: { id: true, displayName: true } },
        },
      }),
    ]);

    if (!fromWallet) {
      throw new AppError(400, 'INVALID_WALLET', 'Dompet asal Anda tidak ditemukan atau sudah diarsipkan.');
    }
    if (!toWallet) {
      throw new AppError(400, 'INVALID_RECIPIENT_WALLET', 'Rekening / dompet tujuan anggota tidak ditemukan.');
    }

    const recipient = toWallet.user;
    const occurredOn = parseDateOnly(body.occurredOn);
    const transferPairId = `ftrf_${crypto.randomBytes(8).toString('hex')}`;

    const fromLabel = fromWallet.institution ? `${fromWallet.name} (${fromWallet.institution})` : fromWallet.name;
    const toLabel = toWallet.institution ? `${toWallet.name} (${toWallet.institution})` : toWallet.name;

    const result = await prisma.$transaction(async (tx) => {
      const [outCat, inCat] = await Promise.all([
        tx.category.upsert({
          where: {
            userId_kind_name: {
              userId: sender.id,
              kind: CategoryKind.expense,
              name: 'Kirim Dana Keluarga',
            },
          },
          update: {},
          create: {
            userId: sender.id,
            kind: CategoryKind.expense,
            name: 'Kirim Dana Keluarga',
            isSystem: true,
            sortOrder: 996,
          },
        }),
        tx.category.upsert({
          where: {
            userId_kind_name: {
              userId: recipient.id,
              kind: CategoryKind.income,
              name: 'Terima Dana Keluarga',
            },
          },
          update: {},
          create: {
            userId: recipient.id,
            kind: CategoryKind.income,
            name: 'Terima Dana Keluarga',
            isSystem: true,
            sortOrder: 996,
          },
        }),
      ]);

      const noteOut = body.note
        ? `Kirim ke ${recipient.displayName} (${toLabel}): ${body.note}`
        : `Kirim ke ${recipient.displayName} (${toLabel})`;
      const noteIn = body.note
        ? `Kiriman dari ${sender.displayName} (${fromLabel}): ${body.note}`
        : `Kiriman dari ${sender.displayName} (${fromLabel})`;

      const outTx = await tx.transaction.create({
        data: {
          userId: sender.id,
          walletId: fromWallet.id,
          categoryId: outCat.id,
          kind: TransactionKind.expense,
          amount: BigInt(body.amount),
          occurredOn,
          note: noteOut,
          transferPairId,
        },
      });

      const inTx = await tx.transaction.create({
        data: {
          userId: recipient.id,
          walletId: toWallet.id,
          categoryId: inCat.id,
          kind: TransactionKind.income,
          amount: BigInt(body.amount),
          occurredOn,
          note: noteIn,
          transferPairId,
        },
      });

      let feeTxId: string | null = null;
      if (body.adminFee > 0) {
        const feeCat =
          (await tx.category.findFirst({
            where: { userId: sender.id, kind: CategoryKind.expense, name: 'Lainnya', isSystem: false },
          })) ??
          (await tx.category.findFirst({
            where: { userId: sender.id, kind: CategoryKind.expense, isSystem: false, isArchived: false },
          }));

        if (feeCat) {
          const feeTx = await tx.transaction.create({
            data: {
              userId: sender.id,
              walletId: fromWallet.id,
              categoryId: feeCat.id,
              kind: TransactionKind.expense,
              amount: BigInt(body.adminFee),
              occurredOn,
              note: `Biaya transfer ke ${recipient.displayName} (${toLabel})`,
            },
          });
          feeTxId = feeTx.id;
        }
      }

      // Notify recipient automatically
      const formattedRp = `Rp ${new Intl.NumberFormat('id-ID').format(body.amount)}`;
      await tx.notification.create({
        data: {
          userId: recipient.id,
          type: 'family_transfer',
          title: 'Dana Keluarga Masuk',
          body: `${sender.displayName} mengirim ${formattedRp} ke ${toLabel}${body.note ? ` (${body.note})` : ''}.`,
          link: '/transaksi',
        },
      });

      return { outTx, inTx, feeTxId };
    });

    return reply.status(201).send({
      transferPairId,
      outgoingTransactionId: result.outTx.id,
      incomingTransactionId: result.inTx.id,
      feeTransactionId: result.feeTxId,
      recipientName: recipient.displayName,
      recipientWalletName: toWallet.name,
    });
  });
}
