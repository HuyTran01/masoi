import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { ChatPanel, ChatTabs } from './ChatPanel';
import { VoiceChatBar } from '../VoiceChatBar';
import { MicLiveButton } from './MicLiveButton';
import { Badge } from './SeatTile';
import { UI_TEXT } from '../../utils/i18n';
import { toViewChat } from '../../game/botAi';
import { chatPeriods, soloSpeakers, tabSpeakers } from '../../game/chatChannels';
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

describe('the pack channel by day', () => {
  const wolf = player('w', 'werewolf');
  const mate = player('v', 'werewolf');
  const villager = player('v', 'villager');
  const panel = (me: Player, tab: 'main' | 'wolf', phase: Phase) =>
    renderToStaticMarkup(
      <ChatPanel
        activeDrawer="chat" activeSpeakers={[]} chatBottomRef={{ current: null }} chatInput="" chatNotice="" chatTab={tab}
        gameMode="ai_practice" handleSendMessage={() => {}} onRetryMessage={() => {}} handleToggleMicSafe={() => {}} handleTriggerUserSpeech={() => {}}
        isMicOn={false} lang="vi" me={me} messages={messages}
        onlineVoice={{ voicePeers: [], mutedPeerIds: {}, micLevel: 0 } as never}
        phase={phase} players={[me, { ...mate, id: 'other' }]} roomId="" setChatInput={() => {}} setChatTab={() => {}} t={UI_TEXT.vi}
      />,
    );

  it('has its tab in every phase of a match for a wolf, never for anybody else', () => {
    for (const phase of ['night', 'day_discussion', 'day_voting', 'hunter_revenge'] as Phase[]) {
      assert.ok(tabs(wolf, phase).includes('chat-wolf-tab-btn'), phase);
      assert.ok(!tabs(villager, phase).includes('chat-wolf-tab-btn'), phase);
    }
    assert.ok(!tabs(wolf, 'game_over').includes('chat-wolf-tab-btn'));
  });

  it('by day shows the pack lines, says who the box sends to, and offers no village quick line there', () => {
    const html = panel(wolf, 'wolf', 'day_discussion');
    assert.ok(html.includes('PACK') && !html.includes('PUBLIC'));
    assert.ok(html.includes('Nhắn cho bầy Sói…'));
    assert.ok(!html.includes('voice-ptt-btn'), 'the quick line goes to the village: not on the pack tab');
    assert.ok(panel(wolf, 'main', 'day_discussion').includes('voice-ptt-btn'));
    assert.ok(panel(wolf, 'wolf', 'night').includes('voice-ptt-btn'), 'at night it goes to the pack');
  });

  it('gives the pack tab the pack mic, by day too, and only to a Wolf the pack knows', () => {
    const channel = (me: Player, tab: 'main' | 'wolf', phase: Phase) =>
      /data-voice-channel="(\w+)"/.exec(panel(me, tab, phase))?.[1];
    assert.deepEqual(
      [channel(wolf, 'wolf', 'day_discussion'), channel(wolf, 'wolf', 'day_voting'), channel(wolf, 'main', 'day_discussion'), channel(wolf, 'wolf', 'night')],
      ['wolf', 'wolf', 'living', 'wolf']
    );
    assert.equal(channel({ ...wolf, roleId: 'cursed' }, 'wolf', 'day_discussion'), 'living', 'turned last night: not in the pack yet');
    assert.ok(!panel(wolf, 'wolf', 'day_discussion').includes('Cả làng nghe'));
    assert.ok(panel(wolf, 'main', 'day_discussion').includes('text-accent sr-only'), 'the village tab is unchanged');
  });

  it('says nobody is here when no one else can answer', () => {
    const alone = render(wolf, 'wolf', 'day_discussion');
    assert.ok(alone.includes('Chưa có ai ở đây'));
    assert.ok(!panel(wolf, 'wolf', 'day_discussion').includes('Chưa có ai ở đây'));
  });
});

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

describe('GM lines: kept in the log for the bots, not shown in the chat', () => {
  const line = (id: string, text: string, isSystem = true) => ({ id, senderId: isSystem ? 'sys' : 'x', senderName: isSystem ? 'Quản Trò' : 'x', text, timestamp: 0, isSystem });
  const log = [
    line('gm_start_1', 'INTRO'),
    line('sys_dawn_7_1', 'DAWN-ONE'),
    line('a', 'first words', false),
    line('sys_vote_open_7_1', 'VOTE-OPEN'),
    line('sys_dusk_7_1', 'DUSK-ONE'),
    line('sys_dawn_7_2', 'DAWN-TWO'),
    line('b', 'second words', false),
    line('c', 'third words', false),
    line('sys_gameover_7', 'OVER'),
  ];

  it('shows only what players said, under a thin mark of when', () => {
    const html = render(player('v', 'villager'), 'main', 'day_discussion', log);
    for (const gm of ['INTRO', 'DAWN-ONE', 'VOTE-OPEN', 'DUSK-ONE', 'DAWN-TWO', 'OVER']) assert.ok(!html.includes(gm), gm);
    for (const said of ['first words', 'second words', 'third words']) assert.ok(html.includes(said), said);
    assert.deepEqual([...html.matchAll(/data-testid="chat-period"[^>]*>([^<]+)</g)].map((m) => m[1]), ['Ngày 1', 'Ngày 2']);
  });

  it('leaves the log untouched, so bots still read the last announcements', () => {
    render(player('v', 'villager'), 'main', 'day_discussion', log);
    const gm = toViewChat(log).filter((m) => m.sys).map((m) => m.text);
    assert.deepEqual(gm, ['VOTE-OPEN', 'DUSK-ONE', 'DAWN-TWO', 'OVER']);
  });

  it('dates a line from the GM line around it, even after the log was trimmed', () => {
    const at = (list: { id: string }[], id: string) => { const p = chatPeriods(list).get(id)!; return `${p.kind} ${p.n}`; };
    assert.equal(at([{ id: 'a' }], 'a'), 'night 1'); // a wolf talking on the first night
    assert.equal(at([{ id: 'a' }, { id: 'sys_dawn_7_3' }], 'a'), 'night 3'); // trimmed: the next line tells
    assert.equal(at([{ id: 'sys_dusk_7_2' }, { id: 'a' }], 'a'), 'night 3');
    assert.equal(at([{ id: 'lynch_1797000000000_1' }, { id: 'a' }], 'a'), 'night 2');
    assert.equal(at([{ id: 'sys_gameover_7' }, { id: 'a' }], 'a'), 'over 0');
    assert.equal(at([{ id: 'sys_gameover_7' }, { id: 'sys_rematch_8' }, { id: 'a' }], 'a'), 'night 1');
    assert.equal(at([{ id: 'sys_dawn_1797000000000' }, { id: 'a' }], 'a'), 'night 1'); // an old save without the round
  });
});

describe('Solo speaking light', () => {
  const me = (roleId: RoleId) => player('me', roleId);
  const seats = [{ id: 'me', name: 'me', isAlive: true }, { id: 'w', name: 'Wolf', isAlive: true }, { id: 'v', name: 'Vil', isAlive: true }, { id: 'x', name: 'Gone', isAlive: false }];
  const said = (senderId: string, timestamp: number, extra = {}) => ({ senderId, timestamp, ...extra });
  const log = [said('v', 100), said('v', 9000), said('w', 9500, { isWolf: true }), said('x', 9500), said('sys', 9600, { isSystem: true })];

  it('lights only who just spoke, and never the pack for anyone but a living wolf', () => {
    assert.deepEqual(soloSpeakers(log, seats, me('villager'), 'day_discussion', false, 10_000), ['Vil']);
    assert.deepEqual(soloSpeakers(log, seats, me('villager'), 'day_discussion', false, 20_000), []);
    for (const role of ['villager', 'seer', 'witch', 'bodyguard'] as RoleId[]) assert.deepEqual(soloSpeakers(log, seats, me(role), 'night', true, 10_000), [], role);
    assert.deepEqual(soloSpeakers(log, seats, me('werewolf'), 'night', false, 10_000), ['Wolf']);
    assert.deepEqual(soloSpeakers(log, seats, { ...me('werewolf'), isAlive: false }, 'night', false, 10_000), []);
    assert.deepEqual(soloSpeakers(log, seats, me('villager'), 'day_voting', true, 10_000), ['Vil', 'me']);
  });
});

describe('a bot naming the player in Solo', () => {
  const me = { ...player('v', 'villager'), name: 'Khách 286' };
  const other = { ...player('b', 'villager'), name: 'Huy' };
  const said = [{ id: 'l', senderId: 'b', senderName: 'Huy', text: 'Treo Khách 286 đi!', timestamp: 0 }];
  const html = (gameMode: 'ai_practice' | 'online', list: ChatMessage[] = said) =>
    renderToStaticMarkup(
      <ChatPanel
        activeDrawer="chat" activeSpeakers={[]} chatBottomRef={{ current: null }} chatInput="" chatNotice="" chatTab="main"
        gameMode={gameMode} handleSendMessage={() => {}} onRetryMessage={() => {}} handleToggleMicSafe={() => {}} handleTriggerUserSpeech={() => {}}
        isMicOn={false} lang="vi" me={me} messages={list}
        onlineVoice={{ voicePeers: [], mutedPeerIds: {}, micLevel: 0 } as never}
        phase="day_discussion" players={[me, other]} roomId="" setChatInput={() => {}} setChatTab={() => {}} t={UI_TEXT.vi}
      />,
    );

  it('marks the name as the player, not in what the player typed and not Online', () => {
    assert.ok(html('ai_practice').includes('Treo Khách 286 (bạn) đi!'));
    assert.ok(html('online').includes('Treo Khách 286 đi!'));
    assert.ok(html('ai_practice', [{ ...said[0], senderId: 'v' }]).includes('Treo Khách 286 đi!'));
  });
});

describe('mic while voice is connecting', () => {
  const compact = (isMicOn: boolean) =>
    renderToStaticMarkup(
      <ChatPanel
        activeDrawer="chat" activeSpeakers={[]} chatBottomRef={{ current: null }} chatInput="" chatNotice="" chatTab="main"
        gameMode="online" handleSendMessage={() => {}} onRetryMessage={() => {}} handleToggleMicSafe={() => {}} handleTriggerUserSpeech={() => {}}
        isMicOn={isMicOn} lang="vi" me={player('v', 'villager')} messages={[]}
        onlineVoice={{ voicePeers: [], mutedPeerIds: {}, micLevel: 0, isMicConnecting: true } as never}
        phase="game_over" players={[player('v', 'villager')]} roomId="R" setChatInput={() => {}} setChatTab={() => {}} t={UI_TEXT.vi}
      />,
    ).match(/<button[^>]*data-testid="chat-compact-mic-btn"[^>]*>|<button[^>]*chat-compact-mic-btn[^>]*>/)![0];

  it('can still be turned off, without looking live; turning it on again waits', () => {
    const on = compact(true);
    assert.doesNotMatch(on, /disabled=""/);
    assert.match(on, /aria-busy="true"/);
    assert.match(on, /aria-pressed="false"/);
    assert.match(compact(false), /disabled=""/);
  });
});

describe('who is shown as talking', () => {
  const [wolf, mate, villager] = [player('Soi', 'werewolf'), player('Ban', 'werewolf'), player('Dan', 'villager')];
  const bar = (packTab: boolean) =>
    renderToStaticMarkup(<VoiceChatBar lang="vi" phase="day_discussion" userPlayerId="Soi" players={[wolf, mate, villager]} activeSpeakers={['Ban', 'Dan']} packTab={packTab} />);

  it('the pack tab by day names no villager', () => {
    assert.match(bar(false), /Ban, Dan/);
    assert.match(bar(true), /Ban/);
    assert.doesNotMatch(bar(true), /Dan/);
  });

  it('a packmate on the pack link is lit in the pack colour', () => {
    assert.match(renderToStaticMarkup(<Badge kind="speaking" size={18} title="t" pack />), /data-pack="true"[^>]*bg-son/);
    assert.doesNotMatch(renderToStaticMarkup(<Badge kind="speaking" size={18} title="t" />), /data-pack|bg-son/);
  });

  it('the floating mic says when it is still connecting', () => {
    assert.match(renderToStaticMarkup(<MicLiveButton lang="vi" audience="living" connecting onMute={() => {}} />), /aria-busy="true"/);
    assert.doesNotMatch(renderToStaticMarkup(<MicLiveButton lang="vi" audience="living" onMute={() => {}} />), /aria-busy/);
  });
});

describe('who a chat tab names as talking', () => {
  it('the pack tab of an Online match names only those heard on the pack link', () => {
    // A lights the village mic, B the pack's: the pack tab must not say A is talking to the pack.
    assert.deepEqual(tabSpeakers('wolf', true, ['A', 'B'], ['B']), ['B']);
    assert.deepEqual(tabSpeakers('main', true, ['A', 'B'], ['B']), ['A']);
    assert.deepEqual(tabSpeakers('wolf', false, ['A'], []), ['A']); // a Solo match has no links
  });
});

describe('the voice mute list', () => {
  const [me, wolf, mate, ann, dead] = [player('Me', 'villager'), player('Soi', 'werewolf'), player('Ban', 'werewolf'), player('Ann', 'villager'), { ...player('Ma', 'villager'), isAlive: false }];
  const bot = { ...player('May', 'villager'), isBot: true };
  const listed = (who: string, phase: Phase, packTab = false) =>
    [...renderToStaticMarkup(<VoiceChatBar lang="vi" phase={phase} userPlayerId={who} players={[me, wolf, mate, ann, dead, bot]} onlineRoomCode="R" onTogglePeerMute={() => {}} packTab={packTab} />)
      .matchAll(/data-testid="voice-mute-peer-([^"]+)"/g)].map((m) => m[1]);

  // Who is connected to the channel is not asked: a phone that dropped in the night must not be the one name missing.
  it('names the people the channel is for, and no number of who is on it', () => {
    assert.deepEqual(listed('Me', 'day_discussion'), ['Soi', 'Ban', 'Ann']);
    assert.deepEqual(listed('Soi', 'night'), ['Ban']);
    assert.deepEqual(listed('Soi', 'day_discussion', true), ['Ban']);
    assert.deepEqual(listed('Ma', 'day_discussion'), []);
    assert.deepEqual(listed('Me', 'game_over'), ['Soi', 'Ban', 'Ann', 'Ma']);
  });
});
