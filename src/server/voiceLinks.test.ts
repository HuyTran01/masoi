// The second voice link: the pack's own by day, and the village a ghost only listens to. Nothing done on it may reach
// a living villager, and losing the right to it cuts it at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN, type PersistedSocketAttachment } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { passGate } from './testGate.ts';

const settle = () => new Promise((r) => setTimeout(r, 10));
const OFFER = { type: 'offer', sdp: 'v=0\r\nm=audio 9 X 111\r\n' };

/** Cloudflare's API as far as the server uses it; every pull gets fresh mids. */
function fakeCloudflare() {
  const real = globalThis.fetch;
  const closed: Array<{ sessionId: string; mids: string[] }> = [];
  let sessions = 0;
  let mids = 0;
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const answer = (json: unknown) => new Response(JSON.stringify(json), { status: 200 });
    if (url.endsWith('/sessions/new')) return answer({ sessionId: `s${++sessions}` });
    if (url.endsWith('/tracks/close')) {
      closed.push({ sessionId: url.split('/').at(-3)!, mids: body.tracks.map((t: { mid: string }) => t.mid) });
      return answer({});
    }
    return answer({
      sessionDescription: OFFER,
      tracks: body.tracks.map((t: Record<string, string>) => ({ ...t, mid: t.mid ?? `m${++mids}` })),
    });
  }) as typeof fetch;
  return { closed, restore: () => void (globalThis.fetch = real) };
}

type Frame = Record<string, any>;

async function table(o: { sfu?: boolean; dawnVoiceHoldMs?: number; roles?: Record<string, string> } = {}) {
  const cf = fakeCloudflare();
  const store = new MemoryStateStore();
  const core = createRealtimeCore({
    store,
    disableRateLimits: true,
    dawnVoiceHoldMs: o.dawnVoiceHoldMs ?? 0,
    ...(o.sfu === false ? {} : { sfu: { appId: 'a', appSecret: 'b' } }),
  });
  await core.ready;
  const roles = o.roles ?? { w1: 'werewolf', w2: 'werewolf', v1: 'villager', v2: 'seer', g1: 'villager' };
  let seq = 0;
  const client = (id: string) => {
    const got: Frame[] = [];
    let att: PersistedSocketAttachment | null = null;
    const sock = {
      readyState: WS_OPEN,
      send: (d: string) => void got.push(JSON.parse(d)),
      close() {},
      onAttachmentChange: (a: PersistedSocketAttachment) => void (att = a),
    };
    const h = core.onConnection(sock as never, '10.0.0.1');
    const send = async (m: Frame) => {
      await h.onMessage(JSON.stringify({ code: 'LINK', ...m }));
      await settle();
    };
    /** One SFU request and its answer. */
    const sfu = async (side: boolean, op: string, extra: Frame = {}) => {
      const reqId = `r${++seq}`;
      await send({ type: side ? 'room:sfu_side' : 'room:sfu', op, reqId, ...extra });
      return got.find((m) => m.type === 'room:sfu_result' && m.reqId === reqId)!;
    };
    /** What a client does to be heard on a link. */
    const talk = async (side: boolean) => {
      await sfu(side, 'session');
      await send({ type: side ? 'room:voice_side_join' : 'room:voice_join' });
      return sfu(side, 'publish', { sdp: OFFER, mid: '0' });
    };
    const voice = () => got.filter((m) => /voice|sfu/.test(m.type));
    const peers = (channel: string) =>
      got.filter((m) => m.type === 'room:voice_peers' && m.channel === channel).at(-1)?.peers.map((p: Frame) => p.userId) as string[] | undefined;
    return { id, got, h, sock, send, sfu, talk, voice, peers, att: () => att };
  };
  const c: Record<string, ReturnType<typeof client>> = {};
  for (const id of Object.keys(roles)) {
    c[id] = client(id);
    await c[id].send({ type: 'room:join', user: { id, name: id }, villageSize: 8 });
  }
  await c.w1.send({ type: 'room:fill_bots' });
  const all = Object.fromEntries(core.roomManager.getRoom('LINK')!.participants.map((p) => [p.id, roles[p.id] ?? 'villager']));
  core.roomManager.startMatch('LINK', 'w1', { customRoles: all as never });
  const match = () => core.roomManager.getMatchState('LINK')!;
  const player = (id: string) => match().players.find((p) => p.id === id)!;
  /** The server telling everyone the match moved (also how it moves channels). */
  /** The server telling everyone the match moved (also how it moves channels): here, after a wardrobe save. */
  const moved = async () => {
    const playerSecret = (core.roomManager as unknown as { playerSecrets: Map<string, Map<string, string>> }).playerSecrets.get('LINK')!.get('v1');
    await c.v1.send({ type: 'room:join', user: { id: 'v1', name: 'v1' }, playerSecret });
  };
  const at = async (phase: string) => {
    match().phase = phase as never;
    match().phaseStartedAt = Date.now() - 60_000;
    match().phaseEndsAt = Date.now() + 600_000;
    await moved();
  };
  const done = () => {
    core.closeAll();
    cf.restore();
  };
  return { core, store, c, match, player, moved, at, done, closed: cf.closed, client };
}

test('who gets a second link, by role, life and phase', async () => {
  const t = await table();
  t.player('g1').isAlive = false;
  t.player('w2').isAlive = true;
  const side = async (id: string) => {
    const res = await t.c[id].sfu(true, 'session');
    return res.ok ? res.channel : null;
  };
  for (const [phase, want] of [
    ['night', { w1: 'wolf', w2: 'wolf', v1: null, v2: null, g1: null }],
    ['day_discussion', { w1: 'wolf', w2: 'wolf', v1: null, v2: null, g1: 'living' }],
    ['day_voting', { w1: 'wolf', w2: 'wolf', v1: null, v2: null, g1: 'living' }],
    ['hunter_revenge', { w1: 'wolf', w2: 'wolf', v1: null, v2: null, g1: 'living' }],
    ['game_over', { w1: null, w2: null, v1: null, v2: null, g1: null }],
  ] as const) {
    await t.at(phase);
    for (const [id, channel] of Object.entries(want)) assert.equal(await side(id), channel, `${phase} ${id}`);
  }
  t.done();
});

test('a Wolf turned last night is not in the pack until the next night, and a dead Wolf never', async () => {
  const t = await table();
  await t.at('day_discussion');
  t.match().cursedWolfSince = { w2: t.match().round };
  assert.equal((await t.c.w2.sfu(true, 'session')).ok, false);
  await t.c.w1.talk(true);
  assert.deepEqual(t.c.w1.peers('wolf'), ['w1'], 'and the pack does not see him');
  t.match().round += 1;
  await t.moved();
  assert.equal((await t.c.w2.sfu(true, 'session')).channel, 'wolf');
  t.player('w2').isAlive = false;
  await t.moved();
  assert.equal((await t.c.w2.sfu(true, 'session')).channel, 'living', 'a dead Wolf only listens to the village');
  t.done();
});

test('nothing done on the pack link or a ghost listening reaches a living villager', async () => {
  const t = await table();
  t.player('g1').isAlive = false;
  await t.at('day_discussion');
  for (const id of ['v1', 'v2', 'w1', 'w2']) await t.c[id].talk(false);
  await t.c.g1.talk(false);
  t.c.v1.got.length = 0;
  t.c.v2.got.length = 0;

  await t.c.w1.talk(true);
  await t.c.w2.talk(true);
  await t.c.w1.sfu(true, 'pull', { userIds: ['w2'] });
  await t.c.w1.sfu(true, 'close');
  await t.c.w1.send({ type: 'room:voice_side_leave' });

  await t.c.g1.sfu(true, 'session');
  await t.c.g1.send({ type: 'room:voice_side_join' });
  assert.deepEqual(t.c.g1.peers('living')!.sort(), ['v1', 'v2', 'w1', 'w2'], 'the ghost is not in the village list');
  const heard = await t.c.g1.sfu(true, 'pull', { userIds: ['v1', 'v2'] });
  assert.deepEqual(heard.tracks.map((x: Frame) => x.userId), ['v1', 'v2']);
  assert.equal((await t.c.g1.sfu(true, 'publish', { sdp: OFFER, mid: '0' })).ok, false, 'a ghost cannot speak into the village');
  const offered = await t.c.g1.sfu(true, 'session', { sdp: OFFER, mid: '0' });
  assert.equal(offered.sdp, undefined, 'nor by offering a track with the session');
  await t.c.g1.send({ type: 'room:voice_side_join' });
  await t.c.g1.sfu(true, 'close');
  await t.c.g1.send({ type: 'room:voice_side_leave' });
  await t.c.g1.sfu(true, 'session');
  await t.c.g1.send({ type: 'room:voice_side_join' });

  assert.deepEqual(t.c.v1.voice(), []);
  assert.deepEqual(t.c.v2.voice(), []);
  await t.c.g1.h.onClose();
  await settle();
  assert.deepEqual([...t.c.v1.voice(), ...t.c.v2.voice()], [], 'and dropping off says nothing either');
  t.done();
});

test('a villager calling by hand gets the same answers as for somebody who never opened the mic', async () => {
  const t = await table();
  t.player('g1').isAlive = false;
  await t.at('day_discussion');
  await t.c.v1.talk(false);
  await t.c.w1.talk(true);
  await t.c.g1.talk(false);
  const pull = async (uid: string) => {
    const { reqId: _, ...res } = await t.c.v1.sfu(false, 'pull', { userIds: [uid] });
    return res;
  };
  const muted = await pull('v2');
  assert.deepEqual(await pull('w1'), muted, 'a Wolf heard only by the pack');
  assert.deepEqual(await pull('g1'), muted, 'a ghost');
  t.c.v1.got.length = 0;
  await t.c.v1.send({ type: 'room:voice_side_join', channel: 'wolf' });
  assert.deepEqual(t.c.v1.voice(), []);
  for (const op of ['session', 'publish', 'pull']) {
    assert.equal((await t.c.v1.sfu(true, op, { userIds: ['w1'], sdp: OFFER, mid: '0' })).ok, false, op);
  }
  t.done();
});

test('mesh: signals cross the pack link only between pack mates, and a ghost gets no village link', async () => {
  const t = await table({ sfu: false });
  t.player('g1').isAlive = false;
  await t.at('day_discussion');
  for (const id of ['v1', 'w1', 'w2']) await t.c[id].send({ type: 'room:voice_join' });
  for (const id of ['w1', 'w2', 'g1']) await t.c[id].send({ type: 'room:voice_side_join' });
  assert.equal(t.c.g1.peers('living'), undefined);
  const signal = { kind: 'offer', sdp: OFFER };
  t.c.v1.got.length = 0;
  await t.c.w1.send({ type: 'room:voice_side_signal', targetUserId: 'w2', signal });
  await t.c.w1.send({ type: 'room:voice_side_signal', targetUserId: 'v1', signal });
  await t.c.g1.send({ type: 'room:voice_side_signal', targetUserId: 'v1', signal });
  assert.equal(t.c.w2.got.filter((m) => m.type === 'room:voice_signal' && m.channel === 'wolf').length, 1);
  assert.deepEqual(t.c.v1.voice(), []);
  t.c.w1.got.length = 0;
  await t.c.v1.send({ type: 'room:voice_signal', targetUserId: 'g1', signal });
  await t.c.v1.send({ type: 'room:voice_side_signal', targetUserId: 'w1', signal });
  assert.equal(t.c.g1.got.filter((m) => m.type === 'room:voice_signal').length, 0);
  assert.equal(t.c.w1.got.filter((m) => m.type === 'room:voice_signal').length, 0);
  t.done();
});

test('a Wolf who dies or is turned out loses the pack at once: pulled tracks are closed, not just his own', async () => {
  const t = await table();
  await t.at('day_discussion');
  await t.c.w1.talk(true);
  await t.c.w2.talk(true);
  const pulled = (await t.c.w2.sfu(true, 'pull', { userIds: ['w1'] })).tracks.map((x: Frame) => x.mid);
  assert.equal(pulled.length, 1);
  t.closed.length = 0;
  t.player('w2').isAlive = false;
  await t.moved();
  const mids = t.closed.flatMap((x) => x.mids);
  assert.ok(mids.includes(pulled[0]), 'what he was hearing is closed');
  assert.ok(mids.includes('0'), 'and what he was sending');
  assert.deepEqual(t.c.w1.peers('wolf'), ['w1']);
  assert.equal((await t.c.w2.sfu(true, 'pull', { userIds: ['w1'] })).ok, false);
  t.done();
});

test('no pulled track is ever forgotten: past the cap the session is closed whole', async () => {
  const t = await table();
  await t.at('day_discussion');
  await t.c.w1.talk(true);
  await t.c.w2.talk(true);
  t.closed.length = 0;
  let res: Frame = { ok: true };
  let pulls = 0;
  for (; res.ok && pulls < 600; pulls++) res = await t.c.w2.sfu(true, 'pull', { userIds: ['w1'] });
  assert.equal(res.ok, false);
  assert.match(res.error, /Chưa có phiên SFU/, 'the client builds a new session on this');
  assert.equal(t.closed.flatMap((x) => x.mids).length, pulls, 'every mid pulled (all but the refused call) and the one published');
  t.done();
});

test('the result screen and the next deal keep no pack link', async () => {
  const t = await table();
  await t.at('day_discussion');
  await t.c.w1.talk(true);
  await t.c.w2.talk(true);
  await t.c.w2.sfu(true, 'pull', { userIds: ['w1'] });
  t.closed.length = 0;
  await t.at('game_over');
  assert.equal(t.closed.length, 2);
  assert.equal(t.c.w1.att()?.side, null);
  t.done();
});

test('an old client on the night pack channel and a new one on the second link hear each other', async () => {
  const t = await table();
  await t.at('night');
  await t.c.w1.talk(false); // the old way: the main link, filed as 'wolf'
  await t.c.w2.talk(true);
  assert.deepEqual(t.c.w1.peers('wolf')!.sort(), ['w1', 'w2']);
  assert.deepEqual(t.c.w2.peers('wolf')!.sort(), ['w1', 'w2']);
  assert.equal((await t.c.w1.sfu(false, 'pull', { userIds: ['w2'] })).tracks.length, 1);
  assert.equal((await t.c.w2.sfu(true, 'pull', { userIds: ['w1'] })).tracks.length, 1);
  t.done();
});

test('mesh: an old Wolf client and a new one are one pack at night, list and signals', async () => {
  const t = await table({ sfu: false });
  await t.at('night');
  await t.c.w1.send({ type: 'room:voice_join' }); // old client: the main link, filed as 'wolf'
  await t.c.w2.send({ type: 'room:voice_side_join' });
  assert.deepEqual(t.c.w1.peers('wolf')!.sort(), ['w1', 'w2']);
  assert.deepEqual(t.c.w2.peers('wolf')!.sort(), ['w1', 'w2']);
  const signal = { kind: 'offer', sdp: OFFER };
  await t.c.w1.send({ type: 'room:voice_signal', targetUserId: 'w2', signal });
  await t.c.w2.send({ type: 'room:voice_side_signal', targetUserId: 'w1', signal });
  const from = (id: string) => t.c[id].got.filter((m) => m.type === 'room:voice_signal').map((m) => `${m.channel} ${m.fromUserId}`);
  assert.deepEqual(from('w2'), ['wolf w1']);
  assert.deepEqual(from('w1'), ['wolf w2']);
  t.done();
});

test('a room that slept restores both links of a living player, each on its own channel', async () => {
  const t = await table();
  await t.at('day_discussion');
  await t.c.w1.talk(false);
  await t.c.w1.talk(true);
  await t.c.w2.talk(true);
  const att = t.c.w1.att()!;
  assert.equal(att.voiceChannel, 'living');
  assert.equal(att.side?.channel, 'wolf');
  assert.notEqual(att.side?.sfu?.sessionId, att.sfu?.sessionId);
  assert.ok(JSON.stringify(att).length < 2048, 'small enough for the socket attachment');

  const got: Frame[] = [];
  const sock = { readyState: WS_OPEN, send: (d: string) => void got.push(JSON.parse(d)), close() {} };
  const woken = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    sfu: { appId: 'a', appSecret: 'b' },
    initialSnapshot: { version: 1, savedAt: Date.now(), onlineRooms: t.core.roomManager.exportAllSnapshots(), gmRooms: [] },
    preservePhaseClocks: true,
    noSnapshotTimer: true,
  });
  await woken.ready;
  const h = woken.rehydrateSocket(sock as never, att);
  await h.onMessage(JSON.stringify({ type: 'room:sfu_side', code: 'LINK', op: 'pull', reqId: 'x', userIds: ['w2'] }));
  await h.onMessage(JSON.stringify({ type: 'room:sfu', code: 'LINK', op: 'pull', reqId: 'y', userIds: ['w2'] }));
  await settle();
  const res = (id: string) => got.find((m) => m.type === 'room:sfu_result' && m.reqId === id)!;
  assert.equal(res('x').channel, 'wolf');
  assert.equal(res('x').ok, true);
  assert.equal(res('y').ok, true);
  assert.equal(res('y').tracks.length, 0, 'the village link does not reach the pack');
  woken.closeAll();
  t.done();
});

test('dawn: the village list is held for everybody, and a ghost listening adds nothing to it', async () => {
  const t = await table({ dawnVoiceHoldMs: 200 });
  t.player('g1').isAlive = false;
  t.match().phase = 'day_discussion';
  t.match().phaseStartedAt = Date.now();
  await t.c.g1.sfu(true, 'session');
  await t.c.g1.send({ type: 'room:voice_side_join' });
  await t.c.v1.send({ type: 'room:voice_join' });
  assert.equal(t.c.v1.peers('living'), undefined);
  assert.equal(t.c.g1.peers('living'), undefined);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(t.c.v1.peers('living'), ['v1']);
  assert.deepEqual(t.c.g1.peers('living'), ['v1']);
  assert.equal(t.c.v1.got.filter((m) => m.type === 'room:voice_peers').length, 1);
  t.done();
});

// Where the second link meets the wait gates, the stand-in bot and "play again".

test('waiting for night is still day on the mic; the night rule comes when the gate opens', async () => {
  const t = await table();
  passGate(t.core.roomManager, 'LINK'); // the deal
  await t.at('day_voting');
  Object.assign(t.match(), { dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() - 1 });
  t.core.roomManager.tickRoom('LINK', Date.now());
  assert.equal(t.match().gate?.kind, 'night');
  await t.moved();
  for (const id of ['v1', 'w1']) await t.c[id].talk(false);
  const pack = async (id: string) => {
    const res = await t.c[id].sfu(true, 'session');
    return res.ok ? res.channel : null;
  };
  assert.deepEqual(t.c.v1.peers('living')!.sort(), ['v1', 'w1'], 'the village still talks, the Wolf with it');
  assert.deepEqual([await pack('v1'), await pack('w1')], [null, 'wolf'], 'the pack tab stays shut to everyone else');
  t.core.roomManager.tickRoom('LINK', t.match().phaseEndsAt + 1);
  assert.equal(t.match().phase, 'night');
  await t.moved();
  assert.equal((await t.c.v1.talk(false)).ok, false, 'the village is asleep');
  assert.equal((await t.c.w1.talk(false)).ok, true);
  assert.deepEqual(t.c.w1.peers('wolf'), ['w1']);
  t.done();
});

test('a Wolf who drops or leaves mid-match sounds to a villager like a villager who does', async () => {
  for (const phase of ['day_discussion', 'night'] as const) {
    for (const how of ['drop', 'leave'] as const) {
      const run = async (goner: 'w2' | 'v2') => {
        const t = await table();
        await t.at(phase);
        for (const id of ['v1', 'v2', 'w1', 'w2']) await t.c[id].talk(false);
        for (const id of ['w1', 'w2']) await t.c[id].talk(true);
        t.c.v1.got.length = 0;
        if (how === 'drop') await t.c[goner].h.onClose();
        else await t.c[goner].send({ type: 'room:leave', userId: goner });
        await settle();
        const heard = t.c.v1.voice().map((m) => [m.type, m.channel, m.peers?.length]);
        const pack = t.c.w1.peers('wolf');
        t.done();
        return { heard, pack };
      };
      const wolf = await run('w2');
      const villager = await run('v2');
      assert.deepEqual(wolf.heard, villager.heard, `${phase} ${how}`);
      assert.equal(wolf.heard.length > 0, phase === 'day_discussion', 'by day the village list moves; by night it has no voice');
      assert.deepEqual(wolf.pack, ['w1'], `${phase} ${how}: the pack link is closed to the one who went`);
    }
  }
});

test('back in the lobby after a match: one village link for everybody, no second link, no ghosts', async () => {
  const t = await table();
  passGate(t.core.roomManager, 'LINK');
  await t.at('day_voting');
  for (const p of t.match().players) p.isAlive = p.id === 'w1' || p.id === 'v1';
  Object.assign(t.match(), { dayVotes: [{ voterId: 'v1', targetId: 'w1' }], mayorId: 'v1', dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() - 1 });
  t.core.roomManager.tickRoom('LINK', Date.now());
  assert.equal(t.match().phase, 'game_over');
  await t.moved();
  // w1 was hanged, w2 was a ghost, v1 survived
  for (const id of ['w1', 'w2', 'v1']) {
    await t.c[id].send({ type: 'room:back_to_lobby' });
    await t.c[id].talk(false);
  }
  assert.deepEqual(t.c.v1.peers('living')!.sort(), ['v1', 'w1', 'w2']);
  for (const id of ['w1', 'w2']) {
    assert.equal((await t.c[id].sfu(true, 'session')).ok, false, `${id} keeps no second link`);
    assert.equal(t.c[id].peers('ghost'), undefined);
  }
  t.done();
});

// Morning: the Wolves watch the bite film while the gate is hushed. Nothing on the voice wire may say who does.
test('a hushed dawn: the village voice list says nothing about who reached it late, or who was watching', async () => {
  const run = async (wolvesLast: boolean) => {
    const t = await table({ dawnVoiceHoldMs: 1000 });
    const mgr = t.core.roomManager;
    passGate(mgr, 'LINK');
    for (let i = 0; i < 40 && t.match().phase === 'night'; i++) mgr.tickRoom('LINK', t.match().phaseEndsAt + 1);
    assert.equal(t.match().gate?.kind, 'talk');
    assert.ok(t.match().gate!.hushUntil, 'the morning gate is hushed');
    Object.assign(t.match(), { phaseStartedAt: Date.now() });
    await t.moved();
    const living = ['v1', 'v2', 'w1', 'w2', 'g1'].filter((id) => t.player(id).isAlive);
    const order = [...living].sort((a, b) => Number(a.startsWith('w')) - Number(b.startsWith('w')) || a.localeCompare(b));
    if (!wolvesLast) order.reverse();
    const listener = living.find((id) => !id.startsWith('w'))!;
    t.c[listener].got.length = 0;
    for (const id of order) await t.c[id].talk(false);
    const early = t.c[listener].voice().filter((m) => m.type === 'room:voice_peers');
    await new Promise((r) => setTimeout(r, 1100));
    const heard = t.c[listener].voice().filter((m) => m.type === 'room:voice_peers').map((m) => m.peers.map((p: Frame) => [p.userId, p.hasAudio]));
    t.done();
    return { early, heard, living };
  };
  const first = await run(false);
  const last = await run(true);
  assert.deepEqual(first.early, [], 'held while some screens are still busy');
  assert.deepEqual(last.early, []);
  assert.equal(last.heard.length, 1, 'then everybody at once');
  assert.deepEqual(last.heard, first.heard, 'whatever order the phones arrived in');
  assert.equal(last.heard[0].length, last.living.length);
});

test('a voice link that says goodbye after its seat has gone is heard without a word, its sessions closed at the leave', async () => {
  for (const how of ['room:leave', 'room:kick'] as const) {
    const t = await table();
    const { v1, w1 } = t.c;
    await t.at('day_discussion');
    assert.ok((await v1.talk(false)).ok);
    const room = () => t.core.roomManager.getRoom('LINK')!;
    if (how === 'room:leave') await v1.send({ type: 'room:leave' });
    else {
      // only a waiting room kicks
      t.match().phase = 'game_over';
      (t.core.roomManager as unknown as { rooms: Map<string, { status: string }> }).rooms.get('LINK')!.status = 'waiting';
      await w1.send({ type: 'room:kick', targetId: 'v1' });
      assert.equal(room().participants.some((p) => p.id === 'v1'), false);
    }
    assert.ok(t.closed.some((c) => c.sessionId === 's1'), `${how}: the session went with the seat`);
    const before = v1.got.length;
    // what a client's voice link and page may still send
    for (const type of ['room:sfu', 'room:sfu_side']) await v1.send({ type, op: 'close', reqId: 'late' });
    for (const type of ['room:voice_leave', 'room:voice_side_leave', 'room:voice_join', 'room:voice_side_join', 'room:voice_ice', 'room:here', 'room:pose']) await v1.send({ type });
    await v1.send({ type: 'room:sfu', op: 'session', reqId: 'late2' });
    assert.deepEqual(v1.got.slice(before).filter((m) => m.type === 'error'), [], how);
    t.done();
  }
});

test('a ballot or a bare touch sent over HTTP that closes a phase reaches the sockets, mics included', async () => {
  const t = await table();
  const act = async (body: Record<string, unknown>) => {
    const playerSecret = (t.core.roomManager as unknown as { playerSecrets: Map<string, Map<string, string>> }).playerSecrets.get('LINK')!.get('v1')!;
    t.match().phaseEndsAt = Date.now() - 1; // the request arrives before the tick that would close the phase
    t.c.v1.got.length = 0;
    const res = await t.core.apiRouter.handleRequest(
      new Request('http://x/api/rooms/LINK/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'v1', playerSecret, ...body }) })
    );
    assert.equal(res.status, 200);
  };

  await t.at('day_voting');
  t.match().gate = null;
  await t.c.v1.talk(false);
  await t.c.v2.talk(false);
  t.match().botVotePlan = [];
  t.match().dayVotes = t.match().players.filter((p) => p.isAlive).map((p) => ({ voterId: p.id, targetId: p.id === 'v2' ? 'v1' : 'v2' }));
  await act({ action: 'vote', targetId: 'v2' });
  assert.equal(t.player('v2').isAlive, false);
  assert.ok(t.c.v1.got.some((m) => m.type === 'room:state'), 'the sockets hear of the verdict');
  assert.deepEqual(t.c.v1.peers('living'), ['v1'], 'the hanged is off the village channel');

  // "I am back" has nothing to tell by itself, but the phase it arrived after does.
  t.match().gate = { kind: 'night', ready: {} };
  await act({ action: 'here' });
  assert.equal(t.match().phase, 'night');
  assert.ok(t.c.v1.got.some((m) => m.type === 'room:state'), 'the sockets hear that night fell');
  t.done();
});
