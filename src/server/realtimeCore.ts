import {
  findAccountById,
  resolveClusterSessionSecret,
  verifySessionToken,
  tokenOutlived,
} from './auth.ts';
import { GAME_CLOSED, GAME_CLOSED_TEXT, readClosed } from './gameClosed.ts';
import { CODE_TAKEN, CODES_LOCKED, netKey, takeCodeTry } from './loginLimits.ts';
import {
  type HostChangeInfo,
  localizeChatMessage,
  mergeOpenRoomSummaries,
  type OpenRoomSummary,
  safeClientChatId,
  normalizeRoomCode,
  type RealtimeChatMessage,
  type RealtimeEmoteEvent,
  type RealtimeEmoteId,
  type RealtimePlayerPose,
  type RealtimePropEvent,
  RealtimeRoomManager,
  type StoredOnlineRoomSnapshot,
} from './realtimeRooms.ts';
import { GMRoomManager, type StoredGMRoomSnapshot } from './gmRooms.ts';
import type { StateStore } from './stateStore.ts';
import type { Language } from '../types/game.ts';
import { canSeeWolfChat } from '../game/chatChannels.ts';
import { createApiRouter } from './apiRouter.ts';
import { checkGuestKey, guestCookies, holdsGuestKey } from './guestKey.ts';
import { parseClientJson } from './names.ts';
import type { AdminEnv } from './adminApi.ts';
import { aiNetHash, createAiService, createLocalAiSource, type AiBudgetSource, type LocalAiSource, type WorkersAiRun } from './aiService.ts';
import type { BotTyping } from '../game/botMind.ts';
import { createOnlineBotAi, humanNightThinkMs } from './onlineBotAi.ts';
import { REPLY_QUIET_MS } from '../game/replyLane.ts';
import { areFriends, isValidSocialUserId, PresenceTracker, publicRoomCodes } from './socialStore.ts';
import { buildOnlineMatchRecords, isInPack, OUT_SHOWN_MS, type EloUpdateEntry, type OnlineNightActionType, type OwedRating } from './onlineMatchEngine.ts';
import { type MatchHistoryRecord } from './socialStore.ts';
import { recordOnlineResults } from './guestClaim.ts';

export const WS_OPEN = 1;

export interface PersistedSfuSession {
  sessionId: string;
  trackName: string | null;
  mid: string | null;
  channel: VoiceChannel;
  publishId: string | null;
  pulled?: string[];
}

export interface PersistedSocketAttachment {
  clientIp: string;
  connectedAt?: number;
  /** Guest-id cookies from the upgrade request (see guestKey.ts). */
  cookie?: string;
  /** Last guest id this socket passed the cookie check for. */
  guestOk?: string;
  roomCode?: string | null;
  userId?: string | null;
  authUserId?: string | null;
  voiceChannel?: VoiceChannel | null;
  /** The second voice link (see `voiceRights`) and its SFU session. */
  side?: { channel: VoiceChannel; sfu: PersistedSfuSession | null } | null;
  /** SFU session survives DO hibernation (the in-memory map is lost on eviction). */
  sfu?: PersistedSfuSession | null;
  presence?: {
    userId: string;
    displayName: string;
    avatar: string;
    elo?: number;
    status?: 'online' | 'in_lobby' | 'in_match';
    roomCode?: string;
  } | null;
  gmHost?: { code: string; hostSecret?: string } | null;
  gmPlayer?: { code: string; userId: string; playerToken: string; ref?: string } | null;
  /** The shown page pings at least this often (from `room:join` or `ping`); unset while hidden and on older pages. */
  beatMs?: number;
  /** When the page last said it is visible with a beat: survives hibernation so a stale auto-ping cannot drop it. */
  beatAt?: number;
  /** Which page, and which of its room sockets, this is (from `room:join`). */
  tab?: string;
  sockSeq?: number;
  /** The server gave this socket up; it must not be woken back into anything. */
  dropped?: boolean;
}

export interface CoreSocket {
  readyState: number;
  send(s: string): void;
  close(code?: number, reason?: string): void;
  ping?(): void;
  terminate?(): void;
  /** When a ping last came that the host answered by itself, without running us. */
  lastPingAt?(): number;
  onAttachmentChange?(att: PersistedSocketAttachment): void;
}

type VoiceChannel = 'living' | 'ghost' | 'wolf';

interface SocketMeta {
  roomCode: string | null;
  userId: string | null;
  authUserId: string | null;
  presenceUserId: string | null;
  voiceChannel: VoiceChannel | null;
  sideChannel: VoiceChannel | null;
  lastPoseAt: number;
  /** Per-connection id: rate limits keyed on it cannot be dodged by swapping userId on one socket. */
  sockKey: number;
  /** Token bucket over every inbound message + count of dropped ones since the bucket last recovered. */
  msgTokens: number;
  msgAt: number;
  msgDropped: number;
  /** Separate, slower bucket for messages that change room state (each costs a storage write). */
  actTokens: number;
  actAt: number;
  poseFlipAt: number;
  poseFlipCount: number;
  /** When each friend was last asked over, on this socket. */
  lastInviteAt?: Map<string, number>;
  clientIp: string;
  connectedAt: number;
  /** Last message from this socket; unset until one arrives. */
  seenAt?: number;
  /** Set only by a shown page that keeps the promise: older and hidden ones are never dropped for silence. */
  beatMs?: number;
  /** When the page last reported visible with a beat (persisted alongside beatMs). */
  beatAt?: number;
  /** Last ping that reached the server's own handler. */
  pingAt?: number;
  tab?: string;
  sockSeq?: number;
  cookie?: string;
  /** Claims a guest id whose cookie it does not hold: it gets no room invites. */
  /** Re-binding this id skips the check: the upgrade cookie may predate the one the id was claimed with. */
  guestOk?: string;
  isAlive: boolean;
  presencePayload?: PersistedSocketAttachment['presence'];
  gmHost?: { code: string; hostSecret?: string } | null;
  gmPlayer?: { code: string; userId: string; playerToken: string; ref?: string } | null;
}

export interface DiskSnapshotPayload {
  version: 1;
  savedAt: number;
  onlineRooms: StoredOnlineRoomSnapshot[];
  gmRooms: StoredGMRoomSnapshot[];
}

export interface RealtimeCoreOptions {
  store: StateStore;
  roomOptions?: {
    hostDisconnectGraceMs?: number;
    participantDisconnectGraceMs?: number;
    emptyMatchGraceMs?: number;
    lobbyHostGraceMs?: number;
    emptyLobbyTtlMs?: number;
    hostAfkTransferMs?: number;
  };
  disableRateLimits?: boolean;
  quotaCaps?: boolean;
  /** How long the first village voice lists after dawn are held back, to go out together (tests shorten it). */
  dawnVoiceHoldMs?: number;
  initialSnapshot?: Partial<DiskSnapshotPayload> | null;
  saveSnapshot?: (p: DiskSnapshotPayload) => void | Promise<void>;
  snapshotDebounceMs?: number;
  /** Keep snapshot phase clocks untouched (hibernation wake) and disable background setTimeout on save. */
  preservePhaseClocks?: boolean;
  noSnapshotTimer?: boolean;
  onScheduleAlarm?: () => void;
  /** Bot work has finished outside any event, after its snapshot write: the next due time may have moved. */
  onBotWorkDone?: () => void;
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  poseMinIntervalMs?: number;
  turn?: { keyId: string; apiToken: string };
  sfu?: { appId: string; appSecret: string };
  /** Step 4 per-room DO integration hooks. */
  /** May this network open another room? A room's own server cannot count that, so the Hub does. */
  roomCreateGate?: (net: string) => Promise<boolean>;
  /** Wrong room codes per network (takeCodeTry), in the Hub for per-room DOs; the core's own store otherwise. */
  codeGate?: (net: string, wrong: string | null) => Promise<boolean>;
  /** Is this code on a directory held elsewhere (per-room DOs)? Friends are only told listed codes. */
  isExternalRoomListed?: (code: string) => boolean;
  sessionSecretProvider?: () => Promise<string>;
  isClosed?: () => Promise<boolean>;
  profileName?: (userId: string) => Promise<string | undefined>;
  /** Overrides account existence verification (e.g., GameRoom RPC to GlobalHub). */
  verifyAccountExists?: (userId: string, issuedAt: number) => Promise<boolean>;
  /** Overrides the guest-cookie proof (per-room DOs: the claims live in GlobalHub). */
  holdsGuest?: (userId: string, cookie: string | undefined) => Promise<boolean>;
  applyElo?: (
    roomCode: string,
    matchKey: string,
    entries: EloUpdateEntry[],
    matchRecords?: Array<Omit<MatchHistoryRecord, 'id'>>
  ) => Promise<void>;
  /** A rejected report is sent again (see syncDirectory). */
  onRoomDirectoryChange?: (code: string, summary: OpenRoomSummary | null) => unknown;
  onForwardUserEvent?: (targetUserId: string, payload: Record<string, unknown>) => void;
  extraOpenRoomsProvider?: () => OpenRoomSummary[];
  pinnedRoomCode?: () => string | null;
  /** Sessions were revoked: rooms held elsewhere (per-room DOs) have to hear it too. */
  onAccountRevoked?: (userId: string, changedAt: number, release?: boolean) => void;
  rejectDirectRoomJoin?: boolean;
  /** Bot AI: budget source (defaults to the store; per-room DOs claim from the Hub), Workers AI binding, admin secrets. */
  ai?: { source?: AiBudgetSource; runWorkersAi?: WorkersAiRun; adminEnv?: () => AdminEnv };
}

export interface CoreConnectionHandlers {
  onMessage(raw: string): Promise<void> | void;
  onClose(): Promise<void> | void;
  onPong(): void;
}

export interface RealtimeCoreHandle {
  apiRouter: ReturnType<typeof createApiRouter>;
  roomManager: RealtimeRoomManager;
  gmRoomManager: GMRoomManager;
  presenceTracker: PresenceTracker;
  onConnection(ws: CoreSocket, clientIp: string, cookie?: string): CoreConnectionHandlers;
  rehydrateSocket(ws: CoreSocket, att: PersistedSocketAttachment): CoreConnectionHandlers;
  tick(now?: number): Promise<void>;
  getNextAlarmAt(now?: number): number | null;
  heartbeat(): void;
  /** Store-backed AI settings/usage (Hub RPC for per-room DOs, admin API). */
  aiSource: LocalAiSource;
  /** urgentOnly: skip when only low-value changes (chat/props) are pending; the alarm flushes those later. */
  flushSnapshotsNow(onlyIfDirty?: boolean, urgentOnly?: boolean): Promise<boolean>;
  broadcastOpenRooms(changedCode?: string): void;
  deliverUserEvent(targetUserId: string, payload: Record<string, unknown>): Promise<void>;
  /** Puts the account's older sessions out of every room this core holds. */
  revokeAccount(userId: string, changedAt: number, release?: boolean): Promise<void>;
  closeAll(): void;
  ready: Promise<void>;
}

const WS_JOIN_DEADLINE_MS = 15_000;
// Humans click a few times a second at most; 2/s sustained keeps one socket far from the daily write quota.
const WS_ACT_BURST = 200;
const WS_ACT_RATE_PER_SEC = 2;
const WS_ACT_TYPES = new Set(['room:vote', 'room:night_action', 'room:day_ready', 'room:gate_ready', 'room:set_lang', 'room:config', 'room:add_bot', 'room:fill_bots', 'room:kick', 'room:start', 'room:restart', 'room:back_to_lobby', 'room:advance_phase', 'friend:invite']);
/** presence:identify, a minute: a tab sends one on connect and on each change of screen. Over it, ignored. */
export const WS_IDENTIFY_PER_SOCKET = 40;
export const WS_IDENTIFY_PER_NET = 600;
const VALID_EMOTE_IDS = new Set<RealtimeEmoteId>(['wave', 'accuse', 'clap', 'laugh', 'panic', 'dance']);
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

const WS_ROOM_CREATE_WINDOW_MS = 60_000;
const WS_ROOM_CREATE_LIMIT = 25;
const WS_CHAT_WINDOW_MS = 10_000;
const WS_CHAT_LIMIT = 15;
// Per-connection budget for ALL inbound messages (pose runs ~25Hz, so real gameplay stays far below this).
const LAZY_SNAPSHOT_MS = 3000;
const ELO_MAX_ATTEMPTS = 5;
const ELO_RETRY_BASE_MS = 5000;
const WS_MSG_RATE_PER_SEC = 60;
const WS_MSG_BURST = 120;
const WS_MSG_DROPS_BEFORE_CLOSE = 200;
const WS_POSE_FLIPS_PER_SEC = 5;
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const textEncoder = new TextEncoder();

export interface VoiceIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const BASE_STUN_SERVERS: ReadonlyArray<VoiceIceServer> = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];
const TURN_TTL_SEC = 14_400;
const TURN_REFRESH_WINDOW_MS = 3_600_000;
const PORT_53_REGEX = /:53(?:\/|\?|$)/;

function sanitizeTurnIceServers(raw: unknown): VoiceIceServer[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const out: VoiceIceServer[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    let cleanUrls: string | string[] | null = null;
    if (typeof obj.urls === 'string') {
      const trimmed = obj.urls.trim();
      if (trimmed && !PORT_53_REGEX.test(trimmed)) {
        cleanUrls = trimmed;
      }
    } else if (Array.isArray(obj.urls)) {
      const kept = obj.urls
        .filter((u): u is string => typeof u === 'string')
        .map((u) => u.trim())
        .filter((u) => u.length > 0 && !PORT_53_REGEX.test(u));
      if (kept.length > 0) {
        cleanUrls = kept;
      }
    }
    if (!cleanUrls) continue;
    const entry: VoiceIceServer = { urls: cleanUrls };
    if (typeof obj.username === 'string' && obj.username) {
      entry.username = obj.username;
    }
    if (typeof obj.credential === 'string' && obj.credential) {
      entry.credential = obj.credential;
    }
    out.push(entry);
  }
  return out;
}

export function createRealtimeCore(opts: RealtimeCoreOptions): RealtimeCoreHandle {
  const maxConnections = opts.maxConnections ?? 60;
  // 40: a 20-player room behind one NAT (home/cafe wifi) plus extra tabs/mic sessions; lower if abused.
  const maxConnectionsPerIp = opts.maxConnectionsPerIp ?? 40;
  const poseMinIntervalMs = Math.max(20, opts.poseMinIntervalMs ?? 75);

  // shortcut: shared TURN credential cached per hub instance, refresh <1h left; upgrade to per-user TURN credentials if revocation per user is needed
  let cachedTurnServers: VoiceIceServer[] | null = null;
  let cachedTurnExpiresAt = 0;
  let inFlightTurnFetch: Promise<VoiceIceServer[]> | null = null;

  async function getTurnIceServers(): Promise<VoiceIceServer[]> {
    const turn = opts.turn;
    if (!turn?.keyId || !turn?.apiToken) return [];
    const now = Date.now();
    if (cachedTurnServers && cachedTurnExpiresAt - now >= TURN_REFRESH_WINDOW_MS) {
      return cachedTurnServers;
    }
    if (inFlightTurnFetch) {
      return inFlightTurnFetch;
    }

    inFlightTurnFetch = (async () => {
      try {
        const res = await fetch(
          `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turn.keyId)}/credentials/generate-ice-servers`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${turn.apiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ttl: TURN_TTL_SEC }),
            signal: AbortSignal.timeout(4000),
          }
        );
        if (!res.ok) return [];
        const data = (await res.json()) as { iceServers?: unknown };
        const cleaned = sanitizeTurnIceServers(data?.iceServers);
        cachedTurnServers = cleaned;
        cachedTurnExpiresAt = Date.now() + TURN_TTL_SEC * 1000;
        return cleaned;
      } catch {
        return [];
      } finally {
        inFlightTurnFetch = null;
      }
    })();

    return inFlightTurnFetch;
  }

  async function resolveVoiceIceServers(): Promise<VoiceIceServer[]> {
    const turnServers = await getTurnIceServers();
    return [...BASE_STUN_SERVERS, ...turnServers];
  }

  const roomManager = new RealtimeRoomManager({
    hostDisconnectGraceMs: opts.roomOptions?.hostDisconnectGraceMs,
    participantDisconnectGraceMs: opts.roomOptions?.participantDisconnectGraceMs,
    emptyMatchGraceMs: opts.roomOptions?.emptyMatchGraceMs,
    lobbyHostGraceMs: opts.roomOptions?.lobbyHostGraceMs,
    emptyLobbyTtlMs: opts.roomOptions?.emptyLobbyTtlMs,
    hostAfkTransferMs: opts.roomOptions?.hostAfkTransferMs,
  });
  const gmRoomManager = new GMRoomManager();
  const presenceTracker = new PresenceTracker();
  const aiSource = createLocalAiSource(opts.store);
  const aiService = createAiService({ source: opts.ai?.source ?? aiSource, runWorkersAi: opts.ai?.runWorkersAi });
  roomManager.botAi = createOnlineBotAi({
    ai: aiService,
    rooms: roomManager,
    nightThinkMs: humanNightThinkMs,
    replyQuietMs: REPLY_QUIET_MS,
    paceMs: (ms) => ms,
    onChange(code, what) {
      if (what.typing) return broadcastTyping(code, what.typing);
      scheduleSnapshotSave(true);
      // A hibernating room flushes after socket events and alarms; a bot speaks from its own timer, after which
      // there may be neither. This pending timer keeps the object awake until the write, one for lines close together.
      if (opts.noSnapshotTimer) {
        botFlushTimer ??= setTimeout(() => {
          botFlushTimer = null;
          void flushSnapshotsNow(true).then(botWorkDone);
        }, LAZY_SNAPSHOT_MS);
      }
      if (what.chat) broadcastChatToRoom(code, what.chat);
      else if (what.emote) broadcastToRoom(code, { type: 'room:emote', code, event: what.emote });
      else if (what.prop) broadcastToRoom(code, { type: 'room:prop', code, event: what.prop });
      else if (what.state) broadcastRoomState(code, 'room:state');
    },
    onIdle: () => botWorkDone(),
  });
  // While a flush is pending, its own timer reports: an alarm armed for that write would cost a row and a wake.
  function botWorkDone() {
    if (!botFlushTimer) opts.onBotWorkDone?.();
  }

  if (opts.initialSnapshot && opts.initialSnapshot.version === 1) {
    if (Array.isArray(opts.initialSnapshot.onlineRooms)) {
      roomManager.importAllSnapshots(
        opts.initialSnapshot.onlineRooms,
        Date.now(),
        opts.initialSnapshot.savedAt,
        { preservePhaseClocks: opts.preservePhaseClocks }
      );
    }
    if (Array.isArray(opts.initialSnapshot.gmRooms)) {
      gmRoomManager.importAllSnapshots(opts.initialSnapshot.gmRooms);
    }
  }

  let sessionSecret: string | null = null;
  const sessionSecretReady = (
    opts.sessionSecretProvider ? opts.sessionSecretProvider() : resolveClusterSessionSecret(opts.store)
  ).then((secret) => {
    sessionSecret = secret;
    return secret;
  });
  /** The starter's network as the AI budget counts it; an unknown address is not lumped into one shared network. */
  const aiNet = async (ip: string): Promise<string | undefined> =>
    ip && ip !== 'unknown' ? aiNetHash(ip, await sessionSecretReady) : undefined;

  // Per-room serialized execution queue: prevents concurrent WS/HTTP mutations and 1s tick from interleaving
  const roomLocks = new Map<string, Promise<void>>();
  function withRoomLock<T>(rawCode: string, fn: () => Promise<T> | T): Promise<T> {
    const key = normalizeRoomCode(rawCode) || '__global__';
    const prev = roomLocks.get(key) ?? Promise.resolve();
    const run = prev.then(
      () => fn(),
      () => fn()
    );
    const tail = run.then(
      () => {
        if (roomLocks.get(key) === tail) roomLocks.delete(key);
      },
      () => {
        if (roomLocks.get(key) === tail) roomLocks.delete(key);
      }
    );
    roomLocks.set(key, tail);
    return run;
  }

  // Debounced atomic snapshot persistence
  let snapshotTimer: ReturnType<typeof setTimeout> | null = null;
  let snapshotDirty = false;
  // Set by anything except plain chat/props; hibernating DOs flush these immediately, the rest waits for the alarm.
  let snapshotUrgent = false;
  let lazyFlushAt: number | null = null;
  let botFlushTimer: ReturnType<typeof setTimeout> | null = null;
  // Sync callers (Express fs write, tests) finish before this returns; async savers (DO storage) are awaited via the promise.
  function flushSnapshotsNow(onlyIfDirty = false, urgentOnly = false): Promise<boolean> {
    if (onlyIfDirty && (!snapshotDirty || (urgentOnly && !snapshotUrgent))) return Promise.resolve(false);
    snapshotUrgent = false;
    lazyFlushAt = null;
    if (snapshotTimer) {
      clearTimeout(snapshotTimer);
      snapshotTimer = null;
    }
    snapshotDirty = false;
    if (!opts.saveSnapshot) return Promise.resolve(false);
    try {
      const res = opts.saveSnapshot({
        version: 1,
        savedAt: Date.now(),
        onlineRooms: roomManager.exportAllSnapshots(),
        gmRooms: gmRoomManager.exportAllSnapshots(),
      });
      return Promise.resolve(res).then(
        () => true,
        (err) => {
          console.error('snapshot save failed', err);
          snapshotDirty = snapshotUrgent = true; // the next flush retries
          return true;
        }
      );
    } catch (err) {
      console.error('snapshot save failed', err);
      snapshotDirty = snapshotUrgent = true;
      return Promise.resolve(true);
    }
  }

  function scheduleSnapshotSave(lazy = false) {
    opts.onScheduleAlarm?.();
    if (!opts.saveSnapshot) return;
    snapshotDirty = true;
    if (!lazy) snapshotUrgent = true;
    if (opts.noSnapshotTimer) {
      if (lazy && lazyFlushAt === null) lazyFlushAt = Date.now() + LAZY_SNAPSHOT_MS;
      return;
    }
    if (snapshotTimer) return;
    snapshotTimer = setTimeout(() => {
      snapshotTimer = null;
      void flushSnapshotsNow();
    }, opts.snapshotDebounceMs ?? 1200);
  }

  // Simple sliding-window rate bucket for WS actions
  const wsRoomCreateRateMap = new Map<string, { count: number; resetAt: number }>();
  const wsChatRateMap = new Map<string, { count: number; resetAt: number }>();
  const wsIdentifyRateMap = new Map<string, { count: number; resetAt: number }>();
  function checkWsRateBucket(
    bucket: Map<string, { count: number; resetAt: number }>,
    key: string,
    limit: number,
    windowMs: number
  ): boolean {
    if (opts.disableRateLimits) return true;
    const now = Date.now();
    if (bucket.size > 1000) {
      for (const [k, v] of bucket.entries()) {
        if (now >= v.resetAt) bucket.delete(k);
      }
    }
    const entry = bucket.get(key);
    if (!entry || now >= entry.resetAt) {
      bucket.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  }

  async function mayCreateRoom(net: string): Promise<boolean> {
    if (opts.roomCreateGate && net !== 'unknown' && !opts.disableRateLimits) return opts.roomCreateGate(net).catch(() => true);
    return checkWsRateBucket(wsRoomCreateRateMap, net, WS_ROOM_CREATE_LIMIT, WS_ROOM_CREATE_WINDOW_MS);
  }

  async function mayTryCode(net: string, wrong: string | null): Promise<boolean> {
    if (opts.disableRateLimits || net === 'unknown') return true;
    const gate = opts.codeGate ?? ((n: string, c: string | null) => takeCodeTry(opts.store, n, c, Date.now()));
    return gate(net, wrong).catch(() => true);
  }

  interface SfuSessionEntry {
    sessionId: string;
    trackName: string | null;
    mid: string | null;
    channel: VoiceChannel;
    publishId: string | null;
    /** Mids pulled into this session: closed with it, or a dead Wolf keeps hearing the pack. */
    pulled?: string[];
  }
  /** A socket holds the main voice link, plus at most one second link (see `voiceRights`). */
  type VoiceLink = 'main' | 'side';

  const socketMeta = new Map<CoreSocket, SocketMeta>();
  const ipConnectionCounts = new Map<string, number>();
  const roomSockets = new Map<string, Set<CoreSocket>>();
  const userSockets = new Map<string, Set<CoreSocket>>();
  const gmHostSockets = new Map<string, Set<CoreSocket>>();
  // Host secret each socket subscribed with, re-verified on every broadcast (room may have been recreated under the same code).
  const gmHostSecrets = new WeakMap<CoreSocket, string | undefined>();
  // `ref`: the phone is still waiting to be let in, and knows the room only by it.
  const gmPlayerSockets = new Map<
    string,
    Map<CoreSocket, { userId: string; playerToken: string; ref?: string }>
  >();
  const sfuSessions = new Map<string, Map<string, SfuSessionEntry>>();
  const sideSessions = new Map<string, Map<string, SfuSessionEntry>>();
  const sessionsOf = (link: VoiceLink) => (link === 'side' ? sideSessions : sfuSessions);
  const channelOn = (meta: SocketMeta, link: VoiceLink) => (link === 'side' ? meta.sideChannel : meta.voiceChannel);
  const setChannel = (meta: SocketMeta, link: VoiceLink, channel: VoiceChannel | null) => {
    if (link === 'side') meta.sideChannel = channel;
    else meta.voiceChannel = channel;
  };

  function sfuFetch(path: string, method: 'POST' | 'PUT', body?: unknown): Promise<Response> {
    const sfu = opts.sfu!;
    const url = `https://rtc.live.cloudflare.com/v1/apps/${encodeURIComponent(sfu.appId)}${path}`;
    return fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${sfu.appSecret}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(5000),
    });
  }

  // Cloudflare reclaims idle SFU sessions/tracks (~30s without media); the client must rebuild, not retry blindly.
  function isSfuSessionGone(status: number): boolean {
    return status === 404 || status === 410;
  }

  /** Random, not counted: a gap in a counter would tell the village how many hidden channels published. */
  const newPublishId = () => `pub_${Date.now().toString(36)}_${Math.floor(1e8 + Math.random() * 9e8)}`;

  function closeSfuTracks(sessionId: string, mids: string[]) {
    if (!mids.length || !opts.sfu?.appId || !opts.sfu?.appSecret) return;
    void sfuFetch(`/sessions/${encodeURIComponent(sessionId)}/tracks/close`, 'PUT', {
      tracks: mids.map((mid) => ({ mid })),
      force: true,
    }).catch(() => {});
  }

  function dropSfuSession(code: string, userId: string, bestEffortClose = true, link: VoiceLink = 'main') {
    const rooms = sessionsOf(link);
    const roomMap = rooms.get(code);
    if (!roomMap) return;
    const entry = roomMap.get(userId);
    if (!entry) return;
    roomMap.delete(userId);
    if (roomMap.size === 0) rooms.delete(code);
    for (const s of roomSockets.get(code) ?? []) {
      if (socketMeta.get(s)?.userId === userId) syncSocketAttachment(s);
    }
    if (bestEffortClose) closeSfuTracks(entry.sessionId, [...(entry.mid ? [entry.mid] : []), ...(entry.pulled ?? [])]);
  }

  function dropVoiceSessions(code: string, userId: string) {
    dropSfuSession(code, userId, true, 'main');
    dropSfuSession(code, userId, true, 'side');
  }

  function sendJson(ws: CoreSocket, payload: Record<string, unknown>) {
    if (ws.readyState === WS_OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function sendToUser(userId: string, payload: Record<string, unknown>) {
    const sockets = userSockets.get(userId);
    if (!sockets || sockets.size === 0) return;
    const serialized = JSON.stringify(payload);
    for (const sock of sockets) {
      if (sock.readyState === WS_OPEN) {
        sock.send(serialized);
      }
    }
  }

  /** A room invite pops up on the other screen, so it only travels between friends. */
  async function deliverUserEvent(targetUserId: string, payload: Record<string, unknown>): Promise<void> {
    if (payload.type === 'friend:invite' && !(await areFriends(opts.store, String(payload.fromUserId ?? ''), targetUserId))) return;
    sendToUser(targetUserId, payload);
  }

  /** The invite as the friend gets it, from the sender's seat. The friendship is checked where it is delivered. */
  function forwardInvite(roomCode: string, fromUserId: string, targetUserId: string) {
    const sender = roomManager.getRoom(roomCode)?.participants.find((p) => p.id === fromUserId);
    if (!sender) return;
    const payload = {
      type: 'friend:invite',
      fromUserId,
      fromName: String(sender.name || 'Player').slice(0, 40),
      fromAvatar: String(sender.avatar || '🐺').slice(0, 16),
      roomCode,
      sentAt: Date.now(),
    };
    return opts.onForwardUserEvent ? opts.onForwardUserEvent(targetUserId, payload) : deliverUserEvent(targetUserId, payload);
  }

  function syncSocketAttachment(ws: CoreSocket) {
    const meta = socketMeta.get(ws);
    if (!meta || !ws.onAttachmentChange) return;
    ws.onAttachmentChange({
      clientIp: meta.clientIp,
      connectedAt: meta.connectedAt,
      cookie: meta.cookie,
      guestOk: meta.guestOk,
      roomCode: meta.roomCode,
      userId: meta.userId,
      authUserId: meta.authUserId,
      voiceChannel: meta.voiceChannel,
      sfu:
        meta.roomCode && meta.userId ? (sfuSessions.get(meta.roomCode)?.get(meta.userId) ?? null) : null,
      side:
        meta.sideChannel && meta.roomCode && meta.userId
          ? { channel: meta.sideChannel, sfu: sideSessions.get(meta.roomCode)?.get(meta.userId) ?? null }
          : null,
      presence: meta.presencePayload ?? null,
      gmHost: meta.gmHost ?? null,
      gmPlayer: meta.gmPlayer ?? null,
      beatMs: meta.beatMs,
      beatAt: meta.beatAt,
      tab: meta.tab,
      sockSeq: meta.sockSeq,
    });
  }

  async function bindSocketPresence(
    ws: CoreSocket,
    user: {
      userId: string;
      displayName: string;
      avatar: string;
      elo?: number;
      status?: 'online' | 'in_lobby' | 'in_match';
      roomCode?: string;
    }
  ) {
    const meta = socketMeta.get(ws);
    if (!meta || !isValidSocialUserId(user.userId)) return;
    // A guest id is public: unless this browser's cookie goes with it, it neither speaks for that guest nor gets its
    // invites. (Accounts were already checked against their token.)
    if (!user.userId.startsWith('acc_') && meta.guestOk !== user.userId) {
      const proof = await checkGuestKey(opts.store, user.userId, meta.cookie, Date.now(), false).catch((err) => {
        console.error('guest key check failed', err);
        return { ok: false };
      });
      if (!proof.ok || socketMeta.get(ws) !== meta || ws.readyState !== WS_OPEN) return;
      meta.guestOk = user.userId;
    }
    if (meta.presenceUserId && meta.presenceUserId !== user.userId) {
      unbindSocketPresence(ws);
    }
    const alreadyBoundSameUser = meta.presenceUserId === user.userId;
    meta.presenceUserId = user.userId;
    meta.presencePayload = {
      userId: user.userId,
      displayName: user.displayName,
      avatar: user.avatar,
      elo: user.elo,
      status: user.status,
      roomCode: user.roomCode,
    };
    syncSocketAttachment(ws);
    let set = userSockets.get(user.userId);
    if (!set) {
      set = new Set<CoreSocket>();
      userSockets.set(user.userId, set);
    }
    set.add(ws);
    const prev = alreadyBoundSameUser ? presenceTracker.getPresence(user.userId) : null;
    const unchanged =
      !!prev &&
      prev.status === (user.status ?? prev.status) &&
      prev.roomCode === user.roomCode &&
      prev.displayName === user.displayName &&
      prev.avatar === user.avatar;
    // Re-identify with identical data (reconnect/effect re-run) must not fan out to every socket.
    if (unchanged) return;
    const updated = alreadyBoundSameUser
      ? presenceTracker.updateUserStatus(user.userId, {
          displayName: user.displayName,
          avatar: user.avatar,
          elo: user.elo,
          status: user.status,
          roomCode: user.roomCode ?? null,
        })
      : presenceTracker.markWsConnected(user);
    showBusiest(user.userId);
    if (updated) {
      broadcastPresence();
    }
  }

  /** A socket silent this long is taken for dead (hidden tabs ping once a minute); it speaks for nobody. */
  const PRESENCE_SILENT_MS = 90_000;
  /** One account on two devices: friends see the busiest of them, not whichever spoke last. */
  function showBusiest(userId: string) {
    const rank = { online: 0, in_lobby: 1, in_match: 2 };
    let best: NonNullable<PersistedSocketAttachment['presence']> | undefined;
    for (const sock of userSockets.get(userId) ?? []) {
      const seen = lastSeen(sock); // 0: nothing known yet
      if (seen && Date.now() - seen > PRESENCE_SILENT_MS) continue;
      const p = socketMeta.get(sock)?.presencePayload;
      if (p && (!best || rank[p.status ?? 'online'] > rank[best.status ?? 'online'])) best = p;
    }
    if (best) presenceTracker.updateUserStatus(userId, { status: best.status ?? 'online', roomCode: best.roomCode ?? null });
  }

  function unbindSocketPresence(ws: CoreSocket) {
    const meta = socketMeta.get(ws);
    if (!meta || !meta.presenceUserId) return;
    const prevUid = meta.presenceUserId;
    meta.presenceUserId = null;
    meta.presencePayload = null;
    syncSocketAttachment(ws);
    const set = userSockets.get(prevUid);
    if (set) {
      set.delete(ws);
      if (set.size === 0) userSockets.delete(prevUid);
    }
    const updated = presenceTracker.markWsDisconnected(prevUid);
    showBusiest(prevUid); // what is left, if anything
    if (updated) {
      broadcastPresence();
    }
  }

  function broadcastRoomPresenceStatus(code: string, status: 'in_lobby' | 'in_match') {
    const room = roomManager.getRoom(code);
    if (!room) return;
    for (const p of room.participants) {
      // Only for a player who is really on a socket here: anyone can seat a public guest id in their own room.
      if (p.isBot || ![...(userSockets.get(p.id) ?? [])].some((s) => socketMeta.get(s)?.roomCode === code)) continue;
      const updated = presenceTracker.updateUserStatus(p.id, { status, roomCode: code });
      if (updated) {
        broadcastPresence();
      }
    }
  }

  function isPlayerDeadInActiveMatch(code: string, userId: string | null): boolean {
    if (!userId) return false;
    const match = roomManager.getMatchState(code);
    if (!match || match.phase === 'game_over') return false;
    const player = match.players.find((p) => p.id === userId);
    return Boolean(player && !player.isAlive);
  }

  /**
   * Who may be on which channel, by life, pack and phase: the one place that decides it.
   * `main` is the link every client has always had (null: asleep). `side` is the second one: 'wolf', the pack's own
   * for as long as a Wolf lives and is in the pack; or 'living', the village a dead player only listens to by day.
   * Listening needs the SFU: over a mesh every living player would have to shake hands with the ghost.
   */
  function voiceRights(code: string, userId: string): Record<VoiceLink, VoiceChannel | null> {
    const match = roomManager.getMatchState(code);
    if (!match || match.phase === 'game_over') return { main: 'living', side: null };
    const asleep = match.phase === 'night';
    const village = asleep ? null : 'living';
    const player = match.players.find((p) => p.id === userId);
    if (!player) return { main: village, side: null };
    if (!player.isAlive) return { main: 'ghost', side: opts.sfu?.appId && opts.sfu?.appSecret ? village : null };
    return {
      main: asleep && (player.roleId === 'werewolf' || player.roleId === 'wolf_pup') ? 'wolf' : village,
      side: canSeeWolfChat(player) && isInPack(match, player) ? 'wolf' : null,
    };
  }

  const allowedOn = (code: string, userId: string, link: VoiceLink) => voiceRights(code, userId)[link];

  /** Whether this socket is heard in `channel` (a ghost listening to the village is not). */
  const speaksIn = (meta: SocketMeta, channel: VoiceChannel) =>
    meta.voiceChannel === channel || (channel === 'wolf' && meta.sideChannel === 'wolf');

  const hearsChannel = (meta: SocketMeta, channel: VoiceChannel) => meta.voiceChannel === channel || meta.sideChannel === channel;

  function isVoiceChannelPermittedNow(code: string, userId: string, channel: VoiceChannel, link: VoiceLink = 'main'): boolean {
    return allowedOn(code, userId, link) === channel;
  }

  function filterPosesForViewer(
    code: string,
    viewerId: string | null,
    poses: Record<string, RealtimePlayerPose>
  ): Record<string, RealtimePlayerPose> {
    // Only a verified dead player (or no active match) may see ghost poses; unknown viewers are treated as living.
    const match = roomManager.getMatchState(code);
    if (!match || match.phase === 'game_over' || isPlayerDeadInActiveMatch(code, viewerId)) return poses;
    const filtered: Record<string, RealtimePlayerPose> = {};
    for (const [uid, pose] of Object.entries(poses)) {
      if (pose.isGhost || isPlayerDeadInActiveMatch(code, uid)) continue;
      filtered[uid] = pose;
    }
    return filtered;
  }

  function broadcastPoseToRoom(code: string, pose: RealtimePlayerPose, excludeWs?: CoreSocket) {
    const members = roomSockets.get(code);
    if (!members) return;
    const match = roomManager.getMatchState(code);
    const activeMatch = Boolean(match && match.phase !== 'game_over');
    const isGhostPose = Boolean(
      pose.isGhost || (activeMatch && isPlayerDeadInActiveMatch(code, pose.userId))
    );
    const serialized = JSON.stringify({ type: 'room:pose', code, pose });
    for (const sock of members) {
      if (sock === excludeWs || sock.readyState !== WS_OPEN) continue;
      if (isGhostPose && activeMatch) {
        const viewerUid = socketMeta.get(sock)?.userId ?? null;
        if (!isPlayerDeadInActiveMatch(code, viewerUid)) {
          // Living players MUST NOT receive ghost positions/movements
          continue;
        }
      }
      sock.send(serialized);
    }
  }

  // Some screens are busy at dawn (a death film), so the order in which players reach the village channel
  // would tell who came from where: hold the first lists, then name everybody at once, by seat.
  const dawnVoiceHoldMs = opts.dawnVoiceHoldMs ?? 3000;
  const dawnVoiceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /** `only`: a ghost starting to listen gets the list alone; nothing goes to anyone who is heard in it. */
  function broadcastVoicePeers(code: string, channel: VoiceChannel, only?: CoreSocket) {
    const match = roomManager.getMatchState(code);
    const holdMs =
      channel === 'living' && match?.phase === 'day_discussion' ? match.phaseStartedAt + dawnVoiceHoldMs - Date.now() : 0;
    if (holdMs > 0) {
      if (only) {
        setTimeout(() => {
          const m = socketMeta.get(only);
          if (m?.roomCode === code && hearsChannel(m, channel)) broadcastVoicePeers(code, channel, only);
        }, holdMs);
        return;
      }
      if (!dawnVoiceTimers.has(code)) {
        dawnVoiceTimers.set(code, setTimeout(() => {
          dawnVoiceTimers.delete(code);
          broadcastVoicePeers(code, channel);
        }, holdMs));
      }
      return;
    }
    const members = roomSockets.get(code);
    if (!members) return;
    const room = roomManager.getRoom(code);
    const roomSfu = sfuSessions.get(code);
    const peers: Array<{ userId: string; name: string; hasAudio: boolean; publishId?: string }> = [];
    for (const sock of members) {
      const m = socketMeta.get(sock);
      if (sock.readyState === WS_OPEN && m?.userId && speaksIn(m, channel) && !peers.some((p) => p.userId === m.userId)) {
        const participant = room?.participants.find((p) => p.id === m.userId);
        const sfuEntry = m.voiceChannel === channel ? roomSfu?.get(m.userId) : sideSessions.get(code)?.get(m.userId);
        peers.push({
          userId: m.userId,
          name: participant?.name || 'Player',
          hasAudio: Boolean(sfuEntry?.trackName),
          ...(sfuEntry?.publishId ? { publishId: sfuEntry.publishId } : {}),
        });
      }
    }
    const seat = new Map(room?.participants.map((p, i) => [p.id, i]));
    peers.sort((a, b) => (seat.get(a.userId) ?? 0) - (seat.get(b.userId) ?? 0));
    const serialized = JSON.stringify({ type: 'room:voice_peers', code, channel, peers });
    for (const sock of only ? [only] : members) {
      const m = socketMeta.get(sock);
      if (sock.readyState === WS_OPEN && m && hearsChannel(m, channel)) {
        sock.send(serialized);
      }
    }
  }

  function broadcastToRoom(
    code: string,
    payload: Record<string, unknown>,
    excludeWs?: CoreSocket
  ) {
    const members = roomSockets.get(code);
    if (!members) return;
    const serialized = JSON.stringify(payload);
    for (const sock of members) {
      if (sock !== excludeWs && sock.readyState === WS_OPEN) {
        sock.send(serialized);
      }
    }
  }

  /** Ghost: dead players only, also after game_over (a room with no match has no ghosts). Wolf: living wolves of an active match. */
  function hearsLine(match: ReturnType<typeof roomManager.getMatchState>, uid: string | null, channel: 'main' | 'wolf' | 'ghost'): boolean {
    if (channel === 'main') return true;
    const viewer = uid && match ? match.players.find((p) => p.id === uid) : undefined;
    if (channel === 'ghost') return Boolean(viewer && !viewer.isAlive);
    return Boolean(match && match.phase !== 'game_over' && canSeeWolfChat(viewer) && isInPack(match, viewer));
  }

  /** A bot's line is about to appear: told to exactly those who will read it. Nothing is stored. */
  function broadcastTyping(code: string, typing: BotTyping) {
    const members = roomSockets.get(code);
    if (!members) return;
    const match = roomManager.getMatchState(code);
    const serialized = JSON.stringify({ type: 'room:typing', code, ...typing });
    for (const sock of members) {
      if (sock.readyState === WS_OPEN && hearsLine(match, socketMeta.get(sock)?.userId ?? null, typing.channel)) sock.send(serialized);
    }
  }

  function broadcastChatToRoom(code: string, message: RealtimeChatMessage) {
    const members = roomSockets.get(code);
    if (!members) return;
    const match = roomManager.getMatchState(code);
    const room = roomManager.getRoom(code);
    const cache: Partial<Record<Language, string>> = {};
    for (const sock of members) {
      if (sock.readyState !== WS_OPEN) continue;
      const uid = socketMeta.get(sock)?.userId ?? null;
      if (!hearsLine(match, uid, message.isGhost ? 'ghost' : message.isWolf ? 'wolf' : 'main')) continue;
      const lang: Language = room?.participants.find((p) => p.id === uid)?.lang === 'en' ? 'en' : 'vi';
      cache[lang] ??= JSON.stringify({ type: 'room:chat', code, message: localizeChatMessage(message, lang) });
      sock.send(cache[lang]!);
    }
  }

  /** A pick or confirm inside a night step: only the actor, the living pack (wolf picks) and the ghosts hear of it. */
  function sendNightPick(code: string, actorId: string, actionType: string) {
    const members = roomSockets.get(code);
    const match = roomManager.getMatchState(code);
    if (!members || !match) return;
    const now = Date.now();
    const isWolfPick = actionType === 'wolf_bite' || actionType === 'wolf_second_bite';
    for (const sock of members) {
      if (sock.readyState !== WS_OPEN) continue;
      const uid = socketMeta.get(sock)?.userId ?? null;
      if (!uid) continue;
      const viewer = match.players.find((p) => p.id === uid);
      const isActor = uid === actorId;
      const isLivingWolfPackmate =
        isWolfPick && Boolean(viewer && viewer.isAlive && (viewer.roleId === 'werewolf' || viewer.roleId === 'wolf_pup'));
      const isDeadGhost = Boolean(viewer && !viewer.isAlive);
      if (!isActor && !isLivingWolfPackmate && !isDeadGhost) continue;
      const view = roomManager.getMatchViewForUser(code, uid, now);
      if (view) sendJson(sock, { type: 'room:match_state', code, view, serverNow: now });
    }
  }

  function dropSideLinks(code: string) {
    for (const uid of Array.from(sideSessions.get(code)?.keys() ?? [])) dropSfuSession(code, uid, true, 'side');
    for (const sock of roomSockets.get(code) ?? []) {
      const m = socketMeta.get(sock);
      if (!m?.sideChannel) continue;
      m.sideChannel = null;
      syncSocketAttachment(sock);
    }
  }

  function syncVoiceChannelsWithMatchState(code: string) {
    const members = roomSockets.get(code);
    const roomSfu = sfuSessions.get(code);
    if (roomSfu) {
      for (const [uid, entry] of Array.from(roomSfu.entries())) {
        if (entry.channel !== allowedOn(code, uid, 'main')) dropSfuSession(code, uid, true);
      }
    }
    // Rights lost on the second link (death, result screen, new deal) cut it at once; the client joins anew.
    for (const [uid, entry] of Array.from(sideSessions.get(code) ?? [])) {
      if (entry.channel !== allowedOn(code, uid, 'side')) dropSfuSession(code, uid, true, 'side');
    }
    if (!members) return;
    const dirtyChannels = new Set<VoiceChannel>();
    for (const sock of members) {
      const m = socketMeta.get(sock);
      if (m?.userId && m.sideChannel && m.sideChannel !== allowedOn(code, m.userId, 'side')) {
        if (m.sideChannel === 'wolf') dirtyChannels.add('wolf');
        m.sideChannel = null;
        syncSocketAttachment(sock);
      }
      if (!m || !m.userId || !m.voiceChannel) continue;
      const desiredChannel = allowedOn(code, m.userId, 'main');
      // A sleeper has no channel. Neither has a wolf leaving the pack's: it asks to join the village like everybody.
      if (!desiredChannel || (desiredChannel === 'living' && m.voiceChannel === 'wolf')) {
        const prevChannel = m.voiceChannel;
        m.voiceChannel = null;
        syncSocketAttachment(sock);
        dropSfuSession(code, m.userId, true);
        if (prevChannel !== 'living') {
          dirtyChannels.add(prevChannel);
        }
        continue;
      }
      if (m.voiceChannel !== desiredChannel) {
        dirtyChannels.add(m.voiceChannel);
        m.voiceChannel = desiredChannel;
        syncSocketAttachment(sock);
        dirtyChannels.add(desiredChannel);
        dropSfuSession(code, m.userId, true);
      }
    }
    for (const ch of dirtyChannels) broadcastVoicePeers(code, ch); // by night nobody is left on the village's
  }

  function broadcastRoomClosed(code: string, reason: string) {
    for (const uid of new Set([...(sfuSessions.get(code)?.keys() ?? []), ...(sideSessions.get(code)?.keys() ?? [])])) {
      dropVoiceSessions(code, uid);
    }
    const set = roomSockets.get(code);
    if (!set) return;
    const payload = JSON.stringify({ type: 'room:closed', code, reason });
    for (const sock of Array.from(set)) {
      const m = socketMeta.get(sock);
      if (sock.readyState === WS_OPEN) {
        sock.send(payload);
      }
      if (m) {
        const uid = m.userId;
        m.roomCode = null;
        m.userId = null;
        m.authUserId = null;
        m.voiceChannel = null;
        m.sideChannel = null;
        syncSocketAttachment(sock);
        if (uid) {
          const updatedPresence = presenceTracker.updateUserStatus(uid, {
            status: 'online',
            roomCode: null,
          });
          if (updatedPresence) {
            broadcastPresence();
          }
        }
      }
    }
    roomSockets.delete(code);
  }

  function broadcastHostChanged(code: string, hostChanged: HostChangeInfo) {
    broadcastToRoom(code, {
      type: 'room:host_changed',
      code,
      previousHostId: hostChanged.previousHostId,
      previousHostName: hostChanged.previousHostName,
      newHostId: hostChanged.newHostId,
      newHostName: hostChanged.newHostName,
      reason: hostChanged.reason,
      timestamp: hostChanged.timestamp,
    });
  }

  function broadcastRoomState(
    code: string,
    type: 'room:state' | 'room:match_started',
    includeMatchView = true,
    only?: CoreSocket
  ) {
    // A new deal keeps no pack link from the last one, even for a Wolf both times.
    if (type === 'room:match_started') dropSideLinks(code);
    syncVoiceChannelsWithMatchState(code);
    // The match ending reopens the room: the open list has to hear of it once, whichever path ended it.
    if (!roomManager.getRoom(code)?.reviewing) reopenedListed.delete(code);
    else if (!reopenedListed.has(code)) {
      reopenedListed.add(code);
      broadcastOpenRooms(code);
    }
    const members = only ? [only] : roomSockets.get(code);
    if (!members) return;
    const now = Date.now();
    for (const sock of members) {
      if (sock.readyState !== WS_OPEN) continue;
      const uid = socketMeta.get(sock)?.userId ?? null;
      const sanitized = roomManager.getSanitizedRoomForUser(code, uid, now);
      if (!sanitized) continue;
      sock.send(JSON.stringify({ type, room: sanitized }));
      if (includeMatchView && uid) {
        const view = roomManager.getMatchViewForUser(code, uid, now);
        if (view) {
          sock.send(JSON.stringify({ type: 'room:match_state', code, view, serverNow: now }));
        }
      }
    }
  }

  function broadcastMatchStateOnly(code: string) {
    const members = roomSockets.get(code);
    if (!members) return;
    const now = Date.now();
    for (const sock of members) {
      if (sock.readyState !== WS_OPEN) continue;
      const uid = socketMeta.get(sock)?.userId ?? null;
      if (!uid) continue;
      const view = roomManager.getMatchViewForUser(code, uid, now);
      if (view) {
        sock.send(JSON.stringify({ type: 'room:match_state', code, view, serverNow: now }));
      }
    }
  }

  // match.eloApplied only flips once the write succeeds or is given up. The write is owed by the room with its own data
  // (OnlineMatchState.owedRatings), so a rematch neither loses it nor leaves it due for ever.
  // The Hub applies one match key once, so a repeat after a lost answer adds nothing.
  const eloInFlight = new Set<string>();

  const eloKey = (code: string, createdAt: number, matchId: number) => `${code}:${createdAt}:${matchId}`;

  function applyEloIfNeeded(code: string, eloUpdates?: EloUpdateEntry[], now = Date.now()) {
    const room = roomManager.getRoom(code);
    const match = roomManager.getMatchState(code);
    if (!room || !match) return;
    const matchKey = eloKey(code, room.createdAt, match.matchId);
    if (match.phase === 'game_over' && !match.eloApplied && !match.owedRatings?.some((o) => o.key === matchKey)) {
      // Legacy snapshots (no eloEntries) fall back to the stored deltas.
      const played =
        eloUpdates ??
        match.eloEntries ??
        match.players
          .filter((p) => !p.isBot && (match.eloDeltasByPlayer?.[p.id] ?? 0) !== 0)
          .map((p) => ({
            userId: p.id,
            delta: match.eloDeltasByPlayer?.[p.id] ?? 0,
            won: (match.eloDeltasByPlayer?.[p.id] ?? 0) > 0,
          }));
      const entries = roomManager.writableResults(code, played);
      if (entries.length === 0) match.eloApplied = true;
      else {
        const records = buildOnlineMatchRecords(match, code, entries, undefined, room.mapBiome);
        (match.owedRatings ??= []).push({ key: matchKey, entries, records, attempts: 0, nextAt: 0 });
      }
    }
    for (const owed of [...(match.owedRatings ?? [])]) {
      // Written meanwhile by the HTTP path.
      if (owed.key === matchKey && match.eloApplied) settleRating(code, owed.key);
      else payRating(code, owed, now);
    }
  }

  function settleRating(code: string, key: string) {
    const room = roomManager.getRoom(code);
    const match = roomManager.getMatchState(code);
    const at = match?.owedRatings?.findIndex((o) => o.key === key) ?? -1;
    if (!room || !match || at < 0) return;
    match.owedRatings!.splice(at, 1);
    if (key === eloKey(code, room.createdAt, match.matchId)) match.eloApplied = true;
    scheduleSnapshotSave();
  }

  function payRating(code: string, owed: OwedRating, now: number) {
    if (eloInFlight.has(owed.key) || now < owed.nextAt) return;
    const giveUp = () => {
      console.error(`ELO write given up after ${owed.attempts} tries: ${owed.key}`);
      settleRating(code, owed.key);
    };
    if (owed.attempts >= ELO_MAX_ATTEMPTS) return giveUp(); // the last answer never came back
    // Counted and dated before the call, so both are saved and alarmed whatever happens to the answer.
    owed.attempts += 1;
    owed.nextAt = now + ELO_RETRY_BASE_MS * 2 ** (owed.attempts - 1);
    eloInFlight.add(owed.key);
    scheduleSnapshotSave();
    let p: Promise<unknown>;
    try {
      p = opts.applyElo
        ? opts.applyElo(code, owed.key, owed.entries, owed.records)
        : recordOnlineResults(opts.store, owed.entries, owed.records);
    } catch (err) {
      p = Promise.reject(err);
    }
    void p.then(
      () => {
        eloInFlight.delete(owed.key);
        settleRating(code, owed.key);
      },
      (err) => {
        eloInFlight.delete(owed.key);
        console.error('ELO update failed', err);
        if (owed.attempts >= ELO_MAX_ATTEMPTS) giveUp();
        else opts.onScheduleAlarm?.();
      }
    );
  }

  function requireBoundSocket(ws: CoreSocket, code: string): SocketMeta | null {
    const meta = socketMeta.get(ws);
    if (!meta || !meta.userId || meta.roomCode !== code) {
      sendJson(ws, { type: 'error', message: 'Bạn chưa tham gia phòng này.' });
      return null;
    }
    return meta;
  }

  /**
   * A refused press: the reason, then the state the server still holds, or the screen keeps showing the new pick.
   * To that socket alone: at night a frame to the room would tell that somebody pressed.
   */
  function refusePress(ws: CoreSocket, code: string, userId: string, error: string) {
    sendJson(ws, { type: 'error', message: error });
    const now = Date.now();
    const view = roomManager.getMatchViewForUser(code, userId, now);
    if (view) sendJson(ws, { type: 'room:match_state', code, view, serverNow: now });
  }

  /**
   * For what a page sends on its own: a voice link still saying goodbye (or setting up) after its seat left, was
   * kicked or the room closed, and the "I am here" hint. Nobody did anything, so nobody is told off: the sessions
   * went with the seat.
   */
  function boundSocket(ws: CoreSocket, code: string): SocketMeta | null {
    const meta = socketMeta.get(ws);
    return meta?.userId && meta.roomCode === code ? meta : null;
  }

  function broadcastToAll(payload: Record<string, unknown>) {
    const serialized = JSON.stringify(payload);
    for (const [sock, m] of socketMeta) {
      // These are only "look again" hints (who is online, open rooms): a table in its night hears none, or their
      // timing would say a phone at it went dark.
      if (sock.readyState === WS_OPEN && !(m.roomCode && roomManager.isHushed(m.roomCode))) {
        sock.send(serialized);
      }
    }
  }

  // Goes to every socket, signed in or not, so it only says "ask again": who came or went is for
  // /api/social/overview to answer, for friends.
  function broadcastPresence() {
    broadcastToAll({ type: 'presence:update' });
  }

  function listAllOpenRooms(): OpenRoomSummary[] {
    // Public lobby list: running matches (including those from the Hub directory) stay hidden.
    return mergeOpenRoomSummaries(
      roomManager.listOpenRooms(),
      opts.extraOpenRoomsProvider?.() ?? []
    ).filter((r) => r.status === 'waiting');
  }

  // Each directory sync is a cross-DO RPC + SQLite write on the Hub: skip it when the summary did not change.
  const DIRECTORY_HEARTBEAT_MS = 5 * 60_000;
  const DIRECTORY_RETRY_MS = [500, 2000, 8000];
  const reopenedListed = new Set<string>();
  /** What the Hub should be showing for each room; a removal is remembered too, so it is asked for once. */
  const lastSyncedDirectory = new Map<string, { sig: string; at: number; summary: OpenRoomSummary | null }>();
  const directorySending = new Set<string>();

  function syncDirectory(code: string) {
    if (!opts.onRoomDirectoryChange) return;
    const summary = roomManager.getOpenRoomSummary(code);
    const sig = summary
      ? `${summary.hostName}|${summary.playerCount}|${summary.humanCount}|${summary.connectedHumanCount ?? 0}|${summary.villageSize}|${summary.status}`
      : 'NULL';
    const now = Date.now();
    const prev = lastSyncedDirectory.get(code);
    if (prev && prev.sig === sig && (sig === 'NULL' || now - prev.at < DIRECTORY_HEARTBEAT_MS)) return;
    lastSyncedDirectory.set(code, { sig, at: now, summary });
    if (!directorySending.has(code)) void sendDirectory(code);
  }

  // One report of a room at a time, the newest last: two calls in flight may arrive in either order, and a removal
  // overtaking or trailing the listing after it would hide a public room, or keep a private one on show.
  // ponytail: a call that never settles would hold this room's later reports until the object is rebuilt.
  async function sendDirectory(code: string) {
    directorySending.add(code);
    let tried: unknown;
    let failures = 0;
    for (;;) {
      const report = lastSyncedDirectory.get(code)!;
      if (report !== tried) (tried = report), (failures = 0); // each report gets its own tries
      try {
        await opts.onRoomDirectoryChange!(code, report.summary);
        if (lastSyncedDirectory.get(code) === report) break;
      } catch (err) {
        if (failures < DIRECTORY_RETRY_MS.length) await new Promise((r) => setTimeout(r, DIRECTORY_RETRY_MS[failures++]));
        else if (lastSyncedDirectory.get(code) === report) {
          console.error('room directory sync failed', code, err);
          lastSyncedDirectory.delete(code); // the next change reports again
          break;
        }
      }
    }
    directorySending.delete(code);
  }

  function broadcastOpenRooms(changedCode?: string) {
    if (changedCode) syncDirectory(changedCode);
    // A per-room DO holds no public lobby; the Hub owns room:list.
    if (opts.pinnedRoomCode) return;
    broadcastToAll({ type: 'room:list', rooms: listAllOpenRooms() });
  }

  function broadcastOpenGMRooms() {
    broadcastToAll({ type: 'gm:room_list', rooms: gmRoomManager.listRooms() });
  }

  function pushGMRequests(code: string) {
    const hosts = gmHostSockets.get(code);
    if (!hosts) return;
    const here = new Set([...(gmPlayerSockets.get(code)?.values() ?? [])].map((s) => s.userId));
    const payload = { type: 'gm:host_requests', code, requests: gmRoomManager.hostRequests(code, (id) => here.has(id)) };
    for (const sock of hosts) {
      if (gmRoomManager.verifyHostSecret(code, gmHostSecrets.get(sock))) sendJson(sock, payload);
    }
  }

  /** Tells one waiting phone where its request stands; once seated it is an ordinary player socket. */
  function answerAsking(code: string, sock: CoreSocket, sub: { userId: string; playerToken: string; ref?: string }) {
    const status = gmRoomManager.askStatus(sub.ref!, sub.userId, sub.playerToken);
    sendJson(sock, { type: 'gm:request_state', ref: sub.ref, ...status });
    if (status.state === 'pending') return;
    if (status.state !== 'seated') {
      gmPlayerSockets.get(code)?.delete(sock);
      return;
    }
    delete sub.ref;
    const meta = socketMeta.get(sock);
    if (meta) {
      meta.gmPlayer = { code, userId: sub.userId, playerToken: sub.playerToken };
      syncSocketAttachment(sock);
    }
  }

  function detachKickedUserSockets(code: string, kickedId: string) {
    dropVoiceSessions(code, kickedId);
    const set = roomSockets.get(code);
    if (!set) return;
    const affectedVoiceChannels = new Set<VoiceChannel>();
    for (const sock of Array.from(set)) {
      const m = socketMeta.get(sock);
      if (m && m.userId === kickedId) {
        set.delete(sock);
        if (m.voiceChannel) affectedVoiceChannels.add(m.voiceChannel);
        if (m.sideChannel === 'wolf') affectedVoiceChannels.add('wolf');
        m.roomCode = null;
        m.userId = null;
        m.authUserId = null;
        m.voiceChannel = null;
        m.sideChannel = null;
        syncSocketAttachment(sock);
      }
    }
    for (const ch of affectedVoiceChannels) {
      broadcastVoicePeers(code, ch);
    }
    const updatedPresence = presenceTracker.updateUserStatus(kickedId, {
      status: 'online',
      roomCode: null,
    });
    if (updatedPresence) {
      broadcastPresence();
    }
  }

  function detachSocketFromRoom(
    ws: CoreSocket,
    detachOptions?: { isDisconnect?: boolean; now?: number }
  ): Promise<void> {
    const meta = socketMeta.get(ws);
    if (!meta || !meta.roomCode) return Promise.resolve();
    const prevCode = meta.roomCode;
    const prevUserId = meta.userId;

    const set = roomSockets.get(prevCode);
    if (set) {
      set.delete(ws);
      if (set.size === 0) roomSockets.delete(prevCode);
    }

    const { voiceChannel, sideChannel } = meta;
    meta.roomCode = null;
    meta.userId = null;
    meta.authUserId = null;
    meta.voiceChannel = null;
    meta.sideChannel = null;
    syncSocketAttachment(ws);
    broadcastLeftVoice(prevCode, voiceChannel, sideChannel);

    if (prevUserId) {
      const stillConnectedNow = Array.from(roomSockets.get(prevCode) || []).some(
        (s) => socketMeta.get(s)?.userId === prevUserId
      );
      if (!stillConnectedNow) {
        dropVoiceSessions(prevCode, prevUserId);
      }
      if (!detachOptions?.isDisconnect) {
        const updatedPresence = presenceTracker.updateUserStatus(prevUserId, {
          status: 'online',
          roomCode: null,
        });
        if (updatedPresence) {
          broadcastPresence();
        }
      }
      return withRoomLock(prevCode, () => {
        const stillConnected = Array.from(roomSockets.get(prevCode) || []).some(
          (s) => socketMeta.get(s)?.userId === prevUserId
        );
        if (!stillConnected) {
          const left = roomManager.leaveRoom(prevCode, prevUserId, detachOptions);
          if (left.deleted) {
            broadcastRoomClosed(
              prevCode,
              left.closedReason || 'Phòng đã bị hủy vì tất cả người chơi đã rời đi.'
            );
          } else if (left.room && !left.hushed) {
            if (left.hostChanged) {
              broadcastHostChanged(prevCode, left.hostChanged);
            }
            // In a match a leaver also changes the view: gate counts, who is out.
            broadcastRoomState(prevCode, 'room:state', Boolean(left.hostChanged) || left.room.status === 'in_match');
          }
          broadcastOpenRooms(prevCode);
          scheduleSnapshotSave();
        }
      });
    }
    return Promise.resolve();
  }

  const lastSeen = (sock: CoreSocket) => Math.max(socketMeta.get(sock)?.seenAt ?? 0, sock.lastPingAt?.() ?? 0);

  /** Notes a moderator as around at `at`; tells the open lists and the waiting phones if that brought the table back. */
  function seeGMHost(code: string, at: number) {
    const { changed, back } = gmRoomManager.seeHost(code, at);
    if (changed) scheduleSnapshotSave();
    if (back) announceGMPresence([code]);
  }

  function announceGMPresence(codes: string[]) {
    for (const code of codes) broadcastGMRoomUpdates(code, true);
    broadcastOpenGMRooms();
  }

  function detachSocketFromGMRoom(ws: CoreSocket) {
    const meta = socketMeta.get(ws);
    for (const [code, set] of gmHostSockets) if (set.has(ws)) seeGMHost(code, lastSeen(ws));
    if (meta && (meta.gmHost || meta.gmPlayer)) {
      meta.gmHost = null;
      meta.gmPlayer = null;
      syncSocketAttachment(ws);
    }
    for (const [code, set] of gmHostSockets.entries()) {
      if (set.delete(ws) && set.size === 0) {
        gmHostSockets.delete(code);
      }
    }
    for (const [code, map] of gmPlayerSockets.entries()) {
      const waiting = Boolean(map.get(ws)?.ref);
      if (map.delete(ws) && map.size === 0) {
        gmPlayerSockets.delete(code);
      }
      if (waiting) pushGMRequests(code);
    }
  }

  function broadcastGMRoomUpdates(rawCode: string, onlyRequests = false) {
    const code = normalizeRoomCode(rawCode);
    for (const [sock, sub] of [...(gmPlayerSockets.get(code) ?? [])]) {
      if (sub.ref) answerAsking(code, sock, sub);
    }
    pushGMRequests(code);
    const hostState = gmRoomManager.getHostState(code);
    if (!hostState || onlyRequests) return;

    const hosts = gmHostSockets.get(code);
    if (hosts) {
      const payload = JSON.stringify({ type: 'gm:host_state', room: hostState });
      for (const sock of hosts) {
        if (!gmRoomManager.verifyHostSecret(code, gmHostSecrets.get(sock))) {
          hosts.delete(sock);
          continue;
        }
        if (sock.readyState === WS_OPEN) {
          sock.send(payload);
        }
      }
    }

    const playersMap = gmPlayerSockets.get(code);
    if (playersMap) {
      for (const [sock, sub] of playersMap.entries()) {
        if (sub.ref) continue;
        if (!gmRoomManager.verifyPlayerToken(code, sub.userId, sub.playerToken)) {
          const seat = gmRoomManager.removedSeat(code, sub.userId, sub.playerToken);
          if (seat !== null && sock.readyState === WS_OPEN) sock.send(JSON.stringify({ type: 'gm:player_removed', code, seat }));
          playersMap.delete(sock);
          continue;
        }
        if (sock.readyState === WS_OPEN) {
          const view = gmRoomManager.getPlayerView(code, sub.userId);
          if (view) {
            sock.send(JSON.stringify({ type: 'gm:player_state', view }));
          }
        }
      }
      if (playersMap.size === 0) {
        gmPlayerSockets.delete(code);
      }
    }
  }

  function cleanupClosedSocket(
    ws: CoreSocket,
    detachOptions?: { isDisconnect?: boolean; now?: number }
  ): Promise<void> {
    const meta = socketMeta.get(ws);
    if (!meta) return Promise.resolve();
    const prevIp = meta.clientIp;
    const count = ipConnectionCounts.get(prevIp) ?? 0;
    if (count <= 1) ipConnectionCounts.delete(prevIp);
    else ipConnectionCounts.set(prevIp, count - 1);

    const p = detachSocketFromRoom(ws, detachOptions);
    detachSocketFromGMRoom(ws);
    unbindSocketPresence(ws);
    socketMeta.delete(ws);
    return p;
  }

  const readAccount =
    opts.verifyAccountExists ??
    (async (userId: string, issuedAt: number) => {
      const account = await findAccountById(opts.store, userId);
      return Boolean(account) && !tokenOutlived(account!, issuedAt);
    });
  // Accounts whose sessions were revoked while this process is up: a join that read the account a moment before the
  // change, and seats afterwards, is still refused.
  const revokedAt = new Map<string, number>();
  const checkAccountExists = async (userId: string, issuedAt: number) =>
    (await readAccount(userId, issuedAt)) && !(issuedAt < (revokedAt.get(userId) ?? 0));

  const gameClosed = opts.isClosed ?? (() => readClosed(opts.store));
  const profileName = opts.profileName ?? (async (userId: string) => (await findAccountById(opts.store, userId))?.displayName);
  const holdsGuest =
    opts.holdsGuest ?? ((userId: string, cookie: string | undefined) => holdsGuestKey(opts.store, userId, cookie));

  /**
   * The account's password changed (or it was deleted): whoever sits in a room with an older session is put out of it.
   * Their room secret dies and their sockets close; the seat waits like after a dropped link, so the owner's device,
   * holding a new token, takes it back.
   */
  async function revokeAccount(userId: string, changedAt: number, release?: boolean): Promise<void> {
    revokedAt.set(userId, Math.max(changedAt, revokedAt.get(userId) ?? 0));
    const codes = new Set(roomManager.seatedRooms(userId));
    for (const [code, set] of roomSockets) if ([...set].some((s) => socketMeta.get(s)?.userId === userId)) codes.add(code);
    // A room of its own (per-room DO) takes its lock even before it has a seat: a join may be on its way.
    const pinned = opts.pinnedRoomCode?.();
    if (pinned) codes.add(pinned);
    let changed = false;
    await Promise.all(
      [...codes].map((code) =>
        withRoomLock(code, () => {
          if (roomManager.rotatePlayerSecret(code, userId)) changed = true;
          for (const sock of [...(roomSockets.get(code) ?? [])]) {
            if (socketMeta.get(sock)?.userId !== userId) continue;
            changed = true;
            void detachSocketFromRoom(sock, { isDisconnect: true }); // not awaited: it queues on the lock we hold
            sendJson(sock, { type: 'session:revoked' }); // the screen drops the table it is showing
            sock.close();
          }
          const left = release ? roomManager.releaseWaitingSeat(code, userId) : undefined;
          if (left) {
            changed = true;
            if (left.hostChanged) broadcastHostChanged(code, left.hostChanged);
            broadcastRoomState(code, 'room:state');
            broadcastOpenRooms(code);
          }
        })
      )
    );
    // At once: a room that sleeps and wakes from an older snapshot would hand the old secret back.
    if (changed) {
      scheduleSnapshotSave();
      await flushSnapshotsNow();
    }
  }

  const apiRouter = createApiRouter({
    store: opts.store,
    isNetlify: false,
    persistRooms: false,
    roomManager,
    gmRoomManager,
    presenceTracker,
    withRoomLock,
    disableRateLimits: opts.disableRateLimits,
    quotaCaps: opts.quotaCaps,
    resolveSessionSecret: opts.sessionSecretProvider,
    verifyAccountExists: checkAccountExists,
    holdsGuest,
    isClosed: gameClosed,
    profileName,
    roomCreateGate: opts.roomCreateGate,
    codeGate: opts.codeGate,
    isExternalRoomListed: opts.isExternalRoomListed,
    applyElo: opts.applyElo,
    listExternalOpenRooms: opts.extraOpenRoomsProvider,
    aiSource,
    ai: aiService,
    workersAiAvailable: Boolean(opts.ai?.runWorkersAi),
    adminEnv: opts.ai?.adminEnv,
    hooks: {
      onInvite(code, fromUserId, targetUserId) {
        void forwardInvite(code, fromUserId, targetUserId);
      },
      onRoomMutated(code, kind, extra) {
        applyEloIfNeeded(code); // an HTTP-path ELO call that failed is retried here with backoff
        scheduleSnapshotSave();
        if (kind === 'quiet') return; // saved, nobody told
        if (kind === 'deleted') {
          broadcastRoomClosed(
            code,
            extra?.closedReason || 'Phòng đã bị hủy vì tất cả người chơi đã rời đi.'
          );
          broadcastOpenRooms(code);
          return;
        }
        if (extra?.hostChanged) {
          broadcastHostChanged(code, extra.hostChanged);
        }
        if (kind === 'night_pick' && extra?.nightPick) {
          sendNightPick(code, extra.nightPick.userId, extra.nightPick.actionType);
          return;
        }
        if (kind === 'kicked' && extra?.kickedId) {
          broadcastToRoom(code, {
            type: 'room:kicked',
            code,
            targetId: extra.kickedId,
            reason: 'Chủ phòng đã mời bạn ra khỏi phòng.',
          });
          detachKickedUserSockets(code, extra.kickedId);
          broadcastRoomState(code, 'room:state');
          broadcastOpenRooms(code);
          return;
        }
        if (kind === 'chat' && extra?.message) {
          broadcastChatToRoom(code, extra.message);
          return;
        }
        if (kind === 'emote' && extra?.emoteEvent) {
          broadcastToRoom(code, { type: 'room:emote', code, event: extra.emoteEvent });
          return;
        }
        if (kind === 'prop' && extra?.propEvent) {
          broadcastToRoom(code, { type: 'room:prop', code, event: extra.propEvent });
          return;
        }
        if (kind === 'votes' && extra?.votes) {
          broadcastToRoom(code, { type: 'room:votes', code, votes: extra.votes });
          broadcastMatchStateOnly(code);
          return;
        }
        if (kind === 'match_started') {
          broadcastRoomPresenceStatus(code, 'in_match');
          broadcastRoomState(code, 'room:match_started');
          broadcastOpenRooms(code);
          return;
        }
        broadcastRoomState(code, 'room:state');
        broadcastOpenRooms(code);
      },
      onRoomJoinedHttp(code, userId, tab, sockSeq) {
        // The page is on HTTP now: the sockets it left hanging come off the room, another page's is told. A socket
        // the same page has opened since (the request arrived late) stays. A page that names no tab keeps its own.
        if (!tab) return;
        // Kept even at night, when nobody is told: the socket no longer holds the seat through a sleep, `httpSeenAt` does.
        scheduleSnapshotSave();
        for (const sock of [...(roomSockets.get(code) ?? [])]) {
          const m = socketMeta.get(sock);
          if (m?.userId !== userId) continue;
          const own = m.tab === tab;
          if (own && (m.sockSeq ?? 0) > sockSeq) continue;
          releaseSocket(sock, code, !own);
          if (![...(roomSockets.get(code) ?? [])].some((s) => socketMeta.get(s)?.userId === userId)) dropVoiceSessions(code, userId);
        }
        // Still seated by a socket opened since: the late request must not leave the seat waiting for polls.
        if ([...(roomSockets.get(code) ?? [])].some((s) => socketMeta.get(s)?.userId === userId)) {
          roomManager.markParticipantConnected(code, userId);
        }
      },
      onRoomPose(code, pose) {
        broadcastPoseToRoom(code, pose);
      },
      async onGMHostSeen(code, back) {
        scheduleSnapshotSave();
        if (back) announceGMPresence([code]);
        await flushSnapshotsNow(); // a GET flushes nothing by itself
      },
      onGMRoomMutated(code, onlyRequests) {
        scheduleSnapshotSave();
        broadcastGMRoomUpdates(code, onlyRequests);
        if (!onlyRequests) broadcastOpenGMRooms();
      },
      onSessionsRevoked(userId, changedAt, release) {
        // The refresh this asks for answers 401 to a device still on an old token, which then signs itself out.
        sendToUser(userId, { type: 'friend:updated', reason: 'session' });
        for (const sock of [...(userSockets.get(userId) ?? [])]) unbindSocketPresence(sock);
        // Rooms afterwards: the answer that carries the new token goes out first, so the device that asked for this
        // comes back to its seat with it.
        setTimeout(() => void revokeAccount(userId, changedAt, release).catch((err) => console.error('revoke failed', err)), 0);
        opts.onAccountRevoked?.(userId, changedAt, release);
      },
      onSocialEvent(targetUserIds, payload) {
        for (const uid of targetUserIds) {
          sendToUser(uid, payload);
        }
      },
    },
  });

  const hasJoined = (m: SocketMeta) => Boolean(m.roomCode || m.gmHost || m.gmPlayer);

  function dropSocket(ws: CoreSocket, code: number, reason: string, since?: number): Promise<void> {
    const clientIp = socketMeta.get(ws)?.clientIp ?? 'unknown';
    const left = cleanupClosedSocket(ws, { isDisconnect: true, now: since });
    ws.onAttachmentChange?.({ clientIp, dropped: true });
    try {
      ws.close(code, reason);
    } catch {
      // ignore close failure
    }
    return left;
  }

  /** Takes a seat's socket off the room without touching the seat; `tell` says it was opened elsewhere. */
  function releaseSocket(ws: CoreSocket, code: string, tell: boolean) {
    roomSockets.get(code)?.delete(ws);
    // Told so that it stops reconnecting (otherwise two tabs would fight over the seat).
    if (tell) sendJson(ws, { type: 'room:superseded', code });
    const m = socketMeta.get(ws);
    if (!m) return;
    const { voiceChannel, sideChannel } = m;
    m.roomCode = null;
    m.userId = null;
    m.voiceChannel = null;
    m.sideChannel = null;
    // or hibernation brings a dead socket back into the seat, and no stand-in ever takes it
    syncSocketAttachment(ws);
    broadcastLeftVoice(code, voiceChannel, sideChannel);
  }

  /** A socket has left the room: the lists of the channels it was on (the pack's may be its second) still name it. */
  function broadcastLeftVoice(code: string, voice?: VoiceChannel | null, side?: VoiceChannel | null) {
    if (voice) broadcastVoicePeers(code, voice);
    if (side === 'wolf' && voice !== 'wolf') broadcastVoicePeers(code, 'wolf');
  }

  /** A shown page promises a ping every `beatMs`; a hidden one says 0 and promises nothing, so it is never dropped. */
  function noteBeat(ws: CoreSocket, raw: unknown) {
    const m = socketMeta.get(ws);
    if (!m || raw === undefined) return;
    const n = Number(raw);
    m.beatMs = n > 0 ? Math.min(30_000, Math.max(1000, n)) : undefined;
    m.beatAt = Date.now(); // back from hiding: counted from now, not from a ping sent before
  }

  /**
   * The seats of running matches whose link can die without a word (a phone in a lift closes nothing), each with the
   * last moment it could still have been there: the 15 s and 60 s of a lost player count from that, never earlier.
   * Pings set it (never night presses); no ping on record means nothing is known, and the seat is left alone. So is
   * a hidden page (see noteBeat): a locked phone stops running long before its owner leaves the table.
   */
  function beatingSeats(): Array<[CoreSocket, number]> {
    const out: Array<[CoreSocket, number]> = [];
    for (const [code, set] of roomSockets) {
      const match = roomManager.getMatchState(code);
      if (!match || match.phase === 'game_over' || roomManager.getRoom(code)?.status !== 'in_match') continue;
      const started = match.startedAt ?? match.phaseStartedAt;
      for (const sock of set) {
        const m = socketMeta.get(sock);
        if (!m?.beatMs || !m.userId) continue;
        const ping = Math.max(m.pingAt ?? 0, sock.lastPingAt?.() ?? 0);
        if (ping) out.push([sock, Math.max(ping, m.beatAt ?? 0, started) + m.beatMs]);
      }
    }
    return out;
  }

  function onConnection(ws: CoreSocket, clientIp: string, cookie?: string): CoreConnectionHandlers {
    let total = socketMeta.size;
    let currentIpCount = ipConnectionCounts.get(clientIp) ?? 0;
    if (opts.pinnedRoomCode) {
      // Room places count joined sockets only; idle ones are bounded by evicting the oldest.
      const entries = [...socketMeta];
      total = entries.filter(([, m]) => hasJoined(m)).length;
      currentIpCount = entries.filter(([, m]) => hasJoined(m) && m.clientIp === clientIp).length;
      const idle = entries.filter(([, m]) => !hasJoined(m));
      if (idle.length >= maxConnections) dropSocket(idle[0][0], 4002, 'JOIN_TIMEOUT');
    }
    if (total >= maxConnections || currentIpCount >= maxConnectionsPerIp) {
      sendJson(ws, {
        type: 'error',
        code: 'SERVER_FULL',
        message: 'Phòng hoặc máy chủ đã đầy, thử lại sau ít phút.',
      });
      try {
        ws.close(4001, 'SERVER_FULL');
      } catch {
        // ignore close failure
      }
      return {
        onMessage() {},
        onClose() {},
        onPong() {},
      };
    }

    socketMeta.set(ws, { ...newSocketMeta(clientIp), cookie: guestCookies(cookie) });
    ipConnectionCounts.set(clientIp, (ipConnectionCounts.get(clientIp) ?? 0) + 1);
    if (opts.pinnedRoomCode) opts.onScheduleAlarm?.();

    return buildSocketHandlers(ws);
  }

  let sockKeySeq = 0;
  function newSocketMeta(clientIp: string): SocketMeta {
    return {
      roomCode: null,
      userId: null,
      authUserId: null,
      presenceUserId: null,
      voiceChannel: null,
      sideChannel: null,
      lastPoseAt: 0,
      sockKey: ++sockKeySeq,
      msgTokens: WS_MSG_BURST,
      msgAt: Date.now(),
      msgDropped: 0,
      actTokens: WS_ACT_BURST,
      actAt: Date.now(),
      poseFlipAt: 0,
      poseFlipCount: 0,
      clientIp,
      connectedAt: Date.now(),
      isAlive: true,
    };
  }

  function rehydrateSocket(ws: CoreSocket, att: PersistedSocketAttachment): CoreConnectionHandlers {
    const clientIp = netKey(att.clientIp || 'unknown'); // a socket asleep since an older build holds the full address
    socketMeta.set(ws, newSocketMeta(clientIp));
    ipConnectionCounts.set(clientIp, (ipConnectionCounts.get(clientIp) ?? 0) + 1);
    const meta = socketMeta.get(ws)!;
    meta.connectedAt = att.connectedAt ?? meta.connectedAt;
    meta.cookie = att.cookie;
    meta.guestOk = att.guestOk;
    meta.beatMs = att.beatMs;
    meta.beatAt = att.beatAt;
    meta.tab = att.tab;
    meta.sockSeq = att.sockSeq;

    if (att.roomCode && att.userId) {
      const code = normalizeRoomCode(att.roomCode);
      const room = roomManager.getRoom(code);
      if (room?.participants.some((p) => !p.isBot && p.id === att.userId)) {
        meta.roomCode = code;
        meta.userId = att.userId;
        meta.authUserId = att.authUserId ?? null;
        meta.voiceChannel = att.voiceChannel ?? null;
        if (att.sfu?.sessionId) {
          let roomSfu = sfuSessions.get(code);
          if (!roomSfu) {
            roomSfu = new Map<string, SfuSessionEntry>();
            sfuSessions.set(code, roomSfu);
          }
          roomSfu.set(att.userId, { ...att.sfu });
        }
        meta.sideChannel = att.side?.channel ?? null;
        if (att.side?.sfu?.sessionId) {
          let roomSide = sideSessions.get(code);
          if (!roomSide) sideSessions.set(code, (roomSide = new Map()));
          roomSide.set(att.userId, { ...att.side.sfu });
        }
        roomManager.markParticipantConnected(code, att.userId);
        let set = roomSockets.get(code);
        if (!set) {
          set = new Set<CoreSocket>();
          roomSockets.set(code, set);
        }
        set.add(ws);
      }
    }

    if (att.presence && isValidSocialUserId(att.presence.userId)) {
      meta.presenceUserId = att.presence.userId;
      meta.presencePayload = att.presence;
      let set = userSockets.get(att.presence.userId);
      if (!set) {
        set = new Set<CoreSocket>();
        userSockets.set(att.presence.userId, set);
      }
      set.add(ws);
      presenceTracker.markWsConnected(att.presence);
      showBusiest(att.presence.userId);
    }

    if (att.gmHost?.code && gmRoomManager.verifyHostSecret(att.gmHost.code, att.gmHost.hostSecret)) {
      const code = normalizeRoomCode(att.gmHost.code);
      meta.gmHost = { code, hostSecret: att.gmHost.hostSecret };
      let set = gmHostSockets.get(code);
      if (!set) {
        set = new Set<CoreSocket>();
        gmHostSockets.set(code, set);
      }
      set.add(ws);
      gmHostSecrets.set(ws, att.gmHost.hostSecret);
    }

    if (
      att.gmPlayer?.code &&
      att.gmPlayer.userId &&
      (att.gmPlayer.ref
        ? gmRoomManager.hasRequest(att.gmPlayer.ref, att.gmPlayer.userId, att.gmPlayer.playerToken)
        : gmRoomManager.verifyPlayerToken(att.gmPlayer.code, att.gmPlayer.userId, att.gmPlayer.playerToken))
    ) {
      const code = normalizeRoomCode(att.gmPlayer.code);
      meta.gmPlayer = { ...att.gmPlayer, code };
      let map = gmPlayerSockets.get(code);
      if (!map) {
        map = new Map();
        gmPlayerSockets.set(code, map);
      }
      map.set(ws, { userId: att.gmPlayer.userId, playerToken: att.gmPlayer.playerToken, ref: att.gmPlayer.ref });
    }

    return buildSocketHandlers(ws);
  }

  function buildSocketHandlers(ws: CoreSocket): CoreConnectionHandlers {
    function onPong() {
      const m = socketMeta.get(ws);
      if (m) m.isAlive = true;
    }

    function onClose(): Promise<void> {
      return cleanupClosedSocket(ws, { isDisconnect: true });
    }

    function onMessage(raw: string): Promise<void> | void {
      const currentMeta = socketMeta.get(ws);
      if (!currentMeta) return;
      if (textEncoder.encode(raw).length > MAX_WS_PAYLOAD_BYTES) {
        try {
          ws.close(1009, 'Message too big');
        } catch {
          // ignore close failure
        }
        return;
      }
      currentMeta.isAlive = true;
      currentMeta.seenAt = Date.now();

      if (!opts.disableRateLimits) {
        const t = Date.now();
        currentMeta.msgTokens = Math.min(
          WS_MSG_BURST,
          currentMeta.msgTokens + ((t - currentMeta.msgAt) / 1000) * WS_MSG_RATE_PER_SEC
        );
        currentMeta.msgAt = t;
        if (currentMeta.msgTokens < 1) {
          // Light overflow is dropped silently; sustained flooding closes the socket.
          if (++currentMeta.msgDropped > WS_MSG_DROPS_BEFORE_CLOSE) {
            try {
              ws.close(1008, 'Rate limit exceeded');
            } catch {
              // ignore close failure
            }
          }
          return;
        }
        currentMeta.msgTokens -= 1;
        if (currentMeta.msgTokens > WS_MSG_BURST / 2) currentMeta.msgDropped = 0;
      }

      let msg: Record<string, unknown>;
      try {
        const parsed = parseClientJson(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          sendJson(ws, { type: 'error', message: 'Invalid JSON message' });
          return;
        }
        msg = parsed as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'Invalid JSON message' });
        return;
      }

      const type = String(msg.type || '');
      if (!opts.disableRateLimits && WS_ACT_TYPES.has(type)) {
        const t = Date.now();
        currentMeta.actTokens = Math.min(WS_ACT_BURST, currentMeta.actTokens + ((t - currentMeta.actAt) / 1000) * WS_ACT_RATE_PER_SEC);
        currentMeta.actAt = t;
        if (currentMeta.actTokens < 1) {
          sendJson(ws, { type: 'error', code: 'RATE_LIMITED', message: 'Bạn thao tác quá nhanh, chờ một chút nhé.' });
          return;
        }
        currentMeta.actTokens -= 1;
      }
      if (type === 'ping') {
        // Where the runtime does not answer pings itself (and time them: `lastPingAt`).
        const pinging = socketMeta.get(ws);
        if (pinging) pinging.pingAt = Date.now();
        if (msg.beatMs !== undefined) {
          noteBeat(ws, msg.beatMs);
          syncSocketAttachment(ws); // the runtime's ping time is from before the page hid; this one must survive sleep
          opts.onScheduleAlarm?.();
        }
        sendJson(ws, { type: 'pong' });
        return;
      }

      // High-frequency fast-path for 3D avatar movement synchronization (throttled to <=25Hz per socket)
      if (type === 'room:pose') {
        const code = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));
        const meta = socketMeta.get(ws);
        if (!meta || !meta.userId || meta.roomCode !== code) return;
        const nowPose = Date.now();
        const poseObj = (msg.pose && typeof msg.pose === 'object' ? msg.pose : msg) as Record<
          string,
          unknown
        >;
        // Throttle plain movement only; a roaming/stance/ghost flip is the final word and must go through.
        const prevPose = roomManager.getPlayerPose(code, meta.userId, nowPose);
        const isStateFlip =
          !prevPose ||
          prevPose.isRoaming !== Boolean(poseObj.isRoaming) ||
          prevPose.stance !== poseObj.stance;
        // State flips skip the pose throttle, but only a few per second (otherwise toggling stance bypasses it).
        let flipAllowed = false;
        if (isStateFlip) {
          if (nowPose - meta.poseFlipAt >= 1000) {
            meta.poseFlipAt = nowPose;
            meta.poseFlipCount = 0;
          }
          flipAllowed = meta.poseFlipCount++ < WS_POSE_FLIPS_PER_SEC;
        }
        if (!opts.disableRateLimits && !flipAllowed && nowPose - meta.lastPoseAt < poseMinIntervalMs) return;
        meta.lastPoseAt = nowPose;
        const res = roomManager.updatePlayerPose(code, meta.userId, {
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
        });
        if (res.ok) {
          broadcastPoseToRoom(code, res.pose, ws);
        }
        return;
      }

      if (type === 'room:voice_join') {
        const code = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));
        const meta = socketMeta.get(ws);
        if (!meta || !meta.userId || meta.roomCode !== code) return;
        // Server enforces channel isolation: 'ghost' for dead players, 'wolf' for living wolves at night, else 'living'.
        const allowedChannel = allowedOn(code, meta.userId, 'main');
        const prevChannel = meta.voiceChannel;
        if (!allowedChannel) {
          meta.voiceChannel = null;
          syncSocketAttachment(ws);
          dropSfuSession(code, meta.userId, true);
          if (prevChannel && prevChannel !== 'living') {
            broadcastVoicePeers(code, prevChannel);
          }
          return;
        }
        meta.voiceChannel = allowedChannel;
        syncSocketAttachment(ws);
        const prevSfu = sfuSessions.get(code)?.get(meta.userId);
        if ((prevChannel && prevChannel !== allowedChannel) || (prevSfu && prevSfu.channel !== allowedChannel)) {
          dropSfuSession(code, meta.userId, true);
        }
        if (prevChannel && prevChannel !== allowedChannel) {
          broadcastVoicePeers(code, prevChannel);
        }
        broadcastVoicePeers(code, allowedChannel);
        return;
      }

      // The second link has its own message types: a server that does not know them ignores them, where it would read
      // an extra field on the old ones as the village's link.
      if (type === 'room:voice_side_join') {
        const code = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));
        const meta = socketMeta.get(ws);
        if (!meta || !meta.userId || meta.roomCode !== code) return;
        const allowed = allowedOn(code, meta.userId, 'side');
        const prevChannel = meta.sideChannel;
        const prevSfu = sideSessions.get(code)?.get(meta.userId);
        if (prevSfu && prevSfu.channel !== allowed) dropSfuSession(code, meta.userId, true, 'side');
        if (!allowed && !prevChannel) return;
        meta.sideChannel = allowed;
        syncSocketAttachment(ws);
        if (prevChannel === 'wolf' && allowed !== 'wolf') broadcastVoicePeers(code, 'wolf');
        if (allowed) broadcastVoicePeers(code, allowed, allowed === 'wolf' ? undefined : ws);
        return;
      }

      if (type === 'room:voice_side_leave') {
        const code = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));
        const meta = socketMeta.get(ws);
        if (!meta?.userId || meta.roomCode !== code) return;
        dropSfuSession(code, meta.userId, true, 'side');
        const prevChannel = meta.sideChannel;
        if (!prevChannel) return;
        meta.sideChannel = null;
        syncSocketAttachment(ws);
        if (prevChannel === 'wolf') broadcastVoicePeers(code, 'wolf');
        return;
      }

      if (type === 'room:voice_leave') {
        const code = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));
        const meta = socketMeta.get(ws);
        if (meta?.userId && code) {
          dropSfuSession(code, meta.userId, true);
        }
        if (!meta || !meta.voiceChannel) return;
        const prevChannel = meta.voiceChannel;
        meta.voiceChannel = null;
        syncSocketAttachment(ws);
        if (code) broadcastVoicePeers(code, prevChannel);
        return;
      }

      if (type === 'room:voice_signal' || type === 'room:voice_side_signal') {
        // Peer-to-peer signals are for the mesh fallback; with the SFU nobody needs another player's address.
        if (opts.sfu?.appId && opts.sfu?.appSecret) return;
        const code = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));
        const meta = socketMeta.get(ws);
        const link: VoiceLink = type === 'room:voice_side_signal' ? 'side' : 'main';
        if (!meta || !meta.userId || meta.roomCode !== code || !channelOn(meta, link)) return;
        const targetUserId = String(msg.targetUserId || '').trim().slice(0, 80);
        if (!targetUserId || !msg.signal || typeof msg.signal !== 'object') return;
        const senderChannel = allowedOn(code, meta.userId, link);
        if (!senderChannel) return; // a sleeper signals nobody
        if (channelOn(meta, link) !== senderChannel) {
          setChannel(meta, link, senderChannel);
          syncSocketAttachment(ws);
        }
        const members = roomSockets.get(code);
        if (!members) return;
        for (const sock of members) {
          if (sock === ws || sock.readyState !== WS_OPEN) continue;
          const targetMeta = socketMeta.get(sock);
          if (!targetMeta || targetMeta.userId !== targetUserId) continue;
          const reaches = (l: VoiceLink) => channelOn(targetMeta, l) === senderChannel && allowedOn(code, targetUserId, l) === senderChannel;
          if (!reaches('main') && !reaches('side')) continue;
          sendJson(sock, {
            type: 'room:voice_signal',
            code,
            channel: senderChannel,
            fromUserId: meta.userId,
            signal: msg.signal,
          });
        }
        return;
      }

      if (type === 'room:voice_ice') {
        const code = normalizeRoomCode(String(msg.code || ''));
        const meta = boundSocket(ws, code);
        if (!meta) return;
        const mode = opts.sfu?.appId && opts.sfu?.appSecret ? 'sfu' : 'mesh';
        void (async () => {
          const iceServers = await resolveVoiceIceServers();
          if (!socketMeta.has(ws) || ws.readyState !== WS_OPEN) return;
          sendJson(ws, {
            type: 'room:voice_ice',
            code,
            mode,
            iceServers,
            links: 2,
          });
        })();
        return;
      }

      if (type === 'room:sfu' || type === 'room:sfu_side') {
        const code = normalizeRoomCode(String(msg.code || ''));
        const meta = boundSocket(ws, code);
        if (!meta) return;
        const userId = meta.userId!;
        const link: VoiceLink = type === 'room:sfu_side' ? 'side' : 'main';
        const reqId = String(msg.reqId || '').slice(0, 64);
        const op = String(msg.op || '');
        let channel: VoiceChannel | null = null;
        const sendSfuResult = (payload: Record<string, unknown>) => {
          if (!socketMeta.has(ws) || ws.readyState !== WS_OPEN) return;
          // On the second link the answer names the channel: the client publishes to the pack only when told it is one.
          const named = link === 'side' && payload.ok ? { channel } : {};
          sendJson(ws, { type: 'room:sfu_result', code, reqId, ...named, ...payload });
        };

        if (!opts.sfu?.appId || !opts.sfu?.appSecret) {
          sendSfuResult({ ok: false, error: 'SFU chưa được cấu hình.' });
          return;
        }

        if (op === 'close') {
          dropSfuSession(code, userId, true, link);
          sendSfuResult({ ok: true });
          return;
        }

        channel = allowedOn(code, userId, link);
        if (!channel) {
          sendSfuResult({ ok: false, error: link === 'main' ? 'Ban đêm dân làng không thể dùng voice.' : 'Chưa tham gia kênh voice.' });
          return;
        }
        if (op !== 'session' && !channelOn(meta, link)) {
          sendSfuResult({ ok: false, error: 'Chưa tham gia kênh voice.' });
          return;
        }
        if (channelOn(meta, link) && channelOn(meta, link) !== channel) {
          setChannel(meta, link, channel);
        }
        // A ghost on the village only listens.
        const listensOnly = link === 'side' && channel === 'living';
        if (listensOnly && op === 'publish') {
          sendSfuResult({ ok: false, error: 'Kênh này chỉ nghe.' });
          return;
        }
        const asked = channel;

        void (async () => {
          try {
            if (op === 'session') {
              dropSfuSession(code, userId, true, link);
              const newRes = await sfuFetch('/sessions/new', 'POST');
              if (!newRes.ok) {
                console.warn(`[sfu] session failed status=${newRes.status}`);
                sendSfuResult({ ok: false, error: 'Không thể khởi tạo phiên SFU.' });
                return;
              }
              const newJson = (await newRes.json()) as { sessionId?: unknown };
              const sessionId = typeof newJson?.sessionId === 'string' ? newJson.sessionId : '';
              if (!sessionId) {
                sendSfuResult({ ok: false, error: 'Phiên SFU không hợp lệ.' });
                return;
              }
              const latestMeta = socketMeta.get(ws);
              if (!latestMeta || latestMeta.roomCode !== code || latestMeta.userId !== userId || ws.readyState !== WS_OPEN) {
                return;
              }
              if (!isVoiceChannelPermittedNow(code, userId, asked, link)) {
                dropSfuSession(code, userId, true, link);
                sendSfuResult({ ok: false, error: 'Kênh voice đã thay đổi hoặc bị khóa.' });
                return;
              }

              const sdpObj = msg.sdp as { type?: unknown; sdp?: unknown } | undefined;
              const hasOffer =
                Boolean(sdpObj) &&
                sdpObj?.type === 'offer' &&
                typeof sdpObj.sdp === 'string' &&
                sdpObj.sdp.length > 0 &&
                typeof msg.mid === 'string' &&
                msg.mid.length > 0 &&
                msg.mid.length <= 32;

              // Only the main link publishes with its session: the pack's waits for the channel to be confirmed.
              if (hasOffer && link === 'main') {
                const mid = String(msg.mid);
                const trackRes = await sfuFetch(`/sessions/${encodeURIComponent(sessionId)}/tracks/new`, 'POST', {
                  sessionDescription: { type: 'offer', sdp: sdpObj!.sdp },
                  tracks: [{ location: 'local', mid, trackName: userId }],
                });
                if (!trackRes.ok) {
                  console.warn(`[sfu] session failed status=${trackRes.status}`);
                  sendSfuResult({ ok: false, error: 'Không thể đăng ký track SFU.' });
                  return;
                }
                const trackJson = (await trackRes.json()) as {
                  sessionDescription?: { type?: string; sdp?: string };
                  tracks?: Array<{ errorCode?: string }>;
                };
                const afterTrackMeta = socketMeta.get(ws);
                const stillPermitted = isVoiceChannelPermittedNow(code, userId, asked, link);
                if (
                  !afterTrackMeta ||
                  afterTrackMeta.roomCode !== code ||
                  afterTrackMeta.userId !== userId ||
                  ws.readyState !== WS_OPEN ||
                  !stillPermitted
                ) {
                  void sfuFetch(`/sessions/${encodeURIComponent(sessionId)}/tracks/close`, 'PUT', {
                    tracks: [{ mid }],
                    force: true,
                  }).catch(() => {});
                  if (!stillPermitted) {
                    dropSfuSession(code, userId, true, link);
                    sendSfuResult({ ok: false, error: 'Kênh voice đã thay đổi hoặc bị khóa.' });
                  }
                  return;
                }
                if (trackJson.tracks?.some((t) => Boolean(t.errorCode)) || !trackJson.sessionDescription?.sdp) {
                  sendSfuResult({ ok: false, error: 'SFU từ chối track local.' });
                  return;
                }
                let roomMap = sfuSessions.get(code);
                if (!roomMap) {
                  roomMap = new Map<string, SfuSessionEntry>();
                  sfuSessions.set(code, roomMap);
                }
                const publishId = newPublishId();
                roomMap.set(userId, { sessionId, trackName: userId, mid, channel: asked, publishId });
                syncSocketAttachment(ws);
                sendSfuResult({ ok: true, sdp: trackJson.sessionDescription });
                if (afterTrackMeta.voiceChannel === asked) {
                  broadcastVoicePeers(code, asked);
                }
                return;
              }

              let roomMap = sessionsOf(link).get(code);
              if (!roomMap) {
                roomMap = new Map<string, SfuSessionEntry>();
                sessionsOf(link).set(code, roomMap);
              }
              roomMap.set(userId, { sessionId, trackName: null, mid: null, channel: asked, publishId: null });
              syncSocketAttachment(ws);
              sendSfuResult({ ok: true });
              return;
            }

            const entry = sessionsOf(link).get(code)?.get(userId);
            if (!entry || entry.channel !== asked) {
              sendSfuResult({ ok: false, error: 'Chưa có phiên SFU hợp lệ.' });
              return;
            }

            if (op === 'publish') {
              const sdpObj = msg.sdp as { type?: unknown; sdp?: unknown } | undefined;
              const mid = typeof msg.mid === 'string' ? msg.mid : '';
              if (
                !sdpObj ||
                sdpObj.type !== 'offer' ||
                typeof sdpObj.sdp !== 'string' ||
                sdpObj.sdp.length === 0 ||
                mid.length === 0 ||
                mid.length > 32
              ) {
                sendSfuResult({ ok: false, error: 'Offer SFU không hợp lệ.' });
                return;
              }
              const trackRes = await sfuFetch(`/sessions/${encodeURIComponent(entry.sessionId)}/tracks/new`, 'POST', {
                sessionDescription: { type: 'offer', sdp: sdpObj.sdp },
                tracks: [{ location: 'local', mid, trackName: userId }],
              });
              if (!trackRes.ok) {
                console.warn(`[sfu] publish failed status=${trackRes.status}`);
                if (isSfuSessionGone(trackRes.status)) {
                  dropSfuSession(code, userId, false, link);
                  sendSfuResult({ ok: false, error: 'Chưa có phiên SFU hợp lệ.' });
                  return;
                }
                sendSfuResult({ ok: false, error: 'Không thể đăng ký track SFU.' });
                return;
              }
              const trackJson = (await trackRes.json()) as {
                sessionDescription?: { type?: string; sdp?: string };
                tracks?: Array<{ errorCode?: string }>;
              };
              const afterPublishMeta = socketMeta.get(ws);
              const publishStillPermitted = isVoiceChannelPermittedNow(code, userId, asked, link);
              if (
                !afterPublishMeta ||
                afterPublishMeta.roomCode !== code ||
                afterPublishMeta.userId !== userId ||
                channelOn(afterPublishMeta, link) !== asked ||
                ws.readyState !== WS_OPEN ||
                sessionsOf(link).get(code)?.get(userId) !== entry ||
                !publishStillPermitted
              ) {
                void sfuFetch(`/sessions/${encodeURIComponent(entry.sessionId)}/tracks/close`, 'PUT', {
                  tracks: [{ mid }],
                  force: true,
                }).catch(() => {});
                if (!publishStillPermitted) {
                  dropSfuSession(code, userId, true, link);
                  sendSfuResult({ ok: false, error: 'Kênh voice đã thay đổi hoặc bị khóa.' });
                }
                return;
              }
              if (trackJson.tracks?.some((t) => Boolean(t.errorCode)) || !trackJson.sessionDescription?.sdp) {
                sendSfuResult({ ok: false, error: 'SFU từ chối track local.' });
                return;
              }
              entry.trackName = userId;
              entry.mid = mid;
              entry.publishId = newPublishId();
              syncSocketAttachment(ws);
              sendSfuResult({ ok: true, sdp: trackJson.sessionDescription });
              broadcastVoicePeers(code, asked);
              return;
            }

            if (op === 'pull') {
              const rawIds = Array.isArray(msg.userIds) ? msg.userIds : [];
              const uniqueIds: string[] = [];
              const seenIds = new Set<string>();
              for (const rawId of rawIds) {
                if (typeof rawId !== 'string') continue;
                const cleanId = rawId.trim().slice(0, 80);
                if (!cleanId || seenIds.has(cleanId)) continue;
                seenIds.add(cleanId);
                uniqueIds.push(cleanId);
                if (uniqueIds.length >= 25) break;
              }

              // Every mid is remembered (a forgotten one would outlive the right to hear): past the cap, start over.
              // 500 mids are under 4 KB of the socket attachment's 16.
              if ((entry.pulled?.length ?? 0) > 500) {
                dropSfuSession(code, userId, true, link);
                sendSfuResult({ ok: false, error: 'Chưa có phiên SFU hợp lệ.' });
                return;
              }

              const members = roomSockets.get(code);
              const validTargets: Array<{ userId: string; sessionId: string; trackName: string }> = [];
              if (members) {
                for (const uid of uniqueIds) {
                  if (uid === userId) continue;
                  // The pack is heard from either link (older clients hold it on the main one); anything else only there.
                  const from = (asked === 'wolf' ? (['main', 'side'] as const) : (['main'] as const)).find((l) => {
                    const t = sessionsOf(l).get(code)?.get(uid);
                    return (
                      t?.sessionId &&
                      t.trackName &&
                      t.channel === asked &&
                      allowedOn(code, uid, l) === asked &&
                      Array.from(members).some((s) => {
                        if (s.readyState !== WS_OPEN) return false;
                        const tm = socketMeta.get(s);
                        return tm?.userId === uid && channelOn(tm, l) === asked;
                      })
                    );
                  });
                  if (!from) continue;
                  const target = sessionsOf(from).get(code)!.get(uid)!;
                  validTargets.push({ userId: uid, sessionId: target.sessionId, trackName: target.trackName! });
                }
              }

              if (validTargets.length === 0) {
                sendSfuResult({ ok: true, tracks: [] });
                return;
              }

              const pullRes = await sfuFetch(`/sessions/${encodeURIComponent(entry.sessionId)}/tracks/new`, 'POST', {
                tracks: validTargets.map((t) => ({
                  location: 'remote',
                  sessionId: t.sessionId,
                  trackName: t.trackName,
                })),
              });
              if (!pullRes.ok) {
                console.warn(`[sfu] pull failed status=${pullRes.status}`);
                if (isSfuSessionGone(pullRes.status)) {
                  dropSfuSession(code, userId, false, link);
                  sendSfuResult({ ok: false, error: 'Chưa có phiên SFU hợp lệ.' });
                  return;
                }
                sendSfuResult({ ok: false, error: 'Không thể kéo luồng SFU.' });
                return;
              }
              const pullJson = (await pullRes.json()) as {
                requiresImmediateRenegotiation?: boolean;
                sessionDescription?: { type?: string; sdp?: string };
                tracks?: Array<{ mid?: string; sessionId?: string; trackName?: string; errorCode?: string }>;
              };
              const mids = (pullJson.tracks ?? []).flatMap((t) => (typeof t?.mid === 'string' && t.mid ? [t.mid] : []));
              if (sessionsOf(link).get(code)?.get(userId) === entry) {
                entry.pulled = [...(entry.pulled ?? []), ...mids];
                syncSocketAttachment(ws);
              } else {
                closeSfuTracks(entry.sessionId, mids); // lost the right to hear while Cloudflare was answering
              }
              const afterPullMeta = socketMeta.get(ws);
              const pullStillPermitted = isVoiceChannelPermittedNow(code, userId, asked, link);
              if (
                !afterPullMeta ||
                afterPullMeta.roomCode !== code ||
                afterPullMeta.userId !== userId ||
                channelOn(afterPullMeta, link) !== asked ||
                ws.readyState !== WS_OPEN ||
                !pullStillPermitted
              ) {
                if (!pullStillPermitted) {
                  dropSfuSession(code, userId, true, link);
                  sendSfuResult({ ok: false, error: 'Kênh voice đã thay đổi hoặc bị khóa.' });
                }
                return;
              }
              const targetByKey = new Map<string, string>();
              const targetByTrackName = new Map<string, string>();
              for (const t of validTargets) {
                targetByKey.set(`${t.sessionId}:${t.trackName}`, t.userId);
                targetByTrackName.set(t.trackName, t.userId);
              }
              const mappedTracks: Array<{ userId: string; mid: string }> = [];
              const responseTracks = pullJson.tracks || [];
              for (let idx = 0; idx < responseTracks.length; idx++) {
                const tr = responseTracks[idx];
                if (!tr || tr.errorCode || typeof tr.mid !== 'string' || !tr.mid) continue;
                const matchedUserId =
                  (typeof tr.sessionId === 'string' && typeof tr.trackName === 'string'
                    ? targetByKey.get(`${tr.sessionId}:${tr.trackName}`)
                    : undefined) ??
                  (typeof tr.trackName === 'string' ? targetByTrackName.get(tr.trackName) : undefined) ??
                  validTargets[idx]?.userId;
                if (matchedUserId) {
                  mappedTracks.push({ userId: matchedUserId, mid: tr.mid });
                }
              }
              sendSfuResult({
                ok: true,
                ...(pullJson.sessionDescription ? { sdp: pullJson.sessionDescription } : {}),
                requiresImmediateRenegotiation: Boolean(pullJson.requiresImmediateRenegotiation),
                tracks: mappedTracks,
              });
              return;
            }

            if (op === 'renegotiate') {
              const sdpObj = msg.sdp as { type?: unknown; sdp?: unknown } | undefined;
              if (!sdpObj || sdpObj.type !== 'answer' || typeof sdpObj.sdp !== 'string' || !sdpObj.sdp) {
                sendSfuResult({ ok: false, error: 'SDP answer không hợp lệ.' });
                return;
              }
              const renegRes = await sfuFetch(`/sessions/${encodeURIComponent(entry.sessionId)}/renegotiate`, 'PUT', {
                sessionDescription: { type: 'answer', sdp: sdpObj.sdp },
              });
              if (!renegRes.ok) {
                console.warn(`[sfu] renegotiate failed status=${renegRes.status}`);
                if (isSfuSessionGone(renegRes.status)) {
                  dropSfuSession(code, userId, false, link);
                  sendSfuResult({ ok: false, error: 'Chưa có phiên SFU hợp lệ.' });
                  return;
                }
                sendSfuResult({ ok: false, error: 'Renegotiate SFU thất bại.' });
                return;
              }
              sendSfuResult({ ok: true });
              return;
            }

            sendSfuResult({ ok: false, error: 'Lệnh SFU không hợp lệ.' });
          } catch {
            sendSfuResult({ ok: false, error: 'Lỗi kết nối SFU.' });
          }
        })();
        return;
      }

      if (type === 'presence:identify') {
        const userObj = (msg.user && typeof msg.user === 'object' ? msg.user : msg) as Record<
          string,
          unknown
        >;
        const uid = String(userObj.userId || userObj.id || '').trim().slice(0, 80);
        if (!isValidSocialUserId(uid)) return;
        // The socket first: a socket over its own cap does not use up its network's.
        if (!checkWsRateBucket(wsIdentifyRateMap, `s:${currentMeta.sockKey}`, WS_IDENTIFY_PER_SOCKET, 60_000)) return;
        if (currentMeta.clientIp !== 'unknown' && !checkWsRateBucket(wsIdentifyRateMap, `n:${currentMeta.clientIp}`, WS_IDENTIFY_PER_NET, 60_000)) return;
        const status =
          userObj.status === 'in_lobby' || userObj.status === 'in_match'
            ? userObj.status
            : 'online';
        const roomCode =
          typeof userObj.roomCode === 'string' && userObj.roomCode.trim()
            ? normalizeRoomCode(userObj.roomCode)
            : undefined;
        const presencePayload = {
          userId: uid,
          displayName: String(userObj.displayName || userObj.name || 'Player').slice(0, 40),
          avatar: String(userObj.avatar || '🐺').slice(0, 16),
          status,
          roomCode,
        } as const;

        if (uid.startsWith('acc_')) {
          const rawToken = typeof msg.authToken === 'string' ? msg.authToken.trim() : '';
          if (!rawToken) return;
          const verifyAndBind = async (secret: string) => {
            if (!socketMeta.has(ws) || ws.readyState !== WS_OPEN) return;
            const session = verifySessionToken(rawToken, secret);
            if (!session || session.userId !== uid) return;
            // A device that slept through the change learns of it here; `/api/accounts/me` tells it why.
            if (!(await checkAccountExists(session.userId, session.iat))) return void sendJson(ws, { type: 'session:revoked' });
            if (!socketMeta.has(ws) || ws.readyState !== WS_OPEN) return;
            await bindSocketPresence(ws, presencePayload);
          };
          if (sessionSecret !== null) {
            void verifyAndBind(sessionSecret);
          } else {
            void sessionSecretReady.then(verifyAndBind);
          }
          return;
        }

        // Guests have no token: accept a client-generated usr_* id (presence only, grants nothing),
        // or a guest id the socket already proved via room:join + playerSecret.
        if (!uid.startsWith('usr_') && socketMeta.get(ws)?.userId !== uid) return;
        return bindSocketPresence(ws, presencePayload);
      }

      if (type === 'friend:invite') {
        const meta = socketMeta.get(ws);
        const fromUserId = meta?.presenceUserId; // bound only for an id this browser holds
        const targetUserId = String(msg.targetUserId || '').trim().slice(0, 80);
        const roomCode = normalizeRoomCode(String(msg.roomCode || meta?.roomCode || ''));
        if (!fromUserId || !isValidSocialUserId(targetUserId) || roomCode.length < 3) return;
        // Sender must really be in that room, and may not spam invites.
        if (meta?.roomCode !== roomCode || !roomManager.getRoom(roomCode)?.participants.some((p) => p.id === fromUserId)) {
          return;
        }
        const now = Date.now();
        // Per friend: two friends asked one after the other must both hear it.
        // ponytail: kept for the life of the socket; bounded by WS message limits.
        const asked = (meta.lastInviteAt ??= new Map());
        if (now - (asked.get(targetUserId) ?? 0) < 1500) return;
        if (asked.size > 100) asked.clear();
        asked.set(targetUserId, now);
        // Nobody at this table needs asking to it, and the pop-up would let a dead player ping a living one.
        if (roomManager.getRoom(roomCode)!.participants.some((p) => p.id === targetUserId)) return;
        // Only from the seat this socket sat down in, the proof a kick asks for.
        if (meta.userId === fromUserId && roomManager.pardon(roomCode, fromUserId, targetUserId)) scheduleSnapshotSave();
        const forward = () => forwardInvite(roomCode, fromUserId, targetUserId);
        // A per-room object has no guest claims of its own (the check at binding passes anything), so it asks the hub.
        // A room socket opened before the browser's first cookie carries none, so a seat proven since (over HTTP, by
        // the cookie) speaks for itself; only the socket that sat down in it may use that.
        const seatProven = meta.userId === fromUserId && roomManager.isProvenGuest(roomCode, fromUserId);
        if (opts.holdsGuest && !fromUserId.startsWith('acc_') && !seatProven) {
          return opts.holdsGuest(fromUserId, meta.cookie).then((held) => (held ? forward() : undefined));
        }
        return forward();
      }

      const lockCode = normalizeRoomCode(String(msg.code || socketMeta.get(ws)?.roomCode || ''));

      // Noted as the join arrives, not when its turn at the room lock comes: a later "I am hidden" ping must win.
      const joining = type === 'room:join' ? socketMeta.get(ws) : undefined;
      if (joining) {
        noteBeat(ws, msg.beatMs);
        joining.tab = typeof msg.tab === 'string' ? msg.tab.slice(0, 16) : undefined;
        joining.sockSeq = Number(msg.sock) || 0;
      }

      const handleRoomBoundMessage = async () => {
        try {
          if (type === 'room:list') {
            sendJson(ws, { type: 'room:list', rooms: listAllOpenRooms() });
            // Lobby modal reads GM rooms from the same WS push instead of a separate HTTP call.
            if (!opts.pinnedRoomCode) sendJson(ws, { type: 'gm:room_list', rooms: gmRoomManager.listRooms() });
            return;
          }

          if (type.startsWith('room:')) {
            const activeMeta = socketMeta.get(ws);
            if (activeMeta?.userId && activeMeta.roomCode) {
              roomManager.markActive(activeMeta.roomCode, activeMeta.userId);
            }
          }

          if (type === 'room:join') {
            if (opts.rejectDirectRoomJoin) {
              sendJson(ws, {
                type: 'error',
                code: 'RELOAD_REQUIRED',
                message: 'Máy chủ vừa cập nhật — vui lòng tải lại trang để vào phòng.',
              });
              return;
            }
            const code = normalizeRoomCode(String(msg.code || ''));
            const pinned = opts.pinnedRoomCode?.();
            if (pinned && code !== pinned) {
              sendJson(ws, { type: 'error', message: 'Sai mã phòng kết nối.' });
              return;
            }
            const user = (msg.user || {}) as {
              id?: string;
              name?: string;
              avatar?: string;
              elo?: number;
            };
            if (!user.id || !user.name) {
              sendJson(ws, { type: 'error', message: 'Thiếu thông tin người chơi.' });
              return;
            }

            const cleanUserId = String(user.id).slice(0, 64);
            const rawAuthToken = typeof msg.authToken === 'string' ? msg.authToken.trim() : '';
            let verifiedAccountUserId: string | null = null;
            if (cleanUserId.startsWith('acc_')) {
              if (!rawAuthToken) {
                sendJson(ws, { type: 'error', message: 'Cần đăng nhập lại.' });
                return;
              }
              const secret = sessionSecret ?? (await sessionSecretReady);
              if (!socketMeta.has(ws)) return;
              const session = verifySessionToken(rawAuthToken, secret);
              if (!session || session.userId !== cleanUserId) {
                sendJson(ws, { type: 'error', message: 'Phiên đăng nhập không hợp lệ.' });
                return;
              }
              if (!(await checkAccountExists(session.userId, session.iat))) {
                sendJson(ws, { type: 'session:revoked' });
                sendJson(ws, {
                  type: 'error',
                  code: 'ACCOUNT_NOT_FOUND',
                  message: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.',
                });
                return;
              }
              if (!socketMeta.has(ws)) return;
              verifiedAccountUserId = session.userId;
            }

            const meta = socketMeta.get(ws);
            if (
              verifiedAccountUserId &&
              typeof msg.guestSeatId === 'string' &&
              roomManager.claimSeat(code, msg.guestSeatId, String(msg.guestSeatSecret || ''), verifiedAccountUserId) &&
              meta?.userId === msg.guestSeatId
            ) {
              meta.userId = verifiedAccountUserId; // same chair, not a second identity on this socket
            }
            const existingRoom = roomManager.getRoom(code);
            if (!existingRoom && msg.createIfMissing !== false && !(await mayCreateRoom(meta?.clientIp || 'unknown'))) {
              sendJson(ws, {
                type: 'error',
                code: 'RATE_LIMITED',
                message: 'Bạn tạo phòng quá nhanh. Vui lòng thử lại sau ít phút.',
              });
              return;
            }

            if (!socketMeta.has(ws)) return;

            const alreadyParticipant = Boolean(
              existingRoom?.participants.some((p) => !p.isBot && p.id === cleanUserId)
            );
            const providedSecret =
              typeof msg.playerSecret === 'string' ? msg.playerSecret.trim() : undefined;
            // Only the cookie says a public guest id is this browser's: it decides whether results are written, and
            // lets a closed and reopened tab, which lost the room secret, take its seat back.
            const holdsCookie = !cleanUserId.startsWith('acc_') && (await holdsGuest(cleanUserId, meta?.cookie));
            const cookieProof = alreadyParticipant && !verifiedAccountUserId && holdsCookie;
            const seated =
              alreadyParticipant &&
              (roomManager.verifyPlayerSecret(code, cleanUserId, providedSecret) || verifiedAccountUserId === cleanUserId || cookieProof);
            if (!seated && (await gameClosed())) {
              sendJson(ws, { type: 'error', code: GAME_CLOSED, message: GAME_CLOSED_TEXT });
              return;
            }
            // A client draws a new room's code itself: a draw that landed on an open room is taken, not an invitation
            // into it. No guess was made, so nothing is counted. (`?join=` and the room list send `false`.)
            if (!alreadyParticipant && existingRoom && !existingRoom.isPrivate && msg.createIfMissing === true) {
              sendJson(ws, { type: 'error', code: 'JOIN_REJECTED', codeTaken: true, message: CODE_TAKEN });
              return;
            }
            // A room open to all answers anybody; the limit is on finding the others by their code.
            if (!seated && (!existingRoom || existingRoom.isPrivate)) {
              // A private room asked for as if to create it counts as a wrong code, or that would be a way to probe.
              const taken = msg.createIfMissing !== false && Boolean(existingRoom);
              const wrong = taken || (msg.createIfMissing === false && !existingRoom) ? code : null;
              if (!(await mayTryCode(meta?.clientIp || 'unknown', wrong))) {
                sendJson(ws, { type: 'error', code: 'JOIN_REJECTED', message: CODES_LOCKED });
                return;
              }
              if (taken) {
                sendJson(ws, { type: 'error', code: 'JOIN_REJECTED', codeTaken: true, message: CODE_TAKEN });
                return;
              }
              if (!socketMeta.has(ws)) return;
            }
            if (
              alreadyParticipant &&
              roomManager.hasPlayerSecret(code, cleanUserId) &&
              !roomManager.verifyPlayerSecret(code, cleanUserId, providedSecret) &&
              verifiedAccountUserId !== cleanUserId &&
              !cookieProof
            ) {
              sendJson(ws, {
                type: 'error',
                message: 'Bạn đang ở phòng này trên máy hoặc tab khác.',
              });
              return;
            }

            // Kicked while reloading or offline: say so, instead of the refusal a fresh join by code gets.
            if (msg.isReconnect === true && roomManager.wasKickedWithSecret(code, cleanUserId, providedSecret)) {
              sendJson(ws, { type: 'room:kicked', code, targetId: cleanUserId, reason: 'Chủ phòng đã mời bạn ra khỏi phòng.' });
              return;
            }
            // Back after the lobby gave the chair away: say so instead of quietly seating them again.
            if (msg.isReconnect === true && roomManager.lostLobbySeat(code, cleanUserId, providedSecret)) {
              sendJson(ws, { type: 'error', code: 'JOIN_REJECTED', lapsed: true, message: 'Bạn đã mất ghế vì mất kết nối quá lâu.' });
              return;
            }

            const existingSockets = roomSockets.get(code);
            if (existingSockets) {
              const conflictingSocket = Array.from(existingSockets).find(
                (s) =>
                  s !== ws &&
                  s.readyState === WS_OPEN &&
                  socketMeta.get(s)?.userId === cleanUserId
              );
              if (conflictingSocket) {
                const conflictAuth = socketMeta.get(conflictingSocket)?.authUserId ?? null;
                const tokenMatches = Boolean(
                  verifiedAccountUserId &&
                    verifiedAccountUserId === cleanUserId &&
                    (!conflictAuth || conflictAuth === verifiedAccountUserId)
                );
                const secretMatches = Boolean(
                  providedSecret && roomManager.verifyPlayerSecret(code, cleanUserId, providedSecret)
                );
                if (!tokenMatches && !secretMatches && !cookieProof) {
                  sendJson(ws, {
                    type: 'error',
                    message: 'Bạn đang ở phòng này trên một kết nối khác.',
                  });
                  return;
                }
                // Replace stale socket cleanly on authenticated reconnect: the newest tab wins.
                releaseSocket(conflictingSocket, code, true);
              }
            }

            // Same socket, new identity: the previous one must not stay "online" forever.
            const previous = socketMeta.get(ws);
            if (previous?.userId && previous.userId !== cleanUserId && previous.roomCode === code) {
              void detachSocketFromRoom(ws, { isDisconnect: true }); // never await: we already hold the room lock
            }

            const result = roomManager.createOrJoinRoom(
              code,
              {
                id: cleanUserId,
                // An account sits under its profile name: the owner may have just changed it.
                name: ((verifiedAccountUserId && (await profileName(verifiedAccountUserId))) || String(user.name)).slice(0, 40),
                avatar: String(user.avatar || '🐺').slice(0, 16),
                elo: Number(user.elo) || 1500,
              },
              {
                villageSize: typeof msg.villageSize === 'number' ? msg.villageSize : undefined,
                mapBiome: msg.mapBiome,
                timerConfig:
                  msg.timerConfig && typeof msg.timerConfig === 'object'
                    ? (msg.timerConfig as {
                        nightActionSec?: number;
                        dayDiscussSec?: number;
                        dayVoteSec?: number;
                      })
                    : undefined,
                createIfMissing: msg.createIfMissing !== false,
                avatarConfig: msg.avatarConfig,
                lang: msg.lang === 'en' ? 'en' : msg.lang === 'vi' ? 'vi' : undefined,
                net: meta?.clientIp,
              }
            );

            if (!result.ok) {
              if (msg.isReconnect === true && !existingRoom) {
                sendJson(ws, {
                  type: 'room:closed',
                  code,
                  reason: `Phòng ${code} đã bị hủy vì không còn người chơi nào.`,
                });
                sendJson(ws, { type: 'room:list', rooms: roomManager.listOpenRooms() });
                return;
              }
              sendJson(ws, { type: 'error', code: 'JOIN_REJECTED', message: result.error });
              sendJson(ws, { type: 'room:list', rooms: roomManager.listOpenRooms() });
              return;
            }

            if (meta && meta.roomCode && meta.roomCode !== result.room.code) {
              detachSocketFromRoom(ws);
            }

            roomManager.noteSeating(result.room.code, cleanUserId, providedSecret, holdsCookie);
            const playerSecret = roomManager.getOrIssuePlayerSecret(result.room.code, cleanUserId);

            if (meta) {
              meta.roomCode = result.room.code;
              meta.userId = cleanUserId;
              meta.authUserId = verifiedAccountUserId;
              syncSocketAttachment(ws);
            }
            let set = roomSockets.get(result.room.code);
            if (!set) {
              set = new Set<CoreSocket>();
              roomSockets.set(result.room.code, set);
            }
            set.add(ws);

            sendJson(ws, {
              type: 'room:joined',
              code: result.room.code,
              userId: cleanUserId,
              playerSecret,
            });
            const existingPoses = filterPosesForViewer(
              result.room.code,
              cleanUserId,
              roomManager.getPlayerPoses(result.room.code)
            );
            if (Object.keys(existingPoses).length > 0) {
              sendJson(ws, {
                type: 'room:poses',
                code: result.room.code,
                poses: existingPoses,
              });
            }
            await bindSocketPresence(ws, {
              userId: cleanUserId,
              displayName: String(user.name).slice(0, 40),
              avatar: String(user.avatar || '🐺').slice(0, 16),
              status: result.room.status === 'in_match' ? 'in_match' : 'in_lobby',
              roomCode: result.room.code,
            });
            // Back during the night: only this phone hears of it.
            broadcastRoomState(result.room.code, 'room:state', true, result.hushed ? ws : undefined);
            broadcastOpenRooms(result.room.code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:leave') {
            const targetCode = normalizeRoomCode(String(msg.code || ''));
            const currentCode = socketMeta.get(ws)?.roomCode;
            if (!targetCode || currentCode === targetCode) {
              detachSocketFromRoom(ws);
            }
            sendJson(ws, { type: 'room:list', rooms: roomManager.listOpenRooms() });
            return;
          }

          if (type === 'room:kick') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.kickParticipant(code, meta.userId!, String(msg.targetId || ''));
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastToRoom(code, {
              type: 'room:kicked',
              code,
              targetId: res.kickedId,
              reason: 'Chủ phòng đã mời bạn ra khỏi phòng.',
            });
            detachKickedUserSockets(code, res.kickedId);
            broadcastRoomState(code, 'room:state', false);
            broadcastOpenRooms(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:add_bot') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.addBot(code, meta.userId!);
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastRoomState(code, 'room:state', false);
            broadcastOpenRooms(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:fill_bots') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.fillBots(code, meta.userId!);
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastRoomState(code, 'room:state', false);
            broadcastOpenRooms(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:config') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const config = (msg.config || {}) as {
              villageSize?: number;
              timerConfig?: { nightActionSec?: number; dayDiscussSec?: number; dayVoteSec?: number };
              rolePool?: unknown;
              mapBiome?: unknown;
              isPrivate?: unknown;
            };
            const res = roomManager.updateConfig(code, meta.userId!, config);
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastRoomState(code, 'room:state', false);
            broadcastOpenRooms(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:start') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.startMatch(code, meta.userId!, { net: await aiNet(meta.clientIp) });
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastRoomPresenceStatus(code, 'in_match');
            broadcastRoomState(code, 'room:match_started');
            broadcastOpenRooms(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:back_to_lobby') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.backToRoom(code, meta.userId!);
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastRoomState(code, 'room:state');
            scheduleSnapshotSave(true);
            return;
          }

          if (type === 'room:restart') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.restartMatch(code, meta.userId!, { net: await aiNet(meta.clientIp) });
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastRoomPresenceStatus(code, 'in_match');
            broadcastRoomState(code, 'room:match_started');
            broadcastOpenRooms(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:night_action') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const actionObj = (msg.action && typeof msg.action === 'object'
              ? msg.action
              : msg) as Record<string, unknown>;
            const actionType = String(actionObj.actionType || '') as OnlineNightActionType;
            if (!VALID_NIGHT_ACTIONS.has(actionType)) {
              sendJson(ws, { type: 'error', message: 'Loại hành động đêm không hợp lệ.' });
              return;
            }
            const beforeMatch = roomManager.getMatchState(code);
            const prevPhase = beforeMatch?.phase;
            const prevStep = beforeMatch?.nightStepIndex;
            const res = roomManager.submitNightAction(code, meta.userId!, {
              actionType,
              targetId:
                actionObj.targetId === null || actionObj.targetId === undefined
                  ? null
                  : String(actionObj.targetId).slice(0, 64),
              secondTargetId:
                actionObj.secondTargetId === null || actionObj.secondTargetId === undefined
                  ? null
                  : String(actionObj.secondTargetId).slice(0, 64),
            });
            if (!res.ok) {
              refusePress(ws, code, meta.userId!, res.error);
              return;
            }
            applyEloIfNeeded(code, res.eloUpdates);
            const afterMatch = roomManager.getMatchState(code);
            if (
              prevPhase === 'night' &&
              afterMatch?.phase === 'night' &&
              afterMatch.nightStepIndex === prevStep
            ) {
              // C-2 anti-leak: mid-step night picks/confirm_done MUST NOT broadcast room:state to sleeping villagers
              sendNightPick(code, meta.userId!, actionType);
            } else {
              broadcastRoomState(code, 'room:state');
            }
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:day_ready') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const ready = msg.ready !== false;
            const res = roomManager.submitDayReady(code, meta.userId!, ready, Date.now());
            if (!res.ok) {
              refusePress(ws, code, meta.userId!, res.error);
              return;
            }
            if (res.transitioned) {
              broadcastRoomState(code, 'room:state');
            } else {
              broadcastMatchStateOnly(code);
            }
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:here') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = boundSocket(ws, code);
            if (!meta || !roomManager.markHere(code, meta.userId!)) return;
            const match = roomManager.getMatchState(code);
            // Inside a hush only the sender hears back: a frame to everybody would be a signal. (At night nothing changes.)
            if (match?.gate?.hushUntil !== undefined) sendJson(ws, { type: 'room:match_state', code, view: roomManager.getMatchViewForUser(code, meta.userId!, Date.now()), serverNow: Date.now() });
            else broadcastMatchStateOnly(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:gate_ready') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.submitGateReady(code, meta.userId!, String(msg.gate || ''), Number(msg.round), Date.now());
            if (!res.ok || !res.changed) return;
            // Hushed: only the presser hears back, or the timing of the frames would show who had a film to watch.
            if (res.hushed) sendJson(ws, { type: 'room:match_state', code, view: roomManager.getMatchViewForUser(code, meta.userId!, Date.now()), serverNow: Date.now() });
            else if (res.opened) broadcastRoomState(code, 'room:state');
            else broadcastMatchStateOnly(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:advance_phase') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const expectedStepIndex =
              typeof msg.expectedStepIndex === 'number' && !Number.isNaN(msg.expectedStepIndex)
                ? msg.expectedStepIndex
                : undefined;
            const res = roomManager.advancePhase(code, meta.userId!, Date.now(), expectedStepIndex);
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            applyEloIfNeeded(code, res.eloUpdates);
            broadcastRoomState(code, 'room:state');
            scheduleSnapshotSave();
            return;
          }

          if (type === 'room:set_lang') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const nextLang = msg.lang === 'en' ? 'en' : 'vi';
            roomManager.setParticipantLang(code, meta.userId!, nextLang);
            scheduleSnapshotSave(true);
            const now = Date.now();
            const view = roomManager.getMatchViewForUser(code, meta.userId!, now);
            if (view) {
              sendJson(ws, { type: 'room:match_state', code, view, serverNow: now });
            }
            return;
          }

          if (type === 'room:chat') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const chatId = String((msg.message as Partial<RealtimeChatMessage> | undefined)?.id || '').slice(0, 80);
            const meta = boundSocket(ws, code);
            if (!meta) {
              sendJson(ws, { type: 'error', message: 'Bạn chưa tham gia phòng này.', chatId }); // named, so the line is marked unsent
              return;
            }
            // Counted for the person (a reconnect keeps it) and for the socket (one socket cannot swap people to reset).
            const underLimit = (key: string) => checkWsRateBucket(wsChatRateMap, key, WS_CHAT_LIMIT, WS_CHAT_WINDOW_MS);
            if (!underLimit(`${code}:u${meta.userId}`) || !underLimit(`${code}:s${meta.sockKey}`)) {
              sendJson(ws, {
                type: 'error',
                code: 'RATE_LIMITED',
                message: 'Bạn gửi tin nhắn quá nhanh. Vui lòng chờ vài giây.',
                chatId,
              });
              return;
            }
            const rawMsg = (msg.message && typeof msg.message === 'object'
              ? msg.message
              : {}) as Partial<RealtimeChatMessage>;
            const res = roomManager.postChat(code, {
              id: safeClientChatId(rawMsg.id, meta.userId!),
              senderId: meta.userId!,
              senderName: String(
                roomManager.getRoom(code)?.participants.find((p) => p.id === meta.userId)?.name ||
                  'Player'
              ),
              text: String(rawMsg.text || ''),
              timestamp: Date.now(),
              isGhost: Boolean(rawMsg.isGhost),
              isWolf: Boolean(rawMsg.isWolf),
              isSystem: false,
            });
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error, chatId });
              return;
            }
            broadcastChatToRoom(code, res.message);
            scheduleSnapshotSave(true);
            return;
          }

          if (type === 'room:prop') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const ev = msg.event as RealtimePropEvent;
            if (!ev || !ev.targetPlayerId || !VALID_PROP_TYPES.has(ev.propType)) {
              return;
            }
            const propEvent: RealtimePropEvent = {
              id: String(ev.id || `prop_${Date.now()}`).slice(0, 64),
              propType: ev.propType,
              fromPlayerId: meta.userId!,
              targetPlayerId: String(ev.targetPlayerId).slice(0, 64),
              timestamp: Date.now(),
            };
            const res = roomManager.recordProp(code, propEvent);
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            broadcastToRoom(code, { type: 'room:prop', code, event: propEvent });
            roomManager.botAi?.onProp?.(code, propEvent);
            scheduleSnapshotSave(true);
            return;
          }

          if (type === 'room:emote') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const ev = msg.event as RealtimeEmoteEvent | undefined;
            if (!ev || !VALID_EMOTE_IDS.has(ev.emote)) return;
            const res = roomManager.recordEmote(code, {
              id: String(ev.id || `emote_${Date.now()}`).slice(0, 64),
              playerId: meta.userId!, // never trust the client-supplied actor
              emote: ev.emote,
              timestamp: Date.now(),
            });
            if (!res.ok) {
              sendJson(ws, { type: 'error', message: res.error });
              return;
            }
            // Excludes the sender (already playing it locally); no snapshot save: nothing durable changed.
            broadcastToRoom(code, { type: 'room:emote', code, event: res.event }, ws);
            return;
          }

          if (type === 'room:vote') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const meta = requireBoundSocket(ws, code);
            if (!meta) return;
            const res = roomManager.castVote(code, meta.userId!, String(msg.targetId || ''));
            if (!res.ok) {
              refusePress(ws, code, meta.userId!, res.error);
              return;
            }
            broadcastToRoom(code, { type: 'room:votes', code, votes: res.votes });
            broadcastMatchStateOnly(code);
            scheduleSnapshotSave();
            return;
          }

          if (type === 'gm:subscribe_host') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const hostSecret =
              typeof msg.hostSecret === 'string' ? msg.hostSecret.trim() : undefined;
            if (code.length < 3) return;
            if (!gmRoomManager.verifyHostSecret(code, hostSecret)) {
              sendJson(ws, {
                type: 'error',
                message: 'Chỉ Quản Trò sở hữu phòng mới có quyền theo dõi toàn bộ vai trò.',
              });
              return;
            }
            detachSocketFromGMRoom(ws);
            let set = gmHostSockets.get(code);
            if (!set) {
              set = new Set<CoreSocket>();
              gmHostSockets.set(code, set);
            }
            set.add(ws);
            gmHostSecrets.set(ws, hostSecret);
            const meta = socketMeta.get(ws);
            if (meta) {
              meta.gmHost = { code, hostSecret };
              syncSocketAttachment(ws);
            }
            seeGMHost(code, Date.now());
            const hostState = gmRoomManager.getHostState(code);
            if (hostState) {
              sendJson(ws, { type: 'gm:host_state', room: hostState });
              pushGMRequests(code);
            }
            return;
          }

          if (type === 'gm:subscribe_player') {
            const code = normalizeRoomCode(String(msg.code || ''));
            const userId = String(msg.userId || '').trim().slice(0, 64);
            const playerToken =
              typeof msg.playerToken === 'string' ? msg.playerToken.trim() : undefined;
            if (code.length < 3 || !userId) return;
            if (!gmRoomManager.verifyPlayerToken(code, userId, playerToken)) {
              // Taken off while offline: the reconnect is where the phone finds out.
              const seat = gmRoomManager.removedSeat(code, userId, playerToken);
              sendJson(ws, seat !== null ? { type: 'gm:player_removed', code, seat } : { type: 'error', message: 'Mã xác thực người chơi không hợp lệ.' });
              return;
            }
            detachSocketFromGMRoom(ws);
            let map = gmPlayerSockets.get(code);
            if (!map) {
              map = new Map<CoreSocket, { userId: string; playerToken: string }>();
              gmPlayerSockets.set(code, map);
            }
            map.set(ws, { userId, playerToken: playerToken! });
            const meta = socketMeta.get(ws);
            if (meta) {
              meta.gmPlayer = { code, userId, playerToken: playerToken! };
              syncSocketAttachment(ws);
            }
            const view = gmRoomManager.getPlayerView(code, userId);
            if (view) {
              sendJson(ws, { type: 'gm:player_state', view });
            }
            return;
          }

          if (type === 'gm:subscribe_request') {
            const ref = String(msg.ref || '').slice(0, 64);
            const userId = String(msg.userId || '').trim().slice(0, 64);
            const playerToken = String(msg.token || '').slice(0, 64);
            const code = gmRoomManager.codeOfRef(ref);
            if (!code || !userId) {
              sendJson(ws, { type: 'gm:request_state', ref, state: 'closed' });
              return;
            }
            detachSocketFromGMRoom(ws);
            let map = gmPlayerSockets.get(code);
            if (!map) gmPlayerSockets.set(code, (map = new Map()));
            const sub = { userId, playerToken, ref };
            map.set(ws, sub);
            const meta = socketMeta.get(ws);
            if (meta) {
              meta.gmPlayer = { code, userId, playerToken, ref };
              syncSocketAttachment(ws);
            }
            answerAsking(code, ws, sub);
            pushGMRequests(code);
            return;
          }

          if (type === 'gm:unsubscribe') {
            detachSocketFromGMRoom(ws);
            return;
          }
        } catch {
          sendJson(ws, { type: 'error', message: 'Máy chủ gặp lỗi, thử lại nhé.' });
        }
      };

      if (type.startsWith('room:') && lockCode) {
        return withRoomLock(lockCode, handleRoomBoundMessage);
      }
      return handleRoomBoundMessage();
    }

    return { onMessage, onClose, onPong };
  }

  async function tick(now = Date.now()): Promise<void> {
    for (const [sock, m] of idleSockets()) {
      if (now - m.connectedAt >= WS_JOIN_DEADLINE_MS) dropSocket(sock, 4002, 'JOIN_TIMEOUT');
    }
    // Before the rooms tick, so that the same tick names them.
    await Promise.all(beatingSeats().filter(([, lost]) => now >= lost + OUT_SHOWN_MS).map(([sock, lost]) => dropSocket(sock, 4003, 'SILENT', lost)));
    const allCodes = roomManager.listAllRoomCodes();
    const tasks = allCodes.map((code) =>
      withRoomLock(code, () => {
        const res = roomManager.tickRoom(code, now);
        if (!res.changed) {
          if (res.quiet) scheduleSnapshotSave();
          applyEloIfNeeded(code, undefined, now);
          return;
        }
        if (res.deleted) {
          broadcastRoomClosed(
            code,
            res.closedReason || 'Phòng đã bị hủy vì tất cả người chơi đã rời đi.'
          );
          broadcastOpenRooms(code);
          scheduleSnapshotSave();
          return;
        }
        if (res.hostChanged) {
          broadcastHostChanged(code, res.hostChanged);
        }
        applyEloIfNeeded(code, res.eloUpdates, now);
        broadcastRoomState(code, 'room:state');
        broadcastOpenRooms(code);
        scheduleSnapshotSave();
      })
    );
    // A moderator's open socket counts by when it last spoke; a phone locked for long stops pinging.
    for (const [code, set] of gmHostSockets) {
      for (const sock of set) {
        if (sock.readyState === WS_OPEN && gmRoomManager.verifyHostSecret(code, gmHostSecrets.get(sock))) seeGMHost(code, lastSeen(sock));
      }
    }
    const gone = gmRoomManager.takeAway(now);
    if (gone.length > 0) announceGMPresence(gone);
    const prunedGm = gmRoomManager.pruneIdleRooms(now);
    if (prunedGm.length > 0) {
      for (const code of prunedGm) broadcastGMRoomUpdates(code); // waiting phones hear the room closed
      scheduleSnapshotSave();
      broadcastOpenGMRooms();
    }
    await Promise.all(tasks);
  }

  const idleSockets = () => (opts.pinnedRoomCode ? [...socketMeta].filter(([, m]) => !hasJoined(m)) : []);

  function getNextAlarmAt(now = Date.now()): number | null {
    const roomAt = roomManager.getNextTickAt(now);
    const joinAt = idleSockets().map(([, m]) => m.connectedAt + WS_JOIN_DEADLINE_MS);
    // Every owed write is paid, given up or gone with its room. One in flight asks for a later look, never a past one.
    const eloAt = roomManager.listAllRoomCodes().flatMap((code) =>
      (roomManager.getMatchState(code)?.owedRatings ?? []).map((o) =>
        eloInFlight.has(o.key) ? Math.max(o.nextAt, now + ELO_RETRY_BASE_MS) : o.nextAt
      )
    );
    const silentAt = beatingSeats().map(([, lost]) => lost + OUT_SHOWN_MS);
    const candidates = [roomAt, ...joinAt, ...silentAt, gmRoomManager.getNextIdleExpiryAt(), gmRoomManager.getNextAwayAt(now), lazyFlushAt, ...eloAt].filter(
      (t): t is number => t !== null
    );
    return candidates.length ? Math.min(...candidates) : null;
  }

  function heartbeat() {
    for (const [sock, meta] of Array.from(socketMeta.entries())) {
      if (!meta.isAlive) {
        cleanupClosedSocket(sock, { isDisconnect: true });
        try {
          if (sock.terminate) sock.terminate();
          else sock.close();
        } catch {
          // ignore
        }
        continue;
      }
      meta.isAlive = false;
      try {
        sock.ping?.();
      } catch {
        // ignore
      }
    }
  }

  function closeAll() {
    for (const t of dawnVoiceTimers.values()) clearTimeout(t);
    if (botFlushTimer) clearTimeout(botFlushTimer);
    botFlushTimer = null;
    void flushSnapshotsNow();
    if (snapshotTimer) {
      clearTimeout(snapshotTimer);
      snapshotTimer = null;
    }
    for (const sock of Array.from(socketMeta.keys())) {
      cleanupClosedSocket(sock, { isDisconnect: true });
      try {
        if (sock.terminate) sock.terminate();
        else sock.close();
      } catch {
        // ignore
      }
    }
    wsRoomCreateRateMap.clear();
    wsChatRateMap.clear();
    sfuSessions.clear();
    sideSessions.clear();
  }

  return {
    revokeAccount,
    apiRouter,
    aiSource,
    roomManager,
    gmRoomManager,
    presenceTracker,
    onConnection,
    rehydrateSocket,
    tick,
    getNextAlarmAt,
    heartbeat,
    flushSnapshotsNow,
    broadcastOpenRooms,
    deliverUserEvent,
    closeAll,
    ready: sessionSecretReady.then(() => undefined),
  };
}
