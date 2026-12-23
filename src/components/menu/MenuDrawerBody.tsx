import React from 'react';
import type { GMDeckMode } from '../../server/gmRooms';
import type { DrawerTool, Language } from '../../types/game';
import { LeaderboardView } from '../LeaderboardView';
import { MatchHistoryView } from '../MatchHistoryView';
import { RoleEncyclopediaView } from '../RoleEncyclopediaView';
import type { UserProfileData } from '../SocialLoginModal';

// The Game Master screens stay out of the first load (see GmShell in App).
const GMAssistantView = React.lazy(() => import('../GMAssistantView').then((m) => ({ default: m.GMAssistantView })));
const VirtualCardPlayerView = React.lazy(() => import('../VirtualCardPlayerView').then((m) => ({ default: m.VirtualCardPlayerView })));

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
    <React.Suspense fallback={null}>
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

      {activeDrawer === 'leaderboard' && <LeaderboardView lang={lang} />}
      {activeDrawer === 'history' && <MatchHistoryView lang={lang} />}
      {activeDrawer === 'encyclopedia' && <RoleEncyclopediaView lang={lang} />}
    </React.Suspense>
  );
}
