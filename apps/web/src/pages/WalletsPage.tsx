import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest, WalletItem, WalletType } from '../lib/api';
import { formatRupiah, WALLET_TYPE_LABELS } from '../lib/format';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import {
  CreditCardIcon,
  CurrencyDollarIcon,
  LayersIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  TrashIcon,
  WalletIcon,
} from '../components/icons';

const BANK_PRESETS = [
  'BCA',
  'Mandiri',
  'BRI',
  'BNI',
  'BSI',
  'CIMB Niaga',
  'Bank Jago',
  'SeaBank',
  'Permata',
];

const EWALLET_PRESETS = ['GoPay', 'OVO', 'DANA', 'ShopeePay', 'LinkAja'];

function WalletTypeGlyph({ type }: { type: WalletType }) {
  if (type === 'cash') return <CurrencyDollarIcon size={20} />;
  if (type === 'bank') return <CreditCardIcon size={20} />;
  if (type === 'ewallet') return <WalletIcon size={20} />;
  return <LayersIcon size={20} />;
}

export function WalletsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<WalletItem | null>(null);
  const [adjustWallet, setAdjustWallet] = useState<WalletItem | null>(null);
  const [deleteWallet, setDeleteWallet] = useState<WalletItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [type, setType] = useState<WalletType>('bank');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [isLiquid, setIsLiquid] = useState(true);
  const [isFamilyShared, setIsFamilyShared] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [targetBalance, setTargetBalance] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets', showArchived],
    queryFn: () =>
      apiRequest<{
        wallets: WalletItem[];
        totalActiveBalance: number;
        totalLiquidBalance: number;
      }>(`/wallets?includeArchived=${showArchived}`),
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['wallets'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
      queryClient.invalidateQueries({ queryKey: ['family-report'] }),
      queryClient.invalidateQueries({ queryKey: ['family-accessible-members'] }),
    ]);
  };

  const openCreate = () => {
    setEditingWallet(null);
    setName('');
    setInstitution('');
    setType('bank');
    setOpeningBalance('0');
    setIsLiquid(true);
    setIsFamilyShared(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (w: WalletItem) => {
    setEditingWallet(w);
    setName(w.name);
    setInstitution(w.institution ?? '');
    setType(w.type);
    setOpeningBalance(String(w.openingBalance));
    setIsLiquid(w.isLiquid);
    setIsFamilyShared(Boolean(w.isFamilyShared));
    setFormError(null);
    setFormOpen(true);
  };

  const openAdjust = (w: WalletItem) => {
    setAdjustWallet(w);
    setTargetBalance(String(w.balance));
    setAdjustNote('');
    setAdjustError(null);
  };

  const saveWalletMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Nama dompet wajib diisi.');
      if (editingWallet) {
        return apiRequest(`/wallets/${editingWallet.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            institution: institution.trim() || null,
            type,
            isLiquid,
            isFamilyShared,
          }),
        });
      }
      const parsedOpening = Number(openingBalance.replace(/[^\d-]/g, '') || '0');
      return apiRequest('/wallets', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          institution: institution.trim() || null,
          type,
          openingBalance: Math.trunc(parsedOpening),
          isLiquid,
          isFamilyShared,
        }),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setFormOpen(false);
      showToast({ message: editingWallet ? 'Dompet diperbarui.' : 'Dompet baru ditambahkan.' });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan dompet.'
      );
    },
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, isArchived }: { id: string; isArchived: boolean }) =>
      apiRequest(`/wallets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived }),
      }),
    onSuccess: async (_data, vars) => {
      await invalidate();
      setFormOpen(false);
      setDeleteWallet(null);
      showToast({ message: vars.isArchived ? 'Dompet diarsipkan.' : 'Dompet diaktifkan kembali.' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (wallet: WalletItem) =>
      apiRequest(`/wallets/${wallet.id}?force=true`, {
        method: 'DELETE',
      }),
    onSuccess: async (_data, wallet) => {
      await invalidate();
      setDeleteWallet(null);
      setFormOpen(false);
      showToast({ message: `Dompet "${wallet.name}" berhasil dihapus.` });
    },
    onError: (err) => {
      setDeleteError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menghapus dompet.'
      );
    },
  });

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (!adjustWallet) return;
      const parsed = Number(targetBalance.replace(/[^\d-]/g, ''));
      if (Number.isNaN(parsed)) throw new Error('Masukkan angka saldo yang valid.');
      return apiRequest(`/wallets/${adjustWallet.id}/adjust`, {
        method: 'POST',
        body: JSON.stringify({
          targetBalance: Math.trunc(parsed),
          note: adjustNote.trim() || undefined,
        }),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setAdjustWallet(null);
      showToast({ message: 'Saldo dompet berhasil disesuaikan.' });
    },
    onError: (err) => {
      setAdjustError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyesuaikan saldo.'
      );
    },
  });

  const data = walletsQuery.data;

  return (
    <div className="pb-6">
      <PageHeader
        title="Dompet"
        backTo="/lainnya"
        action={
          <button
            type="button"
            onClick={openCreate}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <PlusIcon size={16} />
            <span>Tambah</span>
          </button>
        }
      />

      {walletsQuery.isLoading ? (
        <LoadingState label="Memuat daftar dompet..." />
      ) : walletsQuery.isError ? (
        <ErrorState
          message={
            walletsQuery.error instanceof Error
              ? walletsQuery.error.message
              : 'Daftar dompet tidak dapat dimuat.'
          }
          onRetry={() => void walletsQuery.refetch()}
        />
      ) : data ? (
        <div className="space-y-5">
          <div className="obsidian-hero flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
            <div>
              <p className="text-xs font-medium text-white/70">Total Saldo Dompet Aktif</p>
              <p className="tabular-nums mt-1 text-3xl font-bold text-white">
                {formatRupiah(data.totalActiveBalance)}
              </p>
              <p className="tabular-nums mt-1 text-xs text-white/70">
                Dana likuid (untuk Dana Darurat): {formatRupiah(data.totalLiquidBalance)}
              </p>
            </div>
            <label className="inline-flex min-h-[44px] items-center gap-2 text-sm text-white/85">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-4 w-4 accent-[#3B9CFF]"
              />
              <span>Tampilkan arsip</span>
            </label>
          </div>

          {data.wallets.length === 0 ? (
            <EmptyState
              icon={<WalletIcon size={24} />}
              title="Belum ada dompet aktif"
              description="Buat dompet seperti Tunai, Rekening Bank, atau Dompet Digital untuk mulai mencatat transaksi."
              actionLabel="Tambah Dompet"
              onAction={openCreate}
            />
          ) : (
            <div className="space-y-3">
              {data.wallets.map((w) => (
                <div
                  key={w.id}
                  className="surface-card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  style={{ opacity: w.isArchived ? 0.65 : 1 }}
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                    >
                      <WalletTypeGlyph type={w.type} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-base font-semibold">{w.name}</h2>
                        {w.institution && (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                            style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                          >
                            {w.institution}
                          </span>
                        )}
                        {w.isFamilyShared && (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            Dana Keluarga
                          </span>
                        )}
                        {w.isLiquid && (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                          >
                            Likuid
                          </span>
                        )}
                        {w.isArchived && (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                          >
                            Arsip
                          </span>
                        )}
                      </div>
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {WALLET_TYPE_LABELS[w.type]}
                        {w.isOwner === false && w.ownerName ? ` · Milik ${w.ownerName}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <p className="tabular-nums text-lg font-bold">{formatRupiah(w.balance)}</p>
                    {w.isOwner !== false ? (
                      <div className="flex items-center gap-2">
                        {!w.isArchived && (
                          <button
                            type="button"
                            onClick={() => openAdjust(w)}
                            aria-label={`Sesuaikan saldo ${w.name}`}
                            className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
                          >
                            <SlidersHorizontalIcon size={14} />
                            <span>Sesuaikan</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(w)}
                          className="btn-secondary px-3 text-xs"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteWallet(w);
                          }}
                          aria-label={`Hapus dompet ${w.name}`}
                          className="flex h-11 w-11 items-center justify-center rounded-2xl transition-colors"
                          style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
                        >
                          <TrashIcon size={16} />
                        </button>
                      </div>
                    ) : (
                      <span
                        className="rounded-full px-3 py-1 text-xs font-medium"
                        style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                      >
                        Bersama
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <BottomSheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingWallet ? 'Ubah Dompet' : 'Tambah Dompet'}
        footer={
          <div className="flex items-center gap-3">
            {editingWallet && (
              <button
                type="button"
                disabled={archiveMutation.isPending}
                onClick={() =>
                  archiveMutation.mutate({
                    id: editingWallet.id,
                    isArchived: !editingWallet.isArchived,
                  })
                }
                className="btn-secondary px-4 text-sm"
              >
                {editingWallet.isArchived ? 'Aktifkan' : 'Arsipkan'}
              </button>
            )}
            <button
              type="button"
              disabled={saveWalletMutation.isPending}
              onClick={() => saveWalletMutation.mutate()}
              className="btn-primary flex-1 text-base"
            >
              {saveWalletMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="w-name" className="mb-1.5 block text-sm font-medium">
              Nama Dompet
            </label>
            <input
              id="w-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: BCA Utama, GoPay, Dompet Tunai"
              maxLength={60}
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="w-type" className="mb-1.5 block text-sm font-medium">
              Jenis Dompet
            </label>
            <SelectField
              id="w-type"
              label="Jenis Dompet"
              value={type}
              onChange={(val) => {
                const nextType = val as WalletType;
                setType(nextType);
                if (!editingWallet) setIsLiquid(nextType !== 'other');
                if (nextType === 'cash') setInstitution('Tunai');
                else if (institution === 'Tunai') setInstitution('');
              }}
              options={[
                { value: 'cash', label: 'Tunai' },
                { value: 'bank', label: 'Rekening Bank' },
                { value: 'ewallet', label: 'Dompet Digital' },
                { value: 'other', label: 'Lainnya' },
              ]}
            />
          </div>

          {(type === 'bank' || type === 'ewallet') && (
            <div>
              <label htmlFor="w-inst" className="mb-1.5 block text-sm font-medium">
                {type === 'bank' ? 'Nama Bank' : 'Nama Dompet Digital'}
              </label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {(type === 'bank' ? BANK_PRESETS : EWALLET_PRESETS).map((preset) => {
                  const selected = institution.toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setInstitution(preset);
                        if (!name.trim()) setName(preset);
                      }}
                      className="min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors"
                      style={{
                        backgroundColor: selected ? 'var(--accent)' : 'var(--bg-secondary)',
                        color: selected ? '#FFFFFF' : 'var(--text-primary)',
                      }}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
              <input
                id="w-inst"
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder={
                  type === 'bank'
                    ? 'Atau ketik nama bank lain (mis. OCBC, Danamon)'
                    : 'Atau ketik dompet digital lain'
                }
                maxLength={40}
                className="input-field"
              />
            </div>
          )}

          {!editingWallet && (
            <div>
              <label htmlFor="w-opening" className="mb-1.5 block text-sm font-medium">
                Saldo Awal (Rupiah)
              </label>
              <RupiahInput
                id="w-opening"
                value={openingBalance}
                onChange={setOpeningBalance}
                allowNegative
                placeholder="0"
              />
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Saldo berikutnya dihitung otomatis dari transaksi dan penyesuaian saldo.
              </p>
            </div>
          )}

          <label className="flex min-h-[44px] items-start gap-3 pt-1">
            <input
              type="checkbox"
              checked={isLiquid}
              onChange={(e) => setIsLiquid(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#0066D6]"
            />
            <span className="text-sm">
              <strong className="block font-medium">Termasuk dana likuid</strong>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Dihitung dalam indikator Dana Darurat di Kesehatan Keuangan.
              </span>
            </span>
          </label>

          <label className="flex min-h-[44px] items-start gap-3 pt-1">
            <input
              type="checkbox"
              checked={isFamilyShared}
              onChange={(e) => setIsFamilyShared(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#0066D6]"
            />
            <span className="text-sm">
              <strong className="block font-medium">Tandai sebagai Dana Keluarga</strong>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Anggota keluarga lain bisa melihat saldo dan ikut mencatat transaksi dari dompet ini.
              </span>
            </span>
          </label>

          {formError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {formError}
            </p>
          )}
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(adjustWallet)}
        onClose={() => setAdjustWallet(null)}
        title="Penyesuaian Saldo"
        footer={
          <button
            type="button"
            disabled={adjustMutation.isPending}
            onClick={() => adjustMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {adjustMutation.isPending ? 'Menyimpan...' : 'Terapkan Penyesuaian'}
          </button>
        }
      >
        {adjustWallet && (
          <div className="space-y-4">
            <div className="rounded-2xl p-3.5 text-sm" style={{ backgroundColor: 'var(--bg-secondary)' }}>
              <p style={{ color: 'var(--text-secondary)' }}>Saldo tercatat di {adjustWallet.name}</p>
              <p className="tabular-nums mt-0.5 text-xl font-bold">
                {formatRupiah(adjustWallet.balance)}
              </p>
            </div>

            <div>
              <label htmlFor="adj-target" className="mb-1.5 block text-sm font-medium">
                Saldo Sebenarnya Sekarang (Rupiah)
              </label>
              <RupiahInput
                id="adj-target"
                value={targetBalance}
                onChange={setTargetBalance}
                allowNegative
                placeholder="0"
              />
            </div>

            <div>
              <label htmlFor="adj-note" className="mb-1.5 block text-sm font-medium">
                Catatan (opsional)
              </label>
              <input
                id="adj-note"
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="Contoh: Selisih hitung uang tunai"
                maxLength={200}
                className="input-field"
              />
            </div>

            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Sistem akan membuat transaksi koreksi otomatis dengan kategori Penyesuaian Saldo yang
              tidak memengaruhi total Pemasukan, Pengeluaran, maupun Anggaran bulanan.
            </p>

            {adjustError && (
              <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
                {adjustError}
              </p>
            )}
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={Boolean(deleteWallet)}
        onClose={() => setDeleteWallet(null)}
        title="Hapus Dompet"
        footer={
          deleteWallet && (
            <div className="flex items-center gap-2.5">
              {!deleteWallet.isArchived && (
                <button
                  type="button"
                  disabled={archiveMutation.isPending || deleteMutation.isPending}
                  onClick={() =>
                    archiveMutation.mutate({ id: deleteWallet.id, isArchived: true })
                  }
                  className="btn-secondary flex-1 text-sm"
                >
                  Arsipkan Saja
                </button>
              )}
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteWallet)}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold text-white transition-opacity disabled:opacity-50"
                style={{ backgroundColor: 'var(--expense)' }}
              >
                <TrashIcon size={16} />
                <span>{deleteMutation.isPending ? 'Menghapus...' : 'Hapus Permanen'}</span>
              </button>
            </div>
          )
        }
      >
        {deleteWallet && (
          <div className="space-y-4">
            <div className="surface-tile p-4">
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Dompet yang akan dihapus
              </p>
              <p className="mt-1 text-base font-bold">
                {deleteWallet.name}
                {deleteWallet.institution ? ` (${deleteWallet.institution})` : ''}
              </p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold">
                {formatRupiah(deleteWallet.balance)}
              </p>
            </div>

            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Menghapus permanen akan menghapus dompet ini beserta seluruh riwayat transaksi dan
              template yang terhubung dengannya. Jika ingin menyimpan riwayat transaksi, pilih{' '}
              <strong>Arsipkan Saja</strong>.
            </p>

            {deleteError && (
              <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
                {deleteError}
              </p>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
