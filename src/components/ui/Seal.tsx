import type { ReactNode } from 'react';

export interface SealProps {
  /** Seat number or a small icon. */
  children: ReactNode;
  /** Accessible name, e.g. "Seat 3". */
  label?: string;
  size?: number;
  /** Play the stamping animation on mount. */
  stamp?: boolean;
  className?: string;
}

/** Vermilion seal with a hand-cut edge and an ivory inner frame. */
export function Seal({ children, label, size = 28, stamp = false, className = '' }: SealProps) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      className={`relative inline-grid place-items-center shrink-0 -rotate-6 ${stamp ? 'animate-stamp' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="-20 -20 40 40" className="absolute inset-0" aria-hidden>
        <path d="M-19-17L-8-19L6-18L18-19L19-6L18 7L19 18L5 19L-7 18L-18 19L-19 6L-18-7Z" className="fill-son stroke-ink" strokeWidth="2" />
        <rect x="-14.5" y="-14.5" width="29" height="29" fill="none" className="stroke-ivory" strokeWidth="1.6" />
      </svg>
      <span className="relative font-title leading-none text-ivory" style={{ fontSize: size * 0.5 }}>
        {children}
      </span>
    </span>
  );
}
