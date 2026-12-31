// An ordinary line typed at the table must not freeze the room: it is read with patterns that once backtracked for
// longer than anybody waits. Measured in CPU time, so a busy machine does not fail it.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { aimedSeats } from '../game/autoGM.ts';
import { buildBotAiPrompt, sanitizeBotAiView } from '../game/botAi.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { createAdminApi } from './adminApi.ts';
import { createAiService, createLocalAiSource } from './aiService.ts';
import { MemoryStateStore } from './stateStore.ts';
import { misremembers, recallOf } from '../game/botRecall.ts';
import { shortNames } from '../game/botVoice.ts';
import { startPast } from './testGate.ts';

const NAMES = ['Minh Khôi', 'Bảo Trâm', 'Tuấn Kiệt', 'Hoàng Nam', 'Gia Bảo', 'Lan Anh', 'Thảo Vy'];
const upTo400 = (word: string) => `${word} `.repeat(400).slice(0, 400);
const LINES = {
  names: 'Minh Khôi Bảo Trâm Tuấn Kiệt Hoàng Nam ghê',
  oi: upTo400('ơi'),
  mnOi: upTo400('mn ơi'),
  nhanha: 'nhanha'.repeat(70).slice(0, 400),
  biteNhanha: `cắn ${'nhanha'.repeat(70)}`.slice(0, 399) + 'x',
};
const spent = async (work: () => unknown) => {
  const from = process.cpuUsage();
  await work();
  const { user, system } = process.cpuUsage(from);
  return (user + system) / 1000;
};

test('Online: an awkward line in the village chat, to the pack or among the dead is read at once', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 });
  try {
    let n = 0;
    // (the first line of all pays for compiling the patterns, which is not what is measured)
    for (const [label, text] of [['warm', 'thôi ngủ đi'], ...Object.entries(LINES)]) {
      for (const channel of ['village', 'pack', 'dead'] as const) {
        const mgr = new RealtimeRoomManager();
        mgr.rng = () => 0;
        mgr.botAi = createOnlineBotAi({ ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: async () => {}, chatAllowed: () => true, decide: async () => null } as never, rooms: mgr, onChange() {} });
        const code = `SLOW${++n}`;
        mgr.createOrJoinRoom(code, { id: 'h', name: 'Huy', avatar: '🐺', elo: 1500 }, { villageSize: 8 });
        mgr.fillBots(code, 'h');
        const bots = mgr.getRoom(code)!.participants.filter((p) => p.isBot);
        bots.forEach((p, k) => (p.name = `${NAMES[k]} (Bot)`));
        const customRoles = Object.fromEntries([['h', 'werewolf'], ...bots.map((p, k) => [p.id, k === 0 ? 'werewolf' : 'villager'])]);
        assert.ok(startPast(mgr, code, 'h', { customRoles }).ok);
        const m = () => mgr.getMatchState(code)!;
        if (channel !== 'pack') m().phase = 'day_discussion';
        if (channel === 'dead') for (const id of ['h', bots[1].id, bots[2].id]) m().players.find((p) => p.id === id)!.isAlive = false;
        const ms = await spent(async () => {
          const flag = channel === 'pack' ? { isWolf: true } : channel === 'dead' ? { isGhost: true } : {};
          const res = mgr.postChat(code, { id: `s${n}`, senderId: 'h', senderName: 'Huy', text, timestamp: Date.now() + 10, ...flag });
          assert.ok(res.ok, `${label} ${channel}: ${JSON.stringify(res)}`);
          for (let t = 0; t < 8; t++) {
            for (let i = 0; i < 5; i++) await Promise.resolve();
            mock.timers.tick(1000);
            mgr.tickRoom(code, Date.now());
          }
          if (channel === 'pack') mgr.tickRoom(code, m().phaseEndsAt + 1);
        });
        // (the table stops with nobody on the line: its timers would keep the test process up)
        for (const p of mgr.getRoom(code)!.participants) p.connected = false;
        m().phase = 'game_over';
        // (eight seconds of a table are played out inside that)
        if (label !== 'warm') assert.ok(ms < 200, `${label} ${channel}: ${Math.round(ms)} ms of CPU`);
      }
    }
  } finally {
    mock.timers.reset();
  }
});

test('Solo: the same lines through /api/ai/solo, as far as the prompt', async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { enabled: true, solo: true, model: 'm', dailyLimit: 5000, perMatchLimit: 500 });
  const aiSource = createLocalAiSource(store);
  // (the provider is not called: building the prompt is what reads the chat)
  let built = 0;
  const ai = { ...createAiService({ source: aiSource }), decide: async (view: Parameters<typeof buildBotAiPrompt>[0]) => (buildBotAiPrompt(view), built++, null) };
  const api = createAdminApi({ store, getSessionSecret: async () => 'test-secret-0123456789abcdef', aiSource, ai: ai as never, workersAiAvailable: false, verifyGoogleToken: async () => null, now: () => 1_700_000_000_000, withAccountsLock: (fn) => fn() });
  const players = ['Huy', ...NAMES].map((name, i) => ({ id: `p${i}`, name, alive: true }));
  for (const [label, text] of [['warm', 'thôi ngủ đi'], ...Object.entries(LINES)]) {
    const view = { kind: 'chat', lang: 'vi', round: 1, self: { id: 'p1', name: 'Minh Khôi', roleId: 'villager' }, players, chat: [{ from: 'Huy', text }], replyTo: { from: 'Huy', text } };
    assert.ok(sanitizeBotAiView(view), 'the view is a good one');
    const ms = await spent(() => api.handle(new Request('http://x/api/ai/solo', { method: 'POST', body: JSON.stringify({ view, replyN: 0 }) }), '/api/ai/solo', 'POST', '1.1.1.1'));
    if (label !== 'warm') assert.ok(ms < 200, `${label}: ${Math.round(ms)} ms of CPU`);
  }
  assert.equal(built, Object.keys(LINES).length + 1, 'every line reached the prompt');
});

test('the words that may stand after a verb are still the same ones', () => {
  const verbs = () => /treo|can/g;
  const seats = (line: string) => aimedSeats(line, ['Tuấn Kiệt', 'Thảo Vy'], verbs()).seats;
  for (const line of ['Kiệt treo đi', 'Kiệt treo đi mọi người', 'Kiệt treo nhaaa', 'Kiệt treo đi anh em']) assert.deepEqual(seats(line), [0], line);
  for (const line of ['Kiệt treo nhanh lên', 'Kiệt treo ai cũng được']) assert.deepEqual(seats(line), [], line);
});

test('a quoted line of one word over and over is looked up at once', async () => {
  const known = { names: [['p0', 'Tuấn Kiệt'], ['p1', 'Lan Anh']] as Array<[string, string]>, rounds: [] };
  const said = [{ senderId: 'p0', text: 'ha '.repeat(90) }, { senderId: 'p1', text: 'ha '.repeat(60) }];
  const r = recallOf({ known }, 'p1', 2, shortNames, { said })!;
  // (fourteen words: enough to take seconds where the words were looked for by backtracking)
  for (const line of [`Kiệt nói ${'ha '.repeat(14)}xong`, `câu ${'ha '.repeat(14)}xong đó m nói mà`, `t có nói ${'ha '.repeat(14)}xong đâu`]) {
    const ms = await spent(() => misremembers(line, r));
    assert.ok(ms < 200, `${line.slice(0, 20)}: ${Math.round(ms)} ms of CPU`);
  }
});
