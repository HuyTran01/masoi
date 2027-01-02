import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createRealtimeAppServer } from './realtimeServer.ts';
import { CAMPFIRE_ABSTAIN_ID } from '../game/agrouMechanics.ts';
import type { RoleId } from '../types/game.ts';
import { startPast } from './testGate.ts';
import { GATE_HUSH_MS } from './onlineMatchEngine.ts';

function tickPhase(mgr: RealtimeRoomManager, code: string): number {
  const nextNow = mgr.getMatchState(code)!.phaseEndsAt + 1;
  mgr.tickRoom(code, nextNow);
  return nextNow;
}

test('Dusk with blank votes on top and two votes on people: one ballot detail, blank row included (vi + en)', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
  for (const id of ids) mgr.createOrJoinRoom('BLANK-6', { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: 6 });
  const customRoles = Object.fromEntries(ids.map((id, i) => [id, (i === 0 ? 'werewolf' : 'villager') as RoleId]));
  assert.equal(startPast(mgr, 'BLANK-6', 'u1', { now: 1_702_000_000_000, customRoles }).ok, true);
  let now = tickPhase(mgr, 'BLANK-6'); // the wolf picks nobody: all six see the day
  assert.equal(mgr.getMatchState('BLANK-6')!.phase, 'day_discussion');
  for (const id of ids) mgr.submitDayReady('BLANK-6', id, true, now + 10);
  const ballots = [CAMPFIRE_ABSTAIN_ID, CAMPFIRE_ABSTAIN_ID, CAMPFIRE_ABSTAIN_ID, CAMPFIRE_ABSTAIN_ID, 'u1', 'u2'];
  ids.forEach((id, i) => assert.equal(mgr.castVote('BLANK-6', id, ballots[i], now + 20).ok, true));
  now = tickPhase(mgr, 'BLANK-6');
  for (const [lang, start, blankRow] of [['vi', 'Không ai hơn phiếu trắng', 'Lửa Trại (Phiếu Trắng) ('], ['en', 'Nobody beat the blank votes', 'Campfire (Abstain) (']] as const) {
    const text = mgr.getMatchState('BLANK-6')!.duskAnnouncementByLang![lang]!.chatMessageText;
    assert.ok(text.includes(start), text);
    assert.equal(text.split('🗳️').length - 1, 1, text);
    assert.ok(text.includes(blankRow), text);
  }
});

test('OnlineMatchEngine enforces strict zero-leak per-viewer projections across all roles and Ghost chat', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_000_000_000;

  mgr.createOrJoinRoom('ZERO-01', { id: 'u_wolf1', name: 'Sói Một', avatar: '🐺', elo: 1600 }, { villageSize: 6 });
  mgr.createOrJoinRoom('ZERO-01', { id: 'u_wolf2', name: 'Sói Hai', avatar: '🔥', elo: 1600 });
  mgr.createOrJoinRoom('ZERO-01', { id: 'u_guard', name: 'Bảo Vệ', avatar: '🛡️', elo: 1600 });
  mgr.createOrJoinRoom('ZERO-01', { id: 'u_witch', name: 'Phù Thủy', avatar: '🧪', elo: 1600 });
  mgr.createOrJoinRoom('ZERO-01', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1600 });
  mgr.createOrJoinRoom('ZERO-01', { id: 'u_vil', name: 'Dân Làng', avatar: '🧑‍🌾', elo: 1600 });

  const started = startPast(mgr, 'ZERO-01', 'u_wolf1', {
    now: t0,
    customRoles: {
      u_wolf1: 'werewolf',
      u_wolf2: 'wolf_pup',
      u_guard: 'bodyguard',
      u_witch: 'witch',
      u_seer: 'seer',
      u_vil: 'villager',
    },
  });
  assert.equal(started.ok, true);

  // Step 0: Bodyguard turn
  const vilView = mgr.getMatchViewForUser('ZERO-01', 'u_vil', t0)!;
  const wolf1View = mgr.getMatchViewForUser('ZERO-01', 'u_wolf1', t0)!;
  const guardView = mgr.getMatchViewForUser('ZERO-01', 'u_guard', t0)!;

  assert.equal(guardView.currentNightStep?.key, 'bodyguard');
  assert.equal(guardView.isMyNightTurn, true);
  assert.equal(vilView.isMyNightTurn, false);
  assert.equal(wolf1View.isMyNightTurn, false);

  // Villager must NEVER see any other player's true role
  assert.equal(
    vilView.players.every((p) => p.roleId === 'villager'),
    true,
    'Living villager must see all other players masked as villager'
  );
  assert.equal(vilView.wolfPackPicks, null);
  assert.deepEqual(vilView.dyingWolfVictimIds, []);
  assert.equal(vilView.mySeerInspection, null);

  // Wolf 1 sees packmate Wolf 2, but NEVER sees Guard/Witch/Seer
  const wolf1Roles = Object.fromEntries(wolf1View.players.map((p) => [p.id, p.roleId]));
  assert.equal(wolf1Roles.u_wolf1, 'werewolf');
  assert.equal(wolf1Roles.u_wolf2, 'wolf_pup');
  assert.equal(wolf1Roles.u_seer, 'villager');
  assert.equal(wolf1Roles.u_witch, 'villager');
  assert.equal(wolf1Roles.u_guard, 'villager');

  // Guard protects u_seer and confirms -> advances immediately to werewolf step
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_guard', { actionType: 'guard', targetId: 'u_seer' }, t0 + 1000).ok,
    true
  );
  // Villager cannot submit night action on Guard's turn
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_vil', { actionType: 'guard', targetId: 'u_vil' }, t0 + 1100).ok,
    false
  );
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_guard', { actionType: 'confirm_done' }, t0 + 2000).ok,
    true
  );
  // 2B: confirm_done does not jump step early; deadline tick advances cleanly to werewolf step
  assert.equal(mgr.getMatchState('ZERO-01')?.nightStepIndex, 0);
  let tCur = tickPhase(mgr, 'ZERO-01');

  // Step 1: Werewolf step -> wolves see wolfPackPicks; villager & witch see null
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_wolf1', { actionType: 'wolf_bite', targetId: 'u_seer' }, tCur + 100).ok,
    true
  );
  const wolf2DuringHunt = mgr.getMatchViewForUser('ZERO-01', 'u_wolf2', tCur + 100)!;
  const vilDuringHunt = mgr.getMatchViewForUser('ZERO-01', 'u_vil', tCur + 100)!;
  assert.equal(wolf2DuringHunt.wolfPackPicks?.u_wolf1?.primary, 'u_seer');
  assert.equal(vilDuringHunt.wolfPackPicks, null);

  // Wolf 1 confirms, Wolf 2 confirms -> stays on werewolf step until timer (2B)
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_wolf1', { actionType: 'confirm_done' }, tCur + 200).ok,
    true
  );
  assert.equal(mgr.getMatchState('ZERO-01')?.nightStepIndex, 1);

  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_wolf2', { actionType: 'wolf_bite', targetId: 'u_seer' }, tCur + 300).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_wolf2', { actionType: 'confirm_done' }, tCur + 400).ok,
    true
  );
  assert.equal(mgr.getMatchState('ZERO-01')?.nightStepIndex, 1);
  tCur = tickPhase(mgr, 'ZERO-01');

  // Step 2: Witch step — because Bodyguard shielded u_seer, dyingWolfVictimIds MUST be empty (zero meta-leak!)
  const witchView = mgr.getMatchViewForUser('ZERO-01', 'u_witch', tCur + 100)!;
  assert.equal(witchView.currentNightStep?.key, 'witch');
  assert.deepEqual(witchView.dyingWolfVictimIds, []);
  // Witch cannot heal someone who isn't dying
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_witch', { actionType: 'witch_heal', targetId: 'u_seer' }, tCur + 200).ok,
    false
  );
  // Witch poisons u_vil and confirms
  mgr.getMatchState('ZERO-01')!.round = 2; // four seats: no poison on night 1
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_witch', { actionType: 'witch_poison', targetId: 'u_vil' }, tCur + 300).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_witch', { actionType: 'confirm_done' }, tCur + 400).ok,
    true
  );
  tCur = tickPhase(mgr, 'ZERO-01');

  // Step 3: Seer step -> inspects u_wolf2 (wolf_pup), gets immediate private feedback, cannot inspect a 2nd target
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_seer', { actionType: 'seer_inspect', targetId: 'u_wolf2' }, tCur + 100).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_seer', { actionType: 'seer_inspect', targetId: 'u_wolf1' }, tCur + 200).ok,
    false,
    'Seer cannot inspect twice in the same night'
  );
  const seerView = mgr.getMatchViewForUser('ZERO-01', 'u_seer', tCur + 300)!;
  const witchDuringSeer = mgr.getMatchViewForUser('ZERO-01', 'u_witch', tCur + 300)!;
  assert.equal(seerView.mySeerInspection?.playerId, 'u_wolf2');
  assert.equal(seerView.mySeerInspection?.isWerewolf, true);
  assert.equal(witchDuringSeer.mySeerInspection, null);

  // Seer confirms + step deadline -> Dawn resolves! u_vil died from Witch poison, u_seer survived from Bodyguard
  assert.equal(
    mgr.submitNightAction('ZERO-01', 'u_seer', { actionType: 'confirm_done' }, tCur + 400).ok,
    true
  );
  tCur = tickPhase(mgr, 'ZERO-01');

  const seerAtDawn = mgr.getMatchViewForUser('ZERO-01', 'u_seer', tCur)!;
  const deadVilAtDawn = mgr.getMatchViewForUser('ZERO-01', 'u_vil', tCur)!;

  assert.equal(seerAtDawn.phase, 'day_discussion');
  assert.equal(seerAtDawn.deathCinematic, null, 'Living non-wolf villager gets zero death cinematic leak');
  assert.equal(seerAtDawn.announcement?.privateNotice, null);
  assert.equal(deadVilAtDawn.deathCinematic?.causeType, 'witch_poison');
  assert.ok(deadVilAtDawn.announcement?.privateNotice?.includes('Hồn Ma'));
  // Dead Ghost unlocks all roles
  assert.equal(deadVilAtDawn.players.find((p) => p.id === 'u_wolf1')?.roleId, 'werewolf');
  assert.equal(deadVilAtDawn.players.find((p) => p.id === 'u_witch')?.roleId, 'witch');

  // Ghost chat isolation: dead player cannot post public chat, CAN post ghost chat, living players NEVER see ghost chat
  const deadPublicChat = mgr.postChat('ZERO-01', {
    id: 'c_dead_pub',
    senderId: 'u_vil',
    senderName: 'Dân Làng',
    text: 'Phù thủy giết tôi!',
    timestamp: t0 + 7000,
    isGhost: false,
  });
  assert.equal(deadPublicChat.ok, false);

  const deadGhostChat = mgr.postChat('ZERO-01', {
    id: 'c_dead_ghost',
    senderId: 'u_vil',
    senderName: '👻 Dân Làng',
    text: 'Kênh ma bí mật',
    timestamp: t0 + 7100,
    isGhost: true,
  });
  assert.equal(deadGhostChat.ok, true);

  const livingRoom = mgr.getSanitizedRoomForUser('ZERO-01', 'u_seer')!;
  const ghostRoom = mgr.getSanitizedRoomForUser('ZERO-01', 'u_vil')!;
  assert.equal(livingRoom.chatMessages.some((m) => m.id === 'c_dead_ghost'), false);
  assert.equal(ghostRoom.chatMessages.some((m) => m.id === 'c_dead_ghost'), true);
});

test('Full multi-human progression: Night (Night-Aim Hunter) -> Dawn -> Day Voting (Mayor x2 & Campfire Abstain) -> Game Over & Rematch', () => {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0; // first player (host) becomes Mayor
  const t0 = 1_700_100_000_000;

  // 5-player all-human village: Host (Mayor) = Villager, 1 Werewolf, 1 Hunter, 1 Seer, 1 Witch
  mgr.createOrJoinRoom('FULL-02', { id: 'u_host', name: 'Thị Trưởng', avatar: '👑', elo: 1600 }, { villageSize: 5 });
  mgr.createOrJoinRoom('FULL-02', { id: 'u_wolf', name: 'Sói Chúa', avatar: '🐺', elo: 1600 });
  mgr.createOrJoinRoom('FULL-02', { id: 'u_hunter', name: 'Thợ Săn', avatar: '🎯', elo: 1600 });
  mgr.createOrJoinRoom('FULL-02', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1600 });
  mgr.createOrJoinRoom('FULL-02', { id: 'u_witch', name: 'Phù Thủy', avatar: '🧪', elo: 1600 });

  const started = startPast(mgr, 'FULL-02', 'u_host', {
    now: t0,
    customRoles: {
      u_host: 'villager',
      u_wolf: 'werewolf',
      u_hunter: 'hunter',
      u_seer: 'seer',
      u_witch: 'witch',
    },
  });
  assert.equal(started.ok, true);
  assert.equal(mgr.getMatchState('FULL-02')?.mayorId, 'u_host');

  // Night 1: Hunter wakes FIRST (wakeOrder 18) and chooses "Không ghim" (null)
  assert.equal(mgr.getMatchState('FULL-02')?.nightSchedule[0]?.key, 'hunter');
  assert.equal(mgr.submitNightAction('FULL-02', 'u_hunter', { actionType: 'hunter_mark', targetId: null }, t0 + 900).ok, true);
  assert.equal(mgr.submitNightAction('FULL-02', 'u_hunter', { actionType: 'confirm_done' }, t0 + 950).ok, true);
  let tCur = tickPhase(mgr, 'FULL-02');

  // Werewolf bites u_hunter -> Witch sees dyingWolfVictimIds=['u_hunter'], skips -> Seer inspects u_wolf -> Dawn (no live Hunter shot phase!)
  assert.equal(mgr.submitNightAction('FULL-02', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_hunter' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('FULL-02', 'u_wolf', { actionType: 'confirm_done' }, tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');

  const witchView = mgr.getMatchViewForUser('FULL-02', 'u_witch', tCur + 100)!;
  assert.deepEqual(witchView.dyingWolfVictimIds, ['u_hunter']);
  assert.equal(mgr.submitNightAction('FULL-02', 'u_witch', { actionType: 'confirm_done' }, tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');

  assert.equal(mgr.submitNightAction('FULL-02', 'u_seer', { actionType: 'seer_inspect', targetId: 'u_wolf' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('FULL-02', 'u_seer', { actionType: 'confirm_done' }, tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');

  // Dawn goes straight to day_discussion: dead Hunter had "Không ghim" so nobody else dies (4 alive: host, wolf, seer, witch)
  const hunterView = mgr.getMatchViewForUser('FULL-02', 'u_hunter', tCur + 100)!;
  assert.equal(hunterView.phase, 'day_discussion');
  assert.equal(hunterView.gameResult, null);
  assert.equal(mgr.getMatchState('FULL-02')?.players.filter((p) => p.isAlive).length, 4);

  // Consensus day_ready advances discussion -> day_voting (1A)
  for (const uid of ['u_host', 'u_wolf', 'u_seer', 'u_witch']) {
    assert.equal(mgr.submitDayReady('FULL-02', uid, true, tCur + 200).ok, true);
  }
  assert.equal(mgr.getMatchState('FULL-02')?.phase, 'day_voting');

  // Day 1 Voting: Test Campfire Abstain majority prevents lynch (host Mayor=2 abstain + seer=1 abstain vs wolf=1 on seer)
  assert.equal(mgr.castVote('FULL-02', 'u_host', CAMPFIRE_ABSTAIN_ID, tCur + 300).ok, true);
  assert.equal(mgr.castVote('FULL-02', 'u_seer', CAMPFIRE_ABSTAIN_ID, tCur + 300).ok, true);
  assert.equal(mgr.castVote('FULL-02', 'u_wolf', 'u_seer', tCur + 300).ok, true);
  assert.equal(mgr.castVote('FULL-02', 'u_witch', 'u_wolf', tCur + 300).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');

  // Nobody lynched -> Night 2 begins with all 4 still alive!
  const night2State = mgr.getMatchState('FULL-02')!;
  assert.equal(night2State.phase, 'night');
  assert.equal(night2State.round, 2);
  assert.equal(night2State.players.filter((p) => p.isAlive).length, 4);
  // BUG-08 Online Parity: Dusk voteBreakdown preserves Campfire Abstain row with Mayor x2 weight (2 + 1 = 3)
  const day1AbstainRow = night2State.duskAnnouncement?.voteBreakdown?.find(
    (row) => row.playerId === CAMPFIRE_ABSTAIN_ID
  );
  assert.ok(day1AbstainRow, 'Online Dusk tie voteBreakdown must preserve __CAMPFIRE_ABSTAIN__ row');
  assert.equal(day1AbstainRow.votes, 3);
  assert.deepEqual(
    day1AbstainRow.voters?.map((v) => v.id),
    ['u_host', 'u_seer']
  );
  // M-6: Dusk chat log aligns with Mayor x2 & Campfire Abstain
  assert.ok(
    night2State.duskAnnouncement?.chatMessageText.includes('Lửa Trại (Phiếu Trắng) (3:'),
    `Expected Campfire Abstain (3) in vi Dusk chat, got: ${night2State.duskAnnouncement?.chatMessageText}`
  );
  assert.ok(
    night2State.duskAnnouncementByLang?.en?.chatMessageText.includes('Campfire (Abstain) (3:'),
    `Expected Campfire Abstain (3) in en Dusk chat, got: ${night2State.duskAnnouncementByLang?.en?.chatMessageText}`
  );

  // Night 2: dead Hunter step advances on deadline tick
  assert.equal(mgr.getMatchState('FULL-02')?.nightSchedule[0]?.key, 'hunter');
  tCur = tickPhase(mgr, 'FULL-02');

  // Wolf bites u_witch, Witch heals herself, Seer skips -> Peaceful Dawn!
  assert.equal(mgr.submitNightAction('FULL-02', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_witch' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('FULL-02', 'u_wolf', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');
  assert.equal(mgr.submitNightAction('FULL-02', 'u_witch', { actionType: 'witch_heal', targetId: 'u_witch' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('FULL-02', 'u_witch', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');
  assert.equal(mgr.submitNightAction('FULL-02', 'u_seer', { actionType: 'confirm_done' }, tCur + 100).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');

  assert.equal(mgr.getMatchState('FULL-02')?.phase, 'day_discussion');
  for (const uid of ['u_host', 'u_wolf', 'u_seer', 'u_witch']) {
    assert.equal(mgr.submitDayReady('FULL-02', uid, true, tCur + 100).ok, true);
  }

  // Day 2 Voting: Mayor x2 tie-breaker breaks 1-vs-1 headcount tie cleanly!
  // u_host (Mayor, weight 2) -> u_wolf (2); u_wolf (1) -> u_seer (1); u_witch (1) -> u_host (1); u_seer unvoted -> auto-abstain (1)
  assert.equal(mgr.castVote('FULL-02', 'u_host', 'u_wolf', tCur + 200).ok, true);
  assert.equal(mgr.castVote('FULL-02', 'u_wolf', 'u_seer', tCur + 200).ok, true);
  assert.equal(mgr.castVote('FULL-02', 'u_witch', 'u_host', tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'FULL-02');
  assert.equal(
    mgr.getMatchState('FULL-02')?.duskAnnouncement?.chatMessageText.includes('__CAMPFIRE_ABSTAIN__'),
    false,
    'Dusk announcement must never leak raw CAMPFIRE_ABSTAIN_ID token'
  );
  assert.ok(
    mgr.getMatchState('FULL-02')?.duskAnnouncement?.chatMessageText.includes('Sói Chúa (2:'),
    `M-6: Expected Mayor x2 weight (2) in Dusk chat, got: ${mgr.getMatchState('FULL-02')?.duskAnnouncement?.chatMessageText}`
  );
  assert.ok(
    mgr.getMatchState('FULL-02')?.duskAnnouncement?.chatMessageText.includes('(👑 x2)'),
    'Mayor voter must be marked x2 in the Dusk chat tally'
  );
  // BUG-08 Online Parity: Dusk voteBreakdown counts Mayor x2 consistently & preserves auto-abstain row
  const day2Breakdown = mgr.getMatchState('FULL-02')?.duskAnnouncement?.voteBreakdown || [];
  assert.equal(
    day2Breakdown.find((row) => row.playerId === 'u_wolf')?.votes,
    2,
    'Mayor x2 vote weight must be reflected in Dusk voteBreakdown'
  );
  assert.equal(
    day2Breakdown.find((row) => row.playerId === CAMPFIRE_ABSTAIN_ID)?.votes,
    1,
    'Auto-abstained player must appear in Dusk voteBreakdown abstain row'
  );

  // Last wolf lynched -> Villagers win immediately!
  const endViewHost = mgr.getMatchViewForUser('FULL-02', 'u_host', tCur)!;
  const endViewWolf = mgr.getMatchViewForUser('FULL-02', 'u_wolf', tCur)!;
  assert.equal(endViewHost.phase, 'game_over');
  assert.equal(endViewHost.gameResult?.winner, 'villagers');
  assert.ok((endViewHost.gameResult?.myEloDelta ?? 0) > 0);
  assert.ok((endViewWolf.gameResult?.myEloDelta ?? 0) < 0);

  // Rematch in the same room!
  const nonHostRestart = mgr.restartMatch('FULL-02', 'u_wolf', { now: tCur + 1000 });
  assert.equal(nonHostRestart.ok, false);
  const rematch = mgr.restartMatch('FULL-02', 'u_host', { now: tCur + 1500 });
  assert.equal(rematch.ok, true);
  const rematchView = mgr.getMatchViewForUser('FULL-02', 'u_host', tCur + 1500)!;
  assert.equal(rematchView.matchId, 2);
  assert.equal(rematchView.round, 1);
  assert.equal(rematchView.phase, 'night');
  assert.equal(rematchView.players.every((p) => p.isAlive), true);
  assert.equal(rematchView.gameResult, null);
});

test('Lazy deadline tick (tickRoom) advances phases deterministically without setInterval', () => {
  const mgr = new RealtimeRoomManager();
  let clock = 1_700_200_000_000;

  mgr.createOrJoinRoom(
    'TICK-03',
    { id: 'u_human', name: 'Dân Thường', avatar: '🧑‍🌾', elo: 1500 },
    {
      villageSize: 4,
      timerConfig: { nightActionSec: 10, dayDiscussSec: 15, dayVoteSec: 12 },
    }
  );
  mgr.fillBots('TICK-03', 'u_human');
  const botIds = mgr.getRoom('TICK-03')!.participants.filter((p) => p.isBot).map((p) => p.id);

  const started = startPast(mgr, 'TICK-03', 'u_human', {
    now: clock,
    customRoles: {
      u_human: 'villager',
      [botIds[0]]: 'werewolf',
      [botIds[1]]: 'witch',
      [botIds[2]]: 'seer',
    },
  });
  assert.equal(started.ok, true);

  // Before deadline -> no change
  assert.equal(mgr.tickRoom('TICK-03', clock + 1000).changed, false);

  // Advance step by step purely via phaseEndsAt until day_discussion (or game_over)
  let safety = 0;
  while (mgr.getMatchState('TICK-03')!.phase === 'night' && safety++ < 10) {
    clock = mgr.getMatchState('TICK-03')!.phaseEndsAt;
    const tick = mgr.tickRoom('TICK-03', clock);
    assert.equal(tick.changed, true);
  }

  const afterNight = mgr.getMatchState('TICK-03')!;
  assert.ok(afterNight.phase === 'day_discussion' || afterNight.phase === 'game_over');

  if (afterNight.phase === 'day_discussion') {
    // Advance discussion deadline -> enters day_voting with server-generated bot votes!
    clock = afterNight.phaseEndsAt;
    assert.equal(mgr.tickRoom('TICK-03', clock).changed, true);
    const votingState = mgr.getMatchState('TICK-03')!;
    assert.equal(votingState.phase, 'day_voting');
    // Bots no longer vote all at once at phase start: each has its own slot, the scripted pick lands at that moment.
    assert.equal(votingState.dayVotes.length, 0, 'no bot votes at phase start');
    assert.ok((votingState.botVotePlan?.length ?? 0) > 0, 'a staggered vote plan is made once when day_voting starts');

    // Advance voting deadline -> Dusk resolves cleanly to Night 2 or game_over
    clock = votingState.phaseEndsAt;
    assert.equal(mgr.tickRoom('TICK-03', clock).changed, true);
    const postDusk = mgr.getMatchState('TICK-03')!;
    assert.ok(
      (postDusk.phase === 'night' && postDusk.round === 2) || postDusk.phase === 'game_over'
    );
  }
});

test('Cupid/Doppelganger projection privacy, Seer Traitor stealth, and Doppelganger inheriting a Night-Aim Hunter', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_300_000_000;

  mgr.createOrJoinRoom('EDGE-04', { id: 'u_doppel', name: 'Nhân Bản', avatar: '🪞', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom('EDGE-04', { id: 'u_cupid', name: 'Cupid', avatar: '💘', elo: 1500 });
  mgr.createOrJoinRoom('EDGE-04', { id: 'u_wolf', name: 'Sói', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('EDGE-04', { id: 'u_hunter', name: 'Thợ Săn', avatar: '🎯', elo: 1500 });
  mgr.createOrJoinRoom('EDGE-04', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('EDGE-04', { id: 'u_traitor', name: 'Tay Sai', avatar: '🗡️', elo: 1500 });

  assert.equal(
    startPast(mgr, 'EDGE-04', 'u_doppel', {
      now: t0,
      customRoles: {
        u_doppel: 'doppelganger',
        u_cupid: 'cupid',
        u_wolf: 'werewolf',
        u_hunter: 'hunter',
        u_seer: 'seer',
        u_traitor: 'traitor',
      },
    }).ok,
    true
  );

  // Night 1 Step 0: Doppelganger picks u_hunter
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_doppel', { actionType: 'doppelganger_pick', targetId: 'u_hunter' }, t0 + 100).ok, true);
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_doppel', { actionType: 'confirm_done' }, t0 + 200).ok, true);
  let tCur = tickPhase(mgr, 'EDGE-04');

  // Step 1: Cupid links u_wolf & u_traitor
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_cupid', { actionType: 'cupid_link', targetId: 'u_wolf', secondTargetId: 'u_traitor' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_cupid', { actionType: 'confirm_done' }, tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'EDGE-04');

  // Step 2: Hunter wakes (Night-Aim) and holds fire; a non-Hunter cannot send hunter_mark
  assert.equal(mgr.getMatchState('EDGE-04')?.nightSchedule[2]?.key, 'hunter');
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_wolf', { actionType: 'hunter_mark', targetId: 'u_seer' }, tCur + 20).ok, false);
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_hunter', { actionType: 'hunter_mark', targetId: null }, tCur + 40).ok, true);
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_hunter', { actionType: 'confirm_done' }, tCur + 60).ok, true);
  tCur = tickPhase(mgr, 'EDGE-04');

  // Step 3: Wolf bites u_hunter
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_hunter' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_wolf', { actionType: 'confirm_done' }, tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'EDGE-04');

  // Step 4: Seer inspects Traitor -> isWerewolf=false AND roleId masked to 'villager' (zero Traitor leak!)
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_seer', { actionType: 'seer_inspect', targetId: 'u_traitor' }, tCur + 100).ok, true);
  const seerInspectView = mgr.getMatchViewForUser('EDGE-04', 'u_seer', tCur + 150)!;
  assert.equal(seerInspectView.mySeerInspection?.isWerewolf, false);
  assert.equal(seerInspectView.mySeerInspection?.roleId, 'villager');

  // Seer confirms + tick -> u_hunter dies, Doppelganger inherits Hunter (no stale mark), Dawn goes straight to day_discussion
  assert.equal(mgr.submitNightAction('EDGE-04', 'u_seer', { actionType: 'confirm_done' }, tCur + 200).ok, true);
  tCur = tickPhase(mgr, 'EDGE-04');
  const hunterWait = mgr.getMatchState('EDGE-04')!;
  assert.equal(hunterWait.phase, 'day_discussion');
  const inheritedDoppel = hunterWait.players.find((p) => p.id === 'u_doppel')!;
  assert.equal(inheritedDoppel.roleId, 'hunter');
  assert.equal(inheritedDoppel.hunterMarkId, undefined);

  // Verify loverId privacy: outsider u_seer does NOT see loverId; Cupid & lovers DO!
  const seerDuringRevenge = mgr.getMatchViewForUser('EDGE-04', 'u_seer', tCur + 100)!;
  const cupidDuringRevenge = mgr.getMatchViewForUser('EDGE-04', 'u_cupid', tCur + 100)!;
  const wolfDuringRevenge = mgr.getMatchViewForUser('EDGE-04', 'u_wolf', tCur + 100)!;
  assert.equal(seerDuringRevenge.players.some((p) => Boolean(p.loverId)), false);
  assert.equal(cupidDuringRevenge.players.find((p) => p.id === 'u_wolf')?.loverId, 'u_traitor');
  assert.equal(wolfDuringRevenge.players.find((p) => p.id === 'u_wolf')?.loverId, 'u_traitor');

});

test('Night-Aim Hunter online: mark pierces Bodyguard shield, hunterMarkId is private, hunter_mark only accepted from the Hunter on their step', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_900_000_000;
  mgr.createOrJoinRoom('HUNT-MARK', { id: 'u_host', name: 'Dân', avatar: '🧑‍🌾', elo: 1500 }, { villageSize: 5 });
  mgr.createOrJoinRoom('HUNT-MARK', { id: 'u_wolf', name: 'Sói', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('HUNT-MARK', { id: 'u_hunter', name: 'Người Chơi Ba', avatar: '🎯', elo: 1500 });
  mgr.createOrJoinRoom('HUNT-MARK', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('HUNT-MARK', { id: 'u_vil', name: 'Dân 2', avatar: '🧑‍🌾', elo: 1500 });
  assert.equal(
    startPast(mgr, 'HUNT-MARK', 'u_host', {
      now: t0,
      customRoles: {
        u_host: 'villager',
        u_wolf: 'werewolf',
        u_hunter: 'hunter',
        u_seer: 'seer',
        u_vil: 'villager',
      },
    }).ok,
    true
  );
  const match = mgr.getMatchState('HUNT-MARK')!;
  assert.equal(match.nightSchedule[0]?.key, 'hunter');

  // Only the Hunter may mark, and never themselves / a dead / unknown player
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_wolf', { actionType: 'hunter_mark', targetId: 'u_host' }, t0 + 10).ok, false);
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_hunter', { actionType: 'hunter_mark', targetId: 'u_hunter' }, t0 + 20).ok, false);
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_hunter', { actionType: 'hunter_mark', targetId: 'nobody' }, t0 + 30).ok, false);
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_hunter', { actionType: 'hunter_mark', targetId: 'u_vil' }, t0 + 40).ok, true);
  assert.equal(mgr.getMatchViewForUser('HUNT-MARK', 'u_hunter', t0 + 45)!.myNightSelection.targetId, 'u_vil');
  assert.equal(mgr.getMatchViewForUser('HUNT-MARK', 'u_host', t0 + 45)!.myNightSelection.targetId, undefined);
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_hunter', { actionType: 'confirm_done' }, t0 + 50).ok, true);
  let tCur = tickPhase(mgr, 'HUNT-MARK');

  // Werewolf bites the Hunter; Seer confirms -> Dawn
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_hunter' }, tCur + 10).ok, true);
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_wolf', { actionType: 'confirm_done' }, tCur + 20).ok, true);
  tCur = tickPhase(mgr, 'HUNT-MARK');
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_seer', { actionType: 'confirm_done' }, tCur + 20).ok, true);
  tCur = tickPhase(mgr, 'HUNT-MARK');

  const dawn = mgr.getMatchState('HUNT-MARK')!;
  assert.equal(dawn.phase, 'day_discussion');
  assert.equal(dawn.players.find((p) => p.id === 'u_hunter')?.isAlive, false);
  assert.equal(dawn.players.find((p) => p.id === 'u_vil')?.isAlive, false, 'Marked target dies with the Hunter');
  assert.equal(mgr.submitNightAction('HUNT-MARK', 'u_hunter', { actionType: 'hunter_mark', targetId: 'u_host' }, tCur + 10).ok, false);

  // Dawn announcement stays neutral: no Hunter/shot leak in public text
  const ann = mgr.getMatchViewForUser('HUNT-MARK', 'u_host', tCur + 20)!.announcement!;
  const publicText = [ann.headline, ann.gmQuote, ann.chatMessageText, ...ann.publicEvents, ...ann.victims.map((v) => v.tag || '')].join(' ');
  assert.equal(/Thợ Săn|bắn|ghim/i.test(publicText), false, publicText);
});

test('Night-Aim Hunter online: surviving Hunter mark is visible only to the Hunter and dead Ghosts', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_701_000_000_000;
  mgr.createOrJoinRoom('HUNT-PRIV', { id: 'u_host', name: 'Dân', avatar: '🧑‍🌾', elo: 1500 }, { villageSize: 5 });
  mgr.createOrJoinRoom('HUNT-PRIV', { id: 'u_wolf', name: 'Sói', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('HUNT-PRIV', { id: 'u_hunter', name: 'Thợ Săn', avatar: '🎯', elo: 1500 });
  mgr.createOrJoinRoom('HUNT-PRIV', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('HUNT-PRIV', { id: 'u_vil', name: 'Dân 2', avatar: '🧑‍🌾', elo: 1500 });
  startPast(mgr, 'HUNT-PRIV', 'u_host', {
    now: t0,
    customRoles: { u_host: 'villager', u_wolf: 'werewolf', u_hunter: 'hunter', u_seer: 'seer', u_vil: 'villager' },
  });
  assert.equal(mgr.submitNightAction('HUNT-PRIV', 'u_hunter', { actionType: 'hunter_mark', targetId: 'u_host' }, t0 + 10).ok, true);
  assert.equal(mgr.submitNightAction('HUNT-PRIV', 'u_hunter', { actionType: 'confirm_done' }, t0 + 20).ok, true);
  let tCur = tickPhase(mgr, 'HUNT-PRIV');
  // Wolf bites the Seer (not the Hunter) so the Hunter survives with the mark armed
  assert.equal(mgr.submitNightAction('HUNT-PRIV', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_seer' }, tCur + 10).ok, true);
  assert.equal(mgr.submitNightAction('HUNT-PRIV', 'u_wolf', { actionType: 'confirm_done' }, tCur + 20).ok, true);
  tCur = tickPhase(mgr, 'HUNT-PRIV');
  assert.equal(mgr.submitNightAction('HUNT-PRIV', 'u_seer', { actionType: 'confirm_done' }, tCur + 10).ok, true);
  tCur = tickPhase(mgr, 'HUNT-PRIV');

  assert.equal(mgr.getMatchState('HUNT-PRIV')!.phase, 'day_discussion');
  const markOf = (viewer: string) =>
    mgr.getMatchViewForUser('HUNT-PRIV', viewer, tCur + 10)!.players.find((p) => p.id === 'u_hunter')?.hunterMarkId;
  assert.equal(markOf('u_hunter'), 'u_host', 'Hunter sees their own mark');
  assert.equal(markOf('u_host'), undefined, 'Living villager must not see the mark');
  assert.equal(markOf('u_wolf'), undefined, 'Living wolf must not see the mark');
  assert.equal(markOf('u_seer'), 'u_host', 'Dead Seer (Ghost) sees everything');
});

test('Zero-Leak & Omniscient Ghost Night Projection: living/unknown get null, dead Ghost sees live night telemetry and skillCutscenes', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_400_000_000;

  mgr.createOrJoinRoom('GHOST-05', { id: 'u_ghost', name: 'Hồn Ma', avatar: '👻', elo: 1500 }, { villageSize: 8 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_doppel', name: 'Nhân Bản', avatar: '🪞', elo: 1500 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_cupid', name: 'Cupid', avatar: '💘', elo: 1500 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_guard', name: 'Bảo Vệ', avatar: '🛡️', elo: 1500 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_wolf', name: 'Ma Sói', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_witch', name: 'Phù Thủy', avatar: '🧪', elo: 1500 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('GHOST-05', { id: 'u_vil', name: 'Dân Làng', avatar: '🧑‍🌾', elo: 1500 });

  assert.equal(
    startPast(mgr, 'GHOST-05', 'u_ghost', {
      now: t0,
      customRoles: {
        u_ghost: 'villager',
        u_doppel: 'doppelganger',
        u_cupid: 'cupid',
        u_guard: 'bodyguard',
        u_wolf: 'werewolf',
        u_witch: 'witch',
        u_seer: 'seer',
        u_vil: 'villager',
      },
    }).ok,
    true
  );

  // Zero-leak check BEFORE any death: living Villager, Werewolf, Seer, and unknown viewer ALL get null
  for (const viewerId of ['u_ghost', 'u_vil', 'u_wolf', 'u_seer', 'u_witch', 'u_guard', 'u_unknown_stranger']) {
    const view = mgr.getMatchViewForUser('GHOST-05', viewerId, t0)!;
    assert.equal(view.ghostNightState, null, `${viewerId} must receive ghostNightState === null`);
  }

  // Mark u_ghost dead to verify full Round 1 Ghost omniscient telemetry across all waking roles
  const match = mgr.getMatchState('GHOST-05')!;
  match.players.find((p) => p.id === 'u_ghost')!.isAlive = false;

  // Step 0: Doppelganger
  let ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', t0 + 100)!;
  assert.ok(ghostView.ghostNightState);
  assert.deepEqual(ghostView.ghostNightState.wakingActorIds, ['u_doppel']);
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_doppel', { actionType: 'doppelganger_pick', targetId: 'u_vil' }, t0 + 150).ok, true);
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_doppel', { actionType: 'confirm_done' }, t0 + 200).ok, true);
  let tCur = tickPhase(mgr, 'GHOST-05');

  // Step 1: Cupid
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 50)!;
  assert.deepEqual(ghostView.ghostNightState?.wakingActorIds, ['u_cupid']);
  assert.equal(
    ghostView.ghostNightState?.skillCutscenes.some(
      (c) => c.kind === 'doppelganger' && c.primaryTargetId === 'u_vil'
    ),
    true
  );
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_cupid', { actionType: 'cupid_link', targetId: 'u_vil', secondTargetId: 'u_seer' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_cupid', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'GHOST-05');

  // Step 2: Bodyguard shields u_seer
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 50)!;
  assert.deepEqual(ghostView.ghostNightState?.wakingActorIds, ['u_guard']);
  assert.deepEqual(ghostView.ghostNightState?.liveActions.cupidLovers, ['u_vil', 'u_seer']);
  assert.equal(
    ghostView.ghostNightState?.skillCutscenes.some(
      (c) => c.kind === 'cupid' && c.primaryTargetId === 'u_vil' && c.secondaryTargetId === 'u_seer'
    ),
    true
  );
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_guard', { actionType: 'guard', targetId: 'u_seer' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_guard', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'GHOST-05');

  // Step 3: Werewolf bites u_vil
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 50)!;
  assert.deepEqual(ghostView.ghostNightState?.wakingActorIds, ['u_wolf']);
  assert.equal(
    ghostView.ghostNightState?.skillCutscenes.some(
      (c) => c.kind === 'bodyguard' && c.primaryTargetId === 'u_seer'
    ),
    true
  );
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_vil' }, tCur + 100).ok, true);

  // Live mid-step check: Ghost sees wolfPackPicks & lethal dyingWolfVictimIds; living roles STILL get null!
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 120)!;
  assert.equal(ghostView.ghostNightState?.wolfPackPicks.u_wolf?.targetId, 'u_vil');
  assert.deepEqual(ghostView.ghostNightState?.dyingWolfVictimIds, ['u_vil']);
  assert.equal(mgr.getMatchViewForUser('GHOST-05', 'u_vil', tCur + 120)!.ghostNightState, null);
  assert.equal(mgr.getMatchViewForUser('GHOST-05', 'u_wolf', tCur + 120)!.ghostNightState, null);
  assert.equal(mgr.getMatchViewForUser('GHOST-05', 'u_seer', tCur + 120)!.ghostNightState, null);
  assert.equal(mgr.getMatchViewForUser('GHOST-05', 'u_unknown_stranger', tCur + 120)!.ghostNightState, null);

  assert.equal(mgr.submitNightAction('GHOST-05', 'u_wolf', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'GHOST-05');

  // Step 4: Witch heals u_vil AND poisons u_guard
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 50)!;
  assert.deepEqual(ghostView.ghostNightState?.wakingActorIds, ['u_witch']);
  assert.equal(
    ghostView.ghostNightState?.skillCutscenes.some(
      (c) => c.kind === 'werewolf' && c.actorIds.includes('u_wolf') && c.primaryTargetId === 'u_vil'
    ),
    true
  );
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_witch', { actionType: 'witch_heal', targetId: 'u_vil' }, tCur + 100).ok, true);
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_witch', { actionType: 'witch_poison', targetId: 'u_guard' }, tCur + 130).ok, true);
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_witch', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'GHOST-05');

  // Step 5: Seer inspects u_wolf -> Ghost immediately sees seerInspectionTonight & seer cutscene BEFORE confirm_done!
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 50)!;
  assert.deepEqual(ghostView.ghostNightState?.wakingActorIds, ['u_seer']);
  assert.equal(
    ghostView.ghostNightState?.skillCutscenes.some(
      (c) => c.kind === 'witch_heal' && c.primaryTargetId === 'u_vil'
    ),
    true
  );
  assert.equal(
    ghostView.ghostNightState?.skillCutscenes.some(
      (c) => c.kind === 'witch_poison' && c.primaryTargetId === 'u_guard'
    ),
    true
  );
  assert.equal(ghostView.ghostNightState?.seerInspectionTonight, null);

  assert.equal(mgr.submitNightAction('GHOST-05', 'u_seer', { actionType: 'seer_inspect', targetId: 'u_wolf' }, tCur + 100).ok, true);
  ghostView = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur + 120)!;
  assert.deepEqual(ghostView.ghostNightState?.seerInspectionTonight, {
    seerId: 'u_seer',
    targetId: 'u_wolf',
    roleId: 'werewolf',
    isWerewolf: true,
  });
  const seerCutscene = ghostView.ghostNightState?.skillCutscenes.find((c) => c.kind === 'seer');
  assert.ok(seerCutscene);
  assert.equal(seerCutscene.primaryTargetId, 'u_wolf');
  assert.equal(seerCutscene.seerIsWolf, true);
  // Living Seer still never receives ghostNightState
  assert.equal(mgr.getMatchViewForUser('GHOST-05', 'u_seer', tCur + 120)!.ghostNightState, null);

  // Seer confirms + tick -> Dawn (day_discussion): ghostNightState becomes null during daytime, and Night 2 clears skillCutscenes!
  assert.equal(mgr.submitNightAction('GHOST-05', 'u_seer', { actionType: 'confirm_done' }, tCur + 150).ok, true);
  tCur = tickPhase(mgr, 'GHOST-05');
  const dawnGhost = mgr.getMatchViewForUser('GHOST-05', 'u_ghost', tCur)!;
  const newlyDeadGuard = mgr.getMatchViewForUser('GHOST-05', 'u_guard', tCur)!;
  assert.equal(dawnGhost.phase, 'day_discussion');
  assert.equal(dawnGhost.ghostNightState, null);
  assert.equal(newlyDeadGuard.players.find((p) => p.id === 'u_guard')?.isAlive, false);
  assert.equal(newlyDeadGuard.ghostNightState, null);

  // Advance Day 1 (discussion -> voting -> Night 2 with no lynch) via deadline ticks
  tCur = tickPhase(mgr, 'GHOST-05');
  tCur = tickPhase(mgr, 'GHOST-05');
  const night2GuardGhost = mgr.getMatchViewForUser('GHOST-05', 'u_guard', tCur)!;
  assert.equal(night2GuardGhost.phase, 'night');
  assert.equal(night2GuardGhost.round, 2);
  assert.ok(night2GuardGhost.ghostNightState, 'Naturally killed player receives ghostNightState on Night 2');
  assert.deepEqual(
    night2GuardGhost.ghostNightState.skillCutscenes,
    [],
    'nightSkillEvents must be cleared at the start of every new Night'
  );
});

test('Save-Preservation Invariant: werewolf skillCutscene NEVER overrides Bodyguard shield or Witch heal at Dawn', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_500_000_000;

  // Case A: Bodyguard shields u_vil, then Werewolf bites u_vil & confirms -> u_vil wakes up ALIVE with no deathCinematic
  mgr.createOrJoinRoom('SAVE-BG', { id: 'u_guard', name: 'Bảo Vệ', avatar: '🛡️', elo: 1500 }, { villageSize: 5 });
  mgr.createOrJoinRoom('SAVE-BG', { id: 'u_wolf', name: 'Sói', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('SAVE-BG', { id: 'u_witch', name: 'Phù Thủy', avatar: '🧪', elo: 1500 });
  mgr.createOrJoinRoom('SAVE-BG', { id: 'u_vil', name: 'Dân Làng', avatar: '🧑‍🌾', elo: 1500 });
  mgr.createOrJoinRoom('SAVE-BG', { id: 'u_ghost', name: 'Hồn Ma', avatar: '👻', elo: 1500 });

  assert.equal(
    startPast(mgr, 'SAVE-BG', 'u_guard', {
      now: t0,
      customRoles: {
        u_guard: 'bodyguard',
        u_wolf: 'werewolf',
        u_witch: 'witch',
        u_vil: 'villager',
        u_ghost: 'villager',
      },
    }).ok,
    true
  );
  mgr.getMatchState('SAVE-BG')!.players.find((p) => p.id === 'u_ghost')!.isAlive = false;

  assert.equal(mgr.submitNightAction('SAVE-BG', 'u_guard', { actionType: 'guard', targetId: 'u_vil' }, t0 + 100).ok, true);
  assert.equal(mgr.submitNightAction('SAVE-BG', 'u_guard', { actionType: 'confirm_done' }, t0 + 200).ok, true);
  let tBg = tickPhase(mgr, 'SAVE-BG');
  assert.equal(mgr.submitNightAction('SAVE-BG', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_vil' }, tBg + 100).ok, true);
  assert.equal(mgr.submitNightAction('SAVE-BG', 'u_wolf', { actionType: 'confirm_done' }, tBg + 200).ok, true);
  tBg = tickPhase(mgr, 'SAVE-BG');

  // During Witch step, Ghost sees BOTH bodyguard & werewolf cutscenes AND dyingWolfVictimIds is empty (blocked!)
  const ghostMidBg = mgr.getMatchViewForUser('SAVE-BG', 'u_ghost', tBg + 50)!;
  assert.equal(
    ghostMidBg.ghostNightState?.skillCutscenes.some((c) => c.kind === 'werewolf' && c.primaryTargetId === 'u_vil'),
    true
  );
  assert.deepEqual(ghostMidBg.ghostNightState?.dyingWolfVictimIds, []);

  // Witch does nothing and confirms + tick -> Dawn!
  assert.equal(mgr.submitNightAction('SAVE-BG', 'u_witch', { actionType: 'confirm_done' }, tBg + 100).ok, true);
  tBg = tickPhase(mgr, 'SAVE-BG');
  const vilAfterBg = mgr.getMatchViewForUser('SAVE-BG', 'u_vil', tBg)!;
  assert.equal(vilAfterBg.phase, 'day_discussion');
  assert.equal(vilAfterBg.players.find((p) => p.id === 'u_vil')?.isAlive, true);
  assert.equal(vilAfterBg.deathCinematic, null);

  // Case B: Werewolf bites u_vil & confirms (recording werewolf cutscene), then Witch heals u_vil -> u_vil wakes up ALIVE!
  mgr.createOrJoinRoom('SAVE-WT', { id: 'u_wolf', name: 'Sói', avatar: '🐺', elo: 1500 }, { villageSize: 5 });
  mgr.createOrJoinRoom('SAVE-WT', { id: 'u_witch', name: 'Phù Thủy', avatar: '🧪', elo: 1500 });
  mgr.createOrJoinRoom('SAVE-WT', { id: 'u_seer', name: 'Tiên Tri', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('SAVE-WT', { id: 'u_vil', name: 'Dân Làng', avatar: '🧑‍🌾', elo: 1500 });
  mgr.createOrJoinRoom('SAVE-WT', { id: 'u_ghost', name: 'Hồn Ma', avatar: '👻', elo: 1500 });

  assert.equal(
    startPast(mgr, 'SAVE-WT', 'u_wolf', {
      now: t0,
      customRoles: {
        u_wolf: 'werewolf',
        u_witch: 'witch',
        u_seer: 'seer',
        u_vil: 'villager',
        u_ghost: 'villager',
      },
    }).ok,
    true
  );
  mgr.getMatchState('SAVE-WT')!.players.find((p) => p.id === 'u_ghost')!.isAlive = false;

  assert.equal(mgr.submitNightAction('SAVE-WT', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_vil' }, t0 + 100).ok, true);
  assert.equal(mgr.submitNightAction('SAVE-WT', 'u_wolf', { actionType: 'confirm_done' }, t0 + 200).ok, true);
  let tWt = tickPhase(mgr, 'SAVE-WT');

  // Werewolf cutscene is recorded AND dyingWolfVictimIds shows u_vil before Witch heals
  const ghostBeforeHeal = mgr.getMatchViewForUser('SAVE-WT', 'u_ghost', tWt + 50)!;
  assert.equal(
    ghostBeforeHeal.ghostNightState?.skillCutscenes.some((c) => c.kind === 'werewolf' && c.primaryTargetId === 'u_vil'),
    true
  );
  assert.deepEqual(ghostBeforeHeal.ghostNightState?.dyingWolfVictimIds, ['u_vil']);

  // Witch heals u_vil and confirms; Seer confirms -> Dawn via ticks!
  assert.equal(mgr.submitNightAction('SAVE-WT', 'u_witch', { actionType: 'witch_heal', targetId: 'u_vil' }, tWt + 100).ok, true);
  assert.equal(mgr.submitNightAction('SAVE-WT', 'u_witch', { actionType: 'confirm_done' }, tWt + 150).ok, true);
  tWt = tickPhase(mgr, 'SAVE-WT');
  assert.equal(mgr.submitNightAction('SAVE-WT', 'u_seer', { actionType: 'confirm_done' }, tWt + 100).ok, true);
  tWt = tickPhase(mgr, 'SAVE-WT');

  const vilAfterHeal = mgr.getMatchViewForUser('SAVE-WT', 'u_vil', tWt)!;
  assert.equal(vilAfterHeal.phase, 'day_discussion');
  assert.equal(vilAfterHeal.players.find((p) => p.id === 'u_vil')?.isAlive, true);
  assert.equal(vilAfterHeal.deathCinematic, null);
});

test('Bot night steps emit deduplicated skillCutscenes and pending Hunter cannot peek ghostNightState before shooting', () => {
  const mgr = new RealtimeRoomManager();
  let clock = 1_700_600_000_000;

  mgr.createOrJoinRoom('BOT-GHOST', { id: 'u_ghost', name: 'Hồn Ma', avatar: '👻', elo: 1500 }, { villageSize: 5 });
  mgr.createOrJoinRoom('BOT-GHOST', { id: 'u_hunter', name: 'Thợ Săn', avatar: '🎯', elo: 1500 });
  mgr.fillBots('BOT-GHOST', 'u_ghost');
  const bots = mgr.getRoom('BOT-GHOST')!.participants.filter((p) => p.isBot).map((p) => p.id);

  assert.equal(
    startPast(mgr, 'BOT-GHOST', 'u_ghost', {
      now: clock,
      customRoles: {
        u_ghost: 'villager',
        u_hunter: 'hunter',
        [bots[0]]: 'werewolf',
        [bots[1]]: 'bodyguard',
        [bots[2]]: 'seer',
      },
    }).ok,
    true
  );

  // Mark u_ghost dead to inspect live bot night cutscenes
  const match = mgr.getMatchState('BOT-GHOST')!;
  match.players.find((p) => p.id === 'u_ghost')!.isAlive = false;

  // Step 0 is bot Bodyguard: bot immediately picked & emitted bodyguard cutscene
  const ghostStep0 = mgr.getMatchViewForUser('BOT-GHOST', 'u_ghost', clock)!;
  assert.equal(ghostStep0.currentNightStep?.key, 'bodyguard');
  assert.equal(
    ghostStep0.ghostNightState?.skillCutscenes.filter((c) => c.kind === 'bodyguard').length,
    1
  );

  // Advance step 0 deadline -> step 1 (human Hunter wakes): Ghost spectates the Hunter's live aim
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('BOT-GHOST', clock).changed, true);
  const ghostHunterStep = mgr.getMatchViewForUser('BOT-GHOST', 'u_ghost', clock)!;
  assert.equal(ghostHunterStep.currentNightStep?.key, 'hunter');
  assert.deepEqual(ghostHunterStep.ghostNightState?.wakingActorIds, ['u_hunter']);
  // A living Hunter is NOT a ghost: no omniscient telemetry for them
  assert.equal(mgr.getMatchViewForUser('BOT-GHOST', 'u_hunter', clock)!.ghostNightState, null);

  // Hunter marks the bot Seer (who the Bodyguard shields tonight) -> Ghost sees the live mark
  assert.equal(mgr.submitNightAction('BOT-GHOST', 'u_hunter', { actionType: 'hunter_mark', targetId: bots[2] }, clock + 50).ok, true);
  assert.equal(
    mgr.getMatchViewForUser('BOT-GHOST', 'u_ghost', clock + 60)!.ghostNightState?.liveActions.hunterTargetId,
    bots[2]
  );

  // Hunter step deadline -> step 2 (bot Werewolf); hunter_shot cutscene recorded once, bodyguard cutscene not duplicated
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('BOT-GHOST', clock).changed, true);
  const ghostStep2 = mgr.getMatchViewForUser('BOT-GHOST', 'u_ghost', clock)!;
  assert.equal(ghostStep2.currentNightStep?.key, 'werewolf');
  assert.equal(
    ghostStep2.ghostNightState?.skillCutscenes.filter((c) => c.kind === 'bodyguard').length,
    1,
    'Dedupe ID must prevent duplicate cutscenes when bot step finishes'
  );
  assert.equal(
    ghostStep2.ghostNightState?.skillCutscenes.filter(
      (c) => c.kind === 'hunter_shot' && c.actorIds.includes('u_hunter') && c.primaryTargetId === bots[2]
    ).length,
    1
  );
  assert.equal(
    ghostStep2.ghostNightState?.skillCutscenes.filter((c) => c.kind === 'werewolf').length,
    1
  );

  // Force wolf target onto u_hunter and shield the marked Seer: bullet must pierce the shield at Dawn
  match.nightActions.guardTargetId = bots[2];
  match.nightActions.wolfTargetId = 'u_hunter';
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('BOT-GHOST', clock).changed, true); // -> seer
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('BOT-GHOST', clock).changed, true); // -> Dawn (no live Hunter shot phase)

  assert.notEqual(match.phase, 'night');
  assert.equal(match.players.find((p) => p.id === 'u_hunter')?.isAlive, false);
  assert.equal(match.players.find((p) => p.id === bots[2])?.isAlive, false, 'Shielded mark still dies to the Hunter bullet');
});

test('U-2 & 2B: Host unilateral advancePhase is rejected in ALL phases and confirm_done locks action without jumping early', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_800_000_000;
  mgr.createOrJoinRoom('HOST-WOLF', { id: 'u_host', name: 'Host Sói', avatar: '🐺', elo: 1600 }, { villageSize: 4 });
  mgr.fillBots('HOST-WOLF', 'u_host');
  const bots = mgr.getRoom('HOST-WOLF')!.participants.filter((p) => p.isBot).map((p) => p.id);

  const started = startPast(mgr, 'HOST-WOLF', 'u_host', {
    now: t0,
    customRoles: {
      u_host: 'werewolf',
      [bots[0]]: 'witch',
      [bots[1]]: 'seer',
      [bots[2]]: 'villager',
    },
  });
  assert.equal(started.ok, true);
  const match = mgr.getMatchState('HOST-WOLF')!;
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'werewolf');

  // U-2: Host advancePhase rejected during night
  assert.equal(mgr.advancePhase('HOST-WOLF', 'u_host', t0 + 100, match.nightStepIndex).ok, false);
  assert.equal(match.nightStepIndex, 0);

  // 2B: confirm_done locks player's step WITHOUT jumping to step 1 early; duplicate confirm_done is idempotent, changing pick is rejected
  assert.equal(
    mgr.submitNightAction('HOST-WOLF', 'u_host', { actionType: 'wolf_bite', targetId: bots[2] }, t0 + 150).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('HOST-WOLF', 'u_host', { actionType: 'confirm_done' }, t0 + 200).ok,
    true
  );
  assert.equal(match.nightStepIndex, 0, '2B: confirm_done must keep uniform timer without early jump');
  assert.equal(
    mgr.submitNightAction('HOST-WOLF', 'u_host', { actionType: 'confirm_done' }, t0 + 210).ok,
    true,
    '2B: duplicate confirm_done is idempotent'
  );
  assert.equal(
    mgr.submitNightAction('HOST-WOLF', 'u_host', { actionType: 'wolf_bite', targetId: bots[1] }, t0 + 220).ok,
    false,
    '2B: actions after confirm_done are locked'
  );

  // Tick advances step 0 -> step 1 -> step 2 -> Dawn; Host advancePhase STILL rejected on bot steps, day_discussion, and day_voting
  let tCur = tickPhase(mgr, 'HOST-WOLF');
  assert.equal(match.nightStepIndex, 1);
  assert.equal(mgr.advancePhase('HOST-WOLF', 'u_host', tCur + 10, 1).ok, false);
  tCur = tickPhase(mgr, 'HOST-WOLF');
  tCur = tickPhase(mgr, 'HOST-WOLF');
  if (match.phase === 'day_discussion') {
    assert.equal(mgr.advancePhase('HOST-WOLF', 'u_host', tCur + 10).ok, false);
    assert.equal(mgr.submitDayReady('HOST-WOLF', 'u_host', true, tCur + 20).ok, true);
    assert.equal(match.phase, 'day_voting');
    assert.equal(mgr.advancePhase('HOST-WOLF', 'u_host', tCur + 30).ok, false);
  }
});

test('[Wave 0 Online] Hunter timeout at 0s sets hunterTargetId=null (no shot on night death), day lynch never fires, and night steps have uniform duration', () => {
  const mgr = new RealtimeRoomManager();
  let clock = 1_700_900_000_000;
  mgr.rng = () => 0; // Mayor = u_host
  mgr.createOrJoinRoom(
    'WAVE0-ONL',
    { id: 'u_host', name: 'Host', avatar: '🧑‍🌾', elo: 1500 },
    { villageSize: 5, timerConfig: { nightActionSec: 17, dayDiscussSec: 45, dayVoteSec: 25 } }
  );
  mgr.createOrJoinRoom('WAVE0-ONL', { id: 'u_hunter', name: 'Thợ Săn', avatar: '🎯', elo: 1500 });
  mgr.createOrJoinRoom('WAVE0-ONL', { id: 'u_wolf', name: 'Sói', avatar: '🐺', elo: 1500 });
  mgr.fillBots('WAVE0-ONL', 'u_host');
  const bots = mgr.getRoom('WAVE0-ONL')!.participants.filter((p) => p.isBot).map((p) => p.id);

  assert.equal(
    startPast(mgr, 'WAVE0-ONL', 'u_host', {
      now: clock,
      customRoles: {
        u_host: 'villager',
        u_hunter: 'hunter',
        u_wolf: 'werewolf',
        [bots[0]]: 'bodyguard',
        [bots[1]]: 'seer',
      },
    }).ok,
    true
  );

  const match = mgr.getMatchState('WAVE0-ONL')!;
  // Give Hunter a stale prior mark to prove 0s timeout clears it via hunterTargetId = null
  match.players.find((p) => p.id === 'u_hunter')!.hunterMarkId = 'u_host';

  // Step 0: bot Bodyguard -> the same length as any other step (the role cards were read behind the start gate)
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'bodyguard');
  assert.equal(match.phaseEndsAt - match.phaseStartedAt, 17_000, 'Night 1 step 0 gets no extra time');

  // Step 1: human Hunter -> duration must equal 17s; let it time out without sending hunter_mark
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('WAVE0-ONL', clock).changed, true);
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'hunter');
  assert.equal(match.phaseEndsAt - match.phaseStartedAt, 17_000, 'Human step must use uniform nightActionSec');

  // Timeout on Hunter step -> hunterTargetId MUST be explicitly set to null
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('WAVE0-ONL', clock).changed, true);
  assert.equal(match.nightActions.hunterTargetId, null, 'Timed-out human Hunter must resolve to explicit null (No Mark)');

  // Step 2: human Werewolf -> includes +15s fixed wolf pack-discussion bonus
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'werewolf');
  assert.equal(match.phaseEndsAt - match.phaseStartedAt, 17_000 + 15_000);
  // Make sure bot Bodyguard did not self-shield so it dies cleanly on Night 1
  match.nightActions.guardTargetId = bots[1];
  assert.equal(
    mgr.submitNightAction('WAVE0-ONL', 'u_wolf', { actionType: 'wolf_bite', targetId: bots[0] }, clock + 50).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('WAVE0-ONL', 'u_wolf', { actionType: 'confirm_done' }, clock + 100).ok,
    true
  );
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('WAVE0-ONL', clock).changed, true);

  // Step 3: bot Seer -> uniform 17s
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'seer');
  assert.equal(match.phaseEndsAt - match.phaseStartedAt, 17_000);

  // Advance to Dawn -> u_hunter's prior mark was cleared by timeout (undefined)
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('WAVE0-ONL', clock).changed, true);
  assert.equal(match.phase, 'day_discussion');
  assert.equal(match.players.find((p) => p.id === 'u_hunter')?.hunterMarkId, undefined);
  assert.equal(match.players.find((p) => p.id === bots[0])?.isAlive, false);

  // Set a mark on u_hunter and lynch u_hunter during Day 1 -> marked target MUST survive!
  match.players.find((p) => p.id === 'u_hunter')!.hunterMarkId = 'u_wolf';
  clock += 100;
  for (const uid of ['u_host', 'u_hunter', 'u_wolf']) {
    assert.equal(mgr.submitDayReady('WAVE0-ONL', uid, true, clock).ok, true);
  }
  assert.equal(match.phase, 'day_voting');
  assert.equal(mgr.castVote('WAVE0-ONL', 'u_host', 'u_hunter', clock + 20).ok, true);
  assert.equal(mgr.castVote('WAVE0-ONL', 'u_wolf', 'u_hunter', clock + 20).ok, true);
  assert.equal(mgr.castVote('WAVE0-ONL', 'u_hunter', 'u_wolf', clock + 20).ok, true);
  clock = tickPhase(mgr, 'WAVE0-ONL'); // -> Dusk -> Night 2

  assert.equal(match.players.find((p) => p.id === 'u_hunter')?.isAlive, false);
  assert.equal(match.players.find((p) => p.id === 'u_wolf')?.isAlive, true, 'Lynching Hunter online must NOT shoot marked target');
  assert.equal(match.players.find((p) => p.id === 'u_hunter')?.hunterMarkId, undefined);

  // Night 2 step 0 is dead Bodyguard (gets +8s dusk announcement grace = 25s);
  // Night 2 step 1 is dead Hunter (17s) and step 2 is Werewolf (+15s fixed pack bonus = 32s).
  assert.equal(match.phase, 'night');
  assert.equal(match.round, 2);
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'bodyguard');
  assert.equal(match.nightSchedule[match.nightStepIndex]?.hasLivingActor, false);

  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('WAVE0-ONL', clock).changed, true);
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'hunter');
  assert.equal(match.nightSchedule[match.nightStepIndex]?.hasLivingActor, false);
  const deadStepMs = match.phaseEndsAt - match.phaseStartedAt;
  assert.equal(deadStepMs, 17_000, 'Dead-actor night step must have identical duration to living-actor steps');

  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('WAVE0-ONL', clock).changed, true);
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'werewolf');
  assert.equal(match.nightSchedule[match.nightStepIndex]?.hasLivingActor, true);
  // Werewolf step always includes +15s pack bonus regardless of actors
  assert.equal(match.phaseEndsAt - match.phaseStartedAt, 17_000 + 15_000, 'Werewolf step includes fixed +15s pack bonus');
});

test('[Wave 1 + Wave 4] Online per-viewer vi/en announcements & death cinematics + extra 5000ms Dawn grace on deaths', () => {
  const mgr = new RealtimeRoomManager();
  let clock = 1_701_200_000_000;

  // Room with one Vietnamese viewer (u_vi) and one English viewer (u_en)
  mgr.createOrJoinRoom(
    'LANG-ROOM',
    { id: 'u_vi', name: 'Minh', avatar: '🐺', elo: 1500 },
    { villageSize: 5, timerConfig: { nightActionSec: 15, dayDiscussSec: 40, dayVoteSec: 20 }, lang: 'vi' }
  );
  mgr.createOrJoinRoom(
    'LANG-ROOM',
    { id: 'u_en', name: 'Alex', avatar: '🧑‍🌾', elo: 1500 },
    { lang: 'en' }
  );
  mgr.createOrJoinRoom('LANG-ROOM', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1500 }, { lang: 'vi' });
  mgr.fillBots('LANG-ROOM', 'u_vi');
  const bots = mgr.getRoom('LANG-ROOM')!.participants.filter((p) => p.isBot).map((p) => p.id);

  assert.equal(
    startPast(mgr, 'LANG-ROOM', 'u_vi', {
      now: clock,
      customRoles: {
        u_vi: 'villager',
        u_en: 'villager',
        u_wolf: 'werewolf',
        [bots[0]]: 'seer',
        [bots[1]]: 'villager',
      },
    }).ok,
    true
  );

  const match = mgr.getMatchState('LANG-ROOM')!;
  // Step 0: Werewolf bites u_en (English viewer) so u_en gets a night death cinematic
  assert.equal(match.nightSchedule[0]?.key, 'werewolf');
  assert.equal(mgr.submitNightAction('LANG-ROOM', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_en' }, clock + 50).ok, true);
  assert.equal(mgr.submitNightAction('LANG-ROOM', 'u_wolf', { actionType: 'confirm_done' }, clock + 100).ok, true);
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('LANG-ROOM', clock).changed, true);

  // Step 1: bot Seer -> tick to Dawn
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('LANG-ROOM', clock).changed, true);
  assert.equal(match.phase, 'day_discussion');

  // The 40s of discussion start when the talk gate opens (after its hush): no extra time for the news.
  assert.equal(match.phaseEndsAt - clock, GATE_HUSH_MS + 40_000);

  // Wave 1 Per-viewer language: u_vi receives Vietnamese Dawn announcement, u_en receives English Dawn announcement & English death cinematic
  const viView = mgr.getMatchViewForUser('LANG-ROOM', 'u_vi', clock + 10)!;
  const enView = mgr.getMatchViewForUser('LANG-ROOM', 'u_en', clock + 10)!;
  assert.ok(viView.announcement);
  assert.ok(enView.announcement);
  assert.match(viView.announcement.headline, /Đêm qua|thiệt mạng|Bình minh/i);
  assert.match(enView.announcement.headline, /Last night|killed|eliminated|Dawn|fell/i);
  assert.notEqual(viView.announcement.headline, enView.announcement.headline);
  assert.ok(enView.deathCinematic, 'Killed viewer receives death cinematic');
  assert.match(enView.deathCinematic.reasonText, /wolf|werewolf|devoured|eliminated|mauled|night|bitten/i);

  // Switching u_en to 'vi' dynamically refreshes view in Vietnamese
  mgr.setParticipantLang('LANG-ROOM', 'u_en', 'vi');
  const switchedView = mgr.getMatchViewForUser('LANG-ROOM', 'u_en', clock + 20)!;
  assert.match(switchedView.announcement!.headline, /Đêm qua|thiệt mạng|Bình minh/i);
  assert.match(switchedView.deathCinematic!.reasonText, /Sói|cắn|đêm|hạ sát|gục/i);
  // Switch back to 'en' before voting Dusk check
  mgr.setParticipantLang('LANG-ROOM', 'u_en', 'en');

  // Advance to voting & tie/skip (no lynch) -> Dusk announcement localized per viewer
  clock = tickPhase(mgr, 'LANG-ROOM');
  assert.equal(match.phase, 'day_voting');
  // Isolate bot votes so Day 1 deterministically ends in no-lynch Dusk -> Night
  match.dayBotVotesComputed = true;
  match.botVotePlan = [];
  clock = tickPhase(mgr, 'LANG-ROOM');
  assert.equal(match.phase, 'night');
  const viDusk = mgr.getMatchViewForUser('LANG-ROOM', 'u_vi', clock + 10)!.announcement!;
  const enDusk = mgr.getMatchViewForUser('LANG-ROOM', 'u_en', clock + 10)!.announcement!;
  assert.match(viDusk.headline, /Hoàng hôn|không treo|bình yên|Không ai|Hòa phiếu/i);
  assert.match(enDusk.headline, /Dusk|No Execution|Spared|Tie|Nobody|No one/i);
  assert.notEqual(viDusk.headline, enDusk.headline);
});

test('[Wave 4] Peaceful Dawn without deaths does NOT add extra +5000ms death cinematic grace', () => {
  const mgr = new RealtimeRoomManager();
  let clock = 1_701_300_000_000;
  mgr.createOrJoinRoom(
    'PEACE-DAWN',
    { id: 'u_host', name: 'Host', avatar: '🛡️', elo: 1500 },
    { villageSize: 5, timerConfig: { nightActionSec: 15, dayDiscussSec: 40, dayVoteSec: 20 } }
  );
  mgr.createOrJoinRoom('PEACE-DAWN', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1500 });
  mgr.fillBots('PEACE-DAWN', 'u_host');
  const bots = mgr.getRoom('PEACE-DAWN')!.participants.filter((p) => p.isBot).map((p) => p.id);

  assert.equal(
    startPast(mgr, 'PEACE-DAWN', 'u_host', {
      now: clock,
      customRoles: {
        u_host: 'bodyguard',
        u_wolf: 'werewolf',
        [bots[0]]: 'seer',
        [bots[1]]: 'villager',
        [bots[2]]: 'villager',
      },
    }).ok,
    true
  );
  const match = mgr.getMatchState('PEACE-DAWN')!;
  // Bodyguard shields bots[1], Wolf bites bots[1] -> peaceful Dawn!
  assert.equal(mgr.submitNightAction('PEACE-DAWN', 'u_host', { actionType: 'guard', targetId: bots[1] }, clock + 10).ok, true);
  assert.equal(mgr.submitNightAction('PEACE-DAWN', 'u_host', { actionType: 'confirm_done' }, clock + 20).ok, true);
  clock = tickPhase(mgr, 'PEACE-DAWN');
  assert.equal(mgr.submitNightAction('PEACE-DAWN', 'u_wolf', { actionType: 'wolf_bite', targetId: bots[1] }, clock + 30).ok, true);
  assert.equal(mgr.submitNightAction('PEACE-DAWN', 'u_wolf', { actionType: 'confirm_done' }, clock + 40).ok, true);
  clock = tickPhase(mgr, 'PEACE-DAWN');
  clock = match.phaseEndsAt;
  assert.equal(mgr.tickRoom('PEACE-DAWN', clock).changed, true);

  assert.equal(match.phase, 'day_discussion');
  assert.equal(match.phaseEndsAt - clock, GATE_HUSH_MS + 40_000, 'discussion gets its own time, no extra');
});

async function connectTestWs(wsUrl: string): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  send: (payload: Record<string, unknown>) => void;
  waitFor: (predicate: (m: Record<string, unknown>) => boolean, timeoutMs?: number) => Promise<Record<string, unknown>>;
}> {
  const ws = new WebSocket(wsUrl);
  const messages: Array<Record<string, unknown>> = [];
  const waiters: Array<{
    predicate: (m: Record<string, unknown>) => boolean;
    resolve: (m: Record<string, unknown>) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].predicate(parsed)) {
        const w = waiters.splice(i, 1)[0];
        clearTimeout(w.timer);
        w.resolve(parsed);
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    messages,
    send: (payload) => ws.send(JSON.stringify(payload)),
    waitFor: (predicate, timeoutMs = 4000) => {
      const existing = messages.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === resolve);
          if (idx !== -1) waiters.splice(idx, 1);
          reject(new Error(`Timed out waiting for WS message (${timeoutMs}ms)`));
        }, timeoutMs);
        waiters.push({ predicate, resolve, reject, timer });
      });
    },
  };
}

/** Wait for the server to get there instead of guessing how long it takes on a loaded machine. */
async function until(cond: () => unknown, what: string) {
  for (const end = Date.now() + 10_000; !cond(); await new Promise((r) => setTimeout(r, 5))) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
  }
}

/** The server has read everything this client sent before it answers the ping. */
async function roundTrip(c: Awaited<ReturnType<typeof connectTestWs>>) {
  const pongs = () => c.messages.filter((m) => m.type === 'pong').length;
  const before = pongs();
  c.send({ type: 'ping' });
  await until(() => pongs() > before, 'pong');
}

test('[Wave 3] Real multi-client HTTP+WS Online match: Night -> Dawn -> Chat -> Concurrent Votes -> Win -> Rematch + Reconnect + Host Grace + Rate Limit + Snapshot', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-w3-'));
  const snapshotPath = path.join(tmpDir, 'rooms-snapshot.json');
  const accountsPath = path.join(tmpDir, 'accounts.json');

  const srv = await createRealtimeAppServer({
    port: 0,
    host: '127.0.0.1',
    accountsDbPath: accountsPath,
    snapshotPath,
    enableSnapshots: true,
    hostDisconnectGraceMs: 60_000, // never expires by itself: the test moves the clock
    tickIntervalMs: 80,
    attachVite: false,
    quiet: true,
  });

  try {
    // 1. 4 real WS clients join room W3LIVE
    const users = [
      { id: 'u1', name: 'Host', avatar: '👑', elo: 1600, lang: 'vi' },
      { id: 'u2', name: 'WolfA', avatar: '🐺', elo: 1550, lang: 'en' },
      { id: 'u3', name: 'SeerB', avatar: '🔮', elo: 1540, lang: 'vi' },
      { id: 'u4', name: 'VilC', avatar: '🧑‍🌾', elo: 1500, lang: 'en' },
    ];
    const clients = await Promise.all(users.map(() => connectTestWs(srv.wsUrl)));
    const secrets: Record<string, string> = {};

    for (let i = 0; i < users.length; i++) {
      clients[i].send({
        type: 'room:join',
        code: 'W3LIVE',
        user: users[i],
        villageSize: 4,
        lang: users[i].lang,
        createIfMissing: i === 0,
      });
      const joined = await clients[i].waitFor((m) => m.type === 'room:joined' && m.userId === users[i].id);
      secrets[users[i].id] = String(joined.playerSecret);
      assert.ok(secrets[users[i].id].length >= 16);
    }

    // 2. Host disconnect grace window in WAITING room: brief drop does NOT delete room or transfer host before 300ms
    const seat = (id: string) => srv.roomManager.getRoom('W3LIVE')?.participants.find((p) => p.id === id);
    clients[0].ws.close();
    await until(() => seat('u1')?.connected === false, 'u1 drop');
    srv.roomManager.tickRoom('W3LIVE', Date.now() + 5_000); // inside the host and participant grace
    const roomDuringGrace = srv.roomManager.getRoom('W3LIVE');
    assert.ok(roomDuringGrace, 'Waiting room must survive brief host WS drop during grace window');
    assert.equal(roomDuringGrace.hostId, 'u1', 'Host must remain u1 while inside grace window');

    // Reconnect u1 with playerSecret before grace expires -> cancels transfer!
    clients[0] = await connectTestWs(srv.wsUrl);
    clients[0].send({
      type: 'room:join',
      code: 'W3LIVE',
      user: users[0],
      playerSecret: secrets.u1,
      createIfMissing: false,
    });
    await clients[0].waitFor((m) => m.type === 'room:joined' && m.userId === 'u1');
    srv.roomManager.tickRoom('W3LIVE', Date.now() + 90_000); // past the grace of the first drop
    assert.equal(srv.roomManager.getRoom('W3LIVE')?.hostId, 'u1', 'Reconnecting before grace expiry preserves original Host');

    // 3. Start match with deterministic custom roles via roomManager + WS play
    srv.roomManager.rng = () => 0; // Mayor = u1 (Mayor x2 weight decides the votes below)
    const started = startPast(srv.roomManager, 'W3LIVE', 'u1', {
      customRoles: { u1: 'villager', u2: 'werewolf', u3: 'seer', u4: 'villager' },
    });
    assert.equal(started.ok, true);

    // 4. u2 disconnects mid-match and reconnects with playerSecret -> restores full matchView
    clients[1].ws.close();
    await until(() => seat('u2')?.connected === false, 'u2 drop');
    clients[1] = await connectTestWs(srv.wsUrl);
    clients[1].send({
      type: 'room:join',
      code: 'W3LIVE',
      user: users[1],
      playerSecret: secrets.u2,
      createIfMissing: false,
    });
    const reconnMatchState = await clients[1].waitFor((m) => m.type === 'room:match_state');
    const reconnView = reconnMatchState.view as { players: Array<{ id: string; roleId?: string }>; phase: string };
    assert.equal(
      reconnView.players.find((p) => p.id === 'u2')?.roleId,
      'werewolf',
      'Reconnect via playerSecret must restore authoritative role'
    );
    assert.equal(reconnView.phase, 'night');

    // 5. Night 1 via WS: Wolf u2 bites u4 & confirms (2B: timer tick advances), Seer u3 inspects u2 & confirms -> Dawn
    clients[1].send({
      type: 'room:night_action',
      code: 'W3LIVE',
      action: { actionType: 'wolf_bite', targetId: 'u4' },
    });
    clients[1].send({
      type: 'room:night_action',
      code: 'W3LIVE',
      action: { actionType: 'confirm_done' },
    });
    const w3Match = srv.roomManager.getMatchState('W3LIVE')!;
    await until(() => w3Match.nightActions.wolfTargetId === 'u4', 'wolf bite');
    await roundTrip(clients[1]);
    assert.equal(w3Match.nightStepIndex, 0, '2B: confirm_done must not jump night step before timer');
    w3Match.phaseEndsAt = Date.now() - 1;
    await clients[2].waitFor(
      (m) => m.type === 'room:match_state' && (m.view as { currentNightStep?: { key: string } })?.currentNightStep?.key === 'seer'
    );
    clients[2].send({
      type: 'room:night_action',
      code: 'W3LIVE',
      action: { actionType: 'seer_inspect', targetId: 'u2' },
    });
    clients[2].send({
      type: 'room:night_action',
      code: 'W3LIVE',
      action: { actionType: 'confirm_done' },
    });
    await until(() => w3Match.nightActions.seerTargetId === 'u2', 'seer pick');
    w3Match.phaseEndsAt = Date.now() - 1;
    await clients[0].waitFor(
      (m) => m.type === 'room:match_state' && (m.view as { phase?: string })?.phase === 'day_discussion'
    );

    // 6. Chat rate limit test on WS (burst > 15 messages triggers RATE_LIMITED error)
    for (let k = 0; k < 17; k++) {
      clients[0].send({
        type: 'room:chat',
        code: 'W3LIVE',
        message: { id: `burst_${k}`, senderName: 'Host', text: `msg ${k}` },
      });
    }
    const rateLimited = await clients[0].waitFor((m) => m.type === 'error' && m.code === 'RATE_LIMITED');
    assert.equal(rateLimited.code, 'RATE_LIMITED');

    // 7. 1A consensus room:day_ready -> day_voting -> unanimous concurrent votes shorten grace & lynch Wolf u2 -> Villagers win -> Rematch!
    for (const c of [clients[0], clients[1], clients[2]]) {
      c.send({ type: 'room:day_ready', code: 'W3LIVE', ready: true });
    }
    await clients[0].waitFor(
      (m) => m.type === 'room:match_state' && (m.view as { phase?: string })?.phase === 'day_voting'
    );
    clients[0].send({ type: 'room:vote', code: 'W3LIVE', targetId: 'u2' });
    clients[2].send({ type: 'room:vote', code: 'W3LIVE', targetId: 'u2' });
    clients[1].send({ type: 'room:vote', code: 'W3LIVE', targetId: 'u1' });
    await until(() => w3Match.dayVotes.filter((v) => v.targetId).length === 3, 'three votes');
    assert.ok(w3Match.phaseEndsAt <= Date.now() + 1600, '1A: unanimous votes must shorten phaseEndsAt to <= now + 1500ms');
    w3Match.phaseEndsAt = Date.now() - 1;
    const overMsg = await clients[0].waitFor(
      (m) => m.type === 'room:match_state' && (m.view as { phase?: string })?.phase === 'game_over'
    );
    assert.equal(
      (overMsg.view as { gameResult?: { winner?: string } }).gameResult?.winner,
      'villagers'
    );

    // 8. Host drops permanently -> past the grace window, host transfers to a connected human!
    clients[0].ws.close();
    await until(() => seat('u1')?.connected === false, 'host drop');
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      await until(() => srv.roomManager.getRoom('W3LIVE')?.hostId !== 'u1', 'host transfer');
    } finally {
      Date.now = realNow;
    }
    const transferred = await clients[1].waitFor((m) => m.type === 'room:state' && (m.room as { hostId?: string })?.hostId !== 'u1');
    const newHostId = String((transferred.room as { hostId?: string }).hostId);
    assert.ok(['u2', 'u3', 'u4'].includes(newHostId), `Expected host transfer to connected human, got ${newHostId}`);

    // New host restarts match (Rematch)
    const newHostIdx = users.findIndex((u) => u.id === newHostId);
    clients[newHostIdx].send({ type: 'room:restart', code: 'W3LIVE' });
    const rematch = await clients[newHostIdx].waitFor((m) => m.type === 'room:match_started');
    assert.equal((rematch.room as { status?: string }).status, 'in_match');

    // 9. Flush snapshots & verify a second server instance restores the room cleanly
    await srv.flushSnapshotsNow();
    for (const c of clients) c.ws.close();
    await srv.close();

    const srv2 = await createRealtimeAppServer({
      port: 0,
      host: '127.0.0.1',
      accountsDbPath: accountsPath,
      snapshotPath,
      enableSnapshots: true,
      attachVite: false,
      quiet: true,
    });
    try {
      const restored = srv2.roomManager.getRoom('W3LIVE');
      assert.ok(restored, 'Server restart must restore W3LIVE room from disk snapshot');
      assert.equal(restored.status, 'in_match');
      assert.equal(restored.hostId, newHostId);

    } finally {
      await srv2.close();
    }
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('[Wave 3] Two human Werewolves splitting targets resolve deterministically by lowest seat order on timeout', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_701_500_000_000;
  mgr.createOrJoinRoom('WOLF-TIE', { id: 'w1', name: 'Wolf 1', avatar: '🐺', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom('WOLF-TIE', { id: 'w2', name: 'Wolf 2', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('WOLF-TIE', { id: 'v1', name: 'Seat 3', avatar: '🧑‍🌾', elo: 1500 });
  mgr.createOrJoinRoom('WOLF-TIE', { id: 'v2', name: 'Seat 4', avatar: '🧑‍🌾', elo: 1500 });
  mgr.createOrJoinRoom('WOLF-TIE', { id: 'v3', name: 'Seat 5', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('WOLF-TIE', { id: 'v4', name: 'Seat 6', avatar: '🧑‍🌾', elo: 1500 });

  assert.equal(
    startPast(mgr, 'WOLF-TIE', 'w1', {
      now: t0,
      customRoles: { w1: 'werewolf', w2: 'werewolf', v1: 'villager', v2: 'villager', v3: 'seer', v4: 'villager' },
    }).ok,
    true
  );

  // Wolf 1 picks Seat 4 (v2), Wolf 2 picks Seat 3 (v1) -> 1-1 tie; deterministic consensus picks valid target
  assert.equal(mgr.submitNightAction('WOLF-TIE', 'w1', { actionType: 'wolf_bite', targetId: 'v2' }, t0 + 10).ok, true);
  assert.equal(mgr.submitNightAction('WOLF-TIE', 'w2', { actionType: 'wolf_bite', targetId: 'v1' }, t0 + 20).ok, true);
  const match = mgr.getMatchState('WOLF-TIE')!;
  assert.equal(match.nightActions.wolfTargetId, 'v1', 'Wolf consensus tie must deterministically resolve to v1');
});




test('Hunter step timing out at 0s becomes "no mark" (null) and the night moves on', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_200_000_000;
  mgr.createOrJoinRoom('HT-0S', { id: 'u_host', name: 'Host', avatar: '👑', elo: 1600 }, { villageSize: 5 });
  for (const [id, name] of [['u_wolf', 'Wolf'], ['u_hunter', 'Hunter'], ['u_seer', 'Seer'], ['u_witch', 'Witch']]) {
    mgr.createOrJoinRoom('HT-0S', { id, name, avatar: '🙂', elo: 1600 });
  }
  assert.equal(
    startPast(mgr, 'HT-0S', 'u_host', {
      now: t0,
      customRoles: { u_host: 'villager', u_wolf: 'werewolf', u_hunter: 'hunter', u_seer: 'seer', u_witch: 'witch' },
    }).ok,
    true
  );
  const m = mgr.getMatchState('HT-0S')!;
  assert.equal(m.nightSchedule[m.nightStepIndex]?.key, 'hunter');
  assert.equal(m.nightActions.hunterTargetId, undefined);
  mgr.tickRoom('HT-0S', m.phaseEndsAt + 1);
  const after = mgr.getMatchState('HT-0S')!;
  assert.equal(after.nightActions.hunterTargetId, null);
  assert.ok(after.nightStepIndex > 0 || after.phase !== 'night');
});

test('Server system and bot chat is delivered in each viewer language', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_300_000_000;
  mgr.createOrJoinRoom('LANG-1', { id: 'u_vi', name: 'Viet', avatar: '🙂', elo: 1600 }, { villageSize: 6, lang: 'vi' });
  mgr.createOrJoinRoom('LANG-1', { id: 'u_en', name: 'Eng', avatar: '🙂', elo: 1600 }, { lang: 'en' });
  mgr.fillBots('LANG-1', 'u_vi');
  assert.equal(startPast(mgr, 'LANG-1', 'u_vi', { now: t0 }).ok, true);
  mgr.getMatchState('LANG-1')!.phase = 'game_over'; // rematch is only allowed after game over
  assert.equal(mgr.restartMatch('LANG-1', 'u_vi', { now: t0 + 1000 }).ok, true);
  const find = (uid: string) =>
    mgr.getSanitizedRoomForUser('LANG-1', uid)!.chatMessages.find((m) => m.id.startsWith('sys_rematch_'))!;
  assert.match(find('u_vi').text, /Ván đấu mới/);
  assert.match(find('u_en').text, /New match/);
  assert.ok(!('textEn' in find('u_en')));
});

test('WS relay: a living player sitting still sends nothing to the table, so only movement is heard (role leak)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-sit-'));
  const srv = await createRealtimeAppServer({
    port: 0,
    host: '127.0.0.1',
    accountsDbPath: path.join(tmpDir, 'a.json'),
    snapshotPath: path.join(tmpDir, 's.json'),
    enableSnapshots: false,
    attachVite: false,
    quiet: true,
  });
  try {
    const ids = ['sa', 'sb', 'sc', 'sd'];
    const cl = await Promise.all(ids.map(() => connectTestWs(srv.wsUrl)));
    for (let i = 0; i < ids.length; i++) {
      cl[i].send({ type: 'room:join', code: 'SIT', user: { id: ids[i], name: ids[i], avatar: '🙂', elo: 1500 }, villageSize: 4, createIfMissing: i === 0 });
      await cl[i].waitFor((m) => m.type === 'room:joined' && m.userId === ids[i]);
    }
    assert.equal(startPast(srv.roomManager, 'SIT', 'sa', { customRoles: { sa: 'werewolf', sb: 'villager', sc: 'villager', sd: 'seer' } }).ok, true);
    const match = srv.roomManager.getMatchState('SIT')!;
    match.phase = 'day_discussion';
    match.phaseEndsAt = Date.now() + 60_000;

    const send = async (stance: string, yaw = 0) => {
      cl[0].send({ type: 'room:pose', code: 'SIT', pose: { x: 2, y: 0, z: 1, yaw, stance, isRoaming: stance !== 'seated', crouchBlend: 0, jumpOffset: 0, isGhost: false } });
      await roundTrip(cl[0]);
      await new Promise((r) => setTimeout(r, 120)); // past the pose throttle
      await roundTrip(cl[1]);
    };
    const heard = () => cl[1].messages.filter((m) => m.type === 'room:pose').map((m) => (m.pose as { stance: string }).stance);

    await send('seated');
    assert.deepEqual(heard(), [], 'the first pose of a sitter');
    await send('seated', 1.2); // turned in the chair, as the bite film does
    assert.deepEqual(heard(), []);
    await send('walking');
    await send('seated');
    await send('seated', 0.6);
    assert.deepEqual(heard(), ['walking', 'seated'], 'sitting down again is news once');

    match.phase = 'game_over';
    await send('seated', 2);
    assert.deepEqual(heard(), ['walking', 'seated', 'seated'], 'nothing left to hide');
    cl.forEach((c) => c.ws.close());
  } finally {
    await srv.close();
  }
});

test('WS relay: living voice blocked at night, stop-moving pose is never throttled away, ghosts hidden from the living', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-relay-'));
  const srv = await createRealtimeAppServer({
    port: 0,
    host: '127.0.0.1',
    accountsDbPath: path.join(tmpDir, 'a.json'),
    snapshotPath: path.join(tmpDir, 's.json'),
    enableSnapshots: false,
    attachVite: false,
    quiet: true,
  });
  try {
    const ids = ['ra', 'rb', 'rc', 'rd'];
    const cl = await Promise.all(ids.map(() => connectTestWs(srv.wsUrl)));
    for (let i = 0; i < ids.length; i++) {
      cl[i].send({ type: 'room:join', code: 'RELAY', user: { id: ids[i], name: ids[i], avatar: '🙂', elo: 1500 }, villageSize: 4, createIfMissing: i === 0 });
      await cl[i].waitFor((m) => m.type === 'room:joined' && m.userId === ids[i]);
    }
    assert.equal(
      startPast(srv.roomManager, 'RELAY', 'ra', { customRoles: { ra: 'villager', rb: 'werewolf', rc: 'seer', rd: 'villager' } }).ok,
      true
    );
    const match = srv.roomManager.getMatchState('RELAY')!;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // Night: living voice signalling must not be relayed.
    for (const c of [cl[0], cl[3]]) c.send({ type: 'room:voice_join', code: 'RELAY', channel: 'living' });
    for (const c of [cl[0], cl[3]]) await roundTrip(c);
    cl[0].send({ type: 'room:voice_signal', code: 'RELAY', targetUserId: 'rd', signal: { sdp: 'x' } });
    await roundTrip(cl[0]);
    await pause(200);
    assert.equal(cl[3].messages.some((m) => m.type === 'room:voice_signal'), false, 'no living voice at night');

    // Day: a move immediately followed by a stop must arrive as the final state.
    match.phase = 'day_discussion';
    match.phaseEndsAt = Date.now() + 60_000;
    const pose = (x: number, isRoaming: boolean) => ({ x, y: 0, z: 1, yaw: 0, stance: isRoaming ? 'walking' : 'standing', isRoaming, crouchBlend: 0, jumpOffset: 0, isGhost: false });
    cl[0].send({ type: 'room:pose', code: 'RELAY', pose: pose(2, true) });
    await pause(5);
    cl[0].send({ type: 'room:pose', code: 'RELAY', pose: pose(2.3, false) });
    type Pose = { pose: { x: number; isRoaming: boolean } } | undefined;
    const lastPose = () => [...cl[1].messages].reverse().find((m) => m.type === 'room:pose') as Pose;
    await until(() => lastPose()?.pose.x === 2.3, 'final pose');
    await pause(100); // nothing older may arrive after it
    const last = lastPose();
    assert.deepEqual(last && { x: last.pose.x, isRoaming: last.pose.isRoaming }, { x: 2.3, isRoaming: false });

    // Day voice now flows once living players join voice in daytime (C-1 blocked night voice_join).
    for (const c of [cl[0], cl[3]]) c.send({ type: 'room:voice_join', code: 'RELAY', channel: 'living' });
    const sees = (i: number, id: string) => () =>
      cl[i].messages.some((m) => m.type === 'room:voice_peers' && (m.peers as Array<{ userId: string }>).some((p) => p.userId === id));
    await until(sees(0, 'rd'), 'ra sees rd');
    await until(sees(3, 'ra'), 'rd sees ra');
    cl[0].send({ type: 'room:voice_signal', code: 'RELAY', targetUserId: 'rd', signal: { sdp: 'y' } });
    await cl[3].waitFor((m) => m.type === 'room:voice_signal', 1500);

    // A dead player's flight is never shown to the living.
    match.players.find((p) => p.id === 'rc')!.isAlive = false;
    cl[2].send({ type: 'room:pose', code: 'RELAY', pose: { ...pose(5, true), y: 3, isGhost: true } });
    await roundTrip(cl[2]);
    await pause(250);
    assert.equal(
      cl[1].messages.some((m) => m.type === 'room:pose' && (m.pose as { userId: string }).userId === 'rc'),
      false,
      'living player must not see the ghost move'
    );
    for (const c of cl) c.ws.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WS relay: living wolves share a private night voice channel; villagers hear nothing', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-wolf-voice-'));
  const srv = await createRealtimeAppServer({
    port: 0,
    host: '127.0.0.1',
    accountsDbPath: path.join(tmpDir, 'a.json'),
    snapshotPath: path.join(tmpDir, 's.json'),
    enableSnapshots: false,
    attachVite: false,
    quiet: true,
  });
  try {
    const ids = ['wa', 'wb', 'va', 'vb'];
    const cl = await Promise.all(ids.map(() => connectTestWs(srv.wsUrl)));
    for (let i = 0; i < ids.length; i++) {
      cl[i].send({
        type: 'room:join',
        code: 'WOLFVOX',
        user: { id: ids[i], name: ids[i], avatar: '🐺', elo: 1500 },
        villageSize: 4,
        createIfMissing: i === 0,
      });
      await cl[i].waitFor((m) => m.type === 'room:joined' && m.userId === ids[i]);
    }
    assert.equal(
      startPast(srv.roomManager, 'WOLFVOX', 'wa', {
        customRoles: { wa: 'werewolf', wb: 'werewolf', va: 'villager', vb: 'seer' },
      }).ok,
      true
    );
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // Night: wa, wb, and va join voice; wolves land in 'wolf', villager in 'living'.
    for (const c of [cl[0], cl[1], cl[2]]) {
      c.send({ type: 'room:voice_join', code: 'WOLFVOX', channel: 'living' });
    }
    const wolfPeer = (i: number, id: string) => () =>
      cl[i].messages.some((m) => m.type === 'room:voice_peers' && m.channel === 'wolf' && (m.peers as Array<{ userId: string }>).some((p) => p.userId === id));
    await until(wolfPeer(0, 'wb'), 'wa sees wb');
    await until(wolfPeer(1, 'wa'), 'wb sees wa');
    await roundTrip(cl[2]);

    // Villager must never receive a room:voice_peers event for the 'wolf' channel.
    assert.equal(
      cl[2].messages.some((m) => m.type === 'room:voice_peers' && m.channel === 'wolf'),
      false,
      'villager must never receive wolf voice_peers'
    );

    // Wolf wa -> Wolf wb arrives with channel: 'wolf'.
    cl[0].send({
      type: 'room:voice_signal',
      code: 'WOLFVOX',
      targetUserId: 'wb',
      signal: { kind: 'offer', sdp: 'w2w' },
    });
    const relayed = (await cl[1].waitFor((m) => m.type === 'room:voice_signal', 1500)) as {
      channel?: string;
      fromUserId?: string;
    };
    assert.equal(relayed.channel, 'wolf');
    assert.equal(relayed.fromUserId, 'wa');

    // Cross-channel signals between living wolf (wa) and sleeping villager (va) must NOT be relayed.
    cl[0].send({
      type: 'room:voice_signal',
      code: 'WOLFVOX',
      targetUserId: 'va',
      signal: { kind: 'offer', sdp: 'w2v' },
    });
    cl[2].send({
      type: 'room:voice_signal',
      code: 'WOLFVOX',
      targetUserId: 'wa',
      signal: { kind: 'offer', sdp: 'v2w' },
    });
    for (const c of [cl[0], cl[2]]) await roundTrip(c);
    await pause(200);
    assert.equal(
      cl[2].messages.some((m) => m.type === 'room:voice_signal'),
      false,
      'villager hears nothing from wolf'
    );
    assert.equal(
      cl[0].messages.some((m) => m.type === 'room:voice_signal'),
      false,
      'sleeping villager cannot signal wolf'
    );

    for (const c of cl) c.ws.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('wolfPupFrenzy is hidden from living villagers and Witch rejects self-poison or heal==poison', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_500_000_000;
  mgr.createOrJoinRoom('PUP-1', { id: 'u_vil', name: 'Dan', avatar: '🧑‍🌾', elo: 1500 }, { villageSize: 4 });
  mgr.createOrJoinRoom('PUP-1', { id: 'u_wolf', name: 'Soi', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('PUP-1', { id: 'u_witch', name: 'Phu', avatar: '🧙‍♀️', elo: 1500 });
  mgr.createOrJoinRoom('PUP-1', { id: 'u_seer', name: 'Tien', avatar: '🔮', elo: 1500 });

  assert.equal(
    startPast(mgr, 'PUP-1', 'u_vil', {
      now: t0,
      customRoles: { u_vil: 'villager', u_wolf: 'werewolf', u_witch: 'witch', u_seer: 'seer' },
    }).ok,
    true
  );
  const match = mgr.getMatchState('PUP-1')!;
  match.wolfPupFrenzy = true;

  assert.equal(mgr.getMatchViewForUser('PUP-1', 'u_vil', t0)!.wolfPupFrenzy, false);
  assert.equal(mgr.getMatchViewForUser('PUP-1', 'u_wolf', t0)!.wolfPupFrenzy, true);

  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_vil' }, t0 + 100).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_wolf', { actionType: 'confirm_done' }, t0 + 200).ok,
    true
  );
  const tWitch = tickPhase(mgr, 'PUP-1');
  assert.equal(match.nightSchedule[match.nightStepIndex]?.key, 'witch');

  // Self-poison must be rejected
  mgr.getMatchState('PUP-1')!.round = 2; // four seats: no poison on night 1
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_witch', { actionType: 'witch_poison', targetId: 'u_witch' }, tWitch + 100).ok,
    false
  );
  // Heal + poison on the same target must be rejected in both directions
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_witch', { actionType: 'witch_heal', targetId: 'u_vil' }, tWitch + 200).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_witch', { actionType: 'witch_poison', targetId: 'u_vil' }, tWitch + 300).ok,
    false
  );
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_witch', { actionType: 'witch_heal', targetId: null }, tWitch + 400).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_witch', { actionType: 'witch_poison', targetId: 'u_vil' }, tWitch + 500).ok,
    true
  );
  assert.equal(
    mgr.submitNightAction('PUP-1', 'u_witch', { actionType: 'witch_heal', targetId: 'u_vil' }, tWitch + 600).ok,
    false
  );
});

test('dead bot Seer inspection does not leak wolf identity into knownWolfIdsByBotSeer', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_600_000_000;
  mgr.createOrJoinRoom('DSEER-1', { id: 'u_vil', name: 'Dan', avatar: '🧑‍🌾', elo: 1500 }, { villageSize: 4 });
  mgr.createOrJoinRoom('DSEER-1', { id: 'u_wolf', name: 'Soi', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('DSEER-1', { id: 'u_vil2', name: 'Dan2', avatar: '🙂', elo: 1500 });
  assert.equal(mgr.addBot('DSEER-1', 'u_vil').ok, true);
  const botSeerId = mgr.getRoom('DSEER-1')!.participants.find((p) => p.isBot)!.id;

  assert.equal(
    startPast(mgr, 'DSEER-1', 'u_vil', {
      now: t0,
      customRoles: { u_vil: 'villager', u_wolf: 'werewolf', [botSeerId]: 'seer', u_vil2: 'villager' },
    }).ok,
    true
  );
  const match = mgr.getMatchState('DSEER-1')!;
  // Wolves kill botSeer while botSeer is forced to inspect u_wolf before dying
  match.nightActions.wolfTargetId = botSeerId;
  match.nightActions.seerTargetId = 'u_wolf';
  match.seerInspectionsByPlayer[botSeerId] = {
    playerId: 'u_wolf',
    roleId: 'werewolf',
    isWerewolf: true,
    round: 1,
  };
  // Advance past the night deadline so dawn resolves and kills botSeer
  mgr.tickRoom('DSEER-1', match.phaseEndsAt + 10);
  mgr.tickRoom('DSEER-1', mgr.getMatchState('DSEER-1')!.phaseEndsAt + 10);
  assert.equal(match.players.find((p) => p.id === botSeerId)?.isAlive, false);
  assert.deepEqual(match.knownWolfIdsByBotSeer, []);
});

test('C-3 Bodyguard protectedLastNight hidden from self, H-9 self-vote rejected, 1A unanimous vote grace & clear-vote restore', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_702_000_000_000;
  mgr.createOrJoinRoom(
    'SEC-C3',
    { id: 'u_guard', name: 'Guard', avatar: '🛡️', elo: 1500 },
    { villageSize: 5, timerConfig: { nightActionSec: 15, dayDiscussSec: 40, dayVoteSec: 30 } }
  );
  mgr.createOrJoinRoom('SEC-C3', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('SEC-C3', { id: 'u_vil', name: 'ProtectedVil', avatar: '🧑‍🌾', elo: 1500 });
  mgr.createOrJoinRoom('SEC-C3', { id: 'u_dead', name: 'Victim', avatar: '👻', elo: 1500 });
  mgr.createOrJoinRoom('SEC-C3', { id: 'u_seer', name: 'Seer', avatar: '🔮', elo: 1500 });

  assert.equal(
    startPast(mgr, 'SEC-C3', 'u_guard', {
      now: t0,
      customRoles: {
        u_guard: 'bodyguard',
        u_wolf: 'werewolf',
        u_vil: 'villager',
        u_dead: 'villager',
        u_seer: 'seer',
      },
    }).ok,
    true
  );

  // Night 1: Bodyguard shields u_vil; Wolf kills u_dead; Seer skips -> Dawn
  assert.equal(mgr.submitNightAction('SEC-C3', 'u_guard', { actionType: 'guard', targetId: 'u_vil' }, t0 + 10).ok, true);
  let tCur = tickPhase(mgr, 'SEC-C3');
  assert.equal(mgr.submitNightAction('SEC-C3', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_dead' }, tCur + 10).ok, true);
  tCur = tickPhase(mgr, 'SEC-C3');
  tCur = tickPhase(mgr, 'SEC-C3');
  assert.equal(mgr.getMatchState('SEC-C3')?.phase, 'day_discussion');

  // C-3: protectedLastNight MUST be hidden from the protected player themselves (u_vil), visible to Bodyguard & dead Ghost!
  const selfView = mgr.getMatchViewForUser('SEC-C3', 'u_vil', tCur + 10)!;
  const guardView = mgr.getMatchViewForUser('SEC-C3', 'u_guard', tCur + 10)!;
  const ghostView = mgr.getMatchViewForUser('SEC-C3', 'u_dead', tCur + 10)!;
  assert.equal(selfView.players.find((p) => p.id === 'u_vil')?.protectedLastNight, undefined, 'C-3: protectedLastNight must be hidden from self');
  assert.equal(guardView.players.find((p) => p.id === 'u_vil')?.protectedLastNight, true, 'C-3: living Bodyguard sees protectedLastNight');
  assert.equal(ghostView.players.find((p) => p.id === 'u_vil')?.protectedLastNight, true, 'C-3: dead Ghost sees protectedLastNight');

  // 1A: partial day_ready does not transition; 100% connected living humans transitions immediately
  assert.equal(mgr.submitDayReady('SEC-C3', 'u_guard', true, tCur + 20).ok, true);
  assert.equal(mgr.submitDayReady('SEC-C3', 'u_wolf', true, tCur + 20).ok, true);
  assert.equal(mgr.submitDayReady('SEC-C3', 'u_vil', true, tCur + 20).ok, true);
  assert.equal(mgr.getMatchState('SEC-C3')?.phase, 'day_discussion');
  const midView = mgr.getMatchViewForUser('SEC-C3', 'u_guard', tCur + 25)!;
  assert.equal(midView.dayReadyUserIds.length, 3);
  assert.equal(midView.dayReadyRequiredCount, 4);
  const lastReady = mgr.submitDayReady('SEC-C3', 'u_seer', true, tCur + 30);
  assert.equal(lastReady.ok, true);
  if (lastReady.ok) assert.equal(lastReady.transitioned, true);
  const match = mgr.getMatchState('SEC-C3')!;
  assert.equal(match.phase, 'day_voting');
  const baseVotingEndsAt = match.phaseEndsAt;
  assert.ok(baseVotingEndsAt >= tCur + 30 + 29_000);

  // H-9: self-vote rejected
  assert.equal(mgr.castVote('SEC-C3', 'u_guard', 'u_guard', tCur + 100).ok, false);

  // 1A: unanimous votes shorten phaseEndsAt to now + 1500; clearing a vote restores baseVotingEndsAt!
  assert.equal(mgr.castVote('SEC-C3', 'u_guard', 'u_wolf', tCur + 100).ok, true);
  assert.equal(mgr.castVote('SEC-C3', 'u_vil', 'u_wolf', tCur + 100).ok, true);
  assert.equal(mgr.castVote('SEC-C3', 'u_seer', 'u_wolf', tCur + 100).ok, true);
  assert.equal(match.phaseEndsAt, baseVotingEndsAt, 'Not unanimous yet');
  assert.equal(mgr.castVote('SEC-C3', 'u_wolf', 'u_guard', tCur + 200).ok, true);
  assert.equal(match.phaseEndsAt, tCur + 200 + 1500, '1A: unanimous vote must shorten to now + 1500ms');
  assert.equal(mgr.getMatchViewForUser('SEC-C3', 'u_guard', tCur + 210)!.dayVotedHumanCount, 4);

  // Clearing u_seer's vote restores original base deadline
  assert.equal(mgr.castVote('SEC-C3', 'u_seer', '', tCur + 300).ok, true);
  assert.equal(match.phaseEndsAt, baseVotingEndsAt, '1A: clearing vote must restore dayVotingBaseEndsAt');
  assert.equal(mgr.getMatchViewForUser('SEC-C3', 'u_guard', tCur + 310)!.dayVotedHumanCount, 3);
});

// ---------------------------------------------------------------------------
// Rare-role scenarios (Cursed, Elder, Wolf Pup, Tanner, Traitor, Doppelganger, Cupid) — all-human rooms
// ---------------------------------------------------------------------------
type RareAct = Record<string, Array<[string, { actionType: string; targetId?: string | null; secondTargetId?: string | null }]>>;

function rareRoom(code: string, roles: Record<string, string>, t0: number): RealtimeRoomManager {
  const mgr = new RealtimeRoomManager();
  const ids = Object.keys(roles);
  ids.forEach((id, i) =>
    mgr.createOrJoinRoom(code, { id, name: id, avatar: '🙂', elo: 1500 }, i === 0 ? { villageSize: ids.length } : undefined)
  );
  assert.equal(startPast(mgr, code, ids[0], { now: t0, customRoles: roles as never }).ok, true);
  return mgr;
}

// Plays the whole current night: submits the listed actions per step key, confirms, ticks.
function rareNight(mgr: RealtimeRoomManager, code: string, acts: RareAct = {}): number {
  let tc = mgr.getMatchState(code)!.phaseStartedAt;
  while (mgr.getMatchState(code)!.phase === 'night') {
    const m = mgr.getMatchState(code)!;
    const key = m.nightSchedule[m.nightStepIndex].key;
    const stepActs = acts[key] ?? [];
    for (const [uid, a] of stepActs) mgr.submitNightAction(code, uid, a as never, tc + 10);
    for (const uid of new Set(stepActs.map(([u]) => u))) {
      mgr.submitNightAction(code, uid, { actionType: 'confirm_done' }, tc + 20);
    }
    tc = tickPhase(mgr, code);
  }
  return tc;
}

// Plays the whole day: discussion -> voting; every living player votes `target` (null = abstain).
function rareDay(mgr: RealtimeRoomManager, code: string, target: string | null): number {
  let tc = mgr.getMatchState(code)!.phaseStartedAt;
  if (mgr.getMatchState(code)!.phase === 'day_discussion') tc = tickPhase(mgr, code);
  assert.equal(mgr.getMatchState(code)!.phase, 'day_voting');
  for (const p of mgr.getMatchState(code)!.players.filter((x) => x.isAlive)) {
    mgr.castVote(code, p.id, target && target !== p.id ? target : CAMPFIRE_ABSTAIN_ID, tc + 10);
  }
  for (let i = 0; i < 3 && mgr.getMatchState(code)!.phase === 'day_voting'; i++) tc = tickPhase(mgr, code);
  return tc;
}

const rolesOf = (mgr: RealtimeRoomManager, code: string, viewer: string, t: number) =>
  Object.fromEntries(mgr.getMatchViewForUser(code, viewer, t)!.players.map((p) => [p.id, p.roleId]));

test('[Rare 1] Cursed bitten converts to Werewolf (no death), stays masked to villagers, then bites with the pack', () => {
  const t0 = 1_702_000_000_000;
  const mgr = rareRoom('RARE-01', { w: 'werewolf', c: 'cursed', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  rareNight(mgr, 'RARE-01', { werewolf: [['w', { actionType: 'wolf_bite', targetId: 'c' }]] });
  const m = mgr.getMatchState('RARE-01')!;
  const c = m.players.find((p) => p.id === 'c')!;
  assert.equal(c.isAlive, true, 'Cursed must survive the bite');
  assert.equal(c.roleId, 'werewolf', 'Cursed converts to Werewolf');
  assert.equal(rolesOf(mgr, 'RARE-01', 'v1', t0)['c'], 'villager', 'living villager must not see the conversion');
  assert.equal(rolesOf(mgr, 'RARE-01', 'c', t0)['w'], 'villager', 'converted Cursed meets the pack only from the next night');
  rareDay(mgr, 'RARE-01', null);
  assert.equal(rolesOf(mgr, 'RARE-01', 'c', t0)['w'], 'werewolf', 'next night the pack is complete');
  rareNight(mgr, 'RARE-01', { werewolf: [['c', { actionType: 'wolf_bite', targetId: 'v1' }]] });
  assert.equal(mgr.getMatchState('RARE-01')!.players.find((p) => p.id === 'v1')!.isAlive, false, 'converted Cursed bites');
  const finalView = (viewer: string) => mgr.getMatchViewForUser('RARE-01', viewer, t0)!;
  assert.equal(finalView('s').gameResult, null, 'nothing about the conversion travels before the end');
  rareDay(mgr, 'RARE-01', 'v2'); // 2 wolves vs 2: the pack wins
  assert.equal(finalView('s').phase, 'game_over');
  assert.deepEqual(finalView('s').gameResult!.turnedCursedIds, ['c']);
});

test('[Rare 2] Elder survives the first bite (2 lives), life count is hidden, dies on the second', () => {
  const t0 = 1_702_100_000_000;
  const mgr = rareRoom('RARE-02', { w: 'werewolf', e: 'elder', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  rareNight(mgr, 'RARE-02', { werewolf: [['w', { actionType: 'wolf_bite', targetId: 'e' }]] });
  const e = mgr.getMatchState('RARE-02')!.players.find((p) => p.id === 'e')!;
  assert.equal(e.isAlive, true);
  assert.equal(e.elderLives, 1);
  const seenByV1 = mgr.getMatchViewForUser('RARE-02', 'v1', t0)!.players.find((p) => p.id === 'e')!;
  assert.equal(seenByV1.elderLives, undefined, 'living villager must not see Elder lives');
  const seenByElder = mgr.getMatchViewForUser('RARE-02', 'e', t0)!.players.find((p) => p.id === 'e')!;
  assert.equal(seenByElder.elderLives, 1, 'the role card reads the life left from the own view');
  rareDay(mgr, 'RARE-02', null);
  rareNight(mgr, 'RARE-02', { werewolf: [['w', { actionType: 'wolf_bite', targetId: 'e' }]] });
  assert.equal(mgr.getMatchState('RARE-02')!.players.find((p) => p.id === 'e')!.isAlive, false);
});

test('[Rare 3] Lynching the Elder seals the village powers (Seer/Witch lose abilities)', () => {
  const t0 = 1_702_200_000_000;
  const mgr = rareRoom('RARE-03', { w: 'werewolf', e: 'elder', s: 'seer', wi: 'witch', v1: 'villager', v2: 'villager' }, t0);
  rareNight(mgr, 'RARE-03');
  rareDay(mgr, 'RARE-03', 'e');
  const m = mgr.getMatchState('RARE-03')!;
  assert.equal(m.elderSealActive, true);
  assert.equal(m.players.find((p) => p.id === 's')!.hasUsedPower, true);
  assert.equal(m.players.find((p) => p.id === 'wi')!.hasUsedPower, true);
});

test('[Rare 4] Wolf Pup lynched -> frenzy next night: wolves kill two victims; frenzy hidden from villagers', () => {
  const t0 = 1_702_300_000_000;
  const mgr = rareRoom('RARE-04', { w: 'werewolf', p: 'wolf_pup', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager', v4: 'villager' }, t0);
  rareNight(mgr, 'RARE-04');
  rareDay(mgr, 'RARE-04', 'p');
  assert.equal(mgr.getMatchState('RARE-04')!.wolfPupFrenzy, true);
  assert.equal(mgr.getMatchViewForUser('RARE-04', 'v1', t0)!.wolfPupFrenzy, false);
  assert.equal(mgr.getMatchViewForUser('RARE-04', 'w', t0)!.wolfPupFrenzy, true);
  rareNight(mgr, 'RARE-04', {
    werewolf: [
      ['w', { actionType: 'wolf_bite', targetId: 'v1' }],
      ['w', { actionType: 'wolf_second_bite', targetId: 'v2' }],
    ],
  });
  const m = mgr.getMatchState('RARE-04')!;
  assert.equal(m.players.find((p) => p.id === 'v1')!.isAlive, false);
  assert.equal(m.players.find((p) => p.id === 'v2')!.isAlive, false);
});

test('[Rare 5] Tanner wins alone when lynched; a Tanner killed by wolves does not win', () => {
  const t0 = 1_702_400_000_000;
  const a = rareRoom('RARE-05A', { w: 'werewolf', t: 'tanner', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  rareNight(a, 'RARE-05A');
  rareDay(a, 'RARE-05A', 't');
  assert.equal(a.getMatchState('RARE-05A')!.phase, 'game_over');
  assert.equal(a.getMatchState('RARE-05A')!.gameResult?.winner, 'tanner');

  const b = rareRoom('RARE-05B', { w: 'werewolf', t: 'tanner', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  rareNight(b, 'RARE-05B', { werewolf: [['w', { actionType: 'wolf_bite', targetId: 't' }]] });
  assert.notEqual(b.getMatchState('RARE-05B')!.gameResult?.winner, 'tanner');
});

test('[Rare 5b] With two Tanners only the hanged one wins: score, result view and ELO', () => {
  const t0 = 1_702_450_000_000;
  const roles = { w: 'werewolf', t: 'tanner', d: 'doppelganger', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' };
  // The Tanner is bitten, the Doppelganger takes the role and is hanged.
  const a = rareRoom('RARE-05C', roles, t0);
  rareNight(a, 'RARE-05C', {
    doppelganger: [['d', { actionType: 'doppelganger_pick', targetId: 't' }]],
    werewolf: [['w', { actionType: 'wolf_bite', targetId: 't' }]],
  });
  rareDay(a, 'RARE-05C', 'd');
  const m = a.getMatchState('RARE-05C')!;
  assert.equal(m.gameResult?.winner, 'tanner');
  assert.equal(m.wonByPlayer!['d'], true);
  assert.equal(m.wonByPlayer!['t'], false, 'a Tanner killed at night did not win');
  assert.ok(m.eloDeltasByPlayer!['t'] <= 0);
  const seen = a.getMatchViewForUser('RARE-05C', 'v1', t0)!.players;
  assert.deepEqual(seen.filter((p) => p.lynched).map((p) => p.id), ['d'], 'everyone saw who was hanged');

  // The Tanner is hanged and the Doppelganger turns into a Tanner that same moment.
  const b = rareRoom('RARE-05D', roles, t0);
  rareNight(b, 'RARE-05D', {
    doppelganger: [['d', { actionType: 'doppelganger_pick', targetId: 't' }]],
    werewolf: [['w', { actionType: 'wolf_bite', targetId: 'v1' }]],
  });
  rareDay(b, 'RARE-05D', 't');
  assert.equal(b.getMatchState('RARE-05D')!.wonByPlayer!['t'], true);
  assert.equal(b.getMatchState('RARE-05D')!.wonByPlayer!['d'], false);
});

test('[Rare 6] Traitor cannot bite, and is not shown the wolves', () => {
  const t0 = 1_702_500_000_000;
  const mgr = rareRoom('RARE-06', { w: 'werewolf', tr: 'traitor', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  let tc = t0;
  while (mgr.getMatchState('RARE-06')!.nightSchedule[mgr.getMatchState('RARE-06')!.nightStepIndex].key !== 'werewolf') tc = tickPhase(mgr, 'RARE-06');
  assert.equal(mgr.submitNightAction('RARE-06', 'tr', { actionType: 'wolf_bite', targetId: 'v1' }, tc + 10).ok, false);
  assert.equal(rolesOf(mgr, 'RARE-06', 'tr', tc)['w'], 'villager', 'Traitor does not know the wolves');
});

test('[Rare 7] Doppelganger inherits a Werewolf when the model is lynched, stays masked, then bites', () => {
  const t0 = 1_702_600_000_000;
  const mgr = rareRoom('RARE-07', { d: 'doppelganger', w1: 'werewolf', w2: 'werewolf', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  assert.equal(mgr.submitNightAction('RARE-07', 'd', { actionType: 'doppelganger_pick', targetId: 'd' }, t0 + 5).ok, false, 'cannot copy self');
  rareNight(mgr, 'RARE-07', { doppelganger: [['d', { actionType: 'doppelganger_pick', targetId: 'w1' }]] });
  rareDay(mgr, 'RARE-07', 'w1');
  const m = mgr.getMatchState('RARE-07')!;
  assert.equal(m.players.find((p) => p.id === 'd')!.roleId, 'werewolf');
  assert.equal(rolesOf(mgr, 'RARE-07', 'v1', t0)['d'], 'villager');
  let tc = mgr.getMatchState('RARE-07')!.phaseStartedAt;
  while (mgr.getMatchState('RARE-07')!.phase === 'night' && mgr.getMatchState('RARE-07')!.nightSchedule[mgr.getMatchState('RARE-07')!.nightStepIndex].key !== 'werewolf') tc = tickPhase(mgr, 'RARE-07');
  assert.equal(mgr.submitNightAction('RARE-07', 'd', { actionType: 'wolf_bite', targetId: 'v1' }, tc + 10).ok, true);
});

test('[Rare 8] Cupid lovers: lynching one lover kills the other and the result matches the rules', () => {
  const t0 = 1_702_700_000_000;
  const mgr = rareRoom('RARE-08', { cu: 'cupid', w: 'werewolf', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager' }, t0);
  rareNight(mgr, 'RARE-08', { cupid: [['cu', { actionType: 'cupid_link', targetId: 'w', secondTargetId: 'v1' }]] });
  rareDay(mgr, 'RARE-08', 'w');
  const m = mgr.getMatchState('RARE-08')!;
  assert.equal(m.players.find((p) => p.id === 'w')!.isAlive, false);
  assert.equal(m.players.find((p) => p.id === 'v1')!.isAlive, false, 'lover dies with their partner');
});

test('[RolePool] only the host sets the room pool and the server deal respects it', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['h', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
  ids.forEach((id, i) =>
    mgr.createOrJoinRoom('POOL-01', { id, name: id, avatar: '🙂', elo: 1500 }, i === 0 ? { villageSize: 8 } : undefined)
  );
  const pool = ['werewolf', 'villager', 'seer', 'hunter'];
  assert.equal(mgr.updateConfig('POOL-01', 'a', { rolePool: pool }).ok, false, 'non-host rejected');
  assert.equal(mgr.updateConfig('POOL-01', 'h', { rolePool: pool }).ok, true);
  assert.equal(startPast(mgr, 'POOL-01', 'h', { now: 1_703_000_000_000 }).ok, true);
  for (const p of mgr.getMatchState('POOL-01')!.players) {
    assert.ok(pool.includes(p.roleId), `${p.id} got ${p.roleId} outside the pool`);
  }
});

// ---------------------------------------------------------------------------
// Rare roles through the real online engine: Cursed, Wolf Pup, Traitor
// ---------------------------------------------------------------------------
type NightAct = { actionType: string; targetId?: string | null; secondTargetId?: string | null };

function makeRareRoleRoom(code: string, roles: Record<string, RoleId>, t0: number) {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0; // Mayor = first player, keeps lynch math deterministic
  const ids = Object.keys(roles);
  ids.forEach((id, i) =>
    mgr.createOrJoinRoom(code, { id, name: id, avatar: '🧑‍🌾', elo: 1500 }, i === 0 ? { villageSize: ids.length } : undefined)
  );
  assert.equal(startPast(mgr, code, ids[0], { now: t0, customRoles: roles }).ok, true);
  return { mgr, match: mgr.getMatchState(code)!, ids };
}

/** Submit the given actions (+ confirm) for the current night step without ticking. Returns the step key. */
function doNightStep(mgr: RealtimeRoomManager, code: string, expectKey: string, acts: Array<[string, NightAct]>): void {
  const m = mgr.getMatchState(code)!;
  assert.equal(m.nightSchedule[m.nightStepIndex]?.key, expectKey);
  const at = m.phaseStartedAt + 100;
  const actors = new Set<string>();
  for (const [uid, a] of acts) {
    assert.equal(mgr.submitNightAction(code, uid, a as Parameters<RealtimeRoomManager['submitNightAction']>[2], at).ok, true, `${uid} ${a.actionType}`);
    actors.add(uid);
  }
  for (const uid of actors) mgr.submitNightAction(code, uid, { actionType: 'confirm_done' }, at + 50);
}

/** Day with no lynch (everyone ready, nobody votes) -> next night. */
function skipDayNoLynch(mgr: RealtimeRoomManager, code: string): void {
  const m = mgr.getMatchState(code)!;
  const at = m.phaseStartedAt + 100;
  for (const p of m.players.filter((x) => x.isAlive && !x.isBot)) mgr.submitDayReady(code, p.id, true, at);
  assert.equal(m.phase, 'day_voting');
  tickPhase(mgr, code);
}

test('Cursed (Bán Sói): bitten at night N survives and turns wolf; Seer sees Villager on night N and Werewolf on night N+1', () => {
  const code = 'RARE-CURSED';
  const { mgr, match } = makeRareRoleRoom(
    code,
    { u_host: 'villager', u_wolf: 'werewolf', u_cursed: 'cursed', u_seer: 'seer', u_v1: 'villager', u_v2: 'villager' },
    1_702_000_000_000
  );
  const seerSees = () => mgr.getMatchViewForUser(code, 'u_seer', match.phaseStartedAt + 150)!;

  // Night 1: wolves bite the Cursed, Seer (acting after the wolves) inspects him in the same night
  doNightStep(mgr, code, 'werewolf', [['u_wolf', { actionType: 'wolf_bite', targetId: 'u_cursed' }]]);
  tickPhase(mgr, code);
  doNightStep(mgr, code, 'seer', [['u_seer', { actionType: 'seer_inspect', targetId: 'u_cursed' }]]);
  assert.equal(seerSees().mySeerInspection?.isWerewolf, false, 'night N: still a Villager to the Seer');
  assert.equal(seerSees().mySeerInspection?.roleId, 'villager');
  tickPhase(mgr, code);

  // Dawn: nobody died, the Cursed silently became a wolf (and is masked from the Seer's roster)
  assert.equal(match.phase, 'day_discussion');
  assert.equal(match.players.filter((p) => !p.isAlive).length, 0);
  assert.equal(match.players.find((p) => p.id === 'u_cursed')?.roleId, 'werewolf');
  assert.equal(seerSees().players.find((p) => p.id === 'u_cursed')?.roleId, 'villager', 'conversion must not leak to the Seer');
  assert.equal(mgr.getMatchViewForUser(code, 'u_cursed', match.phaseStartedAt + 150)!.players.find((p) => p.id === 'u_cursed')?.roleId, 'werewolf');

  // Night 2: the Seer now reads Werewolf
  skipDayNoLynch(mgr, code);
  assert.equal(match.round, 2);
  doNightStep(mgr, code, 'werewolf', [['u_wolf', { actionType: 'wolf_bite', targetId: 'u_v1' }]]);
  tickPhase(mgr, code);
  doNightStep(mgr, code, 'seer', [['u_seer', { actionType: 'seer_inspect', targetId: 'u_cursed' }]]);
  assert.equal(seerSees().mySeerInspection?.isWerewolf, true, 'night N+1: reads as Werewolf');
  tickPhase(mgr, code);
  assert.equal(match.players.find((p) => p.id === 'u_v1')?.isAlive, false);
  assert.equal(match.players.find((p) => p.id === 'u_cursed')?.isAlive, true);
});

test('Wolf Pup: lynching the pup gives the pack a second bite next night only, and the frenzy flag never reaches villagers', () => {
  const code = 'RARE-PUP';
  const { mgr, match } = makeRareRoleRoom(
    code,
    { u_host: 'villager', u_wolf: 'werewolf', u_pup: 'wolf_pup', u_seer: 'seer', u_v1: 'villager', u_v2: 'villager', u_v3: 'villager' },
    1_702_100_000_000
  );
  // Night 1: plain single bite on a villager who survives the check below (u_v3)
  doNightStep(mgr, code, 'werewolf', [['u_wolf', { actionType: 'wolf_bite', targetId: 'u_v3' }]]);
  assert.equal(
    mgr.submitNightAction(code, 'u_wolf', { actionType: 'wolf_second_bite', targetId: 'u_v2' }, match.phaseStartedAt + 120).ok,
    false,
    'no second bite without frenzy'
  );
  tickPhase(mgr, code);
  tickPhase(mgr, code); // seer step times out
  assert.equal(match.phase, 'day_discussion');
  assert.equal(match.players.filter((p) => !p.isAlive).map((p) => p.id).join(), 'u_v3');
  assert.equal(match.wolfPupFrenzy, false);

  // Day 1: village lynches the pup (wolves vote like villagers)
  const at = match.phaseStartedAt + 100;
  for (const p of match.players.filter((x) => x.isAlive)) mgr.submitDayReady(code, p.id, true, at);
  assert.equal(match.phase, 'day_voting');
  for (const p of match.players.filter((x) => x.isAlive)) {
    mgr.castVote(code, p.id, p.id === 'u_pup' ? 'u_host' : 'u_pup', at + 10);
  }
  tickPhase(mgr, code);
  assert.equal(match.players.find((p) => p.id === 'u_pup')?.isAlive, false);
  assert.equal(match.phase, 'night');
  assert.equal(match.wolfPupFrenzy, true);

  // Zero-leak: wolves know about the frenzy, villagers do not
  assert.equal(mgr.getMatchViewForUser(code, 'u_wolf', match.phaseStartedAt + 150)!.wolfPupFrenzy, true);
  assert.equal(mgr.getMatchViewForUser(code, 'u_v1', match.phaseStartedAt + 150)!.wolfPupFrenzy, false);

  // Night 2: two different victims
  doNightStep(mgr, code, 'werewolf', [
    ['u_wolf', { actionType: 'wolf_bite', targetId: 'u_v1' }],
    ['u_wolf', { actionType: 'wolf_second_bite', targetId: 'u_v2' }],
  ]);
  for (let i = 0; i < 6 && match.phase === 'night'; i++) tickPhase(mgr, code);
  const dead = match.players.filter((p) => !p.isAlive).map((p) => p.id).sort();
  assert.deepEqual(dead, ['u_pup', 'u_v1', 'u_v2', 'u_v3']);
  assert.equal(match.wolfPupFrenzy, false, 'frenzy lasts a single night');
});

test('Traitor: never wakes with the pack, cannot bite, reads Villager to the Seer, and shares the wolves win (ELO)', () => {
  const code = 'RARE-TRAITOR';
  const { mgr, match } = makeRareRoleRoom(
    code,
    { u_wolf: 'werewolf', u_traitor: 'traitor', u_seer: 'seer', u_v1: 'villager' }, // wolf = host = Mayor (rng 0)
    1_702_200_000_000
  );
  // 4+ humans so the ELO table applies
  assert.equal(match.nightSchedule.some((s) => (s.key as string) === 'traitor'), false, 'no traitor night step');
  const traitorAtWolves = mgr.getMatchViewForUser(code, 'u_traitor', match.phaseStartedAt + 100)!;
  assert.equal(traitorAtWolves.isMyNightTurn, false);
  assert.equal(
    mgr.submitNightAction(code, 'u_traitor', { actionType: 'wolf_bite', targetId: 'u_v1' }, match.phaseStartedAt + 100).ok,
    false,
    'traitor must not bite'
  );
  // Pack and Traitor stay hidden from each other's roster (the Traitor does not learn the wolves)
  const wolfView = mgr.getMatchViewForUser(code, 'u_wolf', match.phaseStartedAt + 100)!;
  assert.equal(wolfView.players.find((p) => p.id === 'u_traitor')?.roleId, 'villager');
  assert.equal(traitorAtWolves.players.find((p) => p.id === 'u_wolf')?.roleId, 'villager');

  // Night 1: wolf bites v1, Seer inspects the Traitor -> Villager
  doNightStep(mgr, code, 'werewolf', [['u_wolf', { actionType: 'wolf_bite', targetId: 'u_v1' }]]);
  tickPhase(mgr, code);
  doNightStep(mgr, code, 'seer', [['u_seer', { actionType: 'seer_inspect', targetId: 'u_traitor' }]]);
  const insp = mgr.getMatchViewForUser(code, 'u_seer', match.phaseStartedAt + 150)!.mySeerInspection;
  assert.equal(insp?.isWerewolf, false);
  assert.equal(insp?.roleId, 'villager');
  tickPhase(mgr, code);

  // Day 1: wolf (Mayor x2) + Traitor lynch the Seer -> 1 biting wolf vs 1 other = parity, wolves win with the Traitor
  const at = match.phaseStartedAt + 100;
  for (const uid of ['u_wolf', 'u_traitor', 'u_seer']) mgr.submitDayReady(code, uid, true, at);
  assert.equal(match.phase, 'day_voting');
  mgr.castVote(code, 'u_wolf', 'u_seer', at + 10);
  mgr.castVote(code, 'u_traitor', 'u_seer', at + 10);
  mgr.castVote(code, 'u_seer', 'u_wolf', at + 10);
  for (let i = 0; i < 4 && (match.phase as string) !== 'game_over'; i++) tickPhase(mgr, code);
  assert.equal(match.phase as string, 'game_over');
  assert.equal(match.gameResult?.winner, 'werewolves');
  assert.ok((match.eloDeltasByPlayer?.u_traitor ?? 0) > 0, 'Traitor shares the wolves victory');
  assert.ok((match.eloDeltasByPlayer?.u_seer ?? 0) < 0);
});

test('ELO view: myEloDelta is null when the match awards no ELO (<4 real humans); myWon follows the real result either way', () => {
  // 4 humans: ELO counts. Wolf + Traitor win, Seer loses.
  const four = makeRareRoleRoom(
    'ELOV-4',
    { u_wolf: 'werewolf', u_traitor: 'traitor', u_seer: 'seer', u_v1: 'villager' },
    1_702_300_000_000
  );
  doNightStep(four.mgr, 'ELOV-4', 'werewolf', [['u_wolf', { actionType: 'wolf_bite', targetId: 'u_v1' }]]);
  tickPhase(four.mgr, 'ELOV-4');
  doNightStep(four.mgr, 'ELOV-4', 'seer', [['u_seer', { actionType: 'seer_inspect', targetId: 'u_traitor' }]]);
  tickPhase(four.mgr, 'ELOV-4');
  const at4 = four.match.phaseStartedAt + 100;
  for (const uid of ['u_wolf', 'u_traitor', 'u_seer']) four.mgr.submitDayReady('ELOV-4', uid, true, at4);
  for (const uid of ['u_wolf', 'u_traitor']) four.mgr.castVote('ELOV-4', uid, 'u_seer', at4 + 10);
  four.mgr.castVote('ELOV-4', 'u_seer', 'u_wolf', at4 + 10);
  for (let i = 0; i < 4 && (four.match.phase as string) !== 'game_over'; i++) tickPhase(four.mgr, 'ELOV-4');
  assert.equal(four.match.phase as string, 'game_over');
  const v = (uid: string) => four.mgr.getMatchViewForUser('ELOV-4', uid, at4 + 100)!.gameResult!;
  assert.ok((v('u_wolf').myEloDelta ?? 0) > 0 && v('u_wolf').myWon);
  assert.ok((v('u_traitor').myEloDelta ?? 0) > 0 && v('u_traitor').myWon);
  assert.ok((v('u_seer').myEloDelta ?? 0) < 0 && !v('u_seer').myWon);

  // A player without an ELO entry (match below 4 real humans, or they left) gets null, not +0, but myWon is still the real result.
  four.match.eloEntries = (four.match.eloEntries ?? []).filter((e) => e.userId !== 'u_wolf' && e.userId !== 'u_seer');
  assert.equal(v('u_wolf').myEloDelta, null);
  assert.equal(v('u_wolf').myWon, true);
  assert.equal(v('u_seer').myEloDelta, null);
  assert.equal(v('u_seer').myWon, false);
  assert.ok(v('u_traitor').myEloDelta !== null);
});

test('C3: a match that ends at dawn/dusk keeps its final announcement (and death film for the victim) in the game_over view', () => {
  // Dawn end: 2 wolves + 2 villagers, the pack eats a villager -> 2 vs 1 at dawn.
  const dawn = makeRareRoleRoom('C3-DAWN', { u_w1: 'werewolf', u_w2: 'werewolf', u_v1: 'villager', u_v2: 'villager' }, 1_702_500_000_000);
  doNightStep(dawn.mgr, 'C3-DAWN', 'werewolf', [
    ['u_w1', { actionType: 'wolf_bite', targetId: 'u_v1' }],
    ['u_w2', { actionType: 'wolf_bite', targetId: 'u_v1' }],
  ]);
  for (let i = 0; i < 4 && (dawn.match.phase as string) !== 'game_over'; i++) tickPhase(dawn.mgr, 'C3-DAWN');
  assert.equal(dawn.match.phase as string, 'game_over');
  const at = dawn.match.phaseStartedAt + 10;
  const dead = dawn.mgr.getMatchViewForUser('C3-DAWN', 'u_v1', at)!;
  const live = dawn.mgr.getMatchViewForUser('C3-DAWN', 'u_v2', at)!;
  assert.equal(dead.announcement?.kind, 'dawn');
  assert.ok(dead.announcement!.victims.some((v) => v.id === 'u_v1'));
  assert.ok(dead.deathCinematic, 'the victim still gets the death film before the result');
  assert.equal(live.announcement?.kind, 'dawn');

  // Dusk end: 3 humans + the lynch of the last villager-side player.
  const dusk = makeRareRoleRoom('C3-DUSK', { u_w: 'werewolf', u_s: 'seer', u_v: 'villager', u_x: 'villager' }, 1_702_600_000_000);
  doNightStep(dusk.mgr, 'C3-DUSK', 'werewolf', [['u_w', { actionType: 'wolf_bite', targetId: 'u_x' }]]);
  tickPhase(dusk.mgr, 'C3-DUSK');
  doNightStep(dusk.mgr, 'C3-DUSK', 'seer', [['u_s', { actionType: 'seer_inspect', targetId: 'u_v' }]]);
  tickPhase(dusk.mgr, 'C3-DUSK');
  const a2 = dusk.match.phaseStartedAt + 100;
  for (const uid of ['u_w', 'u_s', 'u_v']) dusk.mgr.submitDayReady('C3-DUSK', uid, true, a2);
  // wolf is Mayor (x2): lynch the seer -> wolf vs villager = parity
  dusk.mgr.castVote('C3-DUSK', 'u_w', 'u_s', a2 + 10);
  dusk.mgr.castVote('C3-DUSK', 'u_s', 'u_w', a2 + 10);
  dusk.mgr.castVote('C3-DUSK', 'u_v', 'u_s', a2 + 10);
  for (let i = 0; i < 4 && (dusk.match.phase as string) !== 'game_over'; i++) tickPhase(dusk.mgr, 'C3-DUSK');
  assert.equal(dusk.match.phase as string, 'game_over');
  assert.equal(dusk.match.gameOverAfter, 'dusk');
  const v = dusk.mgr.getMatchViewForUser('C3-DUSK', 'u_v', a2 + 200)!;
  assert.equal(v.announcement?.kind, 'dusk');
  assert.equal(v.deathCinematic, null, 'no night film after a lynch');
});

test('match view exposes the public roleDeck: same for every viewer, seat-independent, no playerId->role, unchanged by deaths', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'];
  mgr.createOrJoinRoom('DECK-01', { id: ids[0], name: 'A', avatar: '🐺', elo: 1500 }, { villageSize: 6 });
  for (const id of ids.slice(1)) mgr.createOrJoinRoom('DECK-01', { id, name: id, avatar: '🧑', elo: 1500 });
  const roles: RoleId[] = ['villager', 'werewolf', 'seer', 'villager', 'witch', 'wolf_pup'];
  const customRoles = Object.fromEntries(ids.map((id, i) => [id, roles[i]]));
  assert.equal(startPast(mgr, 'DECK-01', 'd1', { now: 1_700_000_000_000, customRoles }).ok, true);

  const expected = ['villager', 'villager', 'werewolf', 'seer', 'witch', 'wolf_pup'].sort();
  const views = ids.map((id) => mgr.getMatchViewForUser('DECK-01', id)!);
  for (const v of views) assert.deepEqual([...v.roleDeck].sort(), expected);
  assert.deepEqual(views[0].roleDeck, views[3].roleDeck, 'identical for a villager and a wolf');
  // Only role ids: serialized view must not pair a player id with a role beyond what that viewer may already see.
  const villagerView = views[0];
  assert.ok(Array.isArray(villagerView.roleDeck) && villagerView.roleDeck.every((r) => typeof r === 'string'));

  const before = JSON.stringify(villagerView.roleDeck);
  const match = mgr.getMatchState('DECK-01')!;
  match.players.find((p) => p.id === 'd5')!.isAlive = false; // witch dies
  assert.equal(JSON.stringify(mgr.getMatchViewForUser('DECK-01', 'd1')!.roleDeck), before, 'deck never shrinks on death');
});

test('Online room syncs sanitized avatarConfig (hat + cloakColor) into createOnlineMatchState for human players', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom(
    'COS-01',
    { id: 'h1', name: 'Host', avatar: '🐺', elo: 1500 },
    { villageSize: 4, avatarConfig: { hat: 'crown', cloakColor: 0x123456 } }
  );
  mgr.createOrJoinRoom(
    'COS-01',
    { id: 'g1', name: 'Guest', avatar: '🔮', elo: 1500 },
    { avatarConfig: { hat: 'invalid_hat_hack', cloakColor: 0x654321 } }
  );
  mgr.fillBots('COS-01', 'h1');
  assert.equal(startPast(mgr, 'COS-01', 'h1', { now: 1_700_000_000_000 }).ok, true);

  const view = mgr.getMatchViewForUser('COS-01', 'g1')!;
  const hostP = view.players.find((p) => p.id === 'h1')!;
  const guestP = view.players.find((p) => p.id === 'g1')!;
  assert.equal(hostP.hat, 'crown');
  assert.equal(hostP.cloakColor, 0x123456);
  // Invalid hat is sanitized back to default 'witch' while valid cloakColor is kept
  assert.equal(guestP.hat, 'witch');
  assert.equal(guestP.cloakColor, 0x654321);
});

// A match once ended on a last night the owner read as unfinished: two Wolves (one just turned) and nobody else to weigh.
for (const bite of ['u_cursed', 'u_host'] as const)
  test(`the Couple dead, three seats left: the Wolf bites ${bite === 'u_cursed' ? 'the Cursed' : 'the Villager'} and the match is over at dawn`, () => {
    const code = 'END-' + bite.toUpperCase();
    const { mgr, match } = makeRareRoleRoom(code, { u_host: 'villager', u_wolf: 'werewolf', u_cursed: 'cursed', u_cupid: 'cupid', u_love: 'villager', u_v1: 'villager' }, 1_702_000_000_000);
    for (let i = 0; i < 12 && match.phase === 'night'; i++) tickPhase(mgr, code);
    skipDayNoLynch(mgr, code);
    for (const p of match.players) {
      if (p.id === 'u_cupid') Object.assign(p, { loverId: 'u_love', isAlive: false });
      if (p.id === 'u_love') Object.assign(p, { loverId: 'u_cupid', isAlive: false });
      if (p.id === 'u_v1') p.isAlive = false;
    }
    doNightStep(mgr, code, 'werewolf', [['u_wolf', { actionType: 'wolf_bite', targetId: bite }]]);
    const seen: string[] = [];
    for (let i = 0; i < 8 && match.phase !== 'game_over'; i++) (tickPhase(mgr, code), seen.push(match.phase));
    assert.equal(match.gameResult?.winner, 'werewolves');
    assert.deepEqual(seen.filter((p) => p.startsWith('day_d') || p === 'day_voting'), [], 'no new day is opened');
  });
