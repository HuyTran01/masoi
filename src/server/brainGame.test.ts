// A whole match of bots' own heads with a fake model, up to day 3: each prompt holds what its seat knows, and what one
// head wrote for itself reaches no other head, no chat and no player's screen.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { DEFAULT_AI_SETTINGS } from './aiService.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { emptyMinds } from '../game/botMind.ts';
import { dueTurns } from '../game/botDay.ts';
import type { LiveTable } from '../game/botRun.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

const ROLES: RoleId[] = ['werewolf', 'werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'hunter', 'cupid', 'villager', 'villager', 'villager'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
const plain = (n: string) => n.replace(/ \(Bot\)$/, '');
const leaks = (text: string, own?: string) => [...text.matchAll(/(NGHI|SO)_\[([^\]]+)\]/g)].filter((m) => m[1] === 'NGHI' || m[2] !== own).map((m) => m[0]);

test('Online: twelve heads to day 3', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const realFetch = globalThis.fetch;
  try {
    const prompts: Array<{ who: string; user: string }> = [];
    const who = new Map<string, RoleId>();
    const names = (role: RoleId) => [...who].filter(([, r]) => r === role).map(([n]) => n);
    let claimed = false;
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const user = JSON.parse(String(init?.body)).messages.at(-1).content as string;
      const me = /^Bạn là «([^»]+)»/.exec(user)?.[1] ?? '?';
      prompts.push({ who: me, user });
      const [v1, v2, v3] = names('villager');
      const round = Number(/đêm (\d)/.exec(user)?.[1] ?? 0);
      const night = /Tới lượt bạn: (bầy Sói|soi|chọn người để che|ghim|ghép|Sói đang cắn)?/.exec(user)?.[1] ?? (user.includes('Sói đang cắn:') ? 'witch' : '');
      const pick: Record<string, unknown> = {};
      if (user.includes('bầy Sói chọn người để cắn')) pick.target = [v1, v2, v3][round - 1];
      else if (user.includes('soi một người')) pick.target = names('werewolf')[round - 1];
      // night 2 the guard stands before the bite: nobody dies
      else if (night === 'chọn người để che') pick.target = round === 2 ? v2 : round === 1 ? v3 : v1;
      else if (night === 'ghim') pick.target = null;
      else if (night === 'ghép') pick.lovers = [names('werewolf')[0], names('seer')[0]];
      else if (user.includes('Sói đang cắn:')) Object.assign(pick, { heal: null, poison: null });
      let say = '';
      if (names('seer').includes(me) && !claimed && user.includes('cả làng đang bàn')) {
        claimed = true;
        say = `tôi là tiên tri, ${names('werewolf')[0]} là ma sói`;
      }
      const out = { think: `NGHI_[${me}]`, say, vote: 'trắng', book: `SO_[${me}]`, ...pick };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'openai', baseUrl: 'http://ai.gia/v1', model: 'gia', dailyLimit: 100000, netDailyLimit: 100000, perMatchLimit: 2000 });
    const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true });
    await core.ready;
    const rm = core.roomManager as any;
    const screen: string[] = [];
    const code = 'NAO';
    const h = core.onConnection({ readyState: WS_OPEN, close() {}, send: (d: string) => void screen.push(d) } as any, '10.0.0.1');
    const send = async (o: object) => {
      await h.onMessage(JSON.stringify({ code, ...o }));
      await flush();
    };
    await send({ type: 'room:join', user: { id: 'me', name: 'Cu Tèo' }, villageSize: 12 });
    await send({ type: 'room:fill_bots' });
    const bots: Array<{ id: string; name: string }> = rm.getRoom(code).participants.filter((p: any) => p.id !== 'me');
    bots.forEach((b, i) => who.set(plain(b.name), ROLES[i]));
    const res = rm.startMatch(code, 'me', { now: Date.now(), customRoles: { me: 'villager', ...Object.fromEntries(bots.map((b, i) => [b.id, ROLES[i]])) }, timerConfig: { nightActionSec: 10, dayDiscussSec: 40, dayVoteSec: 30 } });
    assert.ok(res.ok, res.error);
    const m = () => rm.getMatchState(code);
    for (let t = 0; t < 6000; t++) {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
      const st = m();
      if (st.phase === 'game_over' || (st.round === 3 && st.phase === 'day_voting')) break;
      const me = st.players.find((p: any) => p.id === 'me');
      me.isAlive = true;
      if (st.gate && t % 4 === 0) await send({ type: 'room:gate_ready', gate: st.gate.kind, round: st.round });
    }
    assert.deepEqual([m().round, m().phase], [3, 'day_voting']);
    // let day 3 be played a little
    for (let t = 0; t < 60; t++) {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
    }

    for (const p of prompts) {
      assert.deepEqual(leaks(p.user, p.who), [], p.who);
      assert.match(p.user, /- 3 Ma Sói:/, p.who);
      assert.match(p.user, /- 1 Tiên Tri:/, p.who);
    }
    const room = core.roomManager.getRoom(code) as any;
    assert.deepEqual(leaks(JSON.stringify(room.chatMessages)), []);
    assert.deepEqual(leaks(screen.join('\n')), []);

    const day3 = (name: string) => prompts.filter((p) => p.who === name && p.user.includes('Đang là ngày 3')).at(-1)?.user;
    const alive = new Set(m().players.filter((p: any) => p.isAlive).map((p: any) => plain(p.name)));
    const must: Partial<Record<RoleId, RegExp[]>> = {
      bodyguard: [/Đêm 1: bạn che «/, /Đêm 2: bạn che «/],
      werewolf: [/Đêm 1: bầy Sói cắn «[^»]+», sáng ra «[^»]+» đã chết\./, /Đêm 2: bầy Sói cắn «[^»]+», sáng ra «[^»]+» không chết\./],
      // on night 2 the guard stood before the bite: the Witch is shown nobody
      witch: [/Đêm 1: bạn thấy Sói cắn «/],
      hunter: [/Đêm 1: bạn không ghim ai\./],
      cupid: [/Đêm 1: bạn ghép đôi «/],
      seer: [/Đêm 1 bạn soi «[^»]+»: là Sói\./],
    };
    const seen = new Set<string>();
    for (const [name, role] of who) {
      if (!alive.has(name)) continue;
      const user = day3(name);
      assert.ok(user, `${role} ${name} had no turn on day 3`);
      seen.add(role);
      assert.match(user, /Đêm 2 không ai chết\./, role);
      assert.match(user, /Ngày 1: «[^»]+» tự nhận là Tiên Tri, bảo «[^»]+» là Sói\./, role);
      assert.match(user, /Đôi yêu nhau khác phe/, role);
      for (const re of must[role] ?? []) assert.match(user, re, `${role}: ${re}`);
      if (role !== 'werewolf') assert.doesNotMatch(user, /Đồng bọn Sói|Chat của bầy Sói|bầy Sói cắn «/, role);
      if (role !== 'seer') assert.doesNotMatch(user, /bạn soi «/, role);
      if (role !== 'bodyguard') assert.doesNotMatch(user, /bạn che «/, role);
      if (role !== 'witch') assert.doesNotMatch(user, /bạn thấy Sói cắn/, role);
    }
    for (const role of ['werewolf', 'seer', 'bodyguard', 'witch', 'villager']) assert.ok(seen.has(role), `no living ${role} on day 3`);
    core.closeAll();
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
  }
});

test('Solo: the day heads share nothing they wrote for themselves', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const NAMES = 'Cu Tèo|Lan Anh|Đức Huy|Minh Khôi|Bảo Trâm|Gia Bảo|Thảo My|Quốc Trung|Hải Đăng|Ngọc Ánh|Tuấn Kiệt|Thanh Trúc'.split('|');
    const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i ? ROLES[i - 1] : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let phase = 'day_discussion';
    const prompts: Array<{ who: string; user: string }> = [];
    const started = Date.now();
    let ends = started + 40_000;
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => phase as never, players: () => players, messages: () => messages,
      votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => ends, minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
      // what the server does with a Solo view: bound it, word it, read the answer
      ask: async (raw: BotAiView) => {
        const view = sanitizeBotAiView(JSON.parse(JSON.stringify(raw)))!;
        const me = view.self.name;
        prompts.push({ who: me, user: buildBotAiPrompt(view).user });
        return parseBotAiDecision(view, JSON.stringify({ think: `NGHI_[${me}]`, say: `chào ${prompts.length}`, vote: 'trắng', book: `SO_[${me}]` }));
      },
      replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    for (let t = 0; t < 280; t++) {
      if (t === 160) (phase = 'day_voting'), (ends = Date.now() + 30_000);
      table.tick();
      await flush();
      mock.timers.tick(250);
      await flush();
    }
    assert.ok(new Set(prompts.map((p) => p.who)).size >= 8, `${prompts.length} turns`);
    for (const p of prompts) assert.deepEqual(leaks(p.user, p.who), [], p.who);
    assert.deepEqual(leaks(JSON.stringify(messages)), []);
    assert.ok(messages.length, 'nobody spoke');
  } finally {
    mock.timers.reset();
  }
});

// A person's words reach every bot they may concern: none of them is left out because the code guessed another was meant.
test('a person asking "sao vote t" always reaches the bot voting them', () => {
  const seats = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm'].map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const votes = [{ voterId: 'p1', targetId: 'p0' }];
  const scenes: Array<[string, Array<[string, string]>, string]> = [
    ['another bot has just asked them something', [['p2', 'Cu Tèo nghi ai v?']], 'sao vote t'],
    ['another bot is about to go on', [['p2', 'Cu Tèo nói đi']], 'sao vote t'],
    ['they have just asked somebody else', [['p0', 'Đức Huy sao im v']], 'ủa sao vote t'],
    ['they name somebody else in the same breath', [], 'sao vote t, t thấy Đức Huy mới lạ'],
  ];
  for (const [scene, earlier, said] of scenes)
    for (let seed = 0; seed < 20; seed++) {
      const chat = [...earlier, ['p0', said] as [string, string]].map(([senderId, text], i) => ({ id: `c${i}`, senderId, text, at: 1000 + i }));
      const s = { day: 1, phase: 'day_voting', endsAt: 90_000, dayStartedAt: 0, minds: emptyMinds(), seats, votes, chat } as unknown as LiveTable;
      const due = [2000, 9000].flatMap((now) => dueTurns(s, now, () => (seed % 7) / 7));
      assert.ok(due.some((t) => t.botId === 'p1' && t.person), `${scene}: ${due.map((t) => t.botId)}`);
    }
});
