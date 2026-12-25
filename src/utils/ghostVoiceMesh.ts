import { normalizeClientCode, realtimeClient, type ServerWsEvent } from './realtimeClient';
import { sound } from './sound';

export type VoiceChannelKind = 'living' | 'ghost' | 'wolf';

export interface VoicePeerInfo {
  userId: string;
  name: string;
  hasAudio?: boolean;
  publishId?: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

/** `links`: how many voice links a client may hold on this server (1 on servers from before the second one). */
export type VoiceIceConfig = { mode: 'sfu' | 'mesh'; iceServers: RTCIceServer[]; links: number };

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = RTC_CONFIG.iceServers ?? [];

/**
 * Only the server decides the mode: null means "no answer", never a guessed 'mesh' (a lone mesh phone in an
 * SFU room hears nobody). `timeoutMs` Infinity keeps asking (after 1s, 2s, 4s, then every 5s) until answered
 * or cancelled: a request fails to send, or goes unanswered while the socket is still rebinding to its room.
 */
export async function fetchVoiceIceConfig(
  roomCode: string,
  timeoutMs = 2000,
  onCancel?: (cancel: () => void) => void
): Promise<VoiceIceConfig | null> {
  const normalizedRoom = normalizeClientCode(roomCode);
  if (!normalizedRoom) return null;

  let finish!: (res: VoiceIceConfig | null) => void;
  const answer = new Promise<VoiceIceConfig | null>((resolve) => {
    finish = resolve;
  });
  onCancel?.(() => finish(null));
  const unsubscribe = realtimeClient.subscribe((evt) => {
    if (evt.type === 'room:voice_ice' && normalizeClientCode(evt.code) === normalizedRoom) {
      finish({
        mode: evt.mode === 'sfu' ? 'sfu' : 'mesh',
        iceServers: Array.isArray(evt.iceServers) && evt.iceServers.length > 0 ? evt.iceServers : DEFAULT_ICE_SERVERS,
        links: Number(evt.links) || 1,
      });
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  const ask = () => {
    const sent = realtimeClient.requestVoiceIce(roomCode);
    if (timeoutMs === Infinity) {
      timer = setTimeout(ask, delay);
      delay = Math.min(delay * 2, 5000);
    } else if (!sent) finish(null);
    else timer = setTimeout(() => finish(null), timeoutMs);
  };
  ask();
  try {
    return await answer;
  } finally {
    clearTimeout(timer);
    unsubscribe();
  }
}

/**
 * Calls `onRebound` when the room socket was lost and the server has seated us again. It dropped our voice
 * session with the old socket, and a short drop changes neither the socket status nor the transport.
 */
export function watchRoomRebind(onRebound: () => void): () => void {
  let wasUp = false;
  let lost = false;
  const offDown = realtimeClient.subscribeRoomDown((down) => {
    if (!down) wasUp = true;
    else if (wasUp) lost = true;
  });
  const offEvents = realtimeClient.subscribe((evt) => {
    if (evt.type !== 'room:joined' || !lost) return;
    lost = false;
    onRebound();
  });
  return () => {
    offDown();
    offEvents();
  };
}

/** The village under a private voice: about a quarter. */
const DUCK_VOLUME = 0.25;
const SPEAKING_LEVEL = 0.03;
const lastRtp = new WeakMap<RTCRtpReceiver, number>();

type Meter = { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; samples: Float32Array<ArrayBuffer> };
const meters = new Map<MediaStreamTrack, Meter>();

/** RMS of what a received track carries now, read off the track and never played. Null: no way to tell. */
function trackLevel(track: MediaStreamTrack): number | null {
  const ctx = sound.audioContext();
  if (!ctx || ctx.state !== 'running') return null;
  let meter = meters.get(track);
  if (!meter) {
    try {
      const source = ctx.createMediaStreamSource(new MediaStream([track]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 8192; // ~170 ms, longer than the gap between two reads: no syllable falls between
      source.connect(analyser);
      meter = { source, analyser, samples: new Float32Array(analyser.fftSize) };
      meters.set(track, meter);
    } catch {
      return null;
    }
  }
  meter.analyser.getFloatTimeDomainData(meter.samples);
  let sum = 0;
  for (const v of meter.samples) sum += v * v;
  return Math.sqrt(sum / meter.samples.length);
}

function releaseMeters(audio: HTMLAudioElement): void {
  for (const track of (audio.srcObject as MediaStream | null)?.getAudioTracks?.() ?? []) {
    meters.get(track)?.source.disconnect();
    meters.delete(track);
  }
}

/** Whether this receiver is carrying a voice right now. */
export async function isHeard(receiver: RTCRtpReceiver): Promise<boolean> {
  let level = 0;
  const source = receiver.getSynchronizationSources?.()[0];
  if (source?.audioLevel !== undefined) {
    // The entry outlives the packets by seconds: an unmoved timestamp means nothing new arrived.
    if (lastRtp.get(receiver) === source.rtpTimestamp) return false;
    lastRtp.set(receiver, source.rtpTimestamp);
    level = source.audioLevel;
  } else {
    // Cloudflare's SFU forwards no level in its packets, and Chrome's stats then stay at 0: measure the track.
    const measured = receiver.track ? trackLevel(receiver.track) : null;
    if (measured !== null) level = measured;
    else {
      (await receiver.getStats?.())?.forEach((r) => {
        if (r.type === 'inbound-rtp') level = Math.max(level, r.audioLevel ?? 0);
      });
    }
  }
  return level > SPEAKING_LEVEL;
}

const UNLOCK_GESTURE_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'touchend', 'click'] as const;

export class RemoteAudioPlayback {
  private elements = new Map<string, HTMLAudioElement>();
  // Local-only mute per speaker (keyed like `elements`); survives re-pulls of the same peer.
  private mutedKeys = new Set<string>();
  private blocked = false;
  private gestureBound = false;
  private disposed = false;
  private volume = 1;
  private ducked = false;
  private silenced = false;
  private ramp: ReturnType<typeof setInterval> | null = null;
  private onAudioBlockedChange?: (blocked: boolean) => void;

  constructor(onAudioBlockedChange?: (blocked: boolean) => void) {
    this.onAudioBlockedChange = onAudioBlockedChange;
  }

  private handleGesture = () => {
    this.unlock();
  };

  private bindGestureListeners() {
    if (
      this.gestureBound ||
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function'
    ) {
      return;
    }
    this.gestureBound = true;
    for (const evt of UNLOCK_GESTURE_EVENTS) {
      window.addEventListener(evt, this.handleGesture, { passive: true });
    }
  }

  private unbindGestureListeners() {
    if (
      !this.gestureBound ||
      typeof window === 'undefined' ||
      typeof window.removeEventListener !== 'function'
    ) {
      return;
    }
    this.gestureBound = false;
    for (const evt of UNLOCK_GESTURE_EVENTS) {
      window.removeEventListener(evt, this.handleGesture);
    }
  }

  private setBlocked(next: boolean) {
    if (next) this.bindGestureListeners();
    else this.unbindGestureListeners();
    if (this.blocked === next) return;
    this.blocked = next;
    this.onAudioBlockedChange?.(next);
  }

  play(key: string, stream: MediaStream): void {
    if (this.disposed || typeof document === 'undefined') return;
    let audio = this.elements.get(key);
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      if (audio.style) audio.style.display = 'none';
      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(audio);
      }
      this.elements.set(key, audio);
    }
    this.apply(key, audio);
    if (audio.srcObject !== stream) {
      releaseMeters(audio);
      audio.srcObject = stream;
    }
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(
        () => {
          if (!this.disposed && this.blocked) {
            this.unlock();
          }
        },
        (err: unknown) => {
          if (this.disposed) return;
          // AbortError = srcObject swapped mid-play (benign): retry shortly instead of showing the tap-to-unmute prompt.
          if ((err as { name?: string } | null)?.name === 'AbortError') {
            setTimeout(() => !this.disposed && this.elements.get(key) === audio && this.play(key, stream), 150);
            return;
          }
          this.setBlocked(true);
        }
      );
    }
  }

  /** Periodic safety net: iOS/Android pause <audio> on interruptions without telling us. */
  resumePaused(): void {
    if (this.disposed) return;
    for (const audio of this.elements.values()) {
      if (audio.paused && audio.srcObject) {
        audio.play?.().catch(() => this.setBlocked(true));
      }
    }
  }

  setMuted(key: string, muted: boolean): void {
    if (muted) this.mutedKeys.add(key);
    else this.mutedKeys.delete(key);
    const audio = this.elements.get(key);
    if (audio) this.apply(key, audio);
  }

  private apply(key: string, audio: HTMLAudioElement): void {
    audio.volume = this.volume;
    // iOS ignores `volume` (it stays 1): there a lowered voice is cut altogether.
    audio.muted = this.silenced || this.mutedKeys.has(key) || (this.ducked && audio.volume > DUCK_VOLUME + 0.01);
  }

  private applyAll(): void {
    for (const [key, audio] of this.elements) this.apply(key, audio);
  }

  /** Down at once, back up over about 600 ms. */
  setDucked(ducked: boolean): void {
    if (this.ducked === ducked || this.disposed) return;
    this.ducked = ducked;
    if (this.ramp !== null) clearInterval(this.ramp);
    this.ramp = null;
    if (ducked) this.volume = DUCK_VOLUME;
    else {
      this.ramp = setInterval(() => {
        this.volume = Math.min(1, this.volume + 0.075);
        this.applyAll();
        if (this.volume < 1) return;
        clearInterval(this.ramp!);
        this.ramp = null;
      }, 60);
    }
    this.applyAll();
  }

  /** Nothing from this link reaches the loudspeaker (an open mic would send it on). */
  setSilenced(silenced: boolean): void {
    this.silenced = silenced;
    this.applyAll();
  }

  isMuted(key: string): boolean {
    return this.mutedKeys.has(key);
  }

  unlock(): void {
    if (this.disposed) return;
    const list = Array.from(this.elements.values());
    if (list.length === 0) {
      this.setBlocked(false);
      return;
    }
    let anyFailed = false;
    let remaining = list.length;
    const done = () => {
      remaining -= 1;
      if (remaining === 0 && !this.disposed) {
        this.setBlocked(anyFailed);
      }
    };
    for (const audio of list) {
      try {
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(done, () => {
            anyFailed = true;
            done();
          });
        } else {
          done();
        }
      } catch {
        anyFailed = true;
        done();
      }
    }
  }

  remove(key: string): void {
    const audio = this.elements.get(key);
    if (!audio) return;
    try {
      audio.pause?.();
    } catch {
      // ignore
    }
    releaseMeters(audio);
    audio.srcObject = null;
    try {
      audio.remove?.();
    } catch {
      // ignore
    }
    this.elements.delete(key);
  }

  dispose(): void {
    this.disposed = true;
    if (this.ramp !== null) clearInterval(this.ramp);
    this.unbindGestureListeners();
    for (const key of Array.from(this.elements.keys())) {
      this.remove(key);
    }
    if (this.blocked) {
      this.blocked = false;
      this.onAudioBlockedChange?.(false);
    }
  }
}

/**
 * Lightweight WebRTC P2P voice mesh scoped strictly to a server-verified voice channel
 * ('ghost' or 'living'). Signaling travels over the existing /ws connection and the server
 * enforces channel isolation so living players never receive ghost audio offers or streams.
 */
export class RoomVoiceMesh {
  private roomCode: string;
  private localUserId: string;
  private channel: VoiceChannelKind;
  private side: boolean;
  /** The server has listed us in our channel. */
  private joined = false;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audioSenders = new Map<string, RTCRtpSender>();
  // One SDP/ICE operation at a time per peer: overlapping offers/answers/candidates caused glare and dropped early candidates.
  private peerQueues = new Map<string, Promise<void>>();
  /** Peers that got our track while an offer was pending, so it is not in that exchange. */
  private owedOffers = new Set<string>();
  private audioPlayback: RemoteAudioPlayback;
  private unsubscribeWs: (() => void) | null = null;
  private onPeersChange?: (peers: VoicePeerInfo[]) => void;
  private activePeers = new Map<string, VoicePeerInfo>();
  private rtcConfig: RTCConfiguration = RTC_CONFIG;
  private hasInitialIceServers = false;
  private abortIceWait: (() => void) | null = null;
  private closed = false;

  constructor(options: {
    roomCode: string;
    localUserId: string;
    channel: VoiceChannelKind;
    side?: boolean;
    onPeersChange?: (peers: VoicePeerInfo[]) => void;
    onAudioBlockedChange?: (blocked: boolean) => void;
    initialIceServers?: RTCIceServer[];
  }) {
    this.side = Boolean(options.side);
    this.roomCode = options.roomCode;
    this.localUserId = options.localUserId;
    this.channel = options.channel;
    this.onPeersChange = options.onPeersChange;
    this.audioPlayback = new RemoteAudioPlayback(options.onAudioBlockedChange);
    if (Array.isArray(options.initialIceServers) && options.initialIceServers.length > 0) {
      this.rtcConfig = { iceServers: options.initialIceServers };
      this.hasInitialIceServers = true;
    }
  }

  setPeerMuted(userId: string, muted: boolean): void {
    this.audioPlayback.setMuted(userId, muted);
  }

  unlockAudio(): void {
    this.audioPlayback.unlock();
  }

  setDucked(ducked: boolean): void {
    this.audioPlayback.setDucked(ducked);
  }

  setSilenced(silenced: boolean): void {
    this.audioPlayback.setSilenced(silenced);
  }

  /** Whether what we say reaches the others: listed by the server, and linked to at least one of them if any. */
  isLive(): boolean {
    if (this.closed || !this.joined) return false;
    return this.activePeers.size === 0 || [...this.peers.values()].some((pc) => pc.connectionState === 'connected');
  }

  /** Who is audible right now (not counting those muted here). */
  async heard(): Promise<string[]> {
    const names: string[] = [];
    for (const [uid, pc] of this.peers) {
      if (this.audioPlayback.isMuted(uid)) continue;
      for (const receiver of pc.getReceivers?.() ?? []) {
        if (await isHeard(receiver)) names.push(uid);
      }
    }
    return names;
  }

  isHealthy(): boolean {
    if (this.closed) return false;
    for (const pc of this.peers.values()) {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') return false;
    }
    return true;
  }

  async start(stream: MediaStream | null): Promise<void> {
    if (this.closed) return;
    this.localStream = stream;
    if (!this.hasInitialIceServers) {
      const cfg = await fetchVoiceIceConfig(this.roomCode, 2000, (cancel) => {
        this.abortIceWait = cancel;
      });
      this.abortIceWait = null;
      if (!this.closed && cfg) {
        this.rtcConfig = { iceServers: cfg.iceServers };
      }
    }
    if (this.closed) return;
    this.unsubscribeWs = realtimeClient.subscribe((evt) => this.handleWsEvent(evt));
    realtimeClient.joinVoiceChannel(this.roomCode, this.channel, this.side);
  }

  setStream(stream: MediaStream | null): void {
    this.localStream = stream;
    if (stream) {
      this.unlockAudio();
    }
    if (this.closed) return;
    const audioTrack = stream?.getAudioTracks()[0] ?? null;
    for (const [peerId, pc] of this.peers.entries()) {
      const sender =
        this.audioSenders.get(peerId) ??
        pc.getSenders().find((s) => s.track?.kind === 'audio') ??
        null;
      if (!audioTrack) {
        if (sender) {
          void sender.replaceTrack(null).catch(() => {});
        }
        continue;
      }
      if (sender) {
        this.audioSenders.set(peerId, sender);
        void sender.replaceTrack(audioTrack).catch(() => {});
      } else if (stream) {
        try {
          const added = pc.addTrack(audioTrack, stream);
          this.audioSenders.set(peerId, added);
          if (pc.signalingState === 'stable') {
            void this.initiateOffer(peerId);
          } else {
            this.owedOffers.add(peerId); // an exchange is under way: offer this track once it has settled
          }
        } catch {
          // ignore track add error on closed peer
        }
      }
    }
  }

  private emitPeers() {
    this.onPeersChange?.(Array.from(this.activePeers.values()));
  }

  private handleWsEvent(event: ServerWsEvent) {
    if (this.closed) return;

    if (event.type === 'room:voice_peers') {
      if (event.code !== this.roomCode || event.channel !== this.channel) return;
      this.joined = true;
      const incomingIds = new Set<string>();
      for (const peer of event.peers) {
        if (peer.userId === this.localUserId) continue;
        incomingIds.add(peer.userId);
        this.activePeers.set(peer.userId, peer);
        // Deterministic offer initiator prevents WebRTC glare
        if (this.localUserId < peer.userId && !this.peers.has(peer.userId)) {
          void this.initiateOffer(peer.userId);
        }
      }
      for (const existingId of Array.from(this.activePeers.keys())) {
        if (!incomingIds.has(existingId)) {
          this.activePeers.delete(existingId);
          this.closePeer(existingId);
        }
      }
      this.emitPeers();
      return;
    }

    if (event.type === 'room:voice_signal') {
      if (event.code !== this.roomCode || event.channel !== this.channel) return;
      if (event.fromUserId === this.localUserId) return;
      void this.handleSignal(event.fromUserId, event.signal);
    }
  }

  private ensurePeerConnection(remoteUserId: string): RTCPeerConnection | null {
    if (typeof RTCPeerConnection === 'undefined') return null;
    const existing = this.peers.get(remoteUserId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(this.rtcConfig);
    this.peers.set(remoteUserId, pc);

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        try {
          const sender = pc.addTrack(track, this.localStream);
          this.audioSenders.set(remoteUserId, sender);
        } catch {
          // ignore
        }
      }
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && !this.closed) {
        realtimeClient.sendVoiceSignal(this.roomCode, this.channel, remoteUserId, {
          kind: 'ice',
          candidate: e.candidate.toJSON(),
        }, this.side);
      }
    };

    pc.ontrack = (e) => {
      if (this.closed) return;
      const stream =
        e.streams[0] ?? (typeof MediaStream !== 'undefined' ? new MediaStream([e.track]) : null);
      if (!stream) return;
      this.audioPlayback.play(remoteUserId, stream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closePeer(remoteUserId);
        // Re-dial a dead link (the deterministic initiator only) instead of staying silent until the next roster change.
        if (!this.closed && this.activePeers.has(remoteUserId) && this.localUserId < remoteUserId) {
          setTimeout(() => {
            if (!this.closed && this.activePeers.has(remoteUserId) && !this.peers.has(remoteUserId)) {
              void this.initiateOffer(remoteUserId);
            }
          }, 1000);
        }
      }
    };

    return pc;
  }

  private enqueuePeerOp(remoteUserId: string, fn: () => Promise<void>): Promise<void> {
    const next = (this.peerQueues.get(remoteUserId) ?? Promise.resolve()).then(async () => {
      if (!this.closed) await fn();
    });
    this.peerQueues.set(
      remoteUserId,
      next.catch(() => {})
    );
    return next;
  }

  private initiateOffer(remoteUserId: string): Promise<void> {
    return this.enqueuePeerOp(remoteUserId, () => this.doInitiateOffer(remoteUserId));
  }

  private async doInitiateOffer(remoteUserId: string): Promise<void> {
    const pc = this.ensurePeerConnection(remoteUserId);
    if (!pc) return;
    if (pc.signalingState && pc.signalingState !== 'stable') return;
    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      realtimeClient.sendVoiceSignal(this.roomCode, this.channel, remoteUserId, {
        kind: 'offer',
        sdp: offer,
      }, this.side);
    } catch {
      // ignore negotiation errors in restricted browsers
    }
  }

  private handleSignal(
    remoteUserId: string,
    signal: { kind: 'offer' | 'answer' | 'ice'; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  ): Promise<void> {
    return this.enqueuePeerOp(remoteUserId, () => this.doHandleSignal(remoteUserId, signal));
  }

  private async doHandleSignal(
    remoteUserId: string,
    signal: { kind: 'offer' | 'answer' | 'ice'; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  ): Promise<void> {
    const pc = this.ensurePeerConnection(remoteUserId);
    if (!pc) return;
    try {
      if (signal.kind === 'offer' && signal.sdp) {
        // Perfect-negotiation glare rule: the lower id is impolite and ignores a colliding offer; the higher id yields (implicit rollback).
        if (pc.signalingState && pc.signalingState !== 'stable' && this.localUserId < remoteUserId) return;
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        realtimeClient.sendVoiceSignal(this.roomCode, this.channel, remoteUserId, {
          kind: 'answer',
          sdp: answer,
        }, this.side);
      } else if (signal.kind === 'answer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      } else if (signal.kind === 'ice' && signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
      if (signal.kind !== 'ice' && pc.signalingState === 'stable' && this.owedOffers.delete(remoteUserId)) {
        await this.doInitiateOffer(remoteUserId);
      }
    } catch {
      // ignore stale ICE/SDP errors
    }
  }

  private closePeer(remoteUserId: string) {
    const pc = this.peers.get(remoteUserId);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      this.peers.delete(remoteUserId);
    }
    this.audioSenders.delete(remoteUserId);
    this.owedOffers.delete(remoteUserId);
    this.peerQueues.delete(remoteUserId);
    this.audioPlayback.remove(remoteUserId);
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    this.abortIceWait?.();
    realtimeClient.leaveVoiceChannel(this.roomCode, this.side);
    if (this.unsubscribeWs) {
      this.unsubscribeWs();
      this.unsubscribeWs = null;
    }
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.audioPlayback.dispose();
    this.activePeers.clear();
  }
}
