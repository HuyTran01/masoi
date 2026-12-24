// /admin API (password + Google recovery + AI settings) and the public bot-AI endpoints.
// Secrets rule: the admin password exists only as a scrypt hash in the store (or the ADMIN_PASSWORD secret);
// the AI API key is write-only (see toPublicSettings).
import crypto from 'node:crypto';
import {
  deleteAccountById,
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
import type { verifyGoogleIdToken } from './googleAuth.ts';
import { sanitizeBotAiView } from '../game/botAi.ts';
import { parseClientJson } from './names.ts';
import {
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
const IP_MAX_FAILS = 5;
const IP_LOCK_MS = 15 * 60 * 1000;
const GLOBAL_MAX_FAILS = 30;
const GLOBAL_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_LOCK_MS = 10 * 60 * 1000;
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

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return null;
    const v = (raw.trim() ? parseClientJson(raw) : {}) as Record<string, unknown>;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Constant-time string compare (hashes both sides first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const k = crypto.randomBytes(16);
  const ha = crypto.createHmac('sha256', k).update(a).digest();
  const hb = crypto.createHmac('sha256', k).update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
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
  /** The lock every other account write takes: on Netlify the whole list is one blob. */
  withAccountsLock: <T>(fn: () => Promise<T>) => Promise<T>;
}) {
  const now = o.now ?? Date.now;
  const env = () => o.env?.() ?? {};
  const recoveryEmail = () => (env().recoveryEmail || ADMIN_RECOVERY_EMAIL).trim().toLowerCase();
  // ponytail: lock state is per instance memory; on Netlify (serverless) it is per warm lambda. Move to the store if abuse shows up.
  const ipFails = new Map<string, { n: number; until: number }>();
  const global = { n: 0, since: 0, until: 0 };
  const soloRate = new Map<string, { n: number; reset: number }>();
  const soloDaily = new Map<string, { n: number; day: string }>();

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

  function lockedFor(ip: string): number {
    const t = now();
    const a = ipFails.get(ip);
    const waits = [a && a.until > t ? a.until - t : 0, global.until > t ? global.until - t : 0];
    return Math.max(...waits);
  }
  function noteFail(ip: string): void {
    const t = now();
    if (ipFails.size > 500) for (const [k, v] of ipFails) if (v.until < t && v.n === 0) ipFails.delete(k);
    const a = ipFails.get(ip) ?? { n: 0, until: 0 };
    a.n += 1;
    if (a.n >= IP_MAX_FAILS) {
      a.until = t + IP_LOCK_MS;
      a.n = 0;
    }
    ipFails.set(ip, a);
    if (t - global.since > GLOBAL_WINDOW_MS) {
      global.n = 0;
      global.since = t;
    }
    global.n += 1;
    if (global.n >= GLOBAL_MAX_FAILS) {
      global.until = t + GLOBAL_LOCK_MS;
      global.n = 0;
    }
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
  const okSession = async () => json({ ok: true, token: await issueToken(), expiresInSec: TOKEN_TTL_MS / 1000 });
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
      if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json({ ok: false, code: 'BAD_INPUT' }, 413);
      const body = await readJson(req);
      const s = await o.aiSource.getSettings();
      const on = s.enabled && s.solo;
      // An answer to the player's chat says how many that channel already had this round (see chatReplyLimit).
      if (on && s.chatReplyLimit > 0 && typeof body?.replyN === 'number' && body.replyN >= s.chatReplyLimit) {
        o.ai.noteCap('solo', 'chat', 'chat');
        return json({ ok: false, code: 'CHAT_LIMIT' });
      }
      // Per-IP daily ceiling: one client must not be able to burn the shared daily AI budget alone.
      const day = new Date(t).toISOString().slice(0, 10);
      const dd = soloDaily.get(ip);
      if (soloDaily.size > 2000) soloDaily.clear();
      if (!dd || dd.day !== day) soloDaily.set(ip, { n: 1, day });
      else if (++dd.n > s.soloIpDailyLimit && s.soloIpDailyLimit > 0) {
        if (on) o.ai.noteCap('solo', 'ip');
        return json({ ok: false, code: 'RATE_LIMITED' }, 429);
      }
      const view = body ? sanitizeBotAiView(body.view) : null;
      if (!view) return json({ ok: false, code: 'BAD_INPUT' }, 400);
      const decision = await o.ai.decide(view, 'solo');
      return decision ? json({ ok: true, decision }) : json({ ok: false, code: 'AI_UNAVAILABLE' });
    }

    if (!pathname.startsWith('/api/admin/')) return null;

    // ---- unauthenticated bootstrap routes ----
    if (pathname === '/api/admin/status' && method === 'GET') {
      const auth = await o.store.getJSON<{ hash?: string }>(AUTH_KEY);
      return json({ ok: true, configured: Boolean(auth?.hash || env().password), recoveryHint: maskEmail(recoveryEmail()) });
    }
    if (pathname === '/api/admin/login' && method === 'POST') {
      const wait = lockedFor(ip);
      if (wait > 0) return lockedResponse(wait);
      const body = await readJson(req);
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, 400);
      if (await checkPassword(String(body.password ?? ''))) {
        ipFails.delete(ip);
        return okSession();
      }
      noteFail(ip);
      return json({ ok: false, code: 'BAD_CREDENTIALS', error: 'Sai mật khẩu.' }, 401);
    }
    if (pathname === '/api/admin/recover' && method === 'POST') {
      const wait = lockedFor(ip);
      if (wait > 0) return lockedResponse(wait);
      const body = await readJson(req);
      if (!body || !validNewPassword(body.newPassword)) {
        return json({ ok: false, code: 'WEAK_PASSWORD', error: `Mật khẩu tối thiểu ${MIN_PASSWORD} ký tự.` }, 400);
      }
      const id = typeof body.idToken === 'string' ? await o.verifyGoogleToken(body.idToken) : null;
      if (!id || id.emailVerified !== true || !id.email || id.email.toLowerCase() !== recoveryEmail()) {
        noteFail(ip);
        return json({ ok: false, code: 'NOT_OWNER', error: 'Tài khoản Google không phải email khôi phục.' }, 403);
      }
      await setPassword(body.newPassword);
      ipFails.delete(ip);
      return okSession();
    }

    // ---- everything else needs an admin token ----
    if (!(await authed(req))) return json({ ok: false, code: 'UNAUTHORIZED', error: 'Cần đăng nhập admin.' }, 401);

    if (pathname === '/api/admin/password' && method === 'POST') {
      const wait = lockedFor(ip);
      if (wait > 0) return lockedResponse(wait);
      const body = await readJson(req);
      if (!body || !validNewPassword(body.newPassword)) {
        return json({ ok: false, code: 'WEAK_PASSWORD', error: `Mật khẩu tối thiểu ${MIN_PASSWORD} ký tự.` }, 400);
      }
      if (!(await checkPassword(String(body.oldPassword ?? '')))) {
        noteFail(ip);
        return json({ ok: false, code: 'BAD_CREDENTIALS', error: 'Mật khẩu cũ không đúng.' }, 401);
      }
      await setPassword(body.newPassword);
      return okSession();
    }
    if (pathname === '/api/admin/ai' && method === 'GET') {
      const [settings, usage] = await Promise.all([o.aiSource.getSettings(), o.aiSource.getUsage()]);
      return json({ ok: true, settings: toPublicSettings(settings), usage, workersAiAvailable: o.workersAiAvailable });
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
      await o.onSessionsRevoked?.(id, changedAt);
      return json({ ok: true, code, expiresAt });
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
