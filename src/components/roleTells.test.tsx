// What a neighbour can read off a screen at a glance must not say which role its owner holds.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GameTopHud } from './GameTopHud';
import { RoleCardModal } from './RoleCardModal';

test('the top bar says nothing about the Elder, also on the sleeping screen', () => {
  const hud = (extra: object) =>
    renderToStaticMarkup(<GameTopHud lang="vi" phase="night" round={2} countdown={20 as never} paused={false} aliveTotal={8} totalPlayers={8} onOpenRoleCard={() => {}} onPause={() => {}} {...extra} />);
  assert.equal(hud({ myElderLives: 1 }), hud({}));
});

test('the face-up role card still counts the Elder lives after one is lost', () => {
  const up = renderToStaticMarkup(<RoleCardModal roleId="elder" playerName="An" isAlive isMidMatch lang="vi" elderLives={1} onClose={() => {}} />);
  assert.match(up, /data-testid="role-card-elder-lives"[^>]*>[^<]*\b1\b/);
});
