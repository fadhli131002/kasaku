import React from 'react';
import { RefreshIcon, TriangleAlertIcon } from './icons';

export function LoadingState({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="surface-card flex flex-col items-center justify-center gap-3 px-6 py-10 text-center"
    >
      <div
        className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent"
        style={{ color: 'var(--accent)' }}
        aria-hidden="true"
      />
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </p>
    </div>
  );
}

export function ErrorState({
  title = 'Gagal memuat data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="surface-card flex flex-col items-center gap-3 px-6 py-8 text-center"
    >
      <div
        className="flex h-11 w-11 items-center justify-center rounded-full"
        style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
      >
        <TriangleAlertIcon size={20} />
      </div>
      <div className="space-y-1">
        <h2 className="headline-text">{title}</h2>
        <p className="max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
          {message}
        </p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="btn-secondary mt-1 inline-flex items-center gap-2 px-4 text-sm"
        >
          <RefreshIcon size={16} />
          <span>Coba Lagi</span>
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="surface-card flex flex-col items-center gap-3 px-6 py-10 text-center">
      {icon && (
        <div
          className="flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
        >
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <h2 className="headline-text">{title}</h2>
        <p className="max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
      </div>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="btn-primary mt-1 px-5 text-sm">
          {actionLabel}
        </button>
      )}
    </div>
  );
}
