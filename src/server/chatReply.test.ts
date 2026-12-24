// Online: as long as a bot is in the channel, every line a player types is answered (village, pack, ghosts),
// whatever the AI does: off, slow, erroring, empty or hung.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import type { BotAiView } from '../game/botAi.ts';

type Mode = 'off' | 'ok' | 'fail' | 'hang' | 'slow';
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

/** u_w human wolf, u_v human villager, bots: one wolf, seer, two villagers. Timers are mocked: `run` moves time. */
function setup(mode: Mode) {
  const slow: Array<() => void> = [];
  const views: BotAiView[] = [];
  const ai = {
    invalidate() {},
    noteFallback() {},
    peek: () => mode !== 'off',
    warm: () => Promise.resolve(),
    decide(view: BotAiView): Promise<unknown> {
      if (view.kind !== 'chat') return Promise.resolve(null);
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
  assert.ok(mgr.startMatch(code, 'u_w', { customRoles: { u_w: 'werewolf', u_v: 'villager', [bw]: 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager' } }).ok);
  const m = () => mgr.getMatchState(code)!;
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
    chat().slice(chat().findIndex((c) => c.id === id) + 1).filter((c) => c.senderId.startsWith('bot_') && (c.isWolf ? 'wolf' : c.isGhost ? 'ghost' : 'main') === channel);
  const run = async (ms = 8000) => {
    for (let t = 0; t < ms; t += 500) {
      await flush();
      mock.timers.tick(500);
    }
    await flush();
  };
  const kill = (...ids: string[]) => ids.forEach((id) => (m().players.find((p) => p.id === id)!.isAlive = false));
  return { mgr, m, say, chat, answers, run, kill, views, slow, bw, bs, bv, bv2 };
}

const withClock = (name: string, fn: () => Promise<void>) =>
  test(name, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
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

function open(t: ReturnType<typeof setup>, channel: 'main' | 'wolf' | 'ghost') {
  if (channel !== 'wolf') t.m().phase = 'day_discussion';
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
      lines.forEach((line, i) => assert.notEqual(line, lines[i - 1], 'same canned line twice in a row'));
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
    assert.equal(t.views.length, first * 2, 'the burst is one turn');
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
