import { isValidMapBiome } from '../game/agrouMechanics';
import crypto from 'node:crypto';
import type { StateStore } from './stateStore.ts';
import {
  ACCOUNT_SCHEMA_VERSION,
  createAccountInStore,
  createDefaultAccountStats,
  endAccountSessions,
  type DatabaseAccountRecord,
  extractBearerToken,
  findAccountById,
  findAccountByUsername,
  hashPasswordAsync,
  needsPasswordRehash,
  queryPublicAccounts,
  resolveClusterSessionSecret,
  sanitizeAvatarConfig,
  sanitizeCustomFields,
  sanitizePreferences,
  signSessionToken,
  toPublicAccount,
  updateAccountById,
  verifyPasswordAsync,
  verifySessionToken,
  tokenOutlived,
  validPassword,
  weakPassword,
} from './auth.ts';
import {
  accountFailsKey,
  accountLimits,
  deviceCookie,
  CODE_TAKEN,
  CODES_LOCKED,
  NET_LIMITS,
  netFailsKey,
  netKey,
  takeCodeTry,
  readDevice,
  refundAttempt,
  holdAttempt,
  NEW_ACCOUNT_LIMITS,
  newAccountsKey,
  SESSION_LIMITS,
  sessionFailsKey,
  takeAttempt,
} from './loginLimits.ts';
import { checkGuestKey, holdsGuestKey } from './guestKey.ts';
import { claimBrowserGuests, claimedUserId, recordOnlineResults } from './guestClaim.ts';
import { verifyGoogleIdToken } from './googleAuth.ts';
import { createAdminApi, type AdminEnv } from './adminApi.ts';
import { createFeedbackApi } from './feedback.ts';
import { aiNetHash, createAiService, createLocalAiSource, type AiService, type LocalAiSource } from './aiService.ts';
import { readEnv, runWithKeyLock } from './stateStore.ts';
import { cleanText, displayNameFor, faceOf, parseClientJson, safeName } from './names.ts';
import { GAME_CLOSED, GAME_CLOSED_TEXT, readClosed } from './gameClosed.ts';
import {
  type HostChangeInfo,
  mergeOpenRoomSummaries,
  normalizeRoomCode,
  safeClientChatId,
  type OpenRoomSummary,
  type RealtimeChatMessage,
  type RealtimePlayerPose,
  type RealtimePropEvent,
  RealtimeRoomManager,
  type StoredOnlineRoomSnapshot,
  type RealtimeEmoteEvent,
} from './realtimeRooms.ts';
import {
  getSocialOverview,
  isValidSocialUserId,
  listMatchHistoryForUser,
  type MatchHistoryRecord,
  PresenceTracker,
  recordMatchHistory,
  publicRoomCodes,
  removeFriend,
  respondToFriendRequest,
  searchSocialPlayers,
  sendFriendRequest,
  toPublicFriendRequest,
} from './socialStore.ts';
import {
  GMRoomManager,
  summaryOfGMRoom,
  isHostHere,
  type GMRoomSummary,
  type StoredGMRoomSnapshot,
} from './gmRooms.ts';
import {
  buildOnlineMatchRecords,
  type EloUpdateEntry,
  type OnlineNightActionPayload,
  type OnlineNightActionType,
} from './onlineMatchEngine.ts';

export interface ApiRouterHooks {
  onRoomMutated?: (
    code: string,
    kind: 'state' | 'match_started' | 'kicked' | 'chat' | 'prop' | 'emote' | 'votes' | 'deleted' | 'night_pick' | 'quiet',
    extra?: {
      nightPick?: { userId: string; actionType: string };
      kickedId?: string;
      message?: RealtimeChatMessage;
      propEvent?: RealtimePropEvent;
      emoteEvent?: RealtimeEmoteEvent;
      votes?: Record<string, string>;
      hostChanged?: HostChangeInfo;
      closedReason?: string;
    }
  ) => void;
  onRoomPose?: (code: string, pose: RealtimePlayerPose) => void;
  /** A room invite sent over HTTP, already checked. Absent where nothing can carry it to the friend (Netlify). */
  onInvite?: (code: string, fromUserId: string, targetUserId: string) => void;
  /** This seat just came in over HTTP: a socket it left hanging says nothing about it any more. */
  onRoomJoinedHttp?: (code: string, userId: string, tab: string, sockSeq: number) => void;
  /** `onlyRequests`: the request list moved, the table did not. */
  onGMRoomMutated?: (code: string, onlyRequests?: boolean) => void;
  /** The moderator's presence moved. `back`: the table is on the list again. */
  onGMHostSeen?: (code: string, back: boolean) => Promise<void>;
  onSocialEvent?: (targetUserIds: string[], payload: Record<string, unknown>) => void;
  /**
   * The account's older tokens just died: tell its connected devices, and put them out of its rooms.
   * `release`: signed out everywhere, so a waiting-room chair is given up instead of kept for a return.
   */
  onSessionsRevoked?: (userId: string, changedAt: number, release?: boolean) => void;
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
  /** Cloudflare only: per-address daily caps and one shared leaderboard scan. Behind a proxy that hides client
   * addresses (Express, Netlify) everyone would share one cap. */
  quotaCaps?: boolean;
  /** Overrides session secret lookup (e.g., GameRoom RPC to GlobalHub). */
  resolveSessionSecret?: () => Promise<string>;
  /** Overrides the closed switch and the profile name (per-room DOs: both live in GlobalHub). */
  isClosed?: () => Promise<boolean>;
  profileName?: (userId: string) => Promise<string | undefined>;
  /** Overrides account existence verification (e.g., GameRoom RPC to GlobalHub). */
  /** Is this account still there, and was the token (signed at `issuedAt`) signed after its last password change? */
  verifyAccountExists?: (userId: string, issuedAt: number) => Promise<boolean>;
  /** Overrides the guest-cookie proof (per-room DOs: the claims live in GlobalHub). */
  holdsGuest?: (userId: string, cookie: string | undefined) => Promise<boolean>;
  /** Counts new rooms per network somewhere every room shares (per-room DOs: the Hub). */
  roomCreateGate?: (net: string) => Promise<boolean>;
  /** Wrong room codes per network (takeCodeTry), shared by Online and Moderator rooms; `store` by default. */
  codeGate?: (net: string, wrong: string | null) => Promise<boolean>;
  /** Is this code on a directory held elsewhere (per-room DOs)? */
  isExternalRoomListed?: (code: string) => boolean;
  /** Overrides match ELO persistence (e.g., GameRoom idempotent RPC to GlobalHub). */
  applyElo?: (
    roomCode: string,
    matchKey: string,
    entries: EloUpdateEntry[],
    matchRecords?: Array<Omit<MatchHistoryRecord, 'id'>>
  ) => Promise<void>;
  /** Overrides Google ID-token verification (tests). */
  verifyGoogleToken?: typeof verifyGoogleIdToken;
  /** Extra open rooms held elsewhere (e.g., GlobalHub directory for per-room DOs). */
  listExternalOpenRooms?: () => OpenRoomSummary[];
  /** Bot AI (shared with the online room engine). Defaults to a store-backed service without Workers AI. */
  aiSource?: LocalAiSource;
  ai?: AiService;
  workersAiAvailable?: boolean;
  /** Emergency admin password / recovery email (Worker secrets; Node falls back to process.env). */
  adminEnv?: () => AdminEnv;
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

const VALID_EMOTE_IDS = new Set(['wave', 'accuse', 'clap', 'laugh', 'panic', 'dance']);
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
const ROOM_CREATE_RATE_WINDOW_MS = 60_000;
const ROOM_CREATE_RATE_LIMIT = 25;
const CHAT_RATE_WINDOW_MS = 10_000;
const CHAT_RATE_LIMIT = 15;
// Stored rows and table scans are what a day's free quota runs out of. ponytail: counted in the hub's memory, so an
// eviction resets them; move to storage if abuse shows up.
const GUEST_CLAIMS_PER_IP_PER_HOUR = 60;
const ACCOUNT_SCANS_PER_IP_PER_MIN = 60;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;

/** Ids travel to other players (rosters, search, friends), so they say nothing about the login name. */
const newAccountId = () => `acc_${crypto.randomBytes(12).toString('hex')}`;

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
    const parsed = parseClientJson(raw) as Record<string, unknown>;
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
    roomCreateRateMap: new Map() as RateBucketMap,
    chatRateMap: new Map() as RateBucketMap,
    socialRateMap: new Map() as RateBucketMap,
  };
}

const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

export function createApiRouter(options: ApiRouterOptions) {
  const { store, isNetlify, persistRooms, hooks, withRoomLock, disableRateLimits, quotaCaps, applyElo: applyEloHook, listExternalOpenRooms } = options;
  const sharedRoomManager = options.roomManager ?? new RealtimeRoomManager();
  const sharedGMManager = options.gmRoomManager ?? new GMRoomManager();
  const presenceTracker = options.presenceTracker ?? new PresenceTracker();
  const { authRateMap, roomCreateRateMap, chatRateMap, socialRateMap } =
    options.rateState ?? createApiRateState();
  const getSessionSecret = () =>
    options.resolveSessionSecret ? options.resolveSessionSecret() : resolveClusterSessionSecret(store);
  /** The starter's network as the AI budget counts it; an unknown address is not lumped into one shared network. */
  const aiNet = async (ip: string): Promise<string | undefined> => (ip && ip !== 'unknown' ? aiNetHash(ip, await getSessionSecret()) : undefined);
  const checkAccountExists =
    options.verifyAccountExists ??
    (async (userId: string, issuedAt: number) => {
      const account = await findAccountById(store, userId);
      return Boolean(account) && !tokenOutlived(account!, issuedAt);
    });
  const holdsGuest = options.holdsGuest ?? ((userId: string, cookie: string | undefined) => holdsGuestKey(store, userId, cookie));
  const usernameTaken = () =>
    jsonResponse({ ok: false, code: 'USERNAME_TAKEN', error: 'Tên đăng nhập này đã tồn tại! Vui lòng chọn tên khác hoặc chuyển sang Đăng Nhập.' }, 409);
  const gameClosed = options.isClosed ?? (() => readClosed(store));
  // 423, not 403: the moderator's screen reads 403 as "that code is somebody else's" and draws another.
  const closedResponse = () => jsonResponse({ ok: false, code: GAME_CLOSED, error: GAME_CLOSED_TEXT }, 423);
  const lockedAccount = () => jsonResponse({ ok: false, code: 'ACCOUNT_LOCKED', error: 'Tài khoản đang bị khóa.' }, 403);
  const profileName = options.profileName ?? (async (userId: string) => (await findAccountById(store, userId))?.displayName);
  const aiSource = options.aiSource ?? createLocalAiSource(store);
  const feedback = createFeedbackApi({
    store,
    getSessionSecret,
    // Netlify keeps the box in Blobs: serialise across lambdas as for accounts.
    withLock: (fn) =>
      isNetlify && persistRooms ? runWithRoomLock('__feedback__', fn) : runWithKeyLock(store, 'feedback', fn),
  });
  const admin = createAdminApi({
    store,
    getSessionSecret,
    aiSource,
    ai: options.ai ?? createAiService({ source: aiSource, chunk: isNetlify ? 1 : undefined }),
    workersAiAvailable: Boolean(options.workersAiAvailable),
    // Recovery takes over /admin, so a game sign-in token from earlier in the hour will not do.
    verifyGoogleToken: options.verifyGoogleToken ?? ((t) => verifyGoogleIdToken(t, undefined, undefined, undefined, 300)),
    env: options.adminEnv ?? (() => ({ password: readEnv('ADMIN_PASSWORD'), recoveryEmail: readEnv('ADMIN_RECOVERY_EMAIL') })),
    presenceTracker,
    onSessionsRevoked: (userId, changedAt) => revokeSessions(userId, changedAt),
    onAccountRenamed: (userId) => {
      boards.clear();
      hooks?.onSocialEvent?.([userId], { type: 'friend:updated', reason: 'profile' });
    },
    withAccountsLock: (fn) => withAccountsLock(fn), // declared below
    feedback: feedback.admin,
  });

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
      const secret = await getSessionSecret();
      const session = verifySessionToken(token, secret);
      if (!session || session.userId !== cleanId) {
        return { ok: false, status: 401, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' };
      }
      const account = await findAccountById(store, cleanId);
      if (!account) {
        return { ok: false, status: 401, error: 'Tài khoản không tồn tại hoặc đã bị xóa.' };
      }
      if (tokenOutlived(account, session.iat)) {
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
      if (held) {
        // Only remove the lock we saw expire; someone may have re-acquired it since.
        const cur = await store.getJSON<{ token?: string }>(key);
        if (cur && cur.token !== held.token) continue;
        await store.delete(key);
      }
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

  // Accounts live in one array: serialise read-modify-write across Netlify lambdas too.
  const withAccountsLock = <T>(fn: () => Promise<T>): Promise<T> =>
    isNetlify && persistRooms ? runWithRoomLock('__accounts__', fn) : fn();

  /**
   * A live process (Express, Worker) puts the sessions out itself. Where rooms only exist in the store (Netlify) their
   * seat secrets are replaced here. A room that cannot be written must not undo the password change.
   */
  async function revokeSessions(userId: string, changedAt: number, release?: boolean): Promise<void> {
    hooks?.onSessionsRevoked?.(userId, changedAt, release);
    if (!persistRooms) return;
    try {
      const codes = (await store.listKeys('rooms/')).filter((k) => k.endsWith('/state')).map((k) => k.split('/')[1]);
      for (const code of codes) {
        const rotate = () =>
          runWithRoomLock(code, async () => {
            const { mgr } = await loadOnlineRoomManager(code);
            const rotated = mgr.rotatePlayerSecret(code, userId);
            const released = release && mgr.releaseWaitingSeat(code, userId);
            if (rotated || released) await saveOnlineRoomManager(mgr, code);
          });
        await rotate()
          .catch(rotate)
          .catch((err) => console.error('revoke failed for room', code, err));
      }
    } catch (err) {
      console.error('revoke failed', err);
    }
  }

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

  /** The public board is the same for everyone: one scan a minute serves all its readers. */
  const boards = new Map<string, { at: number; result: Awaited<ReturnType<typeof queryPublicAccounts>> }>();
  const BOARD_CACHE_MS = 60_000;
  async function queryBoard(options: NonNullable<Parameters<typeof queryPublicAccounts>[1]>) {
    if (!quotaCaps || options.q || options.offset) return queryPublicAccounts(store, options);
    const key = JSON.stringify(options);
    const hit = boards.get(key);
    if (hit && Date.now() - hit.at < BOARD_CACHE_MS) return hit.result;
    const result = await queryPublicAccounts(store, options);
    if (boards.size >= 50) boards.clear();
    boards.set(key, { at: Date.now(), result });
    return result;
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

  // Never "you got it wrong": it may have been somebody else. `otherDevice`: a browser known from before would get in.
  const tooManyWrong = (wait: number, otherDevice: boolean) =>
    jsonResponse(
      {
        ok: false,
        code: 'TOO_MANY_ATTEMPTS',
        error: `Có quá nhiều lần nhập sai. Thử lại sau ${Math.ceil(wait / 60_000)} phút${otherDevice ? ', hoặc vào bằng máy đã từng đăng nhập' : ''}.`,
        retryAfterSec: Math.ceil(wait / 1000),
        otherDevice,
      },
      429
    );
  /** A sign-in that proved the password makes this browser a known one for the account. */
  const withKnownDevice = async (res: Response, req: Request, account: Pick<DatabaseAccountRecord, 'id' | 'passwordHash'>) => {
    res.headers.append('set-cookie', deviceCookie(req, await getSessionSecret(), account.id, account.passwordHash, '/api/accounts'));
    return res;
  };
  const signedOut = () =>
    jsonResponse(
      { ok: false, code: 'SESSION_CLOSED', error: 'Sai mật khẩu hiện tại quá nhiều lần nên đã đăng xuất. Hãy đăng nhập lại.' },
      401
    );
  const weakPasswordResponse = () =>
    jsonResponse({ ok: false, code: 'WEAK_PASSWORD', error: 'Mật khẩu này quá dễ đoán hoặc có chứa tên đăng nhập, hãy chọn mật khẩu khác.' }, 400);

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
      if (!pendingElo && match.eloEntries) {
        pendingElo = match.eloEntries;
      } else if (!pendingElo && match.eloDeltasByPlayer) {
        pendingElo = match.players
          .filter((p) => !p.isBot && (match.eloDeltasByPlayer?.[p.id] ?? 0) !== 0)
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

    if (pendingElo) pendingElo = mgr.writableResults(code, pendingElo);
    if (pendingElo && pendingElo.length > 0) {
      try {
        if (applyEloHook) {
          const room = mgr.getRoom(code);
          const matchKey = room && match ? `${code}:${room.createdAt}:${match.matchId}` : code;
          await applyEloHook(
            code,
            matchKey,
            pendingElo,
            match ? buildOnlineMatchRecords(match, code, pendingElo, undefined, mgr.getRoom(code)?.mapBiome) : undefined
          );
        } else {
          const records = match ? buildOnlineMatchRecords(match, code, pendingElo, undefined, mgr.getRoom(code)?.mapBiome) : [];
          await withAccountsLock(() => recordOnlineResults(store, pendingElo, records));
        }
      } catch (err) {
        // The action itself is already saved; reopen ELO so a later call (or the WS core) retries it.
        console.error('ELO update failed', err);
        if (match) {
          match.eloApplied = false;
          const snapshot = persistRooms ? mgr.exportSnapshot(code) : null;
          if (snapshot) await store.setJSON(roomStateKey(code), snapshot);
        }
      }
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
    if (!persistRooms) {
      return mergeOpenRoomSummaries(
        sharedRoomManager.listOpenRooms(),
        listExternalOpenRooms?.() ?? []
      );
    }
    const keys = (await store.listKeys('rooms/')).filter((k) => k.endsWith('/state'));
    const now = Date.now();
    const snapshots = await Promise.all(
      keys.map((k) => store.getJSON<StoredOnlineRoomSnapshot>(k))
    );
    const summaries: OpenRoomSummary[] = [];
    for (const snap of snapshots) {
      if (!snap || snap.room.isPrivate || now - snap.room.updatedAt > IDLE_ROOM_TTL_MS) continue;
      const host =
        snap.room.participants.find((p) => p.id === snap.room.hostId) || snap.room.participants[0];
      summaries.push({
        code: snap.room.code,
        hostName: host?.name || 'Host',
        playerCount: snap.room.participants.length,
        humanCount: snap.room.participants.filter((p) => !p.isBot).length,
        connectedHumanCount: snap.room.participants.filter((p) => !p.isBot && p.connected !== false).length,
        villageSize: snap.room.villageSize,
        status: snap.room.status,
        createdAt: snap.room.createdAt,
        updatedAt: snap.room.updatedAt,
      });
    }
    return mergeOpenRoomSummaries(summaries);
  }

  /** Which of these room codes anybody may be told: listed (so not private) rooms only. */
  async function listedCodes(codes: string[]): Promise<Set<string>> {
    const listed = await Promise.all(
      codes.map(async (code) => {
        if (options.isExternalRoomListed?.(code)) return true;
        if (!persistRooms) return sharedRoomManager.getOpenRoomSummary(code) !== null;
        const snap = await store.getJSON<StoredOnlineRoomSnapshot>(roomStateKey(code));
        return Boolean(snap && !snap.room.isPrivate);
      })
    );
    return new Set(codes.filter((_, i) => listed[i]));
  }

  async function mayTryCode(net: string, wrong: string | null): Promise<boolean> {
    if (disableRateLimits || net === 'unknown') return true;
    const gate = options.codeGate ?? ((n: string, c: string | null) => takeCodeTry(store, n, c, Date.now()));
    return gate(net, wrong).catch(() => true);
  }
  // 403, not 429: the client reads 429 as "the server is out of quota".
  const codesLocked = () => jsonResponse({ ok: false, code: 'CODES_LOCKED', error: CODES_LOCKED }, 403);

  async function listGMRoomSummaries(): Promise<GMRoomSummary[]> {
    if (!persistRooms) return sharedGMManager.listRooms();
    const keys = await store.listKeys('gm_rooms/');
    const now = Date.now();
    const snapshots = await Promise.all(keys.map((k) => store.getJSON<StoredGMRoomSnapshot>(k)));
    return snapshots
      .filter((snap) => snap?.ref && snap.room.status === 'setup' && now - snap.room.updatedAt <= IDLE_ROOM_TTL_MS && isHostHere(snap.room, snap.hostSeenAt, now))
      .sort((a, b) => b!.room.updatedAt - a!.room.updatedAt)
      .slice(0, 30)
      .map((snap) => summaryOfGMRoom(snap!.room, snap!.ref!, snap!.hostName));
  }

  async function codeOfGMRef(ref: string): Promise<string | null> {
    if (!persistRooms) return sharedGMManager.codeOfRef(ref);
    const keys = await store.listKeys('gm_rooms/');
    const snapshots = await Promise.all(keys.map((k) => store.getJSON<StoredGMRoomSnapshot>(k)));
    return snapshots.find((snap) => snap?.ref === ref)?.room.code ?? null;
  }

  /**
   * The moderator's own profile name for the public room list, only for a caller who proves the id is theirs:
   * `hostId` comes from the client and account ids are public. '' when there is none to show.
   */
  async function provenHostName(req: Request, hostId: string): Promise<string> {
    let name: string | undefined;
    if (hostId.startsWith('acc_')) {
      if (!(await verifyActorUserId(req, hostId)).ok) return '';
      name = (await findAccountById(store, hostId))?.displayName;
    } else {
      if (!(await holdsGuest(hostId, readHeader(req, 'cookie')))) return '';
      name = presenceTracker.getPresence(hostId)?.displayName;
    }
    const shown = safeName(name ?? '', '');
    return shown === safeName('') ? '' : shown; // the neutral stand-in for a refused name tells rooms apart no better
  }

  // ---- Main Web Standard Request Handler ----

  const newGuestCookies = new WeakMap<Request, string>();

  /** 403 response when the caller does not hold the guest id's cookie; remembers a freshly issued one. */
  const ipOf = new WeakMap<Request, string>();

  async function guestGate(req: Request, userId: string, now: number): Promise<Response | null> {
    const keep = new URL(req.url, 'http://localhost').searchParams.get('keep') === '1';
    const claimKey = `claim:${ipOf.get(req)}`;
    const claims = socialRateMap.get(claimKey);
    // Past the cap a new id stays unclaimed (nothing is written); it still works.
    const mayClaim = !quotaCaps || !claims || Date.now() >= claims.resetAt || claims.count < GUEST_CLAIMS_PER_IP_PER_HOUR;
    const res = await checkGuestKey(store, userId, readHeader(req, 'cookie'), now, mayClaim, keep);
    if (quotaCaps && res.claimed) checkRateBucket(socialRateMap, claimKey, GUEST_CLAIMS_PER_IP_PER_HOUR, 3_600_000);
    if (res.setCookie) {
      const https = req.url.startsWith('https:') || readHeader(req, 'x-forwarded-proto') === 'https';
      // None+Partitioned keeps it working when the app runs inside a cross-site iframe (AI Studio preview).
      newGuestCookies.set(req, res.setCookie + (https ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax'));
    }
    return res.ok
      ? null
      : jsonResponse({ ok: false, code: 'GUEST_KEY', error: 'Mã người chơi này thuộc về một trình duyệt khác.' }, 403);
  }

  /**
   * The issue time of a token built from a read that began at `asOf`. A change being written while we read is stamped
   * before its write ends, so the token is dated a little before the read; never before the change the read did see,
   * or the token would be born dead.
   */
  const tokenDate = (asOf: number, account: Pick<DatabaseAccountRecord, 'passwordChangedAt'>) =>
    Math.max(asOf - 10_000, account.passwordChangedAt ?? 0);

  /** Writes a new password unless it changed since `found` was read; every older session dies with the old one. */
  function replacePassword(found: DatabaseAccountRecord, passwordHash: string, now: number) {
    return withAccountsLock(async () => {
      let done = false;
      const account = await updateAccountById(store, found.id, (current) => {
        if (current.passwordHash !== found.passwordHash || current.passwordResetHash !== found.passwordResetHash) return current;
        done = true;
        current.passwordHash = passwordHash;
        current.passwordChangedAt = Date.now(); // the clock tokens are signed with
        delete current.passwordResetHash;
        delete current.passwordResetExpiresAt;
        current.lastSeenAt = now;
        current.updatedAt = now;
        return current;
      });
      return done ? account : null;
    });
  }

  /** First sign-in of a new account: bring this browser's guest along (see guestClaim.ts). */
  async function claimGuest(req: Request, body: Record<string, unknown>, account: DatabaseAccountRecord, now: number) {
    const claimed = await withAccountsLock(() =>
      claimBrowserGuests(store, String(body.guestId || ''), String(body.lastGuestId || ''), account, readHeader(req, 'cookie'), now)
    );
    if (claimed?.otherIds.length) {
      hooks?.onSocialEvent?.(claimed.otherIds, { type: 'friend:updated', reason: 'accepted' });
    }
    return claimed;
  }

  async function handleRequest(req: Request, meta?: { clientIp?: string; now?: number }): Promise<Response> {
    const res = await route(req, meta);
    const cookie = newGuestCookies.get(req);
    if (cookie) res.headers.append('set-cookie', cookie);
    return res;
  }

  async function route(
    req: Request,
    meta?: { clientIp?: string; now?: number }
  ): Promise<Response> {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();
    const clientIp = netKey(
      meta?.clientIp ||
        readHeader(req, 'x-nf-client-connection-ip') ||
        (isNetlify || process.env.TRUST_PROXY === '1'
          ? readHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim()
          : undefined) ||
        'unknown'
    );
    ipOf.set(req, clientIp);
    const now = meta?.now ?? Date.now();

    try {
      decodeURIComponent(pathname); // route params are decoded below; a bad % escape must be a 400, not a throw
    } catch {
      return jsonResponse({ ok: false, error: 'Đường dẫn không hợp lệ.' }, 400);
    }

    if (pathname.startsWith('/api/admin/') || pathname.startsWith('/api/ai/')) {
      const res = await admin.handle(req, pathname, method, clientIp);
      if (res) return res;
    }

    if (method === 'POST' && pathname === '/api/feedback') {
      // Nothing above catches, so a failed write would leave the Worker with Cloudflare's error page.
      return feedback.submit(req, clientIp, now).catch((err) => {
        console.error('feedback not saved', err);
        return jsonResponse({ ok: false, code: 'INTERNAL' }, 500);
      });
    }

    // 1. Health
    if (method === 'GET' && pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        runtime: isNetlify ? 'netlify' : 'node',
        wsSupported: !isNetlify,
      });
    }

    if (method === 'GET' && pathname === '/api/status') return jsonResponse({ ok: true, closed: await gameClosed() });

    // Both read every account row.
    if (
      method === 'GET' &&
      (pathname === '/api/accounts/list' || pathname === '/api/social/search') &&
      quotaCaps &&
      !checkRateBucket(socialRateMap, `scan:${clientIp}`, ACCOUNT_SCANS_PER_IP_PER_MIN, 60_000)
    ) {
      return jsonResponse({ ok: false, code: 'RATE_LIMITED', error: 'Thao tác quá nhanh. Vui lòng chờ giây lát.' }, 429);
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
      const result = await queryBoard({
        q,
        region,
        sort,
        limit: Number.isFinite(limit) ? limit : 100,
        offset: Number.isFinite(offset) ? offset : 0,
        playedOnly: url.searchParams.get('played') === '1',
      });
      // Public board: an allow list. The id is built from the login handle, so it stays private too,
      // as do last-seen time and preferences. A signed-in caller only learns which row is theirs.
      const bearer = extractBearerToken(readHeader(req, 'authorization'));
      const session = bearer ? verifySessionToken(bearer, await getSessionSecret()) : null;
      const viewer = session && (await checkAccountExists(session.userId, session.iat)) ? session : null;
      return jsonResponse({
        ok: true,
        ...result,
        accounts: result.accounts.map((a) => ({
          displayName: a.displayName,
          avatar: a.avatar,
          region: a.region,
          elo: a.elo,
          matchesPlayed: a.matchesPlayed,
          wins: a.wins,
          me: a.id === viewer?.userId,
        })),
      });
    }

    if (method === 'GET' && pathname === '/api/accounts/me') {
      const secret = await getSessionSecret();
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
      // By id, not username: a deleted account's token must not reach a new account that reused the name.
      const asOf = Date.now();
      const found = await findAccountById(store, session.userId);
      if (!found) {
        return jsonResponse(
          { ok: false, code: 'ACCOUNT_NOT_FOUND', error: 'Tài khoản không tồn tại.' },
          404
        );
      }
      if (found.lockedAt) return jsonResponse({ ok: false, code: 'ACCOUNT_LOCKED', error: 'Tài khoản đang bị khóa.' }, 401);
      // Signed by us but older than the password: only its holder gets this far, so it may be told why.
      if (tokenOutlived(found, session.iat)) {
        const code = found.sessionsClosedAt === found.passwordChangedAt ? 'SESSION_CLOSED' : 'SESSION_REVOKED';
        return jsonResponse({ ok: false, code, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }, 401);
      }
      // The session slides: whoever opens the game once a week is never thrown out. The old token keeps its own expiry.
      const renewed = Date.now() - session.iat > SESSION_RENEW_AFTER_MS
        ? signSessionToken({ userId: found.id, username: found.username }, secret, undefined, tokenDate(asOf, found))
        : undefined;
      return jsonResponse({ ok: true, account: toPublicAccount(found), ...(renewed ? { token: renewed } : {}) });
    }

    if (method === 'POST' && pathname === '/api/accounts/register') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      if (await gameClosed()) return closedResponse();
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);

      const body = parsed.body;
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const rawName = String(body.displayName || '').trim();
      const displayName = cleanText(rawName);
      const avatar = faceOf(body.avatar);
      const region: 'VN' | 'SEA' | 'GLOBAL' =
        body.region === 'SEA' ? 'SEA' : body.region === 'GLOBAL' ? 'GLOBAL' : 'VN';

      // g_<sub> names belong to Google sign-in; registering one would capture that person's future login.
      if (rawUsername.length < 3 || rawUsername.length > 32 || !/^[a-z0-9_.\-@]+$/.test(rawUsername) || rawUsername.startsWith('g_')) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_USERNAME',
            error: 'Tên đăng nhập phải từ 3–32 ký tự (chữ cái, số, _, ., - hoặc @).',
          },
          400
        );
      }
      if (!validPassword(password)) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_PASSWORD',
            error: 'Mật khẩu phải có từ 6 đến 128 ký tự.',
          },
          400
        );
      }
      if (weakPassword(password, rawUsername)) return weakPasswordResponse();
      if (!displayNameFor(rawName)) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_DISPLAY_NAME',
            error: 'Tên hiển thị phải từ 2–40 ký tự và không được giả làm Quản Trò / hệ thống.',
          },
          400
        );
      }

      // Asked before the daily cap is charged: a taken name creates nothing.
      if (await findAccountByUsername(store, rawUsername)) return usernameTaken();

      // Counted in the store, not in memory: the hub forgets that whenever it sleeps. Stored only once an account is made.
      const quota = quotaCaps ? await holdAttempt(store, newAccountsKey(clientIp), NEW_ACCOUNT_LIMITS, now, isNetlify) : null;
      if (quota?.wait) {
        return jsonResponse({ ok: false, code: 'TOO_MANY_ACCOUNTS', error: 'Hôm nay đã tạo quá nhiều tài khoản từ mạng này. Bạn vẫn chơi được bằng khách.' }, 429);
      }

      let created: Awaited<ReturnType<typeof createAccountInStore>> = null;
      try {
        const passwordHash = await hashPasswordAsync(password);
        const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 160) : '';
        const avatarConfig = sanitizeAvatarConfig(body.avatarConfig);
        const preferences = sanitizePreferences(body.preferences);
        const customFields = sanitizeCustomFields(body.customFields);

        created = await withAccountsLock(() =>
          createAccountInStore(store, {
            id: newAccountId(),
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
          })
        );
      } finally {
        await quota?.settle(Boolean(created));
      }

      if (!created) return usernameTaken();

      const claimed = await claimGuest(req, body, created, now);
      const secret = await getSessionSecret();
      const token = signSessionToken({ userId: created.id, username: created.username }, secret);
      const result = { ok: true, token, account: toPublicAccount(claimed?.account ?? created), claimedGuest: Boolean(claimed), claimedLastGuest: Boolean(claimed?.claimedLast) };
      return withKnownDevice(jsonResponse(result), req, created);
    }

    if (method === 'POST' && pathname === '/api/accounts/login') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);

      const body = parsed.body;
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!rawUsername || !password || password.length > 128) {
        return jsonResponse(
          {
            ok: false,
            code: 'MISSING_CREDENTIALS',
            error: 'Vui lòng nhập đầy đủ Tên đăng nhập và Mật khẩu.',
          },
          400
        );
      }

      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const asOf = Date.now();
      const loginResult = await (async () => {
        // Verify (slow scrypt) outside the accounts lock; lock only for the small write.
        const found = await findAccountByUsername(store, rawUsername);
        // Counted only for a name that has a password: a made-up one writes nothing.
        const hash = found && (found.passwordResetHash ?? found.passwordHash);
        if (!found || !hash) {
          await verifyPasswordAsync(password, `scrypt:none:${'0'.repeat(128)}`); // as slow as a real name
          return null;
        }
        const device = readDevice(readHeader(req, 'cookie'), await getSessionSecret(), found.id, found.passwordHash);
        const code = Boolean(found.passwordResetHash);
        const limits = accountLimits(clientIp, device, code);
        // A browser not seen before also answers for its network, over all accounts. The account is only asked first
        // so that a refused try writes nothing at all.
        const stranger = !device && !code;
        let net: Awaited<ReturnType<typeof holdAttempt>> | undefined;
        if (stranger) {
          const held = await takeAttempt(store, accountFailsKey(found.id), limits, now, false);
          if (held.wait) return { wait: held.wait, stranger };
          net = await holdAttempt(store, netFailsKey(clientIp), NET_LIMITS, now, isNetlify);
          if (net.wait) return { wait: net.wait, stranger };
        }
        const own = await holdAttempt(store, accountFailsKey(found.id), limits, now, isNetlify);
        if (own.wait) {
          await net?.settle(false);
          return { wait: own.wait, stranger };
        }
        let wrong = false;
        try {
          wrong = !(await verifyPasswordAsync(password, hash));
        } finally {
          await own.settle(wrong);
          await net?.settle(wrong);
        }
        if (wrong) return null;
        await refundAttempt(store, accountFailsKey(found.id), limits);
        if (await store.getJSON(sessionFailsKey(found.id))) await store.delete(sessionFailsKey(found.id));
        if (found.passwordResetHash) {
          // Signed in with the owner's one-time code: no session until the player has set their own.
          if (now > (found.passwordResetExpiresAt ?? 0)) return 'CODE_EXPIRED' as const;
          if (!newPassword) return 'PASSWORD_CHANGE_REQUIRED' as const;
          if (!validPassword(newPassword) || newPassword === password) return 'INVALID_PASSWORD' as const;
          if (weakPassword(newPassword, found.username)) return 'WEAK_PASSWORD' as const;
          return replacePassword(found, await hashPasswordAsync(newPassword), now);
        }
        const newHash = needsPasswordRehash(found.passwordHash)
          ? await hashPasswordAsync(password)
          : undefined;
        let changedMeanwhile = false;
        const updated = await withAccountsLock(() =>
          updateAccountById(store, found.id, (account) => {
            changedMeanwhile = account.passwordHash !== found.passwordHash;
            if (changedMeanwhile) return account;
            if (newHash) account.passwordHash = newHash;
            account.lastSeenAt = now;
            account.updatedAt = now;
            return account;
          })
        );
        return changedMeanwhile ? null : updated;
      })();

      if (loginResult === 'CODE_EXPIRED') {
        return jsonResponse({ ok: false, code: loginResult, error: 'Mã tạm đã hết hạn. Nhắn chủ trò chơi để lấy mã mới.' }, 401);
      }
      if (loginResult === 'PASSWORD_CHANGE_REQUIRED') {
        return jsonResponse({ ok: false, code: loginResult, error: 'Đặt mật khẩu mới để vào.' }, 403);
      }
      if (loginResult === 'WEAK_PASSWORD') return weakPasswordResponse();
      if (loginResult === 'INVALID_PASSWORD') {
        return jsonResponse({ ok: false, code: loginResult, error: 'Mật khẩu mới cần ít nhất 6 ký tự và khác mã tạm.' }, 400);
      }
      if (loginResult && 'wait' in loginResult) return tooManyWrong(loginResult.wait, loginResult.stranger);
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

      // Said only to whoever has the password.
      if (loginResult.lockedAt) return lockedAccount();
      const secret = await getSessionSecret();
      const token = signSessionToken(
        { userId: loginResult.id, username: loginResult.username },
        secret,
        undefined,
        tokenDate(asOf, loginResult)
      );
      return withKnownDevice(jsonResponse({ ok: true, token, account: toPublicAccount(loginResult) }), req, loginResult);
    }

    if (method === 'POST' && pathname === '/api/accounts/password') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const secret = await getSessionSecret();
      const token = extractBearerToken(readHeader(req, 'authorization'));
      const session = token ? verifySessionToken(token, secret) : null;
      const found = session ? await findAccountById(store, session.userId) : null;
      if (!session || !found || tokenOutlived(found, session.iat)) {
        return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }, 401);
      }
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const currentPassword = String(parsed.body.currentPassword || '');
      const newPassword = String(parsed.body.newPassword || '');
      if (!found.passwordHash) {
        return jsonResponse({ ok: false, code: 'NO_PASSWORD', error: 'Tài khoản này đăng nhập bằng Google.' }, 400);
      }
      const { wait, last } = await takeAttempt(store, sessionFailsKey(found.id), SESSION_LIMITS, now);
      if (wait) return signedOut();
      // 403, not 401: a mistyped password must not sign the player out, until there have been too many.
      if (currentPassword.length > 128 || !(await verifyPasswordAsync(currentPassword, found.passwordHash))) {
        if (!last) return jsonResponse({ ok: false, code: 'WRONG_PASSWORD', error: 'Mật khẩu hiện tại không đúng.' }, 403);
        const changedAt = Date.now(); // the clock tokens are signed with
        await withAccountsLock(() =>
          updateAccountById(store, found.id, (current) => {
            current.passwordChangedAt = changedAt;
            current.sessionsClosedAt = changedAt;
            return current;
          })
        );
        // The count stays full until somebody signs in: requests already past the session check get no new guesses.
        await revokeSessions(found.id, changedAt);
        return signedOut();
      }
      await store.delete(sessionFailsKey(found.id));
      if (!validPassword(newPassword)) {
        return jsonResponse({ ok: false, code: 'INVALID_PASSWORD', error: 'Mật khẩu mới cần ít nhất 6 ký tự.' }, 400);
      }
      if (weakPassword(newPassword, found.username)) return weakPasswordResponse();
      if (newPassword === currentPassword) {
        return jsonResponse({ ok: false, code: 'SAME_PASSWORD', error: 'Mật khẩu mới phải khác mật khẩu cũ.' }, 400);
      }
      const account = await replacePassword(found, await hashPasswordAsync(newPassword), now);
      if (!account) return jsonResponse({ ok: false, code: 'CONFLICT', error: 'Mật khẩu vừa được đổi ở nơi khác.' }, 409);
      await revokeSessions(account.id, account.passwordChangedAt!);
      const next = signSessionToken({ userId: account.id, username: account.username }, secret, undefined, account.passwordChangedAt);
      return withKnownDevice(jsonResponse({ ok: true, token: next }), req, account);
    }

    if (method === 'POST' && pathname === '/api/accounts/logout-all') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const token = extractBearerToken(readHeader(req, 'authorization'));
      const session = token ? verifySessionToken(token, await getSessionSecret()) : null;
      if (!session || !(await checkAccountExists(session.userId, session.iat))) {
        return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }, 401);
      }
      const at = Date.now();
      await withAccountsLock(() => endAccountSessions(store, session.userId, at));
      await revokeSessions(session.userId, at, true);
      return jsonResponse({ ok: true });
    }

    if (method === 'POST' && pathname === '/api/accounts/google') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const credential = String(parsed.body.credential || '');
      if (!credential || credential.length > 4096) {
        return jsonResponse({ ok: false, code: 'MISSING_CREDENTIAL', error: 'Thiếu thông tin đăng nhập Google.' }, 400);
      }
      const g = await (options.verifyGoogleToken ?? verifyGoogleIdToken)(credential);
      if (!g) {
        return jsonResponse(
          { ok: false, code: 'INVALID_GOOGLE_TOKEN', error: 'Đăng nhập Google thất bại. Vui lòng thử lại.' },
          401
        );
      }

      // One game account per Google user; username is derived from the stable Google `sub` (passwordHash stays empty,
      // so password login can never match it). The email is intentionally not stored.
      const username = `g_${g.sub}`.slice(0, 32);
      let account = await findAccountByUsername(store, username);
      let claimedGuest = false;
      let claimedLastGuest = false;
      if (account?.lockedAt) return lockedAccount();
      if (!account && (await gameClosed())) return closedResponse();
      if (account) {
        account = await withAccountsLock(() =>
          updateAccountById(store, account!.id, (acc) => {
            acc.lastSeenAt = now;
            acc.updatedAt = now;
            return acc;
          })
        );
      } else {
        const name = (g.name || '').trim().slice(0, 40);
        account = await withAccountsLock(() =>
          createAccountInStore(store, {
            id: newAccountId(),
            username,
            passwordHash: '',
            displayName: safeName(name.length >= 2 ? name : 'Người chơi'),
            avatar: '🐺',
            region: 'VN',
            elo: 1620,
            matchesPlayed: 0,
            wins: 0,
            schemaVersion: ACCOUNT_SCHEMA_VERSION,
            bio: '',
            stats: createDefaultAccountStats(),
            preferences: sanitizePreferences({}),
            lastSeenAt: now,
            createdAt: now,
            updatedAt: now,
          })
        );
        if (account) {
          const claimed = await claimGuest(req, parsed.body, account, now);
          if (claimed) {
            account = claimed.account;
            claimedGuest = true;
            claimedLastGuest = claimed.claimedLast;
          }
        } else {
          account = await findAccountByUsername(store, username); // lost a create race
        }
      }
      if (!account) {
        return jsonResponse({ ok: false, code: 'GOOGLE_ACCOUNT_FAILED', error: 'Không thể tạo tài khoản. Vui lòng thử lại.' }, 500);
      }

      const secret = await getSessionSecret();
      const token = signSessionToken({ userId: account.id, username: account.username }, secret);
      return jsonResponse({ ok: true, token, account: toPublicAccount(account), claimedGuest, claimedLastGuest });
    }

    if (method === 'POST' && pathname === '/api/accounts/update') {
      const limited = checkAuthRateLimit(clientIp);
      if (limited) return limited;
      const secret = await getSessionSecret();
      const token = extractBearerToken(readHeader(req, 'authorization'));
      const session = token ? verifySessionToken(token, secret) : null;
      if (!session) {
        return jsonResponse(
          { ok: false, code: 'UNAUTHORIZED', error: 'Bạn cần đăng nhập để cập nhật hồ sơ.' },
          401
        );
      }

      const owner = await findAccountById(store, session.userId);
      if (owner && tokenOutlived(owner, session.iat)) {
        return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Bạn cần đăng nhập để cập nhật hồ sơ.' }, 401);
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

      // A name that may not be used is said, not silently dropped. The name already held stays as it is.
      const wanted = typeof body.displayName === 'string' && body.displayName.trim() !== owner?.displayName ? body.displayName : undefined;
      const newName = wanted === undefined ? undefined : displayNameFor(wanted);
      if (newName === null) {
        return jsonResponse({ ok: false, code: 'INVALID_DISPLAY_NAME', error: 'Tên hiển thị phải từ 2–40 ký tự và không được giả làm Quản Trò / hệ thống.' }, 400);
      }

      const updatedAccount = await withAccountsLock(() =>
        updateAccountById(store, session.userId, (current) => {
          if (newName) current.displayName = newName;
          if (typeof body.avatar === 'string' && body.avatar.trim().length >= 1) {
            current.avatar = faceOf(body.avatar);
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
          return current;
        })
      );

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

      // A second device must hear of it, or its next save writes the old name back.
      if (newName) hooks?.onSocialEvent?.([updatedAccount.id], { type: 'friend:updated', reason: 'profile' });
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
      const denied = await guestGate(req, actor.userId, now);
      if (denied) return denied;
      const userId = actor.userId;
      const overview = await getSocialOverview(store, presenceTracker, userId, now, listedCodes);
      return jsonResponse({ ok: true, ...overview, serverNow: now });
    }

    if (method === 'GET' && pathname === '/api/social/search') {
      const actor = await verifyActorUserId(req, url.searchParams.get('userId') || '');
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const denied = await guestGate(req, actor.userId, now);
      if (denied) return denied;
      const userId = actor.userId;
      const q = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit') || 25);
      const players = await searchSocialPlayers(
        store,
        presenceTracker,
        userId,
        q,
        Number.isFinite(limit) ? limit : 25,
        now,
        publicRoomCodes(await listOnlineRoomSummaries()),
        listedCodes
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
      const denied = await guestGate(req, actor.userId, now);
      if (denied) return denied;

      // An account speaks as its stored profile; only a guest has nothing but what it sends.
      const own = actor.userId.startsWith('acc_') ? await findAccountById(store, actor.userId) : null;
      const res = await sendFriendRequest(
        store,
        presenceTracker,
        {
          sender: {
            userId: actor.userId,
            displayName: safeName(own?.displayName ?? String(senderObj.displayName || body.displayName || 'Player').slice(0, 40)),
            avatar: own?.avatar ?? String(senderObj.avatar || body.avatar || '🐺').slice(0, 16),
            elo: own?.elo,
          },
          targetUserId: typeof body.targetUserId === 'string' ? await claimedUserId(store, body.targetUserId.trim()) : undefined,
        },
        now
      );
      if (!res.ok) return jsonResponse(res, 400);
      hooks?.onSocialEvent?.([res.request.senderId, res.request.receiverId], {
        type: 'friend:updated',
        reason: res.status === 'accepted' ? 'accepted' : 'request_received',
      });
      return jsonResponse({ ...res, request: toPublicFriendRequest(res.request) });
    }

    if (method === 'POST' && pathname === '/api/social/friends/respond') {
      // shortcut: guest ids are unauthenticated; add guest tokens if impersonation becomes a problem.
      if (!disableRateLimits && !checkRateBucket(socialRateMap, clientIp, 30, 60_000)) {
        return jsonResponse({ ok: false, error: 'Thao tác quá nhanh. Vui lòng chờ giây lát.' }, 429);
      }
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const denied = await guestGate(req, actor.userId, now);
      if (denied) return denied;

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
      return jsonResponse({ ...res, request: toPublicFriendRequest(res.request) });
    }

    if (method === 'POST' && pathname === '/api/social/friends/remove') {
      if (!disableRateLimits && !checkRateBucket(socialRateMap, clientIp, 30, 60_000)) {
        return jsonResponse({ ok: false, error: 'Thao tác quá nhanh. Vui lòng chờ giây lát.' }, 429);
      }
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const denied = await guestGate(req, actor.userId, now);
      if (denied) return denied;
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
      if (!disableRateLimits && !checkRateBucket(socialRateMap, `hb:${clientIp}`, 60, 60_000)) {
        return jsonResponse({ ok: false, error: 'Thao tác quá nhanh. Vui lòng chờ giây lát.' }, 429);
      }
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const actor = await verifyActorUserId(req, String(body.userId || ''));
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      // Counting online stays open (a caller without the guest's cookie still gets the number), but it records nothing
      // under an id that is another browser's.
      const denied = await guestGate(req, actor.userId, now);

      const status =
        body.status === 'in_lobby' || body.status === 'in_match' ? body.status : 'online';
      const roomCode =
        typeof body.roomCode === 'string' && body.roomCode.trim()
          ? normalizeRoomCode(body.roomCode)
          : undefined;
      const record = denied
        ? undefined
        : presenceTracker.recordHttpHeartbeat(
            {
              userId: actor.userId,
              displayName: String(body.displayName || 'Player').slice(0, 40),
              avatar: String(body.avatar || '🐺').slice(0, 16),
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

    if (method === 'GET' && pathname === '/api/matches/history') {
      const actor = await verifyActorUserId(req, url.searchParams.get('userId') || '');
      if (!actor.ok) return jsonResponse({ ok: false, error: actor.error }, actor.status);
      const denied = await guestGate(req, actor.userId, now);
      if (denied) return denied;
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

    // 3. GM Rooms API
    if (method === 'GET' && pathname === '/api/gm-rooms') {
      const rooms = await listGMRoomSummaries();
      return jsonResponse({ ok: true, rooms });
    }

    // Asking to be let in from the list: by `ref`, because the asker must not know the code.
    if (method === 'POST' && pathname === '/api/gm-rooms/ask') {
      const parsed = await parseJsonBody(req);
      if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
      const body = parsed.body;
      const str = (v: unknown) => (typeof v === 'string' ? v : '');
      const ref = str(body.ref).slice(0, 64);
      const token = str(body.token).slice(0, 64);
      const user = (body.user || {}) as { id?: unknown; name?: unknown; avatar?: unknown };
      const userId = str(user.id).trim().slice(0, 64);
      if (body.action === 'ask' && !disableRateLimits && !checkRateBucket(socialRateMap, `ask:${clientIp}`, 20, 60_000)) {
        return jsonResponse({ ok: false, code: 'RATE_LIMITED', error: 'Thao tác quá nhanh. Vui lòng chờ giây lát.' }, 429);
      }
      const code = await codeOfGMRef(ref);
      if (!code) return jsonResponse({ ok: true, state: 'closed' });
      return runLockedRoute(`gm_${code}`, async () => {
        const { mgr } = await loadGMRoomManager(code);
        if (body.action === 'status') return jsonResponse({ ok: true, ...mgr.askStatus(ref, userId, token) });
        if (body.action === 'cancel') {
          if (mgr.cancelAsk(ref, userId, token)) {
            await saveGMRoomManager(mgr, code);
            hooks?.onGMRoomMutated?.(code, true);
          }
          return jsonResponse({ ok: true });
        }
        if (await gameClosed()) return closedResponse();
        const result = mgr.ask(
          ref,
          { id: userId, name: str(user.name), avatar: str(user.avatar) },
          { token, device: str(body.device), net: disableRateLimits || clientIp === 'unknown' ? undefined : clientIp }
        );
        if (!result.ok) return jsonResponse(result, result.code === 'TOO_MANY' ? 429 : 400);
        if (result.changed.length) {
          // shortcut: on Netlify this manager holds one room, so a request left in another room waits out its TTL.
          await saveGMRoomManager(mgr, code);
          for (const changed of result.changed) hooks?.onGMRoomMutated?.(changed, true);
        }
        return jsonResponse({ ok: true, ...result.status, token: result.token });
      });
    }

    const gmMatch = /^\/api\/gm-rooms\/([^/]+)\/(.+)$/.exec(pathname);
    if (gmMatch) {
      const code = normalizeRoomCode(decodeURIComponent(gmMatch[1]));
      const tail = gmMatch[2];
      return runLockedRoute(`gm_${code}`, async () => {

      if (method === 'GET' && tail === 'exists') {
        const { mgr } = await loadGMRoomManager(code);
        const room = mgr.getHostState(code);
        if (!(await mayTryCode(clientIp, room ? null : code))) return codesLocked();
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
        if (!mgr.verifyHostSecret(code, hostSecret) && !(await mayTryCode(clientIp, code))) return codesLocked();
        if (!room) return jsonResponse({ ok: false, error: 'Không tìm thấy phòng Quản Trò.' }, 404);
        if (!mgr.verifyHostSecret(code, hostSecret)) {
          return jsonResponse(
            { ok: false, error: 'Chỉ Quản Trò sở hữu phòng mới có quyền xem toàn bộ vai trò.' },
            403
          );
        }
        // A moderator on the HTTP fallback is around as long as it polls.
        const seen = mgr.seeHost(code, Date.now());
        if (seen.changed) {
          await saveGMRoomManager(mgr, code);
          await hooks?.onGMHostSeen?.(code, seen.back);
        }
        return jsonResponse({ ok: true, room, requests: mgr.hostRequests(code) });
      }

      if (method === 'POST' && tail === 'requests') {
        const parsed = await parseJsonBody(req);
        if (!parsed.ok) return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        const { mgr } = await loadGMRoomManager(code);
        if (!mgr.verifyHostSecret(code, readHeader(req, 'x-gm-host-secret'))) {
          return jsonResponse({ ok: false, error: 'Chỉ Quản Trò sở hữu phòng mới được nhận người.' }, 403);
        }
        const ids = Array.isArray(parsed.body.ids) ? parsed.body.ids.slice(0, 20).map(String) : [];
        const accept = parsed.body.accept === true;
        if (accept && (await gameClosed())) return closedResponse();
        if (mgr.decide(code, ids, accept)) {
          await saveGMRoomManager(mgr, code);
          hooks?.onGMRoomMutated?.(code, !accept);
        }
        return jsonResponse({ ok: true, room: mgr.getHostState(code), requests: mgr.hostRequests(code) });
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
        if (!existed && (await gameClosed())) return closedResponse();
        // Somebody else's code answers differently from a free one, so it counts as a wrong code.
        const foreign = existed && !mgr.verifyHostSecret(code, hostSecret);
        if ((foreign || !existed) && !(await mayTryCode(clientIp, foreign ? code : null))) return codesLocked();
        if (
          !existed &&
          !disableRateLimits &&
          !checkRateBucket(roomCreateRateMap, clientIp, ROOM_CREATE_RATE_LIMIT, ROOM_CREATE_RATE_WINDOW_MS)
        ) {
          return jsonResponse(
            { ok: false, code: 'RATE_LIMITED', error: 'Bạn tạo phòng quá nhanh. Vui lòng thử lại sau ít phút.' },
            429
          );
        }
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
            deck: Array.isArray(body.deck) ? (body.deck as never) : undefined,
            playerCount: typeof body.playerCount === 'number' ? body.playerCount : undefined,
            resetMatch: Boolean(body.resetMatch),
            resumed: Boolean(body.resumed),
            // gmRooms validates the value against VALID_RESULTS; undefined keeps the previous result.
            result: body.result as never,
            tale: body.tale,
          },
          existed ? hostSecret : undefined,
          disableRateLimits || clientIp === 'unknown' ? undefined : clientIp
        );
        if (!result.ok) {
          return jsonResponse(result, result.error.includes('Chỉ Quản Trò') ? 403 : 400);
        }
        mgr.seeHost(code, Date.now());
        // Asked until there is one: a guest may get its name, or its cookie, after the room opened.
        if (!mgr.hasHostName(code)) mgr.setHostName(code, await provenHostName(req, result.room.hostId));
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
        if (!mgr.verifyPlayerToken(code, String(user.id || ''), playerToken) && !(await mayTryCode(clientIp, mgr.getHostState(code) ? null : code))) {
          return codesLocked();
        }
        if (!mgr.verifyPlayerToken(code, String(user.id || ''), playerToken) && (await gameClosed())) return closedResponse();
        const result = mgr.joinAsPlayer(
          code,
          {
            id: String(user.id || ''),
            name: String(user.name || ''),
            avatar: typeof user.avatar === 'string' ? user.avatar : undefined,
          },
          {
            seatId: typeof body.seatId === 'string' ? body.seatId : undefined,
            playerToken,
            device: typeof body.device === 'string' ? body.device.slice(0, 64) : undefined,
            net: disableRateLimits || clientIp === 'unknown' ? undefined : clientIp,
          }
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
        if (!mgr.verifyPlayerToken(code, userId, playerToken)) {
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
        if (!mgr.verifyPlayerToken(code, userId, playerToken)) {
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
        if (!mgr.verifyPlayerToken(code, userId, playerToken)) {
          const seat = mgr.removedSeat(code, userId, playerToken);
          if (seat !== null) return jsonResponse({ ok: false, code: 'SEAT_REMOVED', seat, error: `Quản trò đã gỡ máy này khỏi ghế ${seat}.` }, 403);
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
      // Public list: only joinable lobbies; running matches (in_match) stay hidden (persisted snapshots included).
      const rooms = (await listOnlineRoomSummaries()).filter((r) => r.status === 'waiting');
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
          const secret = await getSessionSecret();
          const session = verifySessionToken(rawAuthToken, secret);
          if (!session || session.userId !== cleanUserId) {
            return jsonResponse({ ok: false, error: 'Phiên đăng nhập không hợp lệ.' }, 401);
          }
          if (!(await checkAccountExists(session.userId, session.iat))) {
            return jsonResponse({ ok: false, code: 'SESSION_REVOKED', error: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.' }, 401);
          }
          verifiedAccountUserId = session.userId;
        }

        const providedSecret =
          readHeader(req, 'x-room-player-secret') ??
          (typeof body.playerSecret === 'string' && body.playerSecret.trim()
            ? body.playerSecret.trim()
            : undefined);

        const { mgr } = await loadOnlineRoomManager(code);
        if (cleanUserId.startsWith('acc_') && typeof body.guestSeatId === 'string') {
          // verifiedAccountUserId: the token was checked above for every acc_ id.
          mgr.claimSeat(code, body.guestSeatId, String(body.guestSeatSecret || ''), cleanUserId);
        }
        const existingRoom = mgr.getRoom(code);
        if (
          !existingRoom &&
          body.createIfMissing !== false &&
          !disableRateLimits &&
          !(await (options.roomCreateGate && clientIp !== 'unknown'
            ? options.roomCreateGate(clientIp).catch(() => true)
            : checkRateBucket(roomCreateRateMap, clientIp, ROOM_CREATE_RATE_LIMIT, ROOM_CREATE_RATE_WINDOW_MS)))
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
        const holdsCookie = !cleanUserId.startsWith('acc_') && (await holdsGuest(cleanUserId, readHeader(req, 'cookie')));
        const seated =
          alreadyInRoom && (mgr.verifyPlayerSecret(code, cleanUserId, providedSecret) || verifiedAccountUserId === cleanUserId || holdsCookie);
        if (!seated && (await gameClosed())) return closedResponse();
        // Same rules as the socket path (realtimeCore.ts).
        if (!alreadyInRoom && existingRoom && !existingRoom.isPrivate && body.createIfMissing === true) {
          return jsonResponse({ ok: false, codeTaken: true, error: CODE_TAKEN }, 403);
        }
        if (!seated && (!existingRoom || existingRoom.isPrivate)) {
          const taken = body.createIfMissing !== false && Boolean(existingRoom);
          const wrong = taken || (body.createIfMissing === false && !existingRoom) ? code : null;
          if (!(await mayTryCode(clientIp, wrong))) return codesLocked();
          if (taken) return jsonResponse({ ok: false, codeTaken: true, error: CODE_TAKEN }, 403);
        }
        if (
          alreadyInRoom &&
          mgr.hasPlayerSecret(code, cleanUserId) &&
          !mgr.verifyPlayerSecret(code, cleanUserId, providedSecret) &&
          verifiedAccountUserId !== cleanUserId &&
          !holdsCookie
        ) {
          return jsonResponse(
            { ok: false, error: 'Bạn đang ở phòng này trên máy hoặc tab khác.' },
            403
          );
        }

        if (body.isReconnect === true && mgr.wasKickedWithSecret(code, cleanUserId, providedSecret)) {
          return jsonResponse({ ok: false, kicked: true, error: 'Chủ phòng đã mời bạn ra khỏi phòng.' }, 403);
        }
        if (body.isReconnect === true && mgr.lostLobbySeat(code, cleanUserId, providedSecret)) {
          return jsonResponse({ ok: false, lapsed: true, error: 'Bạn đã mất ghế vì mất kết nối quá lâu.' }, 403);
        }

        const joinRes = mgr.createOrJoinRoom(
          code,
          {
            id: cleanUserId,
            name: ((verifiedAccountUserId && (await profileName(verifiedAccountUserId))) || cleanName).slice(0, 40),
            avatar: String(user.avatar || '🐺').slice(0, 16),
            elo: Number(user.elo) || 1500,
          },
          {
            villageSize: typeof body.villageSize === 'number' ? body.villageSize : undefined,
            mapBiome: body.mapBiome,
            timerConfig:
              body.timerConfig && typeof body.timerConfig === 'object'
                ? (body.timerConfig as {
                    nightActionSec?: number;
                    dayDiscussSec?: number;
                    dayVoteSec?: number;
                  })
                : undefined,
            createIfMissing: body.createIfMissing !== false,
            avatarConfig: body.avatarConfig,
            lang: body.lang === 'en' ? 'en' : body.lang === 'vi' ? 'vi' : undefined,
            net: clientIp,
          }
        );
        if (!joinRes.ok) {
          // As on the socket: a room that closed while the page was away says so.
          if (body.isReconnect === true && !existingRoom) {
            return jsonResponse({ ok: false, roomClosed: true, error: `Phòng ${code} đã bị hủy vì không còn người chơi nào.` }, 410);
          }
          return jsonResponse(joinRes, 400);
        }

        mgr.noteSeating(joinRes.room.code, cleanUserId, providedSecret, holdsCookie);
        const playerSecret = mgr.getOrIssuePlayerSecret(joinRes.room.code, cleanUserId);
        mgr.touchHttp(joinRes.room.code, cleanUserId, now, true);
        hooks?.onRoomJoinedHttp?.(joinRes.room.code, cleanUserId, typeof body.tab === 'string' ? body.tab.slice(0, 16) : '', Number(body.sock) || 0);
        const tickRes = mgr.tickRoom(joinRes.room.code, now);
        await saveOnlineRoomManager(mgr, joinRes.room.code, { eloUpdates: tickRes.eloUpdates });
        if (!joinRes.hushed) hooks?.onRoomMutated?.(joinRes.room.code, 'state');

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
          room: mgr.getSanitizedRoomForUser(joinRes.room.code, cleanUserId, now),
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
        // Without a seat, all this tells is whether an unlisted code exists: a missing one counts as wrong.
        const holdsSeat = mgr.verifyPlayerSecret(code, userId, playerSecret) || mgr.wasKickedWithSecret(code, userId, playerSecret);
        if (!holdsSeat && (!existed || mgr.getRoom(code)?.isPrivate) && !(await mayTryCode(clientIp, existed ? null : code))) return codesLocked();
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
        const touched = mgr.touchHttp(code, userId, now);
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

        if (shardsMerged || tickRes.changed || tickRes.quiet || touched) {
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
          // In a running night a poller coming or going is saved, not announced.
          if (shardsMerged || tickRes.changed || !mgr.isHushed(code)) hooks?.onRoomMutated?.(code, 'state', { hostChanged: tickRes.hostChanged });
        }

        const sanitizedRoom = mgr.getSanitizedRoomForUser(code, userId, now);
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
        // Night picks move without a version bump (nothing may move mid-step): whoever is shown them, the pack
        // and the ghosts, gets the whole answer.
        const nightView = afterMatch?.phase === 'night' ? mgr.getMatchViewForUser(code, userId, now) : null;
        const isUnchanged =
          !nightView?.wolfPackPicks &&
          !nightView?.ghostNightState &&
          !shardsMerged &&
          !tickRes.changed &&
          // Pack and ghost lines do not move the version; the sanitized room holds them only for their readers.
          !sanitizedRoom.chatMessages.some((m) => (m.isWolf || m.isGhost) && m.timestamp > since) &&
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
        // Without a seat, all this tells is whether an unlisted code exists: a missing one counts as wrong.
        const holdsSeat = mgr.verifyPlayerSecret(code, userId, playerSecret) || mgr.wasKickedWithSecret(code, userId, playerSecret);
        if (!holdsSeat && (!existed || mgr.getRoom(code)?.isPrivate) && !(await mayTryCode(clientIp, existed ? null : code))) return codesLocked();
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
        // As on the socket: a host who does things is not idle. (`prove` is the page's own, not the player's.)
        if (action !== 'prove' && action !== 'pose') mgr.markActive(code, userId, now);

        if (action === 'prove') {
          const proven = await holdsGuest(userId, readHeader(req, 'cookie'));
          if (proven) {
            mgr.proveGuest(code, userId);
            await saveOnlineRoomManager(mgr, code);
            // A page proves its seat whenever it comes back: in the night the others must not hear of that, but the
            // proof still has to be saved.
            hooks?.onRoomMutated?.(code, mgr.isHushed(code) ? 'quiet' : 'state');
          }
          return jsonResponse({ ok: true, proven });
        }

        // `friend:invite` for a page whose socket is blocked, with the socket's own checks. Who is a friend is decided
        // where it is delivered.
        if (action === 'invite') {
          const targetUserId = String(body.targetUserId || '').trim().slice(0, 80);
          const room = mgr.getRoom(code)!;
          if (!hooks?.onInvite || !isValidSocialUserId(targetUserId) || !room.participants.some((p) => p.id === userId)) {
            return jsonResponse({ ok: false, error: 'Chưa gửi được lời mời.' }, 400);
          }
          if (!userId.startsWith('acc_') && !mgr.isProvenGuest(code, userId) && !(await holdsGuest(userId, readHeader(req, 'cookie')))) {
            return jsonResponse({ ok: false, error: 'Chưa gửi được lời mời.' }, 403);
          }
          // As on the socket: a repeat within 1.5 s, or somebody already at the table, is dropped without a word.
          const fresh = disableRateLimits || checkRateBucket(socialRateMap, `invite:${code}:${userId}:${targetUserId}`, 1, 1500);
          if (fresh && !room.participants.some((p) => p.id === targetUserId)) {
            if (mgr.pardon(code, userId, targetUserId)) {
              await saveOnlineRoomManager(mgr, code);
              hooks.onRoomMutated?.(code, 'quiet');
            }
            hooks.onInvite(code, userId, targetUserId);
          }
          return jsonResponse({ ok: true });
        }

        const beforeMatch = mgr.getMatchState(code);
        const beforePhase = beforeMatch?.phase;
        const beforeStep = beforeMatch?.nightStepIndex;
        const beforeRound = beforeMatch?.round;

        if (action === 'leave') {
          // Moving to another room gives back a lobby chair, never a seat in a running match.
          const match = mgr.getMatchState(code);
          if (body.lobbyOnly && mgr.getRoom(code)?.status === 'in_match' && match && match.phase !== 'game_over') {
            return jsonResponse({ ok: true, left: false, serverNow: now });
          }
          const left = mgr.leaveRoom(code, userId);
          presenceTracker.updateUserStatus(userId, { status: 'online', roomCode: null }, now);
          await saveOnlineRoomManager(mgr, code);
          if (left.deleted || !left.hushed) {
            hooks?.onRoomMutated?.(code, left.deleted ? 'deleted' : 'state', {
              hostChanged: left.hostChanged,
              closedReason: left.closedReason,
            });
          }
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
              noBob: Boolean(poseObj.noBob),
            },
            now
          );
          if (!res.ok) return jsonResponse(res, 400);
          hooks?.onRoomPose?.(code, res.pose);
          return jsonResponse({ ok: true, pose: res.pose, serverNow: now });
        }

        let hushedGatePress = false;
        let hookKind: 'state' | 'match_started' | 'kicked' | 'chat' | 'prop' | 'emote' | 'votes' = 'state';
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
            rolePool?: unknown;
            mapBiome?: unknown;
            isPrivate?: unknown;
          };
          const res = mgr.updateConfig(code, userId, cfg);
          if (!res.ok) return jsonResponse(res, 400);
        } else if (action === 'start') {
          const res = mgr.startMatch(code, userId, { now, net: await aiNet(clientIp) });
          if (!res.ok) return jsonResponse(res, 400);
          hookKind = 'match_started';
        } else if (action === 'back_to_lobby') {
          const res = mgr.backToRoom(code, userId, now);
          if (!res.ok) return jsonResponse(res, 400);
        } else if (action === 'restart') {
          const res = mgr.restartMatch(code, userId, { now, net: await aiNet(clientIp) });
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
            isWolf: Boolean(rawMsg.isWolf),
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
            id: String(ev.id || `prop_${now}_${Math.random().toString(36).slice(2, 6)}`).slice(0, 64),
            propType: ev.propType,
            fromPlayerId: userId,
            targetPlayerId: String(ev.targetPlayerId).slice(0, 64),
            timestamp: now,
          };
          const res = mgr.recordProp(code, propEvent);
          if (!res.ok) return jsonResponse(res, 403);
          hookKind = 'prop';
          hookExtra = { propEvent };
        } else if (action === 'emote') {
          const ev = (body.event && typeof body.event === 'object' ? body.event : {}) as Partial<RealtimeEmoteEvent>;
          if (!ev.emote || !VALID_EMOTE_IDS.has(ev.emote)) {
            return jsonResponse({ ok: false, error: 'Biểu cảm không hợp lệ.' }, 400);
          }
          const res = mgr.recordEmote(code, {
            id: String(ev.id || `emote_${now}_${Math.random().toString(36).slice(2, 6)}`).slice(0, 64),
            playerId: userId,
            emote: ev.emote,
            timestamp: now,
          });
          if (!res.ok) return jsonResponse(res, 403);
          hookKind = 'emote';
          hookExtra = { emoteEvent: res.event };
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
        } else if (action === 'here') {
          // Nothing changed (the night), or a hush: nobody else is told.
          hushedGatePress = !mgr.markHere(code, userId) || mgr.getMatchState(code)?.gate?.hushUntil !== undefined;
        } else if (action === 'gate_ready') {
          const res = mgr.submitGateReady(code, userId, String(body.gate || ''), Number(body.round), now);
          if (!res.ok) return jsonResponse(res, 400);
          // A repeat press changed nothing: like the socket path, the table hears nothing.
          hushedGatePress = Boolean(res.hushed) || !res.changed;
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
        if (isSilentMidStepNightAction) {
          hooks?.onRoomMutated?.(code, 'night_pick', { nightPick: { userId, actionType: String(body.actionType) } });
        } else if (!hushedGatePress) {
          hooks?.onRoomMutated?.(code, hookKind, hookExtra);
        }
        // The action's own tick may have moved the phase: a ballot or a line alone leaves sockets and voice channels behind.
        if (tickRes.changed && (hushedGatePress || ['votes', 'chat', 'prop', 'emote'].includes(hookKind))) {
          hooks?.onRoomMutated?.(code, 'state', { hostChanged: tickRes.hostChanged });
        }

        return jsonResponse({
          ok: true,
          room: mgr.getSanitizedRoomForUser(code, userId, now),
          matchView: mgr.getMatchViewForUser(code, userId, now),
          recentProps: mgr.getRecentProps(code),
          recentEmotes: mgr.getRecentEmotes(code),
          serverNow: now,
        });
      }

      return jsonResponse({ ok: false, error: 'API endpoint not found.' }, 404);
      });
    }

    return jsonResponse({ ok: false, error: 'API endpoint not found.' }, 404);
  }

  return {
    handleRequest,
  };
}
