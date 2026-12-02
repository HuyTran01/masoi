import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStateStore } from './stateStore.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';

function makeMockSocket() {
  const sent: Array<Record<string, unknown>> = [];
  const sock: CoreSocket = {
    readyState: WS_OPEN,
    send(raw: string) {
      sent.push(JSON.parse(raw) as Record<string, unknown>);
    },
    close() {
      sock.readyState = 3;
    },
  };
  return { sock, sent };
}

async function waitForMessage(
  sent: Array<Record<string, unknown>>,
  predicate: (m: Record<string, unknown>) => boolean
): Promise<Record<string, unknown>> {
  for (let i = 0; i < 50; i++) {
    const found = sent.find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`Timed out waiting for message. Received: ${JSON.stringify(sent)}`);
}

test('room:voice_ice rejects unbound sockets, strips :53 while preserving :5349, caches TURN creds, and falls back on error', async () => {
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  let fetchMode: 'ok' | 'fail' | 'http500' = 'ok';
  let holdFetchResolve: (() => void) | null = null;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    fetchCalls += 1;
    assert.equal(init?.method, 'POST');
    assert.equal(
      (init?.headers as Record<string, string>)?.Authorization,
      'Bearer secret_turn_token_never_leak'
    );
    if (holdFetchResolve) {
      await new Promise<void>((resolve) => {
        const done = holdFetchResolve;
        holdFetchResolve = null;
        setTimeout(() => {
          done?.();
          resolve();
        }, 25);
      });
    }
    if (fetchMode === 'fail') {
      throw new Error('Network error');
    }
    if (fetchMode === 'http500') {
      return new Response('err', { status: 500 });
    }
    return new Response(
      JSON.stringify({
        iceServers: [
          {
            urls: [
              'stun:stun.cloudflare.com:53',
              'turn:turn.cloudflare.com:53?transport=udp',
              'turn:turn.cloudflare.com:53/relay',
              'turn:turn.cloudflare.com:3478?transport=udp',
              'turns:turn.cloudflare.com:5349?transport=tcp',
              '',
            ],
            username: 'cf_user',
            credential: 'cf_cred',
          },
          { urls: 'turn:only-53.example.com:53?transport=tcp', username: 'x', credential: 'y' },
          { urls: [] },
          { urls: '   ' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      turn: { keyId: 'turn_key_1', apiToken: 'secret_turn_token_never_leak' },
    });
    await core.ready;

    // 1. Unbound socket is rejected without calling TURN API
    const unbound = makeMockSocket();
    const hUnbound = core.onConnection(unbound.sock, '127.0.0.1');
    hUnbound.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));
    assert.equal(unbound.sent[0]?.type, 'error');
    assert.equal(fetchCalls, 0);

    // Join room TURN1 with two users
    const c1 = makeMockSocket();
    const h1 = core.onConnection(c1.sock, '127.0.0.1');
    h1.onMessage(
      JSON.stringify({
        type: 'room:join',
        code: 'TURN1',
        user: { id: 'u_turn_1', name: 'Alice' },
      })
    );
    await waitForMessage(c1.sent, (m) => m.type === 'room:joined');

    const c2 = makeMockSocket();
    const h2 = core.onConnection(c2.sock, '127.0.0.2');
    h2.onMessage(
      JSON.stringify({
        type: 'room:join',
        code: 'TURN1',
        user: { id: 'u_turn_2', name: 'Bob' },
      })
    );
    await waitForMessage(c2.sent, (m) => m.type === 'room:joined');

    // Socket bound to TURN1 requesting ice for wrong room TURN2 is rejected
    h1.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN2' }));
    assert.equal(c1.sent.at(-1)?.type, 'error');
    assert.equal(fetchCalls, 0);

    // 2. Concurrent requests coalesce into 1 TURN fetch, strip :53, keep :5349, never leak apiToken
    holdFetchResolve = () => {};
    h1.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));
    h2.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));

    const ice1 = await waitForMessage(c1.sent, (m) => m.type === 'room:voice_ice');
    const ice2 = await waitForMessage(c2.sent, (m) => m.type === 'room:voice_ice');
    assert.equal(fetchCalls, 1);
    assert.equal(ice1.mode, 'mesh');
    assert.equal(JSON.stringify(ice1).includes('secret_turn_token_never_leak'), false);

    const servers = ice1.iceServers as Array<{ urls: string | string[]; username?: string }>;
    assert.equal(servers[0].urls, 'stun:stun.cloudflare.com:3478');
    assert.equal(servers[1].urls, 'stun:stun.l.google.com:19302');
    assert.equal(servers[2].urls, 'stun:stun1.l.google.com:19302');
    assert.equal(servers.length, 4);
    assert.deepEqual(servers[3].urls, [
      'turn:turn.cloudflare.com:3478?transport=udp',
      'turns:turn.cloudflare.com:5349?transport=tcp',
    ]);
    assert.deepEqual(ice2.iceServers, ice1.iceServers);

    // 3. Subsequent request hits in-memory cache (still fetchCalls === 1)
    c1.sent.length = 0;
    h1.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));
    const iceCached = await waitForMessage(c1.sent, (m) => m.type === 'room:voice_ice');
    assert.equal(fetchCalls, 1);
    assert.deepEqual(iceCached.iceServers, ice1.iceServers);

    // 4. Refresh triggers when < 1h (3_600_000ms) remains, and closed socket skips send
    const origNow = Date.now;
    const baseNow = origNow();
    Date.now = () => baseNow + 11_000_000; // >3h elapsed of 4h TTL -> <1h remaining
    try {
      c1.sent.length = 0;
      h1.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));
      await waitForMessage(c1.sent, (m) => m.type === 'room:voice_ice');
      assert.equal(fetchCalls, 2);

      // Socket closes mid-flight -> must not send
      Date.now = () => baseNow + 25_000_000;
      c2.sent.length = 0;
      holdFetchResolve = () => {};
      h2.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));
      c2.sock.close();
      await new Promise((r) => setTimeout(r, 45));
      assert.equal(c2.sent.length, 0);
      assert.equal(fetchCalls, 3);
    } finally {
      Date.now = origNow;
    }

    core.closeAll();

    // 5. Separate core with failing fetch falls back cleanly to base STUN servers only
    fetchMode = 'fail';
    const failCore = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      turn: { keyId: 'turn_key_1', apiToken: 'secret_turn_token_never_leak' },
      sfu: { appId: 'app_1', appSecret: 'sec_1' },
    });
    await failCore.ready;
    const cFail = makeMockSocket();
    const hFail = failCore.onConnection(cFail.sock, '127.0.0.1');
    hFail.onMessage(
      JSON.stringify({
        type: 'room:join',
        code: 'FAIL1',
        user: { id: 'u_fail_1', name: 'FailTester' },
      })
    );
    await waitForMessage(cFail.sent, (m) => m.type === 'room:joined');
    hFail.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'FAIL1' }));
    const iceFail = await waitForMessage(cFail.sent, (m) => m.type === 'room:voice_ice');
    assert.equal(iceFail.mode, 'sfu');
    assert.deepEqual(iceFail.iceServers, [
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ]);
    failCore.closeAll();
  } finally {
    globalThis.fetch = origFetch;
  }
});
