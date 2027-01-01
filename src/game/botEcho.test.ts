import test from 'node:test';
import assert from 'node:assert/strict';
import { shortEcho } from './botVoice.ts';

const names = ['Kiệt', 'Linh', 'Hải', 'Vy', 'Khôi', 'Trâm', 'Đức Anh'];

test('a few words of somebody else handed back are an echo', () => {
  const caught: Array<[string, string]> = [
    ['noi nhieu la soi a. vo ly', 'ừ, nói nhiều là sói hả'],
    ['t linh cảm không ưa Kiệt thôi', 'ừ, cảm giác thôi'],
    ['ừ, cảm giác thôi', 'ừ, vibe thôi, chưa chắc'],
    ['Hải diễn hơi sâu', 'Hải diễn thật mà, đúng đó'],
    ['Dồn phiếu cho Linh đi', 'Linh dồn phiếu cho chắc nha'],
  ];
  for (const [theirs, mine] of caught) {
    assert.ok(shortEcho(mine, [theirs], names), mine);
  }
});

test('agreeing, answering, voting and asking back are what people do', () => {
  const free: Array<[string, string]> = [
    ['Linh sói chắc luôn', 'ừ'],
    ['Linh sói chắc luôn', 'chuẩn, ờ ha +1'],
    ['Linh sói chắc luôn', 'haha kk =))'],
    ['ai là sói v', 'Linh á'],
    ['vote Linh đi', 't vote Linh'],
    ['t cấn Linh', 'cấn cái gì?'],
    ['Linh diễn hơi sâu', 'ủa diễn hả?'],
    ['ông tin Linh không?', 'không tin'],
    ['trưa nay ai ăn gì chưa, đói quá', 'đói thiệt, chưa ăn nè'],
    ['nghi Kiệt đấy', 'ông nghi tui hả'],
    ['bà hỏi vậy làm gì', 'em hỏi thiệt mà'],
    ['sao vote t', 'sao vote em v anh'],
    ['từ từ Hải, nói nè', 'ừ, nói đi Vy'],
    ['tui nghi ông, tui cũng ngờ ông', 'ông cứ nghĩ vậy đi'],
    ['mình đang nghi Kiệt á, hiền quá đâm nghi', 'haha nghi t hoài, t hiền thiệt mà'],
    ['Khôi là Sói đó mấy đứa, anh soi rồi', 'ông soi Khôi v ạ'],
    ['tiếc Vy quá, mới hôm qua còn chat', 'ừ, tiếc thật'],
    ['nay nóng ghê', 'nóng thiệt á hahaha'],
    ['t buồn ngủ quá trời', 'ông buồn ngủ vậy thì ngủ đi nè'],
    ['ván này rối quá', 'ừ, ván này rối thiệt'],
    ['hello ae', 'hello ông'],
    ['t nghi ai đó đang tính gì', 'ừ, Linh nghi ai vậy'],
    ['Kiệt nghĩ Vy lạ chỗ nào', 'ừ, Vy nghĩ sao?'],
    ['Hải sạc pin gì v', 'pin gì nữa 😂'],
    ['nó nói lạ lạ, k nói rõ', 'ủa em hông rõ nữa anh'],
    ['thôi để trắng đi', 'thôi, tui để trắng cho chắc'],
    ['tui nghi Vy á', 'ừ, nghi Hải á'],
    ['ơ t làm trưởng làng à', 'em làm trưởng làng luôn á'],
    ['Linh im quá', 'Linh im thiệt, mà hôm qua Vy đổi phiếu kìa'],
  ];
  for (const [theirs, mine] of free) assert.ok(!shortEcho(mine, [theirs], names), `${theirs} → ${mine}`);
});
