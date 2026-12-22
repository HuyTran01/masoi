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
  /** Screen y under the stool: the plate may sit there when above the head would cover a neighbour. */
  footY?: number;
}

export interface Placed extends Rect {
  id: string;
  mode: PlateMode;
  /** Draw a 1px leader line back to the head when the plate moved far. */
  leader: boolean;
}

export type LayoutMemory = Map<string, { offset: number; bad: number }>;

const OFFSETS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0, -26], [-34, -12], [34, -12], [0, -52], [-68, -12], [68, -12]];
/** Extra places only a focused plate (own seat, chosen, speaking...) is allowed to move to. */
const FOCUS_OFFSETS: ReadonlyArray<readonly [number, number]> = [...OFFSETS, [-90, -40], [90, -40], [0, -84], [-130, -12], [130, -12], [0, 34]];
export const PILL = { w: 28, h: 22 };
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

/** Speech / prop bubbles yield to nameplates: above the owner's plate, else below or beside it, always on screen. */
export function placeBubble(plate: Rect, size: { w: number; h: number }, viewport: { w: number; h: number }, taken: readonly Rect[]): Rect {
  const at = (x: number, y: number): Rect => ({
    x: Math.max(MARGIN, Math.min(viewport.w - MARGIN - size.w, x)),
    y: Math.max(MARGIN, Math.min(viewport.h - MARGIN - size.h, y)),
    ...size,
  });
  const centred = plate.x + plate.w / 2 - size.w / 2;
  const above = plate.y - size.h - 2;
  const options = [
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

export function layoutNameplates(
  items: readonly PlateItem[],
  viewport: { w: number; h: number },
  blocked: readonly Rect[],
  prev: LayoutMemory = new Map(),
  /** Other players' bodies: avoided when there is room, never a reason to hide a plate. */
  bodies: ReadonlyArray<Rect & { id: string }> = []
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

  for (const item of order) {
    const under = FOCUS_OFFSETS.length;
    const onBack = under + 1; // on its own torso: covers no face and cannot be read as anyone else's
    const delta = (offset: number, h: number): readonly [number, number] =>
      offset === under ? [0, (item.footY ?? item.y) - item.y + h]
      : offset === onBack ? [0, ((item.footY ?? item.y) - item.y) * 0.6]
      : FOCUS_OFFSETS[offset];
    const box = (offset: number, w: number, h: number): Rect => {
      const [dx, dy] = delta(offset, h);
      // Slide in from the screen edge rather than fail by a few pixels and get nudged onto a neighbour.
      const x = Math.max(MARGIN, Math.min(viewport.w - MARGIN - w, item.x + dx - w / 2));
      return { x, y: item.y + dy - h, w, h };
    };
    const inside = (r: Rect) =>
      r.x >= MARGIN && r.y >= MARGIN && r.x + r.w <= viewport.w - MARGIN && r.y + r.h <= viewport.h - MARGIN;
    const clear = (r: Rect) => inside(r) && !placed.some((p) => overlaps(r, p, 3));
    const free = (r: Rect) => clear(r) && !blocked.some((b) => overlaps(r, b));
    const take = (offset: number, mode: PlateMode, w: number, h: number, bad = 0) => {
      const r = box(offset, w, h);
      placed.push({ id: item.id, mode, leader: offset < under && Math.hypot(...FOCUS_OFFSETS[offset]) > 20, ...r });
      memory.set(item.id, { offset, bad });
    };
    // Above the head, on the torso, under the stool, or nudged.
    const near = [...(isFocus(item) || item.mode === 'role' ? FOCUS_OFFSETS : OFFSETS).keys()]; // two-line plates need the room
    const tries = item.footY === undefined ? near : [near[0], onBack, under, ...near.slice(1)];
    const offBodies = (r: Rect) => free(r) && !bodies.some((b) => b.id !== item.id && overlaps(r, b));
    // Only places touching your own puppet (head, torso, stool) are worth dodging a neighbour's body for;
    // a plate nudged further away reads as someone else's.
    const home = tries.find((k) => (k === 0 || k === onBack || k === under) && offBodies(box(k, item.w, item.h))) ?? -1;
    const before = prev.get(item.id);
    // Hysteresis: keep last offset; move only after three colliding passes in a row. A nudge is not kept once
    // a place on the puppet itself opens up: camera moves would otherwise pin plates over neighbours.
    const nudged = before && before.offset !== 0 && before.offset !== onBack && before.offset !== under;
    if (before && !(nudged && home >= 0)) {
      if (free(box(before.offset, item.w, item.h))) {
        take(before.offset, item.mode, item.w, item.h);
        continue;
      }
      if (before.bad < 2) {
        take(before.offset, item.mode, item.w, item.h, before.bad + 1);
        continue;
      }
    }
    const offset = (k: number) => tries[k];
    const fit = (w: number, h: number, test = free) => {
      const k = tries.findIndex((_, j) => test(box(offset(j), w, h)));
      return k < 0 ? -1 : offset(k);
    };
    let full = home >= 0 ? home : fit(item.w, item.h);
    // A focused plate may sit over a face or panel rather than over another plate.
    if (full < 0 && isFocus(item)) full = fit(item.w, item.h, clear);
    if (full >= 0) {
      take(full, item.mode, item.w, item.h);
      continue;
    }
    if (isFocus(item)) {
      // A focused plate is never hidden: clamp it on screen and let later plates give way.
      const r = box(0, item.w, item.h);
      r.x = Math.min(viewport.w - MARGIN - r.w, Math.max(MARGIN, r.x));
      r.y = Math.min(viewport.h - MARGIN - r.h, Math.max(MARGIN, r.y));
      placed.push({ id: item.id, mode: item.mode, leader: false, ...r });
      memory.set(item.id, { offset: 0, bad: 0 });
      continue;
    }
    if (item.mode === 'role') {
      // Never down to a bare number: a two-line plate drops the role line and keeps the name.
      const k = fit(item.w, NAME_H);
      if (k >= 0) take(k, 'name', item.w, NAME_H);
      else {
        const r = box(0, item.w, NAME_H);
        placed.push({ id: item.id, mode: 'name', leader: false, ...r, y: Math.max(MARGIN, r.y) });
      }
      memory.delete(item.id);
      continue;
    }
    const small = fit(PILL.w, PILL.h);
    if (small >= 0) {
      take(small, 'pill', PILL.w, PILL.h);
      memory.delete(item.id); // else hysteresis re-inflates the pill to full width at a spot that only fit the pill
    }
  }
  return { placed, memory };
}
