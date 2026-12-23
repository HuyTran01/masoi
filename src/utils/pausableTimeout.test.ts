import test from 'node:test';
import assert from 'node:assert/strict';
import { pausableTimeout } from './pausableTimeout.ts';

test('pausableTimeout holds while paused, fires after resume, and can be cancelled', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let paused = false;
  let fired = 0;
  const ids: number[] = [];
  const run = (ms: number) => {
    for (let i = 0; i < ms; i += 50) t.mock.timers.tick(50);
  };

  pausableTimeout(() => fired++, 1000, () => paused, (id) => ids.push(id));
  run(600);
  paused = true;
  run(20_000);
  assert.equal(fired, 0, 'no time passes while paused');
  paused = false;
  run(150);
  assert.equal(fired, 0, 'the 400ms that were left are still left');
  run(500);
  assert.equal(fired, 1);

  // An answer that lands while paused (0ms) also waits for Resume.
  paused = true;
  pausableTimeout(() => fired++, 0, () => paused, () => {});
  run(5000);
  assert.equal(fired, 1);
  paused = false;
  run(500);
  assert.equal(fired, 2);

  // The owner cancels with the latest id it was handed.
  pausableTimeout(() => fired++, 1000, () => paused, (id) => ids.push(id));
  run(600);
  clearTimeout(ids.at(-1));
  run(2000);
  assert.equal(fired, 2);
});
