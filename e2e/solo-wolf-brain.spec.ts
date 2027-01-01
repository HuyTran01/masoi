// Solo, the person a Wolf and the brain playing (fake model): the pack's bite with nothing picked is a bot head's, no
// line under a bot Wolf is the code's, and its ballot moves only on its own say.
import { expect, test, type Page } from '@playwright/test';

const snap = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') ?? 'null'));

for (const lang of ['vi', 'en'])
test(`${lang}: a Wolf who picks nothing is covered by a bot head, and the pack speaks and votes only as it chose`, async ({ page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(8000);
  let prey = '';
  let moveTo = '';
  let bite = '';
  const said: string[] = [];
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    const ok = (decision: object) => r.fulfill({ json: { ok: true, decision } });
    const others = v.players.filter((p: { alive: boolean; id: string }) => p.alive && !v.pack?.includes(p.id) && p.id.startsWith('bot_')).map((p: { id: string }) => p.id).sort();
    if (v.kind === 'night' && v.step === 'werewolf') return ok({ kind: 'night', step: 'werewolf', target: (bite = others.at(-1)) });
    if (v.kind !== 'chat') return r.fulfill({ json: { ok: false } });
    const voting = v.facts?.phase === 'day_voting';
    if (v.wolfChannel) {
      if (!voting || !moveTo) return ok({ kind: 'chat', quiet: true });
      said.push(v.self.id);
      return ok({ kind: 'chat', vi: 'ừ thì đổi', en: 'ok then', vote: moveTo });
    }
    prey = others[0];
    return ok({ kind: 'chat', quiet: true, ...(voting && v.self.roleId === 'werewolf' ? { vote: prey } : {}) });
  });
  await page.addInitScript((lang) => {
    localStorage.setItem('werewolf_lang', lang);
    localStorage.setItem('werewolf_pref_role', 'werewolf');
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_pref_role_pool', JSON.stringify(['werewolf', 'werewolf', 'werewolf', 'villager', 'villager', 'villager', 'villager', 'villager']));
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 20, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 120 }));
  }, lang);
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();

  // the night runs out untouched
  const day = page.getByTestId('day-discussion-console');
  await expect
    .poll(async () => {
      const s = await snap(page);
      if (s?.phase === 'night' && !s.pendingNight) return false;
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return day.isVisible();
    }, { timeout: 90_000, intervals: [700] })
    .toBe(true);
  const dawn = await snap(page);
  console.log('ROLES', dawn.players.map((p: { roleId: string; isAlive: boolean }) => p.roleId + (p.isAlive ? '' : '†')).join(' '));
  expect(bite, 'no bot head was asked for the bite').not.toBe('');
  expect(dawn.players.find((p: { id: string }) => p.id === bite).isAlive, 'the bite was not the head\'s').toBe(false);

  await page.getByTestId('day-console-go-vote-btn').click();
  await expect(page.getByTestId('active-day-voting-console')).toBeVisible();
  const mates = dawn.players.filter((p: { id: string; roleId: string; isAlive: boolean }) => p.isAlive && p.id.startsWith('bot_') && p.roleId === 'werewolf').map((p: { id: string }) => p.id);
  expect(mates.length).toBeGreaterThan(0);
  const ballots = async () => Object.fromEntries(((await snap(page)).votes ?? []).map((v: { voterId: string; targetId: string }) => [v.voterId, v.targetId]));
  const drawer = async () => {
    await page.getByTestId('hud-chat-btn').click();
    await page.getByTestId('chat-wolf-tab-btn').click();
    return page.getByTestId('chat-drawer').locator('input, textarea').first();
  };
  const box = await drawer();
  // asked in the pack as the vote opens: a mate answers there, and no first ballot falls with the answer
  moveTo = dawn.players.find((p: { id: string; roleId: string; isAlive: boolean }) => p.isAlive && p.id.startsWith('bot_') && p.roleId !== 'werewolf').id;
  await box.fill('vote');
  await box.press('Enter');
  await expect(page.getByTestId('chat-drawer')).toContainText(lang === 'en' ? 'ok then' : 'ừ thì đổi', { timeout: 8000 });
  expect(Object.keys(await ballots()).filter((id) => mates.includes(id))).toEqual([]);
  moveTo = '';
  // a bot's ballot falls at its own slot, up to 53 s into the vote (planBotVoteSlots, plus the wait for the model)
  await expect.poll(async () => Object.keys(await ballots()).filter((id) => mates.includes(id)).length, { timeout: 60_000 }).toBe(mates.length);
  const before = await ballots();
  moveTo = dawn.players.find((p: { id: string; roleId: string; isAlive: boolean }) => p.isAlive && p.id.startsWith('bot_') && p.roleId !== 'werewolf' && p.id !== before[mates[0]]).id;
  const name = dawn.players.find((p: { id: string }) => p.id === moveTo).name.replace(/\s*\(.*\)/, '');
  await box.fill(lang === 'en' ? `vote ${name}` : `vote ${name} đi`);
  await box.press('Enter');
  await expect.poll(async () => Object.entries(await ballots()).filter(([id, to]) => mates.includes(id) && to === moveTo).length, { timeout: 25_000 }).toBe(mates.length);
  await page.waitForTimeout(3000);
  const wolfLines = ((await snap(page)).messages ?? []).filter((m: { isWolf?: boolean; senderId: string }) => m.isWolf && m.senderId.startsWith('bot_'));
  const shown = await page.getByTestId('chat-drawer').innerText();
  console.log('SAID', said.length, 'DRAWER', shown.replace(/\s+/g, ' ').slice(0, 500));
  for (const m of wolfLines) expect(m.text).toBe(lang === 'en' ? 'ok then' : 'ừ thì đổi');
  expect(shown).not.toMatch(/đổi phiếu|thôi t vote|theo bầy|switching|changing my vote|with the pack/i);
});

test('a reload while a bot is thinking: within ten seconds another bot has a turn, and it speaks', async ({ page }) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(8000);
  let back = false;
  const lost: string[] = []; // bots whose call the reload loses
  const asked: string[] = []; // bots given a turn after it
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    if (v.kind !== 'chat' || !v.turn) return r.fulfill({ json: { ok: false } });
    if (!back) return void lost.push(v.self.id); // never answered
    asked.push(v.self.id);
    return r.fulfill({ json: { ok: true, decision: { kind: 'chat', vi: 't nghe nè', en: 'here' } } });
  });
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_pref_role', 'villager');
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 10, botStepSec: 3, dayDiscussSec: 120, dayVoteSec: 60 }));
  });
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  const day = page.getByTestId('day-discussion-console');
  const dismiss = async () => {
    for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn']) {
      const b = page.getByTestId(id).first();
      if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
    }
    return day.isVisible();
  };
  await expect.poll(dismiss, { timeout: 90_000, intervals: [700] }).toBe(true);
  await expect.poll(() => lost.length, { timeout: 30_000 }).toBeGreaterThan(0);
  back = true;
  // the match as it is saved in the middle of that thought: the app only writes it on a change of state
  await page.addInitScript(() => {
    const saved = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') ?? 'null');
    if (!saved?.botMinds || sessionStorage.getItem('e2e_marked')) return;
    sessionStorage.setItem('e2e_marked', '1');
    const talk = (saved.botMinds.talk ??= { day: saved.round, seen: [], queue: [], had: {}, spoke: Date.now(), free: 0, last: [] });
    talk.busy = { lost: { bot: 'lost', at: Date.now(), asking: true } };
    talk.thinking = 'lost';
    sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(saved));
  });
  await page.reload();
  const reloaded = Date.now();
  await page.getByRole('button', { name: 'Vào lại' }).click();
  await expect.poll(dismiss, { timeout: 30_000, intervals: [500] }).toBe(true);
  // the table hands the floor every 7 to 10 seconds: what must be quick is the turn, the line comes after the thinking
  await expect.poll(() => asked.some((id) => !lost.includes(id)), { timeout: Math.max(1, 10_000 - (Date.now() - reloaded)), intervals: [200] }).toBe(true);
  await expect.poll(async () => ((await snap(page)).messages ?? []).filter((m: { text: string }) => m.text === 't nghe nè').length, { timeout: 20_000, intervals: [500] }).toBeGreaterThan(0);
});
