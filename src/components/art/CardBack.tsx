import React from 'react';
import { backMarkup } from './back.ts';

/** The one card back (whole card, 3:5): static, no role, no faction. Pass `label` for screen readers. */
export const CardBack: React.FC<{ className?: string; label?: string }> = ({ className, label }) => (
  <svg
    viewBox="0 0 300 500"
    className={className}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    dangerouslySetInnerHTML={{ __html: backMarkup }}
  />
);
