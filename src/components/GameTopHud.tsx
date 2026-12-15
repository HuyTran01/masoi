import React from 'react';
import {
  Compass,
  Crown,
  Layers,
  ListChecks,
  Heart,
  Home,
  Moon,
  Sparkles,
  Sun,
  UserRound,
  Users,
  View,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameMode, Language, Phase, RoleDefinition } from '../types/game';
import { CameraViewPreset } from '../game/fpvCamera';
import { RoleEmblem } from './icons/RoleEmblems';
import { UI_TEXT } from '../utils/i18n';

interface GameTopHudProps {
  lang: Language;
  phase: Phase;
  round: number;
  timerSeconds: number;
  gameMode: GameMode;
  roomId: string;
  aliveTotal: number;
  totalPlayers: number;
  aliveWolvesCount: number;
  aliveVillagersCount: number;
  aliveThirdPartyCount?: number;
  hasThirdPartyInMatch?: boolean;
  showFactionHints: boolean;
  myRole: RoleDefinition;
  myElderLives?: number | null;
  mayorName?: string | null;
  cameraPreset: CameraViewPreset;
  freeLook360: boolean;
  isDead?: boolean;
  isMuted: boolean;
  /** Distinct roles in this match (0 = unknown, hides the button). */
  roleKindCount?: number;
  onOpenRoleList?: () => void;
  onOpenRoleCard: () => void;
  onCycleCameraPreset: () => void;
  onToggleMute: () => void;
  onPause: () => void;
}

export const GameTopHud: React.FC<GameTopHudProps> = ({
  lang,
  phase,
  round,
  timerSeconds,
  gameMode,
  roomId,
  aliveTotal,
  totalPlayers,
  aliveWolvesCount,
  aliveVillagersCount,
  aliveThirdPartyCount = 0,
  hasThirdPartyInMatch = false,
  showFactionHints,
  myRole,
  myElderLives = null,
  mayorName,
  cameraPreset,
  freeLook360,
  isDead = false,
  isMuted,
  roleKindCount = 0,
  onOpenRoleList,
  onOpenRoleCard,
  onCycleCameraPreset,
  onToggleMute,
  onPause,
}) => {
  const t = UI_TEXT[lang];
  const compactPhaseLabel =
    phase === 'night'
      ? `${t.nightLabel} ${round}`
      : phase === 'day_discussion'
      ? lang === 'vi'
        ? `Ngày ${round}`
        : `Day ${round}`
      : phase === 'day_voting'
      ? lang === 'vi'
        ? `Phiếu ${round}`
        : `${t.voteAction} ${round}`
      : phase === 'game_over'
      ? t.gameOverShort
      : t.hunterPhaseTitle;

  return (
    <div className="flex items-center justify-between gap-1 sm:gap-2">
      {/* Top-Left Carved-Wood Phase Dial, Timer, Mayor & Neutral Alive Counter */}
      <div
        data-tour-id="top-left"
        className="pointer-events-auto flex items-center gap-1 sm:gap-2 agrou-wood-panel rounded-xl px-1.5 py-1 sm:px-2.5 min-w-0 shrink"
      >
        <div className="flex items-center gap-1 min-w-0">
          {phase === 'night' ? (
            <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#ddd6fe] shrink-0" aria-hidden />
          ) : (
            <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#fde047] shrink-0" aria-hidden />
          )}
          <span className="text-[10px] sm:text-xs font-extrabold text-[#f5b82e] whitespace-nowrap truncate">
            {compactPhaseLabel}
          </span>
          {gameMode === 'online' && (
            <span className="hidden sm:inline text-[9px] font-mono px-1.5 rounded bg-[#3b281a] text-[#fde7c3]">
              {t.roomBadge(roomId)}
            </span>
          )}
          <span
            className={`text-xs sm:text-sm font-black font-mono ${
              timerSeconds > 0 && timerSeconds <= 10 ? 'text-red-400 animate-pulse' : 'text-[#fff7e8]'
            }`}
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {Math.round(timerSeconds)}s
          </span>
        </div>

        {/* One compact survivor chip (full labels in tooltips) */}
        <div
          data-testid="hud-survivor-counter"
          className="flex items-center gap-1.5 text-[11px] sm:text-xs font-black font-mono text-[#fff7e8] pl-1.5 sm:pl-2.5 border-l border-[#634329]"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {showFactionHints ? (
            <>
              <span data-testid="hud-wolves-count" title={t.wolvesAlive} className="inline-flex items-center gap-0.5">
                <RoleEmblem roleId="werewolf" className="w-3.5 h-3.5 text-red-400 shrink-0" /> {aliveWolvesCount}
              </span>
              <span data-testid="hud-villagers-count" title={t.villagersAlive} className="inline-flex items-center gap-0.5">
                <Home className="w-3.5 h-3.5 text-amber-300 shrink-0" /> {aliveVillagersCount}
              </span>
              {hasThirdPartyInMatch && (
                <span data-testid="hud-third-party-count" title={t.thirdPartyAlive} className="inline-flex items-center gap-0.5">
                  <Layers className="w-3.5 h-3.5 text-purple-300 shrink-0" /> {aliveThirdPartyCount}
                </span>
              )}
            </>
          ) : (
            <span data-testid="hud-mobile-alive-pill" className="inline-flex items-center gap-1" title={t.aliveStatus}>
              <Users className="w-3.5 h-3.5 text-[#7dd3fc] shrink-0" />
              <span>{aliveTotal}/{totalPlayers}</span>
            </span>
          )}
          {mayorName && (
            <span
              data-testid="hud-mayor-chip"
              className="hidden md:inline-flex items-center gap-1 text-[#fef3c7]"
              title={`${t.mayorBadge}: ${mayorName}`}
            >
              <Crown className="w-3.5 h-3.5 text-[#f5b82e] shrink-0" aria-hidden />
              <span className="max-w-[72px] truncate">{mayorName}</span>
            </span>
          )}
        </div>
      </div>

      {/* Top-Right Compact Carved-Wood Utility Bar */}
      <div
        data-tour-id="top-right"
        className="pointer-events-auto flex items-center gap-0.5 sm:gap-1 agrou-wood-panel rounded-xl sm:rounded-2xl p-1 shrink-0"
      >
        {onOpenRoleList && roleKindCount > 0 && (
          <button
            type="button"
            data-testid="hud-role-list-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenRoleList();
            }}
            className="px-1.5 py-2 min-h-[36px] min-w-[36px] justify-center rounded-xl bg-[#1c130c] hover:bg-[#312115] border border-[#6b4a2e] text-[#f6ebd8] text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer"
            title={t.rolesInPlay}
            aria-label={t.rolesInPlay}
          >
            <ListChecks className="w-4 h-4 text-[#7dd3fc] shrink-0" aria-hidden />
            <span className="font-mono">{roleKindCount}</span>
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onOpenRoleCard();
          }}
          className="px-2 py-2 min-h-[36px] min-w-[36px] justify-center rounded-xl bg-[#4f2c12] hover:bg-[#663a19] border border-[#e89c3e] text-[#fef3c7] text-[10px] sm:text-xs font-extrabold flex items-center gap-1 cursor-pointer max-w-[92px] sm:max-w-none overflow-hidden"
          title={`${myRole.name[lang]} [C]`}
          aria-label={`${myRole.name[lang]} [C]`}
        >
          <RoleEmblem roleId={myRole.id} className="w-4 h-4 text-[#f5b82e] shrink-0" />
          <span className="hidden sm:inline max-w-[92px] sm:max-w-none truncate">{myRole.name[lang]}</span>
          {myRole.id === 'elder' && !isDead && typeof myElderLives === 'number' && (
            <span
              data-testid="hud-elder-lives-badge"
              className="ml-0.5 px-1 py-0.2 rounded bg-rose-950/90 border border-rose-400/60 text-rose-200 text-[9px] sm:text-[10px] font-mono font-black shrink-0"
              title={lang === 'vi' ? `Số mạng Già Làng còn lại: ${myElderLives}/2` : `Elder lives remaining: ${myElderLives}/2`}
            >
              <Heart className="w-2.5 h-2.5 fill-current inline -mt-0.5" />{myElderLives}/2
            </span>
          )}
        </button>

        {(() => {
          const camMeta: Record<
            CameraViewPreset,
            { idx: number; vi: string; en: string; cls: string; Icon: React.FC<{ className?: string }> }
          > = {
            campfire: {
              idx: 1,
              vi: 'Toàn cảnh',
              en: 'Campfire',
              cls: 'bg-[#1c130c] border-[#6b4a2e] text-[#e6d5b8] hover:bg-[#312115]',
              Icon: Compass,
            },
            orbit: {
              idx: 1,
              vi: 'Toàn cảnh',
              en: 'Campfire',
              cls: 'bg-[#1c130c] border-[#6b4a2e] text-[#e6d5b8] hover:bg-[#312115]',
              Icon: Compass,
            },
            first_person: {
              idx: 2,
              vi: 'Góc 1',
              en: '1st Person',
              cls: 'bg-[#2f7d4d] border-[#86efac] text-white',
              Icon: View,
            },
            third_person: {
              idx: 3,
              vi: 'Sau lưng',
              en: 'Behind',
              cls: 'bg-[#b45309] border-[#fde68a] text-white',
              Icon: UserRound,
            },
            overhead: {
              idx: 4,
              vi: 'Trên cao',
              en: 'Overhead',
              cls: 'bg-[#1d4ed8] border-[#93c5fd] text-white',
              Icon: Layers,
            },
            dramatic: {
              idx: 5,
              vi: 'Điện ảnh',
              en: 'Dramatic',
              cls: 'bg-[#6d28d9] border-[#c4b5fd] text-white',
              Icon: Sparkles,
            },
          };
          const m = camMeta[cameraPreset] ?? camMeta.campfire;
          const CamIcon = m.Icon;
          const label = lang === 'vi' ? m.vi : m.en;
          const camTitle =
            lang === 'vi'
              ? `Đổi góc nhìn [V]: ${label} (${m.idx}/5)`
              : `Switch camera [V]: ${label} (${m.idx}/5)`;
          return (
            <button
              type="button"
              data-testid="toggle-fpv-btn"
              aria-pressed={!freeLook360 && cameraPreset !== 'campfire' && cameraPreset !== 'orbit'}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCameraPreset();
              }}
              className={`px-2 py-2 min-h-[36px] min-w-[36px] justify-center rounded-xl border text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer ${
                freeLook360 ? 'bg-[#0369a1] border-[#7dd3fc] text-white' : m.cls
              }`}
              title={camTitle}
              aria-label={camTitle}
            >
              <CamIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline whitespace-nowrap">{m.idx === 1 ? '360°' : label}</span>
            </button>
          );
        })()}

        <button
          type="button"
          aria-pressed={isMuted}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="flex p-2 min-w-[36px] min-h-[36px] justify-center items-center rounded-xl bg-[#1c130c] hover:bg-[#312115] text-[#f6ebd8] border border-[#6b4a2e] cursor-pointer"
          title={t.toggleSound}
          aria-label={t.toggleSound}
        >
          {isMuted ? (
            <VolumeX className="w-4 h-4 text-[#d6bfa2]" />
          ) : (
            <Volume2 className="w-4 h-4 text-[#5cb85c]" />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          className="p-2 min-w-[36px] min-h-[36px] justify-center items-center rounded-xl bg-[#1c130c] hover:bg-[#312115] text-[#f5b82e] border border-[#6b4a2e] cursor-pointer"
          title={t.pauseGame}
          aria-label={t.pauseGame}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
            <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
          </svg>
        </button>
      </div>
    </div>
  );
};
