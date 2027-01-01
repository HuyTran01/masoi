// Small faults found while reading the ninth batch (soat-khoa-2.md), each with the line that showed it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dropYes, lineFault } from '../game/botVoice.ts';
import { bareCall } from '../game/botAsked.ts';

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
