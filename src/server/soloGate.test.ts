// The gate: what a Solo browser builds must reach the model as built. The server re-reads every field of the view with
// a limit of its own (sanitizeBotAiView), and three times a limit was shorter than the game's, so a bot remembered less
// in Solo than Online. A 20-seat match is played to day 8 here, with everything as long as the game lets it be: a
// new field, or a new limit, that the server does not carry whole turns this red.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { ABSTAIN, buildBotAiPrompt, buildNightMemory, parseBotAiDecision, BOOK_MAX, LINE_MAX, sanitizeBotAiView, TALK_MAX, toViewChat, toWolfTalk, type BotAiStep, type BotAiView } from '../game/botAi.ts';
import { nightLog } from '../game/botBrain.ts';
import { emptyMinds, mindOf, VIEW_MAX, type BotMinds } from '../game/botMind.ts';
import { recordVote } from '../game/botRun.ts';
import { buildSoloView, fitView, refreshSoloAi } from '../game/soloAi.ts';
import { newTable, tableNote } from '../game/botTable.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { voteSummary } from '../game/agrouMechanics.ts';
import { buildOnlineBotView } from './onlineBotAi.ts';
import type { ChatMessage, NightActions, Player, RoleId } from '../types/game.ts';

const NAMES = ['Cyan', 'Bảo Trâm', 'Minh Khôi', 'Lan Anh', 'Hoàng Nam', 'Tuấn Kiệt', 'Đức Anh', 'Gia Bảo', 'Thảo Vy', 'Quỳnh Anh', 'Ngọc Hân', 'Hải Đăng', 'Ngọc Ánh', 'Quốc Trung', 'Quốc Huy', 'Thảo My', 'Đức Long', 'Thu Trang', 'Khánh Linh', 'Gia Phúc'];
// (one display name as long as an account may make it)
NAMES[0] = 'Nguyễn Hoàng Bảo Trâm Anh Quốc Khánh';
const CAST: RoleId[] = ['villager', 'werewolf', 'werewolf', 'werewolf', 'werewolf', 'wolf_pup', 'seer', 'witch', 'hunter', 'bodyguard', 'cupid', 'cursed', 'elder', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager'];
const DAYS = 8;
// what the browser keeps for itself: its own bookkeeping in a head, and what only some kinds of turn may carry
const BROWSER_ONLY = ['after:pups', 'mind.book', 'mind.nights', 'after:talk', 'after:wolfTalk', 'after:lives', 'after:sealed', 'after:deck', 'after:facts', 'after:mayorId', 'after:pack', 'after:lover', 'after:newWolf', 'after:seen', 'mind.eased', 'mind.holds', 'mind.leant', 'mind.side', 'mind.think', 'mind.thinkEn', 'record'];
const STEP: Partial<Record<RoleId, BotAiStep>> = { werewolf: 'werewolf', wolf_pup: 'werewolf', seer: 'seer', witch: 'witch', bodyguard: 'bodyguard', hunter: 'hunter', cupid: 'cupid' };
const flush = async () => {
  for (let i = 0; i < 20; i++) await null;
};
/** Where the server's view is not the browser's, by field: what to look at when the prompts differ. */
function fields(mine: unknown, theirs: unknown, path: string, out: Set<string>): void {
  if (mine && typeof mine === 'object') {
    for (const [k, x] of Object.entries(mine)) fields(x, (theirs as Record<string, unknown> | undefined)?.[k], Array.isArray(mine) ? `${path}[]` : `${path}.${k}`, out);
  } else if (mine !== undefined && mine !== null && mine !== false && mine !== theirs) {
    out.add(theirs === undefined ? `${path} dropped` : typeof mine === 'string' ? `${path} cut ${mine.length}→${String(theirs).length}` : `${path} changed`);
  }
}
/** Far past any limit: whatever the game keeps of it, the server has to keep as much. */
const long = (s: string) => `${s} ${'rồi coi phiếu với lời khai hôm qua xem sao đã '.repeat(11)}`;

// both heads: the bot's own (botBrain.ts) and the scripted prompts it is still compared with (and English tables use)
for (const head of ['brain', 'old'] as const) test(`${head}: a 20-seat match to day ${DAYS}, the server's view asks the very question the browser's does`, async () => {
  const brain_ = head === 'brain';
  if (!brain_) process.env.MASOI_BRAIN = 'old';
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  let seed = 11;
  mock.method(Math, 'random', () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646);
  try {
    mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ solo: true })));
    assert.equal(await refreshSoloAi(true), true);
    const players = CAST.map((roleId, n) => ({ id: n ? `bot_${n}` : 'acc_0123456789abcdef01234567', name: NAMES[n], roleId, isAlive: true, isBot: n > 0, avatar: '' })) as Player[];
    [players[3].loverId, players[4].loverId] = [players[4].id, players[3].id];
    const me = players[0].id;
    const messages: ChatMessage[] = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let phase: 'night' | 'day_discussion' | 'day_voting' | 'game_over' = 'night';
    let round = 0;
    let dayAt = 0;
    let endsAt = 0;
    const minds: BotMinds = emptyMinds();
    const checks: Record<string, Record<string, 'wolf' | 'good'>> = {};
    const brain = { dawnDeathHistory: [] as Array<{ round: number; victimIds: string[] }>, voteHistory: [] as Array<{ round: number; votes: typeof votes; lynchedId: string | null }>, publicClaims: [], seerChecksByBot: checks };
    const isWolf = (p: Player) => p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
    const alive = () => players.filter((p) => p.isAlive);
    let night: Record<string, string[]> = {};
    const differs: string[] = [];
    const dropped = new Set<string>();
    let longest = 0;
    let biggest = 0;
    let tally_ = 0;
    let biggestOf = '';
    const cut = new Set<string>();
    const asked = new Set<string>();
    let n = 0;
    const ask = async (v: BotAiView) => {
      for (const [what, on] of Object.entries({ fresh: v.fresh, sealed: v.sealed, lives: v.lives, acts: v.acts?.length, oldFriend: v.oldFriend, nam: v.players.some((p) => p.nam) })) if (on && v.turn) asked.add(`with:${what}`);
      asked.add(v.after ? 'after' : v.turn ? `turn:${v.turn.why}` : v.wolfChannel ? 'wolf' : v.hear ? 'hear' : v.say ? 'say' : v.kind);
      const body = JSON.stringify({ view: v, replyN: 99 });
      if (Buffer.byteLength(body) > biggest) [biggest, biggestOf] = [Buffer.byteLength(body), `day ${v.round} ${v.after ? 'after' : v.kind}: ${Object.entries(v).map(([k, x]) => `${k}=${Buffer.byteLength(JSON.stringify(x) ?? '')}`).filter((x) => Number(x.split('=')[1]) > 500).join(' ')}`];
      const sent = sanitizeBotAiView(JSON.parse(body).view);
      assert.ok(sent, `${v.kind} view refused`);
      // a field the server does not carry at all, whether or not this match's prompts show it
      for (const [at, mine, theirs] of [['', v, sent], ['mind.', v.mind ?? {}, sent.mind ?? {}]] as const)
        for (const [k, x] of Object.entries(mine)) if (x !== undefined && x !== false && x !== '' && !(k in theirs)) dropped.add(`${v.after ? 'after:' : ''}${at}${k}`);
      for (const line of v.history ?? []) {
        longest = Math.max(longest, line.length);
        assert.ok(line.endsWith('.'), `an earlier day cut short at ${line.length} letters`);
      }
      const [mine, theirs] = [v, sent].map((x) => {
        const p = buildBotAiPrompt(x);
        return `${p.system}\n${p.user}`.split('\n');
      });
      for (let i = 0; i < Math.max(mine.length, theirs.length); i++) {
        if (mine[i] === theirs[i]) continue;
        fields(JSON.parse(JSON.stringify(v)), sent, v.kind, cut);
        differs.push(`day ${v.round} ${v.kind}: browser «${mine[i]?.slice(-160)}» server «${theirs[i]?.slice(-160)}»`);
        break;
      }
      const others = alive().filter((p) => p.id !== v.self.id);
      const who = others[++n % others.length]?.name ?? '?';
      const next = others[(n + 1) % others.length]?.name ?? '?';
      // the model's answer goes through the server's own parser, as a real one does
      const raw = {
        loai: ['ly', 'xin', 'hoi', 'chui', 'lac'][n % 5], trung: [who], y: long('mẩu'), nghe: 3,
        say: `${who} nói gì đi chứ, ${next} nữa ${n}`, vi: `${who} nói gì đi chứ, ${next} nữa ${n}`, en: `speak ${n}`, doi: long('thôi đổi'),
        think: long('để coi sao'), think_en: long('we will see'), ai: who, target: who, targetId: who, heal: false,
        nghi: [{ ai: who, muc: 5, vi: long(`thấy ${who} cấn`) }, { ai: next, muc: 3, vi: long(`thấy ${next} lạ`) }],
        tin: [others[(n + 2) % others.length]?.name], vote: v.turn ? who : { ai: who, vi: long(`linh cảm về ${who}`), chac: 5 },
        book: long(`sổ: ${who} đáng ngờ`), say_en: `${who} speak up ${n}`,
        dinh: long('im đã'), tam: long('bình thường'), nho: long(`ngày ${v.round} để ý ${who}`), extra: long('thêm'), note: long('ghi chú'),
      };
      return parseBotAiDecision(sent, JSON.stringify(raw)) as never;
    };
    const table = createSoloTable({
      matchId: () => 1,
      round: () => round,
      lang: () => 'vi',
      phase: () => phase,
      players: () => players,
      messages: () => messages,
      votes: () => votes,
      brain: () => brain as never,
      mayorId: () => players[9].id,
      lean: (botId) => alive().find((p) => p.id !== botId && !isWolf(p))?.id,
      mem: (botId) => night[botId],
      dayStartedAt: () => dayAt,
      endsAt: () => endsAt,
      minds: () => minds,
      post: (msg) => messages.push(msg),
      vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
      ask,
      replyNth: () => 0,
      act: () => {},
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    // a match the first bots remember the person from
    minds.friends = players.slice(1).map((p) => ({ name: p.name, role: p.roleId, code: 'player_lynched_me', day: '2023-11-01', playerRole: 'villager', playerWon: true }));
    const ticks = async (ms: number) => {
      // two seconds a tick: every tick reads the whole chat again, and the ticks are what this test spends its time on
      for (let at = 0; at < ms; at += 2000) {
        table.tick();
        await flush();
        mock.timers.tick(2000);
        await flush();
      }
    };
    const type = (text: string) => messages.push({ id: `h${messages.length}`, senderId: me, senderName: NAMES[0], text, timestamp: Date.now() });
    const view = (kind: BotAiView['kind'], bot: Player, step?: BotAiStep, actions?: NightActions) =>
      table.dress(buildSoloView(kind, { lang: 'vi', round, bot, players, messages, brain: brain as never, votes, actions, mem: night[bot.id], phase: phase as 'night', mayorId: players[9].id, since: dayAt }, step), bot.id);
    // as App.tsx hands a bot's own head its notebook, its night notes and what was claimed
    const withHead = (v: BotAiView): BotAiView => (brain_ ? { ...v, book: minds.minds[v.self.id]?.book, nights: minds.minds[v.self.id]?.nights, pinned: minds.table?.claims } : v);

    while (round < DAYS) {
      round++;
      phase = 'night';
      for (const seer of alive().filter((p) => p.roleId === 'seer')) {
        const look = alive().find((p) => p.id !== seer.id && !checks[seer.id]?.[p.id]);
        if (look) (checks[seer.id] ??= {})[look.id] = isWolf(look) ? 'wolf' : 'good';
      }
      const targets = alive().filter((p) => !isWolf(p));
      const actions: NightActions = { wolfTargetId: targets[round]?.id, guardTargetId: targets[0]?.id, seerTargetId: targets[1]?.id, witchHealTargetId: targets[round]?.id, hunterTargetId: targets[2]?.id };
      night = buildNightMemory(players, actions);
      for (const p of alive().filter((x) => x.isBot)) {
        const step = STEP[p.roleId];
        if (!step) continue;
        // the Wolves talk before they bite
        if (step === 'werewolf') messages.push({ id: `w${round}_${p.id}`, senderId: p.id, senderName: p.name, text: long(`cắn ${targets[round]?.name} đi`).slice(0, 200), timestamp: Date.now(), isWolf: true });
        await ask(withHead(view('night', p, step, actions)));
        if (step === 'werewolf') {
          const pack = view('chat', p);
          pack.wolfChannel = true;
          pack.wolfTalk = toWolfTalk(messages, 'vi', brain_ ? TALK_MAX : undefined);
          await ask(withHead(pack));
        }
      }
      // one dies at night from day two on, a villager, so the match lives to day eight
      const bitten = round > 1 ? [...alive()].reverse().find((p) => !isWolf(p) && p.id !== me && p.roleId !== 'seer') : undefined;
      if (bitten) bitten.isAlive = false;
      brain.dawnDeathHistory.push({ round, victimIds: bitten ? [bitten.id] : [] });
      for (const [id, did] of Object.entries(nightLog(players, players, actions, round))) (mindOf(minds, id).nights ??= []).push(...did);
      phase = 'day_discussion';
      votes = [];
      dayAt = Date.now();
      endsAt = dayAt + 90_000;
      // the Elder is hanged wrongly on day five, as far as the bots are told
      if (round === 5) (minds.table ??= newTable()).sealedDay = round;
      // a quiet start: somebody is handed the floor
      await ticks(9000);
      const others = alive().filter((p) => p.isBot);
      const at = (k: number) => others[(round * 3 + k) % others.length];
      type(`t là Tiên Tri nè, đêm qua soi ${at(0).name} ra dân`);
      await ticks(6000);
      type(long(`${at(1).name} ơi, sao vote vậy? trả lời t đi`).slice(0, 500).trim());
      await ticks(6000);
      type(`t soi ${at(2).name} ra sói đó, vote ${at(2).name} đi mọi người`);
      await ticks(6000);
      for (let k = 6; k < 9; k++) type(`t nghi ${at(k).name} lắm, ${at(k + 1).name} thì t tin`);
      await ticks(2000);
      table.ask(at(3).id, { t: 'hit', from: NAMES[0], prop: 'tomato' }, 0);
      tableNote((minds.table ??= newTable()), `${NAMES[0]} ném cà chua vào ${NAMES[0]}`);
      type(`${at(4).name} ${at(5).name} nói gì đi, t thấy hai người im quá`);
      await ticks(8000);
      phase = 'day_voting';
      endsAt = Date.now() + 45_000;
      // a bot's own head is asked for its ballot through the table (all at once: ticks are the slow part), the scripted one by itself
      const voters = alive().filter((p) => p.isBot);
      const got = new Map<string, string | undefined>();
      if (brain_) {
        for (const bot of voters) void table.ballot(bot.id).then((target) => got.set(bot.id, target));
        for (let wait = 0; got.size < voters.length && wait < 60; wait++) await ticks(1000);
      }
      for (const bot of voters) {
        const d = brain_ ? { target: got.get(bot.id), why: undefined } : ((await ask(view('vote', bot))) as { target?: string; why?: string } | null);
        const target = d?.target ?? alive().find((p) => p.id !== bot.id)!.id;
        recordVote(minds, bot.id, round, target, { why: d?.why, secret: bot.roleId !== 'villager', names: (id) => players.find((p) => p.id === id)!.name });
        votes = [...votes.filter((v) => v.voterId !== bot.id), { voterId: bot.id, targetId: target }];
      }
      await ticks(3000);
      type(long(`${at(0).name} sao vote t, t dân mà, coi lại đi`).slice(0, 500).trim());
      await ticks(24_000);
      const tally = new Map<string, number>();
      for (const v of votes) if (v.targetId !== ABSTAIN) tally.set(v.targetId, (tally.get(v.targetId) ?? 0) + 1);
      const out = players.find((p) => p.id === [...tally].sort((a, b) => b[1] - a[1])[0]?.[0]);
      // the dusk announcement as the game words it, every ballot listed
      const ballots = [...new Set(votes.map((v) => v.targetId))].map((id) => {
        const voters = votes.filter((v) => v.targetId === id).map((v) => players.findIndex((p) => p.id === v.voterId)).map((i) => ({ id: players[i].id, name: players[i].name, seatNumber: i + 1 }));
        return { name: players.find((p) => p.id === id)?.name ?? 'Phiếu trắng', votes: voters.length, voters };
      });
      messages.push({ id: `gm${round}`, senderId: 'gm', senderName: 'GM', isSystem: true, timestamp: Date.now(), text: `⚖️ [Hoàng Hôn Ngày ${round}] Làng đã bỏ phiếu xong. 🗳️ Chi tiết phiếu: ${voteSummary(ballots, null)}.` });
      await ticks(3000);
      const dusk = view('night', alive().find((p) => p.isBot && p.roleId === 'seer') ?? alive().find((p) => p.isBot)!, 'seer');
      await ask(withHead(dusk));
      tally_ = Math.max(tally_, ...(dusk.talk ?? dusk.chat).filter((c) => c.sys && c.text.includes('Chi tiết phiếu') && c.text.endsWith('.')).map((c) => c.text.length), 0);
      brain.voteHistory.push({ round, votes: votes.map((v) => ({ ...v })), lynchedId: out && round < DAYS && !isWolf(out) && out.id !== me && out.roleId !== 'seer' && round % 2 ? out.id : null });
      // (the Wolves are left standing for the same reason)
      if (out && round < DAYS && !isWolf(out) && out.id !== me && out.roleId !== 'seer' && round % 2) out.isAlive = false;
    }
    phase = 'game_over';
    table.after('villagers', null);
    await ticks(16_000);
    assert.equal(round, DAYS);
    for (const kind of brain_ ? ['night', 'wolf', 'turn:line', 'turn:free', 'turn:vote', 'turn:hit', 'after'] : ['night', 'wolf', 'vote', 'chat', 'hear', 'after']) assert.ok(asked.has(kind), `no ${kind} view was asked: ${[...asked]}`);
    assert.ok(n > 200, `only ${n} questions`);
    if (brain_) for (const what of ['fresh', 'sealed', 'lives', 'acts', 'oldFriend', 'nam']) assert.ok(asked.has(`with:${what}`), `no turn carried ${what}: ${[...asked]}`);
    assert.ok(tally_ > 300, `the dusk tally reached the bot ${tally_} letters long`);
    console.log(`${head}: biggest request ${biggest} bytes, tally ${tally_} letters`);
    assert.ok(biggest < VIEW_MAX.body / 2, `a request of ${biggest} bytes: ${biggestOf}`);
    // (twenty seats with every ballot in make a day's line over 500 letters; a limit below that loses its tail)
    if (!brain_) assert.ok(longest > 500, `the longest earlier day was only ${longest} letters`);
    // a new field of the view is either carried by sanitizeBotAiView or listed here as one the prompt never reads
    assert.deepEqual([...dropped].filter((k) => !BROWSER_ONLY.includes(k)), [], 'fields the server does not carry');
    // which prompt differs, and by which fields
    assert.deepEqual({ prompts: [...new Set(differs)].slice(0, 5), fields: differs.length ? [...new Set([...cut].map((x) => x.replace(/^\w+/, '')))].slice(0, 20) : [] }, { prompts: [], fields: [] });
  } finally {
    delete process.env.MASOI_BRAIN;
    mock.timers.reset();
    mock.restoreAll();
  }
});

test('the endpoint takes the fullest view a browser can build', () => {
  const fill = (n: number) => 'ẩn số kỳ lạ nữa rồi đó '.repeat(100).slice(0, n);
  const ids = Array.from({ length: 20 }, (_, i) => (i ? `bot_${i}` : 'acc_0123456789abcdef01234567'));
  const many = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
  const each = <T,>(f: (id: string, i: number) => T) => ids.map(f);
    const raw = {
      kind: 'vote', lang: 'vi', round: 8, self: { id: ids[1], roleId: 'seer' }, players: each((id) => ({ id, name: fill(VIEW_MAX.name), alive: true, nu: true })),
      chat: many(12, () => ({ from: fill(VIEW_MAX.name), text: fill(VIEW_MAX.line), by: ids[2] })), deck: ['werewolf', 'seer', 'witch', 'hunter', 'villager'], mayorId: ids[2], seed: fill(64), frenzy: true,
      seen: each((id) => ({ id, wolf: false, night: 8 })), looks: each((id) => ({ id, wolf: false, night: 8 })), holdout: ids,
      votes: each((id) => ({ voter: id, target: ids[0] })), myVote: ABSTAIN, revote: { current: ABSTAIN },
      replyTo: { from: fill(VIEW_MAX.name), text: fill(VIEW_MAX.typed), part: fill(VIEW_MAX.typed), toMe: true },
      args: many(6, () => ({ from: fill(VIEW_MAX.name), text: fill(VIEW_MAX.typed) })), hear: each((id) => ({ id, why: fill(VIEW_MAX.why) })),
      plea: many(3, () => ({ id: ids[3], text: fill(VIEW_MAX.plea) })), mem: many(4, () => fill(VIEW_MAX.memo)), acts: many(4, () => fill(VIEW_MAX.act)), worn: many(12, () => fill(30)),
      mind: { day: 8, suspects: many(3, (i) => ({ id: ids[i + 2], level: 5, why: fill(VIEW_MAX.why) })), trusts: ids.slice(2, 4), vote: { target: ids[2], why: fill(VIEW_MAX.why), sure: 5 }, memo: many(4, () => fill(VIEW_MAX.memo)), hunches: many(2, (i) => ({ id: ids[i + 5], why: fill(60) })), plan: fill(VIEW_MAX.plan), mood: fill(VIEW_MAX.mood) },
      history: many(3, () => fill(VIEW_MAX.history)),
      pinned: many(4, (i) => ({ by: ids[i + 1], role: 'seer', day: 8, said: 8, on: Object.fromEntries(ids.map((id) => [id, 8])), wolves: ids, goods: ids, replies: many(2, () => ({ id: ids[5], text: fill(VIEW_MAX.reply) })), dead: fill(30) })),
      facts: { phase: 'day_voting', deaths: each((id) => ({ id, round: 8, how: 'night' })), rounds: many(3, () => ({ round: 7, votes: each((id) => ({ voter: id, target: ids[0] })), lynched: ids[0] })), said: each((id) => ({ id, n: 99 })), last: ids[0], claims: many(4, (i) => ({ by: ids[i], role: 'seer', wolves: ids.slice(0, 5) })) },
    };
  // the bot's own head: the day's talk and the pack's channel, its notebook and its nights
  // (the browser cuts every line of chat at LINE_MAX; twelve names' worth of ordinary length, a day's announcements few)
  const lines = (n: number) => many(n, (x) => ({ from: fill(12), text: fill(LINE_MAX), by: ids[x % 20] }));
  const tail = (l: Array<{ from: string; text: string }>) => l.map((x, i) => (i < l.length - VIEW_MAX.longLines ? x : { ...x, text: fill(VIEW_MAX.line) }));
  Object.assign(raw, { chat: tail(raw.chat) });
  Object.assign(raw.self, { roleId: 'werewolf' });
  Object.assign(raw, { pack: ids.slice(1, 7), talk: tail(lines(TALK_MAX + 20)), wolfTalk: tail(lines(TALK_MAX)), book: fill(BOOK_MAX), nights: many(32, () => fill(90)), left: VIEW_MAX.left, history: many(3, () => fill(700)), replyTo: undefined, args: undefined, hear: undefined, record: undefined, plea: undefined });
  // the browser sends what fits: the oldest lines go first, the newest stay whole
  const sent = fitView(sanitizeBotAiView(raw)!);
  assert.ok(sent.talk!.at(-1)!.text.length > VIEW_MAX.line - 5);
  const bytes = Buffer.byteLength(JSON.stringify({ view: sent, replyN: 99 }));
  console.log(`fullest view ${bytes} bytes`);
  assert.ok(bytes > 64 * 1024 && bytes < VIEW_MAX.body, `${bytes} bytes`);
});

test('a Wolf by day hears the pack channel in Solo as in Online; another seat cannot send one in', () => {
  const players = (['werewolf', 'wolf_pup', 'villager', 'traitor'] as RoleId[]).map((roleId, n) => ({ id: `bot_${n + 1}`, name: NAMES[n + 1], roleId, isAlive: true, isBot: true, avatar: '' })) as Player[];
  const messages: ChatMessage[] = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}`, senderId: 'bot_2', senderName: NAMES[2], text: `đêm nay cắn số ${i} nha`, timestamp: 1000 + i, isWolf: true }));
  const channel = (v: BotAiView) => buildBotAiPrompt(v).user.split('\n').filter((l) => l.includes('cắn số'));
  const solo = (bot: Player) => {
    const v = buildSoloView('chat', { lang: 'vi', round: 2, bot, players, messages, phase: 'day_discussion' } as never);
    v.turn = { why: 'free' };
    return v;
  };
  const online = buildOnlineBotView('chat', { chatMessages: messages }, { players, round: 2, phase: 'day_discussion', dayStartedAt: 0, phaseEndsAt: 0, votes: [], dawnDeathHistory: [], voteHistory: [] } as never, players[0]);
  online.turn = { why: 'free' };
  const sent = (v: BotAiView) => sanitizeBotAiView(JSON.parse(JSON.stringify(v)))!;
  assert.equal(channel(online).length, 20);
  assert.deepEqual(channel(sent(solo(players[0]))), channel(online));
  // a villager, and the Traitor who knows no channel, send a made-up one
  for (const other of [players[2], players[3]]) {
    const faked = { ...solo(other), wolfTalk: [{ from: NAMES[2], text: 'đêm nay cắn số 99 nha' }] };
    assert.equal(sent(faked).wolfTalk, undefined);
    assert.deepEqual(channel(sent(faked)), []);
  }
});

test("a person's long line reaches the head whole, up to what the chat box takes", () => {
  const players = (['villager', 'werewolf', 'villager'] as RoleId[]).map((roleId, n) => ({ id: n ? `bot_${n}` : 'usr_me', name: NAMES[n], roleId, isAlive: true, isBot: n > 0, avatar: '' })) as Player[];
  const long = `${'nghĩ kỹ đi mọi người '.repeat(25).slice(0, 390)} ĐUÔI HẾT`;
  const said = (senderId: string, i: number, text: string): ChatMessage => ({ id: `m${i}`, senderId, senderName: 'x', text, timestamp: 1000 + i });
  const chat = [said('usr_me', 0, long), said('bot_2', 1, long)];
  const view = buildSoloView('chat', { lang: 'vi', round: 1, bot: players[1], players, messages: chat, phase: 'day_discussion' } as never);
  view.turn = { why: 'free' };
  const heads = buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(view)))!).user;
  assert.equal(heads.split('ĐUÔI HẾT').length - 1, 1, 'the person whole, the bot cut');
  // further back than ten lines it is cut again: a long day would not fit the request
  const later = [...chat, ...Array.from({ length: 10 }, (_, i) => said('bot_2', 2 + i, 'ừ'))];
  assert.ok(!toViewChat(later, 'vi', TALK_MAX).some((c) => c.text.includes('ĐUÔI')));
});
