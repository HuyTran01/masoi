import { BITE, DEATH, biteWolf, deathPose, hangSwing, hungClock } from '../deathTimeline';
import * as THREE from 'three';
import { CAMPFIRE_ABSTAIN_ID } from '../../../game/agrouMechanics';
import { applyAdventurerBodyPose, type AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Frame, SeatSlot } from '../scene/types';
import type { SeatPlacement } from './placeSeat';
import { seatPose } from '../puppet/poses';

const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const phase01 = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

/**
 * Public death clock: seconds since this seat visibly died, -1 while standing. The same for every
 * cause; a seat that was already dead when first seen is long finished.
 */
function stepDeathClock(seat: AgrouSeatVisual, alive: boolean, cinematicElapsed: number | null, dt: number) {
  if (cinematicElapsed !== null) seat.deathT = cinematicElapsed < 0.9 ? -1 : cinematicElapsed - 0.9;
  else if (alive) seat.deathT = -1;
  else if (seat.deathT < 0) seat.deathT = seat.wasAlive ? 0 : 99;
  else seat.deathT += dt;
  seat.wasAlive = alive;
}

/** Cosmetics, body pose, prop reactions, emotes, arm and head animation of one seated adventurer. */
export function animateSeat(
  frame: Frame,
  slot: SeatSlot,
  placed: SeatPlacement,
  seats: AgrouSeatVisual[]
) {
  const { st, dt, simDt, elapsedTotal, activePlayers, isNightBlindfolded, activeDeathCinematic, isVotingPhase,
    latestVoteByVoter, isFirstPerson, isDirectLook } = frame;
  const { i, seat, p, isMe, isDeathVictim, isDeathKiller } = slot;
  const { moveSpeedRatio, groundY, actualHorizDist } = placed;

  // Decay jump landing squash spring cleanly
  seat.landingCompress = THREE.MathUtils.damp(seat.landingCompress, 0, 12, dt);

  const reduced = Boolean(reducedMotion?.matches);
  // Puppets move in 12 fps steps; reduced motion freezes every decorative oscillation at rest.
  const t12 = reduced ? 0 : Math.floor(elapsedTotal * 12) / 12;
  stepDeathClock(seat, p.isAlive, isDeathVictim ? st.deathCinematicElapsed : null, simDt);
  if (p.isAlive) seat.hung = false;
  else if (st.verdictIds?.includes(p.id)) seat.hung = true;
  const deathT = seat.hung ? hungClock(seat.deathT) : seat.deathT;
  const showLivingOrDyingBody = p.isAlive || deathT < (reduced ? 0.15 : DEATH.gone);
  seat.bodyGroup.visible = showLivingOrDyingBody && !(isMe && isFirstPerson);
  seat.stoolGroup.visible = true;
  seat.shadowDisc.visible = showLivingOrDyingBody && !seat.isSwimming;

  // Wardrobe (hat + cloak) and seat number decide the shape; never the role.
  seat.applyLook(p);
  seat.cloakMat.color.setScalar(1);
  if (seat.isSwimming && p.isAlive) {
    seat.wetTimer = Math.max(seat.wetTimer, 4.0);
  }
  if (seat.wetTimer > 0 && p.isAlive) {
    seat.wetTimer = Math.max(0, seat.wetTimer - simDt);
    const wetFactor = Math.min(1, seat.wetTimer / 1.0); // glossy for 3.5s, dries smoothly over final 1.0s
    seat.cloakMat.roughness = THREE.MathUtils.lerp(seat.baseCloakRoughness, 0.24, wetFactor);
    seat.cloakMat.color.multiplyScalar(THREE.MathUtils.lerp(1.0, 0.78, wetFactor));
  } else {
    seat.wetTimer = 0;
    seat.cloakMat.roughness = seat.baseCloakRoughness;
  }

  const isMayor = Boolean(st.mayorId && p.id === st.mayorId && p.isAlive);
  seat.mayorCrownGroup.visible = isMayor;
  if (isMayor) {
    seat.mayorCrownGroup.rotation.y += simDt * 1.9;
    seat.mayorCrownGroup.position.y = 0.38 + Math.sin(elapsedTotal * 3.5) * 0.025;
  }

  // Apply articulated leg & body pose (Seated <-> Standing <-> Walk/Sprint <-> Crouch <-> Jump <-> Deep-Water Swimming!)
  seat.koProgress = deathT >= 0 ? 1 : 0;
  applyAdventurerBodyPose(seat, {
    standFactor: seat.standFactor,
    walkPhase: seat.walkPhase,
    moveSpeedRatio,
    crouchBlend: seat.crouchBlend,
    jumpHeight: seat.isSwimming ? 0 : seat.yOffset,
    landingCompress: seat.landingCompress,
    koProgress: seat.koProgress,
    swimBlend: seat.swimBlend,
    swimPhase: seat.swimPhase,
  });
  seat.worldPos.set(seat.currentPos.x, groundY + seat.bodyGroup.position.y + seat.headTop + 0.16, seat.currentPos.z);
  seat.bodyGroup.rotation.x = 0;

  // Seated habit of this seat; fades out as the puppet stands up.
  const pose = seatPose(i);
  const sitting = p.isAlive ? 1 - seat.standFactor : 0;
  seat.torsoGroup.rotation.x += pose.lean * sitting;
  seat.rightHipPivot.rotation.x += pose.cross[1] * sitting;
  seat.rightHipPivot.rotation.z = pose.cross[0] * sitting;

  if (p.isAlive || st.gameWinner) seat.tombstoneGroup.children[0].rotation.y = 0; // turned to the camera of its death
  // The stele rises out of the ground with five puffs of dust once the body has sunk.
  const rise = reduced ? (deathT >= 0.15 ? 1 : 0) : phase01(deathT, DEATH.steleFrom, DEATH.steleTo);
  seat.tombstoneGroup.visible = !p.isAlive && !activeDeathCinematic && !(isMe && isFirstPerson) && rise > 0;
  seat.tombstoneGroup.position.y = -0.7 * (1 - rise * rise * (3 - 2 * rise));
  seat.dustPuffs.visible = !reduced && deathT > DEATH.steleFrom && deathT < DEATH.steleFrom + 1;
  seat.dustPuffs.scale.setScalar(0.4 + phase01(deathT, DEATH.steleFrom, DEATH.steleFrom + 1));
  seat.dustPuffs.position.y = -seat.tombstoneGroup.position.y;

  if (seat.reactionTimer > 0 && p.isAlive) {
    seat.reactionTimer = Math.max(0, seat.reactionTimer - simDt);
    if (seat.reactionTimer === 0) seat.reactionType = 'none';
  } else if (!p.isAlive) {
    seat.reactionTimer = 0;
    seat.reactionType = 'none';
  }
  if (seat.emoteTimer > 0 && p.isAlive) {
    seat.emoteTimer = Math.max(0, seat.emoteTimer - simDt);
    if (seat.emoteTimer === 0) seat.emoteType = null;
  } else if (!p.isAlive) {
    seat.emoteTimer = 0;
    seat.emoteType = null;
  }

  // Un-shadowed hit recoil & wobble decay BEFORE reaction branching!
  if (seat.hitRecoilTimer > 0) {
    seat.hitRecoilTimer = Math.max(0, seat.hitRecoilTimer - simDt);
  }
  if (seat.wobbleTimer > 0) {
    seat.wobbleTimer = Math.max(0, seat.wobbleTimer - simDt);
  }

  const isTomatoSplat = seat.reactionTimer > 0 && seat.reactionType === 'tomato_splat' && p.isAlive;
  const isEggDisgust = seat.reactionTimer > 0 && seat.reactionType === 'egg_disgust' && p.isAlive;
  const isWaterShiver = seat.reactionTimer > 0 && seat.reactionType === 'water_shiver' && p.isAlive;
  const isHappyDancing = seat.reactionTimer > 0 && seat.reactionType === 'happy_dance' && p.isAlive;
  const isAngryReacting = isTomatoSplat || isEggDisgust;
  const activeEmote = seat.emoteTimer > 0 && p.isAlive ? seat.emoteType : null;

  seat.angerAuraGroup.visible = isAngryReacting;
  seat.happyAuraGroup.visible = isHappyDancing;

  // Physical Voting Arm Pointing: triggers on voted target OR human's selected vote target!
  const votedTargetId = isVotingPhase
    ? latestVoteByVoter.get(p.id) || (isMe && st.selectedTargetId ? st.selectedTargetId : undefined)
    : undefined;
  const isPointingVote = Boolean(
    p.isAlive && votedTargetId && votedTargetId !== CAMPFIRE_ABSTAIN_ID
  );
  const isTitlePointing = st.isTitleScreen && p.isAlive && (i === 0 || i === 1 || i === 5);
  // Trembles from 40% of the votes cast.
  const votesCast = Object.values(st.votesMap).reduce((sum, v) => sum + v, 0);
  const isUnderHeavySuspicion =
    isVotingPhase && p.isAlive && (st.votesMap[p.id] || 0) >= Math.max(2, votesCast * 0.4) && !isPointingVote;
  const isHunterAiming = Boolean(
    isDeathKiller && activeDeathCinematic?.causeType === 'hunter_shot'
  );

  seat.musketGroup.visible = isHunterAiming;
  if (isHunterAiming) {
    const smokePulse = 0.85 + Math.sin(elapsedTotal * 8) * 0.25;
    seat.musketSmoke.scale.setScalar(smokePulse);
  }

  // Compute Exact Torso + Arm Aim toward Thrown Prop Target OR Voted Suspect!
  let targetTorsoYaw = 0;
  let targetArmAimYaw = 0;
  if (seat.throwAnimTimer > 0) {
    const relYaw = seat.throwTargetYaw - (seat.group.rotation.y + seat.bodyGroup.rotation.y);
    const normYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
    targetTorsoYaw = THREE.MathUtils.clamp(normYaw, -1.15, 1.15);
  } else if (isPointingVote && votedTargetId) {
    const tIdx = activePlayers.findIndex((pl) => pl.id === votedTargetId);
    if (tIdx !== -1 && seats[tIdx]) {
      const dx = seats[tIdx].currentPos.x - seat.currentPos.x;
      const dz = seats[tIdx].currentPos.z - seat.currentPos.z;
      const worldAimYaw = Math.atan2(dx, dz);
      const relYaw = worldAimYaw - (seat.group.rotation.y + seat.bodyGroup.rotation.y);
      const normYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
      targetTorsoYaw = THREE.MathUtils.clamp(normYaw * 0.72, -1.08, 1.08);
      targetArmAimYaw = THREE.MathUtils.clamp(normYaw - targetTorsoYaw, -0.78, 0.78);
    }
  } else if (isTitlePointing) {
    targetTorsoYaw = i === 1 ? -0.35 : 0.28;
  }
  seat.torsoGroup.rotation.y = THREE.MathUtils.damp(
    seat.torsoGroup.rotation.y,
    targetTorsoYaw,
    seat.throwAnimTimer > 0 ? 14 : 7.5,
    dt
  );

  // Distinct 4-Prop Victim Reactions, Directional Impact Recoil & Emote Body Modifiers!
  if (seat.hitRecoilTimer > 0) {
    const imp = Math.sin((seat.hitRecoilTimer / 0.24) * Math.PI);
    const facing = seat.group.rotation.y + seat.bodyGroup.rotation.y;
    const localBack = -(seat.hitRecoilX * Math.sin(facing) + seat.hitRecoilZ * Math.cos(facing));
    const localSide = seat.hitRecoilX * Math.cos(facing) - seat.hitRecoilZ * Math.sin(facing);
    seat.torsoGroup.rotation.x += (-0.34 - localBack * 0.22) * imp;
    seat.bodyGroup.rotation.z = localSide * 0.32 * imp;
  } else {
    if (isTomatoSplat) {
      seat.bodyGroup.position.y += Math.abs(Math.sin(t12 * 14)) * 0.08;
      seat.bodyGroup.rotation.z = Math.sin(t12 * 22) * 0.14;
      seat.torsoGroup.rotation.x -= 0.12;
      seat.angerAuraGroup.rotation.y += simDt * 4.5;
    } else if (isEggDisgust) {
      // Hunched gagging cough posture
      seat.torsoGroup.rotation.x += 0.34 + Math.abs(Math.sin(t12 * 7.5)) * 0.16;
      seat.bodyGroup.rotation.z = Math.sin(t12 * 14) * 0.07;
      seat.angerAuraGroup.rotation.y += simDt * 3.8;
    } else if (isWaterShiver) {
      // High-frequency cold shivering
      seat.bodyGroup.rotation.z = Math.sin(t12 * 46) * 0.068;
      seat.torsoGroup.rotation.x += 0.14 + Math.sin(t12 * 38) * 0.03;
    } else if (isHappyDancing) {
      // Joyful spin dance!
      seat.bodyGroup.position.y += Math.abs(Math.sin(t12 * 11)) * 0.22;
      seat.bodyGroup.rotation.z = Math.sin(t12 * 11) * 0.16;
      seat.bodyGroup.rotation.y += simDt * 4.2;
      seat.happyAuraGroup.rotation.y += simDt * 3.6;
    } else if (activeEmote === 'dance') {
      seat.bodyGroup.position.y += Math.abs(Math.sin(t12 * 10)) * 0.18;
      seat.bodyGroup.rotation.z = Math.sin(t12 * 10) * 0.16;
    } else if (activeEmote === 'laugh') {
      seat.torsoGroup.rotation.x += -0.18 + Math.sin(t12 * 18) * 0.08;
      seat.bodyGroup.rotation.z = 0;
    } else if (activeEmote === 'panic' || isUnderHeavySuspicion) {
      seat.bodyGroup.rotation.z = Math.sin(t12 * Math.PI * 8 + i) * 0.05;
      seat.torsoGroup.rotation.x += -0.06;
    } else if (activeEmote === 'accuse' || isPointingVote || isTitlePointing) {
      seat.torsoGroup.rotation.x += 0.14;
      seat.bodyGroup.rotation.z = 0;
    } else if (seat.wobbleTimer > 0) {
      seat.bodyGroup.rotation.z = Math.sin(t12 * 36) * seat.wobbleTimer * 0.34;
    } else {
      seat.bodyGroup.rotation.z = THREE.MathUtils.damp(seat.bodyGroup.rotation.z, 0, 8, dt);
      seat.torsoGroup.rotation.x += p.isAlive ? Math.sin((t12 * Math.PI * 2) / 3.4 + i * 1.3) * 0.02 : 0;
    }
  }

  // Articulated Arm Poses (Throw Windup, 4 Distinct Prop Reactions, Clean Natural Voting Point!)
  const isSpeaking = st.activeSpeakers.includes(p.name) && p.isAlive;
  // Pointing replays whenever the vote changes: pull back, snap past the target by 12%, settle.
  const pointingAt = isPointingVote ? votedTargetId! : null;
  if (pointingAt !== seat.voteTargetId) {
    seat.voteTargetId = pointingAt;
    seat.voteT = 0;
  }
  seat.voteT += simDt;
  const isWalking = actualHorizDist > 0.003 || moveSpeedRatio > 0.08;
  seat.pointGlowMesh.visible = false; // index finger: only the pointing branch shows it

  if (isDeathKiller && activeDeathCinematic) {
    if (activeDeathCinematic.causeType === 'werewolf') {
      // claws raised, one swipe down, then the howl with arms thrown back
      const { swing, howl } = biteWolf(st.deathCinematicElapsed, reduced);
      const raised = -2.9 + 2.1 * swing - 0.8 * phase01(st.deathCinematicElapsed, BITE.strike + 0.35, BITE.howl);
      seat.rightArm.rotation.x = THREE.MathUtils.lerp(raised, 0.35, howl);
      seat.leftArm.rotation.x = THREE.MathUtils.lerp(raised + 0.15, 0.35, howl);
      const spread = 0.65 * (1 - swing) + 0.8 * howl; // claws beside the face, never over it
      seat.rightArm.rotation.z = spread - 0.3 * swing;
      seat.leftArm.rotation.z = -spread + 0.3 * swing;
    } else if (activeDeathCinematic.causeType === 'witch_poison') {
      seat.rightArm.rotation.x = -2.1 + Math.sin(t12 * 6) * 0.25;
      seat.leftArm.rotation.x = -1.2;
    }
    seat.rightArm.rotation.y = 0;
  } else if (seat.throwAnimTimer > 0) {
    seat.throwAnimTimer = Math.max(0, seat.throwAnimTimer - simDt);
    const normT = 1 - seat.throwAnimTimer / 0.55; // 0 -> 1
    // Phase 1 (0..0.32): Pull arm high back; Phase 2 (0.32..1.0): Whip arm forward!
    const throwX =
      normT < 0.32
        ? THREE.MathUtils.lerp(-0.4, -2.75, normT / 0.32)
        : THREE.MathUtils.lerp(-2.75, -0.15, (normT - 0.32) / 0.68);
    seat.rightArm.rotation.x = throwX;
    seat.rightArm.rotation.z = -0.25;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.x = -0.7;
  } else if (isHunterAiming) {
    seat.rightArm.rotation.x = -1.45;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = 0.15;
    seat.leftArm.rotation.x = -1.35;
    seat.leftArm.rotation.z = -0.35;
  } else if (isTomatoSplat) {
    // Right hand repeatedly wiping tomato off face while left arm braces back angrily
    seat.rightArm.rotation.x = -2.25 + Math.sin(t12 * 14) * 0.22;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = 0.45 + Math.sin(t12 * 14) * 0.26;
    seat.leftArm.rotation.x = -0.85;
    seat.leftArm.rotation.z = 0.32;
  } else if (isEggDisgust) {
    // Right hand waving rapidly in front of nose swatting rising green stink cloud
    seat.rightArm.rotation.x = -1.95;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = 0.25 + Math.sin(t12 * 17) * 0.52;
    seat.leftArm.rotation.x = -1.1;
    seat.leftArm.rotation.z = -0.42;
  } else if (isWaterShiver) {
    // Arms crossed tightly hugging chest in freezing soak
    seat.leftArm.rotation.x = -1.25;
    seat.rightArm.rotation.x = -1.25;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = -0.68 + Math.sin(t12 * 44) * 0.05;
    seat.rightArm.rotation.z = 0.68 - Math.sin(t12 * 44) * 0.05;
  } else if (activeEmote === 'panic') {
    seat.leftArm.rotation.x = -2.45 + Math.sin(t12 * 18 + i) * 0.18;
    seat.rightArm.rotation.x = -2.45 - Math.sin(t12 * 18 + i) * 0.18;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = -0.35;
    seat.rightArm.rotation.z = 0.35;
  } else if (isHappyDancing || activeEmote === 'dance') {
    seat.leftArm.rotation.x = -2.4 + Math.sin(t12 * 12) * 0.48;
    seat.rightArm.rotation.x = -2.4 - Math.sin(t12 * 12) * 0.48;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = 0.45;
    seat.rightArm.rotation.z = -0.45;
  } else if (activeEmote === 'wave') {
    seat.rightArm.rotation.x = -2.6;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = -0.45 + Math.sin(t12 * 14) * 0.45;
    seat.leftArm.rotation.x = -0.2;
    seat.leftArm.rotation.z = 0.14;
  } else if (activeEmote === 'accuse' || isPointingVote || isTitlePointing) {
    seat.pointGlowMesh.visible = true;
    const aim = -Math.PI / 2;
    const v = reduced ? 1 : seat.voteT;
    seat.rightArm.rotation.x = !isPointingVote || v >= 0.42
      ? aim
      : v < 0.12
      ? THREE.MathUtils.lerp(-0.36, -0.11, v / 0.12)
      : v < 0.3
      ? THREE.MathUtils.lerp(-0.11, aim * 1.12, (v - 0.12) / 0.18)
      : THREE.MathUtils.lerp(aim * 1.12, aim, (v - 0.3) / 0.12);
    seat.rightArm.rotation.y = targetArmAimYaw;
    seat.rightArm.rotation.z = -0.04;
    seat.leftArm.rotation.x = THREE.MathUtils.damp(seat.leftArm.rotation.x, -0.32, 8, dt);
    seat.leftArm.rotation.z = THREE.MathUtils.damp(seat.leftArm.rotation.z, 0.16, 8, dt);
  } else if (activeEmote === 'clap') {
    seat.leftArm.rotation.x = -1.1;
    seat.rightArm.rotation.x = -1.1;
    seat.rightArm.rotation.y = 0;
    const clapAmt = Math.abs(Math.sin(t12 * 16)) * 0.38;
    seat.leftArm.rotation.z = -0.35 + clapAmt;
    seat.rightArm.rotation.z = 0.35 - clapAmt;
  } else if (activeEmote === 'laugh') {
    seat.leftArm.rotation.x = -0.65 + Math.sin(t12 * 16) * 0.16;
    seat.rightArm.rotation.x = -0.65 - Math.sin(t12 * 16) * 0.16;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = 0.28;
    seat.rightArm.rotation.z = -0.28;
  } else if (seat.swimBlend > 0.22) {
    // Authentic breaststroke / freestyle swimming arm strokes in deep water!
    const sp = seat.swimPhase;
    const strokeAmp = moveSpeedRatio > 0.12 ? 1.15 : 0.45;
    seat.leftArm.rotation.x = -1.65 + Math.sin(sp) * strokeAmp;
    seat.rightArm.rotation.x = -1.65 + Math.sin(sp + (moveSpeedRatio > 0.12 ? Math.PI : 0.4)) * strokeAmp;
    seat.rightArm.rotation.y = THREE.MathUtils.damp(seat.rightArm.rotation.y, 0, 8, dt);
    seat.leftArm.rotation.z = 0.55 + Math.cos(sp) * 0.42;
    seat.rightArm.rotation.z = -0.55 - Math.cos(sp + (moveSpeedRatio > 0.12 ? Math.PI : 0.4)) * 0.42;
  } else if (isWalking) {
    const swingAmp = Math.min(0.85, 0.55 * Math.max(0.7, moveSpeedRatio));
    seat.leftArm.rotation.x = -Math.sin(seat.walkPhase) * swingAmp;
    seat.rightArm.rotation.x = Math.sin(seat.walkPhase) * swingAmp;
    seat.rightArm.rotation.y = THREE.MathUtils.damp(seat.rightArm.rotation.y, 0, 8, dt);
    seat.leftArm.rotation.z = 0.14;
    seat.rightArm.rotation.z = -0.14;
  } else if (isSpeaking) {
    seat.leftArm.rotation.x = -0.36 - 0.35;
    seat.rightArm.rotation.x = -0.36;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = 0.16;
    seat.rightArm.rotation.z = -0.16;
  } else {
    const rest = (seated: number, standing: number) => THREE.MathUtils.lerp(standing, seated, sitting);
    seat.leftArm.rotation.x = THREE.MathUtils.damp(seat.leftArm.rotation.x, rest(pose.left[0], -0.11), 6, dt);
    seat.rightArm.rotation.x = THREE.MathUtils.damp(seat.rightArm.rotation.x, rest(pose.right[0], -0.11), 6, dt);
    seat.rightArm.rotation.y = THREE.MathUtils.damp(seat.rightArm.rotation.y, 0, 8, dt);
    seat.leftArm.rotation.z = THREE.MathUtils.damp(seat.leftArm.rotation.z, rest(pose.left[1], 0.12), 6, dt);
    seat.rightArm.rotation.z = THREE.MathUtils.damp(seat.rightArm.rotation.z, rest(pose.right[1], -0.12), 6, dt);
  }

  // Mouse-Driven, Reaction & Social Gaze Head Tracking
  if (p.isAlive) {
    let desiredHeadYaw = Math.sin(t12 * 0.85 + i * 2.1) * 0.14;
    let desiredHeadPitch = 0;

    if (isTomatoSplat) {
      desiredHeadYaw = Math.sin(t12 * 18) * 0.48;
      desiredHeadPitch = -0.12;
    } else if (isEggDisgust) {
      desiredHeadYaw = Math.sin(t12 * 10) * 0.24;
      desiredHeadPitch = 0.28;
    } else if (isWaterShiver) {
      desiredHeadYaw = Math.sin(t12 * 40) * 0.14;
      desiredHeadPitch = 0.16;
    } else if (isMe && !st.isTitleScreen) {
      if (isDirectLook) {
        const relFpv = st.fpvYaw - (seat.group.rotation.y + seat.bodyGroup.rotation.y + seat.torsoGroup.rotation.y);
        desiredHeadYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(relFpv), Math.cos(relFpv)), -1.15, 1.15);
        desiredHeadPitch = THREE.MathUtils.clamp(-st.fpvPitch, -0.45, 0.45);
      } else if (st.hasMouseLook) {
        const dx = st.mouseWorldLookPoint.x - seat.currentPos.x;
        const dy = st.mouseWorldLookPoint.y - (seat.currentPos.y + 1.45);
        const dz = st.mouseWorldLookPoint.z - seat.currentPos.z;
        const horizD = Math.max(0.4, Math.hypot(dx, dz));
        const worldYaw = Math.atan2(dx, dz);
        const relYaw = worldYaw - (seat.group.rotation.y + seat.bodyGroup.rotation.y + seat.torsoGroup.rotation.y);
        desiredHeadYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(relYaw), Math.cos(relYaw)), -1.12, 1.12);
        desiredHeadPitch = THREE.MathUtils.clamp(-Math.atan2(dy, horizD), -0.38, 0.38);
      }
    } else {
      // Bots glance naturally toward their voted suspect, active speaker, or center campfire
      let gazeTargetSeat: (typeof seats)[number] | null = null;
      if (isPointingVote && votedTargetId) {
        const tIdx = activePlayers.findIndex((pl) => pl.id === votedTargetId);
        if (tIdx !== -1 && tIdx !== i) gazeTargetSeat = seats[tIdx];
      } else if (st.activeSpeakers.length > 0) {
        const spIdx = activePlayers.findIndex((pl) => pl.name === st.activeSpeakers[0]);
        if (spIdx !== -1 && spIdx !== i) gazeTargetSeat = seats[spIdx];
      }
      if (gazeTargetSeat) {
        const dx = gazeTargetSeat.currentPos.x - seat.currentPos.x;
        const dz = gazeTargetSeat.currentPos.z - seat.currentPos.z;
        const worldYaw = Math.atan2(dx, dz);
        const relYaw = worldYaw - (seat.group.rotation.y + seat.bodyGroup.rotation.y + seat.torsoGroup.rotation.y);
        desiredHeadYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(relYaw), Math.cos(relYaw)), -1.05, 1.05);
      } else if (p.isAlive && !reduced) {
        desiredHeadYaw = Math.sin(t12 * 0.55 + i * 2.1) ** 3 * 0.55; // mostly still, now and then a look aside
      }
    }

    seat.headLookYaw = THREE.MathUtils.damp(seat.headLookYaw, desiredHeadYaw, 11, dt);
    seat.headLookPitch = THREE.MathUtils.damp(seat.headLookPitch, desiredHeadPitch, 11, dt);
    seat.headGroup.rotation.y = seat.headLookYaw;
    // Counter-pitch head upward while swimming so head, hat & crown stay level above the waterline
    seat.headGroup.rotation.x =
      seat.headLookPitch - seat.swimBlend * 0.48 + (isSpeaking ? Math.sin(t12 * Math.PI * 8.4) * 0.09 : 0);
    seat.headGroup.rotation.x += pose.head[0] * sitting;
    seat.headGroup.rotation.z = pose.head[1] * sitting + Math.sin((t12 * Math.PI * 2) / 5.1 + i * 1.3) * 0.03;
  }

  if (isDeathKiller && activeDeathCinematic?.causeType === 'werewolf') {
    const { howl } = biteWolf(st.deathCinematicElapsed, reduced);
    seat.headGroup.rotation.set(-0.6 * howl, 0, 0);
    seat.torsoGroup.rotation.x = 0.22 * (1 - howl) - 0.2 * howl; // leaning in, then thrown back
  }

  // Cut-strings death: jerk back, joints go slack, hit the floor, then fade. Identical for every cause.
  const dying = deathPose(reduced ? 0 : deathT);
  const side = activeDeathCinematic ? -1 : 1; // in the bite film the body topples away from the camera
  if (deathT >= 0 && showLivingOrDyingBody) {
    // yanked clear of the stool by the strings (arms out, head back, legs dangling), swinging until they snap
    const { jerk, slack, fall } = dying;
    const taut = seat.hung ? jerk * (1 - slack) : 0; // only the strings lift
    const up = seat.hung ? jerk * (1 - fall) : 0; // drops like a weight
    const swing = seat.hung && !reduced ? hangSwing(seat.deathT) : 0;
    const fade = reduced ? phase01(deathT, 0, 0.15) : dying.fade;
    const back = 0.3 * jerk * (1 - slack);
    seat.torsoGroup.rotation.set(-back + 0.4 * slack, 0, side * 0.45 * slack * (1 - 0.7 * fall));
    seat.headGroup.rotation.set(-1.8 * back + 0.8 * slack, 0, side * 0.5 * slack * (1 - 0.6 * fall));
    seat.leftArm.rotation.set(-0.36 * (1 - slack), 0, 0.12 * (1 - slack) - 2.0 * taut);
    seat.rightArm.rotation.set(-0.36 * (1 - slack), 0, -0.12 * (1 - slack) + 2.0 * taut);
    // (no sinking in public: half under the floor the lying body read as a flat orange plate)
    if (!reduced) seat.bodyGroup.position.y += 1.75 * up - 0.24 * fall - (activeDeathCinematic ? 0.3 * dying.fade : 0);
    // pendulum: pivot far above, so the feet travel more than the head
    seat.bodyGroup.position.x = 0.35 * swing; // diagonal, so it shows from any side
    seat.bodyGroup.position.z = -0.5 * swing;
    seat.bodyGroup.rotation.x = 0.22 * swing;
    for (const [hip, knee, kick] of [[seat.leftHipPivot, seat.leftKneePivot, 0.18], [seat.rightHipPivot, seat.rightKneePivot, -0.18]] as const) {
      hip.rotation.x = THREE.MathUtils.lerp(hip.rotation.x, -0.12 + kick * swing, taut);
      knee.rotation.x = THREE.MathUtils.lerp(knee.rotation.x, 0.3 + kick * swing, taut);
    }
    seat.bodyGroup.rotation.z = side * 1.45 * fall;
    seat.setFade(1 - fade);
  } else {
    seat.bodyGroup.position.x = seat.bodyGroup.position.z = 0;
    seat.setFade(1);
  }

  // The stool is knocked over to the other side and goes down with the body: the tombstone stands alone.
  // (In the bite film it only drops: tipped there, its seat would face the camera.)
  const tip = deathT >= 0 && !activeDeathCinematic ? dying.fall : 0;
  const drop = deathT < 0 ? 0 : activeDeathCinematic ? dying.fall : dying.fade;
  seat.stoolGroup.rotation.z = -side * 1.5 * tip;
  seat.stoolGroup.position.set(side * 0.5 * tip, 0.3 * tip - (activeDeathCinematic ? 0.9 * drop : 0), 0);
  seat.stoolGroup.scale.setScalar(activeDeathCinematic ? 1 : 1 - drop); // goes as the body fades, not legs first
  seat.stoolGroup.visible = deathT < (reduced ? 0.15 : DEATH.gone);

  return { isAngryReacting, isHappyDancing };
}

export type SeatMood = ReturnType<typeof animateSeat>;
