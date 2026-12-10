import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { createLocalNodeStateStore } from './stateStore.ts';
import type { RealtimeRoomManager } from './realtimeRooms.ts';
import type { GMRoomManager } from './gmRooms.ts';
import type { PresenceTracker } from './socialStore.ts';
import { createRealtimeCore, type DiskSnapshotPayload } from './realtimeCore.ts';

export interface CreateRealtimeServerOptions {
  port?: number;
  host?: string;
  accountsDbPath?: string;
  snapshotPath?: string;
  enableSnapshots?: boolean;
  hostDisconnectGraceMs?: number;
  participantDisconnectGraceMs?: number;
  emptyMatchGraceMs?: number;
  tickIntervalMs?: number;
  attachVite?: boolean;
  disableRateLimits?: boolean;
  quiet?: boolean;
}

export interface RealtimeAppServerHandle {
  app: express.Express;
  httpServer: http.Server;
  wss: WebSocketServer;
  port: number;
  baseUrl: string;
  wsUrl: string;
  roomManager: RealtimeRoomManager;
  gmRoomManager: GMRoomManager;
  presenceTracker: PresenceTracker;
  flushSnapshotsNow: () => Promise<boolean>;
  close: () => Promise<void>;
}

function rawDataToString(raw: string | Buffer | ArrayBuffer | Buffer[]): string {
  if (typeof raw === 'string') return raw;
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

export async function createRealtimeAppServer(
  options: CreateRealtimeServerOptions = {}
): Promise<RealtimeAppServerHandle> {
  const app = express();
  const port = options.port ?? (Number(process.env.PORT) || 3000);
  const host = options.host ?? '0.0.0.0';
  const accountsDbPath =
    options.accountsDbPath ?? path.resolve(process.cwd(), '.accounts_db.json');
  const snapshotPath =
    options.snapshotPath ?? path.resolve(process.cwd(), '.masoi-rooms-snapshot.json');
  const enableSnapshots = options.enableSnapshots ?? false;
  const tickIntervalMs = Math.max(50, options.tickIntervalMs ?? 1000);

  const localStore = createLocalNodeStateStore(accountsDbPath);

  let initialSnapshot: Partial<DiskSnapshotPayload> | null = null;
  if (enableSnapshots && fs.existsSync(snapshotPath)) {
    try {
      initialSnapshot = JSON.parse(
        fs.readFileSync(snapshotPath, 'utf-8')
      ) as Partial<DiskSnapshotPayload>;
    } catch {
      // ignore corrupted snapshot file on startup
    }
  }

  const turnKeyId = process.env.TURN_KEY_ID?.trim();
  const turnApiToken = process.env.TURN_KEY_API_TOKEN?.trim();
  const sfuAppId = process.env.REALTIME_APP_ID?.trim();
  const sfuAppSecret = process.env.REALTIME_APP_SECRET?.trim();

  const core = createRealtimeCore({
    store: localStore,
    roomOptions: {
      hostDisconnectGraceMs: options.hostDisconnectGraceMs,
      participantDisconnectGraceMs: options.participantDisconnectGraceMs,
      emptyMatchGraceMs: options.emptyMatchGraceMs,
    },
    disableRateLimits: options.disableRateLimits,
    initialSnapshot,
    saveSnapshot: enableSnapshots
      ? (payload) => {
          const tmpPath = `${snapshotPath}.${process.pid}.tmp`;
          fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf-8');
          fs.renameSync(tmpPath, snapshotPath);
        }
      : undefined,
    turn: turnKeyId && turnApiToken ? { keyId: turnKeyId, apiToken: turnApiToken } : undefined,
    sfu: sfuAppId && sfuAppSecret ? { appId: sfuAppId, appSecret: sfuAppSecret } : undefined,
  });

  app.use('/api', express.raw({ type: '*/*', limit: '100kb' }), async (req, res) => {
    try {
      const fullUrl = new URL(req.originalUrl, `http://${req.headers.host || 'localhost'}`);
      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        if (typeof val === 'string') headers.set(key, val);
        else if (Array.isArray(val)) headers.set(key, val.join(', '));
      }
      const method = req.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD';
      const rawBody =
        hasBody && Buffer.isBuffer(req.body) && req.body.length > 0
          ? new Uint8Array(req.body)
          : undefined;

      const webReq = new Request(fullUrl.toString(), {
        method,
        headers,
        body: rawBody,
      });

      const webRes = await core.apiRouter.handleRequest(webReq, {
        // Behind Cloud Run req.ip is the proxy; same TRUST_PROXY rule as the WS handler.
        clientIp:
          (process.env.TRUST_PROXY === '1'
            ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
            : '') ||
          req.socket.remoteAddress ||
          'unknown',
      });

      res.status(webRes.status);
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const text = await webRes.text();
      res.send(text);
    } catch {
      res.status(500).json({ ok: false, error: 'Lỗi xử lý API nội bộ.' });
    }
  });

  await core.ready;
  let viteServer: { close: () => Promise<void> } | null = null;

  if (options.attachVite) {
    const distPath = path.resolve(process.cwd(), 'dist');
    const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
    const isDevLifecycle = process.env.npm_lifecycle_event === 'dev';
    const shouldServeStatic =
      hasDistBuild && (!isDevLifecycle || process.env.NODE_ENV === 'production');

    if (!shouldServeStatic) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      viteServer = vite;
      app.use(vite.middlewares);
    } else {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 64 * 1024 });

  wss.on('connection', (ws, req) => {
    // Only trust x-forwarded-for behind a known proxy (Cloud Run): set TRUST_PROXY=1.
    const clientIp =
      (process.env.TRUST_PROXY === '1'
        ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
        : '') ||
      req.socket.remoteAddress ||
      'unknown';
    const handlers = core.onConnection(ws, clientIp);
    ws.on('pong', handlers.onPong);
    ws.on('message', (raw) => {
      handlers.onMessage(rawDataToString(raw));
    });
    ws.on('close', handlers.onClose);
  });

  // Authoritative server tick for ALL active Online 3D rooms, matches, & host disconnect grace transfers
  const matchTickInterval = setInterval(() => {
    core.tick();
  }, tickIntervalMs);

  // Periodic heartbeat to clean up broken sockets
  const heartbeatInterval = setInterval(() => {
    core.heartbeat();
  }, 30000);

  wss.on('close', () => {
    clearInterval(matchTickInterval);
    clearInterval(heartbeatInterval);
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const boundAddr = httpServer.address() as AddressInfo | null;
  const actualPort = boundAddr?.port ?? port;
  const connectHost = host === '0.0.0.0' ? '127.0.0.1' : host;

  if (!options.quiet) {
    console.log(
      `Werewolf 3D Server + Secure Auth API + Online Match Engine + Realtime WS (/ws) listening on http://${host}:${actualPort}`
    );
  }

  let closed = false;
  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    clearInterval(matchTickInterval);
    clearInterval(heartbeatInterval);
    core.closeAll();
    for (const sock of wss.clients) {
      try {
        sock.terminate();
      } catch {
        // ignore
      }
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    if (viteServer) {
      await viteServer.close();
    }
  }

  return {
    app,
    httpServer,
    wss,
    port: actualPort,
    baseUrl: `http://${connectHost}:${actualPort}`,
    wsUrl: `ws://${connectHost}:${actualPort}/ws`,
    roomManager: core.roomManager,
    gmRoomManager: core.gmRoomManager,
    presenceTracker: core.presenceTracker,
    flushSnapshotsNow: core.flushSnapshotsNow,
    close,
  };
}
