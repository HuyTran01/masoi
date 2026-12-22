import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { frameWinners, freeArea, stageWinners } from './victory';

test('winners land inside what the result sheet leaves free', () => {
  for (const [w, h, sheet] of [
    [1280, 800, { left: 24, right: 584, top: 24, width: 560 }],
    [390, 844, { left: 0, right: 390, top: 186, width: 390 }],
    [844, 390, { left: 396, right: 836, top: 8, width: 440 }],
  ] as const) {
    const free = freeArea(w, h, sheet);
    const spots = [{ x: 3.8, z: 1 }, { x: 2.5, z: -3 }];
    const f = frameWinners(spots, free, { w, h, fov: 46 });
    const camera = new THREE.PerspectiveCamera(46, w / h, 0.12, 520);
    camera.position.copy(f.pos);
    camera.lookAt(f.look);
    camera.setViewOffset(w, h, f.offX, f.offY, w, h);
    camera.updateMatrixWorld();
    for (const p of spots) {
      const v = new THREE.Vector3(p.x, 1.2, p.z).project(camera);
      const [x, y] = [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
      assert.ok(x > free.x && x < free.x + free.w && y > free.y && y < free.y + free.h, `${w}x${h}: ${x},${y}`);
    }
  }
});

test('the stage keeps the winners and clears ghosts and losers in front of them', () => {
  const seat = (z: number) => ({ homePos: new THREE.Vector3(0, 0, z), group: { visible: true }, ghostGroup: { visible: true } });
  const seats = [seat(-4), seat(4), seat(-4.2)] as any;
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 3, 10);
  const light = new THREE.PointLight(0xffffff, 0);
  const players = [
    { id: 'w', roleId: 'werewolf', isAlive: true },
    { id: 'front', roleId: 'villager', isAlive: true },
    { id: 'behind', roleId: 'villager', isAlive: false },
  ] as any;
  stageWinners(seats, players, 'werewolves', camera, light);
  assert.deepEqual(seats.map((s: any) => s.group.visible), [true, false, true]);
  assert.ok(seats.every((s: any) => !s.ghostGroup.visible));
  assert.ok(light.intensity > 0);
});
