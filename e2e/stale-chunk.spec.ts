import { test, expect, type Page } from '@playwright/test';

// A tab left open across a deploy asks for a chunk that is gone (L7): only that panel may fail.
test.use({ viewport: { width: 390, height: 844 } });

const LOCKER = /AgrouAvatarLockerModal/;
const SCENE = /\/components\/WerewolfVillage3D\.tsx/;

const open = async (page: Page, blocked: RegExp) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.route(blocked, (route) => route.abort());
  await page.goto('/');
};
const openLocker = async (page: Page) => {
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('open-avatar-locker-btn').click();
};

test('a wardrobe chunk that is gone: only the wardrobe says it did not load', async ({ page }) => {
  await open(page, LOCKER);
  await openLocker(page);
  const panel = page.getByTestId('load-failed');
  await expect(panel).toContainText('Chưa tải được phần này');
  await expect(page.getByText('Game gặp sự cố')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Đóng' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  await openLocker(page);
  await page.unroute(LOCKER);
  await page.getByRole('button', { name: 'Tải lại' }).click();
  await openLocker(page);
  await expect(page.getByTestId('agrou-avatar-locker-modal')).toBeVisible();
});

test('the same while offline says the network is gone, not that a new version is out', async ({ page, context }) => {
  await open(page, LOCKER);
  await expect(page.getByTestId('title-menu-btn')).toBeVisible();
  // The title scene is a chunk too: cut off while it loads, it says it did not load beside the wardrobe.
  await expect(page.getByTestId('village-3d-canvas')).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await openLocker(page);
  const panel = page.getByTestId('load-failed');
  await expect(panel).toContainText('Mất mạng');
  await expect(panel).not.toContainText('bản mới');
  await expect(panel.getByRole('button', { name: 'Tải lại' })).toBeDisabled();
  await context.setOffline(false);
  await expect(panel.getByRole('button', { name: 'Tải lại' })).toBeEnabled();
});

test('a 3D scene chunk that is gone: the match underneath keeps running', async ({ page }) => {
  await open(page, SCENE);
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect(page.getByTestId('load-failed')).toContainText('Chưa tải được phần này');
  await page.getByTestId('hud-pause-btn').click();
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await expect(page.getByText('Game gặp sự cố')).toHaveCount(0);
});
