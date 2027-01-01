// Small faults found while reading the ninth batch (soat-khoa-2.md), each with the line that showed it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dropYes, lineFault } from '../game/botVoice.ts';
import { bareCall } from '../game/botAsked.ts';
import { buildTalkPrompt } from '../game/botDayPrompt.ts';

test('a denial about some other group, table or list is not a bot saying it is not in this chat', () => {
  const rules = { recent: [], self: 'Lan Anh', spoke: [] };
  for (const line of ['t không ở trong nhóm sói đâu', 'mình không có trong nhóm đó mà', 'tui đâu ở trong bàn cãi nhau đó', 'em không ở trong phòng lúc đó', 'tui ko phải trong danh sách nghi của ông'])
    for (const typed of [line, line.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')]) assert.equal(lineFault(typed, rules), null, typed);
  assert.equal(lineFault('ơi tui đâu có tên trong nhóm này, ai gọi tui vậy', rules), 'boilerplate');
});

test('"ừ ha..." is one nod: nothing is cut out of the middle of it', () => {
  for (const line of ['ừ ha... cũng có lý', 'ờ ha cũng đúng', 'ừ hen, cũng có lý', 'ừ nhỉ, cũng lạ thật'])
    for (const typed of [line, line.normalize('NFD').replace(/\p{M}/gu, '')]) assert.equal(dropYes(typed), typed);
  assert.equal(dropYes('ừ, thấy cũng đúng'), 'thấy cũng đúng');
});

test('a word that only looks like a calling particle with its marks off does not call anybody', () => {
  const names = ['Tuấn Kiệt', 'Lan Anh'];
  for (const line of ['Kiệt né', 'bắn Kiệt', 'Kiệt bẩn', 'Kiệt may', 'Kiệt đau']) assert.equal(bareCall(line, 'Tuấn Kiệt', names), false, line);
  for (const line of ['Kiệt', 'Kiệt ơi', 'Kiệt nè', 'ê Kiệt', 'Kiệt đâu', 'kiet oi', 'kiet ne', 'Kiệt oi', 'Tuấn Kiệt ơiiii', 'ông Kiệt, bạn đâu']) assert.equal(bareCall(line, 'Tuấn Kiệt', names), true, line);
});

const players = ['Minh Khôi', 'Lan Anh', 'Tuấn Kiệt'].map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i < 2 }));
const task = (more: object, vi = true) =>
  buildTalkPrompt({ kind: 'chat', lang: vi ? 'vi' : 'en', round: 4, self: { id: 'p0', name: 'Minh Khôi', roleId: 'villager' }, players, chat: [], memory: [], votes: [], suspects: [], trusts: [], ...more } as never)
    .user.split('\n').find((l) => /\[CHAT\]/.test(l))!;
const claim = (day: number, more: object = {}) => ({ by: 'p1', role: 'seer', day, wolves: ['p0'], goods: [], replies: [], ...more });

test('"you are in the middle of it" is not said all match about a claim whose claimer is long dead', () => {
  const stuck = (more: object) => /dính chuyện lớn/.test(task(more));
  assert.equal(stuck({ pinned: [claim(1)] }), true, 'a living claimer still presses');
  assert.equal(stuck({ pinned: [claim(3, { dead: 'đã chết (ngày 4)' })] }), true, 'the day after it still stands');
  assert.equal(stuck({ pinned: [claim(1, { dead: 'bị cắn chết ngay đêm đó' })] }), false);
  const mine = { by: 'p0', role: 'seer', day: 2, wolves: ['p2'], goods: [], replies: [] };
  assert.equal(stuck({ pinned: [mine] }), true);
  assert.equal(stuck({ pinned: [mine], players: players.map((p) => ({ ...p, alive: p.id !== 'p2' })) }), false, 'the Wolf named is gone');
});

test('from day two a line asks only about things that did happen', () => {
  const asks = (more: object) => task(more).split('chuyện đã xảy ra thật:')[1] ?? '';
  assert.equal(asks({}), '', 'nothing happened: nothing offered');
  const all = asks({
    pinned: [claim(3)],
    history: ['Ngày 3: phiếu: Vy→Nam; không treo ai; đổi phiếu: Vy Nam→Khôi.'],
    facts: { phase: 'day_discussion', deaths: [{ id: 'p2', round: 4, how: 'night' }], rounds: [{ round: 3, votes: [{ voter: 'p1', target: 'p0' }], lynched: null }], said: [] },
  });
  for (const part of ['phiếu hôm qua', 'ai đổi phiếu', 'lời khai', 'người vừa chết']) assert.ok(all.includes(part), part);
  const quiet = asks({ facts: { phase: 'day_discussion', deaths: [{ id: 'p2', round: 2, how: 'night' }], rounds: [{ round: 3, votes: [{ voter: 'p1', target: 'p0' }], lynched: null }], said: [] } });
  assert.ok(quiet.includes('phiếu hôm qua'));
  assert.ok(!/đổi phiếu|lời khai|vừa chết/.test(quiet), quiet);
});
