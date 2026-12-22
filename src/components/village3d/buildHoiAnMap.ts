import * as THREE from 'three';
import { HOI_AN_CANAL, queryHoiAnBridgeSurface } from './vietnamMapsMath';
import { createAnimatedWaterShaderMaterial, createSilkLanternTexture } from './stylizedAssets';
import { mergeStatic } from './buildSonDoongMap';
import type { VietnamMapHandle, VietnamMapSharedResources } from './buildCauVangMap';

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates an authentic weathered Hội An UNESCO Ancient Town stone flagstone & granite quay texture
 * (warm buff-grey coursed heritage stone blocks with subtle lichen & warm mortar lines).
 */
function createHoiAnFlagstoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm mortar base
    ctx.fillStyle = '#736a5c';
    ctx.fillRect(0, 0, 512, 512);

    const rows = 12;
    const rowH = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const cols = r % 2 === 0 ? 6 : 7;
      const offset = (r % 2) * 32;
      const colW = 512 / cols;
      for (let c = -1; c <= cols; c++) {
        const x = c * colW + offset;
        const y = r * rowH;
        const n = hash2(c * 3.1 + r, r * 5.7);
        const lum = Math.round(148 + n * 38);
        const warmR = Math.min(225, lum + 12);
        const warmG = Math.min(215, lum + 4);
        const warmB = Math.max(95, lum - 16);
        ctx.fillStyle = `rgb(${warmR},${warmG},${warmB})`;
        ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);

        // Subtle sunlit top bevel & worn granite grain
        ctx.fillStyle = 'rgba(255, 246, 224, 0.14)';
        ctx.fillRect(x + 3, y + 3, colW - 6, 4);
        ctx.fillStyle = 'rgba(54, 46, 36, 0.16)';
        ctx.fillRect(x + 3, y + rowH - 6, colW - 6, 3);
      }
    }

    // Subtle weathered stone patina speckles
    for (let i = 0; i < 650; i++) {
      const sx = hash2(i, 1.3) * 512;
      const sy = hash2(i, 7.9) * 512;
      const r = 1 + hash2(i, 4.1) * 2.5;
      ctx.fillStyle =
        i % 4 === 0 ? 'rgba(82, 92, 62, 0.12)' : 'rgba(65, 58, 48, 0.12)';
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  return tex;
}

/**
 * Generates an authentic crimson-and-gold Vietnamese heritage horizontal signboard plaque ("LAI VIỄN KIỀU")
 * mounted above the arched entrance portals of Chùa Cầu!
 */
function createLaiVienKieuSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#5c1412';
    ctx.fillRect(0, 0, 512, 160);

    // Ornate double gold lacquer border
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 492, 140);
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, 468, 116);

    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 54px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LAI VIỄN KIỀU', 256, 84);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates weathered Vietnamese calligraphic wooden shop signboards hung along Hội An shophouse verandas.
 */
function createShopSignTexture(label: string, bgHex: string, textHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 256, 80);
    ctx.strokeStyle = textHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 244, 68);
    ctx.fillStyle = textHex;
    ctx.font = 'bold 28px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 42);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the unmistakable iconic Chùa Cầu (Lai Viễn Kiều — Japanese Covered Bridge) of Hội An,
 * modeled faithfully after iconic Bạch Đằng / Hoài Canal photography:
 * - Iconic weathered white-and-ochre masonry arched canal piers straddling the water
 * - Arched Hopea wood deck matching queryHoiAnBridgeSurface 1:1
 * - Crimson lacquered colonnade, wooden lattice railings & warm hanging silk lanterns
 * - Multi-tiered curved Yin-Yang (ngói âm dương) tiled pagoda roof with upturned ridge horns
 * - Protruding central Bắc Đế Trấn Vũ shrine jutting over the canal with tiered ceramic-crested roof
 * - Golden "LAI VIỄN KIỀU" plaques & Guardian Dog & Monkey statues flanking the portals!
 */
function buildChuaCauBridge(
  stoneMat: THREE.MeshStandardMaterial,
  bridgePlasterMat: THREE.MeshStandardMaterial,
  woodDeckMat: THREE.MeshStandardMaterial,
  crimsonMat: THREE.MeshStandardMaterial,
  darkWoodMat: THREE.MeshStandardMaterial,
  roofTileMat: THREE.MeshStandardMaterial,
  ceramicTrimMat: THREE.MeshStandardMaterial,
  lanternGlowMat: THREE.MeshStandardMaterial,
  signMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const bridge = new THREE.Group();

  // 1. Iconic White-and-Ochre Arched Stone Canal Piers & Masonry Spandrel Vaults straddling Hoài River!
  // Strictly seated below (deckY - 0.14) so ZERO stonework ever pokes through the bridge walkway or stairs!
  const pierZs = [-19.8, -17.6, -15.4];
  for (let p = 0; p < pierZs.length; p++) {
    const pz = pierZs[p];
    const deckY = queryHoiAnBridgeSurface(0, pz).deckY;
    const pierTopY = deckY - 0.16;
    const pierBottomY = -1.9;
    const totalH = Math.max(1.2, pierTopY - pierBottomY);

    // Lower mossy stone water plinth
    const stoneBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(5.65, 1.15, 1.12)),
      stoneMat
    );
    stoneBase.position.set(0, -1.32, pz);
    stoneBase.receiveShadow = true;
    bridge.add(stoneBase);

    // Upper limewashed white-ochre masonry pier body rising cleanly to underside of timber arch girder
    const masonryPier = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(5.32, totalH, 0.92)),
      bridgePlasterMat
    );
    masonryPier.position.set(0, pierBottomY + totalH * 0.5, pz);
    masonryPier.castShadow = true;
    masonryPier.receiveShadow = true;
    bridge.add(masonryPier);

    // Rounded water-cutwater nosings flush with pier top on West & East canal faces
    for (const side of [-1, 1]) {
      const nosing = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.42, 0.48, totalH - 0.08, 10)),
        bridgePlasterMat
      );
      nosing.position.set(side * 2.66, pierBottomY + (totalH - 0.08) * 0.5, pz);
      bridge.add(nosing);
    }
  }

  // Semicircular limewashed masonry arch spandrels bridging cleanly beneath the deck between piers!
  const archZones = [-21.4, -19.8, -17.6, -15.4, -13.8];
  for (const side of [-1, 1]) {
    for (let i = 0; i < archZones.length - 1; i++) {
      const zA = archZones[i];
      const zB = archZones[i + 1];
      const zMid = (zA + zB) * 0.5;
      const span = zB - zA;
      const deckMid = queryHoiAnBridgeSurface(0, zMid).deckY;
      const archSegs = 7;
      const archR = span * 0.44;
      for (let a = 0; a < archSegs; a++) {
        const ang = (a / (archSegs - 1)) * Math.PI;
        const az = zMid - Math.cos(ang) * archR;
        const ay = deckMid - 0.88 + Math.sin(ang) * 0.56;
        const voussoir = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.38, 0.24, 0.36)),
          bridgePlasterMat
        );
        voussoir.position.set(side * 2.52, ay, az);
        voussoir.rotation.x = ang - Math.PI / 2;
        bridge.add(voussoir);
      }
      const spandrel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.34, 0.28, span)),
        bridgePlasterMat
      );
      spandrel.position.set(side * 2.52, deckMid - 0.24, zMid);
      bridge.add(spandrel);
    }
  }

  // 2. Arched walkable Hopea hardwood deck spanning z in [-23.0, -12.2] (matches queryHoiAnBridgeSurface 1:1!)
  // NOTE: Upright +Y winding (a, a+2, a+1, a+1, a+2, a+3) + underside soffit so deck NEVER backface-culls!
  const SEGS = 22;
  const deckVerts: number[] = [];
  const deckUvs: number[] = [];
  const deckIdx: number[] = [];
  const hw = 2.42;
  for (let i = 0; i <= SEGS; i++) {
    const z = -23.0 + (i / SEGS) * (-12.2 - -23.0);
    const q = queryHoiAnBridgeSurface(0, z);
    const y = q.deckY + 0.04;
    deckVerts.push(-hw, y, z, hw, y, z);
    deckUvs.push(0, (i / SEGS) * 6, 1, (i / SEGS) * 6);
    if (i < SEGS) {
      const a = i * 2;
      deckIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const deckGeo = trackGeo(new THREE.BufferGeometry());
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();
  const deckMesh = new THREE.Mesh(deckGeo, woodDeckMat);
  deckMesh.receiveShadow = true;
  bridge.add(deckMesh);

  // Curved crimson timber arch beams framing deck sides
  for (const side of [-1, 1]) {
    const girderVerts: number[] = [];
    const girderIdx: number[] = [];
    for (let i = 0; i <= SEGS; i++) {
      const z = -23.0 + (i / SEGS) * 10.8;
      const y = queryHoiAnBridgeSurface(0, z).deckY;
      girderVerts.push(side * 2.58, y + 0.14, z, side * 2.58, y - 0.34, z);
      if (i < SEGS) {
        const a = i * 2;
        girderIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const gg = trackGeo(new THREE.BufferGeometry());
    gg.setAttribute('position', new THREE.Float32BufferAttribute(girderVerts, 3));
    gg.setIndex(girderIdx);
    gg.computeVertexNormals();
    bridge.add(new THREE.Mesh(gg, crimsonMat));
  }

  // 3. Crimson lacquered pillars, lower wainscot panels, vertical turned-spindle lattice railings & crossbeams!
  const pillarZs = [-22.4, -20.5, -18.6, -16.6, -14.7, -12.8];
  const pillarGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.17, 3.05, 8));
  const spindleGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.72, 6));
  for (const pz of pillarZs) {
    const py = queryHoiAnBridgeSurface(0, pz).deckY;
    for (const side of [-1, 1]) {
      const pil = new THREE.Mesh(pillarGeo, crimsonMat);
      pil.position.set(side * 2.5, py + 1.52, pz);
      pil.castShadow = true;
      bridge.add(pil);
    }
    // Overhead carved crossbeam + bracket corbels
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.45, 0.24, 0.26)), darkWoodMat);
    beam.position.set(0, py + 3.02, pz);
    bridge.add(beam);
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < pillarZs.length - 1; i++) {
      const zMid = (pillarZs[i] + pillarZs[i + 1]) / 2;
      const len = pillarZs[i + 1] - pillarZs[i];
      const py = queryHoiAnBridgeSurface(0, zMid).deckY;
      // Solid crimson lower rail panel
      const lowerWall = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.24, 0.62, len)),
        crimsonMat
      );
      lowerWall.position.set(side * 2.52, py + 0.34, zMid);
      bridge.add(lowerWall);
      // Handrail cap + turned wooden spindles along viewing openings (iconic Chùa Cầu detail!)
      const handrail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.28, 0.12, len)),
        darkWoodMat
      );
      handrail.position.set(side * 2.52, py + 1.28, zMid);
      bridge.add(handrail);
      for (let s = -2; s <= 2; s++) {
        const sp = new THREE.Mesh(spindleGeo, crimsonMat);
        sp.position.set(side * 2.52, py + 0.94, zMid + s * (len * 0.18));
        bridge.add(sp);
      }
      // Carved upper wooden frieze beneath roof eaves
      const frieze = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.22, 0.42, len)),
        darkWoodMat
      );
      frieze.position.set(side * 2.52, py + 2.74, zMid);
      bridge.add(frieze);
    }
  }

  // 4. Gracefully Arched Yin-Yang (Ngói Âm Dương) Pagoda Roof with Swept Curved Eaves!
  const roofVerts: number[] = [];
  const roofUvs: number[] = [];
  const roofIdx: number[] = [];
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS;
    const z = -23.45 + t * 11.7;
    const clampedZ = Math.max(-23.0, Math.min(-12.2, z));
    const py = queryHoiAnBridgeSurface(0, clampedZ).deckY;
    // Slight graceful flare upward at portal ends like real Vietnamese temple roofs
    const endFlare = Math.pow(Math.abs(t - 0.5) * 2, 3) * 0.24;
    const ridgeY = py + 4.55 + endFlare;
    const midY = py + 3.52 + endFlare * 0.6;
    const eaveY = py + 2.92 + endFlare * 0.8;
    const midX = 1.95;
    const eaveX = 3.75; // Wide dramatic sweeping tiled pagoda eaves!
    // 5 cross-section vertices for authentic concave Vietnamese roof curvature!
    roofVerts.push(
      -eaveX, eaveY, z,
      -midX, midY, z,
      0, ridgeY, z,
      midX, midY, z,
      eaveX, eaveY, z
    );
    roofUvs.push(
      0, t * 4.5,
      0.25, t * 4.5,
      0.5, t * 4.5,
      0.75, t * 4.5,
      1, t * 4.5
    );
    if (i < SEGS) {
      const r0 = i * 5;
      const r1 = (i + 1) * 5;
      for (let s = 0; s < 4; s++) {
        const a = r0 + s;
        const b = r0 + s + 1;
        const c = r1 + s;
        const d = r1 + s + 1;
        roofIdx.push(a, b, c, b, d, c);
        roofIdx.push(a, c, b, b, c, d);
      }
    }
  }
  const roofGeo = trackGeo(new THREE.BufferGeometry());
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofVerts, 3));
  roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roofUvs, 2));
  roofGeo.setIndex(roofIdx);
  roofGeo.computeVertexNormals();
  const roofMesh = new THREE.Mesh(roofGeo, roofTileMat);
  roofMesh.castShadow = true;
  bridge.add(roofMesh);

  // Iconic white-ceramic Yin-Yang ridge beam & upturned dragon-tail eave horns at all 4 corners!
  for (let i = 0; i < SEGS; i++) {
    const z = -23.2 + ((i + 0.5) / SEGS) * 11.2;
    const clampedZ = Math.max(-23.0, Math.min(-12.2, z));
    const py = queryHoiAnBridgeSurface(0, clampedZ).deckY;
    const seg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.32, 0.64)), ceramicTrimMat);
    seg.position.set(0, py + 4.66, z);
    bridge.add(seg);
  }
  for (const ez of [-23.38, -11.82]) {
    const ey = queryHoiAnBridgeSurface(0, Math.max(-23.0, Math.min(-12.2, ez))).deckY;
    for (const side of [-1, 1]) {
      // Upturned ceramic dragon-tail eave ornament seated flush atop the curved corner roof edge (no underside poke-through)
      const horn = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.1, 0.3, 5)), ceramicTrimMat);
      horn.position.set(side * 3.68, ey + 3.24, ez);
      horn.rotation.z = -side * 0.35;
      bridge.add(horn);
    }
  }

  // 5. Iconic Protruding Central Pagoda Shrine (Chùa Bắc Đế Trấn Vũ) jutting out on the East side
  // plus tiered central roof crest atop the apex — THE unmistakable silhouette of Chùa Cầu!
  const apexY = queryHoiAnBridgeSurface(0, -17.6).deckY;
  // Protruding side temple annex jutting over the canal on the East (+X) side of the bridge
  const shrineAnnex = new THREE.Group();
  shrineAnnex.position.set(3.25, apexY, -17.6);
  const annexPier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 2.9, 3.6)), bridgePlasterMat);
  annexPier.position.set(0.3, -1.35, 0);
  const annexBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 2.75, 3.4)), crimsonMat);
  annexBody.position.set(0.25, 1.4, 0);
  const annexRoofLower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.24, 4.4)), roofTileMat);
  annexRoofLower.position.set(0.45, 2.9, 0);
  annexRoofLower.rotation.z = -0.32;
  const annexRoofUpper = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.5, 1.35, 4)), roofTileMat);
  annexRoofUpper.rotation.y = Math.PI / 4;
  annexRoofUpper.position.set(0.35, 3.72, 0);
  const annexFinial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.28, 0)), ceramicTrimMat);
  annexFinial.position.set(0.35, 4.5, 0);
  shrineAnnex.add(annexPier, annexBody, annexRoofLower, annexRoofUpper, annexFinial);
  bridge.add(shrineAnnex);

  // Ornate central two-tier pagoda pavilion crest right atop the bridge ridge!
  const crestBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.15, 0.85, 3.4)), crimsonMat);
  crestBase.position.set(0, apexY + 4.88, -17.6);
  const crestEave = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.85, 1.15, 4)), roofTileMat);
  crestEave.rotation.y = Math.PI / 4;
  crestEave.position.set(0, apexY + 5.65, -17.6);
  const crestUpperRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.95, 1.12, 4)), roofTileMat);
  crestUpperRoof.rotation.y = Math.PI / 4;
  crestUpperRoof.position.set(0, apexY + 6.42, -17.6);
  const crestFinial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.36, 0)), ceramicTrimMat);
  crestFinial.position.set(0, apexY + 7.12, -17.6);
  bridge.add(crestBase, crestEave, crestUpperRoof, crestFinial);

  // Iconic "LAI VIỄN KIỀU" horizontal golden-on-crimson signboard plaques above South & North portals!
  const signGeo = trackGeo(new THREE.BoxGeometry(2.95, 0.88, 0.16));
  const southSign = new THREE.Mesh(signGeo, signMat);
  southSign.position.set(0, 3.16, -12.32);
  bridge.add(southSign);
  const northSign = new THREE.Mesh(signGeo, signMat);
  northSign.position.set(0, 3.16, -22.88);
  northSign.rotation.y = Math.PI;
  bridge.add(northSign);

  // Hanging warm crimson silk lanterns inside Chùa Cầu!
  for (const lz of [-21.0, -19.2, -17.6, -16.0, -14.2]) {
    const ly = queryHoiAnBridgeSurface(0, lz).deckY;
    const lantern = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 10, 8)), lanternGlowMat);
    lantern.scale.set(1.0, 1.25, 1.0);
    lantern.position.set(0, ly + 2.72, lz);
    bridge.add(lantern);
  }

  // 6. Iconic Guardian Dog (West (-4.25, -11.6)) & Guardian Monkey (East (+4.25, -11.6)) Statues!
  // Spaced cleanly outside Chùa Cầu SW/SE corners (0.98m walkable passage) so players never wedge against the pillars.
  for (const [gx, isMonkey] of [
    [-4.25, false],
    [4.25, true],
  ] as const) {
    const statGroup = new THREE.Group();
    statGroup.position.set(gx, 0, -11.6);
    const pedestal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.92, 1.12)), stoneMat);
    pedestal.position.y = 0.46;
    pedestal.castShadow = true;
    const body = new THREE.Mesh(
      trackGeo(new THREE.DodecahedronGeometry(0.38, 1)),
      ceramicTrimMat
    );
    body.scale.set(0.85, 1.28, 0.92);
    body.position.y = 1.32;
    const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 8, 6)), ceramicTrimMat);
    head.position.set(0, 1.85, 0.08);
    if (!isMonkey) {
      const snout = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.24)), ceramicTrimMat);
      snout.position.set(0, 1.8, 0.28);
      statGroup.add(snout);
    } else {
      const peach = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 7, 5)), lanternGlowMat);
      peach.position.set(0, 1.48, 0.32);
      statGroup.add(peach);
    }
    statGroup.add(pedestal, body, head);
    bridge.add(statGroup);
  }

  return bridge;
}

/**
 * Builds an authentic Hoi An Mustard-Yellow Tube Shophouse (Nhà Ống) faithfully matching UNESCO Old Town:
 * - Sun-weathered mustard-yellow limewash facade with recessed dark teak folding shopfront doors
 * - Authentic stepped brick firewall gables (tường hồi đầu đốc — 3 stepped tiers capped with clay tiles!)
 * - Dark weathered timber louvered shutter windows & wooden 2nd-floor balcony + merchant signboard
 * - Hanging silk lanterns beneath lower veranda eaves
 * - Delicate organic leafy cascading crimson-magenta Bougainvillea vines (zero giant pink spheres!)
 */
function buildHoiAnShophouse(
  width: number,
  depth: number,
  height: number,
  plasterMat: THREE.MeshStandardMaterial,
  roofMat: THREE.MeshStandardMaterial,
  darkWoodMat: THREE.MeshStandardMaterial,
  shutterMat: THREE.MeshStandardMaterial,
  glowMat: THREE.MeshStandardMaterial,
  bougainvilleaMat: THREE.MeshStandardMaterial,
  leafMat: THREE.MeshStandardMaterial,
  shopSignMat: THREE.MeshStandardMaterial,
  hasBougainvillea: boolean,
  seed: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const house = new THREE.Group();

  // One-storey variant for the moon notch: nothing above 3 m.
  if (height < 3) {
    const part = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z);
      house.add(m);
      return m;
    };
    part(width, height, depth, plasterMat, 0, height / 2, 0).receiveShadow = true;
    for (const bx of [-width / 4, width / 4]) {
      part(width * 0.34, 2.2, 0.22, darkWoodMat, bx, 1.1, depth / 2 + 0.06);
      part(width * 0.26, 1.9, 0.14, glowMat, bx, 1, depth / 2 + 0.12);
    }
    for (const s of [-1, 1]) {
      part(width, 0.22, depth * 0.62, roofMat, 0, 2.65, s * depth * 0.26).rotation.x = s * 0.12;
    }
    return house;
  }

  // Main mustard-yellow limewash masonry block
  const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width, height, depth)), plasterMat);
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  house.add(body);

  // Subtle dark timber cornice molding strip separating ground & 2nd floor
  const cornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.14, 0.2, depth + 0.12)), darkWoodMat);
  cornice.position.set(0, 3.28, 0);
  house.add(cornice);

  // Ground-floor recessed dark teak shophouse storefront, louvered shutters & warm glowing interior
  const bays = Math.max(2, Math.round(width / 3.8));
  const bayW = (width - 1.2) / bays;
  for (let b = 0; b < bays; b++) {
    const bx = -width / 2 + 0.6 + (b + 0.5) * bayW;
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bayW * 0.8, 2.75, 0.22)), darkWoodMat);
    frame.position.set(bx, 1.38, depth / 2 + 0.06);
    house.add(frame);

    const interior = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bayW * 0.62, 2.34, 0.14)), glowMat);
    interior.position.set(bx, 1.25, depth / 2 + 0.12);
    house.add(interior);

    // Folding teak accordion door leaves flanking each storefront bay
    for (const s of [-1, 1]) {
      const doorLeaf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 2.45, 0.18)), darkWoodMat);
      doorLeaf.position.set(bx + s * (bayW * 0.34), 1.25, depth / 2 + 0.18);
      house.add(doorLeaf);
    }

    // Traditional round carved wooden "mắt cửa" (Door Eyes) twin medallions above doorway!
    const eyeGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 8));
    eyeGeo.rotateX(Math.PI / 2);
    for (const ex of [-0.38, 0.38]) {
      const eye = new THREE.Mesh(eyeGeo, darkWoodMat);
      eye.position.set(bx + ex, 2.96, depth / 2 + 0.12);
      house.add(eye);
    }

    // Second-floor shuttered teak windows (authentic dark espresso / heritage teal louvered shutters!)
    if (height >= 5.6) {
      const winFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.38, 1.62, 0.16)), darkWoodMat);
      winFrame.position.set(bx, height - 1.55, depth / 2 + 0.06);
      house.add(winFrame);
      // Left & right open louvered shutter wings
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 1.52, 0.1)), shutterMat);
        wing.position.set(bx + s * 0.72, height - 1.55, depth / 2 + 0.16);
        wing.rotation.y = -s * 0.35;
        house.add(wing);
      }
      const winGlow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 1.22, 0.12)), glowMat);
      winGlow.position.set(bx, height - 1.55, depth / 2 + 0.1);
      house.add(winGlow);
    }
  }

  // Carved timber upper balcony & vertical spindle balustrade running across the facade
  if (height >= 5.6) {
    const balcFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.5, 0.18, 1.08)), darkWoodMat);
    balcFloor.position.set(0, 3.45, depth / 2 + 0.5);
    const balcTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.5, 0.12, 0.14)), darkWoodMat);
    balcTop.position.set(0, 4.22, depth / 2 + 0.96);
    house.add(balcFloor, balcTop);

    const railPosts = Math.max(5, Math.round(width * 1.1));
    const postGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.74, 0.08));
    for (let r = 0; r <= railPosts; r++) {
      const rx = -(width - 0.7) / 2 + (r / railPosts) * (width - 0.7);
      const rp = new THREE.Mesh(postGeo, darkWoodMat);
      rp.position.set(rx, 3.85, depth / 2 + 0.96);
      house.add(rp);
    }

    // Authentic Vietnamese wooden merchant signboard hung under balcony!
    const sign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.35, 0.72, 0.1)), shopSignMat);
    sign.position.set(0, 3.55, depth / 2 + 1.06);
    house.add(sign);
  }

  // Lower veranda rain-awning tiled canopy + warm hanging veranda lanterns!
  const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.4, 0.16, 1.65)), roofMat);
  awning.position.set(0, 3.16, depth / 2 + 0.78);
  awning.rotation.x = 0.24;
  house.add(awning);
  for (let l = -1; l <= 1; l += 2) {
    const eavesLan = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 8, 6)), glowMat);
    eavesLan.scale.set(0.95, 1.25, 0.95);
    eavesLan.position.set(l * (width * 0.28), 2.75, depth / 2 + 1.18);
    house.add(eavesLan);
  }

  // Pitched Yin-Yang (ngói âm dương) terracotta tiled main roof
  const roofH = 2.15;
  const frontSlope = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 0.75, 0.22, depth * 0.68)),
    roofMat
  );
  frontSlope.position.set(0, height + roofH * 0.45, depth * 0.24);
  frontSlope.rotation.x = 0.39;
  frontSlope.castShadow = true;
  const backSlope = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 0.75, 0.22, depth * 0.68)),
    roofMat
  );
  backSlope.position.set(0, height + roofH * 0.45, -depth * 0.24);
  backSlope.rotation.x = -0.39;
  house.add(frontSlope, backSlope);

  // Iconic 3-tier STEPPED Hoi An Firewall Gables (Tường Hồi Đầu Đốc) capped with dark clay coping tiles!
  for (const side of [-1, 1]) {
    const gx = side * (width / 2 - 0.12);
    const tierSpecs: Array<[number, number, number]> = [
      [depth * 0.94, 0.92, height + 0.46],
      [depth * 0.62, 0.88, height + 1.32],
      [depth * 0.32, 0.76, height + 2.08],
    ];
    for (const [tz, th, ty] of tierSpecs) {
      const stepWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, th, tz)), plasterMat);
      stepWall.position.set(gx, ty, 0);
      house.add(stepWall);
      const tileCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.14, tz + 0.14)), roofMat);
      tileCap.position.set(gx, ty + th * 0.5 + 0.05, 0);
      house.add(tileCap);
    }
  }

  // Delicate, naturalistic cascading leafy Bougainvillea vines (small organic foliage + magenta blossom clusters!)
  if (hasBougainvillea) {
    const leafGeo = trackGeo(new THREE.DodecahedronGeometry(0.28, 0));
    const floretGeo = trackGeo(new THREE.DodecahedronGeometry(0.18, 0));
    const vineSpan = width * 0.44;
    const vineCenterX = (hash2(seed, 4.1) - 0.5) * width * 0.34;
    // Twisting woody stem climbing corner/balcony
    const stem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.08, 4.4, 5)),
      darkWoodMat
    );
    stem.position.set(vineCenterX - vineSpan * 0.38, 2.2, depth / 2 + 0.22);
    stem.rotation.z = -0.08;
    house.add(stem);

    for (let i = 0; i < 18; i++) {
      const u = i / 17;
      const vx = vineCenterX - vineSpan * 0.45 + u * vineSpan + (hash2(seed + i, 2.1) - 0.5) * 0.5;
      const drapeY =
        3.95 -
        Math.sin(u * Math.PI) * 0.95 -
        hash2(seed + i, 3.7) * 0.85 +
        (u > 0.75 ? -0.6 : 0.25);
      const vz = depth / 2 + 0.88 + (hash2(seed + i, 6.2) - 0.3) * 0.35;

      // Dense green leaf backing sprig
      const leafSprig = new THREE.Mesh(leafGeo, leafMat);
      leafSprig.position.set(vx, drapeY, vz - 0.08);
      leafSprig.scale.set(
        0.95 + hash2(i, 1.1) * 0.65,
        0.72 + hash2(i, 2.3) * 0.5,
        0.55
      );
      leafSprig.rotation.set(hash2(i, 4.2), hash2(i, 5.4), hash2(i, 6.8));
      house.add(leafSprig);

      // Delicate clustered crimson-magenta Bougainvillea blossoms sitting atop the leaves
      if (i % 3 !== 0) {
        const b1 = new THREE.Mesh(floretGeo, bougainvilleaMat);
        b1.position.set(vx + 0.12, drapeY + 0.14, vz + 0.1);
        b1.scale.set(1.15, 0.85, 0.65);
        const b2 = new THREE.Mesh(floretGeo, bougainvilleaMat);
        b2.position.set(vx - 0.14, drapeY - 0.06, vz + 0.08);
        b2.scale.set(0.95, 0.75, 0.6);
        house.add(b1, b2);
      }
    }
  }

  return house;
}

/**
 * Builds a traditional wooden Hoi An river sampan (thuyền) with curved prow, woven bamboo hood & glowing bow lantern!
 */
function buildHoiAnSampan(
  woodMat: THREE.MeshStandardMaterial,
  canopyMat: THREE.MeshStandardMaterial,
  glowMat: THREE.MeshStandardMaterial,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const boat = new THREE.Group();
  const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.38, 0.48, 4.4)), woodMat);
  hull.position.y = 0.18;
  hull.castShadow = true;
  const prow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.76, 1.4, 4)), woodMat);
  prow.rotation.x = -Math.PI / 2;
  prow.rotation.y = Math.PI / 4;
  prow.position.set(0, 0.3, -2.84);
  const stern = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.76, 1.3, 4)), woodMat);
  stern.rotation.x = Math.PI / 2;
  stern.rotation.y = Math.PI / 4;
  stern.position.set(0, 0.3, 2.78);
  const hood = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.74, 0.74, 1.95, 8, 1, true, 0, Math.PI)),
    canopyMat
  );
  hood.rotation.z = Math.PI / 2;
  hood.rotation.y = Math.PI / 2;
  hood.position.set(0, 0.44, 0.15);
  const bowPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.04, 1.2, 5)), woodMat);
  bowPole.position.set(0, 0.9, -2.58);
  bowPole.rotation.x = -0.32;
  const bowLantern = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 8, 6)), glowMat);
  bowLantern.position.set(0, 1.35, -2.86);
  boat.add(hull, prow, stern, hood, bowPole, bowLantern);
  return boat;
}

/**
 * Builds the complete walkable & swimmable Phố Cổ Hội An (Quảng Nam) heritage quarter,
 * modeled after real UNESCO Old Town Chùa Cầu & Bạch Đằng Quay photography.
 */
export function buildHoiAnMap(res: VietnamMapSharedResources): VietnamMapHandle {
  const {
    stoneTex,
    woodGrainTex,
    yinYangRoofTex,
    hoiAnPlasterTex,
    hopeaPlankTex,
    trackGeo,
    trackMat,
    trackTex,
    isSoftwareGl,
    softSmokeTex,
    quality = 'normal',
  } = res;
  const isLow = quality === 'low';
  const group = new THREE.Group();
  // 'high': one shared additive glow material for lanterns (cheap; no post-processing).
  const lanternGlowMat =
    quality === 'high' && !isSoftwareGl
      ? trackMat(
          new THREE.PointsMaterial({
            map: softSmokeTex,
            size: 3,
            color: 0xffb04a,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        )
      : null;

  // Calibrated real-world Hội An materials (weathered marigold-ochre limewash & UNESCO granite flagstones!)
  const flagstoneTex = trackTex(createHoiAnFlagstoneTexture());
  const flagstoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8cfc0,
      map: flagstoneTex,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const ochrePlasterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe3ae45,
      map: hoiAnPlasterTex,
      roughness: 0.85,
    })
  );
  // Iconic weathered warm cream-white masonry plaster for Chùa Cầu's arched canal piers!
  const bridgePlasterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xece3ce,
      map: hoiAnPlasterTex,
      roughness: 0.9,
    })
  );
  const roofTileMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa65336,
      map: yinYangRoofTex,
      roughness: 0.86,
      side: THREE.DoubleSide,
    })
  );
  const darkTeakMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4c2d1b,
      map: woodGrainTex,
      roughness: 0.7,
    })
  );
  const shutterTealMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c6664,
      map: woodGrainTex,
      roughness: 0.72,
    })
  );
  const crimsonLacquerMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x99221a,
      roughness: 0.55,
      clearcoat: 0.7,
    })
  );
  const hopeaDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc48f54,
      map: hopeaPlankTex,
      roughness: 0.72,
      side: THREE.DoubleSide,
    })
  );
  const stoneCurbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa8a092,
      map: stoneTex,
      roughness: 0.89,
    })
  );
  const ceramicTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4eee0,
      roughness: 0.52,
      metalness: 0.08,
    })
  );
  const bougainvilleaMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd91e6b,
      emissive: 0x2b0516,
      emissiveIntensity: 0.1,
      roughness: 0.72,
      flatShading: true,
    })
  );
  const leafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f6e33,
      roughness: 0.84,
      flatShading: true,
    })
  );
  const bambooMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc29e5e,
      roughness: 0.88,
      side: THREE.DoubleSide,
    })
  );
  const shopGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3a1a,
      emissive: 0xff9429,
      emissiveIntensity: 0.45,
      roughness: 0.48,
    })
  );
  const signTex = trackTex(createLaiVienKieuSignTexture());
  const signMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.42,
      metalness: 0.22,
    })
  );
  const shopSignMats = [
    createShopSignTexture('PHỐ CỔ TRÀ', '#4a1814', '#f4cc5c'),
    createShopSignTexture('LỤA HỘI AN', '#223836', '#f2d379'),
    createShopSignTexture('ĐÈN LỒNG', '#541b16', '#ffd262'),
    createShopSignTexture('GỐM THANH HÀ', '#3b2618', '#f0ca6a'),
  ].map((tex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: trackTex(tex),
        roughness: 0.55,
      })
    )
  );

  // =========================================================================
  // 0. AUTHENTIC UNESCO ANCIENT TOWN STONE-PAVED QUAY & PLAZA (NO MUDDY DIRT!)
  // =========================================================================
  // South Bạch Đằng Quay & Campfire Square aligned flush with South stone curb (z in [-13.44, +33.36])
  const southQuayGeo = trackGeo(new THREE.PlaneGeometry(56, 46.8));
  southQuayGeo.rotateX(-Math.PI / 2);
  const southQuay = new THREE.Mesh(southQuayGeo, flagstoneMat);
  southQuay.position.set(0.5, 0.03, 9.96);
  southQuay.receiveShadow = true;
  group.add(southQuay);

  // North Riverside Promenade aligned flush with North stone curb (z in [-29.36, -21.76])
  const northQuayGeo = trackGeo(new THREE.PlaneGeometry(54, 7.6));
  northQuayGeo.rotateX(-Math.PI / 2);
  const northQuay = new THREE.Mesh(northQuayGeo, flagstoneMat);
  northQuay.position.set(0.5, 0.03, -25.56);
  northQuay.receiveShadow = true;
  group.add(northQuay);

  // =========================================================================
  // 1. SWIMMABLE ANIMATED HOÀI RIVER CANAL WITH GOLDEN LANTERN REFLECTIONS!
  // =========================================================================
  const hoaiWaterMat = trackMat(
    createAnimatedWaterShaderMaterial({
      shallowColor: 0x1d7c7e,
      deepColor: 0x092c3a,
      skyReflectColor: 0xf4cfa0,
      skyZenithColor: 0x3b72a8,
      sunColor: 0xffd278,
      opacity: 0.94,
      waveScale: 0.45,
      waveSpeed: 0.85,
      waveHeight: 0.032,
    })
  );
  hoaiWaterMat.uniforms.uFogDensity.value = 0.0028;
  // Tightly confined between the South & North stone canal curbs so water NEVER bleeds onto bridge approaches!
  const canalGeo = trackGeo(new THREE.PlaneGeometry(180, HOI_AN_CANAL.halfWidth * 2 + 0.3, 52, 10));
  canalGeo.rotateX(-Math.PI / 2);
  const canalMesh = new THREE.Mesh(canalGeo, hoaiWaterMat);
  canalMesh.position.set(0, HOI_AN_CANAL.waterY, HOI_AN_CANAL.centerZ);
  group.add(canalMesh);

  // Graceful leaning coconut palms framing the Hoài River embankments outside walkable lanes!
  const riverPalms: Array<[number, number, number, number]> = [
    [-25.5, -13.0, 9.5, 0.3],
    [26.5, -13.2, 10.2, 2.8],
    [-26.0, -22.8, 10.8, -0.5],
    [27.5, -22.5, 9.8, -2.5],
    [-11.5, -29.5, 11.2, 0.9],
    [15.5, -29.8, 10.4, 2.2],
  ];
  for (let i = 0; i < riverPalms.length; i++) {
    const [px, pz, ph, leanAng] = riverPalms[i];
    const palm = res.foliage.createPalmTree({
      height: ph,
      lean: 1.5,
      leanAngle: leanAng,
      frondCount: 11,
      seed: i + 81.3,
    });
    palm.position.set(px, -0.15, pz);
    group.add(palm);
  }

  // Low climbable carved stone canal embankment curbs (exact match to buildHoiAnObstacles topY = 0.22m!)
  const curbSegments: Array<[number, number, number]> = [
    [-19.2, -13.8, 33.0],
    [9.2, -13.8, 13.2],
    [28.5, -13.8, 16.6],
    [-19.2, -21.4, 33.0],
    [9.2, -21.4, 13.2],
    [28.5, -21.4, 16.6],
  ];
  for (const [cx, cz, len] of curbSegments) {
    const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 0.74, 0.72)), stoneCurbMat);
    curb.position.set(cx, -0.15, cz);
    curb.receiveShadow = true;
    curb.castShadow = true;
    group.add(curb);
  }

  // =========================================================================
  // 2. ICONIC CHÙA CẦU (LAI VIỄN KIỀU) + EAST TIMBER FOOTBRIDGE
  // =========================================================================
  const chuaCau = buildChuaCauBridge(
    stoneCurbMat,
    bridgePlasterMat,
    hopeaDeckMat,
    crimsonLacquerMat,
    darkTeakMat,
    roofTileMat,
    ceramicTrimMat,
    shopGlowMat,
    signMat,
    trackGeo
  );
  group.add(chuaCau);

  // East Wooden Footbridge at x = +18.0, z in [-22.4, -12.8] (matches queryHoiAnBridgeSurface & obstacles!)
  // Upright +Y face winding + supporting side timber arch girders & river pilings so it reads solidly above Hoài River!
  const eastBridge = new THREE.Group();
  const EB_SEGS = 14;
  const ebVerts: number[] = [];
  const ebUvs: number[] = [];
  const ebIdx: number[] = [];
  for (let i = 0; i <= EB_SEGS; i++) {
    const z = -22.4 + (i / EB_SEGS) * 9.6;
    const y = queryHoiAnBridgeSurface(18.0, z).deckY + 0.04;
    ebVerts.push(16.08, y, z, 19.92, y, z);
    ebUvs.push(0, (i / EB_SEGS) * 5, 1, (i / EB_SEGS) * 5);
    if (i < EB_SEGS) {
      const a = i * 2;
      ebIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const ebGeo = trackGeo(new THREE.BufferGeometry());
  ebGeo.setAttribute('position', new THREE.Float32BufferAttribute(ebVerts, 3));
  ebGeo.setAttribute('uv', new THREE.Float32BufferAttribute(ebUvs, 2));
  ebGeo.setIndex(ebIdx);
  ebGeo.computeVertexNormals();
  const ebDeckMesh = new THREE.Mesh(ebGeo, hopeaDeckMat);
  ebDeckMesh.receiveShadow = true;
  eastBridge.add(ebDeckMesh);

  // Curved side teak girders + supporting timber river pilings beneath East Bridge
  for (const sideX of [15.98, 20.02]) {
    const gVerts: number[] = [];
    const gIdx: number[] = [];
    for (let i = 0; i <= EB_SEGS; i++) {
      const z = -22.4 + (i / EB_SEGS) * 9.6;
      const y = queryHoiAnBridgeSurface(18.0, z).deckY;
      gVerts.push(sideX, y + 0.08, z, sideX, y - 0.34, z);
      if (i < EB_SEGS) {
        const a = i * 2;
        gIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const gGeo = trackGeo(new THREE.BufferGeometry());
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gVerts, 3));
    gGeo.setIndex(gIdx);
    gGeo.computeVertexNormals();
    eastBridge.add(new THREE.Mesh(gGeo, darkTeakMat));

    // Curved handrails & crimson posts following the exact bridge arch curve!
    let prevPostY = 0;
    let prevPostZ = -22.0;
    for (let k = 0; k <= 5; k++) {
      const z = -22.0 + k * 1.76;
      const y = queryHoiAnBridgeSurface(18.0, z).deckY;
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 1.08, 0.18)), crimsonLacquerMat);
      post.position.set(sideX, y + 0.54, z);
      eastBridge.add(post);
      // Underwater timber piling supporting the bridge span over the canal
      if (k >= 1 && k <= 4) {
        const pile = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.13, 0.16, 2.6, 6)), darkTeakMat);
        pile.position.set(sideX, y - 1.35, z);
        eastBridge.add(pile);
      }
      if (k > 0) {
        const midZ = (prevPostZ + z) * 0.5;
        const midY = (prevPostY + y) * 0.5 + 1.05;
        const dz = z - prevPostZ;
        const dy = y - prevPostY;
        const segLen = Math.hypot(dz, dy) + 0.08;
        const railSeg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.14, segLen)), darkTeakMat);
        railSeg.position.set(sideX, midY, midZ);
        railSeg.rotation.x = -Math.atan2(dy, dz);
        eastBridge.add(railSeg);
      }
      prevPostY = y;
      prevPostZ = z;
    }
  }
  group.add(eastBridge);

  // =========================================================================
  // 3. EXPANDED MUSTARD-YELLOW TUBE SHOPHOUSES (NHÀ ỐNG) MATCHING OBSTACLES 1:1
  // =========================================================================
  const shophouses: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    rotY: number;
    warm: boolean;
    boug: boolean;
  }> = [
    // West heritage boulevard (x = -26.5, facing East +X -> rotY = +Math.PI/2)
    { x: -26.5, z: -5.5, w: 12.2, d: 6.6, h: 6.6, rotY: Math.PI / 2, warm: false, boug: true },
    { x: -26.5, z: 8.2, w: 12.2, d: 6.6, h: 7.2, rotY: Math.PI / 2, warm: true, boug: true },
    { x: -26.5, z: 21.5, w: 11.4, d: 6.6, h: 6.2, rotY: Math.PI / 2, warm: false, boug: false },
    // East heritage boulevard (x = +27.5, facing West -X -> rotY = -Math.PI/2)
    { x: 27.5, z: -4.8, w: 12.2, d: 6.6, h: 6.8, rotY: -Math.PI / 2, warm: true, boug: true },
    { x: 27.5, z: 9.2, w: 12.2, d: 6.6, h: 6.4, rotY: -Math.PI / 2, warm: false, boug: true },
    { x: 27.5, z: 22.0, w: 11.0, d: 6.6, h: 7.0, rotY: -Math.PI / 2, warm: true, boug: false },
    // South heritage plaza row (z = +26.8, facing North -Z -> rotY = Math.PI)
    { x: -13.5, z: 26.8, w: 14.6, d: 6.2, h: 6.8, rotY: Math.PI, warm: false, boug: true },
    { x: 13.5, z: 26.8, w: 14.6, d: 6.2, h: 6.5, rotY: Math.PI, warm: true, boug: true },
    // North riverside promenade shophouses across Hoài River (z = -31.2, facing South +Z -> rotY = 0)
    { x: -14.5, z: -31.2, w: 20.6, d: 6.2, h: 6.9, rotY: 0, warm: true, boug: true },
    // East of the bridge: one storey inside the moon notch (azimuth 4..16deg), two storeys beyond it.
    { x: 5.75, z: -31.2, w: 9.1, d: 6.2, h: 2.45, rotY: 0, warm: false, boug: false },
    { x: 17.05, z: -31.2, w: 13.5, d: 6.2, h: 7.2, rotY: 0, warm: false, boug: true },
  ];
  for (let i = 0; i < shophouses.length; i++) {
    const s = shophouses[i];
    const house = buildHoiAnShophouse(
      s.w,
      s.d,
      s.h,
      ochrePlasterMat,
      roofTileMat,
      darkTeakMat,
      s.warm ? darkTeakMat : shutterTealMat,
      shopGlowMat,
      bougainvilleaMat,
      leafMat,
      shopSignMats[i % shopSignMats.length],
      s.boug,
      i + 11.7,
      trackGeo
    );
    house.position.set(s.x, 0, s.z);
    house.rotation.y = s.rotY;
    group.add(house);
  }

  // Ornate Vietnamese Heritage Lantern Archway spanning the South Plaza entrance (x in [-5.8, +5.8], z = +26.8)
  const archGroup = new THREE.Group();
  archGroup.position.set(0, 0, 26.8);
  for (const ax of [-5.4, 5.4]) {
    const col = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 6.2, 0.92)), ochrePlasterMat);
    col.position.set(ax, 3.1, 0);
    archGroup.add(col);
  }
  const archBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 0.9, 0.85)), crimsonLacquerMat);
  archBeam.position.set(0, 5.85, 0);
  const archRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.4, 0.45, 2.2)), roofTileMat);
  archRoof.position.set(0, 6.55, 0);
  archGroup.add(archBeam, archRoof);
  group.add(archGroup);

  // =========================================================================
  // 4. JUMPABLE LANTERN MARKET STALLS & TERRACOTTA BONSAI PLANTERS
  // =========================================================================
  const stallSpecs: Array<[number, number, number]> = [
    [-14.8, 12.6, 0.5],
    [14.8, 12.8, -0.5],
    [-18.5, -6.2, 0],
    [19.2, -6.2, 0],
  ];
  for (const [sx, sz, rot] of stallSpecs) {
    const stall = new THREE.Group();
    stall.position.set(sx, 0, sz);
    stall.rotation.y = rot;
    const table = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.3, 0.94, 1.95)), darkTeakMat);
    table.position.y = 0.47;
    table.castShadow = true;
    table.receiveShadow = true;
    const cloth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.38, 0.12, 2.02)), crimsonLacquerMat);
    cloth.position.y = 0.92;
    stall.add(table, cloth);
    for (const px of [-1.52, 1.52]) {
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6)), darkTeakMat);
      post.position.set(px, 1.85, -0.82);
      stall.add(post);
    }
    const bar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 3.25, 6)), darkTeakMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 3.22, -0.82);
    stall.add(bar);
    for (let l = -1; l <= 1; l++) {
      const lan = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 8, 6)), shopGlowMat);
      lan.position.set(l * 0.95, 2.9, -0.82);
      stall.add(lan);
    }
    group.add(stall);
  }

  // Terracotta bonsai planters matching buildHoiAnObstacles exact coords!
  for (const [px, pz] of [
    [-12.6, -10.2],
    [10.4, -10.2],
  ] as const) {
    const pot = new THREE.Group();
    pot.position.set(px, 0, pz);
    const basin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.75, 0.56, 0.76, 10)), roofTileMat);
    basin.position.y = 0.38;
    const canopy = res.foliage.createOrganicCanopyCrown({
      radiusX: 0.75,
      radiusZ: 0.72,
      height: 0.65,
      clusters: 5,
      seed: px + pz,
    });
    canopy.position.y = 1.05;
    pot.add(basin, canopy);
    group.add(pot);
  }

  // Everything above is static; animated instances are added below.
  mergeStatic(group, trackGeo);

  // =========================================================================
  // 5. CITY OF SILK LANTERNS — HANDCRAFTED RIBBED SILK LANTERN CANOPY & WARM STREET GLOW!
  // =========================================================================
  const silkLanternTex = trackTex(createSilkLanternTexture());
  const lanternPalette = [0xe63946, 0xffb703, 0xfb8500, 0x2ec4b6, 0xd92678, 0xffd166];
  const lanternMats = lanternPalette.map((hex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: hex,
        map: silkLanternTex,
        emissive: hex,
        emissiveMap: silkLanternTex,
        emissiveIntensity: 0.85,
        roughness: 0.42,
      })
    )
  );
  const lanternGeo = trackGeo(new THREE.SphereGeometry(0.32, 12, 8));
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 6));
  const tasselGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.06, 0.24, 5));
  const cordMat = trackMat(new THREE.LineBasicMaterial({ color: 0x2b1d14 }));

  // Warm golden heritage street bounce lights illuminating Chùa Cầu & mustard-yellow facades at night!
  const chuaCauWarmLight = new THREE.PointLight(0xffb44c, 12.0, 34, 1.3);
  chuaCauWarmLight.position.set(0, 4.6, -15.5);
  group.add(chuaCauWarmLight);
  // Street lamps are faked: emissive lanterns plus a soft pool of light on the flagstones.
  const lightPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: softSmokeTex,
      color: 0xffaa44,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const lightPoolGeo = trackGeo(new THREE.PlaneGeometry(12, 12));
  lightPoolGeo.rotateX(-Math.PI / 2);
  const lightPools = new THREE.InstancedMesh(lightPoolGeo, lightPoolMat, 2);
  [-14, 14].forEach((x, i) => lightPools.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.06, 3.5)));

  const lanternGarlands: Array<{ a: THREE.Vector3; b: THREE.Vector3; count: number }> = [
    { a: new THREE.Vector3(-23, 6.45, -8.8), b: new THREE.Vector3(24, 6.45, -8.8), count: 14 },
    { a: new THREE.Vector3(-23, 6.2, 1.5), b: new THREE.Vector3(-6, 6.2, 1.5), count: 6 },
    { a: new THREE.Vector3(6, 6.2, 1.5), b: new THREE.Vector3(24, 6.2, 1.5), count: 6 },
    { a: new THREE.Vector3(-23, 6.1, 13.5), b: new THREE.Vector3(24, 6.1, 13.5), count: 14 },
    { a: new THREE.Vector3(-23, 6.0, 22.5), b: new THREE.Vector3(24, 6.0, 22.5), count: 12 },
    { a: new THREE.Vector3(-22, 6.35, -25.8), b: new THREE.Vector3(0.5, 6.35, -25.8), count: 7 },
    { a: new THREE.Vector3(10, 6.35, -25.8), b: new THREE.Vector3(23, 6.35, -25.8), count: 4 },
    { a: new THREE.Vector3(-22, 6.15, -12.5), b: new THREE.Vector3(-6, 6.15, 23.0), count: 11 },
    { a: new THREE.Vector3(23, 6.15, -12.5), b: new THREE.Vector3(6, 6.15, 23.0), count: 11 },
  ];

  const lanterns: Array<{ pos: THREE.Vector3; mat: number; scale: THREE.Vector3; phase: number }> = [];
  const cordPts: THREE.Vector3[] = [];
  let lanternSeed = 0;
  for (const gSpec of lanternGarlands) {
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 12; s++) {
      const u = s / 12;
      const p = new THREE.Vector3().lerpVectors(gSpec.a, gSpec.b, u);
      p.y -= Math.sin(u * Math.PI) * 0.92;
      pts.push(p);
    }
    for (let s = 1; s < pts.length; s++) cordPts.push(pts[s - 1], pts[s]);

    const actualCount = isLow ? Math.max(5, Math.round(gSpec.count * 0.5)) : isSoftwareGl ? Math.max(6, Math.round(gSpec.count * 0.72)) : gSpec.count;
    for (let i = 1; i < actualCount; i++) {
      const u = i / actualCount;
      const pos = new THREE.Vector3().lerpVectors(gSpec.a, gSpec.b, u);
      pos.y -= Math.sin(u * Math.PI) * 0.92;
      const shapeKind = lanternSeed % 3;
      lanterns.push({
        pos,
        mat: lanternSeed % lanternMats.length,
        scale: new THREE.Vector3(
          shapeKind === 0 ? 1.05 : 0.85,
          shapeKind === 1 ? 1.42 : 1.12,
          shapeKind === 0 ? 1.05 : 0.85
        ),
        phase: lanternSeed * 0.75,
      });
      lanternSeed++;
    }
  }
  group.add(new THREE.LineSegments(trackGeo(new THREE.BufferGeometry().setFromPoints(cordPts)), cordMat));

  // One InstancedMesh per silk colour, one for all caps, one for all tassels.
  const offset = (y: number, scale = new THREE.Vector3(1, 1, 1)) =>
    new THREE.Matrix4().makeTranslation(0, y, 0).scale(scale);
  const lanternParts: Array<{ mesh: THREE.InstancedMesh; index: number; lantern: number; local: THREE.Matrix4 }> = [];
  const addParts = (geo: THREE.BufferGeometry, mat: THREE.Material, items: Array<[number, THREE.Matrix4]>) => {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(([lantern, local], index) => lanternParts.push({ mesh, index, lantern, local }));
    group.add(mesh);
  };
  lanternMats.forEach((mat, c) =>
    addParts(
      lanternGeo,
      mat,
      lanterns.flatMap((l, i): Array<[number, THREE.Matrix4]> => (l.mat === c ? [[i, offset(-0.36, l.scale)]] : []))
    )
  );
  addParts(capGeo, darkTeakMat, lanterns.flatMap((_, i): Array<[number, THREE.Matrix4]> => [[i, offset(-0.04)], [i, offset(-0.68)]]));
  addParts(tasselGeo, crimsonLacquerMat, lanterns.map((_, i): [number, THREE.Matrix4] => [i, offset(-0.82)]));
  // 'high' halos: one Points cloud instead of a sprite per lantern (the few cm of sway is not visible).
  if (lanternGlowMat) {
    const glowGeo = trackGeo(
      new THREE.BufferGeometry().setFromPoints(lanterns.map((l) => l.pos.clone().setY(l.pos.y - 0.36)))
    );
    group.add(new THREE.Points(glowGeo, lanternGlowMat));
  }
  const lanternPose = new THREE.Object3D();
  const lanternPoses = lanterns.map(() => new THREE.Matrix4());
  const partMatrix = new THREE.Matrix4();
  const swayLanterns = (elapsed: number) => {
    lanterns.forEach((l, i) => {
      lanternPose.position.copy(l.pos);
      lanternPose.rotation.set(Math.cos(elapsed * 1.15 + l.phase) * 0.05, 0, Math.sin(elapsed * 1.45 + l.phase) * 0.08);
      lanternPose.updateMatrix();
      lanternPoses[i].copy(lanternPose.matrix);
    });
    for (const p of lanternParts) {
      p.mesh.setMatrixAt(p.index, partMatrix.multiplyMatrices(lanternPoses[p.lantern], p.local));
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  swayLanterns(0);
  // Bounds are taken once from the rest pose; the sway never leaves them meaningfully.
  for (const p of lanternParts) if (p.index === 0) p.mesh.computeBoundingSphere();

  // =========================================================================
  // 6. MOORED HOÀI RIVER SAMPANS (THUYỀN) & DRIFTING LOTUS HOA ĐĂNG CANDLES!
  // =========================================================================
  const sampanSpecs: Array<[number, number, number]> = [
    [-10.2, -16.6, 1.48],
    [-19.5, -18.5, 1.62],
    [8.8, -17.2, -1.52],
    [25.2, -18.0, 1.58],
  ];
  // Build one boat, then instance its merged per-material parts for all four.
  const boatProto = buildHoiAnSampan(darkTeakMat, bambooMat, shopGlowMat, trackGeo);
  mergeStatic(boatProto, trackGeo);
  const boatParts = (boatProto.children as THREE.Mesh[]).map((m) => {
    const inst = new THREE.InstancedMesh(m.geometry, m.material, sampanSpecs.length);
    inst.castShadow = m.castShadow;
    group.add(inst);
    return inst;
  });
  const boatPose = new THREE.Object3D();
  const floatSampans = (elapsed: number) => {
    sampanSpecs.forEach(([bx, bz, rot], i) => {
      const phase = i * 1.7;
      boatPose.position.set(bx, HOI_AN_CANAL.waterY + 0.05 + Math.sin(elapsed * 1.3 + phase) * 0.04, bz);
      boatPose.rotation.set(0, rot, Math.sin(elapsed * 1.1 + phase) * 0.032);
      boatPose.updateMatrix();
      for (const part of boatParts) part.setMatrixAt(i, boatPose.matrix);
    });
    for (const part of boatParts) part.instanceMatrix.needsUpdate = true;
  };
  floatSampans(0);
  for (const part of boatParts) part.computeBoundingSphere();

  // Floating lotus Hoa Đăng river candles drifting slowly downstream along Hoài River!
  const HOA_DANG_COUNT = isLow ? 16 : isSoftwareGl ? 24 : 38;
  const hoaDangGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.16, 6));
  hoaDangGeo.rotateX(Math.PI);
  const hoaDangMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd570,
      emissive: 0xff9a2e,
      emissiveIntensity: 1.85,
      roughness: 0.3,
    })
  );
  const hoaDangInst = new THREE.InstancedMesh(hoaDangGeo, hoaDangMat, HOA_DANG_COUNT);
  const hoaDangData = Array.from({ length: HOA_DANG_COUNT }, (_, i) => ({
    x: -36 + hash2(i, 1.8) * 72,
    z: HOI_AN_CANAL.centerZ + (hash2(i, 3.2) - 0.5) * 5.2,
    speed: 0.35 + hash2(i, 5.1) * 0.32,
    phase: hash2(i, 6.4) * Math.PI * 2,
  }));
  group.add(hoaDangInst, lightPools);
  const dummy = new THREE.Object3D();

  const update = ({ isDay, elapsed }: { isDay: boolean; elapsed: number; simDt: number }) => {
    hoaiWaterMat.uniforms.uTime.value = elapsed;
    hoaiWaterMat.uniforms.uShallowColor.value.setHex(isDay ? 0x1d7c7e : 0x3a3350);
    hoaiWaterMat.uniforms.uDeepColor.value.setHex(isDay ? 0x092c3a : 0x12101f);
    hoaiWaterMat.uniforms.uSkyColor.value.setHex(isDay ? 0xf4cfa0 : 0x3b2a34);
    hoaiWaterMat.uniforms.uSkyZenithColor.value.setHex(isDay ? 0x3b72a8 : 0x0b1024);
    hoaiWaterMat.uniforms.uSunColor.value.setHex(isDay ? 0xffe4a8 : 0xffb84d);
    hoaiWaterMat.uniforms.uFogColor.value.setHex(isDay ? 0xf2d9bc : 0x161424);
    hoaiWaterMat.uniforms.uFogDensity.value = isDay ? 0.0028 : 0.0095;

    shopGlowMat.emissiveIntensity = isDay ? 0.1 : 0.92;
    hoaDangMat.emissiveIntensity = isDay ? 0.1 : 2.35;
    const lanIntensity = isDay ? 0.1 : 1.5;
    for (const lm of lanternMats) {
      lm.emissiveIntensity = lanIntensity;
    }
    chuaCauWarmLight.intensity = isDay ? 0 : 12;
    lightPools.visible = !isDay;
    if (lanternGlowMat) lanternGlowMat.opacity = isDay ? 0 : 0.32;

    swayLanterns(elapsed);
    floatSampans(elapsed);

    for (let i = 0; i < HOA_DANG_COUNT; i++) {
      const hd = hoaDangData[i];
      const rx = ((hd.x + elapsed * hd.speed + 38) % 76) - 38;
      dummy.position.set(
        rx,
        HOI_AN_CANAL.waterY + 0.09 + Math.sin(elapsed * 2.1 + hd.phase) * 0.025,
        hd.z + Math.sin(elapsed * 0.7 + hd.phase) * 0.16
      );
      dummy.rotation.set(0, elapsed * 0.35 + hd.phase, 0);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      hoaDangInst.setMatrixAt(i, dummy.matrix);
    }
    hoaDangInst.instanceMatrix.needsUpdate = true;
    hoaDangInst.computeBoundingSphere();
  };

  return { group, update };
}
