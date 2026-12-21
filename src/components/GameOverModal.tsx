import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { RoleEmblem } from './icons/RoleEmblems';
import { RoleRevealRoster } from './RoleRevealRoster';
import { getPersonalGameOverResult } from '../game/rules';
import { LobbyParticipant } from './RoomLobbyModal';
import { UserProfileData } from './SocialLoginModal';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimePlayerPose, RealtimeTimerConfig } from '../server/realtimeRooms';
import { GameMode, Language, Player, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { BookOpen, Heart, Info, MessageSquare, Play, Skull, Trophy, Users } from 'lucide-react';

export interface GameOverModalProps {
  currentUser: UserProfileData;
  gameMode: GameMode;
  gameResult: { winner: string; reason: string; rounds: number; eloDelta: number | null; eloNote?: 'online' | 'solo'; won: boolean; survivors: number; };
  handleStartMatch: (customCount?: number | undefined, forcedRole?: "random" | RoleId | undefined, modeOverride?: GameMode | undefined, customRoomId?: string | undefined, customParticipants?: LobbyParticipant[] | undefined, serverMatchRoles?: Record<string, RoleId> | undefined, serverTimerConfig?: RealtimeTimerConfig | undefined, autoOpenRoleCard?: boolean, initialMatchView?: OnlinePlayerMatchView | undefined, initialServerNow?: number | undefined, initialChatMessages?: RealtimeChatMessage[] | undefined) => void;
  lang: Language;
  me: Player;
  onOpenChat?: () => void;
  onOpenNotebook?: () => void;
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
  return (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={t.finalResultBadge}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(12, 8, 5, 0.9)' }}
        >
          <div className="w-full max-w-2xl max-h-[90dvh] [@media(max-height:500px)]:max-h-[97dvh] flex flex-col overflow-hidden bg-[#18110d] border border-wood-border rounded-2xl text-center shadow-2xl">
            {/* Scrolling body; the buttons below are a separate footer so they never sit on top of the role list. */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-rose-950 border-2 border-amber-400 mx-auto flex items-center justify-center text-4xl shadow-xl">
              {gameResult.winner === 'werewolves'
                ? <RoleEmblem roleId="werewolf" className="w-9 h-9 text-red-300" />
                : gameResult.winner === 'lovers'
                ? <Heart className="w-9 h-9 text-pink-300" aria-hidden />
                : gameResult.winner === 'tanner'
                ? <RoleEmblem roleId="tanner" className="w-9 h-9 text-purple-300" />
                : gameResult.winner === 'draw'
                ? <Users className="w-9 h-9 text-parchment-100" aria-hidden />
                : !gameResult.won
                ? <Skull className="w-9 h-9 text-rose-300" aria-hidden />
                : <Trophy className="w-9 h-9 text-amber-300" aria-hidden />}
            </div>

            <div>
              <div className="mb-2">
                <span
                  data-testid="gameover-personal-result"
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border ${
                    personalResult.isDraw
                      ? 'bg-wood-800 border-wood-border text-parchment-200'
                      : personalResult.won
                      ? 'bg-emerald-950/85 border-emerald-500/60 text-emerald-200'
                      : 'bg-rose-950/85 border-rose-500/60 text-rose-200'
                  }`}
                >
                  {personalResult.label}
                </span>
              </div>
              <h3 className="text-2xl font-bold text-parchment-100">
                {gameResult.winner === 'werewolves'
                  ? t.winWerewolves
                  : gameResult.winner === 'lovers'
                  ? t.winLovers
                  : gameResult.winner === 'tanner'
                  ? t.winTanner
                  : gameResult.winner === 'draw'
                  ? t.winDraw
                  : t.winVillagers}
              </h3>
              <p className="text-xs text-parchment-200 mt-1 leading-snug line-clamp-2" title={gameResult.reason}>
                {lang === 'vi'
                  ? gameResult.reason
                  : gameResult.winner === 'werewolves'
                  ? t.winReasonWerewolves
                  : gameResult.winner === 'lovers'
                  ? t.winReasonLovers
                  : gameResult.winner === 'tanner'
                  ? t.winReasonTanner
                  : gameResult.winner === 'draw'
                  ? t.winReasonDraw
                  : t.winReasonVillagers}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 bg-[#18110d] border border-wood-border rounded-xl p-3 [&>div]:flex [&>div]:flex-col [&>div]:justify-between">
              <div>
                <span className="text-xs font-bold uppercase text-parchment-200 block">
                  {t.totalRoundsStat}
                </span>
                <span
                  className="text-xl font-bold text-amber-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {gameResult.rounds}
                </span>
              </div>
              <div>
                <span className="text-xs font-bold uppercase text-parchment-200 block">
                  {t.survivorsStat}
                </span>
                <span
                  className="text-xl font-bold text-emerald-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {gameResult.survivors}
                </span>
              </div>
              <div>
                <span className="text-xs font-bold uppercase text-parchment-200 block">
                  {t.eloDeltaStat}
                </span>
                {gameResult.eloDelta === null ? (
                  <span
                    className="inline-flex items-center justify-center text-parchment-200"
                    data-testid="gameover-elo-info"
                    title={gameResult.eloNote === 'solo' ? t.eloNotCountedSolo : t.eloNotCounted}
                    aria-label={gameResult.eloNote === 'solo' ? t.eloNotCountedSolo : t.eloNotCounted}
                    role="img"
                  >
                    <Info className="w-5 h-5" aria-hidden />
                  </span>
                ) : (
                  <span
                    className={`text-xl font-bold font-mono ${
                      gameResult.eloDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {gameResult.eloDelta >= 0 ? `+${gameResult.eloDelta}` : gameResult.eloDelta}
                  </span>
                )}
              </div>
            </div>

            {/* Full End-of-Match Role Reveal Roster (BUG-24) */}
            <RoleRevealRoster players={players} meId={me.id} lang={lang} winner={gameResult.winner} />

            </div>
            <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-wood-border flex flex-wrap items-center gap-2">
              {onOpenChat && (
                <button
                  type="button"
                  data-testid="gameover-open-chat-btn"
                  onClick={onOpenChat}
                  title={lang === 'vi' ? 'Mở Chat Phòng Chính (C)' : 'Open Main Chat (C)'}
                  aria-label={lang === 'vi' ? 'Mở Chat Phòng Chính' : 'Open Main Chat'}
                  className="py-3 px-3 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-gold-400" aria-hidden />
                  <span>{lang === 'vi' ? 'Chat' : 'Chat'}</span>
                </button>
              )}
              {onOpenNotebook && (
                <button
                  type="button"
                  data-testid="gameover-open-notebook-btn"
                  onClick={onOpenNotebook}
                  title={lang === 'vi' ? 'Mở Sổ Tay (N)' : 'Open Notebook (N)'}
                  aria-label={lang === 'vi' ? 'Mở Sổ Tay' : 'Open Notebook'}
                  className="py-3 px-3 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-amber-300" aria-hidden />
                  <span>{lang === 'vi' ? 'Sổ tay' : 'Notes'}</span>
                </button>
              )}
              {gameMode === 'online' ? (
                me.isHost ? (
                  <button
                    type="button"
                    data-testid="gameover-online-rematch-btn"
                    onClick={() => realtimeClient.restartMatch(roomId)}
                    className="flex-1 py-3 rounded-xl bg-ember-600 hover:bg-ember-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>{t.playAgainBtn}</span>
                  </button>
                ) : (
                  <div
                    data-testid="gameover-online-waiting-host"
                    className="flex-1 py-3 px-4 rounded-xl bg-wood-900 border border-wood-border text-parchment-200 font-bold text-xs flex items-center justify-center"
                  >
                    {t.waitingHostRematch}
                  </div>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => handleStartMatch(undefined, undefined, undefined, undefined, undefined, undefined, undefined, true)} // true = reveal the new role card like a fresh start
                  className="flex-1 py-3 rounded-xl bg-ember-600 hover:bg-ember-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>{t.playAgainBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (gameMode === 'online' && roomId) {
                    realtimeClient.leaveRoom(roomId, currentUser.id);
                    setActiveOnlineRoomCode(null);
                    remotePlayerPosesRef.current = {};
                    setOnlineMatchView(null);
                  }
                  resetMatchUiState();
                  setLobbyResetKey((k) => k + 1);
                  setShellState('title');
                }}
                className="py-3 px-4 rounded-xl bg-wood-800 hover:bg-wood-700 text-parchment-100 font-bold text-xs cursor-pointer"
              >
                {t.backToTitleBtn}
              </button>
            </div>
          </div>
        </div>
  );
}
