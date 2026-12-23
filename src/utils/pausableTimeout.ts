/** setTimeout that only counts time while the match runs. `keep` receives every timer id, so the owner can cancel it. */
export function pausableTimeout(fn: () => void, ms: number, paused: () => boolean, keep: (id: number) => void): void {
  let left = ms;
  let last = Date.now();
  const arm = () => keep(setTimeout(tick, paused() ? 250 : Math.min(250, Math.max(0, left))) as unknown as number);
  const tick = () => {
    const now = Date.now();
    if (!paused()) left -= now - last;
    last = now;
    if (left <= 0 && !paused()) return fn();
    arm();
  };
  arm();
}
