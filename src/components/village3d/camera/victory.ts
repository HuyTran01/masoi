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

/** Where a stool's tombstone stands: just outside it, away from the fire. */
export function stelePoint(p: { x: number; z: number }, out = 0.8) {
  const k = 1 + out / Math.max(1, Math.hypot(p.x, p.z));
  return { x: p.x * k, z: p.z * k };
}

/**
 * Who the result shot is about: the living winners; if none (the Tanner wins by being hanged), the fallen winner's
 * stool and tombstone; with no winner at all, the whole village.
 */
export function resultFocus(players: readonly Player[], winner: string) {
  const won = players.flatMap((p, i) => (didPlayerWin(p, winner) ? [i] : []));
  const living = won.filter((i) => players[i].isAlive);
  if (living.length) return { seats: living, fallen: false };
  return { seats: won.length ? won : players.map((_, i) => i), fallen: won.length > 0 };
}

/**
 * Camera across the fire from the winners (they face it, so they face us), as close as keeps them all inside the
 * free area; `offX`/`offY` are the view offset that moves them from the screen centre into that area.
 * `fallen`: stand outside their stool instead, tombstone in front and the village sitting behind it.
 */
export function frameWinners(
  spots: ReadonlyArray<{ x: number; z: number }>,
  free: Area,
  view: { w: number; h: number; fov: number },
  fallen = false,
  elevationOverride?: number
) {
  const cx = spots.reduce((s, p) => s + p.x, 0) / spots.length;
  const cz = spots.reduce((s, p) => s + p.z, 0) / spots.length;
  const facing = fallen ? 1 : -1;
  const azimuth = Math.hypot(cx, cz) > 0.8 ? Math.atan2(facing * cx, facing * cz) : 0;
  const elevation = elevationOverride ?? (fallen ? 0.42 : 0.36);
  const look = new THREE.Vector3(cx, fallen ? 0.8 : 1.1, cz);
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const side = new THREE.Vector3().crossVectors(UP, dir).normalize().multiplyScalar(0.6);
  // The stele stands outside the stool, lower on screen: frame it too.
  const framed = fallen ? spots.flatMap((p) => [p, stelePoint(p)]) : spots;
  const points = framed.flatMap((p) =>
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
  let [near, far] = [fallen ? 6.2 : 4.5, 80]; // fallen: keep some village in the picture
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
 * Clears the stage for the result: no ghosts, no rings or head markers left from play, no losers sitting between the
 * winners and the camera, and the spare effect light (always in the scene, so no shader recompile) throws fire colour
 * on the winners or on their tombstone. Everything here is reset every frame by the seat update.
 */
export function stageWinners(
  seats: readonly AgrouSeatVisual[],
  players: readonly Player[],
  winner: string,
  camera: THREE.Camera,
  light: THREE.PointLight
) {
  const focus = resultFocus(players, winner);
  const cheering = !focus.fallen && focus.seats.every((i) => players[i].isAlive);
  const dist = (i: number) => Math.hypot(seats[i].homePos.x - camera.position.x, seats[i].homePos.z - camera.position.z);
  const nearest = cheering ? Math.min(...focus.seats.map(dist)) : 0;
  let [x, z] = [0, 0];
  players.forEach((_, i) => {
    const s = seats[i];
    for (const mark of [s.ghostGroup, s.haloRing, s.sealMesh, s.shieldRing, s.loverHeart, s.mayorCrownGroup, s.angerAuraGroup, s.happyAuraGroup]) {
      mark.visible = false;
    }
    if (focus.seats.includes(i)) {
      [x, z] = [x + s.homePos.x, z + s.homePos.z];
      if (focus.fallen) s.group.visible = false; // the stool is empty, only the tombstone speaks
    } else if (cheering && dist(i) < nearest - 0.5) s.group.visible = false;
  });
  if (!cheering && !focus.fallen) return;
  [x, z] = [x / focus.seats.length, z / focus.seats.length];
  light.color.setHex(0xffa95c);
  if (focus.fallen) {
    const out = 1 + 1.8 / Math.max(1, Math.hypot(x, z)); // just outside the tombstone, on the camera's side
    light.position.set(x * out, 1.7, z * out);
    light.intensity = 16;
  } else {
    light.position.set(x * 0.45, 2.2, z * 0.45);
    light.intensity = 14;
  }
}

/** Winners bounce with both arms up; reduced motion keeps the arms up and still. */
export function celebrate(seat: AgrouSeatVisual, elapsed: number, i: number, instant: boolean) {
  const wave = instant ? 0 : Math.sin(elapsed * 7 + i * 1.7);
  seat.rightArm.rotation.set(-2.6 + wave * 0.25, 0, 0.35);
  seat.leftArm.rotation.set(-2.6 - wave * 0.25, 0, -0.35);
  if (!instant) seat.bodyGroup.position.y += Math.abs(Math.sin(elapsed * 4.2 + i * 1.3)) * 0.16;
}
