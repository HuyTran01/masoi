import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStateStore } from './stateStore.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { startPast } from './testGate.ts';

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

    // 1. Unbound socket gets nothing and the TURN API is not called (no error either: a late ask after leaving)
    const unbound = makeMockSocket();
    const hUnbound = core.onConnection(unbound.sock, '127.0.0.1');
    hUnbound.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN1' }));
    assert.deepEqual(unbound.sent, []);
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
    const before = c1.sent.length;
    h1.onMessage(JSON.stringify({ type: 'room:voice_ice', code: 'TURN2' }));
    assert.equal(c1.sent.length, before);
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

test('room:sfu isolates channels, ignores spoofed sessionId, maps pulled tracks, and drops sessions on switch/disconnect', async () => {
  const origFetch = globalThis.fetch;
  let sessionSeq = 0;
  const sfuCalls: Array<{ url: string; method: string; body: unknown }> = [];

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    assert.equal((init?.headers as Record<string, string>)?.Authorization, 'Bearer sfu_secret_never_leak');
    sfuCalls.push({ url, method, body });

    if (url.endsWith('/sessions/new')) {
      sessionSeq += 1;
      return new Response(JSON.stringify({ sessionId: `cf_sess_${sessionSeq}` }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.endsWith('/tracks/new')) {
      const tracksReq = (body?.tracks || []) as Array<{
        location: string;
        mid?: string;
        trackName?: string;
        sessionId?: string;
      }>;
      if (tracksReq[0]?.location === 'local') {
        return new Response(
          JSON.stringify({
            sessionDescription: { type: 'answer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' },
            tracks: tracksReq.map((t) => ({ trackName: t.trackName })),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          requiresImmediateRenegotiation: true,
          sessionDescription: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' },
          tracks: tracksReq.map((t, idx) => ({
            mid: `remote_mid_${idx + 1}`,
            sessionId: t.sessionId,
            trackName: t.trackName,
          })),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.endsWith('/renegotiate')) {
      return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    if (url.endsWith('/tracks/close')) {
      return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  try {
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      sfu: { appId: 'sfu_app_1', appSecret: 'sfu_secret_never_leak' },
    });
    await core.ready;

    // 4-player room (2 wolves, 1 seer, 1 villager) so we can start match in Night phase
    const specs = [
      { id: 'w1', name: 'Wolf1' },
      { id: 'w2', name: 'Wolf2' },
      { id: 'v1', name: 'Villager1' },
      { id: 'g1', name: 'Ghost1' },
    ];
    const clients = specs.map((u) => {
      const m = makeMockSocket();
      const h = core.onConnection(m.sock, '127.0.0.1');
      return { ...u, ...m, h };
    });

    for (const c of clients) {
      c.h.onMessage(
        JSON.stringify({
          type: 'room:join',
          code: 'SFU1',
          user: { id: c.id, name: c.name },
          villageSize: 6,
        })
      );
      await waitForMessage(c.sent, (m) => m.type === 'room:joined');
    }

    // Start match in Night phase with explicit customRoles (w1/w2 wolves, v1/g1 villagers) and kill g1 so g1 -> ghost
    const started = startPast(core.roomManager, 'SFU1', 'w1', {
      now: Date.now(),
      customRoles: { w1: 'werewolf', w2: 'werewolf', v1: 'seer', g1: 'villager' },
    });
    assert.equal(started.ok, true);
    const match = core.roomManager.getMatchState('SFU1')!;
    assert.equal(match.phase, 'night');
    const ghostPlayer = match.players.find((p) => p.id === 'g1')!;
    ghostPlayer.isAlive = false;

    // All players join voice (server assigns w1/w2 -> 'wolf', g1 -> 'ghost', v1 -> 'living')
    for (const c of clients) {
      c.h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'SFU1' }));
    }

    // Living villager v1 at night MUST be rejected by night silence guard on room:sfu
    clients[2].sent.length = 0;
    clients[2].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 'v1_night',
        op: 'session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    const v1NightRes = await waitForMessage(clients[2].sent, (m) => m.reqId === 'v1_night');
    assert.equal(v1NightRes.ok, false);
    assert.equal(sfuCalls.length, 0);

    // 1. Spoofed client sessionId is ignored on op:'session' for w1, w2, and g1
    clients[0].sent.length = 0;
    clients[0].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 's_w1',
        op: 'session',
        sessionId: 'evil_spoofed_session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    const w1Sess = await waitForMessage(clients[0].sent, (m) => m.reqId === 's_w1');
    assert.equal(w1Sess.ok, true);
    assert.equal(sfuCalls.some((c) => c.url.includes('evil_spoofed_session')), false);
    assert.equal(sfuCalls.some((c) => c.url.includes('/sessions/cf_sess_1/tracks/new')), true);
    assert.equal(JSON.stringify(w1Sess).includes('sfu_secret_never_leak'), false);

    clients[1].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 's_w2',
        op: 'session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    await waitForMessage(clients[1].sent, (m) => m.reqId === 's_w2');

    clients[3].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 's_g1',
        op: 'session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    await waitForMessage(clients[3].sent, (m) => m.reqId === 's_g1');

    // 2. Ghost g1 trying to pull night wolf w1 MUST be filtered (tracks: [], 0 upstream pull calls)
    const callsBeforeBlockedPull = sfuCalls.length;
    clients[3].sent.length = 0;
    clients[3].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 'g_pull_wolf',
        op: 'pull',
        userIds: ['w1', 'w2'],
      })
    );
    const ghostPullRes = await waitForMessage(clients[3].sent, (m) => m.reqId === 'g_pull_wolf');
    assert.equal(ghostPullRes.ok, true);
    assert.deepEqual(ghostPullRes.tracks, []);
    assert.equal(sfuCalls.length, callsBeforeBlockedPull);

    // 3. Valid same-channel pull: wolf w1 pulls w2 (plus tries unauthorized g1 -> g1 stripped, w2 mapped!)
    clients[0].sent.length = 0;
    clients[0].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 'w1_pull',
        op: 'pull',
        userIds: ['w2', 'g1'],
      })
    );
    const w1PullRes = await waitForMessage(clients[0].sent, (m) => m.reqId === 'w1_pull');
    assert.equal(w1PullRes.ok, true);
    assert.equal(w1PullRes.requiresImmediateRenegotiation, true);
    assert.deepEqual(w1PullRes.tracks, [{ userId: 'w2', mid: 'remote_mid_1' }]);

    // Renegotiate succeeds cleanly
    clients[0].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 'w1_reneg',
        op: 'renegotiate',
        sdp: { type: 'answer', sdp: 'v=0\r\n' },
      })
    );
    const renegRes = await waitForMessage(clients[0].sent, (m) => m.reqId === 'w1_reneg');
    assert.equal(renegRes.ok, true);

    // Switch to Day: v1 can create recv-only session (no sdp/mid); wolves switch wolf->living dropping old wolf SFU session!
    match.phase = 'day_discussion';
    clients[0].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'SFU1' })); // w1 wolf -> living
    clients[2].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'SFU1' })); // v1 living
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(
      sfuCalls.some(
        (c) =>
          c.url.includes('/sessions/cf_sess_1/tracks/close') &&
          c.method === 'PUT' &&
          (c.body as { force?: boolean })?.force === true
      ),
      true
    );

    // Living v1 creates recvonly SFU session (no sdp/mid) and cannot pull disconnected/old-channel w2
    clients[2].sent.length = 0;
    clients[2].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 'v1_recv',
        op: 'session',
      })
    );
    const v1RecvRes = await waitForMessage(clients[2].sent, (m) => m.reqId === 'v1_recv');
    assert.equal(v1RecvRes.ok, true);
    assert.equal(v1RecvRes.sdp, undefined);

    // 4. Disconnect w2 drops cf_sess_2 via tracks/close
    const closeCallsBefore = sfuCalls.filter((c) => c.url.endsWith('/tracks/close')).length;
    clients[1].h.onClose();
    await new Promise((r) => setTimeout(r, 20));
    const closeCallsAfter = sfuCalls.filter((c) => c.url.endsWith('/tracks/close')).length;
    assert.equal(closeCallsAfter > closeCallsBefore, true);

    // Living v1 pulling ghost g1 in Day is ALSO blocked
    clients[2].sent.length = 0;
    clients[2].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFU1',
        reqId: 'v1_pull_g1',
        op: 'pull',
        userIds: ['g1', 'w2'],
      })
    );
    const v1PullRes = await waitForMessage(clients[2].sent, (m) => m.reqId === 'v1_pull_g1');
    assert.equal(v1PullRes.ok, true);
    assert.deepEqual(v1PullRes.tracks, []);

    core.closeAll();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('room:sfu supports publish-after-listen upgrade with voice_peers broadcast and pull fallback matching without sessionId', async () => {
  const origFetch = globalThis.fetch;
  let sessionSeq = 0;

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    if (url.endsWith('/sessions/new')) {
      sessionSeq += 1;
      return new Response(JSON.stringify({ sessionId: `up_sess_${sessionSeq}` }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.endsWith('/tracks/new')) {
      const tracksReq = (body?.tracks || []) as Array<{
        location: string;
        mid?: string;
        trackName?: string;
        sessionId?: string;
      }>;
      if (tracksReq[0]?.location === 'local') {
        return new Response(
          JSON.stringify({
            sessionDescription: { type: 'answer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' },
            tracks: tracksReq.map((t) => ({ trackName: t.trackName })),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      // Deliberately omit sessionId on track 0 (trackName fallback) and omit both sessionId & trackName on track 1 (positional fallback)
      return new Response(
        JSON.stringify({
          requiresImmediateRenegotiation: true,
          sessionDescription: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' },
          tracks: tracksReq.map((t, idx) =>
            idx === 0
              ? { mid: 'mid_by_trackname', trackName: t.trackName }
              : { mid: `mid_by_pos_${idx}` }
          ),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  try {
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      sfu: { appId: 'sfu_app_up', appSecret: 'sfu_secret_up' },
    });
    await core.ready;

    const users = [
      { id: 'u_lis', name: 'Listener' },
      { id: 'u_spk1', name: 'Speaker1' },
      { id: 'u_spk2', name: 'Speaker2' },
    ];
    const clients = users.map((u) => {
      const m = makeMockSocket();
      const h = core.onConnection(m.sock, '127.0.0.1');
      return { ...u, ...m, h };
    });

    for (const c of clients) {
      c.h.onMessage(
        JSON.stringify({
          type: 'room:join',
          code: 'SFUUP',
          user: { id: c.id, name: c.name },
        })
      );
      await waitForMessage(c.sent, (m) => m.type === 'room:joined');
    }

    // u_lis creates listen-only SFU session (no sdp/mid) and joins voice
    clients[0].sent.length = 0;
    clients[0].h.onMessage(
      JSON.stringify({ type: 'room:sfu', code: 'SFUUP', reqId: 'lis_sess', op: 'session' })
    );
    const lisSess = await waitForMessage(clients[0].sent, (m) => m.reqId === 'lis_sess');
    assert.equal(lisSess.ok, true);
    assert.equal(lisSess.sdp, undefined);

    clients[0].sent.length = 0;
    clients[0].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'SFUUP' }));
    const initialPeersMsg = await waitForMessage(clients[0].sent, (m) => m.type === 'room:voice_peers');
    const initialPeers = initialPeersMsg.peers as Array<{
      userId: string;
      hasAudio?: boolean;
      publishId?: string;
    }>;
    const lisInitial = initialPeers.find((p) => p.userId === 'u_lis')!;
    assert.equal(lisInitial.hasAudio, false);
    assert.equal(lisInitial.publishId, undefined);

    // u_spk1 & u_spk2 join voice too (u_spk1 observes u_lis upgrading via op:'publish')
    clients[1].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFUUP',
        reqId: 'spk1_sess',
        op: 'session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    await waitForMessage(clients[1].sent, (m) => m.reqId === 'spk1_sess');
    clients[1].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'SFUUP' }));

    clients[2].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFUUP',
        reqId: 'spk2_sess',
        op: 'session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    await waitForMessage(clients[2].sent, (m) => m.reqId === 'spk2_sess');
    clients[2].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'SFUUP' }));

    // u_lis unmutes -> upgrades existing session via op:'publish'
    clients[0].sent.length = 0;
    clients[1].sent.length = 0;
    clients[0].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFUUP',
        reqId: 'lis_pub',
        op: 'publish',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    const pubRes = await waitForMessage(clients[0].sent, (m) => m.reqId === 'lis_pub');
    assert.equal(pubRes.ok, true);
    assert.equal((pubRes.sdp as { type?: string })?.type, 'answer');

    const peersAfterPub = await waitForMessage(clients[1].sent, (m) => m.type === 'room:voice_peers');
    const peersArr = peersAfterPub.peers as Array<{
      userId: string;
      hasAudio?: boolean;
      publishId?: string;
    }>;
    const lisUpgraded = peersArr.find((p) => p.userId === 'u_lis')!;
    assert.equal(lisUpgraded.hasAudio, true);
    // Nine random digits, not a counter: a gap would count the publishes of channels the listener cannot see.
    assert.match(String(lisUpgraded.publishId || ''), /^pub_[a-z0-9]+_\d{9}$/);

    // u_lis pulls u_spk1 and u_spk2 where CF response omits sessionId (trackName fallback) and both sessionId+trackName (positional fallback)
    clients[0].sent.length = 0;
    clients[0].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'SFUUP',
        reqId: 'lis_pull_fallback',
        op: 'pull',
        userIds: ['u_spk1', 'u_spk2'],
      })
    );
    const pullFallbackRes = await waitForMessage(
      clients[0].sent,
      (m) => m.reqId === 'lis_pull_fallback'
    );
    assert.equal(pullFallbackRes.ok, true);
    assert.deepEqual(pullFallbackRes.tracks, [
      { userId: 'u_spk1', mid: 'mid_by_trackname' },
      { userId: 'u_spk2', mid: 'mid_by_pos_1' },
    ]);

    core.closeAll();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('C-1 Dusk->Night zero living voice_peers leak & night voice_join blocked; C-2 zero room:state/match_state to sleeping villagers on night actions', async () => {
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
  });
  await core.ready;

  const specs = [
    { id: 'w1', name: 'Wolf1' },
    { id: 'w2', name: 'Wolf2' },
    { id: 'v1', name: 'Vil1' },
    { id: 's1', name: 'Seer1' },
    { id: 'g1', name: 'Ghost1' },
    { id: 'v2', name: 'Vil2' },
  ];
  const clients = specs.map((u) => {
    const m = makeMockSocket();
    const h = core.onConnection(m.sock, '127.0.0.1');
    return { ...u, ...m, h };
  });

  for (const c of clients) {
    c.h.onMessage(
      JSON.stringify({
        type: 'room:join',
        code: 'LEAK1',
        user: { id: c.id, name: c.name },
        villageSize: 6,
      })
    );
    await waitForMessage(c.sent, (m) => m.type === 'room:joined');
  }

  assert.equal(
    startPast(core.roomManager, 'LEAK1', 'w1', {
      now: Date.now(),
      customRoles: { w1: 'werewolf', w2: 'werewolf', v1: 'villager', s1: 'seer', g1: 'villager', v2: 'villager' },
    }).ok,
    true
  );
  const match = core.roomManager.getMatchState('LEAK1')!;
  match.players.find((p) => p.id === 'g1')!.isAlive = false;

  // Put everyone in day_voting first and join voice so living players + wolves share 'living'
  match.phase = 'day_voting';
  match.phaseEndsAt = Date.now() + 30_000;
  for (const c of clients) {
    c.h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'LEAK1' }));
  }
  await new Promise((r) => setTimeout(r, 20));
  for (const c of clients) c.sent.length = 0;

  // C-1: Expire day_voting -> Dusk -> Night 2 via tick! Living villagers MUST NOT receive any 'living' room:voice_peers!
  match.phaseEndsAt = Date.now() - 1;
  core.tick(Date.now());
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(match.phase, 'night');
  assert.equal(
    clients[2].sent.some((m) => m.type === 'room:voice_peers'),
    false,
    'C-1: living villager v1 must receive ZERO room:voice_peers on Dusk->Night'
  );
  assert.equal(
    clients[3].sent.some((m) => m.type === 'room:voice_peers'),
    false,
    'C-1: living seer s1 must receive ZERO room:voice_peers on Dusk->Night'
  );
  // Wolves DO receive 'wolf' room:voice_peers containing only w1 & w2
  const wolfPeersMsg = clients[0].sent.find(
    (m) => m.type === 'room:voice_peers' && m.channel === 'wolf'
  ) as { peers?: Array<{ userId: string }> } | undefined;
  assert.ok(wolfPeersMsg, 'Wolves receive wolf channel voice_peers at night');
  assert.deepEqual(
    (wolfPeersMsg.peers || []).map((p) => p.userId).sort(),
    ['w1', 'w2']
  );

  // C-1: Night voice_join by living villager v1 must NOT set living channel or broadcast voice_peers
  clients[2].sent.length = 0;
  clients[2].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'LEAK1' }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(
    clients[2].sent.some((m) => m.type === 'room:voice_peers'),
    false,
    'C-1: night voice_join by living villager must not broadcast living voice_peers'
  );

  // C-2: Mid-step wolf_bite & confirm_done MUST send ZERO frames to sleeping villagers (v1, s1),
  // while actor (w1), living wolf packmate (w2), and dead Ghost (g1) receive room:match_state (and NO room:state)!
  for (const c of clients) c.sent.length = 0;
  const versionBefore = core.roomManager.getRoom('LEAK1')!.version;
  clients[0].h.onMessage(
    JSON.stringify({
      type: 'room:night_action',
      code: 'LEAK1',
      action: { actionType: 'wolf_bite', targetId: 'v1' },
    })
  );
  clients[0].h.onMessage(
    JSON.stringify({
      type: 'room:night_action',
      code: 'LEAK1',
      action: { actionType: 'confirm_done' },
    })
  );
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(core.roomManager.getRoom('LEAK1')!.version, versionBefore, 'C-2: room.version must not bump mid-step');
  assert.equal(clients[2].sent.length, 0, 'C-2: sleeping villager v1 must receive ZERO WS frames');
  assert.equal(clients[3].sent.length, 0, 'C-2: sleeping seer s1 must receive ZERO WS frames');
  assert.equal(clients[0].sent.some((m) => m.type === 'room:state'), false, 'C-2: no room:state broadcast mid-step');
  assert.equal(clients[0].sent.some((m) => m.type === 'room:match_state'), true, 'Actor w1 receives match_state');
  assert.equal(clients[1].sent.some((m) => m.type === 'room:match_state'), true, 'Packmate w2 receives match_state on wolf_bite');
  assert.equal(clients[4].sent.some((m) => m.type === 'room:match_state'), true, 'Dead Ghost g1 receives match_state');

  core.closeAll();
});

test('at dawn the village channel fills from empty, in one list by seat', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, dawnVoiceHoldMs: 500 }); // far longer than the 20 ms pauses below, even on a busy machine
  await core.ready;
  const clients = ['w1', 'w2', 'v1', 'v2'].map((id) => {
    const m = makeMockSocket();
    return { id, ...m, h: core.onConnection(m.sock, '127.0.0.1') };
  });
  for (const c of clients) {
    c.h.onMessage(JSON.stringify({ type: 'room:join', code: 'DAWNV', user: { id: c.id, name: c.id }, villageSize: 8 }));
    await waitForMessage(c.sent, (m) => m.type === 'room:joined');
  }
  clients[0].h.onMessage(JSON.stringify({ type: 'room:fill_bots', code: 'DAWNV' }));
  await new Promise((r) => setTimeout(r, 20));
  const customRoles = Object.fromEntries(
    core.roomManager.getRoom('DAWNV')!.participants.map((p) => [p.id, p.id.startsWith('w') ? 'werewolf' : 'villager'])
  ) as Record<string, 'werewolf' | 'villager'>;
  assert.equal(startPast(core.roomManager, 'DAWNV', 'w1', { customRoles }).ok, true);
  for (const c of clients) c.h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'DAWNV' }));
  await new Promise((r) => setTimeout(r, 20));
  for (const c of clients) c.sent.length = 0;

  const match = core.roomManager.getMatchState('DAWNV')!;
  for (let i = 0; i < 40 && match.phase === 'night'; i++) {
    match.phaseEndsAt = Date.now() - 1;
    await core.tick(Date.now());
  }
  assert.equal(match.phase, 'day_discussion');
  assert.equal(
    clients.some((c) => c.sent.some((m) => m.type === 'room:voice_peers')),
    false,
    'dawn itself puts nobody in the village channel'
  );
  // A villager asks first, a wolf a moment later (both wolves come back the way everybody does: by asking).
  for (const i of [2, 0]) clients[i].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'DAWNV' }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(clients[2].sent.some((m) => m.type === 'room:voice_peers'), false, 'the order of arrival is on show');
  await new Promise((r) => setTimeout(r, 600));
  const lists = clients[2].sent.filter((m) => m.type === 'room:voice_peers') as unknown as Array<{ peers: Array<{ userId: string }> }>;
  assert.deepEqual(lists.map((m) => m.peers.map((p) => p.userId)), [['w1', 'v1']], 'one list, by seat');
  core.closeAll();
});

test('C-5 SFU async TOCTOU guard aborts and closes track if phase flips to night or player dies mid-flight', async () => {
  const origFetch = globalThis.fetch;
  let sessionSeq = 0;
  const closeCalls: string[] = [];
  let onMidFlightHook: (() => void) | null = null;

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    if (url.endsWith('/tracks/close')) {
      closeCalls.push(url);
      return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/sessions/new')) {
      sessionSeq += 1;
      return new Response(JSON.stringify({ sessionId: `toctou_sess_${sessionSeq}` }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.endsWith('/tracks/new')) {
      // Trigger mid-flight phase/death flip while upstream Cloudflare SFU fetch is pending!
      if (onMidFlightHook) {
        const hook = onMidFlightHook;
        onMidFlightHook = null;
        await new Promise((r) => setTimeout(r, 15));
        hook();
      }
      const tracksReq = (body?.tracks || []) as Array<{ location: string; trackName?: string; sessionId?: string }>;
      if (tracksReq[0]?.location === 'local') {
        return new Response(
          JSON.stringify({
            sessionDescription: { type: 'answer', sdp: 'v=0\r\n' },
            tracks: tracksReq.map((t) => ({ trackName: t.trackName })),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          requiresImmediateRenegotiation: true,
          sessionDescription: { type: 'offer', sdp: 'v=0\r\n' },
          tracks: tracksReq.map((t, i) => ({ mid: `m_${i}`, sessionId: t.sessionId, trackName: t.trackName })),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  }) as typeof fetch;

  try {
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      sfu: { appId: 'sfu_c5', appSecret: 'sec_c5' },
    });
    await core.ready;

    const specs = [
      { id: 'v1', name: 'Vil1' },
      { id: 'v2', name: 'Vil2' },
      { id: 'w1', name: 'Wolf1' },
      { id: 's1', name: 'Seer1' },
    ];
    const clients = specs.map((u) => {
      const m = makeMockSocket();
      const h = core.onConnection(m.sock, '127.0.0.1');
      return { ...u, ...m, h };
    });
    for (const c of clients) {
      c.h.onMessage(JSON.stringify({ type: 'room:join', code: 'C5ROOM', user: { id: c.id, name: c.name }, villageSize: 4 }));
      await waitForMessage(c.sent, (m) => m.type === 'room:joined');
    }
    assert.equal(
      startPast(core.roomManager, 'C5ROOM', 'v1', {
        now: Date.now(),
        customRoles: { v1: 'villager', v2: 'villager', w1: 'werewolf', s1: 'seer' },
      }).ok,
      true
    );
    const match = core.roomManager.getMatchState('C5ROOM')!;
    match.phase = 'day_discussion';

    // Case 1: Phase flips from day_discussion -> night while v1's op:'session' (with offer) is in-flight
    clients[0].sent.length = 0;
    clients[1].sent.length = 0;
    onMidFlightHook = () => {
      match.phase = 'night';
    };
    clients[0].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'C5ROOM',
        reqId: 'c5_sess_night',
        op: 'session',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    const sessNightRes = await waitForMessage(clients[0].sent, (m) => m.reqId === 'c5_sess_night');
    assert.equal(sessNightRes.ok, false, 'C-5: op:session must abort when phase flips to night mid-flight');
    assert.equal(closeCalls.length >= 1, true, 'C-5: newly published track must be force-closed on TOCTOU');
    assert.equal(
      clients[1].sent.some((m) => m.type === 'room:voice_peers'),
      false,
      'C-5: must not broadcast voice_peers on aborted session'
    );

    // Case 2: Player v2 dies mid-flight during op:'publish' (living -> ghost)
    match.phase = 'day_discussion';
    clients[1].h.onMessage(JSON.stringify({ type: 'room:sfu', code: 'C5ROOM', reqId: 'v2_lis', op: 'session' }));
    await waitForMessage(clients[1].sent, (m) => m.reqId === 'v2_lis');
    clients[1].h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'C5ROOM' }));
    clients[1].sent.length = 0;
    const closesBeforePub = closeCalls.length;
    onMidFlightHook = () => {
      match.players.find((p) => p.id === 'v2')!.isAlive = false;
    };
    clients[1].h.onMessage(
      JSON.stringify({
        type: 'room:sfu',
        code: 'C5ROOM',
        reqId: 'c5_pub_die',
        op: 'publish',
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        mid: '0',
      })
    );
    const pubDieRes = await waitForMessage(clients[1].sent, (m) => m.reqId === 'c5_pub_die');
    assert.equal(pubDieRes.ok, false, 'C-5: op:publish must abort when player dies mid-flight');
    assert.equal(closeCalls.length > closesBeforePub, true, 'C-5: mid-flight published track must be closed');

    core.closeAll();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('[GM-LEAK-2] gm:subscribe_player rejects pre-subscription hijack without valid playerToken & drops revoked sockets on broadcast', async () => {
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
  });
  await core.ready;

  // Host creates GM room via apiRouter so onGMRoomMutated hooks run
  const createRes = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/gm-rooms/GMWS1/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        hostId: 'gm_host',
        deckMode: 'virtual_deck',
        status: 'setup',
        seats: [
          { id: 'p_1', name: 'Victim', roleId: 'seer', roleSource: 'auto_dealt' },
          { id: 'p_2', name: 'Other', roleId: 'werewolf', roleSource: 'auto_dealt' },
          { id: 'p_3', name: 'P3', roleId: 'villager', roleSource: 'auto_dealt' },
          { id: 'p_4', name: 'P4', roleId: 'villager', roleSource: 'auto_dealt' },
        ],
      }),
    })
  );
  assert.equal(createRes.status, 200);
  const { hostSecret } = (await createRes.json()) as { hostSecret: string };

  // Attacker attempts pre-subscription BEFORE u_victim has joined (no token exists yet)
  const attacker = makeMockSocket();
  const attackerH = core.onConnection(attacker.sock, '127.0.0.1');
  attackerH.onMessage(
    JSON.stringify({ type: 'gm:subscribe_player', code: 'GMWS1', userId: 'u_victim' })
  );
  await waitForMessage(attacker.sent, (m) => m.type === 'error');
  assert.equal(
    attacker.sent.some((m) => m.type === 'gm:player_state'),
    false,
    'Attacker must receive 0 gm:player_state frames on pre-subscription'
  );
  attacker.sent.length = 0;

  // Victim now joins via HTTP API (which triggers onGMRoomMutated -> broadcastGMRoomUpdates)
  const joinRes = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/gm-rooms/GMWS1/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: { id: 'u_victim', name: 'Victim' }, seatId: 'p_1' }),
    })
  );
  assert.equal(joinRes.status, 200);
  const { playerToken } = (await joinRes.json()) as { playerToken: string };

  // Victim subscribes legitimately with playerToken (still setup -> roleId masked)
  const victim = makeMockSocket();
  const victimH = core.onConnection(victim.sock, '127.0.0.1');
  victimH.onMessage(
    JSON.stringify({
      type: 'gm:subscribe_player',
      code: 'GMWS1',
      userId: 'u_victim',
      playerToken,
    })
  );
  const setupPush = (await waitForMessage(victim.sent, (m) => m.type === 'gm:player_state')) as {
    view: { mySeat: { roleId: string | null } };
  };
  assert.equal(setupPush.view.mySeat.roleId, null);

  // Victim leaves during setup -> token is revoked; subsequent broadcast MUST drop victim's old socket
  victim.sent.length = 0;
  const leaveRes = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/gm-rooms/GMWS1/leave', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gm-player-token': playerToken },
      body: JSON.stringify({ userId: 'u_victim' }),
    })
  );
  assert.equal(leaveRes.status, 200);

  // Rejoin as u_victim (new token) and start match -> old victim socket & attacker MUST receive ZERO gm:player_state!
  const rejoinRes = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/gm-rooms/GMWS1/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: { id: 'u_victim', name: 'Victim' }, seatId: 'p_1' }),
    })
  );
  assert.equal(rejoinRes.status, 200);
  const { playerToken: freshToken } = (await rejoinRes.json()) as { playerToken: string };

  const startRes = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/gm-rooms/GMWS1/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gm-host-secret': hostSecret },
      body: JSON.stringify({ hostId: 'gm_host', status: 'in_match', phase: 'night', round: 1 }),
    })
  );
  assert.equal(startRes.status, 200);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(
    attacker.sent.some((m) => m.type === 'gm:player_state'),
    false,
    'Attacker must receive 0 gm:player_state frames after victim joins and match starts'
  );
  assert.equal(
    victim.sent.some((m) => m.type === 'gm:player_state'),
    false,
    'Revoked socket must be dropped and receive 0 gm:player_state frames'
  );

  // Fresh socket with freshToken receives revealed 'seer' role
  const victim2 = makeMockSocket();
  const victim2H = core.onConnection(victim2.sock, '127.0.0.1');
  victim2H.onMessage(
    JSON.stringify({
      type: 'gm:subscribe_player',
      code: 'GMWS1',
      userId: 'u_victim',
      playerToken: freshToken,
    })
  );
  const livePush = (await waitForMessage(victim2.sent, (m) => m.type === 'gm:player_state')) as {
    view: { mySeat: { roleId: string } };
  };
  assert.equal(livePush.view.mySeat.roleId, 'seer');

  core.closeAll();
});

test('client ping gets a pong reply', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const c = makeMockSocket();
  core.onConnection(c.sock, '127.0.0.1').onMessage(JSON.stringify({ type: 'ping' }));
  await waitForMessage(c.sent, (m) => m.type === 'pong');
});

test('Step 3 hibernation: getNextTickAt, preservePhaseClocks/disconnectedAt, and rehydrateSocket', async () => {
  const { RealtimeRoomManager } = await import('./realtimeRooms.ts');
  const { GMRoomManager } = await import('./gmRooms.ts');

  // 1. getNextTickAt tracks exact deadlines and null when empty
  const mgr = new RealtimeRoomManager({ hostDisconnectGraceMs: 5000, participantDisconnectGraceMs: 8000, emptyMatchGraceMs: 20000 });
  assert.equal(mgr.getNextTickAt(1000), null);
  mgr.createOrJoinRoom('DEAD1', { id: 'u1', name: 'A', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('DEAD1', { id: 'u2', name: 'B', avatar: '🐺', elo: 1500 });
  mgr.fillBots('DEAD1', 'u1');
  const idleAt = mgr.getNextTickAt(Date.now())!;
  assert.ok(idleAt > Date.now() + 60_000, 'idle room alarm only at TTL');

  mgr.leaveRoom('DEAD1', 'u2', { isDisconnect: true });
  const graceAt = mgr.getNextTickAt(Date.now())!;
  assert.ok(graceAt <= Date.now() + 8500, 'disconnect grace pulls alarm earlier');

  // 2. importAllSnapshots preserves existing disconnectedAt & phase clocks when preservePhaseClocks=true
  const snap = mgr.exportAllSnapshots();
  const discBefore = snap[0].room.participants.find((p) => p.id === 'u2')!.disconnectedAt!;
  const later = Date.now() + 3000;
  const mgrPreserved = new RealtimeRoomManager();
  mgrPreserved.importAllSnapshots(snap, later, later - 3000, { preservePhaseClocks: true });
  const p2 = mgrPreserved.getRoom('DEAD1')!.participants.find((p) => p.id === 'u2')!;
  assert.equal(p2.disconnectedAt, discBefore, 'existing disconnectedAt preserved');

  // 3. rehydrateSocket cancels host disconnect grace, keeps match clocks intact, and resumes messaging & GM sync
  const core1 = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core1.ready;
  let lastAtt = null as import('./realtimeCore.ts').PersistedSocketAttachment | null;
  const s1 = makeMockSocket();
  s1.sock.onAttachmentChange = (att) => { lastAtt = att; };
  const h1 = core1.onConnection(s1.sock, '127.0.0.1');
  await h1.onMessage(JSON.stringify({ type: 'presence:identify', user: { id: 'u_reh', name: 'Host' } }));
  await h1.onMessage(JSON.stringify({ type: 'room:join', code: 'REHY1', user: { id: 'u_reh', name: 'Host' } }));
  core1.roomManager.fillBots('REHY1', 'u_reh');
  startPast(core1.roomManager, 'REHY1', 'u_reh');
  const gmSync = core1.gmRoomManager.syncFromHost('GM-REH', 'gm_host', { deckMode: 'virtual_deck', playerCount: 4 });
  assert.equal(gmSync.ok, true);
  if (gmSync.ok) {
    await h1.onMessage(JSON.stringify({ type: 'gm:subscribe_host', code: 'GM-REH', hostSecret: gmSync.hostSecret }));
  }
  assert.equal(lastAtt?.roomCode, 'REHY1');
  assert.equal(lastAtt?.userId, 'u_reh');
  assert.equal(lastAtt?.gmHost?.code, 'GM-REH');
  const savedAtt = structuredClone(lastAtt!);

  const phaseEndsBefore = core1.roomManager.getMatchState('REHY1')!.phaseEndsAt;
  const savedSnap = {
    version: 1 as const,
    savedAt: Date.now() - 2000,
    onlineRooms: core1.roomManager.exportAllSnapshots(),
    gmRooms: core1.gmRoomManager.exportAllSnapshots(),
  };
  core1.closeAll();

  // Simulated DO wake from hibernation with preservePhaseClocks=true
  const core2 = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    initialSnapshot: savedSnap,
    preservePhaseClocks: true,
    noSnapshotTimer: true,
  });
  await core2.ready;
  const s2 = makeMockSocket();
  const h2 = core2.rehydrateSocket(s2.sock, savedAtt);
  assert.equal(core2.roomManager.getRoom('REHY1')!.participants.find((p) => p.id === 'u_reh')!.connected, true);
  assert.equal(core2.roomManager.getMatchState('REHY1')!.phaseEndsAt, phaseEndsBefore);
  assert.ok(core2.getNextAlarmAt() !== null && core2.getNextAlarmAt()! <= phaseEndsBefore);

  core2.roomManager.getMatchState('REHY1')!.phase = 'day_discussion';
  await h2.onMessage(JSON.stringify({ type: 'room:chat', code: 'REHY1', message: { id: 'c1', text: 'back after sleep' } }));
  assert.equal(s2.sent.some((m) => m.type === 'room:chat'), true);
  assert.deepEqual(new GMRoomManager().pruneIdleRooms(), []);
  core2.closeAll();
});

test('Step 4 per-room DO hooks: pinnedRoomCode, rejectDirectRoomJoin, directory RPC, idempotent ELO key, friend:invite forward', async () => {
  // 1. GlobalHub rejects direct room:join when rejectDirectRoomJoin=true and merges extraOpenRoomsProvider
  const hubCore = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    rejectDirectRoomJoin: true,
    extraOpenRoomsProvider: () => [
      { code: 'EXT1', hostName: 'Ext', playerCount: 1, humanCount: 1, connectedHumanCount: 1, villageSize: 8, status: 'waiting', updatedAt: Date.now() },
    ],
  });
  await hubCore.ready;
  const hubSock = makeMockSocket();
  const hubH = hubCore.onConnection(hubSock.sock, '127.0.0.1');
  await hubH.onMessage(JSON.stringify({ type: 'room:join', code: 'EXT1', user: { id: 'usr1', name: 'A' } }));
  assert.equal(hubSock.sent.at(-1)?.code, 'RELOAD_REQUIRED');
  await hubH.onMessage(JSON.stringify({ type: 'room:list' }));
  assert.equal((hubSock.sent.filter((m) => m.type === 'room:list').at(-1)?.rooms as Array<{ code: string }>).some((r) => r.code === 'EXT1'), true);
  assert.equal(hubSock.sent.at(-1)?.type, 'gm:room_list');
  const listRes = await (await hubCore.apiRouter.handleRequest(new Request('http://x/api/rooms'))).json() as { rooms: Array<{ code: string }> };
  assert.equal(listRes.rooms.some((r) => r.code === 'EXT1'), true);
  hubCore.closeAll();

  // 2. GameRoom pins code, emits directory upserts/removals, forwards invites, and sends stable matchKey for ELO
  const dirEvents: Array<{ code: string; summary: unknown }> = [];
  const forwarded: Array<{ to: string; payload: Record<string, unknown> }> = [];
  const eloKeys: string[] = [];
  const roomCore = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    pinnedRoomCode: () => 'PIN1',
    sessionSecretProvider: async () => 'shared_cluster_secret_123456',
    onRoomDirectoryChange: (code, summary) => dirEvents.push({ code, summary }),
    onForwardUserEvent: (targetUserId, payload) => forwarded.push({ to: targetUserId, payload }),
    applyElo: async (_code, matchKey) => { eloKeys.push(matchKey); },
  });
  await roomCore.ready;
  const rSock = makeMockSocket();
  const rH = roomCore.onConnection(rSock.sock, '127.0.0.1');
  await rH.onMessage(JSON.stringify({ type: 'room:join', code: 'WRONG', user: { id: 'usr1', name: 'A' } }));
  assert.equal(rSock.sent.at(-1)?.type, 'error');

  await rH.onMessage(JSON.stringify({ type: 'room:join', code: 'PIN1', user: { id: 'usr1', name: 'Host' } }));
  assert.ok(dirEvents.some((e) => e.code === 'PIN1' && e.summary !== null));

  await rH.onMessage(JSON.stringify({ type: 'friend:invite', targetUserId: 'u_friend', roomCode: 'PIN1' }));
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].to, 'u_friend');

  // ELO needs >= 4 real humans.
  for (const id of ['u2', 'u3', 'u4']) {
    roomCore.roomManager.createOrJoinRoom('PIN1', { id, name: id, avatar: '🐺', elo: 1500 });
  }
  roomCore.roomManager.fillBots('PIN1', 'usr1');
  startPast(roomCore.roomManager, 'PIN1', 'usr1');
  const m = roomCore.roomManager.getMatchState('PIN1')!;
  m.phase = 'day_voting';
  m.phaseEndsAt = Date.now() - 1;
  m.dayVotes = [];
  // All wolves dead => villagers always win, whatever role u1 drew.
  for (const p of m.players) p.isAlive = p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup';
  await roomCore.tick(Date.now());
  assert.equal(eloKeys.length, 1);
  assert.match(eloKeys[0], /^PIN1:\d+:1$/);

  await rH.onClose();
  await roomCore.tick(Date.now() + 120_000);
  assert.equal((dirEvents.at(-1)?.summary as { status?: string } | null)?.status, 'waiting', 'the room reopens when its match ends');
  roomCore.closeAll();
});

test('Wave 1: SFU session survives hibernation, directory RPC is memoized, game_over TTL and AFK host transfer', async () => {
  // 1. SFU session is persisted in the socket attachment and restored by rehydrateSocket
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => {
    if (String(input).endsWith('/sessions/new')) {
      return new Response(JSON.stringify({ sessionId: 'cf_sess_persist' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    const core1 = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      sfu: { appId: 'a', appSecret: 's' },
    });
    await core1.ready;
    let att = null as import('./realtimeCore.ts').PersistedSocketAttachment | null;
    const s1 = makeMockSocket();
    s1.sock.onAttachmentChange = (a) => {
      att = structuredClone(a);
    };
    const h1 = core1.onConnection(s1.sock, '127.0.0.1');
    await h1.onMessage(JSON.stringify({ type: 'room:join', code: 'HIB1', user: { id: 'u1', name: 'A' } }));
    await h1.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'HIB1' }));
    await h1.onMessage(JSON.stringify({ type: 'room:sfu', code: 'HIB1', reqId: 'r1', op: 'session' }));
    await waitForMessage(s1.sent, (m) => m.type === 'room:sfu_result' && m.ok === true);
    assert.equal(att?.sfu?.sessionId, 'cf_sess_persist');
    const savedSnap = {
      version: 1 as const,
      savedAt: Date.now(),
      onlineRooms: core1.roomManager.exportAllSnapshots(),
      gmRooms: [],
    };
    const savedAtt = structuredClone(att!);
    core1.closeAll();

    const core2 = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      sfu: { appId: 'a', appSecret: 's' },
      initialSnapshot: savedSnap,
      preservePhaseClocks: true,
      noSnapshotTimer: true,
    });
    await core2.ready;
    const s2 = makeMockSocket();
    const h2 = core2.rehydrateSocket(s2.sock, savedAtt);
    // publish on a woken DO must find the restored session instead of "Chưa có phiên SFU hợp lệ."
    await h2.onMessage(JSON.stringify({ type: 'room:sfu', code: 'HIB1', reqId: 'r2', op: 'pull', userIds: [] }));
    const res = await waitForMessage(s2.sent, (m) => m.type === 'room:sfu_result' && m.reqId === 'r2');
    assert.equal(res.ok, true);
    core2.closeAll();
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2. Directory RPC only fires when the summary changed
  const dir: Array<string> = [];
  const dCore = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    pinnedRoomCode: () => 'DIR1',
    onRoomDirectoryChange: (code) => dir.push(code),
  });
  await dCore.ready;
  const ds = makeMockSocket();
  const dh = dCore.onConnection(ds.sock, '127.0.0.1');
  await dh.onMessage(JSON.stringify({ type: 'room:join', code: 'DIR1', user: { id: 'u1', name: 'A' } }));
  const afterJoin = dir.length;
  assert.ok(afterJoin >= 1);
  dCore.broadcastOpenRooms('DIR1');
  dCore.broadcastOpenRooms('DIR1');
  assert.equal(dir.length, afterJoin, 'unchanged summary must not re-sync');
  dCore.roomManager.addBot('DIR1', 'u1');
  dCore.broadcastOpenRooms('DIR1');
  assert.equal(dir.length, afterJoin + 1, 'changed summary syncs once');
  dCore.closeAll();

  // 3. AFK host hands over
  const { RealtimeRoomManager } = await import('./realtimeRooms.ts');
  const mgr = new RealtimeRoomManager({ hostAfkTransferMs: 2000 });
  mgr.createOrJoinRoom('AFK1', { id: 'h', name: 'Host', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('AFK1', { id: 'g', name: 'Guest', avatar: '🐺', elo: 1500 });
  const t0 = Date.now();
  assert.equal(mgr.tickRoom('AFK1', t0 + 500).hostChanged, undefined);
  const afk = mgr.tickRoom('AFK1', t0 + 2500);
  assert.equal(afk.hostChanged?.reason, 'afk');
  assert.equal(mgr.getRoom('AFK1')!.hostId, 'g');
  assert.ok(mgr.getNextTickAt(t0)! <= t0 + 2500 + 2000);
});

test('SFU upstream 404 (idle session reaped) drops the stored session and tells the client to rebuild', async () => {
  const origFetch = globalThis.fetch;
  let gone = false;
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.endsWith('/sessions/new')) return new Response(JSON.stringify({ sessionId: 'cf_gone' }), { status: 200 });
    if (url.endsWith('/tracks/new') && gone) return new Response('gone', { status: 404 });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, sfu: { appId: 'a', appSecret: 's' } });
    await core.ready;
    const c = makeMockSocket();
    const h = core.onConnection(c.sock, '127.0.0.1');
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'GONE1', user: { id: 'u1', name: 'A' } }));
    await h.onMessage(JSON.stringify({ type: 'room:voice_join', code: 'GONE1' }));
    await h.onMessage(JSON.stringify({ type: 'room:sfu', code: 'GONE1', reqId: 's', op: 'session' }));
    await waitForMessage(c.sent, (m) => m.reqId === 's' && m.ok === true);
    gone = true;
    await h.onMessage(JSON.stringify({ type: 'room:sfu', code: 'GONE1', reqId: 'p1', op: 'pull', userIds: ['x'] }));
    // pull with no valid targets answers locally; use publish to hit upstream tracks/new
    await h.onMessage(
      JSON.stringify({ type: 'room:sfu', code: 'GONE1', reqId: 'p2', op: 'publish', mid: '1', sdp: { type: 'offer', sdp: 'v=0' } })
    );
    const res = await waitForMessage(c.sent, (m) => m.reqId === 'p2');
    assert.equal(res.ok, false);
    assert.equal(res.error, 'Chưa có phiên SFU hợp lệ.');
    // the stale entry is gone, so the next op also reports a missing session (client rebuilds via op:'session')
    await h.onMessage(JSON.stringify({ type: 'room:sfu', code: 'GONE1', reqId: 'p3', op: 'publish', mid: '1', sdp: { type: 'offer', sdp: 'v=0' } }));
    assert.equal((await waitForMessage(c.sent, (m) => m.reqId === 'p3')).error, 'Chưa có phiên SFU hợp lệ.');
    core.closeAll();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('room:emote reaches other players for all 6 emotes, forces the real actor, rate-limits, writes no snapshot, and obeys anti-leak rules', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const mk = async (id: string, ip: string) => {
    const m = makeMockSocket();
    const h = core.onConnection(m.sock, ip);
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'EMO1', user: { id, name: id } }));
    return { ...m, h, id };
  };
  const a = await mk('ua', '1.1.1.1');
  const b = await mk('ub', '1.1.1.2');
  await core.flushSnapshotsNow();
  const emote = (c: typeof a, name: string, id: string, playerId = c.id) =>
    c.h.onMessage(JSON.stringify({ type: 'room:emote', code: 'EMO1', event: { id, playerId, emote: name } }));

  // 6 emotes, spaced by a fresh socket-less manager window: use distinct senders to stay under the burst cap
  for (const [i, name] of (['wave', 'accuse', 'clap', 'laugh', 'panic', 'dance'] as const).entries()) {
    const sender = i % 2 === 0 ? a : b;
    const receiver = i % 2 === 0 ? b : a;
    await emote(sender, name, `e_${name}`);
    const got = receiver.sent.find((m) => m.type === 'room:emote' && (m.event as { id: string }).id === `e_${name}`);
    assert.ok(got, `${name} delivered`);
    assert.equal((got!.event as { emote: string }).emote, name);
  }
  assert.equal(a.sent.some((m) => m.type === 'room:emote' && (m.event as { playerId: string }).playerId === 'ua'), false, 'sender is not echoed');

  // actor spoofing is ignored
  b.sent.length = 0;
  await emote(a, 'wave', 'e_spoof', 'ub');
  assert.equal((b.sent.find((m) => m.type === 'room:emote')!.event as { playerId: string }).playerId, 'ua');

  // 4 per 3s per player
  const before = b.sent.filter((m) => m.type === 'room:emote').length;
  for (let i = 0; i < 6; i++) await emote(a, 'clap', `e_spam_${i}`);
  assert.ok(b.sent.filter((m) => m.type === 'room:emote').length - before <= 3);
  assert.equal(a.sent.at(-1)?.type, 'error');

  // emotes are RAM-only: nothing to persist
  assert.equal(await core.flushSnapshotsNow(true), false);

  // anti-leak: no emotes at night, nor from ghosts
  core.roomManager.fillBots('EMO1', 'ua');
  startPast(core.roomManager, 'EMO1', 'ua');
  const m = core.roomManager.getMatchState('EMO1')!;
  assert.equal(m.phase, 'night');
  b.sent.length = 0;
  await emote(a, 'dance', 'e_night');
  assert.equal(b.sent.some((x) => x.type === 'room:emote'), false, 'night emote must not leak who is awake');
  m.phase = 'day_discussion';
  m.players.find((p) => p.id === 'ub')!.isAlive = false;
  a.sent.length = 0;
  await emote(b, 'dance', 'e_ghost');
  assert.equal(a.sent.some((x) => x.type === 'room:emote'), false, 'ghost emotes never reach the living');
  core.closeAll();
});

// ---------------------------------------------------------------------------
// Security audit batch 1: WS rate limits, snapshot debounce, ELO guards
// ---------------------------------------------------------------------------
function makeClosableSocket() {
  const sent: Array<Record<string, unknown>> = [];
  const state = { closeCode: undefined as number | undefined };
  const sock: CoreSocket = {
    readyState: WS_OPEN,
    send(raw: string) {
      sent.push(JSON.parse(raw) as Record<string, unknown>);
    },
    close(code?: number) {
      state.closeCode = code;
      sock.readyState = 3;
    },
  };
  return { sock, sent, state };
}

test('WS: per-connection message budget drops light overflow and closes 1008 on sustained flooding', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore() });
  await core.ready;
  const light = makeClosableSocket();
  const hl = core.onConnection(light.sock, '9.9.9.1');
  // 150 messages at once: the first ~120 (burst) are processed, the rest silently dropped, socket stays open.
  for (let i = 0; i < 150; i++) hl.onMessage(JSON.stringify({ type: 'noop:x' }));
  assert.equal(light.sock.readyState, WS_OPEN);
  assert.equal(light.state.closeCode, undefined);

  const heavy = makeClosableSocket();
  const hh = core.onConnection(heavy.sock, '9.9.9.2');
  for (let i = 0; i < 600; i++) hh.onMessage(JSON.stringify({ type: 'noop:x' }));
  assert.equal(heavy.state.closeCode, 1008);
  core.closeAll();
});

test('WS: pose state flips are capped per second, prop ids are length-capped, chat limit follows the socket not the userId', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), poseMinIntervalMs: 75 });
  await core.ready;
  const mk = async (id: string, ip: string) => {
    const m = makeMockSocket();
    const h = core.onConnection(m.sock, ip);
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'RATE1', user: { id, name: id } }));
    return { ...m, h, id };
  };
  const a = await mk('ua', '2.2.2.1');
  const b = await mk('ub', '2.2.2.2');

  // Alternating stance on every message used to bypass the throttle completely.
  b.sent.length = 0;
  for (let i = 0; i < 40; i++) {
    await a.h.onMessage(
      JSON.stringify({ type: 'room:pose', code: 'RATE1', pose: { x: i, y: 0, z: 0, yaw: 0, stance: i % 2 ? 'crouch' : 'stand', isRoaming: false } })
    );
  }
  const poses = b.sent.filter((m) => m.type === 'room:pose').length;
  assert.ok(poses <= 7, 'flips + first pose only, got ' + poses);
  assert.ok(poses >= 1);

  // Prop ids are capped like emote ids.
  await a.h.onMessage(
    JSON.stringify({ type: 'room:prop', code: 'RATE1', event: { id: 'p'.repeat(500), propType: 'tomato', targetPlayerId: 'ub' } })
  );
  const prop = b.sent.find((m) => m.type === 'room:prop');
  assert.ok(prop, 'prop delivered');
  assert.equal((prop!.event as { id: string }).id.length, 64);

  // Rate bucket is per socket: swapping the guest userId on the same socket does not reset it.
  const chat = (c: typeof a, n: number) =>
    c.h.onMessage(JSON.stringify({ type: 'room:chat', code: 'RATE1', message: { id: 'c' + n, text: 'hi ' + n } }));
  for (let i = 0; i < 15; i++) await chat(a, i);
  a.sent.length = 0;
  await a.h.onMessage(JSON.stringify({ type: 'room:join', code: 'RATE1', user: { id: 'ua2', name: 'ua2' }, createIfMissing: false }));
  await chat(a, 99);
  assert.ok(
    a.sent.some((m) => m.type === 'error' && m.code === 'RATE_LIMITED'),
    'chat bucket must survive a userId swap'
  );
  core.closeAll();
});

test('Hibernation snapshots: chat/props are flushed lazily by the alarm, structural changes immediately', async () => {
  let saves = 0;
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    noSnapshotTimer: true,
    saveSnapshot: () => {
      saves += 1;
    },
  });
  await core.ready;
  const m = makeMockSocket();
  const h = core.onConnection(m.sock, '3.3.3.1');
  await h.onMessage(JSON.stringify({ type: 'room:join', code: 'LAZY1', user: { id: 'ua', name: 'A' } }));
  assert.equal(await core.flushSnapshotsNow(true, true), true, 'join is urgent');
  assert.equal(saves, 1);

  const before = Date.now();
  await h.onMessage(JSON.stringify({ type: 'room:chat', code: 'LAZY1', message: { id: 'c1', text: 'hello' } }));
  assert.equal(await core.flushSnapshotsNow(true, true), false, 'plain chat is not flushed per message');
  assert.equal(saves, 1);
  const alarmAt = core.getNextAlarmAt();
  assert.ok(alarmAt !== null && alarmAt >= before + 2900 && alarmAt <= before + 3500, 'alarm armed for ~3s');

  await core.tick(Date.now() + 3500);
  assert.equal(await core.flushSnapshotsNow(true), true, 'alarm flush picks up the dirty chat');
  assert.equal(saves, 2);
  core.closeAll();
});

test('Hibernation snapshots: a line a bot says on its own timer is saved without any socket event or alarm', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  try {
    let now = 0;
    const saves: Array<{ at: number; text: string }> = [];
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      noSnapshotTimer: true,
      saveSnapshot: (p) => void saves.push({ at: now, text: JSON.stringify(p.onlineRooms) }),
    });
    await core.ready;
    const rooms = core.roomManager;
    rooms.rng = () => 0;
    for (const id of ['u_a', 'u_b']) rooms.createOrJoinRoom('IDLE1', { id, name: id, avatar: '🐺', elo: 1500 }, { villageSize: 6 });
    rooms.fillBots('IDLE1', 'u_a');
    assert.ok(startPast(rooms, 'IDLE1', 'u_a').ok);
    const match = rooms.getMatchState('IDLE1')!;
    match.phase = 'day_discussion';
    match.phaseEndsAt = Date.now() + 600_000;
    for (const p of match.players) p.isAlive = true;
    const run = async (ms: number) => {
      for (let t = 0; t < ms; t += 250) {
        for (let i = 0; i < 20; i++) await Promise.resolve();
        now += 250;
        mock.timers.tick(250);
      }
    };
    await run(20_000);
    await core.flushSnapshotsNow(true);
    saves.length = 0;

    assert.ok(rooms.postChat('IDLE1', { id: 'h1', senderId: 'u_a', senderName: 'u_a', text: 'làng mình bình tĩnh nhé', timestamp: Date.now() }).ok);
    await run(30_000); // nobody does anything: no message, no close, no alarm
    const lines = rooms.getRoom('IDLE1')!.chatMessages;
    const reply = lines.slice(lines.findIndex((c) => c.id === 'h1') + 1).find((c) => c.senderId.startsWith('bot_'));
    assert.ok(reply, 'a bot answered');
    assert.ok(saves.some((s) => s.text.includes(reply.id)), 'the answer reached storage');
    for (let i = 1; i < saves.length; i++) assert.ok(saves[i].at - saves[i - 1].at >= 2000, `lines close together share one write: ${saves.map((s) => s.at)}`);
    core.closeAll();
  } finally {
    mock.timers.reset();
  }
});

async function playToGameOver(
  core: Awaited<ReturnType<typeof createRealtimeCore>>,
  code: string,
  humans: string[],
  opts?: { bots?: boolean; beforeEnd?: (m: NonNullable<ReturnType<typeof core.roomManager.getMatchState>>) => void }
) {
  for (const id of humans) core.roomManager.createOrJoinRoom(code, { id, name: id, avatar: '🐺', elo: 1500 });
  if (opts?.bots) core.roomManager.fillBots(code, humans[0]);
  assert.equal(startPast(core.roomManager, code, humans[0]).ok, true);
  const m = core.roomManager.getMatchState(code)!;
  opts?.beforeEnd?.(m);
  m.phase = 'day_voting';
  m.phaseEndsAt = Date.now() - 1;
  m.dayVotes = [];
  for (const p of m.players) p.isAlive = p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup';
  await core.tick(Date.now());
  assert.equal(m.phase, 'game_over');
  return m;
}

test('ELO: needs >= 4 real humans (bots do not count) and a human who left does not collect the win', async () => {
  const calls: Array<{ key: string; ids: string[] }> = [];
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    applyElo: async (_c, key, entries) => {
      calls.push({ key, ids: entries.map((e) => e.userId) });
    },
  });
  await core.ready;

  // 1 human + bots: no ELO, deltas zeroed so the UI shows nothing
  const solo = await playToGameOver(core, 'ELO-S', ['h1'], { bots: true });
  assert.equal(calls.length, 0);
  assert.equal(solo.eloApplied, true);
  assert.ok(Object.values(solo.eloDeltasByPlayer ?? {}).every((d) => d === 0));

  // 3 humans + bots: still nothing
  await playToGameOver(core, 'ELO-3', ['h1', 'h2', 'h3'], { bots: true });
  assert.equal(calls.length, 0);

  // 4 humans: applied once; a villager who left mid-match is excluded
  let leaver = '';
  await playToGameOver(core, 'ELO-4', ['h1', 'h2', 'h3', 'h4'], {
    beforeEnd: (m) => {
      // Plain villagers only: a random traitor/tanner/lover would lose and rightly be in the list.
      for (const p of m.players) {
        if (p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup') p.roleId = 'villager';
        p.loverId = undefined;
      }
      leaver = m.players.find((p) => p.roleId === 'villager' && p.id !== 'h1')!.id;
      core.roomManager.leaveRoom('ELO-4', leaver);
    },
  });
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].ids.includes(leaver), 'leaver must not collect the villagers win');
  assert.equal(calls[0].ids.length, 3);
  core.closeAll();
});

test('ELO: a failed Hub RPC keeps the match unapplied and retries with a bounded attempt count', async () => {
  let attempts = 0;
  let failFor = 2;
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    applyElo: async () => {
      attempts += 1;
      if (failFor-- > 0) throw new Error('hub down');
    },
  });
  await core.ready;
  const origErr = console.error;
  console.error = () => {};
  try {
    const m = await playToGameOver(core, 'ELO-R', ['h1', 'h2', 'h3', 'h4']);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(attempts, 1);
    assert.notEqual(m.eloApplied, true, 'failure must not mark ELO as applied');
    assert.ok(core.getNextAlarmAt() !== null, 'alarm armed for the retry');

    await core.tick(Date.now() + 1000); // still inside the backoff
    assert.equal(attempts, 1);
    await core.tick(Date.now() + 6000);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(attempts, 2);
    assert.notEqual(m.eloApplied, true);
    await core.tick(Date.now() + 20_000);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(attempts, 3);
    assert.equal(m.eloApplied, true, 'success finally marks it applied');
    await core.tick(Date.now() + 60_000);
    assert.equal(attempts, 3, 'no further retries once applied');
  } finally {
    console.error = origErr;
    core.closeAll();
  }

  // Permanent failure gives up after the cap instead of hammering the Hub forever
  let n = 0;
  const core2 = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    applyElo: async () => {
      n += 1;
      throw new Error('down');
    },
  });
  await core2.ready;
  console.error = () => {};
  try {
    await playToGameOver(core2, 'ELO-X', ['h1', 'h2', 'h3', 'h4']);
    for (let i = 1; i <= 12; i++) {
      await core2.tick(Date.now() + i * 100_000);
      await new Promise((r) => setTimeout(r, 2));
    }
    assert.equal(n, 5);
  } finally {
    console.error = origErr;
    core2.closeAll();
  }
});

const settle = () => new Promise((r) => setTimeout(r, 5));
const FOUR = ['h1', 'h2', 'h3', 'h4'];
async function quietly(run: () => Promise<void>) {
  const origErr = console.error;
  console.error = () => {};
  try {
    await run();
  } finally {
    console.error = origErr;
  }
}

test('ELO: a rematch before the retry still writes the old match, and nothing stays due', () =>
  quietly(async () => {
    const calls: Array<{ key: string; ids: string[]; rounds: number[] }> = [];
    let fail = 1;
    let saved = '';
    const opts = {
      store: new MemoryStateStore(),
      disableRateLimits: true,
      noSnapshotTimer: true,
      saveSnapshot: (p: unknown) => void (saved = JSON.stringify(p)),
      applyElo: async (_c: string, key: string, entries: Array<{ userId: string }>, records?: Array<{ rounds: number }>) => {
        calls.push({ key, ids: entries.map((e) => e.userId), rounds: (records ?? []).map((r) => r.rounds) });
        if (fail-- > 0) throw new Error('hub down');
      },
    };
    const core = createRealtimeCore(opts);
    await core.ready;
    await playToGameOver(core, 'ELO-AGAIN', FOUR);
    await settle();
    assert.equal(core.roomManager.restartMatch('ELO-AGAIN', 'h1').ok, true);
    await core.tick(Date.now() + 1000);
    assert.equal(calls.length, 1, 'still inside the backoff');
    assert.ok(core.getNextAlarmAt(Date.now() + 1000)! > Date.now() + 1000);
    await core.flushSnapshotsNow();
    core.closeAll();

    // The object is reloaded from storage before the retry is due.
    const woke = createRealtimeCore({ ...opts, initialSnapshot: JSON.parse(saved), preservePhaseClocks: true });
    await woke.ready;
    await woke.tick(Date.now() + 6000);
    await settle();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], calls[0], 'the same match, with its own data');
    assert.equal(woke.roomManager.getMatchState('ELO-AGAIN')!.owedRatings?.length, 0);
    assert.notEqual(woke.roomManager.getMatchState('ELO-AGAIN')!.eloApplied, true, 'the new match is untouched');
    await woke.tick(Date.now() + 100_000);
    assert.equal(calls.length, 2);
    woke.closeAll();
  }));

test('ELO: a write given up or still in flight never leaves the alarm in the past', () =>
  quietly(async () => {
    let n = 0;
    let hang = false;
    let saved = '';
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      noSnapshotTimer: true,
      saveSnapshot: (p) => void (saved = JSON.stringify(p)),
      applyElo: () => {
        n += 1;
        return hang ? new Promise<void>(() => {}) : Promise.reject(new Error('down'));
      },
    });
    await core.ready;
    await playToGameOver(core, 'ELO-GIVE', FOUR);
    await settle();
    assert.equal(core.roomManager.restartMatch('ELO-GIVE', 'h1').ok, true);
    await core.flushSnapshotsNow(true);
    for (let i = 1; n < 5 && i <= 8; i++) {
      await core.tick(Date.now() + i * 100_000);
      // What the Durable Object writes after an alarm: the try is counted there before its answer is known.
      await core.flushSnapshotsNow(true);
      const room = JSON.parse(saved).onlineRooms.find((r: { room: { code: string } }) => r.room.code === 'ELO-GIVE');
      if (n < 5) assert.equal(room.matchState.owedRatings[0].attempts, n);
      await settle();
    }
    assert.equal(n, 5);
    assert.deepEqual(core.roomManager.getMatchState('ELO-GIVE')!.owedRatings, [], 'dropped with the fifth failure, no sixth wake');

    hang = true;
    await playToGameOver(core, 'ELO-HANG', ['k1', 'k2', 'k3', 'k4']);
    const later = Date.now() + 3_600_000;
    assert.equal(n, 6);
    const owed = core.roomManager.getMatchState('ELO-HANG')!.owedRatings!;
    assert.equal(owed.length, 1);
    owed[0].nextAt = 0;
    assert.ok(core.getNextAlarmAt(later)! !== 0, 'a write in flight asks for a later look');
    core.closeAll();
  }));

test('ELO: each try is saved, and a match the HTTP path wrote meanwhile is not written again', () =>
  quietly(async () => {
    let n = 0;
    let saved = '';
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      noSnapshotTimer: true,
      saveSnapshot: (p) => void (saved = JSON.stringify(p)),
      applyElo: async () => {
        n += 1;
        throw new Error('down');
      },
    });
    await core.ready;
    const m = await playToGameOver(core, 'ELO-HTTP', FOUR);
    await settle();
    await core.flushSnapshotsNow(true);
    // A retry changes nothing else in the room, so it has to ask for the save itself, as the alarm handler flushes.
    await core.tick(Date.now() + 6000);
    await core.flushSnapshotsNow(true);
    await settle();
    assert.equal(JSON.parse(saved).onlineRooms[0].matchState.owedRatings[0].attempts, 2);
    m.eloApplied = true;
    await core.tick(Date.now() + 100_000);
    assert.equal(n, 2);
    assert.deepEqual(m.owedRatings, []);
    core.closeAll();
  }));

/** Version 12's "play again": the table is a lobby while the old match is still held, until the host starts. */
async function lobbyAfterFailedWrite(code: string, fails: number) {
  const calls: Array<{ key: string; ids: string[] }> = [];
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    noSnapshotTimer: true,
    applyElo: async (_c, key, entries) => {
      calls.push({ key, ids: entries.map((e) => e.userId) });
      if (fails-- > 0) throw new Error('hub down');
    },
  });
  await core.ready;
  const old = await playToGameOver(core, code, FOUR);
  await settle();
  const room = () => core.roomManager.getRoom(code)!;
  assert.equal(room().status, 'waiting');
  for (const id of FOUR) assert.equal(core.roomManager.backToRoom(code, id).ok, true);
  assert.equal(core.roomManager.getMatchState(code), old, 'the finished match is still there');
  assert.equal(old.owedRatings?.length, 1);
  return { core, calls, old, room };
}

test('ELO: the whole table back in the lobby and nobody starts: the retry still writes the match, once', () =>
  quietly(async () => {
    const { core, calls, old } = await lobbyAfterFailedWrite('ELO-LOBBY', 1);
    await core.tick(Date.now() + 6000);
    await settle();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], calls[0]);
    assert.equal(old.eloApplied, true);
    assert.deepEqual(old.owedRatings, []);
    await core.tick(Date.now() + 100_000);
    assert.equal(calls.length, 2);
    core.closeAll();
  }));

test('ELO: the host starts again from the lobby before the retry: the old match is written once, the new one untouched', () =>
  quietly(async () => {
    const { core, calls, old } = await lobbyAfterFailedWrite('ELO-NEXT', 1);
    assert.equal(startPast(core.roomManager, 'ELO-NEXT', 'h1').ok, true);
    const next = core.roomManager.getMatchState('ELO-NEXT')!;
    assert.notEqual(next, old);
    assert.equal(next.owedRatings?.length, 1, 'the debt moved with the room');
    await core.tick(Date.now() + 6000);
    await settle();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], calls[0]);
    assert.deepEqual(next.owedRatings, []);
    assert.notEqual(next.eloApplied, true);
    assert.notEqual(next.phase, 'game_over');
    await core.tick(Date.now() + 100_000);
    await settle();
    assert.equal(calls.filter((c) => c.key === calls[0].key).length, 2);
    core.closeAll();
  }));

test('ELO: a write that fails for ever from the lobby is given up, and no alarm of it is left', () =>
  quietly(async () => {
    const { core, calls, old } = await lobbyAfterFailedWrite('ELO-EVER', Infinity);
    for (let i = 1; old.owedRatings!.length && i <= 8; i++) {
      await core.tick(Date.now() + i * 100_000);
      await settle();
    }
    assert.equal(calls.length, 5);
    assert.deepEqual(old.owedRatings, []);
    await core.flushSnapshotsNow(true);
    const later = Date.now() + 1_000_000;
    assert.equal(core.getNextAlarmAt(later), core.roomManager.getNextTickAt(later), "only the room's own clock is left");
    await core.tick(later);
    assert.equal(calls.length, 5);
    core.closeAll();
  }));

test('Presence: broadcasts carry no record at all', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const watcher = makeMockSocket();
  core.onConnection(watcher.sock, '4.4.4.1');
  const m = makeMockSocket();
  const h = core.onConnection(m.sock, '4.4.4.2');
  await h.onMessage(JSON.stringify({ type: 'room:join', code: 'PRIV1', user: { id: 'g_priv', name: 'Priv' } }));
  core.roomManager.fillBots('PRIV1', 'g_priv');
  startPast(core.roomManager, 'PRIV1', 'g_priv'); // running match = not a public lobby anymore
  watcher.sent.length = 0;
  await h.onMessage(
    JSON.stringify({ type: 'presence:identify', user: { userId: 'g_priv', username: 'secret_login', displayName: 'Priv', avatar: '🐺', status: 'in_match', roomCode: 'PRIV1' } })
  );
  const pushed = watcher.sent.filter((x) => x.type === 'presence:update');
  assert.ok(pushed.length >= 1);
  for (const p of pushed) assert.deepEqual(p, { type: 'presence:update' });
  core.closeAll();
});

test('Presence: guest usr_* identifies over WS without room:join, counts online, drops on close; acc_* without token is refused; hibernation rehydrate restores count', async () => {
  const count = async (c: ReturnType<typeof createRealtimeCore>) =>
    ((await (await c.apiRouter.handleRequest(new Request('http://x/api/social/overview?userId=usr_counter'))).json()) as { totalOnlineCount: number })
      .totalOnlineCount;
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const g = makeMockSocket();
  let att = null as import('./realtimeCore.ts').PersistedSocketAttachment | null;
  g.sock.onAttachmentChange = (a) => { att = a; };
  const h = core.onConnection(g.sock, '5.5.5.1');
  const ident = { type: 'presence:identify', user: { userId: 'usr_guest1', displayName: 'G', avatar: '🐺' } };
  await h.onMessage(JSON.stringify(ident));
  assert.equal(await count(core), 1);
  // Identical re-identify must not fan out another presence:update.
  const watcher = makeMockSocket();
  core.onConnection(watcher.sock, '5.5.5.9');
  await h.onMessage(JSON.stringify(ident));
  assert.equal(watcher.sent.filter((x) => x.type === 'presence:update').length, 0);
  // acc_* needs a valid token
  const a = makeMockSocket();
  const ha = core.onConnection(a.sock, '5.5.5.2');
  await ha.onMessage(JSON.stringify({ type: 'presence:identify', user: { userId: 'acc_fake', displayName: 'A', avatar: '🐺' } }));
  await ha.onMessage(JSON.stringify({ type: 'presence:identify', authToken: 'bad.token', user: { userId: 'acc_fake', displayName: 'A', avatar: '🐺' } }));
  assert.equal(await count(core), 1);
  // Hibernation: a fresh core rebuilt from the saved attachment keeps the guest counted
  const core2 = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core2.ready;
  core2.rehydrateSocket(makeMockSocket().sock, structuredClone(att!));
  assert.equal(await count(core2), 1);
  h.onClose?.();
  assert.equal(await count(core), 0);
  core.closeAll();
  core2.closeAll();
});

test('C1: a second tab of the same guest takes the room; the old tab gets room:superseded and a tab without the secret is refused', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const user = { id: 'usr_twin', name: 'Twin' };
  const tab1 = makeMockSocket();
  const h1 = core.onConnection(tab1.sock, '127.0.0.1');
  h1.onMessage(JSON.stringify({ type: 'room:join', code: 'TWIN1', user, villageSize: 6 }));
  const joined = await waitForMessage(tab1.sent, (m) => m.type === 'room:joined');
  const secret = joined.playerSecret as string;

  // A stranger who only knows the id (no secret) must not push the real tab out.
  const intruder = makeMockSocket();
  const hi = core.onConnection(intruder.sock, '127.0.0.2');
  hi.onMessage(JSON.stringify({ type: 'room:join', code: 'TWIN1', user }));
  await waitForMessage(intruder.sent, (m) => m.type === 'error');
  assert.equal(tab1.sent.some((m) => m.type === 'room:superseded'), false);

  // Same user, valid secret (second tab): newest wins.
  const tab2 = makeMockSocket();
  const h2 = core.onConnection(tab2.sock, '127.0.0.1');
  h2.onMessage(JSON.stringify({ type: 'room:join', code: 'TWIN1', user, playerSecret: secret }));
  await waitForMessage(tab2.sent, (m) => m.type === 'room:joined');
  const sup = await waitForMessage(tab1.sent, (m) => m.type === 'room:superseded');
  assert.equal(sup.code, 'TWIN1');
  core.closeAll();
});

test('Deleted acc_* account session token is rejected on WS room:join and HTTP /api/rooms/:code/join', async () => {
  const { signSessionToken } = await import('./auth.ts');
  let deleted = false;
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    disableRateLimits: true,
    sessionSecretProvider: async () => 'test-secret-0123456789abcdef',
    verifyAccountExists: async (userId) => !deleted && userId === 'acc_deleted_1',
  });
  await core.ready;

  const token = signSessionToken(
    { userId: 'acc_deleted_1', username: 'deleted_user' },
    'test-secret-0123456789abcdef'
  );

  // While account exists, WS room:join succeeds
  const sock1 = makeMockSocket();
  const h1 = core.onConnection(sock1.sock, '127.0.0.1');
  h1.onMessage(
    JSON.stringify({
      type: 'room:join',
      code: 'DEL-1',
      user: { id: 'acc_deleted_1', name: 'Deleted', avatar: '🐺', elo: 1500 },
      authToken: token,
      villageSize: 4,
    })
  );
  await waitForMessage(sock1.sent, (m) => m.type === 'room:joined');

  // After /admin deletes the account, both WS room:join and HTTP join reject the token
  deleted = true;
  const sock2 = makeMockSocket();
  const h2 = core.onConnection(sock2.sock, '127.0.0.2');
  h2.onMessage(
    JSON.stringify({
      type: 'room:join',
      code: 'DEL-2',
      user: { id: 'acc_deleted_1', name: 'Deleted', avatar: '🐺', elo: 1500 },
      authToken: token,
      villageSize: 4,
    })
  );
  const wsErr = await waitForMessage(sock2.sent, (m) => m.type === 'error');
  assert.equal(wsErr.code, 'ACCOUNT_NOT_FOUND');

  const httpRes = await core.apiRouter.handleRequest(
    new Request('http://localhost/api/rooms/DEL-2/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({
        user: { id: 'acc_deleted_1', name: 'Deleted', avatar: '🐺', elo: 1500 },
        authToken: token,
      }),
    }),
    { clientIp: '127.0.0.2' }
  );
  assert.equal(httpRes.status, 401);
  core.closeAll();
});

test('WS: a refused chat names its message, and a kicked player cannot rejoin by reloading', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore() });
  await core.ready;
  const mk = async (id: string, extra: Record<string, unknown> = {}) => {
    const m = makeMockSocket();
    const h = core.onConnection(m.sock, `3.3.3.${id.length}`);
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'BACK1', user: { id, name: id }, ...extra }));
    return { ...m, h };
  };
  const host = await mk('host');
  const guest = await mk('guest');
  const secret = guest.sent.find((m) => m.type === 'room:joined')!.playerSecret;

  for (let i = 0; i < 16; i++) {
    await guest.h.onMessage(JSON.stringify({ type: 'room:chat', code: 'BACK1', message: { id: 'c' + i, text: 'hi' } }));
  }
  assert.equal(guest.sent.find((m) => m.code === 'RATE_LIMITED')?.chatId, 'c15');

  // Reload: same seat, still the host.
  host.h.onClose();
  const hostSecret = host.sent.find((m) => m.type === 'room:joined')!.playerSecret;
  const back = await mk('host', { isReconnect: true, createIfMissing: false, playerSecret: hostSecret });
  const state = await waitForMessage(back.sent, (m) => m.type === 'room:state');
  assert.equal((state.room as { hostId: string }).hostId, 'host');

  await back.h.onMessage(JSON.stringify({ type: 'room:kick', code: 'BACK1', targetId: 'guest' }));
  const kicked = await mk('guest', { isReconnect: true, createIfMissing: false, playerSecret: secret });
  assert.ok(kicked.sent.some((m) => m.type === 'room:kicked'));
  assert.ok(!kicked.sent.some((m) => m.type === 'room:joined'), 'a reload must not undo the kick');

  const gone = await mk('late', { isReconnect: true, createIfMissing: false, code: 'NOPE1' });
  assert.ok(gone.sent.some((m) => m.type === 'room:closed'));
  core.closeAll();
});

test('a phone the moderator takes off is told at once, or on reconnect, with its own seat number only', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const post = async (path: string, body: object, headers: Record<string, string> = {}) => {
    const res = await core.apiRouter.handleRequest(
      new Request(`http://localhost/api/gm-rooms/GMOFF/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    );
    return (await res.json()) as { hostSecret: string; playerToken: string };
  };
  const seats = ['a', 'b', 'c', 'd'].map((n, i) => ({ id: `p_${i + 1}`, name: n, roleId: 'villager', roleSource: 'auto_dealt' }));
  const { hostSecret } = await post('sync', { hostId: 'h', status: 'setup', seats });
  const { playerToken } = await post('join', { user: { id: 'u1', name: 'a' }, seatId: 'p_1' });
  const subscribe = JSON.stringify({ type: 'gm:subscribe_player', code: 'GMOFF', userId: 'u1', playerToken });
  const connect = () => {
    const s = makeMockSocket();
    core.onConnection(s.sock, '127.0.0.1').onMessage(subscribe);
    return s;
  };
  const live = connect();
  await waitForMessage(live.sent, (m) => m.type === 'gm:player_state');

  await post('sync', { hostId: 'h', seats: seats.map((s) => (s.id === 'p_1' ? { ...s, releaseClaim: true } : s)) }, { 'x-gm-host-secret': hostSecret });

  const told = { type: 'gm:player_removed', code: 'GMOFF', seat: 1 };
  assert.deepEqual(await waitForMessage(live.sent, (m) => m.type === 'gm:player_removed'), told);
  assert.deepEqual(await waitForMessage(connect().sent, (m) => m.type === 'gm:player_removed'), told);
  core.closeAll();
});

test('a wolf on the HTTP fallback and one on the socket see each other\'s pick, and nobody else is told', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const clients = ['w1', 'w2', 'v1', 'v2', 'v3', 'v4'].map((id) => {
    const m = makeMockSocket();
    return { id, ...m, h: core.onConnection(m.sock, '127.0.0.1') };
  });
  const secrets: string[] = [];
  for (const c of clients) {
    c.h.onMessage(JSON.stringify({ type: 'room:join', code: 'HWOLF', user: { id: c.id, name: c.id }, villageSize: 6 }));
    secrets.push(String((await waitForMessage(c.sent, (m) => m.type === 'room:joined')).playerSecret));
  }
  const customRoles = Object.fromEntries(clients.map((c) => [c.id, c.id.startsWith('w') ? 'werewolf' as const : 'villager' as const]));
  assert.equal(startPast(core.roomManager, 'HWOLF', 'w1', { customRoles }).ok, true);
  const http = async (path: string, body?: object) =>
    (await core.apiRouter.handleRequest(new Request(`http://localhost/api/rooms/HWOLF/${path}`, {
      headers: { 'content-type': 'application/json', 'x-room-player-secret': secrets[1] },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    }))).json() as Promise<any>;
  const version = core.roomManager.getRoom('HWOLF')!.version!;
  for (const c of clients) c.sent.length = 0;

  assert.equal((await http('action', { userId: 'w2', action: 'night_action', actionType: 'wolf_bite', targetId: 'v1' })).ok, true);
  const pushed = clients[0].sent.filter((m) => m.type === 'room:match_state') as any[];
  assert.equal(pushed.at(-1)?.view.wolfPackPicks?.w2?.primary, 'v1', 'the socket wolf is not told');
  for (const c of clients.slice(2)) assert.deepEqual(c.sent, [], `${c.id} must hear nothing`);

  clients[0].h.onMessage(JSON.stringify({ type: 'room:night_action', code: 'HWOLF', action: { actionType: 'wolf_bite', targetId: 'v2' } }));
  await new Promise((r) => setTimeout(r, 20));
  const poll = await http(`state?userId=w2&sinceVersion=${version}&since=${Date.now()}`);
  assert.equal(poll.matchView?.wolfPackPicks?.w1?.primary, 'v2', 'the HTTP wolf keeps being told nothing changed');
  core.closeAll();
});

test('a socket replaced by the same player\'s reconnect forgets the seat in what survives hibernation', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const old = makeMockSocket();
  let kept: { userId?: string | null; roomCode?: string | null } = {};
  old.sock.onAttachmentChange = (att) => (kept = att);
  const join = (playerSecret?: string) => JSON.stringify({ type: 'room:join', code: 'ZOMB', user: { id: 'z1', name: 'z1' }, playerSecret });
  core.onConnection(old.sock, '127.0.0.1').onMessage(join());
  const secret = String((await waitForMessage(old.sent, (m) => m.type === 'room:joined')).playerSecret);
  assert.equal(kept.userId, 'z1');
  // the link died without a close: the same player comes back on a new socket
  const next = makeMockSocket();
  core.onConnection(next.sock, '127.0.0.1').onMessage(join(secret));
  await waitForMessage(next.sent, (m) => m.type === 'room:joined');
  assert.deepEqual([kept.userId, kept.roomCode], [null, null]);
  core.closeAll();
});

/** A running 4-seat match: three seats on mock sockets, and HTTP calls made with the first one's seat. */
async function httpBesideSockets(code: string, ids: string[], opts: Partial<Parameters<typeof createRealtimeCore>[0]> = {}) {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, ...opts });
  await core.ready;
  const clients = ids.map((id) => {
    const m = makeMockSocket();
    return { id, ...m, h: core.onConnection(m.sock, '127.0.0.1') };
  });
  const secrets: string[] = [];
  for (const c of clients) {
    c.h.onMessage(JSON.stringify({ type: 'room:join', code, user: { id: c.id, name: c.id }, villageSize: 4 }));
    secrets.push(String((await waitForMessage(c.sent, (m) => m.type === 'room:joined')).playerSecret));
  }
  const call = async (path: string, body?: object, headers: Record<string, string> = {}) =>
    core.apiRouter.handleRequest(new Request(`http://localhost/api/${path}`, {
      headers: { 'content-type': 'application/json', 'x-room-player-secret': secrets[0], ...headers },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    }));
  return { core, clients, call };
}

test('an HTTP chat that lands as the phase runs out tells the sockets the phase moved', async () => {
  const { core, clients, call } = await httpBesideSockets('HPHASE', ['p1', 'p2', 'p3', 'p4']);
  assert.equal(startPast(core.roomManager, 'HPHASE', 'p1').ok, true);
  const match = core.roomManager.getMatchState('HPHASE')!;
  for (let i = 0; i < 40 && match.phase === 'night'; i++) {
    match.phaseEndsAt = Date.now() - 1;
    await core.tick(Date.now());
  }
  assert.equal(match.phase, 'day_discussion');
  match.phaseEndsAt = Date.now() - 1;
  for (const c of clients) c.sent.length = 0;
  const alive = match.players.find((p) => p.id === 'p1')!.isAlive;
  await call('rooms/HPHASE/action', { userId: 'p1', action: 'chat', message: { id: 'h1', text: 'hi', isGhost: !alive } });
  assert.notEqual(match.phase, 'day_discussion', 'the request did not move the phase');
  assert.ok(clients[1].sent.some((m: any) => m.type === 'room:match_state' && m.view.phase === match.phase), 'sockets left in the old phase');
  core.closeAll();
});

test('a host on the HTTP fallback who is doing things is not taken for idle', async () => {
  const { core, call } = await httpBesideSockets('HHOST', ['h1', 'h2']);
  (core.roomManager as any).rooms.get('HHOST').hostLastActiveAt = 1; // long idle, then they do something
  await call('rooms/HHOST/action', { userId: 'h1', action: 'chat', message: { id: 'x1', text: 'hi' } });
  assert.equal(core.roomManager.getRoom('HHOST')!.hostId, 'h1');
  core.closeAll();
});

test('proving a guest seat in the middle of the night sends the others nothing', async () => {
  let saves = 0;
  const { core, clients, call } = await httpBesideSockets('HPROVE', ['usr_pv1', 'usr_pv2', 'usr_pv3', 'usr_pv4'], { onScheduleAlarm: () => saves++ });
  assert.equal(startPast(core.roomManager, 'HPROVE', 'usr_pv1').ok, true);
  const handed = await call('social/overview?userId=usr_pv1');
  const cookie = String(handed.headers.get('set-cookie')).split(';')[0];
  for (const c of clients) c.sent.length = 0;
  saves = 0;
  const res = (await (await call('rooms/HPROVE/action', { userId: 'usr_pv1', action: 'prove' }, { cookie })).json()) as { proven: boolean };
  assert.equal(res.proven, true);
  for (const c of clients) assert.deepEqual(c.sent, [], `${c.id} heard somebody come back`);
  assert.ok(saves > 0, 'the proof is forgotten when the room sleeps');
  core.closeAll();
});

test('an HTTP join sent before the seated socket was opened leaves that socket, and the seat on it', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const user = { id: 'usr_late', name: 'Late' };
  const phone = makeMockSocket();
  core.onConnection(phone.sock, '127.0.0.1').onMessage(JSON.stringify({ type: 'room:join', code: 'LATE1', user, villageSize: 6, tab: 'page', sock: 2 }));
  const secret = (await waitForMessage(phone.sent, (m) => m.type === 'room:joined')).playerSecret as string;

  // The request left while the page's earlier socket was its last; it arrives after socket 2 has sat down.
  const res = await core.apiRouter.handleRequest(new Request('http://localhost/api/rooms/LATE1/join', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user, playerSecret: secret, tab: 'page', sock: 1 }),
  }));
  assert.equal(res.status, 200);

  const other = makeMockSocket();
  core.onConnection(other.sock, '127.0.0.2').onMessage(JSON.stringify({ type: 'room:join', code: 'LATE1', user: { id: 'usr_two', name: 'Two' } }));
  await waitForMessage(phone.sent, (m) => m.type === 'room:state' && JSON.stringify(m).includes('usr_two'));
  assert.equal(phone.sent.some((m) => m.type === 'room:superseded'), false);
  // And the seat is the socket's again: nothing waits for polls that will never come.
  core.roomManager.tickRoom('LATE1', Date.now() + 100_000);
  assert.equal(core.roomManager.getRoom('LATE1')!.participants.find((p) => p.id === user.id)!.connected, true, 'a seated socket counted out for not polling');
  core.closeAll();
});

test('a chat line from a socket with no seat is refused by name, so the page can mark it unsent', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const s = makeMockSocket();
  await core.onConnection(s.sock, '127.0.0.1').onMessage(JSON.stringify({ type: 'room:chat', code: 'NOSEAT', message: { id: 'line7', text: 'hi' } }));
  const err = (s.sent as any[]).find((m) => m.type === 'error');
  assert.equal(err?.chatId, 'line7');
  core.closeAll();
});

test('a tap the server refuses after "Done" gets that socket, and only it, the state the server holds', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const clients = ['w1', 'w2', 'v1', 'v2', 'v3', 'v4'].map((id) => {
    const m = makeMockSocket();
    return { id, ...m, h: core.onConnection(m.sock, '127.0.0.1') };
  });
  for (const c of clients) {
    c.h.onMessage(JSON.stringify({ type: 'room:join', code: 'HDONE', user: { id: c.id, name: c.id }, villageSize: 6 }));
    await waitForMessage(c.sent, (m) => m.type === 'room:joined');
  }
  const customRoles = Object.fromEntries(clients.map((c) => [c.id, c.id.startsWith('w') ? 'werewolf' as const : 'villager' as const]));
  assert.equal(startPast(core.roomManager, 'HDONE', 'w1', { customRoles }).ok, true);
  const wolf = clients[0];
  const send = async (payload: object) => {
    await wolf.h.onMessage(JSON.stringify({ code: 'HDONE', ...payload }));
  };
  await send({ type: 'room:night_action', action: { actionType: 'wolf_bite', targetId: 'v1' } });
  await send({ type: 'room:night_action', action: { actionType: 'confirm_done' } });
  for (const c of clients) c.sent.length = 0;

  await send({ type: 'room:night_action', action: { actionType: 'wolf_bite', targetId: 'v2' } });
  const got = wolf.sent as any[];
  assert.deepEqual(got.map((m) => m.type), ['error', 'room:match_state'], 'the screen keeps the person the server refused');
  assert.equal(got[1].view.wolfPackPicks?.w1?.primary, 'v1');
  for (const c of clients.slice(1)) assert.deepEqual(c.sent, [], `${c.id} must hear nothing`);

  // the other refused presses answer the same way
  for (const press of [{ type: 'room:vote', targetId: 'v1' }, { type: 'room:day_ready', ready: true }]) {
    wolf.sent.length = 0;
    await send(press);
    assert.deepEqual((wolf.sent as any[]).map((m) => m.type), ['error', 'room:match_state'], press.type);
    for (const c of clients.slice(1)) assert.deepEqual(c.sent, [], `${c.id} must hear nothing of ${press.type}`);
  }
  core.closeAll();
});

test('a Wolf whose sockets are taken off the room for HTTP leaves the pack link list too', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const clients = ['w1', 'w2'].map((id) => {
    const m = makeMockSocket();
    return { id, ...m, h: core.onConnection(m.sock, '127.0.0.1') };
  });
  const secrets: string[] = [];
  for (const c of clients) {
    c.h.onMessage(JSON.stringify({ type: 'room:join', code: 'PACK1', user: { id: c.id, name: c.id }, villageSize: 8, tab: c.id, sock: 1 }));
    secrets.push((await waitForMessage(c.sent, (m) => m.type === 'room:joined')).playerSecret as string);
  }
  clients[0].h.onMessage(JSON.stringify({ type: 'room:fill_bots', code: 'PACK1' }));
  await new Promise((r) => setTimeout(r, 20));
  const customRoles = Object.fromEntries(
    core.roomManager.getRoom('PACK1')!.participants.map((p) => [p.id, p.id.startsWith('w') ? 'werewolf' : 'villager'])
  ) as Record<string, 'werewolf' | 'villager'>;
  assert.equal(startPast(core.roomManager, 'PACK1', 'w1', { customRoles }).ok, true);
  // Only the pack's own link, as a page has it at night.
  for (const c of clients) c.h.onMessage(JSON.stringify({ type: 'room:voice_side_join', code: 'PACK1' }));
  const listed = () => (clients[1].sent.filter((m) => m.type === 'room:voice_peers' && m.channel === 'wolf').at(-1)?.peers as Array<{ userId: string }> | undefined)?.map((p) => p.userId);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(listed(), ['w1', 'w2']);

  const res = await core.apiRouter.handleRequest(new Request('http://localhost/api/rooms/PACK1/join', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: { id: 'w1', name: 'w1' }, playerSecret: secrets[0], tab: 'w1', sock: 1 }),
  }));
  assert.equal(res.status, 200);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(listed(), ['w2'], 'the packmate still sees the Wolf who left on the link');
  core.closeAll();
});

test('a lone host back over HTTP to a room that was swept is told it closed, not given a new one', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const res = await core.apiRouter.handleRequest(new Request('http://localhost/api/rooms/SWEPT/join', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-room-player-secret': 'old' },
    body: JSON.stringify({ code: 'SWEPT', user: { id: 'u1', name: 'A' }, createIfMissing: false, isReconnect: true }),
  }));
  const body = (await res.json()) as { roomClosed?: boolean };
  assert.equal(body.roomClosed, true);
  core.closeAll();
});
