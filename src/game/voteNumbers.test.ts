import test from 'node:test';
import assert from 'node:assert/strict';
import { announcementTimelineEvent, CAMPFIRE_ABSTAIN_ID, tallyVotesWithMayor } from './agrouMechanics.ts';
import { buildDuskGMAnnouncement, enrichDuskAnnouncementVotes, type GMAnnouncementData } from './autoGM.ts';
import { castSingleDayVote } from './rules.ts';
import { RealtimeRoomManager } from '../server/realtimeRooms.ts';
import type { Language, Player, RoleId, VoteRecord } from '../types/game.ts';
import { startPast } from '../server/testGate.ts';

// The Mayor's ballot is added once: the chat line bots read, the notebook line and the verdict table show one number.
// u2 is the Mayor; "mayor" is his ballot: a seat, a blank of his own, or null (the clock casts a blank that counts once).
const IDS = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
const MAYOR = 'u2';
const CASES: { name: string; mayor: string | null; others: Record<string, string>; rows: Record<string, number> }[] = [
  { name: 'votes for a seat beside a blank', mayor: 'u1', others: { u3: 'u1', u4: CAMPFIRE_ABSTAIN_ID, u5: 'u3', u6: 'u1', u1: 'u3' }, rows: { u1: 4, u3: 2, [CAMPFIRE_ABSTAIN_ID]: 1 } },
  { name: 'casts a blank himself', mayor: CAMPFIRE_ABSTAIN_ID, others: { u1: 'u3', u3: 'u1', u4: 'u1', u5: 'u1', u6: 'u3' }, rows: { u1: 3, u3: 2, [CAMPFIRE_ABSTAIN_ID]: 2 } },
  { name: 'is cast blank by the clock', mayor: null, others: { u1: 'u3', u3: 'u1', u4: 'u1', u5: 'u1', u6: 'u3' }, rows: { u1: 3, u3: 2, [CAMPFIRE_ABSTAIN_ID]: 1 } },
  { name: 'votes for a seat, no blank at all', mayor: 'u1', others: { u1: 'u3', u3: 'u1', u4: 'u1', u5: 'u3', u6: 'u1' }, rows: { u1: 5, u3: 2 } },
];

function check(ann: GMAnnouncementData, lang: Language, c: (typeof CASES)[number]) {
  const chat = ann.chatMessageText.split('🗳️')[1];
  const notebook = announcementTimelineEvent(ann, lang).detail!;
  assert.deepEqual(Object.fromEntries(ann.voteBreakdown!.map((r) => [r.playerId, r.votes])), c.rows, 'table');
  for (const r of ann.voteBreakdown!) {
    assert.ok(chat.includes(`${r.name} (${c.rows[r.playerId]}: `), `chat ${r.name}: ${chat}`);
    assert.ok(notebook.includes(`${r.name} (${c.rows[r.playerId]}) ← `), `notebook ${r.name}: ${notebook}`);
  }
  assert.equal(chat.includes('(👑 x2)'), c.mayor !== null, chat);
}

for (const c of CASES) {
  test(`Solo vote numbers: the Mayor ${c.name}`, () => {
    const players: Player[] = IDS.map((id) => ({ id, name: id.toUpperCase(), avatar: '', roleId: 'villager', isAlive: true, isMayor: id === MAYOR }));
    let votes: VoteRecord[] = Object.entries(c.others).reduce((all, [voter, target]) => castSingleDayVote(all, voter, target), [] as VoteRecord[]);
    votes = castSingleDayVote(votes, MAYOR, c.mayor ?? CAMPFIRE_ABSTAIN_ID, c.mayor === null);
    const tally = tallyVotesWithMayor(votes, MAYOR);
    const victim = players.find((p) => p.id === tally.targetId) ?? null;
    for (const lang of ['vi', 'en'] as const) {
      // as App does: the builder sees the votes on people, the blank row joins afterwards
      const ann = enrichDuskAnnouncementVotes(
        buildDuskGMAnnouncement({ round: 1, beforePlayers: players, afterPlayers: players, lynchedVictim: victim, voteCounts: tally.counts, votes: votes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID), isTie: tally.isTie, humanPlayerId: 'u1', lang }),
        votes, players, MAYOR, lang
      );
      check(ann, lang, c);
    }
  });

  test(`Online vote numbers: the Mayor ${c.name}`, () => {
    const mgr = new RealtimeRoomManager();
    const code = 'MAYOR-6';
    for (const id of IDS) mgr.createOrJoinRoom(code, { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: 6 });
    const customRoles = Object.fromEntries(IDS.map((id, i) => [id, (i === 0 ? 'werewolf' : 'villager') as RoleId]));
    assert.equal(startPast(mgr, code, 'u1', { now: 1_702_000_000_000, customRoles }).ok, true);
    const match = mgr.getMatchState(code)!;
    const tick = () => {
      const now = mgr.getMatchState(code)!.phaseEndsAt + 1;
      mgr.tickRoom(code, now);
      return now;
    };
    let now = tick(); // the wolf picks nobody: all six see the day
    match.mayorId = MAYOR;
    for (const p of match.players) p.isMayor = p.id === MAYOR;
    for (const id of IDS) mgr.submitDayReady(code, id, true, now + 10);
    for (const [voter, target] of Object.entries(c.others)) assert.equal(mgr.castVote(code, voter, target, now + 20).ok, true);
    if (c.mayor) assert.equal(mgr.castVote(code, MAYOR, c.mayor, now + 20).ok, true);
    now = tick();
    for (const lang of ['vi', 'en'] as const) check(mgr.getMatchState(code)!.duskAnnouncementByLang![lang]!, lang, c);
  });
}
