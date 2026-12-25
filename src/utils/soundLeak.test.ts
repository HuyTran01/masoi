// Night audio must not identify a seat: same calls give the same graph, personal actions are silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createThrownProps } from '../components/village3d/effects/thrownProps.ts';
import { ROLE_CALLOUT_LINES, sound } from './sound.ts';
import type { RoleId } from '../types/game.ts';

const log: string[] = [];
const param = (name: string) => {
  const p = {
    value: 0,
    setValueAtTime: (v: number, t: number) => void log.push(`${name}=${v}@${t}`),
    linearRampToValueAtTime: (v: number, t: number) => void log.push(`${name}~${v}@${t}`),
    exponentialRampToValueAtTime: (v: number, t: number) => void log.push(`${name}^${v}@${t}`),
    setTargetAtTime: () => {},
  };
  return p;
};
const node = (extra: object = {}) => ({ connect: () => {}, disconnect: () => {}, start: () => {}, stop: () => {}, ...extra });
/** [start, stop] of every oscillator the engine schedules. */
const oscLife: Array<[number, number]> = [];
const oscillator = () => {
  const life: [number, number] = [0, Infinity];
  return node({
    frequency: param('f'),
    detune: param('dt'),
    setPeriodicWave: () => {},
    start: (t: number) => void ((life[0] = t), oscLife.push(life)),
    stop: (t: number) => void (life[1] = t),
  });
};
const ctx = {
  currentTime: 100,
  sampleRate: 8000,
  state: 'running',
  destination: {},
  createGain: () => node({ gain: param('gain') }),
  createBiquadFilter: () => node({ frequency: param('cut'), Q: param('q') }),
  createOscillator: oscillator,
  createPeriodicWave: () => ({}),
  createBufferSource: () => node({ playbackRate: param('rate') }),
  createStereoPanner: () => node({ pan: param('pan') }),
  createBuffer: (_c: number, len: number, sr: number) => ({ sampleRate: sr, getChannelData: () => new Float32Array(len) }),
};

const engine = sound as any;

/** Run `body` against the recording AudioContext. */
function withMockAudio(body: () => void) {
  const g = globalThis as any;
  const hadWindow = g.window;
  g.window = { setTimeout: () => 1, clearTimeout: () => {} };
  engine.ctx = ctx;
  engine.sfxBus = node();
  engine.preloadStarted = true;
  for (const key of ['wolf-howl', 'cauldron-bubble', 'mystic-chime']) engine.sampleBuffers.set(key, { duration: 6 });
  try {
    body();
  } finally {
    sound.setNight(false);
    engine.sampleBuffers.clear();
    engine.ctx = null;
    engine.sfxBus = null;
    g.window = hadWindow;
  }
}

// One row per seat type, with the flags each view passes to setNight:
// App sends { solo }; GMAssistantView and VirtualCardPlayerView send none.
const PERSONAL = {
  tap: () => sound.playCardFlip(),
  cardFlip: () => sound.playCardReveal(),
  seal: () => sound.playSealStamp(),
  publicSeal: () => sound.playSealStamp(0.12),
  footstep: () => sound.playFootstep('dirt'),
  skillScene: () => sound.playSkillCutsceneSfx('bodyguard'),
};
const ALL = Object.keys(PERSONAL) as Array<keyof typeof PERSONAL>;
const ROWS: Array<[string, { solo?: boolean } | undefined, Array<keyof typeof PERSONAL>]> = [
  ['Solo, alive: hears everything', { solo: true }, ALL],
  ['Solo, ghost: hears everything', { solo: true }, ALL],
  ['Online, alive: silent at night', { solo: false }, []],
  // Players often share a room: a dead player's machine sounding as the neighbour acts names them.
  ['Online, ghost: silent at night like the living', { solo: false, ghost: true } as { solo?: boolean }, []],
  ['GM assistant (moderator): silent at night', undefined, []],
  ['GM player card: silent at night', undefined, []],
];

for (const [row, flags, audible] of ROWS) {
  test(row, () => {
    withMockAudio(() => {
      sound.setNight(true, flags);
      for (const name of ALL) {
        log.length = 0;
        engine.lastTapAt = -10;
        engine.lastOtherSealAt = -10;
        PERSONAL[name]();
        assert.equal(log.length > 0, audible.includes(name), name);
      }
    });
  });
}

test('night audio is identical on every machine; countdown strikes once', () => {
  const roles = Object.keys(ROLE_CALLOUT_LINES) as RoleId[];
  withMockAudio(() => {
    const night = () => {
      log.length = 0;
      engine.lastNightBellAt = -10;
      engine.calloutNotBefore = 0;
      sound.setNight(true);
      sound.playNightBell();
      for (const role of roles) {
        sound.playNightStepEnd();
        sound.playRoleCallout(role, 'vi');
      }
      return [...log];
    };
    const first = night();
    assert.ok(first.length > 100);
    const second = night();
    const at = first.findIndex((v, i) => v !== second[i]);
    assert.equal(at, -1, `differs at ${at}: ${first[at]} vs ${second[at]} (${first.length}/${second.length})`);

    // Countdown: booked up to 1.2 s ahead, once per deadline, late seconds dropped.
    sound.setNight(false);
    log.length = 0;
    sound.tickLastSeconds('m:day:1', 5500);
    assert.ok(log.some((l: string) => l.endsWith('@100.5')), 'booked on the audio clock');
    log.length = 0;
    sound.tickLastSeconds('m:day:1', 5300); // reconnect: same second again
    assert.deepEqual(log, []);
    sound.tickLastSeconds('m:day:2', 500); // second 1 is 500 ms late, the rest long gone
    assert.deepEqual(log, []);
    // Solo passes 0: nothing may be booked beyond the second being shown.
    sound.tickLastSeconds('solo', 6000, 0);
    assert.deepEqual(log, []);
    sound.tickLastSeconds('solo', 5000, 0);
    assert.ok(log.length > 0 && !log.some((l: string) => l.includes('@101')));
  });
});

// Art bible cap: 24 oscillators alive. The drone rig holds 5 and an ambient swell (3 notes) up to 6 more.
test('dawn with a death leaves room for the ambient bed', () => {
  withMockAudio(() => {
    oscLife.length = 0;
    sound.playGMAnnouncement('dawn', true, '', 'vi');
    const peak = Math.max(...oscLife.map(([at]) => oscLife.filter(([a, b]) => a <= at && b > at).length));
    assert.ok(oscLife.length >= 20, 'gong, drum, bell and woodblock all played');
    assert.ok(peak <= 24 - 5 - 6, `peak ${peak}`);
  });
});

// Leaving a match: a death toll booked seconds ahead must not reach the title screen.
test('dropMatchSounds unplugs what was booked on the SFX bus and leaves a new one', () => {
  withMockAudio(() => {
    let unplugged = 0;
    const old = node({ disconnect: () => unplugged++ });
    engine.sfxBus = old;
    engine.masterGain = node();
    sound.dropMatchSounds();
    engine.masterGain = null;
    assert.equal(unplugged, 1);
    assert.notEqual(engine.sfxBus, old);
  });
});

// The bite film plays on the wolves' (and the victim's) screens only, with the night flag already off.
test('closing the death film makes no sound, by itself or by a press', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const start = app.indexOf('const handleDismissNightDeathCinematic');
  const body = app.slice(start, app.indexOf('}, [', start)); // up to the callback's dependency list
  assert.ok(start > 0 && body.includes('setNightDeathCinematic(null)') && body.length < 800);
  assert.doesNotMatch(body, /sound\./);
});

test('a prop thrown while the film plays sounds there like on every other screen', (t) => {
  const heard: string[] = [];
  for (const name of ['playThrowWhoosh', 'playPropSplat', 'playPropVictimReaction'] as const) t.mock.method(sound, name, () => void heard.push(name));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const props = createThrownProps(new THREE.Scene(), new THREE.PerspectiveCamera(), [], { current: new Set<string>() });
  const frame = (id: string, extra: { verdictIds?: string[]; film?: object }) =>
    props.update({
      st: { phase: 'day_discussion', verdictIds: extra.verdictIds ?? null, thrownProps: [{ id, fromId: 'a', toId: 'b', propType: 'tomato' }] },
      activeDeathCinematic: extra.film ?? null,
      activePlayers: [],
      simDt: 0.016,
      elapsedTotal: 1,
    } as any);
  frame('p1', { film: {} });
  t.mock.timers.tick(1000);
  assert.deepEqual(heard, ['playThrowWhoosh', 'playPropSplat', 'playPropVictimReaction']);
  // The hanging plays on every screen alike: still quiet there.
  heard.length = 0;
  frame('p2', { verdictIds: ['b'] });
  t.mock.timers.tick(1000);
  assert.deepEqual(heard, []);
  props.dispose();
});

test('an old throw, or one first drawn at night, makes no sound', (t) => {
  const heard: string[] = [];
  t.mock.method(sound, 'playThrowWhoosh', () => void heard.push('whoosh'));
  const seats = [0, 2].map((x) => ({ rightArm: new THREE.Object3D(), currentPos: new THREE.Vector3(x, 0, 0) }));
  const props = createThrownProps(new THREE.Scene(), new THREE.PerspectiveCamera(), seats as any, { current: new Set<string>() });
  const frame = (id: string, phase: string, age: number) =>
    props.update({
      st: { phase, verdictIds: null, thrownProps: [{ id, fromId: 'a', toId: 'b', propType: 'tomato', timestamp: Date.now() - age }] },
      activeDeathCinematic: null,
      activePlayers: [{ id: 'a' }, { id: 'b' }],
      simDt: 0,
      elapsedTotal: 1,
    } as any);
  frame('fresh', 'day_discussion', 0);
  assert.equal(heard.length, 1);
  frame('held by a hidden page', 'day_discussion', 30_000);
  frame('drawn at night', 'night', 0);
  assert.equal(heard.length, 1);
  props.dispose();
});
