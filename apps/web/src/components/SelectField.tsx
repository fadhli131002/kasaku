import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { SPRING_POPOVER, SPRING_SHEET, SPRING_SNAPPY } from './MotionPrimitives';
import { CheckedIcon, DownChevronIcon, XIcon } from './icons';

export interface SelectOption {
  value: string;
  label: string;
  meta?: string;
  disabled?: boolean;
}

interface SelectFieldProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  placeholder = 'Pilih opsi',
  disabled = false,
  className = '',
  style,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; openUp: boolean } | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const computePosition = () => {
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile || !triggerRef.current) return;

    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estMenuH = Math.min(288, options.length * 46 + 16);
    const openUp = spaceBelow < estMenuH + 16 && rect.top > estMenuH + 16;

    setCoords({
      top: openUp ? rect.top - 8 : rect.bottom + 8,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 220) - 12)),
      width: Math.max(rect.width, 220),
      openUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    computePosition();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onResizeOrScroll = () => computePosition();

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, options.length]);

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const renderOptions = () => (
    <div
      role="listbox"
      id={listboxId}
      className="sleek-scroll max-h-[55vh] overflow-y-auto p-1.5 sm:max-h-64"
    >
      {options.length === 0 ? (
        <p className="px-3 py-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Tidak ada pilihan tersedia
        </p>
      ) : (
        options.map((opt) => {
          const isSelected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={isSelected}
              disabled={opt.disabled}
              onClick={() => handleSelect(opt)}
              className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors disabled:opacity-40"
              style={{
                backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
              }}
            >
              <div className="min-w-0 flex-1">
                <span className={`block truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                  {opt.label}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {opt.meta && (
                  <span
                    className="tabular-nums text-xs font-medium"
                    style={{ color: isSelected ? 'var(--accent)' : 'var(--text-secondary)' }}
                  >
                    {opt.meta}
                  </span>
                )}
                {isSelected && <CheckedIcon size={16} color="var(--accent)" />}
              </div>
            </button>
          );
        })
      )}
    </div>
  );

  const portal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {open &&
              (isMobile ? (
                <div className="fixed inset-0 z-[75] flex items-end justify-center">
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
                    ref={menuRef}
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={SPRING_SHEET}
                    className="glass-sheet pb-safe relative z-10 w-full max-w-lg rounded-t-[28px]"
                  >
                    <div className="flex justify-center pt-2.5 pb-1">
                      <span
                        className="h-1 w-10 rounded-full opacity-30"
                        style={{ backgroundColor: 'var(--text-secondary)' }}
                      />
                    </div>
                    <div className="hairline-b flex items-center justify-between px-4 pb-2.5">
                      <span className="text-sm font-bold">{label || placeholder}</span>
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        aria-label="Tutup pilihan"
                        className="flex h-9 w-9 items-center justify-center rounded-full"
                        style={{ backgroundColor: 'var(--bg-secondary)' }}
                      >
                        <XIcon size={16} />
                      </button>
                    </div>
                    {renderOptions()}
                  </motion.div>
                </div>
              ) : (
                coords && (
                  <motion.div
                    ref={menuRef}
                    initial={{
                      opacity: 0,
                      scale: 0.94,
                      y: coords.openUp ? 6 : -6,
                      filter: 'blur(4px)',
                    }}
                    animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
                    exit={{
                      opacity: 0,
                      scale: 0.96,
                      y: coords.openUp ? 4 : -4,
                      filter: 'blur(3px)',
                    }}
                    transition={SPRING_POPOVER}
                    style={{
                      position: 'fixed',
                      top: coords.openUp ? undefined : coords.top,
                      bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
                      left: coords.left,
                      width: coords.width,
                      transformOrigin: coords.openUp ? 'bottom center' : 'top center',
                      zIndex: 75,
                    }}
                    className="glass-sheet overflow-hidden rounded-[22px]"
                  >
                    {renderOptions()}
                  </motion.div>
                )
              ))}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`input-field flex items-center justify-between gap-2 text-left ${className}`.trim()}
        style={style}
      >
        <span
          className="truncate text-sm font-medium"
          style={{ color: selected ? 'var(--text-primary)' : 'var(--text-secondary)' }}
        >
          {selected ? (
            <span className="flex items-center gap-2">
              <span className="truncate">{selected.label}</span>
              {selected.meta && (
                <span
                  className="tabular-nums hidden text-xs font-normal sm:inline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  ({selected.meta})
                </span>
              )}
            </span>
          ) : (
            placeholder
          )}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={SPRING_SNAPPY}
          className="inline-flex shrink-0"
          style={{ color: 'var(--text-secondary)' }}
        >
          <DownChevronIcon size={16} />
        </motion.span>
      </button>
      {portal}
    </>
  );
}
