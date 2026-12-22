// Villager: a farmer steps off with his hoe on the shoulder and a rice sheaf, and turns his head back at a noise.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, HOE, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, band, card, circle, comb, fill, fist, hatch, ink, knife, lens, line, neck, part, rays, shape,
} from '../kit.ts';

const COAT = '#7a4424';
const FOLD = '#dba06a';
const BLUE = '#2e78a6';
const STRAW = '#f6e2a6';
const CANE = '#8a5a20';

export const villager = () => {
  // red sun behind the rice, haystack, two bands of paddy
  const back =
    rays(236, 128, 64, 28, '#d9ae6c', 40, 90, 5) +
    circle(236, 128, 58, '#d8482a', DET) +
    part('M20 300Q22 236 52 214Q84 236 88 300Z', '#e3b04a') +
    hatch([...comb([44, 228], [32, 290], 4, 24, 110, 96), ...comb([60, 228], [72, 286], 4, 24, 70, 86)], CANE) +
    part('M0 288Q80 276 160 286T300 280V330H0Z', '#7f9a3c') +
    part('M0 322Q90 310 170 320T300 316V380H0Z', '#4f7434') +
    hatch([...comb([112, 312], [270, 306], 8, 15, 270, 270), ...comb([24, 356], [280, 350], 12, 15, 270, 270)], '#c9d27a');

  // stepping to the right: back heel lifting, front foot flat
  const cloth = { col: '#26324a', carve: '#8fa3c6' };
  const hind = arm([132, 274], [106, 318], [68, 334], { ...cloth, w: [25, 20, 15] });
  const fore = arm([166, 274], [206, 304], [208, 340], { ...cloth, w: [26, 21, 16] });
  let s =
    hind.sleeve +
    part('M76 324L82 344Q66 350 62 364Q50 372 40 362Q38 338 60 326Z', SKIN, OUT) +
    line('M44 358L52 352', CUT) +
    hind.cuff +
    fore.sleeve +
    part('M194 336H222Q226 346 244 350Q258 354 256 366H192Z', SKIN, OUT) +
    line('M246 354V362M236 351V361', CUT) +
    fore.cuff;

  s +=
    shape('M112 176Q150 160 190 176Q208 188 204 226L210 296Q158 308 100 296L106 228Q96 190 112 176Z', COAT) +
    hatch([...comb([118, 270], [192, 270], 6, 24, 98, 82), ...comb([188, 192], [196, 230], 3, 24, 100, 92)], FOLD) +
    band('M104 256Q156 268 206 256', BLUE, 10) +
    part('M150 262L140 300L156 294L166 302L164 262Z', BLUE) +
    neck(150, 164, SKIN, 38) +
    part('M126 172L150 214L176 172L186 178L152 232L114 180Z', IVORY);

  // rice sheaf
  const ear = (a: number, l: number) => {
    const g = [0, 1, 2, 3, 4].map((i) => lens(0, -l + i * 9, 13, i ? -128 : -90, 4) + (i ? lens(0, -l + i * 9, 13, -52, 4) : '')).join('');
    return `<g transform="rotate(${a})">${line(`M0 0V${-l}`, DET)}${fill(g, HOE, ` stroke-width="${CUT}"`)}</g>`;
  };
  const sheaf =
    '<g transform="translate(246 228) rotate(6)">' +
    part('M-7 0Q-10 30-24 62L-12 56L-4 66L6 56L14 64L24 54Q10 28 7 0Z', '#dba23a', OUT) +
    line('M-3 8L-10 52M3 8L10 52M0 8V54', CUT, CANE) +
    [[-34, 74], [34, 74], [-22, 88], [22, 88], [-11, 98], [11, 98], [0, 104]].map(([a, l]) => ear(a, l)).join('') +
    '</g>';
  const hold = fist(246, 226, 7, { rot: 6 });
  const ra = arm([188, 198], [196, 262], hold.wrist, { col: COAT, carve: FOLD, cuff: BLUE, w: [20, 18, 15] });
  s += ra.sleeve + sheaf + hold.art + ra.cuff;

  // hoe across the shoulder: iron blade hanging behind him
  const grip = fist(166, 218, 6, { rot: -56 });
  const la = arm([118, 200], [92, 262], grip.wrist, { col: COAT, carve: FOLD, cuff: BLUE, w: [21, 18, 15] });
  s +=
    la.sleeve +
    band('M196 239L34 126', '#c98a3c', 8) +
    shape('M28 106L56 118L52 140L70 206L24 214L18 134Z', '#dfe5df') +
    part('M26 108L56 119L51 140L20 132Z', '#8a5a2a') +
    line('M29 200L62 194', CUT) +
    ink(knife([34, 146], [36, 168], [42, 186], 2)) +
    grip.art +
    la.cuff;

  // head turned back over the shoulder; the hat comes last
  s +=
    '<g transform="translate(146 112) rotate(-6)">' +
    shape(HEAD, SKIN) +
    ink('M46-14C46-42 26-57 0-57C-26-57-46-42-46-14Q-10-30 24-24L28 12Q36 14 38 22Q48 6 46-14Z') +
    part('M26-4a9 11 0 1 1 2 21', SKIN) +
    part('M-41 3Q-31-10-19 3Q-30 14-41 3ZM17 3Q4-11-8 3Q4 14 17 3Z', IVORY, CUT) +
    circle(-33, 3, 4.6, INK) + circle(0, 3, 5, INK) +
    ink(knife([-43, -9], [-31, -20], [-19, -11], 2.8) + knife([19, -10], [5, -22], [-9, -11], 2.8)) +
    ink(knife([-16, 2], [-30, 18], [-13, 20], 2.8), SKINLINE) +
    circle(14, 22, 7, '#d9604a') + circle(-35, 21, 5, '#d9604a') +
    part('M-22 33Q-14 25-6 33Q-6 44-14 44Q-22 44-22 33Z', '#6e130f', DET) +
    line('M34-20Q36 34 2 51M-44-18Q-46 26-16 47', DET, SON) +
    shape('M-92-10Q-40-48 0-98Q40-48 92-10Q46-24 0-24Q-46-24-92-10Z', STRAW) +
    line('M-62-32Q0-48 62-32M-36-56Q0-66 36-56M-16-80Q0-84 16-80', CUT, CANE) +
    hatch([...comb([-14, -74], [-58, -28], 5, 20, 116, 146), ...comb([14, -74], [58, -28], 5, 20, 64, 34)], CANE) +
    '</g>';

  return card(ROLES.villager.color, back, s);
};
