/**
 * The camera of a public death: off the fire-to-victim line by 50-80 degrees (the face in three-quarter, the neighbours
 * behind, the fire at the edge), on whichever side shows more of the living. Pure: seats and screen in, shot out.
 */
import * as THREE from 'three';

type Spot = { x: number; z: number };

/** The hanged puppet, metres above the ground: dangling feet, hat top, and the middle the camera looks at. */
export const HANG_FEET = 1.45;
export const HANG_TOP = 3.7;
const HUNG = { feet: HANG_FEET, mid: 1.85, top: HANG_TOP };
/** The wolves' victim, still on their stool: the same kind of shot, lower (face in three-quarter). */
export const BITTEN = { feet: 0.3, mid: 1.15, top: 2.1 };
/** On a tall phone the camera steps back, so the wolves beside the victim stay in the picture. */
export const BITTEN_TALL = { feet: 0, mid: 1.15, top: 2.4 };
/** What a sight line may not cross: the fire, another seated puppet, an empty stool with its stele. */
export const FIRE = { r: 1.2, h: 2.2 };
export const SITTER = { r: 0.55, h: 2 };
export const STOOL = { r: 0.4, h: 0.9 };
/** The stele stands this far behind its stool. */
const STELE_OUT = 0.55;

const DEG = Math.PI / 180;
const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

export function frameVerdict(
  spots: readonly Spot[],
  alive: readonly boolean[],
  victims: readonly number[],
  view: { w: number; h: number; fov: number },
  subject = HUNG
) {
  const { w, h } = view;
  const one = victims.length === 1;
  const cx = victims.reduce((s, i) => s + spots[i].x, 0) / victims.length;
  const cz = victims.reduce((s, i) => s + spots[i].z, 0) / victims.length;
  const first = spots[victims[0]];
  const inward = Math.atan2(-first.x, -first.z); // azimuth from the (first) victim to the fire
  const look = new THREE.Vector3(cx, subject.mid, cz);
  const tan = Math.tan((view.fov * DEG) / 2);
  const base = (subject.top - subject.feet) / (2 * tan); // distance at which the puppet would fill the screen

  const camera = new THREE.PerspectiveCamera(view.fov, w / h, 0.12, 520);
  const v = new THREE.Vector3();
  const screen = (x: number, y: number, z: number) => {
    v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const depth = -v.z;
    v.applyMatrix4(camera.projectionMatrix);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, depth };
  };
  const inFrame = (p: { x: number; y: number; depth: number }, edge = 0.04) =>
    p.depth > 0 && p.x > w * edge && p.x < w * (1 - edge) && p.y > h * edge && p.y < h * (1 - edge);

  const obstacles = [{ x: 0, z: 0, ...FIRE, seat: -1 }, ...spots.map((s, i) => ({ x: s.x, z: s.z, ...(alive[i] ? SITTER : STOOL), seat: i }))];
  const clear = (from: THREE.Vector3, victim: number) =>
    [subject.feet + 0.4, subject.mid, subject.top - 0.4].every((y) =>
      obstacles.every((o) => {
        if (o.seat === victim) return true;
        // closest point of the sight line to the obstacle's axis, then how high the line passes there
        const dx = spots[victim].x - from.x;
        const dz = spots[victim].z - from.z;
        const t = Math.max(0, Math.min(1, ((o.x - from.x) * dx + (o.z - from.z) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(from.x + dx * t - o.x, from.z + dz * t - o.z) > o.r || from.y + (y - from.y) * t > o.h;
      })
    );

  /** On screen: the column a puppet at `s` fills, `half` metres to each side, from the ground up to `height`. */
  const column = (s: Spot, half: number, height: number) => {
    const foot = screen(s.x, 0, s.z);
    const head = screen(s.x, height, s.z);
    const wide = (half / (foot.depth * tan)) * (h / 2);
    return { x0: foot.x - wide, x1: foot.x + wide, y0: head.y, y1: foot.y, depth: foot.depth };
  };
  /** Is a living sitter in front of the hung puppet, its stool, or the body once it lies beside it? */
  const covered = (victim: number) => {
    const at = spots[victim];
    const k = 1.1 / (Math.hypot(at.x, at.z) || 1);
    const lying = { x: at.x + at.z * k, z: at.z - at.x * k }; // it falls to the puppet's right, along the ring
    const parts = [column(at, 0.7, subject.top), column(lying, 0.7, 0.7)];
    return spots.some((s, i) => {
      if (!alive[i] || victims.includes(i)) return false;
      const o = column(s, SITTER.r * 0.8, SITTER.h);
      return o.depth > 0 && parts.some((p) => o.depth < p.depth - 0.3 && o.x0 < p.x1 && o.x1 > p.x0 && o.y0 < p.y1 - (p.y1 - p.y0) * 0.1 && o.y1 > p.y0);
    });
  };

  /** Both ends of the swing (see animateSeat: 0.35m sideways, 0.5m along the line to the fire), arms included. */
  const swingFits = (s: Spot) => {
    const r = Math.hypot(s.x, s.z) || 1;
    const [ix, iz] = [-s.x / r, -s.z / r];
    return [-1, 1].every((k) => {
      const c = column({ x: s.x + k * (0.35 * iz - 0.5 * ix), z: s.z - k * (0.35 * ix + 0.5 * iz) }, 0.45, subject.top - 0.6);
      return c.x0 > 0 && c.x1 < w;
    });
  };

  let best: { score: number; pos: THREE.Vector3; offX: number; groundY: number } | null = null;
  const azimuths = one ? range(50, 80, 5).flatMap((a) => [inward + a * DEG, inward - a * DEG]) : range(0, 345, 15).map((a) => inward + a * DEG);
  const fractions = one ? [0.35, 0.32, 0.38, 0.31] : [0.35, 0.27, 0.21, 0.16, 0.12, 0.09];
  const elevations = one ? [0.2, 0.3, 0.42, 0.55, 0.7] : [0.25, 0.45, 0.7];
  for (const azimuth of azimuths)
    for (const fraction of fractions)
      for (const elevation of elevations)
        for (const shift of [0, -0.2, 0.2, -0.3, 0.3]) {
          const dist = base / fraction;
          const pos = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation))
            .multiplyScalar(dist)
            .add(look);
          camera.position.copy(pos);
          camera.lookAt(look);
          camera.setViewOffset(w, h, shift * w, 0, w, h);
          camera.updateMatrixWorld();

          let ok = true;
          let tall = 0;
          for (const i of victims) {
            const feet = screen(spots[i].x, subject.feet, spots[i].z);
            const top = screen(spots[i].x, subject.top, spots[i].z);
            tall = (feet.y - top.y) / h;
            ok &&= inFrame(feet) && inFrame(top, 0.08) && feet.x > w * 0.19 && feet.x < w * 0.81 && clear(pos, i);
            if (one) ok &&= !covered(i);
            if (one) ok &&= tall >= 0.305 && tall <= 0.395;
          }
          if (!ok) continue;

          const vx = screen(cx, subject.mid, cz).x;
          let score = 0;
          let watching = 0;
          spots.forEach((s, i) => {
            if (victims.includes(i)) return;
            const p = screen(s.x, 1.5, s.z);
            const near = Math.hypot(s.x - pos.x, s.z - pos.z) < 2;
            if (near) score -= 20; // a huge head in the foreground
            if (alive[i] && inFrame(p)) watching++;
            if (p.depth < dist * 0.6 && inFrame(p, 0)) score -= 8; // a back filling the foreground
          });
          score += Math.min(watching, 4) * 10 + (watching >= (w > h ? 2 : 1) ? 40 : 0); // someone must be watching
          const fire = screen(0, 0.8, 0);
          if (inFrame(fire, 0)) score -= Math.abs(fire.x - vx) < w * 0.25 ? 14 : Math.abs(fire.x - w / 2) < w * 0.3 ? 8 : 0;
          if (one) score -= Math.abs(Math.abs(Math.atan2(Math.sin(azimuth - inward), Math.cos(azimuth - inward))) / DEG - 65) / 15;
          score += tall * 10 - (one ? Math.abs(shift) * 5 : 0) - Math.abs(elevation - 0.25) * 2;
          // the swing stays whole on screen, even if nobody else then fits (four seats on a phone)
          if (one && !swingFits(spots[victims[0]])) score -= 100;
          if (!best || score > best.score) best = { score, pos, offX: shift * w, groundY: screen(cx, 0.5, cz).y }; // groundY: the stele on screen
        }
  // ponytail: a crowded table with no clean line (never in the tested rings) gets a plain shot from above
  const shot = { look, ...(best ?? { pos: look.clone().add(new THREE.Vector3(0, base / 0.3, base / 0.6)), offX: 0, groundY: h / 2 }), found: Boolean(best) };
  return {
    ...shot,
    // how far each victim's stele turns (from facing the fire) to show its carved number to the camera
    steleYaw: victims.map((i) => {
      const s = spots[i];
      const out = 1 + STELE_OUT / (Math.hypot(s.x, s.z) || 1);
      const turn = Math.atan2(shot.pos.x - s.x * out, shot.pos.z - s.z * out) - (-Math.atan2(s.z, s.x) - Math.PI / 2);
      return Math.atan(Math.tan(turn)); // carved on both sides: never more than a quarter turn
    }),
  };
}
