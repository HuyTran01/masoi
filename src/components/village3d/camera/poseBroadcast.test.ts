// A ghost at rest must send nothing: its bob alone used to send ten poses a second and kept the room awake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ghostBob, stepGhostFreeFlight } from '../../../game/fpvCamera';
import { broadcastLocalPose } from './poseBroadcast';
import { RealtimeRoomManager } from '../../../server/realtimeRooms';

/** A dead player's ghost, stepped at 60 fps by the real flight code, with the clock the throttle reads. */
function ghost() {
  let now = 1_000_000;
  let sec = 0;
  const sent: Array<{ x: number; y: number; z: number }> = [];
  const st = { isTitleScreen: false, phase: 'day_discussion', lastSentPose: null, lastPoseSentAt: 0, onLocalPlayerPose: (p: { x: number; y: number; z: number }) => sent.push(p) };
  const seat = { ghostPos: { x: 3, y: 2, z: 3 }, ghostVelocity: { x: 0, z: 0 }, ghostHoverHeight: 1.6, ghostFacingYaw: 0, currentPos: { x: 0, y: 0, z: 0 }, yOffset: 0, crouchBlend: 0, group: { rotation: { y: 0 } }, bodyGroup: { rotation: { y: 0 } } };
  const frames = (seconds: number, inputX: number) => {
    const real = Date.now;
    for (let f = 0; f < seconds * 60; f++) {
      now += 1000 / 60;
      sec += 1 / 60;
      const r = stepGhostFreeFlight({ currentPos: seat.ghostPos, velocity: seat.ghostVelocity, hoverHeight: seat.ghostHoverHeight, facingYaw: seat.ghostFacingYaw, cameraYaw: 0, isDirectLook: false, inputX, inputZ: 0, verticalInput: 0, isSprinting: false, dashTargetPos: null, groundY: 0, elapsedSec: sec, dt: 1 / 60 });
      Object.assign(seat, { ghostPos: r.nextPos, ghostVelocity: r.nextVelocity, ghostHoverHeight: r.nextHoverHeight, ghostFacingYaw: r.nextFacingYaw });
      Date.now = () => now;
      broadcastLocalPose({ st, activeDeathCinematic: null, activeBiomeKey: 'san_dinh' } as never, { seat, p: { isAlive: false }, isMe: true } as never, { moveSpeedRatio: 0, distFromStool: 0 } as never);
      Date.now = real;
    }
  };
  return { sent, seat, frames };
}

test('a ghost at rest sends nothing, a flying one sends as often as before, and the last position arrives', () => {
  const g = ghost();
  g.frames(1, 0);
  const first = g.sent.length;
  g.frames(60, 0);
  assert.equal(g.sent.length, first, `${g.sent.length - first} poses in a minute at rest`);
  g.frames(2, 1);
  assert.ok(g.sent.length - first >= 15, `${g.sent.length - first} poses in 2 s of flight`);
  g.frames(2, 0);
  const last = g.sent[g.sent.length - 1];
  assert.ok(Math.hypot(last.x - g.seat.ghostPos.x, last.z - g.seat.ghostPos.z) <= 0.04, 'where it stopped');
  const done = g.sent.length;
  g.frames(10, 0);
  assert.equal(g.sent.length, done);
});

test('the bob stays on screen: a slow hover of a quarter of a metre, different for each seat', () => {
  const swing = Array.from({ length: 100 }, (_, i) => ghostBob(i / 20, 0));
  assert.ok(Math.max(...swing) > 0.23 && Math.min(...swing) < -0.23);
  assert.notEqual(ghostBob(1, 0), ghostBob(1, 1.15));
});

test('the room passes on that a ghost sent no bob, and adds nothing for an older client', () => {
  const g = ghost();
  g.frames(1, 0);
  assert.equal((g.sent[0] as { noBob?: boolean }).noBob, true);
  const rooms = new RealtimeRoomManager();
  rooms.createOrJoinRoom('WOLF-2002', { id: 'u1', name: 'An', avatar: '🐺', elo: 1600 });
  const relay = (p: object) => (rooms.updatePlayerPose('WOLF-2002', 'u1', p) as { pose: { noBob?: boolean } }).pose.noBob;
  assert.equal(relay(g.sent[0]), true);
  assert.equal(relay({ ...g.sent[0], noBob: undefined }), undefined);
});
