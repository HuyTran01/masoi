import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { FriendsModal } from './FriendsModal';
import type { Language } from '../types/game';
import type { SocialOverviewResponse } from '../server/socialStore';

const render = (lang: Language, overview: SocialOverviewResponse | null) =>
  renderToStaticMarkup(
    <FriendsModal
      isOpen lang={lang} currentUser={{ id: 'me', name: 'Me', avatar: '🐺', elo: 1500 } as never}
      overview={overview} onRefreshOverview={() => {}} onJoinFriendRoom={() => {}} onInviteFriendToRoom={() => {}} onClose={() => {}}
    />,
  );
const nobody = { friends: [], incomingRequests: [], outgoingRequests: [], onlineFriendCount: 0, totalOnlineCount: 7 } as unknown as SocialOverviewResponse;

test('a player with no friends still sees how many people are on the server, without a 0/0', () => {
  assert.ok(render('vi', nobody).includes('7 người trên máy chủ'));
  assert.ok(render('en', nobody).includes('7 on server'));
  assert.ok(!render('vi', nobody).includes('0/0'));
});

test('no count is printed before the server has answered', () => {
  assert.ok(!render('vi', null).includes('trên máy chủ'));
});
