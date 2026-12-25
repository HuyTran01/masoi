import test from 'node:test';
import assert from 'node:assert/strict';
import { autoLowQuality } from './renderer.ts';

test('auto quality: a phone is a phone whichever way it is held', () => {
  // [width, height, touch, cores]
  for (const [w, h, touch, cores] of [[390, 844, true, 8], [844, 390, true, 8], [932, 430, true, 8], [812, 375, true, 6]] as const)
    assert.equal(autoLowQuality(w, h, touch, cores), true, `${w}x${h}`);
  // desktops, a short desktop window and tablets keep the full picture
  for (const [w, h, touch] of [[1280, 800, false], [1280, 450, false], [1024, 768, true], [1180, 820, true]] as const)
    assert.equal(autoLowQuality(w, h, touch, 8), false, `${w}x${h}`);
  assert.equal(autoLowQuality(1920, 1080, false, 4), true);
  assert.equal(autoLowQuality(1920, 1080, false, undefined), false);
});
