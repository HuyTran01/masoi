// The sheet the scholar hands over: the brushed word on red paper, the old scholar and the player's own puppet,
// then whose it is and the one thing they did. Drawn like the story prints, portrait 4:5.
import React from 'react';
import { PlayerPortrait } from '../PlayerPortrait';
import { band, circle, fill, HOE, INK, IVORY, line, part, PAPER, shape, SON, type Pt } from '../art/kit.ts';
import {
  A, at, BEARD, BODY_FONT, faceArt, handSkin, limb, mute, Raw, robeColor, TITLE_FONT, WOOD, type Arm, type StoryPerson,
} from './puppet';
import type { Gift, Mood } from './giftWord';
import { mixHex } from '../village3d/puppet/puppetSpec';

export const WORD_FONT = "'Splash', 'Protest Strike', cursive";
export const PRINT_W = 400;
export const PRINT_H = 500;

/** Width and ink box of a line of text, anchored at its middle on the baseline. The default is an estimate. */
export type Measure = (text: string, size: number, font: string, weight?: number) => { width: number; left: number; right: number; up: number; down: number };
const estimate: Measure = (text, size) => {
  const width = [...text].length * size * 0.56;
  return { width, left: width / 2, right: width / 2, up: size, down: size * 0.3 };
};

export function wrap(text: string, max: number, size: number, measure: Measure): string[] {
  const lines: string[] = [];
  let line_ = '';
  for (const word of text.split(' ')) {
    const next = line_ ? `${line_} ${word}` : word;
    if (line_ && measure(next, size, BODY_FONT, 600).width > max) {
      lines.push(line_);
      line_ = word;
    } else line_ = next;
  }
  lines.push(line_);
  return lines;
}

// ---------------------------------------------------------------- the two puppets

const MOUTH = '#7d1a12';
const blush = `<g opacity=".55">${circle(-18, 3, 4.6, '#d9786a')}${circle(18, 3, 4.6, '#d9786a')}</g>`;
const HAPPY =
  line('M-18-19q8-6 14 0M4-19q6-6 14 0', 2.4) + line('M-17-8q7-9 14 0M3-8q7-9 14 0', 3.4) + blush +
  part('M-15 3Q0 7 15 3Q13 24 0 24Q-13 24-15 3Z', MOUTH, 2.6) + fill('M-11 5.5Q0 8 11 5.5L10 10Q0 12-10 10Z', IVORY);
const SLEEP =
  line('M-17-9q7 7 14 0M3-9q7 7 14 0', 3) + line('M-17-18q7-3 13 0M4-18q6-3 13 0', 2) + blush +
  `<ellipse cx="0" cy="13" rx="4.6" ry="5.4" fill="${MOUTH}" stroke-width="2"/>`;
const faceFor = (mood: Mood) => (mood === 'happy' ? HAPPY : mood === 'sleepy' ? SLEEP : faceArt(mood, -1));

/** The scholar's wound turban and white brows, over the seat's long hair. */
const TURBAN =
  part('M-31-14Q-35-46 0-47Q35-46 31-14Q16-29 0-24Q-16-29-31-14Z', '#23303f', 2.8) +
  line('M-28-28Q0-42 28-28M-22-39Q0-50 22-39M-12-27l12-7 12 7', 1.8, '#5d7f8c') +
  line('M-19-16q8-6 15 0M4-16q7-6 15 0', 4.6, '#f4efe2');
const SCHOLAR_FACE = line('M-17-7q7-7 14 0M3-7q7-7 14 0', 3) + line('M-9 9q9 6 18 0', 3, MOUTH) + blush;
/** The scholar has no seat at the table: a fixed look (long hair), in a black gown. */
const SCHOLAR_SEAT = 3;

const Head = ({ p, seat, face }: { p: StoryPerson; seat: number; face: string }) => (
  <g transform="translate(-50 -62)">
    <PlayerPortrait seat={seat} avatar={p} size={100} bare tone={mute} face={<Raw m={face} />} />
  </g>
);

/** Cross-legged on the mat, brush raised over the sheet he has just written. Hem at (x, y). */
function Scholar({ x, y, s }: { x: number; y: number; s: number }) {
  const p: StoryPerson = { name: '', roleName: '', hat: 'none', cloakColor: 0x2a1c22 };
  const robe = robeColor(p, SCHOLAR_SEAT);
  const skin = handSkin(SCHOLAR_SEAT);
  const fold = mixHex(robe, IVORY, 0.5);
  const paint: Arm = [[54, 48], [62, 34]];
  const brush = ([hx, hy]: Pt) =>
    band(`M${hx} ${hy - 46}V${hy + 14}`, '#d8b25a', 7) + circle(hx, hy - 48, 4.5, SON, 2) + part(`M${hx - 6} ${hy + 13}h12v7h-12Z`, SON, 2) +
    part(`M${hx - 7} ${hy + 20}h14q5 12-7 30q-12-18-7-30Z`, '#f4efe2', 2.4) + part(`M${hx - 6} ${hy + 34}q6 5 12 0q-1 9-6 16q-5-7-6-16Z`, INK, 1.6);
  return (
    <g transform={`${at(x, y, s)} translate(0 -92)`} data-scholar="">
      <Raw m={
        shape('M-23 30Q-30 56-32 80Q0 88 32 80Q30 56 23 30Z', robe) + band('M-27 56Q0 63 27 56', HOE, 5) +
        shape('M-62 90Q-60 68-32 72Q-8 78 8 92Q-20 102-46 100Q-62 98-62 90Z', robe) +
        shape('M62 90Q60 68 32 72Q8 78-8 92Q20 102 46 100Q62 98 62 90Z', robe) +
        line('M-48 82q18 0 34 12M48 82q-18 0-34 12M-54 90q14 0 24 6M54 90q-14 0-24 6', 2.2, fold)
      } />
      <Head p={p} seat={SCHOLAR_SEAT} face={SCHOLAR_FACE} />
      <Raw m={BEARD + TURBAN + limb(-1, [[36, 58], [18, 66]], robe, undefined, skin) + limb(1, paint, robe, brush, skin) + line('M58 30h10M57 35h12M58 40h11', 1.8)} />
    </g>
  );
}

/** The player's own puppet, holding the small red slip they were given. Feet at (x, y). */
function Receiver({ person, seat, mood, x, y, s }: { person: StoryPerson; seat: number; mood: Mood; x: number; y: number; s: number }) {
  const robe = robeColor(person, seat);
  const skin = handSkin(seat);
  const hold: Arm = [[46, 52], [20, 56]];
  return (
    <g transform={`${at(x, y, s)} translate(0 -99)`} data-seat={seat}>
      <Raw m={
        part('M-17 80H-5V95H-17ZM5 80H17V95H5Z', INK, 2) + part('M-21 92H-3Q-1 101-10 101H-23ZM3 92H21L23 101H10Q1 101 3 92Z', WOOD, 2.4) +
        shape('M-23 30Q-30 58-34 84Q0 93 34 84Q30 58 23 30Z', robe) + band('M-27 56Q0 63 27 56', HOE, 5)
      } />
      <Head p={person} seat={seat} face={faceFor(mood)} />
      {person.beard && <Raw m={BEARD} />}
      <Raw m={limb(-1, A.down, robe, undefined, skin)} />
      <Raw m={limb(1, hold, robe, undefined, skin) + part('M-8 40h30l3 40h-30Z', SON, 2.6) + line('M-2 48h18M0 56h16M2 64h15', 2.2) + circle(20, 57, 8.5, skin, 2.6)} />
      {mood === 'sleepy' && <text x="40" y="-30" fontFamily={TITLE_FONT} fontSize="30" fill={INK} stroke="none">z z</text>}
    </g>
  );
}

// ---------------------------------------------------------------- the sheet

const specks = (n: number, seed: number, w: number, h: number, size: number) => {
  let v = seed;
  const next = () => (v = (v * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: n }, () => `M${(next() * w).toFixed(1)} ${(next() * h).toFixed(1)}h${size}v${size}h${-size}Z`).join('');
};
const PAGE =
  fill(`M0 0H${PRINT_W}V${PRINT_H}H0Z`, PAPER) + fill(specks(150, 101, PRINT_W, PRINT_H, 2), IVORY, ' opacity=".6"') +
  fill(specks(120, 7919, PRINT_W, PRINT_H, 1.6), '#5a3a1e', ' opacity=".2"') +
  line('M9 9C130 12 280 8 391 10C389 160 393 340 390 490C260 493 120 488 10 491C12 340 7 150 9 9Z', 3.4) +
  line('M3 3C130 5 280 2 397 3C396 160 398 340 396 497C260 498 120 496 3 497C5 340 2 150 3 3Z', 1.6);
/** The red sheet hung on its cord, with the gold flecks of festival paper. */
const RED =
  line('M14 22Q200 34 386 22', 2.4) +
  part('M40 24H360V214L300 208L250 216L200 209L150 216L100 208L40 214Z', SON, 3.4) +
  `<path d="M47 31H353V202H47Z" fill="none" stroke="${HOE}" stroke-width="1.6"/>` +
  fill(specks(60, 31, 296, 132, 2.6).replace(/M([\d.]+) ([\d.]+)/g, (_, x, y) => `M${(+x + 52).toFixed(1)} ${(+y + 36).toFixed(1)}`), HOE) +
  part('M66 14h10v22h-10ZM324 14h10v22h-10Z', '#c8975a', 2.4);
const MAT = part('M66 312H250L264 334H52Z', '#d8b25a', 2.8) + line('M62 320H254M57 328H258', 1.4, '#8a6a2e') + part('M156 318l62-3 8 14-66 2Z', '#d8402a', 2.4) + line('M176 323q14 5 32-2', 4) +
  part('M70 322h42l5 9H66Z', '#8a828f', 2.4) + fill('M78 323h24l2 6H76Z', INK);

export function WordPrint({ gift, person, seat, english, site, measure = estimate }: {
  gift: Gift; person: StoryPerson; seat: number; english: boolean; site: string; measure?: Measure;
}) {
  const fit = (text: string, size: number, font: string, max: number, weight?: number) => Math.min(size, (size * max) / Math.max(1, measure(text, size, font, weight).width));
  // The brush throws tails and marks far past the type's own box: fit and centre the ink inside the gold frame.
  const room = { w: 280, top: 38, bottom: english ? 176 : 196 };
  const ink = measure(gift.word, 100, WORD_FONT);
  const k = Math.min(1.4, room.w / (ink.left + ink.right), (room.bottom - room.top) / (ink.up + ink.down));
  const word = { size: 100 * k, x: 200 + ((ink.left - ink.right) * k) / 2, y: (room.top + room.bottom + (ink.up - ink.down) * k) / 2 };
  const nameSize = fit(gift.name, 30, TITLE_FONT, 350);
  let size = 17.5;
  let lines = wrap(gift.line, 344, size, measure);
  if (lines.length > 3) lines = wrap(gift.line, 344, (size = 15.5), measure);
  // Balanced: the narrowest column that needs no extra line, so no single word is left hanging.
  for (let max = 334; max > 150 && wrap(gift.line, max, size, measure).length === lines.length; max -= 10) lines = wrap(gift.line, max, size, measure);
  const text = { textAnchor: 'middle' as const, stroke: 'none' };
  return (
    <svg
      data-word-art=""
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${PRINT_W} ${PRINT_H}`}
      role="img"
      aria-label={`${gift.word}${english ? ` (${gift.meaning})` : ''}. ${gift.name}, ${gift.role}. ${gift.line}`}
    >
      <g stroke={INK} strokeWidth={0} strokeLinecap="round" strokeLinejoin="round">
        <Raw m={PAGE + RED} />
        <text x={word.x} y={word.y} {...text} fontFamily={WORD_FONT} fontSize={word.size} fill={INK}>
          {/* The brush's "n" starts as tall as an "h": smaller and set apart, it reads as an "n". */}
          {gift.word.split('n').flatMap((part_, i) => (i ? [<tspan key={i} fontSize={word.size * 0.8} dx={word.size * 0.04}>n</tspan>, part_] : [part_]))}
        </text>
        {english && <text x={200} y={192} {...text} fontFamily={BODY_FONT} fontWeight={700} fontSize={16} fill={IVORY}>{gift.meaning}</text>}
        <Raw m={MAT} />
        <Scholar x={132} y={321} s={0.72} />
        <Receiver person={person} seat={seat} mood={gift.mood} x={312} y={332} s={0.7} />
        <text x={200} y={364} {...text} fontFamily={TITLE_FONT} fontSize={nameSize} fill={INK}>{gift.name}</text>
        <text x={200} y={384} {...text} fontFamily={BODY_FONT} fontWeight={700} fontSize={14.5} fill={SON}>{gift.role}</text>
        {lines.map((l, i) => (
          <text key={i} x={200} y={410 + i * size * 1.34} {...text} fontFamily={BODY_FONT} fontWeight={600} fontSize={size} fill={INK}>{l}</text>
        ))}
        <text x={200} y={480} {...text} fontFamily={BODY_FONT} fontWeight={700} fontSize={11.5} fill="#6b4a32">{`Ma Sói 3D · ${site}`}</text>
      </g>
    </svg>
  );
}
