// Hand-drawn "MA SÓI": the Ó is the blood moon, three claw cuts make its acute accent.
import { INK, IVORY, SON, gouge } from './ink.ts';

type Cut = [number, number, number, number, number];
const LETTERS: Record<'m' | 'a' | 's' | 'i', { d: string; x: number; cuts: Cut[] }> = {
  m: {
    x: 0,
    d: 'M0 101 5 10 15-13 35 7 55 44 75 7 95-13 105 10 111 100 80 102 77 54 61 86H49L32 54 31 102Z',
    cuts: [[10, 92, 60, -86, 3], [18, 92, 40, -88, 2.4], [98, 26, 64, 86, 3], [90, 40, 44, 86, 2.4], [48, 50, 26, 62, 2.6]],
  },
  a: {
    x: 114,
    d: 'M0 101 35 0 71-2 108 100 75 102 69 82 39 83 33 101ZM46 60 63 59 54 27Z',
    cuts: [[24, 88, 66, -70, 3], [32, 90, 34, -71, 2.4], [62, 14, 72, 71, 3], [70, 14, 40, 70, 2.4]],
  },
  s: {
    x: 256,
    d: 'M83 11 74 37Q58 26 43 28Q32 30 38 38L64 47Q90 56 87 78Q82 101 47 103Q18 104 1 89L10 62Q28 76 47 75Q59 73 51 65L25 56Q0 47 4 24Q9-1 46-3Q69-3 83 11Z',
    cuts: [[12, 24, 22, -52, 3], [28, 7, 30, -2, 2.8], [18, 90, 40, 8, 3], [70, 62, 16, 60, 3], [76, 62, 14, 74, 2.4]],
  },
  i: {
    x: 480,
    d: 'M2 0 36-3 34 102 0 100Z',
    cuts: [[10, 10, 78, 91, 3], [18, 8, 40, 91, 2.4], [26, 62, 32, 92, 2.6]],
  },
};

const letter = ({ d, x, cuts }: (typeof LETTERS)['m']) =>
  `<g transform="translate(${x + 5} 64)"><path d="${d}" fill="${INK}" stroke="${INK}" stroke-width="15" stroke-linejoin="round"/></g>` +
  `<g transform="translate(${x} 58)"><path d="${d}" fill="${SON}" fill-rule="evenodd" transform="translate(4 4)"/>` +
  `<path d="${d}" fill="${IVORY}" fill-rule="evenodd" stroke="${INK}" stroke-width="4.500" stroke-linejoin="round"/>` +
  `<path d="${cuts.map((c) => gouge(...c)).join('')}" fill="#8a6a3a"/></g>`;

const CLAWS = [gouge(386, 52, 52, -46, 9), gouge(406, 54, 60, -46, 11), gouge(430, 52, 46, -46, 8)].join('');

export const moonMarkup =
  `<circle cx="410" cy="114" r="61" fill="${INK}"/>` +
  `<circle cx="406" cy="109" r="55" fill="${IVORY}" stroke="${INK}" stroke-width="4.500"/>` +
  `<circle cx="406" cy="109" r="41" fill="#c4331d" stroke="${INK}" stroke-width="3.500"/>` +
  `<circle cx="400" cy="104" r="31" fill="#e2552c"/>` +
  `<path d="M392 90a8 8 0 1 0 .100 0ZM414 108a10 10 0 1 0 .100 0ZM394 122a5 5 0 1 0 .100 0Z" fill="#96201a"/>` +
  `<path d="${CLAWS}" fill="${IVORY}" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>` +
  `<path d="${CLAWS}" fill="${SON}" stroke="${IVORY}" stroke-width="3" stroke-linejoin="round"/>`;

export const logoWide = {
  viewBox: '-10 -4 536 180',
  markup: letter(LETTERS.m) + letter(LETTERS.a) + letter(LETTERS.s) + moonMarkup + letter(LETTERS.i),
};

export const logoCompact = {
  viewBox: '-12 34 290 330',
  markup:
    `<g transform="translate(19 0)">${letter(LETTERS.m)}${letter(LETTERS.a)}</g>` +
    `<g transform="translate(-256 186)">${letter(LETTERS.s)}${moonMarkup}${letter(LETTERS.i)}</g>`,
};
