// Change and reset of an account password: what dies, what stays, and what never leaves the server.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { signSessionToken, resolveClusterSessionSecret, verifyPasswordAsync } from './auth.ts';
import { recordOnlineResults } from './guestClaim.ts';
import { MemoryStateStore } from './stateStore.ts';
import { createApiRouter } from './apiRouter.ts';
import { PresenceTracker } from './socialStore.ts';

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

// --- seats held in rooms ----------------------------------------------------------------------------------------

type Seat = ReturnType<Awaited<ReturnType<typeof world>>['socket']>;
const last = (s: Seat, type: string) => [...s.got].reverse().find((m) => m.type === type);
const role = (s: Seat, id: string) => (s.got.reduce((v, m) => m.view ?? v, null) as any)?.players.find((p: any) => p.id === id)?.roleId;

for (const how of ['changed', 'reset from /admin'] as const) {
  test(`password ${how}: a session already seated, in a lobby or mid-match, is put out; the owner takes the seat back`, async () => {
    const w = await world();
    const players = [await w.make('nan_nhan'), await w.make('ban_mot'), await w.make('ban_hai'), await w.make('ban_ba')];
    const [a] = players;
    // somebody else holds the owner's token: seated in a running match, and hosting a waiting room
    const thief = w.socket('10.1.0.1');
    const others = [w.socket('10.1.0.2'), w.socket('10.1.0.3'), w.socket('10.1.0.4')];
    await thief.send({ type: 'room:join', code: 'GAME', user: { id: a.id, name: 'A' }, authToken: a.token, villageSize: 4 });
    for (const [i, s] of others.entries()) await s.send({ type: 'room:join', code: 'GAME', user: { id: players[i + 1].id, name: `P${i}` }, authToken: players[i + 1].token });
    await thief.send({ type: 'room:start', code: 'GAME' });
    const dealt = role(thief, a.id);
    assert.ok(dealt, 'the match is running');
    const lobby = w.socket('10.1.0.5');
    await lobby.send({ type: 'room:join', code: 'LOBBY', user: { id: a.id, name: 'A' }, authToken: a.token, villageSize: 4 });
    const secrets = { GAME: last(thief, 'room:joined').playerSecret, LOBBY: last(lobby, 'room:joined').playerSecret };
    const state = (code: 'GAME' | 'LOBBY') => w.call(`/api/rooms/${code}/state?userId=${a.id}`, undefined, { 'x-room-player-secret': secrets[code] });
    assert.equal((await state('GAME')).status, 200);
    await new Promise((r) => setTimeout(r, 5));

    let next: () => Promise<string>;
    if (how === 'changed') {
      const done = await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(a.token));
      next = async () => done.data.token;
    } else {
      const code = (await w.call(`/api/admin/accounts/${a.id}/reset-password`, undefined, bearer(w.admin), 'POST')).data.code;
      next = async () => (await w.call('/api/accounts/login', { username: a.username, password: code, newPassword: NEW })).data.token;
    }
    await settle();

    for (const code of ['GAME', 'LOBBY'] as const) {
      const r = await state(code);
      assert.notEqual(r.status, 200, `${code}: the old room secret is dead`);
      assert.doesNotMatch(JSON.stringify(r.data), /roleId/);
      assert.notEqual((await w.call(`/api/rooms/${code}/action`, { userId: a.id, action: 'chat', message: { text: 'x' } }, { 'x-room-player-secret': secrets[code] })).status, 200);
    }
    const heard = others[0].got.length;
    await thief.send({ type: 'room:chat', code: 'GAME', message: { id: 'stolen-1', text: 'toi la chu tai khoan' } });
    await thief.send({ type: 'room:vote', code: 'GAME', targetId: players[1].id });
    await lobby.send({ type: 'room:fill_bots', code: 'LOBBY' });
    await lobby.send({ type: 'room:start', code: 'LOBBY' });
    assert.equal(others[0].got.slice(heard).some((m) => JSON.stringify(m).includes('stolen-1')), false, 'no chat from the old socket');
    assert.equal(w.core.roomManager.getMatchState('LOBBY'), null, 'it starts nothing');
    assert.equal(w.core.roomManager.getRoom('GAME')!.participants.find((p) => p.id === a.id)!.connected, false, 'the seat waits like after a dropped link');
    const again = w.socket('10.1.0.6');
    await again.send({ type: 'room:join', code: 'GAME', user: { id: a.id, name: 'A' }, authToken: a.token });
    assert.equal(again.got.some((m) => m.type === 'room:joined'), false, 'the old token does not get back in');

    const owner = w.socket('10.1.0.7');
    await owner.send({ type: 'room:join', code: 'GAME', user: { id: a.id, name: 'A' }, authToken: await next(), isReconnect: true });
    assert.equal(role(owner, a.id), dealt, 'same chair, same role');
    assert.equal(w.core.roomManager.getRoom('GAME')!.participants.length, 4);
    w.core.closeAll();
  });
}

test('rooms that only live in the store (Netlify) lose the old secret too', async () => {
  const store = new MemoryStateStore();
  const router = createApiRouter({ store, isNetlify: true, persistRooms: true, disableRateLimits: true, presenceTracker: new PresenceTracker() });
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await router.handleRequest(new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }));
    return { status: res.status, data: (await res.json()) as any };
  };
  const reg = (await call('/api/accounts/register', { username: 'netlify_mk', password: OLD, displayName: 'Netlify' })).data;
  const joined = (await call('/api/rooms/NETF/join', { user: { id: reg.account.id, name: 'N' }, villageSize: 4 }, bearer(reg.token))).data;
  const state = () => call(`/api/rooms/NETF/state?userId=${reg.account.id}`, undefined, { 'x-room-player-secret': joined.playerSecret });
  assert.equal((await state()).status, 200);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(reg.token))).status, 200);
  assert.equal((await state()).status, 403);
});

test('a token renewed while the password was changing dies with it', async () => {
  const w = await world();
  const a = await w.make('doc_cham');
  const secret = await resolveClusterSessionSecret(w.store);
  const clock = mock.method(Date, 'now', () => new Date().getTime() - 2 * 24 * 60 * 60 * 1000);
  const old = signSessionToken({ userId: a.id, username: a.username }, secret);
  clock.mock.restore();
  const read = w.store.getJSON.bind(w.store);
  let release!: () => void;
  let hold: Promise<void> | null = new Promise<void>((r) => (release = r));
  w.store.getJSON = (async (key: string) => {
    const value = await read(key);
    const wait = key === 'accounts/list' ? hold : null;
    if (wait) {
      hold = null;
      await wait;
    }
    return value;
  }) as typeof w.store.getJSON;
  const me = w.call('/api/accounts/me', undefined, bearer(old)); // has read the account before the change
  await settle();
  assert.equal((await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(a.token))).status, 200);
  release();
  const renewed = (await me).data.token as string;
  assert.ok(renewed, 'it was renewed from the older read');
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(renewed))).status, 401);
  w.core.closeAll();
});

test('Netlify: a reset from /admin is not lost under another account write', async () => {
  const store = new MemoryStateStore();
  // Two lambdas: one blob, but nothing shared in memory (so each gets its own store object).
  const views = [Object.create(store) as MemoryStateStore, Object.create(store) as MemoryStateStore];
  const lambda = (view: MemoryStateStore) => createApiRouter({ store: view, isNetlify: true, persistRooms: true, disableRateLimits: true, presenceTracker: new PresenceTracker(), adminEnv: () => ({ password: ADMIN }) });
  const [one, two] = views.map(lambda);
  const call = async (router: ReturnType<typeof lambda>, path: string, body: unknown, token?: string) => {
    const res = await router.handleRequest(new Request(`http://x${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? bearer(token) : {}) }, body: JSON.stringify(body) }));
    return { status: res.status, data: (await res.json()) as any };
  };
  const reg = (await call(one, '/api/accounts/register', { username: 'ghi_de', password: OLD, displayName: 'Ghi De' })).data;
  const admin = (await call(two, '/api/admin/login', { password: ADMIN })).data.token as string;
  const write = store.setJSON.bind(store);
  let slow = true;
  views[0].setJSON = (async (key: string, value: unknown) => {
    if (slow && key === 'accounts/list') {
      slow = false;
      await new Promise((r) => setTimeout(r, 400));
    }
    return write(key, value);
  }) as typeof store.setJSON;
  const profile = call(one, '/api/accounts/update', { bio: 'dang ghi' }, reg.token);
  await new Promise((r) => setTimeout(r, 100));
  const reset = await call(two, `/api/admin/accounts/${reg.account.id}/reset-password`, {}, admin);
  await profile;
  assert.equal(reset.status, 200);
  assert.equal((await call(one, '/api/accounts/login', { username: 'ghi_de', password: OLD })).status, 401);
  assert.equal((await call(one, '/api/accounts/login', { username: 'ghi_de', password: reset.data.code })).data.code, 'PASSWORD_CHANGE_REQUIRED');
});

test('Netlify: a token renewed while the new password is being written dies with it', async () => {
  const w = await world();
  const a = await w.make('ghi_cham');
  const secret = await resolveClusterSessionSecret(w.store);
  const clock = mock.method(Date, 'now', () => new Date().getTime() - 2 * 24 * 60 * 60 * 1000);
  const old = signSessionToken({ userId: a.id, username: a.username }, secret);
  clock.mock.restore();
  const write = w.store.setJSON.bind(w.store);
  let release!: () => void;
  let hold: Promise<void> | null = new Promise<void>((r) => (release = r));
  w.store.setJSON = (async (key: string, value: unknown) => {
    const wait = key === 'accounts/list' ? hold : null;
    if (wait) {
      hold = null;
      await wait;
    }
    return write(key, value);
  }) as typeof w.store.setJSON;
  const changing = w.call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(a.token));
  while (hold) await settle(); // the change is stamped and its write has begun
  await settle();
  const me = await w.call('/api/accounts/me', undefined, bearer(old));
  release();
  const done = await changing;
  assert.ok(me.data.token, 'it was renewed from the record not yet written');
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(me.data.token))).status, 401);
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(done.data.token))).status, 200);
  w.core.closeAll();
});

test('a device that is put out is told so: at once, when it comes back, and by /me, but only for a real session', async () => {
  const w = await world();
  const a = await w.make('bi_cat');
  const pal = await w.make('o_lai');
  const sits = w.socket('10.0.1.1');
  await sits.send({ type: 'room:join', code: 'CUT1', user: { id: a.id, name: 'A' }, authToken: a.token, villageSize: 4 });
  const stays = w.socket('10.0.1.2');
  await stays.send({ type: 'room:join', code: 'CUT1', user: { id: pal.id, name: 'B' }, authToken: pal.token });
  await new Promise((r) => setTimeout(r, 5));

  const same = await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: OLD }, bearer(a.token));
  assert.deepEqual([same.status, same.data.code], [400, 'SAME_PASSWORD']);
  assert.equal((await w.call('/api/accounts/password', { currentPassword: OLD, newPassword: NEW }, bearer(a.token))).status, 200);
  await settle();
  const told = (s: { got: any[] }) => s.got.some((m) => m.type === 'session:revoked');
  assert.ok(told(sits), 'the seated device, before its socket closes');
  assert.equal(told(stays), false, 'nobody else in the room');

  const late = w.socket('10.0.1.3'); // it slept through the change and joins again
  await late.send({ type: 'room:join', code: 'CUT1', user: { id: a.id, name: 'A' }, authToken: a.token });
  assert.ok(told(late));
  const idle = w.socket('10.0.1.4');
  await idle.send({ type: 'presence:identify', user: { userId: a.id, displayName: 'A', avatar: '🐺' }, authToken: a.token });
  assert.ok(told(idle));
  const http = await w.call('/api/rooms/CUT1/join', { user: { id: a.id, name: 'A' } }, bearer(a.token));
  assert.deepEqual([http.status, http.data.code], [401, 'SESSION_REVOKED']);

  assert.equal((await w.call('/api/accounts/me', undefined, bearer(a.token))).data.code, 'SESSION_REVOKED');
  const forged = signSessionToken({ userId: a.id, username: a.username }, 'somebody-elses-secret-0001');
  assert.equal((await w.call('/api/accounts/me', undefined, bearer(forged))).data.code, 'UNAUTHORIZED');
  const junk = w.socket('10.0.1.5');
  await junk.send({ type: 'room:join', code: 'CUT1', user: { id: a.id, name: 'A' }, authToken: forged });
  assert.equal(told(junk), false);
  w.core.closeAll();
});
