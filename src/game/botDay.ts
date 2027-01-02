// The day when each bot has its own head (botBrain.ts). The code is only the referee: who gets a turn and when, one
// line at a time, the clock and the budget. What to say, whether to say anything and whom to vote is the bot's.
import { plainName, mentionsName, BOOK_MAX, LOW_WAIT_MS, type BotAiView, type BotAiDecision } from './botAi.ts';
import { addSaid, addThought, mindOf } from './botMind.ts';
import { typingMs } from './botVoice.ts';
import { personaOf } from './botPersona.ts';
import { brainOn } from './botBrain.ts';
import { parseClaim } from './claims.ts';
import { A_QUESTION } from './botTable.ts';
import type { BotRoom, LiveTable } from './botRun.ts';

export interface DayTurn {
  botId: string;
  /** line: somebody said something that reaches it; hit: a person threw something at it; free: a quiet table; vote: its slot to vote; last: time is nearly up. */
  why: 'line' | 'free' | 'vote' | 'last' | 'hit';
  /** Set when the turn is handed out, for it to clear its own marks. */
  key?: string;
  /** A person asked while the bot was thinking about its ballot: this turn casts it. */
  takesBallot?: boolean;
  /** The bot's first word of the day goes with this ballot: kept on the turn, so a reload that asks again keeps it. */
  firstWord?: boolean;
  /** This ballot went ahead of a line the bot was thinking of: it may say one with its vote. */
  cut?: boolean;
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
  /**
   * Running turns, by the turn's own key: a bot can be typing one line while answering another, and each turn only
   * ever clears what it set itself.
   */
  /** `ballot`: a turn only asked for a vote; `taken`: a person's line or the bot's own ballot went ahead of it, its answer is dropped. */
  /** `turn`: what is being run, asked again after a reload if a person or the count is still waiting for it. */
  busy: Record<string, { bot: string; at: number; asking?: true; person?: boolean; ballot?: boolean; taken?: true; turn?: DayTurn }>;
  seq?: number;
  /** Bots that have had a turn with something to type today; another's first ballot carries one. */
  talked?: Record<string, true>;
  /**
   * The player skips on and reads no longer at the reading pace: what a head has written goes up at once, and no new
   * thought of its own is begun. Only for today.
   */
  hurried?: boolean;
  /** Lines written and still being typed: the next head reads them too. `person`: an answer somebody is waiting for. */
  typed?: Array<{ by: string; text: string; person?: true; claim?: true }>;
  /** The last chat line each bot has read today. */
  read?: Record<string, string>;
  /** Turns each bot has had today. */
  had: Record<string, number>;
  /** When the last line landed (or will: it is being typed), what it said, and the landings of the last minute. */
  spoke: number;
  said?: string;
  landed?: number[];
  /** The last answer to a person since they typed: whatever comes next waits until it has been read. */
  answered?: { at: number; text: string };
  free: number;
  /** The floor has its own clock: when it was last handed to somebody, and how long until the next. */
  floor?: number;
  gap?: number;
  /** Bot -> when a person's words last gave it a turn. */
  duel?: Record<string, number>;
  last: string[];
}

// ponytail: rough numbers for how often a table talks; tune them from real matches
const PER_BOT = 8;
const FLOOR_MS = 7000;
/** The next bot line lands once the one before it has had time to be read. */
export const readMs = (text = ''): number => Math.min(9000, Math.max(4000, 2500 + 350 * text.split(/\s+/).filter(Boolean).length));
/** And never more bot lines than this in one minute, however short they are. */
const PER_MINUTE = 12;
/** About how long a head takes: a turn of its own starts only if the floor will be free by then. */
const THINK_MS = 9000;
/** A line that would wait longer than this for the floor is old news: it is dropped. */
const STALE_LINE_MS = 12_000;
/** A floor booked further ahead than this has no room left for small talk beside a ballot. */
const FULL_MS = 3000;
/** An answer to a person waits for nobody, but does not come up on top of a line that has only just landed. */
const JUST_MS = 2500;
const floorAt = (t: DayState): number => Math.max(t.spoke + readMs(t.said), t.landed && t.landed.length >= PER_MINUTE ? t.landed[0] + 60_000 : 0);
/** Seconds an answer may take: with less left, a failed call is not asked again. */
const ANSWER_S = 12;
/** Heads thinking of their own accord at once, on any table: a big one just hears each of them less often. */
const THINKERS = 2;
const STALE_MS = 30_000;
/** A bot that answered a person this lately leaves the floor to the others. */
const DUEL_MS = 15_000;
// asked early enough for a slow head to answer
const LAST_MS = LOW_WAIT_MS + 2000;
/** A turn that asked three times and typed is still running; past this it is lost. */
const GIVE_UP_MS = 3 * LOW_WAIT_MS + 5000;

/** Whether a table's day is played by the bots' own heads. */
export const dayByBrain = (): boolean => brainOn();

const seatName = (s: LiveTable, id: string) => plainName(s.seats.find((p) => p.id === id)?.name ?? '?');

/** Nobody reads at the reading pace any more: the player skipped on, or the vote only waits for the heads. */
const rushing = (s: LiveTable): boolean => Boolean(s.closing || stateOf(s).hurried);
const stateOf = (s: LiveTable): DayState => {
  const held = s.minds.talk;
  if (held?.day === s.day) return held;
  const fresh: DayState = { day: s.day, seen: s.chat.filter((c) => c.at < s.dayStartedAt).map((c) => c.id).slice(-60), queue: [], busy: {}, had: {}, spoke: 0, free: 0, last: [] };
  return (s.minds.talk = fresh);
};

const PROPS = { tomato: 'ném cà chua', egg: 'ném trứng', water: 'tạt nước', rose: 'tặng hoa hồng' } as const;
/** How many bots one line of a person brings in at once; the rest read it on their own next turn. */
const AT_ONCE = 2;

/** The turns to start now. Lines not yet heard put their bots in the queue; a quiet table hands somebody the floor. */
export function dueTurns(s: LiveTable, now: number, rng: () => number = Math.random): DayTurn[] {
  const t = stateOf(s);
  const bots = s.seats.filter((p) => p.bot && p.alive);
  if (!t.spoke) t.spoke = now;
  t.floor ??= now;
  for (const [key, run] of Object.entries(t.busy))
    if (now - run.at > GIVE_UP_MS) {
      delete t.busy[key];
    }
  // turns nobody is waiting for: only these are rationed
  let thinking = Object.values(t.busy).filter((r) => r.asking && !r.person && !r.ballot).length;
  const least = (list: typeof bots) => [...list].sort((a, b) => (t.had[a.id] ?? 0) - (t.had[b.id] ?? 0) || rng() - 0.5);
  const queue = (turn: DayTurn) => {
    // one waiting turn a bot: it reads the whole chat when its turn comes. A person's line is never dropped, nor is the
    // last call for its ballot (a thought of its own would be held back until it has voted)
    const held = t.queue.findIndex((q) => q.botId === turn.botId);
    if (held < 0) t.queue.push(turn);
    else if (turn.person || (!t.queue[held].person && t.queue[held].why !== 'last')) t.queue[held] = { ...turn, at: Math.min(turn.at, t.queue[held].at) };
  };

  // something thrown at a bot is put to it like a word to it; no other job of the scripted table runs
  for (const j of s.table.jobs ?? [])
    if (j.why?.t === 'hit') queue({ botId: j.botId, why: 'hit', from: j.why.from, text: PROPS[j.why.prop], person: true, at: now });
  s.table.jobs = [];

  for (const line of s.chat) {
    if (line.at < s.dayStartedAt || t.seen.includes(line.id)) continue;
    t.seen = [...t.seen.slice(-199), line.id];
    // said while no head was listening (the model was gone): the script answered it then, nobody answers it twice
    if (now - line.at > STALE_MS) continue;
    const speaker = s.seats.find((p) => p.id === line.senderId);
    // a person's words are read like anybody's before a bot says something of its own
    if (now >= t.spoke) {
      t.spoke = now;
      if (speaker && !speaker.bot) t.said = line.text;
    }
    if (!speaker) continue;
    const table = s.seats.map((p) => plainName(p.name));
    const others = bots.filter((b) => b.id !== speaker.id);
    const named = others.filter((b) => mentionsName(line.text, plainName(b.name), table));
    const person = !speaker.bot;
    if (person) delete t.answered;
    // Nobody guesses whom a person's words are for: everybody they may concern hears them and decides for itself (named,
    // voting the speaker, or lately talking to them); when that is nobody, somebody or other picks it up
    const before = s.chat.slice(0, s.chat.indexOf(line)).slice(-6);
    const voting = others.filter((b) => person && s.votes.some((v) => v.voterId === b.id && v.targetId === speaker.id));
    // and whoever asked them something last: their words may well be the answer
    const asked = person ? [...before].reverse().find((c) => A_QUESTION.test(c.text) && mentionsName(c.text, plainName(speaker.name), table)) : undefined;
    const asking = others.filter((b) => b.id === asked?.senderId);
    // the ones named first, then those voting the speaker, then the one asking; one of the voters always.
    // A person's line that names nobody still moves somebody at once: two when it asks, else one
    // a bot's line calls one bot, the first it names: the others read it on a turn of their own
    const where = (b: (typeof others)[number]) => {
      const words = line.text.toLowerCase();
      const full = plainName(b.name).toLowerCase();
      const i = words.indexOf(full);
      return i >= 0 ? i : words.indexOf(full.split(' ').at(-1)!);
    };
    // a person's line: the ones it names first, and one of those voting them always
    const concerned = person ? [...new Set([...named, ...least(voting), ...asking])] : [...named].sort((a, b) => where(a) - where(b));
    const picked = concerned.length ? concerned.slice(0, person ? AT_ONCE : 1) : person ? least(others).slice(0, A_QUESTION.test(line.text) ? 2 : 1) : [];
    if (voting.length && !picked.some((b) => voting.includes(b))) picked[picked.length - 1] = least(voting)[0];
    for (const [i, b] of picked.entries()) {
      if (!person && (t.had[b.id] ?? 0) >= PER_BOT) continue;
      queue({ botId: b.id, why: 'line', from: plainName(speaker.name), text: line.text, ...(person ? { person: true } : {}), at: now + (person ? 200 + i * 1500 : 1500 + rng() * 3000) });
    }
  }

  if (s.phase === 'day_voting' && !rushing(s) && s.endsAt && s.endsAt - now < LAST_MS)
    for (const b of bots) {
      if (t.last.includes(b.id) || s.votes.some((v) => v.voterId === b.id)) continue;
      t.last.push(b.id);
      queue({ botId: b.id, why: 'last', at: now });
    }

  // every few seconds somebody outside a person's back and forth may speak, whoever the person is talking to; the
  // first two of a day start thinking as it breaks
  const opening = s.phase === 'day_discussion' && t.free < THINKERS;
  if (!rushing(s) && thinking < THINKERS && (opening || (!t.queue.some((q) => q.why === 'free') && now - t.floor >= (t.gap ?? FLOOR_MS))) && t.free < bots.length * 3) {
    // whoever has had no turn yet goes first; after that the talkative ones come round more often
    const due = (id: string) => (t.had[id] ? (t.had[id] + 1) / personaOf(seatName(s, id), s.seats.map((p) => p.name)).chat + rng() : rng() - 1);
    const free = (id: string) => (t.had[id] ?? 0) < PER_BOT && now - (t.duel?.[id] ?? -DUEL_MS) >= DUEL_MS && !t.queue.some((q) => q.botId === id && (q.person || q.why === 'free')) && !Object.values(t.busy).some((r) => r.bot === id);
    for (let n = opening ? THINKERS - t.free : 1; n > 0; n--) {
      const next = bots.filter((b) => free(b.id)).map((b) => ({ b, at: due(b.id) })).sort((a, b) => a.at - b.at)[0]?.b;
      if (!next) break;
      t.free++;
      // (the two a day opens with put the next one off as long as their own waits would have)
      t.floor = opening ? now + FLOOR_MS : now;
      t.gap = FLOOR_MS + rng() * 3000;
      queue({ botId: next.id, why: 'free', at: now });
    }
  }

  const due: DayTurn[] = [];
  // a person's first, then the floor, then bots answering bots
  const rank = (q: DayTurn) => (q.person ? 0 : q.why === 'free' ? 1 : 2);
  for (const turn of [...t.queue].sort((a, b) => rank(a) - rank(b) || a.at - b.at)) {
    const ordinary = !turn.person && turn.why !== 'last';
    // a person never waits for a line still being typed, only for an answer that bot is already writing
    const own = Object.values(t.busy).filter((r) => r.bot === turn.botId);
    // what the bot is thinking over by itself never makes a person wait: the answer to them replaces it
    if (turn.at > now || own.some((r) => (turn.person ? r.asking && r.person : true))) continue;
    // a thought of its own is not begun before there will be room to say it, nor when its own ballot would overtake it (a
    // vote it has not cast yet) or the closing vote would take it
    const overtaken = s.phase === 'day_voting' && ((s.endsAt && s.endsAt - now < THINK_MS) || !s.votes.some((v) => v.voterId === turn.botId));
    if (ordinary && (rushing(s) || thinking >= THINKERS || floorAt(t) > now + THINK_MS || overtaken)) continue;
    if (!bots.some((b) => b.id === turn.botId)) {
      t.queue.splice(t.queue.indexOf(turn), 1);
      continue;
    }
    t.queue.splice(t.queue.indexOf(turn), 1);
    if (turn.person) {
      (t.duel ??= {})[turn.botId] = now;
      // nor does its own line still waiting for the floor go out beside the answer (a ballot cast with it stays); a
      // claim is kept, and lands once the answer has been read
      t.typed = t.typed?.filter((l) => l.by !== turn.botId || l.person || l.claim);
      for (const r of own)
        if (r.asking && !r.taken) {
          r.taken = true;
          if (r.ballot) turn.takesBallot = true;
        }
    }
    turn.key = `${turn.botId}:${(t.seq = (t.seq ?? 0) + 1)}`;
    t.busy[turn.key] = { bot: turn.botId, at: now, asking: true, turn, ...(turn.person ? { person: true } : {}), ...(turn.why === 'last' ? { ballot: true } : {}) };
    if (ordinary) thinking++;
    t.had[turn.botId] = (t.had[turn.botId] ?? 0) + 1;
    due.push(turn);
  }
  return due;
}

/** When to look at the table again. */
export const nextTurnAt = (s: LiveTable, now: number): number => {
  const t = stateOf(s);
  const soonest = Math.min(...t.queue.map((q) => q.at), (t.floor ?? now) + (t.gap ?? FLOOR_MS), s.phase === 'day_voting' && s.endsAt ? s.endsAt - LAST_MS : Infinity);
  return Math.max(now + 500, Number.isFinite(soonest) && soonest > now ? soonest : now + 1000);
};

/** The tally of a Solo day: the stock picks stand in for the bots still `pending`. */
export const fillBallots = <V extends { voterId: string; targetId: string }>(votes: V[], pending: Set<string>, picks: V[]): V[] => [
  ...votes,
  ...picks.filter((v) => pending.has(v.voterId) && !votes.some((a) => a.voterId === v.voterId && a.targetId)),
];

/** A person is still waiting for words: only that holds a finished vote open, never the bots' own chatter. */
export const dayPending = (s: Pick<LiveTable, 'minds'>): boolean => Boolean(s.minds.talk && [...Object.values(s.minds.talk.busy), ...s.minds.talk.queue].some((r) => r.person));

/** What this bot is shown on its turn: its own seat's view, the whole chat, the board, the clock and its notebook. */
export function dayView(s: LiveTable, turn: Pick<DayTurn, 'botId' | 'why' | 'from' | 'text' | 'takesBallot'>, now: number): BotAiView | null {
  const view = s.view('chat', turn.botId);
  if (!view) return null;
  view.turn = { why: turn.why, ...(turn.takesBallot ? { due: true } : {}), ...(turn.from ? { from: turn.from, text: turn.text } : {}) };
  view.book = s.minds.minds[turn.botId]?.book;
  view.nights = s.minds.minds[turn.botId]?.nights;
  view.pinned = s.table.claims;
  view.sealed = s.table.sealedDay;
  view.acts = s.table.acts;
  // an old match with the person: something it remembers, on the first day
  const old = s.day === 1 ? s.minds.friends?.find((f) => f.name === seatName(s, turn.botId)) : undefined;
  const person = s.seats.find((p) => !p.bot);
  if (old && person) view.oldFriend = { ...old, player: person.id };
  // the chat it reads: what has landed plus what is being typed right now, and how much of it is new to this bot
  const t = stateOf(s);
  const talk = [...(view.talk ?? view.chat), ...(t.typed ?? []).map((l) => ({ from: seatName(s, l.by), text: l.text, by: l.by }))];
  const key = (c: { from: string; text: string }) => `${c.from}\u0000${c.text}`;
  const last = t.read?.[turn.botId];
  view.talk = talk;
  if (last) view.fresh = talk.length - 1 - talk.map(key).lastIndexOf(last);
  if (talk.length) (t.read ??= {})[turn.botId] = key(talk.at(-1)!);
  view.votes = s.votes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  if (s.phase === 'day_voting') view.myVote = s.votes.find((v) => v.voterId === turn.botId)?.targetId ?? null;
  else delete view.myVote;
  if (s.endsAt > now) view.left = Math.round((s.endsAt - now) / 1000);
  return view;
}

/**
 * Two votes on it, or a claim today calling it a Wolf, and not a word from it since its name last came up (nor one on
 * its way): it gets to answer.
 */
const accused = (s: LiveTable, botId: string): boolean => {
  if (s.votes.filter((v) => v.targetId === botId).length < 2 && !s.table.claims.some((c) => c.day === s.day && c.wolves.includes(botId))) return false;
  const table = s.seats.map((p) => plainName(p.name));
  const today = s.chat.filter((c) => c.at >= s.dayStartedAt);
  const named = [...today].reverse().find((c) => c.senderId !== botId && mentionsName(c.text, seatName(s, botId), table))?.at ?? s.dayStartedAt;
  return !today.some((c) => c.senderId === botId && c.at >= named) && !stateOf(s).typed?.some((l) => l.by === botId);
};

/**
 * A line a busy floor may delay but never swallow: its answer to being accused, or a role claimed or a check told for
 * the first time today. A true claim and a false one alike: the card is not looked at.
 */
const claiming = (s: LiveTable, botId: string, text: string): boolean => {
  if (accused(s, botId)) return true;
  if (s.table.claims.some((c) => c.by === botId && c.day === s.day)) return false;
  const c = parseClaim(text, botId, s.seats);
  return Boolean((c.role && c.role !== 'villager') || c.wolves.length || c.goods.length);
};

/**
 * One turn: ask, post what it said (if anything) once the floor is free, keep its notebook. Returns the ballot it
 * chose on its voting slot, for the caller to cast; on any other turn a changed ballot is cast here.
 */
export async function runDayTurn(room: BotRoom, turn: DayTurn): Promise<string | undefined> {
  let posted = false;
  let unheard = false;
  try {
    const ballot = turn.why === 'vote' || turn.why === 'last';
    if (ballot) {
      // a voting slot comes from the engine: on the list from the start, so a reload while it waits still asks for it
      if (!turn.key)
        room.live((s) => {
          const t = stateOf(s);
          turn.key = `${turn.botId}:${(t.seq = (t.seq ?? 0) + 1)}`;
          t.busy[turn.key] = { bot: turn.botId, at: room.now(), ballot: true, turn };
        });
      // one head, one thought at a time: a ballot turn waits for the bot's other turn, and one that voted is not asked
      // again. A thought of its own is not waited for past the time the ballot needs, nor at all when nobody reads on.
      const others = (s: LiveTable) => Object.entries(stateOf(s).busy).filter(([key, r]) => key !== turn.key && r.bot === turn.botId && r.asking);
      const blocks = (s: LiveTable) => others(s).some(([, r]) => r.person || r.ballot || (!rushing(s) && (!s.endsAt || s.endsAt - room.now() > LOW_WAIT_MS)));
      for (let i = 0; i < 40 && room.live(blocks); i++) await room.sleep(500);
      if (room.live((s) => s.votes.some((v) => v.voterId === turn.botId))) return;
      // from here on no other turn of this bot starts beside it
      room.live((s) => {
        const run = stateOf(s).busy[turn.key!];
        if (run) (run.asking = true), (run.at = room.now());
        // the ballot goes ahead of a thought still running, and that one is dropped whole: words said after the ballot
        // could name somebody else. This turn may say them instead, from the same head as the ballot
        if (run)
          for (const [, r] of others(s)) {
            r.taken = true;
            turn.cut = true;
          }
      });
    }
    const asked = room.now();
    const view = room.live((s) => dayView(s, turn, room.now()));
    if (!view) return;
    // a bot that has had no turn to type today may send a line with its ballot: the same call, no more
    const quiet = room.live((s) => {
      const t = stateOf(s);
      // (an accused bot may answer with its ballot, whatever it said earlier)
      const first = turn.firstWord || turn.cut || accused(s, turn.botId) || !t.talked?.[turn.botId];
      (t.talked ??= {})[turn.botId] = true;
      if (first && ballot) turn.firstWord = true;
      return first;
    });
    // somebody is waiting: the dots go up as the bot starts to think, and come down if nothing comes of it
    const waits = turn.person ? () => room.typing({ playerId: turn.botId, channel: 'main', ms: LOW_WAIT_MS }) : undefined;
    waits?.();
    const speaks = !ballot || Boolean(quiet);
    if (ballot && quiet && view.turn) {
      view.turn.say = true;
      // booked up: its head is told and decides (the accused one's answer goes up whatever the floor)
      if (room.live((s) => !rushing(s) && !accused(s, turn.botId) && floorAt(stateOf(s)) - room.now() > FULL_MS)) view.turn.full = true;
    }
    // a ballot is never held back for lack of calls; an answer comes before talk
    const ask = () => room.ask(view, ballot ? 'vote' : turn.person ? 'owed' : 'chatter', turn.person).catch(() => null) as Promise<Extract<BotAiDecision, { kind: 'chat' }> | null>;
    // one more try while there is time, then silence: no stock line ever stands in for its head
    let d = await ask();
    // asked again while there is time for an answer, three tries at most (out of calls, each comes back at once)
    for (let i = 1; !d && i < 3 && (view.left ?? 60) - (room.now() - asked) / 1000 > ANSWER_S; i++) (waits?.(), (d = await ask()));
    const taken = room.live((s) => {
      const t = stateOf(s);
      const run = turn.key ? t.busy[turn.key] : undefined;
      if (run) delete run.asking;
      return run?.taken;
    });
    if (taken) {
      // the turn answering the person casts the ballot: wait for it, so the caller sees what it did
      const answering = (s: LiveTable) => Object.values(stateOf(s).busy).some((r) => r.bot === turn.botId && r.asking);
      for (let i = 0; i < 40 && room.live(answering); i++) await room.sleep(500);
      return;
    }
    if (!d || d.kind !== 'chat') return;
    // too late to be used: nothing of the turn is kept, or its notebook would tell of a choice never made
    if (!room.live((s) => !ballot || (s.phase === 'day_voting' && !s.votes.some((v) => v.voterId === turn.botId)))) return;
    // it answered and cast nothing on a voting turn: its own choice, no stock pick stands in for it
    if (!d.vote && (ballot || (turn.takesBallot && !room.live((s) => s.votes.some((v) => v.voterId === turn.botId))))) room.hold?.(turn.botId);
    // a line of its own that would wait too long for the floor was never said: nor is anything written about it
    const crowded = !turn.person && !ballot && Boolean(d.vi) && room.live((s) => !rushing(s) && floorAt(stateOf(s)) - room.now() > STALE_LINE_MS && !claiming(s, turn.botId, d.vi!));
    // it had something to say on a turn of its own: if that never lands, it has still not spoken today
    unheard = !turn.person && !ballot && Boolean(d.vi);
    if (d.book && !crowded) room.keep((m) => (mindOf(m, turn.botId).book = d.book!.slice(0, BOOK_MAX)));
    const voting = room.live((s) => s.phase === 'day_voting');
    // what it said is filed line by line as each one lands: one dropped on the way was never said
    let filed: number | undefined;
    if (d.think && !crowded) room.keep((m) => void (filed = addThought(m, { playerId: turn.botId, day: m.talk?.day ?? 1, when: voting ? 'vote' : 'dawn', think: d.think! })?.at));
    // a ballot is pressed, not spoken: only a bot's first word of the day goes out with it
    const text = speaks && !crowded ? (ballot ? d.vi?.replace(/\n/g, ' ') : d.vi) : undefined;
    const send = async (said: string) => {
      const name = room.live((s) => seatName(s, turn.botId));
      const phase = room.live((s) => s.phase);
      const en = ((ballot ? d.en?.replace(/\n/g, ' ') : d.en) ?? said).split('\n');
      // each message is typed and sent on its own, so others may speak in between; a phase that ends drops the rest
      for (const [i, vi] of said.split('\n').entries()) {
        // a line it has sent today, word for word (or is typing), is not sent again: nothing stands in for it
        const sent = room.live((s) => stateOf(s).typed?.some((l) => l.by === turn.botId && l.text === vi) || s.chat.some((c) => c.senderId === turn.botId && c.at >= s.dayStartedAt && (c.text === vi || c.text === en[i])));
        if (sent) continue;
        const ms = typingMs(vi, personaOf(name ?? '', room.live((s) => s.seats.map((p) => p.name))));
        // the first answer to what a person typed waits for nobody (the model's own time already was typing time), the
        // next one until that has been read. Any other line, one beside a ballot too, waits
        // until the last one has been read
        const wait = turn.person && !i ? Math.max(300, Math.min(ms, 1500) - (room.now() - asked)) : Math.min(ms, turn.person ? 1500 : 3000);
        // a claim waits only for the line before it to be read: not for the minute's ration, and it never goes stale.
        // In the vote it cannot even wait for that (the closing would take it): it goes up like an answer
        const claim = Boolean(room.live((s) => claiming(s, turn.botId, vi)));
        const rushed = claim && (ballot || phase === 'day_voting');
        const hurried = () => Boolean(room.live(rushing));
        const start = room.live((s) => {
          if (s.phase !== phase) return;
          const t = stateOf(s);
          const now = room.now();
          const free = turn.person ? (t.answered ? t.answered.at + readMs(t.answered.text) : t.spoke <= now ? t.spoke + JUST_MS : 0) : rushed ? (t.spoke <= now ? t.spoke + JUST_MS : 0) : claim ? t.spoke + readMs(t.said) : floorAt(t);
          // a line beside a ballot waits its turn like any other
          if (!turn.person && !claim && !rushing(s) && free - now > STALE_LINE_MS) return;
          const lands = rushing(s) ? now : Math.max(now + wait, free);
          if (turn.person) t.answered = { at: lands, text: vi };
          (t.typed ??= []).push({ by: turn.botId, text: vi, ...(turn.person ? { person: true as const } : {}), ...(claim ? { claim: true as const } : {}) });
          t.landed = [...(t.landed ?? []), lands].sort((a, b) => a - b).slice(-PER_MINUTE);
          if (lands >= t.spoke) (t.spoke = lands), (t.said = vi);
          return lands - wait;
        });
        if (start === undefined) break;
        room.typing({ playerId: turn.botId, channel: 'main', ms });
        let dropped = false;
        const up = start + (room.pace?.(wait) ?? wait);
        // in the vote in short naps (counted by what was slept: a paused game holds them), for a skip that comes meanwhile
        if (phase !== 'day_voting') await room.sleep(up - room.now());
        else for (let left = up - room.now(); left > 0 && !hurried(); left -= 250) await room.sleep(Math.min(250, left));
        // an answer to a person went in front of it meanwhile: it waits until that has been read, or is old news
        const due = room.now();
        const behind = () =>
          turn.person || hurried()
            ? 0
            : (room.live((s) => {
                const t = stateOf(s);
                // a claim kept while its own bot is called: after that answer
                if (claim && Object.values(t.busy).some((r) => r.bot === turn.botId && r.person)) return 500;
                // and the last bot line up, which may have landed late behind an answer (a person's words hold nobody: typing
                // on and on would hold the line until it is stale)
                const prev = s.chat.filter((c) => s.seats.some((p) => p.id === c.senderId && p.bot)).at(-1);
                if (rushed) return prev ? prev.at + JUST_MS - room.now() : 0;
                return Math.max(t.answered ? t.answered.at + readMs(t.answered.text) - room.now() : 0, prev ? prev.at + readMs(prev.text) - room.now() : 0);
              }) ?? 0);
        for (let ms = behind(); ms > 0; ms = behind()) {
          if (!claim && room.now() + ms - due > STALE_LINE_MS) return void room.live((s) => { const t = stateOf(s); t.typed = t.typed?.filter((l) => l.by !== turn.botId || l.text !== vi); });
          await room.sleep(ms);
        }
        room.live((s) => {
          const typed = stateOf(s).typed;
          const mine = typed?.findIndex((l) => l.by === turn.botId && l.text === vi) ?? -1;
          if (mine < 0) return void (dropped = true);
          typed!.splice(mine, 1);
          if (((i || ballot) && s.phase !== phase) || !s.seats.some((p) => p.id === turn.botId && p.alive)) return;
          s.post(turn.botId, { vi, en: en[i] ?? vi }, `bot_${turn.person ? 'reply' : 'talk'}_${s.matchKey}_${s.day}_${room.now().toString(36)}${i || ''}_${turn.botId}`);
          addSaid(s.minds, filed, vi);
          posted = true;
          const t = stateOf(s);
          if (room.now() > t.spoke) (t.spoke = room.now()), (t.said = vi);
          // the person has had words: a reload from here on does not ask for the answer again
          const run = stateOf(s).busy[turn.key!];
          if (run && !turn.takesBallot) delete run.turn;
        });
        if (dropped) return;
      }
      if (d.act) room.act?.(turn.botId, d.act, said);
    };
    // a ballot falls with the answer, whatever is typed with it: a vote that closes mid-typing keeps it, and the
    // bot's own voting turn finds it cast
    const vote = d.vote;
    if (vote && turn.why !== 'vote') room.live((s) => s.phase === 'day_voting' && s.votes.find((v) => v.voterId === turn.botId)?.targetId !== vote && s.vote(turn.botId, vote));
    // nor does a voting turn wait for its line: a vote that closes first simply goes without it
    if (text && ballot) void send(text).catch(() => {});
    else if (text) await send(text);
    if (turn.why === 'vote') return vote;
  } finally {
    if (turn.person && !posted) room.typing({ playerId: turn.botId, channel: 'main', ms: 0 });
    room.live((s) => {
      const t = s.minds.talk;
      // a line dropped on the way was never said: its ballot turn may still speak
      if (t && unheard && !posted && !s.chat.some((c) => c.senderId === turn.botId && c.at >= s.dayStartedAt)) delete t.talked?.[turn.botId];
      if (!t || !turn.key) return;
      delete t.busy[turn.key];
    });
  }
}
