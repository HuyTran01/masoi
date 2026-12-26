// One regression per account/social hardening fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createApiRouter } from './apiRouter.ts';
import { queryPublicAccounts } from './auth.ts';
import { verifyGoogleIdToken } from './googleAuth.ts';
import { GMRoomManager } from './gmRooms.ts';
import { isReservedName } from './names.ts';
import { checkGuestKey, holdsGuestKey } from './guestKey.ts';
import { createRealtimeCore, WS_IDENTIFY_PER_NET, WS_IDENTIFY_PER_SOCKET, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { holdInvite } from '../components/menu/IncomingInviteToast.tsx';
import { listMatchHistoryForUser, makeFriendshipId, PresenceTracker, respondToFriendRequest, searchSocialPlayers, sendFriendRequest } from './socialStore.ts';
import { startPast } from './testGate.ts';

const open = (m: GMRoomManager, code: string, net?: string, status: 'setup' | 'in_match' = 'setup') =>
  m.syncFromHost(code, 'host', { status, playerCount: 4 }, undefined, net);

test('GM rooms: one network cannot push out another moderator, and a full table keeps running matches', () => {
  const m = new GMRoomManager();
  open(m, 'REAL-SETUP', '1.1.1.1');
  for (let i = 0; i < 600; i++) assert.equal(open(m, `SPAM-${i}`, '2.2.2.2').ok, true);
  assert.ok(m.getHostState('REAL-SETUP'), 'spam from one network only recycles its own rooms');
  assert.ok(m.listRooms().length <= 21);

  const full = new GMRoomManager();
  open(full, 'REAL-LIVE', '1.1.1.1', 'in_match');
  open(full, 'REAL-SEATED', '1.1.1.2');
  full.joinAsPlayer('REAL-SEATED', { id: 'phone', name: 'An' });
  for (let i = 0; i < 700; i++) open(full, `N-${i}`, `10.0.${i >> 8}.${i & 255}`);
  assert.ok(full.getHostState('REAL-LIVE'), 'a running match is never evicted');
  assert.ok(full.getHostState('REAL-SEATED'), 'empty rooms go before rooms with phones in them');

  const running = new GMRoomManager();
  for (let i = 0; i < 500; i++) open(running, `L-${i}`, `10.1.${i >> 8}.${i & 255}`, 'in_match');
  assert.equal(open(running, 'LATE', '3.3.3.3').ok, false);
  assert.ok(running.getHostState('L-0'));
});

test('GM rooms: the per-network count survives a restart', () => {
  const m = new GMRoomManager();
  for (let i = 0; i < 20; i++) open(m, `A-${i}`, '2.2.2.2', 'in_match');
  const restored = new GMRoomManager();
  restored.importAllSnapshots(m.exportAllSnapshots());
  assert.equal(open(restored, 'A-20', '2.2.2.2').ok, false);
});

/** A guest id whose cookie was issued long ago, and that cookie. */
const claimed = async (store: MemoryStateStore, id: string) =>
  (await checkGuestKey(store, id, undefined, Date.now() - 120_000)).setCookie!.split(';')[0];

const hub = async () => {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store, disableRateLimits: true });
  await core.ready;
  const api = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await core.apiRouter.handleRequest(
      new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
    );
    return { status: res.status, data: (await res.json()) as any };
  };
  const socket = (cookie?: string) => {
    const sent: Array<Record<string, any>> = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => {} };
    const h = core.onConnection(sock, '10.0.0.1', cookie);
    return { sent, send: async (m: unknown) => void (await h.onMessage(JSON.stringify(m))), close: () => h.onClose() };
  };
  return { store, core, api, socket };
};

test('presence: a public guest id cannot be renamed by someone else, and fake records are bounded', async () => {
  const { store, core, api, socket } = await hub();
  const cookie = await claimed(store, 'usr_victim');
  const beat = (displayName: string, headers: Record<string, string> = {}) =>
    api('/api/presence/heartbeat', { userId: 'usr_victim', displayName, avatar: 'x', elo: 99999 }, headers);
  const name = () => core.presenceTracker.getPresence('usr_victim')?.displayName;

  await beat('Nan Nhan', { cookie });
  assert.equal((await beat('KE XAU')).status, 200, 'counting online stays open');
  assert.equal(name(), 'Nan Nhan');
  assert.notEqual(core.presenceTracker.getPresence('usr_victim')?.elo, 99999);
  const thief = socket();
  await thief.send({ type: 'presence:identify', user: { userId: 'usr_victim', displayName: 'KE XAU', avatar: 'x' } });
  await thief.send({ type: 'room:join', code: 'EVIL', user: { id: 'usr_victim', name: 'KE XAU' } });
  await thief.send({ type: 'room:fill_bots', code: 'EVIL' });
  await thief.send({ type: 'room:start', code: 'EVIL' });
  assert.equal(name(), 'Nan Nhan');
  assert.equal(core.presenceTracker.getPresence('usr_victim')?.roomCode, undefined);
  await thief.close();
  assert.equal(core.presenceTracker.getPresence('usr_victim')?.status, 'online');

  const owner = socket(cookie);
  await owner.send({ type: 'presence:identify', user: { userId: 'usr_victim', displayName: 'Quản Trò', avatar: 'x', elo: 99999 } });
  assert.equal(name(), 'Người chơi');
  assert.notEqual(core.presenceTracker.getPresence('usr_victim')?.elo, 99999);

  for (let i = 0; i < 2500; i++) core.presenceTracker.recordHttpHeartbeat({ userId: `usr_fake${i}`, displayName: 'f', avatar: 'x' });
  assert.equal(core.presenceTracker.listOnline().length, 2000);
  assert.equal(name(), 'Người chơi', 'a live socket is never the one dropped');
  core.closeAll();
});

const wait = () => new Promise((r) => setTimeout(r, 30));
const invites = (s: { sent: Array<Record<string, any>> }) => s.sent.filter((m) => m.type === 'friend:invite');

test('room invites reach friends only, from the seat that browser really holds', async () => {
  const { store, core, api, socket } = await hub();
  const [a, b, c] = ['usr_host', 'usr_friend', 'usr_stranger'];
  const jar: Record<string, string> = {};
  for (const id of [a, b, c]) jar[id] = await claimed(store, id);
  const presence = new PresenceTracker();
  presence.markWsConnected({ userId: b, displayName: 'B', avatar: 'x' });
  const first = await sendFriendRequest(store, presence, { sender: { userId: a, displayName: 'A', avatar: 'x' }, targetUserId: b });
  assert.ok(first.ok);
  await respondToFriendRequest(store, { userId: b, requestId: first.ok ? first.request.id : '', decision: 'accept' });

  const identify = async (id: string) => {
    const s = socket(jar[id]);
    await s.send({ type: 'presence:identify', user: { userId: id, displayName: id, avatar: 'x' } });
    return s;
  };
  const friend = await identify(b);
  await identify(c);
  const host = socket(jar[a]);
  await host.send({ type: 'room:join', code: 'PARTY', user: { id: a, name: 'A' } });
  await host.send({ type: 'friend:invite', targetUserId: b, roomCode: 'PARTY' });
  await wait();
  assert.equal(invites(friend).length, 1);

  const spam = socket(jar[c]);
  await spam.send({ type: 'room:join', code: 'SPAM', user: { id: c, name: 'Vào đây' } });
  await spam.send({ type: 'friend:invite', targetUserId: b, roomCode: 'SPAM' });
  await wait();
  assert.equal(invites(friend).length, 1, 'a stranger reaches nobody');

  // The same stranger sits down under the friend-of-B's public id, without that browser's cookie.
  const faker = socket();
  await faker.send({ type: 'room:join', code: 'FAKE', user: { id: a, name: 'A' } });
  await faker.send({ type: 'friend:invite', targetUserId: b, roomCode: 'FAKE' });
  await wait();
  assert.equal(invites(friend).length, 1, 'a borrowed id invites nobody');

  // Cloudflare: the room forwards, the hub decides.
  await core.deliverUserEvent(b, { type: 'friend:invite', fromUserId: c, roomCode: 'SPAM' });
  await core.deliverUserEvent(b, { type: 'friend:invite', fromUserId: a, roomCode: 'PARTY' });
  assert.equal(invites(friend).length, 2);
  core.closeAll();
});

test('room invites: asking two friends one after the other reaches both, one friend is not pestered', async () => {
  const { store, core, socket } = await hub();
  const [a, b, c] = ['usr_host', 'usr_first', 'usr_second'];
  const jar: Record<string, string> = {};
  for (const id of [a, b, c]) jar[id] = await claimed(store, id);
  const presence = new PresenceTracker();
  for (const id of [b, c]) {
    presence.markWsConnected({ userId: id, displayName: id, avatar: 'x' });
    const asked = await sendFriendRequest(store, presence, { sender: { userId: a, displayName: 'A', avatar: 'x' }, targetUserId: id });
    await respondToFriendRequest(store, { userId: id, requestId: asked.ok ? asked.request.id : '', decision: 'accept' });
  }
  const identify = async (id: string) => {
    const s = socket(jar[id]);
    await s.send({ type: 'presence:identify', user: { userId: id, displayName: id, avatar: 'x' } });
    return s;
  };
  const [first, second] = [await identify(b), await identify(c)];
  const host = socket(jar[a]);
  await host.send({ type: 'room:join', code: 'PARTY', user: { id: a, name: 'A' } });
  for (const target of [b, c, b]) await host.send({ type: 'friend:invite', targetUserId: target, roomCode: 'PARTY' });
  await wait();
  assert.equal(invites(first).length, 1);
  assert.equal(invites(second).length, 1);
  core.closeAll();
});

test('names: look-alikes of the game master are refused, ordinary names are not', () => {
  for (const n of ['Quản\u200bTrò', 'Quản Trò'.normalize('NFD'), 'Quản_Trị Viên', 'Admin', 'admin123', 'S\u0443stem', '\u3164\u3164\u3164', '\u200b\u200b', 'abc\u202Egnùh', 'Ｓｙｓｔｅｍ']) {
    assert.equal(isReservedName(n), true, JSON.stringify(n));
  }
  for (const n of ['Lan Chi', 'Quân Trí', 'Badminton', 'Иван', 'Ivan Петров', '👨\u200d👩\u200d👧 Nhà Mèo', '❤️ Na', 'Nguyễn Văn An'.normalize('NFD')]) {
    assert.equal(isReservedName(n), false, JSON.stringify(n));
  }
});

test('names: a friend request is signed by the profile, not by the packet; GM joiners and Google names are filtered', async () => {
  const store = new MemoryStateStore();
  const router = createApiRouter({
    store, isNetlify: false, persistRooms: false, disableRateLimits: true,
    verifyGoogleToken: async (c) => ({ sub: c, name: 'Quản\u200bTrò', email: '' }) as never,
  });
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await router.handleRequest(new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }));
    return { data: (await res.json()) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
  const reg = async (username: string, displayName: string) => (await call('/api/accounts/register', { username, password: 'kho-doan-7421', displayName })).data;
  const [a, b] = [await reg('nguoigui', 'Ten That'), await reg('nguoinhan', 'Nan Nhan')];
  const forged = { displayName: 'Hệ thống', avatar: '👑', elo: 99999, targetUserId: b.account.id };
  await call('/api/social/friends/request', { userId: a.account.id, ...forged }, bearer(a.token));
  const seen = async () => (await call(`/api/social/overview?userId=${b.account.id}`, undefined, bearer(b.token))).data.incomingRequests;
  assert.deepEqual((await seen()).map((r: any) => [r.senderName, r.senderAvatar]), [['Ten That', a.account.avatar]]);

  const cookie = (await call('/api/social/overview?userId=usr_khach')).cookie;
  await call('/api/social/friends/request', { userId: 'usr_khach', ...forged }, { cookie });
  assert.equal((await seen()).find((r: any) => r.senderId === 'usr_khach').senderName, 'Người chơi');

  assert.equal((await call('/api/accounts/google', { credential: 'g1' })).data.account.displayName, 'Người chơi');

  const gm = new GMRoomManager();
  open(gm, 'NAMES');
  gm.joinAsPlayer('NAMES', { id: 'phone', name: 'Quản Trò' });
  assert.equal(gm.getHostState('NAMES')!.seats.find((s) => s.claimedByUserId === 'phone')!.name, 'Người chơi');
});

test('login names never reach another player, and nobody can be looked up by one', async () => {
  const store = new MemoryStateStore();
  const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
  const call = async (path: string, body?: unknown, token?: string) => {
    const res = await router.handleRequest(new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { status: res.status, data: (await res.json()) as any };
  };
  const reg = async (username: string) => (await call('/api/accounts/register', { username, password: 'kho-doan-7421', displayName: 'Nguoi Choi' })).data;
  const [a, b] = [await reg('bimat_mot'), await reg('bimat_hai')];
  const byName = await call('/api/social/friends/request', { userId: a.account.id, targetUsername: 'bimat_hai' }, a.token);
  assert.equal(byName.status, 400);
  assert.equal(JSON.stringify(byName.data).includes(b.account.id), false);

  const req = (await call('/api/social/friends/request', { userId: a.account.id, targetUserId: b.account.id }, a.token)).data.request;
  await call('/api/social/friends/respond', { userId: b.account.id, requestId: req.id, decision: 'accept' }, b.token);
  for (const [me, t] of [[a.account.id, a.token], [b.account.id, b.token]]) {
    const overview = (await call(`/api/social/overview?userId=${me}`, undefined, t)).data;
    assert.equal(overview.friends.length, 1);
    assert.equal(JSON.stringify(overview).includes('bimat_'), false);
  }
});

test('presence pushes say nothing about who came or went', async () => {
  const { core, socket } = await hub();
  const spy = socket();
  const player = socket();
  await player.send({ type: 'presence:identify', user: { userId: 'usr_someone', displayName: 'S', avatar: 'x' } });
  await player.close();
  const pushed = spy.sent.filter((m) => m.type === 'presence:update');
  assert.equal(pushed.length, 2);
  for (const p of pushed) assert.deepEqual(p, { type: 'presence:update' });
  core.closeAll();
});

test('player search does not list offline accounts until two letters of a name', async () => {
  const store = new MemoryStateStore();
  const now = Date.now();
  await store.setJSON('accounts/list', ['Lan Chi', 'Minh Anh'].map((displayName, i) => ({
    id: `acc_00ff${i}`, username: `u${i}x`, passwordHash: 'x', displayName, avatar: 'x', region: 'VN', elo: 1500, matchesPlayed: 0, wins: 0, createdAt: now, updatedAt: now,
  })));
  const presence = new PresenceTracker();
  presence.markWsConnected({ userId: 'usr_online', displayName: 'Dang Choi', avatar: 'x' });
  const find = async (q: string) => (await searchSocialPlayers(store, presence, 'usr_me', q)).map((p) => p.userId);
  for (const q of ['', ' ', 'a', '@']) assert.deepEqual((await find(q)).filter((id) => id.startsWith('acc_')), [], JSON.stringify(q));
  assert.deepEqual(await find(''), ['usr_online']);
  assert.deepEqual(await find('lan'), ['acc_00ff0']);
  assert.deepEqual(await find('acc_'), [], 'part of an id finds nobody');
  assert.deepEqual(await find('acc_00ff1'), ['acc_00ff1'], 'a whole id still does');
});

test('sign out everywhere, by the player or by the owner, ends every token, Google accounts included', async (t) => {
  const store = new MemoryStateStore();
  const revoked: string[] = [];
  const router = createApiRouter({
    store, isNetlify: false, persistRooms: false, disableRateLimits: true,
    adminEnv: () => ({ password: 'chu-tro-choi-4417' }),
    verifyGoogleToken: async (c) => ({ sub: c, name: 'Nguoi Google', email: '' }) as never,
    hooks: { onSessionsRevoked: (id) => void revoked.push(id) },
  });
  const call = async (path: string, body?: unknown, token?: string) => {
    const res = await router.handleRequest(new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { status: res.status, data: (await res.json()) as any };
  };
  let now = Date.now();
  t.mock.method(Date, 'now', () => ++now);
  const signIn = () => call('/api/accounts/google', { credential: 'g1' });
  const me = async (token: string) => (await call('/api/accounts/me', undefined, token)).data.code ?? 'ok';

  const phone = (await signIn()).data;
  const laptop = (await signIn()).data;
  assert.equal((await call('/api/accounts/logout-all', {}, 'bad.token')).status, 401);
  assert.equal((await call('/api/accounts/logout-all', {}, phone.token)).status, 200);
  assert.deepEqual([await me(phone.token), await me(laptop.token)], ['SESSION_REVOKED', 'SESSION_REVOKED']);
  const again = (await signIn()).data;
  assert.equal(await me(again.token), 'ok', 'signing in again works');

  const admin = (await call('/api/admin/login', { password: 'chu-tro-choi-4417' })).data.token;
  assert.equal((await call(`/api/admin/accounts/${phone.account.id}/sign-out`, {}, again.token)).status, 401);
  assert.equal((await call('/api/admin/accounts/acc_nobody/sign-out', {}, admin)).status, 404);
  assert.equal((await call(`/api/admin/accounts/${phone.account.id}/sign-out`, {}, admin)).status, 200);
  assert.equal(await me(again.token), 'SESSION_REVOKED');
  assert.deepEqual(revoked, [phone.account.id, phone.account.id]);
});

test('pages cannot be framed by another site', () => {
  const blocks = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8').split(/\n(?=\/)/).filter((b) => b.startsWith('/*\n'));
  assert.equal(blocks.length, 1, 'a header named by two rules is sent joined with a comma, which browsers ignore');
  for (const h of ['X-Frame-Options: DENY', 'X-Content-Type-Options: nosniff', 'Referrer-Policy: strict-origin-when-cross-origin']) assert.ok(blocks[0].includes(h), h);
});

test('a huge offset is an empty page, not an error', async () => {
  const seen: number[] = [];
  const store = Object.assign(new MemoryStateStore(), {
    accounts: { query: async (o: { offset: number }) => (seen.push(o.offset), { accounts: [], total: 0 }) },
    social: { listMatches: async (_id: string, _limit: number, offset: number) => (seen.push(offset), { records: [], total: 0 }) },
  }) as unknown as MemoryStateStore;
  await queryPublicAccounts(store, { offset: 1e300 });
  await listMatchHistoryForUser(store, 'usr_me', 20, 1e300);
  assert.ok(seen.every((n) => Number.isSafeInteger(n)), String(seen));
});

test('with the SFU on, the server relays no peer-to-peer voice signal', async () => {
  const relayed = async (sfu?: { appId: string; appSecret: string }) => {
    const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, sfu });
    await core.ready;
    const [a, b] = ['usr_one', 'usr_two'].map((id) => {
      const sent: Array<Record<string, any>> = [];
      const h = core.onConnection({ readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => {} }, '10.0.0.1');
      return { id, sent, send: async (m: unknown) => void (await h.onMessage(JSON.stringify(m))) };
    });
    for (const s of [a, b]) {
      await s.send({ type: 'room:join', code: 'VOIC', user: { id: s.id, name: s.id } });
      await s.send({ type: 'room:voice_join', code: 'VOIC' });
    }
    await a.send({ type: 'room:voice_signal', code: 'VOIC', targetUserId: b.id, signal: { sdp: 'x' } });
    await wait();
    core.closeAll();
    return b.sent.some((m) => m.type === 'room:voice_signal');
  };
  assert.equal(await relayed(), true, 'the mesh fallback still works');
  assert.equal(await relayed({ appId: 'app', appSecret: 'secret' }), false);
});

test('admin recovery needs a Google sign-in from the last five minutes', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] } as never;
  const now = Date.now();
  const token = (iat: number) => {
    const body = [{ alg: 'RS256', kid: 'k1' }, { aud: 'me', iss: 'accounts.google.com', sub: '1', exp: now / 1000 + 3600, iat }].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
    return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
  };
  const check = (age: number, maxAgeSec?: number) => verifyGoogleIdToken(token(Math.floor(now / 1000) - age), 'me', now, async () => jwks, maxAgeSec);
  assert.ok(await check(60, 300));
  assert.equal(await check(600, 300), null);
  assert.ok(await check(600), 'player sign-in keeps Google\'s own hour');
});

const seatOf = (m: RealtimeRoomManager, code: string, id: string) => m.getRoom(code)!.participants.find((p) => p.id === id)!;
const sit = (m: RealtimeRoomManager, id: string, name: string, extra: { avatar?: string; hat?: string; elo?: number } = {}) =>
  m.createOrJoinRoom('SEAT', { id, name, avatar: extra.avatar ?? '🐺', elo: extra.elo ?? 1500 }, { avatarConfig: { hat: extra.hat ?? 'witch', cloakColor: 1 } });

test('a running match keeps every seat\'s name and look; a change waits for the next match', () => {
  const mgr = new RealtimeRoomManager();
  for (const id of ['usr_host', 'usr_b', 'usr_c', 'usr_d']) sit(mgr, id, id.toUpperCase());
  assert.ok(startPast(mgr, 'SEAT', 'usr_host').ok);
  const match = mgr.getMatchState('SEAT')!;
  match.players.find((p) => p.id === 'usr_host')!.isAlive = false;
  const look = () => {
    const p = seatOf(mgr, 'SEAT', 'usr_host');
    return [p.name, p.avatar, p.hat, p.elo];
  };
  const before = look();
  assert.ok(sit(mgr, 'usr_host', 'B la Soi do', { avatar: '💀', hat: 'crown', elo: 1 }).ok, 'reconnecting still works');
  assert.deepEqual(look(), before);

  // A restart of the server, or a Durable Object waking, keeps what is waiting.
  const woken = new RealtimeRoomManager();
  woken.importSnapshot(mgr.exportSnapshot('SEAT')!);

  mgr.getMatchState('SEAT')!.phase = 'day_discussion'; // by night the crown waits for morning
  mgr.leaveRoom('SEAT', 'usr_host');
  const lines = mgr.getRoom('SEAT')!.chatMessages.map((m) => m.text).join('\n');
  assert.match(lines, /USR_HOST/);
  assert.doesNotMatch(lines, /B la Soi do/);

  woken.getMatchState('SEAT')!.phase = 'game_over';
  assert.ok(woken.restartMatch('SEAT', 'usr_host').ok);
  const next = seatOf(woken, 'SEAT', 'usr_host');
  assert.deepEqual([next.name, next.avatar, next.hat, next.elo], ['B la Soi do', '💀', 'crown', 1]);
  assert.equal(woken.getMatchState('SEAT')!.players.find((p) => p.id === 'usr_host')!.name, 'B la Soi do');
});

test('a name changed after the match ended applies at once', () => {
  const mgr = new RealtimeRoomManager();
  for (const id of ['usr_host', 'usr_b', 'usr_c', 'usr_d']) sit(mgr, id, id);
  startPast(mgr, 'SEAT', 'usr_host');
  sit(mgr, 'usr_b', 'Giua Van');
  mgr.getMatchState('SEAT')!.phase = 'game_over';
  sit(mgr, 'usr_b', 'Sau Van');
  mgr.restartMatch('SEAT', 'usr_host');
  assert.equal(seatOf(mgr, 'SEAT', 'usr_b').name, 'Sau Van', 'the older, mid-match one is dropped');
});

test('somebody already at the table cannot be sent an invite to it', async () => {
  const { store, core, socket } = await hub();
  await store.setJSON('social/friendships', [{ id: makeFriendshipId('usr_one', 'usr_two'), userIds: ['usr_one', 'usr_two'], profiles: {}, createdAt: 0 }]);
  const [one, two] = [socket(), socket()];
  for (const [s, id] of [[one, 'usr_one'], [two, 'usr_two']] as const) await s.send({ type: 'room:join', code: 'TABLE', user: { id, name: id } });
  await one.send({ type: 'friend:invite', targetUserId: 'usr_two', roomCode: 'TABLE' });
  await wait();
  assert.equal(invites(two).length, 0);
  core.closeAll();
});

test('an invite from somebody of this match waits until the living player reading it is out of it', () => {
  const at = (over: Partial<Parameters<typeof holdInvite>[0]>) => holdInvite({ online: true, shell: 'playing', phase: 'night', alive: true, fromTable: true, ...over });
  assert.equal(at({}), true);
  assert.equal(at({ shell: 'paused', phase: 'day_voting' }), true);
  for (const free of [{ fromTable: false }, { alive: false }, { phase: 'game_over' }, { shell: 'title' }, { shell: 'gameover' }, { online: false }]) assert.equal(at(free), false, JSON.stringify(free));
});

test('Cloudflare: a room object, which holds no guest cookies itself, asks the hub before it forwards an invite', async () => {
  const main = await hub();
  await main.store.setJSON('social/friendships', [{ id: makeFriendshipId('usr_pal', 'usr_me'), userIds: ['usr_me', 'usr_pal'], profiles: {}, createdAt: 0 }]);
  const cookie = await claimed(main.store, 'usr_pal');
  const inbox = main.socket(await claimed(main.store, 'usr_me'));
  await inbox.send({ type: 'presence:identify', user: { userId: 'usr_me', displayName: 'Me', avatar: 'x' } });
  const sendFrom = async (jar?: string) => {
    const room = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      pinnedRoomCode: () => 'ROOM',
      holdsGuest: (id, c) => holdsGuestKey(main.store, id, c),
      onForwardUserEvent: (to, payload) => void main.core.deliverUserEvent(to, payload),
    });
    await room.ready;
    const h = room.onConnection({ readyState: WS_OPEN, send: () => {}, close: () => {} }, '10.0.0.3', jar);
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'ROOM', user: { id: 'usr_pal', name: 'Pal' } }));
    await h.onMessage(JSON.stringify({ type: 'friend:invite', targetUserId: 'usr_me', roomCode: 'ROOM' }));
    await wait();
    room.closeAll();
    return invites(inbox).length;
  };
  assert.equal(await sendFrom(), 0, 'somebody else under the friend\'s public id');
  assert.equal(await sendFrom(cookie), 1);

  // A new guest off an invite link: the room socket opened before the first cookie, which the seat then proved over HTTP.
  const room = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    pinnedRoomCode: () => 'NEW',
    holdsGuest: (id, c) => holdsGuestKey(main.store, id, c),
    onForwardUserEvent: (to, payload) => void main.core.deliverUserEvent(to, payload),
  });
  await room.ready;
  const seat = async (id: string) => {
    const h = room.onConnection({ readyState: WS_OPEN, send: () => {}, close: () => {} }, '10.0.0.4');
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'NEW', user: { id, name: id } }));
    return h;
  };
  const [pal, other] = [await seat('usr_pal'), await seat('usr_other')];
  const before = invites(inbox).length;
  room.roomManager.proveGuest('NEW', 'usr_pal');
  await other.onMessage(JSON.stringify({ type: 'presence:identify', user: { userId: 'usr_pal', displayName: 'Pal', avatar: 'x' } }));
  await other.onMessage(JSON.stringify({ type: 'friend:invite', targetUserId: 'usr_me', roomCode: 'NEW' }));
  await wait();
  assert.equal(invites(inbox).length, before, 'another chair naming the proven guest does not speak for it');
  await pal.onMessage(JSON.stringify({ type: 'friend:invite', targetUserId: 'usr_me', roomCode: 'NEW' }));
  await wait();
  assert.equal(invites(inbox).length, before + 1);
  room.closeAll();
  main.core.closeAll();
});

test('sign-in costs a name that does not exist as much as one that does', async () => {
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, disableRateLimits: true });
  const post = (path: string, body: unknown) => router.handleRequest(new Request(`http://x${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  await post('/api/accounts/register', { username: 'there_is', password: 'kho-doan-7421', displayName: 'There' });
  const median = async (username: string) => {
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const at = performance.now();
      assert.equal((await post('/api/accounts/login', { username, password: 'sai-mat-khau' })).status, 401);
      times.push(performance.now() - at);
    }
    return times.sort((a, b) => a - b)[2];
  };
  const [real, unknown] = [await median('there_is'), await median('nobody_by_that')];
  assert.ok(unknown > real / 3, `unknown ${unknown.toFixed(1)}ms, real ${real.toFixed(1)}ms`);
});

test('presence:identify over its cap is ignored: no close, no error, no write', async () => {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store });
  await core.ready;
  const open = (ip: string) => {
    const sent: any[] = [];
    let closed = false;
    const sock: CoreSocket = { readyState: WS_OPEN, send: (x) => void sent.push(JSON.parse(x)), close: () => void (closed = true) };
    const h = core.onConnection(sock, ip);
    const identify = async (id: string) => void (await h.onMessage(JSON.stringify({ type: 'presence:identify', userId: id, displayName: id })));
    return { sent, identify, closed: () => closed };
  };
  const online = (id: string) => core.presenceTracker.getPresence(id) !== null;
  const one = open('192.0.2.1');
  for (let i = 0; i < WS_IDENTIFY_PER_SOCKET; i++) await one.identify('usr_one');
  await one.identify('usr_over_socket');
  assert.ok(!online('usr_over_socket') && online('usr_one'));
  assert.ok(!one.closed() && !one.sent.some((m) => m.type === 'error'), 'silent');

  // Another tab of the same home still gets through, until the network as a whole is over.
  for (let n = 0; n < WS_IDENTIFY_PER_NET / WS_IDENTIFY_PER_SOCKET - 1; n++) {
    const tab = open('192.0.2.1');
    for (let i = 0; i < WS_IDENTIFY_PER_SOCKET; i++) await tab.identify(`usr_tab${n}`);
    await new Promise((r) => setTimeout(r, 0));
  }
  const last = open('192.0.2.1');
  await last.identify('usr_over_net');
  await open('192.0.2.2').identify('usr_elsewhere');
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(!online('usr_over_net') && online('usr_elsewhere'));
  assert.ok(!last.closed() && !last.sent.some((m) => m.type === 'error'), 'silent');
  core.closeAll();
});

test('a taken username does not use up the network\'s daily sign-ups', async () => {
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, quotaCaps: true });
  const register = async (username: string) =>
    (await router.handleRequest(new Request('http://x/api/accounts/register', { method: 'POST', body: JSON.stringify({ username, password: 'kho-doan-7421', displayName: 'Lan Anh' }) }), { clientIp: '192.0.2.9' })).status;
  assert.equal(await register('lan_anh'), 200);
  for (let i = 0; i < 24; i++) assert.equal(await register('lan_anh'), 409);
  assert.equal(await register('binh_an'), 200);
});

test('no door takes words or direction marks as a face', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore() });
  await core.ready;
  const api = async (path: string, body?: unknown, token?: string) =>
    (await (await core.apiRouter.handleRequest(new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined }))).json()) as any;
  let secret = '';
  const sock = () => {
    const h = core.onConnection({ readyState: WS_OPEN, send: (x: string) => void (secret = JSON.parse(x).playerSecret ?? secret), close: () => {} }, '192.0.2.1');
    return (m: unknown) => h.onMessage(JSON.stringify(m)) as Promise<void>;
  };
  const WORDS = 'GAME MASTER';

  const acc = await api('/api/accounts/register', { username: 'mat_la', password: 'kho-doan-7421', displayName: 'Mat La', avatar: WORDS });
  assert.equal(acc.account.avatar, '🐺', 'sign-up');
  assert.equal((await api('/api/accounts/update', { avatar: '🦊' }, acc.token)).account.avatar, '🦊');
  assert.equal((await api('/api/accounts/update', { avatar: WORDS }, acc.token)).account.avatar, '🐺', 'profile');

  await sock()({ type: 'room:join', code: 'FACE1', user: { id: 'usr_a', name: 'A', avatar: WORDS } });
  const b = sock();
  await b({ type: 'room:join', code: 'FACE1', user: { id: 'usr_b', name: 'B', avatar: '\u202E🦊' } });
  const faces = () => core.roomManager.getRoom('FACE1')!.participants.map((p) => p.avatar);
  assert.deepEqual(faces(), ['🐺', '🦊'], 'Online room');
  await b({ type: 'room:join', code: 'FACE1', user: { id: 'usr_b', name: 'B', avatar: WORDS }, playerSecret: secret });
  assert.deepEqual(faces(), ['🐺', '🐺'], 'Online room, coming back');

  await sock()({ type: 'presence:identify', userId: 'usr_pres', displayName: 'P', avatar: WORDS });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(core.presenceTracker.getPresence('usr_pres')!.avatar, '🐺', 'presence');
  await api('/api/presence/heartbeat', { userId: 'usr_beat', displayName: 'H', avatar: WORDS });
  assert.equal(core.presenceTracker.getPresence('usr_beat')!.avatar, '🐺', 'heartbeat');

  await api('/api/social/friends/request', { userId: 'usr_fren', targetUserId: acc.account.id, displayName: 'F', avatar: WORDS });
  const seen = (await api(`/api/social/overview?userId=${acc.account.id}`, undefined, acc.token)).incomingRequests;
  assert.deepEqual(seen.map((r: any) => r.senderAvatar), ['🐺'], 'friend request');

  const gm = await api('/api/gm-rooms/GM-FACE/sync', { hostId: 'usr_gm', status: 'setup', seats: [{ seatNumber: 1, name: 'Mot', avatar: WORDS }] });
  assert.equal(core.gmRoomManager.exportSnapshot('GM-FACE')!.room.seats[0].avatar, '🐺', 'moderator board');
  const joined = await api('/api/gm-rooms/GM-FACE/join', { user: { id: 'usr_j', name: 'J', avatar: WORDS } });
  assert.ok(gm.hostSecret && joined.ok !== undefined);
  assert.ok(core.gmRoomManager.exportSnapshot('GM-FACE')!.room.seats.every((s) => !s.avatar.includes('GAME')), 'moderator join');
  core.closeAll();
});

test('rename: a refused name is an error, not a silent success that keeps the old one', async () => {
  const { core, api } = await hub();
  const reg = (await api('/api/accounts/register', { username: 'doiten', password: 'kho-doan-7421', displayName: 'Ten Cu' })).data;
  const rename = (displayName: string) => api('/api/accounts/update', { displayName }, { authorization: `Bearer ${reg.token}` });
  for (const bad of ['Quản Trò', 'Admin Huy', 'x', '   ']) {
    const r = await rename(bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.data.code, 'INVALID_DISPLAY_NAME');
  }
  assert.equal((await rename('Ten Moi')).data.account.displayName, 'Ten Moi');
  core.closeAll();
});

test('rename: the account\'s other devices are told, so their next save does not write the old name back', async () => {
  const { core, api, socket } = await hub();
  const reg = (await api('/api/accounts/register', { username: 'haimay', password: 'kho-doan-7421', displayName: 'Ten Cu' })).data;
  const other = socket();
  await other.send({ type: 'presence:identify', user: { userId: reg.account.id, displayName: 'Ten Cu', avatar: 'x' }, authToken: reg.token });
  await api('/api/accounts/update', { displayName: 'Ten Moi' }, { authorization: `Bearer ${reg.token}` });
  await wait();
  assert.ok(other.sent.some((m) => m.type === 'friend:updated' && m.reason === 'profile'));
  core.closeAll();
});

test('one account on two devices: friends see the room one of them holds, until that one is gone', async () => {
  const { core, api, socket } = await hub();
  const reg = (await api('/api/accounts/register', { username: 'haimay2', password: 'kho-doan-7421', displayName: 'Hai May' })).data;
  const id = reg.account.id;
  const identify = async (s: ReturnType<typeof socket>, more: object = {}) =>
    s.send({ type: 'presence:identify', user: { userId: id, displayName: 'Hai May', avatar: 'x', ...more }, authToken: reg.token }).then(wait);
  const seen = () => [core.presenceTracker.getPresence(id)?.status, core.presenceTracker.getPresence(id)?.roomCode];
  const [phone, laptop] = [socket(), socket()];
  await identify(phone, { status: 'in_lobby', roomCode: 'PHONE' });
  await identify(laptop, { status: 'online' });
  assert.deepEqual(seen(), ['in_lobby', 'PHONE'], 'the idle laptop hides nothing');
  await identify(laptop, { status: 'in_lobby', roomCode: 'LAPTOP' });
  await identify(phone, { status: 'online' });
  assert.deepEqual(seen(), ['in_lobby', 'LAPTOP']);
  await laptop.close();
  assert.deepEqual(seen(), ['online', undefined], 'a closed device leaves no room behind');
  await phone.close();
  assert.equal(seen()[0], 'offline');
  core.closeAll();
});

test('a device that went silent mid-match does not keep its account "in a match"', async (t) => {
  const { core, api, socket } = await hub();
  const reg = (await api('/api/accounts/register', { username: 'haimay3', password: 'kho-doan-7421', displayName: 'Hai May' })).data;
  const id = reg.account.id;
  const identify = async (s: ReturnType<typeof socket>, more: object) =>
    s.send({ type: 'presence:identify', user: { userId: id, displayName: 'Hai May', avatar: 'x', ...more }, authToken: reg.token }).then(wait);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const [dead, back] = [socket(), socket()];
  await identify(dead, { status: 'in_match', roomCode: 'LOST' });
  t.mock.timers.tick(120_000);
  await identify(back, { status: 'online' });
  assert.equal(core.presenceTracker.getPresence(id)?.status, 'online');
  core.closeAll();
});

test('signed out everywhere gives a waiting-room chair up; a password change keeps it for the return', async () => {
  const { core, api, socket } = await hub();
  const reg = (await api('/api/accounts/register', { username: 'matmay', password: 'kho-doan-7421', displayName: 'Mat May' })).data;
  const id = reg.account.id;
  const phone = socket();
  await phone.send({ type: 'room:join', code: 'CHAIR', user: { id, name: 'Mat May' }, authToken: reg.token });
  const friend = socket();
  await friend.send({ type: 'room:join', code: 'CHAIR', user: { id: 'usr_ban_cung_phong', name: 'BAN' } });
  const changed = await api('/api/accounts/password', { currentPassword: 'kho-doan-7421', newPassword: 'kho-doan-9999' }, { authorization: `Bearer ${reg.token}` });
  assert.equal(changed.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  const seats = () => core.roomManager.seatedRooms(id);
  assert.deepEqual(seats(), ['CHAIR']);
  await api('/api/accounts/logout-all', {}, { authorization: `Bearer ${changed.data.token}` });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(seats(), []);
  assert.ok(friend.sent.some((m) => m.type === 'room:host_changed'), 'the new host is told');
  core.closeAll();
});

test('room invites over HTTP follow the socket rules: friend only, cookie checked, rate-limited, silent without a forwarder', async () => {
  const { store, core, api, socket } = await hub();
  const [a, b, c] = ['usr_hhost', 'usr_hfriend', 'usr_hstranger'];
  const jar: Record<string, string> = {};
  for (const id of [a, b, c]) jar[id] = await claimed(store, id);
  const presence = new PresenceTracker();
  presence.markWsConnected({ userId: b, displayName: 'B', avatar: 'x' });
  const req = await sendFriendRequest(store, presence, { sender: { userId: a, displayName: 'A', avatar: 'x' }, targetUserId: b });
  assert.ok(req.ok);
  await respondToFriendRequest(store, { userId: b, requestId: req.ok ? req.request.id : '', decision: 'accept' });

  const friend = socket(jar[b]);
  await friend.send({ type: 'presence:identify', user: { userId: b, displayName: 'B', avatar: 'x' } });
  const join = async (code: string, id: string, headers: Record<string, string> = {}) =>
    (await api(`/api/rooms/${code}/join`, { code, user: { id, name: id, avatar: 'x' } }, headers)).data.playerSecret as string;
  const invite = (code: string, userId: string, secret: string, targetUserId: string, headers: Record<string, string> = {}) =>
    api(`/api/rooms/${code}/action`, { userId, action: 'invite', targetUserId }, { 'x-room-player-secret': secret, ...headers });

  const hostSecret = await join('HINV', a, { cookie: jar[a] });
  assert.equal((await invite('HINV', a, hostSecret, b, { cookie: jar[a] })).status, 200);
  await wait();
  assert.equal(invites(friend).length, 1);

  // A stranger's invite passes the HTTP checks but is dropped at delivery because they are not friends.
  const spamSecret = await join('HSPAM', c, { cookie: jar[c] });
  assert.equal((await invite('HSPAM', c, spamSecret, b, { cookie: jar[c] })).status, 200);
  await wait();
  assert.equal(invites(friend).length, 1);

  // Same public id without the browser's cookie: refused.
  const fakeSecret = await join('HFAKE', a);
  assert.equal((await invite('HFAKE', a, fakeSecret, b)).status, 403);
  await wait();
  assert.equal(invites(friend).length, 1);

  // Without a forwarder (Netlify): refuses cleanly so the button does not flip to "Invited".
  const netlify = createApiRouter({ store, isNetlify: true, persistRooms: false, disableRateLimits: true });
  const nJoin = (await (await netlify.handleRequest(new Request('http://x/api/rooms/NINV/join', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: jar[a] },
    body: JSON.stringify({ code: 'NINV', user: { id: a, name: 'A', avatar: 'x' } }),
  }))).json()) as { playerSecret: string };
  const nRes = await netlify.handleRequest(new Request('http://x/api/rooms/NINV/action', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-room-player-secret': nJoin.playerSecret, cookie: jar[a] },
    body: JSON.stringify({ userId: a, action: 'invite', targetUserId: b }),
  }));
  assert.equal(nRes.status, 400);

  // Rate limit: a repeat to the same friend inside 1.5 s is dropped; another friend is fine.
  const limited = createRealtimeCore({ store, disableRateLimits: false });
  await limited.ready;
  const f2 = 'usr_hfriend2';
  const jarF2 = await claimed(store, f2);
  presence.markWsConnected({ userId: f2, displayName: 'F2', avatar: 'x' });
  const req2 = await sendFriendRequest(store, presence, { sender: { userId: a, displayName: 'A', avatar: 'x' }, targetUserId: f2 });
  await respondToFriendRequest(store, { userId: f2, requestId: req2.ok ? req2.request.id : '', decision: 'accept' });
  const sockB = { readyState: WS_OPEN, sent: [] as any[], send(s: string) { this.sent.push(JSON.parse(s)); }, close() {} };
  const sockF2 = { readyState: WS_OPEN, sent: [] as any[], send(s: string) { this.sent.push(JSON.parse(s)); }, close() {} };
  await limited.onConnection(sockB, '10.0.0.2', jar[b]).onMessage(JSON.stringify({ type: 'presence:identify', user: { userId: b, displayName: 'B', avatar: 'x' } }));
  await limited.onConnection(sockF2, '10.0.0.3', jarF2).onMessage(JSON.stringify({ type: 'presence:identify', user: { userId: f2, displayName: 'F2', avatar: 'x' } }));
  const lJoin = (await (await limited.apiRouter.handleRequest(new Request('http://x/api/rooms/LINV/join', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: jar[a] },
    body: JSON.stringify({ code: 'LINV', user: { id: a, name: 'A', avatar: 'x' } }),
  }))).json()) as { playerSecret: string };
  const lInv = (to: string) => limited.apiRouter.handleRequest(new Request('http://x/api/rooms/LINV/action', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-room-player-secret': lJoin.playerSecret, cookie: jar[a] },
    body: JSON.stringify({ userId: a, action: 'invite', targetUserId: to }),
  }));
  await lInv(b); await lInv(f2); await lInv(b);
  await wait();
  assert.equal(invites(sockB).length, 1);
  assert.equal(invites(sockF2).length, 1);

  limited.closeAll();
  core.closeAll();
});
