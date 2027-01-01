// The Wolves' side with the brain playing: every line under a bot Wolf's name is its own, its ballot is its own,
// and a person in the pack who has not picked is covered by a bot Wolf's head, not by the script.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { passGate } from './testGate.ts';
import { buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { ABSTAIN } from '../game/botAi.ts';

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
const short = (name: string) => name.replace(/^Bot |\s*\(.*\)/g, '');

/** A table of twelve with the person a Wolf; `decide` is the model. Calls `fn` once it stands, on mock time. */
async function wolfTable(decide: (v: BotAiView, t: Table) => unknown, fn: (t: Table) => Promise<void>, lang?: 'en', allowed: (reserve: number) => boolean = () => true) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const real = Math.random;
  try {
    for (let seed = 1; seed < 60; seed++) {
      let s = seed * 7919;
      Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
      const mgr = new RealtimeRoomManager();
      const code = `W${seed}AAA`;
      mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500, lang }, { villageSize: 12, timerConfig: { nightActionSec: 25, dayDiscussSec: 20, dayVoteSec: 60 } });
      mgr.fillBots(code, 'u_a');
      const t = {} as Table;
      mgr.botAi = createOnlineBotAi({ rooms: mgr, onChange: (_c: string, what: { typing?: { playerId: string; channel: string; ms: number } }) => void (what.typing && t.typing.push({ ...what.typing, at: Date.now() })), paceMs: (ms) => ms, ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: (_k: unknown, _n = 0, _share = 1, reserve = 0) => allowed(reserve), decide: async (v: BotAiView) => decide(v, t) } as never });
      assert.ok(mgr.startMatch(code, 'u_a').ok);
      const m = () => mgr.getMatchState(code)!;
      const me = m().players.find((p) => p.id === 'u_a')!;
      const bots = m().players.filter((p) => p.isBot && p.roleId === 'werewolf');
      if (me.roleId !== 'werewolf' || !bots.length) continue;
      Object.assign(t, {
        mgr, code, m, bots,
        typing: [] as Table['typing'],
        prey: () => m().players.filter((p) => p.isAlive && p.roleId !== 'werewolf'),
        say: (text: string, isWolf = true) => {
          mgr.postChat(code, { id: `q${Date.now()}`, senderId: 'u_a', senderName: 'Cyan', text, timestamp: Date.now(), isSystem: false, isGhost: false, ...(isWolf ? { isWolf: true } : {}) });
          mgr.botAi!.poke(code);
        },
        step: async (seconds = 1) => {
          for (let i = 0; i < seconds; i++) {
            mock.timers.tick(1000);
            (mgr as any).markHere?.(code, 'u_a');
            mgr.tickRoom(code, Date.now());
            passGate(mgr, code);
            await flush();
          }
        },
        until: async (ok: () => boolean) => {
          for (let i = 0; i < 300 && !ok(); i++) await t.step();
          assert.ok(ok(), 'the match never got there');
        },
        wolfLines: () => mgr.getRoom(code)!.chatMessages.filter((c) => c.isWolf && c.senderId !== 'u_a'),
      } satisfies Table);
      return await fn(t);
    }
    assert.fail('no seed seats the person as a Wolf');
  } finally {
    Math.random = real;
    mock.timers.reset();
  }
}
interface Table {
  mgr: RealtimeRoomManager;
  code: string;
  m: () => NonNullable<ReturnType<RealtimeRoomManager['getMatchState']>>;
  bots: Array<{ id: string; name: string }>;
  prey: () => Array<{ id: string; name: string }>;
  say: (text: string, isWolf?: boolean) => void;
  step: (seconds?: number) => Promise<void>;
  until: (ok: () => boolean) => Promise<void>;
  wolfLines: () => Array<{ senderId: string; text: string }>;
  typing: Array<{ playerId: string; channel: string; ms: number; at: number }>;
}
const ballot = (t: Table, id: string) => t.m().dayVotes.find((v) => v.voterId === id)?.targetId;

test('Online: no line under a bot Wolf is the code\'s, and what is asked of the pack may move its ballot, on its own say', async () => {
  let move = '';
  await wolfTable(
    (v, t) => {
      if (v.kind !== 'chat') return null;
      if (v.wolfChannel) {
        if (v.facts?.phase !== 'day_voting' || !move) return { kind: 'chat', vi: 'để t coi đã' };
        const p = buildBotAiPrompt(v).user;
        assert.match(p, /Phiếu của bạn: /);
        return parseBotAiDecision(v, JSON.stringify({ say: 'ừ thì đổi', vote: t.prey()[1].name }));
      }
      // its own ballot, on a turn of the day
      if (v.facts?.phase === 'day_voting' && t.bots.some((b) => b.id === v.self.id)) return { kind: 'chat', vi: 'ừ', vote: t.prey()[0].id };
      return { kind: 'chat', quiet: true };
    },
    async (t) => {
      const [wolf] = t.bots;
      await t.until(() => t.m().phase === 'day_voting' && t.bots.every((b) => ballot(t, b.id) !== undefined));
      // "t vote X" said in the pack, then a ballot elsewhere: nothing is said for it
      const first = t.prey()[0];
      assert.equal(ballot(t, wolf.id), first.id);
      move = t.prey()[1].id;
      t.say(`vote ${short(t.prey()[1].name)} đi mấy đứa`);
      await t.until(() => t.m().phase !== 'day_voting' || t.bots.every((b) => ballot(t, b.id) === move));
      assert.equal(t.m().phase, 'day_voting', 'the vote closed with the pack\'s ballots unmoved');
      await t.step(4);
      const lines = t.wolfLines().map((c) => c.text);
      assert.ok(lines.length && lines.every((x) => x === 'để t coi đã' || x === 'ừ thì đổi'), lines.join(' | '));
    },
  );
});

test('Online: with calls left but kept for ballots and nights, the pack channel takes no stock line', async () => {
  await wolfTable(
    () => null,
    async (t) => {
      await t.until(() => t.m().phase === 'day_discussion');
      t.say('tính sao đây mấy đứa');
      await t.step(15);
      assert.deepEqual(t.wolfLines().map((c) => c.text), []);
    },
    undefined,
    // anything that must leave calls behind is refused: talk, never a ballot or a night move
    (reserve) => reserve === 0,
  );
});

test('Online, an English room: nothing prepared under a bot Wolf\'s name, and what is typed moves no ballot for it', async () => {
  const views: BotAiView[] = [];
  await wolfTable(
    (v, t) => {
      if (v.kind !== 'chat') return null;
      views.push(v);
      if (v.wolfChannel) return { kind: 'chat', vi: 'let me see' };
      if (v.facts?.phase === 'day_voting' && t.bots.some((b) => b.id === v.self.id)) return { kind: 'chat', vi: 'hm', vote: t.prey()[0].id };
      return { kind: 'chat', quiet: true };
    },
    async (t) => {
      const [wolf] = t.bots;
      t.say('who do we bite?');
      await t.step(6);
      await t.until(() => t.m().phase === 'day_voting' && ballot(t, wolf.id) !== undefined);
      const held = ballot(t, wolf.id);
      assert.equal(held, t.prey()[0].id);
      t.say(`vote ${short(t.prey()[1].name)}, everyone`);
      await t.step(12);
      const lines = t.wolfLines().map((c) => c.text);
      assert.ok(views.some((v) => v.wolfChannel && v.lang === 'en'), 'no head heard the pack channel');
      assert.deepEqual(lines.filter((x) => x !== 'let me see'), []);
      if (t.m().phase === 'day_voting') assert.equal(ballot(t, wolf.id), held, 'the ballot moved on the person\'s word');
    },
    'en',
  );
});

test('Online: a pack reply casts no first ballot, which would show a Wolf voting ahead of the village; it moves one already cast', async () => {
  let move = '';
  await wolfTable(
    (v, t) => {
      if (v.kind !== 'chat') return null;
      if (v.wolfChannel) return move ? { kind: 'chat', vi: 'ừ', vote: move } : { kind: 'chat', quiet: true };
      // its first ballot only: a later turn of its own that votes again would be its own change of mind
      if (v.facts?.phase === 'day_voting' && !v.myVote && t.bots.some((b) => b.id === v.self.id)) return { kind: 'chat', vi: 'ừ', vote: t.prey()[0].id };
      return { kind: 'chat', quiet: true };
    },
    async (t) => {
      const [wolf] = t.bots;
      await t.until(() => t.m().phase === 'day_voting');
      assert.equal(ballot(t, wolf.id), undefined);
      move = t.prey()[1].id;
      const before = t.wolfLines().length;
      t.say('vote nó đi mấy đứa');
      for (let i = 0; i < 20 && t.wolfLines().length === before; i++) await t.step();
      assert.ok(t.wolfLines().length > before, 'no reply in the pack');
      assert.equal(ballot(t, wolf.id), undefined, 'the reply cast its first ballot');
      await t.until(() => ballot(t, wolf.id) !== undefined);
      move = t.prey()[2].id;
      t.say('đổi qua đứa khác đi');
      await t.until(() => ballot(t, wolf.id) === move);
    },
  );
});

test('Online: a person of the pack who has not picked is covered by a bot Wolf\'s head while the step can still use its answer', async () => {
  const asked: Array<{ self: string; left: number }> = [];
  let choice = '';
  await wolfTable(
    (v, t) => {
      if (v.kind !== 'night' || v.step !== 'werewolf') return null;
      asked.push({ self: v.self.id, left: Math.round((t.m().phaseEndsAt - Date.now()) / 1000) });
      choice = t.prey().at(-1)!.id;
      return { kind: 'night', step: 'werewolf', target: choice };
    },
    async (t) => {
      await t.until(() => t.m().phase === 'night' && t.m().nightSchedule[t.m().nightStepIndex]?.key === 'werewolf');
      await t.until(() => t.m().nightSchedule[t.m().nightStepIndex]?.key !== 'werewolf' || t.m().phase !== 'night');
      assert.equal(asked.length, 1);
      assert.ok(asked[0].left >= 13 && asked[0].left <= 22, `asked with ${asked[0].left}s left`);
      assert.ok(t.bots.some((b) => b.id === asked[0].self));
      assert.equal(t.m().nightActions.wolfTargetId, choice);
    },
  );
});

test('Online: the person\'s own pick stands over the head\'s', async () => {
  await wolfTable(
    (v, t) => (v.kind === 'night' && v.step === 'werewolf' ? { kind: 'night', step: 'werewolf', target: t.prey().at(-1)!.id } : null),
    async (t) => {
      await t.until(() => t.m().phase === 'night' && t.m().nightSchedule[t.m().nightStepIndex]?.key === 'werewolf');
      await t.until(() => t.m().phaseEndsAt - Date.now() <= 8000);
      assert.equal(t.m().nightActions.wolfTargetId, t.prey().at(-1)!.id);
      const mine = t.prey()[0].id;
      assert.ok(t.mgr.submitNightAction(t.code, 'u_a', { actionType: 'wolf_bite', targetId: mine }).ok);
      assert.equal(t.m().nightActions.wolfTargetId, mine);
    },
  );
});

test('a restart drops the seats marked as writing, and asks again for a night step that was never answered', async () => {
  const asked: string[] = [];
  await wolfTable(
    (v) => {
      if (v.kind !== 'night' || v.step === 'werewolf') return null;
      asked.push(v.step!);
      return new Promise(() => {}); // lost with the process
    },
    async (t) => {
      await t.until(() => asked.length > 0);
      (t.m().botMinds!.talk as unknown) = { day: 1, seen: [], queue: [], busy: { x: { bot: 'x', at: Date.now() } }, had: {}, spoke: 0, free: 0, last: [] };
      const snap = structuredClone(t.mgr.exportSnapshot(t.code)!);
      const next = new RealtimeRoomManager();
      const again: string[] = [];
      next.botAi = createOnlineBotAi({ rooms: next, onChange() {}, paceMs: (ms) => ms, ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true, decide: async (v: BotAiView) => (v.kind === 'night' && again.push(v.step!), null) } as never });
      next.importAllSnapshots([snap]);
      assert.deepEqual(next.getMatchState(t.code)!.botMinds!.talk!.busy, {});
      next.createOrJoinRoom(t.code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }); // back on the line
      next.botAi.poke(t.code);
      await flush();
      mock.timers.tick(9_000);
      await flush();
      assert.ok(again.includes(asked[0]), `the ${asked[0]} step was not asked again`);
    },
  );
});

test('a reload while a bot is thinking: within ten seconds another bot has a turn, and it speaks', async () => {
  const lost: string[] = [];
  const asked: string[] = [];
  await wolfTable(
    (v) => (v.kind === 'chat' && v.turn ? (lost.push(v.self.id), new Promise(() => {})) : null),
    async (t) => {
      await t.until(() => t.m().phase === 'day_discussion' && Object.values(t.m().botMinds?.talk?.busy ?? {}).some((r: any) => r.asking));
      const snap = structuredClone(t.mgr.exportSnapshot(t.code)!);
      const next = new RealtimeRoomManager();
      next.botAi = createOnlineBotAi({ rooms: next, onChange() {}, paceMs: () => 0, ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true, decide: async (v: BotAiView) => (v.kind === 'chat' && v.turn ? (asked.push(v.self.id), { kind: 'chat', vi: 't nghe nè', en: 'here' }) : null) } as never });
      next.importAllSnapshots([snap]);
      next.createOrJoinRoom(t.code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 });
      const spoke = () => next.getRoom(t.code)!.chatMessages.some((c) => c.text === 't nghe nè');
      // a turn within ten seconds, its line within twenty
      for (let i = 0; i < 20; i++) {
        if (i === 10) assert.ok(asked.some((id) => !lost.includes(id)), 'no other bot had a turn');
        mock.timers.tick(1000);
        (next as any).markHere?.(t.code, 'u_a');
        next.tickRoom(t.code, Date.now());
        passGate(next, t.code);
        await flush();
      }
      assert.ok(spoke(), 'nobody spoke');
    },
  );
});

const players = ['Đức Anh', 'Tuấn Kiệt', 'Minh Khôi', 'Cyan'].map((name, i) => ({ id: `p${i}`, name, alive: true }));
const voting = { kind: 'chat', lang: 'vi', round: 2, self: { id: 'p2', name: 'Minh Khôi', roleId: 'werewolf' }, pack: ['p2'], players, chat: [], seed: 's', turn: { why: 'vote' }, facts: { phase: 'day_voting', deaths: [], rounds: [] }, wolfTalk: [{ from: 'Cyan', text: 'vote Kiệt đi' }] } as unknown as BotAiView;

test('a blank ballot and a seat written the Game Master\'s way are read', () => {
  const read = (vote: string) => (parseBotAiDecision(voting, JSON.stringify({ say: '', vote })) as { vote?: string } | null)?.vote;
  for (const blank of ['trắng', 'bỏ phiếu trắng', 'Phiếu trắng.', 'Lửa Trại', 'Lửa Trại (Phiếu Trắng)', 'bo_phieu_trang', 'phiếu trống']) assert.equal(read(blank), ABSTAIN, blank);
  assert.equal(read('Cyan (#5)'), 'p3');
  assert.equal(read('Tuấn Kiệt (#2)'), 'p1');
  assert.equal(read('giữ nguyên'), undefined);
});

test('Solo server: a Wolf\'s turn by day keeps what the pack said', () => {
  assert.match(buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(voting)))!).user, /vote Kiệt đi/);
});

for (const said of ['ừ cắn nó', ''])
  test(`Online: a person writing to the pack sees a Wolf typing as it starts to think, and ${said ? 'the line follows' : 'the dots come down when it stays quiet'}`, async () => {
    await wolfTable(
      (v) => (v.kind === 'chat' && v.wolfChannel ? new Promise((r) => setTimeout(() => r(said ? { kind: 'chat', vi: said, en: said } : { kind: 'chat', quiet: true }), 9000)) : null),
      async (t) => {
        await t.until(() => t.m().phase === 'day_discussion');
        t.typing.length = 0;
        const before = t.wolfLines().length;
        t.say('tụi mình cắn ai đây');
        await t.step(3);
        const up = t.typing.find((x) => x.channel === 'wolf' && x.ms > 0);
        assert.ok(up, 'no dots while it thinks');
        assert.equal(t.wolfLines().length, before);
        await t.step(12);
        if (said) assert.ok(t.wolfLines().length > before, 'the line never landed');
        else assert.ok(t.typing.some((x) => x.playerId === up.playerId && x.channel === 'wolf' && x.ms === 0), 'the dots stayed up');
      },
    );
  });
