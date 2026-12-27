import type { Frame, SeatSlot } from '../scene/types';
import type { SeatMood } from './animateSeat';
import { drewThePair } from '../../../game/rules.ts';

const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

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
  seat.eyeLeftMat.visible = seat.eyeRightMat.visible = eyeColorHex !== 0x111827;
  for (const eye of seat.eyes) eye.scale.setScalar(revealAsDeathWolf ? 2.6 : 1);
  for (const claw of seat.claws) claw.visible = revealAsDeathWolf;

  return { isWolfRole, canSeeWolf };
}

/** Shield ring, lover heart and the selection halo under the feet. */
export function updateSeatRings(frame: Frame, slot: SeatSlot) {
  const { st, simDt, elapsedTotal, me, isNightBlindfolded, activeDeathCinematic, isDirectLook, isDay } = frame;
  const { seat, p, isMe } = slot;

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
      drewThePair(me));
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
  const isSpeaking = st.activeSpeakers.includes(p.name);

  // Ring only for: own seat, speaking, pointed at, chosen, or pickable tonight. Never by role.
  const eligible = p.isAlive && !isNightBlindfolded && !seat.isSwimming && !st.isTitleScreen;
  let color = 0;
  let opacity = 0;
  let dashed = false;
  if (!eligible || (isNightPickInvalid && !isSelected)) {
    opacity = 0;
  } else if (isSelected) {
    [color, opacity] = [0xc8321f, 0.9];
  } else if (isHovered) {
    [color, opacity] = [0xf2e6c9, 0.75];
  } else if (isSpeaking) {
    [color, opacity] = [st.packSpeakers?.includes(p.name) ? 0xc8321f : 0xe0a526, reducedMotion?.matches ? 0.75 : 0.675 + Math.sin(elapsedTotal * Math.PI * 4) * 0.125];
  } else if (isMyNightPick && !isMe) {
    [color, opacity, dashed] = [0xf2e6c9, 0.55, true];
  } else if (isMe) {
    [color, opacity] = [0xe0a526, 0.6];
  }
  seat.haloRing.visible = opacity > 0;
  seat.haloMat.color.setHex(color);
  seat.haloMat.opacity = isDay && !isSelected && !isHovered ? opacity * 0.7 : opacity;
  seat.setRingDashed(dashed);

  // The seal drops from 1.5x to 1x in 140 ms. At night the selection exists only on the actor's own client.
  const stamped = eligible && isSelected;
  seat.sealT = stamped ? seat.sealT + simDt : 0;
  seat.sealMesh.visible = stamped;
  seat.sealMesh.scale.setScalar(reducedMotion?.matches ? 1 : 1.5 - 0.5 * Math.min(1, seat.sealT / 0.14));
}
