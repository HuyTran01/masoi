// One head per bot: what it is told, and that only its own words are ever said (botBrain.ts).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildBaseView, buildBotAiPrompt, packFor, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { ROLES } from '../game/roles.ts';
import { drawTips } from '../game/roleTips.ts';
import { personaOf } from '../game/botPersona.ts';
import type { NightActions, Player, RoleId } from '../types/game.ts';
import { nightLog, saidBallot, standInSteps } from '../game/botBrain.ts';
import { askSoloAi, askSoloNight, headsBites, refreshSoloAi, soloAiOn } from '../game/soloAi.ts';
import { resolveNightActions } from '../game/rules.ts';

const NAMES = ['Mười Ớt', 'Bảo Châu', 'Thảo Vy', 'Minh Khôi', 'Quốc Huy', 'Đức Anh'];
const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i < 2 ? 'werewolf' : i === 2 ? 'seer' : 'villager', isAlive: i !== 5, isBot: i > 0 })) as unknown as Player[];

const pack = (): BotAiView => ({
  ...buildBaseView('chat', 'vi', 2, players[1], players, []),
  wolfChannel: true,
  pack: ['p0', 'p1'],
  wolfTalk: [{ from: 'Mười Ớt', text: 'giết ai', by: 'p0' }],
  book: 'Huy hay hỏi dồn, để ý.',
  facts: { phase: 'night', deaths: [{ id: 'p5', round: 1, how: 'night' }], rounds: [{ round: 1, votes: [{ voter: 'p2', target: 'p1' }], lynched: null }], said: [] },
  pinned: [{ by: 'p2', role: 'seer', day: 1, wolves: [], goods: [], replies: [] }],
  left: 25,
});

test('a wolf in its channel is told who it is, what happened and its own notebook, and no line to copy', () => {
  const { user, quick } = buildBotAiPrompt(pack());
  for (const must of ['Bạn cầm: Ma Sói', 'Đồng bọn Sói của bạn: «Mười Ớt»', 'Huy hay hỏi dồn, để ý.', '«Thảo Vy» → «Bảo Châu»', '«Thảo Vy» tự nhận là Tiên Tri', 'Đêm 1 chết: «Đức Anh»', '«Mười Ớt»: "giết ai"', '25 giây'])
    assert.ok(user.includes(must), must);
  for (const line of personaOf('Bảo Châu').mau) assert.ok(!user.includes(`"${line}"`) && !user.includes(`'${line}'`), line);
  assert.doesNotMatch(user, /cảm tính|đừng đòi lý do/i);
  assert.equal(quick, 'low');
  // asked for unseen thinking, the model refuses the turn: it is asked what it has in mind instead
  assert.doesNotMatch(user, /nghĩ thầm|không ai thấy/);
  assert.deepEqual(parseBotAiDecision(pack(), '{"nghi":"x","say":"ừ","book":"y"}'), { kind: 'chat', vi: 'ừ', en: 'ừ', book: 'y' });
});

test('what it says is its own line, nothing when it says nothing, and never what it thought', () => {
  const view = pack();
  const said = parseBotAiDecision(view, '{"think":"Vy là Tiên Tri thật","say":"cắn Vy đi, nó khai rồi","book":"Đã rủ cắn Vy."}');
  assert.deepEqual(said, { kind: 'chat', vi: 'cắn Vy đi, nó khai rồi', en: 'cắn Vy đi, nó khai rồi', book: 'Đã rủ cắn Vy.' });
  assert.deepEqual(parseBotAiDecision(view, '{"think":"chờ nó nói","say":"","book":"x"}'), { kind: 'chat', quiet: true, book: 'x' });
});

test('the night turn is the same head: the Seer is told what it saw, picks and writes its notebook', () => {
  const view: BotAiView = { ...buildBaseView('night', 'vi', 2, players[2], players, []), step: 'seer', seen: [{ id: 'p3', wolf: false, night: 1 }], book: 'Châu im từ đầu.' };
  const { user } = buildBotAiPrompt(view);
  for (const must of ['Bạn cầm: Tiên Tri', 'Đêm 1 bạn soi «Minh Khôi»: không phải Sói', 'Châu im từ đầu.', 'Tới lượt bạn: soi một người']) assert.ok(user.includes(must), must);
  assert.deepEqual(parseBotAiDecision(view, '{"think":"xem Châu","target":"Bảo Châu","book":"Soi Châu."}'), { kind: 'night', step: 'seer', target: 'p1', think: 'xem Châu', book: 'Soi Châu.' });
});

test('a Solo client carries the notebook and the clock, bounded', () => {
  const view = sanitizeBotAiView({ ...pack(), book: 'x'.repeat(2000), left: 9999 })!;
  assert.equal(view.book!.length, 600);
  assert.equal(view.left, 600);
});

test('every role, every turn: a head is told only what its seat may know', () => {
  for (const roleId of Object.keys(ROLES) as RoleId[]) {
    const seats = players.map((p, i) => ({ ...p, roleId: i === 1 ? roleId : i === 3 ? 'werewolf' : 'villager' })) as Player[];
    const wolf = roleId === 'werewolf' || roleId === 'wolf_pup';
    for (const step of ['werewolf', 'seer', 'bodyguard', 'witch', 'hunter'] as const) {
      const view: BotAiView = { ...buildBaseView('night', 'vi', 2, seats[1], seats, []), step, ...(wolf ? { pack: packFor(seats[1], seats) } : {}) };
      const { user } = buildBotAiPrompt(view);
      assert.equal(user.includes('Đồng bọn Sói'), wolf, `${roleId}/${step}`);
      assert.ok(!/bạn soi «|Sổ tay của bạn/.test(user), `${roleId}/${step}`);
    }
  }
});

test('it reads the facts of the role it holds now and the experience drawn for its seat', () => {
  for (const roleId of ['seer', 'werewolf'] as const) {
    const seats = players.map((p, i) => ({ ...p, roleId: i === 1 ? roleId : 'villager' })) as Player[];
    const { user } = buildBotAiPrompt({ ...buildBaseView('night', 'vi', 2, seats[1], seats, []), step: 'seer', seed: 'van-1' });
    const tips = drawTips(roleId, `van-1:${seats[1].id}`, 'vi');
    for (const x of [...tips.rules, ...tips.role, ...tips.table]) assert.ok(user.includes(x), x);
    for (const x of drawTips(roleId === 'seer' ? 'werewolf' : 'seer', `van-1:${seats[1].id}`, 'vi').role) assert.ok(!user.includes(x), x);
    assert.match(user, /vai không có tên ở đây thì ván này không có/);
  }
});

test('it is told what a person at the table would see: its own order of names, men and women, no card turned over', () => {
  const view: BotAiView = { ...buildBaseView('chat', 'vi', 2, players[1], players, []), seed: 'van-1', turn: { why: 'hit', from: 'Mười Ớt', text: 'ném cà chua' }, sealed: 2, acts: ['Mười Ớt ném trứng Thảo Vy'] };
  const { user } = buildBotAiPrompt(view);
  for (const must of ['không lật vai', 'Ai không có tên ở đây thì không rõ nam hay nữ', '«Mười Ớt» vừa ném cà chua vào bạn', 'Từ đêm 2: quản trò đã báo cả làng là Già Làng', 'Cả làng vừa thấy:']) assert.ok(user.includes(must), must);
  assert.doesNotMatch(user, /(Nam|Nữ): [^.]*«Mười Ớt»|Người chơi, không/);
  // each head its own order of the living: the person is not the first name for every one of them
  const firsts = new Set(players.filter((p) => p.isAlive).map((p) => /Còn sống: «([^»]+)»/.exec(buildBotAiPrompt({ ...view, self: { id: p.id, name: p.name, roleId: p.roleId } }).user)![1]));
  assert.ok(firsts.size > 1, [...firsts].join());
});

test('a Witch without her healing potion is shown no bite; an Elder knows the lives it has left', () => {
  const witch = players.map((p, i) => ({ ...p, roleId: i === 1 ? 'witch' : i === 0 ? 'werewolf' : 'villager' })) as Player[];
  const view: BotAiView = { ...buildBaseView('night', 'vi', 2, witch[1], witch, []), step: 'witch', witch: { healLeft: false, poisonLeft: true, victims: [] } };
  assert.match(buildBotAiPrompt(view).user, /không được xem Sói cắn ai/);
  assert.doesNotMatch(buildBotAiPrompt(view).user, /Sói đang cắn:/);
  const night = { wolfTargetId: witch[2].id } as NightActions;
  const used = witch.map((p, i) => (i === 1 ? { ...p, hasUsedHeal: true } : p));
  assert.ok(!nightLog(used, used, night, 2)[used[1].id]?.some((l) => l.includes('Sói cắn')));
  assert.match(nightLog(witch, witch, night, 2)[witch[1].id].join(' '), /bạn thấy Sói cắn/);
  assert.match(buildBotAiPrompt({ ...view, step: undefined, kind: 'chat', turn: { why: 'free' }, lives: 1 }).user, /chỉ còn một mạng/);
});

test('it is told how a claim is weighed and how people chat, and what it told the village itself stands apart', () => {
  const claims = [{ by: players[1].id, role: 'seer' as const, day: 1, wolves: [players[0].id], goods: [], replies: [] }];
  const view: BotAiView = { ...buildBaseView('chat', 'vi', 2, players[1], players, []), turn: { why: 'line', from: 'Mười Ớt', text: 'm vote ai', due: true }, pinned: claims, facts: { phase: 'day_voting', deaths: [], rounds: [], said: [] } as never };
  const { user } = buildBotAiPrompt(view);
  assert.match(user, /Cân lời khai:/);
  assert.match(user, /Bạn đã nói với cả làng \(ngày 1\): tự nhận Tiên Tri, soi «Mười Ớt» ra Sói \(không nói đêm nào\)\./);
  assert.doesNotMatch(user, /«Minh Khôi» tự nhận là/);
  assert.match(user, /Tới lượt bạn bỏ phiếu luôn trong lượt này\./);
  assert.match(user, /một tin ngắn, nhiều nhất chừng 20 chữ, nói trọn một ý/);
  assert.ok(user.indexOf('Cách người ta chat lúc chơi:') > user.indexOf('Chat cả làng') && user.indexOf('Cách người ta chat') < user.indexOf('thật hay dối, nói hay im'));
  assert.doesNotMatch(user, /3 tới 10 chữ|không văn vẻ|Bạn hay xưng/);
  // a ballot turn types nothing, so it is not told how people type
  assert.doesNotMatch(buildBotAiPrompt({ ...view, turn: { why: 'vote' } }).user, /Cách người ta chat/);
});

test('the machine says so when it chose for a seat, and its day ballot never goes against what the seat said', () => {
  const seats = ['An', 'Bình', 'Chi', 'Dũng'].map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: ['bodyguard', 'werewolf', 'seer', 'villager'][i], isAlive: true, isBot: true })) as unknown as Player[];
  const actions = { wolfTargetId: 'p3', guardTargetId: 'p2', seerTargetId: 'p1' } as NightActions;
  const log = nightLog(seats, seats, actions, 2, false, false, new Set(['bodyguard', 'seer', 'werewolf']));
  assert.deepEqual(log.p0, ['Đêm 2: bạn chưa kịp chọn, hệ thống chọn thay: bạn che Chi.']);
  assert.match(log.p1[0], /^Đêm 2: bầy Sói chưa kịp chọn, hệ thống chọn thay: bầy Sói cắn Dũng/);
  assert.deepEqual(log.p2, ['Đêm 2: bạn chưa kịp chọn, hệ thống chọn thay: bạn soi Bình.']);
  assert.deepEqual(nightLog(seats, seats, actions, 2).p0, ['Đêm 2: bạn che Chi.']);

  const answers = new Map([['bodyguard', { kind: 'night', step: 'bodyguard', target: 'p2' }], ['werewolf', { kind: 'night', step: 'werewolf', target: 'p0' }]]) as never;
  assert.deepEqual([...standInSteps(['bodyguard', 'werewolf', 'seer'], actions, answers)], ['werewolf', 'seer']);

  const say = (...texts: string[]) => texts.map((text, i) => ({ id: `m${i}`, senderId: 'p0', senderName: 'An', text, timestamp: 10 + i }));
  assert.equal(saidBallot(say('t vote Bình', 'ừ'), seats, 'p0', 0), 'p1');
  assert.equal(saidBallot(say('t nghi Bình', 'thôi trắng nha'), seats, 'p0', 0), '__CAMPFIRE_ABSTAIN__');
  assert.equal(saidBallot(say('chào mn'), seats, 'p0', 0), '__CAMPFIRE_ABSTAIN__');
  assert.equal(saidBallot(say('vote Bình đi'), seats, 'p0', 100), '__CAMPFIRE_ABSTAIN__', 'yesterday does not count');
});

test('Solo: a failed night call is asked again, three times at most, and not once the night is over', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  let ok = 3;
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes('status')) return new Response(JSON.stringify({ solo: true }));
    return ++calls < ok ? new Response('', { status: 500 }) : new Response(JSON.stringify({ ok: true, decision: { kind: 'night', step: 'seer', target: 'p1' } }));
  }) as typeof fetch;
  try {
    await refreshSoloAi(true);
    assert.equal((await askSoloNight({} as BotAiView, 'seer', () => true))?.target, 'p1');
    assert.equal(calls, 3);
    ok = 99;
    calls = 0;
    assert.equal(await askSoloNight({} as BotAiView, 'seer', () => true), null);
    assert.equal(calls, 3);
    calls = 0;
    await askSoloNight({} as BotAiView, 'seer', () => false);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a person in the pack picks A after the head picked B: A dies, the head stands in only where the person left nothing', () => {
  const seats = ['Tui', 'Bạn Sói', 'A', 'B'].map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i < 2 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const head = { wolfTargetId: 'p3' };
  const bites = headsBites({ wolfTargetId: 'p2', secondWolfTargetId: null }, head, true, false);
  const { updatedPlayers } = resolveNightActions(seats, { ...bites } as NightActions, { roundNumber: 2 });
  assert.deepEqual(updatedPlayers.filter((p) => !p.isAlive).map((p) => p.name), ['A']);
  // a pack with no person in it: its head's answer is the bite
  assert.equal(headsBites({ wolfTargetId: 'p2', secondWolfTargetId: null }, head, false, false).wolfTargetId, 'p3');
});

test('Solo: four failures in a row switch the AI off for a minute; a wrong format does not count; no calls left is off', async () => {
  const realFetch = globalThis.fetch;
  let reply: () => Response = () => new Response('', { status: 502 });
  globalThis.fetch = (async (url: string) => (String(url).includes('status') ? new Response(JSON.stringify({ solo: true })) : reply())) as typeof fetch;
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  try {
    await refreshSoloAi(true);
    const ask = () => askSoloAi({} as BotAiView);
    const json = (o: object) => () => new Response(JSON.stringify(o));
    for (let i = 0; i < 3; i++) await ask();
    reply = json({ ok: false, code: 'AI_UNAVAILABLE' });
    await ask();
    assert.equal(soloAiOn(), true, 'the model answered: nonsense is not the model being gone');
    reply = json({ ok: false, code: 'AI_DOWN' });
    for (let i = 0; i < 4; i++) await ask();
    assert.equal(soloAiOn(), false);
    mock.timers.tick(61_000);
    assert.equal(soloAiOn(), true, 'one call tries it again');
    await ask();
    assert.equal(soloAiOn(), false);
    mock.timers.tick(61_000);
    reply = json({ ok: true, decision: { kind: 'chat' } });
    await ask();
    assert.equal(soloAiOn(), true);
    reply = json({ ok: true, decision: { kind: 'chat' }, left: { idle: 0, all: 0 } });
    await ask();
    assert.equal(soloAiOn(), false);
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
    await refreshSoloAi(true).catch(() => {});
  }
});
