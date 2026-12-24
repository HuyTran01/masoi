import { mkdirSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// A browser below iOS 16.4 / Chrome 111 gets one sentence and no reload button (public/old-browser.js).
test.use({ viewport: { width: 390, height: 844 } });

const SHOTS = process.env.SHOTS;

/** What an old engine lacks: lookbehind (iOS below 16.4) or color-mix (Chrome below 111). */
const LACKS = {
  lookbehind: () => {
    const Real = RegExp;
    const Old = function (pattern: string | RegExp, flags?: string) {
      if (String(pattern).includes('(?<=')) throw new SyntaxError('Invalid regular expression: invalid group specifier name');
      return new Real(pattern, flags);
    };
    Old.prototype = Real.prototype;
    window.RegExp = Old as unknown as RegExpConstructor;
  },
  colorMix: () => {
    const real = CSS.supports.bind(CSS);
    CSS.supports = ((a: string, b?: string) => !String(b ?? a).includes('color-mix') && (b === undefined ? real(a) : real(a, b))) as typeof CSS.supports;
  },
};

const open = async (page: Page, lang: string | null) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  if (lang) await page.addInitScript((l) => localStorage.setItem('werewolf_lang', l), lang);
  await page.goto('/');
};

const SAYS = { vi: 'Máy này cần iOS 16.4 hoặc Chrome 111 trở lên mới chơi được.', en: 'This device needs iOS 16.4 or Chrome 111 or newer to play.' };

for (const [name, lacks] of Object.entries(LACKS)) {
  for (const lang of ['vi', 'en'] as const) {
    test(`without ${name} the page says why, in ${lang}, and offers no reload`, async ({ page }) => {
      await page.addInitScript(lacks);
      // the game code is unreadable there too
      await page.route(/\/src\/App\.tsx/, (route) => route.fulfill({ contentType: 'text/javascript', body: 'export default (((' }));
      await open(page, lang === 'vi' ? null : lang);
      await expect(page.getByTestId('too-old')).toHaveText(SAYS[lang]);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('#root')).toHaveText(SAYS[lang]);
      await expect(page.getByRole('button')).toHaveCount(0);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/6-too-old-${name}-${lang}.png` });
      }
    });
  }
}

// the sentence is already there when the bundle never arrives or cannot be parsed
test('a bundle that cannot be parsed still leaves the sentence on an old browser', async ({ page }) => {
  await page.addInitScript(LACKS.lookbehind);
  await page.route(/\/src\/main\.tsx/, (route) => route.fulfill({ contentType: 'text/javascript', body: '(((' }));
  await open(page, null);
  await expect(page.getByTestId('too-old')).toHaveText(SAYS.vi);
});

test('a browser that is new enough never sees it, however slow the game code is', async ({ page }) => {
  await page.route(/\/src\/App\.tsx/, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await open(page, null);
  await expect(page.getByTestId('too-old')).toHaveCount(0);
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('too-old')).toHaveCount(0);
});
