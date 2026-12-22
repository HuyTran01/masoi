import * as THREE from 'three';
import {
  HA_LONG_ANCHORED_CRUISES,
  HA_LONG_JUNK_ROUTES,
  HA_LONG_PIER_Y,
  HA_LONG_WATER_Y,
  sampleHaLongBaseTerrain,
} from './vietnamMapsMath';
import { createAnimatedWaterShaderMaterial } from './stylizedAssets';
import { mergeStatic, type VietnamMapHandle, type VietnamMapSharedResources } from './buildCauVangMap';

import type { FoliageLibrary } from './buildRealisticFoliage';

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Builds an unmistakable wave-undercut, stratified Ha Long Bay limestone karst tower:
 * narrow sea-eroded tidal notch at the waterline, bulging sheer vertical cliffs with mineral streaks,
 * jagged rocky upper spires, and a dense lush emerald tropical vegetation crown!
 */
function buildSculptedKarstIsland(
  radius: number,
  height: number,
  seed: number,
  karstMat: THREE.MeshStandardMaterial,
  darkKarstMat: THREE.MeshStandardMaterial,
  foliage: FoliageLibrary,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const island = new THREE.Group();

  // Signature Ha Long jagged limestone cliff profile with sea-eroded tidal notch & peaked ridges
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius * 0.9, -3.0),
    new THREE.Vector2(radius * 0.68, -0.45), // Deep sea-eroded tidal notch right at waterline!
    new THREE.Vector2(radius * 1.12, height * 0.16), // Overhanging limestone brow
    new THREE.Vector2(radius * 0.96, height * 0.52), // Sheer striated cliff wall
    new THREE.Vector2(radius * 0.68, height * 0.8),
    new THREE.Vector2(radius * 0.22, height * 0.96),
    new THREE.Vector2(0.02, height),
  ];
  const radialSegs = 9;
  const latheGeo = trackGeo(new THREE.LatheGeometry(pts, radialSegs));
  const pos = latheGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const crag =
      1.0 +
      0.26 * Math.sin(ang * 2.0 + seed * 4.1 + vy * 0.08) +
      0.18 * Math.cos(ang * 3.0 - seed * 2.3) +
      0.12 * Math.sin(ang * 5.0 + vy * 0.22);
    pos.setXYZ(i, vx * crag * 1.18, vy, vz * crag * 0.84);
  }
  latheGeo.computeVertexNormals();
  const mainRock = new THREE.Mesh(latheGeo, karstMat);
  mainRock.castShadow = true;
  mainRock.receiveShadow = true;
  island.add(mainRock);

  // Twin jagged secondary crag spires for dramatic asymmetric UNESCO Ha Long silhouette!
  for (let p = 0; p < 2; p++) {
    const pAng = seed * 6.28 + p * 2.7;
    const pH = height * (p === 0 ? 0.72 : 0.56);
    const pR = radius * (p === 0 ? 0.68 : 0.54);
    const crag = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(pR, pH, 7)), p === 0 ? karstMat : darkKarstMat);
    crag.position.set(
      Math.cos(pAng) * radius * 0.62,
      pH * 0.46,
      Math.sin(pAng) * radius * 0.52
    );
    crag.rotation.y = pAng;
    crag.scale.set(1.15, 1.0, 0.82);
    island.add(crag);

    // Organic emerald tropical foliage crown clinging to secondary peak
    const pCrown = foliage.createOrganicCanopyCrown({
      radiusX: pR * 0.88,
      radiusZ: pR * 0.82,
      height: pR * 0.62,
      clusters: 5,
      seed: seed + p * 4.7,
    });
    pCrown.position.set(
      Math.cos(pAng) * radius * 0.62,
      pH * 0.84,
      Math.sin(pAng) * radius * 0.52
    );
    island.add(pCrown);
  }

  // Lush painterly emerald tropical rainforest draping over the main jagged peak & cliff ledges!
  const mainCrown = foliage.createOrganicCanopyCrown({
    radiusX: radius * 0.95,
    radiusZ: radius * 0.85,
    height: radius * 0.68,
    clusters: 8,
    seed: seed + 1.9,
  });
  mainCrown.position.y = height * 0.78;
  island.add(mainCrown);

  return island;
}

/**
 * Builds the unmistakable iconic Hòn Trống Mái (Fighting Cocks / Kissing Rocks Islets):
 * Authentic real-world silhouette — razor-pinched wave-eroded narrow sea pedestals supporting
 * huge top-heavy limestone rooster & hen bodies leaning directly toward each other with a crisp
 * V-shaped sky gap between their kissing beaks!
 */
function buildHonTrongMai(
  karstMat: THREE.MeshStandardMaterial,
  darkKarstMat: THREE.MeshStandardMaterial,
  foliage: FoliageLibrary,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const pair = new THREE.Group();

  const buildCockRock = (isRooster: boolean): THREE.Group => {
    const rock = new THREE.Group();
    const dir = isRooster ? 1 : -1;

    // 1. Signature precariously PINCHED wave-eroded sea pedestal (dramatically thin at waterline!)
    const basePts: THREE.Vector2[] = [
      new THREE.Vector2(2.3, -2.5),
      new THREE.Vector2(1.05, 0.35), // Pinched narrow tidal waist!
      new THREE.Vector2(1.25, 2.2),
      new THREE.Vector2(2.4, 4.4),
      new THREE.Vector2(3.4, 6.2),
    ];
    const baseGeo = trackGeo(new THREE.LatheGeometry(basePts, 9));
    const baseMesh = new THREE.Mesh(baseGeo, darkKarstMat);
    baseMesh.castShadow = true;
    rock.add(baseMesh);

    // 2. Massive top-heavy tilted limestone body flaring dramatically over the water!
    const bodyPts: THREE.Vector2[] = [
      new THREE.Vector2(1.9, 0),
      new THREE.Vector2(3.7, 2.4),
      new THREE.Vector2(4.2, 5.2),
      new THREE.Vector2(3.1, 8.2),
      new THREE.Vector2(1.3, 10.6),
      new THREE.Vector2(0.15, 11.4),
    ];
    const bodyGeo = trackGeo(new THREE.LatheGeometry(bodyPts, 9));
    const bp = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const vx = bp.getX(i);
      const vy = bp.getY(i);
      const vz = bp.getZ(i);
      const a = Math.atan2(vz, vx);
      const rough = 1.0 + 0.16 * Math.sin(a * 3 + vy * 0.4) + 0.1 * Math.cos(a * 5);
      bp.setXYZ(i, vx * rough * 1.18, vy, vz * rough * 0.72);
    }
    bodyGeo.computeVertexNormals();
    const body = new THREE.Mesh(bodyGeo, karstMat);
    body.position.set(dir * 0.45, isRooster ? 4.4 : 3.9, 0);
    body.scale.set(isRooster ? 1.08 : 0.96, isRooster ? 1.16 : 1.0, 0.95);
    body.rotation.z = -dir * 0.24; // Leaning boldly toward the partner!
    body.castShadow = true;
    body.receiveShadow = true;
    rock.add(body);

    // 3. Sculpted jutting stone beak & rooster comb facing directly across the narrow V-gap!
    const beak = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.55, 4.1, 6)), karstMat);
    beak.position.set(dir * 3.15, isRooster ? 13.6 : 11.6, 0);
    beak.rotation.z = -dir * 1.24;
    beak.scale.set(1.0, 1.0, 0.65);
    rock.add(beak);

    // Tail counterweight overhang on outer flank (makes silhouette unmistakably rooster-shaped!)
    const tail = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(2.35, 1)), karstMat);
    tail.scale.set(1.28, 0.85, 0.75);
    tail.position.set(-dir * 2.25, isRooster ? 10.6 : 9.4, 0);
    rock.add(tail);

    // Windswept emerald coastal shrubs crowning the top limestone ridge
    const crown = foliage.createOrganicCanopyCrown({
      radiusX: 2.35,
      radiusZ: 1.55,
      height: 1.35,
      clusters: 5,
      seed: isRooster ? 11.2 : 17.8,
    });
    crown.position.set(dir * 0.8, isRooster ? 16.5 : 14.4, 0);
    rock.add(crown);

    return rock;
  };

  // Exact world coordinates matching buildHaLongObstacles(): Rooster at (-5.5, -34.5), Hen at (1.2, -34.5)!
  const rooster = buildCockRock(true);
  rooster.position.set(-5.5, HA_LONG_WATER_Y, -34.5);
  pair.add(rooster);

  const hen = buildCockRock(false);
  hen.position.set(1.2, HA_LONG_WATER_Y, -34.5);
  pair.add(hen);

  return pair;
}

/**
 * Builds an iconic gleaming white 3-deck Hạ Long Bay Overnight Luxury Cruise Ship
 * (the signature vessel anchored across Ti Tốp Beach & UNESCO cruise routes in real photos!).
 */
function buildWhiteLuxuryCruiseShip(
  whiteHullMat: THREE.MeshStandardMaterial,
  teakMat: THREE.MeshStandardMaterial,
  glassMat: THREE.MeshStandardMaterial,
  glowMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const ship = new THREE.Group();

  // Sleek white steel cruise hull + flared bow
  const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 1.85, 15.5)), whiteHullMat);
  hull.position.y = 0.72;
  hull.castShadow = true;
  ship.add(hull);

  const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.55, 4.4, 4)), whiteHullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1.22, 1.0, 0.72);
  bow.position.set(0, 0.92, -9.8);
  ship.add(bow);

  // Dark teak waterline trim stripe
  const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.48, 0.28, 15.6)), teakMat);
  stripe.position.y = 0.25;
  ship.add(stripe);

  // Deck 1 & Deck 2 white cabin superstructures with panoramic dark glass balconies & warm interior light
  const deck1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.1, 1.85, 11.8)), whiteHullMat);
  deck1.position.set(0, 2.55, 0.8);
  ship.add(deck1);

  const deck2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.75, 1.75, 9.6)), whiteHullMat);
  deck2.position.set(0, 4.35, 1.1);
  ship.add(deck2);

  // Panoramic dark cabin window strips & warm glowing balcony dividers
  for (const [dy, len] of [
    [2.58, 10.6],
    [4.38, 8.6],
  ] as const) {
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.85, len)), glassMat);
      strip.position.set(side * (dy < 3.5 ? 2.04 : 1.86), dy, 0.9);
      ship.add(strip);
    }
    const warmBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.22, len * 0.92)), glowMat);
    warmBand.position.set(0, dy + 0.55, 0.9);
    ship.add(warmBand);
  }

  // Forward wheelhouse bridge + teak upper sundeck + canopy sun-sail
  const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.15, 2.4)), whiteHullMat);
  bridge.position.set(0, 5.75, -3.4);
  const bridgeGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.26, 0.55, 0.2)), glassMat);
  bridgeGlass.position.set(0, 5.85, -4.55);
  const sundeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.65, 0.16, 7.6)), teakMat);
  sundeck.position.set(0, 5.26, 1.6);
  const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.3, 0.1, 4.4)), whiteHullMat);
  canopy.position.set(0, 6.75, 2.2);
  // Four teak stanchion posts anchoring the upper sundeck sun-sail canopy cleanly onto the deck
  const canopyPostGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 1.48, 6));
  for (const px of [-1.52, 1.52]) {
    for (const pz of [0.18, 4.22]) {
      const post = new THREE.Mesh(canopyPostGeo, teakMat);
      post.position.set(px, 6.0, pz);
      ship.add(post);
    }
  }
  ship.add(bridge, bridgeGlass, sundeck, canopy);

  return ship;
}

/**
 * Builds the iconic conical Đảo Ti Tốp limestone peak with its signature Vietnamese
 * red-tiled two-tier summit viewpoint pavilion (Lầu Vọng Cảnh Ti Tốp) & white stone staircase!
 */
function buildTitopViewpointPeak(
  karstMat: THREE.MeshStandardMaterial,
  darkKarstMat: THREE.MeshStandardMaterial,
  roofMat: THREE.MeshStandardMaterial,
  whiteMat: THREE.MeshStandardMaterial,
  foliage: FoliageLibrary,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const peak = new THREE.Group();

  // Steep truncated conical Ti Tốp limestone peak with a broad flat summit plateau so Lầu Vọng Cảnh sits 100% anchored!
  const cone = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.8, 16.8, 22.4, 10)), karstMat);
  cone.position.y = 10.6;
  cone.scale.set(1.12, 1.0, 0.96);
  peak.add(cone);

  const summitCrown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.6, 6.4, 1.6, 10)), darkKarstMat);
  summitCrown.position.y = 21.3;
  peak.add(summitCrown);

  const shoulder = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(9.5, 1)), darkKarstMat);
  shoulder.scale.set(1.3, 0.85, 1.1);
  shoulder.position.set(7.5, 5.4, -3.2);
  peak.add(shoulder);

  // Lush emerald tropical rainforest blanketing Ti Tốp's steep slopes & hugging the summit base
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const hFrac = 0.28 + (i % 3) * 0.22;
    const r = 13.8 * (1 - hFrac * 0.56);
    const bush = foliage.createOrganicCanopyCrown({
      radiusX: 4.5,
      radiusZ: 4.2,
      height: 3.2,
      clusters: 5,
      seed: i + 34.2,
    });
    bush.position.set(Math.cos(a) * r, hFrac * 20.5, Math.sin(a) * r);
    peak.add(bush);
  }

  // Iconic Ti Tốp Summit Two-Tiered Red-Tiled Octagonal Viewpoint Pavilion (Lầu Vọng Cảnh) seated flush on the plateau!
  const pav = new THREE.Group();
  pav.position.set(0, 22.0, 0);
  const deck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.5, 5.2, 1.35, 8)), whiteMat);
  deck.position.y = -0.15;
  pav.add(deck);
  for (let c = 0; c < 8; c++) {
    const ca = (c / 8) * Math.PI * 2;
    const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 3.2, 6)), roofMat);
    col.position.set(Math.cos(ca) * 3.4, 1.9, Math.sin(ca) * 3.4);
    pav.add(col);
  }
  const roof1 = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(5.2, 2.2, 8)), roofMat);
  roof1.position.y = 4.2;
  const roof2 = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.4, 1.9, 8)), roofMat);
  roof2.position.y = 6.1;
  pav.add(roof1, roof2);
  peak.add(pav);

  return peak;
}

/**
 * Builds a traditional Vietnamese Cửa Vạn floating fishing house perched on buoyant pontoons.
 */
function buildFloatingVillageHouse(
  wallColor: number,
  roofColor: number,
  plankMat: THREE.MeshStandardMaterial,
  glowMat: THREE.MeshStandardMaterial,
  pontoonMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const house = new THREE.Group();
  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.72 })
  );
  const roofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.7, metalness: 0.16 })
  );

  // Floating timber deck raft
  const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 0.28, 4.4)), plankMat);
  deck.position.y = 0.28;
  deck.receiveShadow = true;
  house.add(deck);

  // Iconic blue buoyant drum pontoons beneath the deck
  const drumGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 1.05, 8));
  drumGeo.rotateZ(Math.PI / 2);
  for (const bx of [-2.4, -0.8, 0.8, 2.4]) {
    for (const bz of [-1.85, 1.85]) {
      const drum = new THREE.Mesh(drumGeo, pontoonMat);
      drum.position.set(bx, 0.04, bz);
      house.add(drum);
    }
  }

  // Low-profile open-air traditional Vietnamese timber floating pavilion (keeps bay vista wide open!)
  const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 1.75, 2.8)), wallMat);
  body.position.y = 1.25;
  body.castShadow = true;
  house.add(body);

  // Warm glowing shuttered windows
  const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 1.35, 0.12)), glowMat);
  door.position.set(0, 1.05, 1.42);
  house.add(door);
  for (const wx of [-1.35, 1.35]) {
    const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.66, 0.12)), glowMat);
    win.position.set(wx, 1.28, 1.42);
    house.add(win);
  }

  // Graceful curved low hipped terracotta-thatch roof
  const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.85, 1.25, 4)), roofMat);
  roof.position.set(0, 2.72, 0.05);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.18, 1.0, 0.85);
  roof.castShadow = true;
  house.add(roof);

  // Veranda posts & swinging warm lantern
  for (const px of [-2.2, 2.2]) {
    const p = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 2.1, 6)), trimMat);
    p.position.set(px, 1.35, 1.85);
    house.add(p);
  }
  const lantern = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.22, 0)), glowMat);
  lantern.position.set(0, 2.15, 1.9);
  house.add(lantern);

  return house;
}

/**
 * Builds an iconic multi-deck traditional Ha Long wooden junk cruise ship with curved ribbed batwing sails!
 */
function buildHaLongJunkBoat(
  hullMat: THREE.MeshStandardMaterial,
  sailMat: THREE.MeshStandardMaterial,
  cabinGlowMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const boat = new THREE.Group();

  // Curved dark teak hull with upswept prow & stern
  const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 1.35, 8.2)), hullMat);
  hull.position.y = 0.55;
  hull.castShadow = true;
  boat.add(hull);

  const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.55, 2.6, 4)), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.position.set(0, 0.78, -5.15);
  boat.add(bow);

  // Two-tier cruise cabin with glowing golden portholes
  const cabin1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.35, 1.35, 4.8)), hullMat);
  cabin1.position.set(0, 1.82, 0.55);
  boat.add(cabin1);
  for (let i = -1; i <= 1; i++) {
    for (const side of [-1, 1]) {
      const port = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.48, 0.68)), cabinGlowMat);
      port.position.set(side * 1.18, 1.85, 0.55 + i * 1.35);
      boat.add(port);
    }
  }

  // Twin tall masts with iconic terracotta ribbed batwing junk sails!
  const buildBatwingSail = (mastH: number, sailW: number, sailH: number, zPos: number) => {
    const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.13, mastH, 6)), hullMat);
    mast.position.set(0, mastH / 2 + 1.0, zPos);
    boat.add(mast);

    const sail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, sailH, sailW)), sailMat);
    sail.position.set(0.1, mastH * 0.58 + 1.15, zPos + 0.45);
    sail.rotation.y = 0.12;
    sail.castShadow = true;
    boat.add(sail);

    // Horizontal bamboo sail battens (signature ribbed Vietnamese junk sail look!)
    for (let r = -2; r <= 2; r++) {
      const rib = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.035, 0.035, sailW + 0.3, 5)),
        hullMat
      );
      rib.rotation.x = Math.PI / 2;
      rib.position.set(0.16, mastH * 0.58 + 1.15 + r * (sailH * 0.19), zPos + 0.45);
      boat.add(rib);
    }
  };

  buildBatwingSail(8.6, 3.8, 5.2, -1.65);
  buildBatwingSail(6.4, 2.8, 3.8, 2.35);

  // Warm bow lantern
  const bowLamp = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 8, 6)), cabinGlowMat);
  bowLamp.position.set(0, 1.85, -5.85);
  boat.add(bowLamp);

  return boat;
}

/**
 * Builds the complete walkable & swimmable Vịnh Hạ Long (Quảng Ninh) 3D world.
 */
export function buildHaLongMap(res: VietnamMapSharedResources): VietnamMapHandle {
  const {
    woodGrainTex,
    limestoneStrataTex,
    hopeaPlankTex,
    trackGeo,
    trackMat,
    isSoftwareGl,
  } = res;
  const group = new THREE.Group();

  const karstMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce3df,
      map: limestoneStrataTex,
      roughness: 0.88,
      metalness: 0.03,
      flatShading: true,
    })
  );
  const darkKarstMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb2beba,
      map: limestoneStrataTex,
      roughness: 0.92,
      flatShading: true,
    })
  );
  const pierPlankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa47444,
      map: hopeaPlankTex,
      roughness: 0.7,
    })
  );
  const darkWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x56361f,
      map: woodGrainTex,
      roughness: 0.72,
    })
  );
  const junkSailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9c3b22,
      roughness: 0.8,
      side: THREE.DoubleSide,
    })
  );
  const warmGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff0c2,
      emissive: 0xffb338,
      emissiveIntensity: 1.5,
      roughness: 0.32,
    })
  );

  // Karst tone steps by world height: dark tidal band at the waterline, lighter crags up high
  const waterline = new THREE.Color(0x3a4a44);
  for (const mat of [karstMat, darkKarstMat]) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterline = { value: waterline };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vKarstY;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvKarstY = (modelMatrix * vec4(transformed, 1.0)).y;'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vKarstY;\nuniform vec3 uWaterline;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.rgb *= 1.0 + 0.18 * step(11.0, vKarstY);
          diffuseColor.rgb = mix(uWaterline, diffuseColor.rgb, step(${(HA_LONG_WATER_Y + 0.9).toFixed(2)}, vKarstY));`
        );
    };
  }

  // =========================================================================
  // 1. ENDLESS PHOTOREALISTIC GLSL EMERALD OCEAN (440x440m, SWIMMABLE EVERYWHERE!)
  // =========================================================================
  const bayWaterMat = trackMat(
    createAnimatedWaterShaderMaterial({
      shallowColor: 0x4fa79a,
      deepColor: 0x1c5b60,
      skyReflectColor: 0xbae4f2,
      skyZenithColor: 0x1f6bb8,
      sunColor: 0xfff3cc,
      opacity: 0.93,
      waveScale: 0.24,
      waveSpeed: 0.95,
      waveHeight: 0.068,
    })
  );
  bayWaterMat.uniforms.uFogDensity.value = 0.0029;
  // 14-degree moon streak (same idea as the San Dinh pond); direction xz matches the moon
  bayWaterMat.uniforms.uStreak = { value: 0 };
  bayWaterMat.fragmentShader = `uniform float uStreak;\n${bayWaterMat.fragmentShader}`.replace(
    'gl_FragColor',
    `vec2 moonRay = normalize(vWorldPos.xz - cameraPosition.xz + N.xz * 6.0);
        float streak = smoothstep(0.9877, 0.9962, dot(moonRay, vec2(0.1736, -0.9848)));
        float glint = 0.55 + 0.45 * sin(vWorldPos.z * 2.2 + uTime * 1.6);
        col += vec3(0.905, 0.831, 0.631) * streak * glint * 0.55 * uStreak;
        gl_FragColor`
  );
  const baySegs = res.quality === 'low' ? 28 : isSoftwareGl ? 42 : 68;
  const bayGeo = trackGeo(new THREE.PlaneGeometry(440, 440, baySegs, baySegs));
  bayGeo.rotateX(-Math.PI / 2);
  const bayWater = new THREE.Mesh(bayGeo, bayWaterMat);
  bayWater.position.y = HA_LONG_WATER_Y;
  group.add(bayWater);

  // =========================================================================
  // 2. WALKABLE WOODEN PIERS, CỬA VẠN BOARDWALK & PEARL FARM DOCK
  // =========================================================================
  const addPierSection = (xMin: number, xMax: number, zMin: number, zMax: number) => {
    const w = xMax - xMin;
    const d = zMax - zMin;
    const cx = (xMin + xMax) / 2;
    const cz = (zMin + zMax) / 2;
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.22, d)), pierPlankMat);
    deck.position.set(cx, HA_LONG_PIER_Y - 0.1, cz);
    deck.receiveShadow = true;
    deck.castShadow = true;
    group.add(deck);

    // Supporting timber pilings standing down into the emerald bay
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 3.2, 6));
    const stepX = Math.max(2.8, w / Math.max(1, Math.round(w / 3.4)));
    const stepZ = Math.max(2.8, d / Math.max(1, Math.round(d / 3.4)));
    for (let px = xMin + 0.35; px <= xMax - 0.25; px += stepX) {
      for (let pz = zMin + 0.35; pz <= zMax - 0.25; pz += stepZ) {
        const pile = new THREE.Mesh(postGeo, darkWoodMat);
        pile.position.set(px, HA_LONG_PIER_Y - 1.55, pz);
        group.add(pile);
      }
    }
  };

  // Exact 1:1 match with queryHaLongPierSurface()!
  addPierSection(-15.2, -11.0, -19.5, -5.0); // West pier
  addPierSection(11.0, 15.2, -19.5, -5.0); // East pier
  addPierSection(-15.2, 15.2, -19.5, -15.8); // North Cửa Vạn boardwalk
  addPierSection(15.0, 25.5, -19.2, -15.8); // Extended NE Pearl Farm floating dock!
  addPierSection(-17.5, -10.2, 4.2, 7.8); // SW wooden fishing jetty
  // Walkable gangplank aprons closing water gaps between piers & Cửa Vạn floating house decks
  addPierSection(-10.8, -4.2, -21.0, -19.4);
  addPierSection(3.9, 10.5, -21.0, -19.4);
  addPierSection(-17.0, -15.0, -15.6, -10.0);
  addPierSection(19.9, 25.5, -20.5, -19.1);

  // Jumpable dock mooring bollards, rope coils & wooden fish crates matching buildHaLongObstacles()!
  const dockPropCoords: Array<[number, number, boolean]> = [
    [-14.6, -16.4, false],
    [14.6, -16.4, false],
    [-11.5, -16.4, false],
    [11.5, -16.4, false],
    [-14.5, -9.2, true],
    [14.5, -9.2, true],
    [20.2, -16.6, true],
  ];
  const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.72, 8));
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.88, 0.62, 0.88));
  for (const [px, pz, isCrate] of dockPropCoords) {
    if (isCrate) {
      const crate = new THREE.Mesh(crateGeo, darkWoodMat);
      crate.position.set(px, HA_LONG_PIER_Y + 0.31, pz);
      crate.castShadow = true;
      group.add(crate);
    } else {
      const bol = new THREE.Mesh(bollardGeo, darkWoodMat);
      bol.position.set(px, HA_LONG_PIER_Y + 0.34, pz);
      bol.castShadow = true;
      group.add(bol);
      // Warm dockside lamp atop the 4 corner bollards
      const lamp = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.18, 0)), warmGlowMat);
      lamp.position.set(px, HA_LONG_PIER_Y + 0.86, pz);
      group.add(lamp);
    }
  }

  // =========================================================================
  // 3. FLOATING KAYAK / PEARL PAVILIONS (matching buildHaLongObstacles exact footprints!)
  // =========================================================================
  const houseSpecs: Array<[number, number, number, number, number]> = [
    [-7.5, -22.2, 0.04, 0xeadcc2, 0x993e28], // Warm weathered timber & terracotta tile
    [7.2, -22.2, -0.04, 0xe4d4b4, 0x8f3a26],
    [-18.8, -12.8, Math.PI / 2 + 0.12, 0xe8d9bc, 0x7a3422],
    [22.8, -21.8, -0.1, 0xe2d2b0, 0x8f3a26],
  ];
  const floatingHouses: Array<{ mesh: THREE.Group; phase: number }> = [];
  const pontoonMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2b6cb0, roughness: 0.65 }));
  for (let i = 0; i < houseSpecs.length; i++) {
    const [hx, hz, rot, wCol, rCol] = houseSpecs[i];
    const house = buildFloatingVillageHouse(
      wCol,
      rCol,
      pierPlankMat,
      warmGlowMat,
      pontoonMat,
      darkWoodMat,
      trackGeo,
      trackMat
    );
    house.position.set(hx, HA_LONG_WATER_Y + 0.08, hz);
    house.rotation.y = rot;
    group.add(house);
    floatingHouses.push({ mesh: house, phase: i * 1.4 });
  }

  // =========================================================================
  // 4. ICONIC HÒN TRỐNG MÁI (KISSING ROOSTERS), TI TỐP PEAK & BEACH UMBRELLAS
  // =========================================================================
  group.add(buildHonTrongMai(karstMat, darkKarstMat, res.foliage, trackGeo));

  // Iconic Đảo Ti Tốp Conical Peak + Red-Tiled Summit Viewpoint Pavilion behind SW beach!
  const whiteCruiseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.42, metalness: 0.1 })
  );
  const titopRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb23b26, map: res.yinYangRoofTex, roughness: 0.72 })
  );
  const cruiseGlassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x162b3c, roughness: 0.18, metalness: 0.65 })
  );
  const titopPeak = buildTitopViewpointPeak(
    karstMat,
    darkKarstMat,
    titopRoofMat,
    whiteCruiseMat,
    res.foliage,
    trackGeo
  );
  titopPeak.position.set(-28.0, HA_LONG_WATER_Y, 34.0);
  titopPeak.rotation.y = 0.45;
  group.add(titopPeak);

  // Authentic Đảo Ti Tốp white-sand beach umbrellas & wooden loungers tucked along the outer sand arc
  const umbrellaPoleGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.45, 6));
  const umbrellaTopGeo = trackGeo(new THREE.ConeGeometry(1.55, 0.55, 8));
  const umbrellaMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf7f2e4, roughness: 0.82 }));
  for (const [ux, uz] of [
    [13.6, 5.2],
    [16.2, 8.8],
    [-12.2, 10.6],
  ] as const) {
    const uy = sampleHaLongBaseTerrain(ux, uz);
    const umb = new THREE.Group();
    umb.position.set(ux, uy, uz);
    const pole = new THREE.Mesh(umbrellaPoleGeo, darkWoodMat);
    pole.position.y = 1.22;
    const top = new THREE.Mesh(umbrellaTopGeo, umbrellaMat);
    top.position.y = 2.42;
    top.castShadow = true;
    umb.add(pole, top);
    group.add(umb);
  }

  // Natural Limestone Sea Arch spanning (-19.2, 13.0) to (-13.4, 14.6) (matching solid obstacles!)
  const archGroup = new THREE.Group();
  const leftPillar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.75, 2.3, 11.5, 8)), karstMat);
  leftPillar.position.set(-19.2, 4.6, 13.0);
  const rightPillar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.55, 2.0, 10.5, 8)), karstMat);
  rightPillar.position.set(-13.4, 4.2, 14.6);
  const archSpan = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(3.5, 1)), karstMat);
  archSpan.scale.set(1.5, 0.72, 0.85);
  archSpan.position.set(-16.3, 9.6, 13.8);
  archSpan.rotation.y = -0.27;
  const archCap = res.foliage.createOrganicCanopyCrown({
    radiusX: 3.8,
    radiusZ: 2.5,
    height: 1.8,
    clusters: 6,
    seed: 22.1,
  });
  archCap.position.set(-16.3, 10.8, 13.8);
  archGroup.add(leftPillar, rightPillar, archSpan, archCap);
  group.add(archGroup);

  // Jumpable coastal limestone boulders on the SE rocky lookout matching buildHaLongObstacles!
  for (const [rx, rz, rr, rh] of [
    [21.8, 10.2, 1.65, 1.35],
    [14.2, 12.2, 1.2, 0.95],
  ] as const) {
    const gy = sampleHaLongBaseTerrain(rx, rz);
    const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(rr, 1)), darkKarstMat);
    rock.scale.set(1.0, (rh / rr) * 0.78, 0.95);
    rock.position.set(rx, gy + rh * 0.44, rz);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }

  // Realistic curved arched-frond coconut palms framing Ti Tốp white-sand beach & sandbars!
  const palmSpots: Array<[number, number, number]> = [
    [17.5, 7.2, 7.6],
    [20.2, 5.5, 6.8],
    [-14.5, 9.6, 7.2],
    [-26.5, -24.5, 8.2],
    [-28.8, -22.5, 6.9],
    [1.8, 28.4, 7.4],
    [-2.5, 27.6, 6.5],
  ];
  for (let i = 0; i < palmSpots.length; i++) {
    const [px, pz, ph] = palmSpots[i];
    const py = sampleHaLongBaseTerrain(px, pz);
    const palm = res.foliage.createPalmTree({
      height: ph,
      lean: 1.35 + (i % 3) * 0.28,
      leanAngle: i * 1.42 + 0.35,
      frondCount: 11,
      seed: i + 14.5,
    });
    palm.position.set(px, py - 0.15, pz);
    group.add(palm);
  }

  // =========================================================================
  // 5. MONUMENTAL 360° KARST TOWER RING RISING OUT OF EMERALD BAY
  // =========================================================================
  const innerKarsts: Array<[number, number, number, number]> = [
    [27.5, -30.5, 5.2, 24.0],
    [-32.0, -8.0, 4.8, 22.5],
    [33.5, 4.5, 4.7, 21.5],
  ];
  for (let i = 0; i < innerKarsts.length; i++) {
    const [kx, kz, kr, kh] = innerKarsts[i];
    const karst = buildSculptedKarstIsland(kr, kh, i + 1.3, karstMat, darkKarstMat, res.foliage, trackGeo);
    karst.position.set(kx, HA_LONG_WATER_Y, kz);
    group.add(karst);
  }

  // Sweeping outer UNESCO heritage bay horizon of towering limestone karst islands
  const OUTER_KARSTS = 18;
  for (let i = 0; i < OUTER_KARSTS; i++) {
    const ang = (i / OUTER_KARSTS) * Math.PI * 2 + (hash2(i, 2.1) - 0.5) * 0.18;
    const dist = 68 + (i % 3) * 14 + hash2(i, 4.4) * 10;
    const kx = Math.cos(ang) * dist;
    const kz = Math.sin(ang) * dist;
    // Keep wide panoramic emerald bay sightline behind Hòn Trống Mái & cruise fleet dramatically open!
    if (kz < -18 && Math.abs(kx) < 38 && dist < 94) continue;
    const kr = 5.2 + hash2(i, 7.2) * 4.6;
    // Moon notch: keep every island footprint out of azimuth 4..16 deg
    const az = THREE.MathUtils.radToDeg(Math.atan2(kx, -kz));
    const spread = THREE.MathUtils.radToDeg(Math.asin((kr * 1.8) / dist));
    if (kz < -14 && az > 4 - spread && az < 16 + spread) continue;
    const kh = 18.0 + hash2(i, 9.1) * 20.0;
    const karst = buildSculptedKarstIsland(kr, kh, i + 7.7, karstMat, darkKarstMat, res.foliage, trackGeo);
    karst.position.set(kx, HA_LONG_WATER_Y, kz);
    group.add(karst);
  }

  // =========================================================================
  // 6. ICONIC GLEAMING WHITE HẠ LONG OVERNIGHT CRUISE SHIPS + WOODEN JUNKS!
  // =========================================================================
  // Anchored gleaming white 3-deck overnight cruises framing the open bay off Ti Tốp!
  for (let i = 0; i < HA_LONG_ANCHORED_CRUISES.length; i++) {
    const cfg = HA_LONG_ANCHORED_CRUISES[i];
    const cruise = buildWhiteLuxuryCruiseShip(
      whiteCruiseMat,
      darkWoodMat,
      cruiseGlassMat,
      warmGlowMat,
      trackGeo
    );
    cruise.position.set(cfg.x, HA_LONG_WATER_Y + 0.05, cfg.z);
    cruise.rotation.y = cfg.rotY;
    cruise.scale.setScalar(cfg.scale);
    group.add(cruise);
    floatingHouses.push({ mesh: cruise, phase: i * 1.9 + 0.5 });
  }

  const junkBoats: Array<{
    group: THREE.Group;
    centerX: number;
    centerZ: number;
    rx: number;
    rz: number;
    speed: number;
    phase: number;
  }> = [];
  for (const cfg of HA_LONG_JUNK_ROUTES) {
    const boat = buildHaLongJunkBoat(darkWoodMat, junkSailMat, warmGlowMat, trackGeo);
    boat.scale.setScalar(cfg.scale);
    group.add(boat);
    junkBoats.push({
      group: boat,
      centerX: cfg.cx,
      centerZ: cfg.cz,
      rx: cfg.rx,
      rz: cfg.rz,
      speed: cfg.speed,
      phase: cfg.phase,
    });
  }

  const movers = [...floatingHouses.map((fh) => fh.mesh), ...junkBoats.map((jb) => jb.group)];
  mergeStatic(group, trackGeo, movers);
  for (const mover of movers) mergeStatic(mover, trackGeo);

  const update = ({ isDay, elapsed }: { isDay: boolean; elapsed: number; simDt: number }) => {
    bayWaterMat.uniforms.uTime.value = elapsed;
    bayWaterMat.uniforms.uShallowColor.value.setHex(isDay ? 0x4fa79a : 0x1e3f52);
    bayWaterMat.uniforms.uDeepColor.value.setHex(isDay ? 0x1c5b60 : 0x081521);
    bayWaterMat.uniforms.uSkyColor.value.setHex(isDay ? 0xc2e8f5 : 0x1b304e);
    bayWaterMat.uniforms.uSkyZenithColor.value.setHex(isDay ? 0x1c69b5 : 0x081326);
    bayWaterMat.uniforms.uSunColor.value.setHex(isDay ? 0xfff3cc : 0x8cc0eb);
    bayWaterMat.uniforms.uFogColor.value.setHex(isDay ? 0xd2ecf2 : 0x0d1c30);
    bayWaterMat.uniforms.uFogDensity.value = isDay ? 0.0029 : 0.0075;

    warmGlowMat.emissiveIntensity = isDay ? 0.1 : 2.65;
    bayWaterMat.uniforms.uStreak.value = isDay ? 0 : 1;

    for (const fh of floatingHouses) {
      fh.mesh.position.y = HA_LONG_WATER_Y + 0.08 + Math.sin(elapsed * 1.15 + fh.phase) * 0.055;
      fh.mesh.rotation.z = Math.sin(elapsed * 0.95 + fh.phase) * 0.014;
    }

    for (const jb of junkBoats) {
      const a = jb.phase + elapsed * jb.speed;
      const nx = jb.centerX + Math.cos(a) * jb.rx;
      const nz = jb.centerZ + Math.sin(a) * jb.rz;
      const dx = -Math.sin(a) * jb.rx * jb.speed;
      const dz = Math.cos(a) * jb.rz * jb.speed;
      jb.group.position.set(nx, HA_LONG_WATER_Y + 0.05 + Math.sin(elapsed * 1.4 + jb.phase) * 0.09, nz);
      jb.group.rotation.y = Math.atan2(-dx, -dz);
      jb.group.rotation.z = Math.sin(elapsed * 1.1 + jb.phase) * 0.025;
    }
  };

  return { group, update };
}
