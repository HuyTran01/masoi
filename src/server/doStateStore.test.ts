import test from 'node:test';
import assert from 'node:assert/strict';
import { DoStateStore, type DurableObjectStorageLike } from './doStateStore.ts';

function createFakeStorage(backing = new Map<string, unknown>()): DurableObjectStorageLike {
  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const val = backing.get(key);
      return val === undefined ? undefined : (structuredClone(val) as T);
    },
    async put<T = unknown>(key: string, value: T): Promise<void> {
      backing.set(key, structuredClone(value));
    },
    async delete(key: string): Promise<boolean> {
      return backing.delete(key);
    },
    async list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>> {
      const prefix = options?.prefix ?? '';
      const out = new Map<string, T>();
      for (const [k, v] of backing.entries()) {
        if (k.startsWith(prefix)) {
          out.set(k, structuredClone(v) as T);
        }
      }
      return out;
    },
  } as unknown as DurableObjectStorageLike;
}

test('DoStateStore prefixes keys with store: and supports get/set/setJSONIfNew/listKeys/delete', async () => {
  const backing = new Map<string, unknown>();
  // Unprefixed DO keys (like rooms/snapshot) must remain untouched and invisible to listKeys
  backing.set('rooms/snapshot', { version: 1, savedAt: 123 });
  const store = new DoStateStore(createFakeStorage(backing));

  assert.equal(store.kind, 'durable-object');
  assert.equal(await store.getJSON('missing/key'), null);

  await store.setJSON('accounts/list', [{ id: 'acc_1', elo: 1500 }]);
  assert.equal(backing.has('store:accounts/list'), true);
  assert.deepEqual(await store.getJSON('accounts/list'), [{ id: 'acc_1', elo: 1500 }]);

  // setJSONIfNew inserts when missing, rejects when present, and handles concurrent calls safely
  const [r1, r2] = await Promise.all([
    store.setJSONIfNew('meta/session_secret', { secret: 'first' }),
    store.setJSONIfNew('meta/session_secret', { secret: 'second' }),
  ]);
  assert.equal(r1, true);
  assert.equal(r2, false);
  assert.deepEqual(await store.getJSON('meta/session_secret'), { secret: 'first' });

  // Null values still count as existing for setJSONIfNew
  assert.equal(await store.setJSONIfNew('meta/null_entry', null), true);
  assert.equal(await store.setJSONIfNew('meta/null_entry', 'later'), false);

  await store.setJSON('social/u1', { friends: ['u2'] });
  await store.setJSON('social/u2', { friends: ['u1'] });
  await store.setJSON('matches/m1', { winner: 'villagers' });

  const socialKeys = await store.listKeys('social/');
  assert.deepEqual(socialKeys.sort(), ['social/u1', 'social/u2']);
  const allKeys = await store.listKeys('');
  assert.equal(allKeys.includes('rooms/snapshot'), false);
  assert.equal(allKeys.includes('social/u1'), true);

  await store.delete('social/u1');
  assert.equal(await store.getJSON('social/u1'), null);
  assert.deepEqual(await store.listKeys('social/'), ['social/u2']);
});

// ---- DoRoomSnapshotStore (per-room snapshot keys) ----
import { DoRoomSnapshotStore } from './doStateStore.ts';
import type { DiskSnapshotPayload } from './realtimeCore.ts';

function createCountingStorage(backing = new Map<string, unknown>()) {
  const stats = { puts: 0, deletes: 0, failNextPut: false };
  const storage = {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const v = backing.get(key);
      return v === undefined ? undefined : (structuredClone(v) as T);
    },
    async put(a: unknown, b?: unknown): Promise<void> {
      if (stats.failNextPut) {
        stats.failNextPut = false;
        throw new Error('boom');
      }
      if (typeof a === 'string') {
        backing.set(a, structuredClone(b));
        stats.puts += 1;
      } else {
        for (const [k, v] of Object.entries(a as Record<string, unknown>)) backing.set(k, structuredClone(v));
        stats.puts += 1;
      }
    },
    async delete(a: unknown): Promise<boolean | number> {
      stats.deletes += 1;
      if (Array.isArray(a)) {
        let n = 0;
        for (const k of a) if (backing.delete(k)) n += 1;
        return n;
      }
      return backing.delete(a as string);
    },
    async list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>> {
      const out = new Map<string, T>();
      for (const [k, v] of backing) if (k.startsWith(options?.prefix ?? '')) out.set(k, structuredClone(v) as T);
      return out;
    },
  } as unknown as DurableObjectStorageLike;
  return { storage, backing, stats };
}

const online = (code: string, pad = 0) =>
  ({ room: { code, updatedAt: 1, pad: 'x'.repeat(pad) }, matchState: null, playerSecrets: {}, kickedSecrets: {}, recentProps: [] }) as never;
const gm = (code: string) => ({ room: { code, updatedAt: 1 }, hostSecret: 's', playerTokens: {} }) as never;
const payload = (onlineRooms: unknown[], gmRooms: unknown[] = [], savedAt = 1000) =>
  ({ version: 1, savedAt, onlineRooms, gmRooms }) as DiskSnapshotPayload;

test('DoRoomSnapshotStore writes per-room keys, skips unchanged rooms, deletes removed rooms only', async () => {
  const { storage, backing, stats } = createCountingStorage();
  const s = new DoRoomSnapshotStore(storage);
  await s.save(payload([online('AAA'), online('BBB')], [gm('GM1')]));
  assert.deepEqual([...backing.keys()].sort(), ['gm:GM1', 'room:AAA', 'room:BBB']);

  const before = stats.puts;
  await s.save(payload([online('AAA'), online('BBB')], [gm('GM1')]));
  assert.equal(stats.puts, before, 'unchanged payload must not write');

  await s.save(payload([online('AAA')], [gm('GM1')]));
  assert.deepEqual([...backing.keys()].sort(), ['gm:GM1', 'room:AAA']);
});

test('DoRoomSnapshotStore restores on cold start and stale keys are cleaned by next save', async () => {
  const { storage, backing } = createCountingStorage();
  await new DoRoomSnapshotStore(storage).save(payload([online('AAA'), online('OLD')], [gm('GM1')], 5000));

  const s2 = new DoRoomSnapshotStore(storage);
  const snap = await s2.loadInitialSnapshot();
  assert.equal(snap?.savedAt, 5000);
  assert.equal(snap?.onlineRooms?.length, 2);
  assert.equal(snap?.gmRooms?.length, 1);

  await s2.save(payload([online('AAA')], [gm('GM1')])); // OLD was expired/skipped by import
  assert.equal(backing.has('room:OLD'), false);
});

test('DoRoomSnapshotStore migrates legacy blob once and keeps the blob for rollback', async () => {
  const backing = new Map<string, unknown>();
  backing.set('rooms/snapshot', payload([online('AAA')], [gm('GM1')], 777));
  const { storage } = createCountingStorage(backing);

  const snap = await new DoRoomSnapshotStore(storage).loadInitialSnapshot();
  assert.equal(snap?.onlineRooms?.length, 1);
  assert.equal(backing.has('room:AAA'), true);
  assert.equal(backing.has('gm:GM1'), true);
  assert.equal(backing.has('meta:rooms_split_v1'), true);
  assert.equal(backing.has('rooms/snapshot'), true, 'legacy blob kept for rollback');

  // Rooms removed later must not resurrect from the legacy blob on the next cold start.
  const s = new DoRoomSnapshotStore(storage);
  await s.loadInitialSnapshot();
  await s.save(payload([], []));
  const again = await new DoRoomSnapshotStore(storage).loadInitialSnapshot();
  assert.equal(again, null);
});

test('DoRoomSnapshotStore blob mode reads and writes the legacy key', async () => {
  const { storage, backing } = createCountingStorage();
  const s = new DoRoomSnapshotStore(storage, { mode: 'blob' });
  assert.equal(await s.loadInitialSnapshot(), null);
  await s.save(payload([online('AAA')]));
  assert.equal(backing.has('rooms/snapshot'), true);
  assert.equal(backing.has('room:AAA'), false);
  assert.equal((await new DoRoomSnapshotStore(storage, { mode: 'blob' }).loadInitialSnapshot())?.onlineRooms?.length, 1);
});

test('DoRoomSnapshotStore persists >1.9MB total across rooms and retries after a failed write', async () => {
  const { storage, backing, stats } = createCountingStorage();
  const s = new DoRoomSnapshotStore(storage);
  const rooms = Array.from({ length: 5 }, (_, i) => online(`R${i}`, 600_000));
  stats.failNextPut = true;
  await s.save(payload(rooms)); // fails, logged, state not committed
  assert.equal(backing.size, 0);
  await s.save(payload(rooms)); // retry writes everything
  assert.equal([...backing.keys()].filter((k) => k.startsWith('room:')).length, 5);
});

// ---- DoSqliteAccountsStore (real SQLite via node:sqlite) ----
import { DatabaseSync } from 'node:sqlite';
import { createApiRouter } from './apiRouter.ts';
import { applyOnlineMatchEloUpdates, DEMO_ACCOUNT_IDS, type DatabaseAccountRecord } from './auth.ts';
import { getSocialOverview, PresenceTracker, searchSocialPlayers, sendFriendRequest } from './socialStore.ts';

function createSqliteStorage(backing = new Map<string, unknown>(), db = new DatabaseSync(':memory:')) {
  const base = createFakeStorage(backing) as unknown as Record<string, unknown>;
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const stmts = query.split(';').map((q) => q.trim()).filter(Boolean);
      let rows: Record<string, unknown>[] = [];
      for (const q of stmts) {
        const st = db.prepare(q);
        if (/^\s*(SELECT|PRAGMA)/i.test(q)) rows = st.all(...(bindings as never[])) as never;
        else st.run(...(bindings as never[]));
      }
      return { toArray: () => rows, one: () => rows[0] };
    },
  };
  let depth = 0;
  const storage = {
    ...base,
    sql,
    transactionSync<T>(fn: () => T): T {
      if (depth++ > 0) {
        try {
          return fn();
        } finally {
          depth--;
        }
      }
      db.exec('BEGIN');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  } as unknown as DurableObjectStorageLike;
  return { storage, backing, db };
}

async function makeSqliteStore(backing?: Map<string, unknown>, opts?: { accountsBackend?: 'sqlite' | 'kv' }) {
  const { storage, backing: b, db } = createSqliteStorage(backing);
  const store = new DoStateStore(storage, opts);
  await store.ready;
  return { store, backing: b, db, storage };
}

const post = (path: string, body: unknown, token?: string) =>
  new Request(`http://x${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

test('SQLite accounts: register, case-insensitive duplicate, login, me, update never touch accounts/list', async () => {
  const { store, backing, db } = await makeSqliteStore();
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  const reg = await router.handleRequest(
    post('/api/accounts/register', { username: 'Alice', password: 'secret123', displayName: 'Nguyễn Văn A', region: 'VN' })
  );
  assert.equal(reg.status, 200);
  const { token, account } = (await reg.json()) as { token: string; account: { id: string } };
  const dup = await router.handleRequest(
    post('/api/accounts/register', { username: 'ALICE', password: 'secret123', displayName: 'Other' })
  );
  assert.equal(dup.status, 409);

  assert.equal((await router.handleRequest(post('/api/accounts/login', { username: 'alice', password: 'wrong!!' }))).status, 401);
  assert.equal((await router.handleRequest(post('/api/accounts/login', { username: 'ALICE', password: 'secret123' }))).status, 200);

  const me = await router.handleRequest(new Request('http://x/api/accounts/me', { headers: { authorization: `Bearer ${token}` } }));
  assert.equal(((await me.json()) as { account: { id: string } }).account.id, account.id);

  const upd = await router.handleRequest(post('/api/accounts/update', { bio: 'xin chào' }, token));
  assert.equal(((await upd.json()) as { account: { bio: string } }).account.bio, 'xin chào');

  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }).n, 1);
  assert.equal(backing.has('store:accounts/list'), false);
});

test('SQLite accounts: legacy SHA-256 hash is rehashed on login', async () => {
  const { store } = await makeSqliteStore();
  const crypto = await import('node:crypto');
  const legacy = crypto.createHash('sha256').update('werewolf3d_salt_v1:oldsecret99').digest('hex');
  const now = Date.now();
  await store.accounts!.create({
    id: 'acc_old_1', username: 'oldie', passwordHash: legacy, displayName: 'Old', avatar: '🐺',
    region: 'VN', elo: 1500, matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
  });
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  assert.equal((await router.handleRequest(post('/api/accounts/login', { username: 'oldie', password: 'oldsecret99' }))).status, 200);
  assert.ok((await store.accounts!.getById('acc_old_1'))!.passwordHash.startsWith('scrypt:'));
});

test('SQLite accounts: list filters, unicode + long search, sorts, pagination, username stripped', async () => {
  const { store } = await makeSqliteStore();
  const now = Date.now();
  const mk = (i: number, over: Partial<DatabaseAccountRecord> = {}): DatabaseAccountRecord => ({
    id: `acc_p${i}`, username: `player${i}`, passwordHash: 'x', displayName: `Người Chơi ${i}`, avatar: '🐺',
    region: i % 2 ? 'SEA' : 'VN', elo: 1500 + i, matchesPlayed: 0, wins: i, createdAt: now, updatedAt: now, lastSeenAt: now + i, ...over,
  });
  for (let i = 0; i < 6; i++) await store.accounts!.create(mk(i));
  await store.accounts!.create(mk(9, { displayName: 'Nguyễn Hoàng ' + 'x'.repeat(80) }));
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  const list = async (qs: string) =>
    (await (await router.handleRequest(new Request(`http://x/api/accounts/list?${qs}`))).json()) as {
      accounts: Array<{ displayName: string; id?: string; username?: string }>; total: number; hasMore: boolean;
    };

  const all = await list('limit=100');
  assert.equal(all.total, 7);
  assert.ok(all.accounts[0].displayName.startsWith('Nguyễn Hoàng'), 'elo desc');
  assert.equal('username' in all.accounts[0], false);
  assert.equal('id' in all.accounts[0], false);
  assert.deepEqual((await list('region=SEA&limit=100')).accounts.map((a) => a.displayName.slice(0, 14)).sort(), ['Nguyễn Hoàng x', 'Người Chơi 1', 'Người Chơi 3', 'Người Chơi 5']);
  assert.equal((await list('played=1')).total, 0, 'nobody has a rated match yet');
  assert.equal((await list('q=' + encodeURIComponent('nguyễn'))).total, 1);
  assert.equal((await list('q=' + encodeURIComponent('nguyễn hoàng ' + 'x'.repeat(70)))).total, 1, 'long q (>50 bytes) must work');
  assert.equal((await list('q=100%25')).total, 0, '% is literal, not a wildcard');
  const page = await list('limit=3&offset=3');
  assert.equal(page.accounts.length, 3);
  assert.equal(page.hasMore, true);
  assert.ok((await list('sort=recent&limit=1')).accounts[0].displayName.startsWith('Nguyễn Hoàng'));
});

test('SQLite accounts: ELO updates apply stats atomically', async () => {
  const { store } = await makeSqliteStore();
  const now = Date.now();
  for (const id of ['acc_a', 'acc_b']) {
    await store.accounts!.create({
      id, username: id, passwordHash: 'x', displayName: id, avatar: '🐺', region: 'VN', elo: 1600,
      matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
    });
  }
  await applyOnlineMatchEloUpdates(store, [
    { userId: 'acc_a', delta: 20, won: true, faction: 'werewolves', roleId: 'werewolf' },
    { userId: 'acc_b', delta: -15, won: false },
    { userId: 'guest_x', delta: 99, won: true },
  ]);
  const a = (await store.accounts!.getById('acc_a'))!;
  const b = (await store.accounts!.getById('acc_b'))!;
  assert.deepEqual([a.elo, a.matchesPlayed, a.wins, a.stats?.wolfWins, a.stats?.rolesPlayed.werewolf], [1620, 1, 1, 1, 1]);
  assert.deepEqual([b.elo, b.matchesPlayed, b.wins], [1585, 1, 0]);
});

test('SQLite accounts: social overview/search/friend request use row lookups (>100 friends)', async () => {
  const { store } = await makeSqliteStore();
  const now = Date.now();
  for (let i = 0; i < 150; i++) {
    await store.accounts!.create({
      id: `acc_f${i}`, username: `f${i}`, passwordHash: 'x', displayName: `Friend ${i}`, avatar: '🐺', region: 'VN',
      elo: 1500 + i, matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
    });
  }
  for (let i = 0; i < 150; i++) {
    await store.social!.putFriendship({ id: `acc_f${i}__u_me`, userIds: [`acc_f${i}`, 'u_me'], profiles: {}, createdAt: now });
  }
  const presence = new PresenceTracker();
  const overview = await getSocialOverview(store, presence, 'u_me', now);
  assert.equal(overview.friends.length, 150);
  assert.equal(overview.friends.every((f) => f.username?.startsWith('f')), true);

  const found = await searchSocialPlayers(store, presence, 'u_me', 'friend 14', 5, now);
  assert.ok(found.length > 0 && found.length <= 5);
  assert.ok(found.every((c) => c.displayName.toLowerCase().includes('friend 14')));

  await store.accounts!.create({
    id: 'acc_stranger', username: 'stranger', passwordHash: 'x', displayName: 'Stranger', avatar: '🐺', region: 'VN',
    elo: 1500, matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
  });
  const req = await sendFriendRequest(store, presence, {
    sender: { userId: 'u_me', displayName: 'Me', avatar: '🐺' },
    targetUsername: '@STRANGER',
  });
  assert.equal(req.ok, true, JSON.stringify(req));
});

test('SQLite accounts: one-time legacy import purges demo/draft, keeps legacy array, no re-import', async () => {
  const backing = new Map<string, unknown>();
  const now = Date.now();
  const mk = (id: string, username: string): DatabaseAccountRecord => ({
    id, username, passwordHash: 'x', displayName: username, avatar: '🐺', region: 'VN', elo: 1500,
    matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
  });
  backing.set('store:accounts/list', [mk(DEMO_ACCOUNT_IDS[0], 'huy132001'), mk('acc_real', 'real')]);
  const shared = createSqliteStorage(backing);
  const s1 = new DoStateStore(shared.storage);
  await s1.ready;
  assert.deepEqual((await s1.accounts!.listAll()).map((a) => a.id), ['acc_real']);
  assert.equal((backing.get('store:accounts/list') as unknown[]).length, 2, 'legacy array untouched');

  // Account created after migration must not be wiped by a second cold start over the same db.
  await s1.accounts!.create(mk('acc_new', 'newbie'));
  const s2 = new DoStateStore(shared.storage);
  await s2.ready;
  assert.deepEqual((await s2.accounts!.listAll()).map((a) => a.id).sort(), ['acc_new', 'acc_real']);
});

test("DoStateStore accountsBackend 'kv' keeps legacy accounts/list array", async () => {
  const { store, backing } = await makeSqliteStore(undefined, { accountsBackend: 'kv' });
  assert.equal(store.accounts, undefined);
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  const reg = await router.handleRequest(post('/api/accounts/register', { username: 'kvuser', password: 'secret123', displayName: 'KV User' }));
  assert.equal(reg.status, 200);
  assert.equal((backing.get('store:accounts/list') as unknown[]).length, 1);
});

import { DoHubDirectoryStore } from './doStateStore.ts';

test('DoHubDirectoryStore tracks open rooms, prunes TTL, and deduplicates ELO by matchKey', async () => {
  const { storage, store } = await (async () => {
    const { store: s, storage: st } = await makeSqliteStore();
    return { store: s, storage: st };
  })();
  const dir = new DoHubDirectoryStore(storage);
  const now = Date.now();
  dir.upsertOpenRoom({ code: 'RM1', hostName: 'A', playerCount: 2, humanCount: 1, connectedHumanCount: 1, villageSize: 8, status: 'waiting', updatedAt: now });
  dir.upsertOpenRoom({ code: 'OLD', hostName: 'B', playerCount: 1, humanCount: 1, connectedHumanCount: 1, villageSize: 8, status: 'waiting', updatedAt: now - 3 * 60 * 60 * 1000 });
  assert.deepEqual(dir.listOpenRooms(now).map((r) => r.code), ['RM1']);
  dir.removeOpenRoom('RM1');
  assert.deepEqual(dir.listOpenRooms(now), []);

  await store.accounts!.create({
    id: 'acc_elo1', username: 'elo1', passwordHash: 'x', displayName: 'Elo 1', avatar: '🐺', region: 'VN',
    elo: 1600, matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
  });
  const sqlite = store.accounts as import('./doStateStore.ts').DoSqliteAccountsStore;
  const first = dir.applyEloIdempotent('RM1:100:1', () => sqlite.applyEloUpdatesSync([{ userId: 'acc_elo1', delta: 25, won: true }], now), now);
  const dup = dir.applyEloIdempotent('RM1:100:1', () => sqlite.applyEloUpdatesSync([{ userId: 'acc_elo1', delta: 25, won: true }], now), now);
  const rematch = dir.applyEloIdempotent('RM1:100:2', () => sqlite.applyEloUpdatesSync([{ userId: 'acc_elo1', delta: -10, won: false }], now), now);
  assert.deepEqual([first, dup, rematch], [true, false, true]);
  assert.equal((await store.accounts!.getById('acc_elo1'))!.elo, 1615);
});


test('DoSqliteSocialStore: one-time KV migration, row ops, 50-match cap per user, 30-day elo_applied prune', async () => {
  const backing = new Map<string, unknown>();
  const now = Date.now();
  backing.set('store:social/friendships', [{ id: 'a__b', userIds: ['a', 'b'], profiles: {}, createdAt: now }]);
  backing.set('store:social/friend_requests', [
    { id: 'fr1', senderId: 'a', receiverId: 'c', senderName: 'A', senderAvatar: '🐺', receiverName: 'C', receiverAvatar: '🐺', status: 'pending', createdAt: now, updatedAt: now },
  ]);
  const { store, db } = await makeSqliteStore(backing);
  const social = store.social!;
  assert.equal((await social.friendsOf('a')).length, 1, 'legacy friendship imported');
  assert.equal((await social.findPending('a', 'c'))?.id, 'fr1');
  assert.equal(backing.has('store:social/friendships'), true, 'legacy blob kept for rollback');

  await social.putFriendship({ id: 'a__d', userIds: ['a', 'd'], profiles: {}, createdAt: now });
  assert.equal((await social.friendsOf('a')).length, 2);
  assert.equal(await social.deleteFriendship('a__d'), true);
  assert.equal(await social.deleteFriendship('a__d'), false);

  const req = (await social.getRequest('fr1'))!;
  await social.putRequest({ ...req, status: 'accepted' });
  assert.equal((await social.pendingFor('a')).length, 0);

  for (let i = 0; i < 55; i++) {
    await social.addMatch({
      id: `mh${i}`, ownerId: 'u1', mode: 'online', biome: 'forest', roleId: 'seer', faction: 'villagers',
      won: true, eloDelta: 10, rounds: 3, playerCount: 8, createdAt: now + i,
    });
  }
  const page = await social.listMatches('u1', 20, 0);
  assert.equal(page.total, 50);
  assert.equal(page.records[0].id, 'mh54', 'newest first, oldest 5 dropped');
  assert.equal((await social.listMatches('u1', 20, 40)).records.length, 10);

  const { storage } = createSqliteStorage(undefined, db);
  const dir = new DoHubDirectoryStore(storage);
  dir.applyEloIdempotent('OLD:1:1', () => {}, now - 31 * 24 * 60 * 60 * 1000);
  dir.applyEloIdempotent('NEW:1:1', () => {}, now);
  const keys = (db.prepare('SELECT match_key FROM elo_applied').all() as Array<{ match_key: string }>).map((r) => r.match_key);
  assert.deepEqual(keys, ['NEW:1:1']);

  // SOCIAL rollback: kv backend leaves store.social undefined
  const kv = await makeSqliteStore(undefined, { socialBackend: 'kv' } as never);
  assert.equal(kv.store.social, undefined);
});

test('POST /api/matches/record refuses client-reported online games but accepts ai_practice', async () => {
  const { store } = await makeSqliteStore();
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  const reg = await router.handleRequest(post('/api/accounts/register', { username: 'recuser', password: 'secret123', displayName: 'Rec User' }));
  const { token, account } = (await reg.json()) as { token: string; account: { id: string } };
  const body = { ownerId: account.id, roleId: 'seer', faction: 'villagers', won: true, eloDelta: 10, rounds: 3, playerCount: 8 };
  assert.equal((await router.handleRequest(post('/api/matches/record', { ...body, mode: 'online' }, token))).status, 403);
  assert.equal((await router.handleRequest(post('/api/matches/record', { ...body, mode: 'ai_practice' }, token))).status, 200);
  const hist = (await (await router.handleRequest(new Request(`http://x/api/matches/history?userId=${account.id}`, { headers: { authorization: `Bearer ${token}` } }))).json()) as { total: number };
  assert.equal(hist.total, 1);
});

test('SQLite accounts: leaderboard q matches display name only, never the hidden login handle', async () => {
  const { store } = await makeSqliteStore();
  const now = Date.now();
  await store.accounts!.create({
    id: 'acc_h1', username: 'hiddenhandle', passwordHash: 'x', displayName: 'Visible Name', avatar: '🐺',
    region: 'VN', elo: 1500, matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now, lastSeenAt: now,
  });
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  const total = async (q: string) =>
    ((await (await router.handleRequest(new Request(`http://x/api/accounts/list?q=${q}`))).json()) as { total: number }).total;
  assert.equal(await total('hiddenhandle'), 0);
  assert.equal(await total('visible'), 1);
});

test('SQLite DO store: admin DELETE /api/admin/accounts/:id removes account, friendships, requests, and match_history', async () => {
  const { store, db } = await makeSqliteStore();
  const router = createApiRouter({
    store,
    isNetlify: false,
    persistRooms: false,
    disableRateLimits: true,
    adminEnv: () => ({ password: 'do-admin-secret-123' }),
  });
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    router.handleRequest(
      new Request(`http://x${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    );

  const u1 = (await (await call('POST', '/api/accounts/register', { username: 'qtoast_do', password: 'secret123', displayName: 'Toast DO' })).json()) as { token: string; account: { id: string } };
  const u2 = (await (await call('POST', '/api/accounts/register', { username: 'keep_do', password: 'secret123', displayName: 'Keep DO' })).json()) as { token: string; account: { id: string } };

  const fr = (await (await call('POST', '/api/social/friends/request', { sender: { userId: u1.account.id, displayName: 'Toast DO', avatar: '🐺' }, targetUserId: u2.account.id }, u1.token)).json()) as { request: { id: string } };
  await call('POST', '/api/social/friends/respond', { userId: u2.account.id, requestId: fr.request.id, decision: 'accept' }, u2.token);
  await call('POST', '/api/matches/record', { ownerId: u1.account.id, mode: 'ai_practice', roleId: 'seer', faction: 'villagers', won: true, eloDelta: 0, rounds: 3, playerCount: 6 }, u1.token);
  await call('POST', '/api/matches/record', { ownerId: u2.account.id, mode: 'ai_practice', roleId: 'villager', faction: 'villagers', won: true, eloDelta: 0, rounds: 3, playerCount: 6 }, u2.token);

  const adminToken = ((await (await call('POST', '/api/admin/login', { password: 'do-admin-secret-123' })).json()) as { token: string }).token;
  const del = await call('DELETE', `/api/admin/accounts/${u1.account.id}`, undefined, adminToken);
  assert.equal(del.status, 200);

  assert.equal(await store.accounts!.getById(u1.account.id), null);
  assert.notEqual(await store.accounts!.getById(u2.account.id), null);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM friendships WHERE user_a=? OR user_b=?').get(u1.account.id, u1.account.id) as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM friend_requests WHERE sender_id=? OR receiver_id=?').get(u1.account.id, u1.account.id) as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM match_history WHERE owner_id=?').get(u1.account.id) as { c: number }).c, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM match_history WHERE owner_id=?').get(u2.account.id) as { c: number }).c, 1);
  assert.equal((await call('GET', '/api/accounts/me', undefined, u1.token)).status, 404);
});
