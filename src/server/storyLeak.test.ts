// ANTI-LEAK: the story scroll holds every secret. It must reach no one before game_over, dead players included.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { GMRoomManager } from './gmRooms.ts';
import { MAX_TALE_BYTES, type GMTale } from './gmTale.ts';
import { emptyStory, recordNight } from '../game/matchStory.ts';
import { resolveNightActions } from '../game/rules.ts';
import type { RoleId } from '../types/game.ts';
import { startPast } from './testGate.ts';

const HUMANS = ['u_a', 'u_b'];

/** Bot picks and votes are random: pin them, so every run plays the same match. */
function seeded(t: TestContext) {
  let s = 7;
  t.mock.method(Math, 'random', () => (s = (s * 16807) % 2147483647) / 2147483647);
}

function setup(roles: RoleId[] = ['villager', 'villager', 'werewolf', 'seer', 'witch', 'bodyguard', 'werewolf', 'villager']) {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_000_000_000;
  // Eight seats, two wolves: a small table's one wolf can be hanged before anyone has watched as a ghost.
  mgr.createOrJoinRoom('STORY-1', { id: 'u_a', name: 'An', avatar: '🙂', elo: 1600 }, { villageSize: 8 });
  mgr.createOrJoinRoom('STORY-1', { id: 'u_b', name: 'Bình', avatar: '🙂', elo: 1600 });
  mgr.fillBots('STORY-1', 'u_a');
  const ids = mgr.getRoom('STORY-1')!.participants.map((p) => p.id);
  const started = startPast(mgr, 'STORY-1', 'u_a', { now: t0, customRoles: Object.fromEntries(ids.map((id, i) => [id, roles[i]])) });
  assert.equal(started.ok, true);
  return { mgr, ids, t0 };
}

/** Everything a client can be sent about the room, for every kind of viewer (seated, dead, stranger, anonymous). */
function assertNoStory(mgr: RealtimeRoomManager, ids: string[], label: string) {
  for (const viewer of [...ids, 'u_stranger', '']) {
    const view = mgr.getMatchViewForUser('STORY-1', viewer);
    assert.ok(!view || !('story' in view), `${label}: story sent to ${viewer || 'anonymous'}`);
    const wire = JSON.stringify([view, mgr.getSanitizedRoomForUser('STORY-1', viewer || null)]);
    assert.doesNotMatch(wire, /"ch":\[|"k":"(night|day)"/, `${label}: chapters on the wire for ${viewer || 'anonymous'}`);
  }
}

function playToEnd(mgr: RealtimeRoomManager, ids: string[]) {
  const phases = new Set<string>();
  let ghostSeen = false;
  for (let i = 0; i < 400; i++) {
    const match = mgr.getMatchState('STORY-1')!;
    if (match.phase === 'game_over') return { phases, ghostSeen };
    phases.add(match.phase);
    ghostSeen ||= match.players.some((p) => !p.isAlive);
    assertNoStory(mgr, ids, `${match.phase} round ${match.round} step ${match.nightStepIndex}`);
    mgr.tickRoom('STORY-1', match.phaseEndsAt + 1);
  }
  throw new Error('match did not end');
}

test('online: no story in any phase for any viewer; at game_over it arrives and matches the deaths', (t) => {
  seeded(t);
  const { mgr, ids } = setup();
  const { phases, ghostSeen } = playToEnd(mgr, ids);
  assert.ok(phases.has('night') && phases.has('day_discussion') && phases.has('day_voting'), [...phases].join());
  assert.ok(ghostSeen, 'a dead player watched at least one phase');

  const match = mgr.getMatchState('STORY-1')!;
  const view = mgr.getMatchViewForUser('STORY-1', 'u_a')!;
  assert.ok(view.story && view.story.ch.length > 0);
  assert.deepEqual(view.story, match.story);
  // every dead player is accounted for by a recorded event
  const died = new Set(
    view.story.ch.flatMap((c) => c.ev.flatMap((e) => (e.t === 'lynch' || e.t === 'grief' || e.t === 'shot' || e.t === 'poison' || (e.t === 'bite' && e.out === 'dead') ? [e.to] : []))),
  );
  match.players.forEach((p, i) => assert.equal(died.has(i), !p.isAlive, `seat ${i} (${p.roleId})`));

  // still there for a reload (same view again) and after a server restart
  const copy = new RealtimeRoomManager();
  copy.importSnapshot(mgr.exportSnapshot('STORY-1')!);
  assert.deepEqual(copy.getMatchViewForUser('STORY-1', 'u_b')!.story, match.story);

  // a rematch starts a new, empty story
  assert.equal(mgr.restartMatch('STORY-1', 'u_a').ok, true);
  assert.deepEqual(mgr.getMatchState('STORY-1')!.story, { v: 1, ch: [] });
  assertNoStory(mgr, ids, 'rematch');
});

test('a room saved before stories existed plays on and ends with no story', (t) => {
  seeded(t);
  const { mgr, ids } = setup();
  delete mgr.getMatchState('STORY-1')!.story;
  playToEnd(mgr, ids);
  assert.ok(!('story' in mgr.getMatchViewForUser('STORY-1', HUMANS[0])!));
});

test('online: that a Doppelgänger took a role reaches no viewer before game_over', (t) => {
  seeded(t);
  const { mgr, ids } = setup(['doppelganger', 'villager', 'werewolf', 'seer', 'witch', 'bodyguard', 'werewolf', 'villager']);
  let heldBack = false;
  for (let i = 0; i < 400; i++) {
    const match = mgr.getMatchState('STORY-1')!;
    if (match.phase === 'game_over') break;
    // modelled on "any villager": the first one to die hands the role over
    const doppel = match.players[0];
    if (doppel.roleId === 'doppelganger') Object.assign(doppel, { targetPlayerId: undefined, targetRoleId: 'villager' });
    else heldBack = true;
    assertNoStory(mgr, ids, `${match.phase} round ${match.round}`);
    for (const viewer of ids) assert.ok(!mgr.getMatchViewForUser('STORY-1', viewer)!.gameResult, `${match.phase}: ${viewer} has a result`);
    mgr.tickRoom('STORY-1', match.phaseEndsAt + 1);
  }
  assert.ok(heldBack, 'the hand-over happened while the match was still running');
  assert.ok(mgr.getMatchViewForUser('STORY-1', 'u_a')!.story!.ch.some((c) => c.ev.some((e) => e.t === 'heir' && e.by === 0)));
});

// ---- The moderator's table: the story comes from the host's device and the server only relays it. ----

const gmTale = (): GMTale => {
  const roles: RoleId[] = ['werewolf', 'villager', 'seer', 'villager'];
  const before = roles.map((roleId, i) => ({ id: `p_${i + 1}`, name: `N${i}`, avatar: '🙂', roleId, isAlive: true }));
  const actions = { wolfTargetId: 'p_2', seerTargetId: 'p_1' };
  const { updatedPlayers, result } = resolveNightActions(before, actions as never, { roundNumber: 1 });
  return {
    story: recordNight(emptyStory(), { round: 1, before, after: updatedPlayers, actions: actions as never, result }),
    cast: updatedPlayers.map((p) => ({ name: p.name, roleId: p.roleId, isAlive: p.isAlive })),
  };
};

function gmTable() {
  const mgr = new GMRoomManager();
  const seats = gmTale().cast.map((c, i) => ({ id: `p_${i + 1}`, name: c.name, roleId: c.roleId, roleSource: 'auto_dealt' as const, isAlive: true }));
  const sync = (extra: Record<string, unknown>) => {
    const res = mgr.syncFromHost('GM-STORY', 'host', { seats, status: 'in_match', phase: 'day', result: null, ...extra });
    assert.ok(res.ok);
    return res.room;
  };
  mgr.syncFromHost('GM-STORY', 'host', { seats, status: 'setup' });
  assert.ok(mgr.joinAsPlayer('GM-STORY', { id: 'phone', name: 'N1' }, { seatId: 'p_2' }).ok);
  return { mgr, sync };
}

/** The story nowhere: not on a phone, not in the host's echo, not in what is stored. */
function assertNoTale(mgr: GMRoomManager, label: string) {
  const wire = JSON.stringify([mgr.getPlayerView('GM-STORY', 'phone'), mgr.getPlayerView('GM-STORY', 'stranger'), mgr.getHostState('GM-STORY'), mgr.exportSnapshot('GM-STORY')]);
  assert.doesNotMatch(wire, /"tale"|"ch":\[/, label);
}

test('game master: the story is refused while the match runs, sent once it ends, and taken back with the result', () => {
  const { mgr, sync } = gmTable();
  const tale = gmTale();

  sync({ tale });
  assertNoTale(mgr, 'mid-match, even from a host that sends it');

  sync({ result: 'werewolves', tale });
  assert.deepEqual(mgr.getPlayerView('GM-STORY', 'phone')!.tale, tale);
  assert.equal(mgr.getPlayerView('GM-STORY', 'stranger')!.tale, undefined, 'no seat, no story');
  // survives a server restart
  const copy = new GMRoomManager();
  copy.importSnapshot(mgr.exportSnapshot('GM-STORY')!);
  assert.deepEqual(copy.getPlayerView('GM-STORY', 'phone')!.tale, tale);

  sync({ result: null });
  assertNoTale(mgr, 'undone');

  const again = { ...tale, cast: tale.cast.map((c) => ({ ...c, isAlive: true })) };
  sync({ result: 'villagers', tale: again });
  assert.deepEqual(mgr.getPlayerView('GM-STORY', 'phone')!.tale, again, 'the last ending wins');

  sync({ resetMatch: true, status: 'setup', result: 'villagers', tale: again });
  assertNoTale(mgr, 'new match');
});

test('game master: a malformed or oversized story is dropped, the result still stands', () => {
  const { mgr, sync } = gmTable();
  const good = gmTale();
  const chapter = good.story.ch[0];
  const bad: unknown[] = [
    'story',
    { ...good, cast: good.cast.slice(0, 3) },
    { ...good, cast: good.cast.map((c) => ({ ...c, roleId: 'admin' })) },
    { ...good, story: { v: 1, ch: [{ ...chapter, ev: [{ t: 'lynch', to: 99, votes: 0 }] }] } },
    { ...good, story: { v: 1, ch: [{ ...chapter, ev: [{ t: 'lynch', votes: 0 }] }] } },
    { ...good, story: { v: 1, ch: [{ ...chapter, ev: [{ t: '__proto__' }] }] } },
    { ...good, story: { v: 1, ch: [{ ...chapter, roles: ['werewolf'] }] } },
    { ...good, pad: 'x'.repeat(MAX_TALE_BYTES) },
  ];
  for (const tale of bad) {
    sync({ result: 'werewolves', tale });
    assert.equal(mgr.getPlayerView('GM-STORY', 'phone')!.result, 'werewolves');
    assert.equal(mgr.getPlayerView('GM-STORY', 'phone')!.tale, undefined, JSON.stringify(tale).slice(0, 120));
  }
  // fields nobody listed do not travel
  sync({ result: 'werewolves', tale: { ...good, cast: good.cast.map((c) => ({ ...c, secret: 'x' })) } });
  assert.doesNotMatch(JSON.stringify(mgr.getPlayerView('GM-STORY', 'phone')), /secret/);
});
