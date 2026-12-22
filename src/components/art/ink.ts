// Shared print-block pigments and SVG-string helpers. Art is static, trusted markup:
// no ids, no gradients, no filters, so many copies can sit on one page.
import type { Faction } from '../../types/game.ts';

export const INK = '#1b1512';
export const PAPER = '#f3e7cb';
export const IVORY = '#fbf1da';
export const SON = '#b3261a';
export const HOE = '#e9ae2b';

/** Tapered gouge cut from (x, y): the carving-knife stroke used all over the set. */
export const gouge = (x: number, y: number, length: number, deg: number, width: number): string => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  const at = (l: number, w: number) => `${+(x + c * l - s * w).toFixed(1)} ${+(y + s * l + c * w).toFixed(1)}`;
  return `M${at(0, 0)}Q${at(length * 0.32, -width)} ${at(length, 0)}Q${at(length * 0.32, width)} ${at(0, 0)}Z`;
};

const whirl = [0, 120, 240]
  .map((a) => `<path d="M27 27C25 19 30 11 40 12C36 15 35 18 36 23C37 31 29 34 27 27Z" transform="rotate(${a} 27 27)"/>`)
  .join('');

/** Faction is told apart by shape and colour: temple roof / claw marks / whirl. */
const SEALS: Record<Faction, { shape: string; fill: string; mark: string }> = {
  villager: {
    shape: 'M3 4 51 2 52 51 2 52Z',
    fill: SON,
    mark: `<path d="M7 27C16 25 22 19 27 11C32 19 38 25 47 27L45 31 9 31ZM13 33h6v12h-6ZM24 33h6v12h-6ZM35 33h6v12h-6ZM9 45h36v4H9Z" fill="${IVORY}"/>`,
  },
  werewolf: {
    shape: 'M27 2a25 25 0 1 1-.100 0Z',
    fill: INK,
    mark: `<path d="${gouge(10, 13, 32, 66, 7)}${gouge(19, 9, 39, 66, 8)}${gouge(31, 12, 32, 66, 7)}" fill="${IVORY}"/>`,
  },
  neutral: { shape: 'M27 1 53 27 27 53 1 27Z', fill: HOE, mark: `<g fill="${INK}">${whirl}</g>` },
};

// paper edge outside the ink edge, so the seal reads on lacquer and on paper
export const factionSealMarkup = (faction: Faction): string => {
  const { shape, fill, mark } = SEALS[faction];
  return (
    `<g transform="translate(2.700 2.700) scale(.9)"><path d="${shape}" fill="none" stroke="${PAPER}" stroke-width="8" stroke-linejoin="round"/>` +
    `<path d="${shape}" fill="${fill}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${mark}</g>`
  );
};
