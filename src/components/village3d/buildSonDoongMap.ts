import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  SON_DOONG_STEPPING_STONES,
  SON_DOONG_WATER_Y,
  getSonDoongStreamZ,
  sampleSonDoongTerrain,
} from './vietnamMapsMath';
import { createAnimatedWaterShaderMaterial } from './stylizedAssets';
import type { VietnamMapHandle, VietnamMapSharedResources } from './buildCauVangMap';

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Collapses the static meshes under `root` into one draw call per (material, shadow flags):
 * geometry repeated >= 6 times becomes an InstancedMesh, the rest is merged. Add animated objects AFTER calling.
 * ponytail: one batch spans the whole map (no frustum culling per part); split by zone if vertex cost shows up.
 */
export function mergeStatic(root: THREE.Object3D, trackGeo: <T extends THREE.BufferGeometry>(g: T) => T): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) meshes.push(o);
  });
  const bucket = <K>(map: Map<K, THREE.Mesh[]>, key: K, m: THREE.Mesh) => map.set(key, [...(map.get(key) ?? []), m]);
  const flags = (m: THREE.Mesh) => `${(m.material as THREE.Material).uuid}|${m.castShadow}|${m.receiveShadow}`;
  const local = (m: THREE.Mesh) => new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld);
  const add = (out: THREE.Mesh, from: THREE.Mesh) => {
    out.castShadow = from.castShadow;
    out.receiveShadow = from.receiveShadow;
    root.add(out);
  };

  const repeats = new Map<string, THREE.Mesh[]>();
  for (const m of meshes) bucket(repeats, `${m.geometry.uuid}|${flags(m)}`, m);
  const rest = new Map<string, THREE.Mesh[]>();
  for (const list of repeats.values()) {
    if (list.length < 6) {
      for (const m of list) bucket(rest, flags(m), m);
      continue;
    }
    const inst = new THREE.InstancedMesh(list[0].geometry, list[0].material, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, local(m)));
    add(inst, list[0]);
  }
  for (const list of rest.values()) {
    const parts = list.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(g.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      return g.applyMatrix4(local(m));
    });
    add(new THREE.Mesh(trackGeo(mergeGeometries(parts)), list[0].material), list[0]);
    for (const p of parts) p.dispose();
  }
  for (const m of meshes) m.removeFromParent();
}

/** True if a sphere would cover the moon (34deg up toward -Z, 7deg radius) seen from the south seats/ring camera. */
function blocksMoon(x: number, y: number, z: number, radius: number): boolean {
  const el = THREE.MathUtils.degToRad(34);
  const dir = new THREE.Vector3(0, Math.sin(el), -Math.cos(el));
  return [[-4, 1.6, 0], [0, 1.6, 4], [4, 1.6, 0], [0, 4, 9], [0, 7, 12]].some(([ex, ey, ez]) => {
    const p = new THREE.Vector3(x - ex, y - ey, z - ez);
    const t = p.dot(dir);
    return t > 0 && p.addScaledVector(dir, -t).length() < radius + t * Math.tan(THREE.MathUtils.degToRad(7));
  });
}

/** Vertical damp streaks: the roughness map's green channel scales 0.7 down to 0.35. */
function createWetStreakMap(): THREE.DataTexture {
  const W = 64;
  const data = new Uint8Array(W * 4).fill(255);
  for (let x = 0; x < W; x++) if (hash2(x, 3.3) < 0.22) data[x * 4 + 1] = 128;
  const tex = new THREE.DataTexture(data, W, 1);
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the world-famous "Wedding Cake" giant stalagmite of Hang Sơn Đoòng Doline 1
 * ("Watch Out for Dinosaurs"): 12 stacked scalloped travertine rimstone tiers coated in
 * sunlit lime-emerald moss & wet calcite sheen!
 */
function buildWeddingCakeStalagmite(
  calciteMat: THREE.MeshStandardMaterial,
  mossMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const cake = new THREE.Group();
  const TIERS = 11;
  let y = 0;
  for (let t = 0; t < TIERS; t++) {
    const frac = t / (TIERS - 1);
    const rBot = (3.4 - frac * 2.45) * (0.94 + Math.sin(t * 2.3) * 0.08);
    const rTop = rBot * 0.88;
    const h = 1.25 - frac * 0.25;
    const tierGeo = trackGeo(new THREE.CylinderGeometry(rTop, rBot, h, 11));
    const pos = tierGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const a = Math.atan2(vz, vx);
      const scallop = 1.0 + 0.14 * Math.sin(a * 5 + t * 1.1) + 0.07 * Math.cos(a * 7 - t);
      pos.setXYZ(i, vx * scallop, vy, vz * scallop);
    }
    tierGeo.computeVertexNormals();
    const tier = new THREE.Mesh(tierGeo, calciteMat);
    tier.position.y = y + h * 0.5;
    tier.castShadow = true;
    tier.receiveShadow = true;
    cake.add(tier);

    // Sunlit moss & emerald algae lip hugging the sunlit upper rim of each travertine tier!
    if (t < TIERS - 1) {
      const lip = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(rTop * 0.96, 0.18 * (1.1 - frac * 0.5), 6, 12)),
        mossMat
      );
      lip.rotation.x = Math.PI / 2;
      lip.position.y = y + h * 0.92;
      cake.add(lip);
    }
    y += h * 0.86;
  }
  const crownSpire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.75, 2.4, 8)), calciteMat);
  crownSpire.position.y = y + 1.0;
  cake.add(crownSpire);
  return cake;
}

/**
 * Builds a naturally ribbed, fluted calcite cave stalagmite (never a plain smooth cylinder!).
 */
function buildSculptedStalagmite(
  radius: number,
  height: number,
  seed: number,
  calciteMat: THREE.MeshStandardMaterial,
  mossMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const g = new THREE.Group();
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius * 1.12, 0),
    new THREE.Vector2(radius * 0.92, height * 0.16),
    new THREE.Vector2(radius * 0.78, height * 0.36),
    new THREE.Vector2(radius * 0.62, height * 0.58),
    new THREE.Vector2(radius * 0.44, height * 0.78),
    new THREE.Vector2(radius * 0.22, height * 0.93),
    new THREE.Vector2(0.05, height),
  ];
  const geo = trackGeo(new THREE.LatheGeometry(pts, 9));
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const a = Math.atan2(vz, vx);
    const flute = 1.0 + 0.16 * Math.sin(a * 4 + seed * 3.1) + 0.1 * Math.cos(vy * 0.9 + a * 2);
    pos.setXYZ(i, vx * flute, vy, vz * flute);
  }
  geo.computeVertexNormals();
  const spire = new THREE.Mesh(geo, calciteMat);
  spire.castShadow = true;
  spire.receiveShadow = true;
  g.add(spire);

  // Secondary dripstone buttress & moss patch at base
  const buttress = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(radius * 0.56, height * 0.45, 7)), calciteMat);
  buttress.position.set(Math.cos(seed) * radius * 0.55, height * 0.21, Math.sin(seed) * radius * 0.55);
  g.add(buttress);

  const mossPatch = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(radius * 0.46, 1)), mossMat);
  mossPatch.scale.set(1.15, 0.42, 0.95);
  mossPatch.position.set(Math.cos(seed + 1.5) * radius * 0.38, Math.min(1.4, height * 0.09), Math.sin(seed + 1.5) * radius * 0.38);
  g.add(mossPatch);
  return g;
}

/**
 * Builds the iconic monumental "Hand of Dog" stalagmite formation of Hang Sơn Đoòng:
 * terraced calcite travertine base, towering fluted spire (~16.5m tall), and paw-like side fingers!
 */
function buildHandOfDogStalagmite(
  calciteMat: THREE.MeshStandardMaterial,
  mossMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const g = new THREE.Group();

  // Wide terraced calcite base
  const base1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 3.4, 2.2, 10)), calciteMat);
  base1.position.y = 1.1;
  base1.castShadow = true;
  base1.receiveShadow = true;
  g.add(base1);

  const base2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.0, 2.7, 3.0, 9)), calciteMat);
  base2.position.y = 3.5;
  g.add(base2);

  // Towering iconic central "wrist & raised paw" spire
  const mainSpire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 2.05, 11.2, 9)), calciteMat);
  mainSpire.position.set(0, 9.8, 0);
  mainSpire.rotation.z = 0.06;
  mainSpire.castShadow = true;
  g.add(mainSpire);

  // Four sculpted calcite paw-digit tips jutting upward at the summit (distinctive Hand of Dog silhouette!)
  const pawTips: Array<[number, number, number, number, number]> = [
    [-0.7, 15.6, 0.3, 0.45, 2.8],
    [0.15, 16.5, -0.2, 0.52, 3.6],
    [0.9, 15.2, 0.25, 0.42, 2.5],
    [1.65, 11.4, 0.65, 0.58, 4.2], // Sculpted thumb-like side spur!
  ];
  for (const [px, py, pz, pr, ph] of pawTips) {
    const tip = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(pr, ph, 7)), calciteMat);
    tip.position.set(px, py, pz);
    tip.rotation.z = px > 1.2 ? -0.32 : 0.05;
    g.add(tip);
  }

  // Clinging emerald cave moss catching the doline sunlight on the north-east face
  const mossGeo = trackGeo(new THREE.DodecahedronGeometry(0.88, 1));
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(mossGeo, mossMat);
    m.scale.set(1.1, 0.5, 0.85);
    m.position.set(0.82 - i * 0.14, 1.8 + i * 2.1, 0.55 - i * 0.18);
    g.add(m);
  }

  return g;
}

/**
 * Builds a glowing expedition dome tent (authentic Hang Sơn Đoòng campsite giving monumental human scale!).
 */
function buildExpeditionTent(
  fabricColor: number,
  glowMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const tent = new THREE.Group();
  const fabricMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: fabricColor,
      emissive: fabricColor,
      emissiveIntensity: 0.1,
      roughness: 0.72,
    })
  );
  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2b3137, roughness: 0.5, metalness: 0.5 })
  );

  // Sculpted dome shell
  const domeGeo = trackGeo(new THREE.SphereGeometry(1.58, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52));
  const dome = new THREE.Mesh(domeGeo, fabricMat);
  dome.scale.set(1.0, 0.92, 1.22);
  dome.castShadow = true;
  tent.add(dome);
  tent.userData.fabricMat = fabricMat;

  // Warm glowing unzipped vestibule door
  const door = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.68, 10, 0, Math.PI)), glowMat);
  door.position.set(0, 0.08, 1.88);
  tent.add(door);

  // Crossed fiberglass tent ribs
  const archGeo = trackGeo(new THREE.TorusGeometry(1.62, 0.04, 6, 18, Math.PI));
  const arch1 = new THREE.Mesh(archGeo, poleMat);
  arch1.rotation.y = 0.45;
  const arch2 = new THREE.Mesh(archGeo, poleMat);
  arch2.rotation.y = -0.45;
  tent.add(arch1, arch2);

  // Small camp lantern sitting outside the tent
  const lamp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 6)), glowMat);
  lamp.position.set(1.15, 0.14, 1.65);
  tent.add(lamp);

  return tent;
}

/**
 * Builds the complete Hang Sơn Đoòng (Phong Nha — Quảng Bình) subterranean cathedral 3D world.
 */
export function buildSonDoongMap(res: VietnamMapSharedResources): VietnamMapHandle {
  const {
    stoneTex,
    woodGrainTex,
    limestoneStrataTex,
    softSunbeamTex,
    trackGeo,
    trackMat,
    trackTex,
    isSoftwareGl,
  } = res;
  const group = new THREE.Group();

  const caveWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xaab4b0,
      map: limestoneStrataTex,
      roughness: 0.92,
      metalness: 0.03,
      flatShading: true,
    })
  );
  const darkVaultMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a8589,
      map: limestoneStrataTex,
      roughness: 0.95,
      flatShading: true,
      side: THREE.DoubleSide,
    })
  );
  const calciteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8d0be,
      map: stoneTex,
      roughness: 0.7,
      roughnessMap: trackTex(createWetStreakMap()),
      metalness: 0.06,
      flatShading: true,
    })
  );
  const pearlMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xede8dc,
      roughness: 0.28,
      metalness: 0.12,
    })
  );
  const jungleCanopyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f8a3e,
      roughness: 0.8,
      flatShading: true,
    })
  );
  const mossMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3f7d3a,
      roughness: 0.88,
      flatShading: true,
    })
  );
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3e26,
      map: woodGrainTex,
      roughness: 0.75,
    })
  );
  const vineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c6830,
      roughness: 0.86,
    })
  );
  const campGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3c8,
      emissive: 0xffae34,
      emissiveIntensity: 1.85,
      roughness: 0.3,
    })
  );

  // =========================================================================
  // 1. COLOSSAL VAULTED LIMESTONE CATHEDRAL DOME + JAGGED DOLINE SKYLIGHT!
  // =========================================================================
  // Monumental enclosing sculpted jagged cavern rock buttresses at r = 36m..42m rising 36m high!
  const WALL_SEGS = 28;
  const wallButtressGeo = trackGeo(new THREE.DodecahedronGeometry(8.5, 1));
  for (let i = 0; i < WALL_SEGS; i++) {
    const ang = (i / WALL_SEGS) * Math.PI * 2;
    // Keep inner face of slanted cavern rock buttresses aligned outside the r=34.4m wall collider
    const dist = 42.6 + (hash2(i, 1.3) - 0.5) * 2.4;
    const wx = Math.cos(ang) * dist;
    const wz = Math.sin(ang) * dist;
    // Lower jagged cavern rock flank + upper inward-curving cathedral vault ribs!
    const lowerWall = new THREE.Mesh(wallButtressGeo, caveWallMat);
    lowerWall.position.set(wx, 7.5 + (i % 3) * 1.4, wz);
    lowerWall.rotation.set(0.12, ang + hash2(i, 2.7) * 0.8, 0.08);
    lowerWall.scale.set(1.12 + hash2(i, 3.1) * 0.24, 1.65, 0.9 + hash2(i, 4.2) * 0.24);
    lowerWall.receiveShadow = true;
    group.add(lowerWall);

    const upperWall = new THREE.Mesh(wallButtressGeo, darkVaultMat);
    upperWall.position.set(wx * 0.93, 21.5 + (i % 2) * 2.0, wz * 0.93);
    upperWall.rotation.set(-0.22, ang + 0.4, 0.14);
    upperWall.scale.set(1.35, 1.42, 1.05);
    if (!blocksMoon(upperWall.position.x, upperWall.position.y, upperWall.position.z, 10)) group.add(upperWall);

    // Overhanging vaulted limestone ceiling arches curving inward around the doline skylight!
    const archBlock = new THREE.Mesh(
      trackGeo(new THREE.DodecahedronGeometry(9.8, 1)),
      darkVaultMat
    );
    const archDist = 28.5 + (hash2(i, 5.5) - 0.5) * 4.0;
    const ax = Math.cos(ang) * archDist;
    const az = Math.sin(ang) * archDist;
    // Leave dramatic jagged doline skylight hole directly above Doline 1 / Garden of Edam!
    const distDoline = Math.hypot(ax - 2.0, az + 22.5);
    if (distDoline > 15.0 && !blocksMoon(ax, 27.5 + (i % 3) * 1.4, az, 10)) {
      archBlock.scale.set(1.45, 0.72, 1.25);
      archBlock.position.set(ax, 27.5 + (i % 3) * 1.4, az);
      group.add(archBlock);
    }
  }

  // High central cave roof vault covering south & center while leaving North doline skylight wide open!
  const roofDomeGeo = trackGeo(
    new THREE.SphereGeometry(41.5, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.34)
  );
  const roofDome = new THREE.Mesh(roofDomeGeo, darkVaultMat);
  roofDome.position.set(-2.5, 8.5, 13.5);
  roofDome.rotation.x = 0.28;
  group.add(roofDome);

  // Keep the collapsed Doline skylight WIDE OPEN to the real Photoreal Sky Dome, drifting clouds & sunlit jungle rim!
  const dolineCenterX = 2.0;
  const dolineCenterZ = -22.5;

  const dolineSunLight = new THREE.PointLight(0xfff4d2, 30, 78, 1.0);
  dolineSunLight.position.set(dolineCenterX, 20.5, dolineCenterZ + 1.5);
  group.add(dolineSunLight);

  const riverGlowLight = new THREE.PointLight(0x3ce6d4, 8, 48, 1.2);
  riverGlowLight.position.set(0.0, 4.2, -13.5);
  if (res.quality !== 'low') group.add(riverGlowLight);

  // Overhanging rim jungle & cascading liana vines ringing the jagged doline skylight edge!
  const vineGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.035, 16.0, 5));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const rx = dolineCenterX + Math.cos(a) * (12.0 + hash2(i, 7.1) * 2.2);
    const rz = dolineCenterZ + Math.sin(a) * (10.0 + hash2(i, 8.2) * 2.0);
    const ry = 25.2 + hash2(i, 9.3) * 2.0;
    const rimCrown = res.foliage.createOrganicCanopyCrown({
      radiusX: 3.4,
      radiusZ: 3.0,
      height: 2.2,
      clusters: 5,
      seed: i + 88.2,
    });
    rimCrown.position.set(rx, ry, rz);
    if (!blocksMoon(rx, ry, rz, 3.4)) group.add(rimCrown);

    if (i % 2 === 0 && !blocksMoon(rx * 0.94, ry - 7.8, rz * 0.94, 2)) {
      const vine = new THREE.Mesh(vineGeo, vineMat);
      vine.position.set(rx * 0.94, ry - 7.8, rz * 0.94);
      vine.rotation.z = (hash2(i, 4.8) - 0.5) * 0.14;
      group.add(vine);
    }
  }

  // Instanced hanging ceiling stalactites ringing the cavern vault!
  const STALACTITE_COUNT = res.quality === 'low' ? 54 : isSoftwareGl ? 72 : 108;
  const stalactiteGeo = trackGeo(new THREE.ConeGeometry(0.85, 5.8, 6));
  stalactiteGeo.rotateX(Math.PI);
  const stalactiteInst = new THREE.InstancedMesh(stalactiteGeo, calciteMat, STALACTITE_COUNT);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < STALACTITE_COUNT; i++) {
    const ang = hash2(i, 1.2) * Math.PI * 2;
    const rad = 8.0 + hash2(i, 2.3) * 26.5;
    const sx = Math.cos(ang) * rad;
    const sz = Math.sin(ang) * rad;
    const inHole =
      Math.hypot(sx - dolineCenterX, sz - dolineCenterZ) < 12.6 || blocksMoon(sx, 28, sz, 4);
    const sc = inHole ? 0.001 : 0.65 + hash2(i, 3.9) * 1.75;
    dummy.position.set(sx, inHole ? -50 : 26.2 + hash2(i, 5.1) * 4.5, sz);
    dummy.rotation.set(0, hash2(i, 6.2) * Math.PI * 2, 0);
    dummy.scale.set(sc * 0.85, sc * 1.32, sc * 0.85);
    dummy.updateMatrix();
    stalactiteInst.setMatrixAt(i, dummy.matrix);
  }
  stalactiteInst.instanceMatrix.needsUpdate = true;
  stalactiteInst.computeBoundingSphere();
  group.add(stalactiteInst);

  // =========================================================================
  // 2. ICONIC "HAND OF DOG" + "WEDDING CAKE" GIANT STALAGMITES & FLUTED SPIRES
  // =========================================================================
  const handOfDog = buildHandOfDogStalagmite(calciteMat, mossMat, trackGeo);
  handOfDog.position.set(-16.5, sampleSonDoongTerrain(-16.5, -18.2) - 0.3, -18.2);
  handOfDog.rotation.y = 0.55;
  group.add(handOfDog);

  // Iconic tiered "Wedding Cake" giant stalagmite standing heroically in the Doline 1 sunbeam!
  const weddingCake = buildWeddingCakeStalagmite(calciteMat, mossMat, trackGeo);
  weddingCake.position.set(8.8, sampleSonDoongTerrain(8.8, -26.5) - 0.35, -26.5);
  group.add(weddingCake);

  // Tall sculpted fluted stalagmites matching buildSonDoongObstacles() exact coordinates!
  const tallFormations: Array<[number, number, number, number]> = [
    [-20.5, -5.5, 2.2, 13.5],
    [-22.0, 4.2, 2.3, 15.0],
    [-16.8, 16.5, 2.0, 12.2],
    [-7.0, 22.5, 2.2, 14.5],
    [6.5, 23.0, 2.2, 14.0],
    [18.8, 16.2, 2.2, 13.8],
    [22.5, 5.2, 2.3, 15.2],
    [22.0, -5.2, 2.2, 14.6],
    [18.5, -19.5, 2.4, 16.0],
    [-3.6, -26.8, 1.85, 11.2],
  ];
  for (let i = 0; i < tallFormations.length; i++) {
    const [rx, rz, rr, rh] = tallFormations[i];
    const gy = sampleSonDoongTerrain(rx, rz);
    const stalagmite = buildSculptedStalagmite(rr, rh, i + 2.3, calciteMat, mossMat, trackGeo);
    stalagmite.position.set(rx, gy - 0.25, rz);
    group.add(stalagmite);
  }

  // Jumpable / Climbable craggy mossy limestone collapse boulders (exact match to buildSonDoongObstacles!)
  const lowBoulders: Array<[number, number, number, number]> = [
    [-12.8, 11.4, 1.25, 0.88],
    [13.4, 10.8, 1.3, 0.92],
    [-11.8, -8.5, 1.15, 0.82],
    [12.5, -8.2, 1.2, 0.85],
    [-1.2, -20.5, 1.3, 0.95],
    [5.8, -20.8, 1.2, 0.88],
  ];
  for (let i = 0; i < lowBoulders.length; i++) {
    const [bx, bz, br, bh] = lowBoulders[i];
    const gy = sampleSonDoongTerrain(bx, bz);
    const boulder = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(br * 1.02, 1)), calciteMat);
    boulder.scale.set(1.06, (bh / br) * 0.78, 0.96);
    boulder.position.set(bx, gy + bh * 0.42, bz);
    boulder.rotation.y = i * 1.3;
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    group.add(boulder);

    // Organic mossy top cushion on jumpable cave boulder
    const mCap = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(br * 0.72, 1)), mossMat);
    mCap.scale.set(1.15, 0.24, 1.05);
    mCap.position.set(bx, gy + bh * 0.86, bz);
    group.add(mCap);
  }

  // =========================================================================
  // 3. ANIMATED SWIMMABLE TURQUOISE UNDERGROUND RIVER + STEPPING STONES
  // =========================================================================
  const caveWaterMat = trackMat(
    createAnimatedWaterShaderMaterial({
      shallowColor: 0x22d6c4,
      deepColor: 0x074f5c,
      skyReflectColor: 0x76d6cc,
      sunColor: 0xd8fff2,
      opacity: 0.88,
      waveScale: 0.42,
      waveSpeed: 1.25,
      waveHeight: 0.042,
    })
  );
  // Build custom curving ribbon mesh strictly following getSonDoongStreamZ(x)!
  const RIVER_SEGS = 44;
  const rVerts: number[] = [];
  const rIdx: number[] = [];
  for (let i = 0; i <= RIVER_SEGS; i++) {
    const x = -35.5 + (i / RIVER_SEGS) * 71.0;
    const cz = getSonDoongStreamZ(x);
    rVerts.push(x, SON_DOONG_WATER_Y, cz - 4.1, x, SON_DOONG_WATER_Y, cz + 4.1);
    if (i < RIVER_SEGS) {
      const a = i * 2;
      rIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const riverGeo = trackGeo(new THREE.BufferGeometry());
  riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();
  group.add(new THREE.Mesh(riverGeo, caveWaterMat));

  // Flat sculpted limestone stepping stones across the river (distinct wet stones matching SON_DOONG_STEPPING_STONES!)
  const stoneStepGeo = trackGeo(new THREE.CylinderGeometry(0.84, 1.02, 0.72, 9));
  for (let idx = 0; idx < SON_DOONG_STEPPING_STONES.length; idx++) {
    const st = SON_DOONG_STEPPING_STONES[idx];
    const slab = new THREE.Mesh(stoneStepGeo, calciteMat);
    slab.scale.set(st.r, 1.0, st.r * 0.9);
    slab.position.set(st.x, -0.24, st.z);
    slab.rotation.y = idx * 0.85;
    slab.receiveShadow = true;
    slab.castShadow = true;
    group.add(slab);
  }

  // =========================================================================
  // 4. TERRACED "GREEN GOUR" RIMSTONE POOLS & WHITE CALCITE CAVE PEARLS (EAST SHELF)
  // =========================================================================
  const gourSpecs: Array<[number, number, number, number]> = [
    [16.8, -1.5, 3.2, 0.52],
    [19.4, 2.2, 3.6, 0.85],
    [17.2, 6.4, 2.9, 0.65],
  ];
  for (const [gx, gz, gr, gh] of gourSpecs) {
    const gy = sampleSonDoongTerrain(gx, gz);
    // Solid terraced travertine pedestal skirt anchoring the rimstone pool seamlessly into sloped cave floor!
    const terracePedestal = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(gr + 0.12, gr + 0.52, 1.85, 16)),
      calciteMat
    );
    terracePedestal.position.set(gx, gy + gh * 0.5 - 0.92, gz);
    terracePedestal.receiveShadow = true;
    group.add(terracePedestal);

    // Crescent travertine dam lip
    const rim = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(gr, 0.26, 7, 16)),
      calciteMat
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(gx, gy + gh * 0.55, gz);
    group.add(rim);

    // Shimmering turquoise pool inside the rimstone dam
    const pool = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(gr - 0.14, 16)), caveWaterMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(gx, gy + gh * 0.54, gz);
    group.add(pool);

    // Clusters of smooth ivory calcite Cave Pearls resting inside the shallow pool!
    const pearlGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * Math.PI * 2;
      const pearl = new THREE.Mesh(pearlGeo, pearlMat);
      pearl.position.set(gx + Math.cos(pa) * (gr * 0.45), gy + gh * 0.46, gz + Math.sin(pa) * (gr * 0.45));
      group.add(pearl);
    }
  }

  // =========================================================================
  // 5. "GARDEN OF EDAM" SUBTERRANEAN RAINFOREST + ETHEREAL VOLUMETRIC SUNBEAMS!
  // =========================================================================
  // Monumental central rainforest tree rising from the sunlit Garden of Edam mound at (2.2, -25.2)!
  const heroTreeY = sampleSonDoongTerrain(2.2, -25.2);
  const heroTree = res.foliage.createBroadleafTree({
    height: 11,
    canopyRadius: 4.8,
    palette: 'sunlit',
    seed: 9.4,
  });
  heroTree.position.set(2.2, heroTreeY - 0.25, -25.2);
  group.add(heroTree);

  // Lush surrounding subterranean tropical trees, fan palms & organic rainforest ferns across the mound!
  const subTreeCoords: Array<[number, number, number]> = [
    [-4.2, -24.5, 9.5],
    [8.2, -24.0, 10.2],
    [-1.5, -28.8, 9],
    [5.8, -28.4, 9.2],
  ];
  for (let s = 0; s < subTreeCoords.length; s++) {
    const [sx, sz, sh] = subTreeCoords[s];
    const sy = sampleSonDoongTerrain(sx, sz);
    const tObj =
      s % 2 === 0
        ? res.foliage.createBroadleafTree({
            height: sh,
            canopyRadius: 3.8,
            palette: 'tropical',
            seed: s + 31.2,
          })
        : res.foliage.createPalmTree({
            height: sh * 0.78,
            lean: 1.2,
            leanAngle: s * 1.7,
            frondCount: 9,
            seed: s + 41.5,
          });
    tObj.position.set(sx, sy - 0.2, sz);
    group.add(tObj);
  }

  for (let f = 0; f < 14; f++) {
    const a = (f / 14) * Math.PI * 2;
    const dist = 2.6 + hash2(f, 3.7) * 6.4;
    const fx = 2.0 + Math.cos(a) * dist * 1.22;
    const fz = -23.5 + Math.sin(a) * dist * 0.85;
    const fy = sampleSonDoongTerrain(fx, fz);
    if (fy < 0.2) continue;
    const bush = res.foliage.createOrganicCanopyCrown({
      radiusX: 1.65 + hash2(f, 5.1) * 0.9,
      radiusZ: 1.55 + hash2(f, 6.2) * 0.85,
      height: 1.4,
      clusters: 4,
      seed: f + 60.1,
    });
    bush.position.set(fx, fy + 0.35, fz);
    group.add(bush);
  }

  // Ethereal Soft-Feathered Volumetric Sunbeams pouring diagonally through the doline!
  // Built with crossed translucent soft-feathered planes (zero sharp cylinder silhouettes!)
  const sunbeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: softSunbeamTex,
      color: 0xfff6d4,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const sunbeamGroup = new THREE.Group();
  sunbeamGroup.position.set(2.0, 14.2, -22.2);
  sunbeamGroup.rotation.z = -0.14;
  sunbeamGroup.rotation.x = 0.08;
  const beamPlaneGeo = trackGeo(new THREE.PlaneGeometry(16.5, 31.0));
  for (let b = 0; b < 4; b++) {
    const bp = new THREE.Mesh(beamPlaneGeo, sunbeamMat);
    bp.rotation.y = (b / 4) * Math.PI;
    sunbeamGroup.add(bp);
  }
  group.add(sunbeamGroup);

  // =========================================================================
  // 6. EXPEDITION BASE CAMP DOME TENTS ON SW SHELF (exact obstacle positions!)
  // =========================================================================
  const tent1 = buildExpeditionTent(0xf07824, campGlowMat, trackGeo, trackMat);
  tent1.position.set(-16.8, sampleSonDoongTerrain(-16.8, 9.2), 9.2);
  tent1.rotation.y = 0.62;
  group.add(tent1);

  const tent2 = buildExpeditionTent(0x2878c8, campGlowMat, trackGeo, trackMat);
  tent2.position.set(-19.8, sampleSonDoongTerrain(-19.8, 12.6), 12.6);
  tent2.rotation.y = 0.92;
  group.add(tent2);

  // =========================================================================
  // 7. FLOATING LUMINOUS MIST MOTES DRIFTING IN THE DOLINE SUNBEAM
  // =========================================================================
  const MOTE_COUNT = res.quality === 'low' ? 32 : isSoftwareGl ? 36 : 64;
  const moteGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
  const moteMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6ffe6,
      transparent: true,
      opacity: res.quality === 'high' ? 0.95 : 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const moteInst = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
  const moteData = Array.from({ length: MOTE_COUNT }, (_, i) => ({
    x: 2.0 + (hash2(i, 1.5) - 0.5) * 14.0,
    y: 1.5 + hash2(i, 2.9) * 19.0,
    z: -22.5 + (hash2(i, 4.1) - 0.5) * 12.0,
    speed: 0.35 + hash2(i, 5.6) * 0.55,
    phase: hash2(i, 7.2) * Math.PI * 2,
  }));
  group.add(moteInst);

  // Static scenery first; the sunbeam merges inside its own swaying group.
  group.remove(sunbeamGroup, moteInst);
  mergeStatic(group, trackGeo);
  mergeStatic(sunbeamGroup, trackGeo);
  group.add(sunbeamGroup, moteInst);
  const tentFabricMats = new Set<THREE.MeshStandardMaterial>();
  for (const tent of [tent1, tent2]) tentFabricMats.add(tent.userData.fabricMat);

  const update = ({ isDay, elapsed }: { isDay: boolean; elapsed: number; simDt: number }) => {
    caveWaterMat.uniforms.uTime.value = elapsed;
    caveWaterMat.uniforms.uShallowColor.value.setHex(isDay ? 0x22d6c4 : 0x106878);
    caveWaterMat.uniforms.uDeepColor.value.setHex(isDay ? 0x074f5c : 0x042430);
    caveWaterMat.uniforms.uSkyColor.value.setHex(isDay ? 0x76d6cc : 0x1d3b4c);
    caveWaterMat.uniforms.uFogColor.value.setHex(isDay ? 0x28403c : 0x0d171c);

    sunbeamMat.color.setHex(isDay ? 0xfff6d4 : 0xa9bfe8);
    sunbeamMat.opacity = isDay
      ? 0.44 + Math.sin(elapsed * 0.45) * 0.05
      : 0.18 + Math.sin(elapsed * 0.45) * 0.03;
    sunbeamGroup.rotation.y = Math.sin(elapsed * 0.12) * 0.08;

    dolineSunLight.color.setHex(isDay ? 0xfff4d2 : 0xa9bfe8);
    dolineSunLight.intensity = isDay ? 30 : 12;

    campGlowMat.emissiveIntensity = isDay ? 0.1 : 2.65;
    for (const m of tentFabricMats) m.emissiveIntensity = isDay ? 0.1 : 0.8;
    moteMat.opacity = isDay ? 0.68 : 0.42;

    for (let i = 0; i < MOTE_COUNT; i++) {
      const m = moteData[i];
      const y = ((m.y + elapsed * m.speed) % 21.0) + 1.2;
      dummy.position.set(
        m.x + Math.sin(elapsed * 0.7 + m.phase) * 0.65,
        y,
        m.z + Math.cos(elapsed * 0.6 + m.phase) * 0.55
      );
      dummy.rotation.set(elapsed * 0.5, m.phase, 0);
      dummy.scale.setScalar(0.8 + 0.35 * Math.sin(elapsed * 2.0 + m.phase));
      dummy.updateMatrix();
      moteInst.setMatrixAt(i, dummy.matrix);
    }
    moteInst.instanceMatrix.needsUpdate = true;
    moteInst.computeBoundingSphere();
  };

  return { group, update };
}
