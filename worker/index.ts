import { DurableObject } from 'cloudflare:workers';
import {
  createRealtimeCore,
  WS_OPEN,
  type CoreConnectionHandlers,
  type CoreSocket,
  type PersistedSocketAttachment,
  type RealtimeCoreHandle,
  type RealtimeCoreOptions,
} from '../src/server/realtimeCore.ts';
import { DoRoomSnapshotStore, DoStateStore } from '../src/server/doStateStore.ts';

export interface Env {
  ASSETS?: Fetcher;
  HUB?: DurableObjectNamespace;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  REALTIME_APP_ID?: string;
  REALTIME_APP_SECRET?: string;
  SNAPSHOT_FORMAT?: string;
  ACCOUNTS_BACKEND?: string;
  /** Rollback to legacy non-hibernating accept() + setInterval when set to '0'. */
  HIBERNATION?: string;
}

const MAX_API_BODY_BYTES = 100_000;
const textDecoder = new TextDecoder();

function decodeWsData(data: string | ArrayBuffer | ArrayBufferView): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return textDecoder.decode(data);
  return null;
}

export class GameHub extends DurableObject<Env> {
  private core!: RealtimeCoreHandle;
  private snapshotStore!: DoRoomSnapshotStore;
  private intervalsStarted = false;
  private readonly useHibernation: boolean;
  private readonly wsMap = new WeakMap<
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

    void this.ctx.blockConcurrencyWhile(async () => {
      // SNAPSHOT_FORMAT=blob is the rollback to the single legacy `rooms/snapshot` key.
      this.snapshotStore = new DoRoomSnapshotStore(this.ctx.storage, {
        mode: this.env.SNAPSHOT_FORMAT === 'blob' ? 'blob' : 'per-room',
      });
      const initialSnapshot = await this.snapshotStore.loadInitialSnapshot();
      // ACCOUNTS_BACKEND=kv is the rollback to the legacy `accounts/list` array.
      const doStore = new DoStateStore(this.ctx.storage, {
        accountsBackend: this.env.ACCOUNTS_BACKEND === 'kv' ? 'kv' : 'sqlite',
      });
      await doStore.ready;

      const liveSockets = this.useHibernation ? this.ctx.getWebSockets() : [];

      const coreOpts: RealtimeCoreOptions = {
        store: doStore,
        initialSnapshot,
        snapshotDebounceMs: 250,
        preservePhaseClocks: liveSockets.length > 0,
        noSnapshotTimer: this.useHibernation,
        onScheduleAlarm: () => {
          if (this.useHibernation) {
            this.ctx.waitUntil(this.syncAlarm(false));
          }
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
      };
      this.core = createRealtimeCore(coreOpts);
      await this.core.ready;

      if (this.useHibernation) {
        for (const ws of liveSockets) {
          const att = (ws.deserializeAttachment() as PersistedSocketAttachment | null) ?? {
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
    });
  }

  private makeHibernatedCoreSocket(ws: WebSocket): CoreSocket {
    let closed = false;
    return {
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

  private async syncAlarm(fromConstructor: boolean): Promise<void> {
    if (!this.useHibernation) return;
    const nextAt = this.core.getNextAlarmAt();
    if (nextAt === null) {
      if (!fromConstructor) await this.ctx.storage.deleteAlarm();
      return;
    }
    const target = Math.max(Date.now() + 50, nextAt);
    const current = await this.ctx.storage.getAlarm();
    // Never clobber an already-due alarm during wake-from-hibernation constructor setup.
    if (fromConstructor && current !== null && current <= nextAt) return;
    if (current !== null && Math.abs(current - target) <= 500) return;
    await this.ctx.storage.setAlarm(target);
  }

  private ensureIntervals(): void {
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
    await this.core.flushSnapshotsNow(true);
    await this.syncAlarm(false);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    const entry = this.wsMap.get(ws);
    this.wsMap.delete(ws);
    if (entry) {
      await entry.handlers.onClose();
      await this.core.flushSnapshotsNow(true);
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
      await this.syncAlarm(false);
    }
  }

  async alarm(): Promise<void> {
    if (!this.useHibernation) return;
    await this.core.tick(Date.now());
    await this.core.flushSnapshotsNow(true);
    await this.syncAlarm(false);
  }

  async fetch(request: Request): Promise<Response> {
    if (!this.useHibernation) this.ensureIntervals();
    const url = new URL(request.url);
    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';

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
          server.serializeAttachment({ clientIp } satisfies PersistedSocketAttachment);
        } catch {
          // ignore
        }
        const coreSocket = this.makeHibernatedCoreSocket(server);
        const handlers = this.core.onConnection(coreSocket, clientIp);
        this.wsMap.set(server, { coreSocket, handlers });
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

      const handlers = this.core.onConnection(coreSocket, clientIp);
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
      if (method !== 'GET' && method !== 'HEAD') {
        await this.core.flushSnapshotsNow(true);
        await this.syncAlarm(false);
      }
      return response;
    }

    return new Response('Not Found', { status: 404 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isWsUpgrade =
      url.pathname === '/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket';

    if (isWsUpgrade || url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!env.HUB) {
        return new Response('Missing HUB binding', { status: 500 });
      }
      const stub = env.HUB.get(env.HUB.idFromName('global'), { locationHint: 'apac' });
      return stub.fetch(request);
    }

    if (!env.ASSETS) {
      return new Response('Not Found', { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
};
