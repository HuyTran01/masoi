// A short allowance of AI calls is handed out by day at every table size, gives way in a fixed order, and always
// leaves the lines after the match.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ballotAsks, dayLimit, rankOf, shortOf } from '../game/bigTable.ts';
import { createAdminApi } from './adminApi.ts';
import { AFTER_KEPT, createAiService, createLocalAiSource, DEFAULT_AI_SETTINGS } from './aiService.ts';
import { MemoryStateStore } from './stateStore.ts';

test('a cap is short below about 250 at 8 to 12 seats, always planned on a big table, never when unlimited', () => {
  for (const seats of [8, 10, 12]) {
    assert.ok(shortOf(120, seats) && shortOf(200, seats), `${seats}`);
    assert.ok(!shortOf(250, seats) && !shortOf(360, seats), `${seats}`);
  }
  assert.ok(shortOf(360, 20) && shortOf(450, 16));
  assert.ok(shortOf(120, 6) && !shortOf(200, 6));
  assert.ok(!shortOf(0, 10) && !shortOf(0, 20));
});

test('what gives way first: bot talk, private thought, bot-to-bot sway, first ballots, then the person', () => {
  for (const [cap, seats] of [[116, 8], [116, 10], [116, 12], [196, 10]]) {
    for (let day = 1; day <= 8; day++) {
      const at = (what: 'owed' | 'rethink' | 'chatter' | 'think' | 'aside') => dayLimit({ cap, seats, day, what, ballotsDue: seats - 1 });
      const at0 = `${cap}/${seats}/${day}`;
      assert.ok(at('chatter') <= at('think') && at('think') <= at('rethink') && at('rethink') <= at('owed'), at0);
      assert.equal(at('aside'), at('think'), at0);
      assert.ok(at('owed') <= cap, at0);
      // a first ballot never takes what the person still has coming today
      const spent = at('owed') - 3;
      assert.equal(ballotAsks(cap, seats, day, spent), 0, at0);
    }
    assert.ok(ballotAsks(cap, seats, 1, 0) >= Math.min(8, seats - 1), `${cap}/${seats}`);
  }
});

test('hearing and answering a person ranks with the person; a bot answering a bot does not', () => {
  const people = new Set(['Trang']);
  const view = (o: object) => ({ kind: 'chat', ...o }) as never;
  assert.equal(rankOf('rethink', view({ args: [{ from: 'Trang', text: 'x' }] }), false, people), 'owed');
  assert.equal(rankOf('rethink', view({ say: { from: 'Trang' } }), false, people), 'owed');
  assert.equal(rankOf('rethink', view({ args: [{ from: 'Khôi', text: 'x' }] }), false, people), 'rethink');
  assert.equal(rankOf('chatter', view({ hitBy: { from: 'Trang' } }), false, people), 'owed');
  assert.equal(rankOf('owed', view({ replyTo: { from: 'Khôi', bot: true } }), false, people), 'rethink');
  assert.equal(rankOf('owed', view({ defend: { votes: 2, by: ['Khôi', 'Vy'] } }), false, people), 'rethink');
  assert.equal(rankOf('owed', view({ defend: { votes: 2, by: ['Khôi', 'Trang'] } }), false, people), 'owed');
  assert.equal(rankOf('owed', view({}), false, people), 'owed', 'a claim stays where it was');
  assert.equal(rankOf('chatter', view({}), true, people), 'owed');
  assert.equal(rankOf('think', view({}), false, people), 'think');
});

test(`the last ${AFTER_KEPT} calls of a match are for the lines after it`, async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'workers_ai', model: 'm', perMatchLimit: 40, dailyLimit: 1000 });
  let calls = 0;
  const ai = createAiService({
    source: createLocalAiSource(store),
    runWorkersAi: async () => ((calls++, { response: JSON.stringify({ say: 'ừ để coi', vi: 'ừ để coi', en: 'let me see' }) })),
  });
  const players = [{ id: 'a', name: 'A', alive: true }, { id: 'b', name: 'B', alive: true }];
  const view = (after: boolean) =>
    ({ kind: 'chat', lang: 'vi', round: 1, phase: after ? 'game_over' : 'day_discussion', self: { id: 'a', name: 'A', roleId: 'villager' }, players, chat: [], deck: [], ...(after ? { after: { hook: { t: 'found_out', who: 'b' }, winner: 'villagers', roles: { a: 'villager', b: 'werewolf' }, ballots: [], hangs: [] } } : {}) }) as never;
  for (let i = 0; i < 60; i++) await ai.decide(view(false), 'online', { key: 'm' });
  assert.equal(calls, 40 - AFTER_KEPT);
  for (let i = 0; i < 10; i++) await ai.decide(view(true), 'online', { key: 'm' });
  assert.equal(calls, 40);
});

test('a claim never takes the calls kept for after the match, so a room that slept still has them', async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, perMatchLimit: 40, dailyLimit: 1000 });
  const source = createLocalAiSource(store);
  let got = 0;
  for (let i = 0; i < 20; i++) got += (await source.claim(5, { in: 0, out: 0 }, { key: 'm', keep: AFTER_KEPT })).granted;
  assert.equal(got, 40 - AFTER_KEPT);
  assert.equal((await source.claim(5, { in: 0, out: 0 }, { key: 'm' })).granted, AFTER_KEPT);
});

test('Solo: a network at its daily ceiling still gets the lines after a match, from a small purse of its own', async () => {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, solo: true, provider: 'workers_ai', model: 'm', soloIpDailyLimit: 40, dailyLimit: 1000 });
  const aiSource = createLocalAiSource(store);
  const ai = createAiService({ source: aiSource, runWorkersAi: async () => ({ response: JSON.stringify({ say: 'ừ để coi', vi: 'ừ để coi', en: 'let me see' }) }) });
  const api = createAdminApi({ store, ai, aiSource, env: () => ({}), getSessionSecret: async () => 's' } as never);
  const players = [{ id: 'a', name: 'A', alive: true }, { id: 'b', name: 'B', alive: true }];
  const ask = async (after: boolean) => {
    const view = { kind: 'chat', lang: 'vi', round: 1, phase: after ? 'game_over' : 'day_discussion', self: { id: 'a', name: 'A', roleId: 'villager' }, players, chat: [], deck: [], ...(after ? { after: { hook: { t: 'found_out', who: 'b' }, winner: 'villagers', roles: { a: 'villager', b: 'werewolf' }, ballots: [], hangs: [] } } : {}) };
    const res = await api.handle(new Request('http://x/api/ai/solo', { method: 'POST', body: JSON.stringify({ view, replyN: after ? undefined : 0 }) }), '/api/ai/solo', 'POST', '1.2.3.4');
    return ((await res!.json()) as { ok: boolean }).ok;
  };
  assert.equal(await ask(false), true, 'a living bot is answered');
  for (let i = 1; i < 40; i++) await ask(false);
  assert.equal(await ask(false), false, 'the ceiling holds');
  for (let i = 0; i < 4; i++) assert.equal(await ask(true), true, `after line ${i}`);
  assert.equal(await ask(true), false, 'and so does the purse');
});

const view = (after: boolean) => {
  const players = [{ id: 'a', name: 'A', alive: true }, { id: 'b', name: 'B', alive: true }];
  return { kind: 'chat', lang: 'vi', round: 1, phase: after ? 'game_over' : 'day_discussion', self: { id: 'a', name: 'A', roleId: 'villager' }, players, chat: [], deck: [], ...(after ? { after: { hook: { t: 'found_out', who: 'b' }, winner: 'villagers', roles: { a: 'villager', b: 'werewolf' }, ballots: [], hangs: [] } } : {}) } as never;
};
async function capped(patch: object) {
  const store = new MemoryStateStore();
  await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'workers_ai', model: 'm', ...patch });
  const source = createLocalAiSource(store);
  let calls = 0;
  const service = () => createAiService({ source, runWorkersAi: async () => (calls++, { response: JSON.stringify({ say: 'ừ để coi', vi: 'ừ để coi', en: 'let me see' }) }) });
  return { source, service, calls: () => calls };
}

test('what a match may still spend is the narrowest of the match, network and day ceilings', async () => {
  const t = await capped({ perMatchLimit: 360, netDailyLimit: 200, dailyLimit: 600 });
  const first = t.service();
  for (let i = 0; i < 162; i++) await first.decide(view(false), 'online', { key: 'one', net: 'home' });
  assert.deepEqual(first.matchUse('one'), { cap: 200, spent: 162 });
  // the second match of the same house: 38 left of the network's day, and the table is told so from its first claim
  const second = t.service();
  await second.decide(view(false), 'online', { key: 'two', net: 'home' });
  const use = second.matchUse('two')!;
  assert.ok(use.cap <= 38 && use.cap >= 34, `${use.cap}`);
  assert.equal(second.chatAllowed('two', 0, 1, use.cap - use.spent), false, 'what is kept for higher ranks counts against it');
  // another house only meets the day's ceiling
  const other = t.service();
  await other.decide(view(false), 'online', { key: 'three', net: 'away' });
  assert.equal(other.matchUse('three')!.cap, 200);
});

test('no ceiling at all stays no ceiling', async () => {
  const t = await capped({ perMatchLimit: 0, netDailyLimit: 0, dailyLimit: 0 });
  const ai = t.service();
  await ai.decide(view(false), 'online', { key: 'm', net: 'home' });
  assert.equal(ai.matchUse('m')!.cap, 0);
  assert.equal(ai.chatAllowed('m', 0, 1, 1000), true);
});

test('Solo: the server says what is left of the network\'s day and of the whole day, whichever is less', async () => {
  const left = async (patch: object) => {
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, solo: true, provider: 'workers_ai', model: 'm', ...patch });
    const aiSource = createLocalAiSource(store);
    const ai = createAiService({ source: aiSource, runWorkersAi: async () => ({ response: JSON.stringify({ say: 'ừ để coi', vi: 'ừ để coi', en: 'let me see' }) }) });
    const api = createAdminApi({ store, ai, aiSource, env: () => ({}), getSessionSecret: async () => 's' } as never);
    const res = await api.handle(new Request('http://x/api/ai/solo', { method: 'POST', body: JSON.stringify({ view: view(false), replyN: 0 }) }), '/api/ai/solo', 'POST', '1.2.3.4');
    return ((await res!.json()) as { left?: object }).left;
  };
  assert.deepEqual(await left({ soloIpDailyLimit: 40, dailyLimit: 1000 }), { idle: 31, all: 39 });
  assert.deepEqual(await left({ soloIpDailyLimit: 400, dailyLimit: 30 }), { idle: 30, all: 30 });
  assert.deepEqual(await left({ soloIpDailyLimit: 0, dailyLimit: 30 }), { idle: 30, all: 30 });
  assert.equal(await left({ soloIpDailyLimit: 0, dailyLimit: 0 }), undefined);
});
