import test from 'node:test';
import assert from 'node:assert/strict';

const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
const addTimer = (fn: () => void, ms: number) => timers.push({ fn, ms, cleared: false });
const clearTimer = (id: number) => {
  if (timers[id - 1]) timers[id - 1].cleared = true;
};
const winListeners = new Map<string, () => void>();
const sockets: FakeSocket[] = [];
class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  sent: Array<{ type: string; code?: string }> = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  onerror?: () => void;
  constructor(public url: string) {
    sockets.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  close() {
    this.readyState = 3;
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }
}
const store = new Map([['werewolf_lang', 'en']]);
let fetchImpl: (url: string) => Promise<unknown> = async () => ({});
Object.assign(globalThis, {
  window: {
    location: { protocol: 'http:', host: 'x' },
    setTimeout: addTimer,
    setInterval: addTimer,
    clearTimeout: clearTimer,
    clearInterval: clearTimer,
    addEventListener: (e: string, fn: () => void) => winListeners.set(e, fn),
  },
  document: { hidden: false, addEventListener: () => {} },
  WebSocket: FakeSocket,
  fetch: (url: string) => fetchImpl(url),
  localStorage: { getItem: (k: string) => store.get(k) ?? null },
});

const { realtimeClient } = await import('./realtimeClient.ts');
const events: Array<{ type: string; message?: string; reason?: string }> = [];
realtimeClient.subscribe((e) => events.push(e as (typeof events)[number]));
sockets[0].open();
const user = { id: 'u1', name: 'A', avatar: 'a', elo: 1 };
const roomSockets = (code: string) => sockets.filter((s) => s.url.endsWith(`?room=${code}`));

test('actions queued for a dead room socket never leak into the next room', () => {
  realtimeClient.createOrJoinRoom({ code: 'AAAA', user });
  roomSockets('AAAA')[0].open();
  roomSockets('AAAA')[0].drop();
  realtimeClient.leaveRoom('AAAA', 'u1');
  realtimeClient.createOrJoinRoom({ code: 'BBBB', user });
  const next = roomSockets('BBBB')[0];
  next.open();
  assert.deepEqual(next.sent.map((m) => `${m.type}:${m.code}`), ['room:join:BBBB']);
  realtimeClient.leaveRoom('BBBB', 'u1');
});

test('network back while on HTTP fallback probes WebSocket right away', async () => {
  fetchImpl = async () => {
    throw new Error('offline');
  };
  realtimeClient.createOrJoinRoom({ code: 'CCCC', user });
  roomSockets('CCCC')[0].drop();
  timers.filter((t) => !t.cleared && t.ms === 1500).at(-1)!.fn();
  roomSockets('CCCC')[1].drop();
  assert.equal(realtimeClient.getTransportMode(), 'http');
  const before = timers.length;
  winListeners.get('online')!();
  assert.ok(timers.slice(before).some((t) => !t.cleared && t.ms <= 500), 'no quick WS probe scheduled');
});

test('a poll that answers after leaving the room is ignored, and kick text follows the language', async () => {
  let answer!: (v: unknown) => void;
  const json = (body: unknown) => ({ status: 200, json: async () => body });
  fetchImpl = async (url) =>
    url.includes('/join')
      ? json({ ok: true, playerSecret: 's', room: { code: 'CCCC', version: 1, status: 'waiting' } })
      : url.includes('/state')
        ? new Promise((r) => (answer = r))
        : json({ ok: true, rooms: [] });
  realtimeClient.createOrJoinRoom({ code: 'CCCC', user });
  await new Promise((r) => setImmediate(r));
  const poll = timers.filter((t) => !t.cleared && t.ms === 1000).at(-1)!;
  poll.fn();
  realtimeClient.leaveRoom('CCCC', 'u1');
  events.length = 0;
  answer(json({ ok: true, room: { code: 'CCCC', version: 2, status: 'in_match' } }));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(events.filter((e) => e.type.startsWith('room:') && e.type !== 'room:list'), []);

  realtimeClient.createOrJoinRoom({ code: 'CCCC', user });
  await new Promise((r) => setImmediate(r));
  timers.filter((t) => !t.cleared && t.ms === 1000).at(-1)!.fn();
  events.length = 0;
  answer(json({ kicked: true }));
  await new Promise((r) => setImmediate(r));
  assert.match(events.find((e) => e.type === 'room:kicked')!.reason!, /host removed/i);
});
