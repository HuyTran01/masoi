// What bot-cham's five whole matches and bot-doc's last report turned up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTalkPrompt } from '../game/botDayPrompt.ts';
import { doomedMate } from '../game/botMind.ts';
import { newTable, saysOf, tablePending } from '../game/botTable.ts';
import { falseAccount, lineFault, looksIn, scriptedLine } from '../game/botVoice.ts';
import { personaOf } from '../game/botPersona.ts';
import type { BotAiView } from '../game/botAi.ts';

test('nobody alive "died last night", and a claimer\'s death is told only when it happened', () => {
  const truth = { names: ['Minh Khôi', 'Đức Anh', 'Cyan'], self: 'Cyan', voted: [], claimed: ['Minh Khôi'], dead: [] as string[] };
  for (const line of ['Khôi chết đêm nên tui tin Khôi thiệt', 'khai tiên tri rồi chết đêm là chắc rồi', 'Đức Anh bị cắn rồi mà']) assert.equal(falseAccount(line, truth), true, line);
  for (const line of ['đêm nay chắc tới t', 'nếu Khôi chết đêm thì tin', 'Khôi chết đêm nay cho coi', 'Khôi chưa chết đâu']) assert.equal(falseAccount(line, truth), false, line);
  assert.equal(falseAccount('Khôi chết đêm nên tui tin', { ...truth, dead: ['Minh Khôi'] }), false);

  const view = (dead?: string): BotAiView => ({
    kind: 'chat', lang: 'vi', round: 2, self: { id: 'a', name: 'Cyan', roleId: 'villager' }, chat: [],
    players: [{ id: 'a', name: 'Cyan', alive: true }, { id: 'b', name: 'Minh Khôi', alive: !dead }],
    pinned: [{ by: 'b', role: 'seer', wolves: ['a'], goods: [], day: 1, replies: [], ...(dead ? { dead } : {}) }],
  });
  assert.doesNotMatch(buildTalkPrompt(view()).user, /ngay đêm đó|một đứa láo/);
  assert.match(buildTalkPrompt(view('bị cắn chết ngay đêm đó')).user, /đã bị cắn chết ngay đêm đó nên gần như chắc là thật/);
});

test('a plea is a plea, a tail swear is filler, and only a question about how is a lesson', () => {
  for (const text of [
    'ơ sao lại t loz, t mới chơi lần đầu mà', 'ơ nam oan t quá t mới chơi lần đầu bt gì đâu', 'ơ minh oan t quá t mới chơi lần đầu k biết gì hết',
    'ơ minh cấn t hả t oan mà bro', 'ơ trâm nghi t vô cớ z loz t k phải sói đâu bro', 'ơ t nói gì giờ loz t k phải sói bro',
  ]) assert.equal(saysOf(text), 'clean', text);
  assert.equal(saysOf('lạ cái loz, biết chơi đâu mà nói gì'), 'rude');
  assert.equal(saysOf('ai dạy t chơi game cái, kb chơi'), 'learn');
  for (const text of ['chán quá loz', 't mới chơi lần đầu', 'sao vote t vl']) assert.notEqual(saysOf(text), 'rude', text);
  assert.equal(saysOf('t mới chơi lần đầu'), undefined);
});

test('a ready-made line, and a first-impression word, is heard once a match', () => {
  const persona = personaOf('Gia Bảo');
  const used: string[] = [];
  for (let i = 0; i < 40; i++) {
    const line = scriptedLine('ack', { persona, used, rng: () => (i % 10) / 10 }) as { vi: string; key?: string } | null;
    if (!line) break;
    assert.ok(!used.includes(line.key!), line.vi);
    used.push(line.key!);
  }
  assert.equal(used.length, 6);
  assert.equal(scriptedLine('ack', { persona, used }), null);
  assert.ok(scriptedLine('ack', { persona }));
  assert.deepEqual(looksIn('thấy Nam gian gian, mắt đảo như rang lạc'), ['look:gian', 'look:mắt đảo như rang lạc']);
  assert.equal(lineFault('ổng gian lắm', { recent: [], self: 'Cyan', spoke: [], looks: ['look:gian'] }), 'repeat');
  for (let i = 0; i < 20; i++) assert.doesNotMatch(scriptedLine('defend', { persona, onMe: false, rng: () => i / 20 }).vi, /phí phiếu|ai rủ đó|oan quá/i);
});

test('a mayor yet to vote can still tie, and a Wolf\'s second look holds no vote open', () => {
  const o = (votes: Array<[string, string]>, mayorId: string | null) => ({ me: 'w1', round: 1, pack: ['w1', 'w2'], votes: votes.map(([voterId, targetId]) => ({ voterId, targetId })), mayorId, living: 7 });
  const four: Array<[string, string]> = [['a', 'w2'], ['b', 'w2'], ['c', 'w2'], ['d', 'w2']];
  let went = 0;
  for (let round = 1; round <= 40; round++) if (doomedMate({ ...o(four, null), round })) went++;
  assert.ok(went > 0);
  for (let round = 1; round <= 40; round++) assert.equal(doomedMate({ ...o(four, 'e'), round }), undefined);

  const t = newTable();
  t.jobs = [{ at: 9e12, botId: 'w1', kind: 'pile', targets: ['w2'], again: true }];
  assert.equal(tablePending(t), false);
  t.jobs[0].again = undefined;
  assert.equal(tablePending(t), true);
});
