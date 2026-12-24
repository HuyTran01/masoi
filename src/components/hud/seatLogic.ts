/** Pure sizing and vote-summary rules for the seat tiles (art bible 6.7 / 7.9). */

export type HudKind = 'L' | 'P' | 'S';

/** L: desktop/tablet, P: portrait phone, S: short (landscape phone, open keyboard). */
export const hudKind = (w: number, h: number): HudKind => (h <= 500 ? 'S' : w / h < 0.8 ? 'P' : 'L');

/** Seats get their own row above the buttons: always on portrait phones, and on short screens beside an open drawer. */
export const stackedDock = (kind: HudKind, freeWidth: number) => kind === 'P' || (kind === 'S' && freeWidth < 640);

/** Human players who left the room or lost their connection. No room state, or a bot, is never "gone". */
export const goneSeats = (
  members: { id: string; connected?: boolean }[] | undefined,
  players: { id: string; isBot?: boolean }[]
): string[] =>
  members
    ? players.filter((p) => !p.isBot && (members.find((m) => m.id === p.id) ?? { connected: false }).connected === false).map((p) => p.id)
    : [];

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
  /** The face sits beside the name and the votes: a big desktop village, two rows that stay low over it. */
  row?: boolean;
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
      : { w: 128, h: 52, face: 48, cols: half, gap: 6, named: true, row: true };
  // Narrow windows (tablet, open drawer): shrink to fit instead of overflowing.
  const max = Math.floor((width - 16 - (s.cols - 1) * s.gap) / s.cols);
  if (max >= s.w) return s;
  // A row print needs room for a name beside the face: a third row before it gets narrower than that.
  if (s.row && max < 104) {
    const cols = Math.ceil(n / 3);
    return { ...s, cols, w: Math.min(s.w, Math.floor((width - 16 - (cols - 1) * s.gap) / cols)) };
  }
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
  /** 9+ on an upright phone: everyone on screen in rows, nothing to swipe; the 3D camera makes room. */
  stacked?: boolean;
  /** Cards wide enough that the name under them takes one line, so two rows stay low. */
  oneLine?: boolean;
}

/** Dock seats. `picking` = the viewer has to choose someone right now. */
export function chipSpec(kind: HudKind, n: number, width: number, picking: boolean, short = false): ChipSpec {
  const fit = (cols: number, gap: number) => Math.floor((width - gap * (cols - 1)) / cols);
  if (kind === 'P') {
    // short phones (360x640): smaller faces so a third of the screen still shows the village
    if (n > 8) {
      // Two rows up to 16, three beyond. Where 44px tiles do not fit (8 across on a 360px phone) the row
      // bleeds into the frame's 8px padding.
      const cols = Math.ceil(n / (n <= 16 ? 2 : 3));
      const gap = cols >= 8 ? 1 : 4;
      const w = Math.min(60, Math.max(44, fit(cols, gap)));
      return { w, face: Math.min(w, short ? 36 : 44), named: picking && n <= 12, gap, cols, stacked: true };
    }
    // Picking: a named grid; otherwise one small row.
    if (picking) return { w: Math.min(82, fit(4, 5)), face: short ? 36 : 44, named: true, gap: 6, cols: 4 };
    const w = Math.min(60, Math.floor((width - 8 - 2 * (n - 1)) / n)); // the row has 4px side padding
    return { w, face: Math.min(46, w), named: false, gap: 2, cols: 0 };
  }
  const gap = kind === 'S' ? 4 : n <= 12 ? 7 : 3;
  // one row, else two, else as many rows as it takes: never a grid wider than its frame
  const cols = fit(n, gap) >= 44 ? n : Math.min(Math.ceil(n / 2), Math.floor((width + gap) / (44 + gap)));
  // two rows on a sideways phone: wide cards and smaller faces, so they cover little of the village
  const wrapped = kind === 'S' && cols < n;
  const w = Math.max(44, Math.min(wrapped ? 84 : kind === 'S' ? 46 : 80, fit(cols, gap)));
  const oneLine = wrapped && w >= 70;
  const face = Math.min(w, oneLine ? 36 : kind === 'S' ? 46 : cols === n ? 72 : 56);
  return { w, face, named: kind === 'L' && w >= 66, gap, cols, oneLine };
}

/** A name never breaks in the middle of a sentence. */
export const nbsp = (name: string) => name.replace(/ /g, '\u00a0');
export const keepNames = (text: string, names: string[]) => names.reduce((s, n) => s.split(n).join(nbsp(n)), text);

/** Who the action button names. The second bite belongs to the pack: it never rides along on another role's button. */
export const actionTargets = (stepKey: string, selected: string, second: string | null): string[] =>
  stepKey === 'werewolf' && second ? [selected, second] : [selected];
