import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { verifyPinLock } from '../lib/pin';
import { DeleteKeyIcon, LockIcon } from './icons';

export function PinLockOverlay() {
  const { user, isPinLocked, unlockPin, logout } = useAuth();
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const handleDigit = async (digit: string) => {
    if (!user || verifying || digits.length >= 6) return;
    setError(null);
    const next = digits + digit;
    setDigits(next);

    if (next.length === 6) {
      setVerifying(true);
      const ok = await verifyPinLock(user.id, next);
      setVerifying(false);
      if (ok) {
        setDigits('');
        unlockPin();
      } else {
        setError('PIN tidak sesuai. Coba lagi.');
        setDigits('');
      }
    }
  };

  const handleBackspace = () => {
    if (verifying) return;
    setError(null);
    setDigits((prev) => prev.slice(0, -1));
  };

  useEffect(() => {
    if (!isPinLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        void handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isPinLocked || !user) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center px-6 py-8"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Kunci Aplikasi"
    >
      <div className="flex w-full max-w-xs flex-col items-center text-center">
        <div
          className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white"
          style={{ backgroundColor: 'var(--bg-obsidian)' }}
        >
          <LockIcon size={26} />
        </div>
        <h1 className="title-text">Masukkan PIN</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Aplikasi terkunci untuk {user.displayName}
        </p>

        <div className="mt-6 flex items-center gap-3.5" aria-label={`${digits.length} dari 6 digit terisi`}>
          {Array.from({ length: 6 }).map((_, idx) => (
            <span
              key={idx}
              className="h-3.5 w-3.5 rounded-full transition-colors"
              style={{
                backgroundColor: idx < digits.length ? 'var(--accent)' : 'transparent',
                border: `1.5px solid ${idx < digits.length ? 'var(--accent)' : 'var(--border-strong)'}`,
              }}
            />
          ))}
        </div>

        <div className="mt-3 min-h-[20px]">
          {error && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 grid w-full grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => void handleDigit(n)}
              className="surface-card tabular-nums flex h-14 items-center justify-center text-xl font-semibold transition-transform active:scale-95"
            >
              {n}
            </button>
          ))}
          <div />
          <button
            type="button"
            onClick={() => void handleDigit('0')}
            className="surface-card tabular-nums flex h-14 items-center justify-center text-xl font-semibold transition-transform active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Hapus satu angka"
            className="surface-card flex h-14 items-center justify-center transition-transform active:scale-95"
          >
            <DeleteKeyIcon size={20} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => void logout({ clearPin: true })}
          className="mt-7 min-h-[44px] px-4 text-sm font-medium"
          style={{ color: 'var(--accent)' }}
        >
          Lupa PIN? Keluar & Login Ulang
        </button>
      </div>
    </div>
  );
}
