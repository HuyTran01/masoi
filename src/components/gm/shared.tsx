import React, { useEffect, useMemo, useState } from 'react';
import { Skull, Undo2 } from 'lucide-react';
import type { Language, Player, RoleId } from '../../types/game';
import { ROLES } from '../../game/roles';
import { generateQrMatrix } from '../../utils/qrSvg';
import { Button } from '../ui/Button';

export const roleName = (id: RoleId, lang: Language) =>
  (ROLES[id].name[lang] || ROLES[id].name.vi).replace(/\s*\(.*\)$/, '');

/** One screen: scrolling body, actions pinned in the thumb zone. */
/** `fill`: the body is at least a screen tall, so a flexible child can take whatever height is left. */
export function Screen({ children, footer, wide, fill }: { children: React.ReactNode; footer?: React.ReactNode; wide?: boolean; fill?: boolean }) {
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className={`mx-auto w-full max-w-xl ${wide ? 'lg:max-w-7xl' : 'lg:max-w-5xl'} [@media(max-height:500px)]:max-w-5xl p-3 sm:p-5 [@media(max-height:500px)]:p-2 space-y-3 [@media(max-height:500px)]:space-y-2 ${fill ? 'min-h-full flex flex-col !pb-4' : ''}`}>{children}</div>
      </div>
      {footer && (
        <div className="shrink-0 border-t-2 border-edge bg-surface px-3 pt-2 [@media(max-height:500px)]:pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto w-full max-w-xl flex items-stretch gap-2">{footer}</div>
        </div>
      )}
    </>
  );
}

/** Two columns on desktop: what to read / do on the right, seats on the left. */
export const Split = ({ read, children, grow }: { read: React.ReactNode; children: React.ReactNode; grow?: boolean }) => (
  <div className="flex-1 flex flex-col gap-3 lg:grid lg:grid-cols-[3fr_2fr] lg:gap-5 lg:items-start lg:content-start [@media(max-height:500px)]:content-start [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:items-start">
    <div className={`flex flex-col gap-3 lg:order-2 [@media(max-height:500px)]:order-2 [@media(max-height:500px)]:gap-2 ${grow ? 'flex-1' : ''}`}>{read}</div>
    <div className="space-y-3 lg:order-1 [@media(max-height:500px)]:order-1">{children}</div>
  </div>
);

/** The sentence the moderator reads out loud: big, ink on shell paper. */
export const ReadAloud = ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
  <div data-phase="day" className="ui-panel p-4 sm:p-5 [@media(max-height:500px)]:p-3 space-y-2 [@media(max-height:500px)]:space-y-1" {...rest}>
    {children}
  </div>
);
export const READ_TEXT = 'text-[1.375rem] leading-8 lg:text-[1.625rem] lg:leading-9 [@media(max-height:500px)]:text-lead [@media(max-height:500px)]:leading-6 font-bold text-balance';

/** `.ui-plaque:hover` outranks its pressed look (tap leaves hover on touch), so pin it with utilities. */
export const PRESSED = 'aria-pressed:bg-accent aria-pressed:text-bg';

export const PrimaryCta = (props: React.ComponentProps<typeof Button>) => (
  <Button variant="primary" {...props} className="flex-1 min-h-[74px] [@media(max-height:500px)]:min-h-12" />
);

export const UndoButton = ({ label, count, onClick }: { label: string; count: number; onClick: () => void }) => (
  <Button data-testid="gm-undo-btn" onClick={onClick} className="shrink-0 flex-col !gap-0.5 !px-3 !text-caption">
    <Undo2 className="w-5 h-5" aria-hidden />
    <span>
      {label}
      {count > 1 ? ` (${count})` : ''}
    </span>
  </Button>
);

interface SeatGridProps {
  players: Player[];
  lang: Language;
  isSelected?: (p: Player) => boolean;
  /** Omit for a read-only roster (nothing is a button). */
  onPick?: (p: Player) => void;
  /** Text shown on a tile that cannot be picked (null = pickable). Dead seats are always locked. */
  lockReason?: (p: Player) => string | null;
  /** Lock every tile (fake callout, used potion). */
  disabled?: boolean;
  /** Smaller desktop tiles where something else shares the column. */
  compact?: boolean;
}

/** Every seat, in order, so who is still alive can be read at a glance. */
export function SeatGrid({ players, lang, isSelected = () => false, onPick, lockReason, disabled, compact }: SeatGridProps) {
  // Desktop has room to spare: big tiles that fit without scrolling up to 20 seats.
  const big = !compact && players.length <= 12;
  // Vietnamese full names need a wider tile or they stack four lines high.
  const long = players.some((p) => p.name.length > 12);
  return (
    <ul className={`grid ${long ? 'grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))]'} gap-2 lg:gap-3 [@media(max-height:500px)_and_(min-width:760px)]:grid-cols-4 ${big ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
      {players.map((p, i) => {
        const selected = isSelected(p);
        const reason = !p.isAlive ? (lang === 'vi' ? 'Đã chết' : 'Dead') : (lockReason?.(p) ?? null);
        const Tile = onPick ? 'button' : 'div';
        return (
          <li key={p.id} className="min-w-0">
            <Tile
              {...(onPick ? { type: 'button' as const, 'aria-pressed': selected, disabled: disabled || reason !== null, onClick: () => onPick(p) } : {})}
              className={`w-full h-full min-h-[64px] ${big ? 'lg:min-h-40' : 'lg:min-h-24'} px-1.5 py-1 border-[3px] rounded-cut flex flex-col items-center justify-center text-center ${onPick ? 'cursor-pointer disabled:cursor-not-allowed' : ''} ${
                selected
                  ? 'bg-accent text-bg border-ink'
                  : reason !== null || disabled
                    ? 'border-dashed border-fg-muted/60 text-fg-muted'
                    : 'bg-surface-2 border-edge text-fg'
              }`}
            >
              <span className="text-xs lg:text-lg font-bold tabular-nums flex items-center gap-1">
                {!p.isAlive && <Skull className="w-3.5 h-3.5" aria-hidden />}#{i + 1}
              </span>
              <span className={`text-sm ${big ? 'lg:text-2xl' : 'lg:text-lg'} font-bold leading-tight break-words text-balance max-w-full`}>{p.name}</span>
              {reason !== null && <span className="text-caption lg:text-base font-bold leading-tight">{reason}</span>}
            </Tile>
          </li>
        );
      })}
    </ul>
  );
}

export function Qr({ url, label, className = '' }: { url: string; label: string; className?: string }) {
  const matrix = useMemo(() => generateQrMatrix(url), [url]);
  const size = matrix.length + 2;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={label} className={className}>
      <rect width={size} height={size} className="fill-ivory" />
      <path className="fill-ink" d={matrix.map((row, y) => row.map((c, x) => (c ? `M${x + 1} ${y + 1}h1v1h-1z` : '')).join('')).join('')} />
    </svg>
  );
}

interface NumericDraftInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max'> {
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
}

/** Number field that only commits on blur/Enter, so typing "12" does not clamp at "1". */
export function NumericDraftInput({ value, min, max, onCommit, onBlur, onFocus, onKeyDown, ...rest }: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState<boolean>(false);
  const skipNextBlurRef = React.useRef<boolean>(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <input
      {...rest}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft}
      onFocus={(e) => {
        skipNextBlurRef.current = false;
        setFocused(true);
        onFocus?.(e);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        setFocused(false);
        if (skipNextBlurRef.current) skipNextBlurRef.current = false;
        else commit(e.currentTarget.value);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          skipNextBlurRef.current = true;
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          skipNextBlurRef.current = true;
          setDraft(String(value));
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
}
