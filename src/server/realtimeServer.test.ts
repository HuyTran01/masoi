import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clientIpFrom,
  createRealtimeAppServer,
  isAllowedWsOrigin,
  isPrivateRequestPath,
  migrateLegacyFile,
  resolveDataDir,
} from './realtimeServer.ts';

test('clientIpFrom ignores x-forwarded-for unless TRUST_PROXY=1 and never trusts the client-supplied first hop', () => {
  const h = { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' };
  assert.equal(clientIpFrom(h, '10.0.0.1', {}), '10.0.0.1');
  assert.equal(clientIpFrom(h, '10.0.0.1', { TRUST_PROXY: '1' }), '203.0.113.9');
  assert.equal(clientIpFrom(h, '10.0.0.1', { TRUST_PROXY: '1', TRUST_PROXY_HOPS: '2' }), '6.6.6.6');
  assert.equal(clientIpFrom({}, '10.0.0.1', { TRUST_PROXY: '1' }), '10.0.0.1');
  assert.equal(clientIpFrom({}, undefined, {}), 'unknown');
});

test('isAllowedWsOrigin: own host, localhost and listed origins only', () => {
  assert.equal(isAllowedWsOrigin('https://masoi.example', 'masoi.example', 'https://other.example'), true);
  assert.equal(isAllowedWsOrigin('http://localhost:5173', 'masoi.example', ''), true);
  assert.equal(isAllowedWsOrigin('https://other.example', 'masoi.example', 'https://a.x, https://other.example'), true);
  assert.equal(isAllowedWsOrigin('https://evil.example', 'masoi.example', 'https://other.example'), false);
  assert.equal(isAllowedWsOrigin('not a url', 'masoi.example', ''), false);
});

test('Express WS upgrade refuses cross-site origins unless listed in ALLOWED_ORIGINS', async () => {
  const srv = await createRealtimeAppServer({ port: 0, host: '127.0.0.1', attachVite: false, quiet: true });
  const prev = process.env.ALLOWED_ORIGINS;
  const open = (origin?: string) =>
    new Promise<boolean>((resolve) => {
      const ws = new WebSocket(srv.wsUrl, origin ? { headers: { Origin: origin } } : undefined);
      ws.once('open', () => {
        ws.close();
        resolve(true);
      });
      ws.once('error', () => resolve(false));
      ws.once('unexpected-response', () => resolve(false));
    });
  try {
    delete process.env.ALLOWED_ORIGINS;
    assert.equal(await open('https://evil.example'), false, 'no allowlist configured -> same origin only, like the Worker');
    process.env.ALLOWED_ORIGINS = 'https://good.example';
    assert.equal(await open('https://evil.example'), false);
    assert.equal(await open('https://good.example'), true);
    assert.equal(await open('http://localhost:3000'), true, 'dev origins keep working');
    assert.equal(await open(), true, 'non-browser clients without Origin pass');
  } finally {
    if (prev === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prev;
    await srv.close();
  }
});

test('isPrivateRequestPath blocks dotfiles and state stores, incl. encoded forms; normal assets pass', () => {
  for (const u of ['/.env', '/.masoi-rooms-snapshot.json', '/.masoi_state_db.json', '/.accounts_db.json', '/a/.git/config',
    '/%2emasoi_state_db.json', '/%252e%252emasoi', '/x/state_db.json', '/node_modules/.vite/deps/../../.masoi_state_db.json', '/node_modules/.vite/x/y.json', '/Snapshot.json?x=1', '/%E0%A4%A']) {
    assert.equal(isPrivateRequestPath(u), true, u);
  }
  for (const u of ['/', '/assets/index-abc.js', '/src/App.tsx?t=1', '/api/health', '/@vite/client', '/node_modules/.vite/deps/react.js?v=abc']) {
    assert.equal(isPrivateRequestPath(u), false, u);
  }
});

test('data dir: DATA_DIR wins, legacy files move once and never overwrite', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-dd-'));
  try {
    assert.equal(resolveDataDir({ DATA_DIR: path.join(tmp, 'd') } as NodeJS.ProcessEnv), path.join(tmp, 'd'));
    assert.ok(fs.existsSync(path.join(tmp, 'd')));
    const legacy = path.join(tmp, 'old.json');
    const next = path.join(tmp, 'd', 'new.json');
    fs.writeFileSync(legacy, 'A');
    migrateLegacyFile(legacy, next);
    assert.equal(fs.readFileSync(next, 'utf-8'), 'A');
    assert.equal(fs.existsSync(legacy), false);
    fs.writeFileSync(legacy, 'B');
    migrateLegacyFile(legacy, next);
    assert.equal(fs.readFileSync(next, 'utf-8'), 'A', 'existing target is kept');
    assert.equal(fs.existsSync(legacy), true, 'legacy kept when target exists');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('production without dist/ fails loudly instead of falling back to Vite dev', async () => {
  const prev = process.env.NODE_ENV;
  const cwd = process.cwd();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-nodist-'));
  process.env.NODE_ENV = 'production';
  process.chdir(tmp);
  try {
    await assert.rejects(
      createRealtimeAppServer({ port: 0, host: '127.0.0.1', attachVite: true, quiet: true, accountsDbPath: path.join(tmp, 'a.json'), snapshotPath: path.join(tmp, 's.json') }),
      /dist.*missing/
    );
  } finally {
    process.chdir(cwd);
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
