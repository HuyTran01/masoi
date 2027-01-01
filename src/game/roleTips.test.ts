// The role handbooks: one for every role, short, naming nobody, ordering nothing and putting no line in a mouth.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ROLES } from './roles.ts';
import { ROLE_TIPS, TABLE_TIPS, type Tips } from './roleTips.ts';

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const pages: Array<[string, Tips, number]> = [['table', TABLE_TIPS, 180], ...Object.entries(ROLE_TIPS).map(([k, v]): [string, Tips, number] => [k, v, 130])];
// the names the game hands out: Solo's seats and the personas
const names = [
  ...(/const BOT_NAMES = \[([\s\S]*?)\];/.exec(fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'))?.[1].matchAll(/'([^']+)'/g) ?? []),
  ...fs.readFileSync(new URL('./botPersona.ts', import.meta.url), 'utf8').matchAll(/^\s*'(\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+)': P\(/gmu),
].map((m) => m[1].replace(/\s*\(.*\)/, ''));

test('every role has a handbook in both languages, within its length', () => {
  assert.deepEqual(Object.keys(ROLE_TIPS).sort(), Object.keys(ROLES).sort());
  for (const [id, tips, max] of pages)
    for (const text of [tips.vi, tips.en]) assert.ok(words(text) > 40 && words(text) <= max, `${id}: ${words(text)} words, at most ${max}`);
});

test('experience, not a script: no names, no quoted lines, no numbers, no orders', () => {
  assert.ok(names.length > 20, 'the name lists are read');
  for (const [id, tips] of pages)
    for (const text of [tips.vi, tips.en]) {
      for (const name of names) assert.ok(!text.includes(name), `${id} names ${name}`);
      assert.doesNotMatch(text, /["“”«»]|(?<![\p{L}])['‘][^'’]{3,}['’](?![\p{L}])/u, `${id} quotes a line`);
      assert.doesNotMatch(text, /\d|%/, `${id} carries a number`);
    }
  for (const [id, tips] of pages) {
    assert.doesNotMatch(tips.vi, /(?<![\p{L}])(?:hãy|nếu)(?![\p{L}])/iu, `${id} gives an order`);
    assert.doesNotMatch(tips.en, /(?<![\p{L}])(?:always|never|must|should) /iu, `${id} gives an order`);
  }
});
