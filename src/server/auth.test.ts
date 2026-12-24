import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  hashPassword,
  hashPasswordAsync,
  verifyPassword,
  verifyPasswordAsync,
  needsPasswordRehash,
  getDefaultSeedAccounts,
  loadAccountsFromStore,
  DEMO_ACCOUNT_IDS,
  DRAFT_ACCOUNT_IDS,
  signSessionToken,
  verifySessionToken,
  extractBearerToken,
  readAccountsDb,
  writeAccountsDb,
  toPublicAccount,
  DatabaseAccountRecord,
} from './auth';
import { MemoryStateStore } from './stateStore.ts';
import { verifyGoogleIdToken } from './googleAuth.ts';
import { createApiRouter } from './apiRouter.ts';

test('hashPassword uses salted scrypt and generates unique hashes per call', () => {
  const h1 = hashPassword('strongPass123!');
  const h2 = hashPassword('strongPass123!');
  assert.ok(h1.startsWith('scrypt:'), 'hash must use scrypt prefix');
  assert.notEqual(h1, h2, 'unique random salt must yield distinct hashes');
  assert.equal(verifyPassword('strongPass123!', h1), true);
  assert.equal(verifyPassword('strongPass123!', h2), true);
  assert.equal(verifyPassword('wrongPass', h1), false);
  assert.equal(needsPasswordRehash(h1), false);
});

test('verifyPassword strictly rejects hardcoded masked-dot bypass and empty inputs', () => {
  const hash = hashPassword('werewolf2026');
  assert.equal(verifyPassword('••••••••', hash), false);
  assert.equal(verifyPassword('', hash), false);
  assert.equal(verifyPassword('werewolf2026', ''), false);
  assert.equal(verifyPassword('werewolf2026', 'scrypt:badformat'), false);
});

test('verifyPassword supports safe migration from legacy SHA-256 hashes', () => {
  const legacyHash = crypto
    .createHash('sha256')
    .update('werewolf3d_salt_v1:oldsecret99')
    .digest('hex');

  assert.equal(needsPasswordRehash(legacyHash), true);
  assert.equal(verifyPassword('oldsecret99', legacyHash), true);
  assert.equal(verifyPassword('••••••••', legacyHash), false);
  assert.equal(verifyPassword('wrongsecret', legacyHash), false);
});

test('signSessionToken and verifySessionToken validate signatures, tamper attempts, and expiry', () => {
  const secret = 'unit_test_secret_key_for_werewolf_3d_hmac_256';
  const token = signSessionToken(
    { userId: 'acc_alice', username: 'AliceDev' },
    secret,
    60_000
  );

  const payload = verifySessionToken(token, secret);
  assert.ok(payload, 'valid token should decode');
  assert.equal(payload?.userId, 'acc_alice');
  assert.equal(payload?.username, 'alicedev');

  // Wrong secret must fail
  assert.equal(verifySessionToken(token, 'different_secret_key_1234567890'), null);

  // Tampered payload must fail
  const [, sig] = token.split('.');
  const fakePayload = Buffer.from(
    JSON.stringify({ userId: 'acc_admin', username: 'huy132001', iat: Date.now(), exp: Date.now() + 60_000 })
  ).toString('base64url');
  assert.equal(verifySessionToken(`${fakePayload}.${sig}`, secret), null);

  // Expired token must fail
  const expiredToken = signSessionToken({ userId: 'acc_old', username: 'old' }, secret, -1000);
  assert.equal(verifySessionToken(expiredToken, secret), null);

  // extractBearerToken parses valid headers only
  assert.equal(extractBearerToken(`Bearer ${token}`), token);
  assert.equal(extractBearerToken(`bearer   ${token}  `), token);
  assert.equal(extractBearerToken('Basic abc123'), null);
  assert.equal(extractBearerToken(undefined), null);
});

test('readAccountsDb and writeAccountsDb persist >60 accounts without truncation and strip passwordHash', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'werewolf-auth-test-'));
  const dbPath = path.join(tmpDir, 'accounts.json');
  try {
    const accounts: DatabaseAccountRecord[] = [];
    const now = Date.now();
    for (let i = 0; i < 65; i++) {
      accounts.push({
        id: `acc_${i}`,
        username: `player_${i}`,
        passwordHash: `scrypt:salt${i}:deadbeef`,
        displayName: `Player ${i}`,
        avatar: '🐺',
        region: 'VN',
        elo: 1500 + i,
        matchesPlayed: i,
        wins: Math.floor(i / 2),
        createdAt: now,
        updatedAt: now,
      });
    }

    writeAccountsDb(dbPath, accounts);
    const loaded = readAccountsDb(dbPath);
    assert.equal(loaded.length, 65, 'Must not silently truncate at 50 accounts');
    assert.equal(loaded[64].username, 'player_64');

    const pub = toPublicAccount(loaded[0]) as unknown as Record<string, unknown>;
    assert.equal('passwordHash' in pub, false, 'Public account must never expose passwordHash');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('hashPasswordAsync and verifyPasswordAsync support scrypt, legacy SHA-256, and reject invalid inputs', async () => {
  const h1 = await hashPasswordAsync('asyncSecret99!');
  const h2 = await hashPasswordAsync('asyncSecret99!');
  assert.ok(h1.startsWith('scrypt:'));
  assert.notEqual(h1, h2);
  assert.equal(await verifyPasswordAsync('asyncSecret99!', h1), true);
  assert.equal(await verifyPasswordAsync('wrongSecret', h1), false);
  assert.equal(await verifyPasswordAsync('', h1), false);
  assert.equal(await verifyPasswordAsync('asyncSecret99!', 'scrypt:malformed'), false);

  const legacyHash = crypto
    .createHash('sha256')
    .update('werewolf3d_salt_v1:legacyAsync1')
    .digest('hex');
  assert.equal(await verifyPasswordAsync('legacyAsync1', legacyHash), true);
  assert.equal(await verifyPasswordAsync('wrongLegacy', legacyHash), false);
});

test('getDefaultSeedAccounts is empty unless SEED_DEMO_ACCOUNTS=1, whatever NODE_ENV is', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSeed = process.env.SEED_DEMO_ACCOUNTS;
  try {
    delete process.env.SEED_DEMO_ACCOUNTS;
    for (const env of ['production', 'development', undefined]) {
      if (env === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = env;
      assert.deepEqual(getDefaultSeedAccounts(), []);
    }

    process.env.SEED_DEMO_ACCOUNTS = '1';
    assert.ok(getDefaultSeedAccounts().length > 0);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevSeed === undefined) delete process.env.SEED_DEMO_ACCOUNTS;
    else process.env.SEED_DEMO_ACCOUNTS = prevSeed;
  }
});

test('loadAccountsFromStore purges legacy demo accounts and persists the purge', async () => {
  const prev = process.env.SEED_DEMO_ACCOUNTS;
  delete process.env.SEED_DEMO_ACCOUNTS;
  try {
    const store = new MemoryStateStore();
    process.env.SEED_DEMO_ACCOUNTS = '1';
    const demo = getDefaultSeedAccounts();
    delete process.env.SEED_DEMO_ACCOUNTS;
    assert.ok(demo.every((a) => DEMO_ACCOUNT_IDS.includes(a.id)));
    await store.setJSON('accounts/list', [
      ...demo,
      { ...demo[0], id: DRAFT_ACCOUNT_IDS[0], username: 'draft' },
      { ...demo[0], id: 'acc_real', username: 'real' },
    ]);
    const loaded = await loadAccountsFromStore(store);
    assert.deepEqual(loaded.map((a) => a.id), ['acc_real']);
    assert.equal(((await store.getJSON<unknown[]>('accounts/list')) || []).length, 1);
  } finally {
    if (prev === undefined) delete process.env.SEED_DEMO_ACCOUNTS;
    else process.env.SEED_DEMO_ACCOUNTS = prev;
  }
});

// ---------------------------------------------------------------------------
// Google sign-in
// ---------------------------------------------------------------------------
async function makeGoogleSigner(kid = 'k1') {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid };
  const b64 = (o: unknown) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  const sign = async (payload: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid }) => {
    const data = `${b64(header)}.${b64(payload)}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString('base64url')}`;
  };
  return { sign, fetchJwks: async () => ({ keys: [jwk] }) };
}

test('verifyGoogleIdToken accepts a valid token and rejects bad aud/iss/exp/signature/alg', async () => {
  const { sign, fetchJwks } = await makeGoogleSigner();
  const now = 1_800_000_000_000;
  const good = { sub: '1234567890', aud: 'client-1', iss: 'https://accounts.google.com', exp: now / 1000 + 600, email_verified: true, name: 'An' };
  const verify = (t: string, aud = 'client-1') => verifyGoogleIdToken(t, aud, now, fetchJwks);

  assert.equal((await verify(await sign(good)))?.sub, '1234567890');
  assert.equal((await verify(await sign({ ...good, iss: 'accounts.google.com' })))?.sub, '1234567890');
  assert.equal(await verify(await sign(good), 'other-client'), null, 'wrong audience');
  assert.equal(await verify(await sign({ ...good, iss: 'https://evil.example' })), null, 'wrong issuer');
  assert.equal(await verify(await sign({ ...good, exp: now / 1000 - 1 })), null, 'expired');
  assert.equal(await verify(await sign({ ...good, email_verified: false })), null, 'unverified email');
  assert.equal(await verify(await sign(good, { alg: 'none', kid: 'k1' })), null, 'alg must be RS256');
  assert.equal(await verify(await sign(good, { alg: 'RS256', kid: 'unknown' })), null, 'unknown kid');

  const [h, p, sig] = (await sign(good)).split('.');
  const forged = Buffer.from(JSON.stringify({ ...good, sub: 'attacker' })).toString('base64url');
  assert.equal(await verify(`${h}.${forged}.${sig}`), null, 'tampered payload');
  assert.equal(await verify('not-a-jwt'), null);
});

test('made-up key ids ask Google for its keys at most once a minute', async () => {
  const { sign, fetchJwks } = await makeGoogleSigner();
  let asked = 0;
  const counted = async () => (asked++, fetchJwks());
  const now = 1_900_000_000_000; // past whatever another test left cached
  const good = { sub: '42', aud: 'client-1', iss: 'https://accounts.google.com', exp: now / 1000 + 600, email_verified: true };
  const verify = (t: string, at = now) => verifyGoogleIdToken(t, 'client-1', at, counted);
  for (let i = 0; i < 30; i++) assert.equal(await verify(await sign(good, { alg: 'RS256', kid: `made-up-${i}` })), null);
  assert.equal((await verify(await sign(good)))?.sub, '42', 'a real key is in the copy held');
  assert.equal(asked, 1);
  await verify(await sign(good, { alg: 'RS256', kid: 'rotated' }), now + 61_000);
  assert.equal(asked, 2, 'an older copy is asked again, so a new key is found within a minute');
});

test('POST /api/accounts/google creates one acc_ account per Google user, reuses it, and never allows password login', async () => {
  const store = new MemoryStateStore();
  const router = createApiRouter({
    store,
    isNetlify: false,
    persistRooms: false,
    disableRateLimits: true,
    verifyGoogleToken: async (t) => (t === 'good-token' ? { sub: '777000111', name: 'Trần Huy' } : null),
  });
  const post = (body: unknown) =>
    router.handleRequest(
      new Request('http://x/api/accounts/google', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    );

  const first = await post({ credential: 'good-token' });
  assert.equal(first.status, 200);
  const a = (await first.json()) as { token: string; account: { id: string; displayName: string; username: string } };
  assert.ok(a.account.id.startsWith('acc_'));
  assert.equal(a.account.displayName, 'Trần Huy');
  assert.ok(a.token.length > 20);

  const second = await post({ credential: 'good-token' });
  assert.equal(((await second.json()) as { account: { id: string } }).account.id, a.account.id, 'same Google user -> same account');

  assert.equal((await post({ credential: 'bad-token' })).status, 401);
  assert.equal((await post({})).status, 400);

  const pwd = await router.handleRequest(
    new Request('http://x/api/accounts/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: a.account.username, password: 'anything123' }),
    })
  );
  assert.equal(pwd.status, 401, 'Google accounts have no password');
});
