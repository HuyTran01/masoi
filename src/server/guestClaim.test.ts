// Registering as a guest keeps friends and Online results, on both storage backends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiRouter } from './apiRouter.ts';
import { MemoryStateStore, type StateStore } from './stateStore.ts';
import { DoStateStore } from './doStateStore.ts';
import { recordOnlineResults } from './guestClaim.ts';
import { checkGuestKey } from './guestKey.ts';
import { PresenceTracker } from './socialStore.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { createSqliteStorage } from './testSqliteStorage.ts';

const PASSWORD = 'secret-pw-123';
const backends: Array<[string, () => Promise<StateStore>]> = [
  ['memory (KV arrays)', async () => new MemoryStateStore()],
  ['Durable Object SQLite', async () => {
    const store = new DoStateStore(createSqliteStorage().storage);
    await store.ready;
    return store;
  }],
];

function client(store: StateStore) {
  const router = createApiRouter({
    store,
    isNetlify: false,
    persistRooms: false,
    disableRateLimits: true,
    presenceTracker: new PresenceTracker(),
    verifyGoogleToken: async (c) => ({ sub: c, name: 'Google Person', email: '' }) as never,
  });
  return async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await router.handleRequest(
      new Request(`http://x${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
      })
    );
    const data = (await res.json()) as any;
    return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
}

/** What a finished rated match writes: the server's own entries and records. */
const playMatch = (store: StateStore, players: Array<{ id: string; delta: number }>, createdAt: number) =>
  recordOnlineResults(
    store,
    players.map((p) => ({ userId: p.id, delta: p.delta, won: p.delta > 0 })),
    players.map((p) => ({
      ownerId: p.id, roomCode: 'ONL-7', mode: 'online' as const, biome: 'san_dinh' as const, roleId: 'seer',
      faction: 'villagers' as const, won: p.delta > 0, eloDelta: p.delta, rounds: 2, playerCount: 8, createdAt,
    }))
  );

for (const [name, makeStore] of backends) {
  test(`guest claim, ${name}: cookie moves friends and history once, numbers come from the server only`, async () => {
    const store = await makeStore();
    const call = client(store);
    const guest = 'usr_guest_one';
    const cookie = (await call(`/api/social/overview?userId=${guest}`)).cookie;
    assert.ok(cookie.startsWith('mg_usr_guest_one='));
    const asGuest = { cookie };

    // Two friends of the guest: one accepted, one still pending.
    const friend = (await call('/api/accounts/register', { username: 'friend1', password: PASSWORD, displayName: 'Friend' })).data;
    const other = (await call('/api/accounts/register', { username: 'other1', password: PASSWORD, displayName: 'Other' })).data;
    const auth = (a: any) => ({ authorization: `Bearer ${a.token}` });
    const send = (targetUserId: string) =>
      call('/api/social/friends/request', { sender: { userId: guest, displayName: 'Khách', avatar: '🐺' }, targetUserId }, asGuest);
    const first = await send(friend.account.id);
    await call('/api/social/friends/respond', { userId: friend.account.id, requestId: first.data.request.id, decision: 'accept' }, auth(friend));
    await send(other.account.id);

    await playMatch(store, [{ id: guest, delta: 24 }], 1000);
    await playMatch(store, [{ id: guest, delta: -14 }], 2000);

    const made = await call(
      '/api/accounts/register',
      { username: 'newbie', password: PASSWORD, displayName: 'Newbie', guestId: guest, elo: 9999, matchesPlayed: 50, wins: 50 },
      asGuest
    );
    assert.equal(made.status, 200);
    assert.equal(made.data.claimedGuest, true);
    assert.deepEqual(
      [made.data.account.elo, made.data.account.matchesPlayed, made.data.account.wins],
      [1630, 2, 1],
      'replayed from the server records, the sent numbers are ignored'
    );
    const me = made.data;
    const overview = (await call(`/api/social/overview?userId=${me.account.id}`, undefined, auth(me))).data;
    assert.deepEqual(overview.friends.map((f: any) => f.userId), [friend.account.id]);
    assert.deepEqual(overview.outgoingRequests.map((r: any) => r.receiverId), [other.account.id]);
    const history = (await call(`/api/matches/history?userId=${me.account.id}`, undefined, auth(me))).data;
    assert.deepEqual(history.records.map((r: any) => r.eloDelta), [-14, 24]);
    const theirs = (await call(`/api/social/overview?userId=${friend.account.id}`, undefined, auth(friend))).data;
    assert.deepEqual(theirs.friends.map((f: any) => [f.userId, f.displayName]), [[me.account.id, 'Newbie']]);
    // The pending request still works for the person it was sent to.
    const incoming = (await call(`/api/social/overview?userId=${other.account.id}`, undefined, auth(other))).data.incomingRequests;
    assert.equal(incoming[0].senderId, me.account.id);

    // Once only.
    const second = await call('/api/accounts/register', { username: 'second', password: PASSWORD, displayName: 'Second', guestId: guest }, asGuest);
    assert.equal(second.data.claimedGuest, false);
    assert.deepEqual([second.data.account.elo, second.data.account.matchesPlayed], [1620, 0]);

    // A seat still held under the guest id (registered mid-match) pays into the account.
    await playMatch(store, [{ id: guest, delta: 16 }], 3000);
    const after = (await call('/api/accounts/me', undefined, auth(me))).data.account;
    assert.deepEqual([after.elo, after.matchesPlayed, after.wins], [1646, 3, 2]);
    assert.equal((await call(`/api/matches/history?userId=${me.account.id}`, undefined, auth(me))).data.total, 3);
  });

  test(`guest claim, ${name}: no cookie, a wrong cookie or an existing account take nothing`, async () => {
    const store = await makeStore();
    const call = client(store);
    const guest = 'usr_guest_two';
    const cookie = (await call(`/api/social/overview?userId=${guest}`)).cookie;
    await playMatch(store, [{ id: guest, delta: 24 }], 1000);
    const register = (username: string, guestId: string, headers = {}) =>
      call('/api/accounts/register', { username, password: PASSWORD, displayName: username, guestId }, headers);

    for (const [username, headers] of [
      ['nocookie', {}],
      ['badcookie', { cookie: 'mg_usr_guest_two=forged' }],
    ] as const) {
      const res = await register(username, guest, headers);
      assert.equal(res.status, 200, 'the account is still created as before');
      assert.deepEqual([res.data.claimedGuest, res.data.account.elo], [false, 1620]);
    }
    // An id nobody holds a cookie for cannot be adopted by naming it.
    await playMatch(store, [{ id: 'usr_never_seen', delta: 24 }], 1500);
    assert.equal((await register('grabber', 'usr_never_seen')).data.claimedGuest, false);

    const login = await call('/api/accounts/login', { username: 'nocookie', password: PASSWORD, guestId: guest }, { cookie });
    assert.deepEqual([login.data.account.elo, login.data.account.matchesPlayed], [1620, 0], 'signing in adds nothing');

    // First Google sign-in claims like a registration; the next one does not.
    const google = await call('/api/accounts/google', { credential: 'sub1', guestId: guest }, { cookie });
    assert.deepEqual([google.data.claimedGuest, google.data.account.elo, google.data.account.matchesPlayed], [true, 1644, 1]);
    const again = await call('/api/accounts/google', { credential: 'sub1', guestId: guest }, { cookie });
    assert.deepEqual([again.data.claimedGuest, again.data.account.elo], [false, 1644]);
  });

  test(`leaderboard, ${name}: only rated players, own row marked, nothing private`, async () => {
    const store = await makeStore();
    const call = client(store);
    const reg = async (username: string) =>
      (await call('/api/accounts/register', { username, password: PASSWORD, displayName: username.toUpperCase() })).data;
    const player = await reg('rated@mail.vn');
    await reg('fresh');
    await playMatch(store, [{ id: player.account.id, delta: -14 }], 1000);
    const board = (await call('/api/accounts/list?sort=elo&played=1', undefined, { authorization: `Bearer ${player.token}` })).data;
    assert.equal(board.total, 1, 'the untouched 1620 account does not outrank a real player');
    assert.deepEqual(board.accounts, [
      { displayName: 'RATED@MAIL.VN', avatar: '🐺', region: 'VN', elo: 1606, matchesPlayed: 1, wins: 0, me: true },
    ]);
    assert.equal((await call('/api/accounts/list?played=1')).data.accounts[0].me, false);
  });
}

test('ids say nothing about the login name, and a stranger learns no last-seen time', async () => {
  const call = client(new MemoryStateStore());
  const reg = async (username: string, displayName: string) =>
    (await call('/api/accounts/register', { username, password: PASSWORD, displayName })).data;
  const a = await reg('nguyenvana@mail.vn', 'Sói Xám');
  const b = await reg('tranb', 'Cú Đêm');
  const g = (await call('/api/accounts/google', { credential: '1234567890' })).data;
  assert.match(a.account.id, /^acc_[0-9a-f]{24}$/);
  assert.match(g.account.id, /^acc_[0-9a-f]{24}$/);
  const auth = { authorization: `Bearer ${b.token}` };
  const search = async () => (await call(`/api/social/search?userId=${b.account.id}&q=sói`, undefined, auth)).data.players[0];
  assert.equal(JSON.stringify(await search()).includes('lastSeenAt'), false);
  const req = await call('/api/social/friends/request', { sender: { userId: b.account.id, displayName: 'Cú Đêm', avatar: '🐺' }, targetUserId: a.account.id }, auth);
  await call('/api/social/friends/respond', { userId: a.account.id, requestId: req.data.request.id, decision: 'accept' }, { authorization: `Bearer ${a.token}` });
  assert.equal(typeof (await search()).lastSeenAt, 'number', 'friends still see it');
});

test('a kept guest cookie outlives the browser session and rolls forward', async () => {
  const store = new MemoryStateStore();
  const call = client(store);
  const plain = await checkGuestKey(store, 'usr_tab', undefined);
  assert.equal(plain.setCookie?.includes('Max-Age'), false);
  const kept = await checkGuestKey(store, 'usr_tab', plain.setCookie!.split(';')[0], Date.now(), true, true);
  assert.match(kept.setCookie!, /Max-Age=34560000/);
  assert.equal((await checkGuestKey(store, 'usr_tab', 'mg_usr_tab=forged', Date.now() + 120_000, true, true)).setCookie, undefined);
  assert.equal((await call('/api/social/overview?userId=usr_tab&keep=1', undefined, { cookie: plain.setCookie!.split(';')[0] })).cookie.startsWith('mg_usr_tab='), true);
});

test('a waiting-room seat follows the player who signs in, keeping the host crown', () => {
  const rooms = new RealtimeRoomManager();
  const made = rooms.createOrJoinRoom('ONL-9', { id: 'usr_host', name: 'H', avatar: '🐺', elo: 1620 }, {});
  assert.ok(made.ok);
  const secret = rooms.getOrIssuePlayerSecret('ONL-9', 'usr_host');
  assert.equal(rooms.claimSeat('ONL-9', 'usr_host', 'wrong', 'acc_me'), false);
  assert.equal(rooms.claimSeat('ONL-9', 'usr_host', secret, 'acc_me'), true);
  const room = rooms.getRoom('ONL-9')!;
  assert.deepEqual([room.hostId, room.participants.map((p) => p.id)], ['acc_me', ['acc_me']]);
});

test('a reopened tab takes its seat back with the guest cookie, not with the public id alone', async () => {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store });
  await core.ready;
  const cookie = (await checkGuestKey(store, 'usr_back', undefined)).setCookie!.split(';')[0];
  const join = async (header: string | undefined) => {
    const sent: Array<Record<string, any>> = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (raw) => void sent.push(JSON.parse(raw)), close: () => { sock.readyState = 3; } };
    const handlers = core.onConnection(sock, '1.1.1.1', header);
    handlers.onMessage(JSON.stringify({ type: 'room:join', code: 'ONL-5', user: { id: 'usr_back', name: 'Khách' } }));
    for (let i = 0; i < 100 && !sent.some((m) => m.type === 'room:joined' || m.type === 'error'); i++) await new Promise((r) => setTimeout(r, 5));
    return { handlers, sent };
  };
  const first = await join(cookie);
  first.handlers.onClose(); // tab closed: the room secret died with its sessionStorage
  await new Promise((r) => setTimeout(r, 20));
  assert.ok((await join('mg_usr_back=forged')).sent.some((m) => m.type === 'error'));
  assert.ok((await join(cookie)).sent.some((m) => m.type === 'room:joined'));
});
