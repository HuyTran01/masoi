import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  Volume2,
  VolumeX,
  Sparkles,
  Waves,
  X,
} from 'lucide-react';
import { Player, Language, Phase } from '../types/game';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import { realtimeClient, type TransportMode } from '../utils/realtimeClient';
import {
  fetchVoiceIceConfig,
  RoomVoiceMesh,
  type VoiceChannelKind,
  type VoicePeerInfo,
} from '../utils/ghostVoiceMesh';
import { SfuVoice } from '../utils/sfuVoice';
import { isVoiceMicLockedAtNight } from '../game/agrouMechanics';

interface VoiceChatBarProps {
  players: Player[];
  userPlayerId: string;
  phase?: Phase;
  isPlayerAwakeAtNight?: boolean;
  isMicOn?: boolean;
  onToggleMic?: () => void;
  activeSpeakers?: string[];
  onTriggerUserSpeech?: (transcript: string) => void;
  onlineRoomCode?: string | null;
  lang: Language;
  compact?: boolean;
  onClose?: () => void;
}

const VOICE_I18N: Record<
  Language,
  {
    dayChannel: string;
    wolfChannel: string;
    nightAwakeChannel: string;
    ghostChannel: string;
    micOnBtn: string;
    micOffBtn: string;
    ghostMicOnBtn: string;
    ghostMicOffBtn: string;
    speakNowBtn: string;
    ghostSpeakBtn: string;
    speakingPrefix: string;
    listeningIdle: string;
    ghostIdle: string;
    antiCheatGhostTag: string;
    antiCheatEncryptedTag: string;
    ttsOn: string;
    ttsOff: string;
    sampleQuotesDay: string[];
    sampleQuotesWolf: string[];
    sampleQuotesGhost: string[];
    userQuickLines: string[];
    ghostQuickLines: string[];
  }
> = {
  vi: {
    dayChannel: '🎙️ Mic Local / Thoại Nhanh',
    wolfChannel: '🐺 Mic Local / Thoại Nhanh (Đàn Sói)',
    nightAwakeChannel: '🔮 Mic Local / Thoại Nhanh (Đêm)',
    ghostChannel: '👻 Kênh Voice Hồn Ma (Riêng)',
    micOnBtn: 'Mic BẬT',
    micOffBtn: 'Bật Mic',
    ghostMicOnBtn: 'Mic Ma BẬT',
    ghostMicOffBtn: 'Mic Hồn Ma',
    speakNowBtn: '💬 Thoại Nhanh',
    ghostSpeakBtn: '👻 Nói Hồn Ma',
    speakingPrefix: 'Đang nói:',
    listeningIdle: 'Mic voice & nút Thoại Nhanh (gửi câu mẫu vào chat)...',
    ghostIdle: 'Kênh thoại riêng cho Hồn Ma — người sống hoàn toàn không nghe được!',
    antiCheatGhostTag: 'Chỉ Hồn Ma nghe',
    antiCheatEncryptedTag: 'Chống Gian Lận',
    ttsOn: 'Giọng đọc AI: BẬT',
    ttsOff: 'Giọng đọc AI: TẮT',
    sampleQuotesDay: [
      'Đêm qua tôi nghe tiếng động lạ gần nhà số #2!',
      'Tôi là Dân Làng thật, đừng treo cổ nhầm tôi!',
      'Tiên Tri ơi hãy lên tiếng dẫn đường cho dân làng đi!',
      'Ai vừa ném cà chua vào tôi thế, khai thật đi!',
      'Quan sát kỹ biểu cảm của người ngồi cạnh lửa trại kìa!',
    ],
    sampleQuotesWolf: [
      'Đêm nay đàn Sói thống nhất cắn mục tiêu tiên tri nhé!',
      'Suỵt! Nhẹ chân thôi kẻo Phù Thủy phát hiện.',
    ],
    sampleQuotesGhost: [
      'Hồn ma tụi mình tâm sự riêng ở đây cho đỡ chán nhé!',
      'Tiếc quá đêm qua Bảo Vệ đỡ trượt mất rồi...',
    ],
    userQuickLines: [
      'Mọi người bình tĩnh nghe tôi phân tích logic vòng này!',
      'Tôi cam đoan 100% mình thuộc phe Dân Làng!',
      'Hãy bỏ phiếu minh bạch, đừng để Sói dắt mũi!',
    ],
    ghostQuickLines: [
      'Ồ, tụi mình ngồi xem kèo đấu từ cõi âm vui phết!',
      'Đoán xem đêm nay Sói sẽ chọn ai tiếp theo nào!',
      'Chỉ có hồn ma tụi mình nghe được nhau thôi nhé!',
    ],
  },
  en: {
    dayChannel: '🎙️ Voice Mic / Quick Speech',
    wolfChannel: '🐺 Voice Mic / Quick Speech (Wolves)',
    nightAwakeChannel: '🔮 Voice Mic / Quick Speech (Night)',
    ghostChannel: '👻 Private Ghost Voice Channel',
    micOnBtn: 'Mic ON',
    micOffBtn: 'Mic OFF',
    ghostMicOnBtn: 'Ghost Mic ON',
    ghostMicOffBtn: 'Ghost Mic',
    speakNowBtn: '💬 Quick Speech',
    ghostSpeakBtn: '👻 Ghost Talk',
    speakingPrefix: 'Speaking:',
    listeningIdle: 'Voice mic & Quick Speech lines sent to chat...',
    ghostIdle: 'Private Ghost voice channel — living players cannot hear you!',
    antiCheatGhostTag: 'Ghosts Only',
    antiCheatEncryptedTag: 'Anti-Cheat ON',
    ttsOn: 'Voice Audio: ON',
    ttsOff: 'Voice Audio: OFF',
    sampleQuotesDay: [
      'I heard footsteps near seat #2 last night!',
      'I am a confirmed Villager, do not lynch me!',
      'Seer, please give us a hint before voting starts!',
      'Who just threw a tomato at me?!',
      'Watch the quiet players around the campfire!',
    ],
    sampleQuotesWolf: [
      'Wolves, let us coordinate our bite on the Seer tonight!',
      'Keep quiet so the Witch does not use her potion.',
    ],
    sampleQuotesGhost: [
      'Nice to chat in the ghost lounge while watching the match!',
      'So close! Bodyguard almost saved me last night.',
    ],
    userQuickLines: [
      'Everyone listen carefully to my deduction for this round!',
      'I am 100% on the Villagers team, trust me!',
      'Let us vote carefully and catch the Werewolf today!',
    ],
    ghostQuickLines: [
      'Watching the drama from the ghost lounge is wild!',
      'Who do you think the Werewolves will bite tonight?',
      'Only fellow ghosts can hear us here!',
    ],
  },
};

export const VoiceChatBar: React.FC<VoiceChatBarProps> = ({
  players,
  userPlayerId,
  phase = 'day_discussion',
  isMicOn: controlledMicOn,
  onToggleMic,
  activeSpeakers = [],
  onTriggerUserSpeech,
  onlineRoomCode = null,
  lang,
  compact = false,
  onClose,
}) => {
  const [internalMicOn, setInternalMicOn] = useState<boolean>(false);
  const [voicePeers, setVoicePeers] = useState<VoicePeerInfo[]>([]);
  const [transportMode, setTransportMode] = useState<TransportMode>(() =>
    realtimeClient.getTransportMode()
  );
  useEffect(() => realtimeClient.subscribeTransport(setTransportMode), []);
  const t = UI_TEXT[lang];
  const vt = VOICE_I18N[lang] || VOICE_I18N.vi;
  const userPlayer = players.find((p) => p.id === userPlayerId) || players[0];
  const isUserAlive = userPlayer?.isAlive ?? true;
  const isWerewolf =
    userPlayer?.roleId === 'werewolf' || userPlayer?.roleId === 'wolf_pup';
  const voiceChannel: VoiceChannelKind = !isUserAlive
    ? 'ghost'
    : phase === 'night' && isWerewolf
    ? 'wolf'
    : 'living';
  // Living non-wolf players sleep at night; dead Ghosts and living wolves keep private channels open.
  const isNightMuted = isVoiceMicLockedAtNight(isUserAlive, phase, userPlayer?.roleId);
  const isQuickSpeechDisabled = isNightMuted || (Boolean(onlineRoomCode) && phase === 'night' && isUserAlive);
  const isVoiceHttpUnavailable = Boolean(onlineRoomCode) && transportMode === 'http';
  const isMicOn = !isNightMuted && (controlledMicOn !== undefined ? controlledMicOn : internalMicOn);
  const handleToggleMic = () => {
    if (isNightMuted) return;
    if (onToggleMic) onToggleMic();
    else setInternalMicOn((m) => !m);
  };
  const otherLivingWolfTeammates = players.filter(
    (p) =>
      p.isAlive &&
      p.id !== userPlayerId &&
      (p.roleId === 'werewolf' || p.roleId === 'wolf_pup')
  );
  const isSoloWolfAtNight =
    isUserAlive && phase === 'night' && isWerewolf && otherLivingWolfTeammates.length === 0;

  const [micLevel, setMicLevel] = useState<number>(0);
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(false);
  const [quickLineIdx, setQuickLineIdx] = useState<number>(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const voiceMeshRef = useRef<RoomVoiceMesh | SfuVoice | null>(null);
  const rafRef = useRef<number | null>(null);

  // Determine current voice channel label & theme
  const channelInfo = !isUserAlive
    ? {
        label: vt.ghostChannel,
        borderClass: 'border-cyan-400/55 bg-[#071522]/95',
        badgeClass: 'bg-cyan-950 text-cyan-200 border-cyan-400/50',
      }
    : phase === 'night' && isWerewolf
    ? {
        label: vt.wolfChannel,
        borderClass: 'border-rose-500/60 bg-[#190912]/95',
        badgeClass: 'bg-rose-950 text-rose-300 border-rose-500/50',
      }
    : phase === 'night'
    ? {
        label: vt.nightAwakeChannel,
        borderClass: 'border-indigo-500/50 bg-[#0b1024]/95',
        badgeClass: 'bg-indigo-950 text-indigo-300 border-indigo-500/40',
      }
    : {
        label: vt.dayChannel,
        borderClass: 'border-amber-500/50 bg-[#090d18]/95',
        badgeClass: 'bg-amber-950 text-amber-300 border-amber-500/40',
      };

  // Real Web Audio API Microphone Level Analyzer + Online Isolated WebRTC Mesh (Living vs Ghost)
  useEffect(() => {
    if (!isMicOn) {
      setMicLevel(0);
      setVoicePeers([]);
      if (voiceMeshRef.current) {
        voiceMeshRef.current.stop();
        voiceMeshRef.current = null;
      }
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      return;
    }

    let fallbackInterval: ReturnType<typeof setInterval> | null = null;
    let isCancelled = false;

    const startMeshIfOnline = async (stream: MediaStream | null) => {
      if (isCancelled || !onlineRoomCode || !userPlayerId) return;
      if (voiceMeshRef.current) {
        voiceMeshRef.current.stop();
        voiceMeshRef.current = null;
      }
      const { mode, iceServers } = await fetchVoiceIceConfig(onlineRoomCode);
      if (isCancelled) return;
      const commonOptions = {
        roomCode: onlineRoomCode,
        localUserId: userPlayerId,
        channel: voiceChannel,
        initialIceServers: iceServers,
        onPeersChange: (peers: VoicePeerInfo[]) => {
          if (!isCancelled) setVoicePeers(peers);
        },
      };
      const mesh = mode === 'sfu' ? new SfuVoice(commonOptions) : new RoomVoiceMesh(commonOptions);
      voiceMeshRef.current = mesh;
      void mesh.start(stream);
    };

    const startRealOrSimulatedMic = async () => {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (isCancelled) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          mediaStreamRef.current = stream;
          startMeshIfOnline(stream);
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
        // Fallback to simulated mic meter when in sandboxed iframe or no hardware mic
      }

      startMeshIfOnline(null);
      fallbackInterval = setInterval(() => {
        setMicLevel(Math.floor(35 + Math.random() * 60));
      }, 180);
    };

    startRealOrSimulatedMic();

    return () => {
      isCancelled = true;
      if (voiceMeshRef.current) {
        voiceMeshRef.current.stop();
        voiceMeshRef.current = null;
      }
      setVoicePeers([]);
      if (fallbackInterval) clearInterval(fallbackInterval);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
    };
  }, [isMicOn, onlineRoomCode, userPlayerId, voiceChannel]);

  // Filter activeSpeakers strictly so:
  // - Dead Ghost users NEVER see living players paired with Ghost quotes (anti-leak!)
  // - Night Wolf Channel strictly isolates to OTHER living wolves
  const filteredActiveSpeakers = !isUserAlive
    ? activeSpeakers.filter((key) => {
        const p = players.find((pl) => pl.id === key || pl.name === key);
        return Boolean(p && !p.isAlive && p.id !== userPlayerId);
      })
    : phase === 'night' && isWerewolf
    ? activeSpeakers.filter((key) => {
        const p = players.find((pl) => pl.id === key || pl.name === key);
        return Boolean(
          p &&
            p.isAlive &&
            p.id !== userPlayerId &&
            (p.roleId === 'werewolf' || p.roleId === 'wolf_pup')
        );
      })
    : activeSpeakers;

  // Update live voice transcript snippet when filteredActiveSpeakers change
  useEffect(() => {
    if (!isUserAlive) {
      const deadOther =
        filteredActiveSpeakers
          .map((key) => players.find((p) => (p.id === key || p.name === key) && !p.isAlive))
          .find((p): p is Player => Boolean(p && p.id !== userPlayerId)) ||
        players.find((p) => !p.isAlive && p.id !== userPlayerId) ||
        null;
      if (!deadOther) {
        setLiveTranscript(t.ghostChannelSilent);
        return;
      }
      const quote =
        vt.sampleQuotesGhost[Math.floor(Math.random() * vt.sampleQuotesGhost.length)] ||
        vt.sampleQuotesGhost[0];
      setLiveTranscript(`👻 ${deadOther.name}: "${quote}"`);
      return;
    }
    if (isSoloWolfAtNight) {
      setLiveTranscript(t.loneWolfTonight);
      return;
    }
    if (filteredActiveSpeakers.length === 0) {
      setLiveTranscript('');
      return;
    }
    const speakerKey = filteredActiveSpeakers[0];
    const speaker = players.find((p) => p.id === speakerKey || p.name === speakerKey);
    if (!speaker || !speaker.isAlive) return;

    const pool = phase === 'night' && isWerewolf ? vt.sampleQuotesWolf : vt.sampleQuotesDay;
    const quote = pool[Math.floor(Math.random() * pool.length)] || pool[0];
    const line = `${speaker.name}: "${quote}"`;
    setLiveTranscript(line);

    if (ttsEnabled && !sound.getMuted()) {
      sound.speakLocalized(quote, lang, { rate: 1.06, volume: 0.72 });
    }
  }, [filteredActiveSpeakers.join(','), isSoloWolfAtNight, players, isUserAlive, userPlayerId, phase, isWerewolf, vt, ttsEnabled, lang]);

  const handlePushToSpeak = () => {
    if (isQuickSpeechDisabled) return;
    sound.playCardFlip();
    if (!isMicOn) {
      handleToggleMic();
    }
    const pool = isUserAlive ? vt.userQuickLines : vt.ghostQuickLines;
    const line = pool[quickLineIdx % pool.length];
    setQuickLineIdx((i) => i + 1);
    setLiveTranscript(`${!isUserAlive ? '👻 ' : ''}${userPlayer.name}: "${line}"`);
    setMicLevel(92);
    if (onTriggerUserSpeech) {
      onTriggerUserSpeech(line);
    }
  };

  const speakerNames = filteredActiveSpeakers
    .map((key) => players.find((p) => p.id === key || p.name === key)?.name || key)
    .filter(Boolean) as string[];
  const peerCountLabel =
    onlineRoomCode && isMicOn && voicePeers.length > 0
      ? lang === 'vi'
        ? `· ${voicePeers.length} trong kênh`
        : `· ${voicePeers.length} in channel`
      : '';

  if (compact) {
    return (
      <div className="flex flex-col items-center gap-1 pointer-events-auto">
        {isVoiceHttpUnavailable && (
          <div
            data-testid="voice-http-notice"
            className="px-2.5 py-0.5 rounded-full bg-amber-950/90 border border-amber-500/50 text-[10px] font-bold text-amber-200 max-w-[94vw] truncate"
          >
            {t.voiceHttpUnavailable}
          </div>
        )}
        <div
          data-testid="live-voice-chat-bar"
          data-voice-channel={voiceChannel}
          className={`flex items-center justify-between gap-1 sm:gap-2 px-2 py-0.5 sm:px-3 sm:py-1 rounded-full border shadow-lg max-w-[94vw] transition-all ${channelInfo.borderClass}`}
        >
        {/* Left: Channel Badge + Equalizer + Active Speaker / Live Quote */}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
          <span
            className={`px-1.5 py-0.5 rounded-full border text-[9px] sm:text-[10px] font-extrabold whitespace-nowrap flex items-center gap-1 ${channelInfo.badgeClass}`}
          >
            <Radio
              className={`w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 ${
                isMicOn
                  ? isUserAlive
                    ? 'text-emerald-400'
                    : 'text-cyan-300'
                  : ''
              }`}
            />
            <span className="max-w-[130px] sm:max-w-none truncate">
              {channelInfo.label} {peerCountLabel}
            </span>
          </span>

          {/* Voice Waveform Bars */}
          <div className="flex items-end gap-0.5 h-3 shrink-0 px-0.5" aria-hidden="true">
            {[0.6, 1, 0.75, 0.9].map((mult, idx) => {
              const active = isMicOn || speakerNames.length > 0;
              const h = isMicOn
                ? Math.max(3, Math.round((micLevel / 100) * 12 * mult))
                : active
                ? Math.round(9 * mult)
                : 3;
              return (
                <span
                  key={idx}
                  style={{ height: `${h}px` }}
                  className={`w-0.5 sm:w-1 rounded-full transition-all duration-150 ${
                    isMicOn
                      ? isUserAlive
                        ? 'bg-emerald-400'
                        : 'bg-cyan-400'
                      : active
                      ? 'bg-amber-400'
                      : 'bg-slate-600'
                  }`}
                />
              );
            })}
          </div>

          <span
            className={`text-[9px] sm:text-[10px] text-slate-200 font-semibold truncate max-w-[110px] sm:max-w-[240px] ${
              !liveTranscript && speakerNames.length === 0 ? 'hidden md:inline' : ''
            }`}
          >
            {liveTranscript
              ? `🎙️ ${liveTranscript}`
              : speakerNames.length > 0
              ? `${vt.speakingPrefix} ${speakerNames.join(', ')}`
              : !isUserAlive
              ? vt.ghostIdle
              : vt.listeningIdle}
          </span>
        </div>

        {/* Right: Mic Toggle + Quick Push-to-Speak (Unlocked for Living & Private Ghost Channel!) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="voice-mic-toggle-btn"
            disabled={isNightMuted}
            onClick={() => {
              sound.playCardFlip();
              handleToggleMic();
            }}
            className={`px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold flex items-center gap-1 transition-all ${
              isNightMuted
                ? 'bg-slate-800 text-slate-400 opacity-50 cursor-not-allowed'
                : !isUserAlive
                ? isMicOn
                  ? 'bg-cyan-400 hover:bg-cyan-300 text-slate-950 shadow-sm cursor-pointer'
                  : 'bg-cyan-950 hover:bg-cyan-900 border border-cyan-400/60 text-cyan-100 cursor-pointer'
                : isMicOn
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-sm cursor-pointer'
                : 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm cursor-pointer'
            }`}
          >
            {isMicOn ? (
              <>
                <Mic className="w-3 h-3" />
                <span>{isUserAlive ? vt.micOnBtn : vt.ghostMicOnBtn}</span>
              </>
            ) : (
              <>
                <MicOff className="w-3 h-3" />
                <span>{isUserAlive ? vt.micOffBtn : vt.ghostMicOffBtn}</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="voice-ptt-btn"
            disabled={isQuickSpeechDisabled}
            onClick={handlePushToSpeak}
            className={`hidden sm:flex px-2 py-0.5 rounded-full border text-[10px] font-extrabold items-center gap-1 ${
              isQuickSpeechDisabled
                ? 'bg-slate-800/70 border-slate-700 text-slate-500 opacity-50 cursor-not-allowed'
                : !isUserAlive
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-200 cursor-pointer'
                : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200 cursor-pointer'
            }`}
          >
            <Waves className={`w-3 h-3 ${!isUserAlive ? 'text-cyan-300' : 'text-amber-400'}`} />
            <span>{isUserAlive ? vt.speakNowBtn : vt.ghostSpeakBtn}</span>
          </button>

          {onClose && (
            <button
              type="button"
              data-testid="close-voice-popover-btn"
              onClick={onClose}
              aria-label={t.closeEsc}
              className="min-h-[32px] min-w-[32px] sm:min-h-0 sm:min-w-0 p-1 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-slate-600/80 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        </div>
      </div>
    );
  }

  // Full Panel Mode (inside Chat & Voice Drawer)
  return (
    <div
      data-testid="drawer-voice-chat-panel"
      data-voice-channel={voiceChannel}
      className={`border rounded-2xl p-3 mb-2.5 shadow-lg ${channelInfo.borderClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
              isMicOn
                ? isUserAlive
                  ? 'bg-emerald-950 border-emerald-400 text-emerald-300'
                  : 'bg-cyan-950 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <Radio className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-xs font-extrabold ${
                  !isUserAlive ? 'text-cyan-200' : 'text-amber-200'
                }`}
              >
                {channelInfo.label} {peerCountLabel}
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 font-mono flex items-center gap-1 ${
                  !isUserAlive ? 'text-cyan-300' : 'text-emerald-300'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {!isUserAlive ? vt.antiCheatGhostTag : vt.antiCheatEncryptedTag}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 truncate mt-0.5">
              {liveTranscript
                ? `🎙️ ${liveTranscript}`
                : speakerNames.length > 0
                ? `${vt.speakingPrefix} ${speakerNames.join(', ')}`
                : !isUserAlive
                ? vt.ghostIdle
                : vt.listeningIdle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTtsEnabled(!ttsEnabled)}
            className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
              ttsEnabled
                ? 'bg-sky-900/80 border-sky-400 text-sky-100'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            {ttsEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{ttsEnabled ? vt.ttsOn : vt.ttsOff}</span>
          </button>

          <button
            type="button"
            disabled={isQuickSpeechDisabled}
            onClick={handlePushToSpeak}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 ${
              isQuickSpeechDisabled
                ? 'bg-slate-800/70 border-slate-700 text-slate-500 opacity-50 cursor-not-allowed'
                : !isUserAlive
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-200 cursor-pointer'
                : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200 cursor-pointer'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${!isUserAlive ? 'text-cyan-300' : 'text-amber-400'}`} />
            <span>{isUserAlive ? vt.speakNowBtn : vt.ghostSpeakBtn}</span>
          </button>

          <button
            type="button"
            data-testid="drawer-voice-mic-btn"
            disabled={isNightMuted}
            onClick={() => {
              sound.playCardFlip();
              handleToggleMic();
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-md ${
              isNightMuted
                ? 'bg-slate-800 text-slate-400 opacity-50 cursor-not-allowed'
                : !isUserAlive
                ? isMicOn
                  ? 'bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer'
                  : 'bg-cyan-950 hover:bg-cyan-900 border border-cyan-400/60 text-cyan-100 cursor-pointer'
                : isMicOn
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                : 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
            }`}
          >
            {isMicOn ? (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>{isUserAlive ? vt.micOnBtn : vt.ghostMicOnBtn}</span>
              </>
            ) : (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>{isUserAlive ? vt.micOffBtn : vt.ghostMicOffBtn}</span>
              </>
            )}
          </button>
        </div>
      </div>
      {isVoiceHttpUnavailable && (
        <div
          data-testid="voice-http-notice"
          className="mt-2 rounded-lg bg-amber-950/70 border border-amber-500/40 px-2.5 py-1 text-[11px] font-bold text-amber-200"
        >
          {t.voiceHttpUnavailable}
        </div>
      )}
    </div>
  );
};
