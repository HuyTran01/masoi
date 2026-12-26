import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_ONLINE_ROOM_KEY, claimGuestIdentity, dropClaimedTabGuest, forgetGuestIdentity, keepsGuestCookie, markGuestsClaimed, rememberGuestName } from './guestIdentity.ts';
import { isOwnSignIn, otherOwner } from './account.ts';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const local = memory();
const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, value });
set('localStorage', local);

/** Just enough Web Locks: shared/exclusive, ifAvailable, released when the tab closes. */
const held: Array<{ name: string; mode: string; tab: object }> = [];
const locksFor = (tab: object) => ({
  request(name: string, options: LockOptions, fn: (lock: object | null) => unknown) {
    const mode = options.mode ?? 'exclusive';
    const busy = held.some((h) => h.name === name && (mode === 'exclusive' || h.mode === 'exclusive'));
    if (busy) return options.ifAvailable ? Promise.resolve(fn(null)) : new Promise(() => {});
    const entry = { name, mode, tab };
    held.push(entry);
    const result = fn(entry);
    if (!(result instanceof Promise)) held.splice(held.indexOf(entry), 1);
    return Promise.resolve(result);
  },
});

let cookieLost = new Set<string>();
let serverDelay = 0;
const calls: Array<{ url: string; init?: RequestInit }> = [];
set('fetch', async (url: string, init?: RequestInit) => {
  calls.push({ url, init });
  if (serverDelay) await new Promise((r) => setTimeout(r, serverDelay));
  return { status: cookieLost.has(new URL(url, 'http://x').searchParams.get('userId')!) ? 403 : 200 };
});

/** Opens a tab: its own sessionStorage (or the one it had before a reload). */
async function openTab(session = memory(), locks = true) {
  const tab = {};
  set('sessionStorage', session);
  set('navigator', locks ? { locks: locksFor(tab) } : {});
  await claimGuestIdentity();
  return {
    session,
    id: session.getItem('werewolf_client_uid'),
    name: session.getItem('werewolf_guest_name'),
    close: () => held.splice(0, held.length, ...held.filter((h) => h.tab !== tab)),
  };
}

test('closing the tab keeps the guest; two tabs at once are two guests; a reload stays itself', async () => {
  const first = await openTab();
  assert.match(first.id!, /^usr_/);
  rememberGuestName(first.id!, 'Khách 7');
  const second = await openTab();
  assert.notEqual(second.id, first.id);

  first.close();
  const back = await openTab();
  assert.deepEqual([back.id, back.name], [first.id, 'Khách 7'], 'the second tab did not take over the remembered guest');
  back.close();
  second.close();

  const again = await openTab();
  assert.equal(again.id, first.id);
  again.close();
  const reloaded = await openTab(again.session);
  assert.equal(reloaded.id, first.id);
  reloaded.close();
});

test('a claimed guest is not reused, and without Web Locks nothing changes', async () => {
  const tab = await openTab();
  forgetGuestIdentity();
  tab.close();
  const next = await openTab();
  assert.notEqual(next.id, tab.id);
  next.close();
  assert.equal((await openTab(memory(), false)).id, null, 'the app makes its own id, as before');
});

/** What is on screen when the late answer arrives: nothing yet, the title, or the title with a room open. */
let screen: 'blank' | 'title' | 'room' = 'title';
let reloads = 0;
set('document', {
  getElementById: () => ({ firstChild: screen === 'blank' ? null : {} }),
  querySelector: (q: string) => (q.includes('title-command-dock') || (q.includes('dialog') && screen === 'room') ? {} : null),
});
set('location', { reload: () => void reloads++ });
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

test('a new or reloaded tab sends nothing of its own; an adopted one renders before the answer', async () => {
  const fresh = await openTab();
  const id = fresh.id!;
  assert.equal(keepsGuestCookie(id), true);
  fresh.close();
  calls.length = 0;
  (await openTab(fresh.session)).close(); // reload
  assert.equal(calls.length, 0);

  serverDelay = 1500;
  const started = Date.now();
  const adopted = await openTab();
  assert.ok(Date.now() - started < 500, 'did not wait for the slow server');
  assert.equal(adopted.id, id);
  assert.deepEqual(calls.map((c) => c.init?.signal), [undefined], 'the request is left to finish: it carries the cookie');
  await settle(1600);
  assert.equal(reloads, 0);
  adopted.close();
  serverDelay = 0;
});

for (const [name, where, expected] of [
  ['on the title screen: start over at once', 'title', 1],
  ['before anything is drawn: start over at once', 'blank', 1],
  ['in a room: no reload', 'room', 0],
] as const) {
  test(`a lost cookie ${name}`, async () => {
    const first = await openTab();
    first.close();
    screen = where;
    reloads = 0;
    cookieLost = new Set([first.id!]);
    const adopted = await openTab();
    assert.equal(adopted.id, first.id, 'rendered with the remembered id');
    await settle();
    assert.equal(reloads, expected);
    assert.equal(keepsGuestCookie(first.id!), false);
    adopted.close();

    if (where === 'room') {
      adopted.session.setItem(ACTIVE_ONLINE_ROOM_KEY, 'ONL-1234');
      const seated = await openTab(adopted.session); // a reload in the room
      assert.equal(seated.id, first.id, 'the seat goes by this id');
      seated.close();
      adopted.session.removeItem(ACTIVE_ONLINE_ROOM_KEY); // left the room
    }
    calls.length = 0;
    const next = await openTab(adopted.session); // the next load
    assert.notEqual(next.id, first.id);
    assert.equal(keepsGuestCookie(next.id!), true);
    assert.equal(calls.length, 0, 'a new id asks nothing, so it cannot loop');
    next.close();
    cookieLost = new Set();
  });
}

test('a guest an account took is never started from again, in this tab or a new one', async () => {
  local.removeItem('werewolf_last_guest');
  const one = await openTab();
  one.close();
  const id = one.id!;
  markGuestsClaimed(id, undefined, 'acc_x'); // registered in another tab
  assert.equal(local.getItem('werewolf_claimed_guests'), JSON.stringify([id]));

  const seated = memory();
  seated.setItem('werewolf_client_uid', id);
  seated.setItem(ACTIVE_ONLINE_ROOM_KEY, 'ONL-1');
  const inRoom = await openTab(seated);
  assert.equal(inRoom.id, id, 'kept while the seat is held, to ask for it back');
  assert.equal(local.getItem('werewolf_last_guest'), null, 'but never remembered again');
  set('sessionStorage', seated);
  dropClaimedTabGuest(); // signing out
  assert.equal(seated.getItem('werewolf_client_uid'), null);
  inRoom.close();

  for (const locks of [true, false]) {
    local.setItem('werewolf_last_guest', JSON.stringify({ id }));
    const reloaded = memory();
    reloaded.setItem('werewolf_client_uid', id);
    const tab = await openTab(reloaded, locks);
    assert.notEqual(tab.id, id);
    tab.close();
    assert.notEqual(JSON.parse(local.getItem('werewolf_last_guest') || 'null')?.id, id);
  }
  local.setItem('werewolf_last_guest', JSON.stringify({ id }));
  const fresh = await openTab();
  assert.notEqual(fresh.id, id);
  fresh.close();

  markGuestsClaimed(...Array.from({ length: 25 }, (_, i) => `usr_${i}`));
  const list = JSON.parse(local.getItem('werewolf_claimed_guests')!);
  assert.deepEqual([list.length, list.at(-1)], [20, 'usr_24']);
});

test('two accounts in one browser: neither signs the other out', () => {
  const token = (userId: string) => `${Buffer.from(JSON.stringify({ userId })).toString('base64url')}.sig`;
  assert.equal(isOwnSignIn(token('acc_x'), token('acc_x')), true);
  assert.equal(isOwnSignIn(token('acc_y'), token('acc_x')), false, 'signing out leaves the other account stored');
  assert.equal(isOwnSignIn(null, token('acc_x')), false);
  // a reload after the other tab wrote its profile: the token says who this is
  assert.equal(otherOwner('acc_x', token('acc_y')), 'acc_y');
  assert.equal(otherOwner('usr_guest', token('acc_y')), 'acc_y');
  assert.equal(otherOwner('acc_y', token('acc_y')), null);
  assert.equal(otherOwner('acc_x', null), null);
  assert.equal(otherOwner('acc_x', 'garbage'), null);
});
