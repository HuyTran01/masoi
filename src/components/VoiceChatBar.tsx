import React, { useState, useEffect } from 'react';
import {
  Loader2,
  Mic,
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
import type { VoiceChannelKind, VoicePeerInfo } from '../utils/ghostVoiceMesh';
import { isVoiceMicLockedAtNight, resolveClientVoiceChannel } from '../game/agrouMechanics';

interface VoiceChatBarProps {
  players: Player[];
  userPlayerId: string;
  phase?: Phase;
  isPlayerAwakeAtNight?: boolean;
  isMicOn?: boolean;
  isMicConnecting?: boolean;
  onToggleMic?: () => void;
  activeSpeakers?: string[];
  onTriggerUserSpeech?: (transcript: string) => void;
  onlineRoomCode?: string | null;
  voicePeers?: VoicePeerInfo[];
  micLevel?: number;
  audioBlocked?: boolean;
  onUnlockAudio?: () => void;
  mutedPeerIds?: Record<string, boolean>;
  onTogglePeerMute?: (userId: string) => void;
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
    micConnectingBtn: string;
    micConnectingStatus: string;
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
    dayChannel: '🎙️ Mic / Thoại Nhanh',
    wolfChannel: '🐺 Mic / Thoại Nhanh (Đàn Sói)',
    nightAwakeChannel: '🔮 Mic / Thoại Nhanh (Đêm)',
    ghostChannel: '👻 Kênh Voice Hồn Ma (Riêng)',
    micOnBtn: 'Mic BẬT',
    micOffBtn: 'Bật Mic',
    micConnectingBtn: 'Đang nối...',
    micConnectingStatus: 'Đang kết nối mic...',
    ghostMicOnBtn: 'Mic Ma BẬT',
    ghostMicOffBtn: 'Mic Hồn Ma',
    speakNowBtn: '💬 Thoại Nhanh',
    ghostSpeakBtn: '👻 Nói Hồn Ma',
    speakingPrefix: 'Đang nói:',
    listeningIdle: 'Mic voice & nút Thoại Nhanh (gửi câu mẫu vào chat)',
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
      'Tiếc quá, đêm qua mất thêm một người nữa...',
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
    micConnectingBtn: 'Connecting...',
    micConnectingStatus: 'Connecting mic...',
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
  isMicConnecting = false,
  onToggleMic,
  activeSpeakers = [],
  onTriggerUserSpeech,
  onlineRoomCode = null,
  voicePeers = [],
  micLevel = 0,
  audioBlocked = false,
  onUnlockAudio,
  mutedPeerIds = {},
  onTogglePeerMute,
  lang,
  compact = false,
  onClose,
}) => {
  const [internalMicOn, setInternalMicOn] = useState<boolean>(false);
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
  const voiceChannel: VoiceChannelKind = resolveClientVoiceChannel(
    isUserAlive,
    phase,
    userPlayer?.roleId
  );
  const isGhostChannel = voiceChannel === 'ghost';
  // Living non-wolf players sleep at night; dead Ghosts and living wolves keep private channels open.
  const isNightMuted = isVoiceMicLockedAtNight(isUserAlive, phase, userPlayer?.roleId);
  const isQuickSpeechDisabled = isNightMuted || (Boolean(onlineRoomCode) && phase === 'night' && isUserAlive);
  const isVoiceHttpUnavailable = Boolean(onlineRoomCode) && transportMode === 'http';
  const isConnecting = !isNightMuted && Boolean(isMicConnecting);
  const isMicOn =
    !isNightMuted && !isConnecting && (controlledMicOn !== undefined ? controlledMicOn : internalMicOn);
  const handleToggleMic = () => {
    if (isNightMuted || isConnecting) return;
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

  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(false);
  const [quickLineIdx, setQuickLineIdx] = useState<number>(0);

  // Determine current voice channel label & theme
  const channelInfo = isGhostChannel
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
        borderClass: 'border-wood-border bg-wood-900/95',
        badgeClass: 'bg-wood-800 text-parchment-200 border-wood-border',
      }
    : {
        label: vt.dayChannel,
        borderClass: 'border-amber-500/40 bg-wood-900/95',
        badgeClass: 'bg-amber-950 text-amber-300 border-amber-500/40',
      };

  // Filter activeSpeakers strictly so:
  // - Dead Ghost users NEVER see living players paired with Ghost quotes (anti-leak!)
  // - Night Wolf Channel strictly isolates to OTHER living wolves
  const filteredActiveSpeakers = isGhostChannel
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
    // Online speakers are real people: show who talks, never a made-up sample line under their name.
    if (onlineRoomCode) {
      const speaker = players.find((p) => filteredActiveSpeakers.includes(p.id) || filteredActiveSpeakers.includes(p.name));
      setLiveTranscript(speaker ? `🔊 ${speaker.name}` : isGhostChannel ? t.ghostChannelSilent : '');
      return;
    }
    if (isGhostChannel) {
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
  }, [filteredActiveSpeakers.join(','), isSoloWolfAtNight, players, isGhostChannel, userPlayerId, phase, isWerewolf, vt, ttsEnabled, lang]);

  const handlePushToSpeak = () => {
    if (isQuickSpeechDisabled) return;
    sound.playCardFlip();
    const pool = isGhostChannel ? vt.ghostQuickLines : vt.userQuickLines;
    const line = pool[quickLineIdx % pool.length];
    setQuickLineIdx((i) => i + 1);
    setLiveTranscript(`${isGhostChannel ? '👻 ' : ''}${userPlayer.name}: "${line}"`);
    if (onTriggerUserSpeech) {
      onTriggerUserSpeech(line);
    }
  };

  const speakerNames = filteredActiveSpeakers
    .map((key) => players.find((p) => p.id === key || p.name === key)?.name || key)
    .filter(Boolean) as string[];
  const peerCountLabel =
    onlineRoomCode && voicePeers.length > 0
      ? lang === 'vi'
        ? `· ${voicePeers.length} trong kênh`
        : `· ${voicePeers.length} in channel`
      : '';
  const unlockAudioLabel = lang === 'vi' ? '🔊 Chạm để nghe' : '🔊 Tap to hear';
  // Local-only mute chips: nothing is sent to the server.
  const peerMuteChips =
    onTogglePeerMute && onlineRoomCode && voicePeers.some((p) => p.userId !== userPlayerId) ? (
      <div data-testid="voice-peer-mute-list" className="flex flex-wrap items-center gap-1 pointer-events-auto">
        {voicePeers
          .filter((p) => p.userId !== userPlayerId)
          .map((p) => {
            const muted = Boolean(mutedPeerIds[p.userId]);
            return (
              <button
                key={p.userId}
                type="button"
                data-testid={`voice-mute-peer-${p.userId}`}
                aria-pressed={muted}
                aria-label={`${muted ? (lang === 'vi' ? 'Bật tiếng' : 'Unmute') : lang === 'vi' ? 'Tắt tiếng' : 'Mute'} ${p.name}`}
                onClick={() => onTogglePeerMute(p.userId)}
                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold flex items-center gap-1 cursor-pointer max-w-[120px] ${
                  muted
                    ? 'bg-wood-800 border-wood-border text-parchment-muted line-through'
                    : 'bg-wood-900 border-emerald-500/40 text-emerald-200'
                }`}
              >
                {muted ? <VolumeX className="w-3 h-3 shrink-0" /> : <Volume2 className="w-3 h-3 shrink-0" />}
                <span className="truncate">{p.name}</span>
              </button>
            );
          })}
      </div>
    ) : null;

  if (compact) {
    return (
      <div className="flex flex-col items-center gap-1 pointer-events-auto">
        {isVoiceHttpUnavailable && (
          <div
            data-testid="voice-http-notice"
            className="px-2.5 py-0.5 rounded-full bg-amber-950/90 border border-amber-500/50 text-[10px] font-bold text-amber-200 max-w-[94vw] line-clamp-2"
          >
            {t.voiceHttpUnavailable}
          </div>
        )}
        {peerMuteChips}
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
                  ? isGhostChannel
                    ? 'text-cyan-300'
                    : 'text-emerald-400'
                  : ''
              }`}
            />
            <span className="break-words">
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
                      ? isGhostChannel
                        ? 'bg-cyan-400'
                        : 'bg-emerald-400'
                      : active
                      ? 'bg-amber-400'
                      : 'bg-wood-800'
                  }`}
                />
              );
            })}
          </div>

          <span
            className={`text-[9px] sm:text-[10px] font-semibold line-clamp-2 break-words max-w-[180px] sm:max-w-[320px] ${
              isConnecting
                ? 'text-amber-200'
                : `text-parchment-100 ${!liveTranscript && speakerNames.length === 0 ? 'hidden md:inline' : ''}`
            }`}
          >
            {isConnecting
              ? vt.micConnectingStatus
              : liveTranscript
              ? `🎙️ ${liveTranscript}`
              : speakerNames.length > 0
              ? `${vt.speakingPrefix} ${speakerNames.join(', ')}`
              : isGhostChannel
              ? vt.ghostIdle
              : vt.listeningIdle}
          </span>
        </div>

        {/* Right: Mic Toggle + Quick Push-to-Speak (Unlocked for Living & Private Ghost Channel!) */}
        <div className="flex items-center gap-1 shrink-0">
          {audioBlocked && onUnlockAudio && (
            <button
              type="button"
              data-testid="voice-bar-unlock-audio-btn"
              onClick={onUnlockAudio}
              className="px-2 py-0.5 rounded-full bg-amber-500 hover:bg-amber-400 text-wood-950 text-[9px] sm:text-[10px] font-extrabold whitespace-nowrap cursor-pointer shadow-sm"
            >
              {unlockAudioLabel}
            </button>
          )}
          <button
            type="button"
            data-testid="voice-mic-toggle-btn"
            disabled={isNightMuted || isConnecting}
            aria-busy={isConnecting || undefined}
            onClick={() => {
              if (isConnecting) return;
              sound.playCardFlip();
              handleToggleMic();
            }}
            className={`px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold flex items-center gap-1 whitespace-nowrap transition-all ${
              isNightMuted
                ? 'bg-wood-800 text-parchment-muted opacity-50 cursor-not-allowed'
                : isConnecting
                ? 'bg-amber-600/90 border border-amber-300 text-amber-50 shadow-sm cursor-wait'
                : isGhostChannel
                ? isMicOn
                  ? 'bg-cyan-400 hover:bg-cyan-300 text-wood-950 shadow-sm cursor-pointer'
                  : 'bg-cyan-950 hover:bg-cyan-900 border border-cyan-400/60 text-cyan-100 cursor-pointer'
                : isMicOn
                ? 'bg-emerald-500 hover:bg-emerald-400 text-wood-950 shadow-sm cursor-pointer'
                : 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm cursor-pointer'
            }`}
          >
            {isConnecting ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>{vt.micConnectingBtn}</span>
              </>
            ) : isMicOn ? (
              <>
                <Mic className="w-3 h-3" />
                <span>{isGhostChannel ? vt.ghostMicOnBtn : vt.micOnBtn}</span>
              </>
            ) : (
              <>
                <Mic className="w-3 h-3" />
                <span>{isGhostChannel ? vt.ghostMicOffBtn : vt.micOffBtn}</span>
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
                ? 'bg-wood-800 border-wood-border text-parchment-muted opacity-50 cursor-not-allowed'
                : isGhostChannel
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-200 cursor-pointer'
                : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200 cursor-pointer'
            }`}
          >
            <Waves className={`w-3 h-3 ${isGhostChannel ? 'text-cyan-300' : 'text-amber-400'}`} />
            <span>{isGhostChannel ? vt.ghostSpeakBtn : vt.speakNowBtn}</span>
          </button>

          {onClose && (
            <button
              type="button"
              data-testid="close-voice-popover-btn"
              onClick={onClose}
              aria-label={t.closeEsc}
              className="min-h-[32px] min-w-[32px] sm:min-h-0 sm:min-w-0 p-1 rounded-full bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 flex items-center justify-center cursor-pointer"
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
      className={`border rounded-2xl p-2 sm:p-3 mb-2 sm:mb-2.5 shadow-lg ${channelInfo.borderClass}`}
    >
      <div className="flex flex-nowrap sm:flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
              isMicOn
                ? isGhostChannel
                  ? 'bg-cyan-950 border-cyan-400 text-cyan-200'
                  : 'bg-emerald-950 border-emerald-400 text-emerald-300'
                : 'bg-wood-900 border-wood-border text-parchment-muted'
            }`}
          >
            <Radio className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-xs font-extrabold ${
                  isGhostChannel ? 'text-cyan-200' : 'text-amber-200'
                }`}
              >
                {channelInfo.label} {peerCountLabel}
              </span>
              <span
                className={`hidden sm:flex text-[10px] px-2 py-0.5 rounded-md bg-wood-900 border border-wood-border font-mono items-center gap-1 ${
                  isGhostChannel ? 'text-cyan-300' : 'text-emerald-300'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {isGhostChannel ? vt.antiCheatGhostTag : vt.antiCheatEncryptedTag}
              </span>
            </div>
            <p className={`text-[11px] line-clamp-1 sm:line-clamp-2 mt-0.5 ${isConnecting ? 'text-amber-200 font-semibold' : 'text-parchment-100'}`}>
              {isConnecting
                ? vt.micConnectingStatus
                : liveTranscript
                ? `🎙️ ${liveTranscript}`
                : speakerNames.length > 0
                ? `${vt.speakingPrefix} ${speakerNames.join(', ')}`
                : isGhostChannel
                ? vt.ghostIdle
                : vt.listeningIdle}
            </p>
          </div>
        </div>

        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 shrink-0">
          {audioBlocked && onUnlockAudio && (
            <button
              type="button"
              data-testid="drawer-voice-unlock-audio-btn"
              onClick={onUnlockAudio}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-wood-950 text-xs font-extrabold cursor-pointer shadow-md"
            >
              {unlockAudioLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTtsEnabled(!ttsEnabled)}
            className={`hidden sm:flex px-2.5 py-1.5 rounded-xl text-[10px] font-bold border flex items-center gap-1 cursor-pointer ${
              ttsEnabled
                ? 'bg-sky-900/80 border-sky-400 text-sky-100'
                : 'bg-wood-900 border-wood-border text-parchment-muted'
            }`}
          >
            {ttsEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{ttsEnabled ? vt.ttsOn : vt.ttsOff}</span>
          </button>

          <button
            type="button"
            disabled={isQuickSpeechDisabled}
            onClick={handlePushToSpeak}
            className={`hidden sm:flex px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 ${
              isQuickSpeechDisabled
                ? 'bg-wood-800 border-wood-border text-parchment-muted opacity-50 cursor-not-allowed'
                : isGhostChannel
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-200 cursor-pointer'
                : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200 cursor-pointer'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${isGhostChannel ? 'text-cyan-300' : 'text-amber-400'}`} />
            <span>{isGhostChannel ? vt.ghostSpeakBtn : vt.speakNowBtn}</span>
          </button>

          <button
            type="button"
            data-testid="drawer-voice-mic-btn"
            disabled={isNightMuted || isConnecting}
            aria-busy={isConnecting || undefined}
            onClick={() => {
              if (isConnecting) return;
              sound.playCardFlip();
              handleToggleMic();
            }}
            className={`px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-xl text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-md ${
              isNightMuted
                ? 'bg-wood-800 text-parchment-muted opacity-50 cursor-not-allowed'
                : isConnecting
                ? 'bg-amber-600/90 border border-amber-300 text-amber-50 cursor-wait'
                : isGhostChannel
                ? isMicOn
                  ? 'bg-cyan-400 hover:bg-cyan-300 text-wood-950 cursor-pointer'
                  : 'bg-cyan-950 hover:bg-cyan-900 border border-cyan-400/60 text-cyan-100 cursor-pointer'
                : isMicOn
                ? 'bg-emerald-500 hover:bg-emerald-400 text-wood-950 cursor-pointer'
                : 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
            }`}
          >
            {isConnecting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{vt.micConnectingBtn}</span>
              </>
            ) : isMicOn ? (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>{isGhostChannel ? vt.ghostMicOnBtn : vt.micOnBtn}</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>{isGhostChannel ? vt.ghostMicOffBtn : vt.micOffBtn}</span>
              </>
            )}
          </button>
        </div>
      </div>
      {peerMuteChips && <div className="mt-2">{peerMuteChips}</div>}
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
