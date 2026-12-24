import { test, expect, type Browser, type Page } from '@playwright/test';
import { DONATE_ACCOUNT } from '../src/config/donate';

// The suggestion box end to end (player, then /admin) and the donation sheet. The box takes 3 messages per
// 10 minutes from one network, so this file needs a server with an empty box, as Playwright starts it.
const HOSTILE = '<img src=x onerror=alert(1)> javascript:alert(2) __proto__\n\u202Eabc';
const LONG = Array.from({ length: 12 }, (_, i) => `dòng ${i + 1}`).join('\n');
const SHOTS = process.env.SHOTS;
// Sheets slide in and their code loads on demand, so positions are polled.
const soft = expect.configure({ soft: true, timeout: 5_000 });

const open = async (browser: Browser, width: number, height: number, lang = 'vi') => {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1000, isMobile: width < 1000, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await context.addInitScript((l) => {
    localStorage.setItem('werewolf_3d_tour_done', '1');
    localStorage.setItem('werewolf_lang', l);
  }, lang);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('dialog', (d) => (problems.push(`dialog ${d.message()}`), void d.dismiss()));
  return { page, context, problems };
};
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const openBox = async (page: Page) => {
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('menu-feedback-btn').click();
  await expect(page.getByTestId('feedback-text')).toBeVisible();
};
/** Fully inside the screen and not covered. */
const reachable = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    // the screen and every scrolling or clipping box above it must show all of it
    const boxes = [new DOMRect(0, 0, innerWidth, innerHeight)];
    for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowY !== 'visible') boxes.push(p.getBoundingClientRect());
    const inside = boxes.every((b) => r.top >= b.top - 0.5 && r.left >= b.left - 0.5 && r.bottom <= b.bottom + 0.5 && r.right <= b.right + 0.5);
    if (el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'TEXTAREA') return `text overflows by ${el.scrollWidth - el.clientWidth}`;
    if (inside && el.contains(hit)) return 'ok';
    return `${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)} under ${hit?.tagName}.${hit?.getAttribute('data-testid') ?? hit?.className}`;
  });

test('players send from the title and from a match; the admin reads, approves and deletes', async ({ browser }) => {
  test.setTimeout(180_000);
  const { page, context, problems } = await open(browser, 390, 844);
  await page.goto('/');

  await openBox(page);
  await expect(page.getByTestId('feedback-send')).toBeDisabled();
  await page.getByTestId('feedback-text').fill(HOSTILE);
  // closed by mistake: the words stay
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('feedback-sheet')).toHaveCount(0);
  await openBox(page);
  await expect(page.getByTestId('feedback-text')).toHaveValue(HOSTILE);
  // no network: says so, the words stay
  await context.setOffline(true);
  await page.getByTestId('feedback-send').click();
  await expect(page.getByTestId('feedback-error')).toBeVisible();
  await expect(page.getByTestId('feedback-text')).toHaveValue(HOSTILE);
  await context.setOffline(false);
  await shot(page, 'feedback-390x844');
  const sent = page.waitForRequest('**/api/feedback');
  await page.getByTestId('feedback-send').click();
  const body = (await sent).postDataJSON();
  expect(Object.keys(body).sort()).toEqual(['info', 'text']);
  expect(Object.keys(body.info).sort()).toEqual(['device', 'lang', 'screen', 'version', 'where']);
  expect(body.info).toMatchObject({ lang: 'vi', screen: '390x844', where: 'home' });
  await expect(page.getByTestId('feedback-done')).toBeVisible();
  await shot(page, 'feedback-done-390x844');
  await page.keyboard.press('Escape');
  await openBox(page);
  await expect(page.getByTestId('feedback-text')).toHaveValue('');
  await page.keyboard.press('Escape');

  // from inside a match, through the pause menu; the match waits meanwhile
  for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn', 'hud-pause-btn']) await page.getByTestId(id).click();
  await shot(page, 'pause-menu-390x844');
  await page.getByTestId('pause-feedback-btn').click();
  await page.getByTestId('feedback-text').fill(LONG);
  const inGame = page.waitForRequest('**/api/feedback');
  await page.getByTestId('feedback-send').click();
  const second = (await inGame).postDataJSON();
  expect(second.info.where).toBe('solo');
  expect(JSON.stringify(second)).not.toMatch(/role|token|werewolf|seer/i);
  await expect(page.getByTestId('feedback-done')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-modal')).toBeVisible();

  // third is the last one for ten minutes; the fourth is told how long
  await page.getByTestId('pause-feedback-btn').click();
  await page.getByTestId('feedback-text').fill('<b>ba</b> ' + '🐺'.repeat(960));
  await expect(page.getByTestId('feedback-count')).toHaveText('970/1000');
  await page.getByTestId('feedback-send').click();
  await expect(page.getByTestId('feedback-done')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('pause-feedback-btn').click();
  await page.getByTestId('feedback-text').fill('lần bốn');
  await page.getByTestId('feedback-send').click();
  await expect(page.getByTestId('feedback-error')).toHaveText(/(9|10) phút nữa/);
  await expect(page.getByTestId('feedback-text')).toHaveValue('lần bốn');
  await shot(page, 'feedback-limited-390x844');
  expect(problems.filter((p) => !/WebSocket/.test(p))).toEqual([]);
  await context.close();

  const admin = await open(browser, 390, 844);
  const a = admin.page;
  expect((await a.request.get('/api/admin/feedback')).status()).toBe(401);
  await a.goto('/admin');
  await a.getByTestId('admin-password').fill(process.env.ADMIN_PASSWORD!);
  await a.getByTestId('admin-login-btn').click();
  await expect(a.getByTestId('admin-tab-feedback')).toHaveText(/Góp ý \(3\)/);
  await a.getByTestId('admin-tab-feedback').click();
  const rows = a.getByTestId('admin-feedback-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('<b>ba</b>');
  await expect(rows.nth(2).getByTestId('admin-feedback-text')).toHaveText('<img src=x onerror=alert(1)> javascript:alert(2) __proto__\nabc', { useInnerText: true });
  await expect(rows.nth(2)).toContainText('Khách');
  await expect(rows.nth(2)).toContainText('390x844');
  expect(await a.locator('img[src="x"], a[href^="javascript"], [data-testid="admin-feedback-text"] *').count()).toBe(0);
  expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(a, 'admin-390x844');
  await rows.nth(1).getByRole('button', { name: 'Xem hết' }).click();
  await expect(rows.nth(1).getByRole('button', { name: 'Gập lại' })).toBeVisible();
  await a.setViewportSize({ width: 1280, height: 800 });
  await shot(a, 'admin-1280x800');

  await rows.nth(2).getByTestId('admin-feedback-approve').click();
  await expect(rows).toHaveCount(2);
  await expect(a.getByTestId('admin-tab-feedback')).toHaveText(/Góp ý \(2\)/);
  await a.getByTestId('admin-feedback-approved').click();
  await expect(rows).toHaveCount(1);
  await shot(a, 'admin-approved-1280x800');
  await rows.nth(0).getByTestId('admin-feedback-approve').click(); // unapprove
  await expect(rows).toHaveCount(0);
  await a.getByTestId('admin-feedback-new').click();
  await expect(rows).toHaveCount(3);

  // one at a time, asked once
  await rows.nth(0).getByTestId('admin-feedback-delete').click();
  await shot(a, 'admin-confirm-1280x800');
  await a.getByRole('button', { name: 'Huỷ' }).click();
  await expect(rows).toHaveCount(3);
  await rows.nth(0).getByTestId('admin-feedback-delete').click();
  await a.getByTestId('admin-feedback-confirm').click();
  await expect(rows).toHaveCount(2);
  await rows.nth(0).getByTestId('admin-feedback-delete-sender').click();
  await expect(a.getByRole('alertdialog')).toContainText('2');
  await a.getByRole('button', { name: 'Huỷ' }).click();
  // keep one by approving it, then clear the rest of "New"
  await rows.nth(1).getByTestId('admin-feedback-approve').click();
  await expect(rows).toHaveCount(1);
  await expect(a.getByTestId('admin-feedback-delete-new')).toHaveText('Xoá hết mục Mới (1)');
  await shot(a, 'admin-delete-new-1280x800');
  await a.getByTestId('admin-feedback-delete-new').click();
  await expect(a.getByRole('alertdialog')).toContainText('Xoá cả 1 góp ý mới?');
  await a.getByTestId('admin-feedback-confirm').click();
  await expect(rows).toHaveCount(0);
  await expect(a.getByTestId('admin-tab-feedback')).toHaveText('Góp ý');
  await a.getByTestId('admin-feedback-approved').click();
  await expect(rows).toHaveCount(1);
  await expect(a.getByTestId('admin-feedback-delete-new')).toHaveCount(0);
  await rows.nth(0).getByTestId('admin-feedback-delete').click();
  await a.getByTestId('admin-feedback-confirm').click();
  await expect(rows).toHaveCount(0);
  expect(admin.problems).toEqual([]);
  await admin.context.close();
});

const SIZES = [[390, 844], [390, 664], [844, 390], [667, 375], [1280, 800]];

test('sideways with the keyboard up, the note under the box is seen whole or not at all', async ({ browser }) => {
  const { page, context } = await open(browser, 667, 375);
  await page.goto('/');
  await openBox(page);
  const wholeOrGone = async (width: number, heights: number[]) => {
    for (const height of heights) {
      await page.setViewportSize({ width, height });
      await soft
        .poll(
          () =>
            page.evaluate(() => {
              const body = document.querySelector('[data-testid="feedback-sheet"] .sheet-body')!;
              const note = body.querySelector('p.text-fg-muted')!.getBoundingClientRect();
              const edge = body.getBoundingClientRect().bottom;
              return note.height === 0 || note.bottom <= edge + 1 || note.top >= edge;
            }),
          { message: `${width}x${height}` }
        )
        .toBe(true);
    }
  };
  await wholeOrGone(667, [175, 185, 195, 200, 240, 375]);
  await wholeOrGone(568, [175, 180, 200, 320]);
  // a failed send puts its own line above the note
  await page.route('**/api/feedback', (route) => route.abort());
  await page.getByTestId('feedback-text').fill('x');
  await page.getByTestId('feedback-send').click();
  await expect(page.getByTestId('feedback-error')).toBeVisible();
  await wholeOrGone(667, [200, 220, 240, 259, 260, 280, 375]);
  await wholeOrGone(568, [200, 220, 240, 320]);
  await context.close();
});

test('both menus, the box and the donation sheet fit every screen, in both languages', async ({ browser }) => {
  test.setTimeout(240_000);
  for (const lang of ['vi', 'en']) {
    const { page, context, problems } = await open(browser, 390, 844, lang);
    await page.goto('/');
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const tag = `${lang}-${width}x${height}`;

      await page.getByTestId('title-menu-btn').click();
      await expect(page.getByTestId('menu-donate-btn')).toBeVisible();
      await shot(page, `menu-${tag}`);
      // no label spills out of its button
      const spilled = await page.getByTestId('guide-options-menu').locator('button').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
      expect.soft(spilled, tag).toEqual([]);
      for (const id of ['menu-feedback-btn', 'menu-donate-btn']) await soft.poll(() => reachable(page, id), { message: `${tag} ${id}` }).toBe('ok');
      await page.getByTestId('menu-donate-btn').click();
      await expect(page.getByTestId('donate-qr')).toHaveJSProperty('complete', true);
      for (const id of ['donate-qr', 'donate-account', 'donate-save', 'donate-copy']) await soft.poll(() => reachable(page, id), { message: `${tag} ${id}` }).toBe('ok');
      await expect(page.getByTestId('donate-account')).toHaveText(DONATE_ACCOUNT);
      await page.getByTestId('donate-copy').click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(DONATE_ACCOUNT);
      await shot(page, `donate-${tag}`);
      const download = page.waitForEvent('download');
      await page.getByTestId('donate-save').click();
      expect((await download).suggestedFilename()).toBe('ung-ho-ma-soi.png');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('donate-sheet')).toHaveCount(0);

      // an on-screen keyboard: what it leaves still shows the box and Send
      await openBox(page);
      await page.getByTestId('feedback-text').fill('x'.repeat(950));
      await page.waitForTimeout(400);
      await shot(page, `box-${tag}`);
      for (const id of ['feedback-text', 'feedback-send']) await soft.poll(() => reachable(page, id), { message: `${tag} ${id}` }).toBe('ok');
      const keyboard = height > 500 ? Math.round(height * 0.55) : 180;
      await page.setViewportSize({ width, height: keyboard });
      await page.waitForTimeout(300);
      for (const id of ['feedback-text', 'feedback-send', 'feedback-count']) await soft.poll(() => reachable(page, id), { message: `${tag} keyboard ${id}` }).toBe('ok');
      await shot(page, `keyboard-${tag}`);
      // an iPhone keyboard only covers the page, it does not resize it: the box must sit in the top half
      await page.setViewportSize({ width, height });
      if (height > width) expect.soft((await page.getByTestId('feedback-send').boundingBox())!.y + 48, `${tag} above the keyboard`).toBeLessThanOrEqual(height * 0.62);
      await page.getByTestId('feedback-text').fill('');
      await page.keyboard.press('Escape');
    }
    expect(problems.filter((p) => !/WebSocket/.test(p))).toEqual([]);
    await context.close();
  }
});

test('the pause menu keeps its button reachable on every screen', async ({ browser }) => {
  test.setTimeout(180_000);
  for (const lang of ['vi', 'en']) {
    const { page, context } = await open(browser, 390, 844, lang);
    await page.goto('/');
    for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click();
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.keyboard.press('p');
      await page.waitForTimeout(500);
      await shot(page, `pause-${lang}-${width}x${height}`);
      const spilled = await page.getByTestId('pause-modal').locator('button').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
      expect.soft(spilled, `${lang}-${width}x${height}`).toEqual([]);
      await page.getByTestId('pause-feedback-btn').scrollIntoViewIfNeeded();
      await soft.poll(() => reachable(page, 'pause-feedback-btn'), { message: `${lang}-${width}x${height}` }).toBe('ok');
      await soft.poll(() => reachable(page, 'pause-resume-btn'), { message: `${lang}-${width}x${height} resume` }).toBe('ok');
      // the usual phone shows the whole sheet, Leave included, without a scroll
      if (width === 390 && height === 844) {
        await page.getByTestId('pause-modal').locator('.sheet-body').evaluate((el) => el.scrollTo(0, 0));
        await soft.poll(() => reachable(page, 'pause-leave-btn'), { message: `${lang} leave` }).toBe('ok');
      }
      await page.keyboard.press('p');
      await expect(page.getByTestId('pause-modal')).toHaveCount(0);
    }
    await context.close();
  }
});

test('the Game Master menu opens the box too', async ({ browser }) => {
  const { page, context } = await open(browser, 390, 844);
  await page.goto('/');
  for (const id of ['title-play-gm-btn', 'lobby-open-gm-panel-btn', 'gm-menu-btn']) await page.getByTestId(id).click();
  await page.getByTestId('gm-feedback-btn').click({ timeout: 10_000 });
  await page.getByTestId('feedback-text').fill('từ bàn Quản trò');
  const sent = page.waitForRequest('**/api/feedback');
  await page.getByTestId('feedback-send').click();
  expect((await sent).postDataJSON().info.where).toBe('gm');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('feedback-sheet')).toHaveCount(0);
  await expect(page.getByTestId('gm-menu-btn')).toBeVisible(); // still at the table
  await context.close();
});

test('typing in the box never turns the camera, and Back closes it before the pause sheet', async ({ browser }) => {
  const { page, context } = await open(browser, 1280, 800);
  await page.goto('/');
  for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn', 'hud-pause-btn']) await page.getByTestId(id).click();
  await expect(page.getByTestId('pause-view-campfire')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('pause-feedback-btn').click();
  await page.getByTestId('feedback-text').fill('');
  await page.getByTestId('feedback-text').pressSequentially('bBb');
  await expect(page.getByTestId('feedback-text')).toHaveValue('bBb');
  await page.goBack();
  await expect(page.getByTestId('feedback-sheet')).toHaveCount(0);
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await expect(page.getByTestId('pause-view-campfire')).toHaveAttribute('aria-pressed', 'true');
  await context.close();
});
