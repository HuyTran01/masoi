// Server regressions from the file-by-file audit (round 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { createRealtimeAppServer } from './realtimeServer.ts';
import { createApiRouter } from './apiRouter.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { GMRoomManager } from './gmRooms.ts';
import { MemoryStateStore } from './stateStore.ts';
import { deleteAccountById, findAccountByUsername } from './auth.ts';
import { sanitizeBotAiView } from '../game/botAi.ts';
import { startPast } from './testGate.ts';

const user = (id: string) => ({ id, name: id, avatar: '🙂', elo: 1000 });

function open(core: ReturnType<typeof createRealtimeCore>) {
  const sent: Array<Record<string, any>> = [];
  const sock: CoreSocket = { readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => void (sock.readyState = 3) };
  const h = core.onConnection(sock, '10.0.0.1');
  return { sent, h, send: (m: object) => h.onMessage(JSON.stringify(m)) };
}

test('an oversized or invalid-UTF8 frame closes that socket, not the Express process', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-r1-'));
  const server = await createRealtimeAppServer({ port: 0, attachVite: false, enableSnapshots: false });
  try {
    const port = (server.httpServer.address() as { port: number }).port;
    for (const frame of ['x'.repeat(70_000), Buffer.from([0xc3, 0x28])]) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise((r) => ws.once('open', r));
      ws.send(frame, { binary: false });
      await new Promise((r) => ws.once('close', r));
    }
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/health`)).status, 200);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('one socket joining under a second id does not leave the first one online as a phantom', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const a = open(core);
  for (const id of ['u1', 'u2', 'u3']) await a.send({ type: 'room:join', code: 'PHAN', user: user(id) });
  await new Promise((r) => setTimeout(r, 20)); // the detach is queued behind the room lock
  const online = core.roomManager.getRoom('PHAN')!.participants.filter((p) => p.connected !== false);
  assert.deepEqual(online.map((p) => p.id), ['u3']);
  core.closeAll();
});

test('lobby votes are one short entry per seat and leave with their voter', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('VOTE', user('h'));
  mgr.createOrJoinRoom('VOTE', user('g'));
  assert.equal(mgr.castVote('VOTE', 'g', 'x'.repeat(60_000)).ok, false);
  assert.equal(mgr.castVote('VOTE', 'g', 'h').ok, true);
  mgr.leaveRoom('VOTE', 'g');
  assert.deepEqual(mgr.getRoom('VOTE')!.votes, {});
});

test('non-numeric room settings fall back instead of turning the clock into NaN', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('NANN', user('h'), { villageSize: 'x' as never, timerConfig: { dayDiscussSec: 'x' as never } });
  mgr.updateConfig('NANN', 'h', { villageSize: NaN, timerConfig: { dayVoteSec: {} as never } });
  const room = mgr.getRoom('NANN')!;
  for (const n of [room.villageSize, ...Object.values(room.timerConfig)]) assert.ok(Number.isFinite(n), `${n}`);
});

test('re-sending one emote or prop id is not broadcast again', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('SPAM', user('h'));
  mgr.createOrJoinRoom('SPAM', user('g'));
  const emote = { id: 'e1', playerId: 'h', emote: 'wave', timestamp: Date.now() } as never;
  const prop = { id: 'p1', propType: 'tomato', fromPlayerId: 'h', targetPlayerId: 'g', timestamp: Date.now() } as never;
  assert.equal(mgr.recordEmote('SPAM', emote).ok, true);
  assert.equal(mgr.recordEmote('SPAM', emote).ok, false);
  assert.equal(mgr.recordProp('SPAM', prop).ok, true);
  assert.equal(mgr.recordProp('SPAM', prop).ok, false);
});

test('one socket cannot spam state-changing messages (each one is a storage write)', async () => {
  let saves = 0;
  const core = createRealtimeCore({ store: new MemoryStateStore(), noSnapshotTimer: true, saveSnapshot: () => void saves++ });
  await core.ready;
  const a = open(core);
  await a.send({ type: 'room:join', code: 'QUOT', user: user('u1') });
  saves = 0;
  for (let i = 0; i < 400; i++) {
    await a.send({ type: 'room:vote', code: 'QUOT', targetId: i % 2 ? 'u1' : '' });
    await core.flushSnapshotsNow(true, true);
  }
  assert.ok(saves <= 205, `${saves} writes`);
  core.closeAll();
});

test('a failed snapshot write is retried by the next flush', async () => {
  let fail = true;
  let saves = 0;
  const core = createRealtimeCore({ store: new MemoryStateStore(), noSnapshotTimer: true, disableRateLimits: true, saveSnapshot: () => { saves++; if (fail) return Promise.reject(new Error('disk')); return Promise.resolve(); } });
  await core.ready;
  const origError = console.error;
  console.error = () => {};
  try {
    await open(core).send({ type: 'room:join', code: 'DISK', user: user('u1') });
    await core.flushSnapshotsNow(true);
    fail = false;
    const before = saves;
    await core.flushSnapshotsNow(true);
    assert.equal(saves, before + 1);
  } finally {
    console.error = origError;
  }
  core.closeAll();
});

function api(store = new MemoryStateStore()) {
  const router = createApiRouter({ store, persistRooms: true, disableRateLimits: true, isNetlify: false });
  const call = async (method: string, url: string, body?: object, token?: string) => {
    const res = await router.handleRequest(new Request(`http://x${url}`, { method, body: body && JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {} }));
    return { status: res.status, json: (await res.json()) as any };
  };
  return { store, call };
}

test('a deleted account\'s token cannot touch a new account with the same username', async () => {
  const { store, call } = api();
  const reg = () => call('POST', '/api/accounts/register', { username: 'bobby', password: 'secret123', displayName: 'Bobby' });
  const old = (await reg()).json.token;
  assert.equal(await deleteAccountById(store, (await findAccountByUsername(store, 'bobby'))!.id), true);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await reg()).json.ok, true);
  assert.equal((await call('GET', '/api/accounts/me', undefined, old)).status, 404);
  assert.equal((await call('POST', '/api/accounts/update', { displayName: 'hijacked' }, old)).json.ok, false);
  assert.equal((await findAccountByUsername(store, 'bobby'))!.displayName, 'Bobby');
});

test('the g_ username prefix is reserved for Google accounts', async () => {
  const { call } = api();
  const res = await call('POST', '/api/accounts/register', { username: 'g_1234567', password: 'secret123', displayName: 'Squat' });
  assert.equal(res.status, 400);
});

test('social overview never exposes another player\'s private room code', async () => {
  const { call } = api();
  await call('POST', '/api/presence/heartbeat', { userId: 'usr_victim', displayName: 'V', status: 'in_lobby', roomCode: 'SECRET1' });
  const res = await call('GET', '/api/social/overview?userId=usr_attacker');
  assert.doesNotMatch(JSON.stringify(res.json), /SECRET1/);
});

test('a failed ELO write over HTTP stays pending instead of being marked applied', async () => {
  const mgr = new RealtimeRoomManager();
  let calls = 0;
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, roomManager: mgr, disableRateLimits: true, applyElo: async () => { calls++; throw new Error('hub down'); } });
  const ids = ['h1', 'h2', 'h3', 'h4'];
  for (const id of ids) mgr.createOrJoinRoom('ELOH', user(id));
  const t0 = Date.now();
  assert.ok(startPast(mgr, 'ELOH', 'h1', { now: t0, customRoles: { h1: 'werewolf', h2: 'villager', h3: 'villager', h4: 'villager' } }).ok);
  const m = mgr.getMatchState('ELOH')!;
  while (m.phase !== 'day_voting') mgr.tickRoom('ELOH', m.phaseEndsAt + 1);
  for (const id of ids.slice(1)) assert.ok(mgr.castVote('ELOH', id, 'h1', m.phaseStartedAt + 1).ok);
  const secret = mgr.getOrIssuePlayerSecret('ELOH', 'h2');
  const origError = console.error;
  console.error = () => {};
  try {
    const res = await router.handleRequest(new Request('http://x/api/rooms/ELOH/state?userId=h2', { headers: { 'x-room-player-secret': secret } }), { now: m.phaseEndsAt + 1 });
    assert.equal(res.status, 200);
  } finally {
    console.error = origError;
  }
  assert.equal(m.phase, 'game_over');
  assert.equal(calls, 1);
  assert.equal(m.eloApplied, false);
});

test('garbage GM seats and prototype role ids are rejected without throwing', () => {
  const gm = new GMRoomManager();
  assert.doesNotThrow(() => gm.syncFromHost('GMRM', 'h', { seats: [null, 1] as never }));
  const view = { kind: 'vote', lang: 'vi', round: 1, self: { id: 'a', roleId: 'constructor' }, players: [{ id: 'a', name: 'A', alive: true }] };
  assert.equal(sanitizeBotAiView(view), null);
});
