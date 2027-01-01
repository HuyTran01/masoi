import crypto from 'node:crypto';
import type { Language, RoleId } from '../types/game.ts';
import { sanitizeRolePool } from '../game/rules.ts';
import { isValidMapBiome, type AgrouMapBiome } from '../game/agrouMechanics.ts';
import { canSeeWolfChat, channelOfMessage } from '../game/chatChannels.ts';
import { tableReload } from '../game/botTable.ts';
import { dropLostCalls } from '../game/botMind.ts';
import { POSE_KEEP_MS } from '../game/remotePoseSmoothing.ts';
import { netEntry } from './loginLimits.ts';
import { cleanText, faceOf, safeName } from './names.ts';
import { isVillageName, readsAlike, rollVillageName } from '../game/villageNames.ts';
import { sanitizeAvatarConfig } from './auth.ts';
import {
  applyHostAdvancePhase,
  applyOnlineDayReady,
  applyOnlineGateReady,
  gateOpenAt,
  applyOnlineDayVote,
  applyOnlineNightAction,
  buildPlayerMatchView,
  OUT_SHOWN_MS,
  outShownAt,
  unseenDrop,
  STAND_IN_MS,
  publishOuts,
  standInFor,
  syncStandIns,
  createOnlineMatchState,
  type EloUpdateEntry,
  type MatchRoomBridge,
  type OnlineMatchState,
  type OnlineNightActionPayload,
  type OnlinePlayerMatchView,
  tickOnlineMatchIfDue,
  nextVotingEventAt,
  noteHere,
  talkIsDone,
  isInPack,
  noteVotingTalk,
} from './onlineMatchEngine.ts';

export interface RealtimeParticipant {
  id: string;
  name: string;
  /** What they asked to be called, when the seat was given something else. Never sent. */
  askedName?: string;
  avatar: string;
  isHost: boolean;
  isBot?: boolean;
  elo: number;
  joinedAt: number;
  connected?: boolean;
  disconnectedAt?: number;
  /** Last HTTP call of a player who joined without a socket; silence means they left. */
  httpSeenAt?: number;
  lang?: Language;
  hat?: string;
  cloakColor?: number;
}

export interface HostChangeInfo {
  previousHostId: string;
  previousHostName: string;
  newHostId: string;
  newHostName: string;
  reason: 'left' | 'disconnected' | 'afk';
  timestamp: number;
}

export interface RealtimeTimerConfig {
  nightActionSec: number;
  dayDiscussSec: number;
  dayVoteSec: number;
}

export interface RealtimeChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  /** English variant for server-generated lines; resolved per viewer by localizeChatMessage. */
  textEn?: string;
  timestamp: number;
  isGhost?: boolean;
  /** Wolf pack night channel: delivered only to living wolves (see game/chatChannels.ts). */
  isWolf?: boolean;
  isSystem?: boolean;
  /** A system line the village reads in the chat (who left, who is back). */
  isNotice?: boolean;
  /** Said during a match that is over: not for people who join afterwards. */
  past?: boolean;
}

export interface RealtimePropEvent {
  id: string;
  propType: 'tomato' | 'rose' | 'egg' | 'water';
  fromPlayerId: string;
  targetPlayerId: string;
  timestamp: number;
}

export type RealtimeEmoteId = 'wave' | 'accuse' | 'clap' | 'laugh' | 'panic' | 'dance';

export interface RealtimeEmoteEvent {
  id: string;
  playerId: string;
  emote: RealtimeEmoteId;
  timestamp: number;
}

export type RealtimePoseStance =
  | 'seated'
  | 'standing'
  | 'walking'
  | 'sprinting'
  | 'crouching'
  | 'jumping'
  | 'ghost';

export interface RealtimePlayerPose {
  userId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  stance: RealtimePoseStance;
  isRoaming: boolean;
  crouchBlend: number;
  jumpOffset: number;
  isGhost: boolean;
  /** a ghost's y sent without its hover: the screen that draws it adds its own. Absent from older clients. */
  noBob?: boolean;
  updatedAt: number;
}

export interface RealtimeRoomState {
  code: string;
  hostId: string;
  villageSize: number;
  timerConfig: RealtimeTimerConfig;
  status: 'waiting' | 'in_match';
  participants: RealtimeParticipant[];
  chatMessages: RealtimeChatMessage[];
  votes: Record<string, string>; // voterId -> targetId
  matchRoles?: Record<string, RoleId>;
  /** Roles the random dealer may use (undefined = all). Host-set in the waiting lobby. */
  rolePool?: RoleId[];
  /** Host-chosen map; the single source of truth for every client in the room (undefined = forest). */
  mapBiome?: AgrouMapBiome;
  version?: number;
  lastHostChange?: HostChangeInfo;
  /** Last host action in the waiting lobby; drives AFK host transfer. */
  hostLastActiveAt?: number;
  createdAt: number;
  updatedAt: number;
  /** Not on the open-room list and not told to friends; the code, or an invite, still opens it. */
  isPrivate?: boolean;
  /**
   * Set once a match has ended and the room is open again: the seats still on the result screen. Its presence also
   * tells a client that this server can take it back to the lobby.
   */
  reviewing?: string[];
}

export interface OpenRoomSummary {
  code: string;
  hostName: string;
  playerCount: number;
  humanCount: number;
  connectedHumanCount?: number;
  villageSize: number;
  status: 'waiting' | 'in_match';
  createdAt?: number;
  updatedAt: number;
}

export interface StoredOnlineRoomSnapshot {
  room: RealtimeRoomState;
  matchState: OnlineMatchState | null;
  playerSecrets: Record<string, string>;
  kickedSecrets: Record<string, string>;
  /** Seats a waiting room took back because their owner stayed away too long. */
  lapsedSecrets?: Record<string, string>;
  recentProps: RealtimePropEvent[];
  /** Guest seats whose holder showed that id's cookie. Server only: never sent to a client. */
  provenGuests?: string[];
  nextProfiles?: Record<string, Partial<RealtimeParticipant>>;
  /** Server only: each seat's network, and who is kept out until the room closes. */
  seatNets?: Record<string, string>;
  banned?: { ids: string[]; nets: string[]; pardoned?: string[] };
}

const DEFAULT_TIMER: RealtimeTimerConfig = {
  nightActionSec: 45,
  dayDiscussSec: 75,
  dayVoteSec: 45,
};

const BOT_POOL: Array<{ name: string; avatar: string; elo: number }> = [
  { name: 'Minh Khôi', avatar: '🦊', elo: 1560 },
  { name: 'Thảo Vy', avatar: '🦉', elo: 1590 },
  { name: 'Gia Bảo', avatar: '🐻', elo: 1520 },
  { name: 'Lan Anh', avatar: '🐱', elo: 1610 },
  { name: 'Tuấn Kiệt', avatar: '🐰', elo: 1545 },
  { name: 'Bảo Trâm', avatar: '🐼', elo: 1575 },
  { name: 'Đức Anh', avatar: '🦁', elo: 1530 },
  { name: 'Khánh Linh', avatar: '🐸', elo: 1605 },
  { name: 'Hoàng Nam', avatar: '🐯', elo: 1550 },
  { name: 'Ngọc Hân', avatar: '🐨', elo: 1585 },
  { name: 'Quốc Huy', avatar: '🦄', elo: 1540 },
  { name: 'Phương Thảo', avatar: '🐧', elo: 1595 },
  { name: 'Hải Đăng', avatar: '🐢', elo: 1535 },
  { name: 'Thanh Trúc', avatar: '🦋', elo: 1600 },
  { name: 'Khánh Duy', avatar: '🐙', elo: 1525 },
  { name: 'Ngọc Ánh', avatar: '🐳', elo: 1580 },
  { name: 'Trúc Lam', avatar: '🦔', elo: 1555 },
  { name: 'Nhật Minh', avatar: '🐝', elo: 1570 },
  { name: 'Thiên Kim', avatar: '🦌', elo: 1600 },
  { name: 'Anh Tuấn', avatar: '🐿️', elo: 1515 },
];

/** Two names the table cannot tell apart. */
const nameKey = (name: string) => cleanText(name).normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '').toLowerCase();

/** `name`, numbered until nobody in `taken` reads the same: logs, chat and AI picks go by name. */
const numbered = (name: string, taken: Set<string>) => {
  // A village name is drawn again instead: "Cu Tèo 2" would read as part of "Cu Tèo".
  if (isVillageName(name) && [...taken].some((t) => readsAlike(t, name))) return rollVillageName(taken);
  let out = name;
  for (let n = 2; taken.has(nameKey(out)); n++) out = `${name.slice(0, 39 - String(n).length).trim()} ${n}`;
  return out;
};

/** The pool has a name per seat of the largest room; a pending rename can still use one up, hence the number. */
const freeBotName = (taken: Set<string>) =>
  BOT_POOL.find((b) => !taken.has(nameKey(b.name))) ?? { ...BOT_POOL[0], name: numbered(BOT_POOL[0].name, taken) };

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}

// Generous because background tabs throttle polling to about once a minute.
const HTTP_ABSENT_MS = 90_000;
const HTTP_TOUCH_STEP_MS = 30_000;
const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const HOST_AFK_TRANSFER_MS = 5 * 60 * 1000;
const MAX_ACTIVE_ROOMS = 500;
const MAX_CHAT_MESSAGES = 120;
/** Guest seats one network may hold in a room; the host's own network (friends on one Wi-Fi) is not counted. */
const MAX_GUEST_SEATS_PER_NET = 8;

/** The last MAX_CHAT_MESSAGES of EACH channel, order kept: talk a player cannot read must never push out what they can. */
function trimChat(msgs: RealtimeChatMessage[]): RealtimeChatMessage[] {
  const n = { main: 0, wolf: 0, ghost: 0 };
  return msgs.slice().reverse().filter((m) => ++n[channelOfMessage(m)] <= MAX_CHAT_MESSAGES).reverse();
}
const MAX_RECENT_PROPS = 24;

function safeSecretEqual(expected: string, provided?: string): boolean {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(expected, 'utf-8');
  const b = Buffer.from(provided, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Pure, server-authoritative multiplayer room manager with strict room isolation,
 * zero-leak role/chat sanitization, host permissions, idempotent reconnects,
 * and integrated server-authoritative 3D match engine.
 */
/** Client chat ids are only used for echo-dedupe; they must never collide with server-owned ids. */
const PROP_BURST = 4;
const PROP_WINDOW_MS = 3000;

export function safeClientChatId(raw: unknown, userId: string): string {
  const id = String(raw || '');
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^(sys|bot)_/.test(id)
    ? id
    : `u_${userId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function localizeChatMessage(m: RealtimeChatMessage, lang: Language): RealtimeChatMessage {
  const { textEn, ...rest } = m;
  return lang === 'en' && textEn ? { ...rest, text: textEn } : rest;
}

/** Hooks of the LLM bot director (onlineBotAi.ts); the manager stays free of any AI knowledge. */
export interface BotAiHooks {
  poke(code: string): void;
  /**
   * A pack or ghost line arrived: answer it and nothing else. It must not drive anything the village can see or time
   * (held-back table lines, defences, re-votes), which is what `poke` does.
   */
  hear(code: string): void;
  onProp?(code: string, ev: RealtimePropEvent, warmed?: boolean): void;
  wantsChat(): boolean;
  ownWords?(code: string): boolean;
  headsPlay?(code: string): boolean;
  busy(code: string): boolean;
}

/** Client-sent numbers: anything non-numeric would become NaN and freeze the match clock. */
const clampSetting = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = v === null || v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

export class RealtimeRoomManager {
  /** Set by the realtime core when AI bots are available; null = classic rule-based bots only. */
  botAi: BotAiHooks | null = null;
  private rooms = new Map<string, RealtimeRoomState>();
  /** Names and looks changed while a match ran, by room then player: they wait for the next one. */
  private nextProfiles = new Map<string, Map<string, Partial<RealtimeParticipant>>>();
  private matchStates = new Map<string, OnlineMatchState>();
  /** The network each seat was last taken from. Never sent to a client. */
  private seatNets = new Map<string, Map<string, string>>();
  /** Who the host put out; lasts as long as the room. */
  private banned = new Map<string, { ids: Set<string>; nets: Set<string>; pardoned: Set<string> }>();
  private playerSecrets = new Map<string, Map<string, string>>();
  private provenGuests = new Map<string, Set<string>>();
  private kickedSecrets = new Map<string, Map<string, string>>();
  private lapsedSecrets = new Map<string, Map<string, string>>();
  private recentProps = new Map<string, RealtimePropEvent[]>();
  // Emotes are 3.6s visual-only effects like poses: RAM only, never touch the room (no version bump, no snapshot write).
  private recentEmotes = new Map<string, RealtimeEmoteEvent[]>();
  private playerPoses = new Map<string, Map<string, RealtimePlayerPose>>();
  private pendingHostTransfers = new Map<string, { disconnectedHostId: string; transferAt: number }>();
  private hostDisconnectGraceMs: number;
  private participantDisconnectGraceMs: number;
  private emptyMatchGraceMs: number;
  private lobbyHostGraceMs: number;
  private emptyLobbyTtlMs: number;
  private hostAfkTransferMs: number;

  constructor(options?: {
    hostDisconnectGraceMs?: number;
    participantDisconnectGraceMs?: number;
    emptyMatchGraceMs?: number;
    lobbyHostGraceMs?: number;
    emptyLobbyTtlMs?: number;
    hostAfkTransferMs?: number;
  }) {
    this.hostDisconnectGraceMs = Math.max(0, options?.hostDisconnectGraceMs ?? 10_000);
    this.participantDisconnectGraceMs = Math.max(
      0,
      // Waiting lobby only: long enough to send the code from another app, or to unlock a phone.
      options?.participantDisconnectGraceMs ?? 180_000
    );
    this.lobbyHostGraceMs = Math.max(0, options?.lobbyHostGraceMs ?? 60_000);
    this.emptyLobbyTtlMs = Math.max(0, options?.emptyLobbyTtlMs ?? 10 * 60_000);
    // Five minutes: a whole table can lose its Wi-Fi at once (each phone is noticed about 20 s later).
    this.emptyMatchGraceMs = Math.max(0, options?.emptyMatchGraceMs ?? 300_000);
    this.hostAfkTransferMs = Math.max(0, options?.hostAfkTransferMs ?? HOST_AFK_TRANSFER_MS);
  }

  /** Called on every non-pose action of `userId`; only the host's activity matters. */
  markActive(rawCode: string, userId: string, now = Date.now()): void {
    const room = this.rooms.get(normalizeRoomCode(rawCode));
    if (room && room.hostId === userId) room.hostLastActiveAt = now;
  }

  /** Something `userId` did reached us. True when the table had stopped waiting for them. */
  markHere(rawCode: string, userId: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const match = this.matchStates.get(code);
    return Boolean(room && match && noteHere(match, this.createBridge(room), userId));
  }

  /** `joined` starts tracking an HTTP-only player; otherwise only refreshes one. True when something worth saving changed. */
  touchHttp(rawCode: string, userId: string, now = Date.now(), joined = false): boolean {
    const p = this.rooms.get(normalizeRoomCode(rawCode))?.participants.find((x) => !x.isBot && x.id === userId);
    if (!p || (!joined && p.httpSeenAt === undefined)) return false;
    // ponytail: coarse steps keep Netlify from writing the room on every poll
    if (p.httpSeenAt !== undefined && now - p.httpSeenAt < HTTP_TOUCH_STEP_MS && p.connected !== false) return false;
    p.httpSeenAt = now;
    this.markParticipantConnected(rawCode, userId, true);
    return true;
  }

  /**
   * A finished match opens the room again at once: newcomers join, the host runs it as any lobby, and each player
   * comes back from the result screen when they like. The match state stays for those still reading it.
   */
  private reopenIfOver(room: RealtimeRoomState, now: number): void {
    if (room.reviewing) {
      // A seat given up is a newcomer if it comes back.
      room.reviewing = room.reviewing.filter((id) => room.participants.some((p) => p.id === id));
      return;
    }
    if (room.status !== 'in_match' || this.matchStates.get(room.code)?.phase !== 'game_over') return;
    room.status = 'waiting';
    room.reviewing = room.participants.filter((p) => !p.isBot).map((p) => p.id);
    room.votes = {};
    room.hostLastActiveAt = now; // a match can outlast the AFK limit: a lobby's clock starts when it opens
    // Whoever dropped during the match gets a lobby's grace from now, not from when they dropped.
    for (const p of room.participants) if (p.disconnectedAt !== undefined) p.disconnectedAt = now;
    room.chatMessages = room.chatMessages.map((m) => ({ ...m, past: true }));
    this.pendingHostTransfers.delete(room.code);
    this.crownIfVacant(room, now); // left during the last night: nothing is left to hide
  }

  /**
   * Whoever holds the crown must be in the room, or nobody can start, configure or remove anyone. Waits out a
   * running night (see isHushed). A holder who only dropped keeps it: that is the grace timers' business.
   */
  private crownIfVacant(room: RealtimeRoomState, now: number): HostChangeInfo | undefined {
    if (this.isHushed(room.code) || room.participants.some((p) => p.id === room.hostId)) return undefined;
    this.pendingHostTransfers.delete(room.code);
    const gone = this.matchStates.get(room.code)?.players.find((p) => p.id === room.hostId);
    return this.promoteNextHost(room, room.hostId, gone?.name ?? 'Chủ phòng', 'left', now) ?? undefined;
  }

  /** This seat leaves the result screen; the others stay where they are. */
  backToRoom(rawCode: string, userId: string, now = Date.now()): { ok: true; room: RealtimeRoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (!room.participants.some((p) => !p.isBot && p.id === userId)) return { ok: false, error: 'Bạn không còn ở phòng này.' };
    if (room.reviewing?.includes(userId)) {
      room.reviewing = room.reviewing.filter((id) => id !== userId);
      this.touchRoom(room, now);
    }
    return { ok: true, room: this.cloneRoom(room) };
  }

  private touchRoom(room: RealtimeRoomState, now = Date.now()) {
    this.reopenIfOver(room, now);
    room.version = (room.version ?? 0) + 1;
    room.updatedAt = Math.max(now, (room.updatedAt || 0) + 1);
    this.botAi?.poke(room.code);
  }

  /** Live room + match + bridge for async bot-AI results; fn returns true when it changed something. */
  /** silent = apply the change without bumping version/updatedAt (hidden night picks must not show up in HTTP polling). */
  withLive(
    rawCode: string,
    fn: (room: RealtimeRoomState, match: OnlineMatchState, bridge: MatchRoomBridge) => boolean,
    opts?: { silent?: boolean }
  ): boolean {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const match = this.matchStates.get(code);
    if (!room || !match) return false;
    const changed = fn(room, match, this.createBridge(room));
    if (changed && !opts?.silent) this.touchRoom(room);
    return changed;
  }

  private promoteNextHost(
    room: RealtimeRoomState,
    previousHostId: string,
    previousHostName: string,
    reason: 'left' | 'disconnected' | 'afk',
    now: number
  ): HostChangeInfo | null {
    const remainingHumans = room.participants
      .filter((p) => !p.isBot && p.id !== previousHostId)
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    if (remainingHumans.length === 0) return null;

    const nextHost =
      remainingHumans.find((p) => p.connected !== false) ?? remainingHumans[0];
    room.hostId = nextHost.id;
    room.participants = room.participants.map((p) => ({
      ...p,
      isHost: p.id === nextHost.id,
    }));

    // Keep in-match players' isHost flag strictly synchronized so new host receives host controls immediately
    const match = this.matchStates.get(room.code);
    if (match) {
      for (const mp of match.players) {
        mp.isHost = mp.id === nextHost.id;
      }
    }

    const changeInfo: HostChangeInfo = {
      previousHostId,
      previousHostName,
      newHostId: nextHost.id,
      newHostName: nextHost.name,
      reason,
      timestamp: now,
    };
    room.lastHostChange = changeInfo;
    room.hostLastActiveAt = now;

    const reasonText =
      reason === 'disconnected' ? 'đã mất kết nối' : reason === 'afk' ? 'đã treo máy quá lâu' : 'đã rời phòng';
    this.createBridge(room).appendChat({
      id: `sys_host_${now}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: 'sys',
      senderName: 'Quản Trò',
      text: `👑 Chủ phòng ${previousHostName} ${reasonText}. ${nextHost.name} vừa trở thành Chủ phòng mới!`,
      textEn: `👑 Host ${previousHostName} ${reason === 'disconnected' ? 'lost connection' : reason === 'afk' ? 'went AFK' : 'left the room'}. ${nextHost.name} is the new Host!`,
      timestamp: now,
      isSystem: true,
      isGhost: false,
    });
    return changeInfo;
  }

  listAllRoomCodes(): string[] {
    return Array.from(this.rooms.keys());
  }

  private deleteRoomInternal(code: string) {
    this.rooms.delete(code);
    this.matchStates.delete(code);
    this.nextProfiles.delete(code);
    this.seatNets.delete(code);
    this.banned.delete(code);
    this.playerSecrets.delete(code);
    this.provenGuests.delete(code);
    this.kickedSecrets.delete(code);
    this.lapsedSecrets.delete(code);
    this.recentProps.delete(code);
    this.recentEmotes.delete(code);
    this.playerPoses.delete(code);
    this.pendingHostTransfers.delete(code);
  }

  private pruneRooms(now = Date.now()) {
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > IDLE_ROOM_TTL_MS) {
        this.deleteRoomInternal(code);
      }
    }
    if (this.rooms.size >= MAX_ACTIVE_ROOMS) {
      const oldest = Array.from(this.rooms.values()).sort((a, b) => a.updatedAt - b.updatedAt);
      const excess = this.rooms.size - MAX_ACTIVE_ROOMS + 1;
      for (let i = 0; i < excess && i < oldest.length; i++) {
        this.deleteRoomInternal(oldest[i].code);
      }
    }
  }

  /** Random source for mayor election/succession; tests inject a deterministic one. */
  rng: () => number = Math.random;

  private createBridge(room: RealtimeRoomState): MatchRoomBridge {
    return {
      hostId: room.hostId,
      timerConfig: room.timerConfig,
      chatMessages: room.chatMessages,
      votes: room.votes,
      isPlayerConnected: (uid: string) =>
        Boolean(room.participants.find((p) => p.id === uid)?.connected),
      disconnectedAt: (uid: string) => room.participants.find((p) => p.id === uid)?.disconnectedAt,
      isPlayerPresent: (uid: string) => room.participants.some((p) => p.id === uid),
      rng: () => this.rng(),
      deferBotDayLines: () => Boolean(this.botAi?.wantsChat()),
      tableSpeaks: () => Boolean(this.botAi),
      ownWords: () => Boolean(this.botAi?.ownWords?.(room.code)),
      headsPlay: () => Boolean(this.botAi?.headsPlay?.(room.code)),
      aiBusy: () => Boolean(this.botAi?.busy(room.code)),
      clearLivingPoses: () => {
        const poseMap = this.playerPoses.get(room.code);
        if (!poseMap) return;
        const match = this.matchStates.get(room.code);
        if (!match) {
          poseMap.clear();
          return;
        }
        for (const p of match.players) {
          if (p.isAlive) {
            poseMap.delete(p.id);
          }
        }
      },
      appendChat: (msg: RealtimeChatMessage) => {
        if (room.chatMessages.some((m) => m.id === msg.id)) return;
        room.chatMessages.push({
          ...msg,
          // system summaries (vote tally) are longer than player chat; players still capped at 400 in sendChat
          text: String(msg.text || '').slice(0, msg.isSystem ? 1500 : 400),
          textEn: msg.textEn ? String(msg.textEn).slice(0, msg.isSystem ? 1500 : 400) : undefined,
          isGhost: Boolean(msg.isGhost),
          isWolf: msg.isWolf ? true : undefined,
          isSystem: Boolean(msg.isSystem),
        });
        room.chatMessages = trimChat(room.chatMessages);
      },
    };
  }

  getRoom(rawCode: string): RealtimeRoomState | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    return room ? this.cloneRoom(room) : null;
  }

  getMatchState(rawCode: string): OnlineMatchState | null {
    const code = normalizeRoomCode(rawCode);
    return this.matchStates.get(code) ?? null;
  }

  /**
   * Returns a strictly zero-leak copy of RealtimeRoomState tailored to `viewerId`:
   * - Filters out `isGhost: true` chat messages for living players during an active match.
   * - Masks `matchRoles` so living players never receive other players' roles (except wolf packmates).
   */
  getSanitizedRoomForUser(rawCode: string, viewerId: string | null, now = Date.now()): RealtimeRoomState | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return null;
    const match = this.matchStates.get(code) ?? null;
    const cloned = this.cloneRoom(room);
    const face = match && this.isHushed(code) ? match.face : undefined;
    if (face) {
      const mine = cloned.participants.find((p) => p.id === viewerId);
      cloned.hostId = face.hostId;
      cloned.participants = face.participants.map((p) => (mine && p.id === viewerId ? mine : { ...p }));
    } else if (match) {
      for (const p of cloned.participants) {
        if (p.id !== viewerId && !p.isBot && !p.connected && this.looksHere(match, p, now)) {
          p.connected = true;
          delete p.disconnectedAt;
        }
      }
    }
    // Server bookkeeping: when somebody last acted would show whose turn they used.
    delete cloned.hostLastActiveAt;
    for (const p of cloned.participants) {
      delete p.httpSeenAt;
      delete p.askedName;
    }

    const viewer = viewerId && match ? match.players.find((p) => p.id === viewerId) : undefined;
    if (cloned.reviewing) {
      // The lobby after a match: roles only for those still on the result screen, none of its chat for newcomers.
      if (!viewerId || !cloned.reviewing.includes(viewerId)) delete cloned.matchRoles;
      if (!viewer) cloned.chatMessages = cloned.chatMessages.filter((m) => !m.past);
    }
    const canSeeAll = !match || match.phase === 'game_over' || Boolean(viewer && !viewer.isAlive);

    // Ghost channel: dead players only, also after game_over (same as the wolf channel below).
    if (!viewer || viewer.isAlive) {
      cloned.chatMessages = cloned.chatMessages.filter((m) => !m.isGhost);
    }
    // Wolf pack channel: living wolves of an active match only (never ghosts, never lobby/post-game snapshots).
    if (!match || match.phase === 'game_over' || !canSeeWolfChat(viewer) || !isInPack(match, viewer)) {
      cloned.chatMessages = cloned.chatMessages.filter((m) => !m.isWolf);
    }
    const viewerLang: Language =
      room.participants.find((p) => p.id === viewerId)?.lang === 'en' ? 'en' : 'vi';
    cloned.chatMessages = cloned.chatMessages.map((m) => localizeChatMessage(m, viewerLang));

    if (cloned.matchRoles) {
      if (match && canSeeAll) {
        const allRoles: Record<string, RoleId> = {};
        for (const p of match.players) allRoles[p.id] = p.roleId;
        cloned.matchRoles = allRoles;
      } else {
        const filtered: Record<string, RoleId> = {};
        const roleLookup = match
          ? Object.fromEntries(match.players.map((p) => [p.id, p.roleId]))
          : cloned.matchRoles;
        if (viewerId && roleLookup[viewerId]) {
          const myRole = roleLookup[viewerId];
          filtered[viewerId] = myRole;
          if ((myRole === 'werewolf' || myRole === 'wolf_pup') && (!match || isInPack(match, viewer))) {
            for (const [pid, role] of Object.entries(roleLookup)) {
              if ((role === 'werewolf' || role === 'wolf_pup') && (!match || isInPack(match, match.players.find((p) => p.id === pid)))) {
                filtered[pid] = role;
              }
            }
          }
        }
        cloned.matchRoles = filtered;
      }
    }

    return cloned;
  }

  /** Connected as far as the village may know: a night drop still looks here until outShownAt, as publishOuts tells it. */
  private looksHere(match: OnlineMatchState, p: RealtimeParticipant, now: number): boolean {
    return Boolean(p.connected) || (unseenDrop(match, p.id, p.disconnectedAt) && now < outShownAt(match, p.disconnectedAt));
  }

  getMatchViewForUser(
    rawCode: string,
    viewerId: string,
    serverNow: number = Date.now(),
    explicitLang?: Language
  ): OnlinePlayerMatchView | null {
    const code = normalizeRoomCode(rawCode);
    const match = this.matchStates.get(code);
    if (!match) return null;
    const room = this.rooms.get(code);
    // Back in the lobby, or new to the room: the finished match is none of their business.
    if (room?.reviewing && !room.reviewing.includes(viewerId)) return null;
    const participantLang = room?.participants.find((p) => p.id === viewerId)?.lang;
    const viewerLang: Language =
      explicitLang === 'en' || (!explicitLang && participantLang === 'en') ? 'en' : 'vi';
    const connectedUserIds = new Set(
      (room?.participants || [])
        .filter((p) => !p.isBot && this.looksHere(match, p, serverNow))
        .map((p) => p.id)
    );
    return buildPlayerMatchView(match, viewerId, serverNow, viewerLang, connectedUserIds);
  }

  setParticipantLang(
    rawCode: string,
    userId: string,
    lang: Language
  ): { ok: true; room: RealtimeRoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    const participant = room.participants.find((p) => p.id === userId);
    if (!participant) return { ok: false, error: 'Người chơi không có trong phòng.' };
    const nextLang: Language = lang === 'en' ? 'en' : 'vi';
    if (participant.lang !== nextLang) {
      participant.lang = nextLang;
      this.touchRoom(room);
    }
    return { ok: true, room: this.cloneRoom(room) };
  }

  getOrIssuePlayerSecret(rawCode: string, userId: string): string {
    const code = normalizeRoomCode(rawCode);
    let map = this.playerSecrets.get(code);
    if (!map) {
      map = new Map<string, string>();
      this.playerSecrets.set(code, map);
    }
    let secret = map.get(userId);
    if (!secret) {
      secret = crypto.randomBytes(12).toString('hex');
      map.set(userId, secret);
    }
    return secret;
  }

  /**
   * A waiting-room seat taken as a guest follows the player who then signed in on the same browser (proved by the
   * seat's secret), so registering does not cost them the chair or the host crown. Not for running matches: their
   * result is redirected instead (guestClaim.ts).
   */
  claimSeat(rawCode: string, guestId: string, secret: string | undefined, accountId: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room || room.status !== 'waiting' || !guestId.startsWith('usr_') || !this.verifyPlayerSecret(code, guestId, secret)) return false;
    const seat = room.participants.find((p) => p.id === guestId);
    if (!seat || room.participants.some((p) => p.id === accountId)) return false;
    seat.id = accountId;
    if (room.hostId === guestId) room.hostId = accountId;
    if (this.pendingHostTransfers.get(code)?.disconnectedHostId === guestId) this.pendingHostTransfers.delete(code);
    this.playerSecrets.get(code)?.delete(guestId);
    this.playerPoses.get(code)?.delete(guestId);
    return true;
  }

  private setGuestProof(rawCode: string, userId: string, proven: boolean): void {
    const code = normalizeRoomCode(rawCode);
    const set = this.provenGuests.get(code) ?? new Set<string>();
    if (proven) set.add(userId);
    else set.delete(userId);
    this.provenGuests.set(code, set);
  }

  /**
   * Guest ids are public, so sitting down under one proves nothing. Called at every seating: a seat taken back with
   * its secret stays proven; anybody else starts from the cookie they showed.
   */
  noteSeating(rawCode: string, userId: string, providedSecret: string | undefined, holdsCookie: boolean): void {
    const kept = this.verifyPlayerSecret(rawCode, userId, providedSecret) && this.provenGuests.get(normalizeRoomCode(rawCode))?.has(userId);
    this.setGuestProof(rawCode, userId, holdsCookie || Boolean(kept));
  }

  /** A seat holder showed the cookie after sitting down (the room socket can open before the first cookie arrives). */
  proveGuest(rawCode: string, userId: string): void {
    this.setGuestProof(rawCode, userId, true);
  }

  /** This seat's holder has shown the guest cookie, at sitting down or later. */
  isProvenGuest(rawCode: string, userId: string): boolean {
    return Boolean(this.provenGuests.get(normalizeRoomCode(rawCode))?.has(userId));
  }

  /** The results that may be written down: all but guest seats nobody proved (only `usr_` ids can be claimed). */
  writableResults<E extends { userId: string }>(rawCode: string, entries: E[]): E[] {
    const proven = this.provenGuests.get(normalizeRoomCode(rawCode));
    return entries.filter((e) => !e.userId.startsWith('usr_') || proven?.has(e.userId));
  }

  /** Gives a chair up in a room that has not started (a started match keeps it). Undefined: nothing was given up. */
  releaseWaitingSeat(rawCode: string, userId: string) {
    const room = this.rooms.get(normalizeRoomCode(rawCode));
    if (room?.status !== 'waiting' || !room.participants.some((p) => p.id === userId)) return undefined;
    return this.leaveRoom(rawCode, userId);
  }

  /** Rooms where this user holds a seat secret. */
  seatedRooms(userId: string): string[] {
    return [...this.playerSecrets].filter(([, map]) => map.has(userId)).map(([code]) => code);
  }

  /** A new secret nobody has been told: the old one stops working, the seat stays. */
  rotatePlayerSecret(rawCode: string, userId: string): boolean {
    const map = this.playerSecrets.get(normalizeRoomCode(rawCode));
    if (!map?.has(userId)) return false;
    map.set(userId, crypto.randomBytes(12).toString('hex'));
    return true;
  }

  hasPlayerSecret(rawCode: string, userId: string): boolean {
    const code = normalizeRoomCode(rawCode);
    return Boolean(this.playerSecrets.get(code)?.has(userId));
  }

  verifyPlayerSecret(rawCode: string, userId: string, secret?: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const expected = this.playerSecrets.get(code)?.get(userId);
    if (!expected) return false;
    return safeSecretEqual(expected, secret);
  }

  wasKickedWithSecret(rawCode: string, userId: string, secret?: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const expected = this.kickedSecrets.get(code)?.get(userId);
    if (!expected) return false;
    return safeSecretEqual(expected, secret);
  }

  exportSnapshot(rawCode: string): StoredOnlineRoomSnapshot | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return null;
    const matchState = this.matchStates.get(code) ?? null;
    const secrets = this.playerSecrets.get(code);
    const kicked = this.kickedSecrets.get(code);
    const props = this.recentProps.get(code) || [];

    return {
      room: this.cloneRoom(room),
      matchState: matchState ? (JSON.parse(JSON.stringify(matchState)) as OnlineMatchState) : null,
      playerSecrets: secrets ? Object.fromEntries(secrets.entries()) : {},
      kickedSecrets: kicked ? Object.fromEntries(kicked.entries()) : {},
      lapsedSecrets: Object.fromEntries(this.lapsedSecrets.get(code) || []),
      recentProps: props.map((p) => ({ ...p })),
      provenGuests: Array.from(this.provenGuests.get(code) ?? []),
      nextProfiles: Object.fromEntries(this.nextProfiles.get(code) ?? []),
      seatNets: Object.fromEntries(this.seatNets.get(code) ?? []),
      banned: {
        ids: [...(this.banned.get(code)?.ids ?? [])],
        nets: [...(this.banned.get(code)?.nets ?? [])],
        pardoned: [...(this.banned.get(code)?.pardoned ?? [])],
      },
    };
  }

  importSnapshot(snapshot: StoredOnlineRoomSnapshot): void {
    const code = normalizeRoomCode(snapshot.room.code);
    if (!code) return;
    this.rooms.set(code, this.cloneRoom(snapshot.room));
    if (snapshot.matchState) {
      this.matchStates.set(
        code,
        JSON.parse(JSON.stringify(snapshot.matchState)) as OnlineMatchState
      );
    } else {
      this.matchStates.delete(code);
    }
    this.playerSecrets.set(code, new Map(Object.entries(snapshot.playerSecrets || {})));
    this.provenGuests.set(code, new Set(snapshot.provenGuests || []));
    this.nextProfiles.set(code, new Map(Object.entries(snapshot.nextProfiles || {})));
    this.seatNets.set(code, new Map(Object.entries(snapshot.seatNets || {})));
    this.banned.set(code, { ids: new Set(snapshot.banned?.ids), nets: new Set(snapshot.banned?.nets), pardoned: new Set(snapshot.banned?.pardoned) });
    this.kickedSecrets.set(code, new Map(Object.entries(snapshot.kickedSecrets || {})));
    this.lapsedSecrets.set(code, new Map(Object.entries(snapshot.lapsedSecrets || {})));
    this.recentProps.set(
      code,
      Array.isArray(snapshot.recentProps) ? snapshot.recentProps.map((p) => ({ ...p })) : []
    );
  }

  exportAllSnapshots(): StoredOnlineRoomSnapshot[] {
    const out: StoredOnlineRoomSnapshot[] = [];
    for (const code of this.rooms.keys()) {
      const snap = this.exportSnapshot(code);
      if (snap) out.push(snap);
    }
    return out;
  }

  /**
   * Cold-start restore. Nobody is connected after a restart, so humans start as disconnected
   * (grace timers then prune/transfer host as usual) and running phase clocks are shifted by the
   * downtime so overdue phases do not all fire at once. `savedAt` = when the snapshot was written.
   */
  importAllSnapshots(
    snapshots: StoredOnlineRoomSnapshot[],
    now = Date.now(),
    savedAt?: number,
    options?: { preservePhaseClocks?: boolean }
  ): number {
    let loaded = 0;
    if (!Array.isArray(snapshots)) return 0;
    const downtime = savedAt && now > savedAt ? now - savedAt : 0;
    for (const snap of snapshots) {
      if (!snap?.room?.code) continue;
      if (now - (snap.room.updatedAt || 0) > IDLE_ROOM_TTL_MS) continue;
      this.importSnapshot(snap);
      const code = normalizeRoomCode(snap.room.code);
      const room = this.rooms.get(code)!;
      // no bot call survives a restart: a seat left marked as writing would hold up its answer, and an early close
      const minds = this.matchStates.get(code)?.botMinds;
      if (minds?.table) tableReload(minds.table);
      if (minds) dropLostCalls(minds);
      // a night step that was asked and never answered is asked again
      const live = this.matchStates.get(code);
      if (live && live.botAiNightDone !== live.botAiNightKey) delete live.botAiNightKey;
      const hadConnectedHuman = room.participants.some((p) => !p.isBot && p.connected !== false);
      for (const p of room.participants) {
        if (p.isBot) continue;
        // Preserve an existing disconnectedAt so hibernation wakes do not reset grace timers.
        const wasDisconnected = p.connected === false && typeof p.disconnectedAt === 'number';
        p.connected = false;
        if (!wasDisconnected) p.disconnectedAt = now;
      }
      const host = room.participants.find((p) => p.id === room.hostId);
      // On a hibernation wake only a host who was already gone needs the pending transfer back.
      if (room.status !== 'waiting' && !host) {
        this.pendingHostTransfers.set(code, { disconnectedHostId: room.hostId, transferAt: now });
      } else if (room.status !== 'waiting' && host && !host.isBot && (!options?.preservePhaseClocks || (host.disconnectedAt ?? now) < now)) {
        this.pendingHostTransfers.set(code, {
          disconnectedHostId: host.id,
          transferAt: (host.disconnectedAt ?? now) + this.hostDisconnectGraceMs,
        });
      }
      const match = this.matchStates.get(code);
      if (match && !options?.preservePhaseClocks && hadConnectedHuman && downtime > 0 && match.phase !== 'game_over') {
        match.phaseStartedAt += downtime;
        match.phaseEndsAt += downtime;
        // Everything scheduled inside the phase moves with it, or all bots would vote on the first tick.
        if (match.dayVotingBaseEndsAt) match.dayVotingBaseEndsAt += downtime;
        if (match.gate?.hushUntil) match.gate.hushUntil += downtime;
        if (match.voteTalkAt) match.voteTalkAt += downtime;
        for (const slot of match.botVotePlan ?? []) {
          slot.at += downtime;
          slot.askAt += downtime;
        }
      }
      this.reopenIfOver(room, now); // saved by a server that kept a finished room closed
      // ...or with the crown on somebody who had already gone, whatever the room was doing.
      if (this.crownIfVacant(room, now)) this.touchRoom(room, now);
      loaded += 1;
    }
    return loaded;
  }

  /** Re-attaches a WebSocket that survived Durable Object hibernation without bumping room version. */
  markParticipantConnected(rawCode: string, userId: string, viaHttp = false): void {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const p = room?.participants.find((x) => !x.isBot && x.id === userId);
    if (!room || !p) return;
    // Not for a socket surviving hibernation: the restore had marked everybody gone, nothing really changed.
    if (viaHttp && p.connected === false) this.keepFace(room);
    p.connected = true;
    delete p.disconnectedAt;
    if (!viaHttp) delete p.httpSeenAt;
    if (room.hostId === userId) {
      this.pendingHostTransfers.delete(code);
    }
  }

  /** A running night. Somebody dropping out or coming back now must not be heard of until morning. */
  isHushed(rawCode: string): boolean {
    const match = this.matchStates.get(normalizeRoomCode(rawCode));
    return match?.phase === 'night' && !match.gate;
  }

  /** Before the first such change of a night, keep the room as the others last saw it. */
  private keepFace(room: RealtimeRoomState): void {
    const match = this.matchStates.get(room.code);
    if (!match || match.face || !this.isHushed(room.code)) return;
    match.face = { hostId: room.hostId, participants: room.participants.map((p) => ({ ...p })) };
  }

  /** When a dropped host's crown may move: never before a night drop may be told (see outShownAt). */
  private hostTransferAt(
    room: RealtimeRoomState,
    pending: { disconnectedHostId: string; transferAt: number }
  ): number {
    const match = this.matchStates.get(room.code);
    const host = room.participants.find((p) => p.id === pending.disconnectedHostId);
    if (match && host?.connected === false && unseenDrop(match, host.id, host.disconnectedAt)) {
      return Math.max(pending.transferAt, outShownAt(match, host.disconnectedAt));
    }
    return pending.transferAt;
  }

  /** A hushed change moves no version (HTTP pollers would see it move); the bots still hear of it. */
  private touchUnlessHushed(room: RealtimeRoomState, now: number): void {
    if (this.isHushed(room.code)) this.botAi?.poke(room.code);
    else this.touchRoom(room, now);
  }

  getOpenRoomSummary(rawCode: string): OpenRoomSummary | null {
    const room = this.rooms.get(normalizeRoomCode(rawCode));
    if (!room) return null;
    // No summary for a private room: that is what keeps it off the list, the Hub directory and friends' screens.
    if (room.isPrivate) return null;
    const humans = room.participants.filter((p) => !p.isBot);
    if (humans.length === 0) return null;
    const connectedHumanCount = humans.filter((p) => p.connected !== false).length;
    const host = room.participants.find((p) => p.id === room.hostId) || humans[0];
    return {
      code: room.code,
      hostName: host?.name || 'Host',
      playerCount: room.participants.length,
      humanCount: humans.length,
      connectedHumanCount,
      villageSize: room.villageSize,
      status: room.status,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  }

  /** Earliest timestamp across all rooms when tickRoom() will have work due, or null if no rooms exist. */
  getNextTickAt(now = Date.now()): number | null {
    let earliest: number | null = null;
    const consider = (t: number) => {
      if (earliest === null || t < earliest) earliest = t;
    };
    for (const [code, room] of this.rooms.entries()) {
      consider(room.updatedAt + IDLE_ROOM_TTL_MS);
      for (const p of room.participants) {
        if (p.connected !== false && p.httpSeenAt !== undefined) consider(p.httpSeenAt + HTTP_ABSENT_MS);
      }
      // While nobody is connected the seats wait with the room (emptyLobbyTtlMs below).
      if (room.status === 'waiting' && room.participants.some((p) => !p.isBot && p.connected !== false)) {
        for (const p of room.participants) {
          if (!p.isBot && p.connected === false && typeof p.disconnectedAt === 'number') {
            consider(p.disconnectedAt + this.participantDisconnectGraceMs);
          }
        }
      }
      const pendingHost = this.pendingHostTransfers.get(code);
      if (pendingHost && !this.isHushed(code)) consider(this.hostTransferAt(room, pendingHost));
      // A dropped player is named after OUT_SHOWN_MS (measured from dawn if they dropped at night) and covered after STAND_IN_MS.
      const running = this.matchStates.get(code);
      if (room.status === 'in_match' && running && running.phase !== 'game_over') {
        for (const p of room.participants) {
          if (p.isBot || p.disconnectedAt === undefined) continue;
          const outAt = outShownAt(running, p.disconnectedAt);
          for (const t of [outAt, p.disconnectedAt + STAND_IN_MS]) if (t > now) consider(t);
        }
      }

      const humans = room.participants.filter((p) => !p.isBot);
      if (
        room.status === 'waiting' &&
        humans.some((p) => p.id !== room.hostId && p.connected !== false)
      ) {
        consider((room.hostLastActiveAt ?? room.updatedAt) + this.hostAfkTransferMs);
        const host = humans.find((p) => p.id === room.hostId);
        if (host?.connected === false && typeof host.disconnectedAt === 'number') consider(host.disconnectedAt + this.lobbyHostGraceMs);
      }
      if (humans.length === 0) {
        consider(now);
      } else if (humans.every((p) => p.connected === false && typeof p.disconnectedAt === 'number')) {
        const latestDisconnect = Math.max(...humans.map((p) => p.disconnectedAt!));
        consider(latestDisconnect + (room.status === 'waiting' ? this.emptyLobbyTtlMs : this.emptyMatchGraceMs));
      }

      const match = this.matchStates.get(code);
      if (match && match.phase !== 'game_over' && match.phase !== 'lobby') {
        if (match.gate) {
          consider(gateOpenAt(match, this.createBridge(room)));
        } else if (match.phase === 'day_discussion' && talkIsDone(match, this.createBridge(room))) {
          consider(now);
        } else if (match.phase === 'day_voting') {
          consider(
            nextVotingEventAt(match, {
              isPlayerConnected: (uid) => room.participants.find((rp) => rp.id === uid)?.connected !== false,
              disconnectedAt: (uid) => room.participants.find((rp) => rp.id === uid)?.disconnectedAt,
              aiBusy: () => Boolean(this.botAi?.busy(code)),
            })
          );
        } else {
          consider(match.phaseEndsAt);
        }
      }
    }
    return earliest;
  }

  listOpenRooms(): OpenRoomSummary[] {
    const summaries: OpenRoomSummary[] = [];
    for (const code of this.rooms.keys()) {
      const s = this.getOpenRoomSummary(code);
      // Public list: only joinable lobbies; running matches stay hidden.
      if (s && s.status === 'waiting') summaries.push(s);
    }
    return mergeOpenRoomSummaries(summaries);
  }

  createOrJoinRoom(
    rawCode: string,
    user: { id: string; name: string; avatar: string; elo: number; lang?: Language },
    options?: {
      villageSize?: number;
      mapBiome?: unknown;
      timerConfig?: Partial<RealtimeTimerConfig>;
      createIfMissing?: boolean;
      avatarConfig?: unknown;
      lang?: Language;
      now?: number;
      /** The caller's network key (loginLimits netKey). */
      net?: string;
    }
  ): { ok: true; room: RealtimeRoomState; created: boolean; hushed?: boolean } | { ok: false; error: string } {
    // The seat's rating comes from the client and is only shown: keep it believable (0 falls back to 1500 below).
    user = { ...user, elo: Math.max(0, Math.min(4000, Number(user.elo) || 0)) };
    const code = normalizeRoomCode(rawCode);
    if (code.length < 3) {
      return { ok: false, error: 'Mã phòng không hợp lệ (tối thiểu 3 ký tự).' };
    }

    const now = options?.now ?? Date.now();
    const resolvedLang: Language =
      options?.lang === 'en' || user.lang === 'en' ? 'en' : 'vi';
    const cleanAvatar = sanitizeAvatarConfig(options?.avatarConfig);
    const existing = this.rooms.get(code);
    // Only ever compared, so only its hash is kept.
    const net = options?.net && options.net !== 'unknown' ? netEntry(options.net) : undefined;
    const noteNet = () => {
      if (net) this.seatNets.set(code, (this.seatNets.get(code) ?? new Map<string, string>()).set(user.id, net));
    };
    // An empty lobby coming back to life: whoever is still away gets the full limits again, counted
    // from now, or the friend arriving first would take the host's chair on the spot.
    // Joins only: a Durable Object re-attaching its sockets after hibernation must not reset the clocks.
    if (existing?.status === 'waiting' && !existing.participants.some((p) => !p.isBot && p.connected !== false)) {
      for (const p of existing.participants) if (p.disconnectedAt !== undefined) p.disconnectedAt = now;
      existing.hostLastActiveAt = now;
    }

    if (!existing) {
      if (options?.createIfMissing === false) {
        return { ok: false, error: `Không tìm thấy phòng ${code}. Phòng có thể đã đóng, hoặc mã chưa đúng.` };
      }
      const villageSize = Math.round(clampSetting(options?.villageSize, 4, 20, 8));
      const timerConfig: RealtimeTimerConfig = {
        nightActionSec: clampSetting(options?.timerConfig?.nightActionSec, 15, 180, DEFAULT_TIMER.nightActionSec),
        dayDiscussSec: clampSetting(options?.timerConfig?.dayDiscussSec, 20, 600, DEFAULT_TIMER.dayDiscussSec),
        dayVoteSec: clampSetting(options?.timerConfig?.dayVoteSec, 15, 300, DEFAULT_TIMER.dayVoteSec),
      };
      const newRoom: RealtimeRoomState = {
        code,
        hostId: user.id,
        villageSize,
        timerConfig,
        mapBiome: isValidMapBiome(options?.mapBiome) ? options.mapBiome : 'san_dinh',
        status: 'waiting',
        participants: [
          {
            id: user.id,
            name: safeName(user.name.slice(0, 40)),
            avatar: faceOf(user.avatar),
            isHost: true,
            isBot: false,
            elo: Number(user.elo) || 1500,
            joinedAt: now,
            connected: true,
            lang: resolvedLang,
            ...(cleanAvatar ? { hat: cleanAvatar.hat, cloakColor: cleanAvatar.cloakColor } : {}),
          },
        ],
        chatMessages: [],
        votes: {},
        version: 1,
        hostLastActiveAt: now,
        createdAt: now,
        updatedAt: now,
      };
      this.pruneRooms(now);
      this.rooms.set(code, newRoom);
      noteNet();
      return { ok: true, room: this.cloneRoom(newRoom), created: true };
    }

    // Idempotent reconnect/update for an already-present participant
    const alreadyIdx = existing.participants.findIndex((p) => p.id === user.id);
    // Bot ids are public in room:state; never let a client reconnect as a bot (would leak its role).
    if (alreadyIdx !== -1 && existing.participants[alreadyIdx].isBot) {
      return { ok: false, error: 'Mã người chơi không hợp lệ.' };
    }
    if (alreadyIdx !== -1) {
      const seat = existing.participants[alreadyIdx];
      const wanted = safeName(user.name.slice(0, 40));
      const prior = { ...seat, ...this.nextProfiles.get(code)?.get(user.id) };
      const held = prior.name;
      // Coming back under the same name keeps what the seat was given for it: a number, or a name drawn in its
      // place, even after whoever had the one asked for has gone.
      const keeps = held !== wanted && (nameKey(prior.askedName ?? '') === nameKey(wanted) || nameKey(held.replace(/ \d+$/, '')) === nameKey(wanted));
      // Asking for the very name the seat holds changes nothing, however much it reads like somebody else's.
      const name = keeps || held === wanted ? held : numbered(wanted, this.takenNames(existing, user.id));
      const profile: Partial<RealtimeParticipant> = {
        name,
        // '' and not undefined: a pending profile goes through JSON, which drops the key and leaves the old one on the seat.
        askedName: name === wanted ? '' : wanted,
        avatar: user.avatar ? faceOf(user.avatar) : seat.avatar,
        elo: Number(user.elo) || seat.elo,
        ...(cleanAvatar ? { hat: cleanAvatar.hat, cloakColor: cleanAvatar.cloakColor } : {}),
      };
      // While a match runs the table keeps the names and looks it started with: a dead player could otherwise put
      // words in front of the living, in a name the Game Master reads out.
      const waiting = this.nextProfiles.get(code) ?? new Map<string, Partial<RealtimeParticipant>>();
      const running = this.isActiveMatchInProgress(code, existing);
      if (running) this.nextProfiles.set(code, waiting.set(user.id, profile));
      else waiting.delete(user.id);
      this.keepFace(existing);
      existing.participants[alreadyIdx] = {
        ...seat,
        ...(running ? {} : profile),
        connected: true,
        disconnectedAt: undefined,
        httpSeenAt: undefined,
        lang: options?.lang || user.lang ? resolvedLang : seat.lang || 'vi',
      };
      const pending = this.pendingHostTransfers.get(code);
      if (pending && pending.disconnectedHostId === user.id) {
        this.pendingHostTransfers.delete(code);
      }
      noteNet();
      this.settleOuts(existing, now); // a covered seat goes back to its owner at once
      const hushed = this.isHushed(code);
      this.touchUnlessHushed(existing, now);
      return { ok: true, room: this.cloneRoom(existing), created: false, ...(hushed ? { hushed } : {}) };
    }

    if (existing.status === 'in_match') {
      return {
        ok: false,
        error: `Phòng ${code} đã bắt đầu ván đấu rồi. Hãy chọn phòng đang chờ khác.`,
      };
    }

    const refused = this.seatRefusal(existing, user.id, net);
    if (refused) return { ok: false, error: refused };

    // If room is full of bots, evict one bot to make space for a real human joining!
    if (existing.participants.length >= existing.villageSize) {
      const botIdx = existing.participants.findIndex((p) => p.isBot);
      if (botIdx !== -1) {
        existing.participants.splice(botIdx, 1);
      } else {
        return { ok: false, error: `Phòng ${code} đã đủ ${existing.villageSize} người chơi.` };
      }
    }

    const asked = safeName(user.name.slice(0, 40));
    const given = numbered(asked, this.takenNames(existing));
    existing.participants.push({
      id: user.id,
      name: given,
      ...(given === asked ? {} : { askedName: asked }),
      avatar: faceOf(user.avatar),
      isHost: false,
      isBot: false,
      elo: Number(user.elo) || 1500,
      joinedAt: now,
      connected: true,
      lang: resolvedLang,
      ...(cleanAvatar ? { hat: cleanAvatar.hat, cloakColor: cleanAvatar.cloakColor } : {}),
    });
    this.kickedSecrets.get(code)?.delete(user.id);
    this.lapsedSecrets.get(code)?.delete(user.id);
    noteNet();
    this.touchRoom(existing, now);
    return { ok: true, room: this.cloneRoom(existing), created: false };
  }

  /** Name keys in use here, names waiting for the next match included. */
  private takenNames(room: RealtimeRoomState, exceptId?: string): Set<string> {
    const pending = this.nextProfiles.get(room.code);
    return new Set(
      room.participants
        .filter((p) => p.id !== exceptId)
        .flatMap((p) => [p.name, pending?.get(p.id)?.name ?? p.name])
        .map(nameKey)
    );
  }

  /** Why this person may not take a new seat here, or null. */
  private seatRefusal(room: RealtimeRoomState, userId: string, net: string | undefined): string | null {
    const ban = this.banned.get(room.code);
    if (ban?.ids.has(userId)) return `Chủ phòng đã mời bạn ra khỏi phòng ${room.code}.`;
    // A network is shared (4G, a café): it holds guests only, and this one may never have been in.
    if (net && !userId.startsWith('acc_') && ban?.nets.has(net) && !ban.pardoned.has(userId)) return `Phòng ${room.code} không nhận khách từ mạng này. Đăng nhập tài khoản để vào.`;
    const nets = this.seatNets.get(room.code);
    if (net && !userId.startsWith('acc_') && net !== nets?.get(room.hostId)) {
      const guests = room.participants.filter((p) => !p.isBot && !p.id.startsWith('acc_') && nets?.get(p.id) === net).length;
      if (guests >= MAX_GUEST_SEATS_PER_NET) return `Phòng ${room.code} đã đủ ${MAX_GUEST_SEATS_PER_NET} khách từ cùng một mạng.`;
    }
    return null;
  }

  leaveRoom(
    rawCode: string,
    userId: string,
    options?: { isDisconnect?: boolean; now?: number }
  ): {
    room: RealtimeRoomState | null;
    deleted: boolean;
    closedReason?: string;
    hostChanged?: HostChangeInfo;
    /** Nobody else is to be told now. */
    hushed?: boolean;
  } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { room: null, deleted: false };
    const now = options?.now ?? Date.now();
    const hushed = this.isHushed(code);
    this.keepFace(room);

    if (options?.isDisconnect) {
      const participant = room.participants.find((p) => p.id === userId);
      if (participant) {
        participant.connected = false;
        participant.disconnectedAt = now;
      }
      if (room.hostId === userId && room.status !== 'waiting') {
        this.pendingHostTransfers.set(code, {
          disconnectedHostId: userId,
          transferAt: now + this.hostDisconnectGraceMs,
        });
      }
      // Grace timers handle host transfer & abandoned room cancellation so brief reloads never kick players.
      this.touchUnlessHushed(room, now);
      return { room: this.cloneRoom(room), deleted: false, ...(hushed ? { hushed } : {}) };
    }

    const leavingParticipant = room.participants.find((p) => p.id === userId);
    const previousHostName = leavingParticipant?.name || 'Chủ phòng';
    const wasHost = room.hostId === userId;

    room.participants = room.participants.filter((p) => p.id !== userId);
    if (room.status === 'waiting') delete room.votes[userId];
    this.playerSecrets.get(code)?.delete(userId);
    this.nextProfiles.get(code)?.delete(userId);
    this.playerPoses.get(code)?.delete(userId);
    const remainingHumans = room.participants.filter((p) => !p.isBot);

    if (remainingHumans.length === 0) {
      this.deleteRoomInternal(code);
      return {
        room: null,
        deleted: true,
        closedReason: 'Phòng đã bị hủy vì tất cả người chơi đã rời đi.',
      };
    }

    let hostChanged: HostChangeInfo | undefined;
    if (hushed) {
      // The crown (and its chat line) moves in the morning.
      if (wasHost) this.pendingHostTransfers.set(code, { disconnectedHostId: userId, transferAt: now });
    } else if (wasHost || !room.participants.some((p) => p.id === room.hostId)) {
      this.pendingHostTransfers.delete(code);
      const promoted = this.promoteNextHost(room, userId, previousHostName, 'left', now);
      if (promoted) {
        hostChanged = promoted;
      }
    }

    // Gone for good from a running match: the server plays the seat from now on (a dead seat needs nobody).
    const match = this.matchStates.get(code);
    if (match && room.status === 'in_match' && match.phase !== 'game_over') {
      const bridge = this.createBridge(room);
      standInFor(match, bridge, userId, 'left', now);
      publishOuts(match, bridge, now);
    }
    this.touchUnlessHushed(room, now);
    return { room: this.cloneRoom(room), deleted: false, hostChanged, ...(hushed ? { hushed } : {}) };
  }

  /** Bring who-is-out up to date after somebody came or went between ticks. */
  private settleOuts(room: RealtimeRoomState, now: number): void {
    const match = this.matchStates.get(room.code);
    if (!match || room.status !== 'in_match' || match.phase === 'game_over') return;
    const bridge = this.createBridge(room);
    syncStandIns(match, bridge, now);
    publishOuts(match, bridge, now);
  }

  /** Was this rejoin's seat taken back for being away too long? */
  lostLobbySeat(rawCode: string, userId: string, secret?: string): boolean {
    const expected = this.lapsedSecrets.get(normalizeRoomCode(rawCode))?.get(userId);
    return Boolean(expected) && safeSecretEqual(expected!, secret);
  }

  /** The host asks somebody back by hand: the ban lifts for that one person, their network stays closed to others. */
  pardon(rawCode: string, requesterId: string, targetId: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const ban = this.banned.get(code);
    if (!ban || this.rooms.get(code)?.hostId !== requesterId) return false;
    ban.ids.delete(targetId);
    ban.pardoned.add(targetId);
    return true;
  }

  kickParticipant(
    rawCode: string,
    requesterId: string,
    targetId: string
  ): { ok: true; room: RealtimeRoomState; kickedId: string } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== requesterId) {
      return { ok: false, error: 'Chỉ Chủ phòng mới có quyền mời người chơi ra khỏi phòng.' };
    }
    if (room.status === 'in_match') {
      return { ok: false, error: 'Không thể mời người chơi ra khi ván đấu đang diễn ra.' };
    }
    if (targetId === requesterId) {
      return { ok: false, error: 'Chủ phòng không thể tự kick chính mình.' };
    }
    const target = room.participants.find((p) => p.id === targetId);
    if (!target) return { ok: false, error: 'Người chơi không còn trong phòng.' };
    // A seat whose link dropped is only cleared: hosts tidy up a friend who fell out and will be back.
    if (!target.isBot && target.connected !== false) {
      const ban = this.banned.get(code) ?? { ids: new Set<string>(), nets: new Set<string>(), pardoned: new Set<string>() };
      ban.ids.add(targetId);
      ban.pardoned.delete(targetId);
      const nets = this.seatNets.get(code);
      const net = nets?.get(targetId);
      const hostNet = nets?.get(requesterId);
      // With anybody else still seated from it (the host included: same Wi-Fi) only the id is kept, or a whole house or
      // café would be shut out over one seat.
      // A dropped seat does not count, or a second tab closed just before would spare the network.
      const shared = room.participants.some((p) => p.id !== targetId && !p.isBot && p.connected !== false && nets?.get(p.id) === net);
      if (net && hostNet && !shared) ban.nets.add(net);
      this.banned.set(code, ban);
    }

    const oldSecret = this.playerSecrets.get(code)?.get(targetId);
    if (oldSecret) {
      let kickedMap = this.kickedSecrets.get(code);
      if (!kickedMap) {
        kickedMap = new Map<string, string>();
        this.kickedSecrets.set(code, kickedMap);
      }
      kickedMap.set(targetId, oldSecret);
      this.playerSecrets.get(code)?.delete(targetId);
    }

    room.participants = room.participants.filter((p) => p.id !== targetId);
    delete room.votes[targetId];
    this.playerPoses.get(code)?.delete(targetId);
    this.touchRoom(room);
    return { ok: true, room: this.cloneRoom(room), kickedId: targetId };
  }

  private isActiveMatchInProgress(code: string, room: RealtimeRoomState): boolean {
    const match = this.matchStates.get(code);
    return room.status === 'in_match' && Boolean(match && match.phase !== 'game_over');
  }

  addBot(
    rawCode: string,
    requesterId: string
  ): { ok: true; room: RealtimeRoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== requesterId) {
      return { ok: false, error: 'Chỉ Chủ phòng mới có thể thêm AI Bot.' };
    }
    if (this.isActiveMatchInProgress(code, room)) {
      return {
        ok: false,
        error: 'Không thể thay đổi hoặc bắt đầu lại khi ván đấu đang diễn ra.',
      };
    }
    if (room.participants.length >= room.villageSize) {
      return { ok: false, error: 'Phòng đã đủ chỗ.' };
    }

    const pick = freeBotName(this.takenNames(room));

    room.participants.push({
      // the seat count keeps two bots of one fill apart: same millisecond, and four random letters do collide
      id: `bot_lobby_${Date.now().toString(36)}_${room.participants.length}_${Math.random().toString(36).slice(2, 6)}`,
      name: pick.name,
      avatar: pick.avatar,
      isHost: false,
      isBot: true,
      elo: pick.elo,
      joinedAt: Date.now(),
      connected: true,
    });
    this.touchRoom(room);
    return { ok: true, room: this.cloneRoom(room) };
  }

  fillBots(
    rawCode: string,
    requesterId: string
  ): { ok: true; room: RealtimeRoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== requesterId) {
      return { ok: false, error: 'Chỉ Chủ phòng mới có thể thêm AI Bot.' };
    }
    if (this.isActiveMatchInProgress(code, room)) {
      return {
        ok: false,
        error: 'Không thể thay đổi hoặc bắt đầu lại khi ván đấu đang diễn ra.',
      };
    }
    while (room.participants.length < room.villageSize) {
      const res = this.addBot(code, requesterId);
      if (!res.ok) break;
    }
    return { ok: true, room: this.cloneRoom(room) };
  }

  updateConfig(
    rawCode: string,
    requesterId: string,
    config: { villageSize?: number; timerConfig?: Partial<RealtimeTimerConfig>; rolePool?: unknown; mapBiome?: unknown; isPrivate?: unknown }
  ): { ok: true; room: RealtimeRoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== requesterId) {
      return { ok: false, error: 'Chỉ Chủ phòng mới có thể đổi cấu hình phòng.' };
    }
    if (this.isActiveMatchInProgress(code, room)) {
      return {
        ok: false,
        error: 'Không thể thay đổi hoặc bắt đầu lại khi ván đấu đang diễn ra.',
      };
    }
    if (typeof config.isPrivate === 'boolean') {
      if (room.status !== 'waiting') return { ok: false, error: 'Chỉ đổi được phòng riêng khi đang chờ.' };
      room.isPrivate = config.isPrivate || undefined;
    }
    if (isValidMapBiome(config.mapBiome)) room.mapBiome = config.mapBiome;
    if ('rolePool' in config) room.rolePool = sanitizeRolePool(config.rolePool);
    if (Number.isFinite(config.villageSize)) {
      const humanCount = room.participants.filter((p) => !p.isBot).length;
      const minAllowed = Math.max(4, humanCount);
      room.villageSize = Math.max(minAllowed, Math.min(20, Math.round(config.villageSize!)));
      while (room.participants.length > room.villageSize) {
        let botIdx = -1;
        for (let i = room.participants.length - 1; i >= 0; i--) {
          if (room.participants[i].isBot) {
            botIdx = i;
            break;
          }
        }
        if (botIdx !== -1) {
          room.participants.splice(botIdx, 1);
        } else {
          break;
        }
      }
    }
    if (config.timerConfig) {
      room.timerConfig = {
        nightActionSec: clampSetting(config.timerConfig.nightActionSec, 15, 180, room.timerConfig.nightActionSec),
        dayDiscussSec: clampSetting(config.timerConfig.dayDiscussSec, 20, 600, room.timerConfig.dayDiscussSec),
        dayVoteSec: clampSetting(config.timerConfig.dayVoteSec, 15, 300, room.timerConfig.dayVoteSec),
      };
    }
    this.touchRoom(room);
    return { ok: true, room: this.cloneRoom(room) };
  }

  startMatch(
    rawCode: string,
    requesterId: string,
    options?: { now?: number; customRoles?: Record<string, RoleId>; net?: string }
  ): { ok: true; room: RealtimeRoomState; matchState: OnlineMatchState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== requesterId) {
      return { ok: false, error: 'Chỉ Chủ phòng mới có thể bắt đầu ván đấu.' };
    }
    if (this.isActiveMatchInProgress(code, room)) {
      return {
        ok: false,
        error: 'Không thể thay đổi hoặc bắt đầu lại khi ván đấu đang diễn ra.',
      };
    }
    if (room.participants.length < 4) {
      return {
        ok: false,
        error: `Cần tối thiểu 4 người chơi (hoặc thêm Bot) để bắt đầu. Hiện có ${room.participants.length} người.`,
      };
    }

    const now = options?.now ?? Date.now();
    for (const p of room.participants) Object.assign(p, this.nextProfiles.get(code)?.get(p.id));
    this.nextProfiles.delete(code);
    const prevMatchId = this.matchStates.get(code)?.matchId ?? 0;
    const bridge = this.createBridge(room);
    const { matchState, matchRoles } = createOnlineMatchState(room.participants, bridge, {
      matchId: prevMatchId + 1,
      now,
      customRoles: options?.customRoles,
      rolePool: room.rolePool,
    });
    // A rematch replaces the match, not the rating writes it still owes.
    const owed = this.matchStates.get(code)?.owedRatings;
    if (owed?.length) matchState.owedRatings = owed;

    // Counted once, at the start (a seat with no known network counts as its own): ratings need different networks.
    const nets = this.seatNets.get(code);
    matchState.humanNetworks = new Set(matchState.players.filter((p) => !p.isBot).map((p) => nets?.get(p.id) ?? p.id)).size;

    // The time keeps the key apart from an earlier room of the same code, whose matches were counted under it today.
    matchState.aiRef = { key: `${code}:${matchState.matchId}:${now.toString(36)}`, ...(options?.net ? { net: options.net } : {}) };
    room.status = 'in_match';
    delete room.reviewing; // everybody still seated is dealt in, back in the lobby or not
    room.matchRoles = matchRoles;
    room.votes = {};
    // A new match starts with an empty log: old public/ghost chat and Dawn/Dusk lines must not carry over (same as restartMatch).
    room.chatMessages = [];
    this.playerPoses.delete(code);
    this.matchStates.set(code, matchState);
    this.touchRoom(room, now);

    return { ok: true, room: this.cloneRoom(room), matchState };
  }

  restartMatch(
    rawCode: string,
    requesterId: string,
    options?: { now?: number; customRoles?: Record<string, RoleId>; net?: string }
  ): { ok: true; room: RealtimeRoomState; matchState: OnlineMatchState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (room.hostId !== requesterId) {
      return { ok: false, error: 'Chỉ Chủ phòng mới có thể bắt đầu ván mới.' };
    }
    const existingMatch = this.matchStates.get(code);
    if (existingMatch && existingMatch.phase !== 'game_over') {
      return { ok: false, error: 'Ván đấu hiện tại chưa kết thúc.' };
    }
    const now = options?.now ?? Date.now();
    const prevChat = room.chatMessages;
    room.chatMessages = [];
    const started = this.startMatch(code, requesterId, {
      now,
      customRoles: options?.customRoles,
      net: options?.net,
    });
    if (!started.ok) {
      room.chatMessages = prevChat; // failed start must not wipe the lobby chat
      return started;
    }
    const liveRoom = this.rooms.get(code)!;
    this.createBridge(liveRoom).appendChat({
      id: `sys_rematch_${started.matchState.matchId}`,
      senderId: 'sys',
      senderName: 'Quản Trò',
      text: `🔄 Ván đấu mới (#${started.matchState.matchId}) đã bắt đầu! Vai trò đã được xáo lại hoàn toàn.`,
      textEn: `🔄 New match (#${started.matchState.matchId}) started! Roles have been fully reshuffled.`,
      timestamp: now,
      isSystem: true,
      isGhost: false,
    });
    this.touchRoom(liveRoom, now);
    return { ok: true, room: this.cloneRoom(liveRoom), matchState: started.matchState };
  }

  submitNightAction(
    rawCode: string,
    userId: string,
    action: OnlineNightActionPayload,
    now: number = Date.now()
  ): { ok: true; room: RealtimeRoomState; eloUpdates?: EloUpdateEntry[] } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const match = this.matchStates.get(code);
    if (!room || !match) return { ok: false, error: 'Phòng chưa vào ván đấu.' };

    const prevPhase = match.phase;
    const prevStep = match.nightStepIndex;
    const res = applyOnlineNightAction(match, this.createBridge(room), userId, action, now);
    if (!res.ok) return res;

    if (match.phase !== prevPhase || match.nightStepIndex !== prevStep) {
      this.touchRoom(room, now);
    }
    return { ok: true, room: this.cloneRoom(room), eloUpdates: res.eloUpdates };
  }

  submitDayReady(
    rawCode: string,
    userId: string,
    ready: boolean,
    now: number = Date.now()
  ): { ok: true; room: RealtimeRoomState; transitioned: boolean } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const match = this.matchStates.get(code);
    if (!room || !match) return { ok: false, error: 'Phòng chưa vào ván đấu.' };

    this.markHere(code, userId);
    const res = applyOnlineDayReady(match, this.createBridge(room), userId, ready, now);
    if (!res.ok) return res;

    this.touchRoom(room, now);
    return { ok: true, room: this.cloneRoom(room), transitioned: res.transitioned };
  }

  submitGateReady(
    rawCode: string,
    userId: string,
    gate: string,
    round: number,
    now: number = Date.now()
  ): { ok: true; room: RealtimeRoomState; changed: boolean; opened: boolean; hushed?: boolean } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const match = this.matchStates.get(code);
    if (!room || !match) return { ok: false, error: 'Phòng chưa vào ván đấu.' };

    this.markHere(code, userId);
    const res = applyOnlineGateReady(match, this.createBridge(room), userId, gate, round, now);
    // A press during the hush moves nothing anybody else can see, not even the room version.
    if (res.changed && !res.hushed) this.touchRoom(room, now);
    return { ok: true, room: this.cloneRoom(room), ...res };
  }

  advancePhase(
    rawCode: string,
    requesterId: string,
    now: number = Date.now(),
    expectedStepIndex?: number
  ): { ok: true; room: RealtimeRoomState; eloUpdates?: EloUpdateEntry[] } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const match = this.matchStates.get(code);
    if (!room || !match) return { ok: false, error: 'Phòng chưa vào ván đấu.' };

    this.markHere(code, requesterId);
    const res = applyHostAdvancePhase(
      match,
      this.createBridge(room),
      requesterId,
      now,
      expectedStepIndex
    );
    if (!res.ok) return res;

    this.touchRoom(room, now);
    return { ok: true, room: this.cloneRoom(room), eloUpdates: res.eloUpdates };
  }

  tickRoom(
    rawCode: string,
    now: number = Date.now()
  ): {
    changed: boolean;
    room: RealtimeRoomState | null;
    deleted?: boolean;
    closedReason?: string;
    hostChanged?: HostChangeInfo;
    eloUpdates?: EloUpdateEntry[];
    /** Save, but tell nobody (see isHushed). */
    quiet?: boolean;
  } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      this.pendingHostTransfers.delete(code);
      return { changed: false, room: null };
    }

    // 1. Prune rooms that exceeded idle TTL
    if (now - room.updatedAt > IDLE_ROOM_TTL_MS) {
      this.deleteRoomInternal(code);
      return {
        changed: true,
        room: null,
        deleted: true,
        closedReason: 'Phòng đã hết thời gian chờ và tự động đóng.',
      };
    }

    let changed = false;
    let quiet = false; // worth saving, not worth telling anybody
    let hostChanged: HostChangeInfo | undefined;

    // An HTTP-only player has no socket to close: silence is how they leave.
    for (const p of [...room.participants]) {
      if (p.connected !== false && p.httpSeenAt !== undefined && now - p.httpSeenAt >= HTTP_ABSENT_MS) {
        this.leaveRoom(code, p.id, { isDisconnect: true, now });
        if (this.isHushed(code)) quiet = true;
        else changed = true;
      }
    }

    // 2. In waiting lobby, prune human participants who disconnected past grace window
    if (room.status === 'waiting' && room.participants.some((p) => !p.isBot && p.connected !== false)) {
      const staleIds = room.participants
        .filter(
          (p) =>
            !p.isBot &&
            p.connected === false &&
            typeof p.disconnectedAt === 'number' &&
            now - p.disconnectedAt >= this.participantDisconnectGraceMs
        )
        .map((p) => p.id);

      if (staleIds.length > 0) {
        const staleSet = new Set(staleIds);
        const hostWasStale = staleSet.has(room.hostId);
        const prevHostName =
          room.participants.find((p) => p.id === room.hostId)?.name || 'Chủ phòng';
        const prevHostId = room.hostId;

        room.participants = room.participants.filter((p) => !staleSet.has(p.id));
        for (const sid of staleIds) {
          delete room.votes[sid];
          const seatSecret = this.playerSecrets.get(code)?.get(sid);
          if (seatSecret) this.lapsedSecrets.set(code, (this.lapsedSecrets.get(code) ?? new Map()).set(sid, seatSecret));
          this.playerSecrets.get(code)?.delete(sid);
          this.playerPoses.get(code)?.delete(sid);
        }

        if (hostWasStale || !room.participants.some((p) => p.id === room.hostId)) {
          this.pendingHostTransfers.delete(code);
          const promoted = this.promoteNextHost(
            room,
            prevHostId,
            prevHostName,
            'disconnected',
            now
          );
          if (promoted) hostChanged = promoted;
        }
        this.touchRoom(room, now);
        changed = true;
      }
    }

    // A night drop is shown from outShownAt on (getSanitizedRoomForUser): send the room then, not at the next change.
    const day = this.matchStates.get(code);
    if (day && day.phase !== 'night' && day.phase !== 'game_over' && day.phase !== 'lobby' && room.participants.some((p) =>
      !p.isBot && p.disconnectedAt !== undefined && p.disconnectedAt < (day.dayStartedAt ?? 0) &&
      now >= outShownAt(day, p.disconnectedAt) && room.updatedAt < outShownAt(day, p.disconnectedAt))) {
      this.touchRoom(room, now);
      changed = true;
    }

    // 3. The holder left during a night: the crown moves now that it is day.
    const vacated = this.crownIfVacant(room, now);
    if (vacated) {
      hostChanged = vacated;
      this.touchRoom(room, now);
      changed = true;
    }

    // Pending host disconnect grace transfer
    const pendingHost = this.pendingHostTransfers.get(code);
    if (pendingHost && now >= this.hostTransferAt(room, pendingHost) && !this.isHushed(code)) {
      this.pendingHostTransfers.delete(code);
      const currentHost = room.participants.find((p) => p.id === room.hostId);
      if (
        room.status !== 'waiting' &&
        room.hostId === pendingHost.disconnectedHostId &&
        currentHost &&
        currentHost.connected === false
      ) {
        const nextConnectedHuman = room.participants
          .filter(
            (p) => !p.isBot && p.id !== pendingHost.disconnectedHostId && p.connected !== false
          )
          .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))[0];
        if (nextConnectedHuman) {
          const promoted = this.promoteNextHost(
            room,
            currentHost.id,
            currentHost.name,
            'disconnected',
            now
          );
          if (promoted) hostChanged = promoted;
          this.touchRoom(room, now);
          changed = true;
        }
      }
    }

    // 3b. A lobby host who is away (lobbyHostGraceMs) or AFK hands over to someone still connected
    if (room.status === 'waiting' && !hostChanged) {
      const afkHost = room.participants.find((p) => p.id === room.hostId);
      const othersConnected = room.participants.some(
        (p) => !p.isBot && p.id !== room.hostId && p.connected !== false
      );
      const away =
        afkHost?.connected === false && now - (afkHost.disconnectedAt ?? now) >= this.lobbyHostGraceMs;
      // No holder at all counts too, or the AFK time getNextTickAt asks for would stay in the past for ever.
      if (
        othersConnected &&
        (!afkHost || away || now - (room.hostLastActiveAt ?? room.updatedAt) >= this.hostAfkTransferMs)
      ) {
        const promoted = this.promoteNextHost(room, room.hostId, afkHost?.name ?? 'Chủ phòng', !afkHost ? 'left' : away ? 'disconnected' : 'afk', now);
        if (promoted) {
          hostChanged = promoted;
          this.touchRoom(room, now);
          changed = true;
        }
      }
    }

    // 4. Clean up abandoned waiting or in_match rooms where ZERO humans remain connected past grace window
    const humans = room.participants.filter((p) => !p.isBot);
    if (humans.length === 0) {
      this.deleteRoomInternal(code);
      return {
        changed: true,
        room: null,
        deleted: true,
        closedReason: 'Phòng đã bị hủy vì không còn người chơi nào.',
      };
    }
    const allHumansDisconnected = humans.every(
      (p) =>
        p.connected === false &&
        typeof p.disconnectedAt === 'number' &&
        now - p.disconnectedAt >= (room.status === 'waiting' ? this.emptyLobbyTtlMs : this.emptyMatchGraceMs)
    );
    if (allHumansDisconnected) {
      this.deleteRoomInternal(code);
      return {
        changed: true,
        room: null,
        deleted: true,
        closedReason:
          room.status === 'in_match'
            ? 'Ván đấu đã tự động hủy vì toàn bộ người chơi đã ngắt kết nối.'
            : 'Phòng đã bị hủy vì toàn bộ người chơi đã rời đi.',
      };
    }

    const match = this.matchStates.get(code);
    if (!match) {
      return { changed, room: this.cloneRoom(room), hostChanged };
    }

    const res = tickOnlineMatchIfDue(match, this.createBridge(room), now);
    if (res.changed) {
      this.touchRoom(room, now);
      changed = true;
    } else if (res.quiet) {
      this.botAi?.poke(code); // a seat was covered in the night
      quiet = true;
    }
    return {
      ...(quiet ? { quiet } : {}),
      changed,
      room: this.cloneRoom(room),
      hostChanged,
      eloUpdates: res.eloUpdates,
    };
  }

  postChat(
    rawCode: string,
    msg: RealtimeChatMessage
  ): { ok: true; message: RealtimeChatMessage } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    const text = cleanText(String(msg.text || '')).slice(0, 400).trim();
    if (!text) return { ok: false, error: 'Nội dung tin nhắn trống.' };

    const existing = room.chatMessages.find((m) => m.id === msg.id);
    const match = this.matchStates.get(code);
    this.markHere(code, msg.senderId);
    // A dead wolf knows every role: its pack-tagged line is re-routed to the Ghost channel, never into the pack channel.
    const deadWolfSender =
      Boolean(msg.isWolf) && !msg.isSystem && match && match.phase !== 'game_over' && match.players.some((p) => p.id === msg.senderId && !p.isAlive);
    const isGhostIn = Boolean(msg.isGhost) || Boolean(deadWolfSender);
    const isWolfIn = Boolean(msg.isWolf) && !msg.isSystem && !deadWolfSender;
    // Phase/ghost gates run before the dedupe replay so a re-sent id cannot bypass them.
    if (isWolfIn) {
      const sender = match && match.phase !== 'game_over' ? match.players.find((p) => p.id === msg.senderId) : undefined;
      if (!match || !sender || !canSeeWolfChat(sender) || !isInPack(match, sender)) {
        return { ok: false, error: 'Kênh Sói chỉ dành cho Sói còn sống trong bầy.' };
      }
    } else if (match && match.phase !== 'game_over' && !msg.isSystem) {
      const sender = match.players.find((p) => p.id === msg.senderId);
      if (sender && !sender.isAlive) {
        if (!isGhostIn) {
          return {
            ok: false,
            error: 'Bạn đã thành Hồn Ma — không thể gửi tin nhắn vào phòng chính!',
          };
        }
      } else if (sender && sender.isAlive && match.phase === 'night') {
        return {
          ok: false,
          error: 'Ban đêm người sống không thể chat công khai.',
        };
      }
    }
    if (existing) {
      return { ok: true, message: existing };
    }

    let isGhost = isGhostIn && !isWolfIn;
    if (match && match.phase !== 'game_over' && !msg.isSystem) {
      const sender = match.players.find((p) => p.id === msg.senderId);
      // Living players cannot post to Ghost realm
      if (sender && sender.isAlive) isGhost = false;
    }

    const baseSenderName =
      String(msg.senderName || 'Player')
        .replace(/^👻\s*/, '')
        .trim() || 'Player';
    const senderName = ((!msg.isSystem && isGhost ? '👻 ' : '') + baseSenderName).slice(0, 48);

    const safeMsg: RealtimeChatMessage = {
      id: String(msg.id || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
      senderId: String(msg.senderId || 'anon').slice(0, 64),
      senderName,
      text,
      timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
      isGhost,
      ...(isWolfIn ? { isWolf: true } : {}),
      isSystem: Boolean(msg.isSystem),
    };
    room.chatMessages.push(safeMsg);
    room.chatMessages = trimChat(room.chatMessages);
    // A living human arguing while the vote is open: bots may still be persuaded, so the vote must not close under them.
    if (match && match.phase === 'day_voting' && !safeMsg.isSystem && !safeMsg.isGhost && !safeMsg.isWolf && match.players.some((p) => p.id === safeMsg.senderId && !p.isBot && p.isAlive)) {
      noteVotingTalk(match, Date.now());
    }
    // A pack or ghost line in a running match leaves version/updatedAt alone: everybody sees those move.
    // Its readers get it pushed (WS) or by the state poll, which looks for such lines itself.
    if (match && match.phase !== 'game_over' && (safeMsg.isWolf || safeMsg.isGhost)) this.botAi?.hear(code);
    else this.touchRoom(room);
    return { ok: true, message: safeMsg };
  }

  recordProp(
    rawCode: string,
    event: RealtimePropEvent
  ): { ok: true; event: RealtimePropEvent } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };

    const match = this.matchStates.get(code);
    this.markHere(code, event.fromPlayerId);
    if (room.status === 'in_match' && match && match.phase !== 'game_over') {
      if (match.phase !== 'day_discussion' && match.phase !== 'day_voting') {
        return {
          ok: false,
          error: 'Chỉ có thể ném đạo cụ vào Ban Ngày (Thảo Luận / Bỏ Phiếu).',
        };
      }
      const senderPlayer = match.players.find((p) => p.id === event.fromPlayerId);
      if (!senderPlayer?.isAlive) {
        return {
          ok: false,
          error: 'Bạn đã thành Hồn Ma — không thể ném đạo cụ tương tác với người sống!',
        };
      }
      const targetPlayer = match.players.find((p) => p.id === event.targetPlayerId);
      if (!targetPlayer?.isAlive || senderPlayer.id === targetPlayer.id) {
        return {
          ok: false,
          error: 'Chỉ có thể ném đạo cụ vào người chơi khác còn sống.',
        };
      }
    }

    let list = this.recentProps.get(code);
    if (!list) {
      list = [];
      this.recentProps.set(code, list);
    }
    // Anti-spam: at most PROP_BURST throws per sender per PROP_WINDOW_MS.
    const nowMs = Date.now();
    const recentBySender = list.filter(
      (p) => p.fromPlayerId === event.fromPlayerId && nowMs - p.timestamp < PROP_WINDOW_MS
    ).length;
    if (recentBySender >= PROP_BURST) {
      return { ok: false, error: 'Bạn ném đạo cụ quá nhanh, chờ một chút nhé.' };
    }
    // A replayed id would pass the burst count yet still be broadcast.
    if (list.some((p) => p.id === event.id)) return { ok: false, error: 'Đạo cụ này đã được ném rồi.' };
    list.push({ ...event });
    if (list.length > MAX_RECENT_PROPS) {
      this.recentProps.set(code, list.slice(-MAX_RECENT_PROPS));
    }
    this.touchRoom(room);
    return { ok: true, event };
  }

  recordEmote(
    rawCode: string,
    event: RealtimeEmoteEvent,
    opts?: { bot?: boolean }
  ): { ok: true; event: RealtimeEmoteEvent } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    if (!room.participants.some((p) => Boolean(p.isBot) === Boolean(opts?.bot) && p.id === event.playerId)) {
      return { ok: false, error: 'Người chơi không có trong phòng.' };
    }
    const match = this.matchStates.get(code);
    this.markHere(code, event.playerId);
    if (room.status === 'in_match' && match && match.phase !== 'game_over') {
      // Anti-leak: living players sleep at night (an emote would reveal who is awake); ghosts never interact with the living.
      if (match.phase === 'night') return { ok: false, error: 'Ban đêm không thể dùng biểu cảm 3D.' };
      const sender = match.players.find((p) => p.id === event.playerId);
      if (!sender?.isAlive) return { ok: false, error: 'Hồn Ma không thể dùng biểu cảm 3D.' };
    }
    const list = this.recentEmotes.get(code) ?? [];
    const nowMs = Date.now();
    if (list.some((e) => e.id === event.id)) return { ok: false, error: 'Biểu cảm này đã được gửi rồi.' };
    const burst = list.filter((e) => e.playerId === event.playerId && nowMs - e.timestamp < PROP_WINDOW_MS).length;
    if (burst >= PROP_BURST) return { ok: false, error: 'Bạn dùng biểu cảm quá nhanh, chờ một chút nhé.' };
    list.push({ ...event, timestamp: nowMs });
    this.recentEmotes.set(code, list.slice(-16));
    return { ok: true, event };
  }

  /** A bot's body language (emote, or a prop thrown at a living player). Same day-only / alive-only rules as humans. */
  recordBotAct(
    rawCode: string,
    botId: string,
    act: { kind: 'emote'; emote: RealtimeEmoteEvent['emote'] } | { kind: 'prop'; prop: RealtimePropEvent['propType']; to: string }
  ): { emote?: RealtimeEmoteEvent; prop?: RealtimePropEvent } | null {
    const now = Date.now();
    const id = `bot_act_${now}_${Math.random().toString(36).slice(2, 6)}`;
    if (act.kind === 'emote') {
      const r = this.recordEmote(rawCode, { id, playerId: botId, emote: act.emote, timestamp: now }, { bot: true });
      return r.ok ? { emote: r.event } : null;
    }
    const r = this.recordProp(rawCode, { id, propType: act.prop, fromPlayerId: botId, targetPlayerId: act.to, timestamp: now });
    return r.ok ? { prop: r.event } : null;
  }

  getRecentEmotes(rawCode: string): RealtimeEmoteEvent[] {
    const code = normalizeRoomCode(rawCode);
    return (this.recentEmotes.get(code) || []).map((e) => ({ ...e }));
  }

  getRecentProps(rawCode: string): RealtimePropEvent[] {
    const code = normalizeRoomCode(rawCode);
    return (this.recentProps.get(code) || []).map((p) => ({ ...p }));
  }

  updatePlayerPose(
    rawCode: string,
    userId: string,
    input: Partial<RealtimePlayerPose>,
    now = Date.now()
  ): { ok: true; pose: RealtimePlayerPose } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };
    const participant = room.participants.find((p) => p.id === userId);
    if (!participant) return { ok: false, error: 'Người chơi không có trong phòng.' };

    const clampNum = (v: unknown, min: number, max: number, fallback = 0): number => {
      const n = Number(v);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, n));
    };

    const allowedStances: Set<RealtimePoseStance> = new Set([
      'seated',
      'standing',
      'walking',
      'sprinting',
      'crouching',
      'jumping',
      'ghost',
    ]);
    const rawStance = input.stance as RealtimePoseStance | undefined;
    let stance: RealtimePoseStance =
      rawStance && allowedStances.has(rawStance) ? rawStance : 'seated';

    // Server-authoritative ghost enforcement prevents clients from spoofing living poses while dead
    let isGhost = Boolean(input.isGhost);
    const match = this.matchStates.get(code);
    if (match && match.phase !== 'game_over') {
      const mp = match.players.find((p) => p.id === userId);
      // At night the living are "asleep": relaying head turns / stance changes would reveal who is awake.
      if (match.phase === 'night' && mp?.isAlive) {
        return { ok: false, error: 'Ban đêm không đồng bộ chuyển động của người còn sống.' };
      }
      if (mp && !mp.isAlive) {
        isGhost = true;
        stance = 'ghost';
      } else if (mp && mp.isAlive) {
        isGhost = false;
        if (stance === 'ghost') stance = 'standing';
      }
    }

    const pose: RealtimePlayerPose = {
      userId,
      x: Math.round(clampNum(input.x, -52, 52, 0) * 1000) / 1000,
      y: Math.round(clampNum(input.y, -4, 18, 0) * 1000) / 1000,
      z: Math.round(clampNum(input.z, -52, 52, 0) * 1000) / 1000,
      yaw: Math.round(clampNum(input.yaw, -Math.PI * 4, Math.PI * 4, 0) * 1000) / 1000,
      stance,
      isRoaming: Boolean(input.isRoaming),
      crouchBlend: Math.round(clampNum(input.crouchBlend, 0, 1, 0) * 100) / 100,
      jumpOffset: Math.round(clampNum(input.jumpOffset, 0, 4, 0) * 1000) / 1000,
      isGhost,
      ...(isGhost && input.noBob ? { noBob: true } : {}),
      updatedAt: now,
    };

    let map = this.playerPoses.get(code);
    // Someone who sits still has nothing to say. Only the screens with a death film would send here (the puppet turns
    // under it), naming the wolves. Other clients ignore a sitter's yaw, so nothing is lost.
    const sits = (s: RealtimePlayerPose) => s.stance === 'seated' && !s.isRoaming;
    const last = map?.get(userId);
    if (match && match.phase !== 'game_over' && !isGhost && sits(pose) && (!last || sits(last))) {
      return { ok: false, error: 'Người đang ngồi yên không cần đồng bộ.' };
    }
    if (!map) {
      map = new Map<string, RealtimePlayerPose>();
      this.playerPoses.set(code, map);
    }
    map.set(userId, pose);
    return { ok: true, pose };
  }

  getPlayerPose(rawCode: string, userId: string, now = Date.now()): RealtimePlayerPose | null {
    const code = normalizeRoomCode(rawCode);
    const map = this.playerPoses.get(code);
    if (!map) return null;
    const pose = map.get(userId);
    if (!pose) return null;
    if (now - pose.updatedAt > POSE_KEEP_MS) {
      map.delete(userId);
      return null;
    }
    return { ...pose };
  }

  getPlayerPoses(rawCode: string, now = Date.now()): Record<string, RealtimePlayerPose> {
    const code = normalizeRoomCode(rawCode);
    const map = this.playerPoses.get(code);
    if (!map) return {};
    const out: Record<string, RealtimePlayerPose> = {};
    for (const [uid, pose] of map.entries()) {
      // Keep poses active up to 5 minutes so standing players remain visible even when idle
      if (now - pose.updatedAt <= POSE_KEEP_MS) {
        out[uid] = { ...pose };
      } else {
        map.delete(uid);
      }
    }
    return out;
  }

  canViewerSeeGhosts(rawCode: string, viewerId: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const match = this.matchStates.get(code);
    if (!match || match.phase === 'game_over') return true;
    const viewer = match.players.find((p) => p.id === viewerId);
    return Boolean(viewer && !viewer.isAlive);
  }

  getPlayerPosesForViewer(
    rawCode: string,
    viewerId: string,
    now = Date.now()
  ): Record<string, RealtimePlayerPose> {
    const all = this.getPlayerPoses(rawCode, now);
    if (this.canViewerSeeGhosts(rawCode, viewerId)) return all;
    const code = normalizeRoomCode(rawCode);
    const match = this.matchStates.get(code);
    const filtered: Record<string, RealtimePlayerPose> = {};
    for (const [uid, pose] of Object.entries(all)) {
      const mp = match?.players.find((p) => p.id === uid);
      if (pose.isGhost || (mp && !mp.isAlive)) continue;
      filtered[uid] = pose;
    }
    return filtered;
  }

  castVote(
    rawCode: string,
    voterId: string,
    targetId: string,
    now: number = Date.now()
  ): { ok: true; votes: Record<string, string> } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Phòng không tồn tại.' };

    const match = this.matchStates.get(code);
    if (room.status === 'in_match' && match) {
      this.markHere(code, voterId);
      const res = applyOnlineDayVote(match, this.createBridge(room), voterId, targetId, now);
      if (!res.ok) return res;
      this.touchRoom(room, now);
      return res;
    }

    // Lobby votes ride along in the room state sent to everyone: bounded to one short entry per seat.
    if (!room.participants.some((p) => p.id === voterId) || targetId.length > 64) {
      return { ok: false, error: 'Mục tiêu bỏ phiếu không hợp lệ.' };
    }
    if (!targetId) {
      delete room.votes[voterId];
    } else {
      room.votes[voterId] = targetId;
    }
    this.touchRoom(room);
    return { ok: true, votes: { ...room.votes } };
  }

  private cloneRoom(room: RealtimeRoomState): RealtimeRoomState {
    return {
      ...room,
      timerConfig: { ...room.timerConfig },
      participants: room.participants.map((p) => ({ ...p })),
      chatMessages: room.chatMessages.map((m) => ({ ...m })),
      votes: { ...room.votes },
      matchRoles: room.matchRoles ? { ...room.matchRoles } : undefined,
      rolePool: room.rolePool ? [...room.rolePool] : undefined,
    };
  }
}

export function mergeOpenRoomSummaries(
  primary: OpenRoomSummary[],
  secondary: OpenRoomSummary[] = []
): OpenRoomSummary[] {
  const byCode = new Map<string, OpenRoomSummary>();
  for (const r of [...secondary, ...primary]) {
    const prev = byCode.get(r.code);
    if (!prev || r.updatedAt >= prev.updatedAt) byCode.set(r.code, r);
  }
  return Array.from(byCode.values())
    // A lobby kept for someone to come back to stays joinable by code, but is not advertised.
    .filter((r) => r.connectedHumanCount !== 0)
    // More people connected first, then the older room: activity and freshly made rooms cannot push those off the list.
    // The Hub directory picks its 24 by the same order (doStateStore.ts).
    .sort(
      (a, b) =>
        Number(b.status === 'waiting') - Number(a.status === 'waiting') ||
        (b.connectedHumanCount ?? 0) - (a.connectedHumanCount ?? 0) ||
        (a.createdAt ?? a.updatedAt) - (b.createdAt ?? b.updatedAt)
    )
    .slice(0, 24);
}
