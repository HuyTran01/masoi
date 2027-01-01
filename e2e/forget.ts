import type { Page } from '@playwright/test';

/**
 * Wipes what the tab remembers of the match in hand. The app writes its save again on any change while it is up, so it
 * is left first (a bare file of the same origin), or the next "play" asks whether to drop the old match. The caller
 * opens the app again. `everything` wipes the settings too.
 */
export async function forgetMatch(page: Page, everything = false) {
  await page.goto('/favicon.ico');
  await page.evaluate((all) => { sessionStorage.clear(); if (all) localStorage.clear(); }, everything);
}
