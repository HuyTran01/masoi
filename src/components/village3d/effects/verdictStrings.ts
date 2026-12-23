/** Public death: thin golden strings pull the puppet up, then snap; the village watches. The same for every cause. */
import * as THREE from 'three';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Player } from '../../../types/game';
import { hungClock, strings } from '../deathTimeline';

const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

const POOL = 4; // ponytail: at most four public deaths at once get strings (lynch + lover is two)

export function createVerdictStrings(scene: THREE.Scene) {
  const geo = new THREE.CylinderGeometry(0.018, 0.018, 1, 4).translate(0, 0.5, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffc21a, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const lines = Array.from({ length: POOL * 3 }, () => {
    const line = new THREE.Mesh(geo, mat);
    line.visible = false;
    scene.add(line);
    return line;
  });
  const at = new THREE.Vector3();

  const update = (ids: readonly string[] | null, players: readonly Player[], seats: readonly AgrouSeatVisual[]) => {
    let n = 0;
    for (const id of ids ?? []) {
      const i = players.findIndex((p) => p.id === id);
      const seat = seats[i];
      if (!seat || players[i].isAlive) continue;
      // nothing over the body may hint at the cause (a lover's heart)
      seat.loverHeart.visible = false;
      if (n >= lines.length) continue;
      const s = strings(hungClock(seat.deathT));
      if (reducedMotion?.matches || s.opacity <= 0) continue; // reduced motion: only the 0.15s fade
      mat.opacity = s.opacity * 0.95;
      // head and both hands
      for (const [part, y] of [[seat.headGroup, 0.3], [seat.leftArm, -0.55], [seat.rightArm, -0.55]] as const) {
        part.localToWorld(at.set(0, y, part === seat.headGroup ? 0 : 0.12));
        const line = lines[n++];
        line.position.set(at.x, at.y + s.lift, at.z);
        line.scale.y = 7;
        line.visible = true;
      }
    }
    for (; n < lines.length; n++) lines[n].visible = false;

    // no spirit drifts across the fall or the watchers
    if (ids?.length && !reducedMotion?.matches) for (const seat of seats) seat.ghostGroup.visible = false;

    // the living turn and look up at the (first) one on the strings
    const hung = seats[players.findIndex((p) => !p.isAlive && ids?.includes(p.id))];
    if (!hung || reducedMotion?.matches) return;
    const k = THREE.MathUtils.clamp(hung.deathT / 0.35, 0, 1);
    seats.forEach((seat, i) => {
      if (!players[i]?.isAlive) return;
      const to = Math.atan2(hung.homePos.x - seat.group.position.x, hung.homePos.z - seat.group.position.z) - seat.group.rotation.y - seat.bodyGroup.rotation.y;
      const yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(to), Math.cos(to)), -1.6, 1.6);
      seat.torsoGroup.rotation.y += (yaw * 0.45 - seat.torsoGroup.rotation.y) * k; // half the turn from the waist
      seat.headGroup.rotation.y += (yaw * 0.55 - seat.headGroup.rotation.y) * k;
      seat.headGroup.rotation.x += (-0.3 - seat.headGroup.rotation.x) * k;
    });
  };
  const dispose = () => {
    geo.dispose();
    mat.dispose();
    for (const l of lines) scene.remove(l);
  };
  return { update, dispose };
}
