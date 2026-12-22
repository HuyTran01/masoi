// Werewolf: a wolf in a torn robe rears under the blood moon, both claws raised to pounce.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, FUR, FURLINE, HOE, INK, IVORY, OUT, SON,
  arm, card, circle, comb, fill, hatch, ink, knife, line, part, rays, shape,
} from '../kit.ts';

const ROBE = '#4c66b4';
const FOLD = '#c2cdf4';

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

  // two paws raised to pounce: the right one up by the ear, the left one thrust forward
  const paw =
    [40, 54, 68].map((x) => part(`M${x - 5} 114q-3-14 7-24q-1 12 5 24z`, IVORY, CUT)).join('') +
    part('M70 164C72 148 80 136 90 138C98 144 92 162 76 172Z', FUR, OUT) +
    part('M42 184C32 160 26 126 36 112Q54 102 72 112C82 126 78 160 72 184Z', FUR, OUT) +
    line('M48 111V128M61 111V128', CUT, FURLINE) +
    fill('M40 146Q54 128 69 146Q67 160 54 158Q41 160 40 146Z', '#8d6f69');
  const raised = arm([116, 238], [40, 238], [52, 158], { col: ROBE, carve: FOLD, w: [24, 19, 17] });
  s += raised.sleeve + `<g transform="translate(-4 -14)">${paw}</g>` + raised.cuff;

  // thrust arm goes under the ruff, which hides its root
  const lunge = arm([204, 250], [184, 344], [232, 304], { col: '#7089d0', carve: FOLD, w: [26, 20, 17] });
  s += lunge.sleeve;

  // ruff, lower jaw, mouth, skull
  s +=
    part('M96 176L78 219L101 215L96 248L123 232L137 264L159 237L181 259L193 230L217 237L211 192Z', FUR, OUT) +
    hatch([...comb([110, 199], [148, 219], 4, 24, 110, 92), ...comb([166, 217], [197, 208], 3, 22, 84, 66)], FURLINE) +
    fill('M170 145L244 134Q211 159 233 185L193 176Z', '#6e130f') +
    part('M197 172Q217 154 240 165Q251 172 242 181Q217 192 197 172Z', '#dd4a30', CUT) +
    part('M206 180L209 162L218 184ZM222 187L227 170L234 185ZM237 183L248 165L251 181Z', IVORY, CUT) +
    part('M143 159L202 172Q231 190 249 171Q265 175 259 194Q249 210 228 212L220 226L208 215L193 228L186 212L159 219Z', FUR, OUT) +
    part('M197 145L204 162L212 143ZM215 141L222 154L228 137ZM240 133L249 155L259 129Z', IVORY, CUT) +
    shape(
      'M99 219L105 190L78 188L96 163L76 150L99 134Q101 112 112 96L96 17L143 64Q152 60 161 64L188 11L197 73' +
        'Q206 92 214 102Q236 102 258 108Q272 110 272 122Q270 134 256 136Q236 144 214 146Q196 150 184 158Q180 172 166 176L170 192L150 186L146 208L130 192Z',
      FUR,
    ) +
    part('M112 82L105 38L132 67Q119 71 112 82ZM168 67L184 31L188 71Q179 64 168 67Z', SON) +
    ink('M262 99Q287 99 286 116Q280 125 269 120Q260 112 262 99Z') +
    ink(knife([255, 136], [228, 138], [184, 159], 3)) +
    hatch([...comb([119, 105], [123, 172], 5, 28, 172, 146), ...comb([148, 91], [150, 159], 4, 22, 150, 128), ...comb([222, 105], [249, 107], 3, 14, 100, 100)], FURLINE) +
    part('M168 118Q184 96 213 109Q197 125 168 118Z', HOE) +
    ink('M193 103Q200 112 194 122Q186 112 193 103Z') +
    ink(knife([155, 105], [184, 87], [220, 107], OUT));

  s += `<g transform="translate(232 304) rotate(30) translate(-56 -172)">${paw}</g>` + lunge.cuff;

  return card(ROLES.werewolf.color, back, s);
};
