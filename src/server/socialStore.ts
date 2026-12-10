import { runWithKeyLock, type StateStore } from './stateStore.ts';
import {
  findAccountById,
  findAccountByUsername,
  findAccountsByIds,
  queryPublicAccounts,
  toPublicAccount,
  type PublicAccountRecord,
} from './auth.ts';

export type PresenceStatus = 'online' | 'in_lobby' | 'in_match' | 'offline';

export interface PresenceRecord {
  userId: string;
  username?: string;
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
  biome: 'forest' | 'frostpeak' | 'autumn' | 'cau_vang' | 'ha_long' | 'son_doong' | 'hoi_an';
  roleId: string;
  faction: 'villagers' | 'werewolves' | 'third_party';
  won: boolean;
  eloDelta: number;
  rounds: number;
  playerCount: number;
  createdAt: number;
}

export interface FriendWithPresence {
  userId: string;
  username?: string;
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
  username?: string;
  displayName: string;
  avatar: string;
  elo: number;
  region?: string;
  status: PresenceStatus;
  roomCode?: string;
  lastSeenAt: number;
  relation: 'self' | 'friend' | 'outgoing_pending' | 'incoming_pending' | 'none';
  pendingRequestId?: string;
}

export interface SocialOverviewPayload {
  friends: FriendWithPresence[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  onlinePlayers?: PresenceRecord[];
  onlineFriendCount: number;
  totalOnlineCount: number;
}

export type SocialSearchResult = SocialSearchCandidate;
export type SocialOverviewResponse = SocialOverviewPayload;

const FRIEND_REQUESTS_KEY = 'social/friend_requests';
const FRIENDSHIPS_KEY = 'social/friendships';
const MATCH_HISTORY_KEY = 'matches/history';

const MAX_FRIENDS_PER_USER = 200;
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
export class PresenceTracker {
  private entries = new Map<
    string,
    {
      record: PresenceRecord;
      wsConnections: number;
      httpHeartbeatExpiresAt: number;
    }
  >();

  markWsConnected(
    user: {
      userId: string;
      username?: string;
      displayName: string;
      avatar: string;
      elo?: number;
      roomCode?: string;
      status?: Exclude<PresenceStatus, 'offline'>;
    },
    now = Date.now()
  ): PresenceRecord {
    const existing = this.entries.get(user.userId);
    const nextWs = (existing?.wsConnections ?? 0) + 1;
    const record: PresenceRecord = {
      userId: user.userId,
      username: user.username ?? existing?.record.username,
      displayName: String(user.displayName || existing?.record.displayName || 'Player').slice(0, 40),
      avatar: String(user.avatar || existing?.record.avatar || '🐺').slice(0, 16),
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
      username?: string;
      elo?: number;
    },
    now = Date.now()
  ): PresenceRecord | null {
    const entry = this.entries.get(userId);
    if (!entry) return null;
    if (patch.displayName) entry.record.displayName = patch.displayName.slice(0, 40);
    if (patch.avatar) entry.record.avatar = patch.avatar.slice(0, 16);
    if (patch.username !== undefined) entry.record.username = patch.username;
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
      username?: string;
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
      username: user.username ?? existing?.record.username,
      displayName: String(user.displayName || existing?.record.displayName || 'Player').slice(0, 40),
      avatar: String(user.avatar || existing?.record.avatar || '🐺').slice(0, 16),
      elo: Number.isFinite(user.elo) ? Number(user.elo) : existing?.record.elo ?? 1500,
      status: user.status ?? 'online',
      roomCode: user.roomCode || undefined,
      lastSeenAt: now,
    };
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

async function loadFriendships(store: StateStore): Promise<FriendshipRecord[]> {
  const list = await store.getJSON<FriendshipRecord[]>(FRIENDSHIPS_KEY);
  return Array.isArray(list) ? list : [];
}

async function loadFriendRequests(store: StateStore): Promise<FriendRequestRecord[]> {
  const list = await store.getJSON<FriendRequestRecord[]>(FRIEND_REQUESTS_KEY);
  return Array.isArray(list) ? list : [];
}

export async function sendFriendRequest(
  store: StateStore,
  presence: PresenceTracker,
  input: {
    sender: { userId: string; displayName: string; avatar: string; username?: string; elo?: number };
    targetUserId?: string;
    targetUsername?: string;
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

  let targetId = input.targetUserId?.trim() || '';
  let targetProfile: { displayName: string; avatar: string; username?: string; elo: number } | null = null;

  if (!targetId && input.targetUsername) {
    const cleanUser = input.targetUsername.trim().replace(/^@/, '').toLowerCase();
    const matchedAcc = await findAccountByUsername(store, cleanUser);
    if (matchedAcc) {
      targetId = matchedAcc.id;
      targetProfile = {
        displayName: matchedAcc.displayName,
        avatar: matchedAcc.avatar,
        username: matchedAcc.username,
        elo: matchedAcc.elo,
      };
    } else {
      const matchedOnline = presence
        .listOnline(now)
        .find(
          (p) =>
            p.username?.toLowerCase() === cleanUser ||
            p.displayName.toLowerCase() === cleanUser
        );
      if (matchedOnline) {
        targetId = matchedOnline.userId;
        targetProfile = {
          displayName: matchedOnline.displayName,
          avatar: matchedOnline.avatar,
          username: matchedOnline.username,
          elo: matchedOnline.elo,
        };
      }
    }
  } else if (targetId) {
    const matchedAcc = await findAccountById(store, targetId);
    const live = presence.getPresence(targetId, now);
    if (matchedAcc) {
      targetProfile = {
        displayName: matchedAcc.displayName,
        avatar: matchedAcc.avatar,
        username: matchedAcc.username,
        elo: matchedAcc.elo,
      };
    } else if (live) {
      targetProfile = {
        displayName: live.displayName,
        avatar: live.avatar,
        username: live.username,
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

  return runWithKeyLock(store, FRIENDSHIPS_KEY, async () => {
    return runWithKeyLock(store, FRIEND_REQUESTS_KEY, async () => {
      const friendships = await loadFriendships(store);
      if (friendships.some((f) => f.id === pairId)) {
        return { ok: false as const, error: 'Hai bạn đã là bạn bè rồi.' };
      }

      const senderFriendCount = friendships.filter((f) => f.userIds.includes(senderId)).length;
      if (senderFriendCount >= MAX_FRIENDS_PER_USER) {
        return { ok: false as const, error: `Danh sách bạn bè đã đạt giới hạn tối đa (${MAX_FRIENDS_PER_USER}).` };
      }

      const requests = await loadFriendRequests(store);
      const alreadyOutgoing = requests.find(
        (r) => r.status === 'pending' && r.senderId === senderId && r.receiverId === targetId
      );
      if (alreadyOutgoing) {
        return { ok: false as const, error: 'Bạn đã gửi lời mời kết bạn cho người chơi này rồi.' };
      }

      // If target already sent us a pending request, auto-accept both sides into a friendship!
      const reverseIncoming = requests.find(
        (r) => r.status === 'pending' && r.senderId === targetId && r.receiverId === senderId
      );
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
              avatar: input.sender.avatar.slice(0, 16) || '🐺',
              username: input.sender.username,
              elo: Number(input.sender.elo) || 1500,
            },
            [targetId]: targetProfile!,
          },
          createdAt: now,
        };
        friendships.push(friendship);
        await store.setJSON(FRIENDSHIPS_KEY, friendships);
        await store.setJSON(FRIEND_REQUESTS_KEY, requests.slice(-MAX_STORED_REQUESTS));
        return { ok: true as const, status: 'accepted' as const, request: reverseIncoming, friendship };
      }

      const newReq: FriendRequestRecord = {
        id: `fr_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        senderId,
        receiverId: targetId,
        senderName: input.sender.displayName.slice(0, 40),
        senderAvatar: input.sender.avatar.slice(0, 16) || '🐺',
        senderUsername: input.sender.username,
        receiverName: targetProfile!.displayName,
        receiverAvatar: targetProfile!.avatar,
        receiverUsername: targetProfile!.username,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      requests.push(newReq);
      await store.setJSON(FRIEND_REQUESTS_KEY, requests.slice(-MAX_STORED_REQUESTS));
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
  return runWithKeyLock(store, FRIENDSHIPS_KEY, async () => {
    return runWithKeyLock(store, FRIEND_REQUESTS_KEY, async () => {
      const requests = await loadFriendRequests(store);
      const req = requests.find((r) => r.id === input.requestId && r.status === 'pending');
      if (!req) {
        return { ok: false as const, error: 'Lời mời kết bạn không tồn tại hoặc đã được xử lý.' };
      }

      if (input.decision === 'cancel') {
        if (req.senderId !== input.userId) {
          return { ok: false as const, error: 'Bạn không có quyền hủy lời mời này.' };
        }
        req.status = 'declined';
        req.updatedAt = now;
        await store.setJSON(FRIEND_REQUESTS_KEY, requests);
        return { ok: true as const, request: req };
      }

      if (req.receiverId !== input.userId) {
        return { ok: false as const, error: 'Bạn không có quyền phản hồi lời mời này.' };
      }

      if (input.decision === 'decline') {
        req.status = 'declined';
        req.updatedAt = now;
        await store.setJSON(FRIEND_REQUESTS_KEY, requests);
        return { ok: true as const, request: req };
      }

      // Accept
      req.status = 'accepted';
      req.updatedAt = now;
      const friendships = await loadFriendships(store);
      const pairId = makeFriendshipId(req.senderId, req.receiverId);
      let friendship = friendships.find((f) => f.id === pairId);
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
        friendships.push(friendship);
        await store.setJSON(FRIENDSHIPS_KEY, friendships);
      }
      await store.setJSON(FRIEND_REQUESTS_KEY, requests);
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
  return runWithKeyLock(store, FRIENDSHIPS_KEY, async () => {
    const friendships = await loadFriendships(store);
    const next = friendships.filter((f) => f.id !== pairId);
    const removed = next.length !== friendships.length;
    if (removed) {
      await store.setJSON(FRIENDSHIPS_KEY, next);
    }
    return { ok: true as const, removed };
  });
}

export async function getSocialOverview(
  store: StateStore,
  presence: PresenceTracker,
  userId: string,
  now = Date.now()
): Promise<SocialOverviewPayload> {
  const [friendships, requests] = await Promise.all([loadFriendships(store), loadFriendRequests(store)]);
  const friendIds = friendships
    .filter((f) => f.userIds.includes(userId))
    .map((f) => (f.userIds[0] === userId ? f.userIds[1] : f.userIds[0]));
  const accMap = new Map<string, PublicAccountRecord>(
    (await findAccountsByIds(store, friendIds)).map((a) => [a.id, toPublicAccount(a)])
  );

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
      username: acc?.username ?? live?.username ?? storedProfile?.username,
      displayName: live?.displayName ?? acc?.displayName ?? storedProfile?.displayName ?? 'Player',
      avatar: live?.avatar ?? acc?.avatar ?? storedProfile?.avatar ?? '🐺',
      elo: acc?.elo ?? live?.elo ?? storedProfile?.elo ?? 1500,
      status,
      roomCode: status !== 'offline' ? live?.roomCode : undefined,
      lastSeenAt: live?.lastSeenAt ?? acc?.lastSeenAt ?? f.createdAt,
      friendsSince: f.createdAt,
    });
  }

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
    incomingRequests,
    outgoingRequests,
    onlinePlayers,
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
  now = Date.now()
): Promise<SocialSearchCandidate[]> {
  const q = rawQuery.trim().replace(/^@/, '').toLowerCase();
  const cappedLimit = Math.max(1, Math.min(50, Math.round(limit)));

  const [friendships, requests] = await Promise.all([loadFriendships(store), loadFriendRequests(store)]);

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
  const matched = await queryPublicAccounts(store, {
    q,
    sort: 'elo',
    limit: cappedLimit + 2, // +2: viewer and one spare are filtered out below
    offset: 0,
    matchIdSubstring: true,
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
      username: pub.username,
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
      username: live.username,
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
        (c.username && c.username.toLowerCase().includes(q)) ||
        c.userId.toLowerCase().includes(q)
    );
  }

  candidates.sort((a, b) => {
    const aOn = a.status !== 'offline' ? 0 : 1;
    const bOn = b.status !== 'offline' ? 0 : 1;
    if (aOn !== bOn) return aOn - bOn;
    return b.elo - a.elo || b.lastSeenAt - a.lastSeenAt;
  });

  return candidates.slice(0, cappedLimit);
}

export async function getFriendUserIds(store: StateStore, userId: string): Promise<string[]> {
  const friendships = await loadFriendships(store);
  const ids: string[] = [];
  for (const f of friendships) {
    if (!f.userIds.includes(userId)) continue;
    ids.push(f.userIds[0] === userId ? f.userIds[1] : f.userIds[0]);
  }
  return ids;
}

export async function recordMatchHistory(
  store: StateStore,
  record: Omit<MatchHistoryRecord, 'id' | 'createdAt'> & { createdAt?: number }
): Promise<MatchHistoryRecord> {
  const now = record.createdAt ?? Date.now();
  const entry: MatchHistoryRecord = {
    id: `mh_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    ownerId: record.ownerId.slice(0, 80),
    roomCode: record.roomCode ? record.roomCode.slice(0, 16) : undefined,
    mode: record.mode === 'online' || record.mode === 'gm' ? record.mode : 'ai_practice',
    biome:
      record.biome === 'frostpeak' ||
      record.biome === 'autumn' ||
      record.biome === 'cau_vang' ||
      record.biome === 'ha_long' ||
      record.biome === 'son_doong' ||
      record.biome === 'hoi_an'
        ? record.biome
        : 'forest',
    roleId: String(record.roleId || 'villager').slice(0, 32),
    faction:
      record.faction === 'werewolves' || record.faction === 'third_party'
        ? record.faction
        : 'villagers',
    won: Boolean(record.won),
    eloDelta: Math.max(-100, Math.min(100, Math.round(Number(record.eloDelta) || 0))),
    rounds: Math.max(1, Math.min(50, Math.round(Number(record.rounds) || 1))),
    playerCount: Math.max(4, Math.min(20, Math.round(Number(record.playerCount) || 8))),
    createdAt: now,
  };

  await runWithKeyLock(store, MATCH_HISTORY_KEY, async () => {
    const existing = (await store.getJSON<MatchHistoryRecord[]>(MATCH_HISTORY_KEY)) || [];
    existing.push(entry);
    await store.setJSON(MATCH_HISTORY_KEY, existing.slice(-MAX_STORED_MATCH_RECORDS));
  });

  return entry;
}

export async function listMatchHistoryForUser(
  store: StateStore,
  ownerId: string,
  limit = 20,
  offset = 0
): Promise<{ records: MatchHistoryRecord[]; total: number; hasMore: boolean }> {
  const all = (await store.getJSON<MatchHistoryRecord[]>(MATCH_HISTORY_KEY)) || [];
  const mine = all
    .filter((m) => m.ownerId === ownerId)
    .sort((a, b) => b.createdAt - a.createdAt);
  const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
  const safeOffset = Math.max(0, Math.round(offset));
  const records = mine.slice(safeOffset, safeOffset + safeLimit);
  return {
    records,
    total: mine.length,
    hasMore: safeOffset + records.length < mine.length,
  };
}
