// Online: as long as a bot is in the channel, every line a player types is answered (village, pack, ghosts),
// whatever the AI does: off, slow, erroring, empty or hung.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createAiService, DEFAULT_AI_SETTINGS } from './aiService.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import type { BotAiView } from '../game/botAi.ts';
import { startPast } from './testGate.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

type Mode = 'off' | 'ok' | 'fail' | 'hang' | 'slow';
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

/** u_w human wolf, u_v human villager, bots: one wolf, seer, two villagers. Timers are mocked: `run` moves time. */
function setup(mode: Mode, roles: Partial<Record<'v', 'werewolf' | 'villager'>> = {}, budget = true) {
  const slow: Array<() => void> = [];
  const views: BotAiView[] = [];
  const ai = {
    invalidate() {},
    noteFallback() {},
    peek: () => mode !== 'off',
    warm: () => Promise.resolve(),
    chatAllowed: () => budget,
    decide(view: BotAiView): Promise<unknown> {
      // idle table talk is not what these tests count
      if (view.kind !== 'chat' || (!['Wendy', 'Vera'].includes(view.replyTo?.from ?? '') && !view.wolfChannel && !view.ghostChannel)) return Promise.resolve(null);
      views.push(view);
      const line = { kind: 'chat', vi: `trả lời ${views.length}`, en: `reply ${views.length}` };
      if (mode === 'ok') return Promise.resolve(line);
      if (mode === 'slow') return new Promise((r) => slow.push(() => r(line)));
      if (mode === 'hang') return new Promise(() => {});
      return Promise.resolve(null);
    },
  };
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
  const code = 'ANSWER';
  mgr.createOrJoinRoom(code, { id: 'u_w', name: 'Wendy', avatar: '🐺', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom(code, { id: 'u_v', name: 'Vera', avatar: '🙂', elo: 1500 });
  mgr.fillBots(code, 'u_w');
  const bots = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
  const [bw, bs, bv, bv2] = bots;
  assert.ok(startPast(mgr, code, 'u_w', { customRoles: { u_w: 'werewolf', u_v: roles.v ?? 'villager', [bw]: 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager' } }).ok);
  const m = () => mgr.getMatchState(code)!;
  m().botPackOpened = 1; // and so would the pack bot's opening line (packDay.test)
  let n = 0;
  const say = (sender: string, text: string, extra: { isWolf?: boolean; isGhost?: boolean } = {}) => {
    const id = `h${++n}`;
    const res = mgr.postChat(code, { id, senderId: sender, senderName: sender, text, timestamp: Date.now(), ...extra });
    assert.ok(res.ok, JSON.stringify(res));
    return id;
  };
  const chat = () => mgr.getRoom(code)!.chatMessages;
  /** Bot lines of one channel posted after line `id`. */
  const answers = (id: string, channel: 'main' | 'wolf' | 'ghost') =>
    chat()
      .slice(chat().findIndex((c) => c.id === id) + 1)
      // answers only: a bot's own table talk carries another id
      .filter((c) => c.senderId.startsWith('bot_') && /^bot_(reply|wolf|ghost)_/.test(c.id) && (c.isWolf ? 'wolf' : c.isGhost ? 'ghost' : 'main') === channel);
  const run = async (ms = 8000) => {
    for (let t = 0; t < ms; t += 500) {
      await flush();
      mock.timers.tick(500);
    }
    await flush();
  };
  const kill = (...ids: string[]) => ids.forEach((id) => (m().players.find((p) => p.id === id)!.isAlive = false));
  return { mgr, m, say, chat, answers, run, kill, views, slow, ai, bw, bs, bv, bv2 };
}

const withClock = (name: string, fn: () => Promise<void>) =>
  test(name, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    try {
      await fn();
    } finally {
      mock.timers.reset();
    }
  });

const CHANNELS = [
  ['village', 'main', {}],
  ['pack', 'wolf', { isWolf: true }],
  ['ghost', 'ghost', { isGhost: true }],
] as const;

/** One person can write in the channel. */
function open(t: ReturnType<typeof setup>, channel: 'main' | 'wolf' | 'ghost') {
  if (channel !== 'wolf') t.m().phase = 'day_discussion';
  if (channel === 'main') t.kill('u_v');
  if (channel === 'ghost') t.kill('u_w', t.bs, t.bv);
}

for (const [name, channel, flag] of CHANNELS) {
  for (const mode of ['off', 'ok', 'fail', 'hang'] as const) {
    withClock(`${name} channel, AI ${mode}: ten lines in one night or day, ten answered`, async () => {
      const t = setup(mode);
      open(t, channel);
      for (let i = 0; i < 10; i++) {
        const id = t.say('u_w', `mình nói câu số ${i} nè`, flag);
        await t.run(mode === 'hang' ? 30_000 : 8000);
        assert.ok(t.answers(id, channel).length >= 1, `line ${i} got no answer`);
      }
      const lines = t.chat().filter((c) => c.senderId.startsWith('bot_') && c.senderId !== 'u_w').map((c) => c.text);
      lines.forEach((line, i) => assert.notEqual(line, lines[i - 1], `same canned line twice in a row: ${t.chat().slice(-30).map((c) => `${c.id.slice(0, 14)}=${c.text}`).join(' / ')}`));
    });
  }

  withClock(`${name} channel: lines sent while a bot is still thinking get one answer, to the last`, async () => {
    const t = setup('slow');
    open(t, channel);
    t.say('u_w', 'câu đầu', flag);
    await t.run(2000);
    const first = t.views.length;
    assert.ok(first >= 1);
    t.say('u_w', 'câu hai', flag);
    t.say('u_w', 'câu ba', flag);
    const last = t.say('u_w', 'CUỐI CÙNG', flag);
    await t.run(2000);
    assert.equal(t.views.length, first, 'one turn at a time');
    for (const release of t.slow.splice(0)) release();
    await t.run(4000);
    // the village answers with one to three bots a turn, a hidden channel always with the same number
    if (channel === 'main') assert.ok(t.views.length > first && t.views.length <= first + 3, `the burst is one turn: ${t.views.length - first}`);
    else assert.equal(t.views.length, first * 2, 'the burst is one turn');
    for (const release of t.slow.splice(0)) release();
    await t.run(4000);
    assert.ok(t.answers(last, channel).length >= 1);
  });
}

withClock('village: the phase turning while a bot thinks does not swallow the answer', async () => {
  const t = setup('slow');
  t.m().phase = 'day_voting';
  const id = t.say('u_v', 'mọi người nghĩ sao?');
  await t.run(2000);
  t.m().phase = 'night';
  for (const release of t.slow.splice(0)) release();
  await t.run(4000);
  assert.ok(t.answers(id, 'main').length >= 1);
});

withClock('village: the bot that was answering got lynched, another one answers', async () => {
  const t = setup('slow');
  t.m().phase = 'day_discussion';
  const id = t.say('u_v', 'ai vậy?');
  await t.run(2000);
  t.kill(t.views[0].self.id);
  for (const release of t.slow.splice(0)) release();
  await t.run(4000);
  const [line] = t.answers(id, 'main');
  assert.ok(line);
  assert.notEqual(line.senderId, t.views[0].self.id);
});

/** Two people can write in the channel. */
function openFor2(channel: 'main' | 'wolf' | 'ghost', mode: Mode = 'ok') {
  const t = setup(mode, channel === 'wolf' ? { v: 'werewolf' } : {});
  if (channel !== 'wolf') t.m().phase = 'day_discussion';
  if (channel === 'ghost') t.kill('u_w', 'u_v', t.bs, t.bv);
  return t;
}

for (const [name, channel, flag] of CHANNELS) {
  withClock(`${name} channel, two people: talk between them is left alone until they fall silent for 8 s`, async () => {
    const t = openFor2(channel);
    t.say('u_w', 'mình thấy trời đẹp', flag);
    await t.run(6000);
    t.say('u_v', 'ừ đẹp thật', flag);
    await t.run(6000);
    const last = t.say('u_w', 'đi ăn không', flag);
    await t.run(7000);
    assert.equal(t.views.length, 0, `no bot butts in: ${JSON.stringify(t.views.map((v) => [v.kind, v.ghostChannel, v.wolfChannel, v.replyTo?.text]))} ${t.chat().slice(-5).map((c) => `${c.id}=${c.text}`).join(' / ')}`);
    await t.run(2000);
    assert.equal(t.answers(last, channel).length, 1, 'then one bot, once');
    assert.equal(t.views.length, 1);
  });

  withClock(`${name} channel, two people: a question or a bot's name is answered at once, by one bot`, async () => {
    const t = openFor2(channel);
    const bot = t.m().players.find((p) => p.id === (channel === 'ghost' ? t.bs : t.bw))!.name.replace(' (Bot)', '');
    for (const line of ['ai đáng nghi nhỉ', 'sao giờ?', `${bot} ơi`]) {
      const id = t.say('u_w', line, flag);
      t.say('u_v', 'ừm', flag);
      await t.run(2000);
      assert.equal(t.answers(id, channel).length, 1, line);
    }
  });
}

for (const [people, expected] of [[1, 1], [2, 0]] as const) {
  withClock(`after the match, ${people} person(s) in the room, AI off: ${expected ? 'a bot answers' : 'the bots stay out'}`, async () => {
    // with AI on nothing ready-made is said after the match (see below)
    const t = setup('off');
    t.m().phase = 'game_over';
    if (people === 1) {
      t.mgr.withLive('ANSWER', (room) => {
        room.participants.find((p) => p.id === 'u_v')!.connected = false;
        return false;
      });
    }
    const id = t.say('u_w', 'ván hay ghê, ai là sói vậy?');
    await t.run(12_000);
    assert.equal(t.answers(id, 'main').length, expected);
    assert.equal(t.views.length, 0, 'their in-match prompts know nothing of the result');
  });
}

withClock('after the match with AI on, no ready-made line answers: that path never asks the model', async () => {
  const t = setup('ok');
  t.m().phase = 'game_over';
  t.mgr.withLive('ANSWER', (room) => {
    room.participants.find((p) => p.id === 'u_v')!.connected = false;
    return false;
  });
  const id = t.say('u_w', 'ván hay ghê, ai là sói vậy?');
  await t.run(20_000);
  assert.equal(t.answers(id, 'main').length, 0);
});

withClock('village: a line a bot gets to after dark is answered with a canned line, never by the AI', async () => {
  const t = openFor2('main');
  const id = t.say('u_v', 'mai tính tiếp nha');
  await t.run(2000);
  t.m().phase = 'night';
  await t.run(8000);
  assert.equal(t.views.length, 0);
  assert.equal(t.answers(id, 'main').length, 1);
});

withClock('a match that has spent its chat share answers with canned lines', async () => {
  const t = setup('ok', {}, false);
  open(t, 'main');
  const id = t.say('u_w', 'ai đáng nghi?');
  await t.run(3000);
  assert.equal(t.views.length, 0);
  assert.equal(t.answers(id, 'main').length, 1);
});

test('chat answers stop at 60% of the per-match AI limit; night moves and votes keep the rest', async () => {
  const ai = createAiService({
    source: {
      claim: async (w) => ({ ok: true, granted: w, count: w, dailyLimit: 500, settings: { ...DEFAULT_AI_SETTINGS, enabled: true, online: true, perMatchLimit: 10 } }),
      reportCall: () => {},
      reportError: () => {},
    },
    runWorkersAi: async () => ({ response: '{}' }),
  });
  await ai.warm();
  for (let i = 0; i < 6; i++) {
    assert.equal(ai.chatAllowed('m'), true, `call ${i}`);
    await ai.acquire('online', 'm');
  }
  assert.equal(ai.chatAllowed('m'), false);
  assert.equal(ai.chatAllowed('other'), true);
  assert.ok('c' in (await ai.acquire('online', 'm')), 'the rest of the limit is still there for the game');
});

withClock('a throw does not forget which line was answered: a restarted bot driver stays quiet about yesterday', async () => {
  const t = setup('ok');
  t.m().phase = 'day_discussion';
  const id = t.say('u_v', `${t.m().players.find((p) => p.id === t.bv)!.name} nghĩ sao?`);
  await t.run();
  assert.equal(t.answers(id, 'main').length, 1);
  t.m().round = 2;
  t.mgr.botAi!.onProp!(t.mgr.getRoom('ANSWER')!.code, { id: 'p1', fromPlayerId: 'u_v', targetPlayerId: t.bv, propType: 'tomato', timestamp: Date.now() } as never);
  await t.run();
  const before = t.chat().length;
  // the Durable Object wakes with nothing in memory
  t.mgr.botAi = createOnlineBotAi({ ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true, decide: (v: BotAiView) => Promise.resolve(v.replyTo?.from === 'Vera' ? { kind: 'chat', vi: 'lại nữa', en: 'again' } : null) } as never, rooms: t.mgr, onChange() {} });
  t.mgr.botAi.poke('ANSWER');
  await t.run();
  assert.deepEqual(t.chat().slice(before).filter((c) => c.text === 'lại nữa'), []);
});

withClock('with nobody on the line the bots play on from their script: the model is not asked', async () => {
  const t = setup('ok');
  let calls = 0;
  const decide = t.ai.decide.bind(t.ai);
  t.ai.decide = (view) => (calls++, decide(view));
  let now = Date.now();
  const play = async (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      t.mgr.tickRoom('ANSWER', (now += 10_000));
      await t.run(1000);
    }
  };
  Object.assign(t.m(), { phase: 'day_discussion', gate: undefined, phaseEndsAt: now + 600_000 });
  t.say('u_v', 'mọi người nghĩ sao');
  await t.run();
  assert.ok(calls > 0, 'the table never asked anything: this proves nothing');
  for (const id of ['u_w', 'u_v']) t.mgr.leaveRoom('ANSWER', id, { isDisconnect: true, now });
  await t.run(20_000);
  const before = calls;
  Object.assign(t.m(), { phase: 'day_discussion', phaseEndsAt: now + 600_000 });
  t.say('u_v', 'còn ai không'); // a line that would be answered, were anyone there to read it
  await t.run();
  await play(25);
  assert.equal(calls, before, `${calls - before} calls for an empty table`);
});
