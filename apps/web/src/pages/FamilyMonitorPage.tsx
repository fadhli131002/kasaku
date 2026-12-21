import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { ApiError, apiRequest, WalletType } from '../lib/api';
import { formatPeriodLabel, formatRupiah, formatShortDate, WALLET_TYPE_LABELS } from '../lib/format';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import {
  ArrowNarrowDownIcon,
  ArrowNarrowLeftIcon,
  ArrowNarrowUpIcon,
  CreditCardIcon,
  MagnifierIcon,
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
    wallet: { id: string; name: string; type: string; isFamilyShared: boolean };
    category: { id: string; name: string; kind: string; isSystem: boolean };
  }[];
}

export function FamilyMonitorPage() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [walletFilter, setWalletFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const membersQuery = useQuery({
    queryKey: ['family-accessible-members'],
    queryFn: () => apiRequest<{ members: AccessibleMember[] }>('/family/accessible-members'),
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
          ? 'Anggota keluarga kini bisa melihat saldo, dompet, dan riwayat transaksi Admin.'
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
            <span>Kembali ke Daftar Keluarga</span>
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
            {/* Summary Hero */}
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

            {/* Wallets strip (clickable to filter transactions) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="headline-text">Dompet ({overview.wallets.length})</h2>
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
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-bold">{w.name}</p>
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

            {/* Transaction History */}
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
                            <p className="truncate text-sm font-semibold">{t.category.name}</p>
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
        subtitle={
          user?.role === 'admin'
            ? 'Pantau saldo & transaksi anggota keluarga serta atur visibilitas akun Admin.'
            : 'Lihat ringkasan keuangan Admin yang dibagikan kepada keluarga.'
        }
        backTo="/lainnya"
      />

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
                    ? 'Aktif: Anggota keluarga bisa melihat semua dompet, saldo, dan riwayat transaksi Anda (hanya lihat).'
                    : 'Nonaktif: Keuangan pribadi Anda rahasia. Anggota hanya bisa melihat dompet yang ditandai sebagai Dana Keluarga.'}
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
              : 'Admin belum mengaktifkan tampilan riwayat keanggotaan. Anda tetap bisa menggunakan dompet bertanda Dana Keluarga di menu Dompet dan Transaksi.'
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
  );
}
