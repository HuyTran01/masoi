import type { Player } from '../../../types/game';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';

const HOLD = 3;

/**
 * Dawn with a death: every living puppet turns to the empty stool for 3s.
 * Public facts only (who is dead at dawn), identical for every seat and viewer.
 */
export function createDawnGlance() {
  let wasNight = false;
  let aliveAtDusk: string[] | null = null;
  let target = '';
  let since = 0;

  return (phase: string, players: readonly Player[], hidden: boolean, elapsed: number, seats: readonly AgrouSeatVisual[], instant: boolean) => {
    if (phase === 'night' && !wasNight) aliveAtDusk = players.filter((p) => p.isAlive).map((p) => p.id);
    wasNight = phase === 'night';
    if (phase === 'day_voting') aliveAtDusk = null;
    if (phase === 'day_discussion' && !hidden && aliveAtDusk) {
      const dead = players.find((p) => !p.isAlive && aliveAtDusk!.includes(p.id));
      if (dead) [target, since, aliveAtDusk] = [dead.id, elapsed, null];
    }
    const t = elapsed - since;
    const at = target && t < HOLD && !hidden ? seats.find((s) => s.playerId === target) : undefined;
    if (!at) return;
    const k = instant ? 1 : Math.min(1, t / 0.45, (HOLD - t) / 0.45);
    for (const seat of seats) {
      if (seat === at || !seat.group.visible || !players.some((p) => p.id === seat.playerId && p.isAlive)) continue;
      const facing = seat.group.rotation.y + seat.bodyGroup.rotation.y + seat.torsoGroup.rotation.y;
      const yaw = Math.atan2(at.homePos.x - seat.group.position.x, at.homePos.z - seat.group.position.z) - facing;
      const clamped = Math.max(-1.15, Math.min(1.15, Math.atan2(Math.sin(yaw), Math.cos(yaw))));
      seat.headGroup.rotation.y += (clamped - seat.headGroup.rotation.y) * k;
    }
  };
}
