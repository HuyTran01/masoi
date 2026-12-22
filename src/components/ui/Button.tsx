import type { ButtonHTMLAttributes, ReactNode } from 'react';

const VARIANTS = {
  /** Vermilion block, at most one per screen. */
  primary: 'ui-seal',
  /** Carved wooden plaque. `aria-pressed` turns it on. */
  secondary: 'ui-plaque',
  ghost: 'ui-link text-inherit',
  danger: 'min-h-touch border-2 border-danger rounded-cut text-danger hover:bg-danger/10',
} as const;

const BASE =
  'relative inline-flex items-center justify-center gap-2 min-w-touch font-bold cursor-pointer transition-transform disabled:cursor-not-allowed';

export type ButtonVariant = keyof typeof VARIANTS;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Shows a spinner and blocks clicks; the label stays. */
  busy?: boolean;
  /** While `disabled`, shown instead of the label: say what is missing ("Chọn một người"). */
  lockedLabel?: ReactNode;
  children: ReactNode;
}

const Spinner = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 animate-spin shrink-0" aria-hidden>
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="38 20" />
  </svg>
);

export function Button({ variant = 'secondary', busy = false, disabled, lockedLabel, className = '', type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${BASE} ${variant === 'primary' ? 'px-6 py-2 text-name' : 'px-4 py-2 text-body'} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {busy && <Spinner />}
      {disabled && !busy && lockedLabel ? lockedLabel : children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'aria-label' | 'lockedLabel'> {
  /** Required: read by screen readers and shown as the tooltip. */
  label: string;
}

/** Square plaque; give the icon 24px and a 2.5px stroke. */
export function IconButton({ label, variant = 'secondary', busy = false, disabled, className = '', type = 'button', children, ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${BASE} shrink-0 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {busy ? <Spinner /> : children}
    </button>
  );
}
