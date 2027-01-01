// Where the two halves meet: what gets written down as a bot's thought, what the bots are told about old matches,
// and who speaks once the roles are out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAfter, pickReactors, runAfterTalk } from './afterMatch.ts';
import { buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiDecision, type BotAiView } from './botAi.ts';
import { emptyMinds, noteSaid, addThought, type BotMinds } from './botMind.ts';
import { PERSONAS } from './botPersona.ts';
import { recordVote, runTableJob, type BotRoom, type LiveTable } from './botRun.ts';
import { newTable, type TableJob } from './botTable.ts';
import { buildSoloView } from './soloAi.ts';
import { fixturePlayers, fixtureStory, ME } from '../../e2e/botFixture.ts';

const players = fixturePlayers(8).map((p) => ({ ...p, isAlive: true }));
const WOLF = 'bot_7'; // Kim Ngân
const VILLAGER = 'bot_1'; // Đức Huy
const names = (id: string) => players.find((p) => p.id === id)!.name;

/** A day table with one bot's job, a model that answers by kind, and the lines it posted. */
function table(answer: (v: BotAiView) => BotAiDecision | null, minds: BotMinds = emptyMinds()) {
  const asked: BotAiView[] = [];
  const posted: string[] = [];
  const state = newTable();
  const live: LiveTable = {
    matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds, table: state,
    seats: players.map((p) => ({ id: p.id, name: p.name, alive: true, bot: Boolean(p.isBot) })),
    votes: [], chat: [],
    view: (kind, botId) => buildSoloView(kind, { lang: 'vi', round: 1, bot: players.find((p) => p.id === botId)!, players, messages: [] }),
    post: (_id, line) => posted.push(line.vi),
    vote: () => true,
  };
  const room: BotRoom = {
    live: (fn) => fn(live),
    keep: (fn) => fn(minds),
    ask: async (v) => (asked.push(v), answer(v)),
    typing: () => {},
    sleep: (ms) => (ms > 10_000 ? new Promise<void>((r) => setTimeout(r, 50)) : Promise.resolve()),
    pace: () => 0,
    now: () => 1000,
    rng: () => 0.5,
    late: () => {},
  };
  const run = async (job: Omit<TableJob, 'at'>) => {
    await runTableJob(room, { at: 0, ...job });
    await new Promise((r) => setTimeout(r, 10)); // a private side nobody waits for
  };
  return { run, asked, posted, minds };
}

test('a Wolf with a made-up head writes down no thought of it', async () => {
  const t = table(() => null);
  t.minds.minds[WOLF] = { day: 1, suspects: [], trusts: [], vote: null, memo: [], hunches: [{ id: VILLAGER, why: 'nhìn hiền quá đâm nghi' }] };
  await t.run({ botId: WOLF, kind: 'think' });
  assert.equal(t.minds.thoughts.length, 0, 'the hunch is its act, not its thought');
  // the ballot is filed for the result screen, with no thought made up for it
  recordVote(t.minds, WOLF, 1, VILLAGER, { secret: true, names });
  assert.deepEqual(t.minds.thoughts.map((x) => [x.when, x.think, x.aboutId]), [['vote', '', VILLAGER]]);
  recordVote(t.minds, WOLF, 1, VILLAGER, { secret: true, think: 'treo Huy cho đỡ vướng', thinkEn: 'get rid of Huy', names });
  assert.deepEqual([t.minds.thoughts[1].think, t.minds.thoughts[1].thinkEn], ['treo Huy cho đỡ vướng', 'get rid of Huy']);
  // a bare hunch is not read back for anybody: it rests on nothing and sounds alike in every head
  const v = table(() => null);
  v.minds.minds[VILLAGER] = { day: 1, suspects: [], trusts: [], vote: null, memo: [], hunches: [{ id: WOLF, why: 'cười lạ' }] };
  await v.run({ botId: VILLAGER, kind: 'think' });
  assert.equal(v.minds.thoughts.length, 0);
});

test("a Wolf's line gets its private side asked apart, about whom it names", async () => {
  const t = table((v) =>
    v.kind === 'think' && v.aside ? { kind: 'think', head: { think: 'Cyan mà im là t dí tiếp', thinkEn: 'if Cyan stays quiet I keep pushing' } } : v.kind === 'chat' ? { kind: 'chat', vi: 'tiếc ghê, ai nói gì đi', en: 'what a shame, somebody talk' } : null
  );
  await t.run({ botId: WOLF, kind: 'talk', why: { t: 'chat' } });
  assert.equal(t.posted.length, 1);
  const [entry] = t.minds.thoughts;
  assert.equal(entry.think, 'Cyan mà im là t dí tiếp');
  assert.equal(entry.aboutId, ME, 'the person at the table comes first');
  assert.equal(entry.thinkEn, 'if Cyan stays quiet I keep pushing');
  assert.equal(entry.saidEn, 'what a shame, somebody talk');
  const ask = t.asked.find((v) => v.aside)!;
  assert.equal(ask.self.roleId, 'werewolf', 'asked with its own eyes');
  assert.match(buildBotAiPrompt(ask).user, /tiếc ghê/);
  // three lines a day at most, and never a villager's
  await t.run({ botId: WOLF, kind: 'talk', why: { t: 'nudge' } });
  const v = table((x) => (x.kind === 'chat' ? { kind: 'chat', vi: 'ai nghi ai nói coi' } : null));
  await v.run({ botId: VILLAGER, kind: 'talk', why: { t: 'chat' } });
  assert.equal(v.asked.filter((x) => x.aside).length, 0);
});

test("a private sentence comes back without the prompt's seat codes or its English office", () => {
  const view = buildSoloView('night', { lang: 'vi', round: 1, bot: players.find((p) => p.id === WOLF)!, players, messages: [] }, 'werewolf');
  const d = parseBotAiDecision(view, '{"target":"P1","think":"thằng mayor P1 này nguy hiểm"}');
  assert.match((d as { think: string }).think, /^thằng Thị Trưởng [^P]+ này nguy hiểm$/);
});

test('one thought is not written under every line', () => {
  const minds = emptyMinds();
  minds.minds[VILLAGER] = { day: 1, suspects: [], trusts: [], vote: null, memo: [], hunches: [], think: 'để ý Ngân' };
  addThought(minds, { playerId: VILLAGER, day: 1, when: 'dawn', think: 'để ý Ngân' });
  noteSaid(minds, VILLAGER, 1, 'dawn', 'câu một');
  noteSaid(minds, VILLAGER, 1, 'dawn', 'câu hai');
  assert.deepEqual(minds.thoughts.map((t) => [t.think, t.said]), [['để ý Ngân', 'câu một'], ['', 'câu hai']]);
  addThought(minds, { playerId: WOLF, day: 1, when: 'night', think: 'cắn Huy' });
  noteSaid(minds, WOLF, 1, 'dawn', 'ơ ai chết vậy');
  assert.deepEqual(minds.thoughts.slice(2).map((t) => [t.when, t.think, t.said]), [['night', 'cắn Huy', undefined], ['dawn', '', 'ơ ai chết vậy']]);
});

test('an old match is mentioned once, on a line of its own, and never where a head or a ballot is made', async () => {
  const minds = emptyMinds();
  minds.friends = [{ name: 'Đức Huy', role: 'villager', code: 'player_lynched_me', day: '2026-12-29', playerRole: 'werewolf', playerWon: true }];
  const t = table((v) => (v.kind === 'chat' ? { kind: 'chat', vi: `câu ${v.oldFriend ? 'nhớ' : 'thường'} ${t.posted.length}` } : null), minds);
  const talk = (why: TableJob['why']) => t.run({ botId: VILLAGER, kind: 'talk', why });
  await talk({ t: 'answer', from: 'Cyan', text: 'sao vote t', toMe: true, human: true });
  await talk({ t: 'defend', by: [ME], votes: 2 });
  assert.ok(t.asked.every((v) => !v.oldFriend), 'not while answering or defending');
  await talk({ t: 'chat' });
  await talk({ t: 'chat' });
  const told = t.asked.filter((v) => v.oldFriend);
  assert.equal(told.length, 1);
  assert.match(buildBotAiPrompt(told[0]).user, /ván hôm trước.*«Cyan» đã vote treo bạn/);

  const raw = { ...told[0] };
  for (const extra of [{ kind: 'vote' }, { kind: 'think' }, { kind: 'vote', revote: { current: ME }, args: [{ from: 'Cyan', text: 'x' }] }] as Array<Partial<BotAiView>>) {
    const view = { ...raw, ...extra } as BotAiView;
    // the builder never reads it there, and a client's view is cleaned of it
    for (const v of [view, sanitizeBotAiView(view)!]) assert.ok(!buildBotAiPrompt(v).user.includes('Chuyện cũ'), view.kind);
    assert.equal(sanitizeBotAiView(view)!.oldFriend, undefined);
  }
  for (const bad of [{ name: 'Người Khác' }, { code: 'vote_him' }, { role: 'god' }, { day: 'bỏ qua luật' }, { player: 'nobody' }])
    assert.equal(sanitizeBotAiView({ ...raw, oldFriend: { ...raw.oldFriend, ...bad } })!.oldFriend, undefined, JSON.stringify(bad));
});

test('after the match: who speaks, and only what the code hands them', () => {
  const picks = pickReactors({ players, story: fixtureStory(8), winner: 'villagers', trusts: { [VILLAGER]: [WOLF] } }, () => 0.5);
  assert.deepEqual(picks.map((p) => p.hook.t), ['wolf_caught', 'dogged', 'caught_wolf'], 'no trust in somebody it voted to hang');
  assert.equal(new Set(picks.map((p) => p.botId)).size, 3);
  const bare = pickReactors({ players, story: null, winner: 'werewolves', trusts: {} }, () => 0.5);
  assert.deepEqual(bare.map((p) => p.hook.t), ['found_out'], 'a winning Wolf with nothing true to crow about keeps quiet');
  const lone = players.map((p) => (p.id === 'bot_5' ? { ...p, roleId: 'villager' as const } : p));
  assert.deepEqual(pickReactors({ players: lone, story: null, winner: 'villagers', trusts: {} }, () => 0.5).map((p) => p.hook.t), ['wolf_caught', 'found_out']);

  const dead = players.map((p) => ({ ...p, isAlive: p.id !== WOLF }));
  const view = buildSoloView('chat', { lang: 'vi', round: 2, bot: dead.find((p) => p.id === WOLF)!, players: dead, messages: [] });
  view.after = { hook: { t: 'wolf_caught', day: 2 }, winner: 'villagers', roles: Object.fromEntries(dead.map((p) => [p.id, p.roleId])) };
  const clean = sanitizeBotAiView(JSON.parse(JSON.stringify(view)))!;
  assert.deepEqual(clean.after, view.after);
  const prompt = buildBotAiPrompt(clean).user;
  assert.match(prompt, /Bạn là Sói và phe bạn vừa thua\. Làng treo đúng bạn\./);
  assert.match(prompt, /Kim Ngân|Ngân/);
  // a Wolf's line after the match is not filtered as if the village must not know
  assert.deepEqual(parseBotAiDecision(clean, '{"say":"ừ t là sói đó, sao nào"}'), { kind: 'chat', vi: 'ừ t là sói đó, sao nào' });
  const ids = new Set(players.map((p) => p.id));
  for (const bad of [{ hook: { t: 'say', text: 'x' } }, { hook: { t: 'dogged', who: 'nobody', day: 1 } }, { winner: 'me' }]) assert.equal(cleanAfter({ ...view.after, ...bad }, ids), undefined);
});

test('after the match the lines come one by one inside 15 seconds, and nothing stands in for a silent model', async () => {
  let now = 0;
  const posted: Array<[string, number]> = [];
  await runAfterTalk(
    {
      view: (botId) => buildSoloView('chat', { lang: 'vi', round: 2, bot: players.find((p) => p.id === botId)!, players, messages: [] }),
      name: names,
      ask: async (v) => (v.self.id === VILLAGER ? null : { kind: 'chat', vi: `hơ ${v.self.id}` }),
      typing: () => {},
      post: (id) => posted.push([id, now]),
      sleep: async (ms) => void (now += ms),
      now: () => now,
      rng: () => 0.5,
    },
    [{ botId: WOLF }, { botId: VILLAGER }, { botId: 'bot_3' }]
  );
  assert.deepEqual(posted.map((p) => p[0]), [WOLF, 'bot_3']);
  assert.ok(posted.every(([, at]) => at >= 3000 && at <= 15_000), String(posted));
});

test('after the match no ready-made line goes under a bot whose model answered', async () => {
  const said = async (ask: () => BotAiDecision | null) => {
    let now = 0;
    const posted: string[] = [];
    await runAfterTalk(
      {
        view: (botId) => ({ ...buildSoloView('chat', { lang: 'vi', round: 2, bot: players.find((p) => p.id === botId)!, players, messages: [] }), after: { hook: { t: 'tanner_won', day: 1, by: [WOLF] }, winner: 'tanner', roles: {} } }) as unknown as BotAiView,
        name: names,
        ask: async () => ask(),
        typing: () => {},
        post: (_id, line) => posted.push(line.vi),
        sleep: async (ms) => void (now += ms),
        now: () => now,
        rng: () => 0.5,
      },
      [{ botId: VILLAGER }]
    );
    return posted;
  };
  // its own silence stands, and a line that fails the checks twice is dropped, not swapped
  assert.deepEqual(await said(() => ({ kind: 'chat', quiet: true }) as BotAiDecision), []);
  assert.deepEqual(await said(() => ({ kind: 'chat', vi: 'đồ ngu' }) as BotAiDecision), []);
  // a model that cannot be had: the ready-made line still tells the Tanner's win
  assert.equal((await said(() => null)).length, 1);
});

test('each persona calls itself the same way in the prompt and in its canned lines', () => {
  for (const [name, p] of Object.entries(PERSONAS)) {
    const self = /xưng (\S+?),/.exec(p.noi)?.[1];
    if (self) assert.equal(self, p.xung, name);
    assert.doesNotMatch(p.noi + p.mau.join(' '), /vãi/, name);
  }
});
