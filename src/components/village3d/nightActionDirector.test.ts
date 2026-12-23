import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NightSkillCutsceneEvent, Player } from '../../types/game';
import { AgrouSeatVisual } from './buildAgrouAdventurer';
import { computeCampfireCircleRadius, seatAngle } from '../../game/fpvCamera';
import { createNightActionDirector, packStops, walkToStop } from './nightActionDirector';

// A seat whose unknown body parts are plain groups: enough for the director to pose it.
const seat = () =>
  new Proxy({ homePos: new THREE.Vector3(3, 0, 0), currentPos: new THREE.Vector3(), walkPhase: 0, haloMat: new THREE.MeshBasicMaterial(), eyeLeftMat: new THREE.MeshBasicMaterial(), eyeRightMat: new THREE.MeshBasicMaterial() } as any, {
    get: (t, k) => (k in t ? t[k] : (t[k] = new THREE.Group())),
  }) as AgrouSeatVisual;

const scene = (id: string) =>
  ({ id, kind: 'werewolf', actorIds: ['a'], primaryTargetId: 'b' }) as unknown as NightSkillCutsceneEvent;

/** Frames 400 ms apart, as on a hitching machine: the 3D step is capped, so scene time crawls. */
function rig() {
  const director = createNightActionDirector(new THREE.Scene());
  const seats = [seat(), seat()];
  const played: string[] = [];
  let now = 1000;
  const frame = (sceneEvent: NightSkillCutsceneEvent | null, cancelled = false) => {
    director.update({
      sceneEvent,
      cancelled,
      now,
      seats,
      activePlayers: [{ id: 'a' }, { id: 'b' }] as Player[],
      biomeKey: 'san_dinh',
      dt: 0.05,
      simDt: 0.05,
      elapsed: now / 1000,
      onPlaySfx: (kind) => played.push(kind),
    });
    now += 400;
  };
  return { frame, played };
}

test('the skill sound follows wall time through long frames, once', () => {
  const { frame, played } = rig();
  const s = scene('s1');
  frame(s);
  frame(s);
  assert.equal(played.length, 0, '400 ms in');
  frame(s);
  assert.equal(played.length, 1, '800 ms in');
  frame(s);
  frame(null);
  frame(null);
  assert.equal(played.length, 1);
});

test('a scene that ends or is replaced before the cue plays it then, once', () => {
  const { frame, played } = rig();
  frame(scene('s1'));
  frame(null);
  assert.equal(played.length, 1, 'ended');
  frame(scene('s2'));
  frame(scene('s3'));
  assert.equal(played.length, 2, 'replaced');
  frame(null);
  frame(null);
  assert.equal(played.length, 3);
});

test('a cancelled scene (phase change, leaving, hidden) stays silent', () => {
  const { frame, played } = rig();
  const s = scene('s1');
  frame(s);
  frame(s, true);
  frame(null, true);
  frame(null);
  assert.equal(played.length, 0);
  frame(scene('s2'));
  frame(null, true); // the queue was cleared by the phase change itself
  assert.equal(played.length, 0);
});

test('a wolf pack stands apart around its victim and off the other stools', () => {
  for (const n of [4, 8, 12, 20]) {
    const r = computeCampfireCircleRadius(n);
    const seats = Array.from({ length: n }, (_, i) => ({ x: Math.cos(seatAngle(i, n)) * r, z: Math.sin(seatAngle(i, n)) * r }));
    const apart = (stops: THREE.Vector3[], victim: number, at: string) =>
      stops.forEach((p, a) => {
        for (const q of stops.slice(a + 1)) assert.ok(p.distanceTo(q) >= 1.1, `${at}: wolves ${p.distanceTo(q).toFixed(2)} apart`);
        seats.forEach((s, i) => assert.ok(i === victim || Math.hypot(p.x - s.x, p.z - s.z) >= 1, `${at}: on stool ${i}`));
      });
    for (const size of [1, 2, 3])
      for (let victim = 0; victim < n; victim++)
        for (let first = 0; first < n; first++) {
          const pack = Array.from({ length: size }, (_, k) => seats[(first + k) % n]);
          if (pack.includes(seats[victim])) continue;
          const stops = packStops(seats[victim], pack);
          apart(stops, victim, `${n} seats, victim ${victim}, pack from ${first}`);
          // the second bite of the same night: from the first stops to the next seat
          const next = (victim + 1) % n;
          if (!pack.includes(seats[next])) apart(packStops(seats[next], stops), next, `${n} seats, second bite ${next}`);
          // and they do not walk through each other on the last stretch
          for (const u of [0.7, 0.8, 0.9]) {
            const at = stops.map((to, k) => walkToStop(pack[k], to, seats[victim], u, new THREE.Vector3()));
            at.forEach((p, a) => at.slice(a + 1).forEach((q) => assert.ok(p.distanceTo(q) > 1, `${n} seats ${victim}/${first}: ${p.distanceTo(q).toFixed(2)} at ${u}`)));
          }
        }
  }
});

test('with a lens on the victim, no wolf stands in front of the face', () => {
  // largest pack the dealer gives that table (rules.ts bitingWolfCount)
  for (const [n, most] of [[4, 1], [8, 2], [12, 3], [20, 4]]) {
    const r = computeCampfireCircleRadius(n);
    const seats = Array.from({ length: n }, (_, i) => ({ x: Math.cos(seatAngle(i, n)) * r, z: Math.sin(seatAngle(i, n)) * r }));
    for (let size = 1; size <= most; size++)
      for (let victim = 0; victim < n; victim++)
        for (const turn of [-80, -65, -50, 50, 65, 80]) {
          const camera = Math.atan2(-seats[victim].x, -seats[victim].z) + (turn * Math.PI) / 180;
          const pack = Array.from({ length: size }, (_, k) => seats[(victim + 1 + k) % n]).filter((s) => s !== seats[victim]);
          const stops = packStops(seats[victim], pack, camera);
          const at = `${n} seats, victim ${victim}, ${size} wolves, lens ${turn}`;
          stops.forEach((p, a) => {
            const off = Math.atan2(p.x - seats[victim].x, p.z - seats[victim].z) - camera;
            assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > (79 * Math.PI) / 180, `${at}: wolf in front`);
            for (const q of stops.slice(a + 1)) assert.ok(p.distanceTo(q) >= 1.1, `${at}: wolves ${p.distanceTo(q).toFixed(2)} apart`);
            // four wolves at a crowded table brush the neighbour (seats 2.2m apart at the sides)
            seats.forEach((s, i) => assert.ok(i === victim || Math.hypot(p.x - s.x, p.z - s.z) >= (most > 3 ? 0.85 : 1), `${at}: on stool ${i}`));
          });
        }
  }
});
