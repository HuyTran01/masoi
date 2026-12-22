// Night audio must not identify a seat: same calls give the same graph, personal actions are silent.
import test from 'node:test';
import assert from 'node:assert/strict';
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
const ctx = {
  currentTime: 100,
  sampleRate: 8000,
  state: 'running',
  destination: {},
  createGain: () => node({ gain: param('gain') }),
  createBiquadFilter: () => node({ frequency: param('cut'), Q: param('q') }),
  createOscillator: () => node({ frequency: param('f'), detune: param('dt') }),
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
// App sends { solo, ghost }; GMAssistantView and VirtualCardPlayerView send none.
const PERSONAL = {
  tap: () => sound.playCardFlip(),
  cardFlip: () => sound.playCardReveal(),
  seal: () => sound.playSealStamp(),
  publicSeal: () => sound.playSealStamp(0.12),
  footstep: () => sound.playFootstep('dirt'),
  skillScene: () => sound.playSkillCutsceneSfx('bodyguard'),
};
const ALL = Object.keys(PERSONAL) as Array<keyof typeof PERSONAL>;
const ROWS: Array<[string, { solo?: boolean; ghost?: boolean } | undefined, Array<keyof typeof PERSONAL>]> = [
  ['Solo, alive: hears everything', { solo: true }, ALL],
  ['Solo, ghost: hears everything', { solo: true, ghost: true }, ALL],
  ['Online, alive: silent at night', { solo: false, ghost: false }, []],
  ['Online, ghost: only the skill scene', { solo: false, ghost: true }, ['skillScene']],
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
