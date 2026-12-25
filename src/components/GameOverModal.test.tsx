import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { GameOverModal } from './GameOverModal';
import { RoleRevealRoster, VICTORY_CONFETTI } from './RoleRevealRoster';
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

test('a copied role card shrinks "Doppelgänger" to the card, and only that line', () => {
  const card = (lang: 'vi' | 'en') =>
    renderToStaticMarkup(<RoleRevealRoster lang={lang} players={[{ ...me, roleId: 'seer' }]} copiedIds={['me']} />);
  // 12 letters in an 80px card: smaller than the usual 13px, never under 10px
  assert.match(card('en'), /style="font-size:clamp\(10px, calc\(100cqw \/ 6\.72\), 13px\)"[^>]*>was Doppelgänger/);
  // the Vietnamese words are short (four letters): their clamp stays at 13px in that card
  assert.match(card('vi'), /calc\(100cqw \/ 2\.24\), 13px\)"[^>]*>từng là/);
});
