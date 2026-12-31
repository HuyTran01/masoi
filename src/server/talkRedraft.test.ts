// What a turn to talk does when the second draft after a copy does not work out: chatter is dropped, a defence is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { turn, type Turn } from './talkRig.ts';

const SAID = 't dân thiệt mà, treo t là mất một dân đó';
const chat: Array<[string, string]> = [['Linh', 'khôi chết sớm vậy ai biết gì đâu bà']];
const APED = 'khôi chết sớm quá nên tui cũng chịu ai biết gì đâu';

test('unprompted chatter that copies and has no second draft stays quiet, it types no grunt from nowhere', async () => {
  const got = await turn({ who: 'Đức Huy', asker: 'Linh', asked: '', chat: [...chat], why: { t: 'chat' }, write: [APED, ''] });
  assert.equal(got.asked.length, 2);
  assert.equal(got.line, '', got.line);
});

const CALLED = [{ t: 'defend', by: ['Linh', 'Vy'], votes: 2 }, { t: 'accused', by: 'Tèo', at: 'Đức Huy' }] as const;
for (const given of CALLED) {
  const why = given as Turn['why'] & { t: string };
  test(`${why.t}: a bot the table is on still says something when both drafts sound like what was said`, async () => {
    const got = await turn({ who: 'Đức Huy', asker: 'Linh', asked: '', chat: [['Đức Huy', SAID], ['Tèo', 'Huy là sói đó']], why, write: [SAID.replace('đó', 'á'), 'treo t là mất một dân, t dân thiệt'] });
    assert.equal(got.asked.length, 2);
    assert.notEqual(got.line, '', 'silent');
  });
  test(`${why.t}: a line another bot posted meanwhile does not swallow the defence`, async () => {
    const got = await turn({ who: 'Đức Huy', asker: 'Linh', asked: '', chat: [['Tèo', 'Huy là sói đó']], why, write: [SAID], meanwhile: ['Vy', 't dân thiệt mà treo t là mất một dân á'] });
    assert.notEqual(got.line, '', 'silent');
  });
}
