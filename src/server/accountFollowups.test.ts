// Account follow-ups from QA: the session slides, a second tab's registration keeps the player's games, and a
// reloaded lobby tab does not end up with two seats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiRouter } from './apiRouter.ts';
import { resolveClusterSessionSecret, signSessionToken } from './auth.ts';
import { recordOnlineResults } from './guestClaim.ts';
import { MemoryStateStore, type StateStore } from './stateStore.ts';
import { PresenceTracker } from './socialStore.ts';

const PASSWORD = 'secret-pw-123';
const DAY = 24 * 60 * 60 * 1000;

function client(store: StateStore) {
  const router = createApiRouter({
    store,
    isNetlify: false,
    persistRooms: false,
    disableRateLimits: true,
    presenceTracker: new PresenceTracker(),
    verifyGoogleToken: async (c) => ({ sub: c, name: 'Google Person', email: '' }) as never,
  });
  return async (path: string, body?: unknown, headers: Record<string, string> = {}, method?: string) => {
    const res = await router.handleRequest(
      new Request(`http://x${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
    );
    const data = (await res.json()) as any;
    return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
}
type Call = ReturnType<typeof client>;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const guest = async (call: Call, id: string) => (await call(`/api/social/overview?userId=${id}`)).cookie;
const rated = (store: StateStore, id: string, delta = 16) =>
  recordOnlineResults(store, [{ userId: id, delta, won: delta > 0 }], [{ ownerId: id, roomCode: 'ONL-7', mode: 'online', biome: 'san_dinh', roleId: 'seer', faction: 'villagers', won: delta > 0, eloDelta: delta, rounds: 2, playerCount: 8, createdAt: Date.now() }]);
const register = (call: Call, username: string, extra: Record<string, unknown>, cookie: string) =>
  call('/api/accounts/register', { username, password: PASSWORD, displayName: username, ...extra }, { cookie });

test('/me renews a token older than a day, and only then', async (t) => {
  const call = client(new MemoryStateStore());
  const { account, token } = (await call('/api/accounts/register', { username: 'slide', password: PASSWORD, displayName: 'Slide' })).data;
  assert.equal((await call('/api/accounts/me', undefined, bearer(token))).data.token, undefined, 'a fresh token stays: no loop');

  const start = Date.now();
  t.mock.method(Date, 'now', () => start + 2 * DAY);
  const renewed = (await call('/api/accounts/me', undefined, bearer(token))).data.token as string;
  assert.ok(renewed && renewed !== token);
  assert.equal((await call('/api/accounts/me', undefined, bearer(renewed))).data.account.id, account.id);
  assert.equal((await call('/api/accounts/me', undefined, bearer(token))).status, 200, 'another tab goes on with the old one');

  t.mock.method(Date, 'now', () => start + 8 * DAY);
  const expired = await call('/api/accounts/me', undefined, bearer(token));
  assert.deepEqual([expired.status, expired.data.token], [401, undefined], 'an expired token is never renewed');
  assert.equal((await call('/api/accounts/me', undefined, bearer(renewed))).status, 200);
});

test('/me does not renew for an account that is gone', async () => {
  const store = new MemoryStateStore();
  const call = client(store);
  const reg = (await call('/api/accounts/register', { username: 'gone', password: PASSWORD, displayName: 'Gone' })).data;
  const orphan = signSessionToken({ userId: `${reg.account.id}x`, username: 'gone' }, await resolveClusterSessionSecret(store));
  const res = await call('/api/accounts/me', undefined, bearer(orphan));
  assert.deepEqual([res.status, res.data.token], [404, undefined]);
});

for (const path of ['register', 'google'] as const) {
  const signUp = async (call: Call, name: string, extra: Record<string, unknown>, cookie: string) =>
    path === 'register'
      ? register(call, name, extra, cookie)
      : call('/api/accounts/google', { credential: name, ...extra }, { cookie });

  test(`${path} from a second tab brings the remembered guest when this one has nothing`, async () => {
    const store = new MemoryStateStore();
    const call = client(store);
    const first = await guest(call, 'usr_tab_one');
    const second = await guest(call, 'usr_tab_two');
    await rated(store, 'usr_tab_one');
    const res = await signUp(call, `two_${path}`, { guestId: 'usr_tab_two', lastGuestId: 'usr_tab_one' }, `${first}; ${second}`);
    assert.deepEqual([res.data.account.matchesPlayed, res.data.account.elo, res.data.claimedLastGuest], [1, 1636, true]);
    // A seat still held under the empty tab's guest now belongs to the account as well.
    await rated(store, 'usr_tab_two');
    const me = await call('/api/accounts/me', undefined, bearer(res.data.token));
    assert.equal(me.data.account.matchesPlayed, 2);
  });

  test(`${path}: a tab that has played keeps to its own guest, and the other one is not touched`, async () => {
    const store = new MemoryStateStore();
    const call = client(store);
    const first = await guest(call, 'usr_person_one');
    const second = await guest(call, 'usr_person_two');
    await rated(store, 'usr_person_one');
    await rated(store, 'usr_person_two', -14);
    const res = await signUp(call, `own_${path}`, { guestId: 'usr_person_two', lastGuestId: 'usr_person_one' }, `${first}; ${second}`);
    assert.deepEqual([res.data.account.matchesPlayed, res.data.account.elo, res.data.claimedLastGuest], [1, 1606, false]);
  });
}

test('the remembered guest needs its own cookie, and a guest with a friend is not "empty"', async () => {
  const store = new MemoryStateStore();
  const call = client(store);
  await guest(call, 'usr_victim_last');
  await rated(store, 'usr_victim_last');
  const mine = await guest(call, 'usr_attacker');
  const stolen = await register(call, 'thief', { guestId: 'usr_attacker', lastGuestId: 'usr_victim_last' }, mine);
  assert.deepEqual([stolen.data.account.matchesPlayed, stolen.data.claimedLastGuest], [0, false]);

  const befriended = await guest(call, 'usr_has_friend');
  const pal = (await call('/api/accounts/register', { username: 'pal', password: PASSWORD, displayName: 'Pal' })).data;
  const asked = await call('/api/social/friends/request', { sender: { userId: 'usr_has_friend', displayName: 'F', avatar: '🐺' }, targetUserId: pal.account.id }, { cookie: befriended });
  await call('/api/social/friends/respond', { userId: pal.account.id, requestId: asked.data.request.id, decision: 'accept' }, bearer(pal.token));
  const other = await guest(call, 'usr_other_tab');
  await rated(store, 'usr_other_tab');
  const res = await register(call, 'friendly', { guestId: 'usr_has_friend', lastGuestId: 'usr_other_tab' }, `${befriended}; ${other}`);
  assert.deepEqual([res.data.account.matchesPlayed, res.data.claimedLastGuest], [0, false]);
});
