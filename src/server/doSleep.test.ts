// The real Durable Object classes (worker/index.ts) over an in-memory disk: a room that sleeps or dies suddenly
// between any two events keeps every ballot and line and is rated once. Also: rows are not written for nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createSqliteStorage } from './testSqliteStorage.ts';

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'cloudflare:workers'
      ? { url: 'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}', shortCircuit: true }
      : next(specifier, context),
});
(globalThis as any).WebSocketRequestResponsePair = class {};

const CODE = 'ONL-SLEEP';
const T0 = 1_800_000_000_000;

/** What survives an instance: the tables, the keys and the alarm. */
function disk() {
  const { storage } = createSqliteStorage() as any;
  const { put, delete: del } = storage;
  const d = {
    alarm: null as number | null,
    /** setAlarm calls that only pushed a standing alarm back: a row each, for nothing. */
    pushedBack: 0,
    /** setAlarm calls for a time already gone: the object would wake again and again. */
    past: 0,
    storage: Object.assign(storage, {
      put: async (a: any, b?: unknown) => { for (const [k, v] of typeof a === 'string' ? [[a, b]] : Object.entries(a)) await put(k, v); },
      delete: async (a: string | string[]) => { for (const k of [a].flat()) await del(k); return true; },
      deleteAll: async () => assert.fail('the room is still in use'),
      getAlarm: async () => d.alarm,
      setAlarm: async (at: number) => { if (at < Date.now()) d.past++; if (d.alarm !== null && at > d.alarm) d.pushedBack++; d.alarm = at; },
      deleteAlarm: async () => { d.alarm = null; },
    }),
  };
  return d;
}

function socket(ip: string) {
  let attachment: unknown = { clientIp: ip };
  const got: any[] = [];
  return {
    got,
    /** When the last auto-answered ping came: all a sleeping room knows of a quiet phone. */
    pingAt: 0,
    readyState: 1,
    send: (raw: string) => void got.push(JSON.parse(raw)),
    closes: 0,
    close() { this.closes++; this.readyState = 2; },
    serializeAttachment: (a: unknown) => void (attachment = structuredClone(a)),
    deserializeAttachment: () => structuredClone(attachment),
  };
}

const settle = async (waits: Promise<unknown>[]) => {
  while (waits.length) await Promise.allSettled(waits.splice(0));
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

async function boot(Class: any, d: ReturnType<typeof disk>, env: object, sockets: ReturnType<typeof socket>[] = []) {
  const waits: Promise<unknown>[] = [];
  let ready: Promise<unknown> = Promise.resolve();
  const ctx = {
    storage: d.storage,
    id: { toString: () => CODE },
    getWebSockets: () => sockets.filter((s) => s.readyState !== 3),
    getWebSocketAutoResponseTimestamp: (ws: { pingAt?: number }) => (ws.pingAt ? new Date(ws.pingAt) : null),
    setWebSocketAutoResponse() {},
    blockConcurrencyWhile: (fn: () => Promise<unknown>) => (ready = fn()),
    waitUntil: (p: Promise<unknown>) => void waits.push(p),
  };
  const object = new Class(ctx, env);
  await ready;
  return { object, waits };
}

test('a room that sleeps or dies at any moment keeps ballots, chat and the one rating', { timeout: 60_000 }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  // A computed name keeps the Cloudflare types of the worker out of the app's type check.
  const { GameHub, GameRoom } = await import(String(new URL('../../worker/index.ts', import.meta.url)));
  const names = ['anna', 'binh', 'chi_', 'dung'];
  let hub: any;
  let room: any;
  const env = {
    SESSION_SECRET: 's'.repeat(32),
    HUB: { idFromName: (n: string) => n, get: () => hub.object },
    ROOM: { idFromName: (n: string) => n, get: () => room.object },
  };
  hub = await boot(GameHub, disk(), env);

  const call = async (path: string, body?: object, token?: string) =>
    (await hub.object.fetch(new Request(`http://x${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    }))).json();
  const people: Array<{ id: string; token: string; secret?: string }> = [];
  for (const n of names) {
    const r = await call('/api/accounts/register', { username: n, password: 'secret-pw-123', displayName: n });
    assert.ok(r.account, JSON.stringify(r));
    people.push({ id: r.account.id, token: r.token });
  }

  const d = disk();
  let sockets: ReturnType<typeof socket>[] = [];
  const send = async (seat: number, msg: object) => {
    await room.object.webSocketMessage(sockets[seat], JSON.stringify({ code: CODE, ...msg }));
    await settle(room.waits);
  };
  const join = async () => {
    for (const [i, p] of people.entries()) {
      await send(i, { type: 'room:join', user: { id: p.id, name: names[i] }, authToken: p.token, playerSecret: p.secret, villageSize: 4 });
      const joined = sockets[i].got.find((m) => m.type === 'room:joined');
      assert.ok(joined, JSON.stringify(sockets[i].got.filter((m) => m.type === 'error')));
      p.secret = joined.playerSecret ?? p.secret;
    }
  };
  const connect = async () => {
    sockets = people.map((_, i) => socket(`10.0.0.${i + 1}`));
    room = await boot(GameRoom, d, env, sockets);
    await room.object.fetch(new Request(`http://x/api/rooms/${CODE}/state`)); // names the room, as the upgrade does
  };

  let cuts = 0;
  /** Every other time the object only sleeps (sockets stay); otherwise it dies and everybody connects again. */
  const cut = async () => {
    if (cuts++ % 2 === 0) room = await boot(GameRoom, d, env, sockets);
    else {
      for (const s of sockets) s.readyState = 3;
      await connect();
      await join();
    }
  };
  /** Lets the time pass, firing the alarm as Cloudflare would. */
  const pass = async (ms: number) => {
    const until = Date.now() + ms;
    while (d.alarm !== null && d.alarm <= until) {
      t.mock.timers.tick(Math.max(0, d.alarm - Date.now()));
      d.alarm = null;
      await room.object.alarm();
      await settle(room.waits);
    }
    t.mock.timers.tick(Math.max(0, until - Date.now()));
  };
  const match = () => room.object.core.roomManager.getMatchState(CODE);
  const lines = () => room.object.core.roomManager.getRoom(CODE).chatMessages.map((m: any) => m.text);

  await connect();
  await join();
  await send(0, { type: 'room:start' });
  assert.ok(match(), JSON.stringify(sockets[0].got.filter((m) => m.type === 'error')));
  await cut();
  const wolf = people.find((p) => match().players.find((x: any) => x.id === p.id).roleId === 'werewolf')!.id;

  const said: string[] = [];
  const voted = new Set<number>();
  for (let step = 0; step < 300 && match().phase !== 'game_over'; step++) {
    const { phase, round, gate } = match();
    const alive: string[] = match().players.filter((p: any) => p.isAlive).map((p: any) => p.id);
    const seats = people.map((p, i) => ({ ...p, i })).filter((p) => alive.includes(p.id));
    if (!gate && phase === 'day_discussion' && !said.some((l) => l.startsWith(`ngày ${round} `))) {
      for (const [n, p] of seats.slice(0, 2).entries()) {
        const text = `ngày ${round} dòng ${n}`;
        // The second line lands while an alarm due sooner than its write is standing.
        if (n) d.alarm = Math.min(d.alarm ?? Infinity, Date.now() + 1000);
        await send(p.i, { type: 'room:chat', message: { id: `${p.id}-${round}`, text } });
        said.push(text);
        await pass(3500); // a line is written a moment later, together with whatever else was said
        await cut();
        assert.deepEqual(said.filter((l) => !lines().includes(l)), [], 'chat lost');
      }
    }
    if (!gate && phase === 'day_voting' && !voted.has(round)) {
      voted.add(round);
      const cast: string[] = [];
      // The last ballot closes the vote, so it is checked through the result instead.
      for (const p of seats) {
        const targetId = round === 1 ? '__CAMPFIRE_ABSTAIN__' : p.id === wolf ? alive.find((id) => id !== wolf)! : wolf;
        await send(p.i, { type: 'room:vote', voterId: p.id, targetId });
        cast.push(`${p.id}>${targetId}`);
        await cut();
        if (match().phase !== 'day_voting') break;
        const held = match().dayVotes.map((v: any) => `${v.voterId}>${v.targetId}`);
        assert.deepEqual(cast.filter((v) => !held.includes(v)), [], 'ballot lost');
      }
    }
    await pass(Math.max(1000, (d.alarm ?? Date.now()) - Date.now()));
    if (step % 3 === 0) await cut();
  }
  assert.equal(match().phase, 'game_over', `stuck in ${match().phase} r${match().round}`);
  assert.ok(said.length > 0 && voted.size > 0 && cuts > 8, 'the test never reached a day');
  await pass(60_000);
  await cut();
  await pass(600_000);
  for (const p of people) {
    const { records } = await call(`/api/matches/history?userId=${p.id}`, undefined, p.token);
    assert.equal(records.length, 1, 'the match is written exactly once');
  }
  for (const p of people) {
    const { account } = await call('/api/accounts/me', undefined, p.token);
    assert.equal(account.matchesPlayed, 1);
    assert.notEqual(account.elo, 1500);
  }
  assert.equal(d.pushedBack, 0, 'an alarm that already stands earlier is not written again');
});

test('an alarm that threw does not leave the room stuck behind its old time', { timeout: 30_000 }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  t.mock.method(console, 'error', () => {});
  const { GameHub, GameRoom } = await import(String(new URL('../../worker/index.ts', import.meta.url)));
  let hub: any;
  const env = { SESSION_SECRET: 's'.repeat(32), HUB: { idFromName: (n: string) => n, get: () => hub.object } };
  hub = await boot(GameHub, disk(), env);
  const d = disk();
  const sockets = [socket('10.0.0.1')];
  const room = await boot(GameRoom, d, env, sockets);
  await room.object.fetch(new Request(`http://x/api/rooms/${CODE}/state`));
  const send = async (msg: object) => {
    await room.object.webSocketMessage(sockets[0], JSON.stringify({ code: CODE, ...msg }));
    await settle(room.waits);
  };
  await send({ type: 'room:join', user: { id: 'usr_an', name: 'an' }, villageSize: 4 });
  await send({ type: 'room:fill_bots' });
  await send({ type: 'room:start' });
  const due = d.alarm!;
  assert.ok(due > T0, JSON.stringify(sockets[0].got.filter((m) => m.type === 'error')));

  // The wake fails once; until Cloudflare retries, getAlarm() still answers the time that has passed.
  t.mock.timers.tick(due - Date.now());
  const tick = t.mock.method(room.object.core, 'tick', async () => { throw new Error('boom'); });
  await assert.rejects(room.object.alarm(), /boom/);
  tick.mock.restore();
  assert.equal(d.alarm, due);

  // A room rebuilt around an alarm that is due leaves it to fire.
  for (const late of [1000, 60_000]) {
    t.mock.timers.setTime(due + late);
    await boot(GameRoom, d, env, sockets);
    assert.equal(d.alarm, due, `rebuilt ${late} ms late`);
  }

  const { gate, round } = room.object.core.roomManager.getMatchState(CODE);
  assert.ok(gate, 'the match opens on a gate to press');
  await send({ type: 'room:gate_ready', gate: gate.kind, round });
  assert.ok(d.alarm! >= Date.now(), `a tap set no new alarm: still ${Date.now() - d.alarm!} ms in the past`);
});

/** A room DO wired to a real Hub, whose directory calls the test can fail or hold back. */
async function listedRoom(t: any, plan: { fail?: Record<string, number>; hold?: string } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: T0 });
  t.mock.method(console, 'error', () => {});
  const { GameHub, GameRoom } = await import(String(new URL('../../worker/index.ts', import.meta.url)));
  let hub: any;
  const calls: string[] = [];
  let release = () => {};
  const stub = () =>
    new Proxy({}, {
      get: (_t, name: string) => async (...args: unknown[]) => {
        if (/OpenRoom/.test(name)) {
          calls.push(name);
          if (plan.hold === name) {
            plan.hold = undefined;
            await new Promise<void>((r) => (release = r));
          }
          if (plan.fail?.[name]) {
            plan.fail[name]--;
            throw new Error('rpc lost');
          }
        }
        return hub.object[name](...args);
      },
    });
  const env = { SESSION_SECRET: 's'.repeat(32), HUB: { idFromName: (n: string) => n, get: stub } };
  hub = await boot(GameHub, disk(), env);
  const sockets = [socket('10.0.0.1')];
  const room = await boot(GameRoom, disk(), env, sockets);
  await room.object.fetch(new Request(`http://x/api/rooms/${CODE}/state`));
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const send = async (msg: object) => {
    await room.object.webSocketMessage(sockets[0], JSON.stringify({ code: CODE, userId: 'usr_an', ...msg }));
    await flush();
  };
  const pass = async (ms: number) => {
    for (let at = 0; at < ms; at += 500) { t.mock.timers.tick(500); await flush(); }
  };
  const listed = async () =>
    (await (await hub.object.fetch(new Request('http://x/api/rooms'))).json()).rooms.some((r: any) => r.code === CODE);
  const setPrivate = (isPrivate: boolean) => send({ type: 'room:config', requesterId: 'usr_an', config: { isPrivate } });
  await send({ type: 'room:join', user: { id: 'usr_an', name: 'an' }, villageSize: 4 });
  return { plan, calls, send, pass, listed, setPrivate, release: async () => { release(); await flush(); } };
}

test('a public report that fails once is sent again', { timeout: 30_000 }, async (t) => {
  const r = await listedRoom(t);
  await r.setPrivate(true);
  assert.equal(await r.listed(), false);
  r.plan.fail = { upsertOpenRoom: 1 };
  await r.setPrivate(false);
  await r.pass(5000);
  assert.equal(await r.listed(), true, 'the room is public and not on the list');
});

test('a removal that fails once is sent again: a private room does not stay listed', { timeout: 30_000 }, async (t) => {
  const r = await listedRoom(t);
  assert.equal(await r.listed(), true);
  r.plan.fail = { removeOpenRoom: 1 };
  await r.setPrivate(true);
  await r.pass(5000);
  assert.equal(await r.listed(), false, 'a private room is still on the list');
});

test('a removal that arrives late does not take off the room made public after it', { timeout: 30_000 }, async (t) => {
  const r = await listedRoom(t);
  r.plan.hold = 'removeOpenRoom';
  await r.setPrivate(true);
  await r.setPrivate(false);
  await r.release();
  assert.equal(await r.listed(), true, 'the older removal won');
});

test('a Hub that stays unreachable is tried a few times only, and again at the next change', { timeout: 30_000 }, async (t) => {
  const r = await listedRoom(t);
  await r.setPrivate(true);
  r.plan.fail = { upsertOpenRoom: 99 };
  r.calls.length = 0;
  await r.setPrivate(false);
  await r.pass(120_000);
  assert.equal(r.calls.length, 4, r.calls.join());
  r.plan.fail = {};
  await r.send({ type: 'room:add_bot', requesterId: 'usr_an' });
  assert.equal(await r.listed(), true);
});

test('a private room asks for its removal once, however often its state goes out', { timeout: 30_000 }, async (t) => {
  const r = await listedRoom(t);
  await r.setPrivate(true);
  for (let i = 0; i < 3; i++) await r.send({ type: 'room:add_bot', requesterId: 'usr_an' });
  assert.equal(r.calls.filter((c) => c === 'removeOpenRoom').length, 1, r.calls.join());
});

const BEAT = 8000;

/** A running match of two people and two bots, their links pinging until the test says otherwise. */
async function beatingTable(t: any, beats: Array<number | undefined>, lobby?: (io: { sockets: ReturnType<typeof socket>[]; wait: (ms: number) => void }) => void, seedStart = 1) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: T0 });
  let seed = seedStart;
  t.mock.method(Math, 'random', () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const { GameHub, GameRoom } = await import(String(new URL('../../worker/index.ts', import.meta.url)));
  let hub: any;
  const env = { SESSION_SECRET: 's'.repeat(32), HUB: { idFromName: (n: string) => n, get: () => hub.object } };
  hub = await boot(GameHub, disk(), env);
  const d = disk();
  const sockets = beats.map((_, i) => socket(`10.0.0.${i + 1}`));
  let room = await boot(GameRoom, d, env, sockets);
  await room.object.fetch(new Request(`http://x/api/rooms/${CODE}/state`));
  const ids = beats.map((_, i) => `usr_${['an', 'binh', 'chi', 'dung'][i]}`);
  const secrets: string[] = [];
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const send = async (i: number, msg: object) => {
    await room.object.webSocketMessage(sockets[i], JSON.stringify({ code: CODE, userId: ids[i], requesterId: ids[i], ...msg }));
    await flush();
  };
  const join = async (i: number, extra: object = {}) => {
    await send(i, { type: 'room:join', user: { id: ids[i], name: ['An', 'Binh', 'Chi', 'Dung'][i] }, villageSize: 4, playerSecret: secrets[i], beatMs: beats[i], tab: `t${i}`, sock: 1, ...extra });
    secrets[i] = sockets[i].got.find((m) => m.type === 'room:joined')?.playerSecret ?? secrets[i];
  };
  for (let i = 0; i < beats.length; i++) await join(i);
  lobby?.({ sockets, wait: (ms) => t.mock.timers.tick(ms) });
  await send(0, { type: 'room:fill_bots' });
  await send(0, { type: 'room:start' });
  const quiet = new Set<number>();
  let alarms = 0;
  /** `hibernates`: the object is built again after every wake, as an idle room is. */
  const pass = async (ms: number, hibernates = false) => {
    for (let at = 0; at < ms; at += 1000) {
      t.mock.timers.tick(1000);
      if ((Date.now() - T0) % BEAT === 0) for (const [i, s] of sockets.entries()) if (!quiet.has(i) && s.readyState === 1) s.pingAt = Date.now();
      if (d.alarm !== null && d.alarm <= Date.now()) {
        d.alarm = null;
        alarms++;
        await room.object.alarm();
        await flush();
        if (hibernates) await sleep();
      }
    }
  };
  const seat = (i: number) => room.object.core.roomManager.getRoom(CODE).participants.find((p: any) => p.id === ids[i]);
  const match = () => room.object.core.roomManager.getMatchState(CODE);
  /** Goes silent without closing; answers when it last pinged. */
  const lose = (i: number) => (quiet.add(i), sockets[i].pingAt);
  /** The object hibernates and is built again around the same sockets. */
  const sleep = async () => void (room = await boot(GameRoom, d, env, sockets));
  const back = async (i: number) => {
    quiet.delete(i);
    sockets[i] = socket(`10.0.1.${i}`);
    await sleep(); // the rebuilt object is how the harness hands it a new socket
    await join(i);
  };
  assert.ok(match(), JSON.stringify(sockets[0].got.filter((m) => m.type === 'error')));
  const http = async (i: number, tab = `t${i}`, sock = 1) => {
    const res = await room.object.fetch(new Request(`http://x/api/rooms/${CODE}/join`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: { id: ids[i], name: ['An', 'Binh'][i] }, playerSecret: secrets[i], tab, sock }),
    }));
    assert.equal(res.status, 200, await res.text());
    await flush();
  };
  const poll = async (i: number) => {
    const res = await room.object.fetch(new Request(`http://x/api/rooms/${CODE}/state?userId=${ids[i]}`, { headers: { 'x-room-player-secret': secrets[i] } }));
    assert.equal(res.status, 200);
    const body = await res.json();
    await flush();
    return body;
  };
  const until = async (there: () => boolean) => {
    for (let i = 0; i < 300 && !there(); i++) await pass(1000);
    assert.ok(there(), `never got there: ${match().phase}`);
  };
  return { ids, sockets, pass, until, seat, match, lose, sleep, back, join, send, http, poll, d, alarms: () => alarms };
}

test('a phone that drops off the network without closing is named at 15 s and covered at 60 s', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  await r.pass(40_000);
  const last = r.lose(1);
  await r.sleep(); // nothing in memory: the last ping and the promised beat have to survive
  await r.pass(last + 15_000 - Date.now());
  assert.equal(r.seat(1).connected, true, 'no sooner than 15 s after its last sign of life');
  await r.pass(last + BEAT + 17_000 - Date.now());
  assert.equal(r.seat(1).connected, false, 'still counted as here');
  assert.equal(r.seat(1).disconnectedAt, last + BEAT, 'timed from the last beat it could have sent');
  assert.equal(r.sockets[1].readyState, 2, 'closed, so a phone that wakes comes back through a new one');
  assert.equal(r.match().standIn?.[r.ids[1]], undefined);
  await r.pass(last + BEAT + 62_000 - Date.now());
  assert.equal(r.match().standIn?.[r.ids[1]], 'away', 'no bot took the seat');
  await r.back(1);
  assert.equal(r.seat(1).connected, true);
  assert.equal(r.match().standIn?.[r.ids[1]], undefined, 'the seat is theirs again');
  await r.pass(120_000);
  assert.equal(r.seat(0).connected, true, 'a link that keeps beating is never dropped');
  assert.equal(r.seat(1).connected, true);
});

test('a page from before the beat is not dropped for keeping quiet', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, undefined]);
  await r.pass(40_000);
  r.lose(1);
  await r.pass(200_000);
  assert.equal(r.seat(1).connected, true);
  assert.equal(r.sockets[1].readyState, 1);
});

test('a phone lost during the night is not heard of by the others before morning', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  for (let i = 0; i < 90 && !(r.match().phase === 'night' && !r.match().gate); i++) await r.pass(1000);
  assert.ok(r.match().phase === 'night' && !r.match().gate, r.match().phase);
  await r.pass(BEAT);
  const last = r.lose(1);
  const heard = r.sockets[0].got.length;
  await r.pass(last + BEAT + 17_000 - Date.now());
  assert.equal(r.seat(1).connected, false);
  assert.equal(r.match().phase, 'night', 'the night ended too soon for this to prove anything');
  const told = r.sockets[0].got.slice(heard).filter((m) => JSON.stringify(m).includes('"connected":false') || m.view?.outs?.[r.ids[1]]);
  assert.deepEqual(told, []);
});

for (const after of ['closing', 'gone'] as const) {
  test(`ten minutes after a lost phone whose socket is ${after}`, { timeout: 60_000 }, async (t) => {
    const r = await beatingTable(t, [BEAT, BEAT]);
    await r.pass(40_000);
    const last = r.lose(1);
    await r.pass(last + BEAT + 17_000 - Date.now(), true);
    assert.equal(r.seat(1).connected, false);
    if (after === 'gone') r.sockets[1].readyState = 3; // the close was answered after all
    const before = r.alarms();
    const closes = r.sockets[1].closes;
    await r.pass(600_000, true);
    assert.equal(r.sockets[1].closes, closes, 'a woken room took the dropped socket up again, to drop it again');
    assert.ok(!r.seat(1) || r.seat(1).connected === false, 'a socket that was dropped came back to life');
    assert.equal(r.d.past, 0, 'an alarm set in the past');
    // A sleeping table with one person left: a watch every 15 s or so, and the match's own clocks.
    assert.ok(r.alarms() - before < 90, `${r.alarms() - before} wakes`);
    console.log(`# wakes in 10 min: ${r.alarms() - before}`);
  });
}

test('a long wait in the lobby drops nobody when the match starts', { timeout: 30_000 }, async (t) => {
  // The second phone last pinged when it sat down: a frozen tab, say, or a ping the object never learnt of.
  const r = await beatingTable(t, [BEAT, BEAT], ({ sockets, wait }) => {
    sockets[1].pingAt = Date.now();
    wait(600_000);
    sockets[0].pingAt = Date.now();
  });
  r.lose(1);
  const start = Date.now();
  await r.sleep();
  await r.pass(14_000);
  assert.equal(r.seat(1).connected, true, 'silence is counted from the start of the match at the earliest');
  await r.pass(start + 25_000 - Date.now());
  assert.equal(r.seat(1).connected, false);
  assert.ok(r.seat(1).disconnectedAt >= start);
});

test('a seat that never pinged is not dropped', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT], () => {});
  r.lose(1); // before the first beat: nothing says this link is dead
  await r.pass(200_000);
  assert.equal(r.seat(1).connected, true);
});

test('a night press does not move the moment a lost phone is named', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  for (let i = 0; i < 90 && !(r.match().phase === 'night' && !r.match().gate); i++) await r.pass(1000);
  await r.pass(BEAT * 2 - ((Date.now() - T0) % BEAT)); // just after a beat
  r.lose(0);
  const last = r.lose(1);
  await r.pass(BEAT + 2000);
  // Seat 0 presses something after its last beat; seat 1 only ever pinged.
  await r.send(0, { type: 'room:night_action', action: { actionType: 'confirm_done' } });
  await r.pass(last + BEAT + 17_000 - Date.now());
  assert.deepEqual([r.seat(0).connected, r.seat(1).connected], [false, false]);
  assert.equal(r.seat(0).disconnectedAt, r.seat(1).disconnectedAt);
});

test('a phone that moved to HTTP is not marked lost by the socket it left hanging', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  await r.pass(40_000);
  const last = r.lose(1);
  await r.http(1);
  for (let i = 0; i < 40; i++) {
    await r.pass(1000);
    assert.equal(r.seat(1).connected, true, `${Date.now() - last} ms after its last ping`);
  }
  await r.sleep(); // the old socket is not the seat's any more: the next poll is what says the page is here
  await r.poll(1);
  await r.pass(40_000);
  assert.equal(r.seat(1).connected, true);
});

test('a page that says it is hidden is not dropped in 10 min of day and night, nor the instant it returns', { timeout: 60_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  await r.pass(40_000);
  await r.send(1, { type: 'ping', beatMs: 0 });
  const hidAt = r.lose(1);
  await r.sleep();
  for (let i = 0; i < 60; i++) {
    await r.pass(10_000, i % 6 === 0);
    assert.equal(r.seat(1).connected, true, `dropped after ${Date.now() - hidAt} ms while hidden (${r.match().phase})`);
    assert.equal(r.match().standIn?.[r.ids[1]], undefined, 'a bot took a hidden seat');
  }
  // Back: its last auto-ping is 10 min old, so it must not be dropped before it has time to ping again.
  const back = Date.now();
  await r.send(1, { type: 'ping', beatMs: BEAT });
  await r.sleep();
  await r.pass(14_000);
  assert.equal(r.seat(1).connected, true, 'dropped right after coming back, on an old ping');
  await r.pass(back + BEAT + 17_000 - Date.now());
  assert.equal(r.seat(1).connected, false);
  assert.equal(r.seat(1).disconnectedAt, back + BEAT);
});

test('two shown phones go silent at night, one with a night role and one without: morning treats them alike', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT, BEAT, BEAT], undefined, 2);
  await r.until(() => r.match().phase === 'night' && !r.match().gate);
  const awake = new Set<string>(r.match().nightSchedule.map((s: any) => s.roleId));
  const roleOf = (i: number) => r.match().players.find((x: any) => x.id === r.ids[i]).roleId;
  const sleepers = [0, 1, 2, 3];
  const nightSeat = sleepers.find((i) => awake.has(roleOf(i)))!;
  const daySeat = sleepers.find((i) => !awake.has(roleOf(i)))!;
  const watchers = sleepers.filter((i) => i !== nightSeat && i !== daySeat);
  await r.pass(BEAT);
  const last0 = r.lose(nightSeat);
  const last1 = r.lose(daySeat);
  assert.equal(last0, last1);
  await r.until(() => r.match().phase !== 'night');
  const dawn = r.match().dayStartedAt;
  assert.deepEqual([r.seat(nightSeat).connected, r.seat(daySeat).connected], [false, false]);
  assert.equal(r.seat(nightSeat).disconnectedAt, r.seat(daySeat).disconnectedAt);
  /** Every notice that socket has been sent, once each, with its time. */
  const noticesFor = (i: number) => [...new Map(r.sockets[i].got
    .flatMap((m) => (m.message?.id ? [m.message] : (m.room?.chatMessages ?? [])))
    .filter((c) => c.isNotice)
    .map((c) => [c.id, `${c.timestamp} ${c.text}`])).values()];
  assert.equal(r.match().shownOut, undefined, 'named before the morning grace ran out');
  await r.pass(dawn + 16_000 - Date.now());
  // One kind of mark for both ('away' once a bot has covered them), in the same broadcast.
  const shown = r.match().shownOut ?? {};
  assert.deepEqual(Object.keys(shown).sort(), [r.ids[nightSeat], r.ids[daySeat]].sort());
  assert.equal(shown[r.ids[nightSeat]], shown[r.ids[daySeat]]);
  assert.deepEqual(noticesFor(watchers[0]), noticesFor(watchers[1]));
  assert.equal(noticesFor(watchers[0]).length, 2, JSON.stringify(noticesFor(watchers[0])));
  assert.equal(new Set(noticesFor(watchers[0]).map((n) => n.split(' ')[0])).size, 1, 'not said at the same moment');
});

for (const [label, dropIdx, returnAt] of [
  ['host drops at night, returns at dawn+5s', 0, 5000],
  ['host drops at night, stays away', 0, null],
  ['guest drops at night, returns at dawn+5s', 1, 5000],
] as const) {
  test(`from dawn to dawn+14s: ${label}`, { timeout: 30_000 }, async (t) => {
    const r = await beatingTable(t, [BEAT, BEAT, BEAT], undefined, 2);
    await r.until(() => r.match().phase === 'night' && !r.match().gate);
    await r.pass(BEAT);
    r.lose(dropIdx);
    await r.pass(BEAT + 16_000);
    assert.equal(r.seat(dropIdx).connected, false);
    await r.until(() => r.match().phase !== 'night');
    const dawn = r.match().dayStartedAt;
    const watcher = 2;
    const startIdx = r.sockets[watcher].got.length;
    const frames = () => r.sockets[watcher].got.slice(startIdx);
    const states = () => frames().filter((m) => m.type === 'room:state' && m.room);
    const hostChanges = () => frames().filter((m) => m.type === 'room:host_changed');

    await r.pass(dawn + 5000 - Date.now());
    if (returnAt !== null) await r.back(dropIdx);
    await r.pass(dawn + 14_000 - Date.now());

    // Through dawn+14s, the staying player sees nobody offline, no disconnectedAt, no host transfer, no out notice, no outs mark.
    const leakedState = states().find((m) =>
      m.room.hostId !== r.ids[0] ||
      m.room.participants.some((p: any) => p.connected === false || p.disconnectedAt !== undefined)
    );
    assert.equal(leakedState, undefined, `room:state leaked night drop before dawn+15s: ${JSON.stringify(leakedState?.room)}`);
    assert.equal(hostChanges().length, 0, 'host crown moved before dawn+15s');
    assert.equal(frames().filter((m) => m.type === 'room:chat' && m.message?.isNotice).length, 0, 'notice sent before dawn+15s');
    assert.equal(r.match().shownOut, undefined, 'shownOut set before dawn+15s');

    // Past dawn+15s: a returning player triggers nothing; an absent one triggers re-broadcast (and host transfer if host) with no other action.
    await r.pass(dawn + 16_000 - Date.now());
    if (returnAt !== null) {
      assert.equal(hostChanges().length, 0);
      assert.equal(r.match().shownOut, undefined);
      return;
    }
    const last = states().at(-1)?.room;
    assert.equal(last?.participants.find((p: any) => p.id === r.ids[dropIdx])?.connected, false, 'room was not re-broadcast at dawn+15s');
    assert.notEqual(last?.hostId, r.ids[0], 'host crown did not move at dawn+15s');
    assert.ok(hostChanges().length >= 1, 'missing room:host_changed at dawn+15s');
    assert.ok(r.match().shownOut?.[r.ids[dropIdx]], 'missing shownOut at dawn+15s');
  });
}

/** A night in which one person without a night role drops (or not), up to the first frame of the morning. */
async function nightDrop(st: any, humans: number, drop: boolean, covered = false) {
  const r = await beatingTable(st, Array(humans).fill(BEAT), undefined, 2);
  await r.until(() => r.match().phase === 'night' && !r.match().gate);
  delete r.match().idle; // nobody here presses the start gate by hand, and real players do
  const awake = new Set<string>(r.match().nightSchedule.map((s: any) => s.roleId));
  const roles = r.ids.map((id) => r.match().players.find((x: any) => x.id === id).roleId);
  const gone = roles.findIndex((role) => !awake.has(role));
  assert.ok(gone >= 0, `the seed deals nobody without a night role: ${roles}`);
  const watcher = gone === 0 ? 1 : 0;
  await r.pass(BEAT);
  if (drop) r.lose(gone);
  const from = r.sockets[watcher].got.length;
  if (drop && covered) {
    await r.pass(BEAT + 17_000);
    r.seat(gone).disconnectedAt -= 60_000; // as after a long night: a bot holds the seat before morning
  }
  await r.until(() => r.match().phase !== 'night');
  const dawn = r.match().dayStartedAt;
  assert.ok(r.match().players.find((x: any) => x.id === r.ids[gone]).isAlive, 'the one who drops lives: else nothing counts them');
  if (drop) assert.equal(r.seat(gone).connected, false);
  if (covered) assert.equal(r.match().standIn?.[r.ids[gone]], drop ? 'away' : undefined);
  const at = (ms: number) => r.pass(dawn + ms - Date.now());
  const ready = (i: number) => r.send(i, { type: 'room:gate_ready', gate: 'talk', round: r.match().round });
  return { r, gone, watcher, from, dawn, at, ready };
}

/** Every frame but the clock and the version. Bot table talk is chance. */
const plainFrames = (frames: any[]) => [...new Set(frames
  .filter((m) => m.type !== 'presence:update' && !m.message?.senderId?.startsWith('bot_') && m.view?.phase !== 'night')
  // room snapshots from before the dawn lines are the night's
  .filter((m) => !(m.type === 'room:state' && !m.room?.chatMessages?.some((c: any) => c.id?.startsWith('sys_dawn_'))))
  .map((m) => JSON.stringify(m, (key, value) =>
    ['serverNow', 'version', 'updatedAt', 'playerPoses', 'poses'].includes(key) ? undefined
      : key === 'chatMessages' ? value.filter((c: any) => !c.senderId.startsWith('bot_'))
        : value)))].sort();

for (const [humans, returnAt, covered] of [[4, 5000, false], [4, 13_000, false], [4, null, false], [4, 13_000, true], [2, 5000, false], [2, 13_000, false], [2, null, true]] as const) {
  const name = `${humans} people, ${covered ? 'a bot already on the seat, ' : ''}${returnAt ? `back at dawn+${returnAt / 1000} s` : 'still away'}`;
  test(`from dawn to dawn+14s a staying player is sent what a quiet night sends, ready counts too: ${name}`, { timeout: 30_000 }, async (t) => {
    const morning = async (st: any, drop: boolean) => {
      const x = await nightDrop(st, humans, drop, covered);
      // The watcher presses once the hush is over, so the count has something to show.
      await x.at(13_500);
      if (drop && returnAt) await x.r.back(x.gone);
      await x.ready(x.watcher);
      assert.equal(x.r.match().gate.ready[x.r.ids[x.watcher]], true, 'the press did not register');
      await x.at(14_000);
      return plainFrames(x.r.sockets[x.watcher].got.slice(x.from));
    };
    const early = async (st: any, drop: boolean) => {
      const x = await nightDrop(st, humans, drop, covered);
      await x.at(returnAt ?? 5000);
      if (drop && returnAt) await x.r.back(x.gone);
      await x.at(14_000);
      return plainFrames(x.r.sockets[x.watcher].got.slice(x.from));
    };
    for (const [label, run] of [['a press at 13.5 s', morning], ['no press', early]] as const) {
      let quiet: string[] = [];
      let dropped: string[] = [];
      await t.test(`quiet, ${label}`, async (st) => void (quiet = await run(st, false)));
      await t.test(`one drops, ${label}`, async (st) => void (dropped = await run(st, true)));
      assert.ok(quiet.some((f) => f.includes('"total":')), 'no gate count was ever sent: this proves nothing');
      assert.deepEqual(dropped, quiet);
    }
  });
}

for (const [humans, covered] of [[4, false], [2, false], [4, true]] as const) {
  test(`everyone pressed early: the gate opens at dawn+15 s, not 12, and counts change with the name (${humans} people${covered ? ', bot on the seat' : ''})`, { timeout: 30_000 }, async (t) => {
    const x = await nightDrop(t, humans, true, covered);
    const others = x.r.ids.map((_, i) => i).filter((i) => i !== x.gone && x.r.match().players.find((p: any) => p.id === x.r.ids[i]).isAlive);
    await x.at(5000);
    for (const i of others) await x.ready(i);
    assert.equal(Object.keys(x.r.match().gate.ready).length, others.length, 'the presses did not register');
    await x.at(14_000);
    assert.equal(x.r.match().gate?.kind, 'talk', 'the gate opened while the drop was still untold');
    await x.at(16_000);
    assert.equal(x.r.match().gate, null, 'the gate waits past the mark');
  });

  test(`at the mark the count and the name change together, over WebSocket and HTTP (${humans} people${covered ? ', bot on the seat' : ''})`, { timeout: 30_000 }, async (t) => {
    const x = await nightDrop(t, humans, true, covered);
    const id = x.r.ids[x.gone];
    const living = x.r.match().players.filter((p: any) => p.isAlive && !p.isBot).length;
    const ws = () => x.r.sockets[x.watcher].got.filter((m: any) => m.type === 'room:match_state').at(-1).view;
    const http = async () => (await x.r.poll(x.watcher)).matchView;
    await x.at(14_000);
    for (const view of [ws(), await http()]) {
      assert.deepEqual([view.gate.total, view.dayReadyRequiredCount, view.outs?.[id]], [living, living, undefined]);
    }
    await x.at(16_000);
    for (const view of [ws(), await http()]) {
      assert.deepEqual([view.gate.total, view.dayReadyRequiredCount], [living - 1, living - 1]);
      assert.ok(view.outs?.[id], 'the count moved without a name');
    }
  });
}

test('a dead player dropped in the night is shown as gone at the mark too, with nothing else happening', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT, BEAT], undefined, 2);
  await r.until(() => r.match().phase === 'night' && !r.match().gate);
  await r.pass(BEAT);
  r.lose(2); // seed 2: this seat dies tonight, and no line is ever said of a dead one
  await r.until(() => r.match().phase !== 'night');
  assert.equal(r.match().players.find((x: any) => x.id === r.ids[2]).isAlive, false);
  const dawn = r.match().dayStartedAt;
  const from = r.sockets[0].got.length;
  await r.pass(dawn + 16_000 - Date.now());
  const last = r.sockets[0].got.slice(from).filter((m) => m.type === 'room:state').at(-1)?.room;
  assert.equal(last?.participants.find((p: any) => p.id === r.ids[2]).connected, false, 'still shown as here');
  assert.equal(r.match().shownOut, undefined);
});

test('the socket a page left for HTTP is taken off the room; another page is told, the same one is not', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  const superseded = (s: any) => s.got.filter((m: any) => m.type === 'room:superseded').length;
  const hears = async (s: any, id: string) => {
    await r.send(0, { type: 'room:chat', message: { id, text: id } });
    await r.pass(1000);
    return s.got.some((m: any) => JSON.stringify(m).includes(`"${id}"`));
  };
  await r.until(() => r.match().phase === 'day_discussion' && !r.match().gate);

  // The request was sent before the socket now seated was opened: it says nothing about that one.
  await r.join(1, { sock: 2 });
  await r.http(1, 't1', 1);
  assert.equal(await hears(r.sockets[1], 'line-a'), true, 'a late HTTP join took the newer socket off');

  await r.http(1, 't1', 2);
  assert.equal(superseded(r.sockets[1]), 0, 'the page was told its own room is open elsewhere');
  await r.sleep();
  await r.poll(1);
  assert.equal(await hears(r.sockets[1], 'line-b'), false, 'the hanging socket is still in the room');
  assert.equal(r.seat(1).connected, true);

  await r.back(1); // the first page again, on a new socket
  await r.http(1, 'other-page', 0);
  assert.equal(superseded(r.sockets[1]), 1, 'the other open page was not told');
  assert.equal(await hears(r.sockets[1], 'line-c'), false);
});

test('a join still waiting for the room does not undo a later "I am hidden"', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  await r.pass(40_000);
  await Promise.all([r.join(1), r.send(1, { type: 'ping', beatMs: 0 })]);
  r.lose(1);
  await r.pass(200_000);
  assert.equal(r.seat(1).connected, true, 'a locked phone was dropped');
});

test('a page shown again is watched from then, with no other wake needed', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  await r.send(0, { type: 'ping', beatMs: 0 });
  await r.send(1, { type: 'ping', beatMs: 0 });
  await r.until(() => (r.d.alarm ?? Infinity) - Date.now() > 40_000);
  await r.send(1, { type: 'ping', beatMs: BEAT });
  assert.ok((r.d.alarm ?? Infinity) <= Date.now() + BEAT + 16_000, `next wake in ${(r.d.alarm! - Date.now()) / 1000} s`);
});

test('a socket whose attachment cannot be read does not stop the room from waking', { timeout: 30_000 }, async (t) => {
  const r = await beatingTable(t, [BEAT, BEAT]);
  r.sockets[1].deserializeAttachment = () => { throw new Error('attachment gone'); };
  await r.sleep();
  await r.pass(2000);
  await r.send(0, { type: 'room:chat', message: { id: 'after', text: 'after' } });
  assert.ok(r.seat(0).connected);
});
