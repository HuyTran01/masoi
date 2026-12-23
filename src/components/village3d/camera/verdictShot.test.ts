import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { computeCampfireCircleRadius, ringCameraProfile, seatAngle } from '../../../game/fpvCamera';
import { BITTEN, BITTEN_TALL, FIRE, HANG_FEET, HANG_TOP, SITTER, frameVerdict } from './verdictShot';

const VIEWS = [[1280, 800, 2], [390, 844, 1], [844, 390, 1]] as const;
const ring = (n: number) => {
  const r = computeCampfireCircleRadius(n);
  return Array.from({ length: n }, (_, i) => ({ x: Math.cos(seatAngle(i, n)) * r, z: Math.sin(seatAngle(i, n)) * r }));
};
const look = (w: number, h: number, fov: number, shot: ReturnType<typeof frameVerdict>) => {
  const camera = new THREE.PerspectiveCamera(fov, w / h, 0.12, 520);
  camera.position.copy(shot.pos);
  camera.lookAt(shot.look);
  camera.setViewOffset(w, h, shot.offX, 0, w, h);
  camera.updateMatrixWorld();
  return (p: { x: number; z: number }, y: number) => {
    const v = new THREE.Vector3(p.x, y, p.z).project(camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, in: v.z < 1 && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 };
  };
};

test('one death: a clear three-quarter shot of every seat, with watchers behind', () => {
  for (const n of [4, 8, 12, 20])
    for (const [w, h, watchers] of VIEWS)
      for (let victim = 0; victim < n; victim++) {
        const spots = ring(n);
        const { fov } = ringCameraProfile(w, h);
        const shot = frameVerdict(spots, spots.map(() => true), [victim], { w, h, fov });
        const at = `${n} seats, ${w}x${h}, seat ${victim}`;
        assert.ok(shot.found, at);
        const see = look(w, h, fov, shot);
        const [feet, top] = [see(spots[victim], HANG_FEET), see(spots[victim], HANG_TOP)];
        const tall = (feet.y - top.y) / h;
        assert.ok(tall >= 0.3 && tall <= 0.4, `${at}: ${tall.toFixed(2)} of the frame`);
        assert.ok(top.y > 0.08 * h && top.in && feet.in, `${at}: head room`);
        // walk the sight line: neither the fire nor another puppet stands in it
        const target = new THREE.Vector3(spots[victim].x, 1.7, spots[victim].z);
        for (let t = 0; t < 1; t += 0.01) {
          const p = shot.pos.clone().lerp(target, t);
          assert.ok(Math.hypot(p.x, p.z) > FIRE.r || p.y > FIRE.h, `${at}: through the fire`);
          spots.forEach((s, i) => assert.ok(i === victim || Math.hypot(p.x - s.x, p.z - s.z) > SITTER.r || p.y > SITTER.h, `${at}: through seat ${i}`));
        }
        const seen = spots.filter((s, i) => i !== victim && see(s, 1.5).in).length;
        // four seats on a phone cannot hold both a centred puppet and a neighbour: the puppet wins
        assert.ok(seen >= (n === 4 && w < h ? 0 : watchers), `${at}: ${seen} watching`);
        // on a phone the hung puppet never hugs an edge
        if (w < h) {
          const x = see(spots[victim], 2.5).x / w;
          assert.ok(x > 0.25 && x < 0.75, `${at}: puppet at ${x.toFixed(2)} of the width`);
        }
        // the stele shows its number: its carved face within 45 degrees of the camera
        const s = spots[victim];
        const facing = -Math.atan2(s.z, s.x) - Math.PI / 2 + shot.steleYaw[0];
        const out = 1 + 0.55 / Math.hypot(s.x, s.z);
        const toCamera = new THREE.Vector2(shot.pos.x - s.x * out, shot.pos.z - s.z * out).normalize();
        assert.ok(Math.abs(toCamera.x * Math.sin(facing) + toCamera.y * Math.cos(facing)) > Math.SQRT1_2, `${at}: stele edge-on`);
        // three-quarter: 50-80 degrees off the line to the fire
        const d = shot.pos.clone().sub(target);
        const off = THREE.MathUtils.radToDeg(new THREE.Vector2(d.x, d.z).normalize().angleTo(new THREE.Vector2(-spots[victim].x, -spots[victim].z)));
        assert.ok(off > 48 && off < 82, `${at}: ${off.toFixed(0)} degrees`);
      }
});

test('two deaths at once are both in the frame', () => {
  for (const n of [4, 8, 12, 20])
    for (const [w, h] of VIEWS)
      for (let other = 1; other < n; other++) {
        const spots = ring(n);
        const { fov } = ringCameraProfile(w, h);
        const shot = frameVerdict(spots, spots.map(() => true), [0, other], { w, h, fov });
        assert.ok(shot.found, `${n} ${w}x${h} ${other}`);
        const see = look(w, h, fov, shot);
        for (const i of [0, other]) assert.ok(see(spots[i], HANG_FEET).in && see(spots[i], HANG_TOP).in, `${n} ${w}x${h}: seat ${i}`);
      }
});

test('the wolves\' victim on their stool: a clear three-quarter shot of every seat', () => {
  for (const n of [4, 8, 12, 20])
    for (const [w, h] of VIEWS)
      for (let victim = 0; victim < n; victim++) {
        const spots = ring(n);
        const { fov } = ringCameraProfile(w, h);
        const subject = w < h ? BITTEN_TALL : BITTEN;
        const shot = frameVerdict(spots, spots.map(() => true), [victim], { w, h, fov }, subject);
        const at = `${n} seats, ${w}x${h}, seat ${victim}`;
        assert.ok(shot.found, at);
        const see = look(w, h, fov, shot);
        const face = see(spots[victim], 1.6);
        assert.ok(face.in && face.x > w * 0.15 && face.x < w * 0.85, `${at}: face at ${(face.x / w).toFixed(2)}`);
        const tall = (see(spots[victim], subject.feet).y - see(spots[victim], subject.top).y) / h;
        assert.ok(tall > 0.28 && tall < 0.42, `${at}: ${tall.toFixed(2)} of the frame`);
      }
});

test('the camera takes the side that shows the living', () => {
  const spots = ring(8);
  for (const dead of [[1, 2, 3], [5, 6, 7]]) {
    const alive = spots.map((_, i) => !dead.includes(i));
    const see = look(1280, 800, 46, frameVerdict(spots, alive, [0], { w: 1280, h: 800, fov: 46 }));
    assert.ok(spots.filter((s, i) => i && alive[i] && see(s, 1.5).in).length >= 2, `dead ${dead}`);
  }
});
