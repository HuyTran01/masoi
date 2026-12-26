import type {
  OpenRoomSummary,
  RealtimeChatMessage,
  RealtimePlayerPose,
  RealtimeEmoteEvent,
  RealtimePropEvent,
  RealtimeRoomState,
  RealtimeTimerConfig,
} from '../server/realtimeRooms';
import { passwordChange } from './account';
import { noteKind, serverText, type NoteKind } from './serverText';
import { keepsGuestCookie, tabGuestId } from './guestIdentity';
import type { GMAskStatus, GMHostRequest, GMRoomHostState, GMRoomPlayerView, GMRoomSummary } from '../server/gmRooms';
import type {
  OnlineNightActionType,
  OnlinePlayerMatchView,
} from '../server/onlineMatchEngine';
import type { Language, RoleId } from '../types/game';
import type { AgrouMapBiome } from '../game/agrouMechanics';
import type { VoiceChannelKind } from './ghostVoiceMesh';

export type TransportMode = 'ws' | 'http';

export type ServerWsEvent =
  | { type: 'room:state'; room: RealtimeRoomState }
  | { type: 'room:joined'; code: string; userId?: string; playerSecret: string }
  | { type: 'room:list'; rooms: OpenRoomSummary[] }
  | { type: 'room:kicked'; code: string; targetId: string; reason: string }
  | { type: 'room:closed'; code: string; reason: string }
  | { type: 'room:superseded'; code: string }
  | {
      type: 'room:host_changed';
      code: string;
      previousHostId: string;
      previousHostName: string;
      newHostId: string;
      newHostName: string;
      reason: 'left' | 'disconnected' | 'afk';
      timestamp: number;
    }
  | { type: 'room:match_started'; room: RealtimeRoomState }
  | { type: 'room:match_state'; code: string; view: OnlinePlayerMatchView; serverNow: number }
  | { type: 'room:chat'; code: string; message: RealtimeChatMessage }
  | { type: 'room:prop'; code: string; event: RealtimePropEvent }
  | { type: 'room:emote'; code: string; event: RealtimeEmoteEvent }
  | { type: 'room:votes'; code: string; votes: Record<string, string> }
  | { type: 'room:pose'; code: string; pose: RealtimePlayerPose }
  | { type: 'room:poses'; code: string; poses: Record<string, RealtimePlayerPose> }
  | {
      type: 'room:voice_peers';
      code: string;
      channel: VoiceChannelKind;
      peers: Array<{ userId: string; name: string; hasAudio?: boolean; publishId?: string }>;
    }
  | { type: 'room:voice_ice'; code: string; mode?: 'sfu' | 'mesh'; iceServers: RTCIceServer[]; links?: number }
  | {
      type: 'room:sfu_result';
      code: string;
      reqId: string;
      ok: boolean;
      error?: string;
      sdp?: RTCSessionDescriptionInit;
      requiresImmediateRenegotiation?: boolean;
      tracks?: Array<{ userId: string; mid: string }>;
      channel?: VoiceChannelKind;
    }
  | {
      type: 'room:voice_signal';
      code: string;
      channel: VoiceChannelKind;
      fromUserId: string;
      signal: {
        kind: 'offer' | 'answer' | 'ice';
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      };
    }
  | { type: 'presence:update' }
  | { type: 'friend:updated'; reason?: string }
  /** The server refused this device's account session: ask `/api/accounts/me` why. */
  | { type: 'session:revoked' }
  | {
      type: 'friend:invite';
      fromUserId: string;
      fromName: string;
      fromAvatar: string;
      roomCode: string;
      sentAt: number;
    }
  | { type: 'gm:host_state'; room: GMRoomHostState }
  | { type: 'gm:player_state'; view: GMRoomPlayerView }
  | { type: 'gm:player_removed'; code: string; seat: number }
  | { type: 'gm:room_list'; rooms: GMRoomSummary[] }
  | { type: 'gm:host_requests'; code: string; requests: GMHostRequest[] }
  | ({ type: 'gm:request_state'; ref: string } & GMAskStatus)
  | { type: 'error'; message: string; code?: string; chatId?: string; lapsed?: boolean; codeTaken?: boolean; note?: NoteKind };

type EventListener = (event: ServerWsEvent) => void;
type StatusListener = (status: 'connecting' | 'connected' | 'disconnected') => void;
type TransportListener = (mode: TransportMode) => void;

interface RoomJoinParams {
  code: string;
  user: { id: string; name: string; avatar: string; elo: number };
  villageSize?: number;
  mapBiome?: AgrouMapBiome;
  timerConfig?: Partial<RealtimeTimerConfig>;
  createIfMissing?: boolean;
  authToken?: string;
  avatarConfig?: { hat?: string; cloakColor?: number };
  lang?: Language;
  /** Taking back a seat we already had (page reload): a closed room or a kick is reported, never a new seat after a kick. */
  isReconnect?: boolean;
  /** A guest seat of ours that this signed-in join takes over (see RealtimeRoomManager.claimSeat). */
  guestSeatId?: string;
  guestSeatSecret?: string;
}

type ActiveGmSub =
  | { kind: 'host'; code: string; hostSecret?: string }
  | { kind: 'player'; code: string; userId: string; playerToken?: string }
  | { kind: 'request'; ref: string; userId: string; token: string };

const ROOM_POLL_MS = 1000;
const GM_POLL_MS = 1500;
const WS_PING_INTERVAL_MS = 25_000;
const SERVER_FULL_RECONNECT_MS = 60_000;
export const HTTP_QUOTA_BACKOFF_MS = 30_000;
/**
 * The server takes 600 requests a minute from one address, and a café of phones with WebSocket blocked is one address.
 * So a crowded table asks less often from the start, and a "busy" answer slows everybody for a while.
 */
const HTTP_BUSY_POLL_MS = 2500;
const HTTP_BUSY_HOLD_MS = 60_000;
const CROWD = 8;
const CROWD_POLL_PER_HEAD_MS = 150;
const HTTP_TIMEOUT_MS = 8000;
const ROOM_CHECK_MS = 5000;
const ROOM_QUIET_MS = 8000;
/** A seated page pings its room this often whatever else it hears, or the server takes a silent phone for present. */
export const ROOM_BEAT_MS = 8000;
const currentBeatMs = () => (typeof document !== 'undefined' && document.hidden ? 0 : ROOM_BEAT_MS);

let beatScript: string | undefined;
/** `setInterval` that a hidden tab does not slow to once a minute: the ticks come from a worker. */
function steadyInterval(ms: number, fn: () => void): () => void {
  // Two independent sources, the tab's own timer and the worker's: whichever a browser stalls or refuses (a worker
  // blocked by CSP fails later, with no throw), the other keeps the pace. A tick on the heels of another is skipped.
  let last = -Infinity;
  const tick = () => {
    const now = Date.now();
    if (now >= last && now - last < ms / 2) return;
    last = now;
    fn();
  };
  const timer = window.setInterval(tick, ms);
  let worker: Worker | undefined;
  try {
    beatScript ??= URL.createObjectURL(new Blob(['onmessage = (e) => setInterval(() => postMessage(0), e.data)'], { type: 'text/javascript' }));
    worker = new Worker(beatScript);
    worker.onerror = () => worker?.terminate();
    worker.onmessage = tick;
    worker.postMessage(ms);
  } catch {
    // the tab's timer alone
  }
  return () => {
    window.clearInterval(timer);
    worker?.terminate();
  };
}
const ROOM_REOPEN_TIMEOUT_MS = 10_000;
const REVERTIBLE_ACTIONS = new Set(['vote', 'night_action', 'day_ready']);
/** Sent by the page itself, not by a press: a failure of one of these is not news. */
const BACKGROUND_ACTIONS = new Set(['here', 'set_lang', 'pose']);

/** Ensures reconnect/poll delays stay at least the remaining 429/503 quota backoff window. */
export function computeQuotaBackoffDelayMs(
  baseDelayMs: number,
  quotaBackoffUntil: number,
  now = Date.now()
): number {
  const remaining = Math.max(0, quotaBackoffUntil - now);
  return remaining > 0 ? Math.max(baseDelayMs, remaining) : baseDelayMs;
}
const MSG = {
  full: ['Phòng hoặc máy chủ đã đầy, thử lại sau ít phút.', 'Room or server is full, try again in a few minutes.'],
  quota: ['Máy chủ miễn phí đã hết lượt hôm nay. Online mở lại lúc 7 giờ sáng (giờ Việt Nam). Chơi với máy vẫn được.', 'The free server is used up for today. Online is back at 07:00 Vietnam time (00:00 UTC). Playing against bots still works.'],
  busy: ['Máy chủ đang bận, thử lại sau ít phút.', 'The server is busy, try again in a few minutes.'],
  join: ['Không thể tham gia phòng.', 'Could not join the room.'],
  conn: ['Lỗi kết nối máy chủ phòng chơi.', 'Room server connection error.'],
  kicked: ['Chủ phòng đã mời bạn ra khỏi phòng.', 'The host removed you from the room.'],
  closed: ['Phòng đã bị hủy vì không còn người chơi nào.', 'The room was closed because no players remain.'],
  send: ['Không thể gửi thao tác đến máy chủ.', 'Could not send the action to the server.'],
} as const;
/** The client's own "the link failed" lines: stale once the room answers again. */
export const isLinkErrorText = (text: string) => ([...MSG.conn, ...MSG.join] as string[]).includes(text);
const WS_INITIAL_HANDSHAKE_TIMEOUT_MS = 15_000;
const WS_INITIAL_RETRY_MS = 1500;
const WS_UPGRADE_PROBE_TIMEOUT_MS = 8000;

/** Commands that only mean something in the phase they were clicked in (chat does not: it is always sent). */
const PHASE_CLICKS = new Set(['room:vote', 'room:day_ready', 'room:gate_ready', 'room:night_action']);
const phaseOf = (v: OnlinePlayerMatchView) => `${v.matchId}:${v.round}:${v.phase}:${v.nightStepIndex}`;

export function normalizeClientCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}

function secretStorageKey(code: string, userId: string): string {
  return `werewolf_room_secret:${normalizeClientCode(code)}:${userId}`;
}

function loadCachedPlayerSecret(code: string, userId: string): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage.getItem(secretStorageKey(code, userId));
  } catch {
    return null;
  }
}

function saveCachedPlayerSecret(code: string, userId: string, secret: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(secretStorageKey(code, userId), secret);
  } catch {
    // ignore storage quota errors
  }
}

class WerewolfRealtimeClient {
  private lang(): 'vi' | 'en' {
    let lang: string | null | undefined = this.activeRoomJoin?.lang;
    if (!lang) {
      // Kicked/closed/GM messages have no active room: fall back to the saved UI language.
      try {
        lang = localStorage.getItem('werewolf_lang');
      } catch {
        // storage blocked: Vietnamese default
      }
    }
    return lang === 'en' ? 'en' : 'vi';
  }

  private msg(k: keyof typeof MSG): string {
    return MSG[k][this.lang() === 'en' ? 1 : 0];
  }

  private isCurrentRoom(code: string): boolean {
    return Boolean(this.activeRoomJoin) && normalizeClientCode(this.activeRoomJoin!.code) === normalizeClientCode(code);
  }

  private ws: WebSocket | null = null;
  private roomWs: WebSocket | null = null;
  private roomWsCode: string | null = null;
  private roomPendingQueue: Array<Record<string, unknown>> = [];
  private roomReconnectTimer: number | null = null;
  private roomOpenTimer: number | null = null;
  private roomPingTimer: number | null = null;
  private roomLastInboundAt = 0;
  private roomReconnectAttempt = 0;
  private roomReconnectFailures = 0;
  private roomHasConnectedOnce = false;
  private roomLeaveCloseTimer: number | null = null;
  private listeners = new Set<EventListener>();
  private statusListeners = new Set<StatusListener>();
  private transportListeners = new Set<TransportListener>();
  private roomDownListeners = new Set<(down: boolean) => void>();
  /** HTTP transport: the last room request failed (network or 5xx). */
  private httpRoomDown = false;
  /** The HTTP rejoin of a seat we hold never landed (we were offline): the first poll that gets through sends it again. */
  private httpRejoinDue = false;
  private rejoinedFor = '';
  /** Clicks of one game phase made while the socket was down; sent only if the server is still in that phase. */
  private heldClicks: Array<{ code: string; phase: string; payload: Record<string, unknown> }> = [];
  /** Game clicks written to the room socket with no pong since: it may be dead without a word. */
  private unprovenClicks: Array<{ code: string; phase: string; payload: Record<string, unknown> }> = [];
  /** Pings the room socket has not answered: a pong vouches only for what went before its own ping. */
  private roomPingsOut = 0;
  private stopRoomBeat: (() => void) | null = null;
  /** This page, and its room sockets in order: a join over HTTP says which of them it has given up. */
  private readonly tab = Math.random().toString(36).slice(2, 10);
  private roomSockSeq = 0;
  /** Votes and night presses over HTTP go one at a time; `lostPresses` tells a waiting confirm its pick never landed. */
  private pressChain: Promise<unknown> = Promise.resolve();
  private pressesOut = 0;
  private lostPresses = 0;
  private roomPingedAt = 0;
  /** Chat written to a room socket and not heard back: a socket that had gone dead swallows it without a word. */
  private unheardChat = new Map<string, { code: string; message: RealtimeChatMessage; at: number }>();
  /** Those of them that did not go out again with the queue; the next room:state shows which still have to. */
  private chatToResend: string[] = [];
  /** Last server truth, re-emitted when a game action does not get through. */
  private lastView: { event: Extract<ServerWsEvent, { type: 'room:match_state' }>; at: number } | null = null;
  private lastVotes: ServerWsEvent | null = null;
  private status: 'connecting' | 'connected' | 'disconnected' = 'disconnected';
  private transportMode: TransportMode = 'ws';
  private pendingQueue: Array<Record<string, unknown>> = [];
  private reconnectTimer: number | null = null;
  private wsOpenTimer: number | null = null;
  private wsPingTimer: number | null = null;
  private wsUpgradeTimer: number | null = null;
  private wsUpgradeProbeTimer: number | null = null;
  private wsUpgradeAttempts = 0;
  private lastInboundAt = 0;
  private wsReconnectFailures = 0;
  private lowerVersionStreak = 0;
  private wsUpgradeProbe: WebSocket | null = null;
  private initialWsFailures = 0;
  private reconnectAttempt = 0;
  private hasConnectedOnce = false;

  private activeRoomJoin: RoomJoinParams | null = null;
  /** Code whose room:state has shown us seated for `activeRoomJoin`. */
  private seatedCode: string | null = null;
  /** The seat we held while trying another code; taken back if that join comes to nothing. */
  private previousSeat: RoomJoinParams | null = null;
  /** Join params of a room another tab of the same user took over; only takeOverRoom() (user click) reuses them. */
  private supersededJoin: RoomJoinParams | null = null;
  private activeGmSub: ActiveGmSub | null = null;
  private activePresenceIdentity: {
    userId: string;
    displayName: string;
    avatar: string;
    elo?: number;
    status?: 'online' | 'in_lobby' | 'in_match';
    roomCode?: string;
    authToken?: string;
  } | null = null;
  private playerSecrets = new Map<string, string>(); // `${code}:${userId}` -> secret
  private roomJoinPromise: Promise<void> | null = null;

  private roomPollTimer: number | null = null;
  private roomPollInFlight = false;
  private quotaBackoffUntil = 0;
  private lastRoomUpdatedAt = 0;
  private lastRoomVersion = 0;
  private lastHostChangeTsByCode = new Map<string, number>();
  private activeVoiceChannel: { code: string; channel: VoiceChannelKind } | null = null;
  private launchedMatchIds = new Map<string, number>();
  private seenChatIds = new Set<string>();
  private seenPropIds = new Set<string>();
  private seenEmoteIds = new Set<string>();
  private lastVotesJson = '';

  private gmPollTimer: number | null = null;
  private gmPollInFlight = false;
  /** The day's allowance is gone. */
  private httpBackoffActive = false;
  private busyUntil = 0;
  /** People at this table and seats at the moderator's, for the polling pace. */
  private roomHeads = 0;
  private gmHeads = 0;
  private roomPollEvery = 0;
  private gmPollEvery = 0;
  /** Which back-off the player was last told about, so each is said once. */
  private backoffNotice: 'quota' | 'busy' | null = null;
  /** The sentence that notice was said with. */
  private backoffSaid = '';
  private visibilityBound = false;

  getStatus() {
    return this.status;
  }

  getTransportMode(): TransportMode {
    return this.transportMode;
  }

  private emit(event: ServerWsEvent) {
    if (event.type === 'error') event = { ...event, note: event.note ?? noteKind(event.message), message: serverText(event.message, this.lang()) };
    else if (event.type === 'room:kicked' || event.type === 'room:closed') event = { ...event, reason: serverText(event.reason, this.lang()) };
    if (event.type === 'room:match_state') {
      this.lastView = { event, at: Date.now() };
      this.lastVotes = null;
    } else if (event.type === 'room:votes') {
      this.lastVotes = event;
    } else if (event.type === 'gm:host_state') {
      this.gmHeads = event.room.seats?.length ?? 0;
    } else if (event.type === 'gm:player_state') {
      this.gmHeads = event.view.totalPlayers ?? 0;
    } else if (event.type === 'room:state') {
      this.roomHeads = event.room.participants?.filter((p) => !p.isBot).length ?? 0;
      const me = this.activeRoomJoin?.user.id;
      if (this.isCurrentRoom(event.room.code) && event.room.participants?.some((p) => p.id === me)) {
        this.seatedCode = normalizeClientCode(event.room.code);
        if (this.previousSeat) this.releaseSeat(this.previousSeat);
        this.previousSeat = null;
      }
    } else if (event.type === 'error' && event.code === 'JOIN_REJECTED' && this.activeRoomJoin) {
      // Refused means no seat: nothing may send this join again (reconnect, wardrobe save, HTTP fallback).
      this.dropJoin(this.activeRoomJoin.code);
    }
    this.listeners.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.error('[realtimeClient] listener error', err);
      }
    });
  }

  private setStatus(next: 'connecting' | 'connected' | 'disconnected') {
    this.status = next;
    this.statusListeners.forEach((fn) => fn(next));
  }

  private setTransportMode(next: TransportMode) {
    if (this.transportMode === next) return;
    this.transportMode = next;
    if (next === 'ws') this.httpRejoinDue = false; // the room socket asks for the seat itself
    this.transportListeners.forEach((fn) => fn(next));
  }

  /** The room has its own socket (one Durable Object per room): it can drop while the shared one stays up. */
  subscribeRoomDown(listener: (down: boolean) => void): () => void {
    this.roomDownListeners.add(listener);
    listener(this.isRoomDown());
    return () => {
      this.roomDownListeners.delete(listener);
    };
  }

  /** The room's own socket is open: voice travels on it, whatever the shared one is doing. */
  isRoomOpen(): boolean {
    return this.roomWs?.readyState === 1;
  }

  private isRoomDown(): boolean {
    if (!this.activeRoomJoin) return false;
    return this.transportMode === 'http' ? this.httpRoomDown : this.roomWs?.readyState !== 1; // 1 = OPEN
  }

  private setHttpRoomDown(down: boolean) {
    if (this.httpRoomDown === down) return;
    this.httpRoomDown = down;
    if (down) {
      // the first poll that gets through must carry the whole truth, not "unchanged"
      this.lastRoomUpdatedAt = 0;
      this.lastRoomVersion = 0;
      this.lastVotesJson = '';
    }
    this.notifyRoomDown();
  }

  /** A game action did not reach the server: put the screen back to what the server last said. */
  private revertToServerState(code: string) {
    // The next poll must answer in full, in case the action did land and only the reply was lost.
    this.lastRoomUpdatedAt = 0;
    this.lastRoomVersion = 0;
    this.lastVotesJson = '';
    const view = this.lastView;
    if (!view || view.event.code !== code) return;
    const votes = this.lastVotes;
    this.emit({ ...view.event, serverNow: view.event.serverNow + (Date.now() - view.at) });
    if (votes) this.emit(votes);
  }

  private notifyRoomDown() {
    const down = this.isRoomDown();
    this.roomDownListeners.forEach((fn) => fn(down));
  }

  private bindVisibilityListener() {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    const resume = (e?: Event) => {
      // Tell the room right away whether this tab is watched or hidden: non-exact JSON reaches the server handler.
      if (e?.type === 'visibilitychange' && this.roomWs && this.roomWs.readyState === WebSocket.OPEN) {
        try {
          this.roomWs.send(JSON.stringify({ type: 'ping', beatMs: currentBeatMs() }));
          this.roomPingsOut += 1; // its pong must not count for a click's ping
        } catch {
          // ignore
        }
      }
      if (document.hidden) return;
      if (this.transportMode === 'http') {
        this.probeWsSoon();
        if (this.activeRoomJoin) void this.pollOnlineRoomOnce();
        if (this.activeGmSub) void this.pollGMRoomOnce();
      } else {
        this.probeWsHealth(e?.type === 'online');
      }
    };
    document.addEventListener('visibilitychange', resume);
    // Mobile browsers freeze sockets in the background; do not wait ~50s of ping misses to notice.
    if (typeof window !== 'undefined') window.addEventListener('online', resume);
  }

  /** On tab focus / network back: reconnect dead sockets now, ping stale ones and reconnect if no reply. */
  private probeWsHealth(force = false) {
    if (this.listeners.size === 0 || this.transportMode !== 'ws') return;
    const STALE_MS = 10_000;
    const PROBE_REPLY_MS = 2500;

    const hub = this.ws;
    if (!hub || hub.readyState === WebSocket.CLOSED || hub.readyState === WebSocket.CLOSING) {
      this.forceReconnect();
      return;
    }
    // A moderator coming back says so: a ping is answered without the server running, so it learns nothing from one.
    if (hub.readyState === WebSocket.OPEN && this.activeGmSub?.kind === 'host') {
      hub.send(JSON.stringify(this.toGmWsPayload(this.activeGmSub)));
    }
    if (hub.readyState === WebSocket.OPEN && (force || Date.now() - this.lastInboundAt > STALE_MS)) {
      const before = this.lastInboundAt;
      try {
        hub.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // ignore; the timer below handles it
      }
      window.setTimeout(() => {
        if (this.ws === hub && this.lastInboundAt === before) this.forceReconnect();
      }, PROBE_REPLY_MS);
    }

    if (!this.activeRoomJoin) return;
    const code = this.activeRoomJoin.code;
    const room = this.roomWs;
    if (!room || room.readyState === WebSocket.CLOSED || room.readyState === WebSocket.CLOSING) {
      this.ensureRoomSocket(code, true);
      return;
    }
    if (room.readyState === WebSocket.OPEN && (force || Date.now() - this.roomLastInboundAt > STALE_MS)) {
      const before = this.roomLastInboundAt;
      try {
        room.send(JSON.stringify({ type: 'ping' }));
        this.roomPingsOut += 1;
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        if (this.roomWs === room && this.roomLastInboundAt === before) {
          this.closeRoomSocket(false);
          this.ensureRoomSocket(code, true);
        }
      }, PROBE_REPLY_MS);
    }
  }

  private clearWsOpenTimer() {
    if (this.wsOpenTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.wsOpenTimer);
      this.wsOpenTimer = null;
    }
  }

  private clearWsPingTimer() {
    if (this.wsPingTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.wsPingTimer);
      this.wsPingTimer = null;
    }
  }

  private startWsPingTimer(socket: WebSocket) {
    this.clearWsPingTimer();
    if (typeof window === 'undefined') return;
    this.wsPingTimer = window.setInterval(() => {
      if (this.ws === socket && socket.readyState === WebSocket.OPEN) {
        if (Date.now() - this.lastInboundAt > 2 * WS_PING_INTERVAL_MS) {
          socket.close(); // half-dead socket: let onclose drive reconnect
          return;
        }
        socket.send(JSON.stringify({ type: 'ping' }));
      } else {
        this.clearWsPingTimer();
      }
    }, WS_PING_INTERVAL_MS);
  }

  private getActiveRoomSocket(code: string): WebSocket | null {
    if (this.roomWs && this.roomWsCode === code) return this.roomWs;
    // Allow isolated voice/test callers that never opened a room connection to use the base socket.
    if (!this.roomWs && !this.activeRoomJoin) return this.ws;
    return null;
  }

  private getWsUrl(roomCode?: string): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = `${protocol}//${window.location.host}/ws`;
    return roomCode ? `${base}?room=${encodeURIComponent(roomCode)}` : base;
  }

  private clearRoomTimers() {
    if (typeof window === 'undefined') return;
    if (this.roomOpenTimer !== null) {
      window.clearTimeout(this.roomOpenTimer);
      this.roomOpenTimer = null;
    }
    if (this.roomPingTimer !== null) {
      window.clearInterval(this.roomPingTimer);
      this.roomPingTimer = null;
    }
    this.stopRoomBeat?.();
    this.stopRoomBeat = null;
    if (this.roomReconnectTimer !== null) {
      window.clearTimeout(this.roomReconnectTimer);
      this.roomReconnectTimer = null;
    }
    if (this.roomLeaveCloseTimer !== null) {
      window.clearTimeout(this.roomLeaveCloseTimer);
      this.roomLeaveCloseTimer = null;
    }
  }

  private closeRoomSocket(resetState = true) {
    this.clearRoomTimers();
    // Whatever replaces the socket, the clicks it may have swallowed are kept.
    this.holdUnprovenClicks();
    if (this.roomWs) {
      try {
        this.roomWs.onopen = null;
        this.roomWs.onmessage = null;
        this.roomWs.onclose = null;
        this.roomWs.onerror = null;
        this.roomWs.close();
      } catch {
        // ignore
      }
      this.roomWs = null;
    }
    if (resetState) {
      this.roomWsCode = null;
      this.roomPendingQueue = [];
      this.roomHasConnectedOnce = false;
      this.roomReconnectAttempt = 0;
      this.roomReconnectFailures = 0;
    }
    this.notifyRoomDown();
  }

  private startRoomPingTimer(socket: WebSocket) {
    if (typeof window === 'undefined') return;
    if (this.roomPingTimer !== null) {
      window.clearInterval(this.roomPingTimer);
      this.roomPingTimer = null;
    }
    this.stopRoomBeat?.();
    this.stopRoomBeat = steadyInterval(ROOM_BEAT_MS, () => {
      if (this.roomWs !== socket || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ type: 'ping' }));
      this.roomPingsOut += 1;
    });
    // Wi-Fi without internet closes nothing: ping a quiet room, and replace the socket if no answer comes.
    // A busy match sends enough on its own, so this adds no traffic there.
    this.roomPingedAt = 0;
    this.roomPingTimer = window.setInterval(() => {
      if (this.roomWs === socket && socket.readyState === WebSocket.OPEN) {
        if (this.roomPingedAt && this.roomLastInboundAt < this.roomPingedAt) {
          if (Date.now() - this.roomPingedAt < ROOM_CHECK_MS) return; // a click's ping, not answered yet
          // not socket.close(): on a dead link its close event can take minutes
          const code = this.roomWsCode!;
          this.closeRoomSocket(false);
          this.ensureRoomSocket(code, true);
          this.revertToServerState(code); // what was clicked into the dead link is not on the server
          return;
        }
        this.roomPingedAt = 0;
        if (Date.now() - this.roomLastInboundAt > ROOM_QUIET_MS) {
          this.roomPingedAt = Date.now();
          socket.send(JSON.stringify({ type: 'ping' }));
          this.roomPingsOut += 1;
        }
      } else if (this.roomPingTimer !== null) {
        window.clearInterval(this.roomPingTimer);
        this.roomPingTimer = null;
      }
    }, ROOM_CHECK_MS);
  }

  /** Runs after the press before it, whether that one got through or not. */
  private inTurn(run: () => unknown) {
    this.pressesOut += 1;
    this.pressChain = this.pressChain.then(run).catch(() => undefined).finally(() => (this.pressesOut -= 1));
  }

  /** The socket they were written to is gone: they go out again if the phase has not moved (see heldClicks). */
  private holdUnprovenClicks() {
    // older than anything held while the socket was down
    this.heldClicks.unshift(...this.unprovenClicks);
    this.unprovenClicks = [];
  }

  private ensureRoomSocket(rawCode: string, replayIfReconnect = false) {
    const code = normalizeClientCode(rawCode);
    if (!code || typeof window === 'undefined' || this.transportMode === 'http') return;
    if (typeof WebSocket === 'undefined') {
      this.switchToHttpTransport();
      return;
    }
    if (this.roomLeaveCloseTimer !== null) {
      window.clearTimeout(this.roomLeaveCloseTimer);
      this.roomLeaveCloseTimer = null;
    }
    if (this.roomWs && this.roomWsCode === code) {
      if (
        this.roomWs.readyState === WebSocket.OPEN ||
        this.roomWs.readyState === WebSocket.CONNECTING
      ) {
        return;
      }
    }
    // Also when the old socket already died: its queued actions and reconnect state belong to the old room.
    if (this.roomWsCode && this.roomWsCode !== code) {
      this.closeRoomSocket();
    }

    this.holdUnprovenClicks(); // a CLOSING socket is replaced right here, its close event never heard
    this.roomWsCode = code;
    try {
      const socket = new WebSocket(this.getWsUrl(code));
      this.roomSockSeq += 1;
      this.roomWs = socket;
      this.notifyRoomDown();
      const flags = { serverFullNotified: false };

      if (!this.roomHasConnectedOnce) {
        this.roomOpenTimer = window.setTimeout(() => {
          this.roomOpenTimer = null;
          if (
            this.roomWs === socket &&
            !this.roomHasConnectedOnce &&
            !flags.serverFullNotified &&
            socket.readyState !== WebSocket.OPEN
          ) {
            this.switchToHttpTransport();
          }
        }, WS_INITIAL_HANDSHAKE_TIMEOUT_MS);
      } else {
        // A reconnect into a dead link can sit in CONNECTING for minutes: start over instead.
        this.roomOpenTimer = window.setTimeout(() => {
          this.roomOpenTimer = null;
          if (this.roomWs === socket && socket.readyState !== WebSocket.OPEN) {
            this.closeRoomSocket(false);
            // counts like a failed connect, so a link that only blocks WebSockets still ends up on HTTP
            if (++this.roomReconnectFailures >= 5) this.switchToHttpTransport();
            else this.ensureRoomSocket(code, true);
          }
        }, ROOM_REOPEN_TIMEOUT_MS);
      }

      socket.onopen = () => {
        if (this.roomWs !== socket) return;
        if (this.roomOpenTimer !== null) {
          window.clearTimeout(this.roomOpenTimer);
          this.roomOpenTimer = null;
        }
        const isReconnect = this.roomHasConnectedOnce || replayIfReconnect;
        this.roomHasConnectedOnce = true;
        this.roomReconnectFailures = 0;
        this.roomReconnectAttempt = 0;
        this.roomLastInboundAt = Date.now();
        this.roomPingsOut = 0;
        this.startRoomPingTimer(socket);
        if (isReconnect && this.activeRoomJoin && normalizeClientCode(this.activeRoomJoin.code) === code) {
          this.lastRoomVersion = 0;
          this.markChatForResend(this.roomPendingQueue);
          const secret = this.getPlayerSecret(code, this.activeRoomJoin.user.id);
          socket.send(
            this.wire({
              type: 'room:join',
              ...this.activeRoomJoin,
              createIfMissing: this.stillCreating(),
              isReconnect: true,
              ...(secret ? { playerSecret: secret } : {}),
            })
          );
          if (this.activeVoiceChannel && normalizeClientCode(this.activeVoiceChannel.code) === code) {
            socket.send(
              JSON.stringify({
                type: 'room:voice_join',
                code,
                channel: this.activeVoiceChannel.channel,
              })
            );
          }
        }
        while (this.roomPendingQueue.length > 0 && socket.readyState === WebSocket.OPEN) {
          const item = this.roomPendingQueue.shift();
          if (item) socket.send(this.wire(item));
        }
        this.notifyRoomDown();
      };

      socket.onmessage = (evt) => {
        if (this.roomWs !== socket) return;
        this.roomLastInboundAt = Date.now();
        // every ping sent has its answer: whatever was written before the last of them arrived
        if (String(evt.data).startsWith('{"type":"pong"') && --this.roomPingsOut <= 0) this.unprovenClicks = [];
        this.handleInboundWsRaw(String(evt.data), flags);
      };

      socket.onclose = (closeEvt) => {
        if (this.roomWs !== socket) return;
        if (this.roomOpenTimer !== null) {
          window.clearTimeout(this.roomOpenTimer);
          this.roomOpenTimer = null;
        }
        this.roomWs = null;
        this.holdUnprovenClicks();
        this.notifyRoomDown();
        this.stopRoomBeat?.();
        this.stopRoomBeat = null;
        if (this.roomPingTimer !== null) {
          window.clearInterval(this.roomPingTimer);
          this.roomPingTimer = null;
        }
        if (closeEvt.code === 4001 || flags.serverFullNotified) {
          if (!flags.serverFullNotified) {
            this.emit({ type: 'error', code: 'SERVER_FULL', message: this.msg('full') });
          }
          return;
        }
        if (!this.activeRoomJoin || normalizeClientCode(this.activeRoomJoin.code) !== code) return;
        if (!this.roomHasConnectedOnce) {
          this.roomReconnectFailures += 1;
          if (this.roomReconnectFailures >= 2) {
            this.switchToHttpTransport();
            return;
          }
          if (this.listeners.size > 0 && this.roomReconnectTimer === null) {
            this.roomReconnectTimer = window.setTimeout(() => {
              this.roomReconnectTimer = null;
              if (this.activeRoomJoin && this.transportMode === 'ws') {
                // a seat already held (back from HTTP) still has to be asked for on the next socket
                this.ensureRoomSocket(code, replayIfReconnect);
              }
            }, WS_INITIAL_RETRY_MS);
          }
          return;
        }
        this.roomReconnectFailures += 1;
        if (this.roomReconnectFailures >= 5) {
          this.switchToHttpTransport();
          return;
        }
        if (this.listeners.size > 0 && this.roomReconnectTimer === null && this.transportMode === 'ws') {
          const baseDelay =
            Math.min(8000, 600 * Math.pow(1.6, this.roomReconnectAttempt)) * (0.7 + Math.random() * 0.6);
          const delay = computeQuotaBackoffDelayMs(baseDelay, this.quotaBackoffUntil);
          this.roomReconnectAttempt += 1;
          this.roomReconnectTimer = window.setTimeout(() => {
            this.roomReconnectTimer = null;
            if (this.activeRoomJoin && this.transportMode === 'ws') {
              this.ensureRoomSocket(code, true);
            }
          }, delay);
        }
      };

      socket.onerror = () => {
        // Wait for onclose
      };
    } catch {
      if (this.transportMode === 'ws' && this.activeRoomJoin) {
        this.roomReconnectFailures += 1;
        if (this.roomReconnectFailures >= 2) this.switchToHttpTransport();
      }
    }
  }

  private clearWsUpgradeProbe() {
    if (this.wsUpgradeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.wsUpgradeTimer);
      this.wsUpgradeTimer = null;
    }
    if (this.wsUpgradeProbeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.wsUpgradeProbeTimer);
      this.wsUpgradeProbeTimer = null;
    }
    if (this.wsUpgradeProbe) {
      try {
        this.wsUpgradeProbe.onopen = null;
        this.wsUpgradeProbe.onmessage = null;
        this.wsUpgradeProbe.onclose = null;
        this.wsUpgradeProbe.onerror = null;
        this.wsUpgradeProbe.close();
      } catch {
        // ignore
      }
      this.wsUpgradeProbe = null;
    }
  }

  private handleInitialWsFailure() {
    this.initialWsFailures += 1;
    if (this.initialWsFailures >= 2) {
      this.switchToHttpTransport();
      return;
    }
    this.setStatus('disconnected');
    if (this.listeners.size > 0) {
      this.scheduleReconnect(WS_INITIAL_RETRY_MS);
    }
  }

  private sendPresenceAndReplay(socket: WebSocket, replayActiveSubs: boolean) {
    if (this.activePresenceIdentity && socket.readyState === WebSocket.OPEN) {
      socket.send(
        JSON.stringify({
          type: 'presence:identify',
          user: {
            userId: this.activePresenceIdentity.userId,
            displayName: this.activePresenceIdentity.displayName,
            avatar: this.activePresenceIdentity.avatar,
            elo: this.activePresenceIdentity.elo,
            status: this.activePresenceIdentity.status,
            roomCode: this.activePresenceIdentity.roomCode,
          },
          ...(this.activePresenceIdentity.authToken
            ? { authToken: this.activePresenceIdentity.authToken }
            : {}),
        })
      );
    }
    if (replayActiveSubs) {
      if (this.activeGmSub && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(this.toGmWsPayload(this.activeGmSub)));
      }
    }
    while (this.pendingQueue.length > 0 && socket.readyState === WebSocket.OPEN) {
      const item = this.pendingQueue.shift();
      if (item) socket.send(JSON.stringify(item));
    }
  }

  private handleInboundWsRaw(raw: string, flags: { serverFullNotified: boolean }) {
    let data: ServerWsEvent;
    try {
      data = JSON.parse(raw) as ServerWsEvent;
    } catch {
      return; // ignore malformed frames
    }
    if ((data as { type?: string }).type === 'pong') return;
    try {
      if (data.type === 'room:joined') {
        const uid = data.userId || this.activeRoomJoin?.user.id;
        if (uid && data.playerSecret) {
          this.setPlayerSecret(data.code, uid, data.playerSecret);
        }
      } else if (data.type === 'room:state') {
        if (typeof data.room.version === 'number') {
          this.lastRoomVersion = Math.max(this.lastRoomVersion, data.room.version);
        }
        if (data.room.lastHostChange) {
          this.lastHostChangeTsByCode.set(data.room.code, data.room.lastHostChange.timestamp);
        }
      } else if (data.type === 'room:host_changed') {
        this.lastHostChangeTsByCode.set(data.code, data.timestamp);
      } else if (data.type === 'room:chat') {
        this.unheardChat.delete(data.message.id);
      } else if (data.type === 'error' && data.chatId) {
        this.unheardChat.delete(data.chatId); // refused: the screen says so and offers its own retry
      } else if (data.type === 'room:kicked') {
        if (
          this.activeRoomJoin &&
          normalizeClientCode(this.activeRoomJoin.code) === normalizeClientCode(data.code) &&
          data.targetId === this.activeRoomJoin.user.id
        ) {
          this.activeRoomJoin = null;
          this.activeVoiceChannel = null;
          this.stopRoomHttpPolling();
          this.closeRoomSocket();
          this.requestRoomList();
        }
      } else if (data.type === 'room:superseded') {
        // Same user opened this room in a newer tab: stop here for good (no auto-reconnect loop).
        if (
          this.activeRoomJoin &&
          normalizeClientCode(this.activeRoomJoin.code) === normalizeClientCode(data.code)
        ) {
          this.supersededJoin = this.activeRoomJoin;
          this.activeRoomJoin = null;
          this.activeVoiceChannel = null;
          this.stopRoomHttpPolling();
          this.closeRoomSocket();
        }
      } else if (data.type === 'room:closed') {
        if (
          this.activeRoomJoin &&
          normalizeClientCode(this.activeRoomJoin.code) === normalizeClientCode(data.code)
        ) {
          this.activeRoomJoin = null;
          this.activeVoiceChannel = null;
          this.stopRoomHttpPolling();
          this.closeRoomSocket();
          this.requestRoomList();
        }
        this.launchedMatchIds.delete(normalizeClientCode(data.code));
      } else if (data.type === 'room:match_state') {
        // Played over the socket: the HTTP fallback must not announce this match as new (that replaces the chat).
        this.launchedMatchIds.set(normalizeClientCode(data.code), data.view.matchId);
      } else if (data.type === 'error' && data.code === 'SERVER_FULL') {
        flags.serverFullNotified = true;
      }
    } catch (err) {
      console.error('[realtimeClient] message handler error', err);
    }
    this.emit(data);
    if (data.type === 'room:match_state') this.releaseHeldClicks(data.code, data.view);
    if (data.type === 'room:state') this.resendUnheardChat(data.room);
  }

  /** Back in the room after a dead socket: send what the room does not have. The server keeps one copy per id. */
  private resendUnheardChat(room: RealtimeRoomState) {
    for (const m of room.chatMessages || []) this.unheardChat.delete(m.id);
    const due = this.chatToResend;
    this.chatToResend = [];
    for (const id of due) {
      const lost = this.unheardChat.get(id);
      // ponytail: one more try, and only while the line is fresh; an ack from the server would be the next step
      if (lost && lost.code === normalizeClientCode(room.code) && Date.now() - lost.at < 90_000) this.send({ type: 'room:chat', code: lost.code, message: lost.message });
    }
  }

  private attachSocketHandlers(socket: WebSocket, flags: { serverFullNotified: boolean }) {
    socket.onmessage = (evt) => {
      this.lastInboundAt = Date.now();
      this.handleInboundWsRaw(String(evt.data), flags);
    };

    socket.onclose = (closeEvt) => {
      if (this.ws !== socket) return; // stale socket
      this.clearWsOpenTimer();
      if (this.ws === socket) {
        this.ws = null;
        this.clearWsPingTimer();
      }
      if (closeEvt.code === 4001 || flags.serverFullNotified) {
        if (!flags.serverFullNotified) {
          this.emit({
            type: 'error',
            code: 'SERVER_FULL',
            message: this.msg('full'),
          });
        }
        this.setStatus('disconnected');
        if (this.listeners.size > 0) {
          this.scheduleReconnect(SERVER_FULL_RECONNECT_MS);
        }
        return;
      }
      // Allow 1 quick WS retry before falling back to HTTP on platforms without WS upgrade
      if (!this.hasConnectedOnce) {
        this.handleInitialWsFailure();
        return;
      }
      this.wsReconnectFailures += 1;
      if (this.wsReconnectFailures >= 5) {
        this.switchToHttpTransport();
        return;
      }
      this.setStatus('disconnected');
      if (this.listeners.size > 0) {
        this.scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // Wait for socket.onclose so transient initial failure gets 1 quick retry before HTTP fallback
    };
  }

  /** Network/tab is back while on HTTP fallback (no voice/poses there): do not sit out a long probe backoff. */
  private probeWsSoon(keepBackoff = false) {
    if (this.wsUpgradeProbe) return;
    this.clearWsUpgradeProbe();
    if (!keepBackoff) this.wsUpgradeAttempts = 0;
    this.scheduleWsUpgradeProbe(500);
  }

  private scheduleWsUpgradeProbe(firstDelayMs?: number) {
    if (
      typeof window === 'undefined' ||
      typeof WebSocket === 'undefined' ||
      this.transportMode !== 'http' ||
      this.listeners.size === 0 ||
      this.wsUpgradeProbe !== null ||
      this.wsUpgradeTimer !== null
    ) {
      return;
    }

    const baseDelay = firstDelayMs ?? Math.min(60_000, 5000 * 2 ** this.wsUpgradeAttempts);
    const delay = computeQuotaBackoffDelayMs(baseDelay, this.quotaBackoffUntil);
    this.wsUpgradeAttempts += 1;
    this.wsUpgradeTimer = window.setTimeout(() => {
      this.wsUpgradeTimer = null;
      if (this.transportMode !== 'http' || this.listeners.size === 0) return;

      let probe: WebSocket;
      try {
        probe = new WebSocket(this.getWsUrl());
      } catch {
        this.scheduleWsUpgradeProbe();
        return;
      }
      this.wsUpgradeProbe = probe;

      const failProbeAndRetry = () => {
        if (this.wsUpgradeProbeTimer !== null) {
          window.clearTimeout(this.wsUpgradeProbeTimer);
          this.wsUpgradeProbeTimer = null;
        }
        if (this.wsUpgradeProbe === probe) {
          this.wsUpgradeProbe = null;
        }
        try {
          probe.onopen = null;
          probe.onmessage = null;
          probe.onclose = null;
          probe.onerror = null;
          probe.close();
        } catch {
          // ignore
        }
        if (this.transportMode === 'http' && this.listeners.size > 0) {
          this.scheduleWsUpgradeProbe();
        }
      };

      this.wsUpgradeProbeTimer = window.setTimeout(() => {
        this.wsUpgradeProbeTimer = null;
        if (probe.readyState !== WebSocket.OPEN) {
          failProbeAndRetry();
        }
      }, WS_UPGRADE_PROBE_TIMEOUT_MS);

      probe.onopen = () => {
        if (this.wsUpgradeProbeTimer !== null) {
          window.clearTimeout(this.wsUpgradeProbeTimer);
          this.wsUpgradeProbeTimer = null;
        }
        if (this.wsUpgradeProbe === probe) {
          this.wsUpgradeProbe = null;
        }
        if (this.transportMode !== 'http' || this.listeners.size === 0) {
          try {
            probe.close();
          } catch {
            // ignore
          }
          return;
        }
        this.stopRoomHttpPolling();
        this.stopGmHttpPolling();
        this.ws = probe;
        this.initialWsFailures = 0;
        this.hasConnectedOnce = true;
        this.reconnectAttempt = 0;
        this.wsUpgradeAttempts = 0;
        this.attachSocketHandlers(probe, { serverFullNotified: false });
        this.startWsPingTimer(probe);
        // Replay room/presence bindings before notifying transport subscribers (e.g. voice ICE)
        this.sendPresenceAndReplay(probe, true);
        this.setTransportMode('ws');
        this.setStatus('connected');
        if (this.activeRoomJoin) {
          this.ensureRoomSocket(this.activeRoomJoin.code, true);
        }
      };

      probe.onclose = (closeEvt) => {
        if (closeEvt.code === 4001) {
          if (this.wsUpgradeProbeTimer !== null) {
            window.clearTimeout(this.wsUpgradeProbeTimer);
            this.wsUpgradeProbeTimer = null;
          }
          if (this.wsUpgradeProbe === probe) {
            this.wsUpgradeProbe = null;
          }
          return;
        }
        failProbeAndRetry();
      };

      probe.onerror = () => {
        // Wait for probe.onclose
      };
    }, delay);
  }

  private markChatForResend(queued: Array<Record<string, unknown>>) {
    const waiting = new Set(queued.map((p) => (p.message as RealtimeChatMessage | undefined)?.id));
    this.chatToResend = [...this.unheardChat.keys()].filter((id) => !waiting.has(id));
  }

  private switchToHttpTransport() {
    // Stays "down" until an HTTP request proves otherwise.
    const wasDown = this.isRoomDown();
    // closeRoomSocket() empties the room queue: take the clicks out first
    const roomQueued = this.roomPendingQueue.splice(0);
    this.markChatForResend(roomQueued);
    this.clearWsOpenTimer();
    this.clearWsPingTimer();
    this.clearWsUpgradeProbe();
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeRoomSocket();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.setTransportMode('http');
    this.httpRoomDown = wasDown;
    this.notifyRoomDown();
    // A click may have gone into the dead socket: show what the server last said.
    if (wasDown && this.activeRoomJoin) this.revertToServerState(normalizeClientCode(this.activeRoomJoin.code));
    this.setStatus('connected');
    this.bindVisibilityListener();

    // Drain any queued messages over HTTP cleanly
    const queued = [
      ...this.pendingQueue.splice(0, this.pendingQueue.length),
      ...roomQueued,
    ];
    let replayedJoin = false;
    let replayedGm = false;
    for (const payload of queued) {
      if (payload.type === 'room:join') replayedJoin = true;
      if (payload.type === 'gm:subscribe_host' || payload.type === 'gm:subscribe_player') {
        replayedGm = true;
      }
      this.dispatchHttpPayload(payload);
    }

    if (!replayedJoin && this.activeRoomJoin) {
      void this.joinRoomHttp(this.reconnectJoin(this.activeRoomJoin));
    }
    if (!replayedGm && this.activeGmSub) {
      this.startGmHttpPolling();
    }

    this.wsUpgradeAttempts = 0;
    this.scheduleWsUpgradeProbe();
  }

  connect(): void {
    if (typeof window === 'undefined') return;
    this.bindVisibilityListener();

    if (this.transportMode === 'http') {
      if (this.status !== 'connected') this.setStatus('connected');
      return;
    }

    if (typeof WebSocket === 'undefined') {
      this.switchToHttpTransport();
      return;
    }

    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      if (this.ws.readyState === WebSocket.OPEN && this.wsPingTimer === null) {
        this.startWsPingTimer(this.ws);
      }
      return;
    }

    const url = this.getWsUrl();
    this.setStatus('connecting');

    try {
      const socket = new WebSocket(url);
      this.ws = socket;
      const flags = { serverFullNotified: false };

      if (!this.hasConnectedOnce) {
        this.clearWsOpenTimer();
        this.wsOpenTimer = window.setTimeout(() => {
          this.wsOpenTimer = null;
          if (
            !this.hasConnectedOnce &&
            !flags.serverFullNotified &&
            socket.readyState !== WebSocket.OPEN
          ) {
            this.switchToHttpTransport();
          }
        }, WS_INITIAL_HANDSHAKE_TIMEOUT_MS);
      }

      socket.onopen = () => {
        this.clearWsOpenTimer();
        this.clearWsUpgradeProbe();
        const isReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.initialWsFailures = 0;
        this.wsReconnectFailures = 0;
        this.lastInboundAt = Date.now();
        this.reconnectAttempt = 0;
        this.wsUpgradeAttempts = 0;
        this.setTransportMode('ws');
        this.setStatus('connected');
        this.startWsPingTimer(socket);
        this.sendPresenceAndReplay(socket, isReconnect);
      };

      this.attachSocketHandlers(socket, flags);
    } catch {
      this.clearWsPingTimer();
      if (!this.hasConnectedOnce) {
        this.handleInitialWsFailure();
      } else {
        this.setStatus('disconnected');
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect(delayOverrideMs?: number) {
    if (typeof window === 'undefined' || this.reconnectTimer !== null) return;
    if (this.transportMode === 'http') return;
    const baseDelay =
      typeof delayOverrideMs === 'number'
        ? delayOverrideMs
        : Math.min(8000, 600 * Math.pow(1.6, this.reconnectAttempt)) * (0.7 + Math.random() * 0.6);
    const delay = computeQuotaBackoffDelayMs(baseDelay, this.quotaBackoffUntil);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.listeners.size > 0 && this.transportMode === 'ws') {
        this.connect();
      }
    }, delay);
  }

  forceReconnect(): void {
    if (this.transportMode === 'http') {
      this.setStatus('connected');
      if (this.activeRoomJoin) {
        void this.joinRoomHttp(this.reconnectJoin(this.activeRoomJoin));
      }
      if (this.activeGmSub) {
        void this.pollGMRoomOnce();
      }
      if (!this.wsUpgradeProbe && this.wsUpgradeTimer === null) {
        this.wsUpgradeAttempts = Math.min(this.wsUpgradeAttempts, 2);
        this.scheduleWsUpgradeProbe();
      }
      return;
    }
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearWsOpenTimer();
    this.clearWsPingTimer();
    this.clearWsUpgradeProbe();
    this.reconnectAttempt = 0;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setStatus('disconnected');
    this.connect();
    if (this.activeRoomJoin) {
      this.closeRoomSocket(false);
      this.ensureRoomSocket(this.activeRoomJoin.code, true);
    }
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    this.connect();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stopRoomHttpPolling();
        this.stopGmHttpPolling();
        this.clearWsPingTimer();
        this.clearWsUpgradeProbe();
        this.closeRoomSocket();
      }
    };
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribeTransport(listener: TransportListener): () => void {
    this.transportListeners.add(listener);
    listener(this.transportMode);
    return () => {
      this.transportListeners.delete(listener);
    };
  }

  // =========================================================================
  // HTTP DUAL-TRANSPORT ENGINE (Netlify Serverless / Non-WS Environments)
  // =========================================================================

  getPlayerSecret(code: string, userId: string): string | null {
    const k = `${normalizeClientCode(code)}:${userId}`;
    return this.playerSecrets.get(k) ?? loadCachedPlayerSecret(code, userId);
  }

  setPlayerSecret(code: string, userId: string, secret: string): void {
    const k = `${normalizeClientCode(code)}:${userId}`;
    this.playerSecrets.set(k, secret);
    saveCachedPlayerSecret(code, userId, secret);
    if (userId.startsWith('usr_')) void this.proveSeat(normalizeClientCode(code), userId, secret);
  }

  /**
   * A guest's result is only written down once the server has seen this browser's cookie for the id, and a room
   * socket opened before the first cookie arrived carries none. Fire and forget: nobody waits for it.
   */
  private async proveSeat(code: string, userId: string, secret: string): Promise<void> {
    for (let wait = 1000; wait <= 8000; wait *= 2) {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/action`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-room-player-secret': secret },
          body: JSON.stringify({ userId, action: 'prove' }),
        });
        if (((await res.json()) as { proven?: boolean }).proven) return;
        // No cookie yet: this hands one out if the id has none.
        await fetch(`/api/social/overview?userId=${encodeURIComponent(userId)}${keepsGuestCookie(userId) ? '&keep=1' : ''}`);
      } catch {
        // offline or the room is gone: try again, then give up (the game counts for nobody, as before accounts)
      }
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  /** The line to keep on screen while the day's free allowance is gone. */
  quotaNotice(): string | null {
    return this.backoffNotice === 'quota' ? this.msg('quota') : null;
  }

  /** `unasked`: a poll, a rejoin or a ping of our own hit the limit, so a running match keeps quiet about a busy server. */
  private async handleHttpQuotaResponse(res: Response, unasked = false): Promise<boolean> {
    if (res.status === 429 || res.status === 503) {
      // Ours always says ok:false; Cloudflare's own "error 1027" page, served when the Worker's day is spent, does not.
      const body = await (res.clone?.() ?? res).json().catch(() => null);
      // A firewall rate-limit page (error 1015) is a 429 too, and passes in seconds.
      const page = body ? '' : String((await res.text?.().catch(() => '')) ?? '');
      const spent = body?.code === 'QUOTA_EXCEEDED' || (res.status === 429 && body?.ok !== false && !page.includes('1015'));
      this.quotaBackoffUntil = Date.now() + (spent ? HTTP_QUOTA_BACKOFF_MS : HTTP_BUSY_POLL_MS);
      this.httpBackoffActive = spent;
      if (!spent) this.busyUntil = Date.now() + HTTP_BUSY_HOLD_MS;
      this.repacePolls();
      const notice = spent ? 'quota' : 'busy';
      // Kept even when not said again: a later press is answered with the words of its own refusal.
      this.backoffSaid = spent ? this.msg('quota') : body?.error || this.msg('busy');
      if (this.backoffNotice !== notice) {
        this.backoffNotice = notice;
        this.emit({
          type: 'error',
          code: spent ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED',
          ...(unasked ? { note: 'quiet' as const } : !spent && !body?.error ? { note: 'asis' as const } : {}),
          message: this.backoffSaid,
        });
      }
      return true;
    }
    if (res.status === 200) {
      this.quotaBackoffUntil = 0;
      this.httpBackoffActive = false;
      // Said once for a busy spell, not once for every refusal between two answers.
      if (this.backoffNotice === 'quota' || Date.now() >= this.busyUntil) this.backoffNotice = null;
      this.repacePolls();
    }
    return false;
  }

  private pollMs(base: number, heads: number) {
    if (this.httpBackoffActive) return HTTP_QUOTA_BACKOFF_MS;
    return Math.max(base, heads >= CROWD ? heads * CROWD_POLL_PER_HEAD_MS : 0, Date.now() < this.busyUntil ? HTTP_BUSY_POLL_MS : 0);
  }

  /** Restarts a running poll only when its pace has changed. */
  private repacePolls() {
    if (this.roomPollTimer !== null && this.pollMs(ROOM_POLL_MS, this.roomHeads) !== this.roomPollEvery) this.startRoomHttpPolling();
    if (this.gmPollTimer !== null && this.pollMs(GM_POLL_MS, this.gmHeads) !== this.gmPollEvery) this.startGmHttpPolling(false);
  }

  /** The shared loop is asking for the moderator's table: a screen's own fallback must not ask on top. It has nothing
   * to ask while a phone waits to be let in. */
  pacesGm(): boolean {
    return this.gmPollTimer !== null && this.activeGmSub?.kind !== 'request';
  }

  private stopRoomHttpPolling() {
    if (this.roomPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.roomPollTimer);
      this.roomPollTimer = null;
    }
  }

  private startRoomHttpPolling() {
    if (typeof window === 'undefined' || this.transportMode !== 'http') return;
    this.stopRoomHttpPolling();
    this.roomPollEvery = this.pollMs(ROOM_POLL_MS, this.roomHeads);
    this.roomPollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.pollOnlineRoomOnce();
    }, this.roomPollEvery);
  }

  private applyHttpRoomPayload(data: {
    room?: RealtimeRoomState | null;
    matchView?: OnlinePlayerMatchView | null;
    recentProps?: RealtimePropEvent[];
    recentEmotes?: RealtimeEmoteEvent[];
    playerPoses?: Record<string, RealtimePlayerPose>;
    serverNow?: number;
  }) {
    const room = data.room;
    if (!room) return;
    // A late reply for a left/previous room must not pull the UI back in or poison lastRoomVersion.
    if (!this.isCurrentRoom(room.code)) return;
    if (typeof room.version === 'number' && room.version > 0 && room.version < this.lastRoomVersion) {
      // server restart may rewind versions: accept after 3 consecutive lower ones
      if (++this.lowerVersionStreak < 3) return;
      this.lastRoomVersion = 0;
    }
    this.lowerVersionStreak = 0;
    const serverNow = typeof data.serverNow === 'number' ? data.serverNow : Date.now();
    this.lastRoomUpdatedAt = Math.max(this.lastRoomUpdatedAt, room.updatedAt || 0);
    if (typeof room.version === 'number') {
      this.lastRoomVersion = Math.max(this.lastRoomVersion, room.version);
    }

    if (room.lastHostChange) {
      const prevTs = this.lastHostChangeTsByCode.get(room.code) ?? 0;
      if (room.lastHostChange.timestamp > prevTs) {
        this.lastHostChangeTsByCode.set(room.code, room.lastHostChange.timestamp);
        this.emit({
          type: 'room:host_changed',
          code: room.code,
          ...room.lastHostChange,
        });
      }
    }

    this.emit({ type: 'room:state', room });
    this.resendUnheardChat(room);

    if (data.playerPoses && typeof data.playerPoses === 'object') {
      this.emit({ type: 'room:poses', code: room.code, poses: data.playerPoses });
    }

    if (room.status === 'in_match') {
      const matchId = data.matchView?.matchId ?? 1;
      const prevLaunched = this.launchedMatchIds.get(room.code);
      if (prevLaunched !== matchId) {
        this.launchedMatchIds.set(room.code, matchId);
        this.emit({ type: 'room:match_started', room });
      }
    }

    if (data.matchView) {
      this.emit({
        type: 'room:match_state',
        code: room.code,
        view: data.matchView,
        serverNow,
      });
      this.releaseHeldClicks(room.code, data.matchView);
    }

    // Emit unseen chat messages & props for listeners subscribing to granular events
    for (const msg of room.chatMessages || []) {
      if (!this.seenChatIds.has(msg.id)) {
        this.seenChatIds.add(msg.id);
        this.emit({ type: 'room:chat', code: room.code, message: msg });
      }
    }
    if (this.seenChatIds.size > 300) {
      const recentIds = new Set((room.chatMessages || []).map((m) => m.id));
      this.seenChatIds = recentIds;
    }

    for (const ev of data.recentProps || []) {
      if (!this.seenPropIds.has(ev.id)) {
        if (this.seenPropIds.size > 500) this.seenPropIds.clear();
        this.seenPropIds.add(ev.id);
        this.emit({ type: 'room:prop', code: room.code, event: ev });
      }
    }

    for (const ev of data.recentEmotes || []) {
      if (!this.seenEmoteIds.has(ev.id)) {
        if (this.seenEmoteIds.size > 500) this.seenEmoteIds.clear();
        this.seenEmoteIds.add(ev.id);
        // Only fresh ones: replaying an old emote on every poll/join would make avatars dance again.
        if (serverNow - ev.timestamp < 4000) this.emit({ type: 'room:emote', code: room.code, event: ev });
      }
    }

    const votesJson = JSON.stringify(room.votes || {});
    if (votesJson !== this.lastVotesJson) {
      this.lastVotesJson = votesJson;
      this.emit({ type: 'room:votes', code: room.code, votes: room.votes || {} });
    }
  }

  private async joinRoomHttp(params: RoomJoinParams, resend = false): Promise<void> {
    // Back on WebSocket the room socket holds the seat: a join now would name that socket as given up.
    if (this.transportMode !== 'http') return;
    const code = normalizeClientCode(params.code);
    // Seated already: the room is asked for, never made again (as on the socket, `stillCreating`).
    if (this.seatedCode === code) params = { ...params, createIfMissing: false, isReconnect: true };
    const cachedSecret = this.getPlayerSecret(code, params.user.id);
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (cachedSecret) headers['x-room-player-secret'] = cachedSecret;
    if (params.authToken) headers.authorization = `Bearer ${params.authToken}`;

    const p = (async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...params, tab: this.tab, sock: this.roomSockSeq }),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        });
        const unasked = resend || Boolean(params.isReconnect);
        // A rejoin of ours that was refused is asked again by the poll: nothing else is running yet. Busy is not down.
        if (res.status >= 500 || (res.status === 429 && unasked)) {
          // No answer about the chair yet, so the next 403 asks again. Not after another error, or it would for ever.
          if (res.status === 429 || res.status === 503) this.rejoinedFor = '';
          this.retryRoomByPolling(code, params.user.id, res.status >= 500);
        }
        const beforeNotice = this.backoffNotice;
        if ((await this.handleHttpQuotaResponse(res, unasked))) {
          // A press on create or join is answered every time, also while the busy notice has already been said.
          if (!unasked && this.backoffNotice === beforeNotice && this.isCurrentRoom(code)) {
            this.emit({ type: 'error', code: this.httpBackoffActive ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED', message: this.backoffSaid });
          }
          return;
        }
        const data = await res.json();
        // Saved even if the user already left: the queued leave needs it.
        if (data?.ok && typeof data.playerSecret === 'string' && data.playerSecret) {
          this.setPlayerSecret(code, params.user.id, data.playerSecret);
        }
        // Answered after the WebSocket came back: the room socket's answer is the newer one, and it has its own. Except
        // a first "you are seated": nothing has said it yet, and the lobby would sit empty until the socket does.
        if (!this.isCurrentRoom(code) || (this.transportMode !== 'http' && (!data?.ok || this.seatedCode === code))) return;
        if (data?.roomClosed) {
          this.stopRoomHttpPolling();
          this.activeRoomJoin = null;
          this.launchedMatchIds.delete(code);
          this.emit({ type: 'room:closed', code, reason: data.error || this.msg('closed') });
          return;
        }
        if (!data?.ok) {
          if (data?.kicked) {
            this.activeRoomJoin = null;
            this.emit({ type: 'room:kicked', code, targetId: params.user.id, reason: data.error });
            return;
          }
          if (data?.code === 'SESSION_REVOKED') this.emit({ type: 'session:revoked' });
          const rejected = res.status >= 400 && res.status < 500;
          this.emit({ type: 'error', message: data?.error || this.msg('join'), ...(rejected ? { code: data?.code === 'GAME_CLOSED' ? 'GAME_CLOSED' : 'JOIN_REJECTED' } : {}), ...(data?.lapsed ? { lapsed: true } : {}), ...(data?.codeTaken ? { codeTaken: true } : {}) });
          return;
        }
        this.setHttpRoomDown(false);
        this.httpRejoinDue = false;
        // Back after an outage: bring the pending socket try forward, without restarting its backoff.
        if (resend) this.probeWsSoon(true);
        this.lastRoomUpdatedAt = 0;
        this.lastRoomVersion = 0;
        this.lastVotesJson = '';
        try {
          this.applyHttpRoomPayload(data);
        } catch (err) {
          console.error('[realtimeClient] applyHttpRoomPayload failed', err);
        }
        this.startRoomHttpPolling();
      } catch {
        this.emit({ type: 'error', message: this.msg('conn'), note: 'quiet' }); // the link banner says this
        this.rejoinedFor = ''; // hung or cut: nothing was said about the chair
        this.retryRoomByPolling(code, params.user.id);
      }
    })();

    this.roomJoinPromise = p;
    try {
      await p;
    } finally {
      if (this.roomJoinPromise === p) this.roomJoinPromise = null;
    }
  }

  /** Only a seat we already hold can be polled (a rejoin); a first join that fails stays a plain error. */
  private retryRoomByPolling(code: string, userId: string, down = true) {
    if (this.transportMode !== 'http' || !this.isCurrentRoom(code) || !this.getPlayerSecret(code, userId)) return;
    if (down) this.setHttpRoomDown(true);
    this.httpRejoinDue = true;
    this.startRoomHttpPolling();
  }

  private async pollOnlineRoomOnce(): Promise<void> {
    // Changing our own password: the new token and room secret are on their way, an answer now means nothing.
    if (this.roomPollInFlight || !this.activeRoomJoin || passwordChange.busy) return;
    const code = normalizeClientCode(this.activeRoomJoin.code);
    const userId = this.activeRoomJoin.user.id;
    const secret = this.getPlayerSecret(code, userId);
    if (!secret) return;

    this.roomPollInFlight = true;
    try {
      const qs = new URLSearchParams({
        userId,
        since: String(this.lastRoomUpdatedAt),
        ...(this.lastRoomVersion > 0 ? { sinceVersion: String(this.lastRoomVersion) } : {}),
        ...(this.activeRoomJoin.lang ? { lang: this.activeRoomJoin.lang } : {}),
      });
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/state?${qs.toString()}`, {
        headers: { 'x-room-player-secret': secret },
        // Wi-Fi without internet hangs instead of failing: give up so the next poll can run.
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (res.status >= 500 && this.isCurrentRoom(code)) this.setHttpRoomDown(true);
      // Answered after the WebSocket came back: nothing here to act on, and the socket says it all again.
      if ((await this.handleHttpQuotaResponse(res, true)) || !this.isCurrentRoom(code) || this.transportMode !== 'http') return;
      if (res.status === 403) {
        this.setHttpRoomDown(false);
        // The join's own answer says why (a chair swept while we slept), which this poll's 403 does not.
        if (this.rejoinedFor !== secret) {
          this.rejoinedFor = secret;
          // Awaited: a second poll must not answer for the join that is still on its way.
          await this.joinRoomHttp({ ...this.activeRoomJoin!, isReconnect: true }, true);
          return;
        }
        this.stopRoomHttpPolling();
        // In a waiting room this means the chair is gone (the grace ran out while we were away).
        this.emit({ type: 'error', message: this.msg('join'), note: 'asis', ...(this.launchedMatchIds.has(code) ? {} : { code: 'JOIN_REJECTED' }) });
        return;
      }
      const data = await res.json();
      if (!this.isCurrentRoom(code)) return;
      if (res.status < 500) this.setHttpRoomDown(false);
      if (data?.kicked) {
        this.stopRoomHttpPolling();
        this.activeRoomJoin = null;
        this.emit({
          type: 'room:kicked',
          code,
          targetId: userId,
          reason: data.reason || this.msg('kicked'),
        });
        return;
      }
      if (!data?.ok) {
        // Failures of a room we already left (including the leave itself) are not news.
        if (!this.isCurrentRoom(code)) return;
        if (res.status === 404 || data?.roomClosed) {
          this.stopRoomHttpPolling();
          this.activeRoomJoin = null;
          this.launchedMatchIds.delete(code);
          this.emit({
            type: 'room:closed',
            code,
            reason: data?.error || this.msg('closed'),
          });
        }
        return;
      }
      // The network is back. The server does not count these polls for a seat that joined over WebSocket
      // until a join lands, so send that now.
      if (this.httpRejoinDue) {
        this.httpRejoinDue = false;
        void this.joinRoomHttp(this.reconnectJoin(this.activeRoomJoin), true);
      }
      if (data.unchanged) {
        if (data.playerPoses && typeof data.playerPoses === 'object') {
          this.emit({ type: 'room:poses', code, poses: data.playerPoses });
        }
        return;
      }
      this.applyHttpRoomPayload(data);
    } catch {
      // No message per poll: the reconnecting chip says it (after its own grace period).
      if (this.isCurrentRoom(code)) this.setHttpRoomDown(true);
    } finally {
      this.roomPollInFlight = false;
    }
  }

  private async sendRoomActionHttp(
    rawCode: string,
    action: string,
    extra: Record<string, unknown> = {},
    explicitUserId?: string,
    /** A refused leave is sent again only until then, counted from the press. */
    leaveBy = Date.now() + 10_000
  ): Promise<void> {
    if (this.roomJoinPromise) {
      await this.roomJoinPromise;
    }
    const code = normalizeClientCode(rawCode);
    const userId = explicitUserId || this.activeRoomJoin?.user.id || '';
    const secret = userId ? this.getPlayerSecret(code, userId) : null;
    if (!code || !userId || !secret) return;

    const chatId = action === 'chat' ? (extra.message as { id?: string } | undefined)?.id : undefined;
    // Night work answered after daybreak: a line now would sit on the only phone that had any.
    const nightWork = action === 'night_action' || (action === 'chat' && Boolean((extra.message as { isWolf?: boolean } | undefined)?.isWolf));
    const late = () => {
      const view = this.lastView?.event.view;
      return nightWork && Boolean(view) && view!.phase !== 'night';
    };
    const failed = () => {
      if (action === 'night_action') this.lostPresses += 1;
      if (REVERTIBLE_ACTIONS.has(action) && this.isCurrentRoom(code)) this.revertToServerState(code);
    };
    const lost = (message: string) => {
      if (chatId) this.unheardChat.delete(chatId); // shown as unsent: the retry button is now the only way out
      // `here`, `set_lang` and `pose` go by themselves: nobody is waiting to hear about them.
      this.emit({ type: 'error', message, ...(chatId ? { chatId } : {}), ...(BACKGROUND_ACTIONS.has(action) || late() ? { note: 'quiet' as const } : {}) });
    };
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/action`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-room-player-secret': secret,
        },
        body: JSON.stringify({ userId, action, ...extra }),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      const beforeNotice = this.backoffNotice;
      if ((await this.handleHttpQuotaResponse(res, action === 'here' || action === 'set_lang' || late()))) {
        // Nobody would ask again, and the chair would stay taken until the server sweeps it. Not for long: a phone
        // that slept, or a long busy spell, and the player may be back in that chair on another device.
        if (action === 'leave' && !this.httpBackoffActive) {
          window.setTimeout(() => {
            if (!this.isCurrentRoom(code) && Date.now() < leaveBy) void this.sendRoomActionHttp(code, 'leave', extra, userId, leaveBy);
          }, HTTP_BUSY_POLL_MS);
          return;
        }
        // The press that raised the busy or quota notice must not cover it with the general sentence; a line still has
        // to be marked unsent, so it says the same thing again. Later refusals are reported every time.
        const raised = this.backoffNotice !== beforeNotice ? this.backoffNotice : null;
        if (chatId) lost(raised ? this.backoffSaid : this.msg('send'));
        else if (!raised && !BACKGROUND_ACTIONS.has(action) && this.isCurrentRoom(code)) lost(this.msg('send'));
        return failed();
      }
      const data = await res.json();
      if (!data?.ok) {
        // Failures of a room we already left (including the leave itself) are not news.
        if (!this.isCurrentRoom(code)) return;
        if (res.status === 404 || data?.roomClosed) {
          this.stopRoomHttpPolling();
          this.activeRoomJoin = null;
          this.launchedMatchIds.delete(code);
          this.emit({
            type: 'room:closed',
            code,
            reason: data?.error || this.msg('closed'),
          });
          return;
        }
        if (data?.error) lost(data.error);
        failed();
        return;
      }
      if (action === 'leave') {
        // Leaving a stale room (e.g. the auto-created one) must not stop polling of the room just joined.
        if (!this.activeRoomJoin || normalizeClientCode(this.activeRoomJoin.code) === code) {
          this.stopRoomHttpPolling();
        }
        void this.requestRoomListHttp();
        return;
      }
      this.applyHttpRoomPayload(data);
    } catch {
      if (this.isCurrentRoom(code)) this.setHttpRoomDown(true);
      lost(this.msg('send'));
      failed();
    }
  }

  private listRetry: number | null = null;

  /** A list asked for while the server is busy is asked again; a spent day is left alone. */
  private retryRoomListSoon() {
    if (this.httpBackoffActive || this.listRetry !== null) return;
    this.listRetry = window.setTimeout(() => {
      this.listRetry = null;
      if (this.transportMode === 'http') void this.requestRoomListHttp();
    }, HTTP_BUSY_POLL_MS);
  }

  private async requestRoomListHttp(): Promise<void> {
    if (Date.now() < this.quotaBackoffUntil) return this.retryRoomListSoon();
    try {
      const res = await fetch('/api/rooms');
      if ((await this.handleHttpQuotaResponse(res))) return this.retryRoomListSoon();
      const data = await res.json();
      if (data?.ok && Array.isArray(data.rooms)) {
        this.emit({ type: 'room:list', rooms: data.rooms });
      }
    } catch {
      // ignore transient errors
    }
  }

  private stopGmHttpPolling() {
    if (this.gmPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.gmPollTimer);
      this.gmPollTimer = null;
    }
  }

  private startGmHttpPolling(immediate = true) {
    if (typeof window === 'undefined') return;
    this.stopGmHttpPolling();
    if (immediate) void this.pollGMRoomOnce();
    this.gmPollEvery = this.pollMs(GM_POLL_MS, this.gmHeads);
    this.gmPollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.pollGMRoomOnce();
    }, this.gmPollEvery);
  }

  private async pollGMRoomOnce(): Promise<void> {
    // A waiting request has no room code to poll: the card screen asks by itself while the socket is down.
    if (this.gmPollInFlight || !this.activeGmSub || this.activeGmSub.kind === 'request') return;
    this.gmPollInFlight = true;
    const sub = this.activeGmSub;
    try {
      if (sub.kind === 'host') {
        const headers: Record<string, string> = {};
        if (sub.hostSecret) headers['x-gm-host-secret'] = sub.hostSecret;
        const res = await fetch(`/api/gm-rooms/${encodeURIComponent(sub.code)}/host`, { headers, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
        if ((await this.handleHttpQuotaResponse(res))) return;
        const data = await res.json();
        if (data?.ok && data.room) {
          this.emit({ type: 'gm:host_state', room: data.room });
          if (data.requests) this.emit({ type: 'gm:host_requests', code: sub.code, requests: data.requests });
        }
      } else {
        const headers: Record<string, string> = {};
        if (sub.playerToken) headers['x-gm-player-token'] = sub.playerToken;
        const res = await fetch(
          `/api/gm-rooms/${encodeURIComponent(sub.code)}/player/${encodeURIComponent(sub.userId)}`,
          { headers, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }
        );
        if ((await this.handleHttpQuotaResponse(res))) return;
        const data = await res.json();
        if (data?.ok && data.view) {
          this.emit({ type: 'gm:player_state', view: data.view });
        } else if (data?.code === 'SEAT_REMOVED') {
          this.emit({ type: 'gm:player_removed', code: sub.code, seat: data.seat });
        }
      }
    } catch {
      // ignore transient errors
    } finally {
      this.gmPollInFlight = false;
    }
  }

  private toGmWsPayload(sub: ActiveGmSub): Record<string, unknown> {
    if (sub.kind === 'request') return { type: 'gm:subscribe_request', ref: sub.ref, userId: sub.userId, token: sub.token };
    if (sub.kind === 'host') {
      return {
        type: 'gm:subscribe_host',
        code: sub.code,
        ...(sub.hostSecret ? { hostSecret: sub.hostSecret } : {}),
      };
    }
    return {
      type: 'gm:subscribe_player',
      code: sub.code,
      userId: sub.userId,
      ...(sub.playerToken ? { playerToken: sub.playerToken } : {}),
    };
  }

  private postPress(payload: Record<string, unknown>): Promise<void> {
    const code = String(payload.code || '');
    if (payload.type === 'room:vote') return this.sendRoomActionHttp(code, 'vote', { targetId: payload.targetId }, String(payload.voterId || ''));
    const action = (payload.action || {}) as Record<string, unknown>;
    return this.sendRoomActionHttp(code, 'night_action', {
      actionType: action.actionType,
      targetId: action.targetId ?? null,
      secondTargetId: action.secondTargetId ?? null,
    });
  }

  private dispatchHttpPayload(payload: Record<string, unknown>) {
    const type = String(payload.type || '');
    const code = String(payload.code || '');

    switch (type) {
      case 'room:list':
        void this.requestRoomListHttp();
        break;
      case 'room:join': {
        const { type: _t, ...params } = payload;
        void this.joinRoomHttp(params as unknown as RoomJoinParams);
        break;
      }
      case 'room:leave':
        void this.sendRoomActionHttp(code, 'leave', {}, String(payload.userId || ''));
        break;
      case 'room:kick':
        void this.sendRoomActionHttp(
          code,
          'kick',
          { targetId: payload.targetId },
          String(payload.requesterId || '')
        );
        break;
      case 'room:add_bot':
        void this.sendRoomActionHttp(code, 'add_bot', {}, String(payload.requesterId || ''));
        break;
      case 'room:fill_bots':
        void this.sendRoomActionHttp(code, 'fill_bots', {}, String(payload.requesterId || ''));
        break;
      case 'room:config':
        void this.sendRoomActionHttp(
          code,
          'config',
          { config: payload.config },
          String(payload.requesterId || '')
        );
        break;
      case 'room:start':
        void this.sendRoomActionHttp(code, 'start', {}, String(payload.requesterId || ''));
        break;
      case 'room:restart':
        void this.sendRoomActionHttp(code, 'restart', {});
        break;
      case 'room:back_to_lobby':
        void this.sendRoomActionHttp(code, 'back_to_lobby', {});
        break;
      case 'room:chat':
        void this.sendRoomActionHttp(code, 'chat', { message: payload.message });
        break;
      case 'room:prop':
        void this.sendRoomActionHttp(code, 'prop', { event: payload.event });
        break;
      case 'room:emote':
        void this.sendRoomActionHttp(code, 'emote', { event: payload.event });
        break;
      case 'room:vote':
      case 'room:night_action': {
        const confirm = (payload.action as { actionType?: string } | undefined)?.actionType === 'confirm_done';
        const lost = this.lostPresses;
        // In turn: a confirm must not overtake its pick, nor go without one that never landed.
        this.inTurn(() => (confirm && this.lostPresses !== lost ? undefined : this.postPress(payload)));
        break;
      }
      case 'room:day_ready':
        void this.sendRoomActionHttp(code, 'day_ready', { ready: Boolean(payload.ready) });
        break;
      case 'room:here':
        void this.sendRoomActionHttp(code, 'here', {});
        break;
      case 'room:gate_ready':
        void this.sendRoomActionHttp(code, 'gate_ready', { gate: payload.gate, round: payload.round });
        break;
      case 'room:set_lang':
        void this.sendRoomActionHttp(code, 'set_lang', { lang: payload.lang });
        break;
      case 'gm:subscribe_host':
      case 'gm:subscribe_player':
        this.startGmHttpPolling();
        break;
      case 'gm:unsubscribe':
        this.stopGmHttpPolling();
        break;
    }
  }

  /** A view fresh from the server: send the held clicks still belonging to its phase, drop the rest. */
  private releaseHeldClicks(code: string, view: OnlinePlayerMatchView) {
    const held = this.heldClicks;
    this.heldClicks = [];
    const due = held.filter((c) => c.code === normalizeClientCode(code) && c.phase === phaseOf(view));
    const kind = (p: Record<string, unknown>) => `${p.type}:${(p.action as { actionType?: string } | undefined)?.actionType ?? ''}`;
    const last = new Map(due.map((c) => [kind(c.payload), c.payload]));
    // Not what the server already has: sent again, it would overrule a packmate who chose since.
    for (const click of due) if (!this.viewShows(view, last.get(kind(click.payload))!)) this.send(click.payload);
  }

  private viewShows(view: OnlinePlayerMatchView, press: Record<string, unknown>): boolean {
    const me = this.activeRoomJoin?.user.id ?? '';
    if (press.type === 'room:vote') return (view.votes?.find((v) => v.voterId === me)?.targetId ?? '') === press.targetId;
    if (press.type !== 'room:night_action') return false;
    const { actionType, targetId } = press.action as { actionType: string; targetId?: string | null };
    const bite = view.wolfPackPicks?.[me];
    return Boolean(view.hasConfirmedNightStep)
      || (actionType === 'seer_inspect' && view.mySeerInspection?.round === view.round && view.mySeerInspection.playerId === targetId)
      || (actionType === 'wolf_bite' && bite?.primary === targetId)
      || (actionType === 'wolf_second_bite' && bite?.secondary === targetId);
  }

  /** As written to the room socket: a join speaks of the page and the socket as they are now, however long it queued. */
  private wire(payload: Record<string, unknown>): string {
    return JSON.stringify(payload.type === 'room:join' ? { ...payload, beatMs: currentBeatMs(), tab: this.tab, sock: this.roomSockSeq } : payload);
  }

  private send(payload: Record<string, unknown>) {
    this.connect();
    // Behind a press still held: sent straight, it would be overruled by the older one when that goes out.
    const behind = normalizeClientCode(String(payload.code || ''));
    const view = this.lastView?.event.view;
    if (view && PHASE_CLICKS.has(String(payload.type)) && this.heldClicks.some((c) => c.code === behind)) {
      this.heldClicks.push({ code: behind, phase: phaseOf(view), payload });
      return;
    }
    // The socket is back while a press is still on its way over HTTP: this one waits, or it would arrive first.
    const press = payload.type === 'room:vote' || payload.type === 'room:night_action';
    if (press && this.transportMode === 'ws' && this.pressesOut) {
      const lost = this.lostPresses;
      const phase = view && phaseOf(view);
      const confirm = (payload.action as { actionType?: string } | undefined)?.actionType === 'confirm_done';
      this.inTurn(() => {
        const now = this.lastView?.event.view;
        if (!this.isCurrentRoom(behind) || (now && phaseOf(now)) !== phase || (confirm && this.lostPresses !== lost)) return;
        // Back on HTTP meanwhile: post it in this turn, queued again it would land behind a later press.
        return this.transportMode === 'http' ? this.postPress(payload) : this.transmit(payload);
      });
      return;
    }
    this.transmit(payload);
  }

  private transmit(payload: Record<string, unknown>) {
    if (this.transportMode === 'http') {
      this.dispatchHttpPayload(payload);
      return;
    }
    const type = String(payload.type || '');
    const isRoomTarget =
      (type.startsWith('room:') && type !== 'room:list') || type === 'friend:invite';
    if (isRoomTarget) {
      const targetCode = normalizeClientCode(String(payload.code || payload.roomCode || this.activeRoomJoin?.code || this.roomWsCode || ''));
      if (!targetCode) return;
      if (type === 'room:join') {
        this.ensureRoomSocket(targetCode, false);
      } else if (!this.roomWs && this.activeRoomJoin && normalizeClientCode(this.activeRoomJoin.code) === targetCode) {
        this.ensureRoomSocket(targetCode, true);
      }
      const seen = this.lastView?.event;
      if (this.roomWs && this.roomWsCode === targetCode && this.roomWs.readyState === WebSocket.OPEN) {
        this.roomWs.send(this.wire(payload));
        if (PHASE_CLICKS.has(type) && seen) {
          // A quiet night gives a dead socket away only after many seconds: ask for an answer to this click now.
          // Every press is kept, in order: a confirm must never go again without the pick before it.
          if (this.unprovenClicks.length > 30) this.unprovenClicks.shift();
          this.unprovenClicks.push({ code: targetCode, phase: phaseOf(seen.view), payload });
          if (!this.roomPingedAt || this.roomLastInboundAt >= this.roomPingedAt) this.roomPingedAt = Date.now();
          this.roomWs.send(JSON.stringify({ type: 'ping' }));
          this.roomPingsOut += 1;
        }
      } else if (PHASE_CLICKS.has(type) && seen && normalizeClientCode(seen.code) === targetCode) {
        if (this.heldClicks.length > 30) this.heldClicks.shift();
        this.heldClicks.push({ code: targetCode, phase: phaseOf(seen.view), payload });
      } else {
        if (this.roomPendingQueue.length > 30) this.roomPendingQueue.shift();
        this.roomPendingQueue.push(payload);
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      if (this.pendingQueue.length > 30) this.pendingQueue.shift();
      this.pendingQueue.push(payload);
    }
  }

  // =========================================================================
  // PUBLIC API (100% Backwards-Compatible + Server-Authoritative Match Actions)
  // =========================================================================

  requestRoomList() {
    this.send({ type: 'room:list' });
  }

  /** The wardrobe was saved while we hold a seat: join it again so the others see the outfit, and reconnects keep it. */
  updateAvatarConfig(avatarConfig: RoomJoinParams['avatarConfig']) {
    if (!this.activeRoomJoin) return;
    this.activeRoomJoin = { ...this.activeRoomJoin, avatarConfig };
    const { code, user } = this.activeRoomJoin;
    const secret = this.getPlayerSecret(code, user.id);
    // Once seated it never makes a room, and somebody kicked in the meantime is told so instead of being seated again.
    this.send({ type: 'room:join', ...this.activeRoomJoin, createIfMissing: this.stillCreating(), isReconnect: true, ...(secret ? { playerSecret: secret } : {}) });
  }

  /** Our display name changed: the seat we hold is told, and a later re-join carries the new one. */
  updateName(userId: string, name: string) {
    const held = this.activeRoomJoin;
    if (!held || held.user.id !== userId || held.user.name === name) return;
    this.activeRoomJoin = { ...held, user: { ...held.user, name } };
    const secret = this.getPlayerSecret(held.code, userId);
    this.send({ type: 'room:join', ...this.activeRoomJoin, createIfMissing: this.stillCreating(), isReconnect: true, ...(secret ? { playerSecret: secret } : {}) });
  }

  /** Forget `activeRoomJoin` for `rawCode` and go back to the seat held before it, if any. */
  private dropJoin(rawCode: string) {
    if (!this.isCurrentRoom(rawCode)) return;
    const back = this.previousSeat;
    this.activeRoomJoin = null;
    this.previousSeat = null;
    this.seatedCode = null;
    this.activeVoiceChannel = null;
    this.stopRoomHttpPolling();
    this.closeRoomSocket(); // also empties the queue a not-yet-sent join sits in
    if (back) this.createOrJoinRoom({ ...back, createIfMissing: false, isReconnect: true });
  }

  /**
   * This device was put out (password changed, account gone): forget every seat it holds or waits for. Nothing is
   * sent: the seat is the owner's, and his other device takes it back.
   */
  forgetSeat() {
    this.activeRoomJoin = null;
    this.previousSeat = null;
    this.supersededJoin = null;
    this.seatedCode = null;
    this.activeVoiceChannel = null;
    this.stopRoomHttpPolling();
    this.closeRoomSocket();
  }

  /** Give back a lobby chair in a room whose socket is already closed, or its host could deal us into a match. */
  private releaseSeat(join: RoomJoinParams) {
    const code = normalizeClientCode(join.code);
    const secret = this.getPlayerSecret(code, join.user.id);
    if (!secret) return;
    void fetch(`/api/rooms/${encodeURIComponent(code)}/action`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-room-player-secret': secret },
      // The server keeps the chair if a match is running there: we may not have heard it start.
      body: JSON.stringify({ userId: join.user.id, action: 'leave', lobbyOnly: true }),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch(() => {}); // ponytail: one try; a lost one leaves the chair to the server's disconnect pruning
  }

  /**
   * The screen gave up on a join nobody answered. No leave is sent: a seat this user already had (a running
   * match) stays the server's to keep, and one the join just took is pruned like any dropped connection.
   */
  withdrawJoin(code: string) {
    if (this.seatedCode !== normalizeClientCode(code)) this.dropJoin(code);
  }

  /** A renewed or replaced token: later re-joins (reconnect, HTTP fallback) must carry it or the seat is refused. */
  refreshAuthToken(token: string) {
    const active = this.activeRoomJoin;
    const stale = active?.user.id.startsWith('acc_') && active.authToken !== token;
    for (const join of [active, this.previousSeat, this.supersededJoin]) if (join?.user.id.startsWith('acc_')) join.authToken = token;
    // Ask for the seat again: the server may already have put the old token out of the room (password changed).
    if (!stale) return;
    const secret = this.getPlayerSecret(active!.code, active!.user.id);
    this.send({ type: 'room:join', ...active!, createIfMissing: this.stillCreating(), isReconnect: true, ...(secret ? { playerSecret: secret } : {}) });
  }

  /**
   * A replay of the held join asks for what was first asked. A create that no seat has answered yet stays a create,
   * so a code somebody else holds comes back "taken"; as a join it would sit us down in their room.
   */
  // Once seated, an HTTP fallback or retry must ask to reclaim the seat, not sit down fresh past lostLobbySeat/wasKicked.
  private reconnectJoin(params: RoomJoinParams): RoomJoinParams {
    return this.seatedCode === normalizeClientCode(params.code) ? { ...params, isReconnect: true } : params;
  }

  private stillCreating(): boolean {
    const held = this.activeRoomJoin;
    return Boolean(held?.createIfMissing) && this.seatedCode !== normalizeClientCode(held!.code);
  }

  createOrJoinRoom(params: RoomJoinParams) {
    const held = this.activeRoomJoin;
    const code = normalizeClientCode(params.code);
    const sameRoom = !!held && normalizeClientCode(held.code) === code;
    if (!sameRoom) {
      if (held && this.seatedCode === normalizeClientCode(held.code)) this.previousSeat = held;
      this.seatedCode = null;
    }
    if (params.user.id.startsWith('acc_')) {
      // Signed in while holding a guest seat here, in this page or before a reload: ask for that seat, not a second one.
      const guestSeatId = sameRoom && held.user.id.startsWith('usr_') ? held.user.id : tabGuestId();
      const guestSeatSecret = guestSeatId && this.getPlayerSecret(code, guestSeatId);
      if (guestSeatId && guestSeatSecret) params = { ...params, guestSeatId, guestSeatSecret };
    }
    this.activeRoomJoin = params;
    this.httpRoomDown = false;
    this.seenChatIds.clear();
    this.seenPropIds.clear();
    this.lastRoomUpdatedAt = 0;
    this.lastRoomVersion = 0;
    this.lastVotesJson = '';
    const secret = this.getPlayerSecret(params.code, params.user.id);
    this.send({ type: 'room:join', ...params, ...(secret ? { playerSecret: secret } : {}) });
    if (
      this.transportMode === 'http' &&
      !this.wsUpgradeProbe &&
      this.wsUpgradeTimer === null
    ) {
      this.wsUpgradeAttempts = Math.min(this.wsUpgradeAttempts, 2);
      this.scheduleWsUpgradeProbe();
    }
  }

  /** The room whose chair this tab holds or has asked for, before the lobby has heard anything of it. */
  heldRoomCode(): string | null {
    return this.activeRoomJoin?.code ?? null;
  }

  /** User clicked "use this tab": reconnect and push the other tab out (the server sends it room:superseded). */
  takeOverRoom(): boolean {
    const join = this.supersededJoin;
    if (!join) return false;
    this.supersededJoin = null;
    this.createOrJoinRoom({ ...join, createIfMissing: false });
    return true;
  }

  leaveRoom(code: string, userId: string) {
    if (this.previousSeat && normalizeClientCode(this.previousSeat.code) === normalizeClientCode(code)) {
      this.previousSeat = null;
    }
    if (
      this.activeRoomJoin &&
      normalizeClientCode(this.activeRoomJoin.code) === normalizeClientCode(code)
    ) {
      this.activeRoomJoin = null;
      this.activeVoiceChannel = null;
      this.stopRoomHttpPolling();
      this.notifyRoomDown();
    }
    const cleanCode = normalizeClientCode(code);
    this.launchedMatchIds.delete(cleanCode);
    this.lastHostChangeTsByCode.delete(cleanCode);
    this.send({ type: 'room:leave', code: cleanCode, userId });
    if (this.transportMode === 'ws' && this.roomWs && this.roomWsCode === cleanCode && typeof window !== 'undefined') {
      const leavingSock = this.roomWs;
      this.roomLeaveCloseTimer = window.setTimeout(() => {
        if (this.roomWs === leavingSock && (!this.activeRoomJoin || normalizeClientCode(this.activeRoomJoin.code) !== cleanCode)) {
          this.closeRoomSocket();
        }
      }, 120);
      this.requestRoomList();
    }
  }

  kickParticipant(code: string, requesterId: string, targetId: string) {
    this.send({ type: 'room:kick', code, requesterId, targetId });
  }

  addBot(code: string, requesterId: string) {
    this.send({ type: 'room:add_bot', code, requesterId });
  }

  fillBots(code: string, requesterId: string) {
    this.send({ type: 'room:fill_bots', code, requesterId });
  }

  updateConfig(
    code: string,
    requesterId: string,
    config: { villageSize?: number; timerConfig?: Partial<RealtimeTimerConfig>; rolePool?: RoleId[]; mapBiome?: AgrouMapBiome; isPrivate?: boolean }
  ) {
    this.send({ type: 'room:config', code, requesterId, config });
  }

  startMatch(code: string, requesterId: string) {
    this.send({ type: 'room:start', code, requesterId });
  }

  /** Result screen -> the room's lobby. Only servers that send `room.reviewing` know this message. */
  backToRoom(code: string) {
    this.send({ type: 'room:back_to_lobby', code });
  }

  restartMatch(code: string) {
    this.send({ type: 'room:restart', code });
  }

  sendChat(code: string, message: RealtimeChatMessage) {
    if (this.transportMode === 'ws') {
      // over HTTP a lost send says so by itself
      if (this.unheardChat.size > 20) this.unheardChat.delete(this.unheardChat.keys().next().value!);
      this.unheardChat.set(message.id, { code: normalizeClientCode(code), message, at: Date.now() });
    }
    this.send({ type: 'room:chat', code, message });
  }

  sendProp(code: string, event: RealtimePropEvent) {
    this.send({ type: 'room:prop', code, event });
  }

  sendEmote(code: string, event: RealtimeEmoteEvent) {
    this.send({ type: 'room:emote', code, event });
  }

  sendVote(code: string, voterId: string, targetId: string) {
    this.send({ type: 'room:vote', code, voterId, targetId });
  }

  sendNightAction(
    code: string,
    action: {
      actionType: OnlineNightActionType;
      targetId?: string | null;
      secondTargetId?: string | null;
    }
  ) {
    this.send({ type: 'room:night_action', code, action });
  }

  /** "Done reading" for the gate on screen; the server ignores one that is stale. */
  sendGateReady(code: string, gate: string, round: number) {
    this.send({ type: 'room:gate_ready', code: normalizeClientCode(code), gate, round });
  }

  /** "I am at my phone", for a player the table stopped waiting for. */
  sendHere(code: string) {
    this.send({ type: 'room:here', code: normalizeClientCode(code) });
  }

  sendDayReady(code: string, ready: boolean) {
    this.send({ type: 'room:day_ready', code: normalizeClientCode(code), ready: Boolean(ready) });
  }

  setLanguage(code: string, lang: Language) {
    const cleanCode = normalizeClientCode(code);
    if (
      this.activeRoomJoin &&
      normalizeClientCode(this.activeRoomJoin.code) === cleanCode
    ) {
      this.activeRoomJoin = { ...this.activeRoomJoin, lang };
    }
    this.send({ type: 'room:set_lang', code: cleanCode, lang });
  }

  subscribeGMHost(code: string, hostSecret?: string) {
    const cleanCode = normalizeClientCode(code);
    this.activeGmSub = { kind: 'host', code: cleanCode, hostSecret };
    this.send(this.toGmWsPayload(this.activeGmSub));
  }

  subscribeGMRequest(ref: string, userId: string, token: string) {
    this.activeGmSub = { kind: 'request', ref, userId, token };
    this.send(this.toGmWsPayload(this.activeGmSub));
  }

  subscribeGMPlayer(code: string, userId: string, playerToken?: string) {
    const cleanCode = normalizeClientCode(code);
    this.activeGmSub = { kind: 'player', code: cleanCode, userId, playerToken };
    this.send(this.toGmWsPayload(this.activeGmSub));
  }

  sendPlayerPose(
    code: string,
    pose: Omit<RealtimePlayerPose, 'userId' | 'updatedAt'>
  ) {
    const cleanCode = normalizeClientCode(code);
    if (!cleanCode) return;
    // shortcut: poses only sync over WS; HTTP/Netlify cannot persist them, re-add when backend moves to an always-on server.
    if (this.transportMode !== 'ws') return;
    const sock = this.getActiveRoomSocket(cleanCode);
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify({ type: 'room:pose', code: cleanCode, pose }));
    }
  }

  identifyPresence(identity: {
    userId: string;
    username?: string;
    displayName: string;
    avatar: string;
    elo?: number;
    status?: 'online' | 'in_lobby' | 'in_match';
    roomCode?: string;
    authToken?: string;
  }) {
    this.activePresenceIdentity = identity;
    this.connect();
    if (this.transportMode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'presence:identify',
          user: {
            userId: identity.userId,
            displayName: identity.displayName,
            avatar: identity.avatar,
            elo: identity.elo,
            status: identity.status,
            roomCode: identity.roomCode,
          },
          ...(identity.authToken ? { authToken: identity.authToken } : {}),
        })
      );
    }
  }

  sendFriendInvite(
    targetUserId: string,
    roomCode: string,
    fromUser: { name: string; avatar: string }
  ): Promise<boolean> {
    const cleanCode = normalizeClientCode(roomCode);
    if (!targetUserId || !cleanCode) return Promise.resolve(false);
    // Queued for a socket that is not open, the button would say "Invited" about a line still in the page.
    if (this.transportMode === 'http' || this.roomWs?.readyState !== 1 || this.roomWsCode !== cleanCode) return this.inviteHttp(cleanCode, targetUserId);
    this.send({
      type: 'friend:invite',
      targetUserId,
      roomCode: cleanCode,
      fromName: fromUser.name,
      fromAvatar: fromUser.avatar,
    });
    return Promise.resolve(true);
  }

  /** Answers whether the invite really left, so the button can say so. No error line: the asker shows its own. */
  private async inviteHttp(code: string, targetUserId: string): Promise<boolean> {
    const userId = this.activeRoomJoin?.user.id;
    const secret = userId ? this.getPlayerSecret(code, userId) : null;
    if (!secret) return false;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/action`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-room-player-secret': secret },
        body: JSON.stringify({ userId, action: 'invite', targetUserId }),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      return (await res.json()).ok === true;
    } catch {
      return false;
    }
  }

  // `side`: the second link (the pack's, or a ghost's on the village). It has its own message types, and a
  // reconnect never replays it: its owner builds a new one once the server says again that it knows them.
  joinVoiceChannel(code: string, channel: VoiceChannelKind, side = false) {
    const cleanCode = normalizeClientCode(code);
    if (!cleanCode) return;
    if (!side) this.activeVoiceChannel = { code: cleanCode, channel };
    if (this.transportMode !== 'ws') return;
    const sock = this.getActiveRoomSocket(cleanCode);
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify({ type: side ? 'room:voice_side_join' : 'room:voice_join', code: cleanCode, channel }));
    }
  }

  leaveVoiceChannel(code: string, side = false) {
    const cleanCode = normalizeClientCode(code);
    if (!side) this.activeVoiceChannel = null;
    if (!cleanCode || this.transportMode !== 'ws') return;
    const sock = this.getActiveRoomSocket(cleanCode);
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify({ type: side ? 'room:voice_side_leave' : 'room:voice_leave', code: cleanCode }));
    }
  }

  private sendWsIfConnected(code: string, payload: Record<string, unknown>): boolean {
    // Not the shared socket's status: these travel on the room's own, and the socket picked below is checked.
    if (this.transportMode !== 'ws') {
      return false;
    }
    const sock = this.getActiveRoomSocket(code);
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  requestVoiceIce(code: string): boolean {
    const cleanCode = normalizeClientCode(code);
    if (!cleanCode) return false;
    return this.sendWsIfConnected(cleanCode, { type: 'room:voice_ice', code: cleanCode });
  }

  sendSfuOp(
    code: string,
    payload: {
      reqId: string;
      op: 'session' | 'publish' | 'pull' | 'renegotiate' | 'close';
      sdp?: RTCSessionDescriptionInit;
      mid?: string;
      userIds?: string[];
    },
    side = false
  ): boolean {
    const cleanCode = normalizeClientCode(code);
    if (!cleanCode) return false;
    return this.sendWsIfConnected(cleanCode, { type: side ? 'room:sfu_side' : 'room:sfu', code: cleanCode, ...payload });
  }

  sendVoiceSignal(
    code: string,
    channel: VoiceChannelKind,
    targetUserId: string,
    signal: {
      kind: 'offer' | 'answer' | 'ice';
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    },
    side = false
  ) {
    const cleanCode = normalizeClientCode(code);
    if (!cleanCode || !targetUserId || this.transportMode !== 'ws') return;
    const sock = this.getActiveRoomSocket(cleanCode);
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(
        JSON.stringify({
          type: side ? 'room:voice_side_signal' : 'room:voice_signal',
          code: cleanCode,
          channel,
          targetUserId,
          signal,
        })
      );
    }
  }

  unsubscribeGM() {
    this.activeGmSub = null;
    this.stopGmHttpPolling();
    this.send({ type: 'gm:unsubscribe' });
  }
}

export const realtimeClient = new WerewolfRealtimeClient();
