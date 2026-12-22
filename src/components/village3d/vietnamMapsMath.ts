import type { AgrouMapBiome } from '../../game/agrouMechanics';
import type { EnvObstacle } from '../../game/fpvCamera';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ============================================================================
// 1. CẦU VÀNG (BÀ NÀ HILLS, ĐÀ NẴNG) — MONUMENTAL CURVED BRIDGE & TERRACE MATH
// ============================================================================

export const CAU_VANG_BRIDGE = {
  centerX: 0,
  centerZ: -2.4,
  radius: 19.6,
  halfWidth: 2.55,
  startAngle: Math.PI * 0.05, // Sweeping West terrace approach
  endAngle: Math.PI * 0.95, // Sweeping East terrace approach
  peakHeight: 2.85,
} as const;

export function getCauVangBridgePoint(t: number): {
  x: number;
  y: number;
  z: number;
  angle: number;
  radialX: number;
  radialZ: number;
} {
  const angle = lerp(CAU_VANG_BRIDGE.startAngle, CAU_VANG_BRIDGE.endAngle, clamp(t, 0, 1));
  const radialX = -Math.cos(angle);
  const radialZ = -Math.sin(angle);
  const x = CAU_VANG_BRIDGE.centerX + radialX * CAU_VANG_BRIDGE.radius;
  const z = CAU_VANG_BRIDGE.centerZ + radialZ * CAU_VANG_BRIDGE.radius;
  const arch = Math.sin(clamp(t, 0, 1) * Math.PI);
  const y = CAU_VANG_BRIDGE.peakHeight * Math.pow(arch, 1.3);
  return { x, y, z, angle, radialX, radialZ };
}

/**
 * Returns deck elevation info if (x, z) lies on the walkable Golden Bridge or its ramps.
 */
export function queryCauVangBridgeSurface(
  x: number,
  z: number
): { onBridge: boolean; deckY: number; t: number; radialOffset: number } {
  const dx = x - CAU_VANG_BRIDGE.centerX;
  const dz = z - CAU_VANG_BRIDGE.centerZ;
  const dist = Math.hypot(dx, dz);
  const radialOffset = dist - CAU_VANG_BRIDGE.radius;
  const angle = Math.atan2(-dz, -dx);
  const t =
    (angle - CAU_VANG_BRIDGE.startAngle) /
    (CAU_VANG_BRIDGE.endAngle - CAU_VANG_BRIDGE.startAngle);
  const onBridge =
    t >= -0.04 &&
    t <= 1.04 &&
    Math.abs(radialOffset) <= CAU_VANG_BRIDGE.halfWidth + 0.14;
  const clampedT = clamp(t, 0, 1);
  const arch = Math.sin(clampedT * Math.PI);
  const deckY = CAU_VANG_BRIDGE.peakHeight * Math.pow(arch, 1.3);
  return { onBridge, deckY, t: clampedT, radialOffset };
}

/**
 * Underlying natural mountain terrain height for Cầu Vàng (used for terrain mesh vertices —
 * does NOT include the elevated bridge deck so the misty cloud gorge drops dramatically beneath!).
 */
export function sampleCauVangBaseTerrain(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);

  // Broad flat mountain garden clearing for campfire & seats
  if (r < 11.4) return 0;

  let h = 0;

  // Expanded walkable Bà Nà summit garden terrace on South / East / West out to r ~ 36m!
  if (z > -12.5 && r < 37.5) {
    const gardenBlend = smoothstep(r, 11.4, 20.0) * (1 - smoothstep(r, 31.5, 37.5));
    h += gardenBlend * (0.36 + Math.sin(x * 0.12) * 0.18 + Math.cos(z * 0.12) * 0.15);
    // Gentle elevated southern Le Jardin d'Amour flower terrace overlook
    if (z > 16.0) {
      const southTerrace = smoothstep(z, 16.0, 25.0) * (1 - smoothstep(r, 32.0, 38.0));
      h += southTerrace * 1.15;
    }
  }

  // Dramatic deep mountain gorge north beneath the Golden Bridge & giant stone hands
  const bridgeDist = Math.hypot(x - CAU_VANG_BRIDGE.centerX, z - CAU_VANG_BRIDGE.centerZ);
  const underBridgeGorge =
    smoothstep(-z, 11.5, 18.0) *
    smoothstep(bridgeDist, 14.5, 19.5) *
    (1 - smoothstep(bridgeDist, 52.0, 68.0));
  h -= underBridgeGorge * 12.2;

  // Deep valley around outer perimeter beyond walkable garden edge (r > 35m)
  const northDrop = smoothstep(-z, 15.5, 28.0);
  const outerDrop = smoothstep(r, 35.0, 46.0);
  const valleyRing = Math.max(northDrop * 0.94, outerDrop) * (1 - smoothstep(r, 52.0, 68.0));
  h -= valleyRing * 8.4;

  // Distant towering Truong Son / Bà Nà mountain peaks framing 360° horizon
  const ridgeStart = z < -10 ? 58.0 : 48.0;
  if (r > ridgeStart) {
    const ridgeT = smoothstep(r, ridgeStart, 82.0);
    const peaks =
      1.0 +
      0.55 * Math.sin(angle * 4.0 + 0.6) +
      0.32 * Math.cos(angle * 7.0 - 0.5) +
      0.22 * Math.sin(angle * 11.0 + 1.2);
    h += ridgeT * 18.5 * peaks;
  }

  // Keep west/east bridge landing plazas flush at y = 0 where bridge approaches touch ground
  const westLanding = Math.hypot(x + 19.2, z + 5.2);
  const eastLanding = Math.hypot(x - 19.2, z + 5.2);
  const landingBlend = Math.max(
    1 - smoothstep(westLanding, 3.0, 6.8),
    1 - smoothstep(eastLanding, 3.0, 6.8)
  );
  if (landingBlend > 0) {
    h = lerp(h, 0.0, landingBlend);
  }

  return h;
}

export function sampleCauVangWalkHeight(x: number, z: number, currentY?: number): number {
  const bridge = queryCauVangBridgeSurface(x, z);
  if (bridge.onBridge) {
    // Prevent players beneath the bridge gorge from snapping +20m upward onto the deck
    if (currentY !== undefined && bridge.deckY - currentY > 2.2) {
      return sampleCauVangBaseTerrain(x, z);
    }
    return bridge.deckY;
  }
  return sampleCauVangBaseTerrain(x, z);
}

// ============================================================================
// 2. VỊNH HẠ LONG (QUẢNG NINH) — SWIMMABLE EMERALD BAY, PIERS & KARST ISLETS
// ============================================================================

export const HA_LONG_WATER_Y = -0.68;
export const HA_LONG_PIER_Y = 0.24;

/**
 * Verified open-water coordinates for anchored white 3-deck Hạ Long overnight cruises
 * and orbiting traditional brown-sail wooden junks — guaranteed collision-free with
 * each other, karsts, piers, Hòn Trống Mái, and Đảo Ti Tốp at every timestamp!
 */
export const HA_LONG_ANCHORED_CRUISES: ReadonlyArray<{
  x: number;
  z: number;
  rotY: number;
  scale: number;
}> = [
  { x: -25, z: -64, rotY: 0.52, scale: 1.15 },
  { x: 26, z: -66, rotY: -0.58, scale: 1.22 },
  { x: 52, z: -40, rotY: -1.15, scale: 1.05 },
  { x: -50, z: -34, rotY: 1.08, scale: 1.02 },
];

export const HA_LONG_JUNK_ROUTES: ReadonlyArray<{
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  scale: number;
}> = [
  // North-west bay channel, west of the moon notch (clear of Hòn Trống Mái & both white cruises)
  { cx: -12.0, cz: -48.0, rx: 7.0, rz: 3.0, speed: 0.08, phase: 0.4, scale: 1.12 },
  // East open sea channel (clearly separated from karst (33.5, 4.5) & NE cruise (52, -40)!)
  { cx: 51.0, cz: -10.0, rx: 4.5, rz: 10.5, speed: -0.072, phase: 1.9, scale: 1.04 },
  // South-East open bay channel (clearly separated from sandbar (0, 28), Ti Tốp (-28, 34) & lookouts!)
  { cx: 24.5, cz: 32.5, rx: 10.5, rz: 5.0, speed: 0.076, phase: 3.7, scale: 1.0 },
];

/**
 * Checks whether (x, z) is on one of the walkable wooden piers / floating Cửa Vạn boardwalks.
 */
export function queryHaLongPierSurface(x: number, z: number): { onPier: boolean; deckY: number } {
  // West pier connecting islet (-10.6, -5.0) -> north-west dock (-14.8, -19.5)
  const onWestPier = x >= -15.2 && x <= -11.0 && z >= -19.5 && z <= -5.0;
  // East pier connecting islet (+10.6, -5.0) -> north-east dock (+14.8, -19.5)
  const onEastPier = x >= 11.0 && x <= 15.2 && z >= -19.5 && z <= -5.0;
  // North cross-dock boardwalk across Cửa Vạn floating village lagoon
  const onNorthBoardwalk = x >= -15.2 && x <= 15.2 && z >= -19.5 && z <= -15.8;
  // Extended North-East pearl farm floating dock (swim or walk from east pier!)
  const onPearlDock = x >= 15.0 && x <= 25.5 && z >= -19.2 && z <= -15.8;
  // South-west wooden fishing jetty extending into the emerald lagoon
  const onSwJetty = x >= -17.5 && x <= -10.2 && z >= 4.2 && z <= 7.8;
  // Walkable wooden gangplank aprons bridging the narrow gaps between piers & the 4 Cửa Vạn floating house decks
  const onHouseApron =
    (x >= -10.8 && x <= -4.2 && z >= -21.0 && z <= -19.4) ||
    (x >= 3.9 && x <= 10.5 && z >= -21.0 && z <= -19.4) ||
    (x >= -17.0 && x <= -15.0 && z >= -15.6 && z <= -10.0) ||
    (x >= 19.9 && x <= 25.5 && z >= -20.5 && z <= -19.1);

  if (onWestPier || onEastPier || onNorthBoardwalk || onPearlDock || onSwJetty || onHouseApron) {
    const r = Math.hypot(x, z);
    const ramp = smoothstep(r, 10.4, 12.2);
    return { onPier: true, deckY: lerp(0.0, HA_LONG_PIER_Y, ramp) };
  }
  return { onPier: false, deckY: 0 };
}

export function sampleHaLongBaseTerrain(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Broad flat sandy-limestone central campfire islet
  if (r < 11.4) return 0;

  // Natural rocky causeway & elevated limestone lookout on South-East (x ~ +10..+24, z ~ +1..+15)
  const distLookout = Math.hypot((x - 18.0) / 1.2, (z - 8.2) / 1.05);
  const lookoutMask = 1 - smoothstep(distLookout, 4.2, 8.6);
  const causewayMask =
    (1 - smoothstep(Math.abs(z - (x - 9.5) * 0.65), 2.2, 4.6)) *
    smoothstep(x, 8.5, 11.5) *
    (1 - smoothstep(x, 18.0, 22.5));

  // South-west sandy beach cove leading to limestone sea arch (x ~ -16, z ~ +11)
  const distCove = Math.hypot((x + 15.2) / 1.25, (z - 10.2) / 1.15);
  const coveMask = 1 - smoothstep(distCove, 4.0, 7.8);

  // Swim-destination North-West sandy karst beach grotto (x ~ -27, z ~ -25) — players can SWIM out here!
  const distNwBeach = Math.hypot((x + 26.5) / 1.2, (z + 24.5) / 1.1);
  const nwBeachMask = 1 - smoothstep(distNwBeach, 4.2, 8.2);

  // Swim-destination South coral sandbar (x ~ 0, z ~ +28) — players can swim south and climb onto it!
  const distSouthBar = Math.hypot(x / 1.5, (z - 28.0) / 0.9);
  const southBarMask = 1 - smoothstep(distSouthBar, 4.0, 7.8);

  // Base islet shoreline gently sloping into deep swimmable emerald bay floor (-2.55m)
  const isletMask = 1 - smoothstep(r, 11.5, 14.8);
  let h = lerp(-2.55, 0.0, isletMask);

  if (causewayMask > 0 || lookoutMask > 0) {
    const landBlend = clamp(Math.max(causewayMask, lookoutMask), 0, 1);
    const lookoutHeight = 0.25 + (1 - smoothstep(distLookout, 0.5, 5.8)) * 1.45;
    h = Math.max(h, lerp(-2.55, lookoutHeight, landBlend));
  }

  if (coveMask > 0) {
    h = Math.max(h, lerp(-2.55, 0.08, coveMask));
  }

  if (nwBeachMask > 0) {
    h = Math.max(h, lerp(-2.55, 0.28, nwBeachMask));
  }

  if (southBarMask > 0) {
    h = Math.max(h, lerp(-2.55, 0.14, southBarMask));
  }

  return h;
}

export function sampleHaLongWalkHeight(x: number, z: number): number {
  const pier = queryHaLongPierSurface(x, z);
  const base = sampleHaLongBaseTerrain(x, z);
  if (pier.onPier) {
    return Math.max(base, pier.deckY);
  }
  return base;
}

// ============================================================================
// 3. HANG SƠN ĐOÒNG (PHONG NHA) — COLOSSAL CATHEDRAL CAVE, SWIMMABLE RIVER & GARDEN OF EDAM
// ============================================================================

export const SON_DOONG_WATER_Y = -0.22;

export function getSonDoongStreamZ(x: number): number {
  return -14.2 + Math.sin(x * 0.12) * 1.85 + Math.cos(x * 0.06) * 0.65;
}

export const SON_DOONG_STEPPING_STONES: ReadonlyArray<{ x: number; z: number; r: number }> = [
  // West stepping-stone ford
  { x: -6.8, z: -11.6, r: 1.15 },
  { x: -6.5, z: -13.3, r: 1.15 },
  { x: -6.2, z: -15.0, r: 1.15 },
  { x: -5.9, z: -16.8, r: 1.15 },
  // East stepping-stone ford
  { x: 5.6, z: -11.4, r: 1.15 },
  { x: 5.8, z: -13.1, r: 1.15 },
  { x: 6.0, z: -14.8, r: 1.15 },
  { x: 6.2, z: -16.5, r: 1.15 },
];

export function sampleSonDoongTerrain(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Broad natural limestone rock terrace around central campfire
  if (r < 11.4) return 0;

  let h = 0;

  // Undulating cave floor across the expanded colossal cavern (out to r = 35m!)
  const floorBlend = smoothstep(r, 11.4, 24.0);
  h += floorBlend * (0.34 + Math.sin(x * 0.14 + 0.4) * 0.22 + Math.cos(z * 0.13) * 0.2);

  // Underground Jungle Mound ("Garden of Edam") bathed in the doline skylight (centered at x=+2.0, z=-23.5)
  const distJungle = Math.hypot((x - 2.0) / 1.35, z + 23.5);
  const jungleMound = Math.exp(-Math.pow(distJungle / 7.8, 2)) * 2.25;
  h += jungleMound;

  // East terraced Green Gour travertine rimstone shelf (x > 13, z in -7..14)
  const eastShelf =
    smoothstep(x, 12.5, 21.0) * (1 - smoothstep(Math.abs(z - 3.0), 8.5, 16.0));
  h += eastShelf * 0.85;

  // South-west elevated expedition camp beach & rock overlook
  const swShelf =
    smoothstep(-x, 12.0, 19.5) * smoothstep(z, 5.0, 14.0) * (1 - smoothstep(r, 27.0, 35.0));
  h += swShelf * 0.72;

  // Carve DEEP swimmable turquoise underground cave river channel (-1.42m center depth!)
  const streamZ = getSonDoongStreamZ(x);
  const distStream = Math.abs(z - streamZ);
  if (distStream < 3.8 && Math.abs(x) < 34.0) {
    const channelT = 1 - smoothstep(distStream, 1.35, 3.8);
    h = lerp(h, -1.42, channelT);
  }

  // Natural flat limestone stepping stones across the deep cave river (walkable/jumpable!)
  for (let i = 0; i < SON_DOONG_STEPPING_STONES.length; i++) {
    const st = SON_DOONG_STEPPING_STONES[i];
    const sd = Math.hypot(x - st.x, z - st.z);
    if (sd < st.r + 0.35) {
      const stBlend = 1 - smoothstep(sd, st.r * 0.7, st.r + 0.35);
      h = Math.max(h, lerp(h, 0.08, stBlend));
    }
  }

  // Rising outer cave walls beyond r = 35.2m so giant cavern floor curves into cathedral walls
  if (r > 35.2) {
    const wallT = smoothstep(r, 35.2, 54.0);
    h += wallT * 18.0;
  }

  return h;
}

// ============================================================================
// 4. PHỐ CỔ HỘI AN (QUẢNG NAM) — HERITAGE QUARTER, SWIMMABLE HOÀI RIVER & CHÙA CẦU
// ============================================================================

export const HOI_AN_CANAL = {
  centerZ: -17.6,
  halfWidth: 3.55,
  waterY: -0.54,
} as const;

/**
 * Checks if (x, z) is on Chùa Cầu (Japanese Covered Bridge) or the East Timber Footbridge.
 */
export function queryHoiAnBridgeSurface(
  x: number,
  z: number
): { onBridge: boolean; isChuaCau: boolean; deckY: number } {
  // Chùa Cầu (Lai Viễn Kiều): centered at x = 0, spans z in [-23.0, -12.2], walkable width 4.6m
  if (Math.abs(x) <= 2.35 && z >= -23.0 && z <= -12.2) {
    const u = (z - -23.0) / (-12.2 - -23.0); // 0..1
    const arch = Math.sin(clamp(u, 0, 1) * Math.PI);
    return { onBridge: true, isChuaCau: true, deckY: 1.48 * Math.pow(arch, 1.2) };
  }
  // East Wooden Footbridge: centered at x = +18.0, spans z in [-22.4, -12.8], walkable width 3.6m
  if (Math.abs(x - 18.0) <= 1.9 && z >= -22.4 && z <= -12.8) {
    const u = (z - -22.4) / (-12.8 - -22.4);
    const arch = Math.sin(clamp(u, 0, 1) * Math.PI);
    return { onBridge: true, isChuaCau: false, deckY: 0.92 * Math.pow(arch, 1.2) };
  }
  return { onBridge: false, isChuaCau: false, deckY: 0 };
}

export function sampleHoiAnBaseTerrain(x: number, z: number): number {
  const distCanal = Math.abs(z - HOI_AN_CANAL.centerZ);
  if (distCanal < HOI_AN_CANAL.halfWidth + 0.7) {
    const bankT =
      1 - smoothstep(distCanal, HOI_AN_CANAL.halfWidth - 0.6, HOI_AN_CANAL.halfWidth + 0.7);
    // Deep enough (-1.75m bed vs -0.54m waterY -> 1.21m water depth) to swim smoothly in Hoài River!
    return lerp(0.0, -1.75, bankT);
  }
  return 0.0;
}

export function sampleHoiAnWalkHeight(x: number, z: number, currentY?: number): number {
  const bridge = queryHoiAnBridgeSurface(x, z);
  if (bridge.onBridge) {
    // Keep swimmers underneath Chùa Cầu / East Bridge in the river instead of snapping onto the deck
    if (currentY !== undefined && bridge.deckY - currentY > 0.75) {
      return sampleHoiAnBaseTerrain(x, z);
    }
    return bridge.deckY;
  }
  return sampleHoiAnBaseTerrain(x, z);
}

// ============================================================================
// UNIFIED HELPERS: EXPANDED WALK RADIUS, WATER SURFACE QUERY & TERRAIN DISPATCH
// ============================================================================

/** Sân Đình: flat courtyard with one lotus pond (art bible 1.6). */
export const SAN_DINH_POND = { x: 7, z: -16.5, rx: 3.25, rz: 1.8 };
export const SAN_DINH_WATER_Y = -0.25;
export const SAN_DINH_POND_BED_Y = -0.9;
const sanDinhPondDist = (x: number, z: number) =>
  Math.hypot((x - SAN_DINH_POND.x) / SAN_DINH_POND.rx, (z - SAN_DINH_POND.z) / SAN_DINH_POND.rz);
export const isInSanDinhPond = (x: number, z: number) => sanDinhPondDist(x, z) < 1;
export function sampleSanDinhTerrain(x: number, z: number): number {
  const d = sanDinhPondDist(x, z);
  return d >= 1 ? 0 : SAN_DINH_POND_BED_Y * Math.min(1, (1 - d) / 0.3);
}

export function isVietnameseMapBiome(biome: AgrouMapBiome): boolean {
  return (
    biome === 'san_dinh' ||
    biome === 'cau_vang' ||
    biome === 'ha_long' ||
    biome === 'son_doong' ||
    biome === 'hoi_an'
  );
}

/**
 * Significantly expanded playable exploration radius across ALL 7 maps!
 */
export function getBiomeMaxWalkRadius(biome: AgrouMapBiome): number {
  if (biome === 'san_dinh') return 32.0;
  if (biome === 'cau_vang') return 42.0;
  if (biome === 'ha_long') return 48.0;
  if (biome === 'son_doong') return 35.5;
  if (biome === 'hoi_an') return 40.0;
  if (biome === 'autumn') return 46.0;
  if (biome === 'frostpeak') return 44.0;
  return 44.0; // forest
}

/**
 * Returns the world-space water surface Y elevation at `(x, z)` if water is present there,
 * or `null` on dry land/biomes without deep water. Drives realistic swimming & wading physics!
 */
export function sampleWaterSurfaceY(
  x: number,
  z: number,
  biome: AgrouMapBiome,
  autumnRiverCenterZ?: number
): number | null {
  if (biome === 'san_dinh') return isInSanDinhPond(x, z) ? SAN_DINH_WATER_Y : null;
  if (biome === 'ha_long') {
    const bedY = sampleHaLongBaseTerrain(x, z);
    return bedY < HA_LONG_WATER_Y + 0.05 ? HA_LONG_WATER_Y : null;
  }
  if (biome === 'hoi_an') {
    const distCanal = Math.abs(z - HOI_AN_CANAL.centerZ);
    return distCanal < HOI_AN_CANAL.halfWidth + 0.45 ? HOI_AN_CANAL.waterY : null;
  }
  if (biome === 'son_doong') {
    const distStream = Math.abs(z - getSonDoongStreamZ(x));
    if (distStream < 3.6 && Math.abs(x) < 34.0) {
      return SON_DOONG_WATER_Y;
    }
    return null;
  }
  if (biome === 'autumn') {
    const riverZ =
      autumnRiverCenterZ ?? -16.2 + Math.sin(x * 0.095) * 2.4 + Math.cos(x * 0.045) * 0.95;
    return Math.abs(z - riverZ) < 3.35 ? -0.22 : null;
  }
  if (biome === 'frostpeak') {
    const distTarn = Math.hypot(x - 14.5, z + 11.5);
    return distTarn < 4.55 ? -0.34 : null;
  }
  return null;
}

export function sampleVietnameseWalkHeight(
  x: number,
  z: number,
  biome: AgrouMapBiome,
  currentY?: number
): number {
  if (biome === 'san_dinh') return sampleSanDinhTerrain(x, z);
  if (biome === 'cau_vang') return sampleCauVangWalkHeight(x, z, currentY);
  if (biome === 'ha_long') return sampleHaLongWalkHeight(x, z);
  if (biome === 'son_doong') return sampleSonDoongTerrain(x, z);
  if (biome === 'hoi_an') return sampleHoiAnWalkHeight(x, z, currentY);
  return 0;
}

export function sampleVietnameseBaseTerrain(x: number, z: number, biome: AgrouMapBiome): number {
  if (biome === 'san_dinh') return sampleSanDinhTerrain(x, z);
  if (biome === 'cau_vang') return sampleCauVangBaseTerrain(x, z);
  if (biome === 'ha_long') return sampleHaLongBaseTerrain(x, z);
  if (biome === 'son_doong') return sampleSonDoongTerrain(x, z);
  if (biome === 'hoi_an') return sampleHoiAnBaseTerrain(x, z);
  return 0;
}

// ============================================================================
// DETERMINISTIC 3D HEIGHT-AWARE OBSTACLE BUILDERS FOR EACH VIETNAMESE MAP
// ============================================================================

export function buildSanDinhObstacles(): EnvObstacle[] {
  const obs: EnvObstacle[] = [
    { kind: 'obb', x: -9, z: -24, hx: 7.5, hz: 4.5, rotY: 0.36, baseY: -0.5, topY: 8.2 },
    { kind: 'circle', x: -16.5, z: -12.5, r: 1.7, baseY: -0.5, topY: 11 },
    { kind: 'circle', x: 14.2, z: -8.5, r: 1.15, baseY: -0.5, topY: 0.75 },
    { kind: 'circle', x: 18.5, z: 8, r: 1.6, baseY: -0.5, topY: 3.2 },
    { kind: 'circle', x: -12, z: -14.5, r: 0.28, baseY: -0.5, topY: 1.6 },
    { kind: 'circle', x: -2.6, z: -18, r: 0.28, baseY: -0.5, topY: 1.6 },
  ];
  return obs; // the bamboo ring sits past the 32m walk radius, so it needs no collider
}

export function buildCauVangObstacles(): EnvObstacle[] {
  const obs: EnvObstacle[] = [];

  // 1. Bridge inner & outer golden titanium railings (impassable safety railings along the elevated deck!)
  const segments = 20;
  const railOffsetOuter = CAU_VANG_BRIDGE.halfWidth + 0.25;
  const railOffsetInner = -(CAU_VANG_BRIDGE.halfWidth + 0.25);
  for (let i = 0; i < segments; i++) {
    const tMid = (i + 0.5) / segments;
    const pt = getCauVangBridgePoint(tMid);
    const radialAngle = Math.atan2(pt.radialZ, pt.radialX);
    const segArcLen =
      (CAU_VANG_BRIDGE.radius * (CAU_VANG_BRIDGE.endAngle - CAU_VANG_BRIDGE.startAngle)) /
      segments;
    for (const rOff of [railOffsetOuter, railOffsetInner]) {
      if (rOff < 0 && (i === 0 || i === segments - 1)) continue;
      const rx = CAU_VANG_BRIDGE.centerX + pt.radialX * (CAU_VANG_BRIDGE.radius + rOff);
      const rz = CAU_VANG_BRIDGE.centerZ + pt.radialZ * (CAU_VANG_BRIDGE.radius + rOff);
      obs.push({
        kind: 'obb',
        x: rx,
        z: rz,
        hx: 0.24,
        hz: segArcLen * 0.56,
        rotY: -radialAngle,
        baseY: pt.y - 0.5,
        topY: pt.y + 4.0, // Safety railing keeps players safely on bridge over deep gorge
      });
    }
  }

  // 2. Decorative low marble planters & benches (JUMPABLE & STANDABLE ON TOP! topY = 0.72..0.95)
  const lowPlanters: Array<[number, number, number, number]> = [
    [-13.5, -2.6, 0.95, 0.82],
    [13.5, -2.6, 0.95, 0.82],
    [-15.5, 8.2, 1.3, 0.86],
    [15.5, 8.2, 1.3, 0.86],
    [-8.5, 16.5, 1.35, 0.92],
    [8.5, 16.5, 1.35, 0.92],
    [-22.0, 12.0, 1.25, 0.95],
    [22.0, 12.0, 1.25, 0.95],
    [0, 23.5, 1.9, 0.98], // Central Le Jardin d'Amour ornate garden fountain basin!
  ];
  for (const [px, pz, pr, topY] of lowPlanters) {
    const gy = sampleCauVangBaseTerrain(px, pz);
    obs.push({ kind: 'circle', x: px, z: pz, r: pr, baseY: gy - 0.4, topY: gy + topY });
  }

  // 3. Tall ornamental stone gate pillars flanking the West & East bridge entrances (solid, impassable)
  for (const gx of [-17.2, 17.2]) {
    obs.push({ kind: 'circle', x: gx, z: -2.0, r: 0.65, baseY: -0.5, topY: 5.5 });
  }

  // 4. Natural cliff-edge stone balustrade ring on South / East / West (expanded to r = 34.5m!)
  const cliffBarriers = 26;
  for (let i = 0; i < cliffBarriers; i++) {
    const ang = -0.1 + (i / (cliffBarriers - 1)) * (Math.PI + 0.2);
    const bx = Math.cos(ang) * 34.5;
    const bz = Math.sin(ang) * 34.5;
    obs.push({
      kind: 'obb',
      x: bx,
      z: bz,
      hx: 0.5,
      hz: 2.5,
      rotY: -ang,
      baseY: -2.0,
      topY: 12.0,
    });
  }

  // 5. North gorge parapet wall just south of the drop (keeps lower viewing terrace safe)
  obs.push({ kind: 'obb', x: 0, z: -14.2, hx: 10.6, hz: 0.38, rotY: 0, baseY: -1.0, topY: 10.0 });
  obs.push({ kind: 'obb', x: -13.2, z: -12.0, hx: 3.2, hz: 0.38, rotY: 0.52, baseY: -1.0, topY: 10.0 });
  obs.push({ kind: 'obb', x: 13.2, z: -12.0, hx: 3.2, hz: 0.38, rotY: -0.52, baseY: -1.0, topY: 10.0 });

  // 5b. Diagonal E/W outer cliff flank barriers closing the gap between cliff ring (r=34.5) and bridge outer rail
  obs.push({ kind: 'obb', x: -28.2, z: -4.6, hx: 6.3, hz: 0.45, rotY: 0.194, baseY: -2.0, topY: 10.0 });
  obs.push({ kind: 'obb', x: 28.2, z: -4.6, hx: 6.3, hz: 0.45, rotY: -0.194, baseY: -2.0, topY: 10.0 });
  // Inner gorge lip connectors bridging wing parapets to inner bridge entrance rails (clear of deck)
  obs.push({ kind: 'obb', x: -16.3, z: -8.75, hx: 0.32, hz: 1.85, rotY: 0.18, baseY: -1.0, topY: 10.0 });
  obs.push({ kind: 'obb', x: 16.3, z: -8.75, hx: 0.32, hz: 1.85, rotY: -0.18, baseY: -1.0, topY: 10.0 });

  // 6. Giant Stone Hands (under-deck palm/forearm stays strictly below deckY; outer fingers & inner thumb clear of bridge deck)
  const stoneHands: Array<{ t: number; side: -1 | 1 }> = [
    { t: 0.37, side: -1 },
    { t: 0.63, side: 1 },
  ];
  for (const { t, side } of stoneHands) {
    const pt = getCauVangBridgePoint(t);
    const radialAng = Math.atan2(pt.radialZ, pt.radialX);
    // Under-deck palm/wrist mass (never blocks bridge deck at pt.y)
    obs.push({ kind: 'circle', x: pt.x, z: pt.z, r: 4.1, baseY: -22.0, topY: pt.y - 1.05 });
    // Outer 4 colossal fingers rising outside the outer bridge railing
    const outerR = CAU_VANG_BRIDGE.radius + 4.4;
    obs.push({
      kind: 'obb',
      x: CAU_VANG_BRIDGE.centerX + pt.radialX * outerR,
      z: CAU_VANG_BRIDGE.centerZ + pt.radialZ * outerR,
      hx: 0.95,
      hz: 4.2,
      rotY: -radialAng,
      baseY: pt.y - 2.5,
      topY: pt.y + 9.5,
    });
    // Inner giant stone thumb positioned inward of inner railing (r ≈ 18m from origin, clear of seat circle & deck)
    const thumbX = pt.x + side * 3.25 * pt.radialZ - 4.18 * pt.radialX;
    const thumbZ = pt.z - side * 3.25 * pt.radialX - 4.18 * pt.radialZ;
    obs.push({
      kind: 'circle',
      x: thumbX,
      z: thumbZ,
      r: 1.15,
      baseY: pt.y - 2.5,
      topY: pt.y + 7.2,
    });
  }

  // 7. Ga Marseille Cable Car Station hall + stone podium on South-West terrace
  obs.push({ kind: 'obb', x: -15.5, z: 36.5, hx: 9.8, hz: 5.6, rotY: 0.22, baseY: -6.0, topY: 13.0 });

  return obs;
}

export function buildHaLongObstacles(): EnvObstacle[] {
  const obs: EnvObstacle[] = [];

  // 1. Cửa Vạn Floating Village Wooden Houses (solid structures, players walk around & swim past them!)
  obs.push({ kind: 'obb', x: -7.5, z: -22.2, hx: 3.2, hz: 2.1, rotY: 0.04, baseY: -1.5, topY: 4.2 });
  obs.push({ kind: 'obb', x: 7.2, z: -22.2, hx: 3.2, hz: 2.1, rotY: -0.04, baseY: -1.5, topY: 4.2 });
  obs.push({ kind: 'obb', x: -18.8, z: -12.8, hx: 2.3, hz: 2.7, rotY: 0.12, baseY: -1.5, topY: 4.2 });
  obs.push({ kind: 'obb', x: 22.8, z: -21.8, hx: 2.8, hz: 2.0, rotY: -0.1, baseY: -1.5, topY: 4.0 });

  // 2. Jumpable low wooden pier mooring bollards & fish crates on docks (topY = 0.72..0.85 -> JUMP OVER or STAND ON!)
  const dockProps: Array<[number, number, number, number]> = [
    [-14.6, -16.4, 0.38, 0.78],
    [14.6, -16.4, 0.38, 0.78],
    [-11.5, -16.4, 0.38, 0.78],
    [11.5, -16.4, 0.38, 0.78],
    [-14.5, -9.2, 0.52, 0.82],
    [14.5, -9.2, 0.52, 0.82],
    [20.2, -16.6, 0.58, 0.84],
  ];
  for (const [px, pz, pr, topY] of dockProps) {
    obs.push({ kind: 'circle', x: px, z: pz, r: pr, baseY: -0.2, topY });
  }

  // 3. NO invisible water walls! Players can jump off ANY pier or walk off the beach directly into emerald water & SWIM!
  // Solid Limestone Sea-Arch Pillars & Coastal Boulders (low boulders jumpable, tall arch pillars solid!)
  obs.push({ kind: 'circle', x: -19.2, z: 13.0, r: 2.0, baseY: -3.0, topY: 14.0 });
  obs.push({ kind: 'circle', x: -13.4, z: 14.6, r: 1.75, baseY: -3.0, topY: 14.0 });
  obs.push({ kind: 'circle', x: 21.8, z: 10.2, r: 1.65, baseY: -1.0, topY: 1.35 }); // Jumpable coastal rock!
  obs.push({ kind: 'circle', x: 14.2, z: 12.2, r: 1.2, baseY: -0.5, topY: 0.95 }); // Jumpable rock!

  // 4. Solid Karst Island bases within swimmable range (Hòn Trống Mái & inner bay karsts)
  obs.push({ kind: 'circle', x: -5.5, z: -34.5, r: 3.1, baseY: -3.0, topY: 22.0 }); // Hòn Trống (Rooster)
  obs.push({ kind: 'circle', x: 1.2, z: -34.5, r: 2.9, baseY: -3.0, topY: 22.0 }); // Hòn Mái (Hen)
  obs.push({ kind: 'circle', x: 27.5, z: -30.5, r: 4.8, baseY: -3.0, topY: 26.0 });
  obs.push({ kind: 'circle', x: -32.0, z: -8.0, r: 4.5, baseY: -3.0, topY: 24.0 });
  obs.push({ kind: 'circle', x: 33.5, z: 4.5, r: 4.4, baseY: -3.0, topY: 24.0 });
  // Đảo Ti Tốp iconic beach karst island on South-West bay (inner edge ~26.8m, clear of campfire circle)
  obs.push({ kind: 'circle', x: -28.0, z: 34.0, r: 17.2, baseY: -3.0, topY: 28.0 });

  return obs;
}

export function buildSonDoongObstacles(): EnvObstacle[] {
  const obs: EnvObstacle[] = [];

  // 1. Towering "Hand of Dog" & "Wedding Cake" iconic stalagmites & giant calcite columns (tall impassable)
  const tallFormations: Array<[number, number, number]> = [
    [-16.5, -18.2, 3.45], // Monumental "Hand of Dog" stalagmite (matches 3.4m terraced base)
    [-20.5, -5.5, 2.2],
    [-22.0, 4.2, 2.3],
    [-16.8, 16.5, 2.0],
    [-7.0, 22.5, 2.2],
    [6.5, 23.0, 2.2],
    [18.8, 16.2, 2.2],
    [22.5, 5.2, 2.3],
    [22.0, -5.2, 2.2],
    [18.5, -19.5, 2.4],
    [-3.6, -26.8, 1.85],
    [8.8, -26.5, 3.6], // Iconic tiered "Wedding Cake" stalagmite (matches 3.4m sculpted base)
    // Giant "Garden of Edam" jungle tree trunks across the sunlit doline mound
    [2.2, -25.2, 1.25],
    [-4.2, -24.5, 0.72],
    [8.2, -24.0, 0.72],
    [-1.5, -28.8, 0.72],
    [5.8, -28.4, 0.72],
  ];
  for (const [rx, rz, rr] of tallFormations) {
    obs.push({ kind: 'circle', x: rx, z: rz, r: rr, baseY: -2.0, topY: 25.0 });
  }

  // 2. Jumpable / Climbable mossy limestone cave boulders (topY = 0.78..1.12m above floor!)
  const lowBoulders: Array<[number, number, number, number]> = [
    [-12.8, 11.4, 1.25, 0.88],
    [13.4, 10.8, 1.3, 0.92],
    [-11.8, -8.5, 1.15, 0.82],
    [12.5, -8.2, 1.2, 0.85],
    [-1.2, -20.5, 1.3, 0.95],
    [5.8, -20.8, 1.2, 0.88],
  ];
  for (const [bx, bz, br, h] of lowBoulders) {
    const gy = sampleSonDoongTerrain(bx, bz);
    obs.push({ kind: 'circle', x: bx, z: bz, r: br, baseY: gy - 0.5, topY: gy + h });
  }

  // 3. Expedition camp dome tents on South-West sandy rock shelf (solid tents)
  obs.push({ kind: 'obb', x: -16.8, z: 9.2, hx: 1.55, hz: 1.95, rotY: 0.62, baseY: -0.5, topY: 2.2 });
  obs.push({ kind: 'obb', x: -19.8, z: 12.6, hx: 1.45, hz: 1.75, rotY: 0.92, baseY: -0.5, topY: 2.1 });

  // 4. 360-degree continuous colossal limestone cathedral cave wall ring (center r=35.4, inner face r=33.4 matches buttresses)
  const wallCount = 32;
  for (let i = 0; i < wallCount; i++) {
    const ang = (i / wallCount) * Math.PI * 2;
    obs.push({
      kind: 'obb',
      x: Math.cos(ang) * 35.4,
      z: Math.sin(ang) * 35.4,
      hx: 2.0,
      hz: 4.0,
      rotY: -ang,
      baseY: -3.0,
      topY: 45.0,
    });
  }

  return obs;
}

export function buildHoiAnObstacles(): EnvObstacle[] {
  const obs: EnvObstacle[] = [];

  // 1. Low Carved Stone Hoài River Embankment Curbs (topY = 0.22m so swimmers can climb out anywhere along both banks,
  //    plus 2m-wide low carved stone boat-landing steps at x = -8.5 & +8.5 [topY = 0.08m]!)
  // South bank (z = -13.8): leaves Chùa Cầu ([-2.35, +2.35]) and East Bridge ([+16.1, +19.9]) completely open!
  for (const bankZ of [-13.8, -21.4]) {
    obs.push({ kind: 'obb', x: -22.6, z: bankZ, hx: 13.1, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.22 });
    obs.push({ kind: 'obb', x: -8.5, z: bankZ, hx: 1.0, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.08 });
    obs.push({ kind: 'obb', x: -5.1, z: bankZ, hx: 2.4, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.22 });
    obs.push({ kind: 'obb', x: 5.05, z: bankZ, hx: 2.45, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.22 });
    obs.push({ kind: 'obb', x: 8.5, z: bankZ, hx: 1.0, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.08 });
    obs.push({ kind: 'obb', x: 12.65, z: bankZ, hx: 3.15, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.22 });
    obs.push({ kind: 'obb', x: 28.5, z: bankZ, hx: 8.3, hz: 0.36, rotY: 0, baseY: -1.5, topY: 0.22 });
  }

  // 2. Chùa Cầu (Lai Viễn Kiều) solid wooden side walls & roof pillars (walkable interior width 4.4m;
  //    baseY = 0.35 blocks bridge walkers at feetY >= 0 while letting river swimmers at feetY = -1.6 swim straight under the arch!)
  obs.push({ kind: 'obb', x: -2.55, z: -17.6, hx: 0.32, hz: 5.2, rotY: 0, baseY: 0.35, topY: 5.2 });
  obs.push({ kind: 'obb', x: 2.55, z: -17.6, hx: 0.32, hz: 5.2, rotY: 0, baseY: 0.35, topY: 5.2 });

  // 3. East Timber Footbridge side railings (baseY = 0.35 keeps river channel underneath swimmable!)
  obs.push({ kind: 'obb', x: 15.9, z: -17.6, hx: 0.24, hz: 4.5, rotY: 0, baseY: 0.35, topY: 2.2 });
  obs.push({ kind: 'obb', x: 20.1, z: -17.6, hx: 0.24, hz: 4.5, rotY: 0, baseY: 0.35, topY: 2.2 });

  // 3b. Moored Hoài River Wooden Sampan Boats (exact match to buildHoiAnMap sampanSpecs; topY = 1.4 keeps camera out of canopy)
  for (const [bx, bz, brot] of [
    [-10.2, -16.6, 1.48],
    [-19.5, -18.5, 1.62],
    [8.8, -17.2, -1.52],
    [25.2, -18.0, 1.58],
  ] as const) {
    obs.push({
      kind: 'obb',
      x: bx,
      z: bz,
      hx: 0.82,
      hz: 2.95,
      rotY: brot,
      baseY: -1.8,
      topY: 1.4,
    });
  }

  // 4. Expanded Historic Mustard-Yellow Tube Shophouses (Nhà Ống) enclosing wide walkable streets!
  // West street shophouse row (pushed out to x = -25.5 so wide lantern boulevard is walkable!)
  obs.push({ kind: 'obb', x: -26.5, z: -5.5, hx: 3.4, hz: 6.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  obs.push({ kind: 'obb', x: -26.5, z: 8.2, hx: 3.4, hz: 6.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  obs.push({ kind: 'obb', x: -26.5, z: 21.5, hx: 3.4, hz: 5.8, rotY: 0, baseY: -0.5, topY: 8.5 });
  // East street shophouse row (x = +27.5)
  obs.push({ kind: 'obb', x: 27.5, z: -4.8, hx: 3.4, hz: 6.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  obs.push({ kind: 'obb', x: 27.5, z: 9.2, hx: 3.4, hz: 6.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  obs.push({ kind: 'obb', x: 27.5, z: 22.0, hx: 3.4, hz: 5.6, rotY: 0, baseY: -0.5, topY: 8.5 });
  // South heritage plaza shophouse row (z = +26.5) with central lantern archway
  obs.push({ kind: 'obb', x: -13.5, z: 26.8, hx: 7.4, hz: 3.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  obs.push({ kind: 'obb', x: 13.5, z: 26.8, hx: 7.4, hz: 3.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  // North bank shophouses across the Hoài River (z = -31.0 -> spacious 9.5m north riverside promenade!)
  obs.push({ kind: 'obb', x: -14.5, z: -31.2, hx: 10.5, hz: 3.2, rotY: 0, baseY: -0.5, topY: 8.5 });
  // East row: one storey inside the moon notch, two storeys beyond it.
  obs.push({ kind: 'obb', x: 5.65, z: -31.2, hx: 4.65, hz: 3.2, rotY: 0, baseY: -0.5, topY: 3.0 });
  obs.push({ kind: 'obb', x: 17.15, z: -31.2, hx: 6.85, hz: 3.2, rotY: 0, baseY: -0.5, topY: 8.5 });

  // 5. Jumpable Lantern Market Stalls, Tea Tables & Terracotta Bonsai Planters (topY = 0.72..0.98!)
  obs.push({ kind: 'obb', x: -14.8, z: 12.6, hx: 1.7, hz: 1.05, rotY: 0.5, baseY: -0.2, topY: 0.96 });
  obs.push({ kind: 'obb', x: 14.8, z: 12.8, hx: 1.7, hz: 1.05, rotY: -0.5, baseY: -0.2, topY: 0.96 });
  obs.push({ kind: 'obb', x: -18.5, z: -6.2, hx: 1.5, hz: 0.95, rotY: 0, baseY: -0.2, topY: 0.92 });
  obs.push({ kind: 'obb', x: 19.2, z: -6.2, hx: 1.5, hz: 0.95, rotY: 0, baseY: -0.2, topY: 0.92 });
  obs.push({ kind: 'circle', x: -12.6, z: -10.2, r: 0.75, baseY: -0.2, topY: 0.78 });
  obs.push({ kind: 'circle', x: 10.4, z: -10.2, r: 0.75, baseY: -0.2, topY: 0.78 });
  // Spaced cleanly outside Chùa Cầu SW/SE corners (0.98m walkway clear of pillar wall)
  obs.push({ kind: 'circle', x: -4.25, z: -11.6, r: 0.62, baseY: -0.2, topY: 1.05 }); // Guardian Dog pedestal
  obs.push({ kind: 'circle', x: 4.25, z: -11.6, r: 0.62, baseY: -0.2, topY: 1.05 }); // Guardian Monkey pedestal

  return obs;
}
