import { biteWolf } from '../deathTimeline';
import { POSE_KEEP_MS } from '../../../game/remotePoseSmoothing';
import * as THREE from 'three';
import {
  clampAndSlideCampfireCollision,
  computeFpvMovementStep,
  computeRiverWadingState,
  resolveObstacles3D,
  stepCharacterVerticalPhysics,
} from '../../../game/fpvCamera';
import { resetRemotePoseSmootherState, stepRemotePoseSmoothing } from '../../../game/remotePoseSmoothing';
import { getRiverCenterZ, sampleTerrainHeight } from '../buildAgrouEnvironment';
import {
  getBiomeMaxWalkRadius,
  isVietnameseMapBiome,
  sampleVietnameseWalkHeight,
  sampleWaterSurfaceY,
} from '../vietnamMapsMath';
import type { Frame, SeatMotion, SeatRig, SeatSlot } from '../scene/types';
import { _activeObstacles } from './moveInput';

/** Moves one character this frame: local roaming physics, remote pose sync, cinematic lunge or walk home. */
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function moveSeat(frame: Frame, slot: SeatSlot, { seats, remoteSmoothers, poseSeen }: SeatRig): SeatMotion {
  const { st, dt, simDt, activePlayers, me, activeBiomeKey, isNightBlindfolded, activeDeathCinematic,
    canUserRoamAlive, isSprinting, isAnalogSprint, hasMoveInput, hasKeyMove, stickMag, isCrouching,
    isDirectLook, isThirdPerson, inputX, inputZ } = frame;
  const { i, seat, p, isMe, angle, isDeathKiller, inwardX, inwardZ } = slot;
  let moveSpeedRatio = 0;
  let landedThisFrame = false;

  const remotePoseRaw =
    !isMe && !st.isTitleScreen && !isNightBlindfolded && !seat.nightCutsceneOverride
      ? st.remotePlayerPosesRef?.current?.[p.id] ?? null
      : null;
  // staleness uses client receive time: server updatedAt may be skewed vs this clock
  let remotePose: typeof remotePoseRaw = null;
  if (remotePoseRaw) {
    const seen = poseSeen.get(p.id);
    if (!seen || seen.updatedAt !== remotePoseRaw.updatedAt) {
      poseSeen.set(p.id, { updatedAt: remotePoseRaw.updatedAt, seenAt: Date.now() });
      remotePose = remotePoseRaw;
    } else if (Date.now() - seen.seenAt < POSE_KEEP_MS) {
      remotePose = remotePoseRaw;
    }
  }
  let isRemoteRoaming = false;

  let localSupportY = isVietnameseMapBiome(activeBiomeKey)
    ? sampleVietnameseWalkHeight(
        seat.currentPos.x,
        seat.currentPos.z,
        activeBiomeKey,
        seat.currentPos.y
      )
    : sampleTerrainHeight(seat.currentPos.x, seat.currentPos.z, activeBiomeKey);
  let localWaterY: number | null = null;
  let splashedThisFrame = false;
  let cinRenderPos: { x: number; y: number; z: number } | null = null;

  if (isMe && canUserRoamAlive) {
    const prevFeetY = seat.currentPos.y;
    const prevWaterY = sampleWaterSurfaceY(
      seat.currentPos.x,
      seat.currentPos.z,
      activeBiomeKey,
      activeBiomeKey === 'autumn' ? getRiverCenterZ(seat.currentPos.x) : undefined
    );
    const wading = computeRiverWadingState(activeBiomeKey, prevFeetY);
    const swimOrWadeSpeedMult = seat.isSwimming
      ? isSprinting || isAnalogSprint
        ? 0.96
        : 0.72
      : wading.speedMultiplier;

    // 1. Horizontal locomotion with 3D height-aware obstacle collision (blocks low/tall props, lets you jump OVER & land ON TOP!)
    let obstacleSupportY: number | null = null;
    if (hasMoveInput) {
      st.isUserRoaming = true;
      st.dashTargetPos = null;
      const analogMult =
        !hasKeyMove && stickMag > 0.05
          ? stickMag > 0.88
            ? 1.38
            : 0.35 + (stickMag / 0.88) * 0.65
          : 1;
      const speedMult =
        (isCrouching && !seat.isSwimming ? 0.56 : isSprinting ? 1.62 : analogMult) *
        swimOrWadeSpeedMult;
      const moveSpeed = 5.4 * speedMult;
      moveSpeedRatio = speedMult;

      const biomeMaxRadius = getBiomeMaxWalkRadius(activeBiomeKey);
      if (isDirectLook) {
        const step = computeFpvMovementStep({
          yaw: st.fpvYaw,
          inputX,
          inputZ,
          speed: moveSpeed,
          dt: simDt,
          currentX: seat.currentPos.x,
          currentZ: seat.currentPos.z,
          maxRadius: biomeMaxRadius,
        });
        const resolved = resolveObstacles3D({
          x: step.nextX,
          z: step.nextZ,
          feetY: prevFeetY,
          playerRadius: 0.36,
          obstacles: _activeObstacles,
        });
        seat.currentPos.x = resolved.x;
        seat.currentPos.z = resolved.z;
        obstacleSupportY = resolved.supportY;
        const targetBodyYaw = Math.atan2(step.moveWorldX, step.moveWorldZ) - seat.group.rotation.y;
        const diff = Math.atan2(
          Math.sin(targetBodyYaw - seat.bodyGroup.rotation.y),
          Math.cos(targetBodyYaw - seat.bodyGroup.rotation.y)
        );
        seat.bodyGroup.rotation.y += diff * (1 - Math.exp(-12 * dt));
      } else {
        const cosA = Math.cos(st.azimuthAngle);
        const sinA = Math.sin(st.azimuthAngle);
        const moveWorldX = inputX * cosA + inputZ * sinA;
        const moveWorldZ = -inputX * sinA + inputZ * cosA;
        const mag = Math.hypot(moveWorldX, moveWorldZ) || 1;
        const nx = moveWorldX / mag;
        const nz = moveWorldZ / mag;
        const { nextX, nextZ } = clampAndSlideCampfireCollision({
          currentX: seat.currentPos.x,
          currentZ: seat.currentPos.z,
          moveWorldX: nx,
          moveWorldZ: nz,
          stepDist: moveSpeed * simDt,
          minRadius: 1.9,
          maxRadius: biomeMaxRadius,
        });
        const resolved = resolveObstacles3D({
          x: nextX,
          z: nextZ,
          feetY: prevFeetY,
          playerRadius: 0.36,
          obstacles: _activeObstacles,
        });
        seat.currentPos.x = resolved.x;
        seat.currentPos.z = resolved.z;
        obstacleSupportY = resolved.supportY;
        const targetBodyYaw = Math.atan2(nx, nz) - seat.group.rotation.y;
        const diff = Math.atan2(
          Math.sin(targetBodyYaw - seat.bodyGroup.rotation.y),
          Math.cos(targetBodyYaw - seat.bodyGroup.rotation.y)
        );
        seat.bodyGroup.rotation.y += diff * (1 - Math.exp(-12 * dt));
      }
    } else if (st.dashTargetPos) {
      const dx = st.dashTargetPos.x - seat.currentPos.x;
      const dz = st.dashTargetPos.z - seat.currentPos.z;
      const dDist = Math.hypot(dx, dz);
      if (dDist > 0.14) {
        moveSpeedRatio = 1.25 * swimOrWadeSpeedMult;
        const stepAmt = Math.min(dDist, 7.2 * swimOrWadeSpeedMult * simDt);
        const rawX = seat.currentPos.x + (dx / dDist) * stepAmt;
        const rawZ = seat.currentPos.z + (dz / dDist) * stepAmt;
        const resolved = resolveObstacles3D({
          x: rawX,
          z: rawZ,
          feetY: prevFeetY,
          playerRadius: 0.36,
          obstacles: _activeObstacles,
        });
        const moved = Math.hypot(resolved.x - seat.currentPos.x, resolved.z - seat.currentPos.z);
        seat.currentPos.x = resolved.x;
        seat.currentPos.z = resolved.z;
        obstacleSupportY = resolved.supportY;
        if (moved < stepAmt * 0.18 && dDist < 1.35) {
          st.dashTargetPos = null;
        } else {
          const targetBodyYaw = Math.atan2(dx, dz) - seat.group.rotation.y;
          const diff = Math.atan2(
            Math.sin(targetBodyYaw - seat.bodyGroup.rotation.y),
            Math.cos(targetBodyYaw - seat.bodyGroup.rotation.y)
          );
          seat.bodyGroup.rotation.y += diff * (1 - Math.exp(-10 * dt));
        }
      } else {
        st.dashTargetPos = null;
      }
    } else if (!st.isUserRoaming) {
      const distHome = Math.hypot(
        seat.homePos.x - seat.currentPos.x,
        seat.homePos.z - seat.currentPos.z
      );
      if (distHome > 0.12) {
        moveSpeedRatio = 0.95;
        const toHomeYaw =
          Math.atan2(seat.homePos.x - seat.currentPos.x, seat.homePos.z - seat.currentPos.z) -
          seat.group.rotation.y;
        const diff = Math.atan2(
          Math.sin(toHomeYaw - seat.bodyGroup.rotation.y),
          Math.cos(toHomeYaw - seat.bodyGroup.rotation.y)
        );
        seat.bodyGroup.rotation.y += diff * (1 - Math.exp(-10 * dt));
      } else {
        seat.bodyGroup.rotation.y = THREE.MathUtils.damp(seat.bodyGroup.rotation.y, 0, 7, dt);
      }
      seat.currentPos.lerp(seat.homePos, 1 - Math.exp(-6.5 * simDt));
    } else {
      // Stationary roaming: push out cleanly if somehow penetrating an obstacle and keep support beneath feet!
      const resolvedIdle = resolveObstacles3D({
        x: seat.currentPos.x,
        z: seat.currentPos.z,
        feetY: prevFeetY,
        playerRadius: 0.36,
        obstacles: _activeObstacles,
      });
      if (resolvedIdle.collided) {
        seat.currentPos.x = resolvedIdle.x;
        seat.currentPos.z = resolvedIdle.z;
      }
      obstacleSupportY = resolvedIdle.supportY;

      // Stool Stand-Up Step-In: clear wooden stool top (0.48m inward) when standing up in place!
      const distFromHome = Math.hypot(
        seat.currentPos.x - seat.homePos.x,
        seat.currentPos.z - seat.homePos.z
      );
      if (seat.standFactor > 0.2 && distFromHome < 0.45) {
        const stepInX = seat.homePos.x + inwardX * 0.48;
        const stepInZ = seat.homePos.z + inwardZ * 0.48;
        const stepLerp = 1 - Math.exp(-10 * simDt);
        seat.currentPos.x += (stepInX - seat.currentPos.x) * stepLerp;
        seat.currentPos.z += (stepInZ - seat.currentPos.z) * stepLerp;
      }
      if (isThirdPerson) {
        const targetBodyYaw = st.fpvYaw - seat.group.rotation.y;
        const diff = Math.atan2(
          Math.sin(targetBodyYaw - seat.bodyGroup.rotation.y),
          Math.cos(targetBodyYaw - seat.bodyGroup.rotation.y)
        );
        seat.bodyGroup.rotation.y += diff * (1 - Math.exp(-9 * dt));
      }
    }

    // 2. Vertical 3D physics: jump, ledge gravity, step-up onto obstacles, wading & deep-water swimming!
    const curTerrainY = isVietnameseMapBiome(activeBiomeKey)
      ? sampleVietnameseWalkHeight(
          seat.currentPos.x,
          seat.currentPos.z,
          activeBiomeKey,
          seat.currentPos.y
        )
      : sampleTerrainHeight(seat.currentPos.x, seat.currentPos.z, activeBiomeKey);
    localSupportY =
      obstacleSupportY !== null ? Math.max(curTerrainY, obstacleSupportY) : curTerrainY;
    localWaterY =
      sampleWaterSurfaceY(
        seat.currentPos.x,
        seat.currentPos.z,
        activeBiomeKey,
        activeBiomeKey === 'autumn' ? getRiverCenterZ(seat.currentPos.x) : undefined
      ) ?? prevWaterY;

    const vPhys = stepCharacterVerticalPhysics({
      yOffset: seat.yOffset,
      worldY: seat.currentPos.y,
      supportY: localSupportY,
      waterSurfaceY: localWaterY,
      vy: seat.vy,
      isGrounded: seat.isGrounded,
      wasSwimming: seat.isSwimming,
      swimUpInput: st.keysPressed.has('Space') && !st.isUiOverlayOpen,
      crouchBlend: seat.crouchBlend,
      jumpRequested: st.jumpQueued,
      isCrouching,
      canJump: true,
      dt: simDt,
    });
    st.jumpQueued = false;
    seat.currentPos.y = vPhys.worldY;
    seat.yOffset = vPhys.yOffset;
    seat.vy = vPhys.vy;
    seat.isGrounded = vPhys.isGrounded;
    seat.isSwimming = vPhys.isSwimming;
    seat.waterDepth = vPhys.waterDepth;
    seat.crouchBlend = vPhys.crouchBlend;
    splashedThisFrame = vPhys.splashedThisFrame;

    if (vPhys.landedThisFrame) {
      landedThisFrame = true;
      seat.landingCompress = 1.0;
      st.trauma = Math.min(0.4, st.trauma + 0.14);
    }

    if (isCrouching && !st.isUserRoaming) {
      st.isUserRoaming = true;
    }
  } else if (isDeathKiller && activeDeathCinematic) {
    // Killer emerges dramatically from darkness toward the victim!
    // Render via transient cinRenderPos WITHOUT mutating seat.currentPos (prevents leaking killer's position on pose/recovery).
    const victimIdx = activePlayers.findIndex((pl) => pl.id === activeDeathCinematic.victimId);
    const victimSeat = victimIdx !== -1 ? seats[victimIdx] : null;
    seat.currentPos.copy(seat.homePos);
    if (victimSeat) {
      const vHome = victimSeat.homePos;
      const inwardDir = new THREE.Vector3(-vHome.x, 0, -vHome.z).normalize();
      const wolf = activeDeathCinematic.causeType === 'werewolf' ? biteWolf(st.deathCinematicElapsed, reducedMotion?.matches) : null;
      const lungeT = Math.min(1, st.deathCinematicElapsed / 1.15);
      const distFromVictim = wolf ? wolf.dist : THREE.MathUtils.lerp(3.6, 1.25, lungeT * lungeT);
      const cx = vHome.x + inwardDir.x * distFromVictim;
      const cz = vHome.z + inwardDir.z * distFromVictim;
      cinRenderPos = {
        x: cx,
        y: sampleTerrainHeight(cx, cz, activeBiomeKey),
        z: cz,
      };
      moveSpeedRatio = (wolf ? wolf.walking : lungeT < 0.95) ? 1.35 : 0;
      const aimToVictim = Math.atan2(vHome.x - cx, vHome.z - cz);
      seat.bodyGroup.rotation.y = aimToVictim - (-angle - Math.PI / 2);
    }
  } else if (
    isMe &&
    st.isUiOverlayOpen &&
    st.isUserRoaming &&
    me?.isAlive &&
    !st.isTitleScreen &&
    !isNightBlindfolded &&
    !activeDeathCinematic
  ) {
    // Hold current standing spot cleanly while a modal/drawer is open (no movement, no snap-back)
    st.jumpQueued = false;
  } else if (!isMe && p.isAlive && remotePose && !remotePose.isGhost) {
    // Real-time multiplayer remote human movement synchronization!
    const smoother = remoteSmoothers[i];
    if (remotePose.isRoaming) {
      isRemoteRoaming = true;
      const terrainY = sampleTerrainHeight(remotePose.x, remotePose.z, activeBiomeKey);
      const rawBaseY = Number.isFinite(remotePose.y)
        ? remotePose.y - (remotePose.jumpOffset || 0)
        : terrainY;
      const targetBaseY = Math.abs(rawBaseY - terrainY) <= 12 ? rawBaseY : terrainY;
      const targetBodyYaw = remotePose.yaw - (-angle - Math.PI / 2);
      const smoothed = stepRemotePoseSmoothing({
        state: smoother.living,
        currentX: seat.currentPos.x,
        currentY: seat.currentPos.y,
        currentZ: seat.currentPos.z,
        currentYaw: seat.bodyGroup.rotation.y,
        sample: {
          x: remotePose.x,
          y: targetBaseY,
          z: remotePose.z,
          yaw: targetBodyYaw,
          stance: remotePose.stance,
          updatedAt: remotePose.updatedAt,
        },
        nowMs: Date.now(),
        dt: simDt,
      });
      seat.currentPos.set(smoothed.x, smoothed.y, smoothed.z);
      seat.bodyGroup.rotation.y = smoothed.yaw;
      seat.yOffset = THREE.MathUtils.damp(seat.yOffset, remotePose.jumpOffset, 14, dt);
      seat.isGrounded = seat.yOffset < 0.04;
      seat.crouchBlend = THREE.MathUtils.damp(seat.crouchBlend, remotePose.crouchBlend, 12, dt);
      const remoteWaterY = sampleWaterSurfaceY(
        seat.currentPos.x,
        seat.currentPos.z,
        activeBiomeKey,
        activeBiomeKey === 'autumn' ? getRiverCenterZ(seat.currentPos.x) : undefined
      );
      seat.isSwimming = Boolean(
        remoteWaterY !== null && remoteWaterY - seat.currentPos.y >= 0.72
      );
    } else {
      resetRemotePoseSmootherState(smoother.living);
      // Jump / crouch while still on the stool must be visible to everyone else too.
      seat.yOffset = THREE.MathUtils.damp(seat.yOffset, remotePose.jumpOffset || 0, 14, dt);
      seat.isGrounded = seat.yOffset < 0.04;
      seat.isSwimming = false;
      seat.crouchBlend = THREE.MathUtils.damp(seat.crouchBlend, remotePose.crouchBlend || 0, 12, dt);
      seat.currentPos.lerp(seat.homePos, 1 - Math.exp(-8 * simDt));
      if (seat.reactionTimer <= 0) {
        seat.bodyGroup.rotation.y = THREE.MathUtils.damp(seat.bodyGroup.rotation.y, 0, 7, dt);
      }
    }
  } else {
    resetRemotePoseSmootherState(remoteSmoothers[i].living);
    seat.yOffset = 0;
    seat.vy = 0;
    seat.isGrounded = true;
    seat.isSwimming = false;
    seat.waterDepth = 0;
    seat.crouchBlend = THREE.MathUtils.damp(seat.crouchBlend, 0, 8, dt);
    if (!seat.nightCutsceneOverride) {
      seat.currentPos.lerp(seat.homePos, 1 - Math.exp(-6 * simDt));
      if (seat.reactionTimer <= 0) {
        seat.bodyGroup.rotation.y = THREE.MathUtils.damp(seat.bodyGroup.rotation.y, 0, 5, dt);
      }
    }
  }

  return { moveSpeedRatio, landedThisFrame, splashedThisFrame, localSupportY, localWaterY, cinRenderPos, isRemoteRoaming, remotePose };
}
