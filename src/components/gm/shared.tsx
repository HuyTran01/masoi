import React, { useEffect, useMemo, useState } from 'react';
import { Undo2 } from 'lucide-react';
import type { Language, Player, RoleId } from '../../types/game';
import { ROLES } from '../../game/roles';
import { generateQrMatrix } from '../../utils/qrSvg';
import { Button, IconButton } from '../ui/Button';
import { ScrollCue } from '../ui/ScrollCue';

export const roleName = (id: RoleId, lang: Language) =>
  (ROLES[id].name[lang] || ROLES[id].name.vi).replace(/\s*\(.*\)$/, '');

/** How the moderator calls someone: two players with the same name also get their seat number. */
export function calledName(lang: Language, players: Pick<Player, 'id' | 'name'>[], id: string) {
  const seat = players.findIndex((p) => p.id === id);
  if (seat < 0) return '';
  const key = (name: string) => name.trim().normalize('NFC').toLowerCase();
  const { name } = players[seat];
  if (players.filter((p) => key(p.name) === key(name)).length < 2) return name;
  return `${lang === 'vi' ? 'số' : 'seat'} ${seat + 1} ${name}`;
}

/** Names read aloud as a list: "A, B và C". */
export function nameList(lang: Language, names: string[]) {
  const and = lang === 'vi' ? ' và ' : ' and ';
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')}${and}${names[names.length - 1]}`;
}

/** A plain screen (announcement, game over): scrolling body, actions pinned in the thumb zone. */
export function Screen({ children, footer, middle }: { children: React.ReactNode; footer?: React.ReactNode; middle?: boolean }) {
  return (
    <>
      <ScrollCue>
        <div className={`mx-auto w-full max-w-xl lg:max-w-5xl [@media(max-height:500px)]:max-w-5xl p-3 sm:p-5 [@media(max-height:500px)]:p-2 space-y-3 [@media(max-height:500px)]:space-y-2 ${middle ? 'min-h-full flex flex-col justify-center' : ''}`}>{children}</div>
      </ScrollCue>
      {footer && (
        <div className="shrink-0 px-3 pt-2 [@media(max-height:500px)]:pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto w-full max-w-xl flex items-stretch gap-2">{footer}</div>
        </div>
      )}
    </>
  );
}

/** The sentence the moderator reads out loud. */
export const READ_TEXT = 'text-[1.375rem] leading-8 lg:text-[1.625rem] lg:leading-9 [@media(max-height:500px)]:text-lead [@media(max-height:500px)]:leading-6 font-bold text-balance';

/** `.ui-plaque:hover` outranks its pressed look (tap leaves hover on touch), so pin it with utilities. */
export const PRESSED = 'aria-pressed:bg-accent aria-pressed:text-bg';

export const PrimaryCta = (props: React.ComponentProps<typeof Button>) => (
  <Button variant="primary" {...props} className="flex-1 min-h-[74px] [@media(max-height:760px)]:min-h-14 [@media(max-height:500px)]:!min-h-12" />
);

export const UndoButton = ({ label, count, onClick }: { label: string; count: number; onClick: () => void }) => (
  <IconButton label={count > 1 ? `${label} (${count})` : label} data-testid="gm-undo-btn" onClick={onClick} className="self-center">
    <Undo2 className="w-6 h-6" aria-hidden />
  </IconButton>
);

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
