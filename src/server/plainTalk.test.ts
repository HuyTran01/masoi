// What the real model kept getting wrong in Vietnamese, put right on the line that is shown. No role is looked at.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBotAiDecision, type BotAiView } from '../game/botAi.ts';
import { personaOf } from '../game/botPersona.ts';
import { plainTalk, styleLine } from '../game/botVoice.ts';

const names = ['Đức Anh', 'Trâm', 'Ngân', 'Bảo', 'Thu Hà'];

test('"hoài" after a player\'s deed is dropped: it happened once, or never', () => {
  for (const [said, shown] of [
    ['ông đổi qua lại hoài', 'ông đổi qua lại'],
    ['ông đẩy Trâm hoài', 'ông đẩy Trâm'],
    ['ông bênh Đức Anh hoài vậy', 'ông bênh Đức Anh vậy'],
    ['vote theo đám đông hoài, chán ghê', 'vote theo đám đông, chán ghê'],
    ['Ngân đổi hoài', 'Ngân đổi'],
    ['theo đông hoài, theo đuôi Trâm suốt', 'theo đông, theo đuôi Trâm'],
    ['sao cứ dồn t miết thế, cà t suốt', 'sao cứ dồn t thế, cà t'],
    ['nó chỉ Trâm hoài, phiếu thì đổi hoài hoài', 'nó chỉ Trâm, phiếu thì đổi'],
  ]) assert.equal(plainTalk(said, names), shown, said);
});

test('"hoài" that is not about a deed in the match stays', () => {
  for (const line of [
    'buồn ngủ hoài',
    'buồn ngủ hoài, vote đại đi',
    't chỉ ngủ hoài thôi',
    'đừng hoài nghi vậy',
    'vote đi, ngồi suốt đêm à',
    't đổi phiếu vì nghe suốt cả buổi',
  ]) assert.equal(plainTalk(line, names), line);
  assert.equal(plainTalk('vote hoài đi', ['hoài', 'Trâm']), 'vote hoài đi', 'a seat called that');
});

test('it is the line shown, for a model\'s answer and for a ready one, tidy typist or not', () => {
  const players = [{ id: 'a', name: 'An', alive: true }, { id: 'b', name: 'Bảo', alive: true }];
  for (const roleId of ['villager', 'werewolf'] as const) {
    const view = { kind: 'chat', lang: 'vi', round: 2, phase: 'day_discussion', self: { id: 'a', name: 'An', roleId }, players, chat: [], ...(roleId === 'werewolf' ? { pack: ['a'] } : {}) } as unknown as BotAiView;
    assert.equal((parseBotAiDecision(view, JSON.stringify({ say: 'ủa Bảo đổi qua lại hoài vậy' })) as { vi?: string }).vi, 'ủa Bảo đổi qua lại vậy', roleId);
  }
  for (const name of ['Trâm', 'Ngân', 'Đức Anh', 'Bảo', 'Thu Hà'])
    assert.equal(styleLine('ông vote theo t hoài', personaOf(name), names), 'ông vote theo t', name);
});

test('"sói mình chọn" reads as one of the pack: "mình" goes, for a villager and a wolf alike', () => {
  for (const [said, shown] of [
    ['ủa sói mình chọn ai kiểu gì ta', 'ủa sói chọn ai kiểu gì ta'],
    ['Sói tụi mình cắn ai vậy', 'Sói cắn ai vậy'],
    ['không biết sói bọn mình giết Khôi làm gì, sói nhà mình nhắm ai', 'không biết sói giết Khôi làm gì, sói nhắm ai'],
  ]) assert.equal(plainTalk(said, names), shown, said);
  for (const line of [
    'Bảo là sói mình nghĩ vậy',
    'Bảo là sói mình chọn treo nó',
    'sói mà mình chọn nhầm thì chết',
    'nghi Trâm là sói, mình chọn Trâm',
    'sói mình cắnn',
  ]) assert.equal(plainTalk(line, names), line);
});
