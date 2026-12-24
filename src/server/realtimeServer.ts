import express from 'express';
import { netKey } from './loginLimits.ts';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { createLocalNodeStateStore } from './stateStore.ts';
import type { RealtimeRoomManager } from './realtimeRooms.ts';
import type { GMRoomManager } from './gmRooms.ts';
import type { PresenceTracker } from './socialStore.ts';
import { createRealtimeCore, type DiskSnapshotPayload } from './realtimeCore.ts';

/** Paths that must never be served to the browser: dotfiles and the local state/snapshot/account stores. */
const PRIVATE_PATH_RE = /(^|\/)\.|snapshot|state_db|accounts_db/i;

export function isPrivateRequestPath(rawUrl: string): boolean {
  let p = (rawUrl.split('?')[0] ?? '').replace(/\\/g, '/');
  // Decode repeatedly so %2e / double-encoding cannot hide a dotfile; undecodable paths are refused.
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(p);
      if (d === p) break;
      p = d;
    } catch {
      return true;
    }
  }
  // Vite's pre-bundled dependencies live in a dot directory and must stay reachable in dev.
  if (/^\/node_modules\/\.vite\/(deps|deps_temp[^/]*)\/[^/]+$/.test(p) && !p.includes('..')) return false;
  return PRIVATE_PATH_RE.test(p);
}

/** Directory for accounts DB, durable state and room snapshots: DATA_DIR, else a private dir outside the served tree. */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.DATA_DIR?.trim() || path.join(os.homedir(), '.masoi-data');
  try {
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    const fallback = path.join(os.tmpdir(), 'masoi-data');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

/** Moves a pre-DATA_DIR file from the old location (cwd) into the new one; never overwrites an existing target. */
export function migrateLegacyFile(legacyPath: string, newPath: string): void {
  try {
    if (legacyPath === newPath || !fs.existsSync(legacyPath) || fs.existsSync(newPath)) return;
    fs.copyFileSync(legacyPath, newPath);
    fs.unlinkSync(legacyPath);
  } catch {
    // keep the legacy file if the move fails
  }
}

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

/**
 * Client IP behind a trusted proxy (TRUST_PROXY=1). Proxies APPEND to x-forwarded-for, so the first entry is
 * client-controlled; take the entry added by our own edge instead.
 * ponytail: TRUST_PROXY_HOPS (default 1) = number of trusted proxies; raise it when a LB sits in front of Cloud Run.
 */
export function clientIpFrom(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress: string | undefined,
  env: Record<string, string | undefined> = process.env
): string {
  if (env.TRUST_PROXY === '1') {
    const raw = headers['x-forwarded-for'];
    const parts = String(Array.isArray(raw) ? raw.join(',') : raw || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const hops = Math.max(1, Number(env.TRUST_PROXY_HOPS) || 1);
    const ip = parts[Math.max(0, parts.length - hops)];
    if (ip) return netKey(ip);
  }
  return netKey(remoteAddress || 'unknown');
}

/** Same rule as the Cloudflare Worker: own host, localhost for dev, or an explicit ALLOWED_ORIGINS entry. */
export function isAllowedWsOrigin(origin: string, host: string | undefined, allowed: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (host && parsed.host === host) return true;
  if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
  return allowed.split(',').some((o) => o.trim() === origin);
}

export async function createRealtimeAppServer(
  options: CreateRealtimeServerOptions = {}
): Promise<RealtimeAppServerHandle> {
  const app = express();
  const port = options.port ?? (Number(process.env.PORT) || 3000);
  const host = options.host ?? '0.0.0.0';
  const needsDataDir = !options.accountsDbPath || !options.snapshotPath;
  const dataDir = needsDataDir ? resolveDataDir() : '';
  const accountsDbPath = options.accountsDbPath ?? path.join(dataDir, '.accounts_db.json');
  const snapshotPath = options.snapshotPath ?? path.join(dataDir, '.masoi-rooms-snapshot.json');
  if (needsDataDir) {
    for (const f of ['.accounts_db.json', '.masoi_state_db.json', '.masoi-rooms-snapshot.json']) {
      migrateLegacyFile(path.resolve(process.cwd(), f), path.join(dataDir, f));
    }
  }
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
        clientIp: clientIpFrom(req.headers, req.socket.remoteAddress),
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
    if (process.env.NODE_ENV === 'production' && !hasDistBuild) {
      // Never fall back to the Vite dev server in production: it serves the whole project tree.
      throw new Error(`NODE_ENV=production but ${path.join(distPath, 'index.html')} is missing. Run "npm run build" first.`);
    }
    app.use((req, res, next) => {
      if (isPrivateRequestPath(req.originalUrl || req.url)) {
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      next();
    });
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
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 64 * 1024,
    // Same origin, localhost and ALLOWED_ORIGINS only; clients without an Origin header (non-browser) pass.
    verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) => {
      const forwarded = process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-host'] ?? '') : '';
      return !origin || isAllowedWsOrigin(origin, forwarded || req.headers.host, process.env.ALLOWED_ORIGINS ?? '');
    },
  });

  wss.on('connection', (ws, req) => {
    // Only trust x-forwarded-for behind a known proxy (Cloud Run): set TRUST_PROXY=1.
    const clientIp = clientIpFrom(req.headers, req.socket.remoteAddress);
    const handlers = core.onConnection(ws, clientIp, req.headers.cookie);
    ws.on('pong', handlers.onPong);
    ws.on('message', async (raw) => {
      // A throw here would be an uncaught exception and take down every room in the process
      try {
        await handlers.onMessage(rawDataToString(raw));
      } catch (err) {
        console.error('ws message failed', err);
      }
    });
    ws.on('close', handlers.onClose);
    // Oversized / invalid-UTF8 frames emit 'error'; unhandled it would kill the process ('close' still follows).
    ws.on('error', (err) => console.warn('ws error', err.message));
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
