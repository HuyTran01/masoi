import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Megaphone } from 'lucide-react';
import { HUD } from '../../utils/i18nHud';
import type { Language } from '../../types/game';
import { useHud } from './HudFrame';

interface HudBoardProps {
  /** S layout only: the dial has no room for the phase name, so the board carries it. */
  phaseName?: string;
  children: ReactNode;
  /** Second, smaller line: what to do, when the first one is news. */
  sub?: ReactNode;
  /** Makes the board a button (re-open last night's announcement). */
  onClick?: () => void;
  clickLabel?: string;
  clickTestId?: string;
  'data-testid'?: string;
}

/**
 * The wooden board under the moon dial: the ONE line that says what to do now.
 * Exactly one component renders it for any game state.
 */
export function HudBoard({ phaseName, children, sub, onClick, clickLabel, clickTestId, 'data-testid': testId }: HudBoardProps) {
  const { kind } = useHud();
  const pos =
    kind === 'S'
      ? 'left-2 top-2 items-start max-w-[300px]'
      : kind === 'P'
      ? 'inset-x-0 mx-auto top-[7.45rem] items-center max-w-[calc(100vw-24px)]'
      : // narrow enough on a 1024px window that an open 360px drawer does not cut it
        'inset-x-0 mx-auto top-[8.5rem] items-center max-w-[clamp(260px,calc(100vw-720px),420px)]';
  const body = (
    <>
      {kind === 'S' && phaseName && <span className="block text-caption text-accent">{phaseName}</span>}
      <span className="block line-clamp-2 text-balance break-words">{children}</span>
      {sub && <span className="block text-body text-accent">{sub}</span>}
    </>
  );
  const cls = `ui-panel !bg-none block max-w-full px-4 py-1.5 font-semibold leading-snug ${
    kind === 'L' ? 'text-lead' : 'text-body'
  } ${kind === 'S' ? 'text-left !py-1' : 'text-center'}`;
  return (
    <div data-testid={testId} data-tour-id="action-console" className={`fixed z-20 flex flex-col w-fit pointer-events-none mt-[env(safe-area-inset-top)] ${pos}`}>
      {kind !== 'S' && (
        // two cords hanging from the dial
        <span aria-hidden className="h-1.5 w-20 border-x-4 border-hoe-lo -mb-px" />
      )}
      <div aria-live="polite" className="max-w-full pointer-events-auto">
        {onClick ? (
          <button type="button" data-testid={clickTestId} title={clickLabel} onClick={onClick} className={`${cls} flex min-h-touch items-center gap-2 cursor-pointer`}>
            <span className="min-w-0">{body}</span>
            {/* says "hear it again" without looking like a web link */}
            <Megaphone className="w-5 h-5 shrink-0 text-accent" aria-hidden />
          </button>
        ) : (
          <div className={cls}>{body}</div>
        )}
      </div>
    </div>
  );
}

/** A locked primary button must not pass for a live one: dashed outline and a padlock, no seal. */
export const LOCKED_PRIMARY = '!text-fg-muted border-[3px] border-dashed border-fg-muted rounded-cut bg-surface/90 before:!hidden after:!hidden';

const SEEN = 'masoi_tips_seen';
const OFF = 'masoi_tips_off';
const readSeen = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable: the tip simply shows again next time
  }
};

export type TipId = 'night' | 'day' | 'vote' | 'ghost' | 'sleep';

/**
 * One sentence for a first-time player, once per situation, can be turned off. Mount with `key={id}`.
 * Sits under the board (sky), or wherever `className` puts it when the top of the screen is busy (voting).
 */
export function HudTip({ id, lang, className }: { id: TipId; lang: Language; className?: string }) {
  const h = HUD[lang];
  const { kind } = useHud();
  const [show, setShow] = useState(() => {
    try {
      return localStorage.getItem(OFF) !== '1' && !readSeen().includes(id);
    } catch {
      return false;
    }
  });
  // The board grows with its sentence, so a tip that floats under it follows its real bottom edge.
  const [below, setBelow] = useState<number>();
  useLayoutEffect(() => {
    const board = show && !className && document.querySelector('[data-tour-id="action-console"]');
    if (!board) return;
    const ro = new ResizeObserver(() => setBelow(board.getBoundingClientRect().bottom + 8));
    ro.observe(board);
    return () => ro.disconnect();
  }, [show, className, kind]);
  useEffect(() => {
    const seen = readSeen();
    if (!seen.includes(id)) store(SEEN, JSON.stringify([...seen, id]));
  }, [id]);
  if (!show) return null;
  const underBoard = kind === 'S' ? 'fixed z-20 left-2 top-[4.5rem]' : `fixed z-20 left-1/2 -translate-x-1/2 ${kind === 'P' ? 'top-[11rem]' : 'top-[11.75rem]'}`;
  const text = { night: h.tipNight, day: h.tipDay, vote: h.tipVote, ghost: h.tipGhost, sleep: h.tipSleep }[id];
  return (
    <div role="status" data-testid="hud-tip" style={below ? { top: below } : undefined} className={`ui-panel !bg-none pointer-events-auto flex items-center gap-2 w-max max-w-[min(360px,calc(100vw-16px))] px-3 py-1 text-body leading-snug ${className ?? underBoard}`}>
      <span className="min-w-0 flex-1">{text}</span>
      <span className="flex shrink-0 flex-col">
        <button type="button" onClick={() => setShow(false)} className="ui-link !min-h-[44px] px-1 font-bold cursor-pointer">
          {h.tipOk}
        </button>
        <button
          type="button"
          onClick={() => {
            store(OFF, '1');
            setShow(false);
          }}
          className="ui-link !min-h-[44px] px-1 text-caption text-fg-muted cursor-pointer"
        >
          {h.tipOff}
        </button>
      </span>
    </div>
  );
}
