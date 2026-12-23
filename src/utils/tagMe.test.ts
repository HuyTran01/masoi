import test from 'node:test';
import assert from 'node:assert/strict';
import { tagMe } from './tagMe.ts';

test('the reader is marked wherever their name stands alone (QA1 #8)', () => {
  assert.equal(tagMe('Khách 451 bị treo cổ. Khách 4510 thì không.', 'Khách 451', 'vi'), 'Khách 451 (bạn) bị treo cổ. Khách 4510 thì không.');
  assert.equal(tagMe('An voted for Anh', 'An', 'en'), 'An (you) voted for Anh');
  assert.equal(tagMe('A (1) left', 'A (1)', 'en'), 'A (1) (you) left');
  assert.equal(tagMe('nobody', undefined, 'en'), 'nobody');
  assert.equal(tagMe('Bạn đã chết', 'Bạn', 'vi'), 'Bạn đã chết'); // no "Bạn (bạn)"
});

test('another player whose name holds mine is not marked, and the other way round (QA3)', () => {
  const table = ['Huy', 'Đức Huy', 'Huy Hoàng (Bot)'];
  const news = 'Đức Huy bầu Huy. Huy Hoàng (Bot) và Huy Hoàng im lặng.';
  assert.equal(tagMe(news, 'Huy', 'vi', table), 'Đức Huy bầu Huy (bạn). Huy Hoàng (Bot) và Huy Hoàng im lặng.');
  assert.equal(tagMe(news, 'Đức Huy', 'vi', table), 'Đức Huy (bạn) bầu Huy. Huy Hoàng (Bot) và Huy Hoàng im lặng.');
  assert.equal(tagMe('Huy voted for Đức Huy', 'Đức Huy', 'en', table), 'Huy voted for Đức Huy (you)');
});
