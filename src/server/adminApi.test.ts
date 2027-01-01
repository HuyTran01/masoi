import test from 'node:test';
import { recordMatchHistory } from './socialStore.ts';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiRouter } from './apiRouter.ts';
import { MemoryStateStore } from './stateStore.ts';
import { resolveClusterSessionSecret, signSessionToken } from './auth.ts';
import type { GoogleIdentity } from './googleAuth.ts';

const OWNER = 'huy132001@gmail.com';
const PW = 'correct-horse-battery';

function setup(env: { password?: string } = {}) {
  const store = new MemoryStateStore();
  const router = createApiRouter({
    store,
    isNetlify: false,
    persistRooms: false,
    disableRateLimits: true,
    adminEnv: () => env,
    verifyGoogleToken: async (t): Promise<GoogleIdentity | null> =>
      t === 'owner' ? { sub: '1', email: 'Huy132001@Gmail.com', emailVerified: true }
      : t === 'owner-unverified' ? { sub: '1', email: OWNER, emailVerified: false }
      : t === 'other' ? { sub: '2', email: 'attacker@gmail.com', emailVerified: true }
      : null,
  });
  const call = (method: string, path: string, body?: unknown, opts: { token?: string; ip?: string } = {}) =>
    router.handleRequest(
      new Request(`http://x${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      { clientIp: opts.ip ?? '1.1.1.1' }
    );
  return { store, call };
}

async function recoverToken(call: ReturnType<typeof setup>['call'], pw = PW): Promise<string> {
  const r = await call('POST', '/api/admin/recover', { idToken: 'owner', newPassword: pw });
  assert.equal(r.status, 200);
  return ((await r.json()) as { token: string }).token;
}

test('first password needs the recovery Google account (verified + matching email)', async () => {
  const { call, store } = setup();
  const st = (await (await call('GET', '/api/admin/status')).json()) as { configured: boolean; recoveryHint: string };
  assert.equal(st.configured, false);
  assert.ok(!st.recoveryHint.includes('huy132001'), 'recovery email is masked for anonymous callers');

  for (const idToken of ['other', 'owner-unverified', 'garbage']) {
    const r = await call('POST', '/api/admin/recover', { idToken, newPassword: PW });
    assert.equal(r.status, 403, idToken);
  }
  assert.equal((await call('POST', '/api/admin/recover', { idToken: 'owner', newPassword: 'short' })).status, 400);
  assert.equal((await call('POST', '/api/admin/login', { password: PW })).status, 401, 'nothing was set yet');

  const token = await recoverToken(call);
  assert.equal((await call('GET', '/api/admin/ai', undefined, { token })).status, 200);
  const login = await call('POST', '/api/admin/login', { password: PW });
  assert.equal(login.status, 200);
  assert.equal((await call('POST', '/api/admin/login', { password: PW + 'x' })).status, 401);

  const stored = JSON.stringify(await store.getJSON('admin/auth'));
  assert.ok(stored.includes('scrypt:') && !stored.includes(PW), 'only a scrypt hash is stored');
});

test('per-IP lock after repeated failures, then global lock when probed from many IPs', async () => {
  const { call } = setup();
  await recoverToken(call);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/admin/login', { password: 'nope-nope-nope' }, { ip: '9.9.9.9' })).status, 401);
  const locked = await call('POST', '/api/admin/login', { password: PW }, { ip: '9.9.9.9' });
  assert.equal(locked.status, 429, 'even the right password is refused while locked');
  assert.equal(((await locked.json()) as { code: string }).code, 'LOCKED');
  assert.equal((await call('POST', '/api/admin/login', { password: PW }, { ip: '8.8.8.8' })).status, 200, 'other IPs are unaffected');

  // 30 failures spread over many IPs trigger the global lock
  for (let i = 0; i < 30; i++) await call('POST', '/api/admin/login', { password: 'nope-nope-nope' }, { ip: `7.7.7.${i}` });
  assert.equal((await call('POST', '/api/admin/login', { password: PW }, { ip: '6.6.6.6' })).status, 429);
});

test('admin API rejects missing, player and forged tokens (even a player named admin)', async () => {
  const { call, store } = setup();
  const good = await recoverToken(call);
  const secret = await resolveClusterSessionSecret(store);
  const playerAdmin = signSessionToken({ userId: 'acc_admin_x', username: 'admin' }, secret);
  const playerWithAdminIds = signSessionToken({ userId: 'admin_root', username: '__admin__' }, secret);
  for (const [m, p] of [['GET', '/api/admin/ai'], ['PUT', '/api/admin/ai'], ['POST', '/api/admin/ai/test'], ['POST', '/api/admin/password']] as const) {
    for (const token of [undefined, 'junk', playerAdmin, playerWithAdminIds]) {
      assert.equal((await call(m, p, m === 'GET' ? undefined : {}, { token })).status, 401, `${m} ${p} ${token?.slice(0, 6)}`);
    }
  }
  // and the admin token is useless for player APIs
  assert.equal((await call('GET', '/api/accounts/me', undefined, { token: good })).status, 401);
});

test('password change needs the old password and revokes older tokens; emergency password works without Google', async () => {
  const { call } = setup({ password: 'emergency-secret-1' });
  assert.equal(((await (await call('GET', '/api/admin/status')).json()) as { configured: boolean }).configured, true);
  const em = await call('POST', '/api/admin/login', { password: 'emergency-secret-1' });
  assert.equal(em.status, 200);
  const old = ((await em.json()) as { token: string }).token;

  assert.equal((await call('POST', '/api/admin/password', { oldPassword: 'wrong-wrong-1', newPassword: PW }, { token: old })).status, 401);
  const ch = await call('POST', '/api/admin/password', { oldPassword: 'emergency-secret-1', newPassword: PW }, { token: old });
  assert.equal(ch.status, 200);
  const fresh = ((await ch.json()) as { token: string }).token;
  assert.equal((await call('GET', '/api/admin/ai', undefined, { token: old })).status, 401, 'old token revoked');
  assert.equal((await call('GET', '/api/admin/ai', undefined, { token: fresh })).status, 200);
  assert.equal((await call('POST', '/api/admin/login', { password: PW })).status, 200);
});

test('AI settings: API key is write-only and never appears in any response', async () => {
  const { call } = setup();
  const token = await recoverToken(call);
  const KEY = 'sk-super-secret-KEY-123456';
  const put = await call('PUT', '/api/admin/ai', { enabled: true, provider: 'openai', baseUrl: 'https://llm.example.com/v1', model: 'm1', apiKey: KEY, dailyLimit: 50 }, { token });
  assert.equal(put.status, 200);
  const texts = [
    await put.text(),
    await (await call('GET', '/api/admin/ai', undefined, { token })).text(),
    await (await call('GET', '/api/ai/status')).text(),
    await (await call('GET', '/api/admin/status')).text(),
  ];
  for (const t of texts) assert.ok(!t.includes(KEY) && !t.includes('super-secret'), 'key leaked');
  const got = JSON.parse(texts[1]) as { settings: { apiKeySet: boolean; apiKey?: string; dailyLimit: number } };
  assert.equal(got.settings.apiKeySet, true);
  assert.equal(got.settings.apiKey, undefined);
  assert.equal(got.settings.dailyLimit, 50);
  // omitted key = keep; empty string = clear
  await call('PUT', '/api/admin/ai', { model: 'm2' }, { token });
  assert.equal(((await (await call('GET', '/api/admin/ai', undefined, { token })).json()) as any).settings.apiKeySet, true);
  await call('PUT', '/api/admin/ai', { apiKey: '' }, { token });
  assert.equal(((await (await call('GET', '/api/admin/ai', undefined, { token })).json()) as any).settings.apiKeySet, false);
  // bad input
  assert.equal((await call('PUT', '/api/admin/ai', { provider: 'openai', baseUrl: 'http://evil.example.com' }, { token })).status, 400);
});

// Mock OpenAI-style server: behaviour switches per test, every request is recorded.
async function mockLlm() {
  const seen: { auth?: string; body?: any }[] = [];
  const state = { mode: 'ok' as 'ok' | 'http500' | 'html' | 'no-choices' | 'bad-json' | 'unauthorized' };
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body: JSON.parse(b || '{}') });
      const json = (o: unknown, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
      const chat = (content: string) => json({ choices: [{ message: { content } }], usage: { prompt_tokens: 11, completion_tokens: 4 } });
      if (state.mode === 'http500') return void res.writeHead(500).end('boom');
      if (state.mode === 'html') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>Example Domain</html>');
      if (state.mode === 'no-choices') return json({ hello: 'world' });
      if (state.mode === 'bad-json') return chat('Xin chào, tôi là AI, không phải JSON');
      if (state.mode === 'unauthorized') return json({ error: { message: 'Incorrect API key provided' } }, 401);
      chat('{"say":"Mình ở nhà cả đêm, đừng vu oan."}');
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return { seen, state, srv, url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1` };
}

type TestOut = { ok: boolean; error?: string; field?: string; sample?: string; model?: string; provider?: string; ms?: number };

test('Thử tests the FORM values (not the saved ones): real call, same JSON parser as bots, reasons for every failure, key never leaks', async () => {
  const llm = await mockLlm();
  try {
    const { call } = setup();
    const token = await recoverToken(call);
    const KEY = 'k-test-0123456789';
    const test = async (form: Record<string, unknown>) =>
      (await (await call('POST', '/api/admin/ai/test', form, { token })).json()) as TestOut;

    // nothing saved yet (Workers AI default, no binding in unit tests): form values still decide the outcome
    const good = await test({ provider: 'openai', baseUrl: llm.url, model: 'm-form', apiKey: KEY });
    assert.equal(good.ok, true);
    assert.equal(good.sample, 'Mình ở nhà cả đêm, đừng vu oan.');
    assert.equal(good.model, 'm-form');
    assert.equal(good.provider, 'openai');
    assert.equal(llm.seen.length, 1, 'exactly one real call');
    assert.equal(llm.seen[0].auth, `Bearer ${KEY}`);
    assert.equal(llm.seen[0].body.model, 'm-form');
    assert.match(JSON.stringify(llm.seen[0].body.messages), /Bình/, 'the real bot chat prompt is used');

    // invalid URLs are refused before any call, with the reason
    for (const baseUrl of ['not a url', 'http://evil.example/v1', 'ftp://x/v1']) {
      const r = await test({ provider: 'openai', baseUrl, model: 'm' });
      assert.equal(r.ok, false, baseUrl);
      assert.equal(r.field, 'baseUrl');
      assert.match(r.error ?? '', /URL/);
    }
    // host that does not exist: connection error, not a pass
    const down = await test({ provider: 'openai', baseUrl: 'http://127.0.0.1:1/v1', model: 'm' });
    assert.equal(down.ok, false);
    assert.match(down.error ?? '', /Không kết nối được/);
    assert.equal(llm.seen.length, 1);

    for (const [mode, re] of [
      ['http500', /HTTP 500/],
      ['html', /không phải API LLM/],
      ['no-choices', /không phải API LLM chuẩn OpenAI/],
      ['bad-json', /không đúng JSON/],
      ['unauthorized', /Key sai.*401.*Incorrect API key/],
    ] as const) {
      llm.state.mode = mode;
      const r = await test({ provider: 'openai', baseUrl: llm.url, model: 'm', apiKey: KEY });
      assert.equal(r.ok, false, mode);
      assert.match(r.error ?? '', re, mode);
      assert.ok(!JSON.stringify(r).includes(KEY), 'key leaked');
    }

    // nothing was saved by testing
    const saved = (await (await call('GET', '/api/admin/ai', undefined, { token })).json()) as { settings: { provider: string; baseUrl: string; apiKeySet: boolean } };
    assert.equal(saved.settings.provider, 'workers_ai');
    assert.equal(saved.settings.baseUrl, '');
    assert.equal(saved.settings.apiKeySet, false);

    // Workers AI selected but this server has no binding: Lỗi, not OK
    const wa = await test({ provider: 'workers_ai', model: '@cf/x/y' });
    assert.equal(wa.ok, false);
    assert.match(wa.error ?? '', /Workers AI/);

    // testing never pollutes the bot call log / counters (that log is for real bot calls), but its tokens are counted
    const info = await (await call('GET', '/api/admin/ai', undefined, { token })).text();
    assert.ok(!info.includes(KEY));
    const u = (JSON.parse(info) as { usage: { calls?: number; log?: unknown[]; tokIn: number; lastError?: unknown } }).usage;
    assert.equal(u.lastError, undefined, 'failed Thử runs show in the result box, not as the bots\' last error');
    assert.equal(u.calls ?? 0, 0);
    assert.equal((u.log ?? []).length, 0);
    assert.ok(u.tokIn >= 11);
  } finally {
    llm.srv.close();
  }
});

test('Lưu refuses an invalid URL for any provider (a junk URL cannot hide behind Workers AI)', async () => {
  const { call } = setup();
  const token = await recoverToken(call);
  for (const body of [
    { provider: 'openai', baseUrl: 'https://', model: 'm' },
    { provider: 'openai', baseUrl: 'http://evil.example/v1', model: 'm' },
    { provider: 'workers_ai', baseUrl: 'javascript:alert(1)' },
  ]) {
    const r = await call('PUT', '/api/admin/ai', body, { token });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(((await r.json()) as { field: string }).field, 'baseUrl');
  }
  const ok = await call('PUT', '/api/admin/ai', { provider: 'openai', baseUrl: 'http://localhost:11434/v1/', model: 'm' }, { token });
  assert.equal(ok.status, 200);
});

test('the admin form default model equals the server default (one source of truth by test)', async () => {
  const { readFileSync } = await import('node:fs');
  const { DEFAULT_WORKERS_AI_MODEL } = await import('./aiService.ts');
  const ui = readFileSync(new URL('../components/AdminPage.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes(`WORKERS_AI_DEFAULT_MODEL = '${DEFAULT_WORKERS_AI_MODEL}'`));
});

test('switching provider without a model does not keep the other provider\'s model id', async () => {
  const { call } = setup();
  const token = await recoverToken(call);
  await call('PUT', '/api/admin/ai', { provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'gpt-x' }, { token });
  const back = (await (await call('PUT', '/api/admin/ai', { provider: 'workers_ai', baseUrl: '' }, { token })).json()) as { settings: { model: string } };
  const { DEFAULT_WORKERS_AI_MODEL } = await import('./aiService.ts');
  assert.equal(back.settings.model, DEFAULT_WORKERS_AI_MODEL);
  assert.equal((await call('PUT', '/api/admin/ai', { provider: 'openai', baseUrl: 'http://localhost:11434/v1' }, { token })).status, 400, 'openai needs a model');
});

test('/api/ai/solo enforces per-IP daily ceiling (400/day) so one IP cannot drain shared quota', async () => {
  const { createAdminApi } = await import('./adminApi.ts');
  const { createAiService, createLocalAiSource } = await import('./aiService.ts');
  const store = new MemoryStateStore();
  const aiSource = createLocalAiSource(store);
  const ai = createAiService({ source: aiSource });
  let t = 1_700_000_000_000;
  const admin = createAdminApi({
    store,
    getSessionSecret: async () => 'test-secret-0123456789abcdef',
    aiSource,
    ai,
    workersAiAvailable: false,
    verifyGoogleToken: async () => null,
    now: () => t,
    withAccountsLock: (fn) => fn(),
  });
  let got429 = false;
  for (let i = 0; i < 405; i++) {
    if (i > 0 && i % 50 === 0) t += 65_000; // stay in same UTC day, reset 1-min window
    const r = await admin.handle(new Request('http://x/api/ai/solo', { method: 'POST', body: '{}' }), '/api/ai/solo', 'POST', '1.1.1.1');
    assert.ok(r);
    if (r.status === 429) {
      got429 = true;
      assert.equal(i, 400, `expected 429 on 401st call, got at ${i}`);
      break;
    }
    assert.equal(r.status, 400);
  }
  assert.equal(got429, true, 'expected 429 after 400 solo calls from one IP in a day');
});

test('admin accounts API: auth guard, no secret leakage, search ?q=, delete + full cleanup', async () => {
  const { call, store } = setup({ password: 'admin-test-secret-1' });

  // Register 3 players
  const reg = async (username: string, displayName: string) => {
    const r = await call('POST', '/api/accounts/register', { username, password: 'player-pw-123', displayName });
    assert.equal(r.status, 200);
    return (await r.json()) as { token: string; account: { id: string; username: string; displayName: string } };
  };
  const target = await reg('qtoast8pwqt', 'Toast Test');
  const keep = await reg('keepme_test', 'Keep Me');
  const third = await reg('other_user', 'Other User');

  // Friend target <-> keep, pending request target -> third, match history for target & keep
  const fr1 = await call('POST', '/api/social/friends/request', { sender: { userId: target.account.id, displayName: 'Toast Test', avatar: '🐺' }, targetUserId: keep.account.id }, { token: target.token });
  const fr1Data = (await fr1.json()) as { request: { id: string } };
  await call('POST', '/api/social/friends/respond', { userId: keep.account.id, requestId: fr1Data.request.id, decision: 'accept' }, { token: keep.token });
  await call('POST', '/api/social/friends/request', { sender: { userId: target.account.id, displayName: 'Toast Test', avatar: '🐺' }, targetUserId: third.account.id }, { token: target.token });

  for (const [ownerId, roleId] of [[target.account.id, 'seer'], [keep.account.id, 'villager']]) {
    await recordMatchHistory(store, { ownerId, mode: 'ai_practice', biome: 'san_dinh', roleId, faction: 'villagers', won: true, eloDelta: 0, rounds: 3, playerCount: 6, createdAt: Date.now() });
  }

  // Unauthenticated / player token -> 401
  assert.equal((await call('GET', '/api/admin/accounts')).status, 401);
  assert.equal((await call('GET', '/api/admin/accounts', undefined, { token: target.token })).status, 401);
  assert.equal((await call('DELETE', `/api/admin/accounts/${target.account.id}`)).status, 401);
  assert.equal((await call('DELETE', `/api/admin/accounts/${target.account.id}`, undefined, { token: target.token })).status, 401);

  const adminToken = ((await (await call('POST', '/api/admin/login', { password: 'admin-test-secret-1' })).json()) as { token: string }).token;

  // List all: no passwordHash/salt/scrypt leaked
  const listRes = await call('GET', '/api/admin/accounts', undefined, { token: adminToken });
  assert.equal(listRes.status, 200);
  const listText = await listRes.text();
  assert.equal(listText.includes('passwordHash'), false);
  assert.equal(listText.includes('scrypt:'), false);
  assert.equal(listText.includes('salt'), false);
  const listData = JSON.parse(listText) as { ok: boolean; total: number; accounts: Array<{ id: string; username: string }> };
  assert.equal(listData.ok, true);
  assert.equal(listData.total, 3);

  // Search ?q= filters by username/displayName/id
  const searchRes = await call('GET', '/api/admin/accounts?q=qtoast', undefined, { token: adminToken });
  const searchData = (await searchRes.json()) as { total: number; accounts: Array<{ username: string }> };
  assert.equal(searchData.total, 1);
  assert.equal(searchData.accounts[0].username, 'qtoast8pwqt');

  // Invalid ID -> 400; missing ID -> 404
  assert.equal((await call('DELETE', '/api/admin/accounts/bad!id', undefined, { token: adminToken })).status, 400);
  assert.equal((await call('DELETE', '/api/admin/accounts/acc_does_not_exist', undefined, { token: adminToken })).status, 404);

  // Delete target account
  const delRes = await call('DELETE', `/api/admin/accounts/${target.account.id}`, undefined, { token: adminToken });
  assert.equal(delRes.status, 200);
  assert.equal(((await delRes.json()) as { ok: boolean }).ok, true);

  // Deleting again -> 404
  assert.equal((await call('DELETE', `/api/admin/accounts/${target.account.id}`, undefined, { token: adminToken })).status, 404);

  // Old token rejected, login fails, removed from leaderboard
  assert.equal((await call('GET', '/api/accounts/me', undefined, { token: target.token })).status, 404);
  assert.equal((await call('GET', `/api/social/overview?userId=${target.account.id}`, undefined, { token: target.token })).status, 401);
  assert.equal((await call('POST', '/api/accounts/login', { username: 'qtoast8pwqt', password: 'player-pw-123' })).status, 401);

  const lb = (await (await call('GET', '/api/accounts/list')).json()) as { total: number };
  assert.equal(lb.total, 2, 'deleted account left the board: keep + third remain');

  // Friendships, pending requests, match history cleaned up; keepme_test intact
  const keepOverview = (await (await call('GET', `/api/social/overview?userId=${keep.account.id}`, undefined, { token: keep.token })).json()) as { friends: unknown[] };
  assert.equal(keepOverview.friends.length, 0);
  const thirdOverview = (await (await call('GET', `/api/social/overview?userId=${third.account.id}`, undefined, { token: third.token })).json()) as { incomingRequests: unknown[] };
  assert.equal(thirdOverview.incomingRequests.length, 0);

  const targetMatches = (await store.getJSON<Array<{ ownerId: string }>>('matches/history')) ?? [];
  assert.equal(targetMatches.some((m) => m.ownerId === target.account.id), false);
  assert.equal(targetMatches.some((m) => m.ownerId === keep.account.id), true);
});

test('Netlify (a new router for every request): one Solo AI call costs one unit of the daily limit, not a chunk of five', async () => {
  const llm = await mockLlm();
  try {
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { enabled: true, solo: true, provider: 'openai', baseUrl: llm.url, model: 'm', apiKey: '', dailyLimit: 10 });
    const view = { kind: 'vote', lang: 'vi', round: 1, self: { id: 'a', roleId: 'villager' }, players: [{ id: 'a', name: 'An', alive: true }, { id: 'b', name: 'Binh', alive: true }], chat: [] };
    for (let i = 0; i < 3; i++) {
      const router = createApiRouter({ store, isNetlify: true, persistRooms: false });
      await router.handleRequest(new Request('http://x/api/ai/solo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ view }) }), { clientIp: '1.1.1.1' });
    }
    assert.equal(llm.seen.length, 3);
    assert.equal((await store.getJSON<{ count: number }>('admin/ai_usage'))!.count, 3);
  } finally {
    llm.srv.close();
  }
});

test('/api/ai/solo takes the view of a big table late in a match, and still has a ceiling', async () => {
  const llm = await mockLlm();
  try {
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { enabled: true, solo: true, provider: 'openai', baseUrl: llm.url, model: 'm', apiKey: '', dailyLimit: 10 });
    const view = { kind: 'vote', lang: 'vi', round: 1, self: { id: 'a', roleId: 'villager' }, players: [{ id: 'a', name: 'An', alive: true }, { id: 'b', name: 'Binh', alive: true }], chat: [] };
    const router = createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true });
    const send = (pad: number) => router.handleRequest(new Request('http://x/api/ai/solo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ view, pad: 'x'.repeat(pad) }) }), { clientIp: '1.1.1.1' });
    await send(80_000);
    assert.equal(llm.seen.length, 1, 'an 80 KB request reaches the model');
    assert.equal((await send(120_000)).status, 400);
    assert.equal(llm.seen.length, 1);
  } finally {
    llm.srv.close();
  }
});
