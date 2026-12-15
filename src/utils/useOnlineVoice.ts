import { useCallback, useEffect, useRef, useState } from 'react';
import { realtimeClient, type TransportMode } from './realtimeClient';
import {
  fetchVoiceIceConfig,
  RoomVoiceMesh,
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
}

export interface UseOnlineVoiceResult {
  voicePeers: VoicePeerInfo[];
  micLevel: number;
  audioBlocked: boolean;
  unlockAudio: () => void;
  mutedPeerIds: Record<string, boolean>;
  togglePeerMute: (userId: string) => void;
}

const MUTE_HOLD_MS = 20_000;

export function useOnlineVoice({
  enabled,
  onlineRoomCode,
  userPlayerId,
  channel,
  isMicOn,
  isNightMuted,
}: UseOnlineVoiceParams): UseOnlineVoiceResult {
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>(() =>
    realtimeClient.getStatus()
  );
  const [transportMode, setTransportMode] = useState<TransportMode>(() =>
    realtimeClient.getTransportMode()
  );
  const [voicePeers, setVoicePeers] = useState<VoicePeerInfo[]>([]);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);

  const [mutedPeerIds, setMutedPeerIds] = useState<Record<string, boolean>>({});
  const mutedPeerIdsRef = useRef<Record<string, boolean>>({});
  const voiceMeshRef = useRef<RoomVoiceMesh | SfuVoice | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => realtimeClient.subscribeStatus(setWsStatus), []);
  useEffect(() => realtimeClient.subscribeTransport(setTransportMode), []);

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
      return;
    }

    let isCancelled = false;

    void (async () => {
      const { mode, iceServers } = await fetchVoiceIceConfig(onlineRoomCode);
      if (isCancelled) return;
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
      void transport.start(held?.getAudioTracks()[0]?.enabled ? held : null);
    })();

    return () => {
      isCancelled = true;
      if (voiceMeshRef.current) {
        voiceMeshRef.current.stop();
        voiceMeshRef.current = null;
      }
      setVoicePeers([]);
      setAudioBlocked(false);
    };
  }, [enabled, onlineRoomCode, userPlayerId, channel, isNightMuted, wsStatus, transportMode]);

  // Local mic: first unmute acquires the stream; a mute only disables the track for MUTE_HOLD_MS so an
  // immediate unmute is instant (no getUserMedia, no re-publish). After that, or on night/death/leave, hardware is released.
  const analyserRef = useRef<AnalyserNode | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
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
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (analyserRef.current !== analyser) return;
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      setMicLevel(Math.min(100, Math.max(18, Math.round((avg / 128) * 100))));
      rafRef.current = requestAnimationFrame(tick);
    };
    tick();
  }, [stopMeter]);

  useEffect(() => releaseMic, [releaseMic]);

  useEffect(() => {
    if (!enabled || isNightMuted) {
      releaseMic();
      return;
    }
    const held = mediaStreamRef.current;
    if (!isMicOn) {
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
      held.getAudioTracks().forEach((tr) => (tr.enabled = true));
      runMeter();
      return;
    }

    let isCancelled = false;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;

    void (async () => {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
          if (isCancelled) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          mediaStreamRef.current = stream;
          voiceMeshRef.current?.setStream(stream);

          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx();
          audioContextRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          ctx.createMediaStreamSource(stream).connect(analyser);
          analyserRef.current = analyser;
          runMeter();
          return;
        }
      } catch {
        // Fallback to simulated mic meter when no hardware mic or permission denied
      }
      if (isCancelled) return;
      fallbackInterval = setInterval(() => setMicLevel(Math.floor(35 + Math.random() * 60)), 180);
    })();

    return () => {
      isCancelled = true;
      if (fallbackInterval !== null) clearInterval(fallbackInterval);
    };
  }, [enabled, isMicOn, isNightMuted, releaseMic, runMeter, stopMeter]);

  const unlockAudio = useCallback(() => {
    voiceMeshRef.current?.unlockAudio();
  }, []);

  const togglePeerMute = useCallback((userId: string) => {
    const next = { ...mutedPeerIdsRef.current, [userId]: !mutedPeerIdsRef.current[userId] };
    mutedPeerIdsRef.current = next;
    setMutedPeerIds(next);
    voiceMeshRef.current?.setPeerMuted(userId, next[userId]);
  }, []);

  return { voicePeers, micLevel, audioBlocked, unlockAudio, mutedPeerIds, togglePeerMute };
}
