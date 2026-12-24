// Sign-in limits: the network key every per-address limit counts by, the wrong-password counters (kept in the store, so
// that they outlive a sleeping Durable Object) and the cookie of a browser that has signed in before.
import crypto from 'node:crypto';
import { safeEqual } from './safeEqual.ts';
import { runWithKeyLock, type StateStore } from './stateStore.ts';

/** A home gets a whole IPv6 /64, so limits count the /64. An IPv4 address written as IPv6 is that IPv4. */
export function netKey(address: string): string {
  if (!address.includes(':')) return address;
  let full: string;
  try {
    full = new URL(`http://[${address.split('%')[0]}]`).hostname.slice(1, -1); // canonical form
  } catch {
    return address; // not an address, or already a key
  }
  const [head, tail] = full.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const g = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  if (g[5] === 'ffff' && g.slice(0, 5).every((x) => x === '0')) {
    const [a, b] = [parseInt(g[6], 16), parseInt(g[7], 16)];
    return [a >> 8, a & 255, b >> 8, b & 255].join('.');
  }
  return `${g.slice(0, 4).join(':')}::/64`;
}

export interface Limit {
  key: string;
  max: number;
  windowMs: number;
  /** Reaching `max` waits this long from that try; without it, until the window ends. */
  lockMs?: number;
}
type Row = Record<string, { n: number; until: number }>;

const COMMON = '*';
const MAX_ENTRIES = 60; // beside the common one, so a row stays small

/**
 * Counts one try against every limit, before the password is looked at, so tries sent at once cannot slip past.
 * `wait` > 0: refused for that many milliseconds, nothing counted or written. `last`: this try filled a limit.
 * `count` false only asks.
 * ponytail: the lock is per instance; two warm Netlify lambdas can each let a try through, use an atomic counter if
 * that ever matters.
 */
export function takeAttempt(store: StateStore, rowKey: string, limits: Limit[], now: number, count = true, maxEntries = MAX_ENTRIES): Promise<{ wait: number; last: boolean }> {
  return runWithKeyLock(store, rowKey, () => countTry(store, rowKey, limits, now, count, maxEntries));
}

const readRow = async (store: StateStore, rowKey: string, now: number): Promise<Row> => {
  const row = (await store.getJSON<Row>(rowKey)) ?? {};
  for (const [k, t] of Object.entries(row)) if (t.until <= now) delete row[k];
  return row;
};

/** `takeAttempt` for a caller that already holds the row's lock. */
async function countTry(store: StateStore, rowKey: string, limits: Limit[], now: number, count: boolean, maxEntries: number) {
  const row = await readRow(store, rowKey, now);
  const wait = Math.max(0, ...limits.map((l) => ((row[l.key]?.n ?? 0) >= l.max ? row[l.key].until - now : 0)));
  if (wait || !count) return { wait, last: false };
  let last = false;
  for (const l of limits) {
    const t = (row[l.key] ??= { n: 0, until: now + l.windowMs });
    if (++t.n >= l.max) {
      last = true;
      if (l.lockMs) t.until = now + l.lockMs;
    }
  }
  const others = Object.keys(row).filter((k) => k !== COMMON && !limits.some((l) => l.key === k));
  if (others.length >= maxEntries) delete row[others.sort((a, b) => row[a].until - row[b].until)[0]];
  await store.setJSON(rowKey, row);
  return { wait: 0, last };
}

const inFlight = new WeakMap<StateStore, Map<string, number>>();

/**
 * A sign-in try: it counts while the password is looked at, so tries sent at once cannot slip past, and it reaches the
 * store only if `settle(true)` says the password was wrong (a right one writes nothing: the free plan's daily writes).
 * `shared`: several instances serve one store and cannot see each other's memory, so the try is stored up front.
 */
export async function holdAttempt(store: StateStore, rowKey: string, limits: Limit[], now: number, shared = false) {
  if (shared) {
    const { wait } = await takeAttempt(store, rowKey, limits, now);
    return { wait, settle: async (wrong: boolean) => void (wrong || wait || (await returnAttempt(store, rowKey, limits))) };
  }
  const held = inFlight.get(store) ?? new Map<string, number>();
  inFlight.set(store, held);
  const ids = limits.map((l) => `${rowKey}|${l.key}`);
  const add = (by: number) =>
    ids.forEach((id) => {
      const n = (held.get(id) ?? 0) + by;
      if (n > 0) held.set(id, n);
      else held.delete(id);
    });
  const wait = await runWithKeyLock(store, rowKey, async () => {
    const row = await readRow(store, rowKey, now);
    const waits = limits.map((l, i) => {
      const t = row[l.key];
      if ((t?.n ?? 0) + (held.get(ids[i]) ?? 0) < l.max) return 0;
      return t && t.n >= l.max ? t.until - now : (l.lockMs ?? l.windowMs);
    });
    const longest = Math.max(0, ...waits);
    if (!longest) add(1);
    return longest;
  });
  let open = !wait;
  const settle = async (wrong: boolean) => {
    if (!open) return;
    open = false;
    if (!wrong) return add(-1);
    await runWithKeyLock(store, rowKey, async () => {
      add(-1);
      await countTry(store, rowKey, limits, now, true, MAX_ENTRIES);
    });
  };
  return { wait, settle };
}

/** The password was right: the caller's own tries are given back, to the common count as well unless it skips that. */
export function refundAttempt(store: StateStore, rowKey: string, limits: Limit[]): Promise<void> {
  return runWithKeyLock(store, rowKey, async () => {
    const row = await store.getJSON<Row>(rowKey);
    const own = limits.find((l) => l.key !== COMMON)!.key;
    if (!row?.[own]) return;
    if (limits.some((l) => l.key === COMMON) && row[COMMON]) row[COMMON].n = Math.max(0, row[COMMON].n - (row[own]?.n ?? 0));
    delete row[own];
    if (Object.values(row).some((t) => t.n > 0)) await store.setJSON(rowKey, row);
    else await store.delete(rowKey);
  });
}

const MINUTE = 60_000;
export const netEntry = (net: string) => `n:${crypto.createHash('sha256').update(net).digest('base64url').slice(0, 16)}`;

// One row for every network, so it needs more room than the sign-in rows.
const NETWORKS_PER_ROW = 1000;

/**
 * A new Online room: 25 a minute and 200 an hour for one network. Counted in one place: a room's own Durable Object
 * only ever sees that room.
 */
export const takeRoomCreate = async (store: StateStore, net: string, now: number): Promise<boolean> => {
  const own = netEntry(net);
  const limits = [{ key: own, max: 25, windowMs: MINUTE }, { key: `h${own}`, max: 200, windowMs: 60 * MINUTE }];
  return !(await takeAttempt(store, 'meta/room-creates', limits, now, true, 2 * NETWORKS_PER_ROW)).wait;
};

export const CODES_LOCKED = 'Nhập sai mã phòng quá nhiều lần. Hãy thử lại sau vài phút.';
export const CODE_TAKEN = 'Mã phòng này đang được dùng. Hãy thử mã khác.';

/**
 * Asking by code for a room that is not open to all (private, or not there) while holding no seat in it, Online and
 * Moderator rooms together. After 20 different wrong codes in ten minutes a network gets no more such answers until the
 * window ends. Different codes, so that friends behind one address reloading a closed room count once.
 * `wrong` is the code to count, null to only ask. ponytail: one row per network, left behind after its window.
 */
export function takeCodeTry(store: StateStore, net: string, wrong: string | null, now: number): Promise<boolean> {
  const key = `meta/code-tries/${netEntry(net)}`;
  return runWithKeyLock(store, key, async () => {
    let row = await store.getJSON<{ until: number; codes: string[] }>(key);
    if (!row || row.until <= now) row = { until: now + 10 * MINUTE, codes: [] };
    if (row.codes.length >= 20) return false;
    if (wrong !== null && !row.codes.includes(wrong)) {
      row.codes.push(wrong);
      await store.setJSON(key, row);
    }
    return true;
  });
}

/**
 * Sign-in, one row per account: eight tries for a network, and sixty an hour from everybody together. A browser that
 * has signed in to this account before answers only for itself, so neither a neighbour on the same Wi-Fi nor a crowd
 * guessing can shut its owner out. A one-time code cannot be guessed, so it is not held to the common cap either.
 */
export const accountFailsKey = (accountId: string) => `auth/fails/${accountId}`;
export const accountLimits = (net: string, device: string | null, code: boolean): Limit[] => {
  const own = { max: 8, windowMs: 15 * MINUTE, lockMs: 15 * MINUTE };
  if (device) return [{ key: `d:${device}`, ...own }];
  return [{ key: netEntry(net), ...own }, ...(code ? [] : [{ key: COMMON, max: 60, windowMs: 60 * MINUTE }])];
};

/**
 * Over all accounts: sixty an hour for a network from browsers not seen before. It also bounds what one network can
 * make us write. ponytail: one small row per network that ever got a password wrong, never swept.
 */
export const netFailsKey = (net: string) => `auth/net/${netEntry(net).slice(2)}`;
export const NET_LIMITS: Limit[] = [{ key: 'n', max: 60, windowMs: 60 * MINUTE }];

/** New accounts from one network in a day. ponytail: one small row per network that ever made one, never swept. */
export const newAccountsKey = (net: string) => `auth/new/${netEntry(net).slice(2)}`;
export const NEW_ACCOUNT_LIMITS: Limit[] = [{ key: 'n', max: 20, windowMs: 24 * 60 * MINUTE }];

/** The password was right: only the try just counted comes back, or one good account would buy a new budget. */
export function returnAttempt(store: StateStore, rowKey: string, limits: Limit[]): Promise<void> {
  return runWithKeyLock(store, rowKey, async () => {
    const row = await store.getJSON<Row>(rowKey);
    if (!row) return;
    for (const l of limits) if (row[l.key]) row[l.key].n = Math.max(0, row[l.key].n - 1);
    if (Object.values(row).some((t) => t.n > 0)) await store.setJSON(rowKey, row);
    else await store.delete(rowKey);
  });
}

/**
 * The current password on the change form, counted apart from sign-in: eight wrong ones end every session of the
 * account, so whoever is guessing with a session loses it and the owner signs in again.
 */
export const sessionFailsKey = (accountId: string) => `auth/pwfails/${accountId}`;
export const SESSION_LIMITS: Limit[] = [{ key: 's', max: 8, windowMs: 365 * 24 * 60 * MINUTE }];

/** The admin page. A browser that has signed in before answers only for itself; all others also share one cap. */
export const ADMIN_FAILS_KEY = 'admin/fails';
export const adminLimits = (net: string, device: string | null): Limit[] => {
  const own = { max: 5, windowMs: 15 * MINUTE, lockMs: 15 * MINUTE };
  return device
    ? [{ key: `d:${device}`, ...own }]
    : [{ key: netEntry(net), ...own }, { key: COMMON, max: 30, windowMs: 10 * MINUTE, lockMs: 10 * MINUTE }];
};

/**
 * "This browser has signed in before": it opens nothing, it only skips the common cap. Signed with a key of its own,
 * for one purpose and for as long as `password` (a stored hash) stays what it is; not shaped like a session token.
 */
const DEVICE_MAX_AGE_SEC = 400 * 24 * 60 * 60; // the most a browser keeps one
const cookieName = (purpose: string) => `masoi_dev_${crypto.createHash('sha256').update(purpose).digest('hex').slice(0, 12)}`;
const deviceSig = (secret: string, purpose: string, password: string, id: string) =>
  crypto
    .createHmac('sha256', crypto.createHmac('sha256', secret).update('masoi-known-device-v1').digest())
    .update(JSON.stringify([purpose, password, id]))
    .digest('base64url');

/** The device id in the request's cookie for `purpose`, or null. */
export function readDevice(cookies: string | null | undefined, secret: string, purpose: string, password: string): string | null {
  const m = new RegExp(`(?:^|;\\s*)${cookieName(purpose)}=d1~([\\w-]{16})~([\\w-]{43})(?:;|$)`).exec(cookies ?? '');
  return m && safeEqual(m[2], deviceSig(secret, purpose, password, m[1])) ? m[1] : null;
}

/** The `set-cookie` value that makes this browser a known one (again). */
export function deviceCookie(req: Request, secret: string, purpose: string, password: string, path: string): string {
  const id = readDevice(req.headers.get('cookie'), secret, purpose, password) ?? crypto.randomBytes(12).toString('base64url');
  const https = req.url.startsWith('https:') || req.headers.get('x-forwarded-proto') === 'https';
  return `${cookieName(purpose)}=d1~${id}~${deviceSig(secret, purpose, password, id)}; Path=${path}; HttpOnly; SameSite=Strict; Max-Age=${DEVICE_MAX_AGE_SEC}${https ? '; Secure' : ''}`;
}
