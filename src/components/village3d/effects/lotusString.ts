/**
 * The lotus string: two bamboo "cây nêu" behind the village and between them one closed lotus bud per seat. Each
 * death the whole village knows of sends a flame from that grave up to the next bud, which opens and stays lit; at
 * the end of the match the open ones leave for the moon.
 * Public facts only (seat count, alive or not, game over): never role, never cause of death.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Player } from '../../../types/game';

/**
 * Ms. `delay`: from the death until the stele stands. The flame also waits for the screen to show the village, flies
 * for `fly`, and the bud starts to open as it touches; `name` is how long it then says whose it is.
 */
export const LOTUS = { delay: 2100, settle: 500, fly: 1700, touch: 1550, bloom: 600, name: 2200 } as const;
/** Seconds of the farewell at the end of a match: in the sky with the moon, then the camera's way back down. */
export const FAREWELL = 3.2;
export const DESCENT = 0.9;
const TRAIL = 14;
const MAX = 20;

export interface CordView {
  w: number;
  h: number;
  fov: number;
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

export interface CordLayout {
  /** Lantern places, the one nearest the middle first. `size` is the lantern's height in world units. */
  slots: { pos: THREE.Vector3; size: number; top: THREE.Vector3 }[];
  cords: THREE.Vector3[][];
  /** Lowest screen pixel row a lantern reaches: anything the HUD hangs lower than this covers the string. */
  bottom: number;
}

/**
 * Where the string hangs, laid out on screen under the default ring camera and pushed back behind the ring: centred
 * under the HUD's top row and above the far nameplates, the whole of it on screen even on a tall phone.
 */
export function cordLayout(count: number, view: CordView, radius: number): CordLayout {
  const { w, h } = view;
  const tall = h > w * 1.1;
  const short = !tall && h < 560;
  const least = tall || short ? 20 : 30;
  const want = tall ? 31 : short ? 24 : 36;
  const yMid = tall ? 0.352 * h + 9 : short ? 68 : 0.28 * h + 9; // under the banner, above the far nameplates
  // the leaves and pennants of the two poles reach a lantern and a half past the outer places
  const half = Math.min(tall ? 0.43 * w : short ? 0.3 * w : Math.min(0.31 * w, 420), w / 2 - 6 - want * 1.5);
  const gap = short ? 50 : 0; // the countdown medallion hangs there
  const rows = count > 12 ? 2 : 1;
  const perRow = Math.ceil(count / rows);
  const spacing = Math.min(want * 2.1, (2 * (half - gap)) / Math.max(1, gap ? perRow - 1 : perRow));
  const px = Math.max(least, Math.min(want, spacing * 1.1));
  const sag = px * 0.45;
  const span = half + px * 0.6;

  const camera = new THREE.PerspectiveCamera(view.fov, w / h, 0.1, 500);
  camera.position.copy(view.pos);
  camera.lookAt(view.look);
  camera.updateMatrixWorld();
  const z = -(radius + 3);
  const at = (x: number, y: number) => {
    const dir = new THREE.Vector3((2 * x) / w - 1, 1 - (2 * y) / h, 0.5).unproject(camera).sub(camera.position);
    return camera.position.clone().addScaledVector(dir, (z - camera.position.z) / dir.z);
  };
  const lineY = (row: number, x: number) => yMid + (rows > 1 ? (row - 0.8) * px * 1.25 : 0) - sag * (x / span) ** 2;

  const places: { x: number; row: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const n = row === 0 ? perRow : count - perRow;
    for (let j = 0; j < n; j++) {
      const left = Math.ceil(n / 2);
      const x = gap ? (j < left ? -(gap + (left - 1 - j) * spacing) : gap + (j - left) * spacing) : (j - (n - 1) / 2) * spacing;
      places.push({ x, row });
    }
  }
  places.sort((a, b) => Math.abs(a.x) - Math.abs(b.x) || a.row - b.row || a.x - b.x);
  return {
    slots: places.map(({ x, row }) => {
      const pos = at(w / 2 + x, lineY(row, x));
      return { pos, size: pos.distanceTo(at(w / 2 + x, lineY(row, x) + px)), top: at(w / 2 + x, lineY(row, x) - px * 0.55) };
    }),
    cords: Array.from({ length: rows }, (_, row) =>
      Array.from({ length: 17 }, (_, k) => {
        const x = (k / 8 - 1) * span;
        return at(w / 2 + x, lineY(row, x) - px * 0.55);
      })
    ),
    bottom: Math.round(yMid + px * 0.5),
  };
}

/**
 * The camera of the farewell: inside the ring, a little above the string, looking over its middle along the moon's
 * azimuth, so the moon sits in the middle of the screen.
 */
export function farewellShot(layout: CordLayout, fov: number, aspect: number, azimuth: number) {
  const box = new THREE.Box3().setFromPoints(layout.cords.flat());
  const mid = box.getCenter(new THREE.Vector3());
  const half = (box.max.x - box.min.x) / 2;
  const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect;
  const dist = Math.max(10, half / (tan * 0.95));
  const [x, z] = [Math.sin(azimuth) * dist, -Math.cos(azimuth) * dist];
  const pos = new THREE.Vector3(-x, mid.y + dist * 0.12, mid.z - z);
  const look = new THREE.Vector3(0, pos.y + dist * 0.035, mid.z);
  return { pos, look };
}

function paint(geo: THREE.BufferGeometry, color: (y: number) => THREE.Color, flame = 0) {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) geo.dispose();
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  const pos = flat.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) color(pos.getY(i)).toArray(colors, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  flat.setAttribute('aFlame', new THREE.BufferAttribute(new Float32Array(pos.count).fill(flame), 1));
  // where the vertex sits while the flower is shut, and -1..1 across a petal for its darker edges
  if (!flat.getAttribute('aBud')) {
    flat.setAttribute('aBud', pos.clone());
    flat.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  }
  return flat;
}

const solid = (hex: number) => () => new THREE.Color(hex);
const fade = (from: number, to: number, y0: number, y1: number) => (y: number) =>
  new THREE.Color(from).lerp(new THREE.Color(to), THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1));

/**
 * One paper lotus, about one unit tall and centred: two rings of pointed petals, a flame, a tassel. Every petal also
 * knows its place in the shut bud, a full teardrop.
 */
function lotusGeometry() {
  // Vertices of a petal, by how far along it they are (0 base, 1 belly, 2 shoulder, 3 tip) and which edge (-1, 0, 1).
  // prettier-ignore
  const RIBS = [0,0, 1,-1, 1,1,  1,-1, 2,-1, 2,1,  1,-1, 2,1, 1,1,  2,-1, 3,0, 2,1];
  const petals = (
    n: number, turn: number, wide: number, open: [number, number][], shut: [number, number][], color: (y: number) => THREE.Color
  ) =>
    Array.from({ length: n }, (_, i) => {
      const spread = [0.02, wide / 2, wide / 2.4, 0];
      const shape = (profile: [number, number][], width: (k: number) => number) => {
        const v: number[] = [];
        for (let j = 0; j < RIBS.length; j += 2) {
          const [k, side] = [RIBS[j], RIBS[j + 1]];
          v.push(profile[k][0], profile[k][1], side * width(k));
        }
        return new THREE.Float32BufferAttribute(v, 3).applyMatrix4(new THREE.Matrix4().makeRotationY((i / n) * Math.PI * 2 + turn));
      };
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', shape(open, (k) => (k === 0 ? 0 : spread[k])));
      // shut, a petal is as wide as its share of the bulb: they overlap into one solid drop
      g.setAttribute('aBud', shape(shut, (k) => shut[k][0] * Math.sin(Math.PI / n) * 1.25));
      g.setAttribute('aSide', new THREE.Float32BufferAttribute(RIBS.filter((_, j) => j % 2 === 1), 1));
      return paint(g, color);
    });
  const parts = [
    ...petals(8, 0, 0.36, [[0.02, -0.26], [0.38, -0.19], [0.45, -0.07], [0.55, 0.2]], [[0.04, -0.27], [0.27, -0.14], [0.27, 0.1], [0, 0.45]],
      fade(0xff9a8a, 0xd4145a, -0.24, 0.1)),
    ...petals(7, 0.4, 0.3, [[0.02, -0.22], [0.28, -0.12], [0.33, 0.08], [0.27, 0.42]], [[0.03, -0.22], [0.2, -0.1], [0.19, 0.12], [0, 0.38]],
      fade(0xfff2cc, 0xff4f8a, -0.1, 0.38)),
    paint(new THREE.OctahedronGeometry(0.12, 0).scale(1, 2.1, 1).translate(0, 0.2, 0), fade(0xff9a1f, 0xfffbe4, 0, 0.3), 1),
    paint(new THREE.CylinderGeometry(0.03, 0.09, 0.22, 5).translate(0, -0.37, 0), solid(0xd8332a)),
    paint(new THREE.SphereGeometry(0.055, 6, 4).translate(0, -0.26, 0), solid(0xffc24a)),
    // green sepals cup it: the edge that keeps its shape against a bright sky
    ...petals(6, 0.2, 0.22, [[0.02, -0.29], [0.29, -0.23], [0.34, -0.2], [0.52, -0.1]], [[0.02, -0.3], [0.2, -0.24], [0.27, -0.17], [0.34, -0.05]],
      solid(0x2f6b34)),
  ];
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Cords, threads and the two cây nêu (bamboo pole, leaf tuft, red pennant) as one mesh. */
function frameGeometry(layout: CordLayout, groundAt: (x: number, z: number) => number) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number) => parts.push(paint(g, solid(hex)));
  const size = layout.slots[0].size;
  for (const line of layout.cords) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 32, size * 0.048, 4), 0x5c3f20);
  for (const { pos, top, size: s } of layout.slots) {
    const len = Math.max(0.01, top.distanceTo(pos));
    add(new THREE.CylinderGeometry(s * 0.03, s * 0.03, len, 3).translate(pos.x, (pos.y + top.y) / 2, pos.z), 0x5c3f20);
  }
  for (const side of [-1, 1]) {
    const ends = layout.cords.map((line) => line[side < 0 ? 0 : line.length - 1]);
    const tip = ends.reduce((a, b) => (b.y > a.y ? b : a));
    const ground = groundAt(tip.x, tip.z);
    const height = Math.max(1, tip.y + size * 1.4 - ground);
    const x = tip.x + side * size * 0.12;
    add(new THREE.CylinderGeometry(size * 0.055, size * 0.09, height, 6).translate(x, ground + height / 2, tip.z), 0x6f7a2e);
    for (let k = 1; k < 6; k++) {
      add(new THREE.CylinderGeometry(size * 0.085, size * 0.085, size * 0.07, 6).translate(x, ground + (height * k) / 6, tip.z), 0x4f5a20);
    }
    for (let k = 0; k < 7; k++) {
      const leaf = new THREE.ConeGeometry(size * 0.12, size * 0.85, 4).translate(0, size * 0.42, 0).rotateZ((k - 3) * 0.45);
      add(leaf.translate(x, ground + height, tip.z + (k % 2) * size * 0.05), k % 2 ? 0x3f7a34 : 0x56933f);
    }
    const flag = new THREE.BufferGeometry();
    const y = ground + height - size * 0.25;
    // prettier-ignore
    flag.setAttribute('position', new THREE.Float32BufferAttribute([
      x, y, tip.z,  x, y - size * 0.7, tip.z,  x + side * size * 0.75, y - size * 0.55, tip.z,
    ], 3));
    add(flag, 0xc8321f);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

export interface LotusInput {
  /** False on the title screen: the string is taken down and its memory of the match cleared. */
  inMatch: boolean;
  /** The HUD covers it (vote board), or there is no match to show. */
  hidden: boolean;
  /** The screen shows the village: no poster, film, sleeping screen or staged shot in the way. */
  clear: boolean;
  now: number;
  reduced: boolean;
  /** Seconds into the farewell (through the way down), else null. */
  farewell: number | null;
  /** How bright the sky is, 0 night to 1 day: a halo that glows at night smears into a stripe by day. */
  daylight: number;
  camera: THREE.PerspectiveCamera;
  layout: CordLayout;
  /** Where the grave of seat `i` stands. */
  grave: (i: number, out: THREE.Vector3) => THREE.Vector3;
  moon: THREE.Vector3;
  /** Tangent of the moon disc's angular radius: what the lotuses have to stay off. */
  moonSize: number;
}

export function createLotusString(scene: THREE.Scene, groundAt: (x: number, z: number) => number, labelHost: HTMLElement | null = null) {
  const geo = lotusGeometry();
  const open = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aOpen', open);
  const petal = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, fog: false });
  petal.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aOpen;\nattribute float aFlame;\nattribute float aSide;\nattribute vec3 aBud;\nvarying float vOpen;\nvarying float vSide;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = mix(aBud * vec3(0.8, 1.0, 0.8), position, aOpen);
        if (aFlame > 0.5) transformed = position * vec3(aOpen);
        vOpen = aOpen;
        vSide = aSide;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vOpen;\nvarying float vSide;')
      // a closed bud is a small dark plum with a darker rim: plain to count, unmistakably unlit
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rim = smoothstep(0.55, 0.85, abs(vSide));
        vec3 bud = diffuseColor.g > diffuseColor.r ? vec3(0.07, 0.2, 0.08) : mix(vec3(0.3, 0.08, 0.16), vec3(0.52, 0.22, 0.3), diffuseColor.g);
        diffuseColor.rgb = mix(bud * (1.0 - rim * 0.6), diffuseColor.rgb * (1.0 - rim * 0.45), vOpen);`
      );
  };
  const buds = new THREE.InstancedMesh(geo, petal, MAX);

  const quad = new THREE.PlaneGeometry(1, 1);
  const shine = new THREE.InstancedBufferAttribute(new Float32Array(MAX * (TRAIL + 3)), 1).setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute('aShine', shine);
  const core = new THREE.InstancedBufferAttribute(new Float32Array(MAX * (TRAIL + 3)), 1).setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute('aCore', core);
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: `
      attribute float aShine;
      attribute float aCore;
      varying vec2 vP;
      varying float vShine;
      varying float vCore;
      void main() {
        vP = position.xy * 2.0;
        vShine = aShine;
        vCore = aCore;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mv.xy += position.xy * length(instanceMatrix[0].xyz);
        mv.z += aCore < 0.0 ? -0.35 : 0.25; // a warm backing behind its petals, everything else in front
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec2 vP;
      varying float vShine;
      varying float vCore;
      void main() {
        float a = max(1.0 - length(vP), 0.0);
        vec3 warm = vec3(1.0, 0.42, 0.1) * a * a + vec3(1.0, 0.8, 0.4) * pow(a, 8.0) * 0.5;
        if (vCore < 0.0) {
          // by day light cannot be added to a bright sky: paint a warm aureole instead
          float back = -vCore * a * a * (3.0 - 2.0 * a);
          gl_FragColor = vec4(mix(vec3(1.0, 0.42, 0.04), vec3(1.0, 0.78, 0.2), a) * back, back);
          #include <colorspace_fragment>
          return;
        }
        // premultiplied: pure light, except the flame's core, which covers what is behind it
        float solid = vCore * smoothstep(0.45, 0.7, a);
        vec3 hot = mix(vec3(1.0, 0.25, 0.02), vec3(1.0, 0.92, 0.55), smoothstep(0.66, 0.92, a));
        gl_FragColor = vec4(warm * vShine * (1.0 - solid) + hot * solid, solid);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const glow = new THREE.InstancedMesh(quad, glowMat, MAX * (TRAIL + 3));

  const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const frame = new THREE.Mesh(new THREE.BufferGeometry(), frameMat);
  let framed: CordLayout | null = null;

  for (const mesh of [buds, glow]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // they fly: a cached bounding sphere would cull them
    mesh.count = 0;
  }
  frame.visible = false;
  scene.add(frame, buds, glow);

  const seenAlive = new Set<string>();
  const deadAt = new Map<string, number>();
  /** Player id to the moment its flame left the grave (-Infinity: already lit when this screen arrived). */
  const sent = new Map<string, number>();
  /** Player id to the moment its lotus opens, for the debug hook and the two-screen check. */
  const born = new Map<string, number>();
  const order: string[] = []; // who holds which place, filled from the middle out
  let clearSince = Infinity;
  let gone = false; // they have left for the moon
  const dummy = new THREE.Object3D();
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const at = new THREE.Vector3();
  const names: HTMLSpanElement[] = [];
  const reach: number[] = []; // by place: how far the lens was from it, before the way down

  const bezier = (out: THREE.Vector3, t: number) =>
    out.set(0, 0, 0).addScaledVector(p0, (1 - t) * (1 - t)).addScaledVector(p1, 2 * t * (1 - t)).addScaledVector(p2, t * t);
  const smooth = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1);

  const light = (id: string, from: number) => {
    sent.set(id, from);
    born.set(id, from + LOTUS.touch);
    order.push(id);
  };
  const forget = (id: string) => {
    deadAt.delete(id);
    sent.delete(id);
    born.delete(id);
    const k = order.indexOf(id);
    if (k >= 0) order.splice(k, 1);
  };

  const update = (players: readonly Player[], p: LotusInput) => {
    const { now, reduced, farewell, layout } = p;
    if (!p.inMatch) {
      seenAlive.clear();
      [...deadAt.keys()].forEach(forget);
      gone = false;
    }
    clearSince = p.clear ? Math.min(clearSince, now) : Infinity;
    for (const player of p.inMatch ? players : []) {
      const id = player.id;
      if (player.isAlive) {
        seenAlive.add(id);
        if (deadAt.has(id)) forget(id);
        continue;
      }
      if (!deadAt.has(id)) deadAt.set(id, seenAlive.has(id) ? now : -Infinity);
      if (sent.has(id)) continue;
      const since = deadAt.get(id)!;
      if (since === -Infinity || farewell !== null) light(id, -Infinity);
      else if (reduced) {
        if (now >= since + LOTUS.delay) light(id, now - LOTUS.touch);
      } else if (now >= since + LOTUS.delay && now >= clearSince + LOTUS.settle) light(id, now);
    }

    const count = Math.min(MAX, layout.slots.length);
    if (framed !== layout) {
      framed = layout;
      frame.geometry.dispose();
      frame.geometry = count ? frameGeometry(layout, groundAt) : new THREE.BufferGeometry();
    }
    // a rematch can go straight back to a living table: the string starts over
    if (!deadAt.size) gone = false;
    else if (farewell !== null) gone = true;
    frame.visible = buds.visible = glow.visible = p.inMatch && !p.hidden && count > 0;
    buds.count = frame.visible ? count : 0;
    let shines = 0;
    const halo = (pos: THREE.Vector3, size: number, strength: number, solid = 0) => {
      dummy.position.copy(pos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      shine.setX(shines, strength);
      core.setX(shines, solid);
      glow.setMatrixAt(shines++, dummy.matrix);
    };
    let named = 0;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const flicker = (k: number) => (reduced ? 1 : 0.93 + 0.07 * Math.sin(now / 170 + k * 2.3));

    for (let k = 0; k < buds.count; k++) {
      const slot = layout.slots[k];
      const id = order[k];
      let bloom = 0;
      let scale = slot.size * (id ? 1 : 0.84);
      at.copy(slot.pos);
      let above = false; // its name goes over it, not down across the moon
      let dusk = 0; // 0..1 through the camera's way down
      if (id) {
        const since = now - born.get(id)!;
        bloom = reduced || since === Infinity ? 1 : smooth(since / LOTUS.bloom);
        scale *= 0.84 + 0.16 * bloom;
        scale *= 1 + 0.22 * bloom + (since > 0 && since < LOTUS.bloom * 2 ? Math.sin((since / (LOTUS.bloom * 2)) * Math.PI) * 0.35 : 0);
      }
      if (!reduced) at.x += Math.sin(now / 900 + k * 1.7) * slot.size * 0.035;
      let away = 0;
      let u = 0;
      let spark = 0;
      if (id && farewell !== null) {
        // Off the string and into a ring round the moon; on the way down they burn down to stars.
        away = THREE.MathUtils.clamp((farewell - 0.2 - k * 0.04) / 1.6, 0, 1);
        u = smooth(away);
        dusk = THREE.MathUtils.clamp((farewell - FAREWELL) / DESCENT, 0, 1);
        const n = Math.min(order.length, buds.count);
        const place = order.slice(0, n).map((_, j) => j).sort((a, b) => layout.slots[a].pos.x - layout.slots[b].pos.x).indexOf(k);
        const tan = Math.tan(THREE.MathUtils.degToRad(p.camera.fov / 2));
        const aspect = p.camera.aspect;
        // apparent size is taken from the farewell shot and held: the camera's way down would shrink them in a blink
        if (dusk === 0 || !(reach[k] > 0)) reach[k] = p.camera.position.distanceTo(at);
        const from = reach[k];
        const grown = 1 + 0.9 * Math.sin(Math.PI * 0.75 * u);
        // the ring clears the disc by a lantern's half height; taller than wide on an upright phone
        const clear = p.moonSize / tan + (slot.size * 1.3) / from / tan + 0.04;
        const ry = Math.min(0.55, clear * (aspect < 1 ? 1.3 : 1) * (n > 10 && place % 2 ? 1.4 : 1));
        const rx = Math.min(0.66, (clear * (n > 10 && place % 2 ? 1.4 : 1)) / aspect);
        // a few hug its upper half, from left to right; a crowd goes all the way round
        const turn = n === 1 ? 90 : n <= 6 ? 200 - (place * 220) / (n - 1) : 270 - ((place + 0.5) * 360) / n;
        const rad = THREE.MathUtils.degToRad(turn);
        above = Math.sin(rad) > 0.5;
        p2.copy(p.camera.position).addScaledVector(p.moon, 100).project(p.camera);
        const cx = THREE.MathUtils.clamp(p2.x, -0.92 + rx, 0.92 - rx);
        const cy = THREE.MathUtils.clamp(p2.y, -0.85 + ry, 0.78 - ry);
        p2.set(cx + rx * Math.cos(rad), cy + ry * Math.sin(rad), 0);
        // on the way down the stars drift up to the top of the screen, out of the village's way
        p2.y = THREE.MathUtils.lerp(p2.y, Math.max(p2.y, 0.74 + 0.1 * Math.sin(rad)), smooth(dusk));
        p0.copy(at).project(p.camera).setZ(0);
        // out to the side first, then up: round the moon, not across its face
        p1.set(cx + (Math.cos(rad) < -0.1 ? -1.3 : 1.3) * rx, p0.y, 0);
        bezier(at, u);
        // pulled close to the lens as they go, so no roof or tree comes between
        const dist = THREE.MathUtils.lerp(from, 6, u);
        at.set(at.x, at.y, 0.5).unproject(p.camera).sub(p.camera.position).normalize().multiplyScalar(dist).add(p.camera.position);
        scale *= (dist / from) * grown;
        spark = slot.size * (dist / from) * THREE.MathUtils.lerp(1.5, 0.6, smooth(dusk));
        scale *= 1 - smooth(dusk / 0.7);
      } else if (id && gone) scale = 0;
      dummy.position.copy(at);
      dummy.rotation.set(0, k * 2.4 + (reduced ? 0 : Math.sin(now / 1400 + k) * 0.25), 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      buds.setMatrixAt(k, dummy.matrix);
      open.setX(k, bloom);
      p0.copy(at).project(p.camera);
      if (p0.z < 1) [x0, y0, x1, y1] = [Math.min(x0, p0.x), Math.min(y0, -p0.y), Math.max(x1, p0.x), Math.max(y1, -p0.y)];
      // two strings hang closer together: smaller halos, or they run into one band
      // on the way out the sky is turning to night whatever hour the match ended
      const daylight = farewell === null ? p.daylight : p.daylight * (1 - u);
      if (bloom > 0 && scale > 0) {
        const near = layout.cords.length > 1 ? 0.75 : 1;
        halo(at, scale * (2.05 - 0.95 * daylight + 0.5 * u) * near, (0.7 - 0.6 * daylight) * bloom * flicker(k));
        if (daylight > 0) halo(at, scale * 1.55 * near, 0, -0.85 * daylight * bloom);
      }
      // the star it leaves behind: still there as the camera comes down, gone as it lands
      if (dusk > 0) halo(at, spark, smooth(dusk / 0.5) * (1 - 0.4 * smooth((dusk - 0.7) / 0.3)) * flicker(k), 0.9 * smooth(dusk / 0.6));

      // whose it is: as it opens, and again as it leaves
      let shown = 0;
      if (id && labelHost) {
        const since = now - born.get(id)!;
        // only once they have spread out, or the names pile up on the next lantern and the roof
        if (farewell !== null) shown = smooth((u - 0.85) / 0.15) * (1 - smooth(dusk / 0.2));
        else if (since >= 0 && since < LOTUS.name) shown = smooth(since / 250) * (1 - smooth((since - LOTUS.name + 500) / 500));
      }
      if (shown > 0 && buds.visible) {
        const span = (names[named] ??= labelHost!.appendChild(document.createElement('span')));
        p0.copy(at).setY(at.y + scale * (above ? 0.6 : -0.55)).project(p.camera);
        span.textContent = players.find((pl) => pl.id === id)?.name ?? '';
        span.style.cssText = `position:absolute;left:clamp(58px,${((p0.x + 1) / 2) * 100}%,calc(100% - 58px));top:${((1 - p0.y) / 2) * 100}%;transform:translate(-50%,${above ? -100 : farewell === null ? (named % 2) * 105 : 0}%);white-space:nowrap;padding:0 6px;border-radius:8px;background:rgba(24,16,12,.78);font-size:13px;font-weight:700;color:#fff3d6;opacity:${shown}`;
        named++;
      }
    }

    // The flames still on their way: an arc across the screen, out from the grave and up into their bud.
    if (buds.count && farewell === null && !reduced) {
      for (let k = 0; k < Math.min(order.length, buds.count); k++) {
        const t = (now - sent.get(order[k])!) / LOTUS.fly;
        if (!(t >= 0 && t < 1.2)) continue;
        const seat = players.findIndex((pl) => pl.id === order[k]);
        if (seat < 0) continue;
        const slot = layout.slots[k];
        p.grave(seat, p0);
        const fromDist = p.camera.position.distanceTo(p0);
        const toDist = p.camera.position.distanceTo(slot.pos);
        const behind = at.copy(p0).applyMatrix4(p.camera.matrixWorldInverse).z > 0;
        p0.project(p.camera);
        if (behind) p0.set(Math.sign(-p0.x) * 0.9, -0.95, 0);
        p0.set(THREE.MathUtils.clamp(p0.x, -0.95, 0.95), THREE.MathUtils.clamp(p0.y, -0.95, 0.9), 0);
        p2.copy(slot.pos).project(p.camera);
        const side = Math.sign(p0.x - p2.x) || 1;
        p1.set(THREE.MathUtils.clamp(p0.x + side * 0.14, -0.92, 0.92), (p0.y + p2.y) / 2 + 0.3, 0);
        for (let s = TRAIL; s >= 0; s--) {
          const raw = t - s * 0.022;
          if (raw < 0) continue;
          const u = THREE.MathUtils.lerp(Math.min(1, raw), smooth(raw), 0.5);
          if (s > 0 && raw >= 1) continue; // the tail has run into the bud
          bezier(at, u);
          const depth = THREE.MathUtils.lerp(fromDist, toDist, u);
          at.set(at.x, at.y, 0.5).unproject(p.camera).sub(p.camera.position).normalize().multiplyScalar(depth).add(p.camera.position);
          const size = slot.size * (depth / toDist);
          const fadeOut = 1 - smooth((t - 1) / 0.2);
          const tail = 1 - s / (TRAIL + 1);
          halo(at, size * (s === 0 ? 2.3 : 0.5 + 1.1 * tail), (s === 0 ? 1.1 : 0.5 * tail) * fadeOut, (s === 0 ? 1 : 0.85 * tail * tail) * fadeOut);
        }
      }
    }
    while (names.length > named) names.pop()!.remove();
    glow.count = frame.visible ? shines : 0;
    buds.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = true;
    open.needsUpdate = shine.needsUpdate = core.needsUpdate = true;
    // fractions of the screen, from the top left
    return x1 >= x0 ? { x: (x0 + 1) / 2, y: (y0 + 1) / 2, w: (x1 - x0) / 2, h: (y1 - y0) / 2 } : null;
  };

  const dispose = () => {
    scene.remove(frame, buds, glow);
    for (const g of [geo, quad, frame.geometry]) g.dispose();
    for (const m of [petal, glowMat, frameMat]) m.dispose();
    buds.dispose();
    glow.dispose();
    names.forEach((n) => n.remove());
  };

  return { buds, glow, frame, born, order, update, dispose };
}
