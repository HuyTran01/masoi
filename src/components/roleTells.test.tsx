// What a neighbour can read off a screen at a glance must not say which role its owner holds.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GameTopHud } from './GameTopHud';
import { RoleCardModal } from './RoleCardModal';
import { ChatTabs } from './hud/ChatPanel';
import { MicLiveButton } from './hud/MicLiveButton';
import { badgeLines } from '../game/chatChannels';
import type { ChatMessage, Player, RoleId } from '../types/game';

test('the top bar says nothing about the Elder, also on the sleeping screen', () => {
  const hud = (extra: object) =>
    renderToStaticMarkup(<GameTopHud lang="vi" phase="night" round={2} countdown={20 as never} paused={false} aliveTotal={8} totalPlayers={8} onOpenRoleCard={() => {}} onPause={() => {}} {...extra} />);
  assert.equal(hud({ myElderLives: 1 }), hud({}));
});

test('the face-up role card still counts the Elder lives after one is lost', () => {
  const up = renderToStaticMarkup(<RoleCardModal roleId="elder" playerName="An" isAlive isMidMatch lang="vi" elderLives={1} onClose={() => {}} />);
  assert.match(up, /data-testid="role-card-elder-lives"[^>]*>[^<]*\b1\b/);
});

const line = (id: string, extra: Partial<ChatMessage> = {}) => ({ id, senderId: 'x', senderName: 'x', text: id, timestamp: 0, ...extra });
const seat = (roleId: RoleId, isAlive = true) => ({ id: 'p', name: 'p', avatar: '', roleId, isAlive }) as Player;

test('the chat button never counts the pack: a Wolf screen must not tick while the table is silent', () => {
  const log = [line('village'), line('pack', { isWolf: true }), line('grave', { isGhost: true })];
  assert.equal(badgeLines(log, seat('werewolf')), badgeLines(log, seat('villager')));
  assert.equal(badgeLines(log, seat('werewolf')), 1);
  // Being dead is public and the grave says nothing about a role: a ghost still hears about ghost talk.
  assert.equal(badgeLines(log, seat('werewolf', false)), 2);
});

test('new pack lines are marked on the Wolf tab inside the open chat', () => {
  const tabs = (packNew: boolean) => renderToStaticMarkup(<ChatTabs chatTab="main" setChatTab={() => {}} phase="day_discussion" me={seat('werewolf')} lang="vi" packNew={packNew} />);
  assert.ok(!tabs(false).includes('chat-wolf-new'));
  assert.match(tabs(true), /data-testid="chat-wolf-tab-btn"(?:(?!<\/button>).)*chat-wolf-new/);
});

test('on the blindfold, a Wolf mic stays still and plain so a neighbour does not spot it', () => {
  const still = renderToStaticMarkup(<MicLiveButton lang="vi" audience="wolf" quiet onMute={() => {}} />);
  assert.ok(!still.includes('animate-pulse') && !still.includes('animate-spin') && !still.includes('mic-audience'));
  const awake = renderToStaticMarkup(<MicLiveButton lang="vi" audience="wolf" onMute={() => {}} />);
  assert.match(awake, /animate-pulse/);
  assert.match(awake, /data-testid="mic-audience" data-audience="wolf"/);
});
