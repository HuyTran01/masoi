import type { Dispatch, SetStateAction } from 'react';
import type { GMDeckMode } from '../../server/gmRooms';
import type { DrawerTool, Language } from '../../types/game';
import { GMAssistantView } from '../GMAssistantView';
import { LeaderboardView } from '../LeaderboardView';
import { MatchHistoryView } from '../MatchHistoryView';
import { RoleEncyclopediaView } from '../RoleEncyclopediaView';
import type { UserProfileData } from '../SocialLoginModal';
import { VirtualCardPlayerView } from '../VirtualCardPlayerView';

interface MenuDrawerBodyProps {
  activeDrawer: DrawerTool;
  currentUser: UserProfileData;
  gmDeckMode: GMDeckMode;
  lang: Language;
  roomId: string;
  setActiveDrawer: Dispatch<SetStateAction<DrawerTool>>;
  setShellState: Dispatch<SetStateAction<"gameover" | "gm_host" | "gm_player" | "paused" | "playing" | "title">>;
  setVirtualCardRoomId: Dispatch<SetStateAction<string>>;
  villageSize: number;
  virtualCardRoomId: string;
}

export function MenuDrawerBody({
  activeDrawer,
  currentUser,
  gmDeckMode,
  lang,
  roomId,
  setActiveDrawer,
  setShellState,
  setVirtualCardRoomId,
  villageSize,
  virtualCardRoomId,
}: MenuDrawerBodyProps) {
  return (
    <>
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
    </>
  );
}
