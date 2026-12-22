// Elder: a hunched old man, dragon staff planted at arm's length, one palm raised in judgement, beard in the wind.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, HOE, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, band, card, circle, comb, fist, hatch, ink, knife, lens, line, part, shape,
} from '../kit.ts';

const ROBE = '#a8622a';
const FOLD = '#f0c58a';
const HAIR = '#fbf6ea';
const WISP = '#8b98a3';

export const elder = () => {
  // communal house: blank lacquer board, two pillars, a lit candle and a dead one
  const dark = '#1b4f72';
  const back =
    part('M20 0H54V380H20ZM246 0H280V380H246Z', '#25658d', CUT) +
    part('M62 24H238L230 58H70Z', dark) +
    line('M72 31H228L223 51H77Z', CUT, '#7fb2d3') +
    part('M0 352Q150 344 300 352V380H0Z', dark);
  const candles =
    part('M18 336H64L58 346H24Z', '#8a4a1c') +
    part('M38 346H44V362H56V367H26V362H38Z', '#8a4a1c') +
    part('M22 296H36V336H22Z', SON) + part('M46 312H60V336H46Z', SON) +
    part('M29 263Q42 283 36 293Q29 299 22 293Q17 283 29 263Z', HOE) +
    ink(lens(29, 288, 14, -90, 4), IVORY) +
    line('M53 311V303', DET) +
    line('M53 303C46 294 60 286 53 277', DET, '#a9cbe0');

  // robe with the hump behind the head
  let s =
    candles +
    shape('M76 367Q70 300 70 244Q50 206 62 166Q80 110 132 104Q184 110 198 190Q204 280 212 367Z', ROBE) +
    hatch([...comb([72, 168], [104, 122], 5, 30, 104, 150), ...comb([98, 300], [180, 300], 5, 42, 96, 84)], FOLD) +
    line('M138 240V366', DET) +
    line('M78 357Q144 364 209 357', OUT, HOE);

  // judging hand: arm folded up beside the hump
  const judge = arm([92, 214], [38, 234], [42, 158], { col: ROBE, carve: FOLD, cuff: HOE, w: [24, 20, 18] });
  s +=
    judge.sleeve +
    '<g transform="translate(43 126) rotate(-4)">' +
    part('M-15 34L-17-4Q-18-32-8-36Q3-40 13-35Q19-30 17-2L14 34Z', SKIN, OUT) +
    line('M-7-34V-10M2-37V-10M10-34V-10', CUT) +
    part('M8 20Q12 4 20-8Q28-16 33-8Q32 10 16 24Z', SKIN, OUT) +
    '</g>' +
    judge.cuff;

  // staff, far enough out to leave a gap
  const X = 238;
  const grip = fist(X, 252, 7);
  const hold = arm([178, 222], [184, 292], grip.wrist, { col: ROBE, carve: FOLD, cuff: HOE, w: [24, 20, 16] });
  s +=
    hold.sleeve +
    band(`M${X} 366V120`, SON, 9) +
    `<g transform="translate(${X} 120)">` +
    // mane, horn, then the open-jawed head
    part([[-4, 2, 32, 168], [-6, -14, 34, 188], [-6, -30, 32, 208]].map(([x, y, l, a]) => lens(x, y, l, a, 9)).join(''), SON) +
    part('M2-46Q-20-50-24-76Q-4-72 14-54Z', IVORY) +
    shape('M-10 14Q-16-10-9-28Q-10-48 8-54Q18-58 26-49L38-46Q49-46 48-35Q46-28 40-28L20-26L38-17Q42-7 31-4Q14-4 11 14Z', HOE) +
    part('M24-28L27-20L31-28ZM34-29L37-21L41-29ZM26-22L30-28L33-19Z', IVORY, CUT) +
    circle(17, -42, 5, IVORY, CUT) + circle(18.500, -42, 2.4, INK) +
    ink(knife([7, -47], [18, -55], [27, -45], 3)) +
    ink(lens(-3, -22, 14, 74, 3) + lens(3, -28, 16, 78, 3), '#9a5a10') +
    circle(43, -40, 1.8, INK) +
    part('M-13 8H13V18H-13Z', '#8a4a1c') +
    '</g>' +
    grip.art +
    hold.cuff;

  // head thrust forward, black turban
  s +=
    '<g transform="translate(142 134)">' +
    shape('M-50-14C-60-46-34-70 0-70C34-70 60-46 50-14Z', '#241a22') +
    part(HEAD, SKIN, OUT) +
    part('M-53-12C-58-34-38-54 0-55C38-54 58-34 53-12Q46-6 42-12Q0-44-42-12Q-46-6-53-12Z', '#241a22', OUT) +
    line('M-49-20Q0-60 49-20M-46-34Q0-72 46-34', CUT, '#8d7484') +
    part('M-42 2Q-60-8-56 12Q-54 24-43 22Z', SKIN) +
    // eyes: one narrowed look towards the accused
    part('M-34 2Q-22-9-8 3Q-20 11-34 2ZM34 2Q22-9 8 3Q20 11 34 2Z', IVORY, CUT) +
    circle(-22, 2, 4.4, INK) + circle(18, 2, 4.4, INK) +
    ink(knife([-35, 1], [-21, -11], [-7, 3], 3) + knife([35, 1], [21, -11], [7, 3], 3)) +
    circle(-32, 16, 6.5, '#d9604a') + circle(32, 16, 6.5, '#d9604a') +
    // beard: rooted along the jaw, all locks blown to the right
    shape(
      'M-46 6Q-50 44-28 72Q-6 100 30 102Q52 102 70 112Q62 98 58 92Q74 90 92 96Q82 82 70 76Q82 70 96 72Q80 58 60 56Q50 44 46 6Q40 26 24 28Q0 20-24 28Q-40 26-46 6Z',
      HAIR,
    ) +
    hatch([[-34, 40, 40, 62], [-22, 42, 56, 52], [-8, 46, 64, 44], [8, 48, 62, 38], [22, 46, 52, 34], [34, 40, 34, 36]], WISP) +
    // moustache over a shut mouth
    ink(knife([-12, 37], [0, 33], [12, 38], 3), '#7a2417') +
    part('M2 22Q-14 18-26 30Q-34 40-44 40Q-32 52-16 44Q-2 38 2 22Z', HAIR) +
    part('M0 22Q18 16 32 28Q44 36 62 32Q50 48 28 44Q8 40 0 22Z', HAIR) +
    part('M-3-3Q-5 8-11 14Q-14 24-4 24Q2 27 7 24Q15 23 10 14Q5 8 5-3', SKIN) +
    // long white brows
    part('M-5-8Q-22-22-46-8Q-52-2-54 8Q-44 2-36-3Q-20-10-5-8ZM5-8Q22-22 44-10Q56-6 64-8Q56 4 40 0Q20-10 5-8Z', HAIR, CUT) +
    ink(knife([-3, -14], [-1, -8], [-4, -3], 1.8) + knife([4, -14], [2, -8], [5, -3], 1.8), SKINLINE) +
    '</g>';

  return card(ROLES.elder.color, back, s);
};
