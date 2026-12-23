// What floats over the scene, and what it hides. Shared by the phone layout specs:
//   const { pairs, covered, buttons, words } = await overlaps(page);
// `pairs`: two floating things that intersect. `covered`: a floating thing over the head or body of a living
// puppet (needs the dev-server hook window.__VILLAGE_DEBUG__.getBodies). Both empty = a clean screen.
import type { Page } from '@playwright/test';

export interface Overlaps {
  pairs: string[];
  covered: string[];
  /** Tappable things and words on screen, seat cards and name plates not counted. */
  buttons: number;
  words: number;
}

/**
 * A "floating thing" is the outermost element that paints something: a background, border or shadow, a control,
 * a picture, or its own text. What it holds is part of it. Full-screen wrappers are looked through, and while
 * a full-screen cover or dialog is up only what is on it counts (the scene is hidden on purpose then).
 */
export const overlaps = (page: Page): Promise<Overlaps> =>
  page.evaluate(() => {
    const W = innerWidth;
    const H = innerHeight;
    type Box = { x: number; y: number; w: number; h: number };
    type Thing = Box & { el: Element; name: string };
    const painted = (el: Element, s: CSSStyleDeclaration) => {
      if (el.matches('button, input, select, textarea, a[href], img, svg, canvas, [role="button"]')) return true;
      const bg = s.backgroundColor;
      if (bg !== 'transparent' && !/(,\s*0\)|\/\s*0\))$/.test(bg)) return true;
      if (s.backgroundImage !== 'none' || s.boxShadow !== 'none') return true;
      if (parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth) > 0 && s.borderTopStyle !== 'none') return true;
      return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    };
    const nameOf = (el: Element) => {
      const id = el.getAttribute('data-testid') ?? el.closest('[data-testid]')?.getAttribute('data-testid') ?? el.tagName.toLowerCase();
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
      return text ? `${id}(${text})` : id;
    };
    const things: Thing[] = [];
    let cover: Element | null = null;
    const walk = (el: Element, clip: Box) => {
      const s = getComputedStyle(el);
      if (s.display === 'none' || +s.opacity < 0.05) return;
      if (el.matches('[data-testid="village-3d-canvas"], .sr-only, [aria-hidden="true"]')) return;
      const r = el.getBoundingClientRect();
      const x = Math.max(r.left, clip.x);
      const y = Math.max(r.top, clip.y);
      const box = { x, y, w: Math.min(r.right, clip.x + clip.w) - x, h: Math.min(r.bottom, clip.y + clip.h) - y };
      const shown = s.visibility !== 'hidden' && box.w > 2 && box.h > 2;
      const full = box.w * box.h > W * H * 0.6;
      // a full-screen layer that takes taps or hides the scene: from here only its own things count
      if (shown && full && el !== document.body && el.id !== 'root' && (el.matches('[role="dialog"][aria-modal="true"]') || /blindfold-overlay|announcement-overlay|role-card-modal/.test(el.getAttribute('data-testid') ?? '')))
        cover = el;
      if (shown && !full && painted(el, s)) {
        if (!el.matches('canvas')) things.push({ ...box, el, name: nameOf(el) });
        return;
      }
      const next = s.overflow !== 'visible' && s.display !== 'contents' ? (box.w > 0 && box.h > 0 ? box : { x: 0, y: 0, w: 0, h: 0 }) : clip;
      for (const child of el.children) walk(child, next);
    };
    walk(document.body, { x: 0, y: 0, w: W, h: H });
    const top = cover as Element | null;
    const seen = top ? things.filter((t) => top.contains(t.el)) : things;

    const cross = (a: Box, b: Box) => ({ w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) });
    // A small mark pinned on a thing (a number, a count, a corner button) is part of it, not a collision.
    const pinnedOn = (small: Thing, big: Thing) => {
      const s = small.el as HTMLElement;
      if (getComputedStyle(s).position !== 'absolute' || small.w * small.h > big.w * big.h / 3) return false;
      const host = s.offsetParent;
      return Boolean(host && (host.contains(big.el) || big.el.contains(host)));
    };
    const pairs: string[] = [];
    for (let i = 0; i < seen.length; i++)
      for (let j = i + 1; j < seen.length; j++) {
        const a = seen[i];
        const b = seen[j];
        const c = cross(a, b);
        if (c.w <= 2 || c.h <= 2 || pinnedOn(a, b) || pinnedOn(b, a)) continue;
        pairs.push(`${a.name} x ${b.name} ${Math.round(c.w)}x${Math.round(c.h)}`);
      }

    const covered: string[] = [];
    const hook = (window as unknown as { __VILLAGE_DEBUG__?: { getBodies?: () => Array<{ id: string; seat: number; head: Box; body: Box }> } }).__VILLAGE_DEBUG__;
    if (!top && hook?.getBodies) {
      for (const p of hook.getBodies()) {
        for (const t of seen) {
          // a name plate belongs right above its own head and over a body now and then; it may not sit on a face
          const plate = t.el.closest('[data-testid="player-nameplate"]');
          if (plate?.getAttribute('data-player-id') === p.id) continue; // its own name on its own head
          for (const part of plate ? (['head'] as const) : (['head', 'body'] as const)) {
            const c = cross(t, p[part]);
            if (c.w > 3 && c.h > 3 && c.w * c.h > p[part].w * p[part].h * 0.12) covered.push(`${t.name} over ${part} of seat ${p.seat}`);
          }
        }
      }
    }
    const skip = '[data-tour-id="seats"], [data-testid="vote-prints"], [data-testid^="dock-player-"], [data-testid="player-nameplate"], [aria-hidden="true"], .sr-only';
    const reachable = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 3 || r.height < 3 || el.closest(skip)) return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(hit && (el.contains(hit) || hit.contains(el)));
    };
    const buttons = [...document.querySelectorAll('button, [role="button"], a[href]')].filter(reachable).length;
    const words = [...document.body.querySelectorAll('*')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && !el.closest(skip) && s.visibility !== 'hidden' && (!top || top.contains(el));
      })
      .flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).flatMap((n) => n.textContent!.split(/\s+/)))
      .filter((w) => /\p{L}/u.test(w)).length;
    return { pairs, covered, buttons, words };
  });
