import test from 'node:test';
import assert from 'node:assert/strict';

const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
const addTimer = (fn: () => void, ms: number) => timers.push({ fn, ms, cleared: false });
const clearTimer = (id: number) => {
  if (timers[id - 1]) timers[id - 1].cleared = true;
};
const winListeners = new Map<string, (e?: { type: string }) => void>();
const sockets: FakeSocket[] = [];
class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  sent: Array<{ type: string; code?: string }> = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  onerror?: () => void;
  constructor(public url: string) {
    sockets.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  close() {
    this.readyState = 3;
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }
}
const store = new Map([['werewolf_lang', 'en']]);
let fetchImpl: (url: string, init?: any) => Promise<unknown> = async () => ({});
Object.assign(globalThis, {
  window: {
    location: { protocol: 'http:', host: 'x' },
    setTimeout: addTimer,
    setInterval: addTimer,
    clearTimeout: clearTimer,
    clearInterval: clearTimer,
    addEventListener: (e: string, fn: (e?: { type: string }) => void) => winListeners.set(e, fn),
  },
  document: { hidden: false, addEventListener: (e: string, fn: (e?: { type: string }) => void) => winListeners.set(e, fn) },
  WebSocket: FakeSocket,
  fetch: (url: string, init?: unknown) => fetchImpl(url, init),
  localStorage: { getItem: (k: string) => store.get(k) ?? null },
});

const { realtimeClient } = await import('./realtimeClient.ts');
const events: Array<{ type: string; message?: string; reason?: string; code?: string; chatId?: string }> = [];
realtimeClient.subscribe((e) => events.push(e as (typeof events)[number]));
sockets[0].open();
const user = { id: 'u1', name: 'A', avatar: 'a', elo: 1 };
const roomSockets = (code: string) => sockets.filter((s) => s.url.endsWith(`?room=${code}`));

test('actions queued for a dead room socket never leak into the next room', () => {
  realtimeClient.createOrJoinRoom({ code: 'AAAA', user });
  roomSockets('AAAA')[0].open();
  roomSockets('AAAA')[0].drop();
  realtimeClient.leaveRoom('AAAA', 'u1');
  realtimeClient.createOrJoinRoom({ code: 'BBBB', user });
  const next = roomSockets('BBBB')[0];
  next.open();
  assert.deepEqual(next.sent.map((m) => `${m.type}:${m.code}`), ['room:join:BBBB']);
  realtimeClient.leaveRoom('BBBB', 'u1');
});

test('a moderator tab that wakes on the same socket says it is back: a ping alone never reaches the server', () => {
  realtimeClient.subscribeGMHost('GM-1111', 'sec');
  const hub = sockets.filter((s) => s.url.endsWith('/ws')).at(-1)!;
  hub.sent.length = 0;
  winListeners.get('visibilitychange')!();
  assert.ok(hub.sent.some((m) => m.type === 'gm:subscribe_host' && m.code === 'GM-1111'), JSON.stringify(hub.sent));
  realtimeClient.unsubscribeGM();
});

test('a bot tap made while the room socket is still connecting goes out right after room:join', () => {
  realtimeClient.createOrJoinRoom({ code: 'EARL', user });
  realtimeClient.fillBots('EARL', 'u1');
  const ws = roomSockets('EARL')[0];
  ws.open();
  assert.deepEqual(ws.sent.map((m) => m.type), ['room:join', 'room:fill_bots']);
  realtimeClient.leaveRoom('EARL', 'u1');
});

test('a new outfit is sent once while seated, never to make a room and never after leaving', () => {
  realtimeClient.updateAvatarConfig({ hat: 'pirate', cloakColor: 1 }); // not in a room
  realtimeClient.createOrJoinRoom({ code: 'HATS', user, avatarConfig: { hat: 'witch', cloakColor: 2 } });
  const ws = roomSockets('HATS')[0];
  ws.open();
  ws.sent.length = 0;
  realtimeClient.updateAvatarConfig({ hat: 'pirate', cloakColor: 1 });
  assert.equal(ws.sent.length, 1);
  const { tab, sock, ...join } = ws.sent[0] as unknown as Record<string, unknown>;
  assert.equal(typeof tab, 'string');
  assert.ok((sock as number) >= 1);
  assert.deepEqual(join, { type: 'room:join', code: 'HATS', user, avatarConfig: { hat: 'pirate', cloakColor: 1 }, createIfMissing: false, isReconnect: true, beatMs: 8000 });
  // A later reconnect keeps the new outfit.
  ws.drop();
  const next = roomSockets('HATS').at(-1)!;
  next.open();
  assert.deepEqual((next.sent[0] as { avatarConfig?: unknown }).avatarConfig, { hat: 'pirate', cloakColor: 1 });
  realtimeClient.leaveRoom('HATS', 'u1');
  const count = sockets.reduce((n, s) => n + s.sent.length, 0);
  realtimeClient.updateAvatarConfig({ hat: 'crown' });
  assert.equal(sockets.reduce((n, s) => n + s.sent.length, 0), count);
});

test('a dropped room socket is reported while the shared one stays up, and clicks made then are sent after rejoin', () => {
  const down: boolean[] = [];
  const stop = realtimeClient.subscribeRoomDown((d) => down.push(d));
  realtimeClient.createOrJoinRoom({ code: 'DDDD', user });
  const first = roomSockets('DDDD')[0];
  first.open();
  assert.equal(down.at(-1), false);
  first.drop();
  assert.equal(down.at(-1), true);
  assert.equal(sockets[0].readyState, FakeSocket.OPEN);
  realtimeClient.sendVote('DDDD', 'u1', 'u2');
  assert.ok(!sockets.some((s) => s.sent.some((m) => m.type === 'room:vote')), 'vote left on a dead or wrong socket');
  const next = roomSockets('DDDD').at(-1)!;
  assert.notEqual(next, first);
  next.open();
  assert.deepEqual(next.sent.map((m) => m.type), ['room:join', 'room:vote']);
  assert.equal(down.at(-1), false);
  // Network back: a socket that still looks fresh is probed, and replaced when nothing answers.
  const before = timers.length;
  winListeners.get('online')!({ type: 'online' });
  assert.equal(next.sent.at(-1)!.type, 'ping');
  timers.slice(before).find((t) => !t.cleared && t.ms === 2500 && t.fn.toString().includes('closeRoomSocket'))!.fn();
  assert.equal(down.at(-1), true);
  realtimeClient.leaveRoom('DDDD', 'u1');
  assert.equal(down.at(-1), false);
  stop();
});

test('clicks queued for a phase that passed while offline are dropped; chat and clicks of this phase still go', () => {
  realtimeClient.createOrJoinRoom({ code: 'PHAS', user });
  const first = roomSockets('PHAS')[0];
  first.open();
  const state = (phase: string) => ({ data: JSON.stringify({ type: 'room:match_state', code: 'PHAS', serverNow: 1, view: { matchId: 1, round: 1, phase, nightStepIndex: 0, votes: [] } }) });
  const rejoinDuring = (phase: string) => {
    roomSockets('PHAS').at(-1)!.drop();
    realtimeClient.sendDayReady('PHAS', true);
    realtimeClient.sendChat('PHAS', { id: 'c' + phase, senderId: 'u1', senderName: 'u1', text: 'hi', timestamp: 1, isSystem: false });
    const next = roomSockets('PHAS').at(-1)!;
    next.open();
    next.onmessage!(state(phase));
    return next.sent.map((m) => m.type).filter((t) => t !== 'room:join' && t !== 'ping');
  };
  first.onmessage!(state('day_discussion'));
  assert.deepEqual(rejoinDuring('day_discussion'), ['room:chat', 'room:day_ready']);
  assert.deepEqual(rejoinDuring('day_voting'), ['room:chat']);
  realtimeClient.leaveRoom('PHAS', 'u1');
});

test('a chat line typed into a link that has gone dead is sent again once we are back, and never twice', () => {
  realtimeClient.createOrJoinRoom({ code: 'CHAT', user });
  const first = roomSockets('CHAT')[0];
  first.open();
  const line = (id: string) => ({ id, senderId: 'u1', senderName: 'u1', text: 'hi', timestamp: 1, isSystem: false });
  const heard = (type: string, body: object) => ({ data: JSON.stringify({ type, code: 'CHAT', ...body }) });
  realtimeClient.sendChat('CHAT', line('m1'));
  first.onmessage!(heard('room:chat', { message: line('m1') }));
  realtimeClient.sendChat('CHAT', line('m2')); // into the void
  realtimeClient.sendChat('CHAT', line('m3')); // lands, but its echo is lost
  first.drop();
  realtimeClient.sendChat('CHAT', line('m4')); // queued while down
  const next = roomSockets('CHAT').at(-1)!;
  next.open();
  const chats = () => next.sent.filter((m) => m.type === 'room:chat').map((m) => (m as unknown as { message: { id: string } }).message.id);
  const state = heard('room:state', { room: { code: 'CHAT', participants: [], chatMessages: [line('m1'), line('m3')] } });
  next.onmessage!(state);
  next.onmessage!(state);
  assert.deepEqual(chats(), ['m4', 'm2']);
  realtimeClient.leaveRoom('CHAT', 'u1');
});

test('a click swallowed by a dead socket is found out within seconds and sent again in the same phase', () => {
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  const last = (ms: number) => timers.filter((t) => !t.cleared && t.ms === ms).at(-1)!;
  const state = (phase: string) => ({ data: JSON.stringify({ type: 'room:match_state', code: 'LOST', serverNow: 1, view: { matchId: 1, round: 1, phase, nightStepIndex: 0, votes: [] } }) });
  const votes = (s: FakeSocket) => s.sent.filter((m) => m.type === 'room:vote').length;
  try {
    realtimeClient.createOrJoinRoom({ code: 'LOST', user });
    const first = roomSockets('LOST')[0];
    first.open();
    first.onmessage!(state('day_voting'));
    skew += 1;
    realtimeClient.sendVote('LOST', 'u1', 'u2');
    assert.equal(first.sent.at(-1)!.type, 'ping', 'nothing asks the server to answer');
    skew += 2000;
    last(5000).fn();
    assert.equal(roomSockets('LOST').length, 1, 'a slow link is not a dead one');
    skew += 3000;
    last(5000).fn();
    const next = roomSockets('LOST')[1];
    next.open();
    next.onmessage!(state('day_voting'));
    assert.equal(votes(next), 1);
    // answered: the click arrived, a later drop must not send it again
    next.onmessage!({ data: '{"type":"pong"}' });
    next.drop();
    last(5000)?.fn();
    timers.filter((t) => !t.cleared && t.ms < 8000).at(-1)!.fn();
    const third = roomSockets('LOST')[2];
    third.open();
    third.onmessage!(state('day_voting'));
    assert.equal(votes(third), 0);
  } finally {
    Date.now = realNow;
    realtimeClient.leaveRoom('LOST', 'u1');
  }
});

const viewOf = (code: string, phase: string, extra: object = {}) => ({ data: JSON.stringify({ type: 'room:match_state', code, serverNow: 1, view: { matchId: 1, round: 1, phase, nightStepIndex: 0, votes: [], ...extra } }) });
const presses = (s: FakeSocket) =>
  (s.sent as Array<{ type: string; targetId?: string; action?: { actionType: string; targetId?: string } }>).flatMap((m) =>
    m.type === 'room:vote' ? [`vote:${m.targetId}`] : m.action ? [`${m.action.actionType}:${m.action.targetId ?? ''}`] : []);
function seatedIn(code: string, phase: string) {
  realtimeClient.createOrJoinRoom({ code, user });
  const socket = roomSockets(code)[0];
  socket.open();
  socket.onmessage!(viewOf(code, phase));
  return socket;
}
/** The reconnect a dropped room socket books, opened. */
function reopened(code: string) {
  timers.filter((t) => !t.cleared && t.ms < 8000).at(-1)!.fn();
  const socket = roomSockets(code).at(-1)!;
  socket.open();
  return socket;
}

test('picks and their confirm swallowed by a dead socket all go again, in order, both bites too', () => {
  const first = seatedIn('PAIR', 'night');
  realtimeClient.sendNightAction('PAIR', { actionType: 'wolf_bite', targetId: 'x' });
  realtimeClient.sendNightAction('PAIR', { actionType: 'wolf_second_bite', targetId: 'y' });
  realtimeClient.sendNightAction('PAIR', { actionType: 'wolf_bite', targetId: 'z' });
  realtimeClient.sendNightAction('PAIR', { actionType: 'confirm_done' });
  first.drop();
  const next = reopened('PAIR');
  next.onmessage!(viewOf('PAIR', 'night'));
  assert.deepEqual(presses(next), ['wolf_bite:x', 'wolf_second_bite:y', 'wolf_bite:z', 'confirm_done:']);
  realtimeClient.leaveRoom('PAIR', 'u1');
});

test('a pong for an earlier press does not vouch for the one after it', () => {
  const first = seatedIn('PONG', 'day_voting');
  realtimeClient.sendVote('PONG', 'u1', 'a');
  realtimeClient.sendVote('PONG', 'u1', 'b');
  first.onmessage!({ data: '{"type":"pong"}' }); // the answer to a's ping
  first.drop();
  const next = reopened('PONG');
  next.onmessage!(viewOf('PONG', 'day_voting'));
  assert.equal(presses(next).at(-1), 'vote:b');
  realtimeClient.leaveRoom('PONG', 'u1');
});

test('a ballot cast on the new socket before the view waits behind the one still held', () => {
  const first = seatedIn('LATE', 'day_voting');
  realtimeClient.sendVote('LATE', 'u1', 'a');
  first.drop();
  const next = reopened('LATE');
  realtimeClient.sendVote('LATE', 'u1', 'b');
  next.onmessage!(viewOf('LATE', 'day_voting'));
  assert.deepEqual(presses(next), ['vote:a', 'vote:b']);
  realtimeClient.leaveRoom('LATE', 'u1');
});

test('a swallowed click survives the socket being replaced because the network came back', () => {
  const first = seatedIn('ONLN', 'day_voting');
  realtimeClient.sendVote('ONLN', 'u1', 'a');
  const before = timers.length;
  winListeners.get('online')!({ type: 'online' });
  timers.slice(before).find((t) => !t.cleared && t.ms === 2500 && t.fn.toString().includes('closeRoomSocket'))!.fn();
  const next = roomSockets('ONLN').at(-1)!;
  assert.notEqual(next, first);
  next.open();
  next.onmessage!(viewOf('ONLN', 'day_voting'));
  assert.deepEqual(presses(next), ['vote:a']);
  realtimeClient.leaveRoom('ONLN', 'u1');
});

test('what the returning view already shows is not sent again', () => {
  const first = seatedIn('HAVE', 'night');
  realtimeClient.sendNightAction('HAVE', { actionType: 'wolf_bite', targetId: 'x' });
  first.drop();
  const next = reopened('HAVE');
  next.onmessage!(viewOf('HAVE', 'night', { wolfPackPicks: { u1: { primary: 'x' } } }));
  assert.deepEqual(presses(next), [], 'a packmate who chose since would be overruled');
  realtimeClient.leaveRoom('HAVE', 'u1');
});

test('a room socket that goes silent without closing is replaced, and a hung reconnect is retried', () => {
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  const down: boolean[] = [];
  const stop = realtimeClient.subscribeRoomDown((d) => down.push(d));
  const last = (ms: number) => timers.filter((t) => !t.cleared && t.ms === ms).at(-1)!;
  try {
    realtimeClient.createOrJoinRoom({ code: 'FFFF', user });
    const first = roomSockets('FFFF')[0];
    first.open();
    first.onmessage!({ data: JSON.stringify({ type: 'room:match_state', code: 'FFFF', serverNow: 1, view: { matchId: 1, votes: [] } }) });
    events.length = 0;
    const check = last(5000);
    skew += 9000;
    check.fn();
    assert.equal(first.sent.at(-1)!.type, 'ping');
    skew += 5000;
    check.fn();
    assert.equal(roomSockets('FFFF').length, 2, 'silent socket kept');
    assert.equal(down.at(-1), true);
    assert.ok(events.some((e) => e.type === 'room:match_state'), 'screen not put back to the server view');
    last(10_000).fn(); // still CONNECTING
    assert.equal(roomSockets('FFFF').length, 3, 'hung reconnect kept');
    roomSockets('FFFF')[2].open();
    assert.equal(down.at(-1), false);
  } finally {
    Date.now = realNow;
    realtimeClient.leaveRoom('FFFF', 'u1');
    stop();
  }
});

test('network back while on HTTP fallback probes WebSocket right away', async () => {
  const asked: string[] = [];
  fetchImpl = async (url) => {
    asked.push(url);
    throw new Error('offline');
  };
  realtimeClient.createOrJoinRoom({ code: 'CCCC', user });
  roomSockets('CCCC')[0].onmessage!({ data: JSON.stringify({ type: 'room:joined', code: 'CCCC', userId: 'u1', playerSecret: 's' }) });
  realtimeClient.sendVote('CCCC', 'u1', 'u2');
  roomSockets('CCCC')[0].drop();
  timers.filter((t) => !t.cleared && t.ms === 1500).at(-1)!.fn();
  roomSockets('CCCC')[1].drop();
  assert.equal(realtimeClient.getTransportMode(), 'http');
  await new Promise((r) => setImmediate(r));
  assert.ok(asked.includes('/api/rooms/CCCC/action'), 'the click queued for the socket was thrown away at the switch');
  const before = timers.length;
  winListeners.get('online')!();
  assert.ok(timers.slice(before).some((t) => !t.cleared && t.ms <= 500), 'no quick WS probe scheduled');
});

test('a poll that answers after leaving the room is ignored, and kick text follows the language', async () => {
  let answer!: (v: unknown) => void;
  const json = (body: unknown) => ({ status: 200, json: async () => body });
  fetchImpl = async (url) =>
    url.includes('/join')
      ? json({ ok: true, playerSecret: 's', room: { code: 'CCCC', version: 1, status: 'waiting' } })
      : url.includes('/state')
        ? new Promise((r) => (answer = r))
        : json({ ok: true, rooms: [] });
  realtimeClient.createOrJoinRoom({ code: 'CCCC', user });
  await new Promise((r) => setImmediate(r));
  const poll = timers.filter((t) => !t.cleared && t.ms === 1000).at(-1)!;
  poll.fn();
  realtimeClient.leaveRoom('CCCC', 'u1');
  events.length = 0;
  answer(json({ ok: true, room: { code: 'CCCC', version: 2, status: 'in_match' } }));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(events.filter((e) => e.type.startsWith('room:') && e.type !== 'room:list'), []);

  realtimeClient.createOrJoinRoom({ code: 'CCCC', user });
  await new Promise((r) => setImmediate(r));
  timers.filter((t) => !t.cleared && t.ms === 1000).at(-1)!.fn();
  events.length = 0;
  answer(json({ kicked: true }));
  await new Promise((r) => setImmediate(r));
  assert.match(events.find((e) => e.type === 'room:kicked')!.reason!, /host removed/i);
});

// Runs after the fallback test above: the client is on HTTP transport here.
test('on HTTP polling a failed request means "room down", and a game action that fails restores the server view', async () => {
  assert.equal(realtimeClient.getTransportMode(), 'http');
  const tick = () => new Promise((r) => setImmediate(r));
  const view = { matchId: 1, votes: [] };
  const room = { code: 'EEEE', version: 1, status: 'in_match' };
  const reply = (body: unknown, status = 200) => ({ status, json: async () => body });
  let server: 'up' | 'gone' | '502' = 'up';
  fetchImpl = async (url) => {
    if (server === 'gone') throw new TypeError('fetch failed');
    if (server === '502') return { status: 502, json: async () => JSON.parse('<html>') };
    if (url.includes('/join')) return reply({ ok: true, playerSecret: 's', room, matchView: view, serverNow: 1000 });
    return reply(url.includes('/state') ? { ok: true, unchanged: true } : { ok: true, rooms: [] });
  };
  const down: boolean[] = [];
  const stop = realtimeClient.subscribeRoomDown((d) => down.push(d));
  realtimeClient.createOrJoinRoom({ code: 'EEEE', user });
  await tick();
  const poll = async () => {
    timers.filter((t) => !t.cleared && t.ms === 1000).at(-1)!.fn();
    await tick();
  };
  for (const state of ['gone', '502'] as const) {
    server = state;
    await poll();
    assert.equal(down.at(-1), true, `${state}: not reported`);
    server = 'up';
    await poll();
    assert.equal(down.at(-1), false, `${state}: recovery not reported`);
  }

  server = 'gone';
  events.length = 0;
  realtimeClient.sendVote('EEEE', 'u1', 'u2');
  await tick();
  assert.equal(down.at(-1), true);
  assert.deepEqual(events.map((e) => e.type), ['error', 'room:match_state', 'room:votes'], 'the last server view and votes must follow the error');

  // A rejoin that fails (focus, network back) keeps asking, so the match does not freeze.
  timers.forEach((t) => (t.cleared = true));
  realtimeClient.forceReconnect();
  await tick();
  assert.equal(down.at(-1), true);
  server = 'up';
  await poll();
  assert.equal(down.at(-1), false);
  realtimeClient.leaveRoom('EEEE', 'u1');
  assert.equal(down.at(-1), false);
  stop();
});

test('over HTTP a refused chat carries its id, and a refused restore is told apart from a dead network', async () => {
  const tick = () => new Promise((r) => setImmediate(r));
  const reply = (body: unknown, status = 200) => ({ status, json: async () => body });
  let join = reply({ ok: true, playerSecret: 's', room: { code: 'GGGG', version: 1, status: 'waiting' }, serverNow: 1 });
  fetchImpl = async (url) => {
    if (url.includes('/join')) return join;
    if (url.includes('/action')) return reply({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }, 429);
    return reply({ ok: true, unchanged: true, rooms: [] });
  };
  realtimeClient.createOrJoinRoom({ code: 'GGGG', user });
  await tick();
  events.length = 0;
  realtimeClient.sendChat('GGGG', { id: 'm1', senderId: user.id, senderName: 'x', text: 'hi', timestamp: 1 });
  await tick();
  assert.ok(events.some((e) => e.type === 'error' && e.chatId === 'm1'), JSON.stringify(events));

  events.length = 0;
  join = reply({ ok: false, error: 'room gone' }, 400);
  realtimeClient.createOrJoinRoom({ code: 'HHHH', user, createIfMissing: false, isReconnect: true });
  await tick();
  assert.ok(events.some((e) => e.type === 'error' && e.code === 'JOIN_REJECTED'), JSON.stringify(events));
  realtimeClient.leaveRoom('HHHH', user.id);
});

test('Cloudflare\'s spent-day page reads as "back at 07:00", our own limiter does not', async () => {
  const client = realtimeClient as any;
  const said = () => events.filter((e) => e.type === 'error').map((e) => `${e.code}`);
  client.busyUntil = 0; // an earlier test left the client backed off
  await client.handleHttpQuotaResponse({ status: 200 });
  events.length = 0;
  const ours = { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
  await client.handleHttpQuotaResponse(ours);
  assert.deepEqual(said(), ['RATE_LIMITED']);
  assert.equal(realtimeClient.quotaNotice(), null);

  events.length = 0;
  const spent = { status: 429, json: async () => { throw new SyntaxError('error code: 1027'); } };
  await client.handleHttpQuotaResponse(spent);
  await client.handleHttpQuotaResponse(spent);
  assert.deepEqual(said(), ['QUOTA_EXCEEDED'], 'said once');
  assert.match(realtimeClient.quotaNotice()!, /07:00/);

  await client.handleHttpQuotaResponse({ status: 200 });
  assert.equal(realtimeClient.quotaNotice(), null);

  await client.handleHttpQuotaResponse({ status: 429, json: async () => { throw new SyntaxError(); }, text: async () => 'error code: 1015' });
  assert.equal(realtimeClient.quotaNotice(), null, 'a firewall rate limit passes in seconds');
  client.busyUntil = 0;
  await client.handleHttpQuotaResponse({ status: 200 });
});

// "Match started" makes the app replace the chat with the server's, dropping the bubbles that were never sent.
test('the first HTTP answer about a match already played over the socket does not start it again', () => {
  const client = realtimeClient as any;
  client.activeRoomJoin = { code: 'WWWW', user };
  client.lastRoomVersion = 0;
  client.handleInboundWsRaw(JSON.stringify({ type: 'room:match_state', code: 'WWWW', view: { matchId: 5 } }), {});
  const started = () => events.filter((e) => e.type === 'room:match_started').length;
  events.length = 0;
  const room = { code: 'WWWW', version: 1, status: 'in_match' };
  client.applyHttpRoomPayload({ room, matchView: { matchId: 5 } });
  assert.equal(started(), 0);
  client.applyHttpRoomPayload({ room: { ...room, version: 2 }, matchView: { matchId: 6 } });
  assert.equal(started(), 1, 'a rematch missed by the socket is still announced');
  client.activeRoomJoin = null;
});

// Runs after the tests above: the client is on HTTP transport here.
test('a seat rejoin that failed offline is sent again by the first poll that gets through', async () => {
  assert.equal(realtimeClient.getTransportMode(), 'http');
  const tick = () => new Promise((r) => setImmediate(r));
  const reply = (body: unknown) => ({ status: 200, json: async () => body });
  let online = false;
  const asked: string[] = [];
  fetchImpl = async (url) => {
    if (!online) throw new Error('offline');
    asked.push(url.split('?')[0].split('/').at(-1)!);
    return reply(url.includes('/state') ? { ok: true, unchanged: true } : { ok: true, playerSecret: 's', rooms: [] });
  };
  realtimeClient.setPlayerSecret('PPPP', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'PPPP', user });
  await tick();
  // (30 s while an earlier test's rate limit is still in force; the first good answer clears it.)
  const poll = timers.filter((t) => !t.cleared && (t.ms === 1000 || t.ms === 30_000)).at(-1)!;
  const cycle = async (up: boolean) => {
    online = up;
    poll.fn();
    await tick();
    await tick();
  };
  await cycle(false);
  await cycle(true);
  assert.deepEqual(asked, ['state', 'join'], 'the server only counts a WebSocket seat as back on a join');

  // A flapping link afterwards: nothing left to resend, and no extra WebSocket probing.
  asked.length = 0;
  const before = timers.length;
  for (let i = 0; i < 5; i++) {
    await cycle(false);
    await cycle(true);
  }
  assert.deepEqual([...new Set(asked)], ['state']);
  assert.deepEqual(timers.slice(before).filter((t) => t.ms <= 500), []);
  realtimeClient.leaveRoom('PPPP', 'u1');
});

test('over HTTP a chair swept while the phone slept is reported as lapsed, not as a silent 403', async () => {
  const tick = () => new Promise((r) => setImmediate(r));
  let gone = false;
  const bodies: Array<{ isReconnect?: boolean }> = [];
  fetchImpl = async (url, init) => {
    if (url.includes('/state')) return { status: gone ? 403 : 200, json: async () => ({ ok: !gone, unchanged: true }) };
    if (!url.includes('/join')) return { status: 200, json: async () => ({ ok: true, rooms: [] }) };
    bodies.push(JSON.parse(init.body));
    return gone
      ? { status: 400, json: async () => ({ ok: false, error: 'lost', lapsed: true }) }
      : { status: 200, json: async () => ({ ok: true, playerSecret: 'swept', room: { code: 'SWPT', version: 1, status: 'waiting', participants: [{ id: user.id }] }, serverNow: 1 }) };
  };
  realtimeClient.createOrJoinRoom({ code: 'SWPT', user });
  await tick();
  await tick();
  // Seated once: a retry asks for that chair back, it does not sit down fresh.
  realtimeClient.forceReconnect();
  await tick();
  await tick();
  assert.equal(bodies.at(-1)?.isReconnect, true);
  gone = true;
  events.length = 0;
  timers.filter((t) => !t.cleared && (t.ms === 1000 || t.ms === 30_000)).at(-1)!.fn();
  for (let i = 0; i < 4; i++) await tick();
  assert.equal(bodies.at(-1)?.isReconnect, true);
  assert.ok(events.some((e) => e.type === 'error' && (e as { lapsed?: boolean }).lapsed), JSON.stringify(events));
  realtimeClient.leaveRoom('SWPT', user.id);
});

// A link so bad that the resent join keeps failing must not pull socket tries forward.
test('a resent rejoin that fails again waits for the next good poll and never hurries the WebSocket', async () => {
  const tick = () => new Promise((r) => setImmediate(r));
  let joinUp = false;
  let joins = 0;
  fetchImpl = async (url) => {
    if (url.includes('/state')) return { status: 200, json: async () => ({ ok: true, unchanged: true }) };
    if (url.includes('/join')) joins++;
    if (!joinUp) throw new Error('offline');
    return { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
  };
  realtimeClient.setPlayerSecret('QQQQ', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'QQQQ', user });
  await tick();
  const before = timers.length;
  const cycle = async () => {
    timers.filter((t) => !t.cleared && (t.ms === 1000 || t.ms === 30_000)).at(-1)!.fn();
    await tick();
    await tick();
  };
  const hurried = () => timers.slice(before).filter((t) => t.ms <= 500).length;
  for (let i = 0; i < 5; i++) await cycle();
  assert.ok(joins >= 5, `resent ${joins} times`);
  assert.equal(hurried(), 0);
  joinUp = true;
  await cycle();
  await cycle();
  assert.ok(hurried() <= 1, 'one socket try once it lands');
  realtimeClient.leaveRoom('QQQQ', 'u1');
});

// Runs last: the client is still on HTTP transport, as after an outage.
test('back from HTTP, a room socket that dies before it opens still asks for the seat on the next one', async () => {
  fetchImpl = async () => ({ status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) });
  assert.equal(realtimeClient.getTransportMode(), 'http');
  realtimeClient.createOrJoinRoom({ code: 'BACK', user });
  await new Promise((r) => setImmediate(r));
  timers.forEach((t) => (t.cleared = true));
  winListeners.get('online')!();
  timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)!.fn();
  sockets.at(-1)!.open(); // the probe: WebSocket works again
  roomSockets('BACK').at(-1)!.drop(); // still flapping: the room's own socket fails the first time
  timers.filter((t) => !t.cleared && t.ms === 1500).at(-1)!.fn();
  const next = roomSockets('BACK').at(-1)!;
  next.open();
  assert.deepEqual(next.sent.map((m) => m.type), ['room:join']);
  realtimeClient.leaveRoom('BACK', 'u1');
});

// Runs last: it walks the client onto HTTP and back.
test('over HTTP a confirm waits for its pick and is dropped with it, and a line that failed is not sent twice', async () => {
  const tick = () => new Promise((r) => setImmediate(r));
  const reply = (body: unknown) => ({ status: 200, json: async () => body });
  const asked: string[] = [];
  let failPick!: (e: Error) => void;
  fetchImpl = async (url, init?: { body?: string }) => {
    if (url.includes('/action')) {
      const body = JSON.parse(init!.body!) as { action: string; actionType?: string };
      asked.push(body.actionType ?? body.action);
      if (body.actionType === 'wolf_bite') return new Promise((_, reject) => (failPick = reject));
      throw new Error('offline');
    }
    return reply({ ok: true, playerSecret: 's', rooms: [], room: { code: 'TWIN', version: 1, status: 'waiting' } });
  };
  timers.forEach((t) => (t.cleared = true));
  realtimeClient.setPlayerSecret('TWIN', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'TWIN', user });
  roomSockets('TWIN')[0].open();
  events.length = 0;
  realtimeClient.sendChat('TWIN', { id: 'lost1', senderId: 'u1', senderName: 'x', text: 'hi', timestamp: 1 });
  (realtimeClient as any).switchToHttpTransport(); // the socket was dead: the line goes again, over HTTP
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(events.some((e) => e.type === 'error' && e.chatId === 'lost1'), 'not reported as unsent');

  realtimeClient.sendNightAction('TWIN', { actionType: 'wolf_bite', targetId: 'x' });
  realtimeClient.sendNightAction('TWIN', { actionType: 'confirm_done' });
  await tick();
  assert.deepEqual(asked.slice(-1), ['wolf_bite'], 'the confirm overtook its pick');
  failPick(new Error('offline'));
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(!asked.includes('confirm_done'), 'the turn would be locked with no pick');

  winListeners.get('online')!();
  timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)!.fn();
  sockets.at(-1)!.open();
  const room = roomSockets('TWIN').at(-1)!;
  room.open();
  room.onmessage!({ data: JSON.stringify({ type: 'room:state', room: { code: 'TWIN', participants: [], chatMessages: [] } }) });
  assert.ok(!room.sent.some((m) => m.type === 'room:chat'), 'marked unsent on screen, yet sent behind their back');
  realtimeClient.leaveRoom('TWIN', 'u1');
});

test('a seated page pings on the beat however busy the room is, and stops when it leaves', () => {
  realtimeClient.createOrJoinRoom({ code: 'BEAT', user });
  const ws = roomSockets('BEAT')[0];
  ws.open();
  assert.equal((ws.sent[0] as { beatMs?: number }).beatMs, 8000, 'the join makes the promise');
  const beat = timers.filter((x) => x.ms === 8000 && !x.cleared).at(-1)!;
  ws.sent.length = 0;
  ws.onmessage!({ data: '{"type":"pong"}' }); // just heard from the server: the quiet check would send nothing
  beat.fn();
  assert.deepEqual(ws.sent, [{ type: 'ping' }]);
  realtimeClient.leaveRoom('BEAT', 'u1');
  ws.drop();
  assert.ok(beat.cleared, 'the timer goes with the socket');
});

const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

test('presses over HTTP go one at a time, and a confirm on the socket waits for the pick still on the way', async () => {
  const reply = { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
  const asked: string[] = [];
  let answer: Array<{ ok: () => void; fail: () => void }> = [];
  fetchImpl = async (url, init?: { body?: string }) => {
    if (!url.includes('/action')) return reply;
    const body = JSON.parse(init!.body!) as { action: string; actionType?: string; targetId?: string };
    asked.push(`${body.actionType ?? body.action}:${body.targetId ?? ''}`);
    return new Promise((resolve, reject) => answer.push({ ok: () => resolve(reply), fail: () => reject(new Error('offline')) }));
  };
  const client = realtimeClient as any;
  timers.forEach((t) => (t.cleared = true));
  client.setPlayerSecret('TURN', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'TURN', user });
  client.switchToHttpTransport();
  await tick();

  // N1: two ballots swallowed, sent again over HTTP
  realtimeClient.sendVote('TURN', 'u1', 'a');
  realtimeClient.sendVote('TURN', 'u1', 'b');
  await tick();
  assert.deepEqual(asked, ['vote:a'], 'the second ballot raced the first');
  answer.shift()!.ok();
  await tick();
  assert.deepEqual(asked, ['vote:a', 'vote:b']);
  answer.shift()!.ok();
  await tick();

  // N3: the socket comes back while the pick is still on the way
  for (const fails of [false, true]) {
    client.switchToHttpTransport();
    await tick();
    realtimeClient.sendNightAction('TURN', { actionType: 'wolf_bite', targetId: 'x' });
    await tick();
    winListeners.get('online')!();
    timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)!.fn();
    sockets.at(-1)!.open();
    const room = roomSockets('TURN').at(-1)!;
    room.open();
    realtimeClient.sendNightAction('TURN', { actionType: 'confirm_done' });
    await tick();
    assert.deepEqual(presses(room), [], 'the confirm overtook its pick');
    answer.shift()![fails ? 'fail' : 'ok']();
    await tick();
    assert.deepEqual(presses(room), fails ? [] : ['confirm_done:']);
    room.onmessage!({ data: '{"type":"pong"}' }); // it arrived: nothing to send again
  }
  realtimeClient.leaveRoom('TURN', 'u1');
});

test('a swallowed click survives a closing socket being replaced on sight', () => {
  const client = realtimeClient as any;
  winListeners.get('online')!();
  timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)?.fn();
  sockets.at(-1)!.open();
  const first = seatedIn('CLSG', 'day_voting');
  realtimeClient.sendVote('CLSG', 'u1', 'a');
  first.readyState = 2; // CLOSING: no close event yet
  client.ensureRoomSocket('CLSG', true);
  const next = roomSockets('CLSG').at(-1)!;
  assert.notEqual(next, first);
  next.open();
  next.onmessage!(viewOf('CLSG', 'day_voting'));
  assert.deepEqual(presses(next), ['vote:a']);
  realtimeClient.leaveRoom('CLSG', 'u1');
});

test('a seer look the returning view already shows is not sent again', () => {
  const first = seatedIn('SEEN', 'night');
  realtimeClient.sendNightAction('SEEN', { actionType: 'seer_inspect', targetId: 'x' });
  first.drop();
  const next = reopened('SEEN');
  next.onmessage!(viewOf('SEEN', 'night', { mySeerInspection: { playerId: 'x', round: 1 } }));
  assert.deepEqual(presses(next), [], 'refused as a second look, and the confirm behind it with it');
  realtimeClient.leaveRoom('SEEN', 'u1');
});

test('voice commands go out on an open room socket while the shared one is down', () => {
  realtimeClient.createOrJoinRoom({ code: 'VOXX', user });
  const room = roomSockets('VOXX').at(-1)!;
  room.open();
  sockets.filter((s) => s.url.endsWith('/ws') && s.readyState === FakeSocket.OPEN).forEach((s) => s.drop());
  room.sent.length = 0;
  assert.equal(realtimeClient.requestVoiceIce('VOXX'), true);
  assert.equal(realtimeClient.sendSfuOp('VOXX', { reqId: 'r1', op: 'session' }), true);
  assert.deepEqual(room.sent.map((m) => m.type), ['room:voice_ice', 'room:sfu']);
  // The room's own socket is what has to be open.
  room.readyState = 3;
  assert.equal(realtimeClient.sendSfuOp('VOXX', { reqId: 'r2', op: 'session' }), false);
  realtimeClient.leaveRoom('VOXX', 'u1');
});

test('a press that throws does not stop the ones after it', async () => {
  const client = realtimeClient as any;
  let ran = false;
  client.inTurn(() => Promise.reject(new Error('the join it waited for failed')));
  client.inTurn(() => void (ran = true));
  await tick();
  assert.equal(ran, true);
  assert.equal(client.pressesOut, 0);
});

test('steadyInterval survives a worker that fails asynchronously, and two sources do not thin or double the beat', async () => {
  const realWorker = (globalThis as { Worker?: unknown }).Worker;
  const realBlob = (globalThis as { Blob?: unknown }).Blob;
  const realURL = globalThis.URL;
  const made: Array<{ onerror?: () => void; onmessage?: () => void; terminated: boolean }> = [];
  let now = 100_000;
  const realNow = Date.now;
  Date.now = () => now;
  (globalThis as Record<string, unknown>).Worker = class {
    onerror?: () => void;
    onmessage?: () => void;
    terminated = false;
    constructor() { made.push(this); }
    postMessage() {}
    terminate() { this.terminated = true; }
  };
  (globalThis as Record<string, unknown>).URL = { createObjectURL: () => 'blob:test' };
  try {
    const start = timers.length;
    realtimeClient.createOrJoinRoom({ code: 'CSP1', user });
    const ws = roomSockets('CSP1')[0];
    ws.open();
    ws.sent.length = 0;
    const worker = made.at(-1)!;
    const timer = timers.slice(start).find((x) => x.ms === 8000 && !x.cleared)!;
    assert.ok(worker && timer, 'both worker and fallback timer are armed');

    // Worker fires first, then tab timer arrives right behind it: only one ping goes out.
    worker.onmessage!();
    now += 100;
    timer.fn();
    assert.equal(ws.sent.filter((m) => m.type === 'ping').length, 1);

    // Worker dies asynchronously (CSP): terminated, and the tab timer keeps beating every 8 s.
    worker.onerror!();
    assert.equal(worker.terminated, true);
    now += 8000;
    timer.fn();
    assert.equal(ws.sent.filter((m) => m.type === 'ping').length, 2);

    realtimeClient.leaveRoom('CSP1', 'u1');
    ws.drop();
    assert.equal(timer.cleared, true);
  } finally {
    Date.now = realNow;
    (globalThis as Record<string, unknown>).Worker = realWorker;
    (globalThis as Record<string, unknown>).Blob = realBlob;
    globalThis.URL = realURL;
  }
});

test('over HTTP, a press the server is too busy to take says so every time, not only the first', async () => {
  const reply = { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
  const busy = { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
  fetchImpl = async (url) => (url.includes('/action') ? busy : reply);
  const client = realtimeClient as any;
  timers.forEach((t) => (t.cleared = true));
  client.setPlayerSecret('BUSY', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'BUSY', user });
  client.switchToHttpTransport();
  await tick();
  events.length = 0;
  client.backoffNotice = null;
  realtimeClient.sendNightAction('BUSY', { actionType: 'wolf_bite', targetId: 'x' });
  await tick();
  assert.deepEqual(events.filter((e) => e.type === 'error').map((e) => e.code), ['RATE_LIMITED'], 'the general error must not cover the busy notice');
  events.length = 0; // the first refusal has been announced
  realtimeClient.sendNightAction('BUSY', { actionType: 'confirm_done' });
  await tick();
  assert.ok(events.some((e) => e.type === 'error'), 'the screen still says the turn is locked');
  events.length = 0;
  realtimeClient.sendVote('BUSY', 'u1', 'a');
  await tick();
  assert.ok(events.some((e) => e.type === 'error'), 'the ballot vanished without a word');
  realtimeClient.leaveRoom('BUSY', 'u1');
});

test('a press waiting its turn keeps its place when the line falls back to HTTP', async () => {
  const reply = { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
  const asked: string[] = [];
  const answer: Array<() => void> = [];
  fetchImpl = async (url, init?: { body?: string }) => {
    if (!url.includes('/action')) return reply;
    asked.push((JSON.parse(init!.body!) as { targetId: string }).targetId);
    return new Promise((resolve) => answer.push(() => resolve(reply)));
  };
  const client = realtimeClient as any;
  timers.forEach((t) => (t.cleared = true));
  client.setPlayerSecret('DOWN', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'DOWN', user });
  client.switchToHttpTransport();
  await tick();
  realtimeClient.sendVote('DOWN', 'u1', 'a'); // still on the way
  await tick();
  winListeners.get('online')!();
  timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)!.fn();
  sockets.at(-1)!.open();
  roomSockets('DOWN').at(-1)!.open();
  realtimeClient.sendVote('DOWN', 'u1', 'b'); // waits behind a, on the socket
  client.switchToHttpTransport(); // and the socket dies again
  realtimeClient.sendVote('DOWN', 'u1', 'c');
  for (let i = 0; i < 3; i++) {
    await tick();
    answer.shift()?.();
  }
  await tick();
  assert.deepEqual(asked, ['a', 'b', 'c'], 'an older ballot lands last');
  realtimeClient.leaveRoom('DOWN', 'u1');
});

test('a seated page on HTTP never asks for its room to be made again, and hears that it has closed', async () => {
  const client = realtimeClient as any;
  const bodies: any[] = [];
  fetchImpl = async (_url, init?: { body?: string }) => {
    bodies.push(JSON.parse(init!.body!));
    return { status: 410, json: async () => ({ ok: false, roomClosed: true, error: 'closed' }) };
  };
  timers.forEach((t) => (t.cleared = true));
  client.transportMode = 'http';
  client.seatedCode = 'WAIT';
  client.activeRoomJoin = { code: 'WAIT', user, createIfMissing: true };
  events.length = 0;
  await client.joinRoomHttp(client.activeRoomJoin);
  assert.deepEqual([bodies[0].createIfMissing, bodies[0].isReconnect], [false, true]);
  assert.deepEqual(events.map((e) => e.type), ['room:closed']);
  assert.equal(client.activeRoomJoin, null);
  client.seatedCode = null;
});

test('over HTTP, a chat line refused by a busy server is marked unsent the first time too', async () => {
  const reply = { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
  const busy = { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
  fetchImpl = async (url) => (url.includes('/action') ? busy : reply);
  const client = realtimeClient as any;
  timers.forEach((t) => (t.cleared = true));
  client.backoffNotice = null;
  client.quotaBackoffUntil = 0;
  client.setPlayerSecret('LINE', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'LINE', user });
  client.switchToHttpTransport();
  await tick();
  events.length = 0;
  realtimeClient.sendChat('LINE', { id: 'first1', senderId: 'u1', senderName: 'x', text: 'hi', timestamp: 1 });
  await tick();
  const said = events.filter((e) => e.type === 'error') as Array<{ chatId?: string; message: string }>;
  assert.ok(said.some((e) => e.chatId === 'first1'), 'the line looks sent');
  assert.equal(new Set(said.map((e) => e.message)).size, 1, 'two different sentences for one refusal');
  realtimeClient.leaveRoom('LINE', 'u1');
});

test('friend invite over HTTP answers whether it really left; background actions stay quiet on failure', async () => {
  const client = realtimeClient as any;
  timers.forEach((t) => (t.cleared = true));
  const reply = (body: unknown) => ({ status: 200, json: async () => body });
  const asked: Array<{ url: string; body: any }> = [];
  let mode: 'ok' | 'no' | 'throw' = 'ok';
  fetchImpl = async (url, init?: { body?: string }) => {
    asked.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    if (!url.includes('/action')) return reply({ ok: true, playerSecret: 's', rooms: [] });
    if (mode === 'throw') throw new Error('offline');
    return mode === 'ok' ? reply({ ok: true }) : { status: 400, json: async () => ({ ok: false, error: 'Chưa gửi được lời mời.' }) };
  };
  client.setPlayerSecret('INVT', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'INVT', user });
  client.switchToHttpTransport();
  await tick();

  asked.length = 0;
  assert.equal(await realtimeClient.sendFriendInvite('usr_f1', 'INVT', { name: 'A', avatar: 'x' }), true);
  assert.deepEqual(asked.map((a) => [a.url, a.body.action, a.body.targetUserId]), [['/api/rooms/INVT/action', 'invite', 'usr_f1']]);
  mode = 'no';
  assert.equal(await realtimeClient.sendFriendInvite('usr_f1', 'INVT', { name: 'A', avatar: 'x' }), false);
  mode = 'throw';
  assert.equal(await realtimeClient.sendFriendInvite('usr_f1', 'INVT', { name: 'A', avatar: 'x' }), false);

  events.length = 0;
  realtimeClient.sendHere('INVT');
  realtimeClient.setLanguage('INVT', 'en');
  await tick();
  const errs = events.filter((e) => e.type === 'error') as Array<{ note?: string }>;
  assert.ok(errs.length >= 2);
  assert.ok(errs.every((e) => e.note === 'quiet'));
  realtimeClient.leaveRoom('INVT', 'u1');
});

test('over HTTP, a busy server met by a poll is not news mid-match; one met by a press is', async () => {
  const client = realtimeClient as any;
  const busy = () => ({ status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) });
  events.length = 0;
  client.backoffNotice = null;
  await client.handleHttpQuotaResponse(busy(), true);
  client.backoffNotice = null;
  await client.handleHttpQuotaResponse(busy());
  assert.deepEqual(events.filter((e) => e.type === 'error').map((e) => (e as { note?: string }).note), ['quiet', undefined]);
  client.backoffNotice = null;
  client.quotaBackoffUntil = 0;
  client.httpBackoffActive = false;
});

test('a clock that steps back does not stop the beat, and hiding tells the room at once', async () => {
  const doc = (globalThis as unknown as { document: { hidden: boolean } }).document;
  const realNow = Date.now;
  let now = 200_000;
  Date.now = () => now;
  (realtimeClient as unknown as { transportMode: string }).transportMode = 'ws';
  try {
    const start = timers.length;
    realtimeClient.createOrJoinRoom({ code: 'CLK1', user });
    const ws = roomSockets('CLK1')[0];
    ws.open();
    ws.sent.length = 0;
    const timer = timers.slice(start).find((x) => x.ms === 8000 && !x.cleared)!;
    timer.fn();
    assert.equal(ws.sent.length, 1);
    now -= 60_000; // NTP stepped the clock back a minute
    timer.fn();
    assert.equal(ws.sent.length, 2, 'skipped the beat after a backward clock jump');

    ws.sent.length = 0;
    doc.hidden = true;
    winListeners.get('visibilitychange')?.({ type: 'visibilitychange' });
    assert.deepEqual(ws.sent, [{ type: 'ping', beatMs: 0 }]);
    doc.hidden = false;
    winListeners.get('visibilitychange')?.({ type: 'visibilitychange' });
    assert.deepEqual(ws.sent.at(-1), { type: 'ping', beatMs: 8000 });
    realtimeClient.leaveRoom('CLK1', 'u1');
    ws.drop();
  } finally {
    doc.hidden = false;
    Date.now = realNow;
  }
});

test('over HTTP, a busy server says so from the second refusal for every press, background ones excepted', async () => {
  const reply = { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
  const busy = { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
  fetchImpl = async (url) => (url.includes('/action') ? busy : reply);
  const client = realtimeClient as any;
  timers.forEach((t) => (t.cleared = true));
  client.backoffNotice = null;
  client.quotaBackoffUntil = 0;
  client.setPlayerSecret('GATE', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'GATE', user });
  client.switchToHttpTransport();
  await tick();
  realtimeClient.sendGateReady('GATE', 'talk', 1); // raises the busy notice
  await tick();
  const presses: Array<[string, () => void]> = [
    ['gate_ready', () => realtimeClient.sendGateReady('GATE', 'talk', 1)],
    ['start', () => realtimeClient.startMatch('GATE', 'u1')],
  ];
  for (const [name, press] of presses) {
    events.length = 0;
    press();
    await tick();
    assert.equal(events.filter((e) => e.type === 'error').length, 1, `${name} vanished without a word`);
  }
  events.length = 0;
  realtimeClient.sendHere('GATE');
  realtimeClient.setLanguage('GATE', 'en');
  await tick();
  assert.deepEqual(events.filter((e) => e.type === 'error'), []);
  realtimeClient.leaveRoom('GATE', 'u1');
  events.length = 0;
  await tick();
  assert.deepEqual(events.filter((e) => e.type === 'error'), [], 'leaving is not news');
});

test('a join that waited for its socket speaks of the page as it is when sent, hidden on a rejoin too', () => {
  const doc = (globalThis as unknown as { document: { hidden: boolean } }).document;
  (realtimeClient as unknown as { transportMode: string }).transportMode = 'ws';
  const beatOf = (s: FakeSocket) => (s.sent[0] as unknown as { beatMs: number; sock: number });
  try {
    realtimeClient.createOrJoinRoom({ code: 'HIDE', user });
    const first = roomSockets('HIDE')[0];
    doc.hidden = true; // locked while the socket was still opening
    first.open();
    assert.equal(beatOf(first).beatMs, 0);
    doc.hidden = false;
    winListeners.get('visibilitychange')?.({ type: 'visibilitychange' });
    doc.hidden = true;
    first.drop();
    const before = timers.length;
    const next = roomSockets('HIDE').at(-1)! !== first ? roomSockets('HIDE').at(-1)! : (timers.filter((t) => !t.cleared).at(-1)!.fn(), roomSockets('HIDE').at(-1)!);
    assert.notEqual(next, first, `no new socket after ${before} timers`);
    next.open();
    assert.equal(beatOf(next).beatMs, 0, 'a hidden page promised to ping on rejoin');
    assert.ok(beatOf(next).sock > beatOf(first).sock, 'the new socket is not numbered after the old');
    realtimeClient.leaveRoom('HIDE', 'u1');
  } finally {
    doc.hidden = false;
  }
});

test('a join over HTTP says which page and which room socket it has given up', async () => {
  (realtimeClient as unknown as { transportMode: string }).transportMode = 'ws';
  let body: { tab?: string; sock?: number } = {};
  fetchImpl = async (url, init) => {
    if (url.endsWith('/join')) body = JSON.parse(init.body);
    return { status: 200, json: async () => ({ ok: false, error: 'x' }) };
  };
  realtimeClient.createOrJoinRoom({ code: 'GAVE', user });
  const ws = roomSockets('GAVE')[0];
  ws.open();
  const said = ws.sent[0] as unknown as { tab: string; sock: number };
  (realtimeClient as unknown as { transportMode: string }).transportMode = 'http'; // the socket died
  await (realtimeClient as unknown as { joinRoomHttp(p: object): Promise<void> }).joinRoomHttp({ code: 'GAVE', user });
  assert.deepEqual([body.tab, body.sock], [said.tab, said.sock]);
  realtimeClient.leaveRoom('GAVE', 'u1');
});

// The poll that `resume` sends beside the WebSocket try answers after the try has won. A join sent then would carry the
// new room socket's number, and the server would take that live socket off the room.
for (const [answer, reply] of [
  ['ok with a rejoin due', { status: 200, json: async () => ({ ok: true, unchanged: true }) }],
  ['403', { status: 403, json: async () => ({ ok: false }) }],
] as const) {
  test(`no join goes over HTTP once back on WebSocket (the poll answers late: ${answer})`, async () => {
    const tick = () => new Promise((r) => setImmediate(r));
    const client = realtimeClient as any;
    const joins: string[] = [];
    let answerPoll!: () => void;
    fetchImpl = async (url) => {
      if (url.includes('/state')) return new Promise((resolve) => (answerPoll = () => resolve(reply)));
      if (url.endsWith('/join')) joins.push(url);
      return { status: 200, json: async () => ({ ok: true, playerSecret: 's', rooms: [] }) };
    };
    client.transportMode = 'ws';
    client.rejoinedFor = null;
    client.roomPollInFlight = false;
    realtimeClient.createOrJoinRoom({ code: 'LATE', user });
    roomSockets('LATE').at(-1)!.open();
    client.switchToHttpTransport();
    await tick();
    client.httpRejoinDue = true; // a join that never got through while the network was down
    joins.length = 0;
    events.length = 0;
    timers.forEach((t) => (t.cleared = true));
    client.clearWsUpgradeProbe();
    winListeners.get('online')!({ type: 'online' });
    timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)!.fn();
    sockets.at(-1)!.open(); // the probe wins
    assert.equal(realtimeClient.getTransportMode(), 'ws');
    const room = roomSockets('LATE').at(-1)!;
    room.open();
    assert.equal(room.sent[0].type, 'room:join');
    answerPoll();
    await tick();
    assert.deepEqual(joins, [], 'a join went over HTTP from a page on WebSocket');
    assert.equal(client.httpRejoinDue, false, 'the rejoin stays due for the next spell on HTTP');
    assert.equal(client.rejoinedFor, null, 'the one rejoin a 403 is allowed was spent on nothing');
    assert.deepEqual(events.filter((e) => e.type === 'error'), []);
    realtimeClient.leaveRoom('LATE', 'u1');
  });
}

test('an HTTP join that answers or fails after the page is back on WebSocket starts no polling', async () => {
  const tick = () => new Promise((r) => setImmediate(r));
  const client = realtimeClient as any;
  for (const fails of [false, true]) {
    let settle!: () => void;
    fetchImpl = async (url) => {
      if (!url.endsWith('/join')) return { status: 200, json: async () => ({ ok: true, rooms: [] }) };
      return new Promise((resolve, reject) => (settle = () => (fails ? reject(new Error('offline')) : resolve({ status: 200, json: async () => ({ ok: true, playerSecret: 's' }) }))));
    };
    client.transportMode = 'http';
    client.stopRoomHttpPolling();
    client.activeRoomJoin = { code: 'SLOW', user };
    realtimeClient.setPlayerSecret('SLOW', 'u1', 's');
    const p = client.joinRoomHttp(client.activeRoomJoin);
    client.setTransportMode('ws');
    settle();
    await p;
    await tick();
    assert.equal(client.roomPollTimer, null, `polling on WebSocket after a join that ${fails ? 'failed' : 'answered'}`);
    assert.equal(client.httpRejoinDue, false);
  }
  client.activeRoomJoin = null;
});

test('a code taken while the page was on HTTP is not asked for again once back on WebSocket', async () => {
  const client = realtimeClient as any;
  let answer!: () => void;
  let calls = 0;
  fetchImpl = async () => {
    const taken = { status: 403, json: async () => ({ ok: false, codeTaken: true, error: 'taken' }) };
    if (++calls > 1) return { status: 403, json: async () => ({ ok: false, error: 'x' }) };
    return new Promise((resolve) => (answer = () => resolve(taken)));
  };
  client.transportMode = 'http';
  client.seatedCode = 'BACKWS';
  client.activeRoomJoin = { code: 'BACKWS', user, createIfMissing: true };
  const p = client.joinRoomHttp(client.activeRoomJoin);
  client.setTransportMode('ws');
  answer();
  await p;
  assert.equal(calls, 1, 'the retry went over HTTP');
  client.activeRoomJoin = null;
  client.seatedCode = null;
});

test('a night press answered after daybreak says nothing: the line would sit on the only phone that had night work', async () => {
  const client = realtimeClient as any;
  const reply = (body: unknown) => ({ status: 200, json: async () => body });
  let fail!: () => void;
  let phase = 'night';
  fetchImpl = async (url) => {
    if (!url.includes('/action')) return reply({ ok: true, playerSecret: 's', rooms: [] });
    return new Promise((resolve, reject) => (fail = () => reject(new Error('offline'))));
  };
  const view = () => client.emit({ type: 'room:match_state', code: 'LATE2', serverNow: 1, view: { matchId: 1, round: 1, phase, nightStepIndex: 0, votes: [] } });
  timers.forEach((t) => (t.cleared = true));
  client.setPlayerSecret('LATE2', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'LATE2', user });
  client.switchToHttpTransport();
  await tick();
  const errors = () => events.filter((e) => e.type === 'error') as Array<{ note?: string; chatId?: string }>;

  for (const press of [
    () => realtimeClient.sendNightAction('LATE2', { actionType: 'wolf_bite', targetId: 'x' }),
    () => realtimeClient.sendChat('LATE2', { id: 'wolfline', senderId: 'u1', senderName: 'x', text: 'x', timestamp: 1, isWolf: true }),
  ]) {
    phase = 'night';
    view();
    press();
    await tick();
    phase = 'day_discussion';
    view();
    events.length = 0;
    fail();
    await tick();
    assert.ok(errors().length >= 1);
    assert.ok(errors().every((e) => e.note === 'quiet'), 'said out loud after daybreak');
  }
  assert.equal(errors()[0].chatId, 'wolfline', 'the line is still marked unsent');

  // still the same night: said (App words it namelessly)
  phase = 'night';
  view();
  realtimeClient.sendNightAction('LATE2', { actionType: 'wolf_bite', targetId: 'x' });
  await tick();
  events.length = 0;
  fail();
  await tick();
  assert.deepEqual(errors().map((e) => e.note), [undefined]);
  realtimeClient.leaveRoom('LATE2', 'u1');
});

test('an invite while the room socket is not open goes over HTTP and answers truthfully', async () => {
  const client = realtimeClient as any;
  winListeners.get('online')!();
  timers.filter((t) => !t.cleared && t.ms <= 500).at(-1)?.fn();
  sockets.at(-1)!.open();
  const posted: string[] = [];
  fetchImpl = async (url, init?: { body?: string }) => {
    if (url.includes('/action')) posted.push((JSON.parse(init!.body!) as { action: string }).action);
    return { status: 200, json: async () => ({ ok: !url.includes('/action'), playerSecret: 's', rooms: [] }) };
  };
  client.setPlayerSecret('SHUT', 'u1', 's');
  realtimeClient.createOrJoinRoom({ code: 'SHUT', user }); // its socket is still connecting
  const sent = await realtimeClient.sendFriendInvite('usr_f1', 'SHUT', { name: 'A', avatar: 'x' });
  assert.equal(sent, false, 'queued, yet the button would say Invited');
  assert.deepEqual(posted, ['invite']);
  realtimeClient.leaveRoom('SHUT', 'u1');
});

test('an HTTP join refused after the page is back on WebSocket says nothing to the screen', async () => {
  const client = realtimeClient as any;
  let answer!: () => void;
  fetchImpl = async () => new Promise((resolve) => (answer = () => resolve({ status: 403, json: async () => ({ ok: false, error: 'x' }) })));
  client.transportMode = 'http';
  client.activeRoomJoin = { code: 'NOPE', user };
  events.length = 0;
  const p = client.joinRoomHttp(client.activeRoomJoin);
  client.setTransportMode('ws');
  answer();
  await p;
  assert.deepEqual(events.filter((e) => e.type === 'error'), [], 'a refusal of the HTTP join closed the socket now seated');
  client.activeRoomJoin = null;
});

test('a first join answered "you are seated" after the WebSocket came back still draws the lobby', async () => {
  const client = realtimeClient as any;
  let answer!: () => void;
  fetchImpl = () =>
    new Promise((resolve) => (answer = () => resolve({ status: 200, json: async () => ({ ok: true, playerSecret: 's', room: { code: 'FIRST', status: 'waiting', version: 1, updatedAt: 1, participants: [{ id: 'u1' }] } }) })));
  client.transportMode = 'http';
  client.seatedCode = null;
  client.activeRoomJoin = { code: 'FIRST', user, createIfMissing: true };
  const p = client.joinRoomHttp(client.activeRoomJoin);
  client.setTransportMode('ws');
  events.length = 0;
  answer();
  await p;
  assert.ok(events.some((e) => e.type === 'room:state'), 'the seat was thrown away: the lobby waits for the room socket');
  assert.equal(client.seatedCode, 'FIRST');
  client.activeRoomJoin = null;
  client.seatedCode = null;
});

/** Phones on one address, the server's 600 a minute in fixed windows (the worst case), a clock of our own. */
async function cafe(phones: number, seconds: number, extraPerMinute = 0, fallen?: { admitted: number; windowEndsIn: number }) {
  const Client = (realtimeClient as any).constructor;
  const win = (globalThis as any).window;
  const kept = { setInterval: win.setInterval, clearInterval: win.clearInterval, now: Date.now, fetch: fetchImpl };
  let now = 10_000_000;
  const ticking = new Map<number, { fn: () => void; ms: number; at: number }>();
  let next = 1;
  Date.now = () => now;
  win.setInterval = (fn: () => void, ms: number) => (ticking.set(next, { fn, ms, at: now + ms }), next++);
  win.clearInterval = (id: number) => void ticking.delete(id);
  let windowStart = fallen ? now - 60_000 + fallen.windowEndsIn : now;
  let used = fallen ? 600 - extraPerMinute - fallen.admitted : 0;
  const answered = new Map<string, number[]>();
  const room = (code: string) => ({ code, status: 'playing', version: 1, updatedAt: 1, participants: Array.from({ length: phones }, (_, i) => ({ id: `p${i}` })) });
  fetchImpl = async (url, init?: { body?: string }) => {
    if (now - windowStart >= 60_000) (windowStart = now), (used = 0);
    if (++used > 600 - extraPerMinute) return { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
    const who = new URL(url, 'http://x').searchParams.get('userId') ?? (JSON.parse(init!.body!) as { user: { id: string } }).user.id;
    answered.get(who)!.push(now);
    return { status: 200, json: async () => ({ ok: true, room: room('CAFE') }) };
  };
  const clients = Array.from({ length: phones }, (_, i) => {
    const c = new Client();
    c.transportMode = 'http';
    c.activeRoomJoin = { code: 'CAFE', user: { id: `p${i}` } };
    c.setPlayerSecret('CAFE', `p${i}`, 's');
    answered.set(`p${i}`, [now]);
    return c;
  });
  try {
    for (let i = 0; i < phones; i++) {
      now += 37; // nobody starts on the same millisecond
      // the socket dropped under a seated page: it asks for its seat again, and nothing else is running yet
      if (fallen) void clients[i].joinRoomHttp({ ...clients[i].activeRoomJoin, isReconnect: true });
      else clients[i].startRoomHttpPolling();
      for (let j = 0; j < 12; j++) await null;
      await tick();
    }
    for (const end = now + seconds * 1000; ; ) {
      let due: { fn: () => void; ms: number; at: number } | undefined;
      for (const t of ticking.values()) if (!due || t.at < due.at) due = t;
      if (!due || due.at > end) break;
      now = due.at;
      due.at += due.ms;
      due.fn();
      for (let i = 0; i < 12; i++) await null;
      await tick();
    }
    const gaps = [...answered.values()].map((at) => Math.max(...at.slice(1).map((t, i) => t - at[i]), now - at.at(-1)!));
    return { worst: Math.max(...gaps), every: [...ticking.values()].map((t) => t.ms), locked: clients.some((c) => c.httpRoomDown) };
  } finally {
    win.setInterval = kept.setInterval;
    win.clearInterval = kept.clearInterval;
    Date.now = kept.now;
    fetchImpl = kept.fetch;
  }
}

test('sixteen phones behind one address play a whole match over HTTP without one standing still for five seconds', async () => {
  // 180 a minute taken by presses, pings and the friends list
  const full = await cafe(16, 20 * 60, 180);
  assert.ok(full.worst <= 5000, `a phone stood ${full.worst} ms`);
  assert.equal(full.locked, false);
});

test('a small table over HTTP is asked for as often as before', async () => {
  const small = await cafe(6, 120);
  assert.deepEqual([...new Set(small.every)], [1000]);
});

test('a busy answer is followed by a slower pace that holds, and only a spent day waits half a minute', async () => {
  const client = new ((realtimeClient as any).constructor)();
  const realNow = Date.now;
  let now = 50_000_000;
  Date.now = () => now;
  try {
    const busy = { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
    const spent = { status: 429, json: async () => ({ code: 'QUOTA_EXCEEDED' }) };
    const pace = () => client.pollMs(1000, 0);
    await client.handleHttpQuotaResponse(busy, true);
    assert.equal(pace(), 2500);
    await client.handleHttpQuotaResponse({ status: 200 });
    assert.equal(pace(), 2500, 'one answer does not mean the address has room again');
    now += 61_000;
    assert.equal(pace(), 1000);
    await client.handleHttpQuotaResponse(spent, true);
    assert.equal(pace(), 30_000);
  } finally {
    Date.now = realNow;
  }
});

test("the moderator's table asks by its seat count too, and then the screen's own fallback stays quiet", () => {
  const client = new ((realtimeClient as any).constructor)();
  client.gmPollTimer = 1;
  client.activeGmSub = { kind: 'host', code: 'GMGM' };
  client.emit({ type: 'gm:host_state', room: { seats: Array.from({ length: 10 }, () => ({})) } });
  // 10 seats keep the old pace, so the screen asking on top would put the address past its 600 a minute
  assert.deepEqual([client.pollMs(1500, client.gmHeads), client.pacesGm()], [1500, true]);
  client.emit({ type: 'gm:player_state', view: { totalPlayers: 16 } });
  assert.equal(client.pollMs(1500, client.gmHeads), 2400);
  // waiting to be let in: the shared loop has nothing to ask, the screen still has to
  client.activeGmSub = { kind: 'request', ref: 'r', userId: 'u', token: 't' };
  assert.equal(client.pacesGm(), false);
});

test("the moderator's table poll gives up on a hung request", async () => {
  const signals: unknown[] = [];
  fetchImpl = async (_url, init?: { signal?: unknown }) => (signals.push(init?.signal), { status: 200, json: async () => ({ ok: false }) });
  const client = new ((realtimeClient as any).constructor)();
  for (const sub of [{ kind: 'host', code: 'GMGM' }, { kind: 'player', code: 'GMGM', userId: 'u1' }]) {
    client.activeGmSub = sub;
    await client.pollGMRoomOnce();
  }
  assert.deepEqual(signals.map((x) => x instanceof AbortSignal), [true, true]);
});

test('a whole table falling off the socket on a nearly full address: no phone stays stuck', async () => {
  const fell = await cafe(16, 60, 180, { admitted: 9, windowEndsIn: 2000 });
  assert.ok(fell.worst <= 5000, `a phone stood ${fell.worst} ms`);
  assert.equal(fell.locked, false);
});

test('a rejoin refused as busy after a 403 is asked again, not read as a lost chair', async () => {
  const client = new ((realtimeClient as any).constructor)();
  let joins = 0;
  fetchImpl = async (url) => {
    if (url.includes('/join')) {
      joins += 1;
      return { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) };
    }
    return { status: 403, json: async () => ({ ok: false }) };
  };
  client.transportMode = 'http';
  client.seatedCode = 'BUSY3';
  client.activeRoomJoin = { code: 'BUSY3', user };
  client.setPlayerSecret('BUSY3', 'u1', 's');
  await client.pollOnlineRoomOnce();
  await client.pollOnlineRoomOnce();
  assert.equal(joins, 2);
  assert.ok(client.activeRoomJoin);
});

test('a leave and a room list refused as busy are asked again by themselves', async () => {
  const client = new ((realtimeClient as any).constructor)();
  let busy = true;
  const asked: string[] = [];
  fetchImpl = async (url, init?: { body?: string }) => {
    asked.push(init?.body ? (JSON.parse(init.body) as { action: string }).action : url);
    return busy
      ? { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) }
      : { status: 200, json: async () => ({ ok: true, rooms: [] }) };
  };
  client.transportMode = 'http';
  client.setPlayerSecret('GONE', 'u1', 's');
  const before = timers.length;
  await client.sendRoomActionHttp('GONE', 'leave', {}, 'u1');
  await client.requestRoomListHttp();
  busy = false;
  client.quotaBackoffUntil = 0;
  for (const t of timers.slice(before)) if (t.ms === 2500) t.fn();
  await tick();
  assert.equal(asked.filter((a) => a === 'leave').length, 2);
  assert.ok(asked.filter((a) => a === '/api/rooms').length >= 1);
});

test('a press on create or join is answered every time the server is too busy', async () => {
  const client = new ((realtimeClient as any).constructor)();
  const said: string[] = [];
  client.subscribe = client.subscribe.bind(client);
  client.listeners.add((e: { type: string }) => e.type === 'error' && said.push(e.type));
  fetchImpl = async () => ({ status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) });
  client.transportMode = 'http';
  client.activeRoomJoin = { code: 'PRESS', user, createIfMissing: true };
  await client.joinRoomHttp(client.activeRoomJoin);
  await client.joinRoomHttp(client.activeRoomJoin);
  assert.equal(said.length, 2);
});

test('a leave refused as busy is only asked again within ten seconds of the press', async () => {
  const client = new ((realtimeClient as any).constructor)();
  let leaves = 0;
  fetchImpl = async () => (leaves++, { status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error: 'slow down' }) });
  const realNow = Date.now;
  let now = 80_000_000;
  Date.now = () => now;
  try {
    client.transportMode = 'http';
    client.setPlayerSecret('LATE9', 'u1', 's');
    let seen = timers.length;
    const fire = async () => {
      const due = timers.slice(seen).filter((t) => t.ms === 2500);
      seen = timers.length;
      for (const t of due) t.fn();
      await tick();
    };
    await client.sendRoomActionHttp('LATE9', 'leave', {}, 'u1');
    // the server stays busy: the deadline runs from the press, not from each try
    for (let i = 0; i < 8; i++) (now += 2500), await fire();
    assert.equal(leaves, 4);
    // a phone that slept and woke: its chair may have been taken up elsewhere by now
    await client.sendRoomActionHttp('LATE9', 'leave', {}, 'u1');
    now += 60_000;
    await fire();
    assert.equal(leaves, 5);
  } finally {
    Date.now = realNow;
  }
});

test('after a 403, a rejoin that hangs is asked again; one that errs 500 is not asked for ever', async () => {
  for (const [join, joins] of [['hang', 2], ['500', 1]] as const) {
    const client = new ((realtimeClient as any).constructor)();
    let asked = 0;
    fetchImpl = async (url) => {
      if (!url.includes('/join')) return { status: 403, json: async () => ({ ok: false }) };
      asked += 1;
      if (join === 'hang') throw new Error('timeout');
      return { status: 500, json: async () => ({ ok: false }) };
    };
    client.transportMode = 'http';
    client.seatedCode = 'HUNG';
    client.activeRoomJoin = { code: 'HUNG', user };
    client.setPlayerSecret('HUNG', 'u1', 's');
    await client.pollOnlineRoomOnce();
    await client.pollOnlineRoomOnce();
    assert.equal(asked, joins, join);
  }
});

test('each busy refusal of a press is said in its own words', async () => {
  const client = new ((realtimeClient as any).constructor)();
  const said: string[] = [];
  client.listeners.add((e: { type: string; message?: string }) => e.type === 'error' && said.push(e.message!));
  let error = 'first';
  fetchImpl = async () => ({ status: 429, json: async () => ({ ok: false, code: 'RATE_LIMITED', error }) });
  client.transportMode = 'http';
  client.activeRoomJoin = { code: 'WORDS', user, createIfMissing: true };
  await client.joinRoomHttp(client.activeRoomJoin);
  error = 'second';
  await client.joinRoomHttp(client.activeRoomJoin);
  assert.deepEqual(said, ['first', 'second']);
});
