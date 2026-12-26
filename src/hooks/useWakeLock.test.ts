import test from 'node:test';
import assert from 'node:assert/strict';
import { keepScreenLit } from './useWakeLock.ts';

function withEnv(
  nav: { wakeLock?: { request: (t: 'screen') => Promise<{ released?: boolean; release: () => Promise<void> }> } },
  doc: { hidden: boolean; listeners: Map<string, () => void> },
  run: () => Promise<void> | void
) {
  const realNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const realDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: nav });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get hidden() { return doc.hidden; },
      addEventListener: (e: string, fn: () => void) => doc.listeners.set(e, fn),
      removeEventListener: (e: string) => doc.listeners.delete(e),
    },
  });
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (realNav) Object.defineProperty(globalThis, 'navigator', realNav);
      else delete (globalThis as { navigator?: unknown }).navigator;
      if (realDoc) Object.defineProperty(globalThis, 'document', realDoc);
      else delete (globalThis as { document?: unknown }).document;
    });
}

const flush = () => new Promise((r) => setImmediate(r));

test('keepScreenLit: requests, releases on hide, re-requests on return, releases on stop', async () => {
  let requests = 0;
  let releases = 0;
  const doc = { hidden: false, listeners: new Map<string, () => void>() };
  const nav = {
    wakeLock: {
      request: async (kind: 'screen') => {
        assert.equal(kind, 'screen');
        requests++;
        const lock = {
          released: false,
          release: async () => {
            lock.released = true;
            releases++;
          },
        };
        return lock;
      },
    },
  };
  await withEnv(nav, doc, async () => {
    const stop = keepScreenLit();
    await flush();
    assert.equal(requests, 1);
    assert.equal(releases, 0);

    doc.hidden = true;
    doc.listeners.get('visibilitychange')?.();
    await flush();
    assert.equal(releases, 1);

    doc.hidden = false;
    doc.listeners.get('visibilitychange')?.();
    await flush();
    assert.equal(requests, 2);

    stop();
    await flush();
    assert.equal(releases, 2);
    assert.equal(doc.listeners.size, 0);
  });
});

test('keepScreenLit: silent when unsupported or refused', async () => {
  const doc = { hidden: false, listeners: new Map<string, () => void>() };
  await withEnv({}, doc, () => {
    keepScreenLit()();
  });
  await withEnv({ wakeLock: { request: async () => { throw new Error('denied'); } } }, doc, async () => {
    const stop = keepScreenLit();
    await flush();
    stop();
  });
  assert.equal(doc.listeners.size, 0);
});

const lockFactory = () => {
  const made: Array<{ released: boolean; release: () => Promise<void> }> = [];
  const make = () => {
    const lock = { released: false, release: async () => void (lock.released = true) };
    made.push(lock);
    return lock;
  };
  return { made, make };
};

test('keepScreenLit: refused without a tap, granted at the next one; a held lock is not asked for again', async () => {
  const doc = { hidden: false, listeners: new Map<string, () => void>() };
  const { make, made } = lockFactory();
  let requests = 0;
  let tapped = false;
  const nav = { wakeLock: { request: async () => { requests++; if (!tapped) throw new Error('NotAllowedError'); return make(); } } };
  await withEnv(nav, doc, async () => {
    const stop = keepScreenLit();
    await flush();
    assert.equal(made.length, 0);
    tapped = true;
    doc.listeners.get('click')?.();
    await flush();
    assert.equal(made.length, 1, 'the tap did not ask again');
    doc.listeners.get('click')?.();
    await flush();
    assert.equal(requests, 2, 'asked again while holding one');
    stop();
    await flush();
    assert.equal(made[0].released, true);
    assert.equal(doc.listeners.size, 0);
  });
});

test('keepScreenLit: a lock that arrives late is let go: after stop, or when one is already held', async () => {
  const doc = { hidden: false, listeners: new Map<string, () => void>() };
  const { make, made } = lockFactory();
  const pending: Array<() => void> = [];
  const nav = { wakeLock: { request: () => new Promise<ReturnType<typeof make>>((resolve) => void pending.push(() => resolve(make()))) } };
  await withEnv(nav, doc, async () => {
    // Two asks out (the page was hidden and shown again before the first came back): one lock is kept.
    const stop = keepScreenLit();
    doc.listeners.get('click')?.();
    assert.equal(pending.length, 2);
    pending.forEach((go) => go());
    await flush();
    assert.deepEqual(made.map((l) => l.released), [false, true], 'two locks held');
    stop();
    await flush();
    assert.deepEqual(made.map((l) => l.released), [true, true]);

    // Asked, stopped before the answer: released on arrival.
    pending.length = 0;
    const stop2 = keepScreenLit();
    stop2();
    pending.forEach((go) => go());
    await flush();
    assert.equal(made.at(-1)!.released, true, 'kept after leaving the match');
  });
});
