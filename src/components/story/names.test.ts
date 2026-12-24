import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { shortName } from './puppet.tsx';

describe('a name too long for its tag', () => {
  it('keeps the last whole words', () => {
    assert.equal(shortName('Phạm Minh Kiệt', 10), 'Minh Kiệt');
    assert.equal(shortName('Đặng Hữu Phước', 10), 'Hữu Phước');
    assert.equal(shortName('Nguyễn Hoàng Thiên Bảo', 10), 'Thiên Bảo');
    assert.equal(shortName('Nguyễn Hoàng Thiên Bảo', 8), 'Bảo');
    assert.equal(shortName('Đỗ Thảo My', 10), 'Đỗ Thảo My');
    assert.equal(shortName('Bảo An (Bot)', 10), 'Bảo An');
  });

  it('adds the family initial when two would read the same, and more when the family matches too', () => {
    const table = ['Nguyễn Hoàng Thiên Bảo', 'Lê Đình Thiên Bảo'];
    assert.equal(shortName(table[0], 12, table), 'N. Thiên Bảo');
    assert.equal(shortName(table[1], 12, table), 'L. Thiên Bảo');
    const kin = ['Nguyễn Hoàng Thiên Bảo', 'Nguyễn Văn Thiên Bảo'];
    assert.equal(shortName(kin[0], 14, kin), 'N.H. Thiên Bảo');
    // enough room for the middle name: that alone tells them apart
    assert.equal(shortName(kin[1], 14, kin), 'Văn Thiên Bảo');
    // one of them printed whole takes the plain form
    assert.equal(shortName(table[0], 12, ['Thiên Bảo', table[0]]), 'N. Thiên Bảo');
  });

  it('never makes two players read alike, at any tag width', () => {
    const table = ['Nguyễn Hoàng Thiên Bảo', 'Lê Đình Thiên Bảo', 'Nguyễn Văn Thiên Bảo', 'Thiên Bảo', 'Player 4', 'Player 14', 'Christopher Montgomery 1', 'Christopher Montgomery 11'];
    for (let n = 8; n <= 18; n++) {
      const tags = table.map((name) => shortName(name, n, table));
      assert.equal(new Set(tags).size, table.length, `${n}: ${tags.join(' | ')}`);
      for (const t of tags) assert.ok([...t].length <= n, `${n}: ${t}`);
    }
  });

  it('cuts with an ellipsis only a single word that cannot fit', () => {
    assert.equal(shortName('Player 14', 8), 'P. 14');
    assert.match(shortName('Bartholomewson', 8), /^Barth…on$/);
    assert.equal(shortName('số 3 Nguyễn Thiên Bảo', 12), '#3 Thiên Bảo');
  });
});
