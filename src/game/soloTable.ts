// Solo's side of the bots' table: the same turn-taking and jobs as Online (botTable.ts, botRun.ts), with the tab's own
// match in place of the server's. App hands in how to read and change it.
import { buildSoloView, soloAiOn } from './soloAi.ts';
import { plainName, type BotAct, type BotAiDecision, type BotAiView } from './botAi.ts';
import { emitSoloTyping, type BotMinds } from './botMind.ts';
import { pickReactors, runAfterTalk } from './afterMatch.ts';
import type { MatchStory } from './matchStory.ts';
import { blindBallot, dressView, lateLine, runTableJob, type BotRoom, type LiveTable } from './botRun.ts';
import { newTable, tableAsk, tableDue, tableHurry, tableNote, tablePending, tableSync, type Why } from './botTable.ts';
import { hearClaim, seerClaimsHeard, type AIMatchBrain } from './smartAI.ts';
import type { ChatMessage, Language, Phase, Player } from '../types/game.ts';

export interface SoloHost {
  matchId(): number;
  round(): number;
  lang(): Language;
  phase(): Phase;
  players(): Player[];
  messages(): ChatMessage[];
  votes(): Array<{ voterId: string; targetId: string }>;
  brain(): AIMatchBrain | null;
  mayorId(): string | null;
  /** Whom the rule-based vote would pick for this bot right now. */
  lean?(botId: string): string | undefined;
  /** The bot's own secret night actions of the night just ended. */
  mem(botId: string): string[] | undefined;
  dayStartedAt(): number;
  /** When the running phase ends (0 = unknown). */
  endsAt(): number;
  /** The day clock stands still (chat or notebook open) while the table goes on. */
  held?(): boolean;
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

const isDay = (p: Phase) => p === 'day_discussion' || p === 'day_voting';

export function createSoloTable(h: SoloHost) {
  /** The day now running, or null outside it. */
  /** A bot Seer's real checks; undefined for every other role. */
  const checks = (id: string) => {
    const seen = h.players().find((p) => p.id === id)?.roleId === 'seer' ? h.brain()?.seerChecksByBot[id] ?? {} : undefined;
    return seen && Object.entries(seen).map(([target, v]) => ({ id: target, wolf: v === 'wolf' }));
  };

  const live = (): LiveTable | null => {
    const phase = h.phase();
    if (!isDay(phase)) return null;
    const minds = h.minds();
    const id = (minds.id ??= Math.random().toString(36).slice(2, 10));
    const table = (minds.table ??= newTable());
    const players = h.players();
    return {
      matchKey: id,
      day: h.round(),
      phase: phase as LiveTable['phase'],
      // a clock standing still is no deadline: no last call and no hurried typing against it
      endsAt: h.held?.() ? 0 : h.endsAt(),
      held: h.held?.() ?? false,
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
          votes: h.votes(),
          mem: h.mem(botId),
          phase: phase as LiveTable['phase'],
          since: h.dayStartedAt(),
        });
      },
      post: (botId, line, msgId) => {
        const bot = h.players().find((p) => p.id === botId)!;
        h.post({ id: msgId, senderId: botId, senderName: bot.name, text: h.lang() === 'en' ? (line.en ?? line.vi) : line.vi, timestamp: Date.now() });
      },
      vote: h.vote,
    };
  };

  /** A person still waits and the day is over (or the speaker is gone): any living bot says something small. */
  const answerLate = (): void => {
    const bots = h.players().filter((p) => p.isBot && p.isAlive);
    if (!bots.length || h.phase() === 'game_over') return;
    const { at, line } = lateLine(bots.map((b) => b.name), h.messages().slice(-10).map((m) => m.text), Math.random);
    h.post({ id: `bot_reply_late_${Date.now().toString(36)}_${bots[at].id}`, senderId: bots[at].id, senderName: bots[at].name, text: h.lang() === 'en' ? line.en ?? line.vi : line.vi, timestamp: Date.now() });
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
    ask: (view, what) => (soloAiOn() ? h.ask(view, what === 'owed' ? h.replyNth() : undefined) : Promise.resolve(null)),
    live: (fn) => {
      const s = h.matchId() === matchId && h.round() === round ? live() : null;
      return s ? fn(s) : undefined;
    },
    claim: (botId, why) => {
      const brain = h.brain();
      if (!brain) return true;
      // a reaction to claims that never reached the chat would be made up
      if (why.needs && !seerClaimsHeard(brain, why.needs)) return false;
      if (why.claim) hearClaim(brain, botId, why.claim);
      return true;
    },
  });

  /** Asked for before the day is on screen (a claim at dawn): put on the list at the first look. */
  let waiting: Array<{ matchId: number; round: number; botId: string; why: Why; at: number }> = [];

  /** Shows the table what has happened and starts what is due. Call it every few hundred ms while the day runs. */
  const tick = (): void => {
    const s = live();
    if (!s) {
      const t = h.minds().table;
      // the day is over: whoever was still owed an answer gets a small one
      if (t && tableSync(t, { now: Date.now(), matchKey: '', day: 0, phase: h.phase(), endsAt: 0, seats: [], chat: [], dayStartedAt: 0, votes: [], minds: h.minds(), rng: Math.random })) answerLate();
      return;
    }
    const now = Date.now();
    tableSync(s.table, {
      now,
      matchKey: s.matchKey,
      day: s.day,
      phase: s.phase,
      endsAt: s.endsAt,
      held: s.held,
      seats: s.seats,
      chat: s.chat,
      dayStartedAt: s.dayStartedAt,
      votes: s.votes,
      minds: s.minds,
      checks,
      rng: Math.random,
    });
    for (const w of waiting) if (w.matchId === h.matchId() && w.round === h.round()) tableAsk(s.table, w.botId, w.why, w.at);
    waiting = waiting.filter((w) => w.matchId === h.matchId() && w.round > h.round());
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
    const picks = pickReactors({ players, story, winner, trusts: Object.fromEntries(Object.entries(h.minds().minds).map(([id, m]) => [id, m.trusts])) });
    const on = () => h.matchId() === matchId && h.phase() === 'game_over';
    const bot = (id: string) => h.players().find((p) => p.id === id);
    void runAfterTalk(
      {
        view: (botId) => {
          const me = bot(botId);
          const pick = picks.find((x) => x.botId === botId);
          if (!on() || !me || !pick) return null;
          const view = buildSoloView('chat', { lang: h.lang(), round: h.round(), bot: me, players: h.players(), messages: h.messages() });
          view.after = { hook: pick.hook, winner, roles: Object.fromEntries(h.players().map((p) => [p.id, p.roleId])) };
          return view;
        },
        name: (id) => plainName(bot(id)?.name ?? ''),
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
    ask(botId: string, why: Why, delayMs: number): void {
      waiting.push({ matchId: h.matchId(), round: h.round(), botId, why, at: Date.now() + delayMs });
    },
    /** Somebody still has an argument to weigh or a person to answer. */
    pending: (): boolean => Boolean(h.minds().table && tablePending(h.minds().table!)),
    /** The player ends the vote: whatever is waiting to be weighed is weighed now. */
    hurry: (): void => {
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
    /** Something the whole yard saw (a tomato, a dance). */
    note(what: string): void {
      const t = h.minds().table;
      if (t) tableNote(t, what);
    },
  };
}
