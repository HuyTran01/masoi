// Wolf pup: sits up proudly with a stolen wooden clog across its jaws; a grown wolf's shadow stands behind.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, FUR, FURLINE, HOE, INK, IVORY, OUT, SON,
  band, card, circle, comb, fill, hatch, ink, knife, line, part, shape,
} from '../kit.ts';

const PALE = '#8d6f69';
const WOOD = '#f3d08c';
const GRAIN = '#a5682a';

export const wolf_pup = () => {
  const cane = (x: number, h: number) =>
    band(`M${x} 380V${h}`, '#6d8a34', 6) + line(`M${x - 5} ${h + 34}h10M${x - 5} ${h + 72}h10`, CUT);
  const print = (x: number, y: number, a: number) =>
    `<g transform="translate(${x} ${y}) rotate(${a})">${ink('M-7 4Q0-6 7 4Q5 10 0 8Q-5 10-7 4Z')}${circle(-8, -4, 2.6, INK)}${circle(-3, -8, 2.6, INK)}${circle(3, -8, 2.6, INK)}${circle(8, -4, 2.6, INK)}</g>`;
  const back =
    fill('M10 380Q14 230 52 170L34 128L58 118L66 20L112 74Q150 62 188 74L234 20L242 118L266 128L248 170Q286 230 290 380Z', '#b34a17') +
    cane(28, 226) + cane(50, 262) + cane(274, 240) +
    hatch([[28, 250, 26, -40], [28, 250, 24, 215], [50, 286, 22, -40], [274, 262, 26, 220], [274, 262, 14, -50]], '#3f5a20', OUT) +
    part('M0 336Q150 320 300 336V380H0Z', '#f0a35c') +
    print(40, 352, 60) + print(262, 356, -60);

  // tail, haunches, body, straight front legs
  let s =
    shape('M200 350Q250 346 250 300Q250 274 238 258L262 222Q284 256 282 298Q276 366 206 368Z', FUR) +
    part('M238 258L262 222Q272 238 277 256L266 252L262 266L252 256L248 268Z', PALE) +
    hatch(comb([262, 280], [236, 344], 4, 26, 92, 148), FURLINE) +
    shape('M104 214Q150 196 196 214Q208 256 222 290Q234 330 218 366H82Q66 330 78 290Q92 256 104 214Z', FUR) +
    hatch([...comb([92, 286], [86, 336], 4, 24, 118, 80), ...comb([208, 286], [214, 336], 4, 24, 62, 100)], FURLINE) +
    part('M118 228L182 228L176 262L166 256L160 284L150 266L140 284L134 256L124 262Z', PALE) +
    line('M122 290Q114 330 118 356M178 290Q186 330 182 356M150 300V358', DET, FURLINE);
  const paw = (x: number, w: number) =>
    part(`M${x - w} 368Q${x - w - 3} 346 ${x} 345Q${x + w + 3} 346 ${x + w} 368Z`, FUR, OUT) +
    line(`M${x - 6} 354V362M${x + 6} 354V362`, CUT, FURLINE) +
    [-11, 0, 11].map((d) => part(`M${x + d - 3.5} 364h7l-3.500 7z`, IVORY, CUT)).join('');
  s += paw(76, 20) + paw(224, 20) + paw(130, 19) + paw(170, 19);

  // head
  s +=
    '<g transform="translate(150 134) rotate(-5)">' +
    part('M-30 60Q-24 104 0 106Q24 104 30 60Z', FUR, OUT) +
    shape(
      'M-14-64Q2-68 18-64Q56-60 70-30L92-18L78-6L98 14L78 20L86 42L60 44Q38 66 0 68Q-38 66-60 44L-86 42L-78 20L-98 14L-78-6L-92-18L-72-32Q-76-74-66-106Q-34-92-14-64Z',
      FUR,
    ) +
    part('M-60-44Q-64-72-59-90Q-40-78-28-62Q-46-58-60-44Z', SON) +
    // the other ear folds over
    shape('M20-62Q34-96 62-84Q92-66 98-24Q80-34 62-34Q44-40 20-62Z', FUR) +
    line('M34-68Q50-62 70-44', DET, FURLINE) +
    hatch([...comb([-6, -58], [-6, -34], 2, 20, 100, 90), ...comb([8, -58], [8, -36], 2, 18, 80, 90), ...comb([-82, 8], [-66, 34], 4, 22, 8, -30), ...comb([82, 8], [66, 34], 4, 22, 172, 210)], FURLINE) +
    circle(-36, -8, 17, HOE, OUT) + circle(36, -8, 17, HOE, OUT) +
    circle(-32, -6, 9, INK) + circle(32, -6, 9, INK) +
    circle(-28, -11, 3.6, IVORY) + circle(36, -11, 3.6, IVORY) +
    ink(knife([-58, -16], [-40, -34], [-16, -14], 5) + knife([58, -16], [40, -34], [16, -14], 5)) +
    fill('M-44-36q8-8 18-3q-8 7-18 3zM44-36q-8-8-18-3q8 7 18 3z', PALE) +
    // open mouth that bites the strap
    part('M-30 44Q0 38 30 44Q26 66 0 68Q-26 66-30 44Z', '#5a1510') +
    part('M-40 28Q-36 0-18-4Q0-8 18-4Q36 0 40 28Q44 52 20 54Q6 56 0 46Q-6 56-20 54Q-44 52-40 28Z', PALE, OUT) +
    ink('M-19 2Q0-10 19 2Q18 18 0 24Q-18 18-19 2Z') +
    fill('M-10 3Q-4-1 3 1Q-3 6-10 3Z', IVORY) +
    line('M0 24V45') +
    fill([-28, -20, -26, 20, 28, 26].map((x, i) => `M${x} ${i % 3 === 1 ? 36 : 30}h2v2h-2z`).join(''), INK, ` stroke-width="${CUT}"`) +
    '</g>';
  // the clog in its jaws, seen side on: thin toe with its red strap, tall square heel
  const CLOG = 'M-80-10Q-86 6-68 10Q-28 16 4 8Q20 8 24 22L22 44H68L74 0Q80-10 72-16Q40-14 10-10Q-30-18-80-10Z';
  s +=
    '<g transform="translate(152 204) rotate(9) scale(-1 1)">' +
    shape(CLOG, WOOD) +
    part('M-80-10Q-30-18 10-10Q40-14 72-16Q76-8 68-6Q40-4 10 0Q-30-8-76-2Z', '#fbe6b4', CUT) +
    line('M-60 4Q-34 8-10 4M32 20H62M30 32H60', CUT, GRAIN) +
    band('M-80-11Q-72-27-62-27Q-52-26-48-12', '#4a2a16', 11) +
    '</g>' +
    '<g transform="translate(150 134) rotate(-5)">' +
    part('M-26 59L-20 80L-12 60ZM26 59L20 80L12 60Z', IVORY, DET) +
    '</g>';

  return card(ROLES.wolf_pup.color, back, s);
};
