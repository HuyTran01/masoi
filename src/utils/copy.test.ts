import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UI_TEXT } from './i18n';
import { HUD } from './i18nHud';

test('the Vietnamese screen-reader labels of the seat stepper are Vietnamese', () => {
  assert.equal(UI_TEXT.vi.decreasePlayersAria, 'Giảm số người chơi');
  assert.equal(UI_TEXT.vi.increasePlayersAria, 'Tăng số người chơi');
});
