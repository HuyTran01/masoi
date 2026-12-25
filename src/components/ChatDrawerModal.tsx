import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { UserProfileData } from './SocialLoginModal';
import { GMDeckMode } from '../server/gmRooms';
import { ChatMessage, DrawerTool, GameMode, Language, Phase, Player } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { UseOnlineVoiceResult } from '../utils/useOnlineVoice';
import { X } from 'lucide-react';
import { ChatPanel, ChatTabs } from './hud/ChatPanel';
import { Sheet } from './ui/Sheet';
import { RoleEmblem } from './icons/RoleEmblems';
import { MenuDrawerBody } from './menu/MenuDrawerBody';
import { MENU_TEXT } from '../utils/i18nMenu';

const MOTIF = { leaderboard: 'bodyguard', history: 'elder', encyclopedia: 'seer' } as const;

export interface ChatDrawerModalProps {
  activeDrawer: DrawerTool;
  activeSpeakers: string[];
  chatBottomRef: RefObject<HTMLDivElement | null>;
  chatInput: string;
  chatNotice: string;
  /** Pack lines not looked at yet: marked on the Wolf tab. */
  packNew?: boolean;
  chatTab: "ghost" | "main" | "wolf";
  currentUser: UserProfileData;
  onSignIn: () => void;
  gameMode: GameMode;
  gmDeckMode: GMDeckMode;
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
  setActiveDrawer: Dispatch<SetStateAction<DrawerTool>>;
  setChatInput: Dispatch<SetStateAction<string>>;
  setChatTab: Dispatch<SetStateAction<"ghost" | "main" | "wolf">>;
  setLobbyResetKey: Dispatch<SetStateAction<number>>;
  setShellState: Dispatch<SetStateAction<"gameover" | "gm_host" | "gm_player" | "paused" | "playing" | "title">>;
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
  onSignIn,
  gameMode,
  gmDeckMode,
  handleSendMessage,
  handleToggleMicSafe,
  handleTriggerUserSpeech,
  isMicOn,
  lang,
  me,
  messages,
  onRetryMessage,
  onlineVoice,
  packNew,
  phase,
  players,
  roomId,
  setActiveDrawer,
  setChatInput,
  setChatTab,
  setLobbyResetKey,
  setShellState,
  t,
  villageSize,
  virtualCardRoomId,
}: ChatDrawerModalProps) {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  // The menu screens use the shared Sheet too (its own focus trap and Escape).
  const sheetTitle =
    activeDrawer === 'leaderboard' || activeDrawer === 'history' || activeDrawer === 'encyclopedia'
      ? MENU_TEXT[lang][activeDrawer === 'encyclopedia' ? 'rules' : activeDrawer]
      : null;
  useFocusTrap(activeDrawer !== 'none' && activeDrawer !== 'chat' && !sheetTitle, dialogRef);
  const body = (
    <MenuDrawerBody
      activeDrawer={activeDrawer}
      currentUser={currentUser}
      onSignIn={onSignIn}
      gmDeckMode={gmDeckMode}
      lang={lang}
      roomId={roomId}
      villageSize={villageSize}
      virtualCardRoomId={virtualCardRoomId}
    />
  );
  if (sheetTitle) {
    return (
      <Sheet title={sheetTitle} motif={<RoleEmblem roleId={MOTIF[activeDrawer as keyof typeof MOTIF]} />} closeLabel={MENU_TEXT[lang].close} onClose={() => setActiveDrawer('none')} data-testid="menu-sheet">
        <div className="max-sm:min-h-[70dvh] max-sm:has-[[data-testid=leaderboard-empty]]:min-h-0">{body}</div>
      </Sheet>
    );
  }
  if (activeDrawer === 'chat') {
    // In the match the village stays visible and clickable beside the chat; over the result screen it is a dialog.
    return (
      <div className="relative z-[55] [:root:has([data-news])_&]:z-[39] sm:[@media(min-height:501px)]:[&_[role=dialog]]:!w-[max(17rem,min(22.5rem,50vw-4rem))] sm:[@media(max-height:500px)]:[&_[role=dialog]]:!w-[min(22.5rem,50vw-2.75rem)]">
        <Sheet
          title={
            <>
              <span className="sr-only">{t.drawerChatTitle}</span>
              <ChatTabs chatTab={chatTab} setChatTab={setChatTab} phase={phase} me={me} lang={lang} packNew={packNew} />
            </>
          }
          closeLabel={t.closeEsc}
          onClose={() => setActiveDrawer('none')}
          modal={phase === 'game_over'}
          data-testid="chat-drawer"
        >
          <ChatPanel
            activeDrawer={activeDrawer}
            activeSpeakers={activeSpeakers}
            chatBottomRef={chatBottomRef}
            chatInput={chatInput}
            chatNotice={chatNotice}
            chatTab={chatTab}
            gameMode={gameMode}
            handleSendMessage={handleSendMessage}
            handleToggleMicSafe={handleToggleMicSafe}
            handleTriggerUserSpeech={handleTriggerUserSpeech}
            isMicOn={isMicOn}
            lang={lang}
            me={me}
            messages={messages}
            onRetryMessage={onRetryMessage}
            onlineVoice={onlineVoice}
            phase={phase}
            players={players}
            roomId={roomId}
            setChatInput={setChatInput}
            setChatTab={setChatTab}
            t={t}
          />
        </Sheet>
      </div>
    );
  }
  return (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={
            activeDrawer === 'gm'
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
          className="bg-bg/[.84] fixed inset-0 z-[55] [:root:has([data-news])_&]:z-[39] flex items-center justify-center p-2.5 sm:p-4 [@media(max-height:320px)]:!p-1 pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-5xl max-h-[88dvh] [@media(max-height:500px)]:max-h-[97dvh] scroll-pt-16 scroll-pb-14 ui-panel px-3.5 pt-0 sm:px-5 pb-3.5 sm:pb-5 overflow-y-auto shadow-2xl`}
          >
            <div className="sticky top-0 z-20 bg-surface -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 pt-3.5 sm:pt-5 [@media(max-height:320px)]:!pt-1.5 flex items-center justify-between border-b border-edge pb-3 [@media(max-height:320px)]:!pb-1 mb-4 [@media(max-height:320px)]:!mb-1 gap-2">
              <span className="text-xs [@media(max-height:320px)]:!text-[10px] font-mono uppercase tracking-widest text-accent font-bold line-clamp-2 [@media(max-height:320px)]:!line-clamp-1 break-words">
                {activeDrawer === 'gm'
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
                className="px-3 py-1 [@media(max-height:320px)]:!px-2 [@media(max-height:320px)]:!py-0.5 [@media(max-height:320px)]:!min-h-0 rounded-lg ui-plaque text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span className="[@media(max-height:320px)]:!hidden">
                  {gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')
                    ? t.backToTitleEsc
                    : t.closeEsc}
                </span>
              </button>
            </div>

            {body}
          </div>
        </div>
  );
}
