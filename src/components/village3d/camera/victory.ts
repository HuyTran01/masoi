import * as THREE from 'three';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Player } from '../../../types/game';
import { didPlayerWin } from '../../../game/rules';

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the result sheet leaves free: the wider side of it, or the strip above a bottom sheet. */
export function freeArea(w: number, h: number, sheet: { left: number; right: number; top: number; width: number } | null): Area {
  if (!sheet) return { x: 0, y: 0, w, h };
  if (sheet.width >= w * 0.75) return { x: 0, y: 0, w, h: Math.max(80, sheet.top) };
  return sheet.left > w - sheet.right ? { x: 0, y: 0, w: sheet.left, h } : { x: sheet.right, y: 0, w: w - sheet.right, h };
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Camera across the fire from the winners (they face it, so they face us), as close as keeps them all inside the
 * free area; `offX`/`offY` are the view offset that moves them from the screen centre into that area.
 */
export function frameWinners(spots: ReadonlyArray<{ x: number; z: number }>, free: Area, view: { w: number; h: number; fov: number }) {
  const cx = spots.reduce((s, p) => s + p.x, 0) / spots.length;
  const cz = spots.reduce((s, p) => s + p.z, 0) / spots.length;
  const azimuth = Math.hypot(cx, cz) > 0.8 ? Math.atan2(-cx, -cz) : 0;
  const elevation = 0.36;
  const look = new THREE.Vector3(cx, 1.1, cz);
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const side = new THREE.Vector3().crossVectors(UP, dir).normalize().multiplyScalar(0.6);
  const points = spots.flatMap((p) =>
    [0, 2.2].flatMap((y) => [-1, 1].map((k) => new THREE.Vector3(p.x, y, p.z).addScaledVector(side, k)))
  );
  const camera = new THREE.PerspectiveCamera(view.fov, view.w / view.h, 0.12, 520);
  const v = new THREE.Vector3();
  const box = (dist: number) => {
    camera.position.copy(look).addScaledVector(dir, dist);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      v.copy(p).project(camera);
      const x = ((v.x + 1) / 2) * view.w;
      const y = ((1 - v.y) / 2) * view.h;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    return { x0, x1, y0, y1 };
  };
  let [near, far] = [4.5, 80];
  for (let i = 0; i < 18; i++) {
    const mid = (near + far) / 2;
    const b = box(mid);
    if (b.x1 - b.x0 <= free.w * 0.94 && b.y1 - b.y0 <= free.h * 0.88) far = mid;
    else near = mid;
  }
  const b = box(far);
  return {
    pos: camera.position.clone(),
    look,
    offX: (b.x0 + b.x1) / 2 - (free.x + free.w / 2),
    offY: (b.y0 + b.y1) / 2 - (free.y + free.h / 2),
  };
}

/**
 * Clears the stage for the winners: no ghosts, no losers sitting between them and the camera, and the spare effect
 * light (always in the scene, so no shader recompile) throws fire colour on them. Seat visibility resets every frame.
 */
export function stageWinners(
  seats: readonly AgrouSeatVisual[],
  players: readonly Player[],
  winner: string,
  camera: THREE.Camera,
  light: THREE.PointLight
) {
  const won = players.map((p) => p.isAlive && didPlayerWin(p, winner));
  const dist = (i: number) => Math.hypot(seats[i].homePos.x - camera.position.x, seats[i].homePos.z - camera.position.z);
  const nearest = Math.min(...players.flatMap((_, i) => (won[i] ? [dist(i)] : [])));
  let [x, z, n] = [0, 0, 0];
  players.forEach((_, i) => {
    seats[i].ghostGroup.visible = false;
    if (won[i]) [x, z, n] = [x + seats[i].homePos.x, z + seats[i].homePos.z, n + 1];
    else if (Number.isFinite(nearest) && dist(i) < nearest - 0.5) seats[i].group.visible = false;
  });
  if (!n) return;
  light.color.setHex(0xffa95c);
  light.position.set((x / n) * 0.45, 2.2, (z / n) * 0.45);
  light.intensity = 14;
}

/** Winners bounce with both arms up; reduced motion keeps the arms up and still. */
export function celebrate(seat: AgrouSeatVisual, elapsed: number, i: number, instant: boolean) {
  const wave = instant ? 0 : Math.sin(elapsed * 7 + i * 1.7);
  seat.rightArm.rotation.set(-2.6 + wave * 0.25, 0, 0.35);
  seat.leftArm.rotation.set(-2.6 - wave * 0.25, 0, -0.35);
  if (!instant) seat.bodyGroup.position.y += Math.abs(Math.sin(elapsed * 4.2 + i * 1.3)) * 0.16;
}
