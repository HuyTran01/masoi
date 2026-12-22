import test from 'node:test';
import assert from 'node:assert/strict';
import { announceAt, createCountdown, secondsUntil } from './countdown';

test('countdown store notifies only on change and accepts updater functions', () => {
  const c = createCountdown(3);
  let calls = 0;
  const off = c.subscribe(() => calls++);
  c.set((v) => v - 1);
  c.set(2);
  assert.equal(c.get(), 2);
  assert.equal(calls, 1);
  off();
  c.set(0);
  assert.equal(calls, 1);
});

test('secondsUntil rounds up and never goes negative; announcements only at 30/10/5', () => {
  assert.equal(secondsUntil(10_000, 8_500), 2);
  assert.equal(secondsUntil(10_000, 12_000), 0);
  assert.deepEqual([45, 30, 11, 10, 6, 5, 1, 0].map((s) => announceAt(s, 60)), [null, 30, 30, 10, 10, 5, 5, null]);
  assert.equal(announceAt(20, 20), null);
});
