import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHistory, loadLeaderboard } from './storage.ts';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
});

test('corrupt or legacy history/leaderboard never reaches the views', () => {
  const fallbackHistory = loadHistory();
  const fallbackBoard = loadLeaderboard();
  for (const raw of ['{}', 'null', '"x"', '5', '[null]', '[{"id":"old"}]']) {
    store.set('werewolf_history', raw);
    store.set('werewolf_leaderboard', raw);
    for (const rec of loadHistory()) assert.ok(Array.isArray(rec.roster), `history ${raw}`);
    for (const u of loadLeaderboard()) assert.equal(typeof u.elo, 'number', `board ${raw}`);
  }
  const good = { ...fallbackHistory[0], id: 'real', roster: [fallbackHistory[0].roster[0], null, { name: 'x', roleId: 'removed_role' }] };
  store.set('werewolf_history', JSON.stringify([good, null]));
  assert.deepEqual(loadHistory().map((r) => [r.id, r.roster.length]), [['real', 1]]);
  store.set('werewolf_leaderboard', JSON.stringify([fallbackBoard[0]]));
  assert.equal(loadLeaderboard().length, 1);
});
