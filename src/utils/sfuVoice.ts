import { normalizeClientCode, realtimeClient, type ServerWsEvent } from './realtimeClient';
import {
  fetchVoiceIceConfig,
  type VoiceChannelKind,
  type VoicePeerInfo,
} from './ghostVoiceMesh';

type SfuResultEvent = Extract<ServerWsEvent, { type: 'room:sfu_result' }>;

const SFU_REQUEST_TIMEOUT_MS = 8000;
const ICE_GATHERING_TIMEOUT_MS = 1500;

export function enableOpusDtx(sdp: string): string {
  if (/usedtx=1/i.test(sdp)) return sdp;
  return sdp.replace(/useinbandfec=1/g, 'useinbandfec=1;usedtx=1');
}

function extractFirstMid(sdp?: string): string | undefined {
  if (!sdp) return undefined;
  const match = sdp.match(/^a=mid:([^\r\n]+)/m);
  return match?.[1]?.trim() || undefined;
}

/**
 * Cloudflare Realtime SFU voice client matching RoomVoiceMesh's public API.
 * Uses a single RTCPeerConnection per user, enables Opus DTX, serializes all
 * SDP negotiations, and relies strictly on server-verified channel isolation.
 */
export class SfuVoice {
  private roomCode: string;
  private normalizedRoomCode: string;
  private localUserId: string;
  private channel: VoiceChannelKind;
  private localStream: MediaStream | null = null;
  private initialIceServers: RTCIceServer[] | null = null;
  private pc: RTCPeerConnection | null = null;
  private sendTransceiver: RTCRtpTransceiver | null = null;
  private unsubscribeWs: (() => void) | null = null;
  private onPeersChange?: (peers: VoicePeerInfo[]) => void;

  private activePeers = new Map<string, VoicePeerInfo>();
  private midToUserId = new Map<string, string>();
  private pulledUsers = new Set<string>();
  private audioElements = new Map<string, HTMLAudioElement>();
  private pendingRequests = new Map<
    string,
    {
      resolve: (res: SfuResultEvent) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private pendingWaitCleanups = new Set<() => void>();
  private opQueue: Promise<void> = Promise.resolve();
  private reqSeq = 0;
  private closed = false;

  constructor(options: {
    roomCode: string;
    localUserId: string;
    channel: VoiceChannelKind;
    onPeersChange?: (peers: VoicePeerInfo[]) => void;
    initialIceServers?: RTCIceServer[];
  }) {
    this.roomCode = options.roomCode;
    this.normalizedRoomCode = normalizeClientCode(options.roomCode);
    this.localUserId = options.localUserId;
    this.channel = options.channel;
    this.onPeersChange = options.onPeersChange;
    if (Array.isArray(options.initialIceServers) && options.initialIceServers.length > 0) {
      this.initialIceServers = options.initialIceServers;
    }
  }

  private enqueueOp(fn: () => Promise<void>): Promise<void> {
    const next = this.opQueue.then(async () => {
      if (this.closed) return;
      await fn();
    });
    this.opQueue = next.catch(() => {});
    return next;
  }

  private waitForIceGathering(pc: RTCPeerConnection, maxMs = ICE_GATHERING_TIMEOUT_MS): Promise<void> {
    if (
      this.closed ||
      !pc.iceGatheringState ||
      pc.iceGatheringState === 'complete' ||
      typeof pc.addEventListener !== 'function'
    ) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        this.pendingWaitCleanups.delete(cleanup);
        if (timer !== null) clearTimeout(timer);
        if (typeof pc.removeEventListener === 'function') {
          pc.removeEventListener('icegatheringstatechange', onStateChange);
        }
        resolve();
      };
      const onStateChange = () => {
        if (this.closed || pc.iceGatheringState === 'complete') {
          cleanup();
        }
      };
      this.pendingWaitCleanups.add(cleanup);
      pc.addEventListener('icegatheringstatechange', onStateChange);
      if (pc.iceGatheringState === 'complete') {
        cleanup();
        return;
      }
      timer = setTimeout(cleanup, maxMs);
    });
  }

  private sendSfuRequest(payload: {
    op: 'session' | 'pull' | 'renegotiate' | 'close';
    sdp?: RTCSessionDescriptionInit;
    mid?: string;
    userIds?: string[];
  }): Promise<SfuResultEvent> {
    if (this.closed) {
      return Promise.reject(new Error('SFU stopped'));
    }
    const reqId = `sfu_${++this.reqSeq}_${Math.random().toString(36).slice(2, 7)}`;
    return new Promise<SfuResultEvent>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(reqId);
        reject(new Error('SFU request timeout'));
      }, SFU_REQUEST_TIMEOUT_MS);
      this.pendingRequests.set(reqId, { resolve, reject, timer });
      const sent = realtimeClient.sendSfuOp(this.roomCode, { reqId, ...payload });
      if (!sent) {
        clearTimeout(timer);
        this.pendingRequests.delete(reqId);
        reject(new Error('WS unavailable for SFU'));
      }
    });
  }

  async start(stream: MediaStream | null): Promise<void> {
    if (this.closed) return;
    this.localStream = stream;

    let iceServers = this.initialIceServers;
    if (!iceServers || iceServers.length === 0) {
      let cancelIce: (() => void) | null = null;
      const cfg = await fetchVoiceIceConfig(this.roomCode, 2000, (cancel) => {
        cancelIce = cancel;
        this.pendingWaitCleanups.add(cancel);
      });
      if (cancelIce) this.pendingWaitCleanups.delete(cancelIce);
      iceServers = cfg.iceServers;
    }

    if (this.closed || typeof RTCPeerConnection === 'undefined') return;

    this.unsubscribeWs = realtimeClient.subscribe((evt) => this.handleWsEvent(evt));
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    pc.ontrack = (event) => {
      if (this.closed) return;
      const mid = event.transceiver?.mid;
      const userId = mid ? this.midToUserId.get(mid) : undefined;
      if (!userId) return;
      const remoteStream =
        typeof MediaStream !== 'undefined' ? new MediaStream([event.track]) : event.streams?.[0];
      if (!remoteStream) return;
      let audio = this.audioElements.get(userId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        this.audioElements.set(userId, audio);
      }
      audio.srcObject = remoteStream;
      void audio.play().catch(() => {});
    };

    try {
      await this.enqueueOp(async () => {
        if (this.closed || this.pc !== pc) return;
        const audioTrack = this.localStream?.getAudioTracks()[0] ?? null;
        if (audioTrack) {
          const tr = pc.addTransceiver(audioTrack, { direction: 'sendonly' });
          this.sendTransceiver = tr;
          const offer = await pc.createOffer();
          const dtxSdp = offer.sdp ? enableOpusDtx(offer.sdp) : offer.sdp;
          await pc.setLocalDescription({ type: offer.type, sdp: dtxSdp });
          await this.waitForIceGathering(pc, ICE_GATHERING_TIMEOUT_MS);
          if (this.closed || this.pc !== pc) return;
          const localDesc = pc.localDescription ?? { type: offer.type, sdp: dtxSdp };
          const mid = tr.mid ?? extractFirstMid(localDesc.sdp);
          const res = await this.sendSfuRequest({
            op: 'session',
            sdp: localDesc,
            ...(mid ? { mid } : {}),
          });
          if (this.closed || this.pc !== pc) return;
          if (res.sdp) {
            await pc.setRemoteDescription(res.sdp);
          }
        } else {
          await this.sendSfuRequest({ op: 'session' });
        }
        if (this.closed || this.pc !== pc) return;
        realtimeClient.joinVoiceChannel(this.roomCode, this.channel);
      });
    } catch {
      // ignore session init error if stopped or SFU unavailable
    }
  }

  setStream(stream: MediaStream | null): void {
    this.localStream = stream;
    if (this.closed || !this.pc) return;
    const audioTrack = stream?.getAudioTracks()[0] ?? null;
    const sender =
      this.sendTransceiver?.sender ??
      this.pc.getSenders().find((s) => s.track?.kind === 'audio') ??
      null;
    if (!sender) return;
    void this.enqueueOp(async () => {
      if (this.closed) return;
      await sender.replaceTrack(audioTrack).catch(() => {});
    });
  }

  private removePeerAudio(userId: string) {
    const audio = this.audioElements.get(userId);
    if (audio) {
      try {
        audio.pause?.();
      } catch {
        // ignore
      }
      audio.srcObject = null;
      this.audioElements.delete(userId);
    }
    for (const [mid, mappedUserId] of this.midToUserId.entries()) {
      if (mappedUserId === userId) {
        this.midToUserId.delete(mid);
      }
    }
  }

  private async pullNewPeers(userIds: string[]): Promise<void> {
    const pc = this.pc;
    if (this.closed || !pc) return;
    const activeBatch = userIds.filter((uid) => this.activePeers.has(uid));
    if (activeBatch.length === 0) return;

    try {
      const res = await this.sendSfuRequest({ op: 'pull', userIds: activeBatch });
      if (this.closed || this.pc !== pc) return;

      // Map mids before setRemoteDescription so synchronous ontrack handlers can resolve userId
      if (Array.isArray(res.tracks)) {
        for (const tr of res.tracks) {
          if (tr.mid && tr.userId) {
            this.midToUserId.set(tr.mid, tr.userId);
          }
        }
      }

      if (res.requiresImmediateRenegotiation && res.sdp) {
        await pc.setRemoteDescription(res.sdp);
        if (this.closed || this.pc !== pc) return;
        const ans = await pc.createAnswer();
        const dtxSdp = ans.sdp ? enableOpusDtx(ans.sdp) : ans.sdp;
        await pc.setLocalDescription({ type: ans.type, sdp: dtxSdp });
        await this.waitForIceGathering(pc, ICE_GATHERING_TIMEOUT_MS);
        if (this.closed || this.pc !== pc) return;
        const localAns = pc.localDescription ?? { type: ans.type, sdp: dtxSdp };
        await this.sendSfuRequest({ op: 'renegotiate', sdp: localAns });
      }
    } catch {
      for (const uid of activeBatch) {
        this.pulledUsers.delete(uid);
      }
    }
  }

  private handleWsEvent(event: ServerWsEvent) {
    if (this.closed) return;

    if (event.type === 'room:sfu_result') {
      if (normalizeClientCode(event.code) !== this.normalizedRoomCode) return;
      const pending = this.pendingRequests.get(event.reqId);
      if (!pending) return;
      this.pendingRequests.delete(event.reqId);
      clearTimeout(pending.timer);
      if (event.ok) {
        pending.resolve(event);
      } else {
        pending.reject(new Error(event.error || 'SFU request failed'));
      }
      return;
    }

    if (event.type === 'room:voice_peers') {
      if (
        normalizeClientCode(event.code) !== this.normalizedRoomCode ||
        event.channel !== this.channel
      ) {
        return;
      }
      const incomingIds = new Set<string>();
      const toPull: string[] = [];
      for (const peer of event.peers) {
        if (peer.userId === this.localUserId) continue;
        incomingIds.add(peer.userId);
        this.activePeers.set(peer.userId, peer);
        if (!this.pulledUsers.has(peer.userId)) {
          this.pulledUsers.add(peer.userId);
          toPull.push(peer.userId);
        }
      }
      for (const existingId of Array.from(this.activePeers.keys())) {
        if (!incomingIds.has(existingId)) {
          this.activePeers.delete(existingId);
          this.pulledUsers.delete(existingId);
          this.removePeerAudio(existingId);
        }
      }
      this.onPeersChange?.(Array.from(this.activePeers.values()));
      if (toPull.length > 0) {
        void this.enqueueOp(() => this.pullNewPeers(toPull));
      }
    }
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;

    for (const cleanup of Array.from(this.pendingWaitCleanups)) {
      cleanup();
    }
    this.pendingWaitCleanups.clear();

    for (const [reqId, pending] of Array.from(this.pendingRequests.entries())) {
      clearTimeout(pending.timer);
      this.pendingRequests.delete(reqId);
      pending.reject(new Error('SFU stopped'));
    }

    realtimeClient.sendSfuOp(this.roomCode, {
      reqId: `sfu_close_${++this.reqSeq}`,
      op: 'close',
    });
    realtimeClient.leaveVoiceChannel(this.roomCode);

    if (this.unsubscribeWs) {
      this.unsubscribeWs();
      this.unsubscribeWs = null;
    }

    for (const peerId of Array.from(this.audioElements.keys())) {
      this.removePeerAudio(peerId);
    }

    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.sendTransceiver = null;
    this.activePeers.clear();
    this.pulledUsers.clear();
    this.midToUserId.clear();
  }
}
