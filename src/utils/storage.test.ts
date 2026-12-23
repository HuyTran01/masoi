import test from 'node:test';
import assert from 'node:assert/strict';
import { addMatchHistory, loadHistory, removeMatchHistory } from './storage.ts';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
});

test('corrupt or legacy history never reaches the views, and no sample match is invented', () => {
  assert.deepEqual(loadHistory(), []);
  for (const raw of ['{}', 'null', '"x"', '5', '[null]', '[{"id":"old"}]']) {
    store.set('werewolf_history', raw);
    for (const rec of loadHistory()) assert.ok(Array.isArray(rec.roster), `history ${raw}`);
  }
  const good = { id: 'real', roster: [{ name: 'a', roleId: 'seer', isAlive: true }, null, { name: 'x', roleId: 'removed_role' }] };
  // Older builds saved their two sample matches beside the first real one.
  store.set('werewolf_history', JSON.stringify([good, null, { id: 'match_1092', roster: [] }, { id: 'match_1091', roster: [] }]));
  assert.deepEqual(loadHistory().map((r) => [r.id, r.roster.length]), [['real', 1]]);
});

test('a re-decided ending rewrites its row, an undone one removes it', () => {
  store.clear();
  const game = { id: 'match_g', roomId: 'GM-1', date: '2026-12-23T10:00:00.000Z', winner: 'villagers' as const, rounds: 2, playersCount: 8, roster: [], mvp: '' };
  addMatchHistory(game);
  addMatchHistory({ ...game, date: '2026-12-23T11:00:00.000Z', winner: 'werewolves' });
  assert.deepEqual(loadHistory().map((r) => [r.winner, r.date]), [['werewolves', game.date]]);
  removeMatchHistory('match_g');
  assert.deepEqual(loadHistory(), []);
});
