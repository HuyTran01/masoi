import fs from 'node:fs';
import path from 'node:path';
import { getDeployStore, getStore } from '@netlify/blobs';
import type { AccountsStore, DatabaseAccountRecord } from './auth.ts';
import { readAccountsDb, writeAccountsDb } from './auth.ts';
import type { SocialStore } from './socialStore.ts';

export interface StateStore {
  readonly kind: 'memory' | 'local-node' | 'netlify-blobs' | 'durable-object';
  /** Optional row-level accounts backend (Durable Object SQLite); other stores keep `accounts/list`. */
  readonly accounts?: AccountsStore;
  /** Optional row-level social backend (Durable Object SQLite); other stores keep the KV arrays. */
  readonly social?: SocialStore;
  getJSON<T>(key: string): Promise<T | null>;
  setJSON<T>(key: string, value: T): Promise<void>;
  setJSONIfNew<T>(key: string, value: T): Promise<boolean>;
  delete(key: string): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
}

// Per-store, per-key async mutex to prevent read-modify-write lost updates under concurrent requests.
const storeLocks = new WeakMap<StateStore, Map<string, Promise<unknown>>>();

export async function runWithKeyLock<T>(
  store: StateStore,
  key: string,
  task: () => Promise<T>
): Promise<T> {
  let map = storeLocks.get(store);
  if (!map) {
    map = new Map<string, Promise<unknown>>();
    storeLocks.set(store, map);
  }
  const prev = map.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  map.set(key, chained);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (map.get(key) === chained) {
      map.delete(key);
    }
  }
}

export interface NetlifyContextLike {
  deploy?: {
    context?: string;
  };
}

export function readEnv(key: string): string | undefined {
  const netlifyEnv = (
    globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } }
  ).Netlify?.env;
  if (typeof netlifyEnv?.get === 'function') {
    const val = netlifyEnv.get(key);
    if (val !== undefined) return val;
  }
  return process.env[key];
}

export function hasNetlifyBlobsEnv(): boolean {
  const g = globalThis as Record<string, unknown>;
  return Boolean(g.netlifyBlobsContext || readEnv('NETLIFY_BLOBS_CONTEXT'));
}

/**
 * Netlify Blobs house rule: site-wide store ONLY on production deploys;
 * deploy-scoped store on deploy previews / branch deploys / dev so previews
 * never overwrite production data.
 */
export function resolveNetlifyStoreMode(context?: NetlifyContextLike): 'site' | 'deploy' {
  const deployContext = context?.deploy?.context ?? readEnv('CONTEXT');
  return deployContext === 'production' ? 'site' : 'deploy';
}

export class MemoryStateStore implements StateStore {
  readonly kind = 'memory' as const;
  private data = new Map<string, string>();

  async getJSON<T>(key: string): Promise<T | null> {
    const raw = this.data.get(key);
    if (raw === undefined) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJSON<T>(key: string, value: T): Promise<void> {
    this.data.set(key, JSON.stringify(value));
  }

  async setJSONIfNew<T>(key: string, value: T): Promise<boolean> {
    if (this.data.has(key)) return false;
    this.data.set(key, JSON.stringify(value));
    return true;
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }

  async listKeys(prefix: string): Promise<string[]> {
    const out: string[] = [];
    for (const k of this.data.keys()) {
      if (k.startsWith(prefix)) out.push(k);
    }
    return out;
  }

  clear(): void {
    this.data.clear();
  }
}

function isDurableCollectionKey(key: string): boolean {
  return (
    key.startsWith('social/') ||
    key.startsWith('matches/') ||
    key.startsWith('feedback/') ||
    key.startsWith('meta/') ||
    key.startsWith('admin/') // password, AI settings, the closed switch
  );
}

function readLocalDurableFile(filePath: string): Record<string, unknown> {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    }
  } catch {
    // ignore corrupt durable file and start fresh
  }
  return {};
}

function writeLocalDurableFile(filePath: string, data: Record<string, unknown>): void {
  try {
    const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    // Owner only: it holds the AI key and the admin password's hash.
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    } catch {
      // ignore disk write failure in read-only sandbox
    }
  }
}

/**
 * Local Node server store: keeps accounts persisted in `.accounts_db.json`
 * and persists durable social/match/meta collections in a sibling `.masoi_state_db.json`,
 * while keeping transient room snapshots in memory for low-latency realtime gameplay.
 */
export function createLocalNodeStateStore(accountsDbPath: string): StateStore {
  const mem = new MemoryStateStore();
  const durableFilePath = path.join(path.dirname(accountsDbPath), '.masoi_state_db.json');
  const durableCache: Record<string, unknown> = readLocalDurableFile(durableFilePath);
  try {
    fs.chmodSync(durableFilePath, 0o600); // one written before this rule
  } catch {
    // not there yet
  }

  const flushDurable = () => {
    writeLocalDurableFile(durableFilePath, durableCache);
  };

  return {
    kind: 'local-node',
    async getJSON<T>(key: string): Promise<T | null> {
      if (key === 'accounts/list') {
        return readAccountsDb(accountsDbPath) as unknown as T;
      }
      if (isDurableCollectionKey(key)) {
        const val = durableCache[key];
        return val === undefined ? null : (JSON.parse(JSON.stringify(val)) as T);
      }
      return mem.getJSON<T>(key);
    },
    async setJSON<T>(key: string, value: T): Promise<void> {
      if (key === 'accounts/list' && Array.isArray(value)) {
        writeAccountsDb(accountsDbPath, value as unknown as DatabaseAccountRecord[]);
        return;
      }
      if (isDurableCollectionKey(key)) {
        durableCache[key] = JSON.parse(JSON.stringify(value));
        flushDurable();
        return;
      }
      await mem.setJSON(key, value);
    },
    async setJSONIfNew<T>(key: string, value: T): Promise<boolean> {
      if (key === 'accounts/list') {
        const current = readAccountsDb(accountsDbPath);
        if (current.length > 0) return false;
        if (Array.isArray(value)) {
          writeAccountsDb(accountsDbPath, value as unknown as DatabaseAccountRecord[]);
        }
        return true;
      }
      if (isDurableCollectionKey(key)) {
        if (key in durableCache) return false;
        durableCache[key] = JSON.parse(JSON.stringify(value));
        flushDurable();
        return true;
      }
      return mem.setJSONIfNew(key, value);
    },
    async delete(key: string): Promise<void> {
      if (key === 'accounts/list') return;
      if (isDurableCollectionKey(key)) {
        if (key in durableCache) {
          delete durableCache[key];
          flushDurable();
        }
        return;
      }
      await mem.delete(key);
    },
    async listKeys(prefix: string): Promise<string[]> {
      const memKeys = await mem.listKeys(prefix);
      const durableKeys = Object.keys(durableCache).filter((k) => k.startsWith(prefix));
      return Array.from(new Set([...memKeys, ...durableKeys]));
    },
  };
}

const STORE_NAME = 'masoi-state';

export function createNetlifyBlobsStateStore(context?: NetlifyContextLike): StateStore {
  const mode = resolveNetlifyStoreMode(context);
  const store =
    mode === 'site'
      ? getStore({ name: STORE_NAME, consistency: 'strong' })
      : getDeployStore({ name: STORE_NAME, consistency: 'strong' });

  return {
    kind: 'netlify-blobs',
    async getJSON<T>(key: string): Promise<T | null> {
      const value = await store.get(key, { type: 'json' });
      return (value ?? null) as T | null;
    },
    async setJSON<T>(key: string, value: T): Promise<void> {
      await store.setJSON(key, value);
    },
    async setJSONIfNew<T>(key: string, value: T): Promise<boolean> {
      const res = await store.setJSON(key, value, { onlyIfNew: true });
      return Boolean(res.modified);
    },
    async delete(key: string): Promise<void> {
      await store.delete(key);
    },
    async listKeys(prefix: string): Promise<string[]> {
      const { blobs } = await store.list({ prefix });
      return blobs.map((b) => b.key);
    },
  };
}
