// Seeded protocol fuzz: hostile WS frames and HTTP requests must never throw, 5xx or break the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStateStore } from './stateStore.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { createApiRouter } from './apiRouter.ts';

let a = Number(process.env.FUZZ_SEED) || 12345;
const rnd = () => (a = (Math.imul(a, 48271) >>> 0) % 2147483647) / 2147483647;
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];

const CODE = 'FZZ1';
const IDS = ['u_a', 'u_b', 'u_c', 'u_evil', 'acc_victim', 'bot_1', '__proto__', 'constructor', 'toString', ''];
const WS_TYPES = ['ping', 'room:pose', 'room:voice_join', 'room:voice_leave', 'room:voice_signal', 'room:voice_ice', 'room:sfu', 'presence:identify', 'friend:invite', 'room:list', 'room:join', 'room:leave', 'room:kick', 'room:add_bot', 'room:fill_bots', 'room:config', 'room:start', 'room:restart', 'room:night_action', 'room:day_ready', 'room:advance_phase', 'room:set_lang', 'room:chat', 'room:prop', 'room:emote', 'room:vote', 'gm:subscribe_host', 'gm:subscribe_player', 'gm:unsubscribe', 'nope', '__proto__'];
const KEYS = ['code', 'user', 'userId', 'id', 'name', 'avatar', 'elo', 'pose', 'x', 'y', 'z', 'yaw', 'stance', 'message', 'text', 'event', 'emote', 'propType', 'targetPlayerId', 'targetId', 'secondTargetId', 'actionType', 'action', 'config', 'villageSize', 'timerConfig', 'nightActionSec', 'rolePool', 'mapBiome', 'ready', 'lang', 'playerSecret', 'authToken', 'hostSecret', 'playerToken', 'signal', 'to', 'toUserId', 'channel', 'op', 'sessionDescription', 'sdp', 'type', 'tracks', 'seats', 'seatId', 'createIfMissing', 'expectedStepIndex', 'avatarConfig', 'hat', 'status', 'deckMode', 'result', 'round', 'phase', 'playerCount', 'hostId'];
const SCALARS: readonly unknown[] = [null, true, 0, -1, 1e308, 4, '', CODE, 'vi', 'wolf_bite', 'confirm_done', 'join', 'publish', 'offer', 'seated', 'wave', 'tomato', 'x'.repeat(5000), '🐺'.repeat(200), '%E0%A4%A', '../..', ...IDS];

function junk(depth = 0): unknown {
  const r = rnd();
  if (depth > 2 || r < 0.6) return pick(SCALARS);
  if (r < 0.75) return Array.from({ length: Math.floor(rnd() * 4) }, () => junk(depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = Math.floor(rnd() * 8); i > 0; i--) o[pick(KEYS)] = junk(depth + 1);
  // an object whose String() / Number() conversion throws
  if (rnd() < 0.03) return { toString: 1, valueOf: 1 };
  return o;
}

function body(): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (let i = Math.floor(rnd() * 12); i > 0; i--) o[pick(KEYS)] = junk();
  if (rnd() < 0.6) o.code = CODE;
  if (rnd() < 0.5) o.user = { id: pick(IDS), name: pick(['A', junk() as string]) };
  return o;
}

test('fuzz: hostile WebSocket frames never throw and the room keeps working', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const open = () => {
    const sent: Array<Record<string, unknown>> = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => void (sock.readyState = 3) };
    return { sock, sent, h: core.onConnection(sock, '10.0.0.1') };
  };
  let conns = Array.from({ length: 4 }, open);
  for (let i = 0; i < 4; i++) await conns[i].h.onMessage(JSON.stringify({ type: 'room:join', code: CODE, user: { id: IDS[i], name: IDS[i] } }));
  let last = '';
  for (let i = 0; i < 6000; i++) {
    const n = Math.floor(rnd() * conns.length);
    let raw = rnd() < 0.03 ? pick(['', '{', '[]', 'null', '"x"', '{"type":{"toString":1,"valueOf":1}}', ' '.repeat(10)]) : JSON.stringify({ ...body(), type: pick(WS_TYPES) });
    if (rnd() < 0.05 && last) raw = last; // replay
    last = raw;
    try {
      await conns[n].h.onMessage(raw);
      if (i % 50 === 0) await core.tick(Date.now() + i * 1000);
      if (rnd() < 0.01) {
        await conns[n].h.onClose();
        conns[n] = open();
      }
    } catch (e) {
      assert.fail(`frame ${i} threw: ${(e as Error).stack}\n${raw.slice(0, 600)}`);
    }
    if (conns[n].sock.readyState !== WS_OPEN) conns[n] = open();
  }
  await core.flushSnapshotsNow();
  const probe = open();
  await probe.h.onMessage(JSON.stringify({ type: 'room:join', code: 'ALIVE', user: { id: 'u_probe', name: 'P' } }));
  assert.ok(probe.sent.some((m) => m.type === 'room:joined'));
  core.closeAll();
});

test('fuzz: hostile HTTP requests never throw or return 5xx', async () => {
  const router = createApiRouter({ store: new MemoryStateStore(), persistRooms: true, disableRateLimits: true, isNetlify: false });
  const paths = ['/api/health', '/api/accounts/list', '/api/accounts/me', '/api/accounts/register', '/api/accounts/login', '/api/accounts/google', '/api/accounts/update', '/api/social/overview', '/api/social/search', '/api/social/friends/request', '/api/social/friends/respond', '/api/social/friends/remove', '/api/presence/heartbeat', '/api/presence', '/api/matches/history', '/api/matches/record', '/api/gm-rooms', '/api/rooms', `/api/rooms/${CODE}/join`, `/api/rooms/${CODE}/state`, `/api/rooms/${CODE}/action`, `/api/gm-rooms/${CODE}/sync`, `/api/gm-rooms/${CODE}/join`, `/api/gm-rooms/${CODE}/leave`, `/api/gm-rooms/${CODE}/host`, `/api/gm-rooms/${CODE}/player`, `/api/gm-rooms/${CODE}/action`, `/api/gm-rooms/${CODE}/exists`, '/api/rooms/%E0%A4%A/state', '/api/gm-rooms/%/sync', '/api/admin/login', '/api/admin/ai', '/api/ai/solo', '/api/ai/status', '/api/__proto__'];
  const actions = ['leave', 'pose', 'kick', 'add_bot', 'fill_bots', 'config', 'start', 'restart', 'chat', 'prop', 'emote', 'vote', 'day_ready', 'night_action', 'advance_phase', 'set_lang', 'nope'];
  const secrets: Record<string, string> = {};
  for (const id of IDS.slice(0, 3)) {
    const res = await router.handleRequest(new Request(`http://x/api/rooms/${CODE}/join`, { method: 'POST', body: JSON.stringify({ user: { id, name: id } }) }));
    secrets[id] = ((await res.json()) as { playerSecret: string }).playerSecret;
  }
  for (let i = 0; i < 4000; i++) {
    const path = pick(paths);
    const method = pick(['GET', 'POST', 'POST', 'POST', 'DELETE', 'OPTIONS']);
    const b = body();
    if (path.endsWith('/action') && rnd() < 0.8) {
      b.action = pick(actions);
      b.userId = pick(IDS.slice(0, 3));
      b.playerSecret = secrets[b.userId as string];
    }
    const query = rnd() < 0.5 ? `?userId=${encodeURIComponent(pick(IDS))}&q=${encodeURIComponent(String(pick(SCALARS)).slice(0, 80))}&since=${pick(['x', '-1', '1e999'])}` : '';
    const text = method === 'POST' ? (rnd() < 0.05 ? pick(['{', 'null', '[]', '"x"', '1']) : JSON.stringify(b)) : undefined;
    const headers: Record<string, string> = rnd() < 0.3 ? { authorization: `Bearer ${pick(['x', 'a.b.c', '....'])}`, 'x-gm-host-secret': 'zz', 'x-room-player-secret': 'zz' } : {};
    let res: Response;
    try {
      res = await router.handleRequest(new Request(`http://x${path}${query}`, { method, body: text, headers }), { clientIp: '10.0.0.2' });
    } catch (e) {
      assert.fail(`request ${i} ${method} ${path} threw: ${(e as Error).stack}\n${text?.slice(0, 600)}`);
    }
    if (res.status >= 500 && res.status !== 503) assert.fail(`request ${i} ${method} ${path}${query} -> ${res.status} ${await res.text()}\n${text?.slice(0, 600)}`);
  }
});
