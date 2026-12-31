import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useBack } from '../../hooks/useBack';
import { restorePreviousFocus, useFocusTrap } from '../../hooks/useFocusTrap';
import { IconButton } from './Button';
import { ScrollCue } from './ScrollCue';

export interface SheetProps {
  title: ReactNode;
  /** Accessible name of the close button. */
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling body (actions). */
  footer?: ReactNode;
  /** Default true. false: no backdrop and no focus trap; the game stays visible and clickable (chat, notebook). */
  modal?: boolean;
  /** Small engraved mark in the header (existing art), one per drawer. */
  motif?: ReactNode;
  /** true: lighter backdrop, for a sheet that is itself about looking (wardrobe). */
  light?: boolean;
  'data-testid'?: string;
}

// A sideways phone (and a desktop) has a drawer's X right over the HUD's menu button: the second tap of a double tap
// lands there.
let shutAt = -Infinity;
export const justShutByTap = (): boolean => performance.now() - shutAt < 500;

/** Slide-out without asking every opener to delay its unmount: leave an inert copy behind and animate that. */
function useLeaveAnimation(rootRef: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return () => {
      if (!root.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const ghost = root.cloneNode(true) as HTMLDivElement;
      // A cloned canvas is empty: copy the last frame now, before the owner of the canvas tears it down.
      const canvases = root.querySelectorAll('canvas');
      ghost.querySelectorAll('canvas').forEach((copy, i) => copy.getContext('2d')?.drawImage(canvases[i], 0, 0));
      const phase = root.closest<HTMLElement>('[data-phase]')?.dataset.phase;
      const scrolled = root.querySelector('.sheet-body')?.scrollTop ?? 0;
      const parent = root.parentElement;
      queueMicrotask(() => {
        if (root.isConnected) return; // StrictMode re-run, not a close
        ghost.querySelectorAll('[data-testid], [id]').forEach((el) => (el.removeAttribute('data-testid'), el.removeAttribute('id')));
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        if (phase) ghost.dataset.phase = phase;
        ghost.style.pointerEvents = 'none';
        ghost.style.zIndex = '49'; // under a sheet that replaces this one
        (parent?.isConnected ? parent : document.body).appendChild(ghost);
        const body = ghost.querySelector('.sheet-body');
        if (body) body.scrollTop = scrolled;
        const panel = ghost.firstElementChild as HTMLElement;
        const timing: KeyframeAnimationOptions = { duration: 180, easing: 'cubic-bezier(.3,0,.1,1)', fill: 'forwards' };
        panel.style.animation = 'none';
        panel.animate({ transform: window.matchMedia('(min-width: 640px)').matches ? 'translateX(100%)' : 'translateY(100%)' }, timing);
        ghost.animate({ backgroundColor: 'transparent' }, timing).onfinish = () => ghost.remove();
      });
    };
  }, [rootRef]);
}

/**
 * Sheet: slides up from the bottom on phones, drawer on the right from 640px.
 * Mount it only while open. Header and footer stay put; the body scrolls, so it survives a virtual keyboard.
 */
export function Sheet({ title, closeLabel, onClose, children, footer, modal = true, motif, light, 'data-testid': testId }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useLeaveAnimation(rootRef);
  const titleId = useId();
  useFocusTrap(modal, ref);
  useBack(true, onClose);

  // A button that disables itself under the finger (stepper at its limit) drops focus to the body, where the
  // dialog's own key handler never hears Escape.
  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.activeElement !== document.body) return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [modal, onClose]);

  // Non-modal: take focus on open, hand it back to the opener unless the player has moved elsewhere.
  useEffect(() => {
    if (modal) return;
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.focus();
    return () => {
      const active = document.activeElement;
      if (!active || active === document.body || el?.contains(active)) restorePreviousFocus(opener);
    };
  }, [modal]);

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end ${modal ? `${light ? 'bg-bg/40' : 'bg-bg/[.78]'} pointer-events-auto` : 'pointer-events-none'}`}
      onClick={modal ? onClose : undefined}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal={modal || undefined}
        tabIndex={-1}
        aria-labelledby={titleId}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation(); // the page-level Escape handler must not also fire
          onClose();
        }}
        className="ui-panel ui-sheet pointer-events-auto flex flex-col w-full max-h-[88dvh] [@media(max-height:500px)]:max-h-dvh animate-sheet-up sm:w-[26rem] sm:[@media(max-height:500px)]:w-[clamp(20rem,100vw-484px,26rem)] sm:max-h-dvh sm:h-full sm:animate-sheet-left"
      >
        <header className="shrink-0 flex items-center gap-2 mx-1 px-2 pb-1 border-b-4 border-double border-accent/70 pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))]">
          {motif && (
            <span aria-hidden className="shrink-0 w-11 h-11 grid place-items-center rounded-cut bg-bg border-2 border-ink outline outline-1 -outline-offset-4 outline-accent/70 [@media(max-height:500px)]:w-9 [@media(max-height:500px)]:h-9 [&>svg]:w-8 [&>svg]:h-8 [@media(max-height:500px)]:[&>svg]:w-6 [@media(max-height:500px)]:[&>svg]:h-6">
              {motif}
            </span>
          )}
          <h2 id={titleId} className="flex-1 min-w-0 text-name text-accent [@media(max-height:320px)]:text-lead">
            {title}
          </h2>
          <IconButton label={closeLabel} onClick={() => ((shutAt = performance.now()), onClose())}>
            <X className="w-5 h-5" aria-hidden />
          </IconButton>
        </header>
        <ScrollCue className={`sheet-body overscroll-contain mx-1.5 px-2.5 py-2 pr-[max(0.625rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] ${footer ? '' : 'mb-1.5'}`}>
          {children}
        </ScrollCue>
        {footer && <footer className="shrink-0 border-t-2 border-edge mx-1.5 px-2.5 py-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]">{footer}</footer>}
      </div>
    </div>
  );
}
