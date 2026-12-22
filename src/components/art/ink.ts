// Shared print-block pigments and SVG-string helpers. Art is static, trusted markup:
// no ids, no gradients, no filters, so many copies can sit on one page.
import { ROLES } from '../../game/roles.ts';
import type { Faction, RoleId } from '../../types/game.ts';

export const INK = '#1b1512';
export const PAPER = '#f3e7cb';
export const IVORY = '#fbf1da';
export const SON = '#b3261a';
export const HOE = '#e9ae2b';
export const CHAM = '#1f2a44';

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

/** 60 fixed shell-paper flecks. */
export const FLECKS = Array.from({ length: 60 }, (_, i) => {
  const x = (i * 197 + 23) % 494;
  const y = (i * 331 + 41) % 692;
  const s = 3 + (i % 4);
  return `M${x} ${y}l${s} ${-1 - (i % 2)}l1 ${s - 1}l${-s} 1z`;
}).join('');

export const paper = (): string =>
  `<rect width="500" height="700" rx="22" fill="${PAPER}"/><path d="${FLECKS}" fill="#fff" opacity=".35"/>`;

/** Double ink frame shared by front and back. */
export const frame = (): string =>
  `<g fill="none" stroke="${INK}"><rect x="10" y="10" width="480" height="680" rx="16" stroke-width="6"/><rect x="19" y="19" width="462" height="662" rx="10" stroke-width="2"/></g>`;

/**
 * One card: paper, field in the role colour, scene (card coordinates, clipped to the field
 * by a nested <svg>), field border, blank name plate (name is HTML on top), faction seal.
 */
export const card = (role: RoleId, scene: string): string =>
  paper() +
  `<svg x="28" y="28" width="444" height="560" viewBox="28 28 444 560"><rect x="28" y="28" width="444" height="560" fill="${ROLES[role].color}"/>${scene}</svg>` +
  `<rect x="28" y="28" width="444" height="560" rx="4" fill="none" stroke="${INK}" stroke-width="6"/>` +
  `<rect x="28" y="600" width="444" height="72" rx="4" fill="${IVORY}" stroke="${INK}" stroke-width="4"/>` +
  frame() +
  `<g transform="translate(404 522)">${factionSealMarkup(ROLES[role].faction)}</g>`;
