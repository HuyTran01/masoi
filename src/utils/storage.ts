import { ROLES } from '../game/roles';
import { GameHistoryRecord } from '../types/game';

// Earlier builds showed these two invented matches and then saved them together with the first real one.
const DEMO_HISTORY_IDS = new Set(['match_1092', 'match_1091']);

// Stored data may be corrupt or written by an older build: the views index into it without checks.
function readList(key: string): any[] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Array.isArray(parsed) ? parsed.filter(Boolean) : null;
  } catch {
    return null;
  }
}

export function loadHistory(): GameHistoryRecord[] {
  return (readList('werewolf_history') ?? [])
    .filter((r) => Array.isArray(r.roster) && !DEMO_HISTORY_IDS.has(r.id))
    .map((r) => ({ ...r, roster: r.roster.filter((p: any) => p && p.roleId in ROLES) }));
}

export function addMatchHistory(record: GameHistoryRecord) {
  try {
    const current = loadHistory();
    const updated = [record, ...current].slice(0, 25);
    localStorage.setItem('werewolf_history', JSON.stringify(updated));
  } catch {
    // ignore
  }
}
