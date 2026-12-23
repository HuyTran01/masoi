/** Pure sizing and vote-summary rules for the seat tiles (art bible 6.7 / 7.9). */

export type HudKind = 'L' | 'P' | 'S';

/** L: desktop/tablet, P: portrait phone, S: short (landscape phone, open keyboard). */
export const hudKind = (w: number, h: number): HudKind => (h <= 500 ? 'S' : w / h < 0.8 ? 'P' : 'L');

/** Seats get their own row above the buttons: always on portrait phones, and on short screens beside an open drawer. */
export const stackedDock = (kind: HudKind, freeWidth: number) => kind === 'P' || (kind === 'S' && freeWidth < 640);

/** Short landscape: two rows of seats are wider than the room beside the buttons, so they take a row of their own. */
export const seatsNeedOwnRow = (n: number, besideWidth: number) => Math.ceil(n / 2) * 48 - 4 > besideWidth;

/** How many voter seals to draw; `more` > 0 becomes a "+N" chip. */
export function sealSlots(voters: number, kind: HudKind, width: number): { shown: number; more: number } {
  // Wide desktop prints hold two rows of four 24px seals; phones and 20-seat prints hold one short row.
  const room = kind === 'L' && width >= 100 ? 8 : Math.max(2, Math.min(4, Math.floor(width / 21)));
  return voters <= room ? { shown: voters, more: 0 } : { shown: room - 1, more: voters - room + 1 };
}

/** Everyone tied on the highest weighted count. */
export function voteLeaders(votes: Record<string, number>, ignore: string): string[] {
  const entries = Object.entries(votes).filter(([id, n]) => id !== ignore && n > 0);
  const top = Math.max(0, ...entries.map(([, n]) => n));
  return entries.filter(([, n]) => n === top).map(([id]) => id);
}

export interface PrintSpec {
  w: number;
  h: number;
  face: number;
  cols: number;
  gap: number;
  named: boolean;
}

/** Voting prints: one row or a grid that never scrolls, 4 to 20 seats. */
export function printSpec(kind: HudKind, n: number, width: number): PrintSpec {
  const half = Math.ceil(n / 2);
  const s: PrintSpec =
    kind === 'P'
      ? n <= 8
        ? { w: 87, h: 84, face: 44, cols: 4, gap: 7, named: true }
        : n <= 10
        ? { w: 70, h: 86, face: 48, cols: 5, gap: 5, named: true }
        : { w: 72, h: 74, face: 36, cols: 5, gap: 3, named: true } // wide enough for "Minh Hoàng" on one line
      : kind === 'S'
      ? n <= 8
        ? { w: 80, h: 84, face: 44, cols: n, gap: 9, named: true }
        : n <= 10
        ? { w: 72, h: 80, face: 44, cols: n, gap: 6, named: true }
        : { w: 76, h: 74, face: 38, cols: half, gap: 5, named: true }
      : n <= 8
      ? { w: 124, h: 176, face: 100, cols: n, gap: 14, named: true }
      : n <= 10
      ? { w: 108, h: 164, face: 88, cols: n, gap: 8, named: true }
      : { w: 84, h: 138, face: 66, cols: half, gap: 8, named: true };
  // Narrow windows (tablet, open drawer): shrink to fit instead of overflowing.
  const max = Math.floor((width - 16 - (s.cols - 1) * s.gap) / s.cols);
  if (max >= s.w) return s;
  const w = Math.max(44, max);
  return { ...s, w, face: Math.min(s.face, w - 6), named: s.named && w >= 64 };
}

export interface ChipSpec {
  w: number;
  face: number;
  named: boolean;
  gap: number;
  /** 0 = single horizontally scrolling row. */
  cols: number;
}

/** Dock seats. `picking` = the viewer has to choose someone right now. */
export function chipSpec(kind: HudKind, n: number, width: number, picking: boolean, short = false): ChipSpec {
  const fit = (cols: number, gap: number) => Math.floor((width - gap * (cols - 1)) / cols);
  if (kind === 'P') {
    // Picking: a named grid that never scrolls; otherwise one small row.
    // short phones (360x640): smaller faces so a third of the screen still shows the village
    if (picking && n <= 8) return { w: Math.min(82, fit(4, 5)), face: short ? 36 : 44, named: true, gap: 6, cols: 4 };
    if (picking && n <= 12) return { w: fit(6, 4), face: short ? 36 : 44, named: true, gap: 4, cols: 6 };
    if (picking) return { w: fit(7, 3), face: 44, named: false, gap: 3, cols: 7 };
    const w = n <= 8 ? Math.min(60, Math.floor((width - 8 - 2 * (n - 1)) / n)) : 45; // the row has 4px side padding
    return { w, face: Math.min(46, w), named: false, gap: 2, cols: 0 };
  }
  const gap = kind === 'S' ? 4 : n <= 12 ? 7 : 3;
  // one row, else two, else as many rows as it takes: never a grid wider than its frame
  const cols = fit(n, gap) >= 44 ? n : Math.min(Math.ceil(n / 2), Math.floor((width + gap) / (44 + gap)));
  const w = Math.max(44, Math.min(kind === 'S' ? 46 : 80, fit(cols, gap)));
  const face = Math.min(w, kind === 'S' ? 46 : cols === n ? 72 : 56);
  return { w, face, named: kind === 'L' && w >= 66, gap, cols };
}

/** A name never breaks in the middle of a sentence. */
export const nbsp = (name: string) => name.replace(/ /g, '\u00a0');
export const keepNames = (text: string, names: string[]) => names.reduce((s, n) => s.split(n).join(nbsp(n)), text);

/** Who the action button names. The second bite belongs to the pack: it never rides along on another role's button. */
export const actionTargets = (stepKey: string, selected: string, second: string | null): string[] =>
  stepKey === 'werewolf' && second ? [selected, second] : [selected];
