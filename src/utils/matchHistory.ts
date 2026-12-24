import type { MatchHistoryRecord } from '../server/socialStore';
import type { GameHistoryRecord } from '../types/game';

export interface HistoryItem {
  key: string;
  at: number;
  /** Kept on this device: Solo, Game Master, and Online games (with the full final roster). */
  local?: GameHistoryRecord;
  /** Written by the server: Online games that count, on any device. */
  server?: MatchHistoryRecord;
}

/** How a match ended for the owner of a server record. Rated draws from before the flag show as 0 points. */
export function sideResult(s: Pick<MatchHistoryRecord, 'won' | 'draw' | 'eloDelta' | 'unrated'>): 'won' | 'draw' | 'lost' {
  if (s.won) return 'won';
  return s.draw || (s.eloDelta === 0 && !s.unrated) ? 'draw' : 'lost';
}

/** One list, newest first. A game known to both sides shows once. */
export function mergeHistory(local: GameHistoryRecord[], server: MatchHistoryRecord[], userId: string): HistoryItem[] {
  const unmatched = new Map(server.filter((s) => s.mode === 'online').map((s) => [s.id, s]));
  const items: HistoryItem[] = [];
  for (const r of local) {
    // Another account's Online games on a shared device are theirs, not this player's.
    if (r.ownerId?.startsWith('acc_') && r.ownerId !== userId) continue;
    // Old localized dates cannot be parsed reliably: they sort last and print as stored.
    const at = /^\d{4}-/.test(r.date) ? Date.parse(r.date) || 0 : 0;
    const twin = r.id.startsWith('match_onl_')
      ? [...unmatched.values()].find(
          (s) =>
            s.roomCode === r.roomId &&
            (r.endedAt ? s.createdAt === r.endedAt : Math.abs(s.createdAt - at) < 10 * 60_000)
        )
      : undefined;
    if (twin) unmatched.delete(twin.id);
    items.push({ key: r.id, at: twin?.createdAt ?? at, local: r, server: twin });
  }
  for (const s of unmatched.values()) items.push({ key: s.id, at: s.createdAt, server: s });
  return items.sort((a, b) => b.at - a.at);
}
