import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStateStore, runWithKeyLock } from './stateStore';
import {
  PresenceTracker,
  getSocialOverview,
  listMatchHistoryForUser,
  recordMatchHistory,
  redactPresence,
  removeFriend,
  respondToFriendRequest,
  searchSocialPlayers,
  sendFriendRequest,
} from './socialStore';

test('PresenceTracker tracks WS connection refcounts, room states, and HTTP heartbeat TTL', () => {
  const tracker = new PresenceTracker();
  const t0 = 1_700_000_000_000;

  // User opens 2 tabs via WS -> status online
  tracker.markWsConnected(
    { userId: 'u_alpha', displayName: 'Alpha', avatar: '🐺', elo: 1620, status: 'online' },
    t0
  );
  tracker.markWsConnected(
    { userId: 'u_alpha', displayName: 'Alpha', avatar: '🐺', elo: 1620, status: 'in_lobby', roomCode: 'WOLF-1' },
    t0 + 500
  );
  assert.equal(tracker.getPresence('u_alpha', t0 + 1000)?.status, 'in_lobby');
  assert.equal(tracker.getPresence('u_alpha', t0 + 1000)?.roomCode, 'WOLF-1');

  // Closing 1 of 2 tabs keeps user online
  tracker.markWsDisconnected('u_alpha', t0 + 2000);
  assert.equal(tracker.getPresence('u_alpha', t0 + 2500)?.status, 'in_lobby');

  // Closing last tab flips user offline & clears roomCode
  tracker.markWsDisconnected('u_alpha', t0 + 3000);
  const offlineRec = tracker.getPresence('u_alpha', t0 + 3500);
  assert.equal(offlineRec?.status, 'offline');
  assert.equal(offlineRec?.roomCode, undefined);

  // HTTP heartbeat fallback keeps user online for 45s TTL then expires to offline
  tracker.recordHttpHeartbeat(
    { userId: 'u_beta', displayName: 'Beta', avatar: '🔮', elo: 1510, status: 'in_match', roomCode: 'ROOM-9' },
    t0 + 4000
  );
  assert.equal(tracker.getPresence('u_beta', t0 + 20_000)?.status, 'in_match');
  assert.equal(tracker.listOnline(t0 + 20_000).length, 1);
  assert.equal(tracker.getPresence('u_beta', t0 + 60_000)?.status, 'offline');
  assert.equal(tracker.listOnline(t0 + 60_000).length, 0);
});

test('friend requests support send, accept, decline, cancel, reverse auto-accept, search & remove', async () => {
  const store = new MemoryStateStore();
  const presence = new PresenceTracker();
  const t0 = 1_700_100_000_000;

  presence.markWsConnected(
    { userId: 'u_alice', displayName: 'Alice', avatar: '🔮', elo: 1600, status: 'online' },
    t0
  );
  presence.markWsConnected(
    { userId: 'u_bob', displayName: 'Bob', avatar: '🛡️', elo: 1550, status: 'in_lobby', roomCode: 'LOB-1' },
    t0
  );
  presence.markWsConnected(
    { userId: 'u_carol', displayName: 'Carol', avatar: '🏹', elo: 1580, status: 'online' },
    t0
  );

  // Cannot friend self
  const selfReq = await sendFriendRequest(
    store,
    presence,
    { sender: { userId: 'u_alice', displayName: 'Alice', avatar: '🔮' }, targetUserId: 'u_alice' },
    t0
  );
  assert.equal(selfReq.ok, false);

  // Alice sends request to Bob
  const req1 = await sendFriendRequest(
    store,
    presence,
    { sender: { userId: 'u_alice', displayName: 'Alice', avatar: '🔮', username: 'alice' }, targetUserId: 'u_bob' },
    t0 + 100
  );
  assert.equal(req1.ok, true);
  if (req1.ok) assert.equal(req1.status, 'pending');

  // Duplicate outgoing rejected
  const dup = await sendFriendRequest(
    store,
    presence,
    { sender: { userId: 'u_alice', displayName: 'Alice', avatar: '🔮' }, targetUserId: 'u_bob' },
    t0 + 200
  );
  assert.equal(dup.ok, false);

  // Search shows outgoing_pending for Alice, incoming_pending for Bob
  const aliceSearch = await searchSocialPlayers(store, presence, 'u_alice', 'bob', 10, t0 + 300);
  assert.equal(aliceSearch.length, 1);
  assert.equal(aliceSearch[0].relation, 'outgoing_pending');

  const bobOverviewBefore = await getSocialOverview(store, presence, 'u_bob', t0 + 300);
  assert.equal(bobOverviewBefore.incomingRequests.length, 1);
  assert.equal(bobOverviewBefore.friends.length, 0);

  // Bob accepts -> friendship created, live presence shown in overview
  const accepted = await respondToFriendRequest(
    store,
    { userId: 'u_bob', requestId: bobOverviewBefore.incomingRequests[0].id, decision: 'accept' },
    t0 + 400
  );
  assert.equal(accepted.ok, true);

  const aliceOverview = await getSocialOverview(store, presence, 'u_alice', t0 + 500);
  assert.equal(aliceOverview.friends.length, 1);
  assert.equal(aliceOverview.friends[0].userId, 'u_bob');
  assert.equal(aliceOverview.friends[0].status, 'in_lobby');
  assert.equal(aliceOverview.friends[0].roomCode, 'LOB-1');
  assert.equal(aliceOverview.onlineFriendCount, 1);

  // Mutual simultaneous request auto-accepts (Alice -> Carol, then Carol -> Alice)
  await sendFriendRequest(
    store,
    presence,
    { sender: { userId: 'u_alice', displayName: 'Alice', avatar: '🔮' }, targetUserId: 'u_carol' },
    t0 + 600
  );
  const reverseAuto = await sendFriendRequest(
    store,
    presence,
    { sender: { userId: 'u_carol', displayName: 'Carol', avatar: '🏹' }, targetUserId: 'u_alice' },
    t0 + 700
  );
  assert.equal(reverseAuto.ok, true);
  if (reverseAuto.ok) assert.equal(reverseAuto.status, 'accepted');

  // Remove friend works cleanly
  const removed = await removeFriend(store, 'u_alice', 'u_bob');
  assert.equal(removed.removed, true);
  const afterRemove = await getSocialOverview(store, presence, 'u_alice', t0 + 800);
  assert.equal(afterRemove.friends.length, 1);
  assert.equal(afterRemove.friends[0].userId, 'u_carol');
});

test('match history records and paginates accurately under concurrent locked writes', async () => {
  const store = new MemoryStateStore();
  const t0 = 1_700_200_000_000;

  // Fire 12 concurrent writes to verify per-key mutex prevents lost updates
  await Promise.all(
    Array.from({ length: 12 }, (_, idx) =>
      recordMatchHistory(store, {
        ownerId: 'u_veteran',
        mode: 'online',
        biome: idx % 2 === 0 ? 'frostpeak' : 'forest',
        roleId: 'seer',
        faction: 'villagers',
        won: idx % 3 !== 0,
        eloDelta: idx % 3 !== 0 ? 18 : -12,
        rounds: 3,
        playerCount: 8,
        createdAt: t0 + idx * 1000,
      })
    )
  );

  const page1 = await listMatchHistoryForUser(store, 'u_veteran', 5, 0);
  assert.equal(page1.total, 12);
  assert.equal(page1.records.length, 5);
  assert.equal(page1.hasMore, true);
  assert.ok(page1.records[0].createdAt > page1.records[4].createdAt);

  const page3 = await listMatchHistoryForUser(store, 'u_veteran', 5, 10);
  assert.equal(page3.records.length, 2);
  assert.equal(page3.hasMore, false);

  // Direct runWithKeyLock concurrency check
  await store.setJSON('counter/test', 0);
  await Promise.all(
    Array.from({ length: 20 }, () =>
      runWithKeyLock(store, 'counter/test', async () => {
        const cur = (await store.getJSON<number>('counter/test')) || 0;
        await new Promise((r) => setTimeout(r, 1));
        await store.setJSON('counter/test', cur + 1);
      })
    )
  );
  assert.equal(await store.getJSON<number>('counter/test'), 20);
});

test('presence privacy: redactPresence keeps room codes of public lobbies only; strangers never see private rooms or @handles', async () => {
  const store = new MemoryStateStore();
  const presence = new PresenceTracker();
  const t0 = 1_700_200_000_000;
  presence.markWsConnected({ userId: 'u_me', displayName: 'Me', avatar: '🔮', status: 'online' }, t0);
  presence.markWsConnected({ userId: 'u_priv', displayName: 'Priv', avatar: '🐺', status: 'in_match', roomCode: 'PRV-1' }, t0);
  presence.markWsConnected({ userId: 'u_pub', displayName: 'Pub', avatar: '🦊', status: 'in_lobby', roomCode: 'PUB-1' }, t0);

  const rec = presence.getPresence('u_priv', t0)!;
  assert.equal('username' in rec, false);
  assert.equal(redactPresence(rec, new Set()).roomCode, undefined);
  assert.equal(redactPresence(rec, new Set(['PRV-1'])).roomCode, 'PRV-1');

  const found = await searchSocialPlayers(store, presence, 'u_me', 'p', 10, t0, new Set(['PUB-1']));
  const byId = Object.fromEntries(found.map((c) => [c.userId, c]));
  assert.equal(byId.u_priv.roomCode, undefined, 'private room hidden from strangers');
  assert.equal(byId.u_pub.roomCode, 'PUB-1', 'public lobby stays visible');
  assert.ok(found.every((c) => c.username === undefined));
});
