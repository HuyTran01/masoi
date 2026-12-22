import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CAU_VANG_BRIDGE,
  getCauVangBridgePoint,
  sampleCauVangBaseTerrain,
} from './vietnamMapsMath';
import { createAnimatedWaterShaderMaterial } from './stylizedAssets';
import type { FoliageLibrary } from './buildRealisticFoliage';

export interface VietnamMapSharedResources {
  stoneTex: THREE.Texture;
  woodGrainTex: THREE.Texture;
  waterRippleTex: THREE.Texture;
  softSmokeTex: THREE.Texture;
  yinYangRoofTex: THREE.Texture;
  hoiAnPlasterTex: THREE.Texture;
  limestoneStrataTex: THREE.Texture;
  weatheredHandStoneTex: THREE.Texture;
  hopeaPlankTex: THREE.Texture;
  softSunbeamTex: THREE.Texture;
  foliage: FoliageLibrary;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture>(t: T) => T;
  isSoftwareGl: boolean;
  quality?: 'low' | 'normal' | 'high';
}

export interface VietnamMapHandle {
  group: THREE.Group;
  update: (params: { isDay: boolean; elapsed: number; simDt: number }) => void;
}

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Bakes every static mesh under `root` into one mesh per material + shadow flags (draw-call budget).
 * Subtrees listed in `skip` keep animating and are left alone.
 * ponytail: merged meshes lose per-prop frustum culling; split by map sector if triangles ever matter.
 */
export function mergeStatic(
  root: THREE.Object3D,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  skip: THREE.Object3D[] = []
): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, THREE.Mesh[]>();
  const visit = (o: THREE.Object3D) => {
    if (skip.includes(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(m.material)) {
      const key = `${m.material.uuid}:${m.castShadow}:${m.receiveShadow}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(m);
    }
    o.children.forEach(visit);
  };
  root.children.forEach(visit);

  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      for (const name of Object.keys(g.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      }
      return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld));
    });
    const merged = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(trackGeo(merged), meshes[0].material);
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = meshes[0].receiveShadow;
    meshes.forEach((m) => m.removeFromParent());
    root.add(mesh);
  }
}

/**
 * Builds a COLOSSAL, real-life-proportion weathered mossy stone hand emerging from the steep
 * Bà Nà forested mountainside to cradle Cầu Vàng:
 * - Real-world proportions: ~2m-diameter fingers rising 7.5-9.5m above the golden bridge deck,
 *   broad ~9.6m sculpted palm cradling the golden ribbon, and titanic 26m muscular stone forearm
 *   bursting diagonally out of the dense primeval jungle cliffside!
 */
function buildMonumentalStoneHand(
  side: -1 | 1,
  stoneMat: THREE.MeshStandardMaterial,
  darkStoneMat: THREE.MeshStandardMaterial,
  mossMat: THREE.MeshStandardMaterial,
  foliage: FoliageLibrary,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const hand = new THREE.Group();

  // 1. Titanic angled stone forearm bursting 26m diagonally out of the forested mountainside below!
  const forearmGeo = trackGeo(new THREE.CylinderGeometry(3.4, 5.4, 26.0, 12));
  const forearm = new THREE.Mesh(forearmGeo, stoneMat);
  forearm.position.set(side * 2.8, -12.4, -4.6);
  forearm.rotation.x = 0.34;
  forearm.rotation.z = side * 0.24;
  forearm.castShadow = true;
  forearm.receiveShadow = true;
  hand.add(forearm);

  // Carved muscular forearm ridge & wrist tendons for authentic monumental stonework
  const tendonGeo = trackGeo(new THREE.CylinderGeometry(1.55, 2.4, 18.0, 9));
  const tendon = new THREE.Mesh(tendonGeo, darkStoneMat);
  tendon.position.set(side * 1.4, -9.4, -1.9);
  tendon.rotation.x = 0.28;
  tendon.rotation.z = side * 0.16;
  hand.add(tendon);

  const wristBone = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(3.0, 1)), stoneMat);
  wristBone.scale.set(1.36, 0.72, 1.2);
  wristBone.position.set(side * 1.15, -4.2, -1.1);
  hand.add(wristBone);

  // 2. Massive cupped weathered stone palm (~9.4m wide!) cradling the golden girder STRICTLY from underneath (top <= -1.05m!)
  const palmGeo = trackGeo(new THREE.BoxGeometry(9.2, 2.6, 7.6));
  const palm = new THREE.Mesh(palmGeo, stoneMat);
  palm.position.set(0, -2.42, -0.1);
  palm.rotation.z = -side * 0.03;
  palm.castShadow = true;
  palm.receiveShadow = true;
  hand.add(palm);

  // Rounded sculptural palm heel & meaty base pads tucked strictly beneath y = -1.10m so ZERO stone ever pokes through the bridge deck!
  const heel = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(2.85, 1)), darkStoneMat);
  heel.scale.set(1.42, 0.68, 1.24);
  heel.position.set(side * 0.75, -3.75, -1.25);
  hand.add(heel);

  const innerPad = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(2.15, 1)), stoneMat);
  innerPad.scale.set(1.22, 0.56, 1.26);
  innerPad.position.set(-side * 2.55, -2.55, 1.85);
  hand.add(innerPad);

  const outerPad = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(2.15, 1)), stoneMat);
  outerPad.scale.set(1.18, 0.58, 1.22);
  outerPad.position.set(side * 2.75, -2.65, -1.45);
  hand.add(outerPad);

  // 3. Four COLOSSAL articulated 3-phalanx stone fingers (~1.9-2.15m diameter, rising 7.5-9.5m ABOVE the bridge!)
  // Positioned cleanly OUTSIDE the outer golden railing (z <= -3.95) so players walk freely with zero clipping!
  const fingerConfigs = [
    { xOff: -3.65 * side, len1: 4.1, len2: 2.95, len3: 2.0, r: 0.96, splayZ: 0.24 * side, tiltOut: -0.32 },
    { xOff: -1.22 * side, len1: 4.8, len2: 3.45, len3: 2.35, r: 1.06, splayZ: 0.09 * side, tiltOut: -0.24 },
    { xOff: 1.24 * side, len1: 4.55, len2: 3.25, len3: 2.2, r: 1.02, splayZ: -0.07 * side, tiltOut: -0.26 },
    { xOff: 3.55 * side, len1: 3.65, len2: 2.6, len3: 1.75, r: 0.88, splayZ: -0.22 * side, tiltOut: -0.34 },
  ];
  const phalanx1Geo = trackGeo(new THREE.CylinderGeometry(0.86, 1.08, 1.0, 12));
  const phalanx2Geo = trackGeo(new THREE.CylinderGeometry(0.74, 0.88, 1.0, 12));
  const phalanx3Geo = trackGeo(new THREE.CylinderGeometry(0.54, 0.75, 1.0, 12));
  const knuckleGeo = trackGeo(new THREE.SphereGeometry(0.95, 10, 8));
  const nailGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.72, 0.24));

  for (let fi = 0; fi < fingerConfigs.length; fi++) {
    const f = fingerConfigs[fi];
    const fingerGroup = new THREE.Group();
    fingerGroup.position.set(f.xOff, -1.78, -3.95);
    fingerGroup.rotation.z = f.splayZ;

    // Proximal phalanx sweeping upward & slightly outward around the golden girder
    const seg1 = new THREE.Mesh(phalanx1Geo, stoneMat);
    seg1.scale.set(f.r, f.len1, f.r * 0.94);
    seg1.position.set(0, f.len1 * 0.44, -0.58);
    seg1.rotation.x = f.tiltOut;
    seg1.castShadow = true;
    seg1.receiveShadow = true;
    fingerGroup.add(seg1);

    // Sculpted first knuckle joint
    const k1 = new THREE.Mesh(knuckleGeo, stoneMat);
    k1.scale.set(f.r * 0.98, f.r * 0.85, f.r * 0.98);
    const k1Y = f.len1 * 0.86;
    const k1Z = -1.16;
    k1.position.set(0, k1Y, k1Z);
    fingerGroup.add(k1);

    // Middle phalanx curving gracefully upward and inward over the bridge sky
    const seg2 = new THREE.Mesh(phalanx2Geo, stoneMat);
    seg2.scale.set(f.r * 0.92, f.len2, f.r * 0.9);
    const y2 = k1Y + f.len2 * 0.45;
    seg2.position.set(0, y2, k1Z + 0.34);
    seg2.rotation.x = 0.26;
    seg2.castShadow = true;
    seg2.receiveShadow = true;
    fingerGroup.add(seg2);

    // Second knuckle joint
    const k2 = new THREE.Mesh(knuckleGeo, darkStoneMat);
    k2.scale.set(f.r * 0.84, f.r * 0.74, f.r * 0.84);
    const y2Top = k1Y + f.len2 * 0.88;
    k2.position.set(0, y2Top, k1Z + 0.72);
    fingerGroup.add(k2);

    // Tapered sculpted fingertip curling gently inward toward the golden handrail
    const seg3 = new THREE.Mesh(phalanx3Geo, stoneMat);
    seg3.scale.set(f.r * 0.84, f.len3, f.r * 0.8);
    seg3.position.set(0, y2Top + f.len3 * 0.42, k1Z + 1.18);
    seg3.rotation.x = 0.48;
    seg3.castShadow = true;
    fingerGroup.add(seg3);

    const tip = new THREE.Mesh(knuckleGeo, stoneMat);
    tip.scale.set(f.r * 0.47, f.r * 0.45, f.r * 0.46);
    tip.position.set(0, y2Top + f.len3 * 0.84, k1Z + 1.56);
    fingerGroup.add(tip);

    // Carved stone fingernail detail on back of fingertip
    const nail = new THREE.Mesh(nailGeo, darkStoneMat);
    nail.scale.setScalar(f.r * 0.8);
    nail.position.set(0, y2Top + f.len3 * 0.68, k1Z + 1.08);
    nail.rotation.x = 0.48;
    fingerGroup.add(nail);

    hand.add(fingerGroup);
  }

  // 4. COLOSSAL opposable stone thumb rising gracefully OUTSIDE the INNER campfire-facing balustrade (z >= +4.18)!
  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-side * 3.25, -1.65, 4.18);

  const thumbBase = new THREE.Mesh(phalanx1Geo, stoneMat);
  thumbBase.scale.set(1.16, 4.5, 1.12);
  thumbBase.position.set(0, 1.9, 0.48);
  thumbBase.rotation.x = 0.24;
  thumbBase.rotation.z = side * 0.16;
  thumbBase.castShadow = true;
  thumbGroup.add(thumbBase);

  const thumbKnuckle = new THREE.Mesh(knuckleGeo, darkStoneMat);
  thumbKnuckle.scale.set(1.18, 1.0, 1.18);
  thumbKnuckle.position.set(-side * 0.38, 3.98, 0.96);
  thumbGroup.add(thumbKnuckle);

  const thumbTip = new THREE.Mesh(phalanx2Geo, stoneMat);
  thumbTip.scale.set(0.98, 3.15, 0.94);
  thumbTip.position.set(-side * 0.58, 5.25, 0.44);
  thumbTip.rotation.x = -0.34;
  thumbTip.castShadow = true;
  thumbGroup.add(thumbTip);

  const thumbCap = new THREE.Mesh(knuckleGeo, stoneMat);
  thumbCap.scale.set(0.74, 0.7, 0.72);
  thumbCap.position.set(-side * 0.64, 6.66, -0.08);
  thumbGroup.add(thumbCap);
  hand.add(thumbGroup);

  // 5. Lush realistic moss & mountain foliage tucked organically into the giant hand crevices beneath the deck!
  for (const [mx, my, mz, rx, rz, h, seed] of [
    [side * 2.1, -6.2, -2.5, 2.2, 1.8, 1.2, 1.2],
    [side * 3.1, -10.4, -4.2, 2.8, 2.4, 1.6, 2.7],
    [-side * 1.9, -2.8, -3.9, 1.5, 1.1, 0.9, 4.1],
    [side * 1.2, -3.8, -3.2, 1.8, 1.4, 1.0, 5.6],
  ] as const) {
    const mossCluster = foliage.createOrganicCanopyCrown({
      radiusX: rx,
      radiusZ: rz,
      height: h,
      clusters: 4,
      seed,
    });
    mossCluster.position.set(mx, my, mz);
    hand.add(mossCluster);
  }
  const lowMoss = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(1.15, 1)), mossMat);
  lowMoss.scale.set(1.6, 0.55, 1.2);
  lowMoss.position.set(side * 1.8, -4.8, -1.8);
  hand.add(lowMoss);

  return hand;
}

/**
 * Builds the authentic real-world Ga Marseille (Marseille Cable Car Station) French colonial
 * stone pavilion with terracotta hipped roof & arched porticoes sitting behind Cầu Vàng's plaza!
 */
function buildMarseilleStation(
  plasterMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  roofMat: THREE.MeshStandardMaterial,
  windowGlowMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const st = new THREE.Group();

  // Deep mountain retaining stone podium
  const podium = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20.5, 8.0, 11.5)), trimMat);
  podium.position.y = -3.8;
  st.add(podium);

  // Main warm ochre-cream Marseille Station hall
  const hall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18.6, 7.6, 9.6)), plasterMat);
  hall.position.y = 3.8;
  hall.castShadow = true;
  hall.receiveShadow = true;
  st.add(hall);

  // Authentic sloping terracotta-red French station hipped roof
  const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(13.8, 4.4, 4)), roofMat);
  roof.position.y = 9.8;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.12, 1.0, 0.68);
  st.add(roof);

  // Classical stone pilasters & glowing arched French portico windows along facade
  for (let i = -3; i <= 3; i++) {
    const col = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 7.6, 0.55)), trimMat);
    col.position.set(i * 2.55, 3.8, 4.9);
    st.add(col);
    if (i < 3) {
      const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.45, 3.2, 0.2)), windowGlowMat);
      win.position.set(i * 2.55 + 1.28, 3.6, 4.88);
      st.add(win);
    }
  }

  // Central Marseille clock pediment gable
  const gable = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 3.0, 1.4)), plasterMat);
  gable.position.set(0, 8.6, 4.4);
  const gableRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.2, 2.2, 4)), roofMat);
  gableRoof.position.set(0, 11.1, 4.4);
  gableRoof.rotation.y = Math.PI / 4;
  gableRoof.scale.set(1.05, 1.0, 0.45);
  st.add(gable, gableRoof);

  return st;
}

/**
 * Builds the complete walkable Cầu Vàng (Bà Nà Hills, Đà Nẵng) 3D level at monumental fidelity.
 */
export function buildCauVangMap(res: VietnamMapSharedResources): VietnamMapHandle {
  const {
    stoneTex,
    woodGrainTex,
    weatheredHandStoneTex,
    hopeaPlankTex,
    trackGeo,
    trackMat,
    isSoftwareGl,
  } = res;
  const group = new THREE.Group();

  // Calibrated PBR materials
  const brushedGoldMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9a13a,
      roughness: 0.32,
      metalness: 0.55,
      clearcoat: 0.5,
    })
  );
  const brightGoldRailMat = brushedGoldMat;
  const bridgePlankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc29258,
      map: hopeaPlankTex,
      roughness: 0.72,
      metalness: 0.04,
    })
  );
  const handStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e8c80,
      map: weatheredHandStoneTex,
      roughness: 0.92,
      metalness: 0.03,
    })
  );
  const handDarkStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x737166,
      map: weatheredHandStoneTex,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    })
  );
  const mossMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b6f34,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
    })
  );
  const terraceStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb9b0a1,
      map: stoneTex,
      roughness: 0.75,
      metalness: 0.04,
    })
  );
  const marbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe5dfd3,
      map: stoneTex,
      roughness: 0.58,
      metalness: 0.08,
    })
  );
  const lampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff5cc,
      emissive: 0xffc852,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    })
  );
  const lobeliaPurpleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c4dff,
      roughness: 0.78,
      flatShading: true,
    })
  );
  const lobeliaGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4b938,
      roughness: 0.76,
      flatShading: true,
    })
  );

  // =========================================================================
  // 1. ICONIC CURVED WALKABLE GOLDEN BRIDGE (CẦU VÀNG — radius 19.6, width 5.1m)
  // =========================================================================
  const BRIDGE_SEGS = 44;
  const hw = CAU_VANG_BRIDGE.halfWidth;
  const deckVerts: number[] = [];
  const deckUvs: number[] = [];
  const deckIndices: number[] = [];

  for (let i = 0; i <= BRIDGE_SEGS; i++) {
    const t = i / BRIDGE_SEGS;
    const pt = getCauVangBridgePoint(t);
    const inX = CAU_VANG_BRIDGE.centerX + pt.radialX * (CAU_VANG_BRIDGE.radius - hw);
    const inZ = CAU_VANG_BRIDGE.centerZ + pt.radialZ * (CAU_VANG_BRIDGE.radius - hw);
    const outX = CAU_VANG_BRIDGE.centerX + pt.radialX * (CAU_VANG_BRIDGE.radius + hw);
    const outZ = CAU_VANG_BRIDGE.centerZ + pt.radialZ * (CAU_VANG_BRIDGE.radius + hw);
    const dy = pt.y + 0.03;
    deckVerts.push(inX, dy, inZ, outX, dy, outZ);
    deckUvs.push(0, t * 18, 1, t * 18);
    if (i < BRIDGE_SEGS) {
      const a = i * 2;
      deckIndices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const deckGeo = trackGeo(new THREE.BufferGeometry());
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
  deckGeo.setIndex(deckIndices);
  deckGeo.computeVertexNormals();
  const deckMesh = new THREE.Mesh(deckGeo, bridgePlankMat);
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // Curved structural ribbons helper (golden titanium girders, flowerbed curbs & handrails)
  const buildCurvedRibbon = (
    rOffset: number,
    yTopOff: number,
    yBotOff: number,
    mat: THREE.Material
  ) => {
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= BRIDGE_SEGS; i++) {
      const t = i / BRIDGE_SEGS;
      const pt = getCauVangBridgePoint(t);
      const px = CAU_VANG_BRIDGE.centerX + pt.radialX * (CAU_VANG_BRIDGE.radius + rOffset);
      const pz = CAU_VANG_BRIDGE.centerZ + pt.radialZ * (CAU_VANG_BRIDGE.radius + rOffset);
      verts.push(px, pt.y + yTopOff, pz, px, pt.y + yBotOff, pz);
      if (i < BRIDGE_SEGS) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const g = trackGeo(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  };

  // Sculpted golden outer & inner girder fascia + decorative mid-flange
  buildCurvedRibbon(hw + 0.08, 0.24, -0.84, brushedGoldMat);
  buildCurvedRibbon(-(hw + 0.08), 0.24, -0.84, brushedGoldMat);
  buildCurvedRibbon(hw + 0.14, -0.18, -0.34, brightGoldRailMat);
  buildCurvedRibbon(-(hw + 0.14), -0.18, -0.34, brightGoldRailMat);

  // Sleek titanium-gold upper & lower handrails
  buildCurvedRibbon(hw + 0.06, 1.12, 0.99, brightGoldRailMat);
  buildCurvedRibbon(hw + 0.06, 0.64, 0.56, brushedGoldMat);
  buildCurvedRibbon(-(hw + 0.06), 1.12, 0.99, brightGoldRailMat);
  buildCurvedRibbon(-(hw + 0.06), 0.64, 0.56, brushedGoldMat);

  // Continuous built-in bridge-edge flower trough borders (authentic Cầu Vàng Lobelia Chrysanthemum beds!)
  buildCurvedRibbon(hw - 0.44, 0.26, 0.02, brushedGoldMat);
  buildCurvedRibbon(-(hw - 0.44), 0.26, 0.02, brushedGoldMat);

  // Underside golden soffit
  const underVerts: number[] = [];
  const underIdx: number[] = [];
  for (let i = 0; i <= BRIDGE_SEGS; i++) {
    const t = i / BRIDGE_SEGS;
    const pt = getCauVangBridgePoint(t);
    const inX = CAU_VANG_BRIDGE.centerX + pt.radialX * (CAU_VANG_BRIDGE.radius - hw);
    const inZ = CAU_VANG_BRIDGE.centerZ + pt.radialZ * (CAU_VANG_BRIDGE.radius - hw);
    const outX = CAU_VANG_BRIDGE.centerX + pt.radialX * (CAU_VANG_BRIDGE.radius + hw);
    const outZ = CAU_VANG_BRIDGE.centerZ + pt.radialZ * (CAU_VANG_BRIDGE.radius + hw);
    underVerts.push(inX, pt.y - 0.82, inZ, outX, pt.y - 0.82, outZ);
    if (i < BRIDGE_SEGS) {
      const a = i * 2;
      underIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const underGeo = trackGeo(new THREE.BufferGeometry());
  underGeo.setAttribute('position', new THREE.Float32BufferAttribute(underVerts, 3));
  underGeo.setIndex(underIdx);
  underGeo.computeVertexNormals();
  group.add(new THREE.Mesh(underGeo, brushedGoldMat));

  // Instanced golden balustrade posts, ornate curved lamp globes, AND continuous purple Lobelia flowers!
  const POST_COUNT = 37;
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.068, 1.12, 6));
  const postInst = new THREE.InstancedMesh(postGeo, brightGoldRailMat, POST_COUNT * 2);
  const lampGeo = trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
  const lampInst = new THREE.InstancedMesh(lampGeo, lampGlowMat, Math.ceil(POST_COUNT / 3) * 2);
  const flowerClumpGeo = trackGeo(new THREE.DodecahedronGeometry(0.24, 0));
  const purpleInst = new THREE.InstancedMesh(flowerClumpGeo, lobeliaPurpleMat, POST_COUNT * 2);
  const goldFlowerInst = new THREE.InstancedMesh(flowerClumpGeo, lobeliaGoldMat, POST_COUNT);

  const dummy = new THREE.Object3D();
  let pIdx = 0;
  let lIdx = 0;
  let fIdx = 0;
  let gIdx = 0;
  for (let i = 0; i < POST_COUNT; i++) {
    const t = i / (POST_COUNT - 1);
    const pt = getCauVangBridgePoint(t);
    for (const side of [-1, 1]) {
      const rPost = CAU_VANG_BRIDGE.radius + side * (hw + 0.06);
      const px = CAU_VANG_BRIDGE.centerX + pt.radialX * rPost;
      const pz = CAU_VANG_BRIDGE.centerZ + pt.radialZ * rPost;
      dummy.position.set(px, pt.y + 0.56, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      postInst.setMatrixAt(pIdx++, dummy.matrix);

      if (i % 3 === 0) {
        dummy.position.set(px, pt.y + 1.24, pz);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lampInst.setMatrixAt(lIdx++, dummy.matrix);
      }

      // Signature Cầu Vàng purple Lobelia flower beds lining BOTH inner and outer deck edges!
      const rFlower = CAU_VANG_BRIDGE.radius + side * (hw - 0.22);
      dummy.position.set(
        CAU_VANG_BRIDGE.centerX + pt.radialX * rFlower,
        pt.y + 0.24,
        CAU_VANG_BRIDGE.centerZ + pt.radialZ * rFlower
      );
      dummy.scale.set(1.15, 0.72, 1.35);
      dummy.rotation.set(0, i * 0.6, 0);
      dummy.updateMatrix();
      purpleInst.setMatrixAt(fIdx++, dummy.matrix);
    }

    // Accent golden chrysanthemum blooms alternating along outer edge
    const rGold = CAU_VANG_BRIDGE.radius + (i % 2 === 0 ? hw - 0.22 : -(hw - 0.22));
    dummy.position.set(
      CAU_VANG_BRIDGE.centerX + pt.radialX * rGold,
      pt.y + 0.34,
      CAU_VANG_BRIDGE.centerZ + pt.radialZ * rGold
    );
    dummy.scale.set(0.75, 0.6, 0.75);
    dummy.updateMatrix();
    goldFlowerInst.setMatrixAt(gIdx++, dummy.matrix);
  }
  for (const inst of [postInst, lampInst, purpleInst, goldFlowerInst]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }

  // Ornate stone-and-gold entrance gate pillars at (-17.2, -2.0) & (+17.2, -2.0) matching obstacles!
  for (const gx of [-17.2, 17.2]) {
    const pillar = new THREE.Group();
    pillar.position.set(gx, 0, -2.0);
    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.4, 1.15)), terraceStoneMat);
    plinth.position.y = 0.2;
    const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.86, 2.35, 0.86)), marbleMat);
    shaft.position.y = 1.55;
    shaft.castShadow = true;
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.08, 0.24, 1.08)), brushedGoldMat);
    cap.position.y = 2.84;
    const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 10, 8)), lampGlowMat);
    finial.position.y = 3.22;
    pillar.add(plinth, shaft, cap, finial);
    group.add(pillar);
  }

  // =========================================================================
  // 2. TWO COLOSSAL REAL-LIFE-SCALE WEATHERED STONE HANDS CRADLING THE BRIDGE
  // =========================================================================
  for (const { t, side } of [
    { t: 0.37, side: -1 as const },
    { t: 0.63, side: 1 as const },
  ]) {
    const pt = getCauVangBridgePoint(t);
    const hand = buildMonumentalStoneHand(
      side,
      handStoneMat,
      handDarkStoneMat,
      mossMat,
      res.foliage,
      trackGeo
    );
    hand.position.set(pt.x, pt.y - 0.14, pt.z);
    // Fingers wrap OUTER valley edge, thumb cradles INNER campfire-facing edge
    hand.rotation.y = Math.atan2(pt.radialX, pt.radialZ) + Math.PI;
    group.add(hand);
  }

  // =========================================================================
  // 3. THIÊN THAI SANDSTONE VIEWING TERRACE (r = 34.5m), FOUNTAIN & PLANTERS
  // =========================================================================
  // Warm pale Bà Nà dressed sandstone paving disc beneath the campfire terrace
  const plazaDiscGeo = trackGeo(new THREE.CircleGeometry(14.0, 48));
  plazaDiscGeo.rotateX(-Math.PI / 2);
  const plazaDiscMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9d2c4,
      map: stoneTex,
      roughness: 0.75,
      metalness: 0.02,
    })
  );
  const plazaDisc = new THREE.Mesh(plazaDiscGeo, plazaDiscMat);
  plazaDisc.position.y = 0.02;
  plazaDisc.receiveShadow = true;
  group.add(plazaDisc);

  // Classical circular stone plaza ring framing the campfire
  const curbGeo = trackGeo(new THREE.RingGeometry(10.8, 12.1, 48));
  curbGeo.rotateX(-Math.PI / 2);
  const curbMesh = new THREE.Mesh(curbGeo, terraceStoneMat);
  curbMesh.position.y = 0.032;
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // Expanded outer cliff-edge stone balustrade ring at r = 34.5m (matches obstacle ring 1:1!)
  const balPostGeo = trackGeo(new THREE.BoxGeometry(0.42, 1.18, 0.42));
  const balRailGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.2, 4.35));
  const CLIFF_POSTS = 26;
  for (let i = 0; i < CLIFF_POSTS; i++) {
    const ang = -0.1 + (i / (CLIFF_POSTS - 1)) * (Math.PI + 0.2);
    const bx = Math.cos(ang) * 34.5;
    const bz = Math.sin(ang) * 34.5;
    const by = sampleCauVangBaseTerrain(bx, bz);
    const post = new THREE.Mesh(balPostGeo, marbleMat);
    post.position.set(bx, by + 0.58, bz);
    post.rotation.y = -ang;
    group.add(post);

    const rail = new THREE.Mesh(balRailGeo, terraceStoneMat);
    rail.position.set(bx, by + 1.04, bz);
    rail.rotation.y = -ang;
    group.add(rail);
  }

  // North gorge safety parapet at z = -14.2 & angled wing parapets (matches buildCauVangObstacles!)
  const northParapet = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(21.2, 0.62, 0.48)),
    marbleMat
  );
  northParapet.position.set(0, 0.31, -14.2);
  northParapet.receiveShadow = true;
  group.add(northParapet);
  for (let x = -10.0; x <= 10.1; x += 4.0) {
    const fp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.84, 0.56)), terraceStoneMat);
    fp.position.set(x, 0.42, -14.2);
    group.add(fp);
  }
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 0.62, 0.46)), marbleMat);
    wing.position.set(side * 13.2, 0.31, -12.0);
    wing.rotation.y = -side * 0.52;
    group.add(wing);
  }

  // Central Le Jardin d'Amour Ornate Marble Fountain at (0, 23.5) — jumpable basin (r=1.9, topY=0.98)!
  const fountainY = sampleCauVangBaseTerrain(0, 23.5);
  const fountain = new THREE.Group();
  fountain.position.set(0, fountainY, 23.5);
  const basinOuter = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.92, 2.08, 0.85, 16)),
    marbleMat
  );
  basinOuter.position.y = 0.42;
  basinOuter.castShadow = true;
  basinOuter.receiveShadow = true;
  const basinRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.9, 0.16, 8, 20)),
    marbleMat
  );
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.y = 0.86;
  const fountainWaterMat = trackMat(
    createAnimatedWaterShaderMaterial({
      shallowColor: 0x3ecfc9,
      deepColor: 0x167880,
      skyReflectColor: 0xc2ecff,
      opacity: 0.92,
      waveScale: 1.4,
      waveSpeed: 1.8,
      waveHeight: 0.018,
    })
  );
  const fountainWater = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(1.78, 16)),
    fountainWaterMat
  );
  fountainWater.rotation.x = -Math.PI / 2;
  fountainWater.position.y = 0.78;
  const pedestal = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.52, 1.85, 10)),
    marbleMat
  );
  pedestal.position.y = 1.28;
  const upperBowl = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.82, 0.25, 0.36, 12)),
    brushedGoldMat
  );
  upperBowl.position.y = 2.15;
  fountain.add(basinOuter, basinRim, fountainWater, pedestal, upperBowl);
  group.add(fountain);

  // 8 Jumpable Landscaped Bà Nà Stone Planters (exact coordinates from buildCauVangObstacles!)
  const planterSpecs: Array<[number, number, number]> = [
    [-13.5, -2.6, 0.95],
    [13.5, -2.6, 0.95],
    [-15.5, 8.2, 1.3],
    [15.5, 8.2, 1.3],
    [-8.5, 16.5, 1.35],
    [8.5, 16.5, 1.35],
    [-22.0, 12.0, 1.25],
    [22.0, 12.0, 1.25],
  ];
  const hydrangeaPalette = [0x8b5cf6, 0x60a5fa, 0xf472b6, 0xfacc15, 0xa78bfa, 0x38bdf8];
  const bushGeo = trackGeo(new THREE.DodecahedronGeometry(0.55, 1));
  const bloomGeo = trackGeo(new THREE.IcosahedronGeometry(0.25, 0));
  for (let i = 0; i < planterSpecs.length; i++) {
    const [px, pz, pr] = planterSpecs[i];
    const py = sampleCauVangBaseTerrain(px, pz);
    const planter = new THREE.Group();
    planter.position.set(px, py, pz);
    const rim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(pr, pr * 1.08, 0.54, 10)),
      marbleMat
    );
    rim.position.y = 0.27;
    rim.castShadow = true;
    planter.add(rim);
    const foliage = new THREE.Mesh(bushGeo, mossMat);
    foliage.scale.set(pr * 1.35, 0.72, pr * 1.35);
    foliage.position.y = 0.62;
    planter.add(foliage);
    const bloomMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: hydrangeaPalette[i % hydrangeaPalette.length],
        roughness: 0.7,
        flatShading: true,
      })
    );
    for (let b = 0; b < 6; b++) {
      const ba = (b / 6) * Math.PI * 2;
      const bl = new THREE.Mesh(bloomGeo, bloomMat);
      bl.position.set(Math.cos(ba) * pr * 0.52, 0.88 + (b % 2) * 0.14, Math.sin(ba) * pr * 0.52);
      planter.add(bl);
    }
    group.add(planter);
  }

  // =========================================================================
  // 4. AUTHENTIC GA MARSEILLE CABLE CAR STATION (BEHIND SOUTH ARRIVAL PLAZA)
  //    (Zero fake medieval castles behind the Golden Hands — 100% pure lush Bà Nà mountainside!)
  // =========================================================================
  const marseillePlasterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6d3ae,
      map: res.hoiAnPlasterTex,
      roughness: 0.72,
    })
  );
  const marseilleRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9b3e26,
      map: res.yinYangRoofTex,
      roughness: 0.72,
    })
  );
  const marseilleStation = buildMarseilleStation(
    marseillePlasterMat,
    terraceStoneMat,
    marseilleRoofMat,
    lampGlowMat,
    trackGeo
  );
  marseilleStation.position.set(-15.5, 0.0, 36.5);
  marseilleStation.rotation.y = 0.22;
  const stationFoundation = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(19.2, 9.0, 12.6)),
    terraceStoneMat
  );
  stationFoundation.position.set(0, -4.5, 0);
  marseilleStation.add(stationFoundation);
  group.add(marseilleStation);

  // =========================================================================
  // 5. DENSE PRIMEVAL EMERALD BÀ NÀ RAINFOREST CASCADING DOWN THE GORGE CLIFFSIDE
  // =========================================================================
  // Lush green treetops cascading directly below the Golden Bridge shoulders & mountain flank!
  const cliffCanopySpots: Array<[number, number, number, number]> = [
    [-28, -22, -6.5, 1.35],
    [-34, -27, -9.5, 1.55],
    [-22, -31, -11.0, 1.45],
    [-10, -34, -12.5, 1.3],
    [10, -34, -16.0, 1.35], // sunk so the crown stays under the moon notch
    [22, -30, -10.5, 1.45],
    [32, -25, -8.5, 1.55],
    [38, -18, -7.2, 1.4],
    [-38, -14, -5.8, 1.4],
    [0, -38, -18.5, 1.6], // sunk so the crown stays under the moon notch
  ];
  for (let i = 0; i < cliffCanopySpots.length; i++) {
    const [cx, cz, cy, sc] = cliffCanopySpots[i];
    const jungleTree = res.foliage.createBroadleafTree({
      height: 11.5 * sc,
      canopyRadius: 4.8 * sc,
      palette: i % 2 === 0 ? 'tropical' : 'sunlit',
      seed: i + 73.1,
    });
    jungleTree.position.set(cx, cy, cz);
    group.add(jungleTree);
  }

  const REAL_TREE_COUNT = res.quality === 'low' ? 27 : 54;
  for (let i = 0; i < REAL_TREE_COUNT; i++) {
    const ang = (i / REAL_TREE_COUNT) * Math.PI * 2 + (hash2(i, 1.7) - 0.5) * 0.14;
    const band = i % 3;
    const dist =
      band === 0
        ? 36.5 + hash2(i, 4.1) * 9.0
        : band === 1
        ? 47.0 + hash2(i, 7.3) * 14.0
        : 62.0 + hash2(i, 9.2) * 16.0;
    const tx = Math.cos(ang) * dist;
    const tz = Math.sin(ang) * dist;
    // Keep northern Golden Bridge, Giant Hands & Trường Sơn cloud-sea vista dramatically clear!
    if (tz < -14.0 && Math.abs(tx) < 35 && dist < 58) continue;
    // Keep Marseille Station arrival footprint clear
    if (Math.hypot(tx + 16, tz - 40) < 14.5) continue;
    // Moon notch: no trees (crown ~5 m wide) reaching azimuth 4..16 deg north of the bridge
    const az = THREE.MathUtils.radToDeg(Math.atan2(tx, -tz));
    const spread = THREE.MathUtils.radToDeg(Math.atan(7 / dist));
    if (tz < -14.0 && az > 4 - spread && az < 16 + spread) continue;
    const ty = sampleCauVangBaseTerrain(tx, tz);
    const sc = 0.88 + hash2(i, 3.3) * 0.62;
    const tree =
      i % 2 === 0
        ? res.foliage.createBroadleafTree({
            height: 10.5 * sc,
            canopyRadius: 3.9 * sc,
            palette: i % 4 === 0 ? 'sunlit' : 'tropical',
            seed: i + 11.4,
          })
        : res.foliage.createMontanePine({
            height: 12.6 * sc,
            radius: 3.3 * sc,
            snowy: false,
            seed: i + 5.7,
          });
    tree.position.set(tx, ty - 0.35, tz);
    tree.rotation.y = hash2(i, 2.5) * Math.PI * 2;
    group.add(tree);
  }

  // =========================================================================
  // 6. BÀ NÀ CABLE CAR LINE & ANIMATED GONDOLAS CROSSING THE CLOUD GORGE
  // =========================================================================
  const cableTowerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6670, roughness: 0.52, metalness: 0.65 })
  );
  const gondolaRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd94826, roughness: 0.36, metalness: 0.35 })
  );
  const gondolaGoldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6aa2e, roughness: 0.32, metalness: 0.48 })
  );
  // East of the moon notch (azimuth > 16 deg wherever z < -14)
  const pA = new THREE.Vector3(24, 12.5, -52); // low enough that the cabins are not cut by the top edge
  const pB = new THREE.Vector3(62, 22.0, 4);

  for (const tp of [pA, pB]) {
    const tower = new THREE.Group();
    tower.position.set(tp.x, sampleCauVangBaseTerrain(tp.x, tp.z), tp.z);
    const h = Math.max(12, tp.y - tower.position.y);
    const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.38, 0.88, h, 6)), cableTowerMat);
    mast.position.y = h / 2;
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 0.44, 0.52)), cableTowerMat);
    arm.position.y = h;
    tower.add(mast, arm);
    group.add(tower);
  }
  const cableGeo = trackGeo(new THREE.BufferGeometry().setFromPoints([pA, pB]));
  group.add(
    new THREE.Line(cableGeo, trackMat(new THREE.LineBasicMaterial({ color: 0x2c333a })))
  );

  const gondolas: THREE.Group[] = [];
  for (let g = 0; g < 4; g++) {
    const cabin = new THREE.Group();
    const hanger = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 5)), cableTowerMat);
    hanger.position.y = -0.75;
    const box = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.75, 1.3, 1.25)),
      g % 2 === 0 ? gondolaRedMat : gondolaGoldMat
    );
    box.position.y = -1.85;
    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.18, 1.38)), brightGoldRailMat);
    roof.position.y = -1.14;
    cabin.add(hanger, box, roof);
    group.add(cabin);
    gondolas.push(cabin);
  }

  mergeStatic(group, trackGeo, gondolas);
  for (const cabin of gondolas) mergeStatic(cabin, trackGeo);

  const update = ({ isDay, elapsed }: { isDay: boolean; elapsed: number; simDt: number }) => {
    lampGlowMat.emissiveIntensity = isDay ? 0.1 : 2.55;
    fountainWaterMat.uniforms.uTime.value = elapsed;
    fountainWaterMat.uniforms.uSkyColor.value.setHex(isDay ? 0xc2ecff : 0x263f62);
    fountainWaterMat.uniforms.uFogColor.value.setHex(isDay ? 0xdcebf4 : 0x16243a);

    for (let i = 0; i < gondolas.length; i++) {
      const u = ((elapsed * 0.028 + i / gondolas.length) % 1 + 1) % 1;
      gondolas[i].position.lerpVectors(pA, pB, u);
      gondolas[i].position.y -= Math.sin(u * Math.PI) * 1.65;
    }
  };

  return { group, update };
}
