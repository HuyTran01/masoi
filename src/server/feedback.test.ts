import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApiRouter } from './apiRouter.ts';
import { deviceName } from '../utils/deviceName.ts';
import { createLocalNodeStateStore, MemoryStateStore, type StateStore } from './stateStore.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

function setup(o: { store?: StateStore; netlify?: boolean } = {}) {
  const store = o.store ?? new MemoryStateStore();
  const writes: string[] = [];
  // Every write goes through here, so a refused request can be proven to cost none.
  const counted: StateStore = Object.assign(Object.create(store), {
    setJSON: (k: string, v: unknown) => (writes.push(k), store.setJSON(k, v)),
    delete: (k: string) => (writes.push(k), store.delete(k)),
  });
  const router = createApiRouter({
    store: counted,
    isNetlify: Boolean(o.netlify),
    persistRooms: Boolean(o.netlify),
    disableRateLimits: true,
    adminEnv: () => ({ password: 'correct-horse-battery' }),
  });
  let clock = Date.UTC(2026, 11, 24);
  const call = (method: string, path: string, body?: unknown, x: { token?: string; ip?: string; type?: string; raw?: string } = {}) =>
    router.handleRequest(
      new Request(`http://x${path}`, {
        method,
        headers: { 'content-type': x.type ?? 'application/json', ...(x.token ? { authorization: `Bearer ${x.token}` } : {}) },
        body: x.raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      }),
      { clientIp: x.ip ?? '203.0.113.7', now: clock }
    );
  const send = async (text: unknown, x: Parameters<typeof call>[3] = {}, extra: object = {}) => {
    const r = await call('POST', '/api/feedback', { text, ...extra }, x);
    return { status: r.status, ...((await r.json()) as { ok: boolean; code?: string; retryAfterSec?: number }) };
  };
  let adminToken = '';
  const admin = async (method: string, path: string, body?: unknown) => {
    adminToken ||= ((await (await call('POST', '/api/admin/login', { password: 'correct-horse-battery' })).json()) as { token: string }).token;
    const r = await call(method, `/api/admin/feedback${path}`, body, { token: adminToken });
    return { status: r.status, ...((await r.json()) as any) };
  };
  return { store, writes, call, send, admin, tick: (ms: number) => (clock += ms) };
}

test('a guest sends, the admin reads, approves, unapproves and deletes', async () => {
  const { send, admin } = setup();
  const info = { version: 'abc1234', device: 'iPhone · Safari', screen: '390x664', lang: 'vi', where: 'solo' };
  assert.equal((await send('Nút bỏ phiếu bị che\nở màn ngang', {}, { info })).status, 200);
  let list = await admin('GET', '?status=new');
  assert.deepEqual(list.counts, { new: 1, approved: 0 });
  const [item] = list.items;
  assert.equal(item.text, 'Nút bỏ phiếu bị che\nở màn ngang');
  assert.equal(item.name, null);
  assert.deepEqual(item.info, info);
  assert.equal(item.same, 1);

  assert.equal((await admin('POST', `/${item.id}`, { approved: true })).status, 200);
  list = await admin('GET', '?status=approved');
  assert.deepEqual([list.counts, list.items.length], [{ new: 0, approved: 1 }, 1]);
  await admin('POST', `/${item.id}`, { approved: false });
  assert.equal((await admin('GET', '?status=new')).items.length, 1);
  assert.equal((await admin('DELETE', `/${item.id}`)).status, 200);
  assert.deepEqual((await admin('GET', '?status=new')).counts, { new: 0, approved: 0 });
  assert.equal((await admin('DELETE', `/${item.id}`)).status, 404);
});

test('every admin route answers 401 without an admin token', async () => {
  const { call, send } = setup();
  await send('xin chào');
  const player = (await (await call('POST', '/api/accounts/register', { username: 'khachla', password: 'mat-khau-123', displayName: 'Khách Lạ' })).json()) as { token: string };
  for (const token of [undefined, 'rubbish', player.token]) {
    for (const [method, path] of [['GET', ''], ['POST', '/x'], ['DELETE', '/x'], ['DELETE', '/x/sender']]) {
      const r = await call(method, `/api/admin/feedback${path}`, method === 'POST' ? { approved: true } : undefined, { token });
      assert.equal(r.status, 401, `${method} ${path} ${token}`);
    }
  }
  assert.equal((await call('GET', '/api/feedback')).status, 404, 'players can never read the box');
});

test('the name comes from the token, never from the packet', async () => {
  const { call, send, admin, store } = setup();
  const reg = (await (await call('POST', '/api/accounts/register', { username: 'nguoigui', password: 'mat-khau-123', displayName: 'Người Gửi' })).json()) as { token: string };
  assert.equal((await send('một', {}, { name: 'Admin' })).status, 400, 'undeclared fields are refused');
  assert.equal((await send('một', {}, { userId: 'acc_x' })).status, 400);
  await send('hai', { token: reg.token });
  await send('ba', { token: 'forged.token.here' });
  const items = (await admin('GET', '?status=new')).items;
  assert.deepEqual(items.map((i: any) => [i.text, i.name]), [['ba', null], ['hai', 'Người Gửi']]);
  const stored = JSON.stringify(await Promise.all((await store.listKeys('feedback/')).map((k) => store.getJSON(k))));
  assert.ok(!stored.includes('203.0.113.7'), 'no readable network address');
});

test('hostile text stays plain text; control and direction characters are removed', async () => {
  const { send, admin } = setup();
  const nasty = '<img src=x onerror=alert(1)> javascript:alert(1) __proto__';
  assert.equal((await send(nasty)).status, 200);
  assert.equal((await send('a\u202Ecba\u2066d\u200Fe\u0000f\u0007\r\ng\uD800', { ip: '198.51.100.1' })).status, 200);
  assert.equal((await send('🐺'.repeat(1000), { ip: '198.51.100.2' })).status, 200, '1000 emoji fit');
  assert.deepEqual((await admin('GET', '?status=new')).items.map((i: any) => i.text), ['🐺'.repeat(1000), 'acbadef\ng', nasty]);
});

test('every place the box opens from is accepted', async () => {
  const { send } = setup();
  for (const [i, where] of ['home', 'solo', 'online', 'gm'].entries()) assert.equal((await send(where, { ip: `10.9.0.${i}` }, { info: { where } })).status, 200, where);
});

test('whatever the client can put in "device" is accepted, unknown machines included', async () => {
  const { send } = setup();
  const uas = ['', 'curl/8', 'Mozilla/5.0 (X11; Linux x86_64) Gecko Firefox/140', 'Mozilla/5.0 (iPhone) Zalo'];
  for (const [i, ua] of uas.entries()) assert.equal((await send(`ua ${i}`, { ip: `10.8.0.${i}` }, { info: { device: deviceName(ua) } })).status, 200, deviceName(ua));
});

test('wrong shapes are refused without a single write', async () => {
  const { send, call, writes } = setup();
  const bad: unknown[] = [undefined, null, 5, true, ['a'], { a: 1 }, '', '   \n ', '\u202E\u200B', 'x'.repeat(1001), '🐺'.repeat(1001)];
  for (const text of bad) assert.equal((await send(text)).status, 400, JSON.stringify(text)?.slice(0, 40));
  for (const info of [7, [], 'x', { role: 'seer' }, { room: 'ABCD' }, { where: 'MS-ABCD' }, { lang: 'fr' }, { screen: 'ABCD' }, { version: 'x'.repeat(41) }, { device: 9 }, { device: '<b>' }]) {
    assert.equal((await send('ok', {}, { info })).status, 400, JSON.stringify(info));
  }
  for (const raw of ['{"text":"a","__proto__":{"x":1}}', '{"text":"a","info":{"__proto__":{}}}', '{"text":', '[]', 'null', '"a"']) {
    assert.equal((await call('POST', '/api/feedback', undefined, { raw })).status, 400, raw);
  }
  assert.equal((await call('POST', '/api/feedback', undefined, { raw: JSON.stringify({ text: 'a' }), type: 'text/plain' })).status, 415, 'a plain cross-site form cannot post');
  assert.equal((await call('POST', '/api/feedback', undefined, { raw: `{"text":"${'x'.repeat(20_000)}"}` })).status, 413);
  assert.equal(({} as any).x, undefined);
  assert.deepEqual(writes.filter((k) => k.startsWith('feedback/')), []);
});

test('3 in 10 minutes and 10 a day per network, told how long to wait, refused without writing', async () => {
  const { send, tick, writes } = setup();
  for (let i = 0; i < 3; i++) assert.equal((await send(`a${i}`)).status, 200);
  tick(4 * MIN);
  const before = writes.length;
  const no = await send('a3');
  assert.deepEqual([no.status, no.code, no.retryAfterSec], [429, 'RATE_LIMITED', 360]);
  assert.equal(writes.length, before);
  assert.equal((await send('a0')).status, 200, 'the same words again: success, nothing stored');
  assert.equal(writes.length, before);
  assert.equal((await send('khác mạng', { ip: '198.51.100.9' })).status, 200);
  tick(2 * MIN); // the first three leave the 10 minute window

  for (let n = 3; n < 10; n++) {
    tick(4 * MIN);
    assert.equal((await send(`b${n}`)).status, 200, `${n}`);
  }
  tick(30 * MIN);
  const day = await send('c');
  assert.deepEqual([day.status, day.code], [429, 'RATE_LIMITED']);
  assert.ok(day.retryAfterSec! > 20 * 3600, `${day.retryAfterSec}`);
  tick(day.retryAfterSec! * 1000);
  assert.equal((await send('c')).status, 200);
});

test('one IPv6 /64 is one network', async () => {
  const { send } = setup();
  const same = ['2001:db8:1:2::1', '2001:0db8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2:a::', '2001:DB8:1:2::9'];
  const codes = [];
  for (const [i, ip] of same.entries()) codes.push((await send(`v${i}`, { ip })).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  assert.equal((await send('next door', { ip: '2001:db8:1:3::1' })).status, 200);
  for (const [i, ip] of ['::ffff:192.0.2.5', '192.0.2.5', '::ffff:192.0.2.5'].entries()) await send(`m${i}`, { ip });
  assert.equal((await send('m3', { ip: '192.0.2.5' })).status, 429);
});

const signUp = async (call: ReturnType<typeof setup>['call'], username: string) =>
  ((await (await call('POST', '/api/accounts/register', { username, password: 'mat-khau-123', displayName: username.toUpperCase() })).json()) as { token: string }).token;
const net = (i: number) => ({ ip: `10.${(i >> 8) & 255}.${i & 255}.1` });

test('300 a day for the whole game, 1000 kept: then a polite refusal and nothing is thrown away', async () => {
  const { call, send, tick, admin, writes } = setup();
  const token = await signUp(call, 'chunha');
  const mine = (i: number) => ({ ...net(i), token });
  for (let i = 0; i < 300; i++) assert.equal((await send(`t${i}`, mine(i))).status, 200);
  const before = writes.length;
  const busy = await send('301', mine(301));
  assert.deepEqual([busy.status, busy.code], [429, 'BOX_BUSY']);
  assert.ok(busy.retryAfterSec! > 0);
  assert.equal(writes.length, before);
  for (let d = 1; d < 4; d++) {
    tick(DAY);
    for (let i = 0; i < 300; i++) await send(`d${d}-${i}`, mine(i));
  }
  assert.equal((await admin('GET', '?status=new')).counts.new, 1000);
  tick(DAY);
  const full = writes.length;
  const no = await send('nữa', mine(5000));
  assert.deepEqual([no.status, no.code], [503, 'BOX_FULL']);
  assert.equal(writes.length, full);
  // oldest is still there
  let page = await admin('GET', '?status=new');
  let seen = page.items.length;
  const ids = new Set(page.items.map((i: any) => i.id));
  assert.equal(seen, 20, 'paged');
  while (page.next) {
    page = await admin('GET', `?status=new&before=${page.next}`);
    seen += page.items.length;
    for (const i of page.items) ids.add(i.id);
  }
  assert.deepEqual([seen, ids.size, page.items.at(-1).text], [1000, 1000, 't0']);
});

test('guests spamming from 300 networks leave room for account holders', async () => {
  const { call, send, tick, admin, writes } = setup();
  const token = await signUp(call, 'nguoithat');
  let ok = 0;
  for (let i = 0; i < 300; i++) ok += (await send(`rác ${i}`, net(i))).status === 200 ? 1 : 0;
  assert.equal(ok, 200, 'guests stop at 200 a day');
  const before = writes.length;
  const guest = await send('khách nữa', net(400));
  assert.deepEqual([guest.status, guest.code], [429, 'BOX_BUSY']);
  assert.ok(guest.retryAfterSec! > 0);
  assert.equal(writes.length, before);
  assert.equal((await send('lỗi thật', { ...net(401), token })).status, 200);
  // days of it: guests stop at 800 kept, accounts still get in
  for (let d = 1; d < 5; d++) {
    tick(DAY);
    for (let i = 0; i < 300; i++) await send(`rác ${d}-${i}`, net(i));
  }
  assert.equal((await admin('GET', '?status=new')).counts.new, 800);
  tick(DAY);
  assert.deepEqual([(await send('vẫn khách', net(402))).code, (await send('vẫn gửi được', { ...net(403), token })).status], ['BOX_FULL', 200]);
});

test('delete all new: approved ones and anything that arrived after the list was opened survive', async () => {
  const { call, send, admin, tick, store } = setup();
  for (let i = 0; i < 30; i++) await send(`cũ ${i}`, net(i));
  const keep = (await admin('GET', '?status=new')).items[3];
  await admin('POST', `/${keep.id}`, { approved: true });
  const opened = await admin('GET', '?status=new');
  assert.equal(opened.counts.new, 29);
  tick(MIN);
  await send('tới sau khi mở danh sách', net(100));
  assert.equal((await call('DELETE', `/api/admin/feedback?upTo=${opened.items[0].id}`)).status, 401);
  for (const q of ['', '?upTo=', '?upTo=zzz/../x']) assert.equal((await admin('DELETE', q)).status, 400, `a bare delete never empties the box: ${q}`);
  const [gone] = await Promise.all([admin('DELETE', `?upTo=${opened.items[0].id}`), send('tới đúng lúc bấm xoá', net(101))]);
  assert.equal(gone.removed, 29);
  assert.deepEqual((await admin('GET', '?status=new')).items.map((i: any) => i.text).sort(), ['tới sau khi mở danh sách', 'tới đúng lúc bấm xoá']);
  assert.deepEqual((await admin('GET', '?status=approved')).items.map((i: any) => i.text), [keep.text]);
  assert.equal((await store.listKeys('feedback/item/')).length, 3);
});

test('delete everything from one sender leaves other people alone', async () => {
  const { call, send, admin, tick, store } = setup();
  const reg = (await (await call('POST', '/api/accounts/register', { username: 'cungmang', password: 'mat-khau-123', displayName: 'Cùng Mạng' })).json()) as { token: string };
  await send('spam 1');
  await send('spam 2');
  await send('tài khoản cùng mạng', { token: reg.token });
  tick(11 * MIN);
  await send('người khác', { ip: '198.51.100.3' });
  const spam = (await admin('GET', '?status=new')).items.find((i: any) => i.text === 'spam 1');
  assert.equal(spam.same, 2);
  await admin('POST', `/${spam.id}`, { approved: true });
  assert.equal((await admin('DELETE', `/${spam.id}/sender`)).removed, 2);
  assert.deepEqual((await admin('GET', '?status=new')).items.map((i: any) => i.text), ['người khác', 'tài khoản cùng mạng']);
  assert.equal((await store.listKeys('feedback/item/')).length, 2);
  assert.equal((await send('spam 1')).status, 200);
  assert.equal((await admin('GET', '?status=new')).counts.new, 2, 'what the admin threw out stays out');
  // deleting does not hand the spammer a fresh allowance
  for (let i = 0; i < 3; i++) await send(`lại ${i}`);
  assert.equal((await send('lại nữa')).status, 429);
});

test('sends at the same moment lose nothing, on one process and across Netlify lambdas', async () => {
  const one = setup();
  await Promise.all(Array.from({ length: 40 }, (_, i) => one.send(`p${i}`, { ip: `10.1.0.${i}` })));
  assert.equal((await one.admin('GET', '?status=new')).counts.new, 40);

  const shared = new MemoryStateStore();
  const a = setup({ store: shared, netlify: true });
  const b = setup({ store: shared, netlify: true });
  const res = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b).send(`n${i}`, { ip: `10.2.0.${i}` })));
  assert.deepEqual(res.map((r) => r.status), Array(12).fill(200));
  assert.equal((await a.admin('GET', '?status=new')).counts.new, 12);

  // one network firing at once still gets only its three
  const c = setup();
  const burst = await Promise.all(Array.from({ length: 10 }, (_, i) => c.send(`q${i}`)));
  assert.equal(burst.filter((r) => r.status === 200).length, 3);
});

test('a store that will not write answers 500 as JSON', async () => {
  const store = new MemoryStateStore();
  store.setJSON = async () => {
    throw new Error('disk full');
  };
  const r = await setup({ store }).send('mất không');
  assert.deepEqual([r.status, r.ok], [500, false]);
});

test('the box survives a restart of the Express server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'masoi-fb-'));
  try {
    const path = join(dir, '.accounts_db.json');
    assert.equal((await setup({ store: createLocalNodeStateStore(path) }).send('còn đó')).status, 200);
    assert.equal((await setup({ store: createLocalNodeStateStore(path) }).admin('GET', '?status=new')).items[0]?.text, 'còn đó');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the admin password, AI settings and the closed switch survive a restart of the Express server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'masoi-adm-'));
  try {
    const path = join(dir, '.accounts_db.json');
    const before = createLocalNodeStateStore(path);
    for (const key of ['admin/auth', 'admin/ai', 'admin/ai_usage', 'admin/closed']) await before.setJSON(key, { key });
    const after = createLocalNodeStateStore(path);
    for (const key of ['admin/auth', 'admin/ai', 'admin/ai_usage', 'admin/closed']) assert.deepEqual(await after.getJSON(key), { key });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the Express state file, which holds the AI key, is readable by its owner only, old ones too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'masoi-mode-'));
  try {
    const file = join(dir, '.masoi_state_db.json');
    const mode = () => statSync(file).mode & 0o777;
    writeFileSync(file, '{}', { mode: 0o644 });
    const store = createLocalNodeStateStore(join(dir, '.accounts_db.json'));
    assert.equal(mode(), 0o600);
    await store.setJSON('admin/ai', { apiKey: 'k' });
    assert.equal(mode(), 0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
