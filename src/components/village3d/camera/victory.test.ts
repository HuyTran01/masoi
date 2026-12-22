import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { frameWinners, freeArea } from './victory';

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
