import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { ApiError } from '../lib/api';
import { EyeIcon, EyeOffIcon, WalletIcon } from '../components/icons';

export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Masukkan nama pengguna dan kata sandi Anda.');
      return;
    }

    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Gagal masuk. Periksa koneksi Anda lalu coba lagi.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-7 text-center">
          <div
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white"
            style={{ backgroundColor: 'var(--bg-obsidian)' }}
          >
            <WalletIcon size={26} />
          </div>
          <h1 className="large-title">Kasaku</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Masuk dengan akun yang dibuat oleh Admin Keluarga. Data keuangan tiap anggota bersifat
            pribadi.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="surface-card space-y-4 p-6" noValidate>
          <div>
            <label htmlFor="login-username" className="mb-1.5 block text-sm font-medium">
              Nama Pengguna
            </label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Contoh: admin"
              className="input-field"
              required
            />
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium">
              Kata Sandi
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi"
                className="input-field pr-12"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                className="absolute top-0 right-0 flex h-11 w-11 items-center justify-center"
                style={{ color: 'var(--text-secondary)' }}
              >
                {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
              </button>
            </div>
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
            {submitting ? 'Memeriksa akun...' : 'Masuk'}
          </button>
        </form>
      </div>
    </main>
  );
}
