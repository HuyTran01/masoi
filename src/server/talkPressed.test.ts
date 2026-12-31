// Pushed for a reason over and over: the second answer is new or owns up, the third goes by temper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, PRESSES } from '../game/botTable.ts';
import { pushedOf } from '../game/botPersona.ts';
import { buildBotAiPrompt, sanitizeBotAiView } from '../game/botAi.ts';
import { turn } from './talkRig.ts';

const WHY = 't thấy Vy sai sai, cảm tính thôi';

/** One bot asked the same thing `times` in a row by `asker`; its model always says the same point, turned round. */
async function grill(who: string, times: number, { asker = 'Tèo', role = 'villager' as const, write = [WHY, 'cảm tính mà, thấy Vy sai sai thôi', 'thì cảm tính, Vy sai sai đó'] } = {}) {
  const table = newTable();
  const got: Array<Awaited<ReturnType<typeof turn>>> = [];
  for (let i = 0; i < times; i++) got.push(await turn({ who, asker, asked: ['sao m nghi Vy v', 'cụ thể Vy sai chỗ nào', 'giải thích rõ coi, sao nghi Vy'][i % 3], write: [write[i % write.length]], table, role }));
  return got;
}

test('what counts as pushing for a reason, and what does not', () => {
  for (const x of ['sao m nghi Vy v', 'cụ thể chỗ nào', 'dựa vô đâu', 'giải thích coi', 'why do you suspect me', 'căn cứ đâu', 'lạ chỗ nào'])
    assert.ok(PRESSES.test(x), x);
  for (const x of ['sao im vậy', 'ai là sói', 'chào mn', 'tiên tri là gì', 'vote đi mn']) assert.ok(!PRESSES.test(x), x);
});

test('the first time the reason is just said; pushed again, the same point turned round is sent back once', async () => {
  const [first, second, third] = await grill('Đức Huy', 3);
  assert.match(first.line, /sai sai/);
  assert.equal(first.asked[0].replyTo?.again, undefined);
  assert.equal(first.asked.length, 1);
  assert.equal(second.asked[0].replyTo?.again?.n, 1);
  assert.equal(second.asked.length, 2, 'rewritten once');
  // and if the model has nothing else, its own words still beat a ready-made line
  assert.match(second.line, /sai sai/, second.line);
  assert.equal(third.asked[0].replyTo?.again?.n, 2);
});

test('pushed again with no model, it owns up in ready-made words', async () => {
  const table = newTable();
  await turn({ who: 'Đức Huy', asker: 'Tèo', asked: 'sao m nghi Vy v', write: [WHY], table });
  const mute = await turn({ who: 'Đức Huy', asker: 'Tèo', asked: 'cụ thể Vy sai chỗ nào', write: [''], table });
  assert.match(mute.line, /đoán|chưa có gì chắc|bằng chứng/, mute.line);
});

test('something new on the second push is said as written', async () => {
  const [, second] = await grill('Đức Huy', 2, { write: [WHY, 'hôm qua Vy đổi phiếu phút chót đó, t để ý từ lúc đó'] });
  assert.match(second.line, /đổi phiếu/);
});

test('the third push goes by who they are, not by what they are', async () => {
  const seen = new Set<string>();
  for (const who of ['Đức Huy', 'Tuấn Kiệt', 'Thảo Vy', 'Minh Hoàng']) {
    const lines = await Promise.all((['villager', 'werewolf'] as const).map(async (role) => (await grill(who, 3, { role: role as 'villager' }))[2].line));
    assert.equal(lines[0], lines[1], `${who}: the role must not choose the words`);
    seen.add(pushedOf(who));
  }
  assert.equal(seen.size, 4);
});

test('the prompt asks for a new point first, then stops explaining, in both languages', async () => {
  const [, second, third] = await grill('Đức Huy', 3);
  const prompt = (x: typeof second, lang: 'vi' | 'en') => buildBotAiPrompt(sanitizeBotAiView({ ...x.asked[0], lang }) ?? x.asked[0]).user;
  assert.match(prompt(second, 'vi'), /ý MỚI/);
  assert.match(prompt(second, 'en'), /NEW point/);
  assert.match(prompt(third, 'vi'), /Đừng giải thích thêm: bực ra mặt/);
  assert.match(prompt(third, 'en'), /Explain nothing more/);
});

test('another person asking is a first ask', async () => {
  const table = newTable();
  await turn({ who: 'Đức Huy', asker: 'Tèo', asked: 'sao m nghi Vy v', write: [WHY], table });
  const other = await turn({ who: 'Đức Huy', asker: 'Tũn', asked: 'sao m nghi Vy v', write: [WHY], table, people: ['Tèo', 'Tũn'] });
  assert.equal(other.asked[0].replyTo?.again, undefined);
});

test('a closing line is told nothing the filter then refuses, and no new point where no board is shown', () => {
  const players = ['Vy', 'Cyan', 'Bảo'].map((name, i) => ({ id: `p${i}`, name, alive: true }));
  const task = (lang: 'vi' | 'en', say: object) =>
    buildBotAiPrompt({ kind: 'chat', lang, round: 2, self: { id: 'p0', name: 'Vy', roleId: 'villager' }, players, chat: [], say } as never).user.split('\n').find((l) => l.includes('[SAY]'))!;
  // "còn để ý ai" reads as still suspecting: the line that said it was thrown away
  for (const lang of ['vi', 'en'] as const) assert.doesNotMatch(task(lang, { act: 'drop', from: 'Cyan', y: 'x', cur: 'Bảo', end: { how: 'self', way: 0 } }), /còn để ý|still be watching/);
  for (const lang of ['vi', 'en'] as const) assert.doesNotMatch(task(lang, { act: 'keep', from: 'Cyan', y: 'x', cur: 'Bảo', again: { n: 1, how: 'huff', said: ['im re'] } }), /ý MỚI|NEW point/);
});
