// What the third read of the prompts and of the code found: a line that argues with itself, and a fact a seat was not told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBaseView, buildBotAiPrompt, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { buildAfterPrompt } from '../game/botDayPrompt.ts';
import { nightLog } from '../game/botBrain.ts';
import { addThought, emptyMinds } from '../game/botMind.ts';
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


test('a seat is told what a person there would see: the numbers, the Pup, the potions, the card it took over, its own chain of office', () => {
  const table = (['werewolf', 'wolf_pup', 'witch', 'villager', 'villager'] as RoleId[]).map((roleId, i) => ({ ...players[i], roleId }));
  const at = (i: number, more: Partial<BotAiView> = {}) =>
    buildBotAiPrompt({ ...buildBaseView('chat', 'vi', 3, table[i], table, [], table[i].id), turn: { why: 'free' }, ...more } as BotAiView).user;
  assert.match(at(0, { pack: ['p0', 'p1'], pups: ['p1'] }), /Đồng bọn Sói của bạn: «Bảo Trâm» \(Sói Con\)\./);
  assert.match(at(3), /Còn sống: [^\n]*«Lan Anh» \(#3\)/);
  assert.match(at(3), /Thị Trưởng: «Minh Khôi» \(chính bạn\)/);
  assert.match(at(2), /Bình cứu còn, bình độc còn\./);
  assert.match(at(2, { nights: ['Đêm 1: bạn dùng bình cứu cho Minh Khôi.'] }), /Bình cứu đã dùng, bình độc còn\./);
  assert.match(at(2, { nights: ['Đêm 1: bạn chép vai của Ngọc Hân.'] }), /Bạn vốn là Nhân Bản: người bạn chép đã chết/);
});

test('a Solo client carries which of the pack is the Pup, and nothing of it outside the pack', () => {
  const view = { ...buildBaseView('chat', 'vi', 2, players[0], players, []), pack: ['p0', 'p1'], pups: ['p1', 'p3'] };
  assert.deepEqual(sanitizeBotAiView(view)!.pups, ['p1']);
});

test('after the match the cards of the whole table are there to read', () => {
  const view = { ...buildBaseView('chat', 'vi', 3, players[3], players, []), after: { hook: { t: 'hanged_wrong', by: [] }, winner: 'villagers', roles: Object.fromEntries(players.map((p) => [p.id, p.roleId])) } } as unknown as BotAiView;
  assert.match(buildAfterPrompt(view).user, /Bài của mọi người: «Tèo» là Ma Sói; «Trâm» là Bán Sói/);
});

test('after the match, lines typed before the cards turned are not "just typed"', () => {
  const chat = [
    { from: 'Bảo Trâm', text: 'tui đâu có sói' },
    { from: 'GM', text: 'Cu Tèo bị treo cổ!', sys: true },
  ];
  const after = { hook: { t: 'hanged_wrong', by: [] }, winner: 'villagers', roles: Object.fromEntries(players.map((p) => [p.id, p.roleId])) };
  const ask = (lines: unknown[]) => buildAfterPrompt({ ...buildBaseView('chat', 'vi', 3, players[3], players, []), chat: lines, after } as unknown as BotAiView).user;
  assert.match(ask(chat), /lúc còn đang chơi, chưa lật bài: [^\n]*tui đâu có sói/);
  assert.doesNotMatch(ask(chat), /[Vv]ừa nhắn/);
  const later = ask([...chat, { from: 'Lan Anh', text: 'thắng rồi nha' }]);
  assert.match(later, /Sau khi lật bài, vừa nhắn: [^\n]*thắng rồi nha/);
  assert.doesNotMatch(later, /vừa nhắn: [^\n]*tui đâu có sói/);
});

test('a thought is kept to its last word', () => {
  const think = 'Mía là TT thật và đang dẫn cả làng, cắn Mía trước khi nó soi thêm. Mía sống qua 2 lần cắn nên có thể đang được che, nhưng đêm này Bảo Vệ khó che liên tiếp. Còn Huy thì để sau, nó chưa nghi mình.';
  const store = emptyMinds();
  assert.equal(addThought(store, { playerId: 'p0', day: 3, when: 'night', think })!.think, think);
});
