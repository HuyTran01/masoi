import * as THREE from 'three';
import { sampleTerrainHeight } from '../buildAgrouEnvironment';
import type { Frame, SeatMotion, SeatSlot } from '../scene/types';

/** Positions the character group, tilts ground decals on slopes and advances stand/stride state. */
export function placeSeat(frame: Frame, slot: SeatSlot, motion: SeatMotion) {
  const { st, dt, simDt, me, activeBiomeKey, canUserRoamAlive } = frame;
  const { seat, isMe, angle, isDeathKiller, prevPosX, prevPosZ } = slot;
  const { localSupportY, cinRenderPos, isRemoteRoaming, remotePose } = motion;
  let { moveSpeedRatio } = motion;

  // Smooth swimming animation blend & rhythmic stroke clock
  seat.swimBlend = THREE.MathUtils.damp(seat.swimBlend, seat.isSwimming ? 1 : 0, 8.5, dt);
  if (seat.isSwimming) {
    seat.swimPhase += simDt * (2.6 + Math.min(2.8, moveSpeedRatio * 2.4));
  }

  // Position character group cleanly: when local/remote player is roaming, keep exact 3D support/swim elevation!
  const groundY =
    isMe && canUserRoamAlive
      ? seat.isSwimming
        ? seat.currentPos.y
        : localSupportY
      : !isMe && isRemoteRoaming
      ? seat.currentPos.y
      : sampleTerrainHeight(seat.currentPos.x, seat.currentPos.z, activeBiomeKey);
  if (!(isMe && canUserRoamAlive) && !(!isMe && isRemoteRoaming)) {
    seat.currentPos.y = groundY;
  }
  seat.group.position.set(
    cinRenderPos ? cinRenderPos.x : seat.currentPos.x,
    cinRenderPos ? cinRenderPos.y : groundY,
    cinRenderPos ? cinRenderPos.z : seat.currentPos.z
  );
  seat.group.rotation.y = -angle - Math.PI / 2;

  // Slope-aligned Contact Shadows & Halo Rings on outer hills (r > 11.4m)
  const charR = Math.hypot(seat.currentPos.x, seat.currentPos.z);
  if (charR > 11.4) {
    const eps = 0.35;
    const dhdx =
      (sampleTerrainHeight(seat.currentPos.x + eps, seat.currentPos.z, activeBiomeKey) -
        sampleTerrainHeight(seat.currentPos.x - eps, seat.currentPos.z, activeBiomeKey)) /
      (2 * eps);
    const dhdz =
      (sampleTerrainHeight(seat.currentPos.x, seat.currentPos.z + eps, activeBiomeKey) -
        sampleTerrainHeight(seat.currentPos.x, seat.currentPos.z - eps, activeBiomeKey)) /
      (2 * eps);
    const cosG = Math.cos(seat.group.rotation.y);
    const sinG = Math.sin(seat.group.rotation.y);
    const localSlopeX = dhdx * cosG - dhdz * sinG;
    const localSlopeZ = dhdx * sinG + dhdz * cosG;
    const tiltX = -Math.PI / 2 - THREE.MathUtils.clamp(Math.atan(localSlopeZ), -0.45, 0.45);
    const tiltY = THREE.MathUtils.clamp(Math.atan(localSlopeX), -0.45, 0.45);
    seat.shadowDisc.rotation.set(tiltX, tiltY, 0);
    seat.haloRing.rotation.set(tiltX, tiltY, 0);
  } else {
    seat.shadowDisc.rotation.set(-Math.PI / 2, 0, 0);
    seat.haloRing.rotation.set(-Math.PI / 2, 0, 0);
  }

  // Smooth Seated <-> Standing articulation: stool stays anchored while character stands up & walks!
  const distFromStool = Math.hypot(
    seat.currentPos.x - seat.homePos.x,
    seat.currentPos.z - seat.homePos.z
  );
  const shouldStand =
    isDeathKiller ||
    isRemoteRoaming ||
    (!isMe && remotePose !== null && !remotePose.isGhost && distFromStool > 0.22) ||
    (isMe &&
      (canUserRoamAlive || (st.isUiOverlayOpen && st.isUserRoaming && Boolean(me?.isAlive))) &&
      (st.isUserRoaming || distFromStool > 0.22 || seat.yOffset > 0.03 || seat.crouchBlend > 0.05));
  seat.standFactor = THREE.MathUtils.damp(seat.standFactor, shouldStand ? 1 : 0, 9.5, dt);

  // Distance-Driven Stride (zero foot-skating!) + Spatial Footsteps + Surface VFX / River Ripples
  const actualHorizDist = Math.hypot(seat.currentPos.x - prevPosX, seat.currentPos.z - prevPosZ);
  if (!isMe && isRemoteRoaming) {
    moveSpeedRatio = Math.min(1.8, actualHorizDist / Math.max(simDt, 0.008) / 5.4);
  }
  if (actualHorizDist > 0.0005 && seat.isGrounded) {
    seat.walkPhase += actualHorizDist * 4.1;
  } else {
    seat.walkPhase = THREE.MathUtils.damp(seat.walkPhase, Math.round(seat.walkPhase / Math.PI) * Math.PI, 8, dt);
  }

  return { moveSpeedRatio, groundY, distFromStool, actualHorizDist };
}

export type SeatPlacement = ReturnType<typeof placeSeat>;
