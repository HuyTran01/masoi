// Going with the crowd, or calling for it, never lands on a claimed Seer, unless the voter already holds against them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { newTable } from '../game/botTable.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import { computeSmartBotDayVotes } from '../game/autoGM.ts';
import type { Player, RoleId } from '../types/game.ts';

const names = ['Huy', 'Vy', 'Nam', 'Kiệt', 'Trâm', 'Hải'];
const seats = names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
const claim = (by: string, goods: string[]) => ({ by, role: 'seer' as const, day: 1, wolves: [], goods, replies: [] });

/** p1 sits on p5; p2 leads with two ballots and claims Seer. Where p1's ballot ends up after a pile. */
async function pile(o: { claimers: string[]; calls?: boolean; side?: string; level?: number; role?: RoleId }) {
  const minds = emptyMinds();
  const mind = mindOf(minds, 'p1');
  if (o.level) mind.suspects = [{ id: 'p2', level: o.level, why: 'nói nghe không khớp' }];
  const table = newTable();
  table.claims = o.claimers.map((by) => claim(by, ['p3']));
  const votes = [{ voterId: 'p1', targetId: 'p5' }, { voterId: 'p3', targetId: 'p2' }, { voterId: 'p4', targetId: 'p2' }];
  const live: LiveTable = {
    matchKey: 'm', day: 2, phase: 'day_voting', endsAt: 200_000, dayStartedAt: 0, minds, table, votes, chat: [], seats,
    view: (kind) => {
      if (o.side) mind.side = { key: `${o.claimers.join()}:${o.claimers.length}`, by: o.side };
      return { kind, lang: 'vi', round: 2, self: { id: 'p1', name: 'Vy', roleId: o.role ?? 'villager' }, players: seats.map((p) => ({ id: p.id, name: p.name, alive: true })), chat: [] };
    },
    checks: () => undefined, lean: () => undefined, post: () => {},
    vote: (_bot, to) => ((votes[0].targetId = to), true),
  };
  const room: BotRoom = { live: (fn) => fn(live), keep: (fn) => fn(live.minds), ask: async () => null, typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => 100_000, rng: () => 0, late: () => {} };
  await runTableJob(room, { at: 0, botId: 'p1', kind: 'pile', targets: ['p2'], ...(o.calls ? { calls: true } : {}) });
  return votes[0].targetId;
}

test('neither the crowd nor a call puts a ballot on a lone claimed Seer, whatever the voter holds as a card', async () => {
  assert.equal(await pile({ claimers: [] }), 'p2', 'with no claim the crowd is followed');
  for (const role of ['villager', 'werewolf'] as const) {
    assert.notEqual(await pile({ claimers: ['p2'], role }), 'p2', role);
    assert.notEqual(await pile({ claimers: ['p2'], calls: true, role }), 'p2', `${role}, calling`);
  }
});

test('a head that already holds against the claimer still joins: a doubt of 3, or believing the other claimer', async () => {
  assert.equal(await pile({ claimers: ['p2'], level: 3 }), 'p2');
  assert.equal(await pile({ claimers: ['p2', 'p3'], side: 'p3' }), 'p2');
  assert.notEqual(await pile({ claimers: ['p2', 'p3'], side: 'p2' }), 'p2');
});

test('the scripted ballot (no model) does not join a wagon on a lone claimed Seer either', () => {
  const players = names.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as Player[];
  const signals = (seerClaims: Array<{ by: string; wolves: string[] }>) => ({ suspectsByVoter: {}, alliesByVoter: {}, seerClaims, suspectsSilentVoters: [], silentPlayerIds: [] });
  const onClaimer = (claims: Array<{ by: string; wolves: string[] }>) => {
    let n = 0;
    const real = Math.random;
    // every draw low: the wagon is always followed when it may be
    Math.random = () => 0.05;
    try {
      n = computeSmartBotDayVotes(players, [], 'p5', signals(claims), null, { currentVotes: [{ voterId: 'p3', targetId: 'p5' }, { voterId: 'p4', targetId: 'p5' }] })
        .filter((v) => v.voterId !== 'p5' && v.targetId === 'p5').length;
    } finally {
      Math.random = real;
    }
    return n;
  };
  assert.ok(onClaimer([]) >= 4, 'the wagon is followed');
  assert.equal(onClaimer([{ by: 'p5', wolves: [] }]), 0);
});
