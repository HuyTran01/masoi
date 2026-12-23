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
  villageSize: number;
  virtualCardRoomId: string;
}

export function MenuDrawerBody({
  activeDrawer,
  currentUser,
  gmDeckMode,
  lang,
  roomId,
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
        />
      )}

      {activeDrawer === 'cards' && (
        <VirtualCardPlayerView
          initialRoomId={virtualCardRoomId}
          currentUser={currentUser}
          lang={lang}
        />
      )}

      {activeDrawer === 'leaderboard' && <LeaderboardView lang={lang} currentUser={currentUser} />}
      {activeDrawer === 'history' && <MatchHistoryView lang={lang} currentUser={currentUser} />}
      {activeDrawer === 'encyclopedia' && <RoleEncyclopediaView lang={lang} />}
    </>
  );
}
