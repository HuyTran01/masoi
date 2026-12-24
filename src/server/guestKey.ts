// Guest ids are public (rosters, presence), so knowing one must not open that guest's social data.
// First use sets an HttpOnly cookie for the id; later reads and invite delivery need it. No client change.
// ponytail: first claim wins, so an id nobody has used since this shipped can still be claimed by a stranger,
// and clearing only cookies orphans the old guest id's social data. Signed-in accounts avoid both.
import { createHash, randomBytes } from 'node:crypto';
import type { StateStore } from './stateStore.ts';

const KEEP_SECONDS = 60 * 60 * 24 * 400; // the longest browsers allow
/** A brand new id is let through for a moment: the page's first requests race the cookie. */
const CLAIM_SETTLE_MS = 60_000;
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const cookieName = (userId: string) => `mg_${encodeURIComponent(userId)}`;

/**
 * Only our own cookies, bounded, so they fit in a hibernated socket attachment. Browsers send the oldest
 * first and every tab is a new guest, so the newest are kept and a cookie is never cut in half.
 * ponytail: a remembered guest's cookie is an old one, so it drops out after 15 newer tabs in one browser session
 * (no invites, no rejoin by cookie on that socket); pass the guest id on the WS url if that ever happens.
 */
export const guestCookies = (header: string | undefined): string | undefined => {
  const mine = header?.split(';').map((c) => c.trim()).filter((c) => c.startsWith('mg_')).slice(-15) ?? [];
  while (mine.join('; ').length >= 1000) mine.shift();
  return mine.join('; ') || undefined;
};

const claimKeyOf = (userId: string) => `meta/guest-keys/${hash(userId)}`;

const sentToken = (cookieHeader: string | undefined, userId: string) => {
  const prefix = cookieName(userId) + '=';
  return cookieHeader?.split(';').map((c) => c.trim()).find((c) => c.startsWith(prefix))?.slice(prefix.length);
};

/** Strict proof, for moving a guest's data: the id already has a cookie and this caller sends it. No first claim, no grace. */
export async function holdsGuestKey(store: StateStore, userId: string, cookieHeader: string | undefined): Promise<boolean> {
  const sent = sentToken(cookieHeader, userId);
  if (!sent) return false;
  const claim = await store.getJSON<{ h: string }>(claimKeyOf(userId));
  return Boolean(claim) && hash(sent) === claim!.h;
}

export async function checkGuestKey(
  store: StateStore,
  userId: string,
  cookieHeader: string | undefined,
  now = Date.now(),
  /** false on WebSockets: they cannot deliver the cookie, so they must not claim. */
  mayClaim = true,
  /** The browser remembers this id beyond its session (see utils/guestIdentity.ts): make the cookie last too. */
  keep = false
): Promise<{ ok: boolean; setCookie?: string; claimed?: boolean }> {
  if (userId.startsWith('acc_')) return { ok: true }; // accounts are proven by their token
  const name = cookieName(userId);
  const sent = sentToken(cookieHeader, userId);
  const key = claimKeyOf(userId);
  const cookie = (token: string) => `${name}=${token}; Path=/; HttpOnly${keep ? `; Max-Age=${KEEP_SECONDS}` : ''}`;
  let claim = await store.getJSON<{ h: string; at: number }>(key);
  if (!claim && !mayClaim) return { ok: true };
  if (!claim) {
    const token = randomBytes(18).toString('base64url');
    if (await store.setJSONIfNew(key, { h: hash(token), at: now })) {
      return { ok: true, setCookie: cookie(token), claimed: true };
    }
    claim = await store.getJSON<{ h: string; at: number }>(key);
    if (!claim) return { ok: true };
  }
  const proven = !!sent && hash(sent) === claim.h;
  // Re-sent on every kept visit, so the lifetime rolls forward.
  return { ok: proven || now - claim.at < CLAIM_SETTLE_MS, ...(proven && keep ? { setCookie: cookie(sent!) } : {}) };
}
