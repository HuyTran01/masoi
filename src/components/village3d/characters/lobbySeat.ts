import type { Player } from '../../../types/game';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';

/** Waiting-room chairs: `players` entries with this id prefix are free. */
export const EMPTY_SEAT = 'empty-seat-';
export const isEmptySeat = (id: string) => id.startsWith(EMPTY_SEAT);

/** Keeps everyone on their chair: leavers free theirs, newcomers take the first free one. */
export function seatLobby(prev: ReadonlyArray<string | null>, ids: readonly string[], size: number): Array<string | null> {
  const seats = Array.from({ length: Math.max(size, ids.length) }, (_, i) => (prev[i] && ids.includes(prev[i]!) ? prev[i]! : null));
  for (const id of ids) if (!seats.includes(id)) seats[seats.indexOf(null)] = id;
  return seats;
}

const HOP = 1.4;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** A free chair; whoever just left is lifted off it. */
export function leaveSeat(seat: AgrouSeatVisual, elapsed: number, instant: boolean) {
  const u = seat.group.userData;
  if (u.seated) Object.assign(u, { seated: false, leftAt: elapsed, baseY: seat.group.position.y });
  u.free = true;
  const k = u.leftAt === undefined || instant ? 1 : clamp01((elapsed - u.leftAt) / 0.5);
  seat.group.visible = k < 1;
  if (k < 1) seat.group.position.y = u.baseY + HOP * k * k;
}

/** Call after the pose is placed: a newcomer drops onto the free chair. */
export function takeSeat(seat: AgrouSeatVisual, elapsed: number, instant: boolean) {
  const u = seat.group.userData;
  if (!u.seated) Object.assign(u, { seated: true, joinedAt: u.free && !instant ? elapsed : undefined, free: false });
  if (u.joinedAt === undefined) return;
  const k = clamp01((elapsed - u.joinedAt) / 0.6);
  seat.group.position.y += HOP * (1 - k) ** 3;
  if (k === 1) u.joinedAt = undefined;
}
/**
 * The home screen's backdrop: the same faces, nothing of the match behind them. A seat still held would otherwise
 * show its pack, lovers or graves to whoever is looking at the phone, so only the looks are copied over.
 */
export const titleCast = (players: readonly Player[]): Player[] =>
  players.map(({ id, name, avatar, hat, cloakColor }) => ({ id, name, avatar, hat, cloakColor, roleId: 'villager', isAlive: true }));
