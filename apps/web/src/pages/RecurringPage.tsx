import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  apiRequest,
  CategoryItem,
  RecurringRuleDTO,
  WalletItem,
} from '../lib/api';
import { formatRupiah, formatShortDate, getTodayWib } from '../lib/format';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { DatePicker } from '../components/DatePicker';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ClockIcon, PlusIcon, RefreshIcon, TrashIcon } from '../components/icons';

const FREQ_LABELS: Record<RecurringRuleDTO['frequency'], string> = {
  daily: 'Harian',
  weekly: 'Mingguan',
  monthly: 'Bulanan',
  yearly: 'Tahunan',
};

export function RecurringPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<RecurringRuleDTO['frequency']>('monthly');
  const [startOn, setStartOn] = useState(getTodayWib());
  const [endOn, setEndOn] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const rulesQuery = useQuery({
    queryKey: ['recurring-rules'],
    queryFn: () => apiRequest<{ rules: RecurringRuleDTO[] }>('/recurring'),
  });

  const walletsQuery = useQuery({
    queryKey: ['wallets', false],
    queryFn: () => apiRequest<{ wallets: WalletItem[] }>('/wallets?includeArchived=false'),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'frequency'],
    queryFn: () =>
      apiRequest<{ categories: CategoryItem[] }>('/categories?includeArchived=false&sort=frequency'),
  });

  const activeWallets = walletsQuery.data?.wallets ?? [];
  const filteredCategories = useMemo(
    () => (categoriesQuery.data?.categories ?? []).filter((c) => c.kind === kind),
    [categoriesQuery.data?.categories, kind]
  );

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['recurring-rules'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['wallets'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
  };

  const openCreate = () => {
    setName('');
    setKind('expense');
    setAmount('');
    setWalletId(activeWallets[0]?.id ?? '');
    const firstExp = (categoriesQuery.data?.categories ?? []).find((c) => c.kind === 'expense');
    setCategoryId(firstExp?.id ?? '');
    setFrequency('monthly');
    setStartOn(getTodayWib());
    setEndOn('');
    setNote('');
    setFormError(null);
    setSheetOpen(true);
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const amt = Math.trunc(Number(amount.replace(/[^\d]/g, '') || '0'));
      if (!name.trim()) throw new Error('Nama jadwal wajib diisi.');
      if (amt <= 0) throw new Error('Nominal harus lebih dari Rp 0.');
      if (!walletId) throw new Error('Pilih dompet terlebih dahulu.');
      if (!categoryId) throw new Error('Pilih kategori terlebih dahulu.');

      return apiRequest<{ generatedNow: number }>('/recurring', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          kind,
          amount: amt,
          walletId,
          categoryId,
          note: note.trim(),
          frequency,
          startOn,
          endOn: endOn || null,
        }),
      });
    },
    onSuccess: async (res) => {
      await invalidate();
      setSheetOpen(false);
      showToast({
        message:
          res.generatedNow > 0
            ? `Jadwal dibuat dan ${res.generatedNow} transaksi langsung tercatat.`
            : 'Jadwal transaksi berulang disimpan.',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal membuat jadwal.'
      );
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/recurring/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: async (_d, vars) => {
      await invalidate();
      showToast({ message: vars.isActive ? 'Jadwal diaktifkan kembali.' : 'Jadwal dijeda.' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/recurring/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: 'Aturan transaksi berulang dihapus.' });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: () => apiRequest<{ generated: number }>('/recurring/run-now', { method: 'POST' }),
    onSuccess: async (res) => {
      await invalidate();
      showToast({
        message:
          res.generated > 0
            ? `${res.generated} transaksi jatuh tempo berhasil dibuat.`
            : 'Tidak ada jadwal yang jatuh tempo hari ini.',
      });
    },
  });

  const rules = rulesQuery.data?.rules ?? [];

  return (
    <div className="pb-6">
      <PageHeader
        title="Transaksi Berulang"
        subtitle="Otomatiskan tagihan rutin, gaji, dan langganan berkala."
        backTo="/lainnya"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={runNowMutation.isPending}
              onClick={() => runNowMutation.mutate()}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
            >
              <RefreshIcon size={15} />
              <span>Cek Jatuh Tempo</span>
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
            >
              <PlusIcon size={16} />
              <span>Tambah</span>
            </button>
          </div>
        }
      />

      {rulesQuery.isLoading ? (
        <LoadingState label="Memuat jadwal transaksi berulang..." />
      ) : rulesQuery.isError ? (
        <ErrorState
          message={
            rulesQuery.error instanceof Error
              ? rulesQuery.error.message
              : 'Daftar transaksi berulang tidak dapat dimuat.'
          }
          onRetry={() => void rulesQuery.refetch()}
        />
      ) : rules.length === 0 ? (
        <EmptyState
          icon={<ClockIcon size={24} />}
          title="Belum ada transaksi berulang"
          description="Atur jadwal rutin seperti gaji bulanan, iuran internet, atau tagihan listrik agar otomatis tercatat pada tanggal jatuh tempo."
          actionLabel="Buat Jadwal Pertama"
          onAction={openCreate}
        />
      ) : (
        <div className="space-y-3">
          {rules.map((r) => (
            <article
              key={r.id}
              className="surface-card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              style={{ opacity: r.isActive ? 1 : 0.6 }}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-base font-bold">{r.name}</h2>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                  >
                    {FREQ_LABELS[r.frequency]}
                  </span>
                  {!r.isActive && (
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                    >
                      Dijeda
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {r.categoryName} · {r.walletName} · Berikutnya: {formatShortDate(r.nextRunOn)}
                  {r.endOn ? ` (s.d. ${formatShortDate(r.endOn)})` : ''}
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span
                  className="tabular-nums text-base font-bold"
                  style={{ color: r.kind === 'income' ? 'var(--income)' : 'var(--text-primary)' }}
                >
                  {r.kind === 'income' ? '+' : '-'}
                  {formatRupiah(r.amount)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleMutation.mutate({ id: r.id, isActive: !r.isActive })}
                    className="btn-secondary px-3 text-xs"
                  >
                    {r.isActive ? 'Jeda' : 'Aktifkan'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus jadwal ${r.name}`}
                    onClick={() => deleteMutation.mutate(r.id)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ color: 'var(--expense)' }}
                  >
                    <TrashIcon size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Tambah Transaksi Berulang"
        footer={
          <button
            type="button"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {createMutation.isPending ? 'Menyimpan...' : 'Simpan Jadwal'}
          </button>
        }
      >
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Jenis transaksi berulang"
            className="grid grid-cols-2 gap-1 rounded-2xl p-1"
            style={{ backgroundColor: 'var(--bg-secondary)' }}
          >
            {(['expense', 'income'] as const).map((k) => {
              const active = kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setKind(k);
                    const first = (categoriesQuery.data?.categories ?? []).find((c) => c.kind === k);
                    setCategoryId(first?.id ?? '');
                  }}
                  className="min-h-[40px] rounded-xl text-sm font-semibold"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {k === 'expense' ? 'Pengeluaran' : 'Pemasukan'}
                </button>
              );
            })}
          </div>

          <div>
            <label htmlFor="rec-name" className="mb-1 block text-sm font-medium">
              Nama Jadwal
            </label>
            <input
              id="rec-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Gaji Bulanan, Internet Rumah"
              className="input-field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-amt" className="mb-1 block text-sm font-medium">
                Nominal (Rupiah)
              </label>
              <RupiahInput
                id="rec-amt"
                value={amount}
                onChange={setAmount}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="rec-freq" className="mb-1 block text-sm font-medium">
                Frekuensi
              </label>
              <SelectField
                id="rec-freq"
                label="Frekuensi"
                value={frequency}
                onChange={(val) => setFrequency(val as RecurringRuleDTO['frequency'])}
                options={[
                  { value: 'daily', label: 'Harian' },
                  { value: 'weekly', label: 'Mingguan' },
                  { value: 'monthly', label: 'Bulanan' },
                  { value: 'yearly', label: 'Tahunan' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-wallet" className="mb-1 block text-sm font-medium">
                Dompet
              </label>
              <SelectField
                id="rec-wallet"
                label="Dompet"
                value={walletId}
                onChange={setWalletId}
                placeholder="Pilih dompet"
                options={activeWallets.map((w) => ({
                  value: w.id,
                  label: w.name,
                  meta: formatRupiah(w.balance),
                }))}
              />
            </div>
            <div>
              <label htmlFor="rec-cat" className="mb-1 block text-sm font-medium">
                Kategori
              </label>
              <SelectField
                id="rec-cat"
                label="Kategori"
                value={categoryId}
                onChange={setCategoryId}
                placeholder="Pilih kategori"
                options={filteredCategories.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-start" className="mb-1 block text-sm font-medium">
                Mulai Tanggal
              </label>
              <DatePicker id="rec-start" value={startOn} onChange={setStartOn} />
            </div>
            <div>
              <label htmlFor="rec-end" className="mb-1 block text-sm font-medium">
                Berakhir (opsional)
              </label>
              <DatePicker
                id="rec-end"
                value={endOn}
                onChange={setEndOn}
                allowClear
                placeholder="Tanpa tanggal berakhir"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rec-note" className="mb-1 block text-sm font-medium">
              Catatan (opsional)
            </label>
            <input
              id="rec-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-field"
            />
          </div>

          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Jika tanggal jatuh tempo tidak tersedia pada suatu bulan (misalnya tanggal 31 di bulan
            Februari), transaksi otomatis dicatat pada hari terakhir bulan tersebut.
          </p>

          {formError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {formError}
            </p>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
