import type { ButtonHTMLAttributes, ReactNode } from 'react';

const VARIANTS = {
  /** Vermilion, one per screen. */
  primary: 'bg-son text-ivory border-2 border-ink outline outline-1 -outline-offset-[5px] outline-ivory/70 hover:brightness-110',
  secondary: 'bg-surface-2 text-fg border-2 border-edge hover:brightness-110',
  ghost: 'border-2 border-transparent text-inherit underline-offset-4 hover:underline',
  danger: 'border-2 border-danger text-danger hover:bg-danger/10',
} as const;

const BASE =
  'relative inline-flex items-center justify-center gap-2 min-h-touch min-w-touch rounded-cut font-bold cursor-pointer ' +
  'transition-transform active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:active:translate-y-0';

export type ButtonVariant = keyof typeof VARIANTS;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Shows a spinner and blocks clicks. */
  busy?: boolean;
  children: ReactNode;
}

const Spinner = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 animate-spin shrink-0" aria-hidden>
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="38 20" />
  </svg>
);

export function Button({ variant = 'secondary', busy = false, disabled, className = '', type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${BASE} px-4 py-2 text-body ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'aria-label'> {
  /** Required: read by screen readers and shown as the tooltip. */
  label: string;
}

export function IconButton({ label, variant = 'ghost', busy = false, disabled, className = '', type = 'button', children, ...rest }: IconButtonProps) {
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
