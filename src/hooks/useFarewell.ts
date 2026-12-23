import { useCallback, useEffect, useRef, useState } from 'react';
import { DESCENT, FAREWELL } from '../components/village3d/effects/lotusString';
import { sound } from '../utils/sound';

/**
 * The beat between the last death and the result sheet: the lotuses leave for the moon, the camera comes down, then
 * the sheet. Any tap or key ends it. `startResult` runs the fanfare at once when there is nothing to show (no death,
 * reduced motion, no 3D village). `onScreen` is false once the result screen is left (a rematch mid-farewell):
 * nothing of it may follow.
 */
export function useFarewell(onScreen: boolean) {
  const [beat, setBeat] = useState<'off' | 'sky' | 'down'>('off');
  const fanfare = useRef<(() => void) | null>(null);

  const startResult = useCallback((anyoneDead: boolean, then: () => void) => {
    const show = anyoneDead
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      && document.querySelector('[data-testid="village-3d-canvas"]');
    if (!show) {
      then();
      return false;
    }
    fanfare.current = then;
    setBeat('sky');
    sound.playFarewellBells();
    return true;
  }, []);

  useEffect(() => {
    if (!onScreen) {
      fanfare.current = null;
      setBeat('off');
      return;
    }
    if (beat === 'off') {
      fanfare.current?.();
      fanfare.current = null;
      return;
    }
    const timer = window.setTimeout(() => setBeat(beat === 'sky' ? 'down' : 'off'), (beat === 'sky' ? FAREWELL : DESCENT) * 1000);
    // The tap or key that skips must not also press whatever appears under it: swallow it, then end.
    const swallow = (e: Event) => {
      // the browser's own keys (reload, find, devtools) are not a skip
      if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey || /^F\d+$/.test(e.key))) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.type === 'click' || e.type === 'keydown') window.setTimeout(() => setBeat('off'), 0);
    };
    const types = ['pointerdown', 'pointerup', 'click', 'keydown'] as const;
    types.forEach((t) => window.addEventListener(t, swallow, true));
    return () => {
      window.clearTimeout(timer);
      types.forEach((t) => window.removeEventListener(t, swallow, true));
    };
  }, [beat, onScreen]);

  return { farewell: beat === 'off' ? false : beat, held: beat !== 'off', startResult } as const;
}
