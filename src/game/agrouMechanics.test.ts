import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGROU_BIOMES,
  AGROU_CLOAK_COLORS,
  AGROU_EMOTES,
  AGROU_HATS,
  CAMPFIRE_ABSTAIN_ID,
  appendNotebookTimelineEvent,
  createInitialNotebook,
  electMayorForVillage,
  formatNotebookShareSummary,
  getBotCosmetics,
  isVoiceMicLockedAtNight,
  micSessionKey,
  keepsMic,
  voicePlan,
  localizeAutoGuestName,
  resolveClientVoiceChannel,
  resolveNextMayorIfNeeded,
  tallyVotesWithMayor,
  updateNotebookPlayerEntry,
  announcementTimelineEvent,
  loadAgrouAvatarConfig,
  saveAgrouAvatarConfig,
} from './agrouMechanics';
import { Player } from '../types/game';

const samplePlayers: Player[] = [
  { id: 'p1', name: 'An', avatar: '🐺', roleId: 'seer', isAlive: true },
  { id: 'p2', name: 'Bình', avatar: '🦊', roleId: 'werewolf', isAlive: true, isBot: true },
  { id: 'p3', name: 'Chi', avatar: '🦉', roleId: 'villager', isAlive: true, isBot: true },
  { id: 'p4', name: 'Dũng', avatar: '🐻', roleId: 'bodyguard', isAlive: true, isBot: true },
];

test('Agrou Mayor weighted voting gives Mayor x2 weight and breaks 1-vote ties', () => {
  // p1 (Mayor) votes for p2 -> 2 votes; p2 & p3 vote for p4 -> 2 votes (tie!)
  const tieResult = tallyVotesWithMayor(
    [
      { voterId: 'p1', targetId: 'p2' },
      { voterId: 'p2', targetId: 'p4' },
      { voterId: 'p3', targetId: 'p4' },
    ],
    'p1'
  );
  assert.equal(tieResult.isTie, true);
  assert.equal(tieResult.counts.p2, 2);
  assert.equal(tieResult.counts.p4, 2);

  // p1 (Mayor) votes for p2 (weight 2) vs p2 votes for p3 (weight 1) -> p2 wins 2-1
  const winResult = tallyVotesWithMayor(
    [
      { voterId: 'p1', targetId: 'p2' },
      { voterId: 'p2', targetId: 'p3' },
    ],
    'p1'
  );
  assert.equal(winResult.isTie, false);
  assert.equal(winResult.targetId, 'p2');
  assert.equal(winResult.counts.p2, 2);
  assert.equal(winResult.counts.p3, 1);
});

test('Agrou Campfire Abstention plurality/tie prevents lynching while minority abstain still allows execution', () => {
  const abstainPlurality = tallyVotesWithMayor(
    [
      { voterId: 'p1', targetId: CAMPFIRE_ABSTAIN_ID },
      { voterId: 'p2', targetId: CAMPFIRE_ABSTAIN_ID },
      { voterId: 'p3', targetId: 'p2' },
    ],
    'p1'
  );
  // Mayor abstained (weight 2) + p2 abstained (weight 1) = 3 abstain >= maxVotes (1) -> no lynch!
  assert.equal(abstainPlurality.abstainCount, 3);
  assert.deepEqual(abstainPlurality.abstainerIds, ['p1', 'p2']);
  assert.equal(abstainPlurality.targetId, null);
  assert.equal(abstainPlurality.isTie, false);

  // Abstain tying top candidate (1 abstain == 1 vote) also prevents lynch
  const abstainTie = tallyVotesWithMayor(
    [
      { voterId: 'p1', targetId: CAMPFIRE_ABSTAIN_ID },
      { voterId: 'p2', targetId: 'p3' },
    ],
    null
  );
  assert.equal(abstainTie.abstainCount, 1);
  assert.equal(abstainTie.targetId, null);
  assert.equal(abstainTie.isTie, false);

  // Candidate beating abstainCount (Mayor weight 2 on p2 > 1 abstain) executes p2
  const candidateBeatsAbstain = tallyVotesWithMayor(
    [
      { voterId: 'p1', targetId: 'p2' },
      { voterId: 'p3', targetId: CAMPFIRE_ABSTAIN_ID },
    ],
    'p1'
  );
  assert.equal(candidateBeatsAbstain.abstainCount, 1);
  assert.equal(candidateBeatsAbstain.targetId, 'p2');
  assert.equal(candidateBeatsAbstain.isTie, false);

  const allAbstain = tallyVotesWithMayor(
    [
      { voterId: 'p1', targetId: CAMPFIRE_ABSTAIN_ID },
      { voterId: 'p2', targetId: CAMPFIRE_ABSTAIN_ID },
    ],
    'p1'
  );
  assert.equal(allAbstain.targetId, null);
  assert.equal(allAbstain.isTie, false);
  assert.equal(allAbstain.abstainCount, 3);

  // Forest biome copy contains no competitor reference
  assert.equal(AGROU_BIOMES.forest.subtitle.vi.includes('Agrou'), false);
  assert.ok(AGROU_BIOMES.forest.subtitle.vi.includes('ấm áp quanh lửa trại'));
});

test('Agrou Mayor election and crown succession when Mayor dies', () => {
  const mayorId = electMayorForVillage(samplePlayers, 'p1');
  assert.equal(mayorId, 'p1');

  const afterMayorDied = samplePlayers.map((p) =>
    p.id === 'p1' ? { ...p, isAlive: false } : p
  );
  // Only bots left alive besides the dead Mayor: deterministic rng picks by index.
  const transfer = resolveNextMayorIfNeeded(afterMayorDied, 'p1', () => 0);
  assert.equal(transfer.nextMayorId, 'p2');
  assert.equal(transfer.transferredFromName, 'An');
  assert.equal(transfer.transferredToName, 'Bình');
  assert.equal(resolveNextMayorIfNeeded(afterMayorDied, 'p1', () => 0.99).nextMayorId, 'p4');
});

test('Mayor: random initial pick without a preferred candidate, humans preferred as successor', () => {
  assert.equal(electMayorForVillage(samplePlayers, null, () => 0), 'p1');
  assert.equal(electMayorForVillage(samplePlayers, null, () => 0.99), 'p4');
  assert.equal(electMayorForVillage(samplePlayers.map((p) => ({ ...p, isAlive: false }))), null);
  const withHuman = [
    { ...samplePlayers[0], isAlive: false },
    samplePlayers[1],
    { ...samplePlayers[2], isBot: false },
    samplePlayers[3],
  ];
  for (const r of [0, 0.5, 0.99]) {
    assert.equal(resolveNextMayorIfNeeded(withHuman, 'p1', () => r).nextMayorId, 'p3');
  }
  // Living mayor is never replaced
  assert.equal(resolveNextMayorIfNeeded(samplePlayers, 'p2', () => 0).nextMayorId, 'p2');
});

test('Agrou Deduction Notebook records role tags, timeline events, and chat share summary', () => {
  let nb = createInitialNotebook();
  nb = updateNotebookPlayerEntry(nb, 'p2', {
    guessedRole: 'werewolf',
    trust: 'wolf_lock',
    memo: 'Im lặng đáng ngờ',
  });
  nb = updateNotebookPlayerEntry(nb, 'p4', {
    guessedRole: 'bodyguard',
    trust: 'trusted',
  });
  nb = appendNotebookTimelineEvent(nb, {
    round: 1,
    phaseLabel: 'Sáng 1',
    text: 'Đêm bình yên, không ai thiệt mạng.',
    tone: 'info',
  });

  assert.equal(nb.timeline.length, 1);
  assert.equal(nb.playerNotes.p2.guessedRole, 'werewolf');
  const summaryVi = formatNotebookShareSummary(nb, samplePlayers, 'vi');
  assert.ok(summaryVi.includes('Bình'));
  assert.ok(summaryVi.includes('Dũng'));
  assert.ok(summaryVi.includes('Nghi Sói'));
  assert.ok(summaryVi.includes('Tin tưởng'));
});

test('Agrou biome palettes, hats, cloak colors, and emotes catalogs are complete', () => {
  assert.equal(Object.keys(AGROU_BIOMES).length, 8);
  for (const vnBiome of ['cau_vang', 'ha_long', 'son_doong', 'hoi_an'] as const) {
    assert.ok(AGROU_BIOMES[vnBiome], `Missing biome ${vnBiome}`);
    assert.ok(AGROU_BIOMES[vnBiome].name.vi.length > 0);
    assert.ok(AGROU_BIOMES[vnBiome].name.en.length > 0);
  }
  assert.ok(AGROU_HATS.length >= 6);
  assert.ok(AGROU_CLOAK_COLORS.length >= 8);
  assert.equal(AGROU_EMOTES.length, 6);
  const botCosm = getBotCosmetics(3);
  assert.ok(AGROU_HATS.some((h) => h.id === botCosm.hat));
  assert.ok(AGROU_CLOAK_COLORS.some((c) => c.hex === botCosm.cloakColor));
});

test('Equal 1x voting when mayorId is null counts every player vote strictly as 1', () => {
  const res = tallyVotesWithMayor(
    [
      { voterId: 'usr_me', targetId: 'p2' },
      { voterId: 'p2', targetId: 'p3' },
    ],
    null
  );
  assert.equal(res.counts.p2, 1);
  assert.equal(res.counts.p3, 1);
  assert.equal(res.isTie, true);
  assert.equal(res.targetId, null);
});

test('Voice mic is locked for living non-wolf players at night, open for wolves, ghosts, and day', () => {
  assert.equal(isVoiceMicLockedAtNight(true, 'night'), true);
  assert.equal(isVoiceMicLockedAtNight(true, 'night', 'seer'), true);
  assert.equal(isVoiceMicLockedAtNight(true, 'night', 'werewolf'), false);
  assert.equal(isVoiceMicLockedAtNight(true, 'night', 'wolf_pup'), false);
  assert.equal(isVoiceMicLockedAtNight(false, 'night'), false);
  assert.equal(isVoiceMicLockedAtNight(true, 'day_discussion'), false);
  assert.equal(isVoiceMicLockedAtNight(true, 'day_voting'), false);
});

test('Mic choice does not survive leaving the match, another room or a rematch; pause and reconnect keep it', () => {
  const key = (prev: string, shell: string, room: string, matchId?: number) => micSessionKey(prev, shell, room, matchId, 'living');
  const a = key('', 'playing', 'ONL-1', 1);
  assert.equal(key(a, 'paused', 'ONL-1', 1), a);
  assert.equal(key(a, 'playing', 'ONL-1', undefined), a);
  assert.notEqual(key(a, 'playing', 'ONL-1', 2), a);
  assert.notEqual(key(a, 'playing', 'ONL-2', 1), a);
  assert.notEqual(key(a, 'playing', 'ONL-2', undefined), a);
  assert.equal(key(a, 'title', 'ONL-1', 1), '');
  // The result screen keeps voice running, but the mic starts off there, and again at a rematch.
  const result = key(a, 'gameover', 'ONL-1', 1);
  assert.notEqual(result, a);
  assert.notEqual(result, '');
  assert.equal(key(result, 'gameover', 'ONL-1', undefined), result);
  assert.notEqual(key(result, 'playing', 'ONL-1', 2), result);
});

test('Mic choice does not survive a voice channel change, in any direction', () => {
  const channels = ['living', 'wolf', 'ghost', 'locked'] as const;
  for (const from of channels) {
    for (const to of channels) {
      const a = micSessionKey('', 'playing', 'ONL-1', 1, from);
      const b = micSessionKey(a, 'playing', 'ONL-1', 1, to);
      assert.equal(a === b, from === to, `${from} -> ${to}`);
      // Match view briefly missing on reconnect: same channel keeps the mic, a new channel still drops it.
      assert.equal(micSessionKey(a, 'playing', 'ONL-1', undefined, to), b);
    }
  }
});

test('localizeAutoGuestName flips auto guest prefix across vi/en and preserves custom names', () => {
  assert.equal(localizeAutoGuestName('Khách 662', 'en'), 'Guest 662');
  assert.equal(localizeAutoGuestName('Guest 662', 'vi'), 'Khách 662');
  // names stored by older builds
  assert.equal(localizeAutoGuestName('Người Chơi #662', 'vi'), 'Khách 662');
  assert.equal(localizeAutoGuestName('Player #662', 'en'), 'Guest 662');
  assert.equal(localizeAutoGuestName('Sói Già', 'en'), 'Sói Già');
});

test('resolveClientVoiceChannel reunites dead and living players in living channel on game_over', () => {
  assert.equal(resolveClientVoiceChannel(false, 'night', 'villager'), 'ghost');
  assert.equal(resolveClientVoiceChannel(false, 'day_discussion', 'seer'), 'ghost');
  assert.equal(resolveClientVoiceChannel(true, 'night', 'werewolf'), 'wolf');
  assert.equal(resolveClientVoiceChannel(true, 'night', 'wolf_pup'), 'wolf');
  assert.equal(resolveClientVoiceChannel(true, 'night', 'seer'), 'living');
  assert.equal(resolveClientVoiceChannel(false, 'game_over', 'villager'), 'living');
  assert.equal(resolveClientVoiceChannel(true, 'game_over', 'werewolf'), 'living');
});


test('a day verdict is filed under its own day even when the view is already in the next round', () => {
  const ann = { kind: 'dusk' as const, round: 1, headline: 'Tie', victims: [] };
  assert.equal(announcementTimelineEvent(ann, 'en').phaseLabel, 'Day 1');
  assert.equal(announcementTimelineEvent(ann, 'vi').round, 1);
  assert.equal(announcementTimelineEvent({ ...ann, kind: 'dawn', round: 2 }, 'vi').phaseLabel, 'Đêm 2');
});

test('a wardrobe saved before Sân Đình became the default moves to it once, and only off the old default', () => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  const stored = (mapBiome: string) =>
    mem.set('werewolf_agrou_avatar_v1', JSON.stringify({ hat: 'witch', cloakColor: 0, titleId: 'campfire_sleuth', mapBiome, _v: 2 }));
  try {
    stored('forest');
    const moved = loadAgrouAvatarConfig();
    assert.equal(moved.mapBiome, 'san_dinh');
    // Picked again on purpose: it stays.
    saveAgrouAvatarConfig({ ...moved, mapBiome: 'forest' });
    assert.equal(loadAgrouAvatarConfig().mapBiome, 'forest');
    stored('ha_long');
    assert.equal(loadAgrouAvatarConfig().mapBiome, 'ha_long');
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('the notebook line of a day carries who voted for whom, which the chat no longer shows', () => {
  const voter = (id: string, seatNumber: number) => ({ id, name: id.toUpperCase(), seatNumber });
  const ann = {
    kind: 'dusk' as const, round: 2, headline: 'h', victims: [],
    voteBreakdown: [{ name: 'An', seatNumber: 1, votes: 2, voters: [voter('b', 2), voter('c', 3)] }, { name: 'Phiếu trắng', seatNumber: 0, votes: 1, voters: [voter('a', 1)] }],
    votingMayorId: 'c', publicEvents: ['Elder!'],
  };
  assert.equal(announcementTimelineEvent(ann, 'vi').detail, '#1 An (3) ← 2, 3👑\nPhiếu trắng (1) ← 1\nElder!');
  assert.equal(announcementTimelineEvent({ ...ann, voteBreakdown: [], publicEvents: [] }, 'vi').detail, undefined);
  assert.equal(announcementTimelineEvent({ ...ann, kind: 'dawn' }, 'vi').detail, undefined);
});

test('voicePlan: who hears whom, by life, pack and phase', () => {
  const plan = (isAlive: boolean, phase: 'night' | 'day_discussion' | 'day_voting' | 'hunter_revenge' | 'game_over' | 'lobby', inPack = false, packTab = false, linked = true) => {
    const p = voicePlan({ isAlive, phase, inPack, packTab, linked });
    return `${p.main} ${p.side} ${p.audience} ${p.mic}`;
  };
  for (const phase of ['day_discussion', 'day_voting', 'hunter_revenge'] as const) {
    assert.equal(plan(true, phase), 'living null living main', `villager ${phase}`);
    assert.equal(plan(true, phase, true), 'living wolf living main', `wolf at the village tab ${phase}`);
    assert.equal(plan(true, phase, true, true), 'living wolf wolf side', `wolf at the pack tab ${phase}`);
    assert.equal(plan(false, phase), 'ghost living ghost main', `ghost ${phase}`);
    assert.equal(plan(true, phase, true, true, false), 'living null wolf null', 'old server: the pack tab sends nothing');
    assert.equal(plan(false, phase, false, false, false), 'ghost null ghost main');
  }
  assert.equal(plan(true, 'night'), 'null null locked null');
  assert.equal(plan(true, 'night', true), 'null wolf wolf side');
  assert.equal(plan(true, 'night', true, false, false), 'wolf null wolf main', 'old server: its main link is the pack at night');
  // An old server moves that main link to the village at dawn: the mic must be off by then, whatever tab is open.
  const session = (phase: 'night' | 'day_discussion', packTab: boolean) =>
    micSessionKey('', 'playing', 'ONL-1', 1, voicePlan({ isAlive: true, phase, inPack: true, packTab, linked: false }).session);
  for (const packTab of [true, false]) assert.ok(!keepsMic(session('night', true), session('day_discussion', packTab)));
  assert.equal(plan(false, 'night'), 'ghost null ghost main');
  assert.equal(plan(true, 'day_discussion', false, true), 'living null living main', 'turned last night: not in the pack yet');
  for (const phase of ['game_over', 'lobby'] as const) {
    assert.equal(plan(true, phase, true, true), 'living null living main');
    assert.equal(plan(false, phase), 'living null living main');
  }
});

test('an open mic only follows a click from the village to the pack, and the night on the pack tab', () => {
  const key = (audience: 'living' | 'ghost' | 'wolf' | 'wolf-night' | 'locked', shell = 'playing') => micSessionKey('', shell, 'ONL-1', 1, audience);
  const audiences = ['living', 'ghost', 'wolf', 'wolf-night', 'locked'] as const;
  const kept = audiences.flatMap((a) => audiences.filter((b) => a !== b && keepsMic(key(a), key(b))).map((b) => `${a}>${b}`));
  assert.deepEqual(kept, ['living>wolf', 'wolf>wolf-night']);
  assert.ok(!keepsMic(key('living'), key('wolf', 'gameover')));
  assert.ok(!keepsMic(key('living'), micSessionKey('', 'playing', 'ONL-2', 1, 'wolf')), 'never across rooms');
});
