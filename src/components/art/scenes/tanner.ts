// Tanner: grinning in a wooden cangue, he fans himself cross-legged on a stone block while tomatoes fly in.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, HOE, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, band, card, cheeks, circle, comb, fill, fist, hatch, ink, knife, lens, line, part, rays, shape,
} from '../kit.ts';

const COAT = '#7a3f78';
const FOLD = '#d9a3d2';
const PANTS = '#2b3a63';
const BLUES = '#8fa3d6';
const WOOD = '#b8682c';
const GRAIN = '#6e3512';
const IRON = '#2c2a30';

const tomato = (x: number, y: number, r: number, deg: number) =>
  // three speed cuts trailing up and to the right
  ink([-7, 7].map((o) => lens(x + r * 0.85 - o * 0.6, y - r * 0.85 - o * 0.6, 22, -42, 3)).join(''), '#8a5a10') +
  circle(x, y, r, '#d8301f', OUT) +
  ink(lens(x - r * 0.62, y + 3, r * 0.9, 62, 3.5), '#ffb59a') +
  part([0, 120, 240].map((a) => lens(x + 3, y - 4, r * 0.72, a + deg, 5)).join(''), '#3f7a35', CUT);

export const tanner = () => {
  // empty communal yard
  const back =
    rays(164, 100, 74, 13, '#f7df7e', 60, 130, 11) +
    part('M0 318Q150 306 300 318V380H0Z', '#c98a24') +
    line('M0 340Q150 330 300 340M40 317L16 366M92 313L78 366M262 315L278 366', CUT, '#8a5a10');

  // stone block
  let s =
    shape('M128 304L252 300L262 368H130Z', '#a9a69c') +
    part('M128 304Q136 290 150 290H238Q250 292 252 301Q196 314 128 304Z', '#d5d0c0', OUT) +
    hatch(comb([176, 326], [240, 322], 3, 24, 84, 96), '#5f5c56');

  // legs: one foot on the ground, the other shin thrown over it
  const under = arm([178, 288], [116, 300], [116, 334], { col: PANTS, carve: BLUES, w: [18, 17, 15] });
  const over = arm([186, 276], [92, 274], [62, 308], { col: PANTS, carve: BLUES, w: [21, 18, 15] });
  s +=
    under.sleeve +
    part('M106 336H128L129 366H78Q76 352 104 350Z', SKIN, OUT) +
    line('M86 354V365M95 352V364', CUT) +
    under.cuff +
    line('M181.5 305.5Q188 297 186 286') +
    shape('M110 206H218Q222 250 216 292Q164 302 116 290Q106 250 110 206Z', COAT) +
    hatch(comb([184, 228], [206, 236], 3, 34, 92, 84), FOLD) +
    over.sleeve +
    part('M56 298L74 318Q62 330 50 332Q36 336 26 322Q14 304 18 292Q24 284 32 292Q40 306 48 306Z', SKIN, OUT) +
    line('M22 303L31 299M27 313L36 306', CUT) +
    over.cuff +
    part('M104 262L126 260L128 284L106 286Z', '#b5432a', CUT) +
    line('M110 257V264M101 268H108M125 268H132', CUT, IVORY);

  // the jacket runs down over the hip of the raised leg
  s +=
    fill('M111 244L216 240V292Q188 304 156 296L150 266Q130 270 112 262Z', COAT) +
    part('M134 230L162 226L166 252L138 256Z', HOE, CUT) +
    line('M216 246V292Q188 304 156 296L150 266Q130 270 112 262');

  // palm-spathe fan
  const grip = fist(42, 196, 5, { flip: -1, rot: 4 });
  const fan = arm([114, 210], [80, 256], grip.wrist, { col: COAT, carve: FOLD, w: [19, 17, 14] });
  s +=
    fan.sleeve +
    '<g transform="translate(42 196) rotate(-3)">' +
    shape('M-9-20Q-28-36-30-66Q-30-98 0-104Q30-98 30-66Q28-36 9-20Z', '#f6e6bd') +
    line('M0-24V-94M-4-28Q-19-54-17-86M4-28Q19-54 17-86', DET, '#a8641f') +
    band('M0 30V-26', '#8a4a1c', 6) +
    '</g>' +
    grip.art +
    fan.cuff;

  // the other hand leans on the block
  const lean = arm([198, 224], [252, 252], [238, 286], { col: COAT, carve: FOLD, w: [20, 17, 15] });
  s +=
    lean.sleeve +
    part('M226 282H252Q256 296 250 306Q236 314 218 308Q210 302 218 294Q226 292 226 282Z', SKIN, OUT) +
    line('M226 300L224 309M236 301L235 310', CUT) +
    lean.cuff;

  // cangue: two planks locked round the neck
  s +=
    '<g transform="translate(164 168) rotate(-4)">' +
    shape('M-78-36H78L90 38V54H-90V38Z', WOOD) +
    part('M-90 38H90V54H-90Z', '#8a4a1c') +
    hatch([...comb([-72, -24], [-80, 28], 5, 34, 2, -2), ...comb([42, -24], [48, 28], 5, 34, -2, 2)], GRAIN) +
    line('M0-36V54', DET) +
    part('M-62-36H-50L-54 54H-68L-68 38ZM50-36H62L68 38V54H54Z', IRON) +
    [-56, 56].map((x) => circle(x, -26, 2.6, '#b9b0a8') + circle(x * 1.09, 44, 2.6, '#b9b0a8')).join('') +
    `<ellipse cy="-1" rx="45" ry="25" fill="#2a140a" stroke-width="${OUT}"/>` +
    part('M-19-50V2Q0 16 19 2V-50Z', SKIN) +
    fill('M-18-40H18V-20Q0-2-18-20Z', SKINLINE) +
    // front lip of the hole, so the neck goes down into the board
    part('M-45-1Q-30 10 0 10Q30 10 45-1C43 32-43 32-45-1Z', WOOD, DET) +
    // padlock on the seam
    line('M-6 44V36a6 6 0 0 1 12 0V44', 7) + line('M-6 44V36a6 6 0 0 1 12 0V44', 2.4, '#d5d0c0') +
    part('M-12 42H12V62H-12Z', HOE) +
    ink('M-2.500 48H2.500L4 57H-4Z') +
    '</g>';

  // Teu's laughing face, three tufts of hair
  s +=
    '<g transform="translate(162 94) rotate(-4)">' +
    shape('M-10-52Q-24-64-14-76Q0-86 14-76Q24-64 10-52Z', INK) +
    shape('M-40-34Q-62-44-66-26Q-68-12-56-6Q-48-4-42-10ZM40-34Q62-44 66-26Q68-12 56-6Q48-4 42-10Z', INK) +
    line('M-10-55Q0-50 10-55', OUT, SON) +
    shape(HEAD, SKIN) +
    ink('M-20-51Q0-60 20-51Q12-36 0-34Q-12-36-20-51Z') +
    hatch([...comb([-5, -58], [5, -58], 3, 15, 100, 80), [-58, -28, 14, 50], [58, -28, 14, 130]], '#8d7484') +
    cheeks(33, 10) +
    ink(knife([-34, -17], [-22, -31], [-8, -20], 3) + knife([34, -17], [22, -31], [8, -20], 3)) +
    ink(knife([-35, 1], [-22, -17], [-9, 0], 4.5) + knife([35, 1], [22, -17], [9, 0], 4.5)) +
    ink(knife([-1, -6], [12, 9], [-7, 10], 2.8), SKINLINE) +
    part('M-29 14Q0 24 29 14Q26 43 0 44Q-26 43-29 14Z', '#6e130f') +
    part('M-27 16Q0 25 27 16Q26 25 21 29Q0 36-21 29Q-26 25-27 16Z', IVORY, CUT) +
    line('M-14 21V31M0 22V33M14 21V31', CUT) +
    '</g>';

  s += tomato(236, 40, 16, 10) + tomato(268, 78, 14, 40) + tomato(262, 122, 15, -20);

  return card(ROLES.tanner.color, back, s);
};
