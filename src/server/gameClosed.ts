// The owner's "closed for a while" switch: no new accounts, rooms or seats; whoever is in plays on. Read per join,
// written only when the owner flips it.
import type { StateStore } from './stateStore.ts';

const KEY = 'admin/closed';
export const GAME_CLOSED = 'GAME_CLOSED';
export const GAME_CLOSED_TEXT = 'Game đang tạm đóng. Chơi với máy vẫn được.';

export const readClosed = async (store: StateStore): Promise<boolean> => (await store.getJSON<{ closed?: boolean }>(KEY))?.closed === true;
export const writeClosed = (store: StateStore, closed: boolean): Promise<void> => store.setJSON(KEY, { closed });
