// What the third read of the prompts and of the code found: a line that argues with itself, and a fact a seat was not told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBaseView, buildBotAiPrompt, type BotAiView } from '../game/botAi.ts';
import { buildAfterPrompt } from '../game/botDayPrompt.ts';
import { nightLog } from '../game/botBrain.ts';
import type { NightActions, Player, RoleId } from '../types/game.ts';

const players = (['werewolf', 'cursed', 'seer', 'villager', 'villager'] as RoleId[]).map((roleId, i) => ({ id: `p${i}`, name: ['Cu Tèo', 'Bảo Trâm', 'Lan Anh', 'Minh Khôi', 'Ngọc Hân'][i], avatar: '', roleId, isAlive: true, isBot: i > 0 })) as unknown as Player[];

test('after the match nobody is told to call every unmarked seat "ông": the men and women are named', () => {
  const view = { ...buildBaseView('chat', 'vi', 3, players[3], players, []), after: { hook: { t: 'hanged_wrong', by: [] }, winner: 'villagers', roles: Object.fromEntries(players.map((p) => [p.id, p.roleId])) } } as unknown as BotAiView;
  const { user } = buildAfterPrompt(view);
  assert.doesNotMatch(user, /còn lại là ông|\(nữ\)/);
  assert.match(user, /Nữ: [^\n]*«Trâm»/);
  assert.match(user, /Nam: [^\n]*«Khôi»/);
});

test('a turn says "speak or not" once, and a turn with nothing to type is not asked it at all', () => {
  const day = (turn: 'free' | 'vote', phase: 'day_discussion' | 'day_voting') =>
    buildBotAiPrompt({ ...buildBaseView('chat', 'vi', 2, players[3], players, []), turn: { why: turn }, facts: { phase, deaths: [], rounds: [], said: [] } } as BotAiView).user;
  assert.equal(day('free', 'day_discussion').match(/muốn nói/gi)!.length, 1);
  assert.doesNotMatch(day('vote', 'day_voting'), /nói hay im/);
  const night = buildBotAiPrompt({ ...buildBaseView('night', 'vi', 2, players[2], players, []), step: 'seer' } as BotAiView).user;
  assert.doesNotMatch(night, /nói hay im/);
  assert.match(night, /rồi tự quyết\./);
});

test('a Cursed that the bite turned is told so, with its night', () => {
  const after = players.map((p) => (p.id === 'p1' ? { ...p, roleId: 'werewolf' as RoleId } : p));
  const log = nightLog(players, after, { wolfTargetId: 'p1' } as NightActions, 1);
  assert.match(log.p1?.join(' ') ?? '', /Đêm 1: bạn là Bán Sói và bị Sói cắn/);
  assert.equal(nightLog(players, players, { wolfTargetId: 'p3' } as NightActions, 1).p1, undefined);
});

