import React from 'react';

interface RupiahInputProps {
  id?: string;
  value: string;
  onChange: (rawNumericString: string) => void;
  placeholder?: string;
  allowNegative?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const numberFormatter = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 0,
});

function formatDisplay(raw: string, allowNegative: boolean): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const isNeg = allowNegative && trimmed.startsWith('-');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return isNeg ? '-' : '';
  const num = Number(digits);
  if (!Number.isFinite(num)) return '';
  return `${isNeg ? '-' : ''}${numberFormatter.format(num)}`;
}

export function RupiahInput({
  id,
  value,
  onChange,
  placeholder = '0',
  allowNegative = false,
  disabled = false,
  className = '',
  style,
}: RupiahInputProps) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value;
    const isNeg = allowNegative && input.trimStart().startsWith('-');
    const digits = input.replace(/[^\d]/g, '').slice(0, 14);
    if (!digits) {
      onChange(isNeg ? '-' : '');
      return;
    }
    const normalized = digits.replace(/^0+(?=\d)/, '');
    onChange(`${isNeg ? '-' : ''}${normalized}`);
  };

  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm font-semibold select-none"
        style={{ color: 'var(--text-secondary)' }}
      >
        Rp
      </span>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        disabled={disabled}
        value={formatDisplay(value, allowNegative)}
        onChange={handleChange}
        placeholder={placeholder}
        className={`input-field tabular-nums pl-11 ${className}`.trim()}
        style={style}
      />
    </div>
  );
}
