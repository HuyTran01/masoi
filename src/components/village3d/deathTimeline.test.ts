import assert from 'node:assert/strict';
import test from 'node:test';
import { BITE, DEATH, FLIGHT, HANG, VERDICT_HOLD_MS, biteWolf, clawOpacity, deathPose, hangSwing, hungClock, strings, verdictHoldMs } from './deathTimeline';

test('the poster waits only for a public death, and never with reduced motion', () => {
  const dusk = { kind: 'dusk', victims: [{}] };
  assert.equal(verdictHoldMs(dusk, false), VERDICT_HOLD_MS);
  assert.equal(verdictHoldMs(dusk, true), 0);
  assert.equal(verdictHoldMs({ kind: 'dusk', victims: [] }, false), 0);
  assert.equal(verdictHoldMs({ kind: 'dawn', victims: [{}] }, false), 0);
  assert.ok(VERDICT_HOLD_MS / 1000 >= DEATH.gone + HANG, 'the body is gone before the poster covers it');
});

test('the body lands before it starts to fade', () => {
  assert.equal(deathPose(DEATH.down).fall, 1);
  assert.equal(deathPose(DEATH.fade).fade, 0);
  assert.ok(DEATH.fade > DEATH.down);
  assert.equal(deathPose(DEATH.gone).fade, 1);
  assert.ok(DEATH.steleFrom >= DEATH.gone, 'the stele never rises through the body');
});

test('a public death hangs and swings half a second before the strings snap', () => {
  assert.equal(hungClock(0.2), 0.2);
  assert.ok(Math.abs(hungClock(DEATH.jerk + HANG) - DEATH.jerk) < 1e-9);
  assert.ok(DEATH.snap + HANG - DEATH.jerk > 0.49);
  assert.ok(Math.abs(hungClock(DEATH.snap + HANG) - DEATH.snap) < 1e-9);
  assert.equal(hangSwing(0.1), 0);
  assert.ok(hangSwing(0.37) > 0.9 && hangSwing(0.62) < -0.9);
});

test('strings pull taut, then snap away', () => {
  assert.equal(strings(-1).opacity, 0);
  assert.equal(strings(0.4).opacity, 1);
  assert.equal(strings(DEATH.snap + 0.3).opacity, 0);
  assert.ok(strings(DEATH.snap + 0.1).lift > 0);
});

test('bite: claws only on the swing, name after, howl after the victim is gone', () => {
  assert.equal(clawOpacity(BITE.strike - 0.1), 0);
  assert.ok(clawOpacity(BITE.strike + 0.1) > 0.5);
  assert.equal(clawOpacity(BITE.strike + 0.4), 0);
  assert.ok(BITE.title >= BITE.clawsGone);
  assert.ok(BITE.howl >= BITE.strike + DEATH.gone);
  assert.ok(biteWolf(0).dist > biteWolf(BITE.strike).dist);
  assert.equal(biteWolf(BITE.end).howl, 1, 'the film ends on the howl');
  assert.ok(BITE.end - BITE.howl < 1, 'no still frames after it');
  assert.ok(FLIGHT.ms + FLIGHT.restMs <= FLIGHT.capMs && FLIGHT.capMs <= 1400);
});
