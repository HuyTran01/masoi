import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { AGROU_EMOTES } from '../../../game/agrouMechanics';
import { botSaid, clearTyping, showTyping } from '../../../utils/botTyping';
import { Nameplates } from './Nameplates';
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

/** One winner who is gone, its plate on the tombstone near the top edge: where the plate's bottom lands. */
function tombPlateY(alive: 'true' | 'false', sheetTop?: number, graveY = 3) {
  const plate = {
    dataset: { alive, mode: 'name' } as Record<string, string>,
    style: { display: 'none', transform: '', zIndex: '' } as Record<string, string>,
    querySelector: () => null,
    offsetWidth: 100,
    offsetHeight: 44,
  };
  const camera = new THREE.PerspectiveCamera(46, 320 / 568, 0.12, 520);
  camera.position.set(0, 4, 12);
  camera.lookAt(0, -1.5, 0); // looking low: the grave sits high on the screen
  camera.updateMatrixWorld();
  const group = new THREE.Group();
  group.updateMatrixWorld();
  const seat = { playerId: 'p0', group, headGroup: new THREE.Object3D(), ghostGroup: { visible: false }, homePos: new THREE.Vector3(0, graveY, 0), worldPos: new THREE.Vector3(0, graveY, 0) };
  const sheet = sheetTop === undefined ? null : { getBoundingClientRect: () => ({ top: sheetTop, width: 320 }) };
  Object.assign(globalThis, { document: { querySelectorAll: () => [], querySelector: () => sheet } });
  projectLabels(
    { st: { cameraPreset: 'overhead', phase: 'game_over', userPlayerId: 'nobody', gameWinner: 'tanner' }, activePlayers: [{ id: 'p0', roleId: 'tanner', isAlive: false, lynched: true }] } as never,
    { seats: [seat] } as never,
    camera,
    { clientWidth: 320, clientHeight: 568 } as HTMLDivElement,
    { current: [plate] as never },
  );
  assert.equal(plate.style.display, 'flex');
  assert.equal(plate.dataset.winner, 'true');
  return Number(/translate3d\([^,]+, (-?\d+)px/.exec(plate.style.transform)![1]);
}

test('the winner plate on a tombstone comes down to fit under the top edge', () => {
  assert.ok(tombPlateY('false') >= 44 + 8, `bottom at ${tombPlateY('false')}`);
});

// A plate still marked standing is placed by its owner's head: the tombstone clamp is not for it. (A match never
// marks a fallen winner alive: this only pins the rule down.)
test('the tombstone clamp leaves a plate that is still standing alone', () => {
  assert.ok(tombPlateY('true') < tombPlateY('false'), `${tombPlateY('true')} vs ${tombPlateY('false')}`);
});

test('the winner plate stays above a bottom sheet that leaves room for it', () => {
  const free = tombPlateY('false', undefined, 0); // a grave well down the screen
  assert.ok(free > 100, `the fixture's grave sits at ${free}`);
  assert.equal(tombPlateY('false', 90, 0), 88);
  assert.equal(tombPlateY('false', 20, 0), 44 + 8); // no room above the sheet: under the top edge, as before
});

test('a line or its dots is born unseen: nothing shows it before a placement pass has', () => {
  const players = ['Cyan', 'Minh Khôi', 'Thảo Vy', 'Gia Bảo'].map((name, i) => ({ id: `p${i}`, name, roleId: 'villager', isAlive: true }));
  const render = () =>
    renderToStaticMarkup(
      createElement(Nameplates, {
        players, userPlayerId: 'p0', phase: 'day_discussion', lang: 'vi', selectedTargetId: null, secondaryTargetId: null,
        activeSpeakers: [], packSpeakers: [], revealAllRoles: false, mayorId: null, thrownProps: [], awake: true,
        emoteEvents: [{ playerId: 'p3', emote: AGROU_EMOTES[0].id, timestamp: Date.now() }],
        labelContainerRef: { current: null }, labelElsRef: { current: [] },
      } as never)
    );
  const bubbles = () => render().match(/<div data-bubble[^>]*>/g) ?? [];
  try {
    showTyping({ playerId: 'p1', channel: 'main', ms: 5000 });
    showTyping({ playerId: 'p2', channel: 'main', ms: 5000 });
    botSaid('p2', 'main', 'không biết sao chứ t cấn');
    const [dots, said, emote] = bubbles();
    assert.match(dots!, /data-talk.*visibility:hidden/);
    assert.match(said!, /data-talk.*visibility:hidden/);
    // an emote sits right over its owner: it needs no pass to be in the right place
    assert.doesNotMatch(emote!, /visibility/);
  } finally {
    clearTyping();
  }
});

test('a hovering ghost keeps one chip in one place; only the drawn height rides the hover', () => {
  const plate = {
    dataset: { alive: 'false', mode: 'name' } as Record<string, string>,
    style: { display: 'none', transform: '', zIndex: '' } as Record<string, string>,
    querySelector: () => null,
    offsetWidth: 100,
    offsetHeight: 44,
  };
  const camera = new THREE.PerspectiveCamera(46, 390 / 844, 0.12, 520);
  camera.position.set(0, 4, 12);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
  const screenY = (v: THREE.Vector3) => (1 - v.clone().project(camera).y) * 0.5 * 844;
  const group = new THREE.Group();
  group.visible = false;
  const seat = { playerId: 'p0', group, headGroup: new THREE.Object3D(), ghostGroup: { visible: true }, ghostBobY: 0, homePos: new THREE.Vector3(), worldPos: new THREE.Vector3(0, 3, 0) };
  // a panel that the chip only just clears while the ghost is at the middle of its hover
  const height = screenY(seat.worldPos) - 44 - 2;
  Object.assign(globalThis, { document: { querySelectorAll: (q: string) => (q.includes('pointer-events') ? [{ getBoundingClientRect: () => ({ left: 100, top: 0, width: 190, height }) }] : []) } });
  const seen = Array.from({ length: 80 }, (_, i) => {
    const bob = Math.sin((i / 40) * Math.PI * 2) * 0.24;
    seat.ghostBobY = bob;
    seat.worldPos.y = 3 + bob;
    projectLabels(
      { st: { cameraPreset: 'orbit', phase: 'day_voting_test', userPlayerId: 'nobody' }, activePlayers: [{ id: 'p0' }] } as never,
      { seats: [seat] } as never,
      camera,
      { clientWidth: 390, clientHeight: 844 } as HTMLDivElement,
      { current: [plate] as never },
    );
    const y = Number(/translate3d\([^,]+, (-?\d+)px/.exec(plate.style.transform)![1]);
    return { mode: plate.dataset.mode, y, off: y - screenY(seat.worldPos) };
  });
  assert.deepEqual([...new Set(seen.map((s) => s.mode))], ['dead']);
  const offs = seen.map((s) => s.off);
  assert.ok(Math.max(...offs) - Math.min(...offs) <= 2, `the plate slid ${Math.max(...offs) - Math.min(...offs)} px against its ghost`);
  assert.ok(Math.max(...seen.map((s) => s.y)) - Math.min(...seen.map((s) => s.y)) > 10, 'and it does ride the hover');
});

test('a ghost chip that had to shrink stays small for a while instead of flipping as it drifts', (t) => {
  const plate = {
    dataset: { alive: 'false', mode: 'name' } as Record<string, string>,
    style: { display: 'none', transform: '', zIndex: '' } as Record<string, string>,
    querySelector: () => null,
    get offsetWidth() { return this.dataset.mode === 'pill' ? 28 : 100; },
    get offsetHeight() { return this.dataset.mode === 'pill' ? 22 : 44; },
  };
  const camera = new THREE.PerspectiveCamera(46, 390 / 844, 0.12, 520);
  camera.position.set(0, 4, 12);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
  const group = new THREE.Group();
  group.visible = false;
  const seat = { playerId: 'g1', group, headGroup: new THREE.Object3D(), ghostGroup: { visible: true }, ghostBobY: 0, homePos: new THREE.Vector3(), worldPos: new THREE.Vector3(0, 3, 0) };
  const y = (1 - seat.worldPos.clone().project(camera).y) * 0.5 * 844;
  let panel = false;
  // a panel down to just above the number: the full chip does not fit under it
  Object.assign(globalThis, { document: { querySelectorAll: (q: string) => (panel && q.includes('pointer-events') ? [{ getBoundingClientRect: () => ({ left: 100, top: 0, width: 190, height: y - 30 }) }] : []) } });
  let now = 50_000;
  t.mock.method(performance, 'now', () => now);
  const pass = (blocked: boolean, ms: number) => {
    panel = blocked;
    now += ms;
    projectLabels(
      { st: { cameraPreset: 'orbit', phase: `ghost_chip_${now}`, userPlayerId: 'nobody' }, activePlayers: [{ id: 'g1' }] } as never,
      { seats: [seat] } as never,
      camera,
      { clientWidth: 390, clientHeight: 844 } as HTMLDivElement,
      { current: [plate] as never },
    );
    return plate.dataset.mode;
  };
  assert.equal(pass(false, 0), 'dead');
  // the layout itself rides out two bad passes before it gives way
  assert.deepEqual([pass(true, 30), pass(true, 30), pass(true, 30)], ['dead', 'dead', 'pill']);
  assert.equal(pass(false, 500), 'pill', 'room for a moment is not enough');
  assert.equal(pass(true, 500), 'pill');
  assert.deepEqual([pass(true, 4000), pass(true, 30)], ['pill', 'pill'], 'no flash of the full chip while there is still no room');
  assert.equal(pass(false, 4100), 'dead', 'and it grows back once the hold is over');
});

test('a ghost chip with room for the name but not the role line keeps the name; it does not blink to the number', (t) => {
  const plate = {
    dataset: { alive: 'false', mode: 'name', role: 'true' } as Record<string, string>,
    style: { display: 'none', transform: '', zIndex: '' } as Record<string, string>,
    querySelector: () => null,
    get offsetWidth() { return this.dataset.mode === 'pill' ? 28 : 100; },
    get offsetHeight() { return this.dataset.mode === 'pill' ? 22 : this.dataset.mode === 'name' ? 24 : 44; },
  };
  const camera = new THREE.PerspectiveCamera(46, 390 / 844, 0.12, 520);
  camera.position.set(0, 4, 12);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
  const group = new THREE.Group();
  group.visible = false;
  const seat = { playerId: 'g2', group, headGroup: new THREE.Object3D(), ghostGroup: { visible: true }, ghostBobY: 0, homePos: new THREE.Vector3(), worldPos: new THREE.Vector3(0, 3, 0) };
  const y = (1 - seat.worldPos.clone().project(camera).y) * 0.5 * 844;
  let panel = false;
  // a panel down to just above the number: the full chip does not fit under it
  Object.assign(globalThis, { document: { querySelectorAll: (q: string) => (panel && q.includes('pointer-events') ? [{ getBoundingClientRect: () => ({ left: 100, top: 0, width: 190, height: y - 30 }) }] : []) } });
  let now = 90_000;
  t.mock.method(performance, 'now', () => now);
  const pass = (blocked: boolean, ms: number) => {
    panel = blocked;
    now += ms;
    projectLabels(
      { st: { cameraPreset: 'orbit', phase: `ghost_name_${now}`, userPlayerId: 'nobody' }, activePlayers: [{ id: 'g2' }] } as never,
      { seats: [seat] } as never,
      camera,
      { clientWidth: 390, clientHeight: 844 } as HTMLDivElement,
      { current: [plate] as never },
    );
    return plate.dataset.mode;
  };
  assert.equal(pass(false, 0), 'role');
  // fifteen seconds under the panel, several holds long
  const modes = Array.from({ length: 150 }, () => pass(true, 100));
  assert.deepEqual(modes.filter((m, i) => m !== modes[i - 1]), ['role', 'name']);
});
