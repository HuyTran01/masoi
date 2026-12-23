// Change and reset of an account password: what dies, what stays, and what never leaves the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { signSessionToken, resolveClusterSessionSecret, verifyPasswordAsync } from './auth.ts';
import { recordOnlineResults } from './guestClaim.ts';
import { MemoryStateStore } from './stateStore.ts';

const OLD = 'secret-pw-123';
const NEW = 'mat-khau-123';
const ADMIN = 'qa-admin-pass-123';
const settle = () => new Promise((r) => setTimeout(r, 15));

async function world() {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store, disableRateLimits: true, ai: { adminEnv: () => ({ password: ADMIN }) } });
  await core.ready;
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}, method?: string) => {
    const res = await core.apiRouter.handleRequest(
      new Request(`http://x${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
    );
    return { status: res.status, data: (await res.json()) as any };
  };
  const make = async (username: string) => {
    const r = (await call('/api/accounts/register', { username, password: OLD, displayName: username })).data;
    return { id: r.account.id as string, token: r.token as string, username };
  };
  const admin = (await call('/api/admin/login', { password: ADMIN })).data.token as string;
  const socket = (ip: string) => {
    const got: any[] = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (raw) => void got.push(JSON.parse(raw)), close() {} };
    const h = core.onConnection(sock, ip);
    return { got, send: async (m: object) => { await h.onMessage(JSON.stringify(m)); await settle(); }, sock };
  };
  const online = (id: string) => (core.presenceTracker.getPresence(id)?.status ?? 'offline') !== 'offline';
  return { store, core, call, make, admin, socket, online };
}
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

/** Every place a player's token is accepted over HTTP. */
const doors = (u: { id: string; username: string }) => [
  ['GET', '/api/accounts/me'],
  ['GET', `/api/social/overview?userId=${u.id}`],
  ['GET', `/api/social/search?userId=${u.id}&q=a`],
  ['GET', `/api/matches/history?userId=${u.id}`],
  ['POST', '/api/presence/heartbeat', { userId: u.id }],
  ['POST', '/api/social/friends/request', { sender: { userId: u.id, displayName: 'x', avatar: '🐺' }, targetUserId: 'usr_somebody' }],
  ['POST', '/api/social/friends/respond', { userId: u.id, requestId: 'x', decision: 'accept' }],
  ['POST', '/api/social/friends/remove', { userId: u.id, friendId: 'usr_somebody' }],
  ['POST', '/api/accounts/update', { username: u.username, displayName: 'Đổi Tên' }],
  ['POST', '/api/accounts/password', { currentPassword: NEW, newPassword: OLD }],
  ['POST', '/api/rooms/ONL-9/join', { user: { id: u.id, name: 'x' }, villageSize: 4 }],
] as const;

test('changing the password: the current one is required, older tokens die on every door, this device goes on', async () => {
  const w = await world();
  const a = await w.make('doi_mk');
  const pal = await w.make('ban_cu');
  const asked = await w.call('/api/social/friends/request', { sender: { userId: a.id, displayName: 'x', avatar: '🐺' }, targetUserId: pal.id }, bearer(a.token));
  await w.call('/api/social/friends/respond', { userId: pal.id, requestId: asked.data.request.id, decision: 'accept' }, bearer(pal.token));
  await recordOnlineResults(w.store, [{ userId: a.id, delta: 16, won: true }], [{ ownerId: a.id, roomCode: 'ONL-7', mode: 'online', biome: 'san_dinh', roleId: 'seer', faction: 'villagers', won: true, eloDelta: 16, rounds: 2, playerCount: 8, createdAt: 1 }]);

  // another device, signed in two days ago: it would be renewed by /me if it were still good
  const secret = await resolveClusterSessionSecret(w.store);
  const other = signSessionToken({ userId: a.id, username: a.username }, secret);
  await new Promise((r) => setTimeout(r, 5));

  const wrong = await w.call('/api/accounts/password', { currentPassword: NEW, newPassword: NEW }, bearer(a.token));
  assert.deepEqual([wrong.status, wrong.data.code], [403, 'WRONG_PASSWORD']);
  assert.equal((await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: '123' }, bearer(a.token))).data.code, 'INVALID_PASSWORD');
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(other))).status, 200, 'nothing changed yet');

  // seated in a waiting room and listed as online with the current token
  const seat = w.socket('10.0.0.1');
  await seat.send({ type: 'room:join', code: 'PW1', user: { id: a.id, name: 'A' }, authToken: a.token, villageSize: 4 });
  const idle = w.socket('10.0.0.2');
  await idle.send({ type: 'presence:identify', user: { userId: a.id, displayName: 'A', avatar: '🐺' }, authToken: other });

  const done = await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(a.token));
  assert.equal(done.status, 200);
  assert.deepEqual(Object.keys(done.data).sort(), ['ok', 'token'], 'no hash, no account record');
  const fresh = done.data.token as string;

  assert.ok(idle.got.some((m) => m.type === 'friend:updated' && m.reason === 'session'), 'the other device is told at once');
  assert.equal(w.online(a.id), false, 'and its socket no longer counts as this player');
  for (const stale of [a.token, other]) {
    for (const [method, path, body] of doors(a)) {
      const r = await w.call(path, body, bearer(stale), method);
      assert.equal(r.status, 401, `${method} ${path}`);
      assert.equal(r.data.token, undefined, `${path} renews nothing`);
    }
    const s = w.socket('10.0.0.3');
    await s.send({ type: 'presence:identify', user: { userId: a.id, displayName: 'A', avatar: '🐺' }, authToken: stale });
    assert.equal(w.online(a.id), false, 'WebSocket presence refused');
    await s.send({ type: 'room:join', code: 'PW1', user: { id: a.id, name: 'A' }, authToken: stale });
    assert.ok(s.got.some((m) => m.type === 'error') && !s.got.some((m) => m.type === 'room:joined'), 'WebSocket join refused');
    const board = await w.call('/api/accounts/list?played=1', undefined, bearer(stale));
    assert.equal(board.data.accounts.some((r: any) => r.me), false);
  }

  // the changed device: same seat, same host, same numbers, friends and history
  const again = w.socket('10.0.0.4');
  await again.send({ type: 'room:join', code: 'PW1', user: { id: a.id, name: 'A' }, authToken: fresh });
  assert.ok(again.got.some((m) => m.type === 'room:joined'));
  const room = w.core.roomManager.getRoom('PW1')!;
  assert.deepEqual([room.participants.map((p) => p.id), room.hostId], [[a.id], a.id]);
  const me = (await w.call('/api/accounts/me', undefined, bearer(fresh))).data.account;
  assert.deepEqual([me.elo, me.matchesPlayed], [1636, 1]);
  assert.equal((await w.call(`/api/social/overview?userId=${a.id}`, undefined, bearer(fresh))).data.friends.length, 1);
  assert.equal((await w.call(`/api/matches/history?userId=${a.id}`, undefined, bearer(fresh))).data.total, 1);
  assert.equal((await w.call('/api/accounts/login', { username: a.username, password: OLD })).status, 401);
  assert.equal((await w.call('/api/accounts/login', { username: a.username, password: NEW })).status, 200);
  w.core.closeAll();
});

test('forgotten password: the owner hands out a code, once; it only buys a new password', async (t) => {
  const w = await world();
  const a = await w.make('quen_mk');
  const reset = () => w.call(`/api/admin/accounts/${a.id}/reset-password`, undefined, bearer(w.admin), 'POST');
  assert.equal((await w.call(`/api/admin/accounts/${a.id}/reset-password`, undefined, bearer(a.token), 'POST')).status, 401, 'a player cannot');
  assert.equal((await w.call(`/api/admin/accounts/${a.id}/reset-password`, undefined, {}, 'POST')).status, 401);
  await new Promise((r) => setTimeout(r, 5));

  const first = (await reset()).data;
  assert.match(first.code, /^[a-z2-9]{12}$/);
  const stored = (await w.store.getJSON<any[]>('accounts/list'))!.find((x) => x.id === a.id);
  assert.equal(JSON.stringify(stored).includes(first.code), false, 'kept only as a hash');
  // what an older build reads: a password nothing matches, so the code can never become a lasting password there
  for (const guess of [OLD, first.code, stored.passwordHash]) assert.equal(await verifyPasswordAsync(guess, stored.passwordHash), false);
  const listed = JSON.stringify((await w.call('/api/admin/accounts', undefined, bearer(w.admin))).data);
  assert.doesNotMatch(listed, /scrypt|reset-pending|passwordHash|passwordReset|passwordChanged/);
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(a.token))).status, 401, 'signed out everywhere');
  assert.equal((await w.call('/api/accounts/login', { username: a.username, password: OLD })).status, 401, 'old password gone');

  const login = (extra: object) => w.call('/api/accounts/login', { username: a.username, password: first.code, ...extra });
  const asked = await login({});
  assert.deepEqual([asked.status, asked.data.code, asked.data.token], [403, 'PASSWORD_CHANGE_REQUIRED', undefined]);
  assert.equal((await login({ newPassword: first.code })).data.code, 'INVALID_PASSWORD', 'the code itself cannot stay');
  const set = await login({ newPassword: NEW });
  assert.equal(set.status, 200);
  assert.doesNotMatch(JSON.stringify(set.data), /scrypt|reset-pending|passwordHash|passwordReset|passwordChanged/);
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(set.data.token))).status, 200);
  assert.equal((await login({ newPassword: OLD })).status, 401, 'single use');

  // a code runs out after a day; a new one replaces it
  const second = (await reset()).data.code as string;
  const third = (await reset()).data.code as string;
  assert.equal((await w.call('/api/accounts/login', { username: a.username, password: second, newPassword: NEW })).status, 401);
  const start = Date.now();
  t.mock.method(Date, 'now', () => start + 25 * 60 * 60 * 1000);
  const late = await w.call('/api/accounts/login', { username: a.username, password: third, newPassword: NEW });
  assert.deepEqual([late.status, late.data.code, late.data.token], [401, 'CODE_EXPIRED', undefined]);
  w.core.closeAll();
});

test('a Google account has no password to change or reset', async () => {
  const w = await world();
  await w.store.setJSON('accounts/list', [{ id: 'acc_google', username: 'g_123', passwordHash: '', displayName: 'G', avatar: '🐺', region: 'VN', elo: 1620, matchesPlayed: 0, wins: 0, createdAt: 1, updatedAt: 1 }]);
  const token = signSessionToken({ userId: 'acc_google', username: 'g_123' }, await resolveClusterSessionSecret(w.store));
  assert.equal((await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(token))).data.code, 'NO_PASSWORD');
  const r = await w.call('/api/admin/accounts/acc_google/reset-password', undefined, bearer(w.admin), 'POST');
  assert.deepEqual([r.status, r.data.code], [400, 'NO_PASSWORD']);
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(token))).status, 200);
  w.core.closeAll();
});
