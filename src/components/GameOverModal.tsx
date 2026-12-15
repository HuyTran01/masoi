import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { RoleRevealRoster } from './RoleRevealRoster';
import { LobbyParticipant } from './RoomLobbyModal';
import { UserProfileData } from './SocialLoginModal';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimePlayerPose, RealtimeTimerConfig } from '../server/realtimeRooms';
import { GameMode, Language, Player, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { Play } from 'lucide-react';

export interface GameOverModalProps {
  currentUser: UserProfileData;
  gameMode: GameMode;
  gameResult: { winner: string; reason: string; rounds: number; eloDelta: number; survivors: number; };
  handleStartMatch: (customCount?: number | undefined, forcedRole?: "random" | RoleId | undefined, modeOverride?: GameMode | undefined, customRoomId?: string | undefined, customParticipants?: LobbyParticipant[] | undefined, serverMatchRoles?: Record<string, RoleId> | undefined, serverTimerConfig?: RealtimeTimerConfig | undefined, autoOpenRoleCard?: boolean, initialMatchView?: OnlinePlayerMatchView | undefined, initialServerNow?: number | undefined, initialChatMessages?: RealtimeChatMessage[] | undefined) => void;
  lang: Language;
  me: Player;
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
  return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.finalResultBadge}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(12, 8, 5, 0.9)' }}
        >
          <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto bg-[#18110d] border border-wood-border rounded-2xl p-5 sm:p-6 text-center space-y-4 shadow-2xl">
            <div className="w-20 h-20 rounded-2xl bg-rose-950 border-2 border-amber-400 mx-auto flex items-center justify-center text-5xl shadow-xl">
              {gameResult.winner === 'werewolves'
                ? '🐺'
                : gameResult.winner === 'lovers'
                ? '💘'
                : gameResult.winner === 'tanner'
                ? '🎭'
                : gameResult.winner === 'draw'
                ? '🤝'
                : gameResult.eloDelta < 0
                ? '💀'
                : '🏆'}
            </div>

            <div>
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
                {t.finalResultBadge}
              </span>
              <h3 className="text-2xl font-bold text-parchment-100 mt-1">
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
              <p className="text-xs text-parchment-200 mt-2 leading-relaxed">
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
                <span
                  className={`text-xl font-bold font-mono ${
                    gameResult.eloDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {gameResult.eloDelta >= 0 ? `+${gameResult.eloDelta}` : gameResult.eloDelta}
                </span>
              </div>
            </div>

            {/* Full End-of-Match Role Reveal Roster (BUG-24) */}
            <RoleRevealRoster players={players} meId={me.id} lang={lang} />

            <div className="sticky bottom-0 -mb-1 pb-1 pt-2 bg-[#18110d] flex flex-col sm:flex-row gap-2.5">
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
                  onClick={() => handleStartMatch()}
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
