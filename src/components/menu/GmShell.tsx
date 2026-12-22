import type { Dispatch, SetStateAction } from 'react';
import { BookOpen, Shield, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import type { GMDeckMode } from '../../server/gmRooms';
import type { DrawerTool, Language } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { realtimeClient } from '../../utils/realtimeClient';
import { sound } from '../../utils/sound';
import { GMAssistantView } from '../GMAssistantView';
import { RoleEncyclopediaView } from '../RoleEncyclopediaView';
import type { UserProfileData } from '../SocialLoginModal';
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
  setGameMode: (mode: 'ai_practice') => void;
  setLobbyResetKey: Dispatch<SetStateAction<number>>;
  setShellState: (state: 'title' | 'gm_player') => void;
  currentUser: UserProfileData;
  virtualCardRoomId: string;
  roomId: string;
  villageSize: number;
  gmDeckMode: GMDeckMode;
  setVirtualCardRoomId: (code: string) => void;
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
  setGameMode,
  setLobbyResetKey,
  setShellState,
  currentUser,
  virtualCardRoomId,
  roomId,
  villageSize,
  gmDeckMode,
  setVirtualCardRoomId,
}: GmShellProps) {
  return (
    <div
      data-testid={isHostShell ? 'gm-host-standalone-shell' : 'gm-player-standalone-shell'}
      className="min-h-dvh w-screen overflow-y-auto bg-wood-950 text-parchment-100 flex flex-col"
    >
      {/* Minimal Real-Life Companion Header */}
      <header className="sticky top-0 z-30 bg-wood-900/95 border-b border-wood-border px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 shrink-0">
            {isHostShell ? <Shield className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
          </span>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-black text-amber-200 truncate">
              {isHostShell ? t.gmHostShellTitle : t.gmPlayerShellTitle}
            </div>
            <div className="text-[10px] text-parchment-muted truncate">
              {isHostShell ? t.gmHostShellSubtitle : t.gmPlayerShellSubtitle}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label={t.drawerRulesTitle}
            title={t.drawerRulesTitle}
            onClick={() =>
              setActiveDrawer(activeDrawer === 'encyclopedia' ? 'none' : 'encyclopedia')
            }
            className="px-2.5 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 border border-wood-border text-xs font-bold text-emerald-300 flex items-center gap-1 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.rulesShort}</span>
          </button>

          <button
            type="button"
            aria-pressed={isMuted}
            onClick={() => {
              const m = sound.toggleMute();
              setIsMuted(m);
            }}
            aria-label={t.toggleSound}
            className="p-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 cursor-pointer"
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 text-parchment-muted" />
            ) : (
              <Volume2 className="w-4 h-4 text-emerald-400" />
            )}
          </button>

          <select
            value={lang}
            onChange={(e) => handleChangeLanguage(e.target.value as Language)}
            aria-label={lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
            className="bg-wood-800 border border-wood-border text-xs font-bold rounded-lg px-2 py-1.5 text-amber-100 cursor-pointer"
          >
            <option value="vi">🇻🇳 VI</option>
            <option value="en">🇬🇧 EN</option>
          </select>

          <button
            type="button"
            data-testid="gm-exit-to-title-btn"
            onClick={() => {
              try {
                sessionStorage.removeItem(gmHostStorageKey);
              } catch {
                // ignore
              }
              realtimeClient.unsubscribeGM();
              setActiveDrawer('none');
              setGameMode('ai_practice');
              setLobbyResetKey((k) => k + 1);
              setShellState('title');
              try {
                if (window.location.search) {
                  window.history.replaceState(null, '', window.location.pathname);
                }
              } catch {
                // ignore
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 border border-wood-border text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t.homeBtn}</span>
          </button>
        </div>
      </header>

      {/* Main Standalone Real-Life Companion Content */}
      <main className="flex-1 w-full px-3 sm:px-6 py-4 sm:py-6">
        {isHostShell ? (
          <GMAssistantView
            lang={lang}
            hostId={currentUser.id}
            initialRoomId={virtualCardRoomId || (roomId.startsWith('GM-') ? roomId : undefined)}
            initialPlayerCount={villageSize}
            initialDeckMode={gmDeckMode}
            onOpenVirtualCards={(code) => {
              setVirtualCardRoomId(code);
              setShellState('gm_player');
              try {
                window.history.replaceState(null, '', `?gm=${encodeURIComponent(code)}`);
              } catch {
                // ignore
              }
            }}
          />
        ) : (
          <VirtualCardPlayerView
            initialRoomId={virtualCardRoomId}
            currentUser={currentUser}
            lang={lang}
          />
        )}
      </main>

      {/* Optional Role Encyclopedia Quick Reference Modal */}
      {activeDrawer === 'encyclopedia' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.drawerRulesTitle}
          onClick={() => setActiveDrawer('none')}
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5"
          style={{ backgroundColor: 'rgba(5, 8, 17, 0.88)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-4xl max-h-[86dvh] bg-[#0b101e] border-2 border-amber-600/50 rounded-2xl p-4 sm:p-5 overflow-y-auto shadow-2xl"
          >
            <div className="sticky top-0 z-20 bg-wood-900/95 -mx-4 sm:-mx-5 px-4 sm:px-5 pt-1 flex items-center justify-between border-b border-wood-border pb-3 mb-4">
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
                {t.drawerRulesTitle}
              </span>
              <button
                type="button"
                onClick={() => setActiveDrawer('none')}
                className="px-3 py-1 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>{t.closeEsc}<span className="hidden [@media(pointer:fine)]:inline"> [Esc]</span></span>
              </button>
            </div>
            <RoleEncyclopediaView lang={lang} />
          </div>
        </div>
      )}
    </div>
  );
}
