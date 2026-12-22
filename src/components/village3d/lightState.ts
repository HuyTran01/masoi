/**
 * Phase lighting, sky, fog and blood-moon colors (art bible 1.1).
 * ANTI-LEAK: the input holds PUBLIC facts plus the viewer's own blindfold/death flags only.
 * Never add role, night step, awake actors, wolf count or night results here.
 */
import * as THREE from 'three';
import type { Phase } from '../../types/game';
import type { AgrouMapBiome } from '../../game/agrouMechanics';

export type LightName = 'night' | 'blind' | 'dawn' | 'day' | 'voting' | 'over' | 'death' | 'title';

export interface LightInput {
  phase: Phase;
  round: number;
  isTitleScreen: boolean;
  isBlindfolded: boolean;
  isDeathCinematic: boolean;
  mapBiome: AgrouMapBiome;
  /** Seconds since the current phase started, and the phase before it. */
  sincePhase: number;
  prevPhase: Phase | null;
  reducedMotion?: boolean;
}

const COLOR_KEYS = [
  'skyTop', 'skyMid', 'skyHorizon', 'hemiSky', 'hemiGround', 'sunColor', 'rimColor', 'moonDisc', 'moonHalo',
] as const;
const NUMBER_KEYS = [
  'hemi', 'sun', 'sunX', 'sunY', 'sunZ', 'rim', 'rimX', 'rimY', 'rimZ', 'fire', 'fireDist', 'fog', 'exposure', 'env',
  'moon', 'stars', 'night',
] as const;

export type LightState = { name: LightName; red: number; isDay: boolean } & Record<(typeof COLOR_KEYS)[number], THREE.Color> &
  Record<(typeof NUMBER_KEYS)[number], number>;

type Vec3 = [number, number, number];
interface Row {
  sky: [number, number, number];
  hemi: [number, number, number];
  sun: [number, number, Vec3];
  rim: [number, number, Vec3];
  fire: [number, number];
  fog: number;
  exposure: number;
  env: number;
  moon: number;
  stars: number;
}

const MOON_LIGHT_POS: Vec3 = [5.5, 24.6, -31];

const night: Row = {
  sky: [0x0c1430, 0x182450, 0x2c3a66], hemi: [0x5b74b0, 0x1e2233, 0.62],
  sun: [0xa9bfe8, 1.15, MOON_LIGHT_POS], rim: [0x9fc0ff, 1.5, [10, 12, -30]],
  fire: [22, 34], fog: 0.0085, exposure: 1.5, env: 0.35, moon: 1, stars: 1,
};

const ROWS: Record<LightName, Row> = {
  night,
  // Rim from the side so the two front puppets, seen from behind, get a cold edge instead of sinking into the yard.
  title: { ...night, fire: [22 * 1.2, 34], rim: [0x9fc0ff, 2.3, [-24, 9, 8]] },
  dawn: {
    sky: [0x33507f, 0xc98b7e, 0xf4b183], hemi: [0xe9b79a, 0x5a4636, 1.05],
    sun: [0xffc58a, 2.2, [30, 12, 6]], rim: [0xffd9b0, 0.4, [-15, 13, -18]],
    fire: [16, 30], fog: 0.006, exposure: 1.02, env: 0.4, moon: 0.35, stars: 0,
  },
  day: {
    sky: [0x2f78c4, 0x7db8e0, 0xf6ebcf], hemi: [0xdcebfa, 0xa58a62, 1.55],
    sun: [0xfff3d6, 3.3, [-10, 30, 9]], rim: [0xfff0d0, 0.45, [15, 13, -18]],
    fire: [3, 14], fog: 0.0022, exposure: 1.42, env: 0.45, moon: 0, stars: 0,
  },
  // Amber torch-lit dusk, deliberately unlike the red-moon night: the key light comes low from the camera
  // side so it lands on faces more than on the ground, and stays warm-white so clothing colours hold.
  voting: {
    sky: [0x2b2a55, 0x9a5a3a, 0xf0a447], hemi: [0xd9c3a8, 0x3a2c22, 0.85],
    sun: [0xffd2a0, 1.7, [-6, 8, 24]], rim: [0x9fc0ff, 1.3, [10, 12, -30]],
    fire: [17, 30], fog: 0.0055, exposure: 1.2, env: 0.4, moon: 0.9, stars: 0.15,
  },
  over: {
    sky: [0x243056, 0x6e5570, 0xd99a66], hemi: [0xc9a28c, 0x4a372a, 1.1],
    sun: [0xffc98f, 2.0, [24, 16, 12]], rim: [0xffd9a0, 0.5, [-15, 13, -18]],
    fire: [20, 32], fog: 0.0045, exposure: 1.03, env: 0.45, moon: 0.8, stars: 0.3,
  },
  blind: {
    sky: [0x04060c, 0x04060c, 0x04060c], hemi: [0x1a2238, 0x05060a, 0.02],
    sun: [0xa9bfe8, 0, MOON_LIGHT_POS], rim: [0x7e9ad0, 0, [-15, 13, 18]],
    fire: [8.5, 10.5], fog: 0.115, exposure: 1.0, env: 0.02, moon: 0, stars: 0,
  },
  death: {
    sky: [0x050308, 0x0a0610, 0x120a14], hemi: [0x4a4460, 0x0c080c, 0.16],
    sun: [0x8fa0c8, 0.2, MOON_LIGHT_POS], rim: [0xb8c4e8, 0.25, [0, 9, -14]],
    fire: [6, 12], fog: 0.085, exposure: 1.0, env: 0.15, moon: 0, stars: 0,
  },
};

/** Per-map tint (linear mix) and light multipliers (art bible 1.7). */
interface MapLook {
  fog: number;
  day?: [number, number];
  night?: [number, number];
  voting?: [number, number];
  sun?: number;
  hemiDay?: number;
  /** Exposure multipliers [day, night, voting], tuned from screenshot median luminance per map. */
  exposure?: [number, number, number];
}
export const MAP_LOOKS: Record<AgrouMapBiome, MapLook> = {
  san_dinh: { fog: 1.0, day: [0xbfdcef, 0.35] },
  forest: { fog: 1.3, day: [0xbfd8b0, 0.18], night: [0x14301f, 0.12], sun: 0.92, exposure: [1.45, 1.5, 1.65] },
  frostpeak: { fog: 1.1, day: [0xdcebf7, 0.25], night: [0x20406a, 0.15], sun: 0.88, hemiDay: 0.85, exposure: [1, 1.3, 1.9] },
  autumn: { fog: 1.0, day: [0xf3e2a8, 0.15], exposure: [1.4, 1.6, 1.75] },
  cau_vang: { fog: 0.8, day: [0xcfe6f5, 0.2], exposure: [0.82, 0.85, 1] },
  ha_long: { fog: 0.85, day: [0xcfede8, 0.2], night: [0x123845, 0.1], exposure: [0.95, 1.6, 1.5] },
  son_doong: { fog: 1.5, day: [0x5f7a6a, 0.45], night: [0x0f2024, 0.3], voting: [0x2a1c10, 0.2], sun: 0.55, hemiDay: 0.8, exposure: [1.4, 1.45, 1.35] },
  hoi_an: { fog: 0.95, day: [0xf7d9a0, 0.15], night: [0x2b2140, 0.1] },
};

/** Blood-moon amount for the public round number: 0 on night 1, 1 from night 5. */
export function moonRedness(round: number): number {
  const t = Math.min(1, Math.max(0, (round - 1) / 4));
  return t * t * (3 - 2 * t);
}

export function resolveLightName(i: LightInput): LightName {
  if (i.isTitleScreen) return 'title';
  if (i.isDeathCinematic) return 'death';
  if (i.phase === 'night') return i.isBlindfolded ? 'blind' : 'night';
  if (i.phase === 'day_voting') return 'voting';
  if (i.phase === 'game_over') return 'over';
  if (!i.reducedMotion && i.phase === 'day_discussion' && i.prevPhase === 'night' && i.sincePhase < 4) return 'dawn';
  return i.phase === 'lobby' ? 'night' : 'day';
}

const col = (hex: number) => new THREE.Color(hex);
const redden = (c: THREE.Color, to: number, t: number) => (t > 0 ? c.lerp(col(to), t) : c);

export function resolveLightState(i: LightInput): LightState {
  const name = resolveLightName(i);
  const row = ROWS[name];
  // Blood red belongs to the night only; the vote has its own amber look.
  const red = name === 'night' ? moonRedness(i.round) : 0;
  const state = {
    name,
    red,
    isDay: name === 'day' || name === 'dawn',
    skyTop: col(row.sky[0]), skyMid: col(row.sky[1]), skyHorizon: col(row.sky[2]),
    hemiSky: col(row.hemi[0]), hemiGround: col(row.hemi[1]), hemi: row.hemi[2],
    sunColor: col(row.sun[0]), sun: row.sun[1], sunX: row.sun[2][0], sunY: row.sun[2][1], sunZ: row.sun[2][2],
    rimColor: col(row.rim[0]), rim: row.rim[1], rimX: row.rim[2][0], rimY: row.rim[2][1], rimZ: row.rim[2][2],
    fire: row.fire[0], fireDist: row.fire[1], fog: row.fog, exposure: row.exposure, env: row.env,
    moon: row.moon, stars: row.stars,
    night: name === 'day' || name === 'dawn' || name === 'over' ? 0 : 1,
    moonDisc: col(0xf4ebd0), moonHalo: col(0xc9d6f2),
  } satisfies LightState;

  // Disc, halo and moon light go fully red; sky and hemisphere only 45% so night stays indigo.
  const discRed = name === 'voting' ? 0 : moonRedness(i.round);
  if (name === 'voting') {
    state.moonDisc.set(0xf6dc8e);
    state.moonHalo.set(0xe8b25a);
  }
  redden(state.moonDisc, 0xc4341f, discRed);
  redden(state.moonHalo, 0xd9482e, discRed);
  if (name === 'night') {
    redden(state.sunColor, 0xe0674a, red);
    state.sun -= 0.2 * red;
    state.exposure *= 1 + 0.16 * red; // blood-moon nights lose moonlight; keep the median readable
    redden(state.skyTop, 0x1e0a18, red * 0.45);
    redden(state.skyMid, 0x371429, red * 0.45);
    redden(state.skyHorizon, 0x5a2430, red * 0.45);
    redden(state.hemiSky, 0x8a4a5a, red * 0.45);
    redden(state.hemiGround, 0x24141a, red * 0.45);
  }

  if (name !== 'blind' && name !== 'death') {
    const look = MAP_LOOKS[i.mapBiome] ?? MAP_LOOKS.san_dinh;
    state.fog *= look.fog;
    state.exposure *= look.exposure?.[state.isDay ? 0 : name === 'voting' ? 2 : 1] ?? 1;
    const tint = state.isDay ? look.day : name === 'voting' ? look.voting : look.night;
    if (tint) for (const c of [state.skyTop, state.skyMid, state.skyHorizon]) c.lerp(col(tint[0]), tint[1]);
    if (state.isDay) {
      state.sun *= look.sun ?? 1;
      state.hemi *= look.hemiDay ?? 1;
    }
  }
  return state;
}

function transitionSeconds(from: LightName, to: LightName, reducedMotion: boolean): number {
  if (reducedMotion) return 0.15;
  if (from === 'blind' || to === 'blind') return 0.35;
  if (from === 'death' || to === 'death') return 0.4;
  if (to === 'dawn') return 0.8;
  if (from === 'dawn') return 2.0;
  if (to === 'night') return 1.8;
  return 1.6;
}

function copyState(into: LightState, from: LightState): LightState {
  for (const k of COLOR_KEYS) into[k].copy(from[k]);
  for (const k of NUMBER_KEYS) into[k] = from[k];
  into.name = from.name;
  into.red = from.red;
  into.isDay = from.isDay;
  return into;
}

const cloneState = (s: LightState): LightState => {
  const c = { ...s };
  for (const k of COLOR_KEYS) c[k] = s[k].clone();
  return c;
};

/** Eases every channel from what is currently shown to the newest target over a fixed time. */
export function createLightBlender() {
  let shown: LightState | null = null;
  let from: LightState | null = null;
  let t = 1;
  let dur = 1;
  let key = '';
  return (target: LightState, dt: number, reducedMotion = false): LightState => {
    const nextKey = `${target.name}|${target.red}|${target.fog}|${target.skyHorizon.getHex()}`;
    if (!shown || !from) {
      shown = cloneState(target);
      from = cloneState(target);
      key = nextKey;
      return shown;
    }
    if (nextKey !== key) {
      key = nextKey;
      copyState(from, shown);
      dur = transitionSeconds(shown.name, target.name, reducedMotion);
      t = 0;
    }
    if (t >= 1) return copyState(shown, target);
    t = Math.min(1, t + dt / dur);
    const e = t * t * (3 - 2 * t);
    for (const k of COLOR_KEYS) shown[k].lerpColors(from[k], target[k], e);
    for (const k of NUMBER_KEYS) shown[k] = from[k] + (target[k] - from[k]) * e;
    shown.name = target.name;
    shown.red = target.red;
    shown.isDay = target.isDay;
    return shown;
  };
}
