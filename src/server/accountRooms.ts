// The hub's note of the rooms an account was let into, so a password change can reach each of them.

/** As long as a session token lives. */
export const ACCOUNT_ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_MS = 24 * 60 * 60 * 1000; // one write a day per seat, not one per join
/** Every one of them is a subrequest when the password changes. */
export const ACCOUNT_ROOM_MAX = 20;

/** Room code → when the note expires. */
export type AccountRooms = Record<string, number>;

/**
 * Notes `code`. Returns the rows to store (null: nothing changed) and the live rooms that no longer fit, never `code`
 * itself. Those stay in `rows`: a row may only be deleted after its room has put the account out, or anybody holding
 * a token could push the room he sits in off the list with made-up codes.
 */
export function noteAccountRoom(rows: AccountRooms, code: string, now: number): { rows: AccountRooms | null; evict: string[] } {
  const newest = Object.entries(rows).filter(([, until]) => until > now).sort((a, b) => b[1] - a[1]);
  const rank = newest.findIndex(([c]) => c === code);
  // Fresh and well inside the list. One that is on its way out is noted again, which also stops its row being deleted.
  if (rank >= 0 && rank < ACCOUNT_ROOM_MAX && newest[rank][1] >= now + ACCOUNT_ROOM_TTL_MS - REFRESH_MS) {
    return { rows: null, evict: [] };
  }
  const others = newest.filter(([c]) => c !== code);
  return {
    rows: { ...Object.fromEntries(others), [code]: now + ACCOUNT_ROOM_TTL_MS },
    evict: others.slice(ACCOUNT_ROOM_MAX - 1).map(([c]) => c),
  };
}

/**
 * Starts `drop` unless one for the same row is still on its way. Every join while rows wait to be dropped names them
 * again, so a burst of made-up codes would otherwise ask each room once per join: a day's quota in minutes.
 */
export function dropOnce(inFlight: Set<string>, key: string, drop: () => Promise<void>): Promise<void> | null {
  if (inFlight.has(key)) return null;
  inFlight.add(key);
  return drop().finally(() => inFlight.delete(key));
}
