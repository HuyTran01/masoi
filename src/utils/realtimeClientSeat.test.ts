import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from '../server/realtimeCore.ts';
import { createApiRouter } from '../server/apiRouter.ts';
import { MemoryStateStore } from '../server/stateStore.ts';

// The real client against the real server core: after every "the join came to nothing" the seats must match the screen.
let online = true;
let mute = false; // the link looks open and nothing sent on it arrives
const store = new MemoryStateStore();
const core = createRealtimeCore({ store, disableRateLimits: true });
const http = createApiRouter({ store, isNetlify: false, persistRooms: false, roomManager: core.roomManager, disableRateLimits: true });
const httpCalls: string[] = [];
const timers: Array<{ fn: () => void; dead?: boolean }> = [];
const sockets: Sock[] = [];

class Sock {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0;
  onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: (e: { code: number }) => void; onerror?: () => void;
  private server?: ReturnType<typeof core.onConnection>;
  url: string;
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
    queueMicrotask(() => {
      if (!online) return this.drop();
      const out = (data: string) => queueMicrotask(() => this.onmessage?.({ data }));
      this.server = core.onConnection({ readyState: WS_OPEN, send: out, close() {} } as CoreSocket, '127.0.0.1');
      this.readyState = 1;
      this.onopen?.();
    });
  }
  send(raw: string) { if (!mute) void this.server?.onMessage(raw); }
  close() { this.readyState = 3; void this.server?.onClose(); }
  drop() { this.readyState = 3; void this.server?.onClose(); this.onclose?.({ code: 1006 }); }
}
const later = (fn: () => void) => timers.push({ fn }) - 1;
const clear = (id: number) => { if (timers[id]) timers[id].dead = true; };
const mem = new Map<string, string>();
const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
Object.assign(globalThis, {
  window: { location: { protocol: 'http:', host: 'x' }, setTimeout: later, setInterval: () => 0, clearTimeout: clear, clearInterval() {}, addEventListener() {} },
  document: { hidden: false, addEventListener() {} },
  WebSocket: Sock, localStorage: storage, sessionStorage: storage,
  fetch: async (url: string, init?: RequestInit) => {
    httpCalls.push(`${online ? 'sent' : 'lost'} ${url}`);
    if (!online) throw new Error('offline');
    return http.handleRequest(new Request(`http://x${url}`, { method: init?.method, headers: init?.headers, body: init?.body }));
  },
});

const { realtimeClient } = await import('./realtimeClient.ts');
const events: Array<{ type: string; code?: string }> = [];
realtimeClient.subscribe((e) => events.push(e));

const settle = () => new Promise((r) => setTimeout(r, 10));
/** Fire every pending client timer (reconnects, upgrade probes), a few rounds. */
const runTimers = async () => {
  for (let round = 0; round < 4; round++) {
    for (const t of timers.splice(0)) if (!t.dead) t.fn();
    await settle();
  }
};
const peer = (ip: string) => {
  const conn = core.onConnection({ readyState: WS_OPEN, send() {}, close() {} } as CoreSocket, ip);
  return { send: async (m: object) => { await conn.onMessage(JSON.stringify(m)); await settle(); }, close: () => conn.onClose() };
};
const seats = (code: string) => (core.roomManager.getRoom(code)?.participants ?? []).filter((p) => p.connected !== false).map((p) => p.id);
const user = (id: string) => ({ id, name: id, avatar: 'a', elo: 1500 });
const join = (code: string) => realtimeClient.createOrJoinRoom({ code, user: user('me'), createIfMissing: false });
const wardrobe = () => realtimeClient.updateAvatarConfig({ hat: 'crown', cloakColor: 1 });
// The lobby panel calls this when it stops waiting for an answer.
const giveUp = (code: string) => (realtimeClient as { withdrawJoin?: (c: string) => void }).withdrawJoin?.(code);

/** A full 4-seat room, one of whose players can walk out. */
async function fullRoom(code: string) {
  const host = peer('10.0.0.1');
  await host.send({ type: 'room:join', code, user: user('host'), villageSize: 4 });
  const guests = [];
  for (const id of ['g1', 'g2', 'g3']) {
    const g = peer('10.0.0.2');
    await g.send({ type: 'room:join', code, user: user(id) });
    guests.push(g);
  }
  return { host, guests };
}

test('a refused join is forgotten: saving the wardrobe later takes no seat', async () => {
  const { guests } = await fullRoom('FULL1');
  join('FULL1');
  await settle();
  await guests[0].send({ type: 'room:leave', code: 'FULL1' });
  wardrobe();
  await settle();
  assert.ok(!seats('FULL1').includes('me'));
});

test('a refused join is forgotten: a socket that reconnects takes no seat', async () => {
  const { guests } = await fullRoom('FULL2');
  join('FULL2');
  await settle();
  await guests[0].send({ type: 'room:leave', code: 'FULL2' });
  sockets.filter((s) => s.url.includes('FULL2')).at(-1)?.drop();
  await runTimers();
  assert.ok(!seats('FULL2').includes('me'));
});

test('a refused code leaves me in the room I was hosting, connected', async () => {
  await fullRoom('FULL3');
  realtimeClient.createOrJoinRoom({ code: 'MINE', user: user('me') });
  await settle();
  join('FULL3');
  await runTimers();
  assert.deepEqual(seats('MINE'), ['me']);
  assert.ok(!seats('FULL3').includes('me'));
  realtimeClient.leaveRoom('MINE', 'me');
  await runTimers();
});

const everyone = (code: string) => core.roomManager.getRoom(code)!.participants.map((p) => p.id);

test('the seat in the room I came from is given back once the next room has seated me, not before', async () => {
  for (const code of ['LOBBYA', 'LOBBYB']) await peer('10.0.0.5').send({ type: 'room:join', code, user: user('host' + code) });
  join('LOBBYA');
  await settle();
  join('LOBBYB');
  assert.ok(everyone('LOBBYA').includes('me'), 'given back before the answer');
  await runTimers();
  assert.ok(everyone('LOBBYB').includes('me'));
  assert.ok(!everyone('LOBBYA').includes('me'), 'the old room still holds a chair it can deal in');
  realtimeClient.leaveRoom('LOBBYB', 'me');
  await runTimers();
});

test('moving to another room keeps my seat in a match that is already running', async () => {
  const hosts = peer('10.0.0.6');
  await hosts.send({ type: 'room:join', code: 'RUNS', user: user('hostRUNS') });
  join('RUNS');
  await settle();
  await hosts.send({ type: 'room:fill_bots', code: 'RUNS' });
  await hosts.send({ type: 'room:start', code: 'RUNS' });
  await settle();
  await peer('10.0.0.6').send({ type: 'room:join', code: 'NEXT', user: user('hostNEXT') });
  join('NEXT');
  await runTimers();
  assert.ok(everyone('NEXT').includes('me') && everyone('RUNS').includes('me'));
  realtimeClient.leaveRoom('NEXT', 'me');
  await runTimers();
});

test('a join given up while the network is down is never sent', async () => {
  const host = peer('10.0.0.3');
  await host.send({ type: 'room:join', code: 'LOST', user: user('host') });
  online = false;
  join('LOST');
  await settle();
  giveUp('LOST');
  online = true;
  await runTimers();
  assert.deepEqual(seats('LOST'), ['host']);
});

test('giving up never takes away a seat in a running match', async () => {
  const host = peer('10.0.0.4');
  await host.send({ type: 'room:join', code: 'GAME', user: user('host') });
  join('GAME');
  await settle();
  await host.send({ type: 'room:fill_bots', code: 'GAME' });
  await host.send({ type: 'room:start', code: 'GAME' });
  assert.equal(core.roomManager.getRoom('GAME')!.status, 'in_match');
  // Reload-like: the client forgets the room, keeps only the stored seat secret, and retypes the code on a dead link.
  sockets.filter((s) => s.url.includes('GAME')).at(-1)!.drop();
  realtimeClient.createOrJoinRoom({ code: 'OTHER', user: user('me') });
  await settle();
  realtimeClient.leaveRoom('OTHER', 'me');
  await runTimers();
  online = false;
  join('GAME');
  await settle();
  giveUp('GAME');
  online = true;
  await runTimers();
  assert.ok(core.roomManager.getRoom('GAME')!.participants.some((p) => p.id === 'me'), 'the seat is gone');
  events.length = 0;
  join('GAME');
  await runTimers();
  assert.ok(seats('GAME').includes('me'), 'cannot take the seat back');
});

test('over the HTTP fallback, a given-up join is not sent again when the network returns', async () => {
  online = false;
  join('HTTP1');
  await runTimers();
  assert.equal(realtimeClient.getTransportMode(), 'http');
  giveUp('HTTP1');
  online = true;
  httpCalls.length = 0;
  realtimeClient.forceReconnect();
  await settle();
  assert.deepEqual(httpCalls.filter((c) => c.includes('/HTTP1/join')), []);
});

// Registered in another tab, then this tab reloaded: the page no longer knows it was a guest, the tab storage does.
test('a signed-in join after a reload asks for this tab\'s guest seat instead of a second one', async () => {
  const host = peer('10.0.0.9');
  await host.send({ type: 'room:join', code: 'RELOAD', user: user('usr_lobbytab') });
  mem.set('werewolf_client_uid', 'usr_lobbytab');
  mem.set('werewolf_room_secret:RELOAD:usr_lobbytab', core.roomManager.getOrIssuePlayerSecret('RELOAD', 'usr_lobbytab'));
  host.close();
  const reg = await core.apiRouter.handleRequest(new Request('http://x/api/accounts/register', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'reloader', password: 'secret-pw-123', displayName: 'Reloader' }),
  }));
  const { account, token } = (await reg.json()) as { account: { id: string }; token: string };
  realtimeClient.createOrJoinRoom({ code: 'RELOAD', user: user(account.id), createIfMissing: false, isReconnect: true, authToken: token });
  await runTimers();
  assert.deepEqual(everyone('RELOAD'), [account.id]);
  assert.equal(core.roomManager.getRoom('RELOAD')!.hostId, account.id);
  realtimeClient.leaveRoom('RELOAD', account.id);
  await runTimers();
});

// The two repairs meet here: the join resent when the network returns, and the claim on this tab's guest chair.
// (A tab does not watch storage, so it stays a guest until it reloads.)
test('offline for 40 s while the account is registered elsewhere, then a reload: one chair all along', async () => {
  const code = 'AWAY';
  const guest = 'usr_awaytab';
  const others = () => everyone(code).filter((id) => id !== 'hostAWAY');
  await peer('10.0.1.1').send({ type: 'room:join', code, user: user('hostAWAY') });
  mem.set('werewolf_client_uid', guest);
  online = true;
  realtimeClient.createOrJoinRoom({ code, user: user(guest), createIfMissing: false });
  await runTimers();
  online = false;
  sockets.filter((s) => s.url.includes(code)).at(-1)!.drop();
  await runTimers();
  assert.equal(realtimeClient.getTransportMode(), 'http');
  core.roomManager.tickRoom(code, Date.now() + 40_000);
  const reg = await core.apiRouter.handleRequest(new Request('http://x/api/accounts/register', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'awaytab', password: 'secret-pw-123', displayName: 'Away' }),
  }));
  const { account, token } = (await reg.json()) as { account: { id: string }; token: string };

  online = true;
  httpCalls.length = 0;
  // The next poll tick (the fake window has no intervals): it finds the network back and sends the join again.
  await (realtimeClient as unknown as { pollOnlineRoomOnce(): Promise<void> }).pollOnlineRoomOnce();
  await runTimers();
  assert.ok(httpCalls.includes(`sent /api/rooms/${code}/join`), 'the join was not sent again');
  assert.deepEqual(others(), [guest]);

  realtimeClient.createOrJoinRoom({ code, user: user(account.id), createIfMissing: false, isReconnect: true, authToken: token });
  await runTimers();
  assert.deepEqual(others(), [account.id]);
  realtimeClient.leaveRoom(code, account.id);
  await runTimers();
});

test('a password change puts the old token out of the room; this device takes its seat back with the new one', async () => {
  const post = async (path: string, body: object, token?: string) =>
    (await core.apiRouter.handleRequest(new Request(`http://x${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
    }))).json() as Promise<{ account: { id: string }; token: string }>;
  const reg = await post('/api/accounts/register', { username: 'changer', password: 'secret-pw-123', displayName: 'Changer' });
  realtimeClient.createOrJoinRoom({ code: 'CHANGE', user: user(reg.account.id), authToken: reg.token });
  await runTimers();
  const oldSocket = sockets.filter((s) => s.url.includes('CHANGE')).at(-1)!;
  await new Promise((r) => setTimeout(r, 5));
  const done = await post('/api/accounts/password', { currentPassword: 'secret-pw-123', newPassword: 'mat-khau-123' }, reg.token);
  events.length = 0;
  // the worst order: the server's revoke closes the socket and it reconnects before the new token is known here
  await new Promise((r) => setTimeout(r, 5));
  oldSocket.drop();
  await runTimers();
  assert.equal(core.roomManager.getRoom('CHANGE')!.participants[0].connected, false, 'the old token was refused');
  realtimeClient.refreshAuthToken(done.token);
  await runTimers();
  assert.deepEqual(seats('CHANGE'), [reg.account.id]);
  assert.equal(core.roomManager.getRoom('CHANGE')!.participants[0].connected, true);
  assert.equal(events.some((e) => e.type === 'error' && 'code' in e && e.code === 'JOIN_REJECTED'), false);
  realtimeClient.leaveRoom('CHANGE', reg.account.id);
  await runTimers();
});

// "Try again" after a create that got no answer: the reconnect must replay a create as a create, never as a join.
for (const [name, lose] of [
  ['the retry button', () => { realtimeClient.forceReconnect(); }],
  ['a dropped link', () => { sockets.at(-1)!.drop(); }],
] as const) {
  test(`a create that never arrived, then ${name}: a code somebody holds stays theirs`, async () => {
    const code = name === 'the retry button' ? 'TAKEN1' : 'TAKEN2';
    const host = peer('10.0.0.9');
    await host.send({ type: 'room:join', code, user: user('host'), createIfMissing: true });
    const create = () => realtimeClient.createOrJoinRoom({ code, user: user('me'), createIfMissing: true });
    events.length = 0;
    mute = true;
    create();
    await settle(); // no timers: the give-up timers would move the page to HTTP
    mute = false;
    lose();
    if (name === 'the retry button') create();
    await runTimers();
    assert.deepEqual(seats(code), ['host']);
    assert.ok(events.some((e) => (e as { codeTaken?: boolean }).codeTaken), 'the screen is told to draw another code');
  });
}

test('over HTTP, the maker of a room takes a swept chair back instead of being told the code is taken', async () => {
  const code = 'MAKER';
  const make = { code, user: user('me'), createIfMissing: true };
  online = true;
  realtimeClient.createOrJoinRoom(make);
  await runTimers();
  await peer('10.0.2.1').send({ type: 'room:join', code, user: user('stays') });
  core.roomManager.leaveRoom(code, 'me'); // the chair is gone, as after three minutes away
  assert.deepEqual(everyone(code), ['stays']);
  events.length = 0;
  // What the fallback does when the phone wakes: it sends the join it was holding, create flag and all.
  const client = realtimeClient as unknown as { transportMode: string; joinRoomHttp(p: typeof make): Promise<void> };
  client.transportMode = 'http';
  await client.joinRoomHttp(make);
  await settle();
  assert.deepEqual(events.filter((e) => e.type === 'error'), []);
  assert.ok(everyone(code).includes('me'), 'no chair again');
  realtimeClient.leaveRoom(code, 'me');
  await runTimers();
});
