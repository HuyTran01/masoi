import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiRouter } from './apiRouter.ts';
import { createRealtimeCore, type CoreSocket, type RealtimeCoreOptions } from './realtimeCore.ts';
import { mergeOpenRoomSummaries, type OpenRoomSummary } from './realtimeRooms.ts';
import { DoHubDirectoryStore } from './doStateStore.ts';
import { createSqliteStorage } from './testSqliteStorage.ts';
import { takeRoomCreate } from './loginLimits.ts';
import { MemoryStateStore } from './stateStore.ts';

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
