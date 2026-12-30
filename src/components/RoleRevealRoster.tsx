import React from 'react';
import { Trophy } from 'lucide-react';
import { Language, Player, RoleId } from '../types/game';
import { ROLES } from '../game/roles';
import { didPlayerWin } from '../game/rules';
import { UI_TEXT } from '../utils/i18n';
import { RoleArt } from './art/RoleArt';
import { Seal } from './ui/Seal';
import { ThoughtMark } from './bots/ThoughtMark';

interface RoleRevealRosterEntry {
  id?: string;
  name: string;
  avatar?: string;
  roleId: RoleId;
  isAlive: boolean;
  isHuman?: boolean;
  isBot?: boolean;
  loverId?: string;
  lynched?: boolean;
}

interface RoleRevealRosterProps {
  roster?: RoleRevealRosterEntry[];
  players?: Player[];
  meId?: string;
  /** A seat whose side may have won but who gets no winner's mark (a bot played it to the end). */
  noWinId?: string;
  lang: Language;
  winner?: string;
  /** Keep the grid in its own scroll box (screens that do not scroll as a whole). */
  scroll?: boolean;
  /** Players who started as the Cursed and were bitten: their card says so. */
  turnedCursedIds?: string[];
  /** Doppelgängers who took a dead player's role: their card says so, or the table seems to hold two of it. */
  copiedIds?: string[];
  /** A button in the free middle of the header line; it must not make that line taller. */
  headerAction?: React.ReactNode;
  /** A screen with no friend corner and no scrolling allowed (the moderator's): short pictures at any head count. */
  compact?: boolean;
  /** Corner control on another real player's card (add friend). */
  renderAction?: (playerId: string) => React.ReactNode;
  /** Bots whose thoughts can be read: their whole card opens them. */
  mindIds?: ReadonlySet<string>;
  onOpenMind?: (playerId: string) => void;
}

export const VICTORY_CONFETTI = { disableForReducedMotion: true, particleCount: 100, spread: 75, zIndex: 40, colors: ['#b3261a', '#e9ae2b', '#34498a', '#e0759a'] };

export const longestWord = (name: string) => Math.max(1, ...name.split(/\s+/).map((w) => w.length));
/** Font size that lets `letters` of a bold name fit the card (or seat) it is in, its `@container`. */
export const fitName = (letters: number, most = 13, em = 0.66) => `clamp(10px, calc(100cqw / ${(em * Math.max(1, letters)).toFixed(2)}), ${most}px)`;

const FACTION_TONE = { villager: 'text-calm', werewolf: 'text-danger', neutral: 'text-accent' } as const;

/** "Cupid (Thần Tình Yêu)" -> "Cupid": the gloss is only on the big card. */
const shortRoleName = (name: string) => name.replace(/\s*\(.*\)$/, '');

/** Everyone's role as small cards, the wolf side first, then seat order. Only mount it when all roles are public to the viewer. */
export const RoleRevealRoster: React.FC<RoleRevealRosterProps> = ({ roster, players, meId, noWinId, lang, winner, scroll = true, turnedCursedIds, copiedIds, headerAction, renderAction, compact, mindIds, onOpenMind }) => {
  const entries: RoleRevealRosterEntry[] =
    roster || (players || []).map((p) => ({ ...p, isHuman: p.id === meId }));
  const hasWinner = Boolean(winner && winner !== 'draw');
  const vi = lang === 'vi';
  const short = compact || entries.length <= 8;
  // The thin print, shifted to keep the face, is for screens too short for two rows of the taller one.
  const thin = compact
    ? { box: '[@media(max-height:400px)]:!aspect-[300/110]', art: '[@media(max-height:400px)]:-mt-[26.67%]' }
    : { box: '[@media(max-height:360px)]:!aspect-[300/110]', art: '[@media(max-height:360px)]:-mt-[26.67%]' };
  return (
    <div data-testid="role-reveal-roster" className="text-left space-y-3.5">
      <div className="flex items-center justify-between gap-1 text-caption font-bold text-fg-muted">
        {/* A narrow or short sideways phone has no room for the title beside two buttons: the cards say it themselves. */}
        <span className={headerAction ? 'whitespace-nowrap max-[430px]:sr-only [@media(max-height:360px)_and_(max-width:699px)]:sr-only' : ''}>{UI_TEXT[lang].roleRevealRosterTitle}</span>
        {headerAction}
        {/* On the narrowest upright phone beside two buttons the count takes two lines rather than lose letters. Only
            there: a sideways phone has no height to spare for a second line. */}
        <span className="tabular-nums whitespace-nowrap text-right leading-tight max-[375px]:whitespace-normal">
          {entries.filter((p) => p.isAlive).length}/{entries.length} <span className="whitespace-nowrap">{UI_TEXT[lang].aliveSuffix}</span>
        </span>
      </div>
      {/* Outer cards sit on the edges, in line with the header above. */}
      <ul
        className={`grid gap-1 lg:gap-y-3 justify-between ${
          entries.length <= 8 ? 'grid-cols-[repeat(4,minmax(0,5.5rem))]' : 'grid-cols-[repeat(auto-fill,4.25rem)]'
        } ${scroll ? 'max-h-[40dvh] overflow-y-auto' : ''}`}
      >
        {entries
          .map((player, idx) => ({ player, idx }))
          .sort((a, b) => Number(ROLES[b.player.roleId].faction === 'werewolf') - Number(ROLES[a.player.roleId].faction === 'werewolf') || a.idx - b.idx)
          .map(({ player, idx }) => {
          const role = ROLES[player.roleId];
          const won = hasWinner && didPlayerWin(player, winner) && !(noWinId && player.id === noWinId);
          const isMe = meId ? player.id === meId : Boolean(player.isHuman);
          const roleName = role.name[lang] || role.name.vi;
          const roleLine = shortRoleName(roleName).replace('Doppelgänger', 'Doppel\u00adgänger');
          // Two rows of cards have to fit a sideways phone, so a name takes one line there; a larger table scrolls anyway
          // and keeps the second line rather than smaller letters.
          const oneLine = entries.length <= 8;
          const isWolfSide = role.faction === 'werewolf';
          const addable = Boolean(renderAction && player.id && !isMe && !player.isBot);
          const deadWinner = won && !player.isAlive;
          const mind = Boolean(player.isBot && player.id && onOpenMind && mindIds?.has(player.id));
          // A thin picture (29px, see `thin`) holds the seat number, the friend disc and one full-size mark: a dead
          // winner's cup and stele shrink and stand side by side. The moderator's small cards go down to 22px there.
          // On the other sideways heights the picture is 45px: the two shrink to 20px and stack (the moderator's, only
          // 34px on a large table, stay side by side). The ranges do not meet, so no two rules fight over one size.
          const mark = compact
            ? {
                seal: '[@media(max-height:400px)]:origin-top-left [@media(max-height:400px)]:scale-75',
                cup: `[@media(max-height:400px)]:!w-4 [@media(max-height:400px)]:!h-4 [@media(max-height:400px)]:!right-px ${deadWinner ? '[@media(min-height:401px)_and_(max-height:500px)]:!w-4 [@media(min-height:401px)_and_(max-height:500px)]:!h-4 [@media(min-height:401px)_and_(max-height:500px)]:!right-px' : ''}`,
                stele: `[@media(max-height:400px)]:!w-3 [@media(max-height:400px)]:!h-3.5 ${deadWinner ? '[@media(max-height:400px)]:!right-[17px] [@media(min-height:401px)_and_(max-height:500px)]:!w-3 [@media(min-height:401px)_and_(max-height:500px)]:!h-3.5 [@media(min-height:401px)_and_(max-height:500px)]:!right-[17px]' : ''}`,
                friend: '',
              }
            : {
                seal: '',
                cup: short && deadWinner ? '[@media(max-height:360px)]:!w-4 [@media(max-height:360px)]:!h-4 [@media(max-height:360px)]:!right-px [@media(min-height:361px)_and_(max-height:500px)]:!w-5 [@media(min-height:361px)_and_(max-height:500px)]:!h-5' : '',
                stele: short && deadWinner ? '[@media(max-height:360px)]:!w-3 [@media(max-height:360px)]:!h-3.5 [@media(max-height:360px)]:!right-[17px] [@media(min-height:361px)_and_(max-height:500px)]:!w-[17px] [@media(min-height:361px)_and_(max-height:500px)]:!h-5' : '',
                // beside the seat number; on a tall picture it stays in the corner, below it
                friend: short ? (deadWinner ? '[@media(max-height:500px)]:left-[25px]' : '[@media(max-height:500px)]:left-7') : '',
              };
          // what this card was before the role it shows
          const was = !player.id ? null
            : copiedIds?.includes(player.id) ? (vi ? 'từng là Nhân\u00a0Bản' : 'was Doppelgänger')
            : turnedCursedIds?.includes(player.id) ? (vi ? 'từng là Bán\u00a0Sói' : 'was the Cursed')
            : null;
          return (
            <li
              key={player.id || `${player.name}_${idx}`}
              data-player-won={hasWinner ? String(won) : undefined}
              data-seat-card={player.id}
              data-phase="day"
              title={`#${idx + 1} ${player.name}: ${roleName}${player.isAlive ? '' : vi ? ' (đã chết)' : ' (dead)'}`}
              className={`relative w-full max-w-[5.5rem] min-w-0 flex flex-col overflow-hidden rounded-cut bg-surface text-fg border-4 ${
                isWolfSide ? 'border-danger' : won ? 'border-calm' : 'border-ink'
              } ${isMe ? 'outline-solid outline-4 outline-hoe' : ''}`}
            >
              {/* Feet trimmed so the village fits above the key moments. Faction = border + role colour. */}
              {/* clip, not hidden: focusing the corner button must not scroll the picture inside its box. min-h-0: a clip box
                  otherwise grows to the whole picture and the aspect ratio stops cropping it. */}
              <span className={`relative block min-h-0 overflow-clip ${entries.length <= 8 ? 'aspect-[300/250]' : 'aspect-[300/280]'} ${short ? `[@media(max-height:700px)_and_(min-height:501px)]:aspect-[300/200] [@media(max-height:500px)]:aspect-[300/170] ${thin.box}` : ''}`}>
                <RoleArt role={player.roleId} className={`block w-full aspect-[300/380] ${short ? thin.art : ''} ${player.isAlive ? '' : 'grayscale brightness-75'}`} />
                <Seal size={24} label={`#${idx + 1}`} className={`!absolute left-0.5 top-0.5 ${mark.seal}`}>
                  <span className="text-[12px]">{idx + 1}</span>
                </Seal>
                {mind && (
                  // Bottom left, where a person's card carries the friend disc; on a low picture it steps beside the seat.
                  <span data-mind-mark className={`pointer-events-none absolute left-0.5 bottom-0.5 grid ${short ? '[@media(max-height:500px)]:bottom-auto [@media(max-height:500px)]:top-0.5 [@media(max-height:500px)]:left-7' : ''}`}>
                    <ThoughtMark className="w-7 h-7 [@media(max-height:500px)]:w-5 [@media(max-height:500px)]:h-5 motion-safe:animate-stamp-in [animation-delay:.6s]" />
                  </span>
                )}
                {!player.isAlive && (
                  // Stele: the dead are marked by shape, not only by the grey.
                  <svg viewBox="0 0 24 28" role="img" aria-label={vi ? 'Đã chết' : 'Dead'} className={`pointer-events-none absolute right-0.5 bottom-0.5 w-5 h-6 ${mark.stele}`}>
                    <path d="M4 25V10a8 8 0 0 1 16 0v15ZM1 25h22v2H1Z" className="fill-paper stroke-ink" strokeWidth="1.6" />
                    <path d="M12 8v10M8 12h8" className="stroke-ink" strokeWidth="2" />
                  </svg>
                )}
                {won && (
                  <span className={`pointer-events-none absolute right-0.5 top-0.5 grid place-items-center w-6 h-6 rounded-full bg-calm text-bg ${mark.cup}`} role="img" aria-label={vi ? 'Phe thắng' : 'Winning side'}>
                    <Trophy className="w-3.5 h-3.5 max-w-[75%] max-h-[75%]" aria-hidden />
                  </span>
                )}
              </span>
              <span className="@container relative block py-0.5 [@media(max-height:400px)]:py-0 border-t-2 border-ink text-center leading-tight">
                {/* On the picture's bottom corner at every size: beside the name it cut ten-letter names on a sideways
                    phone, where the "was" line lies on it and lets the tap through. A sideways picture is so low that
                    the disc would reach the seat number: it steps aside there. */}
                {addable && (
                  <span className={`absolute left-0 bottom-full flex ${mark.friend}`}>{renderAction!(player.id!)}</span>
                )}
                {/* The moderator's cards are never truncated: a long name takes a second line. A word is never broken in
                    two: the letters shrink until the longest one fits (the whole name on a sideways phone's one line).
                    ponytail: 0.61em per letter is an estimate; measure the text if a name is ever cut */}
                <span data-card-name className={`block [font-size:var(--word)] leading-tight font-bold break-words line-clamp-2 [@media(max-height:500px)]:![font-size:var(--fit)] [@media(max-height:500px)]:tracking-[-0.04em] [@media(max-height:500px)]:!leading-4 ${compact ? '' : '[@media(max-height:500px)]:truncate'} ${isMe ? 'text-accent' : ''}`} style={{ '--fit': fitName(player.name.length, 13, 0.7), '--word': fitName(longestWord(player.name)) } as React.CSSProperties} title={player.name}>{player.name}</span>
                {/* My card is framed; the word stays for screen readers only. */}
                {isMe && <span className="sr-only">{vi ? '(bạn)' : '(you)'}</span>}
                {/* A long role word shrinks to the card; "Doppelgänger" would get too small, so it breaks at its syllable
                    (but not on a table of eight on a sideways phone, see `oneLine`). */}
                <span
                  data-card-role
                  style={{ '--word': fitName(longestWord(roleLine.replace('\u00ad', ' ')), 13, 0.6), '--fit': fitName(roleLine.replace('\u00ad', '').length, 13, 0.6) } as React.CSSProperties}
                  className={`block [font-size:var(--word)] ${oneLine ? '[@media(max-height:500px)]:![font-size:var(--fit)] [@media(max-height:500px)]:whitespace-nowrap' : ''} leading-tight font-semibold tracking-tight ${FACTION_TONE[role.faction]}`}
                >
                  {roleLine}
                </span>
                {was && (
                  /* a third line would push the second row off a sideways phone: one small line over the picture's foot, under the seat number */
                  <span style={{ fontSize: fitName(longestWord(was), 13, 0.56) }} className="pointer-events-none block leading-tight tracking-tight text-fg-muted text-balance [@media(max-height:500px)]:absolute [@media(max-height:500px)]:inset-x-0 [@media(max-height:500px)]:bottom-full [@media(max-height:500px)]:bg-surface/90 [@media(max-height:500px)]:text-fg [@media(max-height:500px)]:!text-[length:min(10px,11.5cqw)] [@media(max-height:500px)]:!leading-[10px]">{was}</span>
                )}
              </span>
              {mind && (
                <button
                  type="button"
                  data-testid={`mind-card-${player.id}`}
                  data-compact-touch
                  aria-haspopup="dialog"
                  aria-label={`${vi ? 'Trong đầu' : 'Inside the head of'} ${player.name}`}
                  onClick={() => onOpenMind!(player.id!)}
                  className="absolute inset-0 cursor-pointer focus-visible:!outline-offset-[-3px]"
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
