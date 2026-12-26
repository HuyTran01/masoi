import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { projectLabels } from './projectLabels';

/** Just enough of a nameplate to count how often a pass makes the page lay out again. */
test('a pass measures the plates after writing them all, not one layout per seat', () => {
  let dirty = false;
  let layouts = 0;
  const measure = (value: number) => {
    if (dirty) layouts++;
    dirty = false;
    return value;
  };
  const watched = <T extends Record<string, string>>(values: T) =>
    new Proxy(values, {
      set(target, key, value: string) {
        if (key !== 'transform' && key !== 'zIndex' && target[key as string] !== value) dirty = true;
        return Reflect.set(target, key, value);
      },
    });
  const seatCount = 16;
  const plates = Array.from({ length: seatCount }, (_, i) => {
    const dataset = watched<Record<string, string>>({ alive: 'true', mode: 'name' });
    // seat 3 carries a name too long for its chip
    const name = { get clientWidth() { return measure(80); }, get scrollWidth() { return measure(i === 3 ? 120 : 80); } };
    return {
      dataset,
      style: watched<Record<string, string>>({ display: 'none' }),
      querySelector: (selector: string) => (selector === '[data-name]' ? name : null),
      get offsetWidth() { return measure(dataset.mode === 'pill' ? 28 : 100); },
      get offsetHeight() { return measure(24); },
    };
  });
  const camera = new THREE.PerspectiveCamera(46, 1280 / 800, 0.12, 520);
  camera.position.set(0, 14, 16);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  const seats = plates.map((_, i) => {
    const angle = (i / seatCount) * Math.PI * 2;
    const group = new THREE.Group();
    group.position.set(Math.sin(angle) * 6, 0, Math.cos(angle) * 6);
    const headGroup = new THREE.Object3D();
    headGroup.position.y = 1.3;
    group.add(headGroup);
    group.updateMatrixWorld();
    return { playerId: `p${i}`, group, headGroup, ghostGroup: { visible: false }, homePos: group.position, worldPos: group.position.clone().setY(1.8) };
  });
  Object.assign(globalThis, { document: { querySelectorAll: () => [] } });

  projectLabels(
    { st: { cameraPreset: 'overhead', phase: 'day_discussion', userPlayerId: 'nobody' }, activePlayers: seats } as never,
    { seats } as never,
    camera,
    { clientWidth: 1280, clientHeight: 800 } as HTMLDivElement,
    { current: plates as never },
  );

  assert.equal(plates.filter((p) => p.style.display === 'flex').length, seatCount);
  assert.equal(plates[3].dataset.mode, 'pill');
  assert.equal(plates[4].dataset.mode, 'name');
  assert.ok(layouts <= 2, `${layouts} layouts in one pass`);
});
