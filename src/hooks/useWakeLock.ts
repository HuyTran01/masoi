import { useEffect } from 'react';

interface Lock {
  released?: boolean;
  release?: () => Promise<void>;
}

/**
 * Keeps the screen lit until the returned function runs: without it a villager who has nothing to press at night goes
 * dark while a Wolf's phone stays lit. Requests again when the page is shown (browsers release it when hidden).
 * Silent if unsupported or refused.
 */
export function keepScreenLit(): () => void {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return () => {};
  const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Lock> } }).wakeLock;
  if (!wakeLock?.request) return () => {};

  let stopped = false;
  let lock: Lock | null = null;
  const release = () => {
    const current = lock;
    lock = null;
    if (current && !current.released) {
      try {
        current.release?.()?.catch?.(() => {});
      } catch {
        // ignore release failure
      }
    }
  };
  const request = () => {
    if (stopped || document.hidden || (lock && !lock.released)) return;
    try {
      Promise.resolve(wakeLock.request('screen'))
        .then((got) => {
          if (stopped || document.hidden || (lock && !lock.released)) {
            try {
              got?.release?.()?.catch?.(() => {});
            } catch {
              // ignore release failure
            }
            return;
          }
          lock = got;
        })
        .catch(() => {});
    } catch {
      // ignore unsupported or refused wake lock
    }
  };
  const onVisibility = () => {
    if (document.hidden) release();
    else request();
  };
  request();
  document.addEventListener('visibilitychange', onVisibility);
  // Safari grants a lock only within a few seconds of a tap, and a guest enters a match on a server message: ask
  // again at the next tap. `request` does nothing while a lock is held.
  document.addEventListener('click', request, true);
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('click', request, true);
    release();
  };
}

/** Keeps the screen lit while `active` (a running match). */
export function useWakeLock(active: boolean): void {
  useEffect(() => (active ? keepScreenLit() : undefined), [active]);
}
