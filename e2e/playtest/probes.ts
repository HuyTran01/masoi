// Read-only probes: role-leak checks (network + DOM) and per-screen UI/3D metrics.

let ROLES: Record<string, { name: Record<string, string> }> = {};
export const setRoles = (roles: typeof ROLES) => { ROLES = roles; };

export type Truth = { id: string; name: string; roleId: string; isAlive: boolean }[];

const isWolf = (r?: string) => r === 'werewolf' || r === 'wolf_pup';
const names = (roleId: string): string[] => {
  const n = ROLES[roleId]?.name;
  if (!n) return [];
  return [...new Set([n.vi, n.en, n.vi?.replace(/\s*\(.*\)$/, ''), n.en?.replace(/\s*\(.*\)$/, '')].filter(Boolean))];
};

/** Walks one server payload received by `viewerId`; returns what a living viewer must not know. */
export function scanPayload(payload: any, viewerId: string, truth: Truth): string[] {
  const me = truth.find((p) => p.id === viewerId);
  if (!me || !me.isAlive) return [];
  const view = payload?.view ?? payload?.matchState ?? payload?.match;
  if (view?.phase === 'game_over' || view?.players?.find((p: any) => p.id === viewerId)?.isAlive === false) return [];
  const others = new Map(truth.filter((p) => p.id !== viewerId && p.isAlive).map((p) => [p.id, p]));
  const out = new Set<string>();
  const packmate = (roleId: string) => isWolf(me.roleId) && isWolf(roleId);
  const walk = (v: any, path: string) => {
    if (typeof v === 'string') {
      for (const t of others.values()) {
        if (t.roleId !== 'villager' && !packmate(t.roleId) && v.includes(t.name) && names(t.roleId).some((n) => v.includes(n))) {
          out.add(`text ${path}: "${v.slice(0, 160)}" names ${t.name} as ${t.roleId}`);
        }
      }
      return;
    }
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
    // Table talk may accuse anyone by role; only system lines and the senderRole field can leak.
    if (v.senderId && typeof v.text === 'string' && !v.isSystem) {
      const s = others.get(v.senderId);
      if (s && v.senderRole && v.senderRole !== 'villager' && !packmate(s.roleId)) out.add(`${path}.senderRole=${v.senderRole} of ${s.name}`);
      return;
    }
    const t = others.get(v.id ?? v.playerId ?? v.userId);
    if (t) {
      for (const k of ['roleId', 'role', 'killerRoleId', 'senderRole']) {
        if (v[k] && v[k] !== 'villager' && v[k] === t.roleId && !packmate(t.roleId)) out.add(`${path}.${k}=${v[k]} for ${t.name}`);
      }
      for (const k of ['hunterMarkId', 'targetRoleId', 'hasUsedHeal', 'hasUsedPoison']) {
        if (v[k]) out.add(`${path}.${k} of ${t.name} (${t.roleId}) visible to ${me.roleId}`);
      }
      if (v.loverId && me.roleId !== 'cupid' && v.id !== (me as any).loverId && v.loverId !== viewerId) {
        out.add(`${path}.loverId of ${t.name} visible to ${me.roleId}`);
      }
    }
    for (const [k, x] of Object.entries(v)) {
      const keyed = others.get(k);
      if (keyed && typeof x === 'string' && x === keyed.roleId && x !== 'villager' && !packmate(x)) out.add(`${path}.${k}=${x} (role map)`);
      if (k === 'actorIds' && Array.isArray(x) && x.some((id) => others.has(id) && !packmate(others.get(id)!.roleId))) out.add(`${path}.actorIds exposes who acted`);
      if (k === 'wolfPackPicks' && !isWolf(me.roleId) && x && Object.keys(x).length) out.add(`${path}.wolfPackPicks sent to ${me.roleId}`);
      if ((k === 'mySeerInspection' || k === 'mySeerLog') && me.roleId === 'seer') continue;
      if (k === 'seerInspection' && x && me.roleId !== 'seer') out.add(`${path}.seerInspection sent to ${me.roleId}`);
      walk(x, `${path}.${k}`);
    }
  };
  walk(payload, '$');
  return [...out];
}

export function domLeakArgs(viewerId: string, truth: Truth) {
  const me = truth.find((p) => p.id === viewerId);
  if (!me || !me.isAlive) return [];
  return truth
    .filter((p) => p.id !== viewerId && p.isAlive && p.roleId !== 'villager' && !(isWolf(me.roleId) && isWolf(p.roleId)))
    .map((p) => ({ id: p.id, name: p.name, roles: names(p.roleId), roleId: p.roleId }));
}

/** Runs in the page: visible text, title, aria-label, alt tied to another living player and their real role. */
export function scanDomInPage(targets: { id: string; name: string; roles: string[]; roleId: string }[]): string[] {
  const out = new Set<string>();
  if (document.querySelector('[data-testid="gameover-personal-result"]')) return [];
  const skip = 'select, script, style, [data-testid="role-list-modal"], [data-testid="role-reveal-roster"]';
  const strings = (el: Element) => {
    const s = ['title', 'aria-label', 'alt'].map((a) => el.getAttribute(a)).filter(Boolean) as string[];
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
    if (own) s.push(own);
    // A wrapper round several seats (dock tiles, or 3D nameplates while asleep) glues every name to whatever it says
    // about no one ("Calling the Werewolves"), so its text as a whole proves nothing; each seat is still read on its own.
    if (el.children.length && el.children.length < 6 && (el.textContent?.length ?? 0) < 120 && el.querySelectorAll('[data-testid^="dock-player-"], [data-player-id]').length < 2) s.push(el.textContent!);
    return s;
  };
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest(skip)) continue;
    for (const s of strings(el)) {
      for (const t of targets) if (s.includes(t.name) && t.roles.some((r) => s.includes(r))) out.add(`dom "${s.slice(0, 120)}" → ${t.name} is ${t.roleId}`);
    }
  }
  // Roles can also leak as pictures: emblem, card art, pack badge, or the 3D nameplate's role line.
  const wolf = (r: string) => r === 'werewolf' || r === 'wolf_pup';
  for (const t of targets) {
    const boxes = ['dock-player', 'live-vote-row', 'vote-count', 'gm-victim-card', 'gm-vote-tally-row'].map((p) => `[data-testid="${p}-${t.id}"]`);
    for (const box of document.querySelectorAll(`${boxes.join()}, [data-player-id="${t.id}"]`)) {
      const seat = (what: string) => out.add(`seat of ${t.name} shows ${what} (${t.roleId})`);
      if (box.getAttribute('data-role') === 'true') seat('a role line');
      for (const el of [box, ...box.querySelectorAll('*')]) {
        for (const s of strings(el)) if (t.roles.some((r) => s.includes(r))) seat(`"${s.slice(0, 120)}"`);
        if (el.getAttribute('data-role-emblem') === t.roleId) seat('its role emblem');
        if (el.getAttribute('data-badge') === 'packmate' && wolf(t.roleId)) seat('the pack badge');
        if (el.getAttribute('viewBox') === '0 0 300 380') seat('role card art');
      }
    }
  }
  return [...out];
}

/** Init script: counts WebGL draw calls / triangles / texture bytes without touching game code. */
export const glProbe = `(() => {
  const s = { calls: 0, tris: 0, tex: new Map(), bound: new Map() };
  window.__gl = s;
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    const P = C.prototype;
    const wrap = (name, fn) => { const o = P[name]; if (o) P[name] = function (...a) { fn.apply(this, a); return o.apply(this, a); }; };
    const tri = (mode, count, inst) => { s.calls++; if (mode === 4) s.tris += (count / 3) * inst; };
    wrap('drawArrays', (m, f, c) => tri(m, c, 1));
    wrap('drawElements', (m, c) => tri(m, c, 1));
    wrap('drawArraysInstanced', (m, f, c, n) => tri(m, c, n));
    wrap('drawElementsInstanced', (m, c, t, o, n) => tri(m, c, n));
    wrap('drawRangeElements', (m, a, b, c) => tri(m, c, 1));
    wrap('bindTexture', function (target, tex) { s.bound.set(target, tex); });
    const put = (target, w, h, mip) => { const t = s.bound.get(target >= 0x8515 && target <= 0x851a ? 0x8513 : target); if (!t || !w) return; const e = s.tex.get(t) || {}; e[target] = w * h * 4 * (mip ? 1.33 : 1); s.tex.set(t, e); };
    // ponytail: assumes RGBA8 (4 B/px); float/compressed formats are over/under-counted, fine for before/after.
    wrap('texStorage2D', (t, levels, f, w, h) => put(t, w, h * (t === 0x8513 ? 6 : 1), levels > 1));
    wrap('texImage2D', (...a) => { if (a[1] !== 0) return; const src = a.length < 9 ? a[5] : null; put(a[0], src ? src.width : a[3], src ? src.height : a[4], false); });
    wrap('deleteTexture', (t) => s.tex.delete(t));
  }
})();`;

export async function frameStats() {
  const g = (window as any).__gl;
  const dts: number[] = [];
  const c0 = g.calls, t0 = g.tris;
  let last = performance.now();
  const end = last + 1500;
  await new Promise<void>((done) => {
    const tick = (now: number) => { dts.push(now - last); last = now; now < end ? requestAnimationFrame(tick) : done(); };
    requestAnimationFrame(tick);
  });
  dts.sort((a, b) => a - b);
  const frames = Math.max(1, dts.length);
  let bytes = 0;
  for (const e of g.tex.values()) for (const b of Object.values(e)) bytes += b as number;
  return {
    frameMsP50: +(dts[Math.floor(frames / 2)] ?? 0).toFixed(1),
    frameMsP95: +(dts[Math.floor(frames * 0.95)] ?? 0).toFixed(1),
    drawCalls: Math.round((g.calls - c0) / frames),
    triangles: Math.round((g.tris - t0) / frames),
    textures: g.tex.size,
    textureMB: +(bytes / 1048576).toFixed(1),
    jsHeapMB: Math.round(((performance as any).memory?.usedJSHeapSize ?? 0) / 1048576),
  };
}

export function uiStats() {
  const W = innerWidth, H = innerHeight;
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgba = (c: string) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = ([r, g, b]: number[]) => { const f = (v: number) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= H || r.left >= W) return null;
    return (el as any).checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? r : null;
  };
  const cells = new Uint8Array(100 * 100);
  const biggest: [number, string][] = [];
  let minFont = 99, minFontText = '';
  const small: string[] = [], cut: string[] = [], contrast = new Map<string, string>();
  let contrastUnknown = 0;
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    if (el.tagName === 'CANVAS' || el.closest('canvas')) continue;
    const r = visible(el);
    if (!r) continue;
    const cs = getComputedStyle(el);
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    const paints = text || el.tagName === 'IMG' || el.tagName === 'svg' || el.tagName === 'INPUT' || cs.backgroundImage !== 'none' || rgba(cs.backgroundColor)[3] > 0.05 || parseFloat(cs.borderTopWidth) > 0;
    // Page-sized opaque wrappers that sit BEHIND the canvas would read as 100% cover: skip canvas ancestors.
    // Full-screen decorative layers (vignettes, HUD wrappers) are pointer-events:none with no text of their own.
    if (paints && !el.querySelector('canvas') && (text || cs.pointerEvents !== 'none')) {
      const pct = (100 * Math.min(r.width, W) * Math.min(r.height, H)) / (W * H);
      if (pct > 15) biggest.push([pct, `${el.dataset.testid || el.tagName + '.' + String(el.getAttribute('class')).slice(0, 60)} ${Math.round(pct)}%`]);
      for (let y = Math.max(0, Math.floor((r.top / H) * 100)); y < Math.min(100, Math.ceil((r.bottom / H) * 100)); y++)
        for (let x = Math.max(0, Math.floor((r.left / W) * 100)); x < Math.min(100, Math.ceil((r.right / W) * 100)); x++) cells[y * 100 + x] = 1;
    }
    const onTop = () => { const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !hit || el.contains(hit) || hit.contains(el); };
    if (el.matches('button, a[href], input, select, summary, [role="button"]') && !(el as HTMLButtonElement).disabled && (r.width < 44 || r.height < 44) && onTop()) {
      small.push(`${el.dataset.testid || el.getAttribute('aria-label') || el.title || text.slice(0, 20) || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    if (!text || el.closest('.sr-only')) continue;
    const fs = parseFloat(cs.fontSize);
    if (fs < minFont) { minFont = fs; minFontText = text.slice(0, 30); }
    const clipX = el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll';
    const clipY = el.scrollHeight > el.clientHeight + 2 && (cs.overflowY === 'hidden' || cs.webkitLineClamp !== 'none');
    if (clipX || clipY || r.right > W + 1 || r.left < -1) cut.push(text.slice(0, 40));
    // contrast: composite ancestor backgrounds until opaque; over the 3D canvas or gradients it is unknown.
    const layers: number[][] = [];
    let n: HTMLElement | null = el, opaque = false;
    for (; n && !opaque; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none') break;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      opaque = c[3] >= 0.99;
    }
    if (!opaque || (el as any).disabled || el.closest(':disabled')) { contrastUnknown++; continue; }
    let bg = layers.pop()!.slice(0, 3);
    for (const c of layers.reverse()) bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    const fc = rgba(cs.color);
    const fg = bg.map((v, i) => fc[i] * fc[3] + v * (1 - fc[3]));
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const large = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5)) contrast.set(`${fg.map(Math.round)}/${bg.map(Math.round)}`, `${ratio.toFixed(2)} "${text.slice(0, 30)}"`);
  }
  return {
    uiCoverPct: +(cells.reduce((s, v) => s + v, 0) / 100).toFixed(1),
    has3d: Boolean(document.querySelector('canvas')),
    coverBiggest: biggest.sort((a, b) => b[0] - a[0]).slice(0, 3).map((b) => b[1]),
    minFontPx: minFont,
    minFontText,
    under44: small.length,
    under44List: small.slice(0, 25),
    clippedText: cut.length,
    clippedList: cut.slice(0, 15),
    lowContrastPairs: contrast.size,
    lowContrastList: [...contrast.values()].slice(0, 15),
    contrastUnknownTexts: contrastUnknown,
    horizontalOverflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth),
  };
}
