import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { RoleRevealRoster } from './RoleRevealRoster';
import { RoleArt } from './art/RoleArt';
import { CardBack } from './art/CardBack';
import type { NotebookTimelineEvent } from '../game/agrouMechanics';
import type { MatchStory } from '../game/matchStory';
import { getPersonalGameOverResult } from '../game/rules';
import { LobbyParticipant } from './RoomLobbyModal';
import { UserProfileData } from './SocialLoginModal';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimePlayerPose, RealtimeTimerConfig } from '../server/realtimeRooms';
import { GameMode, Language, Player, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { tagMe } from '../utils/tagMe';
import { BookOpen, MessageSquare, Play, ScrollText } from 'lucide-react';
import { Button } from './ui/Button';
import { Seal } from './ui/Seal';

// Loaded only when asked for: the pictures and the picture maker stay out of the first load.
const MatchScroll = React.lazy(() => import('./story/MatchScroll'));

const TEXT = {
  vi: {
    title: { werewolves: 'Phe Sói thắng', villagers: 'Dân làng thắng', lovers: 'Cặp đôi thắng', tanner: 'Kẻ Chán Đời thắng', draw: 'Hòa, cả làng không còn ai' },
    seal: { won: 'THẮNG', lost: 'THUA', draw: 'HÒA' },
    you: { won: 'Bạn thắng', lost: 'Bạn thua', draw: 'Hòa' },
    moments: 'Khoảnh khắc chính',
    story: 'Xem truyện ván này',
    chat: 'Chat',
    notes: 'Sổ tay',
  },
  en: {
    title: { werewolves: 'The wolves win', villagers: 'The village wins', lovers: 'The lovers win', tanner: 'The Tanner wins', draw: 'Draw: nobody survived' },
    seal: { won: 'WIN', lost: 'LOSS', draw: 'DRAW' },
    you: { won: 'You won', lost: 'You lost', draw: 'Draw' },
    moments: 'Key moments',
    story: 'See the tale',
    chat: 'Chat',
    notes: 'Notes',
  },
} as const;

/** Fixed per winning side: --accent follows the viewer (celadon for a ghost). */
const TITLE_TONE: Record<string, string> = { werewolves: 'text-danger', villagers: 'text-calm' };

/** The big print for the winning side; a draw shows the card back (nobody left). */
const WINNER_ART: Record<string, RoleId | undefined> = {
  werewolves: 'werewolf',
  villagers: 'villager',
  lovers: 'cupid',
  tanner: 'tanner',
};

export interface GameOverModalProps {
  currentUser: UserProfileData;
  gameMode: GameMode;
  gameResult: { winner: string; reason: string; rounds: number; eloDelta: number | null; eloNote?: 'online' | 'solo'; won: boolean; survivors: number; };
  handleStartMatch: (customCount?: number | undefined, forcedRole?: "random" | RoleId | undefined, modeOverride?: GameMode | undefined, customRoomId?: string | undefined, customParticipants?: LobbyParticipant[] | undefined, serverMatchRoles?: Record<string, RoleId> | undefined, serverTimerConfig?: RealtimeTimerConfig | undefined, autoOpenRoleCard?: boolean, initialMatchView?: OnlinePlayerMatchView | undefined, initialServerNow?: number | undefined, initialChatMessages?: RealtimeChatMessage[] | undefined) => void;
  lang: Language;
  me: Player;
  onOpenChat?: () => void;
  onOpenNotebook?: () => void;
  /** The viewer's own match log (already filtered to what they saw); the last events are shown. */
  moments?: NotebookTimelineEvent[];
  players: Player[];
  turnedCursedIds?: string[];
  /** The match as recorded night by night; null/undefined = nothing to tell (older room). */
  story?: MatchStory | null;
  remotePlayerPosesRef: RefObject<Record<string, RealtimePlayerPose>>;
  resetMatchUiState: () => void;
  roomId: string;
  setActiveOnlineRoomCode: (code: string | null) => void;
  setLobbyResetKey: Dispatch<SetStateAction<number>>;
  setOnlineMatchView: Dispatch<SetStateAction<OnlinePlayerMatchView | null>>;
  setShellState: Dispatch<SetStateAction<"gameover" | "gm_host" | "gm_player" | "paused" | "playing" | "title">>;
  t: UITranslationSchema;
}

export function GameOverModal({
  currentUser,
  gameMode,
  gameResult,
  handleStartMatch,
  lang,
  me,
  onOpenChat,
  onOpenNotebook,
  moments = [],
  players,
  story,
  turnedCursedIds,
  remotePlayerPosesRef,
  resetMatchUiState,
  roomId,
  setActiveOnlineRoomCode,
  setLobbyResetKey,
  setOnlineMatchView,
  setShellState,
  t,
}: GameOverModalProps) {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef);
  const [storyOpen, setStoryOpen] = React.useState(false);
  const storyBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const hasStory = Boolean(story?.ch.length);
  const closeStory = () => {
    setStoryOpen(false);
    requestAnimationFrame(() => storyBtnRef.current?.focus());
  };
  // Only deaths: a quiet night or a seer check never decides a match.
  const keyMoments = moments.filter((m) => m.tone === 'death').slice(-3).reverse();
  const personalResult = getPersonalGameOverResult(me, gameResult.winner, lang, gameResult.won);
  const tx = TEXT[lang] || TEXT.en;
  const winner = (gameResult.winner in tx.title ? gameResult.winner : 'villagers') as keyof typeof tx.title;
  const art = WINNER_ART[winner];
  // One sentence: drop the bracketed names and counts (the cards show them) and any second sentence.
  const reason = (
    lang === 'vi'
      ? gameResult.reason
      : { werewolves: t.winReasonWerewolves, villagers: t.winReasonVillagers, lovers: t.winReasonLovers, tanner: t.winReasonTanner, draw: t.winReasonDraw }[winner]
  )
    .replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, '') // names may carry brackets of their own: "(Minh (Bot))"
    .split(/(?<=[.!])\s/)[0];
  const eloNote = gameResult.eloNote === 'solo' ? t.eloNotCountedSolo : t.eloNotCounted;
  const waitingHost = gameMode === 'online' && !me.isHost;

  const goHome = () => {
    if (gameMode === 'online' && roomId) {
      realtimeClient.leaveRoom(roomId, currentUser.id);
      setActiveOnlineRoomCode(null);
      remotePlayerPosesRef.current = {};
      setOnlineMatchView(null);
    }
    resetMatchUiState();
    setLobbyResetKey((k) => k + 1);
    setShellState('title');
  };

  return (
    <>
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.finalResultBadge}
      data-testid="game-over-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-start sm:p-6 [@media(max-height:500px)]:!justify-start [@media(max-height:500px)]:!p-2 pointer-events-auto"
    >
      <div className={`ui-panel animate-sheet-up ${personalResult.won ? '' : '!bg-none'} flex flex-col w-full max-h-[78dvh] overflow-hidden sm:max-h-none sm:w-[35rem] [@media(max-height:500px)]:!w-[59vw] [@media(max-height:500px)]:min-w-[min(100%,20rem)] [@media(max-height:500px)]:!max-h-none [@media(max-height:500px)]:self-stretch pb-[env(safe-area-inset-bottom)]`}>
        {/* Scrolling body; the buttons are a separate footer so they never sit on top of the cards. */}
        {/* Short landscape: the panel takes the left 59% so the 3D scene (winners cheering) shows on the right; one column, scrolls. */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-6 [@media(max-height:500px)]:p-2 flex flex-col gap-3 [@media(max-height:500px)]:gap-1.5 [mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)]">
          <div className="shrink-0 flex gap-3 sm:gap-4 items-center pb-2 [@media(max-height:500px)]:pb-0">
            {/* The winning side as a print, with the viewer's own verdict stamped on it once the panel is in. */}
            <div className="relative shrink-0 w-28 sm:w-36 [@media(max-height:500px)]:!w-[4.5rem]">
              <div className="rounded-cut border-4 border-ink overflow-hidden">
                {art ? <RoleArt role={art} className="block w-full aspect-[300/380]" /> : <CardBack className="block w-full aspect-[3/5]" />}
              </div>
              <div data-testid="gameover-personal-result" className="absolute -left-2 -bottom-2 origin-bottom-left [@media(max-height:500px)]:scale-75">
                <Seal size={76} stamp className="[animation-delay:.3s]" label={personalResult.label.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}>
                  <span className="text-[1.1rem]">{tx.seal[personalResult.isDraw ? 'draw' : personalResult.won ? 'won' : 'lost']}</span>
                </Seal>
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-2 [@media(max-height:500px)]:space-y-0">
              {/* The player's own verdict is the headline: "the wolves win" over a loss read like a win. */}
              <h3 className={`font-title text-title leading-[1.1] [@media(max-height:500px)]:!text-name ${personalResult.isDraw ? 'text-fg' : personalResult.won ? 'text-calm' : 'text-danger'}`}>
                {tx.you[personalResult.isDraw ? 'draw' : personalResult.won ? 'won' : 'lost']}
              </h3>
              <p className={`text-body font-bold leading-snug ${TITLE_TONE[winner] ?? 'text-fg'}`}>{tx.title[winner]}</p>
              <p data-testid="gameover-reason" className="text-caption text-fg-muted text-balance">{reason}</p>
              {gameResult.eloDelta !== null ? (
                <p className={`font-title text-name tabular-nums ${gameResult.eloDelta >= 0 ? 'text-calm' : 'text-danger'}`}>
                  {gameResult.eloDelta >= 0 ? `+${gameResult.eloDelta}` : gameResult.eloDelta} ELO
                </p>
              ) : (
                <p data-testid="gameover-elo-info" className="text-[12px] text-fg-muted">{eloNote}</p>
              )}
            </div>
          </div>

          <div className="shrink-0 min-w-0 order-3">
            <RoleRevealRoster players={players} turnedCursedIds={turnedCursedIds} meId={me.id} lang={lang} winner={gameResult.winner} scroll={false} />
          </div>

          {(keyMoments.length > 0 || hasStory) && (
            <div className="shrink-0 flex items-center gap-2 order-2">
              {keyMoments.length > 0 && (
                // Above the cards, newest first: the death that ended the match is the first line.
                <section data-testid="gameover-moments" className="min-w-0 flex-1 space-y-1">
                  <h4 className="sr-only">{tx.moments}</h4>
                  <ul className={`space-y-1 text-[0.875rem] leading-snug ${hasStory ? 'portrait:leading-tight portrait:-my-1.5' : ''}`}>
                    {keyMoments.map((ev) => (
                      // Phone, either way up: only the deciding line, so the roles stay in view.
                      <li key={ev.id} className="border-l-4 border-accent pl-2 portrait:[&:not(:first-child)]:hidden [@media(max-height:500px)]:[&:not(:first-child)]:hidden">
                        <b>{ev.phaseLabel}</b> · {/* The label already says which night. */}
                        {tagMe(ev.text.replace(/^(\p{Extended_Pictographic}\uFE0F?\s*)+/u, '').replace(/^(Đêm qua|Last night):\s*/, ''), me.name, lang, players.map((p) => p.name))}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {hasStory && (
                <Button
                  data-testid="gameover-story-btn"
                  onClick={(e) => {
                    storyBtnRef.current = e.currentTarget;
                    setStoryOpen(true);
                  }}
                  // Beside the moments it borrows the gaps around the row, so the result sheet does not grow.
                  className={`shrink-0 !h-11 !min-h-11 !px-2 !py-0 !gap-1 !text-caption !leading-4 ${keyMoments.length ? 'w-[8.25rem] -my-3 [@media(max-height:500px)]:!-mt-5 [@media(max-height:500px)]:!mb-0' : 'w-full'}`}
                >
                  <ScrollText className="w-4 h-4 shrink-0" aria-hidden />
                  {tx.story}
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t-2 border-edge px-4 py-2 flex flex-col gap-2 [@media(max-height:500px)]:!py-2 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-2">
          {waitingHost ? (
            <p data-testid="gameover-online-waiting-host" className="flex-1 py-2 text-center font-bold text-fg-muted [@media(max-height:500px)]:basis-full [@media(max-height:500px)]:!py-0 [@media(max-height:500px)]:text-caption">
              {t.waitingHostRematch.replace(/^⏳\s*/, '')}
            </p>
          ) : (
            <Button
              variant="primary"
              data-testid={gameMode === 'online' ? 'gameover-online-rematch-btn' : 'gameover-rematch-btn'}
              onClick={() =>
                gameMode === 'online'
                  ? realtimeClient.restartMatch(roomId)
                  : // true = reveal the new role card like a fresh start
                    handleStartMatch(undefined, undefined, undefined, undefined, undefined, undefined, undefined, true)
              }
              className="w-full [@media(max-height:500px)]:!min-h-11 [@media(max-height:500px)]:flex-1 whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden />
              {t.playAgainBtn}
            </Button>
          )}
          <div className="flex items-center justify-between gap-2 [@media(max-height:500px)]:flex-1">
            <Button variant="ghost" onClick={goHome} className="whitespace-nowrap !px-1">
              {t.backToTitleBtn}
            </Button>
            <span className="flex gap-2">
              {onOpenChat && (
                <Button data-testid="gameover-open-chat-btn" onClick={onOpenChat} className="whitespace-nowrap !px-3">
                  <MessageSquare className="w-4 h-4" aria-hidden />
                  {tx.chat}
                </Button>
              )}
              {onOpenNotebook && (
                <Button data-testid="gameover-open-notebook-btn" onClick={onOpenNotebook} className="whitespace-nowrap !px-3">
                  <BookOpen className="w-4 h-4" aria-hidden />
                  {tx.notes}
                </Button>
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
    {storyOpen && story && (
      <React.Suspense fallback={null}>
        <MatchScroll story={story} players={players} winner={gameResult.winner} lang={lang} onClose={closeStory} />
      </React.Suspense>
    )}
    </>
  );
}
