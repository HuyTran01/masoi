import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRemotePoseSmootherState,
  resetRemotePoseSmootherState,
  stepRemotePoseSmoothing,
} from './remotePoseSmoothing.ts';

test('stepRemotePoseSmoothing progresses smoothly and monotonically across 80-120ms packets without backward snaps or stalls', () => {
  const state = createRemotePoseSmootherState();
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curYaw = 0;

  // Simulated remote player walking at +4 m/s along X with packets arriving at 0, 90, 190, 310, 400ms
  const packetTimes = [0, 90, 190, 310, 400];
  const speed = 4.0;
  let pktIdx = 0;
  let activeSample = { x: 0, y: 0, z: 0, yaw: 0.5, stance: 'walking', updatedAt: 1000 };

  let prevX = curX;
  const dt = 1 / 60;
  for (let frame = 1; frame <= 26; frame++) {
    const nowMs = frame * (1000 / 60);
    while (pktIdx + 1 < packetTimes.length && nowMs >= packetTimes[pktIdx + 1]) {
      pktIdx += 1;
      const tSec = packetTimes[pktIdx] / 1000;
      activeSample = {
        x: speed * tSec,
        y: 0,
        z: 0,
        yaw: 0.5,
        stance: 'walking',
        updatedAt: 1000 + packetTimes[pktIdx],
      };
    }

    const out = stepRemotePoseSmoothing({
      state,
      currentX: curX,
      currentY: curY,
      currentZ: curZ,
      currentYaw: curYaw,
      sample: activeSample,
      nowMs,
      dt,
    });
    assert.equal(out.snapped, false);
    assert.ok(out.x >= prevX - 1e-6, `Expected monotonic X at frame ${frame}: ${out.x} vs ${prevX}`);
    prevX = out.x;
    curX = out.x;
    curY = out.y;
    curZ = out.z;
    curYaw = out.yaw;
  }

  // Should have smoothly advanced near 4.0 * 0.433 = ~1.73m without stalling
  assert.ok(curX > 1.3 && curX < 1.9, `Expected curX near 1.7m, got ${curX}`);
});

test('stepRemotePoseSmoothing stops with zero overshoot when stance becomes standing', () => {
  const state = createRemotePoseSmootherState();
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curYaw = 0;

  // Walk from x=0 to x=1.2 over 300ms
  for (let i = 0; i <= 3; i++) {
    const nowMs = i * 100;
    const out = stepRemotePoseSmoothing({
      state,
      currentX: curX,
      currentY: curY,
      currentZ: curZ,
      currentYaw: curYaw,
      sample: { x: i * 0.4, y: 0, z: 0, yaw: 0, stance: 'walking', updatedAt: 2000 + nowMs },
      nowMs,
      dt: 0.016,
    });
    curX = out.x;
    curY = out.y;
    curZ = out.z;
    curYaw = out.yaw;
  }
  assert.ok(state.vx > 0.5);

  // Stop packet at x=1.2 with stance: 'standing' -> velocity zeroes immediately, never overshoots 1.2
  const stopSample = { x: 1.2, y: 0, z: 0, yaw: 0, stance: 'standing', updatedAt: 2400 };
  for (let f = 0; f < 40; f++) {
    const out = stepRemotePoseSmoothing({
      state,
      currentX: curX,
      currentY: curY,
      currentZ: curZ,
      currentYaw: curYaw,
      sample: stopSample,
      nowMs: 400 + f * 16,
      dt: 0.016,
    });
    assert.equal(state.vx, 0);
    assert.ok(out.x <= 1.2 + 1e-6, `Standing stance overshot target: ${out.x}`);
    curX = out.x;
  }
  assert.ok(Math.abs(curX - 1.2) < 0.01);
});

test('stepRemotePoseSmoothing snaps on teleport (> 5m) and interpolates elevated bridge Y smoothly', () => {
  const state = createRemotePoseSmootherState();
  const initOut = stepRemotePoseSmoothing({
    state,
    currentX: 0,
    currentY: 0,
    currentZ: 0,
    currentYaw: 0,
    sample: { x: 1, y: 2.5, z: 0, yaw: 1.0, stance: 'walking', updatedAt: 3000 },
    nowMs: 100,
    dt: 0.016,
  });
  assert.equal(initOut.snapped, false);

  // Elevated bridge movement: Y rises smoothly from 2.5 -> 3.4 -> 4.2 and settles at 4.2 (never drops to terrain 0)
  let curX = initOut.x;
  let curY = initOut.y;
  let curZ = initOut.z;
  let curYaw = initOut.yaw;
  const bridgeSteps = [
    { x: 1.5, y: 3.4, z: 0.25, yaw: 1.1, stance: 'walking', updatedAt: 3100 },
    { x: 2.0, y: 4.2, z: 0.5, yaw: 1.2, stance: 'standing', updatedAt: 3200 },
  ];
  for (let f = 0; f < 30; f++) {
    const nowMs = 200 + f * 16;
    const sample = nowMs < 300 ? bridgeSteps[0] : bridgeSteps[1];
    const out = stepRemotePoseSmoothing({
      state,
      currentX: curX,
      currentY: curY,
      currentZ: curZ,
      currentYaw: curYaw,
      sample,
      nowMs,
      dt: 0.016,
    });
    assert.equal(out.snapped, false);
    assert.ok(out.y > 0.4, `Elevated bridge Y must not drop toward ground: ${out.y}`);
    curX = out.x;
    curY = out.y;
    curZ = out.z;
    curYaw = out.yaw;
  }
  assert.ok(Math.abs(curY - 4.2) < 0.15, `Expected smooth elevated bridge Y near 4.2, got ${curY}`);

  // Teleport > 5m snaps immediately and clears velocity
  const tpOut = stepRemotePoseSmoothing({
    state,
    currentX: curX,
    currentY: curY,
    currentZ: curZ,
    currentYaw: curYaw,
    sample: { x: 12, y: 1.0, z: -8, yaw: -1.5, stance: 'walking', updatedAt: 3700 },
    nowMs: 800,
    dt: 0.016,
  });
  assert.equal(tpOut.snapped, true);
  assert.equal(tpOut.x, 12);
  assert.equal(tpOut.y, 1.0);
  assert.equal(tpOut.z, -8);
  assert.equal(tpOut.yaw, -1.5);
  assert.equal(state.vx, 0);

  resetRemotePoseSmootherState(state);
  assert.equal(state.initialized, false);
  assert.equal(state.targetX, 0);
});
