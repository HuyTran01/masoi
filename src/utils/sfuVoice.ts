import { normalizeClientCode, realtimeClient, type ServerWsEvent } from './realtimeClient';
import {
  fetchVoiceIceConfig,
  RemoteAudioPlayback,
  type VoiceChannelKind,
  type VoicePeerInfo,
} from './ghostVoiceMesh';

type SfuResultEvent = Extract<ServerWsEvent, { type: 'room:sfu_result' }>;

const SFU_REQUEST_TIMEOUT_MS = 8000;
// Cloudflare SFU is ICE-lite and learns our address from connectivity checks (peer-reflexive), so we never need
// 'complete' gathering: send the SDP once a srflx/relay candidate exists, or after this short cap.
const ICE_GATHERING_TIMEOUT_MS = 1500;
// Never send an offer that carries zero candidates: wait longer for the first one (slow STUN / cold NAT / 4G).
const ICE_NO_CANDIDATE_HARD_CAP_MS = 3500;
// If TURN relay arrives before STUN srflx, wait briefly for srflx so direct UDP wins over ~405ms TURN relay.
const ICE_RELAY_GRACE_MS = 350;
const PULL_RETRY_DELAYS_MS = [400, 1000, 2000, 4000, 4000, 4000, 4000, 4000];
const RECOVERY_DELAYS_MS = [0, 800, 2000, 4000, 8000, 8000];
const CONNECT_WATCHDOG_MS = 10_000;
const DISCONNECTED_GRACE_MS = 4000;
const RECONCILE_MS = 3000;

function candidateType(c: { type?: string | null; candidate?: string } | null | undefined): string | null {
  if (!c) return null;
  if (c.type) return c.type;
  const match = (c.candidate ?? '').match(/\styp (\S+)\b/);
  return match?.[1] ?? null;
}

export function isRoutableCandidate(c: { type?: string | null; candidate?: string } | null | undefined): boolean {
  const type = candidateType(c);
  return type === 'srflx' || type === 'relay';
}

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
 * SDP negotiations, supports listen-only -> publisher upgrade via op:'publish',
 * and relies strictly on server-verified channel isolation.
 */
export class SfuVoice {
  private roomCode: string;
  private normalizedRoomCode: string;
  private localUserId: string;
  private channel: VoiceChannelKind;
  private localStream: MediaStream | null = null;
  private initialIceServers: RTCIceServer[] | null = null;
  private resolvedIceServers: RTCIceServer[] = [];
  private recoveryAttempts = 0;
  private recoveryTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private disconnectTimer: number | null = null;
  private reconcileTimer: number | null = null; // setInterval id
  private mutedSinceAt = 0;
  private pullRetryCounts = new Map<string, number>();
  private pullRetryTimers = new Set<number>();
  private pc: RTCPeerConnection | null = null;
  private sendTransceiver: RTCRtpTransceiver | null = null;
  private sessionReady = false;
  private unsubscribeWs: (() => void) | null = null;
  private onPeersChange?: (peers: VoicePeerInfo[]) => void;
  private audioPlayback: RemoteAudioPlayback;

  private activePeers = new Map<string, VoicePeerInfo>();
  private midToUserId = new Map<string, string>();
  private pulledPublishKeys = new Map<string, string>();
  private pullingUsers = new Set<string>();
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
    onAudioBlockedChange?: (blocked: boolean) => void;
    initialIceServers?: RTCIceServer[];
  }) {
    this.roomCode = options.roomCode;
    this.normalizedRoomCode = normalizeClientCode(options.roomCode);
    this.localUserId = options.localUserId;
    this.channel = options.channel;
    this.onPeersChange = options.onPeersChange;
    this.audioPlayback = new RemoteAudioPlayback(options.onAudioBlockedChange);
    if (Array.isArray(options.initialIceServers) && options.initialIceServers.length > 0) {
      this.initialIceServers = options.initialIceServers;
    }
  }

  /** Playback elements are keyed by userId once the pulled mid is mapped (see ontrack). */
  setPeerMuted(userId: string, muted: boolean): void {
    this.audioPlayback.setMuted(userId, muted);
  }

  unlockAudio(): void {
    this.audioPlayback.unlock();
  }

  private enqueueOp(fn: () => Promise<void>): Promise<void> {
    const next = this.opQueue.then(async () => {
      if (this.closed) return;
      await fn();
    });
    this.opQueue = next.catch(() => {});
    return next;
  }

  private waitForIceGathering(
    pc: RTCPeerConnection,
    maxMs = ICE_GATHERING_TIMEOUT_MS,
    relayGraceMs = ICE_RELAY_GRACE_MS
  ): Promise<void> {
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
      let sawCandidate = false;
      let sawRelay = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let relayTimer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        this.pendingWaitCleanups.delete(cleanup);
        if (timer !== null) clearTimeout(timer);
        if (relayTimer !== null) clearTimeout(relayTimer);
        if (typeof pc.removeEventListener === 'function') {
          pc.removeEventListener('icegatheringstatechange', onStateChange);
          pc.removeEventListener('icecandidate', onCandidate);
        }
        resolve();
      };
      const armRelayGrace = () => {
        if (sawRelay || settled) return;
        sawRelay = true;
        relayTimer = setTimeout(cleanup, Math.min(relayGraceMs, maxMs));
      };
      const onStateChange = () => {
        if (this.closed || pc.iceGatheringState === 'complete') {
          cleanup();
        }
      };
      const onCandidate = (e: Event) => {
        const c = (e as RTCPeerConnectionIceEvent).candidate;
        if (c) sawCandidate = true;
        const type = candidateType(c);
        if (type === 'srflx') {
          cleanup();
        } else if (type === 'relay') {
          armRelayGrace();
        }
      };
      const gathered = pc.localDescription?.sdp ?? '';
      if (/\styp srflx\b/.test(gathered)) {
        cleanup();
        return;
      }
      if (/^a=candidate:/m.test(gathered)) sawCandidate = true;
      if (/\styp relay\b/.test(gathered)) {
        sawCandidate = true;
        armRelayGrace();
      }
      this.pendingWaitCleanups.add(cleanup);
      pc.addEventListener('icegatheringstatechange', onStateChange);
      pc.addEventListener('icecandidate', onCandidate);
      if (pc.iceGatheringState === 'complete') {
        cleanup();
        return;
      }
      timer = setTimeout(function onCap() {
        if (sawCandidate || settled) return cleanup();
        // Zero candidates so far: keep waiting up to the hard cap instead of offering a candidate-less SDP.
        timer = setTimeout(cleanup, Math.max(0, ICE_NO_CANDIDATE_HARD_CAP_MS - maxMs));
      }, maxMs);
    });
  }

  private sendSfuRequest(payload: {
    op: 'session' | 'publish' | 'pull' | 'renegotiate' | 'close';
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

    this.resolvedIceServers = iceServers;
    this.unsubscribeWs = realtimeClient.subscribe((evt) => this.handleWsEvent(evt));
    this.reconcileTimer = window.setInterval(() => this.reconcile(), RECONCILE_MS);
    await this.openPeer();
  }

  /** Creates the RTCPeerConnection and the server SFU session (also used to rebuild after the DO lost it). */
  private async openPeer(alreadyInQueue = false): Promise<void> {
    const pc = new RTCPeerConnection({ iceServers: this.resolvedIceServers, iceCandidatePoolSize: 2 }) // pooled candidates: publish later needs no fresh gathering;
    this.pc = pc;

    pc.ontrack = (event) => {
      if (this.closed) return;
      const mid = event.transceiver?.mid;
      const key = (mid && this.midToUserId.get(mid)) || mid || event.track.id;
      const remoteStream =
        typeof MediaStream !== 'undefined' ? new MediaStream([event.track]) : event.streams?.[0];
      if (!remoteStream) return;
      this.audioPlayback.play(key, remoteStream);
      // First RTP packet arrives after ICE/DTLS: replay so autoplay-restricted browsers start right away.
      event.track.onunmute = () => {
        if (!this.closed) this.audioPlayback.play(key, remoteStream);
      };
    };
    pc.onconnectionstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        this.recoveryAttempts = 0;
        this.clearTimer('disconnectTimer');
        this.clearTimer('watchdogTimer');
      } else if (st === 'failed' || st === 'closed') {
        this.requestRecovery();
      } else if (st === 'disconnected' && this.disconnectTimer === null) {
        // Brief 'disconnected' often self-heals (wifi<->4G); only rebuild if it sticks.
        this.disconnectTimer = window.setTimeout(() => {
          this.disconnectTimer = null;
          if (!this.closed && this.pc === pc && pc.connectionState !== 'connected') this.requestRecovery();
        }, DISCONNECTED_GRACE_MS);
      }
    };

    // recoverSession already runs inside the op queue; re-enqueueing from there would deadlock.
    const run = (fn: () => Promise<void>) => (alreadyInQueue ? fn() : this.enqueueOp(fn));
    try {
      await run(async () => {
        if (this.closed || this.pc !== pc) return;
        const audioTrack = this.localStream?.getAudioTracks()[0] ?? null;
        if (audioTrack) {
          const tr = pc.addTransceiver(audioTrack, { direction: 'sendonly' });
          this.sendTransceiver = tr;
          const offer = await pc.createOffer();
          // No Opus DTX: it clips quiet speech/word onsets and lets the SFU reap the track after ~30s of silence.
          const dtxSdp = offer.sdp;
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
        this.sessionReady = true;
        realtimeClient.joinVoiceChannel(this.roomCode, this.channel);
        // ICE/DTLS that never reaches 'connected' (blocked UDP, bad NAT) is invisible to users: rebuild instead of staying silent.
        this.clearTimer('watchdogTimer');
        this.watchdogTimer = window.setTimeout(() => {
          this.watchdogTimer = null;
          const st = pc.connectionState;
          if (!this.closed && this.pc === pc && st && st !== 'connected') this.requestRecovery();
        }, CONNECT_WATCHDOG_MS);
      });
    } catch {
      // Session init failed (timeout / SFU hiccup): never stay silently deaf, retry with backoff.
      if (!this.closed && this.pc === pc) this.requestRecovery();
    }
  }

  private clearTimer(name: 'recoveryTimer' | 'watchdogTimer' | 'disconnectTimer') {
    const id = this[name];
    if (id !== null) {
      window.clearTimeout(id);
      this[name] = null;
    }
  }

  /** Rebuild the peer connection with backoff; counter resets once the new connection reaches 'connected'. */
  private requestRecovery() {
    if (this.closed || this.recoveryTimer !== null) return;
    const delay = RECOVERY_DELAYS_MS[Math.min(this.recoveryAttempts, RECOVERY_DELAYS_MS.length - 1)];
    const run = () => {
      this.recoveryTimer = null;
      void this.enqueueOp(() => this.recoverSession());
    };
    if (delay === 0) run();
    else this.recoveryTimer = window.setTimeout(run, delay);
  }

  /** True when this transport can really carry our voice right now (used before trusting a soft-muted track). */
  isHealthy(): boolean {
    const pc = this.pc;
    if (this.closed || !pc || !this.sessionReady) return false;
    const st = pc.connectionState;
    if (st === 'failed' || st === 'closed' || st === 'disconnected') return false;
    const sent = this.sendTransceiver?.sender.track;
    return !(sent && sent.readyState === 'ended');
  }

  private async rollbackPending(pc: RTCPeerConnection): Promise<void> {
    if (pc.signalingState && pc.signalingState !== 'stable') {
      try {
        await pc.setLocalDescription({ type: 'rollback' });
      } catch {
        // ignore: recovery will rebuild the connection
      }
    }
  }

  private clearPullRetryTimers() {
    for (const t of this.pullRetryTimers) window.clearTimeout(t);
    this.pullRetryTimers.clear();
    this.pullRetryCounts.clear();
  }

  private static isMissingSession(err: unknown): boolean {
    return err instanceof Error && /Chưa có phiên SFU/i.test(err.message);
  }

  /** Rebuild the session (DO restart, dead ICE, failed SDP): join_voice re-sends peers so they get pulled again. */
  private async recoverSession(): Promise<void> {
    if (this.closed) return;
    this.recoveryAttempts += 1;
    this.clearPullRetryTimers();
    this.clearTimer('watchdogTimer');
    this.clearTimer('disconnectTimer');
    const old = this.pc;
    this.pc = null;
    this.sessionReady = false;
    this.sendTransceiver = null;
    this.midToUserId.clear();
    this.pulledPublishKeys.clear();
    try {
      old?.close();
    } catch {
      // ignore
    }
    this.pullingUsers.clear();
    await this.openPeer(true);
  }

  private async publishLocalTrack(audioTrack: MediaStreamTrack): Promise<void> {
    const pc = this.pc;
    if (this.closed || !pc || !this.sessionReady || this.sendTransceiver) return;
    let tr: RTCRtpTransceiver | null = null;
    try {
      tr = pc.addTransceiver(audioTrack, { direction: 'sendonly' });
      this.sendTransceiver = tr;
      const offer = await pc.createOffer();
      const dtxSdp = offer.sdp;
      await pc.setLocalDescription({ type: offer.type, sdp: dtxSdp });
      await this.waitForIceGathering(pc, ICE_GATHERING_TIMEOUT_MS);
      if (this.closed || this.pc !== pc) return;
      const mid = tr.mid;
      if (!mid) {
        throw new Error('Missing transceiver mid for SFU publish');
      }
      const localDesc = pc.localDescription ?? { type: offer.type, sdp: dtxSdp };
      const res = await this.sendSfuRequest({
        op: 'publish',
        sdp: localDesc,
        mid,
      });
      if (this.closed || this.pc !== pc) return;
      if (res.sdp) {
        await pc.setRemoteDescription(res.sdp);
      }
    } catch {
      // A half-finished publish leaves the pc in have-local-offer: never retry on top of it, rebuild
      // (the fresh session publishes the held local track itself). Previously this failed silently = mic "on" but mute.
      if (this.sendTransceiver === tr) this.sendTransceiver = null;
      if (!this.closed && this.pc === pc) {
        await this.rollbackPending(pc);
        this.requestRecovery();
      }
    }
  }

  setStream(stream: MediaStream | null): Promise<void> {
    this.localStream = stream;
    if (stream) {
      this.unlockAudio();
    }
    if (this.closed) return Promise.resolve();
    const audioTrack = stream?.getAudioTracks()[0] ?? null;
    return this.enqueueOp(async () => {
      if (this.closed || !this.pc) return;
      if (this.sendTransceiver) {
        if (!audioTrack) {
          this.mutedSinceAt ||= Date.now();
        } else {
          // The SFU reaps a track after ~30s without media: rebuild instead of talking into a dead publication.
          const stale = this.mutedSinceAt > 0 && Date.now() - this.mutedSinceAt >= 25_000;
          this.mutedSinceAt = 0;
          if (stale || !this.isHealthy()) {
            await this.recoverSession();
            return;
          }
        }
        try {
          await this.sendTransceiver.sender.replaceTrack(audioTrack);
        } catch {
          if (audioTrack) await this.recoverSession();
        }
        return;
      }
      if (audioTrack && this.sessionReady) {
        await this.publishLocalTrack(audioTrack);
      }
    });
  }

  private removePeerAudio(userId: string) {
    this.audioPlayback.remove(userId);
    for (const [mid, mappedUserId] of this.midToUserId.entries()) {
      if (mappedUserId === userId) {
        this.audioPlayback.remove(mid);
        this.midToUserId.delete(mid);
      }
    }
  }

  private async pullNewPeers(entries: Array<{ userId: string; pubKey: string }>): Promise<void> {
    const pc = this.pc;
    for (const e of entries) this.pullingUsers.add(e.userId);
    let needsRecovery = false;
    try {
      if (this.closed || !pc || !this.sessionReady) return;
      const activeBatch = entries.filter((e) => this.activePeers.has(e.userId));
      if (activeBatch.length === 0) return;
      // Peer republished (new publishId): drop its stale playback element before the fresh track arrives.
      for (const e of activeBatch) {
        if (this.pulledPublishKeys.has(e.userId) && this.pulledPublishKeys.get(e.userId) !== e.pubKey) {
          this.pulledPublishKeys.delete(e.userId);
          this.removePeerAudio(e.userId);
        }
      }

      const res = await this.sendSfuRequest({
        op: 'pull',
        userIds: activeBatch.map((e) => e.userId),
      });
      if (this.closed || this.pc !== pc) return;

      const pubKeyByUser = new Map(activeBatch.map((e) => [e.userId, e.pubKey]));
      const pulledNow: Array<[string, string]> = [];
      // Map mids before setRemoteDescription so synchronous ontrack handlers can resolve userId
      if (Array.isArray(res.tracks)) {
        for (const tr of res.tracks) {
          if (tr.mid && tr.userId) {
            this.midToUserId.set(tr.mid, tr.userId);
            const pk = pubKeyByUser.get(tr.userId);
            if (pk) pulledNow.push([tr.userId, pk]);
          }
        }
      }

      if (res.requiresImmediateRenegotiation && res.sdp) {
        try {
          await pc.setRemoteDescription(res.sdp);
          if (this.closed || this.pc !== pc) return;
          const ans = await pc.createAnswer();
          const dtxSdp = ans.sdp;
          await pc.setLocalDescription({ type: ans.type, sdp: dtxSdp });
          await this.waitForIceGathering(pc, ICE_GATHERING_TIMEOUT_MS);
          if (this.closed || this.pc !== pc) return;
          const localAns = pc.localDescription ?? { type: ans.type, sdp: dtxSdp };
          await this.sendSfuRequest({ op: 'renegotiate', sdp: localAns });
        } catch (err) {
          // SDP exchange is half-done: SFU and client disagree, so rebuild rather than leave a broken pc.
          await this.rollbackPending(pc);
          if (!this.closed && this.pc === pc && !SfuVoice.isMissingSession(err)) this.requestRecovery();
          throw err;
        }
      }
      // Only mark as pulled once negotiation really succeeded, otherwise a failed renegotiate would block every retry.
      for (const [uid, pk] of pulledNow) this.pulledPublishKeys.set(uid, pk);
    } catch (err) {
      if (SfuVoice.isMissingSession(err)) {
        needsRecovery = true;
        void this.enqueueOp(() => this.recoverSession());
      }
    } finally {
      for (const e of entries) {
        this.pullingUsers.delete(e.userId);
      }
      if (!needsRecovery) this.schedulePullRetries(entries);
    }
  }

  /** A listener can pull before the speaker finished ICE/DTLS: retry a few times instead of waiting for the next voice_peers. */
  private schedulePullRetries(entries: Array<{ userId: string; pubKey: string }>) {
    const delays = PULL_RETRY_DELAYS_MS;
    for (const e of entries) {
      const key = `${e.userId}:${e.pubKey}`;
      if (this.pulledPublishKeys.get(e.userId) === e.pubKey) {
        this.pullRetryCounts.delete(key);
        continue;
      }
      const peer = this.activePeers.get(e.userId);
      if (this.closed || !peer || peer.hasAudio === false || (peer.publishId || 'legacy') !== e.pubKey) continue;
      const attempt = this.pullRetryCounts.get(key) ?? 0;
      if (attempt >= delays.length) continue;
      this.pullRetryCounts.set(key, attempt + 1);
      const timer = window.setTimeout(() => {
        this.pullRetryTimers.delete(timer);
        const cur = this.activePeers.get(e.userId);
        if (
          this.closed ||
          !cur ||
          (cur.publishId || 'legacy') !== e.pubKey ||
          this.pulledPublishKeys.get(e.userId) === e.pubKey ||
          this.pullingUsers.has(e.userId)
        ) {
          return;
        }
        this.pullingUsers.add(e.userId);
        void this.enqueueOp(() => this.pullNewPeers([e]));
      }, delays[attempt]);
      this.pullRetryTimers.add(timer);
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
      const toPull: Array<{ userId: string; pubKey: string }> = [];
      for (const peer of event.peers) {
        if (peer.userId === this.localUserId) continue;
        incomingIds.add(peer.userId);
        this.activePeers.set(peer.userId, peer);
        if (peer.hasAudio === false) {
          this.pulledPublishKeys.delete(peer.userId);
          continue;
        }
        const pubKey = peer.publishId || 'legacy';
        if (
          this.pulledPublishKeys.get(peer.userId) !== pubKey &&
          !this.pullingUsers.has(peer.userId)
        ) {
          this.pullingUsers.add(peer.userId);
          toPull.push({ userId: peer.userId, pubKey });
        }
      }
      for (const existingId of Array.from(this.activePeers.keys())) {
        if (!incomingIds.has(existingId)) {
          this.activePeers.delete(existingId);
          this.pulledPublishKeys.delete(existingId);
          this.pullingUsers.delete(existingId);
          this.removePeerAudio(existingId);
        }
      }
      this.onPeersChange?.(Array.from(this.activePeers.values()));
      if (toPull.length > 0) {
        void this.enqueueOp(() => this.pullNewPeers(toPull));
      }
    }
  }

  /** Idempotent desired-vs-pulled sync: catches peers whose voice_peers arrived mid-recovery or whose pull retries ran out. */
  private reconcile() {
    if (this.closed) return;
    this.audioPlayback.resumePaused();
    if (!this.sessionReady) return;
    const missing: Array<{ userId: string; pubKey: string }> = [];
    for (const peer of this.activePeers.values()) {
      if (peer.hasAudio === false) continue;
      const pubKey = peer.publishId || 'legacy';
      if (this.pulledPublishKeys.get(peer.userId) !== pubKey && !this.pullingUsers.has(peer.userId)) {
        this.pullingUsers.add(peer.userId);
        missing.push({ userId: peer.userId, pubKey });
      }
    }
    if (missing.length > 0) {
      for (const m of missing) this.pullRetryCounts.delete(`${m.userId}:${m.pubKey}`);
      void this.enqueueOp(() => this.pullNewPeers(missing));
    }
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    this.sessionReady = false;
    this.clearPullRetryTimers();
    this.clearTimer('recoveryTimer');
    this.clearTimer('watchdogTimer');
    this.clearTimer('disconnectTimer');
    if (this.reconcileTimer !== null) window.clearInterval(this.reconcileTimer);
    this.reconcileTimer = null;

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

    this.audioPlayback.dispose();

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
    this.pulledPublishKeys.clear();
    this.pullingUsers.clear();
    this.midToUserId.clear();
  }
}
