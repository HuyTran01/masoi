import type { HTMLAttributes } from 'react';

/** Lacquer at night, shell paper by day (follows the nearest data-phase). */
export function Panel({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`ui-panel p-3 ${className}`} {...rest} />;
}
