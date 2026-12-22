import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { PageHeader } from '../components/PageHeader';
import {
  CameraIcon,
  ChartPieIcon,
  ClockIcon,
  FilledBellIcon,
  GearIcon,
  HandHeartIcon,
  LayersIcon,
  LogoutIcon,
  RightChevronIcon,
  TargetIcon,
  UsersGroupIcon,
  WalletIcon,
} from '../components/icons';

export function MorePage() {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const items = [
    {
      to: '/dompet',
      title: 'Dompet',
      desc: 'Kelola tunai, rekening bank, dompet digital, dan penyesuaian saldo.',
      icon: WalletIcon,
    },
    {
      to: '/anggaran',
      title: 'Anggaran',
      desc: 'Batas pengeluaran bulanan per kategori dan status pemakaian.',
      icon: ChartPieIcon,
    },
    {
      to: '/target',
      title: 'Target Keuangan',
      desc: 'Progres tabungan, dana darurat, dan simulasi KPR pembelian rumah.',
      icon: TargetIcon,
    },
    {
      to: '/utang',
      title: 'Utang & Piutang',
      desc: 'Pantau kewajiban, tagihan, riwayat cicilan, dan jatuh tempo.',
      icon: HandHeartIcon,
    },
    {
      to: '/pindai-struk',
      title: 'Pindai Struk',
      desc: 'Catat transaksi otomatis dari foto struk belanja atau bukti transfer.',
      icon: CameraIcon,
    },
    {
      to: '/berulang',
      title: 'Transaksi Berulang',
      desc: 'Jadwalkan pemasukan dan tagihan rutin harian, mingguan, bulanan, atau tahunan.',
      icon: ClockIcon,
    },
    {
      to: '/notifikasi',
      title: 'Pusat Notifikasi',
      desc: 'Pengingat jatuh tempo, batas anggaran, setoran target, dan pengaturan push.',
      icon: FilledBellIcon,
    },
    {
      to: '/kategori',
      title: 'Kategori',
      desc: 'Atur kategori pemasukan dan pengeluaran pribadi Anda.',
      icon: LayersIcon,
    },
    {
      to: '/keluarga',
      title: 'Pantau Keluarga',
      desc:
        user?.role === 'admin'
          ? 'Pantau saldo & transaksi anggota keluarga serta atur visibilitas akun Admin.'
          : 'Lihat keuangan Admin jika dibagikan ke anggota keluarga.',
      icon: UsersGroupIcon,
    },
    {
      to: '/pengaturan',
      title: 'Pengaturan',
      desc: 'Profil, kata sandi, kunci PIN, tema, awal periode, dan template.',
      icon: GearIcon,
    },
  ];

  return (
    <div className="pb-6">
      <PageHeader title="Lainnya" />

      <div className="surface-card overflow-hidden">
        <ul>
          {items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <li key={item.to} className={idx < items.length - 1 ? 'hairline-b' : ''}>
                <Link
                  to={item.to}
                  className="flex min-h-[64px] items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                    >
                      <Icon size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold">{item.title}</p>
                      <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {item.desc}
                      </p>
                    </div>
                  </div>
                  <RightChevronIcon size={16} color="var(--text-secondary)" />
                </Link>
              </li>
            );
          })}

          {user?.role === 'admin' && (
            <li className="hairline-t">
              <Link
                to="/admin/anggota"
                className="flex min-h-[64px] items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <UsersGroupIcon size={20} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold">Anggota Keluarga</p>
                    <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Buat akun anggota, nonaktifkan, atau atur ulang kata sandi.
                    </p>
                  </div>
                </div>
                <RightChevronIcon size={16} color="var(--text-secondary)" />
              </Link>
            </li>
          )}

          <li className="hairline-t">
            <button
              type="button"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
              className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.025] disabled:opacity-60 dark:hover:bg-white/[0.03]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
                >
                  <LogoutIcon size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold" style={{ color: 'var(--expense)' }}>
                    {loggingOut ? 'Keluar...' : 'Keluar'}
                  </p>
                  <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Keluar dari akun {user?.username ? `@${user.username}` : 'Anda'} di perangkat ini.
                  </p>
                </div>
              </div>
              <RightChevronIcon size={16} color="var(--expense)" />
            </button>
          </li>
        </ul>
      </div>
    </div>
  );
}
