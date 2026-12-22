import test from 'node:test';
import assert from 'node:assert/strict';
import { startMicMeter } from './useOnlineVoice.ts';

test('mic meter updates React at most 10 times a second, not once per animation frame', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  Object.assign(globalThis, { window: globalThis });
  let loud = 0;
  const analyser = {
    frequencyBinCount: 4,
    getByteFrequencyData: (a: Uint8Array) => a.fill((loud += 7) % 128),
  } as unknown as AnalyserNode;
  const levels: number[] = [];
  const stop = startMicMeter(analyser, (l) => levels.push(l));
  for (let ms = 0; ms < 1000; ms += 10) t.mock.timers.tick(10);
  assert.ok(levels.length >= 9 && levels.length <= 11, `got ${levels.length}`);
  stop();
  const n = levels.length;
  t.mock.timers.tick(1000);
  assert.equal(levels.length, n);
});
