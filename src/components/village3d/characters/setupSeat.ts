import { seatAngle } from '../../../game/fpvCamera';
import { sampleTerrainHeight } from '../buildAgrouEnvironment';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Frame, SeatSlot } from '../scene/types';
import { isEmptySeat, leaveSeat } from './lobbySeat';

/** Binds a seat to its player, anchors it in the circle and applies blindfold / death-film visibility. Null = empty seat. */
export function setupSeat(frame: Frame, i: number, seat: AgrouSeatVisual): SeatSlot | null {
  const { st, activePlayers, count, radius, activeBiomeKey, activeDeathCinematic, isNightBlindfolded } =
    frame;
  if (i >= count) {
    seat.group.visible = false;
    seat.seatAnchorGroup.visible = false;
    seat.ghostGroup.visible = false;
    seat.playerId = '';
    seat.hitbox.userData.playerId = '';
    seat.ghostGroup.userData.playerId = '';
    seat.ghostHitbox.userData.playerId = '';
    return null;
  }

  const p = activePlayers[i];
  if (isEmptySeat(p.id)) {
    const a = seatAngle(i, count);
    const [x, z] = [Math.cos(a) * radius, Math.sin(a) * radius];
    seat.seatAnchorGroup.position.set(x, sampleTerrainHeight(x, z, activeBiomeKey), z);
    seat.seatAnchorGroup.rotation.y = -a - Math.PI / 2;
    seat.seatAnchorGroup.visible = true;
    seat.ghostGroup.visible = false;
    seat.playerId = seat.hitbox.userData.playerId = seat.ghostGroup.userData.playerId = seat.ghostHitbox.userData.playerId = '';
    leaveSeat(seat, frame.elapsedTotal, frame.reducedMotion);
    return null;
  }
  seat.playerId = p.id;
  seat.hitbox.userData.playerId = p.id;
  seat.ghostGroup.userData.playerId = p.id;
  seat.ghostHitbox.userData.playerId = p.id;
  const hitboxXZScale = count >= 14 ? 1.24 : 1.0;
  seat.hitbox.scale.set(hitboxXZScale, 1.08, hitboxXZScale);
  const isMe = p.id === st.userPlayerId;

  const angle = seatAngle(i, count);
  seat.baseAngle = angle;
  const hx = Math.cos(angle) * radius;
  const hz = Math.sin(angle) * radius;
  const homeGroundY = sampleTerrainHeight(hx, hz, activeBiomeKey);
  seat.homePos.set(hx, homeGroundY, hz);

  // Keep wooden stool & tombstone permanently anchored at homePos!
  seat.seatAnchorGroup.position.set(hx, homeGroundY, hz);
  seat.seatAnchorGroup.rotation.y = -angle - Math.PI / 2;

  // During blindfolded night, hide all other players & stools so ONLY the glowing campfire shines!
  // STRICT ANTI-LEAK: Only show killer mesh in short-film cinematic if revealKiller === true (e.g. wolf viewer)!
  const isDeathVictim = Boolean(activeDeathCinematic && p.id === activeDeathCinematic.victimId);
  const isDeathKiller = Boolean(
    activeDeathCinematic &&
      activeDeathCinematic.revealKiller &&
      activeDeathCinematic.killerId &&
      p.id === activeDeathCinematic.killerId
  );
  if (isNightBlindfolded) {
    seat.group.visible = false;
    seat.seatAnchorGroup.visible = false;
  } else if (activeDeathCinematic) {
    seat.group.visible = isDeathVictim || isDeathKiller;
    seat.seatAnchorGroup.visible = isDeathVictim;
  } else {
    seat.group.visible = true;
    seat.seatAnchorGroup.visible = true;
  }

  if (seat.currentPos.lengthSq() < 0.01) {
    seat.currentPos.copy(seat.homePos);
    seat.ghostPos.set(hx, 2.2, hz);
  }

  const prevPosX = seat.currentPos.x;
  const prevPosZ = seat.currentPos.z;
  const prevWalkPhase = seat.walkPhase;

  // Inward vector toward campfire so standing up steps 0.48m clear of the wooden stool top!
  const inwardX = -Math.cos(angle);
  const inwardZ = -Math.sin(angle);

  return { i, seat, p, isMe, angle, hx, hz, isDeathVictim, isDeathKiller, inwardX, inwardZ, prevPosX, prevPosZ, prevWalkPhase };
}
