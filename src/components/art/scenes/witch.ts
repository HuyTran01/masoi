// Witch: a hunched herb woman weighs two gourds, red with a paper stopper (cure) and ink black with a snake (poison).
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HOE, INK, IVORY, OUT, PAPER, SKIN, SKINLINE, 
  arm, card, circle, comb, fist, hatch, ink, knife, lens, line, part, shape,
} from '../kit.ts';

/** Bottle gourd, waist at (0, 0): the fist closes there. */
export const GOURD = 'M-9-60H9Q8-54 14-50C28-40 26-20 12-10Q9 0 14 8C34 16 42 34 40 52C38 76 20 86 0 86C-20 86-38 76-40 52C-42 34-34 16-14 8Q-9 0-12-10C-26-20-28-40-14-50Q-8-54-9-60Z';

export const witch = () => {
  const robe = '#ecd9a8';
  const fold = '#a07c3e';
  const wood = '#4c6b20';

  // medicine shelf and a steaming clay pot
  const jar = (x: number, y: number) => part(`M${x - 9} ${y}q-7-12 2-21h14q9 9 2 21Z`, '#a9c86a', CUT);
  const back =
    part('M10 34H290V46H10ZM10 98H290V110H10ZM210 46H222V98H210ZM84 46H96V98H84Z', wood, CUT) +
    [36, 62, 236, 262].map((x) => jar(x, 98)).join('') +
    part('M34 316Q18 346 40 358H88Q110 346 94 316Z', '#8a4a2a') +
    part('M26 306H102V318H26Z', '#8a4a2a') +
    hatch(comb([44, 326], [56, 346], 3, 18, 100, 60), '#d79a6c');

  // hump high behind the head
  let s =
    shape('M96 400Q92 300 118 226Q140 176 178 148Q226 128 258 178Q290 240 282 400Z', robe) +
    hatch([...comb([226, 156], [264, 212], 6, 36, 28, 82), ...comb([128, 300], [126, 350], 3, 32, 96, 90)], fold);

  const style = { col: robe, carve: fold, cuff: '#6a3560' };
  const cure = fist(56, 200, 12, { flip: -1, rot: -6 });
  const bane = fist(198, 276, 12, { flip: -1, rot: -8 });
  const la = arm([176, 232], [128, 264], cure.wrist, { ...style, w: [24, 20, 16] });
  const ra = arm([222, 198], [266, 256], bane.wrist, { ...style, w: [26, 20, 16] });
  s +=
    la.sleeve +
    ra.sleeve +
    // loose grey hair down the hump
    part('M176 118Q212 122 226 150Q238 180 234 214Q226 204 220 186Q222 214 212 234Q204 214 202 190Q200 208 190 220Q186 184 172 162Z', '#dedace', OUT) +
    hatch([...comb([192, 140], [214, 144], 4, 46, 88, 74)], '#6f6a66');

  // profile, looking at the red gourd
  s +=
    '<g transform="translate(158 116)">' +
    shape(
      'M-34-36Q-46-24-43-12Q-42-6-46-2C-58 4-68 14-68 26Q-64 34-54 28Q-48 27-46 30Q-54 34-51 39L-42 41Q-52 44-49 50Q-42 53-46 57Q-60 62-54 72Q-40 82-22 74Q10 66 26 40V-36Z',
      SKIN,
    ) +
    part('M-60-40Q-46-46-38-58C-18-76 26-72 44-44C60-16 52 22 36 46Q20 66-4 78Q-2 60 4 44Q14 8-2-20Q-22-34-60-40Z', '#241a22', OUT) +
    hatch([...comb([-28, -48], [30, -34], 5, 26, 4, 62), ...comb([20, 0], [24, 34], 3, 24, 70, 112)], '#8d7484') +
    line('M-52-38Q-20-34 1-20Q18 8 8 46', DET, HOE) +
    part('M-2 70L-16 88L-4 90L2 102L12 82Z', '#241a22') + part('M-8 64Q2 60 12 66Q12 78 2 80Q-8 78-8 64Z', '#241a22') +
    line('M-6 66Q2 62 10 67M-5 74L-11 86M7 78L10 83', CUT, HOE) +
    part('M-38 0Q-26-12-12 2Q-24 9-38 0Z', IVORY, CUT) +
    circle(-28, 0, 4.2, INK) +
    ink(knife([-42, -13], [-26, -22], [-10, -8], 3.4)) +
    ink(knife([-39, 1], [-27, -13], [-10, 3], 3)) +
    ink(knife([-34, 14], [-24, 12], [-16, 6], 2) + knife([-48, 21], [-38, 24], [-34, 38], 2.2), SKINLINE) +
    ink(knife([-50, 40], [-34, 45], [-24, 32], 3), '#7a1f16') +
    circle(-14, 22, 7, '#d9604a') +
    '</g>';

  s +=
    '<g transform="translate(56 200) rotate(-6)">' +
    part('M-11-58L-16-74Q0-84 16-74L11-58Z', PAPER) +
    line('M-5-60L-7-74M5-60L7-74', CUT) +
    shape(GOURD, '#d8301f') +
    line('M-11-59Q0-54 11-59', OUT, HOE) +
    ink(lens(-20, -36, 18, 96, 4) + lens(-31, 40, 30, 82, 5), '#ffb59a') +
    part('M4 74Q-2 50 8 28Q26 44 4 74Z', IVORY, CUT) +
    line('M5 70Q6 54 8 40', CUT) +
    '</g>' +
    cure.art +
    la.cuff +
    '<g transform="translate(198 276) rotate(-8)">' +
    part('M-8-58L-10-72Q0-78 10-72L8-58Z', '#6a3560') +
    shape(GOURD, '#1d1820') +
    ink(lens(-20, -36, 18, 96, 4), '#8d7f98') +
    // the snake, painted in ivory
    line('M-18 72Q8 82 20 69Q26 55 2 55Q-24 55-20 43Q-16 35-4 37', 7.5, IVORY) +
    ink(lens(-14, 73, 18, 200, 7) + 'M-8 31Q8 23 25 37Q8 48-8 42Z', IVORY) +
    circle(8, 34, 2.6, INK) +
    line('M26 37h4l5-4M30 37l5 4', CUT, '#ff5a3c') +
    '</g>' +
    bane.art +
    ra.cuff;

  return card(ROLES.witch.color, back, s);
};
