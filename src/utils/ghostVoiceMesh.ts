import { realtimeClient, type ServerWsEvent } from './realtimeClient';

export type VoiceChannelKind = 'living' | 'ghost' | 'wolf';

export interface VoicePeerInfo {
  userId: string;
  name: string;
  speaking?: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

/**
 * Lightweight WebRTC P2P voice mesh scoped strictly to a server-verified voice channel
 * ('ghost' or 'living'). Signaling travels over the existing /ws connection and the server
 * enforces channel isolation so living players never receive ghost audio offers or streams.
 */
export class RoomVoiceMesh {
  private roomCode: string;
  private localUserId: string;
  private channel: VoiceChannelKind;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audioElements = new Map<string, HTMLAudioElement>();
  private unsubscribeWs: (() => void) | null = null;
  private onPeersChange?: (peers: VoicePeerInfo[]) => void;
  private activePeers = new Map<string, VoicePeerInfo>();
  private rtcConfig: RTCConfiguration = RTC_CONFIG;
  private abortIceWait: (() => void) | null = null;
  private closed = false;

  constructor(options: {
    roomCode: string;
    localUserId: string;
    channel: VoiceChannelKind;
    onPeersChange?: (peers: VoicePeerInfo[]) => void;
  }) {
    this.roomCode = options.roomCode;
    this.localUserId = options.localUserId;
    this.channel = options.channel;
    this.onPeersChange = options.onPeersChange;
  }

  async start(stream: MediaStream | null): Promise<void> {
    if (this.closed) return;
    this.localStream = stream;
    if (
      realtimeClient.getTransportMode() === 'ws' &&
      realtimeClient.getStatus() === 'connected'
    ) {
      const normalizeCode = (c: string) =>
        c.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
      const normalizedRoom = normalizeCode(this.roomCode);
      let unsubIce: (() => void) | null = null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        let settled = false;
        let finish!: (servers: RTCIceServer[] | null) => void;
        const icePromise = new Promise<RTCIceServer[] | null>((resolve) => {
          finish = (servers) => {
            if (settled) return;
            settled = true;
            resolve(servers);
          };
        });
        this.abortIceWait = () => finish(null);
        unsubIce = realtimeClient.subscribe((evt) => {
          if (evt.type === 'room:voice_ice' && normalizeCode(evt.code) === normalizedRoom) {
            finish(
              Array.isArray(evt.iceServers) && evt.iceServers.length > 0
                ? evt.iceServers
                : null
            );
          }
        });
        if (!realtimeClient.requestVoiceIce(this.roomCode)) {
          finish(null);
        } else if (!settled) {
          timeoutId = setTimeout(() => finish(null), 2000);
        }
        const iceServers = await icePromise;
        if (!this.closed && iceServers && iceServers.length > 0) {
          this.rtcConfig = { iceServers };
        }
      } finally {
        this.abortIceWait = null;
        if (timeoutId !== null) clearTimeout(timeoutId);
        if (unsubIce) unsubIce();
      }
    }
    if (this.closed) return;
    this.unsubscribeWs = realtimeClient.subscribe((evt) => this.handleWsEvent(evt));
    realtimeClient.joinVoiceChannel(this.roomCode, this.channel);
  }

  setStream(stream: MediaStream | null): void {
    this.localStream = stream;
    if (!stream) return;
    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack) return;
    for (const pc of this.peers.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
      if (sender) {
        void sender.replaceTrack(audioTrack).catch(() => {});
      } else {
        try {
          pc.addTrack(audioTrack, stream);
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
          pc.addTrack(track, this.localStream);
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
        });
      }
    };

    pc.ontrack = (e) => {
      if (this.closed) return;
      const stream = e.streams[0];
      if (!stream) return;
      let audio = this.audioElements.get(remoteUserId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        this.audioElements.set(remoteUserId, audio);
      }
      audio.srcObject = stream;
      void audio.play().catch(() => {
        // autoplay may require prior gesture
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closePeer(remoteUserId);
      }
    };

    return pc;
  }

  private async initiateOffer(remoteUserId: string): Promise<void> {
    const pc = this.ensurePeerConnection(remoteUserId);
    if (!pc) return;
    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      realtimeClient.sendVoiceSignal(this.roomCode, this.channel, remoteUserId, {
        kind: 'offer',
        sdp: offer,
      });
    } catch {
      // ignore negotiation errors in restricted browsers
    }
  }

  private async handleSignal(
    remoteUserId: string,
    signal: { kind: 'offer' | 'answer' | 'ice'; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
  ): Promise<void> {
    const pc = this.ensurePeerConnection(remoteUserId);
    if (!pc) return;
    try {
      if (signal.kind === 'offer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        realtimeClient.sendVoiceSignal(this.roomCode, this.channel, remoteUserId, {
          kind: 'answer',
          sdp: answer,
        });
      } else if (signal.kind === 'answer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      } else if (signal.kind === 'ice' && signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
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
    const audio = this.audioElements.get(remoteUserId);
    if (audio) {
      audio.srcObject = null;
      this.audioElements.delete(remoteUserId);
    }
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    this.abortIceWait?.();
    realtimeClient.leaveVoiceChannel(this.roomCode);
    if (this.unsubscribeWs) {
      this.unsubscribeWs();
      this.unsubscribeWs = null;
    }
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.activePeers.clear();
  }
}
