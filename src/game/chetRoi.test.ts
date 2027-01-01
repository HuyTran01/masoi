// The dead were spoken to and voted for as if still playing: every mention the code writes says they are dead, and a
// line that calls on one of them does not reach the chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildThinkPrompt } from './botDayPrompt.ts';
import { callsDead, lineFault } from './botVoice.ts';
import { buildBotAiPrompt, type BotAiView } from './botAi.ts';

const names = ['Đức Huy', 'Thiên Kim', 'Thảo My', 'Hữu Phước', 'Khánh Duy'];
const view: BotAiView = {
  kind: 'chat', lang: 'vi', round: 6, self: { id: 'p0', name: 'Đức Huy', roleId: 'seer' },
  players: names.map((name, i) => ({ id: `p${i}`, name, alive: i !== 1 && i !== 2 })),
  facts: { deaths: [{ id: 'p1', round: 4, how: 'lynch' }, { id: 'p2', round: 1, how: 'lynch' }], rounds: [], said: [] } as never,
  chat: [{ from: '«Phước»', text: 'nghe Huy chỉ mặt My hoài' }],
  history: ['"Ngày 4: phiếu: Huy→Kim, Phước→Kim; treo Kim; ai cà ai: Huy→My."'],
  pinned: [{ by: 'p0', role: 'seer', day: 4, wolves: ['p1'], goods: [], replies: [{ id: 'p1', text: 'Huy chỉ bậy mình hoài Kim dân mà' }] }] as never,
  mind: { day: 6, suspects: [], trusts: [], hunches: [], memo: ['Kim là sói, t soi ra rồi, chốt luôn'], vote: null, plan: 'treo My tiếp' },
  replyTo: { from: 'Phước', text: 'nghe Huy chỉ mặt My hoài', toMe: true },
};

test('every name the code writes for a dead player says so; what people typed is left as typed', () => {
  for (const build of [buildBotAiPrompt, buildThinkPrompt]) {
    const user = build({ ...view }).user;
    for (const line of user.split('\n')) {
      if (/^(«|Đã chết|Quản trò|- «)/.test(line) || /\[(CHAT|THINK)\]/.test(line)) continue;
      const code = line.replace(/(đáp): "[^"]*"/g, '');
      for (const m of code.matchAll(/(?<![\p{L}])(Kim|My)»?/gu)) assert.match(code.slice(m.index + m[0].length, m.index + m[0].length + 12), /^ ?(\(đã chết\)|chết)/, line);
    }
    assert.match(user, /«Phước»: "nghe Huy chỉ mặt My hoài"/);
    assert.match(user, /đáp: "Huy chỉ bậy mình hoài Kim dân mà"/);
    assert.match(user, /Đã chết: [^\n]*không còn chơi/);
  }
});

test('calling on the dead is a fault, talking about them is not', () => {
  const dead = ['Thiên Kim', 'Thảo My'];
  for (const line of ['Phước ơi, Kim cãi cũng vô ích, chốt luôn đi', 'dồn Kim đi', 'vote My luôn đi mn', 'My ơi nói gì đi', 'My ơi m nghi ai?', 'My ơi, bà thấy sao', 'Kim, sao im vậy?', 'Kim lên thớt =))', 'thôi mình nghi My từ đầu nên hơi tin', 'Kim đi mn', 't soi Kim ra sói từ đêm 2 rồi, Kim cãi cũng vô ích, chốt luôn đi', 'ông cãi My hoài vậy'])
    assert.ok(callsDead(line, dead, names), line);
  for (const line of ['My chết oan quá', 'hôm qua Kim vote ai v', 't soi Kim ra sói từ đêm 2', 'ngày 4 t vote Kim đó', 'Kim đi sớm quá', 'Huy khai Tiên Tri rồi chỉ My, ai tin?', 'vote Phước đi', 'Phước, nghi t làm gì?', 'mình vote Kim vì Huy soi ra sói', 'huhu Kim ơi', 'bảo nghi My mà ai dám chắc', 'My ơi, sao đi sớm vậy', 'My ơi đi sớm quá', 'My ơi là My', 'tội My ghê', 'ủa My đi rồi hả', 'thôi My đi nha', 'mất Kim rồi, buồn á'])
    assert.ok(!callsDead(line, dead, names), line);
  // "Kim" opens a living "Kim Ngân" too: the dead Thiên Kim is still who a bare "Kim" means
  assert.ok(callsDead('dồn Kim đi', ['Thiên Kim'], [...names, 'Kim Ngân']));
  assert.ok(!callsDead('dồn Kim Ngân đi', ['Thiên Kim'], [...names, 'Kim Ngân']));
  assert.match(String(lineFault('dồn Kim đi', { recent: [], self: 'Đức Huy', spoke: [], truth: { dead, names, self: 'Đức Huy', claimed: [], voted: [], past: false } } as never)), /^(dead|false)$/);
  assert.match(buildBotAiPrompt({ ...view, redo: 'dồn Kim đi' }).user, /đã chết.*viết lại|viết lại.*đã chết/i);
});

test('the line sent out to mourn the dead is not held back for calling them', () => {
  const rules = { recent: [], self: 'Đức Huy', spoke: [], truth: { dead: ['Thảo My'], names, self: 'Đức Huy', claimed: [], voted: [], past: false } } as never;
  assert.equal(lineFault('My ơi nói gì đi chứ', rules), 'dead');
  assert.equal(lineFault('My ơi nói gì đi chứ', { ...(rules as object), mourning: true } as never), null);
});
