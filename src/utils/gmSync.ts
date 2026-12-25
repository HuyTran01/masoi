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
}

/** `behind`: the server's table is older than this one, so this one has to be sent again. */
export function readHostRoom(
  room: Pick<GMRoomHostState, 'seats' | 'status' | 'updatedAt'>,
  host: HostSide,
): { behind: boolean; merge: (prev: GMPlayerSeat[]) => GMPlayerSeat[] } {
  const { started, released } = host;
  // A server still playing the match this table dropped holds last match's roles, which the whole village has seen.
  const oldMatch = host.resetOwed && room.status === 'in_match';
  const behind = oldMatch || host.unsent;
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
export function discussDefault(usual: number, clock: { seconds: number; running: boolean }, next: number): number {
  // Set before the clock ever ran today, it is the table's discussion length; after that it is today's only.
  return !clock.running && clock.seconds === usual ? next : usual;
}
