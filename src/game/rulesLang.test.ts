import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWinCondition, resolveNightActions } from './rules.ts';
import type { NightActions, Player, RoleId } from '../types/game';

// Names are ASCII, so any Vietnamese letter left in an English result is an untranslated sentence.
const VI = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
const p = (id: string, roleId: RoleId, extra: Partial<Player> = {}) => ({ id, name: id, avatar: 'x', roleId, isAlive: true, ...extra }) as Player;

const night = (players: Player[], actions: NightActions, extra: Record<string, unknown> = {}) =>
  resolveNightActions(players, actions, { lang: 'en', roundNumber: 1, ...extra }).result;

test('every Moderator explanation of a night is English when asked for English (QA1 #4)', () => {
  const results = [
    // doppelganger link, cupid, shield, seer on traitor, hunter mark, cursed turns
    night([p('dop', 'doppelganger'), p('cup', 'cupid'), p('gua', 'bodyguard'), p('see', 'seer'), p('tra', 'traitor'), p('hun', 'hunter'), p('cur', 'cursed'), p('w', 'werewolf')],
      { doppelgangerTargetId: 'hun', cupidLovers: ['cup', 'see'], guardTargetId: 'see', seerTargetId: 'tra', hunterTargetId: 'w', wolfTargetId: 'cur' }),
    // repeated shield, seer on a pup, shield save
    night([p('gua', 'bodyguard'), p('see', 'seer'), p('pup', 'wolf_pup'), p('v', 'villager', { protectedLastNight: true }), p('v2', 'villager')],
      { guardTargetId: 'v', seerTargetId: 'pup', wolfTargetId: 'v2' }, { roundNumber: 2 }),
    night([p('gua', 'bodyguard'), p('w', 'werewolf'), p('v', 'villager'), p('v2', 'villager')], { guardTargetId: 'v', wolfTargetId: 'v' }),
    // elder survives one bite, witch saves, witch poisons a pup, pup frenzy
    night([p('eld', 'elder'), p('v', 'villager'), p('wit', 'witch'), p('pup', 'wolf_pup'), p('w', 'werewolf')],
      { wolfTargetId: 'eld', secondWolfTargetId: 'v', witchHealTargetId: 'v', witchPoisonTargetId: 'pup' }, { wolfPupTriggered: true }),
    // hunter takes his mark with him, a lover follows, the doppelganger inherits, the elder's second bite
    night([p('hun', 'hunter', { loverId: 'lov' }), p('lov', 'villager', { loverId: 'hun' }), p('mar', 'villager'), p('dop', 'doppelganger', { targetPlayerId: 'hun', targetRoleId: 'hunter' }), p('eld', 'elder', { elderLives: 1 }), p('w', 'werewolf')],
      { hunterTargetId: 'mar', wolfTargetId: 'hun', secondWolfTargetId: 'eld' }, { wolfPupTriggered: true, roundNumber: 2 }),
    night([p('w', 'werewolf'), p('v', 'villager')], {}),
  ];
  for (const r of results) {
    const text = [
      ...r.summary,
      ...(r.logicExplanations ?? []).flatMap((e) => [e.badge, e.title, e.detail]),
      ...(r.killedDetails ?? []).flatMap((d) => [...d.causes, d.logicExplanation]),
    ];
    assert.deepEqual(text.filter((t) => VI.test(t)), []);
  }
});

test('the winning reason is English when asked for English (QA1 #4)', () => {
  const reasons = [
    checkWinCondition([p('tan', 'tanner', { isAlive: false }), p('w', 'werewolf'), p('v', 'villager')], 'tan', { lang: 'en' }),
    checkWinCondition([p('v', 'villager', { isAlive: false })], undefined, { lang: 'en' }),
    checkWinCondition([p('a', 'werewolf', { loverId: 'b' }), p('b', 'villager', { loverId: 'a' })], undefined, { lang: 'en' }),
    checkWinCondition([p('v', 'villager'), p('v2', 'villager')], undefined, { lang: 'en' }),
    checkWinCondition([p('w', 'werewolf'), p('v', 'villager')], undefined, { lang: 'en' }),
  ];
  assert.deepEqual(reasons.map((r) => r.winner), ['tanner', 'draw', 'lovers', 'villagers', 'werewolves']);
  assert.deepEqual(reasons.map((r) => r.reason).filter((t) => VI.test(t) || !t), []);
});
