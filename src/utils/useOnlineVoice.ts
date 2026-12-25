import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { normalizeClientCode, realtimeClient, type TransportMode } from './realtimeClient';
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
  /** Channel of the main link; null: no link (asleep, or a Wolf at night, who holds the pack's). */
  channel: VoiceChannelKind | null;
  /** The second link: the pack's, or the village a ghost only listens to (see `voicePlan`). */
  sideChannel?: 'wolf' | 'living' | null;
  /** Which link an open mic feeds; null: neither. */
  micLink?: 'main' | 'side' | null;
  /** A new match builds the second link anew: the server drops it with the old deal. */
  matchKey?: string | number;
  isMicOn: boolean;
  /** Whether this server knows the second link. Asked again with every connection. */
  onLinked?: (linked: boolean) => void;
  /**
   * The mic could not be opened (denied / busy / no device), the pack's link could not carry it, or the connection
   * fell back to HTTP (no voice): caller must flip its mic switch off so the UI never lies.
   */
  onMicFailed?: (reason: 'denied' | 'unavailable' | 'link' | 'http') => void;
}

export interface UseOnlineVoiceResult {
  /** Peers of the channel the mic feeds. */
  voicePeers: VoicePeerInfo[];
  /** Everyone heard right now on either link, for their speaking lights (also while their sound is held back). */
  speakers: string[];
  /** Those of them heard on the pack's private link: lit in the pack's colour. */
  packSpeakers: string[];
  micLevel: number;
  isMicConnecting: boolean;
  audioBlocked: boolean;
  unlockAudio: () => void;
  mutedPeerIds: Record<string, boolean>;
  togglePeerMute: (userId: string) => void;
  /** Stop sending to the main link now, inside the click that opens the pack tab, before anything re-renders. */
  cutMain: () => void;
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

/** How long the pack's link may take before the mic gives up (never falling back to the village). */
const PACK_LINK_TIMEOUT_MS = 10_000;
/** Another voice in a private channel keeps the village low this long after its last sound. */
const DUCK_HOLD_MS = 1200;
const HEARD_INTERVAL_MS = 150;

type Transport = RoomVoiceMesh | SfuVoice;

/** One voice session: built for one channel, torn down with it. */
function useVoiceLink(o: {
  side: boolean;
  on: boolean;
  roomCode: string | null;
  userId: string;
  channel: VoiceChannelKind | null;
  matchKey?: string | number;
  wsStatus: string;
  transportMode: TransportMode;
  roomEpoch: number;
  transport: MutableRefObject<Transport | null>;
  stream: MutableRefObject<MediaStream | null>;
  mutedPeers: MutableRefObject<Record<string, boolean>>;
  silenced: MutableRefObject<boolean>;
  onLinked: MutableRefObject<((linked: boolean) => void) | undefined>;
  onStarted: () => void;
  onTornDown: () => void;
}) {
  const [peers, setPeers] = useState<VoicePeerInfo[]>([]);
  const [blocked, setBlocked] = useState(false);
  const { side, on, roomCode, userId, channel, matchKey, wsStatus, transportMode, roomEpoch } = o;

  useEffect(() => {
    const { transport: ref, stream, mutedPeers, silenced } = o;
    const teardown = () => {
      ref.current?.stop();
      ref.current = null;
      setPeers([]);
      setBlocked(false);
    };
    if (!on || !roomCode || !userId || !channel || wsStatus !== 'connected' || transportMode !== 'ws') {
      teardown();
      o.onTornDown();
      return;
    }

    let isCancelled = false;
    let stopAsking: (() => void) | undefined;
    // A live mic has nowhere to go until the new transport is up: show it connecting, not talking.
    if (stream.current?.getAudioTracks()[0]?.enabled) o.onStarted();

    void (async () => {
      const config = await fetchVoiceIceConfig(roomCode, Infinity, (cancel) => {
        stopAsking = cancel;
      });
      if (!config || isCancelled) return;
      const { mode, iceServers, links } = config;
      o.onLinked.current?.(links >= 2);
      // An older server would file a second session as the village's. A mesh gives a ghost no way to only listen.
      if (side && (links < 2 || (channel === 'living' && mode !== 'sfu'))) return;
      const commonOptions = {
        roomCode,
        localUserId: userId,
        channel,
        side,
        initialIceServers: iceServers,
        onPeersChange: (next: VoicePeerInfo[]) => {
          if (!isCancelled) setPeers(next);
        },
        onAudioBlockedChange: (next: boolean) => {
          if (!isCancelled) setBlocked(next);
        },
      };
      const transport = mode === 'sfu' ? new SfuVoice(commonOptions) : new RoomVoiceMesh(commonOptions);
      ref.current = transport;
      for (const [uid, muted] of Object.entries(mutedPeers.current)) {
        if (muted) transport.setPeerMuted(uid, true);
      }
      if (side && silenced.current) transport.setSilenced(true);
      // A soft-muted (held, disabled) stream must not be published by a freshly built transport.
      const held = stream.current;
      const initialStream = held?.getAudioTracks()[0]?.enabled && isMicTrackUsable(held.getAudioTracks()[0]) ? held : null;
      void transport.start(initialStream).finally(() => {
        if (!isCancelled) o.onTornDown();
      });
    })();

    return () => {
      isCancelled = true;
      stopAsking?.();
      teardown();
      o.onTornDown();
    };
  }, [on, roomCode, userId, channel, matchKey, wsStatus, transportMode, roomEpoch]);

  return { peers, blocked };
}

/**
 * The mic as one link sends it. Each link has its own copy of the track, so what happens on the other one never
 * changes this one's: leaving the village for the pack looks, to the village, exactly like turning the mic off.
 * First unmute acquires the stream; a mute only disables the track for MUTE_HOLD_MS so an immediate unmute is instant
 * (no getUserMedia, no re-publish). After that, or on night/death/leave, hardware is released.
 */
function useMicLane(o: {
  isOn: boolean;
  locked: boolean;
  transport: MutableRefObject<Transport | null>;
  stream: MutableRefObject<MediaStream | null>;
  sibling: MutableRefObject<MediaStream | null>;
  online: MutableRefObject<boolean>;
  onFailed: MutableRefObject<((reason: 'denied' | 'unavailable') => void) | undefined>;
}) {
  const { isOn, locked } = o;
  const [level, setLevel] = useState<number>(0);
  const [connecting, setConnecting] = useState<boolean>(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const stopMeterRef = useRef<(() => void) | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  // Bumped when the browser kills/mutes our mic track (device change, iOS interruption, tab restore): forces a clean re-acquire.
  const [micEpoch, setMicEpoch] = useState(0);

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
    setLevel(0);
    o.stream.current?.getTracks().forEach((tr) => tr.stop());
    o.stream.current = null;
    analyserRef.current = null;
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    o.transport.current?.setStream(null);
  }, [stopMeter]);

  const runMeter = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    stopMeter();
    stopMeterRef.current = startMicMeter(analyser, setLevel);
  }, [stopMeter]);

  useEffect(() => releaseMic, [releaseMic]);

  // Silence in the same commit that turns the lane off, ahead of every effect.
  useLayoutEffect(() => {
    if (!isOn) o.stream.current?.getAudioTracks().forEach((tr) => (tr.enabled = false));
  }, [isOn]);

  useEffect(() => {
    if (locked) {
      releaseMic();
      setConnecting(false);
      return;
    }
    let held = o.stream.current;
    if (!isOn) {
      setConnecting(false);
      if (held) {
        held.getAudioTracks().forEach((tr) => (tr.enabled = false));
        stopMeter();
        setLevel(0);
        if (holdTimerRef.current === null) {
          holdTimerRef.current = window.setTimeout(releaseMic, MUTE_HOLD_MS);
        }
      } else {
        setLevel(0);
      }
      return;
    }

    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (held) {
      const track = held.getAudioTracks()[0];
      const transport = o.transport.current;
      if (isMicTrackUsable(track) && (transport?.isHealthy?.() ?? true)) {
        track.enabled = true;
        audioContextRef.current?.resume?.().catch(() => {});
        // Idempotent: makes the transport verify/re-attach the track (and rebuild itself if its pc died while we were muted).
        void transport?.setStream(held);
        runMeter();
        // Online with no transport yet (still asking the server): the new transport's start() clears this.
        setConnecting(!transport && o.online.current);
        return;
      }
      // Track ended/muted or transport unhealthy: a plain `enabled = true` would light the UI but send silence.
      releaseMic();
      held = null;
    }

    let isCancelled = false;
    setConnecting(true);

    void (async () => {
      let stream: MediaStream | null = null;
      // The other link already holds the device: copy its track (asking again would cut it on iOS).
      const lent = o.sibling.current?.getAudioTracks()[0];
      if (lent && isMicTrackUsable(lent)) {
        const copy = lent.clone();
        copy.enabled = true;
        stream = new MediaStream([copy]);
      }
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
        setLevel(0);
        setConnecting(false);
        o.onFailed.current?.(reason);
        return;
      }
      o.stream.current = stream;
      const track = stream.getAudioTracks()[0];
      track.onended = () => {
        if (o.stream.current === stream) {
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

      const transport = o.transport.current;
      if (transport) {
        try {
          await Promise.resolve(transport.setStream(stream));
        } finally {
          if (!isCancelled) setConnecting(false);
        }
      } else {
        setConnecting(o.online.current);
      }
    })();

    return () => {
      isCancelled = true;
      setConnecting(false);
    };
  }, [locked, isOn, micEpoch, releaseMic, runMeter, stopMeter]);

  /** Returning to the tab (mobile lock screen / app switch) can leave the mic track ended or muted. */
  const recheck = useCallback(() => {
    const track = o.stream.current?.getAudioTracks()[0];
    if (track && track.enabled && !isMicTrackUsable(track)) {
      releaseMic();
      setMicEpoch((n) => n + 1);
    }
  }, [releaseMic]);

  return { level, connecting, setConnecting, recheck };
}

export function useOnlineVoice({
  enabled: asked,
  onlineRoomCode,
  userPlayerId,
  channel,
  sideChannel = null,
  micLink = 'main',
  matchKey,
  isMicOn,
  onLinked,
  onMicFailed,
}: UseOnlineVoiceParams): UseOnlineVoiceResult {
  // Voice travels on the room's own socket: while that is open, the shared one dropping must not take it down.
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>(() =>
    realtimeClient.isRoomOpen() ? 'connected' : realtimeClient.getStatus()
  );
  const [transportMode, setTransportMode] = useState<TransportMode>(() =>
    realtimeClient.getTransportMode()
  );
  const [mutedPeerIds, setMutedPeerIds] = useState<Record<string, boolean>>({});
  const mutedPeerIdsRef = useRef<Record<string, boolean>>({});
  const mainRef = useRef<Transport | null>(null);
  const sideRef = useRef<Transport | null>(null);
  const mainStreamRef = useRef<MediaStream | null>(null);
  const sideStreamRef = useRef<MediaStream | null>(null);
  const isOnlineWsVoiceRef = useRef(false);
  // Another tab of this player took the seat: this one lets go of the mic and both links until it takes it back.
  const [elsewhere, setElsewhere] = useState(false);
  useEffect(() => {
    setElsewhere(false);
    return realtimeClient.subscribe((evt) => {
      if (evt.type !== 'room:superseded' && evt.type !== 'room:joined') return;
      if (normalizeClientCode(evt.code) === normalizeClientCode(onlineRoomCode ?? '')) setElsewhere(evt.type === 'room:superseded');
    });
  }, [onlineRoomCode]);
  const enabled = asked && !elsewhere;
  isOnlineWsVoiceRef.current = Boolean(
    enabled && onlineRoomCode && userPlayerId && wsStatus === 'connected' && transportMode === 'ws'
  );
  const onLinkedRef = useRef(onLinked);
  onLinkedRef.current = onLinked;
  const onMicFailedRef = useRef(onMicFailed);
  onMicFailedRef.current = onMicFailed;

  useEffect(() => {
    let shared = realtimeClient.getStatus();
    const read = () => setWsStatus(realtimeClient.isRoomOpen() ? 'connected' : shared);
    const offShared = realtimeClient.subscribeStatus((next) => {
      shared = next;
      read();
    });
    const offRoom = realtimeClient.subscribeRoomDown(read);
    return () => {
      offShared();
      offRoom();
    };
  }, []);
  useEffect(() => realtimeClient.subscribeTransport(setTransportMode), []);
  // Bumped when the room socket came back: the voice session died with the old one, build a new one.
  const [roomEpoch, setRoomEpoch] = useState(0);
  useEffect(() => watchRoomRebind(() => setRoomEpoch((n) => n + 1)), [onlineRoomCode]);

  // An open village mic picks up the loudspeaker: pack mates are not played while it is open, only lit.
  const holdPackBack = sideChannel === 'wolf' && isMicOn && micLink === 'main';
  const holdPackRef = useRef(holdPackBack);
  holdPackRef.current = holdPackBack;
  useLayoutEffect(() => sideRef.current?.setSilenced(holdPackBack), [holdPackBack]);

  const shared = {
    roomCode: onlineRoomCode,
    userId: userPlayerId,
    wsStatus,
    transportMode,
    roomEpoch,
    mutedPeers: mutedPeerIdsRef,
    silenced: holdPackRef,
    onLinked: onLinkedRef,
  };
  const mainLink = useVoiceLink({
    ...shared,
    side: false,
    on: enabled,
    channel,
    transport: mainRef,
    stream: mainStreamRef,
    onStarted: () => main.setConnecting(true),
    onTornDown: () => {
      if (mainStreamRef.current) main.setConnecting(false);
    },
  });
  const sideLink = useVoiceLink({
    ...shared,
    side: true,
    on: enabled,
    channel: sideChannel,
    matchKey,
    transport: sideRef,
    stream: sideStreamRef,
    onStarted: () => pack.setConnecting(true),
    onTornDown: () => {
      if (sideStreamRef.current) pack.setConnecting(false);
    },
  });

  const main = useMicLane({
    isOn: isMicOn && micLink === 'main',
    locked: !enabled || !channel,
    transport: mainRef,
    stream: mainStreamRef,
    sibling: sideStreamRef,
    online: isOnlineWsVoiceRef,
    onFailed: onMicFailedRef,
  });
  const pack = useMicLane({
    isOn: isMicOn && micLink === 'side',
    locked: !enabled || sideChannel !== 'wolf',
    transport: sideRef,
    stream: sideStreamRef,
    sibling: mainStreamRef,
    online: isOnlineWsVoiceRef,
    onFailed: onMicFailedRef,
  });

  // The pack's mic shows connecting until its link really carries it, and gives up (mic off) if it cannot.
  const packMic = Boolean(onlineRoomCode) && isMicOn && micLink === 'side';
  const packMicRef = useRef(packMic);
  packMicRef.current = packMic;
  const [packLive, setPackLive] = useState(false);
  useEffect(() => {
    if (!packMic) return;
    let waited = 0;
    const check = () => {
      const live = sideRef.current?.isLive() ?? false;
      setPackLive(live);
      if (live) waited = 0;
      else if ((waited += 250) > PACK_LINK_TIMEOUT_MS) onMicFailedRef.current?.('link');
    };
    check();
    const id = window.setInterval(check, 250);
    return () => {
      window.clearInterval(id);
      setPackLive(false);
    };
  }, [packMic]);
  // A dropped connection closes the pack's mic for good: it takes a press to open it again.
  useEffect(() => {
    if (packMicRef.current && (wsStatus !== 'connected' || transportMode !== 'ws')) onMicFailedRef.current?.('link');
  }, [wsStatus, transportMode, roomEpoch]);
  useEffect(
    () =>
      realtimeClient.subscribeRoomDown((down) => {
        if (down && packMicRef.current) onMicFailedRef.current?.('link');
      }),
    [onlineRoomCode]
  );

  // HTTP carries no voice: a mic left "on" there would look like it works.
  useEffect(() => {
    if (onlineRoomCode && isMicOn && transportMode === 'http') onMicFailedRef.current?.('http');
  }, [onlineRoomCode, isMicOn, transportMode]);

  // Light whoever is heard on either link, and lower the village under the private channel.
  const [speakers, setSpeakers] = useState<string[]>([]);
  const [packSpeakers, setPackSpeakers] = useState<string[]>([]);
  useEffect(() => {
    if (!onlineRoomCode) return;
    const [privateRef, villageRef] = sideChannel === 'wolf' ? [sideRef, mainRef] : [mainRef, sideRef];
    const heardAt = new Map<string, number>(); // user id -> last time heard: a pause between words keeps the light
    const packAt = new Map<string, number>(); // the same, for the pack's private link alone
    // Before the second link a Wolf's night voice was the main one.
    const packLink = sideChannel === 'wolf' ? sideRef : channel === 'wolf' ? mainRef : null;
    let lastPrivate = 0;
    let busy = false;
    let stopped = false;
    const id = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      const [own, other] = await Promise.all(
        [privateRef, villageRef].map(async (ref) => (await ref.current?.heard().catch(() => [])) ?? [])
      );
      busy = false;
      if (stopped) return;
      const now = Date.now();
      for (const uid of [...own, ...other]) heardAt.set(uid, now);
      for (const [uid, at] of heardAt) if (now - at >= DUCK_HOLD_MS) heardAt.delete(uid);
      for (const uid of packLink === privateRef ? own : []) packAt.set(uid, now);
      for (const [uid, at] of packAt) if (now - at >= DUCK_HOLD_MS) packAt.delete(uid);
      const pack = [...packAt.keys()].sort();
      setPackSpeakers((prev) => (prev.join() === pack.join() ? prev : pack));
      const lit = [...heardAt.keys()].sort();
      setSpeakers((prev) => (prev.join() === lit.join() ? prev : lit));
      if (!sideChannel) return;
      if (holdPackRef.current) lastPrivate = 0;
      else if (own.length) lastPrivate = now;
      villageRef.current?.setDucked(now - lastPrivate < DUCK_HOLD_MS);
    }, HEARD_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
      villageRef.current?.setDucked(false);
      setSpeakers([]);
      setPackSpeakers([]);
    };
  }, [onlineRoomCode, sideChannel, channel]);

  // Returning to the tab: re-check the tracks and the speakers right away.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      main.recheck();
      pack.recheck();
      mainRef.current?.unlockAudio();
      sideRef.current?.unlockAudio();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [main.recheck, pack.recheck]);

  const unlockAudio = useCallback(() => {
    mainRef.current?.unlockAudio();
    sideRef.current?.unlockAudio();
  }, []);

  const togglePeerMute = useCallback((userId: string) => {
    const next = { ...mutedPeerIdsRef.current, [userId]: !mutedPeerIdsRef.current[userId] };
    mutedPeerIdsRef.current = next;
    setMutedPeerIds(next);
    mainRef.current?.setPeerMuted(userId, next[userId]);
    sideRef.current?.setPeerMuted(userId, next[userId]);
  }, []);

  const cutMain = useCallback(() => {
    mainStreamRef.current?.getAudioTracks().forEach((tr) => (tr.enabled = false));
  }, []);

  // An open mic with no way to the room is not talking: show it connecting until the link is back.
  const [roomDown, setRoomDown] = useState(false);
  useEffect(() => realtimeClient.subscribeRoomDown(setRoomDown), [onlineRoomCode]);
  const cutOff = Boolean(onlineRoomCode) && isMicOn && (wsStatus !== 'connected' || roomDown);

  const onPack = micLink === 'side';
  return {
    voicePeers: onPack ? sideLink.peers : mainLink.peers,
    speakers,
    packSpeakers,
    micLevel: onPack ? pack.level : main.level,
    isMicConnecting: cutOff || (onPack ? pack.connecting || (packMic && !packLive) : main.connecting),
    audioBlocked: mainLink.blocked || sideLink.blocked,
    unlockAudio,
    mutedPeerIds,
    togglePeerMute,
    cutMain,
  };
}
