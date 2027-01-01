// /admin API (password + Google recovery + AI settings) and the public bot-AI endpoints.
// Secrets rule: the admin password exists only as a scrypt hash in the store (or the ADMIN_PASSWORD secret);
// the AI API key is write-only (see toPublicSettings).
import crypto from 'node:crypto';
import {
  deleteAccountById,
  endAccountSessions,
  extractBearerToken,
  hashPasswordAsync,
  loadAccountsFromStore,
  signSessionToken,
  verifyPasswordAsync,
  verifySessionToken,
  type DatabaseAccountRecord,
  createResetCode,
  LOCKED_PASSWORD,
  updateAccountById,
} from './auth.ts';
import { deleteUserSocialData, isValidSocialUserId, type PresenceTracker } from './socialStore.ts';
import type { StateStore } from './stateStore.ts';
import {
  ADMIN_FAILS_KEY,
  accountFailsKey,
  adminLimits,
  deviceCookie,
  readDevice,
  refundAttempt,
  sessionFailsKey,
  takeAttempt,
} from './loginLimits.ts';
import { safeEqual } from './safeEqual.ts';
import type { verifyGoogleIdToken } from './googleAuth.ts';
import { sanitizeBotAiView } from '../game/botAi.ts';
import { VIEW_MAX } from '../game/botMind.ts';
import { displayNameFor, parseClientJson } from './names.ts';
import { readClosed, writeClosed } from './gameClosed.ts';
import {
  aiNetHash,
  applyAiSettingsPatch,
  type AiService,
  type AiSettings,
  type LocalAiSource,
} from './aiService.ts';
import { ADMIN_RECOVERY_EMAIL } from '../config/admin.ts';

export interface AdminEnv {
  /** Emergency password (Cloudflare secret ADMIN_PASSWORD) that works without Google. */
  password?: string;
  recoveryEmail?: string;
}

const AUTH_KEY = 'admin/auth';
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const ADMIN_USER_ID = 'admin_root';
const ADMIN_USERNAME = '__admin__';
/** What the admin's device cookie and its count are for (account ids start with `acc_`, so they never collide). */
const DEVICE_PURPOSE = 'admin';
const SOLO_RATE_LIMIT = 60; // human-like bots ask in bursts (night prefetch, votes, cross-examination)
const SOLO_RATE_WINDOW_MS = 60_000;
const MAX_BODY = 16 * 1024;
const MIN_PASSWORD = 10;
const RESET_CODE_TTL_MS = 24 * 60 * 60 * 1000;

const FIELD_ERRORS: Record<string, string> = {
  baseUrl: 'URL không hợp lệ (cần https://… hoặc http://localhost).',
  model: 'Thiếu tên model.',
  provider: 'Provider không hợp lệ.',
  apiKeyRequired: 'Đổi Base URL thì phải nhập lại API key (hoặc xóa key đã lưu).',
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

async function readJson(req: Request, max = MAX_BODY): Promise<Record<string, unknown> | null> {
  try {
    const raw = await req.text();
    if (raw.length > max) return null;
    const v = (raw.trim() ? parseClientJson(raw) : {}) as Record<string, unknown>;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function maskEmail(email: string): string {
  const [u = '', d = ''] = email.split('@');
  return `${u.slice(0, 1)}***${u.slice(-1)}@${d}`;
}

/** What the browser may see: the key is never returned, only whether one is stored. */
export function toPublicSettings(s: AiSettings) {
  const { apiKey, ...rest } = s;
  return { ...rest, apiKeySet: apiKey.length > 0 };
}

/** Whitelisted account summary for /admin; never includes passwordHash or secrets. */
export function toAdminAccount(acc: DatabaseAccountRecord) {
  return {
    id: acc.id,
    username: acc.username,
    displayName: acc.displayName,
    avatar: acc.avatar,
    region: acc.region,
    elo: acc.elo,
    matchesPlayed: acc.matchesPlayed,
    wins: acc.wins,
    createdAt: acc.createdAt,
    lastSeenAt: acc.lastSeenAt ?? acc.updatedAt,
    locked: Boolean(acc.lockedAt),
    hasGoogle: acc.username.startsWith('g_') && !acc.passwordHash,
  };
}

export function createAdminApi(o: {
  store: StateStore;
  getSessionSecret: () => Promise<string>;
  aiSource: LocalAiSource;
  ai: AiService;
  /** Workers AI binding present (AI Studio / Netlify: false, so the UI can say so). */
  workersAiAvailable: boolean;
  verifyGoogleToken: typeof verifyGoogleIdToken;
  env?: () => AdminEnv;
  now?: () => number;
  presenceTracker?: PresenceTracker;
  onSessionsRevoked?: (userId: string, changedAt: number) => void | Promise<void>;
  onAccountRenamed?: (userId: string) => void;
  /** The lock every other account write takes: on Netlify the whole list is one blob. */
  withAccountsLock: <T>(fn: () => Promise<T>) => Promise<T>;
  /** `/api/admin/feedback…`, reached only with an admin token. */
  feedback?: (req: Request, pathname: string, method: string) => Promise<Response>;
}) {
  const now = o.now ?? Date.now;
  const env = () => o.env?.() ?? {};
  const recoveryEmail = () => (env().recoveryEmail || ADMIN_RECOVERY_EMAIL).trim().toLowerCase();
  const soloRate = new Map<string, { n: number; reset: number }>();

  const adminSecret = async () =>
    crypto.createHmac('sha256', await o.getSessionSecret()).update('masoi-admin-token-v1').digest('hex');

  async function issueToken(): Promise<string> {
    return signSessionToken({ userId: ADMIN_USER_ID, username: ADMIN_USERNAME }, await adminSecret(), TOKEN_TTL_MS);
  }

  async function authed(req: Request): Promise<boolean> {
    const tok = extractBearerToken(req.headers.get('authorization') ?? undefined);
    if (!tok) return false;
    const p = verifySessionToken(tok, await adminSecret());
    if (!p || p.userId !== ADMIN_USER_ID || p.username !== ADMIN_USERNAME) return false;
    const auth = await o.store.getJSON<{ changedAt?: number }>(AUTH_KEY);
    return p.iat >= (auth?.changedAt ?? 0); // password change revokes older tokens
  }

  /** Changes whenever the admin password does, which retires every device cookie. */
  const passwordMark = async () => `${(await o.store.getJSON<{ hash?: string }>(AUTH_KEY))?.hash ?? ''}|${env().password ?? ''}`;
  /** Counts this try before the password is checked; `wait` > 0 means refused. `right` takes the count back. */
  async function tryAdmin(req: Request, ip: string) {
    const device = readDevice(req.headers.get('cookie'), await o.getSessionSecret(), DEVICE_PURPOSE, await passwordMark());
    const limits = adminLimits(ip, device);
    const { wait } = await takeAttempt(o.store, ADMIN_FAILS_KEY, limits, now());
    return { wait, right: () => refundAttempt(o.store, ADMIN_FAILS_KEY, limits) };
  }
  const lockedResponse = (ms: number) =>
    json({ ok: false, code: 'LOCKED', error: 'Bị khóa tạm thời.', retryAfterSec: Math.ceil(ms / 1000) }, 429);

  async function checkPassword(pw: string): Promise<boolean> {
    if (!pw || pw.length > 128) return false;
    const auth = await o.store.getJSON<{ hash?: string }>(AUTH_KEY);
    let ok = false;
    if (auth?.hash) ok = await verifyPasswordAsync(pw, auth.hash);
    const emergency = env().password;
    if (emergency && emergency.length >= 8 && safeEqual(pw, emergency)) ok = true;
    return ok;
  }

  async function setPassword(pw: string): Promise<void> {
    await o.store.setJSON(AUTH_KEY, { hash: await hashPasswordAsync(pw), changedAt: now() });
  }
  const okSession = async (req: Request) => {
    const res = json({ ok: true, token: await issueToken(), expiresInSec: TOKEN_TTL_MS / 1000 });
    const cookie = deviceCookie(req, await o.getSessionSecret(), DEVICE_PURPOSE, await passwordMark(), '/api/admin');
    res.headers.append('set-cookie', cookie);
    return res;
  };
  const validNewPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= MIN_PASSWORD && p.length <= 128;

  async function handle(req: Request, pathname: string, method: string, ip: string): Promise<Response | null> {
    // ---- public bot-AI endpoints ----
    if (pathname === '/api/ai/status' && method === 'GET') {
      const s = await o.aiSource.getSettings();
      return json({ ok: true, solo: s.enabled && s.solo });
    }
    if (pathname === '/api/ai/solo' && method === 'POST') {
      const t = now();
      const b = soloRate.get(ip);
      if (soloRate.size > 500) for (const [k, v] of soloRate) if (v.reset < t) soloRate.delete(k);
      if (!b || b.reset < t) soloRate.set(ip, { n: 1, reset: t + SOLO_RATE_WINDOW_MS });
      else if (++b.n > SOLO_RATE_LIMIT) return json({ ok: false, code: 'RATE_LIMITED' }, 429);
      // a bot's view is the one big thing a browser sends: twenty seats late in a match passed 16 KB
      if (Number(req.headers.get('content-length') ?? 0) > VIEW_MAX.body) return json({ ok: false, code: 'BAD_INPUT' }, 413);
      const body = await readJson(req, VIEW_MAX.body);
      const s = await o.aiSource.getSettings();
      const on = s.enabled && s.solo;
      // An answer to the player's chat says how many that channel already had this round (see chatReplyLimit).
      if (on && s.chatReplyLimit > 0 && typeof body?.replyN === 'number' && body.replyN >= s.chatReplyLimit) {
        o.ai.noteCap('solo', 'chat', 'chat');
        return json({ ok: false, code: 'CHAT_LIMIT' });
      }
      // Per-network daily ceiling: one client must not be able to burn the shared daily AI budget alone.
      // The lines after a match have a purse of their own on top (a tenth of it): a network that has played all day
      // still hears them.
      const after = Boolean((body?.view as { after?: unknown } | undefined)?.after);
      const seen = await o.aiSource.countSolo(`${after ? 'after:' : ''}${aiNetHash(ip, await o.getSessionSecret())}`);
      if (s.soloIpDailyLimit > 0 && seen > (after ? Math.ceil(s.soloIpDailyLimit / 10) : s.soloIpDailyLimit)) {
        if (on) o.ai.noteCap('solo', 'ip');
        return json({ ok: false, code: 'RATE_LIMITED' }, 429);
      }
      // what this network may still ask today, so that a big table can hand it out by day (soloTable.ts)
      const day = s.soloIpDailyLimit || Infinity;
      const today = (await o.aiSource.claim(0, { in: 0, out: 0 })).today ?? Infinity; // the whole day's ceiling, every network
      const over = (n: number) => Math.max(0, Math.min(n - seen, today));
      const left = !after && Number.isFinite(over(day)) ? { idle: over(Math.floor(day * 0.8)), all: over(day) } : undefined;
      // a value that cannot even be read as text ({"toString": 1}) throws inside: that is bad input, not our fault
      let view = null;
      try {
        view = body ? sanitizeBotAiView(body.view) : null;
      } catch {}
      if (!view) return json({ ok: false, code: 'BAD_INPUT' }, 400);
      // Near the day's ceiling idle talk gives way first: ballots, night moves and answers to the player go on.
      const idle = view.kind === 'think' || (view.kind === 'chat' && typeof body?.replyN !== 'number');
      if (on && idle && !after && s.soloIpDailyLimit > 0 && seen > s.soloIpDailyLimit * 0.8) return json({ ok: false, code: 'CHAT_LIMIT', left });
      // only a view that really is of a finished match may use that purse
      if (after && !view.after) return json({ ok: false, code: 'BAD_INPUT' }, 400);
      let gone = false;
      const decision = await o.ai.decide(view, 'solo', undefined, (up) => (gone = !up));
      return decision ? json({ ok: true, decision, left }) : json({ ok: false, code: gone ? 'AI_DOWN' : 'AI_UNAVAILABLE', left });
    }

    if (!pathname.startsWith('/api/admin/')) return null;

    // ---- unauthenticated bootstrap routes ----
    if (pathname === '/api/admin/status' && method === 'GET') {
      const auth = await o.store.getJSON<{ hash?: string }>(AUTH_KEY);
      return json({ ok: true, configured: Boolean(auth?.hash || env().password), recoveryHint: maskEmail(recoveryEmail()) });
    }
    if (pathname === '/api/admin/login' && method === 'POST') {
      const body = await readJson(req);
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      const attempt = await tryAdmin(req, ip);
      if (attempt.wait) return lockedResponse(attempt.wait);
      if (await checkPassword(String(body.password ?? ''))) {
        await attempt.right();
        return okSession(req);
      }
      return json({ ok: false, code: 'BAD_CREDENTIALS', error: 'Sai mật khẩu.' }, 401);
    }
    // No lock here, and nothing counted: a Google ID token cannot be guessed, and this is the owner's way back in.
    // The per-network limit in front of the Worker still applies.
    if (pathname === '/api/admin/recover' && method === 'POST') {
      const body = await readJson(req);
      if (!body || !validNewPassword(body.newPassword)) {
        return json({ ok: false, code: 'WEAK_PASSWORD', error: `Mật khẩu cần từ ${MIN_PASSWORD} đến 128 ký tự.` }, 400);
      }
      const id = typeof body.idToken === 'string' ? await o.verifyGoogleToken(body.idToken) : null;
      if (!id || id.emailVerified !== true || !id.email || id.email.toLowerCase() !== recoveryEmail()) {
        return json({ ok: false, code: 'NOT_OWNER', error: 'Tài khoản Google không phải email khôi phục.' }, 403);
      }
      await setPassword(body.newPassword);
      await refundAttempt(o.store, ADMIN_FAILS_KEY, adminLimits(ip, null));
      return okSession(req);
    }

    // ---- everything else needs an admin token ----
    if (!(await authed(req))) return json({ ok: false, code: 'UNAUTHORIZED', error: 'Cần đăng nhập admin.' }, 401);
    if (o.feedback && pathname.startsWith('/api/admin/feedback')) return o.feedback(req, pathname, method);

    if (pathname === '/api/admin/password' && method === 'POST') {
      const body = await readJson(req);
      if (!body || !validNewPassword(body.newPassword)) {
        return json({ ok: false, code: 'WEAK_PASSWORD', error: `Mật khẩu cần từ ${MIN_PASSWORD} đến 128 ký tự.` }, 400);
      }
      const attempt = await tryAdmin(req, ip);
      if (attempt.wait) return lockedResponse(attempt.wait);
      if (!(await checkPassword(String(body.oldPassword ?? '')))) {
        return json({ ok: false, code: 'BAD_CREDENTIALS', error: 'Mật khẩu cũ không đúng.' }, 401);
      }
      await attempt.right();
      await setPassword(body.newPassword);
      return okSession(req);
    }
    if (pathname === '/api/admin/ai' && method === 'GET') {
      const [settings, usage] = await Promise.all([o.aiSource.getSettings(), o.aiSource.getUsage()]);
      const { nets, matches, solo, ...shown } = usage; // counters per network stay on the server
      return json({ ok: true, settings: toPublicSettings(settings), usage: shown, workersAiAvailable: o.workersAiAvailable });
    }
    if (pathname === '/api/admin/ai' && method === 'PUT') {
      const body = await readJson(req);
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      const next = applyAiSettingsPatch(await o.aiSource.getSettings(), body);
      if (typeof next === 'string') return json({ ok: false, code: 'BAD_FIELD', field: next, error: FIELD_ERRORS[next] }, 400);
      await o.aiSource.saveSettings(next);
      o.ai.invalidate();
      return json({ ok: true, settings: toPublicSettings(next) });
    }
    if (pathname === '/api/admin/ai/test' && method === 'POST') {
      // Tests the values on the form (same patch rules as Save), not whatever was saved before.
      const body = await readJson(req);
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      const s = applyAiSettingsPatch(await o.aiSource.getSettings(), body);
      if (typeof s === 'string') return json({ ok: false, error: FIELD_ERRORS[s] ?? 'Cấu hình không hợp lệ.', field: s });
      const t0 = now();
      try {
        const r = await o.ai.probe(s);
        return json({ ok: true, ...r });
      } catch (err) {
        // Not recorded as the bots' "last error": the Thử result box already shows it.
        return json({ ok: false, provider: s.provider, model: s.model, ms: now() - t0, error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (pathname === '/api/admin/accounts' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
      const all = await loadAccountsFromStore(o.store);
      const filtered = q
        ? all.filter(
            (a) =>
              a.username.toLowerCase().includes(q) ||
              a.displayName.toLowerCase().includes(q) ||
              a.id.toLowerCase().includes(q)
          )
        : all;
      filtered.sort((a, b) => b.createdAt - a.createdAt || a.username.localeCompare(b.username));
      return json({
        ok: true,
        total: filtered.length,
        totalAll: all.length,
        accounts: filtered.slice(0, 200).map(toAdminAccount),
      });
    }
    // "Forgot my password": there is no email to send to, so the owner hands the player a one-time code. It is shown
    // here once, kept only as a hash, lives 24 hours, and everything signed in to the account is signed out.
    const reset = method === 'POST' && /^\/api\/admin\/accounts\/([^/]+)\/reset-password$/.exec(pathname);
    if (reset) {
      let id = '';
      try {
        id = decodeURIComponent(reset[1]).trim();
      } catch {
        // falls through as invalid
      }
      if (!id || !isValidSocialUserId(id)) return json({ ok: false, code: 'INVALID_ID', error: 'ID tài khoản không hợp lệ.' }, 400);
      const code = createResetCode();
      const codeHash = await hashPasswordAsync(code);
      const expiresAt = now() + RESET_CODE_TTL_MS;
      let noPassword = false;
      const changedAt = Date.now(); // the clock tokens are signed with
      const account = await o.withAccountsLock(() => updateAccountById(o.store, id, (current) => {
        noPassword = !current.passwordHash; // Google sign-in: there is no password to reset
        if (noPassword) return current;
        current.passwordHash = LOCKED_PASSWORD;
        current.passwordResetHash = codeHash;
        current.passwordResetExpiresAt = expiresAt;
        current.passwordChangedAt = changedAt;
        current.updatedAt = now();
        return current;
      }));
      if (!account) return json({ ok: false, code: 'NOT_FOUND', error: 'Tài khoản không tồn tại.' }, 404);
      if (noPassword) return json({ ok: false, code: 'NO_PASSWORD', error: 'Tài khoản này đăng nhập bằng Google.' }, 400);
      await o.store.delete(accountFailsKey(id)); // the owner's code gets the player back in at once
      await o.store.delete(sessionFailsKey(id));
      await o.onSessionsRevoked?.(id, changedAt);
      return json({ ok: true, code, expiresAt });
    }

    if (pathname === '/api/admin/game' && method === 'GET') return json({ ok: true, closed: await readClosed(o.store) });
    if (pathname === '/api/admin/game' && method === 'POST') {
      const body = await readJson(req);
      if (!body || typeof body.closed !== 'boolean') return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      await writeClosed(o.store, body.closed);
      return json({ ok: true, closed: body.closed });
    }

    const edit = method === 'POST' && /^\/api\/admin\/accounts\/([^/]+)\/(lock|rename)$/.exec(pathname);
    if (edit) {
      const [, id, what] = edit;
      if (!isValidSocialUserId(id)) return json({ ok: false, code: 'INVALID_ID', error: 'ID tài khoản không hợp lệ.' }, 400);
      const body = await readJson(req);
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      const name = what === 'rename' && typeof body.displayName === 'string' ? displayNameFor(body.displayName) : null;
      if (what === 'rename' && !name) return json({ ok: false, code: 'INVALID_NAME', error: 'Tên này không dùng được (2 đến 40 ký tự).' }, 400);
      if (what === 'lock' && typeof body.locked !== 'boolean') return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      const at = Date.now(); // the clock tokens are signed with
      const account = await o.withAccountsLock(() => updateAccountById(o.store, id, (current) => {
        if (name) current.displayName = name;
        else if (body.locked) {
          current.lockedAt = at;
          current.passwordChangedAt = at; // the sessions signed before stay dead after an unlock
        } else delete current.lockedAt;
        current.updatedAt = at;
        return current;
      }));
      if (!account) return json({ ok: false, code: 'NOT_FOUND', error: 'Tài khoản không tồn tại.' }, 404);
      if (name) o.onAccountRenamed?.(id);
      // Seats go the way a dropped link does: the match carries on by its own rules.
      else if (body.locked) await o.onSessionsRevoked?.(id, at);
      return json({ ok: true, account: toAdminAccount(account) });
    }

    const signOut = method === 'POST' && /^\/api\/admin\/accounts\/([^/]+)\/sign-out$/.exec(pathname);
    if (signOut) {
      const id = signOut[1];
      if (!isValidSocialUserId(id)) return json({ ok: false, code: 'INVALID_ID', error: 'ID tài khoản không hợp lệ.' }, 400);
      const at = Date.now(); // the clock tokens are signed with
      if (!(await o.withAccountsLock(() => endAccountSessions(o.store, id, at)))) {
        return json({ ok: false, code: 'NOT_FOUND', error: 'Tài khoản không tồn tại.' }, 404);
      }
      await o.onSessionsRevoked?.(id, at);
      return json({ ok: true });
    }

    if (pathname.startsWith('/api/admin/accounts/') && method === 'DELETE') {
      let rawId = '';
      try {
        rawId = decodeURIComponent(pathname.slice('/api/admin/accounts/'.length)).trim();
      } catch {
        return json({ ok: false, code: 'INVALID_ID', error: 'ID tài khoản không hợp lệ.' }, 400);
      }
      if (!rawId || rawId.includes('/') || !isValidSocialUserId(rawId)) {
        return json({ ok: false, code: 'INVALID_ID', error: 'ID tài khoản không hợp lệ.' }, 400);
      }
      const deleted = await o.withAccountsLock(() => deleteAccountById(o.store, rawId));
      if (!deleted) {
        return json({ ok: false, code: 'NOT_FOUND', error: 'Tài khoản không tồn tại.' }, 404);
      }
      await deleteUserSocialData(o.store, rawId);
      o.presenceTracker?.removeUser(rawId);
      await o.onSessionsRevoked?.(rawId, Date.now());
      return json({ ok: true, id: rawId });
    }
    return json({ ok: false, error: 'API endpoint not found.' }, 404);
  }

  return { handle };
}
