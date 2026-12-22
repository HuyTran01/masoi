// Bodyguard: a village guard lunges behind a clawed rattan shield; a small villager hides at his back.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HEAD, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, band, card, circle, comb, fill, fist, hatch, ink, knife, lens, line, part, shape,
} from '../kit.ts';

const COAT = '#b5432a';
const FOLD = '#f0aa85';
const FLESH = '#e3ab78';
const BRASS = '#e2ad45';
const CANE = '#7a4a14';
const CLOTH = '#22365f';
const BLUES = '#8fa3d6';

const oval = (rx: number, ry: number, col: string, w = 0) =>
  `<ellipse rx="${rx}" ry="${ry}" fill="${col}"${w ? ` stroke-width="${w}"` : ''}/>`;

/** One ring of cane weave: short bars across the ring. */
const weave = (rx: number, ry: number) =>
  `<ellipse rx="${rx}" ry="${ry}" fill="none" stroke="${CANE}" stroke-width="9" stroke-linecap="butt" stroke-dasharray="2.400 6"/>`;

export const bodyguard = () => {
  // village gate: tiled roof, brick posts, barred door, ground
  const post = (x: number) =>
    part(`M${x} 74H${x + 40}V340H${x}Z`, '#5c9576') +
    line([104, 138, 172, 206].map((y, i) => `M${x} ${y}h40m${i % 2 ? -27 : -13} 0v34`).join(''), CUT);
  const back =
    part('M54 74H246V340H54Z', '#b9d0a0') +
    line('M86 74V340M118 74V340M182 74V340M214 74V340', CUT, '#5c8a5e') +
    post(14) + post(246) +
    part('M0 78Q26 66 40 34H260Q274 66 300 78Z', '#1c4634') +
    hatch(comb([52, 44], [248, 44], 9, 28, 112, 68), '#7fb394') +
    part('M0 334Q150 320 300 334V380H0Z', '#1c4634');

  // the villager he shelters
  let s =
    '<g transform="translate(2 8)">' +
    shape('M222 372Q216 306 236 290H262Q284 306 284 372Z', '#8a5a36') +
    part('M228 252Q226 294 249 296Q272 294 272 252Z', SKIN, OUT) +
    part('M230 262Q236 254 243 262Q236 269 230 262ZM248 262Q255 254 262 262Q255 269 248 262Z', IVORY, CUT) +
    circle(234.500, 262, 2.8, INK) + circle(252.500, 262, 2.8, INK) +
    ink(knife([228, 254], [234, 247], [243, 249], 2) + knife([249, 249], [257, 247], [264, 254], 2)) +
    part('M239 279Q245 272 251 279Q245 288 239 279Z', '#6e130f', CUT) +
    shape('M214 258Q234 238 250 218Q264 238 285 258Q250 246 214 258Z', '#ecd08a') +
    hatch(comb([246, 230], [254, 230], 3, 24, 130, 50), CANE) +
    '</g>';

  // lunge: back leg braced, front knee bent hard
  const hind = arm([188, 276], [220, 312], [232, 338], { col: CLOTH, carve: BLUES, w: [26, 20, 15] });
  const fore = arm([170, 282], [84, 296], [92, 336], { col: CLOTH, carve: BLUES, w: [27, 24, 17] });
  s +=
    hind.sleeve +
    part('M220 336H248Q262 350 262 367H196Q200 350 220 336Z', FLESH, OUT) +
    hind.cuff +
    fore.sleeve +
    part('M76 330H110V367H42Q44 348 76 330Z', FLESH, OUT) +
    line('M54 353V366M65 348V366M208 354V366M218 350V366', CUT) +
    fore.cuff;

  // spear shaft passes behind the body
  const TILT = 'translate(226 126) rotate(24)';
  const spear =
    `<g transform="${TILT}">` +
    band('M0-64V150', '#8a5a2a', 8) +
    shape('M-9-62Q-18-80 0-108Q18-80 9-62Z', '#e8ebe2') +
    line('M0-94V-66', CUT) +
    part('M-11-64H11L14-38L6-46L0-34L-6-46L-14-38Z', SON) +
    '</g>';
  s +=
    spear +
    shape('M112 196Q118 160 158 156Q202 154 222 184Q220 226 206 256L218 300Q172 316 124 300L136 252Q116 226 112 196Z', COAT) +
    hatch([...comb([176, 200], [196, 214], 3, 34, 96, 104), ...comb([146, 268], [196, 268], 5, 28, 98, 80)], FOLD) +
    band('M136 256Q170 266 206 256', CLOTH, 10) +
    part('M126 132V158Q150 184 180 158V132Z', FLESH, OUT) +
    fill('M127 134H179V148Q152 170 127 150Z', SKINLINE) +
    part('M118 164Q150 196 192 162L200 176Q152 214 112 180Z', BRASS, OUT);

  // small hands grip the back of his coat
  s += arm([268, 334], [248, 338], [226, 314], { col: '#8a5a36', carve: '#d9a36a', w: [15, 13, 10] }).sleeve + part('M226 320C216 322 200 316 200 306C202 294 220 296 228 302Z', SKIN, OUT) + line('M203 303L212 306M203 310L212 313', CUT);

  // head turned to the threat
  s +=
    '<g transform="translate(146 100)">' +
    part('M36-26L74-40L68-26L82-12L40-14Z', CLOTH, OUT) +
    shape('M-8-52Q-20-60-12-69Q-2-77 12-74Q25-69 20-60Q18-54 14-50Z', INK) +
    shape(HEAD, FLESH) +
    ink('M46-14C46-42 26-57 0-57C-26-57-46-42-46-14Q-10-36 24-26L28 14Q36 16 40 24Q48 6 46-14Z') +
    part('M26-4a9 11 0 1 1 2 21', FLESH) +
    part('M-47-13Q-6-42 47-12L46-28Q0-60-46-29Z', CLOTH) +
    line('M-40-24Q0-46 40-24', CUT, BLUES) +
    part('M-38 3Q-29-9-18 3Q-28 11-38 3ZM18 3Q4-10-6 3Q4 12 18 3Z', IVORY, CUT) +
    circle(-29, 2.5, 4.6, INK) + circle(2, 2.5, 5, INK) +
    ink(knife([-43, -8], [-30, -12], [-15, 0], 4.5) + knife([24, -10], [6, -13], [-9, 0], 4.5)) +
    ink(knife([-13, 0], [-26, 18], [-10, 20], 2.8), SKINLINE) +
    circle(16, 21, 7, '#c9603f') +
    ink(knife([-14, 25], [-30, 22], [-37, 37], 4) + knife([-14, 25], [4, 22], [14, 38], 4)) +
    ink(knife([-24, 36], [-14, 33], [-3, 36], 2.4), '#7a2417') +
    '</g>';

  // spear arm: elbow out, forearm folded back up to the shaft
  const grip = fist(226, 126, 6, { col: FLESH, rot: 24, flip: -1 });
  const ra = arm([196, 192], [262, 196], grip.wrist, { col: COAT, carve: FOLD, cuff: BRASS, w: [24, 18, 15] });
  s += ra.sleeve + `<g transform="${TILT}">${line('M0-30V24', 12.8)}${line('M0-38V32', 8, '#8a5a2a')}</g>` + grip.art + ra.cuff;

  // shield arm drives forward from a bent elbow; the hand is in the grip behind the shield
  const la = arm([128, 190], [152, 252], [94, 250], { col: COAT, carve: FOLD, w: [24, 20, 17] });
  s +=
    la.sleeve +
    '<g transform="translate(72 216)">' +
    `<g transform="translate(7 2)">${oval(52, 66, CANE, OUT)}</g>` +
    oval(53, 66, BRASS, OUT) +
    weave(46, 58) +
    oval(39.5, 51, '#c47d24', DET) +
    weave(33, 42) +
    oval(27, 33, BRASS, DET) +
    oval(14, 17, SON, DET) +
    circle(-4, -6, 3.5, '#f5b59a') +
    ink([[-40, -30, 62, 40], [-42, -8, 74, 40], [-36, 14, 66, 40]].map(([x, y, l, a]) => lens(x, y, l, a, 5)).join('')) +
    '</g>';

  return card(ROLES.bodyguard.color, back, s);
};
