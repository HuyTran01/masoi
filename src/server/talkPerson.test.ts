// How a line reads as one person talking: who calls whom what, and what may count as a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { turn } from './talkRig.ts';

test('nobody borrows the way the other one says "I" and "you", and a woman is not "anh"', async () => {
  // thu-online-10 and cham b2/b3, word for word
  for (const [who, asker, asked, written, want] of [
    ['Thảo Vy', 'Gia Bảo', 'sao chị vote Bảo v ạ', 'em vote Bảo mà, hỏi hoài', 'tui vote bảo mà, hỏi hoài'],
    ['Bảo Trâm', 'Gia Bảo', 'sao chị lại nghi em v ạ', 'sao anh nghi em hả? tại Bảo chỉ tay', 'sao anh nghi mình hả? tại bảo chỉ tay'],
    ['Đức Anh', 'Tuấn Kiệt', 'ông nghi tui hả, nói rõ coi', 'ông nghi ông vì ngồi im, t nói thật thôi', 't nghi ông vì ngồi im, t nói thật thôi'],
    ['Gia Bảo', 'Bảo Trâm', 'mình nghi Bảo á', 'sao anh Trâm hỏi em v ạ', 'sao chị trâm hỏi em v ạ'],
  ] as const) {
    const got = await turn({ who, asker, asked, write: [written] });
    assert.equal(got.line.toLowerCase().replace(/[.]$/, ''), want.toLowerCase(), `${who}: ${written}`);
  }
});

test('"em" that means somebody else is left alone', async () => {
  for (const [who, written] of [
    ['Thảo Vy', 'tội em Bảo ghê, anh em ơi bình tĩnh'],
    ['Gia Bảo', 'em vote chị Trâm v ạ'],
  ] as const) {
    const got = await turn({ who, asker: 'Bảo Trâm', asked: 'ai đó nói gì đi', write: [written] });
    assert.match(got.line, /\bem\b/i, `${who}: ${got.line}`);
  }
});
