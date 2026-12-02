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
  };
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
