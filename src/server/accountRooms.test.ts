import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT_ROOM_MAX, ACCOUNT_ROOM_TTL_MS, dropOnce, noteAccountRoom, type AccountRooms } from './accountRooms.ts';

/** The hub's side: store what is returned, and forget a row once its room has answered. */
function hub() {
  let rows: AccountRooms = {};
  const out: string[] = [];
  let now = 1_800_000_000_000;
  const join = (code: string, answers = true) => {
    const r = noteAccountRoom(rows, code, (now += 1000));
    if (r.rows) rows = r.rows;
    for (const gone of r.evict) {
      if (!answers) continue;
      out.push(gone);
      delete rows[gone];
    }
    return r;
  };
  return { join, out, rows: () => rows, wait: (ms: number) => (now += ms) };
}

test('made-up codes cannot push a room off the list without the account being put out of it', () => {
  const h = hub();
  h.join('REAL');
  for (let i = 0; i < 101; i++) h.join(`JUNK${i}`);
  assert.ok(h.out.includes('REAL'));
  assert.equal(Object.keys(h.rows()).length, ACCOUNT_ROOM_MAX);
  // whatever was let in is either still on the list or has been told
  for (const code of ['REAL', ...Array.from({ length: 101 }, (_, i) => `JUNK${i}`)]) assert.ok(code in h.rows() || h.out.includes(code), code);
});

test('a room that does not answer stays on the list and is asked again', () => {
  const h = hub();
  h.join('REAL', false);
  for (let i = 0; i < ACCOUNT_ROOM_MAX + 3; i++) h.join(`JUNK${i}`, false);
  assert.ok('REAL' in h.rows());
  assert.ok(h.join('ONE').evict.includes('REAL'));
});

test('joining again costs no write, never evicts the room being entered, and saves one on its way out', () => {
  const h = hub();
  for (let i = 0; i < ACCOUNT_ROOM_MAX; i++) h.join(`R${i}`);
  assert.deepEqual(h.join('R0'), { rows: null, evict: [] });
  assert.deepEqual(h.join('NEW', false).evict, ['R0']);
  const before = h.rows().R0;
  const back = h.join('R0', false);
  assert.ok(!back.evict.includes('R0'));
  assert.notEqual(h.rows().R0, before, 'a new date: the pending delete must not remove it');
  h.wait(ACCOUNT_ROOM_TTL_MS);
  assert.deepEqual(h.join('LATER'), { rows: h.rows(), evict: [] });
  assert.deepEqual(Object.keys(h.rows()), ['LATER']);
});

test('200 made-up codes at once ask each pushed-off room once, and the list still comes back to size', async () => {
  let rows: AccountRooms = {};
  const inFlight = new Set<string>();
  const drops: Promise<void>[] = [];
  let asked = 0;
  let answer!: () => void;
  const answered = new Promise<void>((r) => (answer = r)); // every room is still answering while the codes pour in
  let now = 1_800_000_000_000;
  for (let i = 0; i < 200; i++) {
    const r = noteAccountRoom(rows, `JUNK${i}`, (now += 1));
    if (r.rows) rows = r.rows;
    for (const code of r.evict) {
      const drop = dropOnce(inFlight, `acc_x/${code}`, async () => {
        asked += 1;
        await answered;
        delete rows[code];
      });
      if (drop) drops.push(drop);
    }
  }
  answer();
  await Promise.all(drops);
  assert.equal(asked, 200 - ACCOUNT_ROOM_MAX);
  assert.equal(Object.keys(rows).length, ACCOUNT_ROOM_MAX);
  assert.equal(inFlight.size, 0, 'a room that did not answer can be asked again');
});
