// Asked why, by name: the prompt never forbids a reason, whatever length was drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBotAiPrompt, type BotAiView } from '../game/botAi.ts';

const players = ['Trúc Lam', 'Hải Đăng', 'Minh Khôi'].map((name, i) => ({ id: `p${i}`, name, alive: true }));
const view = (more: Record<string, unknown>, seed: number, role = 'villager') =>
  ({ lang: 'vi', round: 3, self: { id: 'p0', name: 'Trúc Lam', roleId: role }, players, chat: [], seed: `s${seed}`, ...more }) as unknown as BotAiView;
const task = (v: BotAiView) => buildBotAiPrompt(v).user.split('\n').find((l) => /^Việc \[/.test(l))!;
const BAN = /không kèm lý do|Không kèm lý do/;
const asked = (text: string, toMe = true) => ({ kind: 'chat', replyTo: { from: 'Hải Đăng', text, toMe } });

test('asked why by name, no draw forbids the reason or cuts under eight words', () => {
  for (const text of ['Lam, sao hôm qua em vote My vậy?', 'Lam sao vote t', 'Lam vi sao nghi Khôi', 'Lam ly do la gi', 'Lam vote t vì gì'])
    for (let seed = 0; seed < 60; seed++) {
      const line = task(view(asked(text), seed));
      assert.doesNotMatch(line, BAN, `${text} ${seed}`);
      assert.ok(Number(/<tối đa (\d+) chữ>/.exec(line)![1]) >= 8, line);
      assert.match(line, /Nói thẳng lý do/);
      assert.equal(task(view(asked(text), seed, 'werewolf')), line, 'the role changes no word');
    }
});

test('every other turn is drawn as before', () => {
  for (const more of [asked('Lam nghi ai'), asked('Lam im vì ngại à'), asked('Khôi sao vote Đăng', false)]) {
    const lines = Array.from({ length: 60 }, (_, seed) => task(view(more, seed)));
    assert.ok(lines.some((l) => BAN.test(l)), JSON.stringify(more));
    assert.ok(lines.every((l) => !/Nói thẳng lý do/.test(l)));
  }
});

test('torn about a line that asks why, the reason in the head is in the prompt and may be said', () => {
  const say = { from: 'Hải Đăng', y: 'Đăng bảo Lam không có lý do để vote Đăng', act: 'torn', cur: 'Đăng', why: 'dồn phiếu cho chắc' };
  for (let seed = 0; seed < 60; seed++) {
    const line = task(view({ kind: 'chat', say }, seed));
    assert.match(line, /Lý do trong đầu: dồn phiếu cho chắc\. Họ đang hỏi vì sao: câu của bạn phải có lý do đó/);
    assert.doesNotMatch(line, BAN);
    assert.equal(task(view({ kind: 'chat', say }, seed, 'werewolf')), line);
  }
});
