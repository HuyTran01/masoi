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

test('one vote is singular and the vote list title is a sentence', () => {
  assert.equal(HUD.en.votes(1, 'An'), '1 vote: An');
  assert.equal(HUD.en.votes(2, 'An, Bo'), '2 votes: An, Bo');
  assert.equal(HUD.en.whoVoted, 'Who chose whom');
});
