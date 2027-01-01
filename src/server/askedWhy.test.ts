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

const torn = (y: string) => ({ kind: 'chat', say: { from: 'Hải Đăng', y, act: 'torn', cur: 'Hải Đăng', why: 'Đăng đổi phiếu phút chót' } });

test('torn and asked why, the task is to give the reason, with no talk of moods', () => {
  for (let seed = 0; seed < 60; seed++) {
    const line = task(view(torn('Đăng hỏi sao Lam vote Đăng'), seed));
    assert.match(line, /Trả lời đúng lý do trong đầu: «Đăng đổi phiếu phút chót»/);
    assert.match(line, /đang chưa chắc/);
    assert.doesNotMatch(line, /phân vân|đứa nóng/);
    assert.doesNotMatch(line, BAN);
    assert.equal(task(view(torn('Đăng hỏi sao Lam vote Đăng'), seed, 'werewolf')), line);
  }
});

test('torn with nobody asking why is as it was', () => {
  const line = task(view(torn('Đăng bảo Lam hùa theo'), 1));
  assert.match(line, /đang phân vân về đúng ý vừa nghe.*Không tha, không rút phiếu\. Đúng một câu ngắn/);
  assert.doesNotMatch(line, /Lý do trong đầu|Nói thẳng lý do/);
});

test('"thấy sao", "không sao đâu", "sao cũng được" ask for no reason; "Lam sao" does', () => {
  const forced = (text: string) => /Nói thẳng lý do/.test(task(view(asked(text), 1)));
  for (const text of ['Lam thấy sao', 'Lam nghĩ sao', 'Lam tính sao', 'không sao đâu Lam', 'Lam k sao', 'có sao đâu Lam', 'Lam sao cũng được', 'Lam làm sao mà biết']) assert.ok(!forced(text), text);
  for (const text of ['Lam sao vote t', 'lam sao vote t', 'sao Lam nghi Khôi', 'Lam vì sao vote My']) assert.ok(forced(text), text);
});

test('told to explain or to speak up, by name, is being asked', () => {
  for (const text of ['Lam giải thích đi', 'Lam trả lời t đi', 'Lam nói thử coi'])
    for (const role of ['villager', 'werewolf']) assert.doesNotMatch(task(view(asked(text), 1, role)), /Không ai hỏi bạn/, text);
  assert.match(task(view(asked('Lam nói đúng á'), 1)), /Không ai hỏi bạn/);
});
