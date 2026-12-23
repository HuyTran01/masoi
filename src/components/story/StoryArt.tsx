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
  /** Role as dealt, in the viewer's language (cast page). */
  roleName: string;
  /** False: a winner drawn as a spirit. */
  alive?: boolean;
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

/** A moon has no rays (that reads as a sun): a pale halo ring, craters and one wisp of cloud across it. */
const moonDisc = (x: number, y: number, r: number, red = false) =>
  `<circle cx="${x}" cy="${y}" r="${r + 9}" fill="none" stroke="${red ? '#e2552c' : IVORY}" stroke-width="3" opacity=".6"/>` +
  circle(x, y, r, red ? '#c4331d' : IVORY, 3) +
  circle(x - r * 0.3, y - r * 0.15, r * 0.17, red ? '#96201a' : '#e4cf98') +
  circle(x + r * 0.3, y + r * 0.3, r * 0.22, red ? '#96201a' : '#e4cf98') +
  circle(x + r * 0.2, y - r * 0.45, r * 0.09, red ? '#96201a' : '#e4cf98') +
  part(`M${x - r * 1.7} ${y + r * 0.55}q${r * 0.6}-${r * 0.35} ${r * 1.3}-${r * 0.1}q${r * 0.7} ${r * 0.3} ${r * 1.5}-${r * 0.05}q-${r * 0.4} ${r * 0.45}-${r * 1.4} ${r * 0.35}q-${r * 0.8}-${r * 0.1}-${r * 1.4}-${r * 0.2}Z`, NIGHT_CUT, 1.8);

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

/** The village banyan: split trunk, hanging roots, clumps of leaves. Foot at (x, y). */
const banyan = (x: number, y: number, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})">` +
  part('M-20 0Q-10-40-16-80L-34-100L-20-106L-4-88L2-118L14-116L10-84L30-104L40-94L16-70Q10-40 22 0L8-2Q4-30 0-2Z', '#7a5230', 2.6) +
  line('M-32-98q-4 40 2 70M-24-100q4 30-2 52M30-100q6 34 0 64M38-94q-3 22 2 40', 2) +
  [[-44, -112, 30], [-10, -132, 36], [30, -122, 32], [52, -100, 22], [-58, -92, 20]].map(([cx, cy, r]) => circle(cx, cy, r, LEAF, 2.6) + line(`M${cx - r * 0.5} ${cy}q${r * 0.2}-${r * 0.4} ${r * 0.5}-${r * 0.1}q${r * 0.2}-${r * 0.4} ${r * 0.5} 0`, 1.8, IVORY)).join('') +
  '</g>';

/** The village well: brick ring under a little roof. Foot at (x, y). */
const well = (x: number, y: number, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})">` +
  band('M-28-28V-68M28-28V-68', WOOD, 5) +
  part('M-44-64L0-90L44-64L36-60H-36Z', SON, 2.6) +
  part('M-34-30Q0-42 34-30V0Q0 12-34 0Z', '#b9a184', 2.6) +
  part('M-34-30Q0-18 34-30Q0-42-34-30Z', '#3a4a50', 2.4) +
  line('M-34-12Q0 0 34-12M-16-19v12M16-19v12M0-4v12M-24-1v-9M22-1v-9', 1.8) +
  '</g>';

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

/** [elbow, wrist] of the right arm; the left arm is mirrored from the same numbers. */
type Arm = [Pt, Pt];
const A = {
  down: [[34, 54], [30, 70]],
  up: [[44, 22], [46, -6]],
  out: [[42, 50], [60, 40]],
  fall: [[44, 24], [58, 4]],
  hold: [[36, 58], [16, 50]],
  pour: [[42, 34], [62, 26]],
  aim: [[42, 32], [58, 20]],
  brace: [[14, 58], [46, 40]],
} satisfies Record<string, Arm>;
type Pose = 'down' | 'up' | 'cheer' | 'out' | 'outL' | 'fall' | 'hold';
const POSES: Record<Pose, [keyof typeof A, keyof typeof A]> = {
  down: ['down', 'down'], up: ['down', 'up'], cheer: ['up', 'up'], out: ['down', 'out'], outL: ['out', 'down'], fall: ['fall', 'fall'], hold: ['hold', 'hold'],
};

/** Where the hand of an arm ends up, in the figure's own units. Held objects are drawn there. */
const handAt = (side: 1 | -1, [e, w]: Arm): Pt => {
  const len = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1;
  return [side * (w[0] + ((w[0] - e[0]) * 11) / len), w[1] + ((w[1] - e[1]) * 11) / len];
};

/** Sleeve, then the object, then the hand closed over it, then the sleeve mouth over the wrist: one piece. */
function limb(side: 1 | -1, arm_: Arm, col: string, held?: (hand: Pt) => string): string {
  const [e, w] = arm_.map(([x, y]): Pt => [x * side, y]);
  const a = arm([17 * side, 32], e, w, { col, carve: mixHex(col, IVORY, 0.45), w: [12, 10, 11] });
  const hand = handAt(side, arm_);
  return a.sleeve + (held ? held(hand) : '') + circle(hand[0], hand[1], 8.5, SKIN, 2.6) + a.cuff;
}

export type Mood = 'kind' | 'scared' | 'angry' | 'dead';

/** Four faces, enough to tell the story; `gaze` turns the pupils toward the other one in the picture. */
function faceArt(mood: Mood, gaze: number): string {
  const eyes = [-10, 10];
  const g = gaze * 2.6;
  if (mood === 'dead') return line('M-16-10q6 6 12 0M4-10q6 6 12 0M-7 13q7-5 14 0', 2.8) + line('M-13-6v4M-9-6v4M9-6v4M13-6v4', 1.4);
  if (mood === 'scared')
    return (
      line('M-17-17l12-7M17-17l-12-7', 2.8) +
      eyes.map((x) => circle(x, -9, 6.6, IVORY, 2.2) + circle(x + g, -9, 2.2, INK)).join('') +
      part('M-5 11q5-9 10 0q-5 10-10 0Z', '#7d1a12', 2.4) +
      part('M19-22q7 9 0 12q-7-3 0-12Z', '#bfe0ee', 1.8)
    );
  const almond = (y: number, h: number) => eyes.map((x) => part(`M${x - 7} ${y}q7-${h} 14 0q-7 ${h * 0.7}-14 0Z`, IVORY, 2) + circle(x + g, y, 2.8, INK)).join('');
  if (mood === 'angry') return line('M-18-21L-4-13M18-21L4-13', 4.2) + almond(-8, 5) + part('M-10 9Q0 5 10 9L9 15Q0 12-9 15Z', IVORY, 2.4) + line('M-4 8v6M4 8v6', 1.6);
  return (
    line('M-17-17q7-5 13 0M4-17q6-5 13 0', 2.4) +
    almond(-9, 8) +
    line('M-9 8q9 9 18 0', 3, '#7d1a12') +
    `<g opacity=".6">${circle(-17, 3, 4.4, PINK, 0)}${circle(17, 3, 4.4, PINK, 0)}</g>`
  );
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
  /** Overrides the pose, [left, right]. */
  arms?: [keyof typeof A, keyof typeof A];
  /** What each hand holds, [left, right], drawn where that hand is. */
  holds?: [((hand: Pt) => string) | undefined, ((hand: Pt) => string) | undefined];
  dead?: boolean;
  mood?: Mood;
  /** -1 looks left, 1 looks right. */
  gaze?: number;
  role?: RoleId;
  tag?: boolean;
  /** Where the name tag sits, when neighbours would collide. */
  tagY?: number;
  /** Painted on the head (wolf ears...). */
  head?: string;
}

/** A wooden puppet with the player's own face, hat and robe colour. Feet at (x, y); about 160 tall at s = 1. */
function Figure({ p, seat, x, y, s = 1, tilt = 0, pose = 'down', arms, holds, dead = false, mood, gaze = 0, role, tag = true, tagY, head }: FigureProps) {
  const cloak = mixHex(lacquer(puppetCosmetics(seat, p).cloakColor), '#7a5a30', 0.18);
  const robe = dead ? mixHex(cloak, '#93c4ad', 0.45) : cloak;
  const [l, r] = arms ?? POSES[pose];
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
          <PlayerPortrait seat={seat} avatar={p} size={100} alive={!dead} bare face={<Raw m={faceArt(mood ?? (dead ? 'dead' : 'kind'), gaze)} />} />
        </g>
        <Raw m={limb(-1, A[l], robe, holds?.[0]) + limb(1, A[r], robe, holds?.[1])} />
        {head && <Raw m={head} />}
      </g>
      {tag && <NameTag x={x} y={tagY ?? Math.min(266, y + 4)} name={p.name} role={role} />}
    </>
  );
}

const clip = (name: string, n: number) => {
  const c = [...cleanName(name)];
  // Cut in the middle: "Player 4" and "Player 14" must stay apart.
  const tail = Math.floor((n - 1) / 3);
  return c.length > n ? `${c.slice(0, n - 1 - tail).join('')}…${c.slice(-tail).join('')}` : c.join('');
};

export const TAG_H = 22;

function NameTag({ x, y, name, role, max = 18, fit = 118 }: { x: number; y: number; name: string; role?: RoleId; max?: number; fit?: number }) {
  // The captions keep "(Bot)"; a tag has no room for it.
  const text = clip(name.replace(/\s*\(Bot\)$/, ''), max);
  const icon = role ? 22 : 0;
  const natural = [...text].length * 8.6;
  const room = Math.min(natural, fit);
  const w = Math.max(40, room + 12) + icon;
  const left = Math.max(12, Math.min(388 - w, x - w / 2));
  return (
    <g>
      <rect x={left} y={y} width={w} height={TAG_H} fill={IVORY} stroke={INK} strokeWidth={2.4} />
      <rect x={left + 2.6} y={y + 2.6} width={w - 5.2} height={TAG_H - 5.2} fill="none" stroke={SON} strokeWidth={0.9} />
      {role && <g transform={`translate(${left + 2} ${y + 1}) scale(.5)`} dangerouslySetInnerHTML={{ __html: emblemMarkup(role) }} />}
      <text
        x={left + icon + (w - icon) / 2}
        y={y + 16}
        textAnchor="middle"
        fontFamily={BODY_FONT}
        fontWeight={700}
        fontSize={14}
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
const HEART = 'M0 16C-22 0-24-18-12-20C-5-21 0-14 0-10C0-14 5-21 12-20C24-18 22 0 0 16Z';
/** A carved heart: a second cut inside the outline and three strokes of the knife. */
const heart = (x: number, y: number, s: number, col: string = SON) =>
  `<g transform="${at(x, y, s)}">${shape(HEART, col)}<path d="${HEART}" transform="translate(0 -1) scale(.6)" fill="none" stroke="${IVORY}" stroke-width="3"/>${line('M-14-8l5 6M-11-13l7 8M12-13l3 6', 2, IVORY)}</g>`;

const MIASMA = '#8a6f9a';

/** A carved death mask: knife-cut cheeks, hollow eyes, bared teeth. */
const skull = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">` +
  shape('M-20-4C-22-30 22-30 20-4C20 5 13 6 12 11L9 19H-9L-12 11C-13 6-20 5-20-4Z', IVORY) +
  part('M-13-8q7-5 10 2q-5 8-10-2ZM13-8q-7-5-10 2q5 8 10-2Z', INK, 0) +
  part('M0 0l-4 7h8Z', INK, 0) +
  line('M-8 13h16M-5 11v6M0 11v6M5 11v6M-16-16q6-9 16-9M-17 0l6 4M17 0l-6 4', 2) +
  '</g>';

/** A vote slip in a fist. */
const slip = ([x, y]: Pt) => part(`M${x - 9} ${y - 26}h18v28h-18Z`, IVORY, 2.4) + line(`M${x - 4} ${y - 20}v14M${x + 3} ${y - 20}v14`, 2) + circle(x, y - 3, 3.4, SON);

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

const bar = (x: number, y: number) => band(`M${x - 62} ${y}h124`, WOOD, 7) + band(`M${x} ${y - 12}v24`, WOOD, 6);

/** A point of a tilted figure on the sheet. */
const spotTilt = (x: number, y: number, s: number, tilt: number, [px, py]: Pt): Pt => {
  const [c, k] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  return [x + s * (c * px - k * (py - 99)), y + s * (k * px + c * (py - 99))];
};

const burst = (x: number, y: number, r: number, col: string = HOE) => rays(x, y, r, 10, col, r, r * 1.8, 4) + circle(x, y, r * 0.8, IVORY, 2.4);

const EARS = part('M-28-34L-36-64L-12-44ZM28-34L36-64L12-44Z', FUR, 3);
const BEARD = shape('M-24 12Q-30 44 -8 58Q0 66 8 58Q30 44 24 12Q12 26 0 18Q-12 26-24 12Z', '#f4efe2') + line('M-10 34q-2 10 2 18M8 34q2 10-2 18M0 30v22', 1.6) + shape('M-30-24Q-36-52 0-54Q36-52 30-24Q14-40 0-38Q-14-40-30-24Z', '#f4efe2');

/** A village stele with a sun seal, incense on both sides: how the fallen are remembered. */
const stele =
  part('M-42 40V-18Q-42-44-22-48Q-12-60 0-60T22-48Q42-44 42-18V40Z', '#b9b4a6', 3) +
  line('M-35 34V-18Q-34-38-18-42Q-8-52 0-52T18-42Q34-38 35-18V34', 1.6) +
  circle(0, -46, 5, SON, 2) +
  part('M-50 40H50V50H-50Z', '#948f82', 2.6) +
  [-56, 56].map((dx) => line(`M${dx} 48V18`, 2.6, WOOD) + circle(dx, 16, 3, SON) + line(`M${dx} 10q-7-8 0-15t0-15`, 2, IVORY)).join('');

const isBeast = (role: RoleId) => role === 'werewolf' || role === 'wolf_pup';

// ---------------------------------------------------------------- compositions

function Composition({ art, people, seats }: { art: StoryScene; people: StoryPerson[]; seats?: number[] }) {
  const { scene, to, by, roles } = art;
  const F = ({ seat, ...rest }: Omit<FigureProps, 'p' | 'seat' | 'role'> & { seat?: number }) =>
    seat === undefined || seat < 0 || !people[seat] ? null : <Figure p={people[seat]} seat={seat} role={roles[seat]} {...rest} />;
  const tagFor = (seat: number | undefined, x: number, y = 266, fit?: number) =>
    seat === undefined || !people[seat] ? null : <NameTag x={x} y={y} name={people[seat].name} role={roles[seat]} fit={fit} />;

  switch (scene) {
    case 'kill':
      return (
        <>
          <Raw m={backdrop('night', { moon: [196, 54], redMoon: true }) + roof(276, 198, 100, '#7a3f2a') + bamboo(28, 252, 140)} />
          <F seat={to} x={296} y={262} s={0.96} tilt={-4} pose="fall" mood="scared" gaze={-1} />
          <Wolf x={134} y={176} s={1.04} rot={8} />
          {/* The claws have landed. */}
          <Raw m={line('M262 180q20 20 34 46M276 172q20 20 34 46M290 166q18 18 30 42', 5, '#c4331d')} />
        </>
      );
    case 'guard': {
      const shield = ([x, y]: Pt) => `<g transform="translate(${x - 14} ${y - 2}) scale(.72)">${shieldArt}</g>`;
      return (
        <>
          <Raw m={backdrop('night', { moon: [190, 52] }) + banyan(350, 254, 0.9)} />
          <F seat={to} x={340} y={252} s={0.8} mood="scared" gaze={-1} tag={false} />
          <F seat={by} x={236} y={262} s={1.14} pose="outL" holds={[shield, undefined]} mood="angry" gaze={-1} tag={false} />
          <Wolf x={76} y={170} s={0.68} rot={8} />
          <Raw m={burst(138, 160, 8)} />
          {tagFor(by, 206, 266, 92)}
          {tagFor(to, 340, 266, 66)}
        </>
      );
    }
    case 'heal': {
      // She pours, he lies on the bamboo bed and opens his eyes.
      const gourd = ([x, y]: Pt) => `<g transform="translate(${x + 8} ${y - 2}) rotate(112) scale(.62) translate(0 30)">${gourdArt('#d8301f', '#ffb59a')}</g>`;
      return (
        <>
          <Raw m={backdrop('night', { moon: [318, 50] }) + bamboo(30, 252, 150) + roof(250, 164, 112, '#7a3f2a')} />
          <Raw m={rays(236, 204, 38, 18, HOE, 14, 30, 5) + part('M126 224H378v14H126Z', '#c8975a', 3) + part('M140 238h12v20h-12ZM350 238h12v20h-12Z', WOOD, 3) + line('M134 231h236M180 224v14M240 224v14M300 224v14', 1.6)} />
          <F seat={by} x={104} y={262} s={1.1} arms={['down', 'out']} holds={[undefined, gourd]} mood="kind" gaze={1} tag={false} />
          <F seat={to} x={362} y={206} s={0.92} tilt={-90} mood="kind" gaze={-1} tag={false} />
          <Raw
            m={
              fill([[222, 176, 80], [232, 188, 70], [240, 198, 62]].map(([x, y, a]) => lens(x, y, 12, a, 6)).join(''), '#4f9a72') +
              fill([[284, 176, -70], [318, 160, -110], [352, 172, -60]].map(([x, y, a]) => lens(x, y, 24, a, 7)).join(''), LEAF)
            }
          />
          {tagFor(by, 84)}
          {tagFor(to, 300)}
        </>
      );
    }
    case 'turn': {
      const claw = ([x, y]: Pt, k: 1 | -1) => [-7, 0, 7].map((d) => part(`M${x + d - 3} ${y - 6}q${k * 2}-13 ${k * 10}-16q${-k * 2} 9 ${-k * 4} 17Z`, IVORY, 1.6)).join('');
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 62], redMoon: true }) + bamboo(362, 252, 130)} />
          {/* The shadow behind is already a wolf, howling. */}
          <Raw m={`<g transform="${at(112, 180, 0.98, -36)}">${WOLF_SHADOW}</g>`} />
          <Raw m={shape('M248 232C298 236 318 196 304 164C340 186 342 250 296 260C274 266 256 258 248 250Z', FUR)} />
          <F seat={to} x={212} y={262} s={1.12} pose="cheer" mood="angry" holds={[(h) => claw(h, -1), (h) => claw(h, 1)]} head={EARS} />
        </>
      );
    }
    case 'elder': {
      const staff = ([x, y]: Pt) => band(`M${x - 6} ${y - 66}L${x + 6} 99`, WOOD, 9) + circle(x - 7, y - 72, 10, HOE, 3);
      const [hx, hy] = spotTilt(272, 262, 1.14, 0, handAt(-1, A.out));
      return (
        <>
          <Raw m={backdrop('night', { moon: [190, 52] }) + banyan(44, 254, 0.95) + bamboo(362, 252, 100)} />
          <F seat={to} x={272} y={262} s={1.14} pose="outL" holds={[staff, undefined]} mood="angry" gaze={-1} head={BEARD} />
          {/* The jaws meet his staff instead of him. */}
          <Wolf x={hx - 84} y={hy + 6} s={0.8} />
          <Raw m={burst(hx - 2, hy - 30, 8)} />
          {/* Two lives: one cracked, one whole. */}
          <Raw m={heart(312, 74, 0.95) + heart(356, 80, 0.95, '#b9b0a0') + line('M358 62l-7 14 10 7-6 14', 3.4)} />
        </>
      );
    }
    case 'poison': {
      // Close up: the face that drank it fills the sheet.
      const gourd = ([x, y]: Pt) => `<g transform="translate(${x + 4} ${y - 8}) rotate(78) scale(.62) translate(0 30)">${gourdArt('#1d1820', '#8d7f98')}</g>`;
      const [hx, hy] = spotTilt(78, 262, 0.92, 0, handAt(1, A.pour));
      return (
        <>
          <Raw m={backdrop('night', { moon: false, ground: false }) + circle(262, 168, 96, MIASMA, 3) + circle(262, 168, 80, '#a98fb8', 2) + smoke(356, 236, 1.2, '#5d4a6e') + smoke(176, 110, 0.9, '#5d4a6e') + skull(350, 98, 1.3)} />
          {to !== undefined && people[to] && (
            <g transform="translate(262 196) scale(1.9) translate(-50 -62)">
              <PlayerPortrait seat={to} avatar={people[to]} size={100} alive={false} bare face={<Raw m={faceArt('scared', -1)} />} />
            </g>
          )}
          <F seat={by} x={78} y={262} s={0.92} arms={['down', 'pour']} holds={[undefined, gourd]} mood="angry" gaze={1} tag={false} />
          <Raw m={[[0.25, 4], [0.45, 5], [0.65, 6], [0.85, 7]].map(([t, r]) => circle(hx + 24 + (240 - hx - 24) * t, hy + 4 + (214 - hy - 4) * t - Math.sin(t * Math.PI) * 22, r, MIASMA, 2.4)).join('')} />
          {tagFor(by, 82)}
          {tagFor(to, 268)}
        </>
      );
    }
    case 'shot': {
      // Diagonal: from the ground he fires up at the one on the roof.
      const [hx, hy] = spotTilt(92, 264, 1, 0, handAt(1, A.aim));
      const aim = (Math.atan2(170 - hy, 318 - hx) * 180) / Math.PI;
      const gun = ([x, y]: Pt) =>
        `<g transform="translate(${x} ${y}) rotate(${aim})">` +
        shape('M-40 4L-50 28Q-28 28-12 12L8 10V-2L-16-4Q-30-2-40 4Z', '#6a3f18') +
        part('M2-3H62V7H2Z', '#4a4450', 3) +
        part('M58-6H68V10H58Z', HOE, 2.4) +
        '</g>';
      const k = (aim * Math.PI) / 180;
      return (
        <>
          <Raw m={backdrop('night', { moon: [348, 50], redMoon: true }) + roof(240, 184, 130, '#7a3f2a')} />
          <F seat={to} x={300} y={200} s={0.78} tilt={28} pose="fall" dead mood="scared" gaze={-1} tag={false} />
          <F seat={by} x={92} y={264} s={1} arms={['brace', 'aim']} holds={[undefined, gun]} dead mood="angry" gaze={1} tag={false} />
          <Raw
            m={
              burst(hx + Math.cos(k) * 82, hy + Math.sin(k) * 82, 9, SON) +
              line(`M${hx + Math.cos(k) * 102} ${hy + Math.sin(k) * 102}L${hx + Math.cos(k) * 150} ${hy + Math.sin(k) * 150}`, 4) +
              burst(320, 170, 8)
            }
          />
          {tagFor(by, 96)}
          {tagFor(to, 310)}
        </>
      );
    }
    case 'grief': {
      // Side by side, the red thread still tied wrist to wrist.
      return (
        <>
          <Raw m={backdrop('night', { moon: [330, 52] }) + banyan(56, 254, 0.95) + lotus(356, 278, 0.8)} />
          <Raw m={part('M92 214H290L300 262H82Z', '#c8975a', 3) + line('M96 226h190M94 244h196', 1.4)} />
          <F seat={by} x={276} y={172} s={0.96} tilt={-90} dead tag={false} />
          <F seat={to} x={276} y={244} s={0.96} tilt={-90} dead tag={false} />
          <Raw m={thread('M247 201C262 206 236 210 247 215') + `<ellipse cx="248" cy="201" rx="9" ry="6" fill="none" stroke="${SON}" stroke-width="3.4"/><ellipse cx="248" cy="215" rx="9" ry="6" fill="none" stroke="${SON}" stroke-width="3.4"/>` + heart(210, 80, 1.25) + line('M212 62l-8 16 12 8-8 18', 4, IVORY)} />
          {tagFor(by, 336, 160)}
          {tagFor(to, 336, 234)}
        </>
      );
    }
    case 'cupid':
      return (
        <>
          <Raw m={backdrop('gold', { sun: false }) + banyan(36, 254, 0.8) + banyan(366, 254, 0.8) + circle(200, 92, 52, '#f9e6a8', 3) + lotus(200, 262, 1.1)} />
          <F seat={to} x={110} y={262} s={1.04} pose="out" gaze={1} />
          <F seat={by} x={290} y={262} s={1.04} pose="outL" gaze={-1} />
          <Raw m={thread('M185 200C194 226 206 226 215 200') + heart(200, 96, 1.6) + band('M128 122L262 70', WOOD, 4) + part('M280 63L254 64L263 84Z', INK, 2) + part('M128 122l-22-4 14 12ZM128 122l-14 18 20-6ZM142 117l-20-8 12 13Z', SON, 1.6)} />
        </>
      );
    case 'seer':
      return (
        <>
          <Raw m={backdrop('night', { moon: [170, 46] }) + bamboo(30, 252, 140) + rays(286, 128, 76, 30, '#8c7fd0', 14, 30, 4) + circle(286, 128, 70, '#e8e0f2', 3)} />
          {to !== undefined && people[to] && (
            <>
              <g transform="translate(286 134) scale(1.22)">
                <g transform="translate(-50 -56)">
                  <PlayerPortrait seat={to} avatar={people[to]} size={100} bare face={<Raw m={faceArt(isBeast(roles[to]) ? 'angry' : 'kind', -1)} />} />
                </g>
                {isBeast(roles[to]) && <Raw m={part('M-28-28L-36-58L-12-38ZM28-28L36-58L12-38Z', FUR, 3)} />}
              </g>
              {tagFor(to, 300)}
            </>
          )}
          <F
            seat={by}
            x={104}
            y={262}
            s={1.12}
            pose="hold"
            gaze={1}
            tag={false}
            holds={[
              undefined,
              () => `<g transform="translate(0 46)"><ellipse rx="36" ry="15" fill="#c98a24" stroke-width="${OUT}"/>${part('M-24 0Q0-16 24 0Q0 16-24 0Z', IVORY, 2.4)}${circle(3, 0, 6.4, HOE, 2)}${circle(4, 0, 3.2, INK)}</g>`,
            ]}
          />
          <Raw m={line('M148 190Q180 150 212 138M150 208Q196 188 220 164', 2.6, '#6d62b8')} />
          {tagFor(by, 96)}
        </>
      );
    case 'heir': {
      const role = to === undefined ? undefined : roles[to];
      return (
        <>
          <Raw m={backdrop('day', { sun: false }) + rays(200, 192, 46, 22, HOE, 16, 34, 5) + well(200, 120, 0.8) + banyan(372, 254, 0.7)} />
          <F seat={to} x={88} y={256} s={1} pose="out" dead gaze={1} />
          <F seat={by} x={312} y={262} s={1.06} pose="outL" gaze={-1} />
          {/* The mark of the role passes from the fallen one into living hands. */}
          {role && (
            <>
              <Raw m={circle(200, 196, 38, IVORY, 4) + circle(161, 198, 8.5, SKIN, 2.6) + circle(239, 199, 8.5, SKIN, 2.6)} />
              <g transform="translate(174 170) scale(1.3)" dangerouslySetInnerHTML={{ __html: emblemMarkup(role) }} />
              <Raw m={line('M148 140q52-44 104 0', 6, SON) + fill('M264 150l-24-4 14-18Z', SON)} />
            </>
          )}
        </>
      );
    }
    case 'lynch': {
      // A puppet whose strings are cut: one still holds a hand up, the body folds in front of the village.
      const [px, py, ps, tilt] = [190, 250, 0.9, 30];
      const held = spotTilt(px, py, ps, tilt, handAt(1, A.up));
      const voters = art.voters ?? [];
      const shown = voters.slice(0, 6);
      const cross: Pt = [Math.round(held[0]) - 26, 44];
      const half = Math.ceil(shown.length / 2);
      return (
        <>
          <Raw m={backdrop('day', { sun: false }) + banyan(52, 250, 0.95) + roof(276, 198, 100) + part('M112 222H288L302 250H98Z', '#c8975a', 3)} />
          <Raw m={line(`M${cross[0] + 34} ${cross[1] - 8}L${held[0]} ${held[1] - 6}`, 1.8)} />
          <F seat={to} x={px} y={py} s={ps} tilt={tilt} arms={['down', 'up']} dead tag={false} />
          {/* The puppeteer's cross, let go: one string still holds the wrist, the others end in frayed tails. */}
          <Raw
            m={
              `<g transform="translate(${cross[0]} ${cross[1]}) rotate(-14)">${band('M-38 0H38', WOOD, 7)}${band('M0-14V16', WOOD, 6)}${[-34, -12, 4].map((dx, i) => line(`M${dx} ${i === 2 ? 16 : 4}q${i % 2 ? 5 : -5} ${[18, 12, 14][i]} 0 ${[34, 22, 26][i]}q-3 8-9 6q-4-3 0-7`, 1.8)).join('')}</g>` +
              // the snipped ends still tied to the body: head and free hand
              [spotTilt(px, py, ps, tilt, [0, -42]), spotTilt(px, py, ps, tilt, handAt(-1, A.down))].map(([x, y]) => line(`M${x} ${y}q-12-6-8-18q4-9 11-4q4 5-3 8`, 1.8)).join('') +
              `<circle cx="${held[0]}" cy="${held[1]}" r="11" fill="none" stroke="${SON}" stroke-width="3"/>`
            }
          />
          {shown.map((seat, i) => {
            const left = i < half;
            return <Figure key={seat} p={people[seat]} seat={seat} x={left ? 36 + i * 34 : 364 - (i - half) * 34} y={286 - (i % 2) * 12} s={shown.length > 4 ? 0.52 : 0.58} arms={left ? ['down', 'hold'] : ['hold', 'down']} holds={left ? [undefined, slip] : [slip, undefined]} mood="angry" gaze={left ? 1 : -1} tag={false} />;
          })}
          {voters.length > shown.length && (
            <text x={200} y={214} textAnchor="middle" fontFamily={TITLE_FONT} fontSize={22} fill={INK} stroke="none">{`+${voters.length - shown.length}`}</text>
          )}
          {tagFor(to, 200)}
        </>
      );
    }
    case 'spared':
      return (
        <>
          <Raw
            m={
              backdrop('day', { sun: [338, 56] }) +
              roof(20, 203, 90) +
              roof(290, 203, 90) +
              // a level balance: neither side outweighs the other
              band('M200 92V250', WOOD, 9) +
              part('M168 246h64l10 14h-84Z', WOOD, 3) +
              band('M136 108H264', WOOD, 7) +
              circle(200, 92, 10, HOE, 3) +
              [136, 264].map((x) => line(`M${x} 110L${x - 26} 158M${x} 110L${x + 26} 158`, 2) + [-16, 0, 16].map((d) => circle(x + d, 151, 8, SON, 2.4)).join('') + shape(`M${x - 34} 158h68q-6 22-34 22t-34-22Z`, HOE)).join('')
            }
          />
          <F seat={to} x={60} y={262} s={0.82} mood="scared" gaze={1} />
          <F seat={by} x={340} y={262} s={0.82} mood="scared" gaze={-1} />
        </>
      );
    case 'quiet':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: [200, 56] }) +
              banyan(62, 254, 1) +
              roof(188, 160, 168, '#7a3f2a') +
              well(146, 258, 0.8) +
              bamboo(366, 256, 120) +
              // the village cat asleep on the big roof
              `<g transform="translate(0 11)">${part('M246 150q-2-26 26-26t30 26ZM252 132l-4-18 14 10ZM272 126l12-12 2 18Z', HOE, 3)}${line('M256 138q5 4 10 0M276 138q5 4 10 0M302 148q22-2 14-22', 2.4)}${part('M254 146h14v6h-14ZM280 146h14v6h-14Z', HOE, 2.4)}</g>` +
              line('M300 104h12l-12 14h12M322 76h16l-16 18h16', 3)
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
      const ch = Math.min(120, 236 / rows);
      // Room under each face for the name, and on the roll call for the role as well.
      const crowd = list.length > 12;
      const tagH = crowd ? 6 : night ? 22 : 38;
      // Face height in portrait units, hats included (a stele is taller).
      const tall = night ? 114 : 102;
      const lift = night ? 62 : 66;
      const s = Math.max(0.3, Math.min(1, (ch - tagH - 2) / tall, cw / 90));
      return (
        <>
          <Raw m={backdrop(night ? 'night' : 'gold', { ground: false, moon: false, sun: false, clouds: false }) + (list.length ? '' : moonDisc(200, 120, 46) + roof(110, 170, 180))} />
          {list.map((seat, i) => {
            const row = Math.floor(i / cols);
            const inRow = Math.min(cols, list.length - row * cols);
            const x = 200 - (cw * (inRow - 1)) / 2 + (i % cols) * cw;
            const y = 52 + row * ch + (236 - rows * ch) / 2;
            const p = people[seat];
            return (
              <g key={seat}>
                <g transform={`translate(${x} ${y + lift * s}) scale(${s})`}>
                  {night && <Raw m={stele} />}
                  <g transform="translate(-50 -62)">
                    <PlayerPortrait seat={seat} avatar={p} size={100} alive={!night} face={<Raw m={faceArt(night ? 'dead' : isBeast(roles[seat]) ? 'angry' : 'kind', 0)} />} />
                  </g>
                  <g transform="translate(24 16) scale(.66)" dangerouslySetInnerHTML={{ __html: emblemMarkup(roles[seat]) }} />
                </g>
                {crowd ? (
                  // The seat number: the caption lists who sat there.
                  <g transform={`translate(${x - 22} ${y + (lift - 6) * s + 8})`}>
                    <circle r={11} fill={IVORY} stroke={INK} strokeWidth={2} />
                    <text y={5} textAnchor="middle" fontFamily={BODY_FONT} fontWeight={700} fontSize={14} fill={INK} stroke="none">{seat + 1}</text>
                  </g>
                ) : (
                  <NameTag x={x} y={y + ch - tagH - 1} name={p.name} max={Math.max(6, Math.floor((cw - 10) / 6.4))} fit={cw - 14} />
                )}
                {!night && !crowd && (
                  <text
                    x={x}
                    y={y + ch - 3}
                    textAnchor="middle"
                    fontFamily={BODY_FONT}
                    fontWeight={700}
                    fontSize={13}
                    fill={INK}
                    stroke="none"
                    textLength={p.roleName.replace(/\s*\(.*\)$/, '').length * 7.4 > cw - 4 ? cw - 4 : undefined}
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {p.roleName.replace(/\s*\(.*\)$/, '')}
                  </text>
                )}
              </g>
            );
          })}
        </>
      );
    }
    case 'end_villagers': {
      const list = (seats ?? []).slice(0, 6);
      const gap = Math.min(84, 290 / Math.max(1, list.length - 1));
      return (
        <>
          <Raw m={backdrop('gold', { sun: false }) + banyan(36, 254, 0.85) + banyan(364, 254, 0.85) + fill([[104, 82, 30], [128, 122, 150], [278, 78, 130], [300, 128, 30], [150, 72, 80], [252, 134, 60]].map(([x, y, a]) => lens(x, y, 14, a, 5)).join(''), SON)} />
          {list.map((seat, i) => (
            <F key={seat} seat={seat} dead={people[seat]?.alive === false} mood={people[seat]?.alive === false ? 'kind' : undefined} tag={false} x={200 + (i - (list.length - 1) / 2) * gap} y={260 - (i % 2) * 14} s={list.length > 4 ? 0.7 : 0.84} pose={i % 2 ? 'up' : 'cheer'} tilt={i % 2 ? 4 : -4} />
          ))}
          {/* Every name after every figure, so no puppet covers a neighbour's name. */}
          {list.map((seat, i) => (
            <React.Fragment key={`n${seat}`}>{tagFor(seat, 200 + (i - (list.length - 1) / 2) * gap, i % 2 ? 242 : 266, list.length > 4 ? 70 : 118)}</React.Fragment>
          ))}
        </>
      );
    }
    case 'end_werewolves': {
      const list = (seats ?? []).slice(0, 6);
      const gap = Math.min(84, 290 / Math.max(1, list.length - 1));
      return (
        <>
          <Raw m={backdrop('night', { moon: false }) + moonDisc(90, 100, 36, true) + roof(226, 179, 136) + bamboo(28, 252, 110)} />
          <Wolf x={290} y={110} s={0.52} rot={-32} />
          {list.map((seat, i) => (
            <F key={seat} seat={seat} dead={people[seat]?.alive === false} tag={false} x={200 + (i - (list.length - 1) / 2) * gap} y={260 - (i % 2) * 14} s={list.length > 4 ? 0.68 : 0.82} mood={people[seat]?.alive === false ? 'kind' : 'angry'} head={EARS} />
          ))}
          {list.map((seat, i) => (
            <React.Fragment key={`n${seat}`}>{tagFor(seat, 200 + (i - (list.length - 1) / 2) * gap, i % 2 ? 242 : 266, list.length > 4 ? 70 : 118)}</React.Fragment>
          ))}
        </>
      );
    }
    case 'end_lovers': {
      const [a, b] = seats ?? [];
      return (
        <>
          <Raw m={backdrop('gold', { sun: false, ground: false }) + banyan(40, 236, 0.9) + bamboo(350, 236, 130)} />
          <F seat={a} x={146} y={232} s={0.95} tilt={5} gaze={1} tag={false} />
          <F seat={b} x={254} y={232} s={0.95} tilt={-5} gaze={-1} tag={false} />
          <Raw
            m={
              thread('M175 196C188 222 212 222 225 196') +
              heart(200, 106, 1.2) +
              shape('M58 208Q200 236 342 208Q316 258 200 260Q84 258 58 208Z', WOOD) +
              part('M0 244q50-14 100 0t100 0t100 0t100 0V300H0Z', '#4c7fa0', 3) +
              line('M40 270q20-8 40 0M180 278q20-8 40 0M300 268q20-8 40 0', 2.4, IVORY) +
              lotus(48, 252) +
              lotus(352, 256, 0.9)
            }
          />
          {tagFor(a, 120)}
          {tagFor(b, 280)}
        </>
      );
    }
    case 'end_tanner': {
      const hero = seats?.[0];
      const crowd = (art.voters ?? []).slice(0, 6);
      return (
        <>
          <Raw m={backdrop('gold', { sun: false, clouds: false }) + roof(20, 198, 100) + roof(280, 198, 100) + part('M132 236H268L282 260H118Z', '#c8975a', 3)} />
          {/* The village that did his bidding stands stunned, slips still in hand. */}
          {crowd.map((seat, i) => (
            <Figure key={seat} p={people[seat]} seat={seat} x={i < 3 ? 34 + i * 36 : 366 - (i - 3) * 36} y={286 - (i % 2) * 12} s={0.56} arms={i < 3 ? ['down', 'hold'] : ['hold', 'down']} holds={i < 3 ? [undefined, slip] : [slip, undefined]} mood="scared" gaze={i < 3 ? 1 : -1} tag={false} />
          ))}
          <F seat={hero} x={200} y={240} s={0.98} pose="cheer" mood="kind" tag={false} />
          <Raw
            m={
              // a gold crown: he got exactly what he wanted
              shape('M178 92l-4-28 14 12 12-20 12 20 14-12-4 28Z', HOE) +
              fill([[92, 130, 140], [116, 96, 10], [284, 110, 120], [312, 82, 60], [78, 86, 30]].map(([x, y, a]) => lens(x, y, 20, a, 7)).join(''), SON)
            }
          />
          {tagFor(hero, 200)}
        </>
      );
    }
    case 'end_draw':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 92] }) + roof(112, 157, 176, '#4a3a44') + banyan(40, 254, 0.8) + well(362, 254, 0.7)} />
          {/* Both sides down, neither standing: the beast on its back, the puppet on the ground, the drum broken between. */}
          <Wolf x={100} y={244} s={0.56} rot={178} />
          {people[0] && <Figure p={people[seats?.[0] ?? 0]} seat={seats?.[0] ?? 0} x={364} y={250} s={0.72} tilt={-90} dead tag={false} />}
          <Raw m={drum(200, 240, 0.5) + line('M188 218l14 18-10 8 14 20', 3.4) + fill([[150, 110, 30], [176, 196, 140], [238, 180, 60], [260, 216, 200]].map(([x, y, a]) => lens(x, y, 18, a, 7)).join(''), '#c47d24')} />
        </>
      );
    default:
      return null;
  }
}

/** The second event of the night, as a small round print in the corner. */
function Inset({ art, people, mid }: { art: StoryScene; people: StoryPerson[]; mid?: boolean }) {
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
    <g transform={`translate(${mid ? 188 : 354} ${mid ? 60 : 50}) scale(.82)`}>
      <circle r={42} fill={dead ? '#cfe2da' : '#f0d089'} stroke={INK} strokeWidth={4} />
      <circle r={36} fill="none" stroke={INK} strokeWidth={1.6} />
      <g transform="translate(-6 -2) scale(.72) translate(-50 -56)">
        <PlayerPortrait seat={to} avatar={people[to]} size={100} alive={!dead} bare face={<Raw m={faceArt(dead ? 'dead' : scene === 'guard' || scene === 'elder' || scene === 'turn' ? 'scared' : 'kind', 0)} />} />
      </g>
      <g transform="translate(-46 -4)">
        <circle r={17} fill={scene === 'guard' || scene === 'heal' ? '#2e4a7d' : SON} stroke={INK} strokeWidth={2.6} />
        <Raw m={badge[scene] ?? ''} />
      </g>
    </g>
    <NameTag x={mid ? 188 : 348} y={mid ? 82 : 72} name={people[to].name} role={roles[to]} max={10} />
    </>
  );
}

/** One print of the scroll, 400 x 300, with its title carved into the top left corner. */
export function StoryArt({ art, inset, seats, people, title, label }: { art: StoryScene; inset?: StoryScene; seats?: number[]; people: StoryPerson[]; title: string; label: string }) {
  const verdict = art.scene.startsWith('end_');
  const size = verdict ? 32 : 19;
  const max = verdict ? 360 : 230;
  const natural = [...title].length * size * 0.56 + (verdict ? 36 : 24);
  const w = Math.min(max, natural);
  const h = verdict ? 46 : 32;
  const x = verdict ? 200 - w / 2 : 15;
  return (
    <svg viewBox={`0 0 ${ART_W} ${ART_H}`} data-story-art={art.scene} role="img" aria-label={label} className="block w-full h-auto">
      <g stroke={INK} strokeWidth={0} strokeLinecap="round" strokeLinejoin="round">
        <Composition art={art} people={people} seats={seats} />
        {inset && <Inset art={inset} people={people} mid={art.scene === 'shot'} />}
        <Raw m={FINISH} />
        <rect x={x} y={14} width={w} height={h} fill={SON} stroke={INK} strokeWidth={3} />
        <rect x={x + 4} y={18} width={w - 8} height={h - 8} fill="none" stroke={verdict ? HOE : IVORY} strokeWidth={verdict ? 2 : 1.2} />
        <text x={x + w / 2} y={verdict ? 48 : 37} textAnchor="middle" fontFamily={TITLE_FONT} fontSize={size} fill={IVORY} stroke="none" textLength={natural > max ? w - 24 : undefined} lengthAdjust="spacingAndGlyphs">
          {title}
        </text>
      </g>
    </svg>
  );
}
