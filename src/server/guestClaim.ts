// A guest who creates an account keeps their friends and Online results. Nothing here trusts the client's numbers:
// ELO, matches and wins are replayed from the match records this server wrote itself.
import { createHash } from 'node:crypto';
import {
  applyEloDeltaToAccount,
  applyOnlineMatchEloUpdates,
  updateAccountById,
  type DatabaseAccountRecord,
  type EloAccountUpdateEntry,
} from './auth.ts';
import { holdsGuestKey } from './guestKey.ts';
import {
  hasFriends,
  listMatchHistoryForUser,
  reassignUserSocialData,
  recordMatchHistory,
  type MatchHistoryRecord,
} from './socialStore.ts';
import { runWithKeyLock, type StateStore } from './stateStore.ts';

const claimKey = (guestId: string) => `meta/guest-claims/${createHash('sha256').update(guestId).digest('hex')}`;
const isGuestId = (id: string) => /^usr_[A-Za-z0-9_-]{1,70}$/.test(id);

/** Held by a claim and by every result write, so a match ending mid-claim lands on exactly one side. */
export const withGuestClaimLock = <T>(store: StateStore, fn: () => Promise<T>) => runWithKeyLock(store, 'guest-claims', fn);

/** The account that took over this guest id, or the id itself. */
export async function claimedUserId(store: StateStore, userId: string): Promise<string> {
  if (!isGuestId(userId)) return userId;
  return (await store.getJSON<{ accountId: string }>(claimKey(userId)))?.accountId ?? userId;
}

/**
 * Moves a guest's data to a newly created account, once. Null when the caller cannot prove the guest id is theirs
 * (no cookie) or it was already taken over; the account then simply starts fresh.
 */
export async function claimGuestData(
  store: StateStore,
  guestId: string,
  account: DatabaseAccountRecord,
  cookieHeader: string | undefined,
  now = Date.now()
): Promise<{ account: DatabaseAccountRecord; otherIds: string[] } | null> {
  if (!isGuestId(guestId) || !(await holdsGuestKey(store, guestId, cookieHeader))) return null;
  return withGuestClaimLock(store, async () => {
    if (!(await store.setJSONIfNew(claimKey(guestId), { accountId: account.id, at: now }))) return null;
    const { matches, otherIds } = await reassignUserSocialData(store, guestId, {
      userId: account.id,
      displayName: account.displayName,
      avatar: account.avatar,
      username: account.username,
      elo: account.elo,
    });
    // Only the server writes mode 'online' (the record route refuses it), one row per counted game (an unrated one has delta 0).
    const rated = matches.filter((m) => m.mode === 'online').sort((a, b) => a.createdAt - b.createdAt);
    const updated = rated.length
      ? await updateAccountById(store, account.id, (acc) => {
          for (const m of rated) {
            applyEloDeltaToAccount(acc, { userId: acc.id, delta: m.eloDelta, won: m.won, draw: m.draw, faction: m.faction, roleId: m.roleId }, now);
          }
          return acc;
        })
      : account;
    return { account: updated ?? account, otherIds };
  });
}

/**
 * A second tab is a brand new guest. If it has nothing of its own yet (no rated match, no friend), the guest this
 * browser remembers comes along too. Both still need their own cookie.
 */
export async function claimBrowserGuests(
  store: StateStore,
  tabGuestId: string,
  lastGuestId: string,
  account: DatabaseAccountRecord,
  cookieHeader: string | undefined,
  now = Date.now()
): Promise<{ account: DatabaseAccountRecord; otherIds: string[]; claimedLast: boolean } | null> {
  const useLast = lastGuestId !== tabGuestId && !(await guestHasSomething(store, tabGuestId));
  const last = useLast ? await claimGuestData(store, lastGuestId, account, cookieHeader, now) : null;
  const own = await claimGuestData(store, tabGuestId, last?.account ?? account, cookieHeader, now);
  const moved = own ?? last;
  return moved && { account: moved.account, otherIds: [...(last?.otherIds ?? []), ...(own?.otherIds ?? [])], claimedLast: Boolean(last) };
}

async function guestHasSomething(store: StateStore, guestId: string): Promise<boolean> {
  if (!isGuestId(guestId)) return false;
  const { records } = await listMatchHistoryForUser(store, guestId, 50);
  return records.some((r) => r.mode === 'online') || (await hasFriends(store, guestId));
}

/** A seat taken as a guest keeps its guest id until the match ends: send its result to the account that claimed it. */
export async function redirectClaimed<E extends EloAccountUpdateEntry, R extends Omit<MatchHistoryRecord, 'id'>>(
  store: StateStore,
  entries: E[],
  records: R[]
): Promise<{ entries: E[]; records: R[] }> {
  return {
    entries: await Promise.all(entries.map(async (e) => ({ ...e, userId: await claimedUserId(store, e.userId) }))),
    records: await Promise.all(records.map(async (r) => ({ ...r, ownerId: await claimedUserId(store, r.ownerId) }))),
  };
}

/** ELO to accounts, history to everybody (guests too: it is what a later registration is computed from). */
export async function recordOnlineResults(
  store: StateStore,
  entries: EloAccountUpdateEntry[],
  records: Array<Omit<MatchHistoryRecord, 'id'>>
): Promise<void> {
  await withGuestClaimLock(store, async () => {
    const r = await redirectClaimed(store, entries, records);
    await applyOnlineMatchEloUpdates(store, r.entries);
    for (const rec of r.records) await recordMatchHistory(store, rec);
  });
}
