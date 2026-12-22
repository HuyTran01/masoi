import { useEffect, useState, useSyncExternalStore } from 'react';

export interface Countdown {
  get: () => number;
  /** Same shape as a React state setter. */
  set: (next: number | ((prev: number) => number)) => void;
  subscribe: (listener: () => void) => () => void;
}

/** A seconds counter outside React state: only the components that subscribe redraw on a tick. */
export function createCountdown(initial: number): Countdown {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      const v = typeof next === 'function' ? next(value) : next;
      if (v === value) return;
      value = v;
      listeners.forEach((l) => l());
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

export const secondsUntil = (endsAt: number, now: number) => Math.max(0, Math.ceil((endsAt - now) / 1000));

const noSubscribe = () => () => {};

/** Whole seconds left, from either a deadline (epoch ms, ticks by itself) or a Countdown. */
export function useSecondsLeft(source: number | Countdown, paused = false): number {
  const store = typeof source === 'number' ? null : source;
  const read = () => store?.get() ?? 0;
  const stored = useSyncExternalStore(store?.subscribe ?? noSubscribe, read, read);
  const endsAt = typeof source === 'number' ? source : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null || paused) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [endsAt, paused]);
  return endsAt === null ? Math.max(0, Math.round(stored)) : secondsUntil(endsAt, now);
}

/** Threshold to announce to screen readers (30, 10, 5), so a live region speaks three times at most. */
export const announceAt = (seconds: number, total: number): number | null =>
  seconds <= 0 ? null : seconds <= 5 ? 5 : seconds <= 10 ? 10 : seconds <= 30 && total > 30 ? 30 : null;
