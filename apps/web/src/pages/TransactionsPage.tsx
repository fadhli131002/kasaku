import React, { useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { apiRequest, CategoryItem, TransactionItem, WalletItem } from '../lib/api';
import { formatDateGroupLabel, formatRupiah, formatShortDate } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { useOffline } from '../contexts/OfflineContext';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { DatePicker } from '../components/DatePicker';
import { SegmentedControl } from '../components/MotionPrimitives';
import { SelectField } from '../components/SelectField';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { QuickAddSheet } from '../components/QuickAddSheet';
import { ReceiptViewer, uploadReceiptAttachment } from '../components/ReceiptAttachment';
import {
  ArrowNarrowDownIcon,
  ArrowNarrowUpIcon,
  CameraIcon,
  ClockIcon,
  EyeIcon,
  FileDescriptionIcon,
  FilterIcon,
  LockIcon,
  MagnifierIcon,
  PenIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  TrashIcon,
  XIcon,
} from '../components/icons';

interface ShellContext {
  openQuickAdd: (kind?: 'expense' | 'income') => void;
}

export function TransactionsPage() {
  const { openQuickAdd } = useOutletContext<ShellContext>();
  const { user } = useAuth();
  const { pendingTransactions } = useOffline();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [scope, setScope] = useState<'all' | 'mine' | 'family'>('all');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [kindFilter, setKindFilter] = useState<'' | 'expense' | 'income'>('');
  const [walletFilter, setWalletFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [selectedTrx, setSelectedTrx] = useState<TransactionItem | null>(null);
  const [editingTrx, setEditingTrx] = useState<TransactionItem | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets', true],
    queryFn: () => apiRequest<{ wallets: WalletItem[] }>('/wallets?includeArchived=true'),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'all'],
    queryFn: () => apiRequest<{ categories: CategoryItem[] }>('/categories?includeArchived=true'),
  });

  const activeFilterCount = [kindFilter, walletFilter, categoryFilter, fromDate, toDate].filter(
    Boolean
  ).length;

  const transactionsQuery = useInfiniteQuery({
    queryKey: [
      'transactions',
      { scope, search: search.trim(), kindFilter, walletFilter, categoryFilter, fromDate, toDate },
    ],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set('limit', '30');
      params.set('scope', scope);
      if (search.trim()) params.set('search', search.trim());
      if (kindFilter) params.set('kind', kindFilter);
      if (walletFilter) params.set('walletId', walletFilter);
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (pageParam) params.set('cursor', pageParam);
      return apiRequest<{ transactions: TransactionItem[]; nextCursor: string | null }>(
        `/transactions?${params.toString()}`
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });

  const invalidateFinance = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['wallets'] }),
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
      queryClient.invalidateQueries({ queryKey: ['budgets'] }),
      queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
    ]);
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/transactions/${id}`, { method: 'DELETE' }),
    onSuccess: async (_data, deletedId) => {
      const deletedItem = selectedTrx;
      setSelectedTrx(null);
      await invalidateFinance();
      showToast({
        message: deletedItem
          ? `Transaksi ${formatRupiah(deletedItem.amount)} dihapus.`
          : 'Transaksi dihapus.',
        actionLabel: 'Urungkan',
        durationMs: 10000,
        onAction: async () => {
          await apiRequest(`/transactions/${deletedId}/restore`, { method: 'POST' });
          await invalidateFinance();
          showToast({ message: 'Transaksi dikembalikan.' });
        },
      });
    },
    onError: (err) => {
      showToast({
        message: err instanceof Error ? err.message : 'Gagal menghapus transaksi.',
        tone: 'error',
      });
    },
  });

  // FR-RCP-07: Delete receipt/invoice file without deleting transaction
  const deleteReceiptPhotoMutation = useMutation({
    mutationFn: (receiptId: string) =>
      apiRequest(`/receipts/${receiptId}/image`, { method: 'DELETE' }),
    onSuccess: async () => {
      setSelectedTrx((prev) =>
        prev ? { ...prev, receiptId: null, receiptMimeType: null } : null
      );
      await invalidateFinance();
      showToast({ message: 'Bukti transaksi dihapus. Transaksi tetap tersimpan.' });
    },
    onError: (err) => {
      showToast({
        message: err instanceof Error ? err.message : 'Gagal menghapus bukti transaksi.',
        tone: 'error',
      });
    },
  });

  // Attach or replace optional proof/invoice directly from Transaction Detail (works on all txns)
  const attachReceiptMutation = useMutation({
    mutationFn: async ({ trxId, file }: { trxId: string; file: File }) => {
      const uploaded = await uploadReceiptAttachment(file);
      const res = await apiRequest<{ transaction: TransactionItem }>(
        `/transactions/${trxId}/receipt`,
        {
          method: 'PATCH',
          body: JSON.stringify({ receiptId: uploaded.id }),
        }
      );
      return res.transaction;
    },
    onSuccess: async (updated) => {
      setSelectedTrx(updated);
      await invalidateFinance();
      showToast({ message: 'Bukti pembayaran / invoice berhasil dilampirkan.' });
    },
    onError: (err) => {
      showToast({
        message: err instanceof Error ? err.message : 'Gagal melampirkan bukti transaksi.',
        tone: 'error',
      });
    },
  });

  // Admin 1-tap per-transaction visibility toggle
  const visibilityMutation = useMutation({
    mutationFn: ({ trxId, visibleToFamily }: { trxId: string; visibleToFamily: boolean }) =>
      apiRequest<{ transaction: TransactionItem }>(`/transactions/${trxId}/visibility`, {
        method: 'PATCH',
        body: JSON.stringify({ visibleToFamily }),
      }),
    onSuccess: async (res) => {
      setSelectedTrx(res.transaction);
      await invalidateFinance();
      showToast({
        message: res.transaction.visibleToFamily
          ? 'Transaksi ini sekarang terlihat oleh anggota keluarga.'
          : 'Transaksi ini disembunyikan dari anggota keluarga.',
      });
    },
    onError: (err) => {
      showToast({
        message: err instanceof Error ? err.message : 'Gagal mengubah visibilitas transaksi.',
        tone: 'error',
      });
    },
  });

  const allTransactions = useMemo(
    () => transactionsQuery.data?.pages.flatMap((p) => p.transactions) ?? [],
    [transactionsQuery.data]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, { items: TransactionItem[]; net: number; hasOthers: boolean }>();
    for (const t of allTransactions) {
      const existing = map.get(t.occurredOn) ?? { items: [], net: 0, hasOthers: false };
      existing.items.push(t);
      const isSelf = t.recordedBy?.isSelf !== false;
      if (!isSelf) existing.hasOthers = true;
      const countInNet = !t.isAdjustment && (scope === 'family' ? true : isSelf);
      if (countInNet) {
        existing.net += t.kind === 'income' ? t.amount : -t.amount;
      }
      map.set(t.occurredOn, existing);
    }
    return Array.from(map.entries());
  }, [allTransactions, scope]);

  const resetFilters = () => {
    setKindFilter('');
    setWalletFilter('');
    setCategoryFilter('');
    setFromDate('');
    setToDate('');
    setSearch('');
  };

  return (
    <div className="pb-6">
      <PageHeader
        title="Transaksi"
        action={
          <button
            type="button"
            onClick={() => openQuickAdd('expense')}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <PlusIcon size={16} />
            <span>Tambah</span>
          </button>
        }
      />

      {/* Scope Filter: Admin sees all members; Member sees own + shared Admin */}
      <SegmentedControl
        layoutId="transactions-scope-pill"
        ariaLabel="Cakupan transaksi"
        variant="obsidian"
        value={scope}
        onChange={setScope}
        className="mb-4"
        options={
          user?.role === 'admin'
            ? [
                { value: 'all', label: 'Semua' },
                { value: 'mine', label: 'Saya' },
                { value: 'family', label: 'Anggota' },
              ]
            : [
                { value: 'all', label: 'Semua' },
                { value: 'mine', label: 'Saya' },
                { value: 'family', label: 'Dari Admin' },
              ]
        }
      />

      {/* Search & Filter Controls */}
      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1">
          <span
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2"
            style={{ color: 'var(--text-secondary)' }}
          >
            <MagnifierIcon size={17} />
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari catatan, kategori, atau dompet"
            aria-label="Cari transaksi"
            className="input-field pl-10"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className="btn-secondary inline-flex shrink-0 items-center gap-2 px-3.5 text-sm"
          style={
            activeFilterCount > 0
              ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
              : undefined
          }
        >
          <FilterIcon size={16} />
          <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
        </button>
      </div>

      {showFilters && (
        <div className="surface-card mb-5 space-y-3 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="flt-kind" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Jenis
              </label>
              <SelectField
                id="flt-kind"
                label="Jenis Transaksi"
                value={kindFilter}
                onChange={(val) => setKindFilter(val as '' | 'expense' | 'income')}
                options={[
                  { value: '', label: 'Semua jenis' },
                  { value: 'expense', label: 'Pengeluaran' },
                  { value: 'income', label: 'Pemasukan' },
                ]}
              />
            </div>
            <div>
              <label htmlFor="flt-wallet" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Dompet
              </label>
              <SelectField
                id="flt-wallet"
                label="Dompet"
                value={walletFilter}
                onChange={setWalletFilter}
                options={[
                  { value: '', label: 'Semua dompet' },
                  ...(walletsQuery.data?.wallets ?? []).map((w) => ({
                    value: w.id,
                    label: `${w.name}${w.isArchived ? ' (Arsip)' : ''}`,
                  })),
                ]}
              />
            </div>
            <div>
              <label htmlFor="flt-cat" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Kategori
              </label>
              <SelectField
                id="flt-cat"
                label="Kategori"
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[
                  { value: '', label: 'Semua kategori' },
                  ...(categoriesQuery.data?.categories ?? []).map((c) => ({
                    value: c.id,
                    label: c.name,
                    meta: c.kind === 'income' ? 'Pemasukan' : 'Pengeluaran',
                  })),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="flt-from" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Dari tanggal
              </label>
              <DatePicker
                id="flt-from"
                value={fromDate}
                onChange={setFromDate}
                allowClear
                placeholder="Semua tanggal"
              />
            </div>
            <div>
              <label htmlFor="flt-to" className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Sampai tanggal
              </label>
              <DatePicker
                id="flt-to"
                value={toDate}
                onChange={setToDate}
                allowClear
                placeholder="Semua tanggal"
              />
            </div>
          </div>

          {activeFilterCount > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                <XIcon size={14} />
                <span>Reset semua filter</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Offline Pending Queue */}
      {pendingTransactions.length > 0 && (
        <section aria-label="Menunggu sinkronisasi" className="mb-5">
          <h2 className="mb-2 px-1 text-xs font-semibold" style={{ color: 'var(--warning)' }}>
            Menunggu Sinkronisasi ({pendingTransactions.length})
          </h2>
          <div className="surface-card overflow-hidden">
            <ul>
              {pendingTransactions.map((p, idx) => (
                <li
                  key={p.clientId}
                  className={`flex min-h-[60px] items-center justify-between gap-3 px-4 py-3 ${
                    idx < pendingTransactions.length - 1 ? 'hairline-b' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                    >
                      <ClockIcon size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold">{p.categoryName}</p>
                      <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {p.walletName} · {formatShortDate(p.occurredOn)}
                        {p.note ? ` · ${p.note}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="tabular-nums shrink-0 text-[15px] font-semibold">
                    {p.kind === 'income' ? '+' : '-'}
                    {formatRupiah(p.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {transactionsQuery.isLoading ? (
        <LoadingState label="Memuat daftar transaksi..." />
      ) : transactionsQuery.isError ? (
        <ErrorState
          message={
            transactionsQuery.error instanceof Error
              ? transactionsQuery.error.message
              : 'Daftar transaksi tidak dapat dimuat.'
          }
          onRetry={() => void transactionsQuery.refetch()}
        />
      ) : grouped.length === 0 ? (
        activeFilterCount > 0 || search.trim() ? (
          <EmptyState
            title="Tidak ada transaksi yang cocok"
            description="Coba ubah kata kunci pencarian atau hapus sebagian filter tanggal, dompet, atau kategori."
            actionLabel="Hapus Filter"
            onAction={resetFilters}
          />
        ) : (
          <EmptyState
            title="Belum ada riwayat transaksi"
            description="Mulai catat pengeluaran atau pemasukan harian Anda. Setiap catatan langsung memperbarui saldo dompet."
            actionLabel="Tambah Transaksi"
            onAction={() => openQuickAdd('expense')}
          />
        )
      ) : (
        <div className="space-y-5">
          {grouped.map(([dateStr, group]) => (
            <section key={dateStr} aria-label={formatDateGroupLabel(dateStr)}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {formatDateGroupLabel(dateStr)}
                </h2>
                {group.net !== 0 && (
                  <span
                    className="tabular-nums text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {scope === 'all' && group.hasOthers ? 'Saya: ' : ''}
                    {group.net > 0 ? '+' : ''}
                    {formatRupiah(group.net)}
                  </span>
                )}
              </div>

              <div className="surface-card overflow-hidden">
                <ul>
                  {group.items.map((trx, idx) => {
                    const isOtherUser = trx.recordedBy?.isSelf === false;
                    return (
                    <li
                      key={trx.id}
                      className={idx < group.items.length - 1 ? 'hairline-b' : ''}
                      style={
                        isOtherUser
                          ? {
                              borderLeft: '3px solid var(--accent)',
                              backgroundColor: 'rgba(30, 155, 255, 0.045)',
                            }
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedTrx(trx)}
                        className="flex min-h-[62px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                            style={{
                              backgroundColor: trx.isAdjustment
                                ? 'var(--bg-secondary)'
                                : trx.kind === 'income'
                                  ? 'var(--income-soft)'
                                  : 'var(--bg-secondary)',
                              color: trx.isAdjustment
                                ? 'var(--text-secondary)'
                                : trx.kind === 'income'
                                  ? 'var(--income)'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {trx.isAdjustment ? (
                              <SlidersHorizontalIcon size={18} />
                            ) : trx.kind === 'income' ? (
                              <ArrowNarrowDownIcon size={18} />
                            ) : (
                              <ArrowNarrowUpIcon size={18} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-[15px] font-semibold">
                                {trx.category.name}
                              </p>
                              {isOtherUser && trx.recordedBy ? (
                                <span
                                  className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    color: 'var(--accent)',
                                  }}
                                >
                                  {trx.recordedBy.role === 'admin'
                                    ? `Admin · ${trx.recordedBy.displayName}`
                                    : `Anggota · ${trx.recordedBy.displayName}`}
                                </span>
                              ) : (
                                <span
                                  className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--bg-secondary)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  Saya
                                </span>
                              )}
                              {user?.role === 'admin' &&
                                !isOtherUser &&
                                trx.visibleToFamily && (
                                  <span
                                    title="Terlihat oleh anggota keluarga"
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                    style={{
                                      backgroundColor: 'var(--income-soft)',
                                      color: 'var(--income)',
                                    }}
                                  >
                                    <EyeIcon size={11} />
                                    <span>Keluarga</span>
                                  </span>
                                )}
                              {trx.receiptId && (
                                <span
                                  title={
                                    trx.receiptMimeType === 'application/pdf'
                                      ? 'Memiliki lampiran invoice PDF'
                                      : 'Memiliki lampiran bukti / struk'
                                  }
                                  style={{ color: 'var(--accent)' }}
                                >
                                  {trx.receiptMimeType === 'application/pdf' ? (
                                    <FileDescriptionIcon size={14} />
                                  ) : (
                                    <CameraIcon size={14} />
                                  )}
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {trx.wallet.name}
                              {trx.wallet.isFamilyShared ? ' · Dana Keluarga' : ''}
                              {isOtherUser ? ' · Terpisah dari laporan saya' : ''}
                              {trx.note ? ` · ${trx.note}` : ''}
                            </p>
                          </div>
                        </div>

                        <span
                          className="tabular-nums shrink-0 text-[15px] font-semibold"
                          style={{
                            color: trx.isAdjustment
                              ? 'var(--text-secondary)'
                              : trx.kind === 'income'
                                ? 'var(--income)'
                                : 'var(--text-primary)',
                          }}
                        >
                          {trx.kind === 'income' ? '+' : '-'}
                          {formatRupiah(trx.amount)}
                        </span>
                      </button>
                    </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          ))}

          {transactionsQuery.hasNextPage && (
            <div className="pt-2 text-center">
              <button
                type="button"
                disabled={transactionsQuery.isFetchingNextPage}
                onClick={() => void transactionsQuery.fetchNextPage()}
                className="btn-secondary px-6 text-sm"
              >
                {transactionsQuery.isFetchingNextPage ? 'Memuat...' : 'Muat Transaksi Lebih Lama'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Transaction Detail Sheet with Receipt Photo (FR-RCP-07) */}
      <BottomSheet
        open={Boolean(selectedTrx)}
        onClose={() => setSelectedTrx(null)}
        title="Detail Transaksi"
        footer={
          selectedTrx &&
          selectedTrx.recordedBy?.isSelf !== false && (
            <div className="flex items-center gap-3">
              {!selectedTrx.isAdjustment && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedTrx;
                    setSelectedTrx(null);
                    setEditingTrx(target);
                  }}
                  className="btn-secondary flex flex-1 items-center justify-center gap-2 text-sm"
                >
                  <PenIcon size={16} />
                  <span>Ubah</span>
                </button>
              )}
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(selectedTrx.id)}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
              >
                <TrashIcon size={16} />
                <span>{deleteMutation.isPending ? 'Menghapus...' : 'Hapus'}</span>
              </button>
            </div>
          )
        }
      >
        {selectedTrx && (
          <div className="space-y-4">
            <div
              className="rounded-2xl p-4 text-center"
              style={{ backgroundColor: 'var(--bg-obsidian)', color: '#F5F5F7' }}
            >
              <span className="text-xs font-medium text-white/70">
                {selectedTrx.isAdjustment
                  ? 'Penyesuaian Saldo'
                  : selectedTrx.kind === 'income'
                    ? 'Pemasukan'
                    : 'Pengeluaran'}
              </span>
              <p
                className="tabular-nums mt-1 text-3xl font-bold"
                style={{
                  color: selectedTrx.isAdjustment
                    ? '#F5F5F7'
                    : selectedTrx.kind === 'income'
                      ? '#34D369'
                      : '#FF6961',
                }}
              >
                {selectedTrx.kind === 'income' ? '+' : '-'}
                {formatRupiah(selectedTrx.amount)}
              </p>
            </div>

            {selectedTrx.recordedBy && !selectedTrx.recordedBy.isSelf && (
              <div
                className="rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <p className="font-bold">
                  Transaksi milik {selectedTrx.recordedBy.displayName} (Hanya Lihat)
                </p>
                <p className="mt-0.5 opacity-90">
                  Dicatat terpisah di laporan bulanan milik {selectedTrx.recordedBy.displayName} dan
                  tidak tercampur ke saldo maupun laporan bulanan pribadi Anda.
                </p>
              </div>
            )}

            <dl className="divide-y divide-[var(--border-hairline)] text-sm">
              <div className="flex justify-between gap-4 py-3">
                <dt style={{ color: 'var(--text-secondary)' }}>Pemilik Transaksi</dt>
                <dd
                  className="font-semibold"
                  style={{
                    color:
                      selectedTrx.recordedBy && !selectedTrx.recordedBy.isSelf
                        ? 'var(--accent)'
                        : 'var(--text-primary)',
                  }}
                >
                  {selectedTrx.recordedBy && !selectedTrx.recordedBy.isSelf
                    ? selectedTrx.recordedBy.displayName
                    : 'Saya (Laporan Pribadi)'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt style={{ color: 'var(--text-secondary)' }}>Kategori</dt>
                <dd className="font-medium">{selectedTrx.category.name}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt style={{ color: 'var(--text-secondary)' }}>Dompet</dt>
                <dd className="font-medium">{selectedTrx.wallet.name}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt style={{ color: 'var(--text-secondary)' }}>Tanggal</dt>
                <dd className="font-medium">{formatShortDate(selectedTrx.occurredOn)}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt style={{ color: 'var(--text-secondary)' }}>Catatan</dt>
                <dd className="text-right font-medium">{selectedTrx.note || 'Tanpa catatan'}</dd>
              </div>
            </dl>

            {/* Admin 1-tap visibility toggle inside Detail Transaksi */}
            {user?.role === 'admin' && selectedTrx.recordedBy?.isSelf !== false && (
              <div
                className="flex items-center justify-between gap-3 rounded-2xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: selectedTrx.visibleToFamily
                        ? 'var(--accent-soft)'
                        : 'var(--bg-surface-solid)',
                      color: selectedTrx.visibleToFamily
                        ? 'var(--accent)'
                        : 'var(--text-secondary)',
                    }}
                  >
                    {selectedTrx.visibleToFamily ? <EyeIcon size={16} /> : <LockIcon size={16} />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">Keluarga boleh lihat transaksi ini</p>
                    <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                      {selectedTrx.visibleToFamily
                        ? 'Sedang tampil di halaman Transaksi anggota keluarga.'
                        : 'Pribadi. Hanya terlihat oleh Admin.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(selectedTrx.visibleToFamily)}
                  disabled={visibilityMutation.isPending}
                  onClick={() =>
                    visibilityMutation.mutate({
                      trxId: selectedTrx.id,
                      visibleToFamily: !selectedTrx.visibleToFamily,
                    })
                  }
                  className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: selectedTrx.visibleToFamily
                      ? 'var(--accent)'
                      : 'var(--bg-surface-solid)',
                    border: '1px solid var(--border-strong)',
                  }}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      selectedTrx.visibleToFamily ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Optional Attached Proof / Struk / Invoice Viewer + Quick Upload */}
            <ReceiptViewer
              receiptId={selectedTrx.receiptId}
              receiptMimeType={selectedTrx.receiptMimeType}
              canEdit={selectedTrx.recordedBy?.isSelf !== false}
              attaching={attachReceiptMutation.isPending}
              deleting={deleteReceiptPhotoMutation.isPending}
              onAttachFile={(file) =>
                attachReceiptMutation.mutate({ trxId: selectedTrx.id, file })
              }
              onDeleteReceipt={
                selectedTrx.receiptId
                  ? () => deleteReceiptPhotoMutation.mutate(selectedTrx.receiptId!)
                  : undefined
              }
            />

            {selectedTrx.isAdjustment && (
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Transaksi penyesuaian saldo dikecualikan dari total Pemasukan dan Pengeluaran pada
                Laporan Bulanan serta Anggaran.
              </p>
            )}
          </div>
        )}
      </BottomSheet>

      <QuickAddSheet
        open={Boolean(editingTrx)}
        onClose={() => setEditingTrx(null)}
        editingTransaction={editingTrx}
      />
    </div>
  );
}
