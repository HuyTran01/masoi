import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CAMPFIRE_ABSTAIN_ID } from '../game/agrouMechanics';
import { buildDawnGMAnnouncement, buildDuskGMAnnouncement, enrichDuskAnnouncementVotes, type GMAnnouncementData } from '../game/autoGM';
import { RealtimeRoomManager } from '../server/realtimeRooms';
import type { Player, VoteRecord } from '../types/game';
import { GMAnnouncementModal } from './GMAnnouncementModal';

/** The number in the headline ("... N phiếu!") and the number on the lynched player's row. */
function assertSameCount(a: GMAnnouncementData, targetId: string, expected: number) {
  const html = renderToStaticMarkup(
    <GMAnnouncementModal announcement={a} lang="vi" isMuted onReplayVoice={() => {}} onContinue={() => {}} />,
  );
  // the title on screen leaves the number to the row (the spoken and logged headline keeps it)
  const headline = a.headline;
  assert.doesNotMatch(/data-testid="gm-announcement-headline"[^>]*>([^<]*)</.exec(html)![1], /phiếu/);
  const row = html.slice(html.indexOf(`data-testid="gm-vote-tally-row-${targetId}"`)).split('</li>')[0];
  assert.equal(Number(/(\d+) phiếu/i.exec(headline)![1]), expected, headline);
  assert.equal(Number(/(\d+) (?:<!-- -->)?phiếu<\/span>/i.exec(row)![1]), expected, row);
}

test('Solo dusk: with the Mayor voting, the row shows the same count as the headline', () => {
  const players = ['a', 'b', 'c', 'd'].map(
    (id, i) => ({ id, name: id, avatar: '🙂', roleId: 'villager', isAlive: true, isMayor: i === 0 }) as Player,
  );
  const votes: VoteRecord[] = [['a', 'd'], ['b', 'd'], ['c', 'a']].map(([voterId, targetId]) => ({ voterId, targetId }));
  const after = players.map((p) => (p.id === 'd' ? { ...p, isAlive: false } : p));
  const base = buildDuskGMAnnouncement({
    round: 1, beforePlayers: players, afterPlayers: after, lynchedVictim: players[3],
    voteCounts: { d: 3, a: 1 }, votes, isTie: false, humanPlayerId: 'a', lang: 'vi',
  });
  assertSameCount(enrichDuskAnnouncementVotes(base, votes, players, 'a', 'vi'), 'd', 3);
});

test('Online dusk: with the Mayor voting, the row shows the same count as the headline', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['w', 's', 'v1', 'v2', 'v3', 'v4'];
  ids.forEach((id, i) => mgr.createOrJoinRoom('X2-ROOM', { id, name: id, avatar: '🙂', elo: 1500 }, i === 0 ? { villageSize: 6 } : undefined));
  const customRoles = { w: 'werewolf', s: 'seer', v1: 'villager', v2: 'villager', v3: 'villager', v4: 'villager' };
  const started = mgr.startMatch('X2-ROOM', 'w', { now: 1_700_000_000_000, customRoles: customRoles as never });
  assert.equal(started.ok, true, JSON.stringify(started));
  const match = () => mgr.getMatchState('X2-ROOM')!;
  const tick = () => {
    const now = match().phaseEndsAt + 1;
    mgr.tickRoom('X2-ROOM', now);
    return now;
  };
  let now = 0;
  while (match().phase !== 'day_voting') now = tick();
  const mayor = match().mayorId!;
  const alive = match().players.filter((p) => p.isAlive);
  const target = alive.find((p) => p.id !== mayor)!.id;
  for (const p of alive) mgr.castVote('X2-ROOM', p.id, p.id === target ? CAMPFIRE_ABSTAIN_ID : target, now + 10);
  while (match().phase === 'day_voting') now = tick();
  const ann = mgr.getMatchViewForUser('X2-ROOM', mayor, now + 10)!.announcement!;
  assert.equal(ann.kind, 'dusk');
  assertSameCount(ann, target, alive.length); // every other voter once, the Mayor twice
});

test('timeline line names everyone who fell (lover, hunter shot) without saying why', () => {
  const before = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id.toUpperCase(), avatar: '🙂', roleId: 'villager', isAlive: true }) as Player);
  const after = before.map((p) => (p.id === 'a' || p.id === 'b' ? { ...p, isAlive: false } : p));
  const dusk = buildDuskGMAnnouncement({ round: 2, beforePlayers: before, afterPlayers: after, lynchedVictim: before[0], voteCounts: { a: 3 }, votes: [], isTie: false, humanPlayerId: 'e', lang: 'vi' });
  assert.match(dusk.dayBarSummary, /^A .*3 phiếu.* B \(#2\) cũng đã chết\./);
  assert.doesNotMatch(dusk.dayBarSummary, /tình nhân|người yêu|cupid/i);
  const dawn = buildDawnGMAnnouncement({ round: 2, beforePlayers: before, afterPlayers: after, nightKilledIds: ['a', 'b'], hunterShots: [{ hunterId: 'a', targetId: 'b' }], humanPlayerId: 'e', lang: 'vi' });
  assert.match(dawn.dayBarSummary, /A.*B/);
});
