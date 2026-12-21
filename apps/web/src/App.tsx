import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { AppShell } from './components/AppShell';
import { LoadingState } from './components/EmptyState';
import { PinLockOverlay } from './components/PinLockOverlay';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { BudgetsPage } from './pages/BudgetsPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { DebtsPage } from './pages/DebtsPage';
import { FamilyMonitorPage } from './pages/FamilyMonitorPage';
import { ForceChangePasswordPage } from './pages/ForceChangePasswordPage';
import { GoalsPage } from './pages/GoalsPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MorePage } from './pages/MorePage';
import { NotificationsPage } from './pages/NotificationsPage';
import { RecurringPage } from './pages/RecurringPage';
import { ScanReceiptPage } from './pages/ScanReceiptPage';
import { SettingsPage } from './pages/SettingsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { WalletsPage } from './pages/WalletsPage';

const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);

export function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className="h-7 w-7 animate-spin rounded-full border-2 border-current border-t-transparent"
            style={{ color: 'var(--accent)' }}
            aria-hidden="true"
          />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Memuat Kasaku...
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (user.mustChangePassword) {
    return <ForceChangePasswordPage />;
  }

  return (
    <BrowserRouter>
      <PinLockOverlay />
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/transaksi" element={<TransactionsPage />} />
          <Route
            path="/laporan"
            element={
              <Suspense fallback={<LoadingState label="Memuat halaman laporan..." />}>
                <ReportsPage />
              </Suspense>
            }
          />
          <Route path="/lainnya" element={<MorePage />} />
          <Route path="/dompet" element={<WalletsPage />} />
          <Route path="/anggaran" element={<BudgetsPage />} />
          <Route path="/target" element={<GoalsPage />} />
          <Route path="/utang" element={<DebtsPage />} />
          <Route path="/berulang" element={<RecurringPage />} />
          <Route path="/notifikasi" element={<NotificationsPage />} />
          <Route path="/pindai-struk" element={<ScanReceiptPage />} />
          <Route path="/kategori" element={<CategoriesPage />} />
          <Route path="/keluarga" element={<FamilyMonitorPage />} />
          <Route path="/pengaturan" element={<SettingsPage />} />
          {user.role === 'admin' && <Route path="/admin/anggota" element={<AdminUsersPage />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
