import type { StateStore } from './stateStore.ts';
import {
  applyEloDeltaToAccount,
  DEMO_ACCOUNT_IDS,
  DRAFT_ACCOUNT_IDS,
  getDefaultSeedAccounts,
  normalizeAccountRecord,
  type AccountQueryOptions,
  type AccountsStore,
  type DatabaseAccountRecord,
  type EloAccountUpdateEntry,
} from './auth.ts';
import type { DiskSnapshotPayload } from './realtimeCore.ts';
import type { OpenRoomSummary, StoredOnlineRoomSnapshot } from './realtimeRooms.ts';
import type { StoredGMRoomSnapshot } from './gmRooms.ts';
import {
  FRIEND_REQUEST_TTL_MS,
  MAX_MATCH_HISTORY_PER_USER,
  type FriendRequestRecord,
  type FriendshipRecord,
  movedFriendship,
  movedRequest,
  type MatchHistoryRecord,
  type SocialProfile,
  type SocialStore,
} from './socialStore.ts';

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  put<T = unknown>(entries: Record<string, T>): Promise<void>;
  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>>;
  sql?: SqlStorageLike;
  transactionSync?<T>(closure: () => T): T;
}

type SqlValue = ArrayBuffer | string | number | null;

export interface SqlStorageLike {
  exec<T extends Record<string, SqlValue>>(
    query: string,
    ...bindings: unknown[]
  ): { toArray(): T[]; one(): T };
}

const STORE_PREFIX = 'store:';
const LEGACY_ACCOUNTS_KEY = `${STORE_PREFIX}accounts/list`;
const SQL_IN_CHUNK = 80; // DO SQLite allows at most 100 bound parameters per statement.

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

interface AccountRow extends Record<string, SqlValue> {
  json: string;
}

const ACCOUNT_COLUMNS =
  'id, username, display_name, display_name_lower, password_hash, region, elo, matches, wins, last_seen_at, created_at, updated_at, json';

/**
 * Accounts as SQLite rows inside the Durable Object: per-row writes instead of rewriting one big array.
 * Search uses instr() on lowercased columns, never LIKE (DO SQLite caps LIKE patterns at 50 bytes).
 */
export class DoSqliteAccountsStore implements AccountsStore {
  private readonly storage: DurableObjectStorageLike;
  private readonly sql: SqlStorageLike;

  constructor(storage: DurableObjectStorageLike) {
    this.storage = storage;
    this.sql = storage.sql!;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      display_name_lower TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      region TEXT NOT NULL,
      elo INTEGER NOT NULL,
      matches INTEGER NOT NULL,
      wins INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      json TEXT NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_accounts_region_elo ON accounts(region, elo DESC, wins DESC)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_accounts_elo ON accounts(elo DESC, wins DESC)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_accounts_wins ON accounts(wins DESC, elo DESC)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_accounts_last_seen ON accounts(last_seen_at DESC)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS accounts_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }

  private tx<T>(fn: () => T): T {
    return this.storage.transactionSync ? this.storage.transactionSync(fn) : fn();
  }

  private parse(row: AccountRow): DatabaseAccountRecord {
    return normalizeAccountRecord(JSON.parse(row.json) as DatabaseAccountRecord);
  }

  private insertRow(acc: DatabaseAccountRecord, orIgnore = false): void {
    const n = normalizeAccountRecord(acc);
    this.sql.exec(
      `INSERT ${orIgnore ? 'OR IGNORE ' : ''}INTO accounts (${ACCOUNT_COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      n.id,
      n.username.toLowerCase(),
      n.displayName,
      n.displayName.toLowerCase(),
      n.passwordHash,
      n.region,
      n.elo,
      n.matchesPlayed,
      n.wins,
      n.lastSeenAt ?? n.updatedAt,
      n.createdAt,
      n.updatedAt,
      JSON.stringify(n)
    );
  }

  private updateRow(acc: DatabaseAccountRecord): DatabaseAccountRecord {
    const n = normalizeAccountRecord(acc);
    this.sql.exec(
      `UPDATE accounts SET display_name=?, display_name_lower=?, password_hash=?, region=?, elo=?, matches=?, wins=?, last_seen_at=?, updated_at=?, json=? WHERE id=?`,
      n.displayName,
      n.displayName.toLowerCase(),
      n.passwordHash,
      n.region,
      n.elo,
      n.matchesPlayed,
      n.wins,
      n.lastSeenAt ?? n.updatedAt,
      n.updatedAt,
      JSON.stringify(n),
      n.id
    );
    return n;
  }

  /** One-time import of the legacy `accounts/list` array; the array itself is kept for ACCOUNTS_BACKEND=kv rollback. */
  async migrateFromLegacyIfNeeded(): Promise<void> {
    const done = () =>
      this.sql.exec<{ value: string }>("SELECT value FROM accounts_meta WHERE key='migrated_v1' LIMIT 1").toArray().length > 0;
    if (done()) return;
    // Read outside transactionSync: a sync transaction cannot await.
    const legacy = await this.storage.get<DatabaseAccountRecord[]>(LEGACY_ACCOUNTS_KEY);
    const dropDemo = process.env.SEED_DEMO_ACCOUNTS !== '1';
    const records = Array.isArray(legacy)
      ? legacy.filter((a) => !DRAFT_ACCOUNT_IDS.includes(a.id) && !(dropDemo && DEMO_ACCOUNT_IDS.includes(a.id)))
      : getDefaultSeedAccounts();
    this.tx(() => {
      if (done()) return;
      const cnt = this.sql.exec<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM accounts').one().cnt;
      let imported = 0;
      if (cnt === 0) {
        for (const acc of records) {
          this.insertRow(acc, true);
          imported += 1;
        }
      }
      this.sql.exec(
        "INSERT OR REPLACE INTO accounts_meta (key, value) VALUES ('migrated_v1', ?)",
        JSON.stringify({ migratedAt: Date.now(), importedCount: imported })
      );
    });
  }

  async getById(id: string) {
    const rows = this.sql.exec<AccountRow>('SELECT json FROM accounts WHERE id=? LIMIT 1', id).toArray();
    return rows[0] ? this.parse(rows[0]) : null;
  }

  async getByIds(ids: string[]) {
    const out: DatabaseAccountRecord[] = [];
    for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) {
      const part = ids.slice(i, i + SQL_IN_CHUNK);
      const rows = this.sql
        .exec<AccountRow>(`SELECT json FROM accounts WHERE id IN (${part.map(() => '?').join(',')})`, ...part)
        .toArray();
      out.push(...rows.map((r) => this.parse(r)));
    }
    return out;
  }

  async getByUsername(username: string) {
    const rows = this.sql.exec<AccountRow>('SELECT json FROM accounts WHERE username=? LIMIT 1', username).toArray();
    return rows[0] ? this.parse(rows[0]) : null;
  }

  async listAll() {
    return this.sql.exec<AccountRow>('SELECT json FROM accounts').toArray().map((r) => this.parse(r));
  }

  async create(account: DatabaseAccountRecord) {
    return this.tx(() => {
      const taken = this.sql
        .exec<{ id: string }>('SELECT id FROM accounts WHERE username=? LIMIT 1', account.username.toLowerCase())
        .toArray();
      if (taken.length > 0) return null;
      this.insertRow(account);
      return normalizeAccountRecord(account);
    });
  }

  private updateWhere(
    column: 'id' | 'username',
    value: string,
    updater: (current: DatabaseAccountRecord) => DatabaseAccountRecord
  ) {
    return this.tx(() => {
      const rows = this.sql.exec<AccountRow>(`SELECT json FROM accounts WHERE ${column}=? LIMIT 1`, value).toArray();
      if (!rows[0]) return null;
      return this.updateRow(updater(this.parse(rows[0])));
    });
  }

  async updateById(id: string, updater: (c: DatabaseAccountRecord) => DatabaseAccountRecord) {
    return this.updateWhere('id', id, updater);
  }

  async updateByUsername(username: string, updater: (c: DatabaseAccountRecord) => DatabaseAccountRecord) {
    return this.updateWhere('username', username, updater);
  }

  async query(options: Required<Pick<AccountQueryOptions, 'limit' | 'offset'>> & AccountQueryOptions) {
    const where: string[] = [];
    const args: unknown[] = [];
    if (options.region) {
      where.push('region=?');
      args.push(options.region);
    }
    if (options.playedOnly) where.push('matches>0');
    const q = String(options.q || '');
    if (q) {
      where.push(
        `(instr(display_name_lower,?)>0 OR lower(id)=?)`
      );
      args.push(q, q);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order =
      options.sort === 'wins'
        ? 'wins DESC, elo DESC'
        : options.sort === 'recent'
          ? 'last_seen_at DESC'
          : 'elo DESC, wins DESC';
    return this.tx(() => {
      const total = this.sql.exec<{ total: number }>(`SELECT COUNT(*) AS total FROM accounts ${clause}`, ...args).one().total;
      const rows = this.sql
        .exec<AccountRow>(`SELECT json FROM accounts ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, options.limit, options.offset)
        .toArray();
      return { accounts: rows.map((r) => this.parse(r)), total };
    });
  }

  applyEloUpdatesSync(updates: EloAccountUpdateEntry[], now: number): void {
    const byId = new Map(updates.map((u) => [u.userId, u]));
    const ids = [...byId.keys()];
    this.tx(() => {
      for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) {
        const part = ids.slice(i, i + SQL_IN_CHUNK);
        const rows = this.sql
          .exec<AccountRow>(`SELECT json FROM accounts WHERE id IN (${part.map(() => '?').join(',')})`, ...part)
          .toArray();
        for (const row of rows) {
          const acc = this.parse(row);
          this.updateRow(applyEloDeltaToAccount(acc, byId.get(acc.id)!, now));
        }
      }
    });
  }

  async applyEloUpdates(updates: EloAccountUpdateEntry[], now: number) {
    this.applyEloUpdatesSync(updates, now);
  }

  async deleteById(id: string): Promise<boolean> {
    return this.tx(() => {
      const had = this.sql.exec<{ id: string }>('SELECT id FROM accounts WHERE id=? LIMIT 1', id).toArray().length > 0;
      if (!had) return false;
      this.sql.exec('DELETE FROM accounts WHERE id=?', id);
      return true;
    });
  }
}

interface JsonRow extends Record<string, SqlValue> {
  json: string;
}

const LEGACY_FRIEND_REQUESTS_KEY = `${STORE_PREFIX}social/friend_requests`;
const LEGACY_FRIENDSHIPS_KEY = `${STORE_PREFIX}social/friendships`;
const LEGACY_MATCH_HISTORY_KEY = `${STORE_PREFIX}matches/history`;

/**
 * Friendships, friend requests and match history as SQLite rows: one row written per event instead of
 * rewriting a 1,500-2,000 element JSON array. Legacy KV arrays are imported once and left in place for rollback.
 */
export class DoSqliteSocialStore implements SocialStore {
  private readonly storage: DurableObjectStorageLike;
  private readonly sql: SqlStorageLike;

  constructor(storage: DurableObjectStorageLike) {
    this.storage = storage;
    this.sql = storage.sql!;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS friendships (
      id TEXT PRIMARY KEY,
      user_a TEXT NOT NULL,
      user_b TEXT NOT NULL,
      json TEXT NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_friendships_a ON friendships(user_a)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships(user_b)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      receiver_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      json TEXT NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_requests_receiver ON friend_requests(receiver_id, status)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_requests_sender ON friend_requests(sender_id, status)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_requests_created ON friend_requests(created_at)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS match_history (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      json TEXT NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_matches_owner ON match_history(owner_id, created_at DESC)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS social_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }

  private tx<T>(fn: () => T): T {
    return this.storage.transactionSync ? this.storage.transactionSync(fn) : fn();
  }

  async migrateFromLegacyIfNeeded(): Promise<void> {
    const done = () =>
      this.sql.exec<{ value: string }>("SELECT value FROM social_meta WHERE key='migrated_v1' LIMIT 1").toArray().length > 0;
    if (done()) return;
    // Read outside transactionSync: a sync transaction cannot await.
    const [friendships, requests, matches] = await Promise.all([
      this.storage.get<FriendshipRecord[]>(LEGACY_FRIENDSHIPS_KEY),
      this.storage.get<FriendRequestRecord[]>(LEGACY_FRIEND_REQUESTS_KEY),
      this.storage.get<MatchHistoryRecord[]>(LEGACY_MATCH_HISTORY_KEY),
    ]);
    this.tx(() => {
      if (done()) return;
      for (const f of Array.isArray(friendships) ? friendships : []) this.insertFriendship(f, true);
      for (const r of Array.isArray(requests) ? requests : []) this.insertRequest(r, true);
      for (const m of Array.isArray(matches) ? matches : []) this.insertMatchRow(m, true);
      this.sql.exec("INSERT OR REPLACE INTO social_meta (key, value) VALUES ('migrated_v1', ?)", String(Date.now()));
    });
  }

  private insertFriendship(f: FriendshipRecord, orIgnore = false) {
    this.sql.exec(
      `INSERT ${orIgnore ? 'OR IGNORE ' : 'OR REPLACE '}INTO friendships (id, user_a, user_b, json) VALUES (?,?,?,?)`,
      f.id,
      f.userIds[0],
      f.userIds[1],
      JSON.stringify(f)
    );
  }

  private insertRequest(r: FriendRequestRecord, orIgnore = false) {
    this.sql.exec(
      `INSERT ${orIgnore ? 'OR IGNORE ' : 'OR REPLACE '}INTO friend_requests (id, sender_id, receiver_id, status, created_at, json) VALUES (?,?,?,?,?,?)`,
      r.id,
      r.senderId,
      r.receiverId,
      r.status,
      r.createdAt,
      JSON.stringify(r)
    );
  }

  private insertMatchRow(m: MatchHistoryRecord, orIgnore = false) {
    this.sql.exec(
      `INSERT ${orIgnore ? 'OR IGNORE ' : 'OR REPLACE '}INTO match_history (id, owner_id, created_at, json) VALUES (?,?,?,?)`,
      m.id,
      m.ownerId,
      m.createdAt,
      JSON.stringify(m)
    );
  }

  private parseAll<T>(rows: JsonRow[]): T[] {
    return rows.map((r) => JSON.parse(r.json) as T);
  }

  async friendsOf(userId: string) {
    return this.parseAll<FriendshipRecord>(
      this.sql.exec<JsonRow>('SELECT json FROM friendships WHERE user_a=? OR user_b=?', userId, userId).toArray()
    );
  }

  async getFriendship(pairId: string) {
    const rows = this.sql.exec<JsonRow>('SELECT json FROM friendships WHERE id=? LIMIT 1', pairId).toArray();
    return rows[0] ? (JSON.parse(rows[0].json) as FriendshipRecord) : null;
  }

  async putFriendship(f: FriendshipRecord) {
    this.insertFriendship(f);
  }

  async deleteFriendship(pairId: string) {
    return this.tx(() => {
      const had = this.sql.exec<{ id: string }>('SELECT id FROM friendships WHERE id=? LIMIT 1', pairId).toArray().length > 0;
      if (had) this.sql.exec('DELETE FROM friendships WHERE id=?', pairId);
      return had;
    });
  }

  async pendingFor(userId: string) {
    return this.parseAll<FriendRequestRecord>(
      this.sql
        .exec<JsonRow>(
          "SELECT json FROM friend_requests WHERE status='pending' AND (sender_id=? OR receiver_id=?)",
          userId,
          userId
        )
        .toArray()
    );
  }

  async getRequest(id: string) {
    const rows = this.sql.exec<JsonRow>('SELECT json FROM friend_requests WHERE id=? LIMIT 1', id).toArray();
    return rows[0] ? (JSON.parse(rows[0].json) as FriendRequestRecord) : null;
  }

  async findPending(senderId: string, receiverId: string) {
    const rows = this.sql
      .exec<JsonRow>(
        "SELECT json FROM friend_requests WHERE status='pending' AND sender_id=? AND receiver_id=? LIMIT 1",
        senderId,
        receiverId
      )
      .toArray();
    return rows[0] ? (JSON.parse(rows[0].json) as FriendRequestRecord) : null;
  }

  async putRequest(r: FriendRequestRecord) {
    this.sql.exec('DELETE FROM friend_requests WHERE created_at < ?', r.updatedAt - FRIEND_REQUEST_TTL_MS);
    this.insertRequest(r);
  }

  /** Sync so GameHub can write it inside the same transaction as the idempotent ELO update. */
  addMatchSync(entry: MatchHistoryRecord) {
    this.tx(() => {
      this.insertMatchRow(entry);
      this.sql.exec(
        `DELETE FROM match_history WHERE owner_id=? AND id NOT IN (
           SELECT id FROM match_history WHERE owner_id=? ORDER BY created_at DESC LIMIT ?)`,
        entry.ownerId,
        entry.ownerId,
        MAX_MATCH_HISTORY_PER_USER
      );
    });
  }

  async addMatch(entry: MatchHistoryRecord) {
    this.addMatchSync(entry);
  }

  async listMatches(ownerId: string, limit: number, offset: number) {
    return this.tx(() => {
      const total = this.sql
        .exec<{ total: number }>('SELECT COUNT(*) AS total FROM match_history WHERE owner_id=?', ownerId)
        .one().total;
      const rows = this.sql
        .exec<JsonRow>(
          'SELECT json FROM match_history WHERE owner_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',
          ownerId,
          limit,
          offset
        )
        .toArray();
      return { records: this.parseAll<MatchHistoryRecord>(rows), total };
    });
  }

  async reassignUser(fromId: string, to: SocialProfile) {
    return this.tx(() => {
      const otherIds: string[] = [];
      const friendships = this.parseAll<FriendshipRecord>(
        this.sql.exec<JsonRow>('SELECT json FROM friendships WHERE user_a=? OR user_b=?', fromId, fromId).toArray()
      );
      this.sql.exec('DELETE FROM friendships WHERE user_a=? OR user_b=?', fromId, fromId);
      for (const f of friendships) {
        const moved = movedFriendship(f, fromId, to);
        if (!moved) continue;
        this.insertFriendship(moved);
        otherIds.push(moved.userIds.find((id) => id !== to.userId)!);
      }
      const requests = this.parseAll<FriendRequestRecord>(
        this.sql.exec<JsonRow>('SELECT json FROM friend_requests WHERE sender_id=? OR receiver_id=?', fromId, fromId).toArray()
      );
      for (const r of requests) {
        if (r.status === 'pending') otherIds.push(r.senderId === fromId ? r.receiverId : r.senderId);
        this.insertRequest(movedRequest(r, fromId, to));
      }
      const matches = this.parseAll<MatchHistoryRecord>(
        this.sql.exec<JsonRow>('SELECT json FROM match_history WHERE owner_id=?', fromId).toArray()
      ).map((m) => ({ ...m, ownerId: to.userId }));
      for (const m of matches) this.insertMatchRow(m);
      return { matches, otherIds };
    });
  }

  async deleteUserData(userId: string): Promise<void> {
    this.tx(() => {
      this.sql.exec('DELETE FROM friendships WHERE user_a=? OR user_b=?', userId, userId);
      this.sql.exec('DELETE FROM friend_requests WHERE sender_id=? OR receiver_id=?', userId, userId);
      this.sql.exec('DELETE FROM match_history WHERE owner_id=?', userId);
    });
  }
}

interface OpenRoomRow extends Record<string, SqlValue> {
  code: string;
  updated_at: number;
  json: string;
}

/** An unchanged open-room row is rewritten only this often, to keep its stamp alive. */
const OPEN_ROOM_REFRESH_MS = 10 * 60_000;

/**
 * GlobalHub SQLite directory: caches open room summaries pushed by GameRoom DOs
 * and enforces match-level idempotency (`elo_applied`) for ELO updates.
 */
export class DoHubDirectoryStore {
  private readonly storage: DurableObjectStorageLike;
  private readonly sql: SqlStorageLike;

  constructor(storage: DurableObjectStorageLike) {
    this.storage = storage;
    this.sql = storage.sql!;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS open_rooms (
      code TEXT PRIMARY KEY,
      updated_at INTEGER NOT NULL,
      json TEXT NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_open_rooms_updated ON open_rooms(updated_at DESC)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS elo_applied (
      match_key TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )`);
  }

  private tx<T>(fn: () => T): T {
    return this.storage.transactionSync ? this.storage.transactionSync(fn) : fn();
  }

  /** Writes only what a list reader can see change: every written row counts against the day's quota. */
  upsertOpenRoom(summary: OpenRoomSummary): void {
    this.sql.exec(
      `INSERT INTO open_rooms (code, updated_at, json) VALUES (?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET updated_at = excluded.updated_at, json = excluded.json
       WHERE excluded.updated_at - open_rooms.updated_at >= ${OPEN_ROOM_REFRESH_MS}
          OR json_remove(excluded.json, '$.updatedAt') <> json_remove(open_rooms.json, '$.updatedAt')`,
      summary.code,
      summary.updatedAt,
      JSON.stringify(summary)
    );
  }

  has(code: string): boolean {
    return this.sql.exec('SELECT code FROM open_rooms WHERE code=?', code).toArray().length > 0;
  }

  removeOpenRoom(code: string): void {
    this.sql.exec('DELETE FROM open_rooms WHERE code=?', code);
  }

  /** The stamp of an unchanged row may lag by the refresh window, so the sweep waits that much longer. */
  listOpenRooms(now = Date.now(), ttlMs = 2 * 60 * 60 * 1000 + OPEN_ROOM_REFRESH_MS): OpenRoomSummary[] {
    this.sql.exec('DELETE FROM open_rooms WHERE updated_at < ?', now - ttlMs);
    const rows = this.sql
      .exec<OpenRoomRow>(
        `SELECT code, updated_at, json FROM open_rooms
         WHERE json_extract(json, '$.status') = 'waiting' AND IFNULL(json_extract(json, '$.connectedHumanCount'), 1) > 0
         ORDER BY json_extract(json, '$.connectedHumanCount') DESC, json_extract(json, '$.createdAt') LIMIT 24`
      )
      .toArray();
    const out: OpenRoomSummary[] = [];
    for (const r of rows) {
      try {
        out.push(JSON.parse(r.json) as OpenRoomSummary);
      } catch {
        // ignore malformed entry
      }
    }
    return out;
  }

  /** Keys older than this can never be replayed (rooms live <2h), so the table stays bounded over the years. */
  private pruneEloApplied(now: number) {
    this.sql.exec('DELETE FROM elo_applied WHERE applied_at < ?', now - 30 * 24 * 60 * 60 * 1000);
  }

  tryMarkEloApplied(matchKey: string, now = Date.now()): boolean {
    return this.tx(() => {
      this.pruneEloApplied(now);
      const existing = this.sql
        .exec<{ match_key: string }>('SELECT match_key FROM elo_applied WHERE match_key=? LIMIT 1', matchKey)
        .toArray();
      if (existing.length > 0) return false;
      this.sql.exec('INSERT INTO elo_applied (match_key, applied_at) VALUES (?, ?)', matchKey, now);
      return true;
    });
  }

  applyEloIdempotent(matchKey: string, applyFn: () => void, now = Date.now()): boolean {
    return this.tx(() => {
      this.pruneEloApplied(now);
      const existing = this.sql
        .exec<{ match_key: string }>('SELECT match_key FROM elo_applied WHERE match_key=? LIMIT 1', matchKey)
        .toArray();
      if (existing.length > 0) return false;
      this.sql.exec('INSERT INTO elo_applied (match_key, applied_at) VALUES (?, ?)', matchKey, now);
      applyFn();
      return true;
    });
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
  readonly accounts?: AccountsStore;
  readonly social?: DoSqliteSocialStore;
  /** Resolves once the SQLite tables are ready (and legacy KV data imported). */
  readonly ready: Promise<void>;

  // 'kv' backends are the rollback: data stays in the legacy KV arrays.
  constructor(
    storage: DurableObjectStorageLike,
    opts?: { accountsBackend?: 'sqlite' | 'kv'; socialBackend?: 'sqlite' | 'kv' }
  ) {
    this.storage = storage;
    const pending: Array<Promise<void>> = [];
    if ((opts?.accountsBackend ?? 'sqlite') !== 'kv' && storage.sql) {
      const sqlite = new DoSqliteAccountsStore(storage);
      this.accounts = sqlite;
      pending.push(sqlite.migrateFromLegacyIfNeeded());
    }
    if ((opts?.socialBackend ?? 'sqlite') !== 'kv' && storage.sql) {
      const social = new DoSqliteSocialStore(storage);
      this.social = social;
      pending.push(social.migrateFromLegacyIfNeeded());
    }
    this.ready = Promise.all(pending).then(() => undefined);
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
