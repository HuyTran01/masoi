import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { GMAssistantView } from './GMAssistantView';
import { LeaderboardView } from './LeaderboardView';
import { MatchHistoryView } from './MatchHistoryView';
import { RoleEncyclopediaView } from './RoleEncyclopediaView';
import { UserProfileData } from './SocialLoginModal';
import { VirtualCardPlayerView } from './VirtualCardPlayerView';
import { VoiceChatBar } from './VoiceChatBar';
import { isVoiceMicLockedAtNight } from '../game/agrouMechanics';
import { stripMarkdownAsterisks } from '../game/autoGM';
import { canSeeWolfChat } from '../game/chatChannels';
import { GMDeckMode } from '../server/gmRooms';
import { ChatMessage, DrawerTool, GameMode, Language, Phase, Player } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { tr } from '../utils/tr';
import { UseOnlineVoiceResult } from '../utils/useOnlineVoice';
import { Ghost, Lock, Send, Skull, X } from 'lucide-react';

export interface ChatDrawerModalProps {
  activeDrawer: DrawerTool;
  activeSpeakers: string[];
  chatBottomRef: RefObject<HTMLDivElement | null>;
  chatInput: string;
  chatNotice: string;
  chatTab: "ghost" | "main" | "wolf";
  currentUser: UserProfileData;
  gameMode: GameMode;
  gmDeckMode: GMDeckMode;
  handleSendMessage: () => void;
  handleToggleMicSafe: () => void;
  handleTriggerUserSpeech: (transcript: string) => void;
  isMicOn: boolean;
  isPlayerAwakeAtNight: boolean;
  lang: Language;
  me: Player;
  messages: ChatMessage[];
  onlineVoice: UseOnlineVoiceResult;
  phase: Phase;
  players: Player[];
  roomId: string;
  setActiveDrawer: Dispatch<SetStateAction<DrawerTool>>;
  setChatInput: Dispatch<SetStateAction<string>>;
  setChatTab: Dispatch<SetStateAction<"ghost" | "main" | "wolf">>;
  setLobbyResetKey: Dispatch<SetStateAction<number>>;
  setShellState: Dispatch<SetStateAction<"gameover" | "gm_host" | "gm_player" | "paused" | "playing" | "title">>;
  setVirtualCardRoomId: Dispatch<SetStateAction<string>>;
  t: UITranslationSchema;
  villageSize: number;
  virtualCardRoomId: string;
}

export function ChatDrawerModal({
  activeDrawer,
  activeSpeakers,
  chatBottomRef,
  chatInput,
  chatNotice,
  chatTab,
  currentUser,
  gameMode,
  gmDeckMode,
  handleSendMessage,
  handleToggleMicSafe,
  handleTriggerUserSpeech,
  isMicOn,
  isPlayerAwakeAtNight,
  lang,
  me,
  messages,
  onlineVoice,
  phase,
  players,
  roomId,
  setActiveDrawer,
  setChatInput,
  setChatTab,
  setLobbyResetKey,
  setShellState,
  setVirtualCardRoomId,
  t,
  villageSize,
  virtualCardRoomId,
}: ChatDrawerModalProps) {
  // The sticky header's height feeds `--drawer-hdr`, so the chat tab row can stick right below it (a focused input in a short
  // landscape viewport scrolls the whole panel; without this the tabs slid under the header).
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(activeDrawer !== 'none', dialogRef);
  const hdrRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const msgListRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = hdrRef.current;
    if (!el) return;
    const set = () => el.parentElement?.style.setProperty('--drawer-hdr', `${el.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeDrawer]);
  React.useLayoutEffect(() => {
    if (activeDrawer !== 'chat') return;
    const el = msgListRef.current;
    if (!el) return;
    if (panelRef.current) panelRef.current.scrollTop = 0;
    el.scrollTop = el.scrollHeight;
  }, [activeDrawer, chatTab, messages.length]);
  React.useEffect(() => {
    if (activeDrawer !== 'chat') return;
    const el = msgListRef.current;
    if (!el) return;
    let rafId = 0;
    const scrollToBottom = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (panelRef.current) {
          panelRef.current.scrollTop = 0;
        }
        el.scrollTop = el.scrollHeight;
      });
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scrollToBottom) : null;
    ro?.observe(el);
    window.addEventListener('resize', scrollToBottom);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', scrollToBottom);
    };
  }, [activeDrawer]);
  return (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={
            activeDrawer === 'chat'
              ? t.drawerChatTitle
              : activeDrawer === 'gm'
              ? t.drawerGMTitle
              : activeDrawer === 'cards'
              ? t.drawerCardsTitle
              : activeDrawer === 'leaderboard'
              ? t.drawerLeaderboardTitle
              : activeDrawer === 'history'
              ? t.drawerHistoryTitle
              : t.drawerRulesTitle
          }
          onClick={() => {
            if (gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')) {
              setActiveDrawer('none');
              setLobbyResetKey((k) => k + 1);
              setShellState('title');
            } else {
              setActiveDrawer('none');
            }
          }}
          className="fixed inset-0 z-[55] flex items-center justify-center p-2.5 sm:p-4 [@media(max-height:320px)]:!p-1 pointer-events-auto"
          style={{ backgroundColor: 'rgba(12, 8, 5, 0.84)' }}
        >
          <div
            ref={panelRef}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-5xl max-h-[88dvh] [@media(max-height:500px)]:max-h-[97dvh] scroll-pt-16 scroll-pb-14 agrou-wood-panel rounded-2xl px-3.5 pt-0 sm:px-5 ${activeDrawer === 'chat' ? '' : 'pb-3.5 sm:pb-5'} overflow-y-auto shadow-2xl`}
          >
            <div ref={hdrRef} className="sticky top-0 z-20 bg-[#231810] -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 pt-3.5 sm:pt-5 [@media(max-height:320px)]:!pt-1.5 flex items-center justify-between border-b border-wood-border pb-3 [@media(max-height:320px)]:!pb-1 mb-4 [@media(max-height:320px)]:!mb-1 gap-2">
              <span className="text-xs [@media(max-height:320px)]:!text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold line-clamp-2 [@media(max-height:320px)]:!line-clamp-1 break-words">
                {activeDrawer === 'chat'
                  ? t.drawerChatTitle
                  : activeDrawer === 'gm'
                  ? t.drawerGMTitle
                  : activeDrawer === 'cards'
                  ? t.drawerCardsTitle
                  : activeDrawer === 'leaderboard'
                  ? t.drawerLeaderboardTitle
                  : activeDrawer === 'history'
                  ? t.drawerHistoryTitle
                  : t.drawerRulesTitle}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')) {
                    setActiveDrawer('none');
                    setLobbyResetKey((k) => k + 1);
                    setShellState('title');
                  } else {
                    setActiveDrawer('none');
                  }
                }}
                aria-label={gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards') ? t.backToTitleEsc : t.closeEsc}
                className="px-3 py-1 [@media(max-height:320px)]:!px-2 [@media(max-height:320px)]:!py-0.5 [@media(max-height:320px)]:!min-h-0 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
                <span className="[@media(max-height:320px)]:!hidden">
                  {gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')
                    ? t.backToTitleEsc
                    : t.closeEsc}
                </span>
              </button>
            </div>

            {/* Short landscape phones ([@media(max-height:500px)]): the panel scrolls instead of squeezing the message list to ~0 px. */}
            {activeDrawer === 'chat' && (
              <div className="flex flex-col h-[430px] sm:h-[460px] max-h-[calc(88dvh-6.5rem)] [@media(max-height:500px)]:h-auto [@media(max-height:500px)]:max-h-none">
                {/* Very short viewports (keyboard open): the voice bar moves below the input so tabs + messages + input stay on screen. */}
                <div className="[@media(max-height:320px)]:order-last">
                <VoiceChatBar
                  players={players}
                  userPlayerId={me.id}
                  phase={phase}
                  isPlayerAwakeAtNight={isPlayerAwakeAtNight}
                  isMicOn={isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)}
                  isMicConnecting={onlineVoice.isMicConnecting}
                  onlineRoomCode={gameMode === 'online' ? roomId : null}
                  voicePeers={onlineVoice.voicePeers}
                  micLevel={onlineVoice.micLevel}
                  audioBlocked={onlineVoice.audioBlocked}
                  onUnlockAudio={onlineVoice.unlockAudio}
                  mutedPeerIds={onlineVoice.mutedPeerIds}
                  onTogglePeerMute={onlineVoice.togglePeerMute}
                  onToggleMic={handleToggleMicSafe}
                  activeSpeakers={activeSpeakers}
                  onTriggerUserSpeech={handleTriggerUserSpeech}
                  lang={lang}
                  compact={false}
                />
                </div>
                <div className="sticky top-[var(--drawer-hdr,2.75rem)] z-10 bg-[#231810] -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 pt-1 flex flex-wrap items-center justify-between pb-2 [@media(max-height:320px)]:!pb-1 mb-2 [@media(max-height:320px)]:!mb-1 border-b border-wood-border gap-2 [@media(max-height:320px)]:!gap-1">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-testid="chat-main-tab-btn"
                      onClick={() => setChatTab('main')}
                      className={`px-3 py-1.5 [@media(max-height:320px)]:!px-2 [@media(max-height:320px)]:!py-0.5 [@media(max-height:320px)]:!text-[11px] [@media(max-height:320px)]:!min-h-0 rounded-lg text-xs font-bold cursor-pointer ${
                        chatTab === 'main'
                          ? 'bg-rose-800 text-white'
                          : 'bg-wood-900 text-parchment-200'
                      }`}
                    >
                      {t.chatMainTab}
                    </button>
                    {phase === 'night' && canSeeWolfChat(me) && (
                      <button
                        type="button"
                        data-testid="chat-wolf-tab-btn"
                        onClick={() => setChatTab('wolf')}
                        className={`px-3 py-1.5 [@media(max-height:320px)]:!px-2 [@media(max-height:320px)]:!py-0.5 [@media(max-height:320px)]:!text-[11px] [@media(max-height:320px)]:!min-h-0 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                          chatTab === 'wolf'
                            ? 'bg-red-900 text-white'
                            : 'bg-wood-900 text-parchment-200 hover:bg-wood-800'
                        }`}
                      >
                        <span>🐺 {tr(lang, { vi: 'Kênh Sói', en: 'Wolf Pack' })}</span>
                      </button>
                    )}
                    {!me.isAlive && (
                      <button
                        type="button"
                        data-testid="chat-ghost-tab-btn"
                        onClick={() => setChatTab('ghost')}
                        className={`px-3 py-1.5 [@media(max-height:320px)]:!px-2 [@media(max-height:320px)]:!py-0.5 [@media(max-height:320px)]:!text-[11px] [@media(max-height:320px)]:!min-h-0 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                          chatTab === 'ghost'
                            ? 'bg-purple-800 text-white'
                            : 'bg-wood-900 text-parchment-200 hover:bg-wood-800'
                        }`}
                      >
                        <Skull className="w-3.5 h-3.5" />
                        <span>{t.chatGhostTab}</span>
                      </button>
                    )}
                  </div>
                  {chatNotice && (
                    <span className="text-xs text-amber-400 font-semibold">
                      {chatNotice}
                    </span>
                  )}
                </div>

                {!me.isAlive && chatTab === 'ghost' && (
                  <p data-testid="ghost-channel-hint" className="shrink-0 mb-1.5 [@media(max-height:320px)]:!mb-1 pb-1.5 [@media(max-height:320px)]:!pb-1 border-b border-purple-800/40 text-[11px] leading-snug text-purple-300/80">
                    👻 {tr(lang, { vi: 'Kênh này chỉ hồn ma đọc được, người sống không thấy.', en: 'Only ghosts can read this channel; the living cannot see it.' })}
                  </p>
                )}
                {/* The list auto-scrolls to the newest message; fade the top 8px so a card clipped there reads as "scrolled", not as covered by the line above. */}
                <div
                  ref={msgListRef}
                  aria-live="polite"
                  className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 pb-2 scroll-pb-2 text-xs [mask-image:linear-gradient(to_bottom,transparent,#000_8px)] [@media(max-height:500px)]:min-h-[9rem] [@media(max-height:500px)]:max-h-[45dvh] [@media(max-height:320px)]:!min-h-[4rem] [@media(max-height:320px)]:!max-h-[calc(97dvh-6.75rem)] [@media(max-height:320px)]:!space-y-1 [@media(max-height:320px)]:!pb-1.5"
                >
                  {messages
                    .filter((m) =>
                      chatTab === 'wolf'
                        ? Boolean(m.isWolf) && canSeeWolfChat(me)
                        : !me.isAlive && chatTab === 'ghost'
                        ? Boolean(m.isGhost)
                        : !m.isGhost && !m.isWolf
                    )
                    .map((msg) => (
                      <div
                        key={msg.id}
                        className={`p-2.5 [@media(max-height:320px)]:!p-1.5 [@media(max-height:320px)]:!text-[11px] rounded-xl border ${
                          msg.isSystem
                            ? 'bg-rose-950/40 border-rose-800/50 text-rose-200'
                            : msg.isGhost
                            ? 'bg-purple-950/45 border-purple-700/60 text-purple-100'
                            : msg.isWolf
                            ? 'bg-red-950/50 border-red-800/60 text-red-100'
                            : 'bg-wood-900 border-wood-border text-parchment-100'
                        }`}
                      >
                        <div className="flex justify-between text-xs [@media(max-height:320px)]:!text-[10px] text-amber-400 font-bold mb-0.5 [@media(max-height:320px)]:!mb-0">
                          <span>{msg.senderId === 'sys' ? t.autoGmSenderName : msg.senderName}</span>
                          <span>
                            {new Date(msg.timestamp).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="whitespace-pre-line">
                          {msg.isSystem
                            ? stripMarkdownAsterisks(msg.text).replace(/^🤖\s*Quản Trò Máy:\s*/, '')
                            : msg.text}
                        </p>
                      </div>
                    ))}
                  <div ref={chatBottomRef} className="scroll-mb-2" />
                </div>

                {!me.isAlive && phase !== 'game_over' && chatTab === 'main' ? (
                  <div
                    data-testid="dead-chat-locked-banner"
                    className="mt-3 [@media(max-height:320px)]:!mt-1 rounded-xl bg-rose-950/75 border border-rose-500/60 px-3 py-2.5 [@media(max-height:320px)]:!py-1 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200 font-bold"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{t.deadChatLockedBanner}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setChatTab('ghost')}
                      className="px-2.5 py-1 rounded-lg bg-purple-700 hover:bg-purple-600 text-white text-xs font-extrabold cursor-pointer shrink-0"
                    >
                      👻 {t.openGhostRealmBtn}
                    </button>
                  </div>
                ) : !me.isAlive && phase !== 'game_over' && chatTab === 'ghost' ? (
                  <div
                    data-testid="ghost-chat-isolated-banner"
                    className="mt-3 [@media(max-height:320px)]:!mt-1 rounded-xl bg-purple-950/75 border border-purple-500/60 px-3 py-2 [@media(max-height:320px)]:!py-1 flex items-center gap-2 text-xs text-purple-200 font-bold"
                  >
                    <Ghost className="w-4 h-4 text-purple-300 shrink-0" />
                    <span>{t.ghostChatIsolatedBanner}</span>
                  </div>
                ) : null}

                {(() => {
                  // Main room is closed at night (all modes); the wolf channel is open at night only.
                  const isNightChatLocked = phase === 'night' && me.isAlive && chatTab === 'main';
                  const isWolfTab = chatTab === 'wolf';
                  const isGhostComposer = !me.isAlive && chatTab === 'ghost' && phase !== 'game_over';
                  const isChatInputLocked =
                    (!me.isAlive && phase !== 'game_over' && chatTab === 'main') || isNightChatLocked;
                  // Input row pinned to the bottom of the scrolling panel (solid bg, owns the panel's bottom padding):
                  // a short viewport or open keyboard can never push it out of view.
                  return (
                    <div className="sticky bottom-0 z-10 bg-[#231810] -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 pt-2 pb-3.5 sm:pb-5 [@media(max-height:320px)]:!pt-1 [@media(max-height:320px)]:!pb-1.5 flex gap-2">
                      <input
                        type="text"
                        data-testid="chat-message-input"
                        disabled={isChatInputLocked}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            handleSendMessage();
                          }
                        }}
                        placeholder={
                          isWolfTab
                            ? tr(lang, { vi: '🐺 Chat bí mật với bầy Sói...', en: '🐺 Secret pack chat...' })
                            : isNightChatLocked
                            ? lang === 'vi'
                              ? '🌙 Ban đêm tắt chat công khai...'
                              : '🌙 Public chat locked at night...'
                            : isChatInputLocked
                            ? tr(lang, { vi: '👻 Hồn ma: chat ở Khu Vực Ma', en: '👻 Ghost: chat in the Ghost channel' })
                            : isGhostComposer
                            ? tr(lang, { vi: '👻 Chat riêng của hồn ma', en: '👻 Ghost-only chat' })
                            : t.chatPlaceholder
                        }
                        className={`flex-1 bg-wood-900 border rounded-xl px-3 py-2 [@media(max-height:320px)]:!py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 ${
                          isChatInputLocked
                            ? 'border-rose-900/60 text-parchment-muted cursor-not-allowed opacity-65'
                            : isGhostComposer
                            ? 'border-purple-600/80 text-purple-100 focus:border-purple-400'
                            : 'border-wood-border text-parchment-100 focus:border-amber-500'
                        }`}
                      />
                      <button
                        type="button"
                        data-testid="chat-send-btn"
                        disabled={isChatInputLocked}
                        onClick={handleSendMessage}
                        className={`px-4 py-2 [@media(max-height:320px)]:!py-1 rounded-xl text-xs font-bold flex items-center gap-1 ${
                          isChatInputLocked
                            ? 'bg-wood-800 border border-wood-border text-parchment-muted cursor-not-allowed'
                            : isGhostComposer
                            ? 'bg-purple-700 hover:bg-purple-600 text-white cursor-pointer'
                            : 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                        }`}
                      >
                        {isChatInputLocked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{isChatInputLocked ? t.lockedBtn : t.sendBtn}</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}

            {activeDrawer === 'gm' && (
              <GMAssistantView
                lang={lang}
                hostId={currentUser.id}
                initialRoomId={virtualCardRoomId || (roomId.startsWith('GM-') ? roomId : undefined)}
                initialPlayerCount={villageSize}
                initialDeckMode={gmDeckMode}
                onOpenVirtualCards={(code) => {
                  setVirtualCardRoomId(code);
                  setActiveDrawer('none');
                  setShellState('gm_player');
                  try {
                    window.history.replaceState(null, '', `?gm=${encodeURIComponent(code)}`);
                  } catch {
                    // ignore
                  }
                }}
              />
            )}

            {activeDrawer === 'cards' && (
              <VirtualCardPlayerView
                initialRoomId={virtualCardRoomId}
                currentUser={currentUser}
                lang={lang}
              />
            )}

            {activeDrawer === 'leaderboard' && <LeaderboardView lang={lang} />}
            {activeDrawer === 'history' && <MatchHistoryView lang={lang} />}
            {activeDrawer === 'encyclopedia' && <RoleEncyclopediaView lang={lang} />}
          </div>
        </div>
  );
}
