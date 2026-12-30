// The Solo result screen (and its story scroll) survives a reload, until the player leaves it.
import type { AgrouNotebookState } from '../../game/agrouMechanics';
import type { MatchStory } from '../../game/matchStory';
import type { BotMinds } from '../../game/botMind';
import { ROLES } from '../../game/roles';
import type { Player } from '../../types/game';

const KEY = 'werewolf_finished_solo';

export interface FinishedSolo {
  players: Player[];
  gameResult: { winner: string; reason: string; rounds: number; eloDelta: number | null; eloNote?: 'online' | 'solo'; won: boolean; survivors: number };
  story: MatchStory | null;
  botMinds?: BotMinds;
  cursed?: Record<string, number>;
  timeline: AgrouNotebookState['timeline'];
}

/** Null when the link leads somewhere else (a room, the game master, a quick start). */
export function readFinishedSolo(): FinishedSolo | null {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('gm') || params.get('gmroom') || params.get('room') || params.get('join') || params.get('autostart')) return null;
    const v = JSON.parse(sessionStorage.getItem(KEY) || 'null') as FinishedSolo | null;
    return v?.gameResult && Array.isArray(v.players) && v.players.every((p) => p?.roleId in ROLES) ? v : null;
  } catch {
    return null;
  }
}

/** Null forgets it. */
export function writeFinishedSolo(done: FinishedSolo | null): void {
  try {
    if (done) sessionStorage.setItem(KEY, JSON.stringify(done));
    else sessionStorage.removeItem(KEY);
  } catch {
    // storage full or blocked: only the reload convenience is lost
  }
}
