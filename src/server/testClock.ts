// Node 22 MockTimers: reset() drops the pending timers but leaves each its place in the queue, so code of an earlier
// test that clears one later removes a timer of the test then running (a bot never gets its turn, under load only).
// Every reset() clears its own timers first. Loaded by `npm test` (--import) and by testGate.ts for single-file runs.
import { mock } from 'node:test';

type Clock = { enable(options?: { apis?: string[] }): void; reset(): void };
const proto = Object.getPrototypeOf(mock.timers) as Clock;
const { enable, reset } = proto;
const made = new WeakMap<Clock, Array<() => void>>();

proto.enable = function (this: Clock, options) {
  enable.call(this, options);
  const pending: Array<() => void> = [];
  made.set(this, pending);
  const g = globalThis as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const [set, clear] of [['setTimeout', 'clearTimeout'], ['setInterval', 'clearInterval']]) {
    if (options?.apis && !options.apis.includes(set)) continue;
    const start = g[set];
    const stop = g[clear];
    g[set] = (...a) => {
      const handle = start(...a);
      pending.push(() => stop(handle));
      return handle;
    };
  }
};

proto.reset = function (this: Clock) {
  made.get(this)?.forEach((stop) => stop());
  made.delete(this);
  reset.call(this);
};
