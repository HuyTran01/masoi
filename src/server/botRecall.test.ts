// Lines from the games judged on 1/1 (cham-cuoi): what is remembered or said of the public game has to be true.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepTrue, misremembers, recallOf, type Recall } from '../game/botRecall.ts';
import { falseAccount, shortNames } from '../game/botVoice.ts';

const NAMES = ['Khánh Linh', 'Tuấn Kiệt', 'Lan Anh', 'Thảo Vy', 'Gia Bảo', 'Phương Trang', 'Hoàng Nam', 'Bảo Trâm'];
const known = { names: NAMES.map((n, i): [string, string] => [`p${i}`, n]), rounds: [
  // day 1: Lan Anh voted Kiệt, Linh voted Trang, a tie that hanged nobody is not in this match
  { d: 1, v: [['p2', 'p1'], ['p0', 'p5'], ['p1', 'p4'], ['p7', 'p1']] as Array<[string, string]>, out: 'p5' },
  { d: 2, v: [['p4', 'p1'], ['p6', 'p4'], ['p0', 'p1']] as Array<[string, string]>, out: 'p1' },
], died: [['p5', 1, 'lynch'], ['p1', 2, 'lynch'], ['p7', 3, 'night']] as Array<[string, number, string]> };
const recall = (self: string, day = 3, extra: Parameters<typeof recallOf>[4] = {}, claims: Array<{ by: string; role: string; wolves: string[]; goods: string[] }> = []): Recall =>
  recallOf({ known, claims }, self, day, (n) => shortNames(n, false, true), extra)!;

test('a ballot nobody cast is not remembered, one that was is', () => {
  const lan = recall('p2');
  assert.equal(misremembers('t nhớ nó vote t ngày 1', lan), true, 'nobody voted her on day 1');
  assert.equal(misremembers('t nhớ nó vote Kiệt ngày 1', lan), false, 'no name before "nó": nothing to check');
  assert.equal(misremembers('Linh nói Nam kỳ, hôm qua nó vote t', lan), false, 'two names: "nó" is not guessed');
  assert.equal(misremembers('Kiệt đừng có kêu, ngày 1 nó vote t mà, t nhớ nha', lan), true);
  assert.equal(misremembers('ngày 1 t vote Kiệt đó', lan), false);
  assert.equal(misremembers('Linh vote t ngày 2 mà giờ giả bộ', lan), true);
  assert.equal(misremembers('Trâm vote Kiệt hai lần rồi', lan), true);
  assert.equal(misremembers('Linh vote Kiệt ngày 2 thiệt', lan), false);
  assert.equal(misremembers('hôm qua Nam vote Bảo', lan), false);
  assert.equal(misremembers('hôm qua Nam vote Kiệt', lan), true);
  for (const fine of ['đừng vote t', 'sao Linh vote t ngày 1?', 'mai t vote Linh', 'nếu Linh vote t thì tính sau', 'Nam vote Linh đi', 't vote Linh đây', 'ngày 1 Linh đâu có vote Kiệt'])
    assert.equal(misremembers(fine, lan), false, fine);
  assert.equal(keepTrue('Linh vote t ngày 5 mà giờ vẫn giả bộ, ghét ghê', lan), 'giờ vẫn giả bộ, ghét ghê');
  assert.equal(keepTrue('ngày 1 Kiệt vote t', lan), '');
});

test('a check needs the claim; a tie needs a tie; a quote is not one\'s own words put in another mouth', () => {
  const lan = recall('p2');
  assert.equal(misremembers('Linh soi ra Nam là sói rồi', lan), true);
  assert.equal(misremembers('Linh soi ra Nam là sói rồi', recall('p2', 3, {}, [{ by: 'p0', role: 'seer', wolves: ['p6'], goods: [] }])), false);
  assert.equal(misremembers('Linh soi ai thì nói đi', lan), false);
  const told = recall('p2', 3, { said: [{ senderId: 'p0', text: 't là tiên tri, soi Nam ra sói' }] });
  assert.equal(misremembers('vote Nam vì Linh soi trúng đó', told), false, 'the claim reader missed it, the line did not');
  assert.equal(misremembers('vote Trang vì Linh soi trúng đó', told), true);
  assert.equal(misremembers('đừng hòa nữa mà', lan), true);
  const vy = recall('p3', 3, { said: [{ senderId: 'p3', text: 'thấy Nam im im đáng nghi quá' }, { senderId: 'p6', text: 'ờ thì tui đang nghe' }] });
  assert.equal(misremembers('câu im im đáng nghi quá đó m nói mà Nam', vy), true);
  assert.equal(misremembers('câu thì tui đang nghe đó m nói mà Nam', vy), false);
  assert.equal(misremembers('câu im im đáng nghi quá đó Nam nói mà', vy), true);
  assert.equal(misremembers('Nam bảo thấy Nam im im đáng nghi quá mà', vy), true);
  assert.equal(misremembers('Nam bảo ờ thì tui đang nghe', vy), false);
  assert.equal(falseAccount('ngày 1 Kiệt vote Lan Anh đó', { recall: lan, names: NAMES, self: 'Lan Anh', claimed: [], voted: [], to: [], seer: false }), true);
});

test('a short name that opens another seat\'s name is not used', () => {
  const short = shortNames(['Gia Bảo', 'Bảo Châu', 'Thảo Vy', 'Vy Vy', 'Lan Anh'], false, true);
  assert.equal(short.get('Gia Bảo'), 'Gia Bảo');
  assert.equal(short.get('Thảo Vy'), 'Thảo Vy');
  assert.equal(shortNames(['Gia Bảo', 'Bảo Châu']).get('Gia Bảo'), 'Bảo', 'what a person types is still read');
});

test('a ballot pulled back that never moved is not explained', () => {
  const lan = recall('p2');
  assert.equal(misremembers('ủa em loạn hồi nào đâu ta, em rút vì nghe Kiệt đổi ý thôi chớ', lan), true);
  assert.equal(misremembers('t đã đổi phiếu vì Linh nói nghe hợp lý', lan), true);
  // saying it as the ballot is being moved, or after it did move
  assert.equal(misremembers('ok tui rút vì nghe Kiệt nói cũng có lý nha', lan), false);
  assert.equal(misremembers('thôi tui đổi phiếu vì Kiệt đây', lan), false);
  const moved = recallOf({ known, switched: [{ day: 2, by: 'p2', from: 'p1', to: 'p4' }] }, 'p2', 3, shortNames)!;
  assert.equal(misremembers('em rút vì nghe Kiệt đổi ý thôi chớ', moved), false);
});

test('a reason held against somebody may leave them out', () => {
  const lan = recall('p2');
  // about Linh (p0): she voted Trang on day 1, Kiệt on day 2, never moved, never claimed, is alive
  for (const lie of ['vote t hôm qua mà giờ giả bộ', 'nó vote t hoài', 'đổi phiếu hoài', 'khai tiên tri mà kỳ', 'chết đêm đó rồi còn gì']) {
    assert.equal(misremembers(lie, lan), lie === 'vote t hôm qua mà giờ giả bộ', `said at large: ${lie}`);
    assert.equal(misremembers(lie, lan, 'p0'), true, lie);
  }
  assert.equal(keepTrue('đổi phiếu hoài, nghe giả', lan, 'p0'), 'nghe giả');
  for (const fine of ['ngày 1 vote Trang mà giờ im', 'vote cho chắc', 'vote Trâm luôn', 'hôm qua vote Kiệt rồi giờ chối', 'hiền quá đâm nghi']) assert.equal(misremembers(fine, lan, 'p0'), false, fine);
  // the speaker's own ballot, told without "t"
  assert.equal(misremembers('hôm qua vote Gia Bảo mà sai', recall('p6'), 'p0'), false);
});

test('a death and a claim are told as they were; English too', () => {
  const lan = recall('p2', 4);
  assert.equal(misremembers('Trâm nhận tiên tri ngày 1 rồi chết đêm đó', recall('p2', 4, {}, [{ by: 'p7', role: 'seer', wolves: [], goods: [] }])), true);
  assert.equal(misremembers('Trâm nói hay mà, rồi ông ấy chết đêm đó ngày 1', lan), true);
  assert.equal(misremembers('Trâm bị cắn đêm ngày 2', lan), false);
  assert.equal(misremembers('Kiệt chết đêm qua', lan), true, 'hanged, not bitten');
  assert.equal(misremembers('Linh khai tiên tri rồi mà', lan), true);
  assert.equal(misremembers('Nam voted for Gia Bảo on day 2', lan), false);
  assert.equal(misremembers('Nam voted for Kiệt on day 2', lan), true);
  assert.equal(misremembers('Linh voted Kiệt twice', lan), true);
  assert.equal(misremembers("Linh didn't vote me on day 1", lan), false);
  assert.equal(misremembers('Linh claimed to be the seer', lan), true);
  const told = recall('p2', 4, { said: [{ senderId: 'p2', text: 'i really think nam is a wolf here' }] });
  assert.equal(misremembers('Nam said i really think nam is a wolf here', told), true);
});

test('talk, moves, ballots, doubts and questions are counted, not guessed', () => {
  const table = { ...known, talked: [['p1', 4], ['p6', 3], ['p3', 1]] as Array<[string, number]> };
  const at = (now: Parameters<typeof recallOf>[4] = {}, switched: Array<{ day: number; by: string; from: string; to: string }> = []) => recallOf({ known: table, switched }, 'p2', 3, (n) => shortNames(n, false, true), now)!;
  const r = at();
  assert.equal(misremembers('mình thấy Kiệt im quá', r), true);
  assert.equal(misremembers('Vy im quá', r), false, 'true, and only being said');
  assert.equal(keepTrue('Vy im quá, hơi lạ', r, 'p3'), 'hơi lạ', 'never kept as a reason');
  assert.equal(misremembers('t thấy Kiệt với Nam nói nhiều nhất', r), false);
  assert.equal(misremembers('t thấy Kiệt với Vy nói nhiều nhất', r), true);
  const once = [{ day: 2, by: 'p4', from: 'p1', to: 'p6' }];
  assert.equal(misremembers('Gia Bảo đổi phiếu qua lại mãi', at({}, once)), true);
  // another name each day counts too: Gia Bảo closed day 2 on one and opens day 3 on another
  assert.equal(misremembers('Gia Bảo đổi phiếu hoài', at({ votes: [{ voterId: 'p4', targetId: 'p6' }] }, once)), false);
  assert.equal(misremembers('Gia Bảo đổi phiếu qua lại mãi', at({}, [...once, { day: 2, by: 'p4', from: 'p6', to: 'p1' }])), false);
  assert.equal(misremembers('giờ lại nhảy qua dí Kiệt cho nhanh', at({ votes: [] })), true);
  assert.equal(misremembers('giờ lại nhảy qua dí Kiệt cho nhanh', at({ votes: [{ voterId: 'p6', targetId: 'p1' }] })), false);
  assert.equal(misremembers('Vy t vẫn ngờ', at({ doubted: ['p1'] })), true);
  assert.equal(misremembers('t vẫn ngờ Vy', at({ doubted: ['p3'] })), false);
  const said = [{ senderId: 'p3', text: 'ừ thì nói đại á' }, { senderId: 'p6', text: 'nói đại là sao?' }, { senderId: 'p1', text: 'Vy sao vậy?' }];
  assert.equal(misremembers('Nam nói đại á, t thấy đúng', at({ said })), true);
  assert.equal(misremembers('Vy nói đại á', at({ said })), false);
  assert.equal(misremembers('ừ em hỏi Vy đó', at({ said })), true);
  assert.equal(misremembers('Kiệt hỏi em hả', at({ said })), true);
  assert.equal(misremembers('Kiệt hỏi em hả', at({ said: [{ senderId: 'p1', text: 'Lan Anh đâu rồi, sao im vậy?' }] })), false);
});
