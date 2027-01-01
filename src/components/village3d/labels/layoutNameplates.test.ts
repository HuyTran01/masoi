import assert from 'node:assert/strict';
import test from 'node:test';
import { commonPlateMode, layoutNameplates, overlaps, PILL, placeBubble, type PlateItem, type Rect, placeTalk, TALK_TAIL } from './layoutNameplates';

/** Head positions of a 20-seat circle roughly as the camera fit of the art bible puts them. */
function ring(n: number, w: number, h: number, top: number, bottom: number): PlateItem[] {
  const mode = commonPlateMode(n, w, h);
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI / 2 + (i / n) * Math.PI * 2;
    const near = (Math.sin(a) + 1) / 2;
    return {
      id: `p${i}`,
      x: w / 2 + Math.cos(a) * w * 0.42,
      y: top + near * (bottom - top),
      w: i === 0 ? Math.min(150, w * 0.35) : mode === 'pill' ? PILL.w : w < 480 ? 92 : 112,
      h: i === 0 ? 28 : mode === 'pill' ? PILL.h : 24,
      mode: i === 0 ? 'focus' : mode,
      selected: false, speaking: i === 0, mayor: false, hovered: false,
      depth: 30 - near * 20,
      seat: i,
    };
  });
}

for (const [w, h, top, bottom] of [[1280, 800, 270, 620], [390, 844, 440, 640], [844, 390, 100, 290]]) {
  test(`20 players at ${w}x${h}: no plates intersect and none covers the HUD`, () => {
    const hud: Rect[] = [{ x: 0, y: 0, w, h: 56 }, { x: 0, y: h - 70, w, h: 70 }];
    const { placed } = layoutNameplates(ring(20, w, h, top, bottom), { w, h }, hud);
    assert.ok(placed.length >= 18, `only ${placed.length} shown`);
    assert.ok(placed.some((p) => p.id === 'p0' && p.mode === 'focus'));
    for (const [i, a] of placed.entries()) {
      assert.ok(a.x >= 0 && a.x + a.w <= w && a.y >= 0 && a.y + a.h <= h);
      for (const b of hud) assert.ok(!overlaps(a, b), `${a.id} over HUD`);
      for (const b of placed.slice(i + 1)) assert.ok(!overlaps(a, b), `${a.id} x ${b.id}`);
    }
  });
}

test('a plate keeps its offset until it has collided three passes running', () => {
  const [a] = ring(20, 1280, 800, 270, 620).slice(1, 2);
  const item = { ...a, mode: 'name' as const, x: 400, y: 400, w: 90, h: 24, footY: 520 };
  let memory = layoutNameplates([item], { w: 1280, h: 800 }, []).memory;
  // a panel over the head: not another name, so the plate waits before it moves
  const panel = [{ x: 340, y: 370, w: 120, h: 36 }];
  for (let pass = 0; pass < 3; pass++) {
    const res = layoutNameplates([item], { w: 1280, h: 800 }, panel, memory);
    memory = res.memory;
    assert.equal(memory.get(item.id)!.offset > 0, pass === 2);
  }
});

// Held over another name, two plates took turns and crossed for as long as the puppets swayed.
for (const [what, grown] of [['starts speaking', { mode: 'focus' as const, speaking: true, w: 140, h: 28 }], ['turns into a two-line plate', { mode: 'role' as const, w: 140, h: 42 }]] as const) {
  test(`a plate is not held where a neighbour that ${what} now lies`, () => {
    const [a, b] = ring(20, 1280, 800, 270, 620).slice(1, 3);
    const items = [{ ...a, mode: 'name' as const, x: 400, y: 400, w: 90, h: 24, footY: 520, depth: 20 }, { ...b, mode: 'name' as const, x: 500, y: 400, w: 90, h: 24, footY: 520, depth: 10 }];
    const first = layoutNameplates(items, { w: 1280, h: 800 }, []);
    const next = layoutNameplates([items[0], { ...items[1], ...grown }], { w: 1280, h: 800 }, [], first.memory);
    for (const p of next.placed)
      for (const q of next.placed) assert.ok(p === q || !overlaps(p, q, -3), `${p.id} x ${q.id}`);
    assert.equal(next.placed.length, 2);
  });
}

test('common mode by player count and screen', () => {
  assert.equal(commonPlateMode(8, 390, 844), 'name');
  assert.equal(commonPlateMode(12, 390, 844), 'pill');
  assert.equal(commonPlateMode(12, 1280, 800), 'name');
  assert.equal(commonPlateMode(15, 1280, 800), 'pill');
});

test('a plate that would cover a neighbour moves onto its own torso, without a leader line', () => {
  const [a] = ring(8, 1280, 800, 270, 620).slice(2, 3);
  const item = { ...a, x: 400, y: 300, footY: 420 };
  const neighbour = { id: 'other', x: 340, y: 260, w: 120, h: 45 };
  const [p] = layoutNameplates([item], { w: 1280, h: 800 }, [], new Map(), [neighbour]).placed;
  assert.equal(p.y + p.h, 372);
  assert.equal(p.leader, false);
});

test('a plate stays on its own head rather than float up to dodge a neighbour body', () => {
  const [a] = ring(8, 1280, 800, 270, 620).slice(2, 3);
  const item = { ...a, x: 400, y: 300 };
  const neighbour = { id: 'other', x: 340, y: 280, w: 40, h: 45 };
  const [p] = layoutNameplates([item], { w: 1280, h: 800 }, [], new Map(), [neighbour]).placed;
  assert.deepEqual([p.x + p.w / 2, p.y + p.h], [400, 300]);
});

test('a plate that only fits as a pill is never re-inflated by hysteresis', () => {
  const [a] = ring(8, 390, 844, 440, 640).slice(2, 3);
  const item = { ...a, x: 30, y: 500, w: 90, h: 24 }; // wider than the 60px viewport
  let memory = new Map();
  for (let pass = 0; pass < 4; pass++) {
    const res = layoutNameplates([item], { w: 60, h: 844 }, [], memory);
    memory = res.memory;
    for (const p of res.placed) assert.ok(p.x >= 0, `pass ${pass}: ${p.mode} at ${p.x}`);
  }
});

test('a nudged plate returns to its own puppet as soon as there is room', () => {
  const [a] = ring(8, 1280, 800, 270, 620).slice(2, 3);
  const item = { ...a, speaking: true, x: 400, y: 300, footY: 420 };
  const blocked = [{ x: 340, y: 270, w: 120, h: 120 }]; // head, torso
  const under = { x: 340, y: 390, w: 120, h: 60 };
  const first = layoutNameplates([item], { w: 1280, h: 800 }, [...blocked, under]);
  assert.notEqual(first.placed[0].y + first.placed[0].h, 300);
  const [p] = layoutNameplates([item], { w: 1280, h: 800 }, [], first.memory).placed;
  assert.deepEqual([p.x + p.w / 2, p.y + p.h], [400, 300]);
});

test('a plate at the screen edge slides inward and stays on its own head', () => {
  const [a] = ring(8, 390, 844, 440, 640).slice(2, 3);
  const [p] = layoutNameplates([{ ...a, x: 19, y: 549, w: 28, h: 22 }], { w: 390, h: 844 }, []).placed;
  assert.deepEqual([p.x, p.y + p.h, p.leader], [6, 549, false]);
});

test('a name that cannot stay centred at the screen edge becomes the seat number, never cut', () => {
  const [a] = ring(8, 390, 844, 440, 640).slice(2, 3);
  const [p] = layoutNameplates([{ ...a, mode: 'focus', speaking: true, x: 344, y: 500, w: 112, h: 28 }], { w: 390, h: 844 }, []).placed;
  assert.deepEqual([p.x + p.w / 2, p.mode], [344, 'pill']);
  const [q] = layoutNameplates([{ ...a, mode: 'focus', speaking: true, x: 364, y: 500, w: 112, h: 28 }], { w: 390, h: 844 }, []).placed;
  assert.deepEqual([q.x + q.w / 2, q.mode], [364, 'pill']); // too close to the edge for a name
});

test('a two-line plate with no room drops the role, then the name', () => {
  const [a] = ring(8, 390, 844, 440, 640).slice(2, 3);
  const item = { ...a, x: 200, y: 400, w: 90, h: 42, mode: 'role' as const };
  const view = { w: 390, h: 844 };
  const above = { x: 0, y: 0, w: 390, h: 370 }; // only 30px left above the head
  assert.equal(layoutNameplates([item], view, [above]).placed[0].mode, 'name');
  const sides = [{ x: 0, y: 0, w: 180, h: 844 }, { x: 220, y: 0, w: 170, h: 844 }];
  assert.equal(layoutNameplates([item], view, sides).placed[0].mode, 'pill');
});

test('two puppets close together: no plate reads as the other one', () => {
  const [a, b] = ring(8, 1280, 800, 270, 620).slice(1, 3);
  const two = (speaking: boolean, dy: number) => [
    { ...a, mode: 'name' as const, x: 400, y: 300, footY: 420, depth: 10 },
    { ...b, mode: 'name' as const, speaking, x: 436, y: 300 + dy, footY: 420 + dy, depth: 12 },
  ];
  const off = (p: Rect, i: PlateItem) => Math.hypot(p.x + p.w / 2 - i.x, Math.max(0, i.y - 22 - p.y - p.h / 2, p.y + p.h / 2 - i.footY!));
  const hud = [{ x: 0, y: 0, w: 1280, h: 56 }];
  for (const speaking of [false, true])
    for (const dy of [-60, 0, 40])
      for (const face of [[], [{ x: 380, y: 270, w: 80, h: 40 }]]) {
        const items = two(speaking, dy);
        for (const p of layoutNameplates(items, { w: 1280, h: 800 }, hud, new Map(), [], face).placed) {
          const [mine, other] = p.id === items[0].id ? items : [items[1], items[0]];
          assert.ok(off(p, mine) <= off(p, other), `${p.id} ${p.mode} nearer the other (speaking ${speaking}, dy ${dy})`);
          if (!mine.speaking) assert.ok(p.x + p.w / 2 === mine.x && p.y + p.h <= mine.footY!, `${p.id} left its puppet`);
        }
      }
});

test('a bubble stays on screen and moves off another plate', () => {
  const view = { w: 390, h: 844 };
  const edge = placeBubble({ x: 6, y: 300, w: 60, h: 24 }, { w: 160, h: 22 }, view, []);
  assert.equal(edge.x, 6);
  const plate = { x: 150, y: 300, w: 90, h: 24 };
  const neighbour = { x: 140, y: 276, w: 110, h: 24 };
  const moved = placeBubble(plate, { w: 160, h: 22 }, view, [plate, neighbour]);
  assert.ok(!overlaps(moved, neighbour) && !overlaps(moved, plate));
});

test('a focused plate steps over a face before it sits on a HUD button', () => {
  const item: PlateItem = { id: 'p', x: 640, y: 434, footY: 520, w: 82, h: 26, mode: 'focus', selected: true, speaking: false, mayor: false, hovered: false, depth: 10, seat: 2 };
  const button: Rect = { x: 593, y: 383, w: 94, h: 42 };
  const prints: Rect = { x: 380, y: 100, w: 520, h: 283 }; // the vote board: no way up
  const face: Rect = { x: 620, y: 430, w: 40, h: 40 }; // every place below the button touches it
  const [placed] = layoutNameplates([item], { w: 1280, h: 800 }, [button, prints], new Map(), [], [face]).placed;
  assert.ok(!overlaps(placed, button), JSON.stringify(placed));
});

test('a focused plate that only clips the side of a button steps aside', () => {
  const item: PlateItem = { id: 'p', x: 115, y: 587, w: 80, h: 27, mode: 'focus', selected: true, speaking: false, mayor: false, hovered: false, depth: 10, seat: 1 };
  const button: Rect = { x: 148, y: 550, w: 96, h: 44 };
  const board: Rect = { x: 0, y: 100, w: 390, h: 450 };
  const [placed] = layoutNameplates([item], { w: 390, h: 844 }, [button, board]).placed;
  assert.ok(!overlaps(placed, button) && placed.x + placed.w / 2 >= 99, JSON.stringify(placed));
});

test('a focused plate clamped under the clock hangs below it, never under a side drawer', () => {
  const dial: Rect = { x: 130, y: 8, w: 100, h: 106 };
  const side: Rect = { x: 260, y: 0, w: 100, h: 740 };
  const mayor: PlateItem = { id: 'm', x: 180, y: 120, w: 84, h: 28, mode: 'focus', selected: false, speaking: false, mayor: true, hovered: false, depth: 8, seat: 6 };
  const { placed, memory } = layoutNameplates([mayor], { w: 360, h: 740 }, [dial, side]);
  assert.equal(placed.length, 1);
  assert.ok(!overlaps(placed[0], dial), `overlaps dial: ${JSON.stringify(placed[0])}`);
  assert.ok(placed[0].y >= dial.y + dial.h, `y=${placed[0].y}`);
  assert.equal(memory.has('m'), false);
});

test('a focused plate at a side drawer slides out from under it', () => {
  const drawer: Rect = { x: 485, y: 0, w: 359, h: 390 };
  const mayor: PlateItem = { id: 'm', x: 470, y: 100, w: 100, h: 28, mode: 'focus', selected: false, speaking: false, mayor: true, hovered: false, depth: 8, seat: 4 };
  const { placed } = layoutNameplates([mayor], { w: 844, h: 390 }, [drawer]);
  assert.ok(placed.length === 1 && !overlaps(placed[0], drawer), JSON.stringify(placed));
});

// A ghost's mayor plate carries the role line (twice the height). Hung under the clock it must not take anybody's
// face, its own included: go below the chin, then lose the role line, then become the seat number.
const hung = (w: number, h: number, faces: (Rect & { id: string })[], dial: Rect) => {
  const x = dial.x + dial.w / 2;
  const mayor: PlateItem = { id: 'm', x, y: dial.y + dial.h - 10, footY: dial.y + dial.h + 90, w: 120, h: 48, mode: 'role', selected: false, speaking: false, mayor: true, hovered: false, depth: 8, seat: 6 };
  const [p] = layoutNameplates([mayor], { w, h }, [dial], new Map(), [], faces).placed;
  assert.ok(p, 'the mayor keeps a plate');
  for (const r of [dial, ...faces]) assert.ok(!overlaps(p, r), `${JSON.stringify(p)} over ${JSON.stringify(r)}`);
  return p;
};
for (const [w, h, dial] of [[360, 740, { x: 130, y: 8, w: 100, h: 106 }], [740, 360, { x: 335, y: 8, w: 70, h: 70 }]] as const) {
  const under = dial.y + dial.h + 1;
  const cx = dial.x + dial.w / 2;
  test(`a role plate hung under the clock at ${w}x${h}: below its own chin, never over its face`, () => {
    const p = hung(w, h, [{ id: 'm', x: cx - 12, y: under + 2, w: 24, h: 24 }], dial);
    assert.equal(p.mode, 'role');
    assert.ok(p.y > under + 26);
  });
  test(`a role plate hung under the clock at ${w}x${h}: the role line goes first`, () => {
    assert.equal(hung(w, h, [{ id: 'o', x: cx - 12, y: under + 30, w: 24, h: 24 }], dial).mode, 'name');
  });
  test(`a role plate hung under the clock at ${w}x${h}: then only the seat number`, () => {
    const beside = [{ id: 'l', x: cx - 50, y: under, w: 34, h: 40 }, { id: 'r', x: cx + 16, y: under, w: 34, h: 40 }];
    assert.equal(hung(w, h, beside, dial).mode, 'pill');
  });
}

// A clamped spot remembered as offset 0 was drawn unclamped on the next two passes: the plate jumped 5 times a second.
for (const [where, x, y] of [['top', 640, 20], ['left', 4, 400], ['right', 1276, 400], ['bottom', 640, 830]] as const) {
  test(`a focused plate clamped at the ${where} edge stays put pass after pass`, () => {
    const [a] = ring(20, 1280, 800, 270, 620).slice(1, 2);
    const item = { ...a, mode: 'role' as const, speaking: true, selected: true, x, y, w: 112, h: 42, footY: y + 120 };
    let memory: ReturnType<typeof layoutNameplates>['memory'] = new Map();
    const seen = new Set<string>();
    for (let pass = 0; pass < 6; pass++) {
      const res = layoutNameplates([item], { w: 1280, h: 800 }, [], memory);
      memory = res.memory;
      const [p] = res.placed;
      seen.add(`${p.mode} ${p.x},${p.y}`);
      assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 1280 && p.y + p.h <= 800, `off screen: ${p.x},${p.y}`);
    }
    assert.equal(seen.size, 1, [...seen].join(' | '));
  });
}

test('a line wider than the screen has no spot: it would be cut by the edge', () => {
  const view = { w: 360, h: 640 };
  const plate = { x: 150, y: 300, w: 80, h: 24 };
  assert.equal(placeTalk(plate, { w: 384, h: 40 }, view, []), null);
  assert.ok(placeTalk(plate, { w: 340, h: 40 }, view, []));
});

test('a line and its dots sit centred above the plate, or slide and rise just enough to cover nothing', () => {
  const view = { w: 390, h: 844 };
  const plate = { x: 150, y: 300, w: 80, h: 24 };
  for (const size of [{ w: 40, h: 24 }, { w: 160, h: 40 }]) {
    const r = placeTalk(plate, size, view, [plate])!;
    assert.equal(r.x + r.w / 2, 190);
    assert.equal(r.y + r.h, 300 - TALK_TAIL);
    assert.equal(r.x + r.tail, 190);
  }
  // at the edge it slides back on screen, and the tail still points at the plate
  const edge = placeTalk({ x: 340, y: 300, w: 48, h: 24 }, { w: 160, h: 40 }, view, [])!;
  assert.ok(edge.x + edge.w <= view.w);
  assert.equal(edge.x + edge.tail, 364);
  const size = { w: 160, h: 40 };
  const home = placeTalk(plate, size, view, [])!;
  // somebody's face or name beside it: it slides off, its pointer still on its own head
  const beside = { x: 60, y: home.y, w: 60, h: 24 };
  const aside = placeTalk(plate, size, view, [beside])!;
  assert.equal(overlaps(aside, beside), false);
  assert.deepEqual([aside.y, aside.x + aside.tail], [home.y, 190]);
  // something just under it: it rises, never more than 24
  const low = { x: 0, y: home.y + home.h - 10, w: 390, h: 6 };
  assert.equal(placeTalk(plate, size, view, [low])!.y, home.y - 16);
  // no clear spot near its owner: not drawn at all
  assert.equal(placeTalk(plate, size, view, [{ x: 0, y: home.y - 30, w: 390, h: 60 }]), null);
  // nor when the plate is too high for anything above it
  assert.equal(placeTalk({ x: 150, y: 20, w: 80, h: 24 }, size, view, []), null);
});

// A 12-seat table on an upright phone: seat 2 is talking, its name would stand level with the head on its left. The face
// box the layout is given is 13px across, the head drawn there about 21.
test('a name keeps off the whole of a neighbour\'s head, not only the face box', () => {
  const view = { w: 390, h: 844 };
  const item = (id: string, x: number, y: number, mode: 'focus' | 'pill', w: number, h: number): PlateItem => ({
    id, x, y, w, h, mode, selected: false, speaking: mode === 'focus', mayor: false, hovered: false, depth: 10, seat: Number(id),
  });
  const faces = [{ id: '3', x: 9, y: 531, w: 13, h: 13 }, { id: '2', x: 66, y: 570, w: 14, h: 14 }];
  const head = { x: 6, y: 531, w: 19, h: 13 };
  const { placed } = layoutNameplates([item('2', 72, 557, 'focus', 100, 28), item('3', 19, 518, 'pill', PILL.w, PILL.h)], view, [], new Map(), [], faces);
  const talker = placed.find((p) => p.id === '2')!;
  assert.ok(talker, 'the talker keeps a plate');
  assert.ok(!overlaps(talker, head), `the ${talker.mode} plate lies over the head beside it: ${JSON.stringify(talker)}`);
});

// Seat 5 of 20 on a 390px phone: hard against the left edge, with the head of seat 6 over where a number 6px off the
// edge would stand. Its number must be there, and must not read as seat 6's.
const edge = (id: string, x: number, y: number): PlateItem => ({
  id, x, y, footY: y + 40, w: PILL.w, h: PILL.h, mode: 'pill', selected: false, speaking: false, mayor: false, hovered: false, depth: Number(id), seat: Number(id),
});
const middle = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2];
const apart = (a: Rect, b: Rect) => Math.hypot(middle(a)[0] - middle(b)[0], middle(a)[1] - middle(b)[1]);
const heads = [{ id: '6', x: 29, y: 470, w: 13, h: 13 }, { id: '5', x: 8, y: 481, w: 14, h: 14 }];

test('a seat at the edge keeps its number, flush with the screen and over its own head', () => {
  const { placed } = layoutNameplates([edge('5', 14, 480)], { w: 390, h: 844 }, [], new Map(), [], heads);
  const own = placed.find((p) => p.id === '5')!;
  assert.ok(own, 'no number for the seat');
  assert.ok(heads.every((f) => !overlaps(own, f)), `the number lies on a head: ${JSON.stringify(own)}`);
  assert.equal(own.leader, false);
  assert.ok(apart(own, heads[1]) < apart(own, heads[0]), `it reads as seat 6's: ${JSON.stringify(own)}`);
});

test('a number that must stand away has a line, and stands over nobody else', () => {
  // something of the HUD's right where it would sit
  const { placed } = layoutNameplates([edge('5', 14, 480), edge('6', 35, 466)], { w: 390, h: 844 }, [{ x: 0, y: 455, w: 40, h: 75 }], new Map(), [], heads);
  const own = placed.find((p) => p.id === '5')!;
  assert.ok(own, 'no number for the seat');
  assert.equal(own.leader, true, JSON.stringify(own));
  assert.ok(!overlaps(own, { x: 25, y: 442, w: 21, h: 28 }, -4), `it stands on seat 6: ${JSON.stringify(own)}`);
});

// 568x320, 6 seats: the string of lanterns crosses the place over the talker's head; there is room between the two.
test('a talker whose place the lantern string crosses stays under it, not far above on a line', () => {
  const cord = { x: 127, y: 55, w: 315, h: 19 };
  const talker: PlateItem = { id: '2', x: 158, y: 92, footY: 156, w: 101, h: 28, mode: 'focus', selected: false, speaking: true, mayor: false, hovered: false, depth: 10, seat: 1 };
  const { placed } = layoutNameplates([talker], { w: 568, h: 320 }, [cord], new Map(), [], [{ id: '2', x: 152, y: 106, w: 12, h: 12 }], cord);
  assert.deepEqual([placed[0].y, placed[0].leader], [74, false]);
});

test('a talker cut down to its number takes the room its speaker needs', () => {
  const talker: PlateItem = { id: '10', x: 200, y: 200, footY: 250, w: 500, h: 28, mode: 'focus', selected: false, speaking: true, mayor: false, hovered: false, depth: 10, seat: 9 };
  const { placed } = layoutNameplates([talker], { w: 390, h: 844 }, [], new Map());
  assert.deepEqual([placed[0].mode, placed[0].w], ['pill', 37]);
});
