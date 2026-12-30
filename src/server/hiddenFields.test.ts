// What a living villager can read or count while the others act at night.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage, type RealtimeParticipant, type RealtimeRoomState } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { createApiRouter } from './apiRouter.ts';
import { MemoryStateStore } from './stateStore.ts';
import type { OnlinePlayerMatchView } from './onlineMatchEngine.ts';
import type { AutoGMNightStep } from '../game/autoGM.ts';
import { GMRoomManager, type GMRoomPlayerView } from './gmRooms.ts';
import type { Player, VoteRecord } from '../types/game.ts';
import { startPast } from './testGate.ts';
import { addThought } from '../game/botMind.ts';

// Every field of everything a client is sent, classified. A new one fails `npm run lint` here until somebody
// decides whether the whole table may read it (true) or nobody may (false), and `npm test` once it is sent.
const ROOM = {
  code: true, hostId: true, villageSize: true, timerConfig: true, status: true, participants: true, chatMessages: true,
  votes: true, matchRoles: true, rolePool: true, mapBiome: true, isPrivate: true, version: true, lastHostChange: true,
  hostLastActiveAt: false, createdAt: true, updatedAt: true,
  // Only in the lobby after a match: see afterMatch.test.ts.
  reviewing: false,
} satisfies Record<keyof RealtimeRoomState, boolean>;
const PARTICIPANT = {
  id: true, name: true, avatar: true, isHost: true, isBot: true, elo: true, joinedAt: true, connected: true,
  disconnectedAt: true, httpSeenAt: false, askedName: false, lang: true, hat: true, cloakColor: true,
} satisfies Record<keyof RealtimeParticipant, boolean>;
const CHAT = {
  id: true, senderId: true, senderName: true, text: true, textEn: false, timestamp: true, isGhost: true, isWolf: true, isSystem: true,
  isNotice: true,
  past: false,
} satisfies Record<keyof RealtimeChatMessage, boolean>;
const VIEW = {
  matchId: true, phase: true, round: true, serverNow: true, phaseEndsAt: true, phaseStartedAt: true, mayorId: true, elderSealActive: true,
  wolfPupFrenzy: true, roleDeck: true, players: true, currentNightStep: true, nightScheduleSummary: true,
  nightStepIndex: true, isMyNightTurn: true, hasConfirmedNightStep: true, myNightSelection: true, wolfPackPicks: true,
  dyingWolfVictimIds: true, mySeerInspection: true, votes: true, dayReadyUserIds: true, dayReadyRequiredCount: true,
  dayVotedHumanCount: true, announcement: true, deathCinematic: true, ghostNightState: true, gameResult: true,
  // Every secret of the match: nobody may have it before game_over (the last test here sends it then).
  story: false,
  // What the bots really think (botMind.ts): same rule as the story.
  thoughts: false,
  // Only a freshly turned Wolf gets the key (see packDay.test): for a villager it must not exist.
  packLocked: false,
  // Only while a gate waits (counts, and after a lynch who is still reading): see gates.test.ts.
  gate: false,
  // Only the seat that looked gets the key (see standIn.test).
  mySeerLog: false,
  // Only a viewer the table stopped waiting for, their own mark: see gates.test.ts.
  idle: false,
  // Only a dead viewer, their own board: see gates.test.ts.
  myDeathNews: false,
  // Only once somebody is out, as told by day: see standIn.test.ts.
  outs: false,
} satisfies Record<keyof OnlinePlayerMatchView, boolean>;
const PLAYER = {
  id: true, name: true, avatar: true, roleId: true, isAlive: true, lynched: true, isHost: true, isBot: true,
  isSpeaking: true, isMuted: true, hasUsedHeal: true, hasUsedPoison: true, hasUsedPower: true, hunterMarkId: true,
  loverId: true, protectedLastNight: true, elderLives: true, targetPlayerId: true, targetRoleId: true, hat: true,
  cloakColor: true, isMayor: true,
  // The Game Master table's own note: no Online view has it.
  fellWith: false,
} satisfies Record<keyof Player, boolean>;
const BALLOT = { voterId: true, targetId: true, auto: true } satisfies Record<keyof VoteRecord, boolean>;
const STEP = {
  key: true, roleId: true, stepIndex: true, totalSteps: true, title: true, gmNarration: true, playerInstruction: true,
  humanDurationSec: true, botDurationSec: true, hasLivingActor: true, isHumanTurn: true,
} satisfies Record<keyof AutoGMNightStep, boolean>;

// A Game Master room's phone: its own card, and the deck as counts once the match runs.
const GM_PHONE = {
  code: true, matchId: true, deckMode: true, status: true, round: true, phase: true, result: true, totalPlayers: true,
  claimedCount: true, roleDeck: true, canSelfInputRole: true, mySeat: true, openSeats: true, updatedAt: true,
  // The finished match's story, every secret in it: only with a result (storyLeak.test.ts sends it then).
  tale: false,
} satisfies Record<keyof GMRoomPlayerView, boolean>;
const GM_PHONE_SEAT = {
  id: true, seatNumber: true, name: true, avatar: true, roleId: true, roleSource: true, isAlive: true,
  // Only on a dead seat's own phone, and only what the moderator read out (gmRooms.test).
  fellWith: true,
} satisfies Record<keyof NonNullable<GMRoomPlayerView['mySeat']>, boolean>;

const allowed = (fields: Record<string, boolean>) => Object.keys(fields).filter((k) => fields[k]).sort();
const onlyAllowed = (sent: object, fields: Record<string, boolean>, what: string) =>
  assert.deepEqual(Object.keys(sent).filter((k) => !fields[k]), [], `${what} sends fields nobody cleared`);
const user = (id: string) => ({ id, name: id, avatar: '🙂', elo: 1000 });
const T0 = 1_800_000_000_000;

/** h (host, wolf), w2 (wolf), v (villager), x (dead villager); one bot wolf and one dead bot; night 1. */
function nightTable() {
  const mgr = new RealtimeRoomManager();
  for (const id of ['h', 'w2', 'v', 'x']) mgr.createOrJoinRoom('NIGHT', user(id), { villageSize: 6, lang: 'en', avatarConfig: { hat: 'crown', cloakColor: 1 } });
  mgr.fillBots('NIGHT', 'h');
  const [wolfBot, deadBot] = mgr.getRoom('NIGHT')!.participants.filter((p) => p.isBot).map((p) => p.id);
  const roles = Object.fromEntries(mgr.getRoom('NIGHT')!.participants.map((p) => [p.id, p.id === 'h' || p.id === 'w2' || p.id === wolfBot ? 'werewolf' : 'villager'] as const));
  assert.ok(startPast(mgr, 'NIGHT', 'h', { now: T0, customRoles: roles }).ok);
  for (const p of mgr.getMatchState('NIGHT')!.players) if (p.id === 'x' || p.id === deadBot) p.isAlive = false;
  const post = (senderId: string, extra: Partial<RealtimeChatMessage>, at = Date.now()) =>
    assert.ok(mgr.postChat('NIGHT', { id: `m_${senderId}_${at}`, senderId, senderName: senderId, text: 'x', timestamp: at, ...extra }).ok);
  assert.ok(mgr.postChat('NIGHT', { id: 'sys', senderId: 'gm', senderName: 'GM', text: 'Đêm', textEn: 'Night', timestamp: T0, isSystem: true }).ok);
  return { mgr, post };
}

test('a sleeping villager is sent only cleared fields', () => {
  const { mgr } = nightTable();
  mgr.markActive('NIGHT', 'h');
  mgr.touchHttp('NIGHT', 'w2', Date.now(), true);
  const raw = mgr.exportSnapshot('NIGHT')!.room;
  assert.ok(raw.hostLastActiveAt && raw.participants.some((p) => p.httpSeenAt), 'the server does keep both times');

  const room = mgr.getSanitizedRoomForUser('NIGHT', 'v')!;
  onlyAllowed(room, ROOM, 'room:state');
  for (const p of room.participants) onlyAllowed(p, PARTICIPANT, 'a participant');
  assert.ok(room.chatMessages.length > 0);
  for (const m of room.chatMessages) onlyAllowed(m, CHAT, 'a chat line');

  const view = mgr.getMatchViewForUser('NIGHT', 'v', T0)!;
  assert.deepEqual(Object.keys(view).sort(), allowed(VIEW));
  for (const p of view.players) assert.deepEqual(Object.keys(p).sort(), allowed(PLAYER));
  onlyAllowed(view.currentNightStep!, STEP, 'the night step');
  onlyAllowed({ voterId: '', targetId: '', auto: true } satisfies Required<VoteRecord>, BALLOT, 'a ballot');
  for (const v of view.votes) onlyAllowed(v, BALLOT, 'a ballot');
});

test('wolf and ghost lines move nothing a villager can count, and still reach their readers over HTTP', async () => {
  const { mgr, post } = nightTable();
  // Bots answer a human's pack line (scripted, after a moment): those answers must not count either.
  mgr.botAi = createOnlineBotAi({
    ai: { invalidate() {}, noteFallback() {}, peek: () => false, warm: () => Promise.resolve(), decide: async () => null } as never,
    rooms: mgr,
    onChange() {},
  });
  const seen = () => {
    const r = mgr.getSanitizedRoomForUser('NIGHT', 'v')!;
    return [r.version, r.updatedAt];
  };
  const before = seen();
  const router = createApiRouter({ store: new MemoryStateStore(), isNetlify: false, persistRooms: false, roomManager: mgr, disableRateLimits: true });
  const poll = async (userId: string) => {
    const res = await router.handleRequest(
      new Request(`http://x/api/rooms/NIGHT/state?userId=${userId}&sinceVersion=${before[0]}&since=${before[1]}`, {
        headers: { 'x-room-player-secret': mgr.getOrIssuePlayerSecret('NIGHT', userId) },
      }),
      { now: T0 + 1000 }
    );
    return (await res.json()) as { unchanged?: boolean; room?: RealtimeRoomState };
  };
  post('h', { isWolf: true, text: 'ai đây?' }, before[1]! + 1); // two people in the pack: a bot answers at once only when asked
  post('x', { isGhost: true }, before[1]! + 2);
  await new Promise((r) => setTimeout(r, 3200)); // bot lines land 1.2-3 s after the human one
  assert.deepEqual(seen(), before);
  assert.equal((await poll('v')).unchanged, true);
  const wolf = await poll('w2');
  assert.ok(wolf.room?.chatMessages.some((m) => m.isWolf && m.senderId === 'h'), 'the pack missed its line');
  const ghost = await poll('x');
  assert.ok(ghost.room?.chatMessages.some((m) => m.isGhost && m.senderId === 'x'), 'the ghost missed its line');
  for (const [channel, lines] of [['pack', wolf.room!.chatMessages], ['ghost', ghost.room!.chatMessages]] as const) {
    assert.ok(lines.some((m) => m.senderId.startsWith('bot_')), `no ${channel} bot answered: the test proves nothing about bots`);
  }
});

test('the story of the match is not sent at all before game_over', () => {
  const { mgr } = nightTable();
  const match = mgr.getMatchState('NIGHT')!;
  assert.ok(match.story, 'the server does record it');
  const keys = (id: string) => Object.keys(mgr.getMatchViewForUser('NIGHT', id, T0)!);
  for (const phase of ['night', 'day_discussion', 'day_voting', 'hunter_revenge'] as const) {
    match.phase = phase;
    for (const id of ['h', 'w2', 'v', 'x']) assert.ok(!keys(id).includes('story'), `${phase}: story sent to ${id}`);
  }
  match.phase = 'game_over';
  assert.ok(keys('v').includes('story'));
});

test('what the bots think is sent to nobody before game_over, the dead included', () => {
  const { mgr } = nightTable();
  const match = mgr.getMatchState('NIGHT')!;
  addThought(match.botMinds!, { playerId: 'x', day: 1, when: 'night', think: 'SECRET-WOLF-PLAN' });
  match.players.find((p) => p.id === 'x')!.isAlive = false;
  const view = (id: string) => mgr.getMatchViewForUser('NIGHT', id, T0)!;
  for (const phase of ['night', 'day_discussion', 'day_voting', 'hunter_revenge'] as const) {
    match.phase = phase;
    for (const id of ['h', 'w2', 'v', 'x']) {
      assert.ok(!('thoughts' in view(id)), `${phase}: thoughts sent to ${id}`);
      for (const sent of [view(id), mgr.getSanitizedRoomForUser('NIGHT', id, T0)]) assert.doesNotMatch(JSON.stringify(sent), /SECRET-WOLF-PLAN|botMinds/);
    }
  }
  match.phase = 'game_over';
  assert.equal(view('v').thoughts?.[0].think, 'SECRET-WOLF-PLAN');
});

test('a Game Master room sends a phone only cleared fields, and no role of another seat', () => {
  const mgr = new GMRoomManager();
  const seats = (['werewolf', 'seer', 'witch', 'villager'] as const).map((roleId, i) => ({ id: `p_${i + 1}`, name: `P${i + 1}`, roleId }));
  mgr.syncFromHost('GM-9001', 'host', { status: 'setup', seats });
  mgr.joinAsPlayer('GM-9001', { id: 'phone', name: 'Phone' });
  mgr.syncFromHost('GM-9001', 'host', { status: 'in_match', seats: seats.map((s, i) => (i ? s : { ...s, name: 'Phone' })) });
  const view = mgr.getPlayerView('GM-9001', 'phone')!;
  onlyAllowed(view, GM_PHONE, 'the GM phone view');
  onlyAllowed(view.mySeat!, GM_PHONE_SEAT, 'the GM phone seat');
  for (const s of view.openSeats) assert.deepEqual(Object.keys(s).sort(), ['id', 'name', 'seatNumber']);
  assert.equal(view.roleDeck?.length, 4);
});
