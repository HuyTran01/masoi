import type { Frame, SeatSlot } from '../scene/types';
import type { SeatMood } from './animateSeat';

/** Wolf ears and eye colour, gated by what this viewer may know. */
export function updateWolfMarkers(frame: Frame, slot: SeatSlot, { isAngryReacting, isHappyDancing }: SeatMood) {
  const { st, me, activeDeathCinematic } = frame;
  const { seat, p, isDeathKiller } = slot;

  // Role Visibility, Wolf Ears, Shield Ring, Lover Heart & Selection Halo
  const isWolfRole = p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
  const revealAsDeathWolf = isDeathKiller && activeDeathCinematic?.causeType === 'werewolf';
  const canSeeWolf =
    revealAsDeathWolf ||
    st.revealAllRoles ||
    st.phase === 'game_over' ||
    p.id === st.userPlayerId ||
    (me && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') && isWolfRole);

  seat.wolfEarsGroup.visible = Boolean(revealAsDeathWolf || (canSeeWolf && isWolfRole));
  const eyeColorHex =
    revealAsDeathWolf || isAngryReacting
      ? 0xff2222
      : isDeathKiller && activeDeathCinematic?.causeType === 'witch_poison'
      ? 0x22c55e
      : isHappyDancing
      ? 0xfbbf24
      : canSeeWolf && isWolfRole
      ? 0xef4444
      : 0x111827;
  seat.eyeLeftMat.color.setHex(eyeColorHex);
  seat.eyeRightMat.color.setHex(eyeColorHex);

  return { isWolfRole, canSeeWolf };
}

/** Shield ring, lover heart and the selection halo under the feet. */
export function updateSeatRings(frame: Frame, slot: SeatSlot, { isMayor, isWakingActor }: SeatMood) {
  const { st, simDt, elapsedTotal, me, isNightBlindfolded, activeDeathCinematic, isVotingPhase, isDirectLook,
    isDay } = frame;
  const { i, seat, p, isMe } = slot;

  // STRICT ANTI-LEAK: Shield Ring ONLY visible to Bodyguard or at Game Over (never leaks to other players!)
  const canSeeShield = Boolean(
    st.revealAllRoles || st.phase === 'game_over' || me?.roleId === 'bodyguard'
  );
  seat.shieldRing.visible = Boolean(canSeeShield && p.protectedLastNight && p.isAlive);
  seat.shieldRing.rotation.z += simDt * 1.5;

  const isLover =
    Boolean(p.loverId) ||
    Boolean(st.cupidLovers && (st.cupidLovers[0] === p.id || st.cupidLovers[1] === p.id));
  seat.loverHeart.visible =
    isLover &&
    (isMe ||
      p.id === me?.loverId ||
      st.revealAllRoles ||
      st.phase === 'game_over' ||
      me?.roleId === 'cupid');
  seat.loverHeart.rotation.y += simDt * 2.2;

  const isSelected = st.selectedTargetId === p.id || st.secondaryTargetId === p.id;
  const isHovered =
    st.hoveredPlayerId === p.id || (isDirectLook && st.aimedPlayerId === p.id);

  // Night target-picking: only what this client already knows (own role / own pack / alive flag).
  const isMyNightPick =
    st.phase === 'night' &&
    !st.isTitleScreen &&
    !activeDeathCinematic &&
    !isNightBlindfolded &&
    Boolean(me?.isAlive) &&
    st.isPlayerAwakeAtNight;
  const myIsWolf = me?.roleId === 'werewolf' || me?.roleId === 'wolf_pup';
  const isNightPickInvalid =
    isMyNightPick &&
    (p.id === me?.id
      ? ['werewolf', 'wolf_pup', 'seer', 'hunter'].includes(me?.roleId ?? '')
      : myIsWolf && (p.roleId === 'werewolf' || p.roleId === 'wolf_pup'));

  seat.haloRing.visible = p.isAlive && !isNightBlindfolded && !seat.isSwimming;
  if (!p.isAlive || isNightBlindfolded || seat.isSwimming || (isNightPickInvalid && !isSelected)) {
    seat.haloMat.opacity = 0.0;
  } else if (isSelected) {
    seat.haloMat.color.setHex(isVotingPhase ? 0xffe478 : 0xff9b35);
    seat.haloMat.opacity = 0.85;
  } else if (isHovered) {
    seat.haloMat.color.setHex(0xffe066);
    seat.haloMat.opacity = 0.78;
  } else if (isMyNightPick) {
    seat.haloMat.color.setHex(0xffd24c);
    seat.haloMat.opacity = 0.7 + Math.sin(elapsedTotal * 3.2 + i) * 0.1;
  } else if (isWakingActor) {
    seat.haloMat.color.setHex(0xfef08a);
    seat.haloMat.opacity = 0.62 + Math.sin(elapsedTotal * 3.6 + i) * 0.12;
  } else if (isMayor) {
    seat.haloMat.color.setHex(0xffd24c);
    seat.haloMat.opacity = 0.68;
  } else if (isMe && !st.isTitleScreen) {
    seat.haloMat.color.setHex(0xffe37a);
    seat.haloMat.opacity = 0.62;
  } else if (!st.isTitleScreen) {
    seat.haloMat.color.setHex(0xf5b83d);
    seat.haloMat.opacity = 0.46 + Math.sin(elapsedTotal * 1.8 + i) * 0.04;
  } else {
    seat.haloMat.color.setHex(0xf5b83d);
    seat.haloMat.opacity = 0.42;
  }
  // Daylight: soften the foot rings so they read as night-only cues.
  if (isDay && !isSelected && !isHovered) seat.haloMat.opacity *= 0.55;
}
