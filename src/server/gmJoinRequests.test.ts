// Moderator rooms are listed without their code; getting in from the list needs the host's yes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GMRoomManager, type GMHostRequest } from './gmRooms.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import netlifyApiHandler, { resetNetlifyApiTestStore } from '../../netlify/functions/api.mts';

// A row carries these and exactly one label: the host's name, or how long the room has been open.
const LIST_KEYS = ['claimedCount', 'deckMode', 'openMin', 'playerCount', 'ref'];
const NAMED_KEYS = ['claimedCount', 'deckMode', 'hostName', 'playerCount', 'ref'];
const MIN = 60_000;

function room(mgr = new GMRoomManager(), code = 'GM-4821', seats = 6, hostNet?: string) {
  const made = mgr.syncFromHost(code, 'host', { deckMode: 'virtual_deck', status: 'setup', playerCount: seats }, undefined, hostNet);
  assert.ok(made.ok);
  const ref = () => mgr.exportSnapshot(code)!.ref!;
  return { mgr, code, ref: ref(), secret: made.hostSecret };
}

function ask(mgr: GMRoomManager, ref: string, id: string, options: Parameters<GMRoomManager['ask']>[2] = {}, name = id) {
  const res = mgr.ask(ref, { id, name, avatar: '🦊' }, options);
  assert.ok(res.ok, res.ok ? '' : res.error);
  return res;
}

const ids = (mgr: GMRoomManager, code: string) => mgr.hostRequests(code).map((r) => r.id);

test('the public list has exactly these fields: no code, nothing made from it', () => {
  const { mgr, ref } = room();
  const [row] = mgr.listRooms();
  assert.deepEqual(Object.keys(row).sort(), LIST_KEYS);
  assert.doesNotMatch(JSON.stringify(mgr.listRooms()), /4821|gm_|matchId|code|hostId|host/i);
  mgr.setHostName('GM-4821', 'Huy');
  assert.deepEqual(Object.keys(mgr.listRooms()[0]).sort(), NAMED_KEYS);
  assert.equal(mgr.listRooms()[0].hostName, 'Huy');
  assert.equal(row.ref, ref);
  assert.notEqual(room().ref, ref, 'the same code gets another ref: it is random');
  assert.equal(mgr.codeOfRef(ref), 'GM-4821');
});

test('ask, accept: the request token becomes the seat token, so a reload needs no second yes', () => {
  const { mgr, code, ref } = room();
  const res = ask(mgr, ref, 'u_an', {}, 'An');
  assert.equal(res.status.state, 'pending');
  assert.equal(mgr.getHostState(code)!.seats.filter((s) => s.claimedByUserId).length, 0, 'asking takes no seat');
  const [shown] = mgr.hostRequests(code);
  assert.deepEqual([shown.name, shown.avatar], ['An', '🦊']);
  assert.doesNotMatch(JSON.stringify(shown), /u_an|net|token/i);

  assert.ok(mgr.decide(code, [shown.id], true));
  const status = mgr.askStatus(ref, 'u_an', res.token!);
  assert.ok(status.state === 'seated' && status.view.code === code);
  assert.equal(mgr.hostRequests(code).length, 0);
  const back = mgr.joinAsPlayer(code, { id: 'u_an', name: 'An' }, { playerToken: res.token });
  assert.ok(back.ok && back.view.mySeat);
  assert.equal(mgr.joinAsPlayer(code, { id: 'u_an', name: 'An' }).ok, false, 'the seat still wants its token');
});

test('cancel takes the request back, and only with its token', () => {
  const { mgr, code, ref } = room();
  const { token } = ask(mgr, ref, 'u_an');
  assert.equal(mgr.cancelAsk(ref, 'u_an', 'wrong'), null);
  assert.equal(mgr.hostRequests(code).length, 1);
  assert.equal(mgr.cancelAsk(ref, 'u_an', token!), code);
  assert.equal(mgr.hostRequests(code).length, 0);
  assert.equal(mgr.askStatus(ref, 'u_an', token!).state, 'gone');
});

test('a no is remembered for a while: no asking again, by the same tab or another of the same browser', () => {
  const { mgr, code, ref } = room();
  const now = Date.now();
  const { token } = ask(mgr, ref, 'u_an', { device: 'phone1', now });
  assert.ok(mgr.decide(code, ids(mgr, code), false, now));
  assert.equal(mgr.askStatus(ref, 'u_an', token!, now).state, 'declined');
  assert.equal(ask(mgr, ref, 'u_an', { device: 'phone1', now: now + MIN }).status.state, 'declined');
  assert.equal(ask(mgr, ref, 'u_other_tab', { device: 'phone1', now: now + MIN }).status.state, 'declined');
  assert.equal(mgr.hostRequests(code).length, 0);
  assert.equal(ask(mgr, ref, 'u_an', { device: 'phone1', now: now + 3 * MIN }).status.state, 'pending');
});

test('accept all seats every one of them', () => {
  const { mgr, code, ref } = room();
  for (const id of ['u_1', 'u_2', 'u_3']) ask(mgr, ref, id);
  assert.ok(mgr.decide(code, ids(mgr, code), true));
  assert.equal(mgr.getHostState(code)!.seats.filter((s) => s.claimedByUserId).length, 3);
});

test('asking never grows the table; the host\'s yes does', () => {
  const { mgr, code, ref } = room(new GMRoomManager(), 'GM-1111', 4);
  for (let i = 0; i < 6; i++) ask(mgr, ref, `u_${i}`);
  assert.equal(mgr.getHostState(code)!.seats.length, 4);
  mgr.decide(code, ids(mgr, code), true);
  assert.equal(mgr.getHostState(code)!.seats.length, 6);
});

test('full, started, closed and unanswered each end the wait with their own word', () => {
  const full = room(new GMRoomManager(), 'GM-2222', 20);
  const waiting = ask(full.mgr, full.ref, 'u_late');
  for (let i = 0; i < 20; i++) assert.ok(full.mgr.joinAsPlayer(full.code, { id: `q${i}`, name: `Q${i}` }).ok);
  assert.equal(full.mgr.askStatus(full.ref, 'u_late', waiting.token!).state, 'full');
  assert.equal(full.mgr.hostRequests(full.code).length, 0);
  assert.equal(ask(full.mgr, full.ref, 'u_more').status.state, 'full');

  const started = room();
  const early = ask(started.mgr, started.ref, 'u_an');
  const [id] = ids(started.mgr, started.code);
  assert.ok(started.mgr.syncFromHost(started.code, 'host', { status: 'in_match', phase: 'night' }).ok);
  assert.equal(started.mgr.askStatus(started.ref, 'u_an', early.token!).state, 'started');
  assert.equal(started.mgr.decide(started.code, [id], true), false);
  assert.equal(ask(started.mgr, started.ref, 'u_new').status.state, 'started');
  assert.ok(started.mgr.syncFromHost(started.code, 'host', { resetMatch: true }).ok);
  assert.equal(started.mgr.hostRequests(started.code).length, 0, 'the old request does not come back');

  const closed = room();
  const c = ask(closed.mgr, closed.ref, 'u_an');
  closed.mgr.pruneIdleRooms(Date.now() + 3 * 60 * MIN);
  assert.equal(closed.mgr.askStatus(closed.ref, 'u_an', c.token!).state, 'closed');

  const slow = room();
  const now = Date.now();
  const s = ask(slow.mgr, slow.ref, 'u_an', { now });
  assert.equal(slow.mgr.askStatus(slow.ref, 'u_an', s.token!, now + 6 * MIN).state, 'gone');
  assert.equal(slow.mgr.hostRequests(slow.code, undefined, now + 6 * MIN).length, 0);
});

test('a second tab of one browser replaces the first; one person waits on one room at a time', () => {
  const mgr = new GMRoomManager();
  const a = room(mgr, 'GM-3001');
  const b = room(mgr, 'GM-3002');
  const first = ask(mgr, a.ref, 'u_tab1', { device: 'phone1' });
  const second = ask(mgr, a.ref, 'u_tab2', { device: 'phone1' });
  assert.equal(mgr.hostRequests(a.code).length, 1);
  assert.equal(mgr.askStatus(a.ref, 'u_tab1', first.token!).state, 'gone');
  assert.equal(mgr.askStatus(a.ref, 'u_tab2', second.token!).state, 'pending');

  const moved = ask(mgr, b.ref, 'u_tab2', { device: 'phone1' });
  assert.deepEqual(moved.changed.sort(), [a.code, b.code]);
  assert.equal(mgr.hostRequests(a.code).length, 0);
  assert.equal(mgr.hostRequests(b.code).length, 1);
  // The same tap twice adds nothing, and somebody else's id is no key to their request.
  assert.deepEqual(ask(mgr, b.ref, 'u_tab2', { device: 'phone1', token: moved.token }).changed, []);
  assert.equal(mgr.ask(b.ref, { id: 'u_tab2', name: 'x' }, { device: 'thief' }).ok, false);
});

test('taken off a seat: the code only gets a request, and one yes seats it again', () => {
  const { mgr, code, ref } = room();
  const join = (id: string, device: string) => mgr.joinAsPlayer(code, { id, name: id }, { device });
  assert.ok(join('u_an', 'phone1').ok);
  const free = () => {
    const seats = mgr.getHostState(code)!.seats.map((s) => ({ ...s, releaseClaim: Boolean(s.claimedByUserId) }));
    assert.ok(mgr.syncFromHost(code, 'host', { seats }).ok);
  };
  free();
  for (const id of ['u_an', 'u_new_tab']) {
    const back = join(id, 'phone1');
    assert.ok(!back.ok && back.code === 'NEEDS_HOST' && back.ask?.ref === ref);
  }
  assert.equal(mgr.getHostState(code)!.seats.filter((s) => s.claimedByUserId).length, 0);
  assert.ok(join('u_binh', 'phone2').ok, 'a phone never removed still walks in');

  // Asking is allowed at once: a removal by mistake costs the host one tap.
  const { token } = ask(mgr, ref, 'u_an', { device: 'phone1' });
  mgr.decide(code, ids(mgr, code), true);
  assert.equal(mgr.askStatus(ref, 'u_an', token!).state, 'seated');
  assert.ok(join('u_late', 'phone3').ok);

  // Removed again and this time turned down: the usual wait applies, and it survives a sleep.
  free();
  ask(mgr, ref, 'u_an', { device: 'phone1' });
  mgr.decide(code, ids(mgr, code), false);
  assert.equal(ask(mgr, ref, 'u_an', { device: 'phone1' }).status.state, 'declined');
  const woke = new GMRoomManager();
  woke.importSnapshot(JSON.parse(JSON.stringify(mgr.exportSnapshot(code))));
  const after = woke.joinAsPlayer(code, { id: 'u_tab3', name: 'x' }, { device: 'phone1' });
  assert.equal(after.ok ? null : after.code, 'NEEDS_HOST');
});

test('caps: 20 waiting per room, 8 per network across rooms, 5 refusals per network', () => {
  const mgr = new GMRoomManager();
  const a = room(mgr, 'GM-4001');
  const b = room(mgr, 'GM-4002');
  for (let i = 0; i < 20; i++) ask(mgr, a.ref, `u_${i}`, { net: `n${i}` });
  const over = mgr.ask(a.ref, { id: 'u_21', name: 'x' }, { net: 'n21' });
  assert.ok(!over.ok && over.code === 'TOO_MANY');

  for (let i = 0; i < 8; i++) ask(mgr, b.ref, `v_${i}`, { net: 'one' });
  const c = room(mgr, 'GM-4003');
  const ninth = mgr.ask(c.ref, { id: 'v_8', name: 'x' }, { net: 'one' });
  assert.ok(!ninth.ok && ninth.code === 'TOO_MANY');
  assert.equal(ask(mgr, c.ref, 'w_1', { net: 'two' }).status.state, 'pending');

  for (let i = 0; i < 5; i++) {
    ask(mgr, c.ref, `x_${i}`, { net: 'three' });
    mgr.decide(c.code, ids(mgr, c.code), false);
  }
  assert.equal(mgr.ask(c.ref, { id: 'x_5', name: 'x' }, { net: 'three' }).ok, false);
});

test('asking does not keep a room alive or reorder the list', () => {
  const { mgr, code, ref } = room();
  const before = mgr.getHostState(code)!.updatedAt;
  ask(mgr, ref, 'u_an', { now: before + MIN });
  mgr.decide(code, ids(mgr, code), false, before + MIN);
  assert.equal(mgr.getHostState(code)!.updatedAt, before);
});

test('the name shown to the host goes through the name filter, the face is never words', () => {
  const { mgr, code, ref } = room();
  mgr.ask(ref, { id: 'u_fake', name: 'Quản Trò', avatar: 'ADMIN' });
  const [shown] = mgr.hostRequests(code);
  assert.deepEqual([shown.name, shown.avatar], ['Người chơi', '🐺']);
  assert.equal(mgr.ask(ref, { id: 'u_x', name: '  ' }).ok, false);
});

test('a yes from the host is not held to the 8-seat cap; requests survive the DO sleeping', () => {
  const { mgr, code, ref } = room(new GMRoomManager(), 'GM-5001', 8, 'home');
  for (let i = 0; i < 8; i++) assert.ok(mgr.joinAsPlayer(code, { id: `s${i}`, name: `s${i}` }, { net: 'stranger' }).ok);
  const { token } = ask(mgr, ref, 'late', { net: 'stranger' });
  mgr.decide(code, ids(mgr, code), true);
  assert.equal(mgr.askStatus(ref, 'late', token!).state, 'seated');

  const next = ask(mgr, ref, 'u_next', { net: 'stranger' });
  const woke = new GMRoomManager();
  woke.importSnapshot(JSON.parse(JSON.stringify(mgr.exportSnapshot(code))));
  assert.equal(woke.codeOfRef(ref), code);
  assert.equal(woke.askStatus(ref, 'u_next', next.token!).state, 'pending');
  assert.equal(woke.joinAsPlayer(code, { id: 's9', name: 's9' }, { net: 'stranger' }).ok, false);
});

// ---- Over the wire ----

test('the list shows the host\'s profile name only when the sync proves the id is the caller\'s', async () => {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store, disableRateLimits: true });
  await core.ready;
  const send = (req: Request) => core.apiRouter.handleRequest(req);
  const call = async (req: Request) => (await send(req)).json() as Promise<any>;
  const register = (username: string, displayName: string) =>
    call(post('/api/accounts/register', { username, password: 'mat-khau-rat-dai-9', displayName }));
  const huy = await register('huy_host', 'Huy Trần');
  const guest = 'usr_khach1';
  const seen = await send(post('/api/presence/heartbeat', { userId: guest, displayName: 'Khách Na' }));
  const cookie = seen.headers.get('set-cookie')!.split(';')[0];

  const open = async (code: string, hostId: string, headers: Record<string, string> = {}) => {
    assert.equal((await send(post(`/api/gm-rooms/${code}/sync`, { hostId, status: 'setup', playerCount: 6 }, headers))).status, 200);
    const rooms = (await call(new Request('http://localhost/api/gm-rooms'))).rooms;
    assert.doesNotMatch(JSON.stringify(rooms).replace(/"ref":"[^"]*"/g, ''), /acc_|usr_|hostId|GM-/); // a random ref may spell "GM-"
    const { ref } = core.gmRoomManager.exportSnapshot(code)!;
    return rooms.find((r: { ref: string }) => r.ref === ref);
  };
  const token = (who: any) => ({ authorization: `Bearer ${who.token}` });
  assert.equal((await open('GM-8001', huy.account.id, token(huy))).hostName, 'Huy Trần');
  const stolen = await open('GM-8002', huy.account.id);
  assert.deepEqual(Object.keys(stolen).sort(), LIST_KEYS, 'no token, no borrowed name');
  assert.equal((await open('GM-8003', guest, { cookie })).hostName, 'Khách Na');
  assert.deepEqual(Object.keys(await open('GM-8004', guest)).sort(), LIST_KEYS, 'a guest id without its cookie');
  const fake = await send(post('/api/presence/heartbeat', { userId: 'usr_gia', displayName: 'Quản Trò' }));
  const theirs = fake.headers.get('set-cookie')!.split(';')[0];
  assert.deepEqual(Object.keys(await open('GM-8005', 'usr_gia', { cookie: theirs })).sort(), LIST_KEYS, 'a reserved name is not shown');
  core.closeAll();
});

function mockSocket() {
  const sent: Array<Record<string, any>> = [];
  const sock: CoreSocket = {
    readyState: WS_OPEN,
    send: (raw: string) => void sent.push(JSON.parse(raw)),
    close() {
      sock.readyState = 3;
    },
  };
  const last = (type: string) => sent.filter((m) => m.type === type).at(-1)!;
  return { sock, sent, last };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('host and asker are told by push: asked, gone from the screen, back, accepted', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const call = async (req: Request) => (await core.apiRouter.handleRequest(req)).json() as Promise<any>;
  const made = await call(post('/api/gm-rooms/GM-6001/sync', { hostId: 'host', deckMode: 'virtual_deck', status: 'setup', playerCount: 6 }));
  const secret = { 'x-gm-host-secret': made.hostSecret };

  const host = mockSocket();
  const hostLink = core.onConnection(host.sock, '127.0.0.1');
  const list = await call(new Request('http://localhost/api/gm-rooms'));
  assert.deepEqual(Object.keys(list.rooms[0]).sort(), LIST_KEYS);
  await hostLink.onMessage(JSON.stringify({ type: 'room:list' }));
  assert.deepEqual(Object.keys(host.last('gm:room_list').rooms[0]).sort(), LIST_KEYS);
  const { ref } = list.rooms[0];

  const asked = await call(post('/api/gm-rooms/ask', { action: 'ask', ref, device: 'd1', user: { id: 'u_an', name: 'An', avatar: '🦊' } }));
  assert.equal(asked.state, 'pending');
  assert.doesNotMatch(JSON.stringify(asked), /6001/);
  // The host was offline when the request came in: it is there when the screen wakes.
  await hostLink.onMessage(JSON.stringify({ type: 'gm:subscribe_host', code: 'GM-6001', hostSecret: made.hostSecret }));
  const shown = () => host.last('gm:host_requests').requests as GMHostRequest[];
  assert.equal(shown()[0].name, 'An');
  assert.equal(shown()[0].away, true);

  const asker = mockSocket();
  let askerLink = core.onConnection(asker.sock, '127.0.0.1');
  const watch = JSON.stringify({ type: 'gm:subscribe_request', ref, userId: 'u_an', token: asked.token });
  await askerLink.onMessage(watch);
  assert.equal(asker.last('gm:request_state').state, 'pending');
  assert.doesNotMatch(JSON.stringify(asker.sent), /6001/);
  assert.equal(shown()[0].away, undefined);

  askerLink.onClose();
  assert.equal(shown()[0].away, true, 'closing the tab shows at once');
  const again = mockSocket();
  askerLink = core.onConnection(again.sock, '127.0.0.1');
  await askerLink.onMessage(watch);
  assert.equal(shown()[0].away, undefined);

  const url = '/api/gm-rooms/GM-6001/requests';
  assert.equal((await core.apiRouter.handleRequest(post(url, { ids: [shown()[0].id], accept: true }))).status, 403);
  const answer = await call(post(url, { ids: [shown()[0].id], accept: true }, secret));
  assert.equal(answer.room.seats.filter((s: any) => s.claimedByUserId).length, 1);
  assert.deepEqual(answer.requests, []);
  assert.equal(again.last('gm:request_state').state, 'seated');
  assert.equal(again.last('gm:request_state').view.code, 'GM-6001');
  assert.equal(host.last('gm:host_state').room.seats[0].claimedByUserId, 'u_an');
  // Seated, this socket now gets the table's news like any player's.
  await call(post('/api/gm-rooms/GM-6001/sync', { hostId: 'host', status: 'in_match', phase: 'night' }, secret));
  assert.equal(again.last('gm:player_state').view.status, 'in_match');

  // A decline reaches the asker without touching the host's table.
  await call(post('/api/gm-rooms/GM-6001/sync', { hostId: 'host', resetMatch: true }, secret));
  const b = await call(post('/api/gm-rooms/ask', { action: 'ask', ref, user: { id: 'u_binh', name: 'Bình' } }));
  const binh = mockSocket();
  await core.onConnection(binh.sock, '127.0.0.1').onMessage(JSON.stringify({ type: 'gm:subscribe_request', ref, userId: 'u_binh', token: b.token }));
  const tables = host.sent.filter((m) => m.type === 'gm:host_state').length;
  await call(post(url, { ids: [shown()[0].id], accept: false }, secret));
  assert.equal(binh.last('gm:request_state').state, 'declined');
  assert.equal(host.sent.filter((m) => m.type === 'gm:host_state').length, tables);
  core.closeAll();
});

test('a socket waking from hibernation is still waiting', async () => {
  const mgr = new GMRoomManager();
  const { code, ref } = room(mgr);
  const { token } = ask(mgr, ref, 'u_an');
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    initialSnapshot: { version: 1, savedAt: Date.now(), onlineRooms: [], gmRooms: mgr.exportAllSnapshots() },
  });
  await core.ready;
  const s = mockSocket();
  core.rehydrateSocket(s.sock, { clientIp: '127.0.0.1', connectedAt: Date.now(), gmPlayer: { code, userId: 'u_an', playerToken: token!, ref } } as any);
  const [shown] = core.gmRoomManager.hostRequests(code);
  core.gmRoomManager.decide(code, [shown.id], false);
  core.closeAll();
});

test('Netlify: the list, asking by ref, and the answer work from the store alone', async () => {
  resetNetlifyApiTestStore();
  const call = async (req: Request) => (await netlifyApiHandler(req)).json() as Promise<any>;
  const made = await call(post('/api/gm-rooms/GM-7001/sync', { hostId: 'host', deckMode: 'virtual_deck', status: 'setup', playerCount: 6 }));
  const secret = { 'x-gm-host-secret': made.hostSecret };
  const list = await call(new Request('http://localhost/api/gm-rooms'));
  assert.deepEqual(Object.keys(list.rooms[0]).sort(), LIST_KEYS);
  const { ref } = list.rooms[0];
  const asked = await call(post('/api/gm-rooms/ask', { action: 'ask', ref, user: { id: 'u_an', name: 'An' } }));
  assert.equal(asked.state, 'pending');
  const host = await call(new Request('http://localhost/api/gm-rooms/GM-7001/host', { headers: secret }));
  await call(post('/api/gm-rooms/GM-7001/requests', { ids: [host.requests[0].id], accept: true }, secret));
  const status = await call(post('/api/gm-rooms/ask', { action: 'status', ref, user: { id: 'u_an' }, token: asked.token }));
  assert.equal(status.state, 'seated');
  assert.equal((await call(post('/api/gm-rooms/ask', { action: 'ask', ref: 'r_nothing', user: { id: 'u_b', name: 'B' } }))).state, 'closed');
});

test('a taken chair opens only to its seat token, not to a signed-in session', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const call = async (path: string, body: unknown, headers: Record<string, string> = {}) =>
    (await core.apiRouter.handleRequest(post(path, body, headers))).json() as Promise<any>;
  const account = await call('/api/accounts/register', { username: 'lan_anh', password: 'mat-khau-rat-dai-9', displayName: 'Lan Anh' });
  await call('/api/gm-rooms/GM-SEAT/sync', { hostId: 'usr_gm', status: 'setup', playerCount: 6 });
  const session = { authorization: `Bearer ${account.token}` };
  for (const id of ['gmp_tab1', account.account.id]) {
    const join = (headers: Record<string, string>) => call('/api/gm-rooms/GM-SEAT/join', { user: { id, name: 'X' } }, headers);
    const seated = await join({});
    assert.ok(seated.playerToken);
    const tries: Record<string, string>[] = [{}, session, { 'x-gm-player-token': 'wrong' }, { ...session, 'x-gm-player-token': 'wrong' }];
    for (const headers of tries) {
      assert.equal((await join(headers)).code, 'SEAT_IN_USE', `${id} ${Object.keys(headers)}`);
    }
    assert.equal((await join({ 'x-gm-player-token': seated.playerToken })).ok, true);
  }
  core.closeAll();
});

// ---- A table whose moderator has left (browser closed, long lock) leaves the public list ----

const listed = (mgr: GMRoomManager, now: number) => mgr.listRooms(now).map((r) => r.ref);

test('a table is listed only while its moderator was around in the last 3 minutes; the code always works', () => {
  const { mgr, code, ref } = room();
  const t0 = Date.now();
  mgr.seeHost(code, t0);
  assert.deepEqual(listed(mgr, t0 + 2.4 * MIN), [ref], 'a locked phone or a dropped link is not leaving');
  assert.deepEqual(listed(mgr, t0 + 3.1 * MIN), []);
  const waiting = ask(mgr, ref, 'u_an', { now: t0 + 3.1 * MIN });
  assert.deepEqual([waiting.status.state, (waiting.status as { away?: boolean }).away], ['pending', true]);
  assert.ok(mgr.joinAsPlayer(code, { id: 'u_qr', name: 'QR' }).ok, 'the room is still there');

  const woke = new GMRoomManager();
  woke.importSnapshot(JSON.parse(JSON.stringify(mgr.exportSnapshot(code))));
  assert.deepEqual(listed(woke, t0 + 3.1 * MIN), [], 'gone is remembered through a sleep');
  assert.equal(mgr.seeHost(code, t0 + 3.2 * MIN, t0 + 3.2 * MIN).back, true);
  assert.deepEqual(listed(mgr, t0 + 3.2 * MIN), [ref]);
  const status = mgr.askStatus(ref, 'u_an', waiting.token!, t0 + 3.2 * MIN);
  assert.deepEqual([status.state, 'away' in status], ['pending', false], 'the request is still good');
});

test('over the wire: closing the browser hides the table for open lists and waiting phones, coming back shows it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const call = async (req: Request) => (await core.apiRouter.handleRequest(req)).json() as Promise<any>;
  const made = await call(post('/api/gm-rooms/GM-6100/sync', { hostId: 'host', status: 'setup', playerCount: 6 }));
  const subscribe = JSON.stringify({ type: 'gm:subscribe_host', code: 'GM-6100', hostSecret: made.hostSecret });
  const host = mockSocket();
  const hostLink = core.onConnection(host.sock, '127.0.0.1');
  await hostLink.onMessage(subscribe);

  const viewer = mockSocket();
  core.onConnection(viewer.sock, '127.0.0.2');
  const rows = () => viewer.last('gm:room_list')?.rooms.length;
  const { rooms } = await call(new Request('http://localhost/api/gm-rooms'));
  const asked = await call(post('/api/gm-rooms/ask', { action: 'ask', ref: rooms[0].ref, user: { id: 'u_an', name: 'An' } }));
  const phone = mockSocket();
  await core.onConnection(phone.sock, '127.0.0.3').onMessage(JSON.stringify({ type: 'gm:subscribe_request', ref: rooms[0].ref, userId: 'u_an', token: asked.token }));

  await hostLink.onClose();
  assert.ok(core.getNextAlarmAt()! <= Date.now() + 3 * MIN + 1, 'a sleeping server is woken to take the table off');
  t.mock.timers.tick(2 * MIN);
  await core.tick(Date.now());
  assert.equal((await call(new Request('http://localhost/api/gm-rooms'))).rooms.length, 1);
  assert.equal(phone.last('gm:request_state').away, undefined);

  t.mock.timers.tick(1.1 * MIN);
  await core.tick(Date.now());
  assert.equal(rows(), 0, 'pushed to a list already open');
  assert.equal(phone.last('gm:request_state').away, true);
  assert.equal((await call(new Request('http://localhost/api/gm-rooms'))).rooms.length, 0);

  const back = mockSocket();
  await core.onConnection(back.sock, '127.0.0.1').onMessage(subscribe);
  assert.equal(rows(), 1);
  assert.deepEqual([phone.last('gm:request_state').state, phone.last('gm:request_state').away], ['pending', undefined]);
  core.closeAll();
});

test('a socket kept open counts by its last ping: a phone locked for long is away', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const made = (await (await core.apiRouter.handleRequest(post('/api/gm-rooms/GM-6200/sync', { hostId: 'host', status: 'setup', playerCount: 6 }))).json()) as any;
  const host = mockSocket();
  // Cloudflare answers pings itself; only the time of the last one is left for the sleeping object to read.
  let pinged = 0;
  (host.sock as CoreSocket).lastPingAt = () => pinged;
  await core.onConnection(host.sock, '127.0.0.1').onMessage(JSON.stringify({ type: 'gm:subscribe_host', code: 'GM-6200', hostSecret: made.hostSecret }));
  for (let i = 0; i < 20; i++) {
    t.mock.timers.tick(MIN / 2);
    pinged = Date.now();
    await core.tick(Date.now());
  }
  assert.equal(core.gmRoomManager.listRooms().length, 1, 'ten quiet minutes with pings: still there');
  t.mock.timers.tick(3.1 * MIN);
  await core.tick(Date.now());
  assert.equal(core.gmRoomManager.listRooms().length, 0);
  core.closeAll();
});

test('Netlify: a polling moderator stays listed and is written down at most twice a minute', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  resetNetlifyApiTestStore();
  const call = async (req: Request) => (await netlifyApiHandler(req)).json() as Promise<any>;
  const made = await call(post('/api/gm-rooms/GM-7100/sync', { hostId: 'host', status: 'setup', playerCount: 6 }));
  const writes = t.mock.method(MemoryStateStore.prototype, 'setJSON');
  const poll = () => call(new Request('http://localhost/api/gm-rooms/GM-7100/host', { headers: { 'x-gm-host-secret': made.hostSecret } }));
  for (let i = 0; i < 120; i++) {
    t.mock.timers.tick(2500);
    await poll();
  }
  const saved = writes.mock.calls.filter((c) => String(c.arguments[0]).startsWith('gm_rooms/')).length;
  assert.ok(saved >= 9 && saved <= 11, `5 minutes of polling wrote ${saved} times`);
  const list = async () => (await call(new Request('http://localhost/api/gm-rooms'))).rooms.length;
  assert.equal(await list(), 1);
  t.mock.timers.tick(3.1 * MIN);
  assert.equal(await list(), 0);
  await poll();
  assert.equal(await list(), 1);
});
