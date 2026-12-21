import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  CameraIcon,
  ChartBarIcon,
  ChartPieIcon,
  ClockIcon,
  FilledBellIcon,
  GearIcon,
  HandHeartIcon,
  HomeIcon,
  LayersIcon,
  LayoutDashboardIcon,
  PlusIcon,
  TargetIcon,
  UnorderedListIcon,
  UsersGroupIcon,
  WalletIcon,
} from './icons';
import { apiRequest, NotificationsResponse } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useOffline } from '../contexts/OfflineContext';
import { QuickAddSheet } from './QuickAddSheet';
import { SPRING_MORPH, SPRING_SNAPPY } from './MotionPrimitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const PRIMARY_TABS: NavItem[] = [
  { to: '/', label: 'Beranda', icon: HomeIcon },
  { to: '/transaksi', label: 'Transaksi', icon: UnorderedListIcon },
  { to: '/laporan', label: 'Laporan', icon: ChartBarIcon },
];

const DESKTOP_EXTRA_LINKS: NavItem[] = [
  { to: '/dompet', label: 'Dompet', icon: WalletIcon },
  { to: '/anggaran', label: 'Anggaran', icon: ChartPieIcon },
  { to: '/target', label: 'Target Keuangan', icon: TargetIcon },
  { to: '/utang', label: 'Utang & Piutang', icon: HandHeartIcon },
  { to: '/berulang', label: 'Transaksi Berulang', icon: ClockIcon },
  { to: '/pindai-struk', label: 'Pindai Struk', icon: CameraIcon },
  { to: '/notifikasi', label: 'Notifikasi', icon: FilledBellIcon },
  { to: '/kategori', label: 'Kategori', icon: LayersIcon },
  { to: '/pengaturan', label: 'Pengaturan', icon: GearIcon },
];

export function AppShell() {
  const { user } = useAuth();
  const { isOnline, pendingTransactions, pendingReceipts, syncing, syncNow } = useOffline();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickInitialKind, setQuickInitialKind] = useState<'expense' | 'income'>('expense');
  const [dockExpanded, setDockExpanded] = useState(false);

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationsResponse>('/notifications'),
    staleTime: 60_000,
  });
  const unreadNotifs = notifQuery.data?.unreadCount ?? 0;

  // Close morphed dock menu on route change or Escape key
  useEffect(() => {
    setDockExpanded(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!dockExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDockExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dockExpanded]);

  // Handle PWA App Shortcuts (?quick=expense|income|scan) per FR-QCK-06
  useEffect(() => {
    const quick = searchParams.get('quick');
    if (quick === 'scan') {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('quick');
      setSearchParams(nextParams, { replace: true });
      navigate('/pindai-struk');
      return;
    }
    if (quick === 'expense' || quick === 'income') {
      setQuickInitialKind(quick);
      setQuickOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('quick');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, navigate]);

  const openQuickAdd = (kind: 'expense' | 'income' = 'expense') => {
    setDockExpanded(false);
    setQuickInitialKind(kind);
    setQuickOpen(true);
  };

  const totalPending = pendingTransactions.length + pendingReceipts.length;

  const isMoreRouteActive = [
    '/lainnya',
    '/dompet',
    '/anggaran',
    '/target',
    '/utang',
    '/berulang',
    '/notifikasi',
    '/pindai-struk',
    '/kategori',
    '/pengaturan',
    '/admin/anggota',
  ].some((p) => location.pathname.startsWith(p));

  const morphedMenuItems: (NavItem & { badge?: number })[] = [
    { to: '/', label: 'Beranda', icon: HomeIcon },
    { to: '/transaksi', label: 'Transaksi', icon: UnorderedListIcon },
    { to: '/dompet', label: 'Dompet', icon: WalletIcon },
    { to: '/anggaran', label: 'Anggaran', icon: ChartPieIcon },
    { to: '/target', label: 'Target Keuangan', icon: TargetIcon },
    { to: '/utang', label: 'Utang & Piutang', icon: HandHeartIcon },
    { to: '/berulang', label: 'Transaksi Berulang', icon: ClockIcon },
    { to: '/pindai-struk', label: 'Pindai Struk', icon: CameraIcon },
    { to: '/laporan', label: 'Laporan & Kesehatan', icon: ChartBarIcon },
    { to: '/notifikasi', label: 'Notifikasi', icon: FilledBellIcon, badge: unreadNotifs },
    { to: '/pengaturan', label: 'Pengaturan', icon: GearIcon },
    ...(user?.role === 'admin'
      ? [{ to: '/admin/anggota', label: 'Anggota Keluarga', icon: UsersGroupIcon }]
      : []),
  ];

  const allDesktopNav = [
    ...PRIMARY_TABS,
    { to: '/lainnya', label: 'Lainnya', icon: LayoutDashboardIcon },
  ];

  return (
    <div className="flex min-h-[100dvh] w-full flex-col md:flex-row">
      {/* Desktop / Tablet Sidebar with frosted liquid glass */}
      <aside
        aria-label="Navigasi utama"
        className="glass-chrome hairline-r sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col justify-between px-4 py-6 md:flex"
      >
        <div className="space-y-5 overflow-y-auto">
          <div className="flex items-center justify-between px-2">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-2.5 text-left"
            >
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: '#111114' }}
              >
                <WalletIcon size={18} />
              </span>
              <span>
                <span className="block text-[15px] font-bold tracking-tight">Kasaku</span>
                <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {user?.displayName}
                </span>
              </span>
            </button>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => openQuickAdd('expense')}
            className="btn-primary flex w-full items-center justify-center gap-2 px-4 text-sm"
          >
            <PlusIcon size={18} />
            <span>Tambah Transaksi</span>
          </motion.button>

          <nav className="space-y-1">
            {allDesktopNav.map((item) => {
              const Icon = item.icon;
              const active =
                item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className="relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors"
                  style={{ color: active ? '#FFFFFF' : 'var(--text-primary)' }}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-sidebar-active"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-xl"
                      style={{ backgroundColor: 'var(--bg-obsidian)' }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3">
                    <Icon size={19} className="shrink-0" />
                    <span className={active ? 'font-semibold' : ''}>{item.label}</span>
                  </span>
                </NavLink>
              );
            })}
          </nav>

          <div className="hairline-t pt-4">
            <p
              className="mb-2 px-3 text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Kelola
            </p>
            <nav className="space-y-1">
              {DESKTOP_EXTRA_LINKS.map((item) => {
                const Icon = item.icon;
                const active = location.pathname.startsWith(item.to);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className="relative flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors"
                    style={{ color: active ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    {active && (
                      <motion.span
                        layoutId="desktop-sidebar-active"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl"
                        style={{ backgroundColor: 'var(--bg-obsidian)' }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-3">
                      <Icon size={19} className="shrink-0" />
                      <span className={active ? 'font-semibold' : ''}>{item.label}</span>
                    </span>
                    {item.to === '/notifikasi' && unreadNotifs > 0 && (
                      <span
                        className="tabular-nums relative z-10 rounded-full px-2 py-0.5 text-[11px] font-bold text-white"
                        style={{ backgroundColor: active ? 'rgba(255,255,255,0.22)' : 'var(--expense)' }}
                      >
                        {unreadNotifs}
                      </span>
                    )}
                  </NavLink>
                );
              })}
              {user?.role === 'admin' && (() => {
                const active = location.pathname.startsWith('/admin/anggota');
                return (
                  <NavLink
                    to="/admin/anggota"
                    className="relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors"
                    style={{ color: active ? '#FFFFFF' : 'var(--text-primary)' }}
                  >
                    {active && (
                      <motion.span
                        layoutId="desktop-sidebar-active"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl"
                        style={{ backgroundColor: 'var(--bg-obsidian)' }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-3">
                      <UsersGroupIcon size={19} className="shrink-0" />
                      <span className={active ? 'font-semibold' : ''}>Anggota Keluarga</span>
                    </span>
                  </NavLink>
                );
              })()}
            </nav>
          </div>
        </div>

        {/* Real Sync Status Footer */}
        <div className="hairline-t pt-3">
          <button
            type="button"
            onClick={() => void syncNow()}
            disabled={!isOnline || syncing || totalPending === 0}
            className="flex min-h-[38px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: !isOnline
                  ? 'var(--warning)'
                  : totalPending > 0
                    ? 'var(--accent)'
                    : 'var(--income)',
              }}
            />
            <span className="truncate">
              {syncing
                ? 'Menyinkronkan...'
                : !isOnline
                  ? `Offline${totalPending > 0 ? ` (${totalPending} menunggu)` : ''}`
                  : totalPending > 0
                    ? `${totalPending} menunggu sinkron`
                    : 'Tersinkron'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content with subtle spring entrance on route switch */}
      <main className="min-w-0 flex-1 pb-28 md:pb-10">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-4xl px-4 pt-safe md:px-8 md:pt-8"
        >
          <Outlet context={{ openQuickAdd }} />
        </motion.div>
      </main>

      {/* Backdrop when Mobile Morphing Dock is Expanded */}
      <AnimatePresence>
        {dockExpanded && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setDockExpanded(false)}
            className="fixed inset-0 z-30 bg-black/35 md:hidden"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Mobile Morphing Liquid Obsidian Dock + Detached Quick-Add Circle (Pinterest Video 1 & 2) */}
      <nav
        aria-label="Navigasi bawah"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end justify-center gap-2.5 px-4 pb-[max(14px,env(safe-area-inset-bottom))] md:hidden"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {dockExpanded ? (
            /* Expanded Morphed Vertical Menu Card (Video 1: 00:01.000 -> 00:01.250) */
            <motion.div
              key="dock-menu"
              layoutId="mobile-morph-dock"
              transition={SPRING_MORPH}
              role="dialog"
              aria-label="Menu navigasi lengkap"
              className="obsidian-dock pointer-events-auto max-h-[70dvh] w-full max-w-[270px] overflow-y-auto p-2.5 text-[#F5F5F7]"
              style={{ borderRadius: 28 }}
            >
              <motion.ul
                initial={{ opacity: 0, filter: 'blur(6px)' }}
                animate={{ opacity: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, filter: 'blur(4px)' }}
                transition={{ duration: 0.2 }}
                className="space-y-0.5"
              >
                {morphedMenuItems.map((item, idx) => {
                  const Icon = item.icon;
                  const active =
                    item.to === '/'
                      ? location.pathname === '/'
                      : location.pathname.startsWith(item.to);
                  return (
                    <motion.li
                      key={item.to}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...SPRING_SNAPPY, delay: idx * 0.018 }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDockExpanded(false);
                          navigate(item.to);
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-2xl px-3.5 text-left text-[15px] font-medium transition-colors"
                        style={{
                          backgroundColor: active ? 'rgba(255, 255, 255, 0.14)' : 'transparent',
                          color: '#F5F5F7',
                        }}
                      >
                        <span className="flex items-center gap-3">
                          <Icon size={18} />
                          <span>{item.label}</span>
                        </span>
                        {item.badge && item.badge > 0 ? (
                          <span className="tabular-nums rounded-full bg-[#3B9CFF] px-2 py-0.5 text-[11px] font-bold text-white">
                            {item.badge}
                          </span>
                        ) : null}
                      </button>
                    </motion.li>
                  );
                })}
              </motion.ul>
            </motion.div>
          ) : (
            /* Compact Liquid Glass Floating Pill Dock with Curved Specular Lens (Lightwrk style) */
            <motion.div
              key="dock-bar"
              layoutId="mobile-morph-dock"
              transition={SPRING_MORPH}
              className="obsidian-dock pointer-events-auto grid grid-cols-4 items-center gap-0.5 px-1.5 py-1.5"
              style={{ borderRadius: 9999 }}
            >
              {PRIMARY_TABS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.to === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(item.to);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    aria-label={item.label}
                    className="relative flex h-[50px] w-[62px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors"
                    style={{ color: active ? '#FFFFFF' : 'rgba(245, 247, 250, 0.65)' }}
                  >
                    {active && (
                      <motion.span
                        layoutId="mobile-dock-active-pill"
                        transition={SPRING_SNAPPY}
                        className="glass-active-lens absolute inset-0 rounded-full"
                      />
                    )}
                    <span className="relative z-10">
                      <Icon size={18} />
                    </span>
                    <span className="relative z-10 text-[9.5px] font-semibold tracking-tight">
                      {item.label}
                    </span>
                  </NavLink>
                );
              })}

              {/* Morph Expand Trigger (Lainnya / Menu) */}
              <button
                type="button"
                aria-label="Buka menu lainnya"
                aria-expanded={dockExpanded}
                onClick={() => setDockExpanded(true)}
                className="relative flex h-[50px] w-[62px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors"
                style={{
                  color: isMoreRouteActive ? '#FFFFFF' : 'rgba(245, 247, 250, 0.65)',
                }}
              >
                {isMoreRouteActive && (
                  <motion.span
                    layoutId="mobile-dock-active-pill"
                    transition={SPRING_SNAPPY}
                    className="glass-active-lens absolute inset-0 rounded-full"
                  />
                )}
                <span className="relative z-10">
                  <LayoutDashboardIcon size={18} />
                </span>
                <span className="relative z-10 text-[9.5px] font-semibold tracking-tight">
                  Lainnya
                </span>
                {unreadNotifs > 0 && (
                  <span
                    className="absolute top-2 right-3.5 z-20 h-2 w-2 rounded-full bg-[#38B6FF]"
                    aria-hidden="true"
                  />
                )}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Detached Electric Sky-Blue Liquid Glass Quick-Add Orb */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.92 }}
          transition={SPRING_SNAPPY}
          onClick={() => openQuickAdd('expense')}
          aria-label="Tambah transaksi"
          className="glass-orb-primary pointer-events-auto flex h-[58px] w-[58px] shrink-0 items-center justify-center rounded-full text-white"
        >
          <PlusIcon size={24} />
        </motion.button>
      </nav>

      <QuickAddSheet
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        initialKind={quickInitialKind}
      />
    </div>
  );
}
