import assert from 'node:assert';
import test from 'node:test';
import React, { isValidElement, type ReactNode } from 'react';
import { IncomingInviteToast } from './IncomingInviteToast.tsx';

/** The toast has no hooks, so its element tree can be built and clicked without a DOM. */
function byTestId(node: ReactNode, id: string): { onClick: () => void } | undefined {
  if (Array.isArray(node)) return node.map((n) => byTestId(n, id)).find(Boolean);
  if (!isValidElement(node)) return undefined;
  const props = node.props as Record<string, any>;
  return props['data-testid'] === id ? (props as { onClick: () => void }) : byTestId(props.children, id);
}

test('accepting a room invite turns the mic off before joining', () => {
  const calls: string[] = [];
  const tree = IncomingInviteToast({
    lang: 'vi',
    incomingRoomInvite: { fromName: 'A', fromAvatar: 'x', roomCode: 'ABCD' },
    setIncomingRoomInvite: () => calls.push('closed'),
    setLobbyJoinCode: (code) => calls.push(code),
    setLobbyModalState: () => calls.push('lobby'),
    setIsMicOn: (on) => calls.push(`mic ${on}`),
  });
  byTestId(tree, 'accept-room-invite-btn')!.onClick();
  assert.deepStrictEqual(calls, ['closed', 'mic false', 'ABCD', 'lobby']);
});
