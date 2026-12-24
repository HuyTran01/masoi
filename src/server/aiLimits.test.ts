// The four AI caps of /admin: stored with the settings, 0 = no limit, every cap hit named in the call log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAiSettingsPatch, createAiService, createLocalAiSource, DEFAULT_AI_SETTINGS, type AiSettings } from './aiService.ts';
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

test('without a login the caps can be neither read nor changed', async () => {
  const t = await setup();
  assert.equal((await t.req('GET', '/api/admin/ai')).status, 401);
  assert.equal((await t.req('PUT', '/api/admin/ai', { soloIpDailyLimit: 0 })).status, 401);
  assert.equal((await t.aiSource.getSettings()).soloIpDailyLimit, 400);
  assert.deepEqual(Object.keys((await t.req('GET', '/api/ai/status')).body), ['ok', 'solo']);
});
