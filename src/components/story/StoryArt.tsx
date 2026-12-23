// The pictures of the story scroll, drawn like Dong Ho prints: shell paper, flat colour blocks, knife-cut
// black lines. One composition per kind of event. Pure SVG with presentation attributes only, so the same
// markup can be serialised into the saved picture. ANTI-LEAK: only ever rendered at game_over.
import React from 'react';
import { PlayerPortrait } from '../PlayerPortrait';
import { emblemMarkup } from '../art/emblems.ts';
import {
  arm, band, carve, circle, cloud, comb, fill, hatch, HOE, INK, IVORY, lens, line, OUT, part, PAPER, rays, shape, SKIN, SON, type Pt,
} from '../art/kit.ts';
import { GOURD } from '../art/scenes/witch.ts';
import { lacquer, mixHex, puppetCosmetics, type PuppetCosmetics } from '../village3d/puppet/puppetSpec';
import { cleanName, type StoryScene } from '../../game/matchStory';
import type { RoleId } from '../../types/game';

export interface StoryPerson extends PuppetCosmetics {
  name: string;
  /** Final role, in the viewer's language (cast page). */
  roleName: string;
}

export const ART_W = 400;
export const ART_H = 300;
export const TITLE_FONT = "'Protest Strike', 'Be Vietnam Pro', sans-serif";
export const BODY_FONT = "'Be Vietnam Pro', sans-serif";

const LEAF = '#3f7a4e';
const LEAF_LO = '#23503a';
const NIGHT = '#27434f';
const NIGHT_CUT = '#4f7480';
const PINK = '#d9786a';
const WOOD = '#8a5a2a';
const FUR = '#3a2b33';

const Raw = ({ m }: { m: string }) => <g dangerouslySetInnerHTML={{ __html: m }} />;
const at = (x: number, y: number, s = 1, rot = 0) => `translate(${x} ${y}) rotate(${rot}) scale(${s})`;

// ---------------------------------------------------------------- backdrops

const tufts = (y: number, col: string) =>
  Array.from({ length: 9 }, (_, i) => {
    const x = 26 + i * 44 + ((i * 13) % 17);
    return fill(lens(x, y, 16, -122, 3) + lens(x + 4, y, 20, -92, 3.4) + lens(x + 9, y, 15, -58, 3), col);
  }).join('');

const moonDisc = (x: number, y: number, r: number, red = false) =>
  rays(x, y, r + 5, 28, red ? '#e2552c' : HOE, 9, 17, 3) +
  circle(x, y, r, red ? '#c4331d' : IVORY, 3) +
  circle(x - r * 0.3, y - r * 0.15, r * 0.17, red ? '#96201a' : '#e4cf98') +
  circle(x + r * 0.3, y + r * 0.3, r * 0.22, red ? '#96201a' : '#e4cf98') +
  circle(x + r * 0.2, y - r * 0.45, r * 0.09, red ? '#96201a' : '#e4cf98');

const sunDisc = (x: number, y: number, r: number) =>
  rays(x, y, r + 4, 24, SON, 12, 24, 4) + circle(x, y, r, HOE, 3) + circle(x, y, r * 0.55, SON, 2);

/** Curved tile roof of the village dinh, `w` wide, ridge at (x, y). */
const roof = (x: number, y: number, w: number, col = SON) => {
  const h = w * 0.2;
  return (
    part(`M${x + w * 0.1} ${y + h}H${x + w * 0.9}V${y + h * 2.7}H${x + w * 0.1}Z`, WOOD, 2.4) +
    part(`M${x + w * 0.18} ${y + h}h${w * 0.07}V${y + h * 2.7}h${-w * 0.07}ZM${x + w * 0.46} ${y + h * 1.4}h${w * 0.08}V${y + h * 2.7}h${-w * 0.08}ZM${x + w * 0.75} ${y + h}h${w * 0.07}V${y + h * 2.7}h${-w * 0.07}Z`, INK, 0) +
    shape(`M${x - w * 0.06} ${y + h * 0.55}Q${x + w * 0.12} ${y + h * 0.9} ${x + w * 0.22} ${y}H${x + w * 0.78}Q${x + w * 0.88} ${y + h * 0.9} ${x + w * 1.06} ${y + h * 0.55}Q${x + w * 0.96} ${y + h * 1.25} ${x + w * 0.9} ${y + h * 1.2}H${x + w * 0.1}Q${x + w * 0.04} ${y + h * 1.25} ${x - w * 0.06} ${y + h * 0.55}Z`, col) +
    hatch(comb([x + w * 0.24, y + h * 0.25], [x + w * 0.76, y + h * 0.25], 9, h * 0.75, 98, 82), IVORY)
  );
};

const bamboo = (x: number, y: number, h: number) =>
  [0, 16]
    .map((dx, k) => {
      const hh = h - k * 26;
      return (
        band(`M${x + dx} ${y}Q${x + dx - 6} ${y - hh / 2} ${x + dx + 2} ${y - hh}`, LEAF, 6) +
        line([0.25, 0.5, 0.75].map((t) => `M${x + dx - 9} ${y - hh * t}h12`).join(''), 2) +
        fill(lens(x + dx, y - hh, 34, k ? -25 : -160, 7) + lens(x + dx, y - hh + 10, 30, k ? 30 : 150, 6) + lens(x + dx, y - hh, 28, -92, 6), LEAF)
      );
    })
    .join('');

const lotus = (x: number, y: number, s = 1) =>
  part(`M${x - 22 * s} ${y}q${22 * s} ${14 * s} ${44 * s} 0q${-22 * s} ${-9 * s} ${-44 * s} 0Z`, LEAF, 2.4) +
  [-58, -90, -122].map((a) => part(lens(x, y - 2, 24 * s, a, 9 * s), PINK, 2)).join('');

type Sky = 'night' | 'day' | 'gold';

/** The night is a band of indigo cloud across the top of the sheet; the paper stays paper, as in a real print. */
const NIGHT_BAND =
  'M0 0H400V100Q384 122 358 106Q342 132 312 112Q290 134 262 110Q242 130 214 112Q190 134 160 110Q140 130 112 108Q92 128 64 108Q46 130 22 110Q10 122 0 112Z';

function backdrop(sky: Sky, opts: { moon?: Pt | false; redMoon?: boolean; sun?: Pt | false; ground?: boolean; clouds?: boolean } = {}): string {
  let m = fill(`M0 0H${ART_W}V${ART_H}H0Z`, sky === 'night' ? '#e6d5ae' : sky === 'gold' ? '#eec35f' : PAPER);
  if (sky === 'night') {
    m += part(NIGHT_BAND, NIGHT, 3.4) + carve(NIGHT_CUT, 7, 22, 92);
    m += [[140, 30], [176, 72], [290, 34], [318, 80], [40, 74], [92, 62]].map(([x, y]) => fill(lens(x - 6, y, 12, 0, 2.6) + lens(x, y - 6, 12, 90, 2.6), IVORY)).join('');
    if (opts.moon !== false) m += moonDisc(...(opts.moon ?? ([232, 58] as Pt)), 28, opts.redMoon);
  } else {
    if (opts.sun !== false) m += sunDisc(...(opts.sun ?? ([232, 58] as Pt)), 24);
    if (opts.clouds !== false) m += cloud(116, 80, 0.55, IVORY) + cloud(322, 124, 0.42, IVORY, -1);
  }
  if (opts.ground !== false) {
    const g = sky === 'night' ? LEAF : sky === 'gold' ? '#b4552f' : '#c9963e';
    m += part('M0 252Q70 242 140 250T290 248T400 250V300H0Z', g, 3.4) + tufts(288, sky === 'gold' ? INK : LEAF_LO);
  }
  return m + grain;
}

/** The wood of the block showing in the flat colour: printed with the background, never across a face. */
const grain = fill(Array.from({ length: 12 }, (_, i) => lens(14 + ((i * 89) % 320), 120 + ((i * 47) % 160), 44 + (i % 5) * 9, (i % 3) - 1, 0.9)).join(''), '#5a3a1e', ' opacity=".12"');

/** Ink specks and shell flecks, then the hand-cut double frame. */
const specks = (n: number, seed: number) => {
  // Seeded, so every render is the same, and scattered, so no dotted streaks appear.
  let s = seed;
  const rnd = (max: number) => (s = (s * 16807) % 2147483647) % max;
  return Array.from({ length: n }, () => `M${8 + rnd(384)} ${8 + rnd(284)}h${1 + rnd(2)}v${1 + rnd(2)}h-1z`).join('');
};
const FINISH =
  fill(specks(120, 101), IVORY, ' opacity=".5"') +
  fill(specks(100, 7919), '#5a3a1e', ' opacity=".2"') +
  fill(
    'M0 0H400V300H0ZM9 8C130 11 280 7 392 9C390 100 394 200 391 291C260 294 120 289 8 292C11 200 7 90 9 8Z',
    PAPER,
    ' fill-rule="evenodd"',
  ) +
  line('M9 8C130 11 280 7 392 9C390 100 394 200 391 291C260 294 120 289 8 292C11 200 7 90 9 8Z', 3.4) +
  line('M3 3C130 5 280 2 397 3C396 100 398 200 396 297C260 298 120 296 3 297C5 200 2 90 3 3Z', 1.6);

// ---------------------------------------------------------------- figures

type Pose = 'down' | 'up' | 'cheer' | 'out' | 'outL' | 'fall' | 'hold';

/** [elbow, wrist] per side for each pose; the left one is mirrored from these right-hand numbers. */
const R: Record<'down' | 'up' | 'out' | 'fall' | 'hold', [Pt, Pt]> = {
  down: [[34, 54], [30, 72]],
  up: [[46, 24], [48, -8]],
  out: [[44, 48], [66, 40]],
  fall: [[46, 22], [62, 0]],
  hold: [[36, 58], [12, 56]],
};
const POSES: Record<Pose, ['down' | 'up' | 'out' | 'fall' | 'hold', 'down' | 'up' | 'out' | 'fall' | 'hold']> = {
  down: ['down', 'down'], up: ['down', 'up'], cheer: ['up', 'up'], out: ['down', 'out'], outL: ['out', 'down'], fall: ['fall', 'fall'], hold: ['hold', 'hold'],
};

function limb(side: 1 | -1, kind: keyof typeof R, col: string): string {
  const [e, w] = R[kind].map(([x, y]): Pt => [x * side, y]);
  const a = arm([18 * side, 34], e, w, { col, carve: mixHex(col, IVORY, 0.45), w: [10, 9, 8] });
  const len = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1;
  const hand: Pt = [w[0] + ((w[0] - e[0]) * 10) / len, w[1] + ((w[1] - e[1]) * 10) / len];
  return a.sleeve + circle(hand[0], hand[1], 7.5, SKIN, 2.4) + a.cuff;
}

interface FigureProps {
  p: StoryPerson;
  seat: number;
  /** Feet position. */
  x: number;
  y: number;
  s?: number;
  tilt?: number;
  pose?: Pose;
  dead?: boolean;
  role?: RoleId;
  tag?: boolean;
  /** Where the name tag sits, when neighbours would collide. */
  tagY?: number;
  /** Painted on the head (wolf ears...). */
  head?: string;
}

/** A wooden puppet with the player's own face, hat and robe colour. Feet at (x, y); about 160 tall at s = 1. */
function Figure({ p, seat, x, y, s = 1, tilt = 0, pose = 'down', dead, role, tag = true, tagY, head }: FigureProps) {
  const cloak = mixHex(lacquer(puppetCosmetics(seat, p).cloakColor), '#7a5a30', 0.18);
  const robe = dead ? mixHex(cloak, '#93c4ad', 0.45) : cloak;
  const [l, r] = POSES[pose];
  return (
    <>
      <g transform={`${at(x, y, s, tilt)} translate(0 -99)`}>
        <Raw
          m={
            part('M-17 80H-5V95H-17ZM5 80H17V95H5Z', INK, 2) +
            part('M-21 92H-3Q-1 101-10 101H-23ZM3 92H21L23 101H10Q1 101 3 92Z', WOOD, 2.4) +
            shape('M-23 30Q-30 58-34 84Q0 93 34 84Q30 58 23 30Z', robe) +
            hatch(comb([-22, 66], [22, 66], 5, 18, 98, 82), mixHex(robe, IVORY, 0.45)) +
            band('M-27 56Q0 63 27 56', HOE, 5)
          }
        />
        <g transform="translate(-50 -62)">
          <PlayerPortrait seat={seat} avatar={p} size={100} alive={!dead} bare />
        </g>
        <Raw m={limb(-1, l, robe) + limb(1, r, robe)} />
        {head && <Raw m={head} />}
      </g>
      {tag && <NameTag x={x} y={tagY ?? Math.min(268, y + 4)} name={p.name} role={role} />}
    </>
  );
}

const clip = (name: string, n: number) => {
  const c = [...cleanName(name)];
  // Cut in the middle: "Player 4" and "Player 14" must stay apart.
  const tail = Math.floor((n - 1) / 3);
  return c.length > n ? `${c.slice(0, n - 1 - tail).join('')}…${c.slice(-tail).join('')}` : c.join('');
};

function NameTag({ x, y, name, role, max = 18, fit = 118 }: { x: number; y: number; name: string; role?: RoleId; max?: number; fit?: number }) {
  const text = clip(name, max);
  const icon = role ? 20 : 0;
  const natural = [...text].length * 7.4;
  const room = Math.min(natural, fit);
  const w = Math.max(40, room + 14) + icon;
  const left = Math.max(12, Math.min(388 - w, x - w / 2));
  return (
    <g>
      <rect x={left} y={y} width={w} height={20} fill={IVORY} stroke={INK} strokeWidth={2.4} />
      <rect x={left + 2.6} y={y + 2.6} width={w - 5.2} height={14.8} fill="none" stroke={SON} strokeWidth={0.9} />
      {role && <g transform={`translate(${left + 2} ${y + 1}) scale(.45)`} dangerouslySetInnerHTML={{ __html: emblemMarkup(role) }} />}
      <text
        x={left + icon + (w - icon) / 2}
        y={y + 14.4}
        textAnchor="middle"
        fontFamily={BODY_FONT}
        fontWeight={700}
        fontSize={12}
        fill={INK}
        stroke="none"
        textLength={natural > room ? room : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {text}
      </text>
    </g>
  );
}

/** Leaping wolf, facing +x, centred on (0, 0): about 210 x 120. Swirls on the haunches as on Dong Ho beasts. */
const swirl = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})">${line('M0 0c4-4 10 0 8 6c-2 7-13 7-16-1c-3-9 6-18 16-15c11 3 14 17 5 25', 3.4, HOE)}</g>`;

const WOLF =
  // far legs
  part('M-34 8C-46 26-62 40-82 40L-80 50C-56 52-34 40-14 16ZM34 8C52 14 70 14 90 4L96 14C78 30 48 28 26 18Z', '#1f171c', 3) +
  shape('M-60-12C-92-18-108-48-90-70C-88-52-80-42-66-38C-70-48-68-58-62-64C-58-46-48-34-38-26Z', FUR) +
  shape('M-62-10C-58-36-22-40 4-32C22-28 30-38 40-46L58-26C62-6 46 14 24 16C2 20-24 8-42 16C-58 16-66 4-62-10Z', FUR) +
  shape('M-46 2C-58 24-78 30-100 24L-102 38C-80 48-48 40-24 18ZM22 4C38 24 62 34 88 30L90 44C66 52 32 42 8 16Z', FUR) +
  part('M-102 26l-10 2 9 4-8 6 12 1ZM88 32l12 0-9 6 10 6-13 1Z', IVORY, 1.6) +
  // open jaws
  part('M62-30L112-18C104-2 80 0 62-10Z', FUR, OUT) +
  part('M66-28L108-34L104-20L68-18Z', '#8d1c14', 2) +
  part('M80-22q14 0 22 10q-16 4-26-4Z', PINK, 1.6) +
  shape('M32-42C36-56 48-62 60-62L62-86L74-64L88-82L86-58C98-54 108-46 120-44L118-34L86-28C68-22 46-26 32-42Z', FUR) +
  part('M112-34l-4 12-6-11ZM98-31l-4 11-5-10ZM96-13l4-12 5 10Z', IVORY, 1.6) +
  part('M66-66L65-78L71-66ZM78-66L85-74L83-60Z', SON, 1.6) +
  part('M112-46q12-2 10 8q-8 4-12-2Z', INK, 2) +
  part('M70-48Q80-56 92-46Q80-40 70-48Z', HOE, 2) +
  fill(lens(80, -52, 10, 90, 2.6), INK) +
  line('M66-58Q80-62 96-52', 4) +
  swirl(6, -8, 1) +
  swirl(-42, -12, 0.85) +
  hatch(comb([-36, -32], [20, -28], 7, 17, 112, 70), IVORY) +
  hatch(comb([34, -36], [52, -20], 4, 14, 150, 120), IVORY);

/** The same beast as one black shape. */
const WOLF_SHADOW = WOLF.replace(/fill="(?!none)[^"]*"/g, `fill="${INK}"`).replace(/stroke="(?!none)[^"]*"/g, `stroke="${INK}"`);

const Wolf = ({ x, y, s = 1, rot = 0, flip }: { x: number; y: number; s?: number; rot?: number; flip?: boolean }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${flip ? -s : s} ${s})`}>
    <Raw m={WOLF} />
  </g>
);

const shieldArt =
  circle(0, 0, 46, '#e2ad45', OUT) +
  `<circle r="39" fill="none" stroke="#7a4a14" stroke-width="8" stroke-dasharray="2.4 6"/>` +
  circle(0, 0, 33, '#c47d24', 2.4) +
  circle(0, 0, 23, '#e2ad45', 2.4) +
  circle(0, 0, 12, SON, 2.4) +
  circle(-4, -5, 3, '#f5b59a');

const gourdArt = (col: string, mark: string) => shape(GOURD, col) + line('M-11-59Q0-54 11-59', OUT, HOE) + fill(lens(-20, -36, 18, 96, 4), mark);

const smoke = (x: number, y: number, s: number, col: string) =>
  `<g transform="${at(x, y, s)}">${line('M0 0c-18-6-14-28 4-28c12 0 14 14 4 18c-6 2-10-4-6-8M6-28c-14-12 0-34 16-26c12 8 4 22-6 18M-4-2c-24 6-34-20-16-26', 4.5, col)}</g>`;

const thread = (d: string) => band(d, SON, 3);
const heart = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">${shape('M0 16C-22 0-24-18-12-20C-5-21 0-14 0-10C0-14 5-21 12-20C24-18 22 0 0 16Z', SON)}</g>`;

const MIASMA = '#8a6f9a';

const skull = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">` +
  shape('M-18-4C-18-26 18-26 18-4C18 4 12 6 11 10V18H-11V10C-12 6-18 4-18-4Z', IVORY) +
  circle(-7, -3, 5, INK) + circle(7, -3, 5, INK) +
  line('M-5 12v6M0 12v6M5 12v6', 2) +
  '</g>';

const drum = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">` +
  part('M-34 34L-44 56M34 34L44 56', 'none', 7) +
  shape('M-36-36Q-54 0-36 36Q0 46 36 36Q54 0 36-36Q0-46-36-36Z', SON) +
  part('M-36-36Q0-22 36-36Q0-48-36-36Z', '#e9d3a0', 2.4) +
  [-24, -8, 8, 24].map((dx) => circle(dx, -23, 3, HOE, 1.6) + circle(dx, 30, 3, HOE, 1.6)).join('') +
  circle(0, 6, 13, HOE, 2.4) +
  '</g>';

/** Where a figure's hand or head lands on the sheet, from portrait units. */
const spot = (x: number, y: number, s: number, px: number, py: number): Pt => [x + px * s, y + (py - 99) * s];

/** A string from the bar that snapped: the end still hanging, the gap, and the end still tied to the puppet. */
const snapped = (from: Pt, to: Pt) => {
  const mid = (t: number): Pt => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  const [a, b] = [mid(0.42), mid(0.62)];
  return (
    line(`M${from[0]} ${from[1]}Q${a[0] + 12} ${a[1] - 14} ${a[0]} ${a[1]}q-8 5-5 12M${a[0]} ${a[1]}q8 5 5 12`, 2.2) +
    line(`M${to[0]} ${to[1]}Q${b[0] - 14} ${b[1] + 8} ${b[0]} ${b[1]}q-9-3-9-12M${b[0]} ${b[1]}q7-7 4-13`, 2.2)
  );
};

const bar = (x: number, y: number) => band(`M${x - 62} ${y}h124`, WOOD, 7) + band(`M${x} ${y - 12}v24`, WOOD, 6);

const burst = (x: number, y: number, r: number, col: string = HOE) => rays(x, y, r, 10, col, r, r * 1.8, 4) + circle(x, y, r * 0.8, IVORY, 2.4);

const EARS = part('M-28-34L-36-64L-12-44ZM28-34L36-64L12-44Z', FUR, 3);
const BEARD = shape('M-24 12Q-30 44 -8 58Q0 66 8 58Q30 44 24 12Q12 26 0 18Q-12 26-24 12Z', '#f4efe2') + line('M-10 34q-2 10 2 18M8 34q2 10-2 18M0 30v22', 1.6) + shape('M-30-24Q-36-52 0-54Q36-52 30-24Q14-40 0-38Q-14-40-30-24Z', '#f4efe2');

// ---------------------------------------------------------------- compositions

function Composition({ art, people, seats }: { art: StoryScene; people: StoryPerson[]; seats?: number[] }) {
  const { scene, to, by, roles } = art;
  const F = ({ seat, ...rest }: Omit<FigureProps, 'p' | 'seat' | 'role'> & { seat?: number }) =>
    seat === undefined || seat < 0 || !people[seat] ? null : <Figure p={people[seat]} seat={seat} role={roles[seat]} {...rest} />;

  switch (scene) {
    case 'kill':
      return (
        <>
          <Raw m={backdrop('night', { moon: [196, 54], redMoon: true })} />
          <F seat={to} x={306} y={264} s={1.02} tilt={20} pose="fall" dead />
          <Wolf x={150} y={170} s={1.14} rot={10} />
          <Raw m={line('M18 120l34 10M14 152l28 3M20 186l32-5', 4)} />
        </>
      );
    case 'guard':
    {
      const hand = spot(266, 264, 1.18, -66, 40);
      return (
        <>
          <Raw m={backdrop('night', { moon: [190, 52] })} />
          <F seat={to} x={348} y={246} s={0.8} />
          <F seat={by} x={266} y={264} s={1.18} pose="outL" />
          <Wolf x={90} y={168} s={0.74} rot={8} />
          {/* The jaws close on the rim; his fist is on the grip. */}
          <Raw m={`<g transform="${at(hand[0] + 4, hand[1] - 6, 0.86)}">${shieldArt}</g>` + circle(hand[0] + 34, hand[1] + 4, 10, SKIN, 3) + burst(hand[0] - 40, hand[1] - 34, 8)} />
        </>
      );
    }
    case 'heal':
      return (
        <>
          <Raw m={backdrop('night', { moon: [190, 52] }) + part('M226 254h148l12 20H214Z', '#c8975a', 3) + lotus(48, 266)} />
          {/* Life comes back: a sunrise of rays behind the patient. */}
          <Raw m={rays(294, 162, 50, 22, HOE, 20, 40, 6) + circle(294, 162, 50, '#f6dfa0', 2.4)} />
          <F seat={to} x={294} y={264} s={1.04} pose="up" />
          {/* The bite being closed: tooth marks under a bandage. */}
          <Raw m={[-14, -5, 4, 13].map((d) => fill(lens(294 + d, 196, 13, 100, 3.2), SON)).join('') + band('M272 214L318 202', IVORY, 8)} />
          <F seat={by} x={98} y={264} s={1.14} pose="up" />
          <Raw
            m={
              `<g transform="${at(178, 126, 0.66, 112)}">${gourdArt('#d8301f', '#ffb59a')}</g>` +
              fill([[222, 142, 24], [238, 150, 34], [252, 160, 46], [264, 172, 58]].map(([x, y, a]) => lens(x, y, 13, a, 6)).join(''), '#4f9a72') +
              line('M342 122v22M331 133h22M250 96v16M242 104h16', 5, LEAF)
            }
          />
        </>
      );
    case 'turn':
    {
      const [px, py, ps] = [250, 264, 1.2];
      const hands = [spot(px, py, ps, -56, -14), spot(px, py, ps, 56, -14)];
      const claw = (x: number, y: number, k: 1 | -1) => [-7, 0, 7].map((d) => part(`M${x + d - 3} ${y - 6}q${k * 2}-13 ${k * 10}-16q${-k * 2} 9 ${-k * 4} 17Z`, IVORY, 1.6)).join('');
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 62], redMoon: true })} />
          {/* The shadow behind is already a wolf, howling. */}
          <Raw m={`<g transform="${at(122, 180, 1.02, -36)}">${WOLF_SHADOW}</g>`} />
          <Raw m={shape(`M${px + 26} 232C${px + 76} 236 ${px + 96} 196 ${px + 82} 164C${px + 118} 186 ${px + 120} 250 ${px + 74} 260C${px + 52} 266 ${px + 34} 258 ${px + 26} 250Z`, FUR)} />
          <F seat={to} x={px} y={py} s={ps} pose="cheer" head={EARS + fill(lens(-20, -12, 14, 0, 3.4) + lens(6, -12, 14, 0, 3.4), HOE)} />
          <Raw m={claw(hands[0][0], hands[0][1], -1) + claw(hands[1][0], hands[1][1], 1)} />
        </>
      );
    }
    case 'elder':
    {
      const hand = spot(280, 262, 1.18, -66, 40);
      const bite: Pt = [hand[0] - 7, hand[1] + 6];
      return (
        <>
          <Raw m={backdrop('night', { moon: [186, 52] }) + bamboo(358, 252, 124)} />
          <F seat={to} x={280} y={262} s={1.18} pose="outL" head={BEARD} />
          {/* The jaws meet his staff instead of him. */}
          <Wolf x={bite[0] - 78} y={bite[1] + 16} s={0.82} rot={2} />
          <Raw m={band(`M${hand[0] - 14} ${hand[1] - 62}L${hand[0] - 2} 266`, WOOD, 9) + circle(hand[0] - 15, hand[1] - 68, 10, HOE, 3) + circle(hand[0] - 8, hand[1] - 18, 9, SKIN, 2.4) + burst(bite[0] + 2, bite[1] + 6, 8) + [-12, -3, 6, 15].map((d) => fill(lens(280 + d, 206, 14, 98, 3.4), SON)).join('')} />
          {/* Two lives: one cracked, one whole. */}
          <Raw m={heart(302, 84, 0.95) + `<g transform="${at(346, 90, 0.95)}">${fill('M0 16C-22 0-24-18-12-20C-5-21 0-14 0-10C0-14 5-21 12-20C24-18 22 0 0 16Z', '#b9b0a0', ' stroke-width="3"')}</g>` + line('M348 72l-7 14 10 7-6 14', 3.4)} />
        </>
      );
    }
    case 'poison':
    {
      const hand = spot(92, 262, 1.15, 72, 40);
      return (
        <>
          <Raw m={backdrop('night', { moon: [186, 52] })} />
          {/* The poison cloud around the one who drank it. */}
          <Raw m={cloud(300, 168, 0.95, MIASMA) + cloud(322, 214, 0.7, MIASMA, -1) + smoke(354, 140, 1.1, '#5d4a6e') + skull(246, 96, 1.15)} />
          <F seat={by} x={92} y={262} s={1.15} pose="out" />
          <F seat={to} x={300} y={262} s={1.06} tilt={14} pose="fall" dead />
          <Raw
            m={
              `<g transform="${at(hand[0] + 8, hand[1] - 16, 0.74, 70)}">${gourdArt('#1d1820', '#8d7f98') + line('M-18 66Q8 78 20 62Q26 48 2 48Q-24 48-20 36Q-16 28-4 30', 7, IVORY) + circle(4, 30, 3, IVORY)}</g>` +
              [[222, 174, 5], [236, 180, 6.5], [250, 192, 5], [259, 208, 7]].map(([x, y, r]) => circle(x, y, r, MIASMA, 2.4)).join('') +
              circle(hand[0], hand[1] + 2, 9, SKIN, 2.4)
            }
          />
        </>
      );
    }
    case 'shot':
    {
      const hand = spot(92, 262, 1.08, 66, 40);
      return (
        <>
          <Raw m={backdrop('night', { moon: [196, 52], redMoon: true })} />
          <F seat={by} x={92} y={262} s={1.08} tilt={-14} pose="out" dead />
          <F seat={to} x={308} y={262} s={1.05} tilt={18} pose="fall" dead />
          <Raw
            m={
              `<g transform="${at(hand[0] - 4, hand[1], 1.2, -2)}">` +
              shape('M-46 6L-54 32Q-32 30-14 12L8 10V-2L-16-4Q-34-2-46 6Z', '#6a3f18') +
              part('M2-3H74V7H2Z', '#4a4450', 3) +
              part('M70-6H80V10H70Z', HOE, 2.4) +
              '</g>' +
              circle(hand[0] - 2, hand[1] + 6, 9, SKIN, 2.4) +
              // one flash at the muzzle, smoke trails, one hit on the chest
              burst(hand[0] + 106, hand[1] - 2, 11, SON) +
              line(`M${hand[0] + 130} ${hand[1] - 10}h34M${hand[0] + 134} ${hand[1] + 2}h44M${hand[0] + 128} ${hand[1] + 14}h30`, 3.4) +
              burst(300, 198, 9)
            }
          />
        </>
      );
    }
    case 'grief':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 60] }) + lotus(52, 262) + lotus(352, 266, 0.8)} />
          <F seat={by} x={112} y={262} s={1.05} tilt={-18} pose="fall" dead />
          <F seat={to} x={292} y={262} s={1.05} tilt={-14} pose="outL" dead />
          <Raw m={thread('M150 190C180 230 200 160 214 196M222 190C232 214 244 196 252 176') + heart(200, 130, 1.4) + line('M202 112l-8 16 12 8-8 18', 4, IVORY)} />
        </>
      );
    case 'cupid':
      return (
        <>
          <Raw m={backdrop('gold', { sun: false }) + circle(200, 92, 58, '#f9e6a8', 3) + lotus(200, 262, 1.1) + cloud(70, 70, 0.6, IVORY) + cloud(330, 60, 0.5, IVORY, -1)} />
          <F seat={to} x={104} y={262} s={1.12} pose="out" />
          <F seat={by} x={296} y={262} s={1.12} pose="outL" />
          <Raw m={thread('M178 188C192 224 210 224 224 188') + heart(200, 96, 1.7) + band('M128 122L262 70', WOOD, 4) + part('M280 63L254 64L263 84Z', INK, 2) + part('M128 122l-22-4 14 12ZM128 122l-14 18 20-6ZM142 117l-20-8 12 13Z', SON, 1.6)} />
        </>
      );
    case 'seer':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: [186, 52] }) +
              rays(286, 118, 76, 30, '#8c7fd0', 16, 34, 4) +
              circle(286, 118, 70, '#e8e0f2', 3)
            }
          />
          {to !== undefined && people[to] && (
            <>
              <g transform="translate(286 122) scale(1.25)">
                <g transform="translate(-50 -56)">
                  <PlayerPortrait seat={to} avatar={people[to]} size={100} bare />
                </g>
                {(roles[to] === 'werewolf' || roles[to] === 'wolf_pup') && <Raw m={part('M-28-28L-36-58L-12-38ZM28-28L36-58L12-38Z', FUR, 3) + fill(lens(-20, -6, 14, 0, 3.4) + lens(6, -6, 14, 0, 3.4), SON)} />}
              </g>
              <NameTag x={286} y={196} name={people[to].name} role={roles[to]} />
            </>
          )}
          <F seat={by} x={106} y={262} s={1.15} pose="hold" />
          <Raw
            m={
              `<g transform="translate(106 214)">` +
              `<ellipse rx="42" ry="16" fill="#c98a24" stroke-width="${OUT}"/>` +
              part('M-28 0Q0-18 28 0Q0 18-28 0Z', IVORY, 2.4) +
              circle(0, 0, 7, HOE, 2) +
              circle(0, 0, 3.5, INK) +
              '</g>' +
              line('M150 196Q184 150 214 134M150 212Q200 188 222 160', 2.4, '#b9b0e8')
            }
          />
        </>
      );
    case 'heir':
    {
      const role = to === undefined ? undefined : roles[to];
      return (
        <>
          <Raw m={backdrop('day', { sun: false }) + rays(200, 184, 46, 22, HOE, 16, 34, 5)} />
          <g opacity={0.92}>
            <F seat={to} x={80} y={256} s={1} pose="out" dead />
          </g>
          <F seat={by} x={320} y={262} s={1.12} pose="outL" />
          {/* The mark of the role passes from the fallen one into living hands. */}
          {role && (
            <>
              <Raw m={circle(200, 190, 40, IVORY, 4) + circle(146, 197, 9, SKIN, 2.4) + circle(250, 197, 9, SKIN, 2.4)} />
              <g transform="translate(172 162) scale(1.4)" dangerouslySetInnerHTML={{ __html: emblemMarkup(role) }} />
              <Raw m={line('M150 128q50-42 100 0', 6, SON) + fill('M262 138l-24-4 14-18Z', SON)} />
            </>
          )}
        </>
      );
    }
    case 'lynch':
    {
      const [px, py, ps] = [204, 226, 0.86];
      const hands: Pt[] = [spot(px, py, ps, -10, 62), spot(px, py, ps, 62, 56)];
      const voters = art.voters ?? [];
      const half = Math.ceil(Math.min(6, voters.length) / 2);
      /** A broken string: what hangs from the bar, a clear gap, what stays tied to the hand. */
      const top = (x: number, len: number, k: 1 | -1) => line(`M${x} 46q${k * 10} ${len / 2} 0 ${len}q${-k * 10} 3-8 13M${x} ${46 + len}q${k * 8} 5 5 14`, 2.6);
      const end = ([x, y]: Pt, k: 1 | -1) => line(`M${x} ${y}q${k * 22} -4 ${k * 16} -26q-9 -2 -11 7M${x + k * 16} ${y - 26}q9 -6 6 -15`, 2.6);
      return (
        <>
          <Raw m={backdrop('day', { sun: false }) + part('M118 208H288L302 236H104Z', '#c8975a', 3) + bar(204, 46)} />
          <F seat={to} x={px} y={py} s={ps} tilt={32} pose="down" dead tag={false} />
          <Raw m={top(148, 34, 1) + top(204, 16, -1) + top(260, 40, -1) + end(hands[0], -1) + end(hands[1], 1)} />
          {voters.slice(0, 6).map((seat, i) => {
            const left = i < half;
            return <Figure key={seat} p={people[seat]} seat={seat} x={left ? 34 + i * 34 : 366 - (i - half) * 34} y={286 - (i % 2) * 14} s={0.6} pose={left ? 'out' : 'outL'} tag={false} />;
          })}
          {voters.length > 6 && (
            <text x={204} y={276} textAnchor="middle" fontFamily={TITLE_FONT} fontSize={20} fill={INK} stroke="none">{`+${voters.length - 6}`}</text>
          )}
          {to !== undefined && people[to] && <NameTag x={204} y={238} name={people[to].name} role={roles[to]} />}
        </>
      );
    }
    case 'spared':
      return (
        <>
          <Raw
            m={
              backdrop('day', { sun: [334, 62] }) +
              // a level balance: neither side outweighs the other
              band('M200 92V250', WOOD, 9) +
              part('M168 246h64l10 14h-84Z', WOOD, 3) +
              band('M108 108H292', WOOD, 7) +
              circle(200, 92, 10, HOE, 3) +
              [108, 292].map((x) => line(`M${x} 110L${x - 26} 158M${x} 110L${x + 26} 158`, 2) + [-16, 0, 16].map((d) => circle(x + d, 151, 8, SON, 2.4)).join('') + shape(`M${x - 34} 158h68q-6 22-34 22t-34-22Z`, HOE)).join('')
            }
          />
          <F seat={to} x={58} y={262} s={0.92} pose="out" />
          <F seat={by} x={342} y={262} s={0.92} pose="outL" />
        </>
      );
    case 'quiet':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: [130, 84] }) +
              roof(30, 170, 120) +
              roof(196, 150, 160, '#7a3f2a') +
              bamboo(360, 256, 130) +
              // the village cat asleep on the big roof
              part('M250 150q-2-26 26-26t30 26ZM256 132l-4-18 14 10ZM276 126l12-12 2 18Z', HOE, 3) +
              line('M260 138q5 4 10 0M280 138q5 4 10 0M306 148q22-2 14-22', 2.4) +
              line('M206 104h12l-12 14h12M230 78h16l-16 18h16', 3, IVORY)
            }
          />
        </>
      );
    case 'opening':
      return (
        <>
          <Raw m={backdrop('night', { moon: [284, 84], redMoon: true }) + circle(284, 84, 58, '#c4331d', 3) + circle(280, 80, 42, '#e2552c') + roof(36, 164, 188) + bamboo(350, 260, 150) + drum(304, 228, 0.55)} />
          <Wolf x={126} y={124} s={0.62} rot={-10} />
        </>
      );
    case 'cast':
    case 'memorial': {
      const list = seats ?? [];
      const night = scene === 'memorial';
      const cols = Math.max(2, Math.min(5, Math.ceil(Math.sqrt(list.length * 1.6))));
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const cw = 372 / cols;
      const ch = Math.min(120, 232 / rows);
      // Room under each face for the name, and on the roll call for the role as well.
      const crowd = list.length > 12;
      const tagH = crowd ? 6 : night ? 20 : 34;
      const s = Math.max(0.3, Math.min(1, (ch - tagH - 4) / 88, cw / 90));
      return (
        <>
          <Raw m={backdrop(night ? 'night' : 'gold', { ground: false, moon: false, sun: false, clouds: false }) + (list.length ? '' : moonDisc(200, 120, 46) + roof(110, 170, 180))} />
          {list.map((seat, i) => {
            const row = Math.floor(i / cols);
            const inRow = Math.min(cols, list.length - row * cols);
            const x = 200 - (cw * (inRow - 1)) / 2 + (i % cols) * cw;
            const y = 54 + row * ch + (232 - rows * ch) / 2;
            const p = people[seat];
            return (
              <g key={seat}>
                <g transform={`translate(${x} ${y + 50 * s}) scale(${s})`}>
                  {night && (
                    <Raw
                      m={
                        part('M-44 46V-18Q-44-58 0-58T44-18V46Z', '#b9b4a6', 3) +
                        [-52, 52].map((dx) => line(`M${dx} 46V14`, 2.4) + circle(dx, 12, 3, SON) + line(`M${dx} 6q-7-8 0-15t0-15`, 2, IVORY)).join('')
                      }
                    />
                  )}
                  <g transform="translate(-50 -62)">
                    <PlayerPortrait seat={seat} avatar={p} size={100} alive={!night} />
                  </g>
                  <g transform="translate(20 10) scale(.8)" dangerouslySetInnerHTML={{ __html: emblemMarkup(roles[seat]) }} />
                </g>
                {crowd ? (
                  // The seat number: the caption lists who sat there.
                  <g transform={`translate(${x - 22} ${y + 44 * s + 8})`}>
                    <circle r={10} fill={IVORY} stroke={INK} strokeWidth={2} />
                    <text y={4.4} textAnchor="middle" fontFamily={BODY_FONT} fontWeight={700} fontSize={12} fill={INK} stroke="none">{seat + 1}</text>
                  </g>
                ) : (
                  <NameTag x={x} y={y + ch - tagH - 2} name={p.name} max={Math.max(6, Math.floor((cw - 12) / 5.6))} fit={cw - 14} />
                )}
                {!night && !crowd && (
                  <text
                    x={x}
                    y={y + ch - 4}
                    textAnchor="middle"
                    fontFamily={BODY_FONT}
                    fontWeight={700}
                    fontSize={11}
                    fill={INK}
                    stroke="none"
                    textLength={p.roleName.length * 6.4 > cw - 4 ? cw - 4 : undefined}
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {p.roleName}
                  </text>
                )}
              </g>
            );
          })}
        </>
      );
    }
    case 'end_villagers':
    {
      const list = (seats ?? []).slice(0, 4);
      return (
        <>
          <Raw m={backdrop('gold', { sun: [200, 72] }) + [44, 356].map((x) => band(`M${x} 250V96`, WOOD, 5) + part(`M${x} 98h${x < 200 ? 46 : -46}l${x < 200 ? -14 : 14} 18 ${x < 200 ? 14 : -14} 18h${x < 200 ? -46 : 46}Z`, SON, 3)).join('') + drum(200, 116, 0.46) + fill([[104, 70, 30], [128, 122, 150], [278, 66, 130], [300, 128, 30], [150, 52, 80], [252, 134, 60]].map(([x, y, a]) => lens(x, y, 14, a, 5)).join(''), SON)} />
          {list.map((seat, i) => (
            <F key={seat} seat={seat} tagY={i % 2 ? 246 : 270} x={200 + (i - (list.length - 1) / 2) * 92} y={262 - (i % 2) * 8} s={0.9} pose={i % 2 ? 'up' : 'cheer'} tilt={i % 2 ? 5 : -5} />
          ))}
        </>
      );
    }
    case 'end_werewolves':
    {
      const list = (seats ?? []).slice(0, 4);
      return (
        <>
          <Raw m={backdrop('night', { moon: false }) + moonDisc(104, 82, 44, true) + roof(226, 150, 130)} />
          <Wolf x={288} y={100} s={0.56} rot={-32} />
          {list.map((seat, i) => (
            <F key={seat} seat={seat} tagY={i % 2 ? 246 : 270} x={200 + (i - (list.length - 1) / 2) * 92} y={262} s={0.82} head={EARS} />
          ))}
        </>
      );
    }
    case 'end_lovers': {
      const [a, b] = seats ?? [];
      return (
        <>
          <Raw m={backdrop('gold', { sun: [200, 64], ground: false })} />
          <F seat={a} x={146} y={232} s={0.95} tilt={5} tag={false} />
          <F seat={b} x={254} y={232} s={0.95} tilt={-5} tag={false} />
          <Raw
            m={
              thread('M168 190C186 224 214 224 232 190') +
              heart(200, 120, 1.3) +
              shape('M58 208Q200 236 342 208Q316 258 200 260Q84 258 58 208Z', WOOD) +
              part('M0 244q50-14 100 0t100 0t100 0t100 0V300H0Z', '#4c7fa0', 3) +
              line('M40 270q20-8 40 0M180 278q20-8 40 0M300 268q20-8 40 0', 2.4, IVORY) +
              lotus(48, 252) +
              lotus(352, 256, 0.9)
            }
          />
          {[a, b].map((seat, i) => (seat === undefined || !people[seat] ? null : <NameTag key={seat} x={i ? 276 : 124} y={266} name={people[seat].name} role={roles[seat]} />))}
        </>
      );
    }
    case 'end_tanner':
    {
      const [px, py, ps] = [200, 226, 1.04];
      const hands = [spot(px, py, ps, -56, -14), spot(px, py, ps, 56, -14)];
      const hero = seats?.[0];
      const crowd = (art.voters ?? []).slice(0, 6);
      return (
        <>
          <Raw m={backdrop('gold', { sun: false }) + bar(200, 30) + part('M128 222H272L286 248H114Z', '#c8975a', 3)} />
          {/* The village that did his bidding, standing round the platform. */}
          {crowd.map((seat, i) => (
            <Figure key={seat} p={people[seat]} seat={seat} x={i < 3 ? 34 + i * 34 : 366 - (i - 3) * 34} y={288 - (i % 3) * 8} s={0.56} pose={i < 3 ? 'out' : 'outL'} tag={false} />
          ))}
          <F seat={hero} x={px} y={py} s={ps} pose="cheer" tag={false} />
          <Raw
            m={
              snapped([138, 34], hands[0]) +
              snapped([262, 34], hands[1]) +
              // a gold crown: he got exactly what he wanted
              shape(`M178 ${py - 176}l-4-28 14 12 12-20 12 20 14-12-4 28Z`, HOE) +
              fill([[60, 70, 20], [92, 130, 140], [320, 66, 60], [344, 140, 200], [116, 96, 10], [284, 110, 120]].map(([x, y, a]) => lens(x, y, 20, a, 7)).join(''), SON)
            }
          />
          {hero !== undefined && people[hero] && <NameTag x={200} y={254} name={people[hero].name} role={roles[hero]} />}
        </>
      );
    }
    case 'end_draw':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: [200, 66] }) +
              roof(108, 128, 184, '#4a3a44') +
              // a stone for everyone, the fire out, leaves falling
              [72, 130, 270, 328].map((x, i) => part(`M${x - 22} 264V${224 + (i % 2) * 8}q0-22 22-22t22 22V264Z`, '#b9b4a6', 3) + line(`M${x - 9} ${230 + (i % 2) * 8}h18M${x} ${222 + (i % 2) * 8}v20`, 3)).join('') +
              band('M176 262l48-10M224 262l-48-10', WOOD, 7) +
              smoke(200, 244, 0.7, '#8c8578') +
              fill([[60, 110, 30], [96, 196, 140], [318, 160, 60], [350, 216, 200], [70, 246, 10]].map(([x, y, a]) => lens(x, y, 24, a, 9)).join(''), '#c47d24')
            }
          />
        </>
      );
    default:
      return null;
  }
}

/** The second event of the night, as a small round print in the corner. */
function Inset({ art, people }: { art: StoryScene; people: StoryPerson[] }) {
  const { scene, to, roles } = art;
  if (to === undefined || to < 0 || !people[to]) return null;
  const dead = ['kill', 'poison', 'shot', 'grief', 'lynch'].includes(scene);
  const badge: Partial<Record<StoryScene['scene'], string>> = {
    kill: fill([-8, 1, 10].map((x) => lens(x + 4, -13, 29, 108, 3.6)).join(''), IVORY),
    turn: part('M-18 8L-24-22L-4-4ZM18 8L24-22L4-4Z', FUR, 3),
    guard: `<g transform="scale(.42)">${shieldArt}</g>`,
    heal: `<g transform="translate(0 -3) scale(.3)">${gourdArt('#d8301f', '#ffb59a')}</g>`,
    poison: `<g transform="translate(0 -3) scale(.3)">${gourdArt('#1d1820', '#8d7f98')}</g>`,
    elder: band('M-14 16L14-16', WOOD, 5),
    shot: rays(0, 0, 6, 10, HOE, 8, 14, 3.4) + circle(0, 0, 6, IVORY, 2),
    grief: heart(0, 0, 0.85) + line('M2-10l-6 9 8 5-5 10', 3, IVORY),
    cupid: heart(0, 0, 0.85),
    seer: part('M-20 0Q0-20 20 0Q0 20-20 0Z', IVORY, 3) + circle(0, 0, 7, HOE, 2) + circle(0, 0, 3.4, INK),
    heir: circle(0, 0, 15, '#cfe2da', 3) + line('M-7-5l10-4M-5 4l14-6', 3, IVORY),
    lynch: band('M-10-10h20', WOOD, 4) + line('M-6-8q-2 6 1 9M6-8q2 6-1 9M-4 6q-4 4-3 9M4 6q4 4 3 9', 2.4, IVORY),
  };
  return (
    <>
    <g transform="translate(354 58) scale(.82)">
      <circle r={42} fill={dead ? '#cfe2da' : '#f0d089'} stroke={INK} strokeWidth={4} />
      <circle r={36} fill="none" stroke={INK} strokeWidth={1.6} />
      <g transform="translate(-6 -2) scale(.72) translate(-50 -56)">
        <PlayerPortrait seat={to} avatar={people[to]} size={100} alive={!dead} bare />
      </g>
      <g transform="translate(24 24)">
        <circle r={17} fill={scene === 'guard' || scene === 'heal' ? '#2e4a7d' : SON} stroke={INK} strokeWidth={2.6} />
        <Raw m={badge[scene] ?? ''} />
      </g>
    </g>
    <NameTag x={348} y={96} name={people[to].name} role={roles[to]} max={11} />
    </>
  );
}

/** One print of the scroll, 400 x 300, with its title carved into the top left corner. */
export function StoryArt({ art, inset, seats, people, title, label }: { art: StoryScene; inset?: StoryScene; seats?: number[]; people: StoryPerson[]; title: string; label: string }) {
  const w = Math.min(230, [...title].length * 10.4 + 24);
  return (
    <svg viewBox={`0 0 ${ART_W} ${ART_H}`} data-story-art={art.scene} role="img" aria-label={label} className="block w-full h-auto">
      <g stroke={INK} strokeWidth={0} strokeLinecap="round" strokeLinejoin="round">
        <Composition art={art} people={people} seats={seats} />
        {inset && <Inset art={inset} people={people} />}
        <Raw m={FINISH} />
        <rect x={15} y={14} width={w} height={32} fill={SON} stroke={INK} strokeWidth={3} />
        <rect x={19} y={18} width={w - 8} height={24} fill="none" stroke={IVORY} strokeWidth={1.2} />
        <text x={15 + w / 2} y={37} textAnchor="middle" fontFamily={TITLE_FONT} fontSize={19} fill={IVORY} stroke="none" textLength={w >= 230 ? w - 20 : undefined} lengthAdjust="spacingAndGlyphs">
          {title}
        </text>
      </g>
    </svg>
  );
}
