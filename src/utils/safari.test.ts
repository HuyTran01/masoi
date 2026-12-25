// What Safari leaves undone without a word: the desktop looks right, the iPhone does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
  .map((f) => [f, readFileSync(`src/${f}`, 'utf8')]);

test('no canvas picture leans on ctx.filter, which Safari ignores', () => {
  const uses = sources.filter(([, code]) => /\b(g|ctx|context)\.filter\s*=/.test(code)).map(([f]) => f);
  assert.deepEqual(uses, []);
});
