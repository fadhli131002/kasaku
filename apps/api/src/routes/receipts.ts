import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FastifyInstance } from 'fastify';
import { Prisma, ReceiptStatus, TransactionKind, UserRole } from '@prisma/client';
import { z } from 'zod';
import { config } from '../config.js';
import { bigIntToNumber } from '../lib/balance.js';
import { AppError } from '../lib/errors.js';
import { extractReceiptWithGemini, ReceiptExtractionResult } from '../lib/geminiVision.js';
import { formatDateOnly, getTodayWibString, parseDateOnly } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'receipts');
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ATTACHMENT_ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MB per PRD 9.5

function mimeToExt(mime: string): string {
  if (mime === 'image/png') return '.png';
  if (mime === 'image/webp') return '.webp';
  if (mime === 'application/pdf') return '.pdf';
  return '.jpg';
}

function getWibDayStartUtc(): Date {
  const today = getTodayWibString();
  // YYYY-MM-DD 00:00:00 WIB = previous day 17:00:00 UTC
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - 7 * 60 * 60 * 1000);
}

async function detectPossibleDuplicate(
  userId: string,
  extracted: ReceiptExtractionResult
) {
  if (!extracted.total || extracted.total <= 0 || !extracted.date) {
    return null;
  }

  const candidates = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      isAdjustment: false,
      occurredOn: parseDateOnly(extracted.date),
      amount: BigInt(extracted.total),
    },
    include: {
      category: { select: { name: true } },
      wallet: { select: { name: true } },
    },
    take: 5,
  });

  if (candidates.length === 0) return null;

  const merchantNorm = extracted.merchant.toLowerCase().trim();
  const matched = merchantNorm
    ? candidates.find((c) => {
        const noteNorm = c.note.toLowerCase();
        return (
          noteNorm.includes(merchantNorm) ||
          merchantNorm.includes(noteNorm) ||
          merchantNorm.split(/\s+/).some((w) => w.length >= 3 && noteNorm.includes(w))
        );
      })
    : candidates[0];

  const dup = matched ?? candidates[0];
  return {
    id: dup.id,
    occurredOn: formatDateOnly(dup.occurredOn),
    amount: bigIntToNumber(dup.amount),
    note: dup.note,
    categoryName: dup.category.name,
    walletName: dup.wallet.name,
  };
}

const confirmReceiptSchema = z.object({
  kind: z.enum(['income', 'expense']),
  amount: z.number().int().positive('Nominal harus lebih dari 0.'),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.'),
  walletId: z.string().min(1, 'Dompet wajib dipilih.'),
  categoryId: z.string().min(1, 'Kategori wajib dipilih.'),
  note: z.string().trim().max(300).optional().default(''),
  visibleToFamily: z.boolean().optional().default(false),
});

export async function receiptRoutes(app: FastifyInstance) {
  app.get('/receipts', { preHandler: [requireAuthCompleted] }, async (request) => {
    const userId = request.user!.id;
    const wibStart = getWibDayStartUtc();

    const [receipts, usedToday] = await Promise.all([
      prisma.receipt.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          transactions: {
            where: { deletedAt: null },
            select: { id: true, amount: true, occurredOn: true },
          },
        },
      }),
      prisma.receipt.count({
        where: {
          userId,
          createdAt: { gte: wibStart },
        },
      }),
    ]);

    return {
      dailyLimit: config.RECEIPT_DAILY_LIMIT,
      usedToday,
      remainingToday: Math.max(0, config.RECEIPT_DAILY_LIMIT - usedToday),
      receipts: receipts.map((r) => ({
        id: r.id,
        status: r.status,
        hasImage: Boolean(r.filePath),
        extracted: r.extractedJson as ReceiptExtractionResult | null,
        confidence: r.confidence,
        linkedTransactionId: r.transactions[0]?.id ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });

  app.post('/receipts', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const userId = request.user!.id;

    if (!request.isMultipart()) {
      throw new AppError(400, 'INVALID_UPLOAD', 'Unggahan harus menggunakan multipart/form-data.');
    }

    const file = await request.file();
    if (!file) {
      throw new AppError(400, 'MISSING_FILE', 'Pilih foto struk terlebih dahulu.');
    }

    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new AppError(
        400,
        'INVALID_MIME',
        'Format berkas tidak didukung. Gunakan gambar JPEG, PNG, atau WebP.'
      );
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of file.file) {
      totalBytes += chunk.length;
      if (totalBytes > MAX_FILE_BYTES) {
        throw new AppError(413, 'FILE_TOO_LARGE', 'Ukuran berkas maksimal 8 MB.');
      }
      chunks.push(chunk);
    }
    const imageBuffer = Buffer.concat(chunks);
    if (imageBuffer.length === 0) {
      throw new AppError(400, 'EMPTY_FILE', 'Berkas gambar kosong.');
    }

    const fileHash = crypto.createHash('sha256').update(imageBuffer).digest('hex');

    // Save image outside public directory (PRD 9.5)
    const userDir = path.join(STORAGE_ROOT, userId);
    await fs.mkdir(userDir, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${mimeToExt(file.mimetype)}`;
    const relativePath = path.join(userId, filename);
    const fullPath = path.join(STORAGE_ROOT, relativePath);
    await fs.writeFile(fullPath, imageBuffer);

    // Check cache by fileHash for same user (PRD Section 11: cache hasil per berkas)
    const cached = await prisma.receipt.findFirst({
      where: {
        userId,
        fileHash,
        status: ReceiptStatus.processed,
        extractedJson: { not: Prisma.JsonNull },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (cached && cached.extractedJson) {
      const extracted = cached.extractedJson as unknown as ReceiptExtractionResult;
      const receipt = await prisma.receipt.create({
        data: {
          userId,
          filePath: relativePath,
          fileHash,
          mimeType: file.mimetype,
          status: ReceiptStatus.processed,
          extractedJson: extracted as unknown as Prisma.InputJsonValue,
          confidence: extracted.confidence,
        },
      });
      const duplicateWarning = await detectPossibleDuplicate(userId, extracted);
      return reply.status(201).send({
        receipt: {
          id: receipt.id,
          status: receipt.status,
          hasImage: true,
          extracted,
          confidence: receipt.confidence,
          cached: true,
          duplicateWarning,
          createdAt: receipt.createdAt.toISOString(),
        },
      });
    }

    // Check daily scan quota (FR-RCP-09)
    const usedToday = await prisma.receipt.count({
      where: {
        userId,
        createdAt: { gte: getWibDayStartUtc() },
      },
    });
    if (usedToday >= config.RECEIPT_DAILY_LIMIT) {
      await fs.unlink(fullPath).catch(() => {});
      throw new AppError(
        429,
        'RECEIPT_DAILY_LIMIT',
        `Batas harian Pindai Struk (${config.RECEIPT_DAILY_LIMIT} struk/hari) telah tercapai. Silakan catat manual atau coba lagi besok.`
      );
    }

    // Create pending receipt first
    const receipt = await prisma.receipt.create({
      data: {
        userId,
        filePath: relativePath,
        fileHash,
        mimeType: file.mimetype,
        status: ReceiptStatus.pending,
      },
    });

    const userCategories = await prisma.category.findMany({
      where: { userId, isArchived: false, isSystem: false },
      select: { name: true, kind: true },
    });

    try {
      const extracted = await extractReceiptWithGemini({
        imageBuffer,
        mimeType: file.mimetype,
        expenseCategories: userCategories.filter((c) => c.kind === 'expense').map((c) => c.name),
        incomeCategories: userCategories.filter((c) => c.kind === 'income').map((c) => c.name),
        todayWib: getTodayWibString(),
      });

      const updated = await prisma.receipt.update({
        where: { id: receipt.id },
        data: {
          status: ReceiptStatus.processed,
          extractedJson: extracted as unknown as Prisma.InputJsonValue,
          confidence: extracted.confidence,
        },
      });

      const duplicateWarning = await detectPossibleDuplicate(userId, extracted);

      return reply.status(201).send({
        receipt: {
          id: updated.id,
          status: updated.status,
          hasImage: true,
          extracted,
          confidence: updated.confidence,
          cached: false,
          duplicateWarning,
          createdAt: updated.createdAt.toISOString(),
        },
      });
    } catch (err) {
      await prisma.receipt.update({
        where: { id: receipt.id },
        data: { status: ReceiptStatus.failed },
      });
      throw err;
    }
  });

  app.post('/receipts/:id/reprocess', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const userId = request.user!.id;

    const receipt = await prisma.receipt.findFirst({ where: { id, userId } });
    if (!receipt || !receipt.filePath) {
      throw new AppError(404, 'NOT_FOUND', 'Foto struk tidak ditemukan.');
    }

    const fullPath = path.join(STORAGE_ROOT, receipt.filePath);
    const imageBuffer = await fs.readFile(fullPath).catch(() => null);
    if (!imageBuffer) {
      throw new AppError(404, 'FILE_MISSING', 'Berkas foto struk sudah tidak tersedia di server.');
    }

    const userCategories = await prisma.category.findMany({
      where: { userId, isArchived: false, isSystem: false },
      select: { name: true, kind: true },
    });

    try {
      const extracted = await extractReceiptWithGemini({
        imageBuffer,
        mimeType: receipt.mimeType,
        expenseCategories: userCategories.filter((c) => c.kind === 'expense').map((c) => c.name),
        incomeCategories: userCategories.filter((c) => c.kind === 'income').map((c) => c.name),
        todayWib: getTodayWibString(),
      });

      const updated = await prisma.receipt.update({
        where: { id: receipt.id },
        data: {
          status: ReceiptStatus.processed,
          extractedJson: extracted as unknown as Prisma.InputJsonValue,
          confidence: extracted.confidence,
        },
      });

      const duplicateWarning = await detectPossibleDuplicate(userId, extracted);

      return {
        receipt: {
          id: updated.id,
          status: updated.status,
          hasImage: true,
          extracted,
          confidence: updated.confidence,
          duplicateWarning,
        },
      };
    } catch (err) {
      await prisma.receipt.update({
        where: { id: receipt.id },
        data: { status: ReceiptStatus.failed },
      });
      throw err;
    }
  });

  // FR-RCP-04: Transaction created only when user confirms on review screen
  app.post('/receipts/:id/confirm', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = confirmReceiptSchema.parse(request.body);
    const userId = request.user!.id;

    const receipt = await prisma.receipt.findFirst({ where: { id, userId } });
    if (!receipt) {
      throw new AppError(404, 'NOT_FOUND', 'Data struk tidak ditemukan.');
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

    if (!wallet) throw new AppError(400, 'INVALID_WALLET', 'Dompet tidak valid.');
    if (!category || category.kind !== body.kind) {
      throw new AppError(400, 'INVALID_CATEGORY', 'Kategori tidak sesuai dengan jenis transaksi.');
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
        receiptId: receipt.id,
        visibleToFamily:
          request.user!.role === UserRole.admin ? Boolean(body.visibleToFamily) : false,
      },
      include: {
        wallet: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, kind: true, isSystem: true } },
      },
    });

    return reply.status(201).send({
      transaction: {
        id: created.id,
        walletId: created.walletId,
        categoryId: created.categoryId,
        kind: created.kind,
        amount: bigIntToNumber(created.amount),
        occurredOn: formatDateOnly(created.occurredOn),
        note: created.note,
        isAdjustment: created.isAdjustment,
        receiptId: created.receiptId,
        wallet: created.wallet,
        category: created.category,
      },
    });
  });

  // Optional proof/invoice attachment upload for ANY transaction (no AI scan, no daily quota)
  app.post('/receipts/attachment', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const userId = request.user!.id;

    if (!request.isMultipart()) {
      throw new AppError(400, 'INVALID_UPLOAD', 'Unggahan harus menggunakan multipart/form-data.');
    }

    const file = await request.file();
    if (!file) {
      throw new AppError(400, 'MISSING_FILE', 'Pilih foto struk atau berkas invoice terlebih dahulu.');
    }

    if (!ATTACHMENT_ALLOWED_MIME.has(file.mimetype)) {
      throw new AppError(
        400,
        'INVALID_MIME',
        'Format berkas tidak didukung. Gunakan gambar JPEG, PNG, WebP, atau dokumen PDF.'
      );
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of file.file) {
      totalBytes += chunk.length;
      if (totalBytes > MAX_FILE_BYTES) {
        throw new AppError(413, 'FILE_TOO_LARGE', 'Ukuran berkas maksimal 8 MB.');
      }
      chunks.push(chunk);
    }
    const fileBuffer = Buffer.concat(chunks);
    if (fileBuffer.length === 0) {
      throw new AppError(400, 'EMPTY_FILE', 'Berkas kosong.');
    }

    const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    const userDir = path.join(STORAGE_ROOT, userId);
    await fs.mkdir(userDir, { recursive: true });
    const filename = `proof-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${mimeToExt(file.mimetype)}`;
    const relativePath = path.join(userId, filename);
    const fullPath = path.join(STORAGE_ROOT, relativePath);
    await fs.writeFile(fullPath, fileBuffer);

    const receipt = await prisma.receipt.create({
      data: {
        userId,
        filePath: relativePath,
        fileHash,
        mimeType: file.mimetype,
        status: ReceiptStatus.processed,
      },
    });

    return reply.status(201).send({
      receipt: {
        id: receipt.id,
        mimeType: receipt.mimeType,
        status: receipt.status,
        hasImage: true,
        createdAt: receipt.createdAt.toISOString(),
      },
    });
  });

  // PRD 9.5: Authenticated private receipt/invoice access (with household sharing & admin visibility)
  app.get('/receipts/:id/image', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const current = request.user!;

    const receipt = await prisma.receipt.findUnique({
      where: { id },
      include: {
        user: {
          select: { id: true, householdId: true, role: true, shareOverviewWithMembers: true },
        },
        transactions: {
          where: { deletedAt: null },
          select: {
            userId: true,
            transferPairId: true,
            visibleToFamily: true,
            wallet: { select: { isFamilyShared: true } },
          },
        },
      },
    });

    if (!receipt || !receipt.filePath) {
      throw new AppError(404, 'NOT_FOUND', 'Bukti transaksi tidak ditemukan.');
    }

    const sameHousehold = receipt.user.householdId === current.householdId;
    let canView = receipt.userId === current.id;

    if (!canView && sameHousehold) {
      if (current.role === UserRole.admin) {
        canView = true;
      } else if (
        receipt.user.role === UserRole.admin &&
        receipt.user.shareOverviewWithMembers === true
      ) {
        canView = true;
      } else if (
        receipt.transactions.some(
          (t) =>
            t.userId === current.id ||
            t.wallet.isFamilyShared === true ||
            t.visibleToFamily === true
        )
      ) {
        canView = true;
      }
    }

    if (!canView) {
      throw new AppError(404, 'NOT_FOUND', 'Bukti transaksi tidak ditemukan.');
    }

    const fullPath = path.join(STORAGE_ROOT, receipt.filePath);
    const data = await fs.readFile(fullPath).catch(() => null);
    if (!data) {
      throw new AppError(404, 'NOT_FOUND', 'Berkas bukti transaksi tidak ditemukan.');
    }

    reply.header('Content-Type', receipt.mimeType);
    reply.header('Content-Disposition', 'inline');
    reply.header('Cache-Control', 'private, no-store');
    return reply.send(data);
  });

  // FR-RCP-07: Delete proof/invoice file without deleting linked transaction
  app.delete('/receipts/:id/image', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const userId = request.user!.id;

    const receipt = await prisma.receipt.findFirst({ where: { id, userId } });
    if (!receipt) {
      throw new AppError(404, 'NOT_FOUND', 'Bukti transaksi tidak ditemukan.');
    }

    if (receipt.filePath) {
      const fullPath = path.join(STORAGE_ROOT, receipt.filePath);
      await fs.unlink(fullPath).catch(() => {});
    }

    await prisma.$transaction([
      prisma.transaction.updateMany({
        where: { receiptId: receipt.id },
        data: { receiptId: null },
      }),
      prisma.receipt.delete({ where: { id: receipt.id } }),
    ]);

    return { ok: true };
  });
}
