// Sign-in limits end to end: who is held back, for how long, and what survives a restart.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createApiRouter } from './apiRouter.ts';
import { MemoryStateStore } from './stateStore.ts';
import { netKey } from './loginLimits.ts';
import { clientIpFrom } from './realtimeServer.ts';
import { hashPasswordAsync, saveAccountsToStore, loadAccountsFromStore, weakPassword, normalizeAccountRecord } from './auth.ts';

const PW = 'secret-pw-123';
const ADMIN = 'qa-admin-pass-123';
const MINUTE = 60_000;

let ipn = 0;
const freshIp = () => `203.0.${(++ipn >> 8) & 255}.${ipn & 255}`;

function world(store = new MemoryStateStore()) {
  const router = () =>
    createApiRouter({
      store,
      isNetlify: false,
      persistRooms: false,
      adminEnv: () => ({ password: ADMIN, recoveryEmail: 'owner@example.com' }),
      verifyGoogleToken: async (t: string) => (t === 'owner' ? ({ sub: '1', email: 'owner@example.com', emailVerified: true } as any) : null),
    });
  let api = router();
  const call = async (path: string, body?: unknown, o: { ip?: string; token?: string; cookie?: string; now?: number } = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (o.token) headers.authorization = `Bearer ${o.token}`;
    if (o.cookie) headers.cookie = o.cookie;
    const res = await api.handleRequest(new Request(`http://x${path}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined }), {
      clientIp: o.ip ?? freshIp(),
      now: o.now,
    });
    return { status: res.status, data: (await res.json()) as any, cookies: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), setCookie: res.headers.getSetCookie() };
  };
  const register = async (username: string, password = PW) => {
    const r = await call('/api/accounts/register', { username, password, displayName: username });
    assert.equal(r.status, 200, `register ${username}: ${r.data.code}`);
    return { username, id: r.data.account.id as string, token: r.data.token as string, cookie: r.cookies };
  };
  const login = (username: string, password: string, o: Parameters<typeof call>[2] = {}) => call('/api/accounts/login', { username, password }, o);
  return { store, call, register, login, restart: () => void (api = router()) };
}

const tally = (xs: number[]) => xs.reduce<Record<number, number>>((a, s) => ((a[s] = (a[s] || 0) + 1), a), {});

test('an IPv6 home counts as one network, and an IPv4 written as IPv6 is that IPv4', () => {
  assert.equal(netKey('2001:db8:1:2::1'), netKey('2001:0DB8:0001:0002:ffff:ffff:ffff:ffff'));
  assert.equal(netKey('2001:db8:1:2::1'), '2001:db8:1:2::/64');
  assert.notEqual(netKey('2001:db8:1:3::1'), netKey('2001:db8:1:2::1'));
  assert.equal(netKey('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(netKey('1.2.3.4'), '1.2.3.4');
  for (const k of ['unknown', '2001:db8:1:2::/64']) assert.equal(netKey(k), k);
  assert.equal(clientIpFrom({}, '2001:db8:1:2::7'), '2001:db8:1:2::/64'); // the socket door
});

test('a network (an IPv6 /64 is one) gets 8 wrong tries then waits, also across restarts', async () => {
  const w = world();
  const a = await w.register('nan_nhan');
  const now = Date.now();
  const st: number[] = [];
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 7; i++) st.push((await w.login(a.username, `sai${round}${i}`, { ip: `2001:db8:5:5::${round}${i}`, now: now + round * 20_000 })).status);
    w.restart();
  }
  assert.deepEqual(tally(st), { 401: 8, 429: 20 });
  const blocked = await w.login(a.username, PW, { ip: '2001:db8:5:5::9', now: now + 61_000 });
  assert.deepEqual([blocked.status, blocked.data.code], [429, 'TOO_MANY_ATTEMPTS']);
  assert.match(blocked.data.error, /sau 1[45] phút, hoặc vào bằng máy đã từng đăng nhập\.$/);
  assert.equal((await w.login(a.username, PW, { now: now + 61_000 })).status, 200, 'its owner elsewhere is not held');
  assert.equal((await w.login(a.username, PW, { ip: '2001:db8:5:5::9', now: now + 16 * MINUTE })).status, 200, 'the wait ends');
});

test('100 networks: 60 wrong an hour, kept in one row; a browser that signed in before and a reset code still get in', async () => {
  const w = world();
  const a = await w.register('bi_do');
  const now = Date.now();
  const writes: string[] = [];
  const set = w.store.setJSON.bind(w.store);
  w.store.setJSON = (async (k: string, v: unknown) => (writes.push(k), set(k, v))) as typeof w.store.setJSON;
  const st: number[] = [];
  for (let i = 0; i < 100; i++) {
    if (i % 25 === 0) w.restart();
    st.push((await w.login(a.username, `sai${i}`, { now })).status);
  }
  assert.deepEqual(tally(st), { 401: 60, 429: 40 });
  const rows = (prefix: string) => writes.filter((k) => k.startsWith(prefix)).length;
  assert.deepEqual([rows('auth/fails/'), rows('auth/net/')], [60, 60], 'two writes a counted try, none for a refused one');
  assert.equal(JSON.stringify(await w.store.getJSON(`auth/fails/${a.id}`)).includes('203.0.'), false, 'networks are kept hashed');
  assert.equal((await w.login(a.username, PW, { now })).status, 429, 'a new browser is held too');
  assert.equal((await w.login(a.username, PW, { now, cookie: a.cookie })).status, 200, 'the owner\'s browser is not');
  assert.equal((await w.login(a.username, PW, { now, cookie: a.cookie.replace(/.$/, 'x') })).status, 429, 'a forged cookie counts for nothing');
  assert.equal((await w.login(a.username, PW, { now: now + 61 * MINUTE })).status, 200);

  for (let i = 0; i < 70; i++) await w.login(a.username, `sai${i}`, { now: now + 62 * MINUTE });
  const admin = (await w.call('/api/admin/login', { password: ADMIN })).data.token;
  const code = (await w.call(`/api/admin/accounts/${a.id}/reset-password`, {}, { token: admin })).data.code;
  const back = await w.call('/api/accounts/login', { username: a.username, password: code, newPassword: 'chu-moi-dat-7' }, { now: now + 63 * MINUTE });
  assert.equal(back.status, 200, 'the code gets the owner back in');
});

test('tries sent at once cannot slip past the count; a made-up name writes nothing', async () => {
  const w = world();
  const a = await w.register('song_song');
  const st = await Promise.all(Array.from({ length: 100 }, (_, i) => w.login(a.username, `sai${i}`, { ip: '198.51.100.9' }).then((r) => r.status)));
  assert.deepEqual(tally(st.filter((s) => s !== 429)), { 401: 8 });
  const before = await w.store.listKeys('auth/');
  assert.equal((await w.login('khong_co_ai', 'sai-mat-khau')).status, 401);
  assert.deepEqual(await w.store.listKeys('auth/'), before);
});

test('eight wrong current passwords end every session, and do not touch sign-in', async () => {
  const w = world();
  const a = await w.register('bi_trom');
  await new Promise((r) => setTimeout(r, 5));
  const change = (currentPassword: string, token = a.token) => w.call('/api/accounts/password', { currentPassword, newPassword: 'ke-moi-doi-9' }, { token });
  const st = await Promise.all(Array.from({ length: 200 }, (_, i) => change(`sai${i}`)));
  assert.equal(st.filter((r) => r.status === 403).length, 7);
  assert.ok(st.every((r) => r.status === 403 || (r.status === 401 && ['SESSION_CLOSED', 'UNAUTHORIZED'].includes(r.data.code))));
  const me = await w.call('/api/accounts/me', undefined, { token: a.token });
  assert.deepEqual([me.status, me.data.code], [401, 'SESSION_CLOSED']);
  assert.equal((await change(PW)).status, 401, 'the right password does not help a closed session');
  const back = await w.login(a.username, PW);
  assert.equal(back.status, 200, 'the owner signs in again');
  assert.equal((await w.call('/api/accounts/password', { currentPassword: PW, newPassword: 'chu-doi-moi-8' }, { token: back.data.token })).status, 200);
});

test('weak passwords are refused for new ones only', async () => {
  for (const p of ['123456', 'abcdef', '987654', 'aaaaaaa', 'matkhau123', 'AnhYeuEm', 'xx-lan_anh-99']) assert.equal(weakPassword(p, 'lan_anh'), true, p);
  for (const p of ['mat-khau-moi', 'secret-pw-123', '135790']) assert.equal(weakPassword(p, 'lan_anh'), false, p);
  const w = world();
  const reg = await w.call('/api/accounts/register', { username: 'yeu_qua', password: '123456', displayName: 'Yeu Qua' });
  assert.deepEqual([reg.status, reg.data.code], [400, 'WEAK_PASSWORD']);
  const a = await w.register('cu_ky');
  const change = await w.call('/api/accounts/password', { currentPassword: PW, newPassword: 'cu_ky-2026' }, { token: a.token });
  assert.equal(change.data.code, 'WEAK_PASSWORD');
  // an account made by an older build
  const list = await loadAccountsFromStore(w.store);
  const hash = await hashPasswordAsync('123456');
  await saveAccountsToStore(w.store, [...list, normalizeAccountRecord({ ...list.find((x) => x.id === a.id)!, id: 'acc_tu_ban_cu', username: 'tu_ban_cu', passwordHash: hash })]);
  assert.equal((await w.login('tu_ban_cu', '123456')).status, 200);
  const admin = (await w.call('/api/admin/login', { password: ADMIN })).data.token;
  const code = (await w.call(`/api/admin/accounts/${a.id}/reset-password`, {}, { token: admin })).data.code;
  assert.equal((await w.call('/api/accounts/login', { username: a.username, password: code, newPassword: '123456' })).data.code, 'WEAK_PASSWORD');
});

test('admin: only wrong passwords count towards a lock, and the owner\'s browser keeps its own way in', async () => {
  const w = world();
  const owner = await w.call('/api/admin/login', { password: ADMIN });
  assert.equal(owner.status, 200);
  assert.match(owner.setCookie[0], /; Path=\/api\/admin; HttpOnly; SameSite=Strict/);
  for (let i = 0; i < 1000; i++) await w.call('/api/admin/recover', { newPassword: 'aaaaaaaaaaaa', idToken: 'junk' }, { ip: `198.51.${i % 250}.1` });
  assert.equal((await w.call('/api/admin/login', { password: ADMIN })).status, 200);
  assert.equal((await w.call('/api/admin/recover', { newPassword: 'mat-khau-quan-tri-1', idToken: 'owner' })).status, 200);

  const again = await w.call('/api/admin/login', { password: 'mat-khau-quan-tri-1' });
  const now = Date.now();
  mock.method(Date, 'now', () => now);
  const st: number[] = [];
  for (let i = 0; i < 40; i++) {
    if (i % 10 === 0) w.restart();
    st.push((await w.call('/api/admin/login', { password: 'sai' })).status);
  }
  mock.restoreAll();
  assert.deepEqual(tally(st), { 401: 30, 429: 10 });
  assert.equal((await w.call('/api/admin/login', { password: ADMIN })).status, 429, 'a new browser waits');
  assert.equal((await w.call('/api/admin/login', { password: ADMIN }, { cookie: again.cookies })).status, 200, 'the owner\'s does not');
  const mine: number[] = [];
  for (let i = 0; i < 7; i++) mine.push((await w.call('/api/admin/login', { password: 'sai' }, { cookie: again.cookies })).status);
  assert.deepEqual(tally(mine), { 401: 5, 429: 2 }, 'it still has a cap of its own');
});

test('a device cookie is not a session, and a password change retires it', async () => {
  const w = world();
  const owner = await w.call('/api/admin/login', { password: ADMIN });
  const value = owner.cookies.split('=')[1];
  assert.equal((await w.call('/api/admin/ai', undefined, { token: value })).status, 401);
  const a = await w.register('doi_cookie');
  assert.equal((await w.call('/api/accounts/me', undefined, { token: a.cookie.split('=')[1] })).status, 401);
  const changed = await w.call('/api/accounts/password', { currentPassword: PW, newPassword: 'mat-khau-khac-4' }, { token: a.token });
  assert.ok(changed.cookies && changed.cookies !== a.cookie, 'the changing browser is known again');
  for (let i = 0; i < 70; i++) await w.login(a.username, `sai${i}`);
  assert.equal((await w.login(a.username, 'mat-khau-khac-4', { cookie: a.cookie })).status, 429);
  assert.equal((await w.login(a.username, 'mat-khau-khac-4', { cookie: changed.cookies })).status, 200);

  const set = await w.call('/api/admin/password', { oldPassword: ADMIN, newPassword: 'mat-khau-quan-tri-2' }, { token: owner.data.token, cookie: owner.cookies });
  assert.equal(set.status, 200);
  for (let i = 0; i < 31; i++) await w.call('/api/admin/login', { password: 'sai' });
  assert.equal((await w.call('/api/admin/login', { password: 'mat-khau-quan-tri-2' }, { cookie: owner.cookies })).status, 429, 'the old cookie is retired');
  assert.equal((await w.call('/api/admin/login', { password: 'mat-khau-quan-tri-2' }, { cookie: set.cookies })).status, 200);
});

test('a request already on its way when the sessions close gets no fresh guesses', async () => {
  const store = new MemoryStateStore();
  const api = createApiRouter({ store, isNetlify: false, persistRooms: false });
  const post = (path: string, body: unknown, token?: string) =>
    api.handleRequest(new Request(`http://x${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body as BodyInit, duplex: 'half' } as RequestInit), { clientIp: freshIp() });
  const { token } = (await (await post('/api/accounts/register', JSON.stringify({ username: 'dang_cho', password: PW, displayName: 'Dang Cho' }))).json()) as { token: string };
  await new Promise((r) => setTimeout(r, 5));
  // its session is checked now; the body, and so the guess, arrives after the sessions are closed
  let send!: () => void;
  const late = post('/api/accounts/password', new ReadableStream({ start: (c) => void (send = () => (c.enqueue(new TextEncoder().encode(JSON.stringify({ currentPassword: 'sai', newPassword: 'ke-moi-doi-9' }))), c.close())) }), token);
  await new Promise((r) => setTimeout(r, 20));
  for (let i = 0; i < 8; i++) await post('/api/accounts/password', JSON.stringify({ currentPassword: `sai${i}`, newPassword: 'ke-moi-doi-9' }), token);
  send();
  const res = await late;
  assert.deepEqual([res.status, ((await res.json()) as { code: string }).code], [401, 'SESSION_CLOSED']);
});

/** Accounts put straight into the store: hundreds of them without hundreds of scrypt runs. */
async function crowd(w: ReturnType<typeof world>, count: number) {
  const first = await w.register('mau_vat');
  const list = await loadAccountsFromStore(w.store);
  const mold = list.find((x) => x.id === first.id)!;
  const names = Array.from({ length: count }, (_, i) => `nguoi_choi_${i}`);
  await saveAccountsToStore(w.store, [...list, ...names.map((username) => ({ ...mold, id: `acc_${username}`, username }))]);
  return names;
}

test('a shared Wi-Fi: eight wrong tries from a new browser do not hold the browser that signed in before', async () => {
  const w = world();
  const a = await w.register('cung_nha');
  const now = Date.now();
  const ip = '198.51.100.40';
  for (let i = 0; i < 8; i++) await w.login(a.username, `sai${i}`, { ip, now });
  assert.equal((await w.login(a.username, PW, { ip, now })).status, 429);
  assert.equal((await w.login(a.username, PW, { ip, now, cookie: a.cookie })).status, 200);
  const st: number[] = [];
  for (let i = 0; i < 10; i++) st.push((await w.login(a.username, `sai${i}`, { ip, now, cookie: a.cookie })).status);
  assert.deepEqual(tally(st), { 401: 8, 429: 2 }, 'it has its own eight');
  assert.match((await w.login(a.username, PW, { ip, now, cookie: a.cookie })).data.error, /sau 15 phút\.$/, 'no other device to point at');
});

test('one network over 200 accounts: 60 wrong tries an hour, then nothing is written; other networks sign in', async () => {
  const w = world();
  const names = await crowd(w, 200);
  const now = Date.now();
  let writes = 0;
  const set = w.store.setJSON.bind(w.store);
  w.store.setJSON = (async (k: string, v: unknown) => (k.startsWith('auth/') && writes++, set(k, v))) as typeof w.store.setJSON;
  const st: number[] = [];
  for (const [i, name] of names.entries()) {
    if (i % 25 === 0) w.restart(); // forgets the in-memory 30 a minute, as sleep does
    st.push((await w.login(name, 'sai-mat-khau', { ip: '198.51.100.41', now })).status);
  }
  assert.deepEqual(tally(st), { 401: 60, 429: 140 });
  assert.equal(writes, 120, 'a row for the network and one for the account, none once refused (200 writes before)');
  assert.equal((await w.login(names[0], PW, { now })).status, 200);
  assert.equal((await w.login(names[0], PW, { ip: '198.51.100.41', now: now + 61 * MINUTE })).status, 200);
});

test('a right password on the way gives back its own try and no more', async () => {
  const w = world();
  const names = await crowd(w, 80);
  const now = Date.now();
  const ip = '198.51.100.42';
  const st: number[] = [];
  for (const [i, name] of names.entries()) {
    if (i % 20 === 0) w.restart();
    if (i === 30) assert.equal((await w.login('mau_vat', PW, { ip, now })).status, 200);
    st.push((await w.login(name, 'sai-mat-khau', { ip, now })).status);
  }
  assert.deepEqual(tally(st), { 401: 60, 429: 20 });
  w.restart();
  assert.equal((await w.login('mau_vat', PW, { ip, now })).status, 429, 'a browser not seen before waits too');
});

test('a right password writes one row (the account\'s last visit); only a wrong one reaches the counters', async () => {
  const w = world();
  const a = await w.register('it_ghi_kho');
  const writes: string[] = [];
  for (const op of ['setJSON', 'delete'] as const) {
    const real = (w.store[op] as (...x: unknown[]) => Promise<void>).bind(w.store);
    (w.store as any)[op] = (...x: unknown[]) => (writes.push(`${op} ${x[0]}`), real(...x));
  }
  assert.equal((await w.login(a.username, PW)).status, 200);
  assert.equal(writes.length, 1, writes.join(', '));
  writes.length = 0;
  assert.equal((await w.login(a.username, 'sai-mot-lan')).status, 401);
  assert.equal(writes.filter((x) => x.includes('auth/')).length, 2, writes.join(', ')); // the account's row and the network's
});

test('guesses sent at once: eight are looked at, no more; right ones leave nothing behind', async () => {
  const w = world();
  const a = await w.register('cung_luc');
  const ip = '198.51.100.7';
  const wrong = await Promise.all(Array.from({ length: 20 }, (_, i) => w.login(a.username, `sai-${i}`, { ip })));
  assert.deepEqual(tally(wrong.map((r) => r.status)), { 401: 8, 429: 12 });
  const b = await w.register('cung_luc_2');
  const right = await Promise.all(Array.from({ length: 8 }, () => w.login(b.username, PW, { ip })));
  assert.deepEqual(tally(right.map((r) => r.status)), { 200: 8 });
  assert.equal((await w.login(b.username, PW, { ip })).status, 200, 'right tries leave nothing counted behind');
});
