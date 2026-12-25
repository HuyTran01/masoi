import test from 'node:test';
import assert from 'node:assert/strict';

// Counts event-loop turns, not wall time: the fakes chain 0ms timers, which a fixed sleep can outrun on a loaded machine.
const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};

type Track = { kind: string; id: string; readyState: string; muted: boolean; enabled: boolean };
const mkTrack = (id: string, over: Partial<Track> = {}): Track => ({
  kind: 'audio',
  id,
  readyState: 'live',
  muted: false,
  enabled: true,
  ...over,
});

/** Minimal browser stand-ins; returns handles to drive the server side of the SFU websocket. */
let shared: Awaited<ReturnType<typeof buildHarness>> | null = null;
// realtimeClient is a module singleton (one WebSocket): build the fakes once and reset state between tests.
async function harness() {
  shared ??= await buildHarness();
  shared.reset();
  return shared;
}
test.after(() => shared?.restoreGlobals());

async function buildHarness() {
  const prev = {
    WebSocket: (globalThis as Record<string, unknown>).WebSocket,
    RTCPeerConnection: (globalThis as Record<string, unknown>).RTCPeerConnection,
    MediaStream: (globalThis as Record<string, unknown>).MediaStream,
    document: (globalThis as Record<string, unknown>).document,
    window: (globalThis as Record<string, unknown>).window,
  };
  const sockets: FakeWS[] = [];
  const pcs: FakePC[] = [];
  const audios: Array<{ playCalls: number; blockPlay: boolean; paused: boolean; srcObject: unknown; muted: boolean; volume: number; playsInline?: boolean }> = [];
  const listeners = new Map<string, Set<() => void>>();
  const timers = new Map<number, () => void>();
  let tid = 1;
  let blockPlay = false;
  // Order in which setLocalDescription/setRemoteDescription were entered/left: proves SDP ops never overlap.
  const sdpLog: string[] = [];

  class FakeWS {
    static OPEN = 1;
    readyState = 0;
    sent: string[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_u: string) {
      sockets.push(this);
    }
    send(m: string) {
      this.sent.push(m);
    }
    close() {
      this.readyState = 3;
    }
  }
  class FakeStream {
    constructor(public tracks: Track[]) {}
    getTracks() {
      return this.tracks;
    }
    getAudioTracks() {
      return this.tracks;
    }
  }
  class FakePC {
    iceGatheringState = 'complete';
    signalingState = 'stable';
    connectionState = 'new';
    localDescription: RTCSessionDescriptionInit | null = null;
    ontrack: ((e: unknown) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    closed = false;
    rolledBack = 0;
    remoteTracksToFire: Array<{ mid: string; track: Track }> = [];
    sdpDelayMs = 0;
    constructor() {
      pcs.push(this);
    }
    addTransceiver(track: Track) {
      const sender = {
        track: track as Track | null,
        async replaceTrack(t: Track | null) {
          sender.track = t;
        },
      };
      return { mid: '1', sender };
    }
    addEventListener() {}
    removeEventListener() {}
    async createOffer() {
      return { type: 'offer' as const, sdp: 'v=0\r\na=mid:1\r\n' };
    }
    async createAnswer() {
      return { type: 'answer' as const, sdp: 'v=0\r\n' };
    }
    async setLocalDescription(d: RTCSessionDescriptionInit) {
      sdpLog.push(`local-start:${d.type}`);
      await new Promise((r) => setTimeout(r, this.sdpDelayMs));
      if (d.type === 'rollback') {
        this.rolledBack++;
        this.signalingState = 'stable';
      } else {
        this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
        this.localDescription = d;
      }
      sdpLog.push(`local-end:${d.type}`);
    }
    async setRemoteDescription(d: RTCSessionDescriptionInit) {
      sdpLog.push(`remote-start:${d.type}`);
      await new Promise((r) => setTimeout(r, this.sdpDelayMs));
      this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
      if (d.type === 'offer') {
        for (const t of this.remoteTracksToFire.splice(0)) {
          this.ontrack?.({ track: t.track, transceiver: { mid: t.mid }, streams: [] });
        }
      }
      sdpLog.push(`remote-end:${d.type}`);
    }
    close() {
      this.closed = true;
    }
  }
  const mkAudio = () => {
    const el = {
      autoplay: false,
      style: { display: '' },
      srcObject: null as unknown,
      paused: false,
      muted: false,
      volume: 0,
      playsInline: undefined as boolean | undefined,
      playCalls: 0,
      blockPlay: false,
      setAttribute() {},
      play() {
        el.playCalls++;
        if (blockPlay) return Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
        el.paused = false;
        return Promise.resolve();
      },
      pause() {
        el.paused = true;
      },
      remove() {},
    };
    audios.push(el);
    return el;
  };
  Object.assign(globalThis, {
    WebSocket: FakeWS,
    RTCPeerConnection: FakePC,
    MediaStream: FakeStream,
    document: { hidden: false, addEventListener() {}, body: { appendChild() {} }, createElement: mkAudio },
    window: {
      location: { protocol: 'http:', host: 'localhost' },
      setInterval: () => tid++,
      clearInterval() {},
      setTimeout: (fn: () => void) => {
        const id = tid++;
        timers.set(id, fn);
        return id;
      },
      clearTimeout: (id: number) => timers.delete(id),
      addEventListener: (e: string, fn: () => void) => {
        if (!listeners.has(e)) listeners.set(e, new Set());
        listeners.get(e)!.add(fn);
      },
      removeEventListener: (e: string, fn: () => void) => listeners.get(e)?.delete(fn),
    },
  });
  const { realtimeClient } = await import('./realtimeClient');
  const { SfuVoice } = await import('./sfuVoice');
  const keepAlive = realtimeClient.subscribe(() => {});
  const ws = sockets[sockets.length - 1];
  ws.readyState = 1;
  ws.onopen?.();

  const sentOps = () => ws.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'room:sfu');
  const reply = (reqId: string, extra: Record<string, unknown> = {}) =>
    ws.onmessage?.({ data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId, ok: true, ...extra }) });
  const fail = (reqId: string, error: string) =>
    ws.onmessage?.({ data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId, ok: false, error }) });
  const peers = (list: Array<Record<string, unknown>>) =>
    ws.onmessage?.({ data: JSON.stringify({ type: 'room:voice_peers', code: 'RM01', channel: 'living', peers: list }) });
  const lastOp = (op: string) => sentOps().filter((m) => m.op === op).at(-1);

  const startListener = async (stream: FakeStream | null = null) => {
    const sfu = new SfuVoice({
      roomCode: 'RM01',
      localUserId: 'me',
      channel: 'living',
      initialIceServers: [{ urls: 'stun:x' }],
    });
    const p = sfu.start(stream as unknown as MediaStream);
    await flush();
    reply(lastOp('session').reqId);
    await p;
    await flush();
    return sfu;
  };
  const reset = () => {
    ws.sent.length = 0;
    pcs.length = 0;
    audios.length = 0;
    sdpLog.length = 0;
    timers.clear();
    listeners.clear();
    blockPlay = false;
  };
  const cleanup = () => {};
  const restoreGlobals = () => {
    keepAlive();
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  };
  return {
    ws, pcs, audios, timers, listeners, sdpLog, FakeStream, sentOps, reply, fail, peers, lastOp, startListener, cleanup, reset, restoreGlobals,
    setBlockPlay: (b: boolean) => {
      blockPlay = b;
    },
    fireTimers: () => {
      const fns = [...timers.values()];
      timers.clear();
      fns.forEach((f) => f());
    },
  };
}
interface FakePC {
  connectionState: string;
  onconnectionstatechange: (() => void) | null;
  rolledBack: number;
  closed: boolean;
  signalingState: string;
  sdpDelayMs: number;
  remoteTracksToFire: Array<{ mid: string; track: Track }>;
}
interface FakeWS {
  sent: string[];
}

test('isMicTrackUsable: only live, un-muted tracks may be reused after a soft-mute', async () => {
  const { isMicTrackUsable } = await import('./useOnlineVoice');
  assert.equal(isMicTrackUsable(mkTrack('a') as unknown as MediaStreamTrack), true);
  assert.equal(isMicTrackUsable(mkTrack('a', { readyState: 'ended' }) as unknown as MediaStreamTrack), false);
  assert.equal(isMicTrackUsable(mkTrack('a', { muted: true }) as unknown as MediaStreamTrack), false);
  assert.equal(isMicTrackUsable(null), false);
});

test('soft-mute reuse: unhealthy transport (failed pc / ended sent track) rebuilds and republishes instead of staying silent', async () => {
  const h = await harness();
  try {
    const track = mkTrack('mic1');
    const sfu = await h.startListener(new h.FakeStream([track]));
    // initial publish rode on the session offer
    assert.equal(h.pcs.length, 1);
    h.pcs[0].connectionState = 'connected';
    assert.equal(sfu.isHealthy(), true);

    // Browser killed the pc while we were soft-muted
    h.pcs[0].connectionState = 'failed';
    assert.equal(sfu.isHealthy(), false);
    const before = h.pcs.length;
    sfu.setStream(new h.FakeStream([mkTrack('mic2')]) as unknown as MediaStream);
    await flush();
    assert.equal(h.pcs.length, before + 1, 'fresh RTCPeerConnection built');
    assert.equal(h.pcs[0].closed, true);
    const sess = h.lastOp('session');
    assert.ok(sess.sdp, 'new session carries the live mic track');
    sfu.stop();
  } finally {
    h.cleanup();
  }
});

test('publish failure rolls back the pending offer and rebuilds (no half-open have-local-offer, no silent mic)', async () => {
  const h = await harness();
  try {
    const sfu = await h.startListener(null);
    const pc = h.pcs[0];
    sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
    await flush();
    const pub = h.lastOp('publish');
    assert.ok(pub);
    h.fail(pub.reqId, 'Không thể đăng ký track SFU.');
    await flush();
    assert.equal(pc.rolledBack, 1, 'pending local offer rolled back');
    assert.equal(h.pcs.length, 2, 'session rebuilt so the held mic is published again');
    sfu.stop();
  } finally {
    h.cleanup();
  }
});

test('publish and pull fired together never interleave SDP operations on the same pc', async () => {
  const h = await harness();
  try {
    const sfu = await h.startListener(null);
    const pc = h.pcs[0];
    pc.sdpDelayMs = 5;
    pc.remoteTracksToFire.push({ mid: 'mid_bob', track: mkTrack('trk_bob') });
    h.peers([{ userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'p1' }]);
    sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
    // Pump replies until both negotiations are done, then a little longer to catch a late overlapping op.
    const done = () => ['remote-end:offer', 'local-end:answer', 'local-end:offer', 'remote-end:answer'].every((e) => h.sdpLog.includes(e));
    for (let i = 0, after = 0; i < 2000 && after < 20; i++) {
      if (done()) after++;
      await new Promise((r) => setTimeout(r, 2));
      const ops = h.sentOps();
      const pull = ops.find((m) => m.op === 'pull');
      const pub = ops.find((m) => m.op === 'publish');
      if (pull && !(pull as { _a?: boolean })._a) {
        (pull as { _a?: boolean })._a = true;
        h.reply(pull.reqId, { requiresImmediateRenegotiation: true, sdp: { type: 'offer', sdp: 'v=0' }, tracks: [{ userId: 'bob', mid: 'mid_bob' }] });
      }
      const reneg = ops.find((m) => m.op === 'renegotiate');
      if (reneg && !(reneg as { _a?: boolean })._a) {
        (reneg as { _a?: boolean })._a = true;
        h.reply(reneg.reqId);
      }
      if (pub && !(pub as { _a?: boolean })._a) {
        (pub as { _a?: boolean })._a = true;
        h.reply(pub.reqId, { sdp: { type: 'answer', sdp: 'v=0' } });
      }
    }
    // Every *-start must be followed by its own *-end before the next *-start.
    let open = 0;
    for (const e of h.sdpLog) {
      if (e.includes('-start')) {
        open++;
        assert.equal(open, 1, `overlapping SDP ops: ${h.sdpLog.join(' | ')}`);
      } else open--;
    }
    assert.ok(h.sdpLog.some((e) => e === 'remote-end:offer'), 'pull negotiated');
    assert.ok(h.sdpLog.some((e) => e === 'local-end:offer'), 'publish negotiated');
    sfu.stop();
  } finally {
    h.cleanup();
  }
});

test('speaker republishes (new publishId) while listener transport was busy: reconcile pulls the new track and drops the old element', async () => {
  const h = await harness();
  try {
    const sfu = await h.startListener(null);
    const pc = h.pcs[0];
    h.peers([{ userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'p1' }]);
    await flush();
    const pull1 = h.lastOp('pull');
    pc.remoteTracksToFire.push({ mid: 'm1', track: mkTrack('t1') });
    h.reply(pull1.reqId, { requiresImmediateRenegotiation: true, sdp: { type: 'offer', sdp: 'v=0' }, tracks: [{ userId: 'bob', mid: 'm1' }] });
    await flush();
    h.reply(h.lastOp('renegotiate').reqId);
    await flush();
    linkUp(pc); // the pull carried media: the session is a connected one, not an unused one
    assert.equal(h.audios.length, 1);

    // Bob mutes (hasAudio false) then republishes with a new id; our listener saw only the final roster
    h.peers([{ userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'p2' }]);
    await flush();
    const pull2 = h.sentOps().filter((m) => m.op === 'pull').at(-1);
    assert.notEqual(pull2.reqId, pull1.reqId, 'new publishId pulls again');
    assert.equal(h.audios[0].srcObject, null, 'stale element removed before the new track');
    // Fail it once (server not ready) and let the reconcile pass (timer-driven) fix it with no new voice_peers
    h.fail(pull2.reqId, 'Track chưa sẵn sàng');
    await flush();
    const pullsBefore = h.sentOps().filter((m) => m.op === 'pull').length;
    (sfu as unknown as { reconcile(): void }).reconcile();
    await flush();
    assert.ok(h.sentOps().filter((m) => m.op === 'pull').length > pullsBefore, 'reconcile re-pulled the missing track');
    sfu.stop();
  } finally {
    h.cleanup();
  }
});

test('voice_peers arriving before the session is ready is picked up by reconcile once it is', async () => {
  const h = await harness();
  try {
    const sfu = new (await import('./sfuVoice')).SfuVoice({
      roomCode: 'RM01',
      localUserId: 'me',
      channel: 'living',
      initialIceServers: [{ urls: 'stun:x' }],
    });
    const p = sfu.start(null);
    await flush();
    h.peers([{ userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'p1' }]); // session still pending
    await flush();
    assert.equal(h.sentOps().filter((m) => m.op === 'pull').length, 0, 'no pull on a session that does not exist yet');
    h.reply(h.lastOp('session').reqId);
    await p;
    await flush();
    (sfu as unknown as { reconcile(): void }).reconcile();
    await flush();
    const pull = h.lastOp('pull');
    assert.ok(pull && pull.userIds.includes('bob'));
    sfu.stop();
  } finally {
    h.cleanup();
  }
});

test('autoplay rejected: audio stays blocked, then ANY user gesture retries play() and unblocks', async () => {
  const h = await harness();
  try {
    h.setBlockPlay(true);
    const sfu = await h.startListener(null);
    const pc = h.pcs[0];
    const blocked: boolean[] = [];
    (sfu as unknown as { audioPlayback: { onAudioBlockedChange?: (b: boolean) => void } }).audioPlayback.onAudioBlockedChange = (b) => blocked.push(b);
    pc.remoteTracksToFire.push({ mid: 'm1', track: mkTrack('t1') });
    h.peers([{ userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'p1' }]);
    await flush();
    h.reply(h.lastOp('pull').reqId, { requiresImmediateRenegotiation: true, sdp: { type: 'offer', sdp: 'v=0' }, tracks: [{ userId: 'bob', mid: 'm1' }] });
    await flush();
    assert.deepEqual(blocked, [true]);
    assert.ok(h.audios[0].volume === 1 && h.audios[0].muted === false);
    for (const evt of ['pointerdown', 'touchstart', 'click', 'keydown']) {
      assert.ok(h.listeners.get(evt)?.size, `gesture listener bound for ${evt}`);
    }
    const calls = h.audios[0].playCalls;
    h.setBlockPlay(false);
    [...h.listeners.get('click')!].forEach((fn) => fn());
    await flush();
    assert.ok(h.audios[0].playCalls > calls, 'play() retried on gesture');
    assert.deepEqual(blocked, [true, false]);
    sfu.stop();
  } finally {
    h.cleanup();
  }
});

test('waitForIceGathering never returns with zero candidates before the hard cap, but returns fast once one exists', async () => {
  const { SfuVoice } = await import('./sfuVoice.ts');
  const mk = () => {
    const pc = Object.assign(new EventTarget(), { iceGatheringState: 'gathering', localDescription: null });
    const self = { closed: false, pendingWaitCleanups: new Set<() => void>() };
    const wait = (SfuVoice.prototype as unknown as { waitForIceGathering(pc: unknown, ms: number): Promise<void> }).waitForIceGathering.bind(self);
    return { pc, wait };
  };
  // zero candidates: the soft cap passes but we keep waiting until the hard cap (3.5s)
  const a = mk();
  let doneA = false;
  void a.wait(a.pc, 30).then(() => (doneA = true));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(doneA, false, 'still waiting with 0 candidates after the soft cap');
  // a host candidate appears late: next cap tick (hard cap) ends it; here emulate completion
  a.pc.iceGatheringState = 'complete';
  a.pc.dispatchEvent(new Event('icegatheringstatechange'));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(doneA, true);

  // one host candidate seen -> resolves at the soft cap
  const b = mk();
  let doneB = false;
  void b.wait(b.pc, 30).then(() => (doneB = true));
  b.pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { type: 'host' } }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(doneB, true);
});

test('waitForIceGathering gives srflx a brief grace window when relay arrives first, then resolves on srflx or grace expiry', async () => {
  const { SfuVoice } = await import('./sfuVoice.ts');
  const mk = () => {
    const pc = Object.assign(new EventTarget(), { iceGatheringState: 'gathering', localDescription: null });
    const self = { closed: false, pendingWaitCleanups: new Set<() => void>() };
    const wait = (
      SfuVoice.prototype as unknown as {
        waitForIceGathering(pc: unknown, ms: number, relayGraceMs?: number): Promise<void>;
      }
    ).waitForIceGathering.bind(self);
    return { pc, wait };
  };

  // Case 1: relay arrives first, then srflx arrives inside the grace window -> resolves immediately on srflx
  const a = mk();
  let doneA = false;
  void a.wait(a.pc, 1500, 120).then(() => (doneA = true));
  a.pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { type: 'relay' } }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(doneA, false, 'waits briefly for srflx after relay arrives');
  a.pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { type: 'srflx' } }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(doneA, true, 'resolves immediately once srflx arrives');

  // Case 2: relay arrives and no srflx ever arrives -> resolves at grace expiry, long before maxMs
  const b = mk();
  let doneB = false;
  void b.wait(b.pc, 1500, 60).then(() => (doneB = true));
  b.pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { type: 'relay' } }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(doneB, false, 'still within relay grace window');
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(doneB, true, 'resolves with relay after grace window without waiting for full 1500ms cap');
});

const linkUp = (pc: { connectionState: string; onconnectionstatechange: (() => void) | null }) => {
  pc.connectionState = 'connected';
  pc.onconnectionstatechange?.();
};
/** Answer the pull in flight for `userId` with an SFU offer, then accept the renegotiation. */
const answerPull = async (h: Awaited<ReturnType<typeof harness>>, userId: string) => {
  h.reply(h.lastOp('pull').reqId, { requiresImmediateRenegotiation: true, sdp: { type: 'offer', sdp: 'v=0' }, tracks: [{ userId, mid: `m_${userId}` }] });
  await flush();
  h.reply(h.lastOp('renegotiate').reqId);
  await flush();
};
const bob = [{ userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'p1' }];
const sessions = (h: Awaited<ReturnType<typeof harness>>) => h.sentOps().filter((m) => m.op === 'session').length;
/** Run every pending timer a few times over, answering whatever session is asked for: several minutes of a quiet room. */
const idle = async (h: Awaited<ReturnType<typeof harness>>) => {
  for (let i = 0; i < 20; i++) {
    h.fireTimers();
    await flush();
    const s = h.lastOp('session');
    if (s) h.reply(s.reqId);
    await flush();
  }
};

test('a listener in a silent room keeps its one session for minutes', async () => {
  const h = await harness();
  const sfu = await h.startListener(null);
  await idle(h);
  assert.equal(sessions(h), 1);
  sfu.stop();
});

test('a listener whose first pull never connects is still rebuilt', async () => {
  const h = await harness();
  const sfu = await h.startListener(null);
  h.peers(bob);
  await flush();
  await answerPull(h, 'bob');
  h.fireTimers();
  await flush();
  assert.equal(sessions(h), 2);
  sfu.stop();
});

test('connected after the watchdog fired: the waiting rebuild is dropped', async () => {
  const h = await harness();
  const sfu = await h.startListener(new h.FakeStream([mkTrack('mic')]));
  (sfu as unknown as { recoveryAttempts: number }).recoveryAttempts = 2; // so that the rebuild waits
  h.fireTimers(); // watchdog
  linkUp(h.pcs[0]);
  h.fireTimers();
  await flush();
  assert.equal(h.pcs.length, 1);
  assert.equal(h.pcs[0].closed, false);
  sfu.stop();
});

test('connected while the watchdog rebuild queues behind another operation: dropped as well', async () => {
  const h = await harness();
  const sfu = await h.startListener(null);
  h.peers(bob);
  await flush();
  await answerPull(h, 'bob'); // arms the watchdog
  h.peers([...bob, { userId: 'cat', name: 'Cat', hasAudio: true, publishId: 'p1' }]);
  await flush(); // Cat's pull holds the queue
  h.fireTimers();
  linkUp(h.pcs[0]);
  await answerPull(h, 'cat');
  assert.equal(h.pcs.length, 1);
  sfu.stop();
});

test('a half-done publish is rebuilt even though the link came up, also when the watchdog asked first', async () => {
  const h = await harness();
  const sfu = await h.startListener(null);
  h.peers(bob);
  await flush();
  await answerPull(h, 'bob');
  (sfu as unknown as { recoveryAttempts: number }).recoveryAttempts = 2;
  h.fireTimers(); // watchdog: a rebuild is waiting
  sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
  await flush();
  h.fail(h.lastOp('publish').reqId, 'Không thể đăng ký track SFU.');
  await flush();
  linkUp(h.pcs[0]);
  h.fireTimers();
  await flush();
  assert.equal(h.pcs.length, 2);
  sfu.stop();
});

test('expired session: the first speaker and the listener both rebuild at once, without waiting for backoff', async () => {
  for (const op of ['publish', 'pull']) {
    const h = await harness();
    const sfu = await h.startListener(null);
    (sfu as unknown as { recoveryAttempts: number }).recoveryAttempts = 4;
    if (op === 'publish') sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
    else h.peers(bob);
    await flush();
    h.fail(h.lastOp(op).reqId, 'Chưa có phiên SFU hợp lệ.');
    await flush();
    assert.equal(h.pcs.length, 2, `${op}: rebuilt with no timer fired`);
    sfu.stop();
  }
});

test('a session left unused is replaced before it is tried: no publish and no pull on it', async (t) => {
  for (const op of ['publish', 'pull']) {
    const h = await harness();
    const sfu = await h.startListener(null);
    const later = Date.now() + 10_000;
    const clock = t.mock.method(Date, 'now', () => later);
    const speak = () => sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
    if (op === 'publish') speak();
    else h.peers(bob);
    await flush();
    assert.equal(h.sentOps().filter((m) => m.op === op).length, 0, `no ${op} on the idle session`);
    assert.equal(sessions(h), 2, `${op}: a new session at once, no timer fired`);
    if (op === 'publish') assert.ok(h.lastOp('session').sdp, 'the new session carries the held mic');
    else {
      h.reply(h.lastOp('session').reqId);
      await flush();
      h.peers(bob); // the server answers voice_join with them
      await flush();
      assert.ok(h.lastOp('pull'), 'and the new one pulls');
    }
    clock.mock.restore();
    sfu.stop();
  }
});

test('a session younger than the reuse window is kept for the first publish', async (t) => {
  const h = await harness();
  const sfu = await h.startListener(null);
  const soon = Date.now() + 9_000;
  t.mock.method(Date, 'now', () => soon);
  sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
  await flush();
  assert.ok(h.lastOp('publish'));
  assert.equal(sessions(h), 1);
  sfu.stop();
});

test('a publish or pull that fails on a session never connected is not tried again on it', async () => {
  for (const op of ['publish', 'pull']) {
    const h = await harness();
    const sfu = await h.startListener(null);
    (sfu as unknown as { recoveryAttempts: number }).recoveryAttempts = 2; // the rebuild waits
    const speak = () => sfu.setStream(new h.FakeStream([mkTrack('mic')]) as unknown as MediaStream);
    if (op === 'publish') speak();
    else h.peers(bob);
    await flush();
    h.fail(h.lastOp(op).reqId, 'Lỗi kết nối SFU.'); // what a reclaimed session answers, after 5 s
    await flush();
    // while the rebuild waits, neither the reconcile timer, new voice_peers nor the mic touch the old session
    (sfu as unknown as { reconcile(): void }).reconcile();
    h.peers(bob);
    speak();
    await flush();
    assert.equal(h.sentOps().filter((m) => m.op === op).length, 1, `${op}: one try only`);
    h.fireTimers();
    await flush();
    assert.equal(h.pcs.length, 2, `${op}: a new session`);
    sfu.stop();
  }
});

test('a pull that fails on a connected session is retried on it', async () => {
  const h = await harness();
  const sfu = await h.startListener(null);
  linkUp(h.pcs[0]);
  h.peers(bob);
  await flush();
  h.fail(h.lastOp('pull').reqId, 'Lỗi kết nối SFU.');
  await flush();
  h.fireTimers();
  await flush();
  assert.equal(h.sentOps().filter((m) => m.op === 'pull').length, 2);
  assert.equal(h.pcs.length, 1);
  sfu.stop();
});

test('a sender that puts no level in its packets is still heard, measured off the track', async (t) => {
  await harness(); // fake MediaStream and document
  const { isHeard, RemoteAudioPlayback } = await import('./ghostVoiceMesh');
  const { sound } = await import('./sound');
  let loudness = 0.2;
  let connected = 0;
  t.mock.method(sound, 'audioContext', () => ({
    state: 'running',
    createMediaStreamSource: () => ({ connect: () => connected++, disconnect: () => connected-- }),
    createAnalyser: () => ({ fftSize: 0, getFloatTimeDomainData: (a: Float32Array) => void a.fill(loudness) }),
  }));
  const track = mkTrack('remote') as unknown as MediaStreamTrack;
  const receiver = {
    track,
    getSynchronizationSources: () => [{ rtpTimestamp: 1 }], // no audioLevel: the header never came
    getStats: async () => new Map([['r', { type: 'inbound-rtp', audioLevel: 0 }]]),
  } as unknown as RTCRtpReceiver;
  const playback = new RemoteAudioPlayback();
  playback.play('bob', new MediaStream([track]));
  assert.equal(await isHeard(receiver), true);
  loudness = 0.001;
  assert.equal(await isHeard(receiver), false);
  assert.equal(connected, 1, 'one meter per track');
  playback.remove('bob');
  assert.equal(connected, 0, 'and it goes with the track');
  playback.dispose();
});

test('computeQuotaBackoffDelayMs enforces 429/503 backoff floor until quotaBackoffUntil expires', async () => {
  const { computeQuotaBackoffDelayMs, HTTP_QUOTA_BACKOFF_MS } = await import('./realtimeClient.ts');
  assert.equal(HTTP_QUOTA_BACKOFF_MS >= 15_000, true);
  const now = 1_700_000_000_000;
  assert.equal(computeQuotaBackoffDelayMs(1500, 0, now), 1500);
  assert.equal(computeQuotaBackoffDelayMs(1500, now - 100, now), 1500);
  assert.equal(computeQuotaBackoffDelayMs(1500, now + 25_000, now), 25_000);
  assert.equal(computeQuotaBackoffDelayMs(40_000, now + 25_000, now), 40_000);
});
