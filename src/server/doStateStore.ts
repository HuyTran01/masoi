import type { StateStore } from './stateStore.ts';
import type { DiskSnapshotPayload } from './realtimeCore.ts';
import type { StoredOnlineRoomSnapshot } from './realtimeRooms.ts';
import type { StoredGMRoomSnapshot } from './gmRooms.ts';

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  put<T = unknown>(entries: Record<string, T>): Promise<void>;
  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>>;
}

const STORE_PREFIX = 'store:';

const LEGACY_SNAPSHOT_KEY = 'rooms/snapshot';
const ONLINE_ROOM_PREFIX = 'room:';
const GM_ROOM_PREFIX = 'gm:';
const SPLIT_META_KEY = 'meta:rooms_split_v1';
const MAX_LEGACY_BLOB_CHARS = 1_900_000;
const MAX_SINGLE_ROOM_CHARS = 4_000_000; // DO value limit is 8 MB (bytes); chars undercount multibyte text, 4M keeps headroom.
const BATCH_CHUNK_SIZE = 128; // DO put/delete accept at most 128 keys per call.

interface StoredRoomEntry<T> {
  savedAt: number;
  snapshot: T;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Persists online + GM rooms as one DO key per room (`room:<CODE>` / `gm:<CODE>`), awaited and diffed,
 * instead of a single ~2 MB blob. `mode: 'blob'` is the rollback path (legacy `rooms/snapshot`).
 * The legacy blob is never deleted so SNAPSHOT_FORMAT=blob keeps working.
 */
export class DoRoomSnapshotStore {
  private readonly storage: DurableObjectStorageLike;
  private readonly mode: 'per-room' | 'blob';
  private lastSavedOnline = new Map<string, string>();
  private lastSavedGm = new Map<string, string>();
  private pendingPayload: DiskSnapshotPayload | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(storage: DurableObjectStorageLike, opts?: { mode?: 'per-room' | 'blob' }) {
    this.storage = storage;
    this.mode = opts?.mode ?? 'per-room';
  }

  async loadInitialSnapshot(): Promise<Partial<DiskSnapshotPayload> | null> {
    if (this.mode === 'blob') {
      return (await this.storage.get<Partial<DiskSnapshotPayload>>(LEGACY_SNAPSHOT_KEY)) ?? null;
    }
    const [onlineMap, gmMap, migrated] = await Promise.all([
      this.storage.list<StoredRoomEntry<StoredOnlineRoomSnapshot>>({ prefix: ONLINE_ROOM_PREFIX }),
      this.storage.list<StoredRoomEntry<StoredGMRoomSnapshot>>({ prefix: GM_ROOM_PREFIX }),
      this.storage.get<{ migratedAt: number }>(SPLIT_META_KEY),
    ]);

    if (onlineMap.size === 0 && gmMap.size === 0 && !migrated) {
      const legacy = await this.storage.get<Partial<DiskSnapshotPayload>>(LEGACY_SNAPSHOT_KEY);
      if (legacy?.version !== 1) return null;
      const savedAt = legacy.savedAt || Date.now();
      const onlineRooms = (legacy.onlineRooms ?? []).filter((s) => s?.room?.code);
      const gmRooms = (legacy.gmRooms ?? []).filter((s) => s?.room?.code);
      const puts: Array<[string, StoredRoomEntry<unknown>]> = [
        ...onlineRooms.map((s): [string, StoredRoomEntry<unknown>] => [
          ONLINE_ROOM_PREFIX + s.room.code,
          { savedAt, snapshot: s },
        ]),
        ...gmRooms.map((s): [string, StoredRoomEntry<unknown>] => [
          GM_ROOM_PREFIX + s.room.code,
          { savedAt, snapshot: s },
        ]),
      ];
      for (const part of chunk(puts, BATCH_CHUNK_SIZE)) {
        await this.storage.put(Object.fromEntries(part));
      }
      await this.storage.put(SPLIT_META_KEY, { migratedAt: Date.now() });
      for (const s of onlineRooms) this.lastSavedOnline.set(s.room.code, JSON.stringify(s));
      for (const s of gmRooms) this.lastSavedGm.set(s.room.code, JSON.stringify(s));
      return { version: 1, savedAt, onlineRooms, gmRooms };
    }

    let maxSavedAt = 0;
    const onlineRooms: StoredOnlineRoomSnapshot[] = [];
    const gmRooms: StoredGMRoomSnapshot[] = [];
    for (const entry of onlineMap.values()) {
      const snap = entry?.snapshot;
      if (!snap?.room?.code) continue;
      onlineRooms.push(snap);
      // Remembered even if expired: importAllSnapshots skips it, so the next save() deletes the stale key.
      this.lastSavedOnline.set(snap.room.code, JSON.stringify(snap));
      maxSavedAt = Math.max(maxSavedAt, entry.savedAt || 0);
    }
    for (const entry of gmMap.values()) {
      const snap = entry?.snapshot;
      if (!snap?.room?.code) continue;
      gmRooms.push(snap);
      this.lastSavedGm.set(snap.room.code, JSON.stringify(snap));
      maxSavedAt = Math.max(maxSavedAt, entry.savedAt || 0);
    }
    if (onlineRooms.length === 0 && gmRooms.length === 0) return null;
    return { version: 1, savedAt: maxSavedAt || Date.now(), onlineRooms, gmRooms };
  }

  /** Coalesces bursts: only the newest payload is written; resolves when it is durably stored. */
  save(payload: DiskSnapshotPayload): Promise<void> {
    this.pendingPayload = payload;
    if (!this.inFlight) {
      this.inFlight = (async () => {
        try {
          while (this.pendingPayload) {
            const next = this.pendingPayload;
            this.pendingPayload = null;
            await this.writeOnce(next);
          }
        } finally {
          this.inFlight = null;
        }
      })();
    }
    return this.inFlight;
  }

  private async writeOnce(payload: DiskSnapshotPayload): Promise<void> {
    try {
      if (this.mode === 'blob') {
        const s = JSON.stringify(payload);
        if (s.length < MAX_LEGACY_BLOB_CHARS) {
          await this.storage.put(LEGACY_SNAPSHOT_KEY, payload);
        } else {
          console.warn('room snapshot too large, not persisted', s.length);
        }
        return;
      }

      const puts: Array<[string, StoredRoomEntry<unknown>]> = [];
      const deletes: string[] = [];
      const nextOnline = new Map(this.lastSavedOnline);
      const nextGm = new Map(this.lastSavedGm);

      const diff = (
        snaps: Array<{ room: { code: string } }>,
        prefix: string,
        last: Map<string, string>,
        next: Map<string, string>
      ) => {
        const seen = new Set<string>();
        for (const snap of snaps) {
          const code = snap.room.code;
          seen.add(code);
          const json = JSON.stringify(snap);
          if (last.get(code) === json) continue;
          if (json.length >= MAX_SINGLE_ROOM_CHARS) {
            console.warn('room snapshot too large, not persisted', code, json.length);
            continue; // keep the previous stored entry
          }
          puts.push([prefix + code, { savedAt: payload.savedAt, snapshot: snap }]);
          next.set(code, json);
        }
        for (const code of last.keys()) {
          if (seen.has(code)) continue;
          deletes.push(prefix + code);
          next.delete(code);
        }
      };
      diff(payload.onlineRooms, ONLINE_ROOM_PREFIX, this.lastSavedOnline, nextOnline);
      diff(payload.gmRooms, GM_ROOM_PREFIX, this.lastSavedGm, nextGm);

      if (puts.length === 0 && deletes.length === 0) return;
      for (const part of chunk(puts, BATCH_CHUNK_SIZE)) {
        await this.storage.put(Object.fromEntries(part));
      }
      for (const part of chunk(deletes, BATCH_CHUNK_SIZE)) {
        await this.storage.delete(part);
      }
      // Commit only after everything is stored; on error the next save retries the same diff.
      this.lastSavedOnline = nextOnline;
      this.lastSavedGm = nextGm;
    } catch (err) {
      console.error('room snapshot write failed', err);
    }
  }
}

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
