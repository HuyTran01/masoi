import { countOnlineResult } from '../utils/account.ts';
import { buildOnlineMatchRecords } from './onlineMatchEngine.ts';
import { buildMatchHistoryEntry } from './socialStore.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiRouter } from './apiRouter.ts';
import { createRealtimeCore, type CoreSocket, type RealtimeCoreOptions } from './realtimeCore.ts';
import { mergeOpenRoomSummaries, RealtimeRoomManager, type OpenRoomSummary } from './realtimeRooms.ts';
import { DoHubDirectoryStore } from './doStateStore.ts';
import { createSqliteStorage } from './testSqliteStorage.ts';
import { takeCodeTry, takeRoomCreate } from './loginLimits.ts';
import { MemoryStateStore } from './stateStore.ts';
import { cleanText, safeName } from './names.ts';
import { startPast } from './testGate.ts';

type Msg = Record<string, unknown>;

async function newCore(opts: Partial<RealtimeCoreOptions> = {}) {
  const core = createRealtimeCore({ store: new MemoryStateStore(), ...opts });
  await core.ready;
  return core;
}

/** One connection to `core` from network `net`. */
function connect(core: Awaited<ReturnType<typeof newCore>>, net = '1.1.1.1') {
  const sent: Msg[] = [];
  const sock: CoreSocket = { readyState: 1, send: (d) => void sent.push(JSON.parse(d) as Msg), close() {} };
  const h = core.onConnection(sock, net);
  const send = async (m: Msg) => void (await h.onMessage(JSON.stringify(m)));
  const join = (code: string, id: string, extra: Msg = {}) => send({ type: 'room:join', code, user: { id, name: id }, ...extra });
  return { sent, send, join, close: () => h.onClose(), got: (type: string) => sent.filter((m) => m.type === type) };
}

const room = (code: string, connectedHumanCount: number, createdAt: number, updatedAt: number): OpenRoomSummary => ({
  code, hostName: code, playerCount: 1, humanCount: 1, connectedHumanCount, villageSize: 8, status: 'waiting', createdAt, updatedAt,
});

test('room list: connected people come first, then the older room, and new ones cannot push those off', () => {
  const junk = Array.from({ length: 40 }, (_, i) => room(`J${i}`, 1, 100 + i, 900 + i));
  const list = mergeOpenRoomSummaries([...junk, room('OLD', 1, 1, 2), room('BUSY', 3, 500, 2)]).map((r) => r.code);
  assert.deepEqual(list.slice(0, 3), ['BUSY', 'OLD', 'J0']);
  assert.equal(list.length, 24);
});

test('room list: the Hub directory picks its 24 by the same order, among joinable rooms only', () => {
  const dir = new DoHubDirectoryStore(createSqliteStorage().storage);
  const now = Date.now();
  dir.upsertOpenRoom(room('OLD', 1, now - 1000, now - 1000));
  dir.upsertOpenRoom(room('BUSY', 3, now - 10, now - 1000));
  for (let i = 0; i < 30; i++) dir.upsertOpenRoom(room(`J${i}`, 1, now + i, now + i));
  for (let i = 0; i < 30; i++) dir.upsertOpenRoom({ ...room(`M${i}`, 5, 1, now + 99), status: 'in_match' });
  for (let i = 0; i < 30; i++) dir.upsertOpenRoom(room(`E${i}`, 0, 1, now + 99));
  const list = dir.listOpenRooms(now + 100).map((r) => r.code);
  assert.deepEqual(list.slice(0, 3), ['BUSY', 'OLD', 'J0']);
  assert.equal(list.length, 24);
});

test('room list: the stored-rooms backend (Netlify) orders it the same way', async () => {
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: true, persistRooms: true, disableRateLimits: true });
  let now = Date.now() - 10_000;
  const join = async (code: string, id: string) => {
    const res = await router.handleRequest(
      new Request(`http://localhost/api/rooms/${code}/join`, { method: 'POST', body: JSON.stringify({ user: { id, name: id } }) }),
      { clientIp: '1.1.1.1', now: (now += 100) }
    );
    assert.equal(res.status, 200);
  };
  await join('OLD', 'usr_a');
  await join('TWO', 'usr_b');
  await join('TWO', 'usr_c');
  await join('NEW', 'usr_d');
  const listed = (await (await router.handleRequest(new Request('http://localhost/api/rooms'), { now })).json()) as { rooms: OpenRoomSummary[] };
  assert.deepEqual(listed.rooms.map((r) => r.code), ['TWO', 'OLD', 'NEW']);
});

test('room creation is capped per network across rooms that each have their own server', async () => {
  const hub = new MemoryStateStore();
  const roomCreateGate = (net: string) => takeRoomCreate(hub, net, Date.now());
  const made: boolean[] = [];
  for (let i = 0; i < 27; i++) {
    const c = connect(await newCore({ roomCreateGate }), '9.9.9.9');
    await c.join(`NEW${i}`, `usr_maker${i}`);
    made.push(c.got('room:joined').length === 1);
  }
  assert.equal(made.filter(Boolean).length, 25);
  const other = connect(await newCore({ roomCreateGate }), '8.8.8.8');
  await other.join('MINE', 'usr_other');
  assert.equal(other.got('room:joined').length, 1, 'another network is not held back');

  let later = 0;
  for (let minute = 1; minute <= 12; minute++)
    for (let i = 0; i < 25; i++) later += Number(await takeRoomCreate(hub, '9.9.9.9', Date.now() + minute * 61_000));
  assert.equal(later, 200 - 25, 'and 200 an hour');
  const http = await (await newCore({ roomCreateGate })).apiRouter.handleRequest(
    new Request('http://localhost/api/rooms/HTTP1/join', { method: 'POST', body: JSON.stringify({ user: { id: 'usr_http', name: 'h' } }) }),
    { clientIp: '9.9.9.9' }
  );
  assert.equal(http.status, 429);
});

test('chat: the message limit stays with the person across a reconnect', async () => {
  const core = await newCore();
  const say = async (c: ReturnType<typeof connect>, n: number) => {
    for (let i = 0; i < n; i++) await c.send({ type: 'room:chat', code: 'TALK1', message: { id: `m${i}-${c.sent.length}`, text: 'hi' } });
    return c.sent.filter((m) => m.code === 'RATE_LIMITED').length;
  };
  const host = connect(core);
  await host.join('TALK1', 'usr_host');
  const first = connect(core);
  await first.join('TALK1', 'usr_talk');
  const playerSecret = first.got('room:joined')[0].playerSecret;
  assert.equal(await say(first, 15), 0);
  await first.close();
  const again = connect(core);
  await again.join('TALK1', 'usr_talk', { playerSecret });
  assert.equal(await say(again, 1), 1);
  assert.equal(await say(host, 1), 0, 'others are not held back');
  core.closeAll();
});

test('text: Vietnamese (composed or decomposed) and joined emoji come through untouched', () => {
  const vi = 'Đặng Thị Thuỳ Dương ơi, mình nghĩ người số 7 là Sói đấy nhé? Ữ ỵ ẳ';
  const emoji = '👨‍👩‍👧‍👦 👩🏽‍⚕️ 🏳️‍🌈 ❤️‍🔥 1️⃣ 🇻🇳 🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} 👍🏿 ☝️';
  for (const s of [vi.normalize('NFC'), vi.normalize('NFD'), emoji]) {
    assert.equal(cleanText(s), s);
    assert.equal(safeName(s), s);
  }
});

test('text: one line, nothing invisible, no piled-up marks', () => {
  assert.equal(cleanText('  a\n\n\tb\u2028c\u0085d \u3000 e  '), 'a b c d e');
  assert.equal(cleanText('a\u200bb\u200dc\u202ed\u0007e\u3164f\u2800g\u{E0041}h\ufe0fi\u00ad'), 'abcdefghi');
  assert.equal(cleanText('\u200b\u200b \u2060\u2800'), '');
  assert.equal(cleanText('z' + '\u0336\u031b\u0301'.repeat(25)), 'z\u0336\u031b');
  assert.equal(cleanText('e\u0323\u200b\u0302\u034f\u0301'), 'e\u0323\u0302');
  assert.equal(safeName('Lan\nAnh'), 'Lan Anh');
  assert.equal(safeName('x\ngm'), 'Người chơi', 'judged as it will be shown');
  assert.equal(safeName('\u200b\u200b'), 'Người chơi');
});

test('chat: a sent line is stored cleaned, and an invisible one is not a message', async () => {
  const core = await newCore();
  const c = connect(core);
  await c.send({ type: 'room:join', code: 'CLEAN1', user: { id: 'usr_c', name: 'Lan\n\nAnh' } });
  await c.send({ type: 'room:chat', code: 'CLEAN1', message: { id: 'a', text: 'một\n\n\nhai\u200b' } });
  await c.send({ type: 'room:chat', code: 'CLEAN1', message: { id: 'b', text: '\u200b\u200b\u200b' } });
  const r = core.roomManager.getRoom('CLEAN1')!;
  assert.equal(r.participants[0].name, 'Lan Anh');
  assert.deepEqual(r.chatMessages.map((m) => m.text), ['một hai']);
  core.closeAll();
});

/** `join('usr_a', '2.2.2.2')` seats that person from that network in one room and says whether it worked. */
function table(villageSize = 20) {
  const mgr = new RealtimeRoomManager();
  const join = (id: string, net: string) => mgr.createOrJoinRoom('SEAT1', { id, name: id, avatar: '🐺', elo: 1500 }, { net, villageSize }).ok;
  join('usr_host', '1.1.1.1');
  return { mgr, join, kick: (id: string) => assert.ok(mgr.kickParticipant('SEAT1', 'usr_host', id).ok) };
}

test('kick: the player stays out until the room closes, by id and by network', () => {
  const { mgr, join, kick } = table();
  assert.ok(join('usr_bad', '2.2.2.2'));
  kick('usr_bad');
  assert.equal(join('usr_bad', '3.3.3.3'), false, 'same id, other network');
  assert.equal(join('usr_new', '2.2.2.2'), false, 'new id, same network');
  assert.ok(join('usr_else', '3.3.3.3'));

  assert.ok(!JSON.stringify(mgr.exportSnapshot('SEAT1')).includes('2.2.2.2'), 'networks are kept hashed');

  // A server that slept and woke still remembers.
  const woken = new RealtimeRoomManager();
  woken.importSnapshot(JSON.parse(JSON.stringify(mgr.exportSnapshot('SEAT1'))));
  assert.equal(woken.createOrJoinRoom('SEAT1', { id: 'usr_new', name: 'n', avatar: '🐺', elo: 1500 }, { net: '2.2.2.2' }).ok, false);

  for (const id of ['usr_else', 'usr_host']) mgr.leaveRoom('SEAT1', id);
  assert.ok(join('usr_bad', '2.2.2.2'), 'the room closed: the code is free again');
});

test("kick: someone on the host's own network is remembered alone", () => {
  const { join, kick } = table();
  assert.ok(join('usr_bad', '1.1.1.1'));
  kick('usr_bad');
  assert.equal(join('usr_bad', '1.1.1.1'), false);
  assert.ok(join('usr_family', '1.1.1.1'));
});

test('kick: an invite from the host lifts the ban for that one person, nobody else\'s does', async () => {
  const core = await newCore({ onForwardUserEvent: () => {} });
  const host = connect(core, '1.1.1.1');
  await host.join('OUT2', 'usr_host');
  const mate = connect(core, '3.3.3.3');
  await mate.join('OUT2', 'usr_mate');
  await connect(core, '2.2.2.2').join('OUT2', 'usr_bad');
  await host.send({ type: 'room:kick', code: 'OUT2', targetId: 'usr_bad' });
  const seats = async (id: string) => {
    const back = connect(core, '2.2.2.2');
    await back.join('OUT2', id);
    return back.got('room:joined').length === 1;
  };

  await mate.send({ type: 'friend:invite', targetUserId: 'usr_bad', roomCode: 'OUT2' });
  assert.equal(await seats('usr_bad'), false, 'a guest of the room cannot undo the host');
  await host.send({ type: 'friend:invite', targetUserId: 'usr_bad', roomCode: 'OUT2' });
  assert.equal(await seats('usr_other'), false, 'their network stays closed to everybody else');

  // A server that slept in between still knows.
  const woken = new RealtimeRoomManager();
  woken.importSnapshot(JSON.parse(JSON.stringify(core.roomManager.exportSnapshot('OUT2'))));
  assert.ok(woken.createOrJoinRoom('OUT2', { id: 'usr_bad', name: 'b', avatar: '🐺', elo: 1500 }, { net: 'x' }).ok);
  assert.ok(await seats('usr_bad'));

  await host.send({ type: 'room:kick', code: 'OUT2', targetId: 'usr_bad' });
  assert.equal(await seats('usr_bad'), false, 'removed again, out again');
  core.closeAll();
});

test('kick: the refusal reaches a fresh join over the socket and over HTTP', async () => {
  const core = await newCore();
  const host = connect(core, '1.1.1.1');
  await host.join('OUT1', 'usr_host');
  const bad = connect(core, '2.2.2.2');
  await bad.join('OUT1', 'usr_bad');
  await host.send({ type: 'room:kick', code: 'OUT1', targetId: 'usr_bad' });
  const back = connect(core, '2.2.2.2');
  await back.join('OUT1', 'usr_bad2');
  assert.equal(back.got('room:joined').length, 0);
  assert.equal(back.got('error')[0]?.code, 'JOIN_REJECTED');
  const http = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/rooms/OUT1/join', { method: 'POST', body: JSON.stringify({ user: { id: 'usr_bad', name: 'b' } }) }),
    { clientIp: '4.4.4.4' }
  );
  assert.equal(http.status, 400);
  core.closeAll();
});

test("seats: one network takes at most 8 guest seats, except the host's network", () => {
  const { join } = table();
  for (let i = 0; i < 8; i++) assert.ok(join(`usr_${i}`, '2.2.2.2'), `guest ${i}`);
  assert.equal(join('usr_9th', '2.2.2.2'), false);
  assert.ok(join('usr_0', '2.2.2.2'), 'a seat already held is kept');
  assert.ok(join('acc_member_x', '2.2.2.2'), 'accounts are not guest seats');
  assert.ok(join('usr_elsewhere', '3.3.3.3'));

  const home = table();
  for (let i = 0; i < 15; i++) assert.ok(home.join(`usr_${i}`, '1.1.1.1'), `friend ${i} on the host's Wi-Fi`);
});

test('seats: the guest limit does not cost a full-of-bots room a bot', () => {
  const { mgr, join } = table(10);
  for (let i = 0; i < 8; i++) join(`usr_${i}`, '2.2.2.2');
  mgr.fillBots('SEAT1', 'usr_host');
  assert.equal(join('usr_9th', '2.2.2.2'), false);
  assert.equal(mgr.getRoom('SEAT1')!.participants.length, 10);
});

test('seats: the rating shown on a seat stays in a believable range', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('ELO1', { id: 'usr_a', name: 'a', avatar: '🐺', elo: 999999 });
  mgr.createOrJoinRoom('ELO1', { id: 'usr_b', name: 'b', avatar: '🐺', elo: -5 });
  assert.deepEqual(mgr.getRoom('ELO1')!.participants.map((p) => p.elo), [4000, 1500]);
});

/** A whole match of humans, one per entry of `nets`, in which the village lynches the only wolf. */
function playedMatch(nets: string[], meanwhile?: (mgr: RealtimeRoomManager) => void) {
  const mgr = new RealtimeRoomManager();
  const ids = nets.map((_, i) => `acc_p${i}`);
  ids.forEach((id, i) => mgr.createOrJoinRoom('ELO2', { id, name: id, avatar: '🐺', elo: 1500 }, { net: nets[i] }));
  const started = startPast(mgr, 'ELO2', ids[0], { customRoles: Object.fromEntries(ids.map((id, i) => [id, i ? 'villager' : 'werewolf'])) });
  assert.ok(started.ok);
  meanwhile?.(mgr);
  const match = mgr.getMatchState('ELO2')!;
  for (let i = 0; i < 20 && match.phase !== 'game_over'; i++) {
    const at = match.phaseStartedAt + 100;
    if (match.phase === 'day_discussion') for (const id of ids) mgr.submitDayReady('ELO2', id, true, at);
    if (match.phase === 'day_voting') for (const id of ids.slice(1)) mgr.castVote('ELO2', id, ids[0], at);
    mgr.tickRoom('ELO2', match.phaseEndsAt + 1);
  }
  assert.equal(match.phase, 'game_over');
  const views = ids.map((id) => mgr.getMatchViewForUser('ELO2', id, match.phaseStartedAt + 1)!);
  return { match, views, deltas: views.map((v) => v.gameResult!.myEloDelta) };
}

test('ELO: rated only when at least 4 human seats are on different networks', () => {
  const four = playedMatch(['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4']);
  assert.ok(four.deltas.every((d) => typeof d === 'number' && d !== 0));
  const shared = playedMatch(['1.1.1.1', '2.2.2.2', '3.3.3.3', '3.3.3.3']);
  assert.deepEqual(shared.deltas, [null, null, null, null], 'no number, not +0');
  // Four people on one Wi-Fi still played a match: it is counted and kept, only the points stay where they were.
  assert.deepEqual(shared.match.eloEntries!.map((e) => [e.userId, e.delta]), [['acc_p0', 0], ['acc_p1', 0], ['acc_p2', 0], ['acc_p3', 0]]);
  assert.deepEqual(shared.match.eloEntries!.map((e) => e.won), shared.views.map((v) => v.gameResult!.myWon));
  const rows = buildOnlineMatchRecords(shared.match, 'ELO2', shared.match.eloEntries!).map(buildMatchHistoryEntry);
  assert.deepEqual(rows.map((r) => [r.eloDelta, r.unrated]), Array(4).fill([0, true]));
  const counted = countOnlineResult({ elo: 1500, matchesPlayed: 2 }, shared.views[0].gameResult!);
  assert.deepEqual([counted.elo, counted.matchesPlayed], [1500, 3], 'the device counts it as the server does');
  assert.equal(buildOnlineMatchRecords(four.match, 'ELO2', four.match.eloEntries!)[0].unrated, undefined);
  assert.ok(playedMatch(['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4', '4.4.4.4']).deltas.every((d) => d !== null), 'a fifth person on a shared network changes nothing');
  assert.ok(!JSON.stringify(shared.views).includes('humanNetworks'), 'the count stays on the server');
});

test('ELO: networks are counted when the match starts, not when it ends', () => {
  const moved = playedMatch(['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4'], (mgr) => {
    mgr.createOrJoinRoom('ELO2', { id: 'acc_p3', name: 'x', avatar: '🐺', elo: 1500 }, { net: '1.1.1.1' });
  });
  assert.ok(moved.deltas.every((d) => d !== null));
});

test('private room: off by default, only the host switches it while waiting, and it leaves every open list', () => {
  const { mgr, join } = table();
  assert.ok(join('usr_guest', '2.2.2.2'));
  assert.equal(mgr.getRoom('SEAT1')!.isPrivate, undefined);
  assert.equal(mgr.listOpenRooms().length, 1);
  assert.equal(mgr.updateConfig('SEAT1', 'usr_guest', { isPrivate: true }).ok, false);
  assert.ok(mgr.updateConfig('SEAT1', 'usr_host', { isPrivate: true }).ok);
  assert.equal(mgr.getRoom('SEAT1')!.isPrivate, true);
  assert.deepEqual(mgr.listOpenRooms(), []);
  assert.equal(mgr.getOpenRoomSummary('SEAT1'), null, 'so the Hub directory drops it too');
  assert.ok(join('usr_with_code', '3.3.3.3'), 'the code still opens it');
  assert.ok(mgr.updateConfig('SEAT1', 'usr_host', { isPrivate: false }).ok);
  assert.equal(mgr.listOpenRooms().length, 1);
  assert.ok(mgr.fillBots('SEAT1', 'usr_host').ok);
  assert.ok(startPast(mgr, 'SEAT1', 'usr_host').ok);
  assert.equal(mgr.updateConfig('SEAT1', 'usr_host', { isPrivate: true }).ok, false);
});

test('private room: the friends list and search hide its code', async () => {
  const core = await newCore({ disableRateLimits: true });
  const call = async (path: string, body?: object, cookie = '') => {
    const res = await core.apiRouter.handleRequest(
      new Request(`http://localhost${path}`, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { cookie } }),
      { clientIp: '1.1.1.1' }
    );
    return { res, json: (await res.json()) as Record<string, any> };
  };
  const person = async (userId: string) => {
    const { res } = await call('/api/presence/heartbeat', { userId, displayName: userId });
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    return async (path: string, body?: object) => (await call(path, body, cookie)).json;
  };
  const me = await person('usr_me');
  const friend = await person('usr_friend');
  const asked = await me('/api/social/friends/request', { userId: 'usr_me', targetUserId: 'usr_friend' });
  assert.ok(asked.ok, JSON.stringify(asked));
  await friend('/api/social/friends/respond', { userId: 'usr_friend', requestId: asked.request.id, decision: 'accept' });
  const host = connect(core);
  await host.join('HIDE1', 'usr_friend');
  await friend('/api/presence/heartbeat', { userId: 'usr_friend', displayName: 'F', status: 'in_lobby', roomCode: 'HIDE1' });
  const seen = async () => ({
    list: (await me('/api/social/overview?userId=usr_me')).friends[0],
    search: (await me('/api/social/search?userId=usr_me&q=')).players[0],
  });
  let now = await seen();
  assert.deepEqual([now.list.roomCode, now.search.roomCode], ['HIDE1', 'HIDE1']);
  await host.send({ type: 'room:config', code: 'HIDE1', config: { isPrivate: true } });
  now = await seen();
  assert.deepEqual([now.list.roomCode, now.search.roomCode], [undefined, undefined]);
  assert.equal(now.list.status, 'in_lobby', 'still seen to be in a room');
  assert.deepEqual((await call('/api/rooms')).json.rooms, []);
  core.closeAll();
});

test('wrong codes: 20 different ones per network in ten minutes, Online and Moderator alike', async () => {
  const hub = new MemoryStateStore();
  for (let i = 0; i < 50; i++) assert.ok(await takeCodeTry(hub, '5.5.5.5', 'DEAD', 1000), 'one dead code, asked for again and again');
  for (let i = 0; i < 19; i++) assert.ok(await takeCodeTry(hub, '5.5.5.5', `C${i}`, 1000));
  assert.equal(await takeCodeTry(hub, '5.5.5.5', 'NEW', 2000), false);
  assert.equal(await takeCodeTry(hub, '5.5.5.5', null, 2000), false);
  assert.ok(await takeCodeTry(hub, '6.6.6.6', 'NEW', 2000));
  assert.ok(await takeCodeTry(hub, '5.5.5.5', null, 1000 + 10 * 60_000 + 1));

  const core = await newCore();
  const host = connect(core);
  await host.join('REAL1', 'usr_host');
  await host.send({ type: 'room:config', code: 'REAL1', config: { isPrivate: true } });
  const open = connect(core, '2.2.2.2');
  await open.join('OPEN1', 'usr_open');
  const guesser = async (code: string) => {
    const c = connect(core, '7.7.7.7');
    await c.join(code, 'usr_guess', { createIfMissing: false });
    return c;
  };
  const http = (path: string) => core.apiRouter.handleRequest(new Request(`http://localhost${path}`), { clientIp: '7.7.7.7' });
  for (let i = 0; i < 8; i++) await guesser(`NO${i}`);
  for (let i = 0; i < 6; i++) assert.equal((await http(`/api/gm-rooms/GM-90${i}0/exists`)).status, 200);
  for (let i = 0; i < 6; i++) assert.equal((await http(`/api/rooms/GONE${i}/state?userId=usr_guess`)).status, 404);
  const locked = await guesser('REAL1');
  assert.equal(locked.got('room:joined').length, 0);
  assert.match(String(locked.got('error')[0]?.message), /sai mã/);
  assert.match(await (await http('/api/rooms/REAL1/state?userId=usr_guess')).text(), /sai mã/);
  assert.match(await (await http('/api/rooms/NONE9/state?userId=usr_guess')).text(), /sai mã/, 'same answer for a code nobody has');
  assert.equal((await http('/api/gm-rooms/GM-9999/exists')).status, 403);
  assert.equal((await guesser('OPEN1')).got('room:joined').length, 1, 'a room on the public list still opens');
  // Whoever already sits there is not touched.
  const back = connect(core, '7.7.7.7');
  await back.join('REAL1', 'usr_host', { playerSecret: host.got('room:joined')[0].playerSecret });
  assert.equal(back.got('room:joined').length, 1);
  core.closeAll();
});

test('private room: asking to create it from outside is refused like a wrong code', async () => {
  const core = await newCore();
  const host = connect(core);
  await host.join('MINE1', 'usr_host');
  await host.send({ type: 'room:config', code: 'MINE1', config: { isPrivate: true } });
  const other = connect(core, '2.2.2.2');
  await other.join('MINE1', 'usr_other'); // createIfMissing left on
  assert.equal(other.got('room:joined').length, 0);
  assert.equal(other.got('error')[0]?.codeTaken, true);
  const invited = connect(core, '2.2.2.2');
  await invited.join('MINE1', 'usr_other', { createIfMissing: false });
  assert.equal(invited.got('room:joined').length, 1);
  core.closeAll();
});

test('kick: clearing a seat whose link dropped bans nobody', () => {
  const { mgr, join, kick } = table();
  assert.ok(join('usr_friend', '2.2.2.2'));
  mgr.leaveRoom('SEAT1', 'usr_friend', { isDisconnect: true });
  kick('usr_friend');
  assert.ok(join('usr_friend', '2.2.2.2'), 'the friend comes back');
});

test('kick: the network ban holds guests only; an account is out only when itself removed', () => {
  const { mgr, join, kick } = table();
  const refusal = (id: string) => {
    const res = mgr.createOrJoinRoom('SEAT1', { id, name: id, avatar: '🐺', elo: 1500 }, { net: '2.2.2.2' });
    return res.ok === false ? res.error : '';
  };
  assert.ok(join('usr_bad', '2.2.2.2'));
  assert.ok(join('acc_bad', '2.2.2.2'));
  kick('acc_bad');
  kick('usr_bad'); // the last seat from that network: now it is held
  assert.ok(join('acc_neighbour', '2.2.2.2'), 'same café, own account');
  assert.equal(join('acc_bad', '3.3.3.3'), false, 'the removed account stays out');
  mgr.leaveRoom('SEAT1', 'acc_neighbour');
  assert.match(refusal('usr_stranger'), /Đăng nhập/);
  assert.doesNotMatch(refusal('usr_stranger'), /mời bạn ra/, 'somebody who was never in is not told they were removed');
  assert.match(refusal('usr_bad'), /mời bạn ra/);
});

test('kick: a network that still has another person seated is not banned', () => {
  const { join, kick } = table();
  for (const id of ['usr_an', 'usr_an_tab2', 'usr_binh']) assert.ok(join(id, '2.2.2.2'));
  kick('usr_an_tab2'); // the host, on another network, clears an extra tab
  assert.ok(join('usr_chi', '2.2.2.2'), 'the rest of the house still gets in');
  assert.equal(join('usr_an_tab2', '2.2.2.2'), false, 'the removed seat itself stays out');
});

test('kick: a second tab that was closed before the removal does not spare the network', () => {
  const { mgr, join, kick } = table();
  assert.ok(join('usr_bad', '2.2.2.2'));
  assert.ok(join('usr_bad_tab2', '2.2.2.2'));
  mgr.leaveRoom('SEAT1', 'usr_bad_tab2', { isDisconnect: true });
  kick('usr_bad');
  assert.equal(join('usr_bad_again', '2.2.2.2'), false);
  assert.ok(join('usr_else', '3.3.3.3'));
});

// A new room's four digits are drawn by the client: a draw that hits somebody's open room must not seat them there.
test('asking to create over an open room is "code taken", not a seat in a stranger\'s room (socket)', async () => {
  const core = await newCore();
  const host = connect(core);
  await host.join('OPEN2', 'usr_host', { createIfMissing: true });
  const secret = host.got('room:joined')[0].playerSecret;
  const seats = () => core.roomManager.getRoom('OPEN2')!.participants.map((p) => p.id);

  const other = connect(core, '2.2.2.2');
  for (let i = 0; i < 30; i++) await other.join('OPEN2', 'usr_other', { createIfMissing: true });
  assert.equal(other.got('room:joined').length, 0);
  assert.equal(other.got('error').at(-1)?.codeTaken, true);
  assert.deepEqual(seats(), ['usr_host']);
  // A guest whose village name is the host's: the draw that hit renames nobody, and the next draw keeps the name.
  const twin = connect(core, '8.8.8.8');
  const user = (id: string) => ({ id, name: 'Cu Tèo' });
  await connect(core, '7.7.7.7').send({ type: 'room:join', code: 'OPEN7', user: user('usr_first'), createIfMissing: true });
  await twin.send({ type: 'room:join', code: 'OPEN7', user: user('usr_twin'), createIfMissing: true });
  await twin.send({ type: 'room:join', code: 'OPEN8', user: user('usr_twin'), createIfMissing: true });
  const names = (code: string) => core.roomManager.getRoom(code)!.participants.map((p) => p.name);
  assert.deepEqual([names('OPEN7'), names('OPEN8')], [['Cu Tèo'], ['Cu Tèo']]);

  // Collisions are not wrong codes: this network can still open a private room by its code.
  await connect(core, '9.9.9.9').join('MINE2', 'usr_p', { createIfMissing: true });
  core.roomManager.getRoom('MINE2')!.isPrivate = true;
  await other.join('MINE2', 'usr_other', { createIfMissing: false });
  assert.equal(other.got('room:joined').length, 1);

  // The link and the room list still walk in, and whoever holds a seat may ask again.
  await connect(core, '3.3.3.3').join('OPEN2', 'usr_friend', { createIfMissing: false });
  assert.deepEqual(seats(), ['usr_host', 'usr_friend']);
  const back = connect(core);
  await back.join('OPEN2', 'usr_host', { createIfMissing: true, playerSecret: secret });
  assert.equal(back.got('room:joined').length, 1);

  // Mid-match it is taken too, so the client draws again instead of retrying a code it can never have.
  core.roomManager.getRoom('OPEN2')!.status = 'in_match';
  const late = connect(core, '4.4.4.4');
  await late.join('OPEN2', 'usr_late', { createIfMissing: true });
  assert.equal(late.got('error')[0]?.codeTaken, true);
  core.closeAll();
});

test('asking to create over an open room is "code taken" over HTTP too', async () => {
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: true, persistRooms: true, disableRateLimits: true });
  const join = async (id: string, extra: Msg = {}) => {
    const res = await router.handleRequest(
      new Request('http://localhost/api/rooms/OPEN3/join', { method: 'POST', body: JSON.stringify({ user: { id, name: id }, ...extra }) }),
      { clientIp: '1.1.1.1' }
    );
    return (await res.json()) as { ok: boolean; codeTaken?: boolean; playerSecret?: string };
  };
  const host = await join('usr_host', { createIfMissing: true });
  assert.equal(host.ok, true);
  const other = await join('usr_other', { createIfMissing: true });
  assert.deepEqual([other.ok, other.codeTaken], [false, true]);
  assert.equal((await join('usr_friend', { createIfMissing: false })).ok, true);
  assert.equal((await join('usr_host', { createIfMissing: true, playerSecret: host.playerSecret })).ok, true);
});

test('Game Master table: a new table drawn on a running one\'s code is refused and changes nothing', async () => {
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, disableRateLimits: true });
  const sync = async (hostId: string, body: Msg = {}) =>
    router.handleRequest(new Request('http://localhost/api/gm-rooms/GM-4242/sync', { method: 'POST', body: JSON.stringify({ hostId, ...body }) }), { clientIp: '1.1.1.1' });
  const first = (await (await sync('gm_one', { status: 'in_match', round: 3, playerCount: 9 })).json()) as { hostSecret: string; room: unknown };
  for (const body of [{}, { hostSecret: 'wrong', resetMatch: true }]) {
    assert.equal((await sync('gm_two', body)).status, 403);
    assert.equal((await sync('gm_one', body)).status, 403, 'the host id alone opens nothing');
  }
  const again = (await (await sync('gm_one', { hostSecret: first.hostSecret, status: 'in_match', round: 3 })).json()) as { room: { round: number; hostId: string } };
  assert.deepEqual([again.room.hostId, again.room.round], ['gm_one', 3]);
});
