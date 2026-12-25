import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UI_TEXT } from './i18n';
import { HUD } from './i18nHud';

test('the Vietnamese screen-reader labels of the seat stepper are Vietnamese', () => {
  assert.equal(UI_TEXT.vi.decreasePlayersAria, 'Giảm số người chơi');
  assert.equal(UI_TEXT.vi.increasePlayersAria, 'Tăng số người chơi');
});

test('the mic notice of the HTTP fallback names no technology', () => {
  for (const text of [UI_TEXT.vi.voiceHttpUnavailable, UI_TEXT.en.voiceHttpUnavailable]) assert.doesNotMatch(text, /HTTP|Voice chưa|server|máy chủ/);
});

test('the Mayor vote always counts twice, not only to break a tie', () => {
  assert.doesNotMatch(UI_TEXT.vi.mayorTooltip, /thế hòa/);
  assert.doesNotMatch(UI_TEXT.en.mayorTooltip, /tie/i);
});
