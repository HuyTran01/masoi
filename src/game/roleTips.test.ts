// A seat gets every rule of its role and a few tips of its own: same bot, same match, same set; no line to say.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ROLES } from './roles.ts';
import { COMMON_RULES, drawTips, ROLE_RULES, ROLE_TIPS, TABLE_TIPS } from './roleTips.ts';
import type { RoleId } from '../types/game.ts';

const roles = Object.keys(ROLES) as RoleId[];
const langs = ['vi', 'en'] as const;
const every = [...COMMON_RULES, ...TABLE_TIPS, ...Object.values(ROLE_RULES).flat(), ...Object.values(ROLE_TIPS).flat()];
// the names the game hands out: Solo's seats and the personas
const names = [
  ...(/const BOT_NAMES = \[([\s\S]*?)\];/.exec(fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'))?.[1].matchAll(/'([^']+)'/g) ?? []),
  ...fs.readFileSync(new URL('./botPersona.ts', import.meta.url), 'utf8').matchAll(/^\s*'(\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+)': P\(/gmu),
].map((m) => m[1].replace(/\s*\(.*\)/, ''));

test('every seat gets all the rules of its role and a few tips of its own, the same each time', () => {
  for (const role of roles)
    for (const lang of langs) {
      const got = drawTips(role, 'match-a:bot_1', lang);
      assert.deepEqual(got, drawTips(role, 'match-a:bot_1', lang));
      assert.deepEqual(got.rules, [...ROLE_RULES[role], ...COMMON_RULES].map((x) => x[lang]), role);
      assert.equal(got.role.length, 3, role);
      assert.equal(got.table.length, 2, role);
      assert.equal(new Set([...got.rules, ...got.role, ...got.table]).size, got.rules.length + 5, role);
    }
});

test('two bots with one role seldom hold the same set, and every tip reaches somebody', () => {
  for (const role of roles) {
    const sets = Array.from({ length: 300 }, (_, i) => drawTips(role, `match-a:bot_${i}`, 'vi'));
    const key = (s: (typeof sets)[number]) => JSON.stringify([s.role, s.table]);
    const same = sets.slice(1).filter((s, i) => key(s) === key(sets[i])).length;
    assert.ok(same <= 8, `${role}: ${same} neighbours alike`);
    assert.notEqual(key(sets[1]), key(sets[2]), role);
    const seen = new Set(sets.flatMap((s) => [...s.role, ...s.table]));
    for (const tip of [...ROLE_TIPS[role], ...TABLE_TIPS]) assert.ok(seen.has(tip.vi), `${role} never draws: ${tip.vi}`);
  }
});

test('short, in both languages, naming nobody: no quoted lines, no numbers, no orders, no catchphrase', () => {
  assert.ok(names.length > 20, 'the name lists are read');
  for (const tip of every)
    for (const text of [tip.vi, tip.en]) {
      const words = text.split(/\s+/).length;
      assert.ok(words >= 6 && words <= 45, `${words} words: ${text}`);
      for (const name of names) assert.ok(!text.includes(name), `names ${name}: ${text}`);
      assert.doesNotMatch(text, /["“”«»]|(?<![\p{L}])['‘][^'’]{3,}['’](?![\p{L}])/u, `quotes a line: ${text}`);
      assert.doesNotMatch(text, /\d|%/, `carries a number: ${text}`);
    }
  for (const tip of [...TABLE_TIPS, ...Object.values(ROLE_TIPS).flat()]) {
    assert.doesNotMatch(tip.vi, /(?<![\p{L}])(?:hãy|nếu)(?![\p{L}])|cụ thể|dựa (?:vào|trên)|bằng chứng|nghi ai/iu, tip.vi);
    assert.doesNotMatch(tip.en, /(?<![\p{L}])(?:always|never|must|should|specific|based on|evidence)(?![\p{L}])/iu, tip.en);
  }
});
