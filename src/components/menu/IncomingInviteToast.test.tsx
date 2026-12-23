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

test('accepting a room invite closes it and joins that code', () => {
  const calls: string[] = [];
  const tree = IncomingInviteToast({
    lang: 'vi',
    incomingRoomInvite: { fromName: 'A', fromAvatar: 'x', roomCode: 'ABCD' },
    setIncomingRoomInvite: () => calls.push('closed'),
    inMatch: true,
    onJoin: (code) => calls.push(code),
  });
  byTestId(tree, 'accept-room-invite-btn')!.onClick();
  assert.deepStrictEqual(calls, ['closed', 'ABCD']);
});
