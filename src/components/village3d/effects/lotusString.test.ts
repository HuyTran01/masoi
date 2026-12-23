import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { Player } from '../../../types/game';
import { computeCampfireCircleRadius, fitCameraToRing, ringCameraProfile } from '../../../game/fpvCamera';
import { DESCENT, FAREWELL, LOTUS, cordLayout, createLotusString, farewellShot, type LotusInput } from './lotusString';

const SCREENS = [[1280, 800], [390, 844], [844, 390]] as const;

function view(w: number, h: number, count: number) {
  const profile = ringCameraProfile(w, h);
  const radius = computeCampfireCircleRadius(count);
  const f = fitCameraToRing({ width: w, height: h, radius, seats: count, safe: profile.safe, fov: profile.fov, polar: profile.polar, topLimit: profile.topLimit, maxDist: 48 });
  const pos = new THREE.Vector3(0, Math.max(0.8, Math.sin(f.polar) * f.dist), Math.cos(f.polar) * f.dist);
  const look = new THREE.Vector3(0, f.lookY, 0);
  const camera = new THREE.PerspectiveCamera(f.fov, w / h, 0.1, 500);
  camera.position.copy(pos);
  camera.lookAt(look);
  camera.updateMatrixWorld();
  const screen = (p: THREE.Vector3) => {
    const n = p.clone().project(camera);
    return { x: ((n.x + 1) / 2) * w, y: ((1 - n.y) / 2) * h };
  };
  return { layout: cordLayout(count, { w, h, fov: f.fov, pos, look }, radius), screen, camera, radius };
}

test('the string hangs whole on screen, behind the ring, filled from the middle, every lantern readable', () => {
  for (const [w, h] of SCREENS) {
    for (const count of [4, 8, 12, 13, 20]) {
      const { layout, screen, radius } = view(w, h, count);
      const where = `${w}x${h} ${count}`;
      assert.equal(layout.slots.length, count, where);
      const points = layout.slots.map((s) => ({ ...screen(s.pos), px: screen(s.pos.clone().setY(s.pos.y - s.size / 2)).y - screen(s.pos.clone().setY(s.pos.y + s.size / 2)).y }));
      points.forEach((p, i) => {
        assert.ok(p.x > 8 && p.x < w - 8 && p.y > 20 && p.y < h / 2, `${where} lantern ${i} at ${p.x.toFixed(0)},${p.y.toFixed(0)}`);
        assert.ok(p.px >= (w === 1280 ? 28 : 18), `${where} lantern ${i} only ${p.px.toFixed(1)}px`);
        assert.ok(layout.slots[i].pos.z < -radius, `${where} in front of the far seats`);
        for (const q of points.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > p.px * 0.75, `${where} lantern ${i} crowded`);
      });
      const out = points.map((p) => Math.abs(p.x - w / 2));
      out.slice(1).forEach((d, i) => assert.ok(d >= out[i] - 1, `${where} not from the middle out`));
      for (const end of layout.cords.flatMap((c) => [c[0], c[c.length - 1]])) assert.ok(screen(end).x > 0 && screen(end).x < w, `${where} pole off screen`);
    }
  }
});

const people = (dead: number[] = []) => Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isAlive: !dead.includes(i) })) as Player[];

function rig() {
  const scene = new THREE.Scene();
  const lotus = createLotusString(scene, () => 0);
  const { layout, camera } = view(1280, 800, 8);
  const base: Omit<LotusInput, 'now'> = {
    inMatch: true, hidden: false, clear: true, reduced: false, farewell: null, daylight: 0, camera, layout,
    grave: (i, out) => out.set(i - 4, 0.5, 4), moonSize: 0.096, moon: new THREE.Vector3(0.17, 0.1, -0.98).normalize(),
  };
  const at = (now: number, players: Player[], more: Partial<LotusInput> = {}) => {
    lotus.update(players, { ...base, ...more, now });
    const m = new THREE.Matrix4();
    const open = lotus.buds.geometry.getAttribute('aOpen');
    return Array.from({ length: lotus.buds.count }, (_, i) => {
      lotus.buds.getMatrixAt(i, m);
      return { pos: new THREE.Vector3().setFromMatrixPosition(m), scale: m.getMaxScaleOnAxis(), open: open.getX(i) };
    });
  };
  return { scene, lotus, at, layout };
}
const opened = (buds: { open: number }[]) => buds.filter((b) => b.open > 0.99).length;

test('three draws and no lights: the buds, the glow, the poles and cords', () => {
  const { scene, lotus, at } = rig();
  at(0, people());
  assert.deepEqual(scene.children, [lotus.frame, lotus.buds, lotus.glow]);
  assert.equal(lotus.buds.count, 8, 'a closed bud for every seat');
  assert.equal(lotus.glow.count, 0);
});

test('a death sends a flame from the grave once the screen shows the village, and its bud opens', () => {
  const { at, lotus } = rig();
  at(0, people());
  const dead = people([5]);
  at(1000, dead);
  at(1000 + LOTUS.delay + 100, dead, { clear: false });
  assert.equal(lotus.born.size, 0, 'a poster is still up');
  const t = 10_000;
  at(t, dead, { clear: false });
  at(t + 10, dead);
  assert.equal(lotus.born.size, 0, 'the camera settles first');
  at(t + 10 + LOTUS.settle, dead);
  assert.equal(lotus.born.get('p5'), t + 10 + LOTUS.settle + LOTUS.touch, 'opens as the flame touches');
  const start = at(t + 11 + LOTUS.settle, dead);
  const orb = new THREE.Matrix4();
  lotus.glow.getMatrixAt(lotus.glow.count - 1, orb);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(orb).distanceTo(new THREE.Vector3(1, 0.5, 4)) < 0.2, 'leaves the grave');
  assert.equal(opened(start), 0);
  // half way, the flame is well clear of both ends
  const half = at(t + 10 + LOTUS.settle + LOTUS.fly / 2, dead);
  lotus.glow.getMatrixAt(lotus.glow.count - 1, orb);
  const flame = new THREE.Vector3().setFromMatrixPosition(orb);
  assert.ok(flame.distanceTo(new THREE.Vector3(1, 0.5, 4)) > 1 && flame.distanceTo(half[0].pos) > 1);
  const lit = at(t + 10 + LOTUS.settle + LOTUS.touch + LOTUS.bloom, dead);
  assert.equal(opened(lit), 1);
  assert.equal(lit[0].open, 1, 'the middle bud first');
  const two = people([5, 1]);
  at(20_000, two);
  at(20_000 + LOTUS.delay, two);
  assert.equal(opened(at(30_000, two)), 2);
  assert.deepEqual(lotus.order, ['p5', 'p1']);
});

test('arriving late (reload, rejoin) the lotuses are already open: nothing flies', () => {
  const { at, lotus } = rig();
  const buds = at(5000, people([1, 3]), { clear: false });
  assert.equal(opened(buds), 2);
  assert.equal(lotus.glow.count, 2);
});

test('reduced motion: open after the stele without a flight or a sway', () => {
  const { at, lotus } = rig();
  const still = { reduced: true, clear: false };
  at(0, people(), still);
  at(10, people([4]), still);
  assert.equal(opened(at(11 + LOTUS.delay, people([4]), still)), 1);
  assert.equal(lotus.glow.count, 1);
  assert.deepEqual(at(20_000, people([4]), still), at(30_000, people([4]), still));
});

for (const [w, h] of [[1280, 800], [390, 844], [844, 390]]) {
  test(`farewell ${w}x${h}: the open ones ring the moon, off its face, and burn down to stars on the way down`, () => {
    const { at, layout } = rig();
    const dead = people([0, 2, 6]);
    at(0, dead);
    const moon = new THREE.Vector3(0.17, 0.1, -0.98).normalize();
    const shot = farewellShot(layout, 46, w / h, Math.atan2(moon.x, -moon.z));
    const camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 500);
    camera.position.copy(shot.pos);
    camera.lookAt(shot.look);
    camera.updateMatrixWorld();
    const ndc = (p: THREE.Vector3) => p.clone().project(camera);
    const face = ndc(camera.position.clone().addScaledVector(moon, 100));
    assert.ok(Math.abs(face.x) < 0.02, 'the moon is in the middle');
    const view = { camera, moon, moonSize: 0.096 };
    const up = at(2000, dead, { ...view, farewell: FAREWELL * 0.8 });
    const radius = 0.096 / Math.tan((23 * Math.PI) / 180); // of the disc, in half screen heights
    const open = up.slice(0, 3).map((b) => ndc(b.pos));
    for (const p of open) {
      assert.ok(Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.9, 'in the picture');
      assert.ok(Math.hypot((p.x - face.x) * (w / h), p.y - face.y) > radius, 'off the face of the moon');
    }
    const xs = open.map((p) => p.x - face.x).sort((a, b) => a - b);
    assert.ok(xs[0] < -0.1 && xs[2] > 0.1 && Math.abs(xs[0] + xs[2]) < 0.05, 'on both sides of it');
    assert.deepEqual(up.slice(3).map((b) => b.open), [0, 0, 0, 0, 0]);
    assert.ok(up.slice(3).every((b) => b.scale > 0));
  });
}

test('farewell: a star is left in the sky for the whole way down, then nothing', () => {
  const { at, lotus } = rig();
  const dead = people([0, 2, 6]);
  at(0, dead);
  const halfway = at(1000, dead, { farewell: FAREWELL + DESCENT * 0.5, daylight: 1 });
  assert.ok(halfway.slice(0, 3).every((b) => b.scale < 0.5), 'the flowers are burning down');
  assert.ok(lotus.glow.count >= 3, 'and their stars are lit');
  const landed = at(2000, dead, { farewell: FAREWELL + DESCENT });
  assert.ok(landed.slice(0, 3).every((b) => b.scale === 0));
  assert.deepEqual(at(9000, dead).slice(0, 3).map((b) => b.scale), [0, 0, 0]);
  // a rematch straight from the result, with no lobby in between
  at(10_000, people());
  assert.equal(opened(at(30_000, people([4]), { clear: false })), 0);
  assert.ok(at(40_000, people([4]))[0].scale > 0, 'the next death has its lotus again');
});

test('the title screen takes it down and a new match starts with closed buds', () => {
  const { at, lotus } = rig();
  at(0, people([1]));
  at(10, people([1]), { inMatch: false });
  assert.equal(lotus.buds.count, 0);
  assert.equal(opened(at(20, people())), 0);
});
