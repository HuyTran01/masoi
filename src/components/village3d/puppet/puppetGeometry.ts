/**
 * Puppet meshes: one merged geometry per rigid joint, vertex-coloured, UVs into the face atlas.
 * Pure three.js (no canvas, no DOM). ANTI-LEAK: inputs are seat look + wardrobe only.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AgrouHatId } from '../../../game/agrouMechanics';
import {
  BRASS, BUILDS, HEAD_PROFILE, HOE, INK, SKINS, SON,
  lacquer, mixHex, puppetCosmetics, puppetLook, type Profile, type PuppetCosmetics, type PuppetLook,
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
const SLEEVE: Profile = [UPPER_ARM[0], UPPER_ARM[1], UPPER_ARM[2], UPPER_ARM[4], [0, 0.028]];

/** Face texture coordinates come from the profile point index, so the seam sits at the nape. */
function headShell(seg: number, color: string, face: number) {
  return part(lathe(HEAD_PROFILE, seg, Math.PI), color, face);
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
  const parts = uprightHat(hat, level);
  if (hat === 'witch' || hat === 'straw' || hat === 'pirate' || hat === 'knight') {
    // the cone hat is the widest, so it rides higher and further back
    const [tilt, lift] = hat === 'straw' ? [-0.32, 0.235] : [-0.24, 0.19];
    for (const g of parts) g.translate(0, -0.18, 0).rotateX(tilt).translate(0, lift, -0.015);
  }
  // open headbands leave the crown of the head bare: give it hair
  if (hat === 'antlers' || hat === 'crown') {
    parts.push(part(new THREE.SphereGeometry(0.262, SEGMENTS[level].head, 4, 0, Math.PI * 2, 0, Math.PI * 0.3), INK, CELL_PAINT, { at: [0, 0.062, -0.006], rot: [-0.22, 0, 0] }));
  }
  return parts;
}

/** Lacquered-wood hats. Brims stay above y = .14 so brows and eyes are never covered. */
function uprightHat(hat: AgrouHatId, level: PuppetLevel): THREE.BufferGeometry[] {
  const s = SEGMENTS[level];
  const p = (g: THREE.BufferGeometry, color: string, o?: Placement) => part(g, color, CELL_PAINT, o);
  const brass = (g: THREE.BufferGeometry, o?: Placement) => part(g, BRASS, CELL_BRASS, o);
  if (hat === 'witch') {
    const brim = cyl(0.42, 0.44, 0.03, s.head);
    const pos = brim.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > 0.3) pos.setY(i, pos.getY(i) + 0.03 * Math.sin(3 * Math.atan2(pos.getX(i), pos.getZ(i))));
    }
    brim.computeVertexNormals();
    return [
      p(brim, '#4A2D6E', { at: [0, 0.19, 0] }),
      p(new THREE.ConeGeometry(0.245, 0.5, s.torso), '#4A2D6E', { at: [0, 0.45, -0.04], rot: [-0.16, 0, -0.1] }),
      brass(cyl(0.228, 0.25, 0.06, s.torso, true), { at: [0, 0.24, -0.002] }),
    ];
  }
  if (hat === 'knight') {
    return [
      p(lathe([[0.27, 0.17], [0.255, 0.26], [0.19, 0.34], [0.08, 0.385], [0, 0.39]], s.torso), SON),
      p(lathe([[0.2, 0.19], [0.36, 0.165], [0.355, 0.19], [0.25, 0.22]], s.torso), HOE),
      brass(cyl(0.02, 0.035, 0.05, 8), { at: [0, 0.405, 0] }),
      brass(ball(0.045, s.ball), { at: [0, 0.45, 0] }),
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
    ];
  }
  if (hat === 'antlers') {
    const wood = '#3A2A22';
    const branch = (x: number, y: number, len: number, tilt: number) =>
      p(cyl(0.017, 0.032, len, 6), wood, { at: [x, y, 0], rot: [0, 0, tilt] });
    return [
      p(cyl(0.205, 0.245, 0.07, s.torso, true), wood, { at: [0, 0.23, 0] }),
      ...[-1, 1].flatMap((x) => [
        branch(x * 0.23, 0.4, 0.4, -x * 0.5),
        branch(x * 0.36, 0.47, 0.18, -x * 1.45),
        branch(x * 0.26, 0.54, 0.16, x * 0.25),
      ]),
    ];
  }
  if (hat === 'pirate') {
    // Tricorn: an upturned wall pushed into three corners, around a crown that swallows the head.
    const tricorn = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const c = Math.cos(3 * Math.atan2(pos.getX(i), pos.getZ(i)));
        const k = 1 + 0.17 * c;
        pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) + (pos.getY(i) > 0 ? 0.06 * (1 - c) : 0), pos.getZ(i) * k);
      }
      g.computeVertexNormals();
      return g;
    };
    const wall = () => tricorn(cyl(0.37, 0.25, 0.11, s.head, true));
    return [
      p(wall(), '#26221F', { at: [0, 0.23, 0] }),
      p(wall(), '#26221F', { at: [0, 0.228, 0], scale: [0.96, 1, 0.96] }),
      brass(tricorn(cyl(0.374, 0.366, 0.02, s.head, true)), { at: [0, 0.29, 0] }),
      p(new THREE.SphereGeometry(0.245, s.torso, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#26221F', { at: [0, 0.19, 0], scale: [1, 0.85, 1] }),
      brass(ball(0.045, s.ball), { at: [0, 0.33, 0.24] }),
    ];
  }
  if (hat === 'crown') {
    return [
      brass(cyl(0.232, 0.224, 0.1, s.torso, true), { at: [0, 0.25, 0] }),
      brass(cyl(0.224, 0.232, 0.1, s.torso, true), { at: [0, 0.25, 0], scale: [0.97, 1, 0.97] }),
      p(cyl(0.225, 0.225, 0.02, s.torso), SON, { at: [0, 0.245, 0] }),
      ...[0, 1, 2, 3, 4, 5].map((k) => {
        const a = (k / 6) * Math.PI * 2;
        return brass(new THREE.ConeGeometry(0.052, 0.15, 4), { at: [Math.sin(a) * 0.225, 0.35, Math.cos(a) * 0.225] });
      }),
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
  `${level}|${st.build}|${st.hair}|${st.face}|${st.skin}|${st.hat}|${st.cloakColor}`;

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
  const radiusAt = (y: number) => {
    const t = build.torso;
    for (let i = 2; i < t.length; i++) {
      if (t[i][1] >= y) return THREE.MathUtils.lerp(t[i - 1][0], t[i][0], (y - t[i - 1][1]) / Math.max(0.001, t[i][1] - t[i - 1][1]));
    }
    return t[t.length - 1][0];
  };
  const band = (y: number, h: number, color: string) =>
    paint(cyl(radiusAt(y + h / 2) + 0.006, radiusAt(y - h / 2) + 0.006, h, s.torso, true), color, { at: [0, y, 0] });

  const torso = mergeParts([
    paint(lathe(build.torso, s.torso), cloak),
    paint(cyl(hemR + 0.007, hemR + 0.007, 0.04, s.torso, true), mixHex(cloak, HOE, 0.55), { at: [0, hemY + 0.03, 0] }),
    band(0.1, 0.07, INK),
    paint(cyl(0.1, 0.125, 0.06, s.torso, true), mixHex(cloak, HOE, 0.55), { at: [0, neckTop - 0.06, 0] }),
    paint(cyl(0.19, 0.16, 0.13, s.limb, true), trousers, { at: [0, -0.07, 0.02] }),
    part(ball(0.032, [6, 4]), BRASS, CELL_BRASS, { at: [0, 0.1, radiusAt(0.1) + 0.012] }),
  ]);

  const head = mergeParts([
    headShell(s.head, skin, style.face),
    ...(style.hat === 'none' ? hairParts(style.hair, level) : hatParts(style.hat, level)),
  ]);

  const arm = (side: -1 | 1) =>
    mergeParts([
      paint(lathe(SLEEVE, s.limb), cloak),
      paint(lathe(SLEEVE, s.limb), cloak, { scale: [0.86, 0.86, 0.86], rot: [-0.35, 0, 0], at: [0, -0.28, 0.03] }),
      ring(0.064, { at: [0, -0.475, 0.1], rot: [-0.35, 0, 0] }, mixHex(cloak, HOE, 0.55)),
      ring(0.076, { at: [0, -0.005, 0] }),
      wood(ball(0.064, s.ball), { at: [0, -0.52, 0.11] }),
      ...(side === 1 ? [wood(cyl(0.02, 0.026, 0.07, 6), { at: [0, -0.59, 0.115] })] : []),
    ]);

  const thigh = mergeParts([paint(lathe(THIGH, s.limb), trousers), ring(0.089, { at: [0, -0.02, 0] })]);
  const shin = mergeParts([
    paint(lathe(SHIN, s.limb), trousers),
    ring(0.07, { at: [0, -0.02, 0] }),
    paint(ball(0.09, s.ball), INK, { scale: [0.95, 0.55, 1.6], at: [0, -0.365, 0.06] }),
  ]);

  return { torso, head, leftArm: arm(-1), rightArm: arm(1), thigh, shin };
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
