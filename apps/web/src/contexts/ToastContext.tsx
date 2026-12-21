import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { XIcon } from '../components/icons';

interface ToastOptions {
  message: string;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
  tone?: 'default' | 'error';
}

interface ActiveToast extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  dismissToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const timerRef = useRef<number | null>(null);
  const counterRef = useRef(0);

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((options: ToastOptions) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
    }
    const id = ++counterRef.current;
    const duration = options.durationMs ?? (options.onAction ? 10000 : 4000);
    setToast({ ...options, id });
    timerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  const handleAction = async () => {
    if (!toast?.onAction) return;
    const fn = toast.onAction;
    dismissToast();
    await fn();
  };

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-24 z-[80] mx-auto max-w-md md:bottom-6 md:left-auto md:right-6"
        >
          <div
            className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-white"
            style={{
              backgroundColor: toast.tone === 'error' ? '#B91C1C' : '#141418',
              boxShadow: 'var(--shadow-toast)',
              border: '1px solid rgba(255,255,255,0.14)',
            }}
          >
            <span className="leading-snug">{toast.message}</span>
            <div className="flex shrink-0 items-center gap-1">
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={handleAction}
                  className="min-h-[36px] rounded-lg px-2.5 py-1 text-sm font-semibold text-[#60B0FF] hover:bg-white/10"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={dismissToast}
                aria-label="Tutup notifikasi"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
              >
                <XIcon size={16} />
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast harus digunakan di dalam ToastProvider');
  return ctx;
}
