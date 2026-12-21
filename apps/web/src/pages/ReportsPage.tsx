import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, FinancialHealthResponse, MonthlyReportResponse } from '../lib/api';
import { formatPeriodLabel, formatRupiah, formatShortDate, getTodayWib } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { SegmentedControl } from '../components/MotionPrimitives';
import { PageHeader } from '../components/PageHeader';
import {
  ArrowNarrowLeftIcon,
  ArrowNarrowRightIcon,
  ChartBarIcon,
  CheckedIcon,
  DownloadIcon,
  HeartIcon,
  InfoCircleIcon,
  TriangleAlertIcon,
} from '../components/icons';

const DONUT_COLORS = ['#1E9BFF', '#34D369', '#FF6961', '#FFB340', '#818CF8', '#2DD4BF', '#94A3B8'];

interface TooltipEntry {
  name?: string;
  value?: number | string | null;
  color?: string;
  payload?: Record<string, unknown>;
}

function ChartTooltip({
  active,
  payload,
  label,
  labelPrefix,
  valueFormatter,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  labelPrefix?: string;
  valueFormatter: (val: number | null, entry?: TooltipEntry) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const heading =
    label !== undefined && label !== null && String(label).length > 0
      ? `${labelPrefix ?? ''}${label}`
      : String(payload[0]?.name ?? '');

  return (
    <div
      className="min-w-[164px] rounded-2xl px-3.5 py-2.5 text-xs"
      style={{
        backgroundColor: 'var(--bg-surface-solid)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-toast)',
        color: 'var(--text-primary)',
      }}
    >
      {heading && (
        <p
          className="mb-2 border-b pb-1.5 text-[11px] font-semibold"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          {heading}
        </p>
      )}
      <div className="space-y-1.5">
        {payload.map((entry, idx) => {
          const rawVal = entry.value;
          const numericVal =
            rawVal === null || rawVal === undefined || rawVal === '' ? null : Number(rawVal);
          const dotColor =
            entry.color && !entry.color.startsWith('url(')
              ? entry.color
              : entry.name === 'Pemasukan'
                ? '#34D369'
                : entry.name === 'Pengeluaran'
                  ? '#FF6961'
                  : '#1E9BFF';

          return (
            <div key={`${entry.name ?? 'item'}-${idx}`} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <span>{entry.name}</span>
              </span>
              <span className="tabular-nums font-bold" style={{ color: 'var(--text-primary)' }}>
                {valueFormatter(numericVal, entry)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function compactRupiah(val: number): string {
  const neg = val < 0 ? '-' : '';
  const abs = Math.abs(val);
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

function indicatorMeta(status: 'poor' | 'adequate' | 'healthy') {
  if (status === 'healthy') {
    return { label: 'Sehat', color: 'var(--income)', bg: 'var(--income-soft)' };
  }
  if (status === 'adequate') {
    return { label: 'Cukup', color: 'var(--warning)', bg: 'var(--warning-soft)' };
  }
  return { label: 'Kurang', color: 'var(--expense)', bg: 'var(--expense-soft)' };
}

export function ReportsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'monthly' | 'health'>(() =>
    searchParams.get('tab') === 'health' ? 'health' : 'monthly'
  );
  const [month, setMonth] = useState(() => getTodayWib().slice(0, 7));
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'health' || paramTab === 'monthly') {
      setTab(paramTab);
    }
  }, [searchParams]);

  const handleTabChange = (next: 'monthly' | 'health') => {
    setTab(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'health') nextParams.set('tab', 'health');
    else nextParams.delete('tab');
    setSearchParams(nextParams, { replace: true });
  };

  const familyMembersQuery = useQuery({
    queryKey: ['family-accessible-members'],
    queryFn: () =>
      apiRequest<{
        members: { id: string; username: string; displayName: string; role: 'admin' | 'member' }[];
      }>('/family/accessible-members'),
    enabled: user?.role === 'admin' && tab === 'monthly',
  });

  const memberQueryParam = selectedMemberId ? `&memberId=${encodeURIComponent(selectedMemberId)}` : '';
  const selectedMemberObj = familyMembersQuery.data?.members.find((m) => m.id === selectedMemberId);
  const activeOwnerLabel = selectedMemberObj
    ? selectedMemberObj.displayName
    : user?.displayName ?? 'Saya';

  const reportQuery = useQuery({
    queryKey: ['monthly-report', month, selectedMemberId],
    queryFn: () =>
      apiRequest<MonthlyReportResponse>(`/reports/monthly?month=${month}${memberQueryParam}`),
    enabled: tab === 'monthly',
  });

  const healthQuery = useQuery({
    queryKey: ['financial-health'],
    queryFn: () => apiRequest<FinancialHealthResponse>('/reports/financial-health'),
    enabled: tab === 'health',
  });

  const data = reportQuery.data;
  const health = healthQuery.data;
  const periodLabel = data
    ? formatPeriodLabel(month, data.period.startDate, data.period.endDate, data.period.periodStartDay)
    : month;

  return (
    <div className="pb-6">
      <PageHeader
        title="Laporan"
        action={
          tab === 'monthly' ? (
            <div className="flex items-center gap-2">
              <a
                href={`/api/v1/reports/monthly/csv?month=${month}${memberQueryParam}`}
                download={`laporan-keuangan-${selectedMemberObj ? `${selectedMemberObj.username}-` : ''}${month}.csv`}
                className="btn-secondary inline-flex items-center gap-1.5 px-3.5 text-sm"
              >
                <DownloadIcon size={16} />
                <span>CSV</span>
              </a>
              <a
                href={`/api/v1/reports/monthly/pdf?month=${month}${memberQueryParam}`}
                download={`laporan-bulanan-${selectedMemberObj ? `${selectedMemberObj.username}-` : ''}${month}.pdf`}
                className="btn-primary inline-flex items-center gap-1.5 px-3.5 text-sm"
              >
                <DownloadIcon size={16} />
                <span>PDF</span>
              </a>
            </div>
          ) : undefined
        }
      />

      {/* Two-tab Spring Segmented Control */}
      <SegmentedControl
        layoutId="reports-tab-pill"
        ariaLabel="Jenis laporan"
        value={tab}
        onChange={handleTabChange}
        className="mb-5"
        options={[
          { value: 'monthly', label: 'Laporan Bulanan' },
          { value: 'health', label: 'Kesehatan Keuangan' },
        ]}
      />

      {tab === 'health' ? (
        healthQuery.isLoading ? (
          <LoadingState label="Menghitung skor kesehatan keuangan..." />
        ) : healthQuery.isError ? (
          <ErrorState
            message={
              healthQuery.error instanceof Error
                ? healthQuery.error.message
                : 'Skor kesehatan keuangan tidak dapat dimuat.'
            }
            onRetry={() => void healthQuery.refetch()}
          />
        ) : health ? (
          <div className="space-y-5">
            {health.insufficientData ? (
              <div className="surface-card flex flex-col items-center gap-3 px-6 py-10 text-center">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <HeartIcon size={24} />
                </div>
                <h2 className="headline-text">Data belum cukup</h2>
                <p className="max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {health.recommendations[0]}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Riwayat tercatat saat ini: {health.daysOfData} dari minimal {health.daysRequired}{' '}
                  hari.
                </p>
              </div>
            ) : (
              <>
                {/* Score Hero (FR-HLT-01) */}
                <section className="obsidian-hero p-6 text-center">
                  <p className="text-xs font-medium text-white/70">Skor Kesehatan Keuangan</p>
                  <p className="tabular-nums mt-2 text-5xl font-bold text-white">
                    {health.score}
                    <span className="text-xl font-medium text-white/50"> / 100</span>
                  </p>
                  <span
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold"
                    style={{
                      backgroundColor:
                        (health.score ?? 0) >= 70
                          ? 'rgba(52, 211, 105, 0.2)'
                          : (health.score ?? 0) >= 50
                            ? 'rgba(255, 179, 64, 0.2)'
                            : 'rgba(255, 105, 97, 0.2)',
                      color:
                        (health.score ?? 0) >= 70
                          ? '#34D369'
                          : (health.score ?? 0) >= 50
                            ? '#FFB340'
                            : '#FF6961',
                    }}
                  >
                    {health.label}
                  </span>
                  <p className="mt-4 text-xs text-white/60">
                    Seluruh angka bersifat informatif dan bukan nasihat keuangan.
                  </p>
                </section>

                {/* 6-Month Score Trend */}
                <section className="surface-card p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="headline-text">Tren Skor 6 Bulan Terakhir</h2>
                    <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      <span className="h-2 w-2 rounded-full bg-[#1E9BFF]" />
                      Skor (0-100)
                    </span>
                  </div>
                  <div className="mt-4 h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={health.sixMonthTrend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                        <defs>
                          <linearGradient id="kasakuScoreFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#1E9BFF" stopOpacity={0.28} />
                            <stop offset="100%" stopColor="#1E9BFF" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke="var(--border-hairline)" strokeDasharray="3 4" />
                        <XAxis
                          dataKey="label"
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                          dy={6}
                        />
                        <YAxis
                          domain={[0, 100]}
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                          width={40}
                        />
                        <Tooltip
                          cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1, strokeDasharray: '4 4' }}
                          content={
                            <ChartTooltip
                              valueFormatter={(v) => (v !== null ? `${v} / 100` : 'Belum ada data')}
                            />
                          }
                        />
                        <Area
                          type="monotone"
                          dataKey="score"
                          name="Skor"
                          stroke="#1E9BFF"
                          strokeWidth={2.5}
                          fill="url(#kasakuScoreFill)"
                          connectNulls
                          dot={{ r: 3.5, fill: '#1E9BFF', stroke: 'var(--bg-surface-solid)', strokeWidth: 2 }}
                          activeDot={{ r: 5.5, fill: '#1E9BFF', stroke: 'var(--bg-surface-solid)', strokeWidth: 2.5 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* 4 Indicators Breakdown (FR-HLT-02) */}
                <section aria-label="Indikator kesehatan keuangan" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  {health.indicators.map((ind) => {
                    const meta = indicatorMeta(ind.status);
                    return (
                      <div key={ind.key} className="surface-card flex flex-col justify-between gap-3 p-4">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold">{ind.title}</h3>
                              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                Bobot {ind.weight}% · {ind.thresholdText}
                              </p>
                            </div>
                            <span
                              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: meta.bg, color: meta.color }}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <p className="tabular-nums mt-2 text-2xl font-bold">{ind.formattedValue}</p>
                        </div>

                        <div className="space-y-2">
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--bg-secondary)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${ind.score}%`, backgroundColor: meta.color }}
                            />
                          </div>
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {ind.explanation}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </section>

                {/* Rule-based Recommendations (FR-HLT-03) */}
                <section className="surface-card p-5">
                  <h2 className="headline-text mb-3">Catatan & Rekomendasi</h2>
                  {health.recommendations.length === 0 ? (
                    <div className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--income)' }}>
                      <CheckedIcon size={18} />
                      <span>Seluruh empat indikator berada dalam ambang sehat pada periode ini.</span>
                    </div>
                  ) : (
                    <ul className="space-y-2.5">
                      {health.recommendations.map((rec, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-sm">
                          <span className="mt-0.5 shrink-0" style={{ color: 'var(--warning)' }}>
                            <TriangleAlertIcon size={16} />
                          </span>
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            <div className="flex items-start gap-2 px-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <InfoCircleIcon size={15} className="mt-0.5 shrink-0" />
              <span>
                Skor dihitung secara deterministik dari data transaksi, dompet likuid, anggaran,
                target Dana Darurat, dan cicilan utang aktif Anda.
              </span>
            </div>
          </div>
        ) : null
      ) : (
        <div className="space-y-5">
          {/* Account isolation banner / Admin per-person selector */}
          <div className="surface-card space-y-2.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Laporan Milik (Terpisah per Akun)
                </p>
                <p className="text-sm font-bold">{activeOwnerLabel}</p>
              </div>
              <span
                className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {selectedMemberId ? 'Laporan Anggota' : 'Laporan Pribadi'}
              </span>
            </div>

            {user?.role === 'admin' && (familyMembersQuery.data?.members.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedMemberId('')}
                  className="min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: !selectedMemberId ? 'var(--accent)' : 'var(--bg-secondary)',
                    color: !selectedMemberId ? '#FFFFFF' : 'var(--text-primary)',
                  }}
                >
                  Saya ({user.displayName})
                </button>
                {(familyMembersQuery.data?.members ?? []).map((m) => {
                  const active = selectedMemberId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMemberId(m.id)}
                      className="min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'var(--bg-secondary)',
                        color: active ? '#FFFFFF' : 'var(--text-primary)',
                      }}
                    >
                      {m.displayName}
                    </button>
                  );
                })}
              </div>
            )}

            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Setiap laporan bulanan dihitung khusus dari transaksi milik {activeOwnerLabel} saja,
              tidak tercampur dengan akun keluarga lain.
            </p>
          </div>

          {/* Month Navigator */}
          <div className="surface-card flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              aria-label="Bulan sebelumnya"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ArrowNarrowLeftIcon size={18} />
            </button>
            <p className="text-center text-sm font-semibold">{periodLabel}</p>
            <button
              type="button"
              aria-label="Bulan berikutnya"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ArrowNarrowRightIcon size={18} />
            </button>
          </div>

          {reportQuery.isLoading ? (
            <LoadingState label="Menghitung laporan bulanan..." />
          ) : reportQuery.isError ? (
            <ErrorState
              message={
                reportQuery.error instanceof Error
                  ? reportQuery.error.message
                  : 'Laporan bulanan tidak dapat dimuat.'
              }
              onRetry={() => void reportQuery.refetch()}
            />
          ) : data ? (
            <>
              <section className="obsidian-hero p-5 sm:p-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-white/65">Pemasukan</p>
                    <p className="tabular-nums mt-1 text-2xl font-bold text-[#34D369]">
                      {formatRupiah(data.summary.totalIncome)}
                    </p>
                    <p className="tabular-nums mt-1 text-xs text-white/70">
                      {data.comparison.incomeDiff >= 0 ? '+' : ''}
                      {formatRupiah(data.comparison.incomeDiff)}
                      {data.comparison.incomeDiffPct !== null
                        ? ` (${data.comparison.incomeDiffPct > 0 ? '+' : ''}${data.comparison.incomeDiffPct}%)`
                        : ''}{' '}
                      vs bln lalu
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-white/65">Pengeluaran</p>
                    <p className="tabular-nums mt-1 text-2xl font-bold text-[#FF6961]">
                      {formatRupiah(data.summary.totalExpense)}
                    </p>
                    <p className="tabular-nums mt-1 text-xs text-white/70">
                      {data.comparison.expenseDiff >= 0 ? '+' : ''}
                      {formatRupiah(data.comparison.expenseDiff)}
                      {data.comparison.expenseDiffPct !== null
                        ? ` (${data.comparison.expenseDiffPct > 0 ? '+' : ''}${data.comparison.expenseDiffPct}%)`
                        : ''}{' '}
                      vs bln lalu
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-white/65">Selisih Bersih & Rasio Tabungan</p>
                    <p className="tabular-nums mt-1 text-2xl font-bold text-white">
                      {data.summary.netCashflow >= 0 ? '+' : ''}
                      {formatRupiah(data.summary.netCashflow)}
                    </p>
                    <p className="tabular-nums mt-1 text-xs text-white/70">
                      Rasio tabungan:{' '}
                      {data.summary.savingsRatio !== null
                        ? `${data.summary.savingsRatio}%`
                        : 'Belum ada pemasukan'}
                    </p>
                  </div>
                </div>
              </section>

              <div className="grid grid-cols-2 gap-2.5 md:hidden">
                <a
                  href={`/api/v1/reports/monthly/csv?month=${month}${memberQueryParam}`}
                  download={`laporan-keuangan-${selectedMemberObj ? `${selectedMemberObj.username}-` : ''}${month}.csv`}
                  className="btn-secondary flex items-center justify-center gap-2 text-sm"
                >
                  <DownloadIcon size={16} />
                  <span>Unduh CSV</span>
                </a>
                <a
                  href={`/api/v1/reports/monthly/pdf?month=${month}${memberQueryParam}`}
                  download={`laporan-bulanan-${selectedMemberObj ? `${selectedMemberObj.username}-` : ''}${month}.pdf`}
                  className="btn-primary flex items-center justify-center gap-2 text-sm"
                >
                  <DownloadIcon size={16} />
                  <span>Unduh PDF</span>
                </a>
              </div>

              <section className="surface-card p-5">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="headline-text">Pemasukan vs Pengeluaran (6 Bulan Terakhir)</h2>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Perbandingan arus kas bulanan dalam Rupiah.
                    </p>
                  </div>
                  <div className="flex items-center gap-3.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#34D369]" />
                      Pemasukan
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#FF6961]" />
                      Pengeluaran
                    </span>
                  </div>
                </div>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.sixMonthTrend}
                      barGap={6}
                      barCategoryGap="26%"
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="kasakuIncomeBar" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34D369" stopOpacity={1} />
                          <stop offset="100%" stopColor="#16A34A" stopOpacity={0.85} />
                        </linearGradient>
                        <linearGradient id="kasakuExpenseBar" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#FF6961" stopOpacity={1} />
                          <stop offset="100%" stopColor="#DC2626" stopOpacity={0.85} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="var(--border-hairline)" strokeDasharray="3 4" />
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        dy={6}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        tickFormatter={compactRupiah}
                        width={68}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148, 163, 184, 0.08)', radius: 10 }}
                        content={
                          <ChartTooltip
                            valueFormatter={(v) => formatRupiah(Number(v ?? 0))}
                          />
                        }
                      />
                      <Bar
                        dataKey="income"
                        name="Pemasukan"
                        fill="url(#kasakuIncomeBar)"
                        radius={[8, 8, 2, 2]}
                        maxBarSize={28}
                      />
                      <Bar
                        dataKey="expense"
                        name="Pengeluaran"
                        fill="url(#kasakuExpenseBar)"
                        radius={[8, 8, 2, 2]}
                        maxBarSize={28}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="surface-card p-5">
                <h2 className="headline-text">Komposisi Pengeluaran per Kategori</h2>
                {data.expenseByCategory.length === 0 ? (
                  <p className="mt-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Belum ada pengeluaran tercatat pada periode ini.
                  </p>
                ) : (
                  <div className="mt-4 grid grid-cols-1 items-center gap-6 md:grid-cols-2">
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={data.expenseByCategory}
                            dataKey="amount"
                            nameKey="categoryName"
                            innerRadius={58}
                            outerRadius={88}
                            paddingAngle={3}
                            cornerRadius={5}
                            stroke="none"
                          >
                            {data.expenseByCategory.map((entry, index) => (
                              <Cell
                                key={entry.categoryId}
                                fill={DONUT_COLORS[index % DONUT_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            content={
                              <ChartTooltip
                                valueFormatter={(v, entry) => {
                                  const pct = entry?.payload?.percentage;
                                  const rp = formatRupiah(Number(v ?? 0));
                                  return typeof pct === 'number' ? `${rp} (${pct}%)` : rp;
                                }}
                              />
                            }
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>

                    <ul className="space-y-2.5 text-sm">
                      {data.expenseByCategory.map((cat, idx) => (
                        <li key={cat.categoryId} className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full"
                              style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                            />
                            <span className="truncate font-medium">{cat.categoryName}</span>
                          </div>
                          <div className="tabular-nums shrink-0 text-right">
                            <span className="font-semibold">{formatRupiah(cat.amount)}</span>
                            <span
                              className="ml-2 text-xs"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {cat.percentage}%
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="surface-card p-5">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="headline-text">Tren Saldo Harian</h2>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Pergerakan total saldo dompet aktif sepanjang periode {periodLabel}.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    <span className="h-2.5 w-2.5 rounded-full bg-[#1E9BFF]" />
                    Total Saldo
                  </span>
                </div>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.dailyBalanceTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="kasakuBalanceFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#1E9BFF" stopOpacity={0.26} />
                          <stop offset="100%" stopColor="#1E9BFF" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="var(--border-hairline)" strokeDasharray="3 4" />
                      <XAxis
                        dataKey="dayLabel"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        dy={6}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        tickFormatter={compactRupiah}
                        width={68}
                      />
                      <Tooltip
                        cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1, strokeDasharray: '4 4' }}
                        content={
                          <ChartTooltip
                            labelPrefix="Tanggal "
                            valueFormatter={(v) => formatRupiah(Number(v ?? 0))}
                          />
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="balance"
                        name="Saldo"
                        stroke="#1E9BFF"
                        strokeWidth={2.5}
                        fill="url(#kasakuBalanceFill)"
                        dot={false}
                        activeDot={{ r: 5, fill: '#1E9BFF', stroke: 'var(--bg-surface-solid)', strokeWidth: 2.5 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Goals Progress & Debt Mutations this month (FR-RPT-02) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <section className="surface-card p-5">
                  <h2 className="headline-text">Setoran Target Keuangan Bulan Ini</h2>
                  <p className="tabular-nums mt-2 text-2xl font-bold">
                    {formatRupiah(data.goalsSummary.totalContributedThisMonth)}
                  </p>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Dari {data.goalsSummary.contributionCount} kali setoran pada periode ini.
                  </p>
                </section>

                <section className="surface-card p-5">
                  <h2 className="headline-text">Mutasi Utang & Piutang Bulan Ini</h2>
                  <div className="mt-2 space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--text-secondary)' }}>Pembayaran Utang</span>
                      <strong className="tabular-nums">
                        {formatRupiah(data.debtsSummary.debtPaidThisMonth)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--text-secondary)' }}>Penerimaan Piutang</span>
                      <strong className="tabular-nums">
                        {formatRupiah(data.debtsSummary.receivableCollectedThisMonth)}
                      </strong>
                    </div>
                  </div>
                </section>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <section className="surface-card p-5">
                  <h2 className="headline-text mb-3">5 Transaksi Terbesar</h2>
                  {data.topTransactions.length === 0 ? (
                    <EmptyState
                      icon={<ChartBarIcon size={20} />}
                      title="Belum ada transaksi"
                      description="Transaksi terbesar pada bulan ini akan tampil di sini."
                    />
                  ) : (
                    <ul className="divide-y divide-[var(--border-hairline)]">
                      {data.topTransactions.map((t) => (
                        <li key={t.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{t.categoryName}</p>
                            <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {formatShortDate(t.occurredOn)} · {t.walletName}
                              {t.note ? ` · ${t.note}` : ''}
                            </p>
                          </div>
                          <span
                            className="tabular-nums shrink-0 text-sm font-semibold"
                            style={{
                              color: t.kind === 'income' ? 'var(--income)' : 'var(--text-primary)',
                            }}
                          >
                            {t.kind === 'income' ? '+' : '-'}
                            {formatRupiah(t.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="surface-card p-5">
                  <h2 className="headline-text mb-3">Realisasi Anggaran</h2>
                  {data.budgetRealization.items.length === 0 ? (
                    <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                      Belum ada anggaran kategori yang ditetapkan untuk periode ini.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {data.budgetRealization.items.map((b) => (
                        <li key={b.categoryId} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-semibold">{b.categoryName}</span>
                            <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              {formatRupiah(b.spentAmount)} / {formatRupiah(b.budgetAmount)} ({b.percentage}%)
                            </span>
                          </div>
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--bg-secondary)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, b.percentage)}%`,
                                backgroundColor:
                                  b.status === 'exceeded'
                                    ? 'var(--expense)'
                                    : b.status === 'warning'
                                      ? 'var(--warning)'
                                      : 'var(--income)',
                              }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
