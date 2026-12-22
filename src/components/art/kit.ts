// Locked drawing rules for the 13 role cards (art viewBox 300x380). Derived from the prototype's card kit.
// Markup is plain strings: no ids, gradients or filters. Never scale() a figure: line widths are absolute.

export const INK = '#1b1512';
export const IVORY = '#fbf1da';
export const PAPER = '#f3e7cb';
export const SON = '#b3261a';
export const HOE = '#e9ae2b';
export const SKIN = '#eec596';
export const SKINLINE = '#8a4a2a';
export const FUR = '#33272b';
export const FURLINE = '#a08278';

/** The only three line widths (7 / 4 / 3 in the 500-wide reference). */
export const OUT = 4.2;
export const DET = 2.4;
export const CUT = 1.8;
/** The one off-register law of the set: the colour block also prints this far down-right. */
const OFF = 'translate(3.400 2.600)';

export type Pt = [number, number];
export const n = (v: number) => +v.toFixed(1);
const xy = (q: Pt) => `${n(q[0])} ${n(q[1])}`;
const polar = (x: number, y: number, deg: number, r: number): Pt => [
  x + Math.cos((deg * Math.PI) / 180) * r,
  y + Math.sin((deg * Math.PI) / 180) * r,
];

// Paths inherit ink stroke, round joins and width 0 from card(), so a fill is just a fill.
export const fill = (d: string, col: string, extra = '') => `<path d="${d}" fill="${col}"${extra}/>`;
export const part = (d: string, col: string, w = DET) => `<path d="${d}" fill="${col}" stroke-width="${w}"/>`;
/** Outer shapes: heavy contour, colour printed off-register. */
export const shape = (d: string, col: string) => fill(d, col, ` transform="${OFF}"`) + part(d, col, OUT);
export const line = (d: string, w = DET, col?: string) =>
  `<path d="${d}" fill="none"${col ? ` stroke="${col}"` : ''} stroke-width="${w}"/>`;
/** Pole, strap or trim: a colour strip between two detail lines. */
export const band = (d: string, col: string, w = OUT) => line(d, n(w + 2 * DET)) + line(d, w, col);
export const circle = (x: number, y: number, r: number, col: string, w = 0) =>
  `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${col}"${w ? ` stroke-width="${w}"` : ''}/>`;

/** Tapered gouge / petal from (x, y). */
export const lens = (x: number, y: number, len: number, deg: number, w: number) => {
  const a = (deg * Math.PI) / 180;
  const dx = Math.cos(a) * len;
  const dy = Math.sin(a) * len;
  const nx = -Math.sin(a) * w;
  const ny = Math.cos(a) * w;
  return `M${n(x)} ${n(y)}q${n(dx / 2 + nx)} ${n(dy / 2 + ny)} ${n(dx)} ${n(dy)}q${n(-dx / 2 - nx)} ${n(-dy / 2 - ny)} ${n(-dx)} ${n(-dy)}z`;
};

/** Brush stroke from a to b bent towards q, sharp at both ends: brows, lids, noses, mouths. */
export const knife = (a: Pt, q: Pt, b: Pt, w = OUT) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = (-(b[1] - a[1]) / len) * w;
  const ny = ((b[0] - a[0]) / len) * w;
  return `M${xy(a)}Q${xy([q[0] + nx, q[1] + ny])} ${xy(b)}Q${xy([q[0] - nx, q[1] - ny])} ${xy(a)}Z`;
};
export const ink = (d: string, col = INK) => fill(d, col);

export type Gouge = [number, number, number, number];
/** Carved hatch: list of [x, y, length, degrees]. */
export const hatch = (list: Gouge[], col: string, w = CUT) => fill(list.map((q) => lens(...q, w)).join(''), col);
/** k gouges walking from a to b while turning from d0 to d1: follows a rounded form. */
export const comb = ([ax, ay]: Pt, [bx, by]: Pt, k: number, len: number, d0: number, d1: number): Gouge[] =>
  Array.from({ length: k }, (_, i) => {
    const t = k > 1 ? i / (k - 1) : 0;
    return [ax + (bx - ax) * t, ay + (by - ay) * t, len * (0.7 + 0.3 * Math.sin(t * 3.14)), d0 + (d1 - d0) * t];
  });

/** Fixed pseudo-random background gouges. */
export const carve = (col: string, seed: number, k = 60, h = 380) => {
  let s = seed;
  const rnd = (a: number, b: number) => a + ((s = (s * 16807) % 2147483647) / 2147483647) * (b - a);
  let d = '';
  for (let i = 0; i < k; i++) d += lens(Math.round(rnd(0, 270)), Math.round(rnd(0, h)), Math.round(rnd(18, 60)), Math.round(rnd(-4, 4)), CUT);
  return fill(d, col);
};

/** Alternating long and short rays around (x, y). */
export const rays = (x: number, y: number, r: number, k: number, col: string, l1: number, l2: number, w = OUT) =>
  fill(
    Array.from({ length: k }, (_, i) => lens(...polar(x, y, (i / k) * 360, r), i % 2 ? l1 : l2, (i / k) * 360, w)).join(''),
    col,
  );

/** Scroll cloud, about 170 wide at s = 1. */
export const cloud = (x: number, y: number, s: number, col: string, flip = 1) =>
  `<g transform="translate(${x} ${y}) scale(${n(s * flip * 100) / 100} ${s})">` +
  part('M-84 5C-70-6-58-2-52-8C-54-28-28-32-22-20C-20-48 30-50 34-22C46-34 64-26 58-10C70-10 80-2 88 5C40 12-40 12-84 5Z', col, n(OUT / s)) +
  line('M-42-10c2-12 18-12 17-1c-1 6-9 5-8 0M0-22c2-18 28-16 24 1c-2 10-15 8-13-1M42-12c3-8 14-6 12 2', n(CUT / s)) +
  '</g>';

export interface ArmStyle {
  col: string;
  carve: string;
  cuff?: string;
  /** Half widths at shoulder, elbow, wrist. */
  w?: [number, number, number];
}

const segment = (a: Pt, b: Pt) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  /** Point t of the way along, `side` px off the axis. */
  const at = (t: number, side: number): Pt => [
    a[0] + u[0] * len * t - u[1] * side,
    a[1] + u[1] * len * t + u[0] * side,
  ];
  return { len, deg: (Math.atan2(u[1], u[0]) * 180) / Math.PI, at };
};

/** Where the two sleeve edges of one side meet at the elbow, never further than `max` from it. */
const mitre = (p1: Pt, p2: Pt, p3: Pt, p4: Pt, elbow: Pt, max: number): Pt => {
  const d1: Pt = [p2[0] - p1[0], p2[1] - p1[1]];
  const d2: Pt = [p4[0] - p3[0], p4[1] - p3[1]];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  const t = Math.abs(den) < 1e-3 ? 1 : ((p3[0] - p1[0]) * d2[1] - (p3[1] - p1[1]) * d2[0]) / den;
  const q: Pt = [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
  const far = Math.hypot(q[0] - elbow[0], q[1] - elbow[1]);
  return far > max ? [elbow[0] + ((q[0] - elbow[0]) * max) / far, elbow[1] + ((q[1] - elbow[1]) * max) / far] : q;
};

/**
 * Jointed sleeve: one outline with a hard corner and a crease at the elbow, carved lines running
 * along both tubes. Paint order: sleeve -> object -> hand -> cuff (over the heel).
 */
export const arm = (shoulder: Pt, elbow: Pt, wrist: Pt, style: ArmStyle) => {
  const [w0, we, w1] = style.w ?? [18, 15, 10];
  const up = segment(shoulder, elbow);
  const lo = segment(elbow, wrist);
  const side = (k: 1 | -1) => mitre(up.at(0, k * w0), up.at(1, k * we), lo.at(0, k * we), lo.at(1, k * w1), elbow, we * 1.5);
  const left = side(1);
  const right = side(-1);
  // the outer corner is rounded off, the inner one stays sharp
  const mid: Pt = [(shoulder[0] + wrist[0]) / 2, (shoulder[1] + wrist[1]) / 2];
  const near = (q: Pt) => Math.hypot(q[0] - mid[0], q[1] - mid[1]);
  const corner = (q: Pt, from: Pt, to: Pt) => {
    if (near(q) < near(q === left ? right : left)) return `L${xy(q)}`;
    const toward = (p: Pt): Pt => [q[0] + (p[0] - q[0]) * 0.28, q[1] + (p[1] - q[1]) * 0.28];
    return `L${xy(toward(from))}Q${xy(q)} ${xy(toward(to))}`;
  };
  const d =
    `M${xy(up.at(0, w0))}${corner(left, up.at(0, w0), lo.at(1, w1))}L${xy(lo.at(1, w1))}` +
    `L${xy(lo.at(1, -w1))}${corner(right, lo.at(1, -w1), up.at(0, -w0))}L${xy(up.at(0, -w0))}`;
  // the inner corner is the one nearer to the chord shoulder-wrist: the crease starts there
  const [inner, outer] = near(left) < near(right) ? [left, right] : [right, left];
  const along = (t: number): Pt => [inner[0] + (outer[0] - inner[0]) * t, inner[1] + (outer[1] - inner[1]) * t];
  const sleeve =
    part(d, style.col, OUT) +
    ink(knife(along(-0.05), along(0.3), along(0.68), 2.6)) +
    hatch(
      [
        [...up.at(0.3, w0 * 0.45), up.len * 0.5, up.deg],
        [...up.at(0.45, -w0 * 0.3), up.len * 0.34, up.deg],
        [...lo.at(0.28, we * 0.35), lo.len * 0.5, lo.deg],
        [...lo.at(0.35, -we * 0.35), lo.len * 0.38, lo.deg],
      ],
      style.carve,
    );
  const cuff = style.cuff
    ? `<g transform="translate(${xy(wrist)}) rotate(${n(lo.deg)})">` +
      part(`M-11 ${-w1 - 4}Q-7 0-11 ${w1 + 4}H5Q9 0 5 ${-w1 - 4}Z`, style.cuff, OUT) +
      '</g>'
    : '';
  return { sleeve, cuff };
};

/** One finger or thumb: a round-ended capsule from a to b of half width h, optionally clawed. */
export const digit = (a: Pt, b: Pt, col: string, h = 4.8, claw = false) => {
  const len = n(Math.hypot(b[0] - a[0], b[1] - a[1]));
  const deg = n((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
  return (
    `<g transform="translate(${xy(a)}) rotate(${deg})">` +
    part(`M0 ${-h}H${len}a${h} ${h} 0 0 1 0 ${2 * h}H0a${h} ${h} 0 0 1 0 ${-2 * h}Z`, col) +
    (claw ? part(`M${len + 1}-3.500q11-1 12 9q-7-4-13-1z`, IVORY, CUT) : '') +
    '</g>'
  );
};

export interface HandStyle {
  col?: string;
  rot?: number;
  flip?: 1 | -1;
  claw?: boolean;
}

/**
 * Fist closed round an upright bar of half width w at (x, y); the forearm arrives from -x.
 * Four fingers cross in front of the bar, the thumb locks over the top one.
 * `wrist` is where the arm must end.
 */
export const fist = (x: number, y: number, w: number, { col = SKIN, rot = 0, flip = 1, claw = false }: HandStyle = {}) => {
  const wrist = polar(x, y, rot, -flip * (w + 24));
  const l = -w - 3;
  const art =
    `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${flip} 1)">` +
    part(`M${l - 23}-10C${l - 16}-19 ${l - 4}-21 ${w - 2}-18V18C${l + 2} 22 ${l - 14} 18 ${l - 23} 10Z`, col, OUT) +
    [-12, -3.5, 5, 13.5]
      .map((fy, i) => digit([l, fy], [w + [1, 3, 2, -2][i], fy], col, 4.4, claw))
      .join('') +
    digit([l - 8, -9], [w - 3, -21], col, 6, claw) +
    '</g>';
  return { wrist, art };
};

/**
 * Hand holding the rim of a disc or tray at `deg`: heel outside, four fingers over the face,
 * thumb behind the object (never drawn beside the rim). Draw after the disc.
 */
export const rimHold = (cx: number, cy: number, r: number, deg: number, { col = SKIN }: HandStyle = {}) => {
  const [x, y] = polar(cx, cy, deg, r);
  const wrist = polar(cx, cy, deg, r + 30);
  const art =
    `<g transform="translate(${n(x)} ${n(y)}) rotate(${deg})">` +
    // wrist and palm run into the cuff as one limb
    part('M31-11C22-13 14-21 2-20C-3-10-3 10 2 20C14 21 22 13 31 11Z', col, OUT) +
    // fingers taper and curl down over the face, each with a knuckle cut
    [-19, -9, 1, 11]
      .map((fy, i) => {
        const t = -[10, 17, 16, 9][i];
        return (
          part(`M7 ${fy}C-2 ${fy - 2} ${t + 3} ${fy - 1} ${t} ${fy + 5}C${t - 1} ${fy + 11} ${t + 7} ${fy + 12} ${t + 10} ${fy + 9}Q-1 ${fy + 9} 7 ${fy + 10}Z`, col) +
          line(`M${n(t / 3)} ${fy + 1}q-2 3 0 6`, CUT)
        );
      })
      .join('') +
    '</g>';
  return { wrist, art };
};

/** Common human head outline, centred on (0, 0): 92 x 106. */
export const HEAD = 'M-46-6C-46-40-26-56 0-56C26-56 46-40 46-6C46 26 24 50 0 50C-24 50-46 26-46-6Z';
export const neck = (x: number, y: number, col = SKIN, w = 36) =>
  part(`M${x - w / 2} ${y - 20}Q${x - w / 2 + 3} ${y + 8} ${x - w / 2 - 12} ${y + 22}Q${x} ${y + 40} ${x + w / 2 + 12} ${y + 22}Q${x + w / 2 - 3} ${y + 8} ${x + w / 2} ${y - 20}Z`, col) +
  fill(`M${x - w / 2 + 1} ${y - 20}H${x + w / 2 - 1}L${x + w / 2 - 2} ${y - 9}Q${x} ${y + 5} ${x - w / 2 + 2} ${y - 9}Z`, SKINLINE);
/** Round folk-print cheeks. */
export const cheeks = (x = 27, y = 17, col = '#d9604a') => circle(-x, y, 7, col) + circle(x, y, 7, col);

/**
 * The card face: scenery stops at the inner line; the figure prints over the inner line and
 * stops at the outer one. Nested <svg> elements do the clipping, so no ids are needed.
 */
export const card = (field: string, back: string, figure: string) =>
  `<g stroke="${INK}" stroke-width="0" stroke-linecap="round" stroke-linejoin="round">` +
  fill('M0 0H300V380H0Z', IVORY) +
  `<svg x="14" y="14" width="272" height="352" viewBox="14 14 272 352">${fill('M0 0H300V380H0Z', field)}${back}</svg>` +
  line('M14 14H286V366H14Z') +
  `<svg x="7" y="7" width="286" height="366" viewBox="7 7 286 366">${figure}</svg>` +
  line('M6 6H294V374H6Z', OUT) +
  '</g>';
