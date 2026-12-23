/**
 * "Sân Đình", the default map (art bible 1.6): brick courtyard, curved-roof village temple, banyan,
 * lotus pond, bamboo hedge. Static pieces are merged per material so the whole map is ~25 draw calls.
 */
import { sound } from '../../utils/sound';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRidgedMountainRingGeometry } from './buildScenicBackdrop';
import type { VietnamMapSharedResources } from './buildCauVangMap';
import { SAN_DINH_POND, SAN_DINH_POND_BED_Y, SAN_DINH_WATER_Y } from './vietnamMapsMath';
import type { LightState } from './lightState';

export const DINH = { x: -9, z: -24, rotY: 0.36, floor: 0.9 };

/** World position of the upper roof's right ridge end (under the sky, nothing behind it): the title wolf's perch. */
export function dinhEaveTip(): THREE.Vector3 {
  return roofPoint(13, 7.5, 5.8, 8.2, 0.55, 1, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), DINH.rotY).add(new THREE.Vector3(DINH.x, 0, DINH.z));
}

/** Curved tiled slope: u in [-1,1] along the eave, t from eave (0) to ridge (1), side = front/back. */
function roofPoint(w: number, d: number, eave: number, ridge: number, u: number, t: number, side: 1 | -1): THREE.Vector3 {
  const y = eave + (ridge - eave) * Math.pow(t, 1.55) + 0.9 * Math.pow(Math.abs(u), 4) * (1 - t) * (1 - t);
  return new THREE.Vector3(u * (w / 2) * (1 - 0.28 * t), y, side * (d / 2) * (1 - t));
}

function roofGeometry(w: number, d: number, eave: number, ridge: number, nu: number, nt: number): THREE.BufferGeometry {
  const slope = (point: (u: number, t: number) => THREE.Vector3, flip: boolean, uRepeat: number) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= nt; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = (i / nu) * 2 - 1;
        const t = j / nt;
        point(u, t).toArray(pos, pos.length);
        uv.push((i / nu) * uRepeat, t * 2);
      }
    }
    for (let j = 0; j < nt; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        const b = a + 1;
        const c = a + nu + 1;
        const e = c + 1;
        if (flip) idx.push(a, c, b, b, c, e);
        else idx.push(a, b, c, b, e, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const gable = (side: 1 | -1) => (u: number, t: number) => {
    const p = roofPoint(w, d, eave, ridge, 1, t, 1);
    return new THREE.Vector3(side * p.x, eave + (ridge - eave) * Math.pow(t, 1.55) + 0.9 * Math.pow(Math.abs(u), 4) * (1 - t) * (1 - t), u * (d / 2) * (1 - t));
  };
  return mergeGeometries([
    slope((u, t) => roofPoint(w, d, eave, ridge, u, t, 1), false, w / 2.4),
    slope((u, t) => roofPoint(w, d, eave, ridge, u, t, -1), true, w / 2.4),
    slope(gable(1), true, d / 2.4),
    slope(gable(-1), false, d / 2.4),
  ])!;
}

function canvasTexture(size: number, repeat: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.setScalar(repeat);
  t.anisotropy = 16;
  return t;
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Soft round glow for light spill decals. */
const glowTexture = () =>
  canvasTexture(128, 1, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(1, '#000');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });

/** Bát Tràng bricks in a running bond with pale mortar. */
const brickTexture = (size: number) =>
  canvasTexture(size, 9, (g, s) => {
    g.fillStyle = '#7e6656';
    g.fillRect(0, 0, s, s);
    // Square Bát Tràng tiles: 2:1 bricks smear into long slabs at the low title-screen angle.
    const bw = s / 8;
    const bh = s / 8;
    const tones = ['#946252', '#8b5b4c', '#9b6b58', '#8f604e'];
    for (let row = 0; row < 8; row++) {
      for (let col = -1; col < 8; col++) {
        g.fillStyle = tones[Math.floor(hash(row * 17 + ((col + 8) % 8) * 5) * 4)];
        g.fillRect(col * bw + (row % 2) * (bw / 2) + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  });

/** Fish-scale roof tiles with ink edges. */
const tileTexture = () =>
  canvasTexture(256, 1, (g, s) => {
    g.fillStyle = '#5f2d1f';
    g.fillRect(0, 0, s, s);
    const tones = ['#7a3b26', '#8e4a2e', '#7f3f28'];
    for (let row = 9; row >= -1; row--) {
      for (let col = -1; col <= 8; col++) {
        const x = col * 32 + (row % 2) * 16 + 16;
        const y = row * 32;
        g.fillStyle = tones[Math.floor(hash(((row + 8) % 8) * 9 + ((col + 8) % 8)) * 3)];
        g.strokeStyle = '#1e1a17';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - 16, y - 8);
        g.lineTo(x - 16, y + 16);
        g.arc(x, y + 16, 16, Math.PI, 0, true);
        g.lineTo(x + 16, y - 8);
        g.fill();
        g.stroke();
      }
    }
  });

/** "Cửa bức bàn": lacquered plank doors with carved lattice tops. */
const doorTexture = () =>
  canvasTexture(256, 1, (g, s) => {
    g.fillStyle = '#4a2418';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) {
      const x = i * 64;
      g.fillStyle = '#6e3020';
      g.fillRect(x + 6, 8, 52, 240);
      g.fillStyle = '#e0a526';
      for (let y = 24; y < 96; y += 18) for (let k = 14; k < 56; k += 14) g.fillRect(x + k, y, 7, 9);
      g.fillStyle = '#3a1a10';
      g.fillRect(x + 14, 116, 36, 118);
      g.strokeStyle = '#1e1a17';
      g.lineWidth = 3;
      g.strokeRect(x + 6, 8, 52, 240);
    }
  });

interface Placed {
  p?: [number, number, number];
  r?: [number, number, number];
  s?: [number, number, number] | number;
}

/** Collects transformed geometries per material, then emits one mesh per material. */
function createBatcher() {
  const batches = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  const dummy = new THREE.Object3D();
  const add = (mat: THREE.Material, geo: THREE.BufferGeometry, { p = [0, 0, 0], r = [0, 0, 0], s = 1 }: Placed = {}, parent?: THREE.Matrix4, cast = false) => {
    dummy.position.set(...p);
    dummy.rotation.set(...r);
    if (typeof s === 'number') dummy.scale.setScalar(s);
    else dummy.scale.set(...s);
    dummy.updateMatrix();
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(dummy.matrix);
    if (parent) g.applyMatrix4(parent);
    const key = batches.get(mat) ?? { geos: [], cast };
    key.cast ||= cast;
    key.geos.push(g);
    batches.set(mat, key);
    geo.dispose();
  };
  const flush = (group: THREE.Group, track: VietnamMapSharedResources['trackGeo']) => {
    for (const [mat, { geos, cast }] of batches) {
      const merged = track(mergeGeometries(geos)!);
      geos.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    batches.clear();
  };
  return { add, flush };
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg);
const lathe = (pts: [number, number][], seg: number) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
const tube = (pts: [number, number, number][], r: number, seg = 10, radial = 5) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, radial, false);

type Pt = [number, number];
/** Howling wolf, sitting on its haunches: jagged mane, ears swept back, open jaws to the sky. Body, then tail. */
const WOLF_BODY: Pt[] = [
  [-0.55, 0], [-0.82, 0.18], [-0.95, 0.45], [-0.97, 0.75], [-0.9, 1.05], [-0.74, 1.33], [-0.52, 1.56], // haunch and arched back
  [-0.36, 1.74], [-0.28, 1.94], [-0.36, 2.04], [-0.22, 2.16], [-0.2, 2.36], [-0.24, 2.46], [-0.08, 2.54], [0.02, 2.66], // low mane
  [-0.54, 3.3], [0.0, 3.08], [0.0, 3.5], [0.36, 3.02], // two swept-back ears with a clear notch between them
  [0.56, 3.14], [0.76, 3.4], [0.98, 3.66], [1.14, 3.84], [1.28, 3.74], [1.22, 3.58], [1.1, 3.44], // tapered muzzle, angled nose
  [0.98, 3.14], [1.16, 3.24], [1.36, 3.34], [1.38, 3.18], [1.16, 2.94], [0.9, 2.76], // open lower jaw, chin
  [0.84, 2.48], [0.86, 2.2], [1.0, 1.9], [0.76, 1.94], [0.84, 1.56], [0.7, 1.6], [0.76, 1.26], // chest ruff
  [0.72, 0.8], [0.72, 0.24], [0.9, 0.18], [0.98, 0.07], [0.96, 0], [0.48, 0], [0.45, 0.18], [0.36, 0.92], // near foreleg
  [0.24, 0.88], [0.18, 0.22], [0.32, 0.14], [0.36, 0.05], [0.32, 0], [-0.04, 0], [-0.02, 0.5], // far foreleg
  [-0.14, 0.74], [-0.28, 0.46], [0.02, 0.2], [0.08, 0.07], [0.04, 0],
];
const WOLF_TAIL: Pt[] = [
  [-0.72, 0.34], [-1.12, 0.28], [-1.52, 0.38], [-1.86, 0.66], [-2.06, 1.1], [-2.08, 1.64], // tip
  [-1.8, 1.26], [-1.62, 1.04], [-1.4, 0.82], [-1.14, 0.68], [-0.8, 0.7],
];

/** Outline pushed outwards by `d` (mitre, clamped at sharp tips): drawn behind the ink it reads as moon rim light. */
function inflate(pts: Pt[], d: number): Pt[] {
  const area = pts.reduce((sum, [x, y], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0);
  const normal = ([ax, ay]: Pt, [bx, by]: Pt): Pt => {
    const k = (area > 0 ? 1 : -1) / Math.hypot(bx - ax, by - ay);
    return [(by - ay) * k, (ax - bx) * k];
  };
  return pts.map((p, i) => {
    const a = normal(pts[(i + pts.length - 1) % pts.length], p);
    const b = normal(p, pts[(i + 1) % pts.length]);
    const k = d / Math.max(0.4, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  });
}

const wolfGeometry = (grow: number): THREE.BufferGeometry =>
  new THREE.ShapeGeometry([WOLF_BODY, WOLF_TAIL].map((pts) => new THREE.Shape(inflate(pts, grow).map(([x, y]) => new THREE.Vector2(x, y)))));

export function buildSanDinhMap(res: VietnamMapSharedResources) {
  const { trackGeo, trackMat, trackTex, woodGrainTex, stoneTex, quality } = res;
  const low = quality === 'low';
  const group = new THREE.Group();
  group.name = 'san-dinh';
  const batch = createBatcher();

  const std = (color: number, roughness = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, ...extra }));
  const earth = std(0x8f7750, 0.95);
  const meadow = std(0x56683a, 0.95);
  const bricks = std(0xffffff, 0.92, { map: trackTex(brickTexture(low ? 256 : 512)), vertexColors: true });
  const tiles = std(0xffffff, 0.6, { map: trackTex(tileTexture()), side: THREE.DoubleSide });
  const lacquer = std(0xc8321f, 0.35);
  const wood = std(0x6a4028, 0.7, { map: woodGrainTex });
  const doors = std(0xffffff, 0.55, { map: trackTex(doorTexture()) });
  const stone = std(0xa5a196, 0.9, { map: stoneTex });
  const ink = std(0x3a2418, 0.7);
  const gold = std(0xd9a441, 0.35, { metalness: 0.6 });
  const bark = std(0x5a4332, 0.9, { flatShading: true });
  const grass = std(0x5f7f38, 0.95);
  const straw = std(0xc9a24a, 0.95, { flatShading: true });
  const lampCore = std(0xffb04a, 0.5, { emissive: 0xffb04a, emissiveIntensity: 1.4 });

  // 1. Ground (dips into the pond) + brick courtyard.
  const pondHole = new THREE.Path();
  pondHole.absellipse(SAN_DINH_POND.x, -SAN_DINH_POND.z, SAN_DINH_POND.rx, SAN_DINH_POND.rz, 0, Math.PI * 2, true, 0);
  const groundShape = new THREE.Shape();
  groundShape.absarc(0, 0, 60, 0, Math.PI * 2, false);
  groundShape.holes.push(pondHole);
  batch.add(earth, new THREE.ShapeGeometry(groundShape, low ? 24 : 48), { r: [-Math.PI / 2, 0, 0] });
  // Grass beyond the trodden earth, so the yard does not float on a bare plain.
  batch.add(meadow, new THREE.RingGeometry(22, 60, low ? 32 : 64), { p: [0, 0.006, 0], r: [-Math.PI / 2, 0, 0] });

  // Vertex tint over the repeating bricks: big damp stains, moss toward the edges, ash-worn ring by the fire.
  const yardGeo = new THREE.PlaneGeometry(27, 27, 54, 54);
  const yp = yardGeo.attributes.position as THREE.BufferAttribute;
  const tint = new Float32Array(yp.count * 3);
  const blot = (x: number, y: number, f: number) => Math.sin(x * f + Math.sin(y * f * 1.7) * 2) * Math.sin(y * f * 1.3 + Math.sin(x * f * 0.8) * 2);
  const c = new THREE.Color();
  const moss = new THREE.Color(0.55, 0.78, 0.42);
  const worn = new THREE.Color(1.12, 1.04, 0.9);
  for (let i = 0; i < yp.count; i++) {
    const x = yp.getX(i);
    const y = yp.getY(i);
    c.setScalar(0.92 + 0.14 * blot(x, y, 0.33) + 0.07 * blot(y, x, 0.9));
    const edge = THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(y)), 8, 13.5);
    c.lerp(moss, edge * THREE.MathUtils.clamp(0.35 + blot(x + 9, y, 0.55), 0, 1));
    const r = Math.hypot(x, y) + blot(x, y, 1.4) * 0.6;
    c.lerp(worn, 1 - THREE.MathUtils.smoothstep(r, 1.4, 4.2));
    c.toArray(tint, i * 3);
  }
  yardGeo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const yardMesh = new THREE.Mesh(trackGeo(yardGeo), bricks);
  yardMesh.rotation.x = -Math.PI / 2;
  yardMesh.position.y = 0.012;
  yardMesh.receiveShadow = true;
  group.add(yardMesh);
  // Stone kerb around the yard.
  for (const [w, d, x, z] of [[27.6, 0.3, 0, -13.65], [27.6, 0.3, 0, 13.65], [0.3, 27, -13.65, 0], [0.3, 27, 13.65, 0]]) {
    batch.add(stone, box(w, 0.08, d), { p: [x, 0.02, z] });
  }
  for (let i = 0; i < (low ? 40 : 110); i++) {
    const a = hash(i) * Math.PI * 2;
    const d = 15 + hash(i + 7) * 17;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (z < -11 || Math.hypot((x - SAN_DINH_POND.x) / 4.4, (z - SAN_DINH_POND.z) / 3) < 1) continue;
    for (let k = 0; k < 6; k++) {
      const yaw = k * 1.05 + hash(i + k);
      batch.add(grass, new THREE.OctahedronGeometry(1, 0), {
        p: [x + Math.cos(yaw) * 0.14, 0.09, z - Math.sin(yaw) * 0.14],
        r: [0, yaw, 0.6 + hash(i * 3 + k) * 0.5],
        s: [0.22 + hash(i + 5) * 0.1, 0.02, 0.045],
      });
    }
  }

  // 2. Temple (đình): stone plinth, steps, red columns, plank doors, two curved roofs.
  const dinhM = new THREE.Matrix4().makeRotationY(DINH.rotY).setPosition(DINH.x, 0, DINH.z);
  const d = (mat: THREE.Material, geo: THREE.BufferGeometry, at: Placed, cast = true) => batch.add(mat, geo, at, dinhM, cast);
  d(stone, box(15, DINH.floor, 9), { p: [0, DINH.floor / 2, 0] });
  for (let i = 0; i < 5; i++) d(stone, box(4, DINH.floor - i * 0.18, 0.32), { p: [0, (DINH.floor - i * 0.18) / 2, 4.66 + i * 0.32] });
  const columns = [-6.75, -4.05, -1.35, 1.35, 4.05, 6.75];
  for (const x of columns) {
    for (const z of [-3, 0, 3]) {
      d(lacquer, lathe([[0.001, 0], [0.19, 0], [0.19, 3.3], [0.001, 3.3]], 10), { p: [x, DINH.floor, z] });
      d(stone, cyl(0.28, 0.32, 0.18, 10), { p: [x, DINH.floor + 0.09, z] });
    }
  }
  for (const z of [-3, 3]) d(wood, box(14, 0.24, 0.24), { p: [0, DINH.floor + 3.05, z] });
  for (let i = 0; i < 5; i++) {
    const bay = columns[i] + 1.35;
    d(doors, box(2.35, 2.8, 0.12), { p: [bay, DINH.floor + 1.4, -3.1] });
    if (i !== 2) d(doors, box(2.35, 1.0, 0.1), { p: [bay, DINH.floor + 0.5, 0.1] });
    else d(doors, box(2.35, 2.8, 0.1), { p: [bay, DINH.floor + 1.4, -0.4] });
  }
  for (const x of [-6.9, 6.9]) d(doors, box(0.12, 2.8, 6), { p: [x, DINH.floor + 1.4, 0] });
  // Lamp light inside: glowing hall behind the middle bay and a warm spill down the steps (off by day).
  // Wooden lattice doors lit from behind: dim warm lamp core, dark bars in front.
  const hallTex = canvasTexture(128, 1, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s * 0.65, 4, s / 2, s * 0.65, s * 0.75);
    grad.addColorStop(0, '#ffc766');
    grad.addColorStop(0.55, '#b0551c');
    grad.addColorStop(1, '#3a180c');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    g.fillStyle = '#2a140c';
    for (let x = 0; x <= s; x += 16) g.fillRect(x - 3, 0, 6, s);
    for (let y = 0; y <= s * 0.6; y += 20) g.fillRect(0, y - 2, s, 4);
    g.fillRect(0, s * 0.7, s, 8);
    g.fillRect(s / 2 - 5, 0, 10, s);
  });
  const hallGlow = trackMat(new THREE.MeshBasicMaterial({ map: trackTex(hallTex), toneMapped: false }));
  const spill = trackMat(
    new THREE.MeshBasicMaterial({ map: trackTex(glowTexture()), color: 0xff9a3c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 })
  );
  const hall = new THREE.Group();
  hall.position.set(DINH.x, 0, DINH.z);
  hall.rotation.y = DINH.rotY;
  const glow = (mat: THREE.Material, w: number, h: number, pos: [number, number, number], flat = false) => {
    const m = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, h)), mat);
    m.position.set(...pos);
    if (flat) m.rotation.x = -Math.PI / 2;
    hall.add(m);
  };
  for (const bay of [-2.7, 0, 2.7]) glow(hallGlow, bay ? 1.1 : 2.1, bay ? 1.5 : 2.4, [bay, DINH.floor + (bay ? 1.4 : 1.2), bay ? -3.02 : -0.33]);
  glow(spill, 9, 5.5, [0, DINH.floor + 0.02, 1.8], true);
  glow(spill, 8, 5, [0, 0.04, 6.4], true);
  group.add(hall);
  // Name board above the middle bay (blank: no lettering).
  d(lacquer, box(3, 0.7, 0.12), { p: [0, 3.95, 3.15] });
  d(gold, box(2.6, 0.4, 0.04), { p: [0, 3.95, 3.23] });

  // Cold moonlit line along eaves and ridge: the giant moon visibly lights the roof.
  const moonEdge = trackMat(new THREE.MeshBasicMaterial({ color: 0x9fc0ff, transparent: true, fog: false }));
  const edges: THREE.BufferGeometry[] = [];
  const roofs: [number, number, number, number][] = [
    [18, 12, 4.0, 5.6],
    [13, 7.5, 5.8, 8.2],
  ];
  for (const [w, dp, eave, ridge] of roofs) {
    d(tiles, roofGeometry(w, dp, eave, ridge, low ? 12 : 24, low ? 5 : 10), {});
    const lip: [number, number, number][] = [];
    for (let k = 0; k <= 16; k++) {
      const p = roofPoint(w, dp, eave, ridge, k / 8 - 1, 0, 1);
      lip.push([p.x, p.y + 0.07, p.z]);
    }
    edges.push(tube(lip, 0.055, 32, 4));
    // Hip ridges ending in upturned "đao" tips.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1] as const) {
        const hip: [number, number, number][] = [];
        for (let k = 0; k <= 5; k++) {
          const p = roofPoint(w, dp, eave, ridge, 1, k / 5, sz);
          hip.push([sx * p.x, p.y + 0.08, p.z]);
        }
        d(ink, tube(hip, 0.11, low ? 6 : 12), {});
        const [cx, cy, cz] = hip[0];
        d(ink, tube([[cx, cy, cz], [cx + sx * 0.5, cy + 0.12, cz + sz * 0.35], [cx + sx * 0.78, cy + 0.55, cz + sz * 0.5], [cx + sx * 0.66, cy + 0.98, cz + sz * 0.42]], 0.09, low ? 5 : 10), {});
      }
    }
  }
  edges.push(tube([[-4.7, 8.44, 0], [0, 8.47, 0], [4.7, 8.44, 0]], 0.055, 8, 4));
  const edgeGeo = trackGeo(mergeGeometries(edges)!);
  edges.forEach((g) => g.dispose());
  edgeGeo.applyMatrix4(dinhM);
  group.add(new THREE.Mesh(edgeGeo, moonEdge));
  d(wood, box(12.2, 0.7, 6.6), { p: [0, 5.75, 0] });
  d(ink, box(9.5, 0.3, 0.3), { p: [0, 8.28, 0] });
  // "Lưỡng long chầu nguyệt": two dragons facing a moon disc on the ridge.
  // Ridge ornaments get their own group: the title screen swaps them for the howling wolf.
  const ornaments = createBatcher();
  const o = (mat: THREE.Material, geo: THREE.BufferGeometry, at: Placed) => ornaments.add(mat, geo, at, dinhM);
  o(gold, new THREE.SphereGeometry(0.4, 14, 10), { p: [0, 8.95, 0], s: [1, 1, 0.4] });
  o(ink, lathe([[0.001, 0], [0.34, 0], [0.12, 0.2], [0.2, 0.3], [0.001, 0.3]], 8), { p: [0, 8.32, 0] });
  if (!low) {
    for (const s of [-1, 1]) {
      o(ink, tube([[s * 2.1, 8.35, 0], [s * 1.95, 9.0, 0], [s * 1.6, 8.55, 0], [s * 1.3, 9.0, 0], [s * 0.95, 8.55, 0], [s * 0.7, 8.95, 0]], 0.13, 28, 6), {});
      o(ink, new THREE.ConeGeometry(0.22, 0.55, 6), { p: [s * 0.7, 9.02, 0], r: [0, 0, s * Math.PI / 2] });
      for (const x of [1.8, 1.45, 1.1]) o(gold, new THREE.ConeGeometry(0.08, 0.3, 4), { p: [s * x, 9.1, 0] });
    }
  }

  // 3. Banyan, short enough to sit whole in the default frame: flared trunk, limbs, hanging roots, tiered canopy.
  const bx = -12.2;
  const bz = -14;
  const banyan = new THREE.Matrix4()
    .makeTranslation(bx, 0, bz)
    .scale(new THREE.Vector3(0.8, 0.8, 0.8))
    .multiply(new THREE.Matrix4().makeTranslation(-bx, 0, -bz));
  const tree = (mat: THREE.Material, geo: THREE.BufferGeometry, at: Placed = {}) => batch.add(mat, geo, at, banyan, true);
  tree(bark, lathe([[0.001, 0], [1.45, 0], [0.85, 0.5], [0.66, 1.6], [0.72, 2.8], [0.95, 3.4], [0.001, 3.5]], 11), { p: [bx, 0, bz] });
  const leafA = std(0x355c2a, 0.9, { flatShading: true });
  const leafB = std(0x4a7430, 0.9, { flatShading: true });
  const tiers: [number, number, number, number][] = [
    // x, y, z, size
    [-3.1, 4.5, 0.6, 1.5], [3.0, 4.4, 0.4, 1.45], [0.2, 4.7, -2.2, 1.6], [-1.6, 5.8, 0.9, 1.7],
    [1.7, 5.7, -0.6, 1.7], [0.1, 6.9, 0.1, 1.55],
  ];
  tiers.forEach(([dx, y, dz, size], i) => {
    tree(bark, tube([[bx, 2.6, bz], [bx + dx * 0.45, y - 1.1, bz + dz * 0.45], [bx + dx, y - 0.2, bz + dz]], 0.24, low ? 4 : 8, 6));
    for (let k = 0; k < (low ? 2 : 4); k++) {
      const a = k * 1.7 + i;
      const spread = k === 0 ? 0 : size * 0.75;
      tree((i + k) % 2 ? leafA : leafB, new THREE.IcosahedronGeometry(size * (k === 0 ? 1 : 0.68), 1), {
        p: [bx + dx + Math.cos(a) * spread, y + (k === 0 ? 0.15 : -0.12), bz + dz + Math.sin(a) * spread],
        s: [1.1, 0.55, 1.1],
      });
    }
  });
  // Aerial roots drop from the limbs straight to the ground.
  for (const [dx, dz, top] of [[-2.6, 0.7, 4.1], [-1.7, 0.5, 3.6], [2.4, 0.5, 4.0], [1.5, 0.9, 3.3], [3.2, -0.2, 4.1], [-3.0, -0.1, 4.1], [0.9, -1.6, 4.2]]) {
    tree(bark, tube([[bx + dx, top, bz + dz], [bx + dx * 1.04, top * 0.5, bz + dz], [bx + dx * 1.02, 0, bz + dz * 1.05]], 0.06, 6, 5));
  }

  // 4. Well with a small tiled hood.
  batch.add(stone, lathe([[0.82, 0], [1.1, 0], [1.1, 0.75], [0.86, 0.75], [0.82, 0.4]], 16), { p: [14.2, 0, -8.5] }, undefined, true);
  batch.add(ink, new THREE.CircleGeometry(0.86, 16), { p: [14.2, 0.3, -8.5], r: [-Math.PI / 2, 0, 0] });
  for (const s of [-1.25, 1.25]) batch.add(wood, cyl(0.09, 0.11, 2.4), { p: [14.2 + s, 1.2, -8.5] }, undefined, true);
  batch.add(tiles, roofGeometry(3.4, 1.8, 2.3, 3.0, 8, 4), {}, new THREE.Matrix4().makeTranslation(14.2, 0, -8.5), true);

  // 5. Haystack and stone lanterns.
  batch.add(straw, lathe([[0.001, 0], [1.5, 0], [1.6, 0.9], [1.25, 2.1], [0.55, 2.9], [0.001, 3.1]], low ? 9 : 14), { p: [18.5, 0, 8] }, undefined, true);
  batch.add(wood, cyl(0.05, 0.05, 1), { p: [18.5, 3.4, 8] });
  for (const [x, z] of [[-9.6, -16.4], [-2.6, -18]]) {
    batch.add(stone, lathe([[0.001, 0], [0.34, 0], [0.28, 0.16], [0.1, 0.24], [0.1, 0.82], [0.28, 0.92], [0.001, 0.92]], 8), { p: [x, 0, z] }, undefined, true);
    batch.add(lampCore, box(0.3, 0.3, 0.3), { p: [x, 1.1, z] });
    for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) batch.add(stone, box(0.06, 0.36, 0.06), { p: [x + dx * 0.17, 1.1, z + dz * 0.17] });
    batch.add(stone, new THREE.ConeGeometry(0.42, 0.34, 4), { p: [x, 1.45, z], r: [0, Math.PI / 4, 0] });
  }

  // 6. Pond kerb, lotus leaves and flowers.
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const x = SAN_DINH_POND.x + Math.cos(a) * (SAN_DINH_POND.rx + 0.16);
    const z = SAN_DINH_POND.z + Math.sin(a) * (SAN_DINH_POND.rz + 0.16);
    const tangent = Math.atan2(-Math.cos(a) * SAN_DINH_POND.rz, -Math.sin(a) * SAN_DINH_POND.rx);
    batch.add(stone, box((Math.PI * (SAN_DINH_POND.rx + SAN_DINH_POND.rz)) / 40 + 0.06, 0.16, 0.24), { p: [x, 0, z], r: [0, tangent, 0] });
  }
  batch.add(ink, new THREE.CircleGeometry(1, 40), { p: [SAN_DINH_POND.x, SAN_DINH_POND_BED_Y, SAN_DINH_POND.z], r: [-Math.PI / 2, 0, 0], s: [SAN_DINH_POND.rx + 0.3, SAN_DINH_POND.rz + 0.3, 1] });
  const pad = std(0x3f7a4a, 0.6, { side: THREE.DoubleSide });
  const petal = std(0xffc2d4, 0.6, { emissive: 0xb0607a, emissiveIntensity: 0.25 });
  const inPond = (i: number): [number, number] => {
    const a = i * 2.4;
    const r = 0.25 + 0.68 * hash(i + 71);
    return [SAN_DINH_POND.x + Math.cos(a) * r * SAN_DINH_POND.rx, SAN_DINH_POND.z + Math.sin(a) * r * SAN_DINH_POND.rz];
  };
  for (let i = 0; i < (low ? 20 : 46); i++) {
    const [x, z] = inPond(i);
    batch.add(pad, new THREE.CircleGeometry(0.2 + hash(i) * 0.22, 9, 0.25, Math.PI * 1.85), { p: [x, SAN_DINH_WATER_Y + 0.02 + hash(i + 1) * 0.02, z], r: [-Math.PI / 2, 0, hash(i + 4) * 6] });
  }
  // Flowers keep to the far bank: the water in front of them is where the hoa đăng float.
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (1.08 + (0.84 * i) / 8); // the far half of the ellipse
    const r = 0.8 + 0.1 * hash(i + 100);
    const [x, z] = [SAN_DINH_POND.x + Math.cos(a) * r * SAN_DINH_POND.rx, SAN_DINH_POND.z + Math.sin(a) * r * SAN_DINH_POND.rz];
    batch.add(pad, new THREE.CircleGeometry(0.4, 10), { p: [x + 0.2, SAN_DINH_WATER_Y + 0.05, z], r: [-Math.PI / 2, 0, 0] });
    // low on the water: on stems they read as unlit lanterns
    batch.add(petal, lathe([[0.001, 0], [0.13, 0.04], [0.17, 0.16], [0.09, 0.17], [0.05, 0.1], [0.001, 0.24]], 7), { p: [x, SAN_DINH_WATER_Y + 0.05, z], s: 1.1 });
  }

  // 7. Bamboo hedge (rear and sides) and low hibiscus hedge (camera side, never blocks the view).
  const culm = std(0x8a9a44, 0.7);
  const bambooLeaf = std(0x4f7a34, 0.9, { flatShading: true });
  const clumps = low ? 34 : 64;
  for (let i = 0; i < clumps; i++) {
    const az = THREE.MathUtils.degToRad(-115 + (230 * i) / (clumps - 1));
    const r = 33.6 + hash(i + 41) * 2.6;
    const x = Math.sin(az) * r;
    const z = -Math.cos(az) * r;
    const deg = THREE.MathUtils.radToDeg(az);
    const h = deg > 1 && deg < 19 ? 2.6 : 5.4 + hash(i + 13) * 2.2;
    // A leaf mound at the foot, so a clump seen across the dark meadow does not look like it floats.
    batch.add(bambooLeaf, new THREE.SphereGeometry(1.1, 9, 3, 0, Math.PI * 2, 0, Math.PI / 2), { p: [x, 0, z], s: [1.7, 0.6, 1.3] });
    for (let c = 0; c < (low ? 3 : 5); c++) {
      const ox = (hash(i * 7 + c) - 0.5) * 2.4;
      const oz = (hash(i * 11 + c) - 0.5) * 2.4;
      const top = h * (0.75 + hash(i * 3 + c) * 0.3);
      const bendX = (hash(i + c * 3) - 0.5) * 2.2;
      const bendZ = (hash(i * 5 + c) - 0.5) * 2.2;
      // Culms bow at the tip; narrow drooping leaves along the upper half.
      const at = (t: number): [number, number, number] => [x + ox + bendX * t * t * t, top * t, z + oz + bendZ * t * t * t];
      batch.add(culm, tube([at(0), at(0.4), at(0.72), at(1)], 0.07, low ? 4 : 6, 4), {});
      const leaves = low ? 8 : 12;
      for (let k = 0; k < leaves; k++) {
        const n = i * 97 + c * 13 + k;
        const [lx, ly, lz] = at(0.55 + (0.47 * k) / leaves);
        const yaw = hash(n) * Math.PI * 2;
        batch.add(bambooLeaf, new THREE.OctahedronGeometry(1, 0), {
          p: [lx + Math.cos(yaw) * 0.45, ly - 0.18, lz - Math.sin(yaw) * 0.45],
          r: [0, yaw, -0.35 - hash(n + 1) * 0.6],
          s: [0.55 + hash(n + 2) * 0.25, 0.04, 0.12],
        });
      }
    }
  }
  for (let i = 0; i < 36; i++) {
    const az = THREE.MathUtils.degToRad(118 + (124 * i) / 35);
    const x = Math.sin(az) * 34;
    const z = -Math.cos(az) * 34;
    batch.add(bambooLeaf, new THREE.IcosahedronGeometry(1.1, 0), { p: [x, 0.5, z], s: [1.5, 0.75, 1.1], r: [0, -az, 0] });
    batch.add(petal, new THREE.IcosahedronGeometry(0.14, 0), { p: [x * 0.975, 0.9, z * 0.975] });
  }

  batch.flush(group, trackGeo);
  const ridge = new THREE.Group();
  ornaments.flush(ridge, trackGeo);
  group.add(ridge);

  // 8. Distant mountains with the moon notch.
  const hills = trackGeo(
    createRidgedMountainRingGeometry({
      innerRadius: 94, outerRadius: 168, baseY: -2, maxHeight: 10, radialSegs: low ? 4 : 7, angularSegs: low ? 90 : 150,
      noiseFreq: 0.021, seed: 4.2, lowColor: 0x35503c, forestColor: 0x44684a, cliffColor: 0x5b7480, peakColor: 0x8fa6a8, northBoost: 1.1,
    })
  );
  group.add(new THREE.Mesh(hills, trackMat(new THREE.MeshLambertMaterial({ vertexColors: true }))));

  // 9. Pond water with the moon's reflection streak (no Reflector).
  const waterMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uShallow: { value: new THREE.Color(0x24405a) },
        uDeep: { value: new THREE.Color(0x0b1626) },
        uSky: { value: new THREE.Color(0x2c3a66) },
        uMoon: { value: new THREE.Color(0xf4ebd0) },
        uStreak: { value: 1 },
      },
      vertexShader: `
        varying vec3 vW;
        void main() {
          vW = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime, uStreak;
        uniform vec3 uShallow, uDeep, uSky, uMoon;
        varying vec3 vW;
        void main() {
          vec3 view = normalize(vW - cameraPosition);
          float ripple = sin(vW.x * 5.0 + uTime * 1.3) * sin(vW.z * 7.0 - uTime * 1.1);
          vec3 refl = reflect(view, normalize(vec3(ripple * 0.05, 1.0, ripple * 0.03)));
          float fres = pow(1.0 - max(dot(-view, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
          vec3 col = mix(mix(uDeep, uShallow, 0.5 + 0.5 * ripple), uSky, clamp(fres + 0.15, 0.0, 1.0));
          vec2 moonDir = vec2(0.1736, -0.9848);
          float streak = smoothstep(0.9877, 0.9986, dot(normalize(refl.xz), moonDir));
          float wave = 0.55 + 0.45 * sin(vW.z * 9.0 + uTime * 1.6);
          col += uMoon * streak * wave * 0.85 * uStreak;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    })
  );
  const water = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(1, 40)), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.scale.set(SAN_DINH_POND.rx, SAN_DINH_POND.rz, 1);
  water.position.set(SAN_DINH_POND.x, SAN_DINH_WATER_Y, SAN_DINH_POND.z);
  group.add(water);

  // 10. Title-screen only: the howling wolf on the temple's eave, black against the giant moon.
  const wolf = new THREE.Mesh(
    trackGeo(wolfGeometry(0)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0x0b0910, side: THREE.DoubleSide, fog: false }))
  );
  if (!low) {
    const rim = new THREE.Mesh(
      trackGeo(wolfGeometry(0.045)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0xcfdcff, side: THREE.DoubleSide, fog: false }))
    );
    rim.position.z = -0.02;
    wolf.add(rim);
  }
  wolf.position.copy(dinhEaveTip());
  wolf.position.y += 0.25;
  wolf.scale.setScalar(1.55);
  wolf.visible = false;
  group.add(wolf);

  let wolfUntil = 0;
  let howlAt = -1; // next howl on the title screen, every 12-18s
  const update = ({ elapsed, light, isTitleScreen }: { elapsed: number; light: LightState; isTitleScreen: boolean }) => {
    lampCore.emissiveIntensity = light.isDay ? 0 : 1.4;
    lampCore.color.setHex(light.isDay ? 0x6e5a3a : 0xffb04a);
    hall.visible = !light.isDay;
    moonEdge.color.copy(light.moonHalo);
    moonEdge.opacity = light.moon * 0.75;
    const u = waterMat.uniforms;
    u.uTime.value = elapsed;
    u.uShallow.value.setHex(light.isDay ? 0x6fa79b : light.name === 'voting' ? 0x8a6a48 : 0x3a6a92);
    u.uDeep.value.setHex(light.isDay ? 0x2d5c5a : light.name === 'voting' ? 0x221c2c : 0x0b1626);
    u.uSky.value.copy(light.isDay ? light.skyMid : light.skyHorizon); // the cream day horizon turned the pond into a paper plate
    u.uMoon.value.copy(light.moonDisc);
    u.uStreak.value = light.moon;
    if (isTitleScreen) wolfUntil = elapsed + 0.9; // stays through the flight into the ring
    wolf.visible = elapsed < wolfUntil;
    ridge.visible = !wolf.visible;
    if (!isTitleScreen) {
      howlAt = -1;
      return;
    }
    wolf.rotation.y = Math.sin(elapsed * 0.18) * 0.1;
    if (howlAt < 0) howlAt = elapsed + 4;
    if (elapsed >= howlAt + 2) howlAt = elapsed + 10 + Math.random() * 6;
    const t = (elapsed - howlAt) / 2;
    const lift = t > 0 && t < 1 ? Math.sin(Math.PI * t) ** 0.6 : 0;
    if (lift && !wolf.userData.howling) sound.playTitleHowl(); // silent until the player has touched the page
    wolf.userData.howling = lift > 0;
    wolf.rotation.z = lift * 0.24; // head thrown back
    wolf.scale.set(1.55, 1.55 * (1 + lift * 0.11), 1.55);
  };

  return { group, update };
}
