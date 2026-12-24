// The invite link of an Online room (`?join=CODE`). `?room=`, `?gm=` and `?gmroom=` belong to the Game Master table.
export const joinLink = (origin: string, code: string): string => `${origin}/?join=${code}`;

/** The room `?join=` names, cleaned of what chat apps glue to a link; null when there is none. */
export function readJoinCode(search: string): string | null {
  const params = new URLSearchParams(search);
  if (params.get('gm') || params.get('gmroom') || params.get('room')) return null;
  const code = (params.get('join') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
  if (!code) return null;
  return /^\d+$/.test(code) ? `ONL-${code}` : code;
}

let fromLink = false;
/** This page was opened by an invite link, which is gone from the address bar once read. */
export const openedFromLink = (): boolean => fromLink;

/** Reads the link once and takes it out of the address bar, so a reload cannot walk into that room again. */
export function takeJoinLink(replaceUrl: (url: string) => void): string | null {
  const code = readJoinCode(window.location.search);
  if (!code) return null;
  fromLink = true;
  const url = new URL(window.location.href);
  url.searchParams.delete('join');
  replaceUrl(url.pathname + url.search + url.hash);
  return code;
}

// Two tabs of one browser are two guests: a link opened beside the table it points to would take a second chair.
const CHANNEL = 'masoi-room';

/** Tells other tabs which room is open here. Returns the way to stop. */
export function answerForRoom(roomHere: () => string | null): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e) => {
    if (e.data?.ask && e.data.ask === roomHere()) channel.postMessage({ here: e.data.ask });
  };
  return () => channel.close();
}

/** True when another tab answers for `code`. ponytail: a frozen background tab stays silent; the join then goes on. */
export function openElsewhere(code: string, waitMs = 250): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const done = (found: boolean) => {
      clearTimeout(timer);
      channel.close();
      resolve(found);
    };
    const timer = setTimeout(() => done(false), waitMs);
    channel.onmessage = (e) => {
      if (e.data?.here === code) done(true);
    };
    channel.postMessage({ ask: code });
  });
}
