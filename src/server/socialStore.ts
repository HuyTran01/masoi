import { isValidMapBiome, type AgrouMapBiome } from '../game/agrouMechanics';
import { runWithKeyLock, type StateStore } from './stateStore.ts';
import { safeName, faceOf } from './names.ts';
import {
  findAccountById,
  findAccountsByIds,
  queryPublicAccounts,
  toPublicAccount,
  type PublicAccountRecord,
} from './auth.ts';

export type PresenceStatus = 'online' | 'in_lobby' | 'in_match' | 'offline';

export interface PresenceRecord {
  userId: string;
  displayName: string;
  avatar: string;
  elo: number;
  status: PresenceStatus;
  roomCode?: string;
  lastSeenAt: number;
}

export interface FriendRequestRecord {
  id: string;
  senderId: string;
  receiverId: string;
  senderName: string;
  senderAvatar: string;
  senderUsername?: string;
  receiverName: string;
  receiverAvatar: string;
  receiverUsername?: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  updatedAt: number;
}

export interface FriendshipRecord {
  id: string; // deterministic sorted pair `${uidA}__${uidB}`
  userIds: [string, string];
  profiles: Record<
    string,
    { displayName: string; avatar: string; username?: string; elo: number }
  >;
  createdAt: number;
}

export interface MatchHistoryRecord {
  id: string;
  ownerId: string;
  roomCode?: string;
  mode: 'ai_practice' | 'online' | 'gm';
  biome: AgrouMapBiome;
  roleId: string;
  faction: 'villagers' | 'werewolves' | 'third_party';
  won: boolean;
  eloDelta: number;
  /** Counted, but no points were at stake: a 0 here is not a draw. */
  unrated?: boolean;
  /** Nobody won: without points, `won` and `eloDelta` cannot say this. */
  draw?: boolean;
  rounds: number;
  playerCount: number;
  createdAt: number;
}

export interface FriendWithPresence {
  userId: string;
  displayName: string;
  avatar: string;
  elo: number;
  status: PresenceStatus;
  roomCode?: string;
  lastSeenAt: number;
  friendsSince: number;
}

export interface SocialSearchCandidate {
  userId: string;
  displayName: string;
  avatar: string;
  elo: number;
  region?: string;
  status: PresenceStatus;
  roomCode?: string;
  /** Friends only: a stranger does not learn when somebody was last around. */
  lastSeenAt?: number;
  relation: 'self' | 'friend' | 'outgoing_pending' | 'incoming_pending' | 'none';
  pendingRequestId?: string;
}

export interface SocialOverviewPayload {
  friends: FriendWithPresence[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  onlineFriendCount: number;
  totalOnlineCount: number;
}

export type SocialSearchResult = SocialSearchCandidate;
export type SocialOverviewResponse = SocialOverviewPayload;

const FRIEND_REQUESTS_KEY = 'social/friend_requests';
const FRIENDSHIPS_KEY = 'social/friendships';
const MATCH_HISTORY_KEY = 'matches/history';

const MAX_FRIENDS_PER_USER = 200;
/** Senders are free to make (guest ids), so what one player can be sent is capped. */
export const MAX_PENDING_INCOMING = 50;
export const FRIEND_REQUEST_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_STORED_REQUESTS = 2000;
const MAX_STORED_MATCH_RECORDS = 1500;
const PRESENCE_HEARTBEAT_TTL_MS = 45_000;

export function isValidSocialUserId(userId: string): boolean {
  return typeof userId === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(userId.trim());
}

export function makeFriendshipId(userA: string, userB: string): string {
  const [a, b] = [userA.trim(), userB.trim()].sort();
  return `${a}__${b}`;
}

/**
 * In-memory real-time presence tracker backed by both WebSocket connections
 * and HTTP heartbeats (for serverless/polling fallback).
 */
/** Codes of lobbies anyone can still join; running matches are not "public". */
export function publicRoomCodes(rooms: ReadonlyArray<{ code: string; status?: string }>): Set<string> {
  return new Set(rooms.filter((r) => r.status === 'waiting').map((r) => r.code));
}

/** Strips login handles from a friend request before it leaves the server (usernames stay in storage for accept). */
export function toPublicFriendRequest(r: FriendRequestRecord): FriendRequestRecord {
  const { senderUsername: _s, receiverUsername: _r, ...rest } = r;
  return rest;
}

export const MAX_PRESENCE_ENTRIES = 2000;

export class PresenceTracker {
  private entries = new Map<
    string,
    {
      record: PresenceRecord;
      wsConnections: number;
      httpHeartbeatExpiresAt: number;
    }
  >();

  /** A full list still takes a live socket: the record unheard from the longest goes, never one with a socket. */
  private makeRoom(userId: string): void {
    if (this.entries.has(userId) || this.entries.size < MAX_PRESENCE_ENTRIES) return;
    let victim = '';
    let oldest = Infinity;
    for (const [id, e] of this.entries) {
      if (!e.wsConnections && e.record.lastSeenAt < oldest) [victim, oldest] = [id, e.record.lastSeenAt];
    }
    this.entries.delete(victim);
  }

  markWsConnected(
    user: {
      userId: string;
      displayName: string;
      avatar: string;
      elo?: number;
      roomCode?: string;
      status?: Exclude<PresenceStatus, 'offline'>;
    },
    now = Date.now()
  ): PresenceRecord {
    this.makeRoom(user.userId);
    const existing = this.entries.get(user.userId);
    const nextWs = (existing?.wsConnections ?? 0) + 1;
    const record: PresenceRecord = {
      userId: user.userId,
      displayName: safeName(String(user.displayName || existing?.record.displayName || 'Player').slice(0, 40)),
      avatar: faceOf(user.avatar || existing?.record.avatar),
      elo: Number.isFinite(user.elo) ? Number(user.elo) : existing?.record.elo ?? 1500,
      status: user.status ?? (existing?.record.status === 'offline' ? 'online' : existing?.record.status ?? 'online'),
      roomCode: user.roomCode !== undefined ? user.roomCode : existing?.record.roomCode,
      lastSeenAt: now,
    };
    this.entries.set(user.userId, {
      record,
      wsConnections: nextWs,
      httpHeartbeatExpiresAt: Math.max(existing?.httpHeartbeatExpiresAt ?? 0, now + PRESENCE_HEARTBEAT_TTL_MS),
    });
    return { ...record };
  }

  updateUserStatus(
    userId: string,
    patch: {
      status?: PresenceStatus;
      roomCode?: string | null;
      displayName?: string;
      avatar?: string;
      elo?: number;
    },
    now = Date.now()
  ): PresenceRecord | null {
    const entry = this.entries.get(userId);
    if (!entry) return null;
    if (patch.displayName) entry.record.displayName = safeName(patch.displayName.slice(0, 40));
    if (patch.avatar) entry.record.avatar = faceOf(patch.avatar);
    if (typeof patch.elo === 'number' && Number.isFinite(patch.elo)) entry.record.elo = patch.elo;
    if (patch.roomCode === null) {
      delete entry.record.roomCode;
    } else if (typeof patch.roomCode === 'string') {
      entry.record.roomCode = patch.roomCode;
    }
    if (patch.status) {
      entry.record.status = patch.status;
    }
    entry.record.lastSeenAt = now;
    return { ...entry.record };
  }

  markWsDisconnected(userId: string, now = Date.now()): PresenceRecord | null {
    const entry = this.entries.get(userId);
    if (!entry) return null;
    entry.wsConnections = Math.max(0, entry.wsConnections - 1);
    entry.record.lastSeenAt = now;
    if (entry.wsConnections === 0) {
      entry.httpHeartbeatExpiresAt = 0;
      entry.record.status = 'offline';
      delete entry.record.roomCode;
    }
    return { ...entry.record };
  }

  recordHttpHeartbeat(
    user: {
      userId: string;
      displayName: string;
      avatar: string;
      elo?: number;
      status?: Exclude<PresenceStatus, 'offline'>;
      roomCode?: string;
    },
    now = Date.now()
  ): PresenceRecord {
    const existing = this.entries.get(user.userId);
    const record: PresenceRecord = {
      userId: user.userId,
      displayName: safeName(String(user.displayName || existing?.record.displayName || 'Player').slice(0, 40)),
      avatar: faceOf(user.avatar || existing?.record.avatar),
      elo: Number.isFinite(user.elo) ? Number(user.elo) : existing?.record.elo ?? 1500,
      status: user.status ?? 'online',
      roomCode: user.roomCode || undefined,
      lastSeenAt: now,
    };
    // Made-up ids must not grow the list without end (every search reads the accounts of whoever is on it).
    if (!existing && this.entries.size >= MAX_PRESENCE_ENTRIES) {
      for (const [id, e] of this.entries) if (!e.wsConnections && e.httpHeartbeatExpiresAt <= now) this.entries.delete(id);
      if (this.entries.size >= MAX_PRESENCE_ENTRIES) return record;
    }
    this.entries.set(user.userId, {
      record,
      wsConnections: existing?.wsConnections ?? 0,
      httpHeartbeatExpiresAt: now + PRESENCE_HEARTBEAT_TTL_MS,
    });
    return { ...record };
  }

  getPresence(userId: string, now = Date.now()): PresenceRecord | null {
    const entry = this.entries.get(userId);
    if (!entry) return null;
    const isAlive = entry.wsConnections > 0 || entry.httpHeartbeatExpiresAt > now;
    if (!isAlive && entry.record.status !== 'offline') {
      entry.record.status = 'offline';
      delete entry.record.roomCode;
    }
    return { ...entry.record };
  }

  removeUser(userId: string): void {
    this.entries.delete(userId);
  }

  listOnline(now = Date.now()): PresenceRecord[] {
    const out: PresenceRecord[] = [];
    for (const [uid, entry] of this.entries.entries()) {
      const p = this.getPresence(uid, now);
      if (p && p.status !== 'offline') {
        out.push(p);
      } else if (now - entry.record.lastSeenAt > 24 * 60 * 60 * 1000 && entry.wsConnections === 0) {
        this.entries.delete(uid);
      }
    }
    return out.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }
}

/** Row-level social storage. DO SQLite implements it per row; every other backend uses the KV-array adapter below. */
export interface SocialStore {
  friendsOf(userId: string): Promise<FriendshipRecord[]>;
  getFriendship(pairId: string): Promise<FriendshipRecord | null>;
  putFriendship(f: FriendshipRecord): Promise<void>;
  deleteFriendship(pairId: string): Promise<boolean>;
  /** Pending requests where `userId` is sender or receiver. */
  pendingFor(userId: string): Promise<FriendRequestRecord[]>;
  getRequest(id: string): Promise<FriendRequestRecord | null>;
  findPending(senderId: string, receiverId: string): Promise<FriendRequestRecord | null>;
  putRequest(r: FriendRequestRecord): Promise<void>;
  addMatch(entry: MatchHistoryRecord): Promise<void>;
  listMatches(ownerId: string, limit: number, offset: number): Promise<{ records: MatchHistoryRecord[]; total: number }>;
  deleteUserData(userId: string): Promise<void>;
  /** Moves friendships, friend requests and history to another id. Returns the moved matches and the friends to notify. */
  reassignUser(fromId: string, to: SocialProfile): Promise<{ matches: MatchHistoryRecord[]; otherIds: string[] }>;
}

export interface SocialProfile {
  userId: string;
  displayName: string;
  avatar: string;
  username: string;
  elo: number;
}

/** The friendship `f` as seen after `fromId` became `to`; null when that would pair the player with themself. */
function movedFriendship(f: FriendshipRecord, fromId: string, to: SocialProfile): FriendshipRecord | null {
  const other = f.userIds[0] === fromId ? f.userIds[1] : f.userIds[0];
  if (other === to.userId) return null;
  const { userId, ...profile } = to;
  return {
    id: makeFriendshipId(userId, other),
    userIds: [userId, other].sort() as [string, string],
    profiles: { [userId]: profile, [other]: f.profiles[other] },
    createdAt: f.createdAt,
  };
}

function movedRequest(r: FriendRequestRecord, fromId: string, to: SocialProfile): FriendRequestRecord {
  const next = { ...r };
  if (r.senderId === fromId) {
    next.senderId = to.userId;
    next.senderName = to.displayName;
    next.senderAvatar = to.avatar;
    next.senderUsername = to.username;
  }
  if (r.receiverId === fromId) {
    next.receiverId = to.userId;
    next.receiverName = to.displayName;
    next.receiverAvatar = to.avatar;
    next.receiverUsername = to.username;
  }
  return next;
}

export const MAX_MATCH_HISTORY_PER_USER = 50;

class KvSocialStore implements SocialStore {
  constructor(private readonly store: StateStore) {}

  private async friendships(): Promise<FriendshipRecord[]> {
    const list = await this.store.getJSON<FriendshipRecord[]>(FRIENDSHIPS_KEY);
    return Array.isArray(list) ? list : [];
  }

  private async requests(): Promise<FriendRequestRecord[]> {
    const list = await this.store.getJSON<FriendRequestRecord[]>(FRIEND_REQUESTS_KEY);
    return Array.isArray(list) ? list : [];
  }

  async friendsOf(userId: string) {
    return (await this.friendships()).filter((f) => f.userIds.includes(userId));
  }

  async getFriendship(pairId: string) {
    return (await this.friendships()).find((f) => f.id === pairId) ?? null;
  }

  async putFriendship(f: FriendshipRecord) {
    const all = await this.friendships();
    if (!all.some((x) => x.id === f.id)) all.push(f);
    await this.store.setJSON(FRIENDSHIPS_KEY, all);
  }

  async deleteFriendship(pairId: string) {
    const all = await this.friendships();
    const next = all.filter((f) => f.id !== pairId);
    if (next.length === all.length) return false;
    await this.store.setJSON(FRIENDSHIPS_KEY, next);
    return true;
  }

  async pendingFor(userId: string) {
    return (await this.requests()).filter(
      (r) => r.status === 'pending' && (r.senderId === userId || r.receiverId === userId)
    );
  }

  async getRequest(id: string) {
    return (await this.requests()).find((r) => r.id === id) ?? null;
  }

  async findPending(senderId: string, receiverId: string) {
    return (
      (await this.requests()).find(
        (r) => r.status === 'pending' && r.senderId === senderId && r.receiverId === receiverId
      ) ?? null
    );
  }

  async putRequest(r: FriendRequestRecord) {
    const all = await this.requests();
    const idx = all.findIndex((x) => x.id === r.id);
    if (idx === -1) all.push(r);
    else all[idx] = r;
    await this.store.setJSON(FRIEND_REQUESTS_KEY, all.slice(-MAX_STORED_REQUESTS));
  }

  async addMatch(entry: MatchHistoryRecord) {
    await runWithKeyLock(this.store, MATCH_HISTORY_KEY, async () => {
      const existing = (await this.store.getJSON<MatchHistoryRecord[]>(MATCH_HISTORY_KEY)) || [];
      existing.push(entry);
      await this.store.setJSON(MATCH_HISTORY_KEY, existing.slice(-MAX_STORED_MATCH_RECORDS));
    });
  }

  async listMatches(ownerId: string, limit: number, offset: number) {
    const all = (await this.store.getJSON<MatchHistoryRecord[]>(MATCH_HISTORY_KEY)) || [];
    const mine = all.filter((m) => m.ownerId === ownerId).sort((a, b) => b.createdAt - a.createdAt);
    return { records: mine.slice(offset, offset + limit), total: mine.length };
  }

  async deleteUserData(userId: string) {
    await runWithKeyLock(this.store, FRIENDSHIPS_KEY, async () => {
      const all = await this.friendships();
      const next = all.filter((f) => !f.userIds.includes(userId));
      if (next.length !== all.length) await this.store.setJSON(FRIENDSHIPS_KEY, next);
    });
    await runWithKeyLock(this.store, FRIEND_REQUESTS_KEY, async () => {
      const all = await this.requests();
      const next = all.filter((r) => r.senderId !== userId && r.receiverId !== userId);
      if (next.length !== all.length) await this.store.setJSON(FRIEND_REQUESTS_KEY, next);
    });
    await runWithKeyLock(this.store, MATCH_HISTORY_KEY, async () => {
      const all = (await this.store.getJSON<MatchHistoryRecord[]>(MATCH_HISTORY_KEY)) || [];
      const next = all.filter((m) => m.ownerId !== userId);
      if (next.length !== all.length) await this.store.setJSON(MATCH_HISTORY_KEY, next);
    });
  }

  async reassignUser(fromId: string, to: SocialProfile) {
    const otherIds: string[] = [];
    await runWithKeyLock(this.store, FRIENDSHIPS_KEY, async () => {
      const all = await this.friendships();
      const next = new Map(all.filter((f) => !f.userIds.includes(fromId)).map((f) => [f.id, f]));
      for (const f of all.filter((x) => x.userIds.includes(fromId))) {
        const moved = movedFriendship(f, fromId, to);
        if (!moved) continue;
        next.set(moved.id, moved);
        otherIds.push(moved.userIds.find((id) => id !== to.userId)!);
      }
      await this.store.setJSON(FRIENDSHIPS_KEY, [...next.values()]);
    });
    await runWithKeyLock(this.store, FRIEND_REQUESTS_KEY, async () => {
      const all = await this.requests();
      for (const r of all) {
        if (r.status === 'pending' && (r.senderId === fromId || r.receiverId === fromId)) {
          otherIds.push(r.senderId === fromId ? r.receiverId : r.senderId);
        }
      }
      await this.store.setJSON(FRIEND_REQUESTS_KEY, all.map((r) => movedRequest(r, fromId, to)));
    });
    const matches: MatchHistoryRecord[] = [];
    await runWithKeyLock(this.store, MATCH_HISTORY_KEY, async () => {
      const all = (await this.store.getJSON<MatchHistoryRecord[]>(MATCH_HISTORY_KEY)) || [];
      const next = all.map((m) => {
        if (m.ownerId !== fromId) return m;
        const moved = { ...m, ownerId: to.userId };
        matches.push(moved);
        return moved;
      });
      if (matches.length) await this.store.setJSON(MATCH_HISTORY_KEY, next);
    });
    return { matches, otherIds };
  }
}

const kvAdapters = new WeakMap<StateStore, SocialStore>();
function socialOf(store: StateStore): SocialStore {
  if (store.social) return store.social;
  let adapter = kvAdapters.get(store);
  if (!adapter) {
    adapter = new KvSocialStore(store);
    kvAdapters.set(store, adapter);
  }
  return adapter;
}

export async function deleteUserSocialData(store: StateStore, userId: string): Promise<void> {
  await socialOf(store).deleteUserData(userId);
}

export async function areFriends(store: StateStore, userA: string, userB: string): Promise<boolean> {
  return Boolean(await socialOf(store).getFriendship(makeFriendshipId(userA, userB)));
}

export async function hasFriends(store: StateStore, userId: string): Promise<boolean> {
  return (await socialOf(store).friendsOf(userId)).length > 0;
}

export async function reassignUserSocialData(store: StateStore, fromId: string, to: SocialProfile) {
  return socialOf(store).reassignUser(fromId, to);
}

export { movedFriendship, movedRequest };

export async function sendFriendRequest(
  store: StateStore,
  presence: PresenceTracker,
  input: {
    sender: { userId: string; displayName: string; avatar: string; elo?: number };
    targetUserId?: string;
  },
  now = Date.now()
): Promise<
  | { ok: true; status: 'pending' | 'accepted'; request: FriendRequestRecord; friendship?: FriendshipRecord }
  | { ok: false; error: string }
> {
  const senderId = input.sender.userId.trim();
  if (!isValidSocialUserId(senderId)) {
    return { ok: false, error: 'Tài khoản gửi lời mời không hợp lệ.' };
  }

  // By id only: a lookup by login name would tell a stranger which names exist.
  const targetId = input.targetUserId?.trim() || '';
  let targetProfile: { displayName: string; avatar: string; username?: string; elo: number } | null = null;

  if (targetId) {
    const matchedAcc = await findAccountById(store, targetId);
    const live = presence.getPresence(targetId, now);
    if (matchedAcc) {
      targetProfile = {
        displayName: matchedAcc.displayName,
        avatar: matchedAcc.avatar,
        elo: matchedAcc.elo,
      };
    } else if (live) {
      targetProfile = {
        displayName: live.displayName,
        avatar: live.avatar,
        elo: live.elo,
      };
    }
  }

  if (!targetId || !isValidSocialUserId(targetId) || !targetProfile) {
    return { ok: false, error: 'Không tìm thấy người chơi này.' };
  }
  if (targetId === senderId) {
    return { ok: false, error: 'Bạn không thể tự kết bạn với chính mình.' };
  }

  const pairId = makeFriendshipId(senderId, targetId);

  const social = socialOf(store);
  return runWithKeyLock(store, FRIENDSHIPS_KEY, async () => {
    return runWithKeyLock(store, FRIEND_REQUESTS_KEY, async () => {
      if (await social.getFriendship(pairId)) {
        return { ok: false as const, error: 'Hai bạn đã là bạn bè rồi.' };
      }

      const senderFriendCount = (await social.friendsOf(senderId)).length;
      if (senderFriendCount >= MAX_FRIENDS_PER_USER) {
        return { ok: false as const, error: `Danh sách bạn bè đã đạt giới hạn tối đa (${MAX_FRIENDS_PER_USER}).` };
      }

      const alreadyOutgoing = await social.findPending(senderId, targetId);
      if (alreadyOutgoing) {
        return { ok: false as const, error: 'Bạn đã gửi lời mời kết bạn cho người chơi này rồi.' };
      }

      // If target already sent us a pending request, auto-accept both sides into a friendship!
      const reverseIncoming = await social.findPending(targetId, senderId);
      if (reverseIncoming) {
        reverseIncoming.status = 'accepted';
        reverseIncoming.updatedAt = now;
        const [u1, u2] = [senderId, targetId].sort() as [string, string];
        const friendship: FriendshipRecord = {
          id: pairId,
          userIds: [u1, u2],
          profiles: {
            [senderId]: {
              displayName: input.sender.displayName.slice(0, 40),
              avatar: faceOf(input.sender.avatar),
              elo: Number(input.sender.elo) || 1500,
            },
            [targetId]: targetProfile!,
          },
          createdAt: now,
        };
        await social.putFriendship(friendship);
        await social.putRequest(reverseIncoming);
        return { ok: true as const, status: 'accepted' as const, request: reverseIncoming, friendship };
      }

      const waiting = (await social.pendingFor(targetId)).filter((r) => r.receiverId === targetId);
      if (waiting.length >= MAX_PENDING_INCOMING) {
        return { ok: false as const, error: 'Người chơi này đang có quá nhiều lời mời chờ duyệt.' };
      }

      const newReq: FriendRequestRecord = {
        id: `fr_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        senderId,
        receiverId: targetId,
        senderName: input.sender.displayName.slice(0, 40),
        senderAvatar: faceOf(input.sender.avatar),
        receiverName: targetProfile!.displayName,
        receiverAvatar: targetProfile!.avatar,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await social.putRequest(newReq);
      return { ok: true as const, status: 'pending' as const, request: newReq };
    });
  });
}

export async function respondToFriendRequest(
  store: StateStore,
  input: {
    userId: string;
    requestId: string;
    decision: 'accept' | 'decline' | 'cancel';
  },
  now = Date.now()
): Promise<
  | { ok: true; request: FriendRequestRecord; friendship?: FriendshipRecord }
  | { ok: false; error: string }
> {
  const social = socialOf(store);
  return runWithKeyLock(store, FRIENDSHIPS_KEY, async () => {
    return runWithKeyLock(store, FRIEND_REQUESTS_KEY, async () => {
      const found = await social.getRequest(input.requestId);
      const req = found && found.status === 'pending' ? found : null;
      if (!req) {
        return { ok: false as const, error: 'Lời mời kết bạn không tồn tại hoặc đã được xử lý.' };
      }

      if (input.decision === 'cancel') {
        if (req.senderId !== input.userId) {
          return { ok: false as const, error: 'Bạn không có quyền hủy lời mời này.' };
        }
        req.status = 'declined';
        req.updatedAt = now;
        await social.putRequest(req);
        return { ok: true as const, request: req };
      }

      if (req.receiverId !== input.userId) {
        return { ok: false as const, error: 'Bạn không có quyền phản hồi lời mời này.' };
      }

      if (input.decision === 'decline') {
        req.status = 'declined';
        req.updatedAt = now;
        await social.putRequest(req);
        return { ok: true as const, request: req };
      }

      // Accept
      req.status = 'accepted';
      req.updatedAt = now;
      const pairId = makeFriendshipId(req.senderId, req.receiverId);
      let friendship = await social.getFriendship(pairId);
      if (!friendship) {
        const [u1, u2] = [req.senderId, req.receiverId].sort() as [string, string];
        friendship = {
          id: pairId,
          userIds: [u1, u2],
          profiles: {
            [req.senderId]: {
              displayName: req.senderName,
              avatar: req.senderAvatar,
              username: req.senderUsername,
              elo: 1500,
            },
            [req.receiverId]: {
              displayName: req.receiverName,
              avatar: req.receiverAvatar,
              username: req.receiverUsername,
              elo: 1500,
            },
          },
          createdAt: now,
        };
        await social.putFriendship(friendship);
      }
      await social.putRequest(req);
      return { ok: true as const, request: req, friendship };
    });
  });
}

export async function removeFriend(
  store: StateStore,
  userId: string,
  friendUserId: string
): Promise<{ ok: true; removed: boolean }> {
  const pairId = makeFriendshipId(userId, friendUserId);
  return runWithKeyLock(store, FRIENDSHIPS_KEY, async () => ({
    ok: true as const,
    removed: await socialOf(store).deleteFriendship(pairId),
  }));
}

/** Which of the given room codes are on the open list (a private room never is). */
export type ListedCodes = (codes: string[]) => Promise<Set<string>>;

/** A presence code is whatever that person's client says; it is passed on only for a listed room. */
async function hideUnlisted(people: Array<{ roomCode?: string }>, listedCodes?: ListedCodes): Promise<void> {
  if (!listedCodes) return;
  const listed = await listedCodes([...new Set(people.flatMap((p) => p.roomCode ?? []))]);
  for (const p of people) if (p.roomCode && !listed.has(p.roomCode)) delete p.roomCode;
}

export async function getSocialOverview(
  store: StateStore,
  presence: PresenceTracker,
  userId: string,
  now = Date.now(),
  listedCodes?: ListedCodes
): Promise<SocialOverviewPayload> {
  const social = socialOf(store);
  const [friendships, requests] = await Promise.all([social.friendsOf(userId), social.pendingFor(userId)]);
  const friendIds = friendships
    .map((f) => (f.userIds[0] === userId ? f.userIds[1] : f.userIds[0]));
  const accMap = new Map<string, PublicAccountRecord>(
    (await findAccountsByIds(store, [...friendIds, ...requests.flatMap((r) => [r.senderId, r.receiverId])])).map((a) => [a.id, toPublicAccount(a)])
  );
  const named = (r: FriendRequestRecord) => ({
    ...toPublicFriendRequest(r),
    senderName: accMap.get(r.senderId)?.displayName ?? r.senderName,
    receiverName: accMap.get(r.receiverId)?.displayName ?? r.receiverName,
  });

  const friends: FriendWithPresence[] = [];
  for (const f of friendships) {
    if (!f.userIds.includes(userId)) continue;
    const otherId = f.userIds[0] === userId ? f.userIds[1] : f.userIds[0];
    const acc = accMap.get(otherId);
    const live = presence.getPresence(otherId, now);
    const storedProfile = f.profiles[otherId];
    const status: PresenceStatus = live?.status ?? 'offline';
    friends.push({
      userId: otherId,
      displayName: acc?.displayName ?? live?.displayName ?? storedProfile?.displayName ?? 'Player',
      avatar: live?.avatar ?? acc?.avatar ?? storedProfile?.avatar ?? '🐺',
      elo: acc?.elo ?? live?.elo ?? storedProfile?.elo ?? 1500,
      status,
      roomCode: status !== 'offline' ? live?.roomCode : undefined,
      lastSeenAt: live?.lastSeenAt ?? acc?.lastSeenAt ?? f.createdAt,
      friendsSince: f.createdAt,
    });
  }

  await hideUnlisted(friends, listedCodes);

  const statusRank: Record<PresenceStatus, number> = {
    in_lobby: 0,
    online: 1,
    in_match: 2,
    offline: 3,
  };
  friends.sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || b.lastSeenAt - a.lastSeenAt
  );

  const incomingRequests = requests
    .filter((r) => r.status === 'pending' && r.receiverId === userId)
    .sort((a, b) => b.createdAt - a.createdAt);
  const outgoingRequests = requests
    .filter((r) => r.status === 'pending' && r.senderId === userId)
    .sort((a, b) => b.createdAt - a.createdAt);

  const onlinePlayers = presence.listOnline(now);
  const onlineFriendCount = friends.filter((f) => f.status !== 'offline').length;

  return {
    friends,
    incomingRequests: incomingRequests.map(named),
    outgoingRequests: outgoingRequests.map(named),
    onlineFriendCount,
    totalOnlineCount: onlinePlayers.length,
  };
}

export async function searchSocialPlayers(
  store: StateStore,
  presence: PresenceTracker,
  viewerId: string,
  rawQuery: string,
  limit = 25,
  now = Date.now(),
  publicRoomCodes: ReadonlySet<string> = new Set(),
  listedCodes?: ListedCodes
): Promise<SocialSearchCandidate[]> {
  const q = rawQuery.trim().replace(/^@/, '').toLowerCase();
  const cappedLimit = Math.max(1, Math.min(50, Math.round(limit)));

  const social = socialOf(store);
  const [friendships, requests] = await Promise.all([social.friendsOf(viewerId), social.pendingFor(viewerId)]);

  const friendIds = new Set<string>();
  for (const f of friendships) {
    if (f.userIds.includes(viewerId)) {
      friendIds.add(f.userIds[0] === viewerId ? f.userIds[1] : f.userIds[0]);
    }
  }
  const outgoingByTarget = new Map<string, string>();
  const incomingBySender = new Map<string, string>();
  for (const r of requests) {
    if (r.status !== 'pending') continue;
    if (r.senderId === viewerId) outgoingByTarget.set(r.receiverId, r.id);
    if (r.receiverId === viewerId) incomingBySender.set(r.senderId, r.id);
  }

  const byUserId = new Map<string, SocialSearchCandidate>();

  const toRelation = (uid: string): { relation: SocialSearchCandidate['relation']; pendingRequestId?: string } => {
    if (uid === viewerId) return { relation: 'self' };
    if (friendIds.has(uid)) return { relation: 'friend' };
    if (outgoingByTarget.has(uid)) {
      return { relation: 'outgoing_pending', pendingRequestId: outgoingByTarget.get(uid) };
    }
    if (incomingBySender.has(uid)) {
      return { relation: 'incoming_pending', pendingRequestId: incomingBySender.get(uid) };
    }
    return { relation: 'none' };
  };

  // Top matches plus whoever is online (online players are always listed first); never the whole table.
  const onlineNow = presence.listOnline(now);
  // Offline accounts only answer to two letters or more: an empty search must not hand out the whole table.
  const matched =
    q.length < 2
      ? { accounts: [] }
      : await queryPublicAccounts(store, {
          q,
          sort: 'elo',
          limit: cappedLimit + 2, // +2: viewer and one spare are filtered out below
          offset: 0,
        });
  const onlineAccounts = (
    await findAccountsByIds(
      store,
      onlineNow.map((p) => p.userId)
    )
  ).map(toPublicAccount);
  const accountPool = new Map<string, PublicAccountRecord>();
  for (const pub of [...matched.accounts, ...onlineAccounts]) accountPool.set(pub.id, pub);

  for (const pub of accountPool.values()) {
    const live = presence.getPresence(pub.id, now);
    const rel = toRelation(pub.id);
    byUserId.set(pub.id, {
      userId: pub.id,
      displayName: pub.displayName,
      avatar: pub.avatar,
      elo: pub.elo,
      region: pub.region,
      status: live?.status ?? 'offline',
      roomCode: live?.status !== 'offline' ? live?.roomCode : undefined,
      lastSeenAt: live?.lastSeenAt ?? pub.lastSeenAt,
      relation: rel.relation,
      pendingRequestId: rel.pendingRequestId,
    });
  }

  for (const live of onlineNow) {
    if (byUserId.has(live.userId)) continue;
    const rel = toRelation(live.userId);
    byUserId.set(live.userId, {
      userId: live.userId,
      displayName: live.displayName,
      avatar: live.avatar,
      elo: live.elo,
      status: live.status,
      roomCode: live.roomCode,
      lastSeenAt: live.lastSeenAt,
      relation: rel.relation,
      pendingRequestId: rel.pendingRequestId,
    });
  }

  let candidates = Array.from(byUserId.values()).filter((c) => c.userId !== viewerId);
  if (q) {
    candidates = candidates.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.userId.toLowerCase() === q
    );
  }

  candidates.sort((a, b) => {
    const aOn = a.status !== 'offline' ? 0 : 1;
    const bOn = b.status !== 'offline' ? 0 : 1;
    if (aOn !== bOn) return aOn - bOn;
    return b.elo - a.elo || a.displayName.localeCompare(b.displayName);
  });

  // Strangers only learn of public lobbies; friends also of public rooms in a match. A private room: nobody.
  const page = candidates.slice(0, cappedLimit);
  await hideUnlisted(page.filter((c) => c.relation === 'friend'), listedCodes);
  return page.map((c) => {
    if (c.relation === 'friend') return c;
    const { lastSeenAt: _seen, roomCode, ...rest } = c;
    return roomCode && publicRoomCodes.has(roomCode) ? { ...rest, roomCode } : rest;
  });
}

export function buildMatchHistoryEntry(
  record: Omit<MatchHistoryRecord, 'id' | 'createdAt'> & { createdAt?: number }
): MatchHistoryRecord {
  const now = record.createdAt ?? Date.now();
  return {
    id: `mh_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    ownerId: record.ownerId.slice(0, 80),
    roomCode: record.roomCode ? record.roomCode.slice(0, 16) : undefined,
    mode: record.mode === 'online' || record.mode === 'gm' ? record.mode : 'ai_practice',
    biome: isValidMapBiome(record.biome) ? record.biome : 'san_dinh',
    roleId: String(record.roleId || 'villager').slice(0, 32),
    faction:
      record.faction === 'werewolves' || record.faction === 'third_party'
        ? record.faction
        : 'villagers',
    won: Boolean(record.won),
    eloDelta: Math.max(-100, Math.min(100, Math.round(Number(record.eloDelta) || 0))),
    ...(record.unrated ? { unrated: true } : {}),
    ...(record.draw ? { draw: true } : {}),
    rounds: Math.max(1, Math.min(50, Math.round(Number(record.rounds) || 1))),
    playerCount: Math.max(4, Math.min(20, Math.round(Number(record.playerCount) || 8))),
    createdAt: now,
  };
}

export async function recordMatchHistory(
  store: StateStore,
  record: Omit<MatchHistoryRecord, 'id' | 'createdAt'> & { createdAt?: number }
): Promise<MatchHistoryRecord> {
  const entry = buildMatchHistoryEntry(record);
  await socialOf(store).addMatch(entry);
  return entry;
}

export async function listMatchHistoryForUser(
  store: StateStore,
  ownerId: string,
  limit = 20,
  offset = 0
): Promise<{ records: MatchHistoryRecord[]; total: number; hasMore: boolean }> {
  const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
  const safeOffset = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.round(offset)));
  const { records, total } = await socialOf(store).listMatches(ownerId, safeLimit, safeOffset);
  return { records, total, hasMore: safeOffset + records.length < total };
}
