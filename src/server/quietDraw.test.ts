// Owner's rule: three days and nights in a row with nobody seen to die ends the match in a draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { passGate, startPast } from './testGate.ts';
import { buildOnlineMatchRecords, type OnlineNightActionPayload } from './onlineMatchEngine.ts';
import { applyEloDeltaToAccount, type DatabaseAccountRecord } from './auth.ts';
import { checkWinCondition } from '../game/rules.ts';
import { lastDeathRound } from '../game/agrouMechanics.ts';
import { buildDawnGMAnnouncement, buildDuskGMAnnouncement } from '../game/autoGM.ts';
import { buildScroll, emptyStory } from '../game/matchStory.ts';
import type { Player, RoleId } from '../types/game.ts';

const TWO_QUIET = { vi: 'Hai ngày đêm liền chưa ai chết. Thêm một ngày đêm nữa là hòa.', en: 'Two days and nights in a row without a death. One more and the match is a draw.' };
const LAST_DAY = { vi: 'Hôm nay không ai chết thì ván hòa.', en: 'If nobody dies today, the match is a draw.' };
const IDS = ['u0', 'u1', 'u2', 'u3', 'u4', 'u5'];
const T0 = 1_700_000_000_000;

function start(code: string, roles: RoleId[]) {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0; // the Mayor is drawn at random
  for (const id of IDS) mgr.createOrJoinRoom(code, { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: 6 });
  const customRoles = Object.fromEntries(IDS.map((id, i) => [id, roles[i]]));
  assert.equal(startPast(mgr, code, 'u0', { now: T0, customRoles }).ok, true);
  return mgr;
}
const match = (mgr: RealtimeRoomManager, code: string) => mgr.getMatchState(code)!;

/** Run the clock until the match reaches `phase` (or ends). */
function until(mgr: RealtimeRoomManager, code: string, phase: string) {
  for (let i = 0; i < 60; i++) {
    const m = match(mgr, code);
    if (m.phase === phase || m.phase === 'game_over') return m;
    mgr.tickRoom(code, m.phaseEndsAt + 1);
  }
  throw new Error(`never reached ${phase}: ${match(mgr, code).phase}`);
}

/** One day's vote: everybody on `target`, or nobody votes at all. Returns once the next night (or the result) is up. */
function day(mgr: RealtimeRoomManager, code: string, target?: string) {
  until(mgr, code, 'day_voting');
  if (target) {
    const now = match(mgr, code).phaseStartedAt + 10;
    for (const p of match(mgr, code).players.filter((p) => p.isAlive)) mgr.castVote(code, p.id, p.id === target ? 'u1' : target, now);
  }
  return until(mgr, code, 'night');
}

const dusk = (mgr: RealtimeRoomManager, code: string, lang: 'vi' | 'en') => match(mgr, code).duskAnnouncementByLang![lang]!;
const dawn = (mgr: RealtimeRoomManager, code: string, lang: 'vi' | 'en') => match(mgr, code).dawnAnnouncementByLang![lang]!;
const times = (text: string, part: string) => text.split(part).length - 1;

const PLAIN: RoleId[] = ['werewolf', 'villager', 'villager', 'villager', 'villager', 'villager'];

test('three quiet days and nights: warned at dusk 2 and dawn 3, drawn at dusk 3 (vi + en)', () => {
  const mgr = start('QUIET-1', PLAIN);
  day(mgr, 'QUIET-1');
  assert.ok(!dusk(mgr, 'QUIET-1', 'vi').chatMessageText.includes(TWO_QUIET.vi), 'no warning after one');
  until(mgr, 'QUIET-1', 'day_discussion');
  assert.ok(!dawn(mgr, 'QUIET-1', 'vi').chatMessageText.includes(LAST_DAY.vi), 'no warning on dawn 2');

  day(mgr, 'QUIET-1');
  for (const lang of ['vi', 'en'] as const) {
    const ann = dusk(mgr, 'QUIET-1', lang);
    assert.deepEqual(ann.publicEvents, [TWO_QUIET[lang]]);
    assert.equal(times(ann.chatMessageText, TWO_QUIET[lang]), 1, ann.chatMessageText);
    assert.ok(ann.spokenNarration.endsWith(TWO_QUIET[lang]), ann.spokenNarration);
  }
  until(mgr, 'QUIET-1', 'day_discussion');
  for (const lang of ['vi', 'en'] as const) {
    const ann = dawn(mgr, 'QUIET-1', lang);
    assert.deepEqual(ann.publicEvents, [LAST_DAY[lang]]);
    assert.equal(times(ann.chatMessageText, LAST_DAY[lang]), 1);
    assert.ok(ann.spokenNarration.endsWith(LAST_DAY[lang]));
  }

  const over = day(mgr, 'QUIET-1');
  assert.equal(over.phase, 'game_over');
  assert.equal(over.gameOverAfter, 'dusk');
  assert.equal(over.round, 3);
  assert.equal(over.gameResult!.winner, 'draw');
  assert.equal(over.gameResult!.survivors, 6);
  assert.equal(over.gameResult!.reason, 'Hòa: ba ngày đêm liền không ai chết');
  assert.equal(mgr.getMatchViewForUser('QUIET-1', 'u1', over.phaseStartedAt + 1, 'en')!.gameResult!.reason, 'Draw: three days and nights in a row without a death');
  // no night follows, so the sheet and the voice must not send the village to sleep
  for (const [lang, night] of [['vi', /[Đđ]êm (thứ )?4/], ['en', /Night 4/]] as const) {
    const ann = dusk(mgr, 'QUIET-1', lang);
    assert.ok(!night.test(ann.chatMessageText) && !night.test(ann.spokenNarration), ann.spokenNarration);
  }
  assert.deepEqual(Object.values(over.eloDeltasByPlayer!), [0, 0, 0, 0, 0, 0]);
  assert.ok(over.eloEntries!.length === 6 && over.eloEntries!.every((e) => e.draw && !e.won && e.delta === 0));
  assert.ok(buildOnlineMatchRecords(over, 'QUIET-1', over.eloEntries!).every((r) => r.draw === true && r.won === false));
});

test('a death in round 2 pushes the draw to the dusk of day 5', () => {
  const mgr = start('QUIET-2', PLAIN);
  day(mgr, 'QUIET-2');
  day(mgr, 'QUIET-2', 'u5'); // lynched in round 2
  assert.equal(match(mgr, 'QUIET-2').players[5].isAlive, false);
  assert.ok(!dusk(mgr, 'QUIET-2', 'vi').publicEvents.includes(TWO_QUIET.vi));
  day(mgr, 'QUIET-2');
  day(mgr, 'QUIET-2');
  assert.equal(match(mgr, 'QUIET-2').phase, 'night');
  assert.deepEqual(dusk(mgr, 'QUIET-2', 'vi').publicEvents, [TWO_QUIET.vi]);
  const over = day(mgr, 'QUIET-2');
  assert.equal(over.round, 5);
  assert.equal(over.gameResult!.winner, 'draw');
});

test('every other win is looked at first', () => {
  const p = (id: string, roleId: RoleId, extra: Partial<Player> = {}): Player => ({ id, name: id, avatar: '', roleId, isAlive: true, ...extra });
  const quiet = { quietRounds: 3 };
  assert.equal(checkWinCondition([p('a', 'tanner', { isAlive: false }), p('b', 'werewolf'), p('c', 'villager'), p('d', 'villager')], 'a', quiet).winner, 'tanner');
  assert.equal(checkWinCondition([p('a', 'werewolf'), p('b', 'villager')], undefined, quiet).winner, 'werewolves');
  assert.equal(checkWinCondition([p('a', 'villager'), p('b', 'villager')], undefined, quiet).winner, 'villagers');
  const table = [p('a', 'werewolf'), p('b', 'villager'), p('c', 'villager')];
  assert.equal(checkWinCondition(table, undefined, quiet).winner, 'draw');
  assert.equal(checkWinCondition(table, undefined, { quietRounds: 2 }).isOver, false);
  assert.equal(checkWinCondition(table).isOver, false, 'callers that pass nothing (the moderator table) are unchanged');
});

/** Walk night 1 step by step, making the moves asked for when their turn comes. */
function firstNight(mgr: RealtimeRoomManager, code: string, moves: Partial<Record<string, [string, OnlineNightActionPayload]>>) {
  for (let i = 0; i < 12 && match(mgr, code).phase === 'night'; i++) {
    const m = match(mgr, code);
    const move = moves[m.nightSchedule[m.nightStepIndex]?.key];
    if (move) assert.equal(mgr.submitNightAction(code, move[0], move[1], m.phaseStartedAt + 10).ok, true, move[1].actionType);
    if (match(mgr, code).phase === 'night') mgr.tickRoom(code, match(mgr, code).phaseEndsAt + 1);
  }
}

test('a Cursed who turns leaves no death and no trace for a villager', () => {
  const roles: RoleId[] = ['werewolf', 'cursed', 'villager', 'villager', 'villager', 'villager'];
  const turned = start('QUIET-3T', roles);
  const idle = start('QUIET-3I', roles);
  firstNight(turned, 'QUIET-3T', { werewolf: ['u0', { actionType: 'wolf_bite', targetId: 'u1' }] });
  firstNight(idle, 'QUIET-3I', {});
  assert.equal(match(turned, 'QUIET-3T').players[1].roleId, 'werewolf', 'the Cursed turned');
  assert.equal(match(idle, 'QUIET-3I').players[1].roleId, 'cursed');
  // clocks, match ids and message ids differ between any two matches
  const seen = (mgr: RealtimeRoomManager, code: string) =>
    JSON.stringify(mgr.getMatchViewForUser(code, 'u4', T0)).replace(/"(matchId|phaseStartedAt|phaseEndsAt|dayStartedAt|serverNow)":[^,}]+/g, '').replace(/QUIET-3[TI]|gm_(dawn|dusk)_\d+_\d+/g, '');
  for (let round = 1; round <= 3; round++) {
    assert.equal(seen(turned, 'QUIET-3T'), seen(idle, 'QUIET-3I'), `dawn ${round}`);
    day(turned, 'QUIET-3T');
    day(idle, 'QUIET-3I');
    if (round === 3) break;
    assert.equal(seen(turned, 'QUIET-3T'), seen(idle, 'QUIET-3I'), `dusk ${round}`);
    until(turned, 'QUIET-3T', 'day_discussion');
    until(idle, 'QUIET-3I', 'day_discussion');
  }
  assert.equal(match(turned, 'QUIET-3T').gameResult?.winner, 'draw');
  assert.equal(match(idle, 'QUIET-3I').gameResult?.winner, 'draw');
});

test('a bite the guard blocks or the witch heals is no death', () => {
  const roles: RoleId[] = ['werewolf', 'villager', 'bodyguard', 'witch', 'villager', 'villager'];
  const bite: [string, OnlineNightActionPayload] = ['u0', { actionType: 'wolf_bite', targetId: 'u4' }];
  for (const [code, moves] of [
    ['QUIET-3G', { bodyguard: ['u2', { actionType: 'guard', targetId: 'u4' }], werewolf: bite }],
    ['QUIET-3W', { werewolf: bite, witch: ['u3', { actionType: 'witch_heal', targetId: 'u4' }] }],
  ] as Array<[string, Partial<Record<string, [string, OnlineNightActionPayload]>>]>) {
    const mgr = start(code, roles);
    firstNight(mgr, code, moves);
    until(mgr, code, 'day_discussion');
    assert.equal(match(mgr, code).players[4].isAlive, true, `${code}: the bitten was saved`);
    day(mgr, code);
    day(mgr, code);
    assert.equal(day(mgr, code).gameResult?.winner, 'draw', code);
  }
});

test('a room put to sleep and woken keeps the count', () => {
  const mgr = start('QUIET-4', PLAIN);
  day(mgr, 'QUIET-4');
  day(mgr, 'QUIET-4');
  const stored = JSON.parse(JSON.stringify(mgr.exportSnapshot('QUIET-4')));
  const woken = new RealtimeRoomManager();
  woken.importSnapshot(stored);
  until(woken, 'QUIET-4', 'day_discussion');
  assert.deepEqual(dawn(woken, 'QUIET-4', 'vi').publicEvents, [LAST_DAY.vi]);
  assert.equal(day(woken, 'QUIET-4').gameResult?.winner, 'draw');
});

test('a draw keeps the win streak', () => {
  const acc = { elo: 1500, matchesPlayed: 3, wins: 3, stats: { currentStreak: 3, bestStreak: 3 } } as unknown as DatabaseAccountRecord;
  applyEloDeltaToAccount(acc, { userId: 'acc_a', delta: 0, won: false, draw: true }, T0);
  assert.equal(acc.stats!.currentStreak, 3);
  assert.equal(acc.elo, 1500);
  assert.equal(acc.matchesPlayed, 4);
  applyEloDeltaToAccount(acc, { userId: 'acc_a', delta: -14, won: false }, T0);
  assert.equal(acc.stats!.currentStreak, 0);
});

test('Solo reads the count off the public deaths in its notebook', () => {
  assert.equal(lastDeathRound([]), 0);
  assert.equal(lastDeathRound([{ round: 1, tone: 'death' }, { round: 2, tone: 'death' }, { round: 3, tone: 'info' }, { round: 4, tone: 'clue' }]), 2);
  const players = PLAIN.map((roleId, i): Player => ({ id: IDS[i], name: IDS[i], avatar: '', roleId, isAlive: true }));
  const morning = (round: number, last: number, after = players) => buildDawnGMAnnouncement({ round, beforePlayers: players, afterPlayers: after, nightKilledIds: [], humanPlayerId: 'u1', lang: 'vi', lastDeathRound: last }).publicEvents;
  assert.deepEqual(morning(3, 0), [LAST_DAY.vi]);
  assert.deepEqual(morning(3, 1), []);
  // a dawn that is already won says nothing about a draw
  const wolves = players.map((p, i): Player => (i < 3 ? { ...p, roleId: 'werewolf' } : p));
  assert.deepEqual(morning(3, 0, wolves), []);
  const evening = (round: number, last: number) => buildDuskGMAnnouncement({ round, beforePlayers: players, afterPlayers: players, lynchedVictim: null, voteCounts: {}, isTie: false, humanPlayerId: 'u1', lang: 'vi', lastDeathRound: last });
  assert.deepEqual(evening(1, 0).publicEvents, []);
  assert.deepEqual(evening(2, 0).publicEvents, [TWO_QUIET.vi]);
  assert.ok(evening(3, 0).spokenNarration.endsWith('Ba ngày đêm liền không ai chết, ván đấu hòa.'));
  assert.ok(!evening(3, 0).chatMessageText.includes('Đêm 4'));
});

test('the scroll of a quiet draw does not say the village is empty', () => {
  const players = PLAIN.map((roleId, i) => ({ id: IDS[i], name: `P${i}`, avatar: '', roleId, isAlive: true }));
  for (const lang of ['vi', 'en'] as const) {
    const scroll = buildScroll(emptyStory(), players, 'draw', lang);
    const end = scroll.pages.at(-1)!;
    assert.equal(end.art.scene, 'end_quiet');
    assert.equal(end.title, lang === 'vi' ? 'HÒA: BA ĐÊM YÊN ẮNG' : 'A DRAW: THREE QUIET NIGHTS');
    assert.deepEqual(end.seats, [0, 1, 2, 3, 4, 5]);
    assert.equal(end.lines[0], lang === 'vi' ? 'Hòa: ba ngày đêm liền không ai chết.' : 'A draw: three days and nights in a row without a death.');
    assert.ok(!/không còn|không người|nobody survived|not a soul|no one left/i.test(JSON.stringify(end)), JSON.stringify(end));
  }
  const empty = buildScroll(emptyStory(), players.map((p) => ({ ...p, isAlive: false })), 'draw', 'vi').pages.at(-1)!;
  assert.equal(empty.art.scene, 'end_draw');
});

// Where the quiet draw meets the wait gates and the stand-in bot.

test('with the gates: the warning sits on the sheet that holds the gate, and the drawn dusk opens none', () => {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  for (const id of IDS) mgr.createOrJoinRoom('QUIET-G', { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: 6 });
  const customRoles = Object.fromEntries(IDS.map((id, i) => [id, PLAIN[i]]));
  assert.ok(mgr.startMatch('QUIET-G', 'u0', { now: T0, customRoles }).ok);
  const m = () => match(mgr, 'QUIET-G');
  /** Runs the clock to the next gate that waits (nobody presses), or to the result. */
  const nextGate = (kind: string) => {
    passGate(mgr, 'QUIET-G');
    for (let i = 0; i < 60 && m().gate?.kind !== kind && m().phase !== 'game_over'; i++) mgr.tickRoom('QUIET-G', m().phaseEndsAt + 1);
    assert.equal(m().gate?.kind, kind, `${m().phase}`);
  };
  nextGate('night');
  nextGate('talk');
  nextGate('night');
  assert.deepEqual(m().duskAnnouncementByLang!.vi!.publicEvents, [TWO_QUIET.vi]);
  nextGate('talk');
  assert.deepEqual(m().dawnAnnouncementByLang!.vi!.publicEvents, [LAST_DAY.vi]);
  passGate(mgr, 'QUIET-G');
  for (let i = 0; i < 60 && m().phase !== 'game_over'; i++) {
    assert.ok(!m().gate, 'no gate between the last talk and the result');
    mgr.tickRoom('QUIET-G', m().phaseEndsAt + 1);
  }
  assert.equal(m().gameResult?.winner, 'draw');
  assert.ok(!m().gate);
});

test("a stand-in Wolf's bite restarts the quiet count", () => {
  const mgr = start('QUIET-B', PLAIN);
  day(mgr, 'QUIET-B');
  day(mgr, 'QUIET-B');
  assert.equal(match(mgr, 'QUIET-B').phase, 'night');
  mgr.leaveRoom('QUIET-B', 'u0', { now: match(mgr, 'QUIET-B').phaseStartedAt + 10 });
  assert.equal(match(mgr, 'QUIET-B').standIn?.u0, 'left');
  until(mgr, 'QUIET-B', 'day_discussion');
  assert.equal(match(mgr, 'QUIET-B').players.filter((p) => !p.isAlive).length, 1, 'the bot bit');
  assert.ok(!dawn(mgr, 'QUIET-B', 'vi').publicEvents.includes(LAST_DAY.vi));
  day(mgr, 'QUIET-B');
  assert.ok(!match(mgr, 'QUIET-B').gameResult);
  assert.ok(!dusk(mgr, 'QUIET-B', 'vi').publicEvents.includes(TWO_QUIET.vi));
});

test('a quiet draw with a seat a bot covers: no points for anybody, the leaver included, and no win', () => {
  const mgr = start('QUIET-L', PLAIN);
  until(mgr, 'QUIET-L', 'day_voting');
  mgr.leaveRoom('QUIET-L', 'u5', { now: match(mgr, 'QUIET-L').phaseStartedAt + 10 });
  for (let round = 1; round <= 3; round++) {
    until(mgr, 'QUIET-L', 'day_voting');
    Object.assign(match(mgr, 'QUIET-L'), { dayBotVotesComputed: true, botVotePlan: [] }); // the bot abstains: a quiet day
    day(mgr, 'QUIET-L');
  }
  const over = match(mgr, 'QUIET-L');
  assert.equal(over.gameResult?.winner, 'draw');
  assert.deepEqual(Object.values(over.eloDeltasByPlayer!), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(over.eloEntries!.find((e) => e.userId === 'u5'), { userId: 'u5', delta: 0, won: false, draw: true });
  assert.ok(over.eloEntries!.every((e) => e.draw && !e.won));
});
