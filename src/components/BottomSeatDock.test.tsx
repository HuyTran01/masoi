import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BottomSeatDock } from './BottomSeatDock.tsx';
import type { Player, RoleId } from '../types/game.ts';

const seat = (id: string, roleId: RoleId, extra: Partial<Player> = {}): Player => ({ id, name: id, avatar: '🙂', roleId, isAlive: true, ...extra });
const none = () => {};

/** How often the dock says "lover" to the person in the first seat. */
function loverMarks(me: Player, cupidLovers: [string, string] | null): number {
  const players = [me, seat('an', 'villager'), seat('binh', 'villager'), seat('w', 'werewolf')];
  const media = () => ({ matches: false, addEventListener: none, removeEventListener: none });
  (globalThis as { window?: unknown }).window = { innerWidth: 390, innerHeight: 800, matchMedia: media, addEventListener: none, removeEventListener: none };
  const props = { players, me, cupidLovers, lang: 'vi', phase: 'day_discussion', round: 2, t: {}, notebook: { playerNotes: {}, timeline: [] }, suspectTags: {}, votes: [], votesMap: {}, messages: [], activeSpeakers: [], packSpeakers: [], seatStripRef: { current: null }, gameMode: 'ai_practice', activeDrawer: 'none', activeToolPopover: 'none', onlineVoice: {}, handleSelect3DPlayer: none, voiceAudience: 'living' };
  try {
    return (renderToStaticMarkup(React.createElement(BottomSeatDock, props as never)).match(/tình nhân/gi) ?? []).length;
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
}

test('the dock marks the couple for the Cupid who drew it, not for a Doppelganger who took Cupid over', () => {
  const cupid = seat('me', 'cupid');
  assert.ok(loverMarks(cupid, ['an', 'binh']) > loverMarks(cupid, null));
  const heir = seat('me', 'cupid', { targetPlayerId: 'c' });
  assert.equal(loverMarks(heir, ['an', 'binh']), loverMarks(heir, null));
});
