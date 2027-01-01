// Rooms of up to six seats: one biting wolf, no Cupid or Hunter in the deal, no poison on the first night.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignPreferredRoleToDeck,
  BALANCE_TOLERANCE,
  canPreferRole,
  generateBalancedRoster,
  resolveNightActions,
  rosterBalance,
  witchCanPoison,
} from '../game/rules.ts';
import { buildBotAiPrompt, hasNightChoice, parseBotAiDecision, sanitizeBotAiView } from '../game/botAi.ts';
import { getContextualInteractionPrompt } from '../game/fpvCamera.ts';
import { applyStorylineRoleSetup } from '../game/smartAI.ts';
import { applyOnlineNightAction, createOnlineMatchState, openGate, tickOnlineMatchIfDue, type MatchRoomBridge } from './onlineMatchEngine.ts';
import type { RoleId } from '../types/game.ts';

// what is read here is the old scripted prompts; the brain's own are botBrain.test.ts
process.env.MASOI_BRAIN = 'old';

const isWolf = (r: RoleId) => r === 'werewolf' || r === 'wolf_pup';

test('tables of 4-6 are dealt one wolf and never Cupid or the Hunter', () => {
  for (const n of [4, 5, 6]) {
    for (let i = 0; i < 5000; i++) {
      const deck = generateBalancedRoster(n);
      assert.equal(deck.length, n);
      assert.equal(deck.filter(isWolf).length, 1, deck.join());
      assert.ok(!deck.includes('cupid') && !deck.includes('hunter'), deck.join());
      assert.ok(Math.abs(rosterBalance(deck)) <= BALANCE_TOLERANCE, `unbalanced ${rosterBalance(deck)}: ${deck.join()}`);
    }
    // A host who enables only the two barred roles still gets a full deck.
    const narrow = generateBalancedRoster(n, undefined, Math.random, ['cupid', 'hunter']);
    assert.equal(narrow.length, n);
    assert.ok(!narrow.includes('cupid') && !narrow.includes('hunter'));
  }
});

test('from seven seats up the pack and the role pool are as before', () => {
  for (const [n, wolves] of [[7, 2], [10, 2], [11, 3], [17, 4]]) {
    const seen = new Set<RoleId>();
    for (let i = 0; i < 500; i++) {
      const deck = generateBalancedRoster(n);
      assert.equal(deck.filter(isWolf).length, wolves, `${n}: ${deck.join()}`);
      deck.forEach((r) => seen.add(r));
    }
    assert.ok(seen.has('cupid') && seen.has('hunter'), `${n} seats lost a role`);
  }
});

test('a player cannot prefer Cupid or the Hunter at 4-6, and may prefer the Cursed at 6', () => {
  for (const role of ['cupid', 'hunter'] as RoleId[]) {
    for (const n of [4, 5, 6]) {
      assert.equal(canPreferRole(n, role), false);
      for (let i = 0; i < 100; i++) assert.ok(!assignPreferredRoleToDeck(generateBalancedRoster(n), role).includes(role));
    }
    assert.equal(canPreferRole(7, role), true);
  }
  assert.equal(canPreferRole(6, 'cursed'), true);
});

test('a chosen storyline cannot put Cupid back into a small deck', () => {
  assert.ok(!applyStorylineRoleSetup(generateBalancedRoster(6), 'forbidden_lovers', 6).includes('cupid'));
  assert.ok(applyStorylineRoleSetup(generateBalancedRoster(7), 'forbidden_lovers', 7).includes('cupid'));
});

test('the Witch may poison from night 2 at a small table, from night 1 at seven', () => {
  for (const n of [4, 5, 6]) {
    assert.equal(witchCanPoison(1, n), false);
    assert.equal(witchCanPoison(2, n), true);
  }
  assert.equal(witchCanPoison(1, 7), true);
});

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, avatar: '🙂', isAlive: true, roleId: (i === 0 ? 'werewolf' : i === 1 ? 'witch' : 'villager') as RoleId }));

test('the night resolver ignores a first-night poison at a small table', () => {
  for (const [n, round, dies] of [[6, 1, false], [6, 2, true], [7, 1, true]] as const) {
    const out = resolveNightActions(seats(n), { witchPoisonTargetId: 'p2' }, { roundNumber: round });
    assert.equal(!out.updatedPlayers[2].isAlive, dies, `${n} seats, night ${round}`);
    assert.equal(Boolean(out.updatedPlayers[1].hasUsedPoison), dies);
  }
});

function witchTurn(n: number) {
  const participants = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, avatar: '🙂', isHost: i === 0, isBot: i !== 1, elo: 1500, joinedAt: i }));
  const ctx: MatchRoomBridge = { hostId: 'p0', timerConfig: { nightActionSec: 45, dayDiscussSec: 75, dayVoteSec: 45 }, chatMessages: [], votes: {}, appendChat: () => {} };
  const customRoles = Object.fromEntries(seats(n).map((p) => [p.id, p.roleId]));
  const { matchState: m } = createOnlineMatchState(participants as never, ctx, { now: 0, customRoles });
  let now = 0;
  openGate(m, ctx, now);
  for (let step = 0; m.nightSchedule[m.nightStepIndex]?.key !== 'witch'; step++) {
    if (step >= 10) assert.fail(`never reached the Witch's turn: phase ${m.phase}, step ${m.nightStepIndex}`);
    tickOnlineMatchIfDue(m, ctx, (now = m.phaseEndsAt));
  }
  const act = (action: object) => applyOnlineNightAction(m, ctx, 'p1', action as never, now + 1000);
  return { m, ctx, act, now };
}

test('the Online engine refuses a first-night poison at 4-6 seats and takes it at seven', () => {
  for (const n of [4, 5, 6]) {
    const { m, act } = witchTurn(n);
    assert.equal(act({ actionType: 'witch_poison', targetId: 'p2' }).ok, false, `${n} seats`);
    assert.ok(!m.nightActions.witchPoisonTargetId);
    m.round = 2;
    assert.equal(act({ actionType: 'witch_poison', targetId: 'p2' }).ok, true);
  }
  assert.equal(witchTurn(7).act({ actionType: 'witch_poison', targetId: 'p2' }).ok, true);
});

test('a first-night Witch with nothing to do still holds her turn to the end', () => {
  const small = witchTurn(5);
  const big = witchTurn(7);
  small.m.nightActions.wolfTargetId = null;
  const ends = small.m.phaseEndsAt - small.now;
  assert.equal(ends, big.m.phaseEndsAt - big.now, 'same length as a turn with a bottle to use');
  assert.equal(small.act({ actionType: 'confirm_done' }).ok, true);
  tickOnlineMatchIfDue(small.m, small.ctx, small.m.phaseEndsAt - 1);
  assert.equal(small.m.nightSchedule[small.m.nightStepIndex].key, 'witch');
});

const witchView = (n: number, round: number, victims: string[]) =>
  sanitizeBotAiView({
    kind: 'night', step: 'witch', lang: 'en', round,
    self: { id: 'p1', roleId: 'witch' },
    players: seats(n).map((p) => ({ id: p.id, name: p.name, alive: true })),
    witch: { healLeft: true, poisonLeft: true, victims },
  })!;

test('an AI Witch is told there is no poison tonight, and asking for it anyway keeps the rest of her answer', () => {
  const view = witchView(6, 1, ['p2']);
  assert.match(buildBotAiPrompt(view).user, /poison not usable on the first night/);
  const d = parseBotAiDecision(view, '{"heal":"P3","poison":"P4"}');
  assert.ok(d && d.kind === 'night', 'the step must not be left without an answer');
  assert.deepEqual([d.heal, d.poison], ['p2', null]);
  assert.equal(hasNightChoice(witchView(6, 1, [])), false, 'nothing to ask the model about');
  assert.equal(hasNightChoice(witchView(6, 2, [])), true);
  for (const later of [witchView(6, 2, ['p2']), witchView(7, 1, ['p2'])]) {
    const ok = parseBotAiDecision(later, '{"heal":null,"poison":"P4"}');
    assert.ok(ok && ok.kind === 'night');
    assert.equal(ok.poison, 'p3');
  }
});

test('the 3D seat prompt says why the poison cannot be thrown yet', () => {
  const prompt = (poisonBarred: boolean) =>
    getContextualInteractionPrompt({
      phase: 'night', me: { id: 'me', roleId: 'witch', isAlive: true }, target: { id: 'a', name: 'A', isAlive: true },
      activePropTool: null, currentNightStep: 'witch', isPlayerAwakeAtNight: true, lang: 'en', poisonBarred,
    })!;
  assert.equal(prompt(true).canInteract, false);
  assert.match(prompt(true).detail, /Not on the first night/);
  assert.equal(prompt(false).canInteract, true);
});
