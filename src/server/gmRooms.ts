import crypto from 'node:crypto';
import type { RoleId } from '../types/game.ts';
import { ROLES } from '../game/roles.ts';
import { generateBalancedRoster } from '../game/rules.ts';
import { safeName } from './names.ts';
import { normalizeRoomCode } from './realtimeRooms.ts';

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
  } | null;
  openSeats: Array<{
    id: string;
    seatNumber: number;
    name: string;
  }>;
  updatedAt: number;
}

export interface GMRoomSummary {
  code: string;
  matchId: string;
  deckMode: GMDeckMode;
  status: GMRoomStatus;
  playerCount: number;
  claimedCount: number;
  updatedAt: number;
}

export interface StoredGMRoomSnapshot {
  room: GMRoomHostState;
  hostSecret: string;
  playerTokens: Record<string, string>;
  /** Phones the moderator took off their seat, until they join again. */
  removed?: Record<string, RemovedPhone>;
  /** Network that opened the room, for the per-network cap. */
  net?: string;
  /** Network each phone took its seat from. Never part of a host or player view. */
  claimNets?: Record<string, string>;
}

/** Only the phone that still holds the old token may learn which seat it lost. */
type RemovedPhone = { token: string; seat: number };

const VALID_ROLE_IDS = new Set<string>(Object.keys(ROLES));
const SEAT_AVATARS = ['🙂', '😎', '🧑', '👩', '🧔', '👧', '👦', '🧓', '👱', '🧑‍🦰'];

const DEFAULT_SEAT_NAMES = [
  'Bảo An',
  'Tuấn Kiệt',
  'Minh Hoàng',
  'Thảo My',
  'Hữu Phước',
  'Kim Ngân',
  'Đức Huy',
  'Quỳnh Anh',
  'Gia Bảo',
  'Phương Linh',
  'Hải Đăng',
  'Thanh Trúc',
  'Khánh Duy',
  'Ngọc Ánh',
  'Hoàng Nam',
  'Trúc Lam',
  'Nhật Minh',
  'Thiên Kim',
  'Anh Tuấn',
  'Bích Ngọc',
];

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
/** Seats a network other than the host's may take by code, so one stranger cannot fill the table. */
const MAX_SEATS_PER_GUEST_NETWORK = 8;

function safeTokenEqual(expected: string, provided?: string): boolean {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(expected, 'utf-8');
  const b = Buffer.from(provided, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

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
  private claimNets = new Map<string, Map<string, string>>();

  private noteClaimNet(code: string, userId: string, net?: string) {
    if (!net) return;
    let map = this.claimNets.get(code);
    if (!map) this.claimNets.set(code, (map = new Map()));
    map.set(userId, net);
  }

  private deleteRoom(code: string) {
    this.claimNets.delete(code);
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
    map.set(userId, { token, seat });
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

  listRooms(): GMRoomSummary[] {
    const list: GMRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.status !== 'setup') continue;
      list.push({
        code: room.code,
        matchId: room.matchId,
        deckMode: room.deckMode,
        status: room.status,
        playerCount: room.seats.length,
        claimedCount: room.seats.filter((s) => Boolean(s.claimedByUserId)).length,
        updatedAt: room.updatedAt,
      });
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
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
      claimNets: Object.fromEntries(this.claimNets.get(code) ?? []),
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
    this.claimNets.set(code, new Map(Object.entries(snapshot.claimNets ?? {})));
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
    if (existing && existing.hostId !== cleanHostId) {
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

    const nextResult: GMResult = isReset
      ? null
      : payload.result === undefined
      ? existing?.result ?? null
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
            : incomingName || DEFAULT_SEAT_NAMES[idx] || `Người Chơi #${idx + 1}`;

        const seat: GMPlayerSeat = {
          id: seatId,
          seatNumber: idx + 1,
          name: resolvedName.slice(0, 40),
          avatar: String(incoming.avatar || prev?.avatar || SEAT_AVATARS[idx % SEAT_AVATARS.length]).slice(0, 16),
          roleId: safeRoleId,
          roleSource,
          isAlive: isReset ? true : incoming.isAlive !== undefined ? Boolean(incoming.isAlive) : prev?.isAlive ?? true,
          claimedByUserId: incoming.releaseClaim ? null : preservedClaim,
          elderLives:
            safeRoleId === 'elder'
              ? isReset
                ? 2
                : typeof incoming.elderLives === 'number'
                ? incoming.elderLives
                : prev?.elderLives ?? 2
              : undefined,
        };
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
          roleId: nextRole,
          roleSource: isReset && deckMode === 'physical_cards' ? 'unassigned' : s.roleSource,
          elderLives: nextRole === 'elder' ? (isReset ? 2 : s.elderLives ?? 2) : undefined,
        };
      });
    } else {
      const count = Math.max(4, Math.min(20, Math.round(payload.playerCount ?? 8)));
      const autoRoles = deckMode === 'virtual_deck' ? generateBalancedRoster(count) : [];
      nextSeats = Array.from({ length: count }).map((_, idx) => {
        const roleId = deckMode === 'virtual_deck' ? autoRoles[idx] || 'villager' : null;
        return {
          id: `p_${idx + 1}`,
          seatNumber: idx + 1,
          name: DEFAULT_SEAT_NAMES[idx] || `Người Chơi #${idx + 1}`,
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
      status: isReset ? 'setup' : status,
      round: isReset ? 1 : round,
      phase: isReset ? 'setup' : phase,
      result: nextResult,
      seats: nextSeats,
      roleDeck:
        status === 'in_match' && !isReset
          ? (existing?.roleDeck ?? deckOf(payload.deck?.length ? payload.deck : nextSeats.map((s) => s.roleId)))
          : undefined,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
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
    return { ok: true, room: this.cloneHostState(updated), hostSecret: secret };
  }

  /**
   * Joins a real-life player into a GM room.
   * Returns a strictly sanitized player view containing ONLY their own seat/role.
   */
  joinAsPlayer(
    rawCode: string,
    user: { id: string; name: string; avatar?: string },
    options?: { seatId?: string; playerToken?: string; net?: string }
  ):
    | { ok: true; view: GMRoomPlayerView; room: GMRoomHostState; playerToken: string }
    | { ok: false; error: string; code?: string; seat?: number } {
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
    const cleanAvatar = String(user.avatar || '🐺').trim().slice(0, 16) || '🐺';

    if (!cleanUserId || !cleanName) {
      return { ok: false, error: 'Vui lòng nhập tên của bạn trước khi vào phòng.' };
    }

    // A phone that was taken off while away must hear it before it takes a seat again.
    const removedFrom = this.removedSeat(code, cleanUserId, options?.playerToken);
    if (removedFrom !== null) {
      return { ok: false, code: 'SEAT_REMOVED', seat: removedFrom, error: `Quản trò đã gỡ máy này khỏi ghế ${removedFrom}.` };
    }

    const now = Date.now();

    const okJoin = () => ({
      ok: true as const,
      view: this.buildPlayerView(room, cleanUserId),
      room: this.cloneHostState(room),
      playerToken: this.getOrIssuePlayerToken(code, cleanUserId),
    });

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
          target.name = cleanName;
          target.avatar = cleanAvatar;
        }
      } else {
        existingSeat.name = cleanName;
        existingSeat.avatar = cleanAvatar;
      }
      room.updatedAt = now;
      return okJoin();
    }

    // Block new seat claims once the match has started (prevents mid-match seat peeking)
    if (room.status === 'in_match') {
      return { ok: false, code: 'MATCH_STARTED', error: 'Ván đấu đã bắt đầu — không thể nhận ghế mới giữa trận.' };
    }

    const net = options?.net;
    if (net && net !== this.nets.get(code)) {
      const taken = room.seats.filter((s) => s.claimedByUserId && this.claimNets.get(code)?.get(s.claimedByUserId) === net).length;
      if (taken >= MAX_SEATS_PER_GUEST_NETWORK) {
        return { ok: false, code: 'NETWORK_SEATS', error: `Mạng này đã giữ ${taken} ghế trong phòng.` };
      }
    }
    const tookSeat = () => {
      this.noteClaimNet(code, cleanUserId, net);
      room.updatedAt = now;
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
      requested.name = cleanName;
      requested.avatar = cleanAvatar;
      return tookSeat();
    }

    // 3. Match an unclaimed seat with identical name first (case-insensitive)
    const nameMatch = room.seats.find(
      (s) => !s.claimedByUserId && s.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (nameMatch) {
      nameMatch.claimedByUserId = cleanUserId;
      nameMatch.avatar = cleanAvatar;
      return tookSeat();
    }

    // 4. Otherwise claim the first open unclaimed seat
    const firstOpen = room.seats.find((s) => !s.claimedByUserId);
    if (firstOpen) {
      firstOpen.claimedByUserId = cleanUserId;
      firstOpen.name = cleanName;
      firstOpen.avatar = cleanAvatar;
      return tookSeat();
    }

    // 5. If all seats are claimed and room is still in setup with < 20 players, append a new seat
    if (room.status === 'setup' && room.seats.length < 20) {
      const nextNum = room.seats.length + 1;
      const newSeat: GMPlayerSeat = {
        id: `p_${Date.now().toString(36)}_${nextNum}`,
        seatNumber: nextNum,
        name: cleanName,
        avatar: cleanAvatar,
        roleId: room.deckMode === 'virtual_deck' ? 'villager' : null,
        roleSource: room.deckMode === 'virtual_deck' ? 'auto_dealt' : 'unassigned',
        isAlive: true,
        claimedByUserId: cleanUserId,
      };
      room.seats.push(newSeat);
      return tookSeat();
    }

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
    room.updatedAt = Date.now();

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
      room.updatedAt = Date.now();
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
