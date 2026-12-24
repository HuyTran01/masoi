// The players' suggestion box. Treat every byte as hostile: fixed fields, no readable network address, and every
// limit is checked before the store is written (the free plan stops the whole game at its daily write quota).
import crypto from 'node:crypto';
import { extractBearerToken, findAccountById, tokenOutlived, verifySessionToken } from './auth.ts';
import { parseClientJson } from './names.ts';
import type { StateStore } from './stateStore.ts';

export const MAX_TEXT = 1000; // code points
const MAX_BODY = 16 * 1024;
const PER_10_MIN = 3;
const PER_DAY = 10;
// [for a day, kept]: guests stop early, so a flood from many networks still leaves room for account holders.
const GUEST_ROOM = [200, 800];
const ACCOUNT_ROOM = [300, 1000];
const PAGE = 20;
const TEN_MIN = 10 * 60_000;
const DAY = 24 * 60 * 60_000;

/** Declared context fields and their only accepted shapes. Nothing here can carry a role, room code or token. */
const INFO = {
  version: /^[\w.+-]{0,40}$/,
  device: /^[\p{L}\p{N} .·/_()?-]{0,40}$/u,
  screen: /^\d{2,5}x\d{2,5}$/,
  lang: /^(vi|en)$/,
  where: /^(home|solo|online|gm)$/,
};
export type FeedbackInfo = Partial<Record<keyof typeof INFO, string>>;
interface Item { id: string; at: number; text: string; name: string | null; info: FeedbackInfo }
interface Row { id: string; s: string; u?: string; h: string; ok?: boolean }
/** `log` is the last day of accepted sends: deleting an item does not hand its sender a new allowance. */
interface Index { n: number; items: Row[]; log: { at: number; s: string; h: string }[] }

const INDEX = 'feedback/index';
const itemKey = (id: string) => `feedback/item/${id}`;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
const bad = (status = 400) => json({ ok: false, code: 'BAD_INPUT' }, status);
const plain = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const only = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

/** Keeps line breaks; drops control, direction-override and zero-width characters and broken surrogates. */
export const cleanText = (s: string): string =>
  s.replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/(?!\n)[\p{Cc}\p{Bidi_Control}\p{Surrogate}\u200B\uFEFF]/gu, '')
    .trim();

/** One network: an IPv4 address, or an IPv6 /64 (a single home gets the whole block). */
export function networkOf(ip: string): string {
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4 || !ip.includes(':')) return v4?.[1] ?? ip;
  const [head, tail] = ip.split('%')[0].toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':');
}

export function createFeedbackApi(o: {
  store: StateStore;
  getSessionSecret: () => Promise<string>;
  /** Serialises every change to the box (across lambdas too on Netlify). */
  withLock: <T>(fn: () => Promise<T>) => Promise<T>;
}) {
  const readIndex = async (): Promise<Index> => (await o.store.getJSON<Index>(INDEX)) ?? { n: 0, items: [], log: [] };

  async function submit(req: Request, ip: string, now: number): Promise<Response> {
    // A cross-site page cannot set this header without a preflight, so it cannot spend a visitor's allowance.
    if (!req.headers.get('content-type')?.startsWith('application/json')) return bad(415);
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return bad(413);
    const raw = await req.text();
    if (Buffer.byteLength(raw) > MAX_BODY) return bad(413);
    let body: unknown;
    try {
      body = parseClientJson(raw);
    } catch {
      return bad();
    }
    if (!plain(body) || !only(body, ['text', 'info']) || typeof body.text !== 'string') return bad();
    const text = cleanText(body.text);
    if (!text || [...text].length > MAX_TEXT) return bad();
    const info = body.info ?? {};
    if (!plain(info) || !only(info, Object.keys(INFO))) return bad();
    if (!Object.entries(info).every(([k, v]) => typeof v === 'string' && INFO[k as keyof typeof INFO].test(v))) return bad();

    // Who sent it comes from the session token and the connection, never from the packet.
    const secret = await o.getSessionSecret();
    const token = extractBearerToken(req.headers.get('authorization') ?? undefined);
    const session = token ? verifySessionToken(token, secret) : null;
    const found = session ? await findAccountById(o.store, session.userId) : null;
    const account = found && !tokenOutlived(found, session!.iat) ? found : null;
    const s = crypto.createHmac('sha256', secret).update(`masoi-feedback-net:${networkOf(ip)}`).digest('base64url').slice(0, 22);
    const h = crypto.createHash('sha256').update(`${account?.id ?? s}\n${text}`).digest('base64url').slice(0, 22);

    return o.withLock(async () => {
      const index = await readIndex();
      index.log = index.log.filter((e) => e.at > now - DAY);
      if (index.log.some((e) => e.h === h) || index.items.some((r) => r.h === h)) return json({ ok: true });
      const mine = index.log.filter((e) => e.s === s);
      const recent = mine.filter((e) => e.at > now - TEN_MIN);
      const until = Math.max(
        recent.length >= PER_10_MIN ? recent[recent.length - PER_10_MIN].at + TEN_MIN : 0,
        mine.length >= PER_DAY ? mine[mine.length - PER_DAY].at + DAY : 0
      );
      const refuse = (code: string, at: number) => json({ ok: false, code, retryAfterSec: Math.ceil((at - now) / 1000) }, 429);
      if (until > now) return refuse('RATE_LIMITED', until);
      const [perDay, kept] = account ? ACCOUNT_ROOM : GUEST_ROOM;
      if (index.log.length >= perDay) return refuse('BOX_BUSY', index.log[index.log.length - perDay].at + DAY);
      if (index.items.length >= kept) return json({ ok: false, code: 'BOX_FULL' }, 503);

      // Arrival order, counted under the lock: the page cursor and "delete all new" compare these.
      const id = (++index.n).toString(36).padStart(9, '0');
      const item: Item = { id, at: now, text, name: account ? cleanText(account.displayName) : null, info: info as FeedbackInfo };
      await o.store.setJSON(itemKey(id), item);
      index.items.push({ id, s, h, ...(account ? { u: account.id } : {}) });
      index.log.push({ at: now, s, h });
      await o.store.setJSON(INDEX, index);
      return json({ ok: true });
    });
  }

  /** `/api/admin/feedback…`; the caller has already checked the admin token. */
  async function admin(req: Request, pathname: string, method: string): Promise<Response> {
    const m = /^\/api\/admin\/feedback(?:\/([\w-]+)(\/sender)?)?$/.exec(pathname);
    if (!m) return json({ ok: false, code: 'NOT_FOUND' }, 404);
    const [, id, sender] = m;
    // Signed-in rows are one person by account; guests only by network.
    const sameSender = (a: Row) => (b: Row) => (a.u ? b.u === a.u : !b.u && b.s === a.s);

    if (method === 'GET' && !id) {
      const q = new URL(req.url, 'http://x').searchParams;
      const approved = q.get('status') === 'approved';
      const before = q.get('before');
      const { items } = await readIndex();
      const rows = items.filter((r) => Boolean(r.ok) === approved && (!before || r.id < before)).sort((a, b) => (a.id < b.id ? 1 : -1));
      const page = rows.slice(0, PAGE);
      const out = await Promise.all(
        page.map(async (r) => {
          const item = await o.store.getJSON<Item>(itemKey(r.id));
          return item && { ...item, same: items.filter(sameSender(r)).length };
        })
      );
      const done = items.filter((r) => r.ok).length;
      return json({
        ok: true,
        counts: { new: items.length - done, approved: done },
        items: out.filter(Boolean),
        next: rows.length > PAGE ? page[PAGE - 1].id : null,
      });
    }

    // "Delete all new": only what existed when the admin opened the list (the newest id seen there).
    if (method === 'DELETE' && !id) {
      const upTo = new URL(req.url, 'http://x').searchParams.get('upTo') ?? '';
      if (!/^[0-9a-z]{9}$/.test(upTo)) return bad();
      return drop((index) => index.items.filter((r) => !r.ok && r.id <= upTo));
    }

    let approved: unknown;
    if (method === 'POST' && id && !sender) {
      try {
        approved = (parseClientJson((await req.text()).slice(0, 200)) as { approved?: unknown } | null)?.approved;
      } catch {
        // rejected below
      }
      if (typeof approved !== 'boolean') return bad();
    } else if (method !== 'DELETE' || !id) {
      return json({ ok: false, code: 'NOT_FOUND' }, 404);
    }
    const missing = () => json({ ok: false, code: 'NOT_FOUND' }, 404);
    if (method === 'DELETE') {
      return drop((index) => {
        const row = index.items.find((r) => r.id === id);
        return row && (sender ? index.items.filter(sameSender(row)) : [row]);
      }, missing);
    }
    return o.withLock(async () => {
      const index = await readIndex();
      const row = index.items.find((r) => r.id === id);
      if (!row) return missing();
      row.ok = approved as boolean;
      await o.store.setJSON(INDEX, index);
      return json({ ok: true });
    });
  }

  /** Takes rows out of the index under the lock, then their texts outside it (ids are never reused). */
  async function drop(pick: (index: Index) => Row[] | undefined, missing?: () => Response): Promise<Response> {
    const gone = await o.withLock(async () => {
      const index = await readIndex();
      const rows = pick(index);
      if (!rows?.length) return rows;
      index.items = index.items.filter((r) => !rows.includes(r));
      await o.store.setJSON(INDEX, index);
      return rows;
    });
    if (!gone) return missing!();
    for (const r of gone) await o.store.delete(itemKey(r.id));
    return json({ ok: true, removed: gone.length });
  }

  return { submit, admin };
}
