// The recorded narrator in the sound engine. The engine reads `window` when it is built, so fake one first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldVerdict } from '../game/agrouMechanics';
import { NAME_LINES, NARRATION, clipUrl, seatCall, survivorsLine } from '../game/narration';

const fetched: string[] = [];
const missing = new Set<string>();
/** Files the browser holds as the app's page (Cloudflare answers a missing one with index.html and 200). */
const page = new Set<string>();
const reloaded: string[] = [];
const booked: Array<{ url: string; at: number; stopped: boolean; onended?: () => void }> = [];
let spoken = 0;
const param = () => ({ value: 0, setValueAtTime: () => {}, setTargetAtTime: () => {}, linearRampToValueAtTime: () => {} });
const node = () => ({ gain: param(), connect: () => {}, disconnect: () => {} });
const ctx = {
  state: 'running',
  currentTime: 0,
  createGain: node,
  // The file's "audio" is its url, two seconds long.
  decodeAudioData: async (bytes: ArrayBuffer) => ({ url: new TextDecoder().decode(bytes).trim(), duration: 2 }),
  createBufferSource: () => {
    const src = {
      buffer: null as null | { url: string },
      entry: null as null | (typeof booked)[number],
      onended: undefined as undefined | (() => void),
      connect: () => {},
      start(at: number) {
        booked.push((this.entry = { url: this.buffer!.url, at, stopped: false }));
      },
      stop() {
        this.entry!.stopped = true;
      },
    };
    return src;
  },
};
Object.assign(globalThis, {
  window: { addEventListener: () => {}, setTimeout, clearTimeout, speechSynthesis: { getVoices: () => [], speak: () => spoken++, cancel: () => {}, speaking: false } },
  SpeechSynthesisUtterance: class {},
  fetch: async (url: string, init?: { cache?: string }) => {
    fetched.push(url);
    if (init?.cache === 'reload') reloaded.push(url);
    const html = missing.has(url) || (page.has(url) && init?.cache !== 'reload');
    return {
      ok: true,
      headers: new Headers({ 'content-type': html ? 'text/html; charset=utf-8' : 'audio/mpeg' }),
      arrayBuffer: async () => new TextEncoder().encode((html ? '<!doctype html>' : url).padEnd(80)).buffer,
    };
  },
});
const { sound } = await import('./sound');
const engine = sound as any;
Object.assign(engine, { ctx, masterGain: node(), preloadStarted: true });

const captions: string[] = [];
sound.onMutedLine((line) => captions.push(line));
// A line starts after 60 ms, 180 ms when it follows another closely.
const settle = () => new Promise((r) => setTimeout(r, 400));
const hanged = (name: string) => [NARRATION.voteOver, NAME_LINES.hanged(name), survivorsLine(3), NARRATION.sleep].join(' ');
const victims = (name: string, seatNumber: number) => [{ name, seatNumber }];

test('a table fetches all three lines of every seat, whoever they are', async () => {
  sound.setTable(['Nguyễn Văn Huy', 'Ba của Huy', 'Lan', 'Minh Khôi']);
  await engine.tableReady;
  for (const call of ['Huy', seatCall(2), 'Lan', 'Minh Khôi'])
    for (const say of Object.values(NAME_LINES)) assert.ok(fetched.includes(clipUrl(say(call))), say(call));
});

test('lines are read one after the other with a short pause, by what the table calls the player, fetching nothing new', async () => {
  booked.length = 0;
  const before = fetched.length;
  assert.equal(sound.speakLocalized(hanged('Nguyễn Văn Huy'), 'vi', { victims: victims('Nguyễn Văn Huy', 1) }), true);
  assert.equal(sound.isSpeaking(), true);
  await settle();
  assert.deepEqual(booked.map((b) => b.url), [NARRATION.voteOver, NAME_LINES.hanged('Huy'), survivorsLine(3), NARRATION.sleep].map(clipUrl));
  assert.deepEqual(booked.map((b, i) => (i ? +(b.at - booked[i - 1].at).toFixed(2) : 0)), [0, 2.3, 2.3, 2.3]);
  assert.equal(fetched.length, before);
  assert.equal(spoken, 0, 'the device voice stays quiet');
});

test('a new line stops the old one; so does leaving the match', async () => {
  booked.length = 0;
  sound.speakLocalized(NARRATION.voteOver, 'vi');
  await settle();
  sound.speakLocalized(NARRATION.sleep, 'vi');
  await settle();
  assert.deepEqual(booked.map((b) => b.stopped), [true, false]);
  sound.cancelSpeech();
  assert.equal(booked[1].stopped, true);
  assert.equal(sound.isSpeaking(), false);
});

test('sound turned off in the middle of a line: silent at once, the whole line as a subtitle', async () => {
  booked.length = 0;
  captions.length = 0;
  sound.speakLocalized(hanged('Lan'), 'vi', { victims: victims('Lan', 3) });
  await settle();
  sound.toggleMute();
  assert.ok(booked.length === 4 && booked.every((b) => b.stopped));
  assert.deepEqual(captions, [hanged('Lan')]);
  // muted: shown, not read, under the names as they would be read
  sound.speakLocalized(hanged('Ba của Huy'), 'vi', { victims: victims('Ba của Huy', 2) });
  await settle();
  assert.equal(captions.at(-1), hanged(seatCall(2)));
  assert.equal(booked.length, 4);
  sound.toggleMute();
});

test('a file that cannot be had: nothing is half read, the subtitle shows it all, and it is asked for again', async () => {
  booked.length = 0;
  captions.length = 0;
  const gone = survivorsLine(19);
  missing.add(clipUrl(gone));
  const line = `${NARRATION.voteOver} ${gone}`;
  sound.speakLocalized(line, 'vi');
  await settle();
  assert.equal(booked.length, 0);
  assert.deepEqual(captions, [line]);
  assert.equal(sound.isSpeaking(), false);
  missing.clear();
  sound.speakLocalized(line, 'vi');
  await settle();
  assert.equal(booked.length, 2);
  sound.cancelSpeech();
});

test('a page cached under a file\'s name is asked for again past the cache; if it is still a page there is no line', async () => {
  booked.length = 0;
  captions.length = 0;
  const held = survivorsLine(18);
  page.add(clipUrl(held));
  sound.speakLocalized(held, 'vi');
  await settle();
  assert.deepEqual(booked.map((b) => b.url), [clipUrl(held)]);
  assert.deepEqual(reloaded.filter((u) => u === clipUrl(held)).length, 1);
  sound.cancelSpeech();

  const gone = survivorsLine(17);
  missing.add(clipUrl(gone));
  booked.length = 0;
  sound.speakLocalized(gone, 'vi');
  await settle();
  assert.equal(booked.length, 0);
  assert.deepEqual(captions, [gone]);
  assert.equal(reloaded.filter((u) => u === clipUrl(gone)).length, 1);
  missing.clear();
});

test('English with no English voice on the device shows the subtitle', () => {
  captions.length = 0;
  assert.equal(sound.speakLocalized('Dawn has broken!', 'en'), false);
  assert.deepEqual(captions, ['Dawn has broken!']);
});

test('a verdict that ends the match folds after 8 s, later while the narrator still reads it, 12 s at most', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // reading ends at 6, 9 and 15 s; a muted device is never reading
  for (const [readsFor, folds] of [[0, 8000], [6000, 8000], [9000, 9000], [15_000, 12_000]]) {
    let now = 0;
    let folded = 0;
    foldVerdict(() => now < readsFor, () => (folded = now));
    while (!folded && now < 20_000) {
      now += 250;
      t.mock.timers.tick(250);
    }
    assert.equal(folded, folds, `read for ${readsFor} ms`);
  }
  let folded = false;
  const cancel = foldVerdict(() => true, () => (folded = true));
  t.mock.timers.tick(9000);
  cancel();
  t.mock.timers.tick(9000);
  assert.equal(folded, false);
});
