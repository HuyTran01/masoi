import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHistory } from './storage.ts';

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
