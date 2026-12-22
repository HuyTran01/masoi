// Seer: the reference card. A medium with closed eyes bears a bronze water tray; an open eye floats in it.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HOE, INK, IVORY, OUT, SKIN, SKINLINE, SON,
  arm, card, cheeks, circle, comb, carve, hatch, ink, knife, line, neck, part, rays, rimHold, shape, HEAD,
} from '../kit.ts';

export const seer = () => {
  const shawl = '#7a3b2a';
  const fold = '#d09a70';
  const silk = '#241a22';
  const silkLine = '#8d7484';

  // night sky: halo and the Dipper
  const stars: [number, number][] = [[30, 46], [52, 62], [48, 92], [70, 112], [228, 36], [262, 52], [250, 84]];
  const back =
    carve('#6a5cb8', 8, 28) +
    rays(150, 112, 96, 26, '#8c7fd0', 56, 120, 6) +
    circle(150, 112, 92, '#e8e0f2', DET) +
    line('M30 46 52 62 48 92 70 112M228 36 262 52 250 84', CUT, IVORY) +
    stars.map(([x, y]) => circle(x, y, 4.5, IVORY, CUT)).join('');

  let s =
    shape('M40 400Q42 266 118 226Q150 244 182 226Q258 266 260 400Z', shawl) +
    hatch([...comb([112, 238], [78, 280], 5, 34, 112, 120), ...comb([188, 238], [222, 280], 5, 34, 68, 60)], fold) +
    part('M118 172L96 232L124 224L132 190H168L176 224L204 232L182 172Z', silk) +
    neck(150, 202, SKIN, 40) +
    part('M118 230L150 272L182 230L176 226Q150 250 124 226Z', '#f3e7cb');

  // khan mo qua: square silk folded to a beak over the brow
  s +=
    '<g transform="translate(150 138)">' +
    shape('M-56 30C-76-46-44-76-9-78L0-92L9-78C44-76 76-46 56 30Q50 42 42 30L-42 30Q-50 42-56 30Z', silk) +
    part(HEAD, SKIN) +
    part('M-49 14C-54-26-42-52 0-60C42-52 54-26 49 14L40 8C42-14 26-34 0-46C-26-34-42-14-40 8Z', silk) +
    hatch([...comb([-12, -74], [-46, -46], 5, 24, 132, 104), ...comb([12, -74], [46, -46], 5, 24, 48, 76)], silkLine) +
    cheeks() +
    // thin brows, closed lids bowing down, small nose and mouth: all knife strokes
    ink(knife([-33, -15], [-20, -24], [-8, -16], 2.6) + knife([33, -15], [20, -24], [8, -16], 2.6)) +
    ink(knife([-33, -2], [-21, 11], [-8, -1], 4) + knife([33, -2], [21, 11], [8, -1], 4)) +
    ink(knife([1, -4], [10, 15], [-6, 16], 2.6), SKINLINE) +
    part('M-11 28Q-5 23 0 26Q5 23 11 28Q0 39-11 28Z', SON, CUT) +
    line('M-9 28.500Q0 31 9 28.500', CUT) +
    '</g>';

  // tray of water held at both sides
  const X = 150;
  const Y = 272;
  const R = 56;
  const left = rimHold(X, Y, R, 138);
  const right = rimHold(X, Y, R, 42);
  const style = { col: shawl, carve: fold, cuff: fold, w: [18, 19, 11] as [number, number, number] };
  const la = arm([104, 246], [50, 308], left.wrist, style);
  const ra = arm([196, 246], [250, 308], right.wrist, style);
  s +=
    la.sleeve +
    ra.sleeve +
    circle(X, Y, R, '#c98a24', OUT) +
    rays(X, Y, 47, 24, '#6a3f0c', 7, 7, CUT) +
    circle(X, Y, 43, ROLES.seer.color, DET) +
    line(`M${X - 30} ${Y - 26}q30-14 60 0M${X - 30} ${Y + 26}q30 14 60 0`, CUT, '#b9b0e8') +
    part(`M${X - 40} ${Y}Q${X} ${Y - 40} ${X + 40} ${Y}Q${X} ${Y + 40} ${X - 40} ${Y}Z`, IVORY, DET) +
    circle(X, Y, 19, HOE, DET) +
    circle(X, Y, 9, INK) +
    circle(X + 5, Y - 5, 3.5, IVORY) +
    ink(knife([X - 41, Y - 1], [X, Y - 44], [X + 41, Y - 1], 4)) +
    left.art +
    right.art +
    la.cuff +
    ra.cuff;

  return card(ROLES.seer.color, back, s);
};
