import crypto from 'node:crypto';
import type { RoleId } from '../types/game.ts';
import { ROLES } from '../game/roles.ts';
import { generateBalancedRoster } from '../game/rules.ts';
import { safeName, faceOf } from './names.ts';
import { drawVillageNames, isVillageName, readsAlike, rollVillageName } from '../game/villageNames.ts';
import { normalizeRoomCode } from './realtimeRooms.ts';
import { cleanTale, type GMTale } from './gmTale.ts';

export type GMDeckMode = 'virtual_deck' | 'physical_cards';
export type GMRoleSource = 'unassigned' | 'auto_dealt' | 'gm_assigned' | 'self_input';
export type GMRoomStatus = 'setup' | 'in_match';
export type GMResult = 'villagers' | 'werewolves' | 'lovers' | 'tanner' | 'draw' | null;
const VALID_RESULTS = new Set(['villagers', 'werewolves', 'lovers', 'tanner', 'draw']);

function wipeSelfInput(seat: GMPlayerSeat) {
  if (seat.roleSource !== 'self_input') return;
  seat.roleId = null;
  seat.roleSource = 'unassigned';
  seat.elderLives = undefined;
}

export interface GMPlayerSeat {
  id: string;
  seatNumber: number;
  name: string;
  avatar: string;
  roleId: RoleId | null;
  roleSource: GMRoleSource;
  isAlive: boolean;
  claimedByUserId: string | null;
  elderLives?: number;
  /** Dead seats only: who this one fell with, as the moderator read it out. */
  fellWith?: string;
}

export interface GMRoomHostState {
  code: string;
  matchId: string;
  hostId: string;
  deckMode: GMDeckMode;
  status: GMRoomStatus;
  round: number;
  phase: 'setup' | 'night' | 'day';
  result: GMResult;
  /** The finished match's story. Present only while `result` is set. */
  tale?: GMTale;
  seats: GMPlayerSeat[];
  /** Roles of the match as dealt, in role order. Frozen at the start: seat roles change mid-match. */
  roleDeck?: RoleId[];
  createdAt: number;
  updatedAt: number;
}

/**
 * Strictly sanitized view sent to a player joining a GM room.
 * INVARIANT: NEVER includes any other player's roleId or roleSource!
 */
export interface GMRoomPlayerView {
  code: string;
  matchId: string;
  deckMode: GMDeckMode;
  status: GMRoomStatus;
  round: number;
  phase: 'setup' | 'night' | 'day';
  result: GMResult;
  /** ANTI-LEAK: every secret of the match. Only for a seated phone, and only once there is a result. */
  tale?: GMTale;
  totalPlayers: number;
  claimedCount: number;
  /** Which roles are in the match and how many, never who holds them. Only once the match has started. */
  roleDeck?: RoleId[];
  canSelfInputRole: boolean;
  mySeat: {
    id: string;
    seatNumber: number;
    name: string;
    avatar: string;
    roleId: RoleId | null;
    roleSource: GMRoleSource;
    isAlive: boolean;
    fellWith?: string;
  } | null;
  openSeats: Array<{
    id: string;
    seatNumber: number;
    name: string;
  }>;
  updatedAt: number;
}

/**
 * What a stranger may know about a waiting room. NEVER the code, the host id, or anything either can be worked out
 * from: `ref` is random and only good for asking to be let in. gmJoinRequests.test.ts pins these exact keys.
 */
export interface GMRoomSummary {
  ref: string;
  deckMode: GMDeckMode;
  playerCount: number;
  claimedCount: number;
  /** Whose room it is. A moderator without a usable name is told apart by `openMin` (minutes) instead. */
  hostName?: string;
  openMin?: number;
}

/** A room saved before presence was kept counts from its last change. */
export function isHostHere(room: GMRoomHostState, seenAt: number | undefined, now: number): boolean {
  return now - (seenAt ?? room.updatedAt) <= HOST_AWAY_MS;
}

export function summaryOfGMRoom(room: GMRoomHostState, ref: string, hostName?: string, now = Date.now()): GMRoomSummary {
  return {
    ref,
    ...(hostName ? { hostName } : { openMin: Math.max(0, Math.floor((now - room.createdAt) / 60_000)) }),
    deckMode: room.deckMode,
    playerCount: room.seats.length,
    claimedCount: room.seats.filter((s) => Boolean(s.claimedByUserId)).length,
  };
}

/** Somebody asking to be let in from the public list, or (declined) not to be asked again for a while. */
export interface GMJoinRequest {
  id: string;
  userId: string;
  name: string;
  avatar: string;
  /** Becomes the seat's player token when the host accepts. */
  token: string;
  /** Random id kept by the browser: a second tab replaces the first tab's request. */
  device: string;
  net?: string;
  state: 'pending' | 'declined';
  expiresAt: number;
}

/** What the host is shown. `ttlMs`, not a time: phone clocks disagree. */
export interface GMHostRequest {
  id: string;
  name: string;
  avatar: string;
  ttlMs: number;
  /** No open socket is waiting on it (tab closed, screen off). */
  away?: boolean;
}

export type GMAskStatus =
  /** `away`: the moderator has been gone a while, so nobody can answer for now. */
  | { state: 'pending'; ttlMs: number; away?: boolean }
  | { state: 'seated'; view: GMRoomPlayerView; playerToken: string }
  | { state: 'declined'; ttlMs: number }
  | { state: 'started' | 'full' | 'closed' | 'gone' };

export interface StoredGMRoomSnapshot {
  room: GMRoomHostState;
  hostSecret: string;
  /** When the moderator was last around, in HOST_SEEN_STEP_MS steps. */
  hostSeenAt?: number;
  playerTokens: Record<string, string>;
  /** Phones the moderator took off their seat, until they join again. */
  removed?: Record<string, RemovedPhone>;
  /** Network that opened the room, for the per-network cap. */
  net?: string;
  ref?: string;
  hostName?: string;
  requests?: GMJoinRequest[];
  /** Network each phone took its seat from. Never part of a host or player view. */
  claimNets?: Record<string, string>;
  /** Browser each phone took its seat with, so a removed one is known again in a new tab. */
  claimDevices?: Record<string, string>;
}

/** Only the phone that still holds the old token may learn which seat it lost. */
type RemovedPhone = { token: string; seat: number; device?: string };

const VALID_ROLE_IDS = new Set<string>(Object.keys(ROLES));
const SEAT_AVATARS = ['🙂', '😎', '🧑', '👩', '🧔', '👧', '👦', '🧓', '👱', '🧑‍🦰'];

/** Sorted by role, so the list says nothing about seats. */
function deckOf(roles: unknown[]): RoleId[] {
  const valid = roles.slice(0, 20).filter(isValidRoleId);
  return (Object.keys(ROLES) as RoleId[]).flatMap((id) => valid.filter((r) => r === id));
}

export function isValidRoleId(roleId: unknown): roleId is RoleId {
  return typeof roleId === 'string' && VALID_ROLE_IDS.has(roleId);
}

const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_ACTIVE_ROOMS = 500;
/** One network can never hold more, so it takes many of them to fill the table. */
const MAX_ROOMS_PER_NETWORK = 20;
const MAX_SEATS = 20;

const REQUEST_TTL_MS = 5 * 60 * 1000;
/** After a "no" (or being taken off a seat) the same person cannot ask that room again. */
const DECLINE_COOLDOWN_MS = 2 * 60 * 1000;
const MAX_PENDING_PER_ROOM = 20;
/** Across all rooms. A table on one Wi-Fi has the QR code and needs no queue. */
const MAX_PENDING_PER_NETWORK = 8;
const MAX_DECLINES_PER_NETWORK = 5;
/** Seats a network other than the host's may take by code, so one stranger cannot fill the table. */
const MAX_SEATS_PER_GUEST_NETWORK = 8;
/** A table stays on the public list this long after its moderator was last around (locked phone, dropped link). */
export const HOST_AWAY_MS = 3 * 60_000;
/** Presence is kept in steps of this, so a moderator polling over HTTP costs at most two writes a minute. */
const HOST_SEEN_STEP_MS = 30_000;

/** `updatedAt` also numbers the room's versions, which the host goes by: it only ever goes up. */
const touch = (room: GMRoomHostState, now = Date.now()) => {
  room.updatedAt = Math.max(now, room.updatedAt + 1);
};

const newRef = () => `r_${crypto.randomBytes(9).toString('base64url')}`;
const isFull = (room: GMRoomHostState) => room.seats.length >= MAX_SEATS && room.seats.every((s) => s.claimedByUserId);
function safeTokenEqual(expected: string, provided?: string): boolean {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(expected, 'utf-8');
  const b = Buffer.from(provided, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** A village name another seat already has is not given twice: the seat keeps its own, or draws one. Typed names stay. */
const seatName = (room: GMRoomHostState, seat: GMPlayerSeat | null, wanted: string): string => {
  const others = room.seats.filter((s) => s !== seat).map((s) => s.name);
  const clashes = (name: string) => others.some((o) => readsAlike(o, name));
  if (!isVillageName(wanted) || !clashes(wanted)) return wanted;
  return seat && isVillageName(seat.name) && !clashes(seat.name) ? seat.name : rollVillageName(others);
};

/**
 * Server-authoritative real-life Game Master room manager.
 * Completely isolated from online 3D match rooms (RealtimeRoomManager).
 * Guarantees strict role privacy: players only ever receive their own seat's role.
 */
export class GMRoomManager {
  private rooms = new Map<string, GMRoomHostState>();
  private hostSecrets = new Map<string, string>();
  private playerTokens = new Map<string, Map<string, string>>();
  private removed = new Map<string, Map<string, RemovedPhone>>();
  private nets = new Map<string, string>();
  private refs = new Map<string, string>();
  private hostNames = new Map<string, string>();
  private requests = new Map<string, GMJoinRequest[]>();
  private hostSeen = new Map<string, number>();
  /** Tables already announced as left, so each departure is told once. */
  private toldAway = new Set<string>();
  private claimNets = new Map<string, Map<string, string>>();
  private claimDevices = new Map<string, Map<string, string>>();

  private noteClaim(code: string, userId: string, net?: string, device?: string) {
    for (const [all, value] of [[this.claimNets, net], [this.claimDevices, device]] as const) {
      if (!value) continue;
      let map = all.get(code);
      if (!map) all.set(code, (map = new Map()));
      map.set(userId, value);
    }
  }

  /** Taken off by the moderator and not let back in since. */
  private wasRemoved(code: string, userId: string, device?: string): boolean {
    return [...(this.removed.get(code) ?? [])].some(([id, e]) => id === userId || Boolean(device && e.device === device));
  }

  private deleteRoom(code: string) {
    this.claimNets.delete(code);
    this.claimDevices.delete(code);
    this.refs.delete(code);
    this.hostNames.delete(code);
    this.requests.delete(code);
    this.hostSeen.delete(code);
    this.toldAway.delete(code);
    this.nets.delete(code);
    this.rooms.delete(code);
    this.hostSecrets.delete(code);
    this.playerTokens.delete(code);
    this.removed.delete(code);
  }

  private removePhone(code: string, userId: string, seat: number) {
    const token = this.playerTokens.get(code)?.get(userId);
    if (!token) return;
    this.playerTokens.get(code)?.delete(userId);
    let map = this.removed.get(code);
    if (!map) this.removed.set(code, (map = new Map()));
    map.set(userId, { token, seat, device: this.claimDevices.get(code)?.get(userId) });
  }

  /** The seat number this phone was taken off, or null when the moderator did not remove it. */
  removedSeat(rawCode: string, userId: string, token?: string): number | null {
    const entry = this.removed.get(normalizeRoomCode(rawCode))?.get(String(userId || '').trim().slice(0, 64));
    return entry && safeTokenEqual(entry.token, token) ? entry.seat : null;
  }

  /** Makes room for one more, never by ending a running match. False when nothing may go. */
  private pruneRooms(now: number, net?: string): boolean {
    this.pruneIdleRooms(now);
    const evictOne = (of: GMRoomHostState[]) => {
      const claimed = (r: GMRoomHostState) => Number(r.seats.some((s) => s.claimedByUserId));
      const victim = of
        .filter((r) => r.status !== 'in_match')
        .sort((a, b) => claimed(a) - claimed(b) || a.updatedAt - b.updatedAt)[0];
      if (victim) this.deleteRoom(victim.code);
      return Boolean(victim);
    };
    if (net) {
      const mine = [...this.rooms.values()].filter((r) => this.nets.get(r.code) === net);
      if (mine.length >= MAX_ROOMS_PER_NETWORK && !evictOne(mine)) return false;
    }
    return this.rooms.size < MAX_ACTIVE_ROOMS || evictOne([...this.rooms.values()]);
  }

  verifyHostSecret(rawCode: string, secret?: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const expected = this.hostSecrets.get(code);
    if (!expected) return false;
    return safeTokenEqual(expected, secret);
  }

  hasPlayerToken(rawCode: string, userId: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const cleanUserId = String(userId || '').trim().slice(0, 64);
    if (!cleanUserId) return false;
    return Boolean(this.playerTokens.get(code)?.has(cleanUserId));
  }

  verifyPlayerToken(rawCode: string, userId: string, token?: string): boolean {
    const code = normalizeRoomCode(rawCode);
    const cleanUserId = String(userId || '').trim().slice(0, 64);
    const expected = this.playerTokens.get(code)?.get(cleanUserId);
    if (!expected) return false;
    return safeTokenEqual(expected, token);
  }

  private getOrIssuePlayerToken(code: string, userId: string): string {
    this.removed.get(code)?.delete(userId);
    let map = this.playerTokens.get(code);
    if (!map) {
      map = new Map<string, string>();
      this.playerTokens.set(code, map);
    }
    let token = map.get(userId);
    if (!token) {
      token = crypto.randomBytes(12).toString('hex');
      map.set(userId, token);
    }
    return token;
  }

  // ---- Is the moderator around? Only the public list and the waiting screen care; the room and its code stay. ----

  private hostHere(room: GMRoomHostState, now: number): boolean {
    return isHostHere(room, this.hostSeen.get(room.code), now);
  }

  /** The moderator was around at `at`. `changed`: worth writing down. `back`: the table is listed again. */
  seeHost(rawCode: string, at: number, now = Date.now()): { changed: boolean; back: boolean } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const step = at - (at % HOST_SEEN_STEP_MS);
    if (!room || room.status !== 'setup' || step <= (this.hostSeen.get(code) ?? 0)) return { changed: false, back: false };
    const wasHere = this.hostHere(room, now);
    this.hostSeen.set(code, step);
    const back = !wasHere && this.hostHere(room, now);
    if (back) this.toldAway.delete(code);
    return { changed: true, back };
  }

  /** Waiting tables whose moderator has been gone too long and that were not reported yet. */
  takeAway(now = Date.now()): string[] {
    const gone = [...this.rooms.values()]
      .filter((r) => r.status === 'setup' && !this.hostHere(r, now) && !this.toldAway.has(r.code))
      .map((r) => r.code);
    for (const code of gone) this.toldAway.add(code);
    return gone;
  }

  /** When the next listed table falls off the list, if its moderator is not seen again. */
  getNextAwayAt(now = Date.now()): number | null {
    const due = [...this.rooms.values()]
      .filter((r) => r.status === 'setup' && this.hostHere(r, now))
      .map((r) => (this.hostSeen.get(r.code) ?? r.updatedAt) + HOST_AWAY_MS + 1);
    return due.length ? Math.min(...due) : null;
  }

  listRooms(now = Date.now()): GMRoomSummary[] {
    const list: GMRoomSummary[] = [];
    const open = [...this.rooms.values()].filter((r) => r.status === 'setup' && this.hostHere(r, now)).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const room of open.slice(0, 30)) {
      const ref = this.refs.get(room.code);
      if (ref) list.push(this.summaryOf(room, ref));
    }
    return list;
  }

  private summaryOf(room: GMRoomHostState, ref: string): GMRoomSummary {
    return summaryOfGMRoom(room, ref, this.hostNames.get(room.code));
  }

  hasHostName(code: string): boolean {
    return this.hostNames.has(code);
  }

  /** `name`: the host's own profile name, already proven and filtered by the caller. */
  setHostName(code: string, name: string): void {
    if (name && this.rooms.has(code)) this.hostNames.set(code, name.slice(0, 40));
  }

  // ---- Asking to be let in (public list). The code path (typed or QR) needs no asking. ----

  codeOfRef(ref: string): string | null {
    for (const [code, value] of this.refs) if (value === ref) return code;
    return null;
  }

  /** Expired entries are dropped when somebody looks: no timer, no extra write. */
  private liveRequests(code: string, now: number): GMJoinRequest[] {
    const list = this.requests.get(code);
    if (!list) return [];
    const live = list.filter((r) => r.expiresAt > now);
    if (live.length !== list.length) this.requests.set(code, live);
    return live;
  }

  private dropPending(code: string) {
    const list = this.requests.get(code);
    if (list) this.requests.set(code, list.filter((r) => r.state === 'declined'));
  }

  hasRequest(ref: string, userId: string, token: string, now = Date.now()): boolean {
    const code = this.codeOfRef(ref);
    return Boolean(code) && this.liveRequests(code!, now).some((r) => r.state === 'pending' && r.userId === userId && safeTokenEqual(r.token, token));
  }

  askStatus(ref: string, rawUserId: string, token: string, now = Date.now()): GMAskStatus {
    const code = this.codeOfRef(ref);
    const room = code ? this.rooms.get(code) : undefined;
    if (!code || !room) return { state: 'closed' };
    const userId = String(rawUserId || '').trim().slice(0, 64);
    if (room.seats.some((s) => s.claimedByUserId === userId) && this.verifyPlayerToken(code, userId, token)) {
      return { state: 'seated', view: this.buildPlayerView(room, userId), playerToken: token };
    }
    const mine = this.liveRequests(code, now).find((r) => r.userId === userId && safeTokenEqual(r.token, token));
    if (mine?.state === 'declined') return { state: 'declined', ttlMs: mine.expiresAt - now };
    if (room.status !== 'setup') return { state: 'started' };
    if (isFull(room)) return { state: 'full' };
    if (!mine) return { state: 'gone' };
    return { state: 'pending', ttlMs: mine.expiresAt - now, ...(this.hostHere(room, now) ? {} : { away: true }) };
  }

  /** `changed`: rooms whose request list moved (a person has one request at a time). */
  ask(
    ref: string,
    user: { id: string; name: string; avatar?: string },
    options: { token?: string; device?: string; net?: string; now?: number } = {}
  ):
    | { ok: true; status: GMAskStatus; token?: string; changed: string[] }
    | { ok: false; error: string; code: 'NAME_REQUIRED' | 'SEAT_IN_USE' | 'TOO_MANY' } {
    const now = options.now ?? Date.now();
    const code = this.codeOfRef(ref);
    const room = code ? this.rooms.get(code) : undefined;
    const still = (status: GMAskStatus, token?: string) => ({ ok: true as const, status, token, changed: [] as string[] });
    if (!code || !room) return still({ state: 'closed' });

    const userId = String(user.id || '').trim().slice(0, 64);
    const name = safeName(String(user.name || '').trim().slice(0, 40));
    if (!userId || !String(user.name || '').trim()) {
      return { ok: false, code: 'NAME_REQUIRED', error: 'Vui lòng nhập tên của bạn trước khi vào phòng.' };
    }
    const device = String(options.device || userId).slice(0, 64);
    const token = options.token || '';
    const inUse = { ok: false as const, code: 'SEAT_IN_USE' as const, error: 'Ghế này đang được sử dụng bởi phiên khác.' };

    if (room.seats.some((s) => s.claimedByUserId === userId)) {
      if (!this.verifyPlayerToken(code, userId, token)) return inUse;
      return still(this.askStatus(ref, userId, token, now), token);
    }
    if (room.status !== 'setup') return still({ state: 'started' });
    if (isFull(room)) return still({ state: 'full' });

    const list = this.liveRequests(code, now);
    const sameUser = (r: GMJoinRequest) => r.userId === userId || r.device === device;
    const declined = list.find((r) => r.state === 'declined' && sameUser(r));
    if (declined) return still({ state: 'declined', ttlMs: declined.expiresAt - now });

    const held = list.find((r) => r.userId === userId);
    if (held && safeTokenEqual(held.token, token) && held.device === device) {
      return still(this.askStatus(ref, userId, token, now), token);
    }
    if (held && held.device !== device && !safeTokenEqual(held.token, token)) return inUse;

    const tooMany = { ok: false as const, code: 'TOO_MANY' as const, error: 'Đang có quá nhiều lời xin. Vui lòng thử lại sau.' };
    const { net } = options;
    if (list.filter((r) => r.state === 'pending' && !sameUser(r)).length >= MAX_PENDING_PER_ROOM) return tooMany;
    if (net) {
      if (list.filter((r) => r.state === 'declined' && r.net === net).length >= MAX_DECLINES_PER_NETWORK) return tooMany;
      let waiting = 0;
      for (const other of this.requests.keys()) {
        waiting += this.liveRequests(other, now).filter((r) => r.state === 'pending' && r.net === net && !sameUser(r)).length;
      }
      if (waiting >= MAX_PENDING_PER_NETWORK) return tooMany;
    }

    const changed = new Set([code]);
    for (const [other, entries] of this.requests) {
      const keep = entries.filter((r) => r.state === 'declined' || !sameUser(r));
      if (keep.length !== entries.length) {
        this.requests.set(other, keep);
        changed.add(other);
      }
    }
    const request: GMJoinRequest = {
      id: newRef(),
      userId,
      name,
      avatar: faceOf(user.avatar),
      token: crypto.randomBytes(12).toString('hex'),
      device,
      ...(net ? { net } : {}),
      state: 'pending',
      expiresAt: now + REQUEST_TTL_MS,
    };
    this.requests.set(code, [...(this.requests.get(code) ?? []), request]);
    return { ok: true, status: this.askStatus(ref, userId, request.token, now), token: request.token, changed: [...changed] };
  }

  /** The code of the room the request was taken out of, or null when there was nothing to take. */
  cancelAsk(ref: string, userId: string, token: string): string | null {
    const code = this.codeOfRef(ref);
    const list = code ? this.requests.get(code) : undefined;
    const keep = list?.filter((r) => !(r.state === 'pending' && r.userId === userId && safeTokenEqual(r.token, token)));
    if (!code || !list || keep!.length === list.length) return null;
    this.requests.set(code, keep!);
    return code;
  }

  hostRequests(rawCode: string, isHere?: (userId: string) => boolean, now = Date.now()): GMHostRequest[] {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room || room.status !== 'setup' || isFull(room)) return [];
    return this.liveRequests(code, now)
      .filter((r) => r.state === 'pending')
      .map((r) => ({ id: r.id, name: r.name, avatar: r.avatar, ttlMs: r.expiresAt - now, ...(isHere && !isHere(r.userId) ? { away: true } : {}) }));
  }

  /** The host's answer. True when anything changed. */
  decide(rawCode: string, ids: string[], accept: boolean, now = Date.now()): boolean {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room || room.status !== 'setup') return false;
    let changed = false;
    for (const request of this.liveRequests(code, now).filter((r) => r.state === 'pending' && ids.includes(r.id))) {
      if (accept) {
        const seated = room.seats.some((s) => s.claimedByUserId === request.userId);
        if (!seated && !this.takeOpenSeat(room, request.userId, request.name, request.avatar)) break;
        for (const [id, e] of this.removed.get(code) ?? []) {
          if (id === request.userId || e.device === request.device) this.removed.get(code)!.delete(id);
        }
        this.noteClaim(code, request.userId, request.net, request.device);
        let tokens = this.playerTokens.get(code);
        if (!tokens) this.playerTokens.set(code, (tokens = new Map()));
        tokens.set(request.userId, request.token);
        this.requests.set(code, this.requests.get(code)!.filter((r) => r !== request));
        touch(room, now);
      } else {
        // No new updatedAt: asking must not keep a room alive.
        request.state = 'declined';
        request.expiresAt = now + DECLINE_COOLDOWN_MS;
      }
      changed = true;
    }
    if (isFull(room)) this.dropPending(code);
    return changed;
  }

  /** The seat with this name, else the first free one, else a new one (up to 20). */
  private takeOpenSeat(room: GMRoomHostState, userId: string, name: string, avatar: string): boolean {
    const named = room.seats.find((s) => !s.claimedByUserId && s.name.trim().toLowerCase() === name.toLowerCase());
    const seat = named ?? room.seats.find((s) => !s.claimedByUserId);
    if (seat) {
      seat.claimedByUserId = userId;
      if (!named) seat.name = seatName(room, seat, name);
      seat.avatar = avatar;
      return true;
    }
    if (room.status !== 'setup' || room.seats.length >= MAX_SEATS) return false;
    const nextNum = room.seats.length + 1;
    room.seats.push({
      id: `p_${Date.now().toString(36)}_${nextNum}`,
      seatNumber: nextNum,
      name: seatName(room, null, name),
      avatar,
      roleId: room.deckMode === 'virtual_deck' ? 'villager' : null,
      roleSource: room.deckMode === 'virtual_deck' ? 'auto_dealt' : 'unassigned',
      isAlive: true,
      claimedByUserId: userId,
    });
    return true;
  }

  getHostState(rawCode: string): GMRoomHostState | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    return room ? this.cloneHostState(room) : null;
  }

  exportSnapshot(rawCode: string): StoredGMRoomSnapshot | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    const hostSecret = this.hostSecrets.get(code);
    if (!room || !hostSecret) return null;
    const tokens = this.playerTokens.get(code);
    return {
      room: this.cloneHostState(room),
      hostSecret,
      playerTokens: tokens ? Object.fromEntries(tokens.entries()) : {},
      removed: Object.fromEntries(this.removed.get(code) ?? []),
      net: this.nets.get(code),
      ref: this.refs.get(code),
      hostName: this.hostNames.get(code),
      hostSeenAt: this.hostSeen.get(code),
      requests: (this.requests.get(code) ?? []).map((r) => ({ ...r })),
      claimNets: Object.fromEntries(this.claimNets.get(code) ?? []),
      claimDevices: Object.fromEntries(this.claimDevices.get(code) ?? []),
    };
  }

  importSnapshot(snapshot: StoredGMRoomSnapshot): void {
    const code = normalizeRoomCode(snapshot.room.code);
    if (!code) return;
    this.rooms.set(code, this.cloneHostState(snapshot.room));
    this.hostSecrets.set(code, snapshot.hostSecret);
    this.playerTokens.set(code, new Map(Object.entries(snapshot.playerTokens || {})));
    this.removed.set(code, new Map(Object.entries(snapshot.removed || {})));
    if (snapshot.net) this.nets.set(code, snapshot.net);
    this.refs.set(code, snapshot.ref || newRef());
    if (snapshot.hostName) this.hostNames.set(code, snapshot.hostName);
    if (snapshot.hostSeenAt) this.hostSeen.set(code, snapshot.hostSeenAt);
    this.requests.set(code, (snapshot.requests ?? []).map((r) => ({ ...r })));
    this.claimNets.set(code, new Map(Object.entries(snapshot.claimNets ?? {})));
    this.claimDevices.set(code, new Map(Object.entries(snapshot.claimDevices ?? {})));
  }

  exportAllSnapshots(): StoredGMRoomSnapshot[] {
    const out: StoredGMRoomSnapshot[] = [];
    for (const code of this.rooms.keys()) {
      const snap = this.exportSnapshot(code);
      if (snap) out.push(snap);
    }
    return out;
  }

  importAllSnapshots(snapshots: StoredGMRoomSnapshot[], now = Date.now()): number {
    let loaded = 0;
    if (!Array.isArray(snapshots)) return 0;
    for (const snap of snapshots) {
      if (!snap?.room?.code || !snap.hostSecret) continue;
      if (now - (snap.room.updatedAt || 0) > IDLE_ROOM_TTL_MS) continue;
      this.importSnapshot(snap);
      loaded += 1;
    }
    return loaded;
  }

  getNextIdleExpiryAt(): number | null {
    let earliest: number | null = null;
    for (const room of this.rooms.values()) {
      const exp = room.updatedAt + IDLE_ROOM_TTL_MS;
      if (earliest === null || exp < earliest) earliest = exp;
    }
    return earliest;
  }

  pruneIdleRooms(now = Date.now()): string[] {
    const deleted: string[] = [];
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > IDLE_ROOM_TTL_MS) {
        this.deleteRoom(code);
        deleted.push(code);
      }
    }
    return deleted;
  }

  /**
   * Creates or synchronizes a GM room from the Game Master host console.
   * Preserves claimedByUserId and player self-input roles unless the host explicitly changed that seat's role.
   */
  syncFromHost(
    rawCode: string,
    hostId: string,
    payload: {
      deckMode?: GMDeckMode;
      status?: GMRoomStatus;
      round?: number;
      phase?: 'setup' | 'night' | 'day';
      resetMatch?: boolean;
      /** A reloaded host's first sync: it may not have seen who joined meanwhile. */
      resumed?: boolean;
      result?: GMResult;
      /** The story of the match, read only along with a result. */
      tale?: unknown;
      /** Roles as dealt, from a host whose seats have since changed role. */
      deck?: Array<RoleId | null>;
      seats?: Array<{
        id?: string;
        name: string;
        avatar?: string;
        roleId?: RoleId | null;
        roleSource?: GMRoleSource;
        isAlive?: boolean;
        claimedByUserId?: string | null;
        releaseClaim?: boolean;
        elderLives?: number;
        fellWith?: string;
      }>;
      playerCount?: number;
    },
    hostSecret?: string,
    /** Caller's network, when it is known. */
    net?: string
  ): { ok: true; room: GMRoomHostState; hostSecret: string } | { ok: false; error: string; code?: string } {
    const code = normalizeRoomCode(rawCode);
    if (code.length < 3) {
      return { ok: false, error: 'Mã phòng Quản Trò không hợp lệ (tối thiểu 3 ký tự).' };
    }
    const cleanHostId = String(hostId || '').trim().slice(0, 64);
    if (!cleanHostId) {
      return { ok: false, error: 'Thiếu mã định danh Quản Trò.' };
    }

    const now = Date.now();
    const existing = this.rooms.get(code);
    // The table's secret says who runs it, whatever id the device goes by now (a sign-in or sign-out changes it).
    if (existing && existing.hostId !== cleanHostId && !this.verifyHostSecret(code, hostSecret)) {
      return {
        ok: false,
        error: 'Chỉ Quản Trò tạo phòng mới có quyền chỉnh sửa cấu hình phòng này.',
        code: 'NOT_HOST',
      };
    }
    if (existing && hostSecret !== undefined && !this.verifyHostSecret(code, hostSecret)) {
      return {
        ok: false,
        error: 'Chỉ Quản Trò sở hữu phòng mới có quyền chỉnh sửa cấu hình phòng này.',
      };
    }

    const deckMode: GMDeckMode =
      payload.deckMode === 'physical_cards'
        ? 'physical_cards'
        : payload.deckMode === 'virtual_deck'
        ? 'virtual_deck'
        : existing?.deckMode || 'virtual_deck';

    const status: GMRoomStatus =
      payload.status === 'in_match'
        ? 'in_match'
        : payload.status === 'setup'
        ? 'setup'
        : existing?.status || 'setup';

    const isReset = Boolean(payload.resetMatch);
    // A host that could not reach us when it pressed "new match" sends the reset along with the started match.
    const backToSetup = isReset && payload.status !== 'in_match';
    if (existing?.status === 'in_match' && payload.status === 'setup' && !isReset) {
      return { ok: false, error: 'Ván đang diễn ra — không thể đặt lại về chuẩn bị.', code: 'MATCH_IN_PROGRESS' };
    }

    const round = Math.max(1, Math.round(payload.round ?? existing?.round ?? 1));
    const phase: 'setup' | 'night' | 'day' =
      payload.phase === 'night' || payload.phase === 'day' || payload.phase === 'setup'
        ? payload.phase
        : status === 'in_match'
        ? existing?.phase === 'day'
          ? 'day'
          : 'night'
        : 'setup';

    const nextResult: GMResult = backToSetup
      ? null
      : payload.result === undefined
      ? (isReset ? null : existing?.result ?? null)
      : VALID_RESULTS.has(payload.result as string)
      ? payload.result
      : null;
    const nextMatchId = isReset || !existing?.matchId
      ? `gm_${now}_${Math.random().toString(36).slice(2, 7)}`
      : existing.matchId;

    let nextSeats: GMPlayerSeat[];
    const incomingSeats = (Array.isArray(payload.seats) ? payload.seats : []).filter((s) => s && typeof s === 'object');
    if (incomingSeats.length > 0) {
      const existingById = new Map<string, GMPlayerSeat>(
        (existing?.seats || []).map((s) => [s.id, s])
      );
      // Seats left without a name are drawn together, so no two of them get the same one.
      const spare = drawVillageNames(20, [...incomingSeats.map((s) => String(s.name || '')), ...(existing?.seats ?? []).map((s) => s.name)]);
      nextSeats = incomingSeats.slice(0, 20).map((incoming, idx) => {
        const seatId = String(incoming.id || `p_${idx + 1}`).slice(0, 48);
        const prev = existingById.get(seatId);

        // On explicit resetMatch, clear previous self-input roles so players start fresh for the new round
        const isStaleUnassignedOverSelfInput =
          !isReset &&
          Boolean(
            prev &&
              prev.roleSource === 'self_input' &&
              prev.roleId &&
              incoming.roleId === null &&
              incoming.roleSource !== 'gm_assigned'
          );

        const safeRoleId: RoleId | null = isStaleUnassignedOverSelfInput
          ? prev!.roleId
          : incoming.roleId === null
          ? null
          : isValidRoleId(incoming.roleId)
          ? incoming.roleId
          : isReset
          ? null
          : prev?.roleId ?? null;

        let roleSource: GMRoleSource = isStaleUnassignedOverSelfInput
          ? 'self_input'
          : incoming.roleSource || (isReset ? 'unassigned' : prev?.roleSource || 'unassigned');
        if (safeRoleId === null) {
          roleSource = 'unassigned';
        } else if (
          !isReset &&
          prev &&
          prev.roleSource === 'self_input' &&
          prev.roleId === safeRoleId &&
          !incoming.roleSource
        ) {
          roleSource = 'self_input';
        } else if (!incoming.roleSource) {
          roleSource = deckMode === 'virtual_deck' ? 'auto_dealt' : 'gm_assigned';
        }

        // Preserve player claim and player-chosen display name across syncs
        const preservedClaim = incoming.claimedByUserId || prev?.claimedByUserId || null;
        const incomingName = String(incoming.name || '').trim();
        const isDefaultPlaceholder = /^Người Chơi #\d+$/i.test(incomingName);
        const resolvedName =
          prev?.claimedByUserId && prev.name && (payload.resumed || isDefaultPlaceholder)
            ? prev.name
            : incomingName || prev?.name || spare[idx];

        const seat: GMPlayerSeat = {
          id: seatId,
          seatNumber: idx + 1,
          name: resolvedName.slice(0, 40),
          avatar: faceOf(incoming.avatar || prev?.avatar || SEAT_AVATARS[idx % SEAT_AVATARS.length]),
          roleId: safeRoleId,
          roleSource,
          isAlive: backToSetup ? true : incoming.isAlive !== undefined ? Boolean(incoming.isAlive) : prev?.isAlive ?? true,
          claimedByUserId: incoming.releaseClaim ? null : preservedClaim,
          elderLives:
            safeRoleId === 'elder'
              ? backToSetup
                ? 2
                : typeof incoming.elderLives === 'number'
                ? incoming.elderLives
                : prev?.elderLives ?? 2
              : undefined,
        };
        if (!seat.isAlive && typeof incoming.fellWith === 'string') seat.fellWith = incoming.fellWith.slice(0, 40);
        if (incoming.releaseClaim) wipeSelfInput(seat);
        return seat;
      });
    } else if (existing) {
      nextSeats = existing.seats.map((s, idx) => {
        const nextRole = isReset && deckMode === 'physical_cards' ? null : s.roleId;
        return {
          ...s,
          seatNumber: idx + 1,
          isAlive: isReset ? true : s.isAlive,
          fellWith: isReset ? undefined : s.fellWith,
          roleId: nextRole,
          roleSource: isReset && deckMode === 'physical_cards' ? 'unassigned' : s.roleSource,
          elderLives: nextRole === 'elder' ? (isReset ? 2 : s.elderLives ?? 2) : undefined,
        };
      });
    } else {
      const count = Math.max(4, Math.min(20, Math.round(payload.playerCount ?? 8)));
      const autoRoles = deckMode === 'virtual_deck' ? generateBalancedRoster(count) : [];
      const names = drawVillageNames(count);
      nextSeats = Array.from({ length: count }).map((_, idx) => {
        const roleId = deckMode === 'virtual_deck' ? autoRoles[idx] || 'villager' : null;
        return {
          id: `p_${idx + 1}`,
          seatNumber: idx + 1,
          name: names[idx],
          avatar: SEAT_AVATARS[idx % SEAT_AVATARS.length],
          roleId,
          roleSource: roleId ? 'auto_dealt' : 'unassigned',
          isAlive: true,
          claimedByUserId: null,
          elderLives: roleId === 'elder' ? 2 : undefined,
        };
      });
    }

    // Any phone that held a seat and holds none now was taken off by the moderator ("free seat",
    // or the seat itself is gone): revoke its token and remember where it sat, so it can be told.
    if (existing) {
      const held = new Set(nextSeats.map((s) => s.claimedByUserId));
      for (const s of existing.seats) {
        if (s.claimedByUserId && !held.has(s.claimedByUserId)) this.removePhone(code, s.claimedByUserId, s.seatNumber);
      }
    }

    const updated: GMRoomHostState = {
      code,
      matchId: nextMatchId,
      hostId: existing?.hostId || cleanHostId,
      deckMode,
      status: backToSetup ? 'setup' : status,
      round: backToSetup ? 1 : round,
      phase: backToSetup ? 'setup' : phase,
      result: nextResult,
      // Gone the moment the result is taken back (undo, new match); a sync that says nothing of the result keeps it.
      tale: nextResult && status === 'in_match' ? cleanTale(payload.tale) ?? (payload.result === undefined ? existing?.tale : undefined) : undefined,
      seats: nextSeats,
      roleDeck:
        status === 'in_match' && !backToSetup
          ? ((!isReset && existing?.roleDeck) || deckOf(payload.deck?.length ? payload.deck : nextSeats.map((s) => s.roleId)))
          : undefined,
      createdAt: existing?.createdAt || now,
      updatedAt: existing ? Math.max(now, existing.updatedAt + 1) : now,
    };

    if (!existing) {
      if (!this.pruneRooms(now, net)) {
        return { ok: false, error: 'Đang có quá nhiều phòng Quản Trò. Vui lòng thử lại sau.', code: 'GM_ROOMS_FULL' };
      }
      if (net) this.nets.set(code, net);
    }

    let secret = this.hostSecrets.get(code);
    if (!secret) {
      secret = crypto.randomBytes(16).toString('hex');
      this.hostSecrets.set(code, secret);
    }

    this.rooms.set(code, updated);
    if (!this.refs.has(code)) this.refs.set(code, newRef());
    if (updated.status !== 'setup') this.dropPending(code);
    return { ok: true, room: this.cloneHostState(updated), hostSecret: secret };
  }

  /**
   * Joins a real-life player into a GM room.
   * Returns a strictly sanitized player view containing ONLY their own seat/role.
   */
  joinAsPlayer(
    rawCode: string,
    user: { id: string; name: string; avatar?: string },
    options?: { seatId?: string; playerToken?: string; net?: string; device?: string }
  ):
    | { ok: true; view: GMRoomPlayerView; room: GMRoomHostState; playerToken: string }
    | { ok: false; error: string; code?: string; seat?: number; ask?: GMRoomSummary } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      return {
        ok: false,
        code: 'ROOM_NOT_FOUND',
        error: `Không tìm thấy phòng Quản Trò "${code}". Hãy kiểm tra lại mã phòng từ Quản Trò.`,
      };
    }

    const cleanUserId = String(user.id || '').trim().slice(0, 64);
    const cleanName = safeName(String(user.name || '').trim().slice(0, 40));
    const cleanAvatar = faceOf(user.avatar);

    if (!cleanUserId || !cleanName) {
      return { ok: false, error: 'Vui lòng nhập tên của bạn trước khi vào phòng.' };
    }

    // A phone that was taken off while away must hear it before it takes a seat again.
    const removedFrom = this.removedSeat(code, cleanUserId, options?.playerToken);
    if (removedFrom !== null) {
      return { ok: false, code: 'SEAT_REMOVED', seat: removedFrom, error: `Quản trò đã gỡ máy này khỏi ghế ${removedFrom}.` };
    }

    const now = Date.now();

    const okJoin = () => {
      // In by the code: whatever this person was asking here is moot.
      const asking = this.requests.get(code);
      if (asking) this.requests.set(code, asking.filter((r) => r.userId !== cleanUserId));
      return {
        ok: true as const,
        view: this.buildPlayerView(room, cleanUserId),
        room: this.cloneHostState(room),
        playerToken: this.getOrIssuePlayerToken(code, cleanUserId),
      };
    };

    // 1. Idempotent reconnect if this player already claimed a seat
    const existingSeat = room.seats.find((s) => s.claimedByUserId === cleanUserId);
    if (existingSeat) {
      if (
        this.hasPlayerToken(code, cleanUserId) &&
        !this.verifyPlayerToken(code, cleanUserId, options?.playerToken)
      ) {
        return { ok: false, code: 'SEAT_IN_USE', error: 'Ghế này đang được sử dụng bởi phiên khác.' };
      }
      if (options?.seatId && options.seatId !== existingSeat.id && room.status === 'setup') {
        const target = room.seats.find(
          (s) => s.id === options.seatId && !s.claimedByUserId
        );
        if (target) {
          existingSeat.claimedByUserId = null;
          wipeSelfInput(existingSeat);
          target.claimedByUserId = cleanUserId;
          target.name = seatName(room, target, cleanName);
          target.avatar = cleanAvatar;
        }
      } else {
        // A seated phone cannot rename itself: asking again with its drawn name keeps the one the seat was given.
        const given = isVillageName(cleanName) && isVillageName(existingSeat.name);
        if (!given) existingSeat.name = seatName(room, existingSeat, cleanName);
        existingSeat.avatar = cleanAvatar;
      }
      touch(room, now);
      return okJoin();
    }

    // Block new seat claims once the match has started (prevents mid-match seat peeking)
    if (room.status === 'in_match') {
      return { ok: false, code: 'MATCH_STARTED', error: 'Ván đấu đã bắt đầu — không thể nhận ghế mới giữa trận.' };
    }

    // Knowing the code is not enough for a phone the moderator took off: it asks, like a stranger from the list.
    if (this.wasRemoved(code, cleanUserId, options?.device)) {
      return { ok: false, code: 'NEEDS_HOST', error: 'Cần Quản trò nhận lại máy này.', ask: this.summaryOf(room, this.refs.get(code)!) };
    }

    const net = options?.net;
    if (net && net !== this.nets.get(code)) {
      const taken = room.seats.filter((s) => s.claimedByUserId && this.claimNets.get(code)?.get(s.claimedByUserId) === net).length;
      if (taken >= MAX_SEATS_PER_GUEST_NETWORK) {
        // Not a dead end: a whole table on one Wi-Fi the moderator is not on is let in by the moderator, one by one.
        return { ok: false, code: 'NETWORK_SEATS', error: `Mạng này đã giữ ${taken} ghế trong phòng.`, ask: this.summaryOf(room, this.refs.get(code)!) };
      }
    }
    const tookSeat = () => {
      this.noteClaim(code, cleanUserId, net, options?.device);
      touch(room, now);
      return okJoin();
    };

    // 2. Claim explicitly requested seat if open
    if (options?.seatId) {
      const requested = room.seats.find((s) => s.id === options.seatId);
      if (!requested) {
        return { ok: false, error: 'Ghế bạn chọn không tồn tại trong phòng.' };
      }
      if (requested.claimedByUserId && requested.claimedByUserId !== cleanUserId) {
        return { ok: false, code: 'SEAT_TAKEN', error: 'Ghế này đã có người khác nhận rồi.' };
      }
      requested.claimedByUserId = cleanUserId;
      requested.name = seatName(room, requested, cleanName);
      requested.avatar = cleanAvatar;
      return tookSeat();
    }

    // 3. A seat with the same name, else the first free one, else a new seat
    if (this.takeOpenSeat(room, cleanUserId, cleanName, cleanAvatar)) return tookSeat();

    return {
      ok: false,
      code: 'ROOM_FULL',
      error: `Phòng ${code} đã đủ ${room.seats.length} người chơi.`,
    };
  }

  /**
   * Allows a player to submit their own physical card role BEFORE the match starts
   * (only when room is in physical_cards mode & status === 'setup').
   */
  submitSelfRole(
    rawCode: string,
    userId: string,
    roleId: RoleId
  ):
    | { ok: true; view: GMRoomPlayerView; room: GMRoomHostState }
    | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Phòng Quản Trò không tồn tại.' };
    }
    if (room.status !== 'setup') {
      return {
        ok: false,
        error: 'Ván đấu đã bắt đầu — không thể tự thay đổi vai trò nữa!',
      };
    }
    if (room.deckMode !== 'physical_cards') {
      return {
        ok: false,
        error: 'Phòng này đang chia bài ảo tự động — chỉ Quản Trò mới có thể sắp xếp vai trò.',
      };
    }
    if (!isValidRoleId(roleId)) {
      return { ok: false, error: 'Vai trò không hợp lệ.' };
    }

    const seat = room.seats.find((s) => s.claimedByUserId === userId);
    if (!seat) {
      return { ok: false, error: 'Bạn chưa tham gia ghế nào trong phòng này.' };
    }

    seat.roleId = roleId;
    seat.roleSource = 'self_input';
    seat.elderLives = roleId === 'elder' ? 2 : undefined;
    touch(room);

    return {
      ok: true,
      view: this.buildPlayerView(room, userId),
      room: this.cloneHostState(room),
    };
  }

  /**
   * Releases a player's seat claim when they explicitly leave the GM room.
   */
  leaveAsPlayer(
    rawCode: string,
    userId: string
  ): { ok: true; room: GMRoomHostState } | { ok: false; error: string; code?: string } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Phòng Quản Trò không tồn tại.' };
    }
    if (room.status === 'in_match' && !room.result) {
      return { ok: false, error: 'Ván đấu đang diễn ra — không thể rời ghế giữa trận.', code: 'MATCH_IN_PROGRESS' };
    }
    const cleanUserId = String(userId || '').trim().slice(0, 64);
    if (!cleanUserId) {
      return { ok: false, error: 'Thiếu mã người chơi.' };
    }
    const seat = room.seats.find((s) => s.claimedByUserId === cleanUserId);
    if (seat) {
      seat.claimedByUserId = null;
      wipeSelfInput(seat);
      touch(room);
    }
    this.playerTokens.get(code)?.delete(cleanUserId);
    return { ok: true, room: this.cloneHostState(room) };
  }

  getPlayerView(rawCode: string, userId: string): GMRoomPlayerView | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return null;
    return this.buildPlayerView(room, userId);
  }

  private buildPlayerView(room: GMRoomHostState, userId: string): GMRoomPlayerView {
    const mySeat = room.seats.find((s) => s.claimedByUserId === userId) || null;
    const openSeats = room.seats
      .filter((s) => !s.claimedByUserId)
      .map((s) => ({
        id: s.id,
        seatNumber: s.seatNumber,
        name: s.name,
      }));

    const shouldRevealRole =
      room.status === 'in_match' ||
      (room.deckMode === 'physical_cards' && mySeat?.roleSource === 'self_input');

    return {
      code: room.code,
      matchId: room.matchId,
      deckMode: room.deckMode,
      status: room.status,
      round: room.round,
      phase: room.phase,
      result: room.result ?? null,
      ...(mySeat && room.status === 'in_match' && room.result && room.tale ? { tale: room.tale } : {}),
      totalPlayers: room.seats.length,
      claimedCount: room.seats.filter((s) => Boolean(s.claimedByUserId)).length,
      roleDeck: room.status === 'in_match' ? room.roleDeck : undefined,
      canSelfInputRole: room.status === 'setup' && room.deckMode === 'physical_cards',
      mySeat: mySeat
        ? {
            id: mySeat.id,
            seatNumber: mySeat.seatNumber,
            name: mySeat.name,
            avatar: mySeat.avatar,
            roleId: shouldRevealRole ? mySeat.roleId : null,
            roleSource: shouldRevealRole ? mySeat.roleSource : 'unassigned',
            isAlive: mySeat.isAlive,
            fellWith: mySeat.fellWith,
          }
        : null,
      openSeats,
      updatedAt: room.updatedAt,
    };
  }

  private cloneHostState(room: GMRoomHostState): GMRoomHostState {
    return {
      ...room,
      seats: room.seats.map((s) => ({ ...s })),
    };
  }
}
