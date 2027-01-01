// The model copies a hint's own words into the chat ("rén" turned up in 8 of 69 lines of three matches): a hint says
// what to do, about whom and in what mood, and never hands the words to say.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const VIETNAMESE = /[àáảãạăâđêôơưếềểễệốồổỗộớờởỡợứừửữựíìỉĩịúùủũụýỳỷỹỵ]/i;
/** Every Vietnamese hint the unprompted lines can be built from, and the reasons offered for a rally. */
function hints(): string[] {
  const intent = read('../game/botIntent.ts');
  const day = read('../game/botDayPrompt.ts');
  const rally = /const why = \(vi \? \[([^\]]*)\]/.exec(day)![1];
  const literals = (src: string) => [...src.matchAll(/(['`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]);
  return [...literals(intent.slice(intent.indexOf('export function drawIntent'))), ...literals(rally)]
    .filter((s) => VIETNAMESE.test(s))
    .map((s) => s.replace(/\$\{[^}]*\}/g, '|').toLowerCase());
}

/** Phrases seen copied word for word into a match's chat. */
const COPIED = ['rén', 'đi sớm', 'khó trốn', 'dây dưa', 'một mạch', 'giấu gì', 'mất thêm dân là căng'];

test('no hint hands over a phrase that was copied into chat', () => {
  const all = hints();
  assert.ok(all.length > 40, `found only ${all.length} hints`);
  assert.deepEqual(all.filter((h) => COPIED.some((p) => new RegExp(`(?<![\\p{L}])${p}(?![\\p{L}])`, 'u').test(h))), []);
});

// what every hint has to say to name its task
const FRAME = /^(?:nói một chuyện ngoài|một chuyện ngoài lề|chuyện ngoài lề về|nói một câu về|đoán xem ván này)$/;

test('no four words in a row are offered by two different hints', () => {
  const seen = new Map<string, string>();
  const twice: string[] = [];
  for (const hint of new Set(hints())) {
    for (const part of hint.split(/[.,:;|?!()«»"]+/)) {
      const words = part.match(/\p{L}+/gu) ?? [];
      for (let i = 0; i + 4 <= words.length; i++) {
        const four = words.slice(i, i + 4).join(' ');
        const other = seen.get(four);
        if (other !== undefined && other !== hint && !FRAME.test(four)) twice.push(`«${four}»`);
        seen.set(four, hint);
      }
    }
  }
  assert.deepEqual([...new Set(twice)], []);
});
