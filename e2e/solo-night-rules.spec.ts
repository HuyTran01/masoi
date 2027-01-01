import { test, expect, type Page } from '@playwright/test';

// Solo: night rules that Online already keeps. Each case starts from a saved table with exact roles.
type Saved = {
  round: number;
  nightStepIndex: number;
  tonightWolfVictimId: string | null;
  seerTargetTonightId?: string | null;
  roleDeck?: string[];
  players: { id: string; isAlive: boolean; loverId?: string }[];
};
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') || 'null') as Saved | null);

/** A Solo match as a wolf, reloaded with these roles (mine first) and these snapshot fields. */
async function table(page: Page, roles: string[], patch: Record<string, unknown>) {
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_pref_role', 'werewolf');
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 }));
    // applied as the next page loads, so nothing the old page saves on its way out can undo it
    const forge = sessionStorage.getItem('e2e_forge');
    if (!forge) return;
    sessionStorage.removeItem('e2e_forge');
    const { roles, patch } = JSON.parse(forge) as { roles: string[]; patch: Record<string, unknown> };
    const s = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
    const mine = s.players.find((p: { id: string }) => !p.id.startsWith('bot_'));
    [mine, ...s.players.filter((p: unknown) => p !== mine)].forEach((p, i) =>
      Object.assign(p, { roleId: roles[i], isAlive: true, loverId: undefined, elderLives: undefined })
    );
    Object.assign(s, { cupidLovers: null, aiBrain: null, story: null, tonightWolfVictimId: null, secondWolfTargetId: null }, patch);
    if (patch.lovesBot !== undefined) s.cupidLovers = [mine.id, s.players.filter((p: unknown) => p !== mine)[patch.lovesBot as number].id];
    // a late table, by the order of `roles`: who is already dead, a couple, the Mayor, the names, the wolves' pick
    const seats = [mine, ...s.players.filter((p: unknown) => p !== mine)];
    for (const i of (patch.dead as number[]) ?? []) seats[i].isAlive = false;
    for (const [i, name] of Object.entries((patch.names as Record<string, string>) ?? {})) seats[Number(i)].name = name;
    if (patch.pair) {
      const [a, b] = (patch.pair as number[]).map((i) => seats[i]);
      Object.assign(a, { loverId: b.id });
      Object.assign(b, { loverId: a.id });
      s.cupidLovers = [a.id, b.id];
    }
    if (patch.mayor !== undefined) s.mayorId = seats[patch.mayor as number].id;
    seats.forEach((p) => (p.isMayor = p.id === s.mayorId));
    if (patch.biteMe) s.tonightWolfVictimId = mine.id;
    if (patch.dead) {
      // the night somebody fell, so the story knows who is gone
      const gone = (patch.dead as number[]).map((i) => ({ t: 'fell', to: s.players.indexOf(seats[i]) }));
      s.story = { v: 1, ch: [{ k: 'night', r: 1, ev: gone, roles: s.players.map((p: { roleId: string }) => p.roleId) }] };
    }
    sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(s));
  });
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect.poll(async () => (await saved(page))?.players.length).toBe(8);
  await page.evaluate((forge) => sessionStorage.setItem('e2e_forge', forge), JSON.stringify({ roles, patch }));
  await page.reload();
  await page.getByTestId('resume-match-btn').click();
}

const villagers = (n: number) => Array<string>(n).fill('villager');
const seat = (page: Page) => page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').last();
test.describe.configure({ timeout: 120_000 });

test('an enraged pack still bites two when I confirm only one victim', async ({ page }) => {
  await table(page, ['werewolf', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0, wolfPupFrenzy: true });
  await seat(page).click();
  await page.getByTestId('role-console-confirm-btn').first().click();
  const skip = page.getByTestId('skip-skill-cutscene-btn');
  await expect
    .poll(async () => {
      if (await skip.first().isVisible()) await skip.first().click().catch(() => {});
      return (await saved(page))?.players.filter((p) => !p.isAlive).length;
    })
    .toBe(2);
});

test('when my wolf call runs out, the bot pack has bitten before the next role is called', async ({ page }) => {
  await table(page, ['werewolf', 'werewolf', 'seer', ...villagers(5)], { phase: 'night', round: 2, nightStepIndex: 0, timerSeconds: 5 });
  await expect.poll(async () => (await saved(page))?.nightStepIndex, { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => (await saved(page))?.tonightWolfVictimId ?? null).not.toBeNull();
});

test('a reload keeps the role list as dealt after a seat has changed role', async ({ page }) => {
  // one seat now holds a wolf the deck never had: what a turned Cursed looks like
  await table(page, ['werewolf', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0, roleDeck: ['werewolf', ...villagers(6), 'cursed'] });
  await page.getByTestId('hud-role-list-btn').click();
  await page.getByTestId('drawer-tab-roles').click();
  await expect(page.getByTestId('role-list-item-cursed')).toBeVisible();
  await expect(page.getByTestId('role-list-wolf-total')).toHaveText(/1$/);
});

const reload = async (page: Page) => {
  await page.reload();
  await page.getByTestId('resume-match-btn').click();
};
const seerNight = (page: Page) => table(page, ['seer', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 1 });
const prints = (page: Page) => page.locator('[data-testid^="dock-player-bot_"]:not([disabled])');

test('the saved match the game writes itself holds the whole dealt role list', async ({ page }) => {
  await table(page, ['werewolf', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0, roleDeck: undefined });
  await page.evaluate(() => addEventListener('pagehide', () => sessionStorage.clear())); // after the app's own save on the way out
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect.poll(async () => (await saved(page))?.roleDeck?.length).toBe(8);
});

test('a Seer who has looked cannot look again after a reload right away', async ({ page }) => {
  await seerNight(page);
  await prints(page).first().click();
  await page.getByTestId('role-console-seer-confirm-btn').click();
  await expect(page.getByTestId('role-console-seer-result')).toBeVisible();
  const looked = (await saved(page))!.seerTargetTonightId;
  await reload(page);
  await expect(page.getByTestId('role-console-seer-result')).toBeVisible();
  await page.locator('[data-testid^="dock-player-bot_"]').last().click({ force: true });
  await expect(page.getByTestId('role-console-seer-confirm-btn')).toHaveCount(0);
  expect((await saved(page))!.seerTargetTonightId).toBe(looked);
});

test('a Seer who only tapped a seat finds it still chosen after a reload, not a silent look behind "Skip"', async ({ page }) => {
  await seerNight(page);
  await prints(page).first().click();
  await expect(page.getByTestId('role-console-seer-confirm-btn')).toBeVisible();
  await reload(page);
  await expect(page.getByTestId('role-console-seer-confirm-btn')).toBeVisible();
});

test('the pair I was shown stays at dawn when the bot Cupid\'s AI answer names another', async ({ page }) => {
  let pair: string[] = [];
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { solo: true } }));
  await page.route('**/api/ai/solo', (r) => {
    const { view } = r.request().postDataJSON() as { view: { step?: string; players: { id: string }[] } };
    if (view.step !== 'cupid') return r.fulfill({ json: { ok: false } });
    pair = view.players.map((p) => p.id).filter((id) => id.startsWith('bot_')).slice(-2);
    return r.fulfill({ json: { ok: true, decision: { kind: 'night', step: 'cupid', lovers: pair } } });
  });
  // only an answer for the forged table counts (the first match may have had a bot Cupid). The reloaded night asks at
  // once, so the old answer is dropped as the page leaves, not after it is back.
  page.on('request', (r) => void (r.isNavigationRequest() && r.frame() === page.mainFrame() && (pair = [])));
  // night 1, after Cupid's call: the scripted pick (me and the third bot) is already on the table
  await table(page, ['villager', 'cupid', 'werewolf', ...villagers(5)], { phase: 'night', round: 1, nightStepIndex: 0, lovesBot: 2, timerSeconds: 5 });
  const players = (await saved(page))!.players;
  const me = players.find((p) => !p.id.startsWith('bot_'))!;
  expect(me.loverId).toBeUndefined(); // the forge sets the pick, not the seats
  const lover = players.filter((p) => p !== me && p.id.startsWith('bot_'))[2].id;
  // the reloaded night asks the AI for the steps still to come, Cupid's included
  await expect.poll(() => pair.length, { timeout: 40_000 }).toBe(2);
  expect(pair).not.toContain(me.id);
  await expect
    .poll(async () => {
      const b = page.getByTestId('blindfold-skip-night-btn').first();
      if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      return (await saved(page))?.players.find((p) => p.id === me.id)?.loverId ?? null;
    })
    .toBe(lover);
});

// The owner's table (27/12): me the Cursed, one Wolf, one Villager. The bite makes it two Wolves of three.
const owners = { phase: 'night', round: 2, nightStepIndex: 0, dead: [3, 4, 5, 6, 7], biteMe: true };
const sleepThrough = async (page: Page) => {
  const skip = page.getByTestId('blindfold-skip-night-btn').first();
  await skip.click();
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 30_000 });
};
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}x${height}.png` });
  }
};

test('the bite that makes me the second Wolf of three goes straight to the result: no talk, no vote', async ({ page }) => {
  await table(page, ['cursed', 'werewolf', ...villagers(6)], owners);
  await sleepThrough(page);
  await expect(page.getByTestId('day-console-go-vote-btn')).toHaveCount(0);
  await page.getByTestId('gm-announcement-continue-btn').click();
  await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('day-console-go-vote-btn')).toHaveCount(0);
  await expect(page.getByTestId('voting-console-confirm-btn')).toHaveCount(0);
  await expect(page.getByTestId('gameover-couple-held')).toHaveCount(0);
});

test('a couple from both sides plays on, and the result says why the wolves had the numbers', async ({ page }) => {
  // the Wolf and the Villager are Lovers; the Villager is Mayor, so the two can hang me
  await table(page, ['cursed', 'werewolf', ...villagers(6)], {
    ...owners,
    pair: [1, 2],
    mayor: 2,
    names: { 1: 'Nguyễn Thị Phương Thảo', 2: 'Trần Hoàng Bảo Khánh' },
  });
  await sleepThrough(page);
  await expect(page.getByTestId('gameover-couple-held')).toHaveCount(0); // nothing is said while the match runs
  await page.getByTestId('gm-announcement-continue-btn').click();
  await expect(page.getByTestId('game-over-modal')).toHaveCount(0);
  await page.getByTestId('day-console-go-vote-btn').click();
  await page.getByTestId('vote-campfire-abstain-btn').click();
  const over = page.getByTestId('game-over-modal');
  await expect
    .poll(
      async () => {
        const next = page.getByTestId('gm-announcement-continue-btn');
        if (await next.isVisible()) await next.click({ timeout: 800 }).catch(() => {});
        return over.isVisible();
      },
      { timeout: 60_000 }
    )
    .toBe(true);
  await expect(page.getByTestId('gameover-couple-held')).toHaveText(
    'Đêm 2 Sói đã chiếm nửa làng, nhưng Nguyễn Thị Phương Thảo và Trần Hoàng Bảo Khánh là Tình Nhân khác phe nên ván chơi tiếp.'
  );
  await shot(page, 'result-couple');
  await expect(page.getByTestId('gameover-couple-held')).toBeInViewport();
});
