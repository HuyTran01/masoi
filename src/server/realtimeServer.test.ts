import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { clientIpFrom, createRealtimeAppServer, isAllowedWsOrigin } from './realtimeServer.ts';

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

test('Express WS upgrade enforces ALLOWED_ORIGINS only when it is configured', async () => {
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
    assert.equal(await open('https://evil.example'), true, 'no allowlist configured -> unchanged behaviour');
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
