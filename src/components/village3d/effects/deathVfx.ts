import * as THREE from 'three';
import type { Frame, SeatRig } from '../scene/types';

/** Night death short film: claw slash, poison mist, broken heart and spotlight. */
export function createDeathVfx(scene: THREE.Scene) {
  const deathVfxGroup = new THREE.Group();
  deathVfxGroup.visible = false;
  scene.add(deathVfxGroup);

  const deathSpotlight = new THREE.PointLight(0xff3344, 0, 14, 1.4);
  deathSpotlight.position.set(0, 2.8, 0);
  deathVfxGroup.add(deathSpotlight);

  // Crimson Werewolf Claw Slash arcs (3 diagonal razor ribbons)
  const deathClawGroup = new THREE.Group();
  const clawSlashMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
  });
  const clawSlashGeo = new THREE.BoxGeometry(0.08, 1.65, 0.04);
  for (let s = -1; s <= 1; s++) {
    const slash = new THREE.Mesh(clawSlashGeo, clawSlashMat);
    slash.position.set(s * 0.24, 1.15, 0.25);
    slash.rotation.z = -0.62;
    deathClawGroup.add(slash);
  }
  deathClawGroup.visible = false;
  deathVfxGroup.add(deathClawGroup);

  // Glowing Green Witch Poison Cloud + Shattering Potion Vial
  const deathPoisonGroup = new THREE.Group();
  const poisonMistMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.72,
  });
  const poisonCloudGeo = new THREE.DodecahedronGeometry(0.28, 0);
  const poisonOrbs: THREE.Mesh[] = [];
  for (let k = 0; k < 10; k++) {
    const orb = new THREE.Mesh(poisonCloudGeo, poisonMistMat);
    const a = (k / 10) * Math.PI * 2;
    orb.position.set(Math.cos(a) * 0.65, 0.5 + (k % 3) * 0.42, Math.sin(a) * 0.65);
    deathPoisonGroup.add(orb);
    poisonOrbs.push(orb);
  }
  deathPoisonGroup.visible = false;
  deathVfxGroup.add(deathPoisonGroup);

  // Cupid Shattering Crimson Heart Shards
  const deathHeartGroup = new THREE.Group();
  const brokenHeartMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0.9,
  });
  const heartHalfGeo = new THREE.OctahedronGeometry(0.32, 0);
  const heartLeft = new THREE.Mesh(heartHalfGeo, brokenHeartMat);
  const heartRight = new THREE.Mesh(heartHalfGeo, brokenHeartMat);
  heartLeft.position.set(-0.22, 1.55, 0);
  heartRight.position.set(0.22, 1.55, 0);
  deathHeartGroup.add(heartLeft, heartRight);
  deathHeartGroup.visible = false;
  deathVfxGroup.add(deathHeartGroup);

  const update = ({ st, simDt, elapsedTotal, activePlayers, activeDeathCinematic }: Frame, { seats }: SeatRig) => {
    if (activeDeathCinematic) {
      st.deathCinematicElapsed += simDt;
      const vIdx = activePlayers.findIndex((pl) => pl.id === activeDeathCinematic.victimId);
      const vSeat = vIdx !== -1 ? seats[vIdx] : seats[0];
      deathVfxGroup.visible = true;
      deathVfxGroup.position.copy(vSeat.homePos);
      deathVfxGroup.rotation.y = vSeat.seatAnchorGroup.rotation.y;

      const isWolfKill =
        activeDeathCinematic.causeType === 'werewolf' || activeDeathCinematic.causeType === 'unknown';
      const isWitchKill = activeDeathCinematic.causeType === 'witch_poison';
      const isCupidKill = activeDeathCinematic.causeType === 'cupid_lover';

      deathSpotlight.color.setHex(isWitchKill ? 0x22c55e : isCupidKill ? 0xf43f5e : 0xef4444);
      deathSpotlight.intensity = 15 + Math.sin(elapsedTotal * 9) * 3.5;

      deathClawGroup.visible = isWolfKill && st.deathCinematicElapsed > 0.3;
      if (deathClawGroup.visible) {
        const slashProgress = Math.min(1, (st.deathCinematicElapsed - 0.3) / 0.55);
        deathClawGroup.scale.set(1.1, 0.25 + slashProgress * 1.15, 1.1);
        clawSlashMat.opacity = Math.max(0.28, 1 - slashProgress * 0.42);
      }

      deathPoisonGroup.visible = isWitchKill;
      if (deathPoisonGroup.visible) {
        deathPoisonGroup.rotation.y += simDt * 2.2;
        poisonOrbs.forEach((orb, idx) => {
          const a = (idx / poisonOrbs.length) * Math.PI * 2 + elapsedTotal * 1.8;
          const rr = 0.55 + Math.sin(elapsedTotal * 3 + idx) * 0.22;
          orb.position.set(
            Math.cos(a) * rr,
            0.45 + ((elapsedTotal * 0.7 + idx * 0.23) % 1.45),
            Math.sin(a) * rr
          );
        });
      }

      deathHeartGroup.visible = isCupidKill;
      if (deathHeartGroup.visible) {
        const split = Math.min(0.65, st.deathCinematicElapsed * 0.35);
        heartLeft.position.set(-0.18 - split, 1.65 - split * 0.3, 0);
        heartRight.position.set(0.18 + split, 1.65 - split * 0.3, 0);
        heartLeft.rotation.z = split * 0.8;
        heartRight.rotation.z = -split * 0.8;
      }
    } else {
      deathVfxGroup.visible = false;
      deathSpotlight.intensity = 0;
    }
  };

  const dispose = () => {
    clawSlashGeo.dispose();
    clawSlashMat.dispose();
    poisonCloudGeo.dispose();
    poisonMistMat.dispose();
    heartHalfGeo.dispose();
    brokenHeartMat.dispose();
  };

  return { update, dispose };
}
