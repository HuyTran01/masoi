// The owner's three switches in /admin: lock an account, rename it, close the game for a while.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiRouter, type ApiRouterOptions } from './apiRouter.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';

const ADMIN = 'chu-tro-choi-4417';
const PW = 'kho-doan-7421';

async function setup(extra: Partial<ApiRouterOptions> = {}) {
  const store = new MemoryStateStore();
  const writes: string[] = [];
  const put = store.setJSON.bind(store);
  store.setJSON = async (k: string, v: unknown) => (writes.push(k), put(k, v));
  const core = createRealtimeCore({
    store,
    disableRateLimits: true,
    ai: { adminEnv: () => ({ password: ADMIN }) },
  });
  await core.ready;
  // The core builds its own router; this one adds only what a test overrides.
  const router = Object.keys(extra).length
    ? createApiRouter({ store, isNetlify: false, persistRooms: false, disableRateLimits: true, adminEnv: () => ({ password: ADMIN }), ...extra })
    : core.apiRouter;
  const api = async (path: string, body?: unknown, token?: string, method = body ? 'POST' : 'GET') => {
    const res = await router.handleRequest(
      new Request(`http://x${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
    );
    return { status: res.status, data: (await res.json()) as any };
  };
  const socket = () => {
    const sent: Array<Record<string, any>> = [];
    const sock: CoreSocket = { readyState: WS_OPEN, send: (s) => void sent.push(JSON.parse(s)), close: () => {} };
    const h = core.onConnection(sock, '10.0.0.1');
    return { sent, send: async (m: unknown) => void (await h.onMessage(JSON.stringify(m))), last: (type: string) => sent.filter((m) => m.type === type).at(-1) };
  };
  const register = async (username: string, displayName: string) => {
    const r = await api('/api/accounts/register', { username, password: PW, displayName });
    return { id: r.data.account.id as string, token: r.data.token as string };
  };
  const admin = (await api('/api/admin/login', { password: ADMIN })).data.token as string;
  return { store, writes, core, api, socket, register, admin };
}
const wait = () => new Promise((r) => setTimeout(r, 30));
const login = (api: Awaited<ReturnType<typeof setup>>['api'], username: string, password = PW) => api('/api/accounts/login', { username, password });

test('the three switches answer the owner only', async () => {
  const { api, register, core } = await setup();
  const player = await register('lan_anh', 'Lan Anh');
  for (const token of [undefined, player.token]) {
    for (const [path, body] of [
      [`/api/admin/accounts/${player.id}/lock`, { locked: true }],
      [`/api/admin/accounts/${player.id}/rename`, { displayName: 'Khac' }],
      ['/api/admin/game', { closed: true }],
      ['/api/admin/game', undefined],
    ] as const) {
      assert.equal((await api(path, body, token)).status, 401, `${path} ${token ? 'player' : 'nobody'}`);
    }
  }
  assert.equal((await login(api, 'lan_anh')).status, 200);
  assert.equal((await api('/api/status')).data.closed, false);
  core.closeAll();
});

test('a locked account is signed out, cannot sign in until unlocked, and says why only to its owner', async () => {
  const { api, register, admin, core } = await setup();
  const player = await register('lan_anh', 'Lan Anh');
  await wait(); // a token signed in the very millisecond of the lock would outlive the unlock
  assert.equal((await api(`/api/admin/accounts/${player.id}/lock`, { locked: true }, admin)).status, 200);

  const me = await api('/api/accounts/me', undefined, player.token);
  assert.deepEqual([me.status, me.data.code], [401, 'ACCOUNT_LOCKED']);
  const right = await login(api, 'lan_anh');
  assert.deepEqual([right.status, right.data.code, right.data.token], [403, 'ACCOUNT_LOCKED', undefined]);
  assert.equal((await login(api, 'lan_anh', 'sai-mat-khau')).data.code, 'INVALID_CREDENTIALS');
  assert.equal((await api('/api/admin/accounts', undefined, admin)).data.accounts[0].locked, true);

  assert.equal((await api(`/api/admin/accounts/${player.id}/lock`, { locked: false }, admin)).status, 200);
  assert.equal((await login(api, 'lan_anh')).status, 200);
  assert.equal((await api('/api/accounts/me', undefined, player.token)).status, 401, 'the old session stays dead');
  assert.equal((await api('/api/admin/accounts/admin_root/lock', { locked: true }, admin)).status, 404, 'the admin sign-in is no account');
  core.closeAll();
});

test('a locked Google account is refused at the Google door too', async () => {
  const { api, core } = await setup({ verifyGoogleToken: async (c) => ({ sub: c, name: 'Nguoi Google', email: '' }) as never });
  const first = await api('/api/accounts/google', { credential: 'g1' });
  const admin = (await api('/api/admin/login', { password: ADMIN })).data.token;
  await api(`/api/admin/accounts/${first.data.account.id}/lock`, { locked: true }, admin);
  const again = await api('/api/accounts/google', { credential: 'g1' });
  assert.deepEqual([again.status, again.data.code, again.data.token], [403, 'ACCOUNT_LOCKED', undefined]);
  core.closeAll();
});

test('a new display name shows on the board, the friend list and the next seat; the login name stays', async () => {
  const { api, register, admin, socket, core } = await setup();
  const bad = await register('ke_xau', 'Ten Xau');
  const pal = await register('ban_be', 'Ban Be');
  const req = await api('/api/social/friends/request', { userId: bad.id, targetUserId: pal.id }, bad.token);
  core.presenceTracker.recordHttpHeartbeat({ userId: bad.id, displayName: 'Ten Xau', avatar: 'x' });

  for (const name of ['Admin', 'x', 'Quản Trò']) assert.equal((await api(`/api/admin/accounts/${bad.id}/rename`, { displayName: name }, admin)).status, 400, name);
  assert.equal((await api(`/api/admin/accounts/${bad.id}/rename`, { displayName: 'Người Chơi 7' }, admin)).status, 200);

  const incoming = await api(`/api/social/overview?userId=${pal.id}`, undefined, pal.token);
  assert.equal(incoming.data.incomingRequests[0].senderName, 'Người Chơi 7');
  await api('/api/social/friends/respond', { userId: pal.id, requestId: req.data.request.id, decision: 'accept' }, pal.token);
  assert.equal((await api(`/api/social/overview?userId=${pal.id}`, undefined, pal.token)).data.friends[0].displayName, 'Người Chơi 7');
  const board = await api('/api/accounts/list');
  assert.ok(board.data.accounts.some((a: any) => a.displayName === 'Người Chơi 7'));
  assert.equal((await login(api, 'ke_xau')).data.account.displayName, 'Người Chơi 7');

  const s = socket(); // a device that has not heard yet still sends the old name
  await s.send({ type: 'room:join', code: 'ABC', authToken: bad.token, user: { id: bad.id, name: 'Ten Xau' } });
  assert.equal(s.last('room:state')!.room.participants[0].name, 'Người Chơi 7');
  core.closeAll();
});

test('a closed game takes no new account, room or seat; who is already in plays on; no write per request', async () => {
  const { api, register, admin, socket, core, writes } = await setup();
  const host = socket();
  await host.send({ type: 'room:join', code: 'OPEN1', user: { id: 'usr_host', name: 'Host' } });
  const secret = host.last('room:joined')!.playerSecret as string;
  const gm = await api('/api/gm-rooms/GM-OLD/sync', { hostId: 'usr_gm', status: 'setup' });
  assert.equal(gm.status, 200);
  assert.equal((await api('/api/admin/game', { closed: true }, admin)).status, 200);
  assert.equal((await api('/api/status')).data.closed, true);
  assert.equal((await api('/api/admin/game', undefined, admin)).data.closed, true);

  const mark = writes.length;
  const reg = await api('/api/accounts/register', { username: 'moi_vao', password: PW, displayName: 'Moi Vao' });
  assert.deepEqual([reg.status, reg.data.code], [423, 'GAME_CLOSED']);
  for (const [label, msg] of [
    ['new room', { type: 'room:join', code: 'NEW01', user: { id: 'usr_b', name: 'B' } }],
    ['new seat', { type: 'room:join', code: 'OPEN1', createIfMissing: false, user: { id: 'usr_b', name: 'B' } }],
  ] as const) {
    const s = socket();
    await s.send(msg);
    assert.equal(s.last('error')?.code, 'GAME_CLOSED', label);
    assert.equal(s.last('room:state'), undefined, label);
  }
  assert.equal((await api('/api/rooms/NEW02/join', { user: { id: 'usr_c', name: 'C' } })).data.code, 'GAME_CLOSED');
  assert.equal((await api('/api/rooms/OPEN1/join', { user: { id: 'usr_c', name: 'C' } })).data.code, 'GAME_CLOSED');
  assert.equal((await api('/api/gm-rooms/GM-NEW/sync', { hostId: 'usr_gm2', status: 'setup' })).data.code, 'GAME_CLOSED');
  assert.equal((await api('/api/gm-rooms/GM-OLD/join', { user: { id: 'usr_c', name: 'C' } })).data.code, 'GAME_CLOSED');
  await wait();
  assert.deepEqual(writes.slice(mark), [], 'refusals write nothing');

  const back = socket(); // the seat holder comes back after a dropped link
  await back.send({ type: 'room:join', code: 'OPEN1', user: { id: 'usr_host', name: 'Host' }, playerSecret: secret, isReconnect: true });
  assert.ok(back.last('room:state'));
  const hostSecret = gm.data.hostSecret as string;
  const again = await api('/api/gm-rooms/GM-OLD/sync', { hostId: 'usr_gm', hostSecret, status: 'in_match' });
  assert.equal(again.status, 200, 'a moderator goes on with his table');

  await api('/api/admin/game', { closed: false }, admin);
  await register('moi_vao', 'Moi Vao');
  const s = socket();
  await s.send({ type: 'room:join', code: 'NEW01', user: { id: 'usr_b', name: 'B' } });
  assert.ok(s.last('room:state'));
  core.closeAll();
});

test('the suggestion box stays open to a locked player and while the game is closed', async () => {
  const { api, register, admin, core } = await setup();
  const player = await register('lan_anh', 'Lan Anh');
  await wait();
  await api(`/api/admin/accounts/${player.id}/lock`, { locked: true }, admin);
  await api('/api/admin/game', { closed: true }, admin);
  assert.equal((await api('/api/feedback', { text: 'sao minh bi khoa?' }, player.token)).status, 200);
  assert.equal((await api('/api/admin/feedback', undefined, admin)).data.items[0].name, null, 'a dead session sends as a guest');
  core.closeAll();
});

test('a rename takes a string and nothing else', async () => {
  const { api, register, admin, core } = await setup();
  const player = await register('lan_anh', 'Lan Anh');
  for (const displayName of [{ a: 1 }, ['Ten', 'Moi'], 12345, true]) {
    assert.equal((await api(`/api/admin/accounts/${player.id}/rename`, { displayName }, admin)).status, 400, JSON.stringify(displayName));
  }
  assert.equal((await login(api, 'lan_anh')).data.account.displayName, 'Lan Anh');
  core.closeAll();
});

test('a limit box left blank keeps its old number, since 0 would lift the limit', async () => {
  const { numberOnBlur } = await import('../components/AdminPage.tsx');
  assert.equal(numberOnBlur('', 600, 0, 100000), 600);
  assert.equal(numberOnBlur('', 6, 1, 15), 6);
  assert.equal(numberOnBlur('0', 600, 0, 100000), 0); // typed on purpose
  assert.equal(numberOnBlur('99', 6, 1, 15), 15);
});

test('the English admin panel words a refusal in English, and the Vietnamese one keeps the server\'s', async () => {
  const { adminErrorText } = await import('../components/AdminPage.tsx');
  const wrong = { code: 'BAD_CREDENTIALS', error: 'Sai mật khẩu.' };
  assert.equal(adminErrorText(wrong, 'en'), 'Wrong password.');
  assert.equal(adminErrorText(wrong, 'vi'), 'Sai mật khẩu.');
  assert.match(adminErrorText({ code: 'BAD_FIELD', field: 'baseUrl', error: 'URL không hợp lệ' }, 'en')!, /Invalid URL/);
  assert.equal(adminErrorText({ error: 'connect ECONNREFUSED' }, 'en'), 'connect ECONNREFUSED'); // the provider's own words
});

test('English sign-in and sign-up refusals say what is actually wrong', async () => {
  const { authErrorText } = await import('../components/SocialLoginModal.tsx');
  const fallback = 'Username must be 3–32 characters';
  for (const [code, words] of [['USERNAME_TAKEN', /taken/], ['INVALID_DISPLAY_NAME', /display name/], ['CODE_EXPIRED', /expired/], ['RATE_LIMITED', /Wait/]] as const) {
    assert.match(authErrorText({ code, error: 'tiếng Việt' }, 'en', fallback), words, code);
  }
  assert.equal(authErrorText({ code: 'USERNAME_TAKEN', error: 'Tên đã có' }, 'vi', fallback), 'Tên đã có');
  assert.equal(authErrorText({ code: 'INVALID_USERNAME' }, 'en', fallback), fallback);
});

test('switching the AI provider does not keep a model the new one cannot run', async () => {
  const { modelForProvider } = await import('../components/AdminPage.tsx');
  assert.match(modelForProvider('workers_ai', 'gpt-4.1'), /^@cf\//);
  assert.equal(modelForProvider('workers_ai', '@cf/meta/llama'), '@cf/meta/llama');
  assert.equal(modelForProvider('openai', '@cf/meta/llama'), '');
  assert.equal(modelForProvider('openai', 'gpt-4.1'), 'gpt-4.1');
});

test('the per-network box typed back to its default stays unset', async () => {
  const { netFieldValue } = await import('../components/AdminPage.tsx');
  assert.equal(netFieldValue(200, undefined, 600), undefined);
  assert.equal(netFieldValue(150, undefined, 600), 150);
  assert.equal(netFieldValue(200, 50, 600), 200);
});
