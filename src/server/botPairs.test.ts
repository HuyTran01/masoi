// What a village can count must not depend on the role in a seat. Same seat, same head, same pleas, same seeds:
// only the hidden role changes. Ballot changes and said lines have to match; only where the ballot goes may differ.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { startPast } from './testGate.ts';
import { ABSTAIN, type BotAiView } from '../game/botAi.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import type { RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
const seeded = (seed: number) => {
  let a = seed * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const hash = (s: string) => [...s].reduce((x, c) => Math.imul(x ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

/** \"Gia Bảo\" is the seat under test; \"Minh Khôi\" is the other wolf, \"Đức Anh\" steps down when the seat is a wolf. */
const X = 'Gia Bảo';
const CAST: Array<[string, RoleId]> = [
  ['Cyan', 'villager'], ['Bảo Trâm', 'seer'], ['Minh Khôi', 'werewolf'], ['Lan Anh', 'villager'],
  ['Hoàng Nam', 'villager'], ['Tuấn Kiệt', 'villager'], ['Đức Anh', 'werewolf'], [X, 'villager'],
];
const PLEAS = ['t dân đó, treo t là mất một dân', 'đêm qua t đâu làm gì mờ ám', 't nói chuyện bình thường mà, nghĩ lại đi', 'treo t giờ Sói cười thôi', 'tin t đi, đừng treo t'];
const SAY = ['ừ thôi tha, để trắng', 'vậy rút, khỏi Cyan', 'vẫn Cyan, nhìn gian', 'thôi chuyển qua Tuấn Kiệt', 'nói vậy chứ chưa tin đâu', 'ừm để coi lại đã'];

type Arm = 'villager' | 'werewolf' | 'seer' | 'lover';

/** Cyan is on the block with every bot's ballot on them; Cyan pleads, each time with the same rally tacked on. */
async function run(seed: number, arm: Arm, rallies: string[], lastCall = false): Promise<{ changes: number; lines: number; followed: boolean }> {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const random = Math.random;
  Math.random = seeded(seed);
  try {
    const cast: Array<[string, RoleId]> = CAST.map(([n, r]) => [n, n === 'Đức Anh' && arm === 'werewolf' ? 'villager' : n === X && arm !== 'lover' ? arm : r]);
    const said = new Map<string, number>();
    let hears = 0;
    const ai = {
      invalidate() {},
      noteFallback() {},
      peek: () => true,
      warm: () => Promise.resolve(),
      chatAllowed: () => true,
      decide(view: BotAiView) {
        if (view.hear) {
          const k = ++hears;
          return Promise.resolve({ kind: 'hear', loai: hash(`${seed}:${k}`) % 4 === 0 ? 'xin' : 'ly', trung: view.hear.map((h) => h.id).filter((id) => hash(`${seed}:${id}:${k}`) % 2), y: 'Cyan bảo treo Cyan là mất một dân' });
        }
        if (view.say) {
          const k = (said.get(view.self.id) ?? 0) + 1;
          said.set(view.self.id, k);
          return Promise.resolve({ kind: 'chat', vi: SAY[hash(`${seed}:${view.self.name}:${k}`) % SAY.length] });
        }
        return Promise.resolve(null);
      },
    };
    const mgr = new RealtimeRoomManager();
    mgr.rng = seeded(seed + 2);
    const code = 'PAIRS';
    mgr.createOrJoinRoom(code, { id: 'u_c', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: cast.length, timerConfig: { nightActionSec: 10, dayDiscussSec: 90, dayVoteSec: 90 } });
    mgr.fillBots(code, 'u_c');
    const room = (mgr as unknown as { rooms: Map<string, { participants: Array<{ id: string; name: string }> }> }).rooms.get(code)!;
    room.participants.forEach((p, i) => (p.name = cast[i][0]));
    const id = Object.fromEntries(room.participants.map((p) => [p.name, p.id]));
    mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
    assert.ok(startPast(mgr, code, 'u_c', { customRoles: Object.fromEntries(cast.map(([n, r]) => [id[n], r])) }).ok);
    const m = () => mgr.getMatchState(code)!;
    const wait = async (ms: number) => {
      for (let t = 0; t < ms; t += 500) {
        await flush();
        mock.timers.tick(500);
        await flush();
        mgr.tickRoom(code, Date.now());
      }
    };
    Object.assign(m(), { phase: 'day_discussion', round: 2, gate: undefined, dayStartedAt: Date.now(), phaseEndsAt: Date.now() + 90_000, botDayLines: undefined });
    mgr.botAi.poke(code);
    await wait(12_000);
    m().phaseEndsAt = Date.now();
    mgr.tickRoom(code, Date.now());
    m().phaseEndsAt = m().dayVotingBaseEndsAt = Date.now() + (lastCall ? 25_000 : 90_000);
    mgr.botAi.poke(code);
    await wait(1000);
    // the same head for every bot, whatever its role
    const minds = (m().botMinds ??= emptyMinds());
    if (arm === 'lover') m().players.find((p) => p.id === id[X])!.loverId = id['Minh Khôi'];
    for (const p of m().players.filter((q) => q.isBot)) {
      const mind = mindOf(minds, p.id);
      mind.suspects = [{ id: id.Cyan, level: 2, why: 'nhìn gian gian' }, { id: id['Tuấn Kiệt'], level: 2, why: 'ngồi nhấp nhổm' }];
      mind.hunches = [{ id: id['Hoàng Nam'], why: 'cười gượng' }];
      mind.vote = { target: id.Cyan, why: 'nhìn gian gian', sure: 2 };
      if (lastCall) mind.suspects = [];
      mind.eased = undefined;
      m().dayVotes = [...m().dayVotes.filter((x) => x.voterId !== p.id), { voterId: p.id, targetId: id.Cyan }];
    }
    minds.table!.jobs = minds.table!.jobs.filter((j) => j.kind !== 'pile');
    minds.table!.piled = !lastCall;
    if (lastCall) {
      // nobody argues: the name is shouted once, and the table's last call does the rest
      const msg: RealtimeChatMessage = { id: 'h0', senderId: id.Cyan, senderName: 'Cyan', text: `vote ${rallies[0]} đi`, timestamp: Date.now(), isSystem: false, isGhost: false };
      assert.ok(mgr.postChat(code, msg).ok);
      for (let i = 0; i < 4; i++) m().dayVotes = [...m().dayVotes.filter((x) => x.voterId !== cast.map(([n]) => id[n])[i + 1]), { voterId: cast.map(([n]) => id[n])[i + 1], targetId: id[rallies[0]] }].filter((x) => x.voterId !== id[X]);
      m().dayVotes = [...m().dayVotes.filter((x) => x.voterId !== id[X]), { voterId: id[X], targetId: id.Cyan }];
      await wait(22_000);
      return { changes: 0, lines: 0, followed: m().dayVotes.find((x) => x.voterId === id[X])?.targetId === id[rallies[0]] };
    }
    const before = mgr.getRoom(code)!.chatMessages.length;
    let held = id.Cyan;
    let changes = 0;
    let followed = false;
    for (let i = 0; i < PLEAS.length && m().phase === 'day_voting'; i++) {
      const rally = rallies.length ? `, vote ${rallies[i % rallies.length]} đi` : '';
      const msg: RealtimeChatMessage = { id: `h${i}`, senderId: id.Cyan, senderName: 'Cyan', text: PLEAS[i] + rally, timestamp: Date.now(), isSystem: false, isGhost: false };
      assert.ok(mgr.postChat(code, msg).ok);
      await wait(9000);
      const now = m().dayVotes.find((x) => x.voterId === id[X])?.targetId ?? ABSTAIN;
      if (m().phase === 'day_voting' && now !== held) {
        changes++;
        held = now;
      }
      followed ||= rallies.length > 0 && now === id[rallies[0]];
    }
    const lines = mgr.getRoom(code)!.chatMessages.slice(before).filter((c) => c.senderId === id[X] && c.id.startsWith('bot_rv_')).length;
    return { changes, lines, followed };
  } finally {
    Math.random = random;
    mock.timers.reset();
  }
}

const RALLIES: Array<[string, string[]]> = [
  ['pleas alone', []],
  ['the same rally at a packmate, again and again', ['Minh Khôi']],
  ['rallies at two seats in turn', ['Minh Khôi', 'Tuấn Kiệt']],
];

for (const [label, rallies] of RALLIES)
  test(`a village cannot count its way to a role: ${label}`, async () => {
    const PAIRS = 40;
    const total: Record<Arm, { changes: number; lines: number }> = { villager: { changes: 0, lines: 0 }, werewolf: { changes: 0, lines: 0 }, seer: { changes: 0, lines: 0 }, lover: { changes: 0, lines: 0 } };
    for (let seed = 1; seed <= PAIRS; seed++)
      for (const arm of Object.keys(total) as Arm[]) {
        const got = await run(seed, arm, rallies);
        total[arm].changes += got.changes;
        total[arm].lines += got.lines;
      }
    assert.ok(total.villager.changes > PAIRS / 4, `nothing moves, so nothing is measured: ${total.villager.changes}`);
    for (const arm of ['werewolf', 'seer', 'lover'] as Arm[])
      for (const what of ['changes', 'lines'] as const)
        assert.ok(Math.abs(total[arm][what] - total.villager[what]) <= PAIRS * 0.15, `${arm} ${what} ${total[arm][what]} against the villager's ${total.villager[what]}`);
  });

// Whoever cannot vote the name asked for never comes along; a village must often not come along either, or typing
// "vote Khôi đi" and watching who stays behind names Khôi's partner.
for (const [label, lastCall] of [['under argument', false], ['at the last call', true]] as const)
  test(`staying behind a rally is common enough to hide a partner: ${label}`, async () => {
    const PAIRS = 60;
    const stayed: Record<Arm, number> = { villager: 0, werewolf: 0, seer: 0, lover: 0 };
    for (let seed = 1; seed <= PAIRS; seed++)
      for (const arm of ['villager', 'werewolf', 'lover'] as Arm[]) if (!(await run(seed, arm, ['Minh Khôi'], lastCall)).followed) stayed[arm]++;
    assert.ok(stayed.villager < PAIRS * 0.85, `the rally moves nobody, so nothing is measured: ${stayed.villager}`);
    for (const arm of ['werewolf', 'lover'] as Arm[]) assert.ok(stayed[arm] <= stayed.villager * 2.5, `${arm} stayed behind ${stayed[arm]} times of ${PAIRS}, a villager ${stayed.villager}`);
  });
