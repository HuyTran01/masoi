// A bot does not say another's line back as its own, or its own again turned round: compared on the bones of the
// line (names, pronouns and filler out), so swapping "tui" for "em" does not get it through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable } from '../game/botTable.ts';
import { buildBotAiPrompt, sanitizeBotAiView } from '../game/botAi.ts';
import { turn } from './talkRig.ts';

const SAID = 'khôi chết sớm vậy ai biết gì đâu bà';
// near verbatim: worth another draft. BONE only has the same bones: said as written when waited or called for
const APED = 'khôi chết sớm vậy ai biết gì đâu á';
const BONE = 'ừ đúng á, khôi chết sớm quá nên tui cũng chịu';
const OWN_IDEA = 'hôm qua Vy đổi phiếu phút chót đó, hỏi Vy coi';

test('a bot answering a bot: another idea is asked for, and aping twice means silence', async () => {
  const better = await turn({ who: 'Đức Huy', asker: 'Linh', asked: SAID, write: [APED, OWN_IDEA] });
  assert.equal(better.asked.length, 2);
  assert.match(better.asked[1].redo ?? '', /khôi chết sớm/);
  assert.equal(better.asked[1].aped, true);
  assert.match(better.line, /đổi phiếu/, better.line);
  const still = await turn({ who: 'Đức Huy', asker: 'Linh', asked: SAID, write: [APED, 'khôi chết sớm quá chừng, em chịu'] });
  assert.equal(still.line, '', still.line);
});

test('a person waiting is still answered when the second draft apes too', async () => {
  const got = await turn({ who: 'Đức Huy', asker: 'Tèo', asked: SAID, write: [APED, 'thì khôi chết sớm quá, em chịu thôi'] });
  assert.equal(got.asked.length, 2);
  assert.match(got.line, /khôi chết sớm/, got.line);
});

test('its own line again with other pronouns is rewritten', async () => {
  const chat: Array<[string, string]> = [['Đức Huy', 'tui loạn hồi nào ta, tui rút vì nghe Kiệt nói xong đổi ý thôi'], ['Linh', 'ủa chứ sao ông rút']];
  const got = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ủa chứ sao ông rút', chat: [...chat], write: ['ủa em loạn hồi nào đâu ta, em rút vì nghe Kiệt đổi ý thôi chớ', OWN_IDEA] });
  // asked why: the same reason again is what a person does
  assert.equal(got.asked.length, 1, got.asked[0].redo);
  const unasked = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'thấy ông loạn quá', chat: [chat[0], ['Linh', 'thấy ông loạn quá']], write: ['ủa em loạn hồi nào đâu ta, em rút vì nghe Kiệt đổi ý thôi chớ', OWN_IDEA] });
  assert.equal(unasked.asked.length, 2, unasked.line);
  assert.match(unasked.line, /đổi phiếu/, unasked.line);
});

test('a short yes, and a claimed Seer telling its check again, are left alone', async () => {
  const yes = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ông vote Kiệt đó hả', write: ['ừ t vote Kiệt đó'] });
  assert.equal(yes.asked.length, 1);
  assert.match(yes.line, /Kiệt/);
  const asked: Array<[string, string]> = [['Đức Huy', 'Linh, hôm qua sao bà vote Trâm vậy?'], ['Linh', 'chịu']];
  const other = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'chịu', chat: [...asked, ['Vy', 'ờ'], ['Trâm', 'ờ']], write: ['Vy, hôm qua sao bà vote Linh vậy?'] });
  assert.equal(other.asked.length, 1, 'another person, another ballot: not the same question');
  const table = newTable();
  table.claims.push({ by: 'p0', role: 'seer', wolves: ['p2'], goods: [], day: 2, replies: [] });
  const check = 'tui tiên tri, đêm qua soi Kiệt ra sói đó';
  const again = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ai soi gì đâu', chat: [['Đức Huy', check], ['Kiệt', 'xạo'], ['Linh', 'ai soi gì đâu']], write: ['t tiên tri mà, đêm qua soi Kiệt ra sói đó'], table });
  assert.equal(again.asked.length, 1, again.asked[0].redo);
  const bare = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ai soi gì đâu', chat: [['Đức Huy', check], ['Linh', 'ai soi gì đâu']], write: ['tui soi Kiệt ra sói đó, đêm qua luôn'], table });
  assert.equal(bare.asked.length, 1, bare.asked[0].redo);
});

test('two bots asked at once: the words are compared again as the line goes out', async () => {
  const mine = 'hôm qua Vy đổi phiếu phút chót đó';
  const alone = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ai đáng nghi', write: [mine] });
  assert.notEqual(alone.line, '');
  const beaten = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ai đáng nghi', write: [mine], meanwhile: ['Kiệt', 'ủa hôm qua Vy đổi phiếu phút chót á'] });
  assert.equal(beaten.line, '', beaten.line);
});

test('the second draft is told to bring another idea, not the same one reworded', () => {
  const view = { kind: 'chat', lang: 'vi', round: 2, self: { id: 'p0', name: 'Đức Huy', roleId: 'villager' }, players: [{ id: 'p0', name: 'Đức Huy', alive: true }, { id: 'p1', name: 'Linh', alive: true }], chat: [], redo: APED, aped: true };
  const clean = sanitizeBotAiView(view);
  assert.ok(clean);
  assert.equal(clean.aped, true);
  const { user } = buildBotAiPrompt(clean);
  assert.match(user, /ý khác hẳn/);
  assert.doesNotMatch(user, /giữ ý cũ/);
});

test('a few words of another handed back: said as written when waited or called for, with no second call', async () => {
  const said = 'Hải diễn hơi sâu';
  const nod = 'Hải diễn thật mà, đúng đó';
  for (const asker of ['Tèo', 'Linh']) {
    const got = await turn({ who: 'Đức Huy', asker, asked: said, write: [nod, OWN_IDEA] });
    assert.equal(got.asked.length, 1);
    assert.match(got.line, /diễn thật/, got.line);
  }
  const passing = await turn({ who: 'Đức Huy', asker: 'Linh', asked: said, why: { t: 'answer', from: 'Linh', text: said, toMe: false }, write: [nod, OWN_IDEA] });
  assert.equal(passing.asked.length, 1);
  assert.equal(passing.line, '', passing.line);
});

test('the four ways out of a copy', async () => {
  const chat: Array<[string, string]> = [['Vy', SAID], ['Linh', 'ai đáng nghi']];
  const go = (write: string[], why?: Parameters<typeof turn>[0]['why']) => turn({ who: 'Đức Huy', asker: 'Linh', asked: 'ai đáng nghi', chat: [...chat], write, why });
  // nobody waits and nobody called: not said, and no second call
  const idle = await go([BONE, OWN_IDEA], { t: 'answer', from: 'Linh', text: 'ai đáng nghi', toMe: false });
  assert.deepEqual([idle.asked.length, idle.line], [1, '']);
  // called, only the bones match: the first line as it is
  const bones = await go([BONE, OWN_IDEA]);
  assert.equal(bones.asked.length, 1);
  assert.match(bones.line, /khôi chết sớm/, bones.line);
  // near verbatim: written again once
  const near = await go([APED, OWN_IDEA]);
  assert.equal(near.asked.length, 2, near.line);
  // the table is on it: never silent over this
  for (const [write, calls] of [[[BONE], 1], [[APED, APED], 2]] as const) {
    const cornered = await go([...write], { t: 'defend', by: ['Linh', 'Vy'], votes: 2 } as Parameters<typeof turn>[0]['why']);
    assert.equal(cornered.asked.length, calls, cornered.line);
    assert.notEqual(cornered.line, '');
  }
});

test('a rewrite of a long echo goes through the memory door like any line', async () => {
  const made = await turn({ who: 'Đức Huy', asker: 'Tèo', asked: SAID, write: [APED, 'ngày 1 Tèo vote Đức Huy rõ ràng'] });
  assert.equal(made.asked.length, 2);
  assert.doesNotMatch(made.line, /vote Đức Huy/, made.line);
});
