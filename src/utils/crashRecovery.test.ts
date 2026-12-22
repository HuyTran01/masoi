import test from 'node:test';
import assert from 'node:assert/strict';
import { isChunkLoadError, clearSessionData, crashText } from './crashRecovery.ts';

test('a stale chunk after a redeploy only needs a reload, never a data wipe', () => {
  assert.equal(isChunkLoadError('Failed to fetch dynamically imported module: /assets/App-x.js'), true);
  assert.equal(isChunkLoadError('Importing a module script failed.'), true);
  assert.equal(isChunkLoadError("Cannot read properties of undefined (reading 'map')"), false);
});

test('recovery drops resumable session data but keeps login, settings and history', () => {
  const removed: string[] = [];
  const mk = (name: string) => ({ removeItem: (k: string) => void removed.push(`${name}:${k}`) });
  clearSessionData(mk('local') as Storage, mk('session') as Storage);
  assert.deepEqual(removed, [
    'local:werewolf_user',
    'session:werewolf_active_match_v1',
    'session:werewolf_active_online_room',
    'session:werewolf_active_gm_host',
  ]);
});

test('crash screen follows the saved language', () => {
  assert.match(crashText(null).button, /Tải lại/);
  assert.match(crashText('en').button, /Reload/);
});
