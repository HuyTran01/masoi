import type { ReactNode } from 'react';

/** Full-screen HUD layout: top bar, action column, thumbstick and seat dock stack inside it. */
export function HudFrame({ reserveBadge, children }: { reserveBadge: boolean; children: ReactNode }) {
  return (
    <div className={`fixed-safe z-20 pointer-events-none flex flex-col justify-between p-1.5 ${reserveBadge ? 'pb-[72px]' : ''} sm:p-3`}>
      {children}
    </div>
  );
}

/** Top-center column that holds the single-focus action console and the floating pills. */
export function ActionColumn({ isNotebookOpen, children }: { isNotebookOpen: boolean; children: ReactNode }) {
  return (
    <div
      data-tour-id="action-console"
      className={`mb-auto mt-1 max-w-lg md:max-w-2xl w-full flex flex-col items-center gap-1 ${isNotebookOpen ? 'mx-auto lg:ml-2 lg:mr-auto' : 'mx-auto'}`}
    >
      {children}
    </div>
  );
}
