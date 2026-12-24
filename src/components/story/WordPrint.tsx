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
export const PRINT_H = 540;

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

// ---------------------------------------------------------------- the brushed word

// The font's own marks are hairlines that drift off their vowel: shrunk, "Tình" read as "Tinh". The word is set
// from bare letters and every dot, hat, horn and tone is painted on, thick and on its letter. Units: font size 100, y down.
const TONE = /[\u0300\u0301\u0309\u0323]/;
const HAT = '\u0302';
const HORN = '\u031b';
// The tones above are what tell words apart (Phản/Phân, Cứu/Cưu): drawn larger than the dots and hats.
const TONE_ABOVE = /[\u0300\u0301\u0309]/;
const MARKS: Record<string, string> = {
  // A short comma on the right shoulder: the font's long rising horn read as an acute ("Lươn" as "Luón").
  [HORN]: fill('M-7 7Q3 4 5-3Q-1-2 0-8Q2-15 9-13Q16-9 13 0Q9 10-4 12Z', 'currentColor'),
  [HAT]: fill('M-15 5Q-8-2-2-10Q2-12 5-9Q9-2 16 3Q14 9 9 7Q4 1 1-3Q-4 3-9 9Q-15 11-15 5Z', 'currentColor'),
  '\u0301': fill('M-8 9Q-2-3 6-11Q13-14 13-7Q6 0-4 10Q-9 13-8 9Z', 'currentColor'),
  '\u0300': fill('M8 9Q2-3-6-11Q-13-14-13-7Q-6 0 4 10Q9 13 8 9Z', 'currentColor'),
  '\u0309': '<path d="M-7-10Q0-19 7-12Q11-5 2-1Q-1 2 0 10" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/>',
  '\u0323': fill('M-7-3Q0-10 6-5Q10 2 2 7Q-8 9-7-3Z', 'currentColor'),
  dot: fill('M-6-3Q0-9 6-4Q9 2 2 6Q-7 7-6-3Z', 'currentColor'),
};
// The brush's "n" starts as tall as an "h": smaller and set apart, it reads as an "n".
const N_SIZE = 80;
const N_GAP = 4;
// Room for the horn before the next letter.
const HORN_GAP = 11;

/** Where the letters and the painted marks of a word go, and the box of all its ink, from the start of its baseline. */
export function layoutWord(word: string, measure: Measure) {
  const chars = [...word].map((char) => {
    const parts = char.normalize('NFD');
    const tone = parts.match(TONE)?.[0];
    let plain = parts.replace(TONE, '').replace(HAT, '').replace(HORN, '').normalize('NFC');
    // The dot of an "i" is painted too, and a tone above takes its place.
    const bare = plain === 'i' && tone !== '\u0323';
    if (bare) plain = 'ı';
    return { plain, tone, hat: parts.includes(HAT), horn: parts.includes(HORN), dot: bare && !tone };
  });
  const base = chars.map((c) => c.plain).join('');
  /** Extra room before each letter. */
  const gaps = chars.map((c, i) => (chars[i - 1]?.horn ? HORN_GAP : 0) + (c.plain === 'n' ? N_GAP : 0));
  const m = (text: string) => measure(text, 100, WORD_FONT);
  const whole = m(base);
  const shrink = m('n').width * (1 - N_SIZE / 100);
  /** Width of the first `count` letters as set. */
  const set = (count: number) =>
    (count ? m(base.slice(0, count)).width : 0) - (base.slice(0, count).split('n').length - 1) * shrink + gaps.slice(0, count).reduce((a, b) => a + b, 0);
  let [left, right, up, down] = [whole.left - whole.width / 2, whole.width / 2 + whole.right - (whole.width - set(chars.length)), whole.up, whole.down];
  const marks = chars.flatMap((c, i) => {
    if (!c.tone && !c.hat && !c.horn && !c.dot) return [];
    const letter = m(c.plain);
    const start = set(i) + gaps[i];
    const centre = start + letter.width / 2 + (letter.right - letter.left) / 2;
    const top = -letter.up - 10;
    // Over an "i" the tone stays low and left: any higher and it runs into the crossbar of the capital before it.
    // A hook sits right over its letter, or it looks like the next one's; a horned letter keeps its tone off the horn.
    const [dx, dy] = c.hat ? [10, -17] : c.plain === 'ı' ? [1, 4] : c.horn ? [-4, -3] : c.tone === '\u0309' ? [3, -1] : c.tone === '\u0300' ? [14, 2] : [9, -1];
    // The brush leans: above a letter its middle is further right, below it further left.
    return [
      ...(c.horn ? [{ mark: HORN, x: start + letter.width / 2 + letter.right - 3, y: -letter.up + 6 }] : []),
      ...(c.hat ? [{ mark: HAT, x: centre + 5, y: top }] : []),
      ...(c.dot ? [{ mark: 'dot', x: centre + 4, y: top + 2 }] : []),
      ...(c.tone === '\u0323' ? [{ mark: c.tone, x: centre - 6, y: letter.down + 9 }] : c.tone ? [{ mark: c.tone, x: centre + dx, y: top + dy }] : []),
    ];
  });
  for (const { x, y } of marks) [left, right, up, down] = [Math.max(left, 22 - x), Math.max(right, x + 22), Math.max(up, 24 - y), Math.max(down, y + 10)];
  return { base, gaps, marks, left, right, up, down };
}

/** The word, fitted and centred into a box. */
export function BrushWord({ word, measure, x, y, w, h, max = Infinity }: { word: string; measure: Measure; x: number; y: number; w: number; h: number; max?: number }) {
  const l = layoutWord(word, measure);
  const k = Math.min(max, w / (l.left + l.right), h / (l.up + l.down));
  return (
    <g transform={`translate(${x + (w - (l.right - l.left) * k) / 2} ${y + (h + (l.up - l.down) * k) / 2}) scale(${k})`} color={INK} data-brush={word}>
      <text textAnchor="start" stroke="none" fontFamily={WORD_FONT} fontSize={100} fill={INK}>
        {[...l.base].map((letter, i) =>
          letter === 'n' || l.gaps[i] ? <tspan key={i} fontSize={letter === 'n' ? N_SIZE : undefined} dx={l.gaps[i]}>{letter}</tspan> : letter,
        )}
      </text>
      {l.marks.map(({ mark, x: mx, y: my }, i) => (
        <g key={i} transform={TONE_ABOVE.test(mark) ? `translate(${mx} ${my - 4}) scale(${mark === '\u0309' ? 1.1 : 1.35})` : `translate(${mx} ${my})`}>
          {/* A rim of the paper's red round each mark: where a long stroke passes (Tình under the T) it stays its own shape.
              Not round a horn: that one is part of its letter. */}
          {mark !== HORN && (
            <g color={SON} stroke={SON} strokeWidth={7} strokeLinejoin="round">
              <Raw m={MARKS[mark].replace('stroke-width="7"', 'stroke-width="14"')} />
            </g>
          )}
          <Raw m={MARKS[mark]} />
        </g>
      ))}
    </g>
  );
}

// ---------------------------------------------------------------- the two puppets

const MOUTH = '#7d1a12';
function blush() {
  return `<g opacity=".55">${circle(-18, 3, 4.6, '#d9786a')}${circle(18, 3, 4.6, '#d9786a')}</g>`;
}
const HAPPY =
  line('M-18-19q8-6 14 0M4-19q6-6 14 0', 2.4) + line('M-17-8q7-9 14 0M3-8q7-9 14 0', 3.4) + blush() +
  part('M-15 3Q0 7 15 3Q13 24 0 24Q-13 24-15 3Z', MOUTH, 2.6) + fill('M-11 5.5Q0 8 11 5.5L10 10Q0 12-10 10Z', IVORY);
const SLEEP =
  line('M-17-9q7 7 14 0M3-9q7 7 14 0', 3) + line('M-17-18q7-3 13 0M4-18q6-3 13 0', 2) + blush() +
  `<ellipse cx="0" cy="13" rx="4.6" ry="5.4" fill="${MOUTH}" stroke-width="2"/>`;
const faceFor = (mood: Mood) => (mood === 'happy' ? HAPPY : mood === 'sleepy' ? SLEEP : faceArt(mood, -1));

/** The scholar is drawn whole here (no seat at the table): grey hair in a bun, wound turban, long pointed beard. */
const GREY = '#e6e1d4';
const SCHOLAR_HEAD =
  circle(0, -46, 9, GREY, 2.6) + part('M-25-12Q-33 6-28 20L-18 8ZM25-12Q33 6 28 20L18 8Z', GREY, 2.4);
const SCHOLAR_TOP =
  part('M-30-14Q-32-42 0-43Q32-42 30-14Q16-28 0-23Q-16-28-30-14Z', '#23303f', 2.8) +
  line('M-27-27Q0-40 27-27M-12-26l12-7 12 7', 1.8, '#5d7f8c') +
  line('M-19-14q8-6 15 0M4-14q7-6 15 0', 4.6, GREY) +
  line('M-17-6q7-7 14 0M3-6q7-7 14 0', 3) + blush() +
  part('M-19 13Q-19 40-9 62L0 90L9 62Q19 40 19 13Q9 24 0 17Q-9 24-19 13Z', GREY, 2.6) +
  line('M-8 34q-1 18 6 36M8 34q1 14-4 28M0 26v24', 1.5) +
  part('M0 10Q-10 6-16 14Q-21 22-27 20Q-20 30-10 21Q-5 16 0 16Q5 16 10 21Q20 30 27 20Q21 22 16 14Q10 6 0 10Z', GREY, 2.2);
const SCHOLAR_SEAT = 3;

const Head = ({ p, seat, face }: { p: StoryPerson; seat: number; face: string }) => (
  <g transform="translate(-50 -62)">
    <PlayerPortrait seat={seat} avatar={p} size={100} bare tone={mute} face={<Raw m={face} />} />
  </g>
);

/** Cross-legged on the mat, brush raised over the sheet he has just written. Hem at (x, y). */
function Scholar({ x, y, s }: { x: number; y: number; s: number }) {
  const robe = robeColor({ name: '', roleName: '', hat: 'none', cloakColor: 0x2a1c22 }, SCHOLAR_SEAT);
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
      <Raw m={SCHOLAR_HEAD + part('M-22-14Q-25 24 0 30Q25 24 22-14Q0-34-22-14Z', skin, 2.6) + SCHOLAR_TOP + limb(-1, [[36, 58], [18, 66]], robe, undefined, skin) + limb(1, paint, robe, brush, skin) + line('M58 30h10M57 35h12M58 40h11', 1.8)} />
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
      {mood === 'sleepy' && <text x="36" y="-40" fontFamily={TITLE_FONT} fontSize="30" fill={INK} stroke="none">z z</text>}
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
  line(`M9 9C130 12 280 8 391 10C389 160 393 340 390 ${PRINT_H - 10}C260 ${PRINT_H - 7} 120 ${PRINT_H - 12} 10 ${PRINT_H - 9}C12 340 7 150 9 9Z`, 3.4) +
  line(`M3 3C130 5 280 2 397 3C396 160 398 340 396 ${PRINT_H - 3}C260 ${PRINT_H - 2} 120 ${PRINT_H - 4} 3 ${PRINT_H - 3}C5 340 2 150 3 3Z`, 1.6);
/** The red sheet hung on its cord, with the gold flecks of festival paper. */
const WOLF_SEAL =
  part('M-12-12H12V12H-12Z', SON, 2) + fill('M-9-9L-3-3H3L9-9L8 2L0 10L-8 2Z', IVORY) + fill('M-5-1l4 2-3 2ZM5-1l-4 2 3 2ZM-2 6h4l-2 3Z', SON);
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
  const brand = 'Ma Sói 3D';
  const brandX = 200 - (24 + 8 + measure(brand, 21, TITLE_FONT).width) / 2;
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
        {/* The brush throws tails and marks far past the type's own box: the ink itself is fitted inside the gold frame. */}
        <BrushWord word={gift.word} measure={measure} x={60} y={38} w={280} h={english ? 138 : 158} max={1.4} />
        {english && <text x={200} y={192} {...text} fontFamily={BODY_FONT} fontWeight={700} fontSize={16} fill={IVORY}>{gift.meaning}</text>}
        <g transform="translate(0 12)">
          <Raw m={MAT} />
        </g>
        <Scholar x={132} y={333} s={0.72} />
        <Receiver person={person} seat={seat} mood={gift.mood} x={312} y={344} s={0.7} />
        <text x={200} y={378} {...text} fontFamily={TITLE_FONT} fontSize={nameSize} fill={INK}>{gift.name}</text>
        <text x={200} y={397} {...text} fontFamily={BODY_FONT} fontWeight={700} fontSize={14.5} fill={SON}>{gift.role}</text>
        {lines.map((l, i) => (
          <text key={i} x={200} y={420 + i * size * 1.34} {...text} fontFamily={BODY_FONT} fontWeight={600} fontSize={size} fill={INK}>{l}</text>
        ))}
        <g transform={`translate(${brandX + 12} 492)`}>
          <Raw m={WOLF_SEAL} />
        </g>
        <text x={brandX + 32} y={499} fontFamily={TITLE_FONT} fontSize={21} fill={INK} stroke="none">{brand}</text>
        <text x={200} y={522} {...text} fontFamily={BODY_FONT} fontWeight={700} fontSize={14} fill="#3b2614">{site}</text>
      </g>
    </svg>
  );
}
