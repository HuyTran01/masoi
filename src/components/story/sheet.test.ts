import test from 'node:test';
import assert from 'node:assert/strict';
import { composeSheet, esc, wrap } from './sheet.ts';

test('foreign text is escaped on the saved picture', () => {
  assert.equal(esc(`<script>alert("x")</script>&\u0000\uD800`), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;');
  const { svg, height } = composeSheet({
    pictures: ['<svg/>'],
    pages: [{ key: 'n', title: 'Đêm 1', lines: ['Sói vồ <image href="x"> & "An".'], art: { scene: 'quiet', roles: [] } }],
    awards: [{ title: 'Oan nhất', text: '</text><foreignObject>' }],
    heading: 'Truyện ván này',
    dateLine: '23/12/2026',
    awardsHeading: 'Bảng vàng',
    logo: { viewBox: '0 0 10 5', markup: '' },
    fontCss: '',
    measure: (s, size) => s.length * size * 0.5,
  });
  assert.doesNotMatch(svg, /<image|<foreignObject/);
  assert.match(svg, /&lt;image href=&quot;x&quot;&gt; &amp;/);
  assert.ok(height > 800);
});

test('wrap keeps every character, even of one endless word', () => {
  const rows = wrap('a bb cccccccccccc d', 4, (s) => s.length);
  assert.deepEqual(rows, ['a bb', 'cccc', 'cccc', 'cccc', 'd']);
});
