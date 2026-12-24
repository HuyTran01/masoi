// One browser keeps one guest across closed tabs, while two tabs open at once stay two different people.
import { openedFromLink } from './joinLink.ts';

const UID_KEY = 'werewolf_client_uid'; // sessionStorage: this tab
const NAME_KEY = 'werewolf_guest_name'; // sessionStorage: this tab
const LAST_KEY = 'werewolf_last_guest'; // localStorage: { id, name } for the next tab
const STALE_KEY = 'werewolf_guest_stale'; // sessionStorage: this tab's id lost its cookie while in a room
/** localStorage: ids that now belong to an account, newest last. Other tabs watch it. */
export const CLAIMED_KEY = 'werewolf_claimed_guests';
/** sessionStorage: the room this tab is seated in. */
export const ACTIVE_ONLINE_ROOM_KEY = 'werewolf_active_online_room';

const lockName = (id: string) => `masoi-guest-${id}`;
export const newGuestId = () => `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const readLast = (): { id: string; name?: string } | null => {
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
    return typeof last?.id === 'string' && last.id.startsWith('usr_') ? last : null;
  } catch {
    return null;
  }
};

const readClaimed = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(CLAIMED_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

/** Holds the lock until the tab goes away. False when `ifAvailable` and another tab already holds it. */
const hold = (locks: LockManager, id: string, options: LockOptions) =>
  new Promise<boolean>((resolve) => {
    void locks
      .request(lockName(id), options, (lock) => {
        resolve(Boolean(lock));
        return lock ? new Promise<never>(() => {}) : undefined;
      })
      .catch(() => resolve(false));
  });

/** Takes and drops the lock: is any tab on this guest right now? */
const isFree = (locks: LockManager, id: string) => locks.request(lockName(id), { ifAvailable: true }, (lock) => Boolean(lock));

/**
 * False when the server says the guest id belongs to a cookie this browser no longer has. `keep=1` makes the
 * cookie outlive the browser session, so it lasts as long as the remembered id does. Never aborted: a slow
 * answer still carries that cookie.
 */
async function keepGuestCookie(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/social/overview?userId=${encodeURIComponent(id)}&keep=1`);
    return res.status !== 403;
  } catch {
    return true; // offline: keep the id, the next load asks again
  }
}

/** The app's own requests for this guest add `keep=1` too, so whichever claims the id first sets the long cookie. */
export const keepsGuestCookie = (id: string) => readLast()?.id === id;

/** A reload costs nothing before the first paint, or on the title screen with no room (or other dialog) open. */
const nothingToLose = () =>
  !openedFromLink() && // a reload would drop the invite already taken out of the address bar
  (!document.getElementById('root')?.firstChild ||
  Boolean(document.querySelector('[data-testid="title-command-dock"]') && !document.querySelector('[role="dialog"]')));

/**
 * Run once before the app renders: puts this tab's guest id in sessionStorage.
 * Without Web Locks nothing happens and every tab gets its own id, as before.
 */
export async function claimGuestIdentity(): Promise<void> {
  try {
    // A guest that moved to an account must not come back: the server would write a guest's games to that account.
    // While this tab still holds a room seat it keeps the id, to ask for that seat (guestSeatId).
    const claimed = readClaimed();
    if (!sessionStorage.getItem(ACTIVE_ONLINE_ROOM_KEY)) dropClaimedTabGuest();
    if (claimed.includes(readLast()?.id ?? '')) localStorage.removeItem(LAST_KEY);
    const locks = navigator.locks;
    if (!locks) return;
    // The seat of a room still open goes by the old id, so it is only dropped once the tab is out of it.
    if (sessionStorage.getItem(STALE_KEY) && !sessionStorage.getItem(ACTIVE_ONLINE_ROOM_KEY)) {
      sessionStorage.removeItem(STALE_KEY);
      forgetGuestIdentity();
    }
    const last = readLast();
    let id = sessionStorage.getItem(UID_KEY);
    let name = sessionStorage.getItem(NAME_KEY);
    let adopted = false;
    if (id && id !== 'usr_me') {
      // Reload or duplicated tab: same guest as before. Shared, so nothing can block it.
      void hold(locks, id, { mode: 'shared' });
    } else if (last && (await hold(locks, last.id, { ifAvailable: true }))) {
      id = last.id;
      name = last.name ?? null;
      adopted = true;
    } else {
      id = newGuestId();
      void hold(locks, id, { mode: 'shared' });
    }
    // The remembered guest stays remembered while its tab is open: a second tab does not replace it.
    const remember = !claimed.includes(id) && (!last || last.id === id || (await isFree(locks, last.id)));
    sessionStorage.setItem(UID_KEY, id);
    if (name) sessionStorage.setItem(NAME_KEY, name);
    if (remember) localStorage.setItem(LAST_KEY, JSON.stringify({ id, name: name ?? undefined }));

    // A new or already playing id gets its cookie from the app's own first request. An adopted one is checked
    // here, in the background: the returning player never waits for the network.
    if (!adopted) return;
    void keepGuestCookie(id).then((ok) => {
      if (ok) return;
      // The cookie that proved this id is gone. Forgotten, the next load is a new guest, so this cannot loop.
      if (nothingToLose()) {
        forgetGuestIdentity();
        location.reload();
      } else {
        // In a room or a match: new tabs start over now, this one once it has left (a reload there keeps the seat).
        sessionStorage.setItem(STALE_KEY, '1');
        if (readLast()?.id === id) localStorage.removeItem(LAST_KEY);
      }
    });
  } catch {
    // storage blocked: the app makes a throwaway id as before
  }
}

/** Keeps the remembered guest's name with it (names are made up after the id). */
export function rememberGuestName(id: string, name: string): void {
  try {
    if (readLast()?.id === id) localStorage.setItem(LAST_KEY, JSON.stringify({ id, name }));
  } catch {
    // storage blocked
  }
}

/** This tab's guest id, and the one the browser remembers for new tabs. */
export const tabGuestId = (): string | null => {
  try {
    return sessionStorage.getItem(UID_KEY);
  } catch {
    return null;
  }
};
export const rememberedGuestId = (): string | undefined => readLast()?.id;

/** Registration took these guest ids: written where every tab of this browser can see it. */
export function markGuestsClaimed(...ids: Array<string | null | undefined>): void {
  try {
    const moved = ids.filter((id): id is string => Boolean(id?.startsWith('usr_')));
    const list = [...readClaimed().filter((id) => !moved.includes(id)), ...moved];
    localStorage.setItem(CLAIMED_KEY, JSON.stringify(list.slice(-20)));
  } catch {
    // storage blocked: the id was never persisted
  }
}

/** Forgets this tab's guest id if an account took it, in this tab or in another one. */
export function dropClaimedTabGuest(): boolean {
  const id = tabGuestId();
  if (!id || !readClaimed().includes(id)) return false;
  forgetGuestIdentity();
  return true;
}

/** That guest now belongs to an account: neither this tab nor a later one may use the id again. */
export function forgetGuestIdentity(rememberedToo = false): void {
  try {
    const id = sessionStorage.getItem(UID_KEY);
    sessionStorage.removeItem(UID_KEY);
    sessionStorage.removeItem(NAME_KEY);
    if (rememberedToo || readLast()?.id === id) localStorage.removeItem(LAST_KEY);
  } catch {
    // storage blocked: the id was never persisted
  }
}
