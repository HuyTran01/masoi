import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { ArrowDown, Ghost, Loader2, Lock, Mic, MicOff, Send, Users } from 'lucide-react';
import { isVoiceMicLockedAtNight } from '../../game/agrouMechanics';
import { canSeeWolfChat, canWriteTo, channelHasCompany, channelOfMessage, chatPeriods, isTalk, type ChatPeriod } from '../../game/chatChannels';
import type { ChatMessage, DrawerTool, GameMode, Language, Phase, Player } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import type { UseOnlineVoiceResult } from '../../utils/useOnlineVoice';
import { RoleEmblem } from '../icons/RoleEmblems';
import { VoiceChatBar } from '../VoiceChatBar';
import { IconButton } from '../ui/Button';
import { PlayerPortrait } from '../PlayerPortrait';
import { tagMe } from '../../utils/tagMe';
import { plainName } from '../../game/botAi';
import { useTyping } from '../../utils/botTyping';
import { TypingDots } from '../bots/ThoughtMark';

type ChatTab = 'ghost' | 'main' | 'wolf';

const TEXT = {
  vi: {
    tab: { main: 'Làng', wolf: 'Bầy Sói', ghost: 'Hồn Ma' },
    packNew: 'có tin mới',
    to: { main: 'Gửi tới: Cả làng', wolf: 'Gửi tới: Bầy Sói (chỉ Sói đọc)', ghost: 'Gửi tới: Hồn Ma (người sống không thấy)' },
    write: { wolf: 'Nhắn cho bầy Sói…', ghost: 'Nhắn cho hồn ma…' },
    alone: 'Chưa có ai ở đây',
    deadLocked: 'Bạn đã chết: làng không nghe được bạn.',
    nightLocked: 'Đêm nay cả làng im lặng.',
    goGhost: 'Sang Hồn Ma',
    goWolf: 'Sang Bầy Sói',
    newer: 'Tin mới',
    unsent: 'Chưa gửi. Bấm để gửi lại',
    unsentClosed: 'Chưa gửi',
    typing: 'đang gõ',
    empty: 'Chưa có tin nào.',
    voiced: 'nói',
    period: (p: ChatPeriod) => (p.kind === 'over' ? 'Tàn ván' : p.kind === 'night' ? `Đêm ${p.n}` : `Ngày ${p.n}`),
    micOn: 'Bật mic',
    micOff: 'Tắt mic',
  },
  en: {
    tab: { main: 'Village', wolf: 'Wolf pack', ghost: 'Ghosts' },
    packNew: 'new messages',
    to: { main: 'To: the village', wolf: 'To: the pack (wolves only)', ghost: 'To: ghosts (the living cannot see)' },
    write: { wolf: 'Message the pack…', ghost: 'Message the ghosts…' },
    alone: 'Nobody else is here',
    deadLocked: 'You are dead: the village cannot hear you.',
    nightLocked: 'The village is silent tonight.',
    goGhost: 'Go to Ghosts',
    goWolf: 'Go to Wolf pack',
    newer: 'New messages',
    unsent: 'Not sent. Tap to send again',
    unsentClosed: 'Not sent',
    typing: 'typing',
    empty: 'No messages yet.',
    voiced: 'spoke',
    period: (p: ChatPeriod) => (p.kind === 'over' ? 'After the match' : p.kind === 'night' ? `Night ${p.n}` : `Day ${p.n}`),
    micOn: 'Turn mic on',
    micOff: 'Turn mic off',
  },
} as const;

/** Each channel differs by icon, label and colour so nothing is sent to the wrong one. */
const CHANNEL = {
  main: { icon: <Users className="w-4 h-4" aria-hidden />, text: 'text-accent', edge: 'border-accent', send: 'bg-accent', tint: '' },
  wolf: { icon: <RoleEmblem roleId="werewolf" size={18} />, text: 'text-danger', edge: 'border-danger', send: 'bg-danger', tint: 'bg-danger/15 px-1.5' },
  ghost: { icon: <Ghost className="w-4 h-4" aria-hidden />, text: 'text-calm', edge: 'border-calm', send: 'bg-calm', tint: 'bg-calm/15 px-1.5' },
} as const;

/** The channel tabs sit in the sheet header: one row instead of a title plus tabs. */
export function ChatTabs({ chatTab, setChatTab, phase, me, lang, packNew = false }: { chatTab: ChatTab; setChatTab: (t: ChatTab) => void; phase: Phase; me: Player; lang: Language; packNew?: boolean }) {
  const tx = TEXT[lang] || TEXT.en;
  const tabs: ChatTab[] = ['main', ...(canWriteTo('wolf', me, phase) ? (['wolf'] as const) : []), ...(!me.isAlive ? (['ghost'] as const) : [])];
  return (
    <span role="tablist" className="flex gap-1 font-body">
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={chatTab === tab}
          data-testid={`chat-${tab}-tab-btn`}
          onClick={() => setChatTab(tab)}
          className={`min-h-11 px-2.5 sm:max-[720px]:px-1 inline-flex items-center gap-1.5 rounded-cut border-b-4 text-[0.875rem] font-bold whitespace-nowrap cursor-pointer ${
            chatTab === tab ? `bg-surface-2 ${CHANNEL[tab].edge} ${CHANNEL[tab].text}` : 'border-transparent text-fg-muted'
          }`}
        >
          {CHANNEL[tab].icon}
          {tx.tab[tab]}
          {tab === 'wolf' && packNew && (
            <span data-testid="chat-wolf-new" className="h-2 w-2 rounded-full bg-hoe">
              <span className="sr-only">{tx.packNew}</span>
            </span>
          )}
        </button>
      ))}
    </span>
  );
}

interface ChatPanelProps {
  activeDrawer: DrawerTool;
  activeSpeakers: string[];
  chatBottomRef: RefObject<HTMLDivElement | null>;
  chatInput: string;
  chatNotice: string;
  chatTab: ChatTab;
  gameMode: GameMode;
  handleSendMessage: () => void;
  handleToggleMicSafe: () => void;
  handleTriggerUserSpeech: (transcript: string) => void;
  isMicOn: boolean;
  lang: Language;
  me: Player;
  messages: ChatMessage[];
  onRetryMessage: (msg: ChatMessage) => void;
  onlineVoice: UseOnlineVoiceResult;
  phase: Phase;
  players: Player[];
  roomId: string;
  setChatInput: Dispatch<SetStateAction<string>>;
  setChatTab: Dispatch<SetStateAction<ChatTab>>;
  t: UITranslationSchema;
}

export function ChatPanel({
  activeDrawer,
  activeSpeakers,
  chatBottomRef,
  chatInput,
  chatNotice,
  chatTab,
  gameMode,
  handleSendMessage,
  handleToggleMicSafe,
  handleTriggerUserSpeech,
  isMicOn,
  lang,
  me,
  messages,
  onRetryMessage,
  onlineVoice,
  phase,
  players,
  roomId,
  setChatInput,
  setChatTab,
  t,
}: ChatPanelProps) {
  const tx = TEXT[lang] || TEXT.en;
  const periods = chatPeriods(messages);
  const visible = messages.filter(isTalk).filter((m) =>
    chatTab === 'wolf'
      ? Boolean(m.isWolf) && canSeeWolfChat(me)
      : !me.isAlive && chatTab === 'ghost'
        ? Boolean(m.isGhost)
        : !m.isGhost && !m.isWolf
  );

  // Bots whose line is on its way in this channel, two names at most.
  const typing = useTyping()
    .filter((x) => !x.said && x.channel === chatTab)
    .flatMap((x) => players.filter((p) => p.id === x.playerId).map((p) => plainName(p.name)))
    .slice(0, 2)
    .join(', ');

  // Newest at the bottom. Follow it unless the reader scrolled up to older lines: then offer a jump button.
  const listRef = React.useRef<HTMLDivElement>(null);
  const atBottom = React.useRef(true);
  const [hasNewer, setHasNewer] = React.useState(false);
  const toBottom = React.useCallback(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setHasNewer(false);
  }, []);
  React.useLayoutEffect(toBottom, [chatTab, activeDrawer, toBottom]);
  const last = visible[visible.length - 1];
  React.useLayoutEffect(() => {
    if (atBottom.current || last?.senderId === me.id) toBottom();
    else setHasNewer(true);
  }, [last?.id]);
  React.useLayoutEffect(() => {
    if (typing && atBottom.current) toBottom();
  }, [typing]);
  // A "not sent" line grows a bubble without adding one.
  const unsentCount = visible.filter((m) => m.unsent).length;
  React.useLayoutEffect(() => {
    if (atBottom.current) toBottom();
  }, [unsentCount]);
  React.useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // The keyboard opening shrinks the list: keep the newest line in view.
    const ro = new ResizeObserver(() => atBottom.current && toBottom());
    ro.observe(el);
    return () => ro.disconnect();
  }, [toBottom]);

  // Main room is closed at night (all modes) and to the dead during the match; the wolf channel is open all match long.
  const isNightLocked = phase === 'night' && me.isAlive && chatTab === 'main';
  const isDeadLocked = !me.isAlive && phase !== 'game_over' && chatTab === 'main';
  const channel = CHANNEL[chatTab];

  return (
    <div className="h-[calc(60dvh-4.5rem)] [@media(max-height:500px)]:h-[calc(88dvh-4.5rem)] sm:!h-full flex flex-col gap-1.5">
      {/* Result screen on a short phone: the dock is gone and the voice bar is hidden, so one small mic button. */}
      {phase === 'game_over' && (
        <IconButton
          label={isMicOn ? tx.micOff : tx.micOn}
          data-testid="chat-compact-mic-btn"
          aria-pressed={isMicOn && !onlineVoice.isMicConnecting}
          aria-busy={onlineVoice.isMicConnecting || undefined}
          busy={onlineVoice.isMicConnecting && !isMicOn}
          onClick={handleToggleMicSafe}
          className="hidden [@media(max-height:450px)]:inline-grid self-end !min-h-11 !min-w-11 w-11"
        >
          {onlineVoice.isMicConnecting && isMicOn ? (
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden />
          ) : isMicOn ? (
            <Mic className="w-5 h-5" strokeWidth={2.5} aria-hidden />
          ) : (
            <MicOff className="w-5 h-5" strokeWidth={2.5} aria-hidden />
          )}
        </IconButton>
      )}
      {/* Keyboard open on a short screen: messages and the input matter more than the mic. */}
      {(!(isNightLocked || isDeadLocked) || onlineVoice.audioBlocked) && (
      <div className="shrink-0 [@media(max-height:450px)]:hidden">
        <VoiceChatBar
          players={players}
          userPlayerId={me.id}
          phase={phase}
          isMicOn={isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)}
          isMicConnecting={onlineVoice.isMicConnecting}
          onlineRoomCode={gameMode === 'online' ? roomId : null}
          micLevel={onlineVoice.micLevel}
          audioBlocked={onlineVoice.audioBlocked}
          onUnlockAudio={onlineVoice.unlockAudio}
          mutedPeerIds={onlineVoice.mutedPeerIds}
          onTogglePeerMute={onlineVoice.togglePeerMute}
          onToggleMic={handleToggleMicSafe}
          activeSpeakers={activeSpeakers}
          // By day the quick line speaks to the village: none on the pack tab.
          onTriggerUserSpeech={chatTab === 'wolf' && phase !== 'night' ? undefined : handleTriggerUserSpeech}
          packTab={chatTab === 'wolf' && canSeeWolfChat(me) && phase !== 'game_over'}
          lang={lang}
        />
      </div>
      )}

      <div className="relative flex-1 min-h-0">
        <div
          ref={listRef}
          data-testid="chat-message-list"
          aria-live="polite"
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            if (atBottom.current) setHasNewer(false);
          }}
          className="h-full overflow-y-auto bg-surface space-y-2 [@media(max-height:320px)]:space-y-0.5 pr-1 pt-3 [@media(max-height:320px)]:pt-1 [mask-image:linear-gradient(to_bottom,transparent,#000_0.75rem)]"
        >
          {visible.length === 0 && <p className="text-center text-caption text-fg-muted">{tx.empty}</p>}
          {visible.map((msg, i) => {
            const period = tx.period(periods.get(msg.id)!);
            const newPeriod = i === 0 || period !== tx.period(periods.get(visible[i - 1].id)!);
            const own = msg.senderId === me.id;
            const seat = players.findIndex((p) => p.id === msg.senderId) + 1;
            const speaker = seat > 0 ? players[seat - 1] : undefined;
            const spoken = msg.senderName.includes('🎙️');
            return (
              <React.Fragment key={msg.id}>
              {newPeriod && (
                <p data-testid="chat-period" className="flex items-center gap-2 text-[12px] font-bold text-fg-muted before:flex-1 before:border-t before:border-edge after:flex-1 after:border-t after:border-edge">
                  {period}
                </p>
              )}
              {/* Who is talking, then what they said: portrait at the speaker's side, mine mirrored. */}
              {msg.isNotice ? (
                <p data-testid="chat-notice" className="border-b border-edge pb-1 text-center text-caption font-bold text-fg-muted">{msg.text}</p>
              ) : (
              <div data-own={own || undefined} className={`flex items-start gap-2 ${own ? 'flex-row-reverse text-right' : ''}`}>
                {speaker && (
                  <PlayerPortrait
                    seat={seat - 1}
                    avatar={speaker}
                    alive={speaker.isAlive}
                    size={36}
                    className="shrink-0 rounded-cut border-2 border-ink [@media(max-height:320px)]:hidden"
                  />
                )}
                {/* Keyboard open on a tiny screen: name and text share a line so two messages still fit. */}
                <div className={`min-w-0 flex-1 border-b border-edge pb-1 [@media(max-height:320px)]:flex [@media(max-height:320px)]:gap-1.5 ${channel.tint}`}>
                  <p className={`flex items-center gap-1.5 text-caption font-bold shrink-0 [@media(max-height:320px)]:max-w-[40%] ${own ? 'flex-row-reverse' : ''}`}>
                    {seat > 0 && <span className={`tabular-nums ${channel.text}`}>{seat}</span>}
                    <span className={`min-w-0 truncate ${channel.text}`}>{tagMe(msg.senderName.replace(/^(👻|🎙️|\s)+/u, ''), own ? me.name : undefined, lang)}</span>
                    {spoken && <Mic className="w-3.5 h-3.5 shrink-0 text-fg-muted" role="img" aria-label={tx.voiced} />}
                  </p>
                  {/* Solo bots call the player by name while every other screen says "you": mark it. */}
                  <p className="text-[0.9375rem] [@media(max-height:320px)]:text-[0.875rem] leading-snug whitespace-pre-line break-words">{own || gameMode === 'online' ? msg.text : tagMe(msg.text, me.name, lang, players.map((p) => p.name))}</p>
                  {msg.unsent &&
                    (canWriteTo(channelOfMessage(msg), me, phase) ? (
                      <button type="button" data-testid="chat-retry-btn" onClick={() => onRetryMessage(msg)} className="block min-h-11 text-caption font-bold text-danger underline cursor-pointer">
                        {tx.unsent}
                      </button>
                    ) : (
                      <p data-testid="chat-unsent" className="text-caption font-bold text-danger">{tx.unsentClosed}</p>
                    ))}
                </div>
              </div>
              )}
              </React.Fragment>
            );
          })}
          {typing && (
            // not read aloud: the line itself is, when it comes
            <p data-testid="chat-typing" aria-hidden title={tx.typing} className={`flex items-center gap-2 text-caption font-bold ${CHANNEL[chatTab].text}`}>
              <span className="min-w-0 truncate">{typing}</span>
              <TypingDots />
            </p>
          )}
          <div ref={chatBottomRef} />
        </div>
        {hasNewer && (
          <button
            type="button"
            data-testid="chat-jump-latest-btn"
            onClick={toBottom}
            className="absolute bottom-1 left-1/2 -translate-x-1/2 min-h-11 px-3 inline-flex items-center gap-1.5 rounded-cut border-2 border-ink bg-accent text-bg text-caption font-bold cursor-pointer whitespace-nowrap"
          >
            <ArrowDown className="w-4 h-4" aria-hidden />
            {tx.newer}
          </button>
        )}
      </div>

      {chatNotice && (
        <p role="status" className="shrink-0 text-caption font-bold text-danger">
          {chatNotice}
        </p>
      )}

      {isNightLocked || isDeadLocked ? (
        <div
          data-testid={isDeadLocked ? 'dead-chat-locked-banner' : 'night-chat-locked-banner'}
          className="shrink-0 flex flex-wrap items-center gap-2 min-h-11 text-[0.875rem] font-bold text-fg-muted"
        >
          <Lock className="w-4 h-4 shrink-0" aria-hidden />
          <span className="flex-1 min-w-0">{isDeadLocked ? tx.deadLocked : tx.nightLocked}</span>
          {(isDeadLocked || canSeeWolfChat(me)) && (
            <button type="button" onClick={() => setChatTab(isDeadLocked ? 'ghost' : 'wolf')} className="ui-link min-h-11 cursor-pointer">
              {isDeadLocked ? tx.goGhost : tx.goWolf}
            </button>
          )}
        </div>
      ) : (
        <div className="shrink-0">
          {/* The tab names the channel. Off the village, its icon sits in the box itself, so nothing is sent blind. */}
          <p data-testid={chatTab === 'ghost' ? 'ghost-channel-hint' : 'chat-send-to'} className="sr-only">
            {tx.to[chatTab]}
          </p>
          {/* room above the box for its focus ring (3px, 2px out) */}
          <div className="relative flex gap-1.5 pt-[5px]">
            {chatTab !== 'main' && (
              <span data-testid="chat-channel-mark" title={tx.to[chatTab]} aria-hidden className={`pointer-events-none absolute left-2.5 bottom-0 h-11 grid place-items-center ${channel.text}`}>
                {channel.icon}
              </span>
            )}
            <input
              // A box per channel: no half-composed word or undo history crosses over.
              key={chatTab}
              type="text"
              data-testid="chat-message-input"
              data-channel={chatTab}
              aria-label={tx.to[chatTab]}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder={!channelHasCompany(chatTab, me.id, players, phase) ? tx.alone : chatTab === 'main' ? t.chatPlaceholder : tx.write[chatTab]}
              className={`flex-1 min-w-0 h-11 rounded-cut border-2 bg-bg text-fg text-base pr-3 ${chatTab === 'main' ? 'pl-3' : 'pl-9'} ${channel.edge}`}
            />
            <button
              type="button"
              data-testid="chat-send-btn"
              aria-label={t.sendBtn}
              title={t.sendBtn}
              // the box keeps the cursor (and the iPhone keyboard): focus would move here on mousedown
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleSendMessage}
              className={`shrink-0 w-12 h-11 grid place-items-center rounded-cut border-2 border-ink text-bg cursor-pointer ${channel.send}`}
            >
              <Send className="w-5 h-5" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
