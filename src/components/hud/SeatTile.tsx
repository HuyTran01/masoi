import type { CSSProperties, ReactNode } from 'react';
import { PickSeal } from './PickSeal';
import { Bot, Check, Heart, WifiOff } from 'lucide-react';
import { PlayerPortrait } from '../PlayerPortrait';
import { RoleEmblem } from '../icons/RoleEmblems';
import type { Player } from '../../types/game';

export type SeatBadge = 'speaking' | 'mayor' | 'lover' | 'packmate' | 'model' | 'suspect' | 'wolf' | 'trusted';

/** One corner badge per seat. Each differs by glyph, not only by colour. */
export function Badge({ kind, size, title }: { kind: SeatBadge; size: number; title: string }) {
  const icon = Math.round(size * 0.6);
  const tone =
    kind === 'mayor'
      ? 'bg-hoe text-ink'
      : kind === 'trusted'
      ? 'bg-celadon text-ink'
      : kind === 'speaking'
      ? 'bg-ivory text-ink'
      : 'bg-ink text-ivory';
  return (
    <span data-badge={kind} title={title} aria-hidden className={`grid place-items-center rounded-full border-2 border-ink ${tone}`} style={{ width: size, height: size }}>
      {kind === 'speaking' ? (
        <span className="flex items-center gap-[2px] motion-safe:animate-pulse">
          {[0.45, 0.75, 0.55].map((f, i) => (
            <span key={i} className="w-[2px] bg-ink" style={{ height: size * f }} />
          ))}
        </span>
      ) : kind === 'mayor' ? (
        // mandarin hat with two wings
        <svg viewBox="0 0 24 24" width={icon + 3} height={icon + 3} fill="currentColor">
          <path d="M7 15V9a5 5 0 0 1 10 0v6zM1 11h5v3H1zm17 0h5v3h-5zM5 16h14v3H5z" />
        </svg>
      ) : kind === 'lover' ? (
        <Heart width={icon} height={icon} fill="currentColor" />
      ) : kind === 'packmate' || kind === 'wolf' ? (
        <RoleEmblem roleId="werewolf" className="w-[70%] h-[70%]" />
      ) : kind === 'model' ? (
        <RoleEmblem roleId="doppelganger" className="w-[70%] h-[70%]" />
      ) : kind === 'trusted' ? (
        <Check width={icon} height={icon} strokeWidth={4} />
      ) : (
        <span className="text-[12px] font-bold leading-none">?</span>
      )}
    </span>
  );
}

/** Gravestone and incense: the dead seat's picture. */
function Tomb({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden data-tomb>
      <rect width="40" height="40" rx="7" className="fill-indigo-800 stroke-ink" strokeWidth="1.5" />
      <path d="M11 34V16a9 9 0 0 1 18 0v18z" className="fill-fg-muted stroke-ink" strokeWidth="1.5" />
      <path d="M16 18h8M20 14v12" className="stroke-ink" strokeWidth="1.8" fill="none" />
      <path d="M4 34h32v4H4z" className="fill-ink" />
      <path d="M31 34V23M34 34V26M7 34V26" className="stroke-hoe" strokeWidth="1.2" fill="none" />
    </svg>
  );
}

export interface SeatTileProps {
  player: Player;
  /** 0-based circle index. */
  seat: number;
  name: string;
  /** Accessible name: seat, name and every state of this seat. */
  label: string;
  variant: 'chip' | 'print';
  width: number;
  height?: number;
  face: number;
  named: boolean;
  compact: boolean;
  /** Rows packed 1px apart: nothing may hang over the neighbour or lift onto the row above. */
  tight?: boolean;
  isMe?: boolean;
  selected?: boolean;
  /** The viewer has to choose and this seat is a valid choice. */
  selectable?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  /** An Online human who has been gone for a while (the label says so for screen readers). */
  away?: boolean;
  badge?: ReactNode;
  /** Strip under the picture: why it cannot be picked, known role, seat mark. */
  strip?: ReactNode;
  /** Icon of my big seal when I have chosen this seat (vote or night action); only ever my own choice. */
  seal?: ReactNode;
  /** My choice is locked in. */
  locked?: boolean;
  /** Locked in on someone else: this one steps back. */
  faded?: boolean;
  /** Voting prints hang one after another. */
  dropDelay?: number;
  /** Phone vote card: whether marks (my cross, the count) sit under the face. Undefined everywhere else. */
  marks?: boolean;
  /** Online: a computer sits here. */
  bot?: boolean;
  /** Voting prints: the voter seals. */
  seals?: ReactNode;
  /** Small mark in the margin right of the portrait, under the vote count. */
  side?: ReactNode;
  /** Positioned siblings of the button (vote count, add friend). */
  children?: ReactNode;
  onClick: () => void;
  onContextMenu?: () => void;
}

export function SeatTile({
  player, seat, name, label, variant, width, height, face, named, compact, tight, isMe, selected, selectable,
  disabled, dimmed, bot, away, badge, strip, seal, locked, faded, dropDelay, marks, seals, side, children, onClick, onContextMenu,
}: SeatTileProps) {
  const print = variant === 'print';
  // the band under the face of a phone vote card holds the marks, or the name when there are none
  const band = marks === undefined ? 0 : named ? 22 : 28;
  const pill = compact ? 18 : 22;
  // no lift on short phones: the rows are packed and the raised card would cover the name above
  const lift = !selected ? '' : tight ? 'z-[1]' : print ? '' : `${compact ? '-translate-y-1.5' : '-translate-y-2'} [@media(max-height:699px)]:translate-y-0`;
  // opaque even when dead: world labels sit right behind the prints
  const paper = player.isAlive ? 'bg-paper' : 'bg-paper-2';
  // Big seal on the lower left of the portrait, wholly inside this seat's tile (it must be clear whose it is),
  // never over the face, the seat number or the name.
  const sealSize = band ? Math.min(22, Math.floor((width - 4) / 2)) : Math.max(30, Math.round(width * 0.42));
  const portrait = face - 4;
  const edge = (width - portrait) / 2;
  // Vote prints (the count hangs beside the face) and narrow tiles have no room beside it: the seal goes
  // under the chin, in space kept free while picking.
  const under = print || width < 56 || band > 0;
  // prints: a strip under the face for my cross and the count, so neither covers it
  const strip2 = print && (selectable || seal) ? sealSize + 2 : 0;
  const sealTop = band || print ? face : under ? Math.round(3 + 0.78 * portrait) : Math.max(pill - 3, face + 4 - sealSize);
  // Named dock chips have their name right under the portrait: keep the seal's depth free while picking,
  // so the name is never covered and nothing jumps when it lands.
  const room = !band && !print && (named || under) && (selectable || seal) ? Math.max(0, sealTop + sealSize - face + 4) : 0;
  // Beside the face: the portrait steps right, and gets a little smaller where that is not enough.
  let portraitStyle: CSSProperties | undefined;
  if (seal && !under) {
    const reach = sealSize + 6 - (edge + 0.3 * portrait);
    if (reach > 0) {
      const dx = Math.min(reach, Math.max(0, edge - 4));
      const k = Math.min(1, Math.max(0.65, (portrait - (sealSize + 6 - edge - dx)) / (0.7 * portrait)));
      portraitStyle = { transform: `translateX(${Math.round(dx)}px) scale(${k.toFixed(2)})`, transformOrigin: 'right top' };
    }
  }
  // what sits beside the seal moves clear of it
  const clearOfSeal = seal && (print || !under) ? { paddingLeft: Math.max(0, sealSize - 3) } : undefined;

  const frame = selected
    ? print
      ? `border-4 border-ink outline outline-4 outline-accent ${paper} text-ink`
      : 'border-4 border-accent outline outline-[3px] outline-ink bg-surface text-fg'
    : `${print ? `${paper} text-ink border-ink` : `bg-surface text-fg ${selectable ? 'border-accent' : 'border-edge'}`} border-2`;
  return (
    <div
      className={`relative flex pointer-events-auto ${lift} transition-transform ${print ? 'animate-print-drop' : ''} ${faded ? 'brightness-[.65]' : ''}`}
      style={{ width, minHeight: height, animationDelay: print ? `${dropDelay ?? 0}ms` : undefined }}
    >
      <button
        type="button"
        data-testid={`dock-player-${player.id}`}
        data-compact-touch
        aria-pressed={Boolean(selected)}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={onClick}
        onContextMenu={(e) => {
          if (!onContextMenu) return;
          e.preventDefault();
          onContextMenu();
        }}
        className={`relative flex w-full min-h-[44px] flex-col items-center justify-start rounded-cut p-0 ${frame} ${seal ? 'animate-print-shake' : ''} ${
          disabled ? 'cursor-default' : 'cursor-pointer motion-safe:hover:-translate-y-1'
        }`}
      >
        {/* number and badge sit on the tile corners, away from the face */}
        <span
          data-seat-number
          className={`absolute ${tight ? 'left-0' : '-left-1'} -top-1 z-[1] grid place-items-center rounded-cut border border-ivory font-bold text-[12px] leading-none tabular-nums ${
            isMe ? 'bg-celadon text-ink' : 'bg-ink text-ivory'
          }`}
          style={{ minWidth: pill, height: pill }}
        >
          {seat + 1}
        </span>
        {badge && <span className={`absolute -top-1 z-[1] leading-none ${print ? '-right-1' : 'right-0.5'}`}>{badge}</span>}
        {side && <span className="absolute left-0.5 leading-none" style={{ top: face - 16 }}>{side}</span>}
        <span className="relative mt-px block shrink-0 leading-[0] transition-transform duration-200" style={{ width: portrait, height: portrait, ...portraitStyle }}>
          <span className={`block ${dimmed ? 'grayscale-[.75] brightness-[.55]' : ''}`}>
            {player.isAlive ? <PlayerPortrait seat={seat} avatar={player} size={face - 4} /> : <Tomb size={face - 4} />}
          </span>
          {/* On the foot of a face that keeps its colour: not taken for a dead seat, and still who it was. Bound
              to the picture, so it never hangs out of its card or over the name. Narrow cards: the right corner,
              clear of the eyes; wide ones have the friend button there, so under the chin. */}
          {bot && player.isAlive && (
            <span data-testid={`seat-bot-${player.id}`} aria-hidden className="pointer-events-none absolute bottom-0 z-[1] grid h-5 w-5 place-items-center rounded-cut border border-ivory bg-ink text-ivory" style={{ right: -Math.max(0, edge - 2) }}>
              <Bot width={14} height={14} strokeWidth={2.5} />
            </span>
          )}
          {away && player.isAlive && (
            <span data-testid={`seat-away-${player.id}`} aria-hidden className={`pointer-events-none absolute bottom-0 z-[1] grid place-items-center rounded-full border-2 border-ivory bg-son text-ivory ${width < 66 ? 'h-5 w-5' : 'h-6 w-6'}`} style={width < 66 ? { right: -Math.max(0, edge - 2) } : { left: (portrait - 24) / 2 }}>
              <WifiOff width={width < 66 ? 13 : 15} height={width < 66 ? 13 : 15} strokeWidth={3} />
            </span>
          )}
        </span>
        {strip2 > 0 && <span aria-hidden className="block w-full shrink-0" style={{ height: strip2 }} />}
        {print && <span className={`flex min-h-[20px] w-full flex-1 content-center items-center justify-center gap-px leading-none ${compact ? '' : 'flex-wrap'}`} style={print ? undefined : { ...clearOfSeal, minHeight: room || undefined }}>{seals}</span>}
        {(strip || (room > 0 && !print)) && (
          <span className={`block w-full ${strip ? 'pb-[3px]' : ''}`} style={print ? undefined : { minHeight: room, paddingTop: strip && under ? room : undefined }}>
            {strip && <span className="block w-full overflow-hidden px-px text-center text-[12px] font-semibold leading-[13px] line-clamp-2" style={clearOfSeal}>{strip}</span>}
          </span>
        )}
        {band > 0 && (
          <span className="block w-full shrink-0 overflow-hidden" style={{ height: band }}>
            {!named && !marks && (
              <span data-seat-name className={`block w-full break-words line-clamp-2 text-center text-[12px] font-semibold leading-[14px] tracking-tight ${!player.isAlive ? 'line-through' : ''}`}>
                {name}
              </span>
            )}
          </span>
        )}
        {named && (
          <span
            data-seat-name
            className={`block w-full break-words line-clamp-2 text-center font-semibold ${width >= 100 ? 'px-0.5 text-[15px] leading-[18px]' : width >= 80 ? 'px-0.5 text-[12px] leading-[14px]' : `${width < 52 ? 'tracking-[-0.07em]' : 'tracking-tight'} text-[12px] leading-[14px]`} ${
              !player.isAlive ? 'line-through' : ''
            }`}
          >
            {name}
          </span>
        )}
        <PickSeal icon={seal} locked={Boolean(locked)} size={sealSize} style={{ left: 1, top: sealTop }} />
      </button>
      {children}
    </div>
  );
}
