import test from 'node:test';
import assert from 'node:assert/strict';

const flushMicrotasks = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

test('SfuVoice: listen-only -> peer publish -> ontrack DOM attach -> publish local -> mute keeps remote audio', async () => {
  const prevGlobals = {
    WebSocket: (globalThis as Record<string, unknown>).WebSocket,
    RTCPeerConnection: (globalThis as Record<string, unknown>).RTCPeerConnection,
    MediaStream: (globalThis as Record<string, unknown>).MediaStream,
    document: (globalThis as Record<string, unknown>).document,
    window: (globalThis as Record<string, unknown>).window,
  };

  let nextTimerId = 1;
  const timeouts = new Map<number, () => void>();
  const sockets: FakeWS[] = [];
  const domAudioElements: FakeAudioElement[] = [];
  const windowListeners = new Map<string, Set<() => void>>();
  let blockNextPlay = true;

  interface FakeAudioElement {
    autoplay: boolean;
    style: { display: string };
    attrs: Record<string, string>;
    srcObject: unknown;
    inDom: boolean;
    paused: boolean;
    playCalls: number;
    setAttribute(k: string, v: string): void;
    play(): Promise<void>;
    pause(): void;
    remove(): void;
  }

  class FakeWS {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = 0;
    sent: string[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((evt: { data: string }) => void) | null = null;
    onclose: ((evt: { code: number }) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {
      sockets.push(this);
    }
    send(msg: string) {
      this.sent.push(msg);
    }
    close() {
      this.readyState = 3;
    }
  }

  class FakeMediaStream {
    tracks: Array<{ kind: string; id: string }>;
    constructor(tracks: Array<{ kind: string; id: string }>) {
      this.tracks = tracks;
    }
    getTracks() {
      return this.tracks;
    }
    getAudioTracks() {
      return this.tracks;
    }
  }

  const pcInstances: FakeRTCPeerConnection[] = [];
  class FakeRTCPeerConnection {
    iceGatheringState = 'complete';
    localDescription: RTCSessionDescriptionInit | null = null;
    ontrack: ((evt: unknown) => void) | null = null;
    closed = false;
    nextTransceiverMid = '2';
    replacedTracks: Array<unknown> = [];
    remoteTracksToFire: Array<{ mid: string; track: { kind: string; id: string } }> = [];

    constructor(public cfg: RTCConfiguration) {
      pcInstances.push(this);
    }

    addTransceiver(track: { kind: string; id: string }, init?: { direction?: string }) {
      const sender = {
        track,
        replaceTrack: async (nextTrack: unknown) => {
          this.replacedTracks.push(nextTrack);
          sender.track = nextTrack as { kind: string; id: string };
        },
      };
      return { mid: this.nextTransceiverMid, sender, direction: init?.direction };
    }

    getSenders() {
      return [];
    }
    addEventListener() {}
    removeEventListener() {}

    async createOffer() {
      return {
        type: 'offer' as const,
        sdp: 'v=0\r\na=mid:0\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=mid:2\r\n',
      };
    }

    async createAnswer() {
      return {
        type: 'answer' as const,
        sdp: 'v=0\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n',
      };
    }

    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
    }

    async setRemoteDescription(desc: RTCSessionDescriptionInit) {
      if (desc.type === 'offer' && this.ontrack) {
        for (const item of this.remoteTracksToFire.splice(0)) {
          this.ontrack({
            track: item.track,
            transceiver: { mid: item.mid },
            streams: [],
          });
        }
      }
    }

    close() {
      this.closed = true;
    }
  }

  const createAudio = (): FakeAudioElement => {
    const el: FakeAudioElement = {
      autoplay: false,
      style: { display: '' },
      attrs: {},
      srcObject: null,
      inDom: false,
      paused: false,
      playCalls: 0,
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      play() {
        this.playCalls += 1;
        if (blockNextPlay) return Promise.reject(new Error('NotAllowedError'));
        return Promise.resolve();
      },
      pause() {
        this.paused = true;
      },
      remove() {
        this.inDom = false;
      },
    };
    domAudioElements.push(el);
    return el;
  };

  Object.assign(globalThis, {
    WebSocket: FakeWS,
    RTCPeerConnection: FakeRTCPeerConnection,
    MediaStream: FakeMediaStream,
    document: {
      hidden: false,
      addEventListener() {},
      body: {
        appendChild(el: FakeAudioElement) {
          el.inDom = true;
        },
      },
      createElement(tag: string) {
        assert.equal(tag, 'audio');
        return createAudio();
      },
    },
    window: {
      location: { protocol: 'http:', host: 'localhost:3000' },
      setInterval: () => nextTimerId++,
      clearInterval: () => {},
      setTimeout: (fn: () => void) => {
        const id = nextTimerId++;
        timeouts.set(id, fn);
        return id;
      },
      clearTimeout: (id: number) => {
        timeouts.delete(id);
      },
      addEventListener(evt: string, fn: () => void) {
        let set = windowListeners.get(evt);
        if (!set) {
          set = new Set();
          windowListeners.set(evt, set);
        }
        set.add(fn);
      },
      removeEventListener(evt: string, fn: () => void) {
        windowListeners.get(evt)?.delete(fn);
      },
    },
  });

  try {
    const { realtimeClient } = await import('./realtimeClient');
    const { SfuVoice, enableOpusDtx } = await import('./sfuVoice');

    assert.equal(
      enableOpusDtx('a=fmtp:111 minptime=10;useinbandfec=1'),
      'a=fmtp:111 minptime=10;useinbandfec=1;usedtx=1'
    );

    const keepAlive = realtimeClient.subscribe(() => {});
    const ws = sockets[sockets.length - 1];
    ws.readyState = 1;
    ws.onopen?.();

    const blockedStates: boolean[] = [];
    const sfu = new SfuVoice({
      roomCode: 'RM01',
      localUserId: 'me',
      channel: 'living',
      initialIceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
      onAudioBlockedChange: (b) => blockedStates.push(b),
    });

    // 1. Listen-only start (stream = null)
    const startP = sfu.start(null);
    await flushMicrotasks();
    const sessionMsg = JSON.parse(ws.sent[ws.sent.length - 1]);
    assert.equal(sessionMsg.type, 'room:sfu');
    assert.equal(sessionMsg.op, 'session');
    assert.equal(sessionMsg.sdp, undefined);
    ws.onmessage?.({
      data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId: sessionMsg.reqId, ok: true }),
    });
    await startP;
    assert.ok(ws.sent.some((s) => JSON.parse(s).type === 'room:voice_join'));

    // 2. Peer joins with hasAudio: false -> must NOT pull
    ws.sent.length = 0;
    ws.onmessage?.({
      data: JSON.stringify({
        type: 'room:voice_peers',
        code: 'RM01',
        channel: 'living',
        peers: [
          { userId: 'me', name: 'Me', hasAudio: false },
          { userId: 'bob', name: 'Bob', hasAudio: false },
        ],
      }),
    });
    await flushMicrotasks();
    assert.equal(ws.sent.filter((s) => JSON.parse(s).op === 'pull').length, 0);

    // 3. Peer updates to hasAudio: true, publishId: 'pub_1' -> client pulls
    const pc = pcInstances[0];
    // Fire both mapped mid AND an unmapped fallback mid to ensure ontrack never drops tracks
    pc.remoteTracksToFire.push(
      { mid: 'mid_bob', track: { kind: 'audio', id: 'trk_bob' } },
      { mid: 'unmapped_mid_9', track: { kind: 'audio', id: 'trk_extra' } }
    );
    ws.onmessage?.({
      data: JSON.stringify({
        type: 'room:voice_peers',
        code: 'RM01',
        channel: 'living',
        peers: [
          { userId: 'me', name: 'Me', hasAudio: false },
          { userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'pub_1' },
        ],
      }),
    });
    await flushMicrotasks();
    const pullMsg = ws.sent.map((s) => JSON.parse(s)).find((m) => m.op === 'pull');
    assert.ok(pullMsg);
    assert.deepEqual(pullMsg.userIds, ['bob']);

    ws.onmessage?.({
      data: JSON.stringify({
        type: 'room:sfu_result',
        code: 'RM01',
        reqId: pullMsg.reqId,
        ok: true,
        requiresImmediateRenegotiation: true,
        sdp: { type: 'offer', sdp: 'v=0\r\n' },
        tracks: [{ userId: 'bob', mid: 'mid_bob' }],
      }),
    });
    await flushMicrotasks();

    // Both audio elements attached to DOM with display:none, autoplay blocked triggers gesture listener
    assert.equal(domAudioElements.length, 2);
    assert.ok(domAudioElements.every((a) => a.inDom && a.style.display === 'none' && a.autoplay));
    assert.deepEqual(blockedStates, [true]);
    assert.equal(windowListeners.get('pointerdown')?.size, 1);

    const renegMsg = ws.sent.map((s) => JSON.parse(s)).find((m) => m.op === 'renegotiate');
    assert.ok(renegMsg);
    assert.ok(!renegMsg.sdp.sdp.includes('usedtx=1'), 'DTX stays off so quiet speech is not clipped');
    ws.onmessage?.({
      data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId: renegMsg.reqId, ok: true }),
    });
    await flushMicrotasks();

    // 4. setStream(realStream) unlocks audio & upgrades listen-only via op:'publish' using tr.mid ('2', NOT first SDP mid '0')
    blockNextPlay = false;
    ws.sent.length = 0;
    const localTrack = { kind: 'audio', id: 'local_mic_1' };
    sfu.setStream(new FakeMediaStream([localTrack]) as unknown as MediaStream);
    await flushMicrotasks();
    assert.deepEqual(blockedStates, [true, false]);
    assert.equal(windowListeners.get('pointerdown')?.size, 0);

    const pubMsg = ws.sent.map((s) => JSON.parse(s)).find((m) => m.op === 'publish');
    assert.ok(pubMsg, 'sent op:publish to upgrade listen-only session');
    assert.equal(pubMsg.mid, '2', 'used tr.mid instead of extractFirstMid');
    assert.ok(!pubMsg.sdp.sdp.includes('usedtx=1'));
    ws.onmessage?.({
      data: JSON.stringify({
        type: 'room:sfu_result',
        code: 'RM01',
        reqId: pubMsg.reqId,
        ok: true,
        sdp: { type: 'answer', sdp: 'v=0\r\n' },
      }),
    });
    await flushMicrotasks();

    // 5. setStream(null) mutes via replaceTrack(null) with 0 renegotiation while remote audio stays attached
    ws.sent.length = 0;
    sfu.setStream(null);
    await flushMicrotasks();
    assert.deepEqual(pc.replacedTracks, [null]);
    assert.equal(ws.sent.length, 0, 'no SFU renegotiation on mute');
    assert.equal(domAudioElements[0].inDom, true, 'remote audio stays alive when local mic muted');
    assert.equal(domAudioElements[0].paused, false);

    // 5b. Local-only per-peer mute: element keyed by userId (mid mapped to bob) and survives nothing server-side
    ws.sent.length = 0;
    sfu.setPeerMuted('bob', true);
    assert.equal((domAudioElements[0] as unknown as { muted: boolean }).muted, true);
    sfu.setPeerMuted('bob', false);
    assert.equal((domAudioElements[0] as unknown as { muted: boolean }).muted, false);
    assert.equal(ws.sent.length, 0, 'muting never touches the server');

    // 5c. Server lost our session (DO restart): the client rebuilds the peer connection + session once
    const pcsBefore = pcInstances.length;
    ws.onmessage?.({
      data: JSON.stringify({
        type: 'room:voice_peers',
        code: 'RM01',
        channel: 'living',
        peers: [
          { userId: 'me', name: 'Me', hasAudio: false },
          { userId: 'bob', name: 'Bob', hasAudio: true, publishId: 'pub_1' },
          { userId: 'carl', name: 'Carl', hasAudio: true, publishId: 'pub_2' },
        ],
      }),
    });
    await flushMicrotasks();
    const pull2 = ws.sent.map((m) => JSON.parse(m)).find((m) => m.op === 'pull');
    assert.ok(pull2);
    ws.onmessage?.({
      data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId: pull2.reqId, ok: false, error: 'Chưa có phiên SFU hợp lệ.' }),
    });
    await flushMicrotasks();
    assert.equal(pcInstances.length, pcsBefore + 1, 'new RTCPeerConnection created');
    assert.equal(pcInstances[pcsBefore - 1].closed, true, 'old connection closed');
    const sessMsg = ws.sent.map((m) => JSON.parse(m)).filter((m) => m.op === 'session').at(-1);
    assert.ok(sessMsg, 'session re-created');
    ws.onmessage?.({
      data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId: sessMsg.reqId, ok: true }),
    });
    await flushMicrotasks();

    // 5d. Listener pulled before the speaker finished ICE: empty result must trigger a retry without a new voice_peers
    const advertise = () =>
      ws.onmessage?.({
        data: JSON.stringify({
          type: 'room:voice_peers',
          code: 'RM01',
          channel: 'living',
          peers: [
            { userId: 'me', name: 'Me', hasAudio: false },
            { userId: 'dan', name: 'Dan', hasAudio: true, publishId: 'pub_9' },
          ],
        }),
      });
    ws.sent.length = 0;
    timeouts.clear();
    advertise();
    await flushMicrotasks();
    const firstPull = ws.sent.map((m) => JSON.parse(m)).find((m) => m.op === 'pull' && m.userIds.includes('dan'));
    assert.ok(firstPull);
    ws.onmessage?.({
      data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId: firstPull.reqId, ok: true, tracks: [] }),
    });
    await flushMicrotasks();
    assert.ok(timeouts.size >= 1, 'a retry was scheduled');
    ws.sent.length = 0;
    for (const fn of [...timeouts.values()]) fn();
    await flushMicrotasks();
    const retryPull = ws.sent.map((m) => JSON.parse(m)).find((m) => m.op === 'pull' && m.userIds.includes('dan'));
    assert.ok(retryPull, 'pull retried by itself');
    ws.onmessage?.({
      data: JSON.stringify({ type: 'room:sfu_result', code: 'RM01', reqId: retryPull.reqId, ok: true, tracks: [{ userId: 'dan', mid: 'mid_dan' }] }),
    });
    await flushMicrotasks();
    timeouts.clear();
    advertise();
    await flushMicrotasks();
    assert.equal(ws.sent.filter((m) => JSON.parse(m).op === 'pull').length, 1, 'already pulled: no duplicate pull');

    // 6. stop() removes DOM audio elements & closes pc
    sfu.stop();
    assert.equal(pcInstances.at(-1)!.closed, true);
    assert.ok(domAudioElements.every((a) => !a.inDom && a.paused && a.srcObject === null));
    keepAlive();
  } finally {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  }
});

test('isRoutableCandidate: srflx/relay end the ICE wait early, host/null do not', async () => {
  const { isRoutableCandidate } = await import('./sfuVoice.ts');
  assert.equal(isRoutableCandidate({ type: 'srflx' }), true);
  assert.equal(isRoutableCandidate({ type: 'relay' }), true);
  assert.equal(isRoutableCandidate({ type: 'host' }), false);
  assert.equal(isRoutableCandidate({ candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ srflx raddr 0.0.0.0' }), true);
  assert.equal(isRoutableCandidate({ candidate: 'candidate:1 1 udp 1 10.0.0.1 5 typ host' }), false);
  assert.equal(isRoutableCandidate(null), false);
});

test('waitForIceGathering resolves as soon as a srflx candidate shows up (not at full gathering)', async () => {
  const { SfuVoice } = await import('./sfuVoice.ts');
  const pc = Object.assign(new EventTarget(), { iceGatheringState: 'gathering' });
  const self = { closed: false, pendingWaitCleanups: new Set<() => void>() };
  const wait = (SfuVoice.prototype as unknown as {
    waitForIceGathering(pc: unknown, ms: number): Promise<void>;
  }).waitForIceGathering.bind(self);
  const t0 = Date.now();
  const p = wait(pc, 5000);
  pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { type: 'host' } }));
  pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { type: 'srflx' } }));
  await p;
  assert.ok(Date.now() - t0 < 1000, 'resolved long before the cap');
  assert.equal(self.pendingWaitCleanups.size, 0);
});
