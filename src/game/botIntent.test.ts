import test from 'node:test';
import assert from 'node:assert/strict';
import { drawIntent, NIGHT_KINDS, NIGHT_LINES, type IntentCtx, type IntentLog } from './botIntent.ts';

const names = ['Cyan', 'Minh Khôi', 'Tuấn Kiệt', 'Bảo Trâm', 'Lan Anh', 'Đức Anh', 'Gia Bảo'];
const seats = names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));

/** A busy table: everybody has spoken, voted, switched and argued, the person most of all. */
function run(seed: number, draws: number) {
  let x = seed;
  const rng = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const log: IntentLog = { drawn: [], aimed: {} };
  const out: Array<ReturnType<typeof drawIntent> & { by: string }> = [];
  let night = 0;
  for (let i = 0; i < draws; i++) {
    const me = seats[1 + (i % 6)].id;
    const c: IntentCtx = {
      me,
      day: 2,
      seats,
      lines: [{ from: 'p0', text: 'sao im thế' }],
      suspects: [{ id: 'p0', why: 'im quá' }, { id: seats[1 + ((i + 2) % 6)].id, why: 'cười kiểu lạ' }],
      trusts: ['p0'],
      votes: [{ voterId: 'p0', targetId: 'p3' }, { voterId: 'p1', targetId: 'p0' }, { voterId: 'p2', targetId: 'p0' }],
      yesterday: [{ voter: 'p0', target: 'p2' }, { voter: 'p4', target: 'p5' }],
      switched: [{ by: 'p0', from: 'p1', to: 'p3' }],
      acts: ['Cyan ném trứng Lan Anh'],
      argued: [{ by: 'p0', at: 'p4' }],
      victim: undefined,
      seerInDeck: true,
      claim: { by: 'p2', at: 'p3', today: true },
      nightDone: night >= NIGHT_LINES,
    };
    const d = drawIntent(log, c, rng);
    if (NIGHT_KINDS.includes(d.kind)) night++;
    out.push({ ...d, by: me });
  }
  return { out, log };
}

const runs = Array.from({ length: 50 }, (_, i) => run(i + 1, 40));

test('one intent is never drawn twice within four lines of the table', () => {
  for (const { out } of runs)
    out.forEach((d, i) => assert.ok(!out.slice(Math.max(0, i - 3), i).some((p) => p.kind === d.kind), `${d.kind} at ${i}`));
});

test('nobody is the target of more than two lines in a row, and no line is aimed at its own speaker', () => {
  for (const { out } of runs)
    out.forEach((d, i) => {
      assert.notEqual(d.at, d.by);
      assert.ok(d.kind === 'react' || !d.vi.includes(seats.find((s) => s.id === d.by)!.name), `${d.by}: ${d.vi}`);
      if (d.at && i >= 2) assert.ok(!(out[i - 1].at === d.at && out[i - 2].at === d.at), `${d.at} thrice at ${i}`);
    });
});

test('the person is aimed at no more than any other seat, even with every fact about them', () => {
  for (const { log } of runs) {
    const bots = seats.filter((s) => s.bot).map((s) => log.aimed[s.id] ?? 0);
    assert.ok((log.aimed.p0 ?? 0) <= Math.min(...bots) + 1, JSON.stringify(log.aimed));
    assert.ok((log.aimed.p0 ?? 0) <= bots.reduce((a, b) => a + b, 0) / bots.length + 0.5, JSON.stringify(log.aimed));
  }
});

test('the night gets at most two lines a morning, from two different sides', () => {
  for (const seed of [3, 9, 27, 81, 243]) {
    let x = seed;
    const rng = () => (x = (x * 48271) % 2147483647) / 2147483647;
    const log: IntentLog = { drawn: [], aimed: {} };
    const night: string[] = [];
    for (let i = 0; i < 30; i++) {
      const d = drawIntent(log, { me: 'p1', day: 2, seats: seats.map((s) => (s.id === 'p6' ? { ...s, alive: false } : s)), lines: [], suspects: [], trusts: [], votes: [], yesterday: [], switched: [], acts: [], argued: [], victim: 'p6', seerInDeck: false, nightDone: night.length >= NIGHT_LINES, likes: { mourn: 20, whyBitten: 20, whoGains: 20 } }, rng);
      if (NIGHT_KINDS.includes(d.kind)) night.push(d.kind);
    }
    assert.equal(night.length, NIGHT_LINES);
    assert.equal(new Set(night).size, NIGHT_LINES);
  }
});
