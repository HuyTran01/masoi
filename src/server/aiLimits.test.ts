// The four AI caps of /admin: stored with the settings, 0 = no limit, every cap hit named in the call log.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { aiNetHash, applyAiSettingsPatch, createAiService, createLocalAiSource, DEFAULT_AI_SETTINGS, type AiSettings, type AiWho } from './aiService.ts';
import { createRealtimeCore, WS_OPEN } from './realtimeCore.ts';
import { createAdminApi } from './adminApi.ts';
import { MemoryStateStore } from './stateStore.ts';

const flush = () => new Promise((r) => setImmediate(r));
const ON = { ...DEFAULT_AI_SETTINGS, enabled: true };

async function setup(settings: Partial<AiSettings> = {}) {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...ON, ...settings });
  const aiSource = createLocalAiSource(store);
  const ai = createAiService({ source: aiSource, runWorkersAi: async () => ({ response: '{}' }) });
  const admin = createAdminApi({
    store,
    getSessionSecret: async () => 'test-secret-0123456789abcdef',
    aiSource,
    ai,
    workersAiAvailable: true,
    verifyGoogleToken: async () => null,
    now: () => 1_700_000_000_000,
    withAccountsLock: (fn) => fn(),
  });
  const req = async (method: string, path: string, body?: unknown, ip = '1.1.1.1') => {
    const r = (await admin.handle(new Request(`http://x${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), path, method, ip))!;
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  const log = async () => {
    await flush();
    return (await aiSource.getUsage()).log ?? [];
  };
  return { store, aiSource, ai, req, log };
}

test('two new caps default to 40 and 400; a config saved before them keeps everything it had', async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { enabled: true, model: 'm', dailyLimit: 5000, perMatchLimit: 7 });
  const s = await createLocalAiSource(store).getSettings();
  assert.deepEqual([s.chatReplyLimit, s.soloIpDailyLimit, s.dailyLimit, s.perMatchLimit, s.model], [40, 400, 5000, 7, 'm']);
});

test('the server checks every cap it is sent: nothing odd turns into 0, which would mean no limit', () => {
  const prev = { ...ON, dailyLimit: 50, perMatchLimit: 50, chatReplyLimit: 50, soloIpDailyLimit: 50 };
  const keys = ['dailyLimit', 'perMatchLimit', 'chatReplyLimit', 'soloIpDailyLimit'] as const;
  for (const k of keys) {
    for (const bad of ['', '0', null, false, -1, NaN, Infinity, [], {}]) {
      assert.equal((applyAiSettingsPatch(prev, { [k]: bad }) as AiSettings)[k], 50, `${k} <- ${String(bad)}`);
    }
    assert.equal((applyAiSettingsPatch(prev, { [k]: 0 }) as AiSettings)[k], 0, k);
    assert.equal((applyAiSettingsPatch(prev, { [k]: 0.5 }) as AiSettings)[k], 1, k);
    assert.ok((applyAiSettingsPatch(prev, { [k]: 1e12 }) as AiSettings)[k] <= 100000, k);
  }
});

test('0 means no limit in all four', async () => {
  const t = await setup({ dailyLimit: 0, perMatchLimit: 0, chatReplyLimit: 0, soloIpDailyLimit: 0 });
  for (let i = 0; i < 30; i++) assert.ok('c' in (await t.ai.acquire('online', 'm')), `call ${i}`);
  assert.equal(t.ai.chatAllowed('m', 10_000), true);
  for (let i = 0; i < 450; i++) {
    // A new admin handler would reset the per-minute guard; use many minutes' worth of IPs instead.
    if (i % 50 === 0) assert.equal((await t.req('POST', '/api/ai/solo', { replyN: 10_000 }, `ip${i}`)).status, 400);
  }
});

test('0 per network means no daily ceiling for one network', async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...ON, soloIpDailyLimit: 0 });
  const aiSource = createLocalAiSource(store);
  let t = 1_700_000_000_000;
  const admin = createAdminApi({ store, getSessionSecret: async () => 's'.repeat(32), aiSource, ai: createAiService({ source: aiSource }), workersAiAvailable: false, verifyGoogleToken: async () => null, now: () => t, withAccountsLock: (fn) => fn() });
  for (let i = 0; i < 450; i++) {
    if (i % 50 === 0) t += 65_000;
    const r = await admin.handle(new Request('http://x/api/ai/solo', { method: 'POST', body: '{}' }), '/api/ai/solo', 'POST', '1.1.1.1');
    assert.equal(r!.status, 400, `call ${i}`);
  }
});

test('every cap hit is one row in the log that names the cap, counted, and not a model call', async () => {
  const daily = await setup({ dailyLimit: 1 });
  for (let i = 0; i < 6; i++) await daily.ai.acquire('online');
  await daily.ai.decide({ kind: 'vote', candidates: ['a'] } as never, 'online');
  await daily.ai.decide({ kind: 'vote', candidates: ['a'] } as never, 'online');
  let rows = await daily.log();
  assert.deepEqual(rows.map((r) => [r.cap, r.n]), [['daily', 2]]);
  assert.equal((await daily.aiSource.getUsage()).calls ?? 0, 0);

  const match = await setup({ perMatchLimit: 5, chatReplyLimit: 2 });
  await match.ai.warm();
  assert.equal(match.ai.chatAllowed('m', 1), true);
  for (let i = 0; i < 3; i++) assert.equal(match.ai.chatAllowed('m', 2), false);
  for (let i = 0; i < 3; i++) await match.ai.acquire('online', 'm');
  assert.equal(match.ai.chatAllowed('m', 0), false, '60% of the match share is spent');
  for (let i = 0; i < 2; i++) await match.ai.acquire('online', 'm');
  await match.ai.decide({ kind: 'vote', candidates: ['a'] } as never, 'online', 'm');
  rows = await match.log();
  assert.deepEqual(rows.map((r) => [r.cap, r.n ?? 1]), [['chat', 3], ['share', 1], ['match', 1]]);
});

test('Solo: the server applies the chat cap and the network cap, and both show in the log', async () => {
  const t = await setup({ chatReplyLimit: 2, soloIpDailyLimit: 3 });
  for (let i = 0; i < 10; i++) {
    const r = await t.req('POST', '/api/ai/solo', { replyN: 2 });
    assert.deepEqual([r.status, r.body.code], [200, 'CHAT_LIMIT']);
  }
  // Those cost the network nothing: all three are still there.
  for (let i = 0; i < 3; i++) assert.equal((await t.req('POST', '/api/ai/solo', { replyN: 1 })).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await t.req('POST', '/api/ai/solo', {})).status, 429);
  assert.deepEqual((await t.log()).map((r) => [r.cap, r.mode, r.n]), [['chat', 'solo', 10], ['ip', 'solo', 4]]);
});

test('a value that cannot be read as text is bad input, not a server error', async () => {
  const t = await setup();
  const trap = { toString: 1, valueOf: 1 };
  const view = { kind: 'chat', lang: 'vi', round: 1, self: { id: 'a', name: 'A', roleId: 'villager' }, players: [{ id: 'a', name: 'A', alive: true }], chat: [] };
  for (const bad of [{ round: trap }, { history: [trap] }, { chat: [{ from: 'A', text: trap }] }, { players: [{ id: 'a', name: trap, alive: true }] }, { self: trap }])
    assert.equal((await t.req('POST', '/api/ai/solo', { view: { ...view, ...bad } })).status, 400, JSON.stringify(bad));
});

test('without a login the caps can be neither read nor changed', async () => {
  const t = await setup();
  assert.equal((await t.req('GET', '/api/admin/ai')).status, 401);
  assert.equal((await t.req('PUT', '/api/admin/ai', { soloIpDailyLimit: 0 })).status, 401);
  assert.equal((await t.aiSource.getSettings()).soloIpDailyLimit, 400);
  assert.deepEqual(Object.keys((await t.req('GET', '/api/ai/status')).body), ['ok', 'solo']);
});

// ---------- one network cannot spend the whole day (Online) ----------

/** A room as in production: its own service, the counters in the shared store. Returns how many calls it got. */
async function room(source: ReturnType<typeof createLocalAiSource>, who: AiWho, asks: number) {
  const ai = createAiService({ source });
  let got = 0;
  for (let i = 0; i < asks; i++) if ('c' in (await ai.acquire('online', who))) got++;
  return { ai, got };
}
async function counted(settings: Partial<AiSettings>) {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...ON, ...settings });
  return { store, source: createLocalAiSource(store) };
}
const tenRooms = async (source: ReturnType<typeof createLocalAiSource>, net?: string) => {
  const got = await Promise.all(Array.from({ length: 10 }, (_, i) => room(source, { key: `R${i}:1`, ...(net ? { net } : {}) }, 30)));
  return got.reduce((n, r) => n + r.got, 0);
};

test('ten rooms from one network stop at a third of the day by default, and another network still plays', async () => {
  const before = await counted({ dailyLimit: 240 });
  assert.equal(await tenRooms(before.source), 240, 'with no network named, one person drains the day');
  const t = await counted({ dailyLimit: 240 });
  assert.equal(await tenRooms(t.source, 'netA'), 80);
  assert.equal((await room(t.source, { key: 'other:1', net: 'netB' }, 30)).got, 30);
  const u = await t.source.getUsage();
  assert.deepEqual(u.nets, { netA: 80, netB: 30 });
  await flush();
  assert.ok((u.log ?? []).some((r) => r.cap === 'net') === false, 'acquire alone logs nothing; decide() does');
});

test('the network cap: unset is a third, 0 is none, a number is itself', async () => {
  for (const [netDailyLimit, want] of [[undefined, 80], [0, 240], [25, 25]] as const) {
    const t = await counted({ dailyLimit: 240, ...(netDailyLimit === undefined ? {} : { netDailyLimit }) });
    assert.equal(await tenRooms(t.source, 'netA'), want, String(netDailyLimit));
  }
  const prev = { ...ON, netDailyLimit: 30 };
  for (const bad of ['', '0', false, -1, NaN, [], {}]) assert.equal((applyAiSettingsPatch(prev, { netDailyLimit: bad }) as AiSettings).netDailyLimit, 30, String(bad));
  assert.equal((applyAiSettingsPatch(prev, { netDailyLimit: 0 }) as AiSettings).netDailyLimit, 0);
  assert.equal('netDailyLimit' in (applyAiSettingsPatch(prev, { netDailyLimit: null }) as AiSettings), false, 'null = back to a third');
  assert.equal('netDailyLimit' in DEFAULT_AI_SETTINGS, false);
});

test('the counts live in the usage row: a room or the hub waking up does not start over, and it is one write per claim', async () => {
  const t = await counted({ dailyLimit: 600, netDailyLimit: 40, perMatchLimit: 20 });
  assert.equal((await room(t.source, { key: 'A:1', net: 'n' }, 25)).got, 20, 'per match');
  assert.equal((await room(t.source, { key: 'A:1', net: 'n' }, 25)).got, 0, 'the room woke: the match is still spent');
  const woken = createLocalAiSource(t.store);
  assert.equal((await room(woken, { key: 'B:1', net: 'n' }, 25)).got, 20);
  assert.equal((await room(woken, { key: 'C:1', net: 'n' }, 25)).got, 0, 'the hub woke: the network is still spent');
  const writes = async (who: AiWho) => {
    const c = await counted({ dailyLimit: 600 });
    let n = 0;
    const set = c.store.setJSON.bind(c.store);
    c.store.setJSON = ((k: string, v: unknown) => (n++, set(k, v))) as typeof c.store.setJSON;
    await room(c.source, who, 12);
    return n;
  };
  assert.equal(await writes({ key: 'X:1', net: 'n' }), await writes({}));
});

test('the chat share of a match is remembered across a wake-up too', async () => {
  const t = await counted({ perMatchLimit: 20 });
  assert.equal((await room(t.source, { key: 'A:1' }, 12)).got, 12);
  const woke = await room(t.source, { key: 'A:1' }, 1);
  assert.equal(woke.ai.chatAllowed('A:1'), false);
});

test('a full list of networks drops the quietest one, never the lot (Online and Solo)', async () => {
  const t = await counted({ dailyLimit: 0, netDailyLimit: 100 });
  const ai = createAiService({ source: t.source });
  for (let i = 0; i < 100; i++) await ai.acquire('online', { key: 'heavy:1', net: 'heavy' });
  for (let i = 0; i < 2100; i++) await t.source.claim(1, { in: 0, out: 0 }, { net: `n${i}`, key: `m${i}` });
  const u = await t.source.getUsage();
  assert.ok(Object.keys(u.nets!).length <= 2000 && Object.keys(u.matches!).length <= 2000);
  assert.equal(u.nets!.heavy, 100);
  assert.equal((await t.source.claim(5, { in: 0, out: 0 }, { net: 'heavy', key: 'again:1' })).granted, 0);
  for (let i = 0; i < 100; i++) await t.source.countSolo('solo-heavy');
  for (let i = 0; i < 2100; i++) await t.source.countSolo(`s${i}`);
  assert.equal(await t.source.countSolo('solo-heavy'), 101);
});

test('Solo per network is counted in the same row, without the address', async () => {
  const t = await setup({ soloIpDailyLimit: 3 });
  for (let i = 0; i < 3; i++) assert.equal((await t.req('POST', '/api/ai/solo', {}, '203.0.113.77')).status, 400);
  assert.equal((await t.req('POST', '/api/ai/solo', {}, '203.0.113.77')).status, 429);
  const u = await t.aiSource.getUsage();
  assert.deepEqual(Object.values(u.solo!), [4]);
  assert.doesNotMatch(JSON.stringify(u), /203\.0\.113/);
});

test('Online: the match keeps a hash of its starter\'s network, and every call is counted on it', async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...ON, netDailyLimit: 1 }); // roles are random: two calls is all some deals make
  const core = createRealtimeCore({ store, disableRateLimits: true, ai: { runWorkersAi: async () => ({ response: '{}' }) } });
  await core.ready;
  const sock = { readyState: WS_OPEN, send() {}, close() {} };
  const h = core.onConnection(sock, '198.51.100.9');
  const send = (o: Record<string, unknown>) => h.onMessage(JSON.stringify({ code: 'NET1', ...o }));
  await send({ type: 'room:join', user: { id: 'usr_host', name: 'Host' } });
  await send({ type: 'room:fill_bots' });
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() }); // the bots think for seconds before they ask
  // A fixed deal: some random ones make a single AI call in the ticks below, and the cap is never reached.
  const random = Math.random;
  let seed = 7;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  await send({ type: 'room:start' });
  await send({ type: 'room:gate_ready', gate: 'start', round: 1 });
  const match = core.roomManager.getMatchState('NET1')!;
  assert.ok(match.aiRef?.net);
  assert.doesNotMatch(JSON.stringify(core.roomManager.exportAllSnapshots()), /198\.51\.100/);
  assert.notEqual(match.aiRef!.net, aiNetHash('198.51.100.9', 'another secret'));
  assert.doesNotMatch(JSON.stringify(core.roomManager.getMatchViewForUser('NET1', 'usr_host')), new RegExp(match.aiRef!.net!));
  for (let i = 0; i < 160; i++) {
    // the only person stays alive whatever the night rolls: their lines are what certainly costs calls
    core.roomManager.getMatchState('NET1')!.players.find((p) => p.id === 'usr_host')!.isAlive = true;
    for (let j = 0; j < 4; j++) await flush();
    mock.timers.tick(500);
    if (i % 10 === 5) await send({ type: 'room:chat', message: { id: `c${i}`, text: `ai là sói vậy ${i}?` } });
    // the phase is over now, not at a future time: chat lines and the day they belong to share one clock
    if (i % 20 === 19) {
      core.roomManager.getMatchState('NET1')!.phaseEndsAt = Date.now();
      await core.tick(Date.now());
    }
  }
  mock.timers.reset();
  Math.random = random; // seeded to the end: who talks and when is random too
  const u = await core.aiSource.getUsage();
  assert.equal(u.nets?.[match.aiRef!.net!], 1);
  assert.ok((u.log ?? []).some((r) => r.cap === 'net'), JSON.stringify(u.log));
  core.closeAll();
});

test('a claim made just as a settings read lands is not mistaken for an empty budget', async () => {
  const t = await counted({});
  for (let k = 0; k < 12; k++) {
    const ai = createAiService({ source: t.source });
    void ai.warm();
    // arrive k microtasks later: one of these falls after the read set the settings and before it is cleared away
    for (let j = 0; j < k; j++) await null;
    assert.ok('c' in (await ai.acquire('solo')), `after ${k} steps`);
  }
});

test("a head is waited for at least 20 s when it reasons; only an answer a person waits for is asked without reasoning", async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...ON, provider: 'openai', baseUrl: 'http://ai.gia/v1', model: 'gia', timeoutMs: 6000 });
    const efforts: string[] = [];
    const fetchImpl = (async (_u: unknown, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body));
      efforts.push(sent.reasoning_effort ?? '');
      if (sent.reasoning_effort === 'low') assert.equal(sent.max_tokens, 4000);
      await new Promise((r) => setTimeout(r, 15_000));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"say":"ừ","vote":"Bo"}' } }] }), { status: 200 });
    }) as typeof fetch;
    const ai = createAiService({ source: createLocalAiSource(store), fetchImpl });
    const players = ['An', 'Bo', 'Cy'].map((name, i) => ({ id: `p${i}`, name, alive: true }));
    const facts = { phase: 'day_voting', deaths: [], rounds: [], said: [] };
    const turn = (why: string, due?: boolean) => ({ kind: 'chat', lang: 'vi', round: 1, self: { id: 'p0', name: 'An', roleId: 'villager' }, players, chat: [], facts, turn: { why, ...(due ? { due } : {}) } }) as never;
    const ask = async (view: never) => {
      const d = ai.decide(view, 'online');
      for (let i = 0; i < 20; i++) await flush();
      mock.timers.tick(15_500);
      return d;
    };
    assert.equal((await ask(turn('vote')) as { vote?: string } | null)?.vote, 'p1', 'the ballot was dropped');
    await ask(turn('last'));
    await ask(turn('free'));
    await ask(turn('line', true));
    const waiting = turn('line', true) as unknown as { turn: { waiting?: boolean } };
    waiting.turn.waiting = true;
    await ask(waiting as never);
    assert.deepEqual(efforts, ['low', 'low', 'low', 'low', 'none']);
    // the talk after the match is reasoned over too, and waited for as long
    const over = turn('free') as unknown as { turn?: unknown; facts?: unknown; after?: unknown };
    delete over.turn;
    over.after = { hook: { t: 'found_out', who: 'p1' }, winner: 'villagers', roles: { p0: 'villager', p1: 'werewolf', p2: 'villager' } };
    assert.ok(await ask(over as never), 'the after-match line was dropped');
    assert.equal(efforts.at(-1), 'low');
  } finally {
    mock.timers.reset();
  }
});
