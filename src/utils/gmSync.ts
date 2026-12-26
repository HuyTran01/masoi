// How the moderator's machine takes what the server says, kept pure so it can be tested. The machine is the authority on
// roles; the phones only ever hold what it last sent.
import type { GMPlayerSeat, GMRoomHostState } from '../server/gmRooms';

export interface HostSide {
  /** A match is running on this machine. */
  started: boolean;
  /** "New match" was pressed and the server has not answered for it. */
  resetOwed: boolean;
  /** The last sync failed. */
  unsent: boolean;
  /** Seats this machine has just freed. */
  released: ReadonlySet<string>;
  /** Every seat id this table has had: one of these that is gone was removed here, and stays removed. */
  known?: ReadonlySet<string>;
  /** The seats on this table now. */
  here?: readonly GMPlayerSeat[];
  /** How often each removed seat has been sent again; counted here. */
  resent?: Map<string, number>;
  /** The highest `updatedAt` the server has shown this machine. */
  seen?: number;
}

/**
 * Null: an answer older than one already heard (polls and socket messages can arrive out of order), to be ignored.
 * `behind`: the server's table is older than this one, so this one has to be sent again.
 */
export function readHostRoom(
  room: Pick<GMRoomHostState, 'seats' | 'status' | 'updatedAt'>,
  host: HostSide,
): { behind: boolean; merge: (prev: GMPlayerSeat[]) => GMPlayerSeat[] } | null {
  if (room.updatedAt < (host.seen ?? 0)) return null;
  const { started, released } = host;
  // A server still playing the match this table dropped holds last match's roles, which the whole village has seen.
  // With nothing running here, a running match is that one, whether or not the reset is still owed.
  const oldMatch = room.status === 'in_match' && (host.resetOwed || !started);
  // Removed here yet still on the server's table: it missed the removal, so ours goes again. Three times at most, or a
  // server that kept answering with the seat would be written to for ever.
  let missed = false;
  for (const x of room.seats) {
    if (!host.known?.has(x.id) || !host.here || host.here.some((s) => s.id === x.id)) continue;
    const tries = host.resent?.get(x.id) ?? 0;
    host.resent?.set(x.id, tries + 1);
    if (tries < 3) missed = true;
  }
  const behind = oldMatch || host.unsent || missed;
  const merge = (prev: GMPlayerSeat[]) => {
    const theirs = room.seats.filter((x) => !host.known?.has(x.id) || prev.some((s) => s.id === x.id));
    if (!started && !behind) return theirs;
    // Otherwise only what phones did is news.
    const next = prev.map((s) => {
      const inc = room.seats.find((x) => x.id === s.id);
      if (!inc || released.has(s.id)) return s;
      const joined = !started && inc.claimedByUserId && inc.claimedByUserId !== s.claimedByUserId;
      const own = !started && !oldMatch && inc.roleSource === 'self_input' && !s.roleId;
      return {
        ...s,
        claimedByUserId: inc.claimedByUserId,
        ...(joined ? { name: inc.name } : {}),
        ...(own ? { roleId: inc.roleId, roleSource: inc.roleSource, elderLives: inc.elderLives } : {}),
      };
    });
    // A phone that found the table full added a seat of its own. A dropped match's server has only seats removed here.
    const added = started || oldMatch ? [] : theirs.filter((x) => x.claimedByUserId && !prev.some((s) => s.id === x.id));
    return [...next, ...added];
  };
  return { behind, merge };
}

/** The table's discussion length after the clock is set to `next` by hand. */
export function discussDefault(usual: number, clock: { seconds: number; running: boolean; ran?: boolean }, next: number): number {
  // Set before the clock ever ran today, it is the table's discussion length; after that it is today's only.
  return !clock.ran && !clock.running && clock.seconds === usual ? next : usual;
}

type ViewStamp = { code: string; updatedAt: number };

/** The same guard on a phone: its card must not fall back to a role the moderator has since replaced. */
export function isOldView(shown: ViewStamp | null, next: ViewStamp): boolean {
  return shown?.code === next.code && next.updatedAt < shown.updatedAt;
}
