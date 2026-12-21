import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { ThemePreference, useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { ApiError, apiRequest, TemplateItem } from '../lib/api';
import { formatRupiah } from '../lib/format';
import { clearPinLock, setPinLock } from '../lib/pin';
import { BottomSheet } from '../components/BottomSheet';
import { PageHeader } from '../components/PageHeader';
import { SelectField } from '../components/SelectField';
import {
  BrightnessDownIcon,
  ChartPieIcon,
  DownloadIcon,
  GearIcon,
  LayersIcon,
  LockIcon,
  LogoutIcon,
  MoonIcon,
  RightChevronIcon,
  ShieldCheckIcon,
  TrashIcon,
  UsersGroupIcon,
  WalletIcon,
} from '../components/icons';

export function SettingsPage() {
  const { user, refreshUser, logout, pinEnabled, refreshPinStatus } = useAuth();
  const { preference, setPreference } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [periodStartDay, setPeriodStartDay] = useState(user?.periodStartDay ?? 1);
  const [budgetThreshold, setBudgetThreshold] = useState(user?.budgetWarningThreshold ?? 80);
  const [shareOverview, setShareOverview] = useState(Boolean(user?.shareOverviewWithMembers));

  const [pwSheetOpen, setPwSheetOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);

  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const templatesQuery = useQuery({
    queryKey: ['templates'],
    queryFn: () => apiRequest<{ templates: TemplateItem[] }>('/templates'),
  });

  const profileMutation = useMutation({
    mutationFn: () =>
      apiRequest('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim(),
          periodStartDay,
          budgetWarningThreshold: budgetThreshold,
          ...(user?.role === 'admin' ? { shareOverviewWithMembers: shareOverview } : {}),
        }),
      }),
    onSuccess: async () => {
      await refreshUser();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['budgets'] }),
        queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
      ]);
      showToast({ message: 'Pengaturan profil, periode, dan ambang anggaran disimpan.' });
    },
    onError: (err) => {
      showToast({
        message: err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan.',
        tone: 'error',
      });
    },
  });

  const passwordMutation = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 8) throw new Error('Kata sandi baru minimal 8 karakter.');
      if (newPassword !== confirmPassword) throw new Error('Konfirmasi kata sandi tidak cocok.');
      return apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    },
    onSuccess: () => {
      setPwSheetOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwError(null);
      showToast({ message: 'Kata sandi berhasil diganti.' });
    },
    onError: (err) => {
      setPwError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal mengganti kata sandi.'
      );
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/templates/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
      showToast({ message: 'Template transaksi dihapus.' });
    },
  });

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPinError(null);
    if (!/^\d{6}$/.test(pinInput)) {
      setPinError('PIN harus terdiri dari tepat 6 digit angka.');
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinError('Konfirmasi PIN tidak cocok.');
      return;
    }
    await setPinLock(user.id, pinInput);
    refreshPinStatus();
    setPinSheetOpen(false);
    setPinInput('');
    setPinConfirm('');
    showToast({ message: 'Kunci Aplikasi (PIN 6 digit) diaktifkan di perangkat ini.' });
  };

  const handleDisablePin = () => {
    if (!user) return;
    clearPinLock(user.id);
    refreshPinStatus();
    setPinSheetOpen(false);
    showToast({ message: 'Kunci Aplikasi (PIN) dinonaktifkan di perangkat ini.' });
  };

  const themeOptions: {
    value: ThemePreference;
    label: string;
    icon: React.ComponentType<{ size?: number }>;
  }[] = [
    { value: 'light', label: 'Terang', icon: BrightnessDownIcon },
    { value: 'dark', label: 'Gelap', icon: MoonIcon },
    { value: 'system', label: 'Ikuti Sistem', icon: GearIcon },
  ];

  const templates = templatesQuery.data?.templates ?? [];

  const periodExample =
    periodStartDay === 1
      ? 'Contoh: Periode Mei berjalan 1 Mei s.d. 31 Mei.'
      : `Contoh: Periode Mei berjalan ${periodStartDay} Mei s.d. ${periodStartDay - 1} Juni.`;

  return (
    <div className="pb-6">
      <PageHeader title="Pengaturan" backTo="/lainnya" />

      <div className="space-y-6">
        <section aria-label="Profil dan periode bulanan" className="surface-card space-y-4 p-5">
          <div>
            <h2 className="headline-text">Profil, Periode & Anggaran</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Nama pengguna: @{user?.username} ({user?.role === 'admin' ? 'Admin Keluarga' : 'Anggota'})
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="set-display-name" className="mb-1.5 block text-sm font-medium">
                Nama Tampilan
              </label>
              <input
                id="set-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="set-period-day" className="mb-1.5 block text-sm font-medium">
                Awal Periode (1 s.d. 28)
              </label>
              <SelectField
                id="set-period-day"
                label="Awal Periode (1 s.d. 28)"
                value={String(periodStartDay)}
                onChange={(val) => setPeriodStartDay(Number(val))}
                options={Array.from({ length: 28 }, (_, i) => i + 1).map((d) => ({
                  value: String(d),
                  label: `Tanggal ${d}`,
                }))}
              />
            </div>

            <div>
              <label htmlFor="set-budget-threshold" className="mb-1.5 block text-sm font-medium">
                Ambang Perhatian Anggaran (%)
              </label>
              <input
                id="set-budget-threshold"
                type="number"
                min={50}
                max={99}
                value={budgetThreshold}
                onChange={(e) =>
                  setBudgetThreshold(Math.min(99, Math.max(50, Number(e.target.value) || 80)))
                }
                className="input-field tabular-nums"
              />
            </div>
          </div>

          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {periodExample} Berlaku seragam pada Beranda, Anggaran, Laporan Bulanan, dan Kesehatan
            Keuangan.
          </p>

          {user?.role === 'admin' && (
            <label className="surface-tile flex min-h-[52px] items-start gap-3 p-3.5">
              <input
                type="checkbox"
                checked={shareOverview}
                onChange={(e) => setShareOverview(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0066D6]"
              />
              <span className="text-sm">
                <strong className="block font-semibold">
                  Tampilkan keuangan Admin ke anggota keluarga
                </strong>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Jika aktif, anggota bisa melihat semua dompet, saldo, dan riwayat transaksi Anda
                  (hanya lihat) di menu Pantau Keluarga.
                </span>
              </span>
            </label>
          )}

          <button
            type="button"
            disabled={profileMutation.isPending || !displayName.trim()}
            onClick={() => profileMutation.mutate()}
            className="btn-primary px-5 text-sm"
          >
            {profileMutation.isPending ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </section>

        <section aria-label="Tema tampilan" className="surface-card space-y-3 p-5">
          <h2 className="headline-text">Tampilan</h2>
          <div role="radiogroup" aria-label="Pilih tema" className="grid grid-cols-3 gap-2">
            {themeOptions.map((opt) => {
              const Icon = opt.icon;
              const active = preference === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPreference(opt.value)}
                  className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-xs font-semibold transition-colors sm:flex-row sm:gap-2 sm:text-sm"
                  style={{
                    backgroundColor: active ? 'var(--bg-obsidian)' : 'var(--bg-secondary)',
                    color: active ? '#FFFFFF' : 'var(--text-primary)',
                  }}
                >
                  <Icon size={17} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-label="Keamanan akun" className="surface-card overflow-hidden">
          <div className="hairline-b px-5 py-3.5">
            <h2 className="headline-text">Keamanan</h2>
          </div>
          <ul>
            <li className="hairline-b">
              <button
                type="button"
                onClick={() => {
                  setPwError(null);
                  setPwSheetOpen(true);
                }}
                className="flex min-h-[58px] w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
              >
                <div className="flex items-center gap-3">
                  <ShieldCheckIcon size={20} color="var(--accent)" />
                  <div>
                    <p className="text-[15px] font-medium">Ganti Kata Sandi</p>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Perbarui kata sandi masuk akun Anda.
                    </p>
                  </div>
                </div>
                <RightChevronIcon size={16} color="var(--text-secondary)" />
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  setPinError(null);
                  setPinInput('');
                  setPinConfirm('');
                  setPinSheetOpen(true);
                }}
                className="flex min-h-[58px] w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
              >
                <div className="flex items-center gap-3">
                  <LockIcon size={20} color="var(--accent)" />
                  <div>
                    <p className="text-[15px] font-medium">Kunci Aplikasi (PIN 6 Digit)</p>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {pinEnabled
                        ? 'Aktif di perangkat ini. Terkunci otomatis setelah 1 menit tidak aktif.'
                        : 'Nonaktif. Pasang PIN lokal agar tampilan aman saat ponsel dipinjam.'}
                    </p>
                  </div>
                </div>
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  style={{
                    backgroundColor: pinEnabled ? 'var(--income-soft)' : 'var(--bg-secondary)',
                    color: pinEnabled ? 'var(--income)' : 'var(--text-secondary)',
                  }}
                >
                  {pinEnabled ? 'Aktif' : 'Nonaktif'}
                </span>
              </button>
            </li>
          </ul>
        </section>

        <section aria-label="Pengelolaan data" className="surface-card overflow-hidden">
          <div className="hairline-b px-5 py-3.5">
            <h2 className="headline-text">Pengelolaan</h2>
          </div>
          <ul>
            <li className="hairline-b">
              <Link
                to="/dompet"
                className="flex min-h-[54px] items-center justify-between px-5 py-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
              >
                <span className="flex items-center gap-3 text-[15px] font-medium">
                  <WalletIcon size={19} color="var(--accent)" />
                  Dompet
                </span>
                <RightChevronIcon size={16} color="var(--text-secondary)" />
              </Link>
            </li>
            <li className="hairline-b">
              <Link
                to="/anggaran"
                className="flex min-h-[54px] items-center justify-between px-5 py-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
              >
                <span className="flex items-center gap-3 text-[15px] font-medium">
                  <ChartPieIcon size={19} color="var(--accent)" />
                  Anggaran
                </span>
                <RightChevronIcon size={16} color="var(--text-secondary)" />
              </Link>
            </li>
            <li className={user?.role === 'admin' ? 'hairline-b' : ''}>
              <Link
                to="/kategori"
                className="flex min-h-[54px] items-center justify-between px-5 py-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
              >
                <span className="flex items-center gap-3 text-[15px] font-medium">
                  <LayersIcon size={19} color="var(--accent)" />
                  Kategori
                </span>
                <RightChevronIcon size={16} color="var(--text-secondary)" />
              </Link>
            </li>
            {user?.role === 'admin' && (
              <li>
                <Link
                  to="/admin/anggota"
                  className="flex min-h-[54px] items-center justify-between px-5 py-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
                >
                  <span className="flex items-center gap-3 text-[15px] font-medium">
                    <UsersGroupIcon size={19} color="var(--accent)" />
                    Kelola Anggota Keluarga (Admin)
                  </span>
                  <RightChevronIcon size={16} color="var(--text-secondary)" />
                </Link>
              </li>
            )}
          </ul>
        </section>

        <section aria-label="Template Transaksi" className="surface-card overflow-hidden">
          <div className="hairline-b px-5 py-3.5">
            <h2 className="headline-text">Template Transaksi</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Buat template baru langsung dari sheet Tambah Transaksi dengan mencentang Simpan
              sebagai Template.
            </p>
          </div>
          {templates.length === 0 ? (
            <p className="px-5 py-5 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Belum ada template transaksi tersimpan.
            </p>
          ) : (
            <ul>
              {templates.map((tpl, idx) => (
                <li
                  key={tpl.id}
                  className={`flex min-h-[56px] items-center justify-between gap-3 px-5 py-3 ${
                    idx < templates.length - 1 ? 'hairline-b' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-medium">{tpl.name}</p>
                    <p className="tabular-nums truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {formatRupiah(tpl.amount)} · {tpl.category.name} · {tpl.wallet.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Hapus template ${tpl.name}`}
                    disabled={deleteTemplateMutation.isPending}
                    onClick={() => deleteTemplateMutation.mutate(tpl.id)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ color: 'var(--expense)' }}
                  >
                    <TrashIcon size={17} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Export & Backup (FR-EXP-01) */}
        <section aria-label="Ekspor data transaksi" className="surface-card space-y-3 p-5">
          <div>
            <h2 className="headline-text">Ekspor Seluruh Transaksi</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Unduh seluruh riwayat transaksi akun Anda dalam format CSV atau Microsoft Excel (XLSX).
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <a
              href="/api/v1/exports/transactions?format=csv"
              className="btn-secondary inline-flex items-center gap-2 px-4 text-sm"
            >
              <DownloadIcon size={16} />
              <span>Ekspor CSV</span>
            </a>
            <a
              href="/api/v1/exports/transactions?format=xlsx"
              className="btn-primary inline-flex items-center gap-2 px-4 text-sm"
            >
              <DownloadIcon size={16} />
              <span>Ekspor Excel (.xlsx)</span>
            </a>
          </div>
        </section>

        <button
          type="button"
          onClick={() => void logout()}
          className="surface-card flex min-h-[52px] w-full items-center justify-center gap-2 text-base font-semibold transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
          style={{ color: 'var(--expense)' }}
        >
          <LogoutIcon size={19} />
          <span>Keluar dari Akun</span>
        </button>
      </div>

      <BottomSheet
        open={pwSheetOpen}
        onClose={() => setPwSheetOpen(false)}
        title="Ganti Kata Sandi"
        footer={
          <button
            type="button"
            disabled={passwordMutation.isPending}
            onClick={() => passwordMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {passwordMutation.isPending ? 'Menyimpan...' : 'Simpan Kata Sandi'}
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="chg-cur-pw" className="mb-1.5 block text-sm font-medium">
              Kata Sandi Saat Ini
            </label>
            <input
              id="chg-cur-pw"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="chg-new-pw" className="mb-1.5 block text-sm font-medium">
              Kata Sandi Baru (minimal 8 karakter)
            </label>
            <input
              id="chg-new-pw"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="chg-cfm-pw" className="mb-1.5 block text-sm font-medium">
              Ulangi Kata Sandi Baru
            </label>
            <input
              id="chg-cfm-pw"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input-field"
            />
          </div>
          {pwError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {pwError}
            </p>
          )}
        </div>
      </BottomSheet>

      <BottomSheet
        open={pinSheetOpen}
        onClose={() => setPinSheetOpen(false)}
        title={pinEnabled ? 'Atur Kunci Aplikasi (PIN)' : 'Aktifkan Kunci Aplikasi (PIN)'}
      >
        <form onSubmit={handleSavePin} className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            PIN 6 digit disimpan sebagai hash di perangkat ini saja. Aplikasi akan terkunci
            otomatis setelah 1 menit tidak aktif.
          </p>
          <div>
            <label htmlFor="pin-new" className="mb-1.5 block text-sm font-medium">
              PIN Baru (6 digit angka)
            </label>
            <input
              id="pin-new"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="******"
              className="input-field tabular-nums tracking-widest"
            />
          </div>
          <div>
            <label htmlFor="pin-confirm" className="mb-1.5 block text-sm font-medium">
              Ulangi PIN (6 digit)
            </label>
            <input
              id="pin-confirm"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinConfirm}
              onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="******"
              className="input-field tabular-nums tracking-widest"
            />
          </div>

          {pinError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {pinError}
            </p>
          )}

          <div className="flex flex-col gap-2.5 pt-2">
            <button type="submit" className="btn-primary w-full text-base">
              {pinEnabled ? 'Perbarui PIN' : 'Aktifkan PIN'}
            </button>
            {pinEnabled && (
              <button
                type="button"
                onClick={handleDisablePin}
                className="btn-secondary w-full text-sm"
                style={{ color: 'var(--expense)' }}
              >
                Nonaktifkan Kunci PIN
              </button>
            )}
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
