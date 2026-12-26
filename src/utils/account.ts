import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_AGROU_AVATAR, type AgrouAvatarConfig } from '../game/agrouMechanics';

/** This tab's own sign-in. Storage is shared: another tab may have put somebody else's there, or taken ours out. */
let tabToken: string | null | undefined; // undefined: nothing said yet, storage is all there is
export const holdTabToken = (token: string | null) => void (tabToken = token);
export const currentToken = (): string | null => {
  if (tabToken !== undefined) return tabToken;
  try {
    return localStorage.getItem('werewolf_auth_token');
  } catch {
    return null;
  }
};

export const authHeaders = (): Record<string, string> => {
  const token = currentToken();
  return token ? { authorization: `Bearer ${token}` } : {};
};

/** While this device is changing its password the old token is already dead: a 401 for it means nothing. */
export const passwordChange = { busy: false };

export const UNAUTHORIZED_EVENT = 'masoi:unauthorized';

/** GET with loading / failed / retry, so a screen never passes off "no answer" as "nothing there". */
export function useApi<T extends { ok?: boolean }>(url: string) {
  const [state, setState] = useState<{ url: string; data: T | null; failed: boolean }>({ url, data: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ url, data: null, failed: false });
    const headers = authHeaders();
    fetch(url, { headers })
      .then(async (res) => {
        if (res.status === 401 && headers.authorization) {
          window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: headers.authorization.slice('Bearer '.length) }));
        }
        const data = (await res.json()) as T;
        if (!res.ok || !data?.ok) throw new Error('request failed');
        if (live) setState({ url, data, failed: false });
      })
      .catch(() => {
        if (live) setState({ url, data: null, failed: true });
      });
    return () => {
      live = false;
    };
  }, [url, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const current = state.url === url ? state : { data: null, failed: false };
  return { data: current.data, failed: current.failed, loading: !current.data && !current.failed, retry };
}

/**
 * An Online result counts (ELO, matches, wins) only when the server counts it, which it signals by sending a number:
 * too few real people, or leaving early, gives null.
 */
export function countOnlineResult<T extends { elo: number; matchesPlayed?: number; wins?: number }>(
  user: T,
  result: { myEloDelta: number | null; myCounted?: boolean; myWon: boolean }
): T {
  if (result.myEloDelta === null && !result.myCounted) return user;
  return {
    ...user,
    elo: Math.max(0, Math.min(10000, user.elo + (result.myEloDelta ?? 0))), // same clamp as auth.ts
    matchesPlayed: (user.matchesPlayed || 0) + 1,
    wins: (user.wins || 0) + (result.myWon ? 1 : 0),
  };
}

/** The fields the player changed. A device that slept holds old values and must not write them back. */
export const changedFields = <T extends object>(opened: T, now: T): Partial<T> =>
  Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== opened[k as keyof T])) as Partial<T>;

/** The shared storage holds this tab's own sign-in: only then may signing out take it away. */
export const isOwnSignIn = (stored: string | null, mine: string | null) => Boolean(stored && mine && tokenUserId(stored) === tokenUserId(mine));

/**
 * The saved profile is shared between tabs, so another account's tab may have written its own over ours. Returns whom
 * the token speaks for when that is not the saved id.
 */
export function otherOwner(savedId: string, token: string | null): string | null {
  const owner = token ? tokenUserId(token) : '';
  return owner.startsWith('acc_') && owner !== savedId ? owner : null;
}

/** Whose sign-in a token is. Read only to compare: the server is who verifies it. */
export function tokenUserId(token: string): string {
  try {
    return String(JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).userId ?? '');
  } catch {
    return '';
  }
}

/**
 * "This result is counted on this device". The end time is in the key: room codes come round again, and each room
 * counts its matches from 1.
 */
export const appliedResultKey = (code: string, matchId: number, endedAt: number | undefined, userId: string) =>
  `werewolf_applied_${code}_${matchId}_${endedAt ?? ''}_${userId}`;

/** True when either this build's key or the previous build's (without the end time) already counted the result. */
export const isResultApplied = (read: (key: string) => string | null, code: string, matchId: number, endedAt: number | undefined, userId: string) =>
  read(appliedResultKey(code, matchId, endedAt, userId)) === '1' || read(`werewolf_applied_${code}_${matchId}_${userId}`) === '1';

type Outfit = Pick<AgrouAvatarConfig, 'hat' | 'cloakColor' | 'titleId'>;

/** Hat, cloak and title follow the account; the map stays this device's choice. */
export function syncOutfit(
  local: AgrouAvatarConfig,
  saved: Outfit | undefined
): { apply?: AgrouAvatarConfig; push?: boolean } {
  const differs = (a: Outfit, b: Outfit) => a.hat !== b.hat || a.cloakColor !== b.cloakColor || a.titleId !== b.titleId;
  if (saved) {
    return differs(saved, local) ? { apply: { ...local, hat: saved.hat, cloakColor: saved.cloakColor, titleId: saved.titleId } } : {};
  }
  // An account with no outfit yet takes this device's, once. The untouched default is not worth claiming the slot:
  // it would hide the real outfit still waiting on the player's other device.
  return differs(local, DEFAULT_AGROU_AVATAR) ? { push: true } : {};
}

export function saveOutfitToAccount(avatarConfig: AgrouAvatarConfig): void {
  const headers = authHeaders();
  if (!headers.authorization) return;
  void fetch('/api/accounts/update', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ avatarConfig }),
  }).catch(() => undefined); // ponytail: no retry queue; the next login pushes again while the account has none
}
