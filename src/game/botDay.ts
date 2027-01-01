// The day when each bot has its own head (botBrain.ts). The code is only the referee: who gets a turn and when, one
// line at a time, the clock and the budget. What to say, whether to say anything and whom to vote is the bot's.
import { plainName, mentionsName, BOOK_MAX, type BotAiView, type BotAiDecision } from './botAi.ts';
import { addThought, mindOf } from './botMind.ts';
import { typingMs } from './botVoice.ts';
import { personaOf } from './botPersona.ts';
import { brainOn } from './botBrain.ts';
import type { BotRoom, LiveTable } from './botRun.ts';

export interface DayTurn {
  botId: string;
  /** line: somebody said something that reaches it; free: a quiet table; vote: its slot to vote; last: time is nearly up. */
  why: 'line' | 'free' | 'vote' | 'last';
  from?: string;
  text?: string;
  /** A person is waiting for it. */
  person?: boolean;
  at: number;
}

export interface DayState {
  day: number;
  seen: string[];
  queue: DayTurn[];
  /** Bot -> when its running turn started. */
  busy: Record<string, number>;
  /** Turns each bot has had today. */
  had: Record<string, number>;
  /** When the last line landed, and until when somebody is typing. */
  spoke: number;
  free: number;
  last: string[];
}

// ponytail: rough numbers for how often a table talks; tune them from real matches
const RUNNING = 3;
const PER_BOT = 8;
const QUIET_MS = 7000;
const LAST_MS = 14_000;
const GIVE_UP_MS = 30_000;

/** Whether this table's day is played by the bots' own heads (English tables not yet). */
export const dayByBrain = (en: boolean): boolean => brainOn() && !en;

const seatName = (s: LiveTable, id: string) => plainName(s.seats.find((p) => p.id === id)?.name ?? '?');

const stateOf = (s: LiveTable): DayState => {
  const held = s.minds.talk;
  if (held?.day === s.day) return held;
  const fresh: DayState = { day: s.day, seen: s.chat.filter((c) => c.at < s.dayStartedAt).map((c) => c.id).slice(-60), queue: [], busy: {}, had: {}, spoke: 0, free: 0, last: [] };
  return (s.minds.talk = fresh);
};

/** The turns to start now. Lines not yet heard put their bots in the queue; a quiet table hands somebody the floor. */
export function dueTurns(s: LiveTable, now: number, rng: () => number = Math.random): DayTurn[] {
  const t = stateOf(s);
  const bots = s.seats.filter((p) => p.bot && p.alive);
  if (!t.spoke) t.spoke = now;
  for (const [id, at] of Object.entries(t.busy)) if (now - at > GIVE_UP_MS) delete t.busy[id];
  const least = (list: typeof bots) => [...list].sort((a, b) => (t.had[a.id] ?? 0) - (t.had[b.id] ?? 0) || rng() - 0.5);
  const queue = (turn: DayTurn) => {
    // one waiting turn a bot: it reads the whole chat when its turn comes, and a person's line is never dropped
    const held = t.queue.findIndex((q) => q.botId === turn.botId);
    if (held < 0) t.queue.push(turn);
    else if (turn.person || !t.queue[held].person) t.queue[held] = { ...turn, at: Math.min(turn.at, t.queue[held].at) };
  };

  for (const line of s.chat) {
    if (line.at < s.dayStartedAt || t.seen.includes(line.id)) continue;
    t.seen = [...t.seen.slice(-199), line.id];
    t.spoke = Math.max(t.spoke, now);
    const speaker = s.seats.find((p) => p.id === line.senderId);
    if (!speaker) continue;
    const table = s.seats.map((p) => plainName(p.name));
    const others = bots.filter((b) => b.id !== speaker.id);
    const named = others.filter((b) => mentionsName(line.text, plainName(b.name), table));
    const person = !speaker.bot;
    // Nobody guesses whom a person's words are for: everybody they may concern hears them and decides for itself (named,
    // voting the speaker, or lately talking to them); when that is nobody, somebody or other picks it up
    const before = s.chat.slice(0, s.chat.indexOf(line)).slice(-6);
    const concerned = others.filter(
      (b) => named.includes(b) || (person && (s.votes.some((v) => v.voterId === b.id && v.targetId === speaker.id) || before.some((c) => c.senderId === b.id && mentionsName(c.text, plainName(speaker.name), table))))
    );
    const picked = concerned.length ? concerned : person ? least(others).slice(0, 2) : [];
    for (const [i, b] of picked.slice(0, person ? picked.length : 2).entries()) {
      if (!person && (t.had[b.id] ?? 0) >= PER_BOT) continue;
      queue({ botId: b.id, why: 'line', from: plainName(speaker.name), text: line.text, ...(person ? { person: true } : {}), at: now + (person ? 200 + Math.min(i, 3) * 1500 : 1500 + rng() * 3000) });
    }
  }

  if (s.phase === 'day_voting' && s.endsAt && s.endsAt - now < LAST_MS)
    for (const b of bots) {
      if (t.last.includes(b.id) || s.votes.some((v) => v.voterId === b.id)) continue;
      t.last.push(b.id);
      queue({ botId: b.id, why: 'last', at: now });
    }

  if (!t.queue.length && !Object.keys(t.busy).length && now - t.spoke >= QUIET_MS && t.free < bots.length * 2) {
    const next = least(bots.filter((b) => (t.had[b.id] ?? 0) < PER_BOT))[0];
    if (next) {
      t.free++;
      t.spoke = now;
      queue({ botId: next.id, why: 'free', at: now });
    }
  }

  const due: DayTurn[] = [];
  for (const turn of [...t.queue].sort((a, b) => Number(Boolean(b.person)) - Number(Boolean(a.person)) || a.at - b.at)) {
    if (turn.at > now || t.busy[turn.botId]) continue;
    if (!turn.person && turn.why !== 'last' && Object.keys(t.busy).length >= RUNNING) continue;
    if (!bots.some((b) => b.id === turn.botId)) {
      t.queue.splice(t.queue.indexOf(turn), 1);
      continue;
    }
    t.queue.splice(t.queue.indexOf(turn), 1);
    t.busy[turn.botId] = now;
    t.had[turn.botId] = (t.had[turn.botId] ?? 0) + 1;
    due.push(turn);
  }
  return due;
}

/** When to look at the table again. */
export const nextTurnAt = (s: LiveTable, now: number): number => {
  const t = stateOf(s);
  const soonest = Math.min(...t.queue.map((q) => q.at), t.spoke + QUIET_MS, s.phase === 'day_voting' && s.endsAt ? s.endsAt - LAST_MS : Infinity);
  return Math.max(now + 500, Number.isFinite(soonest) && soonest > now ? soonest : now + 1000);
};

/** Somebody's turn is still running or a person is still waiting for one. */
export const dayPending = (s: Pick<LiveTable, 'minds'>): boolean => Boolean(s.minds.talk && (Object.keys(s.minds.talk.busy).length || s.minds.talk.queue.some((q) => q.person)));

/** What this bot is shown on its turn: its own seat's view, the whole chat, the board, the clock and its notebook. */
export function dayView(s: LiveTable, turn: Pick<DayTurn, 'botId' | 'why' | 'from' | 'text'>, now: number): BotAiView | null {
  const view = s.view('chat', turn.botId);
  if (!view) return null;
  view.turn = { why: turn.why, ...(turn.from ? { from: turn.from, text: turn.text } : {}) };
  view.book = s.minds.minds[turn.botId]?.book;
  view.nights = s.minds.minds[turn.botId]?.nights;
  view.pinned = s.table.claims;
  view.votes = s.votes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  if (s.phase === 'day_voting') view.myVote = s.votes.find((v) => v.voterId === turn.botId)?.targetId ?? null;
  else delete view.myVote;
  if (s.endsAt > now) view.left = Math.round((s.endsAt - now) / 1000);
  return view;
}

/**
 * One turn: ask, post what it said (if anything) once the floor is free, keep its notebook. Returns the ballot it
 * chose on its voting slot, for the caller to cast; on any other turn a changed ballot is cast here.
 */
export async function runDayTurn(room: BotRoom, turn: DayTurn): Promise<string | undefined> {
  try {
    const view = room.live((s) => dayView(s, turn, room.now()));
    if (!view) return;
    const ask = () => room.ask(view, turn.person ? 'owed' : 'chatter', turn.person).catch(() => null) as Promise<Extract<BotAiDecision, { kind: 'chat' }> | null>;
    // one more try while there is time, then silence: no stock line ever stands in for its head
    const d = (await ask()) ?? ((view.left ?? 60) > 10 ? await ask() : null);
    if (!d || d.kind !== 'chat') return;
    if (d.book) room.keep((m) => (mindOf(m, turn.botId).book = d.book!.slice(0, BOOK_MAX)));
    const voting = room.live((s) => s.phase === 'day_voting');
    if (d.think) room.keep((m) => addThought(m, { playerId: turn.botId, day: m.talk?.day ?? 1, when: voting ? 'vote' : 'dawn', think: d.think!, ...(d.vi ? { said: d.vi } : {}) }));
    if (d.vi) {
      const name = room.live((s) => seatName(s, turn.botId));
      const ms = typingMs(d.vi, personaOf(name ?? ''));
      // one at a time: a line waits for the one being typed
      const start = room.live((s) => {
        const t = stateOf(s);
        const from = Math.max(room.now(), t.spoke > room.now() ? t.spoke : 0);
        t.spoke = from + Math.min(ms, 3000);
        return from;
      }) ?? room.now();
      room.typing({ playerId: turn.botId, channel: 'main', ms });
      await room.sleep(start - room.now() + (room.pace?.(Math.min(ms, 3000)) ?? Math.min(ms, 3000)));
      room.live((s) => {
        if (!s.seats.some((p) => p.id === turn.botId && p.alive)) return;
        s.post(turn.botId, { vi: d.vi!, en: d.en }, `bot_${turn.person ? 'reply' : 'talk'}_${s.matchKey}_${s.day}_${room.now().toString(36)}_${turn.botId}`);
      });
      if (d.act) room.act?.(turn.botId, d.act, d.vi);
    }
    const vote = d.vote;
    if (turn.why === 'vote') return vote;
    if (vote) room.live((s) => s.phase === 'day_voting' && s.votes.find((v) => v.voterId === turn.botId)?.targetId !== vote && s.vote(turn.botId, vote));
  } finally {
    room.live((s) => {
      delete s.minds.talk?.busy[turn.botId];
    });
  }
}
