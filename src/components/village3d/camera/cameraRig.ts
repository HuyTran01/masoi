import { FLIGHT, STAGE_PUSH_MS } from '../deathTimeline';
import { BITTEN, BITTEN_TALL, frameVerdict } from './verdictShot';
import { frameWinners, freeArea, resultFocus } from './victory';
import * as THREE from 'three';
import { CAMPFIRE_ABSTAIN_ID } from '../../../game/agrouMechanics';
import {
  clampCameraRayAgainstObstacles,
  computeCameraViewRay,
  computeFpvCameraPose,
  computeFpvYawTowardOrigin,
  computeThirdPersonCameraPose,
  findFpvCrosshairTarget,
  pushCameraOutsideObstacles,
  seatAngle,
} from '../../../game/fpvCamera';
import { sound } from '../../../utils/sound';
import { getRiverCenterZ, sampleTerrainHeight } from '../buildAgrouEnvironment';
import {
  isVietnameseMapBiome,
  queryHoiAnBridgeSurface,
  sampleVietnameseBaseTerrain,
  sampleWaterSurfaceY,
} from '../vietnamMapsMath';
import type { Frame, SeatRig } from '../scene/types';
import type { createFpvRig } from './fpvRig';

const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 1.25, -1.2);
const _earPos = new THREE.Vector3();
const _earFwd = new THREE.Vector3();
const _earUp = new THREE.Vector3();
const EAR_GLIDE_MS = 900;

/** Death cinematic, blindfold, title, first/third person and campfire orbit cameras + spatial audio listener. */
export function createCameraRig(camera: THREE.PerspectiveCamera, fpv: ReturnType<typeof createFpvRig>) {
  const {
    fpvRigGroup,
    fpvLeftHandGroup,
    fpvRightHandGroup,
    fpvClawsGroup,
    fpvHeldTomato,
    fpvHeldEgg,
    fpvHeldRose,
    fpvHeldWater,
    fpvPointFinger,
  } = fpv;
  let lastSpatialAudioSync = 0;

  let sheet: DOMRect | null = null; // phone waiting-room sheet seen by this frame's update
  const update = (frame: Frame, { seats }: SeatRig) => {
  const { st, dt, simDt, elapsedTotal, activePlayers, count, me, activeDeathCinematic, isNightBlindfolded,
    activeBiomeKey, isVotingPhase, latestVoteByVoter, radius, framing, reducedMotion,
    isThirdPerson, isDirectLook, isUserGhost, hasMoveInput, isLivingSprinting, isCrouching, inputX,
    staticEnvObstacles } = frame;

    let fpvHeadRoll = 0;
    sheet = null;

    verdictShift = null;
    if (frame.farewell) {
      // The open lotuses leave: look over the string at the moon, then (one move) down to the result.
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      _targetCamPos.copy(frame.farewell.pos);
      _targetLookAt.copy(frame.farewell.look);
    } else if (activeDeathCinematic) {
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      const vIdx = activePlayers.findIndex((pl) => pl.id === activeDeathCinematic.victimId);
      const vSeat = vIdx !== -1 ? seats[vIdx] : seats[0];
      const vHome = vSeat.homePos;
      const inward = new THREE.Vector3(-vHome.x, 0, -vHome.z).normalize();
      const sideVec = new THREE.Vector3(-inward.z, 0, inward.x);
      if (activeDeathCinematic.causeType === 'werewolf' && activeDeathCinematic.revealKiller) {
        // Three-quarter view of the wolf's face: beside the victim, a little outside the ring, both whole in frame.
        const { innerWidth: w, innerHeight: h } = window;
        const half = Math.tan(THREE.MathUtils.degToRad(framing.fov / 2));
        const [top, bottom] = filmBands();
        const free = Math.max(0.4, 1 - (top + bottom) / h);
        const dist = Math.max(3.6, 3.1 / (2 * half * free), 3.6 / (2 * half * (w / h)));
        _targetLookAt.set(vHome.x + inward.x * 0.75, vHome.y + 1.05, vHome.z + inward.z * 0.75);
        const off = sideVec.clone().multiplyScalar(0.72).addScaledVector(inward, -0.62).normalize();
        _targetCamPos.copy(_targetLookAt).addScaledVector(off, dist);
        _targetCamPos.y += 0.35 + Math.sin(st.deathCinematicElapsed * 0.65) * 0.08;
        verdictShift = { x: 0, y: (bottom - top) / 2 };
      } else {
        const orbitShift = Math.sin(st.deathCinematicElapsed * 0.65) * 0.85;
        _targetCamPos.set(
          vHome.x + inward.x * 3.8 + sideVec.x * (1.8 + orbitShift),
          vHome.y + 2.05,
          vHome.z + inward.z * 3.8 + sideVec.z * (1.8 + orbitShift)
        );
        _targetLookAt.set(
          vHome.x + inward.x * 0.7,
          vHome.y + 1.25,
          vHome.z + inward.z * 0.7
        );
      }
    } else if (isNightBlindfolded) {
      // Pitch-dark sleeping perspective gazing quietly into the lone glowing campfire embers
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      const myIdx = Math.max(0, activePlayers.findIndex((p) => p.id === st.userPlayerId));
      const myAngle = seatAngle(myIdx, count);
      const eyeDist = Math.min(6.4, radius);
      _targetCamPos.set(
        Math.cos(myAngle) * eyeDist,
        1.62 + Math.sin(elapsedTotal * 1.4) * 0.03,
        Math.sin(myAngle) * eyeDist
      );
      _targetLookAt.set(0, 0.58, 0);
    } else if (st.gameWinner) {
      // Result screen: the living winners, in whatever the sheet leaves free.
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      frameResult(st.gameWinner, activePlayers, seats, framing.fov);
      _targetCamPos.copy(result!.pos);
      _targetLookAt.copy(result!.look);
    } else if (st.isTitleScreen && (sheet = lobbySheet())) {
      // Phone waiting room: the whole ring, empty stools included, in the strip the panel leaves free.
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      frameLobby(activePlayers.length, seats, framing.fov, sheet);
      _targetCamPos.copy(result!.pos);
      _targetLookAt.copy(result!.look);
    } else if (st.isTitleScreen) {
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      if (st.allowTitleOrbit && (st.isDraggingOrbit || st.hasUserDraggedTitle)) {
        const dist = framing.dist * st.cameraDist;
        const horizDist = Math.cos(st.polarAngle) * dist;
        _targetCamPos.set(
          Math.sin(st.azimuthAngle) * horizDist,
          Math.max(0.8, Math.sin(st.polarAngle) * dist),
          Math.cos(st.azimuthAngle) * horizDist
        );
      } else {
        // Slow +-12 degree sweep so the moon and temple roof stay in shot.
        const sweepAngle = reducedMotion ? 0 : Math.sin((elapsedTotal * Math.PI * 2) / 35) * 0.14;
        if (st.allowTitleOrbit) {
          st.azimuthAngle = sweepAngle;
          st.polarAngle = framing.polar;
          st.cameraDist = 1;
        }
        const horizDist = Math.cos(framing.polar) * framing.dist;
        _targetCamPos.set(
          Math.sin(sweepAngle) * horizDist,
          Math.sin(framing.polar) * framing.dist,
          Math.cos(sweepAngle) * horizDist
        );
      }
      _targetLookAt.set(0, framing.lookY, 0);
    } else if (isDirectLook) {
      const mySeatIdx = Math.max(
        0,
        activePlayers.findIndex((p) => p.id === st.userPlayerId)
      );
      const mySeat = seats[mySeatIdx] || seats[0];
      if (st.resetDirectLookAnchor) {
        const anchorPos = isUserGhost
          ? mySeat.ghostPos
          : st.isUserRoaming
          ? mySeat.currentPos
          : mySeat.homePos;
        st.fpvYaw = computeFpvYawTowardOrigin(anchorPos, mySeat.baseAngle);
        st.fpvPitch = isThirdPerson ? -0.1 : -0.04;
        st.resetDirectLookAnchor = false;
        st.snapCameraImmediate = true;
      }
      const fpvStance =
        mySeat.standFactor < 0.25
          ? 'seated'
          : mySeat.crouchBlend > 0.35
          ? 'crouching'
          : 'standing';

      const myGroundBaseY = mySeat.isSwimming
        ? mySeat.currentPos.y
        : mySeat.currentPos.y - mySeat.yOffset;
      const myCamJumpHeight = mySeat.isSwimming ? 0 : mySeat.yOffset;
      const myWaterY = sampleWaterSurfaceY(
        mySeat.currentPos.x,
        mySeat.currentPos.z,
        activeBiomeKey,
        activeBiomeKey === 'autumn' ? getRiverCenterZ(mySeat.currentPos.x) : undefined
      );

      let directPose;
      if (isThirdPerson) {
        const tpvAnchor = isUserGhost ? mySeat.ghostPos : mySeat.currentPos;
        const approxBackX = tpvAnchor.x - Math.sin(st.fpvYaw) * 3.15;
        const approxBackZ = tpvAnchor.z - Math.cos(st.fpvYaw) * 3.15;
        const sampleCamFloorY = (cx: number, cz: number) =>
          mySeat.isSwimming && isVietnameseMapBiome(activeBiomeKey)
            ? sampleVietnameseBaseTerrain(cx, cz, activeBiomeKey)
            : sampleTerrainHeight(cx, cz, activeBiomeKey);
        const camTerrainY = sampleCamFloorY(approxBackX, approxBackZ);
        const camWaterY = sampleWaterSurfaceY(
          approxBackX,
          approxBackZ,
          activeBiomeKey,
          activeBiomeKey === 'autumn' ? getRiverCenterZ(approxBackX) : undefined
        );
        const minCamSafeY = Math.max(
          camTerrainY + 0.55,
          camWaterY !== null ? camWaterY + 0.42 : -99
        );
        directPose = computeThirdPersonCameraPose({
          charPos: tpvAnchor,
          isGhost: isUserGhost,
          yaw: st.fpvYaw,
          pitch: st.fpvPitch,
          elapsedSec: elapsedTotal,
          isMoving: hasMoveInput,
          stance: fpvStance,
          isSprinting: isLivingSprinting && !isCrouching,
          jumpHeight: myCamJumpHeight,
          crouchBlend: mySeat.crouchBlend,
          groundY: myGroundBaseY,
          strafeInput: inputX,
          minCameraY: minCamSafeY,
        });
        // Clamp TPV camera distance & final point cleanly outside walls, rocks, floating houses & sampans
        if (!isUserGhost) {
          const camFrac = clampCameraRayAgainstObstacles(
            tpvAnchor.x,
            tpvAnchor.z,
            directPose.eyePos.x,
            directPose.eyePos.z,
            staticEnvObstacles,
            0.38,
            0.3
          );
          if (camFrac < 0.999) {
            directPose.eyePos.x = THREE.MathUtils.lerp(tpvAnchor.x, directPose.eyePos.x, camFrac);
            directPose.eyePos.z = THREE.MathUtils.lerp(tpvAnchor.z, directPose.eyePos.z, camFrac);
          }
          const pushedCam = pushCameraOutsideObstacles(
            directPose.eyePos.x,
            directPose.eyePos.y,
            directPose.eyePos.z,
            staticEnvObstacles,
            0.34,
            tpvAnchor.x,
            tpvAnchor.z
          );
          if (pushedCam.pushed) {
            directPose.eyePos.x = pushedCam.x;
            directPose.eyePos.z = pushedCam.z;
          }
          // Keep player cleanly framed when squeezed between a wall/railing and camera (min ~1.2m clearance or high over-shoulder view)
          const camDx = directPose.eyePos.x - tpvAnchor.x;
          const camDz = directPose.eyePos.z - tpvAnchor.z;
          const camHorizDist = Math.hypot(camDx, camDz);
          if ((camFrac < 0.999 || pushedCam.pushed) && camHorizDist < 1.2) {
            const squeeze = 1 - camHorizDist / 1.2;
            directPose.eyePos.y += squeeze * 0.65;
            // Offset laterally along the wall tangent so the character remains visible instead of occluding the lens
            const sideDirX = -Math.cos(st.fpvYaw);
            const sideDirZ = Math.sin(st.fpvYaw);
            const sideShift = squeeze * 0.75;
            const candX = directPose.eyePos.x + sideDirX * sideShift;
            const candZ = directPose.eyePos.z + sideDirZ * sideShift;
            const sideCheck = pushCameraOutsideObstacles(
              candX,
              directPose.eyePos.y,
              candZ,
              staticEnvObstacles,
              0.3,
              tpvAnchor.x,
              tpvAnchor.z
            );
            directPose.eyePos.x = sideCheck.x;
            directPose.eyePos.z = sideCheck.z;
          }
          if (camFrac < 0.999 || pushedCam.pushed) {
            const clampedGroundY = sampleCamFloorY(directPose.eyePos.x, directPose.eyePos.z);
            const clampedWaterY = sampleWaterSurfaceY(
              directPose.eyePos.x,
              directPose.eyePos.z,
              activeBiomeKey,
              activeBiomeKey === 'autumn' ? getRiverCenterZ(directPose.eyePos.x) : undefined
            );
            directPose.eyePos.y = Math.max(
              clampedGroundY + 0.55,
              clampedWaterY !== null ? clampedWaterY + 0.42 : -99,
              directPose.eyePos.y
            );
          }

          // Swimming under a Hội An arched bridge (Chùa Cầu / East Bridge): keep camera beneath the deck & above bank terrain!
          if (mySeat.isSwimming && activeBiomeKey === 'hoi_an') {
            const anchorBridge = queryHoiAnBridgeSurface(tpvAnchor.x, tpvAnchor.z);
            const preCamBridge = queryHoiAnBridgeSurface(directPose.eyePos.x, directPose.eyePos.z);
            if (anchorBridge.onBridge || preCamBridge.onBridge) {
              const distToCam = Math.hypot(
                directPose.eyePos.x - tpvAnchor.x,
                directPose.eyePos.z - tpvAnchor.z
              );
              if (distToCam > 1.8) {
                const pullT = 1.45 / distToCam;
                directPose.eyePos.x = THREE.MathUtils.lerp(tpvAnchor.x, directPose.eyePos.x, pullT);
                directPose.eyePos.z = THREE.MathUtils.lerp(tpvAnchor.z, directPose.eyePos.z, pullT);
              }
              const postCamBridge = queryHoiAnBridgeSurface(directPose.eyePos.x, directPose.eyePos.z);
              const deckCap = Math.min(
                anchorBridge.onBridge ? anchorBridge.deckY : 99,
                postCamBridge.onBridge ? postCamBridge.deckY : 99
              );
              const safeFloor = Math.max(
                (myWaterY ?? -0.54) + 0.24,
                sampleVietnameseBaseTerrain(directPose.eyePos.x, directPose.eyePos.z, 'hoi_an') + 0.25
              );
              directPose.eyePos.y = Math.max(safeFloor, Math.min(directPose.eyePos.y, deckCap - 0.32));
            }
          }
        }
        fpvRigGroup.visible = false;
      } else {
        directPose = computeFpvCameraPose({
          charPos: isUserGhost ? mySeat.ghostPos : mySeat.currentPos,
          isGhost: isUserGhost,
          yaw: st.fpvYaw,
          pitch: st.fpvPitch,
          elapsedSec: elapsedTotal,
          isMoving: hasMoveInput,
          stance: fpvStance,
          isSprinting: isLivingSprinting && !isCrouching,
          jumpHeight: myCamJumpHeight,
          crouchBlend: mySeat.crouchBlend,
          groundY: myGroundBaseY,
          strafeInput: inputX,
        });
        if (!isUserGhost && myWaterY !== null) {
          directPose.eyePos.y = Math.max(myWaterY + 0.34, directPose.eyePos.y);
        }
        fpvRigGroup.visible = !isNightBlindfolded;
        const handBobFreq = !hasMoveInput ? 2.2 : isLivingSprinting ? 13.8 : 10.4;
        const handBobAmp = !hasMoveInput ? 0.006 : isLivingSprinting ? 0.032 : 0.019;
        fpvLeftHandGroup.position.y = -0.25 + Math.sin(elapsedTotal * handBobFreq) * handBobAmp;
        fpvLeftHandGroup.position.x = -0.27 + Math.cos(elapsedTotal * handBobFreq * 0.5) * handBobAmp;

        if (st.fpvThrowSwingTimer > 0) {
          st.fpvThrowSwingTimer = Math.max(0, st.fpvThrowSwingTimer - simDt);
        }
        const myVotedInFpv = Boolean(
          isVotingPhase &&
            me?.isAlive &&
            (latestVoteByVoter.get(me.id) || st.selectedTargetId) &&
            (latestVoteByVoter.get(me.id) || st.selectedTargetId) !== CAMPFIRE_ABSTAIN_ID
        );
        const isFpvPointing =
          !st.activePropTool && (myVotedInFpv || (isVotingPhase && Boolean(st.aimedPlayerId)));
        fpvPointFinger.visible = isFpvPointing;

        let swingY = 0;
        let swingZ = 0;
        let swingRotX = 0;
        if (st.fpvThrowSwingTimer > 0) {
          const nt = 1 - st.fpvThrowSwingTimer / 0.52;
          if (nt < 0.32) {
            const p1 = nt / 0.32;
            swingY = p1 * 0.14;
            swingZ = p1 * 0.12;
            swingRotX = p1 * 0.65;
          } else {
            const p2 = (nt - 0.32) / 0.68;
            swingY = THREE.MathUtils.lerp(0.14, -0.06, p2);
            swingZ = THREE.MathUtils.lerp(0.12, -0.24, p2);
            swingRotX = THREE.MathUtils.lerp(0.65, -0.85, p2);
          }
        } else if (isFpvPointing) {
          swingY = 0.05;
          swingZ = -0.07;
          swingRotX = 0.04;
        }
        fpvRightHandGroup.position.y =
          -0.28 - Math.sin(elapsedTotal * handBobFreq) * handBobAmp + swingY;
        fpvRightHandGroup.position.z = -0.48 + swingZ;
        fpvRightHandGroup.rotation.x = swingRotX;
        fpvRigGroup.rotation.z = THREE.MathUtils.damp(fpvRigGroup.rotation.z, directPose.headRoll, 10, dt);

        const isMeWolf = Boolean(me && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup'));
        fpvClawsGroup.visible = isMeWolf && !st.activePropTool && !isFpvPointing;
        fpvHeldTomato.visible = st.activePropTool === 'tomato';
        fpvHeldEgg.visible = st.activePropTool === 'egg';
        fpvHeldRose.visible = st.activePropTool === 'rose';
        fpvHeldWater.visible = st.activePropTool === 'water';
      }

      fpvHeadRoll = directPose.headRoll;
      _targetCamPos.set(directPose.eyePos.x, directPose.eyePos.y, directPose.eyePos.z);
      _targetLookAt.set(directPose.lookTarget.x, directPose.lookTarget.y, directPose.lookTarget.z);

      // Use actual rendered view ray in TPV so center crosshair matches shoulder camera tilt
      const aimRay = isThirdPerson
        ? computeCameraViewRay(directPose.eyePos, directPose.lookTarget)
        : directPose.forward;

      const candidates = [];
      for (let idx = 0; idx < count; idx++) {
        const p = activePlayers[idx];
        const s = seats[idx];
        if (!p || !s) continue;
        const useGhostPos = !p.isAlive && s.ghostGroup.visible;
        const isVisible = useGhostPos ? s.ghostGroup.visible : s.group.visible;
        if (!isVisible) continue;
        candidates.push({
          playerId: p.id,
          pos: useGhostPos
            ? {
                x: s.ghostPos.x,
                y: s.ghostPos.y + 0.85,
                z: s.ghostPos.z,
              }
            : {
                x: s.currentPos.x,
                y: s.currentPos.y + (p.isAlive ? 1.25 : 0.85),
                z: s.currentPos.z,
              },
          visible: isVisible,
        });
      }
      st.aimedPlayerId = findFpvCrosshairTarget({
        eyePos: directPose.eyePos,
        forward: aimRay,
        candidates,
        selfPlayerId: st.userPlayerId,
      });

      // Detect aiming directly at own wooden stool when roaming so [E]/Click sits back down!
      if (!st.aimedPlayerId && st.isUserRoaming && me?.isAlive) {
        const toStoolX = mySeat.homePos.x - directPose.eyePos.x;
        const toStoolY = mySeat.homePos.y + 0.45 - directPose.eyePos.y;
        const toStoolZ = mySeat.homePos.z - directPose.eyePos.z;
        const sDist = Math.hypot(toStoolX, toStoolY, toStoolZ);
        const sDot =
          sDist > 0.35 && sDist < 12
            ? (toStoolX * aimRay.x + toStoolY * aimRay.y + toStoolZ * aimRay.z) / sDist
            : 0;
        st.aimedOwnSeat = sDot > 0.945;
      } else {
        st.aimedOwnSeat = false;
      }

      // Also detect aiming directly at the central Campfire during Voting Phase!
      if (!st.aimedPlayerId && !st.aimedOwnSeat && isVotingPhase) {
        const toFireX = -directPose.eyePos.x;
        const toFireY = 0.72 - directPose.eyePos.y;
        const toFireZ = -directPose.eyePos.z;
        const fDist = Math.hypot(toFireX, toFireY, toFireZ);
        const fDot =
          fDist > 0.5 && fDist < 18
            ? (toFireX * aimRay.x + toFireY * aimRay.y + toFireZ * aimRay.z) / fDist
            : 0;
        st.aimedCampfire = fDot > 0.945;
      } else {
        st.aimedCampfire = false;
      }
    } else {
      fpvRigGroup.visible = false;
      st.aimedPlayerId = null;
      st.aimedCampfire = false;
      st.aimedOwnSeat = false;
      // no vote push-in on tall phones (it cut the two side seats off), nor from above (the far seats go under the clock)
        const dist = framing.dist * st.cameraDist * (isVotingPhase && camera.aspect >= 0.75 && st.cameraPreset !== 'overhead' ? 0.94 : 1);
      const polar = st.polarAngle;

      const horizDist = Math.cos(polar) * dist;
      _targetCamPos.set(
        Math.sin(st.azimuthAngle) * horizDist,
        Math.max(0.8, Math.sin(polar) * dist),
        Math.cos(st.azimuthAngle) * horizDist
      );
      _targetLookAt.set(0, framing.lookY, 0);

      const focusId = st.hoveredPlayerId || st.selectedTargetId;
      if (focusId && !st.isTitleScreen && !st.isDraggingOrbit) {
        const focusSeat = seats.find((s) => s.playerId === focusId);
        if (focusSeat && (focusSeat.group.visible || focusSeat.ghostGroup.visible)) {
          _targetLookAt.lerp(focusSeat.worldPos, 0.16);
        }
      }
    }

    if (st.aimedPlayerId !== st.lastReportedAimedId) {
      st.lastReportedAimedId = st.aimedPlayerId;
      st.onAimedPlayerChange?.(st.aimedPlayerId);
    }
    if (st.aimedCampfire !== st.lastReportedAimedCampfire) {
      st.lastReportedAimedCampfire = st.aimedCampfire;
      st.onAimedCampfireChange?.(st.aimedCampfire);
    }
    if (st.aimedOwnSeat !== st.lastReportedAimedOwnSeat) {
      st.lastReportedAimedOwnSeat = st.aimedOwnSeat;
      st.onAimedOwnSeatChange?.(st.aimedOwnSeat);
    }
    if (st.isUserRoaming !== st.lastReportedRoaming) {
      st.lastReportedRoaming = st.isUserRoaming;
      st.onRoamingStateChange?.(st.isUserRoaming);
    }

    boardUp = false;
    if (biteShot) {
      // The pack's scene: the victim's face in three-quarter, held still.
      fpvRigGroup.visible = false;
      _targetLookAt.copy(biteShot.look);
      _targetCamPos.copy(biteShot.pos);
      // short landscape screens: the banners reach down to the head, so sit the victim a little lower
      verdictShift = { x: biteShot.offX, y: window.innerHeight < 560 ? -window.innerHeight * 0.08 : 0 };
    } else if (st.verdictIds?.length && !activeDeathCinematic && !st.gameWinner && !reducedMotion) {
      // A public death: cut to a three-quarter shot of that seat with the village behind, and hold still.
      const victims = activePlayers.flatMap((p, i) => (st.verdictIds!.includes(p.id) ? [i] : []));
      if (victims.length) {
        fpvRigGroup.visible = false;
        const { innerWidth: w, innerHeight: h } = window;
        const key = `${st.verdictIds.join()}|${w}x${h}`;
        const poster = document.querySelector<HTMLElement>('[data-testid="gm-announcement-overlay"] > .ui-panel');
        if (staging?.key !== key) {
          const shot = frameVerdict(seats.slice(0, activePlayers.length).map((s) => s.homePos), activePlayers.map((p) => p.isAlive), victims, { w, h, fov: framing.fov });
          const freeH = Math.max(90, h - (poster?.offsetHeight ?? 0) - 16);
          // once the poster is up, pan so the tombstone sits in what it leaves free
          staging = { key, pos: shot.pos, look: shot.look, offX: shot.offX, victims, steleYaw: shot.steleYaw, boardY: Math.max(0, shot.groundY - freeH * 0.6) };
        }
        staging.victims.forEach((i, k) => (seats[i].tombstoneGroup.children[0].rotation.y = staging!.steleYaw[k]));
        _targetLookAt.copy(staging.look);
        _targetCamPos.copy(staging.pos);
        boardUp = Boolean(poster && !poster.classList.contains('invisible'));
        verdictShift = { x: staging.offX, y: boardUp ? staging.boardY : 0 };
      }
    } else {
      staging = null;
    }

    return fpvHeadRoll;
  };
  let verdictShift: { x: number; y: number } | null = null; // view offset of a staged death: clear of the poster or film bands

  type BiteShot = ReturnType<typeof frameVerdict>;
  let biteShot: BiteShot | null = null;
  let biteCache: { key: string; start: number; shots: BiteShot[]; azimuths: number[] } | null = null;
  /**
   * The shot of the wolf pack's scene (both victims of a frenzy, one after the other), and the lens azimuth from each
   * victim so the pack stands clear of it. Null when there is no scene, or the viewer looks through their own eyes.
   */
  const stageBite = ({ st, bite, isDirectLook, activePlayers, framing }: Frame, { seats }: SeatRig): number[] | null => {
    const victims = [bite?.primaryTargetId, bite?.secondaryTargetId]
      .map((id) => activePlayers.findIndex((p) => p.id === id))
      .filter((i) => i >= 0);
    if (!bite || isDirectLook || !victims.length) return (biteShot = biteCache = null);
    const { innerWidth: w, innerHeight: h } = window;
    const key = `${bite.id}|${w}x${h}`;
    if (biteCache?.key !== key) {
      const spots = seats.slice(0, activePlayers.length).map((s) => s.homePos);
      const sitting = activePlayers.map((p) => p.isAlive && !bite.actorIds.includes(p.id)); // the wolves left their stools
      const shots = victims.map((i) => frameVerdict(spots, sitting, [i], { w, h, fov: framing.fov }, w < h ? BITTEN_TALL : BITTEN));
      const azimuths = shots.map((shot, k) => Math.atan2(shot.pos.x - spots[victims[k]].x, shot.pos.z - spots[victims[k]].z));
      biteCache = { key, start: performance.now(), shots, azimuths };
    }
    // 1.05 s: the pack turns to its second victim (see nightActionDirector)
    biteShot = biteCache.shots[performance.now() - biteCache.start > 1050 ? biteCache.shots.length - 1 : 0];
    return biteCache.azimuths;
  };
  let boardUp = false;

  let staging: { key: string; pos: THREE.Vector3; look: THREE.Vector3; offX: number; boardY: number; victims: number[]; steleYaw: number[] } | null = null; // computed once

  /** Heights of the two ink bands over the death film. */
  const filmBands = (): [number, number] => {
    const film = document.querySelector('[data-testid="night-death-cinematic-overlay"]');
    return [film?.firstElementChild?.clientHeight ?? 0, film?.lastElementChild?.clientHeight ?? 0];
  };

  // Timed camera moves (wall clock, so a slow first frame cannot leave them behind): the flight from the title into
  // the ring, and the push towards a public death.
  let wasTitle = false;
  let wasStaged = false;
  let wasFilm = false;
  let wasFarewell = false;
  let flight: { start: number; ms: number; pos: THREE.Vector3; look: THREE.Vector3; arrive?: boolean } | null = null;
  const fly = (ms: number, arrive?: boolean) => {
    flight = { start: performance.now(), ms, pos: camera.position.clone(), look: _currentLookAt.clone(), arrive };
  };

  const apply = ({ st, dt, shake, isDirectLook, targetFov, reducedMotion, activeDeathCinematic, farewell }: Frame, fpvHeadRoll: number) => {
    if (Boolean(farewell) !== wasFarewell) fly(900); // up to the string, back down to the winners
    wasFarewell = Boolean(farewell);
    if (wasTitle && !st.isTitleScreen && !reducedMotion) fly(FLIGHT.ms, true);
    wasTitle = st.isTitleScreen;
    const staged = verdictShift !== null && !activeDeathCinematic;
    if (activeDeathCinematic && !wasFilm) st.snapCameraImmediate = true; // framed from its first frame
    wasFilm = Boolean(activeDeathCinematic);
    if (staged && !wasStaged) {
      if (reducedMotion) st.snapCameraImmediate = true; // a cut, not a move
      else fly(STAGE_PUSH_MS);
    }
    wasStaged = staged;
    if (flight) {
      st.snapCameraImmediate = false;
      const t = Math.min(1, (performance.now() - flight.start) / flight.ms);
      const k = t * t * (3 - 2 * t);
      camera.position.lerpVectors(flight.pos, _targetCamPos, k);
      _currentLookAt.lerpVectors(flight.look, _targetLookAt, k);
      if (t === 1) {
        if (flight.arrive) window.dispatchEvent(new Event('village:arrived')); // the role card may come now
        flight = null;
      }
    } else if (st.snapCameraImmediate) {
      st.snapCameraImmediate = false;
      camera.position.copy(_targetCamPos);
      _currentLookAt.copy(_targetLookAt);
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    } else {
      const dampFactor = 1 - Math.exp((isDirectLook ? -18 : -5.2) * dt);
      camera.position.lerp(_targetCamPos, dampFactor);
      _currentLookAt.lerp(_targetLookAt, dampFactor);
    }

    if (shake > 0.0001) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.4;
      camera.position.y += (Math.random() - 0.5) * shake * 0.3;
    }
    camera.lookAt(_currentLookAt);
    if (isDirectLook && Math.abs(fpvHeadRoll) > 0.0005) {
      camera.rotateZ(fpvHeadRoll);
    }
    panAboveSheet(st.isUiOverlayOpen, dt);
    panBesideLobby(st.isTitleScreen, reducedMotion ? 1 : 1 - Math.exp(-8 * dt));
    if (verdictShift !== null) {
      result = { pos: _targetCamPos, look: _targetLookAt, offX: verdictShift.x, offY: verdictShift.y };
      resultKey = '';
    }
    panToResult(Boolean(st.gameWinner) || (st.isTitleScreen && sheet !== null) || verdictShift !== null, reducedMotion || (verdictShift !== null && !boardUp) ? 1 : 1 - Math.exp(-5 * dt));
  };

  // Wide screens: the waiting-room panel covers the left side, so slide the ring into what is left of the view.
  let side = 0;
  const panBesideLobby = (title: boolean, ease: number) => {
    const rect = title ? document.querySelector('[data-testid="room-lobby-modal"] > *')?.getBoundingClientRect() : undefined;
    const { innerWidth: w, innerHeight: h } = window;
    // no panel: on landscape the title still leans right, clear of the logo column
    const target = sheet ? 0 : rect && rect.width < w * 0.6 && rect.left < w * 0.1 ? rect.right / 2 : title && w >= h * 1.2 ? w * 0.082 : 0;
    if (target === 0 && side === 0) return;
    side += (target - side) * ease;
    if (target === 0 && side < 0.5) {
      side = 0;
      camera.clearViewOffset();
    } else camera.setViewOffset(w, h, -side, 0, w, h);
  };

  let result: ReturnType<typeof frameWinners> | null = null;
  let resultKey = '';
  const frameResult = (winner: string, players: Frame['activePlayers'], seats: SeatRig['seats'], fov: number) => {
    const { innerWidth: w, innerHeight: h } = window;
    const rect = document.querySelector('[data-testid="game-over-modal"] > .ui-panel')?.getBoundingClientRect() ?? null;
    const free = freeArea(w, h, rect);
    const focus = resultFocus(players, winner);
    const spots = focus.seats.map((i) => seats[i].homePos);
    const key = `${w}x${h}|${fov}|${focus.fallen}|${Object.values(free).map(Math.round)}|${spots.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`)}`;
    if (key === resultKey) return;
    resultKey = key;
    result = frameWinners(spots, free, { w, h, fov }, focus.fallen);
  };
  const frameLobby = (count: number, seats: SeatRig['seats'], fov: number, sheet: DOMRect) => {
    const { innerWidth: w, innerHeight: h } = window;
    const free = freeArea(w, h, sheet);
    const key = `lobby|${w}x${h}|${fov}|${Math.round(free.w)}x${Math.round(free.h)}|${count}`;
    if (key === resultKey) return;
    resultKey = key;
    // The anchor is placed for empty stools too. Higher than the result shot so the far seats clear the near ones.
    const spots = Array.from({ length: count }, (_, i) => seats[i].seatAnchorGroup.position);
    result = frameWinners(spots, free, { w, h, fov }, false, 0.55);
  };
  /** The waiting-room panel when it leaves the camera a strip: a bottom sheet (upright phone) or a side panel. */
  const lobbySheet = () => {
    const panel = document.querySelector<HTMLElement>('[data-testid="room-lobby-modal"] > *');
    const rect = panel?.getBoundingClientRect();
    return rect && (panel!.dataset.side !== undefined || (rect.width >= window.innerWidth * 0.75 && rect.top > window.innerHeight * 0.15)) ? rect : null;
  };
  let shift = { x: 0, y: 0 };
  const panToResult = (on: boolean, ease: number) => {
    const to = on && result ? { x: result.offX, y: result.offY } : { x: 0, y: 0 };
    if (!on && shift.x === 0 && shift.y === 0) return;
    const { innerWidth: w, innerHeight: h } = window;
    shift = { x: shift.x + (to.x - shift.x) * ease, y: shift.y + (to.y - shift.y) * ease };
    if (!on && Math.abs(shift.x) < 0.5 && Math.abs(shift.y) < 0.5) {
      shift = { x: 0, y: 0 };
      camera.clearViewOffset();
    } else camera.setViewOffset(w, h, shift.x, shift.y, w, h);
  };

  // Phones: the chat sheet covers the lower screen, so pan the view up to keep the ring visible above it. A drawer on
  // the right (sideways phone, desktop) covers that side, so the view slides until the fire sits in what is left.
  let pan = 0;
  let panX = 0;
  const fire = new THREE.Vector3();
  const panAboveSheet = (overlayOpen: boolean, dt: number) => {
    const rect = overlayOpen ? document.querySelector('[data-testid="chat-drawer"], [data-testid="agrou-notebook-drawer"]')?.getBoundingClientRect() : undefined;
    const { innerWidth: w, innerHeight: h } = window;
    const covered = rect && rect.width >= w * 0.9 && rect.top > 0 ? rect : null;
    const aside = rect && rect.width < w * 0.6 && rect.left > w * 0.3 ? rect : null;
    if (!covered && !aside && pan === 0 && panX === 0) return;
    camera.updateMatrixWorld();
    fire.set(0, 1, 0).project(camera);
    const fireY = ((1 - fire.y) / 2) * h + pan; // where the fire sits without the pan
    const fireX = ((fire.x + 1) / 2) * w + panX;
    // Never more than brings the middle of the screen to the middle of the free part: a camera looking away from the
    // fire, or a result framing that owns the view offset for a while, reads it far off screen.
    const targetX = aside ? Math.min((w - aside.left) / 2, Math.max(0, fireX - aside.left / 2)) : 0;
    // the ring is centred under the clock, not under the screen's edge: the far heads and their names sat behind it
    const top = covered ? document.querySelector('[data-testid="moon-dial"]')?.getBoundingClientRect().bottom ?? 56 : 56;
    const target = covered ? Math.min(h * 0.45, Math.max(0, fireY - (top + covered.top) / 2)) : 0;
    const ease = 1 - Math.exp(-8 * dt);
    pan += (target - pan) * ease;
    panX += (targetX - panX) * ease;
    if (target === 0 && targetX === 0 && pan < 0.5 && panX < 0.5) {
      pan = panX = 0;
      camera.clearViewOffset();
    } else camera.setViewOffset(w, h, panX, pan, w, h);
  };

  // Night and day swap where a living player hears from: the ear walks there, a jump would be heard.
  let earAtSeat = false;
  let earMovedAt = -Infinity;
  const earFrom = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), up: new THREE.Vector3() };
  const syncAudioListener = (
    { st, me, activeBiomeKey, isDay, isNightBlindfolded, isDirectLook, isUserGhost, mySeatNow }: Frame,
    nowMs: number
  ) => {
    // Update 3D Spatial Audio Listener at ~18 Hz (every 55ms) with zero-GC scratch vectors
    if (nowMs - lastSpatialAudioSync >= 55) {
      // Online only: against the bots nobody sits beside you, so the ear stays with the camera there.
      const atSeat = sound.isOnlineNight() && st.phase === 'night' && !st.isTitleScreen && Boolean(me?.isAlive && mySeatNow);
      if (atSeat !== earAtSeat && lastSpatialAudioSync > 0) {
        earFrom.pos.copy(_earPos); // what was last heard
        earFrom.fwd.copy(_earFwd);
        earFrom.up.copy(_earUp);
        earMovedAt = nowMs;
      }
      earAtSeat = atSeat;
      lastSpatialAudioSync = nowMs;
      if (isUserGhost && mySeatNow) {
        _earPos.set(mySeatNow.ghostPos.x, mySeatNow.ghostPos.y + 1.0, mySeatNow.ghostPos.z);
      } else if ((isDirectLook || st.isUserRoaming) && mySeatNow) {
        _earPos.copy(mySeatNow.worldPos);
      } else {
        _earPos.copy(camera.position);
      }
      _earFwd.set(0, 0, -1).transformDirection(camera.matrixWorld);
      _earUp.set(0, 1, 0).transformDirection(camera.matrixWorld);
      // At night every living player hears from the sleeping spot, awake or not, whatever the view: a camera that
      // pulls out on your turn made the fire 8 dB quieter, and the player beside you heard who was up.
      if (atSeat) {
        const { x, z } = mySeatNow!.homePos;
        const r = Math.hypot(x, z) || 1;
        const k = Math.min(6.4, r) / r; // the blindfold camera's spot
        _earPos.set(x * k, 1.62, z * k);
        _earFwd.set(-x, 0, -z).normalize();
        _earUp.set(0, 1, 0);
      }
      const left = 1 - (nowMs - earMovedAt) / EAR_GLIDE_MS;
      if (left > 0) {
        const t = left * left * (3 - 2 * left);
        _earPos.lerp(earFrom.pos, t);
        _earFwd.lerp(earFrom.fwd, t).normalize();
        _earUp.lerp(earFrom.up, t).normalize();
      }
      sound.updateSpatialFrame({
        x: _earPos.x,
        y: _earPos.y,
        z: _earPos.z,
        fx: _earFwd.x,
        fy: _earFwd.y,
        fz: _earFwd.z,
        ux: _earUp.x,
        uy: _earUp.y,
        uz: _earUp.z,
        biome: activeBiomeKey,
        isDay: isDay || st.isTitleScreen, // ambient audio keeps its daytime bed on the title screen
        isNightBlindfolded,
      });
    }
  };

  return { update, apply, syncAudioListener, stageBite };
}
