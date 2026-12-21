import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowNarrowLeftIcon } from './icons';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  backTo?: string;
  action?: React.ReactNode;
}

export function PageHeader({ title, subtitle, backTo, action }: PageHeaderProps) {
  const navigate = useNavigate();
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setCompact(window.scrollY > 44);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <>
      {/* Mobile sticky top bar: always visible when subpage has backTo, or on scroll */}
      {(backTo || compact) && (
        <header
          className={`glass-chrome sticky top-0 z-20 -mx-4 mb-3 flex min-h-[52px] items-center justify-between gap-2 px-4 py-2 transition-all md:hidden ${
            compact ? 'hairline-b' : 'border-transparent'
          }`}
          style={{
            backgroundColor: compact ? undefined : 'transparent',
            backdropFilter: compact ? undefined : 'none',
            WebkitBackdropFilter: compact ? undefined : 'none',
          }}
        >
          <div className="flex min-w-[44px] shrink-0 items-center gap-1">
            {backTo && (
              <button
                type="button"
                onClick={() => navigate(backTo)}
                aria-label="Kembali"
                className="-ml-2 flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                <ArrowNarrowLeftIcon size={17} />
                <span>Kembali</span>
              </button>
            )}
          </div>
          <span
            className={`min-w-0 flex-1 truncate text-center text-[15px] font-bold transition-opacity duration-200 ${
              compact ? 'opacity-100' : 'opacity-0'
            }`}
            aria-hidden={!compact}
          >
            {title}
          </span>
          <div className="min-w-[44px] shrink-0" />
        </header>
      )}

      {/* Responsive page title + action bar: never crushes title on narrow mobile screens */}
      <div className="mb-5 flex flex-col gap-3 pt-1 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          {backTo && (
            <button
              type="button"
              onClick={() => navigate(backTo)}
              className="mb-2 hidden items-center gap-1.5 text-sm font-semibold md:inline-flex"
              style={{ color: 'var(--accent)' }}
            >
              <ArrowNarrowLeftIcon size={16} />
              <span>Kembali</span>
            </button>
          )}
          <h1 className="large-title">{title}</h1>
          {subtitle && (
            <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {action && (
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
            {action}
          </div>
        )}
      </div>
    </>
  );
}
