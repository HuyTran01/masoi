// An English match shows no Vietnamese: not in a line, a thought or what a head keeps, AI on or off, Online and Solo.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { DEFAULT_AI_SETTINGS } from './aiService.ts';
import { buildBotAiPrompt, IN_ENGLISH, parseBotAiDecision, type BotAiView } from '../game/botAi.ts';
import { PERSONAS } from '../game/botPersona.ts';
import { emptyMinds } from '../game/botMind.ts';
import { recordVote } from '../game/botRun.ts';
import { askedSeats } from '../game/botAsked.ts';
import { casualNames, shortNames } from '../game/botVoice.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import type { ChatMessage, Phase, Player, RoleId } from '../types/game.ts';

const VIET = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]|\bt soi ra\b/i;
/** Words of players' names are not Vietnamese talk, whole or cut short; neither is the game's own title. */
const names = new Set<string>();
const vietIn = (text: string): boolean => {
  const bare = text.replace(/Ma Sói/g, '').replace(/\p{L}+/gu, (w) => ([...names].some((n) => n.startsWith(w)) ? 'X' : w));
  return VIET.test(bare);
};
const know = (all: string[]) => all.forEach((n) => n.replace(/\(.*?\)/g, '').split(/\s+/).forEach((w) => w && names.add(w)));

const SAID = ['hmm that is odd', 'say something then', 'not sure yet', 'let us see the votes', 'too quiet over there'];
/** A model that only writes English, so anything Vietnamese was written by the code. */
let turn = 0;
// (a bot's own head is asked in Vietnamese and told to type in English: botBrain.ts)
const OWN_HEAD = 'Bạn là một người thật đang chơi Ma Sói';
function answer(prompt: string): string {
  if (prompt.startsWith(OWN_HEAD)) return JSON.stringify({ nghi: 'watching', say: `${SAID[++turn % SAID.length]} ${turn % 50}`, vote: 'blank', book: 'watch' });
  const tag = /\[(THINK|VOTE|CHAT|AFTER|HEAR|SAY)\]/.exec(prompt)?.[1] ?? 'NIGHT';
  const seats = [...prompt.matchAll(/«([^»]{1,30})»/g)].map((m) => m[1]);
  const labels = [...prompt.matchAll(/\bP\d+\b/g)].map((m) => m[0]);
  const who = seats[++turn % (seats.length || 1)] ?? 'Cyan';
  const line = `${SAID[turn % SAID.length]} ${turn % 50}`;
  if (tag === 'NIGHT') return JSON.stringify({ target: labels[turn % (labels.length || 1)], think: 'easy pick' });
  if (tag === 'THINK') return JSON.stringify({ nghi: [{ ai: who, muc: 2, vi: 'too quiet' }], vote: { ai: who, vi: 'too quiet', chac: 2 }, dinh: 'watch them', tam: 'calm', nho: 'watch', think: 'watching' });
  if (tag === 'HEAR') return JSON.stringify({ loai: ['ly', 'hoi', 'do'][turn % 3], trung: [], y: 'says hanging them costs a villager' });
  return JSON.stringify({ say: line, vi: line, en: line, ai: who, target: who, chac: 2, think: 'hm' });
}

const LINES = ['what do you think?', 'why vote me?', 'I am a villager, trust me', 'you are so quiet', 'who died last night'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
// a fixed clock as well as fixed lots: the same run every time
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });

for (const ai of [true, false])
  test(`an English Online table, AI ${ai ? 'on' : 'off'}`, async () => {
    const bad: string[] = [];
    const see = (where: string, text: unknown) => {
      if (typeof text === 'string' && vietIn(text)) bad.push(`${where}: ${text.slice(0, 120)}`);
    };
    let thoughts = 0;
    for (let match = 1; match <= 3; match++) {
      let seed = match * 7919;
      Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const store = new MemoryStateStore();
      await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: ai, online: true, solo: true, provider: 'workers_ai', model: 'x', perMatchLimit: 1000, dailyLimit: 100000, netDailyLimit: 100000 });
      const run = async (_model: string, input: any) => {
        const prompt: string = input.messages.map((x: any) => x.content).join('\n');
        if (!prompt.startsWith(OWN_HEAD)) for (const l of prompt.replace(/«[^»]*»/g, '«»').split('\n')) see('prompt', l);
        return { response: answer(prompt) };
      };
      const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true, ai: { runWorkersAi: run } } as any);
      const frames: string[] = [];
      const h = core.onConnection({ readyState: 1, send: (x: string) => void frames.push(x), close() {} } as any, '10.0.0.1');
      const send = async (m: unknown) => {
        await h.onMessage(JSON.stringify(m));
        await flush();
      };
      const step = async () => {
        await flush();
        mock.timers.tick(1000);
        await flush();
        await core.tick(Date.now());
        await flush();
      };
      const code = `EN${match}`;
      await send({ type: 'room:join', code, lang: 'en', villageSize: 10, user: { id: 'u_h', name: 'Cyan', avatar: 'x', elo: 1500 } });
      await send({ type: 'room:set_lang', code, lang: 'en' });
      await send({ type: 'room:fill_bots', code });
      await send({ type: 'room:start', code });
      let view: any = null;
      let read = 0;
      let said = 0;
      const drain = () => {
        for (; read < frames.length; read++) {
          const f = JSON.parse(frames[read]);
          if (f.view) {
            view = f.view;
            know(view.players.map((p: any) => p.name));
          }
          for (const m of f.type === 'room:chat' ? [f.message] : (f.room?.chatMessages ?? [])) if (m && m.senderId !== 'u_h') see('chat', m.textEn ?? m.text);
        }
      };
      for (let ticks = 0; ticks < 3000 && view?.phase !== 'game_over'; ticks++) {
        drain();
        if (!view) {
          await step();
          continue;
        }
        if (view.gate) await send({ type: 'room:gate_ready', code, kind: view.gate.kind, round: view.round });
        const bots = view.players.filter((p: any) => p.isAlive && p.isBot);
        if (/^day_(discussion|voting)$/.test(view.phase) && ticks % 6 === 0 && bots.length) {
          const who = bots[ticks % bots.length].name.replace(/\s*\(Bot\)$/, '');
          const other = bots[(ticks + 1) % bots.length].name.replace(/\s*\(Bot\)$/, '');
          const text = said % 11 === 3 ? `I am the seer, I checked ${other} and they are a wolf` : `${who} ${LINES[said % LINES.length]}`;
          await send({ type: 'room:chat', code, message: { id: `h${ticks}`, text } });
          said++;
        }
        await step();
      }
      for (let i = 0; i < 40; i++) await step();
      drain();
      for (const t of view?.thoughts ?? []) {
        thoughts++;
        see('thought', t.thinkEn ?? t.think);
        see('thought said', t.saidEn ?? t.said);
      }
    }
    assert.ok(thoughts > 20, `only ${thoughts} thoughts`);
    assert.deepEqual([...new Set(bad)].slice(0, 5), []);
  });

for (const ai of [true, false])
  test(`an English table in Solo, AI ${ai ? 'on' : 'off'}`, async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ solo: ai }))) as typeof fetch;
    await refreshSoloAi(true);
    globalThis.fetch = realFetch;
    let seed = 4242;
    Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const roster = ['Cyan', 'Thảo Vy', 'Đức Anh', 'Bảo Trâm', 'Minh Khôi', 'Gia Bảo', 'Hoàng Nam', 'Lan Anh'];
    const roles: RoleId[] = ['villager', 'werewolf', 'seer', 'villager', 'werewolf', 'bodyguard', 'villager', 'villager'];
    know(roster);
    const players = roster.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: roles[i], isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const bad: string[] = [];
    const see = (where: string, text: unknown) => {
      if (typeof text === 'string' && vietIn(text)) bad.push(`${where}: ${text.slice(0, 120)}`);
    };
    let posted = 0;
    let thoughts = 0;
    for (let match = 1; match <= 6; match++) {
      const minds = emptyMinds();
      const messages: ChatMessage[] = [];
      let votes: Array<{ voterId: string; targetId: string }> = [];
      let phase: Phase = 'day_discussion';
      let ends = 0;
      let started = 0;
      let round = 0;
      const post = (m: ChatMessage) => {
        messages.push(m);
        if (m.senderId !== 'p0') {
          posted++;
          see('chat', m.text);
        }
      };
      const vote = (voterId: string, targetId: string) => {
        votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }];
        return true;
      };
      const table = createSoloTable({
        matchId: () => match,
        round: () => round,
        lang: () => 'en',
        phase: () => phase,
        players: () => players,
        messages: () => messages,
        votes: () => votes,
        brain: () => null,
        mayorId: () => null,
        lean: (id) => players[(Number(id.slice(1)) + round) % players.length].id,
        mem: () => undefined,
        dayStartedAt: () => started,
        endsAt: () => ends,
        minds: () => minds,
        post,
        vote,
        ask: async (view: BotAiView) => {
          const { system, user } = buildBotAiPrompt(view);
          if (!system.startsWith(OWN_HEAD)) for (const l of `${system}\n${user}`.replace(/«[^»]*»/g, '«»').split('\n')) see('prompt', l);
          return parseBotAiDecision(view, answer(`${system}\n${user}`));
        },
        replyNth: () => 0,
        act: () => {},
        sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
      });
      for (round = 1; round <= 3; round++) {
        started = Date.now();
        votes = [];
        for (const [next, secs] of [['day_discussion', 60], ['day_voting', 40]] as const) {
          phase = next;
          ends = Date.now() + secs * 1000;
          if (next === 'day_voting')
            for (const p of players.slice(1).filter((x) => x.isAlive)) {
              const target = players[(Number(p.id.slice(1)) + round) % players.length].id;
              table.dress({ ...({} as BotAiView), kind: 'vote', lang: 'en', round, self: { id: p.id, name: p.name, roleId: p.roleId, alive: true }, players: players.map((x) => ({ id: x.id, name: x.name, alive: x.isAlive })), chat: [] } as BotAiView, p.id);
              vote(p.id, target);
              recordVote(minds, p.id, round, target, { secret: false, en: true, names: (id) => players.find((x) => x.id === id)!.name });
            }
          for (let t = 0; t < secs * 2; t++) {
            if (t % 14 === 3) {
              const who = roster[1 + ((t + round) % 7)];
              const text = t % 42 === 17 ? `I am the seer, I checked ${roster[1]} and they are a wolf` : `${who} ${LINES[(t + round) % LINES.length]}`;
              messages.push({ id: `h_${match}_${round}_${t}`, senderId: 'p0', senderName: 'Cyan', text, timestamp: Date.now() });
            }
            table.tick();
            await flush();
            mock.timers.tick(500);
            await flush();
          }
        }
        phase = 'night_wolves' as Phase;
        table.tick();
        for (let t = 0; t < 30; t++) {
          await flush();
          mock.timers.tick(500);
        }
      }
      for (const t of minds.thoughts) {
        thoughts++;
        see('thought', t.thinkEn ?? t.think);
        see('thought said', (t as { saidEn?: string; said?: string }).saidEn ?? (t as { said?: string }).said);
      }
      for (const mind of Object.values(minds.minds)) {
        for (const s of [...mind.suspects, ...mind.hunches]) see('reason', s.why);
        see('ballot reason', mind.vote?.why);
        for (const m of mind.memo) see('note', m);
      }
    }
    assert.ok(posted > 20 && thoughts > 20, `only ${posted} lines, ${thoughts} thoughts`);
    assert.deepEqual([...new Set(bad)].slice(0, 5), []);
  });

test('every question built for an English table says to write English; other tables are left as they were', () => {
  const players = [{ id: 'a', name: 'Đức Huy', alive: true }, { id: 'b', name: 'Thảo My', alive: true }, { id: 'c', name: 'Bảo Châu', alive: false }];
  const base = { round: 2, self: { id: 'a', name: 'Đức Huy', roleId: 'werewolf' as const }, players, chat: [] };
  const views: Array<Partial<BotAiView>> = [
    { kind: 'chat' },
    { kind: 'chat', after: { hook: 'x', winner: 'village', roles: { a: 'werewolf', b: 'villager', c: 'villager' }, ballots: [] } as never },
    { kind: 'chat', ghostChannel: true, self: { id: 'c', name: 'Bảo Châu', roleId: 'villager' } },
    { kind: 'chat', wolfChannel: true },
    { kind: 'chat', say: { line: 'x', to: 'b', heard: 'y' } as never },
    { kind: 'think' },
    { kind: 'vote' },
    { kind: 'vote', hear: [{ id: 'b', why: 'x' }], revote: { current: 'b' } as never },
    { kind: 'night', step: 'werewolf' },
  ];
  for (const v of views) {
    const system = (lang: 'vi' | 'en' | 'both') => buildBotAiPrompt({ ...base, ...v, lang } as BotAiView).system;
    assert.ok(system('en').endsWith(IN_ENGLISH), JSON.stringify(v));
    for (const lang of ['vi', 'both'] as const) assert.ok(!system(lang).includes(IN_ENGLISH), `${lang} ${JSON.stringify(v)}`);
  }
  // no two of the cast type alike
  const voices = Object.values(PERSONAS).map((x) => /types: (.*)$/.exec(x.en)?.[1]);
  assert.ok(voices.every(Boolean));
  assert.equal(new Set(voices).size, voices.length);
});

test('at an English table a line the model still wrote in Vietnamese is dropped, names and all else kept', () => {
  const players = [{ id: 'a', name: 'Đức Huy', alive: true }, { id: 'b', name: 'Tuấn Kiệt', alive: true }, { id: 'c', name: 'Cyan', alive: true }];
  const view = (kind: 'chat' | 'vote', lang: 'en' | 'vi') => ({ kind, lang, round: 1, self: { id: 'a', name: 'Đức Huy', roleId: 'villager' as const }, players, chat: [] }) as BotAiView;
  const said = (say: string, lang: 'en' | 'vi' = 'en') => (parseBotAiDecision(view('chat', lang), JSON.stringify({ say })) as { en?: string; vi?: string } | null)?.[lang];
  assert.equal(said('ohhh kiệt is so innocent it is kinda suspicious'), 'ohhh kiệt is so innocent it is kinda suspicious');
  assert.equal(said('Huy, why Tuấn Kiệt?'), 'Huy, why Tuấn Kiệt?');
  for (const line of ['kiệt, mình hơi nghi kiệt. quá sạch, nghe sao sao', "but 'linh tính' with nothing else still feels lazy"]) assert.equal(said(line), undefined, line);
  assert.equal(said('mình hơi nghi Kiệt', 'vi'), 'mình hơi nghi Kiệt');
  const vote = parseBotAiDecision(view('vote', 'en'), JSON.stringify({ ai: 'Tuấn Kiệt', vi: 'im quá nên nghi' })) as { target?: string; why?: string };
  assert.equal(vote.target, 'b');
  assert.doesNotMatch(vote.why ?? '', /im quá/);
});

test('a given name that is an English word is said in full at an English table, and still heard short', () => {
  const names = ['Thảo My', 'Tuấn Kiệt', 'Cu Bin', 'Đức Huy'];
  const en = shortNames(names, true);
  assert.deepEqual([...en.values()], ['Thảo My', 'Kiệt', 'Cu Bin', 'Huy']);
  assert.deepEqual([...shortNames(names).values()], ['My', 'Kiệt', 'Bin', 'Huy']);
  assert.equal(casualNames('why are u calling Thảo My a wolf', names, undefined, true), 'why are u calling Thảo My a wolf');
  assert.equal(casualNames('sao gọi Thảo My là sói', names), 'sao gọi My là sói');
  // what the model is shown is what it writes back
  const players = names.map((name, i) => ({ id: `p${i}`, name, alive: true }));
  const asked = (lang: 'en' | 'vi') => buildBotAiPrompt({ kind: 'vote', lang, round: 2, self: { id: 'p1', name: 'Tuấn Kiệt', roleId: 'villager' }, players, chat: [], votes: [{ voter: 'p0', target: 'p3' }] } as BotAiView).user;
  assert.match(asked('en'), /«Thảo My»/);
  assert.doesNotMatch(asked('en'), /«My»/);
  assert.match(asked('vi'), /«My»/);
  for (const typed of ['My why u vote me', 'why did u vote me, My?', 'My, explain']) assert.equal(askedSeats(typed, players)[0]?.seat.name, 'Thảo My', typed);
});
