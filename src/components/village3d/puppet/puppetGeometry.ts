/**
 * Puppet meshes: one merged geometry per rigid joint, vertex-coloured, UVs into the face atlas.
 * Pure three.js (no canvas, no DOM). ANTI-LEAK: inputs are seat look + wardrobe only.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AgrouHatId } from '../../../game/agrouMechanics';
import {
  BRASS, BUILDS, HEADS, HOE, INK, SKINS, SON,
  lacquer, mixHex, puppetCosmetics, puppetLook, radiusAt, type Profile, type PuppetCosmetics, type PuppetLook,
} from './puppetSpec';

export type PuppetLevel = 'high' | 'normal' | 'low';

const SEGMENTS = {
  high: { head: 24, torso: 20, limb: 12, ball: [10, 6] },
  normal: { head: 20, torso: 16, limb: 10, ball: [8, 6] },
  low: { head: 12, torso: 10, limb: 8, ball: [6, 4] },
} as const;

/** Atlas cells (4x4 grid): 0-9 faces, then wood grain, plain paint, brass. */
export const CELL_WOOD = 10;
export const CELL_PAINT = 11;
export const CELL_BRASS = 12;

const cellUv = (cell: number, u: number, v: number) => [(cell % 4 + u) / 4, 1 - (Math.floor(cell / 4) + 1 - v) / 4];

type V3 = [number, number, number];
interface Placement {
  at?: V3;
  rot?: V3;
  scale?: V3;
}

/** Paints a primitive, points its UVs into an atlas cell and moves it into joint space. */
function part(geo: THREE.BufferGeometry, color: string, cell: number, { at, rot, scale }: Placement = {}) {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const inner = (t: number) => 0.03 + 0.94 * Math.min(1, Math.max(0, t));
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = cell === CELL_BRASS
      ? cellUv(cell, 0.5, 0.5)
      : cellUv(cell, inner(uv.getX(i)), inner(uv.getY(i)));
    uv.setXY(i, u, v);
  }
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (scale) geo.scale(...scale);
  if (rot) geo.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)));
  if (at) geo.translate(...at);
  return geo;
}

/** mergeGeometries needs every part indexed or none; polyhedra come without an index. */
function indexed(g: THREE.BufferGeometry) {
  g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  return g;
}

export function mergeParts(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

const lathe = (profile: Profile, seg: number, start = 0, length = Math.PI * 2) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg, start, length);
const cyl = (top: number, bottom: number, h: number, seg: number, open = false) =>
  new THREE.CylinderGeometry(top, bottom, h, seg, 1, open);
const ball = (r: number, [w, h]: readonly [number, number]) => new THREE.SphereGeometry(r, w, h - 1);

const THIGH: Profile = [[0, -0.37], [0.072, -0.345], [0.066, -0.3], [0.08, -0.2], [0.092, -0.08], [0.085, 0], [0, 0.02]];
const SHIN: Profile = [[0, -0.34], [0.055, -0.33], [0.048, -0.3], [0.058, -0.22], [0.072, -0.1], [0.066, -0.01], [0, 0.01]];
const UPPER_ARM: Profile = [[0, -0.3], [0.056, -0.28], [0.05, -0.25], [0.062, -0.18], [0.078, -0.06], [0.07, 0.02], [0, 0.05]];

/** Sleeves need fewer points than legs: they are always bent at the elbow join. */
/** Sleeve starts under the wooden shoulder ball. */
const SLEEVE: Profile = [[0, -0.3], [0.056, -0.28], [0.05, -0.25], [0.068, -0.07], [0, -0.02]];
const FOREARM: Profile = [[0, -0.28], [0.052, -0.26], [0.046, -0.22], [0.062, -0.05], [0, 0]];

/** Carved head: painted shell plus a real nose and cheekbones for the fire to catch. */
function headParts(seg: number, color: string, face: number, shape: number): THREE.BufferGeometry[] {
  const profile = HEADS[shape];
  // Face texture coordinates come from the profile point index, so the seam sits at the nape.
  const bump = (x: number, y: number, r: number, scale: V3, tone: string) => {
    const a = Math.asin(x / radiusAt(profile, y));
    const d = radiusAt(profile, y) - r * scale[2] * 0.55;
    return part(new THREE.SphereGeometry(r, 7, 4), tone, CELL_WOOD, { scale, rot: [0, a, 0], at: [d * Math.sin(a), y, d * Math.cos(a)] });
  };
  return [
    part(lathe(profile, seg, Math.PI), color, face),
    bump(0, -0.012, 0.036, [0.72, 1.15, 1], mixHex(color, '#8A4A2E', 0.18)),
    ...[-1, 1].map((s) => bump(s * 0.13, -0.075, 0.048, [1, 0.72, 0.42], mixHex(color, SON, 0.26))),
  ];
}

function hairParts(hair: number, level: PuppetLevel): THREE.BufferGeometry[] {
  const s = SEGMENTS[level];
  const cap = () =>
    part(new THREE.SphereGeometry(0.262, s.head, 4, 0, Math.PI * 2, 0, Math.PI * 0.3), INK, CELL_PAINT, { at: [0, 0.062, -0.006], rot: [-0.22, 0, 0] });
  const red = (at: V3, rot: V3, len: number) => part(cyl(0.01, 0.01, len, 6), SON, CELL_PAINT, { at, rot });
  if (hair === 0) {
    return [cap(), part(ball(0.095, s.ball), INK, CELL_PAINT, { at: [0, 0.37, -0.04] }), red([0, 0.38, -0.02], [0, 0, 1.13], 0.28)];
  }
  if (hair === 1) {
    return [
      part(new THREE.TorusGeometry(0.212, 0.062, level === 'low' ? 4 : 5, s.head), '#31456B', CELL_PAINT, { at: [0, 0.18, 0], rot: [Math.PI / 2, 0, 0] }),
      cap(),
    ];
  }
  if (hair === 2) {
    return [
      cap(),
      ...([[0, 0.33, 0.03], [-0.18, 0.24, -0.05], [0.18, 0.24, -0.05]] as V3[]).map((at) =>
        part(ball(0.07, s.ball), INK, CELL_PAINT, { at })),
      red([0, 0.405, 0.03], [0, 0, 0], 0.07),
    ];
  }
  const curtain: Profile = [[0.235, -0.2], [0.268, -0.08], [0.272, 0.06], [0.255, 0.16], [0.21, 0.25]];
  return [
    cap(),
    part(lathe(curtain, s.head / 2 + 2, Math.PI - 1.75, 3.5), INK, CELL_PAINT),
    part(new THREE.ConeGeometry(0.09, 0.22, 8), INK, CELL_PAINT, { at: [0, -0.27, -0.21], rot: [Math.PI + 0.25, 0, 0] }),
  ];
}

/** Brimmed hats sit tipped back so a camera looking down still sees the eyes. */
function hatParts(hat: AgrouHatId, level: PuppetLevel): THREE.BufferGeometry[] {
  const parts = uprightHat(hat, level).map((g) => (g.index ? g : indexed(g)));
  if (hat === 'witch' || hat === 'straw' || hat === 'pirate' || hat === 'knight') {
    // the cone hat is the widest, so it rides higher and further back
    const [tilt, lift] = hat === 'straw' ? [-0.32, 0.235] : [-0.24, 0.19];
    for (const g of parts) g.translate(0, -0.18, 0).rotateX(tilt).translate(0, lift, -0.015);
  }
  // open headbands leave the crown of the head bare: give it hair
  if (hat === 'antlers') {
    parts.push(part(new THREE.SphereGeometry(0.262, SEGMENTS[level].head, 4, 0, Math.PI * 2, 0, Math.PI * 0.3), INK, CELL_PAINT, { at: [0, 0.062, -0.006], rot: [-0.22, 0, 0] }));
  }
  return parts;
}

/** Lacquered-wood hats. Brims stay above y = .14 so brows and eyes are never covered. */
function uprightHat(hat: AgrouHatId, level: PuppetLevel): THREE.BufferGeometry[] {
  const s = SEGMENTS[level];
  const p = (g: THREE.BufferGeometry, color: string, o?: Placement) => part(g, color, CELL_PAINT, o);
  const brass = (g: THREE.BufferGeometry, o?: Placement) => part(g, BRASS, CELL_BRASS, o);
  const gilt = (r: number, y: number, h = 0.035) => brass(cyl(r, r + 0.006, h, s.torso, true), { at: [0, y, 0] });
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  if (hat === 'witch') {
    // shaman: tall flat-fronted cap with two red streamers
    return [
      p(cyl(0.185, 0.248, 0.36, s.torso), '#3A2352', { at: [0, 0.4, -0.01], scale: [1, 1, 0.86] }),
      gilt(0.246, 0.245),
      gilt(0.19, 0.57, 0.02),
      brass(new THREE.OctahedronGeometry(0.075, 0).scale(1, 1.3, 0.3), { at: [0, 0.39, 0.2] }),
      ...[-1, 1].map((x) => p(box(0.07, 0.46, 0.016), SON, { at: [x * 0.27, 0.02, -0.07], rot: [0, 0, x * 0.16] })),
    ];
  }
  if (hat === 'knight') {
    return [
      p(lathe([[0.27, 0.17], [0.255, 0.26], [0.19, 0.34], [0.08, 0.385], [0, 0.39]], s.torso), SON),
      p(lathe([[0.2, 0.19], [0.36, 0.165], [0.355, 0.19], [0.25, 0.22]], s.torso), HOE),
      gilt(0.254, 0.24),
      brass(ball(0.05, s.ball), { at: [0, 0.44, 0] }),
    ];
  }
  if (hat === 'straw') {
    const bands = [1, 2, 3, 4].map((k) => {
      const t = k / 5;
      return p(cyl(0.46 * t + 0.004, 0.46 * (t + 0.035) + 0.004, 0.27 * 0.035, s.head, true), '#8A6A35', { at: [0, 0.41 - 0.27 * (t + 0.0175), 0] });
    });
    return [
      p(new THREE.ConeGeometry(0.46, 0.27, s.head), '#E2C47A', { at: [0, 0.275, 0] }),
      ...bands,
      p(cyl(0.466, 0.466, 0.016, s.head, true), '#8A6A35', { at: [0, 0.147, 0] }),
      brass(new THREE.ConeGeometry(0.06, 0.05, 8), { at: [0, 0.4, 0] }),
    ];
  }
  if (hat === 'antlers') {
    // buffalo-fight festival: red headband, two black horns sweeping up
    const horn = (x: number, y: number, len: number, top: number, bottom: number, tilt: number) =>
      p(cyl(top, bottom, len, 7), '#2A211C', { at: [x, y, 0], rot: [0, 0, tilt] });
    return [
      p(cyl(0.222, 0.254, 0.1, s.torso, true), SON, { at: [0, 0.22, 0] }),
      gilt(0.244, 0.19, 0.022),
      brass(new THREE.OctahedronGeometry(0.06, 0).scale(1, 1, 0.4), { at: [0, 0.23, 0.245] }),
      ...[-1, 1].flatMap((x) => [
        horn(x * 0.29, 0.275, 0.18, 0.045, 0.062, -x * 1.3),
        horn(x * 0.41, 0.34, 0.16, 0.028, 0.045, -x * 0.7),
        horn(x * 0.445, 0.46, 0.14, 0.004, 0.028, x * 0.05),
      ]),
    ];
  }
  if (hat === 'pirate') {
    // river navy: flat round cap, raised front plate, red tassel
    return [
      p(lathe([[0.26, 0.17], [0.272, 0.27], [0.23, 0.33], [0, 0.345]], s.torso), '#23304F'),
      gilt(0.266, 0.195, 0.045),
      p(box(0.22, 0.13, 0.03), '#23304F', { at: [0, 0.31, 0.255], rot: [-0.16, 0, 0] }),
      brass(new THREE.OctahedronGeometry(0.062, 0).scale(1, 1, 0.45), { at: [0, 0.31, 0.28] }),
      brass(ball(0.035, s.ball), { at: [0, 0.37, 0] }),
      p(new THREE.ConeGeometry(0.07, 0.2, 8), SON, { at: [0.13, 0.32, -0.02], rot: [0, 0, -2.3] }),
    ];
  }
  if (hat === 'crown') {
    // first-laureate cap: red crown, gilt band, two flat wings
    return [
      p(lathe([[0.255, 0.18], [0.235, 0.3], [0.17, 0.38], [0, 0.41]], s.torso), '#7E1F18'),
      gilt(0.252, 0.2, 0.05),
      ...[-1, 1].flatMap((x) => [
        p(box(0.2, 0.022, 0.03), '#26221F', { at: [x * 0.33, 0.27, -0.14] }),
        brass(new THREE.SphereGeometry(0.075, 8, 4), { scale: [1.5, 0.75, 0.22], rot: [0, 0, x * 0.25], at: [x * 0.45, 0.285, -0.14] }),
      ]),
      brass(new THREE.OctahedronGeometry(0.075, 0).scale(1, 1.2, 0.35), { at: [0, 0.3, 0.235] }),
    ];
  }
  return [];
}


export interface PuppetGeometry {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  leftArm: THREE.BufferGeometry;
  rightArm: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  /** Index finger, shown only while pointing. */
  finger: THREE.BufferGeometry;
}

export interface PuppetStyle extends PuppetLook {
  hat: AgrouHatId;
  cloakColor: number;
}

/** Everything that decides a puppet's shape. Takes a player-like object but reads only the wardrobe. */
export function puppetStyle(seat: number, avatar?: PuppetCosmetics | null): PuppetStyle {
  return { ...puppetLook(seat), ...puppetCosmetics(seat, avatar) };
}

export const puppetKey = (st: PuppetStyle, level: PuppetLevel) =>
  `${level}|${st.build}|${st.head}|${st.hair}|${st.face}|${st.skin}|${st.hat}|${st.cloakColor}`;

export function buildPuppetGeometry(style: PuppetStyle, level: PuppetLevel): PuppetGeometry {
  const s = SEGMENTS[level];
  const build = BUILDS[style.build];
  const cloak = lacquer(style.cloakColor);
  const trousers = mixHex(cloak, INK, 0.6);
  const skin = SKINS[style.skin];
  const paint = (g: THREE.BufferGeometry, color: string, o?: Placement) => part(g, color, CELL_PAINT, o);
  const wood = (g: THREE.BufferGeometry, o?: Placement) => part(g, skin, CELL_WOOD, o);
  const ring = (r: number, o: Placement, color = INK) => paint(cyl(r, r, 0.022, s.limb, true), color, o);

  const [hemR, hemY] = build.torso[1];
  const [, neckTop] = build.torso[build.torso.length - 1];
  const trunk = (y: number) => radiusAt(build.torso.slice(1), y);
  const metal = (g: THREE.BufferGeometry, o?: Placement) => part(g, BRASS, CELL_BRASS, o);
  const gilt = (r: number, y: number, h = 0.018) => metal(cyl(r, r, h, s.torso, true), { at: [0, y, 0] });
  // The hem lacquer is chipped down to bare wood, the same way on every client.
  const worn = paint(cyl(hemR + 0.006, hemR + 0.004, 0.028, s.torso, true), cloak, { at: [0, hemY + 0.014, 0] });
  const wornColors = worn.getAttribute('color') as THREE.BufferAttribute;
  const bare = new THREE.Color('#B98A5E');
  for (let i = 0; i < wornColors.count; i++) if ((i * 7) % 5 < 2) wornColors.setXYZ(i, bare.r, bare.g, bare.b);

  const torso = mergeParts([
    paint(lathe(build.torso, s.torso), cloak),
    worn,
    gilt(hemR + 0.009, hemY + 0.05),
    paint(cyl(trunk(0.135) + 0.006, trunk(0.065) + 0.006, 0.07, s.torso, true), INK, { at: [0, 0.1, 0] }),
    gilt(0.112, neckTop - 0.045, 0.04),
    paint(cyl(0.19, 0.16, 0.13, s.limb, true), trousers, { at: [0, -0.07, 0.02] }),
    // gilded clasps down the front
    ...[0.1, 0.24, 0.36].map((y, i) =>
      metal(new THREE.OctahedronGeometry(i === 0 ? 0.042 : 0.026, 0), { scale: [1, 1, 0.45], at: [0, y, trunk(y) + 0.008] })),
  ].map((g) => (g.index ? g : indexed(g))));

  const head = mergeParts([
    ...headParts(s.head, skin, style.face, style.head),
    ...(style.hat === 'none' ? hairParts(style.hair, level) : hatParts(style.hat, level)),
  ]);

  const joint = '#9C6B43';
  const arm = (side: -1 | 1) =>
    mergeParts([
      part(ball(0.08, s.ball), joint, CELL_WOOD),
      paint(lathe(SLEEVE, s.limb), cloak),
      paint(lathe(FOREARM, s.limb), cloak, { rot: [-0.35, 0, 0], at: [0, -0.27, 0.02] }),
      metal(cyl(0.056, 0.056, 0.026, s.limb, true), { rot: [-0.35, 0, 0], at: [0, -0.47, 0.095] }),
      // mitten hand with a thumb
      wood(ball(0.066, s.ball), { scale: [0.82, 1.18, 0.72], at: [0, -0.535, 0.115] }),
      wood(ball(0.03, [6, 4]), { scale: [0.85, 1.4, 0.85], rot: [0, 0, -side * 0.7], at: [-side * 0.052, -0.51, 0.13] }),
    ]);
  const finger = mergeParts([wood(cyl(0.02, 0.026, 0.11, 6), { at: [0, -0.64, 0.115] })]);

  const thigh = mergeParts([paint(lathe(THIGH, s.limb), trousers), ring(0.089, { at: [0, -0.02, 0] })]);
  const shin = mergeParts([
    paint(lathe(SHIN, s.limb), trousers),
    ring(0.07, { at: [0, -0.02, 0] }),
    paint(ball(0.09, s.ball), INK, { scale: [0.95, 0.55, 1.6], at: [0, -0.365, 0.06] }),
  ]);

  return { torso, head, leftArm: arm(-1), rightArm: arm(1), thigh, shin, finger };
}

/** Carved wooden wolf mask worn over the face (only shown to viewers allowed to know). */
export function buildWolfMaskGeometry(level: PuppetLevel) {
  const s = SEGMENTS[level];
  const p = (g: THREE.BufferGeometry, color: string, o?: Placement) => part(g, color, CELL_PAINT, o);
  const fur = '#4C4A47';
  const plate: Profile = [[0.205, -0.21], [0.248, -0.14], [0.264, -0.06], [0.262, 0.05], [0.263, 0.13], [0.236, 0.215]];
  // grey-stained wood: has to contrast with every skin tone so it never reads as a beard
  const carved = (g: THREE.BufferGeometry, o?: Placement) => part(g, '#77736C', CELL_WOOD, o);
  return mergeParts([
    carved(lathe(plate, s.head / 2, -1.55, 3.1)),
    carved(cyl(0.065, 0.14, 0.3, 6), { at: [0, -0.055, 0.34], rot: [Math.PI / 2, 0, 0], scale: [1, 0.8, 1] }),
    p(ball(0.05, s.ball), INK, { at: [0, -0.035, 0.49] }),
    p(cyl(0.12, 0.12, 0.012, 4), SON, { at: [0, -0.125, 0.33], scale: [0.8, 1, 1.2] }),
    ...[-1, 1].flatMap((x) => [
      p(new THREE.ConeGeometry(0.1, 0.3, 4), fur, { at: [x * 0.19, 0.32, 0.08], rot: [0.1, 0, -x * 0.4] }),
      p(new THREE.ConeGeometry(0.05, 0.18, 4), SON, { at: [x * 0.186, 0.31, 0.135], rot: [0.1, 0, -x * 0.4] }),
      p(new THREE.ConeGeometry(0.02, 0.09, 4), '#F5EFDC', { at: [x * 0.055, -0.145, 0.42], rot: [Math.PI, 0, 0] }),
      // ink eye patch and a slanting brow: the frown that makes it read as a wolf
      p(new THREE.CylinderGeometry(0.052, 0.052, 0.008, 8), INK, { at: [x * 0.088, 0.045, 0.247], rot: [Math.PI / 2, 0, -x * 0.34], scale: [1.35, 0.75, 1] }),
      p(new THREE.BoxGeometry(0.14, 0.032, 0.03), HOE, { at: [x * 0.095, 0.115, 0.262], rot: [0, x * 0.34, x * 0.45] }),
    ]),
  ]);
}

export const triangles = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
