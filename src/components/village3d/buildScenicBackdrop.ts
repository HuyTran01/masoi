import * as THREE from 'three';
import type { AgrouMapBiome } from '../../game/agrouMechanics';
import { createVolumetricCloudSeaShaderMaterial } from './stylizedAssets';
import type { FoliageLibrary } from './buildRealisticFoliage';
import { mergeStatic } from './buildSonDoongMap';

export interface ScenicBackdropHandle {
  group: THREE.Group;
  update: (params: { biomeKey: AgrouMapBiome; isDay: boolean; elapsed: number }) => void;
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function vnoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * 4-octave Ridged-Multifractal FBM: creates razor-sharp realistic alpine crests,
 * craggy mountain ridges, and deep erosion valleys (NEVER lumpy spheres!).
 */
function ridgedFbm(x: number, y: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < 4; i++) {
    const n = vnoise2(x * freq, y * freq);
    let signal = 1.0 - Math.abs(n * 2.0 - 1.0);
    signal = signal * signal * weight;
    weight = Math.max(0.15, Math.min(1.0, signal * 1.8));
    sum += signal * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

interface MountainRingSpec {
  innerRadius: number;
  outerRadius: number;
  baseY: number;
  maxHeight: number;
  radialSegs: number;
  angularSegs: number;
  noiseFreq: number;
  seed: number;
  lowColor: number;
  forestColor: number;
  cliffColor: number;
  peakColor: number;
  snowLine?: number;
  northBoost?: number;
}

/**
 * Builds a dramatic 360-degree Ridged-Multifractal Mountain Massif ring with slope & altitude
 * vertex coloring (forested slopes -> rocky granite cliff faces -> sunlit/snowy sharp peaks).
 */
export function createRidgedMountainRingGeometry(spec: MountainRingSpec): THREE.BufferGeometry {
  const {
    innerRadius,
    outerRadius,
    baseY,
    maxHeight,
    radialSegs,
    angularSegs,
    noiseFreq,
    seed,
    lowColor,
    forestColor,
    cliffColor,
    peakColor,
    snowLine = 0.78,
    northBoost = 1.25,
  } = spec;

  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const heights: number[] = [];

  for (let r = 0; r <= radialSegs; r++) {
    const rt = r / radialSegs;
    const rad = innerRadius + (outerRadius - innerRadius) * rt;
    // Envelope rises cleanly from baseY at inner/outer skirts to monumental sharp ridge crest at rt ~ 0.52
    const profile = Math.sin(rt * Math.PI);
    const ridgeMask = Math.pow(profile, 0.82);

    for (let a = 0; a <= angularSegs; a++) {
      const at = a / angularSegs;
      const theta = at * Math.PI * 2;
      const x = Math.cos(theta) * rad;
      const z = Math.sin(theta) * rad;

      const nx = x * noiseFreq + seed * 13.7;
      const nz = z * noiseFreq - seed * 9.3;
      const ridged = ridgedFbm(nx, nz);
      const broad = 0.55 + 0.45 * vnoise2(nx * 0.35 + 4.1, nz * 0.35 - 2.3);
      // Make northern vista peaks extra monumental since players face North toward hero landmarks!
      const dirBoost = z < 0 ? 1.0 + Math.min(1, -z / outerRadius) * (northBoost - 1.0) : 0.88;

      // Moon notch: keep the ridge low around azimuth +10deg (from -Z) so the giant moon stays visible.
      const off = Math.abs(Math.atan2(x, -z) - THREE.MathUtils.degToRad(10));
      const notch = 1 - THREE.MathUtils.smoothstep(off, THREE.MathUtils.degToRad(10), THREE.MathUtils.degToRad(18));
      const h = ridgeMask * maxHeight * (0.28 + ridged * 0.88) * broad * dirBoost * (1 - 0.8 * notch);
      const y = baseY + h;

      verts.push(x, y, z);
      uvs.push(at * 16.0, rt * 3.0);
      heights.push(h / Math.max(1, maxHeight * dirBoost));
    }
  }

  const stride = angularSegs + 1;
  for (let r = 0; r < radialSegs; r++) {
    for (let a = 0; a < angularSegs; a++) {
      const i0 = r * stride + a;
      const i1 = i0 + 1;
      const i2 = (r + 1) * stride + a;
      const i3 = i2 + 1;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Slope + altitude natural biome coloring (forest on gentler slopes, rugged cliff rock on steep faces, mist/snow on summits!)
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(verts.length);
  const cLow = new THREE.Color(lowColor);
  const cForest = new THREE.Color(forestColor);
  const cCliff = new THREE.Color(cliffColor);
  const cPeak = new THREE.Color(peakColor);
  const tmp = new THREE.Color();

  for (let i = 0; i < normAttr.count; i++) {
    const ny = Math.max(0, Math.min(1, normAttr.getY(i)));
    const hNorm = heights[i];
    const slopeSteepness = 1.0 - ny; // 0 = flat, 1 = vertical cliff

    // Base valley -> forest gradient
    tmp.copy(cLow).lerp(cForest, Math.min(1, hNorm * 2.2));
    // Expose weathered craggy rock on steep slopes
    const rockFactor = THREE.MathUtils.smoothstep(slopeSteepness, 0.22, 0.56);
    tmp.lerp(cCliff, rockFactor * 0.88);
    // High peak snow/mist/sunlit summit cap
    const peakFactor = THREE.MathUtils.smoothstep(hNorm, snowLine - 0.16, snowLine + 0.12);
    tmp.lerp(cPeak, peakFactor * (0.95 - rockFactor * 0.35));

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Sculpted realistic distant Hạ Long limestone karst pinnacle with overhanging tidal sea-notch
 * and multi-octave jagged crag silhouette!
 */
function createDistantKarstGeometry(
  baseRadius: number,
  height: number,
  seed: number
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(baseRadius * 0.62, baseRadius * 0.92, height, 11, 7);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cTide = new THREE.Color(0x283534);
  const cRock = new THREE.Color(0xb8c0b8);
  const cMoss = new THREE.Color(0x2c6e3b);
  const cCrown = new THREE.Color(0x3f8c45);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const yn = (y + height * 0.5) / height; // 0 bottom -> 1 top
    const ang = Math.atan2(z, x);

    // Signature Hạ Long overhanging tidal sea-notch right near waterline
    const seaNotch = yn < 0.22 ? 0.78 + yn * 1.1 : 1.0;
    // Asymmetric jagged limestone ribs & craggy ridges
    const crag =
      1.0 +
      Math.sin(ang * 3 + seed * 2.1) * 0.24 +
      Math.cos(ang * 5 - seed * 1.4 + yn * 3.0) * 0.15 +
      (vnoise2(ang * 2.5 + seed, yn * 4.0) - 0.5) * 0.22;
    const crownTaper = yn > 0.72 ? 1.0 - Math.pow((yn - 0.72) / 0.28, 1.4) * 0.55 : 1.0;
    const scale = seaNotch * crag * crownTaper;
    x *= scale;
    z *= scale;

    // Jagged multi-peak summit ridge
    if (yn > 0.75) {
      y += Math.sin(ang * 2 + seed) * height * 0.08 * ((yn - 0.75) / 0.25);
    }

    pos.setXYZ(i, x, y + height * 0.5 - 2.0, z);

    // Vertex color: dark wet tidal waterline -> pale striated limestone cliff -> lush emerald rainforest crown!
    if (yn < 0.16) {
      tmp.copy(cTide).lerp(cRock, yn / 0.16);
    } else if (yn < 0.68) {
      const mossPatch = THREE.MathUtils.smoothstep(vnoise2(ang * 3.0 + seed, yn * 5.0), 0.48, 0.78);
      tmp.copy(cRock).lerp(cMoss, mossPatch * 0.55);
    } else {
      tmp.copy(cRock).lerp(cCrown, THREE.MathUtils.smoothstep(yn, 0.64, 0.88));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Builds breathtaking, real-world majestic 360-degree distant backdrops for ALL 7 biomes!
 */
export function buildScenicBackdrops(deps: {
  craggyMountainTex: THREE.CanvasTexture;
  limestoneStrataTex: THREE.CanvasTexture;
  yinYangRoofTex: THREE.CanvasTexture;
  hoiAnPlasterTex: THREE.CanvasTexture;
  foliage: FoliageLibrary;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}): ScenicBackdropHandle {
  const {
    craggyMountainTex,
    limestoneStrataTex,
    yinYangRoofTex,
    hoiAnPlasterTex,
    foliage,
    trackGeo,
    trackMat,
  } = deps;

  const root = new THREE.Group();

  const mountainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: craggyMountainTex,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );

  const farKarstMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: limestoneStrataTex,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
    })
  );

  // Subtle soaring birds shared geometry (eagles for mountains / seagulls for Ha Long!)
  const birdGeo = trackGeo(new THREE.BufferGeometry());
  birdGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.45, -1.35, 0.22, -0.25, 0, 0.05, -0.18,
        0, 0, 0.45, 0, 0.05, -0.18, 1.35, 0.22, -0.25,
      ],
      3
    )
  );
  birdGeo.computeVertexNormals();
  const seagullMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf7fbff, side: THREE.DoubleSide }));
  const eagleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2c241e, side: THREE.DoubleSide }));

  interface SoaringBird {
    mesh: THREE.Mesh;
    radius: number;
    height: number;
    speed: number;
    phase: number;
  }

  // =========================================================================
  // 1. CẦU VÀNG (BÀ NÀ HILLS) — TOWERING TRƯỜNG SƠN MASSIF & VOLUMETRIC SEA OF CLOUDS
  // =========================================================================
  const cauVangBg = new THREE.Group();
  root.add(cauVangBg);

  // Inner dramatic forested mountain peaks encircling Bà Nà summit (framed to give crisp sky/mist contrast behind the Colossal Hands!)
  const baNaInnerGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 94,
      outerRadius: 168,
      baseY: -24,
      maxHeight: 54,
      radialSegs: 14,
      angularSegs: 84,
      noiseFreq: 0.024,
      seed: 2.3,
      lowColor: 0x20472e,
      forestColor: 0x376f3f,
      cliffColor: 0x6b746c,
      peakColor: 0x5c8b55,
      snowLine: 0.88,
      northBoost: 1.12,
    })
  );
  cauVangBg.add(new THREE.Mesh(baNaInnerGeo, mountainMat));

  // Distant monumental blue-mist Trường Sơn horizon peaks soaring up to 96m!
  const baNaOuterGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 155,
      outerRadius: 255,
      baseY: -22,
      maxHeight: 96,
      radialSegs: 12,
      angularSegs: 76,
      noiseFreq: 0.017,
      seed: 7.9,
      lowColor: 0x396070,
      forestColor: 0x588292,
      cliffColor: 0x879eaa,
      peakColor: 0xc2d8e6,
      snowLine: 0.72,
      northBoost: 1.35,
    })
  );
  cauVangBg.add(new THREE.Mesh(baNaOuterGeo, mountainMat));

  // 2-tier Animated Volumetric Sea of Clouds billowing smoothly beneath Cầu Vàng!
  const cloudSeaMat1 = trackMat(createVolumetricCloudSeaShaderMaterial({ opacity: 0.88, speed: 0.018 }));
  const cloudSeaMat2 = trackMat(createVolumetricCloudSeaShaderMaterial({ opacity: 0.72, speed: 0.026 }));
  const cloudSeaPlaneGeo = trackGeo(new THREE.PlaneGeometry(360, 360, 32, 32));
  cloudSeaPlaneGeo.rotateX(-Math.PI / 2);

  const cloudSea1 = new THREE.Mesh(cloudSeaPlaneGeo, cloudSeaMat1);
  cloudSea1.position.set(0, -6.2, -24);
  cauVangBg.add(cloudSea1);

  const cloudSea2 = new THREE.Mesh(cloudSeaPlaneGeo, cloudSeaMat2);
  cloudSea2.position.set(16, -11.2, -42);
  cloudSea2.rotation.y = 0.85;
  cauVangBg.add(cloudSea2);

  // Soaring mountain eagles gliding over the cloud gorge
  const cauVangBirds: SoaringBird[] = [];
  for (let i = 0; i < 6; i++) {
    const bird = new THREE.Mesh(birdGeo, eagleMat);
    bird.scale.setScalar(0.85 + hash2(i, 4.1) * 0.4);
    cauVangBg.add(bird);
    cauVangBirds.push({
      mesh: bird,
      radius: 42 + i * 11,
      height: 24 + (i % 3) * 8,
      speed: 0.14 + (i % 3) * 0.04,
      phase: i * 1.15,
    });
  }

  // =========================================================================
  // 2. VỊNH HẠ LONG — VAST 44-ISLAND LIMESTONE ARCHIPELAGO + SOARING SEAGULLS
  // =========================================================================
  const haLongBg = new THREE.Group();
  root.add(haLongBg);

  // 3 concentric depth rings of sculpted karst islands fading naturally into sea mist!
  const karstRingConfigs = [
    { count: 14, rMin: 86, rMax: 122, hMin: 24, hMax: 44, radMin: 8, radMax: 15 },
    { count: 16, rMin: 132, rMax: 176, hMin: 30, hMax: 56, radMin: 11, radMax: 21 },
    { count: 14, rMin: 186, rMax: 240, hMin: 36, hMax: 68, radMin: 15, radMax: 26 },
  ];

  let karstSeed = 10;
  for (let ringIdx = 0; ringIdx < karstRingConfigs.length; ringIdx++) {
    const cfg = karstRingConfigs[ringIdx];
    for (let i = 0; i < cfg.count; i++) {
      karstSeed += 1.73;
      const baseAngle = (i / cfg.count) * Math.PI * 2 + ringIdx * 0.41 + (hash2(i, karstSeed) - 0.5) * 0.24;
      const dist = cfg.rMin + hash2(i * 3, karstSeed) * (cfg.rMax - cfg.rMin);
      const kx = Math.cos(baseAngle) * dist;
      const kz = Math.sin(baseAngle) * dist;
      // Preserve a breathtaking central open emerald sea channel on the northern horizon behind Hòn Trống Mái & cruise bay!
      if (ringIdx === 0 && kz < -25 && Math.abs(kx) < 40) continue;
      const vistaBoost = kz < -15 ? 1.18 : 0.94;
      const kh = (cfg.hMin + hash2(i, karstSeed + 4.1) * (cfg.hMax - cfg.hMin)) * vistaBoost;
      const kr = cfg.radMin + hash2(i, karstSeed + 7.2) * (cfg.radMax - cfg.radMin);

      const kGeo = trackGeo(createDistantKarstGeometry(kr, kh, karstSeed));
      const kMesh = new THREE.Mesh(kGeo, farKarstMat);
      kMesh.position.set(kx, -1.2, kz);
      kMesh.rotation.y = hash2(i, karstSeed + 9.4) * Math.PI * 2;
      haLongBg.add(kMesh);

      // Lush organic tropical jungle crown on near & mid ring karsts!
      if (ringIdx <= 1) {
        const crown = foliage.createOrganicCanopyCrown({
          radiusX: kr * 0.72,
          radiusZ: kr * 0.68,
          height: kh * 0.22,
          clusters: ringIdx === 0 ? 6 : 4,
          seed: karstSeed,
        });
        crown.position.set(kx, kh * 0.76, kz);
        haLongBg.add(crown);
      }
    }
  }

  // Soaring coastal seagulls over emerald bay
  const haLongBirds: SoaringBird[] = [];
  for (let i = 0; i < 8; i++) {
    const gull = new THREE.Mesh(birdGeo, seagullMat);
    gull.scale.setScalar(0.65 + hash2(i, 6.2) * 0.35);
    haLongBg.add(gull);
    haLongBirds.push({
      mesh: gull,
      radius: 26 + i * 9,
      height: 15 + (i % 4) * 5,
      speed: 0.22 + (i % 3) * 0.05,
      phase: i * 0.85,
    });
  }

  // =========================================================================
  // 3. PHỐ CỔ HỘI AN — STEPPED TERRACOTTA ROOFSCAPE, PALM RIVERBANKS & NGŨ HÀNH SƠN
  // =========================================================================
  const hoiAnBg = new THREE.Group();
  root.add(hoiAnBg);

  // Soft low distant Quảng Nam coastal hills far on the horizon — authentic flat historic Hội An river-delta feel!
  const hoiAnHorizonGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 164,
      outerRadius: 260,
      baseY: -5,
      maxHeight: 20,
      radialSegs: 10,
      angularSegs: 72,
      noiseFreq: 0.018,
      seed: 14.2,
      lowColor: 0x547367,
      forestColor: 0x6b8a84,
      cliffColor: 0x91a5ac,
      peakColor: 0xb7c6ce,
      snowLine: 0.92,
      northBoost: 1.12,
    })
  );
  hoiAnBg.add(new THREE.Mesh(hoiAnHorizonGeo, mountainMat));

  // Stepped 2nd-tier Ancient Town mustard-yellow gabled shophouse rooftops beyond North/West/East streets
  const bgWallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6b848, map: hoiAnPlasterTex, roughness: 0.88 })
  );
  const bgRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xa64e32, map: yinYangRoofTex, roughness: 0.88 })
  );
  const bgSlopeGeo = trackGeo(new THREE.BoxGeometry(9.6, 0.24, 5.2));
  const bgGableGeo = trackGeo(new THREE.BoxGeometry(0.45, 2.2, 7.0));
  const bgBodyGeo = trackGeo(new THREE.BoxGeometry(9.0, 7.6, 7.0));

  // Opposite North bank gabled terracotta roofs + lush riverside coconut palms & broadleaf trees
  for (let i = -5; i <= 5; i++) {
    const bx = i * 11.2 + (hash2(i, 3.3) - 0.5) * 2.2;
    const bz = -44.0 - Math.abs(i) * 1.3 - hash2(i, 5.1) * 4.5;
    const hScale = 0.85 + hash2(i, 2.2) * 0.35;
    const wallTopY = 7.6 * hScale - 0.4;
    const house = new THREE.Mesh(bgBodyGeo, bgWallMat);
    house.scale.set(1.0, hScale, 1.0);
    house.position.set(bx, wallTopY - 3.8 * hScale, bz);
    hoiAnBg.add(house);

    // Authentic pitched double-slope tiled roof + stepped ochre firewall gable ends!
    const fSlope = new THREE.Mesh(bgSlopeGeo, bgRoofMat);
    fSlope.position.set(bx, wallTopY + 0.9, bz + 1.8);
    fSlope.rotation.x = 0.4;
    const bSlope = new THREE.Mesh(bgSlopeGeo, bgRoofMat);
    bSlope.position.set(bx, wallTopY + 0.9, bz - 1.8);
    bSlope.rotation.x = -0.4;
    const gLeft = new THREE.Mesh(bgGableGeo, bgWallMat);
    gLeft.position.set(bx - 4.35, wallTopY + 0.85, bz);
    const gRight = new THREE.Mesh(bgGableGeo, bgWallMat);
    gRight.position.set(bx + 4.35, wallTopY + 0.85, bz);
    hoiAnBg.add(fSlope, bSlope, gLeft, gRight);

    // Tall curved tropical coconut palm swaying behind ancient roofs!
    if (i % 2 === 0) {
      const palm = foliage.createPalmTree({
        height: 11.5 + hash2(i, 8.1) * 3.8,
        lean: 1.6,
        leanAngle: i * 0.9 + 0.5,
        frondCount: 10,
        seed: i + 30,
      });
      palm.position.set(bx + 4.8, -0.3, bz + 4.5);
      hoiAnBg.add(palm);
    } else {
      const tree = foliage.createBroadleafTree({
        height: 11.0 + hash2(i, 6.7) * 3.2,
        canopyRadius: 4.5,
        palette: i % 3 === 0 ? 'sunlit' : 'tropical',
        seed: i + 50,
      });
      tree.position.set(bx - 4.4, -0.3, bz + 5.2);
      hoiAnBg.add(tree);
    }
  }

  // Lush palm & tropical tree skyline behind West, East & South ancient rooftops
  for (let s = 0; s < 18; s++) {
    const ang = (s / 18) * Math.PI * 2;
    const dist = 48 + hash2(s, 9.1) * 18;
    const tx = Math.cos(ang) * dist;
    const tz = Math.sin(ang) * dist;
    if (tz < -32 && Math.abs(tx) < 42) continue; // Already populated on North riverbank
    const isPalm = s % 2 === 0;
    const obj = isPalm
      ? foliage.createPalmTree({ height: 12.2 + hash2(s, 4.2) * 3.5, lean: 1.5, leanAngle: ang + 1.2, seed: s + 70 })
      : foliage.createBroadleafTree({ height: 11.5 + hash2(s, 5.5) * 3.0, canopyRadius: 4.8, palette: 'tropical', seed: s + 90 });
    obj.position.set(tx, -0.3, tz);
    hoiAnBg.add(obj);
  }

  // =========================================================================
  // 4. HANG SƠN ĐOÒNG — SUNLIT TROPICAL JUNGLE TREES PERCHED ABOVE DOLINE RIM
  // =========================================================================
  const sonDoongBg = new THREE.Group();
  root.add(sonDoongBg);

  // Towering lush rainforest trees ringing the collapsed skylight rim (y = 26..29m!)
  // Silhouetted dramatically against the REAL blue sky & drifting sunlit clouds!
  const dolineX = 2.0;
  const dolineZ = -22.5;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const rx = dolineX + Math.cos(a) * (13.8 + hash2(i, 2.4) * 3.5);
    const rz = dolineZ + Math.sin(a) * (11.5 + hash2(i, 4.8) * 3.0);
    const tree = foliage.createBroadleafTree({
      height: 11.5 + hash2(i, 7.1) * 5.0,
      canopyRadius: 4.8 + hash2(i, 9.3) * 1.8,
      palette: i % 2 === 0 ? 'sunlit' : 'tropical',
      seed: i + 120,
    });
    tree.position.set(rx, 26.8, rz);
    sonDoongBg.add(tree);
  }

  // Distant emerald jungle ridges visible high above the cave opening
  const sonDoongOuterGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 92,
      outerRadius: 175,
      baseY: 16,
      maxHeight: 52,
      radialSegs: 10,
      angularSegs: 60,
      noiseFreq: 0.025,
      seed: 22.5,
      lowColor: 0x1e4d2e,
      forestColor: 0x357840,
      cliffColor: 0x627067,
      peakColor: 0x5c9658,
      snowLine: 0.9,
      northBoost: 1.25,
    })
  );
  sonDoongBg.add(new THREE.Mesh(sonDoongOuterGeo, mountainMat));

  // =========================================================================
  // 5. ORIGINAL 3 BIOMES — MAJESTIC 360-DEGREE MOUNTAIN HORIZON MASSIFS
  // =========================================================================
  // 5A. Redwood Forest Camp: Towering Pacific-Northwest misty evergreen peaks
  const forestBg = new THREE.Group();
  root.add(forestBg);
  const forestRangeGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 88,
      outerRadius: 195,
      baseY: -8,
      maxHeight: 68,
      radialSegs: 14,
      angularSegs: 76,
      noiseFreq: 0.022,
      seed: 31.1,
      lowColor: 0x1d3e2a,
      forestColor: 0x2f5e3e,
      cliffColor: 0x5b6865,
      peakColor: 0x9bb2ba,
      snowLine: 0.84,
      northBoost: 1.32,
    })
  );
  forestBg.add(new THREE.Mesh(forestRangeGeo, mountainMat));

  // 5B. Frostpeak Nordic Citadel: Dramatic jagged snow-capped Himalayan/Alpine glaciers!
  const frostBg = new THREE.Group();
  root.add(frostBg);
  const frostRangeGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 86,
      outerRadius: 205,
      baseY: -6,
      maxHeight: 86,
      radialSegs: 15,
      angularSegs: 84,
      noiseFreq: 0.024,
      seed: 44.7,
      lowColor: 0x465c72,
      forestColor: 0x607c96,
      cliffColor: 0x3f4e60,
      peakColor: 0xf4f9ff,
      snowLine: 0.44,
      northBoost: 1.38,
    })
  );
  frostBg.add(new THREE.Mesh(frostRangeGeo, mountainMat));

  // 5C. Autumn Riverside Meadow: Fiery golden-crimson & forest Appalachian ridges!
  const autumnBg = new THREE.Group();
  root.add(autumnBg);
  const autumnRangeGeo = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 90,
      outerRadius: 200,
      baseY: -8,
      maxHeight: 66,
      radialSegs: 14,
      angularSegs: 76,
      noiseFreq: 0.021,
      seed: 57.4,
      lowColor: 0x3b582e,
      forestColor: 0x9d5828,
      cliffColor: 0x6c635c,
      peakColor: 0xd9924c,
      snowLine: 0.82,
      northBoost: 1.3,
    })
  );
  autumnBg.add(new THREE.Mesh(autumnRangeGeo, mountainMat));

  const update: ScenicBackdropHandle['update'] = ({ biomeKey, isDay, elapsed }) => {
    cauVangBg.visible = biomeKey === 'cau_vang';
    haLongBg.visible = biomeKey === 'ha_long';
    hoiAnBg.visible = biomeKey === 'hoi_an';
    sonDoongBg.visible = biomeKey === 'son_doong';
    forestBg.visible = biomeKey === 'forest';
    frostBg.visible = biomeKey === 'frostpeak';
    autumnBg.visible = biomeKey === 'autumn';

    // Animate Cầu Vàng volumetric cloud sea & soaring eagles
    if (cauVangBg.visible) {
      cloudSeaMat1.uniforms.uTime.value = elapsed;
      cloudSeaMat2.uniforms.uTime.value = elapsed;
      cloudSeaMat1.uniforms.uTopColor.value.setHex(isDay ? 0xfffaf0 : 0x263954);
      cloudSeaMat1.uniforms.uShadowColor.value.setHex(isDay ? 0xa9c5de : 0x101c30);
      cloudSeaMat2.uniforms.uTopColor.value.setHex(isDay ? 0xf6f2e8 : 0x20324c);
      cloudSeaMat2.uniforms.uShadowColor.value.setHex(isDay ? 0x9ab8d4 : 0x0d1728);
      for (const b of cauVangBirds) {
        const ang = elapsed * b.speed + b.phase;
        const bx = Math.cos(ang) * b.radius;
        const bz = Math.sin(ang) * b.radius - 16;
        b.mesh.position.set(bx, b.height + Math.sin(elapsed * 1.4 + b.phase) * 1.2, bz);
        b.mesh.rotation.y = -ang;
        b.mesh.rotation.z = Math.sin(elapsed * 4.5 + b.phase) * 0.16;
      }
    }

    // Animate Vịnh Hạ Long soaring seagulls
    if (haLongBg.visible) {
      for (const b of haLongBirds) {
        const ang = elapsed * b.speed + b.phase;
        const bx = Math.cos(ang) * b.radius;
        const bz = Math.sin(ang) * b.radius - 18;
        b.mesh.position.set(bx, b.height + Math.sin(elapsed * 1.8 + b.phase) * 1.0, bz);
        b.mesh.rotation.y = -ang;
        b.mesh.rotation.z = Math.sin(elapsed * 5.8 + b.phase) * 0.22;
      }
    }
  };

  mergeStatic(hoiAnBg, trackGeo); // nothing in the Hội An backdrop animates
  return { group: root, update };
}
