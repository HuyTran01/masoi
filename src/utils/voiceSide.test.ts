import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteAudioPlayback } from './ghostVoiceMesh.ts';
import { SfuVoice } from './sfuVoice.ts';
import { realtimeClient, type ServerWsEvent } from './realtimeClient.ts';

/** `fixed`: a browser that ignores `volume`, as iOS does. */
function playback(fixed = false) {
  const made: Array<{ muted: boolean; volume: number }> = [];
  Object.assign(globalThis, {
    window: globalThis,
    document: {
      createElement: () => {
        let volume = 1;
        const audio = {
          muted: false,
          setAttribute() {},
          play: () => undefined,
          pause() {},
          get volume() {
            return volume;
          },
          set volume(v: number) {
            if (!fixed) volume = v;
          },
        };
        made.push(audio);
        return audio;
      },
    },
  });
  return { player: new RemoteAudioPlayback(), made };
}

test('the village drops to a quarter at once and comes back gently', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { player, made } = playback();
  player.play('a', {} as MediaStream);
  player.setDucked(true);
  player.play('b', {} as MediaStream); // pulled while ducked
  assert.deepEqual(made.map((a) => [a.volume, a.muted]), [[0.25, false], [0.25, false]]);
  player.setDucked(false);
  t.mock.timers.tick(120);
  assert.ok(made[0].volume > 0.25 && made[0].volume < 1, 'not at once');
  t.mock.timers.tick(600);
  assert.equal(made[0].volume, 1);
  player.dispose();
});

test('where volume cannot be set the lowered village is cut, and held-back sound stays off', () => {
  const { player, made } = playback(true);
  player.play('a', {} as MediaStream);
  player.setDucked(true);
  assert.equal(made[0].muted, true);
  player.setDucked(false);
  assert.equal(made[0].muted, false);
  player.setSilenced(true);
  player.setMuted('a', false);
  assert.equal(made[0].muted, true);
  player.setSilenced(false);
  assert.equal(made[0].muted, false);
  player.dispose();
});

/** A second-link session against a server that answers `channel` (or says nothing about it). */
async function sideSession(t: import('node:test').TestContext, confirmed: string | undefined) {
  const ops: string[] = [];
  let listener: (evt: ServerWsEvent) => void = () => {};
  class Pc {
    connectionState = 'connected';
    iceGatheringState = 'complete';
    signalingState = 'stable';
    localDescription = { type: 'offer', sdp: 'v=0' };
    addTransceiver() {
      ops.push('attach');
      return { mid: '0', sender: { track: null, replaceTrack: async () => {} } };
    }
    createOffer = async () => this.localDescription;
    setLocalDescription = async () => {};
    setRemoteDescription = async () => {};
    close() {}
  }
  Object.assign(globalThis, { window: globalThis, RTCPeerConnection: Pc });
  t.mock.method(realtimeClient, 'subscribe', (fn: typeof listener) => ((listener = fn), () => {}));
  t.mock.method(realtimeClient, 'sendSfuOp', (code: string, p: { reqId: string; op: string }, side?: boolean) => {
    ops.push(`${side ? 'side' : 'main'} ${p.op}`);
    queueMicrotask(() => listener({ type: 'room:sfu_result', code, reqId: p.reqId, ok: true, channel: confirmed, sdp: p.op === 'publish' ? { type: 'answer', sdp: 'v=0' } : undefined } as ServerWsEvent));
    return true;
  });
  t.mock.method(realtimeClient, 'joinVoiceChannel', (_: string, channel: string, side?: boolean) => void ops.push(`${side ? 'side' : 'main'} join ${channel}`));
  t.mock.method(realtimeClient, 'leaveVoiceChannel', (_: string, side?: boolean) => void ops.push(`${side ? 'side' : 'main'} leave`));
  const voice = new SfuVoice({ roomCode: 'RM01', localUserId: 'me', channel: 'wolf', side: true, initialIceServers: [{ urls: 'stun:x' }] });
  const track = { kind: 'audio', readyState: 'live', enabled: true };
  await voice.start({ getAudioTracks: () => [track] } as unknown as MediaStream);
  const live = voice.isLive();
  voice.stop();
  return { ops, live };
}

test('the pack link attaches the mic only after the server names the channel, and closes only itself', async (t) => {
  const { ops, live } = await sideSession(t, 'wolf');
  assert.deepEqual(ops, ['side session', 'side join wolf', 'attach', 'side publish', 'side close', 'side leave']);
  assert.equal(live, true);
});

test('a server that does not name the channel gets no audio on the pack link', async (t) => {
  const { ops, live } = await sideSession(t, undefined);
  assert.ok(ops.includes('side session'));
  assert.deepEqual(ops.filter((o) => !['side session', 'side close', 'side leave'].includes(o)), [], 'no join, no track, no publish');
  assert.equal(live, false);
});
