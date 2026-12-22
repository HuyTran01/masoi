import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AGROU_BIOMES, AgrouMapBiome } from '../../game/agrouMechanics';
import type { EnvObstacle } from '../../game/fpvCamera';
import {
  createAnimatedWaterShaderMaterial,
  createBroadleafClusterTexture,
  createCraggyMountainTexture,
  createHoiAnPlasterTexture,
  createHopeaPlankTexture,
  createLimestoneStrataTexture,
  createPalmFrondTexture,
  createPhotorealSkyShaderMaterial,
  createPineBoughTexture,
  createSoftSmokeTexture,
  createSoftSunbeamTexture,
  createStoneTexture,
  createStylizedFlameTexture,
  createTerrainBumpTexture,
  createTerrainDetailTexture,
  createWaterRippleTexture,
  createWeatheredHandStoneTexture,
  createWoodGrainTexture,
  createYinYangRoofTexture,
} from './stylizedAssets';
import { resolveLightState, type LightState } from './lightState';
import { buildSanDinhMap } from './buildSanDinhMap';
import { createRealisticFoliageLibrary } from './buildRealisticFoliage';
import { buildScenicBackdrops } from './buildScenicBackdrop';
import { buildCauVangMap } from './buildCauVangMap';
import { buildHaLongMap } from './buildHaLongMap';
import { buildSonDoongMap } from './buildSonDoongMap';
import { buildHoiAnMap } from './buildHoiAnMap';
import {
  HOI_AN_CANAL,
  buildCauVangObstacles,
  buildHaLongObstacles,
  buildHoiAnObstacles,
  buildSanDinhObstacles,
  buildSonDoongObstacles,
  getSonDoongStreamZ,
  isVietnameseMapBiome,
  queryCauVangBridgeSurface,
  sampleVietnameseBaseTerrain,
  sampleVietnameseWalkHeight,
} from './vietnamMapsMath';

export type { EnvObstacle };

export interface AgrouEnvironmentHandle {
  campfireHitbox: THREE.Mesh;
  fireLight: THREE.PointLight;
  getObstacles: (biome: AgrouMapBiome) => readonly EnvObstacle[];
  update: (params: {
    biomeKey: AgrouMapBiome;
    isDay: boolean;
    isNightBlindfolded: boolean;
    isTitleScreen: boolean;
    isVotingPhase: boolean;
    isAbstaining: boolean;
    hoveredCampfire: boolean;
    elapsed: number;
    simDt: number;
    dt: number;
    isSoftwareGl: boolean;
    isPortrait?: boolean;
    light: LightState;
    ringRadius: number;
    reducedMotion?: boolean;
  }) => void;
  dispose: () => void;
}

// Deterministic pseudo-random helper for repeatable organic placement
function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Winding river center Z as a function of X for the Riverside Meadow biome (pushed back to expand walkable clearing)
export function getRiverCenterZ(x: number): number {
  return -16.2 + Math.sin(x * 0.095) * 2.4 + Math.cos(x * 0.045) * 0.95;
}

// Moon notch (art bible 1.2): keep terrain low around azimuth +10deg (from -Z) behind the camp.
function lowerInMoonNotch(x: number, z: number, h: number): number {
  if (z >= -14 || h <= 1.6) return h; // 1.6m ground + grass tufts stays under 3m
  const off = Math.abs(THREE.MathUtils.radToDeg(Math.atan2(x, -z)) - 10);
  return THREE.MathUtils.lerp(1.6, h, THREE.MathUtils.smoothstep(off, 8, 14));
}

// Draw-call saver for static props: geometry+material repeated >= 6 times becomes an InstancedMesh,
// the remaining meshes sharing a material are merged. Single meshes are left untouched (safe to animate).
function batchStaticMeshes(
  group: THREE.Group,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): void {
  group.updateMatrixWorld(true);
  const toLocal = group.matrixWorld.clone().invert();
  type Item = { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.Material; matrix: THREE.Matrix4 };
  const found: Item[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const matrix = toLocal.clone().multiply(mesh.matrixWorld);
    if (!Array.isArray(mesh.material)) {
      found.push({ mesh, geo: mesh.geometry, mat: mesh.material, matrix });
      return;
    }
    // Split multi-material meshes into one piece per material group.
    const flat = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    for (const part of flat.groups) {
      const geo = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(flat.attributes)) {
        const a = attr as THREE.BufferAttribute;
        const arr = a.array.slice(part.start * a.itemSize, (part.start + part.count) * a.itemSize);
        geo.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
      }
      found.push({ mesh, geo: trackGeo(geo), mat: mesh.material[part.materialIndex ?? 0], matrix });
    }
  });

  const bucket = (items: Item[], key: (i: Item) => string) => {
    const map = new Map<string, Item[]>();
    for (const it of items) {
      const k = `${it.mat.uuid}|${it.mesh.castShadow}|${it.mesh.receiveShadow}|${key(it)}`;
      const list = map.get(k);
      if (list) list.push(it);
      else map.set(k, [it]);
    }
    return [...map.values()];
  };
  const place = (out: THREE.Mesh, from: THREE.Mesh) => {
    out.castShadow = from.castShadow;
    out.receiveShadow = from.receiveShadow;
    group.add(out);
  };

  const rest: Item[] = [];
  for (const items of bucket(found, (i) => i.geo.uuid)) {
    if (items.length < 6) {
      rest.push(...items);
      continue;
    }
    const inst = new THREE.InstancedMesh(items[0].geo, items[0].mat, items.length);
    items.forEach((it, i) => inst.setMatrixAt(i, it.matrix));
    inst.computeBoundingSphere();
    for (const it of items) it.mesh.removeFromParent();
    place(inst, items[0].mesh);
  }
  for (const items of bucket(rest, (i) => Object.keys(i.geo.attributes).sort().join())) {
    if (items.length < 2) {
      // A lone piece of a split multi-material mesh still has to be re-added.
      if (items[0].geo !== items[0].mesh.geometry) {
        const single = new THREE.Mesh(items[0].geo, items[0].mat);
        single.applyMatrix4(items[0].matrix);
        items[0].mesh.removeFromParent();
        place(single, items[0].mesh);
      }
      continue;
    }
    const parts = items.map((it) =>
      (it.geo.index ? it.geo.toNonIndexed() : it.geo.clone()).applyMatrix4(it.matrix)
    );
    const merged = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    for (const it of items) it.mesh.removeFromParent();
    place(new THREE.Mesh(trackGeo(merged), items[0].mat), items[0].mesh);
  }
}

// Identically built props each create their own materials; point the copies at the first one's set.
function shareMaterials(first: THREE.Object3D, copy: THREE.Object3D): void {
  const mats: THREE.Material[] = [];
  first.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) mats.push((o as THREE.Mesh).material as THREE.Material);
  });
  let i = 0;
  copy.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mats[i++];
  });
}

// Procedural sculpted low-poly terrain height function
export function sampleTerrainHeight(x: number, z: number, biome: AgrouMapBiome): number {
  if (isVietnameseMapBiome(biome)) {
    return sampleVietnameseWalkHeight(x, z, biome);
  }

  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);

  // Expanded flat playable campfire clearing inside r <= 11.4m so 10-20 players & free walking have plenty of room
  if (r < 11.4) {
    const ripple = (hash2(Math.round(x * 2), Math.round(z * 2)) - 0.5) * 0.025;
    return r < 3.5 ? 0 : ripple * Math.min(1, (r - 3.5) / 7.9);
  }

  if (biome === 'autumn') {
    const riverZ = getRiverCenterZ(x);
    const distRiver = Math.abs(z - riverZ);
    let h = 0;

    // Gentle meadow roll outside expanded clearing
    const outerBlend = THREE.MathUtils.smoothstep(r, 11.4, 21.0);
    h += outerBlend * (0.22 + Math.sin(x * 0.11) * 0.18 + Math.cos(z * 0.1) * 0.16);

    // Sweeping rolling emerald hills behind the river
    if (z < riverZ - 2.4) {
      const hillDepth = Math.min(1, (riverZ - 2.4 - z) / 28);
      const centralHill = Math.exp(-Math.pow((x + 3.0) / 18, 2)) * 3.4;
      const rightHill = Math.exp(-Math.pow((x - 18.0) / 18, 2)) * 3.1;
      const farRidge = Math.sin(x * 0.075 + 0.8) * 0.95 + 1.65;
      h += hillDepth * (farRidge + centralHill + rightHill);

      if (x < -14) {
        const bluffFactor = THREE.MathUtils.smoothstep(-x, 14, 30) * THREE.MathUtils.smoothstep(-z, 17, 32);
        const rawBluff = bluffFactor * 10.2;
        h += Math.floor(rawBluff / 1.7) * 1.55 + (rawBluff % 1.7) * 0.4;
      }
    } else if (z > 18) {
      const backRoll = THREE.MathUtils.smoothstep(z, 18, 48);
      h += backRoll * (2.4 + Math.sin(x * 0.1) * 0.75);
    }

    if (Math.abs(x) > 20 && z > riverZ - 2) {
      h += THREE.MathUtils.smoothstep(Math.abs(x), 20, 46) * 2.0;
    }
    h = lowerInMoonNotch(x, z, h);

    // Carve smooth swimmable river channel (-1.28m bed vs -0.22m water surface -> 1.06m deep!)
    if (distRiver < 3.7) {
      const bankT = 1 - THREE.MathUtils.smoothstep(distRiver, 1.35, 3.7);
      h = THREE.MathUtils.lerp(h, -1.28, bankT);
    }

    return h;
  }

  if (biome === 'frostpeak') {
    // FROSTPEAK NORDIC CITADEL ('frostpeak'): flat clearing + sunken swimmable glacial tarn + stepped jagged peaks
    const frostRing = THREE.MathUtils.smoothstep(r, 11.8, 23.0);
    let h = frostRing * (0.65 + Math.cos(x * 0.16) * 0.22 + Math.sin(z * 0.15) * 0.22);

    // Sunken swimmable glacial tarn basin on the right-back flank (x ~ 14.5, z ~ -11.5, -1.36m deep!)
    const distTarn = Math.hypot(x - 14.5, z + 11.5);
    if (distTarn < 6.4) {
      const tarnT = 1 - THREE.MathUtils.smoothstep(distTarn, 2.2, 6.4);
      h = THREE.MathUtils.lerp(h, -1.36, tarnT);
    }

    // Stepped jagged alpine mountain ridges ringing the polar summit
    if (r > 21.5) {
      const peakT = THREE.MathUtils.smoothstep(r, 21.5, 52.0);
      const jagged =
        1.0 +
        0.55 * Math.abs(Math.sin(angle * 5.0 + 0.4)) +
        0.3 * Math.cos(angle * 9.0 - 0.8);
      const northWall = z < -10 ? 1.65 : 0.9;
      const rawPeak = peakT * 7.8 * jagged * northWall;
      h += Math.floor(rawPeak / 1.4) * 1.15 + (rawPeak % 1.4) * 0.55;
    }

    return lowerInMoonNotch(x, z, h);
  }

  // REDWOOD FOREST CAMP ('forest'): gentle mossy forest hollow
  const forestRing = THREE.MathUtils.smoothstep(r, 12.2, 27.0);
  let h = forestRing * (0.38 + Math.sin(x * 0.11 + 0.5) * 0.26 + Math.cos(z * 0.11) * 0.24);

  if (r > 25.0) {
    const ridgeT = THREE.MathUtils.smoothstep(r, 25.0, 56.0);
    const undulating = 1.0 + 0.32 * Math.sin(angle * 4.0 + 0.7) + 0.18 * Math.cos(angle * 7.0);
    const backBoost = z < -14 ? 1.25 : 0.78;
    h += ridgeT * 4.8 * undulating * backBoost;
  }

  return lowerInMoonNotch(x, z, h);
}

// Create a soft radial glow texture via HTML Canvas (zero external asset requests)
function createRadialGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, innerColor);
    grad.addColorStop(0.32, midColor);
    grad.addColorStop(0.68, outerColor);
    grad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Create lush curved multi-blade storybook grass tuft BufferGeometry (9 arching 2-segment blades with root-to-tip vertex shading!)
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const bladeSpecs = [
    { angle: 0.0, lean: 0.24, h: 0.72, w: 0.082, ox: 0.0, oz: 0.0 },
    { angle: 0.72, lean: 0.29, h: 0.58, w: 0.072, ox: 0.09, oz: 0.06 },
    { angle: 1.44, lean: 0.26, h: 0.68, w: 0.078, ox: -0.07, oz: 0.08 },
    { angle: 2.16, lean: 0.31, h: 0.52, w: 0.068, ox: -0.11, oz: -0.04 },
    { angle: 2.88, lean: 0.25, h: 0.64, w: 0.075, ox: 0.06, oz: -0.09 },
    { angle: 3.6, lean: 0.32, h: 0.48, w: 0.066, ox: 0.12, oz: -0.02 },
    { angle: 4.32, lean: 0.27, h: 0.62, w: 0.074, ox: -0.04, oz: -0.11 },
    { angle: 5.04, lean: 0.3, h: 0.54, w: 0.07, ox: -0.09, oz: 0.05 },
    { angle: 5.76, lean: 0.22, h: 0.66, w: 0.076, ox: 0.04, oz: 0.1 },
  ];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const v3 = new THREE.Vector3();
  const v4 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ca: [number, number, number],
    cb: [number, number, number],
    cc: [number, number, number]
  ) => {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2).normalize();
    // Tilt normal softly upward so grass catches warm sunlit sky lighting naturally
    n.lerp(new THREE.Vector3(0, 1, 0), 0.45).normalize();
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    colors.push(...ca, ...cb, ...cc);
  };

  const cRoot: [number, number, number] = [0.48, 0.54, 0.38];
  const cMid: [number, number, number] = [0.85, 0.92, 0.72];
  const cTip: [number, number, number] = [1.14, 1.18, 0.88];

  for (const b of bladeSpecs) {
    const ca = Math.cos(b.angle);
    const sa = Math.sin(b.angle);
    const midW = b.w * 0.58;
    const midLean = b.lean * 0.36;
    const midH = b.h * 0.54;

    v0.set(b.ox - sa * b.w, 0, b.oz + ca * b.w);
    v1.set(b.ox + sa * b.w, 0, b.oz - ca * b.w);
    v2.set(b.ox + ca * midLean - sa * midW, midH, b.oz + sa * midLean + ca * midW);
    v3.set(b.ox + ca * midLean + sa * midW, midH, b.oz + sa * midLean - ca * midW);
    v4.set(b.ox + ca * b.lean, b.h, b.oz + sa * b.lean);

    pushTri(v0, v1, v2, cRoot, cRoot, cMid);
    pushTri(v1, v3, v2, cRoot, cMid, cMid);
    pushTri(v2, v3, v4, cMid, cMid, cTip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

// Create lush multi-frond low-poly fern cluster geometry (6 arching serrated fronds)
function createFernClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const v3 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2).normalize();
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
  };

  const frondCount = 7;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.25;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const len = 0.85 + (f % 3) * 0.22;
    const peakH = 0.42 + (f % 2) * 0.14;
    const wMid = 0.22;

    // Arching 2-segment diamond frond
    v0.set(ca * 0.06, 0.02, sa * 0.06);
    v1.set(ca * len * 0.48 - sa * wMid, peakH, sa * len * 0.48 + ca * wMid);
    v2.set(ca * len * 0.48 + sa * wMid, peakH, sa * len * 0.48 - ca * wMid);
    v3.set(ca * len, peakH * 0.48, sa * len);

    pushTri(v0, v1, v2);
    pushTri(v1, v3, v2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

// Build an authentic Agrou low-poly A-frame canvas expedition tent (Image 2 & 4)
function createCanvasTent(variant: 'light' | 'dark'): {
  tent: THREE.Group;
  leftFlap: THREE.Mesh;
  rightFlap: THREE.Mesh;
} {
  const tent = new THREE.Group();
  const canvasColor = variant === 'light' ? 0xb5ada0 : 0xa39d92;
  const sideWallColor = variant === 'light' ? 0x4b4642 : 0x353c45;
  const trimColor = 0x26292e;

  const canvasMat = new THREE.MeshStandardMaterial({
    color: canvasColor,
    roughness: 0.96,
    metalness: 0.0,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: sideWallColor,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x1a1715,
    roughness: 1.0,
    flatShading: true,
  });
  const woodPoleMat = new THREE.MeshStandardMaterial({
    color: 0x4e3522,
    roughness: 0.92,
    flatShading: true,
  });
  const ropeMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.95,
  });

  const width = variant === 'light' ? 2.45 : 2.8;
  const length = variant === 'light' ? 3.5 : 3.9;
  const wallH = variant === 'light' ? 0.65 : 0.72;
  const ridgeH = variant === 'light' ? 1.85 : 2.05;

  // Two pitched canvas roof panels
  const slopeLen = Math.hypot(width / 2 + 0.14, ridgeH - wallH + 0.08);
  const slopeAngle = Math.atan2(ridgeH - wallH, width / 2);
  const roofPanelGeo = new THREE.BoxGeometry(slopeLen, 0.055, length + 0.18);

  const leftRoof = new THREE.Mesh(roofPanelGeo, canvasMat);
  leftRoof.position.set(-width / 4 - 0.03, (ridgeH + wallH) / 2, 0);
  leftRoof.rotation.z = slopeAngle;
  leftRoof.castShadow = true;
  leftRoof.receiveShadow = true;
  tent.add(leftRoof);

  const rightRoof = new THREE.Mesh(roofPanelGeo, canvasMat);
  rightRoof.position.set(width / 4 + 0.03, (ridgeH + wallH) / 2, 0);
  rightRoof.rotation.z = -slopeAngle;
  rightRoof.castShadow = true;
  rightRoof.receiveShadow = true;
  tent.add(rightRoof);

  // Lower dark canvas side walls (matches Image 2's charcoal-skirt white-top tents!)
  const sideGeo = new THREE.BoxGeometry(0.06, wallH, length);
  const leftSide = new THREE.Mesh(sideGeo, wallMat);
  leftSide.position.set(-width / 2, wallH / 2, 0);
  leftSide.castShadow = true;
  leftSide.receiveShadow = true;
  tent.add(leftSide);

  const rightSide = new THREE.Mesh(sideGeo, wallMat);
  rightSide.position.set(width / 2, wallH / 2, 0);
  rightSide.castShadow = true;
  rightSide.receiveShadow = true;
  tent.add(rightSide);

  // Back gable closure + dark interior floor shadow
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(width, wallH, 0.06), wallMat);
  backWall.position.set(0, wallH / 2, -length / 2);
  tent.add(backWall);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-width / 2, wallH);
  gableShape.lineTo(width / 2, wallH);
  gableShape.lineTo(0, ridgeH);
  gableShape.closePath();
  const gableGeo = new THREE.ShapeGeometry(gableShape);
  const backGable = new THREE.Mesh(gableGeo, wallMat);
  backGable.position.set(0, 0, -length / 2);
  tent.add(backGable);

  // Shadowed interior box (gives crisp dark tent opening depth!)
  const innerDark = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.88, wallH * 0.92, length * 0.88),
    interiorMat
  );
  innerDark.position.set(0, wallH * 0.45, -0.08);
  tent.add(innerDark);

  // Folded-back entrance flaps on front face
  const flapGeo = new THREE.BoxGeometry(0.45, wallH * 1.15, 0.05);
  const leftFlap = new THREE.Mesh(flapGeo, wallMat);
  leftFlap.position.set(-width * 0.36, wallH * 0.56, length / 2 + 0.02);
  leftFlap.rotation.y = 0.32;
  tent.add(leftFlap);

  const rightFlap = new THREE.Mesh(flapGeo, wallMat);
  rightFlap.position.set(width * 0.36, wallH * 0.56, length / 2 + 0.02);
  rightFlap.rotation.y = -0.32;
  tent.add(rightFlap);

  // Wooden ridge pole & front/back upright poles
  const ridgePole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, length + 0.45, 6),
    woodPoleMat
  );
  ridgePole.rotation.x = Math.PI / 2;
  ridgePole.position.set(0, ridgeH + 0.02, 0);
  tent.add(ridgePole);

  for (const pz of [length / 2 + 0.02, -length / 2 - 0.02]) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.05, ridgeH + 0.14, 6),
      woodPoleMat
    );
    post.position.set(0, (ridgeH + 0.14) / 2, pz);
    tent.add(post);
  }

  // Taut diagonal guy-ropes pinned to ground stakes (iconic detail from Image 2!)
  const ropePositions = [
    [-width / 2, wallH, length * 0.44, -width / 2 - 0.72, 0, length * 0.54],
    [width / 2, wallH, length * 0.44, width / 2 + 0.72, 0, length * 0.54],
    [-width / 2, wallH, -length * 0.44, -width / 2 - 0.72, 0, -length * 0.54],
    [width / 2, wallH, -length * 0.44, width / 2 + 0.72, 0, -length * 0.54],
  ];
  for (const [x1, y1, z1, x2, y2, z2] of ropePositions) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const dist = Math.hypot(dx, dy, dz);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, dist, 4), ropeMat);
    rope.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    rope.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(dx, dy, dz).normalize()
    );
    tent.add(rope);

    const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.016, 0.18, 5), woodPoleMat);
    stake.position.set(x2, 0.07, z2);
    tent.add(stake);
  }

  return { tent, leftFlap, rightFlap };
}

// Build a lush painterly storybook gnarled oak tree with organic roots, spreading boughs & layered leafy clusters!
function createAncientOakTree(scale: number, woodTex: THREE.Texture): THREE.Group {
  const oak = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x5c3e26,
    map: woodTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  const canopyDarkMat = new THREE.MeshStandardMaterial({
    color: 0x264419,
    roughness: 0.88,
    metalness: 0.0,
  });
  const canopyMidMat = new THREE.MeshStandardMaterial({
    color: 0x3f6922,
    roughness: 0.84,
    metalness: 0.0,
  });
  const canopyLightMat = new THREE.MeshStandardMaterial({
    color: 0x678f2e,
    roughness: 0.8,
    metalness: 0.0,
  });
  const canopySunMat = new THREE.MeshStandardMaterial({
    color: 0x8db03c,
    roughness: 0.78,
    metalness: 0.0,
  });

  // Flared organic surface roots gripping the grassy soil
  for (let r = 0; r < 5; r++) {
    const ra = (r / 5) * Math.PI * 2 + 0.3;
    const root = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.56, 2.3, 8), barkMat);
    root.position.set(Math.cos(ra) * 1.15, 0.55, Math.sin(ra) * 1.15);
    root.rotation.z = Math.cos(ra) * 0.82;
    root.rotation.x = -Math.sin(ra) * 0.82;
    root.castShadow = true;
    oak.add(root);
  }

  // Smooth gnarled trunk
  const lowerTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.65, 2.9, 12), barkMat);
  lowerTrunk.position.y = 1.4;
  lowerTrunk.castShadow = true;
  lowerTrunk.receiveShadow = true;
  oak.add(lowerTrunk);

  const upperTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.94, 2.3, 12), barkMat);
  upperTrunk.position.set(0.16, 3.45, 0.08);
  upperTrunk.rotation.z = -0.07;
  upperTrunk.castShadow = true;
  oak.add(upperTrunk);

  const boughSpecs = [
    { angle: 0.25, tilt: 0.95, len: 5.0, r: 0.44, y: 3.9 },
    { angle: 1.4, tilt: 0.88, len: 4.7, r: 0.4, y: 4.15 },
    { angle: 2.55, tilt: 0.96, len: 5.3, r: 0.46, y: 3.85 },
    { angle: 3.7, tilt: 0.9, len: 4.5, r: 0.4, y: 4.1 },
    { angle: 4.9, tilt: 0.94, len: 4.9, r: 0.42, y: 3.95 },
  ];

  // Organic scalloped leafy clump geometry (jittered vertices prevent smooth pancake/mushroom look!)
  const makeLeafClusterGeo = (radius: number, seed: number) => {
    const g = new THREE.IcosahedronGeometry(radius, 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let vi = 0; vi < pos.count; vi++) {
      const vx = pos.getX(vi);
      const vy = pos.getY(vi);
      const vz = pos.getZ(vi);
      const n = 0.86 + hash2(vx * 3.1 + vy * 2.3, vz * 3.7 + seed) * 0.28;
      pos.setXYZ(vi, vx * n, vy * n, vz * n);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  };
  const puffGeoLarge = makeLeafClusterGeo(1.78, 1.1);
  const puffGeoMed = makeLeafClusterGeo(1.32, 3.7);
  const puffGeoSmall = makeLeafClusterGeo(0.92, 6.4);

  for (let i = 0; i < boughSpecs.length; i++) {
    const b = boughSpecs[i];
    const boughPivot = new THREE.Group();
    boughPivot.position.set(0.1, b.y, 0.04);
    boughPivot.rotation.y = b.angle;

    const branch = new THREE.Mesh(
      new THREE.CylinderGeometry(b.r * 0.36, b.r, b.len, 8),
      barkMat
    );
    branch.position.set(0, b.len * 0.44, 0);
    branch.rotation.z = b.tilt;
    boughPivot.add(branch);
    oak.add(boughPivot);

    const tipDist = Math.sin(b.tilt) * b.len * 0.86;
    const tipY = b.y + Math.cos(b.tilt) * b.len * 0.85;
    const cx = Math.cos(-b.angle) * tipDist;
    const cz = Math.sin(-b.angle) * tipDist;

    // Deep shaded lower bough cluster
    const underPuff = new THREE.Mesh(puffGeoLarge, canopyDarkMat);
    underPuff.scale.set(1.12, 0.82, 1.06);
    underPuff.position.set(cx, tipY + 0.55, cz);
    underPuff.rotation.set(i * 0.4, i * 1.1, 0.2);
    underPuff.castShadow = true;
    oak.add(underPuff);

    // Rich mid-canopy rounded leafy clump
    const midPuff = new THREE.Mesh(puffGeoLarge, canopyMidMat);
    midPuff.scale.set(1.06, 0.9, 1.02);
    midPuff.position.set(cx * 0.84, tipY + 1.45, cz * 0.84);
    midPuff.rotation.set(0.2, i * 1.7, -0.15);
    midPuff.castShadow = true;
    oak.add(midPuff);

    // Irregular overhanging leafy sprigs around the bough edge
    for (let k = 0; k < 4; k++) {
      const ka = b.angle + (k - 1.5) * 0.58;
      const sub = new THREE.Mesh(
        k % 2 === 0 ? puffGeoSmall : puffGeoMed,
        k === 1 ? canopySunMat : k === 2 ? canopyLightMat : canopyMidMat
      );
      sub.scale.set(0.95 + (k % 2) * 0.16, 0.78 + (k % 3) * 0.12, 0.92);
      sub.position.set(
        cx + Math.cos(ka) * (1.15 + (k % 2) * 0.45),
        tipY + 0.85 + (k === 1 ? 1.15 : k === 2 ? 0.55 : -0.05),
        cz + Math.sin(ka) * (1.15 + (k % 2) * 0.45)
      );
      sub.rotation.set(k * 0.5, ka, k * 0.3);
      oak.add(sub);
    }

    // Sunlit crown tip cluster
    const topPuff = new THREE.Mesh(puffGeoMed, i % 2 === 0 ? canopySunMat : canopyLightMat);
    topPuff.scale.set(1.05, 0.88, 1.0);
    topPuff.position.set(cx * 0.62, tipY + 2.35, cz * 0.62);
    oak.add(topPuff);
  }

  // Sculpted asymmetric storybook crown dome (irregular clusters, never a flat pancake!)
  const crownClusters = [
    { x: 0.1, y: 6.2, z: 0.0, s: 1.38, sy: 1.05, mat: canopyDarkMat },
    { x: -1.1, y: 7.0, z: 0.8, s: 1.18, sy: 0.96, mat: canopyMidMat },
    { x: 1.25, y: 7.1, z: -0.65, s: 1.15, sy: 0.95, mat: canopyMidMat },
    { x: 0.2, y: 7.55, z: 0.35, s: 1.24, sy: 1.02, mat: canopyLightMat },
    { x: -0.55, y: 8.35, z: 0.45, s: 0.98, sy: 0.88, mat: canopySunMat },
    { x: 0.75, y: 8.15, z: -0.2, s: 0.88, sy: 0.84, mat: canopySunMat },
  ];
  for (let c = 0; c < crownClusters.length; c++) {
    const cc = crownClusters[c];
    const m = new THREE.Mesh(c < 4 ? puffGeoLarge : puffGeoMed, cc.mat);
    m.scale.set(cc.s, cc.sy, cc.s * 0.96);
    m.position.set(cc.x, cc.y, cc.z);
    m.rotation.set(c * 0.3, c * 1.4, c * 0.2);
    m.castShadow = true;
    oak.add(m);
  }

  oak.scale.setScalar(scale);
  return oak;
}

export function buildAgrouEnvironment(
  scene: THREE.Scene,
  clickables: THREE.Object3D[],
  initialBiome: AgrouMapBiome,
  isSoftwareGl: boolean,
  quality: 'low' | 'normal' | 'high' = 'normal'
): AgrouEnvironmentHandle {
  // Decorative density: 'low' halves grass/flower/leaf/fern/reed instances.
  const qd = (n: number) => (quality === 'low' ? Math.max(4, Math.round(n * 0.5)) : n);
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTex.push(t);
    return t;
  };

  // Shared high-craft procedural hand-painted textures
  const terrainDetailTex = trackTex(createTerrainDetailTexture());
  const terrainBumpTex = trackTex(createTerrainBumpTexture());
  const woodGrainTex = trackTex(createWoodGrainTexture());
  const stoneTex = trackTex(createStoneTexture());
  const waterRippleTex = trackTex(createWaterRippleTexture());
  const softSmokeTex = trackTex(createSoftSmokeTexture());
  const stylizedFlameTex = trackTex(createStylizedFlameTexture());
  const yinYangRoofTex = trackTex(createYinYangRoofTexture());
  const hoiAnPlasterTex = trackTex(createHoiAnPlasterTexture());
  const limestoneStrataTex = trackTex(createLimestoneStrataTexture());
  // Textures only some maps use are painted on first access, so unused maps cost nothing.
  const lazyTex = (create: () => THREE.Texture) => {
    let tex: THREE.Texture | null = null;
    return () => (tex ??= trackTex(create()));
  };
  const weatheredHandStoneTex = lazyTex(createWeatheredHandStoneTexture);
  const hopeaPlankTex = lazyTex(createHopeaPlankTexture);
  const softSunbeamTex = lazyTex(createSoftSunbeamTexture);
  const pineBoughTex = trackTex(createPineBoughTexture());
  const broadleafClusterTex = trackTex(createBroadleafClusterTexture());
  const palmFrondTex = trackTex(createPalmFrondTexture());
  const craggyMountainTex = trackTex(createCraggyMountainTexture());

  const foliageLib = createRealisticFoliageLibrary({
    pineBoughTex,
    broadleafClusterTex,
    palmFrondTex,
    woodTex: woodGrainTex,
    trackGeo,
    trackMat,
  });

  // =========================================================================
  // 1. PHOTOREALISTIC 360m ATMOSPHERIC SKY DOME (RAYLEIGH/MIE + VOLUMETRIC CLOUDS + STARS)
  // =========================================================================
  const skyGeo = trackGeo(new THREE.SphereGeometry(360, quality === 'low' ? 24 : 40, quality === 'low' ? 14 : 24));
  const skyMat = trackMat(createPhotorealSkyShaderMaterial());
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  const _white = new THREE.Color(0xffffff);
  const applySky = (light: LightState) => {
    const u = skyMat.uniforms;
    u.uZenithColor.value.copy(light.skyTop);
    u.uMidSkyColor.value.copy(light.skyMid);
    u.uHorizonColor.value.copy(light.skyHorizon);
    u.uSunColor.value.copy(light.sunColor);
    u.uNightFactor.value = light.night;
    u.uStars.value = light.stars;
    u.uCloudLitColor.value.lerpColors(light.skyHorizon, _white, light.isDay ? 0.85 : 0.08);
    u.uCloudShadowColor.value.lerpColors(light.skyMid, light.skyTop, 0.35);
    u.uCloudCoverage.value = quality === 'low' || light.name === 'blind' ? 0 : 0.64;
    u.uSunDir.value.set(-16, 26, 14).normalize();
  };

  // Dummy scratch helper preserved for instanced meshes below
  const dummy = new THREE.Object3D();

  // =========================================================================
  // 2. SMOOTH HAND-PAINTED TEXTURED & VERTEX-COLORED STORYBOOK TERRAIN
  // =========================================================================
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(164, 164, 74, 74));
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const ux = tPos.getX(i) / 82;
    const uz = tPos.getZ(i) / 82;
    tPos.setX(i, Math.sign(ux) * Math.pow(Math.abs(ux), 1.24) * 82);
    tPos.setZ(i, Math.sign(uz) * Math.pow(Math.abs(uz), 1.24) * 82);
  }

  const terrainColors = new Float32Array(tPos.count * 3);
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(terrainColors, 3));

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: terrainDetailTex,
      bumpMap: terrainBumpTex,
      bumpScale: 0.14,
      roughness: 0.93,
      metalness: 0.0,
      flatShading: false,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  const cSand = new THREE.Color();
  const cSandWarm = new THREE.Color();
  const cSandDark = new THREE.Color();
  const cGrass = new THREE.Color();
  const cGrassSun = new THREE.Color();
  const cGrassDeep = new THREE.Color();
  const cCliff = new THREE.Color();
  const cBank = new THREE.Color();
  const cVert = new THREE.Color();
  const cTmp = new THREE.Color();

  const rebuildTerrainGeometry = (biome: AgrouMapBiome, isDay: boolean) => {
    const pal = AGROU_BIOMES[biome];
    cSand.setHex(isDay ? pal.clearingDirt : biome === 'frostpeak' ? 0x5c6875 : 0x523c28);
    cSandWarm.copy(cSand).offsetHSL(0.015, 0.05, 0.08);
    cSandDark.copy(cSand).multiplyScalar(0.76);
    cGrass.setHex(isDay ? pal.groundDay : pal.groundNight);
    cGrassSun.copy(cGrass).offsetHSL(-0.025, 0.06, 0.11);
    cGrassDeep.copy(cGrass).multiplyScalar(0.72);
    if (biome === 'frostpeak' && isDay) {
      cGrass.setHex(0xe6eef5);
      cGrassDeep.setHex(0x9db4d0); // shadow snow
    }
    cCliff.setHex(isDay ? 0x565c58 : 0x242a2e);
    cBank.setHex(isDay ? 0x7a6544 : 0x3c3426);

    const colAttr = terrainGeo.attributes.color as THREE.BufferAttribute;
    const isViet = isVietnameseMapBiome(biome);
    const sampleBaseY = (sx: number, sz: number) =>
      isViet ? sampleVietnameseBaseTerrain(sx, sz, biome) : sampleTerrainHeight(sx, sz, biome);

    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const vy = sampleBaseY(vx, vz);
      tPos.setY(i, vy);

      const r = Math.hypot(vx, vz);
      const ang = Math.atan2(vz, vx);
      const edgeRadius = 11.1 + Math.sin(ang * 5) * 0.72 + Math.cos(ang * 9) * 0.38;
      const sandToGrass = THREE.MathUtils.smoothstep(r, edgeRadius - 1.9, edgeRadius + 1.85);

      // Rich organic earth / stone mottling inside the campfire clearing
      const dirtMottle =
        0.5 +
        0.32 * Math.sin(vx * 0.38 + vz * 0.29) +
        0.18 * Math.cos(vx * 0.72 - vz * 0.61);
      cVert.lerpColors(cSandDark, cSandWarm, THREE.MathUtils.clamp(dirtMottle, 0, 1));
      // Warm campfire-lit soil ring near center
      if (r < 4.5) {
        cVert.lerp(cSandWarm, (1 - r / 4.5) * 0.28);
      }

      if (biome === 'cau_vang') {
        // Stone plaza in clearing transitioning to lush Bà Nà highland greens and dramatic grey gorge rock
        if (sandToGrass > 0.001) {
          const grassShade = 0.5 + 0.5 * Math.sin(vx * 0.14 + vz * 0.11);
          cTmp.lerpColors(cGrassDeep, cGrass, grassShade);
          if (isDay) cTmp.lerp(cGrassSun, THREE.MathUtils.clamp((vy - 0.5) / 5.0, 0, 0.6));
          cVert.lerp(cTmp, sandToGrass);
        }
        if (vy < -0.9) {
          const gorgeT = THREE.MathUtils.clamp((-vy - 0.9) / 6.5, 0, 0.85);
          cTmp.setHex(isDay ? 0x5d6763 : 0x20282c);
          cVert.lerp(cTmp, gorgeT);
        }
      } else if (biome === 'ha_long') {
        // Sandy limestone islet -> wet coastal rock -> deep emerald sea floor -> lush SE limestone outcrop
        if (vy < -0.35) {
          const seaT = THREE.MathUtils.clamp((-vy - 0.35) / 1.8, 0, 1);
          cTmp.setHex(isDay ? 0x0d5c5c : 0x07262d);
          cVert.lerp(cTmp, seaT * 0.92);
        } else if (vx > 10.5 && vz > 8.5) {
          const lookoutT = THREE.MathUtils.clamp((vy - 0.1) / 1.4, 0, 0.85);
          cTmp.setHex(isDay ? 0x4b7843 : 0x1d3826);
          cVert.lerp(cTmp, lookoutT * 0.6);
        }
      } else if (biome === 'son_doong') {
        // Travertine cavern floor -> dark wet limestone river channel -> vivid emerald underground jungle mound
        const distStream = Math.abs(vz - getSonDoongStreamZ(vx));
        if (r > 11.4) {
          cTmp.setHex(isDay ? 0x454e52 : 0x1d242a);
          cVert.lerp(cTmp, THREE.MathUtils.clamp((r - 11.4) / 10.0, 0, 0.72));
        }
        if (distStream < 3.8) {
          cTmp.setHex(isDay ? 0x1c454d : 0x0d242b);
          cVert.lerp(cTmp, (1 - distStream / 3.8) * 0.85);
        }
        const distJungle = Math.hypot(vx - 2.0, vz + 23.5);
        if (distJungle < 11.5) {
          const jungleT = 1 - THREE.MathUtils.smoothstep(distJungle, 2.4, 11.5);
          cTmp.setHex(isDay ? 0x3b8c3e : 0x173a22);
          cVert.lerp(cTmp, jungleT * 0.92);
        }
      } else if (biome === 'hoi_an') {
        // Heritage ochre-grey flagstone street & courtyard + dark Hoài river canal bed
        const tileCheck = (Math.floor(vx * 0.9) + Math.floor(vz * 0.9)) % 2 === 0 ? 0.04 : -0.03;
        cVert.offsetHSL(0, 0, tileCheck);
        if (r > 11.4) {
          cTmp.setHex(isDay ? 0xb49c79 : 0x4a3d2e);
          cVert.lerp(cTmp, THREE.MathUtils.clamp((r - 11.4) / 8.0, 0, 0.55));
        }
        const distCanal = Math.abs(vz - HOI_AN_CANAL.centerZ);
        if (distCanal < HOI_AN_CANAL.halfWidth + 0.7) {
          cTmp.setHex(isDay ? 0x1d3f44 : 0x0c1e24);
          cVert.lerp(cTmp, (1 - distCanal / (HOI_AN_CANAL.halfWidth + 0.7)) * 0.92);
        }
      } else {
        // Smooth lush blend into meadow grass with golden sunlit hill crests & deep shaded hollows
        if (sandToGrass > 0.001) {
          const grassShade = 0.5 + 0.5 * Math.sin(vx * 0.13 + vz * 0.11);
          const hillSun = THREE.MathUtils.clamp((vy - 0.6) / 3.8, 0, 1);
          cTmp.lerpColors(cGrassDeep, cGrass, grassShade);
          if (isDay && biome !== 'frostpeak') {
            cTmp.lerp(cGrassSun, hillSun * 0.65);
          }
          cVert.lerp(cTmp, sandToGrass);
        }

        if (biome === 'autumn') {
          const distRiver = Math.abs(vz - getRiverCenterZ(vx));
          if (distRiver < 3.1) {
            cVert.lerp(cBank, (1 - distRiver / 3.1) * 0.55);
          }
        } else if (biome === 'frostpeak') {
          const distTarn = Math.hypot(vx - 14.5, vz + 11.5);
          if (distTarn < 5.6) {
            cTmp.setHex(isDay ? 0x62b6d8 : 0x1e4d6b);
            cVert.lerp(cTmp, (1 - distTarn / 5.6) * 0.7);
          }
        }
      }

      if (vy > 3.8 && r > 18) {
        const slopeApprox = Math.abs(sampleBaseY(vx + 0.8, vz) - sampleBaseY(vx - 0.8, vz));
        if (slopeApprox > 0.75) {
          cVert.lerp(cCliff, THREE.MathUtils.clamp((slopeApprox - 0.75) * 0.75, 0, 0.75));
        }
      }
      const microJitter = (hash2(Math.floor(vx * 0.9), Math.floor(vz * 0.9)) - 0.5) * 0.025;
      cVert.offsetHSL(0, 0, microJitter);
      colAttr.setXYZ(i, cVert.r, cVert.g, cVert.b);
    }
    tPos.needsUpdate = true;
    colAttr.needsUpdate = true;
    terrainGeo.computeVertexNormals();
  };

  // =========================================================================
  // 3. SCATTERED RIVER STONES, FALLEN LEAVES, CURVED GRASS TUFTS & WILDFLOWERS
  // =========================================================================
  const PEBBLE_COUNT = 125;
  const pebbleGeo = trackGeo(new THREE.IcosahedronGeometry(0.15, 1));
  const pebbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneTex,
      roughness: 0.94,
      metalness: 0.01,
    })
  );
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, PEBBLE_COUNT);
  pebbleInst.receiveShadow = true;

  const pebblePalette = [0x6b5844, 0x5c4b3a, 0x78644e, 0x4f4031, 0x665441];
  for (let i = 0; i < PEBBLE_COUNT; i++) {
    const a = hash2(i, 4.1) * Math.PI * 2;
    const rNorm = Math.pow(hash2(i, 9.7), 0.82);
    const r = 1.9 + rNorm * 9.5;
    const px = Math.cos(a) * r;
    const pz = Math.sin(a) * r;
    const sx = 0.35 + hash2(i, 2.3) * 0.85;
    const sz = 0.32 + hash2(i, 5.9) * 0.78;
    const sy = 0.08 + hash2(i, 8.2) * 0.14;

    dummy.position.set(px, sy * 0.04, pz);
    dummy.rotation.set(
      (hash2(i, 1.1) - 0.5) * 0.16,
      hash2(i, 6.4) * Math.PI * 2,
      (hash2(i, 3.3) - 0.5) * 0.16
    );
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(pebblePalette[i % pebblePalette.length]);
    pebbleInst.setColorAt(i, cTmp);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  scene.add(pebbleInst);

  // Scattered Fallen Warm Leaves & Twigs across the earthy clearing (rich foreground detail from reference!)
  const LEAF_COUNT = qd(160);
  const leafGeo = trackGeo(new THREE.CircleGeometry(0.11, 5));
  leafGeo.rotateX(-Math.PI / 2);
  const leafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, LEAF_COUNT);
  leafInst.receiveShadow = true;
  const leafPalette = [0xb36b2c, 0x945224, 0xc98a38, 0x735629, 0x824420];
  for (let i = 0; i < LEAF_COUNT; i++) {
    const a = hash2(i, 2.7) * Math.PI * 2;
    const r = 1.8 + Math.pow(hash2(i, 6.3), 0.72) * 9.5;
    const lx = Math.cos(a) * r;
    const lz = Math.sin(a) * r;
    dummy.position.set(lx, 0.014, lz);
    dummy.rotation.set(0, hash2(i, 8.9) * Math.PI * 2, 0);
    dummy.scale.set(0.65 + hash2(i, 4.4) * 0.85, 1, 0.45 + hash2(i, 9.2) * 0.55);
    dummy.updateMatrix();
    leafInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(leafPalette[i % leafPalette.length]);
    leafInst.setColorAt(i, cTmp);
  }
  leafInst.instanceMatrix.needsUpdate = true;
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
  scene.add(leafInst);

  // Instanced Lush Curved Multi-Blade Grass Tufts carpeting the clearing rim, riverbank & hills!
  const GRASS_COUNT = qd(isSoftwareGl ? 620 : 980);
  const grassGeo = trackGeo(createGrassTuftGeometry());
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
  const grassPlacements: Array<{ x: number; z: number; rotY: number; scale: number; tint: number }> = [];
  for (let i = 0; i < GRASS_COUNT; i++) {
    const a = (i / GRASS_COUNT) * Math.PI * 2 + (hash2(i, 2.1) - 0.5) * 0.22;
    const edgeR = 10.6 + Math.sin(a * 5) * 0.65 + Math.cos(a * 9) * 0.35;
    let r: number;
    if (i < 260) {
      // Dense foreground & clearing-edge grass rim framing the campfire soil
      r = edgeR - 0.65 + hash2(i, 6.2) * 2.2;
    } else if (i < 520) {
      r = edgeR + 1.1 + hash2(i, 5.1) * 9.0;
    } else {
      r = edgeR + 8.0 + Math.pow(hash2(i, 7.7), 1.1) * 24.0;
    }
    grassPlacements.push({
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      rotY: hash2(i, 4.9) * Math.PI * 2,
      scale: 0.92 + hash2(i, 8.8) * 1.05,
      tint: hash2(i, 3.2),
    });
  }
  scene.add(grassInst);

  // Instanced Charming Meadow Wildflowers (daisies, yellow buttercups, rose petals tucked into the grass!)
  const FLOWER_COUNT = qd(isSoftwareGl ? 150 : 240);
  const flowerGeo = trackGeo(new THREE.DodecahedronGeometry(0.055, 0));
  const flowerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.0,
    })
  );
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, FLOWER_COUNT);
  const flowerPlacements: Array<{ x: number; z: number; scale: number; colorHex: number }> = [];
  const flowerColors = [0xfff5cc, 0xfacc15, 0xfef9c3, 0xf472b6, 0xe11d48, 0xfde047];
  for (let i = 0; i < FLOWER_COUNT; i++) {
    // Cluster 3-4 blooms per wildflower patch around the clearing rim & outer meadow
    const clusterIdx = Math.floor(i / 4);
    const ca = hash2(clusterIdx, 1.9) * Math.PI * 2;
    const edgeR = 11.2 + Math.sin(ca * 5) * 0.65;
    const cr = edgeR + 0.4 + hash2(clusterIdx, 5.3) * 8.5;
    const fx = Math.cos(ca) * cr + (hash2(i, 3.1) - 0.5) * 0.55;
    const fz = Math.sin(ca) * cr + (hash2(i, 7.7) - 0.5) * 0.55;
    flowerPlacements.push({
      x: fx,
      z: fz,
      scale: 0.52 + hash2(i, 4.8) * 0.55,
      colorHex: flowerColors[clusterIdx % flowerColors.length],
    });
  }
  scene.add(flowerInst);

  const repositionGrassForBiome = (biome: AgrouMapBiome, isDay: boolean) => {
    const hideAllMeadowGrass =
      biome === 'frostpeak' || biome === 'ha_long' || biome === 'son_doong' || biome === 'hoi_an';
    const cG1 = new THREE.Color(
      biome === 'frostpeak' ? (isDay ? 0x9cb5c7 : 0x506880) : isDay ? 0x3b631e : 0x1b2a1a
    );
    const cG2 = new THREE.Color(
      biome === 'frostpeak' ? (isDay ? 0x7b96aa : 0x3d5369) : isDay ? 0x638a2b : 0x253a1f
    );

    for (let i = 0; i < GRASS_COUNT; i++) {
      const g = grassPlacements[i];
      const baseTerrainY = isVietnameseMapBiome(biome)
        ? sampleVietnameseBaseTerrain(g.x, g.z, biome)
        : sampleTerrainHeight(g.x, g.z, biome);
      const hideGrass =
        hideAllMeadowGrass ||
        (biome === 'autumn' && Math.abs(g.z - getRiverCenterZ(g.x)) < 2.25) ||
        (biome === 'cau_vang' &&
          (baseTerrainY < -0.55 || queryCauVangBridgeSurface(g.x, g.z).onBridge));
      if (hideGrass) {
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.001);
      } else {
        dummy.position.set(g.x, baseTerrainY - 0.04, g.z);
        dummy.rotation.set(0, g.rotY, 0);
        dummy.scale.setScalar(g.scale);
      }
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      cTmp.lerpColors(cG1, cG2, g.tint);
      grassInst.setColorAt(i, cTmp);
    }
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;

    for (let i = 0; i < FLOWER_COUNT; i++) {
      const fl = flowerPlacements[i];
      const baseTerrainY = isVietnameseMapBiome(biome)
        ? sampleVietnameseBaseTerrain(fl.x, fl.z, biome)
        : sampleTerrainHeight(fl.x, fl.z, biome);
      const hideFlower =
        hideAllMeadowGrass ||
        (biome === 'autumn' && Math.abs(fl.z - getRiverCenterZ(fl.x)) < 2.5) ||
        (biome === 'cau_vang' &&
          (baseTerrainY < -0.4 || queryCauVangBridgeSurface(fl.x, fl.z).onBridge));
      if (hideFlower) {
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.001);
      } else {
        dummy.position.set(fl.x, baseTerrainY + 0.11 + (i % 3) * 0.04, fl.z);
        dummy.rotation.set(0.2, i * 1.1, 0.15);
        dummy.scale.set(fl.scale * 1.05, fl.scale * 0.45, fl.scale * 1.05);
      }
      dummy.updateMatrix();
      flowerInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(fl.colorHex);
      if (!isDay) cTmp.multiplyScalar(0.42);
      flowerInst.setColorAt(i, cTmp);
    }
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;

    leafInst.visible = biome === 'forest' || biome === 'autumn';
  };

  // =========================================================================
  // 4. RADIANT AGROU CAMPFIRE HEARTH + GOLDEN GROUND GLOW POOL + SHIMMER
  // =========================================================================
  const campfireGroup = new THREE.Group();
  scene.add(campfireGroup);

  // Textured rounded hearth stones
  const hearthStoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b655c, map: stoneTex, roughness: 0.92 })
  );
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.15;
    const st = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.24, 1)), hearthStoneMat);
    st.scale.set(1.22, 0.48, 0.95);
    st.position.set(Math.cos(a) * 0.76, 0.08, Math.sin(a) * 0.76);
    st.rotation.y = a;
    st.receiveShadow = true;
    campfireGroup.add(st);
  }

  // Distinct Redwood Hearth Detail: Timber Cooking Tripod + Hanging Cast-Iron Cauldron
  const forestHearthGroup = new THREE.Group();
  const tripodWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c3c22, map: woodGrainTex, roughness: 0.9 })
  );
  const cauldronIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e242a, roughness: 0.45, metalness: 0.65 })
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 2.05, 6)), tripodWoodMat);
    pole.position.set(Math.cos(a) * 0.56, 0.86, Math.sin(a) * 0.56);
    pole.rotation.order = 'YXZ';
    pole.rotation.y = -a + Math.PI / 2;
    pole.rotation.x = -0.34;
    forestHearthGroup.add(pole);
  }
  const hookChain = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.72, 5)), cauldronIronMat);
  hookChain.position.y = 1.38;
  forestHearthGroup.add(hookChain);
  const cauldronBody = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 10, 8)), cauldronIronMat);
  cauldronBody.scale.set(1.05, 0.86, 1.05);
  cauldronBody.position.y = 0.96;
  forestHearthGroup.add(cauldronBody);
  const cauldronRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.19, 0.028, 6, 12)), cauldronIronMat);
  cauldronRim.rotation.x = Math.PI / 2;
  cauldronRim.position.y = 1.1;
  forestHearthGroup.add(cauldronRim);
  forestHearthGroup.scale.setScalar(0.66); // low pot: it must not hide the far seat
  campfireGroup.add(forestHearthGroup);

  // Distinct Frostpeak Hearth Detail: Nordic Runic Stone Dais + Forged-Iron Viking Brazier Claws
  const frostpeakHearthGroup = new THREE.Group();
  const nordicSlateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4c5d70, map: stoneTex, roughness: 0.82, metalness: 0.12 })
  );
  const nordicRuneGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    })
  );
  const brazierBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.08, 1.24, 0.14, 8)), nordicSlateMat);
  brazierBase.position.y = 0.06;
  brazierBase.receiveShadow = true;
  frostpeakHearthGroup.add(brazierBase);
  const runeRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.95, 0.025, 6, 16)), nordicRuneGlowMat);
  runeRing.rotation.x = Math.PI / 2;
  runeRing.position.y = 0.14;
  frostpeakHearthGroup.add(runeRing);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const claw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.54, 0.12)), cauldronIronMat);
    claw.position.set(Math.cos(a) * 0.74, 0.32, Math.sin(a) * 0.74);
    claw.rotation.y = -a;
    claw.rotation.z = -0.32;
    frostpeakHearthGroup.add(claw);
  }
  campfireGroup.add(frostpeakHearthGroup);

  // Glowing ember bed under logs
  const emberBedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x241008,
      emissive: 0xd93a00,
      emissiveIntensity: 0.6,
      roughness: 0.95,
      flatShading: true,
      fog: false,
    })
  );
  // Lumpy coals, not a flat disc: a flat emissive cap reads as a pink sticker between the stones.
  const emberBed = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.5, 1)), emberBedMat);
  emberBed.scale.set(1, 0.24, 1);
  emberBed.position.y = 0.04;
  campfireGroup.add(emberBed);

  // Crossed wood-textured campfire logs
  const logMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4c2e19,
      map: woodGrainTex,
      emissive: 0x7c2200,
      emissiveIntensity: 0.45,
      roughness: 0.9,
    })
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const log = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.088, 0.11, 1.22, 8)), logMat);
    log.position.set(Math.cos(a) * 0.25, 0.25, Math.sin(a) * 0.25);
    log.rotation.z = Math.PI / 2 - 0.56;
    log.rotation.y = -a;
    campfireGroup.add(log);
  }

  // Soft additive radial golden ground light pool (Warm campfire floor illumination without washout!)
  const fireGlowTex = createRadialGlowTexture(
    'rgba(255, 224, 145, 0.68)',
    'rgba(255, 148, 38, 0.36)',
    'rgba(255, 98, 14, 0.08)'
  );
  disposableTex.push(fireGlowTex);
  const fireGlowPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: fireGlowTex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const fireGlowPool = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(7.8, 7.8)), fireGlowPoolMat);
  fireGlowPool.rotation.x = -Math.PI / 2;
  fireGlowPool.position.y = 0.025;
  campfireGroup.add(fireGlowPool);

  // Volumetric Painterly Blazing Campfire Flames (Crossed luminous flame planes + soft glow core — ZERO blocky cones!)
  const flameCardMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: stylizedFlameTex,
      color: 0xffb84d,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    })
  );
  const flameCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: stylizedFlameTex,
      color: 0xffb640,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    })
  );

  const flameGroup = new THREE.Group();
  flameGroup.position.y = 0.12;
  campfireGroup.add(flameGroup);

  const flamePlaneGeo = trackGeo(new THREE.PlaneGeometry(1.45, 1.75));
  const flameOuter = new THREE.Group();
  for (let p = 0; p < 3; p++) {
    const card = new THREE.Mesh(flamePlaneGeo, flameCardMat);
    card.position.y = 0.72;
    card.rotation.y = (p / 3) * Math.PI;
    flameOuter.add(card);
  }
  flameGroup.add(flameOuter);

  const flameCore = new THREE.Group();
  for (let p = 0; p < 2; p++) {
    const coreCard = new THREE.Mesh(flamePlaneGeo, flameCoreMat);
    coreCard.scale.set(0.68, 0.72, 0.68);
    coreCard.position.y = 0.56;
    coreCard.rotation.y = (p / 2) * Math.PI + 0.4;
    flameCore.add(coreCard);
  }
  flameGroup.add(flameCore);

  const flameSide1 = new THREE.Mesh(flamePlaneGeo, flameCardMat);
  flameSide1.scale.set(0.65, 0.7, 0.65);
  flameSide1.position.set(0.24, 0.55, 0.14);
  flameSide1.rotation.set(0, 0.6, -0.18);
  flameGroup.add(flameSide1);

  const flameSide2 = new THREE.Mesh(flamePlaneGeo, flameCardMat);
  flameSide2.scale.set(0.62, 0.66, 0.62);
  flameSide2.position.set(-0.22, 0.52, -0.14);
  flameSide2.rotation.set(0, -0.5, 0.18);
  flameGroup.add(flameSide2);
  if (quality === 'low') flameSide1.visible = flameSide2.visible = false;

  // Soft Billowing Campfire Smoke Plume Sprites (matches reference painterly smoke!) + Tiny Rising Ember Sparks
  const FIRE_SMOKE_COUNT = quality === 'low' ? 4 : 16; // one draw call each
  const smokeSprites: THREE.Sprite[] = [];
  const smokeSpriteMats: THREE.SpriteMaterial[] = [];
  const fireSmokeData = Array.from({ length: FIRE_SMOKE_COUNT }, (_, i) => {
    const mat = trackMat(
      new THREE.SpriteMaterial({
        map: softSmokeTex,
        color: 0xe8ded2,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    const sp = new THREE.Sprite(mat);
    scene.add(sp);
    smokeSprites.push(sp);
    smokeSpriteMats.push(mat);
    return {
      x: (hash2(i, 1.2) - 0.5) * 0.42,
      y: 0.85 + (i / FIRE_SMOKE_COUNT) * 2.8,
      z: (hash2(i, 5.1) - 0.5) * 0.42,
      vy: 0.48 + hash2(i, 8.4) * 0.35,
      phase: hash2(i, 9.3) * Math.PI * 2,
    };
  });

  // Glowing rising tiny campfire ember sparks
  const SPARK_COUNT = 24;
  const sparkGeo = trackGeo(new THREE.OctahedronGeometry(0.042, 0));
  const sparkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd566,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    })
  );
  const fireSparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
  const fireSparkData = Array.from({ length: SPARK_COUNT }, (_, i) => ({
    x: (hash2(i, 3.1) - 0.5) * 0.65,
    y: 0.4 + hash2(i, 6.4) * 2.4,
    z: (hash2(i, 9.7) - 0.5) * 0.65,
    vy: 0.72 + hash2(i, 2.2) * 0.65,
    phase: hash2(i, 4.9) * Math.PI * 2,
  }));
  scene.add(fireSparkInst);

  // Campfire Voting Abstention Ring (subtle during discussion, pulses during voting)
  const campfireVoteRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    })
  );
  const campfireVoteRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(1.12, 1.32, 28)),
    campfireVoteRingMat
  );
  campfireVoteRing.rotation.x = -Math.PI / 2;
  campfireVoteRing.position.y = 0.032;
  campfireGroup.add(campfireVoteRing);

  // Clickable Campfire Hitbox for Abstention Vote
  const campfireHitbox = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.25, 1.25, 2.2, 10)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  campfireHitbox.position.y = 1.1;
  campfireHitbox.userData = { isCampfire: true };
  campfireGroup.add(campfireHitbox);
  clickables.push(campfireHitbox);

  // Intense Warm Campfire PointLight illuminating seated adventurers & clearing sand!
  const fireLight = new THREE.PointLight(0xff922b, 14.5, 24, 1.45);
  fireLight.position.set(0, 1.55, 0);
  scene.add(fireLight);

  // 'high': cheap additive glow sprite around the fire (no post-processing, safe on every GPU).
  let fireGlowSprite: THREE.Sprite | null = null;
  if (quality === 'high' && !isSoftwareGl) {
    fireGlowSprite = new THREE.Sprite(
      trackMat(
        new THREE.SpriteMaterial({
          map: softSmokeTex,
          color: 0xff9a3c,
          transparent: true,
          opacity: 0.3,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    fireGlowSprite.position.set(0, 1.5, 0);
    fireGlowSprite.scale.setScalar(5.2);
    scene.add(fireGlowSprite);
  }

  // =========================================================================
  // 5. REDWOOD FOREST CAMP LAYER ('forest' & 'frostpeak' — Matches Images 2 & 4!)
  // =========================================================================
  const redwoodCampGroup = new THREE.Group();
  scene.add(redwoodCampGroup);

  // 5a. Giant Towering Redwood Trunks (40 massive bark-textured trunks rising gracefully around the glade!)
  const redwoodBarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5a3524,
      map: woodGrainTex,
      roughness: 0.85,
    })
  );
  const redwoodCanopyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x264c33,
      roughness: 0.88,
    })
  );
  const redwoodCanopyHiMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3a6e3e,
      roughness: 0.85,
    })
  );

  const REDWOOD_COUNT = 40;
  const redwoodObstacles: EnvObstacle[] = [];
  const meadowObstacles: EnvObstacle[] = [];

  for (let i = 0; i < REDWOOD_COUNT; i++) {
    const isInner = i < 18;
    const idx = isInner ? i : i - 18;
    const total = isInner ? 18 : 22;
    const baseAng = (idx / total) * Math.PI * 2 + (isInner ? 0.14 : 0.31);
    const jitterAng = (hash2(i, 1.9) - 0.5) * 0.15;
    const ang = baseAng + jitterAng;
    // Wide open forest glade: inner trunks at r=30.5..37.5m, outer trunks at r=40..54m
    const r = isInner ? 30.5 + hash2(i, 3.4) * 7.0 : 40.0 + hash2(i, 6.8) * 14.0;

    const tx = Math.cos(ang) * r;
    const tz = Math.sin(ang) * r;
    // Moon notch: drop trees whose trunk or canopy reaches into azimuth 4..16deg behind the camp.
    const azimuth = THREE.MathUtils.radToDeg(Math.atan2(tx, -tz));
    const canopyHalf = THREE.MathUtils.radToDeg(Math.asin((i % 5 === 0 ? 7.2 : 5.0) * (isInner ? 1.14 : 1.26) / r));
    if (tz < -14 && azimuth + canopyHalf > 4 && azimuth - canopyHalf < 16) continue;
    const ty = sampleTerrainHeight(tx, tz, 'forest');
    const radiusScale = (isInner ? 0.82 : 0.94) + hash2(i, 5.5) * 0.32;
    const heightScale = 0.88 + hash2(i, 7.2) * 0.32;

    if (r < 46.5) {
      redwoodObstacles.push({
        kind: 'circle',
        x: tx,
        z: tz,
        r: 1.05 * radiusScale,
        baseY: ty - 1.0,
        topY: ty + 28.0,
      });
    }

    const pine =
      i % 5 === 0
        ? foliageLib.createBroadleafTree({
            height: 15.5 * heightScale,
            canopyRadius: 4.8 * radiusScale,
            palette: 'tropical',
            seed: i + 19.3,
          })
        : foliageLib.createMontanePine({
            height: 21.5 * heightScale,
            radius: 4.5 * radiusScale,
            snowy: false,
            seed: i + 3.1,
          });
    pine.position.set(tx, ty - 0.5, tz);
    pine.rotation.y = hash2(i, 4.4) * Math.PI * 2;
    pine.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.material === foliageLib.barkDarkMat) mesh.material = redwoodBarkMat;
    });
    redwoodCampGroup.add(pine);
  }

  // 5b. 6 Pitched Canvas A-Frame Expedition Tents encircling the expanded clearing
  const tentFlaps: Array<{ mesh: THREE.Mesh; tent: THREE.Group; baseRotY: number; phase: number }> = [];
  const firstTent: Partial<Record<'light' | 'dark', THREE.Group>> = {};
  const tentSpecs: Array<{ x: number; z: number; rotY: number; variant: 'light' | 'dark' }> = [
    { x: -13.6, z: 10.6, rotY: 0.72, variant: 'dark' },
    { x: 12.8, z: 10.4, rotY: -0.78, variant: 'light' },
    { x: -16.2, z: -0.8, rotY: 1.48, variant: 'light' },
    { x: -9.4, z: -15.4, rotY: 2.65, variant: 'dark' },
    { x: -3.5, z: -16.5, rotY: -2.75, variant: 'light' },
    { x: 15.2, z: -8.8, rotY: -1.95, variant: 'light' },
  ];
  tentSpecs.forEach((ts, idx) => {
    const { tent, leftFlap, rightFlap } = createCanvasTent(ts.variant);
    const ty = sampleTerrainHeight(ts.x, ts.z, 'forest');
    tent.position.set(ts.x, ty - 0.03, ts.z);
    tent.rotation.y = ts.rotY;
    redwoodCampGroup.add(tent);
    // Flaps animate, so they are drawn by one InstancedMesh below instead of being batched.
    leftFlap.removeFromParent();
    rightFlap.removeFromParent();
    const first = firstTent[ts.variant];
    if (first) shareMaterials(first, tent);
    else firstTent[ts.variant] = tent;
    tent.updateMatrix();
    tentFlaps.push(
      { mesh: leftFlap, tent, baseRotY: 0.32, phase: idx * 1.1 },
      { mesh: rightFlap, tent, baseRotY: -0.32, phase: idx * 1.1 + 1.5 }
    );
    redwoodObstacles.push({
      kind: 'obb',
      x: ts.x,
      z: ts.z,
      hx: ts.variant === 'light' ? 1.32 : 1.5,
      hz: ts.variant === 'light' ? 1.85 : 2.05,
      rotY: ts.rotY,
      baseY: ty - 0.5,
      topY: ty + 2.85,
    });
  });

  // 5c. Stacked Cut Timber Log Pile near foreground clearing edge
  const timberPile = new THREE.Group();
  const timberLogMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c3f2a, map: woodGrainTex, roughness: 0.9 })
  );
  const timberEndMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xa8865c, roughness: 0.88 })
  );
  const logRows = [
    [-0.58, 0.25], [0, 0.25], [0.58, 0.25],
    [-0.29, 0.72], [0.29, 0.72],
    [0, 1.18],
  ];
  for (const [lx, ly] of logRows) {
    const tLog = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.27, 0.29, 4.6, 10)),
      [timberLogMat, timberEndMat, timberEndMat]
    );
    tLog.rotation.x = Math.PI / 2;
    tLog.position.set(lx, ly, 0);
    tLog.castShadow = !isSoftwareGl;
    tLog.receiveShadow = true;
    timberPile.add(tLog);
  }
  timberPile.position.set(-3.4, 0, 14.4);
  timberPile.rotation.y = 0.72;
  redwoodCampGroup.add(timberPile);
  redwoodObstacles.push({ kind: 'obb', x: -3.4, z: 14.4, hx: 0.96, hz: 2.38, rotY: 0.72, baseY: -0.2, topY: 1.32 });

  // 5d. Expedition Camp Props: Supply Barrels, Banded Chest, Camp Table with Bottles, Hide Drying Rack!
  const barrelWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b472c, map: woodGrainTex, roughness: 0.86 })
  );
  const darkIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2a3036, roughness: 0.5, metalness: 0.58 })
  );
  const createBarrel = (x: number, z: number) => {
    const bg = new THREE.Group();
    const body = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.38, 0.95, 8)), barrelWoodMat);
    body.position.y = 0.48;
    body.castShadow = !isSoftwareGl;
    bg.add(body);
    for (const ry of [0.22, 0.72]) {
      const hoop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.435, 0.435, 0.08, 8)), darkIronMat);
      hoop.position.y = ry;
      bg.add(hoop);
    }
    const by = sampleTerrainHeight(x, z, 'forest');
    bg.position.set(x, by, z);
    redwoodCampGroup.add(bg);
    redwoodObstacles.push({ kind: 'circle', x, z, r: 0.5, baseY: by - 0.2, topY: by + 0.96 });
  };
  createBarrel(14.2, -2.6);
  createBarrel(13.4, -3.5);
  createBarrel(-12.2, -12.4);

  // Camp Supply Table + Bottles + Banded Expedition Chest
  const campTable = new THREE.Group();
  const tableTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.7, 0.1, 0.95)), barrelWoodMat);
  tableTop.position.y = 0.76;
  campTable.add(tableTop);
  for (const [lx, lz] of [[-0.7, -0.35], [0.7, -0.35], [-0.7, 0.35], [0.7, 0.35]]) {
    const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.76, 0.1)), barrelWoodMat);
    leg.position.set(lx, 0.38, lz);
    campTable.add(leg);
  }
  const bottleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b6e4c, roughness: 0.25 }));
  const bottle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.08, 0.34, 6)), bottleMat);
  bottle.position.set(-0.25, 0.98, 0.05);
  campTable.add(bottle);
  const mug = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 6)), timberEndMat);
  mug.position.set(0.28, 0.88, -0.1);
  campTable.add(mug);
  const tableY = sampleTerrainHeight(14.6, 2.2, 'forest');
  campTable.position.set(14.6, tableY, 2.2);
  campTable.rotation.y = -1.2;
  redwoodCampGroup.add(campTable);
  redwoodObstacles.push({ kind: 'obb', x: 14.6, z: 2.2, hx: 0.9, hz: 0.52, rotY: -1.2, baseY: tableY - 0.2, topY: tableY + 0.82 });

  const supplyChest = new THREE.Group();
  const chestBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.25, 0.82, 0.82)), darkIronMat);
  chestBox.position.y = 0.41;
  supplyChest.add(chestBox);
  const chestTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 0.12, 0.86)), barrelWoodMat);
  chestTrim.position.y = 0.65;
  supplyChest.add(chestTrim);
  const chestY = sampleTerrainHeight(15.8, 3.2, 'forest');
  supplyChest.position.set(15.8, chestY, 3.2);
  supplyChest.rotation.y = -0.35;
  redwoodCampGroup.add(supplyChest);
  redwoodObstacles.push({ kind: 'obb', x: 15.8, z: 3.2, hx: 0.68, hz: 0.46, rotY: -0.35, baseY: chestY - 0.2, topY: chestY + 0.84 });

  // Wooden Hide-Drying Rack with stretched pelt (Exact prop from left of Image 2!)
  const dryingRack = new THREE.Group();
  for (const sx of [-0.65, 0.65]) {
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 1.9, 5)), timberLogMat);
    pole.position.set(sx, 0.9, 0);
    pole.rotation.z = sx < 0 ? -0.18 : 0.18;
    dryingRack.add(pole);
  }
  const crossBar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.55, 5)), timberLogMat);
  crossBar.rotation.z = Math.PI / 2;
  crossBar.position.set(0, 1.58, 0);
  dryingRack.add(crossBar);
  const peltMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb8a389, roughness: 0.96, flatShading: true, side: THREE.DoubleSide })
  );
  const pelt = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.95, 1.15, 2, 2)), peltMat);
  pelt.position.set(0, 0.98, 0.06);
  pelt.rotation.x = -0.12;
  dryingRack.add(pelt);
  const rackY = sampleTerrainHeight(-11.6, 3.8, 'forest');
  dryingRack.position.set(-11.6, rackY, 3.8);
  dryingRack.rotation.y = 0.95;
  redwoodCampGroup.add(dryingRack);
  redwoodObstacles.push({ kind: 'obb', x: -11.6, z: 3.8, hx: 0.82, hz: 0.3, rotY: 0.95, baseY: rackY - 0.2, topY: rackY + 1.85 });

  // 5e. Smooth Weathered Mossy Rock Ledges & Foreground Boulders framing the glade
  const mossyRockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x676f73, map: stoneTex, roughness: 0.88 })
  );
  const mossCapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x52842e, roughness: 0.9 })
  );
  const rockLedges = [
    { x: -16.5, z: -19.0, sx: 4.8, sy: 2.7, sz: 3.6 },
    { x: -3.5, z: -21.5, sx: 5.2, sy: 3.0, sz: 3.8 },
    { x: 11.8, z: -20.5, sx: 5.4, sy: 3.3, sz: 4.0 },
    { x: 19.2, z: -13.5, sx: 4.2, sy: 2.4, sz: 3.4 },
    // Foreground framing mossy boulders near clearing edge
    { x: -11.4, z: 5.2, sx: 1.5, sy: 0.95, sz: 1.25 },
    { x: 11.6, z: 8.8, sx: 1.55, sy: 0.95, sz: 1.3 },
    { x: 11.2, z: -6.2, sx: 1.35, sy: 0.88, sz: 1.15 },
  ];
  for (let rli = 0; rli < rockLedges.length; rli++) {
    const rl = rockLedges[rli];
    const lg = new THREE.Group();
    const isLargeLedge = rl.sx > 3.0;
    const subRocks = isLargeLedge
      ? [
          { ox: 0, oy: 0.42, oz: 0, sx: 0.76, sy: 0.85, sz: 0.78, ry: 0.4 },
          { ox: -rl.sx * 0.46, oy: 0.28, oz: rl.sz * 0.16, sx: 0.54, sy: 0.62, sz: 0.56, ry: 1.3 },
          { ox: rl.sx * 0.44, oy: 0.3, oz: -rl.sz * 0.14, sx: 0.56, sy: 0.66, sz: 0.58, ry: 2.2 },
        ]
      : [
          { ox: 0, oy: 0.38, oz: 0, sx: 0.92, sy: 0.86, sz: 0.88, ry: rli * 0.9 },
          { ox: rl.sx * 0.35, oy: 0.22, oz: rl.sz * 0.2, sx: 0.48, sy: 0.52, sz: 0.46, ry: rli * 1.7 },
        ];
    for (const sr of subRocks) {
      const baseRock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(1.0, 1)), mossyRockMat);
      baseRock.scale.set(rl.sx * sr.sx, rl.sy * sr.sy, rl.sz * sr.sz);
      baseRock.position.set(sr.ox, rl.sy * sr.oy, sr.oz);
      baseRock.rotation.set(0.15, sr.ry, 0.1);
      baseRock.castShadow = !isSoftwareGl;
      baseRock.receiveShadow = true;
      lg.add(baseRock);

      const mossTop = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.84, 1)), mossCapMat);
      mossTop.scale.set(rl.sx * sr.sx * 0.88, Math.max(0.24, rl.sy * sr.sy * 0.22), rl.sz * sr.sz * 0.82);
      mossTop.position.set(sr.ox, rl.sy * (sr.oy + sr.sy * 0.68), sr.oz);
      lg.add(mossTop);
    }

    const ledgeY = sampleTerrainHeight(rl.x, rl.z, 'forest');
    lg.position.set(rl.x, ledgeY - 0.35, rl.z);
    redwoodCampGroup.add(lg);
    redwoodObstacles.push({
      kind: 'circle',
      x: rl.x,
      z: rl.z,
      r: Math.max(rl.sx, rl.sz) * 0.82,
      baseY: ledgeY - 0.5,
      topY: ledgeY + (isLargeLedge ? rl.sy * 1.18 : rl.sy * 0.92),
    });
  }

  // Dramatic angled fallen redwood trunk resting against the back mossy cliff (Exact detail from center-back of Image 2!)
  const fallenTrunk = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.62, 0.95, 11.5, 7)),
    redwoodBarkMat
  );
  // Lies nearly flat so it stays under 3m inside the moon notch.
  fallenTrunk.position.set(5.0, 1.0, -19.8);
  fallenTrunk.rotation.set(0.05, 0.48, Math.PI / 2 - 0.08);
  redwoodCampGroup.add(fallenTrunk);
  redwoodObstacles.push({ kind: 'obb', x: 5.0, z: -19.8, hx: 5.7, hz: 0.92, rotY: 0.48, baseY: -0.5, topY: 2.3 });

  const fallenTrunk2 = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.48, 0.72, 9.5, 7)),
    redwoodBarkMat
  );
  fallenTrunk2.position.set(-18.2, 0.9, -12.5);
  fallenTrunk2.rotation.set(0.05, 0.4, Math.PI / 2 - 0.08);
  redwoodCampGroup.add(fallenTrunk2);
  redwoodObstacles.push({ kind: 'obb', x: -18.2, z: -12.5, hx: 4.6, hz: 0.78, rotY: 0.4, baseY: -0.5, topY: 1.32 });

  // 5f. Instanced Lush Oversized Forest Ferns (~80 clusters around tents, logs, and rocks!)
  const FERN_COUNT = qd(isSoftwareGl ? 56 : 82);
  const fernGeo = trackGeo(createFernClusterGeometry());
  const fernMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.0,
      flatShading: true,
      side: THREE.DoubleSide,
    })
  );
  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, FERN_COUNT);
  for (let i = 0; i < FERN_COUNT; i++) {
    let fx: number;
    let fz: number;
    if (i < 10) {
      // Hero foreground fern cluster right beside the stacked timber logs (Image 2!)
      fx = 1.4 + (hash2(i, 1.5) - 0.5) * 4.2;
      fz = 8.4 + (hash2(i, 4.2) - 0.5) * 2.4;
    } else {
      const a = hash2(i, 2.7) * Math.PI * 2;
      const r = 8.4 + hash2(i, 6.1) * 11.5;
      fx = Math.cos(a) * r;
      fz = Math.sin(a) * r;
    }
    const fy = sampleTerrainHeight(fx, fz, 'forest');
    const sc = 0.85 + hash2(i, 9.1) * 0.95;
    dummy.position.set(fx, fy - 0.02, fz);
    dummy.rotation.set(0, hash2(i, 3.8) * Math.PI * 2, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    fernInst.setMatrixAt(i, dummy.matrix);

    cTmp.setHex(i % 3 === 0 ? 0x67a832 : i % 3 === 1 ? 0x4f8e2c : 0x3f7a26);
    fernInst.setColorAt(i, cTmp);
  }
  fernInst.instanceMatrix.needsUpdate = true;
  if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
  redwoodCampGroup.add(fernInst);

  // 5g. SIGNATURE REDWOOD LANDMARKS: Rustic Ranger Log Cabin, Carved Forest Owl Totem & String Lanterns!
  const cabinWallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6e472b, map: woodGrainTex, roughness: 0.88 })
  );
  const cabinRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b2c22, map: woodGrainTex, roughness: 0.92 })
  );
  const warmWindowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff9f1c,
      emissiveIntensity: 1.55,
      roughness: 0.25,
    })
  );

  // Timber Ranger Log Cabin (back-left vista — unmistakable Redwood architecture!)
  const rangerCabin = new THREE.Group();
  const cabinFoundation = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.45, 4.2)), hearthStoneMat);
  cabinFoundation.position.y = 0.22;
  rangerCabin.add(cabinFoundation);
  for (let row = 0; row < 6; row++) {
    const logFront = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.19, 0.2, 5.4, 7)), cabinWallMat);
    logFront.rotation.z = Math.PI / 2;
    logFront.position.set(0, 0.62 + row * 0.36, 1.85);
    rangerCabin.add(logFront);
    const logBack = logFront.clone();
    logBack.position.z = -1.85;
    rangerCabin.add(logBack);
    const logSideL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.19, 0.2, 4.2, 7)), cabinWallMat);
    logSideL.rotation.x = Math.PI / 2;
    logSideL.position.set(-2.4, 0.62 + row * 0.36, 0);
    rangerCabin.add(logSideL);
    const logSideR = logSideL.clone();
    logSideR.position.x = 2.4;
    rangerCabin.add(logSideR);
  }
  const cabinCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.65, 2.25, 3.55)), cabinWallMat);
  cabinCore.position.y = 1.55;
  cabinCore.castShadow = !isSoftwareGl;
  cabinCore.receiveShadow = true;
  rangerCabin.add(cabinCore);
  // Gabled timber roof
  const roofSlopeL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 0.22, 2.75)), cabinRoofMat);
  roofSlopeL.position.set(0, 3.35, -1.05);
  roofSlopeL.rotation.x = -0.58;
  roofSlopeL.castShadow = !isSoftwareGl;
  rangerCabin.add(roofSlopeL);
  const roofSlopeR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 0.22, 2.75)), cabinRoofMat);
  roofSlopeR.position.set(0, 3.35, 1.05);
  roofSlopeR.rotation.x = 0.58;
  roofSlopeR.castShadow = !isSoftwareGl;
  rangerCabin.add(roofSlopeR);
  // Stone chimney
  const cabinChimney = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 4.6, 0.75)), hearthStoneMat);
  cabinChimney.position.set(1.65, 2.55, -1.15);
  rangerCabin.add(cabinChimney);
  // Glowing amber cabin windows & plank door
  const cabinDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 1.72, 0.14)), timberLogMat);
  cabinDoor.position.set(0, 1.28, 1.98);
  rangerCabin.add(cabinDoor);
  for (const wx of [-1.45, 1.45]) {
    const winFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.88, 0.88, 0.12)), timberLogMat);
    winFrame.position.set(wx, 1.68, 1.97);
    rangerCabin.add(winFrame);
    const winPane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.68, 0.68)), warmWindowMat);
    winPane.position.set(wx, 1.68, 2.04);
    rangerCabin.add(winPane);
  }
  const cabinX = -13.6;
  const cabinZ = -13.8;
  const cabinY = sampleTerrainHeight(cabinX, cabinZ, 'forest');
  rangerCabin.position.set(cabinX, cabinY - 0.12, cabinZ);
  rangerCabin.rotation.y = 0.74;
  redwoodCampGroup.add(rangerCabin);
  redwoodObstacles.push({ kind: 'obb', x: cabinX, z: cabinZ, hx: 2.95, hz: 2.35, rotY: 0.74, baseY: cabinY - 0.5, topY: cabinY + 5.2 });

  // Carved Forest Owl Totem Pole (back-right vista)
  const owlTotem = new THREE.Group();
  const totemShaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.36, 0.44, 4.4, 8)), cabinWallMat);
  totemShaft.position.y = 2.2;
  totemShaft.castShadow = !isSoftwareGl;
  owlTotem.add(totemShaft);
  const totemWings = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 0.56, 0.18)), timberEndMat);
  totemWings.position.set(0, 3.2, 0);
  owlTotem.add(totemWings);
  for (const ex of [-0.14, 0.14]) {
    const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.08, 6, 6)), warmWindowMat);
    eye.position.set(ex, 3.72, 0.34);
    owlTotem.add(eye);
  }
  const totemCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.55, 0.72, 6)), cabinRoofMat);
  totemCap.position.y = 4.65;
  owlTotem.add(totemCap);
  const totemX = 11.4;
  const totemZ = -12.2;
  const totemY = sampleTerrainHeight(totemX, totemZ, 'forest');
  owlTotem.position.set(totemX, totemY - 0.05, totemZ);
  owlTotem.rotation.y = -0.72;
  redwoodCampGroup.add(owlTotem);
  redwoodObstacles.push({ kind: 'circle', x: totemX, z: totemZ, r: 0.75, baseY: totemY - 0.5, topY: totemY + 5.2 });

  // Cozy Campfire Perimeter Lantern Posts (warm golden lantern dots framing the redwood clearing!)
  const lanternPostCoords = [
    [-9.2, -7.8],
    [0.4, -10.8],
    [9.4, -6.8],
    [-10.2, 5.2],
    [9.8, 5.4],
  ];
  for (const [lx, lz] of lanternPostCoords) {
    const postGroup = new THREE.Group();
    const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.065, 0.085, 2.75, 6)), timberLogMat);
    post.position.y = 1.38;
    postGroup.add(post);
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.07, 0.07)), timberLogMat);
    arm.position.set(0.24, 2.58, 0);
    postGroup.add(arm);
    const bulb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.15, 0)), warmWindowMat);
    bulb.position.set(0.45, 2.34, 0);
    postGroup.add(bulb);
    const py = sampleTerrainHeight(lx, lz, 'forest');
    postGroup.position.set(lx, py - 0.04, lz);
    postGroup.rotation.y = Math.atan2(-lx, -lz) - Math.PI / 2;
    redwoodCampGroup.add(postGroup);
    redwoodObstacles.push({ kind: 'circle', x: lx, z: lz, r: 0.28, baseY: py - 0.3, topY: py + 2.85 });
  }

  // =========================================================================
  // 5B. FROSTPEAK NORDIC CITADEL LAYER ('frostpeak' — 100% Distinct World!)
  // =========================================================================
  const frostpeakCampGroup = new THREE.Group();
  scene.add(frostpeakCampGroup);
  const frostpeakObstacles: EnvObstacle[] = [];

  const snowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6eef5, roughness: 0.9, metalness: 0.02 })
  );
  const iceBlockMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xc2e2f7,
      roughness: 0.18,
      metalness: 0.08,
      transmission: 0,
      clearcoat: 0.6,
      flatShading: true,
    })
  );
  const glacierCrystalMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.55,
      roughness: 0.18,
      metalness: 0.15,
      transmission: 0,
      clearcoat: 0.6,
      transparent: true,
      opacity: 0.86,
      flatShading: true,
    })
  );
  const darkNordicTimberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b302a, map: woodGrainTex, roughness: 0.88 })
  );
  const alpineSpruceMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e4347, roughness: 0.9, flatShading: true })
  );
  const frostRockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6e80, map: stoneTex, roughness: 0.88, flatShading: true })
  );

  // 5B-a. Nordic Viking A-Frame Longhouse (back-left focal landmark, snow-drifted roof + crossed dragon beams!)
  const vikingLonghouse = new THREE.Group();
  const lhBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.5, 4.4)), frostRockMat);
  lhBase.position.y = 0.25;
  vikingLonghouse.add(lhBase);
  const lhWalls = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 1.95, 3.8)), darkNordicTimberMat);
  lhWalls.position.y = 1.45;
  lhWalls.castShadow = !isSoftwareGl;
  lhWalls.receiveShadow = true;
  vikingLonghouse.add(lhWalls);
  // Steep snow-covered A-frame roof
  const lhRoofL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.0, 0.28, 3.45)), snowMat);
  lhRoofL.position.set(0, 3.42, -1.12);
  lhRoofL.rotation.x = -0.78;
  lhRoofL.castShadow = !isSoftwareGl;
  vikingLonghouse.add(lhRoofL);
  const lhRoofR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.0, 0.28, 3.45)), snowMat);
  lhRoofR.position.set(0, 3.42, 1.12);
  lhRoofR.rotation.x = 0.78;
  lhRoofR.castShadow = !isSoftwareGl;
  vikingLonghouse.add(lhRoofR);
  // Iconic crossed Nordic gable beams at both ends
  for (const gx of [-3.32, 3.32]) {
    for (const dir of [-1, 1]) {
      const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 1.85, 0.16)), darkNordicTimberMat);
      beam.position.set(gx, 4.75, dir * 0.34);
      beam.rotation.x = dir * 0.56;
      vikingLonghouse.add(beam);
    }
  }
  // Viking wooden shields mounted along the eaves + glowing hearth windows
  const shieldMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65, metalness: 0.2 }));
  for (const sx of [-2.1, -0.7, 0.7, 2.1]) {
    const shield = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 10)), shieldMat);
    shield.rotation.x = Math.PI / 2;
    shield.position.set(sx, 1.62, 1.96);
    vikingLonghouse.add(shield);
  }
  const lhDoorGlow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.15, 1.62)), warmWindowMat);
  lhDoorGlow.position.set(0, 1.25, 1.94);
  vikingLonghouse.add(lhDoorGlow);
  for (const wx of [-2.15, 2.15]) {
    const win = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.75, 0.62)), warmWindowMat);
    win.position.set(wx, 2.25, 1.93);
    vikingLonghouse.add(win);
  }
  // Hanging icy icicles along front eave
  for (let ic = 0; ic < 9; ic++) {
    const icicle = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.06, 0.42 + (ic % 3) * 0.14, 5)), glacierCrystalMat);
    icicle.rotation.x = Math.PI;
    icicle.position.set(-2.8 + ic * 0.7, 2.08, 2.26);
    vikingLonghouse.add(icicle);
  }
  const lhX = -12.8;
  const lhZ = -14.2;
  const lhY = sampleTerrainHeight(lhX, lhZ, 'frostpeak');
  vikingLonghouse.position.set(lhX, lhY - 0.1, lhZ);
  vikingLonghouse.rotation.y = 0.68;
  frostpeakCampGroup.add(vikingLonghouse);
  frostpeakObstacles.push({ kind: 'obb', x: lhX, z: lhZ, hx: 3.6, hz: 2.35, rotY: 0.68, baseY: lhY - 0.5, topY: lhY + 5.4 });

  // 5B-b. Two Packed-Ice Domed Igloos with warm doorway glow (completely different from canvas tents!)
  const iglooSpecs = [
    { x: 13.4, z: 9.2, rotY: -2.42, scale: 1.05 },
    { x: -14.2, z: 8.6, rotY: 2.32, scale: 0.96 },
  ];
  for (const ig of iglooSpecs) {
    const igloo = new THREE.Group();
    const dome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(2.15, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.54)),
      iceBlockMat
    );
    dome.castShadow = !isSoftwareGl;
    dome.receiveShadow = true;
    igloo.add(dome);
    // Ice-block rib rings
    for (const ry of [0.55, 1.15, 1.65]) {
      const ringR = Math.sqrt(Math.max(0.1, 2.15 * 2.15 - ry * ry)) + 0.03;
      const rib = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(ringR, 0.045, 5, 14)), snowMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = ry;
      igloo.add(rib);
    }
    const tunnel = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.88, 0.96, 1.65, 8, 1, false, 0, Math.PI)),
      iceBlockMat
    );
    tunnel.rotation.z = Math.PI / 2;
    tunnel.rotation.y = Math.PI / 2;
    tunnel.position.set(0, 0.02, 1.95);
    igloo.add(tunnel);
    const doorGlow = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.68, 8)), warmWindowMat);
    doorGlow.position.set(0, 0.58, 2.18);
    igloo.add(doorGlow);
    const igY = sampleTerrainHeight(ig.x, ig.z, 'frostpeak');
    igloo.scale.setScalar(ig.scale);
    igloo.position.set(ig.x, igY - 0.08, ig.z);
    igloo.rotation.y = ig.rotY;
    frostpeakCampGroup.add(igloo);
    frostpeakObstacles.push({ kind: 'circle', x: ig.x, z: ig.z, r: 2.45 * ig.scale, baseY: igY - 0.5, topY: igY + 2.5 * ig.scale });
  }

  // 5B-c. 4 Towering Faceted Runic Ice Monoliths / Glacier Spires ringing the frostpeak camp!
  const monolithSpecs = [
    { x: -15.6, z: -2.2, h: 6.2, r: 1.05, rotY: 0.4 },
    { x: 15.6, z: -1.4, h: 5.8, r: 0.98, rotY: -0.6 },
    { x: 5.4, z: -15.8, h: 2.6, r: 1.25, rotY: 0.9 }, // moon notch: kept low
    { x: -4.2, z: -16.8, h: 6.6, r: 1.12, rotY: 1.5 },
  ];
  for (const ms of monolithSpecs) {
    const mg = new THREE.Group();
    const baseRock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(ms.r * 1.45, 0)), frostRockMat);
    baseRock.scale.set(1.2, 0.55, 1.2);
    baseRock.position.y = 0.35;
    mg.add(baseRock);
    const mainSpire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(ms.r, ms.h, 5)), glacierCrystalMat);
    mainSpire.position.y = ms.h * 0.5;
    mainSpire.castShadow = !isSoftwareGl;
    mg.add(mainSpire);
    const sideShard = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(ms.r * 0.58, ms.h * 0.58, 5)), iceBlockMat);
    sideShard.position.set(ms.r * 0.72, ms.h * 0.26, 0.25);
    sideShard.rotation.z = -0.26;
    mg.add(sideShard);
    const runeBand = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(ms.r * 0.74, 0.045, 5, 10)), nordicRuneGlowMat);
    runeBand.rotation.x = Math.PI / 2;
    runeBand.position.y = ms.h * 0.36;
    mg.add(runeBand);
    const msY = sampleTerrainHeight(ms.x, ms.z, 'frostpeak');
    mg.position.set(ms.x, msY - 0.15, ms.z);
    mg.rotation.y = ms.rotY;
    frostpeakCampGroup.add(mg);
    frostpeakObstacles.push({ kind: 'circle', x: ms.x, z: ms.z, r: ms.r * 1.35, baseY: msY - 0.5, topY: msY + ms.h });
  }

  // 5B-d. Sunken Swimmable Glacial Tarn (Sparkling Animated Turquoise Pond at x=14.5, z=-11.5)
  const frozenTarnMat = trackMat(
    createAnimatedWaterShaderMaterial({
      shallowColor: 0x5cc8ea,
      deepColor: 0x0d4b6e,
      skyReflectColor: 0xd0efff,
      sunColor: 0xe6f8ff,
      opacity: 0.9,
      waveScale: 0.75,
      waveSpeed: 0.85,
      waveHeight: 0.025,
    })
  );
  const frozenTarn = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(4.65, 24)), frozenTarnMat);
  frozenTarn.rotation.x = -Math.PI / 2;
  frozenTarn.position.set(14.5, -0.34, -11.5);
  frostpeakCampGroup.add(frozenTarn);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const rx = 14.5 + Math.cos(a) * 4.55;
    const rz = -11.5 + Math.sin(a) * 4.55;
    const br = 0.75 + (i % 3) * 0.25;
    const ry = sampleTerrainHeight(rx, rz, 'frostpeak');
    const iceBoulder = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(br, 0)), frostRockMat);
    iceBoulder.scale.set(1.2, 0.75, 1.0);
    iceBoulder.position.set(rx, ry + 0.18, rz);
    frostpeakCampGroup.add(iceBoulder);
    frostpeakObstacles.push({ kind: 'circle', x: rx, z: rz, r: br * 1.05, baseY: ry - 0.4, topY: ry + br * 0.88 });
  }

  // 5B-e. Realistic Snow-Mantled Alpine Pines (with wide northern vista opening to Himalayan peaks!)
  const SPRUCE_COUNT = 34;
  for (let i = 0; i < SPRUCE_COUNT; i++) {
    const ang = (i / SPRUCE_COUNT) * Math.PI * 2 + (hash2(i, 4.1) - 0.5) * 0.14;
    const r = i < 15 ? 21.5 + hash2(i, 7.3) * 5.2 : 28.5 + hash2(i, 2.9) * 11.5;
    const sx = Math.cos(ang) * r;
    const sz = Math.sin(ang) * r;
    // Keep northern Himalayan peak vista dramatically visible right above the polar camp!
    if (sz < -14 && Math.abs(sx) < 15.5) continue;
    const sy = sampleTerrainHeight(sx, sz, 'frostpeak');
    const sc = 0.85 + hash2(i, 5.7) * 0.52;
    frostpeakObstacles.push({
      kind: 'circle',
      x: sx,
      z: sz,
      r: 0.75 * sc,
      baseY: sy - 0.5,
      topY: sy + 9.0 * sc,
    });
    const pine = foliageLib.createMontanePine({
      height: 11.2 * sc,
      radius: 3.1 * sc,
      snowy: true,
      seed: i + 52.3,
    });
    pine.position.set(sx, sy - 0.35, sz);
    pine.rotation.y = hash2(i, 8.1) * Math.PI * 2;
    frostpeakCampGroup.add(pine);
  }

  // 5B-f. Wooden Polar Expedition Sled + Crossed Skis near foreground edge (jumpable!)
  const polarSled = new THREE.Group();
  for (const rz of [-0.45, 0.45]) {
    const runner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 0.08, 0.1)), darkNordicTimberMat);
    runner.position.set(0, 0.12, rz);
    polarSled.add(runner);
  }
  const sledBed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.1, 1.05)), cabinWallMat);
  sledBed.position.y = 0.34;
  polarSled.add(sledBed);
  const sledCrate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.62, 0.78)), barrelWoodMat);
  sledCrate.position.set(-0.25, 0.7, 0);
  polarSled.add(sledCrate);
  const sledY = sampleTerrainHeight(4.6, 12.8, 'frostpeak');
  polarSled.position.set(4.6, sledY, 12.8);
  polarSled.rotation.y = -0.58;
  frostpeakCampGroup.add(polarSled);
  frostpeakObstacles.push({ kind: 'obb', x: 4.6, z: 12.8, hx: 1.25, hz: 0.62, rotY: -0.58, baseY: sledY - 0.2, topY: sledY + 0.96 });

  // 5B-g. Curved Shimmering Aurora Borealis Sky Ribbons (signature Frostpeak sky magic!)
  const auroraGroup = new THREE.Group();
  const auroraMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; baseY: number }> = [];
  const auroraSpecs = [
    { radius: 44, y: 20.5, arc: Math.PI * 0.72, start: -Math.PI * 0.86, color: 0x34d399, h: 6.2, phase: 0.0 },
    { radius: 48, y: 23.2, arc: Math.PI * 0.66, start: -Math.PI * 0.78, color: 0x38bdf8, h: 5.5, phase: 1.7 },
    { radius: 41, y: 18.6, arc: Math.PI * 0.54, start: -Math.PI * 0.64, color: 0xa78bfa, h: 4.4, phase: 3.1 },
  ];
  for (const au of auroraSpecs) {
    const auGeo = trackGeo(
      new THREE.CylinderGeometry(au.radius, au.radius * 1.04, au.h, 28, 1, true, au.start, au.arc)
    );
    const auMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: au.color,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      })
    );
    const auMesh = new THREE.Mesh(auGeo, auMat);
    auMesh.position.y = au.y;
    auroraGroup.add(auMesh);
    auroraMeshes.push({ mesh: auMesh, mat: auMat, phase: au.phase, baseY: au.y });
  }
  frostpeakCampGroup.add(auroraGroup);

  // =========================================================================
  // 6. RIVERSIDE MEADOW LAYER ('autumn' — Matches Images 1 & 3!)
  // =========================================================================
  const meadowCampGroup = new THREE.Group();
  scene.add(meadowCampGroup);

  // 6a. Winding Shimmering Sky-Blue River Ribbon (Animated hand-painted water ripples!)
  const riverGeo = trackGeo(new THREE.PlaneGeometry(108, 5.2, 56, 6));
  riverGeo.rotateX(-Math.PI / 2);
  const rPos = riverGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const rx = rPos.getX(i);
    const rzLocal = rPos.getZ(i);
    rPos.setZ(i, getRiverCenterZ(rx) + rzLocal);
    rPos.setY(i, -0.22 + Math.sin(rx * 0.35 + rzLocal) * 0.02);
  }
  rPos.needsUpdate = true;
  riverGeo.computeVertexNormals();

  const riverMat = trackMat(
    createAnimatedWaterShaderMaterial({
      shallowColor: 0x4dbde8,
      deepColor: 0x16547c,
      skyReflectColor: 0xc2e6f5,
      sunColor: 0xfff5d4,
      opacity: 0.9,
      waveScale: 0.36,
      waveSpeed: 1.15,
      waveHeight: 0.036,
    })
  );
  // Moon reflection streak, same math as the Sân Đình pond shader.
  riverMat.uniforms.uMoon = { value: new THREE.Color(0xf4ebd0) };
  riverMat.uniforms.uStreak = { value: 0 };
  riverMat.fragmentShader = `uniform vec3 uMoon;\nuniform float uStreak;\n${riverMat.fragmentShader.replace(
    '// Smooth atmospheric horizon blend',
    `float streak = smoothstep(0.9877, 0.9986, dot(normalize(R.xz), vec2(0.1736, -0.9848)));
        col += uMoon * streak * (0.55 + 0.45 * sin(vWorldPos.z * 9.0 + uTime * 1.6)) * 0.85 * uStreak;

        // Smooth atmospheric horizon blend`
  )}`;
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.renderOrder = 1;
  meadowCampGroup.add(riverMesh);

  // Shimmering white foam / water highlight strips along the river
  const shimmerMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xebfbff, transparent: true, opacity: 0.55, depthWrite: false })
  );
  const shimmerGeo = trackGeo(new THREE.PlaneGeometry(2.4, 0.16));
  shimmerGeo.rotateX(-Math.PI / 2);
  const shimmerInst = new THREE.InstancedMesh(shimmerGeo, shimmerMat, 16);
  shimmerInst.renderOrder = 2;
  shimmerInst.frustumCulled = false; // strips drift along the whole river
  const shimmerX = Array.from({ length: 16 }, (_, s) => -26 + s * 3.6);
  const placeShimmer = (s: number) => {
    const sx = shimmerX[s];
    dummy.position.set(sx, -0.18, getRiverCenterZ(sx) + (s % 2 === 0 ? -0.55 : 0.45));
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    shimmerInst.setMatrixAt(s, dummy.matrix);
    shimmerInst.instanceMatrix.needsUpdate = true;
  };
  shimmerX.forEach((_, s) => placeShimmer(s));
  meadowCampGroup.add(shimmerInst);

  // 6b. Smooth Moss-Draped Riverside & Foreground Boulders + Cattail Reeds + Flowering Meadow Shrubs
  const riverRockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9aa09c, map: stoneTex, roughness: 0.84 })
  );
  const meadowMossMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x528229, roughness: 0.88 })
  );
  const riverBoulderPositions = [
    { x: -3.2, z: getRiverCenterZ(-3.2) - 1.55, s: 1.45, mossy: true },
    { x: -1.4, z: getRiverCenterZ(-1.4) - 1.75, s: 0.88, mossy: false },
    { x: 10.6, z: getRiverCenterZ(10.6) + 1.55, s: 1.25, mossy: true },
    { x: -12.8, z: getRiverCenterZ(-12.8) + 1.65, s: 1.2, mossy: true },
    { x: 6.2, z: getRiverCenterZ(6.2) - 1.8, s: 0.85, mossy: true },
    // Foreground left & right framing mossy boulders (matches bottom-left and bottom-right of reference!)
    { x: -11.4, z: 4.6, s: 1.35, mossy: true },
    { x: -10.2, z: 6.2, s: 0.85, mossy: true },
    { x: 11.4, z: 8.6, s: 1.38, mossy: true },
    { x: 11.8, z: -4.2, s: 1.18, mossy: true },
  ];
  for (const rb of riverBoulderPositions) {
    const rockGroup = new THREE.Group();
    const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(rb.s, 1)), riverRockMat);
    rock.scale.set(1.38, 0.72, 1.08);
    rock.castShadow = !isSoftwareGl;
    rock.receiveShadow = true;
    rockGroup.add(rock);

    if (rb.mossy) {
      const mossPatch = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(rb.s * 0.76, 1)), meadowMossMat);
      mossPatch.scale.set(1.22, 0.34, 0.92);
      mossPatch.position.set(0.08, rb.s * 0.44, 0.05);
      rockGroup.add(mossPatch);
    }

    const by = sampleTerrainHeight(rb.x, rb.z, 'autumn');
    rockGroup.position.set(rb.x, by + rb.s * 0.14, rb.z);
    rockGroup.rotation.y = rb.x * 0.7;
    meadowCampGroup.add(rockGroup);
    meadowObstacles.push({ kind: 'circle', x: rb.x, z: rb.z, r: rb.s * 1.1, baseY: by - 0.5, topY: by + rb.s * 0.84 });
  }

  // Flowering Storybook Shrubs around clearing rim & beneath the right oak tree (Matches reference floral bushes!)
  const shrubLeafDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x355c1d, roughness: 0.88 }));
  const shrubLeafLightMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x528228, roughness: 0.84 }));
  const shrubRoseMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6495c, roughness: 0.65 }));
  const shrubButtercupMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.65 }));
  const shrubWhiteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfffbeb, roughness: 0.68 }));
  const shrubSpecs = [
    { x: 11.6, z: -2.2, s: 0.95, rose: true },
    { x: 12.6, z: -0.6, s: 0.82, rose: true },
    { x: 10.2, z: 7.4, s: 0.85, rose: false },
    { x: -10.8, z: 3.2, s: 0.9, rose: false },
    { x: -9.6, z: 7.6, s: 0.88, rose: true },
    { x: -12.4, z: -3.2, s: 0.92, rose: false },
    { x: 12.8, z: 4.5, s: 0.96, rose: false },
  ];
  const shrubBlobGeo = trackGeo(new THREE.IcosahedronGeometry(0.55, 1));
  const shrubBloomGeo = trackGeo(new THREE.IcosahedronGeometry(0.11, 0));
  for (let si = 0; si < shrubSpecs.length; si++) {
    const sp = shrubSpecs[si];
    const sg = new THREE.Group();
    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2 + si;
      const blob = new THREE.Mesh(shrubBlobGeo, b % 2 === 0 ? shrubLeafDarkMat : shrubLeafLightMat);
      blob.scale.set(1.0 + (b % 2) * 0.25, 0.72 + (b === 0 ? 0.24 : 0), 0.95);
      blob.position.set(Math.cos(ba) * 0.34, 0.28 + (b === 0 ? 0.14 : 0), Math.sin(ba) * 0.34);
      sg.add(blob);
    }
    for (let fl = 0; fl < 6; fl++) {
      const fa = (fl / 6) * Math.PI * 2 + si * 0.7;
      const bloom = new THREE.Mesh(
        shrubBloomGeo,
        sp.rose ? (fl % 2 === 0 ? shrubRoseMat : shrubWhiteMat) : fl % 2 === 0 ? shrubButtercupMat : shrubWhiteMat
      );
      bloom.scale.set(1.2, 0.65, 1.2);
      bloom.position.set(Math.cos(fa) * 0.56, 0.44 + (fl % 3) * 0.14, Math.sin(fa) * 0.56);
      sg.add(bloom);
    }
    const sy = sampleTerrainHeight(sp.x, sp.z, 'autumn');
    sg.position.set(sp.x, sy - 0.04, sp.z);
    sg.scale.setScalar(sp.s);
    meadowCampGroup.add(sg);
    meadowObstacles.push({ kind: 'circle', x: sp.x, z: sp.z, r: sp.s * 0.76, baseY: sy - 0.2, topY: sy + sp.s * 0.72 });
  }

  // Instanced Cattail Reeds along riverbanks
  const REED_COUNT = qd(82);
  const reedStalkGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.032, 1.45, 5));
  const reedStalkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b6624, roughness: 0.86 })
  );
  const reedHeadGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.28, 6));
  const reedHeadMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x452b18, roughness: 0.92 })
  );
  const reedStalkInst = new THREE.InstancedMesh(reedStalkGeo, reedStalkMat, REED_COUNT);
  const reedHeadInst = new THREE.InstancedMesh(reedHeadGeo, reedHeadMat, REED_COUNT);

  for (let i = 0; i < REED_COUNT; i++) {
    const rx = -24 + (i / REED_COUNT) * 48 + (hash2(i, 1.7) - 0.5) * 1.4;
    const side = i % 2 === 0 ? 1 : -1;
    const rz = getRiverCenterZ(rx) + side * (1.75 + hash2(i, 4.3) * 0.85);
    const ry = sampleTerrainHeight(rx, rz, 'autumn');
    const tilt = (hash2(i, 6.6) - 0.5) * 0.22;
    const hScale = 0.78 + hash2(i, 8.9) * 0.55;

    dummy.position.set(rx, ry + 0.65 * hScale, rz);
    dummy.rotation.set(tilt, hash2(i, 2.5) * Math.PI, tilt * 0.8);
    dummy.scale.set(1, hScale, 1);
    dummy.updateMatrix();
    reedStalkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(rx + tilt * 0.2, ry + 1.14 * hScale, rz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    reedHeadInst.setMatrixAt(i, dummy.matrix);
  }
  reedStalkInst.instanceMatrix.needsUpdate = true;
  reedHeadInst.instanceMatrix.needsUpdate = true;
  meadowCampGroup.add(reedStalkInst);
  meadowCampGroup.add(reedHeadInst);

  // 6c. Hero Gnarled Storybook Oak Trees (Right foreground framing oak + rolling hilltop oaks matching reference!)
  const oakSpecs = [
    { x: 14.5, z: -6.4, scale: 0.82, rotY: -1.1 },  // Framing right-side foreground oak (Matches right side of reference!)
    { x: -9.0, z: -31.5, scale: 1.05, rotY: 2.1 },  // Central sunlit hilltop oak behind stream
    { x: 17.5, z: -33.0, scale: 0.92, rotY: 0.4 },  // Right-back hillside oak
    { x: -23.5, z: -28.0, scale: 0.98, rotY: 4.3 }, // Left hillside oak
  ];
  let firstOak: THREE.Group | null = null;
  for (const os of oakSpecs) {
    const oak = createAncientOakTree(os.scale, woodGrainTex);
    if (firstOak) shareMaterials(firstOak, oak);
    else firstOak = oak;
    const oy = sampleTerrainHeight(os.x, os.z, 'autumn');
    oak.position.set(os.x, oy - 0.35, os.z);
    oak.rotation.y = os.rotY;
    meadowCampGroup.add(oak);
    if (Math.hypot(os.x, os.z) < 46) {
      meadowObstacles.push({ kind: 'circle', x: os.x, z: os.z, r: 1.35 * os.scale, baseY: oy - 0.6, topY: oy + 12.0 });
    }
  }

  // Batch the static props (tent flaps: one InstancedMesh, updated per frame).
  // One geometry/material for all flaps: size comes from the instance scale, colour from instanceColor.
  const flapMat = trackMat((tentFlaps[0].mesh.material as THREE.MeshStandardMaterial).clone());
  flapMat.color.setHex(0xffffff);
  const flapInst = new THREE.InstancedMesh(tentFlaps[0].mesh.geometry, flapMat, tentFlaps.length);
  tentFlaps.forEach(({ mesh }, f) => flapInst.setColorAt(f, (mesh.material as THREE.MeshStandardMaterial).color));
  const flapMatrix = new THREE.Matrix4();
  const flapBaseHeight = (tentFlaps[0].mesh.geometry as THREE.BoxGeometry).parameters.height;
  const poseFlaps = () => {
    for (let f = 0; f < tentFlaps.length; f++) {
      const { mesh, tent } = tentFlaps[f];
      mesh.scale.y = (mesh.geometry as THREE.BoxGeometry).parameters.height / flapBaseHeight;
      mesh.updateMatrix();
      flapInst.setMatrixAt(f, flapMatrix.multiplyMatrices(tent.matrix, mesh.matrix));
    }
    flapInst.instanceMatrix.needsUpdate = true;
  };
  poseFlaps();
  flapInst.computeBoundingSphere();

  for (const group of [redwoodCampGroup, frostpeakCampGroup, meadowCampGroup, forestHearthGroup, frostpeakHearthGroup]) {
    batchStaticMeshes(group, trackGeo);
  }
  redwoodCampGroup.add(flapInst);
  const hearthGroup = new THREE.Group();
  for (const child of [...campfireGroup.children]) {
    const mat = (child as THREE.Mesh).material;
    if (mat === hearthStoneMat || mat === logMat) hearthGroup.add(child);
  }
  batchStaticMeshes(hearthGroup, trackGeo);
  campfireGroup.add(hearthGroup);

  // =========================================================================
  // 6B. FOUR WALKABLE 3D VIETNAMESE LANDMARK MAPS (Cầu Vàng, Hạ Long, Sơn Đoòng, Hội An)
  // =========================================================================
  const vietnamShared = {
    stoneTex,
    woodGrainTex,
    waterRippleTex,
    softSmokeTex,
    yinYangRoofTex,
    hoiAnPlasterTex,
    limestoneStrataTex,
    get weatheredHandStoneTex() {
      return weatheredHandStoneTex();
    },
    get hopeaPlankTex() {
      return hopeaPlankTex();
    },
    get softSunbeamTex() {
      return softSunbeamTex();
    },
    foliage: foliageLib,
    trackGeo,
    trackMat,
    trackTex,
    isSoftwareGl,
    quality,
  };
  type VietnamBiomeKey = 'cau_vang' | 'ha_long' | 'son_doong' | 'hoi_an';
  type VietnamMapHandle = ReturnType<typeof buildCauVangMap>;
  const vietnamMaps: Partial<Record<VietnamBiomeKey, VietnamMapHandle>> = {};
  let sanDinh: ReturnType<typeof buildSanDinhMap> | null = null;
  const ensureVietnamMap = (biomeKey: AgrouMapBiome): VietnamMapHandle | null => {
    if (biomeKey === 'san_dinh' && !sanDinh) {
      sanDinh = buildSanDinhMap(vietnamShared);
      scene.add(sanDinh.group);
    }
    if (
      biomeKey !== 'cau_vang' &&
      biomeKey !== 'ha_long' &&
      biomeKey !== 'son_doong' &&
      biomeKey !== 'hoi_an'
    ) {
      return null;
    }
    const existing = vietnamMaps[biomeKey];
    if (existing) return existing;
    const built =
      biomeKey === 'cau_vang'
        ? buildCauVangMap(vietnamShared)
        : biomeKey === 'ha_long'
        ? buildHaLongMap(vietnamShared)
        : biomeKey === 'son_doong'
        ? buildSonDoongMap(vietnamShared)
        : buildHoiAnMap(vietnamShared);
    vietnamMaps[biomeKey] = built;
    scene.add(built.group);
    return built;
  };

  // Majestic 360-degree distant ridged mountain ranges, Ha Long archipelago, Hoi An roofscapes & Son Doong doline jungle rim
  const scenicBackdrops = buildScenicBackdrops({
    craggyMountainTex,
    limestoneStrataTex,
    yinYangRoofTex,
    hoiAnPlasterTex,
    foliage: foliageLib,
    trackGeo,
    trackMat,
  });
  scene.add(scenicBackdrops.group);

  const cauVangObstacles = buildCauVangObstacles();
  const haLongObstacles = buildHaLongObstacles();
  const sonDoongObstacles = buildSonDoongObstacles();
  const hoiAnObstacles = buildHoiAnObstacles();
  const sanDinhObstacles = buildSanDinhObstacles();

  // =========================================================================
  // 7. AMBIENT PARTICLES (Fireflies in Meadow, Embers in Redwood, Snow in Frostpeak, & Vietnamese Map Motes!)
  // =========================================================================
  const PARTICLE_COUNT = 78;
  const particleGeo = trackGeo(new THREE.OctahedronGeometry(0.065, 0));
  const particleMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xffe47a, transparent: true, opacity: 0.9 })
  );
  const particleInst = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_COUNT);
  const particleData = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
    x: (hash2(i, 1.1) - 0.5) * 32,
    y: 0.6 + hash2(i, 2.2) * 6.5,
    z: (hash2(i, 3.3) - 0.5) * 28 - 4,
    vy: 0.45 + hash2(i, 4.4) * 0.6,
    phase: hash2(i, 5.5) * Math.PI * 2,
  }));
  scene.add(particleInst);

  // Track last rebuilt terrain state so we only rebuild vertex heights/colors when biome or day/night flips
  let lastBuiltBiome: AgrouMapBiome | null = null;
  let lastBuiltIsDay: boolean | null = null;
  let lastBuiltBlind: boolean | null = null;

  // Pre-allocated campfire warm-color endpoints (zero GC)
  const fireWarmLow = new THREE.Color(0xff7b1a);
  const fireWarmHigh = new THREE.Color(0xffb347);

  const update = (params: {
    biomeKey: AgrouMapBiome;
    isDay: boolean;
    isNightBlindfolded: boolean;
    isTitleScreen: boolean;
    isVotingPhase: boolean;
    isAbstaining: boolean;
    hoveredCampfire: boolean;
    elapsed: number;
    simDt: number;
    dt: number;
    isSoftwareGl: boolean;
    isPortrait?: boolean;
    light: LightState;
    ringRadius: number;
    reducedMotion?: boolean;
  }) => {
    const {
      biomeKey,
      isDay,
      isNightBlindfolded,
      isTitleScreen,
      isVotingPhase,
      isAbstaining,
      hoveredCampfire,
      elapsed,
      simDt,
      isPortrait = false,
      light,
      ringRadius,
      reducedMotion = false,
    } = params;

    // Portrait phones: thin out grass so tufts hugging the lens don't cover 3D labels / the thumbstick.
    const grassCountTarget = isPortrait ? Math.ceil(GRASS_COUNT * 0.55) : GRASS_COUNT;
    if (grassInst.count !== grassCountTarget) grassInst.count = grassCountTarget;

    // Rebuild vertex-colored terrain, grass height/colors & sky dome only on biome or day/night transitions
    if (
      lastBuiltBiome !== biomeKey ||
      lastBuiltIsDay !== isDay ||
      lastBuiltBlind !== isNightBlindfolded
    ) {
      lastBuiltBiome = biomeKey;
      lastBuiltIsDay = isDay;
      lastBuiltBlind = isNightBlindfolded;
      rebuildTerrainGeometry(biomeKey, isDay);
      repositionGrassForBiome(biomeKey, isDay);

      // Each of the 7 biomes has its own dedicated architectural camp/landmark group!
      ensureVietnamMap(biomeKey);
      redwoodCampGroup.visible = biomeKey === 'forest';
      frostpeakCampGroup.visible = biomeKey === 'frostpeak';
      meadowCampGroup.visible = biomeKey === 'autumn';
      if (vietnamMaps.cau_vang) vietnamMaps.cau_vang.group.visible = biomeKey === 'cau_vang';
      if (vietnamMaps.ha_long) vietnamMaps.ha_long.group.visible = biomeKey === 'ha_long';
      if (vietnamMaps.son_doong) vietnamMaps.son_doong.group.visible = biomeKey === 'son_doong';
      if (vietnamMaps.hoi_an) vietnamMaps.hoi_an.group.visible = biomeKey === 'hoi_an';
      forestHearthGroup.visible = biomeKey === 'forest';
      frostpeakHearthGroup.visible = biomeKey === 'frostpeak';

      // Day/Night shading on Redwood & Frostpeak materials
      redwoodCanopyMat.color.setHex(isDay ? 0x22462d : 0x0f1d16);
      redwoodCanopyHiMat.color.setHex(isDay ? 0x33633c : 0x192a21);
      mossCapMat.color.setHex(isDay ? 0x5e7f35 : 0x1e2f19);
      alpineSpruceMat.color.setHex(isDay ? 0x245158 : 0x10262b);
      snowMat.color.setHex(isDay ? 0xe6eef5 : 0x9db4d0);
      iceBlockMat.color.setHex(isDay ? 0xc2e2f7 : 0x5c85a6);
      glacierCrystalMat.emissiveIntensity = isDay ? 0.1 : 1.05;
      nordicRuneGlowMat.emissiveIntensity = isDay ? 0.1 : 1.5;
      // Shared hearth glows stay subtle by day on these three maps only.
      const dimHearth = isDay && (biomeKey === 'san_dinh' || biomeKey === 'forest' || biomeKey === 'frostpeak' || biomeKey === 'autumn');
      emberBedMat.emissiveIntensity = dimHearth ? 0.1 : 1.85;
      logMat.emissiveIntensity = dimHearth ? 0.1 : 0.45;
      warmWindowMat.emissiveIntensity = isDay ? 0.04 : 2.15; // cabin windows are dark in daylight
      warmWindowMat.color.setHex(isDay ? 0x4a3b2a : 0xffd166);

      riverMat.uniforms.uShallowColor.value.setHex(isDay ? 0x7fb9b5 : 0x1b4566);
      riverMat.uniforms.uDeepColor.value.setHex(isDay ? 0x2f6b74 : 0x0a1c30);
      riverMat.uniforms.uSkyColor.value.setHex(isDay ? 0xc2e6f5 : 0x1a2d4c);
      riverMat.uniforms.uFogColor.value.setHex(isDay ? 0xd9e6cc : 0x121e33);
      frozenTarnMat.uniforms.uShallowColor.value.setHex(isDay ? 0x5cc8ea : 0x184c6b);
      frozenTarnMat.uniforms.uDeepColor.value.setHex(isDay ? 0x0d4b6e : 0x061b2e);
      frozenTarnMat.uniforms.uSkyColor.value.setHex(isDay ? 0xd0efff : 0x182b47);
      frozenTarnMat.uniforms.uFogColor.value.setHex(isDay ? 0xd6e6f2 : 0x0f1a2d);
      particleMat.color.setHex(AGROU_BIOMES[biomeKey].ambientParticleColor);
    }

    applySky(light);
    // Animate Photorealistic Sky Dome (drifting volumetric clouds & twinkling stars)
    skyMat.uniforms.uTime.value = elapsed;

    // Animate Aurora Borealis sky ribbons & glacial tarn ripples in Frostpeak
    if (frostpeakCampGroup.visible) {
      frozenTarnMat.uniforms.uTime.value = elapsed;
      for (const au of auroraMeshes) {
        au.mesh.rotation.y = Math.sin(elapsed * 0.16 + au.phase) * 0.12;
        au.mesh.position.y = au.baseY + Math.sin(elapsed * 0.45 + au.phase) * 0.65;
        // Peak alpha .20, down to .08 from night 4 so it never competes with the red moon.
        const maxOp = light.red > 0.8 ? 0.08 : isDay ? 0.1 : 0.2;
        au.mat.opacity = maxOp * (0.75 + 0.25 * Math.sin(elapsed * 0.9 + au.phase));
      }
    }

    // Smooth animated GLSL river waves & shimmer drift in Riverside Meadow
    if (meadowCampGroup.visible) {
      riverMat.uniforms.uTime.value = elapsed;
      riverMat.uniforms.uMoon.value.copy(light.moonDisc);
      riverMat.uniforms.uStreak.value = light.moon;
      for (let s = 0; s < shimmerX.length; s++) {
        shimmerX[s] = ((shimmerX[s] + simDt * 0.8 + 28) % 56) - 28;
        placeShimmer(s);
      }
    }

    // When blindfolded asleep at night, hide distant camp scenery so ONLY the glowing campfire embers shine in darkness!
    if (isNightBlindfolded) {
      redwoodCampGroup.visible = false;
      frostpeakCampGroup.visible = false;
      meadowCampGroup.visible = false;
      if (vietnamMaps.cau_vang) vietnamMaps.cau_vang.group.visible = false;
      if (vietnamMaps.ha_long) vietnamMaps.ha_long.group.visible = false;
      if (vietnamMaps.son_doong) vietnamMaps.son_doong.group.visible = false;
      if (vietnamMaps.hoi_an) vietnamMaps.hoi_an.group.visible = false;
      scenicBackdrops.group.visible = false;
      grassInst.visible = false;
      flowerInst.visible = false;
      pebbleInst.visible = false;
      leafInst.visible = false;
    } else {
      ensureVietnamMap(biomeKey);
      redwoodCampGroup.visible = biomeKey === 'forest';
      frostpeakCampGroup.visible = biomeKey === 'frostpeak';
      meadowCampGroup.visible = biomeKey === 'autumn';
      if (vietnamMaps.cau_vang) vietnamMaps.cau_vang.group.visible = biomeKey === 'cau_vang';
      if (vietnamMaps.ha_long) vietnamMaps.ha_long.group.visible = biomeKey === 'ha_long';
      if (vietnamMaps.son_doong) vietnamMaps.son_doong.group.visible = biomeKey === 'son_doong';
      if (vietnamMaps.hoi_an) vietnamMaps.hoi_an.group.visible = biomeKey === 'hoi_an';
      scenicBackdrops.group.visible = true;
      scenicBackdrops.update({ biomeKey, isDay, elapsed });
      const showGrass = biomeKey === 'forest' || biomeKey === 'autumn';
      grassInst.visible = showGrass;
      flowerInst.visible = showGrass || biomeKey === 'cau_vang';
      pebbleInst.visible = biomeKey !== 'hoi_an' && biomeKey !== 'cau_vang' && biomeKey !== 'ha_long';
      leafInst.visible = biomeKey === 'forest' || biomeKey === 'autumn';
    }

    // Sân Đình builds its own ground, hills and scenery.
    const onSanDinh = biomeKey === 'san_dinh';
    terrainMesh.visible = !onSanDinh;
    if (onSanDinh) {
      scenicBackdrops.group.visible = false;
      pebbleInst.visible = false;
    }
    if (sanDinh) {
      sanDinh.group.visible = onSanDinh && !isNightBlindfolded;
      if (sanDinh.group.visible) sanDinh.update({ elapsed, light, isTitleScreen });
    }

    // Update active Vietnamese landmark map animations (clouds, cable cars, boats, sunbeam, lanterns)
    if (vietnamMaps.cau_vang?.group.visible) vietnamMaps.cau_vang.update({ isDay, elapsed, simDt });
    else if (vietnamMaps.ha_long?.group.visible) vietnamMaps.ha_long.update({ isDay, elapsed, simDt });
    else if (vietnamMaps.son_doong?.group.visible) vietnamMaps.son_doong.update({ isDay, elapsed, simDt });
    else if (vietnamMaps.hoi_an?.group.visible) vietnamMaps.hoi_an.update({ isDay, elapsed, simDt });

    // Shared Coherent Wind Vector driving flames, smoke drift, tent flaps & alpine snowfall slant
    const windStrength =
      (biomeKey === 'frostpeak' ? 1.15 : biomeKey === 'autumn' ? 0.72 : 0.88) *
      (0.75 + 0.35 * Math.sin(elapsed * 0.65) + 0.2 * Math.sin(elapsed * 1.9));
    const windAngle = 0.45 + Math.sin(elapsed * 0.22) * 0.28;
    const windX = Math.cos(windAngle) * windStrength;
    const windZ = Math.sin(windAngle) * windStrength;

    // Campfire Flame, Ground Light Pool & Dynamic PointLight Dance
    const flicker = reducedMotion ? 0 : Math.sin(elapsed * 11.5) * 0.11 + Math.cos(elapsed * 17.3) * 0.07;
    // By day the fire has burnt down to embers and smoke so the sun rules the scene.
    const baseScale = isNightBlindfolded ? 0.92 : isDay && !isTitleScreen ? 0.28 : 1.12;
    flameGroup.rotation.z = -windX * 0.11;
    flameGroup.rotation.x = windZ * 0.11;
    flameOuter.scale.set(
      baseScale * (1 + flicker * 0.3),
      baseScale * (1 + flicker * 0.85),
      baseScale * (1 + flicker * 0.3)
    );
    flameCore.scale.set(
      baseScale * (1 - flicker * 0.22),
      baseScale * (1 + flicker * 0.95),
      baseScale * (1 - flicker * 0.22)
    );
    flameSide1.scale.set(
      0.65 * baseScale * (0.95 + flicker * 0.45),
      0.7 * baseScale * (0.95 + flicker * 0.75),
      0.65 * baseScale
    );
    flameSide2.scale.set(
      0.62 * baseScale * (0.95 - flicker * 0.4),
      0.66 * baseScale * (0.95 - flicker * 0.65),
      0.62 * baseScale
    );

    fireGlowPoolMat.opacity = isNightBlindfolded
      ? 0.48 + flicker * 0.08
      : (isDay ? 0.08 : 0.58) + flicker * 0.09; // orange glow on sunlit paving reads as a pink stain
    const poolScale = (isNightBlindfolded ? 0.82 : 1) + flicker * 0.1;
    fireGlowPool.scale.set(poolScale, poolScale, 1);

    // Bigger rings get a taller, stronger fire so faces on the far side are still lit (art bible 1.1).
    fireLight.position.set(
      Math.sin(elapsed * 9.3) * 0.08,
      1.65 + 0.35 * (ringRadius / 5.65 - 1) + Math.cos(elapsed * 13.7) * 0.05,
      Math.cos(elapsed * 11.1) * 0.08
    );
    fireLight.color.lerpColors(fireWarmLow, fireWarmHigh, THREE.MathUtils.clamp(0.5 + flicker * 2.6, 0, 1));
    fireLight.intensity = light.fire * Math.min(1.9, Math.pow(ringRadius / 5.65, 1.3)) * (1 + flicker * (isTitleScreen ? 2 : 1)); // livelier on the title faces
    fireLight.distance = light.fireDist;
    fireLight.decay = 1.45;
    if (fireGlowSprite) {
      // Dimmer by day so the fire doesn't haze the characters sitting opposite.
      fireGlowSprite.material.opacity = (isDay ? 0.1 : isNightBlindfolded ? 0.22 : 0.34) + flicker * 0.06;
      fireGlowSprite.scale.setScalar(5.2 * (1 + flicker * 0.25));
      fireGlowSprite.visible = !isDay || isTitleScreen;
    }
    fireGlowPool.visible = fireSparkInst.visible = particleInst.visible = !isDay || isTitleScreen;

    // Flutter expedition tent entrance flaps with the shared wind
    if (redwoodCampGroup.visible) {
      for (let f = 0; f < tentFlaps.length; f++) {
        const flap = tentFlaps[f];
        flap.mesh.rotation.y =
          flap.baseRotY + Math.sin(elapsed * 3.4 + flap.phase) * 0.09 * windStrength;
      }
      poseFlaps();
    }

    // Soft rising billowing painterly campfire smoke puffs (drifting gently downwind!)
    for (let i = 0; i < FIRE_SMOKE_COUNT; i++) {
      const sp = fireSmokeData[i];
      sp.y += sp.vy * simDt;
      if (sp.y > 3.85) {
        sp.y = 0.85;
        sp.x = (hash2(i, Math.floor(elapsed * 2) + 1) - 0.5) * 0.35;
        sp.z = (hash2(i, Math.floor(elapsed * 2) + 7) - 0.5) * 0.35;
      }
      const rise = sp.y - 0.85;
      const tLife = THREE.MathUtils.clamp(rise / 3.0, 0, 1);
      const fadeIn = THREE.MathUtils.smoothstep(tLife, 0.0, 0.18);
      const fadeOut = 1 - THREE.MathUtils.smoothstep(tLife, 0.45, 1.0);
      const sz = (0.35 + tLife * 0.75) * (isNightBlindfolded ? 0.72 : 1.0); // thin wisps, far seats stay visible
      const sprite = smokeSprites[i];
      sprite.position.set(
        sp.x + windX * rise * 0.22 + Math.sin(elapsed * 1.8 + sp.phase) * 0.14,
        sp.y,
        sp.z + windZ * rise * 0.22 + Math.cos(elapsed * 1.5 + sp.phase) * 0.14
      );
      sprite.scale.set(sz, sz, 1);
      smokeSpriteMats[i].opacity = fadeIn * fadeOut * (isDay ? 0.14 : 0.07);
    }

    // Tiny glowing rising campfire ember sparks
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sk = fireSparkData[i];
      sk.y += sk.vy * simDt;
      if (sk.y > 3.2) {
        sk.y = 0.35;
        sk.x = (hash2(i, Math.floor(elapsed * 4) + 3) - 0.5) * 0.55;
        sk.z = (hash2(i, Math.floor(elapsed * 4) + 9) - 0.5) * 0.55;
      }
      const rise = sk.y - 0.35;
      const life = Math.max(0.1, 1 - rise / 2.85);
      dummy.position.set(
        sk.x + windX * rise * 0.3 + Math.sin(elapsed * 4.5 + sk.phase) * 0.14,
        sk.y,
        sk.z + windZ * rise * 0.3 + Math.cos(elapsed * 3.8 + sk.phase) * 0.14
      );
      dummy.rotation.set(elapsed * 2 + sk.phase, elapsed * 3, 0);
      dummy.scale.setScalar(life * 0.95);
      dummy.updateMatrix();
      fireSparkInst.setMatrixAt(i, dummy.matrix);
    }
    fireSparkInst.instanceMatrix.needsUpdate = true;

    // Campfire Voting Abstention Ring Pulse
    campfireVoteRingMat.color.setHex(
      isAbstaining ? 0x22c55e : hoveredCampfire ? 0xfef08a : 0xf59e0b
    );
    campfireVoteRingMat.opacity = isVotingPhase
      ? isAbstaining || hoveredCampfire
        ? 0.9
        : 0.42 + Math.sin(elapsed * 4.5) * 0.18
      : 0.0;

    // Ambient Biome Particles:
    // - Meadow ('autumn'): Golden Fireflies drifting serenely across clearing, river & hills (Image 1!)
    // - Frostpeak ('frostpeak'): Soft falling alpine snow slanted by coherent wind
    // - Redwood ('forest'): Warm glowing embers + forest firefly motes
    const isSnow = biomeKey === 'frostpeak';
    const isMeadowLike = biomeKey === 'san_dinh' || biomeKey === 'autumn' || biomeKey === 'hoi_an' || biomeKey === 'ha_long';
    const isCaveMist = biomeKey === 'son_doong';
    const isCloudMist = biomeKey === 'cau_vang';
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = particleData[i];
      if (isSnow) {
        p.y -= 1.2 * p.vy * simDt;
        p.x += windX * 0.95 * simDt;
        p.z += windZ * 0.95 * simDt;
        if (p.x > 16) p.x -= 32;
        if (p.x < -16) p.x += 32;
        if (p.z > 10) p.z -= 28;
        if (p.z < -18) p.z += 28;
        if (p.y < 0.15) {
          p.y = 9.5 + (i % 4) * 1.4;
        }
        dummy.position.set(
          p.x + Math.sin(elapsed * 1.4 + p.phase) * 0.45,
          p.y,
          p.z + Math.cos(elapsed * 1.1 + p.phase) * 0.4
        );
        dummy.scale.setScalar(1.0);
      } else if (isCaveMist) {
        // Sunlit moisture & cave dust motes drifting slowly through the Son Doong doline beam
        const cy = 1.0 + ((p.y + elapsed * 0.22) % 9.5);
        const pulse = 0.55 + Math.sin(elapsed * 2.4 + p.phase) * 0.35;
        dummy.position.set(
          p.x * 0.52 + 1.2 + Math.sin(elapsed * 0.45 + p.phase) * 0.9,
          cy,
          p.z * 0.65 - 10.0 + Math.cos(elapsed * 0.4 + p.phase) * 0.8
        );
        dummy.scale.setScalar(pulse * 0.95);
      } else if (isCloudMist) {
        // Gentle drifting mountain mist & golden sunlit pollen around Cầu Vàng
        const my = 1.2 + (i % 8) * 0.72 + Math.sin(elapsed * 1.1 + p.phase) * 0.5;
        const pulse = 0.55 + Math.sin(elapsed * 2.8 + p.phase) * 0.35;
        dummy.position.set(
          ((p.x + elapsed * 0.55 + 16) % 32) - 16,
          my,
          p.z - 2.5 + Math.cos(elapsed * 0.5 + p.phase) * 0.7
        );
        dummy.scale.setScalar(pulse * 1.0);
      } else if (isMeadowLike) {
        // Floating golden fireflies / Hoi An lantern embers / Ha Long coastal shimmer motes
        const fy = 0.75 + (i % 7) * 0.65 + Math.sin(elapsed * 1.8 + p.phase) * 0.45;
        const pulse = 0.55 + Math.sin(elapsed * 4.5 + p.phase) * 0.45;
        dummy.position.set(
          p.x + Math.sin(elapsed * 0.7 + p.phase) * 1.2,
          fy,
          p.z + Math.cos(elapsed * 0.6 + p.phase) * 1.1
        );
        dummy.scale.setScalar(pulse * (biomeKey === 'hoi_an' ? 1.15 : 0.95));
      } else {
        // Redwood embers rising gently around camp
        p.y += p.vy * 0.55 * simDt;
        if (p.y > 5.8) p.y = 0.4;
        const pulse = 0.45 + Math.sin(elapsed * 3.8 + p.phase) * 0.45;
        dummy.position.set(
          p.x * 0.55 + Math.sin(elapsed * 1.3 + p.phase) * 0.5,
          p.y,
          p.z * 0.55 + Math.cos(elapsed * 1.1 + p.phase) * 0.5
        );
        dummy.scale.setScalar(pulse * 0.85);
      }
      dummy.rotation.set(0, elapsed + p.phase, 0);
      dummy.updateMatrix();
      particleInst.setMatrixAt(i, dummy.matrix);
    }
    particleInst.instanceMatrix.needsUpdate = true;
  };

  // Run initial build immediately
  update({
    biomeKey: initialBiome,
    isDay: true,
    isNightBlindfolded: false,
    isTitleScreen: true,
    isVotingPhase: false,
    isAbstaining: false,
    hoveredCampfire: false,
    elapsed: 0,
    simDt: 0.016,
    dt: 0.016,
    isSoftwareGl,
    ringRadius: 5.65,
    light: resolveLightState({
      phase: 'day_discussion', round: 1, isTitleScreen: false, isBlindfolded: false, isDeathCinematic: false,
      mapBiome: initialBiome, sincePhase: 99, prevPhase: null,
    }),
  });

  const getObstacles = (biome: AgrouMapBiome): readonly EnvObstacle[] => {
    switch (biome) {
      case 'san_dinh':
        return sanDinhObstacles;
      case 'autumn':
        return meadowObstacles;
      case 'frostpeak':
        return frostpeakObstacles;
      case 'cau_vang':
        return cauVangObstacles;
      case 'ha_long':
        return haLongObstacles;
      case 'son_doong':
        return sonDoongObstacles;
      case 'hoi_an':
        return hoiAnObstacles;
      default:
        return redwoodObstacles;
    }
  };

  const dispose = () => {
    for (const g of disposableGeos) g.dispose();
    for (const m of disposableMats) m.dispose();
    for (const t of disposableTex) t.dispose();
  };

  return {
    campfireHitbox,
    fireLight,
    getObstacles,
    update,
    dispose,
  };
}
