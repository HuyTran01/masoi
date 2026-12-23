// Lays the pictures and captions out on one tall sheet (SVG text). Pure, so it is unit-testable in Node.
// Every string that came from a match goes through `esc`: player names are foreign data.
import type { StoryAward, StoryPage } from '../../game/matchStory.ts';

export const SHEET_W = 1080;
const INNER = 1000;
const PAD = (SHEET_W - INNER) / 2;
const PIC_H = INNER * 0.75;

export const esc = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export type Measure = (text: string, size: number, weight: number) => number;

/** Greedy word wrap; a single word wider than the sheet is cut where it overflows. */
export function wrap(text: string, max: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  let row = '';
  // Plain spaces only: the no-break space inside a name keeps it on one row.
  for (let word of text.split(/[ \t\n]+/).filter(Boolean)) {
    const next = row ? `${row} ${word}` : word;
    if (width(next) <= max) {
      row = next;
      continue;
    }
    if (row) out.push(row);
    while (width(word) > max && word.length > 1) {
      const chars = [...word];
      let n = chars.length - 1;
      while (n > 1 && width(chars.slice(0, n).join('')) > max) n--;
      out.push(chars.slice(0, n).join(''));
      word = chars.slice(n).join('');
    }
    row = word;
  }
  if (row) out.push(row);
  return out;
}

export interface SheetInput {
  /** Serialised <svg> of each picture, already positioned by the caller's x/y/width/height placeholders. */
  pictures: string[];
  pages: StoryPage[];
  awards: StoryAward[];
  heading: string;
  dateLine: string;
  awardsHeading: string;
  logo: { viewBox: string; markup: string };
  fontCss: string;
  measure: Measure;
}

export function composeSheet(input: SheetInput): { svg: string; height: number } {
  const { pictures, pages, awards, measure } = input;
  const parts: string[] = [];
  let y = 36;
  const text = (value: string, x: number, baseline: number, size: number, weight: number, fill: string, anchor = 'start', title = false) =>
    `<text x="${x}" y="${baseline}" font-family="${title ? "'Protest Strike'" : "'Be Vietnam Pro'"}, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(value)}</text>`;
  const block = (value: string, size: number, weight: number, fill: string, leading: number, center = false) => {
    for (const row of wrap(value, INNER - 24, (s) => measure(s, size, weight))) {
      parts.push(text(row, center ? SHEET_W / 2 : PAD + 12, y + size, size, weight, fill, center ? 'middle' : 'start'));
      y += leading;
    }
  };

  const [, , lw, lh] = input.logo.viewBox.split(' ').map(Number);
  const logoW = 460;
  const logoH = (logoW * lh) / lw;
  parts.push(`<svg x="${(SHEET_W - logoW) / 2}" y="${y}" width="${logoW}" height="${logoH}" viewBox="${input.logo.viewBox}">${input.logo.markup}</svg>`);
  y += logoH + 16;
  parts.push(text(input.heading, SHEET_W / 2, y + 52, 54, 400, '#1b1512', 'middle', true));
  y += 74;
  block(input.dateLine, 28, 600, '#594636', 40, true);
  y += 28;

  const divider = () => {
    parts.push(`<path d="M${PAD} ${y + 2}Q${SHEET_W / 2} ${y - 6} ${SHEET_W - PAD} ${y + 2}Q${SHEET_W / 2} ${y + 8} ${PAD} ${y + 2}Z" fill="#b3261a"/>`);
    y += 30;
  };

  pages.forEach((page, i) => {
    parts.push(`<g transform="translate(${PAD} ${y})">${pictures[i] ?? ''}</g>`);
    // The picture's own height: the first one in its markup is the root's.
    y += (Number(pictures[i]?.match(/ height="([\d.]+)"/)?.[1]) || PIC_H) + 14;
    for (const line of page.lines) block(line, 30, 700, '#1b1512', 44);
    if (page.verse) {
      y += 8;
      for (const line of page.verse) block(line, 34, 600, '#7d1a12', 48, true);
    }
    y += 18;
    divider();
  });

  if (awards.length) {
    parts.push(text(input.awardsHeading, SHEET_W / 2, y + 44, 44, 400, '#b3261a', 'middle', true));
    y += 68;
    for (const a of awards) {
      block(a.title, 32, 700, '#7d4d08', 44, true);
      block(a.text, 28, 600, '#1b1512', 40, true);
      y += 12;
    }
  }
  y += 36;
  const height = Math.ceil(y);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET_W}" height="${height}" viewBox="0 0 ${SHEET_W} ${height}">` +
    `<style>${input.fontCss}</style>` +
    `<rect width="${SHEET_W}" height="${height}" fill="#f3e7cb"/>` +
    `<path d="M12 12H${SHEET_W - 12}V${height - 12}H12Z" fill="none" stroke="#1b1512" stroke-width="6"/>` +
    `<path d="M24 24H${SHEET_W - 24}V${height - 24}H24Z" fill="none" stroke="#1b1512" stroke-width="2"/>` +
    parts.join('') +
    '</svg>';
  return { svg, height };
}
