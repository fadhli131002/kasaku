import React from 'react';
import { motion } from 'motion/react';

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 32,
  mass: 0.75,
};

export const SPRING_MORPH = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 30,
  mass: 0.85,
};

export const SPRING_POPOVER = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 28,
  mass: 0.7,
};

export const SPRING_SHEET = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 34,
  mass: 0.8,
};

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  activeColor?: string;
}

interface SegmentedControlProps<T extends string> {
  layoutId: string;
  ariaLabel: string;
  value: T;
  onChange: (next: T) => void;
  options: SegmentedOption<T>[];
  variant?: 'surface' | 'obsidian';
  className?: string;
}

/**
 * Fluid spring-sliding segmented pill control inspired by iOS/Pinterest video references.
 */
export function SegmentedControl<T extends string>({
  layoutId,
  ariaLabel,
  value,
  onChange,
  options,
  variant = 'obsidian',
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative grid gap-1 rounded-2xl border p-1 ${className}`}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        backgroundColor: 'var(--bg-secondary)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className="relative z-10 min-h-[40px] truncate rounded-xl px-1.5 text-xs font-semibold transition-colors sm:px-2 sm:text-sm"
            style={{
              color: active
                ? variant === 'obsidian'
                  ? 'var(--text-primary)'
                  : (opt.activeColor ?? 'var(--text-primary)')
                : 'var(--text-secondary)',
            }}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_SNAPPY}
                className="glass-segment-active absolute inset-0 -z-10 rounded-xl"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
