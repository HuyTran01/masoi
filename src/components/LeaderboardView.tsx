import React from 'react';
import { Language } from '../types/game';
import { useApi } from '../utils/account';
import { MENU_TEXT } from '../utils/i18nMenu';
import type { UserProfileData } from './SocialLoginModal';
import { Button } from './ui/Button';

interface Row {
  displayName: string;
  elo: number;
  matchesPlayed: number;
  wins: number;
  me: boolean;
}

// The sheet body pads 0.5rem above and 0.75rem (or the safe area) below: pin past that, or other rows peek through.
// data-pinned on the row: ScrollCue neither fades nor covers it
const PINNED = 'sticky -top-2 bottom-[calc(-1*max(0.75rem,env(safe-area-inset-bottom)))] z-10 bg-surface-2 rounded-cut';

export const LeaderboardView: React.FC<{ lang: Language; currentUser: UserProfileData; onSignIn: () => void }> = ({ lang, currentUser, onSignIn }) => {
  const tx = MENU_TEXT[lang];
  const isAccount = currentUser.id.startsWith('acc_');
  // `me` in the dependency of the URL: signing in or out while open refetches.
  const { data, failed, loading, retry } = useApi<{ ok: boolean; accounts: Row[] }>(
    `/api/accounts/list?sort=elo&played=1&limit=50&me=${encodeURIComponent(currentUser.id)}`
  );
  const rows: (Row & { rank: number | null })[] = (data?.accounts ?? []).map((r, i) => ({ ...r, rank: i + 1 }));
  // Outside the list there is an ELO but no rank to claim.
  if (data && isAccount && !rows.some((r) => r.me)) {
    rows.push({
      displayName: currentUser.name,
      elo: currentUser.elo,
      matchesPlayed: currentUser.matchesPlayed ?? 0,
      wins: currentUser.wins ?? 0,
      me: true,
      rank: null,
    });
  }

  return (
    <div className="space-y-2">
      {!isAccount && (
        <Button onClick={onSignIn} data-testid="leaderboard-signin-hint" className="w-full">
          {tx.boardSignIn}
        </Button>
      )}
      {loading && <p role="status" className="py-3 text-body text-fg-muted">{tx.loading}</p>}
      {failed && (
        <div role="alert" data-testid="leaderboard-error" className="py-2 space-y-2">
          <p className="text-body font-bold text-danger">{tx.loadFailed}</p>
          <Button onClick={retry}>{tx.retry}</Button>
        </div>
      )}
      {data && data.accounts.length === 0 && <p data-testid="leaderboard-empty" className="py-3 text-body text-fg-muted">{tx.boardEmpty}</p>}
      <ol className="divide-y-2 divide-edge">
        {rows.map((user, idx) => (
          // Own row sticks to whichever edge of the sheet it would scroll past.
          <li
            key={idx}
            data-testid={user.me ? 'leaderboard-own-row' : 'leaderboard-row'}
            data-pinned={user.me || undefined}
            className={`flex items-center gap-3 min-h-[56px] py-1.5 ${user.me ? PINNED : ''}`}
          >
            <span className={`w-8 shrink-0 text-center font-title text-name ${user.rank && user.rank <= 3 ? 'text-accent' : 'text-fg-muted'}`}>
              {user.rank ?? <span aria-label={tx.unranked}>–</span>}
            </span>
            <span className="flex-1 min-w-0">
              <span className="flex items-baseline gap-2 text-body font-bold">
                <span className="truncate" title={user.displayName}>{user.displayName}</span>
                {user.me && <span className="shrink-0 text-caption font-normal text-accent">{tx.you}</span>}
              </span>
              <span className="block text-caption text-fg-muted">{tx.record(user.wins, user.matchesPlayed)}</span>
            </span>
            <span className="shrink-0 pr-2 text-right">
              <span className="block font-title text-name leading-6">{user.elo}</span>
              <span className="block text-xs text-fg-muted">ELO</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};
