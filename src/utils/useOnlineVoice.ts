import { useCallback, useEffect, useRef, useState } from 'react';
import { realtimeClient, type TransportMode } from './realtimeClient';
import {
  fetchVoiceIceConfig,
  RoomVoiceMesh,
  watchRoomRebind,
  type VoiceChannelKind,
  type VoicePeerInfo,
} from './ghostVoiceMesh';
import { SfuVoice } from './sfuVoice';

export interface UseOnlineVoiceParams {
  enabled: boolean;
  onlineRoomCode: string | null;
  userPlayerId: string;
  channel: VoiceChannelKind;
  isMicOn: boolean;
  isNightMuted: boolean;
  /** Mic could not be opened (denied / busy / no device): caller must flip its mic switch off so the UI never lies. */
  onMicFailed?: (reason: 'denied' | 'unavailable') => void;
}

export interface UseOnlineVoiceResult {
  voicePeers: VoicePeerInfo[];
  micLevel: number;
  isMicConnecting: boolean;
  audioBlocked: boolean;
  unlockAudio: () => void;
  mutedPeerIds: Record<string, boolean>;
  togglePeerMute: (userId: string) => void;
}

const MUTE_HOLD_MS = 20_000;

/** A held (soft-muted) mic track is only reusable while the browser still delivers audio from it. */
export function isMicTrackUsable(track: MediaStreamTrack | undefined | null): boolean {
  return Boolean(track && track.readyState === 'live' && !track.muted);
}

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};

const METER_INTERVAL_MS = 100;

/** Speaking light only. 10 Hz on purpose: each level change re-renders the whole App (the hook's owner). */
export function startMicMeter(analyser: AnalyserNode, onLevel: (level: number) => void): () => void {
  const data = new Uint8Array(analyser.frequencyBinCount);
  const tick = () => {
    analyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    onLevel(Math.min(100, Math.max(18, Math.round((sum / data.length / 128) * 100))));
  };
  tick();
  const id = window.setInterval(tick, METER_INTERVAL_MS);
  return () => window.clearInterval(id);
}

export function useOnlineVoice({
  enabled,
  onlineRoomCode,
  userPlayerId,
  channel,
  isMicOn,
  isNightMuted,
  onMicFailed,
}: UseOnlineVoiceParams): UseOnlineVoiceResult {
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>(() =>
    realtimeClient.getStatus()
  );
  const [transportMode, setTransportMode] = useState<TransportMode>(() =>
    realtimeClient.getTransportMode()
  );
  const [voicePeers, setVoicePeers] = useState<VoicePeerInfo[]>([]);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [isMicConnecting, setIsMicConnecting] = useState<boolean>(false);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);

  const [mutedPeerIds, setMutedPeerIds] = useState<Record<string, boolean>>({});
  const mutedPeerIdsRef = useRef<Record<string, boolean>>({});
  const voiceMeshRef = useRef<RoomVoiceMesh | SfuVoice | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const stopMeterRef = useRef<(() => void) | null>(null);
  const isOnlineWsVoice = Boolean(
    enabled &&
      onlineRoomCode &&
      userPlayerId &&
      !isNightMuted &&
      wsStatus === 'connected' &&
      transportMode === 'ws'
  );
  const isOnlineWsVoiceRef = useRef(isOnlineWsVoice);
  isOnlineWsVoiceRef.current = isOnlineWsVoice;

  useEffect(() => realtimeClient.subscribeStatus(setWsStatus), []);
  useEffect(() => realtimeClient.subscribeTransport(setTransportMode), []);
  // Bumped when the room socket came back: the voice session died with the old one, build a new one.
  const [roomEpoch, setRoomEpoch] = useState(0);
  useEffect(() => watchRoomRebind(() => setRoomEpoch((n) => n + 1)), [onlineRoomCode]);

  // Online transport effect: joins voice channel in listen-only mode even when !isMicOn
  useEffect(() => {
    if (
      !enabled ||
      !onlineRoomCode ||
      !userPlayerId ||
      isNightMuted ||
      wsStatus !== 'connected' ||
      transportMode !== 'ws'
    ) {
      if (voiceMeshRef.current) {
        voiceMeshRef.current.stop();
        voiceMeshRef.current = null;
      }
      setVoicePeers([]);
      setAudioBlocked(false);
      if (mediaStreamRef.current) setIsMicConnecting(false);
      return;
    }

    let isCancelled = false;
    let stopAsking: (() => void) | undefined;
    // A live mic has nowhere to go until the new transport is up: show it connecting, not talking.
    if (mediaStreamRef.current?.getAudioTracks()[0]?.enabled) setIsMicConnecting(true);

    void (async () => {
      const config = await fetchVoiceIceConfig(onlineRoomCode, Infinity, (cancel) => {
        stopAsking = cancel;
      });
      if (!config || isCancelled) return;
      const { mode, iceServers } = config;
      const commonOptions = {
        roomCode: onlineRoomCode,
        localUserId: userPlayerId,
        channel,
        initialIceServers: iceServers,
        onPeersChange: (peers: VoicePeerInfo[]) => {
          if (!isCancelled) setVoicePeers(peers);
        },
        onAudioBlockedChange: (blocked: boolean) => {
          if (!isCancelled) setAudioBlocked(blocked);
        },
      };
      const transport =
        mode === 'sfu' ? new SfuVoice(commonOptions) : new RoomVoiceMesh(commonOptions);
      voiceMeshRef.current = transport;
      for (const [uid, muted] of Object.entries(mutedPeerIdsRef.current)) {
        if (muted) transport.setPeerMuted(uid, true);
      }
      // A soft-muted (held, disabled) stream must not be published by a freshly built transport.
      const held = mediaStreamRef.current;
      const initialStream =
        held?.getAudioTracks()[0]?.enabled && isMicTrackUsable(held.getAudioTracks()[0]) ? held : null;
      void transport.start(initialStream).finally(() => {
        if (!isCancelled && mediaStreamRef.current) {
          setIsMicConnecting(false);
        }
      });
    })();

    return () => {
      isCancelled = true;
      stopAsking?.();
      if (voiceMeshRef.current) {
        voiceMeshRef.current.stop();
        voiceMeshRef.current = null;
      }
      setVoicePeers([]);
      setAudioBlocked(false);
      if (mediaStreamRef.current) setIsMicConnecting(false);
    };
  }, [enabled, onlineRoomCode, userPlayerId, channel, isNightMuted, wsStatus, transportMode, roomEpoch]);

  // Local mic: first unmute acquires the stream; a mute only disables the track for MUTE_HOLD_MS so an
  // immediate unmute is instant (no getUserMedia, no re-publish). After that, or on night/death/leave, hardware is released.
  const analyserRef = useRef<AnalyserNode | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  const stopMeter = useCallback(() => {
    stopMeterRef.current?.();
    stopMeterRef.current = null;
  }, []);

  const releaseMic = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    stopMeter();
    setMicLevel(0);
    mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    mediaStreamRef.current = null;
    analyserRef.current = null;
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    voiceMeshRef.current?.setStream(null);
  }, [stopMeter]);

  const runMeter = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    stopMeter();
    stopMeterRef.current = startMicMeter(analyser, setMicLevel);
  }, [stopMeter]);

  useEffect(() => releaseMic, [releaseMic]);

  const onMicFailedRef = useRef(onMicFailed);
  onMicFailedRef.current = onMicFailed;
  // Bumped when the browser kills/mutes our mic track (device change, iOS interruption, tab restore): forces a clean re-acquire.
  const [micEpoch, setMicEpoch] = useState(0);

  useEffect(() => {
    if (!enabled || isNightMuted) {
      releaseMic();
      setIsMicConnecting(false);
      return;
    }
    let held = mediaStreamRef.current;
    if (!isMicOn) {
      setIsMicConnecting(false);
      if (held) {
        held.getAudioTracks().forEach((tr) => (tr.enabled = false));
        stopMeter();
        setMicLevel(0);
        if (holdTimerRef.current === null) {
          holdTimerRef.current = window.setTimeout(releaseMic, MUTE_HOLD_MS);
        }
      } else {
        setMicLevel(0);
      }
      return;
    }

    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (held) {
      const track = held.getAudioTracks()[0];
      const transport = voiceMeshRef.current;
      if (isMicTrackUsable(track) && (transport?.isHealthy?.() ?? true)) {
        track.enabled = true;
        audioContextRef.current?.resume?.().catch(() => {});
        // Idempotent: makes the transport verify/re-attach the track (and rebuild itself if its pc died while we were muted).
        void transport?.setStream(held);
        runMeter();
        // Online with no transport yet (still asking the server): the new transport's start() clears this.
        setIsMicConnecting(!transport && isOnlineWsVoiceRef.current);
        return;
      }
      // Track ended/muted or transport unhealthy: a plain `enabled = true` would light the UI but send silence.
      releaseMic();
      held = null;
    }

    let isCancelled = false;
    setIsMicConnecting(true);

    void (async () => {
      let stream: MediaStream | null = null;
      let reason: 'denied' | 'unavailable' = 'unavailable';
      for (let attempt = 0; attempt < 2 && !stream; attempt++) {
        try {
          if (!navigator.mediaDevices?.getUserMedia) break;
          stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
        } catch (err) {
          const name = (err as { name?: string } | null)?.name;
          if (name === 'NotAllowedError' || name === 'SecurityError') {
            reason = 'denied';
            break;
          }
          if (isCancelled) return;
          await new Promise((r) => setTimeout(r, 300)); // transient NotReadable/Abort (device still releasing)
        }
      }
      if (isCancelled) {
        stream?.getTracks().forEach((tr) => tr.stop());
        return; // cleanup already reset the spinner; a newer attempt may own it now
      }
      if (!stream) {
        setMicLevel(0);
        setIsMicConnecting(false);
        onMicFailedRef.current?.(reason);
        return;
      }
      mediaStreamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      track.onended = () => {
        if (mediaStreamRef.current === stream) {
          releaseMic();
          setMicEpoch((n) => n + 1);
        }
      };

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        void ctx.resume?.().catch(() => {});
        audioContextRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        ctx.createMediaStreamSource(stream).connect(analyser);
        analyserRef.current = analyser;
        runMeter(); // meter only drives the speaking light; it never gates or mutes the outgoing track
      } catch {
        // meter is cosmetic: keep sending even if AudioContext is unavailable
      }

      const transport = voiceMeshRef.current;
      if (transport) {
        try {
          await Promise.resolve(transport.setStream(stream));
        } finally {
          if (!isCancelled) setIsMicConnecting(false);
        }
      } else {
        setIsMicConnecting(isOnlineWsVoiceRef.current);
      }
    })();

    return () => {
      isCancelled = true;
      setIsMicConnecting(false);
    };
  }, [enabled, isMicOn, isNightMuted, micEpoch, releaseMic, runMeter, stopMeter]);

  // Returning to the tab (mobile lock screen / app switch) can leave the mic track ended or muted: re-check right away.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const track = mediaStreamRef.current?.getAudioTracks()[0];
      if (track && track.enabled && !isMicTrackUsable(track)) {
        releaseMic();
        setMicEpoch((n) => n + 1);
      }
      voiceMeshRef.current?.unlockAudio();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [releaseMic]);

  const unlockAudio = useCallback(() => {
    voiceMeshRef.current?.unlockAudio();
  }, []);

  const togglePeerMute = useCallback((userId: string) => {
    const next = { ...mutedPeerIdsRef.current, [userId]: !mutedPeerIdsRef.current[userId] };
    mutedPeerIdsRef.current = next;
    setMutedPeerIds(next);
    voiceMeshRef.current?.setPeerMuted(userId, next[userId]);
  }, []);

  return { voicePeers, micLevel, isMicConnecting, audioBlocked, unlockAudio, mutedPeerIds, togglePeerMute };
}
