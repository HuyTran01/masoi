import { useRef, type Dispatch, type SetStateAction } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { replaceUrl, useBack } from '../../hooks/useBack';
import { BookOpen, House, Volume2, VolumeX, X } from 'lucide-react';
import type { GMDeckMode } from '../../server/gmRooms';
import type { DrawerTool, Language } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { realtimeClient } from '../../utils/realtimeClient';
import { sound } from '../../utils/sound';
import { heldGMTable } from '../../utils/gmTable';
import { GMAssistantView } from '../GMAssistantView';
import { RoleEncyclopediaView } from '../RoleEncyclopediaView';
import type { UserProfileData } from '../SocialLoginModal';
import { IconButton } from '../ui/Button';
import { ScrollCue } from '../ui/ScrollCue';
import { VirtualCardPlayerView } from '../VirtualCardPlayerView';

interface GmShellProps {
  isHostShell: boolean;
  lang: Language;
  t: UITranslationSchema;
  activeDrawer: DrawerTool;
  setActiveDrawer: (drawer: DrawerTool) => void;
  isMuted: boolean;
  setIsMuted: (muted: boolean) => void;
  handleChangeLanguage: (lang: Language) => void;
  gmHostStorageKey: string;
  onRoomCodeChange: (code: string) => void;
  setGameMode: (mode: 'ai_practice') => void;
  setLobbyResetKey: Dispatch<SetStateAction<number>>;
  setShellState: (state: 'title' | 'gm_player') => void;
  currentUser: UserProfileData;
  virtualCardRoomId: string;
  roomId: string;
  villageSize: number;
  gmDeckMode: GMDeckMode;
}

export function GmShell({
  isHostShell,
  lang,
  t,
  activeDrawer,
  setActiveDrawer,
  isMuted,
  setIsMuted,
  handleChangeLanguage,
  gmHostStorageKey,
  onRoomCodeChange,
  setGameMode,
  setLobbyResetKey,
  setShellState,
  currentUser,
  virtualCardRoomId,
  roomId,
  villageSize,
  gmDeckMode,
}: GmShellProps) {
  // Stacks above the host menu, so Tab must stay in here.
  const rulesRef = useRef<HTMLDivElement>(null);
  useFocusTrap(activeDrawer === 'encyclopedia', rulesRef);
  useBack(activeDrawer === 'encyclopedia', () => setActiveDrawer('none'));
  // A player card has nothing to close: Back stays put instead of dropping the card.
  useBack(!isHostShell, () => {}, true);

  const exit = () => {
    // Home keeps the moderator's table: only "new match" drops a game. A player's screen never touches it.
    if (isHostShell) {
      try {
        const held = JSON.parse(sessionStorage.getItem(gmHostStorageKey) || 'null');
        if (held && heldGMTable(held.code, lang)) sessionStorage.setItem(gmHostStorageKey, JSON.stringify({ ...held, home: true }));
        else sessionStorage.removeItem(gmHostStorageKey);
      } catch {
        // ignore
      }
    }
    realtimeClient.unsubscribeGM();
    setActiveDrawer('none');
    setGameMode('ai_practice');
    setLobbyResetKey((k) => k + 1);
    setShellState('title');
    try {
      if (window.location.search) {
        replaceUrl(window.location.pathname);
      }
    } catch {
      // ignore
    }
  };

  // Rules, sound, language. The host has them in its menu, the player in the header.
  const tools = (
    <div className="flex items-center gap-2">
      <IconButton label={t.drawerRulesTitle} onClick={() => setActiveDrawer(activeDrawer === 'encyclopedia' ? 'none' : 'encyclopedia')}>
        <BookOpen className="w-6 h-6" strokeWidth={2.5} aria-hidden />
      </IconButton>
      <IconButton label={t.toggleSound} data-muted={isMuted} onClick={() => setIsMuted(sound.toggleMute())}>
        {isMuted ? <VolumeX className="w-6 h-6" strokeWidth={2.5} aria-hidden /> : <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />}
      </IconButton>
      <select
        value={lang}
        onChange={(e) => handleChangeLanguage(e.target.value as Language)}
        aria-label={lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
        className="min-h-11 bg-surface-2 border-2 border-edge text-base font-bold rounded-cut px-2 text-fg cursor-pointer"
      >
        <option value="vi">VI</option>
        <option value="en">EN</option>
      </select>
    </div>
  );

  return (
    <div
      data-testid={isHostShell ? 'gm-host-standalone-shell' : 'gm-player-standalone-shell'}
      data-phase="night"
      // Held sideways, the notch is on one side: the player's phone keeps clear of both (the host's table does it itself).
      className={`h-dvh w-screen flex flex-col bg-bg text-fg ${isHostShell ? '' : 'pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]'}`}
    >
      {isHostShell ? (
        <GMAssistantView
          lang={lang}
          hostId={currentUser.id}
          onRoomCodeChange={onRoomCodeChange}
          initialRoomId={virtualCardRoomId || (roomId.startsWith('GM-') ? roomId : undefined)}
          initialPlayerCount={villageSize}
          initialDeckMode={gmDeckMode}
          shellTools={tools}
          onExit={exit}
        />
      ) : (
        <>
          <header className="shrink-0 flex items-center justify-between gap-2 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] border-b-2 border-edge bg-surface">
            <IconButton label={t.homeBtn} data-testid="gm-exit-to-title-btn" onClick={exit}>
              <House className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            </IconButton>
            {tools}
          </header>
          <main className="flex-1 min-h-0 flex flex-col">
            <ScrollCue className="px-3 py-3">
              <VirtualCardPlayerView initialRoomId={virtualCardRoomId} currentUser={currentUser} lang={lang} />
            </ScrollCue>
          </main>
        </>
      )}

      {/* Role quick reference */}
      {activeDrawer === 'encyclopedia' && (
        <div
          ref={rulesRef}
          role="dialog"
          aria-modal="true"
          aria-label={t.drawerRulesTitle}
          onClick={() => setActiveDrawer('none')}
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-bg/[.88]"
        >
          <div onClick={(e) => e.stopPropagation()} className="ui-panel w-full max-w-4xl max-h-full !p-0 flex flex-col">
            <div className="shrink-0 flex items-center justify-between gap-2 p-2 pl-4 border-b-2 border-edge">
              <h2 className="text-name text-accent">{t.drawerRulesTitle}</h2>
              <IconButton label={t.closeEsc} onClick={() => setActiveDrawer('none')}>
                <X className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5">
              <RoleEncyclopediaView lang={lang} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
