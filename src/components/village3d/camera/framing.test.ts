import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCampfireCircleRadius, projectFromRingCamera, ringCameraProfile, seatAngle } from '../../../game/fpvCamera';
import { createRingFramer, fitOverhead } from './framing';

// The framer only asks the page for notch insets.
Object.assign(globalThis, {
  document: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
  getComputedStyle: () => ({}),
});

// Two rows of low prints end about 308px down (BottomSeatDock): the default view must clear them and stay wide.
test('during a desktop vote the default view clears two rows of prints and keeps its width', () => {
  for (const [width, height] of [[1280, 800], [1366, 768], [1440, 900], [1280, 720], [1536, 730]]) {
    for (const seats of [11, 15, 16, 20]) {
      const radius = computeCampfireCircleRadius(seats);
      const frame = (board: number) => {
        const cover = board ? { top: board, bottom: 90 } : { top: 0, bottom: 0 };
        const { framing } = createRingFramer()({ width, height, radius, seats, biome: 'village', preset: 'campfire', title: false, cover });
        const view = { width, height, ...framing, dist: framing.dist * (board ? 0.94 : 1) }; // the vote leans in
        const at = Array.from({ length: seats }, (_, i) => seatAngle(i, seats)).map((a) =>
          [0, 2.15].map((y) => projectFromRingCamera({ x: Math.cos(a) * radius, y, z: Math.sin(a) * radius }, view))
        );
        const xs = at.map(([foot]) => foot.x);
        return { width: Math.max(...xs) - Math.min(...xs), top: Math.min(...at.map(([, head]) => head.y)) };
      };
      const day = frame(0);
      const vote = frame(308);
      const tag = `${width}x${height}, ${seats} seats`;
      assert.ok(vote.top >= 308, `${tag}: far heads under the board at ${vote.top.toFixed(0)}`);
      assert.ok(vote.width >= 0.8 * day.width, `${tag}: ring ${Math.round((100 * vote.width) / day.width)}% of the discussion`);
    }
  }
});

test('during a desktop vote the overhead view keeps every seat under the hung board', () => {
  // [width, height, bottom of the board (one or two rows of prints), seats]
  for (const [width, height, board, seats] of [[1280, 800, 390, 8], [1280, 800, 499, 20], [1440, 900, 499, 20]]) {
    const radius = computeCampfireCircleRadius(seats);
    const cover = { top: board, bottom: 102, clock: 128 };
    const { framing } = createRingFramer()({ width, height, radius, seats, biome: 'village', preset: 'overhead', title: false, cover });
    for (let i = 0; i < seats; i++) {
      const a = seatAngle(i, seats);
      const head = projectFromRingCamera({ x: Math.cos(a) * radius, y: 2.15, z: Math.sin(a) * radius }, { width, height, ...framing });
      assert.ok(head.y >= board, `${width}x${height}, ${seats} seats: seat ${i + 1} behind the board at y ${head.y.toFixed(0)}`);
    }
  }
});

// "From above" keeps every seat between the clock and the rows of seats, whatever the screen.
test('the overhead view fits 6 to 20 seats, steep where there is room and flatter on a short screen', () => {
  // [width, height, under the clock, above the bottom HUD]
  for (const [width, height, top, bottom] of [[390, 844, 120, 280], [844, 390, 102, 165], [1280, 800, 130, 104]]) {
    for (let seats = 6; seats <= 20; seats++) {
      const radius = computeCampfireCircleRadius(seats);
      const safe = { top, bottom, left: 16, right: 16 };
      const fit = fitOverhead({ width, height, radius, seats, safe, fov: ringCameraProfile(width, height).fov });
      const at = `${width}x${height}, ${seats} seats, polar ${fit.polar.toFixed(2)}`;
      for (let i = 0; i < seats; i++) {
        const a = seatAngle(i, seats);
        for (const [y, dz] of [[0, -0.6], [0, 0.6], [2.15, 0]]) {
          const s = projectFromRingCamera({ x: Math.cos(a) * radius, y, z: Math.sin(a) * radius + dz }, { width, height, ...fit });
          assert.ok(s.x >= 16 && s.x <= width - 16, `${at}: seat ${i + 1} off the side at ${s.x.toFixed(0)}`);
          assert.ok(s.y >= top - 1 && s.y <= height - bottom + 1, `${at}: seat ${i + 1} under the HUD at y ${s.y.toFixed(0)}`);
        }
      }
      assert.ok(fit.polar >= 0.55, at);
      if (width < height) assert.equal(fit.polar, 1.12, `${at}: a tall screen has room to look straight down`);
    }
  }
});
