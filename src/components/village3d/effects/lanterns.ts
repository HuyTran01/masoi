/**
 * Hoa đăng: one paper lotus lantern on the Sân Đình pond for each villager the whole village knows is dead.
 * Public facts only (seat, alive or not, game over), so every screen lights the same lantern at the same moment.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Player } from '../../../types/game';
import { SAN_DINH_POND as POND, SAN_DINH_WATER_Y } from '../vietnamMapsMath';

/** Ms. `delay`: from the death to the candle, once the stele has stood up. */
export const LANTERN = { delay: 2600, drift: 4500, riseAfter: 1500, riseStep: 450, rise: 14000 } as const;

const FLOAT_Y = SAN_DINH_WATER_Y + 0.06; // above the lily pads
const GLOW_R = 0.9;
const HALO_R = 0.3;
const FLAME_Y = 0.42;
const POND_SCALE = 1.65;
const pondDist = (x: number, z: number) => Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);

/**
 * One resting place per seat, each as far from the earlier ones as the water allows, so a short match is spread
 * out too. Kept to the side of the pond a tall phone still shows.
 */
export const LANTERN_SLOTS: ReadonlyArray<readonly [number, number]> = (() => {
  const free: [number, number][] = [];
  for (let x = 4.1; x <= 8; x += 0.08) for (let z = -17.9; z <= -15.2; z += 0.08) if (pondDist(x, z) < 0.86) free.push([x, z]);
  const out: [number, number][] = [[5.2, -15.7]];
  while (out.length < 20) {
    const room = (p: [number, number]) => Math.min(...out.map(([x, z]) => Math.hypot(p[0] - x, p[1] - z)));
    out.push(free.reduce((best, p) => (room(p) > room(best) ? p : best)));
  }
  return out;
})();

/**
 * Where a lantern is set down: up and left of its place on screen, along the water (a drift straight at the camera
 * is flattened to nothing by the low view).
 */
function bank(x: number, z: number): [number, number] {
  let [bx, bz] = [x - 1.8, z + 0.9];
  while (pondDist(bx, bz) > 0.93) [bx, bz] = [bx + (x - bx) * 0.05, bz + (z - bz) * 0.05];
  return [bx, bz];
}

function paint(geo: THREE.BufferGeometry, color: (y: number, r: number) => THREE.Color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const p = g.getAttribute('position');
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) color(p.getY(i), Math.hypot(p.getX(i), p.getZ(i))).toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** A paper lotus: a flat vermilion ring on the water, an upright lit ring cupping the candle. */
function lanternGeometry() {
  const petals = (n: number, mid: [number, number], tip: [number, number], wide: number, turn: number, from: number, to: number) =>
    Array.from({ length: n }, (_, i) => {
      const g = new THREE.BufferGeometry();
      // prettier-ignore
      g.setAttribute('position', new THREE.Float32BufferAttribute([
        0.04, 0.02, 0,  mid[0], mid[1], -wide / 2,  mid[0], mid[1], wide / 2,
        mid[0], mid[1], -wide / 2,  tip[0], tip[1], 0,  mid[0], mid[1], wide / 2,
      ], 3));
      g.rotateY((i / n) * Math.PI * 2 + turn);
      const [low, high] = [new THREE.Color(from), new THREE.Color(to)];
      return paint(g, (y) => low.clone().lerp(high, Math.min(1, y / tip[1])));
    });
  const flat = (hex: number) => () => new THREE.Color(hex);
  const parts = [
    // a leaf under it, so it reads as afloat
    paint(new THREE.CircleGeometry(0.36, 11, 0.3, Math.PI * 1.85).rotateX(-Math.PI / 2), flat(0x2c6a4a)),
    ...petals(8, [0.3, 0.1], [0.43, 0.25], 0.31, 0, 0xffa050, 0xd81f26),
    ...petals(9, [0.22, 0.15], [0.22, 0.38], 0.27, 0.3, 0xfff6c0, 0xff8a30),
    paint(new THREE.CircleGeometry(0.2, 9).rotateX(-Math.PI / 2), flat(0xffc24a)),
    paint(new THREE.CylinderGeometry(0.045, 0.05, 0.18, 6).translate(0, 0.09, 0), flat(0xfff1d0)),
    paint(new THREE.OctahedronGeometry(0.055, 0).scale(1, 2.2, 1).translate(0, FLAME_Y, 0), (y) =>
      new THREE.Color(0xff9a1f).lerp(new THREE.Color(0xfffbe0), THREE.MathUtils.clamp((y - 0.2) / 0.14, 0, 1))),
  ];
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/** A free part of the screen, in fractions of its width and height from the top left. */
export interface SkyArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

const _ndc = new THREE.Vector3();

/**
 * Where a lantern is while it leaves: it climbs the free part of the screen and goes off the top, getting smaller.
 * It starts from its place on the water when that is in view, else from the foot of the free part. Moves `pos`
 * (world) and returns the scale; the camera is never touched.
 */
function fly(pos: THREE.Vector3, pondScale: number, r: number, i: number, area: SkyArea, camera: THREE.PerspectiveCamera) {
  camera.updateMatrixWorld();
  const spread = (i * 0.618 + 0.11) % 1;
  // up both sides of the free part, leaving the winners in its middle in view
  const across = spread < 0.5 ? 0.04 + spread * 0.36 : 0.6 + spread * 0.36;
  const left = area.x * 2 - 1;
  const top = 1 - area.y * 2;
  const bottom = 1 - (area.y + area.h) * 2;
  let x = left + area.w * 2 * across;
  let y = bottom + (top - bottom) * (0.25 + 0.3 * ((i * 0.381) % 1));
  let depth = 8;
  _ndc.copy(pos).project(camera);
  const seen = _ndc.z < 1 && _ndc.x > left && _ndc.x < left + area.w * 2 && _ndc.y > bottom && _ndc.y < top;
  if (seen) [x, y, depth] = [_ndc.x, _ndc.y, camera.position.distanceTo(pos)];
  x += Math.sin(r * 9 + i) * 0.06 * r;
  y += (top + 0.25 - y) * r ** 1.25;
  depth += 8 * r;
  _ndc.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
  // the camera looks down: a far point low on screen would be under the yard, so come closer instead
  if (_ndc.y < 0) depth = Math.min(depth, Math.max(1, camera.position.y - 0.7) / -_ndc.y);
  _ndc.multiplyScalar(depth).add(camera.position);
  // on screen `px` wide, whatever the depth
  const tall = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const start = Math.min(0.075, area.h * 0.35, 0.09 * camera.aspect); // a phone: thin strip, narrow screen
  const px = THREE.MathUtils.lerp(start, start / 3, r); // of the screen height
  const inSky = (px * depth * tall) / 0.86;
  const lift = Math.min(1, r / 0.12);
  if (seen) pos.lerp(_ndc, lift);
  else pos.copy(_ndc);
  return seen ? THREE.MathUtils.lerp(pondScale, inSky, lift) : inSky * lift;
}

export function createLanterns(scene: THREE.Scene, waterGlow: boolean) {
  const body = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  let geo: THREE.BufferGeometry = lanternGeometry();
  const materials: THREE.Material[] = [body];
  const glowStrength = { value: 1 };
  const haloStrength = { value: 1 };
  if (waterGlow) {
    // Second group of the same instance: the light on the water (white, gone as soon as the lantern leaves the
    // surface) and a halo round the flame that always faces the camera (black), so it still reads up in the sky.
    const flat = (hex: number) => () => new THREE.Color(hex);
    const lantern = geo;
    const glow = [
      paint(new THREE.CircleGeometry(GLOW_R, 20).rotateX(-Math.PI / 2), flat(0xffffff)),
      paint(new THREE.PlaneGeometry(HALO_R * 2, HALO_R * 2), flat(0x000000)),
    ];
    const both = mergeGeometries(glow)!;
    geo = mergeGeometries([lantern, both], true)!;
    [lantern, both, ...glow].forEach((g) => g.dispose());
    materials.push(
      new THREE.ShaderMaterial({
        uniforms: { uStrength: glowStrength, uHalo: haloStrength, uColor: { value: new THREE.Color(0xff9a3c) }, uTop: { value: FLOAT_Y + 0.05 } },
        vertexShader: `
          attribute vec3 color;
          uniform float uTop;
          varying vec2 vP;
          varying float vWater;
          void main() {
            vec4 mv;
            vWater = step(0.5, color.r);
            if (color.r > 0.5) {
              vP = position.xz / ${GLOW_R.toFixed(2)};
              float onWater = clamp(1.0 - (instanceMatrix[3].y - uTop) * 4.0, 0.0, 1.0);
              mv = modelViewMatrix * instanceMatrix * vec4(position * onWater * vec3(1.0, 1.0, 1.35), 1.0);
            } else {
              vP = position.xy / ${HALO_R.toFixed(2)};
              mv = modelViewMatrix * instanceMatrix * vec4(0.0, ${FLAME_Y.toFixed(2)}, 0.0, 1.0);
              mv.xy += position.xy * length(instanceMatrix[0].xyz);
              mv.z += 0.3; // in front of its own petals
            }
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uStrength, uHalo;
          uniform vec3 uColor;
          varying vec2 vP;
          varying float vWater;
          void main() {
            float a = max(1.0 - length(vP), 0.0);
            gl_FragColor = vec4(uColor * a * a * mix(uHalo, uStrength, vWater), 1.0);
            #include <colorspace_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
  }
  const mesh = new THREE.InstancedMesh(geo, waterGlow ? materials : body, LANTERN_SLOTS.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; // they drift and fly: a cached bounding sphere would cull them
  mesh.count = 0;
  scene.add(mesh);

  const seenAlive = new Set<string>();
  /** Player id to the moment its candle is lit (-Infinity: it was already floating when this screen arrived). */
  const born = new Map<string, number>();
  let watched = false; // this screen saw the match before it ended
  let riseAt: number | null = null;
  let dim = 1;
  const dummy = new THREE.Object3D();

  const update = (
    players: readonly Player[],
    { title, winner, here, isDay, now, dt, reduced, camera, sky }: {
      title: boolean; winner: unknown; here: boolean; isDay: boolean; now: number; dt: number; reduced: boolean;
      camera: THREE.PerspectiveCamera;
      /** What the result sheet leaves free of the screen; read only while they fly. */
      sky: () => SkyArea;
    }
  ) => {
    if (title) {
      seenAlive.clear();
      born.clear();
      watched = false;
    } else {
      // ponytail: timed from the frame that first shows the death; a hidden tab lights late and catches up on return
      for (const p of players) {
        if (p.isAlive) {
          seenAlive.add(p.id);
          born.delete(p.id);
        } else if (!born.has(p.id)) born.set(p.id, seenAlive.has(p.id) ? now + LANTERN.delay : -Infinity);
      }
    }
    if (!winner) {
      watched ||= !title;
      riseAt = null;
    } else riseAt ??= watched ? now + LANTERN.riseAfter : Infinity;

    let n = 0;
    // the result screen looks down at the yard: there is no sky in it unless the flight is laid out on screen
    const area = riseAt !== null && now > riseAt ? sky() : null;
    players.forEach((p, i) => {
      const lit = born.get(p.id);
      const slot = LANTERN_SLOTS[i];
      if (title || !slot || p.isAlive || lit === undefined || now < lit) return;
      const age = now - lit;
      const k = reduced ? 1 : 1 - (1 - Math.min(1, age / LANTERN.drift)) ** 2;
      const [bx, bz] = bank(...(slot as [number, number]));
      const t = reduced ? 0 : now / 1000;
      const r = reduced || !area ? 0 : THREE.MathUtils.clamp((now - riseAt! - i * LANTERN.riseStep) / LANTERN.rise, 0, 1);
      if (r >= 1) return;
      let scale = (reduced ? 1 : Math.min(1, age / 500)) * POND_SCALE;
      dummy.position.set(bx + (slot[0] - bx) * k, FLOAT_Y + Math.sin(t * 1.7 + i * 2.1) * 0.02, bz + (slot[1] - bz) * k);
      if (r > 0) scale = fly(dummy.position, scale, r, i, area!, camera);
      dummy.rotation.y = i * 2.4 + Math.sin(t * 0.35 + i) * 0.4;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(n++, dummy.matrix);
    });
    mesh.count = n;
    mesh.visible = here && n > 0;
    mesh.instanceMatrix.needsUpdate = true;

    dim = THREE.MathUtils.damp(dim, isDay ? 0 : 1, 3, dt);
    body.color.setScalar(0.84 + 0.16 * dim);
    const flicker = reduced ? 0 : Math.sin(now / 230) * 0.04;
    glowStrength.value = 0.25 + 0.6 * dim + flicker;
    haloStrength.value = 0.08 + 0.42 * dim + flicker;
  };

  const dispose = () => {
    scene.remove(mesh);
    geo.dispose();
    materials.forEach((m) => m.dispose());
    mesh.dispose();
  };

  return { mesh, born: born as ReadonlyMap<string, number>, update, dispose };
}
