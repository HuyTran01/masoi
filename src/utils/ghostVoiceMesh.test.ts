import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomVoiceMesh } from './ghostVoiceMesh.ts';
import { realtimeClient, type ServerWsEvent } from './realtimeClient.ts';

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

test('mesh: a mic opened while our offer is still waiting for its answer is offered again once it lands', async (t) => {
  let say: (evt: ServerWsEvent) => void = () => {};
  const offers: string[] = [];
  t.mock.method(realtimeClient, 'subscribe', (fn: typeof say) => ((say = fn), () => {}));
  t.mock.method(realtimeClient, 'joinVoiceChannel', () => {});
  t.mock.method(realtimeClient, 'leaveVoiceChannel', () => {});
  t.mock.method(realtimeClient, 'sendVoiceSignal', (_c: string, _ch: string, _to: string, signal: { kind: string; sdp?: { sdp?: string } }) => {
    if (signal.kind === 'offer') offers.push(signal.sdp!.sdp!);
  });

  class FakePC {
    signalingState = 'stable';
    tracks = 0;
    addTrack() { this.tracks++; return { replaceTrack: async () => {} }; }
    getSenders() { return []; }
    async createOffer() { return { type: 'offer', sdp: `tracks:${this.tracks}` }; }
    async setLocalDescription() { this.signalingState = 'have-local-offer'; }
    async setRemoteDescription() { this.signalingState = 'stable'; }
    close() {}
  }
  const before = { pc: globalThis.RTCPeerConnection, sd: globalThis.RTCSessionDescription };
  Object.assign(globalThis, { RTCPeerConnection: FakePC, RTCSessionDescription: class { constructor(d: object) { Object.assign(this, d); } } });
  t.after(() => Object.assign(globalThis, { RTCPeerConnection: before.pc, RTCSessionDescription: before.sd }));

  const mesh = new RoomVoiceMesh({ roomCode: 'RM01', localUserId: 'a', channel: 'living', initialIceServers: [{ urls: 'stun:x' }] });
  await mesh.start(null);
  say({ type: 'room:voice_peers', code: 'RM01', channel: 'living', peers: [{ userId: 'b', name: 'B' }] } as ServerWsEvent);
  await settle();
  assert.deepEqual(offers, ['tracks:0']);

  const track = { kind: 'audio' };
  mesh.setStream({ getAudioTracks: () => [track] } as unknown as MediaStream);
  await settle();
  assert.equal(offers.length, 1, 'no second offer on top of the pending one');

  say({ type: 'room:voice_signal', code: 'RM01', channel: 'living', fromUserId: 'b', signal: { kind: 'answer', sdp: { type: 'answer', sdp: 'x' } } } as ServerWsEvent);
  await settle();
  assert.deepEqual(offers, ['tracks:0', 'tracks:1']);
  mesh.stop();
});

test('mesh: a mic opened while our offer is still being applied is not lost either', async (t) => {
  let say: (evt: ServerWsEvent) => void = () => {};
  const offers: string[] = [];
  t.mock.method(realtimeClient, 'subscribe', (fn: typeof say) => ((say = fn), () => {}));
  t.mock.method(realtimeClient, 'joinVoiceChannel', () => {});
  t.mock.method(realtimeClient, 'leaveVoiceChannel', () => {});
  t.mock.method(realtimeClient, 'sendVoiceSignal', (_c: string, _ch: string, _to: string, signal: { kind: string; sdp?: { sdp?: string } }) => {
    if (signal.kind === 'offer') offers.push(signal.sdp!.sdp!);
  });

  let apply!: () => void;
  const applied = new Promise<void>((r) => (apply = r));
  class FakePC {
    signalingState = 'stable';
    tracks = 0;
    addTrack() { this.tracks++; return { replaceTrack: async () => {} }; }
    getSenders() { return []; }
    async createOffer() { return { type: 'offer', sdp: `tracks:${this.tracks}` }; }
    async setLocalDescription() { await applied; this.signalingState = 'have-local-offer'; }
    async setRemoteDescription() { this.signalingState = 'stable'; }
    close() {}
  }
  const before = { pc: globalThis.RTCPeerConnection, sd: globalThis.RTCSessionDescription };
  Object.assign(globalThis, { RTCPeerConnection: FakePC, RTCSessionDescription: class { constructor(d: object) { Object.assign(this, d); } } });
  t.after(() => Object.assign(globalThis, { RTCPeerConnection: before.pc, RTCSessionDescription: before.sd }));

  const mesh = new RoomVoiceMesh({ roomCode: 'RM01', localUserId: 'a', channel: 'living', initialIceServers: [{ urls: 'stun:x' }] });
  await mesh.start(null);
  say({ type: 'room:voice_peers', code: 'RM01', channel: 'living', peers: [{ userId: 'b', name: 'B' }] } as ServerWsEvent);
  await settle();
  assert.deepEqual(offers, [], 'the first offer is created but not applied: the state still reads stable');

  const track = { kind: 'audio' };
  mesh.setStream({ getAudioTracks: () => [track] } as unknown as MediaStream);
  await settle();
  apply();
  await settle();
  assert.deepEqual(offers, ['tracks:0'], 'no second offer on top of the pending one');

  say({ type: 'room:voice_signal', code: 'RM01', channel: 'living', fromUserId: 'b', signal: { kind: 'answer', sdp: { type: 'answer', sdp: 'x' } } } as ServerWsEvent);
  await settle();
  assert.deepEqual(offers, ['tracks:0', 'tracks:1']);
  mesh.stop();
});
