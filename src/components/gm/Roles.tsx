// Everything the moderator sees about who holds what. Kept out of the step screens so they stay as they are.
import { createContext, type ReactNode } from 'react';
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

/** The lit ring of the seat being called. Dashed for a fake call: the same glow from across the table. */
export const CALLED_SEAT = {
  live: '!outline-[5px] !outline-solid !outline-offset-0 !outline-accent !shadow-[0_0_22px_8px_var(--accent)]',
  hollow: '!outline-[5px] !outline-dashed !outline-offset-0 !outline-accent !shadow-[0_0_22px_8px_var(--accent)]',
};

export const SeatRole = ({ role, lang, size }: { role: RoleId; lang: Language; size: number }) => (
  <span role="img" aria-label={shortRoleName(role, lang)} data-role={role} className="inline-block align-middle -mt-1 mr-0.5">
    <RoleEmblem roleId={role} size={size} />
  </span>
);

/** "Roles in this game": counts only and no names, so it can be held up to the village. */
export function RolesScreen({ lang, deck, seats, footer }: { lang: Language; deck: ReadonlyArray<RoleId | null>; seats: number; footer: ReactNode }) {
  const vi = lang === 'vi';
  const line = roleSentence(lang, deck);
  const missing = seats - deck.filter(Boolean).length;
  return (
    <Screen footer={footer}>
      <div data-testid="gm-roles-screen" className="space-y-3">
        <ul className="grid grid-cols-2 sm:grid-cols-3 [@media(max-height:500px)]:grid-cols-4 gap-2">
          {roleCounts(deck).map(([id, n]) => (
            <li key={id} data-testid={`gm-roles-item-${id}`} className="ui-panel !p-2 flex items-center gap-2 min-w-0">
              <RoleEmblem roleId={id} size={40} className="shrink-0" />
              <span className="min-w-0 flex-1 font-bold leading-tight break-words">{shortRoleName(id, lang)}</span>
              <span className="font-title text-name tabular-nums text-accent">×{n}</span>
            </li>
          ))}
        </ul>
        {missing > 0 && (
          <p role="status" data-testid="gm-roles-missing" className="ui-panel p-2 font-bold text-sm">
            {vi ? `Còn ${missing} người chưa nhập vai.` : `${missing} player(s) still have no role.`}
          </p>
        )}
        {line && (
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
