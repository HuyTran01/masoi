// The wooden puppets, backdrops and props of the story prints. Pure SVG with presentation attributes only, so
// the same markup can be serialised into the saved picture. ANTI-LEAK: only ever rendered at game_over.
import React from 'react';
import { PlayerPortrait, portraitSkin } from '../PlayerPortrait';
import { emblemMarkup } from '../art/emblems.ts';
import {
  arm, band, carve, circle, cloud, comb, fill, hatch, HOE, INK, IVORY, lens, line, OUT, part, PAPER, rays, shape, SKIN, SON, type Pt,
} from '../art/kit.ts';
import { GOURD } from '../art/scenes/witch.ts';
import { JADE, lacquer, mixHex, puppetCosmetics, type PuppetCosmetics } from '../village3d/puppet/puppetSpec';
import { cleanName, type StoryScene } from '../../game/matchStory';
import type { RoleId } from '../../types/game';

export interface StoryPerson extends PuppetCosmetics {
  name: string;
  /** Role as dealt, in the viewer's language (cast page). */
  roleName: string;
  /** False: did not live to see the end. */
  alive?: boolean;
  /** The village elder keeps his beard in every print. */
  beard?: boolean;
}

export const ART_W = 400;
export const ART_H = 300;
export const TITLE_FONT = "'Protest Strike', 'Be Vietnam Pro', sans-serif";
export const BODY_FONT = "'Be Vietnam Pro', sans-serif";

export const LEAF = '#3f7a4e';
export const LEAF_LO = '#23503a';
export const NIGHT = '#27434f';
export const NIGHT_CUT = '#4f7480';
export const PINK = '#d9786a';
export const WOOD = '#8a5a2a';
export const FUR = '#3a2b33';

export const Raw = ({ m }: { m: string }) => <g dangerouslySetInnerHTML={{ __html: m }} />;
export const at = (x: number, y: number, s = 1, rot = 0) => `translate(${x} ${y}) rotate(${rot}) scale(${s})`;

// ---------------------------------------------------------------- backdrops

export const tufts = (y: number, col: string) =>
  Array.from({ length: 9 }, (_, i) => {
    const x = 26 + i * 44 + ((i * 13) % 17);
    return fill(lens(x, y, 16, -122, 3) + lens(x + 4, y, 20, -92, 3.4) + lens(x + 9, y, 15, -58, 3), col);
  }).join('');

/** A moon has no rays (that reads as a sun): a pale halo ring, craters and one wisp of cloud across it. */
export const moonDisc = (x: number, y: number, r: number, red = false) =>
  `<circle cx="${x}" cy="${y}" r="${r + 9}" fill="none" stroke="${red ? '#e2552c' : IVORY}" stroke-width="3" opacity=".6"/>` +
  circle(x, y, r, red ? '#c4331d' : IVORY, 3) +
  circle(x - r * 0.3, y - r * 0.15, r * 0.17, red ? '#96201a' : '#e4cf98') +
  circle(x + r * 0.3, y + r * 0.3, r * 0.22, red ? '#96201a' : '#e4cf98') +
  circle(x + r * 0.2, y - r * 0.45, r * 0.09, red ? '#96201a' : '#e4cf98') +
  part(`M${x - r * 1.7} ${y + r * 0.55}q${r * 0.6}-${r * 0.35} ${r * 1.3}-${r * 0.1}q${r * 0.7} ${r * 0.3} ${r * 1.5}-${r * 0.05}q-${r * 0.4} ${r * 0.45}-${r * 1.4} ${r * 0.35}q-${r * 0.8}-${r * 0.1}-${r * 1.4}-${r * 0.2}Z`, NIGHT_CUT, 1.8);

export const sunDisc = (x: number, y: number, r: number) =>
  rays(x, y, r + 4, 24, SON, 12, 24, 4) + circle(x, y, r, HOE, 3) + circle(x, y, r * 0.55, SON, 2);

/** Curved tile roof of the village dinh, `w` wide, ridge at (x, y). */
export const roof = (x: number, y: number, w: number, col = SON) => {
  const h = w * 0.2;
  return (
    part(`M${x + w * 0.1} ${y + h}H${x + w * 0.9}V${y + h * 2.7}H${x + w * 0.1}Z`, WOOD, 2.4) +
    part(`M${x + w * 0.18} ${y + h}h${w * 0.07}V${y + h * 2.7}h${-w * 0.07}ZM${x + w * 0.46} ${y + h * 1.4}h${w * 0.08}V${y + h * 2.7}h${-w * 0.08}ZM${x + w * 0.75} ${y + h}h${w * 0.07}V${y + h * 2.7}h${-w * 0.07}Z`, INK, 0) +
    shape(`M${x - w * 0.06} ${y + h * 0.55}Q${x + w * 0.12} ${y + h * 0.9} ${x + w * 0.22} ${y}H${x + w * 0.78}Q${x + w * 0.88} ${y + h * 0.9} ${x + w * 1.06} ${y + h * 0.55}Q${x + w * 0.96} ${y + h * 1.25} ${x + w * 0.9} ${y + h * 1.2}H${x + w * 0.1}Q${x + w * 0.04} ${y + h * 1.25} ${x - w * 0.06} ${y + h * 0.55}Z`, col) +
    hatch(comb([x + w * 0.24, y + h * 0.25], [x + w * 0.76, y + h * 0.25], 9, h * 0.75, 98, 82), IVORY)
  );
};

export const bamboo = (x: number, y: number, h: number) =>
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

export const lotus = (x: number, y: number, s = 1) =>
  part(`M${x - 22 * s} ${y}q${22 * s} ${14 * s} ${44 * s} 0q${-22 * s} ${-9 * s} ${-44 * s} 0Z`, LEAF, 2.4) +
  [-58, -90, -122].map((a) => part(lens(x, y - 2, 24 * s, a, 9 * s), PINK, 2)).join('');

/** The village banyan: split trunk, hanging roots, clumps of leaves. Foot at (x, y). */
export const banyan = (x: number, y: number, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})">` +
  part('M-20 0Q-10-40-16-80L-34-100L-20-106L-4-88L2-118L14-116L10-84L30-104L40-94L16-70Q10-40 22 0L8-2Q4-30 0-2Z', '#7a5230', 2.6) +
  line('M-32-98q-4 40 2 70M-24-100q4 30-2 52M30-100q6 34 0 64M38-94q-3 22 2 40', 2) +
  [[-44, -112, 30], [-10, -132, 36], [30, -122, 32], [52, -100, 22], [-58, -92, 20]].map(([cx, cy, r]) => circle(cx, cy, r, LEAF, 2.6) + line(`M${cx - r * 0.5} ${cy}q${r * 0.2}-${r * 0.4} ${r * 0.5}-${r * 0.1}q${r * 0.2}-${r * 0.4} ${r * 0.5} 0`, 1.8, IVORY)).join('') +
  '</g>';

/** The village well: brick ring under a little roof. Foot at (x, y). */
export const well = (x: number, y: number, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})">` +
  band('M-28-28V-68M28-28V-68', WOOD, 5) +
  part('M-44-64L0-90L44-64L36-60H-36Z', SON, 2.6) +
  part('M-34-30Q0-42 34-30V0Q0 12-34 0Z', '#b9a184', 2.6) +
  part('M-34-30Q0-18 34-30Q0-42-34-30Z', '#3a4a50', 2.4) +
  line('M-34-12Q0 0 34-12M-16-19v12M16-19v12M0-4v12M-24-1v-9M22-1v-9', 1.8) +
  '</g>';

export type Sky = 'night' | 'day' | 'gold';

/** The night is a band of indigo cloud across the top of the sheet; the paper stays paper, as in a real print. */
export const NIGHT_BAND =
  'M0 0H400V100Q384 122 358 106Q342 132 312 112Q290 134 262 110Q242 130 214 112Q190 134 160 110Q140 130 112 108Q92 128 64 108Q46 130 22 110Q10 122 0 112Z';

export function backdrop(sky: Sky, opts: { moon?: Pt | false; redMoon?: boolean; sun?: Pt | false; ground?: boolean; clouds?: boolean } = {}): string {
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
export const grain = fill(Array.from({ length: 12 }, (_, i) => lens(14 + ((i * 89) % 320), 120 + ((i * 47) % 160), 44 + (i % 5) * 9, (i % 3) - 1, 0.9)).join(''), '#5a3a1e', ' opacity=".12"');

/** Ink specks and shell flecks, then the hand-cut double frame. */
export const specks = (n: number, seed: number) => {
  // Seeded, so every render is the same, and scattered, so no dotted streaks appear.
  let s = seed;
  const rnd = (max: number) => (s = (s * 16807) % 2147483647) % max;
  return Array.from({ length: n }, () => `M${8 + rnd(384)} ${8 + rnd(284)}h${1 + rnd(2)}v${1 + rnd(2)}h-1z`).join('');
};
export const FINISH =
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
export type Arm = [Pt, Pt];
export const A = {
  down: [[34, 54], [30, 70]],
  up: [[44, 22], [46, -6]],
  out: [[42, 50], [60, 40]],
  fall: [[44, 24], [58, 4]],
  hold: [[36, 58], [16, 50]],
  pour: [[42, 34], [62, 26]],
  aim: [[42, 32], [58, 20]],
  brace: [[14, 58], [46, 40]],
} satisfies Record<string, Arm>;
export type Pose = 'down' | 'up' | 'cheer' | 'out' | 'outL' | 'fall' | 'hold';
export const POSES: Record<Pose, [keyof typeof A, keyof typeof A]> = {
  down: ['down', 'down'], up: ['down', 'up'], cheer: ['up', 'up'], out: ['down', 'out'], outL: ['out', 'down'], fall: ['fall', 'fall'], hold: ['hold', 'hold'],
};

/** Where the hand of an arm ends up, in the figure's own units. Held objects are drawn there. */
export const handAt = (side: 1 | -1, [e, w]: Arm): Pt => {
  const len = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1;
  return [side * (w[0] + ((w[0] - e[0]) * 11) / len), w[1] + ((w[1] - e[1]) * 11) / len];
};

/** Sleeve, then the object, then the hand closed over it, then the sleeve mouth over the wrist: one piece. */
export function limb(side: 1 | -1, arm_: Arm, col: string, held?: (hand: Pt) => string, skin: string = SKIN): string {
  const [e, w] = arm_.map(([x, y]): Pt => [x * side, y]);
  const a = arm([17 * side, 32], e, w, { col, carve: mixHex(col, IVORY, 0.45), w: [12, 10, 11] });
  const hand = handAt(side, arm_);
  return a.sleeve + (held ? held(hand) : '') + circle(hand[0], hand[1], 8.5, skin, 2.6) + a.cuff;
}

export type Mood = 'kind' | 'scared' | 'angry' | 'dead' | 'sad' | 'smug';

/** Four faces, enough to tell the story; `gaze` turns the pupils toward the other one in the picture. */
export function faceArt(mood: Mood, gaze: number): string {
  const eyes = [-10, 10];
  const g = gaze * 2.6;
  if (mood === 'sad') return line('M-16-18l12 5M16-18l-12 5M-15-8q5 4 11 0M4-8q5 4 11 0', 2.6) + line('M-8 15q8-8 16 0', 3, '#7d1a12') + part('M12 0q5 7 0 10q-5-3 0-10Z', '#bfe0ee', 1.6);
  if (mood === 'smug')
    return (
      line('M-17-17q7-1 13 2M4-20q7-4 13 1', 2.8) +
      eyes.map((x) => part(`M${x - 7}-9h14q-7 9-14 0Z`, IVORY, 2) + circle(x + 2.4, -7, 2.6, INK)).join('') +
      part('M-15 6Q0 11 16 1Q11 21-3 19Q-13 16-15 6Z', '#7d1a12', 2.6) +
      line('M-11 9.5Q0 12 12 5.5', 4, IVORY)
    );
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

export interface FigureProps {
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
  /** A werewolf showing itself. */
  wolf?: boolean;
  /** Hanging in the air: the legs swing loose. */
  dangle?: boolean;
}

/** Blues and violets are pulled towards the earth pigments of the prints. */
export const mute = (hex: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return b > r * 1.05 && b > g ? mixHex(hex, '#8a6a45', 0.4) : hex;
};

/** The same colour as the face in the portrait, ghosts washed towards jade like it. */
export const handSkin = (seat: number, dead = false) => (dead ? mixHex(mute(portraitSkin(seat)), JADE, 0.3) : mute(portraitSkin(seat)));

/** Head and shoulders of one player, centred on the face: the same hat and beard wherever they appear. */
export function Bust({ p, seat, mood, gaze = 0, dead = false, wolf }: { p: StoryPerson; seat: number; mood?: Mood; gaze?: number; dead?: boolean; wolf?: boolean }) {
  return (
    // data-seat: a test reads who is in a print straight from its markup.
    <g data-seat={seat}>
      {wolf && <Raw m={EARS} />}
      <g transform="translate(-50 -62)">
        <PlayerPortrait seat={seat} avatar={p} size={100} alive={!dead} bare tone={mute} face={<Raw m={faceArt(mood ?? (dead ? 'dead' : 'kind'), gaze)} />} />
      </g>
      {p.beard && <Raw m={BEARD} />}
    </g>
  );
}

/** A wooden puppet with the player's own face, hat and robe colour. Feet at (x, y); about 160 tall at s = 1. */
export function Figure({ p, seat, x, y, s = 1, tilt = 0, pose = 'down', arms, holds, dead = false, mood, gaze = 0, role, tag = true, tagY, head, dangle, wolf }: FigureProps) {
  const cloak = mixHex(mute(lacquer(puppetCosmetics(seat, p).cloakColor)), '#7a5a30', 0.18);
  const robe = dead ? mixHex(cloak, '#93c4ad', 0.45) : cloak;
  const skin = handSkin(seat, dead);
  const [l, r] = arms ?? POSES[pose];
  return (
    <>
      <g transform={`${at(x, y, s, tilt)} translate(0 -99)`}>
        <Raw
          m={
            (dangle
              ? part('M-15 82q-8 16-4 30l9 1q-4-13 4-29ZM8 82q10 13 7 29l-9 1q4-14-7-28Z', INK, 2) + part('M-20 108q0 18 10 17l2-15ZM17 107q2 17-9 18l-2-15Z', WOOD, 2.4)
              : part('M-17 80H-5V95H-17ZM5 80H17V95H5Z', INK, 2) + part('M-21 92H-3Q-1 101-10 101H-23ZM3 92H21L23 101H10Q1 101 3 92Z', WOOD, 2.4)) +
            shape('M-23 30Q-30 58-34 84Q0 93 34 84Q30 58 23 30Z', robe) +
            hatch(comb([-22, 66], [22, 66], 5, 18, 98, 82), mixHex(robe, IVORY, 0.45)) +
            band('M-27 56Q0 63 27 56', HOE, 5)
          }
        />
        <Bust p={p} seat={seat} mood={mood} gaze={gaze} dead={dead} wolf={wolf} />
        <Raw m={limb(-1, A[l], robe, holds?.[0], skin) + limb(1, A[r], robe, holds?.[1], skin)} />
        {head && <Raw m={head} />}
      </g>
      {tag && <NameTag x={x} y={tagY ?? Math.min(266, y + 4)} name={p.name} role={role} />}
    </>
  );
}

const size = (s: string) => [...s].length;
const same = (s: string) => s.normalize('NFC').toLowerCase();
// The captions keep "(Bot)"; a tag has no room for it.
const bare = (name: string) => cleanName(name).replace(/\s*\(Bot\)$/, '');
/** A table with two of one name calls them "số 3 An" (calledName): the tag keeps the number as "#3". */
const SEATED = /^(?:số|seat) (\d+) (.+)$/;

/** The last whole words that fit: people here are called by the end of their name. */
const lastWords = (words: string[], n: number) => {
  for (let i = 0; i < words.length; i++) {
    const t = words.slice(i).join(' ');
    if (size(t) <= n) return t;
  }
  return null;
};
const initials = (words: string[], k: number) => words.slice(0, k).map((w) => `${[...w][0]}.`).join('');

/** A shortening: `k` leading words kept as initials, then `end`, whole words from the back. */
function* shortenings(words: string[], n: number): Generator<{ k: number; end: string }> {
  const plain = lastWords(words, n);
  // A number alone ("14" for "Player 14") is not a name.
  if (plain && /\p{L}/u.test(plain)) yield { k: 0, end: plain };
  const rest = words.length > 1 ? lastWords(words.slice(1), n - 3) : null;
  if (rest) yield { k: 1, end: rest };
  for (let k = 2; k < words.length; k++) {
    const end = lastWords(words.slice(k), n - 2 * k - 1);
    if (end) yield { k, end };
  }
}

/** A name on a tag of `n` letters, told apart from everyone else at the table (`cast`). */
export function shortName(name: string, n: number, cast: readonly string[] = []): string {
  const full = bare(name);
  if (size(full) <= n) return full;
  const seated = SEATED.exec(full);
  if (seated) return `#${seated[1]} ${shortName(seated[2], n - seated[1].length - 2, cast)}`;
  const words = full.split(/\s+/);
  const others = cast.map((o) => bare(o).replace(SEATED, '$2')).filter((o) => same(o) !== same(full));
  for (const { k, end } of shortenings(words, n)) {
    // Taken when somebody else could be called the same: their name ends that way, after the same initials.
    const taken = others.some((o) => ` ${same(o)}`.endsWith(` ${same(end)}`) && same(initials(o.split(/\s+/), k)) === same(initials(words, k)));
    if (!taken) return k ? `${initials(words, k)} ${end}` : end;
  }
  // One word too long for the tag: cut in the middle, so two that end differently stay apart.
  const c = [...full];
  const tail = Math.floor((n - 1) / 3);
  return `${c.slice(0, n - 1 - tail).join('')}…${c.slice(-tail).join('')}`;
}

/** Every name in the match, so a tag can tell its own apart. */
export const CastNames = React.createContext<readonly string[]>([]);

export const TAG_H = 22;

export function NameTag({ x, y, name, role, max = 18, fit = 118 }: { x: number; y: number; name: string; role?: RoleId; max?: number; fit?: number }) {
  const text = shortName(name, max, React.useContext(CastNames));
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
export const swirl = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})">${line('M0 0c4-4 10 0 8 6c-2 7-13 7-16-1c-3-9 6-18 16-15c11 3 14 17 5 25', 3.4, HOE)}</g>`;

export const WOLF =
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
export const WOLF_SHADOW = WOLF.replace(/fill="(?!none)[^"]*"/g, `fill="${INK}"`).replace(/stroke="(?!none)[^"]*"/g, `stroke="${INK}"`);

export const Wolf = ({ x, y, s = 1, rot = 0, flip }: { x: number; y: number; s?: number; rot?: number; flip?: boolean }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${flip ? -s : s} ${s})`}>
    <Raw m={WOLF} />
  </g>
);

export const shieldArt =
  circle(0, 0, 46, '#e2ad45', OUT) +
  `<circle r="39" fill="none" stroke="#7a4a14" stroke-width="8" stroke-dasharray="2.4 6"/>` +
  circle(0, 0, 33, '#c47d24', 2.4) +
  circle(0, 0, 23, '#e2ad45', 2.4) +
  circle(0, 0, 12, SON, 2.4) +
  circle(-4, -5, 3, '#f5b59a');

export const gourdArt = (col: string, mark: string) => shape(GOURD, col) + line('M-11-59Q0-54 11-59', OUT, HOE) + fill(lens(-20, -36, 18, 96, 4), mark);

export const smoke = (x: number, y: number, s: number, col: string) =>
  `<g transform="${at(x, y, s)}">${line('M0 0c-18-6-14-28 4-28c12 0 14 14 4 18c-6 2-10-4-6-8M6-28c-14-12 0-34 16-26c12 8 4 22-6 18M-4-2c-24 6-34-20-16-26', 4.5, col)}</g>`;

export const thread = (d: string) => band(d, SON, 3);
export const HEART = 'M0 16C-22 0-24-18-12-20C-5-21 0-14 0-10C0-14 5-21 12-20C24-18 22 0 0 16Z';
/** A carved heart: a second cut inside the outline and three strokes of the knife. */
export const heart = (x: number, y: number, s: number, col: string = SON) =>
  `<g transform="${at(x, y, s)}">${shape(HEART, col)}<path d="${HEART}" transform="translate(0 -1) scale(.6)" fill="none" stroke="${IVORY}" stroke-width="3"/>${line('M-14-8l5 6M-11-13l7 8M12-13l3 6', 2, IVORY)}</g>`;

export const MIASMA = '#8a6f9a';

/** A carved death mask: knife-cut cheeks, hollow eyes, bared teeth. */
export const skull = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">` +
  shape('M-20-4C-22-30 22-30 20-4C20 5 13 6 12 11L9 19H-9L-12 11C-13 6-20 5-20-4Z', IVORY) +
  part('M-13-8q7-5 10 2q-5 8-10-2ZM13-8q-7-5-10 2q5 8 10-2Z', INK, 0) +
  part('M0 0l-4 7h8Z', INK, 0) +
  line('M-8 13h16M-5 11v6M0 11v6M5 11v6M-16-16q6-9 16-9M-17 0l6 4M17 0l-6 4', 2) +
  '</g>';

/** A vote slip in a fist. */
export const slip = ([x, y]: Pt) => part(`M${x - 9} ${y - 26}h18v28h-18Z`, IVORY, 2.4) + line(`M${x - 4} ${y - 20}v14M${x + 3} ${y - 20}v14`, 2) + circle(x, y - 3, 3.4, SON);

export const drum = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">` +
  part('M-34 34L-44 56M34 34L44 56', 'none', 7) +
  shape('M-36-36Q-54 0-36 36Q0 46 36 36Q54 0 36-36Q0-46-36-36Z', SON) +
  part('M-36-36Q0-22 36-36Q0-48-36-36Z', '#e9d3a0', 2.4) +
  [-24, -8, 8, 24].map((dx) => circle(dx, -23, 3, HOE, 1.6) + circle(dx, 30, 3, HOE, 1.6)).join('') +
  circle(0, 6, 13, HOE, 2.4) +
  '</g>';

/** Where a figure's hand or head lands on the sheet, from portrait units. */
export const spot = (x: number, y: number, s: number, px: number, py: number): Pt => [x + px * s, y + (py - 99) * s];

export const bar = (x: number, y: number) => band(`M${x - 62} ${y}h124`, WOOD, 7) + band(`M${x} ${y - 12}v24`, WOOD, 6);

/** A point of a tilted figure on the sheet. */
export const spotTilt = (x: number, y: number, s: number, tilt: number, [px, py]: Pt): Pt => {
  const [c, k] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  return [x + s * (c * px - k * (py - 99)), y + s * (k * px + c * (py - 99))];
};

export const burst = (x: number, y: number, r: number, col: string = HOE) => rays(x, y, r, 10, col, r, r * 1.8, 4) + circle(x, y, r * 0.8, IVORY, 2.4);

/** A wolf's mane with the ears rising out of it, one silhouette. Drawn behind the head: it grows from the hair. */
export const EARS =
  part('M-30-26L-58-62L-34-40L-24-38L-30-26L-48-30L-42-16L-56-12L-44-2L-58 8L-43 14L-52 28L-32 24L-28 38L-16 24H16L28 38L32 24L52 28L43 14L58 8L44-2L56-12L42-16L48-30L30-26L24-38L34-40L58-62L30-26Z', FUR, 2.6) +
  fill('M-52-55L-35-38L-31-31ZM52-55L35-38L31-31Z', PINK);
export const CLAWS = line('M-18-18q14 16 20 36M-4-22q14 16 20 38M10-22q12 14 16 32', 5, '#c4331d');
/** The robe colour a puppet wears, for cloth drawn outside `Figure` (a quilt). */
export const robeColor = (p: StoryPerson, seat: number) => mixHex(mute(lacquer(puppetCosmetics(seat, p).cloakColor)), '#7a5a30', 0.18);
/** A wolf sitting with its head thrown back, howling. Base at (0, 0), 210 tall. */
export const HOWL =
  shape('M-44-6C-92 2-122-28-108-72C-98-48-80-38-54-40Z', FUR) +
  shape('M-62-30C-68-76-36-100-10-108C2-128 6-140 14-152L6-190L34-164C40-170 46-174 50-180L80-214L92-202L70-172L93-187L98-179L70-155C60-136 58-124 56-110C62-86 54-70 48-56L52-8L70 0H28L26-52C18-40 8-36-2-34C12-22 12-8 8 0H-40C-54-6-62-16-62-30Z', FUR) +
  part('M70-172L93-187L98-179L70-155Q64-164 70-172Z', '#8d1c14', 2) +
  part('M78-177l6 0-3 6ZM82-163l-1-7 7 3Z', IVORY, 1.2) +
  part('M80-214q10-6 14 2t-2 10Z', INK, 2) +
  line('M42-164q9-9 18-8', 4, '#e2331d') +
  line('M-10-108q4 22-8 40M8-132q14 20 6 46M24-146q18 18 14 40M-40-84q2 22-8 36', 2.4, '#8d7f98');
export const BEARD = shape('M-24 12Q-30 44 -8 58Q0 66 8 58Q30 44 24 12Q12 26 0 18Q-12 26-24 12Z', '#f4efe2') + line('M-10 34q-2 10 2 18M8 34q2 10-2 18M0 30v22', 1.6);


/** A village stele with a sun seal, incense on both sides: how the fallen are remembered. */
export const stele =
  part('M-42 40V-18Q-42-44-22-48Q-12-60 0-60T22-48Q42-44 42-18V40Z', '#b9b4a6', 3) +
  line('M-35 34V-18Q-34-38-18-42Q-8-52 0-52T18-42Q34-38 35-18V34', 1.6) +
  circle(0, -46, 5, SON, 2) +
  part('M-50 40H50V50H-50Z', '#948f82', 2.6) +
  [-56, 56].map((dx) => line(`M${dx} 48V18`, 2.6, WOOD) + circle(dx, 16, 3, SON) + line(`M${dx} 10q-7-8 0-15t0-15`, 2, IVORY)).join('');

export const isBeast = (role: RoleId) => role === 'werewolf' || role === 'wolf_pup';

