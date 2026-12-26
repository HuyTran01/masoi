import React, { useEffect, useState } from 'react';
import { Ghost, Loader2, MessageSquare, Mic, MicOff, Users, Volume2, VolumeX } from 'lucide-react';
import { Player, Language, Phase } from '../types/game';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import { realtimeClient, type TransportMode } from '../utils/realtimeClient';
import type { VoiceChannelKind } from '../utils/ghostVoiceMesh';
import { isVoiceMicLockedAtNight, resolveClientVoiceChannel } from '../game/agrouMechanics';
import { RoleEmblem } from './icons/RoleEmblems';
import { Button } from './ui/Button';

interface VoiceChatBarProps {
  players: Player[];
  userPlayerId: string;
  phase?: Phase;
  isMicOn?: boolean;
  isMicConnecting?: boolean;
  onToggleMic?: () => void;
  activeSpeakers?: string[];
  onTriggerUserSpeech?: (transcript: string) => void;
  /** The bar sits under the pack's tab, so a Wolf's mic speaks to the pack (see `voicePlan`). */
  packTab?: boolean;
  onlineRoomCode?: string | null;
  micLevel?: number;
  audioBlocked?: boolean;
  onUnlockAudio?: () => void;
  mutedPeerIds?: Record<string, boolean>;
  onTogglePeerMute?: (userId: string) => void;
  lang: Language;
}

const TEXT = {
  vi: {
    channel: { living: 'Làng', wolf: 'Bầy Sói', ghost: 'Hồn Ma' },
    off: 'Bật mic',
    on: 'Mic đang mở',
    connecting: 'Đang kết nối…',
    locked: 'Mic khóa ban đêm',
    quick: 'Câu nhanh',
    speaking: (names: string) => `${names} đang nói`,
    peers: 'Tắt tiếng từng người',
    mute: 'Tắt tiếng',
    unmute: 'Bật tiếng',
    hear: 'Chạm để nghe',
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
    channel: { living: 'Village', wolf: 'Wolf pack', ghost: 'Ghosts' },
    off: 'Turn mic on',
    on: 'Mic is live',
    connecting: 'Connecting…',
    locked: 'Mic locked at night',
    quick: 'Quick line',
    speaking: (names: string) => `${names} talking`,
    peers: 'Mute people',
    mute: 'Mute',
    unmute: 'Unmute',
    hear: 'Tap to hear',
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
} as const;

/**
 * One mic button with one state (off, connecting, talking, locked with the reason) and the channel it speaks to.
 * The row at the top of the chat drawer.
 */
export const VoiceChatBar: React.FC<VoiceChatBarProps> = ({
  players,
  userPlayerId,
  phase = 'day_discussion',
  isMicOn: controlledMicOn,
  isMicConnecting = false,
  onToggleMic,
  activeSpeakers = [],
  onTriggerUserSpeech,
  packTab,
  onlineRoomCode = null,
  micLevel = 0,
  audioBlocked = false,
  onUnlockAudio,
  mutedPeerIds = {},
  onTogglePeerMute,
  lang,
}) => {
  const [internalMicOn, setInternalMicOn] = useState<boolean>(false);
  const [transportMode, setTransportMode] = useState<TransportMode>(() => realtimeClient.getTransportMode());
  useEffect(() => realtimeClient.subscribeTransport(setTransportMode), []);
  const [quickLineIdx, setQuickLineIdx] = useState(0);
  const t = UI_TEXT[lang];
  const tx = TEXT[lang] || TEXT.vi;
  const userPlayer = players.find((p) => p.id === userPlayerId) || players[0];
  const isUserAlive = userPlayer?.isAlive ?? true;
  const isWolf = (p?: Player) => p?.roleId === 'werewolf' || p?.roleId === 'wolf_pup';
  const voiceChannel: VoiceChannelKind = packTab ? 'wolf' : resolveClientVoiceChannel(isUserAlive, phase, userPlayer?.roleId);
  const isGhostChannel = voiceChannel === 'ghost';
  // Living non-wolf players sleep at night; dead Ghosts and living wolves keep private channels open.
  const isNightMuted = isVoiceMicLockedAtNight(isUserAlive, phase, userPlayer?.roleId);
  const isQuickSpeechDisabled = isNightMuted || (Boolean(onlineRoomCode) && phase === 'night' && isUserAlive);
  const isVoiceHttpUnavailable = Boolean(onlineRoomCode) && transportMode === 'http';
  const isConnecting = !isNightMuted && Boolean(isMicConnecting);
  const wantsMic = controlledMicOn !== undefined ? controlledMicOn : internalMicOn;
  const isMicOn = !isNightMuted && !isConnecting && wantsMic;
  // While connecting, a tap may still turn the mic off.
  const tapBlocked = isNightMuted || (isConnecting && !wantsMic);
  const handleToggleMic = () => {
    if (tapBlocked) return;
    if (onToggleMic) onToggleMic();
    else setInternalMicOn((m) => !m);
  };

  // Strict filter: a ghost never sees living players as speakers, a night wolf only the other living wolves.
  const speakerNames = activeSpeakers
    .map((key) => players.find((p) => p.id === key || p.name === key))
    .filter((p): p is Player => {
      if (!p) return false;
      if (isGhostChannel) return !p.isAlive && p.id !== userPlayerId;
      // The pack tab, day or night, never names a villager as talking: it would read as "they are in here".
      if (packTab || (phase === 'night' && isWolf(userPlayer))) return p.isAlive && p.id !== userPlayerId && isWolf(p);
      return p.isAlive;
    })
    .map((p) => p.name);
  const isSoloWolfAtNight =
    isUserAlive && phase === 'night' && isWolf(userPlayer) && !players.some((p) => p.isAlive && p.id !== userPlayerId && isWolf(p));
  const status = isSoloWolfAtNight ? t.loneWolfTonight : speakerNames.length > 0 ? tx.speaking(speakerNames.join(', ')) : '';

  const sendQuickLine = () => {
    if (isQuickSpeechDisabled) return;
    sound.playCardFlip();
    const pool = isGhostChannel ? tx.ghostQuickLines : tx.userQuickLines;
    setQuickLineIdx((i) => i + 1);
    onTriggerUserSpeech?.(pool[quickLineIdx % pool.length]);
  };

  const channelName = tx.channel[voiceChannel];
  const channelTone = isGhostChannel ? 'text-calm' : voiceChannel === 'wolf' ? 'text-danger' : 'text-accent';
  // The mute list names everyone the channel is for, not who is connected to it: a locked phone would be missing.
  const otherPeers = players
    .filter((p) => !p.isBot && p.id !== userPlayerId
      && (phase === 'game_over' || (isGhostChannel ? !p.isAlive : p.isAlive && (voiceChannel !== 'wolf' || isWolf(p)))))
    .map((p) => ({ userId: p.id, name: p.name }));
  const micLabel = isNightMuted ? tx.locked : isConnecting ? tx.connecting : isMicOn ? tx.on : tx.off;

  return (
    <div
      data-testid="drawer-voice-chat-panel"
      data-voice-channel={voiceChannel}
      className="pointer-events-auto space-y-1"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          data-testid="drawer-voice-mic-btn"
          aria-pressed={isMicOn}
          aria-label={`${micLabel}, ${channelName}`}
          disabled={isNightMuted}
          aria-busy={isConnecting || undefined}
          onClick={() => {
            if (tapBlocked) return;
            sound.playCardFlip();
            handleToggleMic();
          }}
          className="!min-h-11 !px-3"
        >
          {isConnecting ? (
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden />
          ) : isMicOn ? (
            <Mic className="w-5 h-5" aria-hidden />
          ) : (
            <MicOff className="w-5 h-5" aria-hidden />
          )}
          <span className="text-[0.875rem]">{micLabel}</span>
          {isMicOn && (
            // Live level: the only moving part.
            <span aria-hidden className="h-4 flex items-center gap-0.5">
              {[0.6, 1, 0.75].map((m, i) => (
                <span key={i} className="w-0.5 bg-current" style={{ height: `${Math.max(4, Math.round((micLevel / 100) * 16 * m))}px` }} />
              ))}
            </span>
          )}
        </Button>

        {/* The chat drawer already names the village channel; name it only in the popover or when it is private. */}
        <span className={`inline-flex items-center gap-1 text-caption font-bold ${channelTone} ${voiceChannel === 'living' ? 'sr-only' : ''}`}>
          {isGhostChannel ? (
            <Ghost className="w-4 h-4" aria-hidden />
          ) : voiceChannel === 'wolf' ? (
            <RoleEmblem roleId="werewolf" size={18} />
          ) : (
            <Users className="w-4 h-4" aria-hidden />
          )}
          {channelName}
        </span>

        <span className="ml-auto flex items-center gap-1">
          {audioBlocked && onUnlockAudio && (
            <Button data-testid="drawer-voice-unlock-audio-btn" onClick={onUnlockAudio} className="!min-h-11 !px-3">
              <Volume2 className="w-4 h-4" aria-hidden />
              {tx.hear}
            </Button>
          )}
          {onTriggerUserSpeech && (
            <Button data-testid="voice-ptt-btn" disabled={isQuickSpeechDisabled} onClick={sendQuickLine} className="!min-h-11 !px-2.5">
              <MessageSquare className="w-4 h-4" aria-hidden />
              <span className="text-[0.875rem]">{tx.quick}</span>
            </Button>
          )}
        </span>
      </div>

      {status && (
        <p role="status" className="flex items-center gap-1.5 text-caption">
          <Volume2 className="w-4 h-4 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 break-words">{status}</span>
        </p>
      )}

      {/* Local-only mutes, folded: nothing is sent to the server. */}
      {onTogglePeerMute && onlineRoomCode && otherPeers.length > 0 && (
        <details>
          <summary className="min-h-11 flex items-center gap-1.5 text-caption font-bold cursor-pointer">{tx.peers}</summary>
          <div data-testid="voice-peer-mute-list" className="flex flex-wrap gap-1">
            {otherPeers.map((p) => {
              const muted = Boolean(mutedPeerIds[p.userId]);
              return (
                <Button
                  key={p.userId}
                  data-testid={`voice-mute-peer-${p.userId}`}
                  aria-pressed={muted}
                  aria-label={`${muted ? tx.unmute : tx.mute} ${p.name}`}
                  onClick={() => onTogglePeerMute(p.userId)}
                  className="!min-h-11 !px-2 max-w-[10rem]"
                >
                  {muted ? <VolumeX className="w-4 h-4 shrink-0" aria-hidden /> : <Volume2 className="w-4 h-4 shrink-0" aria-hidden />}
                  <span className="truncate text-caption">{p.name}</span>
                </Button>
              );
            })}
          </div>
        </details>
      )}

      {isVoiceHttpUnavailable && (
        <p data-testid="voice-http-notice" className="text-caption font-bold text-danger">
          {t.voiceHttpUnavailable}
        </p>
      )}
    </div>
  );
};
