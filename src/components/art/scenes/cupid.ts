// Cupid: old Lady Moon draws a bamboo bow strung with red silk; the silk runs on to two little puppets.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, HOE, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, band, card, cheeks, circle, comb, fill, fist, hatch, ink, knife, line, neck, part, rays, shape,
} from '../kit.ts';

const ROBE = '#1f6f6a';
const FOLD = '#9fd6c4';

const HEART = 'M22 0Q2 14-8 16C-20 16-20 2-10 0C-20-2-20-16-8-16Q2-14 22 0Z';

export const cupid = () => {
  const petals: [number, number, number][] = [[32, 40, 20], [262, 44, 70], [30, 150, -30], [276, 226, 30], [224, 34, -10], [268, 268, 100]];
  const back =
    rays(128, 118, 100, 30, '#f0a0ba', 30, 60, 5) +
    circle(128, 118, 96, '#f9e6a8', DET) +
    petals.map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})">${part('M0-12Q12 0 0 12Q-12 0 0-12Z', '#fbd3df', CUT)}</g>`).join('') +
    part('M0 340Q150 326 300 340V380H0Z', '#b84a72');

  let s =
    shape('M74 182Q104 166 138 182Q158 194 152 238Q168 300 196 372H64Q82 300 72 240Q58 200 74 182Z', ROBE) +
    hatch([...comb([92, 290], [160, 290], 5, 48, 100, 74), ...comb([140, 200], [140, 232], 3, 24, 94, 86)], FOLD) +
    band('M74 246Q112 260 152 244', SON, 9) +
    neck(106, 172, SKIN, 36) +
    part('M80 180L108 218L134 178L144 184L110 236L70 188Z', IVORY);

  // white hair in a bun, crescent smile
  s +=
    '<g transform="translate(106 116) rotate(-4)">' +
    shape('M-20-52Q-32-74-14-84Q0-92 16-84Q32-72 20-52Z', IVORY) +
    band('M-34-76L34-62', SON, 4) +
    circle(-36, -76, 6, HOE, DET) +
    shape('M-48 20C-62-30-36-62 0-62C36-62 62-30 48 20Q40 30 36 14L-36 14Q-40 30-48 20Z', IVORY) +
    part(HEAD, SKIN) +
    fill('M-48 8C-52-30-34-60 0-60C34-60 52-30 48 8L42 4Q38-26 0-40Q-38-26-42 4Z', IVORY) +
    line('M-42 4Q-38-26 0-40Q38-26 42 4') +
    hatch([...comb([-6, -56], [-40, -26], 4, 20, 150, 112), ...comb([6, -56], [40, -26], 4, 20, 30, 68)], '#8d7a70') +
    cheeks(28, 18) +
    ink(knife([-31, 3], [-20, -12], [-8, 3], 4) + knife([31, 3], [20, -12], [8, 3], 4)) +
    ink(knife([-33, -13], [-21, -21], [-9, -15], 2.4) + knife([33, -13], [21, -21], [9, -15], 2.4), '#8d7a70') +
    ink(knife([1, 0], [11, 15], [-5, 16], 2.6), SKINLINE) +
    part('M-17 25Q0 32 17 25Q12 42 0 42Q-12 42-17 25Z', '#6e130f', DET) +
    ink('M-12 28.500Q0 33 12 28.500L10 32Q0 36-10 32Z', IVORY) +
    ink(knife([-24, 21], [-25, 27], [-21, 32], 1.6) + knife([24, 21], [25, 27], [21, 32], 1.6), SKINLINE) +
    '</g>';

  // puppets tied to both ends of the thread
  const doll = (x: number, col: string, hat: string, dir: 1 | -1) =>
    `<g transform="translate(${x} 0)">` +
    part('M-12 330Q0 324 12 330L19 366H-19Z', col, OUT) +
    circle(0, 316, 14, SKIN, OUT) +
    hat +
    ink(knife([-8, 317], [-4.5, 312], [-1, 317], 1.6) + knife([8, 317], [4.5, 312], [1, 317], 1.6)) +
    part('M-4 322Q0 324 4 322Q0 328-4 322Z', SON, 1) +
    band(`M${dir * 9} 338L${dir * 15} 348`, col, 4) +
    '</g>';

  // bow, silk and arrow along one axis
  const bowArm = fist(236, 176, 6, { rot: -7 });
  const la = arm([134, 206], [180, 232], bowArm.wrist, { col: ROBE, carve: FOLD, cuff: SON, w: [20, 18, 15] });
  s += la.sleeve;
  const silk = (d: string) => band(d, SON, 2.6);
  s +=
    silk('M218 276C262 282 214 306 246 338') +
    silk('M112 192C96 250 26 262 44 338') +
    band('M182 52C190 44 200 48 196 56', '#d99a2a', 8) +
    band('M190 54C250 84 262 136 236 168C262 200 256 250 218 276', '#e9ae2b', 11) +
    ink('M229 98l12-7 3 5-12 7zM246 220l13 3-2 6-13-3z') +
    silk('M190 54L112 192L218 276') +
    band('M104 193L254 167', '#fbf1da', 5) +
    fill('M100 194l-14-8 14-2 10-3 10 5-10 6zM100 194l-10 13 14-6 9-1 8-7-10-1z', SON, ` stroke-width="${CUT}"`) +
    `<g transform="translate(256 167) rotate(-10)">${shape(HEART, '#d3221a')}</g>` +
    bowArm.art +
    la.cuff;

  const pull = fist(108, 192, 4, { rot: -9 });
  const ra = arm([92, 226], [38, 228], pull.wrist, { col: ROBE, carve: FOLD, cuff: SON, w: [20, 18, 15] });
  s += ra.sleeve + pull.art + ra.cuff;

  s +=
    doll(42, '#2e5fa3', part('M-15 312Q0 290 15 312Q0 304-15 312Z', INK), 1) +
    doll(246, '#c8321f', part('M-17 313Q-14 298 0 298Q14 298 17 313Q0 304-17 313Z', HOE), -1);

  return card(ROLES.cupid.color, back, s);
};
