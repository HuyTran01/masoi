import * as THREE from 'three';
import type { AgrouHatId } from '../../../game/agrouMechanics';
import { computeBotGhostWanderStep, stepGhostFreeFlight } from '../../../game/fpvCamera';
import { resetRemotePoseSmootherState, stepRemotePoseSmoothing } from '../../../game/remotePoseSmoothing';
import { sampleTerrainHeight } from '../buildAgrouEnvironment';
import { getBiomeMaxWalkRadius } from '../vietnamMapsMath';
import type { Frame, SeatMotion, SeatRig, SeatSlot } from '../scene/types';
import type { SeatMood } from './animateSeat';

const _ghostBaseTint = new THREE.Color(0x7ee8fa);
const _ghostEmissiveTint = new THREE.Color(0x22d3ee);

/** Spectral ghost of a dead player: visibility, free flight / wander and shader animation. */
export function updateGhostSeat(
  frame: Frame,
  slot: SeatSlot,
  motion: SeatMotion,
  { fallbackCosm, activeHat }: SeatMood,
  { canSeeWolf, isWolfRole }: { canSeeWolf: boolean | undefined; isWolfRole: boolean },
  { remoteSmoothers }: SeatRig
) {
  const { st, dt, simDt, elapsedTotal, me, activeBiomeKey, isNightBlindfolded, activeDeathCinematic,
    isFirstPerson, isUserGhost, isDirectLook, hasMoveInput, inputX, inputZ, radius } = frame;
  const { i, seat, p, isMe, hx, hz } = slot;
  const { remotePose } = motion;

  // ANTI-CHEAT GHOST VISIBILITY: Living players MUST NOT see flying ghosts during an active match!
  // Only dead ghosts can see each other (or everyone sees ghosts once game_over reveals all).
  const viewerCanSeeGhosts = Boolean(
    st.phase === 'game_over' || (me && !me.isAlive)
  );

  // Personalized Spectral Ghost Free-Flight (Matches deceased adventurer's cloak, hat, hair, beard & pauldrons; NEVER snaps back to orbit!)
  if (!p.isAlive && !st.isTitleScreen && !activeDeathCinematic && !isNightBlindfolded && viewerCanSeeGhosts) {
    seat.ghostGroup.visible = !(isMe && isFirstPerson);

    // Initialize ghost position right beside/behind this player's tombstone so both the tombstone and spirit are clearly readable!
    if (!seat.ghostInitialized) {
      const seatAngle = Math.atan2(hz, hx);
      const sideAngle = seatAngle - 0.34;
      const spawnR = Math.hypot(hx, hz) + 0.45;
      const gx = Math.cos(sideAngle) * spawnR;
      const gz = Math.sin(sideAngle) * spawnR;
      const gY = sampleTerrainHeight(gx, gz, activeBiomeKey);
      seat.ghostPos.set(gx, gY + 0.38, gz);
      seat.ghostVelocity.x = 0;
      seat.ghostVelocity.z = 0;
      seat.ghostHoverHeight = 0.38;
      seat.ghostFacingYaw = Math.atan2(-gx, -gz);
      seat.ghostWanderTarget = { x: gx, z: gz };
      seat.ghostWanderWaitTimer = 0.8 + (i % 5) * 0.55;
      seat.ghostInitialized = true;
    }

    // Live-sync personalized ghost appearance with the deceased player's actual cosmetics & role!
    const cloakHex = p.cloakColor ?? fallbackCosm.cloakColor;
    seat.ghostCloakMat.color.setHex(cloakHex).lerp(_ghostBaseTint, 0.24);
    seat.ghostCloakMat.emissive.setHex(cloakHex).lerp(_ghostEmissiveTint, 0.35);
    (Object.keys(seat.ghostHatVariants) as AgrouHatId[]).forEach((hk) => {
      seat.ghostHatVariants[hk].visible = hk === activeHat;
    });
    seat.ghostWolfEarsGroup.visible = Boolean(canSeeWolf && isWolfRole);
    seat.ghostEyeMat.color.setHex(canSeeWolf && isWolfRole ? 0xfca5a5 : 0xe0f2fe);

    if (isMe && isUserGhost) {
      if (hasMoveInput) {
        st.dashTargetPos = null;
      }
      const keyVertical =
        (st.keysPressed.has('Space') ? 1 : 0) -
        (st.keysPressed.has('ShiftLeft') ||
        st.keysPressed.has('ShiftRight') ||
        st.keysPressed.has('KeyQ')
          ? 1
          : 0);
      const verticalInput = !st.isUiOverlayOpen
        ? Math.max(-1, Math.min(1, keyVertical + (st.ghostVerticalRate || 0)))
        : 0;
      const gGround = sampleTerrainHeight(seat.ghostPos.x, seat.ghostPos.z, activeBiomeKey);
      const gRes = stepGhostFreeFlight({
        currentPos: seat.ghostPos,
        velocity: seat.ghostVelocity,
        hoverHeight: seat.ghostHoverHeight,
        facingYaw: seat.ghostFacingYaw,
        cameraYaw: isDirectLook ? st.fpvYaw : st.azimuthAngle,
        isDirectLook,
        inputX: st.isUiOverlayOpen ? 0 : inputX,
        inputZ: st.isUiOverlayOpen ? 0 : inputZ,
        verticalInput,
        isSprinting: false,
        dashTargetPos: st.dashTargetPos ? { x: st.dashTargetPos.x, z: st.dashTargetPos.z } : null,
        groundY: gGround,
        elapsedSec: elapsedTotal,
        seatPhaseOffset: i * 1.15,
        dt: simDt,
        maxRadius: getBiomeMaxWalkRadius(activeBiomeKey),
      });
      seat.ghostPos.set(gRes.nextPos.x, gRes.nextPos.y, gRes.nextPos.z);
      seat.ghostVelocity.x = gRes.nextVelocity.x;
      seat.ghostVelocity.z = gRes.nextVelocity.z;
      seat.ghostHoverHeight = gRes.nextHoverHeight;
      seat.ghostFacingYaw = gRes.nextFacingYaw;
      if (gRes.reachedDashTarget) {
        st.dashTargetPos = null;
      }
    } else if (remotePose && remotePose.isGhost) {
      // Sync remote human ghost flight position smoothly
      const smoothedGhost = stepRemotePoseSmoothing({
        state: remoteSmoothers[i].ghost,
        currentX: seat.ghostPos.x,
        currentY: seat.ghostPos.y,
        currentZ: seat.ghostPos.z,
        currentYaw: seat.ghostFacingYaw,
        sample: {
          x: remotePose.x,
          y: remotePose.y,
          z: remotePose.z,
          yaw: remotePose.yaw,
          stance: remotePose.stance,
          updatedAt: remotePose.updatedAt,
        },
        nowMs: Date.now(),
        dt: simDt,
      });
      seat.ghostPos.set(smoothedGhost.x, smoothedGhost.y, smoothedGhost.z);
      seat.ghostFacingYaw = smoothedGhost.yaw;
    } else {
      resetRemotePoseSmootherState(remoteSmoothers[i].ghost);
      // Dead AI/other ghosts drift gently across the village rather than snapping in a robotic circle
      const gGround = sampleTerrainHeight(seat.ghostPos.x, seat.ghostPos.z, activeBiomeKey);
      const botRes = computeBotGhostWanderStep({
        currentPos: seat.ghostPos,
        wanderTarget: seat.ghostWanderTarget,
        waitTimer: seat.ghostWanderWaitTimer,
        facingYaw: seat.ghostFacingYaw,
        groundY: gGround,
        elapsedSec: elapsedTotal,
        seatIndex: i,
        circleRadius: radius,
        dt: simDt,
      });
      seat.ghostPos.set(botRes.nextPos.x, botRes.nextPos.y, botRes.nextPos.z);
      seat.ghostWanderTarget = botRes.nextWanderTarget;
      seat.ghostWanderWaitTimer = botRes.nextWaitTimer;
      seat.ghostFacingYaw = botRes.nextFacingYaw;
    }

    seat.ghostGroup.position.copy(seat.ghostPos);
    seat.ghostGroup.rotation.y = seat.ghostFacingYaw;

    // Update Fresnel Ghost Shader animation (no ground halo beneath ghosts)
    for (let sm = 0; sm < seat.ghostShaderMats.length; sm++) {
      seat.ghostShaderMats[sm].uniforms.uTime.value = elapsedTotal + i * 0.9;
    }
    seat.ghostGroundRune.visible = false;

    // Subtle ethereal ghost animation (undulating tail, orbiting motes, floating arms, flight lean)
    const ghostHorizSpeed = isMe
      ? Math.hypot(seat.ghostVelocity.x, seat.ghostVelocity.z)
      : 1.5;
    const forwardTilt = Math.min(0.28, ghostHorizSpeed * 0.035);
    seat.ghostTorsoGroup.rotation.x = THREE.MathUtils.damp(
      seat.ghostTorsoGroup.rotation.x,
      forwardTilt + Math.sin(elapsedTotal * 2.4 + i) * 0.04,
      7,
      dt
    );
    seat.ghostTailGroup.rotation.x = forwardTilt * 1.35 + Math.sin(elapsedTotal * 4.2 + i) * 0.14;
    seat.ghostTailGroup.rotation.z = Math.cos(elapsedTotal * 3.1 + i) * 0.12;
    seat.ghostMotesGroup.rotation.y += simDt * 1.45;
    seat.ghostLeftArm.rotation.x = -0.35 + Math.sin(elapsedTotal * 2.7 + i) * 0.16;
    seat.ghostRightArm.rotation.x = -0.35 - Math.sin(elapsedTotal * 2.7 + i) * 0.16;
    seat.ghostLeftArm.rotation.z = 0.24 + Math.cos(elapsedTotal * 2.2 + i) * 0.08;
    seat.ghostRightArm.rotation.z = -0.24 - Math.cos(elapsedTotal * 2.2 + i) * 0.08;

    // Float the ghost nameplate cleanly above this player's personalized ghost!
    seat.worldPos.set(seat.ghostPos.x, seat.ghostPos.y + 1.98, seat.ghostPos.z);
  } else {
    seat.ghostGroup.visible = false;
    seat.ghostGroundRune.visible = false;
    if (!p.isAlive && !viewerCanSeeGhosts) {
      // Keep nameplate anchored over stationary grave marker so living players NEVER see ghost flight path
      const graveY = sampleTerrainHeight(seat.homePos.x, seat.homePos.z, activeBiomeKey);
      seat.worldPos.set(seat.homePos.x, graveY + 1.45, seat.homePos.z);
    }
    if (p.isAlive) {
      seat.ghostInitialized = false;
      seat.ghostVelocity.x = 0;
      seat.ghostVelocity.z = 0;
      resetRemotePoseSmootherState(remoteSmoothers[i].ghost);
    }
  }
}
