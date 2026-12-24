import { useEffect, useRef, type RefObject } from 'react';
import { midTyping } from '../utils/midTyping';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
  );
}

export function restorePreviousFocus(prev: HTMLElement | null): void {
  const restore = () => {
    if (prev && prev.isConnected && typeof prev.focus === 'function') {
      prev.focus();
    }
  };
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(restore);
  } else {
    queueMicrotask(restore);
  }
}

export function trapFocusTab(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  container: HTMLElement,
  active: HTMLElement | null
): void {
  if (e.key !== 'Tab') return;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    e.preventDefault();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey) {
    if (!active || !container.contains(active) || active === first) {
      e.preventDefault();
      last.focus();
    }
  } else {
    if (!active || !container.contains(active) || active === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

type TrapRef = RefObject<HTMLElement | null>;
const openTraps: TrapRef[] = [];

/** Stacked dialogs: the trap holding focus owns Tab, otherwise the most recently opened one. */
export function activeTrap(traps: TrapRef[], active: HTMLElement | null): TrapRef | undefined {
  // ponytail: "newest wins" assumes a later dialog renders on top; move to <dialog>.showModal() if that stops holding.
  return [...traps].reverse().find((t) => t.current?.contains(active)) ?? traps[traps.length - 1];
}

/**
 * Traps Tab/Shift+Tab focus inside a modal container while open,
 * and restores focus to the triggering element when closed.
 * `yieldToTyping` is for dialogs nobody asked for: they leave the keyboard with someone who is typing, or the
 * next space would press their button. Tab still walks into them.
 */
export function useFocusTrap(
  isOpen: boolean,
  containerRef: RefObject<HTMLElement | null>,
  { yieldToTyping = false } = {}
): void {
  const previousActiveRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    previousActiveRef.current = document.activeElement as HTMLElement | null;

    const rafId = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      if (container.contains(document.activeElement) && document.activeElement !== container) return;
      if (yieldToTyping && midTyping()) return;
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
        container.focus();
      }
    });

    openTraps.push(containerRef);
    const onKeyDown = (e: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container || activeTrap(openTraps, document.activeElement as HTMLElement | null) !== containerRef) return;
      trapFocusTab(e, container, document.activeElement as HTMLElement | null);
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown, true);
      openTraps.splice(openTraps.lastIndexOf(containerRef), 1);
      const prev = previousActiveRef.current;
      previousActiveRef.current = null;
      restorePreviousFocus(prev);
    };
  }, [isOpen, containerRef, yieldToTyping]);
}
