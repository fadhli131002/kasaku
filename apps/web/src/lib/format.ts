const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 0,
});

export function formatRupiah(amount: number): string {
  // Intl id-ID outputs "Rp 1.250.000" (using non-breaking space); normalize spacing
  const isNeg = amount < 0;
  const abs = Math.abs(Math.trunc(amount));
  const formatted = numberFormatter.format(abs);
  return `${isNeg ? '-' : ''}Rp ${formatted}`;
}

export function formatCompactRupiah(amount: number): string {
  const isNeg = amount < 0;
  const abs = Math.abs(Math.trunc(amount));
  const sign = isNeg ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}jt`;
  }
  if (abs >= 100_000) {
    return `${sign}Rp ${Math.round(abs / 1_000)}rb`;
  }
  return `${sign}Rp ${numberFormatter.format(abs)}`;
}

export function formatPlainNumber(amount: number): string {
  return numberFormatter.format(Math.trunc(amount));
}

export function formatRupiahIntl(amount: number): string {
  return rupiahFormatter.format(amount);
}

export function getTodayWib(): string {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MONTH_NAMES_ID = [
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

const SHORT_MONTH_NAMES_ID = [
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

const DAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function formatDateGroupLabel(dateStr: string): string {
  const today = getTodayWib();
  if (dateStr === today) return 'Hari Ini';

  const [ty, tm, td] = today.split('-').map(Number);
  const yesterdayUtc = new Date(Date.UTC(ty, tm - 1, td - 1));
  const yStr = `${yesterdayUtc.getUTCFullYear()}-${String(yesterdayUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(yesterdayUtc.getUTCDate()).padStart(2, '0')}`;
  if (dateStr === yStr) return 'Kemarin';

  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAY_NAMES_ID[dt.getUTCDay()]}, ${d} ${SHORT_MONTH_NAMES_ID[m - 1]} ${y}`;
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${SHORT_MONTH_NAMES_ID[m - 1]} ${y}`;
}

export function formatPeriodLabel(monthKey: string, startDate: string, endDate: string, startDay: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const monthLabel = `${MONTH_NAMES_ID[m - 1]} ${y}`;
  if (startDay === 1) {
    return monthLabel;
  }
  return `${monthLabel} (${formatShortDate(startDate)} s.d. ${formatShortDate(endDate)})`;
}

export const WALLET_TYPE_LABELS: Record<'cash' | 'bank' | 'ewallet' | 'other', string> = {
  cash: 'Tunai',
  bank: 'Rekening Bank',
  ewallet: 'Dompet Digital',
  other: 'Lainnya',
};
