import { test, expect, type Page } from '@playwright/test';

// The four named views: every press of a button or of B must land, or say why it waits.
const VIEWS = ['campfire', 'first_person', 'third_person', 'overhead'] as const;
type View = (typeof VIEWS)[number];

test.describe.configure({ timeout: 150_000 });

const view = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VILLAGE_DEBUG__?: { getState(): { cameraPreset: string } } }).__VILLAGE_DEBUG__?.getState().cameraPreset);
const locked = (page: Page) => page.evaluate(() => Boolean(document.pointerLockElement));

/** Headless Chromium has no real pointer lock: a stand-in that answers like the browser, or refuses. */
async function fakePointerLock(page: Page, refuse = false) {
  await page.addInitScript((refuse) => {
    let held: Element | null = null;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => held });
    const tell = (name: string) => setTimeout(() => document.dispatchEvent(new Event(name)), 0);
    Element.prototype.requestPointerLock = function (this: Element) {
      if (!refuse) held = this;
      tell(refuse ? 'pointerlockerror' : 'pointerlockchange');
      return refuse ? Promise.reject(new Error('refused')) : Promise.resolve();
    };
    document.exitPointerLock = () => {
      held = null;
      tell('pointerlockchange');
    };
  }, refuse);
}

async function startSolo(page: Page, role = 'werewolf') {
  await page.addInitScript((role) => {
    localStorage.setItem('werewolf_pref_role', role);
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 120, botStepSec: 3, dayDiscussSec: 300, dayVoteSec: 60 }));
  }, role);
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect.poll(() => view(page)).toBe('campfire');
}

async function toDay(page: Page) {
  await expect
    .poll(async () => {
      for (const id of ['blindfold-skip-night-btn', 'role-console-confirm-btn', 'night-death-continue-btn', 'gm-announcement-continue-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return (await page.getByTestId('day-discussion-console').isVisible()) && !(await page.getByTestId('gm-announcement-overlay').isVisible());
    }, { timeout: 90_000, intervals: [400] })
    .toBe(true);
}

/** Opens the menu and presses a view; the menu closes itself. */
async function pick(page: Page, v: View) {
  await page.getByTestId('hud-pause-btn').click();
  await page.getByTestId(`pause-view-${v}`).click();
  await expect(page.getByTestId('pause-modal')).toBeHidden();
}

async function lit(page: Page) {
  await page.getByTestId('hud-pause-btn').click();
  const on: View[] = [];
  for (const v of VIEWS) if ((await page.getByTestId(`pause-view-${v}`).getAttribute('aria-pressed')) === 'true') on.push(v);
  await page.getByTestId('pause-resume-btn').click();
  return on;
}

test('each of the four buttons lands on its own view, also when pressed again', async ({ page }) => {
  await startSolo(page);
  for (const v of [...VIEWS, 'campfire' as const]) {
    for (let press = 0; press < 2; press++) {
      await pick(page, v);
      await expect.poll(() => view(page), `${v}, press ${press + 1}`).toBe(v);
      expect(await lit(page)).toEqual([v]);
    }
    await page.keyboard.press('Escape'); // gives the mouse back if the second press took it
  }
});

test('B goes round the views in menu order, with chat, notes or the role card open, and stays a letter in the chat box', async ({ page }) => {
  await startSolo(page);
  await toDay(page);
  for (const v of ['first_person', 'third_person', 'overhead', 'campfire']) {
    await page.keyboard.press('KeyB');
    await expect.poll(() => view(page)).toBe(v);
  }
  await expect(page.getByTestId('camera-mode-toast')).toContainText('Toàn cảnh · 1/4');
  await page.keyboard.press('KeyV'); // the old cycle key is gone
  await page.waitForTimeout(500);
  expect(await view(page)).toBe('campfire');

  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.getByTestId('hud-chat-btn').click();
  await expect(page.getByTestId('chat-drawer')).toBeVisible();
  await blur();
  await page.keyboard.press('KeyB');
  await expect.poll(() => view(page), 'chat open').toBe('first_person');
  const box = page.getByTestId('chat-drawer').locator('input[type="text"], textarea, input:not([type])').last();
  await box.click();
  await page.keyboard.press('KeyB');
  await expect(box).toHaveValue('b');
  expect(await view(page), 'typing').toBe('first_person');
  await box.fill('');
  await blur();
  await page.keyboard.press('Escape');

  await page.keyboard.press('KeyN');
  await page.keyboard.press('KeyB');
  await expect.poll(() => view(page), 'notebook open').toBe('third_person');
  await page.keyboard.press('KeyN');
  await page.keyboard.press('KeyC');
  await expect(page.getByTestId('role-card-modal')).toBeVisible();
  await page.keyboard.press('KeyB');
  await expect.poll(() => view(page), 'role card open').toBe('overhead');
});

test('the menu button works with the chat open', async ({ page }) => {
  await startSolo(page);
  await toDay(page);
  await page.getByTestId('hud-chat-btn').click();
  await expect(page.getByTestId('chat-drawer')).toBeVisible();
  await page.getByTestId('hud-pause-btn').click();
  await expect(page.getByTestId('pause-modal')).toBeVisible();
});

test('a view picked while asleep is kept, says so, and is there on waking', async ({ page }) => {
  await startSolo(page, 'villager');
  await expect(page.getByTestId('blindfold-skip-night-btn')).toBeVisible();
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('camera-mode-toast')).toContainText('khi thức dậy');
  await toDay(page);
  await expect.poll(() => view(page)).toBe('first_person');
});

test('mouse look: the lit view takes the mouse, Esc gives it back and keeps the view', async ({ page }) => {
  await fakePointerLock(page);
  await startSolo(page);
  for (const v of ['first_person', 'third_person'] as const) {
    await pick(page, v);
    expect(await locked(page), 'choosing a view never takes the mouse').toBe(false);
    await pick(page, v);
    await expect.poll(() => locked(page)).toBe(true);
    await page.keyboard.press('Escape');
    await expect.poll(() => locked(page)).toBe(false);
    expect(await view(page)).toBe(v);
  }
  // B to an outside view frees a locked mouse
  await pick(page, 'third_person');
  await expect.poll(() => locked(page)).toBe(true);
  await page.keyboard.press('KeyB');
  await expect.poll(() => locked(page)).toBe(false);
  expect(await view(page)).toBe('overhead');
});

test('a refused mouse lock says so', async ({ page }) => {
  await fakePointerLock(page, true);
  await startSolo(page);
  await pick(page, 'first_person');
  await pick(page, 'first_person');
  await expect(page.getByTestId('camera-mode-toast')).toContainText('Chưa khóa được chuột');
});

test('the 2D village has no view buttons', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect(page.getByTestId('village-2d-fallback')).toBeVisible();
  await page.getByTestId('hud-pause-btn').click();
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await expect(page.locator('[data-testid^="pause-view-"]')).toHaveCount(0);
});
