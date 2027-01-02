// Solo's side of the bots' table: the same turn-taking and jobs as Online (botTable.ts, botRun.ts), with the tab's own
// match in place of the server's. App hands in how to read and change it.
import { ASKERS, askers, ballotAsks, dayLimit, headBallot, isBigTable } from './bigTable.ts';
import type { AskFor } from './botRun.ts';
import { soloLeft, buildSoloView, soloAiOn } from './soloAi.ts';
import { plainName, saidWolves, type BotAct, type BotAiDecision, type BotAiView } from './botAi.ts';
import { casualNames, scriptedLine, shortNames, styleLine, typingMs } from './botVoice.ts';
import { parseClaim } from './claims.ts';
import { ROLES } from './roles.ts';
import { emitSoloTyping, type BotMinds } from './botMind.ts';
import { dayByBrain, dayPending, dueTurns, runDayTurn } from './botDay.ts';
import { matchBallots, matchHangs, pickReactors, runAfterTalk } from './afterMatch.ts';
import { memoryLine, oldTalkOnly, tellsStory, type PastMemory } from './oldFriends.ts';
import type { MatchStory } from './matchStory.ts';
import { blindBallot, dressView, lateLine, personaIn, runTableJob, type BotRoom, type LiveTable } from './botRun.ts';
import { newTable, type TableState, tableAsk, tableDue, tableHurry, tableNote, tablePending, tableSync, stances, type Why } from './botTable.ts';
import { hearClaim, type AIMatchBrain, type ScheduledBotBeat } from './smartAI.ts';
import type { ChatMessage, Language, Phase, Player, RoleId } from '../types/game.ts';

export interface SoloHost {
  /** The bot's head holds its ballot back: its stock pick is off. */
  hold?(botId: string): void;
  matchId(): number;
  round(): number;
  lang(): Language;
  phase(): Phase;
  players(): Player[];
  messages(): ChatMessage[];
  votes(): Array<{ voterId: string; targetId: string }>;
  brain(): AIMatchBrain | null;
  mayorId(): string | null;
  /** The roles as dealt at the start of the match. */
  deck?(): RoleId[];
  /** Whom the rule-based vote would pick for this bot right now. */
  lean?(botId: string): string | undefined;
  /** The bot's own secret night actions of the night just ended. */
  mem(botId: string): string[] | undefined;
  dayStartedAt(): number;
  /** When the running phase ends (0 = unknown). */
  endsAt(): number;
  /** The day clock stands still (chat or notebook open) while the table goes on. */
  held?(): boolean;
  /** The village's powers are gone (the Elder was hanged). */
  sealed?(): boolean;
  /** The ballot is being read out: the day is over for the bots although the phase has not moved on. */
  closed?(): boolean;
  minds(): BotMinds;
  post(msg: ChatMessage): void;
  vote(botId: string, target: string): boolean;
  ask(view: BotAiView, replyN?: number): Promise<BotAiDecision | null>;
  /** How many answers to the player this round had before this one (the server holds the limit). */
  replyNth(): number;
  act(botId: string, act: BotAct | null | undefined, text: string): void;
  /** Waits, not counting time under the pause menu. */
  sleep(ms: number): Promise<void>;
}

/** Calls a Solo match on a big table gives its own talk: ballots, night moves and what the bots say unasked. */
export const SOLO_CAP = 450;
/** And what it gives the person for what they are waiting for: a purse of its own, so neither can empty the other. */
export const PERSON_CAP = 160;
const isDay = (p: Phase) => p === 'day_discussion' || p === 'day_voting';
/** How long the line about an earlier match waits for the model before the ready one is said. */
const GREET_WAIT_MS = 9000;
/** How long that line lets somebody who typed be answered first. */
const ANSWER_WAIT_MS = 18_000;

export function createSoloTable(h: SoloHost) {
  /** A claim counts for the scripted heads once its line is up: lined up, it may still be too late to be said. */
  const claiming = new Map<string, RoleId>();
  const post = (msg: ChatMessage): void => {
    const role = /^bot_(claim|seed)/.test(msg.id) ? claiming.get(msg.senderId) : undefined;
    const brain = h.brain();
    if (role && brain) hearClaim(brain, msg.senderId, role);
    h.post(msg);
  };
  /** The day now running, or null outside it. */
  /** A bot Seer's real checks; undefined for every other role. */
  const checks = (id: string) => {
    const seen = h.players().find((p) => p.id === id)?.roleId === 'seer' ? h.brain()?.seerChecksByBot[id] ?? {} : undefined;
    return seen && Object.entries(seen).map(([target, v]) => ({ id: target, wolf: v === 'wolf' }));
  };

  const live = (): LiveTable | null => {
    const phase = h.phase();
    // a line still being typed when the verdict is read is dropped, as Online does behind its gate
    if (!isDay(phase) || h.closed?.()) return null;
    const minds = h.minds();
    const id = (minds.id ??= Math.random().toString(36).slice(2, 10));
    const table = (minds.table ??= newTable());
    const players = h.players();
    return {
      matchKey: id,
      day: h.round(),
      en: h.lang() === 'en',
      phase: phase as LiveTable['phase'],
      // a clock standing still is no deadline: no last call and no hurried typing against it
      endsAt: h.held?.() ? 0 : h.endsAt(),
      held: h.held?.() ?? false,
      sealed: h.sealed?.() ?? false,
      dayStartedAt: h.dayStartedAt(),
      minds,
      table,
      seats: players.map((p) => ({ id: p.id, name: plainName(p.name), alive: p.isAlive, bot: Boolean(p.isBot) })),
      votes: h.votes(),
      checks,
      chat: h
        .messages()
        .filter((m) => !m.isSystem && !m.isGhost && !m.isWolf)
        .map((m) => ({ id: m.id, senderId: m.senderId, text: m.text, at: m.timestamp })),
      lean: h.lean,
      view: (kind, botId) => {
        const bot = h.players().find((p) => p.id === botId && p.isBot && p.isAlive);
        if (!bot) return null;
        return buildSoloView(kind, {
          lang: h.lang(),
          round: h.round(),
          bot,
          players: h.players(),
          messages: h.messages(),
          brain: h.brain(),
          mayorId: h.mayorId(),
          deck: h.deck?.(),
          votes: h.votes(),
          mem: h.mem(botId),
          phase: phase as LiveTable['phase'],
          since: h.dayStartedAt(),
        });
      },
      post: (botId, line, msgId) => {
        const bot = h.players().find((p) => p.id === botId)!;
        post({ id: msgId, senderId: botId, senderName: bot.name, text: h.lang() === 'en' ? (line.en ?? line.vi) : line.vi, timestamp: Date.now() });
      },
      vote: h.vote,
    };
  };

  /** A person still waits and the day is over (or the speaker is gone): any living bot says something small. */
  const answerLate = (): void => {
    const bots = h.players().filter((p) => p.isBot && p.isAlive);
    if (!bots.length || h.phase() === 'game_over') return;
    const table = h.minds().table;
    const late = lateLine(bots.map((b) => b.name), h.messages().slice(-10).map((m) => m.text), Math.random, table?.used ?? []);
    if (!late) return;
    const { at, line } = late;
    if (table) table.used = [...(table.used ?? []), (line as { key?: string }).key ?? line.vi];
    h.post({ id: `bot_reply_late_${Date.now().toString(36)}_${bots[at].id}`, senderId: bots[at].id, senderName: bots[at].name, text: h.lang() === 'en' ? line.en ?? line.vi : line.vi, timestamp: Date.now() });
  };

  /**
   * Solo has no cap per match, only a day's allowance per network: a big table gives itself two, each handed out a day
   * at a time. `table.spent` counts every call, `table.waited` those a person was waiting for.
   */
  const within = (what: AskFor, person?: boolean): boolean => {
    const seats = h.players().length;
    if (!isBigTable(seats) || what === 'vote') return true;
    const table = (h.minds().table ??= newTable());
    const bots = h.players().filter((p) => p.isBot && p.isAlive).length;
    const limit = (cap: number) => dayLimit({ cap, seats, day: h.round(), what: person ? 'owed' : what, ballotsDue: h.phase() === 'day_discussion' ? (byBrain() ? bots : Math.min(ASKERS, bots)) : 0 });
    // the network's own ceiling is the narrower cap once it is near (the server says what is left of it)
    const net = soloLeft();
    const [own, waited] = [ownSpent(table), table.waited ?? 0];
    if (person) return waited < limit(Math.min(PERSON_CAP, waited + (net?.all ?? Infinity)));
    return own < limit(Math.min(SOLO_CAP, own + ((what === 'owed' ? net?.all : net?.idle) ?? Infinity)));
  };
  /** Night moves are asked outside the table: four a day are set aside for them. */
  const ownSpent = (t: TableState): number => (t.spent ?? 0) - (t.waited ?? 0) + 4 * h.round();
  const spend = (what: AskFor, person?: boolean): boolean => {
    if (!within(what, person)) return false;
    if (!isBigTable(h.players().length)) return true;
    const table = h.minds().table!;
    table.spent = (table.spent ?? 0) + 1;
    if (person) table.waited = (table.waited ?? 0) + 1;
    return true;
  };

  const room = (matchId: number, round: number): BotRoom => ({
    late: () => {
      if (h.matchId() === matchId) answerLate();
    },
    now: () => Date.now(),
    rng: () => Math.random(),
    sleep: h.sleep,
    typing: emitSoloTyping,
    keep: (fn) => {
      if (h.matchId() === matchId) fn(h.minds());
    },
    act: h.act,
    ask: (view, what, person) => (soloAiOn() && spend(what, person) ? h.ask(view, what === 'owed' ? h.replyNth() : undefined) : Promise.resolve(null)),
    dry: (what) => soloAiOn() && !within(what),
    live: (fn) => {
      const s = h.matchId() === matchId && h.round() === round ? live() : null;
      return s ? fn(s) : undefined;
    },
    hold: (botId) => h.hold?.(botId),
    claim: (botId, why) => {
      if (why.claim) claiming.set(botId, why.claim);
      // a caught Wolf is claimed by the table's own turn (botRun.ts); any other claim is written here
      if (!why.claim || parseClaim(why.vi, botId, h.players(), 'seer').wolves.length) return true;
      void sayClaim(matchId, round, botId, why.claim, why.about);
      return false;
    },
  });

  /** The script only chose who claims what. The words are the bot's own, or a ready line in its own voice. */
  const sayClaim = async (matchId: number, round: number, botId: string, role: RoleId, about?: string): Promise<void> => {
    const now = () => (h.matchId() === matchId && h.round() === round ? live() : null);
    const s = now();
    const view = s?.view('chat', botId);
    if (!s || !view) return;
    dressView(view, s, botId);
    const names = s.seats.map((p) => plainName(p.name));
    const full = s.seats.find((p) => p.id === about)?.name;
    const who = full && (shortNames(names, h.lang() === 'en').get(full) ?? full);
    const label = ROLES[role].name;
    delete view.replyTo;
    delete view.defend;
    delete view.event;
    delete view.hitBy;
    view.intent = who
      ? { vi: `Nói ra rằng bạn là ${label.vi}, đã soi «${who}» và thấy là Dân.`, en: `Say that you are the ${label.en}, that you checked «${who}» and found a Villager.` }
      : { vi: `Khai rằng bạn là ${label.vi} để làng đừng treo bạn.`, en: `Claim that you are the ${label.en} so the village does not hang you.` };
    const d = soloAiOn() ? await h.ask(view) : null;
    const written = d?.kind === 'chat' && d.vi ? d : null;
    // it has to be heard as the claim it is, about that seat, and accuse nobody the script did not
    const read = written && parseClaim(written.vi!, botId, s.seats);
    const own = read && read.role === role && !read.wolves.length && (!about || read.goods.includes(about)) && read.goods.every((id) => id === about) ? written : null;
    const t = now();
    if (!t) return;
    const persona = personaIn(t, botId);
    const line = own
      ? { vi: styleLine(casualNames(own.vi!, names, undefined, h.lang() === 'en'), persona, names), en: own.en }
      : scriptedLine(who ? 'goodClaim' : 'roleClaim', { persona, name: who ?? label.vi });
    const en = who ? line.en : line.en?.replace(label.vi, label.en);
    const ms = typingMs(line.vi!, persona);
    emitSoloTyping({ playerId: botId, channel: 'main', ms });
    await h.sleep(ms);
    const bot = h.players().find((p) => p.id === botId && p.isAlive);
    if (!now() || !bot) return;
    post({ id: `bot_claim${own ? '' : '_can'}_${Date.now().toString(36)}_${botId}`, senderId: botId, senderName: bot.name, text: h.lang() === 'en' ? (en ?? line.vi!) : line.vi!, timestamp: Date.now() });
  };

  /**
   * "Người quen": as day 1 opens, one bot brings up an earlier match, in a place of its own, so it is certain to be
   * heard. The model words it; a ready line stands in when it is late, off or off the subject. Never a ballot reason.
   */
  let greeted = -1;
  let greeting = -1;
  const greet = async (matchId: number, botId: string, memory: PastMemory): Promise<void> => {
    const now = () => (h.matchId() === matchId && h.round() === 1 ? live() : null);
    try {
      const s = now();
      const view = s?.view('chat', botId);
      const person = s?.seats.find((p) => !p.bot);
      if (!s || !view || !person) return;
      dressView(view, s, botId);
      view.oldFriend = { ...memory, player: person.id };
      view.intent = { vi: 'Nhắc lại chuyện ván trước (ở dưới).', en: 'Bring up the old match (below).' };
      emitSoloTyping({ playerId: botId, channel: 'main', ms: GREET_WAIT_MS });
      const d = soloAiOn() ? await Promise.race([room(matchId, 1).ask(view, 'chatter').catch(() => null), h.sleep(GREET_WAIT_MS).then(() => null)]) : null;
      const t = now();
      if (!t) return;
      const names = t.seats.map((p) => plainName(p.name));
      const persona = personaIn(t, botId);
      const them = shortNames(names, h.lang() === 'en').get(plainName(person.name)) ?? plainName(person.name);
      const said = d?.kind === 'chat' && d.vi ? casualNames(d.vi, names, undefined, h.lang() === 'en') : '';
      // the model's line stands only if it tells this very story: a vague one does not read as remembering
      const raw = said && tellsStory(said, memory.code, them, persona.xung) && oldTalkOnly(said, true) && !parseClaim(said, botId, t.seats).role ? { vi: said, en: d!.kind === 'chat' ? d!.en : undefined } : memoryLine(memory, persona.xung, them, Math.random);
      const vi = styleLine(raw.vi!, persona, names);
      const ms = Math.min(typingMs(vi, persona), 4000);
      emitSoloTyping({ playerId: botId, channel: 'main', ms });
      await h.sleep(ms);
      // somebody who typed meanwhile is answered first
      for (let u = now(); u && waits(u); u = now()) await h.sleep(500);
      const bot = h.players().find((p) => p.id === botId && p.isAlive);
      if (!now() || !bot) return;
      // "_can": it argues nothing, so nobody spends a call weighing it
      h.post({ id: `bot_old_can_${Date.now().toString(36)}_${botId}`, senderId: botId, senderName: bot.name, text: h.lang() === 'en' ? (raw.en ?? vi) : vi, timestamp: Date.now() });
    } finally {
      if (greeting === matchId) greeting = -1;
    }
  };
  /** What the person typed today. */
  const typed = (s: LiveTable) => s.chat.filter((c) => c.at >= s.dayStartedAt && s.seats.some((p) => p.id === c.senderId && !p.bot));
  /** The person spoke and no bot has said anything since; a reply that never comes is given up on. */
  const waits = (s: LiveTable) => {
    const last = typed(s).at(-1);
    return Boolean(last && Date.now() - last.at < ANSWER_WAIT_MS && !s.chat.some((c) => c.at > last.at && s.seats.some((p) => p.id === c.senderId && p.bot)));
  };

  /**
   * Asked for before the day is on screen (a claim at dawn): put on the list at the first look. The list is kept with
   * the match, and a claim stays on it until it has been heard: a reload loses neither the schedule nor a line that
   * was still being written.
   */
  const due = () => (h.minds().due ??= []);
  /** Already on the table of this tab (empty again after a reload, so an unheard claim is asked for once more). */
  const handed = new WeakSet<object>();

  /**
   * What the rule-based script wants said at dawn or on the gallows: only who claims what. None of its sentences is
   * said, and a vouch without a claim is not made at all.
   */
  const seeds = (beats: ScheduledBotBeat[], spreadMs: number): void => {
    // drawn whether or not anybody claims, so a Seer's day looks like any other until it speaks
    const spread = Math.random() * spreadMs;
    for (const b of beats) {
      if (!b.claimedRole) continue;
      const checks = Object.entries(h.brain()?.seerChecksByBot[b.speakerId] ?? {}).filter(([id]) => h.players().some((p) => p.id === id && p.isAlive));
      // a gallows defence carries no target: the Seer's own book says what it can show
      const target = b.targetId ?? (b.claimedRole === 'seer' ? (checks.find(([, r]) => r === 'wolf') ?? checks[0])?.[0] : undefined);
      const wolf = b.claimedRole === 'seer' && (b.checkResult ?? checks.find(([id]) => id === target)?.[1]) === 'wolf';
      const name = plainName(h.players().find((p) => p.id === target)?.name ?? '');
      const why: Why = { t: 'seed', claim: b.claimedRole, vi: wolf ? `Tôi là Tiên Tri, ${name} là Ma Sói` : '', ...(b.claimedRole === 'seer' && !wolf && target ? { about: target } : {}) };
      due().push({ round: h.round(), botId: b.speakerId, why, at: Date.now() + b.delayMs + spread, ...(b.answers ? { after: b.answers } : {}) });
    }
  };

  /** A Wolf's claim nobody got to read leaves no trace: no later line revives it, and the pack may weigh one again. */
  const forgetUnsaid = (): void => {
    const minds = h.minds();
    if (minds.due) minds.due = minds.due.filter((w) => !w.after);
    const brain = h.brain();
    const wolves = new Set(h.players().filter((p) => p.roleId === 'werewolf' || p.roleId === 'wolf_pup').map((p) => p.id));
    const theirs = (c: { speakerId: string; claimedRole?: RoleId }) => c.claimedRole === 'seer' && wolves.has(c.speakerId);
    if (!brain?.publicClaims.some((c) => c.unheard && theirs(c))) return;
    brain.publicClaims = brain.publicClaims.filter((c) => !(c.unheard && theirs(c)));
    brain.wolfBluffPlan.hasClaimed = brain.publicClaims.some(theirs);
  };

  /** The day is played by the bots' own heads (botDay.ts): AI on, and a table this is written for. */
  const byBrain = (): boolean => soloAiOn() && dayByBrain();

  /** Shows the table what has happened and starts what is due. Call it every few hundred ms while the day runs. */
  const tick = (): void => {
    const s = live();
    if (!s) {
      const t = h.minds().table;
      // the day is over: whoever was still owed an answer gets a small one
      if (t && tableSync(t, { now: Date.now(), matchKey: '', day: 0, phase: h.phase(), endsAt: 0, seats: [], chat: [], dayStartedAt: 0, votes: [], minds: h.minds(), rng: Math.random })) answerLate();
      if (h.phase() === 'night') forgetUnsaid();
      return;
    }
    const matchId = h.matchId();
    if (!byBrain() && greeted !== matchId && s.day === 1 && s.phase === 'day_discussion' && !s.minds.mentioned?.length) {
      const seatOf = (name: string) => s.seats.find((p) => p.bot && p.alive && p.name === name)?.id;
      const memory = s.minds.friends?.find((f) => seatOf(f.name));
      if (memory) {
        greeted = greeting = matchId;
        const botId = seatOf(memory.name)!;
        s.minds.mentioned = [botId];
        void greet(matchId, botId, memory);
      }
    }
    // the table keeps its own talk until the old story is told; somebody who typed is not kept waiting
    if (greeting === matchId && !typed(s).length) return;
    const now = Date.now();
    tableSync(s.table, {
      now,
      matchKey: s.matchKey,
      en: s.en,
      day: s.day,
      phase: s.phase,
      endsAt: s.endsAt,
      held: s.held,
      sealed: s.sealed,
      seats: s.seats,
      chat: s.chat,
      dayStartedAt: s.dayStartedAt,
      votes: s.votes,
      minds: s.minds,
      checks,
      rng: Math.random,
    });
    // nothing is left for a head to answer, or the table would never be done
    if (!byBrain() && h.minds().talk) h.minds().talk!.queue = [];
    if (byBrain()) {
      // the table is only read for what was claimed out loud and thrown: dueTurns takes those, no prepared line is said
      // (what was thrown waits in the tab's own list: handed to the table first, or it never reaches a head)
      for (const w of due()) if (w.round === s.day && w.why.t === 'hit') tableAsk(s.table, w.botId, w.why, w.at);
      s.minds.due = [];
      const own = room(h.matchId(), h.round());
      for (const turn of dueTurns(s, now)) void runDayTurn(own, turn);
      return;
    }
    // a claim joins the table only when its time comes: a seat holding one must not sit out the small talk before it
    // a counter-claim waits until the claim it argues with has been posted, then as long as reading it takes
    for (const w of due()) if (w.after && w.round === s.day && h.brain()?.publicClaims.some((c) => c.speakerId === w.after && c.claimedRole === 'seer' && !c.unheard)) (w.at = Math.max(w.at, now + 3000 + Math.random() * 2000)), delete w.after;
    const early = (w: { why: Why; at: number; after?: string }) => Boolean(w.after) || w.why.t === 'seed' && w.at > now;
    const unheard = ({ botId, why }: { botId: string; why: Why }) => why.t === 'seed' && Boolean(why.claim) && !s.table.claims.some((c) => c.by === botId && c.role === why.claim);
    for (const w of due()) if (w.round === s.day && !early(w) && !handed.has(w)) handed.add(w), tableAsk(s.table, w.botId, w.why, w.at);
    s.minds.due = due().filter((w) => w.round > s.day || (w.round === s.day && (early(w) || unheard(w))));
    const r = room(h.matchId(), h.round());
    for (const job of tableDue(s.table, now)) void runTableJob(r, job);
  };

  let talkedAfter = -1;
  /** The result is up: two or three bots react to the roles coming out (afterMatch.ts). AI only, once a match. */
  const after = (winner: string, story: MatchStory | null): void => {
    const matchId = h.matchId();
    if (!soloAiOn() || talkedAfter === matchId) return;
    talkedAfter = matchId;
    const players = h.players();
    const accused: Record<string, string[]> = {};
    const seats = players.map((p) => ({ id: p.id, name: plainName(p.name), alive: p.isAlive, bot: Boolean(p.isBot) }));
    for (const c of h.messages()) if (!c.isSystem) (accused[c.senderId] ??= []).push(...stances(c.text, seats).against.map((x) => x.id));
    const picks = pickReactors({ players, story, winner, accused, trusts: Object.fromEntries(Object.entries(h.minds().minds).map(([id, m]) => [id, m.trusts])) });
    const on = () => h.matchId() === matchId && h.phase() === 'game_over';
    const bot = (id: string) => h.players().find((p) => p.id === id);
    void runAfterTalk(
      {
        view: (botId) => {
          const me = bot(botId);
          const pick = picks.find((x) => x.botId === botId);
          if (!on() || !me || !pick) return null;
          const view = buildSoloView('chat', { lang: h.lang(), round: h.round(), bot: me, players: h.players(), messages: h.messages(), brain: h.brain() });
          view.book = h.minds().minds[botId]?.book;
          view.nights = h.minds().minds[botId]?.nights;
          view.after = { hook: pick.hook, winner, roles: Object.fromEntries(h.players().map((p) => [p.id, p.roleId])), ballots: matchBallots(story, h.players()), hangs: matchHangs(story, h.players()) };
          return view;
        },
        name: (id) => plainName(bot(id)?.name ?? ''),
        theirs: () => h.messages().filter((m) => !m.isSystem && !bot(m.senderId)?.isBot).map((m) => m.text),
        ask: (view) => h.ask(view),
        typing: (playerId, ms) => emitSoloTyping({ playerId, channel: 'main', ms }),
        post: (botId, line) => h.post({ id: `bot_after_${matchId}_${botId}`, senderId: botId, senderName: bot(botId)!.name, text: h.lang() === 'en' ? line.en : line.vi, timestamp: Date.now() }),
        sleep: h.sleep,
        now: () => Date.now(),
        rng: () => Math.random(),
      },
      picks
    );
  };

  return {
    tick,
    after,
    seeds,
    ask(botId: string, why: Why, delayMs: number): void {
      due().push({ round: h.round(), botId, why, at: Date.now() + delayMs });
    },
    /** Somebody still has an argument to weigh or a person to answer. */
    pending: (): boolean => Boolean(h.minds().table && tablePending(h.minds().table!)) || dayPending({ minds: h.minds() }),
    byBrain,
    /** A bot's slot to vote on such a day: what it says goes out, and the ballot it chose comes back. */
    ballot: (botId: string): Promise<string | undefined> => runDayTurn(room(h.matchId(), h.round()), { botId, why: 'vote', at: Date.now() }),
    /** Some head is still thinking, or has written a line that is not up yet. */
    writing: (): boolean => {
      const talk = h.minds().talk;
      return Boolean(talk && (talk.typed?.length || Object.values(talk.busy).some((r) => r.asking)));
    },
    /** The player ends the vote: whatever is waiting to be weighed is weighed now. */
    hurry: (): void => {
      if (h.minds().talk) h.minds().talk!.hurried = true;
      const t = h.minds().table;
      if (!t) return;
      t.hurried = true;
      tick();
      tableHurry(t, Date.now());
    },
    /** A scripted gallows claim is this bot's defence: the table does not add a second one. */
    defended(botId: string): void {
      h.minds().table?.defended.push(botId);
    },
    /** A bot's view with its head, for the ballot App casts on its own schedule. */
    dress(view: BotAiView, botId: string): BotAiView {
      const minds = h.minds();
      const s = live();
      const seats = h.players().map((p) => ({ id: p.id, name: plainName(p.name), alive: p.isAlive, bot: Boolean(p.isBot) }));
      return blindBallot(s ? dressView(view, s, botId) : dressView(view, { minds, table: (minds.table ??= newTable()), seats, votes: h.votes(), matchKey: minds.id ?? '' }, botId));
    },
    /** How a bot's ballot is made today: by the model, or (a big table's others) out of its own head. */
    turn(botId: string): { ask: boolean; head?: string } {
      const players = h.players();
      if (!isBigTable(players.length)) return { ask: true };
      const minds = h.minds();
      const table = (minds.table ??= newTable());
      const n = ballotAsks(Math.min(SOLO_CAP, ownSpent(table) + (soloLeft()?.all ?? Infinity)), players.length, h.round(), ownSpent(table));
      const s = live();
      if (s && askers(s, 'vote', n).includes(botId)) {
        table.spent = (table.spent ?? 0) + 1;
        return { ask: true };
      }
      const bot = players.find((p) => p.id === botId)!;
      const seen = checks(botId);
      if (seen?.some((c) => c.wolf && players.some((p) => p.id === c.id && p.isAlive))) return { ask: false };
      const said = saidWolves({ self: { id: botId }, pinned: table.claims } as never);
      const pack = bot.roleId === 'werewolf' || bot.roleId === 'wolf_pup' ? players.filter((p) => (p.roleId === 'werewolf' || p.roleId === 'wolf_pup') && !said.includes(p.id)).map((p) => p.id) : [];
      return { ask: false, head: headBallot(minds.minds[botId], botId, players.filter((p) => p.isAlive).map((p) => p.id), [bot.loverId ?? '', ...pack, ...(seen?.filter((c) => !c.wolf).map((c) => c.id) ?? [])]) };
    },
    /** Something the whole yard saw (a tomato, a dance). */
    note(what: string): void {
      const t = h.minds().table;
      if (t) tableNote(t, what);
    },
  };
}
