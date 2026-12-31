import type { RealtimePlayerPose } from '../../../server/realtimeRooms';
import { sampleTerrainHeight } from '../buildAgrouEnvironment';
import type { Frame, SeatSlot } from '../scene/types';
import type { SeatPlacement } from '../characters/placeSeat';

export function broadcastLocalPose({ st, activeDeathCinematic, activeBiomeKey }: Frame, { seat, p, isMe }: SeatSlot, { moveSpeedRatio, distFromStool }: SeatPlacement) {
  // Throttled broadcast of local player's 3D pose (~12 Hz on change, immediate on state flips, 2s keepalive)
  // Never leak poses during cutscenes, night skill animations, or while living players sleep at night.
  if (
    isMe &&
    !st.isTitleScreen &&
    st.onLocalPlayerPose &&
    !activeDeathCinematic &&
    !seat.nightCutsceneOverride &&
    !st.activeNightScene &&
    !(st.phase === 'night' && p.isAlive)
  ) {
    const nowMs = Date.now();
    const localIsGhost = !p.isAlive;
    const poseX = localIsGhost ? seat.ghostPos.x : seat.currentPos.x;
    // a ghost's height without its bob: the bob alone would count as moving, 10 packets a second while it rests
    const poseY = localIsGhost ? sampleTerrainHeight(seat.ghostPos.x, seat.ghostPos.z, activeBiomeKey) + seat.ghostHoverHeight : seat.currentPos.y;
    const poseZ = localIsGhost ? seat.ghostPos.z : seat.currentPos.z;
    const poseStance: RealtimePlayerPose['stance'] = localIsGhost
      ? 'ghost'
      : seat.yOffset > 0.08
      ? 'jumping'
      : seat.crouchBlend > 0.25
      ? 'crouching'
      : !st.isUserRoaming && distFromStool <= 0.22
      ? 'seated'
      : moveSpeedRatio > 1.25
      ? 'sprinting'
      : moveSpeedRatio > 0.15
      ? 'walking'
      : 'standing';
    // A sitter's body turns under a death film; that is nobody's business.
    const poseYaw = localIsGhost
      ? seat.ghostFacingYaw
      : seat.group.rotation.y + (poseStance === 'seated' ? 0 : seat.bodyGroup.rotation.y);

    const nextPose: Omit<RealtimePlayerPose, 'userId' | 'updatedAt'> = {
      x: Math.round(poseX * 1000) / 1000,
      y: Math.round(poseY * 1000) / 1000,
      z: Math.round(poseZ * 1000) / 1000,
      yaw: Math.round(poseYaw * 1000) / 1000,
      stance: poseStance,
      isRoaming: localIsGhost ? true : Boolean(st.isUserRoaming || distFromStool > 0.22),
      crouchBlend: Math.round(seat.crouchBlend * 100) / 100,
      jumpOffset: Math.round(seat.yOffset * 100) / 100,
      isGhost: localIsGhost,
      noBob: localIsGhost,
    };

    const prevPose = st.lastSentPose;
    const stateFlipped =
      !prevPose ||
      prevPose.isRoaming !== nextPose.isRoaming ||
      prevPose.isGhost !== nextPose.isGhost ||
      prevPose.stance !== nextPose.stance;
    const movedSignificantly =
      !prevPose ||
      Math.hypot(nextPose.x - prevPose.x, nextPose.z - prevPose.z) > 0.04 ||
      Math.abs(nextPose.y - prevPose.y) > 0.04 ||
      Math.abs(nextPose.yaw - prevPose.yaw) > 0.07 ||
      Math.abs(nextPose.jumpOffset - prevPose.jumpOffset) > 0.04 ||
      Math.abs(nextPose.crouchBlend - prevPose.crouchBlend) > 0.08;
    const dtPose = nowMs - st.lastPoseSentAt;
    // No keepalive while standing still: the Hub auto-pong keeps the socket alive for free and the server holds the last pose 5 min.
    if (stateFlipped || (movedSignificantly && dtPose >= 100)) {
      st.lastPoseSentAt = nowMs;
      st.lastSentPose = nextPose;
      st.onLocalPlayerPose(nextPose);
    }
  }
}
