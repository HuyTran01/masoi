import test from 'node:test';
import assert from 'node:assert/strict';
import type { Player, RoleId } from '../types/game.ts';
import { calledSeats, claimClash, deckProblem, fitDeck, pointOut, rememberDeck, roleCounts, roleSentence, savedDeck, withoutSelfTarget } from './gmRoles.ts';
import { GM_GAME_KEY, loadStoredGMGame } from './gmTable.ts';

const table = (...roles: RoleId[]): Player[] => roles.map((roleId, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, avatar: '', roleId, isAlive: true }));
const lit = (role: RoleId, players: Player[]) => [...calledSeats(role, players)];

test('the wolf call lights every living wolf, the Pup included, and no dead one', () => {
  const players = table('werewolf', 'seer', 'wolf_pup', 'werewolf', 'traitor');
  players[3].isAlive = false;
  assert.deepEqual(lit('werewolf', players), ['p1', 'p3']);
});

test('a Cursed who has turned opens their eyes with the pack', () => {
  const players = table('werewolf', 'cursed', 'villager');
  assert.deepEqual(lit('werewolf', players), ['p1']);
  players[1].roleId = 'werewolf'; // bitten: the match now holds them as a wolf
  assert.deepEqual(lit('werewolf', players), ['p1', 'p2']);
});

test('each power call lights its own holder', () => {
  const players = table('bodyguard', 'hunter', 'witch', 'seer', 'cupid', 'doppelganger', 'werewolf');
  for (const [i, role] of (['bodyguard', 'hunter', 'witch', 'seer', 'cupid', 'doppelganger'] as const).entries())
    assert.deepEqual(lit(role, players), [`p${i + 1}`], role);
});

test('a dead or spent holder is still lit for the fake call, but never next to a living one', () => {
  const players = table('seer', 'villager', 'werewolf');
  players[0].isAlive = false;
  assert.deepEqual(lit('seer', players), ['p1']);
  players[0].isAlive = true;
  players[0].hasUsedPower = true;
  assert.deepEqual(lit('seer', players), ['p1']);
  players[1].roleId = 'seer'; // a Doppelganger who took over
  assert.deepEqual(lit('seer', players), ['p2']);
});

test('the deck reads as counts, wolves first and villagers last, whatever the seat order', () => {
  const deck: RoleId[] = ['villager', 'seer', 'werewolf', 'villager', 'werewolf'];
  assert.deepEqual(roleCounts(deck), [['werewolf', 2], ['seer', 1], ['villager', 2]]);
  assert.deepEqual(roleCounts(deck), roleCounts([...deck].reverse()));
  const read = (lang: 'vi' | 'en') => roleSentence(lang, deck).replace(/\u00a0/g, ' ');
  assert.match(roleSentence('vi', deck), /2\u00a0Ma\u00a0Sói/);
  assert.equal(read('vi'), 'Ván này có 2 Ma Sói, 1 Tiên Tri, 2 Dân Làng.');
  assert.match(read('en'), /^This game has 2 Werewolves, 1 Seer, 2 Villagers\.$/);
  assert.deepEqual(roleCounts(['seer', null, undefined]), [['seer', 1]]);
  assert.equal(roleSentence('vi', [null]), '');
});

// ---- Real cards, first night ----

const ids = (players: Player[]) => players.map((p) => p.roleId);

test('pointing at a seat gives it the role, pointing again takes it back, the rest stay villagers', () => {
  const start = table('villager', 'villager', 'villager', 'villager');
  const blind = start.map((p) => p.id);
  const one = pointOut(start, blind, 'p2', 'werewolf', 2);
  const two = pointOut(one, blind, 'p4', 'werewolf', 2);
  assert.deepEqual(ids(two), ['villager', 'werewolf', 'villager', 'werewolf']);
  // Both wolf cards are out: a third seat is not taken.
  assert.equal(pointOut(two, blind, 'p1', 'werewolf', 2), two);
  assert.deepEqual(ids(pointOut(two, blind, 'p2', 'werewolf', 2)), ['villager', 'villager', 'villager', 'werewolf']);
  assert.deepEqual(ids(start), ['villager', 'villager', 'villager', 'villager'], 'the old list is what undo returns to');
});

test('with a single card the role moves to the seat tapped next, and an Elder brings two lives', () => {
  const blind = ['p1', 'p2'];
  const elder = pointOut(table('villager', 'villager'), blind, 'p1', 'elder', 1);
  assert.equal(elder[0].elderLives, 2);
  const moved = pointOut(elder, blind, 'p2', 'elder', 1);
  assert.deepEqual(ids(moved), ['villager', 'elder']);
  assert.deepEqual([moved[0].elderLives, moved[1].elderLives], [undefined, 2]);
});

test('a seat known before the match (typed or picked on a phone) is neither asked for nor cleared', () => {
  const players = table('seer', 'villager', 'villager');
  const blind = ['p3']; // p1 picked the Seer on a phone, p2 was typed as a villager
  assert.equal(pointOut(players, blind, 'p1', 'seer', 1), players);
  assert.equal(pointOut(players, blind, 'p2', 'witch', 1), players);
  assert.equal(pointOut(players, blind, 'p1', 'witch', 1), players);
  assert.equal(pointOut(players, blind, 'p3', 'seer', 1), players, 'the only Seer card is already at p1');
  assert.deepEqual(ids(pointOut(players, blind, 'p3', 'witch', 1)), ['seer', 'villager', 'witch']);
});

test('the suggested deck makes room for cards already at a seat, giving up villagers first', () => {
  const suggested: RoleId[] = ['werewolf', 'seer', 'villager', 'villager', 'witch'];
  assert.deepEqual(roleCounts(fitDeck(suggested, [])), roleCounts(suggested));
  const fitted = fitDeck(suggested, ['hunter', 'seer']);
  assert.deepEqual(roleCounts(fitted), [['werewolf', 1], ['seer', 1], ['witch', 1], ['hunter', 1], ['villager', 1]]);
  // Every seat typed by hand: the deck is exactly what was typed.
  const typed: RoleId[] = ['elder', 'witch', 'werewolf', 'villager', 'villager'];
  assert.deepEqual(roleCounts(fitDeck(suggested, typed)), roleCounts(typed));
});

test('the start button says how the deck misses the table', () => {
  const deck: RoleId[] = ['werewolf', 'seer', 'villager', 'villager'];
  assert.equal(deckProblem('vi', deck, [], 4), null);
  assert.equal(deckProblem('vi', deck, [], 6), 'Thiếu 2 lá');
  assert.equal(deckProblem('vi', deck, [], 3), 'Thừa 1 lá');
  assert.equal(deckProblem('en', deck, [], 6), '2 cards short');
  assert.equal(deckProblem('vi', ['seer', 'villager'], [], 2), 'Chưa có lá Sói');
});

test('a reload keeps the seats already pointed out and which seats are still open', () => {
  const stored = { seats: [], players: table('villager', 'werewolf'), blind: ['p1', 'p2'], deck: ['werewolf', 'villager'] };
  const raw = new Map([[GM_GAME_KEY('GM-1'), JSON.stringify(stored)]]);
  Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => raw.get(k) ?? null } });
  const back = loadStoredGMGame('GM-1')!;
  assert.deepEqual(back.blind, ['p1', 'p2']);
  assert.deepEqual(back.deck, ['werewolf', 'villager']);
  assert.deepEqual(ids(back.players), ['villager', 'werewolf']);
});

test('two phones claiming a card held once are named at the start button, never who they are', () => {
  const suggested: RoleId[] = ['werewolf', 'werewolf', 'seer', 'villager'];
  const phone = (roleId: RoleId) => ({ roleId, roleSource: 'self_input' });
  const typed = (roleId: RoleId) => ({ roleId, roleSource: 'gm_assigned' });
  const none = { roleId: null, roleSource: 'unassigned' };
  assert.equal(claimClash('vi', suggested, [phone('seer'), phone('seer'), none, none]), '2 người cùng nhận Tiên Tri');
  assert.equal(claimClash('en', suggested, [typed('seer'), phone('seer'), none, none]), '2 players claim Seer');
  // As many claims as cards, one claim of a card the suggestion lacks, and seats the moderator typed: all fine.
  assert.equal(claimClash('vi', suggested, [phone('werewolf'), phone('werewolf'), phone('witch'), none]), null);
  assert.equal(claimClash('vi', suggested, [typed('seer'), typed('seer'), none, none]), null);
});

test('a night target that turns out to be the role itself is dropped', () => {
  const actions = { witchPoisonTargetId: 'p2', witchHealTargetId: 'p2', hunterTargetId: 'p3', seerTargetId: 'p3', guardTargetId: 'p2' };
  assert.deepEqual(withoutSelfTarget(actions, 'witch', 'p2'), { ...actions, witchPoisonTargetId: null }, 'she may still heal herself');
  assert.equal(withoutSelfTarget(actions, 'hunter', 'p3').hunterTargetId, null);
  assert.equal(withoutSelfTarget(actions, 'seer', 'p3').seerTargetId, null);
  assert.equal(withoutSelfTarget(actions, 'bodyguard', 'p2'), actions, 'the Bodyguard may guard themself');
  assert.equal(withoutSelfTarget(actions, 'witch', 'p1'), actions);
});

test('the deck a match started with comes back at the same head count, and only a usable one', () => {
  const raw = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => raw.get(k) ?? null, setItem: (k: string, v: string) => void raw.set(k, v) } });
  assert.equal(savedDeck(3), null);
  rememberDeck(['werewolf', 'witch', 'villager']);
  rememberDeck(['werewolf', 'seer', 'villager', 'villager']);
  assert.deepEqual(savedDeck(3), ['werewolf', 'witch', 'villager']);
  assert.deepEqual(savedDeck(4), ['werewolf', 'seer', 'villager', 'villager']);
  assert.equal(savedDeck(5), null);
  for (const broken of ['{', 'null', '7', '{"3":"werewolf"}', '{"3":["werewolf","bard","villager"]}', '{"3":["werewolf","villager"]}', '{"3":["seer","villager","villager"]}']) {
    raw.set('masoi_gm_decks', broken);
    assert.equal(savedDeck(3), null, broken);
  }
  rememberDeck(['werewolf', 'villager', 'villager']); // writes over the broken entry
  assert.deepEqual(savedDeck(3), ['werewolf', 'villager', 'villager']);
});

test('an edited deck short of a card two people named says so', () => {
  const deck: RoleId[] = ['werewolf', 'seer', 'villager', 'villager'];
  assert.equal(deckProblem('vi', deck, ['seer', 'seer'], 4), '2 người nhận Tiên Tri, chỉ có 1 lá');
  assert.equal(deckProblem('en', deck, ['witch', 'witch'], 4), '2 players claim Witch, no card');
  assert.equal(deckProblem('vi', deck, ['witch'], 4), 'Thiếu lá Phù Thủy');
});
