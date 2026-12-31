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
