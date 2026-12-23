// Test helper: an in-memory Durable Object storage, with real SQLite through node:sqlite.
import { DatabaseSync } from 'node:sqlite';
import type { DurableObjectStorageLike } from './doStateStore.ts';

export function createFakeStorage(backing = new Map<string, unknown>()): DurableObjectStorageLike {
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

export function createSqliteStorage(backing = new Map<string, unknown>(), db = new DatabaseSync(':memory:')) {
  const base = createFakeStorage(backing) as unknown as Record<string, unknown>;
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const stmts = query.split(';').map((q) => q.trim()).filter(Boolean);
      let rows: Record<string, unknown>[] = [];
      for (const q of stmts) {
        const st = db.prepare(q);
        if (/^\s*(SELECT|PRAGMA)/i.test(q)) rows = st.all(...(bindings as never[])) as never;
        else st.run(...(bindings as never[]));
      }
      return { toArray: () => rows, one: () => rows[0] };
    },
  };
  let depth = 0;
  const storage = {
    ...base,
    sql,
    transactionSync<T>(fn: () => T): T {
      if (depth++ > 0) {
        try {
          return fn();
        } finally {
          depth--;
        }
      }
      db.exec('BEGIN');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  } as unknown as DurableObjectStorageLike;
  return { storage, backing, db };
}
