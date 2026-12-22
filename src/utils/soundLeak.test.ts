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

test('night audio is identical on every machine and personal actions are silent', () => {
  const engine = sound as any;
  const roles = Object.keys(ROLE_CALLOUT_LINES) as RoleId[];
  const g = globalThis as any;
  const hadWindow = g.window;
  g.window = { setTimeout: () => 1, clearTimeout: () => {} };
  engine.ctx = ctx;
  engine.sfxBus = node();
  engine.preloadStarted = true;
  for (const key of ['wolf-howl', 'cauldron-bubble', 'mystic-chime']) engine.sampleBuffers.set(key, { duration: 6 });
  try {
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

    log.length = 0;
    sound.playCardFlip();
    sound.playCardReveal();
    sound.playSealStamp();
    sound.playSealStamp(0.12);
    sound.playFootstep('dirt');
    assert.deepEqual(log, []);

    // Skill scenes: silent for a living actor in a shared room, audible for a ghost.
    log.length = 0;
    sound.playSkillCutsceneSfx('bodyguard');
    assert.deepEqual(log, []);
    sound.setNight(true, { ghost: true });
    sound.playSkillCutsceneSfx('bodyguard');
    assert.ok(log.length > 0);

    // Solo: nobody to leak to, so tap, seal, flip, footsteps and skill scenes all play at night.
    sound.setNight(true, { solo: true });
    for (const act of [
      () => sound.playCardFlip(),
      () => sound.playCardReveal(),
      () => sound.playSealStamp(),
      () => sound.playFootstep('dirt'),
      () => sound.playSkillCutsceneSfx('bodyguard'),
    ]) {
      log.length = 0;
      engine.lastTapAt = -10;
      act();
      assert.ok(log.length > 0, String(act));
    }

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
  } finally {
    sound.setNight(false);
    engine.sampleBuffers.clear();
    engine.ctx = null;
    engine.sfxBus = null;
    g.window = hadWindow;
  }
});
