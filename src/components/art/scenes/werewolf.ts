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

  // one paw for both hands, fingers apart, thumb turned in towards the head
  const PAW = 'M-15 -5C-16 5 -20 8 -25 11Q-36 20 -31 30Q-23 34 -19 23L-16 21Q-25 36 -17 45Q-7 51 -6 37L-5 28Q-8 49 2 52Q13 51 8 28L8 27Q11 46 20 43Q28 38 22 28L18 18Q24 7 15 -5Z';
  const paw =
    part('M-33 25Q-43 37-33 49Q-33 36-23 31ZM-21 42Q-28 59-13 69Q-17 53-7 46ZM-3 49Q-6 70 10 77Q4 62 8 50ZM14 40Q16 57 31 62Q22 50 24 37Z', IVORY, DET) +
    part(PAW, FUR, OUT);
  const raised = arm([116, 238], [40, 238], [52, 158], { col: ROBE, carve: FOLD, w: [24, 19, 17] });
  s +=
    raised.sleeve +
    // the shoulder of the robe covers the root of the sleeve: the upper arm grows from the body
    fill('M70.5 250L128 232V274H70.5Z', ROBE) +
    // turned over, palm and pads to us
    `<g transform="translate(53 151) rotate(174)">${paw}${fill('M-11 0Q-10 20 3 14Q15 18 13 0Q1-6-11 0ZM-19 36q6-8 10 0q-4 7-10 0ZM-3 44q6-9 11 0q-5 8-11 0ZM15 34q8-8 10 0q-3 8-10 0Z', '#8d6f69')}</g>` +
    raised.cuff;

  // the other arm grows from the shoulder and reaches forward in one open curve; the ruff hides its root
  s +=
    fill('M192 222C260 222 282 260 270 302L236 310C234 286 220 268 180 258Z', '#6480cc') +
    line('M214 214C260 226 282 260 270 302', OUT) +
    line('M184 259C220 268 234 286 236 310', OUT) +
    hatch([[232, 240, 40, 44], [254, 262, 34, 72], [224, 262, 24, 34]], FOLD);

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
    part('M170 109Q192 105 216 116Q200 128 185 122Q176 118 170 109Z', HOE) +
    ink('M200 110Q205 116 200 123Q195 116 200 110Z') +
    ink(knife([150, 87], [184, 96], [226, 121], 10) + knife([206, 99], [222, 103], [236, 112], 3), INK);

  // its paw hangs ready to snatch, back of the hand to us, so the thumb is on the inner side
  s +=
    '<g transform="translate(248 290) rotate(-6)">' +
    // a cut of bare paper round the dark fur, so hand and claws hold on the red at thumbnail size
    line(PAW, 8, IVORY) +
    paw +
    line('M-10 8Q-12 18-15 24M1 10V27M11 8Q14 18 16 24', CUT, FURLINE) +
    '</g>' +
    // cuff over the wrist
    part('M229 286Q248 292 267 280L271 298Q252 312 233 307Z', '#6480cc', OUT);

  return card(ROLES.werewolf.color, back, s);
};
