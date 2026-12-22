import * as THREE from 'three';
import { CAMPFIRE_ABSTAIN_ID, getBotCosmetics, type AgrouHatId } from '../../../game/agrouMechanics';
import { applyAdventurerBodyPose, type AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Frame, SeatSlot } from '../scene/types';
import type { SeatPlacement } from './placeSeat';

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

  const standingHeadOffset =
    THREE.MathUtils.lerp(1.72, 2.02, seat.standFactor) -
    seat.crouchBlend * 0.25 +
    (seat.isSwimming ? 0 : seat.yOffset);
  seat.worldPos.set(seat.currentPos.x, groundY + standingHeadOffset, seat.currentPos.z);

  // Hide 3D adventurer body, wooden stool, shadow disc & hip lantern once dead (and hide ground shadow while swimming!)
  const showLivingOrDyingBody = p.isAlive || isDeathVictim;
  seat.bodyGroup.visible = showLivingOrDyingBody && !(isMe && isFirstPerson);
  seat.stoolGroup.visible = showLivingOrDyingBody;
  seat.shadowDisc.visible = showLivingOrDyingBody && !seat.isSwimming;
  seat.hipLantern.visible = p.isAlive;

  // Sync Custom Agrou Hat, Cloak Color (with wet water sheen) & Floating Golden Mayor Crown
  const fallbackCosm = getBotCosmetics(i);
  const activeHat: AgrouHatId = p.hat ?? fallbackCosm.hat;
  (Object.keys(seat.hatVariants) as AgrouHatId[]).forEach((hk) => {
    seat.hatVariants[hk].visible = p.isAlive && hk === activeHat;
  });
  seat.cloakMat.color.setHex(p.cloakColor ?? fallbackCosm.cloakColor);
  if (seat.isSwimming && p.isAlive) {
    seat.wetTimer = Math.max(seat.wetTimer, 4.0);
  }
  if (seat.wetTimer > 0 && p.isAlive) {
    seat.wetTimer = Math.max(0, seat.wetTimer - simDt);
    const wetFactor = Math.min(1, seat.wetTimer / 1.0); // glossy for 3.5s, dries smoothly over final 1.0s
    seat.cloakMat.roughness = THREE.MathUtils.lerp(seat.baseCloakRoughness, 0.2, wetFactor);
    seat.cloakMat.color.multiplyScalar(THREE.MathUtils.lerp(1.0, 0.74, wetFactor));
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
  const targetKo = p.isAlive && !isDeathVictim ? 0 : isDeathVictim && st.deathCinematicElapsed < 0.9 ? 0 : 1;
  seat.koProgress = THREE.MathUtils.damp(seat.koProgress, targetKo, 6, dt);
  applyAdventurerBodyPose(seat, {
    standFactor: seat.koProgress > 0.3 ? 0 : seat.standFactor,
    walkPhase: seat.walkPhase,
    moveSpeedRatio,
    crouchBlend: seat.crouchBlend,
    jumpHeight: seat.isSwimming ? 0 : seat.yOffset,
    landingCompress: seat.landingCompress,
    koProgress: seat.koProgress,
    swimBlend: seat.swimBlend,
    swimPhase: seat.swimPhase,
  });
  seat.bodyGroup.rotation.x = -seat.koProgress * 1.15;
  if (seat.koProgress > 0.01) {
    seat.bodyGroup.position.y -= seat.koProgress * 0.22;
  }

  const isWakingActor = Boolean(
    st.phase === 'night' &&
      !isNightBlindfolded &&
      !activeDeathCinematic &&
      p.isAlive &&
      st.wakingActorIds.includes(p.id)
  );

  seat.tombstoneGroup.visible = !p.isAlive && !activeDeathCinematic && !(isMe && isFirstPerson);
  if (seat.tombstoneGroup.visible) {
    const tombCloakHex = p.cloakColor ?? fallbackCosm.cloakColor;
    seat.syncTombstonePortrait(tombCloakHex, activeHat);
    const tombHat: AgrouHatId = activeHat === 'none' ? 'witch' : activeHat;
    (Object.keys(seat.tombstoneHatVariants) as AgrouHatId[]).forEach((hk) => {
      // Dead seats show no hat on the tombstone (it overhung the neighbouring nameplate).
      seat.tombstoneHatVariants[hk].visible = false;
    });
    seat.tombstoneRuneRing.visible = false;
    seat.tombstoneMistMesh.visible = false;
  }
  seat.lanternMat.emissiveIntensity = p.isAlive
    ? isNightBlindfolded
      ? 0.08
      : isWakingActor
      ? 1.55
      : 1.05
    : 0.0;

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
  const isUnderHeavySuspicion =
    isVotingPhase && p.isAlive && (st.votesMap[p.id] || 0) >= 2 && !isPointingVote;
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
  const activeHatGroup = seat.hatVariants[activeHat];
  if (seat.hitRecoilTimer > 0) {
    const imp = Math.sin((seat.hitRecoilTimer / 0.24) * Math.PI);
    const facing = seat.group.rotation.y + seat.bodyGroup.rotation.y;
    const localBack = -(seat.hitRecoilX * Math.sin(facing) + seat.hitRecoilZ * Math.cos(facing));
    const localSide = seat.hitRecoilX * Math.cos(facing) - seat.hitRecoilZ * Math.sin(facing);
    seat.torsoGroup.rotation.x += (-0.34 - localBack * 0.22) * imp;
    seat.bodyGroup.rotation.z = localSide * 0.32 * imp;
    if (activeHatGroup && activeHat !== 'none') {
      activeHatGroup.position.y = imp * 0.14;
      activeHatGroup.rotation.z = imp * 0.34;
    }
  } else {
    if (activeHatGroup && activeHat !== 'none') {
      activeHatGroup.position.y = THREE.MathUtils.damp(activeHatGroup.position.y, 0, 12, dt);
    }
    if (isTomatoSplat) {
      seat.bodyGroup.position.y += Math.abs(Math.sin(elapsedTotal * 14)) * 0.08;
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 22) * 0.14;
      seat.torsoGroup.rotation.x -= 0.12;
      seat.angerAuraGroup.rotation.y += simDt * 4.5;
    } else if (isEggDisgust) {
      // Hunched gagging cough posture
      seat.torsoGroup.rotation.x += 0.34 + Math.abs(Math.sin(elapsedTotal * 7.5)) * 0.16;
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 14) * 0.07;
      seat.angerAuraGroup.rotation.y += simDt * 3.8;
    } else if (isWaterShiver) {
      // High-frequency cold shivering
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 46) * 0.068;
      seat.torsoGroup.rotation.x += 0.14 + Math.sin(elapsedTotal * 38) * 0.03;
    } else if (isHappyDancing) {
      // Joyful spin dance!
      seat.bodyGroup.position.y += Math.abs(Math.sin(elapsedTotal * 11)) * 0.22;
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 11) * 0.16;
      seat.bodyGroup.rotation.y += simDt * 4.2;
      seat.happyAuraGroup.rotation.y += simDt * 3.6;
    } else if (activeEmote === 'dance') {
      seat.bodyGroup.position.y += Math.abs(Math.sin(elapsedTotal * 10)) * 0.18;
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 10) * 0.16;
    } else if (activeEmote === 'laugh') {
      seat.torsoGroup.rotation.x += -0.18 + Math.sin(elapsedTotal * 18) * 0.08;
      seat.bodyGroup.rotation.z = 0;
    } else if (activeEmote === 'panic' || isUnderHeavySuspicion) {
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 26 + i) * 0.09;
      seat.torsoGroup.rotation.x += -0.06;
    } else if (activeEmote === 'accuse' || isPointingVote || isTitlePointing) {
      seat.torsoGroup.rotation.x += 0.14;
      seat.bodyGroup.rotation.z = 0;
    } else if (seat.wobbleTimer > 0) {
      seat.bodyGroup.rotation.z = Math.sin(elapsedTotal * 36) * seat.wobbleTimer * 0.34;
    } else {
      seat.bodyGroup.rotation.z = THREE.MathUtils.damp(seat.bodyGroup.rotation.z, 0, 8, dt);
      seat.torsoGroup.rotation.x += p.isAlive
        ? Math.sin(elapsedTotal * 1.9 + i * 1.3) * 0.025 + (isWakingActor ? 0.08 : 0)
        : 0;
    }
  }

  // Subtle secondary rotational inertia lag on hipLantern & active hat from vertical & yaw velocity
  const yawVel =
    Math.atan2(
      Math.sin(seat.bodyGroup.rotation.y - seat.prevBodyYaw),
      Math.cos(seat.bodyGroup.rotation.y - seat.prevBodyYaw)
    ) / Math.max(dt, 0.008);
  seat.prevBodyYaw = seat.bodyGroup.rotation.y;
  seat.hipLantern.rotation.z = THREE.MathUtils.damp(
    seat.hipLantern.rotation.z,
    THREE.MathUtils.clamp(-yawVel * 0.06, -0.35, 0.35),
    10,
    dt
  );
  seat.hipLantern.rotation.x = THREE.MathUtils.damp(
    seat.hipLantern.rotation.x,
    THREE.MathUtils.clamp(seat.vy * 0.05, -0.32, 0.32),
    10,
    dt
  );
  if (activeHatGroup && activeHat !== 'none' && seat.hitRecoilTimer <= 0) {
    activeHatGroup.rotation.z = THREE.MathUtils.damp(
      activeHatGroup.rotation.z,
      THREE.MathUtils.clamp(-yawVel * 0.025, -0.14, 0.14),
      11,
      dt
    );
    activeHatGroup.rotation.x = THREE.MathUtils.damp(
      activeHatGroup.rotation.x,
      THREE.MathUtils.clamp(-seat.vy * 0.022, -0.15, 0.15),
      11,
      dt
    );
  }

  // Articulated Arm Poses (Throw Windup, 4 Distinct Prop Reactions, Clean Natural Voting Point!)
  const isSpeaking = st.activeSpeakers.includes(p.name) && p.isAlive;
  const isWalking = actualHorizDist > 0.003 || moveSpeedRatio > 0.08;
  // Keep natural hand pointing clean without bright cone glow on fingertip!
  seat.pointGlowMesh.visible = false;

  if (isDeathKiller && activeDeathCinematic) {
    if (activeDeathCinematic.causeType === 'werewolf') {
      const slashSwing = Math.sin(Math.min(1, st.deathCinematicElapsed * 2.2) * Math.PI);
      seat.rightArm.rotation.x = -2.35 + slashSwing * 1.65;
      seat.leftArm.rotation.x = -2.2 + slashSwing * 1.45;
      seat.rightArm.rotation.z = -0.35;
      seat.leftArm.rotation.z = 0.35;
    } else if (activeDeathCinematic.causeType === 'witch_poison') {
      seat.rightArm.rotation.x = -2.1 + Math.sin(elapsedTotal * 6) * 0.25;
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
    seat.rightArm.rotation.x = -2.25 + Math.sin(elapsedTotal * 14) * 0.22;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = 0.45 + Math.sin(elapsedTotal * 14) * 0.26;
    seat.leftArm.rotation.x = -0.85;
    seat.leftArm.rotation.z = 0.32;
  } else if (isEggDisgust) {
    // Right hand waving rapidly in front of nose swatting rising green stink cloud
    seat.rightArm.rotation.x = -1.95;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = 0.25 + Math.sin(elapsedTotal * 17) * 0.52;
    seat.leftArm.rotation.x = -1.1;
    seat.leftArm.rotation.z = -0.42;
  } else if (isWaterShiver) {
    // Arms crossed tightly hugging chest in freezing soak
    seat.leftArm.rotation.x = -1.25;
    seat.rightArm.rotation.x = -1.25;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = -0.68 + Math.sin(elapsedTotal * 44) * 0.05;
    seat.rightArm.rotation.z = 0.68 - Math.sin(elapsedTotal * 44) * 0.05;
  } else if (activeEmote === 'panic' || isUnderHeavySuspicion) {
    seat.leftArm.rotation.x = -2.45 + Math.sin(elapsedTotal * 18 + i) * 0.18;
    seat.rightArm.rotation.x = -2.45 - Math.sin(elapsedTotal * 18 + i) * 0.18;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = -0.35;
    seat.rightArm.rotation.z = 0.35;
  } else if (isHappyDancing || activeEmote === 'dance') {
    seat.leftArm.rotation.x = -2.4 + Math.sin(elapsedTotal * 12) * 0.48;
    seat.rightArm.rotation.x = -2.4 - Math.sin(elapsedTotal * 12) * 0.48;
    seat.rightArm.rotation.y = 0;
    seat.leftArm.rotation.z = 0.45;
    seat.rightArm.rotation.z = -0.45;
  } else if (activeEmote === 'wave') {
    seat.rightArm.rotation.x = -2.6;
    seat.rightArm.rotation.y = 0;
    seat.rightArm.rotation.z = -0.45 + Math.sin(elapsedTotal * 14) * 0.45;
    seat.leftArm.rotation.x = -0.2;
    seat.leftArm.rotation.z = 0.14;
  } else if (activeEmote === 'accuse' || isPointingVote || isTitlePointing) {
    // Physical extended pointing arm aimed directly at the voted suspect!
    seat.rightArm.rotation.x = THREE.MathUtils.damp(
      seat.rightArm.rotation.x,
      -Math.PI / 2 + Math.sin(elapsedTotal * 6 + i) * 0.04,
      10,
      dt
    );
    seat.rightArm.rotation.y = THREE.MathUtils.damp(
      seat.rightArm.rotation.y,
      targetArmAimYaw,
      10,
      dt
    );
    seat.rightArm.rotation.z = THREE.MathUtils.damp(seat.rightArm.rotation.z, -0.04, 10, dt);
    seat.leftArm.rotation.x = THREE.MathUtils.damp(seat.leftArm.rotation.x, -0.32, 8, dt);
    seat.leftArm.rotation.z = THREE.MathUtils.damp(seat.leftArm.rotation.z, 0.16, 8, dt);
  } else if (activeEmote === 'clap') {
    seat.leftArm.rotation.x = -1.1;
    seat.rightArm.rotation.x = -1.1;
    seat.rightArm.rotation.y = 0;
    const clapAmt = Math.abs(Math.sin(elapsedTotal * 16)) * 0.38;
    seat.leftArm.rotation.z = -0.35 + clapAmt;
    seat.rightArm.rotation.z = 0.35 - clapAmt;
  } else if (activeEmote === 'laugh') {
    seat.leftArm.rotation.x = -0.65 + Math.sin(elapsedTotal * 16) * 0.16;
    seat.rightArm.rotation.x = -0.65 - Math.sin(elapsedTotal * 16) * 0.16;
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
    seat.leftArm.rotation.x = -0.65 + Math.sin(elapsedTotal * 8 + i) * 0.32;
    seat.rightArm.rotation.x = -0.95 + Math.cos(elapsedTotal * 8 + i) * 0.35;
    seat.rightArm.rotation.y = THREE.MathUtils.damp(seat.rightArm.rotation.y, 0, 8, dt);
    seat.leftArm.rotation.z = 0.16;
    seat.rightArm.rotation.z = -0.16;
  } else {
    seat.leftArm.rotation.x = THREE.MathUtils.damp(seat.leftArm.rotation.x, -0.36 * (1 - seat.standFactor * 0.7), 6, dt);
    seat.rightArm.rotation.x = THREE.MathUtils.damp(seat.rightArm.rotation.x, -0.36 * (1 - seat.standFactor * 0.7), 6, dt);
    seat.rightArm.rotation.y = THREE.MathUtils.damp(seat.rightArm.rotation.y, 0, 8, dt);
    seat.leftArm.rotation.z = THREE.MathUtils.damp(seat.leftArm.rotation.z, 0.12, 6, dt);
    seat.rightArm.rotation.z = THREE.MathUtils.damp(seat.rightArm.rotation.z, -0.12, 6, dt);
  }

  // Mouse-Driven, Reaction & Social Gaze Head Tracking
  if (p.isAlive) {
    let desiredHeadYaw = Math.sin(elapsedTotal * 0.85 + i * 2.1) * 0.14;
    let desiredHeadPitch = 0;

    if (isTomatoSplat) {
      desiredHeadYaw = Math.sin(elapsedTotal * 18) * 0.48;
      desiredHeadPitch = -0.12;
    } else if (isEggDisgust) {
      desiredHeadYaw = Math.sin(elapsedTotal * 10) * 0.24;
      desiredHeadPitch = 0.28;
    } else if (isWaterShiver) {
      desiredHeadYaw = Math.sin(elapsedTotal * 40) * 0.14;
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
      }
    }

    seat.headLookYaw = THREE.MathUtils.damp(seat.headLookYaw, desiredHeadYaw, 11, dt);
    seat.headLookPitch = THREE.MathUtils.damp(seat.headLookPitch, desiredHeadPitch, 11, dt);
    seat.headGroup.rotation.y = seat.headLookYaw;
    // Counter-pitch head upward while swimming so head, hat & crown stay level above the waterline
    seat.headGroup.rotation.x = seat.headLookPitch - seat.swimBlend * 0.48;
  }

  return { fallbackCosm, activeHat, isMayor, isWakingActor, isAngryReacting, isHappyDancing };
}

export type SeatMood = ReturnType<typeof animateSeat>;
