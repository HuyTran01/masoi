import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

// The Game Master match ends with the story scroll, on the host and on three phones; an undo takes it back.
const tap = (page: Page, id: string) => page.getByTestId(id).click();
const quiet = { path: 'e2e/quiet-audio.js' };

/** A phone, with everything the server ever sent it. */
async function joinPhone(browser: Browser, code: string, name: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const heard: string[] = [];
  page.on('websocket', (ws) => ws.on('framereceived', (f) => heard.push(String(f.payload))));
  page.on('response', async (r) => {
    if (r.url().includes('/api/gm-rooms/')) heard.push(await r.text().catch(() => ''));
  });
  await page.addInitScript(quiet);
  await page.goto(`/?gm=${code}`);
  await page.getByTestId('gm-player-name-input').fill(name);
  await page.getByTestId('gm-player-join-btn').click();
  await expect(page.getByTestId('gm-player-seat-name')).toContainText(name);
  return { context, page, heard };
}
type Phone = Awaited<ReturnType<typeof joinPhone>>;

const PHONES = ['Nguyễn Hoàng Thiên Bảo Ngọc', 'Bình', 'Chi'];

async function openPanel(host: Page) {
  await host.addInitScript(quiet);
  await host.goto('/');
  await tap(host, 'title-play-gm-btn');
  await tap(host, 'lobby-open-gm-panel-btn');
}

const move = (host: Page) => host.locator('[data-testid="gm-next-step-btn"], [data-testid="gm-resolve-night-btn"]');
const seat = (host: Page, n: number) => host.locator(`button[data-seat="${n}"]`);

/** Walks one night to dawn; `picks` maps a role in the header to the seat to tap for it. */
async function night(host: Page, picks: Array<[RegExp, number]> = []) {
  for (let step = 0; step < 14; step++) {
    const title = await host.getByRole('heading', { level: 1 }).innerText();
    const pick = picks.find(([role]) => role.test(title));
    if (pick && (await seat(host, pick[1]).isEnabled())) await seat(host, pick[1]).click();
    const last = (await move(host).getAttribute('data-testid')) === 'gm-resolve-night-btn';
    await move(host).click();
    if (last) return;
  }
  throw new Error('the night did not end');
}

async function toVote(host: Page) {
  if (await host.getByTestId('gm-to-talk-btn').isVisible()) await tap(host, 'gm-to-talk-btn');
  if (await host.getByTestId('gm-to-vote-btn').isVisible()) await tap(host, 'gm-to-vote-btn');
}

async function hang(host: Page, n: number) {
  await toVote(host);
  await seat(host, n).click();
  await tap(host, 'gm-execute-lynch-btn');
  const read = host.getByTestId('gm-dismiss-lynch-banner-btn');
  if (await read.isVisible()) await read.click();
}

/** The scroll's words, picture by picture, then closed again. */
async function readScroll(page: Page) {
  await tap(page, 'gameover-story-btn');
  await expect(page.getByTestId('story-scroll')).toBeVisible();
  const text = await page.getByTestId('story-panel').locator('.story-caption').allInnerTexts();
  await tap(page, 'story-close-btn');
  await expect(page.getByTestId('story-scroll')).toHaveCount(0);
  return text.join('\n').replace(/\u00a0/g, ' ');
}

const noStory = async (phones: Phone[], sent: string[], when: string) => {
  for (const [i, p] of phones.entries()) {
    await expect(p.page.getByTestId('gameover-story-btn'), `${when}: phone ${i}`).toHaveCount(0);
    expect(p.heard.filter((m) => m.includes('"tale"')), `${when}: wire of phone ${i}`).toEqual([]);
  }
  expect(sent.filter((m) => m.includes('"tale"')), `${when}: host sent it`).toEqual([]);
};

const closeAll = (phones: Phone[]) => Promise.all(phones.map((p: { context: BrowserContext }) => p.context.close()));

test('virtual cards: the tale reaches every machine at the end only, follows an undo, and survives a reload', async ({ page: host, browser }) => {
  test.setTimeout(240_000);
  const sent: string[] = [];
  host.on('request', (r) => {
    if (r.url().endsWith('/sync')) sent.push(r.postData() ?? '');
  });
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  const code = (await host.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];
  await host.getByTestId('gm-menu').locator('header button').click();
  const phones: Phone[] = [];
  for (const name of PHONES) phones.push(await joinPhone(browser, code, name));
  await expect(host.locator('[data-seat="3"]')).toContainText('Chi');

  await tap(host, 'gm-menu-btn');
  if (!(await host.getByTestId('gm-seat-card-1').isVisible())) await tap(host, 'gm-player-list-toggle');
  for (const [i, role] of ['werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'villager', 'villager', 'villager'].entries())
    await host.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  // Nobody typed seats 6 and 7: each has whatever village name it was given.
  const [six, seven] = await Promise.all([6, 7].map((n) => host.getByTestId(`gm-seat-card-${n}`).locator('input').inputValue()));
  expect(six && seven && six !== seven).toBeTruthy();
  await host.getByTestId('gm-menu').locator('header button').click();
  await tap(host, 'gm-start-match-btn');
  await tap(host, 'gm-enter-night-btn');

  // Night 1: the pack bites seat 6, the Seer looks at seat 1.
  await night(host, [[/Sói|Werew/, 6], [/Tiên Tri|Seer/, 1]]);
  await noStory(phones, sent, 'dawn 1');
  // A mid-game undo, then the same night again with another victim: the tale must tell the second one.
  await tap(host, 'gm-undo-btn');
  await seatReset(host);
  await night(host, [[/Sói|Werew/, 7], [/Tiên Tri|Seer/, 1]]);
  await hang(host, 1); // a wolf
  await noStory(phones, sent, 'night 2');
  await host.reload(); // mid-game
  await night(host, [[/Sói|Werew/, 8]]);
  await hang(host, 2); // the last wolf

  await expect(host.getByTestId('gm-victory-modal')).toBeVisible();
  const told = await readScroll(host);
  expect(told).toContain('Sói vồ Dân Làng');
  expect(told).toMatch(/Làng treo trúng Ma Sói/);
  expect(told).not.toMatch(/phiếu|\?/);
  // The night that was taken back is not told: seat 6 was its victim, seat 7 the real one.
  expect(told).toContain(`Sói vồ Dân Làng ${seven}`);
  expect(told).not.toContain(`Sói vồ Dân Làng ${six}`);
  for (const p of phones) expect(await readScroll(p.page)).toBe(told);
  // The wire check above can only mean something if the story does arrive this way.
  for (const p of phones) expect(p.heard.some((m) => m.includes('"tale"'))).toBe(true);
  // Each phone has its own red paper with its own name; the moderator's machine has none.
  await expect(host.getByTestId('gift-word-btn')).toHaveCount(0);
  for (const [i, p] of phones.entries()) {
    await tap(p.page, 'gift-word-btn');
    await expect(p.page.locator('[data-testid="gift-sheet"] [data-word-art]')).toHaveAttribute('aria-label', new RegExp(PHONES[i]));
    if (i === 0) {
      const [file] = await Promise.all([p.page.waitForEvent('download'), tap(p.page, 'gift-send-btn')]);
      expect(file.suggestedFilename()).toMatch(/\.png$/);
      await p.page.screenshot({ path: test.info().outputPath('gift-phone.png') });
    }
    await tap(p.page, 'gift-close-btn');
    await expect(p.page.getByTestId('gift-sheet')).toHaveCount(0);
  }

  await host.reload();
  await phones[0].page.reload();
  expect(await readScroll(host)).toBe(told);
  expect(await readScroll(phones[0].page)).toBe(told);

  // Undo from the result screen with a phone reading: the scroll shuts and the tale is gone.
  await tap(phones[1].page, 'gameover-story-btn');
  await expect(phones[1].page.getByTestId('story-scroll')).toBeVisible();
  for (const p of phones) p.heard.length = 0;
  sent.length = 0;
  await tap(host, 'gm-undo-btn');
  await expect(phones[1].page.getByTestId('story-scroll')).toHaveCount(0);
  await noStory(phones, sent, 'undone');
  for (const p of phones) await expect(p.page.getByTestId('gift-word-btn')).toHaveCount(0);

  // Decided differently: nobody hangs, one more night, then the wolf.
  await toVote(host);
  await tap(host, 'gm-skip-lynch-btn');
  await night(host);
  await hang(host, 2);
  await expect(host.getByTestId('gm-victory-modal')).toBeVisible();
  const retold = await readScroll(host);
  expect(retold).toContain('Cả làng không treo ai.');
  expect(retold).not.toBe(told);
  for (const p of phones) expect(await readScroll(p.page)).toBe(retold);

  await tap(host, 'gm-play-new-match-btn');
  for (const p of phones) await expect(p.page.getByTestId('gameover-story-btn')).toHaveCount(0);
  await closeAll(phones);
});

/** An undone night keeps its picks on the table: take them off so the next taps choose afresh. */
async function seatReset(host: Page) {
  await host.reload(); // a reload in the middle of a taken-back night must change nothing
  await expect(host.getByTestId('gm-next-step-btn').or(host.getByTestId('gm-resolve-night-btn'))).toBeVisible();
  for (let i = 0; i < 10; i++) {
    const back = host.getByTestId('gm-back-step-btn');
    if (!(await back.isVisible())) return;
    await back.click();
  }
}

test('real cards: seats found on Night 1 are told by their real role, on the host and on the phones', async ({ page: host, browser }) => {
  test.setTimeout(240_000);
  const sent: string[] = [];
  host.on('request', (r) => {
    if (r.url().endsWith('/sync')) sent.push(r.postData() ?? '');
  });
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-mode-physical-cards-btn');
  await host.getByTestId('gm-menu').locator('header button').click();
  await tap(host, 'gm-add-phones-btn');
  const code = (await host.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];
  const phones: Phone[] = [];
  for (const name of PHONES) phones.push(await joinPhone(browser, code, name));
  await expect(host.locator('[data-seat="3"]')).toContainText('Chi');

  await tap(host, 'gm-start-match-btn'); // nobody has typed a card
  await tap(host, 'gm-enter-night-btn');
  const unknown = host.locator('button[data-seat]:not(:has([data-role])):enabled');
  for (let step = 0; step < 14; step++) {
    while (/(Chạm|Tap) (thêm )?\d+ (more )?(ghế|seat)/.test(await move(host).innerText())) await unknown.first().click();
    if (/Cupid/.test(await host.getByRole('heading', { level: 1 }).innerText())) {
      const village = host.locator('button[data-seat]:enabled:not(:has([data-role="werewolf"], [data-role="wolf_pup"]))');
      await village.nth(0).click();
      await village.nth(1).click();
    }
    const last = (await move(host).getAttribute('data-testid')) === 'gm-resolve-night-btn';
    await move(host).click();
    if (last) break;
  }
  await noStory(phones, sent, 'dawn 1');

  const over = host.getByTestId('gm-victory-modal');
  for (let day = 0; day < 8 && !(await over.isVisible()); day++) {
    await tap(host, 'gm-peek-roles-btn');
    const wolves = await host.locator('[data-seat]:has([data-role="werewolf"], [data-role="wolf_pup"])').evaluateAll((all) => all.map((s) => Number(s.getAttribute('data-seat'))));
    await tap(host, 'gm-peek-roles-btn');
    await toVote(host);
    let target = 0;
    for (const n of wolves) if (!target && (await seat(host, n).isEnabled())) target = n;
    await hang(host, target);
    if (!(await over.isVisible())) await night(host);
  }
  await expect(over).toBeVisible();
  const told = await readScroll(host);
  expect(told).toMatch(/Làng treo trúng/);
  expect(told).not.toMatch(/phiếu|\?/);
  for (const p of phones) expect(await readScroll(p.page)).toBe(told);
  await closeAll(phones);
});
