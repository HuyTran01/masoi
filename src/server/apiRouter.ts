import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { StateStore } from './stateStore.ts';
import {
  ACCOUNT_SCHEMA_VERSION,
  applyOnlineMatchEloUpdates,
  createDefaultAccountStats,
  type DatabaseAccountRecord,
  extractBearerToken,
  hashPasswordAsync,
  loadAccountsFromStore,
  mutateAccountsLocked,
  needsPasswordRehash,
  queryPublicAccounts,
  resolveClusterSessionSecret,
  sanitizeAvatarConfig,
  sanitizeCustomFields,
  sanitizePreferences,
  signSessionToken,
  toPublicAccount,
  verifyPasswordAsync,
  verifySessionToken,
} from './auth.ts';
import {
  type HostChangeInfo,
  normalizeRoomCode,
  safeClientChatId,
  type OpenRoomSummary,
  type RealtimeChatMessage,
  type RealtimePlayerPose,
  type RealtimePropEvent,
  RealtimeRoomManager,
  type StoredOnlineRoomSnapshot,
} from './realtimeRooms.ts';
import {
  getSocialOverview,
  isValidSocialUserId,
  listMatchHistoryForUser,
  PresenceTracker,
  recordMatchHistory,
  removeFriend,
  respondToFriendRequest,
  searchSocialPlayers,
  sendFriendRequest,
} from './socialStore.ts';
import {
  GMRoomManager,
  type GMRoomSummary,
  type StoredGMRoomSnapshot,
} from './gmRooms.ts';
import type {
  EloUpdateEntry,
  OnlineNightActionPayload,
  OnlineNightActionType,
} from './onlineMatchEngine.ts';

export interface ApiRouterHooks {
  onRoomMutated?: (
    code: string,
    kind: 'state' | 'match_started' | 'kicked' | 'chat' | 'prop' | 'votes' | 'deleted',
    extra?: {
      kickedId?: string;
      message?: RealtimeChatMessage;
      propEvent?: RealtimePropEvent;
      votes?: Record<string, string>;
      hostChanged?: HostChangeInfo;
      closedReason?: string;
    }
  ) => void;
  onRoomPose?: (code: string, pose: RealtimePlayerPose) => void;
  onGMRoomMutated?: (code: string) => void;
  onSocialEvent?: (targetUserIds: string[], payload: Record<string, unknown>) => void;
}

export interface ApiRouterOptions {
  store: StateStore;
  isNetlify: boolean;
  /**
   * When true (Netlify serverless), rooms and GM rooms are loaded/persisted per request
   * in `store` with concurrent per-player vote & night-action shard merging.
   * When false (local Node server.ts), uses the shared in-memory `roomManager` & `gmRoomManager`.
   */
  persistRooms: boolean;
  roomManager?: RealtimeRoomManager;
  gmRoomManager?: GMRoomManager;
  presenceTracker?: PresenceTracker;
  rateState?: ReturnType<typeof createApiRateState>;
  hooks?: ApiRouterHooks;
  withRoomLock?: <T>(code: string, fn: () => Promise<T> | T) => Promise<T>;
  disableRateLimits?: boolean;
}

interface VoteShard {
  matchId: number;
  round: number;
  voterId: string;
  targetId: string;
  updatedAt: number;
}

interface NightActionShard {
  matchId: number;
  round: number;
  stepIndex: number;
  userId: string;
  picks: OnlineNightActionPayload[];
  confirmed: boolean;
  updatedAt: number;
}

const VALID_PROP_TYPES = new Set<RealtimePropEvent['propType']>(['tomato', 'rose', 'egg', 'water']);
const VALID_NIGHT_ACTIONS = new Set<OnlineNightActionType>([
  'wolf_bite',
  'wolf_second_bite',
  'guard',
  'hunter_mark',
  'seer_inspect',
  'witch_heal',
  'witch_poison',
  'cupid_link',
  'doppelganger_pick',
  'confirm_done',
]);

const MAX_BODY_BYTES = 100 * 1024;
const AUTH_RATE_WINDOW_MS = 60_000;
const AUTH_RATE_LIMIT = 30;
const AI_CHAT_RATE_WINDOW_MS = 60_000;
const AI_CHAT_RATE_LIMIT = 25;
const AI_CHAT_TIMEOUT_MS = 2500;
const ROOM_CREATE_RATE_WINDOW_MS = 60_000;
const ROOM_CREATE_RATE_LIMIT = 25;
const CHAT_RATE_WINDOW_MS = 10_000;
const CHAT_RATE_LIMIT = 15;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;

let cachedGeminiKey = '';
let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedGeminiClient;
}

function sanitizeAiChatLine(raw: string): string {
  return String(raw || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/[*_`~]/g, '')
    .replace(/^["'“”«»]+|["'“”«»]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function readHeader(req: Request, name: string): string | undefined {
  const val = req.headers.get(name);
  return val && val.trim() ? val.trim() : undefined;
}

async function parseJsonBody(
  req: Request
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, 'utf-8') > MAX_BODY_BYTES) {
      return { ok: false, status: 413, error: 'Payload quá lớn (tối đa 100KB).' };
    }
    if (!raw.trim()) return { ok: true, body: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'JSON body phải là một object.' };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'Dữ liệu JSON không hợp lệ.' };
  }
}

type RateBucketMap = Map<string, { count: number; resetAt: number }>;

/** Rate-limit tables. Serverless hosts (Netlify) keep one at module scope so warm invocations share limits. */
export function createApiRateState() {
  return {
    authRateMap: new Map() as RateBucketMap,
    aiChatRateMap: new Map() as RateBucketMap,
    roomCreateRateMap: new Map() as RateBucketMap,
    chatRateMap: new Map() as RateBucketMap,
    socialRateMap: new Map() as RateBucketMap,
  };
}

export function createApiRouter(options: ApiRouterOptions) {
  const { store, isNetlify, persistRooms, hooks, withRoomLock, disableRateLimits } = options;
  const sharedRoomManager = options.roomManager ?? new RealtimeRoomManager();
  const sharedGMManager = options.gmRoomManager ?? new GMRoomManager();
  const presenceTracker = options.presenceTracker ?? new PresenceTracker();
  const { authRateMap, aiChatRateMap, roomCreateRateMap, chatRateMap, socialRateMap } =
    options.rateState ?? createApiRateState();

  async function verifyActorUserId(
    req: Request,
    rawUserId: string
  ): Promise<{ ok: true; userId: string } | { ok: false; status: number; error: string }> {
    const cleanId = String(rawUserId || '').trim().slice(0, 80);
    if (!isValidSocialUserId(cleanId)) {
      return { ok: false, status: 400, error: 'Mã người chơi không hợp lệ.' };
    }
    if (cleanId.startsWith('acc_')) {
      const token = extractBearerToken(readHeader(req, 'authorization'));
      if (!token) {
        return { ok: false, status: 401, error: 'Cần xác thực tài khoản để thực hiện thao tác này.' };
      }
      const secret = await resolveClusterSessionSecret(store);
      const session = verifySessionToken(token, secret);
      if (!session || session.userId !== cleanId) {
        return { ok: false, status: 401, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' };
      }
    }
    return { ok: true, userId: cleanId };
  }

  const runWithRoomLock = async <T>(code: string, fn: () => Promise<T> | T): Promise<T> => {
    if (withRoomLock) return withRoomLock(code, fn);
    if (!(isNetlify && persistRooms)) return await fn();
    // Cross-instance lock on Netlify: load -> change -> save of one room must not interleave.
    // shortcut: spin-lock with 8s TTL on a Blob key, replace with ETag compare-and-swap if contention grows.
    const key = `locks/${code}`;
    const token = crypto.randomUUID();
    const deadline = Date.now() + 6000;
    for (;;) {
      const held = await store.getJSON<{ until: number; token?: string }>(key);
      if (held && held.until > Date.now()) {
        if (Date.now() > deadline) {
          throw Object.assign(new Error('Phòng đang bận, vui lòng thử lại.'), {
            code: 'ROOM_BUSY',
          });
        }
        await new Promise((r) => setTimeout(r, 40 + Math.random() * 60));
        continue;
      }
      if (held) await store.delete(key);
      if (await store.setJSONIfNew(key, { until: Date.now() + 8000, token })) break;
    }
    try {
      return await fn();
    } finally {
      const cur = await store.getJSON<{ until?: number; token?: string }>(key);
      if (cur?.token === token) {
        await store.delete(key);
      }
    }
  };

  const runLockedRoute = async (lockKey: string, fn: () => Promise<Response>): Promise<Response> => {
    try {
      return await runWithRoomLock(lockKey, fn);
    } catch (err) {
      if ((err as { code?: string })?.code === 'ROOM_BUSY') {
        return jsonResponse({ ok: false, code: 'ROOM_BUSY', error: (err as Error).message }, 503);
      }
      throw err;
    }
  };

  function checkRateBucket(
    bucket: Map<string, { count: number; resetAt: number }>,
    key: string,
    limit: number,
    windowMs: number
  ): boolean {
    const now = Date.now();
    if (bucket.size > 1000) {
      for (const [k, v] of bucket.entries()) {
        if (now >= v.resetAt) bucket.delete(k);
      }
    }
    const normalized = key || 'unknown';
    const entry = bucket.get(normalized);
    if (!entry || now >= entry.resetAt) {
      bucket.set(normalized, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  }

  function checkAuthRateLimit(ip: string): Response | null {
    if (!checkRateBucket(authRateMap, ip, AUTH_RATE_LIMIT, AUTH_RATE_WINDOW_MS)) {
      return jsonResponse(
        {
          ok: false,
          code: 'RATE_LIMITED',
          error: 'Quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 1 phút.',
        },
        429
      );
    }
    return null;
  }

  // ---- Persistent Room Helpers (Blobs / Store in serverless mode, shared manager in Node mode) ----

  function roomStateKey(code: string): string {
    return `rooms/${code}/state`;
  }

  function roomVoteShardKey(code: string, userId: string): string {
    return `rooms/${code}/votes/${userId}`;
  }

  function roomNightShardKey(code: string, round: number, stepIdx: number, userId: string): string {
    return `rooms/${code}/night/${round}_${stepIdx}_${userId}`;
  }

  function gmRoomKey(code: string): string {
    return `gm_rooms/${code}`;
  }

  async function deleteKeysByPrefix(prefix: string): Promise<void> {
    try {
      const keys = await store.listKeys(prefix);
      await Promise.all(keys.map((k) => store.delete(k)));
    } catch {
      // best-effort cleanup of stale shard keys
    }
  }

  async function loadOnlineRoomManager(code: string): Promise<{
    mgr: RealtimeRoomManager;
    existed: boolean;
    shardsMerged: boolean;
  }> {
    if (!persistRooms) {
      return {
        mgr: sharedRoomManager,
        existed: Boolean(sharedRoomManager.getRoom(code)),
        shardsMerged: false,
      };
    }

    const mgr = new RealtimeRoomManager();
    const snapshot = await store.getJSON<StoredOnlineRoomSnapshot>(roomStateKey(code));
    if (!snapshot) {
      return { mgr, existed: false, shardsMerged: false };
    }
    if (Date.now() - snapshot.room.updatedAt > IDLE_ROOM_TTL_MS) {
      await deleteKeysByPrefix(`rooms/${code}/`);
      return { mgr, existed: false, shardsMerged: false };
    }

    mgr.importSnapshot(snapshot);
    let shardsMerged = false;
    const match = mgr.getMatchState(code);

    if (match && match.phase === 'day_voting') {
      const voteKeys = await store.listKeys(`rooms/${code}/votes/`);
      if (voteKeys.length > 0) {
        const shards = await Promise.all(voteKeys.map((k) => store.getJSON<VoteShard>(k)));
        for (const shard of shards) {
          if (!shard) continue;
          if (shard.matchId !== match.matchId || shard.round !== match.round) continue;
          const currentVote = mgr.getRoom(code)?.votes[shard.voterId] ?? '';
          if (currentVote !== shard.targetId) {
            const res = mgr.castVote(code, shard.voterId, shard.targetId);
            if (res.ok) shardsMerged = true;
          }
        }
      }
    } else if (match && match.phase === 'night') {
      const prefix = `rooms/${code}/night/${match.round}_${match.nightStepIndex}_`;
      const nightKeys = await store.listKeys(prefix);
      if (nightKeys.length > 0) {
        const shards = (
          await Promise.all(nightKeys.map((k) => store.getJSON<NightActionShard>(k)))
        )
          .filter((s): s is NightActionShard => Boolean(s))
          .sort((a, b) => a.updatedAt - b.updatedAt);

        const beforeMatchJson = JSON.stringify(mgr.getMatchState(code));
        const targetRound = match.round;
        const targetStep = match.nightStepIndex;
        for (const shard of shards) {
          if (
            shard.matchId !== match.matchId ||
            shard.round !== targetRound ||
            shard.stepIndex !== targetStep
          ) {
            continue;
          }
          for (const pick of shard.picks) {
            if (
              pick.actionType === 'seer_inspect' &&
              match.seerInspectionsByPlayer[shard.userId]?.round === targetRound
            ) {
              continue;
            }
            mgr.submitNightAction(code, shard.userId, pick, shard.updatedAt);
          }
        }

        // Apply confirmations after all picks are merged
        for (const shard of shards) {
          const liveMatch = mgr.getMatchState(code);
          if (
            !liveMatch ||
            liveMatch.phase !== 'night' ||
            liveMatch.round !== targetRound ||
            liveMatch.nightStepIndex !== targetStep
          ) {
            break;
          }
          if (shard.confirmed && !liveMatch.stepConfirmedBy[shard.userId]) {
            mgr.submitNightAction(
              code,
              shard.userId,
              { actionType: 'confirm_done' },
              shard.updatedAt
            );
          }
        }

        if (JSON.stringify(mgr.getMatchState(code)) !== beforeMatchJson) {
          shardsMerged = true;
        }
      }
    }

    return { mgr, existed: true, shardsMerged };
  }

  async function saveOnlineRoomManager(
    mgr: RealtimeRoomManager,
    code: string,
    options?: { clearVoteShards?: boolean; clearNightShards?: boolean; eloUpdates?: EloUpdateEntry[] }
  ): Promise<void> {
    const match = mgr.getMatchState(code);
    let pendingElo: EloUpdateEntry[] | undefined = options?.eloUpdates;
    if (match && match.phase === 'game_over' && !match.eloApplied) {
      match.eloApplied = true;
      if (!pendingElo && match.eloDeltasByPlayer) {
        pendingElo = match.players
          .filter((p) => !p.isBot)
          .map((p) => ({
            userId: p.id,
            delta: match.eloDeltasByPlayer?.[p.id] ?? 0,
            won: (match.eloDeltasByPlayer?.[p.id] ?? 0) > 0,
          }));
      }
    } else if (match?.eloApplied) {
      pendingElo = undefined;
    }

    if (persistRooms) {
      const snapshot = mgr.exportSnapshot(code);
      if (!snapshot) {
        await deleteKeysByPrefix(`rooms/${code}/`);
      } else {
        await store.setJSON(roomStateKey(code), snapshot);
        if (options?.clearVoteShards) {
          await deleteKeysByPrefix(`rooms/${code}/votes/`);
        }
        if (options?.clearNightShards) {
          await deleteKeysByPrefix(`rooms/${code}/night/`);
        }
      }
    }

    if (pendingElo && pendingElo.length > 0) {
      await applyOnlineMatchEloUpdates(store, pendingElo);
    }
  }

  async function loadGMRoomManager(code: string): Promise<{ mgr: GMRoomManager; existed: boolean }> {
    if (!persistRooms) {
      return {
        mgr: sharedGMManager,
        existed: Boolean(sharedGMManager.getHostState(code)),
      };
    }
    const mgr = new GMRoomManager();
    const snapshot = await store.getJSON<StoredGMRoomSnapshot>(gmRoomKey(code));
    if (!snapshot) return { mgr, existed: false };
    if (Date.now() - snapshot.room.updatedAt > IDLE_ROOM_TTL_MS) {
      await store.delete(gmRoomKey(code));
      return { mgr, existed: false };
    }
    mgr.importSnapshot(snapshot);
    return { mgr, existed: true };
  }

  async function saveGMRoomManager(mgr: GMRoomManager, code: string): Promise<void> {
    if (!persistRooms) return;
    const snapshot = mgr.exportSnapshot(code);
    if (!snapshot) {
      await store.delete(gmRoomKey(code));
    } else {
      await store.setJSON(gmRoomKey(code), snapshot);
    }
  }

  async function listOnlineRoomSummaries(): Promise<OpenRoomSummary[]> {
    if (!persistRooms) return sharedRoomManager.listOpenRooms();
    const keys = (await store.listKeys('rooms/')).filter((k) => k.endsWith('/state'));
    const now = Date.now();
    const snapshots = await Promise.all(
      keys.map((k) => store.getJSON<StoredOnlineRoomSnapshot>(k))
    );
    const summaries: OpenRoomSummary[] = [];
    for (const snap of snapshots) {
      if (!snap || now - snap.room.updatedAt > IDLE_ROOM_TTL_MS) continue;
      const host =
        snap.room.participants.find((p) => p.id === snap.room.hostId) || snap.room.participants[0];
      summaries.push({
        code: snap.room.code,
        hostName: host?.name || 'Host',
        playerCount: snap.room.participants.length,
        humanCount: snap.room.participants.filter((p) => !p.isBot).length,
        villageSize: snap.room.villageSize,
        status: snap.room.status,
        updatedAt: snap.room.updatedAt,
      });
    }
    return summaries.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 24);
  }

  async function listGMRoomSummaries(): Promise<GMRoomSummary[]> {
    if (!persistRooms) return sharedGMManager.listRooms();
    const keys = await store.listKeys('gm_rooms/');
    const now = Date.now();
    const snapshots = await Promise.all(keys.map((k) => store.getJSON<StoredGMRoomSnapshot>(k)));
    const summaries: GMRoomSummary[] = [];
    for (const snap of snapshots) {
      if (!snap || now - snap.room.updatedAt > IDLE_ROOM_TTL_MS) continue;
      summaries.push({
        code: snap.room.code,
        matchId: snap.room.matchId,
        deckMode: snap.room.deckMode,
        status: snap.room.status,
        playerCount: snap.room.seats.length,
        claimedCount: snap.room.seats.filter((s) => Boolean(s.claimedByUserId)).length,
        updatedAt: snap.room.updatedAt,
      });
    }
    return summaries.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
  }

  // ---- Main Web Standard Request Handler ----

  async function handleRequest(
    req: Request,
    meta?: { clientIp?: string; now?: number }
  ): Promise<Response> {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();
    const clientIp =
      meta?.clientIp ||
      readHeader(req, 'x-nf-client-connection-ip') ||
      (isNetlify || process.env.TRUST_PROXY === '1'
        ? readHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim()
        : undefined) ||
      'unknown';
    const now = meta?.now ?? Date.now();

    // 1. Health
    if (method === 'GET' && pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        runtime: isNetlify ? 'netlify' : 'node',
        wsSupported: !isNetlify,
      });
    }

    // 2. Accounts API
    if (method === 'GET' && pathname === '/api/accounts/list') {
      const q = url.searchParams.get('q') || undefined;
      const rawRegion = url.searchParams.get('region');
      const region =
        rawRegion === 'VN' || rawRegion === 'SEA' || rawRegion === 'GLOBAL' ? rawRegion : undefined;
      const rawSort = url.searchParams.get('sort');
      const sort = rawSort === 'wins' || rawSort === 'recent' ? rawSort : 'elo';
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 100;
      const offset = url.searchParams.has('offset') ? Number(url.searchParams.get('offset')) : 0;
      const result = await queryPublicAccounts(store, {
        q,
        region,
        sort,
        limit: Number.isFinite(limit) ? limit : 100,
        offset: Number.isFinite(offset) ? offset : 0,
      });
      return jsonResponse({ ok: true, ...result });
    }

    if (method === 'GET' && pathname === '/api/accounts/me') {
      const secret = await resolveClusterSessionSecret(store);
      const token = extractBearerToken(readHeader(req, 'authorization'));
      const session = token ? verifySessionToken(token, secret) : null;
      if (!session) {
        return jsonResponse(
          {
            ok: false,
            code: 'UNAUTHORIZED',
            error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
          },
          401
        );
      }
      const accounts = await loadAccountsFromStore(store);
      const found = accounts.find((a) => a.username.toLowerCase() === session.username);
      if (!found) {
        return jsonResponse(
          { ok: false, code: 'ACCOUNT_NOT_FOUND', error: 'Tài khoản không tồn tại.' },
          404
        );
      }
      return jsonResponse({ ok: true, account: toPublicAccount(found) });
    }

    if (method === 'POST' && pathname === '/api/accounts/register') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);

      const body = parsed.body;
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim();
      const avatar = String(body.avatar || '🐺').trim().slice(0, 16) || '🐺';
      const region: 'VN' | 'SEA' | 'GLOBAL' =
        body.region === 'SEA' ? 'SEA' : body.region === 'GLOBAL' ? 'GLOBAL' : 'VN';

      if (rawUsername.length < 3 || rawUsername.length > 32 || !/^[a-z0-9_.\-@]+$/.test(rawUsername)) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_USERNAME',
            error: 'Tên đăng nhập phải từ 3–32 ký tự (chữ cái, số, _, ., - hoặc @).',
          },
          400
        );
      }
      if (password.length < 6) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_PASSWORD',
            error: 'Mật khẩu phải có tối thiểu 6 ký tự.',
          },
          400
        );
      }
      if (displayName.length < 2 || displayName.length > 40) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_DISPLAY_NAME',
            error: 'Tên hiển thị trong Làng 3D phải từ 2–40 ký tự.',
          },
          400
        );
      }

      const passwordHash = await hashPasswordAsync(password);
      const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 160) : '';
      const avatarConfig = sanitizeAvatarConfig(body.avatarConfig);
      const preferences = sanitizePreferences(body.preferences);
      const customFields = sanitizeCustomFields(body.customFields);

      const created = await mutateAccountsLocked(store, async (accounts) => {
        if (accounts.some((a) => a.username.toLowerCase() === rawUsername)) {
          return { result: null as DatabaseAccountRecord | null };
        }
        const newAccount: DatabaseAccountRecord = {
          id: `acc_${rawUsername.replace(/[^a-z0-9]/g, '')}_${now.toString(36)}`,
          username: rawUsername,
          passwordHash,
          displayName,
          avatar,
          region,
          elo: 1620,
          matchesPlayed: 0,
          wins: 0,
          schemaVersion: ACCOUNT_SCHEMA_VERSION,
          bio,
          avatarConfig,
          stats: createDefaultAccountStats(),
          preferences,
          customFields,
          lastSeenAt: now,
          createdAt: now,
          updatedAt: now,
        };
        return { accounts: [newAccount, ...accounts], result: newAccount };
      });

      if (!created) {
        return jsonResponse(
          {
            ok: false,
            code: 'USERNAME_TAKEN',
            error: 'Tên tài khoản này đã tồn tại! Vui lòng chọn tên khác hoặc chuyển sang Đăng Nhập.',
          },
          409
        );
      }

      const secret = await resolveClusterSessionSecret(store);
      const token = signSessionToken({ userId: created.id, username: created.username }, secret);
      return jsonResponse({ ok: true, token, account: toPublicAccount(created) });
    }

    if (method === 'POST' && pathname === '/api/accounts/login') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);

      const body = parsed.body;
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!rawUsername || !password) {
        return jsonResponse(
          {
            ok: false,
            code: 'MISSING_CREDENTIALS',
            error: 'Vui lòng nhập đầy đủ Tên tài khoản và Mật khẩu.',
          },
          400
        );
      }

      const loginResult = await mutateAccountsLocked(store, async (accounts) => {
        const foundIdx = accounts.findIndex((a) => a.username.toLowerCase() === rawUsername);
        if (foundIdx === -1) return { result: null as DatabaseAccountRecord | null };
        const account = accounts[foundIdx];
        if (!(await verifyPasswordAsync(password, account.passwordHash))) {
          return { result: null as DatabaseAccountRecord | null };
        }
        if (needsPasswordRehash(account.passwordHash)) {
          account.passwordHash = await hashPasswordAsync(password);
        }
        account.lastSeenAt = now;
        account.updatedAt = now;
        accounts[foundIdx] = account;
        return { accounts, result: account };
      });

      if (!loginResult) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_CREDENTIALS',
            error: 'Tài khoản hoặc mật khẩu không chính xác.',
          },
          401
        );
      }

      const secret = await resolveClusterSessionSecret(store);
      const token = signSessionToken(
        { userId: loginResult.id, username: loginResult.username },
        secret
      );
      return jsonResponse({ ok: true, token, account: toPublicAccount(loginResult) });
    }

    if (method === 'POST' && pathname === '/api/accounts/update') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const secret = await resolveClusterSessionSecret(store);
      const token = extractBearerToken(readHeader(req, 'authorization'));
      const session = token ? verifySessionToken(token, secret) : null;
      if (!session) {
        return jsonResponse(
          { ok: false, code: 'UNAUTHORIZED', error: 'Bạn cần đăng nhập để cập nhật hồ sơ.' },
          401
        );
      }

      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const rawUsername = String(body.username || session.username).trim().toLowerCase();
      if (rawUsername !== session.username) {
        return jsonResponse(
          {
            ok: false,
            code: 'FORBIDDEN',
            error: 'Bạn không có quyền chỉnh sửa tài khoản của người khác.',
          },
          403
        );
      }

      const updatedAccount = await mutateAccountsLocked(store, async (accounts) => {
        const idx = accounts.findIndex((a) => a.username.toLowerCase() === session.username);
        if (idx === -1) return { result: null as DatabaseAccountRecord | null };

        const current = accounts[idx];
        if (typeof body.displayName === 'string' && body.displayName.trim().length >= 2) {
          current.displayName = body.displayName.trim().slice(0, 40);
        }
        if (typeof body.avatar === 'string' && body.avatar.trim().length >= 1) {
          current.avatar = body.avatar.trim().slice(0, 16);
        }
        if (body.region === 'VN' || body.region === 'SEA' || body.region === 'GLOBAL') {
          current.region = body.region;
        }
        if (typeof body.bio === 'string') {
          current.bio = body.bio.trim().slice(0, 160);
        }
        if (body.avatarConfig !== undefined) {
          const cleanCfg = sanitizeAvatarConfig(body.avatarConfig);
          if (cleanCfg) current.avatarConfig = cleanCfg;
        }
        if (body.preferences !== undefined) {
          current.preferences = sanitizePreferences(body.preferences);
        }
        if (body.customFields !== undefined) {
          current.customFields = sanitizeCustomFields(body.customFields);
        }

        current.lastSeenAt = now;
        current.updatedAt = now;
        accounts[idx] = current;
        return { accounts, result: current };
      });

      if (!updatedAccount) {
        return jsonResponse(
          {
            ok: false,
            code: 'ACCOUNT_NOT_FOUND',
            error: 'Không tìm thấy tài khoản cần cập nhật.',
          },
          404
        );
      }

      presenceTracker.updateUserStatus(
        updatedAccount.id,
        {
          displayName: updatedAccount.displayName,
          avatar: updatedAccount.avatar,
        },
        now
      );
      return jsonResponse({ ok: true, account: toPublicAccount(updatedAccount) });
    }

    // 2B. Social, Friends, Online/Offline Presence & Match History API
    if (method === 'GET' && pathname === '/api/social/overview') {
      const actor = await verifyActorUserId(req, url.searchParams.get('userId') || '');
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const userId = actor.userId;
      const overview = await getSocialOverview(store, presenceTracker, userId, now);
      return jsonResponse({ ok: true, ...overview, serverNow: now });
    }

    if (method === 'GET' && pathname === '/api/social/search') {
      const actor = await verifyActorUserId(req, url.searchParams.get('userId') || '');
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const userId = actor.userId;
      const q = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit') || 25);
      const players = await searchSocialPlayers(
        store,
        presenceTracker,
        userId,
        q,
        Number.isFinite(limit) ? limit : 25,
        now
      );
      return jsonResponse({ ok: true, players, serverNow: now });
    }

    if (method === 'POST' && pathname === '/api/social/friends/request') {
      if (!disableRateLimits && !checkRateBucket(socialRateMap, clientIp, 30, 60_000)) {
        return jsonResponse({ ok: false, error: 'Bạn gửi yêu cầu quá nhanh. Vui lòng chờ giây lát.' }, 429);
      }
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const senderObj = (body.sender && typeof body.sender === 'object' ? body.sender : body) as Record<
        string,
        unknown
      >;
      const actor = await verifyActorUserId(req, String(senderObj.userId || body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);

      const res = await sendFriendRequest(
        store,
        presenceTracker,
        {
          sender: {
            userId: actor.userId,
            displayName: String(senderObj.displayName || body.displayName || 'Player').slice(0, 40),
            avatar: String(senderObj.avatar || body.avatar || '🐺').slice(0, 16),
            username: typeof senderObj.username === 'string' ? senderObj.username.slice(0, 32) : undefined,
            elo: typeof senderObj.elo === 'number' ? senderObj.elo : undefined,
          },
          targetUserId: typeof body.targetUserId === 'string' ? body.targetUserId : undefined,
          targetUsername: typeof body.targetUsername === 'string' ? body.targetUsername : undefined,
        },
        now
      );
      if (!res.ok) return jsonResponse(res, 400);
      hooks?.onSocialEvent?.([res.request.senderId, res.request.receiverId], {
        type: 'friend:updated',
        reason: res.status === 'accepted' ? 'accepted' : 'request_received',
      });
      return jsonResponse(res);
    }

    if (method === 'POST' && pathname === '/api/social/friends/respond') {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);

      const decision = body.decision;
      if (decision !== 'accept' && decision !== 'decline' && decision !== 'cancel') {
        return jsonResponse({ ok: false, error: 'Hành động phản hồi không hợp lệ.' }, 400);
      }
      const res = await respondToFriendRequest(
        store,
        {
          userId: actor.userId,
          requestId: String(body.requestId || '').slice(0, 80),
          decision,
        },
        now
      );
      if (!res.ok) return jsonResponse(res, 400);
      hooks?.onSocialEvent?.([res.request.senderId, res.request.receiverId], {
        type: 'friend:updated',
        reason: decision,
      });
      return jsonResponse(res);
    }

    if (method === 'POST' && pathname === '/api/social/friends/remove') {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const friendUserId = String(body.friendUserId || '').trim().slice(0, 80);
      if (!isValidSocialUserId(friendUserId)) {
        return jsonResponse({ ok: false, error: 'Mã bạn bè không hợp lệ.' }, 400);
      }
      const res = await removeFriend(store, actor.userId, friendUserId);
      hooks?.onSocialEvent?.([actor.userId, friendUserId], {
        type: 'friend:updated',
        reason: 'removed',
      });
      return jsonResponse(res);
    }

    if (method === 'POST' && pathname === '/api/presence/heartbeat') {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);

      const status =
        body.status === 'in_lobby' || body.status === 'in_match' ? body.status : 'online';
      const roomCode =
        typeof body.roomCode === 'string' && body.roomCode.trim()
          ? normalizeRoomCode(body.roomCode)
          : undefined;
      const record = presenceTracker.recordHttpHeartbeat(
        {
          userId: actor.userId,
          username: typeof body.username === 'string' ? body.username.slice(0, 32) : undefined,
          displayName: String(body.displayName || 'Player').slice(0, 40),
          avatar: String(body.avatar || '🐺').slice(0, 16),
          elo: typeof body.elo === 'number' ? body.elo : undefined,
          status,
          roomCode,
        },
        now
      );
      return jsonResponse({
        ok: true,
        presence: record,
        totalOnlineCount: presenceTracker.listOnline(now).length,
        serverNow: now,
      });
    }

    if (method === 'GET' && pathname === '/api/presence') {
      const idsParam = url.searchParams.get('ids') || '';
      if (idsParam.trim()) {
        const ids = idsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 100);
        const statuses: Record<string, ReturnType<PresenceTracker['getPresence']>> = {};
        for (const id of ids) {
          statuses[id] = presenceTracker.getPresence(id, now);
        }
        return jsonResponse({ ok: true, statuses, serverNow: now });
      }
      const online = presenceTracker.listOnline(now);
      return jsonResponse({ ok: true, online, totalOnlineCount: online.length, serverNow: now });
    }

    if (method === 'GET' && pathname === '/api/matches/history') {
      const actor = await verifyActorUserId(req, url.searchParams.get('userId') || '');
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const userId = actor.userId;
      const limit = Number(url.searchParams.get('limit') || 20);
      const offset = Number(url.searchParams.get('offset') || 0);
      const history = await listMatchHistoryForUser(
        store,
        userId,
        Number.isFinite(limit) ? limit : 20,
        Number.isFinite(offset) ? offset : 0
      );
      return jsonResponse({ ok: true, ...history });
    }

    if (method === 'POST' && pathname === '/api/matches/record') {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.ownerId || body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const entry = await recordMatchHistory(store, {
        ownerId: actor.userId,
        roomCode: typeof body.roomCode === 'string' ? normalizeRoomCode(body.roomCode) : undefined,
        mode: body.mode === 'online' || body.mode === 'gm' ? body.mode : 'ai_practice',
        biome:
          body.biome === 'frostpeak' ||
          body.biome === 'autumn' ||
          body.biome === 'cau_vang' ||
          body.biome === 'ha_long' ||
          body.biome === 'son_doong' ||
          body.biome === 'hoi_an'
            ? body.biome
            : 'forest',
        roleId: String(body.roleId || 'villager'),
        faction:
          body.faction === 'werewolves' || body.faction === 'third_party'
            ? body.faction
            : 'villagers',
        won: Boolean(body.won),
        eloDelta: Number(body.eloDelta) || 0,
        rounds: Number(body.rounds) || 1,
        playerCount: Number(body.playerCount) || 8,
        createdAt: now,
      });
      return jsonResponse({ ok: true, record: entry });
    }

    // 3. GM Rooms API
    if (method === 'GET' && pathname === '/api/gm-rooms') {
      const rooms = await listGMRoomSummaries();
      return jsonResponse({ ok: true, rooms });
    }

    const gmMatch = /^\/api\/gm-rooms\/([^/]+)\/(.+)$/.exec(pathname);
    if (gmMatch) {
      const code = normalizeRoomCode(decodeURIComponent(gmMatch[1]));
      const tail = gmMatch[2];
      return runLockedRoute(`gm_${code}`, async () => {

      if (method === 'GET' && tail === 'exists') {
        const { mgr } = await loadGMRoomManager(code);
        const room = mgr.getHostState(code);
        if (!room) return jsonResponse({ ok: true, exists: false });
        return jsonResponse({
          ok: true,
          exists: true,
          code: room.code,
          deckMode: room.deckMode,
          status: room.status,
        });
      }

      if (method === 'GET' && tail === 'host') {
        const hostSecret = readHeader(req, 'x-gm-host-secret');
        if (!hostSecret) {
          return jsonResponse(
            { ok: false, error: 'Chỉ Quản Trò sở hữu phòng mới có quyền xem toàn bộ vai trò.' },
            403
          );
        }
        const { mgr } = await loadGMRoomManager(code);
        const room = mgr.getHostState(code);
        if (!room) return jsonResponse({ ok: false, error: 'Không tìm thấy phòng Quản Trò.' }, 404);
        if (!mgr.verifyHostSecret(code, hostSecret)) {
          return jsonResponse(
            { ok: false, error: 'Chỉ Quản Trò sở hữu phòng mới có quyền xem toàn bộ vai trò.' },
            403
          );
        }
        return jsonResponse({ ok: true, room });
      }

      if (method === 'POST' && tail === 'sync') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const body = parsed.body;
        const hostId = String(body.hostId || 'gm_host');
        const hostSecret =
          readHeader(req, 'x-gm-host-secret') ??
          (typeof body.hostSecret === 'string' && body.hostSecret.trim()
            ? body.hostSecret.trim()
            : undefined);

        const { mgr, existed } = await loadGMRoomManager(code);
        if (existed && !mgr.verifyHostSecret(code, hostSecret)) {
          return jsonResponse(
            {
              ok: false,
              error: 'Chỉ Quản Trò sở hữu phòng mới có quyền đồng bộ cấu hình phòng này.',
            },
            403
          );
        }

        const result = mgr.syncFromHost(
          code,
          hostId,
          {
            deckMode: body.deckMode as 'virtual_deck' | 'physical_cards' | undefined,
            status: body.status as 'setup' | 'in_match' | undefined,
            round: typeof body.round === 'number' ? body.round : undefined,
            phase: body.phase as 'setup' | 'night' | 'day' | undefined,
            seats: Array.isArray(body.seats) ? (body.seats as never) : undefined,
            playerCount: typeof body.playerCount === 'number' ? body.playerCount : undefined,
            resetMatch: Boolean(body.resetMatch),
          },
          existed ? hostSecret : undefined
        );
        if (!result.ok) {
          return jsonResponse(result, result.error.includes('Chỉ Quản Trò') ? 403 : 400);
        }
        await saveGMRoomManager(mgr, result.room.code);
        hooks?.onGMRoomMutated?.(result.room.code);
        return jsonResponse(result);
      }

      if (method === 'POST' && tail === 'join') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const body = parsed.body;
        const user = (body.user || {}) as { id?: string; name?: string; avatar?: string };
        const playerToken =
          readHeader(req, 'x-gm-player-token') ??
          (typeof body.playerToken === 'string' && body.playerToken.trim()
            ? body.playerToken.trim()
            : undefined);
        const { mgr } = await loadGMRoomManager(code);
        const result = mgr.joinAsPlayer(
          code,
          {
            id: String(user.id || ''),
            name: String(user.name || ''),
            avatar: typeof user.avatar === 'string' ? user.avatar : undefined,
          },
          { seatId: typeof body.seatId === 'string' ? body.seatId : undefined, playerToken }
        );
        if (!result.ok) return jsonResponse(result, 400);
        await saveGMRoomManager(mgr, code);
        hooks?.onGMRoomMutated?.(code);
        return jsonResponse({ ok: true, view: result.view, playerToken: result.playerToken });
      }

      if (method === 'POST' && tail === 'leave') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const body = parsed.body;
        const userId = String(body.userId || '').trim().slice(0, 64);
        const playerToken =
          readHeader(req, 'x-gm-player-token') ??
          (typeof body.playerToken === 'string' && body.playerToken.trim()
            ? body.playerToken.trim()
            : undefined);

        const { mgr } = await loadGMRoomManager(code);
        if (mgr.hasPlayerToken(code, userId) && !mgr.verifyPlayerToken(code, userId, playerToken)) {
          return jsonResponse({ ok: false, error: 'Mã xác thực người chơi không hợp lệ.' }, 403);
        }
        const result = mgr.leaveAsPlayer(code, userId);
        if (!result.ok) return jsonResponse(result, 400);
        await saveGMRoomManager(mgr, code);
        hooks?.onGMRoomMutated?.(code);
        return jsonResponse({ ok: true });
      }

      if (method === 'POST' && tail === 'self-role') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const body = parsed.body;
        const userId = String(body.userId || '').trim().slice(0, 64);
        const playerToken =
          readHeader(req, 'x-gm-player-token') ??
          (typeof body.playerToken === 'string' && body.playerToken.trim()
            ? body.playerToken.trim()
            : undefined);

        const { mgr } = await loadGMRoomManager(code);
        if (mgr.hasPlayerToken(code, userId) && !mgr.verifyPlayerToken(code, userId, playerToken)) {
          return jsonResponse({ ok: false, error: 'Mã xác thực người chơi không hợp lệ.' }, 403);
        }
        const result = mgr.submitSelfRole(code, userId, body.roleId as never);
        if (!result.ok) return jsonResponse(result, 400);
        await saveGMRoomManager(mgr, code);
        hooks?.onGMRoomMutated?.(code);
        return jsonResponse({ ok: true, view: result.view });
      }

      const playerMatch = /^player\/([^/]+)$/.exec(tail);
      if (method === 'GET' && playerMatch) {
        const userId = decodeURIComponent(playerMatch[1]).trim().slice(0, 64);
        const playerToken = readHeader(req, 'x-gm-player-token');
        const { mgr } = await loadGMRoomManager(code);
        if (mgr.hasPlayerToken(code, userId) && !mgr.verifyPlayerToken(code, userId, playerToken)) {
          return jsonResponse({ ok: false, error: 'Mã xác thực người chơi không hợp lệ.' }, 403);
        }
        const view = mgr.getPlayerView(code, userId);
        if (!view) return jsonResponse({ ok: false, error: 'Không tìm thấy phòng Quản Trò.' }, 404);
        return jsonResponse({ ok: true, view });
      }
      return jsonResponse({ ok: false, error: 'Endpoint Quản Trò không tồn tại.' }, 404);
      });
    }

    // 4. Online Rooms API (HTTP dual-transport & serverless match state)
    if (method === 'GET' && pathname === '/api/rooms') {
      const rooms = await listOnlineRoomSummaries();
      return jsonResponse({ ok: true, rooms });
    }

    const roomMatch = /^\/api\/rooms\/([^/]+)\/(join|state|action)$/.exec(pathname);
    if (roomMatch) {
      const code = normalizeRoomCode(decodeURIComponent(roomMatch[1]));
      const endpoint = roomMatch[2];

      return runLockedRoute(code, async () => {
      if (method === 'POST' && endpoint === 'join') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const body = parsed.body;
        const user = (body.user || {}) as {
          id?: string;
          name?: string;
          avatar?: string;
          elo?: number;
        };
        const cleanUserId = String(user.id || '').trim().slice(0, 64);
        const cleanName = String(user.name || '').trim().slice(0, 40);
        if (!cleanUserId || !cleanName) {
          return jsonResponse({ ok: false, error: 'Thiếu thông tin người chơi.' }, 400);
        }

        const rawAuthToken =
          (typeof body.authToken === 'string' && body.authToken.trim()) ||
          extractBearerToken(readHeader(req, 'authorization')) ||
          '';
        let verifiedAccountUserId: string | null = null;
        if (cleanUserId.startsWith('acc_')) {
          if (!rawAuthToken) {
            return jsonResponse({ ok: false, error: 'Cần đăng nhập lại.' }, 401);
          }
          const secret = await resolveClusterSessionSecret(store);
          const session = verifySessionToken(rawAuthToken, secret);
          if (!session || session.userId !== cleanUserId) {
            return jsonResponse({ ok: false, error: 'Phiên đăng nhập không hợp lệ.' }, 401);
          }
          verifiedAccountUserId = session.userId;
        }

        const providedSecret =
          readHeader(req, 'x-room-player-secret') ??
          (typeof body.playerSecret === 'string' && body.playerSecret.trim()
            ? body.playerSecret.trim()
            : undefined);

        const { mgr } = await loadOnlineRoomManager(code);
        const existingRoom = mgr.getRoom(code);
        if (
          !existingRoom &&
          body.createIfMissing !== false &&
          !disableRateLimits &&
          !checkRateBucket(roomCreateRateMap, clientIp, ROOM_CREATE_RATE_LIMIT, ROOM_CREATE_RATE_WINDOW_MS)
        ) {
          return jsonResponse(
            {
              ok: false,
              code: 'RATE_LIMITED',
              error: 'Bạn tạo phòng quá nhanh. Vui lòng thử lại sau ít phút.',
            },
            429
          );
        }
        const alreadyInRoom = Boolean(existingRoom?.participants.some((p) => p.id === cleanUserId));
        if (
          alreadyInRoom &&
          mgr.hasPlayerSecret(code, cleanUserId) &&
          !mgr.verifyPlayerSecret(code, cleanUserId, providedSecret) &&
          verifiedAccountUserId !== cleanUserId
        ) {
          return jsonResponse(
            { ok: false, error: 'Người chơi này đang hoạt động trong phòng với phiên khác.' },
            403
          );
        }

        const joinRes = mgr.createOrJoinRoom(
          code,
          {
            id: cleanUserId,
            name: cleanName,
            avatar: String(user.avatar || '🐺').slice(0, 16),
            elo: Number(user.elo) || 1500,
          },
          {
            villageSize: typeof body.villageSize === 'number' ? body.villageSize : undefined,
            timerConfig:
              body.timerConfig && typeof body.timerConfig === 'object'
                ? (body.timerConfig as {
                    nightActionSec?: number;
                    dayDiscussSec?: number;
                    dayVoteSec?: number;
                  })
                : undefined,
            createIfMissing: body.createIfMissing !== false,
            lang: body.lang === 'en' ? 'en' : body.lang === 'vi' ? 'vi' : undefined,
          }
        );
        if (!joinRes.ok) {
          return jsonResponse(joinRes, 400);
        }

        const playerSecret = mgr.getOrIssuePlayerSecret(joinRes.room.code, cleanUserId);
        const tickRes = mgr.tickRoom(joinRes.room.code, now);
        await saveOnlineRoomManager(mgr, joinRes.room.code, { eloUpdates: tickRes.eloUpdates });
        hooks?.onRoomMutated?.(joinRes.room.code, 'state');

        const rawJoinPoses = mgr.getPlayerPoses(joinRes.room.code, now);
        const joinMatch = mgr.getMatchState(joinRes.room.code);
        const joinViewerAlive = Boolean(
          joinMatch &&
            joinMatch.phase !== 'game_over' &&
            joinMatch.players.find((p) => p.id === cleanUserId)?.isAlive
        );
        const filteredJoinPoses: Record<string, RealtimePlayerPose> = {};
        for (const [uid, pose] of Object.entries(rawJoinPoses)) {
          if (
            joinViewerAlive &&
            (pose.isGhost || !joinMatch?.players.find((p) => p.id === uid)?.isAlive)
          ) {
            continue;
          }
          filteredJoinPoses[uid] = pose;
        }

        return jsonResponse({
          ok: true,
          room: mgr.getSanitizedRoomForUser(joinRes.room.code, cleanUserId),
          matchView: mgr.getMatchViewForUser(joinRes.room.code, cleanUserId, now),
          recentProps: mgr.getRecentProps(joinRes.room.code),
          playerPoses: filteredJoinPoses,
          playerSecret,
          serverNow: now,
        });
      }

      if (method === 'GET' && endpoint === 'state') {
        const userId = (url.searchParams.get('userId') || '').trim().slice(0, 64);
        const sinceRaw = url.searchParams.get('since');
        const since = sinceRaw !== null ? Number(sinceRaw) : NaN;
        const sinceVersionRaw = url.searchParams.get('sinceVersion');
        const sinceVersion = sinceVersionRaw !== null ? Number(sinceVersionRaw) : NaN;
        const playerSecret = readHeader(req, 'x-room-player-secret');

        if (!userId) {
          return jsonResponse({ ok: false, error: 'Thiếu tham số userId.' }, 400);
        }

        const { mgr, existed, shardsMerged } = await loadOnlineRoomManager(code);
        if (!existed) {
          return jsonResponse(
            {
              ok: false,
              roomClosed: true,
              code: 'ROOM_CLOSED',
              error: 'Phòng này đã bị hủy hoặc tất cả người chơi đã rời đi.',
            },
            404
          );
        }

        if (mgr.wasKickedWithSecret(code, userId, playerSecret)) {
          return jsonResponse({
            ok: false,
            kicked: true,
            reason: 'Chủ phòng đã mời bạn ra khỏi phòng.',
            serverNow: now,
          });
        }

        if (!mgr.verifyPlayerSecret(code, userId, playerSecret)) {
          return jsonResponse({ ok: false, error: 'Mã xác thực người chơi không hợp lệ.' }, 403);
        }

        const qLang = url.searchParams.get('lang');
        if (qLang === 'vi' || qLang === 'en') {
          mgr.setParticipantLang(code, userId, qLang);
        }

        const beforePhase = mgr.getMatchState(code)?.phase;
        const beforeStep = mgr.getMatchState(code)?.nightStepIndex;
        const beforeRound = mgr.getMatchState(code)?.round;
        const tickRes = mgr.tickRoom(code, now);
        const afterMatch = mgr.getMatchState(code);

        if (tickRes.deleted) {
          await saveOnlineRoomManager(mgr, code);
          hooks?.onRoomMutated?.(code, 'deleted', { closedReason: tickRes.closedReason });
          return jsonResponse(
            {
              ok: false,
              roomClosed: true,
              code: 'ROOM_CLOSED',
              error: tickRes.closedReason || 'Phòng này đã bị hủy vì không còn người chơi nào.',
            },
            404
          );
        }

        if (shardsMerged || tickRes.changed) {
          await saveOnlineRoomManager(mgr, code, {
            clearVoteShards: Boolean(beforePhase === 'day_voting' && afterMatch?.phase !== 'day_voting'),
            clearNightShards: Boolean(
              beforePhase === 'night' &&
                (afterMatch?.phase !== 'night' ||
                  afterMatch?.nightStepIndex !== beforeStep ||
                  afterMatch?.round !== beforeRound)
            ),
            eloUpdates: tickRes.eloUpdates,
          });
          hooks?.onRoomMutated?.(code, 'state', { hostChanged: tickRes.hostChanged });
        }

        const sanitizedRoom = mgr.getSanitizedRoomForUser(code, userId);
        if (!sanitizedRoom) {
          return jsonResponse(
            {
              ok: false,
              roomClosed: true,
              code: 'ROOM_CLOSED',
              error: 'Phòng không tồn tại hoặc đã bị hủy.',
            },
            404
          );
        }

        const rawStatePoses = mgr.getPlayerPoses(code, now);
        const stateViewerAlive = Boolean(
          afterMatch &&
            afterMatch.phase !== 'game_over' &&
            afterMatch.players.find((p) => p.id === userId)?.isAlive
        );
        const playerPoses: Record<string, RealtimePlayerPose> = {};
        for (const [uid, pose] of Object.entries(rawStatePoses)) {
          if (
            stateViewerAlive &&
            (pose.isGhost || !afterMatch?.players.find((p) => p.id === uid)?.isAlive)
          ) {
            continue;
          }
          playerPoses[uid] = pose;
        }
        const roomVersion = sanitizedRoom.version ?? 0;
        const isUnchanged =
          !shardsMerged &&
          !tickRes.changed &&
          ((!Number.isNaN(sinceVersion) && sinceVersion > 0 && roomVersion <= sinceVersion) ||
            (!Number.isNaN(since) &&
              (Number.isNaN(sinceVersion) || sinceVersion <= 0) &&
              sanitizedRoom.updatedAt <= since));
        if (isUnchanged) {
          return jsonResponse({ ok: true, unchanged: true, playerPoses, serverNow: now });
        }

        return jsonResponse({
          ok: true,
          unchanged: false,
          room: sanitizedRoom,
          matchView: mgr.getMatchViewForUser(code, userId, now),
          recentProps: mgr.getRecentProps(code),
          playerPoses,
          serverNow: now,
        });
      }

      if (method === 'POST' && endpoint === 'action') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const body = parsed.body;
        const userId = String(body.userId || '').trim().slice(0, 64);
        const action = String(body.action || '').trim();
        const playerSecret =
          readHeader(req, 'x-room-player-secret') ??
          (typeof body.playerSecret === 'string' && body.playerSecret.trim()
            ? body.playerSecret.trim()
            : undefined);

        if (!userId || !action) {
          return jsonResponse({ ok: false, error: 'Thiếu userId hoặc loại hành động.' }, 400);
        }

        const { mgr, existed } = await loadOnlineRoomManager(code);
        if (!existed) {
          return jsonResponse(
            {
              ok: false,
              roomClosed: true,
              code: 'ROOM_CLOSED',
              error: 'Phòng không tồn tại hoặc đã bị hủy.',
            },
            404
          );
        }
        if (!mgr.verifyPlayerSecret(code, userId, playerSecret)) {
          return jsonResponse({ ok: false, error: 'Mã xác thực người chơi không hợp lệ.' }, 403);
        }

        const beforeMatch = mgr.getMatchState(code);
        const beforePhase = beforeMatch?.phase;
        const beforeStep = beforeMatch?.nightStepIndex;
        const beforeRound = beforeMatch?.round;

        if (action === 'leave') {
          const left = mgr.leaveRoom(code, userId);
          presenceTracker.updateUserStatus(userId, { status: 'online', roomCode: null }, now);
          await saveOnlineRoomManager(mgr, code);
          hooks?.onRoomMutated?.(code, left.deleted ? 'deleted' : 'state', {
            hostChanged: left.hostChanged,
            closedReason: left.closedReason,
          });
          return jsonResponse({
            ok: true,
            left: true,
            deleted: left.deleted,
            hostChanged: left.hostChanged,
            serverNow: now,
          });
        }

        if (action === 'pose') {
          const poseObj = (body.pose && typeof body.pose === 'object' ? body.pose : {}) as Record<
            string,
            unknown
          >;
          const res = mgr.updatePlayerPose(
            code,
            userId,
            {
              x: Number(poseObj.x) || 0,
              y: Number(poseObj.y) || 0,
              z: Number(poseObj.z) || 0,
              yaw: Number(poseObj.yaw) || 0,
              stance: poseObj.stance as RealtimePlayerPose['stance'],
              isRoaming: Boolean(poseObj.isRoaming),
              crouchBlend: Number(poseObj.crouchBlend) || 0,
              jumpOffset: Number(poseObj.jumpOffset) || 0,
              isGhost: Boolean(poseObj.isGhost),
            },
            now
          );
          if (!res.ok) return jsonResponse(res, 400);
          hooks?.onRoomPose?.(code, res.pose);
          return jsonResponse({ ok: true, pose: res.pose, serverNow: now });
        }

        let hookKind: 'state' | 'match_started' | 'kicked' | 'chat' | 'prop' | 'votes' = 'state';
        let hookExtra: Parameters<NonNullable<ApiRouterHooks['onRoomMutated']>>[2];
        let eloUpdates: EloUpdateEntry[] | undefined;

        if (action === 'kick') {
          const res = mgr.kickParticipant(code, userId, String(body.targetId || ''));
          if (!res.ok) return jsonResponse(res, 400);
          hookKind = 'kicked';
          hookExtra = { kickedId: res.kickedId };
        } else if (action === 'add_bot') {
          const res = mgr.addBot(code, userId);
          if (!res.ok) return jsonResponse(res, 400);
        } else if (action === 'fill_bots') {
          const res = mgr.fillBots(code, userId);
          if (!res.ok) return jsonResponse(res, 400);
        } else if (action === 'config') {
          const cfg = (body.config && typeof body.config === 'object' ? body.config : {}) as {
            villageSize?: number;
            timerConfig?: { nightActionSec?: number; dayDiscussSec?: number; dayVoteSec?: number };
          };
          const res = mgr.updateConfig(code, userId, cfg);
          if (!res.ok) return jsonResponse(res, 400);
        } else if (action === 'start') {
          const res = mgr.startMatch(code, userId, { now });
          if (!res.ok) return jsonResponse(res, 400);
          hookKind = 'match_started';
        } else if (action === 'restart') {
          const res = mgr.restartMatch(code, userId, { now });
          if (!res.ok) return jsonResponse(res, 400);
          hookKind = 'match_started';
        } else if (action === 'chat') {
          if (
            !disableRateLimits &&
            !checkRateBucket(chatRateMap, `${code}:${userId}`, CHAT_RATE_LIMIT, CHAT_RATE_WINDOW_MS)
          ) {
            return jsonResponse(
              {
                ok: false,
                code: 'RATE_LIMITED',
                error: 'Bạn gửi tin nhắn quá nhanh. Vui lòng chờ vài giây.',
              },
              429
            );
          }
          const rawMsg = (body.message && typeof body.message === 'object'
            ? body.message
            : {}) as Partial<RealtimeChatMessage>;
          const res = mgr.postChat(code, {
            id: safeClientChatId(rawMsg.id, userId),
            senderId: userId,
            senderName: String(
              mgr.getRoom(code)?.participants.find((p) => p.id === userId)?.name || 'Player'
            ),
            text: String(rawMsg.text || ''),
            timestamp: now,
            isGhost: Boolean(rawMsg.isGhost),
            isSystem: false,
          });
          if (!res.ok) return jsonResponse(res, 400);
          hookKind = 'chat';
          hookExtra = { message: res.message };
        } else if (action === 'prop') {
          const ev = (body.event && typeof body.event === 'object'
            ? body.event
            : {}) as Partial<RealtimePropEvent>;
          if (!ev.targetPlayerId || !ev.propType || !VALID_PROP_TYPES.has(ev.propType)) {
            return jsonResponse({ ok: false, error: 'Đạo cụ hoặc mục tiêu không hợp lệ.' }, 400);
          }
          const propEvent: RealtimePropEvent = {
            id: String(ev.id || `prop_${now}_${Math.random().toString(36).slice(2, 6)}`),
            propType: ev.propType,
            fromPlayerId: userId,
            targetPlayerId: String(ev.targetPlayerId).slice(0, 64),
            timestamp: now,
          };
          const res = mgr.recordProp(code, propEvent);
          if (!res.ok) return jsonResponse(res, 403);
          hookKind = 'prop';
          hookExtra = { propEvent };
        } else if (action === 'vote') {
          const targetId = String(body.targetId ?? '').trim().slice(0, 64);
          const res = mgr.castVote(code, userId, targetId, now);
          if (!res.ok) return jsonResponse(res, 400);
          if (persistRooms && beforeMatch && beforeMatch.phase === 'day_voting') {
            await store.setJSON<VoteShard>(roomVoteShardKey(code, userId), {
              matchId: beforeMatch.matchId,
              round: beforeMatch.round,
              voterId: userId,
              targetId,
              updatedAt: now,
            });
          }
          hookKind = 'votes';
          hookExtra = { votes: res.votes };
        } else if (action === 'day_ready') {
          const ready = body.ready !== false;
          const res = mgr.submitDayReady(code, userId, ready, now);
          if (!res.ok) return jsonResponse(res, 400);
        } else if (action === 'night_action') {
          const actionType = String(body.actionType || '') as OnlineNightActionType;
          if (!VALID_NIGHT_ACTIONS.has(actionType)) {
            return jsonResponse({ ok: false, error: 'Loại hành động đêm không hợp lệ.' }, 400);
          }
          const payload: OnlineNightActionPayload = {
            actionType,
            targetId:
              body.targetId === null || body.targetId === undefined
                ? null
                : String(body.targetId).slice(0, 64),
            secondTargetId:
              body.secondTargetId === null || body.secondTargetId === undefined
                ? null
                : String(body.secondTargetId).slice(0, 64),
          };
          const snapRound = beforeMatch?.round ?? 1;
          const snapStep = beforeMatch?.nightStepIndex ?? 0;
          const snapMatchId = beforeMatch?.matchId ?? 1;

          const res = mgr.submitNightAction(code, userId, payload, now);
          if (!res.ok) return jsonResponse(res, 400);
          eloUpdates = res.eloUpdates;

          // Persist per-player night action shard so concurrent wolf/step actions never get lost
          if (persistRooms && beforeMatch && beforeMatch.phase === 'night') {
            const shardKey = roomNightShardKey(code, snapRound, snapStep, userId);
            const existingShard = await store.getJSON<NightActionShard>(shardKey);
            const base: NightActionShard =
              existingShard &&
              existingShard.matchId === snapMatchId &&
              existingShard.round === snapRound &&
              existingShard.stepIndex === snapStep
                ? existingShard
                : {
                    matchId: snapMatchId,
                    round: snapRound,
                    stepIndex: snapStep,
                    userId,
                    picks: [],
                    confirmed: false,
                    updatedAt: now,
                  };
            if (actionType === 'confirm_done') {
              base.confirmed = true;
            } else {
              base.picks = [
                ...base.picks.filter((p) => p.actionType !== actionType),
                payload,
              ];
            }
            base.updatedAt = now;
            await store.setJSON(shardKey, base);
          }
        } else if (action === 'advance_phase') {
          const expectedStepIndex =
            typeof body.expectedStepIndex === 'number' && !Number.isNaN(body.expectedStepIndex)
              ? body.expectedStepIndex
              : undefined;
          const res = mgr.advancePhase(code, userId, now, expectedStepIndex);
          if (!res.ok) return jsonResponse(res, 400);
          eloUpdates = res.eloUpdates;
        } else if (action === 'set_lang') {
          const nextLang = body.lang === 'en' ? 'en' : 'vi';
          mgr.setParticipantLang(code, userId, nextLang);
        } else {
          return jsonResponse({ ok: false, error: `Hành động không hỗ trợ: ${action}` }, 400);
        }

        const tickRes = mgr.tickRoom(code, now);
        const afterMatch = mgr.getMatchState(code);
        const clearVoteShards = Boolean(
          action === 'start' ||
            action === 'restart' ||
            (beforePhase === 'day_voting' && afterMatch?.phase !== 'day_voting')
        );
        const clearNightShards = Boolean(
          action === 'start' ||
            action === 'restart' ||
            (beforePhase === 'night' &&
              (afterMatch?.phase !== 'night' ||
                afterMatch?.nightStepIndex !== beforeStep ||
                afterMatch?.round !== beforeRound))
        );

        await saveOnlineRoomManager(mgr, code, {
          clearVoteShards,
          clearNightShards,
          eloUpdates: eloUpdates ?? tickRes.eloUpdates,
        });
        const isSilentMidStepNightAction =
          action === 'night_action' &&
          beforePhase === 'night' &&
          afterMatch?.phase === 'night' &&
          afterMatch.nightStepIndex === beforeStep;
        if (!isSilentMidStepNightAction) {
          hooks?.onRoomMutated?.(code, hookKind, hookExtra);
        }

        return jsonResponse({
          ok: true,
          room: mgr.getSanitizedRoomForUser(code, userId),
          matchView: mgr.getMatchViewForUser(code, userId, now),
          recentProps: mgr.getRecentProps(code),
          serverNow: now,
        });
      }

      return jsonResponse({ ok: false, error: 'API endpoint not found.' }, 404);
      });
    }

    // ---------- AI Practice Tier-2 Smart Bot Chat (Gemini server-side) ----------
    if (method === 'POST' && pathname === '/api/ai-chat') {
      if (!checkRateBucket(aiChatRateMap, clientIp, AI_CHAT_RATE_LIMIT, AI_CHAT_RATE_WINDOW_MS)) {
        return jsonResponse({ ok: false, fallback: true, reason: 'rate_limited' }, 200);
      }

      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, fallback: true, reason: 'invalid_json' }, 400);

      const body = parsed.body;
      const lang = body.lang === 'en' ? 'en' : 'vi';
      const round = Math.max(1, Math.min(30, Number(body.round) || 1));
      const humanMessage = String(body.humanMessage || '').trim().slice(0, 280);
      const humanName = String(body.humanName || (lang === 'vi' ? 'Bạn' : 'You')).trim().slice(0, 48);
      const humanSeat = Math.max(1, Math.min(20, Number(body.humanSeat) || 1));
      const bot =
        body.bot && typeof body.bot === 'object' && !Array.isArray(body.bot)
          ? (body.bot as Record<string, unknown>)
          : null;
      const publicState =
        body.publicState && typeof body.publicState === 'object' && !Array.isArray(body.publicState)
          ? (body.publicState as Record<string, unknown>)
          : null;

      if (!humanMessage || !bot || !publicState) {
        return jsonResponse({ ok: false, fallback: true, reason: 'invalid_payload' }, 400);
      }

      const ai = getGeminiClient();
      if (!ai) {
        return jsonResponse({ ok: false, fallback: true, reason: 'missing_api_key' }, 200);
      }

      const botName = String(bot.name || 'Bot').trim().slice(0, 48);
      const botSeat = Math.max(1, Math.min(20, Number(bot.seat) || 2));
      const botPersona = String(bot.persona || 'observer').trim().slice(0, 32);
      const botRoleName = String(bot.roleName || 'Villager').trim().slice(0, 48);
      const botFaction = String(bot.faction || 'villager').trim().slice(0, 24);
      const privateMemory =
        bot.privateMemory && typeof bot.privateMemory === 'object' ? bot.privateMemory : {};

      const systemInstruction =
        lang === 'vi'
          ? [
              `Bạn là ${botName} (#${botSeat}), một người chơi Ma Sói đang ngồi quanh lửa trại thảo luận vào Ngày ${round}.`,
              `Tính cách: ${botPersona}. Vai bí mật của CHỈ RIÊNG BẠN: ${botRoleName} (phe ${botFaction}).`,
              `Quy tắc tuyệt đối:`,
              `1. Chỉ trả lời 1-2 câu ngắn gọn, tự nhiên như người Việt chơi Ma Sói thật (xưng hô tự nhiên, nhắc ghế kiểu #3 hoặc tên).`,
              `2. KHÔNG BAO GIỜ dùng markdown, dấu sao (*), ngoặc kép bọc ngoài, hay tiết lộ mình là AI.`,
              `3. KHÔNG BAO GIỜ lộ vai bí mật nếu là Sói hoặc vai đặc biệt chưa cần lộ; Sói phải nói dối khéo như dân thường.`,
              `4. CHỈ dựa vào dữ kiện công khai và ký ức riêng của riêng bạn trong JSON bên dưới — không tự bịa người chết hay phiếu bầu không có thật.`,
            ].join('\n')
          : [
              `You are ${botName} (#${botSeat}), a Werewolf player debating around the campfire on Day ${round}.`,
              `Persona: ${botPersona}. YOUR private secret role only: ${botRoleName} (${botFaction} faction).`,
              `Strict rules:`,
              `1. Reply in 1-2 short, natural sentences like a real social-deduction player (use seat tags like #3 or names).`,
              `2. NEVER use markdown, asterisks (*), wrapping quotes, or mention being an AI.`,
              `3. NEVER admit to being a Werewolf; Wolves must blend in and deflect smoothly.`,
              `4. ONLY rely on the public game state and your own private memory provided below — never invent deaths or votes.`,
            ].join('\n');

      const promptContext = JSON.stringify({
        round,
        humanSpeaker: { seat: humanSeat, name: humanName },
        humanMessage,
        yourPrivateMemory: privateMemory,
        publicState,
      }).slice(0, 6000);

      const userPrompt =
        lang === 'vi'
          ? `Người chơi ${humanName} (#${humanSeat}) vừa nhắn: "${humanMessage}"\nDữ kiện ván đấu:\n${promptContext}\nHãy viết câu trả lời ngắn của ${botName} (#${botSeat}):`
          : `Player ${humanName} (#${humanSeat}) just said: "${humanMessage}"\nMatch context:\n${promptContext}\nWrite ${botName} (#${botSeat})'s short in-character reply:`;

      let timerId: ReturnType<typeof setTimeout> | null = null;
      try {
        const result = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: userPrompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          new Promise<null>((resolve) => {
            timerId = setTimeout(() => resolve(null), AI_CHAT_TIMEOUT_MS);
          }),
        ]);
        if (timerId) clearTimeout(timerId);
        if (!result) {
          return jsonResponse({ ok: false, fallback: true, reason: 'timeout' }, 200);
        }
        const cleaned = sanitizeAiChatLine(result.text ?? '');
        if (!cleaned) {
          return jsonResponse({ ok: false, fallback: true, reason: 'empty_response' }, 200);
        }
        return jsonResponse({ ok: true, text: cleaned, source: 'gemini' }, 200);
      } catch {
        if (timerId) clearTimeout(timerId);
        return jsonResponse({ ok: false, fallback: true, reason: 'upstream_error' }, 200);
      }
    }

    return jsonResponse({ ok: false, error: 'API endpoint not found.' }, 404);
  }

  return {
    handleRequest,
  };
}
