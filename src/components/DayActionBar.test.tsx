import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { DayActionBar } from './DayActionBar';
import type { Player } from '../types/game';

const seat = (id: string, isAlive = true, isBot = false) => ({ id, name: id, avatar: '🙂', roleId: 'villager', isAlive, isBot }) as Player;

test('the vote counter counts every living seat that has voted, bots too', () => {
  const players = [seat('a'), seat('b', true, true), seat('c', true, true), seat('d'), seat('e', false)];
  const votes = [{ voterId: 'b', targetId: 'a' }, { voterId: 'c', targetId: 'a' }, { voterId: 'e', targetId: 'a' }];
  const html = renderToStaticMarkup(
    <DayActionBar
      lang="vi" phase="day_voting" round={1} eventBanner="" players={players} me={players[0]} votes={votes} mayorId={null}
      hasVoted={false} selectedTargetId={null} canAdvancePhase={false} isOnlineMode dayReadyRequired={2}
      onStartDayVoting={() => {}} onResolveDayVoting={() => {}} onVoteCampfireAbstain={() => {}} onOpenChat={() => {}}
    />,
  );
  assert.match(html, /2\/4 đã bầu/);
});
