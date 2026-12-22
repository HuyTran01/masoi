import { useEffect, useRef } from 'react';

/** Keyboard players only: a new phase puts the focus on its main action instead of dropping it on <body>. */
export function usePhaseFocus(stepKey: string) {
  const keyboard = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') keyboard.current = true;
    };
    const onPointer = () => (keyboard.current = false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);
  useEffect(() => {
    if (!keyboard.current) return;
    // after the new controls have mounted
    const id = window.setTimeout(() => {
      // a seat keeps the focus through a phase change: that is not where the next step is
      const at = document.activeElement;
      if (at && at !== document.body && !at.matches('[data-testid^="dock-player-"]')) return;
      const dock = '[data-tour-id="bottom-dock"]';
      (
        document.querySelector<HTMLElement>(`${dock} .ui-seal:not(:disabled)`) ??
        document.querySelector<HTMLElement>('[data-testid^="dock-player-"]:not(:disabled), [data-testid="blindfold-jump-my-turn-btn"], [data-testid="blindfold-skip-night-btn"]')
      )?.focus();
    }, 150);
    return () => window.clearTimeout(id);
  }, [stepKey]);
}
