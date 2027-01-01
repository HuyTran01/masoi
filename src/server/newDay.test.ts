// A new day starts from a clean table but for what belongs to the whole match.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { passGate } from './testGate.ts';
import { newTable, tableSync, type TableCtx, type TableState } from '../game/botTable.ts';
import { plainName } from '../game/botAi.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

/** The fields that may outlive a day. A new one is added here only if the whole match needs it. */
const MAY_STAY = ['total', 'argued', 'backed', 'switched', 'seen', 'claims', 'cast', 'claimAt', 'sealedDay', 'newbie', 'taught', 'used', 'spent', 'waited', 'noted', 'ends', 'known', 'intents'];

test('a new day keeps only what belongs to the match, a new match keeps nothing', () => {
  const ctx = (matchKey: string, day: number): TableCtx => ({ matchKey, day, phase: 'day_discussion', now: 1000 * day, dayStartedAt: 0, seats: [], chat: [], votes: [], rng: () => 0.5, held: false }) as never;
  const t = newTable();
  tableSync(t, ctx('m', 1));
  const dirty = {
    total: { a: 1 }, argued: [{ day: 1, by: 'a', at: 'b' }], backed: [], switched: [], seen: ['x'], claims: [], cast: [], claimAt: { a: 'b' }, sealedDay: 1, newbie: 'a', taught: true, used: ['u'], spent: 9, waited: 2, noted: ['n'], ends: 3, known: { names: [], rounds: [] },
    // yesterday's: none of it may be read today
    night: 2, asked: 1, picked: {}, musing: { a: 1 }, thread: { by: [], size: 1, at: 1 }, offTalk: { day: 1, n: 2 }, cornered: {}, claiming: { a: 1 }, claimGoods: { a: [] }, plea: { a: 1 }, quiz: {}, quizzed: { a: { day: 1, n: 9 } }, told: {}, movedAt: 5, pulledAt: 5, nudged: 1, spared: { day: 1, n: 3 }, somethingNew: 1,
  };
  Object.assign(t, dirty);
  tableSync(t, ctx('m', 2));
  const fresh = Object.keys(newTable());
  assert.deepEqual(Object.keys(t).filter((k) => !fresh.includes(k) && !MAY_STAY.includes(k)), []);
  for (const k of MAY_STAY.filter((k) => k !== 'intents')) assert.deepEqual(t[k as keyof TableState], dirty[k as keyof typeof dirty], k);
  Object.assign(t, dirty);
  tableSync(t, ctx('n', 1));
  assert.deepEqual(Object.keys(t).filter((k) => !fresh.includes(k)), []);
  assert.deepEqual([t.total, t.claimAt, t.cast], [{}, {}, []]);
});

test('Online, two days running: the second morning still opens on whoever died that night', async () => {
  const real = Math.random;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
  try {
    for (const seed of [2, 5, 9]) {
      let s = seed * 7919;
      Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
      const mgr = new RealtimeRoomManager();
      const code = `DAYS${seed}`;
      mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 9, timerConfig: { nightActionSec: 10, dayDiscussSec: 60, dayVoteSec: 30 } });
      mgr.fillBots(code, 'u_a');
      const fake = {
        invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true,
        // the first day talks about the night, as a table does; no line of the model ever names anybody
        decide: async (v: any) => (v.kind === 'chat' ? { kind: 'chat', vi: v.round === 1 ? 'đêm qua căng ha' : 'chưa biết nữa' } : v.kind === 'vote' && !v.revote ? { kind: 'vote', target: 'skip_vote', why: 'chưa rõ' } : null),
      };
      mgr.botAi = createOnlineBotAi({ ai: fake as never, rooms: mgr, onChange() {}, paceMs: (ms) => ms });
      const ids = mgr.getRoom(code)!.participants.map((p) => p.id);
      assert.ok(mgr.startMatch(code, 'u_a', { customRoles: Object.fromEntries(ids.map((id, i) => [id, i === 1 || i === 2 ? 'werewolf' : 'villager'])) as never }).ok);
      const m = () => mgr.getMatchState(code)!;
      let alive: string[] = [];
      let second = 0;
      for (let t = 0; t < 400 && !(second && Date.now() - second > 40_000); t++) {
        mock.timers.tick(1000);
        (mgr as any).markHere?.(code, 'u_a');
        mgr.tickRoom(code, Date.now());
        passGate(mgr, code);
        await flush();
        if (m().round === 1 && m().phase !== 'night') alive = m().players.filter((p) => p.isAlive).map((p) => p.id);
        if (!second && m().round === 2 && m().phase === 'day_discussion') second = Date.now();
      }
      assert.ok(second, `seed ${seed}: no second day (${m().phase} ${m().round})`);
      const dead = m().players.filter((p) => !p.isAlive && alive.includes(p.id)).map((p) => plainName(p.name));
      assert.ok(dead.length, `seed ${seed}: nobody died`);
      const first = mgr.getRoom(code)!.chatMessages.find((c) => c.id.startsWith('bot_') && c.timestamp >= second)!;
      assert.ok(first, `seed ${seed}: no bot line on day 2`);
      assert.ok(dead.some((n) => first.text.includes(n.split(' ').pop()!)), `seed ${seed}: «${first.text}», dead ${dead}`);
    }
  } finally {
    Math.random = real;
    mock.timers.reset();
  }
});
