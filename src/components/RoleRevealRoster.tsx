import React from 'react';
import { Layers } from 'lucide-react';
import { Language, Player, RoleId } from '../types/game';
import { ROLES } from '../game/roles';
import { didPlayerWin } from '../game/rules';
import { UI_TEXT } from '../utils/i18n';
import { Seal } from './ui/Seal';

interface RoleRevealRosterEntry {
  id?: string;
  name: string;
  avatar?: string;
  roleId: RoleId;
  isAlive: boolean;
  isHuman?: boolean;
  loverId?: string;
}

interface RoleRevealRosterProps {
  roster?: RoleRevealRosterEntry[];
  players?: Player[];
  meId?: string;
  lang: Language;
  compact?: boolean;
  winner?: string;
}

export const RoleRevealRoster: React.FC<RoleRevealRosterProps> = ({
  roster,
  players,
  meId,
  lang,
  compact = false,
  winner,
}) => {
  const entries: RoleRevealRosterEntry[] =
    roster ||
    (players || []).map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      roleId: p.roleId,
      isAlive: p.isAlive,
      isHuman: p.id === meId,
      loverId: p.loverId,
    }));
  return (
    <div
      data-testid="role-reveal-roster"
      className="text-left space-y-2"
    >
      <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5">
          <Layers className="w-4 h-4" /> {UI_TEXT[lang].roleRevealRosterTitle}
        </span>
        <span className="text-[11px] font-mono text-slate-300">
          {entries.filter((p) => p.isAlive).length}/{entries.length}{' '}
          {UI_TEXT[lang].aliveSuffix}
        </span>
      </div>
      <div
        className={`grid ${
          compact ? 'grid-cols-2 gap-1.5' : 'grid-cols-1 sm:grid-cols-2 gap-2'
        } max-h-[40dvh] overflow-y-auto pr-1 pb-2`}
      >
        {entries.map((player, idx) => {
          const role = ROLES[player.roleId];
          const isWolf = role.faction === 'werewolf';
          const isNeutral = role.faction === 'neutral';
          const hasWinner = Boolean(winner && winner !== 'draw');
          const playerWon = hasWinner
            ? didPlayerWin({ roleId: player.roleId, isAlive: player.isAlive, loverId: player.loverId }, winner)
            : false;
          const cardTone = hasWinner
            ? playerWon
              ? player.isAlive
                ? 'bg-[#17110d] border-emerald-500/55 text-[#f7ebd8]'
                : 'bg-emerald-950/25 border-emerald-600/50 text-[#e6d5bf]'
              : player.isAlive
              ? 'bg-[#17110d] border-[#6a4c32] text-[#f7ebd8]'
              : 'bg-[#1b1012]/80 border-rose-900/50 text-[#e6d5bf]'
            : player.isAlive
            ? 'bg-[#17110d] border-[#6a4c32] text-[#f7ebd8]'
            : 'bg-[#1b1012]/80 border-rose-900/50 text-[#e6d5bf]';
          return (
            <div
              key={player.id || `${player.name}_${idx}`}
              data-player-won={hasWinner ? String(playerWon) : undefined}
              className={`px-2.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${cardTone}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm shrink-0">
                  {player.isAlive ? player.avatar || '👤' : '💀'}
                </span>
                <Seal size={22} label={`#${idx + 1}`}>
                  {idx + 1}
                </Seal>
                <span
                  className={`font-bold truncate ${
                    !player.isAlive ? 'opacity-70' : ''
                  }`}
                >
                  {player.name}
                  {(meId ? player.id === meId : Boolean(player.isHuman))
                    ? ` ${UI_TEXT[lang].youSuffix}`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {playerWon && (
                  <span
                    className="text-xs leading-none"
                    title={lang === 'vi' ? 'Phe thắng' : 'Winning side'}
                    aria-label={lang === 'vi' ? 'Phe thắng' : 'Winning side'}
                  >
                    🏆
                  </span>
                )}
                <span
                  className={`px-2 py-0.5 rounded-md font-bold text-[11px] shrink-0 border ${
                    isWolf
                      ? 'bg-rose-950/90 border-rose-500/60 text-rose-200'
                      : isNeutral
                      ? 'bg-amber-950/90 border-amber-500/60 text-amber-200'
                      : 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200'
                  }`}
                >
                  {role.name[lang] || role.name.vi}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
