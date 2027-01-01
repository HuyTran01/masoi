// Server-side LLM access for bots: settings, budget (daily / per match), provider calls with timeout.
// The API key lives only in this module's settings object and never leaves the server (see adminApi toPublic).
import crypto from 'node:crypto';
import { buildBotAiPrompt, hasNightChoice, LOW_WAIT_MS, parseBotAiDecision, type BotAiDecision, type BotAiView } from '../game/botAi.ts';
import { brainOn, isBrainTurn } from '../game/botBrain.ts';
import { isGhostTurn } from '../game/botGhost.ts';
import type { StateStore } from './stateStore.ts';

// Picked by a live bench on the bot prompts (natural Vietnamese, 12/12 valid JSON, ~1s, ~13 neurons/call): see docs in the commit.
export const DEFAULT_WORKERS_AI_MODEL = '@cf/aisingapore/gemma-sea-lion-v4-27b-it';

export interface AiSettings {
  enabled: boolean;
  solo: boolean;
  online: boolean;
  provider: 'workers_ai' | 'openai';
  model: string;
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  dailyLimit: number;
  /** Online only: max calls per match (server-trusted key). */
  perMatchLimit: number;
  /** AI answers to players per chat channel and round; past it the canned lines answer. */
  chatReplyLimit: number;
  /** Solo only: calls per network and day, so one client cannot burn the shared daily budget. */
  soloIpDailyLimit: number;
  /** Online only: calls per network of a match's starter and day, all its rooms together. Unset = a third of dailyLimit. */
  netDailyLimit?: number;
}

export const netLimit = (s: Pick<AiSettings, 'netDailyLimit' | 'dailyLimit'>): number => s.netDailyLimit ?? Math.ceil(s.dailyLimit / 3);

/** A network as it is stored and counted: keyed, so the address cannot be read back without the server secret. */
export const aiNetHash = (ip: string, secret: string): string => crypto.createHmac('sha256', secret).update(`ai-net:${ip}`).digest('base64url').slice(0, 16);

/** Whose budget a call spends: the match (perMatchLimit) and the network of who started it (netDailyLimit). */
export interface AiWho {
  key?: string;
  net?: string;
  /** Calls of the match's cap this claim may not take (the ones kept for the lines after it). */
  keep?: number;
}

// The limits above and dailyLimit: 0 = no limit (the master switch turns AI off).
export type AiCap = 'daily' | 'match' | 'share' | 'chat' | 'ip' | 'net';
const CAP_REASON: Record<AiCap, string> = {
  daily: 'hết hạn mức ngày',
  match: 'giới hạn mỗi ván',
  share: 'chat hết phần của lượt/ván',
  chat: 'hết lượt đáp chat/vòng',
  ip: 'hết lượt/mạng/ngày',
  net: 'Online hết lượt/mạng/ngày',
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: false,
  solo: true,
  online: true,
  provider: 'workers_ai',
  model: DEFAULT_WORKERS_AI_MODEL,
  baseUrl: '',
  apiKey: '',
  timeoutMs: 6000,
  dailyLimit: 600,
  perMatchLimit: 120,
  chatReplyLimit: 40,
  soloIpDailyLimit: 400,
};

/** One row of the admin call log. Never carries prompts, keys or roles. */
export interface AiCallLog {
  at: number;
  mode: 'solo' | 'online';
  kind?: 'night' | 'vote' | 'chat' | 'think';
  ok: boolean;
  ms: number;
  /** A limit of /admin stopped the call: one row per limit and mode a day, counted in `n`. Not a model call. */
  cap?: AiCap;
  n?: number;
  /** Why the rule-based fallback ran (only when !ok), e.g. "timeout 6000ms", "invalid model output". */
  reason?: string;
}

export interface AiUsage {
  day: string;
  /** Budget units claimed today (enforces dailyLimit; chunked, so slightly above real calls). */
  count: number;
  tokIn: number;
  tokOut: number;
  /** Real bot calls today and how many answered / fell back to the rule-based bot (the Thử button is not counted). */
  calls?: number;
  ok?: number;
  fail?: number;
  /** Today's counts per network (Online calls), per match (Online calls) and per network (Solo requests). Never sent to /admin. */
  nets?: Record<string, number>;
  matches?: Record<string, number>;
  solo?: Record<string, number>;
  log?: AiCallLog[];
  lastError?: { at: number; msg: string };
}

const LOG_MAX = 20;
/** Entries per counter list, so the usage row stays small. */
const COUNTERS_MAX = 2000;

/**
 * Counts `n` more for `key`. A full list drops ONE entry, never the lot: the quietest network (a heavy one stays
 * capped), or for matches the oldest (almost surely over).
 */
function bump(list: Record<string, number>, key: string, n: number, drop: 'quietest' | 'oldest'): number {
  if (!(key in list)) {
    const keys = Object.keys(list);
    if (keys.length >= COUNTERS_MAX) delete list[drop === 'oldest' ? keys[0] : keys.reduce((a, b) => (list[b] < list[a] ? b : a))];
  }
  return (list[key] = (list[key] ?? 0) + n);
}

const SETTINGS_KEY = 'admin/ai';
const USAGE_KEY = 'admin/ai_usage';
const SETTINGS_TTL_MS = 3_000;
// Room DOs re-read the shared settings this often, so an admin change reaches a running match within seconds.
const CFG_TTL_MS = 5_000;
const CLAIM_CHUNK = 5;

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const intIn = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export function isSafeBaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

/** Merges an admin patch into settings. apiKey: undefined keeps, '' clears. Returns an error string on bad input. */
export function applyAiSettingsPatch(prev: AiSettings, patch: Record<string, unknown>): AiSettings | string {
  const next: AiSettings = { ...prev };
  for (const k of ['enabled', 'solo', 'online'] as const) if (typeof patch[k] === 'boolean') next[k] = patch[k] as boolean;
  if (patch.provider !== undefined) {
    if (patch.provider !== 'workers_ai' && patch.provider !== 'openai') return 'provider';
    next.provider = patch.provider;
  }
  // Switching provider without naming a model must not keep the other provider's model id.
  if (patch.provider !== undefined && patch.provider !== prev.provider && typeof patch.model !== 'string') next.model = '';
  if (typeof patch.model === 'string') next.model = patch.model.trim().slice(0, 120);
  if (typeof patch.baseUrl === 'string') next.baseUrl = patch.baseUrl.trim().replace(/\/+$/, '').slice(0, 300);
  if (typeof patch.apiKey === 'string') next.apiKey = patch.apiKey.trim().slice(0, 300);
  if (patch.timeoutMs !== undefined) next.timeoutMs = intIn(patch.timeoutMs, 1000, 15000, prev.timeoutMs);
  // Only a real number counts: with 0 meaning "no limit", '' / null / -1 must not turn into it.
  if (patch.netDailyLimit === null) delete next.netDailyLimit; // back to "a third of dailyLimit"
  for (const [k, max] of [['dailyLimit', 100000], ['perMatchLimit', 10000], ['chatReplyLimit', 10000], ['soloIpDailyLimit', 100000], ['netDailyLimit', 100000]] as const) {
    const v = patch[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) next[k] = Math.min(max, Math.ceil(v));
  }
  if (!next.model) next.model = next.provider === 'workers_ai' ? DEFAULT_WORKERS_AI_MODEL : '';
  // The saved key only ever goes to the address it was saved with.
  if (prev.apiKey && next.baseUrl !== prev.baseUrl && typeof patch.apiKey !== 'string') return 'apiKeyRequired';
  // A stored URL is always checked, even when Workers AI is selected (it would silently come back on switching provider).
  if ((next.provider === 'openai' || next.baseUrl) && !isSafeBaseUrl(next.baseUrl)) return 'baseUrl';
  if (next.provider === 'openai' && !next.model) return 'model';
  return next;
}

// ---------- budget source ----------

export interface AiClaim {
  settings: AiSettings;
  granted: number;
  /** Claimed today on the match / network named, this grant included. */
  used?: { match: number; net: number };
  /** Which limit left nothing to grant. */
  stop?: AiCap;
  /** The match's real ceiling: what it has used plus the least any of the three limits still allows. 0 = no limit. */
  cap?: number;
  /** Which of the three sets `cap`: the number the owner has to raise. */
  bound?: AiCap;
  /** Left of the day's ceiling, all modes together. Unset = no ceiling. */
  today?: number;
}
export interface AiBudgetSource {
  claim(want: number, tokens: { in: number; out: number }, who?: AiWho): Promise<AiClaim>;
  reportError(msg: string): void;
  /** Optional: one finished call for the admin log (Hub: direct, per-room DO: RPC). */
  reportCall?: (e: AiCallLog) => void;
  /** Optional immediate token flush (used by per-room DOs so tokens survive hibernation). */
  reportTokens?: (tokens: { in: number; out: number }) => void;
}

/** Settings + usage straight from a StateStore (Hub DO, Express, Netlify). One store write per claim. */
export function createLocalAiSource(store: StateStore, now: () => number = Date.now) {
  let settings: AiSettings | null = null;
  let settingsAt = 0;
  let usage: AiUsage | null = null;
  let errWriteAt = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  async function getSettings(): Promise<AiSettings> {
    if (settings && now() - settingsAt < SETTINGS_TTL_MS) return settings;
    const raw = await store.getJSON<Partial<AiSettings>>(SETTINGS_KEY);
    settings = { ...DEFAULT_AI_SETTINGS, ...(raw ?? {}) };
    settingsAt = now();
    return settings;
  }
  async function getUsage(): Promise<AiUsage> {
    const day = utcDay(now());
    if (!usage) {
      const stored = await store.getJSON<AiUsage>(USAGE_KEY);
      usage ??= stored ?? { day, count: 0, tokIn: 0, tokOut: 0 }; // rooms asking at once must share one row
    }
    // New UTC day: counters reset, the last log rows stay visible.
    if (usage.day !== day) usage = { day, count: 0, tokIn: 0, tokOut: 0, log: usage.log, lastError: usage.lastError };
    return usage;
  }
  function scheduleFlush(): void {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (usage) void store.setJSON(USAGE_KEY, usage).catch(() => undefined);
    }, 2000);
    (flushTimer as { unref?: () => void }).unref?.();
  }
  return {
    getSettings,
    getUsage,
    async saveSettings(s: AiSettings): Promise<void> {
      await store.setJSON(SETTINGS_KEY, s);
      settings = s;
      settingsAt = now();
    },
    async claim(want: number, tokens: { in: number; out: number }, who?: AiWho): Promise<AiClaim> {
      const s = await getSettings();
      const u = await getUsage();
      const used = () => ({ match: (who?.key && u.matches?.[who.key]) || 0, net: (who?.net && u.nets?.[who.net]) || 0 });
      // What each limit still allows, the narrowest scope first (it names the refusal).
      const left = (): Array<[AiCap, number]> => [
        ...(who?.key && s.perMatchLimit > 0 ? [['match', s.perMatchLimit - used().match] as [AiCap, number]] : []),
        ...(who?.net && netLimit(s) > 0 ? [['net', netLimit(s) - used().net] as [AiCap, number]] : []),
        ...(s.dailyLimit > 0 ? [['daily', s.dailyLimit - u.count] as [AiCap, number]] : []),
      ];
      // the kept calls come out of the match's own limit; a network's and a day's are spent to the last
      const room = left().map(([cap, n]): [AiCap, number] => [cap, cap === 'match' ? n - (who?.keep ?? 0) : n]);
      const granted = s.enabled ? Math.max(0, Math.min(want, ...room.map(([, n]) => n))) : 0;
      u.count += granted;
      if (granted > 0 && who?.key) bump((u.matches ??= {}), who.key, granted, 'oldest');
      if (granted > 0 && who?.net) bump((u.nets ??= {}), who.net, granted, 'quietest');
      u.tokIn += tokens.in;
      u.tokOut += tokens.out;
      if (granted > 0 || tokens.in > 0 || tokens.out > 0) await store.setJSON(USAGE_KEY, u);
      // the narrowest after this grant (the match's on a tie); never 0 while a limit is on: 0 reads as "no limit"
      const tight = left().sort((a, b) => a[1] - b[1])[0];
      const ceiling = tight ? Math.max(1, used().match + Math.max(0, tight[1])) : 0;
      return { settings: s, granted, used: used(), stop: want > 0 && granted === 0 ? room.find(([, n]) => n <= 0)?.[0] : undefined, ...(who?.key ? { cap: ceiling, bound: tight?.[0] } : {}), ...(s.dailyLimit > 0 ? { today: Math.max(0, s.dailyLimit - u.count) } : {}) };
    },
    /** One more Solo request from this network today; kept by whatever writes the usage row next. */
    async countSolo(net: string): Promise<number> {
      const u = await getUsage();
      return bump((u.solo ??= {}), net, 1, 'quietest');
    },
    /** Tokens and log rows are persisted at most every 2s (one SQLite write for a burst of calls). */
    reportTokens(tokens: { in: number; out: number }): void {
      void getUsage().then((u) => {
        u.tokIn += tokens.in;
        u.tokOut += tokens.out;
        scheduleFlush();
      }).catch(() => undefined); // counters are best effort
    },
    reportCall(e: AiCallLog): void {
      void getUsage().then((u) => {
        let log = u.log ?? [];
        let row = e;
        if (e.cap) {
          // Merged and moved to the end: a limit hit all evening must not push the real calls out of the log.
          const old = log.find((x) => x.cap === e.cap && x.mode === e.mode && utcDay(x.at) === utcDay(e.at));
          if (old) log = log.filter((x) => x !== old);
          row = { ...e, n: (old?.n ?? 0) + 1 };
        } else {
          u.calls = (u.calls ?? 0) + 1;
          if (e.ok) u.ok = (u.ok ?? 0) + 1;
          else u.fail = (u.fail ?? 0) + 1;
        }
        u.log = [...log, row].slice(-LOG_MAX);
        scheduleFlush();
      }).catch(() => undefined);
    },
    reportError(msg: string): void {
      void (async () => {
        const u = await getUsage();
        u.lastError = { at: now(), msg: msg.slice(0, 200) };
        // Errors can come in bursts (provider down): persist at most once per 10s.
        if (now() - errWriteAt < 10_000) return;
        errWriteAt = now();
        await store.setJSON(USAGE_KEY, u);
      })().catch(() => undefined);
    },
  };
}
export type LocalAiSource = ReturnType<typeof createLocalAiSource>;

// ---------- provider call ----------

export type WorkersAiRun = (model: string, input: Record<string, unknown>) => Promise<unknown>;

/** Error whose message is already a short human reason (shown in /admin and the call log). */
export class AiCallError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new AiCallError(`timeout ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}

const firstString = (...v: unknown[]): string => v.find((x): x is string => typeof x === 'string') ?? '';

/** Pulls the model text out of a Workers AI or OpenAI-style response. '' = no text found. */
function pickText(res: any): { text: string; tin: number; tout: number; cut: boolean } {
  const msg = res?.choices?.[0]?.message;
  const text =
    typeof res?.response === 'string'
      ? res.response
      : res?.response && typeof res.response === 'object'
        ? JSON.stringify(res.response)
        : firstString(msg?.content, res?.choices?.[0]?.text, res?.result?.response, res?.result);
  const u = res?.usage ?? {};
  const fin = res?.choices?.[0]?.finish_reason;
  return { text, tin: Number(u.prompt_tokens) || 0, tout: Number(u.completion_tokens) || 0, cut: fin === 'length' || fin === 'max_tokens' };
}

/** Drops reasoning blocks some models inline in content: closed <think>…</think>, or an unclosed one (cut mid-thought). */
export const stripThink = (t: string): string => t.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').replace(/<think(?:ing)?>[\s\S]*$/i, '').trim();

/** Extra completion budget for OpenAI-compatible endpoints so thinking models can finish; non-thinking models stop early and don't use it. */
export const THINK_HEADROOM = 2048;
/** All the tokens a head's reasoning turn may spend, its answer included. */
const LOW_MAX_TOKENS = 4000;

/** Short reason for an HTTP error from an OpenAI-style endpoint (never echoes the key). */
function httpReason(status: number, body: string): string {
  let detail = '';
  try {
    const j = JSON.parse(body);
    detail = firstString(j?.error?.message, j?.error, j?.message).slice(0, 120);
  } catch {
    // not JSON: the endpoint is probably not an LLM API at all
  }
  const base =
    status === 401 || status === 403
      ? `Key sai hoặc không có quyền (HTTP ${status})`
      : status === 404
        ? `Không có endpoint /chat/completions hoặc model không tồn tại (HTTP 404)`
        : status === 405
          ? 'Endpoint không phải API LLM (HTTP 405)'
          : status === 429
            ? 'Hết hạn mức hoặc bị giới hạn tốc độ (HTTP 429)'
            : status === 530 || status === 502 || status === 503 || status === 504
              ? `Không kết nối được tới endpoint (HTTP ${status})`
              : `HTTP ${status}`;
  return detail ? `${base}: ${detail}` : base;
}

/** Workers AI errors are cryptic codes; keep the code but say what it means. */
function workersReason(err: unknown, model: string): Error {
  if (err instanceof AiCallError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  if (/5007|No such model/i.test(msg)) return new AiCallError(`Model không tồn tại trên Workers AI: ${model}`);
  if (/5018|not allowed|agree|restricted/i.test(msg)) return new AiCallError(`Tài khoản chưa được dùng model này (${msg.slice(0, 80)})`);
  if (/4006|neurons|daily|limit/i.test(msg)) return new AiCallError(`Hết hạn mức Workers AI trong ngày (${msg.slice(0, 80)})`);
  return new AiCallError(msg.slice(0, 160));
}

export interface AiTextResult {
  text: string;
  tin: number;
  tout: number;
  cut?: boolean;
}

export interface AiProbeResult {
  provider: AiSettings['provider'];
  model: string;
  ms: number;
  sample: string;
  tin: number;
  tout: number;
}

/** Fixed, role-free scene used by the admin "Thử" button: the exact chat path a bot uses. */
const PROBE_VIEW: BotAiView = {
  kind: 'chat',
  lang: 'vi',
  round: 1,
  self: { id: 'p1', name: 'An', roleId: 'villager' },
  players: [
    { id: 'p1', name: 'An', alive: true },
    { id: 'p2', name: 'Bình', alive: true },
    { id: 'p3', name: 'Chi', alive: true },
    { id: 'p4', name: 'Dũng', alive: false },
  ],
  chat: [
    { from: 'GM', text: 'Đêm qua Dũng bị sói cắn chết.', sys: true },
    { from: 'Bình', text: 'An ơi, tôi thấy bạn đáng ngờ đấy, sao đêm qua im thế?' },
  ],
  replyTo: { from: 'Bình', text: 'An ơi, tôi thấy bạn đáng ngờ đấy, sao đêm qua im thế?', toMe: true },
};

const CHAT_SHARE = 0.6;
/** Calls of a match's cap held for the two or three lines after it. */
export const AFTER_KEPT = 4;

export function createAiService(o: {
  source: Pick<AiBudgetSource, 'claim' | 'reportError' | 'reportTokens' | 'reportCall'>;
  runWorkersAi?: WorkersAiRun;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Units claimed at a time. 1 where the service lives for one request (Netlify), or the rest of a chunk is lost. */
  chunk?: number;
}) {
  const now = o.now ?? Date.now;
  let cfg: AiSettings | null = null;
  let cfgAt = 0;
  let exhaustedUntil = 0;
  let pendingTokens = { in: 0, out: 0 };
  // One chunk per match ('' = Solo): `claimed` = units the store holds against the match, `left` = not yet spent,
  // `grants` tells "chunk eaten by others in the burst" from "budget gone".
  interface Pool {
    left: number;
    claimed: number;
    grants: number;
    until: number;
    stop?: AiCap;
    /** The match's real ceiling as of the last claim, and whose it is (see AiClaim.cap). */
    cap?: number;
    bound?: AiCap;
  }
  const pools = new Map<string, Pool>();
  const pool = (key: string): Pool => {
    let p = pools.get(key);
    if (!p) {
      if (pools.size > 200) pools.clear();
      pools.set(key, (p = { left: 0, claimed: 0, grants: 0, until: 0 }));
    }
    return p;
  };
  const spent = (key: string) => {
    const p = pools.get(key);
    return p ? p.claimed - p.left : 0;
  };
  /** Until a claim has told otherwise, a match's ceiling is the per-match one. */
  const capOf = (key: string): number => pools.get(key)?.cap ?? cfg?.perMatchLimit ?? 0;
  const inflight = new Map<string, Promise<AiCap | undefined>>();
  const metrics = { calls: 0, ok: 0, failed: 0 };

  /** Claims `want` units for one match (0 = just re-read the settings). Resolves to the limit that granted nothing. */
  function refresh(want: number, who?: AiWho): Promise<AiCap | undefined> {
    const key = who?.key ?? '';
    // A claim must not ride on a settings read in flight: it would come back with nothing and read as "budget gone".
    const flight = `${want > 0 ? 'claim' : 'read'}:${key}:${who?.keep ?? 0}`;
    const flying = inflight.get(flight);
    if (flying) return flying;
    const tokens = pendingTokens;
    pendingTokens = { in: 0, out: 0 };
    const run = o.source
      .claim(want, tokens, who)
      .then((r) => {
        cfg = r.settings;
        cfgAt = now();
        // a refusal says where the ceiling is as much as a grant does
        if (r.cap !== undefined) Object.assign(pool(key), { cap: r.cap, bound: r.bound });
        if (r.granted > 0) {
          const p = pool(key);
          p.left += r.granted;
          p.grants++;
          p.claimed = who?.key && r.used ? r.used.match : p.claimed + r.granted;
        }
        return r.stop;
      })
      .catch((err) => {
        console.warn('ai config refresh failed:', err instanceof Error ? err.message : String(err));
        // Source unreachable (DO RPC failed): behave as AI off for a while rather than blocking the game.
        pendingTokens.in += tokens.in;
        pendingTokens.out += tokens.out;
        cfg = { ...DEFAULT_AI_SETTINGS, enabled: false };
        cfgAt = now();
        return undefined;
      })
      .finally(() => {
        inflight.delete(flight);
      });
    inflight.set(flight, run);
    return run;
  }

  const capped = (cap: AiCap) => ({ why: CAP_REASON[cap], cap });

  /** Settings if a call may go out now; otherwise why not ('off' is silent, a limit is logged as a fallback). */
  async function acquire(mode: 'solo' | 'online', match?: string | AiWho, after = false): Promise<{ c: AiSettings } | { why: string; cap?: AiCap }> {
    const who = typeof match === 'string' ? { key: match } : match;
    const key = who?.key ?? '';
    if (!cfg || now() - cfgAt > CFG_TTL_MS) await refresh(0);
    if (!cfg || !cfg.enabled || !cfg[mode]) return { why: 'off' };
    // the last calls of a match are for the lines after it (a cap under 40, a test's, keeps none)
    const keep = () => (after || cfg!.perMatchLimit < 10 * AFTER_KEPT ? 0 : AFTER_KEPT);
    const full = () => Boolean(who?.key && cfg!.perMatchLimit > 0 && spent(key) >= cfg!.perMatchLimit - keep());
    if (full()) return capped('match');
    if (pool(key).left <= 0) {
      if (now() < exhaustedUntil) return capped('daily');
      const held = pool(key);
      // a refusal remembered for the match says nothing about the calls kept for after it
      if (now() < held.until && !(after && held.stop === 'match')) return capped(held.stop!);
      // A burst of callers shares one in-flight claim (a chunk of CLAIM_CHUNK): the others must claim again,
      // and only a claim that grants nothing means a limit is really reached.
      for (let i = 0; i < 6 && pool(key).left <= 0; i++) {
        const seen = pool(key).grants;
        const stop = await refresh(o.chunk ?? CLAIM_CHUNK, who?.key ? { ...who, keep: keep() } : who);
        if (!cfg || !cfg.enabled || !cfg[mode]) return { why: 'off' };
        const p = pool(key);
        if (p.left <= 0 && p.grants === seen) {
          if (stop && stop !== 'daily') {
            p.stop = stop;
            p.until = now() + 30_000;
            return capped(stop);
          }
          exhaustedUntil = now() + 30_000;
          return capped('daily');
        }
      }
      if (pool(key).left <= 0) return capped('daily');
      // a fresh instance learns what the match has spent only from its first claim
      if (full()) return capped('match');
    }
    pool(key).left--;
    return { c: cfg };
  }

  /** Endpoints that refused `reasoning_effort`: not asked again while this instance lives. */
  const noEffort = new Set<string>();

  async function complete(c: AiSettings, system: string, user: string, maxTokens: number, temperature = 0.7, quick: boolean | 'low' = false): Promise<AiTextResult> {
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    let res: any;
    if (c.provider === 'workers_ai') {
      if (!o.runWorkersAi) throw new AiCallError('Server này không có Workers AI');
      try {
        res = await withTimeout(o.runWorkersAi(c.model, { messages, max_tokens: maxTokens, temperature }), c.timeoutMs);
      } catch (err) {
        throw workersReason(err, c.model);
      }
    } else {
      const f = o.fetchImpl ?? fetch;
      const endpoint = `${c.baseUrl} ${c.model}`;
      const doFetch = async (): Promise<unknown> => {
        const effort = quick && !noEffort.has(endpoint) ? { reasoning_effort: quick === 'low' ? 'low' : 'none' } : {};
        let r: Response;
        try {
          r = await f(`${c.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) },
            body: JSON.stringify({ model: c.model, messages, max_tokens: maxTokens + THINK_HEADROOM, temperature, stream: false, ...effort }),
          });
        } catch {
          throw new AiCallError(`Không kết nối được tới ${new URL(c.baseUrl).host}`);
        }
        if (!r.ok) {
          if (r.status === 400 && 'reasoning_effort' in effort) {
            noEffort.add(endpoint);
            return doFetch();
          }
          throw new AiCallError(httpReason(r.status, await r.text().catch(() => '')));
        }
        const raw = await r.text().catch(() => '');
        // Some gateways (e.g. 9router) ignore stream:false and answer with SSE
        if ((r.headers?.get?.('content-type') ?? '').includes('text/event-stream') || raw.trimStart().startsWith('data:')) {
          throw new AiCallError('Endpoint trả về dạng stream (SSE) dù đã yêu cầu stream:false; endpoint này không hỗ trợ tắt stream');
        }
        try {
          return JSON.parse(raw);
        } catch {
          throw new AiCallError('Endpoint không phải API LLM (phản hồi không phải JSON)');
        }
      };
      res = await withTimeout(doFetch(), c.timeoutMs);
    }
    const out = pickText(res);
    out.text = stripThink(out.text);
    // Count tokens even when the reply is unusable: a thinking model that ran out still cost them
    if (out.tin > 0 || out.tout > 0) {
      if (o.source.reportTokens) o.source.reportTokens({ in: out.tin, out: out.tout });
      else {
        pendingTokens.in += out.tin;
        pendingTokens.out += out.tout;
      }
    }
    if (c.provider === 'openai' && !out.text && out.cut) {
      throw new AiCallError('Model chạy hết max_tokens mà chưa trả chữ nào (thường là model suy luận/reasoning). Chọn model không-reasoning hoặc model nghĩ ngắn hơn.');
    }
    if (c.provider === 'openai' && !out.text) {
      throw new AiCallError('Endpoint không phải API LLM chuẩn OpenAI (thiếu choices[0].message.content)');
    }
    return out;
  }

  // A tiny "key" would shred ordinary words; real keys are long.
  const scrub = (msg: string, key: string) => (key.length >= 6 ? msg.split(key).join('***') : msg);
  const reasonOf = (err: unknown, key: string) => scrub(err instanceof Error ? err.message : String(err), key).slice(0, 160);
  const logCall = (e: AiCallLog) => o.source.reportCall?.(e);
  const noteCap = (mode: AiCallLog['mode'], cap: AiCap, kind?: AiCallLog['kind']) =>
    logCall({ at: now(), mode, kind, cap, ok: false, ms: 0, reason: CAP_REASON[cap] });

  return {
    acquire,
    complete,
    metrics,
    noteCap,
    /**
     * Whether one more answer to a player's chat may cost a call (`answered` = answers this channel already had this
     * round). Answers share `perMatchLimit` with night moves, table talk and votes, so past CHAT_SHARE of it the canned
     * lines answer and the rest stays for the game.
     */
    /** The match's cap and what it has used, for a table that hands its calls out a day at a time. */
    matchUse(match: string | AiWho): { cap: number; spent: number } | undefined {
      const key = typeof match === 'string' ? match : (match.key ?? '');
      return cfg ? { cap: capOf(key), spent: spent(key) } : undefined;
    },
    chatAllowed(match: string | AiWho, answered = 0, share = CHAT_SHARE, reserve = 0): boolean {
      if (!cfg) return true;
      const key = typeof match === 'string' ? match : (match.key ?? '');
      const cap: AiCap | null =
        cfg.chatReplyLimit > 0 && answered >= cfg.chatReplyLimit
          ? 'chat'
          // `reserve`: calls kept back for what ranks above this one for the rest of the match
          : capOf(key) > 0 && spent(key) >= capOf(key) * share - reserve
            ? // the log names the limit that is really short, so the owner raises the right one
              pools.get(key)?.bound === 'net' || pools.get(key)?.bound === 'daily'
              ? pools.get(key)!.bound!
              : 'share'
            : null;
      if (cap) noteCap('online', cap, 'chat');
      return !cap;
    },
    /** Drops the cached config so the next call re-reads it (admin just saved new settings / a new match starts). */
    invalidate(): void {
      cfg = null;
      pools.clear();
      exhaustedUntil = 0;
    },
    /** Sync, cache-only: undefined until the first config load. */
    peek(mode: 'solo' | 'online'): boolean | undefined {
      return cfg ? cfg.enabled && cfg[mode] : undefined;
    },
    /** Kicks a config refresh when the cache is stale. */
    warm(): Promise<void> {
      return !cfg || now() - cfgAt > CFG_TTL_MS ? refresh(0).then(() => undefined) : Promise.resolve();
    },
    /** Records a fallback decided outside decide() (late answer, illegal target, phase moved on). */
    noteFallback(mode: 'solo' | 'online', kind: AiCallLog['kind'], reason: string): void {
      logCall({ at: now(), mode, kind, ok: false, ms: 0, reason });
    },
    /**
     * Admin "Thử": ONE real chat call with the exact settings given (not necessarily saved), through the same
     * prompt builder, transport and JSON parser the bots use. Throws AiCallError with a human reason.
     */
    async probe(c: AiSettings): Promise<AiProbeResult> {
      const t0 = now();
      const cc = { ...c, timeoutMs: Math.max(c.timeoutMs, 10_000) };
      try {
        const p = buildBotAiPrompt(PROBE_VIEW);
        const r = await complete(cc, p.system, p.user, p.maxTokens, p.temperature);
        const d = parseBotAiDecision(PROBE_VIEW, r.text);
        if (!d || d.kind !== 'chat' || !d.vi) {
          throw new AiCallError(`Model trả lời không đúng JSON bot cần: "${r.text.replace(/\s+/g, ' ').slice(0, 80)}"`);
        }
        return { provider: c.provider, model: c.model, ms: now() - t0, sample: d.vi, tin: r.tin, tout: r.tout };
      } catch (err) {
        throw new AiCallError(reasonOf(err, c.apiKey));
      }
    },
    /** One bot decision: null on any failure / illegal output / no budget (caller uses rule-based fallback). */
    async decide(view: BotAiView, mode: 'solo' | 'online', match?: string | AiWho, /** false: the model could not be had (a match's own budget running out is not that). */ heard?: (up: boolean) => void): Promise<BotAiDecision | null> {
      // Nobody to target (e.g. the Seer has checked everyone alive): skip the call, no budget spent; the caller's rule-based fallback handles it.
      if (!hasNightChoice(view)) return null;
      const got = await acquire(mode, match, Boolean(view.after));
      if ('why' in got) {
        if (got.cap) noteCap(mode, got.cap, view.kind);
        if (got.cap && (mode === 'solo' || got.cap === 'daily')) heard?.(false);
        return null;
      }
      metrics.calls++;
      const t0 = now();
      try {
        const p = buildBotAiPrompt(view);
        // a bot's own head reads a long prompt: it is waited for longer than a scripted line, whatever /admin says,
        // and one that reasons longer still and with more room (2 in 30 spent 2,748 tokens without an answer)
        const head = isBrainTurn(view) || isGhostTurn(view) || (view.kind === 'chat' && Boolean(view.after) && brainOn());
        const reasons = head && p.quick === 'low';
        const c = head ? { ...got.c, timeoutMs: Math.max(got.c.timeoutMs, reasons ? LOW_WAIT_MS : 12_000) } : got.c;
        const r = await complete(c, p.system, p.user, reasons ? LOW_MAX_TOKENS - THINK_HEADROOM : p.maxTokens, p.temperature, p.quick).catch((err) => {
          // a private turn can spend its whole budget reasoning and say nothing: once more without
          // (ponytail: that second request is not counted against the limits)
          if (view.kind !== 'think' || !/max_tokens/.test(err instanceof Error ? err.message : '')) throw err;
          return complete(c, p.system, p.user, p.maxTokens, p.temperature, true);
        });
        const d = parseBotAiDecision(view, r.text);
        if (!d) throw new AiCallError('invalid model output');
        metrics.ok++;
        logCall({ at: now(), mode, kind: view.kind, ok: true, ms: now() - t0 });
        heard?.(true);
        return d;
      } catch (err) {
        metrics.failed++;
        const msg = reasonOf(err, got.c.apiKey);
        heard?.(/invalid model output|max_tokens/.test(msg));
        o.source.reportError(msg);
        logCall({ at: now(), mode, kind: view.kind, ok: false, ms: now() - t0, reason: msg });
        return null;
      }
    },
  };
}
export type AiService = ReturnType<typeof createAiService>;
