import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightBlender, moonRedness, resolveLightState, type LightInput } from './lightState';

const base: LightInput = {
  phase: 'night', round: 1, isTitleScreen: false, isBlindfolded: false, isDeathCinematic: false,
  mapBiome: 'autumn', sincePhase: 99, prevPhase: null,
};
const near = (c: THREE.Color, hex: number) => {
  const got = c.getHex();
  for (const shift of [16, 8, 0]) {
    assert.ok(Math.abs(((got >> shift) & 255) - ((hex >> shift) & 255)) <= 1, `${got.toString(16)} != ${hex.toString(16)}`);
  }
};

test('blood moon palette follows the public round number', () => {
  const table = [
    [1, 0, 0xf4ebd0, 0xa9bfe8, 1.15, 0x2c3a66],
    [2, 0.156, 0xeddbc1, 0xb3b5d9, 1.12, 0x313963],
    [3, 0.5, 0xdeb09a, 0xc79bb1, 1.05, 0x3a365d],
    [4, 0.844, 0xcc6f5d, 0xd97a77, 0.98, 0x423356],
    [9, 1, 0xc4341f, 0xe0674a, 0.95, 0x453153],
  ];
  for (const [round, r, disc, sun, intensity, horizon] of table) {
    assert.ok(Math.abs(moonRedness(round) - r) < 0.001);
    const s = resolveLightState({ ...base, round });
    near(s.moonDisc, disc);
    near(s.sunColor, sun);
    near(s.skyHorizon, horizon);
    assert.ok(Math.abs(s.sun - intensity) < 0.006);
  }
  // The vote never turns blood red, whatever the round.
  const vote = resolveLightState({ ...base, phase: 'day_voting', round: 9 });
  assert.equal(vote.red, 0);
  near(vote.moonDisc, 0xf6dc8e);
});

test('two blindfolded viewers with different roles get the same light (no role input)', () => {
  const lightFor = (_role: 'werewolf' | 'villager') => resolveLightState({ ...base, round: 3, isBlindfolded: true });
  assert.deepEqual(lightFor('werewolf'), lightFor('villager'));
  assert.equal(lightFor('villager').name, 'blind');
});

test('dawn lasts 4s after night, is skipped with reduced motion', () => {
  const day: LightInput = { ...base, phase: 'day_discussion', prevPhase: 'night', sincePhase: 1 };
  assert.equal(resolveLightState(day).name, 'dawn');
  assert.equal(resolveLightState({ ...day, sincePhase: 4.1 }).name, 'day');
  assert.equal(resolveLightState({ ...day, reducedMotion: true }).name, 'day');
});

test('blender eases from the shown state to the target over a fixed time', () => {
  const blend = createLightBlender();
  const night = resolveLightState(base);
  const day = resolveLightState({ ...base, phase: 'day_discussion' });
  assert.equal(blend(night, 0.016).hemi, night.hemi);
  const mid = blend(day, 1).hemi;
  assert.ok(mid > night.hemi && mid < day.hemi);
  assert.equal(blend(day, 1).hemi, day.hemi);
});
