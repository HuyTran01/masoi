import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isBusyError, isDailyQuotaError, rejectEarly } from './edgeGate.ts';
import { createApiRouter } from './apiRouter.ts';
import { DoSqliteSocialStore } from './doStateStore.ts';
import { FRIEND_REQUEST_TTL_MS, MAX_PENDING_INCOMING, MAX_PRESENCE_ENTRIES, PresenceTracker, sendFriendRequest, type FriendRequestRecord } from './socialStore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { createSqliteStorage } from './testSqliteStorage.ts';

const request = (path: string, body?: unknown) =>
  new Request(`http://x${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});

test('unknown API paths and oversized bodies stop at the Worker; real routes pass', () => {
  for (const p of ['/api/health', '/api/rooms', '/api/rooms/ABC/state', '/api/gm-rooms/GM-1/sync', '/api/accounts/login', '/api/social/friends/request', '/api/presence/heartbeat', '/api/matches/history', '/api/ai/solo', '/api/admin/ai']) {
    assert.equal(rejectEarly(p, null), null, p);
  }
  for (const p of ['/api', '/api/x', '/api/roomsx', '/api/__proto__']) assert.equal(rejectEarly(p, null), 404, p);
  assert.equal(rejectEarly('/api/rooms', '100001'), 413);
  assert.equal(rejectEarly('/api/rooms', '100000'), null);
});

test('an overloaded object is not reported as the day being used up', () => {
  assert.equal(isDailyQuotaError('Exceeded allowed rows written in Durable Objects free tier.'), true);
  for (const m of ['Durable Object is overloaded. Too many requests queued.', 'Durable Object storage operation exceeded timeout which caused object to be reset.']) {
    assert.equal(isDailyQuotaError(m), false, m);
    assert.equal(isBusyError(m), true, m);
  }
});

test('one network gets a day of new accounts, then is told no before a password is hashed', async () => {
  const store = new MemoryStateStore();
  const writes: string[] = [];
  const put = store.setJSON.bind(store);
  store.setJSON = async (k: string, v: unknown) => (writes.push(k), put(k, v));
  const router = () => createApiRouter({ store, isNetlify: false, persistRooms: false, quotaCaps: true });
  let api = router();
  const register = (i: number, ip: string) =>
    api.handleRequest(request('/api/accounts/register', { username: `cap_${i}`, password: 'password-123', displayName: `Cap ${i}` }), { clientIp: ip });
  for (let i = 0; i < 20; i++) assert.equal((await register(i, '1.1.1.1')).status, 200);
  assert.equal((await register(20, '1.1.1.1')).status, 429);

  api = router(); // the hub slept: its memory is gone, its store is not
  const mark = writes.length;
  assert.equal((await register(20, '1.1.1.1')).status, 429);
  assert.equal((await register(3, '1.1.1.1')).status, 409, 'a taken name');
  assert.deepEqual(writes.slice(mark), [], 'only an account that is made gets written');
  assert.equal((await register(21, '2.2.2.2')).status, 200);

  const rush = await Promise.all(Array.from({ length: 25 }, (_, i) => register(100 + i, '3.3.3.3')));
  assert.deepEqual([200, 429].map((s) => rush.filter((r) => r.status === s).length), [20, 5], 'sent at once');
});

test('past the hourly cap a new guest still works but nothing is stored for it', async () => {
  const api = createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, quotaCaps: true });
  const see = (i: number) => api.handleRequest(request(`/api/social/overview?userId=usr_claim${i}`), { clientIp: '3.3.3.3' });
  for (let i = 0; i < 60; i++) assert.ok((await see(i)).headers.get('set-cookie'), `guest ${i}`);
  const over = await see(60);
  assert.equal(over.status, 200);
  assert.equal(over.headers.get('set-cookie'), null);
});

test('a player cannot be buried in friend requests, and old requests are cleared out', async () => {
  const store = new MemoryStateStore();
  const presence = new PresenceTracker();
  presence.recordHttpHeartbeat({ userId: 'usr_target', displayName: 'T', avatar: 'a' });
  const send = (i: number) => sendFriendRequest(store, presence, { sender: { userId: `usr_s${i}`, displayName: 'S', avatar: 'a' }, targetUserId: 'usr_target' });
  for (let i = 0; i < MAX_PENDING_INCOMING; i++) assert.equal((await send(i)).ok, true);
  assert.equal((await send(MAX_PENDING_INCOMING)).ok, false);

  const social = new DoSqliteSocialStore(createSqliteStorage().storage);
  const at = (id: string, when: number) =>
    ({ id, senderId: id, receiverId: 'r', status: 'pending', createdAt: when, updatedAt: when }) as FriendRequestRecord;
  await social.putRequest(at('old', 1));
  await social.putRequest(at('new', FRIEND_REQUEST_TTL_MS + 2));
  assert.equal(await social.getRequest('old'), null);
  assert.ok(await social.getRequest('new'));
});

test('readers of the public board share one scan, and one network cannot scan without end', async () => {
  const store = new MemoryStateStore();
  let scans = 0;
  const get = store.getJSON.bind(store);
  store.getJSON = (async (key: string) => (key === 'accounts/list' && scans++, get(key))) as typeof store.getJSON;
  const api = createApiRouter({ store, isNetlify: false, persistRooms: false, quotaCaps: true });
  const board = () => api.handleRequest(request('/api/accounts/list?sort=elo&played=1&limit=50'), { clientIp: '4.4.4.4' });
  await board();
  const first = scans;
  await board();
  assert.equal(scans, first);
  for (let i = 0; i < 58; i++) await board();
  assert.equal((await board()).status, 429);
});

test('a full online list drops those who left before it turns anyone away', () => {
  const presence = new PresenceTracker();
  const beat = (i: number, now: number) => presence.recordHttpHeartbeat({ userId: `usr_${i}`, displayName: 'P', avatar: 'a' }, now);
  for (let i = 0; i < MAX_PRESENCE_ENTRIES; i++) beat(i, 0);
  beat(MAX_PRESENCE_ENTRIES, 1);
  assert.equal(presence.getPresence(`usr_${MAX_PRESENCE_ENTRIES}`, 1), null);
  beat(MAX_PRESENCE_ENTRIES, 3_600_000);
  assert.ok(presence.getPresence(`usr_${MAX_PRESENCE_ENTRIES}`, 3_600_000));
});

test('every area the server routes gets past the Worker gate', () => {
  const sources = ['apiRouter.ts', 'adminApi.ts', 'feedback.ts'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'));
  // Route literals and route regexes alike: '/api/x…' and /^\/api\/x…/
  const areas = new Set([...sources.join('\n').replaceAll('\\/', '/').matchAll(/['"`^]\/api\/([a-z][a-z-]*)/g)].map((m) => m[1]));
  assert.ok(areas.size >= 10, [...areas].join());
  for (const area of areas) assert.equal(rejectEarly(`/api/${area}`, null), null, `/api/${area} is routed by the server: add it to API_AREA_RE`);
});
