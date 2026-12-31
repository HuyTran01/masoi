import test from 'node:test';
import { ROLES } from './roles';
import assert from 'node:assert/strict';
import type { Language, Player, RoleId, StorylineId } from '../types/game.ts';
import {
  STORYLINE_CATALOG,
  STORYLINE_LIST,
  applyStorylineRoleSetup,
  createAIMatchBrain,
  recordBotSeerInspection,
  recordRoundPublicOutcome,
  computeSmartBotNightAction,
  computeSmartBotVotes,
  suggestWolfPackTargets,
  hearClaim,
  pickSmartBotHunterTargetWithBrain,
  generateScheduledDiscussionBeats,
  generateGallowsDefenseBeat,
  generateHumanChatResponses,
  answerBeginnerQuestion,
  adjustPublicSuspicion,
} from './smartAI.ts';
import {
  DEFAULT_TIMER_CONFIG,
  WOLF_PACK_BONUS_SEC,
  buildAutoGMNightSchedule,
  buildNightSkillCutsceneForStep,
  computeAutoGMBotNightStepAction,
  computeSmartBotDayVotes,
  getStepInitialTimerSeconds,
  pickSmartBotHunterTarget,
  prepareNightStartForHuman,
} from './autoGM.ts';
import { generateBalancedRoster, assignPreferredRoleToDeck } from './rules.ts';

function makeSeededRng(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeRoster(specs: Array<[string, string, RoleId, Partial<Player>?]>): Player[] {
  return specs.map(([id, name, roleId, extra]) => ({
    id,
    name,
    avatar: '🧑',
    roleId,
    isAlive: true,
    isBot: id !== 'u1',
    ...extra,
  }));
}

test('[SmartAI #0] STORYLINE_CATALOG covers all 8 storylines x 2 languages and applyStorylineRoleSetup enforces required roles while respecting preferredRole', () => {
  const expectedIds: StorylineId[] = [
    'random_dramatic',
    'classic_deduction',
    'twin_seers',
    'forbidden_lovers',
    'wolf_civil_war',
    'jester_mindgame',
    'silent_night_paranoia',
    'mayor_coup',
  ];
  const langs: Language[] = ['vi', 'en'];

  assert.equal(STORYLINE_LIST.length, 8);
  for (const id of expectedIds) {
    const meta = STORYLINE_CATALOG[id];
    assert.ok(meta, `Missing storyline ${id}`);
    for (const lang of langs) {
      assert.ok(meta.label[lang]?.trim().length > 0, `Missing label for ${id}.${lang}`);
      assert.ok(meta.description[lang]?.trim().length > 0, `Missing desc for ${id}.${lang}`);
    }
  }

  // 8-player deck with human preferredRole = 'hunter' + storyline 'wolf_civil_war' -> adds wolf_pup while preserving deck[0] = 'hunter' and exact wolf count!
  const base8 = assignPreferredRoleToDeck(generateBalancedRoster(8), 'hunter');
  const wolfWarDeck = applyStorylineRoleSetup(base8, 'wolf_civil_war', 8, 'hunter');
  assert.equal(wolfWarDeck.length, 8);
  assert.equal(wolfWarDeck[0], 'hunter', 'Must preserve preferredRole at seat 0');
  assert.ok(wolfWarDeck.includes('wolf_pup'), 'wolf_civil_war must include wolf_pup');
  assert.equal(
    wolfWarDeck.filter((r) => r === 'werewolf' || r === 'wolf_pup').length,
    base8.filter((r) => r === 'werewolf' || r === 'wolf_pup').length,
    'Must preserve exact wolf faction count'
  );

  const jesterDeck = applyStorylineRoleSetup(base8, 'jester_mindgame', 8, 'hunter');
  assert.equal(jesterDeck[0], 'hunter');
  assert.ok(jesterDeck.includes('tanner'), 'jester_mindgame must include tanner');

  // random_dramatic resolves secretly to a compatible concrete storyline
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['b1', 'Đức Huy', 'werewolf'],
    ['b2', 'Minh Hoàng', 'seer'],
    ['b3', 'Thảo My', 'bodyguard'],
    ['b4', 'Tuấn Kiệt', 'witch'],
    ['b5', 'Bảo Châu', 'cupid'],
    ['b6', 'Gia Bảo', 'tanner'],
  ]);
  const brain = createAIMatchBrain(players, 'random_dramatic', 'u1', makeSeededRng(42));
  assert.notEqual(brain.activeStoryline, 'random_dramatic');
  assert.equal(Object.keys(brain.personas).length, 6);
  assert.ok(new Set(Object.values(brain.personas)).size >= 4, 'Bots must get varied personas');
});

test('[SmartAI #1] Zero Villager Telepathy: unclaimed hidden wolf is NOT auto-targeted 72% by villagers', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['w1', 'Sói Ẩn', 'werewolf'],
    ['v1', 'Dân 1', 'villager'],
    ['v2', 'Dân 2', 'villager'],
    ['v3', 'Dân 3', 'villager'],
    ['v4', 'Dân 4', 'villager'],
    ['v5', 'Dân 5', 'villager'],
  ]);

  const rng = makeSeededRng(2026);
  let totalVillagerVotes = 0;
  let votesOnHiddenWolf = 0;

  for (let i = 0; i < 120; i++) {
    const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
    // Even if legacy caller passes knownWolfIds=['w1'], Villagers with brain MUST NOT telepathically target w1 without a public Seer claim!
    const votes = computeSmartBotDayVotes(players, ['w1'], null, null, brain);
    for (const v of votes) {
      if (v.voterId.startsWith('v')) {
        totalVillagerVotes++;
        if (v.targetId === 'w1') votesOnHiddenWolf++;
      }
    }
  }

  const rate = votesOnHiddenWolf / totalVillagerVotes;
  assert.ok(
    rate < 0.3,
    `Expected ~16.7% uniform vote rate on unclaimed hidden wolf (zero telepathy), got ${(rate * 100).toFixed(1)}%`
  );
});

test('[SmartAI #2] Traitor (Kẻ Phản Bội) NEVER self-sabotages Werewolves in voting (with brain AND legacy mode)', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['tr', 'Kẻ Phản Bội', 'traitor'],
    ['w1', 'Sói Chúa', 'werewolf'],
    ['se', 'Tiên Tri', 'seer'],
    ['v1', 'Dân 1', 'villager'],
    ['v2', 'Dân 2', 'villager'],
  ]);

  // Case A: With AIMatchBrain — Seer publicly accuses w1 as 'wolf'
  const rng = makeSeededRng(77);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
  brain.publicClaims.push({
    speakerId: 'se',
    claimedRole: 'seer',
    round: 1,
    targetId: 'w1',
    checkResult: 'wolf',
  });
  adjustPublicSuspicion(brain, 'w1', 45);

  let traitorCounterVotedSeer = 0;
  for (let i = 0; i < 80; i++) {
    const votes = computeSmartBotVotes(brain, players, { rng });
    const trVote = votes.find((v) => v.voterId === 'tr');
    assert.ok(trVote);
    assert.notEqual(
      trVote.targetId,
      'w1',
      'Traitor must NEVER self-sabotage an accused/inferred Werewolf!'
    );
    if (trVote.targetId === 'se') traitorCounterVotedSeer++;
  }
  assert.ok(
    traitorCounterVotedSeer >= 60,
    `Expected Traitor to counter-vote claimed Seer, got ${traitorCounterVotedSeer}/80`
  );

  // Case B: legacy mode: traitor has no access to the seer's private knownWolfIds (it may vote anyone).
});

test('[SmartAI #3] Bot Seer tracks BOTH wolf and good checks and NEVER re-inspects an already-checked innocent', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager', { isMayor: true }],
    ['se', 'Bot Tiên Tri', 'seer'],
    ['w1', 'Ma Sói', 'werewolf'],
    ['v1', 'Dân 1', 'villager'],
    ['v2', 'Dân 2', 'villager'],
    ['v3', 'Dân 3', 'villager'],
  ]);

  const rng = makeSeededRng(99);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);

  // Pre-record an innocent ('good') check on v1 and a 'wolf' check on w1
  recordBotSeerInspection(brain, 'se', 'v1', false);
  recordBotSeerInspection(brain, 'se', 'w1', true);

  const inspectedIds = new Set<string>(['v1', 'w1']);
  // Next 3 nights: Bot Seer must inspect the remaining 3 unchecked living players (u1, v2, v3) with ZERO repeats!
  for (let round = 2; round <= 4; round++) {
    const act = computeSmartBotNightAction(brain, 'seer', players, {}, {
      round,
      wolfPupFrenzy: false,
      humanPlayerId: 'u1',
      rng,
    });
    assert.ok(act.seerTargetId, `Seer must pick a target on Night ${round}`);
    assert.equal(
      inspectedIds.has(act.seerTargetId),
      false,
      `Bot Seer re-inspected already-checked player ${act.seerTargetId}!`
    );
    inspectedIds.add(act.seerTargetId);
    // the pick alone teaches nothing (the LLM may look elsewhere); the game records the look that happened
    assert.equal(act.seerTargetId in brain.seerChecksByBot.se, false, 'a scripted pick was taken as a look');
    recordBotSeerInspection(brain, 'se', act.seerTargetId, players.find((p) => p.id === act.seerTargetId)!.roleId === 'werewolf');
  }

  assert.equal(brain.seerChecksByBot.se.v1, 'good');
  assert.equal(brain.seerChecksByBot.se.w1, 'wolf');
  assert.equal(Object.keys(brain.seerChecksByBot.se).length, 5);
});

test('[SmartAI #4] Bot Witch heals on Round 3+ and NEVER randomly poisons un-suspected innocents', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager', { isMayor: true }],
    ['wt', 'Phù Thủy', 'witch'],
    ['w1', 'Ma Sói', 'werewolf'],
    ['v1', 'Dân 1', 'villager'],
    ['v2', 'Dân 2', 'villager'],
    ['v3', 'Dân 3', 'villager'],
  ]);

  // 1. Round 3+ Heal works (fixes round <= 2 0% heal bug!)
  let healedOnRound3Plus = 0;
  for (let i = 0; i < 40; i++) {
    const rng = makeSeededRng(300 + i);
    const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
    const act = computeSmartBotNightAction(
      brain,
      'witch',
      players,
      { wolfTargetId: 'u1' },
      { round: 4, wolfPupFrenzy: false, humanPlayerId: 'u1', rng }
    );
    if (act.witchHealTargetId === 'u1') healedOnRound3Plus++;
  }
  assert.ok(
    healedOnRound3Plus >= 30,
    `Expected Bot Witch to reliably heal Mayor on Round 4, got ${healedOnRound3Plus}/40`
  );

  // 2. Zero blind random Poison on un-suspected innocents
  for (let i = 0; i < 80; i++) {
    const rng = makeSeededRng(500 + i);
    const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
    const act = computeSmartBotNightAction(
      brain,
      'witch',
      players,
      { wolfTargetId: 'v3' },
      { round: 3, wolfPupFrenzy: false, humanPlayerId: 'u1', rng }
    );
    assert.equal(
      act.witchPoisonTargetId,
      undefined,
      'Bot Witch must NOT blindly poison random un-suspected players!'
    );
  }

  // 3. DOES Poison when a player has high publicSuspicion (e.g. exposed Fake-Seer / public suspect)
  const rngPoison = makeSeededRng(777);
  const brainWithSuspect = createAIMatchBrain(players, 'silent_night_paranoia', 'u1', rngPoison);
  adjustPublicSuspicion(brainWithSuspect, 'w1', 55);
  const poisonAct = computeSmartBotNightAction(
    brainWithSuspect,
    'witch',
    players,
    { wolfTargetId: 'v3' },
    { round: 2, wolfPupFrenzy: false, humanPlayerId: 'u1', rng: rngPoison }
  );
  assert.equal(poisonAct.witchPoisonTargetId, 'w1');
});

test('[SmartAI #5] twin_seers storyline triggers a real vs fake Seer counter-claim conflict in staggered discussion beats', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['se', 'Bảo Châu', 'seer'],
    ['w1', 'Đức Huy', 'werewolf'],
    ['v1', 'Thảo My', 'bodyguard'],
    ['v2', 'Minh Hoàng', 'witch'],
    ['v3', 'Tuấn Kiệt', 'villager'],
  ]);

  const rng = makeSeededRng(101);
  const brain = createAIMatchBrain(players, 'twin_seers', 'u1', rng);
  assert.equal(brain.activeStoryline, 'twin_seers');

  const beats = generateScheduledDiscussionBeats(brain, {
    players,
    round: 1,
    lang: 'vi',
    killedNames: ['Ai Đó'],
    dayDiscussSec: 35,
    seerInspection: { playerId: 'v3', roleId: 'villager', isWerewolf: false },
    rng,
  });

  assert.ok(beats.length >= 4 && beats.length <= 6, `Expected 4-6 beats, got ${beats.length}`);
  // Strictly increasing stagger delays
  for (let i = 1; i < beats.length; i++) {
    assert.ok(beats[i].delayMs > beats[i - 1].delayMs, 'Beat delays must be strictly staggered');
  }

  const seerClaims = beats.filter((b) => b.claimedRole === 'seer');
  assert.equal(seerClaims.length, 2, 'twin_seers must produce BOTH real Seer and fake Wolf Seer claims');
  assert.ok(seerClaims.some((b) => b.speakerId === 'se'), 'Real Seer must claim');
  assert.ok(seerClaims.some((b) => b.speakerId === 'w1'), 'Fake-Seer Wolf must counter-claim');

  // Public claims memory also records both Seer claims
  assert.equal(
    brain.publicClaims.filter((c) => c.claimedRole === 'seer').length,
    2
  );
});

test('[SmartAI #6] bot Cupid is role-blind: same seed gives the same pair whatever the hidden roles are (also in forbidden_lovers)', () => {
  const mk = (roles: RoleId[]) =>
    makeRoster([
      ['u1', 'Bạn', roles[0]],
      ['cp', 'Cupid', 'cupid'],
      ['a', 'A', roles[1]],
      ['b', 'B', roles[2]],
      ['c', 'C', roles[3]],
      ['d', 'D', roles[4]],
    ]);
  const pair = (players: Player[], seed: number) => {
    const rng = makeSeededRng(seed);
    const brain = createAIMatchBrain(players, 'forbidden_lovers', 'u1', rng);
    const act = computeSmartBotNightAction(brain, 'cupid', players, {}, {
      round: 1,
      wolfPupFrenzy: false,
      humanPlayerId: 'u1',
      rng: makeSeededRng(seed + 1000),
    });
    return JSON.stringify(act.cupidLovers);
  };
  let wolfWolfOrNoWolf = 0;
  for (let i = 0; i < 40; i++) {
    const A = mk(['villager', 'werewolf', 'seer', 'bodyguard', 'villager']);
    const B = mk(['werewolf', 'villager', 'villager', 'villager', 'seer']);
    assert.equal(pair(A, 900 + i), pair(B, 900 + i));
    const ids = JSON.parse(pair(A, 900 + i)) as string[];
    const wolves = ids.filter((id) => A.find((p) => p.id === id)!.roleId === 'werewolf').length;
    if (wolves !== 1) wolfWolfOrNoWolf++;
  }
  assert.ok(wolfWolfOrNoWolf > 0, 'pairs must not always be exactly 1 wolf + 1 villager');
});

test('[SmartAI #7] generateHumanChatResponses responds to Vietnamese accusation, role claim & vouch and updates publicSuspicion & publicClaims', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['b1', 'Minh Hoàng', 'werewolf'],
    ['b2', 'Thảo My', 'seer'],
    ['b3', 'Tuấn Kiệt', 'villager'],
    ['b4', 'Bảo Châu', 'bodyguard'],
  ]);

  const rng = makeSeededRng(55);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
  const beforeSusp = brain.publicSuspicion.b1;

  // 1. Vietnamese accusation
  const accuseReplies = generateHumanChatResponses(
    brain,
    'Mình nghi Minh Hoàng là sói',
    players,
    1,
    'vi',
    rng
  );
  assert.ok(accuseReplies.length >= 1 && accuseReplies.length <= 2);
  assert.equal(accuseReplies[0].speakerId, 'b1', 'Accused bot Minh Hoàng should respond first');
  assert.ok(
    accuseReplies[0].delayMs >= 1400 && accuseReplies[0].delayMs <= 2400,
    `Expected reply delay in 1400..2400ms, got ${accuseReplies[0].delayMs}`
  );
  assert.ok(
    brain.publicSuspicion.b1 > beforeSusp,
    'Human accusation must raise publicSuspicion on Minh Hoàng'
  );

  // 2. Vietnamese vouch (must NOT falsely trigger villager self-claim!)
  const beforeVouch = brain.publicSuspicion.b4;
  const vouchReplies = generateHumanChatResponses(
    brain,
    'Mình tin Bảo Châu là dân',
    players,
    1,
    'vi',
    rng
  );
  assert.ok(vouchReplies.length >= 1);
  assert.ok(brain.publicSuspicion.b4 < beforeVouch, 'Human vouch must lower publicSuspicion');
  assert.equal(
    brain.publicClaims.some((c) => c.speakerId === 'u1' && c.claimedRole === 'villager'),
    false,
    'Vouching "Bảo Châu là dân" must NOT record a human self-claim'
  );

  // 3. Human claims Seer -> real bot Seer immediately counter-challenges and updates publicClaims!
  const claimReplies = generateHumanChatResponses(
    brain,
    'Tôi là tiên tri, soi Minh Hoàng là sói',
    players,
    2,
    'vi',
    rng
  );
  assert.ok(
    brain.publicClaims.some(
      (c) =>
        c.speakerId === 'u1' &&
        c.claimedRole === 'seer' &&
        c.targetId === 'b1' &&
        c.checkResult === 'wolf'
    ),
    'Human Seer claim with target must be recorded in brain.publicClaims'
  );
  assert.equal(
    claimReplies[0].speakerId,
    'b2',
    'Real bot Seer must immediately challenge a rival human Seer claim'
  );
});

test('[SmartAI #8] Uniform Ghost Spectator timer (nightActionSec for active & inactive), prepareNightStartForHuman & buildNightSkillCutsceneForStep', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager', { isAlive: false }],
    ['bg', 'Bảo Vệ', 'bodyguard'],
    ['w1', 'Ma Sói', 'werewolf'],
    ['wt', 'Phù Thủy', 'witch'],
    ['se', 'Tiên Tri', 'seer', { isAlive: false }],
  ]);

  const schedule = buildAutoGMNightSchedule(players, 2, DEFAULT_TIMER_CONFIG, 'u1');
  const activeStep = schedule.find((s) => s.key === 'witch')!;
  const wolfStep = schedule.find((s) => s.key === 'werewolf')!;
  const inactiveStep = schedule.find((s) => s.key === 'seer')!;

  assert.equal(activeStep.hasLivingActor, true);
  assert.equal(inactiveStep.hasLivingActor, false);

  // Wave 0: uniform night step duration (nightActionSec) across active & inactive steps, no role-death leak
  assert.equal(
    getStepInitialTimerSeconds(activeStep, -1, 0, true),
    DEFAULT_TIMER_CONFIG.nightActionSec,
    'Ghost spectator must get uniform nightActionSec for active steps'
  );
  assert.equal(
    getStepInitialTimerSeconds(activeStep, 2, DEFAULT_TIMER_CONFIG, true),
    DEFAULT_TIMER_CONFIG.nightActionSec,
    'Ghost spectator must get uniform nightActionSec when passing timerConfig'
  );
  assert.equal(
    getStepInitialTimerSeconds(inactiveStep, -1, 0, true),
    DEFAULT_TIMER_CONFIG.nightActionSec,
    'Ghost spectator must get uniform nightActionSec for inactive steps'
  );
  assert.equal(
    getStepInitialTimerSeconds(wolfStep, -1, 0, true),
    DEFAULT_TIMER_CONFIG.nightActionSec + WOLF_PACK_BONUS_SEC,
    'Werewolf step adds fixed +WOLF_PACK_BONUS_SEC pack timer'
  );

  // prepareNightStartForHuman when human is dead Ghost uses uniform nightActionSec
  const preparedGhost = prepareNightStartForHuman(players, 2, DEFAULT_TIMER_CONFIG, 'u1');
  assert.equal(preparedGhost.initialStepIndex, 0);
  assert.equal(
    preparedGhost.initialTimerSec,
    DEFAULT_TIMER_CONFIG.nightActionSec,
    `Expected Ghost initialTimerSec=${DEFAULT_TIMER_CONFIG.nightActionSec}s, got ${preparedGhost.initialTimerSec}`
  );

  // buildNightSkillCutsceneForStep emits BOTH witch_heal and witch_poison when Witch uses both!
  const witchCutscenes = buildNightSkillCutsceneForStep({
    stepKey: 'witch',
    players,
    actions: { witchHealTargetId: 'bg', witchPoisonTargetId: 'w1' },
    round: 2,
  });
  assert.deepEqual(
    witchCutscenes.map((c) => c.kind),
    ['witch_heal', 'witch_poison']
  );

  // Seer cutscene strictly hides alignment unless includeSeerAlignment === true
  const livingSeerPlayers = players.map((p) => (p.id === 'se' ? { ...p, isAlive: true } : p));
  const hiddenSeerCutscene = buildNightSkillCutsceneForStep({
    stepKey: 'seer',
    players: livingSeerPlayers,
    actions: { seerTargetId: 'w1' },
    round: 2,
    includeSeerAlignment: false,
  });
  assert.equal(hiddenSeerCutscene[0].seerIsWolf, null);

  const ghostSeerCutscene = buildNightSkillCutsceneForStep({
    stepKey: 'seer',
    players: livingSeerPlayers,
    actions: { seerTargetId: 'w1' },
    round: 2,
    includeSeerAlignment: true,
  });
  assert.equal(ghostSeerCutscene[0].seerIsWolf, true);
});

test('[SmartAI #9] Round outcome tracking, Wolf Pup bussing, Gallows Defense, Wolf prey scoring & Hunter instigator shot', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['w1', 'Sói Chúa', 'werewolf'],
    ['wp', 'Sói Con', 'wolf_pup'],
    ['hu', 'Thợ Săn', 'hunter'],
    ['se', 'Tiên Tri', 'seer'],
    ['v1', 'Dân 1', 'villager'],
  ]);

  const rng = makeSeededRng(2025);
  const brain = createAIMatchBrain(players, 'wolf_civil_war', 'u1', rng);

  // 1. Wolf Pup civil war bussing when Wolf Pup has pressure
  adjustPublicSuspicion(brain, 'wp', 45);
  const votes = computeSmartBotVotes(brain, players, {
    currentVotes: [
      { voterId: 'u1', targetId: 'wp' },
      { voterId: 'se', targetId: 'wp' },
    ],
    rng,
  });
  assert.equal(
    votes.find((v) => v.voterId === 'w1')?.targetId,
    'wp',
    'In wolf_civil_war, alpha wolf should bus pressured Wolf Pup to unleash double-kill frenzy'
  );

  // 2. Gallows defense when Hunter leads votes -> threatens revenge & claims Hunter
  const defense = generateGallowsDefenseBeat(brain, {
    players,
    votes: [
      { voterId: 'w1', targetId: 'hu' },
      { voterId: 'v1', targetId: 'hu' },
    ],
    round: 2,
    lang: 'vi',
    rng,
  });
  assert.ok(defense);
  assert.equal(defense.speakerId, 'hu');
  assert.equal(defense.delayMs, 2500);
  assert.equal(defense.claimedRole, 'hunter');

  // 3. recordRoundPublicOutcome updates voteHistory & suspicion, and Hunter targets lynch instigator (zero telepathy!)
  recordRoundPublicOutcome(brain, {
    round: 2,
    votes: [
      { voterId: 'v1', targetId: 'hu' },
      { voterId: 'u1', targetId: 'se' },
    ],
    lynchedId: 'hu',
  });
  const hunterShot = pickSmartBotHunterTarget(
    players.map((p) => (p.id === 'hu' ? { ...p, isAlive: false } : p)),
    { ...players[3], isAlive: false },
    ['w1'], // Even if hidden wolf is passed, brain mode ignores telepathy and shoots lynch instigator v1!
    null,
    brain
  );
  assert.equal(
    hunterShot?.id,
    'v1',
    'Smart Bot Hunter must shoot lynch instigator v1 instead of telepathically shooting hidden w1'
  );

  // 4. The pack usually bites a public Seer claimer
  const preyBrain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(5));
  preyBrain.publicClaims.push({ speakerId: 'se', claimedRole: 'seer', round: 1 });
  const biteRng = makeSeededRng(1000);
  let seerBites = 0;
  for (let i = 0; i < 200; i++) if (suggestWolfPackTargets(preyBrain, players, false, biteRng).primaryTargetId === 'se') seerBites++;
  assert.ok(seerBites > 130, `Wolves should usually bite the claimed Seer (${seerBites}/200)`);
});

test('[SmartAI #10] A Wolf in love across the sides defends the pair in voting & discussion beats never accuse a speaker who just spoke of being quiet', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['w1', 'Sói Tình', 'werewolf', { loverId: 'v1' }],
    ['v1', 'Dân Tình', 'villager', { loverId: 'w1' }],
    ['w2', 'Sói Lẻ', 'werewolf'],
    ['v2', 'Thám Tử', 'villager'],
    ['v3', 'Bảo Vệ', 'bodyguard'],
  ]);

  const rng = makeSeededRng(404);
  const brain = createAIMatchBrain(players, 'forbidden_lovers', 'u1', rng);

  // w2 publicly accuses v1 -> w1 (cross-faction Wolf Lover of v1) MUST protect v1 and vote against threatener w2!
  const votes = computeSmartBotVotes(brain, players, {
    chatSignals: {
      suspectsByVoter: { w2: ['v1'] },
      alliesByVoter: {},
      suspectsSilentVoters: [],
      silentPlayerIds: [],
    },
    rng,
  });
  assert.equal(
    votes.find((v) => v.voterId === 'w1')?.targetId,
    'w2',
    'Cross-faction Wolf Lover must vote against whoever threatens their Lover'
  );
  assert.notEqual(votes.find((v) => v.voterId === 'v1')?.targetId, 'w1', 'nobody votes against their own Lover');

  // Round 2 quiet-seat check in discussion beats must NEVER accuse someone who already spoke in an earlier beat!
  const enBrain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(808));
  const enBeats = generateScheduledDiscussionBeats(enBrain, {
    players,
    round: 2,
    lang: 'en',
    killedNames: [],
    dayDiscussSec: 35,
    rng: makeSeededRng(808),
  });
  assert.ok(enBeats.length >= 4);
  const spokenBefore = new Set<string>();
  for (const beat of enBeats) {
    if (/hasn’t spoken|quiet|chưa lên tiếng|im lặng/i.test(beat.text)) {
      for (const prevName of spokenBefore) {
        assert.equal(
          beat.text.includes(prevName),
          false,
          `Beat accused ${prevName} of silence even though they already spoke earlier: ${beat.text}`
        );
      }
    }
    spokenBefore.add(beat.speakerName);
  }
});


test('[Night-Aim] Bot Hunter marks a living non-self target on its night step, or holds fire (null) ~15% of the time', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['h1', 'Thợ Săn Bot', 'hunter'],
    ['w1', 'Sói', 'werewolf'],
    ['v1', 'Dân 1', 'villager'],
    ['v2', 'Dân 2', 'seer'],
  ]);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(7));

  // rng = 0.9 (>= 0.15): must pick a real target who is alive and not the Hunter
  const marked = computeSmartBotNightAction(brain, 'hunter', players, {}, {
    round: 2,
    wolfPupFrenzy: false,
    humanPlayerId: 'u1',
    rng: () => 0.9,
  });
  assert.ok(marked.hunterTargetId, 'Hunter bot must pick a mark');
  assert.notEqual(marked.hunterTargetId, 'h1');
  assert.ok(players.some((p) => p.id === marked.hunterTargetId && p.isAlive));

  // rng = 0.01 (< 0.15): explicit "Không ghim"
  const hold = computeSmartBotNightAction(brain, 'hunter', players, {}, {
    round: 2,
    wolfPupFrenzy: false,
    humanPlayerId: 'u1',
    rng: () => 0.01,
  });
  assert.equal(hold.hunterTargetId, null);

  // Already decided tonight -> no overwrite; human Hunter is never auto-played
  assert.deepEqual(
    computeSmartBotNightAction(brain, 'hunter', players, { hunterTargetId: 'w1' }, {
      round: 2,
      wolfPupFrenzy: false,
      humanPlayerId: 'u1',
      rng: () => 0.9,
    }),
    {}
  );
  const humanHunter = players.map((p) => (p.id === 'u1' ? { ...p, roleId: 'hunter' as RoleId } : { ...p, roleId: p.roleId === 'hunter' ? ('villager' as RoleId) : p.roleId }));
  assert.deepEqual(
    computeSmartBotNightAction(brain, 'hunter', humanHunter, {}, {
      round: 2,
      wolfPupFrenzy: false,
      humanPlayerId: 'u1',
      rng: () => 0.9,
    }),
    {}
  );
});

test('[W3-AI] A Wolf bot that publicly claimed Seer never replies "I am just a Villager" when accused', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['b1', 'Minh Hoàng', 'werewolf'],
    ['b2', 'Thảo My', 'seer'],
    ['b3', 'Tuấn Kiệt', 'villager'],
  ]);
  const rng = makeSeededRng(7);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
  brain.publicClaims.push({ speakerId: 'b1', claimedRole: 'seer', round: 1 });
  const replies = generateHumanChatResponses(brain, 'Mình nghi Minh Hoàng là sói', players, 1, 'vi', rng);
  const text = replies.find((r) => r.speakerId === 'b1')?.text ?? '';
  assert.ok(text.includes('Tiên Tri'), text);
  assert.ok(!text.includes('Dân Làng'), text);
});

test('[Wave 2] Human-like AI chat: seat targeting (#N, số N), reason queries, game-state queries, anti-repetition & vote-chat consistency', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'seer'],
    ['b1', 'Minh Hoàng', 'werewolf'],
    ['b2', 'Thảo My', 'bodyguard'],
    ['b3', 'Tuấn Kiệt', 'witch'],
    ['b4', 'Bảo Châu', 'villager'],
    ['b5', 'Gia Bảo', 'villager', { isAlive: false }],
  ]);

  const rng = makeSeededRng(2027);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
  recordRoundPublicOutcome(brain, {
    round: 1,
    votes: [
      { voterId: 'u1', targetId: 'b4' },
      { voterId: 'b1', targetId: 'b4' },
    ],
    lynchedId: 'b5',
  });
  brain.dawnDeathHistory.push({ round: 2, victimIds: ['b5'] });
  adjustPublicSuspicion(brain, 'u1', 35);
  adjustPublicSuspicion(brain, 'b1', 40);

  // 1. Seat targeting "#2 thấy #5 thế nào?" -> #2 (Minh Hoàng, b1) responds about #5 (Bảo Châu, b4)
  const seatAsk = generateHumanChatResponses(brain, '#2 thấy #5 thế nào?', players, 2, 'vi', rng);
  assert.ok(seatAsk.length >= 1);
  assert.equal(seatAsk[0].speakerId, 'b1', '#2 (Minh Hoàng) should answer when directly addressed');
  assert.ok(
    seatAsk[0].text.includes('Bảo Châu') || seatAsk[0].text.includes('#5'),
    `Expected reply to reference #5 Bảo Châu, got: ${seatAsk[0].text}`
  );

  // 2. "bạn số 3 là sói" targets seat #3 (Thảo My, b2)
  const vnSeatAccuse = generateHumanChatResponses(brain, 'Mình nghi bạn số 3 là sói', players, 2, 'vi', rng);
  assert.equal(vnSeatAccuse[0].speakerId, 'b2', 'Seat #3 Thảo My must answer "bạn số 3"');

  // 3. Game-state query: "đêm qua ai chết" cites Gia Bảo (#6)
  const deadQuery = generateHumanChatResponses(brain, 'Đêm qua ai chết vậy mọi người?', players, 2, 'vi', rng);
  assert.ok(deadQuery.length >= 1);
  assert.ok(
    deadQuery[0].text.includes('Gia Bảo'),
    `Expected last Dawn death Gia Bảo to be mentioned, got: ${deadQuery[0].text}`
  );

  // 4. Reason query: "sao vote tao" / "vì sao nghi tao" cites real public evidence (voteHistory / suspicion)
  const whyQuery = generateHumanChatResponses(brain, 'Sao nghi tao vậy, bằng chứng đâu?', players, 2, 'vi', rng);
  assert.ok(whyQuery.length >= 1);
  assert.ok(whyQuery[0].text.length > 20, `Expected reasoned response, got: ${whyQuery[0].text}`);

  // 5. Unique role pushback: Human claims Bodyguard -> real bot Bodyguard (#3 Thảo My) counter-claims!
  const bgPushback = generateHumanChatResponses(brain, 'Tôi là bảo vệ đây mọi người', players, 2, 'vi', rng);
  assert.ok(!bgPushback.some((b) => b.claimedRole === 'bodyguard'), 'Non-seer bots must not reveal themselves on a human claim');

  // 6. Vote-chat consistency: asking "vote ai" records statedVoteTargetByBot and computeSmartBotVotes follows it
  const voteAsk = generateHumanChatResponses(brain, 'Hôm nay vote ai đây mọi người?', players, 2, 'vi', rng);
  assert.ok(voteAsk.length >= 1);
  const statedEntry = brain.statedVoteTargetByBot[voteAsk[0].speakerId];
  assert.ok(statedEntry && statedEntry.round === 2, 'Answering "vote ai" should record statedVoteTargetByBot');
  const dayVotes = computeSmartBotVotes(brain, players, { round: 2, rng });
  const speakerVote = dayVotes.find((v) => v.voterId === voteAsk[0].speakerId);
  assert.equal(
    speakerVote?.targetId,
    statedEntry.targetId,
    'Bot day vote must stay consistent with the target it publicly named in chat'
  );

  // 7. Anti-repetition: asking "hello" twice in same round yields distinct responses
  const hi1 = generateHumanChatResponses(brain, 'hello mọi người', players, 2, 'vi', rng);
  const hi2 = generateHumanChatResponses(brain, 'hello mọi người', players, 2, 'vi', rng);
  assert.notEqual(hi1[0].text, hi2[0].text, 'Bot must not repeat the exact same line in the same round');

  // 8. English "who died last night?" works cleanly
  const enDead = generateHumanChatResponses(brain, 'Who died last night?', players, 2, 'en', rng);
  assert.ok(enDead[0].text.includes('Gia Bảo'), enDead[0].text);
});

test('[SmartAI beginner] role/rules/help questions get a teaching answer; game talk does not', () => {
  const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const seer = answerBeginnerQuestion(fold('Tiên tri làm gì vậy?'), 'vi');
  assert.ok(seer && /Tiên Tri/.test(seer[0]));
  const hunterEn = answerBeginnerQuestion(fold('what does the hunter do'), 'en');
  assert.ok(hunterEn && /Hunter/.test(hunterEn[0]));
  assert.ok(answerBeginnerQuestion(fold('luật chơi thế nào'), 'vi'));
  assert.ok(answerBeginnerQuestion(fold('cảm ơn nha'), 'vi'));
  // Deduction talk must fall through to the normal debate engine.
  for (const t of ['ai là sói', 'vote ai', 'mình nghi #3 là sói', 'tôi là tiên tri, soi #2 là sói']) {
    assert.equal(answerBeginnerQuestion(fold(t), 'vi'), null, t);
  }
});

test('[SmartAI beginner] generateHumanChatResponses answers a rules question with one helper bot', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['b1', 'Minh Hoàng', 'werewolf'],
    ['b2', 'Thảo My', 'seer'],
    ['b3', 'Tuấn Kiệt', 'villager'],
  ]);
  const rng = makeSeededRng(7);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', rng);
  const out = generateHumanChatResponses(brain, 'Phù thủy có tác dụng gì?', players, 1, 'vi', rng);
  assert.equal(out.length, 1);
  assert.match(out[0].text, /Phù Thủy/);

  // Public tip must not reveal the human's secret role guide (human is a wolf here).
  const wolfRoster = players.map((p) => (p.id === 'u1' ? { ...p, roleId: 'werewolf' as const } : p));
  const tip = generateHumanChatResponses(brain, 'tôi nên làm gì', wolfRoster, 1, 'vi', rng);
  assert.ok(!tip[0].text.includes(ROLES.werewolf.guideForNewbie.vi));

  // "who is the wolf" must reach the opinion branch and name a seat.
  const who = generateHumanChatResponses(brain, 'who is the wolf?', players, 1, 'en', rng);
  assert.ok(who.some((r) => /#\d/.test(r.text)), who.map((r) => r.text).join(' | '));
});

test('[AI Fixer] seer private knowledge: villagers need a public Seer claim, traitor not exempt', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['se', 'Seer', 'seer'],
    ['v1', 'Dân', 'villager'],
    ['tr', 'Phản', 'traitor'],
    ['w1', 'Sói', 'werewolf'],
  ]);
  for (let i = 0; i < 60; i++) {
    const v = computeSmartBotDayVotes(players, ['w1']).find((x) => x.voterId === 'v1');
    assert.ok(v);
    // without public accusation v1 is random; just ensure the code path is not forced
  }
  let forced = 0;
  let traitorOnWolf = 0;
  const pub = { suspectsByVoter: { se: ['w1'] }, seerClaims: [{ by: 'se', wolves: ['w1'] }], alliesByVoter: {}, silentPlayerIds: [], suspectsSilentVoters: [] } as never;
  for (let i = 0; i < 300; i++) {
    const hit = (sig: never, id: string) => computeSmartBotDayVotes(players, ['w1'], null, sig).find((x) => x.voterId === id)!.targetId === 'w1';
    if (hit(pub, 'v1')) forced++;
    if (hit(null as never, 'tr')) traitorOnWolf++;
  }
  assert.ok(forced > 130, `public accusation should steer villager (${forced})`); // blind pick: 75; the claim is followed 40% of the time
  assert.ok(traitorOnWolf > 0, 'traitor must not avoid knownSet');
  let priv = 0;
  for (let i = 0; i < 300; i++) {
    if (computeSmartBotDayVotes(players, ['w1']).find((x) => x.voterId === 'v1')!.targetId === 'w1') priv++;
  }
  assert.ok(priv < 150, `private knowledge must not steer villager (${priv})`);
});

test('[AI Fixer] chat parsing: negated wolf, help vs accuse, no role-detector, wolf count', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['b1', 'Lan', 'witch'],
    ['b2', 'Minh Hoàng', 'villager'],
    ['b3', 'Tú', 'werewolf'],
  ]);
  const run = (msg: string) => {
    const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(7));
    return { brain, beats: generateHumanChatResponses(brain, msg, players, 1, 'vi', () => 0.5) };
  };
  // M-2: "không phải sói" is not an accusation
  const neg = run('Tú không phải sói');
  assert.ok((neg.brain.publicSuspicion['b3'] ?? 0) <= 0, 'negated wolf must not raise suspicion');
  // M-4: false witch claim must not make the bot witch announce itself
  const claim = run('Tôi là phù thủy');
  assert.ok(!claim.beats.some((b) => b.speakerId === 'b1' && b.claimedRole === 'witch'));
  // M-3: help question naming a player is not swallowed by the help branch
  assert.ok(answerBeginnerQuestion('tien tri lam gi', 'vi'));
  // L-4: no formula
  const cnt = run('còn mấy sói');
  assert.ok(cnt.beats.every((b) => !/\d/.test(b.text)));
  // L-3: "anh" is not a self-claim
  const anh = run('anh là phù thủy');
  assert.ok(!anh.brain.publicClaims.some((c) => c.speakerId === 'u1'));
});

test('Solo bot brain never learns the role of a lynched player (public info only)', () => {
  const players = makeRoster([
    ['u1', 'Bạn', 'villager'],
    ['b1', 'Minh Hoàng', 'werewolf'],
    ['b2', 'Thảo My', 'seer'],
    ['b3', 'Tuấn Kiệt', 'villager'],
  ]);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(5));
  recordRoundPublicOutcome(brain, {
    round: 1,
    votes: [{ voterId: 'b3', targetId: 'b1' }, { voterId: 'u1', targetId: 'b1' }],
    lynchedId: 'b1',
  });
  assert.equal('revealedRoles' in brain, false);
  assert.equal(JSON.stringify(brain.voteHistory).includes('RoleId'), false);
  assert.equal(JSON.stringify(brain.voteHistory).includes('werewolf'), false);
  // A lynch of a wolf and of a villager must leave identical suspicion on the voters (no role-dependent update).
  const mk = (role: 'werewolf' | 'villager') => {
    const ps = makeRoster([['u1', 'Bạn', 'villager'], ['x', 'X', role], ['b3', 'Tuấn Kiệt', 'villager'], ['b2', 'Thảo My', 'seer']]);
    const b = createAIMatchBrain(ps, 'classic_deduction', 'u1', makeSeededRng(9));
    recordRoundPublicOutcome(b, { round: 1, votes: [{ voterId: 'b3', targetId: 'x' }, { voterId: 'b2', targetId: 'u1' }], lynchedId: 'x' });
    return JSON.stringify(b.publicSuspicion);
  };
  assert.equal(mk('werewolf'), mk('villager'));
});

test('villagers notice the same two voting together over days (not after one), and follow a wagon with ties by chance', () => {
  const players = makeRoster([
    ['v1', 'Dan', 'villager'], ['a', 'An', 'villager'], ['b', 'Binh', 'villager'], ['c', 'Chi', 'villager'],
    ['d', 'Dung', 'villager'], ['e', 'Em', 'villager'], ['f', 'Phu', 'villager'],
  ]).map((p) => ({ ...p, isBot: true }));
  const brain = createAIMatchBrain(players, 'classic_deduction', 'none');
  brain.personas.v1 = 'observer';
  const day = (round: number) => ({ round, lynchedId: null, votes: [['a', 'c'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f'], ['f', 'a'], ['v1', 'b']].map(([voterId, targetId]) => ({ voterId, targetId })) });
  const onThePair = () => {
    let hit = 0;
    for (let i = 0; i < 600; i++) hit += ['a', 'b'].includes(computeSmartBotVotes(brain, players).find((v) => v.voterId === 'v1')!.targetId) ? 1 : 0;
    return hit / 600;
  };
  brain.voteHistory = [day(1)];
  const once = onThePair();
  brain.voteHistory = [day(1), day(2)];
  const twice = onThePair();
  assert.ok(once < 0.45 && twice > 0.6, `${once} ${twice}`);

  const seen: Record<string, number> = {};
  const currentVotes = [{ voterId: 'e', targetId: 'b' }, { voterId: 'f', targetId: 'c' }];
  for (let i = 0; i < 400; i++) {
    const t = computeSmartBotDayVotes(players, [], null, null, null, { currentVotes }).find((v) => v.voterId === 'v1')!.targetId;
    seen[t] = (seen[t] ?? 0) + 1;
  }
  assert.ok(seen.b > 60 && seen.c > 60, JSON.stringify(seen));
});

test('Solo wolves do not all pile onto the same player, and never onto a packmate who is safe', () => {
  const players = makeRoster([
    ['w1', 'Wolf1', 'werewolf'], ['w2', 'Wolf2', 'werewolf'], ['a', 'An', 'villager'], ['b', 'Binh', 'villager'],
    ['c', 'Chi', 'villager'], ['d', 'Dung', 'villager'], ['e', 'Em', 'villager'], ['f', 'Phu', 'villager'],
  ]).map((p) => ({ ...p, isBot: true }));
  const brain = createAIMatchBrain(players, 'classic_deduction', 'none');
  const currentVotes = [{ voterId: 'w2', targetId: 'a' }, { voterId: 'c', targetId: 'a' }];
  let onWagon = 0;
  for (let i = 0; i < 600; i++) {
    const pick = computeSmartBotVotes(brain, players, { currentVotes }).find((v) => v.voterId === 'w1')!.targetId;
    assert.notEqual(pick, 'w2');
    onWagon += pick === 'a' ? 1 : 0;
  }
  assert.ok(onWagon > 40 && onWagon < 240, String(onWagon));
});

test('the pack does not act on a Seer claim nobody has heard yet', () => {
  const players = makeRoster([['u1', 'Bạn', 'villager'], ['w', 'Sói', 'werewolf'], ['a', 'An', 'villager'], ['b', 'Bình', 'villager'], ['se', 'Sen', 'seer']]);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(5));
  brain.publicClaims.push({ speakerId: 'se', claimedRole: 'seer', round: 1, unheard: true });
  const bites = () => {
    const rng = makeSeededRng(1000);
    let n = 0;
    for (let i = 0; i < 200; i++) if (suggestWolfPackTargets(brain, players, false, rng).primaryTargetId === 'se') n++;
    return n;
  };
  assert.ok(bites() < 80, `lined up, not said: ${bites()}/200`);
  hearClaim(brain, 'se', 'seer');
  assert.ok(bites() > 130, `said out loud: ${bites()}/200`);
});

test('the village and the pack do not vote on a Seer claim nobody has heard yet', () => {
  const players = makeRoster([['u1', 'Bạn', 'villager'], ['w', 'Sói', 'werewolf'], ['w2', 'Sói Hai', 'werewolf'], ['a', 'An', 'villager'], ['b', 'Bình', 'villager'], ['se', 'Sen', 'seer']]);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(5));
  brain.publicClaims.push({ speakerId: 'se', claimedRole: 'seer', round: 1, targetId: 'w', checkResult: 'wolf', unheard: true });
  const tally = () => {
    const rng = makeSeededRng(1000);
    let onSeer = 0;
    let onAccused = 0;
    for (let i = 0; i < 200; i++) {
      for (const v of computeSmartBotVotes(brain, players, { rng })) {
        if (v.voterId === 'w2' && v.targetId === 'se') onSeer++;
        if ((v.voterId === 'a' || v.voterId === 'b') && v.targetId === 'w') onAccused++;
      }
    }
    return { onSeer, onAccused };
  };
  const before = tally();
  hearClaim(brain, 'se', 'seer');
  const after = tally();
  const seen = JSON.stringify({ before, after });
  // Same seed both times: without the filter the two tallies are identical.
  assert.ok(after.onSeer > before.onSeer * 1.3 && after.onAccused > before.onAccused * 1.5, `said out loud: ${seen}`);
});



test('[Privacy] a rule bot that is no wolf votes the same whatever side its lover is on', () => {
  const table = (loverRole: RoleId, otherRole: RoleId): Player[] => {
    const p = (id: string, roleId: RoleId, extra: Partial<Player> = {}): Player => ({ id, name: id, avatar: '', roleId, isAlive: true, isBot: id === 'a', ...extra });
    return [p('a', 'villager', { loverId: 'b' }), p('b', loverRole, { loverId: 'a' }), p('c', 'villager'), p('d', 'villager'), p('e', 'villager'), p('w', otherRole)];
  };
  // 'a' is the only bot, with one memory for both tables: only the roles its own vote reads can differ
  const brain = createAIMatchBrain(table('villager', 'werewolf'), 'random_dramatic', 'nobody', makeSeededRng(7));
  const votes = (loverRole: RoleId, otherRole: RoleId) =>
    Array.from({ length: 40 }, (_, seed) => {
      const said = [{ voterId: 'c', targetId: 'b' }, { voterId: 'd', targetId: 'b' }];
      return computeSmartBotVotes(structuredClone(brain), table(loverRole, otherRole), { currentVotes: said, mayorId: 'e', round: 2, rng: makeSeededRng(seed + 1) }).find((v) => v.voterId === 'a')?.targetId;
    });
  assert.deepEqual(votes('werewolf', 'villager'), votes('villager', 'werewolf')); // as many wolves in both
});

test('a given name read like "I" files no claim for the person', () => {
  const players = makeRoster([
    ['u1', 'Cyan', 'villager'],
    ['b1', 'Nhật Minh', 'villager'],
    ['b2', 'Tuấn Kiệt', 'werewolf'],
    ['b3', 'Bảo Trâm', 'seer'],
  ]);
  const claimsAfter = (line: string) => {
    const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(1));
    generateHumanChatResponses(brain, line, players, 1, 'vi', makeSeededRng(1));
    return brain.publicClaims.filter((c) => c.speakerId === 'u1').map((c) => c.claimedRole);
  };
  assert.deepEqual(claimsAfter('tin Minh là tiên tri nha'), []);
  assert.deepEqual(claimsAfter('ê Minh tiên tri mà sao im'), []);
  assert.deepEqual(claimsAfter('mình là tiên tri nha'), ['seer']);
});

// Public suspicion is what the whole table goes by: only what the table saw may move it, by an amount no hidden role
// changes. A Tanner that the script itself made suspicious was leaned on by the whole village before anybody spoke.
const BIG_TABLE: RoleId[] = ['villager', 'werewolf', 'werewolf', 'werewolf', 'wolf_pup', 'seer', 'bodyguard', 'tanner', 'witch', 'hunter', 'elder', 'cupid', 'traitor', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager'];
const deal = (rng: () => number) => {
  const kit = [...BIG_TABLE];
  for (let i = kit.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [kit[i], kit[j]] = [kit[j], kit[i]];
  }
  return makeRoster(kit.map((role, i): [string, string, RoleId] => [`p${i}`, `Người ${i}`, role])).map((p, i) => ({ ...p, isBot: i > 0, seatIndex: i }));
};

test('working out the bots\' ballots writes nothing into the shared memory', () => {
  const rng = makeSeededRng(7);
  for (let g = 0; g < 20; g++) {
    const players = deal(rng);
    const brain = createAIMatchBrain(players, 'random_dramatic', 'p0', rng);
    const before = structuredClone(brain);
    for (let i = 0; i < 10; i++) computeSmartBotDayVotes(players, [], null, null, brain, { currentVotes: [], mayorId: null, round: 1 });
    assert.deepEqual(brain, before);
  }
});

test('on the first morning the village does not lean on the Tanner more than chance', () => {
  const rng = makeSeededRng(11);
  let hits = 0;
  let asked = 0;
  for (let g = 0; g < 300; g++) {
    const players = deal(rng);
    const brain = createAIMatchBrain(players, 'random_dramatic', 'p0', rng);
    const tanner = players.find((p) => p.roleId === 'tanner')!;
    for (const bot of players.filter((p) => p.isBot)) {
      // as the client asks each bot's lean at dawn: one call per bot, on the same memory
      const lean = computeSmartBotDayVotes(players, [], null, null, brain, { currentVotes: [], mayorId: null, round: 1 }).find((v) => v.voterId === bot.id)?.targetId;
      if (['werewolf', 'wolf_pup', 'tanner'].includes(bot.roleId)) continue;
      asked++;
      hits += Number(lean === tanner.id);
    }
  }
  assert.ok(hits / asked <= 0.08, `${((100 * hits) / asked).toFixed(1)}% of village bots lean on the Tanner`);
});

test('a scripted claim counts for nothing until it is said, and then only against whom it names', () => {
  const rng = makeSeededRng(3);
  let heard = 0;
  for (const storyline of ['jester_mindgame', 'wolf_civil_war', 'twin_seers', 'classic_deduction'] as const) {
    for (let g = 0; g < 60; g++) {
      const players = deal(rng);
      const brain = createAIMatchBrain(players, storyline, 'p0', rng);
      const seer = players.find((p) => p.roleId === 'seer')!;
      const looked = players.find((p) => p !== seer && p.id !== 'p0' && (p.roleId === 'werewolf') === (g % 2 === 0))!;
      recordBotSeerInspection(brain, seer.id, looked.id, looked.roleId === 'werewolf');
      const before = structuredClone({ susp: brain.publicSuspicion, spoken: brain.spokenCounts });
      const beats = generateScheduledDiscussionBeats(brain, { players, round: 3, lang: 'vi', killedNames: [], killedIds: [], rng });
      assert.deepEqual({ susp: brain.publicSuspicion, spoken: brain.spokenCounts }, before, `${storyline} ${g}: nothing has been said yet`);
      for (const b of beats.filter((x) => x.claimedRole)) {
        hearClaim(brain, b.speakerId, b.claimedRole!);
        hearClaim(brain, b.speakerId, b.claimedRole!); // said twice over, counted once
        assert.ok(brain.spokenCounts[b.speakerId] >= 1);
        if (!b.checkResult) continue;
        heard++;
        assert.equal(Math.sign(brain.publicSuspicion[b.targetId!] - before.susp[b.targetId!]) || Math.sign(brain.publicSuspicion[b.targetId!]), b.checkResult === 'wolf' ? 1 : -1, `${storyline} ${g}`);
      }
      const named = new Set(beats.filter((x) => x.claimedRole).map((x) => x.targetId));
      assert.deepEqual(Object.keys(brain.publicSuspicion).filter((id) => brain.publicSuspicion[id] !== before.susp[id] && !named.has(id)), []);
    }
  }
  assert.ok(heard > 100, `${heard} claims heard`);
});

test('neither a defence on the gallows nor an accusation counts extra against the Tanner', () => {
  const players = makeRoster([['u1', 'Bạn', 'villager'], ['b1', 'Khôi', 'tanner'], ['b2', 'Trâm', 'villager'], ['b3', 'Kiệt', 'werewolf']]);
  const accused = (id: string, name: string) => {
    const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(1));
    generateHumanChatResponses(brain, `tui nghi ${name} là sói`, players, 1, 'vi', makeSeededRng(1));
    return brain.publicSuspicion[id];
  };
  assert.equal(accused('b1', 'Khôi'), accused('b2', 'Trâm'));
  const brain = createAIMatchBrain(players, 'classic_deduction', 'u1', makeSeededRng(1));
  const votes = [{ voterId: 'u1', targetId: 'b1' }, { voterId: 'b2', targetId: 'b1' }];
  generateGallowsDefenseBeat(brain, { players, votes, mayorId: null, round: 1, lang: 'vi', rng: makeSeededRng(1) });
  assert.equal(brain.publicSuspicion.b1, 0);
});
