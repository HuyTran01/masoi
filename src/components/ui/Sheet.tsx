import { useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { IconButton } from './Button';

export interface SheetProps {
  title: ReactNode;
  /** Accessible name of the close button. */
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling body (actions). */
  footer?: ReactNode;
  'data-testid'?: string;
}

/**
 * Modal sheet: slides up from the bottom on phones, drawer on the right from 640px.
 * Mount it only while open. Header and footer stay put; the body scrolls, so it survives a virtual keyboard.
 */
export function Sheet({ title, closeLabel, onClose, children, footer, 'data-testid': testId }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(true, ref);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end bg-ink/75 pointer-events-auto"
      onClick={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation(); // the page-level Escape handler must not also fire
          onClose();
        }}
        className="ui-panel flex flex-col w-full max-h-[88dvh] [@media(max-height:500px)]:max-h-dvh animate-sheet-up sm:w-[26rem] sm:max-h-dvh sm:h-full sm:animate-sheet-left"
      >
        <header className="shrink-0 flex items-center justify-between gap-2 pl-4 pr-2 pt-2 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))]">
          <h2 id={titleId} className="text-name text-accent [@media(max-height:320px)]:text-lead">
            {title}
          </h2>
          <IconButton label={closeLabel} onClick={onClose}>
            <X className="w-5 h-5" aria-hidden />
          </IconButton>
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-2 pr-[max(1rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
        {footer && <footer className="shrink-0 border-t-2 border-edge px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">{footer}</footer>}
      </div>
    </div>
  );
}
