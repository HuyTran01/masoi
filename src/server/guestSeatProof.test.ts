// A guest id is public (rosters, presence). Only the browser holding its cookie may have a game written under it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN, type CoreSocket, type RealtimeCoreHandle } from './realtimeCore.ts';
import { createApiRouter } from './apiRouter.ts';
import { MemoryStateStore } from './stateStore.ts';
import { PresenceTracker } from './socialStore.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';

const PASSWORD = 'secret-pw-123';
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), 'timed out');
};

type Router = ReturnType<typeof createApiRouter>;
const http = (router: Router) => async (path: string, body?: unknown, headers: Record<string, string> = {}, now?: number) => {
  const res = await router.handleRequest(
    new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }),
    { now }
  );
  const data = (await res.json()) as any;
  return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
};
type Call = ReturnType<typeof http>;
const guestCookie = async (call: Call, id: string) => (await call(`/api/social/overview?userId=${id}`)).cookie;
const account = async (call: Call, username: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  (await call('/api/accounts/register', { username, password: PASSWORD, displayName: username, ...extra }, headers)).data;
const historyOf = async (call: Call, userId: string, headers: Record<string, string>) =>
  (await call(`/api/matches/history?userId=${userId}`, undefined, headers)).data.records as Array<{ roomCode: string; won: boolean }>;

interface Player { id: string; token?: string; cookie?: string }

/** A real four-seat match over the WebSocket path, ended by voting the wolf out. */
async function wsMatch(core: RealtimeCoreHandle, code: string, players: Player[], midGame?: () => Promise<void>) {
  const seats = [] as Array<{ id: string; got: any[]; send: (m: object) => void; view: () => any }>;
  for (const [i, p] of players.entries()) {
    const got: any[] = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (raw) => void got.push(JSON.parse(raw)), close: () => { sock.readyState = 3; } };
    const h = core.onConnection(sock, `10.0.0.${i + 1}`, p.cookie);
    h.onMessage(JSON.stringify({ type: 'room:join', code, user: { id: p.id, name: `P${i}` }, authToken: p.token, villageSize: 4 }));
    await until(() => got.some((m) => m.type === 'room:joined' || m.type === 'error'));
    assert.ok(got.some((m) => m.type === 'room:joined'), JSON.stringify(got.find((m) => m.type === 'error')));
    seats.push({ id: p.id, got, send: (m) => h.onMessage(JSON.stringify(m)), view: () => [...got].reverse().find((m) => m.view)?.view });
  }
  seats[0].send({ type: 'room:start', code });
  await until(() => seats.every((s) => s.view()));
  const wolf = seats.find((s) => s.view().myRole === 'werewolf' || s.view().players.find((x: any) => x.id === s.id)?.roleId === 'werewolf')!;
  let now = Date.now();
  let hooked = false;
  for (let i = 0; i < 60; i++) {
    const match = core.roomManager.getMatchState(code)!;
    if (match.phase === 'game_over') break;
    if (!hooked && midGame) { hooked = true; await midGame(); }
    if (match.phase === 'day_voting') {
      const alive = match.players.filter((x) => x.isAlive).map((x) => x.id);
      for (const s of seats) if (alive.includes(s.id)) s.send({ type: 'room:vote', code, targetId: s.id === wolf.id ? alive.find((id) => id !== wolf.id) : wolf.id });
      await new Promise((r) => setTimeout(r, 20));
    }
    now += 200_000;
    await core.tick(now);
  }
  assert.equal(core.roomManager.getMatchState(code)!.phase, 'game_over');
  await until(() => Boolean(core.roomManager.getMatchState(code)!.eloApplied));
  await new Promise((r) => setTimeout(r, 30));
}

async function table(code: string) {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store });
  await core.ready;
  const call = http(core.apiRouter);
  const others: Player[] = [];
  for (const n of ['chi', 'dung', 'em']) {
    const a = await account(call, `${n}_${code.slice(4)}`);
    others.push({ id: a.account.id, token: a.token });
  }
  return { store, core, call, others };
}

test('WS: a stranger seated under a guest id writes nothing for that guest', async () => {
  const { core, call, others } = await table('ONL-61');
  const victim = 'usr_victim';
  const cookie = await guestCookie(call, victim);
  await wsMatch(core, 'ONL-61', [{ id: victim }, ...others]); // no cookie
  assert.deepEqual(await historyOf(call, victim, { cookie }), []);
  const reg = await account(call, 'victim61', { guestId: victim }, { cookie });
  assert.deepEqual([reg.claimedGuest, reg.account.matchesPlayed, reg.account.elo], [true, 0, 1620]);
  core.closeAll();
});

test('WS: after registering, the old guest id in a stranger\'s hands leaves the account alone', async () => {
  const { core, call, others } = await table('ONL-62');
  const victim = 'usr_reg_victim';
  const cookie = await guestCookie(call, victim);
  await wsMatch(core, 'ONL-62', [{ id: victim, cookie }, ...others]);
  const reg = await account(call, 'victim62', { guestId: victim }, { cookie });
  const before = reg.account;
  assert.equal(before.matchesPlayed, 1, 'a browser holding the cookie keeps its game');
  await wsMatch(core, 'ONL-63', [{ id: victim, cookie: 'mg_usr_reg_victim=forged' }, ...others]);
  const after = (await call('/api/accounts/me', undefined, { authorization: `Bearer ${reg.token}` })).data.account;
  assert.deepEqual([after.elo, after.matchesPlayed], [before.elo, before.matchesPlayed]);
  assert.equal((await historyOf(call, after.id, { authorization: `Bearer ${reg.token}` })).length, 1);
  core.closeAll();
});

test('WS: a room socket that opened before the first cookie is proven afterwards', async () => {
  const { core, call, others } = await table('ONL-64');
  const guest = 'usr_brand_new';
  let cookie = '';
  await wsMatch(core, 'ONL-64', [{ id: guest }, ...others], async () => {
    cookie = await guestCookie(call, guest);
    const secret = core.roomManager.getOrIssuePlayerSecret('ONL-64', guest);
    const headers = { 'x-room-player-secret': secret };
    assert.equal((await call('/api/rooms/ONL-64/action', { userId: guest, action: 'prove' }, headers)).data.proven, false, 'no cookie, no proof');
    assert.equal((await call('/api/rooms/ONL-64/action', { userId: guest, action: 'prove' }, { cookie })).status, 403, 'nor without the seat');
    assert.equal((await call('/api/rooms/ONL-64/action', { userId: guest, action: 'prove' }, { ...headers, cookie })).data.proven, true);
  });
  assert.equal((await historyOf(call, guest, { cookie })).length, 1);
  core.closeAll();
});

test('HTTP (Netlify): the same rule on the other result path', async () => {
  const store = new MemoryStateStore();
  const router = createApiRouter({ store, isNetlify: true, persistRooms: true, disableRateLimits: true, presenceTracker: new PresenceTracker() });
  const call = http(router);
  const honest = 'usr_honest';
  const victim = 'usr_http_victim';
  const honestCookie = await guestCookie(call, honest);
  const victimCookie = await guestCookie(call, victim);
  const code = 'ONL-65';
  const players: Array<{ id: string; headers: Record<string, string>; secret?: string }> = [{ id: honest, headers: { cookie: honestCookie } }, { id: victim, headers: {} }];
  for (const n of ['g', 'h']) {
    const a = await account(call, `http_${n}`);
    players.push({ id: a.account.id, headers: { authorization: `Bearer ${a.token}` } });
  }
  let now = Date.now();
  for (const p of players) {
    const res = await call(`/api/rooms/${code}/join`, { user: { id: p.id, name: p.id.slice(0, 8) }, villageSize: 4 }, p.headers, now);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    p.secret = res.data.playerSecret;
  }
  const act = (p: (typeof players)[number], action: string, extra: object = {}) =>
    call(`/api/rooms/${code}/action`, { userId: p.id, action, ...extra }, { ...p.headers, 'x-room-player-secret': p.secret! }, now);
  const view = async (p: (typeof players)[number]) =>
    (await call(`/api/rooms/${code}/state?userId=${p.id}`, undefined, { ...p.headers, 'x-room-player-secret': p.secret! }, now)).data.matchView;
  await act(players[0], 'start');
  const roles = [];
  for (const p of players) roles.push((await view(p)).players.find((x: any) => x.id === p.id).roleId);
  const wolf = players[roles.indexOf('werewolf')];
  for (let i = 0; i < 60; i++) {
    const v = await view(players[0]);
    if (v.phase === 'game_over') break;
    if (v.phase === 'day_voting') {
      const alive: string[] = v.players.filter((x: any) => x.isAlive).map((x: any) => x.id);
      for (const p of players) if (alive.includes(p.id)) await act(p, 'vote', { targetId: p.id === wolf.id ? alive.find((id) => id !== wolf.id) : wolf.id });
    }
    now += 200_000;
  }
  assert.equal((await view(players[0])).phase, 'game_over');
  assert.equal((await historyOf(call, honest, { cookie: honestCookie })).length, 1);
  assert.deepEqual(await historyOf(call, victim, { cookie: victimCookie }), []);
});

test('the proof lives with the room: it survives hibernation and a rejoin by seat secret, not a new holder', () => {
  const rooms = new RealtimeRoomManager();
  rooms.createOrJoinRoom('ONL-66', { id: 'usr_a', name: 'A', avatar: '🐺', elo: 1600 });
  rooms.noteSeating('ONL-66', 'usr_a', undefined, true);
  const secret = rooms.getOrIssuePlayerSecret('ONL-66', 'usr_a');
  const woken = new RealtimeRoomManager();
  woken.importSnapshot(JSON.parse(JSON.stringify(rooms.exportSnapshot('ONL-66'))));
  const counted = () => woken.writableResults('ONL-66', [{ userId: 'usr_a' }, { userId: 'usr_b' }, { userId: 'acc_c' }]).map((e) => e.userId);
  assert.deepEqual(counted(), ['usr_a', 'acc_c']);
  woken.noteSeating('ONL-66', 'usr_a', secret, false);
  assert.deepEqual(counted(), ['usr_a', 'acc_c']);
  woken.noteSeating('ONL-66', 'usr_a', 'guessed', false);
  assert.deepEqual(counted(), ['acc_c']);
  assert.equal(JSON.stringify(woken.getRoom('ONL-66')).includes('proven'), false, 'never part of what clients receive');
});

test('WS: a chair taken back for being away too long leaves no proof to the next holder of that guest id', async () => {
  const { core, call } = await table('ONL-67');
  const guest = 'usr_long_gone';
  const cookie = await guestCookie(call, guest);
  const sit = async (id: string, held?: string) => {
    const got: Array<{ type: string }> = [];
    const h = core.onConnection({ readyState: WS_OPEN, send: (raw) => void got.push(JSON.parse(raw)), close: () => {} }, '10.0.1.1', held);
    h.onMessage(JSON.stringify({ type: 'room:join', code: 'ONL-67', user: { id, name: id.slice(0, 8) }, villageSize: 4 }));
    await until(() => got.some((m) => m.type === 'room:joined' || m.type === 'error'));
    assert.ok(got.some((m) => m.type === 'room:joined'), JSON.stringify(got));
    return h;
  };
  const seated = () => core.roomManager.getRoom('ONL-67')!.participants.some((p) => p.id === guest);
  const counted = () => core.roomManager.writableResults('ONL-67', [{ userId: guest }]).length;
  await sit('usr_host');
  const first = await sit(guest, cookie);
  assert.equal(counted(), 1);
  await first.onClose();
  core.roomManager.tickRoom('ONL-67', Date.now() + 4 * 60_000);
  assert.equal(seated(), false, 'the chair was not taken back');
  await sit(guest); // a stranger: the public id, no cookie, no seat secret
  assert.equal(seated(), true);
  assert.equal(counted(), 0);
  core.closeAll();
});
