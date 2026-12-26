// The heaviest rule, from the screen's side: a living villager's machine shows no light, no label and no change at all
// while the pack talks in private or a ghost talks. The real server, the real voice hook and the real SFU client;
// only Cloudflare and WebRTC are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { realtimeClient, type ServerWsEvent } from '../utils/realtimeClient.ts';
import { useOnlineVoice, type UseOnlineVoiceResult } from '../utils/useOnlineVoice.ts';
import { voicePlan } from '../game/agrouMechanics.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Longer than a light is held after the last sound (1.2 s). */
const HOLD = 1600;

/** Sessions that are talking right now: whoever pulls their track hears them. */
const talking = new Set<string>();

function fakeCloudflare() {
  let sessions = 0;
  let mids = 0;
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const answer = (json: unknown) => new Response(JSON.stringify(json), { status: 200 });
    if (url.endsWith('/sessions/new')) return answer({ sessionId: `s${++sessions}` });
    if (url.endsWith('/tracks/close')) return answer({});
    // A pulled mid names the session it comes from, and the SDP carries the mids to the fake peer connection.
    const tracks = (body?.tracks ?? []).map((t: Record<string, string>) => ({ ...t, mid: t.mid ?? `${t.sessionId}.${++mids}` }));
    const pulled = tracks.filter((t: Record<string, string>) => t.location === 'remote').map((t: { mid: string }) => `a=mid:${t.mid}\r\n`);
    return answer({
      sessionDescription: { type: 'offer', sdp: `v=0\r\nm=audio 9 X 111\r\n${pulled.join('')}` },
      requiresImmediateRenegotiation: pulled.length > 0,
      tracks,
    });
  }) as typeof fetch;
}

let stamp = 0;
class FakePeer {
  connectionState = 'new';
  signalingState = 'stable';
  iceGatheringState = 'complete';
  localDescription: unknown = null;
  private pulled = new Set<string>();
  addTransceiver() {
    return { mid: '0', sender: { track: null, replaceTrack: async () => {} } };
  }
  async createOffer() {
    return { type: 'offer', sdp: 'v=0\r\nm=audio 9 X 111\r\n' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'v=0\r\n' };
  }
  async setLocalDescription(d: unknown) {
    this.localDescription = d;
  }
  async setRemoteDescription(d: { sdp: string }) {
    for (const m of d.sdp.matchAll(/a=mid:(\S+)/g)) this.pulled.add(m[1]);
    this.connectionState = 'connected';
  }
  getTransceivers() {
    return [...this.pulled].map((mid) => ({
      mid,
      receiver: { getSynchronizationSources: () => [{ audioLevel: talking.has(mid.split('.')[0]) ? 0.5 : 0, rtpTimestamp: ++stamp }] },
    }));
  }
  close() {
    this.connectionState = 'closed';
  }
}

test('a living villager sees nothing of the pack talking in private or of a ghost talking', async (t) => {
  const realFetch = globalThis.fetch;
  const listeners = { addEventListener() {}, removeEventListener() {} };
  Object.assign(globalThis, { window: globalThis, RTCPeerConnection: FakePeer, HTMLIFrameElement: class {}, document: { ...listeners, nodeType: 9 }, IS_REACT_ACT_ENVIRONMENT: true });
  fakeCloudflare();
  talking.clear();

  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, dawnVoiceHoldMs: 0, sfu: { appId: 'a', appSecret: 'b' } });
  await core.ready;
  const roles: Record<string, string> = { w1: 'werewolf', w2: 'werewolf', v1: 'villager', v2: 'seer', g1: 'villager', c1: 'cursed' };

  /** Everything the villager's machine was told about voices, and everything it asked. */
  const wire: string[] = [];
  const screen = new Set<(evt: ServerWsEvent) => void>();
  let seq = 0;
  const client = (id: string) => {
    const results = new Map<string, Record<string, any>>();
    let att: any = null;
    const sock = {
      readyState: WS_OPEN,
      send: (d: string) => {
        const m = JSON.parse(d);
        if (m.type === 'room:sfu_result') results.set(m.reqId, m);
        if (id !== 'v1') return;
        // Every frame, not only voice ones: a room:state sent as a Wolf opens the pack mic would tell on it just as well.
        if (m.type !== 'pong') wire.push(`in ${m.type} ${m.channel ?? ''} ${(m.peers ?? []).map((p: any) => `${p.userId}:${p.hasAudio}`).join(',')}`);
        screen.forEach((fn) => fn(m as ServerWsEvent));
      },
      close() {},
      onAttachmentChange: (a: unknown) => void (att = a),
    };
    const h = core.onConnection(sock as never, '10.0.0.1');
    const send = async (m: Record<string, unknown>) => {
      await h.onMessage(JSON.stringify({ code: 'HUSH', ...m }));
      await sleep(5);
    };
    const sfu = async (side: boolean, op: string, extra: Record<string, unknown> = {}) => {
      const reqId = `${id}-${++seq}`;
      await send({ type: side ? 'room:sfu_side' : 'room:sfu', op, reqId, ...extra });
      return results.get(reqId)!;
    };
    /** Open a mic on a link and say something. */
    const talk = async (side: boolean) => {
      await sfu(side, 'session');
      await send({ type: side ? 'room:voice_side_join' : 'room:voice_join' });
      const res = await sfu(side, 'publish', { sdp: { type: 'offer', sdp: 'v=0\r\nm=audio 9 X 111\r\n' }, mid: '0' });
      assert.equal(res.ok, true, `${id} could not publish`);
      const session = side ? att.side.sfu.sessionId : att.sfu.sessionId;
      talking.add(session);
      return () => void talking.delete(session);
    };
    return { send, sfu, talk };
  };
  const c = Object.fromEntries(Object.keys(roles).map((id) => [id, client(id)]));
  for (const id of Object.keys(roles)) await c[id].send({ type: 'room:join', user: { id, name: id }, villageSize: 8 });
  await c.w1.send({ type: 'room:fill_bots' });
  const all = Object.fromEntries(core.roomManager.getRoom('HUSH')!.participants.map((p) => [p.id, roles[p.id] ?? 'villager']));
  core.roomManager.startMatch('HUSH', 'w1', { customRoles: all as never });
  const match = () => core.roomManager.getMatchState('HUSH')!;
  const player = (id: string) => match().players.find((p) => p.id === id)!;

  // The villager's machine: the app's own voice hook, its socket wired to the server above.
  t.mock.method(realtimeClient, 'getStatus', () => 'connected' as const);
  t.mock.method(realtimeClient, 'getTransportMode', () => 'ws' as const);
  t.mock.method(realtimeClient, 'subscribeStatus', () => () => {});
  t.mock.method(realtimeClient, 'subscribeTransport', () => () => {});
  t.mock.method(realtimeClient, 'subscribeRoomDown', (fn: (down: boolean) => void) => { fn(false); return () => {}; });
  t.mock.method(realtimeClient, 'subscribe', (fn: (evt: ServerWsEvent) => void) => { screen.add(fn); return () => void screen.delete(fn); });
  const say = (m: Record<string, unknown>) => {
    wire.push(`out ${m.type} ${m.op ?? ''} ${(m.userIds as string[] | undefined)?.join(',') ?? ''}`);
    void c.v1.send(m);
    return true;
  };
  t.mock.method(realtimeClient, 'requestVoiceIce', () => say({ type: 'room:voice_ice' }));
  t.mock.method(realtimeClient, 'sendSfuOp', (_code: string, payload: object, side = false) => say({ type: side ? 'room:sfu_side' : 'room:sfu', ...payload }));
  t.mock.method(realtimeClient, 'joinVoiceChannel', (_code: string, channel: string, side = false) => void say({ type: side ? 'room:voice_side_join' : 'room:voice_join', channel }));
  t.mock.method(realtimeClient, 'leaveVoiceChannel', (_code: string, side = false) => void say({ type: side ? 'room:voice_side_leave' : 'room:voice_leave' }));

  const { createElement, act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot({ ...listeners, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: globalThis.document } as unknown as Element);
  let voice!: UseOnlineVoiceResult;
  /** Every distinct picture the screen has been given: lights, roster, the mic's own state. */
  const shown: string[] = [];
  const Screen = ({ phase, isAlive }: { phase: Parameters<typeof voicePlan>[0]['phase']; isAlive: boolean }) => {
    const plan = voicePlan({ isAlive, phase, inPack: false, packTab: false, linked: true });
    voice = useOnlineVoice({ enabled: true, onlineRoomCode: 'HUSH', userPlayerId: 'v1', channel: plan.main, sideChannel: plan.side, micLink: plan.mic, isMicOn: false });
    const picture = JSON.stringify([voice.speakers, voice.packSpeakers, voice.voicePeers.map((p) => `${p.userId}:${p.hasAudio}`).sort(), voice.isMicConnecting, voice.audioBlocked]);
    if (shown.at(-1) !== picture) shown.push(picture);
    return null;
  };
  const pass = (ms: number, fn: () => unknown = () => {}) =>
    act(async () => {
      await fn();
      await sleep(ms);
    });
  const draw = () => act(async () => root.render(createElement(Screen, { phase: match().phase, isAlive: player('v1').isAlive })));
  /** The server telling everyone the match moved (here after a wardrobe save), then the screen catching up. */
  const at = async (phase: string) => {
    match().phase = phase as never;
    match().phaseStartedAt = Date.now() - 60_000;
    match().phaseEndsAt = Date.now() + 600_000;
    const secret = (core.roomManager as unknown as { playerSecrets: Map<string, Map<string, string>> }).playerSecrets.get('HUSH')!.get('v2');
    await pass(150, () => c.v2.send({ type: 'room:join', user: { id: 'v2', name: 'v2' }, playerSecret: secret }));
    await draw();
    await pass(400);
  };
  /** Runs `fn` with the villager's screen watched: nothing on the wire, nothing on the screen may move. */
  const unseen = async (what: string, fn: () => Promise<unknown>) => {
    await pass(HOLD);
    const before = { wire: wire.length, shown: shown.length };
    await pass(HOLD, fn);
    assert.deepEqual(wire.slice(before.wire), [], `${what}: something went over the villager's wire`);
    assert.deepEqual(shown.slice(before.shown), [], `${what}: the villager's screen changed`);
  };

  await draw();
  await at('day_discussion');
  // The positive control: somebody in the village is heard and lit.
  const quiet = await (async () => {
    let stop!: () => void;
    await pass(700, async () => void (stop = await c.v2.talk(false)));
    return stop;
  })();
  assert.deepEqual(voice.speakers, ['v2'], 'the village is heard, so the watch below is not blind');
  await pass(0, quiet);

  await unseen('a Wolf talking on the pack tab by day', async () => void (await c.w1.talk(true)));
  await unseen('the other Wolf answering', async () => void (await c.w2.talk(true)));

  // Somebody just dead: the death itself is public, what the ghost then says is not.
  player('g1').isAlive = false;
  player('w2').isAlive = false;
  talking.clear();
  await at('day_discussion');
  await unseen('a villager just dead, talking as a ghost', async () => void (await c.g1.talk(false)));
  await unseen('a Wolf just dead, talking as a ghost', async () => void (await c.w2.talk(false)));

  // Nightfall: the villager's link closes, the pack and the ghosts talk on, then dawn.
  talking.clear();
  await at('night');
  await unseen('the pack at night', async () => void (await c.w1.talk(true)));
  await unseen('a ghost at night', async () => void (await c.g1.talk(false)));
  assert.deepEqual(voice.speakers, []);
  talking.clear();

  // The Cursed turns in the night: the next day he is a Wolf the pack does not have yet, then he is one of them.
  player('c1').roleId = 'werewolf' as never;
  match().cursedWolfSince = { c1: match().round };
  await at('day_discussion');
  assert.equal((await c.c1.sfu(true, 'session')).ok, false, 'just turned: no pack link yet');
  await unseen('the pack on the morning somebody turned', async () => void (await c.w1.talk(true)));
  match().round += 1;
  talking.clear();
  await at('day_discussion');
  await unseen('the newly turned Wolf talking to the pack', async () => void (await c.c1.talk(true)));

  await act(async () => root.unmount());
  core.closeAll();
  globalThis.fetch = realFetch;
});
