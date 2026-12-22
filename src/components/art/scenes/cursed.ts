// Cursed: his knees give way as one hand turns into a claw; the other clamps it, and his shadow is already a wolf.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, HOE, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, card, fill, cheeks, circle, comb, digit, fist, hatch, ink, knife, lens, line, neck, part, shape,
} from '../kit.ts';

const SHIRT = '#ead9b4';
const FOLD = '#a07c4e';
const PANTS = '#a34a2c';
const PLEAT = '#f0aa85';
const SHADE = '#2c1433';
const PELT = '#a5765a';
const FLUFF = '#f1d6b4';

const foot = (x: number, y: number) =>
  part(`M${x - 14} ${y - 20}H${x + 12}Q${x + 14} ${y - 6} ${x + 34} ${y - 4}Q${x + 42} ${y} ${x + 38} ${y + 6}H${x - 14}Q${x - 20} ${y - 6} ${x - 14} ${y - 20}Z`, SKIN, OUT) +
  line(`M${x + 23} ${y - 4}V${y + 4}M${x + 31} ${y - 3}V${y + 4}`, CUT);

export const cursed = () => {
  // mud wall; the shadow starts at his feet and bends over him
  const back =
    hatch([...comb([22, 120], [26, 250], 6, 40, 4, -4), ...comb([70, 40], [30, 90], 3, 34, -6, 2)], '#b57bb0') +
    part('M0 350Q150 342 300 350V380H0Z', '#5c2f5a') +
    part(
      'M112 367Q190 350 196 300Q206 230 186 176Q176 146 146 128L96 116L112 100L122 108L130 94L142 104L152 92L166 88' +
        'L148 82L140 98L130 80L112 78L104 98L92 76L74 74L64 90L56 70Q38 68 36 54Q38 44 54 44Q86 42 116 26Q138 14 160 24' +
        'L176 22Q190 22 198 40L224 26Q232 38 228 54Q252 64 262 90L278 92L272 112Q284 134 282 156L292 166L282 182Q286 220 278 250L286 264L270 276Q262 320 246 367Z',
      SHADE,
    ) +
    part('M112 50Q128 34 148 44Q134 58 112 50Z', HOE, CUT) + ink(lens(131, 41, 12, 100, 3)) +
    circle(45, 54, 3, '#8d6a94') +
    hatch(comb([236, 88], [262, 230], 6, 34, 64, 98), '#6d4478');
  // oil lamp that throws it
  const lamp =
    part('M26 318H62L56 330H32ZM40 330H48V356H60V366H28V356H40Z', '#8a4a2a') +
    part('M44 280Q58 300 52 312Q44 320 36 312Q30 300 44 280Z', HOE) +
    ink(lens(44, 312, 16, -90, 4), IVORY);

  // buckling legs
  const far = arm([154, 288], [178, 322], [134, 344], { col: PANTS, carve: PLEAT, w: [20, 18, 15] });
  const near = arm([168, 286], [226, 306], [196, 342], { col: PANTS, carve: PLEAT, w: [22, 19, 15] });
  let s = lamp + far.sleeve + foot(130, 360) + far.cuff + near.sleeve + foot(194, 361) + near.cuff;

  // torso bent backwards
  s +=
    shape('M70 226Q82 200 120 198Q152 200 162 222Q176 254 196 290Q172 312 136 304Q118 270 86 258Q68 246 70 226Z', SHIRT) +
    hatch([...comb([96, 232], [120, 262], 4, 26, 40, 56), ...comb([150, 262], [168, 284], 3, 22, 60, 66)], FOLD) +
    part('M134 294Q168 298 192 280L198 292Q170 314 138 308Z', SON) +
    neck(108, 188, SKIN, 30);

  // the arm that is no longer his: forearm first, so it rises out of the torn sleeve
  s +=
    // fingers first, then forearm and palm as one outline: no seam that reads as a handle
    '<g transform="translate(234 130) rotate(-30)">' +
    [[-15, -9, -28], [0, -14, 0], [15, -9, 28]].map(([x, y, a]) =>
      `<g transform="translate(${x} ${y}) rotate(${a})">` + part('M-7-17Q-10-38 7-50Q3-35 8-17Z', IVORY, DET) + digit([0, 2], [0, -16], PELT, 9) + '</g>').join('') +
    '</g>' +
    // wrist bent, claws curling back toward his own face
    shape('M210 262C212 228 230 198 227 168Q202 152 204 128Q218 102 248 108Q274 122 266 150Q262 160 261 170Q268 176 268 188L282 200L263 206L273 222L258 226C260 240 258 250 256 262Z', PELT) +
    hatch([[230, 232, 30, 108], [248, 222, 26, 94], [244, 192, 20, 86], [226, 132, 18, 56], [242, 138, 20, 70]], FLUFF) +
    // upper arm, bent elbow, then three big teeth of torn cloth where the wolf forearm comes out
    shape('M122 198Q176 206 210 236L221 221L232 243L245 227L254 246L268 238Q274 266 250 278Q226 288 194 268Q168 250 140 240Z', SHIRT) +
    // shade along the top of the sleeve so the arm stands off the chest at thumbnail size
    fill('M123 200Q176 207 209 237L204 250Q178 222 134 214Z', FOLD) +
    hatch([[236, 266, 30, -10]], FOLD);

  // his other hand grabs the upper arm to hold it back, well clear of the fur
  const clamp = fist(164, 238, 14, { rot: -34 });
  const grab = arm([82, 222], [96, 290], clamp.wrist, { col: SHIRT, carve: FOLD, cuff: PANTS, w: [20, 18, 15] });
  s +=
    grab.sleeve +
    // shoulder of the shirt laid over the root of the sleeve: the arm grows from the body
    fill('M64.2 231.2Q68 206 97 199L99.8 212.8L80 236Z', SHIRT) +
    line('M64.2 231.2Q68 206 97 199L99.8 212.8') +
    clamp.art +
    grab.cuff;

  // head thrown back: one eye his, one the wolf's
  s +=
    '<g transform="translate(100 146) rotate(-12)">' +
    shape('M-48 20C-66-30-46-62-10-64L-22-78L2-68L8-84L18-66C48-58 64-30 48 20Z', INK) +
    part(HEAD, SKIN, OUT) +
    ink('M-47-2C-50-40-26-58 0-58C26-58 50-40 47-2Q42-14 36-26L28-16L18-32L8-20L-4-34L-14-20L-26-30Q-40-18-47-2Z') +
    hatch(comb([-34, -44], [30, -46], 5, 20, 120, 60), '#8d7484') +
    cheeks(33, 18) +
    part('M-36 0Q-22-16-7 1Q-21 13-36 0Z', IVORY, CUT) + circle(-20, -1, 4.6, INK) +
    part('M36 0Q22-16 7 1Q21 13 36 0Z', '#ffd22e', DET) + ink(lens(21, -8, 15, 90, 4)) +
    ink(knife([-38, -1], [-22, -19], [-6, 1], 3) + knife([38, -1], [22, -19], [6, 1], 3.6)) +
    ink(knife([-36, -11], [-22, -22], [-9, -21], 3) + knife([37, -19], [22, -16], [7, -9], 4)) +
    ink(knife([-1, 0], [11, 14], [-7, 16], 2.8), SKINLINE) +
    part('M-19 27Q0 18 19 27Q22 42 0 44Q-22 42-19 27Z', '#6e130f') +
    part('M-16 27Q0 20 16 27L14 32H-14ZM-12 41L-10 37H10L12 41Q0 44-12 41Z', IVORY, CUT) +
    line('M-6 23V32M5 23V32', CUT) +
    '</g>';

  return card(ROLES.cursed.color, back, s);
};
