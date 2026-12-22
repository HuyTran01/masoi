// Guest ids are public (rosters, presence), so knowing one must not open that guest's social data.
// First use sets an HttpOnly cookie for the id; later reads and invite delivery need it. No client change.
// ponytail: first claim wins, so an id nobody has used since this shipped can still be claimed by a stranger,
// and clearing only cookies orphans the old guest id's social data. Signed-in accounts avoid both.
import { createHash, randomBytes } from 'node:crypto';
import type { StateStore } from './stateStore.ts';

/** A brand new id is let through for a moment: the page's first requests race the cookie. */
const CLAIM_SETTLE_MS = 60_000;
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const cookieName = (userId: string) => `mg_${encodeURIComponent(userId)}`;

/**
 * Only our own cookies, bounded, so they fit in a hibernated socket attachment. Browsers send the oldest
 * first and every tab is a new guest, so the newest are kept and a cookie is never cut in half.
 */
export const guestCookies = (header: string | undefined): string | undefined => {
  const mine = header?.split(';').map((c) => c.trim()).filter((c) => c.startsWith('mg_')).slice(-15) ?? [];
  while (mine.join('; ').length >= 1000) mine.shift();
  return mine.join('; ') || undefined;
};

export async function checkGuestKey(
  store: StateStore,
  userId: string,
  cookieHeader: string | undefined,
  now = Date.now(),
  /** false on WebSockets: they cannot deliver the cookie, so they must not claim. */
  mayClaim = true
): Promise<{ ok: boolean; setCookie?: string }> {
  if (userId.startsWith('acc_')) return { ok: true }; // accounts are proven by their token
  const name = cookieName(userId);
  const sent = cookieHeader
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(name + '='))
    ?.slice(name.length + 1);
  const key = `meta/guest-keys/${hash(userId)}`;
  let claim = await store.getJSON<{ h: string; at: number }>(key);
  if (!claim && !mayClaim) return { ok: true };
  if (!claim) {
    const token = randomBytes(18).toString('base64url');
    if (await store.setJSONIfNew(key, { h: hash(token), at: now })) {
      return { ok: true, setCookie: `${name}=${token}; Path=/; HttpOnly` };
    }
    claim = await store.getJSON<{ h: string; at: number }>(key);
    if (!claim) return { ok: true };
  }
  return { ok: (!!sent && hash(sent) === claim.h) || now - claim.at < CLAIM_SETTLE_MS };
}
