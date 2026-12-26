import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeHistory, sideResult } from './matchHistory.ts';
import { buildOnlineMatchRecords } from '../server/onlineMatchEngine.ts';
import { buildMatchHistoryEntry } from '../server/socialStore.ts';
import { appliedResultKey, authHeaders, changedFields, countOnlineResult, holdTabToken, isResultApplied, syncOutfit, tokenUserId } from './account.ts';
import { signSessionToken } from '../server/auth.ts';
import { DEFAULT_AGROU_AVATAR } from '../game/agrouMechanics.ts';
import type { GameHistoryRecord } from '../types/game.ts';
import type { MatchHistoryRecord } from '../server/socialStore.ts';

const T = Date.parse('2026-12-23T10:00:00Z');
const local = (id: string, at: number, extra: Partial<GameHistoryRecord> = {}): GameHistoryRecord => ({
  id, roomId: 'ONL-1', date: new Date(at).toISOString(), winner: 'villagers', rounds: 2, playersCount: 8, roster: [], mvp: '', ...extra,
});
const server = (id: string, createdAt: number): MatchHistoryRecord => ({
  id, ownerId: 'acc_me', roomCode: 'ONL-1', mode: 'online', biome: 'san_dinh', roleId: 'seer', faction: 'villagers',
  won: true, eloDelta: 24, rounds: 2, playerCount: 8, createdAt,
});

test('history: server and local merged by time, one row per game', () => {
  const items = mergeHistory(
    [
      local('match_onl_1_x', T + 30_000, { endedAt: T, ownerId: 'acc_me' }),
      local('match_555', T + 1_000_000), // Solo
      local('match_onl_legacy', T - 3_600_000 + 40_000), // saved before endedAt existed
      local('match_onl_9_x', T + 2_000_000, { endedAt: T + 2_000_000, ownerId: 'acc_other' }),
    ],
    [server('s1', T), server('s2', T - 3_600_000), server('s3', T - 7_200_000)],
    'acc_me'
  );
  assert.deepEqual(items.map((i) => [i.local?.id ?? '-', i.server?.id ?? '-']), [
    ['match_555', '-'],
    ['match_onl_1_x', 's1'],
    ['match_onl_legacy', 's2'],
    ['-', 's3'],
  ]);
  assert.deepEqual(mergeHistory([], [], 'acc_me'), []);
});

test('a result the server does not count changes nothing on the client either', () => {
  const user = { elo: 1620, matchesPlayed: 3, wins: 1 };
  assert.deepEqual(countOnlineResult(user, { myEloDelta: null, myWon: true }), user);
  assert.deepEqual(countOnlineResult(user, { myEloDelta: 24, myWon: true }), { elo: 1644, matchesPlayed: 4, wins: 2 });
  assert.deepEqual(countOnlineResult(user, { myEloDelta: -14, myWon: false }), { elo: 1606, matchesPlayed: 4, wins: 1 });
});

test('outfit follows the account; an empty account takes a chosen outfit once', () => {
  const chosen = { ...DEFAULT_AGROU_AVATAR, hat: 'crown' as const, mapBiome: 'forest' as const };
  assert.deepEqual(syncOutfit(chosen, undefined), { push: true });
  assert.deepEqual(syncOutfit(DEFAULT_AGROU_AVATAR, undefined), {});
  assert.deepEqual(syncOutfit(chosen, chosen), {});
  assert.deepEqual(syncOutfit(chosen, { hat: 'pirate', cloakColor: 1, titleId: 't' }).apply, {
    ...chosen, hat: 'pirate', cloakColor: 1, titleId: 't',
  });
});

test('a draw with no points at stake reads as a draw, not as a loss', () => {
  const match = { round: 2, players: [{ id: 'acc_a', roleId: 'villager' }], humanNetworks: 1, eloDeltasByPlayer: {}, gameResult: { winner: 'draw', rounds: 2 } };
  const [row] = buildOnlineMatchRecords(match as never, 'ONL-1', [{ userId: 'acc_a', delta: 0, won: false }]).map(buildMatchHistoryEntry);
  assert.deepEqual([row.draw, row.unrated, sideResult(row)], [true, true, 'draw']);
  assert.equal(sideResult({ won: false, eloDelta: 0, unrated: true }), 'lost', 'an unrated loss');
  assert.equal(sideResult({ won: false, eloDelta: 0 }), 'draw', 'a rated draw written before the flag');
  assert.equal(sideResult({ won: false, eloDelta: -14 }), 'lost');
  assert.equal(sideResult({ won: true, eloDelta: 0, unrated: true }), 'won');
});

test('a later room that draws the same code is not mistaken for a result already counted', () => {
  const first = appliedResultKey('ONL-1234', 1, 1_000, 'acc_a');
  assert.notEqual(appliedResultKey('ONL-1234', 1, 9_000, 'acc_a'), first);
  assert.equal(appliedResultKey('ONL-1234', 1, 1_000, 'acc_a'), first); // the reload of that same result
  // Result already counted by the previous build, which wrote the key without the end time.
  const old = 'werewolf_applied_ONL-1234_1_acc_a';
  assert.equal(isResultApplied((k) => (k === old ? '1' : null), 'ONL-1234', 1, 1_000, 'acc_a'), true);
  assert.equal(isResultApplied((k) => (k === first ? '1' : null), 'ONL-1234', 1, 1_000, 'acc_a'), true);
  assert.equal(isResultApplied(() => null, 'ONL-1234', 1, 1_000, 'acc_a'), false);
});

test('a token says whose it is, so a tab can tell a renewed sign-in from somebody else\'s', () => {
  const token = signSessionToken({ userId: 'acc_abc', username: 'abc' }, 's'.repeat(32));
  assert.equal(tokenUserId(token), 'acc_abc');
  assert.equal(tokenUserId('junk'), '');
});

test('saving a profile sends only what was changed, so an old name is not written back', () => {
  const opened = { displayName: 'Ten Cu', avatar: '🐺', region: 'VN' };
  assert.deepEqual(changedFields(opened, { ...opened, avatar: '🦊' }), { avatar: '🦊' });
  assert.deepEqual(changedFields(opened, { ...opened }), {});
});

test('a request carries this tab\'s own sign-in, whatever another tab has put in storage', () => {
  holdTabToken('mine.sig');
  assert.deepEqual(authHeaders(), { authorization: 'Bearer mine.sig' });
  holdTabToken(null); // a guest tab sends nobody's
  assert.deepEqual(authHeaders(), {});
});
