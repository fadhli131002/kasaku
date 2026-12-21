import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { ApiError, apiRequest } from '../lib/api';
import { ShieldCheckIcon } from '../components/icons';

export function ForceChangePasswordPage() {
  const { user, refreshUser, logout } = useAuth();
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await refreshUser();
      showToast({ message: 'Kata sandi berhasil diperbarui.' });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Gagal memperbarui kata sandi. Coba lagi.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white"
            style={{ backgroundColor: 'var(--bg-obsidian)' }}
          >
            <ShieldCheckIcon size={26} />
          </div>
          <h1 className="title-text">Ganti Kata Sandi Sementara</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Halo {user?.displayName}. Demi privasi akun Anda, buat kata sandi pribadi sebelum mulai
            menggunakan aplikasi.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="surface-card space-y-4 p-6" noValidate>
          <div>
            <label htmlFor="force-current-pw" className="mb-1.5 block text-sm font-medium">
              Kata Sandi Sementara Saat Ini
            </label>
            <input
              id="force-current-pw"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label htmlFor="force-new-pw" className="mb-1.5 block text-sm font-medium">
              Kata Sandi Baru (minimal 8 karakter)
            </label>
            <input
              id="force-new-pw"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label htmlFor="force-confirm-pw" className="mb-1.5 block text-sm font-medium">
              Ulangi Kata Sandi Baru
            </label>
            <input
              id="force-confirm-pw"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input-field"
              required
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl px-3.5 py-2.5 text-sm font-medium"
              style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
            >
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full text-base">
            {submitting ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="btn-secondary w-full text-sm"
          >
            Keluar
          </button>
        </form>
      </div>
    </main>
  );
}
