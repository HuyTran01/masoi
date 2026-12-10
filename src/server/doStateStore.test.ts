import test from 'node:test';
import assert from 'node:assert/strict';
import { DoStateStore, type DurableObjectStorageLike } from './doStateStore.ts';

function createFakeStorage(backing = new Map<string, unknown>()): DurableObjectStorageLike {
  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const val = backing.get(key);
      return val === undefined ? undefined : (structuredClone(val) as T);
    },
    async put<T = unknown>(key: string, value: T): Promise<void> {
      backing.set(key, structuredClone(value));
    },
    async delete(key: string): Promise<boolean> {
      return backing.delete(key);
    },
    async list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>> {
      const prefix = options?.prefix ?? '';
      const out = new Map<string, T>();
      for (const [k, v] of backing.entries()) {
        if (k.startsWith(prefix)) {
          out.set(k, structuredClone(v) as T);
        }
      }
      return out;
    },
  } as unknown as DurableObjectStorageLike;
}

test('DoStateStore prefixes keys with store: and supports get/set/setJSONIfNew/listKeys/delete', async () => {
  const backing = new Map<string, unknown>();
  // Unprefixed DO keys (like rooms/snapshot) must remain untouched and invisible to listKeys
  backing.set('rooms/snapshot', { version: 1, savedAt: 123 });
  const store = new DoStateStore(createFakeStorage(backing));

  assert.equal(store.kind, 'durable-object');
  assert.equal(await store.getJSON('missing/key'), null);

  await store.setJSON('accounts/list', [{ id: 'acc_1', elo: 1500 }]);
  assert.equal(backing.has('store:accounts/list'), true);
  assert.deepEqual(await store.getJSON('accounts/list'), [{ id: 'acc_1', elo: 1500 }]);

  // setJSONIfNew inserts when missing, rejects when present, and handles concurrent calls safely
  const [r1, r2] = await Promise.all([
    store.setJSONIfNew('meta/session_secret', { secret: 'first' }),
    store.setJSONIfNew('meta/session_secret', { secret: 'second' }),
  ]);
  assert.equal(r1, true);
  assert.equal(r2, false);
  assert.deepEqual(await store.getJSON('meta/session_secret'), { secret: 'first' });

  // Null values still count as existing for setJSONIfNew
  assert.equal(await store.setJSONIfNew('meta/null_entry', null), true);
  assert.equal(await store.setJSONIfNew('meta/null_entry', 'later'), false);

  await store.setJSON('social/u1', { friends: ['u2'] });
  await store.setJSON('social/u2', { friends: ['u1'] });
  await store.setJSON('matches/m1', { winner: 'villagers' });

  const socialKeys = await store.listKeys('social/');
  assert.deepEqual(socialKeys.sort(), ['social/u1', 'social/u2']);
  const allKeys = await store.listKeys('');
  assert.equal(allKeys.includes('rooms/snapshot'), false);
  assert.equal(allKeys.includes('social/u1'), true);

  await store.delete('social/u1');
  assert.equal(await store.getJSON('social/u1'), null);
  assert.deepEqual(await store.listKeys('social/'), ['social/u2']);
});

// ---- DoRoomSnapshotStore (per-room snapshot keys) ----
import { DoRoomSnapshotStore } from './doStateStore.ts';
import type { DiskSnapshotPayload } from './realtimeCore.ts';

function createCountingStorage(backing = new Map<string, unknown>()) {
  const stats = { puts: 0, deletes: 0, failNextPut: false };
  const storage = {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const v = backing.get(key);
      return v === undefined ? undefined : (structuredClone(v) as T);
    },
    async put(a: unknown, b?: unknown): Promise<void> {
      if (stats.failNextPut) {
        stats.failNextPut = false;
        throw new Error('boom');
      }
      if (typeof a === 'string') {
        backing.set(a, structuredClone(b));
        stats.puts += 1;
      } else {
        for (const [k, v] of Object.entries(a as Record<string, unknown>)) backing.set(k, structuredClone(v));
        stats.puts += 1;
      }
    },
    async delete(a: unknown): Promise<boolean | number> {
      stats.deletes += 1;
      if (Array.isArray(a)) {
        let n = 0;
        for (const k of a) if (backing.delete(k)) n += 1;
        return n;
      }
      return backing.delete(a as string);
    },
    async list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>> {
      const out = new Map<string, T>();
      for (const [k, v] of backing) if (k.startsWith(options?.prefix ?? '')) out.set(k, structuredClone(v) as T);
      return out;
    },
  } as unknown as DurableObjectStorageLike;
  return { storage, backing, stats };
}

const online = (code: string, pad = 0) =>
  ({ room: { code, updatedAt: 1, pad: 'x'.repeat(pad) }, matchState: null, playerSecrets: {}, kickedSecrets: {}, recentProps: [] }) as never;
const gm = (code: string) => ({ room: { code, updatedAt: 1 }, hostSecret: 's', playerTokens: {} }) as never;
const payload = (onlineRooms: unknown[], gmRooms: unknown[] = [], savedAt = 1000) =>
  ({ version: 1, savedAt, onlineRooms, gmRooms }) as DiskSnapshotPayload;

test('DoRoomSnapshotStore writes per-room keys, skips unchanged rooms, deletes removed rooms only', async () => {
  const { storage, backing, stats } = createCountingStorage();
  const s = new DoRoomSnapshotStore(storage);
  await s.save(payload([online('AAA'), online('BBB')], [gm('GM1')]));
  assert.deepEqual([...backing.keys()].sort(), ['gm:GM1', 'room:AAA', 'room:BBB']);

  const before = stats.puts;
  await s.save(payload([online('AAA'), online('BBB')], [gm('GM1')]));
  assert.equal(stats.puts, before, 'unchanged payload must not write');

  await s.save(payload([online('AAA')], [gm('GM1')]));
  assert.deepEqual([...backing.keys()].sort(), ['gm:GM1', 'room:AAA']);
});

test('DoRoomSnapshotStore restores on cold start and stale keys are cleaned by next save', async () => {
  const { storage, backing } = createCountingStorage();
  await new DoRoomSnapshotStore(storage).save(payload([online('AAA'), online('OLD')], [gm('GM1')], 5000));

  const s2 = new DoRoomSnapshotStore(storage);
  const snap = await s2.loadInitialSnapshot();
  assert.equal(snap?.savedAt, 5000);
  assert.equal(snap?.onlineRooms?.length, 2);
  assert.equal(snap?.gmRooms?.length, 1);

  await s2.save(payload([online('AAA')], [gm('GM1')])); // OLD was expired/skipped by import
  assert.equal(backing.has('room:OLD'), false);
});

test('DoRoomSnapshotStore migrates legacy blob once and keeps the blob for rollback', async () => {
  const backing = new Map<string, unknown>();
  backing.set('rooms/snapshot', payload([online('AAA')], [gm('GM1')], 777));
  const { storage } = createCountingStorage(backing);

  const snap = await new DoRoomSnapshotStore(storage).loadInitialSnapshot();
  assert.equal(snap?.onlineRooms?.length, 1);
  assert.equal(backing.has('room:AAA'), true);
  assert.equal(backing.has('gm:GM1'), true);
  assert.equal(backing.has('meta:rooms_split_v1'), true);
  assert.equal(backing.has('rooms/snapshot'), true, 'legacy blob kept for rollback');

  // Rooms removed later must not resurrect from the legacy blob on the next cold start.
  const s = new DoRoomSnapshotStore(storage);
  await s.loadInitialSnapshot();
  await s.save(payload([], []));
  const again = await new DoRoomSnapshotStore(storage).loadInitialSnapshot();
  assert.equal(again, null);
});

test('DoRoomSnapshotStore blob mode reads and writes the legacy key', async () => {
  const { storage, backing } = createCountingStorage();
  const s = new DoRoomSnapshotStore(storage, { mode: 'blob' });
  assert.equal(await s.loadInitialSnapshot(), null);
  await s.save(payload([online('AAA')]));
  assert.equal(backing.has('rooms/snapshot'), true);
  assert.equal(backing.has('room:AAA'), false);
  assert.equal((await new DoRoomSnapshotStore(storage, { mode: 'blob' }).loadInitialSnapshot())?.onlineRooms?.length, 1);
});

test('DoRoomSnapshotStore persists >1.9MB total across rooms and retries after a failed write', async () => {
  const { storage, backing, stats } = createCountingStorage();
  const s = new DoRoomSnapshotStore(storage);
  const rooms = Array.from({ length: 5 }, (_, i) => online(`R${i}`, 600_000));
  stats.failNextPut = true;
  await s.save(payload(rooms)); // fails, logged, state not committed
  assert.equal(backing.size, 0);
  await s.save(payload(rooms)); // retry writes everything
  assert.equal([...backing.keys()].filter((k) => k.startsWith('room:')).length, 5);
});
