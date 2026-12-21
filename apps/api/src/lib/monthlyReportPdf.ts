import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { buildMonthlyReportData } from '../routes/reports.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.resolve(__dirname, '../../assets/fonts');

function resolveFonts(doc: PDFKit.PDFDocument) {
  const files = {
    regular: path.join(FONTS_DIR, 'Montserrat-Regular.ttf'),
    medium: path.join(FONTS_DIR, 'Montserrat-Medium.ttf'),
    semibold: path.join(FONTS_DIR, 'Montserrat-SemiBold.ttf'),
    bold: path.join(FONTS_DIR, 'Montserrat-Bold.ttf'),
  };
  if (
    fs.existsSync(files.regular) &&
    fs.existsSync(files.medium) &&
    fs.existsSync(files.semibold) &&
    fs.existsSync(files.bold)
  ) {
    doc.registerFont('Montserrat-Regular', files.regular);
    doc.registerFont('Montserrat-Medium', files.medium);
    doc.registerFont('Montserrat-SemiBold', files.semibold);
    doc.registerFont('Montserrat-Bold', files.bold);
    return {
      regular: 'Montserrat-Regular',
      medium: 'Montserrat-Medium',
      semibold: 'Montserrat-SemiBold',
      bold: 'Montserrat-Bold',
    };
  }
  return {
    regular: 'Helvetica',
    medium: 'Helvetica',
    semibold: 'Helvetica-Bold',
    bold: 'Helvetica-Bold',
  };
}

type ReportData = Awaited<ReturnType<typeof buildMonthlyReportData>>;

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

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

function formatRp(n: number): string {
  const neg = n < 0 ? '-' : '';
  return `${neg}Rp ${new Intl.NumberFormat('id-ID').format(Math.abs(Math.trunc(n)))}`;
}

function formatMonthLong(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTHS_ID[m - 1]} ${y}`;
}

function formatDateShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${SHORT_MONTHS_ID[m - 1]} ${y}`;
}

function compactRp(n: number): string {
  const neg = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) {
    return `${neg}Rp ${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')}M`;
  }
  if (abs >= 1_000_000) {
    return `${neg}Rp ${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')}jt`;
  }
  if (abs >= 1_000) {
    return `${neg}Rp ${Math.round(abs / 1_000)}rb`;
  }
  return `${neg}Rp ${Math.trunc(abs)}`;
}

const C = {
  obsidian: '#0E0E11',
  ink: '#111113',
  muted: '#5C5C66',
  subtle: '#8A8A94',
  canvas: '#F6F6F8',
  border: '#E4E4E9',
  white: '#FFFFFF',
  accent: '#0066D6',
  accentSoft: '#EBF3FC',
  income: '#157A36',
  incomeSoft: '#E9F6EE',
  expense: '#C81E1E',
  expenseSoft: '#FCEAEA',
  warning: '#A14B00',
  warningSoft: '#FDF3E7',
};

export async function generateMonthlyReportPdf(params: {
  user: { displayName: string; username: string };
  report: ReportData;
}): Promise<Buffer> {
  const { user, report } = params;

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 40, bottom: 20, left: 40, right: 40 },
      bufferPages: true,
      info: {
        Title: `Laporan Bulanan ${formatMonthLong(report.month)} - Kasaku`,
        Author: 'Kasaku',
      },
    });
    const F = resolveFonts(doc);

    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 40;
    const width = doc.page.width - 80; // 515.28pt on A4
    const bottomLimit = doc.page.height - 64;
    let y = 38;

    const addContinuationPage = () => {
      doc.addPage();
      doc
        .fillColor(C.muted)
        .font(F.bold)
        .fontSize(7.5)
        .text('KASAKU', left, 32, { characterSpacing: 1.2, lineBreak: false });
      doc
        .fillColor(C.subtle)
        .font(F.regular)
        .fontSize(8)
        .text(
          `Laporan Bulanan ${formatMonthLong(report.month)}  |  ${user.displayName}`,
          left,
          31.5,
          { width, align: 'right', lineBreak: false }
        );
      doc
        .moveTo(left, 46)
        .lineTo(left + width, 46)
        .lineWidth(0.5)
        .strokeColor(C.border)
        .stroke();
      y = 58;
    };

    const ensureSpace = (needed: number) => {
      if (y + needed > bottomLimit) {
        addContinuationPage();
      }
    };

    const drawSectionHeading = (title: string, subtitle?: string, minBodyHeight = 64) => {
      const headingHeight = subtitle ? 34 : 20;
      ensureSpace(headingHeight + minBodyHeight);
      doc
        .fillColor(C.ink)
        .font(F.bold)
        .fontSize(12)
        .text(title, left, y, { width, lineBreak: false });
      y += 16;
      if (subtitle) {
        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8.5)
          .text(subtitle, left, y, { width });
        y += 13;
      }
      y += 4;
    };

    // ------------------------------------------------------------------
    // 1. OBSIDIAN EXECUTIVE HEADER BANNER
    // ------------------------------------------------------------------
    const bannerH = 88;
    doc.roundedRect(left, y, width, bannerH, 14).fill(C.obsidian);

    // Subtle accent bar on left inside banner
    doc.roundedRect(left + 18, y + 20, 4, 48, 2).fill(C.accent);

    // Right account badge
    const badgeW = 144;
    const badgeX = left + width - badgeW - 18;
    const titleMaxW = badgeX - (left + 32) - 14;

    doc
      .fillColor('#A1A1AA')
      .font(F.bold)
      .fontSize(7.5)
      .text('KASAKU', left + 32, y + 18, {
        width: titleMaxW,
        characterSpacing: 1.2,
        lineBreak: false,
      });

    doc
      .fillColor(C.white)
      .font(F.bold)
      .fontSize(15.5)
      .text(`Laporan Bulanan ${formatMonthLong(report.month)}`, left + 32, y + 33, {
        width: titleMaxW,
        ellipsis: true,
        lineBreak: false,
      });

    doc
      .fillColor('#D1D1D6')
      .font(F.regular)
      .fontSize(8.5)
      .text(
        `Periode ${formatDateShort(report.period.startDate)} s.d. ${formatDateShort(report.period.endDate)}`,
        left + 32,
        y + 56,
        { width: titleMaxW, lineBreak: false }
      );

    doc.roundedRect(badgeX, y + 20, badgeW, 48, 10).fill('#1C1C22');
    doc
      .fillColor('#A1A1AA')
      .font(F.regular)
      .fontSize(7.5)
      .text('AKUN PRIBADI', badgeX + 12, y + 28, { width: badgeW - 24, align: 'right' });
    doc
      .fillColor(C.white)
      .font(F.bold)
      .fontSize(10)
      .text(user.displayName, badgeX + 12, y + 40, {
        width: badgeW - 24,
        align: 'right',
        ellipsis: true,
      });
    doc
      .fillColor('#A1A1AA')
      .font(F.regular)
      .fontSize(8)
      .text(`@${user.username}`, badgeX + 12, y + 53, {
        width: badgeW - 24,
        align: 'right',
        ellipsis: true,
      });

    y += bannerH + 16;

    // ------------------------------------------------------------------
    // 2. FOUR KPI SUMMARY CARDS
    // ------------------------------------------------------------------
    const gap = 10;
    const cardW = (width - gap * 3) / 4;
    const cardH = 74;

    const kpiCards = [
      {
        label: 'TOTAL PEMASUKAN',
        value: formatRp(report.summary.totalIncome),
        sub:
          report.comparison.incomeDiffPct !== null
            ? `${report.comparison.incomeDiffPct >= 0 ? '+' : ''}${report.comparison.incomeDiffPct}% vs bln lalu`
            : `${report.comparison.incomeDiff >= 0 ? '+' : ''}${formatRp(report.comparison.incomeDiff)} vs lalu`,
        color: C.income,
        pillBg: C.incomeSoft,
      },
      {
        label: 'TOTAL PENGELUARAN',
        value: formatRp(report.summary.totalExpense),
        sub:
          report.comparison.expenseDiffPct !== null
            ? `${report.comparison.expenseDiffPct >= 0 ? '+' : ''}${report.comparison.expenseDiffPct}% vs bln lalu`
            : `${report.comparison.expenseDiff >= 0 ? '+' : ''}${formatRp(report.comparison.expenseDiff)} vs lalu`,
        color: C.expense,
        pillBg: C.expenseSoft,
      },
      {
        label: 'SELISIH BERSIH',
        value: `${report.summary.netCashflow > 0 ? '+' : ''}${formatRp(report.summary.netCashflow)}`,
        sub: report.summary.netCashflow >= 0 ? 'Arus kas surplus' : 'Arus kas defisit',
        color: report.summary.netCashflow >= 0 ? C.ink : C.expense,
        pillBg: C.canvas,
      },
      {
        label: 'RASIO TABUNGAN',
        value:
          report.summary.savingsRatio !== null ? `${report.summary.savingsRatio}%` : 'Belum ada',
        sub:
          report.summary.savingsRatio !== null
            ? report.summary.savingsRatio >= 20
              ? 'Target sehat >= 20%'
              : 'Di bawah target 20%'
            : 'Belum ada pemasukan',
        color: C.accent,
        pillBg: C.accentSoft,
      },
    ];

    kpiCards.forEach((card, i) => {
      const cx = left + i * (cardW + gap);
      doc
        .roundedRect(cx, y, cardW, cardH, 10)
        .fillAndStroke(C.white, C.border);

      // Small colored indicator dot
      doc.circle(cx + 12, y + 14, 3).fill(card.color);

      doc
        .fillColor(C.muted)
        .font(F.bold)
        .fontSize(7)
        .text(card.label, cx + 20, y + 10.5, { width: cardW - 28 });

      doc
        .fillColor(card.color)
        .font(F.bold)
        .fontSize(11.5)
        .text(card.value, cx + 10, y + 28, { width: cardW - 20, ellipsis: true });

      doc
        .fillColor(C.muted)
        .font(F.regular)
        .fontSize(7.5)
        .text(card.sub, cx + 10, y + 51, { width: cardW - 20, ellipsis: true });
    });

    y += cardH + 12;

    // ------------------------------------------------------------------
    // 3. GOALS & DEBTS MUTATION TWO-COLUMN STRIP
    // ------------------------------------------------------------------
    const halfW = (width - gap) / 2;
    const stripH = 52;

    // Left: Goals
    doc.roundedRect(left, y, halfW, stripH, 10).fillAndStroke(C.canvas, C.border);
    doc
      .fillColor(C.muted)
      .font(F.bold)
      .fontSize(7.5)
      .text('SETORAN TARGET KEUANGAN BULAN INI', left + 12, y + 10);
    doc
      .fillColor(C.ink)
      .font(F.bold)
      .fontSize(12)
      .text(formatRp(report.goalsSummary.totalContributedThisMonth), left + 12, y + 24);
    doc
      .fillColor(C.muted)
      .font(F.regular)
      .fontSize(8)
      .text(
        `${report.goalsSummary.contributionCount} kali setoran`,
        left + 12,
        y + 27,
        { width: halfW - 24, align: 'right' }
      );

    // Right: Debts
    const rightX = left + halfW + gap;
    doc.roundedRect(rightX, y, halfW, stripH, 10).fillAndStroke(C.canvas, C.border);
    doc
      .fillColor(C.muted)
      .font(F.bold)
      .fontSize(7.5)
      .text('MUTASI UTANG & PIUTANG BULAN INI', rightX + 12, y + 10, { lineBreak: false });
    doc
      .fillColor(C.muted)
      .font(F.regular)
      .fontSize(8.5)
      .text('Bayar Utang', rightX + 12, y + 24, { lineBreak: false });
    doc
      .fillColor(C.ink)
      .font(F.bold)
      .fontSize(8.5)
      .text(formatRp(report.debtsSummary.debtPaidThisMonth), rightX + 12, y + 24, {
        width: halfW - 24,
        align: 'right',
        lineBreak: false,
      });
    doc
      .fillColor(C.muted)
      .font(F.regular)
      .fontSize(8.5)
      .text('Terima Piutang', rightX + 12, y + 36, { lineBreak: false });
    doc
      .fillColor(C.ink)
      .font(F.bold)
      .fontSize(8.5)
      .text(formatRp(report.debtsSummary.receivableCollectedThisMonth), rightX + 12, y + 36, {
        width: halfW - 24,
        align: 'right',
        lineBreak: false,
      });

    y += stripH + 20;

    // ------------------------------------------------------------------
    // 4. VECTOR BAR CHART: 6-MONTH INCOME VS EXPENSE TREND
    // ------------------------------------------------------------------
    const chartH = 128;
    drawSectionHeading(
      'Tren Arus Kas 6 Bulan Terakhir',
      'Perbandingan total pemasukan (hijau) dan pengeluaran (merah) tiap periode.',
      chartH + 10
    );

    doc.roundedRect(left, y, width, chartH, 12).fillAndStroke(C.white, C.border);

    // Legend top-right inside chart box
    const legY = y + 12;
    doc.roundedRect(left + width - 160, legY, 8, 8, 2).fill(C.income);
    doc
      .fillColor(C.muted)
      .font(F.regular)
      .fontSize(8)
      .text('Pemasukan', left + width - 148, legY, { lineBreak: false });
    doc.roundedRect(left + width - 86, legY, 8, 8, 2).fill(C.expense);
    doc
      .fillColor(C.muted)
      .font(F.regular)
      .fontSize(8)
      .text('Pengeluaran', left + width - 74, legY, { lineBreak: false });

    const plotLeft = left + 68;
    const plotRight = left + width - 18;
    const plotTop = y + 28;
    const plotBottom = y + chartH - 24;
    const plotH = plotBottom - plotTop;
    const plotW = plotRight - plotLeft;

    const rawMax = Math.max(0, ...report.sixMonthTrend.flatMap((m) => [m.income, m.expense]));

    if (rawMax === 0) {
      doc
        .fillColor(C.muted)
        .font(F.regular)
        .fontSize(9)
        .text('Belum ada data arus kas dalam 6 bulan terakhir.', left, y + 58, {
          width,
          align: 'center',
          lineBreak: false,
        });
    } else {
      // Horizontal reference lines (0%, 50%, 100%)
      [0, 0.5, 1].forEach((ratio) => {
        const ly = plotBottom - ratio * plotH;
        doc
          .moveTo(plotLeft, ly)
          .lineTo(plotRight, ly)
          .lineWidth(0.5)
          .strokeColor(C.border)
          .stroke();
        doc
          .fillColor(C.subtle)
          .font(F.regular)
          .fontSize(7)
          .text(compactRp(Math.round(rawMax * ratio)), left + 8, ly - 4, {
            width: 54,
            align: 'right',
            lineBreak: false,
          });
      });

      const slotW = plotW / Math.max(1, report.sixMonthTrend.length);
      const barW = Math.min(18, slotW * 0.28);

      report.sixMonthTrend.forEach((m, idx) => {
        const cx = plotLeft + idx * slotW + slotW / 2;
        const incH = m.income > 0 ? Math.max(3, (m.income / rawMax) * plotH) : 0;
        const expH = m.expense > 0 ? Math.max(3, (m.expense / rawMax) * plotH) : 0;

        if (incH > 0) {
          doc.roundedRect(cx - barW - 2, plotBottom - incH, barW, incH, 3).fill(C.income);
        }
        if (expH > 0) {
          doc.roundedRect(cx + 2, plotBottom - expH, barW, expH, 3).fill(C.expense);
        }

        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8)
          .text(m.label, cx - slotW / 2, plotBottom + 6, {
            width: slotW,
            align: 'center',
            lineBreak: false,
          });
      });
    }

    y += chartH + 20;

    // ------------------------------------------------------------------
    // 5. EXPENSE BY CATEGORY TABLE WITH PROGRESS BARS
    // ------------------------------------------------------------------
    drawSectionHeading(
      'Pengeluaran per Kategori',
      'Distribusi pengeluaran konsumsi berdasarkan kategori (tidak termasuk transfer & penyesuaian saldo).'
    );

    if (report.expenseByCategory.length === 0) {
      doc.roundedRect(left, y, width, 34, 10).fillAndStroke(C.canvas, C.border);
      doc
        .fillColor(C.muted)
        .font(F.regular)
        .fontSize(9)
        .text('Belum ada pengeluaran tercatat pada periode ini.', left + 14, y + 12);
      y += 48;
    } else {
      // Table header
      ensureSpace(46);
      doc.roundedRect(left, y, width, 24, 6).fill(C.canvas);
      doc.fillColor(C.muted).font(F.bold).fontSize(8);
      doc.text('KATEGORI', left + 12, y + 8, { width: 165 });
      doc.text('PORSI', left + 185, y + 8, { width: 145 });
      doc.text('TRANSAKSI', left + 335, y + 8, { width: 60, align: 'right' });
      doc.text('NOMINAL', left + 400, y + 8, { width: width - 412, align: 'right' });
      y += 26;

      report.expenseByCategory.forEach((cat, idx) => {
        ensureSpace(26);
        const rowH = 24;
        if (idx % 2 === 1) {
          doc.rect(left, y, width, rowH).fill('#FAFAFC');
        }
        doc
          .fillColor(C.ink)
          .font(F.bold)
          .fontSize(9)
          .text(cat.categoryName, left + 12, y + 7, { width: 165, ellipsis: true });

        // Inline bar
        const barTrackX = left + 185;
        const barTrackW = 95;
        doc.roundedRect(barTrackX, y + 9, barTrackW, 6, 3).fill(C.border);
        const fillW = Math.max(3, (Math.min(100, cat.percentage) / 100) * barTrackW);
        doc.roundedRect(barTrackX, y + 9, fillW, 6, 3).fill(C.accent);

        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8)
          .text(`${cat.percentage}%`, barTrackX + barTrackW + 6, y + 7.5, { width: 42 });

        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8.5)
          .text(`${cat.count}x`, left + 335, y + 7.5, { width: 60, align: 'right' });

        doc
          .fillColor(C.ink)
          .font(F.bold)
          .fontSize(9)
          .text(formatRp(cat.amount), left + 400, y + 7, { width: width - 412, align: 'right' });

        doc
          .moveTo(left, y + rowH)
          .lineTo(left + width, y + rowH)
          .lineWidth(0.5)
          .strokeColor(C.border)
          .stroke();

        y += rowH;
      });
      y += 16;
    }

    // ------------------------------------------------------------------
    // 6. BUDGET REALIZATION TABLE
    // ------------------------------------------------------------------
    drawSectionHeading('Realisasi Anggaran');

    if (report.budgetRealization.items.length === 0) {
      doc.roundedRect(left, y, width, 34, 10).fillAndStroke(C.canvas, C.border);
      doc
        .fillColor(C.muted)
        .font(F.regular)
        .fontSize(9)
        .text('Belum ada anggaran kategori yang ditetapkan untuk periode ini.', left + 14, y + 12);
      y += 48;
    } else {
      ensureSpace(46);
      doc.roundedRect(left, y, width, 24, 6).fill(C.canvas);
      doc.fillColor(C.muted).font(F.bold).fontSize(8);
      doc.text('KATEGORI', left + 12, y + 8, { width: 138 });
      doc.text('TERPAKAI', left + 154, y + 8, { width: 92, align: 'right' });
      doc.text('BATAS', left + 250, y + 8, { width: 92, align: 'right' });
      doc.text('PEMAKAIAN', left + 348, y + 8, { width: 72, align: 'right' });
      doc.text('STATUS', left + 428, y + 8, { width: width - 440, align: 'right' });
      y += 26;

      report.budgetRealization.items.forEach((b, idx) => {
        ensureSpace(26);
        const rowH = 25;
        if (idx % 2 === 1) doc.rect(left, y, width, rowH).fill('#FAFAFC');

        const stColor =
          b.status === 'exceeded' ? C.expense : b.status === 'warning' ? C.warning : C.income;
        const stBg =
          b.status === 'exceeded'
            ? C.expenseSoft
            : b.status === 'warning'
              ? C.warningSoft
              : C.incomeSoft;
        const stLabel =
          b.status === 'exceeded' ? 'Terlampaui' : b.status === 'warning' ? 'Perhatian' : 'Aman';

        doc
          .fillColor(C.ink)
          .font(F.bold)
          .fontSize(9)
          .text(b.categoryName, left + 12, y + 7.5, { width: 138, ellipsis: true });
        doc
          .fillColor(C.ink)
          .font(F.regular)
          .fontSize(8.5)
          .text(formatRp(b.spentAmount), left + 154, y + 8, { width: 92, align: 'right' });
        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8.5)
          .text(formatRp(b.budgetAmount), left + 250, y + 8, { width: 92, align: 'right' });
        doc
          .fillColor(C.ink)
          .font(F.bold)
          .fontSize(8.5)
          .text(`${b.percentage}%`, left + 348, y + 8, { width: 72, align: 'right' });

        // Status pill
        const pillW = 64;
        const pillX = left + width - pillW - 10;
        doc.roundedRect(pillX, y + 5, pillW, 15, 7).fill(stBg);
        doc
          .fillColor(stColor)
          .font(F.bold)
          .fontSize(7.5)
          .text(stLabel, pillX, y + 8.5, { width: pillW, align: 'center' });

        doc
          .moveTo(left, y + rowH)
          .lineTo(left + width, y + rowH)
          .lineWidth(0.5)
          .strokeColor(C.border)
          .stroke();
        y += rowH;
      });
      y += 16;
    }

    // ------------------------------------------------------------------
    // 7. TOP 5 TRANSACTIONS TABLE
    // ------------------------------------------------------------------
    drawSectionHeading('Lima Transaksi Terbesar');

    if (report.topTransactions.length === 0) {
      doc.roundedRect(left, y, width, 34, 10).fillAndStroke(C.canvas, C.border);
      doc
        .fillColor(C.muted)
        .font(F.regular)
        .fontSize(9)
        .text('Belum ada transaksi pada periode ini.', left + 14, y + 12);
      y += 48;
    } else {
      ensureSpace(46);
      doc.roundedRect(left, y, width, 24, 6).fill(C.canvas);
      doc.fillColor(C.muted).font(F.bold).fontSize(8);
      doc.text('TANGGAL', left + 12, y + 8, { width: 72 });
      doc.text('KATEGORI & CATATAN', left + 88, y + 8, { width: 200 });
      doc.text('DOMPET', left + 292, y + 8, { width: 100 });
      doc.text('NOMINAL', left + 396, y + 8, { width: width - 408, align: 'right' });
      y += 26;

      report.topTransactions.forEach((t, idx) => {
        ensureSpace(28);
        const rowH = 26;
        if (idx % 2 === 1) doc.rect(left, y, width, rowH).fill('#FAFAFC');

        const isIncome = t.kind === 'income';
        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8.5)
          .text(formatDateShort(t.occurredOn), left + 12, y + 8, { width: 72 });

        const desc = t.note ? `${t.categoryName} (${t.note})` : t.categoryName;
        doc
          .fillColor(C.ink)
          .font(F.bold)
          .fontSize(8.5)
          .text(desc, left + 88, y + 8, { width: 200, ellipsis: true });

        doc
          .fillColor(C.muted)
          .font(F.regular)
          .fontSize(8.5)
          .text(t.walletName, left + 292, y + 8, { width: 100, ellipsis: true });

        doc
          .fillColor(isIncome ? C.income : C.ink)
          .font(F.bold)
          .fontSize(9)
          .text(`${isIncome ? '+' : '-'}${formatRp(t.amount)}`, left + 396, y + 8, {
            width: width - 408,
            align: 'right',
          });

        doc
          .moveTo(left, y + rowH)
          .lineTo(left + width, y + rowH)
          .lineWidth(0.5)
          .strokeColor(C.border)
          .stroke();

        y += rowH;
      });
      y += 16;
    }

    // ------------------------------------------------------------------
    // 8. FOOTER ON EVERY PAGE (never triggers auto page break)
    // ------------------------------------------------------------------
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    for (let i = range.start; i < range.start + totalPages; i++) {
      doc.switchToPage(i);
      const prevBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;

      const fy = doc.page.height - 40;
      doc
        .moveTo(left, fy)
        .lineTo(left + width, fy)
        .lineWidth(0.5)
        .strokeColor(C.border)
        .stroke();

      doc
        .fillColor(C.subtle)
        .font(F.regular)
        .fontSize(7.5)
        .text(
          'Dokumen dibuat otomatis oleh Kasaku. Seluruh angka bersifat informatif dan bukan nasihat keuangan.',
          left,
          fy + 9,
          { width: width - 75, lineBreak: false }
        );

      doc
        .fillColor(C.muted)
        .font(F.bold)
        .fontSize(7.5)
        .text(`Halaman ${i + 1} / ${totalPages}`, left + width - 75, fy + 9, {
          width: 75,
          align: 'right',
          lineBreak: false,
        });

      doc.page.margins.bottom = prevBottom;
    }

    doc.end();
  });
}
