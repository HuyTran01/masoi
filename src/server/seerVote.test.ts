// A head that has picked whom to believe between two claimed Seers: no ballot the code casts for it goes the other way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { passGate } from './testGate.ts';
import { scriptedBallot } from './onlineMatchEngine.ts';
import { claimHead, emptyMinds, mindOf, type Claim } from '../game/botMind.ts';
import { headBallot } from '../game/bigTable.ts';
import { computeSmartBotDayVotes } from '../game/autoGM.ts';
import { createAIMatchBrain } from '../game/smartAI.ts';
import type { Player } from '../types/game.ts';

const claim = (by: string, wolves: string[]): Claim => ({ by, role: 'seer', day: 2, wolves, goods: [], replies: [] });
const head = (minds: ReturnType<typeof emptyMinds>, id: string, ids: string[], claims: Claim[]) => {
  const mind = mindOf(minds, id);
  claimHead(mind, id, claims, { living: ids, deaths: [], stubborn: false, name: (x) => x, seed: 'm' });
  return mind;
};
/** Only this one casts, so the draws other seats' cards use up cannot move its own. */
const alone = (players: Player[], id: string) => players.forEach((p) => (p.isBot = p.id === id));
/** The same draws for the same question, so that only what changed can change a ballot. */
const seeded = <T,>(seed: number, fn: () => T): T => {
  const real = Math.random;
  let s = seed * 7919 + 1;
  Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
  try {
    return fn();
  } finally {
    Math.random = real;
  }
};

test('Online: a scripted ballot never falls on the claimed Seer the head believes, whichever of the two is real', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('SIDE', { id: 'u1', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 10 });
  mgr.fillBots('SIDE', 'u1');
  const ids = mgr.getRoom('SIDE')!.participants.map((p) => p.id);
  const [a, b] = [ids[1], ids[2]];
  assert.ok(mgr.startMatch('SIDE', 'u1', { customRoles: Object.fromEntries(ids.map((id, i) => [id, i === 1 ? 'seer' : i === 2 || i === 3 ? 'werewolf' : 'villager'])) as never }).ok);
  passGate(mgr, 'SIDE');
  const match = mgr.getMatchState('SIDE')!;
  Object.assign(match, { round: 2, phase: 'day_voting', dayVotes: [] });
  const claims = [claim(a, [b]), claim(b, [a])];
  const signals = { suspectsByVoter: {}, alliesByVoter: {}, suspectsSilentVoters: [], silentPlayerIds: [], seerClaims: [{ by: a, wolves: [b] }, { by: b, wolves: [a] }] };
  const voters = ids.slice(4);
  const run = () => {
    match.botMinds = emptyMinds();
    let sided = 0;
    const got = voters.map((id) => {
      const mind = head(match.botMinds!, id, ids, claims);
      alone(match.players, id);
      const picks = Array.from({ length: 60 }, (_, i) => seeded(i, () => scriptedBallot(match, signals as never, id, [{ voterId: ids[9], targetId: mind.side?.by ?? a }])));
      if (mind.side?.by) {
        sided++;
        assert.ok(!picks.includes(mind.side.by), `${id} believes ${mind.side.by} and still votes it`);
        // the big table's own pick keeps to it too, a first impression or not
        mind.hunches = [{ id: mind.side.by, why: 'x' }, { id: ids[8], why: 'y' }];
        mind.suspects = [];
        assert.notEqual(headBallot(mind, id, ids), mind.side.by);
      }
      return picks;
    });
    assert.ok(sided > 2);
    return got;
  };
  const before = run();
  const seat = (id: string) => match.players.find((p) => p.id === id)!;
  [seat(a).roleId, seat(b).roleId] = [seat(b).roleId, seat(a).roleId];
  assert.deepEqual(run(), before, 'who is the real one changes no ballot');
});

test('Play with bots: the same, through the brain', () => {
  const ids = ['usr_me', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'];
  const players = (real: string) => ids.map((id) => ({ id, name: id, roleId: id === real ? 'seer' : id === 'b3' ? 'werewolf' : 'villager', isAlive: true, isBot: id !== 'usr_me', avatar: '' })) as unknown as Player[];
  const ballots = (real: string) => {
    const table = players(real);
    const brain = seeded(5, () => createAIMatchBrain(table, 'random_dramatic', 'usr_me'));
    for (const [by, at] of [['b1', 'b2'], ['b2', 'b1']]) brain.publicClaims.push({ speakerId: by, speakerName: by, round: 2, claimedRole: 'seer', targetId: at, checkResult: 'wolf' } as never);
    const minds = emptyMinds();
    const claims = [claim('b1', ['b2']), claim('b2', ['b1'])];
    const sides = new Map(['b4', 'b5', 'b6', 'b7'].map((id) => [id, head(minds, id, ids, claims).side?.by]));
    return [...sides].map(([id, side]) => (alone(table, id),
      Array.from({ length: 60 }, (_, i) => {
        const pick = seeded(i, () => computeSmartBotDayVotes(table, [], null, null, brain, { currentVotes: [], round: 2, sideOf: (x) => minds.minds[x]?.side?.by })).find((v) => v.voterId === id)!.targetId;
        assert.notEqual(pick, side, `${id} believes ${side} and still votes it`);
        return pick;
      }))
    );
  };
  assert.deepEqual(ballots('b2'), ballots('b1'), 'who is the real one changes no ballot');
});
