import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ballot, chaptersOf, cleanThoughts, readingOrder, teaserThought, twoFaced, type MindTable } from './botStory.ts';
import { fixturePlayers, fixtureStory, fixtureThoughts, ME } from '../../e2e/botFixture.ts';

const players = fixturePlayers(8);
const table: MindTable = { players, story: fixtureStory(8), meId: ME, thoughts: cleanThoughts(fixtureThoughts(8), players) };
const nameOf = (id: string) => players.find((p) => p.id === id)!.name;

test('the teaser is a Wolf thinking about me', () => {
  const t = teaserThought(table)!;
  assert.equal(nameOf(t.playerId), 'Kim Ngân');
  assert.equal(t.aboutId, ME);
});

test('without a Wolf in sight, words that point away from the thought lead', () => {
  const only = (thoughts: MindTable['thoughts']) => teaserThought({ ...table, thoughts });
  const plain = { playerId: 'bot_1', day: 1, when: 'dawn' as const, think: 'nghĩ về mình', aboutId: ME, at: 1 };
  const split = { playerId: 'bot_3', day: 1, when: 'dawn' as const, think: 'nghi bà Ngân', aboutId: 'bot_7', said: 'Đức Huy lạ quá', at: 2 };
  assert.equal(only([plain, split])!.at, 2);
  assert.equal(only([plain])!.at, 1);
  assert.equal(only([]), null);
  assert.equal(only([{ ...plain, playerId: ME }]), null, 'never my own head');
  assert.equal(only([{ ...plain, think: '', said: 'ừ' }]), null, 'a teaser is a thought');
});

test('who is read first: the Wolf that thought about me, then the bots that voted me, then the rest by seat', () => {
  assert.deepEqual(readingOrder(table).map(nameOf), ['Kim Ngân', 'Đức Huy', 'Tuấn Kiệt', 'Bảo Châu', 'Minh Hoàng']);
});

test('only a Wolf of that moment is two-faced', () => {
  const t = table.thoughts.find((x) => x.playerId === 'bot_7' && x.said)!;
  assert.equal(twoFaced(t, table), true);
  assert.equal(twoFaced(table.thoughts.find((x) => x.playerId === 'bot_3')!, table), false);
  // a Cursed bitten on night 2 was still a villager on day 1
  const story = fixtureStory(8);
  story.ch[1].roles = story.ch[1].roles.map((r, i) => (i === 7 ? 'villager' : r));
  assert.equal(twoFaced(t, { ...table, story }), false);
});

test('a bot reads night by night', () => {
  assert.deepEqual(chaptersOf(table.thoughts, 'bot_7').map((c) => `${c.k}${c.day}:${c.items.length}`), ['night1:1', 'day1:2', 'night2:1', 'day2:1']);
});

test('an English screen reads the English words where there are any', () => {
  const t = { playerId: 'bot_1', day: 1, when: 'vote', at: 1, think: 'nghĩ', said: 'nói', thinkEn: 'thought' };
  const read = (lang: 'vi' | 'en') => cleanThoughts([t], players, lang).map((x) => [x.think, x.said])[0];
  assert.deepEqual(read('en'), ['thought', 'nói']);
  assert.deepEqual(read('vi'), ['nghĩ', 'nói']);
});

test('a ballot thought again says whether it moved', () => {
  const v = (when: 'dawn' | 'vote' | 'revote', aboutId?: string) => ({ playerId: 'bot_1', day: 1, when, think: 'x', at: 1, ...(aboutId ? { aboutId } : {}) });
  const day = [v('dawn', ME), v('vote', ME), v('revote', ME), v('revote', 'bot_2'), v('revote')];
  assert.deepEqual(day.map((_, i) => ballot(day, i)), [null, 'vote', 'still', 'switch', null]);
  const blank = [v('vote', ME), v('revote'), v('revote', ME)];
  assert.equal(ballot(blank, 2), 'switch', 'back from a blank ballot');
});

test('missing or broken data shows nothing, never an error', () => {
  for (const raw of [undefined, null, 'x', 3, {}, [null, 4, 'a', {}]]) assert.deepEqual(cleanThoughts(raw, players), []);
  const ok = { playerId: 'bot_1', day: 1, when: 'vote', think: 'a', at: 1 };
  const bad = [{ ...ok, playerId: 'nobody' }, { ...ok, when: 'later' }, { ...ok, day: 0 }, { ...ok, at: 'x' }, { ...ok, think: { a: 1 }, said: 5 }];
  assert.deepEqual(cleanThoughts(bad, players), []);
  const [t] = cleanThoughts([{ ...ok, think: `a\n\u202Eb ${'x'.repeat(900)}`, aboutId: 'nobody', extra: '<b>' }], players);
  assert.equal(t.think.length, 200);
  assert.ok(t.think.startsWith('a b x'));
  assert.ok(!('aboutId' in t) && !('extra' in t));
  assert.equal(teaserThought({ ...table, thoughts: [] }), null);
  assert.deepEqual(readingOrder({ ...table, thoughts: [] }), []);
  assert.ok(readingOrder({ ...table, story: { v: 1, ch: [] } }).length);
  assert.ok(readingOrder({ ...table, story: null }).length);
});
