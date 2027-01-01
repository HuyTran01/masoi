// Durable play-test harness. See README.md. Usage: npx tsx e2e/playtest/run.ts <scenario> [args]
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { domLeakArgs, frameStats, glProbe, scanDomInPage, scanPayload, setRoles, uiStats, type Truth } from './probes';
import { forgetMatch } from '../forget.ts';

const PORT = Number(process.env.PLAYTEST_PORT) || 3230;
process.env.PORT = String(PORT); // vite.config.ts derives its socket port from it
const OUT = path.resolve(process.env.PLAYTEST_OUT || path.join(os.tmpdir(), 'masoi-playtest'));
/** The game under test: this repo by default, or any other worktree (needs its own built dist/). */
const ROOT = path.resolve(process.env.PLAYTEST_ROOT || path.join(import.meta.dirname, '../..'));
process.chdir(ROOT);
const load = (file: string) => import(pathToFileURL(path.join(ROOT, file)).href);
const { createRealtimeAppServer } = (await load('src/server/realtimeServer.ts')) as typeof import('../../src/server/realtimeServer');
setRoles((await load('src/game/roles.ts')).ROLES);
const SLOT = path.join(os.homedir(), '.hermes/skills/software-development/masoi-lead/scripts/masoi-browser-slot.sh');
/** Recorded next to frame times: numbers taken while other browsers run are not comparable. */
const machineLoad = () => ({
  load1: +os.loadavg()[0].toFixed(1),
  browserSlotsUsed: fs.existsSync(SLOT) ? Number(/USED (\d+)/.exec(execFileSync('bash', [SLOT, 'status']).toString())?.[1]) : null,
});
const BASE = `http://127.0.0.1:${PORT}`;
// tsx/esbuild wraps functions in __name(); page.evaluate bodies need it defined in the page.
const NAME_SHIM = 'window.__name = (f) => f;';
/** Every context loads this: nothing reaches the owner's speakers, audio stays testable via window.__audio. */
const QUIET = { path: path.join(import.meta.dirname, 'quiet-audio.js') };
const ALL_ROLES = ['villager', 'werewolf', 'seer', 'bodyguard', 'witch', 'hunter', 'cupid', 'wolf_pup', 'tanner', 'doppelganger', 'elder', 'cursed', 'traitor'];
const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  portrait: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  landscape: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
} as const;
const FAST = { nightActionSec: 15, botStepSec: 3, dayDiscussSec: 25, dayVoteSec: 15 };
const SLOW = { nightActionSec: 90, botStepSec: 12, dayDiscussSec: 120, dayVoteSec: 90 };

let browser: Browser;
let server!: Awaited<ReturnType<typeof createRealtimeAppServer>>;
/** Forced roles per Online host uid: humans in join order, then bots. Applied by wrapping startMatch in THIS process only. */
const rolePlans = new Map<string, { humans: string[]; bots: string[] }>();

/** Frame and load numbers come from the production build; refuse one older than the sources. */
function assertFreshDist() {
  const built = fs.existsSync('dist/index.html') ? fs.statSync('dist/index.html').mtimeMs : 0;
  const sources = ['src', 'public', 'index.html', 'vite.config.ts'].filter((p) => fs.existsSync(p));
  const newer = sources.flatMap((p) => [p, ...(fs.statSync(p).isDirectory() ? fs.readdirSync(p, { recursive: true }).map((f) => path.join(p, String(f))) : [])])
    .find((f) => fs.statSync(f).mtimeMs > built);
  if (newer) throw new Error(`dist/ is missing or older than ${newer}: run \`npm run build\` in ${ROOT}`);
}

/** dev: Vite serves the current sources (a leftover dist/ is ignored). Otherwise: the fresh dist/, for metrics. */
async function startServer(dev: boolean) {
  if (!dev) assertFreshDist();
  process.env.npm_lifecycle_event = dev ? 'dev' : 'playtest'; // realtimeServer picks Vite only for "dev"
  process.env.DISABLE_HMR = 'true'; // no watcher, and no HMR port shared with other workers' dev servers
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-pt-data-'));
  server = await createRealtimeAppServer({
    port: PORT, host: '127.0.0.1', attachVite: true, enableSnapshots: false, quiet: true,
    accountsDbPath: path.join(data, 'accounts.json'), snapshotPath: path.join(data, 'rooms.json'),
  });
  const html = await (await fetch(BASE)).text();
  if (html.includes('/@vite/client') !== dev) throw new Error(`server is serving ${dev ? 'a built dist/ instead of the sources' : 'the dev server instead of dist/'}`);
  const rm = server.roomManager as any;
  const orig = rm.startMatch.bind(rm);
  rm.startMatch = (code: string, requester: string, options?: any) => {
    const room = rm.getRoom(code);
    const plan = room && rolePlans.get(room.hostId);
    if (plan) {
      const humans = [...plan.humans], bots = [...plan.bots];
      const customRoles = Object.fromEntries(room.participants.map((p: any) => [p.id, (p.isBot ? bots.shift() : humans.shift()) ?? 'villager']));
      options = { ...options, customRoles };
    }
    return orig(code, requester, options);
  };
}

function serverPlayers(uid: string): Truth {
  for (const m of (server.roomManager as any).matchStates.values()) if (m.players.some((p: any) => p.id === uid)) return m.players;
  return [];
}

/** After game over every role is public; the server flips before clients render the result screen. */
const serverOver = (uid: string) => [...(server.roomManager as any).matchStates.values()].some((m: any) => m.phase === 'game_over' && m.players.some((p: any) => p.id === uid));

interface Client {
  name: string; ctx: BrowserContext; page: Page; dir: string;
  errors: string[]; leaks: Set<string>; blocked: Record<string, number>; phases: string[];
  uid: string; frames: number; roles: string[]; inspected: Set<string>; // seer's own checks are legit knowledge
 
}

function wire(c: Client, page: Page) {
  const log = fs.createWriteStream(path.join(c.dir, `${c.name}.wire.jsonl`));
  const check = (kind: string, body: string) => {
    log.write(`${JSON.stringify({ t: Date.now(), kind, body })}\n`);
    let json: unknown;
    try { json = JSON.parse(body); } catch { return; }
    c.frames++;
    const truth = c.uid && !serverOver(c.uid) ? serverPlayers(c.uid) : [];
    const seen = (json as any)?.view?.mySeerInspection;
    if (seen) c.inspected.add(seen.playerId ?? seen.targetId);
    for (const l of (json as any)?.view?.mySeerLog ?? []) c.inspected.add(l.playerId);
    for (const l of scanPayload(json, c.uid, truth.filter((p) => !c.inspected.has(p.id) || p.id === c.uid))) c.leaks.add(`${kind} ${l}`);
  };
  page.on('websocket', (ws) => ws.on('framereceived', (f) => check('ws', String(f.payload))));
  page.on('response', async (r) => {
    if (!r.url().includes('/api/')) return;
    if (r.status() >= 400) c.errors.push(`HTTP ${r.status()} ${r.url().replace(BASE, '')}`);
    check('http', await r.text().catch(() => ''));
  });
  // Vite's own HMR socket (port shared by every dev server on the machine) is not a game error.
  const devNoise = /:24678|\[vite\]|Vite server|^pageerror: WebSocket closed without opened\.$/;
  const error = (text: string) => devNoise.test(text) || c.errors.push(text);
  page.on('console', (m) => m.type() === 'error' && error(`console: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => error(`pageerror: ${e.message.slice(0, 300)}`));
}

async function newClient(run: string, name: string, view: keyof typeof VIEWPORTS, prefs: Record<string, string> = {}): Promise<Client> {
  const dir = path.join(OUT, run);
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ ...VIEWPORTS[view], baseURL: BASE });
  const store = { werewolf_graphics_quality: 'low', werewolf_timer_config: JSON.stringify(FAST), ...prefs };
  await ctx.addInitScript(`for (const [k, v] of Object.entries(${JSON.stringify(store)})) if (!localStorage.getItem(k)) localStorage.setItem(k, v);
    window.__ws = []; const W = window.WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); window.__ws.push(this); } };`);
  await ctx.addInitScript(QUIET);
  await ctx.addInitScript(NAME_SHIM + glProbe);
  const page = await ctx.newPage();
  const c: Client = { name, ctx, page, dir, errors: [], leaks: new Set(), blocked: {}, phases: [], uid: '', frames: 0, roles: [], inspected: new Set() };
  wire(c, page);
  await page.goto('/');
  return c;
}

const tid = (c: Client, id: string) => c.page.getByTestId(id).first();
async function tap(c: Client, id: string) {
  try { await tid(c, id).click({ timeout: 1500 }); return true; }
  catch { c.blocked[id] = (c.blocked[id] ?? 0) + 1; return false; }
}

/** Menu navigation: wait for the button (slow first paint), unlike the in-match tap. */
const go = (c: Client, id: string) => tid(c, id).click({ timeout: 15_000 });

type Ids = Map<string, { off: boolean; on: boolean }>;
async function readIds(c: Client): Promise<Ids> {
  const list = await c.page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid]')]
      .filter((e) => (e as any).checkVisibility({ visibilityProperty: true }) && e.getClientRects().length)
      .map((e) => [e.dataset.testid!, { off: (e as HTMLButtonElement).disabled || e.getAttribute('aria-disabled') === 'true', on: e.getAttribute('aria-pressed') === 'true' }] as const));
  return new Map(list);
}

// The card is dealt face down: 'role-card' flips it, which is what makes the enter button show up.
const OVERLAYS = ['role-card-enter-match-btn', 'role-card', 'tour-skip-btn', 'night-death-continue-btn', 'gm-announcement-continue-btn', 'skip-skill-cutscene-btn'];
const SKIPS = ['blindfold-open-eyes-btn', 'blindfold-jump-my-turn-btn', 'blindfold-skip-night-btn', 'blindfold-skip-step-btn', 'auto-gm-next-step-btn', 'auto-gm-skip-step-btn'];

function classify(ids: Ids, last: string): string {
  if (ids.has('role-card-modal')) return 'rolecard';
  if (ids.has('gm-announcement-overlay') || ids.has('night-death-cinematic-overlay')) return /^(night|dawn)/.test(last) ? 'dawn' : 'verdict';
  if (ids.has('gameover-personal-result')) return 'gameover';
  if (ids.has('active-day-voting-console')) return 'vote';
  if (ids.has('day-discussion-console')) return 'day';
  if (ids.has('ghost-night-spectator-card')) return 'night-ghost';
  if (ids.has('role-console-confirm-btn')) return 'night-turn';
  if (ids.has('night-blindfold-overlay') || ids.has('auto-gm-step-pill')) return 'night-sleep';
  if (ids.has('room-lobby-modal')) return 'lobby';
  if (ids.has('title-command-dock')) return 'home';
  return '';
}

/** Ground truth for this client: server state (Online) or the Solo resume snapshot. */
async function truthOf(c: Client): Promise<{ me: string; players: Truth }> {
  if (c.uid) return { me: c.uid, players: serverPlayers(c.uid) };
  const snap: any = await c.page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') || '{}'));
  const players: any[] = snap.players || [];
  const seen = snap.seerInspectResult;
  if (seen) for (const p of players) if (String(seen).includes(p.name)) c.inspected.add(p.id); // Solo stores it as a sentence
  return { me: players[0]?.id ?? '', players };
}

const rnd = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

interface PlayOpts { onPhase?: (phase: string) => Promise<void>; skip?: boolean; maxMs?: number; until?: (phase: string, ids: Ids) => boolean }
/** Drives one client to the end of a match using data-testid only; any role, alive or dead. */
async function play(c: Client, o: PlayOpts = {}): Promise<'end' | 'until'> {
  const deadline = Date.now() + (o.maxMs ?? 12 * 60_000);
  let phase = '', sig = '', sigAt = Date.now(), turn = 0, voted = false, readied = false, overAt = 0;
  const held = { phase: '', leaks: new Set<string>() };
  while (Date.now() < deadline) {
    let ids = await readIds(c);
    let next = classify(ids, phase);
    if (next && next !== phase) {
      if (next !== 'night-turn') turn = 0;
      if (next !== 'vote') voted = false;
      if (next !== 'day') readied = false;
      phase = next;
      c.phases.push(phase);
      await c.page.waitForTimeout(700); // let the transition settle before measuring
      await o.onPhase?.(phase);
      ids = await readIds(c);
    }
    const scan = async () => {
      const { me, players } = await truthOf(c);
      const mine = players.find((p) => p.id === me)?.roleId;
      if (mine && !c.roles.includes(mine)) c.roles.push(mine); // e.g. cursed -> werewolf
      if (c.uid && serverOver(c.uid)) return [];
      // The seer's own checks are legit knowledge (Solo only shows them in the DOM).
      const result = await c.page.getByTestId('role-console-seer-result').allInnerTexts();
      for (const p of players) if (result.some((t) => t.includes(p.name))) c.inspected.add(p.id);
      return c.page.evaluate(scanDomInPage, domLeakArgs(me, players).filter((t) => !c.inspected.has(t.id)));
    };
    const found = await scan();
    if (c.uid) {
      // Server truth is ahead of the page: a death or game end between the two reads looks like a leak.
      const after = found.length ? await truthOf(c) : null;
      if (after?.players.find((p) => p.id === after.me)?.isAlive && !serverOver(c.uid)) for (const l of found) c.leaks.add(`${phase} ${l}`);
    } else {
      // Solo truth is sessionStorage, which the app does not rewrite while a verdict is on screen or after the
      // game ends: hold findings and judge them on the next screen (dead or game over = legitimately revealed).
      if (held.leaks.size && held.phase !== phase) {
        const now = await truthOf(c);
        if (phase !== 'gameover' && now.players.find((p) => p.id === now.me)?.isAlive) for (const l of held.leaks) c.leaks.add(l);
        held.leaks.clear();
      }
      for (const l of found) held.leaks.add(`${held.phase = phase} ${l}`);
    }
    const { me } = await truthOf(c);
    if (o.until?.(phase, ids)) return 'until';
    const usable = (id: string) => ids.has(id) && !ids.get(id)!.off;
    const overlay = OVERLAYS.find(usable);
    if (overlay) await tap(c, overlay);
    else if (ids.has('gameover-personal-result')) {
      if (!overAt) overAt = Date.now();
      if (Date.now() - overAt > 1500) return 'end';
    } else {
      const seats = [...ids].filter(([id, s]) => id.startsWith('dock-player-') && !s.off).map(([id, s]) => ({ id, ...s }));
      const freeSeat = () => rnd(seats.filter((s) => !s.on && s.id !== `dock-player-${me}`))?.id;
      if (ids.has('role-console-confirm-btn')) {
        turn++;
        if (usable('role-console-seer-confirm-btn')) await tap(c, 'role-console-seer-confirm-btn');
        else if (turn === 1 && usable('role-console-hunter-no-mark-btn') && Math.random() < 0.2) await tap(c, 'role-console-hunter-no-mark-btn');
        else if (turn === 1) {
          if (usable('role-console-witch-heal-btn') && Math.random() < 0.6) await tap(c, 'role-console-witch-heal-btn');
          const s = freeSeat();
          if (s) await tap(c, s);
        } else if (usable('role-console-confirm-btn')) await tap(c, 'role-console-confirm-btn');
        else { const s = freeSeat(); if (s) await tap(c, s); } // Cupid's second lover, or an invalid first pick
      } else if (ids.has('active-day-voting-console')) {
        if (!voted) {
          if (seats.some((s) => s.on)) {
            if (usable('voting-console-confirm-btn')) await tap(c, 'voting-console-confirm-btn');
            voted = true;
          } else if (usable('vote-campfire-abstain-btn') && Math.random() < 0.05) voted = await tap(c, 'vote-campfire-abstain-btn');
          else { const s = freeSeat(); if (s) await tap(c, s); else voted = seats.length === 0; }
        }
      } else if (ids.has('day-discussion-console')) {
        if (!readied && usable('day-ready-vote-btn')) readied = await tap(c, 'day-ready-vote-btn');
        else if (usable('day-console-go-vote-btn')) await tap(c, 'day-console-go-vote-btn');
      } else if (o.skip !== false) {
        const s = SKIPS.find(usable);
        if (s) await tap(c, s);
      }
    }
    const nowSig = JSON.stringify([...ids]);
    if (nowSig !== sig) { sig = nowSig; sigAt = Date.now(); }
    if (Date.now() - sigAt > 150_000) break;
    await c.page.waitForTimeout(500);
  }
  await c.page.screenshot({ path: path.join(c.dir, `${c.name}-STUCK.png`) }).catch(() => {});
  throw new Error(`${c.name} stuck in "${phase}"; visible: ${[...(await readIds(c)).keys()].join(',')}`);
}

interface Result { run: string; ok: boolean; seconds: number; error?: string; clients: unknown[] }
function summary(c: Client) {
  return {
    name: c.name, role: c.roles.join('>'), phases: c.phases, frames: c.frames,
    leaks: [...c.leaks], errors: [...new Set(c.errors)], blockedClicks: c.blocked,
  };
}
async function scenario(run: string, body: (clients: Client[]) => Promise<void>) {
  const clients: Client[] = [];
  const t0 = Date.now();
  const res: Result = { run, ok: true, seconds: 0, clients: [] };
  try {
    // No GL flags: the shared Playwright patch already draws on the GPU and mutes audio.
    browser = await chromium.launch();
    await body(clients);
  } catch (e) {
    res.ok = false;
    res.error = ((e as Error).stack ?? String(e)).slice(0, 900);
    for (const c of clients) await c.page.screenshot({ path: path.join(c.dir, `${c.name}-FAIL.png`) }).catch(() => {});
  } finally {
    res.seconds = Math.round((Date.now() - t0) / 1000);
    res.clients = clients.map(summary);
    await browser?.close().catch(() => {});
  }
  fs.mkdirSync(path.join(OUT, run), { recursive: true });
  fs.writeFileSync(path.join(OUT, run, 'result.json'), JSON.stringify(res, null, 1));
  console.log(`${res.ok ? 'PASS' : 'FAIL'} ${run} ${res.seconds}s ${res.error ?? ''}`);
  for (const c of res.clients as ReturnType<typeof summary>[]) {
    console.log(`  ${c.name} role=${c.role ?? '?'} phases=${c.phases.length} frames=${c.frames} leaks=${c.leaks.length} errors=${c.errors.length}`);
    for (const l of c.leaks.slice(0, 5)) console.log(`    LEAK ${l}`);
    for (const l of c.errors.slice(0, 4)) console.log(`    ERR ${l}`);
  }
}

// ---------- scenarios ----------
const solo = (role: string, run = `solo-${role}`, view: keyof typeof VIEWPORTS = 'desktop', prefs: Record<string, string> = {}, opts: (c: Client) => PlayOpts = () => ({})) => scenario(run, async (cs) => {
  const c = await newClient(run, 'solo', view, { werewolf_pref_role: role, werewolf_pref_village_size: '8', ...prefs });
  cs.push(c);
  await go(c, 'title-quick-play-ai-btn');
  await play(c, opts(c));
});

/** Vietnamese words left on an English screen (player names excluded) are written to vi-on-en.json. */
function viWatch(c: Client): PlayOpts {
  const found: Record<string, string> = {};
  return {
    onPhase: async (phase) => {
      const names = (await truthOf(c)).players.map((p) => p.name);
      const texts = await c.page.evaluate(() => [...document.body.querySelectorAll<HTMLElement>('*')]
        .filter((e) => (e as any).checkVisibility({ visibilityProperty: true }) && !e.closest('script, style'))
        .flatMap((e) => [e.title, e.getAttribute('aria-label'), [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')]));
      for (const t of texts) {
        const rest = names.reduce((s, n) => s.split(n).join(''), t ?? '').trim();
        if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(rest)) found[rest.slice(0, 160)] ??= phase;
      }
      fs.writeFileSync(path.join(c.dir, 'vi-on-en.json'), JSON.stringify(found, null, 1));
    },
  };
}
const soloEn = () => solo('witch', 'solo-en', 'desktop', { werewolf_lang: 'en' }, viWatch);
const soloLandscape = () => solo('seer', 'solo-landscape', 'landscape');

const ONLINE: Record<string, { size: number; humans: string[]; bots: string[] }> = {
  wolves: { size: 7, humans: ['werewolf', 'werewolf', 'seer'], bots: ['bodyguard', 'villager', 'villager', 'villager'] },
  cupid: { size: 8, humans: ['cupid', 'witch', 'hunter'], bots: ['werewolf', 'werewolf', 'seer', 'villager', 'villager'] },
  traitor: { size: 8, humans: ['traitor', 'elder', 'cursed'], bots: ['werewolf', 'werewolf', 'seer', 'villager', 'villager'] },
  pup: { size: 8, humans: ['wolf_pup', 'doppelganger', 'tanner'], bots: ['werewolf', 'seer', 'bodyguard', 'villager', 'villager'] },
  '4': { size: 4, humans: ['werewolf', 'seer', 'villager'], bots: ['villager'] },
  '20': { size: 20, humans: ['witch', 'hunter', 'werewolf'], bots: ['werewolf', 'werewolf', 'werewolf', 'wolf_pup', 'seer', 'bodyguard', 'cupid', 'elder', 'cursed', 'traitor', 'tanner', 'doppelganger', ...Array(5).fill('villager')] },
};

async function uidOf(c: Client) {
  await c.page.waitForFunction(() => sessionStorage.getItem('werewolf_client_uid'));
  return (c.uid = (await c.page.evaluate(() => sessionStorage.getItem('werewolf_client_uid')))!);
}

async function setupOnline(run: string, cs: Client[], plan: (typeof ONLINE)[string], prefs: Record<string, string> = {}, views: (keyof typeof VIEWPORTS)[] = ['desktop', 'portrait', 'landscape'], hostAccountId?: string) {
  for (const [i, v] of views.entries()) cs.push(await newClient(run, i ? `guest${i}` : 'host', v, i ? {} : prefs));
  const [host, ...guests] = cs;
  await go(host, 'title-play-online-btn');
  await tid(host, 'lobby-room-code').waitFor();
  const code = (await tid(host, 'lobby-room-code').innerText()).trim();
  if (hostAccountId) host.uid = hostAccountId;
  rolePlans.set(hostAccountId ?? (await uidOf(host)), plan);
  for (const g of guests) {
    await go(g, 'title-play-online-btn');
    await go(g, 'lobby-subtab-join');
    await tid(g, 'lobby-join-code-input').fill(code);
    await go(g, 'lobby-join-submit-btn');
    await tid(g, 'lobby-guest-readonly-badge').waitFor();
    await uidOf(g);
  }
  const size = tid(host, 'lobby-custom-size-input');
  if (!(await size.isVisible())) await tid(host, 'lobby-room-rules').locator('summary').click(); // picker sits in a folded section
  // Steer by the server's table size: the input repaints a frame late, so reading it double-clicks.
  const room = () => (server.roomManager as any).getRoom(code);
  for (let i = 0; i < 25 && room().villageSize !== plan.size; i++) {
    await tap(host, room().villageSize > plan.size ? 'lobby-custom-size-dec' : 'lobby-custom-size-inc');
    await host.page.waitForTimeout(500);
  }
  await host.page.waitForTimeout(600);
  assert.strictEqual(Number(await size.inputValue()), plan.size, 'the size input disagrees with the room');
  await go(host, 'lobby-fill-bots-btn');
  await host.page.waitForTimeout(1000);
  const seated = room().participants.length;
  assert.strictEqual(seated, plan.size, `room has ${seated} seats, the scenario wants ${plan.size}`); // never pass with the wrong table
  await go(host, 'lobby-start-online-btn');
  await tid(host, 'role-card-modal').waitFor({ timeout: 20_000 });
  return code;
}

const online = (key: string) => scenario(`online-${key}`, async (cs) => {
  await setupOnline(`online-${key}`, cs, ONLINE[key]);
  await Promise.all(cs.map((c) => play(c)));
});

/** Drop the network (and every socket) mid-match, come back; then a hard reload; match must still finish for everyone. */
const rejoin = () => scenario('rejoin', async (cs) => {
  await setupOnline('rejoin', cs, ONLINE.cupid);
  const [host, g1, g2] = cs;
  const others = Promise.all([play(host), play(g2)]);
  await play(g1, { until: (p) => p.startsWith('night') });
  await g1.ctx.setOffline(true);
  // Game sockets only: closing Vite's own (vite-hmr) makes the dev client reload into a browser error page.
  await g1.page.evaluate(() => (window as any).__ws.forEach((w: WebSocket) => w.protocol.startsWith('vite') || w.close()));
  await g1.page.waitForTimeout(8000);
  await g1.page.screenshot({ path: path.join(g1.dir, 'offline.png') });
  assert((await readIds(g1)).size > 0, 'page went blank while offline');
  await g1.ctx.setOffline(false);
  await g1.page.waitForTimeout(6000);
  await g1.page.screenshot({ path: path.join(g1.dir, 'back-online.png') });
  await g1.page.reload();
  await g1.page.waitForTimeout(5000);
  await g1.page.screenshot({ path: path.join(g1.dir, 'after-reload.png') });
  assert(!(await readIds(g1)).has('title-command-dock'), 'reload mid-match landed on Title instead of the match');
  await Promise.all([play(g1), others]);
});

/** One guest leaves via the pause menu, another just closes the tab; the host must still reach the end. */
const leave = () => scenario('leave', async (cs) => {
  await setupOnline('leave', cs, ONLINE.wolves);
  const [host, g1, g2] = cs;
  const h = play(host);
  await play(g1, { until: (p, ids) => ids.has('hud-pause-btn') && !ids.has('role-card-modal') });
  await tap(g1, 'hud-pause-btn');
  await go(g1, 'pause-leave-btn');
  await tid(g1, 'pause-modal').getByRole('alert').getByRole('button').first().click(); // confirm; the second button is "stay"
  await tid(g1, 'title-command-dock').waitFor({ timeout: 10_000 });
  await g1.page.screenshot({ path: path.join(g1.dir, 'left.png') });
  await play(g2, { until: (p) => p === 'day' || p === 'vote' });
  await g2.page.close();
  await h;
});

/** Same account in two tabs of one browser: the old tab must say so, and "take over" must work. */
const twotab = () => scenario('twotab', async (cs) => {
  const user = `pt${Date.now() % 1e8}`;
  const reg = await (await fetch(`${BASE}/api/accounts/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: 'playtest-123456', displayName: user }) })).json() as any;
  assert(reg.token && reg.account?.id, `register failed: ${JSON.stringify(reg)}`);
  const code = await setupOnline('twotab', cs, ONLINE.wolves, { werewolf_auth_token: reg.token }, ['desktop', 'portrait'], reg.account.id);
  const [a, b] = cs;
  await tap(a, 'role-card');
  await tap(a, 'role-card-enter-match-btn');
  const second = await a.ctx.newPage();
  const c: Client = { ...a, name: 'host-tab2', page: second, errors: [], leaks: new Set(), blocked: {}, phases: [], roles: [], inspected: new Set() };
  wire(c, second);
  cs.push(c);
  await second.goto('/');
  // A fresh tab has no room in sessionStorage, so it joins by code like a user would.
  await go(c, 'title-play-online-btn');
  await go(c, 'lobby-subtab-join');
  await tid(c, 'lobby-join-code-input').fill(code);
  await go(c, 'lobby-join-submit-btn');
  await a.page.waitForTimeout(6000);
  await a.page.screenshot({ path: path.join(a.dir, 'tab1-after-tab2.png') });
  await second.screenshot({ path: path.join(a.dir, 'tab2.png') });
  const [i1, i2] = [await readIds(a), await readIds(c)];
  assert(i1.has('room-superseded-notice') !== i2.has('room-superseded-notice'), `expected exactly one superseded tab: ${[...i1.keys()]} | ${[...i2.keys()]}`);
  const [dead, live] = i1.has('room-superseded-notice') ? [a, c] : [c, a];
  await tap(dead, 'room-superseded-takeover-btn');
  await dead.page.waitForTimeout(4000);
  assert((await readIds(live)).has('room-superseded-notice'), 'takeover did not supersede the other tab');
  cs.splice(cs.indexOf(live), 1);
  await Promise.all([play(dead), play(b)]);
});

/** Game Master assistant (virtual deck): host runs night/day to victory while one player holds a seat. */
const gm = () => scenario('gm', async (cs) => {
  const host = await newClient('gm', 'gm-host', 'desktop');
  cs.push(host);
  await go(host, 'title-play-gm-btn');
  await tid(host, 'lobby-open-gm-panel-btn').click();
  const code = (await tid(host, 'gm-host-room-code').innerText()).match(/GM-\d+/)![0];
  const player = await newClient('gm', 'gm-player', 'portrait');
  cs.push(player);
  // While no result is set, the player's page may only receive its own seat's role.
  const leakWatch = (kind: string, body: string) => {
    let room: any;
    try { room = JSON.parse(body); } catch { return; }
    const view = room.view ?? room.room ?? room;
    if (view.result) return;
    const walk = (v: any, p: string) => {
      if (!v || typeof v !== 'object') return;
      if (v.roleId && v.seatNumber && !/mySeat/.test(p)) player.leaks.add(`${kind} ${p} carries roleId of seat ${v.seatNumber}`);
      for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`);
    };
    walk(room, '$');
  };
  player.page.on('websocket', (ws) => ws.on('framereceived', (f) => leakWatch('ws', String(f.payload))));
  player.page.on('response', async (r) => r.url().includes('/api/gm-rooms/') && leakWatch('http', await r.text().catch(() => '')));
  await player.page.goto(`/?gm=${code}`);
  await tid(player, 'gm-player-name-input').fill('Playtest');
  await go(player, 'gm-player-join-btn');
  await tid(player, 'gm-player-seat-name').waitFor();
  await player.page.waitForTimeout(1000);
  await host.page.screenshot({ path: path.join(host.dir, 'setup.png') });
  await go(host, 'gm-start-match-btn');
  await player.page.waitForTimeout(3000);
  await player.page.screenshot({ path: path.join(host.dir, 'player-card.png') });
  await go(player, 'gm-reveal-my-card-btn');
  player.roles.push((await tid(player, 'gm-revealed-role-name').innerText()).trim());
  await player.page.screenshot({ path: path.join(host.dir, 'player-revealed.png') });
  // Seats are the aria-pressed seat buttons of the moderator's table; every other control has a testid.
  const seatBtns = host.page.locator('button[data-seat][aria-pressed]');
  const pickOne = async () => {
    const free = host.page.locator('button[data-seat][aria-pressed="false"]:not([disabled])');
    const n = await free.count();
    if (n) await free.nth(Math.floor(Math.random() * n)).click({ timeout: 1500 }).catch(() => {});
  };
  const seatsNow = () => (server.gmRoomManager as any).rooms.get(code).seats as any[];
  let steps = 0, idle = 0;
  for (; steps < 300 && idle < 10; steps++) {
    const ids = await readIds(host);
    if (ids.has('gm-victory-modal')) break;
    const usable = (id: string) => ids.has(id) && !ids.get(id)!.off;
    const night = ids.has('gm-next-step-btn') ? 'gm-next-step-btn' : ids.has('gm-resolve-night-btn') ? 'gm-resolve-night-btn' : '';
    const before = idle;
    if (ids.has('gm-cover')) await tap(host, 'gm-cover');
    // After the deal the roles in the game are read out before the first night.
    else if (ids.has('gm-enter-night-btn')) await tap(host, 'gm-enter-night-btn');
    // Hanging the Elder or a lover is read out on its own screen before the game goes on.
    else if (ids.has('gm-dismiss-lynch-banner-btn')) await tap(host, 'gm-dismiss-lynch-banner-btn');
    else if (night) {
      // Cupid links two: one tap still lets the host move on, and only the last step then refuses to resolve.
      const cupid = await host.page.getByText(/Cupid thức dậy|Cupid, wake up/).count();
      if (await seatBtns.count()) {
        for (let i = await host.page.locator('button[data-seat][aria-pressed="true"]').count(); i < (cupid ? 2 : 1); i++) await pickOne();
      }
      if (await tid(host, night).isDisabled()) await pickOne();
      else await tap(host, night);
    } else if (usable('gm-to-talk-btn')) await tap(host, 'gm-to-talk-btn');
    else if (usable('gm-to-vote-btn')) await tap(host, 'gm-to-vote-btn');
    else if (ids.has('gm-execute-lynch-btn')) {
      if (!usable('gm-execute-lynch-btn')) await pickOne();
      await tap(host, (await tid(host, 'gm-execute-lynch-btn').isEnabled()) ? 'gm-execute-lynch-btn' : 'gm-skip-lynch-btn');
    } else idle++;
    if (idle === before) idle = 0; // only steps in a row with nothing to press count
    if (steps % 6 === 0) await host.page.screenshot({ path: path.join(host.dir, `gm-step-${String(steps).padStart(3, '0')}.png`) });
    await host.page.waitForTimeout(800);
    // The player's page must not tie another living seat to its role before the result.
    if (!(await readIds(host)).has('gm-victory-modal')) {
      const seats = seatsNow().map((x) => ({ id: x.id, name: x.name, roleId: x.roleId, isAlive: x.isAlive !== false }));
      const mine = seats.find((x) => x.name === 'Playtest');
      if (mine?.isAlive) for (const l of await player.page.evaluate(scanDomInPage, domLeakArgs(mine.id, seats))) player.leaks.add(`dom ${l}`);
    }
  }
  await host.page.screenshot({ path: path.join(host.dir, 'victory.png') });
  await player.page.screenshot({ path: path.join(host.dir, 'player-end.png') });
  assert((await readIds(host)).has('gm-victory-modal'), `GM match did not finish after ${steps} steps`);
});

/** Same match per viewport x quality: screenshot + UI/3D numbers at the first visit of each phase. */
const metrics = (view: keyof typeof VIEWPORTS, quality: 'high' | 'low') => scenario(`metrics-${view}-${quality}`, async (cs) => {
  const run = `metrics-${view}-${quality}`;
  const c = await newClient(run, view, view, { werewolf_graphics_quality: quality, werewolf_timer_config: JSON.stringify(SLOW), werewolf_pref_role: 'seer', werewolf_pref_village_size: '8' });
  cs.push(c);
  const { width, height } = VIEWPORTS[view].viewport;
  const data: Record<string, unknown> = {};
  const shot = async (phase: string) => {
    if (data[phase]) return;
    await c.page.screenshot({ path: path.join(OUT, 'shots', `${phase}-${width}x${height}-${quality}.png`) });
    data[phase] = { ...(await c.page.evaluate(uiStats)), ...machineLoad(), ...(await c.page.evaluate(frameStats)) };
    fs.writeFileSync(path.join(OUT, `metrics-${width}x${height}-${quality}.json`), JSON.stringify(data, null, 1));
  };
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
  await tid(c, 'title-command-dock').waitFor();
  const pageLoad = await c.page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const gpu = document.createElement('canvas').getContext('webgl2');
    return {
      domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd), loadMs: Math.round(nav.loadEventEnd),
      fcpMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
      homeReadyMs: Math.round(performance.now()), requests: res.length,
      transferKB: Math.round(res.reduce((s, r) => s + r.encodedBodySize, 0) / 1024),
      gpu: gpu ? String(gpu.getParameter(gpu.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gpu.RENDERER)) : 'none',
    };
  });
  await c.page.waitForTimeout(2500);
  data.load = { ...pageLoad, ...machineLoad() };
  await shot('home');
  await go(c, 'title-play-online-btn');
  await tid(c, 'lobby-room-code').waitFor();
  await c.page.waitForTimeout(1500);
  await shot('lobby');
  await go(c, 'lobby-leave-room-btn');
  await c.page.goto('/');
  await go(c, 'title-quick-play-ai-btn');
  // skip:false until the sleep panel is measured, then let skips speed the match up.
  const o: PlayOpts = { skip: false, maxMs: 15 * 60_000 };
  o.onPhase = async (p) => { await shot(p); if (p !== 'rolecard' && p !== 'home') o.skip = true; };
  await play(c, o);
  await shot('gameover');
  if (data['night-sleep']) return;
  // The seer wakes too early to show the sleep panel: start a villager match just for that screen.
  await forgetMatch(c.page);
  await c.page.evaluate(() => localStorage.setItem('werewolf_pref_role', 'villager'));
  await c.page.goto('/');
  await go(c, 'title-quick-play-ai-btn');
  await play(c, { skip: false, onPhase: async (p) => { if (p === 'night-sleep') await shot(p); }, until: (p) => p === 'night-sleep' });
});

function bundleSizes() {
  const dir = 'dist/assets';
  const files = fs.readdirSync(dir).map((f) => {
    const buf = fs.readFileSync(path.join(dir, f));
    return { file: f.replace(/-[\w-]{8}\./, '.'), kb: +(buf.length / 1024).toFixed(1), gzipKb: +(zlib.gzipSync(buf).length / 1024).toFixed(1) };
  });
  const sum = (k: 'kb' | 'gzipKb') => +files.reduce((s, f) => s + f[k], 0).toFixed(1);
  fs.writeFileSync(path.join(OUT, 'bundle.json'), JSON.stringify({ totalKb: sum('kb'), totalGzipKb: sum('gzipKb'), files }, null, 1));
}

/** The leak detectors must catch a planted leak and stay quiet on a clean view. */
async function selftest() {
  const truth: Truth = [
    { id: 'me', name: 'An', roleId: 'villager', isAlive: true },
    { id: 'b', name: 'Bình', roleId: 'seer', isAlive: true },
  ];
  const view = (roleId: string, extra = {}) => ({ type: 'room:match_state', view: { phase: 'night', players: [{ id: 'me', roleId: 'villager', isAlive: true }, { id: 'b', roleId, isAlive: true, ...extra }] } });
  assert.strictEqual(scanPayload(view('villager'), 'me', truth).length, 0);
  assert(scanPayload(view('seer'), 'me', truth).length > 0, 'planted roleId not caught');
  assert(scanPayload(view('villager', { hunterMarkId: 'me' }), 'me', truth).length > 0, 'planted private flag not caught');
  await scenario('selftest', async () => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(QUIET);
    await ctx.addInitScript(NAME_SHIM);
    const page = await ctx.newPage();
    await page.goto('about:blank');
    assert(await page.evaluate(() => Boolean((window as any).__audio)), 'quiet-audio.js not loaded');
    await page.setContent('<button data-testid="dock-player-b" title="Bình">Bình</button>');
    assert.strictEqual((await page.evaluate(scanDomInPage, domLeakArgs('me', truth))).length, 0);
    await page.setContent('<button data-testid="dock-player-b" title="Bình — Tiên Tri">Bình</button>');
    assert((await page.evaluate(scanDomInPage, domLeakArgs('me', truth))).length > 0, 'planted title leak not caught');
    await page.setContent('<div data-player-id="b"><span aria-label="Seer">x</span></div>');
    assert((await page.evaluate(scanDomInPage, domLeakArgs('me', truth))).length > 0, 'planted aria-label leak not caught');
    // The public "Calling the Seer" line under a row of seats names no one.
    await page.setContent('<div><div><button data-testid="dock-player-b">Bình</button><button data-testid="dock-player-me">Me</button></div><p>Đang gọi Tiên Tri</p></div>');
    assert.deepStrictEqual(await page.evaluate(scanDomInPage, domLeakArgs('me', truth)), []);
    // Asleep the names are 3D plates beside the same public line; a plate that carries a role still counts.
    await page.setContent('<div><div data-player-id="b"><span>Bình</span></div><div data-player-id="me"><span>Me</span></div><p>Đang gọi Tiên Tri</p></div>');
    assert.deepStrictEqual(await page.evaluate(scanDomInPage, domLeakArgs('me', truth)), []);
    await page.setContent('<div><div data-player-id="b"><span>Bình</span><span>Tiên Tri</span></div><div data-player-id="me"><span>Me</span></div></div>');
    assert((await page.evaluate(scanDomInPage, domLeakArgs('me', truth))).length > 0, 'planted nameplate role not caught');
  });
}

/** Plants leaks, one at a time, into a real match HUD: each channel must turn the scanner red. */
const selftestHud = () => scenario('selftest-hud', async (cs) => {
  const c = await newClient('selftest-hud', 'solo', 'desktop', { werewolf_pref_role: 'villager', werewolf_pref_village_size: '8' });
  cs.push(c);
  await go(c, 'title-quick-play-ai-btn');
  await play(c, { skip: false, until: (_p, ids) => !ids.has('role-card-modal') && [...ids.keys()].some((id) => id.startsWith('dock-player-')) });
  await c.page.waitForTimeout(2000); // snapshot debounce
  const { me, players } = await truthOf(c);
  const targets = domLeakArgs(me, players);
  const t = targets.find((x) => x.roleId === 'werewolf');
  assert(t, `no living hidden wolf to plant on (me=${me}, ${players.length} players)`);
  const scan = () => c.page.evaluate(scanDomInPage, targets);
  assert.deepStrictEqual(await scan(), [], 'the untouched HUD must be clean');
  const seat = `[data-testid="dock-player-${t.id}"]`, plate = `[data-testid="player-nameplate"][data-player-id="${t.id}"]`;
  const plants: [string, string, string, string][] = [
    ['seat title', seat, 'title', `x ${t.roles[0]}`],
    ['seat emblem', `${seat} span`, 'data-role-emblem', t.roleId],
    ['pack badge', `${seat} span`, 'data-badge', 'packmate'],
    ['card art in seat', `${seat} span`, 'viewBox', '0 0 300 380'],
    ['nameplate role line', plate, 'data-role', 'true'],
    ['nameplate text', `${plate} span`, 'aria-label', t.roles[0]],
  ];
  const report: Record<string, string[]> = {};
  for (const [what, selector, attr, value] of plants) {
    assert(await c.page.locator(selector).count(), `HUD element for "${what}" not found: ${selector}`);
    const set = (v: string | null) => c.page.evaluate(([sel, a, val]) => {
      const el = document.querySelector(sel!)!, old = el.getAttribute(a!);
      val === null ? el.removeAttribute(a!) : el.setAttribute(a!, val!);
      return old;
    }, [selector, attr, v]);
    const old = await set(value);
    report[what] = await scan();
    await set(old);
    assert(report[what]!.length, `planted leak not caught: ${what}`);
  }
  assert.deepStrictEqual(await scan(), [], 'HUD must be clean again after removing the plants');
  fs.writeFileSync(path.join(c.dir, 'planted.json'), JSON.stringify(report, null, 1));
});

const [cmd = 'all', ...args] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const want = (name: string) => cmd === name || cmd === 'all';
if (cmd === 'selftest') await selftest(); // synthetic DOM first; then the real HUD below
if (cmd !== 'metrics') {
  await startServer(true);
  if (want('selftest')) await selftestHud();
  if (want('solo')) for (const r of args.length && cmd === 'solo' ? args : ALL_ROLES) await solo(r);
  if (want('solo-en')) await soloEn();
  if (want('solo-landscape')) await soloLandscape();
  if (want('online')) for (const k of args.length && cmd === 'online' ? args : Object.keys(ONLINE)) await online(k);
  if (want('gm')) await gm();
  if (want('rejoin')) await rejoin();
  if (want('leave')) await leave();
  if (want('twotab')) await twotab();
  await server.close();
}
if (want('metrics')) {
  await startServer(false);
  bundleSizes();
  for (const v of Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]) for (const q of ['high', 'low'] as const) {
    if (!args.length || cmd !== 'metrics' || args.includes(v)) await metrics(v, q);
  }
  await server.close();
}
process.exit(0);
