import React from 'react';
import { Trophy } from 'lucide-react';
import { Language, Player, RoleId } from '../types/game';
import { ROLES } from '../game/roles';
import { didPlayerWin } from '../game/rules';
import { UI_TEXT } from '../utils/i18n';
import { RoleArt } from './art/RoleArt';
import { FactionSeal } from './art/FactionSeal';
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
  winner?: string;
  /** Keep the grid in its own scroll box (screens that do not scroll as a whole). */
  scroll?: boolean;
}

export const VICTORY_CONFETTI = { particleCount: 100, spread: 75, zIndex: 40, colors: ['#b3261a', '#e9ae2b', '#34498a', '#e0759a'] };

const FACTION_TONE = { villager: 'text-calm', werewolf: 'text-danger', neutral: 'text-accent' } as const;

/** "Cupid (Thần Tình Yêu)" -> "Cupid": the gloss is only on the big card. */
const shortRoleName = (name: string) => name.replace(/\s*\(.*\)$/, '');

/** Everyone's role as small cards, the wolf side first, then seat order. Only mount it when all roles are public to the viewer. */
export const RoleRevealRoster: React.FC<RoleRevealRosterProps> = ({ roster, players, meId, lang, winner, scroll = true }) => {
  const entries: RoleRevealRosterEntry[] =
    roster || (players || []).map((p) => ({ ...p, isHuman: p.id === meId }));
  const hasWinner = Boolean(winner && winner !== 'draw');
  const vi = lang === 'vi';
  return (
    <div data-testid="role-reveal-roster" className="text-left space-y-2">
      <p className="flex items-center justify-between gap-2 text-caption font-bold text-fg-muted">
        <span>{UI_TEXT[lang].roleRevealRosterTitle}</span>
        <span className="tabular-nums">
          {entries.filter((p) => p.isAlive).length}/{entries.length} {UI_TEXT[lang].aliveSuffix}
        </span>
      </p>
      {/* Outer cards sit on the edges, in line with the header above. */}
      <ul
        className={`grid gap-1 justify-between grid-cols-[repeat(4,minmax(0,5.5rem))] ${
          entries.length <= 8 ? '' : 'sm:grid-cols-[repeat(auto-fill,5.5rem)]'
        } ${scroll ? 'max-h-[40dvh] overflow-y-auto' : ''}`}
      >
        {entries
          .map((player, idx) => ({ player, idx }))
          .sort((a, b) => Number(ROLES[b.player.roleId].faction === 'werewolf') - Number(ROLES[a.player.roleId].faction === 'werewolf') || a.idx - b.idx)
          .map(({ player, idx }) => {
          const role = ROLES[player.roleId];
          const won = hasWinner && didPlayerWin({ roleId: player.roleId, isAlive: player.isAlive, loverId: player.loverId }, winner);
          const isMe = meId ? player.id === meId : Boolean(player.isHuman);
          const roleName = role.name[lang] || role.name.vi;
          const isWolfSide = role.faction === 'werewolf';
          return (
            <li
              key={player.id || `${player.name}_${idx}`}
              data-player-won={hasWinner ? String(won) : undefined}
              data-phase="day"
              title={`#${idx + 1} ${player.name}: ${roleName}${player.isAlive ? '' : vi ? ' (đã chết)' : ' (dead)'}`}
              className={`relative w-full max-w-[5.5rem] min-w-0 flex flex-col overflow-hidden rounded-cut bg-surface text-fg border-4 ${
                isWolfSide ? 'border-danger' : won ? 'border-calm' : 'border-ink'
              }`}
            >
              {/* Short landscape: trim the feet so two rows of cards fit on screen. */}
              <span className="relative block [@media(max-height:500px)]:aspect-[300/280] [@media(max-height:500px)]:overflow-hidden">
                <RoleArt role={player.roleId} className={`block w-full aspect-[300/380] ${player.isAlive ? '' : 'grayscale brightness-75'}`} />
                <Seal size={24} label={`#${idx + 1}`} className="!absolute left-0.5 top-0.5">
                  <span className="text-[12px]">{idx + 1}</span>
                </Seal>
                <FactionSeal faction={role.faction} size={20} className="absolute left-0.5 bottom-0.5" />
                {!player.isAlive && (
                  // Stele: the dead are marked by shape, not only by the grey.
                  <svg viewBox="0 0 24 28" role="img" aria-label={vi ? 'Đã chết' : 'Dead'} className="absolute right-0.5 bottom-0.5 w-6 h-7">
                    <path d="M4 25V10a8 8 0 0 1 16 0v15ZM1 25h22v2H1Z" className="fill-paper stroke-ink" strokeWidth="1.6" />
                    <path d="M12 8v10M8 12h8" className="stroke-ink" strokeWidth="2" />
                  </svg>
                )}
                {won && (
                  <span className="absolute right-0.5 top-0.5 grid place-items-center w-6 h-6 rounded-full bg-calm text-bg" role="img" aria-label={vi ? 'Phe thắng' : 'Winning side'}>
                    <Trophy className="w-3.5 h-3.5" aria-hidden />
                  </span>
                )}
              </span>
              <span className="block py-0.5 border-t-2 border-ink text-center leading-tight">
                <span className="block text-[12px] font-bold break-words line-clamp-2 [@media(max-height:500px)]:line-clamp-1" title={player.name}>{isMe ? (vi ? 'Bạn' : 'You') : player.name}</span>
                <span className={`block text-[12px] font-semibold tracking-tight ${FACTION_TONE[role.faction]}`}>{shortRoleName(roleName)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
