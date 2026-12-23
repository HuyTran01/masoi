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
}

export const ART_W = 400;
export const ART_H = 300;
export const TITLE_FONT = "'Protest Strike', 'Be Vietnam Pro', sans-serif";
export const BODY_FONT = "'Be Vietnam Pro', sans-serif";

const LEAF = '#3f7a4e';
const LEAF_LO = '#23503a';
const NIGHT = '#27345f';
const NIGHT_CUT = '#4a5b92';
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

function backdrop(sky: Sky, opts: { moon?: Pt | false; redMoon?: boolean; sun?: Pt | false; ground?: boolean } = {}): string {
  const bg = sky === 'night' ? NIGHT : sky === 'gold' ? '#f0d089' : PAPER;
  let m = fill(`M0 0H${ART_W}V${ART_H}H0Z`, bg);
  if (sky === 'night') {
    m += carve(NIGHT_CUT, 7, 46, 250);
    m += [[40, 70], [96, 38], [190, 24], [300, 30], [356, 120], [28, 150]].map(([x, y]) => fill(lens(x - 5, y, 10, 0, 2.6) + lens(x, y - 5, 10, 90, 2.6), IVORY)).join('');
  }
  if (opts.moon !== false && sky === 'night') m += moonDisc(...(opts.moon ?? ([232, 62] as Pt)), 30, opts.redMoon);
  if (opts.sun !== false && sky !== 'night') m += sunDisc(...(opts.sun ?? ([232, 58] as Pt)), 24) + cloud(120, 76, 0.55, IVORY) + cloud(320, 120, 0.4, IVORY, -1);
  if (opts.ground !== false) {
    const g = sky === 'night' ? LEAF_LO : sky === 'gold' ? '#b4552f' : '#d8a54a';
    m += part('M0 252Q70 242 140 250T290 248T400 250V300H0Z', g, 3) + tufts(286, sky === 'night' ? LEAF : LEAF_LO);
  }
  return m;
}

/** Shell-paper flecks over everything, then the hand-cut double frame. */
const FINISH =
  fill(Array.from({ length: 90 }, (_, i) => `M${8 + ((i * 101 + 7) % 384)} ${8 + ((i * 157 + 23) % 284)}l${1 + (i % 3)}-1 1 ${1 + (i % 2)}-2 1z`).join(''), IVORY, ' opacity=".35"') +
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
  return a.sleeve + circle(w[0], w[1], 6.5, SKIN, 2.4) + a.cuff;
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
  /** Painted on the head (wolf ears...). */
  head?: string;
}

/** A wooden puppet with the player's own face, hat and robe colour. Feet at (x, y); about 160 tall at s = 1. */
function Figure({ p, seat, x, y, s = 1, tilt = 0, pose = 'down', dead, role, tag = true, head }: FigureProps) {
  const cloak = lacquer(puppetCosmetics(seat, p).cloakColor);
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
      {tag && <NameTag x={x} y={Math.min(268, y + 4)} name={p.name} role={role} />}
    </>
  );
}

const clip = (name: string, n: number) => {
  const c = [...cleanName(name)];
  return c.length > n ? `${c.slice(0, n - 1).join('')}…` : c.join('');
};

function NameTag({ x, y, name, role, max = 14 }: { x: number; y: number; name: string; role?: RoleId; max?: number }) {
  const text = clip(name, max);
  const w = Math.max(40, [...text].length * 7.6 + 12) + (role ? 20 : 0);
  const left = Math.max(12, Math.min(388 - w, x - w / 2));
  return (
    <g>
      <rect x={left} y={y} width={w} height={20} rx={2} fill={IVORY} stroke={INK} strokeWidth={2} />
      {role && <g transform={`translate(${left + 2} ${y + 1}) scale(.45)`} dangerouslySetInnerHTML={{ __html: emblemMarkup(role) }} />}
      <text x={left + (role ? 20 : 0) + (w - (role ? 20 : 0)) / 2} y={y + 14.5} textAnchor="middle" fontFamily={BODY_FONT} fontWeight={700} fontSize={12} fill={INK} stroke="none">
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

/** Snapped puppet strings hanging from a wooden control bar, ending in frayed curls. */
const cutStrings = (x: number, y: number) =>
  band(`M${x - 56} ${y}h112`, WOOD, 7) +
  band(`M${x} ${y - 14}v30`, WOOD, 6) +
  [-48, -18, 20, 50]
    .map((dx, i) => {
      const end = y + 40 + (i % 2) * 22;
      return line(`M${x + dx} ${y + 4}q${i % 2 ? 6 : -6} 24 ${i % 2 ? -2 : 3} ${end - y - 4}`, 2) + line(`M${x + dx + (i % 2 ? -2 : 3)} ${end}q-9 6-2 11M${x + dx + (i % 2 ? -2 : 3)} ${end}q9 4 4 12M${x + dx + (i % 2 ? -2 : 3)} ${end}v11`, 1.6);
    })
    .join('');

const drum = (x: number, y: number, s: number) =>
  `<g transform="${at(x, y, s)}">` +
  part('M-34 34L-44 56M34 34L44 56', 'none', 7) +
  shape('M-36-36Q-54 0-36 36Q0 46 36 36Q54 0 36-36Q0-46-36-36Z', SON) +
  part('M-36-36Q0-22 36-36Q0-48-36-36Z', '#e9d3a0', 2.4) +
  [-24, -8, 8, 24].map((dx) => circle(dx, -23, 3, HOE, 1.6) + circle(dx, 30, 3, HOE, 1.6)).join('') +
  circle(0, 6, 13, HOE, 2.4) +
  '</g>';

/** Heads of the voters along the ground, each with an arm raised. */
function Voters({ seats, people }: { seats: number[]; people: StoryPerson[] }) {
  const shown = seats.slice(0, 9);
  const step = Math.min(50, 372 / Math.max(1, shown.length));
  const x0 = 200 - (step * (shown.length - 1)) / 2;
  return (
    <>
      {shown.map((seat, i) => {
        const x = x0 + i * step;
        const cloak = lacquer(puppetCosmetics(seat, people[seat]).cloakColor);
        return (
          <g key={seat}>
            <g transform={`translate(${x} 262) scale(.56)`}>
              <Raw m={(() => { const a = arm([14, 34], [36, 14], [28, -24], { col: cloak, carve: IVORY, w: [10, 9, 8] }); return a.sleeve + circle(28, -26, 9, SKIN, 3) + a.cuff; })()} />
              <g transform="translate(-50 -62)">
                <PlayerPortrait seat={seat} avatar={people[seat]} size={100} bare />
              </g>
            </g>
          </g>
        );
      })}
      {seats.length > shown.length && (
        <text x={382} y={246} textAnchor="end" fontFamily={TITLE_FONT} fontSize={18} fill={INK} stroke="none">{`+${seats.length - shown.length}`}</text>
      )}
    </>
  );
}

// ---------------------------------------------------------------- compositions

function Composition({ art, people, seats }: { art: StoryScene; people: StoryPerson[]; seats?: number[] }) {
  const { scene, to, by, roles } = art;
  const F = ({ seat, ...rest }: Omit<FigureProps, 'p' | 'seat' | 'role'> & { seat?: number }) =>
    seat === undefined || seat < 0 || !people[seat] ? null : <Figure p={people[seat]} seat={seat} role={roles[seat]} {...rest} />;

  switch (scene) {
    case 'kill':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 66], redMoon: true }) + bamboo(356, 252, 120)} />
          <F seat={to} x={300} y={258} s={1.15} tilt={24} pose="fall" dead />
          <Wolf x={142} y={164} s={1.22} rot={10} />
          <Raw m={line('M22 118l52 16M16 152l44 6M26 186l48-6', 4, IVORY)} />
        </>
      );
    case 'guard':
      return (
        <>
          <Raw m={backdrop('night', { moon: [128, 60] }) + roof(250, 130, 110, '#7a3f2a')} />
          <Wolf x={82} y={130} s={0.82} rot={-28} />
          <F seat={to} x={330} y={256} s={0.82} />
          <F seat={by} x={214} y={262} s={1.2} pose="outL" />
          <Raw m={`<g transform="${at(172, 188)}">${shieldArt}</g>` + fill([200, 232, 160, 128].map((a) => lens(134, 152, 22, a, 4)).join(''), HOE)} />
        </>
      );
    case 'heal':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 58] }) + part('M150 240h220l14 22H136Z', '#c8975a', 3) + line('M170 250h180M160 257h200', 1.6)} />
          <Wolf x={44} y={158} s={0.5} flip rot={8} />
          <F seat={to} x={360} y={232} s={0.95} tilt={-78} tag={false} />
          <F seat={by} x={128} y={262} s={1.15} pose="out" />
          <Raw m={`<g transform="${at(212, 140, 0.62, 112)}">${gourdArt('#d8301f', '#ffb59a')}</g>` + fill([0, 1, 2, 3].map((i) => lens(248 + i * 12, 162 + i * i * 4 + i * 6, 16, 66, 6)).join(''), '#93c4ad') + line('M300 160v-20M290 150h20M330 182v-14M323 175h14', 4, '#93c4ad')} />
          {to !== undefined && people[to] && <NameTag x={300} y={268} name={people[to].name} role={roles[to]} />}
        </>
      );
    case 'turn':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 104], redMoon: true }) + circle(200, 120, 86, '#c4331d', 3) + circle(200, 120, 66, '#e2552c')} />
          <g opacity={0.96}>
            <Wolf x={140} y={142} s={1.3} rot={-30} />
          </g>
          <F seat={to} x={262} y={262} s={1.2} pose="cheer" head={part('M-28-34L-36-64L-12-44ZM28-34L36-64L12-44Z', FUR, 3) + fill(lens(-20, -12, 14, 0, 3.4) + lens(6, -12, 14, 0, 3.4), HOE)} />
        </>
      );
    case 'elder':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 60] }) + bamboo(344, 252, 150)} />
          <F seat={to} x={270} y={262} s={1.2} pose="outL" />
          <Raw m={band('M188 96L204 262', WOOD, 8) + circle(186, 90, 9, HOE, 3)} />
          <Wolf x={94} y={158} s={0.9} rot={-6} />
          <Raw m={fill([180, 225, 135].map((a) => lens(192, 140, 24, a + 90, 4.5)).join(''), HOE)} />
        </>
      );
    case 'poison':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 58] }) + smoke(330, 190, 1.5, '#8fbf6a') + smoke(290, 120, 1, '#8fbf6a')} />
          <F seat={by} x={86} y={262} s={1.15} pose="up" />
          <F seat={to} x={312} y={260} s={1.1} tilt={20} pose="fall" dead />
          <Raw m={line('M140 118Q190 70 236 104', 3, IVORY) + `<g transform="${at(246, 122, 0.55, 128)}">${gourdArt('#1d1820', '#8d7f98')}</g>` + smoke(222, 136, 0.9, '#8fbf6a')} />
        </>
      );
    case 'shot':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 56], redMoon: true })} />
          <F seat={by} x={84} y={262} s={1.08} tilt={-12} pose="out" dead />
          <F seat={to} x={318} y={260} s={1.08} tilt={24} pose="fall" dead />
          <Raw
            m={
              `<g transform="${at(152, 176, 1, -4)}">` +
              shape('M-50 4L-58 30Q-38 28-18 12L6 10V0L-18-2Q-36 0-50 4Z', '#6a3f18') +
              part('M0 0H62V9H0Z', '#4a4450', 3) +
              '</g>' +
              rays(228, 176, 10, 12, HOE, 16, 28, 5) +
              circle(228, 176, 10, IVORY, 2) +
              line('M244 176h40', 3, IVORY) +
              circle(290, 176, 5, INK)
            }
          />
        </>
      );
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
          <Raw m={thread('M178 188C192 224 210 224 224 188') + heart(200, 96, 1.7) + band('M128 120L268 68', IVORY, 4) + fill(lens(262, 70, 26, -20, 8), INK) + fill(lens(146, 114, 22, 130, 5) + lens(146, 114, 22, 190, 5), SON)} />
        </>
      );
    case 'seer':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: false }) +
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
      return (
        <>
          <Raw m={backdrop('day') + circle(116, 140, 78, '#d8a54a', OUT) + circle(116, 140, 66, '#cfe2da', 2.4) + band('M116 218v34M86 254h60', WOOD, 8)} />
          <g opacity={0.9}>
            <F seat={to} x={116} y={222} s={0.82} dead tag={false} />
          </g>
          <F seat={by} x={296} y={262} s={1.15} pose="outL" />
          <Raw m={line('M188 148q24-18 52 0', 5) + fill(lens(228, 134, 24, 40, 6), INK)} />
          {to !== undefined && people[to] && <NameTag x={116} y={266} name={people[to].name} />}
        </>
      );
    case 'lynch':
      return (
        <>
          <Raw m={backdrop('day', { sun: [330, 60] }) + part('M88 208H312L326 232H74Z', '#c8975a', 3) + part('M92 232h14v24H92ZM294 232h14v24h-14Z', WOOD, 3) + cutStrings(200, 58)} />
          <F seat={to} x={214} y={214} s={0.95} tilt={36} pose="fall" dead tag={false} />
          <Raw m={drum(46, 206, 0.62)} />
          <Voters seats={art.voters ?? []} people={people} />
          {to !== undefined && people[to] && <NameTag x={300} y={148} name={people[to].name} role={roles[to]} />}
        </>
      );
    case 'spared':
      return (
        <>
          <Raw m={backdrop('day') + drum(200, 186, 1.05) + fill([-150, -120, -60, -30].map((a) => lens(200 + Math.cos((a * Math.PI) / 180) * 70, 150 + Math.sin((a * Math.PI) / 180) * 60, 18, a, 4)).join(''), SON)} />
          <F seat={to} x={76} y={262} pose="out" />
          <F seat={by} x={324} y={262} pose="outL" />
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
      const ch = Math.min(120, 238 / rows);
      const s = Math.min(1, (ch - 20) / 82, cw / 84);
      return (
        <>
          <Raw m={backdrop(night ? 'night' : 'gold', { ground: false, moon: false, sun: false }) + (list.length ? '' : moonDisc(200, 120, 46) + roof(110, 170, 180))} />
          {list.map((seat, i) => {
            const row = Math.floor(i / cols);
            const inRow = Math.min(cols, list.length - row * cols);
            const x = 200 - (cw * (inRow - 1)) / 2 + (i % cols) * cw;
            const y = 48 + row * ch + (238 - rows * ch) / 2;
            const p = people[seat];
            return (
              <g key={seat}>
                <g transform={`translate(${x} ${y + 46 * s}) scale(${s})`}>
                  {night && <Raw m={part('M-44 46V-18Q-44-58 0-58T44-18V46Z', '#b9b4a6', 3)} />}
                  <g transform="translate(-50 -62)">
                    <PlayerPortrait seat={seat} avatar={p} size={100} alive={!night} />
                  </g>
                </g>
                <NameTag x={x} y={y + (ch - 22)} name={p.name} role={roles[seat]} max={Math.max(6, Math.floor((cw - 26) / 7.6))} />
              </g>
            );
          })}
        </>
      );
    }
    case 'end_villagers': {
      const list = (seats ?? []).slice(0, 4);
      return (
        <>
          <Raw m={backdrop('gold', { sun: [200, 70] }) + [44, 356].map((x) => band(`M${x} 250V96`, WOOD, 5) + part(`M${x} 98h${x < 200 ? 46 : -46}l${x < 200 ? -14 : 14} 18 ${x < 200 ? 14 : -14} 18h${x < 200 ? -46 : 46}Z`, SON, 3)).join('')} />
          <Wolf x={326} y={112} s={0.34} rot={-14} />
          {list.map((seat, i) => (
            <F key={seat} seat={seat} x={200 + (i - (list.length - 1) / 2) * 92} y={262 - (i % 2) * 8} s={0.9} pose={i % 2 ? 'up' : 'cheer'} tilt={i % 2 ? 5 : -5} />
          ))}
          <Raw m={drum(200, 112, 0.42)} />
        </>
      );
    }
    case 'end_werewolves': {
      const list = (seats ?? []).slice(0, 4);
      return (
        <>
          <Raw m={backdrop('night', { moon: [116, 80], redMoon: true }) + circle(116, 80, 56, '#c4331d', 3) + circle(112, 76, 40, '#e2552c') + roof(206, 116, 150)} />
          <Wolf x={272} y={90} s={0.62} rot={-34} />
          {list.map((seat, i) => (
            <F key={seat} seat={seat} x={200 + (i - (list.length - 1) / 2) * 92} y={262} s={0.82} head={part('M-28-34L-36-64L-12-44ZM28-34L36-64L12-44Z', FUR, 3)} />
          ))}
        </>
      );
    }
    case 'end_lovers': {
      const [a, b] = seats ?? [];
      return (
        <>
          <Raw m={backdrop('gold', { sun: [200, 64], ground: false })} />
          <F seat={a} x={146} y={232} s={0.95} pose="out" tag={false} />
          <F seat={b} x={254} y={232} s={0.95} pose="outL" tag={false} />
          <Raw
            m={
              thread('M196 176q4 26 10 0') +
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
      return (
        <>
          <Raw m={backdrop('gold', { sun: [330, 60] }) + cutStrings(200, 46) + line('M90 250q14-22 30-6M280 244q18-20 30 0', 4)} />
          <F seat={seats?.[0]} x={200} y={244} s={1.3} pose="cheer" tilt={-8} />
          <Raw m={line('M96 130l22 10M90 160h24M304 130l-22 10M310 160h-24', 5, SON)} />
        </>
      );
    case 'end_draw':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: [200, 66] }) +
              roof(108, 140, 184, '#4a3a44') +
              // dead fire and falling leaves
              band('M164 262l72-12M236 262l-72-12', WOOD, 7) +
              smoke(200, 240, 0.9, '#b9b4a6') +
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
    kill: `<g transform="translate(-4 4) scale(.34)">${WOLF}</g>`,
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
    lynch: `<g transform="translate(0 -4) scale(.3)">${cutStrings(0, 0)}</g>`,
  };
  return (
    <g transform="translate(346 66)">
      <circle r={42} fill={dead ? '#cfe2da' : '#f0d089'} stroke={INK} strokeWidth={4} />
      <circle r={36} fill="none" stroke={INK} strokeWidth={1.6} />
      <g transform="translate(-6 -2) scale(.72) translate(-50 -56)">
        <PlayerPortrait seat={to} avatar={people[to]} size={100} alive={!dead} bare />
      </g>
      <g transform="translate(24 24)">
        <circle r={17} fill={scene === 'guard' || scene === 'heal' ? '#2e4a7d' : SON} stroke={INK} strokeWidth={2.6} />
        <Raw m={badge[scene] ?? ''} />
      </g>
      <NameTag x={-2} y={44} name={people[to].name} role={roles[to]} max={10} />
    </g>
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
