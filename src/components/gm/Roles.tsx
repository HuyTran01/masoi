// Everything the moderator sees about who holds what. Kept out of the step screens so they stay as they are.
import { createContext, useEffect, type ReactNode } from 'react';
import { Volume2 } from 'lucide-react';
import type { Language, Player, RoleId } from '../../types/game';
import { roleCounts, roleSentence, shortRoleName } from '../../utils/gmRoles';
import { sound } from '../../utils/sound';
import { RoleEmblem } from '../icons/RoleEmblems';
import { IconButton } from '../ui/Button';
import { READ_TEXT, Screen } from './shared';

export interface SeatRole {
  role: RoleId;
  /** This seat opens its eyes now; `hollow`: the call is a fake one (dead, spent or sealed). */
  called?: 'live' | 'hollow';
}

/** What a seat shows of its role. Returns null everywhere unless the match screen provides it. */
export const SeatRoles = createContext<(p: Player) => SeatRole | null>(() => null);

/**
 * The lit ring of the seat being called. Ivory, not gold: gold fills the seat that was chosen as a target.
 * Dashed for a fake call: the same glow from across the table.
 */
export const CALLED_SEAT = {
  live: '!outline-[5px] !outline-solid !outline-offset-0 !outline-ivory !shadow-[0_0_14px_5px_var(--color-ivory)]',
  hollow: '!outline-[5px] !outline-dashed !outline-offset-0 !outline-ivory !shadow-[0_0_14px_5px_var(--color-ivory)]',
};

export const SeatRole = ({ role, lang, size }: { role: RoleId; lang: Language; size: number }) => (
  // A thin paper disc: the dark red wolf sinks into the wooden seat without it. Kept small on purpose,
  // the player being called has their eyes open and must not read the others from across the table.
  <span role="img" aria-label={shortRoleName(role, lang)} data-role={role} className="inline-grid place-items-center align-middle rounded-full bg-paper p-px mr-0.5">
    <RoleEmblem roleId={role} size={size} />
  </span>
);

/**
 * A long table scrolls, and a called seat under the fold is a player the moderator cannot find. On each
 * step, scroll to where most called seats show, and no further.
 */
export function useShowCalled(step: string) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const seats = [...document.querySelectorAll<HTMLElement>('[data-called]')];
      const box = seats[0]?.closest<HTMLElement>('.overflow-y-auto');
      if (!box) return;
      const top = box.getBoundingClientRect().top - box.scrollTop;
      const spans = seats.map((s) => s.getBoundingClientRect()).map((r) => [r.top - top, r.bottom - top]);
      const max = Math.max(0, box.scrollHeight - box.clientHeight);
      // Upright phone: the sentence stays stuck to the top and covers what scrolls under it.
      const cover = box.querySelector<HTMLElement>('[data-read]')?.offsetHeight ?? 0;
      // ScrollCue fades the last 3.5rem while there is more below.
      const shown = (at: number) => spans.filter(([a, b]) => a >= at + (at ? cover : 0) && b <= at + box.clientHeight - (at < max ? 56 : 0)).length;
      const tries = [0, ...spans.flatMap(([a, b]) => [a - cover - 24, b + 56 - box.clientHeight]), max];
      const best = tries.map((t) => Math.min(max, Math.max(0, t))).sort((a, b) => shown(b) - shown(a) || a - b)[0];
      box.scrollTo({ top: best });
    });
    return () => cancelAnimationFrame(frame);
  }, [step]);
}

/** "Roles in this game": counts only and no names, so it can be held up to the village. */
export function RolesScreen({ lang, deck, problem, footer }: { lang: Language; deck: ReadonlyArray<RoleId>; problem?: string | null; footer: ReactNode }) {
  const vi = lang === 'vi';
  const line = roleSentence(lang, deck);
  const counts = roleCounts(deck);
  // A rich deck would push the sentence under the fold on a laptop: only a short one gets the tall cards.
  const tall = counts.length <= 8;
  return (
    <Screen footer={footer} middle>
      <div data-testid="gm-roles-screen" className="space-y-3">
        <ul className="flex flex-wrap justify-center gap-2 lg:gap-4">
          {counts.map(([id, n]) => (
            <li
              key={id}
              data-testid={`gm-roles-item-${id}`}
              className={`ui-panel !p-2 max-sm:!px-1.5 flex items-center gap-1.5 sm:gap-2 min-w-0 w-[calc(50%-0.25rem)] sm:w-[calc(33.333%-0.375rem)] [@media(max-height:500px)]:w-[calc(25%-0.375rem)] ${tall ? 'lg:flex-col lg:!p-4 lg:text-center lg:w-48 [@media(min-width:1024px)_and_(max-height:500px)]:flex-row' : 'lg:w-60'}`}
            >
              <RoleEmblem roleId={id} size={40} className={`shrink-0 max-sm:!w-8 max-sm:!h-8 ${tall ? 'lg:w-24 lg:h-24 [@media(max-height:500px)]:!w-10 [@media(max-height:500px)]:!h-10' : ''}`} />
              <span className="min-w-0 flex-1 font-bold leading-tight break-words max-sm:text-sm lg:text-lead">{shortRoleName(id, lang)}</span>
              <span className="font-title text-name tabular-nums text-accent lg:text-title">×{n}</span>
            </li>
          ))}
        </ul>
        {problem && (
          <p role="status" data-testid="gm-roles-missing" className="ui-panel p-3 text-center font-bold text-lead">
            {problem}
          </p>
        )}
        {/* A deck that does not match the table read aloud would tell the village something false. */}
        {line && !problem && (
          <div data-phase="day" className="ui-panel !bg-none !bg-paper px-3 py-2 flex items-center gap-2 shadow-[0_6px_0_rgb(0_0_0/.45)]">
            <p data-testid="gm-roles-sentence" className={`${READ_TEXT} flex-1 min-w-0 text-center`}>
              “{line}”
            </p>
            <IconButton data-testid="gm-roles-speak-btn" label={vi ? 'Phát tiếng đọc' : 'Read it out'} onClick={() => sound.speakLocalized(line, lang)}>
              <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            </IconButton>
          </div>
        )}
      </div>
    </Screen>
  );
}
