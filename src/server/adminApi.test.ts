import test from 'node:test';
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
