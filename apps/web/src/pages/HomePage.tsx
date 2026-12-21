import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { apiRequest, DashboardSummary, NotificationsResponse } from '../lib/api';
import {
  formatCompactRupiah,
  formatPeriodLabel,
  formatRupiah,
  formatShortDate,
  WALLET_TYPE_LABELS,
} from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { useOffline } from '../contexts/OfflineContext';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { SPRING_POPOVER, SPRING_SNAPPY } from '../components/MotionPrimitives';
import { PeekExpandSheet } from '../components/PeekExpandSheet';
import {
  ArrowNarrowDownIcon,
  ArrowNarrowRightIcon,
  ArrowNarrowUpIcon,
  CameraIcon,
  ChartBarIcon,
  ChartPieIcon,
  ClockIcon,
  CreditCardIcon,
  DownChevronIcon,
  FilledBellIcon,
  HeartIcon,
  PlusIcon,
  RightChevronIcon,
  SlidersHorizontalIcon,
  TargetIcon,
  WalletIcon,
} from '../components/icons';

interface ShellContext {
  openQuickAdd: (kind?: 'expense' | 'income') => void;
}

export function HomePage() {
  const { user } = useAuth();
  const { isOnline, syncing, pendingTransactions, pendingReceipts, syncNow } = useOffline();
  const { openQuickAdd } = useOutletContext<ShellContext>();
  const navigate = useNavigate();

  const [trxFilter, setTrxFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [selectedWalletId, setSelectedWalletId] = useState<string>('ALL');
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const [peekCard, setPeekCard] = useState<'budget' | 'cashflow' | 'goal' | 'health' | null>(null);
  const walletMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!walletMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWalletMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (walletMenuRef.current && !walletMenuRef.current.contains(e.target as Node)) {
        setWalletMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [walletMenuOpen]);

  const summaryQuery = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary'),
  });

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationsResponse>('/notifications'),
  });
  const unreadNotifs = notifQuery.data?.unreadCount ?? 0;

  const data = summaryQuery.data;
  const periodLabel = data
    ? formatPeriodLabel(
        data.period.monthKey,
        data.period.startDate,
        data.period.endDate,
        data.period.periodStartDay
      )
    : undefined;

  const filteredRecent = useMemo(() => {
    const list = data?.recentTransactions ?? [];
    if (trxFilter === 'all') return list;
    return list.filter((t) => t.kind === trxFilter);
  }, [data?.recentTransactions, trxFilter]);

  const totalPending = pendingTransactions.length + pendingReceipts.length;

  return (
    <div className="space-y-5 pb-6">
      {/* Top Glass Header Bar (Lightwrk style: Bold title left, frosted glass capsule + bell right) */}
      <header className="flex items-center justify-between pt-2 pb-1 md:pt-0">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Kasaku</h1>
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {user?.displayName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Frosted Glass Action Capsule (+ & Scan) */}
          <div className="glass-pill-btn inline-flex items-center rounded-full p-1">
            <button
              type="button"
              onClick={() => openQuickAdd('expense')}
              aria-label="Catat transaksi baru"
              className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10"
            >
              <PlusIcon size={18} />
            </button>
            <span className="h-4 w-px bg-current opacity-15" aria-hidden="true" />
            <Link
              to="/pindai-struk"
              aria-label="Pindai Struk"
              className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10"
            >
              <CameraIcon size={18} />
            </Link>
          </div>

          <Link
            to="/notifikasi"
            aria-label={`Pusat Notifikasi${unreadNotifs > 0 ? ` (${unreadNotifs} belum dibaca)` : ''}`}
            className="glass-pill-btn relative flex h-11 w-11 items-center justify-center rounded-full"
          >
            <FilledBellIcon size={18} />
            {unreadNotifs > 0 && (
              <span
                className="tabular-nums absolute -top-0.5 -right-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                style={{ backgroundColor: 'var(--expense)' }}
              >
                {unreadNotifs > 9 ? '9+' : unreadNotifs}
              </span>
            )}
          </Link>
        </div>
      </header>

      {summaryQuery.isLoading ? (
        <LoadingState label="Memuat saldo dan ringkasan periode..." />
      ) : summaryQuery.isError ? (
        <ErrorState
          message={
            summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : 'Ringkasan beranda tidak dapat dimuat.'
          }
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : data ? (
        <>
          {/* Signature Obsidian Hero Balance Card with Video-2 Spring Wallet Switcher Popover */}
          <section aria-label="Saldo dan aksi cepat" className="obsidian-hero relative px-5 pt-6 pb-5 sm:px-7 sm:pt-7">
            <div className="flex flex-col items-center text-center">
              <div ref={walletMenuRef} className="relative">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setWalletMenuOpen((v) => !v)}
                  aria-expanded={walletMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/12"
                >
                  <span>
                    {selectedWalletId === 'ALL'
                      ? `Total Saldo (${data.activeWalletCount} dompet)`
                      : (data.wallets.find((w) => w.id === selectedWalletId)?.name ?? 'Total Saldo')}
                  </span>
                  <motion.span
                    animate={{ rotate: walletMenuOpen ? 180 : 0 }}
                    transition={SPRING_SNAPPY}
                    className="inline-flex"
                  >
                    <DownChevronIcon size={14} />
                  </motion.span>
                </motion.button>

                {/* Video 2 Floating Spring Context Popover */}
                <AnimatePresence>
                  {walletMenuOpen && (
                    <motion.div
                      role="menu"
                      initial={{ opacity: 0, scale: 0.92, y: -6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: -4 }}
                      transition={SPRING_POPOVER}
                      style={{ transformOrigin: 'top center', borderRadius: 22 }}
                      className="obsidian-dock absolute top-11 left-1/2 z-30 w-64 -translate-x-1/2 p-1.5 text-left text-white"
                    >
                      <motion.button
                        type="button"
                        role="menuitem"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => {
                          setSelectedWalletId('ALL');
                          setWalletMenuOpen(false);
                        }}
                        className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-2xl px-3 text-xs font-medium transition-colors"
                        style={{
                          backgroundColor:
                            selectedWalletId === 'ALL' ? 'rgba(255,255,255,0.14)' : 'transparent',
                        }}
                      >
                        <span>Semua Dompet Aktif</span>
                        <span className="tabular-nums font-semibold">
                          {formatRupiah(data.totalActiveBalance)}
                        </span>
                      </motion.button>
                      {data.wallets.map((w, idx) => (
                        <motion.button
                          key={w.id}
                          type="button"
                          role="menuitem"
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ ...SPRING_SNAPPY, delay: (idx + 1) * 0.025 }}
                          onClick={() => {
                            setSelectedWalletId(w.id);
                            setWalletMenuOpen(false);
                          }}
                          className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-2xl px-3 text-xs font-medium transition-colors"
                          style={{
                            backgroundColor:
                              selectedWalletId === w.id ? 'rgba(255,255,255,0.14)' : 'transparent',
                          }}
                        >
                          <span className="truncate">
                            {w.name}
                            {w.isFamilyShared ? ' · Keluarga' : ''}
                          </span>
                          <span className="tabular-nums shrink-0 font-semibold">
                            {formatRupiah(w.balance)}
                          </span>
                        </motion.button>
                      ))}
                      <div className="my-1 border-t border-white/10" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWalletMenuOpen(false);
                          navigate('/dompet');
                        }}
                        className="flex min-h-[40px] w-full items-center justify-between rounded-2xl px-3 text-xs font-semibold text-[#60B0FF] hover:bg-white/10"
                      >
                        <span>Kelola Dompet</span>
                        <RightChevronIcon size={14} />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <motion.p
                key={selectedWalletId}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={SPRING_SNAPPY}
                className="tabular-nums mt-2.5 text-3xl font-extrabold tracking-tight text-white sm:text-5xl"
              >
                {formatRupiah(
                  selectedWalletId === 'ALL'
                    ? data.totalActiveBalance
                    : (data.wallets.find((w) => w.id === selectedWalletId)?.balance ??
                        data.totalActiveBalance)
                )}
              </motion.p>

              {/* 3 Nested Dark-Glass Stat Tiles inside Hero (Lightwrk 3-column inner glass frame) */}
              <div className="mt-5 grid w-full grid-cols-3 gap-2 text-left sm:gap-3">
                <div className="glass-subtile px-2.5 py-3 sm:px-3.5" title={formatRupiah(data.periodIncome)}>
                  <p className="text-[10px] font-medium text-white/60 sm:text-xs">Masuk</p>
                  <p className="tabular-nums mt-1 text-xs font-bold text-[#34D369] sm:hidden">
                    {formatCompactRupiah(data.periodIncome)}
                  </p>
                  <p className="tabular-nums mt-1 hidden text-sm font-bold text-[#34D369] sm:block">
                    {formatRupiah(data.periodIncome)}
                  </p>
                </div>
                <div className="glass-subtile px-2.5 py-3 sm:px-3.5" title={formatRupiah(data.periodExpense)}>
                  <p className="text-[10px] font-medium text-white/60 sm:text-xs">Keluar</p>
                  <p className="tabular-nums mt-1 text-xs font-bold text-[#FF6961] sm:hidden">
                    {formatCompactRupiah(data.periodExpense)}
                  </p>
                  <p className="tabular-nums mt-1 hidden text-sm font-bold text-[#FF6961] sm:block">
                    {formatRupiah(data.periodExpense)}
                  </p>
                </div>
                <div className="glass-subtile px-2.5 py-3 sm:px-3.5" title={formatRupiah(data.totalLiquidBalance)}>
                  <p className="text-[10px] font-medium text-white/60 sm:text-xs">Dana Likuid</p>
                  <p className="tabular-nums mt-1 text-xs font-bold text-white sm:hidden">
                    {formatCompactRupiah(data.totalLiquidBalance)}
                  </p>
                  <p className="tabular-nums mt-1 hidden text-sm font-bold text-white sm:block">
                    {formatRupiah(data.totalLiquidBalance)}
                  </p>
                </div>
              </div>

              {/* Action Pill Strip */}
              <div className="mt-4 flex w-full max-w-md items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openQuickAdd('income')}
                  className="obsidian-pill inline-flex flex-1 items-center justify-center gap-1.5 px-3.5 text-xs font-semibold sm:text-sm"
                >
                  <ArrowNarrowDownIcon size={15} color="#34D369" />
                  <span>Masuk</span>
                </button>

                <button
                  type="button"
                  onClick={() => openQuickAdd('expense')}
                  className="obsidian-pill inline-flex flex-1 items-center justify-center gap-1.5 px-3.5 text-xs font-semibold sm:text-sm"
                >
                  <ArrowNarrowUpIcon size={15} color="#FF6961" />
                  <span>Keluar</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/pindai-struk')}
                  className="obsidian-pill inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold sm:text-sm"
                >
                  <CameraIcon size={15} />
                  <span>Struk</span>
                </button>
              </div>

              {/* Live Sync Status Pill */}
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={!isOnline || syncing || totalPending === 0}
                className="mt-4 inline-flex min-h-[30px] items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-3 text-[11px] font-medium text-white/75"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: !isOnline
                      ? '#FFB340'
                      : totalPending > 0
                        ? '#38B6FF'
                        : '#34D369',
                  }}
                />
                <span>
                  {syncing
                    ? 'Menyinkronkan...'
                    : !isOnline
                      ? `Offline${totalPending > 0 ? ` · ${totalPending} menunggu` : ''}`
                      : totalPending > 0
                        ? `${totalPending} menunggu sinkron`
                        : `Tersinkron · ${periodLabel}`}
                </span>
              </button>
            </div>
          </section>

          {/* 2x2 Liquid Glass Bento Summary Grid (Lightwrk Summary style with Sky-Blue highlight tile) */}
          <section aria-label="Ringkasan periode dan keuangan" className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="headline-text">Ringkasan</h2>
              <Link
                to="/laporan"
                className="inline-flex items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>Laporan</span>
                <RightChevronIcon size={14} />
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* Bento 1: Budget — opens half-sheet preview, pull up to open /anggaran */}
              <button
                type="button"
                onClick={() => setPeekCard('budget')}
                className="surface-card flex flex-col justify-between p-4 text-left transition-transform active:scale-[0.97]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Anggaran
                  </span>
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor:
                        data.budgetSummary.status === 'exceeded'
                          ? 'var(--expense-soft)'
                          : data.budgetSummary.status === 'warning'
                            ? 'var(--warning-soft)'
                            : 'var(--accent-soft)',
                      color:
                        data.budgetSummary.status === 'exceeded'
                          ? 'var(--expense)'
                          : data.budgetSummary.status === 'warning'
                            ? 'var(--warning)'
                            : 'var(--accent)',
                    }}
                  >
                    <ChartPieIcon size={15} />
                  </span>
                </div>
                {data.budgetSummary.hasBudget && data.budgetSummary.percentage !== null ? (
                  <div className="mt-3">
                    <p className="tabular-nums text-xl font-extrabold sm:text-2xl">
                      {data.budgetSummary.percentage}%
                    </p>
                    <p className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {data.budgetSummary.exceededCount > 0
                        ? `${data.budgetSummary.exceededCount} terlampaui`
                        : data.budgetSummary.warningCount > 0
                          ? `${data.budgetSummary.warningCount} perhatian`
                          : 'Batas aman'}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-base font-bold">Belum diatur</p>
                    <p className="mt-0.5 text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                      Atur batas bulanan
                    </p>
                  </div>
                )}
              </button>

              {/* Bento 2: Signature Electric Sky-Blue Liquid Glass Focal Tile — opens half-sheet preview, pull up to open /laporan */}
              <button
                type="button"
                onClick={() => setPeekCard('cashflow')}
                className="glass-accent-card flex flex-col justify-between p-4 text-left transition-transform active:scale-[0.97]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white/85">Arus Kas Bersih</span>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
                    <ChartBarIcon size={15} />
                  </span>
                </div>
                <div className="mt-3 w-full">
                  <p className="tabular-nums text-[15px] font-extrabold tracking-tight text-white sm:text-2xl">
                    {data.periodIncome - data.periodExpense >= 0 ? '+' : ''}
                    {formatRupiah(data.periodIncome - data.periodExpense)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-white/80">
                    {data.periodIncome - data.periodExpense >= 0
                      ? 'Surplus periode ini'
                      : 'Defisit periode ini'}
                  </p>
                </div>
              </button>

              {/* Bento 3: Primary Financial Goal — opens half-sheet preview, pull up to open /target */}
              <button
                type="button"
                onClick={() => setPeekCard('goal')}
                className="surface-card flex flex-col justify-between p-4 text-left transition-transform active:scale-[0.97]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {data.primaryGoal ? data.primaryGoal.name : 'Target'}
                  </span>
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <TargetIcon size={15} />
                  </span>
                </div>
                {data.primaryGoal ? (
                  <div className="mt-3">
                    <p className="tabular-nums text-xl font-extrabold sm:text-2xl">
                      {data.primaryGoal.progressPercentage}%
                    </p>
                    <p className="tabular-nums mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {formatRupiah(data.primaryGoal.savedAmount)}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-base font-bold">Belum ada</p>
                    <p className="mt-0.5 text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                      Buat target baru
                    </p>
                  </div>
                )}
              </button>

              {/* Bento 4: Financial Health — opens half-sheet preview, pull up to open /laporan?tab=health */}
              <button
                type="button"
                onClick={() => setPeekCard('health')}
                className="surface-card flex flex-col justify-between p-4 text-left transition-transform active:scale-[0.97]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Kesehatan
                  </span>
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                  >
                    <HeartIcon size={15} />
                  </span>
                </div>
                <div className="mt-3">
                  {data.financialHealth.insufficientData || data.financialHealth.score === null ? (
                    <>
                      <p className="text-base font-bold">Belum cukup</p>
                      <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Min. 1 bulan data
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="tabular-nums text-xl font-extrabold sm:text-2xl">
                        {data.financialHealth.score}
                        <span className="text-xs font-semibold opacity-60"> /100</span>
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold" style={{ color: 'var(--income)' }}>
                        {data.financialHealth.label}
                      </p>
                    </>
                  )}
                </div>
              </button>
            </div>
          </section>

          {/* Horizontal Active Wallets Strip */}
          {data.wallets.length > 0 && (
            <section aria-label="Dompet aktif">
              <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
                {data.wallets.slice(0, 4).map((w) => (
                  <Link
                    key={w.id}
                    to="/dompet"
                    className="surface-card flex min-w-[170px] shrink-0 flex-col justify-between p-4 transition-opacity hover:opacity-90"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-xl"
                        style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                      >
                        {w.type === 'bank' ? <CreditCardIcon size={16} /> : <WalletIcon size={16} />}
                      </span>
                      <span className="truncate text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        {w.name}
                      </span>
                    </div>
                    <div className="mt-3">
                      <p className="tabular-nums truncate text-base font-bold">
                        {formatRupiah(w.balance)}
                      </p>
                      <p className="truncate text-[11px]" style={{ color: w.isFamilyShared ? 'var(--accent)' : 'var(--text-secondary)' }}>
                        {w.isFamilyShared ? 'Dana Keluarga' : WALLET_TYPE_LABELS[w.type]}
                      </p>
                    </div>
                  </Link>
                ))}

                <Link
                  to="/dompet"
                  className="surface-card flex min-w-[108px] shrink-0 flex-col justify-between p-4 transition-opacity hover:opacity-85"
                >
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Semua Dompet
                  </span>
                  <div className="mt-4">
                    <ArrowNarrowRightIcon size={20} />
                  </div>
                </Link>
              </div>
            </section>
          )}

          {/* Clean Rounded Transactions Sheet (Reference Image 1 bottom sheet) */}
          <section aria-label="Transaksi terakhir" className="surface-card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="headline-text">Transaksi</h2>
              <Link
                to="/transaksi"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-semibold"
                style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
              >
                <span>Lihat semua</span>
                <RightChevronIcon size={14} />
              </Link>
            </div>

            {/* Sliding Spring Filter Pills (Video 2 fluid pill highlight) */}
            <div className="mb-4 inline-flex gap-1 rounded-full p-1" style={{ backgroundColor: 'var(--bg-secondary)' }}>
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'expense', label: 'Pengeluaran' },
                  { id: 'income', label: 'Pemasukan' },
                ] as const
              ).map((pill) => {
                const active = trxFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setTrxFilter(pill.id)}
                    className="relative min-h-[36px] rounded-full px-3.5 text-xs font-semibold transition-colors"
                    style={{
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="home-trx-filter-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full"
                        style={{ backgroundColor: 'var(--bg-obsidian)' }}
                      />
                    )}
                    <span className="relative z-10">{pill.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Offline Pending Transactions Queue Preview */}
            {pendingTransactions.length > 0 && (
              <div className="mb-3 space-y-2">
                {pendingTransactions.map((p) => (
                  <div
                    key={p.clientId}
                    className="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3"
                    style={{ backgroundColor: 'var(--warning-soft)' }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/80 dark:bg-black/30"
                        style={{ color: 'var(--warning)' }}
                      >
                        <ClockIcon size={18} />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{p.categoryName}</p>
                        <p className="truncate text-xs" style={{ color: 'var(--warning)' }}>
                          Menunggu sinkron · {p.walletName}
                        </p>
                      </div>
                    </div>
                    <span className="tabular-nums shrink-0 text-sm font-semibold">
                      {p.kind === 'income' ? '+' : '-'}
                      {formatRupiah(p.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {filteredRecent.length === 0 ? (
              <EmptyState
                title={
                  trxFilter === 'all'
                    ? 'Belum ada transaksi tercatat'
                    : `Belum ada ${trxFilter === 'income' ? 'pemasukan' : 'pengeluaran'} terbaru`
                }
                description="Catat transaksi pertama Anda lewat tombol tambah di atas atau pindai foto struk."
                actionLabel="Catat Transaksi"
                onAction={() => openQuickAdd(trxFilter === 'income' ? 'income' : 'expense')}
              />
            ) : (
              <ul>
                {filteredRecent.map((trx, idx) => (
                  <li
                    key={trx.id}
                    className={idx < filteredRecent.length - 1 ? 'hairline-b' : ''}
                  >
                    <Link
                      to={`/transaksi?highlight=${trx.id}`}
                      className="flex min-h-[62px] items-center justify-between gap-3 py-3 transition-opacity hover:opacity-80"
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
                          <p className="truncate text-[15px] font-semibold">{trx.category.name}</p>
                          <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {trx.wallet.name}
                            {trx.wallet.isFamilyShared ? ' · Dana Keluarga' : ''}
                            {trx.recordedBy && !trx.recordedBy.isSelf
                              ? ` · oleh ${trx.recordedBy.displayName}`
                              : ''}{' '}
                            · {formatShortDate(trx.occurredOn)}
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
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Interactive Half-Sheet Peek -> Pull Up to Expand Full Page */}
          <PeekExpandSheet
            open={peekCard === 'budget'}
            onClose={() => setPeekCard(null)}
            onExpandToPage={() => navigate('/anggaran')}
            title="Anggaran Bulanan"
            subtitle={periodLabel}
            actionLabel="Buka Halaman Anggaran"
          >
            <div className="space-y-3 py-1">
              {data.budgetSummary.hasBudget && data.budgetSummary.percentage !== null ? (
                <>
                  <div className="surface-tile p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Pemakaian Anggaran
                      </span>
                      <span className="tabular-nums text-2xl font-extrabold">
                        {data.budgetSummary.percentage}%
                      </span>
                    </div>
                    <div
                      className="mt-3 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-canvas)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, data.budgetSummary.percentage)}%`,
                          backgroundColor:
                            data.budgetSummary.status === 'exceeded'
                              ? 'var(--expense)'
                              : data.budgetSummary.status === 'warning'
                                ? 'var(--warning)'
                                : 'var(--accent)',
                        }}
                      />
                    </div>
                    <p className="mt-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {data.budgetSummary.exceededCount > 0
                        ? `${data.budgetSummary.exceededCount} kategori melewati batas anggaran.`
                        : data.budgetSummary.warningCount > 0
                          ? `${data.budgetSummary.warningCount} kategori mendekati batas peringatan.`
                          : 'Seluruh kategori masih berada dalam batas aman.'}
                    </p>
                  </div>
                  <div className="surface-tile flex items-center justify-between p-3.5 text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Pengeluaran Periode Ini</span>
                    <strong className="tabular-nums">{formatRupiah(data.periodExpense)}</strong>
                  </div>
                </>
              ) : (
                <div className="surface-tile space-y-2 p-4">
                  <p className="text-sm font-bold">Belum ada batas anggaran</p>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Tetapkan batas total bulanan atau per kategori agar pengeluaran tetap terkendali.
                    Pengeluaran tercatat periode ini: <strong className="tabular-nums">{formatRupiah(data.periodExpense)}</strong>.
                  </p>
                </div>
              )}
            </div>
          </PeekExpandSheet>

          <PeekExpandSheet
            open={peekCard === 'cashflow'}
            onClose={() => setPeekCard(null)}
            onExpandToPage={() => navigate('/laporan')}
            title="Arus Kas Bersih"
            subtitle={periodLabel}
            accent
            actionLabel="Buka Laporan Lengkap"
          >
            <div className="space-y-3 py-1">
              <div className="glass-accent-card p-4">
                <span className="text-xs font-medium text-white/80">Selisih Bersih Periode Ini</span>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-white">
                  {data.periodIncome - data.periodExpense >= 0 ? '+' : ''}
                  {formatRupiah(data.periodIncome - data.periodExpense)}
                </p>
                <p className="mt-1 text-xs text-white/85">
                  {data.periodIncome > 0
                    ? `Rasio tabungan: ${Math.round(((data.periodIncome - data.periodExpense) / data.periodIncome) * 100)}% dari pemasukan`
                    : 'Belum ada pemasukan tercatat pada periode ini.'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="surface-tile p-3.5">
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Pemasukan</span>
                  <p className="tabular-nums mt-1 text-sm font-bold" style={{ color: 'var(--income)' }}>
                    +{formatRupiah(data.periodIncome)}
                  </p>
                </div>
                <div className="surface-tile p-3.5">
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Pengeluaran</span>
                  <p className="tabular-nums mt-1 text-sm font-bold" style={{ color: 'var(--expense)' }}>
                    -{formatRupiah(data.periodExpense)}
                  </p>
                </div>
              </div>
            </div>
          </PeekExpandSheet>

          <PeekExpandSheet
            open={peekCard === 'goal'}
            onClose={() => setPeekCard(null)}
            onExpandToPage={() => navigate('/target')}
            title="Target Keuangan"
            subtitle={data.primaryGoal ? data.primaryGoal.name : 'Tabungan & Rencana KPR'}
            actionLabel="Buka Target Keuangan"
          >
            <div className="space-y-3 py-1">
              {data.primaryGoal ? (
                <>
                  <div className="surface-tile p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-bold">{data.primaryGoal.name}</span>
                      <span className="tabular-nums text-xl font-extrabold" style={{ color: 'var(--accent)' }}>
                        {data.primaryGoal.progressPercentage}%
                      </span>
                    </div>
                    <div
                      className="mt-3 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-canvas)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, data.primaryGoal.progressPercentage)}%`,
                          backgroundColor: 'var(--accent)',
                        }}
                      />
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                      <span className="tabular-nums">Terkumpul {formatRupiah(data.primaryGoal.savedAmount)}</span>
                      <span className="tabular-nums">Target {formatRupiah(data.primaryGoal.targetAmount)}</span>
                    </div>
                  </div>
                  <div className="surface-tile flex items-center justify-between p-3.5 text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>Total Semua Target Aktif</span>
                    <strong className="tabular-nums">{formatRupiah(data.goalsTotalSaved)}</strong>
                  </div>
                </>
              ) : (
                <div className="surface-tile space-y-2 p-4">
                  <p className="text-sm font-bold">Belum ada target keuangan aktif</p>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Buat target Dana Darurat, Tabungan Umum, atau Pembelian Rumah lengkap dengan simulasi cicilan KPR.
                  </p>
                </div>
              )}
            </div>
          </PeekExpandSheet>

          <PeekExpandSheet
            open={peekCard === 'health'}
            onClose={() => setPeekCard(null)}
            onExpandToPage={() => navigate('/laporan?tab=health')}
            title="Kesehatan Keuangan"
            subtitle="Evaluasi 4 indikator deterministik"
            actionLabel="Buka Skor Kesehatan"
          >
            <div className="space-y-3 py-1">
              {data.financialHealth.insufficientData || data.financialHealth.score === null ? (
                <div className="surface-tile space-y-2 p-4">
                  <p className="text-sm font-bold">Data belum cukup untuk menghitung skor</p>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Catat transaksi rutin minimal selama 1 bulan agar sistem dapat mengevaluasi rasio tabungan, kecukupan dana darurat, rasio cicilan utang, dan kepatuhan anggaran.
                  </p>
                </div>
              ) : (
                <div className="surface-tile p-4 text-center">
                  <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Skor Saat Ini
                  </span>
                  <p className="tabular-nums mt-1 text-4xl font-extrabold">
                    {data.financialHealth.score}
                    <span className="text-base font-semibold opacity-55"> / 100</span>
                  </p>
                  <p className="mt-1 text-sm font-bold" style={{ color: 'var(--income)' }}>
                    {data.financialHealth.label}
                  </p>
                </div>
              )}
              <div className="surface-tile flex items-center justify-between p-3.5 text-sm">
                <span style={{ color: 'var(--text-secondary)' }}>Dana Likuid Tersedia</span>
                <strong className="tabular-nums">{formatRupiah(data.totalLiquidBalance)}</strong>
              </div>
            </div>
          </PeekExpandSheet>
        </>
      ) : null}
    </div>
  );
}
