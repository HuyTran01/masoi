// The waiting room offers "add bot" / "fill with bots" before the server's room has arrived (the host is known
// by then). A tap in that gap must reach the client's queue, which sends it after room:join, not be dropped.
// No DOM here: the component runs once inside a server render and the test taps the onClick it returned.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoomLobbyModal } from './RoomLobbyModal';
import { realtimeClient } from '../utils/realtimeClient';

function tapTargets(node: unknown, found: Record<string, () => void> = {}): Record<string, () => void> {
  if (Array.isArray(node)) node.forEach((n) => tapTargets(n, found));
  else if (React.isValidElement(node)) {
    const props = node.props as Record<string, unknown>;
    if (typeof props.onClick === 'function' && props['data-testid']) found[String(props['data-testid'])] = props.onClick as () => void;
    Object.values(props).forEach((v) => tapTargets(v, found));
  }
  return found;
}

test('a bot tap made before the room exists is sent for the code being created', (t) => {
  const sent: string[] = [];
  t.mock.method(realtimeClient, 'addBot', (code: string, userId: string) => void sent.push(`add ${code} ${userId}`));
  t.mock.method(realtimeClient, 'fillBots', (code: string, userId: string) => void sent.push(`fill ${code} ${userId}`));
  let buttons: Record<string, () => void> = {};
  const Probe = () => {
    const tree = (RoomLobbyModal as (p: object) => React.ReactElement)({
      isOpen: true,
      lang: 'vi',
      initialMode: 'online',
      currentUser: { id: 'usr_host', name: 'Chủ', avatar: '🐺', elo: 1500 },
      villageSize: 8,
      onChangeVillageSize: () => {},
      onClose: () => {},
      onLaunchOnlineRoom: () => {},
      onLaunchGMHost: () => {},
      onLaunchGMPlayerCard: () => {},
    });
    buttons = tapTargets(tree);
    return tree;
  };
  renderToStaticMarkup(React.createElement(Probe));

  buttons['lobby-add-bot-btn']();
  buttons['lobby-fill-bots-btn']();
  assert.equal(sent.length, 2, 'both taps were dropped');
  assert.match(sent[0], /^add ONL-\d{4} usr_host$/);
  assert.match(sent[1], /^fill ONL-\d{4} usr_host$/);
});
