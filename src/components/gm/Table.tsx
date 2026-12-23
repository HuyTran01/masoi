import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Crosshair, Drama, Eye, FlaskConical, Heart, Shield, Skull } from 'lucide-react';
import type { Language, Player } from '../../types/game';
import { PlayerPortrait } from '../PlayerPortrait';
import { Seal } from '../ui/Seal';

/** tall: upright phone. short: phone on its side. wide: desktop and tablet. */
export type TableShape = 'tall' | 'short' | 'wide';
const QUERIES = ['(max-height: 500px)', '(min-width: 1024px)'];
const shapeNow = (): TableShape => (window.matchMedia(QUERIES[0]).matches ? 'short' : window.matchMedia(QUERIES[1]).matches ? 'wide' : 'tall');
const onShape = (cb: () => void) => {
  const lists = QUERIES.map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener('change', cb));
  return () => lists.forEach((l) => l.removeEventListener('change', cb));
};
export const useShape = () => useSyncExternalStore(onShape, shapeNow, (): TableShape => 'tall');

/** How many seats sit along the top and bottom edges; the rest go down the two sides. */
export const rowFor = (n: number, shape: TableShape) =>
  shape === 'tall' ? (n <= 10 ? 2 : n <= 14 ? 3 : 4) : n <= 6 ? 2 : n <= 8 ? 3 : n <= 12 ? 4 : n <= 16 ? 5 : 6;

export interface SeatPlace {
  edge: 'top' | 'right' | 'bottom' | 'left';
  /** Position along the edge, walking clockwise. */
  k: number;
}

/** Clockwise from the top-left corner, in the order the names were entered. */
export function ring(n: number, row: number) {
  const top = Math.min(row, Math.ceil(n / 2));
  const bottom = Math.min(row, n - top);
  const right = Math.ceil((n - top - bottom) / 2);
  const left = n - top - bottom - right;
  const places: SeatPlace[] = (
    [
      ['top', top],
      ['right', right],
      ['bottom', bottom],
      ['left', left],
    ] as const
  ).flatMap(([edge, count]) => Array.from({ length: count }, (_, k) => ({ edge, k })));
  return { top, right, bottom, left, places };
}

export type MarkKind = 'guard' | 'bite' | 'heal' | 'poison' | 'see' | 'aim' | 'love' | 'copy' | 'fallen';

const Claw = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M4 3q6 6 7 18q-6-8-7-18zM10 2q6 7 6 19q-5-9-6-19zM16 3q5 6 4 15q-4-7-4-15z" />
  </svg>
);

const MARKS: Record<MarkKind, [ReactNode, string, string]> = {
  guard: [<Shield />, 'được bảo vệ', 'guarded'],
  bite: [<Claw />, 'bị cắn', 'bitten'],
  heal: [<FlaskConical />, 'được cứu', 'healed'],
  poison: [<Skull />, 'bị đầu độc', 'poisoned'],
  see: [<Eye />, 'được soi', 'inspected'],
  aim: [<Crosshair />, 'bị ghim', 'marked'],
  love: [<Heart />, 'được ghép đôi', 'linked'],
  copy: [<Drama />, 'được làm hình mẫu', 'role model'],
  fallen: [<Skull />, 'vừa chết đêm qua', 'died last night'],
};

/** The vermilion stamp a role leaves on a seat. */
export const Mark = ({ kind, size = 30, className = '' }: { kind: MarkKind; size?: number; className?: string }) => (
  <Seal size={size} className={`animate-stamp-in ${className}`}>
    <span className="grid place-items-center [&>svg]:w-full [&>svg]:h-full [&>svg]:stroke-[2.75]" style={{ width: size * 0.62, height: size * 0.62 }}>
      {MARKS[kind][0]}
    </span>
  </Seal>
);

export interface SeatState {
  marks?: MarkKind[];
  /** Vote seals standing on this seat. */
  votes?: number;
  /** Lit as the chosen one. */
  chosen?: boolean;
  /** Extra line under the name ("Đêm trước"). */
  note?: string | null;
  /** Cannot be tapped and looks it. */
  locked?: boolean;
  /** An empty place: looks unlit but can still be tapped. */
  dim?: boolean;
  /** What aria-pressed reports when the stamps alone would mislead. */
  pressed?: boolean;
  /** Said to screen readers after the name. */
  status?: string;
}

export interface SeatsProps {
  players: Player[];
  lang: Language;
  state?: (p: Player, i: number) => SeatState;
  /** Omit for a read-only table (nothing is a button). */
  onPick?: (p: Player) => void;
  /** Ignore taps without changing how anything looks (a fake call must look like a real one). */
  mute?: boolean;
  /** Seats open something instead of toggling. */
  plain?: boolean;
}

interface TableProps extends SeatsProps {
  /** Lies in the middle of the mat, between the side seats. */
  center: ReactNode;
  /** A full-width strip under the middle, still inside the ring. */
  below?: ReactNode;
  /** Upright phone: how many of 60 columns each side takes (narrower leaves more middle). */
  sides?: number;
}

const COLS = 60;

function Seat({ p, i, n, shape, lang, state, onPick, mute, plain }: SeatsProps & { p: Player; i: number; n: number; shape: TableShape }) {
  const s = state?.(p, i) ?? {};
  const vi = lang === 'vi';
  const dead = !p.isAlive;
  const locked = dead || s.locked;
  const note = dead ? (vi ? 'Đã chết' : 'Dead') : s.note;
  const face = shape === 'tall' ? n <= 10 : shape === 'wide' && n <= 16;
  // One size of stool for everyone, so nobody at the table looks more important.
  const stool = shape === 'wide' ? 'w-40' : 'w-[6.75rem]';
  const lit = s.chosen && !locked;
  const Tile = onPick ? 'button' : 'div';
  const votes = s.votes ?? 0;
  return (
    <Tile
      data-seat={i + 1}
      {...(onPick
        ? { type: 'button' as const, 'aria-pressed': plain ? undefined : (s.pressed ?? Boolean(s.chosen || s.marks?.length || votes)), disabled: mute || locked, onClick: () => onPick(p) }
        : {})}
      className={`relative ${stool} max-w-full ${shape === 'short' ? 'min-h-12' : face ? 'min-h-20 [@media(max-height:700px)]:min-h-14' : 'min-h-14'} ${shape === 'wide' ? 'py-1.5' : 'py-0.5'} px-1 flex flex-col items-center justify-center text-center border-[3px] shadow-[0_4px_0_rgb(0_0_0/.45)] ${face ? 'rounded-t-[26px] rounded-b-[6px] [@media(max-height:700px)]:rounded-[10px]' : 'rounded-[10px]'} ${onPick && !locked ? 'ui-press cursor-pointer' : ''} ${
        locked || s.dim
          ? 'border-dashed border-fg-muted/60 bg-bg/80 text-fg-muted'
          : lit
            ? 'border-ink bg-hoe text-ink outline outline-[3px] outline-ivory'
            : s.marks?.length
              ? 'border-son bg-ivory text-ink outline outline-[3px] outline-son'
            : onPick
              ? 'border-ink bg-paper-2 text-ink'
              : 'border-edge bg-surface-2 text-fg'
      }`}
    >
      {face && <PlayerPortrait seat={i} avatar={p} alive={p.isAlive} size={shape === 'wide' ? 44 : 34} className="shrink-0 [@media(max-height:700px)]:hidden" />}
      <span className={`font-bold leading-tight max-w-full break-words text-balance ${shape === 'wide' ? 'text-lead' : 'text-sm'}`}>
        <span data-num className="font-title tabular-nums">
          {dead && <Skull className="w-3.5 h-3.5 inline -mt-0.5 mr-0.5" aria-hidden />}
          {i + 1}.
        </span>{' '}
        <span data-name>{p.name}</span>
      </span>
      {note && <span className="text-caption font-bold leading-tight">{note}</span>}
      {s.status && <span className="sr-only">{s.status}</span>}
      {s.marks?.map((m, k) => (
        <span key={m} className="absolute -top-2.5 pointer-events-none" style={{ right: -8 + k * 24 }}>
          <Mark kind={m} />
          <span className="sr-only">{MARKS[m][vi ? 1 : 2]}</span>
        </span>
      ))}
      {votes > 0 && (
        <>
          <span aria-hidden className="absolute -top-3 inset-x-0 flex justify-center pointer-events-none pl-2">
            {Array.from({ length: Math.min(votes, 8) }, (_, k) => (
              <Seal key={k} size={20} className="-ml-2 animate-stamp-in">
                {''}
              </Seal>
            ))}
          </span>
          <span className="absolute -top-3 -right-2 pointer-events-none">
            <Seal size={28} className="!rotate-0">
              {votes}
            </Seal>
            <span className="sr-only">{vi ? ' phiếu' : ' votes'}</span>
          </span>
        </>
      )}
    </Tile>
  );
}

/** The mat with everyone sitting around it. */
export function Table({ center, below, sides, ...seats }: TableProps) {
  const shape = useShape();
  const n = seats.players.length;
  const { top, right, bottom, places } = ring(n, rowFor(n, shape));
  const rows = Math.max(right, 1);
  const wing = shape === 'tall' ? (sides ?? 17) : shape === 'short' ? 13 : 11;
  const last = rows + (below ? 3 : 2);
  const at = ({ edge, k }: SeatPlace): CSSProperties =>
    edge === 'top'
      ? { gridRow: 1, gridColumn: `${1 + k * (COLS / top)} / span ${COLS / top}` }
      : edge === 'bottom'
        ? { gridRow: last, gridColumn: `${1 + (bottom - 1 - k) * (COLS / bottom)} / span ${COLS / bottom}` }
        : edge === 'right'
          ? { gridRow: 2 + k, gridColumn: `${COLS - wing + 1} / span ${wing}` }
          : { gridRow: 1 + rows - k, gridColumn: `1 / span ${wing}` };
  return (
    <div
      className="relative grow grid w-full mx-auto max-w-[72rem] pt-2"
      style={{
        gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`,
        gridTemplateRows: `auto repeat(${rows}, minmax(auto, 1fr)) ${below ? 'auto ' : ''}auto`,
      }}
    >
      {/* chiếu hoa: the woven mat they sit around */}
      <div
        aria-hidden
        className="absolute inset-x-5 inset-y-9 rounded-[14px] border-[3px] border-ink shadow-[0_10px_0_rgb(0_0_0/.5)] outline outline-[6px] outline-double outline-son -outline-offset-[14px] bg-[repeating-linear-gradient(0deg,transparent_0_4px,rgb(0_0_0/.14)_4px_6px),repeating-linear-gradient(90deg,transparent_0_22px,rgb(0_0_0/.1)_22px_24px)]"
        style={{ backgroundColor: 'color-mix(in srgb, var(--color-hoe) 26%, var(--bg))' }}
      />
      <div
        className="relative min-w-0 flex flex-col justify-center gap-2 px-1.5 py-1.5"
        style={{ gridRow: `2 / span ${rows}`, gridColumn: right ? `${wing + 1} / span ${COLS - 2 * wing}` : `1 / span ${COLS}` }}
      >
        {center}
      </div>
      {below && (
        <div className="relative min-w-0 space-y-1.5 px-1 py-1" style={{ gridRow: rows + 2, gridColumn: `1 / span ${COLS}` }}>
          {below}
        </div>
      )}
      <ul className="contents">
        {seats.players.map((p, i) => (
          <li key={p.id} className="relative min-w-0 flex items-center justify-center px-1 py-1.5" style={at(places[i])}>
            <Seat {...seats} p={p} i={i} n={n} shape={shape} />
          </li>
        ))}
      </ul>
    </div>
  );
}

interface StageProps extends SeatsProps {
  /** Above the table (the moon). */
  sky?: ReactNode;
  /** The card or control lying in the middle. */
  center: ReactNode;
  /** What is read aloud and what the moderator must do. */
  read?: ReactNode;
  footer: ReactNode;
  testId?: string;
  sides?: number;
}

/** One moderator screen: the table, with the next move under the thumb. */
export function Stage({ sky, center, read, footer, testId, ...seats }: StageProps) {
  const shape = useShape();
  const actions = (
    <div className="shrink-0 px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:px-0 [@media(max-height:500px)]:pt-1 [@media(max-height:500px)]:pb-[max(0.25rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto w-full max-w-xl flex items-stretch gap-2">{footer}</div>
    </div>
  );
  if (shape === 'short')
    return (
      // Sideways phone: the table takes the left, what to read and the button take the right.
      <div data-testid={testId} className="flex-1 min-h-0 grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2 px-2">
        <div className="min-h-0 overflow-y-auto">
          <div className="min-h-full flex flex-col">
            <Table {...seats} center={center} />
          </div>
        </div>
        <div className="min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5">
            {sky}
            {read}
          </div>
          {actions}
        </div>
      </div>
    );
  return (
    <>
      <div data-testid={testId} className="flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full flex flex-col px-2 pb-1">
          {sky}
          {shape === 'wide' ? (
            <Table
              {...seats}
              center={
                <div className="flex items-center justify-center gap-5">
                  <div className="w-60 shrink-0 flex flex-col gap-2">{center}</div>
                  {read && <div className="flex-1 min-w-0 max-w-md space-y-2">{read}</div>}
                </div>
              }
            />
          ) : (
            <Table {...seats} center={center} below={read} />
          )}
        </div>
      </div>
      {actions}
    </>
  );
}
