import type { ReactNode } from 'react';
import { Check, Heart } from 'lucide-react';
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
  isMe?: boolean;
  selected?: boolean;
  /** The viewer has to choose and this seat is a valid choice. */
  selectable?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  badge?: ReactNode;
  /** Strip under the picture: why it cannot be picked, known role, seat mark. */
  strip?: ReactNode;
  /** I have just picked this seat: the seal in the strip drops and the print shakes. */
  stamped?: boolean;
  /** Voting prints hang one after another. */
  dropDelay?: number;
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
  player, seat, name, label, variant, width, height, face, named, compact, isMe, selected, selectable,
  disabled, dimmed, badge, strip, stamped, dropDelay, seals, side, children, onClick, onContextMenu,
}: SeatTileProps) {
  const print = variant === 'print';
  const pill = compact ? 18 : 22;
  const lift = !selected ? '' : print ? '' : compact ? '-translate-y-1.5' : '-translate-y-2';
  // opaque even when dead: world labels sit right behind the prints
  const paper = player.isAlive ? 'bg-paper' : 'bg-paper-2';
  const frame = selected
    ? print
      ? 'border-4 border-ink outline outline-4 outline-accent bg-accent text-bg'
      : 'border-4 border-accent outline outline-[3px] outline-ink bg-surface text-fg'
    : `${print ? `${paper} text-ink border-ink` : `bg-surface text-fg ${selectable ? 'border-accent' : 'border-edge'}`} border-2`;
  return (
    <div
      className={`relative flex pointer-events-auto ${lift} transition-transform ${print ? 'animate-print-drop' : ''}`}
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
        className={`relative flex w-full min-h-[44px] flex-col items-center justify-start rounded-cut p-0 ${frame} ${stamped ? 'animate-print-shake' : ''} ${
          disabled ? 'cursor-default' : 'cursor-pointer motion-safe:hover:-translate-y-1'
        }`}
      >
        {/* number and badge sit on the tile corners, away from the face */}
        <span
          data-seat-number
          className={`absolute -left-1 -top-1 z-[1] grid place-items-center rounded-cut border border-ivory font-bold text-[12px] leading-none tabular-nums ${
            isMe ? 'bg-celadon text-ink' : 'bg-ink text-ivory'
          }`}
          style={{ minWidth: pill, height: pill }}
        >
          {seat + 1}
        </span>
        {badge && <span className="absolute -right-1 -top-1 z-[1] leading-none">{badge}</span>}
        {side && <span className="absolute left-0.5 leading-none" style={{ top: face - 16 }}>{side}</span>}
        <span className="relative mt-px block shrink-0 leading-[0]" style={{ width: face - 4, height: face - 4 }}>
          <span className={`block ${dimmed ? 'grayscale-[.75] brightness-[.55]' : ''}`}>
            {player.isAlive ? <PlayerPortrait seat={seat} avatar={player} size={face - 4} /> : <Tomb size={face - 4} />}
          </span>
        </span>
        {print && <span className={`flex min-h-[20px] w-full flex-1 content-center items-center justify-center gap-px leading-none ${compact ? '' : 'flex-wrap'}`}>{seals}</span>}
        {strip && <span className={`block w-full overflow-hidden px-px text-center text-[12px] font-semibold leading-[13px] line-clamp-2 ${stamped ? 'animate-stamp-in' : ''}`}>{strip}</span>}
        {named && (
          <span
            data-seat-name
            className={`block w-full break-words line-clamp-2 text-center font-semibold ${width >= 100 ? 'px-0.5 text-[15px] leading-[18px]' : width >= 80 ? 'px-0.5 text-[12px] leading-[14px]' : 'tracking-tight text-[12px] leading-[14px]'} ${
              !player.isAlive ? 'line-through' : ''
            } ${selected && !print ? 'bg-accent text-bg' : ''}`}
          >
            {name}
          </span>
        )}
      </button>
      {children}
    </div>
  );
}
