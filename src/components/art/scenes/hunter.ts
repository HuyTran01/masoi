// Hunter: down on one knee, one eye shut, the long matchlock laid dark across a rising moon.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, INK, IVORY, OUT, SKINLINE, SON,
  arm, band, card, circle, comb, fist, hatch, ink, knife, line, neck, part, rays, shape,
} from '../kit.ts';

const COAT = '#e2702b';
const FOLD = '#ffd0a0';
const FLESH = '#e3ab78';
const BRASS = '#e2ad45';
const IRON = '#2b2530';
const ROPE = '#f0dcae';

export const hunter = () => {
  // open moonlit clearing; trunks only at the left edge, behind his back
  const trunk = (x: number, w: number) =>
    part(`M${x} 0L${x + 3} 380H${x + w - 3}L${x + w} 0Z`, '#2c1a10') +
    hatch([...comb([x + w * 0.35, 40], [x + w * 0.35, 280], 4, 46, 90, 90), ...comb([x + w * 0.7, 70], [x + w * 0.7, 250], 3, 36, 90, 90)], '#8a5c38');
  const back =
    rays(196, 146, 108, 34, '#8d5a34', 24, 44) +
    circle(196, 146, 104, '#f6dfa8', DET) +
    circle(214, 76, 9, '#e3bd77') + circle(256, 200, 11, '#e3bd77') +
    trunk(14, 20) + trunk(38, 10) +
    part('M0 312Q70 292 150 306T300 296V380H0Z', '#2c1a10') +
    hatch(comb([150, 326], [274, 316], 7, 15, 270, 270), '#8a5c38');

  // kneeling leg folded under him, front foot planted
  const cloth = { col: '#2f5560', carve: '#a3c6c4' };
  const hind = arm([104, 280], [118, 346], [54, 348], { ...cloth, w: [27, 22, 16] });
  const fore = arm([112, 284], [200, 274], [206, 338], { ...cloth, w: [28, 23, 17] });
  let s =
    hind.sleeve +
    part('M64 334L60 362Q44 366 34 358Q22 350 26 330Q32 322 42 330Q46 336 64 334Z', FLESH, OUT) +
    line('M28 340L36 343', CUT) +
    hind.cuff +
    fore.sleeve +
    part('M192 334H222Q228 346 246 350Q258 354 256 366H192Z', FLESH, OUT) +
    line('M246 354V362M236 351V361', CUT) +
    fore.cuff;

  s +=
    shape('M74 184Q104 168 140 182Q158 194 152 232L154 300Q112 316 68 302L74 244Q60 202 74 184Z', COAT) +
    hatch([...comb([82, 276], [140, 278], 5, 24, 98, 82), ...comb([80, 200], [78, 232], 3, 24, 84, 92)], FOLD) +
    band('M70 262Q112 276 154 262', IRON, 10) +
    line('M78 188Q104 236 150 254M88 182Q116 226 152 242', 9) +
    line('M78 188Q104 236 150 254M88 182Q116 226 152 242', 4.6, ROPE) +
    neck(106, 172, FLESH, 38);

  // supporting arm: elbow on the knee, palm under the barrel
  const G = 'translate(152 188) rotate(-18)';
  const far = arm([138, 206], [196, 246], [216, 190], { col: COAT, carve: FOLD, cuff: SON, w: [20, 18, 15] });
  s += far.sleeve + part('M202 192Q196 168 206 160L232 152Q242 162 236 178Q232 188 230 194Z', FLESH, OUT);

  // head behind the stock
  s +=
    '<g transform="translate(104 118) rotate(7)">' +
    shape(HEAD, FLESH) +
    ink('M-46-14C-46-42-26-57 0-57C26-57 46-42 46-14Q10-34-24-26L-28 14Q-36 16-40 24Q-48 6-46-14Z') +
    part('M-26-4a9 11 0 1 0-2 21', FLESH) +
    part('M47-13Q6-42-47-12L-46-30Q0-62 46-29Z', SON) +
    line('M40-25Q0-46-40-24', CUT, '#f5a58a') +
    // khan dau riu: the two stiff ends stand up at the brow
    part('M16-40Q8-66-8-78L12-86Q24-70 26-46Z', SON, OUT) +
    part('M22-42Q30-70 48-84L60-68Q44-58 34-36Z', SON, OUT) +
    part('M12-46Q24-56 38-44Q36-30 24-30Q12-32 12-46Z', '#8d1c14') +
    part('M-6 3Q6-9 18 3Q6 13-6 3Z', IVORY, CUT) +
    circle(9, 2.5, 5, INK) +
    ink(knife([24, 2], [33, 10], [42, 2], 3.6) + knife([-13, -7], [4, -14], [18, -3], 4.5) + knife([42, -5], [34, -10], [24, -3], 4.2)) +
    ink(knife([20, 2], [36, 18], [18, 21], 2.8), SKINLINE) +
    circle(-12, 22, 7, '#c9603f') +
    ink(knife([20, 26], [34, 22], [40, 34], 3.6) + knife([20, 26], [4, 22], [-4, 35], 3.6)) +
    ink(knife([14, 38], [22, 36], [32, 37], 2.2), '#7a2417') +
    '</g>';

  // the musket: one dark line from shoulder to frame
  s +=
    `<g transform="${G}">` +
    shape('M-104 2L-94 40Q-60 28-22 12L30 9V-6L-18-7Q-60-6-104 2Z', IRON) +
    part('M10-7H138V-9H144V8H138V6H10Z', IRON, OUT) +
    line('M-90 10Q-56 3-20 0M30-1H134', CUT, '#8d8296') +
    part('M50-8H57V8H50ZM106-8H113V8H106Z', BRASS, CUT) +
    part('M6-9H34V3Q20 7 6 3Z', BRASS, DET) +
    band('M12-8Q6-24 22-26', BRASS, 3) +
    circle(24, -26, 4.5, '#ff5a2a', DET) +
    line('M2 12Q8 24 20 10', DET) +
    '</g>';
  s += part('M206 172Q202 156 214 152Q224 152 224 164Q222 176 212 180Z', FLESH, OUT) + far.cuff;

  const grip = fist(140, 193, 7, { col: FLESH, rot: -62 });
  const near = arm([90, 204], [66, 258], grip.wrist, { col: COAT, carve: FOLD, cuff: SON, w: [22, 19, 15] });
  s += near.sleeve + grip.art + near.cuff;

  return card(ROLES.hunter.color, back, s);
};
