// What a wolf bot says in the pack channel about today's ballot is a promise: it votes it, or takes it back there.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { packBiteWish, scriptedPackDayReply, scriptedPackOpener, scriptedPackVoted, scriptedWolfReply } from '../game/chatChannels.ts';
import { apartLine, keepsApart, packBallot, packDayWish, packHeld, packSwitchLine, packVoteWish, takeBackLine, ABSTAIN, plainName } from '../game/botAi.ts';
import { inVoice, toSelf } from '../game/botVoice.ts';
import { PERSONAS } from '../game/botPersona.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { applyBotAiVote, packPick, packSay, packWishToday, packWordOf } from './onlineMatchEngine.ts';
import { startPast } from './testGate.ts';

const table = ['Minh Khôi', 'Thảo Vy', 'Gia Bảo', 'Tuấn Kiệt'].map((name, i) => ({ id: `p${i + 1}`, name, isAlive: true }));
const read = (text: string, night = false, promise = true) => packDayWish([{ text, night }], table, promise);
const none = { target: null, spare: [] };

test('what a pack line says about today: tomorrow, yesterday, bites and questions are not today\'s ballot', () => {
  assert.equal(read('ok t vote Vy theo mày').target, 'p2');
  assert.deepEqual(read('mai vote Vy nha, đừng vote Kiệt'), none, 'said by day, "mai" is tomorrow');
  assert.equal(read('Hôm nay vote Vy cho gọn, Kiệt để mai tính.').target, 'p2');
  // lines from a real match: manners and narration are no promise
  assert.deepEqual(read('đừng gắt ông Kiệt quá, nghe kỳ'), none);
  assert.deepEqual(read('cắn Kiệt đi, Vy nó hay dẫn vote', true), none);
  assert.deepEqual(read('đừng bênh Vy lộ quá, t vote Kiệt'), { target: 'p4', spare: [] });
  assert.equal(read('mai vote Vy nha', true).target, 'p2', 'said at night, it is for this morning');
  assert.deepEqual(read('cắn Vy đi', true), none);
  assert.deepEqual(read('xử Vy đi', true), none);
  assert.deepEqual(read('hôm qua t vote Vy'), none);
  assert.deepEqual(read('mày vote Vy không?'), none);
  assert.deepEqual(read('t không vote Vy đâu'), { target: null, spare: ['p2'] });
  assert.equal(read('sao không vote Vy đi').target, 'p2');
  assert.equal(read('thôi t bỏ phiếu trắng').target, '__CAMPFIRE_ABSTAIN__');
  assert.deepEqual(read(apartLine('Thảo Vy').vi), { target: null, spare: ['p2'] });
  assert.deepEqual(read(apartLine('Thảo Vy').en), { target: null, spare: ['p2'] });
  assert.equal(read(takeBackLine('Gia Bảo').vi).target, 'p3');
  assert.equal(packDayWish([{ text: 'vote Vy', night: false }, { text: 'thôi vote Kiệt', night: false }], table, true).target, 'p4', 'the latest word wins');
});

test('asking who did is no order, by day or by night', () => {
  for (const line of ['ai vote Kiệt vậy', 'ai cắn Vy thế', 'ai vừa vote Vy', 'ai vote Vy z', 'who voted Kiệt', 'who bit Vy']) {
    assert.deepEqual(packVoteWish([line], table), none, line);
    assert.deepEqual(packBiteWish([line], table.map((p) => ({ ...p, roleId: 'villager' })) as never), none, line);
  }
  for (const line of ['ai cũng vote Kiệt đi', 'ai vote Kiệt đi', 'ai cũng phải vote Kiệt', 'sao không vote Kiệt']) assert.equal(packVoteWish([line], table).target, 'p4', line);
});

test('English "not" turns a ballot or a bite around, "why not" does not', () => {
  for (const line of ["let's not vote Vy", "we shouldn't vote Vy", 'no vote on Vy', "let's not lynch Vy"]) assert.deepEqual(read(line), { target: null, spare: ['p2'] }, line);
  assert.equal(read('why not vote Vy').target, 'p2');
  const village = table.map((p) => ({ ...p, roleId: 'villager' })) as never;
  for (const line of ["let's not bite Vy", "we shouldn't bite Vy"]) assert.deepEqual(packBiteWish([line], village), { target: null, spare: ['p2'] }, line);
  assert.equal(packBiteWish(['why not bite Vy'], village).target, 'p2');
});

test('"don\'t let the village hang X" spares X; "the village is hanging X" only reports', () => {
  for (const line of ['đừng để làng treo Vy', 'đừng để tụi nó vote Vy']) assert.deepEqual(read(line), { target: null, spare: ['p2'] }, line);
  for (const line of ['làng đang treo Vy kìa', 'tụi nó đang dồn Vy kìa', 'họ vừa vote Vy']) assert.deepEqual(read(line), none, line);
  assert.equal(read('làng đang treo Vy kìa, t vote Kiệt').target, 'p4');
});

test('the person\'s later order takes back what of a bot\'s word says otherwise, and nothing else', () => {
  const held = (...lines: Array<[boolean, string, boolean?]>) => packHeld(lines.map(([mine, text, night]) => ({ mine, text, night: Boolean(night) })), table);
  const vy = [true, 'ok t vote Vy'] as [boolean, string];
  for (const order of ['vote Kiệt đi', 'đừng vote Vy nữa', 'tha Vy đi']) assert.deepEqual(held(vy, [false, order]), none, order);
  for (const other of ['tha Kiệt đi', 'vote Vy đi', 'mai vote Kiệt nha', 'ai vote Kiệt vậy']) assert.equal(held(vy, [false, other]).target, 'p2', other);
  assert.equal(held(vy, [false, 'chốt Kiệt đi', true]).target, 'p2', 'the night bite is no order about the ballot');
  assert.equal(held(vy, [false, 'vote Kiệt đi'], [true, 'ừ t vote Kiệt']).target, 'p4');
  assert.equal(held(vy, [false, 'vote Kiệt đi'], [true, 'thôi t vẫn vote Vy']).target, 'p2', 'said after the order, its own word wins');
});

test('every scripted pack line is read the way it was drawn', () => {
  for (const spare of [false, true])
    for (const agree of [false, true])
      for (let i = 0; i < 8; i++) {
        const line = scriptedPackDayReply({ name: 'Thảo Vy', spare, agree }, undefined, () => i / 8);
        for (const text of [line.vi, line.en]) {
          const want = spare ? (agree ? { target: null, spare: ['p2'] } : none) : agree ? { target: 'p2', spare: [] } : { target: null, spare: ['p2'] };
          assert.deepEqual(read(text), want, text);
        }
      }
  for (let i = 0; i < 8; i++)
    for (const line of [scriptedPackOpener(undefined, () => i / 8)])
      for (const text of [line.vi, line.en]) assert.deepEqual(read(text), none, text);
  // said once the ballot is in: exactly where it is, so nobody is told anything else
  for (const [line, want] of [[scriptedPackVoted('Thảo Vy'), { target: 'p2', spare: [] }], [takeBackLine('Thảo Vy'), { target: 'p2', spare: [] }], [packSwitchLine('Thảo Vy'), { target: 'p2', spare: [] }]] as const)
    assert.deepEqual(read(line.vi), want, line.vi);
  for (const line of [scriptedPackVoted(null), takeBackLine(null), packSwitchLine(null)]) assert.equal(read(line.vi).target, ABSTAIN, line.vi);
});

test('every scripted answer in the pack\'s channel about a bite binds what it says and no more', () => {
  const players = table.map((p) => ({ ...p, roleId: 'villager' as const })) as never;
  const bite = (text: string) => packBiteWish([text], players);
  for (let i = 0; i < 12; i++) {
    const rng = () => i / 12;
    const yes = scriptedWolfReply('cắn Vy đi', players, null, rng);
    for (const text of [yes.vi, yes.en]) assert.equal(bite(text).target, 'p2', text);
    const no = scriptedWolfReply('đừng cắn Vy', players, null, rng);
    for (const text of [no.vi, no.en]) assert.deepEqual([bite(text).target, bite(text).spare], [null, ['p2']], text);
    const open = scriptedWolfReply('sao giờ', players, null, rng);
    for (const text of [open.vi, open.en]) assert.equal(bite(text).target, null, text);
  }
});

test('a canned line of the pack, typed in any mouth, still binds what it said', () => {
  const players = table.map((p) => ({ ...p, roleId: 'villager' as const })) as never;
  const lines: string[] = [takeBackLine('Thảo Vy').vi, takeBackLine(null).vi, packSwitchLine('Thảo Vy').vi, packSwitchLine(null).vi, scriptedPackVoted('Thảo Vy').vi, scriptedPackVoted(null).vi, apartLine('Thảo Vy').vi];
  for (let i = 0; i < 8; i++) {
    const rng = () => i / 8;
    lines.push(scriptedPackOpener(undefined, rng).vi);
    for (const spare of [false, true]) for (const agree of [false, true]) lines.push(scriptedPackDayReply({ name: 'Thảo Vy', spare, agree }, undefined, rng).vi);
    for (const said of ['cắn Vy đi', 'đừng cắn Vy', 'sao giờ']) lines.push(scriptedWolfReply(said, players, null, rng).vi);
  }
  const meant = (text: string) => JSON.stringify([read(text), packBiteWish([text], players)]);
  const mouths = new Set<string>();
  for (const name of Object.keys(PERSONAS)) {
    mouths.add(PERSONAS[name].xung);
    for (const line of lines) assert.equal(meant(inVoice(line, name)), meant(line), `${name}: ${inVoice(line, name)}`);
  }
  for (const xung of ['mình', 'em', 'tui', 'tớ']) assert.ok(mouths.has(xung), xung);
  assert.equal(inVoice('t vote Thảo Vy r', 'Minh Khôi'), 'Mình vote Thảo Vy rồi.');
});

test('the fallback word of a move is said in each mouth\'s own way and still binds it', () => {
  for (const xung of new Set(Object.values(PERSONAS).map((p) => p.xung))) {
    const line = toSelf('t đổi qua vote Thảo Vy nha', xung);
    assert.equal(read(line).target, 'p2', line);
  }
});

test('the ballot: own word first, the person\'s wish only for a bot that has given none', () => {
  const living = ['p1', 'p2', 'p3', 'p4', 'me'];
  const cands = ['p1', 'p2', 'p3', 'p4'];
  for (let i = 0; i < 100; i++) {
    const own = { target: 'p3', spare: [] };
    assert.equal(packBallot(`b${i}`, 1, 'p1', { target: 'p2', spare: [] }, cands, [], own, living), 'p3');
    assert.notEqual(packBallot(`b${i}`, 1, 'p1', { target: 'p2', spare: [] }, cands, [], { target: null, spare: ['p2'] }, living), 'p2');
    assert.notEqual(packBallot(`b${i}`, 1, 'p1', none, cands, [], { target: null, spare: ['p1'] }, living), 'p1');
  }
  assert.equal(packBallot('b', 1, 'p1', none, cands, [], { target: 'p9', spare: [] }, living), 'p1', 'the promised one is gone');
});

test('a third wolf on one name mostly stands apart, never the first two', () => {
  let third = 0;
  for (let i = 0; i < 200; i++) {
    assert.ok(!keepsApart(`b${i}`, 2, 'p1', 0) && !keepsApart(`b${i}`, 2, 'p1', 1));
    if (keepsApart(`b${i}`, 2, 'p1', 2)) third++;
  }
  assert.ok(third > 110 && third < 170, String(third));
});

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
};
/** u_w human wolf; bots: bw wolf, bs seer, bv and bv2 villagers. The vote is open, nothing cast. */
function setup() {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  mgr.botAi = createOnlineBotAi({ ai: { invalidate() {}, noteFallback() {}, peek: () => false, warm: async () => {}, decide: async () => null } as never, rooms: mgr, onChange() {} });
  const code = 'PACKWORD';
  mgr.createOrJoinRoom(code, { id: 'u_w', name: 'Wendy', avatar: '🐺', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom(code, { id: 'u_v', name: 'Vera', avatar: '🙂', elo: 1500 });
  mgr.fillBots(code, 'u_w');
  const [bw, bs, bv, bv2] = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
  assert.ok(startPast(mgr, code, 'u_w', { now: Date.now() - 60_000, customRoles: { u_w: 'werewolf', u_v: 'villager', [bw]: 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager' } }).ok);
  const m = () => mgr.getMatchState(code)!;
  m().phase = 'day_voting';
  m().dayStartedAt = Date.now() - 1000;
  m().phaseEndsAt = Date.now() + 600_000;
  m().botPackOpened = m().round;
  m().dayVotes = [];
  m().botVotePlan = [{ botId: bw, askAt: Date.now() + 1000, at: Date.now() + 1000 }];
  const chat = () => mgr.getRoom(code)!.chatMessages;
  let n = 0;
  const botSays = (id: string, text: string) =>
    mgr.withLive(code, (room, _m, bridge) => {
      bridge.appendChat({ id: `w${++n}`, senderId: id, senderName: id, text, timestamp: Date.now(), isWolf: true, isSystem: false, isGhost: false });
      return room !== null;
    });
  const name = (id: string) => m().players.find((p) => p.id === id)!.name.replace(/\s*\(Bot\)$/i, '');
  const say = (sender: string, text: string) => mgr.postChat(code, { id: `p${++n}`, senderId: sender, senderName: sender, text, timestamp: Date.now(), isWolf: true });
  return { mgr, code, m, chat, botSays, say, name, bw, bs, bv, bv2 };
}

test('Online: a bot wolf votes what it said, and takes it back once when it cannot', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    for (const target of ['bv', 'bv2', 'bs'] as const) {
      const t = setup();
      t.botSays(t.bw, `ok t vote ${t.name(t[target])} theo mày`);
      t.mgr.tickRoom(t.code, Date.now() + 2000);
      await flush();
      assert.equal(t.m().dayVotes.find((v) => v.voterId === t.bw)?.targetId, t[target], target);
      assert.equal(t.chat().filter((c) => c.id.startsWith('bot_wolf_back_')).length, 0);
    }
    const t = setup();
    t.botSays(t.bw, `ok t vote ${t.name(t.bv)} theo mày`);
    t.m().players.find((p) => p.id === t.bv)!.isAlive = false;
    t.mgr.tickRoom(t.code, Date.now() + 2000);
    await flush();
    const got = t.m().dayVotes.find((v) => v.voterId === t.bw)!.targetId!;
    assert.notEqual(got, t.bv);
    const back = t.chat().filter((c) => c.id.startsWith('bot_wolf_back_'));
    assert.equal(back.length, 1);
    assert.ok(back[0].isWolf);
    assert.equal(packWordOf(t.m(), t.chat(), t.bw).target, got, 'the new line is its word');
    assert.equal(t.mgr.getSanitizedRoomForUser(t.code, 'u_v')!.chatMessages.some((c) => c.isWolf), false);
    const other = [t.bs, t.bv2].find((x) => x !== got)!;
    for (const [n, to] of [[2, other], [3, got]] as const) {
      t.mgr.withLive(t.code, (_r, m, bridge) => applyBotAiVote(m, bridge, { matchId: m.matchId, round: m.round }, t.bw, to));
      assert.equal(t.chat().filter((c) => c.id.startsWith('bot_wolf_back_')).length, n);
    }
  } finally {
    mock.timers.reset();
  }
});

test('Online: an order after the promise frees the bot; a ballot that leaves its word for a third name is said', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let moved = 0, told = 0;
    for (let round = 1; round <= 24; round++) {
      const t = setup();
      t.m().round = round;
      t.botSays(t.bw, `ok t vote ${t.name(t.bv)} theo mày`);
      mock.timers.tick(1);
      t.say('u_w', `vote ${t.name(t.bv2)} đi`);
      t.botSays(t.bw, 'ok theo');
      t.mgr.tickRoom(t.code, Date.now() + 2000);
      await flush();
      const got = t.m().dayVotes.find((v) => v.voterId === t.bw)!.targetId!;
      if (got === t.bv2) moved++;
      const back = t.chat().filter((c) => c.id.startsWith('bot_wolf_back_'));
      // the old word or the order: nothing to tell; anything else is said aloud
      assert.equal(back.length, got === t.bv || got === t.bv2 ? 0 : 1, `round ${round}: ${got}`);
      told += back.length;
    }
    assert.ok(moved >= 12 && moved < 24, `${moved}/24`);
    assert.ok(told >= 0);
  } finally {
    mock.timers.reset();
  }
});

test('Online: a nameless "ok" to an order is not posted as such: the bot says whom, or that it will not', () => {
  const t = setup();
  t.say('u_w', `vote ${t.name(t.bv2)} đi`);
  const kept = () => ({ vi: 'giữ', en: 'kept' });
  for (let round = 1; round <= 24; round++) {
    t.m().round = round;
    const out = packSay(t.m(), t.chat(), t.bw, { vi: 'ok theo mày', en: 'ok' }, kept);
    assert.ok(out.vi.includes(t.name(t.bv2)), out.vi);
    assert.equal(packSay(t.m(), t.chat(), t.bw, { vi: 'không theo đâu', en: 'no' }, kept).vi, 'không theo đâu');
  }
});

test('Online: a line for the pack never promises against the cast ballot, nor makes a third on one name', () => {
  const t = setup();
  const kept = () => ({ vi: 'giữ', en: 'kept' });
  // a ready line comes out as its speaker types
  const own = (vi: string) => inVoice(vi, plainName(t.name(t.bw)));
  const line = { vi: `ok t vote ${t.name(t.bv)}`, en: 'x' };
  assert.deepEqual(packSay(t.m(), t.chat(), t.bw, line, kept), line);
  t.m().dayVotes = [{ voterId: t.bw, targetId: t.bs }];
  assert.equal(packSay(t.m(), t.chat(), t.bw, line, kept).vi, own('giữ'));
  t.m().dayVotes = [];
  // two packmates already stand on the name (one more wolf for the test)
  t.m().players.find((p) => p.id === t.bv2)!.roleId = 'werewolf';
  t.botSays('u_w', line.vi);
  t.botSays(t.bv2, line.vi);
  let apart = 0;
  for (let round = 1; round <= 40; round++) {
    t.m().round = round;
    const out = packSay(t.m(), t.chat(), t.bw, line, kept);
    if (out.vi !== line.vi) {
      apart++;
      const want = apartLine(t.name(t.bv));
      assert.deepEqual(out, { ...want, vi: own(want.vi) });
    }
  }
  assert.ok(apart > 15, String(apart));
});

test('Online: nothing said in the pack channel moves a villager\'s ballot, with the roles swapped or not', () => {
  const t = setup();
  t.botSays('u_w', `vote ${t.name(t.bs)} đi mấy ông`);
  t.botSays(t.bw, `ok t vote ${t.name(t.bs)}`);
  t.botSays(t.bv, `ok t vote ${t.name(t.bs)}`);
  const swap = () => {
    for (const id of [t.bw, t.bv]) {
      const p = t.m().players.find((x) => x.id === id)!;
      p.roleId = p.roleId === 'werewolf' ? 'villager' : 'werewolf';
    }
  };
  const ballot = (id: string) => packPick(t.m(), t.m().players.find((p) => p.id === id)!, t.bv2, packWishToday(t.m(), t.chat()), t.chat());
  assert.equal(ballot(t.bw), t.bs);
  assert.equal(ballot(t.bv), t.bv2, 'a villager keeps its own pick whatever is written there');
  swap();
  assert.equal(ballot(t.bv), t.bs);
  assert.equal(ballot(t.bw), t.bv2);
});
