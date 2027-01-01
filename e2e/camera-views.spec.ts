import { test, expect, type Page } from '@playwright/test';
import { forgetMatch } from './forget.ts';

// The four named views: every press of a button or of B must land, or say why it waits.
const VIEWS = ['campfire', 'first_person', 'third_person', 'overhead'] as const;
type View = (typeof VIEWS)[number];

test.describe.configure({ timeout: 150_000 });

type Point = { x: number; y: number; z: number };
type Debug = { __VILLAGE_DEBUG__?: { getState(): { cameraPreset: string; bodyVisible: boolean; camPos: Point; fpvYaw: number } } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Debug).__VILLAGE_DEBUG__?.getState());
const view = async (page: Page) => (await state(page))?.cameraPreset;
const locked = (page: Page) => page.evaluate(() => Boolean(document.pointerLockElement));
const toast = (page: Page) => page.getByTestId('camera-mode-toast');

/**
 * The old menu's ids are matched too (first person, behind, and its 360° button where the fire view now sits), so the
 * cause tests below fail on the old build on what it does, not on a missing id.
 */
const button = (page: Page, v: View) => {
  const old = { campfire: 'toggle-freelook-btn', first_person: 'pause-toggle-fpv-btn', third_person: 'pause-toggle-tpv-btn', overhead: 'switch-camera-preset-btn' }[v];
  return page.locator(`[data-testid="pause-view-${v}"], [data-testid="${old}"]`);
};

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

async function enterSolo(page: Page) {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
}

async function startSolo(page: Page, role = 'werewolf') {
  await page.addInitScript((role) => {
    localStorage.setItem('werewolf_pref_role', role);
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 120, botStepSec: 3, dayDiscussSec: 300, dayVoteSec: 60 }));
  }, role);
  await enterSolo(page);
  await expect.poll(() => view(page)).toBe('campfire');
}

async function toDawnBoard(page: Page) {
  await expect
    .poll(async () => {
      for (const id of ['blindfold-skip-night-btn', 'role-console-confirm-btn', 'night-death-continue-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return page.getByTestId('gm-announcement-overlay').isVisible();
    }, { timeout: 90_000, intervals: [400] })
    .toBe(true);
}

async function toDay(page: Page) {
  await toDawnBoard(page);
  await expect
    .poll(async () => {
      for (const id of ['night-death-continue-btn', 'gm-announcement-continue-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return (await page.getByTestId('day-discussion-console').isVisible()) && !(await page.getByTestId('gm-announcement-overlay').isVisible());
    }, { timeout: 30_000, intervals: [400] })
    .toBe(true);
}

async function openMenu(page: Page) {
  await page.getByTestId('hud-pause-btn').click();
  await expect(page.getByTestId('pause-resume-btn')).toBeVisible();
}

/** Opens the menu and presses a view; the menu closes itself. */
async function pick(page: Page, v: View) {
  await openMenu(page);
  await button(page, v).click();
  await expect(page.getByTestId('pause-modal')).toBeHidden();
}

async function lit(page: Page) {
  await openMenu(page);
  const on: View[] = [];
  for (const v of VIEWS) if ((await button(page, v).getAttribute('aria-pressed')) === 'true') on.push(v);
  await page.getByTestId('pause-resume-btn').click();
  return on;
}

/** Takes the mouse: the old 360° button, or the lit first-person button. */
async function lockMouse(page: Page) {
  await openMenu(page);
  const old = page.getByTestId('toggle-freelook-btn');
  if (await old.isVisible()) await old.click();
  else {
    await button(page, 'first_person').click();
    await pick(page, 'first_person');
  }
}

const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** One press of B moves the view. */
async function bAnswers(page: Page, where: string) {
  const before = await view(page);
  await page.keyboard.press('KeyB');
  await expect.poll(() => view(page), { message: where, timeout: 4000 }).not.toBe(before);
}

test('the menu has the four named views, each lands on itself and alone is lit', async ({ page }) => {
  await startSolo(page);
  for (const v of ['first_person', 'third_person', 'overhead', 'campfire'] as const) {
    await pick(page, v);
    await expect.poll(() => view(page), v).toBe(v);
    expect(await lit(page)).toEqual([v]);
  }
  await openMenu(page);
  await expect(page.locator('[data-testid^="pause-view-"]')).toHaveText(['Toàn cảnh', 'Mắt mình', 'Sau lưng', 'Trên cao']);
});

test('pressing the lit view again stays on it', async ({ page }) => {
  await startSolo(page);
  for (const v of ['first_person', 'third_person'] as const) {
    await pick(page, v);
    await expect.poll(() => view(page)).toBe(v);
    await pick(page, v); // on a desktop this also takes the mouse
    await page.waitForTimeout(500);
    expect(await view(page), v).toBe(v);
    await page.evaluate(() => document.exitPointerLock?.()); // not Escape: with no lock that opens the menu
  }
});

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** A real drag across the middle of the village. */
async function drag(page: Page) {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2 + 150, height / 2 + 30, { steps: 10 });
  await page.mouse.up();
}

test('dragged and zoomed away, the lit outside view comes back to its frame when pressed again', async ({ page }) => {
  await startSolo(page);
  await toDay(page);
  for (const v of ['campfire', 'overhead'] as const) {
    await pick(page, v);
    await page.waitForTimeout(1500);
    const home = (await state(page))!.camPos;
    await drag(page);
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => distance((await state(page))!.camPos, home), { message: `${v}: dragged away` }).toBeGreaterThan(2);
    await pick(page, v);
    await expect.poll(async () => distance((await state(page))!.camPos, home), { message: `${v}: back`, timeout: 4000 }).toBeLessThan(0.3);
  }
});

test('on a phone, pressing the lit first-person or behind view again looks ahead again', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await startSolo(page);
  await toDay(page);
  for (const v of ['first_person', 'third_person'] as const) {
    await pick(page, v);
    await page.waitForTimeout(800);
    const ahead = (await state(page))!.fpvYaw;
    await drag(page);
    await expect.poll(async () => Math.abs((await state(page))!.fpvYaw - ahead), { message: `${v}: turned` }).toBeGreaterThan(0.3);
    await pick(page, v);
    expect(await view(page)).toBe(v);
    await expect.poll(async () => Math.abs((await state(page))!.fpvYaw - ahead), { message: `${v}: ahead`, timeout: 4000 }).toBeLessThan(0.01);
  }
  await context.close();
});

test('the lit view at the start answers a tap on a phone with no pointer lock', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => delete (Element.prototype as Partial<Element>).requestPointerLock);
  await startSolo(page);
  await pick(page, 'campfire');
  await expect(toast(page)).toContainText('Toàn cảnh', { timeout: 4000 });
  await context.close();
});

test('B goes round the four views in menu order', async ({ page }) => {
  await startSolo(page);
  await toDay(page);
  for (const v of ['first_person', 'third_person', 'overhead', 'campfire']) {
    await page.keyboard.press('KeyB');
    await expect.poll(() => view(page)).toBe(v);
  }
  await expect(toast(page)).toContainText('Toàn cảnh · 1/4');
  await page.keyboard.press('KeyV'); // the old cycle key is gone
  await page.waitForTimeout(500);
  expect(await view(page)).toBe('campfire');
});

test('B answers with chat, notes or the role card open, and stays a letter in the chat box', async ({ page }) => {
  await startSolo(page);
  await toDay(page);
  await page.getByTestId('hud-chat-btn').click();
  await expect(page.getByTestId('chat-drawer')).toBeVisible();
  await blur(page);
  await bAnswers(page, 'chat open');
  const box = page.getByTestId('chat-drawer').locator('input:not([type="checkbox"]):not([type="radio"]), textarea').last();
  await box.click();
  const typingFrom = await view(page);
  await page.keyboard.press('KeyB');
  await expect(box).toHaveValue('b');
  expect(await view(page), 'typing').toBe(typingFrom);
  await box.fill('');
  await blur(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('chat-drawer')).toBeHidden();

  await page.keyboard.press('KeyN');
  await bAnswers(page, 'notebook open');
  await page.keyboard.press('KeyN');
  await page.keyboard.press('KeyC');
  await expect(page.getByTestId('role-card-modal')).toBeVisible();
  await bAnswers(page, 'role card open');
});

test('B on the dawn board is kept', async ({ page }) => {
  await startSolo(page);
  await toDawnBoard(page);
  await bAnswers(page, 'dawn board');
});

// A panel used to stay over, or instead of, the sheet: with the chat open the match paused and nothing showed.
const PANELS: { name: string; id: string; open: (page: Page) => Promise<void> }[] = [
  {
    name: 'chat',
    id: 'chat-drawer',
    // asleep, the chat button is on the blindfold panel
    open: (page) => page.getByTestId('hud-chat-btn').or(page.getByRole('button', { name: /chat/i })).first().click(),
  },
  { name: 'notebook', id: 'agrou-notebook-drawer', open: (page) => page.keyboard.press('KeyN') },
  {
    name: 'role list',
    id: 'role-list-modal',
    open: async (page) => {
      await page.keyboard.press('KeyN');
      await page.getByTestId('drawer-tab-roles').click();
    },
  },
];

async function menuOpensOver(page: Page, panel: (typeof PANELS)[number]) {
  await panel.open(page);
  await expect(page.getByTestId(panel.id)).toBeVisible();
  await page.getByTestId('hud-pause-btn').click();
  await expect(page.getByTestId('pause-modal')).toBeVisible({ timeout: 4000 });
  await expect(page.getByTestId(panel.id)).toBeHidden({ timeout: 4000 });
  await page.getByTestId('pause-resume-btn').click();
  await expect(page.getByTestId('pause-modal')).toBeHidden();
}

for (const panel of PANELS) {
  test(`the menu opens over the ${panel.name} (Solo)`, async ({ page }) => {
    await startSolo(page);
    await toDay(page);
    await menuOpensOver(page, panel);
  });

  test(`the menu opens over the ${panel.name} (Online)`, async ({ page }) => {
    await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
    await page.goto('/');
    await page.getByTestId('title-play-online-btn').click();
    await expect(page.getByTestId('lobby-room-code')).toBeVisible();
    // the room code shows before the server has seated us: a "fill" clicked that early is dropped
    await expect(async () => {
      await page.getByTestId('lobby-fill-bots-btn').click({ timeout: 2000 });
      await expect(page.getByTestId('lobby-start-online-btn')).toBeEnabled({ timeout: 3000 });
    }).toPass();
    await page.getByTestId('lobby-start-online-btn').click();
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
    await menuOpensOver(page, panel);
  });
}

test('a view picked while asleep is kept, says so, and is there on waking', async ({ page }) => {
  await startSolo(page, 'villager');
  await expect(page.getByTestId('blindfold-skip-night-btn')).toBeVisible();
  await bAnswers(page, 'asleep');
  await expect(toast(page)).toContainText('khi thức dậy', { timeout: 4000 });
  const chosen = await view(page);
  await toDay(page);
  expect(await view(page)).toBe(chosen);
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

test('a view chosen while the mouse is locked survives the unlock', async ({ page }) => {
  await fakePointerLock(page);
  await startSolo(page);
  await lockMouse(page);
  await expect.poll(() => locked(page)).toBe(true);
  await bAnswers(page, 'mouse locked');
  const chosen = await view(page);
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(500);
  expect(await view(page)).toBe(chosen);
});

test('a refused mouse lock says so', async ({ page }) => {
  await fakePointerLock(page, true);
  await startSolo(page);
  await lockMouse(page);
  await expect(toast(page)).toContainText('Chưa khóa được chuột', { timeout: 4000 });
});

test('the result shot ignores B and keeps your own puppet', async ({ page }) => {
  const players = Array.from({ length: 8 }, (_, i) => ({
    id: i ? `bot_${i}` : 'me', name: `P${i}`, avatar: '🦊', roleId: i ? 'villager' : 'werewolf', isAlive: !i, isBot: i > 0, isHost: !i,
  }));
  const gameResult = { winner: 'werewolves', reason: 'x', rounds: 3, eloDelta: null, won: true, survivors: 1 };
  await page.addInitScript((done) => sessionStorage.setItem('werewolf_finished_solo', done), JSON.stringify({ players, gameResult, timeline: [] }));
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/');
  await expect(page.getByTestId('game-over-modal')).toBeVisible();
  await expect.poll(async () => (await state(page))?.bodyVisible).toBe(true);
  await bIgnored(page, 'result'); // the game holds the camera on the winners
  expect((await state(page))?.bodyVisible).toBe(true);
});

/** B changes nothing and says nothing. */
async function bIgnored(page: Page, where: string) {
  await expect(toast(page)).toHaveCount(0);
  const before = await view(page);
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(600);
  expect(await view(page), where).toBe(before);
  await expect(toast(page), where).toHaveCount(0);
}

test('B does nothing over the bite film and the verdict board', async ({ page }) => {
  await startSolo(page, 'werewolf');
  const film = page.getByTestId('night-death-continue-btn');
  const me = page.locator('[data-testid="player-nameplate"]:not([data-player-id^="bot_"])').first();
  // Dealt again when the draw gives nothing to test: nobody dies (no film), or the witch kills me (a ghost cannot vote).
  let filmed = false;
  for (let deal = 0; ; deal++) {
    expect(deal, 'a bite film and a living voter in six deals').toBeLessThan(6);
    if (deal) {
      console.log('DEAL AGAIN', deal);
      await forgetMatch(page);
      await enterSolo(page);
    }
    let bitten = false;
    await expect
      .poll(async () => {
        // A seat before the buttons: "confirm" with nothing chosen is "Skip", and a human wolf then bites nobody.
        const seat = page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').first();
        if ((await page.getByTestId('role-console-confirm-btn').isVisible()) && (await page.locator('[data-testid^="dock-player-"][aria-pressed="true"]').count()) === 0)
          await seat.click({ timeout: 800 }).catch(() => {});
        for (const id of ['blindfold-skip-night-btn', 'role-console-confirm-btn']) {
          const b = page.getByTestId(id).first();
          if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
        }
        bitten = await film.isVisible();
        return bitten || page.getByTestId('gm-announcement-overlay').isVisible();
      }, { timeout: 90_000, intervals: [400] })
      .toBe(true);
    if (bitten && !filmed) {
      await bIgnored(page, 'bite film');
      filmed = true;
    }
    if (!filmed) continue;
    await toDay(page);
    if ((await me.getAttribute('data-alive')) === 'true') break;
  }
  await page.getByTestId('day-console-go-vote-btn').click();
  await page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').first().click();
  await page.getByTestId('voting-console-confirm-btn').click();
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible({ timeout: 90_000 });
  await bIgnored(page, 'verdict board');
});

test('the 2D village has no view buttons', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await enterSolo(page);
  await expect(page.getByTestId('village-2d-fallback')).toBeVisible();
  await openMenu(page);
  for (const v of VIEWS) await expect(button(page, v)).toHaveCount(0);
});
