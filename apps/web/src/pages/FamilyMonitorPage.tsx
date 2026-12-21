import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { ApiError, apiRequest, WalletItem, WalletType } from '../lib/api';
import {
  formatPeriodLabel,
  formatRupiah,
  formatShortDate,
  getTodayWib,
  WALLET_TYPE_LABELS,
} from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { DatePicker } from '../components/DatePicker';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { SegmentedControl } from '../components/MotionPrimitives';
import { PageHeader } from '../components/PageHeader';
import { ReceiptAttachmentField, uploadReceiptAttachment } from '../components/ReceiptAttachment';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import {
  ArrowNarrowDownIcon,
  ArrowNarrowLeftIcon,
  ArrowNarrowRightIcon,
  ArrowNarrowUpIcon,
  CameraIcon,
  CreditCardIcon,
  FileDescriptionIcon,
  MagnifierIcon,
  PlusIcon,
  RightChevronIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  UsersGroupIcon,
  WalletIcon,
} from '../components/icons';

interface AccessibleMember {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  walletCount: number;
  totalActiveBalance: number;
  periodIncome: number;
  periodExpense: number;
  periodLabel: string;
}

interface TransferTargetMember {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  wallets: {
    id: string;
    name: string;
    institution: string | null;
    type: string;
    isFamilyShared: boolean;
  }[];
}

interface MemberOverview {
  member: {
    id: string;
    username: string;
    displayName: string;
    role: 'admin' | 'member';
    periodStartDay: number;
  };
  period: {
    monthKey: string;
    startDate: string;
    endDate: string;
    periodStartDay: number;
  };
  summary: {
    totalActiveBalance: number;
    totalLiquidBalance: number;
    periodIncome: number;
    periodExpense: number;
    netCashflow: number;
  };
  wallets: {
    id: string;
    name: string;
    institution: string | null;
    type: WalletType;
    balance: number;
    isLiquid: boolean;
    isFamilyShared: boolean;
  }[];
  transactions: {
    id: string;
    kind: 'income' | 'expense' | 'transfer';
    amount: number;
    occurredOn: string;
    note: string;
    isAdjustment: boolean;
    receiptId?: string | null;
    receiptMimeType?: string | null;
    wallet: { id: string; name: string; type: string; isFamilyShared: boolean };
    category: { id: string; name: string; kind: string; isSystem: boolean };
  }[];
}

interface FamilyReportResponse {
  month: string;
  period: {
    startDate: string;
    endDate: string;
    periodStartDay: number;
  };
  summary: {
    totalFamilyBalance: number;
    totalFamilyLiquidBalance: number;
    totalIncome: number;
    totalExpense: number;
    netCashflow: number;
  };
  moneyLocations: {
    walletId: string;
    walletName: string;
    institution: string | null;
    type: WalletType;
    isLiquid: boolean;
    isFamilyShared: boolean;
    balance: number;
    ownerId: string;
    ownerName: string;
    ownerRole: 'admin' | 'member';
  }[];
  expenseByCategory: {
    categoryName: string;
    amount: number;
    count: number;
    percentage: number;
    byMembers: { userId: string; displayName: string; amount: number }[];
  }[];
  memberBreakdown: {
    userId: string;
    username: string;
    displayName: string;
    role: 'admin' | 'member';
    totalBalance: number;
    periodIncome: number;
    periodExpense: number;
    transactionCount: number;
  }[];
  familyTransfers: {
    pairId: string;
    occurredOn: string;
    amount: number;
    fromOwnerName: string;
    fromWalletName: string;
    fromInstitution: string | null;
    toOwnerName: string;
    toWalletName: string;
    toInstitution: string | null;
    note: string;
    receiptId?: string | null;
    receiptMimeType?: string | null;
  }[];
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function FamilyMonitorPage() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'report' | 'members'>('report');
  const [month, setMonth] = useState(() => getTodayWib().slice(0, 7));
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [walletFilter, setWalletFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  // Send funds sheet state
  const [sendOpen, setSendOpen] = useState(false);
  const [fromWalletId, setFromWalletId] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendFee, setSendFee] = useState('0');
  const [sendDate, setSendDate] = useState(getTodayWib());
  const [sendNote, setSendNote] = useState('');
  const [sendProofFile, setSendProofFile] = useState<File | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['family-accessible-members'],
    queryFn: () => apiRequest<{ members: AccessibleMember[] }>('/family/accessible-members'),
  });

  const reportQuery = useQuery({
    queryKey: ['family-report', month],
    enabled: activeTab === 'report' && !selectedMemberId,
    retry: false,
    queryFn: () => apiRequest<FamilyReportResponse>(`/family/report?month=${month}`),
  });

  const ownWalletsQuery = useQuery({
    queryKey: ['wallets', false],
    enabled: sendOpen,
    queryFn: () => apiRequest<{ wallets: WalletItem[] }>('/wallets?includeArchived=false'),
  });

  const transferTargetsQuery = useQuery({
    queryKey: ['family-transfer-targets'],
    queryFn: () => apiRequest<{ members: TransferTargetMember[] }>('/family/transfer-targets'),
  });

  const overviewQuery = useQuery({
    queryKey: ['family-member-overview', selectedMemberId, walletFilter, search],
    enabled: Boolean(selectedMemberId),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (walletFilter) qs.set('walletId', walletFilter);
      if (search.trim()) qs.set('search', search.trim());
      return apiRequest<MemberOverview>(
        `/family/members/${selectedMemberId}/overview${qs.toString() ? `?${qs.toString()}` : ''}`
      );
    },
  });

  const ownWallets = useMemo(
    () => (ownWalletsQuery.data?.wallets ?? []).filter((w) => w.isOwner !== false),
    [ownWalletsQuery.data?.wallets]
  );
  const transferTargets = transferTargetsQuery.data?.members ?? [];
  const selectedTarget = transferTargets.find((m) => m.id === recipientId) ?? transferTargets[0];

  const openSendSheet = () => {
    setSendError(null);
    setSendAmount('');
    setSendFee('0');
    setSendDate(getTodayWib());
    setSendNote('');
    setSendProofFile(null);
    if (ownWallets.length > 0 && !fromWalletId) setFromWalletId(ownWallets[0].id);
    if (transferTargets.length > 0) {
      const first = transferTargets[0];
      setRecipientId(first.id);
      setToWalletId(first.wallets[0]?.id ?? '');
    }
    setSendOpen(true);
  };

  const sendFundsMutation = useMutation({
    mutationFn: async () => {
      const srcWallet = fromWalletId || ownWallets[0]?.id;
      const dstWallet = toWalletId || selectedTarget?.wallets[0]?.id;
      const amt = Math.trunc(Number(sendAmount.replace(/[^\d]/g, '') || '0'));
      const fee = Math.max(0, Math.trunc(Number(sendFee.replace(/[^\d]/g, '') || '0')));

      if (!srcWallet) throw new Error('Pilih rekening / dompet sumber Anda.');
      if (!dstWallet) throw new Error('Pilih rekening / dompet tujuan anggota.');
      if (amt <= 0) throw new Error('Nominal kirim harus lebih dari Rp 0.');

      let uploadedReceiptId: string | undefined;
      if (sendProofFile) {
        const uploaded = await uploadReceiptAttachment(sendProofFile);
        uploadedReceiptId = uploaded.id;
      }

      return apiRequest<{ recipientName: string; recipientWalletName: string }>(
        '/transactions/family-transfer',
        {
          method: 'POST',
          body: JSON.stringify({
            fromWalletId: srcWallet,
            toWalletId: dstWallet,
            amount: amt,
            adminFee: fee,
            occurredOn: sendDate,
            note: sendNote.trim(),
            ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
          }),
        }
      );
    },
    onSuccess: async (res) => {
      setSendOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['wallets'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['family-report'] }),
        queryClient.invalidateQueries({ queryKey: ['family-accessible-members'] }),
        queryClient.invalidateQueries({ queryKey: ['family-member-overview'] }),
      ]);
      showToast({
        message: `Dana berhasil dikirim ke ${res.recipientName} (${res.recipientWalletName}). Saldo & laporan otomatis sinkron.`,
      });
    },
    onError: (err) => {
      setSendError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal mengirim dana.'
      );
    },
  });

  const shareToggleMutation = useMutation({
    mutationFn: (nextVal: boolean) =>
      apiRequest('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ shareOverviewWithMembers: nextVal }),
      }),
    onSuccess: async (_res, nextVal) => {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      showToast({
        message: nextVal
          ? 'Anggota keluarga kini bisa melihat laporan gabungan, dompet, dan riwayat transaksi Admin.'
          : 'Keuangan pribadi Admin kembali disembunyikan dari anggota keluarga.',
      });
    },
    onError: (err) => {
      showToast({
        message: err instanceof ApiError ? err.message : 'Gagal mengubah pengaturan privasi.',
        tone: 'error',
      });
    },
  });

  const members = membersQuery.data?.members ?? [];
  const overview = overviewQuery.data;
  const report = reportQuery.data;
  const reportForbidden =
    reportQuery.isError &&
    reportQuery.error instanceof ApiError &&
    reportQuery.error.status === 403;

  // Detail Member Monitor View
  if (selectedMemberId) {
    const periodText = overview
      ? formatPeriodLabel(
          overview.period.monthKey,
          overview.period.startDate,
          overview.period.endDate,
          overview.period.periodStartDay
        )
      : '';

    return (
      <div className="space-y-5 pb-6">
        <div className="pt-1">
          <button
            type="button"
            onClick={() => {
              setSelectedMemberId(null);
              setWalletFilter('');
              setSearch('');
            }}
            className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold"
            style={{ color: 'var(--accent)' }}
          >
            <ArrowNarrowLeftIcon size={16} />
            <span>Kembali ke Pantau Keluarga</span>
          </button>

          {overview && (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="large-title">{overview.member.displayName}</h1>
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {overview.member.role === 'admin' ? 'Admin Keluarga' : 'Anggota'} · Hanya Lihat
                </span>
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                @{overview.member.username} · Periode {periodText}
              </p>
            </div>
          )}
        </div>

        {overviewQuery.isLoading ? (
          <LoadingState label="Memuat data keuangan anggota..." />
        ) : overviewQuery.isError ? (
          <ErrorState
            message={
              overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : 'Tidak dapat memuat keuangan anggota.'
            }
            onRetry={() => void overviewQuery.refetch()}
          />
        ) : overview ? (
          <>
            <section className="obsidian-hero p-5 sm:p-6">
              <p className="text-xs text-white/65">Total Saldo Aktif</p>
              <p className="tabular-nums mt-1 text-3xl font-extrabold text-white">
                {formatRupiah(overview.summary.totalActiveBalance)}
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="glass-subtile px-3 py-2.5">
                  <p className="text-[10px] text-white/60">Masuk</p>
                  <p className="tabular-nums mt-0.5 text-xs font-bold text-[#34D369] sm:text-sm">
                    {formatRupiah(overview.summary.periodIncome)}
                  </p>
                </div>
                <div className="glass-subtile px-3 py-2.5">
                  <p className="text-[10px] text-white/60">Keluar</p>
                  <p className="tabular-nums mt-0.5 text-xs font-bold text-[#FF6961] sm:text-sm">
                    {formatRupiah(overview.summary.periodExpense)}
                  </p>
                </div>
                <div className="glass-subtile px-3 py-2.5">
                  <p className="text-[10px] text-white/60">Likuid</p>
                  <p className="tabular-nums mt-0.5 text-xs font-bold text-white sm:text-sm">
                    {formatRupiah(overview.summary.totalLiquidBalance)}
                  </p>
                </div>
              </div>
            </section>

            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="headline-text">Rekening & Dompet ({overview.wallets.length})</h2>
                {walletFilter && (
                  <button
                    type="button"
                    onClick={() => setWalletFilter('')}
                    className="text-xs font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    Tampilkan semua
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {overview.wallets.map((w) => {
                  const selected = walletFilter === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setWalletFilter(selected ? '' : w.id)}
                      className="surface-card flex items-center justify-between gap-3 p-3.5 text-left transition-colors"
                      style={{
                        borderColor: selected ? 'var(--accent)' : undefined,
                        boxShadow: selected ? '0 0 0 2px var(--accent-soft)' : undefined,
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                          style={{ backgroundColor: 'var(--bg-secondary)' }}
                        >
                          {w.type === 'bank' ? <CreditCardIcon size={17} /> : <WalletIcon size={17} />}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-bold">{w.name}</p>
                            {w.institution && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--bg-secondary)' }}
                              >
                                {w.institution}
                              </span>
                            )}
                            {w.isFamilyShared && (
                              <span
                                className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                              >
                                Dana Keluarga
                              </span>
                            )}
                          </div>
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {WALLET_TYPE_LABELS[w.type]}
                          </p>
                        </div>
                      </div>
                      <span className="tabular-nums shrink-0 text-sm font-bold">
                        {formatRupiah(w.balance)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="headline-text">Riwayat Transaksi Terbaru</h2>
                <div className="relative w-full sm:w-64">
                  <span
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <MagnifierIcon size={16} />
                  </span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari catatan atau kategori..."
                    className="input-field pl-10 text-sm"
                  />
                </div>
              </div>

              {overview.transactions.length === 0 ? (
                <EmptyState
                  title="Belum ada transaksi"
                  description="Tidak ada transaksi tercatat untuk filter yang dipilih."
                />
              ) : (
                <div className="surface-card overflow-hidden">
                  <ul>
                    {overview.transactions.map((t, idx) => (
                      <li
                        key={t.id}
                        className={`flex items-center justify-between gap-3 px-4 py-3 ${
                          idx < overview.transactions.length - 1 ? 'hairline-b' : ''
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                            style={{
                              backgroundColor: t.isAdjustment
                                ? 'var(--bg-secondary)'
                                : t.kind === 'income'
                                  ? 'var(--income-soft)'
                                  : 'var(--bg-secondary)',
                              color: t.isAdjustment
                                ? 'var(--text-secondary)'
                                : t.kind === 'income'
                                  ? 'var(--income)'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {t.isAdjustment ? (
                              <SlidersHorizontalIcon size={17} />
                            ) : t.kind === 'income' ? (
                              <ArrowNarrowDownIcon size={17} />
                            ) : (
                              <ArrowNarrowUpIcon size={17} />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-semibold">{t.category.name}</p>
                              {t.receiptId && (
                                <a
                                  href={`/api/v1/receipts/${t.receiptId}/image`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                                >
                                  {t.receiptMimeType === 'application/pdf' ? (
                                    <FileDescriptionIcon size={11} />
                                  ) : (
                                    <CameraIcon size={11} />
                                  )}
                                  <span>Bukti</span>
                                </a>
                              )}
                            </div>
                            <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {formatShortDate(t.occurredOn)} · {t.wallet.name}
                              {t.note ? ` · ${t.note}` : ''}
                            </p>
                          </div>
                        </div>
                        <span
                          className="tabular-nums shrink-0 text-sm font-bold"
                          style={{
                            color: t.isAdjustment
                              ? 'var(--text-secondary)'
                              : t.kind === 'income'
                                ? 'var(--income)'
                                : 'var(--text-primary)',
                          }}
                        >
                          {t.kind === 'income' ? '+' : '-'}
                          {formatRupiah(t.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <PageHeader
        title="Pantau Keluarga"
        subtitle="Posisi uang di semua bank/dompet, kirim dana antar anggota, dan laporan keluarga tersinkron."
        backTo="/lainnya"
        action={
          transferTargets.length > 0 ? (
            <button
              type="button"
              onClick={openSendSheet}
              className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
            >
              <PlusIcon size={17} />
              <span>Kirim Dana</span>
            </button>
          ) : undefined
        }
      />

      <SegmentedControl
        layoutId="family-monitor-tab"
        ariaLabel="Tampilan keuangan keluarga"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'report', label: 'Laporan Keluarga' },
          { value: 'members', label: 'Per Anggota' },
        ]}
      />

      {activeTab === 'report' ? (
        <div className="space-y-5">
          {/* Month Navigator */}
          <div className="surface-card flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              aria-label="Bulan sebelumnya"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ArrowNarrowLeftIcon size={18} />
            </button>
            <p className="text-center text-sm font-semibold">
              {report
                ? formatPeriodLabel(
                    month,
                    report.period.startDate,
                    report.period.endDate,
                    report.period.periodStartDay
                  )
                : month}
            </p>
            <button
              type="button"
              aria-label="Bulan berikutnya"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ArrowNarrowRightIcon size={18} />
            </button>
          </div>

          {reportQuery.isLoading ? (
            <LoadingState label="Menghitung laporan gabungan keluarga..." />
          ) : reportForbidden ? (
            <EmptyState
              icon={<ShieldCheckIcon size={22} />}
              title="Laporan gabungan belum dibagikan"
              description="Admin belum mengaktifkan visibilitas keuangan keluarga. Anda tetap bisa mencatat transaksi pada dompet bertanda Dana Keluarga."
            />
          ) : reportQuery.isError ? (
            <ErrorState
              message={
                reportQuery.error instanceof Error
                  ? reportQuery.error.message
                  : 'Gagal memuat laporan keluarga.'
              }
              onRetry={() => void reportQuery.refetch()}
            />
          ) : report ? (
            <>
              {/* Synchronized Total Household Cash Hero */}
              <section className="obsidian-hero p-5 sm:p-6">
                <p className="text-xs font-medium text-white/65">
                  Total Uang Keluarga Saat Ini (Semua Rekening & Dompet)
                </p>
                <p className="tabular-nums mt-1.5 text-3xl font-extrabold text-white sm:text-4xl">
                  {formatRupiah(report.summary.totalFamilyBalance)}
                </p>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <div className="glass-subtile px-2.5 py-2.5 sm:px-3.5">
                    <p className="text-[10px] text-white/60 sm:text-xs">Pemasukan</p>
                    <p className="tabular-nums mt-0.5 truncate text-xs font-bold text-[#34D369] sm:text-sm">
                      {formatRupiah(report.summary.totalIncome)}
                    </p>
                  </div>
                  <div className="glass-subtile px-2.5 py-2.5 sm:px-3.5">
                    <p className="text-[10px] text-white/60 sm:text-xs">Pengeluaran</p>
                    <p className="tabular-nums mt-0.5 truncate text-xs font-bold text-[#FF6961] sm:text-sm">
                      {formatRupiah(report.summary.totalExpense)}
                    </p>
                  </div>
                  <div className="glass-subtile px-2.5 py-2.5 sm:px-3.5">
                    <p className="text-[10px] text-white/60 sm:text-xs">Selisih Bersih</p>
                    <p className="tabular-nums mt-0.5 truncate text-xs font-bold text-white sm:text-sm">
                      {report.summary.netCashflow >= 0 ? '+' : ''}
                      {formatRupiah(report.summary.netCashflow)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-white/55">
                  Transfer pindah rekening antar anggota tidak dihitung ganda sebagai pengeluaran.
                </p>
              </section>

              {/* Where Is All Family Money Sitting Right Now? */}
              <section className="surface-card p-5">
                <h2 className="headline-text">Posisi Uang Keluarga Saat Ini</h2>
                <p className="mt-0.5 mb-3.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Rincian saldo di setiap rekening bank, dompet digital, dan tunai milik seluruh anggota.
                </p>
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {report.moneyLocations.map((loc) => (
                    <li
                      key={loc.walletId}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                          style={{ backgroundColor: 'var(--bg-secondary)' }}
                        >
                          {loc.type === 'bank' ? <CreditCardIcon size={17} /> : <WalletIcon size={17} />}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-bold">{loc.walletName}</p>
                            {loc.institution && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--bg-secondary)' }}
                              >
                                {loc.institution}
                              </span>
                            )}
                            {loc.isFamilyShared && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                              >
                                Dana Keluarga
                              </span>
                            )}
                          </div>
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            Dipegang oleh <strong className="font-semibold">{loc.ownerName}</strong> ·{' '}
                            {WALLET_TYPE_LABELS[loc.type]}
                          </p>
                        </div>
                      </div>
                      <span className="tabular-nums shrink-0 text-sm font-extrabold">
                        {formatRupiah(loc.balance)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* What Was Family Money Spent On (Category + Member Attribution) */}
              <section className="surface-card p-5">
                <h2 className="headline-text">Pengeluaran Keluarga per Kategori</h2>
                <p className="mt-0.5 mb-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Gabungan pemakaian riil seluruh anggota pada periode ini.
                </p>
                {report.expenseByCategory.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Belum ada pengeluaran keluarga tercatat pada periode ini.
                  </p>
                ) : (
                  <ul className="space-y-3.5">
                    {report.expenseByCategory.map((cat) => (
                      <li key={cat.categoryName} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="truncate font-semibold">{cat.categoryName}</span>
                          <div className="tabular-nums shrink-0">
                            <span className="font-bold">{formatRupiah(cat.amount)}</span>
                            <span className="ml-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                              ({cat.percentage}%)
                            </span>
                          </div>
                        </div>
                        <div
                          className="h-2 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--bg-secondary)' }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, cat.percentage)}%`,
                              backgroundColor: 'var(--accent)',
                            }}
                          />
                        </div>
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {cat.byMembers
                            .map((bm) => `${bm.displayName}: ${formatRupiah(bm.amount)}`)
                            .join(' · ')}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Inter-Member Transfer Distribution History */}
              <section className="surface-card p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="headline-text">Riwayat Kirim Dana Antar Anggota</h2>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Perpindahan saldo dari rekening Admin/anggota ke rekening anggota lain.
                    </p>
                  </div>
                </div>
                {report.familyTransfers.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Belum ada pengiriman dana antar anggota pada periode ini.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-hairline)]">
                    {report.familyTransfers.map((tr) => (
                      <li key={tr.pairId} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold">
                              {tr.fromOwnerName} ({tr.fromInstitution || tr.fromWalletName}) →{' '}
                              {tr.toOwnerName} ({tr.toInstitution || tr.toWalletName})
                            </p>
                            {tr.receiptId && (
                              <a
                                href={`/api/v1/receipts/${tr.receiptId}/image`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                              >
                                {tr.receiptMimeType === 'application/pdf' ? (
                                  <FileDescriptionIcon size={11} />
                                ) : (
                                  <CameraIcon size={11} />
                                )}
                                <span>Bukti</span>
                              </a>
                            )}
                          </div>
                          <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {formatShortDate(tr.occurredOn)} · {tr.note}
                          </p>
                        </div>
                        <span
                          className="tabular-nums shrink-0 text-sm font-extrabold"
                          style={{ color: 'var(--accent)' }}
                        >
                          {formatRupiah(tr.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Member Breakdown Quick Cards */}
              <section className="surface-card p-5">
                <h2 className="headline-text mb-3">Ringkasan per Anggota</h2>
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {report.memberBreakdown.map((mb) => {
                    const isSelf = mb.userId === user?.id;
                    return (
                      <li key={mb.userId} className="py-3 first:pt-0 last:pb-0">
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => !isSelf && setSelectedMemberId(mb.userId)}
                          className="flex w-full items-center justify-between gap-3 text-left disabled:cursor-default"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold">
                              {mb.displayName}{' '}
                              {isSelf && (
                                <span
                                  className="text-xs font-normal"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  (Anda)
                                </span>
                              )}
                            </p>
                            <p className="tabular-nums mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                              Masuk <span style={{ color: 'var(--income)' }}>+{formatRupiah(mb.periodIncome)}</span> ·
                              Keluar <span style={{ color: 'var(--expense)' }}>-{formatRupiah(mb.periodExpense)}</span>
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums text-sm font-extrabold">
                              {formatRupiah(mb.totalBalance)}
                            </span>
                            {!isSelf && <RightChevronIcon size={16} color="var(--text-secondary)" />}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          ) : null}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Admin Visibility Control Card */}
          {user?.role === 'admin' && (
            <section className="surface-card p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <ShieldCheckIcon size={20} />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold">
                      Tampilkan keuangan Admin ke anggota keluarga
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {user.shareOverviewWithMembers
                        ? 'Aktif: Anggota keluarga bisa melihat laporan gabungan, semua dompet, dan riwayat transaksi Anda (hanya lihat).'
                        : 'Nonaktif: Keuangan pribadi Anda rahasia. Anggota hanya bisa melihat dompet bertanda Dana Keluarga.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(user.shareOverviewWithMembers)}
                  disabled={shareToggleMutation.isPending}
                  onClick={() => shareToggleMutation.mutate(!user.shareOverviewWithMembers)}
                  className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors"
                  style={{
                    backgroundColor: user.shareOverviewWithMembers
                      ? 'var(--accent)'
                      : 'var(--bg-secondary)',
                    border: '1px solid var(--border-strong)',
                  }}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      user.shareOverviewWithMembers ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </section>
          )}

          {membersQuery.isLoading ? (
            <LoadingState label="Memuat daftar anggota keluarga..." />
          ) : membersQuery.isError ? (
            <ErrorState
              message={
                membersQuery.error instanceof Error
                  ? membersQuery.error.message
                  : 'Gagal memuat daftar keluarga.'
              }
              onRetry={() => void membersQuery.refetch()}
            />
          ) : members.length === 0 ? (
            <EmptyState
              icon={<UsersGroupIcon size={22} />}
              title={
                user?.role === 'admin'
                  ? 'Belum ada akun anggota keluarga'
                  : 'Riwayat Admin sedang disembunyikan'
              }
              description={
                user?.role === 'admin'
                  ? 'Tambahkan akun anggota terlebih dahulu di menu Anggota Keluarga agar transaksinya bisa dipantau di sini.'
                  : 'Admin belum mengaktifkan tampilan riwayat keanggotaan. Anda tetap bisa menggunakan dompet bertanda Dana Keluarga.'
              }
            />
          ) : (
            <div className="space-y-3">
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMemberId(m.id)}
                  className="surface-card flex w-full items-center justify-between gap-3 p-4 text-left transition-transform active:scale-[0.98]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-base font-bold">{m.displayName}</p>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                      >
                        @{m.username}
                      </span>
                    </div>
                    <p className="tabular-nums mt-1 text-lg font-extrabold">
                      {formatRupiah(m.totalActiveBalance)}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                      <span className="tabular-nums" style={{ color: 'var(--income)' }}>
                        +{formatRupiah(m.periodIncome)}
                      </span>
                      <span className="tabular-nums" style={{ color: 'var(--expense)' }}>
                        -{formatRupiah(m.periodExpense)}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{m.walletCount} dompet</span>
                    </div>
                  </div>
                  <RightChevronIcon size={18} color="var(--text-secondary)" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Send Funds to Family Member Sheet */}
      <BottomSheet
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        title="Kirim Dana ke Anggota"
        footer={
          <button
            type="button"
            disabled={sendFundsMutation.isPending}
            onClick={() => sendFundsMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {sendFundsMutation.isPending ? 'Mengirim...' : 'Kirim & Sinkronkan Saldo'}
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="send-src" className="mb-1.5 block text-sm font-medium">
              Dari Rekening / Dompet Anda
            </label>
            <SelectField
              id="send-src"
              label="Rekening Sumber"
              value={fromWalletId || ownWallets[0]?.id || ''}
              onChange={setFromWalletId}
              placeholder="Pilih rekening sumber"
              options={ownWallets.map((w) => ({
                value: w.id,
                label: w.institution ? `${w.name} (${w.institution})` : w.name,
                meta: formatRupiah(w.balance),
              }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="send-member" className="mb-1.5 block text-sm font-medium">
                Anggota Penerima
              </label>
              <SelectField
                id="send-member"
                label="Anggota Penerima"
                value={selectedTarget?.id ?? ''}
                onChange={(mId) => {
                  setRecipientId(mId);
                  const found = transferTargets.find((x) => x.id === mId);
                  setToWalletId(found?.wallets[0]?.id ?? '');
                }}
                options={transferTargets.map((m) => ({
                  value: m.id,
                  label: m.displayName,
                  meta: `@${m.username}`,
                }))}
              />
            </div>

            <div>
              <label htmlFor="send-dst" className="mb-1.5 block text-sm font-medium">
                Ke Rekening / Dompet Tujuan
              </label>
              <SelectField
                id="send-dst"
                label="Rekening Tujuan"
                value={toWalletId || selectedTarget?.wallets[0]?.id || ''}
                onChange={setToWalletId}
                placeholder="Pilih rekening tujuan"
                options={(selectedTarget?.wallets ?? []).map((w) => ({
                  value: w.id,
                  label: w.name,
                  meta: w.institution ?? undefined,
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="send-amt" className="mb-1.5 block text-sm font-medium">
                Nominal Kirim (Rupiah)
              </label>
              <RupiahInput
                id="send-amt"
                value={sendAmount}
                onChange={setSendAmount}
                placeholder="Contoh: 3.000.000"
              />
            </div>
            <div>
              <label htmlFor="send-fee" className="mb-1.5 block text-sm font-medium">
                Biaya Admin Bank (opsional)
              </label>
              <RupiahInput id="send-fee" value={sendFee} onChange={setSendFee} placeholder="0" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="send-date" className="mb-1.5 block text-sm font-medium">
                Tanggal
              </label>
              <DatePicker id="send-date" value={sendDate} onChange={setSendDate} />
            </div>
            <div>
              <label htmlFor="send-note" className="mb-1.5 block text-sm font-medium">
                Peruntukan / Catatan
              </label>
              <input
                id="send-note"
                type="text"
                value={sendNote}
                onChange={(e) => setSendNote(e.target.value)}
                placeholder="Mis. Uang belanja bulanan"
                maxLength={200}
                className="input-field"
              />
            </div>
          </div>

          <ReceiptAttachmentField
            file={sendProofFile}
            onFileChange={setSendProofFile}
            disabled={sendFundsMutation.isPending}
            label="Bukti Transfer / Struk / Invoice (opsional)"
          />

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Saldo rekening Anda otomatis berkurang dan saldo rekening penerima otomatis bertambah.
            Di Laporan Keluarga, perpindahan ini dicatat sebagai distribusi dana (tidak dihitung
            ganda sebagai pengeluaran sampai benar-benar dibelanjakan).
          </p>

          {sendError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {sendError}
            </p>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
