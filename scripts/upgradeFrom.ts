// Deploy check, in process: rooms saved by one build (through the Durable Object's own snapshot store) are loaded by
// the other, and the players reconnect. Usage, from this tree: OLD=<tree of the live build> npx tsx scripts/upgradeFrom.ts
import assert from 'node:assert/strict';
import path from 'node:path';

const NEW = path.resolve(import.meta.dirname, '..');
const OLD = path.resolve(process.env.OLD ?? '');
const load = async (tree: string) => ({
  ...(await import(`${tree}/src/server/realtimeCore.ts`)),
  ...(await import(`${tree}/src/server/doStateStore.ts`)),
  ...(await import(`${tree}/src/server/stateStore.ts`)),
});
const [old, neu] = [await load(OLD), await load(NEW)];
const sleep = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const ROOM = 'DEPLOY';
const PEOPLE = ['p1', 'p2', 'p3', 'p4'];
console.error = () => {}; // the failing rating writes are on purpose

/** The DO's key-value storage; values are copied in and out like the real one. */
class Storage {
  m = new Map<string, unknown>();
  async get(k: string) { return structuredClone(this.m.get(k)); }
  async put(a: string | Record<string, unknown>, b?: unknown) {
    for (const [k, v] of typeof a === 'string' ? [[a, b] as const] : Object.entries(a)) this.m.set(k, structuredClone(v));
  }
  async delete(k: string | string[]) { for (const x of [k].flat()) this.m.delete(x); return true as never; }
  async list({ prefix = '' } = {}) { return new Map([...this.m].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])); }
}

type World = { storage: Storage; accounts: unknown; paid: Array<{ key: string; entries: string }>; failRatings: number; secrets: Record<string, string> };
const world = (failRatings = 0): World => ({ storage: new Storage(), accounts: new old.MemoryStateStore(), paid: [], failRatings, secrets: {} });

/** One server process of `build` over the world's storage, as a Durable Object waking after a deploy. */
async function boot(build: typeof old, w: World) {
  const snap = new build.DoRoomSnapshotStore(w.storage);
  const core = build.createRealtimeCore({
    store: w.accounts, disableRateLimits: true, noSnapshotTimer: true,
    initialSnapshot: await snap.loadInitialSnapshot(),
    saveSnapshot: (p: unknown) => snap.save(p),
    applyElo: async (_c: string, key: string, entries: unknown[]) => {
      if (w.failRatings-- > 0) throw new Error('hub down');
      w.paid.push({ key, entries: JSON.stringify(entries) });
    },
  });
  await core.ready;
  const connect = async (id: string) => {
    const got: any[] = [];
    const h = core.onConnection({ readyState: 1, close() {}, send: (raw: string) => void got.push(JSON.parse(raw)) }, `10.0.${PEOPLE.indexOf(id)}.1`);
    const send = async (msg: object) => { await h.onMessage(JSON.stringify({ code: ROOM, userId: id, ...msg })); await sleep(); };
    await send({ type: 'room:join', user: { id, name: id, avatar: '🙂' }, villageSize: 6, playerSecret: w.secrets[id] }); // as the client does
    w.secrets[id] = got.find((m) => m.type === 'room:joined')?.playerSecret ?? w.secrets[id];
    return {
      got, send,
      view: () => got.filter((m) => m.type === 'room:match_state').at(-1)?.view,
      room: () => got.filter((m) => m.room).at(-1)?.room,
      errors: () => got.filter((m) => m.type === 'error').map((m) => m.message as string),
    };
  };
  const all = async () => { const out: Record<string, Awaited<ReturnType<typeof connect>>> = {}; for (const id of PEOPLE) out[id] = await connect(id); return out; };
  const match = () => core.roomManager.getMatchState(ROOM);
  const room = () => core.roomManager.getRoom(ROOM);
  /** One step of the clock: whatever is running expires now. The alarm may never be left in the past. */
  const step = async () => {
    const now = Date.now();
    const m = match();
    if (m?.gate?.hushUntil) m.gate.hushUntil = now - 1;
    if (m) m.phaseEndsAt = now - 1;
    await core.tick(now);
    await sleep(5);
    const at = core.getNextAlarmAt(now);
    assert.ok(at === null || at > now - 50, `alarm left ${now - at!} ms in the past`);
  };
  const until = async (done: () => boolean, what: string) => {
    for (let i = 0; i < 200 && !done(); i++) await step();
    assert.ok(done(), `stuck before ${what}: ${match()?.phase} r${match()?.round} gate=${match()?.gate?.kind}`);
  };
  const stop = async () => { await core.flushSnapshotsNow(); await sleep(); core.closeAll(); };
  return { core, all, match, room, step, until, stop };
}
type Server = Awaited<ReturnType<typeof boot>>;

async function startTable(s: Server) {
  const c = await s.all();
  await c.p1.send({ type: 'room:fill_bots' });
  await c.p1.send({ type: 'room:start' });
  assert.ok(s.match(), `no match: ${c.p1.errors()}`);
  return c;
}
/** The village wins at the next vote: every Wolf is already dead. */
async function finish(s: Server) {
  await s.until(() => s.match().phase === 'day_voting' && !s.match().gate, 'the vote');
  for (const p of s.match().players) p.isAlive = p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup';
  s.match().dayVotes = [];
  await s.step();
  assert.equal(s.match().phase, 'game_over');
}
const say = (line: string) => console.log(line);

// 1-2. Result screen: saved by the live build, loaded by the new one. Rating already written, and rating still owed.
for (const owed of [false, true]) {
  const w = world(owed ? 1 : 0);
  const a = await boot(old, w);
  await startTable(a);
  await finish(a);
  await sleep(30);
  await a.stop();
  const stored = JSON.stringify([...w.storage.m.values()]);
  assert.equal(stored.includes('"owedRatings":[{'), owed);
  assert.equal(w.paid.length, owed ? 0 : 1);

  const b = await boot(neu, w);
  const c = await b.all();
  for (const id of PEOPLE) assert.equal(c[id].view()?.phase, 'game_over', `${id} lost the result: ${c[id].errors()}`);
  assert.ok(c.p1.view().gameResult);
  for (const id of ['p1', 'p2', 'p3']) await c[id].send({ type: 'room:back_to_lobby' });
  assert.equal(b.room().status, 'waiting');
  assert.deepEqual(b.room().reviewing, ['p4']);
  assert.equal(c.p4.view().phase, 'game_over', 'who has not pressed keeps the result');
  const again = await b.all(); // everybody reloads once more
  assert.equal(again.p4.view()?.phase, 'game_over', 'and after a reload');
  if (!owed) {
    // The host does not wait for the late reader.
    await again.p1.send({ type: 'room:start' });
    say(`     host starts while p4 still reads: room ${b.room().status}, match ${b.match().phase}, host errors ${JSON.stringify(again.p1.errors())}, p4 sees ${again.p4.view()?.phase}, reviewing ${JSON.stringify(b.room().reviewing ?? [])}`);
    if (b.match().phase !== 'game_over') { await b.stop(); say('ok   result screen, rating already written: kept, lobby, late reader'); continue; }
  }
  await again.p4.send({ type: 'room:back_to_lobby' });
  assert.deepEqual(b.room().reviewing, []);
  await again.p1.send({ type: 'room:start' });
  assert.notEqual(b.match().phase, 'game_over', `host could not start: ${again.p1.errors()}`);
  await b.core.tick(Date.now() + 10_000); // past the retry's backoff
  await sleep(30);
  await b.core.tick(Date.now() + 500_000);
  await sleep(30);
  assert.equal(w.paid.length, 1, 'the rating is written exactly once');
  assert.ok(b.core.getNextAlarmAt(Date.now() + 1_000_000) === null || b.match().phase !== 'game_over');
  await b.until(() => b.match().phase === 'game_over', 'the second match ends');
  await b.stop();
  say(`ok   result screen, rating ${owed ? 'still owed' : 'already written'}: kept, lobby, late reader, new match, rating written once`);
}

// Same result, a page still on the old interface: its host presses "play again", which sends room:restart.
{
  const w = world();
  const a = await boot(old, w);
  await startTable(a);
  await finish(a);
  await a.stop();
  const b = await boot(neu, w);
  const c = await b.all();
  await c.p1.send({ type: 'room:restart' });
  say(`     old page "play again" on the new server: room ${b.room().status}, match ${b.match().phase}, errors ${JSON.stringify(c.p1.errors())}, others see ${c.p2.view()?.phase}`);
  await b.until(() => b.match().phase === 'day_discussion' || b.match().phase === 'game_over', 'the rematch moves');
  await b.stop();
}

// 3. Back: the new build's lobby-after-a-match (two still on the result) loaded by the live build.
{
  const w = world();
  const a = await boot(neu, w);
  const c = await startTable(a);
  await finish(a);
  for (const id of ['p1', 'p2']) await c[id].send({ type: 'room:back_to_lobby' });
  assert.deepEqual(a.room().reviewing, ['p3', 'p4']);
  await a.stop();
  const b = await boot(old, w);
  const r = await b.all();
  for (const id of PEOPLE) say(`     roll back, ${id}: room ${r[id].room()?.status}, sees ${r[id].view()?.phase ?? 'the lobby'}, errors ${JSON.stringify(r[id].errors())}`);
  for (let i = 0; i < 5; i++) await b.step();
  await r.p1.send({ type: 'room:start' });
  if (b.match()?.phase === 'game_over') await r.p1.send({ type: 'room:restart' });
  say(`     roll back, host starts again: room ${b.room().status}, match ${b.match()?.phase}, errors ${JSON.stringify(r.p1.errors())}`);
  await finish(b); // the live build has no quiet draw, so the clock alone would never end it
  await b.stop();
  say('ok   roll back from the lobby-after-a-match: no crash, no hang');
}

// 4. Mid-match on the live build, carried on by the new one to the end.
for (const phase of ['night', 'day_discussion', 'day_voting']) {
  const w = world();
  const a = await boot(old, w);
  await startTable(a);
  if (phase === 'night') await a.until(() => a.match().phase === 'day_voting', 'round one'), await a.until(() => a.match().phase === 'night', 'night two');
  else await a.until(() => a.match().phase === phase, phase);
  const at = { phase: a.match().phase, round: a.match().round, alive: a.match().players.filter((p: any) => p.isAlive).length };
  await a.stop();
  const b = await boot(neu, w);
  const c = await b.all();
  for (const id of PEOPLE) assert.equal(c[id].view()?.phase, at.phase, `${id}: ${c[id].errors()}`);
  assert.equal(b.match().round, at.round);
  assert.equal(b.match().players.filter((p: any) => p.isAlive).length, at.alive);
  await b.until(() => b.match().phase === 'game_over', 'the end');
  for (const id of PEOPLE) assert.equal(c[id].view().phase, 'game_over', id);
  await sleep(30);
  assert.equal(w.paid.length, 1);
  await b.stop();
  say(`ok   mid-match ${phase} r${at.round} (${at.alive} alive): same phase after the deploy, played to "${b.match().gameResult.winner}", rating written once`);
}
process.exit(0);
