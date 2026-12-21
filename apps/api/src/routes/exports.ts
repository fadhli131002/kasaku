import { FastifyInstance } from 'fastify';
import { TransactionKind } from '@prisma/client';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { bigIntToNumber } from '../lib/balance.js';
import { generateMonthlyReportPdf } from '../lib/monthlyReportPdf.js';
import { formatDateOnly, getCurrentPeriodRange } from '../lib/period.js';
import { prisma } from '../lib/prisma.js';
import { requireAuthCompleted } from '../plugins/auth.js';
import { buildMonthlyReportData, resolveReportTargetUser } from './reports.js';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportRoutes(app: FastifyInstance) {
  // FR-EXP-01: Export all user transactions to CSV or XLSX
  app.get('/exports/transactions', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const query = z
      .object({
        format: z.enum(['csv', 'xlsx']).default('csv'),
      })
      .parse(request.query);

    const user = request.user!;
    const transactions = await prisma.transaction.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      include: {
        wallet: { select: { name: true } },
        category: { select: { name: true } },
      },
    });

    const rows = transactions.map((t) => ({
      tanggal: formatDateOnly(t.occurredOn),
      jenis: t.transferPairId
        ? 'Transfer'
        : t.isAdjustment
          ? 'Penyesuaian Saldo'
          : t.kind === TransactionKind.income
            ? 'Pemasukan'
            : 'Pengeluaran',
      kategori: t.category.name,
      dompet: t.wallet.name,
      nominal: bigIntToNumber(t.amount),
      catatan: t.note,
    }));

    const stamp = formatDateOnly(new Date());

    if (query.format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Kasaku';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Transaksi');
      sheet.columns = [
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Jenis', key: 'jenis', width: 18 },
        { header: 'Kategori', key: 'kategori', width: 24 },
        { header: 'Dompet', key: 'dompet', width: 20 },
        { header: 'Nominal (Rp)', key: 'nominal', width: 18 },
        { header: 'Catatan', key: 'catatan', width: 38 },
      ];

      sheet.getRow(1).font = { bold: true };
      for (const r of rows) {
        sheet.addRow(r);
      }
      sheet.getColumn('nominal').numFmt = '"Rp "#,##0';

      const buffer = await workbook.xlsx.writeBuffer();
      reply.header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      reply.header(
        'Content-Disposition',
        `attachment; filename="transaksi-keuangan-${stamp}.xlsx"`
      );
      return reply.send(Buffer.from(buffer));
    }

    const lines = ['Tanggal,Jenis,Kategori,Dompet,Nominal (Rp),Catatan'];
    for (const r of rows) {
      lines.push(
        [
          escapeCsvCell(r.tanggal),
          escapeCsvCell(r.jenis),
          escapeCsvCell(r.kategori),
          escapeCsvCell(r.dompet),
          r.nominal,
          escapeCsvCell(r.catatan),
        ].join(',')
      );
    }

    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="transaksi-keuangan-${stamp}.csv"`);
    return reply.send('\uFEFF' + lines.join('\r\n'));
  });

  // FR-RPT-04 (Fase 2): Executive Printable Monthly Report PDF (strictly isolated per account)
  app.get('/reports/monthly/pdf', { preHandler: [requireAuthCompleted] }, async (request, reply) => {
    const query = z
      .object({
        month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        memberId: z.string().min(1).optional(),
      })
      .parse(request.query);

    const target = await resolveReportTargetUser(request.user!, query.memberId);
    const monthKey = query.month ?? getCurrentPeriodRange(target.periodStartDay).monthKey;
    const report = await buildMonthlyReportData(target, monthKey);

    const pdfBuffer = await generateMonthlyReportPdf({
      user: { displayName: target.displayName, username: target.username },
      report,
    });

    const fileSuffix = target.isSelf ? report.month : `${target.username}-${report.month}`;
    reply.header('Content-Type', 'application/pdf');
    reply.header(
      'Content-Disposition',
      `attachment; filename="laporan-bulanan-${fileSuffix}.pdf"`
    );
    return reply.send(pdfBuffer);
  });
}
