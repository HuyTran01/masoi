/** Pure nameplate layout (art bible 1.5): greedy placement, no overlaps, no roles involved. */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PlateMode = 'pill' | 'name' | 'focus' | 'role' | 'dead';

export interface PlateItem {
  id: string;
  /** Anchor: bottom centre of the plate, just above the head. */
  x: number;
  y: number;
  w: number;
  h: number;
  mode: PlateMode;
  selected: boolean;
  speaking: boolean;
  mayor: boolean;
  hovered: boolean;
  /** Camera distance. */
  depth: number;
  seat: number;
  /** Screen y under the stool: the lower end of the puppet on screen. */
  footY?: number;
}

export interface Placed extends Rect {
  id: string;
  mode: PlateMode;
  /** Draw a 1px leader line back to the head when the plate moved far. */
  leader: boolean;
  /** Where that line runs, from the foot of the plate to the owner's head. */
  line?: { x: number; y: number; toX: number; toY: number };
}

export type LayoutMemory = Map<string, { offset: number; bad: number }>;

/** Places a focused plate (chosen, speaking...) may move to: straight up only, sideways reads as the neighbour's. */
const FOCUS_OFFSETS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0, -26], [0, -52], [0, -84]];
export const PILL = { w: 28, h: 22 };
/** A talker cut down to its number still shows the speaker beside it. */
const SPOKEN_W = 37;
const NAME_H = 24;
const MARGIN = 6;

export const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/** Default chip for ordinary seats: the name, or just the seat number on crowded / small screens. */
export function commonPlateMode(players: number, width: number, height: number): 'pill' | 'name' {
  if (players > 14) return 'pill';
  return players > 10 && (width < 480 || height < 480) ? 'pill' : 'name';
}

const isFocus = (i: PlateItem) => i.selected || i.speaking || i.mayor || i.hovered;

/**
 * Speech / prop bubbles yield to nameplates: above the owner's plate, else below or beside it, always on screen.
 * `spots`: the only places to choose from, best first.
 */
export function placeBubble(plate: Rect, size: { w: number; h: number }, viewport: { w: number; h: number }, taken: readonly Rect[], spots?: readonly Rect[]): Rect {
  const at = (x: number, y: number): Rect => ({
    x: Math.max(MARGIN, Math.min(viewport.w - MARGIN - size.w, x)),
    y: Math.max(MARGIN, Math.min(viewport.h - MARGIN - size.h, y)),
    ...size,
  });
  const centred = plate.x + plate.w / 2 - size.w / 2;
  const above = plate.y - size.h - 2;
  const options = spots ?? [
    at(centred, above),
    at(centred, plate.y + plate.h + 2),
    at(plate.x + plate.w + 4, plate.y),
    at(plate.x - size.w - 4, plate.y),
    ...[1, 2, 3].flatMap((k) => [0, -0.6, 0.6].map((dx) => at(centred + dx * size.w, above - k * (size.h + 4)))),
  ];
  // Crowded: no free spot, so take the one that hides the least.
  const hidden = (r: Rect) =>
    taken.reduce((sum, t) => sum + (overlaps(r, t) ? (Math.min(r.x + r.w, t.x + t.w) - Math.max(r.x, t.x)) * (Math.min(r.y + r.h, t.y + t.h) - Math.max(r.y, t.y)) : 0), 0);
  return options.reduce((best, o) => (hidden(o) < hidden(best) ? o : best));
}

/** Room under a spoken line's bubble for its tail. */
export const TALK_TAIL = 7;
/** How far a line may rise off its owner's plate and still read as theirs. */
const TALK_LIFTS = [0, 8, 16, 24];

/**
 * A spoken line, and the dots before it, sit right above their owner's plate so both show in one place. The bubble
 * may slide sideways as far as its pointer still reaches the owner, or rise a little, to stay off everything in
 * `taken` (faces, bodies, plates, buttons, other lines). No such spot: null, and the plate says who is talking.
 * `tail` = where the pointer sits under the bubble.
 */
export function placeTalk(plate: Rect, size: { w: number; h: number }, viewport: { w: number; h: number }, taken: readonly Rect[]): (Rect & { tail: number }) | null {
  if (size.w > viewport.w - 2 * MARGIN) return null; // the wide shapes of a long line do not fit a phone held upright
  const centre = plate.x + plate.w / 2;
  const onScreen = (x: number) => Math.max(MARGIN, Math.min(viewport.w - MARGIN - size.w, x));
  const home = onScreen(centre - size.w / 2);
  // beside whatever is in the way, the nearest to centred first; the pointer may aim anywhere within the owner's plate
  const reach = size.w / 2 - 10 + Math.max(0, plate.w / 2 - 6);
  const xs = [home, ...taken.flatMap((o) => [o.x - size.w, o.x + o.w]).map(onScreen)]
    .filter((x) => Math.abs(x + size.w / 2 - centre) <= reach)
    .sort((a, b) => Math.abs(a - home) - Math.abs(b - home));
  const spots = TALK_LIFTS.flatMap((lift) => xs.map((x) => ({ x, y: plate.y - size.h - TALK_TAIL - lift, ...size }))).filter((s) => s.y >= MARGIN);
  if (!spots.length) return null;
  const r = placeBubble(plate, size, viewport, taken, spots);
  return taken.some((t) => overlaps(r, t)) ? null : { ...r, tail: Math.max(10, Math.min(size.w - 10, centre - r.x)) };
}

export function layoutNameplates(
  items: readonly PlateItem[],
  viewport: { w: number; h: number },
  blocked: readonly Rect[],
  prev: LayoutMemory = new Map(),
  /** Other players' bodies: avoided when there is room, never a reason to hide a plate. */
  bodies: ReadonlyArray<Rect & { id: string }> = [],
  /** Faces: avoided like `blocked`. Another player's face (one with an `id`) is never covered for lack of room. */
  faces: ReadonlyArray<Rect & { id?: string }> = [],
  /** The lantern string, also in `blocked`: a seat number lies over it before a chair goes without one. */
  cord?: Rect
): { placed: Placed[]; memory: LayoutMemory } {
  const order = [...items].sort(
    (a, b) =>
      Number(b.selected) - Number(a.selected) ||
      Number(b.speaking) - Number(a.speaking) ||
      Number(b.mayor) - Number(a.mayor) ||
      Number(b.hovered) - Number(a.hovered) ||
      a.depth - b.depth ||
      a.seat - b.seat
  );
  const placed: Placed[] = [];
  const memory: LayoutMemory = new Map();
  // Each puppet as a head-to-stool line, to tell whose a plate reads as.
  const spine = (i: PlateItem) => ({ id: i.id, x: i.x, top: i.y - PILL.h, bottom: i.footY ?? i.y });
  const spines = [
    ...items.map(spine),
    ...bodies.filter((b) => !items.some((i) => i.id === b.id)).map((b) => ({ id: b.id, x: b.x + b.w / 2, top: b.y, bottom: b.y + b.h })),
  ];
  const gap = (r: Rect, s: { x: number; top: number; bottom: number }) =>
    Math.hypot(r.x + r.w / 2 - s.x, Math.max(0, s.top - r.y - r.h / 2, r.y + r.h / 2 - s.bottom));

  for (const raw of order) {
    // Slid sideways off a screen edge a plate reads as the neighbour's: when the whole name cannot stay centred
    // the plate becomes the seat number (a cut "4 Mi…" names nobody). The one you picked keeps its name.
    const half = Math.min(raw.x - MARGIN, viewport.w - MARGIN - raw.x);
    const item =
      raw.selected || raw.mode === 'pill' || half * 2 >= raw.w ? raw
      : { ...raw, mode: 'pill' as const, ...PILL, w: raw.speaking ? SPOKEN_W : PILL.w, speaking: false, mayor: false, hovered: false };
    const onBack = FOCUS_OFFSETS.length; // on its own torso: covers no face and cannot be read as anyone else's
    const chin = faces.find((f) => f.id === item.id);
    const delta = (offset: number): readonly [number, number] =>
      offset === onBack ? [0, ((item.footY ?? item.y) - item.y) * 0.6] : FOCUS_OFFSETS[offset];
    const box = (offset: number, w: number, h: number): Rect => {
      const [dx, dy] = delta(offset);
      // Slide in from the screen edge rather than fail by a few pixels and get nudged onto a neighbour.
      const x = Math.max(MARGIN, Math.min(viewport.w - MARGIN - w, item.x + dx - w / 2));
      // a far puppet is smaller than its plate: on the torso it starts under the chin
      const y = offset === onBack && chin ? Math.max(item.y + dy - h, chin.y + chin.h + 1) : item.y + dy - h;
      const r = { x, y, w, h };
      // A focused plate that only clips the side of a panel steps a few pixels aside: it still reads as its own.
      if (isFocus(item))
        for (const b of blocked.filter((b) => overlaps(r, b))) {
          const aside = r.x + w / 2 < b.x + b.w / 2 ? b.x - w : b.x + b.w;
          if (Math.abs(aside - x) <= 16) r.x = aside;
        }
      return r;
    };
    const inside = (r: Rect) =>
      r.x >= MARGIN && r.y >= MARGIN && r.x + r.w <= viewport.w - MARGIN && r.y + r.h <= viewport.h - MARGIN;
    const clear = (r: Rect) => inside(r) && !placed.some((p) => overlaps(r, p, 3));
    // A face box is 13px where the head drawn is about 21: a name keeps off all of a neighbour's head. A number is
    // narrow enough to stand beside the box as it is.
    const grown = item.mode === 'pill' ? 0 : 0.3;
    const onOther = (r: Rect) =>
      faces.some((f) => f.id !== undefined && f.id !== item.id && overlaps(r, { x: f.x - f.w * grown, y: f.y, w: f.w * (1 + 2 * grown), h: f.h }));
    const open = (r: Rect) => clear(r) && !blocked.some((b) => overlaps(r, b)) && !onOther(r);
    // People call chairs by number, so a number on the wrong head is worse than none: without a line it stands only
    // where the nearest head is its owner's.
    const away = (r: Rect, f: Rect) => Math.hypot(r.x + r.w / 2 - f.x - f.w / 2, r.y + r.h / 2 - f.y - f.h / 2);
    const others = faces.filter((f) => f.id !== undefined && f.id !== item.id);
    const mine = (r: Rect) => {
      const d = away(r, chin ?? { x: item.x, y: item.y, w: 0, h: 0 });
      return others.every((f) => away(r, f) > d + 3); // a near tie reads either way
    };
    // straight over another head a plate that stands on a line reads as that head's
    const above = (r: Rect) => others.some((f) => overlaps(r, { x: f.x - f.w * 0.3, y: f.y - 28, w: f.w * 1.6, h: 28 }, -3));
    const free = (r: Rect) => open(r) && !faces.some((b) => overlaps(r, b)) && (item.mode !== 'pill' || mine(r));
    const own = (r: Rect) => spines.every((s) => s.id === item.id || gap(r, s) > gap(r, spine(item)));
    const take = (offset: number, mode: PlateMode, w: number, h: number, bad = 0) => {
      const r = box(offset, w, h);
      placed.push({ id: item.id, mode, leader: offset < onBack && Math.hypot(...FOCUS_OFFSETS[offset]) > 20, ...r });
      memory.set(item.id, { offset, bad });
    };
    // A focused (wide) plate keeps off the heads where other seat numbers go.
    const heads = isFocus(item) ? items.filter((i) => i.id !== item.id && i.mode === 'pill').map((i) => ({ x: i.x - PILL.w / 2, y: i.y - PILL.h, w: PILL.w, h: PILL.h })) : [];
    const roomy = (r: Rect) => free(r) && !heads.some((h) => overlaps(r, h, 3));
    // The lantern string crosses the spot over its head: a talker stays by it, just under the string, if that still
    // clears its face, and only climbs above the string on a line when it does not.
    if (isFocus(item) && cord && chin && overlaps(box(0, item.w, item.h), cord)) {
      const under = { ...box(0, item.w, item.h), y: cord.y + cord.h };
      if (under.y + under.h <= chin.y && free(under)) {
        placed.push({ id: item.id, mode: item.mode, leader: false, ...under });
        memory.delete(item.id);
        continue;
      }
    }
    // A focused plate may move anywhere that still reads as its own puppet's; an ordinary one only sits on its
    // head or torso, and a seat number only on the head.
    const noBack = item.footY === undefined || item.mode === 'role';
    const sits = noBack || item.mode === 'pill' ? [0] : [0, onBack];
    const tries = !isFocus(item)
      ? sits.filter((k) => Math.abs(box(k, item.w, item.h).x + item.w / 2 - item.x) <= 16)
      : [...(noBack ? [0] : [0, onBack]), ...[...FOCUS_OFFSETS.keys()].slice(1)].filter(
          (k) => k === 0 || (own(box(k, item.w, item.h)) && (k === onBack || !above(box(k, item.w, item.h))))
        );
    const offBodies = (r: Rect) => free(r) && !bodies.some((b) => b.id !== item.id && overlaps(r, b));
    // Only places touching your own puppet (head, torso, stool) are worth dodging a neighbour's body for;
    // a plate nudged further away reads as someone else's.
    const home = tries.find((k) => (k === 0 || k === onBack) && offBodies(box(k, item.w, item.h))) ?? -1;
    const before = prev.get(item.id);
    // Hysteresis: keep last offset; move only after three passes in a row over a face or a panel. A nudge is not
    // kept once a place on the puppet itself opens up: camera moves would otherwise pin plates over neighbours.
    // Over another plate nothing is kept: two plates took turns holding and crossed for as long as puppets swayed.
    const nudged = before && before.offset !== 0 && before.offset !== onBack;
    if (before && tries.includes(before.offset) && !(nudged && home >= 0)) {
      if (roomy(box(before.offset, item.w, item.h))) {
        take(before.offset, item.mode, item.w, item.h);
        continue;
      }
      if (before.bad < 2 && !placed.some((p) => overlaps(box(before.offset, item.w, item.h), p, -3))) {
        take(before.offset, item.mode, item.w, item.h, before.bad + 1);
        continue;
      }
    }
    const offset = (k: number) => tries[k];
    const fit = (w: number, h: number, test = free) => {
      const k = tries.findIndex((_, j) => test(box(offset(j), w, h)));
      return k < 0 ? -1 : offset(k);
    };
    let full = heads.length ? fit(item.w, item.h, roomy) : -1;
    if (full < 0) full = home >= 0 ? home : fit(item.w, item.h);
    // A focused plate may sit over a face rather than over another plate, and over a HUD panel only when even
    // that fails: the panel can be a button ("who voted whom").
    if (full < 0 && isFocus(item)) full = fit(item.w, item.h, open);
    if (full < 0 && item.selected) full = fit(item.w, item.h, (r) => clear(r) && !onOther(r));
    if (full >= 0) {
      take(full, item.mode, item.w, item.h);
      continue;
    }
    if (isFocus(item)) {
      // A focused plate is never hidden: clamp it on screen and let later plates give way. Clamped under the clock it
      // would name nobody, so it hangs below that panel instead: there it takes no face, not even its own (below the
      // chin), and gives up the role line, then the name, before it gives up the place.
      const sizes: [number, number, PlateMode][] = [[item.w, item.h, item.mode]];
      if (item.mode === 'role') sizes.push([item.w, NAME_H, 'name']);
      sizes.push([item.speaking ? SPOKEN_W : PILL.w, PILL.h, 'pill']);
      const done = sizes.some(([w, h, mode]) => {
        const r = box(0, w, h);
        const [x0, y0] = [r.x, r.y];
        r.x = Math.min(viewport.w - MARGIN - w, Math.max(MARGIN, r.x));
        r.y = Math.min(viewport.h - MARGIN - h, Math.max(MARGIN, r.y));
        const clampedY = r.y;
        for (const b of blocked) if (b.y + b.h <= viewport.h / 3 && overlaps(r, b)) r.y = b.y + b.h + 1;
        if (r.y !== clampedY && chin && overlaps(r, chin)) r.y = chin.y + chin.h + 1;
        // A tall side drawer is the screen's edge to a puppet left of it: slide the name out from under it.
        for (const b of blocked) if (b.h > viewport.h / 2 && item.x < b.x && overlaps(r, b)) r.x = b.x - w - 1;
        const moved = r.x !== x0 || r.y !== y0;
        // where it stands, only the full plate is tried: the smaller ones have their own places below
        if (!moved && mode !== item.mode) return false;
        // ...except onto another name or face: then it is a seat number (the button still names your pick).
        if (placed.some((p) => overlaps(r, p)) || onOther(r)) return false;
        if (moved && (!inside(r) || [...faces, ...blocked].some((b) => overlaps(r, b)))) return false;
        placed.push({ id: item.id, mode, leader: false, ...r });
        // a moved spot is not remembered, or the next passes would hold the covered one
        if (moved) memory.delete(item.id);
        else memory.set(item.id, { offset: 0, bad: 0 });
        return true;
      });
      if (done) continue;
    }
    if (item.mode === 'role' || item.mode === 'focus') {
      const k = fit(item.w, NAME_H); // drop the role line, or the speaking plate's extra height, before the name
      if (k >= 0) {
        take(k, 'name', item.w, NAME_H);
        memory.delete(item.id);
        continue;
      }
    }
    // No room for more: just the seat number, on the head (over a face if it must), else torso, else just higher.
    // It may touch its neighbours and slide half its width, as long as it still reads as this puppet's. A full table on
    // a phone can leave a seat no such spot, and every chair needs its number: then it lies over the lantern string,
    // sits flush with the screen's edge, and last of all stands away with a line down to its owner.
    const wide = raw.mode === 'pill' ? Math.max(PILL.w, raw.w) : raw.speaking ? SPOKEN_W : PILL.w; // a number with its speaker is wider
    // Straight over another head, or on the spot where another's number belongs, it would read as theirs.
    const theirs = (r: Rect) =>
      above(r) ||
      items.some((i) => i.id !== item.id && overlaps(r, { x: i.x - PILL.w / 2, y: i.y - PILL.h, w: PILL.w, h: PILL.h }, -3));
    const usable = (r: Rect, onCord: boolean) =>
      r.x >= 0 && r.y >= MARGIN && r.x + r.w <= viewport.w && r.y + r.h <= viewport.h - MARGIN &&
      !placed.some((p) => overlaps(r, p, -2)) && !blocked.some((b) => !(onCord && b === cord) && overlaps(r, b)) &&
      !faces.some((f) => f.id !== undefined && overlaps(r, f));
    const put = (r: Rect, leader: boolean) => {
      placed.push({ id: item.id, mode: 'pill', leader, ...r });
      memory.delete(item.id); // else hysteresis re-inflates the pill to full width at a spot that only fit the pill
    };
    const near = [0, ...(item.footY === undefined ? [] : [onBack]), 1].flatMap((k) =>
      [0, -14, 14].map((dx) => {
        const r = box(k, wide, PILL.h);
        r.x += dx;
        return { r, moved: Boolean(k || dx) };
      }));
    const flush = { x: Math.max(0, Math.min(viewport.w - wide, item.x - wide / 2)), y: item.y - PILL.h, w: wide, h: PILL.h };
    const spot =
      [false, true].flatMap((onCord) => near.filter(({ r, moved }) => inside(r) && usable(r, onCord) && mine(r) && (!moved || (own(r) && !theirs(r)))))[0]?.r ??
      (usable(flush, true) && mine(flush) ? flush : undefined);
    if (spot) {
      put(spot, false);
      continue;
    }
    // better up a floor than sideways, and never with the line drawn through somebody's head or plate if it can be helped
    const through = (r: Rect) =>
      [0.2, 0.4, 0.6, 0.8].some((t) => {
        const [px, py] = [r.x + r.w / 2 + (item.x - r.x - r.w / 2) * t, r.y + r.h + (item.y - r.y - r.h) * t];
        return (
          others.some((f) => px > f.x - f.w * 0.3 && px < f.x + f.w * 1.3 && py > f.y && py < f.y + f.h) ||
          placed.some((p) => px > p.x && px < p.x + p.w && py > p.y && py < p.y + p.h)
        );
      });
    const cost = (r: Rect) => (through(r) ? 1000 : 0) + Math.abs(r.x + r.w / 2 - item.x) * 2 + Math.abs(r.y + r.h - item.y);
    const line = [0, 1, 2, 3]
      .flatMap((row) => [0, -14, 14, -28, 28, -42, 42, -56, 56, -70, 70, -84, 84].map((dx) => ({
        x: Math.max(2, Math.min(viewport.w - 2 - wide, item.x + dx - wide / 2)),
        y: item.y - PILL.h - row * 26,
        w: wide,
        h: PILL.h,
      })))
      .filter((r) => usable(r, true) && !theirs(r))
      .sort((a, b) => cost(a) - cost(b))[0];
    // and where not even that fits, the nearest spot that still reads as this puppet's, on a line
    const last = line ?? near.find(({ r, moved }) => inside(r) && usable(r, true) && (!moved || own(r)))?.r;
    if (last) put(last, true);
  }
  // A line from a moved plate keeps off the other plates: it may leave any point of the plate's foot and end anywhere
  // across its owner's head. 5px from the middle of a 2px line with its dark rim leaves 1px clear, with room for
  // rounding and a plate drawn a little wider than it was counted. Measured where the plates are drawn: on a whole
  // pixel at the middle of their foot.
  const drawn = placed.map((p) => ({ ...p, x: Math.round(p.x + p.w / 2) - p.w / 2, y: Math.round(p.y + p.h) - p.h }));
  for (const [n, p] of placed.entries()) {
    if (!p.leader) continue;
    const at = drawn[n];
    const item = items.find((i) => i.id === p.id)!;
    const head = faces.find((f) => f.id === p.id) ?? { x: item.x, y: item.y, w: 0 };
    const y = at.y + at.h;
    // only the plates the line could pass within 5px of: the rest cannot change the answer, and a phone runs this 15 times a second
    const near = drawn.filter((o) => o !== at && o.x < Math.max(at.x + at.w, head.x + head.w) + 5 && o.x + o.w > Math.min(at.x, head.x) - 5 && o.y < Math.max(y, head.y) + 5 && o.y + o.h > Math.min(y, head.y) - 5);
    let best = -1;
    for (let off = 0; off <= p.w / 2 - 3 && best < 5; off += 1) {
      for (const x of [at.x + at.w / 2 - off, at.x + at.w / 2 + off]) {
        for (const toX of [0.5, 0.3, 0.7, 0.15, 0.85].map((k) => head.x + head.w * k)) {
          let clear = 5;
          for (let t = 0; t <= 1 && clear > best; t += 1 / 16) {
            const [px, py] = [x + (toX - x) * t, y + (head.y - y) * t];
            for (const o of near) clear = Math.min(clear, Math.hypot(Math.max(o.x - px, 0, px - o.x - o.w), Math.max(o.y - py, 0, py - o.y - o.h)));
          }
          if (clear > best) [best, p.line] = [clear, { x, y, toX, toY: head.y }];
        }
      }
    }
  }
  return { placed, memory };
}
