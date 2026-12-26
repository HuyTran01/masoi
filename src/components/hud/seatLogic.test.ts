import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionTargets, chipSpec, seatsNeedOwnRow, stackedDock, hudKind, keepNames, printSpec, sealSlots, voteLeaders, type HudKind } from './seatLogic';

test('layout kind follows the three target screens', () => {
  assert.equal(hudKind(1280, 800), 'L');
  assert.equal(hudKind(1024, 768), 'L');
  assert.equal(hudKind(390, 844), 'P');
  assert.equal(hudKind(844, 390), 'S');
});

test('seals: phone collapses to 3 + "+N" from 5 voters, desktop holds 8', () => {
  assert.deepEqual(sealSlots(4, 'P', 87), { shown: 4, more: 0 });
  assert.deepEqual(sealSlots(5, 'P', 87), { shown: 3, more: 2 });
  assert.deepEqual(sealSlots(8, 'L', 124), { shown: 8, more: 0 });
  assert.deepEqual(sealSlots(12, 'L', 124), { shown: 7, more: 5 });
  assert.deepEqual(sealSlots(15, 'L', 82), { shown: 2, more: 13 });
});

test('leaders: every tied seat, blank votes never lead', () => {
  assert.deepEqual(voteLeaders({ a: 2, b: 2, c: 1, blank: 5 }, 'blank'), ['a', 'b']);
  assert.deepEqual(voteLeaders({}, 'blank'), []);
});

test('tiles stay inside the screen and above the 44px touch size for 4-20 seats', () => {
  const screens: [HudKind, number, number][] = [['L', 940, 1264], ['L', 680, 1008], ['P', 374, 390], ['S', 396, 844]];
  for (const [kind, dockW, screenW] of screens) {
    for (let n = 4; n <= 20; n++) {
      const p = printSpec(kind, n, screenW);
      assert.ok(p.w >= 44 && p.cols * p.w + (p.cols - 1) * p.gap <= screenW, `print ${kind} ${n}`);
      for (const picking of [false, true]) {
        const c = chipSpec(kind, n, dockW, picking);
        assert.ok(c.w >= 44, `chip ${kind} ${n} ${c.w}`);
        // stacked rows bleed 8px into the frame's padding on each side
        if (c.cols) assert.ok(c.cols * c.w + (c.cols - 1) * c.gap <= Math.max(dockW + (c.stacked ? 16 : 0), c.cols * 44 + (c.cols - 1) * c.gap), `fit ${kind} ${n}`);
      }
    }
  }
});

test('names stay on one line inside a sentence; every voting print has room for a name', () => {
  assert.equal(keepNames('Minh Hoàng bị Sói cắn', ['Minh Hoàng']), 'Minh\u00a0Hoàng bị Sói cắn');
  for (const [kind, width] of [['L', 1280], ['P', 390], ['S', 844]] as const) {
    for (const n of [8, 12, 20]) assert.ok(printSpec(kind, n, width).named, `${kind} ${n}`);
  }
});

test('a big village on a desktop hangs low prints: face beside the name, two rows while the window allows', () => {
  for (let n = 11; n <= 20; n++) {
    for (const width of [1280, 1366, 1440, 1536, 1920]) {
      const p = printSpec('L', n, width);
      assert.ok(p.row && p.h === 52 && p.cols === Math.ceil(n / 2) && p.w >= 104, `${n} at ${width}: ${p.cols}x${p.w}`);
    }
    // a narrow window or an open drawer: a third row before the names are squeezed out
    for (const width of [864, 1008]) {
      const p = printSpec('L', n, width);
      assert.ok(p.w >= 104 && p.cols * p.w + (p.cols - 1) * p.gap <= width, `${n} at ${width}: ${p.cols}x${p.w}`);
    }
  }
  assert.ok(!printSpec('L', 10, 1280).row && !printSpec('S', 16, 844).row && !printSpec('P', 16, 390).row);
});

test('only the pack button names the second bite', () => {
  assert.deepEqual(actionTargets('werewolf', 'a', 'b'), ['a', 'b']);
  assert.deepEqual(actionTargets('hunter', 'a', 'b'), ['a']);
});

test('9-20 seats on an upright phone: all on screen from 320px, 44px or more, 2 rows (3 past 16) from 360px', () => {
  for (let screen = 320; screen <= 430; screen++) {
    for (let n = 4; n <= 20; n++) {
      for (const picking of [false, true]) {
        const c = chipSpec('P', n, screen - 16, picking);
        if (n <= 8) {
          // one small row (4px side padding) or a named grid of four
          const wide = picking ? c.cols * c.w + (c.cols - 1) * c.gap : n * c.w + (n - 1) * c.gap + 8;
          assert.ok(!c.stacked && wide <= screen - 8, `${screen} ${n} overflows`); // it starts 8px in
          continue;
        }
        assert.ok(c.stacked && c.w >= 44, `${screen} ${n} ${c.w}`);
        // the stacked grid bleeds into the frame's padding, so the whole screen is its width
        assert.ok(c.cols * c.w + (c.cols - 1) * c.gap <= screen, `${screen} ${n} overflows`);
        const rows = Math.ceil(n / c.cols);
        assert.ok(screen >= 360 ? rows === (n <= 16 ? 2 : 3) : rows <= 3, `${screen} ${n}: ${rows} rows`);
      }
    }
  }
});

test('landscape phones: the seat grid never outgrows its frame, and takes its own row instead of a third', () => {
  // beside the buttons at 844x390 with four tools: the old two-row rule made a 476px grid in this 370px frame
  for (let width = 150; width <= 900; width += 2) {
    for (let n = 4; n <= 20; n++) {
      const c = chipSpec('S', n, width, false);
      assert.ok(c.w >= 44 && c.cols * c.w + (c.cols - 1) * c.gap <= width, `${width} ${n}: ${c.cols}x${c.w}`);
    }
  }
  assert.ok(seatsNeedOwnRow(20, 370) && seatsNeedOwnRow(15, 370));
  assert.ok(!seatsNeedOwnRow(14, 370) && !seatsNeedOwnRow(8, 370));
  assert.equal(chipSpec('S', 20, 828, false).cols, 10); // its own row: two rows again
  // 16 in their own row on a 667-750px phone: wide one-line cards, two rows low enough to leave the village in view
  for (const width of [651, 734]) {
    const c = chipSpec('S', 16, width, true);
    assert.ok(c.oneLine && c.cols === 8 && c.w >= 70 && 2 * (c.face + 18) + c.gap < 342 * 0.35, `${width}: ${c.w}x${c.face}`);
  }
  assert.ok(!chipSpec('S', 8, 420, true).oneLine);
});

test('a narrow desktop window beside an open drawer gives the seats their own row', () => {
  assert.ok(stackedDock('L', 405) && !stackedDock('L', 480) && !stackedDock('L', 1280));
  assert.equal(chipSpec('L', 8, 405 - 40, false).cols, 4);
});
