import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { Player } from '../../../types/game';
import { isInSanDinhPond } from '../vietnamMapsMath';
import { frameWinners } from '../camera/victory';
import { LANTERN, LANTERN_SLOTS, createLanterns } from './lanterns';

const people = (dead: number[] = []) => Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, isAlive: !dead.includes(i) })) as Player[];

function rig(glow = true) {
  const scene = new THREE.Scene();
  const lanterns = createLanterns(scene, glow);
  // the real result camera: across the fire from two winners, looking down at them, the pond behind it
  const area = { x: 0.45, y: 0, w: 0.55, h: 1 };
  const shot = frameWinners([{ x: 3.7, z: 1.5 }, { x: 1.5, z: 3.7 }], { x: area.x * 1280, y: 0, w: area.w * 1280, h: 800 }, { w: 1280, h: 800, fov: 46 });
  const camera = new THREE.PerspectiveCamera(46, 1280 / 800, 0.12, 520);
  camera.position.copy(shot.pos);
  camera.lookAt(shot.look);
  camera.setViewOffset(1280, 800, shot.offX, shot.offY, 1280, 800);
  camera.updateMatrixWorld();
  const view = { title: false, winner: null as string | null, here: true, isDay: true, dt: 0.016, reduced: false, camera, sky: () => area };
  const at = (now: number, players: Player[], more: Partial<typeof view> = {}) => {
    lanterns.update(players, { ...view, ...more, now });
    return Array.from({ length: lanterns.mesh.count }, (_, i) => {
      const m = new THREE.Matrix4();
      lanterns.mesh.getMatrixAt(i, m);
      return { pos: new THREE.Vector3().setFromMatrixPosition(m), scale: m.getMaxScaleOnAxis() };
    });
  };
  return { scene, lanterns, at, camera };
}

test('every seat has its own place on the water', () => {
  assert.equal(LANTERN_SLOTS.length, 20);
  LANTERN_SLOTS.forEach(([x, z], i) => {
    assert.ok(isInSanDinhPond(x, z), `slot ${i}`);
    for (const [a, b] of LANTERN_SLOTS.slice(i + 1)) assert.ok(Math.hypot(x - a, z - b) >= 0.55, `slot ${i} crowded`);
  });
});

test('one InstancedMesh, two draws at most (one without the water light), no lights', () => {
  for (const [glow, draws] of [[true, 2], [false, 1]] as const) {
    const { scene, lanterns } = rig(glow);
    assert.deepEqual(scene.children, [lanterns.mesh]);
    assert.equal(Array.isArray(lanterns.mesh.material) ? lanterns.mesh.geometry.groups.length : 1, draws);
  }
});

test('a death lights a lantern after the stele, which drifts from the bank to its seat place', () => {
  const { at } = rig();
  at(0, people());
  assert.equal(at(1000, people([2])).length, 0, 'the stele first');
  assert.equal(at(1000 + LANTERN.delay - 1, people([2])).length, 0);
  const start = at(1000 + LANTERN.delay + 1, people([2]))[0];
  const rest = at(1000 + LANTERN.delay + LANTERN.drift, people([2]))[0];
  const [x, z] = LANTERN_SLOTS[2];
  assert.ok(Math.hypot(start.pos.x - rest.pos.x, start.pos.z - rest.pos.z) > 0.8, 'set down away from its place, then drifts');
  assert.ok(isInSanDinhPond(start.pos.x, start.pos.z), 'on the water');
  assert.ok(Math.hypot(rest.pos.x - x, rest.pos.z - z) < 1e-6);
  assert.equal(at(60_000, people([2, 5])).length, 1, 'the second death waits too');
  assert.equal(at(60_001 + LANTERN.delay, people([2, 5])).length, 2);
});

test('arriving late (reload, rejoin): the lanterns are already there, and a finished match does not replay', () => {
  const { at } = rig();
  const first = at(5000, people([1, 3]))[0];
  assert.ok(Math.hypot(first.pos.x - LANTERN_SLOTS[1][0], first.pos.z - LANTERN_SLOTS[1][1]) < 1e-6);
  const over = rig();
  over.at(0, people([1]), { winner: 'villagers' });
  assert.ok(over.at(30_000, people([1]), { winner: 'villagers' })[0].pos.y < 0, 'still on the pond');
});

test('game over: they climb the free part of the screen, smaller, then are gone, and the camera stays', () => {
  const { at, camera } = rig();
  const before = camera.position.clone();
  const dead = [0, 3, 5];
  const end = { winner: 'werewolf' };
  at(0, people(dead));
  at(1000, people(dead), end);
  const see = (share: number) =>
    at(1000 + LANTERN.riseAfter + LANTERN.rise * share, people(dead), end).map((l) => ({
      ...l,
      ndc: l.pos.clone().project(camera),
      // apparent size: world scale over distance
      size: l.scale / l.pos.distanceTo(camera.position),
    }));
  const low = see(0.3);
  const high = see(0.6);
  assert.equal(low.length, 3);
  for (let i = 0; i < 3; i++) {
    for (const { ndc, pos } of [low[i], high[i]]) {
      assert.ok(ndc.x > 0.45 * 2 - 1 && ndc.x < 1 && ndc.z < 1, `lantern ${i} at ${ndc.x.toFixed(2)}`);
      assert.ok(pos.y > 0, `lantern ${i} under the ground`);
    }
    assert.ok(high[i].ndc.y > low[i].ndc.y && high[i].size < low[i].size, `lantern ${i} rises and shrinks`);
  }
  assert.equal(see(2).length, 0);
  assert.deepEqual(camera.position, before);
});

test('reduced motion: in place at once, never moving', () => {
  const { at } = rig();
  const still = { reduced: true };
  at(0, people(), still);
  at(10, people([4]), still);
  const a = at(11 + LANTERN.delay, people([4]), still)[0];
  const b = at(20_000, people([4]), { ...still, winner: 'werewolf' })[0];
  const c = at(40_000, people([4]), { ...still, winner: 'werewolf' })[0];
  assert.deepEqual(a, b);
  assert.deepEqual(b, c);
});

test('the title screen and a new match start with a dark pond', () => {
  const { at } = rig();
  at(0, people([1]));
  assert.equal(at(10, people([1]), { title: true }).length, 0);
  assert.equal(at(20, people()).length, 0);
});
