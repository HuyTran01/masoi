// Round 2: owner decisions and the holes left open by the first audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../game/rules.ts';
import * as A from '../game/autoGM.ts';
import { applyStorylineRoleSetup, STORYLINE_LIST, createAIMatchBrain, generateHumanChatResponses } from '../game/smartAI.ts';
import { CAMPFIRE_ABSTAIN_ID, resolveNextMayorIfNeeded } from '../game/agrouMechanics.ts';
import * as E from './onlineMatchEngine.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import v8 from 'node:v8';
import WebSocket from 'ws';
import { signSessionToken } from './auth.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket, type PersistedSocketAttachment } from './realtimeCore.ts';
import { createRealtimeAppServer } from './realtimeServer.ts';
import { createApiRouter } from './apiRouter.ts';
import { MemoryStateStore } from './stateStore.ts';
import { makeFriendshipId } from './socialStore.ts';
import { checkGuestKey, guestCookies } from './guestKey.ts';
import { hideNewWolves } from '../game/botAi.ts';
import { botEyes, restoreCursedWolfSince } from '../game/soloAi.ts';
import { applyAiSettingsPatch, createLocalAiSource, DEFAULT_AI_SETTINGS } from './aiService.ts';
import type { Player, RoleId } from '../types/game.ts';
import { startPast } from './testGate.ts';

const seeded = (s = 1) => () => (s = (s * 48271) % 2147483647) / 2147483647;
function withSeed<T>(seed: number, fn: () => T): T {
  const orig = Math.random;
  Math.random = seeded(seed);
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}
const P = (id: string, roleId: RoleId, x: Partial<Player> = {}): Player => ({ id, name: id, avatar: '', roleId, isAlive: true, ...x });

test('Cursed cannot be picked at table sizes where a night-1 bite wins', () => {
  assert.deepEqual([4, 5, 6, 8, 10, 12].map((n) => R.canPreferRole(n, 'cursed')), [false, true, true, true, true, true]);
  assert.equal(R.canPreferRole(4, 'seer'), true);
  withSeed(7, () => {
    for (const n of [4]) {
      for (let i = 0; i < 300; i++) {
        const forced = R.assignPreferredRoleToDeck(R.generateBalancedRoster(n), 'cursed');
        assert.ok(!forced.includes('cursed'), `n=${n} ${forced}`);
        for (const s of STORYLINE_LIST) assert.ok(!R.rosterWolvesWinAfterCursedBite(applyStorylineRoleSetup(forced, s.id as never, n, 'cursed')));
      }
    }
  });
});

test('scripted villagers trust a Seer claim, not the real Seer: 4000 rounds, liar and Seer score the same', () => {
  const ps = [P('seer', 'seer', { isBot: true, name: 'Sera' }), P('fake', 'villager', { isBot: true, name: 'Fay' }), P('wolf', 'werewolf', { name: 'Wulf' }), ...[1, 2, 3, 4, 5, 6].map((i) => P('v' + i, 'villager', { isBot: true, name: 'Vil' + i }))];
  const rate = (who: string, text: string) =>
    withSeed(11, () => {
      const sig = A.extractChatVoteSignals([{ senderId: who, text }], ps);
      let hit = 0;
      for (let i = 0; i < 4000; i++) for (const v of A.computeSmartBotDayVotes(ps, ['wolf'], null, sig)) if (/^v\d/.test(v.voterId) && v.targetId === 'wolf') hit++;
      return hit / (4000 * 6);
    });
  const plain = 'I suspect Wulf is a werewolf';
  const claim = 'Tôi là Tiên Tri, tôi nghi Wulf là ma sói';
  const [a, b, c, d] = [rate('seer', plain), rate('fake', plain), rate('seer', claim), rate('fake', claim)];
  console.log(`vote rates seer/liar, plain ${a.toFixed(3)}/${b.toFixed(3)}, claimed ${c.toFixed(3)}/${d.toFixed(3)}`);
  assert.ok(Math.abs(a - b) < 0.02 && Math.abs(c - d) < 0.02);
  assert.ok(c > a + 0.3, 'a public claim carries weight');
});

test('the bot that challenges a human role claim is not picked for being a wolf', () => {
  const ps = [P('h', 'villager', { name: 'Huy' }), P('v', 'villager', { name: 'Lan', isBot: true }), P('w', 'werewolf', { name: 'Minh', isBot: true })];
  const brain = createAIMatchBrain(ps, 'classic_deduction', 'h', () => 0.3);
  for (const id of ['v', 'w']) brain.personas[id] = 'observer';
  const beats = generateHumanChatResponses(brain, 'tôi là bảo vệ', ps, 1, 'vi', seeded(3));
  assert.equal(beats[0]?.speakerId, 'v');
});

const table = (ids: string[]) => {
  const mgr = new RealtimeRoomManager();
  for (const id of ids) mgr.createOrJoinRoom('DROP', { id, name: id, avatar: '', elo: 1 });
  const t0 = Date.now();
  const roles = Object.fromEntries(ids.map((id, i) => [id, (i ? 'villager' : 'werewolf') as RoleId]));
  assert.ok(startPast(mgr, 'DROP', ids[0], { now: t0, customRoles: roles }).ok);
  const m = mgr.getMatchState('DROP')!;
  while ((m.phase as string) !== 'day_voting') mgr.tickRoom('DROP', m.phaseEndsAt + 1);
  return { mgr, m };
};

test('a voter who dropped for under 10s still holds the early close; after that the table closes, never past the deadline', () => {
  const { mgr, m } = table(['a', 'b', 'd', 'e']);
  const t = Date.now();
  const end = m.phaseEndsAt;
  mgr.leaveRoom('DROP', 'e', { isDisconnect: true, now: t });
  for (const id of ['a', 'b', 'd']) assert.ok(mgr.castVote('DROP', id, CAMPFIRE_ABSTAIN_ID, t).ok);
  mgr.tickRoom('DROP', t + 5000);
  assert.equal(m.phase, 'day_voting');
  assert.ok(m.phaseEndsAt <= end);
  assert.ok(mgr.getNextTickAt(t + 5000)! <= t + 10_000, 'the alarm fires when the grace ends');
  mgr.tickRoom('DROP', t + 10_001);
  assert.notEqual(m.phase, 'day_voting');
});

test('a dropped voter who is back within the grace can still vote', () => {
  const { mgr, m } = table(['a', 'b', 'd', 'e']);
  const t = Date.now();
  mgr.leaveRoom('DROP', 'e', { isDisconnect: true, now: t });
  for (const id of ['a', 'b', 'd']) mgr.castVote('DROP', id, CAMPFIRE_ABSTAIN_ID, t);
  mgr.tickRoom('DROP', t + 3000);
  mgr.createOrJoinRoom('DROP', { id: 'e', name: 'e', avatar: '', elo: 1 });
  mgr.tickRoom('DROP', t + 8000);
  assert.equal(m.phase, 'day_voting');
  assert.ok(mgr.castVote('DROP', 'e', 'a', t + 8000).ok);
});

test('the Mayor crown prefers a living connected player', () => {
  const ps = [P('dead', 'villager', { isAlive: false }), P('gone', 'villager'), P('bot', 'villager', { isBot: true }), P('here', 'villager')];
  assert.equal(resolveNextMayorIfNeeded(ps, 'dead', () => 0, (id) => id !== 'gone').nextMayorId, 'here');
  assert.equal(resolveNextMayorIfNeeded(ps, 'dead', () => 0, () => false).nextMayorId, 'gone');
});

// ---- B: open holes ----
const user = (id: string) => ({ id, name: id, avatar: '🙂', elo: 1000 });
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
function open(core: ReturnType<typeof createRealtimeCore>, cookie?: string) {
  const sent: Array<Record<string, any>> = [];
  const sock: CoreSocket = { readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => void (sock.readyState = 3) };
  const h = core.onConnection(sock, '10.0.0.1', cookie);
  return { sent, sock, h, send: (m: object) => h.onMessage(JSON.stringify(m)) };
}
const caller = (router: ReturnType<typeof createApiRouter>) => (method: string, url: string, body?: object, opts: { now?: number; cookie?: string } = {}) =>
  router.handleRequest(
    new Request('http://x' + url, { method, body: body ? JSON.stringify(body) : undefined, headers: opts.cookie ? { cookie: opts.cookie } : undefined }),
    { now: opts.now, clientIp: '10.0.0.9' }
  );

test('the stored AI key is not reused for a different base URL', () => {
  const prev = { ...DEFAULT_AI_SETTINGS, provider: 'openai' as const, baseUrl: 'https://a.example/v1', model: 'm', apiKey: 'sk-saved' };
  assert.equal(applyAiSettingsPatch(prev, { baseUrl: 'https://evil.example/v1' }), 'apiKeyRequired');
  assert.equal(typeof applyAiSettingsPatch(prev, { baseUrl: 'https://a.example/v1/' }), 'object');
  assert.equal(typeof applyAiSettingsPatch(prev, { baseUrl: 'https://b.example/v1', apiKey: 'sk-new' }), 'object');
  assert.equal(typeof applyAiSettingsPatch(prev, { baseUrl: 'https://b.example/v1', apiKey: '' }), 'object');
});

/** Invites only travel between friends. */
const befriend = (store: MemoryStateStore, a: string, b: string) =>
  store.setJSON('social/friendships', [{ id: makeFriendshipId(a, b), userIds: [a, b].sort(), profiles: {}, createdAt: 0 }]);

test('knowing a guest id is not enough to read their social data or receive their invites', async () => {
  const store = new MemoryStateStore();
  await befriend(store, 'usr_friend', 'usr_victim');
  const core = createRealtimeCore({ store, disableRateLimits: true });
  await core.ready;
  const call = caller(core.apiRouter);
  const then = Date.now() - 120_000;
  const first = await call('GET', '/api/social/overview?userId=usr_victim', undefined, { now: then });
  assert.equal(first.status, 200);
  const cookie = first.headers.get('set-cookie')!.split(';')[0];
  assert.match(first.headers.get('set-cookie')!, /HttpOnly/);
  assert.equal((await call('GET', '/api/social/overview?userId=usr_victim')).status, 403);
  assert.equal((await call('GET', '/api/social/overview?userId=usr_victim', undefined, { cookie: cookie + 'x' })).status, 403);
  assert.equal((await call('GET', '/api/social/overview?userId=usr_victim', undefined, { cookie })).status, 200);

  const owner = open(core, cookie);
  const thief = open(core);
  const friend = open(core);
  for (const s of [owner, thief]) await s.send({ type: 'presence:identify', user: { userId: 'usr_victim', displayName: 'V', avatar: 'x' } });
  await friend.send({ type: 'room:join', code: 'INVI', user: user('usr_friend') });
  await friend.send({ type: 'friend:invite', targetUserId: 'usr_victim', roomCode: 'INVI' });
  await wait();
  const got = (s: typeof owner) => s.sent.some((m) => m.type === 'friend:invite');
  assert.deepEqual([got(owner), got(thief)], [true, false]);
  core.closeAll();
});

test('room-pinned sockets that never join are closed after 15s and do not take room places', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, maxConnections: 3, maxConnectionsPerIp: 3, pinnedRoomCode: () => 'PINN', noSnapshotTimer: true });
  await core.ready;
  const idle = Array.from({ length: 10 }, () => open(core));
  const player = open(core);
  await player.send({ type: 'room:join', code: 'PINN', user: user('u1') });
  assert.equal(core.roomManager.getRoom('PINN')?.participants.length, 1);
  assert.ok(core.getNextAlarmAt()! <= Date.now() + 15_000);
  await core.tick(Date.now() + 16_000);
  assert.deepEqual(idle.filter((s) => s.sock.readyState === WS_OPEN), []);
  assert.equal(player.sock.readyState, WS_OPEN);
  core.closeAll();
});

test('a player who joined over HTTP and left stops counting as online', async () => {
  const mgr = new RealtimeRoomManager();
  const call = caller(createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, roomManager: mgr, disableRateLimits: true }));
  const t = Date.now();
  const res = await call('POST', '/api/rooms/HTTP/join', { user: { id: 'h1', name: 'h1' } }, { now: t });
  const { playerSecret } = (await res.json()) as { playerSecret: string };
  const poll = (now: number) =>
    createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, roomManager: mgr, disableRateLimits: true }).handleRequest(
      new Request('http://x/api/rooms/HTTP/state?userId=h1', { headers: { 'x-room-player-secret': playerSecret } }),
      { now }
    );
  await poll(t + 60_000);
  mgr.tickRoom('HTTP', t + 120_000);
  assert.equal(mgr.getRoom('HTTP')!.participants[0].connected, true);
  assert.ok(mgr.getNextTickAt(t + 120_000)! <= t + 60_000 + 90_000);
  mgr.tickRoom('HTTP', t + 151_000);
  assert.equal(mgr.getRoom('HTTP')?.participants[0]?.connected ?? false, false);
});

test('presence heartbeats are rate limited', async () => {
  const call = caller(createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false }));
  const codes = [];
  for (let i = 0; i < 80; i++) codes.push((await call('POST', '/api/presence/heartbeat', { userId: 'acc', displayName: 'x' })).status);
  assert.ok(codes.includes(429), String(codes));
});

test('Express refuses a cross-site WebSocket by default', async () => {
  const server = await createRealtimeAppServer({ port: 0, attachVite: false, enableSnapshots: false });
  try {
    const port = (server.httpServer.address() as { port: number }).port;
    const status = (origin?: string) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin ? { origin } : {});
        ws.once('open', () => (ws.close(), resolve('open')));
        ws.once('error', () => resolve('refused'));
      });
    assert.deepEqual(
      [await status(`http://127.0.0.1:${port}`), await status('http://localhost:5173'), await status(), await status('https://evil.example')],
      ['open', 'open', 'open', 'refused']
    );
  } finally {
    await server.close();
  }
});

test('a failing store does not leave an unhandled rejection in the AI usage counters', async () => {
  const store = new MemoryStateStore();
  store.getJSON = async () => {
    throw new Error('store down');
  };
  const seen: unknown[] = [];
  const on = (e: unknown) => void seen.push(e);
  process.on('unhandledRejection', on);
  const src = createLocalAiSource(store);
  src.reportTokens({ in: 1, out: 1 });
  src.reportCall({} as never);
  await wait();
  process.off('unhandledRejection', on);
  assert.deepEqual(seen, []);
});

test('a host transfer that was pending survives a Durable Object eviction', () => {
  const mgr = new RealtimeRoomManager();
  for (const id of ['h', 'g']) mgr.createOrJoinRoom('EVIC', user(id));
  const t = Date.now();
  mgr.leaveRoom('EVIC', 'h', { isDisconnect: true, now: t });
  const next = new RealtimeRoomManager();
  next.importAllSnapshots(mgr.exportAllSnapshots(), t + 1000, undefined, { preservePhaseClocks: true });
  next.markParticipantConnected('EVIC', 'g');
  next.tickRoom('EVIC', t + 60_000);
  assert.equal(next.getRoom('EVIC')!.hostId, 'g');
});

test('human-speed clicking with rate limits on is never told to slow down', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore() });
  await core.ready;
  const socks = ['a', 'b', 'd', 'e'].map(() => open(core));
  const ids = ['a', 'b', 'd', 'e'];
  for (const [i, s] of socks.entries()) await s.send({ type: 'room:join', code: 'FAST', user: user(ids[i]) });
  await socks[0].send({ type: 'room:start', code: 'FAST' });
  const m = core.roomManager.getMatchState('FAST')!;
  m.phase = 'day_voting';
  m.phaseEndsAt = Date.now() + 60_000;
  for (const p of m.players) p.isAlive = true;
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 125; i++) {
      t += 40; // 25 poses a second for 5 seconds
      await socks[0].send({ type: 'room:pose', code: 'FAST', pose: { x: i / 50, z: 1, yaw: 0, isMoving: true } });
      if (i % 12 === 0) await socks[0].send({ type: 'room:vote', code: 'FAST', targetId: ids[1 + (i % 3)] });
      if (i % 25 === 0) {
        await socks[0].send({ type: 'room:prop', code: 'FAST', event: { id: 'p' + i, propType: 'tomato', fromPlayerId: 'a', targetPlayerId: 'b', timestamp: t } });
      }
    }
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(socks[0].sent.filter((x) => x.code === 'RATE_LIMITED'), []);
  core.closeAll();
});

// A Cursed bitten today does not know the pack yet, and the pack does not know them.
const conversionTable = () => [
  P('w', 'werewolf', { isBot: true, name: 'Wulf' }),
  P('c', 'werewolf', { isBot: true, name: 'Cara' }), // turned by last night's bite
  ...[1, 2, 3, 4].map((i) => P('v' + i, 'villager', { isBot: true, name: 'Vil' + i })),
];
/** Share of rounds in which `voter` votes `target`. */
const share = (votes: () => Array<{ voterId: string; targetId: string | null }>, voter: string, target: string) => {
  let hit = 0;
  for (let i = 0; i < 3000; i++) if (votes().find((v) => v.voterId === voter)?.targetId === target) hit++;
  return hit / 3000;
};

test('a freshly turned Cursed and the pack vote on each other like strangers (both bot voters)', () => {
  withSeed(5, () => {
    const ps = conversionTable();
    const eyes = hideNewWolves(ps, { c: 1 }, 1);
    const brain = createAIMatchBrain(ps, 'classic_deduction', 'none', seeded(9));
    for (const id of Object.keys(brain.personas)) brain.personas[id] = 'observer';
    for (const votes of [() => A.computeSmartBotDayVotes(eyes), () => A.computeSmartBotDayVotes(eyes, [], null, null, brain, { round: 1 })]) {
      const [onNew, onVillager, byNew] = [share(votes, 'w', 'c'), share(votes, 'w', 'v1'), share(votes, 'c', 'w')];
      assert.ok(Math.abs(onNew - onVillager) < 0.05 && onNew > 0.05, `wolf→new ${onNew}, wolf→villager ${onVillager}`);
      assert.ok(byNew > 0.05, `new→wolf ${byNew}`);
    }
    // From the next day they are one pack again.
    assert.equal(share(() => A.computeSmartBotDayVotes(hideNewWolves(ps, { c: 1 }, 2)), 'w', 'c'), 0);
  });
});

test('Online scripted votes use the pack as known that day', () => {
  withSeed(6, () => {
    const players = conversionTable();
    const match = { phase: 'day_voting', round: 1, cursedWolfSince: { c: 1 }, players, mayorId: null, knownWolfIdsByBotSeer: [] } as unknown as E.OnlineMatchState;
    const ctx = { chatMessages: [], votes: {}, appendChat: () => {} } as unknown as E.MatchRoomBridge;
    const votes = () => {
      Object.assign(match, { dayVotes: [], phaseEndsAt: 1e12, botVotePlan: [{ botId: 'w', at: 0, askAt: 0 }] });
      E.tickOnlineMatchIfDue(match, ctx, 1000);
      return match.dayVotes;
    };
    assert.ok(share(votes, 'w', 'c') > 0.05);
  });
});

test('Solo knows which wolves are new today', () => {
  restoreCursedWolfSince({ c: 2 });
  const role = (round: number) => botEyes(conversionTable(), round).find((p) => p.id === 'c')!.roleId;
  assert.deepEqual([role(2), role(3)], ['cursed', 'werewolf']);
  restoreCursedWolfSince({});
});

test("many earlier tabs' guest cookies do not push out the current tab's", async () => {
  const store = new MemoryStateStore();
  const core = createRealtimeCore({ store, disableRateLimits: true });
  await core.ready;
  const then = Date.now() - 120_000;
  const issue = async (id: string) => (await checkGuestKey(store, id, undefined, then)).setCookie!.split(';')[0];
  assert.doesNotMatch((await checkGuestKey(store, 'usr_probe', undefined, then)).setCookie!, /Max-Age|Expires/i);
  const jar: string[] = [];
  for (let i = 0; i < 40; i++) jar.push(await issue(`usr_mb1x9k2a_old${i}`));
  jar.push(await issue('usr_mb1x9k2a_now'));
  const header = jar.join('; ');
  assert.ok(guestCookies(header)!.length < 1000);
  assert.ok(guestCookies(header)!.split('; ').every((c) => jar.includes(c)), 'no cookie is cut in half');
  const longIds = Array.from({ length: 30 }, (_, i) => `mg_usr_${'x'.repeat(70)}${i}=${'t'.repeat(24)}`).join('; ');
  assert.ok(guestCookies(longIds)!.length < 1000 && guestCookies(longIds)!.split('; ').every((c) => longIds.includes(c + ';') || longIds.endsWith(c)));

  await befriend(store, 'usr_friend', 'usr_mb1x9k2a_now');
  const owner = open(core, header);
  await owner.send({ type: 'presence:identify', user: { userId: 'usr_mb1x9k2a_now', displayName: 'N', avatar: 'x' } });
  const friend = open(core);
  await friend.send({ type: 'room:join', code: 'COOK', user: user('usr_friend') });
  await friend.send({ type: 'friend:invite', targetUserId: 'usr_mb1x9k2a_now', roomCode: 'COOK' });
  await wait();
  assert.ok(owner.sent.some((m) => m.type === 'friend:invite'));
  core.closeAll();
});

// A socket opened before its guest cookie existed must not lose invites when the tab signs in and out again.
const SECRET = 'k'.repeat(40);
const ME = 'usr_mb1x9k2a_tab';
const inviteHarness = async (store: MemoryStateStore) => {
  await befriend(store, 'usr_friend', ME);
  const core = createRealtimeCore({ store, disableRateLimits: true, sessionSecretProvider: async () => SECRET, verifyAccountExists: async () => true });
  await core.ready;
  const tab = (att?: PersistedSocketAttachment) => {
    let saved = att;
    const sent: Array<Record<string, any>> = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => {}, onAttachmentChange: (a) => (saved = structuredClone(a)) };
    const h = att ? core.rehydrateSocket(sock, att) : core.onConnection(sock, '10.0.0.2');
    const identify = async (userId: string) => {
      const authToken = userId.startsWith('acc_') ? signSessionToken({ userId, username: 'me' }, SECRET) : undefined;
      await h.onMessage(JSON.stringify({ type: 'presence:identify', authToken, user: { userId, displayName: 'N', avatar: 'x' } }));
      await wait();
    };
    return { sent, identify, attachment: () => saved! };
  };
  const friend = open(core);
  await friend.send({ type: 'room:join', code: 'SIGN', user: user('usr_friend') });
  const invited = async (s: ReturnType<typeof tab>) => {
    s.sent.length = 0;
    await friend.send({ type: 'friend:invite', targetUserId: ME, roomCode: 'SIGN' });
    await new Promise((r) => setTimeout(r, 1550)); // invite cooldown
    return s.sent.some((m) => m.type === 'friend:invite');
  };
  return { core, tab, invited };
};
/** The id's cookie was issued long ago (to a request this socket never saw). */
const claimLongAgo = (store: MemoryStateStore) => checkGuestKey(store, ME, undefined, Date.now() - 120_000);

test('guest signs in and out again after a minute: still invited, also across a hibernation', async () => {
  const store = new MemoryStateStore();
  const first = await inviteHarness(store);
  const s = first.tab();
  await s.identify(ME);
  await claimLongAgo(store);
  await s.identify('acc_me');
  const signedInAttachment = s.attachment();
  await s.identify(ME);
  assert.ok(await first.invited(s), 'awake');
  first.core.closeAll();

  const woken = await inviteHarness(store);
  const w = woken.tab(signedInAttachment);
  await w.identify(ME);
  assert.ok(await woken.invited(w), 'signed out after waking');
  woken.core.closeAll();
});

test('a stranger on a claimed guest id stays blocked through sign-in, sign-out and hibernation', async () => {
  const store = new MemoryStateStore();
  await claimLongAgo(store);
  const first = await inviteHarness(store);
  const s = first.tab();
  for (const id of [ME, 'acc_me', ME]) await s.identify(id);
  assert.ok(!(await first.invited(s)));
  const att = s.attachment();
  first.core.closeAll();

  const woken = await inviteHarness(store);
  const w = woken.tab(att);
  assert.ok(!(await woken.invited(w)));
  for (const id of ['acc_me', ME]) await w.identify(id);
  assert.ok(!(await woken.invited(w)));
  woken.core.closeAll();
});

test('the worst-case socket attachment still fits the 2,048 byte limit', () => {
  const id = 'usr_' + 'x'.repeat(76);
  const code = 'ABCDEFGHIJKL';
  const cookie = guestCookies(Array.from({ length: 15 }, (_, i) => `mg_usr_mb1x9k2a_old${i}=${'t'.repeat(24)}`).join('; '));
  const att: PersistedSocketAttachment = {
    clientIp: 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', connectedAt: Date.now(), cookie, guestOk: id,
    roomCode: code, userId: id.slice(0, 64), authUserId: id.slice(0, 64), voiceChannel: 'living',
    sfu: { sessionId: 's'.repeat(64), trackName: id.slice(0, 64), mid: '0', channel: 'living', publishId: 'p'.repeat(64) },
    presence: { userId: id, displayName: 'ữ'.repeat(40), avatar: '🐺'.repeat(8), elo: 1500, status: 'in_match', roomCode: code },
    gmHost: null, gmPlayer: { code, userId: id.slice(0, 64), playerToken: 'p'.repeat(64) },
  };
  assert.ok(v8.serialize(att).length <= 2048, `${v8.serialize(att).length} bytes`);
});

// The Mayor's vote counts twice only when he casts it: a blank the engine casts for him counts once.
for (const [how, chiefVotes, hanged] of [['left to the clock', false, true], ['cast by the chief himself', true, false]] as const) {
  test(`table of 4, two real votes into one, the chief's blank ${how}: ${hanged ? 'hanged' : 'spared'}`, () => {
    const { mgr, m } = table(['a', 'b', 'd', 'e']);
    m.mayorId = 'e';
    for (const p of m.players) Object.assign(p, { isMayor: p.id === 'e', isAlive: true }); // whoever the night took
    const t = m.phaseEndsAt - 1000;
    for (const [voter, target] of [['a', 'b'], ['d', 'b'], ['b', 'd'], ...(chiefVotes ? [['e', CAMPFIRE_ABSTAIN_ID]] : [])]) {
      assert.ok(mgr.castVote('DROP', voter, target, t).ok);
    }
    mgr.tickRoom('DROP', m.phaseEndsAt + 1);
    assert.equal(m.players.find((p) => p.id === 'b')!.isAlive, !hanged);
    // every board is told: the rows, the crown's x2 and the ballots a reload or a rejoining client receives
    const view = mgr.getMatchViewForUser('DROP', 'd')!;
    assert.equal(view.announcement!.voteBreakdown!.find((r) => r.playerId === CAMPFIRE_ABSTAIN_ID)!.votes, chiefVotes ? 2 : 1);
    assert.equal(view.announcement!.votingMayorId, chiefVotes ? 'e' : null);
    assert.equal(m.publicLog!.rounds.at(-1)!.votes.find((v) => v.voterId === 'e')!.auto, chiefVotes ? undefined : true);
    assert.equal(/👑 x2/.test(mgr.getRoom('DROP')!.chatMessages.map((c) => c.text).join('\n')), chiefVotes);
  });
}
