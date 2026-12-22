/** Public death: thin golden strings pull the puppet up, then snap. The same for every cause. */
import * as THREE from 'three';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Player } from '../../../types/game';
import { DEATH, strings } from '../deathTimeline';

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
      // nothing over the body may hint at the cause (a lover's heart) or cover the fall (the new spirit)
      seat.loverHeart.visible = false;
      if (seat.deathT < DEATH.steleTo) seat.ghostGroup.visible = false;
      if (n >= lines.length) continue;
      const s = strings(seat.deathT);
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
  };
  const dispose = () => {
    geo.dispose();
    mat.dispose();
    for (const l of lines) scene.remove(l);
  };
  return { update, dispose };
}
