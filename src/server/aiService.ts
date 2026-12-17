// Server-side LLM access for bots: settings, budget (daily / per match), provider calls with timeout.
// The API key lives only in this module's settings object and never leaves the server (see adminApi toPublic).
import { buildBotAiPrompt, parseBotAiDecision, type BotAiDecision, type BotAiView } from '../game/botAi.ts';
import type { StateStore } from './stateStore.ts';

export const DEFAULT_WORKERS_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';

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
  /** Online only: max calls per room (server-trusted key); 0 = unlimited. */
  perMatchLimit: number;
}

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
};

export interface AiUsage {
  day: string;
  count: number;
  tokIn: number;
  tokOut: number;
  lastError?: { at: number; msg: string };
}

const SETTINGS_KEY = 'admin/ai';
const USAGE_KEY = 'admin/ai_usage';
const SETTINGS_TTL_MS = 10_000;
const CFG_TTL_MS = 30_000;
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
  if (typeof patch.model === 'string') next.model = patch.model.trim().slice(0, 120);
  if (typeof patch.baseUrl === 'string') next.baseUrl = patch.baseUrl.trim().replace(/\/+$/, '').slice(0, 300);
  if (typeof patch.apiKey === 'string') next.apiKey = patch.apiKey.trim().slice(0, 300);
  if (patch.timeoutMs !== undefined) next.timeoutMs = intIn(patch.timeoutMs, 1000, 15000, prev.timeoutMs);
  if (patch.dailyLimit !== undefined) next.dailyLimit = intIn(patch.dailyLimit, 0, 100000, prev.dailyLimit);
  if (patch.perMatchLimit !== undefined) next.perMatchLimit = intIn(patch.perMatchLimit, 0, 10000, prev.perMatchLimit);
  if (!next.model) next.model = next.provider === 'workers_ai' ? DEFAULT_WORKERS_AI_MODEL : '';
  if (next.provider === 'openai') {
    if (!isSafeBaseUrl(next.baseUrl)) return 'baseUrl';
    if (!next.model) return 'model';
  }
  return next;
}

// ---------- budget source ----------

export interface AiClaim {
  settings: AiSettings;
  granted: number;
}
export interface AiBudgetSource {
  claim(want: number, tokens: { in: number; out: number }): Promise<AiClaim>;
  reportError(msg: string): void;
  /** Optional immediate token flush (used by per-room DOs so tokens survive hibernation). */
  reportTokens?: (tokens: { in: number; out: number }) => void;
}

/** Settings + usage straight from a StateStore (Hub DO, Express, Netlify). One store write per claim. */
export function createLocalAiSource(store: StateStore, now: () => number = Date.now) {
  let settings: AiSettings | null = null;
  let settingsAt = 0;
  let usage: AiUsage | null = null;
  let errWriteAt = 0;

  async function getSettings(): Promise<AiSettings> {
    if (settings && now() - settingsAt < SETTINGS_TTL_MS) return settings;
    const raw = await store.getJSON<Partial<AiSettings>>(SETTINGS_KEY);
    settings = { ...DEFAULT_AI_SETTINGS, ...(raw ?? {}) };
    settingsAt = now();
    return settings;
  }
  async function getUsage(): Promise<AiUsage> {
    const day = utcDay(now());
    if (!usage) usage = (await store.getJSON<AiUsage>(USAGE_KEY)) ?? { day, count: 0, tokIn: 0, tokOut: 0 };
    if (usage.day !== day) usage = { day, count: 0, tokIn: 0, tokOut: 0, lastError: usage.lastError };
    return usage;
  }
  return {
    getSettings,
    getUsage,
    async saveSettings(s: AiSettings): Promise<void> {
      await store.setJSON(SETTINGS_KEY, s);
      settings = s;
      settingsAt = now();
    },
    async claim(want: number, tokens: { in: number; out: number }): Promise<AiClaim> {
      const s = await getSettings();
      const u = await getUsage();
      const granted = s.enabled ? Math.max(0, Math.min(want, s.dailyLimit - u.count)) : 0;
      u.count += granted;
      u.tokIn += tokens.in;
      u.tokOut += tokens.out;
      if (granted > 0 || tokens.in > 0 || tokens.out > 0) await store.setJSON(USAGE_KEY, u);
      return { settings: s, granted };
    },
    /** Counts one out-of-budget call (admin connection test). */
    async countCall(tokens: { in: number; out: number }): Promise<void> {
      const u = await getUsage();
      u.count += 1;
      u.tokIn += tokens.in;
      u.tokOut += tokens.out;
      await store.setJSON(USAGE_KEY, u);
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

export class AiCallError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new AiCallError(`timeout ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}

function pickText(res: any): { text: string; tin: number; tout: number } {
  const text =
    typeof res?.response === 'string'
      ? res.response
      : res?.response && typeof res.response === 'object'
        ? JSON.stringify(res.response)
        : typeof res?.choices?.[0]?.message?.content === 'string'
          ? res.choices[0].message.content
          : typeof res?.result === 'string'
            ? res.result
            : '';
  const u = res?.usage ?? {};
  return { text, tin: Number(u.prompt_tokens) || 0, tout: Number(u.completion_tokens) || 0 };
}

export interface AiTextResult {
  text: string;
  tin: number;
  tout: number;
}

export function createAiService(o: {
  source: Pick<AiBudgetSource, 'claim' | 'reportError' | 'reportTokens'>;
  runWorkersAi?: WorkersAiRun;
  fetchImpl?: typeof fetch;
  now?: () => number;
}) {
  const now = o.now ?? Date.now;
  let cfg: AiSettings | null = null;
  let cfgAt = 0;
  let left = 0;
  let exhaustedUntil = 0;
  let pendingTokens = { in: 0, out: 0 };
  let inflight: Promise<void> | null = null;
  const perMatch = new Map<string, number>();
  const metrics = { calls: 0, ok: 0, failed: 0 };

  function refresh(want: number): Promise<void> {
    if (inflight) return inflight;
    const tokens = pendingTokens;
    pendingTokens = { in: 0, out: 0 };
    inflight = o.source
      .claim(want, tokens)
      .then((r) => {
        cfg = r.settings;
        cfgAt = now();
        left += r.granted;
      })
      .catch((err) => {
        console.warn('ai config refresh failed:', err instanceof Error ? err.message : String(err));
        // Source unreachable (DO RPC failed): behave as AI off for a while rather than blocking the game.
        pendingTokens.in += tokens.in;
        pendingTokens.out += tokens.out;
        cfg = { ...DEFAULT_AI_SETTINGS, enabled: false };
        cfgAt = now();
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  async function acquire(mode: 'solo' | 'online', matchKey?: string): Promise<AiSettings | null> {
    if (!cfg || now() - cfgAt > CFG_TTL_MS) await refresh(0);
    if (!cfg || !cfg.enabled || !cfg[mode]) return null;
    if (matchKey && cfg.perMatchLimit > 0 && (perMatch.get(matchKey) ?? 0) >= cfg.perMatchLimit) return null;
    if (left <= 0) {
      if (now() < exhaustedUntil) return null;
      await refresh(CLAIM_CHUNK);
      if (!cfg || left <= 0) {
        exhaustedUntil = now() + 30_000;
        return null;
      }
    }
    left--;
    if (matchKey) {
      if (perMatch.size > 200) perMatch.clear();
      perMatch.set(matchKey, (perMatch.get(matchKey) ?? 0) + 1);
    }
    return cfg;
  }

  async function complete(c: AiSettings, system: string, user: string, maxTokens: number, temperature = 0.7): Promise<AiTextResult> {
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    let res: any;
    if (c.provider === 'workers_ai') {
      if (!o.runWorkersAi) throw new AiCallError('Workers AI binding missing');
      res = await withTimeout(o.runWorkersAi(c.model, { messages, max_tokens: maxTokens, temperature }), c.timeoutMs);
    } else {
      const f = o.fetchImpl ?? fetch;
      const doFetch = async () => {
        const r = await f(`${c.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) },
          body: JSON.stringify({ model: c.model, messages, max_tokens: maxTokens, temperature }),
        });
        if (!r.ok) throw new AiCallError(`HTTP ${r.status}`);
        return r.json();
      };
      res = await withTimeout(doFetch(), c.timeoutMs);
    }
    const out = pickText(res);
    if (out.tin > 0 || out.tout > 0) {
      if (o.source.reportTokens) o.source.reportTokens({ in: out.tin, out: out.tout });
      else {
        pendingTokens.in += out.tin;
        pendingTokens.out += out.tout;
      }
    }
    return out;
  }

  const scrub = (msg: string, key: string) => (key ? msg.split(key).join('***') : msg);

  return {
    acquire,
    complete,
    metrics,
    /** Drops the cached config so the next call re-reads it (admin just saved new settings). */
    invalidate(): void {
      cfg = null;
      left = 0;
      exhaustedUntil = 0;
    },
    /** Sync, cache-only: undefined until the first config load. */
    peek(mode: 'solo' | 'online'): boolean | undefined {
      return cfg ? cfg.enabled && cfg[mode] : undefined;
    },
    /** Kicks a config refresh when the cache is stale (disabled configs are re-read less often). */
    warm(): Promise<void> {
      return !cfg || now() - cfgAt > (cfg.enabled ? CFG_TTL_MS : CFG_TTL_MS * 4) ? refresh(0) : Promise.resolve();
    },
    /** One bot decision: null on any failure / illegal output / no budget (caller uses rule-based fallback). */
    async decide(view: BotAiView, mode: 'solo' | 'online', matchKey?: string): Promise<BotAiDecision | null> {
      const c = await acquire(mode, matchKey);
      if (!c) return null;
      metrics.calls++;
      try {
        const p = buildBotAiPrompt(view);
        const r = await complete(c, p.system, p.user, p.maxTokens, p.temperature);
        const d = parseBotAiDecision(view, r.text);
        if (!d) throw new AiCallError('invalid model output');
        metrics.ok++;
        return d;
      } catch (err) {
        metrics.failed++;
        o.source.reportError(scrub(err instanceof Error ? err.message : String(err), c.apiKey));
        return null;
      }
    },
  };
}
export type AiService = ReturnType<typeof createAiService>;
