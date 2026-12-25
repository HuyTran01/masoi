import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { startMicMeter, useOnlineVoice } from './useOnlineVoice.ts';
import { SfuVoice } from './sfuVoice.ts';
import { fetchVoiceIceConfig, watchRoomRebind } from './ghostVoiceMesh.ts';
import { realtimeClient, type ServerWsEvent } from './realtimeClient.ts';

test('mic meter updates React at most 10 times a second, not once per animation frame', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  Object.assign(globalThis, { window: globalThis });
  let loud = 0;
  const analyser = {
    frequencyBinCount: 4,
    getByteFrequencyData: (a: Uint8Array) => a.fill((loud += 7) % 128),
  } as unknown as AnalyserNode;
  const levels: number[] = [];
  const stop = startMicMeter(analyser, (l) => levels.push(l));
  for (let ms = 0; ms < 1000; ms += 10) t.mock.timers.tick(10);
  assert.ok(levels.length >= 9 && levels.length <= 11, `got ${levels.length}`);
  stop();
  const n = levels.length;
  t.mock.timers.tick(1000);
  assert.equal(levels.length, n);
});

/** A room socket as the voice code sees it: what was asked, and a way to deliver what the server says. */
function fakeRoom(t: TestContext, sends: (ask: number) => boolean = () => true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = new Set<(evt: ServerWsEvent) => void>();
  let onDown: (down: boolean) => void = () => {};
  const room = {
    asks: 0,
    say: (evt: object) => listeners.forEach((fn) => fn(evt as ServerWsEvent)),
    answer: (mode: 'sfu' | 'mesh') => room.say({ type: 'room:voice_ice', code: 'RM01', mode, iceServers: [] }),
    down: (down: boolean) => onDown(down),
    /** Let `ms` pass, with the promise chain caught up. */
    async wait(ms: number) {
      for (let at = 0; at < ms; at += 500) {
        t.mock.timers.tick(500);
        await Promise.resolve();
      }
    },
  };
  t.mock.method(realtimeClient, 'getStatus', () => 'connected' as const);
  t.mock.method(realtimeClient, 'getTransportMode', () => 'ws' as const);
  t.mock.method(realtimeClient, 'subscribe', (fn: (evt: ServerWsEvent) => void) => {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  });
  t.mock.method(realtimeClient, 'subscribeRoomDown', (fn: (down: boolean) => void) => {
    onDown = fn;
    fn(false);
    return () => {};
  });
  t.mock.method(realtimeClient, 'requestVoiceIce', () => sends(++room.asks));
  return room;
}

test('an answer that takes three seconds still decides the mode', async (t) => {
  const room = fakeRoom(t);
  const config = fetchVoiceIceConfig('RM01', Infinity);
  await room.wait(3000);
  room.answer('sfu');
  assert.equal((await config)?.mode, 'sfu');
});

test('a request that could not be sent is sent again', async (t) => {
  const room = fakeRoom(t, (ask) => ask > 1);
  const config = fetchVoiceIceConfig('RM01', Infinity);
  await room.wait(1000);
  assert.equal(room.asks, 2);
  room.answer('sfu');
  assert.equal((await config)?.mode, 'sfu');
});

test('a server that says nothing until the socket is bound is asked again, never slower than every 5s', async (t) => {
  const room = fakeRoom(t);
  const config = fetchVoiceIceConfig('RM01', Infinity);
  await room.wait(17_000); // asked at 0, 1, 3, 7, 12, 17
  assert.equal(room.asks, 6);
  room.answer('sfu');
  assert.equal((await config)?.mode, 'sfu');
  await room.wait(20_000);
  assert.equal(room.asks, 6);
});

test('cancelling while it waits leaves no timer asking', async (t) => {
  const room = fakeRoom(t);
  let cancel = () => {};
  const config = fetchVoiceIceConfig('RM01', Infinity, (c) => (cancel = c));
  await room.wait(1000);
  cancel();
  assert.equal(await config, null);
  await room.wait(30_000);
  assert.equal(room.asks, 2);
});

test('mesh only when the server says mesh; silence is no answer', async (t) => {
  const room = fakeRoom(t);
  const told = fetchVoiceIceConfig('RM01', Infinity);
  room.answer('mesh');
  assert.equal((await told)?.mode, 'mesh');
  const silent = fetchVoiceIceConfig('RM01'); // the ICE-servers-only callers
  await room.wait(2000);
  assert.equal(await silent, null);
});

test('a room socket that came back rebuilds voice once the server has seated us again', async (t) => {
  const room = fakeRoom(t);
  let rebuilds = 0;
  const stop = watchRoomRebind(() => rebuilds++);
  room.say({ type: 'room:joined', code: 'RM01' }); // a join on the same socket (wardrobe save)
  assert.equal(rebuilds, 0);
  room.down(true);
  room.down(false);
  assert.equal(rebuilds, 0, 'open is not yet seated');
  room.say({ type: 'room:joined', code: 'RM01' });
  room.say({ type: 'room:joined', code: 'RM01' });
  assert.equal(rebuilds, 1);
  stop();
});

/** The hook itself, run by React with no DOM: it renders nothing, so a container that takes listeners will do. */
async function mountVoice(t: TestContext, onMicFailed?: (reason: string) => void) {
  const listeners = { addEventListener() {}, removeEventListener() {} };
  Object.assign(globalThis, { window: globalThis, HTMLIFrameElement: class {}, document: { ...listeners, nodeType: 9 }, IS_REACT_ACT_ENVIRONMENT: true });
  const track = { kind: 'audio', readyState: 'live', muted: false, enabled: true, stop() {} };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream } });
  const server = {
    ice: (() => {}) as (evt: ServerWsEvent) => void,
    transport: (() => {}) as (mode: 'ws' | 'http') => void,
    status: (() => {}) as (s: 'connected' | 'disconnected') => void,
  };
  const downs = new Set<(down: boolean) => void>();
  t.mock.method(realtimeClient, 'getStatus', () => 'connected' as const);
  t.mock.method(realtimeClient, 'getTransportMode', () => 'ws' as const);
  t.mock.method(realtimeClient, 'subscribeStatus', (fn: typeof server.status) => ((server.status = fn), () => {}));
  t.mock.method(realtimeClient, 'subscribeTransport', (fn: typeof server.transport) => ((server.transport = fn), () => {}));
  t.mock.method(realtimeClient, 'subscribeRoomDown', (fn: (down: boolean) => void) => (downs.add(fn), fn(false), () => void downs.delete(fn)));
  t.mock.method(realtimeClient, 'subscribe', (fn: typeof server.ice) => ((server.ice = fn), () => {}));
  t.mock.method(realtimeClient, 'requestVoiceIce', () => true);
  /** What each new transport was started with, and every stream handed to it later. */
  const sent: unknown[] = [];
  t.mock.method(SfuVoice.prototype, 'start', async (s: unknown) => void sent.push(s));
  t.mock.method(SfuVoice.prototype, 'setStream', async (s: unknown) => void sent.push(s));
  t.mock.method(SfuVoice.prototype, 'stop', () => {});

  const { createElement, act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot({ ...listeners, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: globalThis.document } as unknown as Element);
  const hook = { connecting: false, speakers: [] as string[] };
  const Probe = ({ isMicOn }: { isMicOn: boolean }) => {
    const voice = useOnlineVoice({ enabled: true, onlineRoomCode: 'RM01', userPlayerId: 'me', channel: 'living', isMicOn, onMicFailed });
    hook.connecting = voice.isMicConnecting;
    hook.speakers = voice.speakers;
    return null;
  };
  const mic = async (isMicOn: boolean) => {
    await act(async () => root.render(createElement(Probe, { isMicOn })));
  };
  await mic(false);
  return {
    hook,
    sent,
    track,
    mic,
    answer: () => act(async () => server.ice({ type: 'room:voice_ice', code: 'RM01', mode: 'sfu', iceServers: [] } as unknown as ServerWsEvent)),
    http: () => act(async () => server.transport('http')),
    status: (s: 'connected' | 'disconnected') => act(async () => server.status(s)),
    roomDown: (down: boolean) => act(async () => downs.forEach((fn) => fn(down))),
    unmount: () => act(async () => root.unmount()),
  };
}

test('a mic turned off while voice is still connecting stays off: nothing is handed to the new session', async (t) => {
  const v = await mountVoice(t);
  for (const on of [true, false, true]) await v.mic(on);
  assert.equal(v.hook.connecting, true, 'no server answer yet');
  await v.mic(false);
  assert.equal(v.hook.connecting, false, 'off is off, no spinner');
  await v.answer();
  assert.deepEqual(v.sent, [null], 'the session is built without the muted track');
  assert.equal(v.track.enabled, false);
  await v.unmount();
});

test('falling back to HTTP while asking lowers the connecting flag', async (t) => {
  const v = await mountVoice(t);
  for (const on of [true, false, true]) await v.mic(on);
  assert.equal(v.hook.connecting, true);
  await v.http();
  assert.equal(v.hook.connecting, false);
  await v.unmount();
});


test('a room reconnect while the mic permission box is open does not show the mic as open', async (t) => {
  const v = await mountVoice(t);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => new Promise(() => {}) } });
  await v.mic(true);
  assert.equal(v.hook.connecting, true);
  await v.http(); // the voice session is torn down and rebuilt; we still have no mic
  assert.equal(v.hook.connecting, true);
  await v.unmount();
});

type Track = { kind: string; readyState: string; muted: boolean; enabled: boolean; stopped: boolean; stop(): void; clone(): Track };

/** A Wolf's hook with both links, and a log of what each link's session was handed. */
async function mountWolf(t: TestContext) {
  const listeners = { addEventListener() {}, removeEventListener() {} };
  const fakeTrack = (name: string): Track & { name: string } => ({
    name, kind: 'audio', readyState: 'live', muted: false, enabled: true, stopped: false,
    stop() { this.stopped = true; this.readyState = 'ended'; },
    clone: () => fakeTrack(`${name}-copy`),
  });
  class Stream {
    private tracks: Track[];
    constructor(tracks: Track[]) { this.tracks = tracks; }
    getAudioTracks() { return this.tracks; }
    getTracks() { return this.tracks; }
  }
  Object.assign(globalThis, { window: globalThis, MediaStream: Stream, HTMLIFrameElement: class {}, document: { ...listeners, nodeType: 9 }, IS_REACT_ACT_ENVIRONMENT: true });
  let asked = 0;
  const tracks: Track[] = [];
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => new Stream([tracks[tracks.push(fakeTrack(`device${++asked}`)) - 1]]) } });
  const server = new Set<(evt: ServerWsEvent) => void>();
  t.mock.method(realtimeClient, 'getStatus', () => 'connected' as const);
  t.mock.method(realtimeClient, 'getTransportMode', () => 'ws' as const);
  let onStatus: (s: 'connected' | 'disconnected') => void = () => {};
  t.mock.method(realtimeClient, 'subscribeStatus', (fn: typeof onStatus) => ((onStatus = fn), () => {}));
  t.mock.method(realtimeClient, 'subscribeTransport', () => () => {});
  t.mock.method(realtimeClient, 'subscribeRoomDown', () => () => {});
  t.mock.method(realtimeClient, 'subscribe', (fn: (evt: ServerWsEvent) => void) => (server.add(fn), () => void server.delete(fn)));
  t.mock.method(realtimeClient, 'requestVoiceIce', () => true);
  const log: string[] = [];
  const said = (s: unknown) => {
    const tr = (s as Stream | null)?.getAudioTracks()[0] as (Track & { name: string }) | undefined;
    return tr ? `${tr.name}:${tr.enabled ? 'on' : 'off'}` : 'none';
  };
  type Link = { channel: string; side: boolean };
  t.mock.method(SfuVoice.prototype, 'start', async function (this: Link, s: unknown) { log.push(`${this.channel} start ${said(s)}`); });
  t.mock.method(SfuVoice.prototype, 'setStream', async function (this: Link, s: unknown) { log.push(`${this.channel} set ${said(s)}`); });
  t.mock.method(SfuVoice.prototype, 'stop', function (this: Link) { log.push(`${this.channel} stop`); });
  t.mock.method(SfuVoice.prototype, 'isLive', () => true);
  t.mock.method(SfuVoice.prototype, 'isHealthy', () => true);
  t.mock.method(SfuVoice.prototype, 'heard', async () => []);

  const { createElement, act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot({ ...listeners, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: globalThis.document } as unknown as Element);
  const hook = { cutMain: () => {}, linked: [] as boolean[], speakers: [] as string[], packSpeakers: [] as string[] };
  const Probe = (p: { isMicOn: boolean; micLink: 'main' | 'side' }) => {
    const voice = useOnlineVoice({
      enabled: true, onlineRoomCode: 'RM01', userPlayerId: 'me', channel: 'living', sideChannel: 'wolf', ...p,
      onLinked: (l) => hook.linked.push(l),
    });
    Object.assign(hook, { cutMain: voice.cutMain, speakers: voice.speakers, packSpeakers: voice.packSpeakers });
    return null;
  };
  const mic = async (isMicOn: boolean, micLink: 'main' | 'side' = 'main') => {
    await act(async () => root.render(createElement(Probe, { isMicOn, micLink })));
  };
  await mic(false);
  const answer = (links?: number) =>
    act(async () => server.forEach((fn) => fn({ type: 'room:voice_ice', code: 'RM01', mode: 'sfu', iceServers: [], links } as unknown as ServerWsEvent)));
  const status = (s: 'connected' | 'disconnected') => act(async () => onStatus(s));
  const say = (evt: object) => act(async () => server.forEach((fn) => fn(evt as ServerWsEvent)));
  return { hook, log, mic, answer, status, say, tracks, unmount: () => act(async () => root.unmount()) };
}

test('leaving the village for the pack hands the village link exactly what a mute hands it', async (t) => {
  const village = async (then: (v: Awaited<ReturnType<typeof mountWolf>>) => Promise<void>) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const v = await mountWolf(t);
    await v.answer(2);
    await v.mic(true);
    v.log.length = 0;
    await then(v);
    t.mock.timers.tick(20_000); // the held track is let go
    const lines = [...v.log];
    await v.unmount();
    t.mock.timers.reset();
    t.mock.restoreAll();
    return lines;
  };
  const muted = await village((v) => v.mic(false));
  const moved = await village((v) => v.mic(true, 'side'));
  const onVillage = (lines: string[]) => lines.filter((l) => l.startsWith('living'));
  assert.deepEqual(onVillage(moved), onVillage(muted));
  assert.deepEqual(onVillage(muted), ['living set none']);
  assert.deepEqual(moved.filter((l) => l.startsWith('wolf')), ['wolf set device1-copy:on'], 'the pack gets its own copy');
});

test('a click on the pack tab silences the village track at once, and the pack never hands it that track', async (t) => {
  const v = await mountWolf(t);
  await v.answer(2);
  await v.mic(true);
  v.log.length = 0;
  v.hook.cutMain();
  await v.mic(true, 'side');
  await v.mic(false, 'side');
  await v.mic(true); // back to the village, pressed again
  assert.deepEqual(v.log.filter((l) => l.startsWith('living')), ['living set device1:on']);
  await v.unmount();
});

test('whoever is heard in the village is lit, with no second link, and stays lit between words', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  let speaking = ['mate'];
  t.mock.method(SfuVoice.prototype, 'heard', async () => speaking);
  const v = await mountVoice(t);
  await v.answer();
  const { act } = await import('react');
  const pass = async (ms: number) => {
    for (let i = 0; i < ms; i += 150) await act(async () => t.mock.timers.tick(150));
  };
  await pass(300);
  assert.deepEqual(v.hook.speakers, ['mate']);
  speaking = [];
  await pass(900);
  assert.deepEqual(v.hook.speakers, ['mate'], 'a pause between words does not put the light out');
  await pass(600);
  assert.deepEqual(v.hook.speakers, []);
  await v.unmount();
});

test('an open mic whose link to the room is gone shows connecting, not talking', async (t) => {
  const v = await mountVoice(t);
  await v.answer();
  await v.mic(true);
  assert.equal(v.hook.connecting, false);
  await v.status('disconnected');
  assert.equal(v.hook.connecting, true, 'nothing is being sent');
  await v.status('connected');
  await v.answer();
  assert.equal(v.hook.connecting, false);
  await v.roomDown(true); // the room's own socket drops alone: the shared one stays up
  assert.equal(v.hook.connecting, true);
  await v.roomDown(false);
  assert.equal(v.hook.connecting, false);
  await v.mic(false);
  await v.status('disconnected');
  assert.equal(v.hook.connecting, false, 'off stays off');
  await v.unmount();
});

test('a seat taken over by another tab lets go of the microphone and both voice links', async (t) => {
  const v = await mountWolf(t);
  await v.answer(2);
  await v.mic(true);
  v.log.length = 0;
  await v.say({ type: 'room:superseded', code: 'RM01' });
  assert.deepEqual(v.log.filter((l) => l.endsWith('stop')).sort(), ['living stop', 'wolf stop']);
  assert.deepEqual(v.tracks.map((tr) => tr.readyState), ['ended'], 'the microphone itself is released');
  v.log.length = 0;
  await v.mic(false);
  await v.say({ type: 'room:joined', code: 'RM01' }); // taken back
  await v.answer(2);
  assert.deepEqual(v.log.filter((l) => l.includes(' start ')).sort(), ['living start none', 'wolf start none']);
  await v.unmount();
});

test('a fall back to HTTP, which carries no voice, turns the open mic off and says so', async (t) => {
  const failed: string[] = [];
  const v = await mountVoice(t, (reason) => failed.push(reason));
  await v.answer();
  await v.mic(true);
  assert.deepEqual(failed, []);
  await v.http();
  assert.deepEqual(failed, ['http']);
  await v.unmount();
});

test('heard on the pack link is told apart from heard in the village', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const v = await mountWolf(t);
  t.mock.method(SfuVoice.prototype, 'heard', async function (this: { channel: string }) {
    return this.channel === 'wolf' ? ['mate'] : ['villager'];
  });
  await v.answer(2);
  const { act } = await import('react');
  for (let i = 0; i < 3; i++) await act(async () => t.mock.timers.tick(150));
  assert.deepEqual(v.hook.speakers, ['mate', 'villager']);
  assert.deepEqual(v.hook.packSpeakers, ['mate']);
  await v.unmount();
});

test('only the shared socket dropping leaves both voice links and the open mic alone', async (t) => {
  t.mock.method(realtimeClient, 'isRoomOpen', () => true);
  const v = await mountWolf(t);
  await v.answer(2);
  await v.mic(true);
  v.log.length = 0;
  await v.status('disconnected'); // the room's own socket, which carries the voice, is still open
  assert.deepEqual(v.log.filter((l) => l.endsWith('stop')), []);
  await v.unmount();
});

test('the village stays low through the pauses of the private voice, then comes back', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const v = await mountWolf(t);
  let speaking: string[] = [];
  const ducked: boolean[] = [];
  t.mock.method(SfuVoice.prototype, 'heard', async () => speaking);
  t.mock.method(SfuVoice.prototype, 'setDucked', (d: boolean) => void (ducked.at(-1) !== d && ducked.push(d)));
  await v.answer(2);
  const { act } = await import('react');
  const pass = async (ms: number) => {
    for (let i = 0; i < ms; i += 150) await act(async () => t.mock.timers.tick(150));
  };
  speaking = ['mate'];
  await pass(300);
  speaking = []; // a pause between words
  await pass(900);
  assert.deepEqual(ducked, [true]);
  await pass(600);
  assert.deepEqual(ducked, [true, false]);
  await v.unmount();
});

test('pack mates are not played while the village mic is open (the loudspeaker would send them on)', async (t) => {
  const v = await mountWolf(t);
  let silenced = false;
  t.mock.method(SfuVoice.prototype, 'setSilenced', function (this: { channel: string }, s: boolean) {
    if (this.channel === 'wolf') silenced = s;
  });
  await v.answer(2);
  const states: boolean[] = [];
  for (const [on, link] of [[true, 'main'], [false, 'main'], [true, 'main'], [true, 'side'], [false, 'side']] as const) {
    await v.mic(on, link);
    states.push(silenced);
  }
  assert.deepEqual(states, [true, false, true, false, false]);
  await v.unmount();
});

test('a session built again after the mic moved to the pack is not handed the village track', async (t) => {
  const v = await mountWolf(t);
  await v.answer(2);
  await v.mic(true);
  await v.mic(true, 'side');
  v.log.length = 0;
  await v.status('disconnected');
  await v.status('connected');
  await v.answer(2);
  assert.deepEqual(v.log.filter((l) => l.startsWith('living') && !l.endsWith(' stop')), ['living start none']);
  await v.unmount();
});

test('a server from before the second link gets no second session', async (t) => {
  const v = await mountWolf(t);
  await v.answer(); // no `links`
  await v.mic(true, 'side');
  assert.ok(v.hook.linked.includes(false));
  assert.deepEqual(v.log.filter((l) => l.startsWith('wolf')), []);
  await v.unmount();
});
