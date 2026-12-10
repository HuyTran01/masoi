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
      void transport.start(mediaStreamRef.current);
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

  // Local mic effect: acquires mic stream when unmuted, mutes sender without tearing down receive transport
  useEffect(() => {
    if (!enabled || !isMicOn || isNightMuted) {
      setMicLevel(0);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      voiceMeshRef.current?.setStream(null);
      return;
    }

    let isCancelled = false;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;

    const startMic = async () => {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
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
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const updateMeter = () => {
            if (isCancelled) return;
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
            const avg = sum / dataArray.length;
            const normalized = Math.min(100, Math.max(18, Math.round((avg / 128) * 100)));
            setMicLevel(normalized);
            rafRef.current = requestAnimationFrame(updateMeter);
          };
          updateMeter();
          return;
        }
      } catch {
        // Fallback to simulated mic meter when no hardware mic or permission denied
      }

      if (isCancelled) return;
      fallbackInterval = setInterval(() => {
        setMicLevel(Math.floor(35 + Math.random() * 60));
      }, 180);
    };

    void startMic();

    return () => {
      isCancelled = true;
      if (fallbackInterval !== null) clearInterval(fallbackInterval);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      setMicLevel(0);
      voiceMeshRef.current?.setStream(null);
    };
  }, [enabled, isMicOn, isNightMuted]);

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
