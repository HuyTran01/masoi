import React from 'react';
import { logoCompact, logoWide } from './logo.ts';

/** "MA SÓI" wordmark. `compact` stacks the two words. */
export const Logo: React.FC<{ className?: string; compact?: boolean }> = ({ className, compact }) => {
  const art = compact ? logoCompact : logoWide;
  return (
    <svg
      viewBox={art.viewBox}
      className={className}
      role="img"
      aria-label="Ma Sói"
      dangerouslySetInnerHTML={{ __html: art.markup }}
    />
  );
};
