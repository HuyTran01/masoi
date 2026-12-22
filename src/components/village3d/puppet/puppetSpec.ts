/**
 * Single source of truth for how a puppet looks. The 3D builder, the face atlas and the 2D
 * portrait all read these tables, so they cannot drift apart.
 * ANTI-LEAK: every input is the public seat number or the player's saved cosmetics. Never a role.
 */
import { AGROU_HATS, getBotCosmetics, type AgrouHatId } from '../../../game/agrouMechanics';

export const INK = '#1E1A17';
export const SON = '#C8321F';
export const HOE = '#E0A526';
export const PAPER = '#F2E6C9';
export const JADE = '#8FBFAE';
export const BRASS = '#D9A441';
export const WHITE = '#FBF6E8';

/** `[radius, y]` lathe points in metres, lowest first (reversing them flips the normals). */
export type Profile = readonly (readonly [number, number])[];

export const HEAD_PROFILE: Profile = [
  [0, -0.28], [0.11, -0.272], [0.17, -0.235], [0.205, -0.18], [0.228, -0.11], [0.243, -0.03], [0.25, 0.05],
  [0.246, 0.13], [0.228, 0.2], [0.19, 0.258], [0.135, 0.296], [0.07, 0.315], [0, 0.32],
];

/**
 * Five head shapes (round, long, square, pointed chin, jowly). Only the part below the hat line
 * changes, so every hat still fits; the point count stays, so the face texture still lines up.
 */
export const HEADS: readonly Profile[] = (
  [
    (r, y) => [r * 1.16, y * 0.95], // round
    (r, y) => [r * 0.8, y < 0 ? y * 1.26 : y], // long
    (r, y) => (y < -0.24 ? [r * 1.6, y * 0.92] : y < 0 ? [Math.max(r, 0.256), y * 0.92] : [r, y]), // square jaw
    (r, y) => [r * (1 + Math.min(0, y) * 1.8), y < 0 ? y * 1.2 : y], // pointed chin
    (r, y) => [y > -0.22 && y < -0.02 ? r * 1.4 : y >= 0 ? r * 0.82 : r, y], // jowly
  ] as Array<(r: number, y: number) => [number, number]>
).map((shape) => HEAD_PROFILE.map(([r, y]) => (y < 0.13 ? shape(r, y) : ([r, y] as const))));

/** Head radius at a height, for placing noses and cheeks on the surface. */
export function radiusAt(profile: Profile, y: number) {
  const i = Math.max(1, profile.findIndex(([, py]) => py >= y));
  const [r0, y0] = profile[i - 1];
  const [r1, y1] = profile[i];
  return r0 + (r1 - r0) * ((y - y0) / Math.max(0.001, y1 - y0));
}

export interface PuppetBuild {
  torso: Profile;
  /** Shoulder pivot distance from the centre line. */
  armX: number;
  /** Shoulder height above the torso origin: the ball joint sinks into the trunk there. */
  shoulderY: number;
  /** Head centre above the torso origin. */
  headY: number;
}

/** A slim, B barrel, C broad shoulders, D bell skirt, E short. */
export const BUILDS: readonly PuppetBuild[] = [
  {
    torso: [[0, -0.06], [0.235, -0.06], [0.245, 0], [0.215, 0.12], [0.2, 0.24], [0.225, 0.36], [0.25, 0.45], [0.225, 0.52], [0.13, 0.57], [0.085, 0.6], [0.085, 0.64]],
    armX: 0.28,
    shoulderY: 0.47,
    headY: 0.86,
  },
  {
    torso: [[0, -0.06], [0.25, -0.06], [0.29, 0.02], [0.32, 0.12], [0.33, 0.22], [0.32, 0.32], [0.285, 0.42], [0.235, 0.5], [0.14, 0.55], [0.09, 0.58], [0.09, 0.62]],
    armX: 0.3,
    shoulderY: 0.44,
    headY: 0.78,
  },
  {
    torso: [[0, -0.06], [0.21, -0.06], [0.205, 0], [0.19, 0.1], [0.205, 0.22], [0.25, 0.33], [0.3, 0.42], [0.315, 0.48], [0.24, 0.54], [0.1, 0.59], [0.09, 0.64]],
    armX: 0.34,
    shoulderY: 0.47,
    headY: 0.82,
  },
  {
    torso: [[0, -0.1], [0.35, -0.1], [0.34, -0.03], [0.285, 0.08], [0.225, 0.18], [0.18, 0.27], [0.2, 0.37], [0.225, 0.45], [0.195, 0.52], [0.1, 0.58], [0.08, 0.64]],
    armX: 0.26,
    shoulderY: 0.46,
    headY: 0.85,
  },
  {
    torso: [[0, -0.06], [0.29, -0.06], [0.3, 0.02], [0.29, 0.1], [0.275, 0.19], [0.28, 0.28], [0.29, 0.36], [0.255, 0.43], [0.17, 0.47], [0.1, 0.5], [0.1, 0.54]],
    armX: 0.31,
    shoulderY: 0.4,
    headY: 0.72,
  },
];

/** Painted-wood skin tones. */
export const SKINS = ['#F0DFC0', '#E3C39A', '#C99A6B', '#A8734A'] as const;

/** Solid hair pieces in metres around the head centre (x right, y up); portrait and 3D draw the same list. */
export type HairPiece =
  | { ball: readonly [number, number, number]; color?: string }
  | { rod: readonly [number, number, number, number, number, number]; color?: string }
  | { ring: readonly [number, number, number]; color?: string };

const sides = (f: (s: number) => HairPiece) => [f(-1), f(1)];

/** Eight outlines that must differ as black shapes at 40 px: seats 0-7 each get their own. */
export const HAIRS: ReadonlyArray<readonly HairPiece[]> = [
  // 0 high top knot with a long pin
  [{ ball: [0, 0.42, 0.125] }, { rod: [-0.27, 0.36, 0.27, 0.5, 0.018, 0.018], color: SON }],
  // 1 wide wrapped turban
  [{ ring: [0.19, 0.27, 0.085], color: '#31456B' }, { rod: [0.24, 0.19, 0.38, 0.05, 0.06, 0.02], color: '#31456B' }],
  // 2 three tufts
  [{ ball: [0, 0.4, 0.085] }, ...sides((s) => ({ ball: [s * 0.3, 0.17, 0.095] })), { rod: [0, 0.46, 0, 0.56, 0.024, 0.014], color: SON }],
  // 3 long hair past the chin
  [...sides((s) => ({ rod: [s * 0.2, 0.17, s * 0.31, -0.33, 0.1, 0.055] }))],
  // 4 two big side buns
  [...sides((s) => ({ ball: [s * 0.23, 0.3, 0.125] })), ...sides((s) => ({ rod: [s * 0.23, 0.3, s * 0.4, 0.44, 0.016, 0.016], color: SON }))],
  // 5 crow-beak kerchief with two tails under the chin
  [{ rod: [0, 0.24, 0, 0.5, 0.17, 0.012], color: '#3B2A22' }, ...sides((s) => ({ rod: [s * 0.22, -0.17, s * 0.34, -0.36, 0.045, 0.075], color: '#3B2A22' }))],
  // 6 bare crown with tufts sticking out sideways
  [...sides((s) => ({ rod: [s * 0.2, 0.04, s * 0.45, 0.15, 0.095, 0.015] }))],
  // 7 ponytail arcing to one side
  [{ rod: [0, 0.26, 0.19, 0.51, 0.09, 0.075] }, { rod: [0.19, 0.51, 0.4, 0.2, 0.075, 0.02] }, { ball: [0.04, 0.31, 0.06], color: SON }],
];

export interface PuppetLook {
  build: number;
  hair: number;
  face: number;
  skin: number;
  head: number;
}

export function puppetLook(seat: number): PuppetLook {
  const s = Math.max(0, Math.floor(seat) || 0);
  return { build: s % 5, hair: s % HAIRS.length, face: (s * 3 + Math.floor(s / 10)) % 10, skin: s % 4, head: (s * 2 + Math.floor(s / 5)) % 5 };
}

export interface PuppetCosmetics {
  hat?: string;
  cloakColor?: number;
}

/** Saved wardrobe ids stay valid; anything missing falls back to the seat's bot outfit. */
export function puppetCosmetics(seat: number, avatar?: PuppetCosmetics | null): { hat: AgrouHatId; cloakColor: number } {
  const fallback = getBotCosmetics(seat);
  const hat = AGROU_HATS.some((h) => h.id === avatar?.hat) ? (avatar!.hat as AgrouHatId) : fallback.hat;
  return { hat, cloakColor: avatar?.cloakColor ?? fallback.cloakColor };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const toHex = (n: number) => `#${(n >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
export function mixHex(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
/** Saved cloak colours are toned down 12% towards ink, like lacquer. Display only. */
export const lacquer = (cloakColor: number) => mixHex(toHex(cloakColor), INK, 0.12);

// ---------------------------------------------------------------------------
// Faces. Coordinates are pixels of a 512x256 atlas cell with x measured from the
// cell centre: brows y~113, eyes y~128, nose y~141, mouth y~169; |x| <= 92.
// ---------------------------------------------------------------------------

export type FaceMark = { d: string; fill?: string; stroke?: string; width?: number; alpha?: number };

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const line = (d: string, width = 5, stroke = INK): FaceMark => ({ d, stroke, width });
const ink = (d: string): FaceMark => ({ d, fill: INK });
const son = (d: string): FaceMark => ({ d, fill: SON });
const blush = (r = 15, y = 149, x = 52): FaceMark => ({ d: circle(-x, y, r) + circle(x, y, r), fill: SON, alpha: 0.38 });
const nose = line('M-3 130Q-8 143 -1 146Q4 148 8 144', 4);
/** Mirrors a path builder to both sides of the face. */
const both = (f: (s: number) => string) => f(-1) + f(1);

export const FACES: readonly (readonly FaceMark[])[] = [
  // 0 Teu: laughing arcs, open grin with four square teeth
  [
    blush(22),
    line(both((s) => `M${s * 17} 130Q${s * 32} 113 ${s * 47} 130`), 6),
    line(both((s) => `M${s * 15} 112Q${s * 32} 96 ${s * 49} 108`), 5),
    nose,
    { d: 'M-29 161Q0 166 29 161Q22 190 0 191Q-22 190 -29 161Z', fill: INK, stroke: INK, width: 3 },
    { d: 'M-22 164h10v9h-10ZM-10 165h10v9h-10ZM2 165h10v9h-10ZM14 164h9v9h-9Z', fill: WHITE },
    son('M-13 184Q0 176 13 184Q0 190 -13 184Z'),
  ],
  // 1 Co Tam: almond eyes, thin brows, small red mouth, beauty mark
  [
    blush(14),
    { d: both((s) => `M${s * 18} 128Q${s * 32} 116 ${s * 46} 127Q${s * 32} 139 ${s * 18} 128Z`), stroke: INK, width: 4, fill: WHITE },
    ink(circle(-31, 128, 5) + circle(31, 128, 5)),
    line(both((s) => `M${s * 14} 111Q${s * 32} 101 ${s * 50} 112`), 3),
    nose,
    son('M-9 168Q-5 161 0 165Q5 161 9 168Q0 178 -9 168Z'),
    ink(circle(13, 182, 3)),
  ],
  // 2 Ong Dia: closed happy eyes, bushy short brows, wide closed smile, forehead lines
  [
    blush(19, 150, 54),
    line(both((s) => `M${s * 22} 129L${s * 40} 128`), 6),
    line(both((s) => `M${s * 20} 112Q${s * 31} 104 ${s * 42} 111`), 9),
    nose,
    line('M-23 164Q0 186 23 164', 6),
    son('M-11 175Q0 184 11 175Q0 179 -11 175Z'),
    line('M-30 94Q0 88 30 94M-24 83Q0 78 24 83M-16 73Q0 70 16 73', 3),
  ],
  // 3 Linh le: round eyes, slanted brows, flat mouth, up-turned moustache
  [
    { d: circle(-32, 128, 12) + circle(32, 128, 12), fill: WHITE, stroke: INK, width: 4 },
    ink(circle(-31, 129, 5) + circle(31, 129, 5)),
    line(both((s) => `M${s * 13} 113L${s * 49} 98`), 7),
    nose,
    ink(both((s) => `M${s * 2} 154Q${s * 20} 162 ${s * 32} 154Q${s * 40} 148 ${s * 42} 140Q${s * 46} 158 ${s * 32} 163Q${s * 18} 168 ${s * 2} 160Z`)),
    line('M-15 172L15 172', 5),
  ],
  // 4 Ba dong: closed lids, joined brows, tiny mouth, turmeric dot
  [
    blush(14, 152),
    line(both((s) => `M${s * 17} 125Q${s * 32} 140 ${s * 47} 125`), 5),
    line(both((s) => `M${s * 26} 134l${s * 3} 7M${s * 39} 133l${s * 6} 6`), 3),
    line('M-48 114Q-30 100 0 111Q30 100 48 114', 4),
    { d: circle(0, 94, 7), fill: HOE, stroke: INK, width: 3 },
    nose,
    son('M-10 170Q0 160 10 170Q0 178 -10 170Z'),
  ],
  // 5 Thay do: narrow eyes glancing left, long straight brows, three-strand beard
  [
    { d: both((s) => `M${s * 15} 124h${s * 34}v8h${s * -34}Z`), fill: WHITE, stroke: INK, width: 3 },
    ink(circle(-41, 128, 4) + circle(23, 128, 4)),
    line(both((s) => `M${s * 13} 112L${s * 49} 110`), 5),
    nose,
    line('M0 167Q14 172 24 165', 5),
    ink('M-4 163Q-22 154 -40 172Q-24 170 -6 172ZM4 163Q22 154 40 172Q24 170 6 172Z'),
    ink('M-13 180Q0 186 13 180Q10 208 0 224Q-10 208 -13 180Z'),
  ],
  // 6 He gia: one eye open, one shut, uneven brows, crooked mouth
  [
    { d: circle(-31, 128, 17), fill: WHITE, stroke: INK, width: 3 },
    ink(circle(-30, 129, 8)),
    line('M19 130Q31 119 43 130', 6),
    line('M-49 110Q-33 92 -15 104', 6),
    line('M15 112L49 114', 6),
    nose,
    line('M-23 172Q-8 158 2 170Q14 184 25 161', 6),
    line('M-58 160Q-66 172 -54 184M56 168Q62 178 52 188', 3),
  ],
  // 7 Me min: sharp long-tailed eyes, broken brows, thick closed lips, curl by the ear
  [
    ink(both((s) => `M${s * 17} 129Q${s * 30} 118 ${s * 46} 124L${s * 57} 115Q${s * 48} 137 ${s * 32} 137Q${s * 23} 136 ${s * 17} 129Z`)),
    line(both((s) => `M${s * 13} 113L${s * 36} 100L${s * 52} 108`), 4),
    nose,
    son('M-17 169Q-9 159 0 165Q9 159 17 169Q0 184 -17 169Z'),
    line('M-16 169L16 169', 3),
    line(both((s) => `M${s * 70} 98Q${s * 84} 130 ${s * 70} 152Q${s * 60} 164 ${s * 62} 150`), 6),
  ],
  // 8 Chu tieu: dot eyes, dot brows, small curve, three incense dots
  [
    blush(16, 148),
    ink(circle(-31, 128, 7) + circle(31, 128, 7)),
    ink(circle(-31, 109, 5) + circle(31, 109, 5)),
    ink(circle(-16, 84, 4) + circle(0, 80, 4) + circle(16, 84, 4)),
    nose,
    line('M-10 167Q0 177 10 167', 5),
  ],
  // 9 Vo sinh: squinted level eyes, heavy knit brows, clenched teeth, indigo stripe
  [
    { d: both((s) => `M${s * 18} 148L${s * 68} 138L${s * 66} 150L${s * 20} 158Z`), fill: '#2E78A6' },
    ink(both((s) => `M${s * 18} 125L${s * 44} 123L${s * 40} 133L${s * 21} 132Z`)),
    line(both((s) => `M${s * 6} 118L${s * 46} 101`), 10),
    nose,
    { d: 'M-17 164h34v14h-34Z', fill: WHITE, stroke: INK, width: 4 },
    line('M-6 164v14M6 164v14', 3),
  ],
];

/** Portrait-only face of a dead puppet: lids shut, mouth flat. */
export const DEAD_FACE: readonly FaceMark[] = [
  line(both((s) => `M${s * 17} 127Q${s * 31} 138 ${s * 45} 127`), 7),
  line(both((s) => `M${s * 16} 110L${s * 46} 114`), 5),
  nose,
  line('M-15 172L15 172', 6),
];
