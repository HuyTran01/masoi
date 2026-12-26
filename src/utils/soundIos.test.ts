// iOS Safari rules the desktop does not have. The engine reads `window` when it is built, so fake one first.
import test from 'node:test';
import assert from 'node:assert/strict';

const listeners = new Map<string, Array<(e: unknown) => void>>();
const on = (type: string, fn: (e: unknown) => void) => void listeners.set(type, [...(listeners.get(type) ?? []), fn]);
const fire = (type: string, e: object = { isTrusted: true }) => (listeners.get(type) ?? []).forEach((fn) => fn(e));
const spoken: Utterance[] = [];
let accepts = false; // Safari outside a gesture: the line is dropped and nothing is reported
const doc = { hidden: false, addEventListener: on };
class Utterance {
  volume = 1;
  onstart?: () => void;
  onend?: () => void;
  voice: unknown;
  lang = '';
  constructor(public text: string) {}
}
const speak = (u: Utterance) => {
  spoken.push(u);
  if (accepts) u.onend?.();
};
Object.assign(globalThis, {
  window: { addEventListener: on, setTimeout, clearTimeout, speechSynthesis: { getVoices: () => [{ lang: 'vi-VN', name: 'Linh' }], speak, cancel: () => {} } },
  document: doc,
  SpeechSynthesisUtterance: Utterance,
});
const onDevice = (userAgent: string) => Object.defineProperty(globalThis, 'navigator', { value: { userAgent, maxTouchPoints: 5 }, configurable: true });
const { sound } = await import('./sound.ts');

test('an empty line asks iOS to let the narrator speak, at each click until one is heard', () => {
  fire('click', { isTrusted: false }); // a click made by code is no tap
  fire('touchend'); // a swipe ends this way too
  assert.equal(spoken.length, 0);
  fire('click'); // refused
  accepts = true;
  fire('click');
  fire('click');
  assert.deepEqual(spoken.map((u) => [u.text, u.volume]), [['', 0], ['', 0]]);
});

test('in an Online room an iPhone or iPad shows the line and says nothing; the bots and the moderator still speak', async () => {
  const captions: string[] = [];
  const off = sound.onMutedLine((line) => captions.push(line));
  for (const [ua, online, aloud] of [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/130', true, false],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', true, false], // an iPad says it is a Mac
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari', false, true],
    ['Mozilla/5.0 (Linux; Android 14) Chrome/130', true, true],
  ] as const) {
    onDevice(ua);
    sound.setOnlineRoom(online);
    const [said, shown] = [spoken.length, captions.length];
    sound.speakLocalized('Sói dậy đi', 'vi');
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(spoken.length - said, aloud ? 1 : 0, `${ua} online=${online}`);
    assert.equal(captions.length - shown, aloud ? 0 : 1, `${ua} online=${online}`);
  }
  sound.setOnlineRoom(false);
  sound.cancelSpeech();
  off();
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

test('at night neither a tap nor the return wakes it: the music would come back on this device alone', () => {
  let resumed = 0;
  const engine = sound as any;
  engine.ctx = { state: 'interrupted', resume: () => (resumed++, Promise.resolve()) };
  engine.preloadStarted = true;
  sound.setNight(true);
  fire('touchend');
  fire('click');
  fire('visibilitychange');
  assert.equal(resumed, 0);
  engine.initCtx(); // the table's next sound
  assert.equal(resumed, 1);
  sound.setNight(false);
  fire('click');
  assert.equal(resumed, 2);
  engine.ctx = null;
});

test('a lock flushes the echo: its buffer is set again, so the tail of the howl does not ring on unlocking', () => {
  const engine = sound as any;
  const node = () => ({ gain: { setValueAtTime: () => {} }, connect: () => {}, disconnect: () => {} });
  const impulse = {};
  let set = 0;
  engine.ctx = { currentTime: 0, createGain: node };
  engine.masterGain = node();
  engine.sfxBus = node();
  engine.reverbNode = { get buffer() { return impulse; }, set buffer(b: unknown) { assert.equal(b, impulse); set++; } };
  sound.dropMatchSounds();
  assert.equal(set, 1);
  engine.ctx = engine.masterGain = engine.sfxBus = engine.sfxSend = engine.reverbNode = null;
});
