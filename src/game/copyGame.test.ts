import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import type { Player, RoleId } from '../types/game';
import { ROLES } from './roles';
import { checkWinCondition, resolveNightActions } from './rules';
import { scriptedWolfReply } from './chatChannels';
import { buildDuskGMAnnouncement } from './autoGM';
import { claimUniqueRoundLine, createAIMatchBrain, generateScheduledDiscussionBeats } from './smartAI';
import { CAMPFIRE_ABSTAIN_ID } from './agrouMechanics';
import { sentence as captionText, type StoryEvent } from './matchStory';

const seats = (roles: RoleId[]): Player[] => roles.map((roleId, i) => ({ id: `p${i}`, name: `An${i}`, avatar: '🧑', roleId, isAlive: true, isBot: i > 0 }) as Player);
const seeded = (seed: number) => () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 0x100000000);

test('the wolf that suggests a bite says the prey has the village’s ear, not that the village suspects them', () => {
  const players = seats(['werewolf', 'seer', 'villager']);
  const line = scriptedWolfReply('cắn ai?', players, players[1], () => 0);
  assert.equal(line.vi, 'Tôi nghĩ nên cắn An1, nó có uy với dân, nói là dân nghe.');
});

test('the dusk headline is a sentence, with one vote in the singular', () => {
  const players = seats(['villager', 'werewolf', 'seer', 'villager']);
  const after = players.map((p, i) => (i === 0 ? { ...p, isAlive: false } : p));
  const dusk = (n: number) => buildDuskGMAnnouncement({ round: 1, beforePlayers: players, afterPlayers: after, lynchedVictim: players[0], voteCounts: { p0: n }, votes: [], isTie: false, humanPlayerId: 'p1', lang: 'en' });
  assert.equal(dusk(3).headline, 'An0 (#1) was executed with 3 votes!');
  assert.equal(dusk(1).headline, 'An0 (#1) was executed with 1 vote!');
  assert.doesNotMatch(dusk(1).gmQuote + dusk(1).spokenNarration, /\b1 votes\b/);
});

test('the wolves’ win line counts one as one and keeps “vs” out of Vietnamese', () => {
  const players = seats(['werewolf', 'villager']);
  assert.match(checkWinCondition(players, undefined, { lang: 'en' }).reason, /\(1 wolf, 1 other\)/);
  assert.match(checkWinCondition(players, undefined, { lang: 'vi' }).reason, /\(1 Sói, 1 người khác\)/);
});

test('the Elder and the Doppelgänger cards say what the game does', () => {
  // only the Village side loses its powers when the Elder is lynched
  assert.match(ROLES.elder.description.vi, /phe Dân mất hết phép/);
  assert.doesNotMatch(ROLES.doppelganger.description.vi, /người mẫu/);
  assert.match(ROLES.doppelganger.description.vi, /1 người làm mẫu/);
  const players = seats(['doppelganger', 'seer', 'werewolf', 'villager']);
  const night = resolveNightActions(players, { doppelgangerTargetId: 'p1' } as never, { roundNumber: 1 });
  const detail = JSON.stringify(night.result.logicExplanations);
  assert.doesNotMatch(detail, /trạng thái kỹ năng|and their state/);
});

test('a bot never says a blank voter chose somebody', () => {
  const players = seats(['villager', 'villager', 'villager', 'villager', 'villager', 'werewolf']);
  const said: string[] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const brain = createAIMatchBrain(players, 'classic_deduction', 'p0', seeded(seed));
    brain.voteHistory.push({ round: 1, votes: players.map((p) => ({ voterId: p.id, targetId: CAMPFIRE_ABSTAIN_ID })), lynchedId: null });
    for (const beat of generateScheduledDiscussionBeats(brain, { players, round: 2, lang: 'vi', killedNames: [], rng: seeded(seed) })) said.push(beat.text);
  }
  assert.ok(said.some((t) => t.includes('Lật lại lịch sử phiếu')), 'the vote log line was spoken');
  assert.deepEqual(said.filter((t) => t.includes('Lật lại lịch sử phiếu') && !t.includes('đã bỏ phiếu trắng')), []);
});

test('a bot that has run out of fresh lines repeats one without a turn counter', () => {
  const brain = createAIMatchBrain(seats(['villager', 'werewolf']), 'classic_deduction', 'p0', () => 0);
  const say = () => claimUniqueRoundLine(brain, 2, ['Còn chưa rõ ai là Sói.'], () => 0);
  say();
  assert.equal(say(), 'Còn chưa rõ ai là Sói.');
});

test('the match tale names a self-matching Cupid once, and the heir’s role without its gloss', () => {
  const roles: RoleId[] = ['cupid', 'werewolf', 'doppelganger', 'villager'];
  const names = ['An', 'Bo', 'Ca', 'Du'];
  const say = (e: StoryEvent, lang: 'vi' | 'en') => captionText(e, { k: 'night', r: 1, ev: [e], roles }, names, lang);
  assert.equal(say({ t: 'cupid', by: 0, a: 0, b: 3 }, 'vi'), 'Cupid An se duyên mình với Du.');
  assert.equal(say({ t: 'cupid', by: 0, a: 3, b: 0 }, 'en'), 'An the Cupid tied their own thread to Du.');
  assert.equal(say({ t: 'heir', by: 2, role: 'cursed', from: 3 }, 'en'), 'The Doppelgänger Ca inherited the role of Cursed.');
});

test('two Seer claimers are not “all”, in either language', () => {
  const src = readFileSync('src/game/smartAI.ts', 'utf8');
  assert.doesNotMatch(src, /all claim Seer|join\(' vs '\);\n\s+const text = tr\(lang, \{\n\s+vi: `Căng thẳng/);
});

test('a quiet night after a death does not say the whole village is still here', () => {
  assert.doesNotMatch(readFileSync('src/game/autoGM.ts', 'utf8'), /đủ mặt cả làng/);
});
