import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { RoleRevealRoster } from './RoleRevealRoster';
import { RoleArt } from './art/RoleArt';
import { CardBack } from './art/CardBack';
import { FactionSeal } from './art/FactionSeal';
import { ROLES } from '../game/roles';
import type { NotebookTimelineEvent } from '../game/agrouMechanics';
import { getPersonalGameOverResult } from '../game/rules';
import { LobbyParticipant } from './RoomLobbyModal';
import { UserProfileData } from './SocialLoginModal';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimePlayerPose, RealtimeTimerConfig } from '../server/realtimeRooms';
import { GameMode, Language, Player, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { BookOpen, MessageSquare, Play } from 'lucide-react';
import { Button } from './ui/Button';
import { Seal } from './ui/Seal';

const TEXT = {
  vi: {
    title: { werewolves: 'Phe Sói thắng', villagers: 'Dân làng thắng', lovers: 'Cặp đôi thắng', tanner: 'Kẻ Chán Đời thắng', draw: 'Hòa, cả làng không còn ai' },
    seal: { won: 'THẮNG', lost: 'THUA', draw: 'HÒA' },
    side: { werewolves: 'Phe Sói', villagers: 'Phe Dân', lovers: 'Cặp đôi', tanner: 'Kẻ Chán Đời', draw: 'Không ai' },
    youAre: (role: string) => `Bạn là ${role}.`,
    rounds: (n: number) => `${n} đêm`,
    moments: 'Khoảnh khắc chính',
    chat: 'Chat',
    notes: 'Sổ tay',
  },
  en: {
    title: { werewolves: 'The wolves win', villagers: 'The village wins', lovers: 'The lovers win', tanner: 'The Tanner wins', draw: 'Draw: nobody survived' },
    seal: { won: 'WIN', lost: 'LOSS', draw: 'DRAW' },
    side: { werewolves: 'Wolves', villagers: 'Village', lovers: 'Lovers', tanner: 'Tanner', draw: 'Nobody' },
    youAre: (role: string) => `You were the ${role}.`,
    rounds: (n: number) => `${n} nights`,
    moments: 'Key moments',
    chat: 'Chat',
    notes: 'Notes',
  },
} as const;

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
  const personalResult = getPersonalGameOverResult(me, gameResult.winner, lang, gameResult.won);
  const tx = TEXT[lang] || TEXT.en;
  const winner = (gameResult.winner in tx.title ? gameResult.winner : 'villagers') as keyof typeof tx.title;
  const art = WINNER_ART[winner];
  const reason =
    lang === 'vi'
      ? gameResult.reason
      : { werewolves: t.winReasonWerewolves, villagers: t.winReasonVillagers, lovers: t.winReasonLovers, tanner: t.winReasonTanner, draw: t.winReasonDraw }[winner];
  const myRole = ROLES[me.roleId];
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
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.finalResultBadge}
      data-testid="game-over-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-start sm:p-6 [@media(max-height:500px)]:justify-end [@media(max-height:500px)]:!p-2 pointer-events-auto"
    >
      <div className="ui-panel flex flex-col w-full max-h-[90dvh] overflow-hidden sm:max-h-none sm:w-[35rem] [@media(max-height:500px)]:!w-full [@media(max-height:500px)]:!max-h-none [@media(max-height:500px)]:self-stretch pb-[env(safe-area-inset-bottom)]">
        {/* Scrolling body; the buttons are a separate footer so they never sit on top of the cards. */}
        {/* Short landscape: result on the left, the village on the right. The fade says "there is more below". */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-6 [@media(max-height:500px)]:p-3 space-y-4 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] [@media(max-height:500px)]:gap-4 [@media(max-height:500px)]:space-y-0 [@media(max-height:500px)]:items-start [mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)]">
          <div className="flex gap-3 sm:gap-4 items-start">
            <figure className="shrink-0 w-20 sm:w-40 [@media(max-height:500px)]:!w-20">
              <div className="rounded-cut border-4 border-ink overflow-hidden">
                {art ? <RoleArt role={art} className="block w-full aspect-[300/380]" /> : <CardBack className="block w-full aspect-[3/5]" />}
              </div>
              {/* Says whose picture this is: it is the winning side, not the viewer's role. */}
              <figcaption className="mt-0.5 flex flex-wrap items-center justify-center gap-x-1 text-[12px] font-bold text-fg-muted">
                {art && <FactionSeal faction={ROLES[art].faction} size={18} />}
                <span className="whitespace-nowrap">{tx.side[winner]}</span>
              </figcaption>
            </figure>
            <div className="min-w-0 flex-1 space-y-2 [@media(max-height:500px)]:space-y-1">
              <div className="flex items-center gap-3">
                <Seal size={80} stamp>
                  <span className="text-[1.15rem]">{tx.seal[personalResult.isDraw ? 'draw' : personalResult.won ? 'won' : 'lost']}</span>
                </Seal>
                {gameResult.eloDelta !== null && (
                  <span className={`font-title text-name tabular-nums ${gameResult.eloDelta >= 0 ? 'text-calm' : 'text-danger'}`}>
                    {gameResult.eloDelta >= 0 ? `+${gameResult.eloDelta}` : gameResult.eloDelta} ELO
                  </span>
                )}
              </div>
              {/* The viewer's own result comes first, then which side won and why. */}
              <p data-testid="gameover-personal-result" className="text-[1.0625rem] font-bold leading-snug">
                {personalResult.label.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '').replace(/([^!.])$/, '$1.')}{' '}
                {tx.youAre((myRole.name[lang] || myRole.name.vi).replace(/ (?!\()/g, '\u00a0'))}
              </p>
              <h3 className="font-title text-name sm:text-title leading-[1.15] text-accent [@media(max-height:500px)]:!text-name">{tx.title[winner]}</h3>
              <p className="hidden sm:block [@media(max-height:500px)]:!hidden text-caption text-fg-muted text-balance">{reason}</p>
              <p className="text-caption font-bold text-fg-muted tabular-nums">
                {tx.rounds(gameResult.rounds)}
              </p>
              {gameResult.eloDelta === null && (
                <p data-testid="gameover-elo-info" className="text-[12px] text-fg-muted">{eloNote}</p>
              )}
            </div>
          </div>

          <div className="space-y-4 min-w-0">
          <RoleRevealRoster players={players} meId={me.id} lang={lang} winner={gameResult.winner} scroll={false} />

          {moments.length > 0 && (
            <section data-testid="gameover-moments" className="space-y-1">
              <h4 className="text-caption font-bold text-fg-muted">{tx.moments}</h4>
              <ul className="space-y-1 text-[0.875rem] leading-snug">
                {moments.slice(-3).map((ev) => (
                  <li key={ev.id} className="border-l-4 border-accent pl-2">
                    <b>{ev.phaseLabel}</b> · {ev.text.replace(/^(\p{Extended_Pictographic}\uFE0F?\s*)+/u, '')}
                  </li>
                ))}
              </ul>
            </section>
          )}
          </div>
        </div>

        <div className="shrink-0 border-t-2 border-edge px-4 py-2 flex flex-col gap-2 [@media(max-height:500px)]:!py-2 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-2">
          {waitingHost ? (
            <p data-testid="gameover-online-waiting-host" className="flex-1 py-2 text-center font-bold text-fg-muted">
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
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={goHome}>
              {t.backToTitleBtn}
            </Button>
            <span className="flex gap-2">
              {onOpenChat && (
                <Button data-testid="gameover-open-chat-btn" onClick={onOpenChat}>
                  <MessageSquare className="w-4 h-4" aria-hidden />
                  {tx.chat}
                </Button>
              )}
              {onOpenNotebook && (
                <Button data-testid="gameover-open-notebook-btn" onClick={onOpenNotebook}>
                  <BookOpen className="w-4 h-4" aria-hidden />
                  {tx.notes}
                </Button>
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
