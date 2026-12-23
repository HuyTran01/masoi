import test from 'node:test';
import assert from 'node:assert/strict';
import { claimGuestIdentity, forgetGuestIdentity, rememberGuestName } from './guestIdentity.ts';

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
set('fetch', async (url: string) => ({ status: cookieLost.has(new URL(url, 'http://x').searchParams.get('userId')!) ? 403 : 200 }));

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

test('an adopted id whose cookie is gone is replaced; a playing tab keeps its id', async () => {
  const tab = await openTab();
  cookieLost = new Set([tab.id!]);
  tab.close();
  const reloaded = await openTab(tab.session);
  assert.equal(reloaded.id, tab.id, 'a reload never changes the guest');
  reloaded.close();
  const fresh = await openTab();
  assert.notEqual(fresh.id, tab.id);
  fresh.close();
  cookieLost = new Set();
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
