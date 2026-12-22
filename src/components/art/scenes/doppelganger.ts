// Doppelganger: two identical puppets back to back under one bronze mirror; one in full colour, one still bare line.
import { ROLES } from '../../../game/roles.ts';
import {
  CUT, DET, HOE, INK, IVORY, OUT, PAPER, SKIN, SKINLINE, SON,
  arm, card, carve, circle, comb, hatch, ink, knife, line, neck, part, rays, rimHold, shape,
} from '../kit.ts';

const at = (x: number, y: number, s: string) => `<g transform="translate(${x} ${y})">${s}</g>`;

export const doppelganger = () => {
  const violet = ROLES.seer.color;

  // water rings spreading from the mirror
  const back = carve('#f3e7cb', 31, 40) + [70, 104, 140, 178, 218, 260, 304]
    .map((r, i) => `<circle cx="150" cy="170" r="${r}" fill="none" stroke="${i % 2 ? IVORY : '#56657a'}" stroke-width="${i % 2 ? 3 : 6}"/>`)
    .join('');

  const X = 150;
  const Y = 296;
  const R = 50;

  // one twin, drawn facing left of the axis; mirror = +1 left, -1 right
  const twin = (side: 1 | -1, filled: boolean) => {
    const x = (v: number) => 150 - side * (150 - v);
    const skin = filled ? SKIN : PAPER;
    const robe = filled ? violet : PAPER;
    const hair = filled ? '#241a22' : PAPER;
    const hand = rimHold(X, Y, R, side === 1 ? 160 : 20, { col: skin });
    const up = arm([x(72), 270], [x(56), 340], hand.wrist, { col: robe, carve: filled ? '#a99fe0' : INK, w: [19, 16, 13] });
    const body =
      shape(`M${x(150)} 250Q${x(98)} 222 ${x(52)} 262Q${x(30)} 300 ${x(26)} 400H${x(150)}Z`, robe) +
      line(`M${x(98)} 248 ${x(146)} 282`, DET) +
      line(`M${x(98)} 248 ${x(120)} 256 ${x(146)} 250`, DET) +
      hatch([...comb([x(68), 276], [x(44), 356], 5, 34, 90 + side * 24, 90 + side * 10), ...comb([x(96), 318], [x(104), 360], 3, 32, 90 + side * 6, 90)], filled ? '#a99fe0' : INK) +
      neck(x(88), 214, skin, 34);
    const head = at(
      x(86),
      166,
      // head, topknot and a calm face looking outward
      circle(0, -58, 15, hair, OUT) +
        part('M-42-4C-42-36-24-50 0-50C24-50 42-36 42-4C42 26 22 46 0 46C-22 46-42 26-42-4Z', skin, OUT) +
        part('M-44 2C-48-38-28-56 0-56C28-56 48-38 44 2L34 4C34-20 18-32 0-34C-18-32-34-20-34 4Z', hair, OUT) +
        ink(knife([-28, -10], [-17, -19], [-5, -11], 2.4) + knife([28, -10], [17, -19], [5, -11], 2.4)) +
        ink(knife([-27, 1], [-17, -8], [-7, 1], 3) + knife([27, 1], [17, -8], [7, 1], 3)) +
        circle(-17, 0, 4, INK) +
        circle(17, 0, 4, INK) +
        ink(knife([1, 2], [7, 15], [-5, 15], 2.2), filled ? SKINLINE : INK) +
        ink(knife([-11, 27], [0, 34], [11, 27], 3), filled ? SON : INK) +
        (filled ? circle(-26, 17, 7, '#d9604a') + circle(26, 17, 7, '#d9604a') : ''),
    );
    return { arm: up.sleeve, body, head, hand: hand.art, cuff: up.cuff };
  };

  const a = twin(1, true);
  const b = twin(-1, false);

  const mirror =
    circle(X, Y, R, HOE, OUT) +
    circle(X, Y, R - 12, '#c98a24', DET) +
    rays(X, Y, R - 7, 24, '#6a3f0c', 6, 6, CUT) +
    // half bright, half blank: the copy
    part(`M${X} ${Y - 28}A28 28 0 0 0 ${X} ${Y + 28}Z`, violet) +
    part(`M${X} ${Y - 28}A28 28 0 0 1 ${X} ${Y + 28}Z`, IVORY);

  const figure = a.body + b.body + a.head + b.head + a.arm + b.arm + mirror + a.hand + b.hand + a.cuff + b.cuff;

  return card(ROLES.doppelganger.color, back, figure);
};
