// Werewolf: a wolf in a torn robe has just pulled off the smiling human mask; the other paw is raised to strike.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, FUR, FURLINE, HOE, INK, IVORY, OUT, SKINLINE, SON,
  arm, card, circle, comb, fill, hatch, ink, knife, line, part, rays, rimHold, shape,
} from '../kit.ts';

const ROBE = '#2c3a70';
const FOLD = '#8b9ad6';

export const werewolf = () => {
  const moon = '#f0b04e';
  const back =
    rays(158, 132, 124, 36, '#cf4a2a', 26, 48) +
    circle(158, 132, 118, moon, DET) +
    circle(82, 72, 9, '#dc8c34') + circle(236, 196, 13, '#dc8c34') + circle(222, 54, 8, '#dc8c34') +
    part('M8 262L34 226L62 262V300H8ZM232 262L262 222L296 262V300H232Z', '#3a0d0d');

  let s =
    shape('M34 400Q40 300 78 246Q112 206 160 208Q214 206 238 250Q262 300 264 400Z', ROBE) +
    hatch([...comb([150, 262], [176, 330], 4, 40, 96, 84), ...comb([196, 330], [226, 350], 3, 34, 84, 74)], FOLD);

  // raised paw, a wooden mitten: elbow out to the side, forearm straight up
  const raised = arm([116, 238], [40, 238], [52, 158], { col: ROBE, carve: FOLD, w: [24, 19, 17] });
  s +=
    raised.sleeve +
    '<g transform="translate(-4 -14)">' +
    [40, 54, 68].map((x) => part(`M${x - 5} 114q-3-14 7-24q-1 12 5 24z`, IVORY, CUT)).join('') +
    part('M42 184C32 160 26 126 36 112Q54 102 72 112C82 126 78 160 72 184Z', FUR, OUT) +
    part('M70 164C72 148 80 136 90 138C98 144 92 162 76 172Z', FUR, OUT) +
    line('M48 111V128M61 111V128', CUT, FURLINE) +
    fill('M40 146Q54 128 69 146Q67 160 54 158Q41 160 40 146Z', '#8d6f69') +
    '</g>' +
    raised.cuff;

  // ruff, lower jaw, mouth, skull
  s +=
    part('M104 176L88 214L108 210L104 240L128 226L140 254L160 230L180 250L190 224L212 230L206 190Z', FUR, OUT) +
    hatch([...comb([116, 196], [150, 214], 4, 24, 110, 92), ...comb([166, 212], [194, 204], 3, 22, 84, 66)], FURLINE) +
    fill('M170 148L236 138Q206 160 226 184L190 176Z', '#6e130f') +
    part('M194 172Q212 156 232 166Q242 172 234 180Q212 190 194 172Z', '#dd4a30', CUT) +
    part('M202 179L205 163L213 183ZM216 185L221 170L227 184ZM230 182L239 166L242 180Z', IVORY, CUT) +
    part('M146 160L198 172Q224 188 240 171Q255 175 249 192Q240 206 222 208L214 220L204 210L190 222L184 208L160 214Z', FUR, OUT) +
    part('M194 148L200 163L207 146ZM210 144L216 156L222 141ZM232 137L240 157L249 134Z', IVORY, CUT) +
    shape(
      'M106 214L112 188L88 186L104 164L86 152L106 138Q108 118 118 104L104 34L146 76Q154 72 162 76L186 28L194 84' +
        'Q206 92 214 102Q236 102 258 108Q272 110 272 122Q270 134 256 136Q236 144 214 146Q196 150 184 158Q180 172 166 176L170 192L150 186L146 208L130 192Z',
      FUR,
    ) +
    part('M118 92L112 52L136 78Q124 82 118 92ZM168 78L182 46L186 82Q178 76 168 78Z', SON) +
    ink('M252 107Q274 107 273 122Q268 130 258 126Q250 118 252 107Z') +
    ink(knife([246, 140], [222, 142], [182, 160], 3)) +
    hatch([...comb([124, 112], [128, 172], 5, 28, 172, 146), ...comb([150, 100], [152, 160], 4, 22, 150, 128), ...comb([216, 112], [240, 114], 3, 14, 100, 100)], FURLINE) +
    part('M168 124Q182 104 208 116Q194 130 168 124Z', HOE) +
    ink('M190 110Q197 118 191 127Q184 118 190 110Z') +
    ink(knife([156, 112], [182, 96], [214, 114], OUT));

  // the mask: hollow eyes, painted cheeks, loose ribbon
  const face = 'M-52-14C-52-50-30-64 0-64C30-64 52-50 52-14C52 28 28 62 0 62C-28 62-52 28-52-14Z';
  const paw = rimHold(124, 296, 50, 18, { col: FUR, claw: true });
  const hold = arm([206, 238], [260, 292], paw.wrist, { col: ROBE, carve: FOLD, w: [26, 20, 17] });
  s +=
    hold.sleeve +
    '<g transform="translate(124 296) rotate(-10)">' +
    part('M-50-18Q-70-14-76 6L-84 40L-72 34L-66 46Q-64 10-48 0Z', SON) +
    fill(face, INK, ' transform="translate(6 5)" stroke-width="4.200"') +
    part(face, '#fbe3bb', OUT) +
    circle(-32, 14, 9, '#dd5a44') + circle(30, 14, 9, '#dd5a44') +
    ink('M-39-6Q-23-28-7-6Q-23-15-39-6ZM39-6Q23-28 7-6Q23-15 39-6Z') +
    ink(knife([-40, -26], [-24, -42], [-7, -28], 3) + knife([40, -26], [24, -42], [7, -28], 3)) +
    ink(knife([1, -8], [11, 11], [-7, 12], 2.6), SKINLINE) +
    circle(0, -44, 5, SON) +
    part('M-27 22Q0 32 27 22Q18 50 0 50Q-18 50-27 22Z', '#6e130f') +
    ink('M-21 26.500Q0 34 21 26.500L17 34Q0 41-17 34Z', IVORY) +
    '</g>' +
    paw.art +
    hold.cuff;

  return card(ROLES.werewolf.color, back, s);
};
