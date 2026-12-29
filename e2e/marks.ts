// The four small marks on a result card: seat number, add-friend disc, winner's cup, grave stele.
import type { Page } from '@playwright/test';

/**
 * Marks that overlap each other or are cut by their card, one line each; empty = all four read whole.
 * `marked` counts the cards that carry a cup and a stele, and those that carry all four.
 */
export const cardMarks = (page: Page) =>
  page.getByTestId('role-reveal-roster').locator('li').evaluateAll((cards) => {
    const bad: string[] = [];
    let cupAndStele = 0;
    let allFour = 0;
    cards.forEach((card, i) => {
      const marks = Object.entries({
        seat: '[role="img"][aria-label^="#"]',
        friend: '[data-testid^="quick-friend-"] > span',
        cup: '[role="img"][aria-label="Phe thắng"], [role="img"][aria-label="Winning side"]',
        stele: 'svg[aria-label="Đã chết"], svg[aria-label="Dead"]',
      }).flatMap(([name, at]) => {
        const el = card.querySelector(at);
        return el ? [{ name, el, box: el.getBoundingClientRect() }] : [];
      });
      const names = marks.map((m) => m.name);
      if (names.includes('cup') && names.includes('stele')) cupAndStele++;
      if (marks.length === 4) allFour++;
      const picture = card.firstElementChild!.getBoundingClientRect();
      for (const [a, m] of marks.entries()) {
        const { box } = m;
        // the picture clips what is on it: whole means inside it (the friend disc sits on its foot)
        if (box.left < picture.left - 0.5 || box.right > picture.right + 0.5 || box.top < picture.top - 0.5 || box.bottom > picture.bottom + 0.5)
          bad.push(`card ${i + 1}: ${m.name} is cut`);
        for (const n of marks.slice(a + 1))
          if (box.left < n.box.right - 0.5 && box.right > n.box.left + 0.5 && box.top < n.box.bottom - 0.5 && box.bottom > n.box.top + 0.5)
            bad.push(`card ${i + 1}: ${m.name} over ${n.name} ${JSON.stringify([m.box, n.box].map((r) => [r.left - picture.left, r.top - picture.top, r.width, r.height].map(Math.round)))}`);
      }
    });
    return { bad, cupAndStele, allFour };
  });
