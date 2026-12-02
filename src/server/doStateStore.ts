import type { StateStore } from './stateStore.ts';

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>>;
}

const STORE_PREFIX = 'store:';

/**
 * StateStore adapter backed by Cloudflare Durable Object storage.
 * Keys are isolated under `store:` so DO metadata/snapshots (e.g. `rooms/snapshot`) never collide.
 */
export class DoStateStore implements StateStore {
  readonly kind = 'durable-object' as const;
  private readonly storage: DurableObjectStorageLike;
  private readonly keyLocks = new Map<string, Promise<unknown>>();

  constructor(storage: DurableObjectStorageLike) {
    this.storage = storage;
  }

  private withKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.keyLocks.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(
      () => {
        if (this.keyLocks.get(key) === tail) this.keyLocks.delete(key);
      },
      () => {
        if (this.keyLocks.get(key) === tail) this.keyLocks.delete(key);
      }
    );
    this.keyLocks.set(key, tail);
    return run;
  }

  async getJSON<T>(key: string): Promise<T | null> {
    const value = await this.storage.get<T>(`${STORE_PREFIX}${key}`);
    return value === undefined ? null : value;
  }

  async setJSON<T>(key: string, value: T): Promise<void> {
    const normalized = value === undefined ? null : JSON.parse(JSON.stringify(value));
    await this.storage.put(`${STORE_PREFIX}${key}`, normalized);
  }

  async setJSONIfNew<T>(key: string, value: T): Promise<boolean> {
    return this.withKeyLock(key, async () => {
      const prefixed = `${STORE_PREFIX}${key}`;
      const existing = await this.storage.get(prefixed);
      if (existing !== undefined) return false;
      const normalized = value === undefined ? null : JSON.parse(JSON.stringify(value));
      await this.storage.put(prefixed, normalized);
      return true;
    });
  }

  async delete(key: string): Promise<void> {
    await this.storage.delete(`${STORE_PREFIX}${key}`);
  }

  async listKeys(prefix: string): Promise<string[]> {
    const map = await this.storage.list({ prefix: `${STORE_PREFIX}${prefix}` });
    const out: string[] = [];
    for (const k of map.keys()) {
      out.push(k.slice(STORE_PREFIX.length));
    }
    return out;
  }
}
