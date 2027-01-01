// Every ready-made line used up (the AI silent late in a long match): a claim still goes up, and a bot that is
// asked or named still says something.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { passGate } from './testGate.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { createAIMatchBrain } from '../game/smartAI.ts';
import { emptyMinds } from '../game/botMind.ts';
import { turn } from './talkRig.ts';
import { newTable } from '../game/botTable.ts';
import { plainName } from '../game/botAi.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

/** Every template of botVoice.ts, as `table.used` holds them. */
const ALL = [...readFileSync(new URL('../game/botVoice.ts', import.meta.url), 'utf8').matchAll(/\[\s*'((?:[^'\\\n]|\\.)*)',\s*'/g)].map((m) => m[1]);
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const seeded = (seed: number) => {
  let s = seed * 7919 + 1;
  Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
};

test('Online: the Seer still claims, the bot it names still answers, and so does a bot the player asks', async () => {
  const real = Math.random;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  let claims = 0, named = 0, asked = 0;
  const silent: string[] = [];
  try {
    // seat ids are new each run: play until a Seer has caught a Wolf a few times
    for (let seed = 1; seed <= 30 && !(seed > 6 && claims > 1 && named > 0); seed++) {
      seeded(seed);
      const mgr = new RealtimeRoomManager();
      const code = `SPENT${seed}`;
      mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 10, timerConfig: { nightActionSec: 10, dayDiscussSec: 60, dayVoteSec: 30 } });
      mgr.fillBots(code, 'u_a');
      mgr.botAi = createOnlineBotAi({ ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => false, decide: async () => null } as never, rooms: mgr, onChange() {}, paceMs: (ms) => ms });
      const ids = mgr.getRoom(code)!.participants.map((p) => p.id);
      assert.ok(mgr.startMatch(code, 'u_a', { customRoles: Object.fromEntries(ids.map((id, i) => [id, i === 1 ? 'seer' : i === 2 || i === 3 ? 'werewolf' : 'villager'])) as never }).ok);
      const m = () => mgr.getMatchState(code)!;
      const chat = () => mgr.getRoom(code)!.chatMessages;
      let day = 0, at = 0, who = '', from = 0;
      for (let t = 0; t < 500 && m().phase !== 'game_over' && m().round <= 3; t++) {
        mock.timers.tick(1000);
        (mgr as any).markHere?.(code, 'u_a');
        mgr.tickRoom(code, Date.now());
        passGate(mgr, code);
        const table = m().botMinds?.table;
        if (table && (table.used?.length ?? 0) < ALL.length) table.used = [...(table.used ?? []), ...ALL];
        await flush();
        const me = m().players[0];
        if (m().phase === 'day_discussion' && m().round !== day) [day, at] = [m().round, t + 25];
        if (t === at && m().phase === 'day_discussion' && me.isAlive) {
          const bots = m().players.filter((p) => p.isAlive && p.isBot);
          const bot = bots[(seed + day) % bots.length];
          [who, from] = [bot.id, chat().length + 1];
          mgr.postChat(code, { id: `q${seed}_${day}`, senderId: 'u_a', senderName: 'Cyan', text: `${plainName(bot.name)} sao vote t?`, timestamp: Date.now(), isSystem: false, isGhost: false });
          mgr.botAi.poke(code);
        }
        if (who && t === at + 20) {
          if (m().phase !== 'night' && m().players.find((p) => p.id === who)?.isAlive) {
            asked++;
            if (!chat().slice(from).some((c) => c.senderId === who)) silent.push(`seed ${seed} day ${day}: asked`);
          }
          who = '';
        }
      }
      // a Seer that caught a Wolf speaks up that morning, and the Wolf it named answers
      const seer = m().players[1];
      const wolves = m().players.filter((p) => p.roleId === 'werewolf');
      const caught = wolves.find((w) => (m().botNightMemory?.[seer.id] ?? []).some((x) => x.includes(plainName(w.name))));
      if (!caught || m().round < 2) continue;
      const i = chat().findIndex((c) => c.senderId === seer.id && c.id.startsWith('bot_claim'));
      if (i < 0) { silent.push(`seed ${seed}: the Seer never claimed`); continue; }
      claims++;
      if (chat().slice(i + 1).some((c) => c.senderId === caught.id)) named++;
    }
  } finally {
    Math.random = real;
    mock.timers.reset();
  }
  assert.deepEqual(silent, []);
  assert.ok(claims > 0 && named > 0 && asked > 5, `claims ${claims}, named answering ${named}, asked ${asked}`);
});

test('Play with bots: the same', async () => {
  const real = [globalThis.fetch, Math.random] as const;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ solo: true }) })) as never;
    await refreshSoloAi(true);
    seeded(5);
    const names = ['Cyan', 'Bảo Trâm', 'Minh Khôi', 'Gia Bảo', 'Lan Anh', 'Tuấn Kiệt'];
    const roles = ['villager', 'seer', 'werewolf', 'villager', 'villager', 'werewolf'];
    const players = names.map((name, i) => ({ id: `p${i}`, name, roleId: roles[i] as RoleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
    const brain = createAIMatchBrain(players, 'random_dramatic', 'p0');
    brain.seerChecksByBot = { p1: { p2: 'wolf' } };
    brain.publicClaims.push({ speakerId: 'p1', claimedRole: 'seer', round: 2, targetId: 'p2', checkResult: 'wolf', unheard: true });
    const messages: ChatMessage[] = [];
    const minds = emptyMinds();
    minds.table = { ...newTable(), used: [...ALL] };
    const table = createSoloTable({
      matchId: () => 1, round: () => 2, lang: () => 'vi', phase: () => 'day_discussion' as never, players: () => players, messages: () => messages, votes: () => [],
      brain: () => brain, mayorId: () => null, mem: () => undefined, dayStartedAt: () => 1_700_000_000_000, endsAt: () => 0, minds: () => minds,
      post: (msg) => void messages.push(msg), vote: () => true, replyNth: () => 0, act: () => {}, ask: async () => null,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    table.seeds([{ delayMs: 500, speakerId: 'p1', speakerName: 'Bảo Trâm', text: '', claimedRole: 'seer', targetId: 'p2', checkResult: 'wolf' } as never], 0);
    const run = async (ms: number) => {
      for (let t = 0; t < ms; t += 500) {
        table.tick();
        await flush();
        mock.timers.tick(500);
      }
    };
    await run(30_000);
    const i = messages.findIndex((m) => m.senderId === 'p1' && m.id.startsWith('bot_claim'));
    assert.ok(i >= 0, 'the Seer never claimed');
    assert.ok(messages.slice(i + 1).some((m) => m.senderId === 'p2'), 'the Wolf it named said nothing');
    const from = messages.length;
    messages.push({ id: 'q1', senderId: 'p0', senderName: 'Cyan', text: 'Gia Bảo sao vote t?', timestamp: Date.now() } as never);
    await run(20_000);
    assert.ok(messages.slice(from + 1).some((m) => m.senderId === 'p3'), 'asked, and said nothing');
  } finally {
    globalThis.fetch = (async () => ({ ok: false })) as never;
    await refreshSoloAi(true);
    [globalThis.fetch, Math.random] = real;
    mock.timers.reset();
  }
});

// pressing the same bot again draws from its own small "pushed" pools: they run out first
async function pressed(asker: string) {
  const table = { ...newTable(), used: [...ALL] };
  const chat: Array<[string, string]> = [];
  const got: Array<{ line: string; late: number }> = [];
  for (let i = 0; i < 6; i++) {
    chat.push([asker, 'sao bà vote tui vậy?']);
    const { line, late } = await turn({ who: 'Đức Huy', asker, asked: 'sao bà vote tui vậy?', chat: [...chat], write: [''], table });
    got.push({ line, late });
    if (line) chat.push(['Đức Huy', line]);
  }
  return got;
}

test('a person pressing a bot six times with the model silent is answered every time; between bots silence stays', async () => {
  const person = await pressed('Tèo');
  // its own line, or, where the only one left is what it just typed, the turn goes to somebody else: never dropped
  assert.ok(person.every((x) => x.line || x.late === 1), JSON.stringify(person));
  assert.ok(person.filter((x) => x.line).length >= 4, JSON.stringify(person));
  const bots = await pressed('Linh');
  assert.ok(bots.some((x) => !x.line) && bots.every((x) => !x.late), JSON.stringify(bots));
});
