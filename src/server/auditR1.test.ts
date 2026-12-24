// Regressions from the file-by-file audit (round 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import * as E from './onlineMatchEngine.ts';
import * as R from '../game/rules.ts';
import * as A from '../game/autoGM.ts';
import { namedPrey } from '../game/chatChannels.ts';
import { appendNotebookTimelineEvent, createInitialNotebook } from '../game/agrouMechanics.ts';
import { createAIMatchBrain, generateHumanChatResponses } from '../game/smartAI.ts';
import type { RoleId } from '../types/game.ts';
import { startPast } from './testGate.ts';

const T = 1_800_000_000_000;
const P = (id: string, roleId: RoleId, x: Record<string, unknown> = {}) => ({ id, name: id, avatar: '', roleId, isAlive: true, isBot: false, ...x });
const ctx = (chat: any[] = []) => ({ hostId: 'a', timerConfig: { nightActionSec: 20, dayDiscussSec: 30, dayVoteSec: 30 }, chatMessages: chat, votes: {}, appendChat: (m: any) => chat.push(m), rng: () => 0, isPlayerConnected: () => true }) as any;
const mk = (ps: any[], c: any) => {
  const m = E.createOnlineMatchState(ps, c, { now: T, customRoles: Object.fromEntries(ps.map((p) => [p.id, p.roleId])) }).matchState;
  E.openGate(m, c, T);
  return m;
};
const step = (m: any, c: any) => {
  E.tickOnlineMatchIfDue(m, c, m.phaseEndsAt + 1);
  E.openGate(m, c, m.phaseStartedAt);
};
const to = (m: any, c: any, key: string) => { while (m.phase === 'night' && m.nightSchedule[m.nightStepIndex].key !== key) step(m, c); };
const act = (m: any, c: any, u: string, actionType: any, targetId: string | null = null) => E.applyOnlineNightAction(m, c, u, { actionType, targetId }, m.phaseStartedAt + 10);
const finishNight = (m: any, c: any) => { while (m.phase === 'night') step(m, c); };
const dead = (m: any) => m.players.filter((p: any) => !p.isAlive).map((p: any) => p.id);
const villagers = (...ids: string[]) => ids.map((id) => P(id, 'villager'));

test('a Cursed bitten tonight meets the pack only from the next night (view, room roles, wolf chat)', () => {
  const g = new RealtimeRoomManager();
  const ids = ['w', 'w2', 'c', 's', 'v1', 'v2', 'v3', 'v4'];
  ids.forEach((id, i) => g.createOrJoinRoom('PRB-01', { id, name: 'N' + id, avatar: '', elo: 1 }, i ? undefined : { villageSize: 8 }));
  const roles: Record<string, RoleId> = { w: 'werewolf', w2: 'werewolf', c: 'cursed', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager', v4: 'villager' };
  assert.ok(startPast(g, 'PRB-01', 'w', { now: T, customRoles: roles }).ok);
  const m = g.getMatchState('PRB-01')!;
  assert.ok(g.postChat('PRB-01', { id: 'x1', senderId: 'w', senderName: 'w', text: 'pack secret', timestamp: T, isWolf: true } as never).ok);
  g.submitNightAction('PRB-01', 'w', { actionType: 'wolf_bite', targetId: 'c' }, T + 1);
  while (m.phase === 'night') g.tickRoom('PRB-01', m.phaseEndsAt + 1);
  const wolfRoleOf = (viewer: string, id: string) => g.getMatchViewForUser('PRB-01', viewer)!.players.find((p) => p.id === id)!.roleId;
  assert.equal(wolfRoleOf('c', 'c'), 'werewolf');
  assert.equal(wolfRoleOf('c', 'w'), 'villager');
  assert.equal(wolfRoleOf('w', 'c'), 'villager');
  const room = g.getSanitizedRoomForUser('PRB-01', 'c')!;
  assert.equal(room.matchRoles!.w, undefined);
  assert.equal(room.chatMessages.filter((x) => x.isWolf).length, 0);
  // next night: the pack is complete
  while ((m.phase as string) !== 'night' && (m.phase as string) !== 'game_over') g.tickRoom('PRB-01', m.phaseEndsAt + 1);
  assert.equal(wolfRoleOf('c', 'w'), 'werewolf');
  assert.equal(wolfRoleOf('w', 'c'), 'werewolf');
});

test('a dead seer\'s result of the same night is not inherited by a Doppelganger bot', () => {
  const c = ctx();
  const m = mk([P('s', 'seer'), P('d', 'doppelganger', { isBot: true }), P('w', 'werewolf', { name: 'Wolfy' }), P('w2', 'werewolf'), ...villagers('v1', 'v2', 'v3', 'v4')], c);
  to(m, c, 'werewolf');
  m.nightActions.doppelgangerTargetId = 's';
  act(m, c, 'w', 'wolf_bite', 's');
  to(m, c, 'seer');
  assert.ok(act(m, c, 's', 'seer_inspect', 'w').ok);
  step(m, c);
  assert.equal(m.players[1].roleId, 'seer');
  assert.deepEqual(m.knownWolfIdsByBotSeer, []);
  assert.ok(!c.chatMessages.some((x: any) => x.senderId === 'd' && x.text.includes('Wolfy')));
});

test('an explicit human wolf pick beats an earlier wish typed in the pack channel', () => {
  const c = ctx();
  const m = mk([P('hw', 'werewolf'), P('bw', 'werewolf', { isBot: true }), ...villagers('An', 'Binh', 'Chi', 'Dung', 'Em')], c);
  m.wolfPupFrenzy = true;
  to(m, c, 'werewolf');
  c.chatMessages.push({ id: '1', senderId: 'hw', text: 'bite An', timestamp: m.phaseStartedAt + 1, isWolf: true });
  act(m, c, 'hw', 'wolf_bite', 'Binh');
  act(m, c, 'hw', 'confirm_done');
  step(m, c);
  assert.equal(m.nightActions.wolfTargetId, 'Binh');
});

test('frenzy: choosing a second target keeps the pack primary; crossed picks still give two victims', () => {
  const c = ctx();
  const m = mk([P('w1', 'werewolf'), P('w2', 'werewolf'), ...villagers('p1', 'p2', 'p3', 'p4')], c);
  m.wolfPupFrenzy = true;
  to(m, c, 'werewolf');
  act(m, c, 'w1', 'wolf_bite', 'p1');
  act(m, c, 'w2', 'wolf_bite', 'p2');
  const primary = m.nightActions.wolfTargetId;
  act(m, c, 'w2', 'wolf_second_bite', 'p3');
  assert.equal(m.nightActions.wolfTargetId, primary);
  assert.equal(m.nightActions.secondWolfTargetId, 'p3');

  const c2 = ctx();
  const k = mk([P('w1', 'werewolf'), P('w2', 'werewolf'), ...villagers('p1', 'p2', 'p3', 'p4', 'p5')], c2);
  k.wolfPupFrenzy = true;
  to(k, c2, 'werewolf');
  act(k, c2, 'w1', 'wolf_bite', 'p1');
  act(k, c2, 'w1', 'wolf_second_bite', 'p2');
  act(k, c2, 'w2', 'wolf_bite', 'p2');
  act(k, c2, 'w2', 'wolf_second_bite', 'p1');
  finishNight(k, c2);
  assert.deepEqual(dead(k).sort(), ['p1', 'p2']);
});

test('frenzy: an AI pick equal to the scripted second target still bites two', () => {
  const c = ctx();
  const m = mk([P('b1', 'werewolf', { isBot: true }), ...villagers('p1', 'p2', 'p3', 'p4', 'p5')], c);
  m.wolfPupFrenzy = true;
  to(m, c, 'werewolf');
  m.nightActions.wolfTargetId = 'p1';
  m.nightActions.secondWolfTargetId = 'p2';
  assert.ok(E.applyBotAiNightDecision(m, c, { matchId: m.matchId, round: 1, stepIndex: m.nightStepIndex }, { step: 'werewolf', target: 'p2' }));
  finishNight(m, c);
  assert.deepEqual(dead(m).sort(), ['p1', 'p2']);
});

test('a second Cupid pair replaces the first one completely', () => {
  const ps = [P('a', 'villager', { loverId: 'b' }), P('b', 'villager', { loverId: 'a' }), ...villagers('c', 'd'), P('cu', 'cupid'), P('w', 'werewolf'), P('s', 'seer')];
  const r = R.resolveNightActions(ps, { cupidLovers: ['c', 'd'], wolfTargetId: 'a' }, { roundNumber: 1 });
  assert.deepEqual(r.result.killedPlayerIds, ['a']);
  assert.equal(r.updatedPlayers.find((p) => p.id === 'b')!.loverId, undefined);
});

test('pack wish: a negated name is not the proposed victim', () => {
  const ps = [P('hw', 'werewolf'), ...villagers('An', 'Binh')];
  for (const t of ['đừng cắn An, cắn Binh', 'do not bite An, bite Binh', "don't kill An. Binh"]) assert.equal(namedPrey(t, ps)?.id, 'Binh', t);
  assert.equal(namedPrey('bite An', ps)?.id, 'An');
  assert.equal(namedPrey('đừng cắn An', ps), null);
});

test('all abstain is not announced as a tie', () => {
  const c = ctx();
  const m = mk([P('a', 'werewolf'), ...villagers('b', 'd', 'e', 'f')], c);
  finishNight(m, c);
  while (m.phase !== 'day_voting') step(m, c);
  step(m, c);
  for (const d of [m.duskAnnouncementByLang!.vi!, m.duskAnnouncementByLang!.en!]) {
    assert.doesNotMatch(`${d.headline} ${d.gmQuote} ${d.spokenNarration} ${d.chatMessageText}`, /hòa|tied/i);
  }
});

test('accusing a bot by its name without the (Bot) suffix is read', () => {
  const ps = [P('h', 'villager', { name: 'Huy' }), P('b', 'werewolf', { name: 'Lan Anh (Bot)', isBot: true })];
  assert.deepEqual(A.extractChatVoteSignals([{ senderId: 'h', text: 'Tôi nghi Lan Anh là sói' }], ps).suspectsByVoter.h, ['b']);
});

test('cold restart shifts the staggered bot votes with the phase clock', () => {
  const g = new RealtimeRoomManager();
  g.createOrJoinRoom('PRB-13', { id: 'h', name: 'h', avatar: '', elo: 1 }, { villageSize: 8 });
  g.fillBots('PRB-13', 'h');
  const ids = g.getRoom('PRB-13')!.participants.map((p) => p.id);
  assert.ok(startPast(g, 'PRB-13', 'h', { now: Date.now(), customRoles: Object.fromEntries(ids.map((x, i) => [x, (i === 1 ? 'werewolf' : 'villager') as RoleId])) }).ok);
  const m = g.getMatchState('PRB-13')!;
  while (m.phase !== 'day_voting') g.tickRoom('PRB-13', m.phaseEndsAt + 1);
  const t0 = m.phaseStartedAt;
  const snap = JSON.parse(JSON.stringify(g.exportAllSnapshots()));
  snap[0].room.updatedAt = t0;
  const g2 = new RealtimeRoomManager();
  g2.importAllSnapshots(snap, t0 + 60_000, t0);
  g2.tickRoom('PRB-13', t0 + 60_001);
  assert.equal(g2.getMatchState('PRB-13')!.dayVotes.length, 0);
});

test('game over reason follows the viewer language', () => {
  const c = ctx();
  const m = mk([P('a', 'werewolf'), ...villagers('b', 'd', 'e')], c);
  finishNight(m, c);
  while (m.phase !== 'day_voting') step(m, c);
  for (const p of m.players) if (p.isAlive && p.id !== 'a') E.applyOnlineDayVote(m, c, p.id, 'a', m.phaseStartedAt + 1);
  while ((m.phase as string) !== 'game_over') step(m, c);
  const vi = E.buildPlayerMatchView(m, 'b', T, 'vi').gameResult!.reason;
  const en = E.buildPlayerMatchView(m, 'b', T, 'en').gameResult!.reason;
  assert.notEqual(en, vi);
  assert.doesNotMatch(en, /Sói|Làng/);
});

test('an accused scripted bot words its defence the same whether it is a wolf or a villager', () => {
  const said = (roleId: RoleId) => {
    const ps = [P('h', 'villager', { name: 'Huy' }), P('b', roleId, { name: 'Lan', isBot: true }), P('x', 'villager', { name: 'Minh', isBot: true })];
    const out = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const brain = createAIMatchBrain(ps, 'classic_deduction', 'h', () => 0.3);
      let seed = i + 1;
      for (const beat of generateHumanChatResponses(brain, 'Lan là sói!', ps, 1, 'vi', () => (seed = (seed * 48271) % 2147483647) / 2147483647)) if (beat.speakerId === 'b') out.add(beat.text);
    }
    return [...out].sort();
  };
  assert.ok(said('villager').length > 0);
  assert.deepEqual(said('werewolf'), said('villager'));
});

test('notebook timeline ids stay unique past the 25-entry cap', () => {
  let n = createInitialNotebook();
  for (let i = 0; i < 40; i++) n = appendNotebookTimelineEvent(n, { round: 1, phaseLabel: '', text: `${i}`, tone: 'info' });
  assert.equal(new Set(n.timeline.map((t) => t.id)).size, n.timeline.length);
});
