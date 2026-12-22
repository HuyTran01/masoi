import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { ChatPanel, ChatTabs } from './ChatPanel';
import { UI_TEXT } from '../../utils/i18n';
import type { ChatMessage, Phase, Player, RoleId } from '../../types/game';

const player = (id: string, roleId: RoleId, isAlive = true) => ({ id, name: id, avatar: '🙂', roleId, isAlive }) as Player;
const messages = ['PUBLIC', 'PACK', 'GRAVE'].map((text) => ({
  id: text,
  senderId: 'x',
  senderName: 'x',
  text,
  timestamp: 0,
  isWolf: text === 'PACK',
  isGhost: text === 'GRAVE',
}));
const render = (me: Player, chatTab: 'main' | 'wolf' | 'ghost', phase: Phase, list: ChatMessage[] = messages) =>
  renderToStaticMarkup(
    <ChatPanel
      activeDrawer="chat" activeSpeakers={[]} chatBottomRef={{ current: null }} chatInput="" chatNotice="" chatTab={chatTab}
      gameMode="ai_practice" handleSendMessage={() => {}} onRetryMessage={() => {}} handleToggleMicSafe={() => {}} handleTriggerUserSpeech={() => {}}
      isMicOn={false} lang="vi" me={me} messages={list}
      onlineVoice={{ voicePeers: [], mutedPeerIds: {}, micLevel: 0 } as never}
      phase={phase} players={[me]} roomId="" setChatInput={() => {}} setChatTab={() => {}} t={UI_TEXT.vi}
    />,
  );
const tabs = (me: Player, phase: Phase) => renderToStaticMarkup(<ChatTabs chatTab="main" setChatTab={() => {}} phase={phase} me={me} lang="vi" />);

describe('chat channels', () => {
  it('marks a refused message as not sent, and only that one', () => {
    const me = player('v', 'villager');
    const lost = { ...messages[0], unsent: true };
    assert.ok(render(me, 'main', 'day_discussion', [lost]).includes('chat-retry-btn'));
    assert.ok(!render(me, 'main', 'day_discussion').includes('chat-retry-btn'));
  });

  it('offers no resend once the channel of the refused line has closed', () => {
    const dead = player('d', 'villager', false);
    const html = render(dead, 'main', 'day_discussion', [{ ...messages[0], unsent: true }]);
    assert.ok(html.includes('chat-unsent'));
    assert.ok(!html.includes('chat-retry-btn'));
  });

  it('never renders pack lines for a viewer outside the pack, even on a stale wolf tab', () => {
    const villager = player('v', 'villager');
    for (const phase of ['night', 'day_discussion', 'day_voting'] as Phase[]) {
      for (const tab of ['main', 'wolf', 'ghost'] as const) assert.ok(!render(villager, tab, phase).includes('PACK'), `${phase} ${tab}`);
      assert.ok(!tabs(villager, phase).includes('chat-wolf-tab-btn'), phase);
    }
    assert.ok(render(player('w', 'werewolf'), 'wolf', 'night').includes('PACK'));
  });

  it('keeps ghost lines to the dead and locks the dead out of the village', () => {
    const alive = player('v', 'villager');
    const dead = player('d', 'villager', false);
    assert.ok(!render(alive, 'ghost', 'day_discussion').includes('GRAVE'));
    assert.ok(!render(alive, 'main', 'day_discussion').includes('GRAVE'));
    assert.ok(render(dead, 'ghost', 'day_discussion').includes('GRAVE'));
    assert.ok(render(dead, 'main', 'day_discussion').includes('dead-chat-locked-banner'));
    assert.ok(!render(dead, 'main', 'game_over').includes('dead-chat-locked-banner'));
  });
});
