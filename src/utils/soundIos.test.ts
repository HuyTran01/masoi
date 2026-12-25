// iOS Safari rules the desktop does not have. The engine reads `window` when it is built, so fake one first.
import test from 'node:test';
import assert from 'node:assert/strict';

const listeners = new Map<string, Array<(e: unknown) => void>>();
const on = (type: string, fn: (e: unknown) => void) => void listeners.set(type, [...(listeners.get(type) ?? []), fn]);
const fire = (type: string, e: object = { isTrusted: true }) => (listeners.get(type) ?? []).forEach((fn) => fn(e));
const spoken: Array<{ text: string; volume: number }> = [];
const doc = { hidden: false, addEventListener: on };
class Utterance {
  volume = 1;
  constructor(public text: string) {}
}
Object.assign(globalThis, {
  window: { addEventListener: on, speechSynthesis: { getVoices: () => [], speak: (u: Utterance) => void spoken.push(u), cancel: () => {} } },
  document: doc,
  SpeechSynthesisUtterance: Utterance,
});
const { sound } = await import('./sound.ts');

test('the first real tap says an empty line, so iOS lets the narrator speak later from a timer', () => {
  fire('click', { isTrusted: false }); // a click made by code is no tap
  assert.equal(spoken.length, 0);
  fire('touchend');
  fire('click');
  fire('touchend');
  assert.deepEqual(spoken.map((u) => [u.text, u.volume]), [['', 0]]);
});

test('an audio context stopped by a call or a locked screen is resumed by a tap and on return', () => {
  let resumed = 0;
  const ctx = { state: 'interrupted', resume: () => (resumed++, Promise.resolve()) };
  (sound as any).ctx = ctx;
  fire('touchend');
  assert.equal(resumed, 1);
  doc.hidden = true;
  fire('visibilitychange');
  assert.equal(resumed, 1, 'not while hidden');
  doc.hidden = false;
  fire('visibilitychange');
  assert.equal(resumed, 2);
  ctx.state = 'running';
  fire('click');
  assert.equal(resumed, 2);
  (sound as any).ctx = null;
});
