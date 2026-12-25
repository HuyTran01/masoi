import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { GameOverModal } from './GameOverModal';
import { VICTORY_CONFETTI } from './RoleRevealRoster';
import { UI_TEXT } from '../utils/i18n';
import type { Player } from '../types/game';

const me = { id: 'me', name: 'Me', avatar: '🙂', roleId: 'villager', isAlive: true, isHost: true } as Player;
const shown = (result: { won: boolean; covered?: boolean }) =>
  renderToStaticMarkup(
    <GameOverModal
      gameMode="online" lang="vi" me={me} players={[me]} t={UI_TEXT.vi} roomId="R" leaveMatch={() => {}} handleStartMatch={() => {}}
      gameResult={{ winner: 'villagers', reason: '', rounds: 2, eloDelta: null, eloNote: 'online', survivors: 1, ...result }}
    />,
  ).replace(/<[^>]+>/g, ' ');

test('a seat a bot held to the end, its side winning: the side is the headline, never "you lost"', () => {
  const held = shown({ won: false, covered: true });
  assert.doesNotMatch(held, /Bạn thua|Bạn thắng/);
  assert.match(held, /Phe Dân thắng/);
  assert.equal(held.match(/Phe Dân thắng/g)!.length, 1);
  assert.match(held, /Máy chơi hộ tới hết ván: không tính thắng/);
  assert.match(shown({ won: false }), /Bạn thua/, 'a plain loss reads as before');
});

test('victory confetti stays off for players who asked for reduced motion', () => {
  assert.equal(VICTORY_CONFETTI.disableForReducedMotion, true);
});
