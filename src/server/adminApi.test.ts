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

test('connection test hits an OpenAI-compatible endpoint, sends the key, reports errors without leaking it', async () => {
  const seen: { auth?: string; body?: any }[] = [];
  let mode: 'ok' | 'fail' = 'ok';
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body: JSON.parse(b || '{}') });
      if (mode === 'fail') {
        res.writeHead(500).end('boom sk-leaky-KEY-999');
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 11, completion_tokens: 4 } }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const { call } = setup();
    const token = await recoverToken(call);
    const KEY = 'sk-leaky-KEY-999';
    await call('PUT', '/api/admin/ai', { provider: 'openai', baseUrl: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`, model: 'x', apiKey: KEY }, { token });
    const ok = (await (await call('POST', '/api/admin/ai/test', {}, { token })).json()) as { ok: boolean };
    assert.equal(ok.ok, true);
    assert.equal(seen[0].auth, `Bearer ${KEY}`);
    assert.equal(seen[0].body.model, 'x');
    mode = 'fail';
    const bad = await (await call('POST', '/api/admin/ai/test', {}, { token })).text();
    assert.ok(!bad.includes(KEY));
    assert.equal(JSON.parse(bad).ok, false);
    await new Promise((r) => setTimeout(r, 20));
    const info = await (await call('GET', '/api/admin/ai', undefined, { token })).text();
    assert.ok(!info.includes(KEY));
    const parsed = JSON.parse(info) as { usage: { count: number; tokIn: number; lastError?: { msg: string } } };
    assert.equal(parsed.usage.count, 2);
    assert.equal(parsed.usage.tokIn, 11);
    assert.match(parsed.usage.lastError?.msg ?? '', /HTTP 500/);
  } finally {
    srv.close();
  }
});
