import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { formatShortDate, getTodayWib } from '../lib/format';
import { SPRING_POPOVER, SPRING_SHEET, SPRING_SNAPPY } from './MotionPrimitives';
import { ArrowNarrowLeftIcon, ArrowNarrowRightIcon, ClockIcon, XIcon } from './icons';

interface DatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const WEEKDAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function toIsoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseIso(val: string): { y: number; m: number; d: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return null;
  const [y, m, d] = val.split('-').map(Number);
  return { y, m, d };
}

function getYesterdayWib(): string {
  const today = parseIso(getTodayWib())!;
  const dt = new Date(Date.UTC(today.y, today.m - 1, today.d - 1));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder = 'Pilih tanggal',
  allowClear = false,
  disabled = false,
  className = '',
  style,
}: DatePickerProps) {
  const todayIso = getTodayWib();
  const initialRef = parseIso(value) ?? parseIso(todayIso)!;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialRef.y);
  const [viewMonth, setViewMonth] = useState(initialRef.m); // 1..12
  const [mode, setMode] = useState<'days' | 'months'>('days');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const p = parseIso(value) ?? parseIso(todayIso)!;
    setViewYear(p.y);
    setViewMonth(p.m);
    setMode('days');
    setIsMobile(window.innerWidth < 640);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, value, todayIso]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    const prevMonthDays = new Date(Date.UTC(viewYear, viewMonth - 1, 0)).getUTCDate();

    const cells: Array<{ iso: string; day: number; inCurrentMonth: boolean }> = [];

    // Leading days from previous month
    const prevDate = new Date(Date.UTC(viewYear, viewMonth - 2, 1));
    const py = prevDate.getUTCFullYear();
    const pm = prevDate.getUTCMonth() + 1;
    for (let i = firstWeekday - 1; i >= 0; i--) {
      const day = prevMonthDays - i;
      cells.push({ iso: toIsoDate(py, pm, day), day, inCurrentMonth: false });
    }

    // Days in current month
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIsoDate(viewYear, viewMonth, d), day: d, inCurrentMonth: true });
    }

    // Trailing days from next month to fill 42 cells (6 rows) cleanly
    const nextDate = new Date(Date.UTC(viewYear, viewMonth, 1));
    const ny = nextDate.getUTCFullYear();
    const nm = nextDate.getUTCMonth() + 1;
    let nextDay = 1;
    while (cells.length < 42) {
      cells.push({ iso: toIsoDate(ny, nm, nextDay), day: nextDay, inCurrentMonth: false });
      nextDay++;
    }

    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth - 1 + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth() + 1);
  };

  const selectDate = (iso: string) => {
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const calendarBody = (
    <div className="p-4">
      {/* Header Month/Year Bar */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => (mode === 'days' ? shiftMonth(-1) : setViewYear((y) => y - 1))}
          aria-label={mode === 'days' ? 'Bulan sebelumnya' : 'Tahun sebelumnya'}
          className="flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
          style={{ backgroundColor: 'var(--bg-secondary)' }}
        >
          <ArrowNarrowLeftIcon size={17} />
        </button>

        <button
          type="button"
          onClick={() => setMode((m) => (m === 'days' ? 'months' : 'days'))}
          className="rounded-xl px-3 py-2 text-sm font-bold transition-colors hover:opacity-80"
          style={{ backgroundColor: 'var(--bg-secondary)' }}
        >
          {mode === 'days' ? `${MONTHS_ID[viewMonth - 1]} ${viewYear}` : `Pilih Bulan · ${viewYear}`}
        </button>

        <button
          type="button"
          onClick={() => (mode === 'days' ? shiftMonth(1) : setViewYear((y) => y + 1))}
          aria-label={mode === 'days' ? 'Bulan berikutnya' : 'Tahun berikutnya'}
          className="flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
          style={{ backgroundColor: 'var(--bg-secondary)' }}
        >
          <ArrowNarrowRightIcon size={17} />
        </button>
      </div>

      {mode === 'months' ? (
        <div className="grid grid-cols-3 gap-2 py-2">
          {SHORT_MONTHS_ID.map((label, idx) => {
            const mNum = idx + 1;
            const active = mNum === viewMonth;
            return (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setViewMonth(mNum);
                  setMode('days');
                }}
                className="flex h-11 items-center justify-center rounded-xl text-sm font-semibold transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'var(--bg-secondary)',
                  color: active ? '#FFFFFF' : 'var(--text-primary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          {/* Weekday labels */}
          <div className="mb-1.5 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS_ID.map((w) => (
              <span
                key={w}
                className="py-1 text-[11px] font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {w}
              </span>
            ))}
          </div>

          {/* Days grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell) => {
              const isSelected = value === cell.iso;
              const isToday = todayIso === cell.iso;
              return (
                <motion.button
                  key={cell.iso}
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => selectDate(cell.iso)}
                  className="tabular-nums relative flex h-10 items-center justify-center rounded-xl text-sm font-medium transition-colors"
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--accent)'
                      : isToday
                        ? 'var(--accent-soft)'
                        : 'transparent',
                    color: isSelected
                      ? '#FFFFFF'
                      : isToday
                        ? 'var(--accent)'
                        : cell.inCurrentMonth
                          ? 'var(--text-primary)'
                          : 'var(--text-secondary)',
                    opacity: cell.inCurrentMonth || isSelected ? 1 : 0.35,
                    fontWeight: isSelected || isToday ? 700 : 500,
                  }}
                >
                  {cell.day}
                </motion.button>
              );
            })}
          </div>
        </>
      )}

      {/* Quick footer actions */}
      <div className="hairline-t mt-3 flex items-center justify-between gap-2 pt-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => selectDate(todayIso)}
            className="min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            Hari Ini
          </button>
          <button
            type="button"
            onClick={() => selectDate(getYesterdayWib())}
            className="min-h-[36px] rounded-xl px-3 text-xs font-medium transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
          >
            Kemarin
          </button>
        </div>
        {allowClear && value ? (
          <button
            type="button"
            onClick={() => selectDate('')}
            className="min-h-[36px] rounded-xl px-3 text-xs font-semibold"
            style={{ color: 'var(--expense)' }}
          >
            Hapus
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="min-h-[36px] rounded-xl px-3 text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Tutup
          </button>
        )}
      </div>
    </div>
  );

  const portal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {open && (
              <div
                className={`fixed inset-0 z-[75] flex justify-center ${
                  isMobile ? 'items-end' : 'items-center p-4'
                }`}
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
                  onClick={() => setOpen(false)}
                  aria-hidden="true"
                />

                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Pilih tanggal"
                  initial={
                    isMobile
                      ? { y: '100%' }
                      : { opacity: 0, scale: 0.92, y: 12, filter: 'blur(4px)' }
                  }
                  animate={
                    isMobile
                      ? { y: 0 }
                      : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
                  }
                  exit={
                    isMobile
                      ? { y: '100%' }
                      : { opacity: 0, scale: 0.94, y: 8, filter: 'blur(3px)' }
                  }
                  transition={isMobile ? SPRING_SHEET : SPRING_POPOVER}
                  className={
                    isMobile
                      ? 'glass-sheet pb-safe relative z-10 w-full max-w-md rounded-t-[28px]'
                      : 'glass-sheet relative z-10 w-full max-w-[344px] rounded-[26px]'
                  }
                >
                  {isMobile && (
                    <div className="flex justify-center pt-2.5">
                      <span
                        className="h-1 w-10 rounded-full opacity-30"
                        style={{ backgroundColor: 'var(--text-secondary)' }}
                      />
                    </div>
                  )}
                  {calendarBody}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <>
      <div className="relative">
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => !disabled && setOpen(true)}
          className={`input-field flex items-center justify-between gap-2 text-left ${
            allowClear && value ? 'pr-10' : ''
          } ${className}`.trim()}
          style={style}
        >
          <span
            className="tabular-nums truncate text-sm font-medium"
            style={{ color: value ? 'var(--text-primary)' : 'var(--text-secondary)' }}
          >
            {value ? formatShortDate(value) : placeholder}
          </span>
          {!(allowClear && value) && (
            <span className="shrink-0" style={{ color: 'var(--text-secondary)' }}>
              <ClockIcon size={16} />
            </span>
          )}
        </button>

        {allowClear && value && !disabled && (
          <button
            type="button"
            aria-label="Hapus tanggal"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full transition-colors hover:bg-black/10 dark:hover:bg-white/10"
            style={{ color: 'var(--text-secondary)' }}
          >
            <XIcon size={14} />
          </button>
        )}
      </div>
      {portal}
    </>
  );
}
