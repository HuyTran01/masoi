import assert from 'node:assert/strict';
import test from 'node:test';
import { castName, LIVES, personaOf, PERSONAS, personLines } from './botPersona.ts';

const NAMES = Object.keys(PERSONAS);
const all = NAMES.flatMap((name) => (['vi', 'en'] as const).map((lang) => ({ name, lang, life: LIVES[name]?.[lang] })));

test('everybody in the cast is a whole person in both languages', () => {
  assert.equal(NAMES.length, 29);
  assert.deepEqual(Object.keys(LIVES).sort(), [...NAMES].sort());
  for (const { name, lang, life } of all) {
    for (const key of ['doi', 'tinhKy', 'go'] as const) assert.ok(life[key].length > 10, `${name} ${lang} ${key}`);
    assert.equal(life.mauDoi.length, 3, `${name} ${lang}`);
  }
});

// a sample about the game is copied straight into the chat
const GAME = /(?<!\p{L})(sói|vote|soi|treo|phiếu|tiên tri|dân làng|làng|cắn|chết|giết|nghi|phù thủy|bảo vệ|thợ săn|wolf|wolves|votes?|seer|villager|village|hang|lynch|witch|guard|hunter|bite|kill|die|dead|sus|suspect|claim|role)(?!\p{L})/iu;

test('no sample message touches the game, and no two people share one', () => {
  for (const { name, lang, life } of all) for (const m of life.mauDoi) assert.doesNotMatch(m, GAME, `${name} ${lang}: ${m}`);
  for (const lang of ['vi', 'en'] as const) {
    const mine = all.filter((x) => x.lang === lang);
    const said = mine.flatMap((x) => x.life.mauDoi.map((m) => m.toLowerCase()));
    assert.equal(new Set(said).size, said.length, `${lang} samples repeat`);
    assert.equal(new Set(mine.map((x) => x.life.go)).size, mine.length, `${lang} two type alike`);
  }
});

test('the pronoun a person types with is the one its scripted lines use', () => {
  for (const name of NAMES) assert.match(LIVES[name].vi.go, new RegExp(`xưng ${PERSONAS[name].xung}(?!\\p{L})`, 'u'), name);
});

test('two lines, in the language asked', () => {
  const vi = personLines('«Gia Bảo»', 'vi');
  assert.equal(vi.split('\n').length, 2);
  assert.match(vi, /^Bạn là «Gia Bảo», 19 tuổi/);
  assert.equal(personLines('Gia Bảo', 'both'), vi);
  assert.match(personLines('Gia Bảo', 'en'), /^You are «Gia Bảo», 19,/);
});

test('no two seats at a full table are the same person', () => {
  const pool = NAMES.slice(0, 14);
  // seats left by people, a numbered double and a renamed bot, some of which hash onto each other
  const table = [...pool, 'Gia Bảo 2', 'Cu Tèo', 'Mười Ớt', 'Cái Bống', 'Tư Ếch', 'Cyan (bot)'];
  assert.equal(table.length, 20);
  const cast = table.map((n) => castName(n, table));
  assert.equal(new Set(cast).size, 20);
  assert.deepEqual(table.slice().reverse().map((n) => castName(n, table)), cast.slice().reverse(), 'the order of the table does not matter');
  for (const n of pool) assert.equal(castName(n, table), n);
  assert.equal(personaOf('Gia Bảo 2'), PERSONAS['Gia Bảo']);
});
