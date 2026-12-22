import test from 'node:test';
import assert from 'node:assert/strict';
import { activeTrap, restorePreviousFocus, trapFocusTab } from './useFocusTrap.ts';

test('restorePreviousFocus restores focus to a connected element on next microtask/frame', async () => {
  let focused = 0;
  const connectedBtn = {
    isConnected: true,
    focus: () => {
      focused += 1;
    },
  } as unknown as HTMLElement;

  restorePreviousFocus(connectedBtn);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(focused, 1);

  const disconnectedBtn = {
    isConnected: false,
    focus: () => {
      focused += 1;
    },
  } as unknown as HTMLElement;
  restorePreviousFocus(disconnectedBtn);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(focused, 1);
});

test('trapFocusTab wraps Tab from last->first and Shift+Tab from first->last inside container', () => {
  let lastFocused = '';
  const mkEl = (id: string) =>
    ({
      id,
      hasAttribute: () => false,
      getAttribute: () => null,
      focus: () => {
        lastFocused = id;
      },
    }) as unknown as HTMLElement;

  const first = mkEl('first');
  const last = mkEl('last');
  const container = {
    querySelectorAll: () => [first, last],
    contains: (el: unknown) => el === first || el === last,
  } as unknown as HTMLElement;

  let prevented = 0;
  trapFocusTab({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented++; } }, container, last);
  assert.equal(prevented, 1);
  assert.equal(lastFocused, 'first');

  trapFocusTab({ key: 'Tab', shiftKey: true, preventDefault: () => { prevented++; } }, container, first);
  assert.equal(prevented, 2);
  assert.equal(lastFocused, 'last');
});

test('activeTrap: with stacked dialogs only the one holding focus (else the newest) owns Tab', () => {
  const inside = {} as HTMLElement;
  const outer = { current: { contains: (el: unknown) => el === inside } as unknown as HTMLElement };
  const inner = { current: { contains: () => false } as unknown as HTMLElement };
  assert.equal(activeTrap([outer, inner], inside), outer);
  assert.equal(activeTrap([outer, inner], null), inner);
  assert.equal(activeTrap([], null), undefined);
});
