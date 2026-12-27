/**
 * Referee: random matches through the real Online engine and the real Solo rules modules, judged by rules
 * written a second time here. After every step: is the match over exactly when it should be, for the right side,
 * and does everything that reads a role or a faction agree with what the referee tracked?
 * Longer run: REFEREE_ONLINE=30000 REFEREE_SOLO=60000 [REFEREE_FROM=1] npx tsx --test src/server/referee.test.ts
 * The Solo half calls the same functions in App.tsx's order; App's own React wiring is not covered.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { startPast } from './testGate.ts';
import type { Player, RoleId } from '../types/game.ts';
import { buildOnlineBotView } from './onlineBotAi.ts';
import { ROLES } from '../game/roles.ts';
import * as rules from '../game/rules.ts';
import * as gm from '../game/autoGM.ts';
import { createAIMatchBrain } from '../game/smartAI.ts';
import { electMayorForVillage, resolveNextMayorIfNeeded, tallyVotesWithMayor } from '../game/agrouMechanics.ts';
import { botEyes, buildSoloView, cursedWolfSince, noteCursedBites } from '../game/soloAi.ts';
import { dealSoloDeck } from '../game/soloDeal.ts';
import { coupleHeld } from '../game/matchStory.ts';

const ROLE_IDS = Object.keys(ROLES) as string[];
const BLANK = '__CAMPFIRE_ABSTAIN__';
const isWolf = (r: string) => r === 'werewolf' || r === 'wolf_pup';
const faction = (r: string) => ROLES[r as keyof typeof ROLES].faction;
const set = (xs: Iterable<string>) => [...new Set(xs)].sort().join(',');

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Report = (key: string, msg: string) => void;
const stats: Record<string, number> = {};
const bump = (k: string) => (stats[k] = (stats[k] ?? 0) + 1);

// ---- the referee's own rules ----
/**
 * The owner's choice (28/12): a couple from both sides, one of them a Wolf, with anybody else left, plays on
 * even when the wolves have the numbers. Returning false here drops the exception from the referee.
 */
function coupleHoldsTheWolves(alive: any[]): boolean {
  return alive.length > 2 && alive.some((p) => {
    const q = alive.find((o) => o.id === p.loverId);
    return q && faction(p.roleId) !== faction(q.roleId) && (isWolf(p.roleId) || isWolf(q.roleId));
  });
}

/** `quiet`: days-and-nights in a row with nobody dying; only a dusk passes it. */
function winnerOracle(ps: any[], lynchedId: string | null, quiet = 0): string | null {
  if (lynchedId && ps.find((p) => p.id === lynchedId)?.roleId === 'tanner') return 'tanner';
  const alive = ps.filter((p) => p.isAlive);
  if (!alive.length) return 'draw';
  if (alive.length === 2 && alive[0].loverId === alive[1].id && faction(alive[0].roleId) !== faction(alive[1].roleId)) return 'lovers';
  const w = alive.filter((p) => isWolf(p.roleId)).length;
  if (w === 0) return 'villagers';
  if (w >= alive.length - w && !coupleHoldsTheWolves(alive)) return 'werewolves';
  return quiet >= 3 ? 'draw' : null;
}

const sideWon = (p: any, winner: string) =>
  winner === 'tanner' ? p.roleId === 'tanner' && Boolean(p.lynched)
  : winner === 'lovers' ? Boolean(p.isAlive && p.loverId)
  : winner === 'villagers' ? faction(p.roleId) === 'villager'
  : winner === 'werewolves' ? faction(p.roleId) === 'werewolf'
  : false;

function inherit(d: any, role: string, sealed: boolean) {
  d.roleId = role;
  if (role === 'elder') d.elderLives = 2;
  if (role === 'witch') d.hasUsedHeal = d.hasUsedPoison = false;
  if (role === 'hunter') { d.hasUsedPower = false; d.hunterMarkId = undefined; }
  if (sealed && faction(role) === 'villager') d.hasUsedPower = d.hasUsedHeal = d.hasUsedPoison = true;
}

/** Who takes over is settled when every death of the night or day has happened: the living only. */
function heirs(ps: any[], fell: any[], sealed: boolean) {
  for (const v of fell) {
    const d = ps.find((p) => p.roleId === 'doppelganger' && p.isAlive && (p.targetPlayerId === v.id || (!p.targetPlayerId && p.targetRoleId === v.roleId)));
    if (d && v.roleId !== 'doppelganger') inherit(d, v.roleId, sealed);
  }
}

function nightOracle(before: any[], a: any, round: number, frenzy: boolean, sealed: boolean) {
  const ps = before.map((p) => ({ ...p }));
  const by = (id: any) => ps.find((p) => p.id === id);
  const protectedPrev = new Set(before.filter((p) => p.protectedLastNight).map((p) => p.id));
  ps.forEach((p) => (p.protectedLastNight = false));
  if (round === 1 && a.doppelgangerTargetId) {
    const d = ps.find((p) => p.roleId === 'doppelganger' && p.isAlive);
    const t = by(a.doppelgangerTargetId);
    if (d && t && d !== t) { d.targetPlayerId = t.id; d.targetRoleId = t.roleId; }
  }
  if (round === 1 && a.cupidLovers?.[0] && a.cupidLovers?.[1] && a.cupidLovers[0] !== a.cupidLovers[1]) {
    const [x, y] = a.cupidLovers.map(by);
    if (x && y) { ps.forEach((p) => (p.loverId = undefined)); x.loverId = y.id; y.loverId = x.id; }
  }
  const guard = ps.find((p) => p.roleId === 'bodyguard' && p.isAlive);
  let guarded: any = null;
  if (a.guardTargetId && guard && !guard.hasUsedPower && !protectedPrev.has(a.guardTargetId)) {
    const g = by(a.guardTargetId);
    if (g?.isAlive) { guarded = g.id; g.protectedLastNight = true; }
  }
  for (const h of ps.filter((p) => p.roleId === 'hunter' && p.isAlive && !p.hasUsedPower)) {
    if (sealed) { h.hasUsedPower = true; h.hunterMarkId = undefined; continue; }
    const m = a.hunterTargetId && a.hunterTargetId !== h.id ? by(a.hunterTargetId) : null;
    h.hunterMarkId = m?.isAlive ? m.id : undefined;
  }
  const targets = [a.wolfTargetId, frenzy && a.secondWolfTargetId !== a.wolfTargetId ? a.secondWolfTargetId : null].filter(Boolean);
  let dead: string[] = [];
  for (const id of targets) {
    const t = by(id);
    if (!t?.isAlive || guarded === id) continue;
    if (t.roleId === 'cursed') t.roleId = 'werewolf';
    else if (t.roleId === 'elder' && (t.elderLives ?? 2) > 1) t.elderLives = (t.elderLives ?? 2) - 1;
    else dead.push(id);
  }
  const witch = ps.find((p) => p.roleId === 'witch' && p.isAlive);
  if (a.witchHealTargetId && dead.includes(a.witchHealTargetId) && witch && !witch.hasUsedHeal && !witch.hasUsedPower) {
    dead = dead.filter((d) => d !== a.witchHealTargetId);
    witch.hasUsedHeal = true;
  }
  if (a.witchPoisonTargetId && (round > 1 || ps.length > 6) && witch && !witch.hasUsedPoison && !witch.hasUsedPower) {
    const t = by(a.witchPoisonTargetId);
    if (t?.isAlive) { if (!dead.includes(t.id)) dead.push(t.id); witch.hasUsedPoison = true; }
  }
  const doomed = new Set(dead);
  const queue = [...doomed];
  const add = (id: string) => { doomed.add(id); queue.push(id); };
  const fell: any[] = [];
  while (queue.length) {
    const v = by(queue.shift());
    if (!v?.isAlive) continue;
    v.isAlive = false;
    fell.push(v);
    if (v.roleId === 'hunter' && !v.hasUsedPower) {
      v.hasUsedPower = true;
      const m = v.hunterMarkId ? by(v.hunterMarkId) : null;
      if (m?.isAlive && !doomed.has(m.id)) add(m.id);
    }
    const l = v.loverId ? by(v.loverId) : null;
    if (l?.isAlive && !doomed.has(l.id)) add(l.id);
  }
  heirs(ps, fell, sealed);
  return ps;
}

function duskOracle(before: any[], votes: any[], mayorId: string | null, sealed: boolean, fail: Report) {
  const alive = before.filter((p) => p.isAlive);
  if (new Set(votes.map((v) => v.voterId)).size !== votes.length) fail('vote-dup', 'a voter counted twice');
  const counts = new Map<string, number>();
  let blank = 0;
  for (const v of votes) {
    if (!alive.some((p) => p.id === v.voterId)) fail('dead-vote', v.voterId);
    if (v.targetId === v.voterId) fail('self-vote', v.voterId);
    if (v.targetId !== BLANK && !alive.some((p) => p.id === v.targetId)) fail('vote-target', `target not alive ${v.targetId}`);
    const w = v.voterId === mayorId && !v.auto ? 2 : 1;
    if (v.targetId === BLANK) blank += w;
    else counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + w);
  }
  const max = Math.max(0, ...counts.values());
  const top = [...counts].filter(([, c]) => c === max);
  const lynched: string | null = max > 0 && blank < max && top.length === 1 ? top[0][0] : null;
  const ps = before.map((p) => ({ ...p }));
  if (lynched) {
    let elder = false;
    const fell: any[] = [];
    const q = [lynched];
    const done = new Set<string>();
    while (q.length) {
      const id = q.shift()!;
      if (done.has(id)) continue;
      done.add(id);
      const v = ps.find((p) => p.id === id);
      if (!v?.isAlive) continue;
      v.isAlive = false;
      fell.push(v);
      if (id === lynched) v.lynched = true;
      if (id === lynched && v.roleId === 'elder') {
        elder = true;
        for (const p of ps) if (faction(p.roleId) === 'villager') { p.hasUsedPower = p.hasUsedHeal = p.hasUsedPoison = true; if (p.roleId === 'hunter') p.hunterMarkId = undefined; }
      }
      if (v.roleId === 'hunter') v.hunterMarkId = undefined;
      const l = v.loverId ? ps.find((p) => p.id === v.loverId) : null;
      if (l?.isAlive && !done.has(l.id)) q.push(l.id);
    }
    heirs(ps, fell, sealed || elder);
  }
  return { ps, lynched };
}

const KEYS = ['isAlive', 'roleId', 'loverId', 'hasUsedHeal', 'hasUsedPoison', 'hasUsedPower', 'protectedLastNight', 'hunterMarkId', 'elderLives', 'lynched'];
const norm = (v: any) => (v === false || v === null ? undefined : v);
function diff(expected: any[], got: any[]): string {
  const out: string[] = [];
  for (let i = 0; i < expected.length; i++)
    for (const k of KEYS) if (k === 'isAlive' ? expected[i][k] !== got[i][k] : norm(expected[i][k]) !== norm(got[i][k])) out.push(`${expected[i].id}(${expected[i].roleId}).${k}: referee=${expected[i][k]} game=${got[i][k]}`);
  return out.join('; ');
}
const roster = (ps: any[]) => ps.map((p) => `${p.roleId}${p.isAlive ? '' : 'x'}${p.loverId ? '♥' : ''}`).join(',');

/** Did anybody of this role go from alive to dead. */
const fellAs = (before: any[], after: any[], role: string) => before.some((p, i) => p.isAlive && !after[i].isAlive && after[i].roleId === role);

/** Who the referee says belongs to the pack on day/night `round`: a Cursed bitten in night N only from night N+1. */
const packAt = (ps: any[], turned: Map<string, number>, round: number) => ps.filter((p) => isWolf(p.roleId) && !((turned.get(p.id) ?? 0) >= round));

/** What a bot wolf is told about its pack, and which roles any bot is told are in this match. */
function judgeBotView(view: any, bot: any, ps: any[], turned: Map<string, number>, round: number, night: boolean, dealt: string[], fail: Report) {
  if (set(view.deck) !== set(dealt)) fail('bot-deck', `the bot is told the roles are ${set(view.deck)}, dealt ${set(dealt)}`);
  if (!isWolf(bot.roleId)) return;
  const expected = !night && (turned.get(bot.id) ?? 0) >= round ? [] : (night ? ps.filter((p) => isWolf(p.roleId)) : packAt(ps, turned, round)).filter((p) => p.isAlive).map((p) => p.id);
  if (set(view.pack ?? []) !== set(expected)) fail(`bot-pack:${night ? 'night' : 'day'}`, `${bot.id} told pack=${set(view.pack ?? [])} referee=${set(expected)} r${round}`);
}

function judgeKillers(result: any, before: any[], fail: Report) {
  for (const d of result?.killedDetails ?? []) {
    if (d.causeType === 'werewolf' && d.killerId && !isWolf(before.find((p) => p.id === d.killerId).roleId)) fail('killer', `${d.killerId} was no Wolf when the night began`);
  }
}

// ---- Online: the real room manager and match engine ----
function runOnline(seed: number, fail: Report) {
  const rnd = prng(seed);
  Math.random = prng(seed * 7919 + 1);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];

  const n = 4 + Math.floor(rnd() * 17); // 4..20
  const humans = rnd() < 0.15 ? n : 1 + Math.floor(rnd() * Math.min(n, 8));
  const mgr = new RealtimeRoomManager();
  const code = `REF${seed}`;
  const ids: string[] = [];
  for (let i = 0; i < humans; i++) {
    const r = mgr.createOrJoinRoom(code, { id: `h${i}`, name: `H${i}`, avatar: '🙂', elo: 1000 }, { villageSize: n });
    assert.ok(r.ok);
    ids.push(`h${i}`);
  }
  mgr.updateConfig(code, 'h0', { villageSize: n });
  if (humans < n) mgr.fillBots(code, 'h0');
  const all: any[] = mgr.getRoom(code)!.participants;
  const mode = rnd();
  let customRoles: Record<string, any> | undefined;
  if (mode < 0.55) {
    customRoles = {};
    const weights = rnd() < 0.5 ? ROLE_IDS : [...ROLE_IDS, 'cupid', 'hunter', 'witch', 'doppelganger', 'elder', 'cursed', 'cursed', 'cursed', 'werewolf', 'werewolf'];
    const used = new Set<string>();
    for (const p of all) {
      let r = pick(weights);
      if (r !== 'werewolf' && r !== 'villager') { if (used.has(r)) r = 'villager'; used.add(r); }
      customRoles[p.id] = r;
    }
    if (rnd() < 0.3) Object.assign(customRoles, { [all[0].id]: 'doppelganger', [all[1].id]: rnd() < 0.5 ? 'cupid' : 'seer', [all[2].id]: 'werewolf' });
  } else if (mode < 0.7) mgr.updateConfig(code, 'h0', { rolePool: ROLE_IDS.filter(() => rnd() < 0.6) as never });
  let t = 1_700_000_000_000 + seed * 1000;
  const started = mgr.startMatch(code, 'h0', { now: t, customRoles: customRoles as never });
  assert.ok(started.ok, `start ${n}`);
  let m: any = mgr.getMatchState(code)!;
  const dealt: string[] = m.players.map((p: any) => p.roleId);
  if (!customRoles) judgeDeal(dealt, fail);
  const gone = new Set<string>();
  const offline = new Set<string>();
  const turned = new Map<string, number>();
  const style = { night: 0.3 + rnd() * 0.7, vote: 0.3 + rnd() * 0.7, ready: rnd(), gate: 0.3 + rnd() * 0.7, drop: rnd() < 0.4 ? 0.004 : rnd() < 0.5 ? 0.03 : 0, quit: rnd() < 0.3 ? 0.004 : 0, pact: rnd() < 0.3 };
  const elo: unknown[] = [];
  const took = (r: any) => { if (r?.eloUpdates?.length) elo.push(r.eloUpdates); };
  let lastDeathRound = 0;
  let ended = false;
  let judged = '';
  let frenzy = false;
  let sealed = false;
  const heirSince = new Map<string, number>(); // a Seer's heir has seen nothing from before this night or day
  let firstHeld = ''; // the first night or day the couple kept a lost match going

  const snap = () => ({ phase: m.phase, gate: m.gate?.kind ?? null, round: m.round, players: m.players.map((p: any) => ({ ...p })) });
  let prev = snap();

  function judgeScreen(id: string, me: any, view: any) {
    if (!me.isAlive || view.phase === 'game_over') return;
    if (!packAt(m.players, turned, m.round).some((p: any) => p.id === id)) {
      // a hidden role is sent as 'villager'
      const roles = view.players.filter((p: any) => p.id !== id && p.roleId !== 'villager').map((p: any) => `${p.id}:${p.roleId}`);
      if (roles.length) fail('screen-role', `${id}(${me.roleId}) is shown ${roles.join()} ${m.phase} r${m.round}`);
      if (Object.keys(view.wolfPackPicks ?? {}).length) fail('screen-picks', `${id}(${me.roleId}) sees the pack aiming r${m.round}`);
    }
    const look = view.mySeerInspection;
    if (look && m.phase === 'night' && look.round === m.round && look.isWerewolf !== isWolf(m.players.find((p: any) => p.id === look.playerId).roleId)) fail('seer-told', `${id} told wolf=${look.isWerewolf} about ${look.playerId} r${m.round}`);
    const since = heirSince.get(id);
    if (since !== undefined && view.mySeerInspection && view.mySeerInspection.round <= since) fail('heir-look', `${id} took the Seer over at ${since} and is shown the look of r${view.mySeerInspection.round}`);
  }

  /** Chat channel, teammates on screen and bots' knowledge, checked whenever the table moves to a new point. */
  function judgeKnowledge() {
    const key = `${m.phase}:${m.round}:${m.gate?.kind}:${m.nightStepIndex}`;
    if (key === judged || m.phase === 'game_over') return;
    judged = key;
    const pack = packAt(m.players, turned, m.round).map((p: any) => p.id);
    const night = m.phase === 'night' && !m.gate;
    for (const id of ids) {
      if (gone.has(id) || offline.has(id)) continue;
      const me = m.players.find((p: any) => p.id === id);
      if (!me.isAlive) continue;
      const view: any = mgr.getMatchViewForUser(code, id, t)!;
      judgeScreen(id, me, view);
      const shown = view.players.filter((p: any) => p.id !== id && isWolf(p.roleId)).map((p: any) => p.id);
      const expected = pack.includes(id) ? pack.filter((x: string) => x !== id) : [];
      if (set(shown) !== set(expected)) fail('screen-pack', `${id}(${me.roleId}) sees wolves ${set(shown)} referee=${set(expected)} ${m.phase} r${m.round}`);
      const step = night ? m.nightSchedule[m.nightStepIndex]?.key : null;
      if (step === 'werewolf' && view.isMyNightTurn !== isWolf(me.roleId)) fail('wolf-call', `${id}(${me.roleId}) called=${view.isMyNightTurn}`);
      if (step === 'seer' && me.roleId === 'seer' && !me.hasUsedPower && !view.isMyNightTurn) fail('seer-call', `${id} is not woken r${m.round}`);
      const paired = view.players.filter((p: any) => p.loverId && p.id !== id && p.id !== me.loverId).map((p: any) => p.id);
      if (dealt[m.players.indexOf(me)] !== 'cupid' && paired.length) fail('screen-couple', `${id}(${me.roleId}, dealt ${dealt[m.players.indexOf(me)]}) is shown the couple ${set(paired)}`);
      const said = mgr.postChat(code, { id: `w${key}${id}`, senderId: id, senderName: id, text: 'x', timestamp: t, isWolf: true } as never);
      if (said.ok !== pack.includes(id)) fail('wolf-chat', `${id}(${me.roleId}) wrote=${said.ok} inPack=${pack.includes(id)} ${m.phase} r${m.round}`);
    }
    for (const bot of m.players.filter((p: any) => p.isBot && p.isAlive)) {
      if (night && isWolf(bot.roleId)) judgeBotView(buildOnlineBotView('night', mgr.getRoom(code)!, m, bot, 'werewolf'), bot, m.players, turned, m.round, true, dealt, fail);
      else if (m.phase === 'day_voting' || m.phase === 'day_discussion') judgeBotView(buildOnlineBotView('vote', mgr.getRoom(code)!, m, bot), bot, m.players, turned, m.round, false, dealt, fail);
    }
  }

  function judge() {
    if (ended) return;
    m = mgr.getMatchState(code)!;
    if (!m) return;
    const now = m.players;
    const dawn = prev.phase === 'night' && !prev.gate && (m.phase === 'day_discussion' || (m.phase === 'game_over' && m.gameOverAfter === 'dawn'));
    const dusk = prev.phase === 'day_voting' && !prev.gate && (m.gate?.kind === 'night' || (m.phase === 'game_over' && m.gameOverAfter === 'dusk') || (m.phase === 'night' && m.round > prev.round));
    let due: string | null = null;
    if (dawn) {
      const before = m.pendingDawnBeforePlayers;
      const a = m.nightActions;
      const living = (pred: (p: any) => boolean) => before.some((p: any) => p.isAlive && pred(p));
      if (a.wolfTargetId && !living((p) => isWolf(p.roleId))) fail('dead-act', 'wolf target with no living wolf');
      if ((a.witchHealTargetId || a.witchPoisonTargetId) && !living((p) => p.roleId === 'witch' && !p.hasUsedPower)) fail('dead-act', 'potion with no living witch');
      for (const k of ['wolfTargetId', 'secondWolfTargetId', 'guardTargetId', 'seerTargetId', 'hunterTargetId', 'witchHealTargetId', 'witchPoisonTargetId'])
        if (a[k] && !before.find((p: any) => p.id === a[k])?.isAlive) fail('dead-target', `${k} -> not alive`);
      const exp = nightOracle(before, a, m.round, frenzy, sealed);
      frenzy = fellAs(before, exp, 'wolf_pup');
      before.forEach((b: any, i: number) => { if (b.roleId === 'doppelganger' && exp[i].roleId === 'seer') heirSince.set(b.id, m.round); });
      const d = diff(exp, now);
      if (d) fail(`night:${d.match(/\((\w+)\)\.(\w+)/)?.slice(1).join('.')}`, d);
      judgeKillers(m.pendingDawnNightResult, before, fail);
      const look = m.pendingDawnNightResult?.seerInspection;
      if (look && look.isWerewolf !== isWolf(before.find((p: any) => p.id === look.playerId).roleId)) fail('seer', `look at ${look.playerId} said wolf=${look.isWerewolf} r${m.round}`);
      before.forEach((b: any, i: number) => { if (b.roleId === 'cursed' && exp[i].roleId === 'werewolf') { turned.set(b.id, m.round); bump('online:cursed-turned'); } });
      if (before.some((p: any, i: number) => p.isAlive && !exp[i].isAlive)) lastDeathRound = m.round;
      due = winnerOracle(exp, null);
    }
    if (dusk) {
      const before = m.pendingDuskBeforePlayers;
      const r = duskOracle(before, m.pendingDuskVotes, before.find((p: any) => p.isMayor)?.id ?? null, sealed, fail);
      frenzy ||= fellAs(before, r.ps, 'wolf_pup');
      sealed ||= before.some((p: any) => p.id === r.lynched && p.roleId === 'elder');
      before.forEach((b: any, i: number) => { if (b.roleId === 'doppelganger' && r.ps[i].roleId === 'seer') heirSince.set(b.id, prev.round); });
      if (r.lynched !== (m.pendingLynchedVictimId ?? null)) fail('lynch', `referee ${r.lynched} game ${m.pendingLynchedVictimId}`);
      const d = diff(r.ps, now);
      if (d) fail(`dusk:${d.match(/\((\w+)\)\.(\w+)/)?.slice(1).join('.')}`, d);
      if (r.lynched) lastDeathRound = prev.round;
      due = winnerOracle(r.ps, r.lynched, prev.round - lastDeathRound);
    }
    if (dawn || dusk) {
      const got = m.phase === 'game_over' ? m.gameResult.winner : null;
      const living = now.filter((p: any) => p.isAlive);
      const packNow = living.filter((p: any) => isWolf(p.roleId)).length;
      if (!firstHeld && !got && packNow && packNow >= living.length - packNow) firstHeld = `${dawn ? 'night' : 'day'}${prev.round}`;
      if (due !== got) fail(`win-${dawn ? 'dawn' : 'dusk'}:${due}->${got}`, `r${m.round} ${roster(now)}`);
      if (got === null) {
        if (Boolean(m.wolfPupFrenzy) !== frenzy) fail('frenzy', `engine ${m.wolfPupFrenzy} referee ${frenzy} r${m.round} ${roster(now)}`);
        if (Boolean(m.elderSealActive) !== sealed) fail('seal', `engine ${m.elderSealActive} referee ${sealed} r${m.round} ${roster(now)}`);
        const mayor = now.find((p: any) => p.id === m.mayorId);
        if (!mayor?.isAlive) fail('mayor', `mayor ${m.mayorId} not alive`);
      }
    } else if (prev.players.some((p: any, i: number) => p.isAlive !== now[i].isAlive || p.roleId !== now[i].roleId)) {
      fail('change-outside-resolution', `${prev.phase}->${m.phase}: ${diff(prev.players, now)}`);
    }
    if (m.phase === 'game_over') { ended = true; finale(); }
    else judgeKnowledge();
    m = mgr.getMatchState(code)!;
    prev = snap();
  }

  function finale() {
    const w = m.gameResult.winner;
    bump(`online:win:${w}`);
    if (set(m.gameResult.turnedCursedIds) !== set(turned.keys())) fail('board-turned', `${set(m.gameResult.turnedCursedIds)} vs ${set(turned.keys())}`);
    const said = coupleHeld(m.story, m.players);
    if ((said ? `${said.k}${said.r}` : '') !== firstHeld) fail('couple-line', `result says ${said ? said.k + said.r : 'nothing'}, the couple held at ${firstHeld || 'no time'}`);
    const people = m.players.filter((p: any) => !p.isBot);
    for (const p of people) {
      const counted = people.length >= 4;
      const e = (m.eloEntries ?? []).filter((x: any) => x.userId === p.id);
      if (e.length > 1) fail('elo-twice', p.id);
      const away = gone.has(p.id) || offline.has(p.id);
      const won = sideWon(p, w);
      if (!away && m.wonByPlayer[p.id] !== won) fail('won-flag', `${p.id} ${p.roleId} winner=${w}`);
      if (!counted && e.length) fail('elo-uncounted', p.id);
      if (counted && !away && !e.length) fail('elo-missing', `${p.id} ${w}`);
      if (e.length && !away) {
        const exp = w === 'draw' ? 0 : won ? (p.isAlive ? 24 : 16) : -14;
        if (e[0].delta !== exp) fail('elo-delta', `${p.id} ${p.roleId} winner=${w} delta=${e[0].delta} exp=${exp}`);
      }
    }
    if (m.players.some((p: any) => p.isBot && (m.eloEntries ?? []).some((x: any) => x.userId === p.id))) fail('elo-bot', 'bot rated');
  }

  let ticks = 0;
  judge();
  while (!ended) {
    if (++ticks > 6000 || m.round > 150) { fail('stuck', `${m.phase} r${m.round} ${roster(m.players)}`); break; }
    for (const id of ids) {
      if (gone.has(id)) continue;
      if (offline.has(id)) {
        if (rnd() < 0.08) { mgr.createOrJoinRoom(code, { id, name: id, avatar: '🙂', elo: 1000 }); offline.delete(id); }
      } else if (rnd() < style.drop) { mgr.leaveRoom(code, id, { isDisconnect: true, now: t }); offline.add(id); }
      else if (rnd() < style.quit && ids.filter((x) => !gone.has(x) && !offline.has(x)).length > 1) { mgr.leaveRoom(code, id, { now: t }); gone.add(id); }
    }
    if (!mgr.getRoom(code)) return;
    judge();
    for (const id of ids.filter((x) => !gone.has(x) && !offline.has(x)).sort(() => rnd() - 0.5)) {
      m = mgr.getMatchState(code)!;
      if (ended || !m) break;
      const me = m.players.find((p: any) => p.id === id);
      if (m.gate) { if (rnd() < style.gate) { took(mgr.submitGateReady(code, id, m.gate.kind, m.round, t)); judge(); } continue; }
      const living = m.players.filter((p: any) => p.isAlive && p.id !== id);
      const any = () => (rnd() < 0.04 ? pick<any>(m.players).id : living.length ? pick<any>(living).id : id);
      if (!me.isAlive) {
        if (rnd() < 0.05) {
          const a = mgr.submitNightAction(code, id, { actionType: pick(['wolf_bite', 'witch_poison', 'guard', 'confirm_done']), targetId: any() } as never, t);
          const v = mgr.castVote(code, id, any(), t);
          if (a.ok || v.ok) fail('dead-accepted', `${m.phase} night=${a.ok} vote=${v.ok}`);
        }
        continue;
      }
      if (m.phase === 'night' && rnd() < style.night) {
        const type = ({ doppelganger: 'doppelganger_pick', cupid: 'cupid_link', bodyguard: 'guard', hunter: 'hunter_mark', werewolf: 'wolf_bite', witch: 'witch_heal', seer: 'seer_inspect' } as Record<string, string>)[m.nightSchedule[m.nightStepIndex].key];
        const view: any = mgr.getMatchViewForUser(code, id, t)!;
        judgeScreen(id, me, view); // after the pack has started aiming
        if (!view.isMyNightTurn) continue;
        let target: any = any();
        // a pack that hunts the Cursed and never itself, so turned wolves happen often
        if (type === 'wolf_bite' && style.pact) target = living.find((p: any) => p.roleId === 'cursed')?.id ?? living.find((p: any) => !isWolf(p.roleId))?.id ?? target;
        const model = living.find((p: any) => p.roleId === 'cupid' || p.roleId === 'seer')?.id;
        if (model && style.pact && (type === 'doppelganger_pick' || type === 'wolf_bite')) target = model;
        if (type === 'witch_heal') {
          if (view.dyingWolfVictimIds.length && rnd() < 0.6) took(mgr.submitNightAction(code, id, { actionType: 'witch_heal', targetId: pick<string>(view.dyingWolfVictimIds) }, t));
          if (rnd() < 0.5) took(mgr.submitNightAction(code, id, { actionType: 'witch_poison', targetId: any() }, t));
        } else {
          took(mgr.submitNightAction(code, id, { actionType: type as never, targetId: rnd() < 0.05 ? null : target, secondTargetId: any() }, t));
          if (type === 'wolf_bite' && m.wolfPupFrenzy && rnd() < 0.8) took(mgr.submitNightAction(code, id, { actionType: 'wolf_second_bite', targetId: any() }, t));
        }
        if (rnd() < 0.6) took(mgr.submitNightAction(code, id, { actionType: 'confirm_done' }, t));
      } else if (m.phase === 'day_discussion' && rnd() < style.ready * 0.6) took(mgr.submitDayReady(code, id, rnd() < 0.9, t));
      else if (m.phase === 'day_voting' && rnd() < style.vote) took(mgr.castVote(code, id, rnd() < 0.15 ? BLANK : rnd() < 0.05 ? '' : any(), t));
      judge();
    }
    if (ended) break;
    const next = mgr.getNextTickAt(t);
    if (next === null) { fail('no-alarm', `${m.phase} gate=${m.gate?.kind}`); break; }
    t = rnd() < 0.25 ? t + 1 + Math.floor(rnd() * 4000) : Math.max(t + 1, next);
    const res = mgr.tickRoom(code, t);
    took(res);
    if (res.deleted) return;
    judge();
  }
  if (!ended) return;
  // nothing after the end moves the match, and the points leave the engine once
  const same = (ps: any[]) => JSON.stringify(ps.map(({ isHost: _host, ...p }) => p));
  const after = same(m.players);
  for (let i = 0; i < 3; i++) {
    t += 30_000;
    took(mgr.tickRoom(code, t));
    took(mgr.castVote(code, 'h0', m.players[1].id, t));
    took(mgr.submitNightAction(code, 'h0', { actionType: 'confirm_done' }, t));
  }
  const state = mgr.getMatchState(code);
  if (state && same(state.players) !== after) fail('after-end', 'players changed after game over');
  if (elo.length > 1) fail('elo-returned-twice', `${elo.length}`);
}

/** No dealt deck may end the match when the first bite lands on the Cursed. */
function judgeDeal(deck: string[], fail: Report) {
  const wolves = deck.filter(isWolf).length + 1;
  if (deck.includes('cursed') && wolves >= deck.length - wolves) fail('deal', `one bite on the Cursed ends it: ${deck.join()}`);
}

// ---- Solo (Chơi với máy): the functions App.tsx calls, in its order ----
const ME = 'usr_me';
const STORIES = ['random_dramatic', 'forbidden_lovers'];

function runSolo(seed: number, fail: Report) {
  const rnd = prng(seed);
  Math.random = prng(seed * 7919 + 1);
  const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rnd() * xs.length)];
  cursedWolfSince.clear();
  const n = 4 + Math.floor(rnd() * 17);
  const mode = rnd();
  let deck: string[];
  if (mode < 0.5) {
    const weights = [...ROLE_IDS, 'cupid', 'witch', 'cursed', 'cursed', 'cursed', 'doppelganger', 'werewolf', 'werewolf'];
    const used = new Set<string>();
    deck = Array.from({ length: n }, () => {
      let r = pick(weights)!;
      if (r !== 'werewolf' && r !== 'villager') { if (used.has(r)) r = 'villager'; used.add(r); }
      return r;
    });
    if (!deck.some(isWolf)) deck[0] = 'werewolf';
  } else {
    const role = rnd() < 0.5 ? 'random' : pick(ROLE_IDS.filter((r) => rules.canPreferRole(n, r as never)))!;
    deck = dealSoloDeck(n, role as never, (rnd() < 0.7 ? STORIES[0] : STORIES[1]) as never, rnd() < 0.3 ? (ROLE_IDS.filter(() => rnd() < 0.6) as never) : undefined, rnd);
    judgeDeal(deck, fail);
  }
  let players: any[] = deck.map((roleId, i) => ({ id: i ? `bot_${i}` : ME, name: `P${i}`, avatar: '🙂', roleId, isAlive: true, isBot: i > 0, elderLives: roleId === 'elder' ? 2 : undefined }));
  let mayorId = electMayorForVillage(players, null, rnd);
  players = players.map((p) => ({ ...p, isMayor: p.id === mayorId }));
  const brain = createAIMatchBrain(players, 'random_dramatic', ME);
  const turned = new Map<string, number>();
  let frenzy = false;
  let sealed = false;
  let known: string[] = [];
  let lastDeathRound = 0;
  const me = () => players.find((p) => p.id === ME)!;
  const mayorNext = () => {
    if (!mayorId) return;
    const c = resolveNextMayorIfNeeded(players, mayorId, rnd);
    mayorId = c.nextMayorId;
    players = players.map((p) => ({ ...p, isMayor: p.id === mayorId }));
  };
  const views = (round: number, night: boolean) => {
    for (const bot of players.filter((p) => p.isBot && p.isAlive)) {
      if (night && !isWolf(bot.roleId)) continue;
      const view = buildSoloView(night ? 'night' : 'vote', { lang: 'vi', round, bot, players, messages: [], brain, mayorId, wolfPupFrenzy: frenzy }, night ? 'werewolf' : undefined);
      judgeBotView(view, bot, players, turned, round, night, deck, fail);
    }
  };
  const finish = (winner: string) => {
    bump(`solo:win:${winner}`);
    const p = me();
    if (rules.didPlayerWin(p, winner) !== sideWon(p, winner)) fail('solo-stats', `${p.roleId} alive=${p.isAlive} winner=${winner} counted as ${rules.didPlayerWin(p, winner) ? 'won' : 'lost'}`);
  };

  for (let round = 1; round <= 60; round++) {
    // ---- night
    views(round, true);
    const prey = players.find((p) => p.isAlive && p.roleId === 'cursed');
    const huntCursed = rnd() < 0.3;
    let actions: any = {};
    for (const step of gm.buildAutoGMNightSchedule(players, round, undefined, ME)) {
      const h = me();
      const mine = h.isAlive && gm.isPlayerAwakeForNightStep(h, step.key, round);
      let act: any = {};
      if (mine) {
        const others = players.filter((p) => p.isAlive && p.id !== ME);
        const t = pick(others)?.id;
        if (step.key === 'werewolf') {
          const food = others.filter((p) => !isWolf(p.roleId));
          if (rnd() < 0.7) act = { wolfTargetId: (huntCursed && prey && prey.id !== ME ? prey.id : pick(food)?.id), ...(frenzy && { secondWolfTargetId: pick(food)?.id }) };
        } else if (step.key === 'seer' && !h.hasUsedPower) act = { seerTargetId: t };
        else if (step.key === 'bodyguard' && !h.hasUsedPower) act = { guardTargetId: pick(players.filter((p) => p.isAlive && !p.protectedLastNight))?.id };
        else if (step.key === 'hunter' && !h.hasUsedPower) act = { hunterTargetId: rnd() < 0.5 ? t : null };
        else if (step.key === 'witch' && !h.hasUsedPower) {
          const dying = rules.getDyingWolfVictimsForWitch(players, actions, frenzy);
          if (!h.hasUsedHeal && dying.length && rnd() < 0.5) act.witchHealTargetId = dying[0];
          if (!h.hasUsedPoison && rules.witchCanPoison(round, n) && rnd() < 0.5) act.witchPoisonTargetId = t;
        } else if (step.key === 'cupid') { const a = pick(players)!; act = { cupidLovers: [a.id, pick(players.filter((p) => p.id !== a.id))!.id] }; }
        else if (step.key === 'doppelganger') act = { doppelgangerTargetId: t };
      } else {
        act = gm.computeAutoGMBotNightStepAction(step.key, players, actions, { round, wolfPupFrenzy: frenzy, humanPlayerId: ME, knownWolfIdsByBotSeer: known, brain });
      }
      actions = { ...actions, ...act };
    }
    if (me().isAlive && isWolf(me().roleId)) Object.assign(actions, gm.fillPackBites(players, ME, actions, { frenzy, claims: brain.publicClaims, rng: rnd }));
    for (const id of [actions.wolfTargetId, actions.secondWolfTargetId]) {
      // the pack's own bots never bite a packmate (by night the new wolf has met them)
      if (id && !(me().isAlive && isWolf(me().roleId)) && isWolf(players.find((p) => p.id === id)!.roleId)) fail('solo-bite-own', `bot pack bit ${id} r${round}`);
    }
    const before = players;
    const night = rules.resolveNightActions(players, actions, { wolfPupTriggered: frenzy, roundNumber: round, elderSealActive: sealed });
    players = night.updatedPlayers;
    noteCursedBites(before, players, round);
    const exp = nightOracle(before, actions, round, frenzy, sealed);
    const d = diff(exp, players);
    if (d) fail(`solo-night:${d.match(/\((\w+)\)\.(\w+)/)?.slice(1).join('.')}`, d);
    judgeKillers(night.result, before, fail);
    const look = night.result.seerInspection;
    if (look && look.isWerewolf !== isWolf(before.find((p) => p.id === look.playerId)!.roleId)) fail('solo-seer', `look at ${look.playerId} said wolf=${look.isWerewolf} r${round}`);
    before.forEach((b, i) => { if (b.roleId === 'cursed' && exp[i].roleId === 'werewolf') { turned.set(b.id, round); bump('solo:cursed-turned'); } });
    if (look?.isWerewolf && !known.includes(look.playerId)) known = [...known, look.playerId];
    frenzy = Boolean(night.result.wolfPupTriggeredNextNight);
    if (frenzy !== fellAs(before, exp, 'wolf_pup')) fail('solo-frenzy', `night r${round} ${roster(players)}`);
    if (before.some((p, i) => p.isAlive && !exp[i].isAlive)) lastDeathRound = round;
    mayorNext();
    let got = rules.checkWinCondition(players).winner;
    let due = winnerOracle(exp, null);
    if (due !== got) fail(`solo-win-dawn:${due}->${got}`, `r${round} ${roster(players)}`);
    if (got) return finish(got);

    // ---- day: talk, then the vote
    views(round, false);
    let votes: any[] = gm.computeSmartBotDayVotes(botEyes(players, round), known, null, null, brain, { currentVotes: [], mayorId, round }).filter((v: any) => v.voterId !== ME);
    if (me().isAlive) {
      const t = rnd() < 0.1 ? BLANK : pick(players.filter((p) => p.isAlive && p.id !== ME))?.id;
      if (t) votes = [...votes, { voterId: ME, targetId: t }];
    }
    if (rnd() < 0.08) votes = []; // a silent day, for the quiet draw
    const tally = tallyVotesWithMayor(votes, mayorId);
    const r = duskOracle(players, votes, mayorId, sealed, fail);
    const lynched = tally.isTie || !tally.targetId ? null : tally.targetId;
    if (lynched !== r.lynched) fail('solo-lynch', `referee ${r.lynched} game ${lynched}`);
    if (lynched) {
      const beforeDay = players;
      const day = rules.applyDayLynch(players, lynched, { elderSealActive: sealed });
      players = day.updatedPlayers;
      if (day.elderLynchedPenalty) sealed = true;
      if (Boolean(day.wolfPupTriggeredNextNight) !== fellAs(beforeDay, r.ps, 'wolf_pup')) fail('solo-frenzy', `hanging r${round}`);
      if (Boolean(day.elderLynchedPenalty) !== (beforeDay.find((p) => p.id === lynched)!.roleId === 'elder')) fail('solo-seal', `hanging r${round}`);
      frenzy = Boolean(day.wolfPupTriggeredNextNight || frenzy);
      lastDeathRound = round;
      mayorNext();
      got = rules.checkWinCondition(players, lynched).winner;
    } else {
      got = rules.checkWinCondition(players, undefined, { quietRounds: round - lastDeathRound }).winner;
    }
    const d2 = diff(r.ps, players);
    if (d2) fail(`solo-dusk:${d2.match(/\((\w+)\)\.(\w+)/)?.slice(1).join('.')}`, d2);
    due = winnerOracle(r.ps, r.lynched, round - lastDeathRound);
    if (due !== got) fail(`solo-win-dusk:${due}->${got}`, `r${round} ${roster(players)}`);
    if (got) return finish(got);
  }
  fail('solo-stuck', roster(players));
}

/** Fixed seeds; every kind of mistake is reported once, with the first seed that shows it. */
function referee(name: string, count: number, run: (seed: number, fail: Report) => void) {
  const from = Number(process.env.REFEREE_FROM || 1);
  const found = new Map<string, { n: number; first: string }>();
  const random = Math.random;
  try {
    for (let seed = from; seed < from + count; seed++) {
      const fail: Report = (key, msg) => {
        const f = found.get(key);
        if (f) f.n++;
        else found.set(key, { n: 1, first: `seed ${seed}: ${msg.slice(0, 500)}` });
      };
      try {
        run(seed, fail);
      } catch (e) {
        fail(`throw:${(e as Error).message.slice(0, 80)}`, (e as Error).stack!.split('\n').slice(0, 5).join(' | '));
      }
    }
  } finally {
    Math.random = random;
  }
  const lines = [...found].map(([k, v]) => `${k} x${v.n} (${v.first})`);
  if (process.env.REFEREE_ONLINE || process.env.REFEREE_SOLO) console.log(name, count, 'from', from, JSON.stringify(stats));
  assert.deepEqual(lines, []);
}

test('referee: random Online matches end exactly when the rules say, and every reader of a role agrees', () => {
  referee('online', Number(process.env.REFEREE_ONLINE || 500), runOnline);
});

test('referee: random Solo matches end exactly when the rules say, and every reader of a role agrees', () => {
  referee('solo', Number(process.env.REFEREE_SOLO || 2000), runSolo);
});

// ---- the owner's table (27/12): a bitten Cursed makes it two Wolves to one Villager ----
test('Online: the bite that turns the Cursed into the second Wolf of three ends the match at dawn, with no vote', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['h0', 'h1', 'h2', 'h3'];
  for (const id of ids) assert.ok(mgr.createOrJoinRoom('OWNER', { id, name: id, avatar: '🙂', elo: 1000 }, { villageSize: 4 }).ok);
  let t = 1_700_000_000_000;
  assert.ok(startPast(mgr, 'OWNER', 'h0', { now: t, customRoles: { h0: 'cursed', h1: 'werewolf', h2: 'villager', h3: 'villager' } }).ok);
  const m = () => mgr.getMatchState('OWNER')!;
  const tick = () => mgr.tickRoom('OWNER', (t = Math.max(t, m().phaseEndsAt) + 1));
  while (m().phase === 'night') tick();
  tick(); // the talk ends
  for (const id of ids) mgr.castVote('OWNER', id, 'h3', t);
  tick();
  while (m().phase !== 'night') tick();
  while (m().phase === 'night') {
    if (m().nightSchedule[m().nightStepIndex].key === 'werewolf') assert.ok(mgr.submitNightAction('OWNER', 'h1', { actionType: 'wolf_bite', targetId: 'h0' }, t).ok);
    tick();
  }
  assert.equal(m().phase, 'game_over');
  assert.equal(m().gameResult?.winner, 'werewolves');
  assert.equal(m().gameOverAfter, 'dawn');
  assert.deepEqual(m().gameResult?.turnedCursedIds, ['h0']);
});

test('Solo and Moderator: the same night, through the two calls both modes make, is a Werewolf win', () => {
  const p = (id: string, roleId: RoleId): Player => ({ id, name: id, avatar: '🙂', roleId, isAlive: true });
  const { updatedPlayers } = rules.resolveNightActions([p('me', 'cursed'), p('w', 'werewolf'), p('v', 'villager')], { wolfTargetId: 'me' }, { roundNumber: 2 });
  assert.equal(rules.checkWinCondition(updatedPlayers).winner, 'werewolves');
});

test('Online: the Doppelganger who takes over Cupid is not shown the couple it never drew', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'];
  for (const id of ids) assert.ok(mgr.createOrJoinRoom('HEIR', { id, name: id, avatar: '🙂', elo: 1000 }, { villageSize: 8 }).ok);
  let t = 1_700_000_000_000;
  const customRoles = { h0: 'doppelganger', h1: 'cupid', h2: 'werewolf', h3: 'villager', h4: 'villager', h5: 'villager', h6: 'villager', h7: 'werewolf' } as const;
  assert.ok(startPast(mgr, 'HEIR', 'h0', { now: t, customRoles: { ...customRoles } }).ok);
  const m = () => mgr.getMatchState('HEIR')!;
  while (m().phase === 'night') {
    const key = m().nightSchedule[m().nightStepIndex].key;
    if (key === 'doppelganger') assert.ok(mgr.submitNightAction('HEIR', 'h0', { actionType: 'doppelganger_pick', targetId: 'h1' }, t).ok);
    if (key === 'cupid') assert.ok(mgr.submitNightAction('HEIR', 'h1', { actionType: 'cupid_link', targetId: 'h3', secondTargetId: 'h4' }, t).ok);
    if (key === 'werewolf') assert.ok(mgr.submitNightAction('HEIR', 'h2', { actionType: 'wolf_bite', targetId: 'h1' }, t).ok);
    mgr.tickRoom('HEIR', (t = Math.max(t, m().phaseEndsAt) + 1));
  }
  assert.equal(m().players[0].roleId, 'cupid');
  const view = mgr.getMatchViewForUser('HEIR', 'h0', t)!;
  assert.deepEqual(view.players.filter((p) => p.loverId).map((p) => p.id), []);
});
