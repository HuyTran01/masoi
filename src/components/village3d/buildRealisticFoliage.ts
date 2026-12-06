import * as THREE from 'three';

export interface FoliageLibrary {
  pineBoughMat: THREE.MeshStandardMaterial;
  pineBoughSnowMat: THREE.MeshStandardMaterial;
  broadleafTropicalMat: THREE.MeshStandardMaterial;
  broadleafSunlitMat: THREE.MeshStandardMaterial;
  broadleafAutumnGoldMat: THREE.MeshStandardMaterial;
  broadleafAutumnRedMat: THREE.MeshStandardMaterial;
  palmFrondMat: THREE.MeshStandardMaterial;
  barkDarkMat: THREE.MeshStandardMaterial;
  barkPalmMat: THREE.MeshStandardMaterial;
  coconutMat: THREE.MeshStandardMaterial;
  frondGeo: THREE.BufferGeometry;
  boughFanGeo: THREE.BufferGeometry;
  leafClusterStarGeo: THREE.BufferGeometry;
  createPalmTree: (opts?: {
    height?: number;
    lean?: number;
    leanAngle?: number;
    frondCount?: number;
    seed?: number;
  }) => THREE.Group;
  createMontanePine: (opts?: {
    height?: number;
    radius?: number;
    snowy?: boolean;
    seed?: number;
  }) => THREE.Group;
  createBroadleafTree: (opts?: {
    height?: number;
    canopyRadius?: number;
    palette?: 'tropical' | 'sunlit' | 'autumn_gold' | 'autumn_red';
    seed?: number;
  }) => THREE.Group;
  createOrganicCanopyCrown: (opts?: {
    radiusX?: number;
    radiusZ?: number;
    height?: number;
    clusters?: number;
    seed?: number;
  }) => THREE.Group;
}

function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Curved 5-segment arching pinnate palm frond geometry (origin at stem base, arches outward along +Z and droops gracefully).
 */
function createCurvedPalmFrondGeometry(): THREE.BufferGeometry {
  const segs = 5;
  const width = 1.45;
  const length = 3.55;
  const verts: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length;
    // Graceful upward arch then natural tropical droop toward tip
    const y = Math.sin(t * Math.PI * 0.78) * 0.85 - Math.pow(t, 2.2) * 1.12;
    const halfW = width * 0.5 * (0.45 + Math.sin(t * Math.PI) * 0.65);
    const vCenterDrop = -0.14 * Math.sin(t * Math.PI); // subtle V-trough cross-section!

    // Left edge, center spine, right edge
    verts.push(-halfW, y + vCenterDrop, z);
    verts.push(0, y + 0.05, z);
    verts.push(halfW, y + vCenterDrop, z);

    uvs.push(0, t, 0.5, t, 1, t);
    normals.push(-0.22, 0.94, 0.1, 0, 1, 0.05, 0.22, 0.94, 0.1);

    if (i < segs) {
      const r0 = i * 3;
      const r1 = (i + 1) * 3;
      indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
      indices.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 3D crossed drooping pine bough card geometry (origin at branch root, fans outward along +Z).
 */
function createPineBoughFanGeometry(): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Two slightly curved intersecting bough planes forming a full 3D feathery bough spray
  const planes = [
    { roll: 0.0, pitch: -0.22, w: 1.35, l: 2.15 },
    { roll: 0.58, pitch: -0.14, w: 1.05, l: 1.95 },
    { roll: -0.58, pitch: -0.14, w: 1.05, l: 1.95 },
  ];

  let baseIdx = 0;
  for (const p of planes) {
    const cr = Math.cos(p.roll);
    const sr = Math.sin(p.roll);
    const hw = p.w * 0.5;
    const midY = 0.28 + p.pitch * 0.35;
    const tipY = p.pitch * 1.45;

    const pts: Array<[number, number, number]> = [
      [-hw * 0.45, 0.06, 0],
      [hw * 0.45, 0.06, 0],
      [-hw, midY, p.l * 0.52],
      [hw, midY, p.l * 0.52],
      [-hw * 0.65, tipY, p.l],
      [hw * 0.65, tipY, p.l],
    ];
    for (const [x, y, z] of pts) {
      const rx = x * cr - y * sr;
      const ry = x * sr + y * cr;
      verts.push(rx, ry, z);
    }
    uvs.push(0, 0, 1, 0, 0, 0.52, 1, 0.52, 0, 1, 1, 1);
    indices.push(
      baseIdx, baseIdx + 2, baseIdx + 1,
      baseIdx + 1, baseIdx + 2, baseIdx + 3,
      baseIdx + 2, baseIdx + 4, baseIdx + 3,
      baseIdx + 3, baseIdx + 4, baseIdx + 5
    );
    baseIdx += 6;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 3-plane 3D volumetric leaf-cluster starburst geometry (looks organically lush from every angle!).
 */
function createLeafClusterStarGeometry(): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const r = 1.0;

  const rotations = [
    new THREE.Euler(0.25, 0, 0.15),
    new THREE.Euler(-0.32, Math.PI / 3, -0.2),
    new THREE.Euler(0.18, (Math.PI * 2) / 3, 0.35),
    new THREE.Euler(Math.PI * 0.42, 0.4, 0.12),
  ];

  const v = new THREE.Vector3();
  const baseCorners: Array<[number, number, number]> = [
    [-r, -r, 0],
    [r, -r, 0],
    [r, r, 0],
    [-r, r, 0],
  ];

  let idx = 0;
  for (const euler of rotations) {
    for (const [x, y, z] of baseCorners) {
      v.set(x, y, z).applyEuler(euler);
      verts.push(v.x, v.y, v.z);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(idx, idx + 1, idx + 2, idx, idx + 2, idx + 3);
    idx += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  // Radial upward-biased normals so canopy clusters receive gorgeous outdoor top-sun lighting!
  const normals = new Float32Array(verts.length);
  for (let i = 0; i < verts.length; i += 3) {
    v.set(verts[i], verts[i + 1] + 0.65, verts[i + 2]).normalize();
    normals[i] = v.x;
    normals[i + 1] = v.y;
    normals[i + 2] = v.z;
  }
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

/**
 * Shared procedural realistic foliage library (zero 404s, full resource tracking & disposal).
 */
export function createRealisticFoliageLibrary(deps: {
  pineBoughTex: THREE.CanvasTexture;
  broadleafClusterTex: THREE.CanvasTexture;
  palmFrondTex: THREE.CanvasTexture;
  woodTex: THREE.CanvasTexture;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}): FoliageLibrary {
  const { pineBoughTex, broadleafClusterTex, palmFrondTex, woodTex, trackGeo, trackMat } = deps;

  const pineBoughMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pineBoughTex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.0,
    })
  );

  const pineBoughSnowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdff0fa,
      map: pineBoughTex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
    })
  );

  const broadleafTropicalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x62a848,
      map: broadleafClusterTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
    })
  );

  const broadleafSunlitMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8cc850,
      map: broadleafClusterTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
    })
  );

  const broadleafAutumnGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4a836,
      map: broadleafClusterTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.8,
      metalness: 0.0,
    })
  );

  const broadleafAutumnRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd6482b,
      map: broadleafClusterTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.8,
      metalness: 0.0,
    })
  );

  const palmFrondMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: palmFrondTex,
      alphaTest: 0.3,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.02,
    })
  );

  const barkDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x563d2b,
      map: woodTex,
      roughness: 0.94,
    })
  );

  const barkPalmMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7b634b,
      map: woodTex,
      roughness: 0.92,
    })
  );

  const coconutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c7c2e,
      roughness: 0.65,
    })
  );

  const frondGeo = trackGeo(createCurvedPalmFrondGeometry());
  const boughFanGeo = trackGeo(createPineBoughFanGeometry());
  const leafClusterStarGeo = trackGeo(createLeafClusterStarGeometry());
  const palmSegGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.21, 1.08, 7));
  const coconutGeo = trackGeo(new THREE.SphereGeometry(0.18, 7, 6));
  const pineTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.42, 1.0, 7));
  const branchTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.4, 1.0, 7));

  const createPalmTree: FoliageLibrary['createPalmTree'] = (opts = {}) => {
    const height = opts.height ?? 7.8;
    const lean = opts.lean ?? 1.25;
    const leanAngle = opts.leanAngle ?? 0.4;
    const frondCount = opts.frondCount ?? 11;
    const seed = opts.seed ?? 1.0;

    const g = new THREE.Group();
    const segs = 7;
    const segH = height / segs;
    const dirX = Math.cos(leanAngle);
    const dirZ = Math.sin(leanAngle);

    let topX = 0;
    let topY = 0;
    let topZ = 0;

    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const bend0 = Math.pow(t0, 1.65) * lean;
      const bend1 = Math.pow(t1, 1.65) * lean;
      const mx = dirX * (bend0 + bend1) * 0.5;
      const my = (t0 + t1) * 0.5 * height;
      const mz = dirZ * (bend0 + bend1) * 0.5;

      const seg = new THREE.Mesh(palmSegGeo, barkPalmMat);
      const radiusScale = 1.28 - t0 * 0.52;
      seg.scale.set(radiusScale, segH * 1.04, radiusScale);
      seg.position.set(mx, my, mz);
      // Tilt segment smoothly along curve tangent
      const slope = ((bend1 - bend0) / segH) * 0.92;
      seg.rotation.z = -dirX * slope;
      seg.rotation.x = dirZ * slope;
      seg.castShadow = s < 5;
      g.add(seg);

      if (s === segs - 1) {
        topX = dirX * bend1;
        topY = height;
        topZ = dirZ * bend1;
      }
    }

    // Crown hub + cluster of 4 green coconuts beneath fronds
    const crown = new THREE.Group();
    crown.position.set(topX, topY - 0.1, topZ);
    g.add(crown);

    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2 + seed;
      const nut = new THREE.Mesh(coconutGeo, coconutMat);
      nut.position.set(Math.cos(ca) * 0.24, -0.22, Math.sin(ca) * 0.24);
      crown.add(nut);
    }

    // 2 whorls of arched pinnate palm fronds (upper upright + lower graceful drooping crown)
    for (let f = 0; f < frondCount; f++) {
      const isUpper = f >= Math.floor(frondCount * 0.58);
      const yaw = (f / frondCount) * Math.PI * 2 + hash2(f, seed) * 0.38;
      const frond = new THREE.Mesh(frondGeo, palmFrondMat);
      frond.rotation.y = yaw;
      frond.rotation.x = isUpper ? -0.34 - hash2(f, seed + 3) * 0.2 : 0.14 + hash2(f, seed + 5) * 0.24;
      const fScale = (isUpper ? 0.82 : 1.05) * (0.85 + hash2(f, seed + 7) * 0.26);
      frond.scale.setScalar(fScale);
      frond.castShadow = true;
      crown.add(frond);
    }

    return g;
  };

  const createMontanePine: FoliageLibrary['createMontanePine'] = (opts = {}) => {
    const height = opts.height ?? 11.5;
    const radius = opts.radius ?? 3.0;
    const snowy = opts.snowy ?? false;
    const seed = opts.seed ?? 1.0;

    const g = new THREE.Group();
    const trunk = new THREE.Mesh(pineTrunkGeo, barkDarkMat);
    trunk.scale.set(radius * 0.34, height * 0.92, radius * 0.34);
    trunk.position.y = height * 0.46;
    trunk.castShadow = true;
    g.add(trunk);

    const mat = snowy ? pineBoughSnowMat : pineBoughMat;
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1); // 0 bottom -> 1 spire
      const y = height * (0.24 + f * 0.71);
      const tierRadius = radius * (1.08 - f * 0.76);
      const boughsInTier = t < 3 ? 6 : t < 5 ? 5 : 4;
      for (let b = 0; b < boughsInTier; b++) {
        const yaw = (b / boughsInTier) * Math.PI * 2 + t * 0.72 + hash2(b + t * 7, seed) * 0.45;
        const bough = new THREE.Mesh(boughFanGeo, mat);
        bough.position.set(0, y, 0);
        bough.rotation.y = yaw;
        bough.rotation.x = 0.08 + (1 - f) * 0.14 + (hash2(b, t + seed) - 0.5) * 0.12;
        const sLen = (tierRadius / 1.85) * (0.88 + hash2(b * 3, seed + t) * 0.28);
        bough.scale.set(sLen * 0.92, sLen * 0.85, sLen);
        g.add(bough);
      }
    }

    // Feathery top leader spire tuft
    const tip = new THREE.Mesh(boughFanGeo, mat);
    tip.position.set(0, height * 0.94, 0);
    tip.rotation.x = -Math.PI * 0.44;
    tip.scale.setScalar(radius * 0.26);
    g.add(tip);

    return g;
  };

  const createBroadleafTree: FoliageLibrary['createBroadleafTree'] = (opts = {}) => {
    const height = opts.height ?? 8.5;
    const canopyRadius = opts.canopyRadius ?? 3.6;
    const palette = opts.palette ?? 'tropical';
    const seed = opts.seed ?? 1.0;

    const g = new THREE.Group();

    // Lower main trunk
    const trunkH = height * 0.54;
    const trunk = new THREE.Mesh(branchTrunkGeo, barkDarkMat);
    trunk.scale.set(canopyRadius * 0.22, trunkH, canopyRadius * 0.22);
    trunk.position.y = trunkH * 0.5;
    trunk.castShadow = true;
    g.add(trunk);

    const primaryMat =
      palette === 'autumn_gold'
        ? broadleafAutumnGoldMat
        : palette === 'autumn_red'
        ? broadleafAutumnRedMat
        : palette === 'sunlit'
        ? broadleafSunlitMat
        : broadleafTropicalMat;
    const accentMat =
      palette === 'autumn_gold'
        ? broadleafAutumnRedMat
        : palette === 'autumn_red'
        ? broadleafAutumnGoldMat
        : broadleafSunlitMat;

    // 3 diverging gnarled main branches crowned with layered organic leaf-cluster starbursts
    const limbs = 3;
    for (let l = 0; l < limbs; l++) {
      const la = (l / limbs) * Math.PI * 2 + seed * 1.1;
      const limbLen = height * 0.36;
      const limb = new THREE.Mesh(branchTrunkGeo, barkDarkMat);
      limb.scale.set(canopyRadius * 0.12, limbLen, canopyRadius * 0.12);
      limb.position.set(Math.cos(la) * canopyRadius * 0.28, trunkH + limbLen * 0.32, Math.sin(la) * canopyRadius * 0.28);
      limb.rotation.z = -Math.cos(la) * 0.48;
      limb.rotation.x = Math.sin(la) * 0.48;
      g.add(limb);
    }

    // 9 overlapping airy foliage clusters forming an organic billowing tree crown
    const clusterCount = 9;
    for (let c = 0; c < clusterCount; c++) {
      const isCrownTop = c < 3;
      const ca = (c / clusterCount) * Math.PI * 2 + hash2(c, seed) * 0.7;
      const cr = isCrownTop ? canopyRadius * (0.12 + hash2(c, seed + 2) * 0.28) : canopyRadius * (0.45 + hash2(c, seed + 4) * 0.42);
      const cy = height * (isCrownTop ? 0.84 + hash2(c, seed + 6) * 0.14 : 0.62 + hash2(c, seed + 8) * 0.22);

      const cluster = new THREE.Mesh(
        leafClusterStarGeo,
        isCrownTop || c % 3 === 0 ? accentMat : primaryMat
      );
      cluster.position.set(Math.cos(ca) * cr, cy, Math.sin(ca) * cr);
      const sc = canopyRadius * (isCrownTop ? 0.56 : 0.46) * (0.85 + hash2(c * 2, seed) * 0.3);
      cluster.scale.set(sc * 1.15, sc * 0.88, sc * 1.15);
      cluster.rotation.y = hash2(c, seed + 11) * Math.PI * 2;
      g.add(cluster);
    }

    return g;
  };

  const createOrganicCanopyCrown: FoliageLibrary['createOrganicCanopyCrown'] = (opts = {}) => {
    const radiusX = opts.radiusX ?? 4.5;
    const radiusZ = opts.radiusZ ?? 4.2;
    const height = opts.height ?? 3.2;
    const clusters = opts.clusters ?? 8;
    const seed = opts.seed ?? 1.0;

    const g = new THREE.Group();
    for (let i = 0; i < clusters; i++) {
      const a = (i / clusters) * Math.PI * 2 + hash2(i, seed) * 0.55;
      const radial = i === 0 ? 0.08 : 0.35 + hash2(i, seed + 3.1) * 0.55;
      const cx = Math.cos(a) * radiusX * radial;
      const cz = Math.sin(a) * radiusZ * radial;
      const cy = (1 - radial * 0.65) * height * 0.55 + (hash2(i, seed + 6.4) - 0.35) * 0.8;

      const mesh = new THREE.Mesh(
        leafClusterStarGeo,
        i % 3 === 0 ? broadleafSunlitMat : broadleafTropicalMat
      );
      mesh.position.set(cx, cy, cz);
      const sc = Math.max(radiusX, radiusZ) * (0.34 + hash2(i, seed + 9.2) * 0.22);
      mesh.scale.set(sc * 1.2, sc * 0.78, sc * 1.2);
      mesh.rotation.y = hash2(i, seed + 12.7) * Math.PI * 2;
      g.add(mesh);
    }
    return g;
  };

  return {
    pineBoughMat,
    pineBoughSnowMat,
    broadleafTropicalMat,
    broadleafSunlitMat,
    broadleafAutumnGoldMat,
    broadleafAutumnRedMat,
    palmFrondMat,
    barkDarkMat,
    barkPalmMat,
    coconutMat,
    frondGeo,
    boughFanGeo,
    leafClusterStarGeo,
    createPalmTree,
    createMontanePine,
    createBroadleafTree,
    createOrganicCanopyCrown,
  };
}
