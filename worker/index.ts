import { DurableObject } from 'cloudflare:workers';
import {
  applyOnlineMatchEloUpdates,
  findAccountById,
  tokenOutlived,
  resolveClusterSessionSecret,
} from '../src/server/auth.ts';
import { netKey, takeCodeTry, takeRoomCreate } from '../src/server/loginLimits.ts';
import { readClosed } from '../src/server/gameClosed.ts';
import { dropOnce, noteAccountRoom, type AccountRooms } from '../src/server/accountRooms.ts';
import type { EloUpdateEntry } from '../src/server/onlineMatchEngine.ts';
import type { AiCallLog, AiWho } from '../src/server/aiService.ts';
import { ALARM_FAST_WAKES, countStuckWake, earlierAlarm } from '../src/server/alarmBrake.ts';
import {
  buildMatchHistoryEntry,
  recordMatchHistory,
  type MatchHistoryRecord,
} from '../src/server/socialStore.ts';
import {
  normalizeRoomCode,
  type OpenRoomSummary,
} from '../src/server/realtimeRooms.ts';
import {
  createRealtimeCore,
  WS_OPEN,
  type CoreConnectionHandlers,
  type CoreSocket,
  type PersistedSocketAttachment,
  type RealtimeCoreHandle,
  type RealtimeCoreOptions,
} from '../src/server/realtimeCore.ts';
import { guestCookies, holdsGuestKey } from '../src/server/guestKey.ts';
import { redirectClaimed, withGuestClaimLock } from '../src/server/guestClaim.ts';
import { isBusyError, isDailyQuotaError, MAX_API_BODY_BYTES, rejectEarly } from '../src/server/edgeGate.ts';
import {
  DoHubDirectoryStore,
  DoRoomSnapshotStore,
  DoSqliteAccountsStore,
  DoSqliteSocialStore,
  DoStateStore,
} from '../src/server/doStateStore.ts';

export interface Env {
  ASSETS?: Fetcher;
  HUB?: DurableObjectNamespace<GameHub>;
  ROOM?: DurableObjectNamespace<GameRoom>;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  REALTIME_APP_ID?: string;
  REALTIME_APP_SECRET?: string;
  SNAPSHOT_FORMAT?: string;
  ACCOUNTS_BACKEND?: string;
  /** Rollback to legacy non-hibernating accept() + setInterval when set to '0'. */
  HIBERNATION?: string;
  /** Rollback to single GlobalHub routing when set to '0'. */
  ROOM_DO?: string;
  /** Extra comma-separated origins allowed to open /ws besides the page's own origin. */
  ALLOWED_ORIGINS?: string;
  /** Rollback to the legacy KV social blobs when set to 'kv'. */
  SOCIAL_BACKEND?: string;
  SESSION_SECRET?: string;
  /** Workers AI binding (free 10k neurons/day). */
  AI?: Ai;
  /** Emergency admin password + recovery mailbox override (set with `wrangler secret put`). */
  ADMIN_PASSWORD?: string;
  ADMIN_RECOVERY_EMAIL?: string;
  RL_AUTH?: RateLimit;
  RL_API?: RateLimit;
  RL_WS?: RateLimit;
}

const ROOM_CODE_META_KEY = 'meta:room_code';
const SESSION_SECRET_META_KEY = 'meta:session_secret';
/** A bad % escape from a client must end in a 400 (empty code), not an uncaught URIError. */
const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};
const ROOM_API_RE = /^\/api\/rooms\/([^/]+)\/(?:join|state|action)$/;
const AUTH_RATE_RE = /^\/api\/(?:accounts\/(?:register|login|update|google|password)|admin\/(?:login|recover|password))$/;
const textDecoder = new TextDecoder();
// A configured secret wins everywhere; no cross-DO RPC or stored copy needed.
function envSessionSecret(env: Env): string | null {
  return typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 16 ? env.SESSION_SECRET : null;
}
const workersAiRunner = (env: Env) =>
  env.AI ? (model: string, input: Record<string, unknown>) => (env.AI as any).run(model, input) : undefined;

// A cross-site page must not be able to burn our free-tier quota through a browser's WebSocket.
function isAllowedWsOrigin(origin: string, url: URL, extra?: string): boolean {
  if (origin === url.origin) return true;
  try {
    const host = new URL(origin).hostname;
    if (host === 'localhost' || host === '127.0.0.1') return true;
  } catch {
    return false;
  }
  return (extra ?? '').split(',').some((o) => o.trim() === origin);
}

// Free-tier DO limits surface as thrown errors; answer JSON so the client degrades (Solo vs AI keeps working).
async function dispatchToDo(stub: { fetch(r: Request): Promise<Response> }, request: Request): Promise<Response> {
  try {
    return await stub.fetch(request);
  } catch (err) {
    if (err instanceof Error && isDailyQuotaError(err.message)) {
      return Response.json(
        {
          ok: false,
          code: 'QUOTA_EXCEEDED',
          error: 'Máy chủ miễn phí đã hết lượt hôm nay. Online mở lại lúc 7 giờ sáng (giờ Việt Nam). Chơi với máy vẫn được.',
        },
        { status: 503 }
      );
    }
    if (err instanceof Error && isBusyError(err.message)) {
      return Response.json({ ok: false, code: 'BUSY', error: 'Máy chủ đang bận, thử lại sau ít phút.' }, { status: 503 });
    }
    throw err;
  }
}

function decodeWsData(data: string | ArrayBuffer | ArrayBufferView): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return textDecoder.decode(data);
  return null;
}

abstract class RealtimeDurableObject extends DurableObject<Env> {
  protected core!: RealtimeCoreHandle;
  protected snapshotStore!: DoRoomSnapshotStore;
  protected intervalsStarted = false;
  protected alarmDirty = false;
  protected readonly useHibernation: boolean;
  protected readonly wsMap = new WeakMap<
    WebSocket,
    { coreSocket: CoreSocket; handlers: CoreConnectionHandlers }
  >();

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    this.useHibernation = env.HIBERNATION !== '0';

    if (this.useHibernation) {
      // Static ping/pong auto-response handles client heartbeats without waking the DO.
      this.ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}')
      );
    }
  }

  protected async initCore(
    buildOptions: (liveCount: number) => Promise<RealtimeCoreOptions>
  ): Promise<void> {
    this.snapshotStore = new DoRoomSnapshotStore(this.ctx.storage, {
      mode: this.env.SNAPSHOT_FORMAT === 'blob' ? 'blob' : 'per-room',
    });
    const initialSnapshot = await this.snapshotStore.loadInitialSnapshot();
    this.stuckWakes = (await this.ctx.storage.get<number>('alarm_stuck')) ?? 0;
    // A socket the server dropped can linger as CLOSING for as long as the dead phone never answers: skip those. Not
    // every CLOSING socket, though: one the client closed is still owed its webSocketClose.
    const readAttachment = (ws: WebSocket): PersistedSocketAttachment | null => {
      try {
        return ws.deserializeAttachment() as PersistedSocketAttachment | null;
      } catch {
        return null;
      }
    };
    const liveSockets = this.useHibernation
      ? this.ctx.getWebSockets().flatMap((ws) => {
          const att = readAttachment(ws);
          return att?.dropped ? [] : [{ ws, att }];
        })
      : [];
    const customOpts = await buildOptions(liveSockets.length);

    this.core = createRealtimeCore({
      initialSnapshot,
      snapshotDebounceMs: 250,
      preservePhaseClocks: liveSockets.length > 0,
      noSnapshotTimer: this.useHibernation,
      onScheduleAlarm: () => {
        this.alarmDirty = true;
      },
      onBotWorkDone: () => {
        this.ctx.waitUntil(this.advanceAlarm());
      },
      saveSnapshot: (p) => {
        const write = this.snapshotStore.save(p);
        this.ctx.waitUntil(write);
        return write;
      },
      turn:
        this.env.TURN_KEY_ID && this.env.TURN_KEY_API_TOKEN
          ? { keyId: this.env.TURN_KEY_ID, apiToken: this.env.TURN_KEY_API_TOKEN }
          : undefined,
      sfu:
        this.env.REALTIME_APP_ID && this.env.REALTIME_APP_SECRET
          ? { appId: this.env.REALTIME_APP_ID, appSecret: this.env.REALTIME_APP_SECRET }
          : undefined,
      ...customOpts,
    });
    await this.core.ready;

    if (this.useHibernation) {
      for (const { ws, att: saved } of liveSockets) {
        const att = saved ?? {
          clientIp: 'unknown',
        };
        const coreSocket = this.makeHibernatedCoreSocket(ws);
        const handlers = this.core.rehydrateSocket(coreSocket, att);
        this.wsMap.set(ws, { coreSocket, handlers });
      }
      await this.syncAlarm(true);
    } else {
      try {
        this.ensureIntervals();
      } catch {
        this.intervalsStarted = false;
      }
    }
  }

  protected makeHibernatedCoreSocket(ws: WebSocket): CoreSocket {
    let closed = false;
    const ctx = this.ctx;
    return {
      lastPingAt: () => ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0,
      get readyState() {
        return closed || ws.readyState !== WS_OPEN ? 3 : WS_OPEN;
      },
      send(data: string) {
        if (closed) return;
        try {
          ws.send(data);
        } catch {
          closed = true;
        }
      },
      close(code?: number, reason?: string) {
        if (closed) return;
        closed = true;
        try {
          if (code !== undefined) ws.close(code, reason);
          else ws.close();
        } catch {
          try {
            ws.close(1000, reason);
          } catch {
            // ignore close failure
          }
        }
      },
      onAttachmentChange(att: PersistedSocketAttachment) {
        try {
          ws.serializeAttachment(att);
        } catch {
          // ignore attachment serialization failure on closing socket
        }
      },
    };
  }

  /** Hook run after every durable mutation, before the alarm is re-synced. */
  protected async housekeeping(): Promise<void> {}

  /** Alarms in a row that left work overdue (see alarmBrake). */
  private stuckWakes = 0;

  private async countWake(nextAt: number | null): Promise<void> {
    const before = this.stuckWakes;
    this.stuckWakes = countStuckWake(before, nextAt, Date.now());
    // Kept only while braking: the longer waits let the object hibernate, and it must not start over fast.
    if (this.stuckWakes > ALARM_FAST_WAKES) await this.ctx.storage.put('alarm_stuck', this.stuckWakes);
    else if (before > ALARM_FAST_WAKES) await this.ctx.storage.delete('alarm_stuck');
    if (this.stuckWakes === ALARM_FAST_WAKES + 1) console.warn(`[alarm] ${this.ctx.id.toString()} keeps waking with work overdue: backing off`);
  }

  /** `woke`: an alarm has just run. Only that path is braked; anything a player does schedules at once. */
  protected async syncAlarm(fromConstructor: boolean, woke = false): Promise<void> {
    if (!fromConstructor) await this.housekeeping();
    if (!this.useHibernation) return;
    const nextAt = this.core.getNextAlarmAt();
    if (woke) await this.countWake(nextAt);
    // Setting and deleting an alarm each cost a stored row; reading it does not.
    const current = await this.ctx.storage.getAlarm();
    if (nextAt === null) {
      if (!fromConstructor && current !== null) await this.ctx.storage.deleteAlarm();
      return;
    }
    // Never clobber an already-due alarm during wake-from-hibernation constructor setup.
    if (fromConstructor && current !== null && current <= Date.now()) return;
    // An alarm already due no later than this one stays: it wakes, finds nothing to do and sets the next.
    const target = earlierAlarm(current, nextAt, Date.now(), woke ? this.stuckWakes : 0);
    if (target !== null) await this.ctx.storage.setAlarm(target);
  }

  private async advanceAlarm(): Promise<void> {
    if (!this.useHibernation) return;
    const current = await this.ctx.storage.getAlarm();
    const target = earlierAlarm(current, this.core.getNextAlarmAt(), Date.now(), this.stuckWakes);
    if (target !== null) await this.ctx.storage.setAlarm(target);
  }

  protected ensureIntervals(): void {
    if (this.useHibernation || this.intervalsStarted) return;
    this.intervalsStarted = true;
    setInterval(() => {
      void this.core.tick();
    }, 1000);
    setInterval(() => {
      this.core.heartbeat();
    }, 30_000);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const entry = this.wsMap.get(ws);
    if (!entry) return;
    const text = decodeWsData(message);
    if (text === null) return;
    await entry.handlers.onMessage(text);
    // Chat/props only mark the snapshot dirty; alarm() flushes them a few seconds later.
    const flushed = await this.core.flushSnapshotsNow(true, true);
    if (flushed || this.alarmDirty) {
      this.alarmDirty = false;
      await this.syncAlarm(false);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    const entry = this.wsMap.get(ws);
    this.wsMap.delete(ws);
    if (entry) {
      await entry.handlers.onClose();
      await this.core.flushSnapshotsNow(true);
      this.alarmDirty = false;
      await this.syncAlarm(false);
    }
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
        ws.close(code, reason);
      } else {
        ws.close(1000, reason);
      }
    } catch {
      // ignore already closed socket
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    const entry = this.wsMap.get(ws);
    this.wsMap.delete(ws);
    if (entry) {
      await entry.handlers.onClose();
      await this.core.flushSnapshotsNow(true);
      this.alarmDirty = false;
      await this.syncAlarm(false);
    }
  }

  async alarm(): Promise<void> {
    if (!this.useHibernation) return;
    await this.core.tick(Date.now());
    await this.core.flushSnapshotsNow(true);
    this.alarmDirty = false;
    await this.syncAlarm(false, true);
  }

  protected async handleRealtimeFetch(request: Request): Promise<Response> {
    if (!this.useHibernation) this.ensureIntervals();
    const url = new URL(request.url);
    const clientIp = netKey(request.headers.get('CF-Connecting-IP') || 'unknown');
    const cookie = request.headers.get('Cookie') ?? undefined;

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];

      if (this.useHibernation) {
        this.ctx.acceptWebSocket(server);
        try {
          server.serializeAttachment({ clientIp, connectedAt: Date.now(), cookie: guestCookies(cookie) } satisfies PersistedSocketAttachment);
        } catch {
          // ignore
        }
        const coreSocket = this.makeHibernatedCoreSocket(server);
        const handlers = this.core.onConnection(coreSocket, clientIp, cookie);
        this.wsMap.set(server, { coreSocket, handlers });
        // A socket that never sends anything triggers no other sync, and its join deadline needs the alarm.
        this.alarmDirty = false;
        await this.syncAlarm(false);
        return new Response(null, { status: 101, webSocket: client });
      }

      server.accept();
      let isClosed = false;
      let onCloseHandler: (() => void) | null = null;

      const coreSocket: CoreSocket = {
        get readyState() {
          return isClosed ? 3 : WS_OPEN;
        },
        send(data: string) {
          if (isClosed) return;
          try {
            server.send(data);
          } catch {
            isClosed = true;
            onCloseHandler?.();
          }
        },
        close(code?: number, reason?: string) {
          if (isClosed) return;
          isClosed = true;
          try {
            if (code !== undefined) server.close(code, reason);
            else server.close();
          } catch {
            try {
              server.close(1000, reason);
            } catch {
              // ignore close failure
            }
          }
        },
      };

      const handlers = this.core.onConnection(coreSocket, clientIp, cookie);
      onCloseHandler = () => {
        void handlers.onClose();
      };

      server.addEventListener('message', (event) => {
        const text = decodeWsData(event.data as string | ArrayBuffer);
        if (text !== null) void handlers.onMessage(text);
      });
      const handleDisconnect = () => {
        isClosed = true;
        void handlers.onClose();
      };
      server.addEventListener('close', handleDisconnect);
      server.addEventListener('error', handleDisconnect);

      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const contentLength = Number(request.headers.get('content-length') || 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_API_BODY_BYTES) {
        return Response.json({ ok: false, error: 'Payload too large' }, { status: 413 });
      }

      let apiRequest = request;
      const method = request.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && request.body) {
        const buf = await request.arrayBuffer();
        if (buf.byteLength > MAX_API_BODY_BYTES) {
          return Response.json({ ok: false, error: 'Payload too large' }, { status: 413 });
        }
        apiRequest = new Request(request.url, {
          method: request.method,
          headers: request.headers,
          body: buf.byteLength > 0 ? buf : undefined,
        });
      }

      const response = await this.core.apiRouter.handleRequest(apiRequest, { clientIp });
      // Mutating calls must be durable before the client sees success.
      // The suggestion box never touches rooms, and a refused message must not cost a storage write (alarm sync).
      // A polled GET can still move an alarm (a moderator back on the HTTP fallback).
      if (this.alarmDirty || (method !== 'GET' && method !== 'HEAD' && url.pathname.replace(/\/+$/, '') !== '/api/feedback')) {
        await this.core.flushSnapshotsNow(true);
        this.alarmDirty = false;
        await this.syncAlarm(false);
      }
      return response;
    }

    return new Response('Not Found', { status: 404 });
  }
}

export class GameHub extends RealtimeDurableObject {
  private doStore!: DoStateStore;
  /** `userId/roomCode` of the room drops still on their way. */
  private dropping = new Set<string>();
  private directory: DoHubDirectoryStore | null = null;
  private sqliteAccounts: DoSqliteAccountsStore | null = null;
  private sqliteSocial: DoSqliteSocialStore | null = null;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);

    void this.ctx.blockConcurrencyWhile(async () => {
      await this.initCore(async () => {
        // ACCOUNTS_BACKEND=kv is the rollback to the legacy `accounts/list` array.
        this.doStore = new DoStateStore(this.ctx.storage, {
          accountsBackend: this.env.ACCOUNTS_BACKEND === 'kv' ? 'kv' : 'sqlite',
          socialBackend: this.env.SOCIAL_BACKEND === 'kv' ? 'kv' : 'sqlite',
        });
        await this.doStore.ready;
        this.sqliteAccounts =
          this.doStore.accounts instanceof DoSqliteAccountsStore ? this.doStore.accounts : null;
        this.sqliteSocial = this.doStore.social ?? null;
        this.directory = this.ctx.storage.sql ? new DoHubDirectoryStore(this.ctx.storage) : null;

        const useRoomDo = this.env.ROOM_DO !== '0' && Boolean(this.env.ROOM);
        return {
          store: this.doStore,
          maxConnections: 500,
          quotaCaps: true,
          maxConnectionsPerIp: 60,
          extraOpenRoomsProvider: this.directory ? () => this.directory!.listOpenRooms() : undefined,
          isExternalRoomListed: (code) => Boolean(this.directory?.has(code)),
          rejectDirectRoomJoin: useRoomDo,
          onAccountRevoked: (userId, changedAt, release) => this.ctx.waitUntil(this.revokeInRooms(userId, changedAt, release)),
          ai: {
            runWorkersAi: workersAiRunner(this.env),
            adminEnv: () => ({ password: this.env.ADMIN_PASSWORD, recoveryEmail: this.env.ADMIN_RECOVERY_EMAIL }),
          },
          sessionSecretProvider: async () => envSessionSecret(this.env) ?? resolveClusterSessionSecret(this.doStore),
        };
      });
    });
  }

  async getSessionSecret(): Promise<string> {
    await this.core.ready;
    return envSessionSecret(this.env) ?? resolveClusterSessionSecret(this.doStore);
  }

  async holdsGuest(userId: string, cookie: string | undefined): Promise<boolean> {
    await this.core.ready;
    return holdsGuestKey(this.doStore, userId, cookie);
  }

  async isClosed(): Promise<boolean> {
    await this.core.ready;
    return readClosed(this.doStore);
  }

  async profileName(userId: string): Promise<string | undefined> {
    await this.core.ready;
    return (await findAccountById(this.doStore, userId))?.displayName;
  }

  /** `roomCode`: the room about to seat this account, noted so that a password change can reach it. */
  async hasAccount(userId: string, issuedAt: number, roomCode?: string | null): Promise<boolean> {
    await this.core.ready;
    // Noted before the account is read: a change right after the read still finds the room.
    if (roomCode) {
      const key = `acc_rooms:${userId}`;
      const { rows, evict } = noteAccountRoom((await this.ctx.storage.get<AccountRooms>(key)) ?? {}, roomCode, Date.now());
      if (rows) await this.ctx.storage.put(key, rows);
      // Not awaited: the room asking holds its lock, and the one being told may be asking the hub too.
      for (const code of evict) {
        const drop = dropOnce(this.dropping, `${userId}/${code}`, () => this.dropAccountRoom(userId, code, rows![code]));
        if (drop) this.ctx.waitUntil(drop);
      }
    }
    const account = await findAccountById(this.doStore, userId);
    return Boolean(account) && !tokenOutlived(account!, issuedAt);
  }

  /** One room that does not answer gets a second try, then a log line. */
  private async revokeInRoom(userId: string, code: string, changedAt: number, release?: boolean): Promise<boolean> {
    const room = this.env.ROOM;
    if (!room || this.env.ROOM_DO === '0') return true;
    const tell = () => room.get(room.idFromName(code), { locationHint: 'apac' }).revokeAccount(userId, changedAt, release);
    return tell()
      .catch(tell)
      .then(
        () => true,
        (err) => (console.error('revoke failed for room', code, err), false)
      );
  }

  /** Tells every room this account sat in lately. */
  private async revokeInRooms(userId: string, changedAt: number, release?: boolean): Promise<void> {
    const rooms = (await this.ctx.storage.get<AccountRooms>(`acc_rooms:${userId}`)) ?? {};
    await Promise.all(
      Object.entries(rooms)
        .filter(([, until]) => until > Date.now())
        .map(([code]) => this.revokeInRoom(userId, code, changedAt, release))
    );
  }

  /** A room pushed off the list puts the account out first; only then is its row forgotten. */
  private async dropAccountRoom(userId: string, code: string, until: number): Promise<void> {
    if (!(await this.revokeInRoom(userId, code, 0))) return;
    const key = `acc_rooms:${userId}`;
    const rooms = (await this.ctx.storage.get<AccountRooms>(key)) ?? {};
    if (rooms[code] !== until) return; // joined again meanwhile
    delete rooms[code];
    await this.ctx.storage.put(key, rooms);
  }

  /** Per-room DOs claim AI call budget in chunks (one SQLite write per claim) and read the shared settings here. */
  async aiClaim(want: number, tokens: { in: number; out: number }, who?: AiWho) {
    await this.core.ready;
    const r = await this.core.aiSource.claim(want, tokens, who);
    return JSON.parse(JSON.stringify(r)) as typeof r;
  }

  async aiReportTokens(tokens: { in: number; out: number }): Promise<void> {
    await this.core.ready;
    if (tokens.in > 0 || tokens.out > 0) await this.core.aiSource.claim(0, tokens);
  }

  async aiReportCall(e: AiCallLog): Promise<void> {
    await this.core.ready;
    this.core.aiSource.reportCall(e);
  }

  async aiReportError(msg: string): Promise<void> {
    await this.core.ready;
    this.core.aiSource.reportError(msg);
  }

  /** Workers AI runs from the Hub (its RPC keeps the AI call inside an active request context). */
  async aiRun(model: string, input: Record<string, unknown>): Promise<unknown> {
    if (!this.env.AI) throw new Error('Workers AI binding missing');
    const res = await (this.env.AI as any).run(model, input);
    return JSON.parse(JSON.stringify(res));
  }

  async takeRoomCreate(net: string): Promise<boolean> {
    await this.core.ready;
    return takeRoomCreate(this.doStore, net, Date.now());
  }

  async takeCodeTry(net: string, wrong: string | null): Promise<boolean> {
    await this.core.ready;
    return takeCodeTry(this.doStore, net, wrong, Date.now());
  }

  async upsertOpenRoom(summary: OpenRoomSummary): Promise<void> {
    this.directory?.upsertOpenRoom(summary);
    this.core.broadcastOpenRooms();
  }

  async removeOpenRoom(code: string): Promise<void> {
    this.directory?.removeOpenRoom(normalizeRoomCode(code));
    this.core.broadcastOpenRooms();
  }

  async applyMatchElo(
    matchKey: string,
    entries: EloUpdateEntry[],
    matchRecords: Array<Omit<MatchHistoryRecord, 'id'>> = []
  ): Promise<void> {
    await this.core.ready;
    await withGuestClaimLock(this.doStore, async () => {
      const r = await redirectClaimed(this.doStore, entries, matchRecords);
      await this.writeMatchResults(matchKey, r.entries, r.records);
    });
  }

  private async writeMatchResults(
    matchKey: string,
    entries: EloUpdateEntry[],
    records: Array<Omit<MatchHistoryRecord, 'id'>>
  ): Promise<void> {
    // ELO is for accounts; history is kept for guests too, so registering later can replay it.
    const accountEntries = entries.filter((u) => u.userId.startsWith('acc_'));
    if (accountEntries.length === 0 && records.length === 0) return;

    if (this.sqliteAccounts && this.directory) {
      this.directory.applyEloIdempotent(matchKey, () => {
        if (accountEntries.length > 0) this.sqliteAccounts!.applyEloUpdatesSync(accountEntries, Date.now());
        for (const rec of records) {
          const entry = buildMatchHistoryEntry(rec);
          if (this.sqliteSocial) this.sqliteSocial.addMatchSync(entry);
        }
      });
      if (!this.sqliteSocial) {
        for (const rec of records) await recordMatchHistory(this.doStore, rec);
      }
      return;
    }
    if (this.directory && !this.directory.tryMarkEloApplied(matchKey)) return;
    await applyOnlineMatchEloUpdates(this.doStore, accountEntries);
    for (const rec of records) await recordMatchHistory(this.doStore, rec);
  }

  async deliverUserEvent(targetUserId: string, payload: Record<string, unknown>): Promise<void> {
    await this.core.ready;
    await this.core.deliverUserEvent(targetUserId, payload);
  }

  async fetch(request: Request): Promise<Response> {
    return this.handleRealtimeFetch(request);
  }
}

export class GameRoom extends RealtimeDurableObject {
  private pinnedRoomCode: string | null = null;
  // The pin is only written to storage once a room really exists, so probing random codes never persists a DO.
  private pinPersisted = false;
  private cachedSessionSecret: string | null = null;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);

    void this.ctx.blockConcurrencyWhile(async () => {
      this.pinnedRoomCode = (await this.ctx.storage.get<string>(ROOM_CODE_META_KEY)) ?? null;
      this.pinPersisted = this.pinnedRoomCode !== null;
      await this.initCore(async () => {
        // Per-room DOs hold no account rows; session verification & ELO go through GlobalHub RPC.
        const store = new DoStateStore(this.ctx.storage, { accountsBackend: 'kv', socialBackend: 'kv' });
        await store.ready;
        const hubStub = () => {
          if (!this.env.HUB) throw new Error('Missing HUB binding');
          return this.env.HUB.get(this.env.HUB.idFromName('global'), { locationHint: 'apac' });
        };

        return {
          store,
          maxConnections: 30,
          maxConnectionsPerIp: 25,
          poseMinIntervalMs: 75,
          ai: {
            runWorkersAi: this.env.AI ? (model, input) => hubStub().aiRun(model, input) : undefined,
            source: {
              claim: (want, tokens, who) => hubStub().aiClaim(want, tokens, who),
              reportError: (msg) => {
                try {
                  this.ctx.waitUntil(hubStub().aiReportError(msg).catch(() => undefined));
                } catch {
                  // ignored when called outside a request context
                }
              },
              reportCall: (e) => {
                try {
                  this.ctx.waitUntil(hubStub().aiReportCall(e).catch(() => undefined));
                } catch {
                  // ignored when called outside a request context
                }
              },
              reportTokens: (tokens) => {
                try {
                  this.ctx.waitUntil(hubStub().aiReportTokens(tokens).catch(() => undefined));
                } catch {
                  // ignored when called outside a request context
                }
              },
            },
          },
          pinnedRoomCode: () => this.pinnedRoomCode,
          verifyAccountExists: async (userId, issuedAt) => hubStub().hasAccount(userId, issuedAt, this.pinnedRoomCode),
          holdsGuest: async (userId, cookie) => hubStub().holdsGuest(userId, cookie),
          isClosed: async () => hubStub().isClosed(),
          profileName: async (userId) => hubStub().profileName(userId),
          roomCreateGate: async (net) => hubStub().takeRoomCreate(net),
          codeGate: async (net, wrong) => hubStub().takeCodeTry(net, wrong),
          sessionSecretProvider: async () => {
            const envSecret = envSessionSecret(this.env);
            if (envSecret) return envSecret;
            if (!this.cachedSessionSecret) {
              const stored = await this.ctx.storage.get<string>(SESSION_SECRET_META_KEY);
              if (stored) {
                this.cachedSessionSecret = stored;
              } else {
                const secret = await hubStub().getSessionSecret();
                this.cachedSessionSecret = secret;
                if (this.pinPersisted) await this.ctx.storage.put(SESSION_SECRET_META_KEY, secret);
              }
            }
            return this.cachedSessionSecret;
          },
          applyElo: async (_code, matchKey, entries, matchRecords) => {
            const rpc = hubStub().applyMatchElo(matchKey, entries, matchRecords);
            this.ctx.waitUntil(rpc);
            await rpc;
          },
          onRoomDirectoryChange: (code, summary) => {
            const rpc = summary ? hubStub().upsertOpenRoom(summary) : hubStub().removeOpenRoom(code);
            this.ctx.waitUntil(rpc.catch(() => {})); // the core retries, then logs
            return rpc;
          },
          onForwardUserEvent: (targetUserId, payload) => {
            this.ctx.waitUntil(
              hubStub()
                .deliverUserEvent(targetUserId, payload)
                .catch((err) => console.error('user event forward failed', err))
            );
          },
        };
      });
    });
  }

  /** The hub's call when an account's sessions are revoked (RPC). */
  async revokeAccount(userId: string, changedAt: number, release?: boolean): Promise<void> {
    await this.core.ready;
    await this.core.revokeAccount(userId, changedAt, release);
    this.alarmDirty = false;
    await this.syncAlarm(false); // the seat's grace timer
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const rawCode =
      url.searchParams.get('room') ?? ROOM_API_RE.exec(url.pathname.replace(/\/+$/, ''))?.[1] ?? '';
    const code = normalizeRoomCode(safeDecode(rawCode));
    if (code.length >= 3) {
      if (!this.pinnedRoomCode) {
        this.pinnedRoomCode = code; // in-memory only, see housekeeping()
      } else if (this.pinnedRoomCode !== code) {
        return Response.json({ ok: false, error: 'Sai mã phòng.' }, { status: 400 });
      }
    }
    return this.handleRealtimeFetch(request);
  }

  protected override async housekeeping(): Promise<void> {
    const code = this.pinnedRoomCode;
    if (!code) return;
    const exists = Boolean(this.core.roomManager.getRoom(code));
    if (exists && !this.pinPersisted) {
      await this.ctx.storage.put(ROOM_CODE_META_KEY, code);
      if (this.cachedSessionSecret) await this.ctx.storage.put(SESSION_SECRET_META_KEY, this.cachedSessionSecret);
      this.pinPersisted = true;
    } else if (
      !exists &&
      this.pinPersisted &&
      this.ctx.getWebSockets().every((ws) => ws.readyState !== WS_OPEN) &&
      this.core.gmRoomManager.listRooms().length === 0
    ) {
      // Room is gone and nobody is connected: drop every stored row so the DO stops costing storage.
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.pinPersisted = false;
      this.cachedSessionSecret = null;
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const isWsUpgrade =
      pathname === '/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
    const isApi = pathname === '/api' || pathname.startsWith('/api/');

    if (isWsUpgrade || isApi) {
      const origin = request.headers.get('Origin');
      if (isWsUpgrade && origin && !isAllowedWsOrigin(origin, url, env.ALLOWED_ORIGINS)) {
        return new Response('Forbidden origin', { status: 403 });
      }
      if (isApi) {
        const rejected = rejectEarly(pathname, request.headers.get('content-length'));
        if (rejected) return Response.json({ ok: false, error: rejected === 404 ? 'API endpoint not found.' : 'Payload too large' }, { status: rejected });
      }
      const clientIp = netKey(request.headers.get('CF-Connecting-IP') || 'unknown');
      // Each socket costs stored rows, so opening them has a tighter budget than plain requests.
      if (env.RL_WS && isWsUpgrade && !(await env.RL_WS.limit({ key: `ws:${clientIp}` })).success) {
        return Response.json({ ok: false, code: 'RATE_LIMITED', error: 'Quá nhiều kết nối. Vui lòng thử lại sau ít phút.' }, { status: 429 });
      }
      if (env.RL_AUTH && request.method.toUpperCase() === 'POST' && AUTH_RATE_RE.test(pathname)) {
        const { success } = await env.RL_AUTH.limit({ key: `auth:${clientIp}` });
        if (!success) {
          return Response.json(
            { ok: false, code: 'RATE_LIMITED', error: 'Quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 1 phút.' },
            { status: 429 }
          );
        }
      }
      if (env.RL_API) {
        const { success } = await env.RL_API.limit({ key: `api:${clientIp}` });
        if (!success) {
          return Response.json(
            { ok: false, code: 'RATE_LIMITED', error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.' },
            { status: 429 }
          );
        }
      }
      // Answered here: a health check must not cost a Durable Object request.
      if (pathname === '/api/health') return Response.json({ ok: true, runtime: 'node', wsSupported: true });
      const useRoomDo = env.ROOM_DO !== '0' && Boolean(env.ROOM);
      if (useRoomDo) {
        const rawCode = isWsUpgrade
          ? url.searchParams.get('room')
          : ROOM_API_RE.exec(pathname)?.[1];
        if (rawCode !== undefined && rawCode !== null) {
          const code = normalizeRoomCode(safeDecode(rawCode));
          if (code.length < 3) {
            return Response.json(
              { ok: false, error: 'Mã phòng không hợp lệ (tối thiểu 3 ký tự).' },
              { status: 400 }
            );
          }
          const stub = env.ROOM!.get(env.ROOM!.idFromName(code), { locationHint: 'apac' });
          return dispatchToDo(stub, request);
        }
      }

      if (!env.HUB) {
        return new Response('Missing HUB binding', { status: 500 });
      }
      const stub = env.HUB.get(env.HUB.idFromName('global'), { locationHint: 'apac' });
      return dispatchToDo(stub, request);
    }

    if (!env.ASSETS) {
      return new Response('Not Found', { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
};
