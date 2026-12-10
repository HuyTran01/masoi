import { DurableObject } from 'cloudflare:workers';
import {
  createRealtimeCore,
  WS_OPEN,
  type CoreSocket,
  type RealtimeCoreHandle,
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
}

const MAX_API_BODY_BYTES = 100_000;
const textDecoder = new TextDecoder();

export class GameHub extends DurableObject<Env> {
  private core!: RealtimeCoreHandle;
  private snapshotStore!: DoRoomSnapshotStore;
  private intervalsStarted = false;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);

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

      this.core = createRealtimeCore({
        store: doStore,
        initialSnapshot,
        snapshotDebounceMs: 250,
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
      });

      await this.core.ready;

      try {
        this.ensureIntervals();
      } catch {
        this.intervalsStarted = false;
      }
    });
  }

  private ensureIntervals(): void {
    if (this.intervalsStarted) return;
    this.intervalsStarted = true;
    setInterval(() => {
      this.core.tick();
    }, 1000);
    setInterval(() => {
      this.core.heartbeat();
    }, 30_000);
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureIntervals();
    const url = new URL(request.url);
    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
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
            if (code !== undefined) {
              server.close(code, reason);
            } else {
              server.close();
            }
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
      onCloseHandler = handlers.onClose;

      server.addEventListener('message', (event) => {
        const data = event.data;
        let text: string;
        if (typeof data === 'string') {
          text = data;
        } else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
          text = textDecoder.decode(data);
        } else {
          return;
        }
        handlers.onMessage(text);
      });

      const handleDisconnect = () => {
        isClosed = true;
        handlers.onClose();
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
      if (method !== 'GET' && method !== 'HEAD') await this.core.flushSnapshotsNow(true);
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
