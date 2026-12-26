import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aiPackBites } from './soloAi';

// Solo's save and resume live inside App.tsx, which no unit test can render: these hold the wiring.
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const from = (mark: string, length: number) => {
  const at = app.indexOf(mark);
  assert.ok(at >= 0, `App.tsx lost: ${mark}`);
  return app.slice(at, at + length);
};

test('a confirmed Solo night turn is saved, and a resume moves on instead of asking again', () => {
  const confirm = from('const handleConfirmNightAction = useCallback', 6000);
  assert.match(confirm, /setNightConfirmedRound\(round\)/, 'the confirm is remembered');
  const save = from('const snap: SavedAIMatchSnapshot = {', 2500);
  assert.match(save, /nightConfirmed: \(phase === 'night' && nightConfirmedRound === round\) \|\| undefined/);
  assert.match(from('const nightKey = [', 400), /nightConfirmedRound/, 'saved at once, not three seconds later');
  const resume = from('const handleResumeSavedMatch = useCallback', 9000);
  // an older save has no such field, and keeps asking as before
  assert.match(resume, /if \(savedMatchSnapshot\.nightConfirmed\) pendingNightAdvanceRef\.current = 'resolve_night';/);
  assert.match(from('const beginNewNight = useCallback', 4000), /setNightConfirmedRound\(0\)/, 'the next night asks again');
});

test('an enraged pack still bites two when the AI names only the scripted second victim', () => {
  const scripted = { wolfTargetId: 'a', secondWolfTargetId: 'b' };
  assert.deepEqual(aiPackBites(scripted, { wolfTargetId: 'b' }, true), { wolfTargetId: 'b', secondWolfTargetId: 'a' });
  assert.deepEqual(aiPackBites(scripted, { wolfTargetId: 'c', secondWolfTargetId: 'c' }, true), { wolfTargetId: 'c', secondWolfTargetId: 'b' });
  assert.deepEqual(aiPackBites(scripted, { wolfTargetId: 'c' }, true), { wolfTargetId: 'c', secondWolfTargetId: 'b' });
  assert.deepEqual(aiPackBites({ wolfTargetId: 'a' }, { wolfTargetId: 'b', secondWolfTargetId: 'd' }, false), { wolfTargetId: 'b', secondWolfTargetId: null });
  // the three places an AI answer lands: live, at dawn, and when the night is skipped to my turn
  assert.equal(app.split('aiPackBites(').length - 1, 3);
});

test('leaving a match drops the night wait, so a resume in the same tab is not stuck behind it', () => {
  assert.match(from('const resetMatchUiState = useCallback', 1800), /nightAiWaitingRef\.current = false;/);
  assert.match(from('const waitForNightAi = ', 2400), /matchInstanceIdRef\.current !== mid\) return;[^\n]*\n\s*nightAiWaitingRef\.current = false;/, 'a late wait leaves the new match alone');
});

test('a couple the player is in is never swapped by a later Cupid answer', () => {
  // the three places a later answer lands: live, at dawn, and when the night is skipped to my turn
  assert.match(app, /u\.cupidLovers && !\(botUpdates\.cupidLovers \?\? currentActions\.cupidLovers\)\?\.includes\(me\.id\)/);
  assert.match(app, /!humanIs\('cupid'\) && !resolvedCupidLovers\?\.includes\(me\.id\)/);
  assert.match(app, /botAct\.cupidLovers && !simLovers\?\.includes\(me\.id\)\) simLovers = botAct\.cupidLovers;/);
});
