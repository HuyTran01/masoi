// Carries out one job of the table (botTable.ts): build this bot's view, ask the model, fall back to a line of its own,
// type it, post it, change the vote. Solo and Online differ only in the two objects they hand in.
import { deniesSelf, keepTrue, recallOf, type Recall } from './botRecall.ts';
import { escapeRe } from './escapeRe.ts';
import { sparesSeer } from './seerTrust.ts';
import { askedSeats, bareCall } from './botAsked.ts';
import { MORNING_ASKERS, askers, isBigTable, leftOut } from './bigTable.ts';
import { ABSTAIN, hasSecret, mentionsName, namesDead, packVoteWish, covered, saidWolves, plainName, reasonFor, type BotAct, type BotAiDecision, type BotAiView, type SayTask } from './botAi.ts';
import { doomedMate, addThought, applyHead, claimHead, claimProven, drawHunches, mindOf, nailedBy, noteSaid, pinDays, sway, type BotMind, type BotMinds, type BotThought, type BotTyping, type HeadIn } from './botMind.ts';
import { ROLES } from './roles.ts';
import { personaOf, pushedOf, type Persona, type Pushed, honorific, wornHabits } from './botPersona.ts';
import { isGrunt, isProof, sansProof, sansResult, offBook, ASK_WHOM, againstBallot, saysBlank, stillOn, asksBack, CONCEDE, type LineRules, bareStock, casualNames, copies, looksIn, meant, ownSelf, touches, unworn, isDemandTalk, inFull, mostly, isSilenceTalk, HUNCHES, lineFault, sameReason, scriptedLine, scriptedAgain, shortNames, styleLine, trimTics, typingMs, type Intent, ownPronouns, restates, ballotLie, toSelf, offCourse, parroting, shortEcho, dropHabits, bareName, dropYes, ONLY_YES, samePhrase, toYou } from './botVoice.ts';
import { aboutNight, drawIntent, NIGHT_KINDS, NIGHT_LINES } from './botIntent.ts';
import { namedSeats } from './autoGM.ts';
import { ruleAsked } from './botRules.ts';
import { parseClaim } from './claims.ts';
import { asksWhyVote, saysInnocent, ASKS_LOOK, dayHistory, RETHINK_LINE, SKIP_RALLY, tableAsk, tableDone, toldBefore, noteTold, askedOut, countQuiz, asks, bareAsk, PRESSES, type Verdict, type TableJob, type TableState, type Why, type Says, SILENCE_MS } from './botTable.ts';

export type BotSay = { vi: string; en?: string };

/** The running match and day as they stand now. */
export interface LiveTable {
  matchKey: string;
  day: number;
  phase: 'day_discussion' | 'day_voting';
  endsAt: number;
  held?: boolean;
  dayStartedAt: number;
  /** Everybody at this table reads English. */
  en?: boolean;
  minds: BotMinds;
  table: TableState;
  seats: Array<{ id: string; name: string; alive: boolean; bot: boolean }>;
  votes: Array<{ voterId: string; targetId: string }>;
  /** Village lines, newest last: who said what. */
  chat: Array<{ id: string; senderId: string; text: string; at: number }>;
  /** This bot's own view of the match (role knowledge, public facts, chat, board). */
  view(kind: 'chat' | 'vote' | 'think', botId: string): BotAiView | null;
  checks?(botId: string): Array<{ id: string; wolf: boolean }> | undefined;
  /** The village's powers are gone (the Elder was hanged). */
  sealed?: boolean;
  /** Whom the rule-based vote would pick for this bot right now: the morning's lean, for every bot alike. */
  lean?(botId: string): string | undefined;
  post(botId: string, line: BotSay, id: string): void;
  vote(botId: string, target: string): boolean;
}

/** An answer a person is waiting for, a second thought on the vote, the morning's private turn, or idle talk. */
/** `aside` is a private thought for the result screen: it only spends what is to spare. */
export type AskFor = 'owed' | 'rethink' | 'think' | 'chatter' | 'aside';

export interface BotRoom {
  /** Runs fn on the live match; undefined when the match or the day the job was made for is over. */
  live<T>(fn: (s: LiveTable) => T): T | undefined;
  /** null: AI off, over its limit, failed or nothing usable. `what` = what may be given up first near a limit. */
  /** `person`: a person is waiting for these words. */
  ask(view: BotAiView, what: AskFor, person?: boolean): Promise<BotAiDecision | null>;
  /** AI is on but this kind of asking has used up its share of the match's calls. */
  dry?(what: AskFor): boolean;
  typing(e: BotTyping): void;
  /** Writes into this match's store whatever its phase (an answer may land after the day is over). */
  keep(fn: (minds: BotMinds) => void): void;
  /** How long a pause for typing or hesitating really lasts (tests shorten it). */
  pace?(ms: number): number;
  sleep(ms: number): Promise<void>;
  now(): number;
  rng(): number;
  act?(botId: string, act: BotAct | null | undefined, text: string): void;
  /** A person is owed an answer and whoever was to give it cannot any more: any living bot says something small. */
  late(): void;
  /** A scripted line with a role claim is about to be said: false drops it. */
  claim?(botId: string, why: Extract<Why, { t: 'seed' }>): boolean;
}

const wolfSide = (view: Pick<BotAiView, 'self'>): boolean => ROLES[view.self.roleId]?.faction === 'werewolf';

/** Whom a thought written in words is about: the person at the table first, else whoever it names. */
export function aboutIn(text: string, seats: Array<{ id: string; name: string; bot?: boolean }>, self: string): string | undefined {
  const table = seats.map((s) => plainName(s.name));
  const named = seats.filter((s) => s.id !== self && mentionsName(text, plainName(s.name), table));
  return (named.find((s) => s.bot === false) ?? named[0])?.id;
}

/** How many of a Wolf's lines a day get their private side asked for. */
const ASIDES_PER_DAY = 3;
/** On a big table, the private thoughts a Wolf's card gets before small talk takes what is left of the calls. */
const WOLF_FIRST_THOUGHTS = 2;

/**
 * A Wolf's table talk is written as a villager's, so nothing of the truth is in it. What it really had in mind is
 * asked apart, with its own eyes, and only filed for the result screen. Nobody waits for it: no line is slower for it.
 */
async function aside(room: BotRoom, view: BotAiView, entry: BotThought, seats: Array<{ id: string; name: string; bot: boolean }>, first: boolean): Promise<void> {
  // the lowest rank is what a busy table never has a call left for: an empty card gets its first thoughts above idle talk
  const d = await askSoon(room, view, first ? 'rethink' : 'aside');
  const head = d?.kind === 'think' ? d.head : undefined;
  if (!head?.think) return;
  room.keep((minds) => {
    const at = minds.thoughts.find((t) => t.at === entry.at && t.playerId === entry.playerId);
    if (!at || at.think) return;
    at.think = head.think!;
    if (head.thinkEn) at.thinkEn = head.thinkEn;
    const about = aboutIn(head.think!, seats, entry.playerId);
    if (about) at.aboutId = about;
    else delete at.aboutId;
  });
}

/** An answer this late is no answer: the line of its own goes out instead. */
const ASK_DEADLINE_MS = 14_000;

/** The name the way friends say it ("Khôi"), the same everywhere the bot reads or writes it. */
const nameIn = (s: Pick<LiveTable, 'seats' | 'en'>, id: string) => {
  const full = plainName(s.seats.find((p) => p.id === id)?.name ?? '?');
  return shortNames(s.seats.map((p) => plainName(p.name)), s.en).get(full) ?? full;
};

/** Who is in that seat. Personas go by the full name: "Kiệt" would silently draw somebody else's temper and voice. */
export const personaIn = (s: Pick<LiveTable, 'seats'>, id: string): Persona => personaOf(plainName(s.seats.find((p) => p.id === id)?.name ?? '?'));

/**
 * The check results a bot that claims Seer stands on, one a night, or undefined while it claims nothing. A real Seer's
 * are what it was shown. A false claim's are what it has said, and on every other night a seat outside its pack found
 * "villager", the same one however often it is asked. `opening`: whom the claim it is about to make names a Wolf.
 */
export function seerBook(view: BotAiView, s: Pick<LiveTable, 'table' | 'matchKey'> & Partial<Pick<LiveTable, 'day'>>, botId: string, opening?: string, starting?: boolean): NonNullable<BotAiView['looks']> | undefined {
  const claim = s.table.claims.find((c) => c.by === botId && c.role === 'seer');
  if (!claim && !opening && !starting) return;
  if (view.self.roleId === 'seer') return (view.seen ?? []).map((x, i) => ({ ...x, night: x.night ?? i + 1 })).sort((a, b) => a.night - b.night);
  // no night looks at anybody once the powers are gone, so a false claim has nothing new either
  const day = Math.min(s.day ?? view.round, (s.table.sealedDay ?? Infinity) - 1);
  const book = new Map<number, { id: string; wolf: boolean }>();
  const told: Array<{ id: string; wolf: boolean; day: number }> = [
    ...(claim?.wolves ?? []).map((id) => ({ id, wolf: true, day: claim!.on?.[id] ?? claim!.day })),
    ...(claim?.goods ?? []).map((id) => ({ id, wolf: false, day: claim!.on?.[id] ?? claim!.day })),
    ...(opening && !claim?.wolves.includes(opening) ? [{ id: opening, wolf: true, day }] : []),
  ].sort((a, b) => a.day - b.day);
  const extra: Array<{ id: string; wolf: boolean; night: number }> = [];
  for (const { id, wolf, day: d } of told) {
    let n = Math.min(d, day);
    while (n > 0 && book.has(n)) n--;
    if (n) book.set(n, { id, wolf });
    else extra.push({ id, wolf, night: d }); // more names than nights: they were said, they stand
  }
  const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  // nor whoever else claims Seer: nobody clears their own rival
  const used = new Set([botId, ...(view.pack ?? []), ...told.map((x) => x.id), ...s.table.claims.filter((c) => c.role === 'seer').map((c) => c.by)]);
  for (let night = 1; night <= day; night++) {
    if (book.has(night)) continue;
    const gone = new Set((view.facts?.deaths ?? []).filter((d) => d.round < night).map((d) => d.id));
    const id = view.players
      .map((p) => p.id)
      .filter((p) => !used.has(p) && !gone.has(p))
      // the id goes first: hashed last, `bot_1`..`bot_N` bunch up and a person is the one "checked" far too often
      .sort((a, b) => hash(`${a}:${s.matchKey}:${night}:${botId}`) - hash(`${b}:${s.matchKey}:${night}:${botId}`))[0];
    if (!id) continue;
    used.add(id);
    book.set(night, { id, wolf: false });
  }
  return [...[...book].map(([night, x]) => ({ ...x, night })), ...extra].sort((a, b) => a.night - b.night);
}

/** Adds the bot's own head and the table's memory to a view. */
export function dressView(view: BotAiView, s: Pick<LiveTable, 'minds' | 'table' | 'seats' | 'votes' | 'matchKey'> & Partial<Pick<LiveTable, 'chat' | 'dayStartedAt' | 'day'>>, botId: string): BotAiView {
  if (s.table.claims.length) holdClaims(s, botId, view);
  if (view.facts) s.table.known = { names: s.seats.map((p) => [p.id, plainName(p.name)]), rounds: view.facts.rounds.map((x) => ({ d: x.round, v: x.votes.map((v): [string, string] => [v.voter, v.target]), out: x.lynched })), died: view.facts.deaths.map((d): [string, number, string | undefined] => [d.id, d.round, d.how]), talked: view.facts.said.map((x): [string, number] => [x.id, x.n]) };
  const looks = seerBook(view, s, botId);
  if (looks?.length) view.looks = looks;
  if (looks && s.table.sealedDay) view.sealed = s.table.sealedDay;
  const mind = s.minds.minds[botId];
  if (mind) view.mind = mind;
  view.seed = s.matchKey;
  const me = view.players.find((p) => p.id === botId);
  if (me && s.chat) view.worn = wornHabits(personaOf(plainName(me.name)), s.chat.filter((c) => c.senderId === botId).map((c) => c.text));
  if (s.table.newbie) view.newbie = s.table.newbie;
  const short = shortNames(view.players.map((p) => p.name), view.lang === 'en');
  const name = (id: string) => {
    const full = view.players.find((p) => p.id === id)?.name;
    return full ? (short.get(full) ?? full) : '?';
  };
  const deaths = view.facts?.deaths ?? [];
  if (s.table.claims.length) {
    view.pinned = s.table.claims.map((c) => {
      const d = deaths.find((x) => x.id === c.by);
      const dead = !d ? '' : claimProven(c, deaths) ? (view.lang === 'en' ? 'was bitten that very night' : 'bị cắn chết ngay đêm đó') : view.lang === 'en' ? `died (day ${d.round})` : `đã chết (ngày ${d.round})`;
      return { ...c, ...(dead ? { dead } : {}) };
    });
  }
  const history = dayHistory(s.table, view.facts, view.round, name, view.lang === 'en' ? 'en' : 'vi');
  if (history.length) view.history = history;
  if (s.table.acts.length) view.acts = s.table.acts;
  if (s.votes.length) view.votes = s.votes.filter((v) => v.targetId).map((v) => ({ voter: v.voterId, target: v.targetId }));
  // outlives blindBallot: it is what the person said, not the tally
  const plea = view.kind === 'vote' ? Object.entries(s.table.answered ?? {}).filter(([id]) => s.votes.some((v) => v.targetId === id)) : [];
  if (plea.length) view.plea = plea.map(([id, text]) => ({ id, text: text.slice(0, 120) }));
  // what each seat has really done today, for whoever is about to talk about it
  const today = (s.chat ?? []).filter((c) => c.at >= (s.dayStartedAt ?? 0));
  const mine = (list: Array<{ day: number; by: string; at: string }> | undefined, id: string) => [...new Set((list ?? []).filter((x) => x.by === id && x.day === s.day).map((x) => x.at))].slice(-4);
  if (s.chat)
    view.record = s.seats.filter((p) => p.alive).map((p) => {
      const lines = today.filter((c) => c.senderId === p.id);
      return { id: p.id, said: lines.length, ...(lines.length ? { last: lines[lines.length - 1].text } : {}), against: mine(s.table.argued, p.id), backed: mine(s.table.backed, p.id) };
    });
  return view;
}

/** The head the code gives a seat when no model does: feelings, grudges from the board, never a fact of its own. */
export function scriptedHead(view: BotAiView, mind: BotMind): HeadIn {
  const me = view.self.id;
  const living = view.players.filter((p) => p.alive && p.id !== me).map((p) => p.id);
  const short = shortNames(view.players.map((p) => p.name), view.lang === 'en');
  const name = (id: string) => {
    const full = view.players.find((p) => p.id === id)?.name ?? '?';
    return short.get(full) ?? full;
  };
  const votedMe = view.facts?.rounds[view.facts.rounds.length - 1]?.votes.find((v) => v.target === me && living.includes(v.voter));
  // today's lean (the first hunch) is in every head alike. A Seer's check adds nothing here: a surer voice before it
  // has claimed would give it away. Its lean is its scripted ballot, so it does often point at the Wolf it saw; that is
  // meant (a person holding the Seer hints too), and the code keeps its ballot on the Wolf by the check itself.
  const hunch = mind.hunches.find((h) => living.includes(h.id));
  const en = view.lang === 'en';
  const fresh = [...(votedMe ? [{ id: votedMe.voter, level: 3, why: en ? 'voted me yesterday' : 'hôm qua vote t' }] : []), ...(hunch && hunch.id !== votedMe?.voter ? [{ id: hunch.id, level: 2, why: hunch.why }] : [])];
  const top = fresh[0];
  const kept = mind.suspects.filter((s) => living.includes(s.id) && !fresh.some((f) => f.id === s.id));
  return {
    suspects: [...fresh, ...kept].slice(0, 3),
    // only a reason that rests on something that happened reads as a thought; "looks shifty" sounds alike in every head
    ...(top && top.level >= 3 ? { think: en ? `watching ${name(top.id)}, ${top.why}` : `để ý ${name(top.id)}, ${top.why}` } : {}),
  };
}

/** A first ballot comes out of the bot's own head: only the herd reads the board first. */
export function blindBallot(view: BotAiView): BotAiView {
  if (!personaOf(plainName(view.self.name)).herd) delete view.votes;
  return view;
}

// words that any line may hold: two of them together are not a subject
const PLAIN_WORDS = new Set('t tui tao tôi tớ mình em anh chị ông bà m mày nó bả ổng bạn mn ai gì sao nghi vote mà là thì cũng không k ko đâu đó á nha thôi hả v vậy cái chưa rồi đi có bị cho nói chi đừng còn hay với này nãy giờ quá thấy hỏi biết để coi i you u the a to is it and of that not just so me my we'.split(' '));

/** A subject the bots have tossed between themselves for more than four lines: "đoán bừa", "mùi drama". */
export function looped(s: Pick<LiveTable, 'chat' | 'seats' | 'dayStartedAt'>): string | undefined {
  const names = new Set(s.seats.flatMap((p) => plainName(p.name).toLowerCase().split(' ')));
  const bots = new Set(s.seats.filter((p) => p.bot).map((p) => p.id));
  const counts = new Map<string, number>();
  for (const c of s.chat.filter((x) => x.at >= s.dayStartedAt && bots.has(x.senderId)).slice(-7)) {
    const w = c.text.normalize('NFC').toLowerCase().match(/\p{L}+/gu) ?? [];
    const pairs = w.slice(1).map((x, i) => [w[i], x]).filter((p) => p.every((x) => !PLAIN_WORDS.has(x) && !names.has(x)));
    for (const pair of new Set(pairs.map((p) => p.join(' ')))) counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  return [...counts].find(([, n]) => n > 4)?.[0];
}

/** What this unprompted line is about; the table remembers it, so the next one is about something else. */
function intentFor(view: BotAiView, s: LiveTable, botId: string, rng: () => number): { vi: string; en: string; dead?: string } {
  const found = view.facts?.deaths.filter((d) => d.how === 'night' && d.round === view.round) ?? [];
  // the person's own death is the one nobody at a real table would pass over
  const night = (found.find((d) => s.seats.some((p) => p.id === d.id && !p.bot)) ?? found[0])?.id;
  const mind = view.mind;
  // "soi ra" would tell the table who the Seer is: claiming is another turn
  const suspects = (mind?.suspects.length ? mind.suspects : (mind?.hunches ?? [])).filter((x) => !/soi|checked/i.test(x.why));
  const claim = [...s.table.claims].reverse().find((c) => c.role === 'seer');
  const draw = drawIntent(
    s.table.intents,
    {
      me: botId,
      day: view.round,
      seats: s.seats.map((p) => ({ ...p, name: plainName(p.name) })),
      lines: s.chat.filter((c) => c.at >= s.dayStartedAt).map((c) => ({ from: c.senderId, text: c.text })),
      suspects,
      trusts: mind?.trusts ?? [],
      votes: s.votes.filter((v) => v.targetId),
      yesterday: view.facts?.rounds.find((r) => r.round === view.round - 1)?.votes ?? [],
      switched: s.table.switched.filter((x) => x.day === s.day),
      acts: s.table.acts,
      argued: s.table.argued.filter((a) => a.day === s.day),
      ...(night ? { victim: night } : {}),
      lure: view.self.roleId === 'tanner',
      seerInDeck: view.deck?.includes('seer') ?? false,
      ...(claim ? { claim: { by: claim.by, today: claim.day === s.day, ...(claim.wolves[0] ? { at: claim.wolves[0] } : {}) } } : {}),
      nightDone: (s.table.night ?? 0) >= NIGHT_LINES,
      likes: personaIn(s, botId).likes,
      looped: looped(s),
    },
    rng
  );
  if (NIGHT_KINDS.includes(draw.kind)) s.table.night = (s.table.night ?? 0) + 1;
  return { vi: draw.vi, en: draw.en, ...(draw.dead ? { dead: draw.dead } : {}) };
}

/** Each bot brings up an earlier match at most once, and only in a line nobody asked it for. */
function oldFriend(view: BotAiView, s: Pick<LiveTable, 'minds' | 'seats'>, botId: string): void {
  const me = s.seats.find((p) => p.id === botId);
  const person = s.seats.find((p) => !p.bot);
  const memory = s.minds.friends?.find((f) => f.name === plainName(me?.name ?? ''));
  if (!memory || !person || s.minds.mentioned?.includes(botId)) return;
  s.minds.mentioned = [...(s.minds.mentioned ?? []), botId];
  view.oldFriend = { ...memory, player: person.id };
}

/** Whether this bot says something as it votes. */
export const shoutsVote = (name: string, rng: () => number): boolean => rng() > 1 - personaOf(plainName(name)).chat * 0.45;

/** The bot's own note of where its ballot went today, one a day. */
function noteVote(mind: BotMind, day: number, who: string, why: string, en?: boolean): void {
  const head = en ? `day ${day} I voted` : `ngày ${day} t vote`;
  mind.memo = [...mind.memo.filter((m) => !m.startsWith(head)), `${head} ${who}${why ? ` (${why})` : ''}`].slice(-4);
}

/**
 * What of the model's answer goes with the ballot really cast, for recordVote. Every place where code casts another
 * ballot than the model named (here, in the parser, the pack's wish, a claim the bot believes) goes through this:
 * the reason is then the one the bot already holds about that seat, and there is no thought it did not have.
 */
export function ballotWords(d: BotAiDecision | null | undefined, cast: string): { why?: string; sure?: number; think?: string; thinkEn?: string; moved?: boolean } {
  if (d?.kind !== 'vote') return {};
  return d.target === cast && !d.moved ? { why: d.why, sure: d.sure, think: d.think, thinkEn: d.thinkEn } : { moved: true };
}

/** Files a first ballot and the reason behind it, whoever chose it. */
export function recordVote(store: BotMinds, botId: string, day: number, target: string, o: { why?: string; sure?: number; think?: string; thinkEn?: string; moved?: boolean; secret: boolean; names: (id: string) => string; en?: boolean }): void {
  const mind = mindOf(store, botId);
  const rec = store.table && recallOf(store.table, botId, day, strictNames);
  if (rec) o = { ...o, why: o.why && keepTrue(o.why, rec, target), think: o.think && keepTrue(o.think, rec) };
  const known = mind.suspects.find((s) => s.id === target)?.why ?? mind.hunches.find((h) => h.id === target)?.why ?? '';
  const why = target === ABSTAIN ? (o.why ?? (o.moved ? '' : o.en ? 'nobody is suspicious enough' : 'chưa nghi ai đủ')) : (o.why || known);
  mind.day = day;
  const backed = mind.suspects.find((s) => s.id === target && s.level >= 4);
  mind.vote = { target, why: backed?.why ?? why, sure: backed?.level ?? o.sure ?? 2 };
  const who = target === ABSTAIN ? (o.en ? 'nobody' : 'trắng') : o.names(target);
  noteVote(mind, day, who, why, o.en);
  // with a secret, the reason out of its head is what it shows, never what it thinks
  const own = o.en ? (target === ABSTAIN ? `skipping, ${why}` : why ? `voting ${who}, ${why}` : `voting ${who} on a whim`) : target === ABSTAIN ? `bỏ trắng, ${why}` : why ? `vote ${who}, ${why}` : `vote ${who} bừa thôi`;
  // with a secret, or moved by the code with nothing held against that seat: no thought is made up
  const think = o.think || (o.secret || (o.moved && !why) ? '' : own);
  addThought(store, { playerId: botId, day, when: 'vote', think, thinkEn: o.think ? o.thinkEn : undefined, ...(target === ABSTAIN ? {} : { aboutId: target }) });
}

const askSoon = (room: BotRoom, view: BotAiView, what: AskFor, person?: boolean): Promise<BotAiDecision | null> =>
  Promise.race([room.ask(view, what, person).catch(() => null), room.sleep(ASK_DEADLINE_MS).then(() => null)]);

/** A one-language answer (an English Solo table) reads the same from both fields. */
const said = (o: { vi?: string; en?: string } | undefined): BotSay | undefined => {
  const vi = o?.vi ?? o?.en;
  return vi ? { vi, en: o!.en ?? vi } : undefined;
};

interface Ready {
  persona: Persona;
  rules: Parameters<typeof lineFault>[1];
  names: string[];
}

/** Casts the ballot and puts it on this step's board: a line posted in the same step is held against it. */
function cast(s: LiveTable, botId: string, target: string): boolean {
  if (!s.vote(botId, target)) return false;
  s.votes = [...s.votes.filter((v) => v.voterId !== botId), { voterId: botId, targetId: target }];
  return true;
}

/** `casts`: the ballot this bot is about to put in, for a line that goes with it. */
/** seerBook for whoever only holds the table. */
function bookOf(s: LiveTable, botId: string, opening?: string): NonNullable<BotAiView['looks']> | undefined {
  if (!opening && !s.table.claims.some((c) => c.by === botId && c.role === 'seer')) return;
  const view = s.view('chat', botId);
  return view ? seerBook(view, s, botId, opening) : undefined;
}

/**
 * A result of its book as a ready line in its voice: the true thing to say when nothing better passes. Last night's,
 * or with `caught` a Wolf it found if one is still alive.
 */
function lastLook(s: LiveTable, botId: string, rng: () => number, opening?: string, caught?: boolean): { line: BotSay; id: string; wolf: boolean } | null {
  const book = bookOf(s, botId, opening);
  const last = (caught ? [...(book ?? [])].reverse().find((x) => x.wolf && s.seats.some((p) => p.id === x.id && p.alive)) : undefined) ?? book?.at(-1);
  if (!last) return null;
  const recent = s.chat.filter((c) => c.senderId === botId).map((c) => c.text);
  const line = scriptedLine(last.wolf ? 'proofWolf' : 'proofGood', { persona: personaIn(s, botId), name: nameIn(s, last.id), recent, rng });
  return line && { line: { vi: line.vi, en: line.en }, id: last.id, wolf: last.wolf };
}

const noMoreLooks = (s: LiveTable, botId: string, rng: () => number): BotSay | false => {
  const line = scriptedLine('noMoreLooks', { persona: personaIn(s, botId), rng });
  return line ? { vi: line.vi, en: line.en } : false;
};

/** The morning's report of a claimed Seer: its own words if they give exactly that result, a ready line if not. */
async function reportLook(room: BotRoom, job: TableJob): Promise<void> {
  // the first morning without the power: one line saying so, the same from a true and a false claim
  const over = room.live((s) => (s.table.sealedDay === undefined ? null : s.day === s.table.sealedDay ? noMoreLooks(s, job.botId, () => room.rng()) : false));
  if (over) {
    room.live((s) => void delete s.table.claimAt[job.botId]);
    await send(room, job.botId, over, 'bot_seed_can', { when: 'dawn' });
  }
  if (over !== null) return;
  const prep = room.live((s) => {
    const last = bookOf(s, job.botId)?.at(-1);
    const view = last && s.view('chat', job.botId);
    // a night that looked at nobody is left alone: an old look is not told as last night's
    if (!last || !view || last.night !== s.day) return null;
    dressView(view, s, job.botId);
    const who = nameIn(s, last.id);
    view.intent = last.wolf
      ? { vi: `Báo kết quả soi đêm qua: bạn soi «${who}» và thấy là Sói.`, en: `Give last night's check: you looked at «${who}» and saw a Werewolf.` }
      : { vi: `Báo kết quả soi đêm qua: bạn soi «${who}» và thấy là Dân.`, en: `Give last night's check: you looked at «${who}» and saw a Villager.` };
    return { view, last, ready: ready(s, job.botId, room.now()) };
  });
  if (!prep) return;
  const d = await askSoon(room, prep.view, 'owed');
  const written = d?.kind === 'chat' ? said(d) : null;
  const final = room.live((s) => {
    const read = written && parseClaim(written.vi, job.botId, s.seats, 'seer');
    const tells = read && (prep.last.wolf ? read.wolves : read.goods).includes(prep.last.id);
    const own = written && tells && !lineFault(written.vi, { ...ready(s, job.botId, room.now()).rules, recent: [], said: undefined, own: undefined }) ? written : null;
    const line = own ?? lastLook(s, job.botId, () => room.rng())?.line;
    // a claim line reads as naming the Wolf it was written for: the report names its own
    if (line && prep.last.wolf) s.table.claimAt = { ...s.table.claimAt, [job.botId]: prep.last.id };
    else if (line) delete s.table.claimAt[job.botId];
    return line && { line, head: own ? 'bot_claim' : 'bot_claim_can' };
  });
  if (final) await send(room, job.botId, final.line, final.head, { when: 'dawn' });
}

function ready(s: LiveTable, botId: string, now: number, casts?: string): Ready {
  const votes = casts === undefined ? s.votes : [...s.votes.filter((v) => v.voterId !== botId), { voterId: botId, targetId: casts }];
  const self = nameIn(s, botId);
  const plain = (id: string) => plainName(s.seats.find((p) => p.id === id)?.name ?? '');
  const pairs = (list: Array<readonly [string, string]>) => list.map(([a, b]) => [plain(a), plain(b)] as [string, string]);
  const others = [...new Set([...s.chat].reverse().filter((c) => c.senderId !== botId).map((c) => c.senderId))].slice(0, 3);
  const persona = personaIn(s, botId);
  return {
    persona,
    names: s.seats.map((p) => plainName(p.name)),
    rules: {
      recent: s.chat.slice(-10).map((c) => c.text),
      theirs: s.chat.filter((c) => s.seats.some((p) => p.id === c.senderId && !p.bot)).map((c) => c.text),
      own: [...s.chat.filter((c) => c.senderId === botId).map((c) => c.text), ...persona.mau],
      said: s.chat.filter((c) => c.senderId === botId).map((c) => c.text),
      self,
      xung: persona.xung,
      spoke: s.seats.filter((p) => (s.table.total[p.id] ?? 0) > 0).map((p) => plainName(p.name)),
      looks: s.table.used,
      ...(s.seats.filter((p) => / Anh$/.test(plainName(p.name))).length > 1 ? { anhs: s.seats.map((p) => plainName(p.name)) } : {}),
      // nobody is called quiet seconds after daybreak, and only once a day
      noSilence: s.table.quiet || now - s.dayStartedAt < 20_000,
      ...(s.table.asked === s.day ? { noAsk: { names: s.seats.filter((p) => !p.bot).map((p) => nameIn(s, p.id)), toOne: false } } : {}),
      noDemand: s.table.demanded,
      people: s.seats.filter((p) => !p.bot).map((p) => plainName(p.name)),
      truth: {
        recall: recallOf(s.table, botId, s.day, strictNames, { votes: s.votes, said: s.chat, doubted: doubtedBy(s.minds, botId) }),
        book: bookOf(s, botId)?.map((x) => ({ name: plainName(s.seats.find((p) => p.id === x.id)?.name ?? ''), wolf: x.wolf })),
        first: s.day === 1,
        names: s.seats.map((p) => plainName(p.name)),
        self: plainName(s.seats.find((p) => p.id === botId)?.name ?? ''),
        // only a claim already made may be spoken of again: the claim turn itself is the one that opens this
        seer: s.table.claims.some((c) => c.by === botId && c.role === 'seer'),
        voted: [...[...s.votes, ...(casts === undefined ? [] : votes)].map((v) => [v.voterId, v.targetId] as const), ...s.table.switched.map((x) => [x.by, x.from] as const), ...(s.table.cast ?? [])].map(
          ([a, b]) => [plainName(s.seats.find((p) => p.id === a)?.name ?? ''), plainName(s.seats.find((p) => p.id === b)?.name ?? '')] as [string, string]
        ),
        claimed: s.table.claims.filter((c) => c.role === 'seer').map((c) => plainName(s.seats.find((p) => p.id === c.by)?.name ?? '')),
        dead: s.seats.filter((p) => !p.alive).map((p) => plainName(p.name)),
        now: pairs(votes.map((v) => [v.voterId, v.targetId] as const)),
        mine: s.phase === 'day_voting' ? plainName(s.seats.find((p) => p.id === votes.find((v) => v.voterId === botId)?.targetId)?.name ?? '') : undefined,
        against: pairs([...s.table.argued.map((x) => [x.by, x.at] as const), ...s.table.claims.flatMap((c) => c.wolves.map((w) => [c.by, w] as const))]),
        backed: pairs((s.table.backed ?? []).map((x) => [x.by, x.at] as const)),
        moved: [...s.table.switched.map((x) => plain(x.by)), ...(casts === undefined ? [] : [plain(botId)])],
        to: others.map(plain),
      },
    },
  };
}

/** Why somebody asks about a vote or a suspicion. */
const ASKS_WHY = /sao|vì|vi sao|why|how come|lý do|ly do/i;

// words that say nothing of why: "t vote ông, k đổi" has none of any reason
const NO_REASON = /(?<![\p{L}])(?:t|tui|tao|m|mày|bạn|tại|vote|nghi|ngờ|ngợ|thấy|lạ|cấn|k|ko|không|đổi|chưa|chắc|lắm|đâu)(?![\p{L}])/giu;
/** Whether the line takes up anything of the reason. */
const carries = (line: string, reason: string, names: string[]) => touches(line.replace(NO_REASON, ' '), reason.replace(NO_REASON, ' '), [...names, ...shortNames(names).values()]);

/** How often this bot has already given the reason. By its words: said to somebody, their name is "m" or "bạn" in it. */
const toldTimes = (s: LiveTable, botId: string, reason: string) => {
  const names = s.seats.map((p) => plainName(p.name));
  return s.chat.filter((c) => c.senderId === botId && carries(c.text, reason, names)).length;
};

/** The ready-made line that fits what a person typed. */
const SAYS_LINE: Partial<Record<Says, Intent>> = { greet: 'greet', learn: 'teach', rude: 'ribbed', clean: 'nitpick' };

const QUESTION = /\?|(?<![\p{L}])(?:sao|ai|gì|nào|hả|hở|không|who|why|what)(?![\p{L}])/iu;
/** What a ready-made line has to know so as not to be wrong. */
const moment = (s: LiveTable, botId: string, why?: Why) => ({
  day: s.day,
  voting: s.phase === 'day_voting',
  votesOnMe: s.votes.filter((v) => v.targetId === botId).length,
  noDeath: s.seats.every((p) => p.alive),
  asked: why?.t === 'answer' && QUESTION.test(why.text),
});

/** A person who asked something gets an admission or a question back, never a grunt. */
const shortWord = (why: Why): Intent => {
  if (why.t !== 'answer') return 'ack';
  return (why.says && SAYS_LINE[why.says]) || (QUESTION.test(why.text) ? 'answer' : 'ack');
};

/** The ready-made rule, for a rules question the model did not answer. */
const ruleLine = (why: Why, persona: Persona, rng: () => number): BotSay | undefined => {
  if (why.t !== 'answer' || why.says !== 'rule') return;
  const vi = ruleAsked(why.text);
  return vi ? scriptedLine('rule', { persona, why: { vi, en: ruleAsked(why.text, 'en') ?? vi }, rng }) : undefined;
};

/** The canned line for a reason to speak, from this bot's own head. */
function fallbackLine(s: LiveTable, botId: string, why: Why, r: Ready, rng: () => number, victim?: string): BotSay | null {
  const mind = mindOf(s.minds, botId);
  // somebody is waiting on it: asked by a person, named, or up on the gallows
  const owed = why.t === 'defend' || why.t === 'accused' || (why.t === 'answer' && why.human);
  const say = (intent: Intent, about?: string, reason?: string) =>
    (owed ? scriptedAgain : scriptedLine)(intent, { persona: r.persona, name: about, why: reason ? { vi: reason, en: reason } : undefined, recent: r.rules.recent, rng, used: s.table.used ?? [], ...moment(s, botId, why), told: !!reason && s.chat.some((c) => c.senderId === botId && c.text.includes(reason)) });
  const vote = s.votes.find((v) => v.voterId === botId)?.targetId;
  const top = mind.suspects.find((x) => s.seats.some((p) => p.id === x.id && p.alive));
  switch (why.t) {
    case 'seed':
    case 'voted':
      return null;
    case 'accused':
      return say('defend');
    case 'claim':
      return say(!why.clean ? 'claim' : why.at === why.by ? 'claimBare' : 'claimClean', why.at);
    case 'rally':
      return say('rally', why.at);
    case 'defend':
      return say('defend');
    case 'hit':
      return say(why.prop === 'rose' ? 'rose' : 'hit');
    case 'nudge':
      return say('nudge');
    case 'open':
      if (rng() < 0.6) {
        if (!victim) return say('dawnQuiet');
        // a death somebody has already spoken of is no news
        const table = s.seats.map((p) => plainName(p.name));
        if (!s.chat.slice(-10).some((c) => namesDead(c.text, victim, table, s.en))) return say('dawnDeath', victim);
      }
      return top ? say(top.level >= 3 ? 'suspect' : 'hunch', nameIn(s, top.id), top.why) : say('noIdea');
    case 'answer':
      if (ASKS_WHY.test(why.text) && why.toMe) {
        // the same reason a third time is no answer
        const worn = Boolean(mind.vote?.why) && toldTimes(s, botId, mind.vote!.why) >= 2;
        if (worn) return say(shortWord(why));
        if (vote && vote !== ABSTAIN) return mind.vote?.target === vote && mind.vote.why ? say('why', undefined, mind.vote.why) : say('whyRandom');
        if (top) return say('suspect', nameIn(s, top.id), top.why);
      }
      // asked whom: the name in its head, never a shrug from the stock
      if (ASK_WHOM.test(why.text) && (why.toMe || why.human)) {
        if (vote && /vote|chọn|voting/i.test(why.text)) return vote === ABSTAIN ? say('blank') : say('shout', nameIn(s, vote));
        return top ? say(top.level >= 3 ? 'suspect' : 'hunch', nameIn(s, top.id), top.why) : say('noIdea');
      }
      // to a person something is always said; between bots the line has to fit what was said, or there is none
      if (why.says === 'rule') return ruleLine(why, r.persona, rng) ?? null;
      // nothing ready-made ribs a newcomer kindly: that one is the model's, or nobody's
      if (why.says === 'tease') return null;
      const intent = why.says && SAYS_LINE[why.says];
      if (intent) return say(intent);
      // out of fitting grunts, a person still hears something: an admission
      if (why.human) return say(shortWord(why)) ?? say('answer');
      if (why.toMe && /(?<![\p{L}])(?:nghi|vote|treo|sói|gian|ngờ|im re|suspect|wolf)(?![\p{L}])/iu.test(why.text)) return say('defend');
      if (/=\)\)|haha|hihi|:\)/i.test(why.text)) return say('teased');
      return /\?|(?<![\p{L}])(?:sao|ai|gì|nào|hả|who|why|what)(?![\p{L}])/iu.test(why.text) ? say('answer') : null;
    case 'chat':
      if (rng() < 0.5) return say('smalltalk');
      if (!top || rng() < 0.3) return say('noIdea');
      return say(top.level >= 3 ? 'suspect' : 'hunch', nameIn(s, top.id), top.why);
  }
}

/** Types the line, then posts it: only a line that is going to appear is ever shown being typed. */
const RUSHED_MS = 3000;
/** Between two lines on the table. */
const LINE_GAP_MS = 2500;
/** How long another's point is too fresh to be made again. */
const SAID_NOW_MS = 20_000;
const OWED_LINE = /^bot_(reply|follow|claim|seed|defend|accused|rv_said|rv_moved)/;
/** A ready-made line that is no answer to a person is not said this soon after one of theirs: silence beats it. */
const AFTER_PERSON_MS = 4000;
const READY_MADE = /_can$|^bot_ack$/;
/** Ready-made, but an answer to what was said, or game information (a ballot that moves must not move in silence). */
const STILL_SAID = /^bot_(reply|follow|claim|rv_said|rv_moved)/;

/** The line as posted, or the plain truth about the ballot where it says otherwise. No second call to the model. */
function honest(s: LiveTable, botId: string, line: { vi: string; en: string | undefined }, persona: Persona, said: string[]): { vi: string; en: string | undefined } {
  const names = s.seats.map((p) => plainName(p.name));
  const on = s.votes.find((v) => v.voterId === botId)?.targetId;
  const held = !on ? undefined : on === ABSTAIN ? null : plainName(s.seats.find((p) => p.id === on)?.name ?? '');
  const voting = s.phase === 'day_voting';
  if (![line.vi, line.en].some((x) => x && ballotLie(x, held, names, voting))) return line;
  const vote = mindOf(s.minds, botId).vote;
  // a reason that would tell what the role knows stays in the head
  const why = vote && vote.target === on && !/soi|checked/i.test(vote.why) ? vote.why : '';
  const who = held ? (shortNames(names, s.en).get(held) ?? held) : '';
  const t = persona.xung;
  const vi = held === undefined ? `${t} chưa vote, còn đang coi` : held === null ? `${t} để trắng` : `${t} đang vote ${who}${why ? `, ${toSelf(why, t)}` : ''}`;
  const en = held === undefined ? 'i have not voted yet, still looking' : held === null ? 'i am voting blank' : `my vote is on ${who}${why ? `, ${why}` : ''}`;
  return { vi: styleLine(vi, persona, said), en: s.en ? en : styleLine(vi, persona, said) };
}

async function send(room: BotRoom, botId: string, line: BotSay, idHead: string, opts: { when: 'dawn' | 'vote' | 'revote'; along?: (s: LiveTable) => void; apart?: boolean; crowded?: () => void; beaten?: (s: LiveTable, vi: string) => boolean; /** Somebody asked this bot: it is said even if the point was just made. */ waited?: boolean; /** A person is waiting: typed no later than this. */ by?: number; /** The person answered: spoken to, not named. */ you?: string }): Promise<boolean> {
  const plan = room.live((s) => {
    if (!s.seats.some((p) => p.id === botId && p.alive && p.bot)) return null;
    const persona = personaIn(s, botId);
    const names = s.seats.map((p) => plainName(p.name));
    const said = [...names, ...shortNames(names).values()];
    const own = s.chat.filter((c) => c.senderId === botId).map((c) => c.text);
    const cast = new Set(s.seats.filter((p) => p.bot).map((p) => plainName(p.name)));
    let typed = ownPronouns(casualNames(line.vi, names, (n) => (cast.has(n) ? honorific(n) : undefined), s.en), persona, names);
    if (idHead.startsWith('bot_reply')) {
      const person = [...s.chat].reverse().map((c) => s.seats.find((p) => p.id === c.senderId)).find((p) => p && !p.bot);
      if (person) typed = meant(typed, plainName(person.name), names);
    }
    if (opts.you && !s.en) typed = toYou(typed, plainName(opts.you), persona, names);
    const before = s.chat[s.chat.length - 1]?.text ?? '';
    const worn = wornHabits(persona, own);
    const vi = styleLine(dropHabits(trimTics(typed, own, before), worn), persona, said);
    // a phase about to end gets the line at once, without the typing
    const ms = s.endsAt && s.endsAt - room.now() < 3500 ? 0 : Math.min(typingMs(vi, persona), idHead.startsWith('bot_claim') ? 2500 : Infinity, Math.max(500, (opts.by ?? Infinity) - room.now()));
    return { line: { vi, en: line.en && styleLine(dropHabits(trimTics(casualNames(line.en, names, undefined, true), own, before), worn), persona, said) }, ms };
  });
  if (!plan || !plan.line.vi) return false;
  const key = (line as { key?: string }).key;
  if (plan.ms) {
    room.typing({ playerId: botId, channel: 'main', ms: plan.ms });
    const wait = room.pace?.(plan.ms) ?? plan.ms;
    if (wait) await room.sleep(wait);
  }
  // a phone cannot read a line a second: what can wait does, what says nothing is dropped
  const urgent = /^bot_(reply|claim|seed|defend|rv_moved)/.test(idHead);
  // grunts, ready-made vote reports and idle openers; a ready-made answer or defence says something and waits
  const cheap = /^bot_ack|^bot_(voted|chat|open|nudge|rv_said|rv_shout)_can$/.test(idHead);
  for (let i = 0; !urgent && i < 8; i++) {
    const gap = room.live((s) => {
      const left = LINE_GAP_MS - (room.now() - (s.chat[s.chat.length - 1]?.at ?? -Infinity));
      if (left <= 0) return 0;
      return cheap || (s.endsAt && s.endsAt - room.now() < left + 300) ? -1 : left;
    });
    if (gap === null || gap === undefined || gap < 0) return false;
    const wait = gap && (room.pace?.(gap) ?? gap);
    if (!wait) break;
    await room.sleep(wait);
  }
  while (opts.apart) {
    const at = room.live((s) => ({ gap: APART_MS - (room.now() - (s.table.movedAt ?? -Infinity)), left: s.endsAt ? s.endsAt - room.now() : Infinity }));
    if (!at) return false;
    if (at.gap <= 0) break;
    if (at.left - at.gap < APART_MS) return opts.crowded?.(), false;
    const wait = room.pace?.(at.gap) ?? at.gap;
    if (!wait) break;
    await room.sleep(wait);
  }
  let ask: { view: BotAiView; entry: BotThought; seats: LiveTable['seats']; first: boolean } | undefined;
  const posted = Boolean(
    room.live((s) => {
      if (!s.seats.some((p) => p.id === botId && p.alive && p.bot)) return false;
      if (key && !(line as { again?: boolean }).again && s.table.used?.includes(key)) return false;
      // two of its lines on top of each other read as a machine: a throwaway one gives way (not an answer or a claim)
      if (!OWED_LINE.test(idHead) && room.now() - (s.table.spoke[botId] ?? -Infinity) < RUSHED_MS) return false;
      if (READY_MADE.test(idHead) && !STILL_SAID.test(idHead) && s.chat.some((c) => room.now() - c.at < AFTER_PERSON_MS && s.seats.some((p) => p.id === c.senderId && !p.bot))) return false;
      // somebody else typed the very same words while this one was typing
      // (a word or two is what anybody types: only right on top of it)
      if (s.chat.slice(plan.line.vi.trim().split(/\s+/).length <= 2 ? -1 : -3).some((c) => c.text === plan.line.vi)) return false;
      if (opts.beaten?.(s, plan.line.vi)) return false;
      // the same point in other words a moment after somebody else made it: nobody waits for that
      if (!opts.waited && !OWED_LINE.test(idHead) && !/^bot_(rally|voted|rv_)/.test(idHead) && !s.table.claims.some((c) => c.by === botId && c.role === 'seer')) {
        const justNow = s.chat.filter((c) => c.senderId !== botId && room.now() - c.at < SAID_NOW_MS && s.seats.some((p) => p.id === c.senderId)).map((c) => ({ who: c.senderId, text: c.text }));
        if (samePhrase(plan.line.vi, justNow, s.seats.map((p) => plainName(p.name)))) return false;
      }
      // the count is the match's own: the same match gives the same ids
      // a ballot that goes with a line moves in the same step as the line
      opts.along?.(s);
      // whom the line is at: the ballot it goes with, else the person it answers
      const on = s.votes.find((v) => v.voterId === botId)?.targetId;
      const spoke = idHead.startsWith('bot_reply') ? [...s.chat].reverse().find((c) => s.seats.some((p) => p.id === c.senderId && !p.bot))?.senderId : undefined;
      const seated = s.seats.map((p) => plainName(p.name));
      // in an answer the bare name is the one being answered, whoever the ballot is on
      for (const id of [spoke, on]) {
        const aimed = plainName(s.seats.find((p) => p.id === id)?.name ?? '');
        if (aimed) plan.line = { ...plan.line, vi: inFull(plan.line.vi, aimed, seated) };
      }
      // the ballot may have moved, or landed, since this was written
      plan.line = honest(s, botId, plan.line, personaIn(s, botId), s.seats.map((p) => plainName(p.name)));
      const opening = idHead.startsWith('bot_claim') ? s.table.claimAt[botId] : undefined;
      const book = bookOf(s, botId, opening);
      const invented = book && [plan.line.vi, plan.line.en].some((x) => x && offBook(x, botId, s.seats, book));
      // a ready line with a key is a shrug or a stock defence: whoever claimed Seer shows its check instead
      const shrug = Boolean(book && key && /^bot_(reply|follow|ack|defend|accused)/.test(idHead) && isGrunt(key));
      if (invented || shrug) {
        const truth = lastLook(s, botId, () => room.rng(), opening, shrug);
        if (!truth) return false;
        plan.line = { vi: truth.line.vi, en: truth.line.en };
      }
      s.post(botId, plan.line, `${idHead}_${room.now().toString(36)}_${(++s.minds.seq).toString(36)}_${botId}`);
      s.table.spoke[botId] = room.now();
      if (isSilenceTalk(plan.line.vi)) s.table.quiet = true;
      if (isDemandTalk(plan.line.vi)) s.table.demanded = true;
      s.table.used = [...(s.table.used ?? []), ...(key ? [key] : []), ...looksIn(plan.line.vi)];
      const entry = noteSaid(s.minds, botId, s.day, opts.when, plan.line.vi, plan.line.en !== plan.line.vi ? plan.line.en : undefined);
      const table = (s.table.asides ??= {});
      if (entry && !entry.think && (table[botId] ?? 0) < ASIDES_PER_DAY) {
        const view = s.view('think', botId);
        if (view && hasSecret(view) && (table[botId] ?? 0) < (wolfSide(view) ? ASIDES_PER_DAY : 1)) {
          table[botId] = (table[botId] ?? 0) + 1;
          dressView(view, s, botId);
          view.aside = view.lang === 'en' ? (plan.line.en ?? plan.line.vi) : plan.line.vi;
          const thought = s.minds.thoughts.filter((t) => t.playerId === botId && t.think).length;
          ask = { view, entry, seats: s.seats, first: isBigTable(s.seats.length) && wolfSide(view) && thought < WOLF_FIRST_THOUGHTS };
        }
      }
      return true;
    })
  );
  if (ask) void aside(room, ask.view, ask.entry, ask.seats, ask.first);
  return posted;
}

/** The pinned claims written into a head, with what the deaths since have said about them. */
function holdClaims(s: Pick<LiveTable, 'minds' | 'table' | 'seats' | 'matchKey'>, botId: string, view: BotAiView): void {
  claimHead(mindOf(s.minds, botId), botId, s.table.claims, {
    living: s.seats.filter((p) => p.alive).map((p) => p.id),
    deaths: view.facts?.deaths ?? [],
    stubborn: personaIn(s, botId).lay === 'stubborn',
    name: (id) => nameIn(s, id),
    seed: s.matchKey,
    en: view.lang === 'en',
  });
  const mind = mindOf(s.minds, botId);
  // proof (5) ends the doubt
  view.holdout = Object.keys(mind.holds ?? {}).filter((x) => mind.holds![x] && (mind.suspects.find((y) => y.id === x)?.level ?? 0) < 5);
}

/**
 * With nothing to go on the scripted pick is a draw, one per bot, and draws bunch up on a seat. So it is drawn once per
 * living seat and the one fewest others took this morning is kept. A pick with a reason comes out the same every time.
 */
function spreadLean(s: LiveTable, botId: string, living: string[]): string | undefined {
  const taken = (id: string) => living.filter((b) => b !== botId && s.minds.minds[b]?.leant === `${s.day}:${id}`).length;
  let best: string | undefined;
  // a seat nobody has taken cannot be beaten: stop there, each draw works out every bot's ballot
  for (let i = 0; i < living.length && (!best || taken(best)); i++) {
    const id = s.lean?.(botId);
    if (id && living.includes(id) && (!best || taken(id) < taken(best))) best = id;
  }
  if (best) mindOf(s.minds, botId).leant = `${s.day}:${best}`;
  return best;
}

const strictNames = (names: string[]) => shortNames(names, false, true);

/** Everybody this head has held something against: now, earlier, or in a thought of its own. */
function doubtedBy(minds: BotMinds, botId: string): string[] {
  const m = mindOf(minds, botId);
  return [...m.suspects, ...m.hunches].map((x) => x.id).concat(m.eased ?? [], m.vote?.target ?? [], minds.thoughts.flatMap((t) => (t.playerId === botId && t.aboutId ? [t.aboutId] : [])));
}

function trueHead(head: HeadIn, rec: Recall, mind: BotMind): HeadIn {
  const held = (id: string) => mind.suspects.find((x) => x.id === id)?.why ?? mind.hunches.find((x) => x.id === id)?.why ?? '';
  const why = (text: string, id: string) => keepTrue(text, rec, id) || held(id);
  return {
    ...head,
    ...(head.suspects ? { suspects: head.suspects.map((x) => ({ ...x, why: why(x.why, x.id) })) } : {}),
    ...(head.vote ? { vote: { ...head.vote, why: why(head.vote.why, head.vote.target) } } : {}),
    ...(head.memo ? { memo: keepTrue(head.memo, rec) || undefined } : {}),
    ...(head.think ? { think: keepTrue(head.think, rec) || undefined } : {}),
    ...(head.think && keepTrue(head.think, rec) !== head.think ? { thinkEn: undefined } : {}),
  };
}

async function think(room: BotRoom, job: TableJob): Promise<void> {
  let out = false;
  const view = room.live((s) => {
    out = isBigTable(s.seats.length) && !askers(s, 'think', MORNING_ASKERS).includes(job.botId);
    drawHunches(s.minds, s.seats.filter((p) => p.bot).map((p) => p.id), s.seats.filter((p) => p.alive).map((p) => p.id), () => room.rng(), s.en);
    const v = s.view('think', job.botId);
    const mind = mindOf(s.minds, job.botId);
    mind.vote = null;
    mind.eased = mind.weighed = mind.holds = undefined; // a new day, a clean look
    if (mind.day < s.day) pinDays(mind, mind.day);
    mind.day = s.day;
    return v ? dressView(v, s, job.botId) : null;
  });
  if (!view) return;
  // nothing has happened on day one: the hunches are the whole head, no call spent
  const d = view.round > 1 && !out ? await askSoon(room, view, 'think') : null;
  room.live((s) => {
    const mind = mindOf(s.minds, job.botId);
    const living = s.seats.filter((p) => p.alive).map((p) => p.id);
    const secret = hasSecret(view);
    mind.think = mind.thinkEn = undefined; // yesterday's thought is not today's
    const lean = spreadLean(s, job.botId, living);
    if (lean) mind.hunches = [{ id: lean, why: HUNCHES[Math.floor(room.rng() * HUNCHES.length) % HUNCHES.length][s.en ? 1 : 0] }, ...mind.hunches.filter((h) => h.id !== lean)].slice(0, 2);
    const script = scriptedHead(view, mind);
    // with a secret, the code's head is what the bot shows: only a model's own private words count as what it thinks
    if (secret) delete script.think;
    applyHead(mind, s.day, script, living);
    // what the model got wrong of the public game is not kept: the next prompt would read it back as fact
    const rec = recallOf(s.table, job.botId, s.day, strictNames, { votes: s.votes, said: s.chat, doubted: doubtedBy(s.minds, job.botId) });
    if (d?.kind === 'think' && d.head) applyHead(mind, s.day, rec ? trueHead(d.head, rec, mind) : d.head, living);
    // nobody keeps doubting whom it checked and found good: a choice of person, which a secret is allowed to make
    const cleared = new Set(view.seen?.filter((x) => !x.wolf).map((x) => x.id));
    mind.suspects = mind.suspects.filter((x) => !cleared.has(x.id));
    mind.hunches = mind.hunches.filter((x) => !cleared.has(x.id));
    if (mind.vote && cleared.has(mind.vote.target)) mind.vote = null;
    holdClaims(s, job.botId, view);
    const about = secret ? undefined : mind.suspects[0]?.id;
    addThought(s.minds, { playerId: job.botId, day: s.day, when: 'dawn', think: mind.think ?? '', thinkEn: mind.thinkEn, ...(about ? { aboutId: about } : {}) });
  });
}

/** Pushed once it owns up; pushed again it does what somebody of its temper does. */
const pressIntent = (n: number, how: Pushed): Intent => (n === 1 ? 'admit' : (({ snap: 'pushedSnap', laugh: 'pushedLaugh', dodge: 'pushedDodge', askBack: 'pushedAskBack' }) as const)[how]);

const NONSENSE = ['nói nghe không khớp', 'what they said does not add up'];

/**
 * What an answer was worth, once per asker and person a day: fair enough eases the doubt, nonsense feeds it, a dodge
 * moves nothing. A person pushed on counts as one of the day's questions to them.
 */
function followUp(s: LiveTable, botId: string, about: string, read: Verdict): void {
  if (read !== 'xuoi' && s.seats.some((p) => p.id === about && !p.bot)) countQuiz(s.table, about);
  const step = read === 'xuoi' ? -1 : read === 'vo_ly' ? 1 : 0;
  const mind = mindOf(s.minds, botId);
  const key = `${s.day}:${about}`;
  if (!step || mind.judged?.includes(key)) return;
  mind.judged = [...(mind.judged ?? []), key].slice(-30);
  const had = mind.suspects.find((x) => x.id === about);
  // (its own check, level 5, is beyond talk)
  if (had) had.level = had.level >= 5 ? had.level : Math.max(0, Math.min(4, had.level + step));
  else if (step > 0) mind.suspects.push({ id: about, level: 2, why: NONSENSE[s.en ? 1 : 0] });
}

async function talk(room: BotRoom, job: TableJob): Promise<void> {
  const why = job.why ?? { t: 'chat' };
  // bots that have been at one subject that long leave it there; a person asking is still answered
  if (why.t === 'answer' && !why.human && room.live((s) => { const x = looped(s); return Boolean(x && why.text.toLowerCase().includes(x)); })) return;
  // called by name and nothing else: the answer is "what", which no model is needed for (one took it for a stranger's chat)
  if (why.t === 'answer' && why.toMe && !why.follow) {
    const called = room.live((s) => {
      const me = s.seats.find((p) => p.id === job.botId);
      if (!me?.alive || !bareCall(why.text, me.name, s.seats.map((p) => p.name))) return null;
      const r = ready(s, job.botId, room.now());
      return { line: scriptedAgain('called', { persona: r.persona, recent: r.rules.recent, rng: () => room.rng(), used: s.table.used ?? [] }), when: s.phase === 'day_voting' ? ('vote' as const) : ('dawn' as const) };
    });
    if (called?.line) {
      if (!(await send(room, job.botId, called.line, why.human ? 'bot_reply' : 'bot_answer_can', { when: called.when })) && why.human) room.late();
      return;
    }
  }
  let opener: string | undefined;
  // asked why by the one it votes: the answer carries the reason held, or it is no answer
  const held =
    why.t === 'answer' && why.human && !why.follow
      ? room.live((s) => {
          const vote = s.minds.minds[job.botId]?.vote;
          const asker = s.seats.find((p) => p.name === why.from);
          if (!vote?.why || !asker || !asksWhyVote(why.text, [plainName(s.seats.find((p) => p.id === job.botId)?.name ?? '')]) || vote.target !== asker.id || !s.votes.some((v) => v.voterId === job.botId && v.targetId === asker.id)) return undefined;
          const names = s.seats.map((p) => plainName(p.name));
          // one about their keeping quiet is not to be read out at all
          // owed the first time only: asked again, the model's own words are the answer
          return isSilenceTalk(vote.why) || !carries(vote.why, vote.why, names) ? undefined : { why: vote.why, names, told: toldTimes(s, job.botId, vote.why) };
        })
      : undefined;
  // somebody asking this bot: what it answers is remembered, so that pushing on it is known for what it is
  const pushedBy = why.t === 'answer' && why.toMe && !why.follow && why.says !== 'rule' && (PRESSES.test(why.text) || asks(why.text)) ? why.from : undefined;
  let told: string[] = [];
  let temper: Pushed = 'laugh';
  let reason: string | undefined;
  const prep = room.live((s) => {
    // a big table is loud enough: whoever got no ballot call says nothing while the vote runs, unless a person or a
    // claim is waiting for it
    if (s.phase === 'day_voting' && leftOut(s.table, s.day, job.botId) && !(why.t === 'answer' && why.human) && !['accused', 'claim', 'defend', 'seed'].includes(why.t) && !(why.t === 'voted' && why.must)) return null;
    const v = s.view('chat', job.botId);
    if (!v) return null;
    dressView(v, s, job.botId);
    if (why.t === 'answer') {
      // what this head makes of whoever the line is about, when it came from another bot
      const about = why.human ? undefined : (namedSeats(why.text, s.seats.map((p) => p.name)).seats.map((i) => s.seats[i]).find((p) => p.id !== job.botId) ?? s.seats.find((p) => p.name === why.from && p.id !== job.botId));
      const mind = s.minds.minds[job.botId];
      const as = !about ? undefined : mind?.suspects.some((x) => x.id === about.id) ? ('join' as const) : mind?.trusts.includes(about.id) ? ('defend' as const) : undefined;
      if (pushedBy) {
        reason = mind?.vote?.why;
        // a new question gets its own answer: only pressing for the reason, or a bare \"t á?\", pushes on the last one
        const bare = bareAsk(why.text, s.seats.find((p) => p.id === job.botId)?.name ?? '');
        told = bare || PRESSES.test(why.text) ? toldBefore(s.table, job.botId, pushedBy, !PRESSES.test(why.text)) : [];
        temper = pushedOf(s.seats.find((p) => p.id === job.botId)?.name ?? '');
      }
      v.replyTo = { from: why.from, text: why.text, toMe: why.toMe, ...(why.part ? { part: why.part } : {}), ...(why.says ? { says: why.says } : {}), ...(why.human ? {} : { bot: true }), ...(as ? { stance: { as, about: about!.id } } : {}), ...(told.length ? { again: { n: told.length, said: told.slice(-2), how: temper } } : {}), ...(why.follow ? { follow: { q: why.follow.q, ...(why.follow.last ? { last: true } : {}) } } : {}) };
    }
    else if (why.t === 'defend') v.defend = { votes: why.votes, by: why.by };
    else if (why.t === 'hit') v.hitBy = { from: why.from, prop: why.prop };
    else if (why.t === 'nudge') v.nudge = true;
    else if (why.t === 'accused' || why.t === 'claim') v.event = { t: why.t, by: why.by, at: why.at, ...(why.t === 'claim' && why.clean ? { clean: true } : {}) };
    else if (why.t === 'rally') v.event = { t: 'rally', by: '', at: why.at };
    else if (why.t === 'voted') v.event = { t: why.moved ? 'moved' : 'voted', by: '', at: why.at };
    if (why.t === 'open' || why.t === 'chat' || why.t === 'nudge') {
      const { dead, ...intent } = intentFor(v, s, job.botId, () => room.rng());
      v.intent = intent;
      opener = dead;
      if (!v.pinned?.length && !dead) oldFriend(v, s, job.botId);
    }
    return { view: v, ready: ready(s, job.botId, room.now()) };
  });
  const owed = why.t === 'answer' && why.human === true;
  const askedLook = why.t === 'answer' && why.human === true && ASKS_LOOK.test(why.text);
  // the same answer again, turned round, is no answer
  const stale = (line: string) => told.length > 0 && restates(sansProof(line, prep!.ready.rules), reason ? [...told, reason] : told, prep?.ready.names ?? []);
  const pushed = () => (told.length ? pressIntent(told.length, temper) : undefined);
  // (an English room reads the English of a line, so that is what was told)
  const answered = (line: BotSay) => pushedBy && room.live((s) => noteTold(s.table, job.botId, pushedBy, s.en ? line.en || line.vi : line.vi, told));
  if (!prep) {
    if (owed) room.late();
    return;
  }
  // said along with a ballot: in the bot's own words while calls last, and it sets nobody re-thinking
  if (why.t === 'voted') {
    const holds = (s: LiveTable) => s.votes.find((v) => v.voterId === job.botId)?.targetId === why.id;
    if (!room.live(holds)) return;
    const d = room.dry?.('chatter') ? null : await askSoon(room, prep.view, 'chatter');
    const line = room.live((s) => {
      if (!holds(s)) return null;
      if (!why.moved) s.table.shout[why.id] = (s.table.shout[why.id] ?? 0) + 1;
      const r = ready(s, job.botId, room.now());
      const own = d?.kind === 'chat' ? said(d) : undefined;
      // "bỏ Nam" reads as taking the vote off Nam
      const names = r.names.flatMap((n) => [n, n.split(' ').pop()!]).map((n) => escapeRe(n)).join('|');
      // a line that has to tell of a move names where it went
      if (own && (!why.must || own.vi.includes(why.at.split(' ').pop()!)) && !lineFault(own.vi, r.rules) && !new RegExp(`(?<![\\p{L}])bỏ\\s+(?:${names})(?![\\p{L}])`, 'iu').test(own.vi)) return { text: own, head: 'shout' };
      const draw = (used: string[]) => scriptedLine(why.moved ? 'switch' : 'shout', { persona: r.persona, name: why.at, recent: r.rules.recent, rng: () => room.rng(), used, voting: true, day: s.day });
      const canned = draw(s.table.used ?? []) ?? (why.must ? draw([]) : null);
      if (canned) return { text: { vi: canned.vi, en: canned.en }, head: 'shout_can' };
      // a move that has to be told is told, whatever is left in the pool
      return why.must ? { text: { vi: toSelf(`t đổi qua vote ${why.at} nha`, r.persona.xung), en: `switching my vote to ${why.at}` }, head: 'shout_can' } : null;
    });
    if (line) await send(room, job.botId, line.text, why.must ? `${RETHINK_LINE}moved${line.head === 'shout' ? '' : '_can'}` : `${RETHINK_LINE}${line.head}`, { when: 'vote' });
    return;
  }
  if (why.t === 'seed') {
    if (why.report) return reportLook(room, job);
    // already claimed: the morning report says what is new, and the script's older result is not said again
    if (room.live((s) => (s.table.claiming?.[job.botId] === s.day || s.table.claims.some((c) => c.by === job.botId && c.role === 'seer')) && (why.claim ?? parseClaim(why.vi, job.botId, s.seats).role) === 'seer')) return;
    if (room.claim?.(job.botId, why) === false) return;
    // a Seer's claim is the loudest line of the match: the bot says it in its own words
    const target = room.live((s) => {
      const read = parseClaim(why.vi, job.botId, s.seats, 'seer');
      return why.claim === 'seer' || parseClaim(why.vi, job.botId, s.seats).role === 'seer' ? s.seats.find((p) => p.id === read.wolves[0] && p.alive)?.id : undefined;
    });
    // any other scripted claim is game information: said as written, so the other bots can hear it
    if (target) await claimLine(room, job, prep, target);
    else await send(room, job.botId, { vi: why.vi, en: why.en }, 'bot_seed', { when: 'dawn' });
    return;
  }
  // nobody calls the table onto a name its own ballot is not on
  if (why.t === 'rally' && room.live((s) => s.votes.find((v) => v.voterId === job.botId)?.targetId !== why.id)) return;
  const what: AskFor = owed || why.t === 'defend' || why.t === 'accused' || why.t === 'hit' ? 'owed' : 'chatter';
  if (prep.view.self.roleId === 'tanner') prep.ready.rules.noBegging = true;
  // small talk is the first to go when the match runs short of calls: quiet, not a flood of canned lines
  const idle = why.t === 'open' || why.t === 'chat' || why.t === 'nudge' || (why.t === 'answer' && !owed);
  let budget: AskFor = what;
  // somebody called out by another bot answers in any case: a ready-made line costs nothing
  const called = why.t === 'answer' && why.toMe && !why.human;
  // no call left for it: a ready-made line, and only once the table has gone quiet
  let free = false;
  if (idle && room.dry?.(what) && called) free = true;
  else if (idle && room.dry?.(what)) {
    // but no day is silent: a few lines come out of the margin kept under the match's cap
    const spared = room.live((s) => {
      const used = s.table.spared?.day === s.day ? s.table.spared.n : 0;
      if (used >= SPARED_A_DAY) return false;
      s.table.spared = { day: s.day, n: used + 1 };
      return true;
    });
    if (spared) budget = 'rethink';
    else if (room.live((s) => room.now() - (s.chat.at(-1)?.at ?? s.dayStartedAt) < SILENCE_MS)) {
      // nothing was said, so it does not count against the lines the table starts by itself today
      room.live((s) => (why.t === 'nudge' ? s.table.nudges-- : why.t === 'answer' ? 0 : s.table.own--));
      return;
    } else free = true;
  }
  let d = free ? null : await askSoon(room, prep.view, budget, owed);
  // the line's bones against what the others just said and all this bot has said; its own claim may be told again
  const apes = (vi: string, rules: LineRules, own: boolean) =>
    Boolean(
      room.live((s) => {
        if (s.table.claims.some((c) => c.by === job.botId && c.role === 'seer') && /(?<!\p{L})(?:soi|tiên tri|seer|checked)(?!\p{L})/iu.test(vi)) return false;
        const said = s.chat.filter((c) => s.seats.some((p) => p.id === c.senderId));
        const others = said.filter((c) => c.senderId !== job.botId).slice(-8);
        const mine = own ? said.filter((c) => c.senderId === job.botId) : [];
        return parroting(sansProof(vi, rules), [...others, ...mine].map((c) => c.text), s.seats.map((p) => plainName(p.name)));
      })
    );
  // a few words of somebody's handed straight back, from the last five lines or the last 25 seconds of today
  const nods = (vi: string, since?: Set<string>) =>
    Boolean(
      room.live((s) => {
        if (s.table.claims.some((c) => c.by === job.botId && c.role === 'seer') && /(?<!\p{L})(?:soi|tiên tri|seer|checked)(?!\p{L})/iu.test(vi)) return false;
        const others = s.chat.filter((c) => c.at >= s.dayStartedAt && c.senderId !== job.botId && s.seats.some((p) => p.id === c.senderId));
        const now = room.now();
        const lately = others.filter((c, i) => (since ? !since.has(c.id) : i >= others.length - 5 || now - c.at <= 25_000));
        return shortEcho(vi, lately.map((c) => c.text), s.seats.map((p) => plainName(p.name)));
      })
    );
  // what it typed today and where its ballot is: a line may not deny either
  const denies = (vi: string) =>
    room.live((s) =>
      deniesSelf(vi, {
        own: s.chat.filter((c) => c.senderId === job.botId && c.at >= s.dayStartedAt).map((c) => c.text),
        voted: s.votes.filter((v) => v.voterId === job.botId).flatMap((v) => s.seats.filter((p) => p.id === v.targetId).map((p) => plainName(p.name))),
        to: why.t === 'answer' ? plainName(why.from) : undefined,
        names: s.seats.map((p) => plainName(p.name)),
      })
    ) ?? null;
  /** A claimed Seer's result read out again nearly word for word. */
  const readAgain = (vi: string) =>
    Boolean(room.live((s) => s.table.claims.some((c) => c.by === job.botId && c.role === 'seer') && parroting(vi, s.chat.filter((c) => c.senderId === job.botId).map((c) => c.text), s.seats.map((p) => plainName(p.name)), 0.8)));
  // two bots asked at once never saw each other's draft: compared again with what went up since, as the line goes out
  let beaten: ((s: LiveTable, vi: string) => boolean) | undefined;
  const spoken = (x: BotAiDecision | null) => (x?.kind === 'chat' && said(x) ? { ...said(x)!, vi: dropYes(ownSelf(said(x)!.vi, prep.ready.persona.xung), why.t === 'answer' && why.toMe ? why.text : undefined), act: x.act } : null);
  /** Somebody is waiting and there is no line of its own: the name in its head if they asked whom, else a short word. */
  const shortLine = (s: LiveTable) => {
    const r = ready(s, job.botId, room.now());
    if (why.t === 'answer' && ASK_WHOM.test(why.text)) {
      const named = fallbackLine(s, job.botId, why, r, () => room.rng(), victim);
      if (named && clean(named.vi, r.rules)) return named;
    }
    return scriptedAgain(why.t === 'defend' ? 'defend' : (pushed() ?? shortWord(why)), { persona: prep.ready.persona, recent: r.rules.recent, rng: () => room.rng(), used: s.table.used ?? [], ...moment(s, job.botId, why) });
  };
  // it called for a packmate's rope and somebody is waiting: written again once, the second draft judged as usual
  const redone = d?.kind === 'chat' && d.refused && what === 'owed' ? d.refused : undefined;
  // with the very instruction a copied line gets: words of its own for a refused line would mark who got them
  if (redone) d = await askSoon(room, { ...prep.view, redo: redone, aped: true }, what, owed);
  let own = spoken(d);
  // a bare "ừ" is worth typing only to somebody waiting for it
  if (own && !owed && ONLY_YES.test(own.vi)) return;
  const night = prep.view.facts?.deaths.find((x) => x.how === 'night' && x.round === prep.view.round)?.id;
  const victim = prep.view.players.find((p) => p.id === night)?.name;
  // idle talk about the night is rationed, whoever starts it
  const drawn = prep.view.intent && room.live((s) => NIGHT_KINDS.includes(s.table.intents.drawn[s.table.intents.drawn.length - 1]?.kind as never));
  if (own && idle && !drawn && aboutNight(own.vi, victim) && room.live((s) => (s.table.night = (s.table.night ?? 0) + 1) > NIGHT_LINES)) return;
  // the word on a death goes out: a line without the name, or a faulty one, gives way to the ready-made one
  if (opener && own && (!namesDead(own.vi, opener, prep.view.players.map((p) => plainName(p.name)), prep.view.lang === 'en') || lineFault(own.vi, { ...prep.ready.rules, mourning: true }))) own = null;
  if (own) {
    const now = room.live((s) => ready(s, job.botId, room.now()).rules) ?? prep.ready.rules;
    // in an answer "ông", "bà", "m" is the one being answered, not just anybody who spoke lately
    const rules = { ...now, mourning: Boolean(opener), toPerson: why.t === 'answer' && why.human === true, noBegging: prep.ready.rules.noBegging, ...(now.noAsk ? { noAsk: { ...now.noAsk, toOne: owed } } : {}), ...(now.truth ? { truth: { ...now.truth, past: Boolean(prep.view.oldFriend), ...(why.t === 'answer' ? { to: [plainName(why.from)] } : {}) } } : {}) };
    // giving a person's own words back is how people answer: their question is no line to steer clear of. The whole
    // of it over again still is.
    // (several lines typed in a row come as one, joined by " / "; a player can type that too, so the whole is read
    // as well as its pieces)
    const typed = why.t === 'answer' && why.human ? [...new Set([why.text, ...why.text.split(' / ')])] : [];
    if (typed.length) {
      rules.recent = rules.recent.filter((x) => !typed.includes(x));
      rules.own = [...(rules.own ?? []), ...typed];
    }
    // an answer goes back over what was said to it: the person or bot answered is no line to steer clear of, and
    // another bot's only when half of this one is in it
    if (why.t === 'answer' || why.t === 'defend' || why.t === 'hit' || why.t === 'accused') {
      rules.answering = prep.view.players.map((p) => p.name);
      if (why.t === 'answer') rules.recent = rules.recent.filter((x) => x !== why.text);
    }
    // asked for a reason: saying it again is what a person does
    if (why.t === 'answer' && ASKS_WHY.test(why.text)) Object.assign(rules, asAskedAgain(rules));
    // a question this bot opens on its own, to somebody the table has asked enough today, is not sent
    if (why.t === 'chat' || why.t === 'open' || why.t === 'nudge') Object.assign(rules, room.live((s) => ({ noPush: askedOut(s.table).map((id) => nameIn(s, id)) })));
    // what is left of a cut line, unless that is only their question back or nothing at all
    const cut = (line: string): string | null => {
      const rest = unworn(line, rules);
      return rest.split(/\s+/).length >= 3 && (isProof(rest, rules) || (!(why.t === 'answer' && (copies(rest, [why.text]) || asksBack(rest, why.text))) && !bareStock(rest, rules.answering ?? []))) ? rest : null;
    };
    // most of the line being their words is reading it out, however the echo rule was eased
    // the pieces and the whole burst: a payload cut up with " / " is still their words
    const readOut = typed.length ? [...typed, typed.join(' ')] : undefined;
    // another bot's line said back to it: whoever wrote what is being answered, it is not this one's to say again
    const aped = (vi: string) => why.t === 'answer' && mostly(vi, [why.text]);
    const nameOnly = (vi: string) => why.t === 'answer' && Boolean(why.human) && asks(why.text) && bareName(vi, why.text, prep.ready.names);
    // asked for a reason, its own again is what a person says
    const again_why = why.t === 'answer' && ASKS_WHY.test(why.text);
    const parrot = (vi: string) => apes(vi, rules, !again_why);
    let fault: import('./botVoice.ts').LineFault | 'parrot' | 'denial' | null = (readOut && copies(sansResult(own.vi, rules), readOut)) || aped(sansProof(own.vi, rules)) ? 'echo' : (lineFault(own.vi, rules) ?? (nameOnly(own.vi) ? 'who' : stale(own.vi) ? 'repeat' : null));
    const near = fault;
    if ((!fault || fault === 'echo' || fault === 'repeat') && parrot(own.vi)) fault = 'parrot';
    // when only the bones of it match somebody's, a line waited or called for is said as written: in 45 blind pairs
    // the rewrite was no better unless the line was near verbatim or the bot's own again
    const waited = what === 'owed' || called;
    const ownAgain = (vi: string) => Boolean(room.live((s) => parroting(sansProof(vi, rules), s.chat.filter((c) => c.senderId === job.botId).map((c) => c.text), s.seats.map((p) => plainName(p.name)))));
    if (fault === 'parrot' && waited && !near && (again_why || !ownAgain(own.vi))) fault = null;
    if (!fault && readAgain(own.vi)) fault = 'repeat';
    // denying its own line or ballot is worse than any fault of manner
    const denied = denies(own.vi);
    if (denied) fault = 'denial';
    // somebody called out keeps what is new in their answer instead of falling back to a grunt
    if (called && (fault === 'echo' || fault === 'repeat' || fault === 'parrot')) {
      const rest = cut(own.vi);
      if (rest && !lineFault(rest, rules) && !stale(rest) && !parrot(rest)) {
        own = { ...own, vi: rest };
        fault = null;
      }
    }
    // somebody's few words handed back: not said. Whoever is waiting or calling gets the line as written: in 20 blind
    // pairs the rewrite read no more like a person (6 to 11, 10 even) and made things up or drifted more often.
    if (!fault && !opener && !waited && nods(own.vi)) {
      dropped.on?.(prep.view.self.name, 'parrot', own.vi);
      return;
    }
    if (fault) {
      dropped.on?.(prep.view.self.name, fault, own.vi);
      const aping = fault === 'parrot';
      // nobody waits and nobody called: a copy is simply not said
      if (aping && !waited) return;
      const anew = aping || fault === 'denial';
      // a second call only for words somebody is waiting for, or a copy that another idea can replace; whoever was
      // called out says the ready-made one
      // (a line that called on the dead is worth writing again too)
      if (what !== 'owed' && !((anew || fault === 'dead') && !room.dry?.(what))) {
        if (!called || anew) return;
        own = null;
      } else {
        if (!redone) d = await askSoon(room, { ...prep.view, redo: own.vi, ...(aping ? { aped: true } : {}), ...(denied ? { denied } : {}) }, what, owed);
        own = spoken(d);
        // bots among themselves can simply keep quiet
        if (own && what !== 'owed' && (parrot(own.vi) || denies(own.vi) || nods(own.vi))) return;
        if (own && denies(own.vi)) own = null;
        // (the same point once more is not judged here: said as written it still beats a ready-made line)
        const again = own && lineFault(own.vi, rules);
        if (own && ((readOut && copies(sansResult(own.vi, rules), readOut)) || aped(sansProof(own.vi, rules)) || nameOnly(own.vi))) own = null;
        // a second draft that only sounds like something already said still beats a ready-made line, as written.
        // Anything else wrong with it, or one of its own lines over again, and it goes.
        else if (own && again && !((again === 'echo' || again === 'repeat') && !lineFault(own.vi, { ...rules, recent: [], said: undefined, looks: undefined }))) own = null;
        // chatter nobody waits for is dropped; a bot the table is on still says something
        if (!own && what !== 'owed' && !called) return;
        // nothing usable: a short word instead (whom it looked at has its own true answer, below)
        if (!own && !(held && !held.told) && !(askedLook && room.live((s) => bookOf(s, job.botId)))) {
          const short = ruleLine(why, prep.ready.persona, () => room.rng()) ?? room.live(shortLine);
          if (short && (await send(room, job.botId, short, why.t === 'answer' && why.follow ? 'bot_follow_can' : owed ? 'bot_reply' : 'bot_ack', { when: 'dawn' }))) answered(short);
          else if (owed) room.late();
          return;
        }
      }
    }
    if (own && what !== 'owed') {
      const seen = new Set(room.live((s) => s.chat.map((c) => c.id)) ?? []);
      beaten = (s, vi) => parroting(sansProof(vi, rules), s.chat.filter((c) => !seen.has(c.id) && c.senderId !== job.botId).map((c) => c.text), s.seats.map((p) => plainName(p.name))) || (!opener && nods(vi, seen));
    }
  }
  const canned = (s: LiveTable) => {
    const r = ready(s, job.botId, room.now());
    const press = pushed();
    const draw = () =>
      press
        ? (owed ? scriptedAgain : scriptedLine)(press, { persona: r.persona, recent: r.rules.recent, rng: () => room.rng(), used: s.table.used ?? [], ...moment(s, job.botId) })
        : opener
        ? scriptedLine('dawnDeath', { persona: r.persona, name: opener, recent: r.rules.recent, rng: () => room.rng(), used: s.table.used ?? [], ...moment(s, job.botId) })
        : fallbackLine(s, job.botId, free && !called ? { t: 'chat' } : why, r, () => room.rng(), victim);
    let out = draw();
    // a free line is what stands between the table and silence: draw again rather than drop it
    for (let i = 0; (free || opener) && i < 6 && out && lineFault(out.vi, r.rules); i++) out = draw();
    return out;
  };
  // asked whom it checked, a claimed Seer says so at once: a line that dodges gives way to last night's result
  const looked = askedLook
      ? room.live((s) => {
          const read = own && parseClaim(own.vi, job.botId, s.seats, 'seer');
          if (s.table.sealedDay !== undefined && why.t === 'answer' && /(?:đêm|tối) qua|last night/iu.test(why.text)) {
            const line = noMoreLooks(s, job.botId, () => room.rng());
            return line && s.table.claims.some((c) => c.by === job.botId && c.role === 'seer') ? { line } : null;
          }
          return read && (read.wolves.length || read.goods.length) ? null : lastLook(s, job.botId, () => room.rng());
        })
      : null;
  if (looked) own = null;
  let line = looked ? looked.line : own ? { vi: own.vi, en: own.en } : room.live(canned);
  // one impatient canned line a day is enough
  if (!own && !free && why.t === 'nudge' && !room.live((s) => (s.table.nudged === s.day ? false : (s.table.nudged = s.day)))) return;
  // the canned lines pass the same checks: no third time for a reason, no second remark about silence
  if (!own && !owed && line && why.t !== 'rally' && why.t !== 'accused' && room.live((s) => lineFault(line!.vi, ready(s, job.botId, room.now()).rules))) return;
  // somebody is waiting: they still get an answer, never one that would not pass as a written line
  if (!own && !looked && owed && line && room.live((s) => !clean(line!.vi, ready(s, job.botId, room.now()).rules))) line = ruleLine(why, prep.ready.persona, () => room.rng()) ?? room.live(shortLine);
  // asked again and it is the very line over: a short word instead of the same one
  const bare = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (held?.told && line && room.live((s) => s.chat.some((c) => c.senderId === job.botId && bare(c.text) === bare(line!.vi)))) {
    line = ruleLine(why, prep.ready.persona, () => room.rng()) ?? room.live(shortLine);
    own = null;
  }
  // nothing of the reason in what was written: the reason itself is the answer, with no second call
  if (held && !held.told && !looked && !(line && carries(line.vi, held.why, held.names))) {
    const vi = /^(?:tại|vì|do)\s/iu.test(held.why) || prep.view.lang === 'en' ? held.why : `tại ${held.why}`;
    // a reason the cards show to be untrue is not read out for it
    const fault = room.live((s) => lineFault(vi, { ...ready(s, job.botId, room.now()).rules, recent: [], said: undefined, looks: undefined }));
    if (fault !== 'false' && fault !== 'vulgar') {
      line = { vi, en: vi };
      own = null;
    }
  }
  if (!line) {
    if (owed) room.late();
    return;
  }
  const when = room.live((s) => (s.phase === 'day_voting' ? ('vote' as const) : ('dawn' as const))) ?? 'dawn';
  // "_can": a line of its own argues nothing, so nobody spends a call weighing it
  // "_dead": a ready-made word on a death waits its turn where other ready-made openers are dropped
  if (line && (await send(room, job.botId, line, `bot_${why.t === 'answer' && why.follow ? 'follow' : owed ? 'reply' : why.t}${opener ? '_dead' : ''}${own ? '' : '_can'}`, { when, beaten: own ? beaten : undefined, waited: why.t === 'answer' && why.toMe, by: why.t === 'answer' && why.human && !why.follow && why.since !== undefined ? why.since + ANSWER_BY_MS : undefined, you: why.t === 'answer' && why.human ? why.from : undefined }))) {
    if (own) room.act?.(job.botId, own.act, line.vi);
    answered(line);
    // the model that wrote the reaction is the one that read the answer; a ready-made line has read nothing
    const read = own && why.t === 'answer' && why.follow && d?.kind === 'chat' ? d.doc : undefined;
    if (read && why.t === 'answer') room.live((s) => followUp(s, job.botId, why.follow!.about, read));
  } else if (owed) room.late();
  // refused (a person had just typed, say): the dead are still unspoken of, so the draw is given back to be drawn again
  else if (opener)
    room.live((s) => {
      const drawn = s.table.intents.drawn;
      const i = drawn.map((d) => NIGHT_KINDS.includes(d.kind)).lastIndexOf(true);
      if (i < 0) return;
      s.table.intents.drawn = drawn.filter((_, k) => k !== i);
      s.table.night = Math.max(0, (s.table.night ?? 0) - 1);
    });
}

/** The small answer of whoever is left, after dark or for a speaker who died: it claims nothing. */
export function lateLine(names: string[], recent: string[], rng: () => number, used: string[] = []): { at: number; line: BotSay } | null {
  const at = Math.floor(rng() * names.length) % names.length;
  const line = scriptedAgain('answer', { persona: personaOf(plainName(names[at])), recent, rng, used, asked: true });
  return line && { at, line };
}

/** A line that goes with a new ballot names that ballot or nobody. */
/** What the line that goes with a re-thought ballot is held against. */
export interface Closing {
  rules: LineRules;
  /** What the people said that set it re-thinking. */
  texts: string[];
  from: string;
  seats: Array<{ id: string; name: string }>;
  act: SayTask['act'];
  why?: string;
  /** Full names: the seat the ballot was on ("" for blank), and the one it goes to. */
  cur: string;
  to: string;
  target: string;
  moved: boolean;
  /** Lines that have already granted the point today. */
  conceded: number;
  en?: boolean;
}
const GRANTS_A_DAY = 2;

/** Asked for a reason: the speaker may give the one it has already given, in the very same words once more. */
function asAskedAgain(rules: LineRules): Partial<LineRules> {
  // words already posted twice stay barred: a third time is a stuck bot, whatever was asked
  const mine = new Set(rules.said?.filter((x, i, all) => all.indexOf(x) === all.lastIndexOf(x)));
  return { said: undefined, looks: undefined, recent: rules.recent.filter((x) => !mine.has(x)), own: rules.own?.filter((x) => !mine.has(x)) };
}

/** Why this line may not be said, or null. */
export function closingFault(vi: string, raw: string, c: Closing): string | null {
  const names = c.seats.map((p) => plainName(p.name));
  // granting the point is how a person lets go: twice a vote for the whole table, with something else said
  const rest = vi.replace(CONCEDE, ' ');
  // a reason asked for is the one really held, however often it has been said
  const heard = c.rules.recent.filter((x) => !c.texts.includes(x));
  const rules: LineRules = { ...c.rules, recent: heard, answering: names, ...(c.act === 'why' ? asAskedAgain({ ...c.rules, recent: heard }) : {}) };
  if (rest !== vi && c.conceded >= GRANTS_A_DAY) return 'granted';
  return (
    lineFault(rest, rules) ??
    // answering is not reading their words back
    (copies(raw, c.texts)
      ? 'copies'
      : c.act === 'why' && c.why && !sameReason(vi, c.why)
        ? 'reason'
        : c.act !== 'snap' && bareStock(vi, names)
          ? 'stock'
          : // the line may not say the opposite of what the ballot does
            (c.cur || c.moved) && againstBallot(vi, !c.moved ? 'keeps' : c.target === ABSTAIN ? 'left' : 'moved', c.moved ? c.to : '')
            ? 'ballot'
            : c.moved && (!fitsBallot(vi, c.target, c.seats, [c.from, c.cur], c.cur, c.en) || driftsOff(vi, c.target, c.cur, c.seats, c.en))
              ? 'ballot'
              : null)
  );
}

function driftsOff(line: string, target: string, left: string, seats: Array<{ id: string; name: string }>, en?: boolean): boolean {
  const names = seats.map((p) => plainName(p.name));
  const short = shortNames(names, en);
  const forms = (name: string) => [name, short.get(name)].filter((x): x is string => Boolean(x));
  const to = target === ABSTAIN ? '' : plainName(seats.find((p) => p.id === target)?.name ?? '');
  // (the new seat is also taken by its given name alone: "vote Anh" for Đức Anh)
  return offCourse(line, left ? forms(left) : [], to ? [...forms(to), to.split(' ').pop()!] : [], names.filter((n) => n !== left && n !== to).flatMap(forms));
}

function fitsBallot(line: string, target: string, seats: Array<{ id: string; name: string }>, from: string[], left = '', en?: boolean): boolean {
  if (target !== ABSTAIN && saysBlank(line)) return false;
  const short = shortNames(seats.map((p) => plainName(p.name)), en).get(left);
  if (left && stillOn(line, short ? [left, short] : [left])) return false;
  const low = line.toLowerCase();
  const named = seats.filter((p) => low.includes(plainName(p.name).toLowerCase()));
  return !named.length || named.some((p) => p.id === target) || named.every((p) => from.includes(plainName(p.name)));
}

/** How readily each kind of bot closes ranks at the last call. Never above 0.6: see pile. */
const FOLLOW = { easy: 0.6, normal: 0.5, stubborn: 0.3 } as const;
const HERD_FOLLOW = 0.6;

/** The last call, or a solid reason heard mid-vote: close ranks on one of the names in front, or not. No model call. */
/** The claim in the bot's own voice; a canned one of the same voice when the model gives nothing usable. */
/** The longest a claim from the gallows waits for its words, and the time it leaves on the clock. */
const CLAIM_WAIT_MS = 6000;
const CLAIM_ROOM_MS = 10_000;
/**
 * A Seer's claim in the bot's own words, a ready line if they will not do. `target`: the Wolf it names. `plea`: the
 * book told from the gallows, during the vote, where the line has to land before the ballots close.
 */
async function claimLine(room: BotRoom, job: TableJob, prep: { view: BotAiView; ready: Ready }, target: string | undefined, plea?: NonNullable<BotAiView['looks']>): Promise<void> {
  const to = room.live((s) => ({ name: target ? nameIn(s, target) : '', full: plainName(s.seats.find((p) => p.id === target)?.name ?? ''), day: s.day }));
  if (!to) return;
  prep.view.event = { t: 'mustClaim', by: '', at: to.name };
  const looks = plea ?? room.live((s) => bookOf(s, job.botId, target));
  if (looks?.length) prep.view.looks = looks;
  room.live((s) => void (s.table.claiming = { ...s.table.claiming, [job.botId]: s.day }));
  const left = (plea && room.live((s) => (s.endsAt ? s.endsAt - room.now() : undefined))) || Infinity;
  // the village needs time to think again: a slow model is not waited for, the ready line goes up instead
  const wait = Math.min(CLAIM_WAIT_MS, left - CLAIM_ROOM_MS);
  const d = !Number.isFinite(left) ? await askSoon(room, prep.view, 'owed') : wait < 1500 ? null : await Promise.race([askSoon(room, prep.view, 'owed'), room.sleep(wait).then(() => null)]);
  let line = d?.kind === 'chat' ? said(d) : null;
  const book = room.live((s) => (plea ?? bookOf(s, job.botId, target))?.map((x) => ({ name: plainName(s.seats.find((p) => p.id === x.id)?.name ?? ''), wolf: x.wolf })));
  // it has to name the one it caught, or with nobody caught say what it is and whom it looked at
  const names = target ? [to.full] : (book ?? []).map((x) => x.name);
  if (line && (!namedSeats(line.vi, names).seats.length || (!target && room.live((s) => parseClaim(line!.vi, job.botId, s.seats).role) !== 'seer') || lineFault(line.vi, { ...prep.ready.rules, said: undefined, truth: { ...prep.ready.rules.truth!, seer: true, book } }))) line = null;
  const own = line;
  const final = room.live((s) => {
    const { [job.botId]: _at, ...at } = s.table.claimAt ?? {};
    const { [job.botId]: _goods, ...goods } = s.table.claimGoods ?? {};
    s.table.claimAt = target ? { ...at, [job.botId]: target } : at;
    s.table.claimGoods = plea ? { ...goods, [job.botId]: plea.filter((x) => !x.wolf).map((x) => x.id) } : goods;
    const clean = plea?.filter((x) => !x.wolf).slice(-3).map((x) => nameIn(s, x.id)) ?? [];
    const canned = () => {
      const line = scriptedAgain(target ? 'seerClaim' : 'pleaClaim', { persona: prep.ready.persona, name: target ? to.name : clean.join(' với '), recent: prep.ready.rules.recent, rng: () => room.rng(), used: s.table.used ?? [] })!;
      return target ? line : { ...line, en: line.en.replaceAll(' với ', ' and ') };
    };
    return own ?? canned();
  });
  if (final) await send(room, job.botId, final, `bot_claim${own ? '' : '_can'}`, { when: plea ? 'vote' : 'dawn' });
}

/**
 * How often a cornered Wolf makes the Seer's claim up. If only the true one ever spoke up from the gallows, the claim
 * would be proof. At 0.1, over 2,000 matches a rate, the village wins as often and such a claim is true 61% of the
 * time: worth hearing, no proof. ponytail: one rate for every table and mode.
 */
const WOLF_PLEA = 0.1;

/** Leading the gallows vote: a Seer says what it has looked at, and now and then a Wolf says the same kind of thing. */
async function plead(room: BotRoom, job: TableJob): Promise<void> {
  const prep = room.live((s) => {
    if (s.phase !== 'day_voting' || (s.endsAt && s.endsAt <= room.now())) return null;
    const on = (id: string) => s.votes.filter((v) => v.targetId === id).length;
    if (on(job.botId) < 2 || s.seats.some((p) => on(p.id) > on(job.botId))) {
      // off the lead again: asked anew if it comes back
      delete s.table.cornered?.[job.botId];
      return null;
    }
    const claimers = s.table.claims.filter((c) => c.role === 'seer').map((c) => c.by);
    if (s.table.claiming?.[job.botId] === s.day || claimers.includes(job.botId)) return null;
    const view = s.view('chat', job.botId);
    if (!view) return null;
    const alive = (id: string) => s.seats.some((p) => p.id === id && p.alive);
    let target: string | undefined;
    let book: NonNullable<BotAiView['looks']> | undefined;
    if (view.self.roleId === 'seer') {
      target = view.seen?.find((x) => x.wolf && alive(x.id))?.id;
      book = view.seen?.map((x, i) => ({ ...x, night: x.night ?? i + 1 })).sort((a, b) => a.night - b.night);
    } else {
      if (view.self.roleId !== 'werewolf' && view.self.roleId !== 'wolf_pup') return null;
      // one of the pack claiming is enough, and it is drawn once a day
      if (view.pack?.some((id) => claimers.includes(id) || s.table.claiming?.[id] === s.day) || s.table.plea?.[job.botId] === s.day) return null;
      s.table.plea = { ...s.table.plea, [job.botId]: s.day };
      if (room.rng() >= WOLF_PLEA) return null;
      // as often as a true Seer that many nights in would have caught one
      if (room.rng() < 1 - 0.75 ** s.day) {
        const marks = s.seats.filter((p) => p.alive && p.id !== job.botId && p.id !== view.lover && !view.pack?.includes(p.id) && !claimers.includes(p.id));
        target = marks[Math.floor(room.rng() * marks.length)]?.id;
      }
      book = seerBook(view, s, job.botId, target, true);
    }
    if (!book?.length) return null;
    // whatever it was about to say in its own defence gives way
    s.table.jobs = s.table.jobs.filter((j) => !(j.botId === job.botId && j.kind === 'talk' && (j.why?.t === 'defend' || j.why?.t === 'seed')));
    dressView(view, s, job.botId);
    return { view, ready: ready(s, job.botId, room.now()), target, book };
  });
  if (prep) await claimLine(room, job, prep, prep.target, prep.book);
}

const JUST_SAID_MS = 10_000;
/** A village line about the speaker's own ballot; "đừng vote t" is about everybody else's. */
const saysBallot = (c: { id: string; text: string }): boolean =>
  c.id.includes(`${RETHINK_LINE}shout`) ||
  /(?<!\p{L})(?:vote|voting|voted|phiếu|phieu|treo|bầu|dồn|chốt|skip)(?!\p{L})/iu.test(c.text.normalize('NFC').replace(/(?<!\p{L})(?:vote|treo)\s+(?:t|tui|tôi|mình|tao|em|me)(?!\p{L})/giu, ''));

async function pile(room: BotRoom, job: TableJob): Promise<void> {
  room.live((s) => {
    if (s.phase !== 'day_voting') return null;
    const current = s.votes.find((v) => v.voterId === job.botId)?.targetId;
    const view = current ? s.view('vote', job.botId) : null;
    if (!view || !current) return null;
    holdClaims(s, job.botId, view);
    const mind = mindOf(s.minds, job.botId);
    const persona = personaIn(s, job.botId);
    // never itself, a packmate, its lover, or somebody it checked and found clean
    const may = (id: string) =>
      id !== job.botId &&
      id !== view.lover &&
      !covered(view).includes(id) &&
      !view.seen?.some((x) => x.id === id && !x.wolf) &&
      !view.holdout?.includes(id) &&
      s.seats.some((p) => p.id === id && p.alive);
    const targets = job.targets ?? [];
    const living = s.seats.filter((p) => p.alive).length;
    // a packmate already going down: this wolf may go along with the village, with the reason the claim gave everybody
    const bus = doomedMate({ me: job.botId, round: s.day, pack: view.pack, lover: view.lover, votes: s.votes, mayorId: view.mayorId, living });
    // the second look is only for going along: not a second go at saving the packmate
    if (job.again && !bus) return null;
    // one is ahead but not yet certain to hang: look again when the others have had their say
    if (!bus && !job.again && view.pack?.some((x) => x !== job.botId && targets[0] === x))
      s.table.jobs.push({ at: Math.max(room.now() + 500, (s.endsAt || room.now() + 8000) - 2000 - room.rng() * 3000), botId: job.botId, kind: 'pile', targets, again: true });
    // a Wolf it checked itself: its vote goes there and stays there
    // the same for whoever has named a Wolf out loud, true claim or false
    const own = [...new Set([...saidWolves(view), ...(view.seen?.filter((x) => x.wolf).map((x) => x.id) ?? [])])].filter(may);
    // cornered, or the village about to hang somebody else: the code opens the claim (the morning's may have been lost)
    const on = (id: string) => s.votes.filter((v) => v.targetId === id).length;
    if (own.length && !s.table.claims.some((c) => c.by === job.botId) && (on(job.botId) >= 2 || s.seats.some((p) => !own.includes(p.id) && on(p.id) >= 2))) {
      const who = nameIn(s, own[0]);
      tableAsk(s.table, job.botId, { t: 'seed', vi: `Tôi là Tiên Tri, ${who} là Ma Sói`, en: `I am the Seer, ${who} is a Werewolf`, claim: 'seer' }, room.now());
    }
    if (bus ? current === bus : own.includes(current) || (!own.length && nailedBy(s.table.claims, mind, job.botId, current))) return null;
    const level = (id: string) => mind.suspects.find((x) => x.id === id)?.level ?? 0;
    const claimers = s.table.claims.filter((c) => c.role === 'seer').map((c) => c.by);
    const spared = (id: string) => sparesSeer(claimers, id, mind.side?.by, level(id) >= 3);
    // a reason as solid as the new one keeps it where it is; on the leading name only proof (5) moves it
    const solid = own.length ? undefined : mind.suspects.find((x) => x.level >= (current === targets[0] ? 5 : 4) && may(x.id) && x.level > level(current));
    // said aloud where it stands this vote: nothing but a check or a solid reason moves it after that
    const stood = Boolean(s.table.stood?.includes(job.botId));
    if (stood && !own.length && !solid) return null;
    let target = bus ?? own[0] ?? (job.calls && may(targets[0]) && !spared(targets[0]) ? targets[0] : solid?.id);
    if (!target) {
      // already on a front runner, or holding a check of its own: it stays
      if (targets.includes(current) || (mind.vote?.sure ?? 2) > 3) return null;
      // day one has little to go on: fewer close ranks. Drawn before looking at who can be voted: whoever cannot go
      // for the called name goes to another, and a village that stays put is common enough to hide one that must
      // one the call pulled along goes to the called name, or stays
      if (!job.pulled && room.rng() >= (persona.herd ? HERD_FOLLOW : FOLLOW[persona.lay]) * (s.day === 1 ? 0.6 : 1)) return null;
      const open = (id: string) => may(id) && !spared(id) && id !== current && !mind.trusts.includes(id) && !mind.eased?.includes(id) && !mind.weighed?.includes(id);
      const weight = (id: string) => s.votes.filter((v) => v.targetId === id).length + (mind.suspects.some((x) => x.id === id) ? 1.5 : 0);
      target = targets.filter(open).sort((a, b) => weight(b) - weight(a))[0] ?? (job.pulled ? undefined : [...mind.suspects, ...mind.hunches].find((x) => open(x.id))?.id);
      if (!target) return null;
    }
    const claimed = s.table.claims.some((c) => c.by === job.botId && c.role === 'seer');
    // what it has said about its own ballot today: fresh words hold it (proof does not wait), older ones need a follow-up
    const spoken = s.chat.filter((c) => c.senderId === job.botId && c.at >= s.dayStartedAt && saysBallot(c));
    if (!own.length && spoken.some((c) => room.now() - c.at < JUST_SAID_MS)) return null;
    if (target === current || !cast(s, job.botId, target)) return null;
    const who = nameIn(s, target);
    const why = own.length ? (claimed ? (s.en ? 'I checked' : 't soi ra') : reasonFor(view, target)) : ((bus ? mind.suspects.find((x) => x.id === bus)?.why : solid?.why) ?? (s.en ? ['piling up so it sticks', 'going with the crowd', 'out of time, just picking'] : ['dồn phiếu cho chắc', 'hùa theo số đông', 'sắp hết giờ, chốt đại'])[(job.botId.charCodeAt(job.botId.length - 1) + s.day) % 3]!);
    s.table.switched = [...s.table.switched, { day: s.day, by: job.botId, from: current, to: target }].slice(-30);
    mind.vote = { target, why, sure: own.length && claimed ? 5 : (solid?.level ?? 2) };
    noteVote(mind, s.day, who, why, s.en);
    // closing ranks to break a tie says nothing the ballot does not
    const told = !wolfSide(view) && (own.length || solid);
    addThought(s.minds, { playerId: job.botId, day: s.day, when: 'revote', think: told ? (s.en ? `rallying on ${who}, ${why}` : `dồn ${who}, ${why}`) : '', aboutId: target });
    if (spoken.length || stood || room.rng() < 0.3) tableAsk(s.table, job.botId, { t: 'voted', at: who, id: target, moved: true, ...(spoken.length || stood ? { must: true } : {}) }, room.now() + 600);
    return null;
  });
}

const RETHINK_MIN_MS = 6000;
/** Less than this left and an argument has to work at once. */
const SHORT_VOTE_MS = 30_000;
/** Idle lines a day still gets once chatter has no calls left of its own. */
const SPARED_A_DAY = 3;
/** What was just heard, sorted once for the whole table: bots voting the same seat wait on one answer. */
const hearing = new WeakMap<TableState, Map<string, Promise<BotAiDecision | null>>>();
function heardOnce(room: BotRoom, table: TableState, key: string, view: BotAiView): Promise<BotAiDecision | null> {
  let asked = hearing.get(table);
  if (!asked) hearing.set(table, (asked = new Map()));
  let p = asked.get(key);
  if (!p) asked.set(key, (p = askSoon(room, view, 'rethink')));
  return p;
}

/** The least time between two bots letting go of their ballots: a table does not move as one. */
const PULL_GAP_MS = 6000;
/** How often each kind of bot lets its doubt be heard before it settles. */
const TORN = { easy: 0.75, normal: 0.65, stubborn: 0.5 } as const;
/** Bots a vote that waver out loud, and the least time on the clock for it. */
const TORN_A_VOTE = 2;
const TORN_MIN_MS = 9000;
/** Two ballots let go a moment apart read as one switch: the second keeps this distance, or stays where it is. */
const APART_MS = 1000;
/** Faults of manner: a line that moves a ballot is still said with one of these, on its second draft. */
const MANNER = new Set(['echo', 'repeat', 'stock']);
/** A line that agrees without saying anything: not written for somebody who has just been moved. */
/** Why a written line was not said: a playtest reads this to count the lines thrown away for nothing. */
export const dropped: { on?: (who: string, why: string, line: string) => void } = {};
/** A ready-made line passes the same checks as a written one, repeats aside: it is picked among the unsaid. */
const clean = (line: string, rules: Parameters<typeof lineFault>[1]): boolean => {
  const fault = lineFault(line, { ...rules, recent: [], said: undefined, own: undefined });
  return !fault;
};

/**
 * Whether anything that happened holds this ballot up: a claim about that seat, its own ballot on this bot, or an answer
 * of theirs that did not add up. Without one it is a feeling, however sure the model said it was. Public facts and the
 * bot's own notes only, never a role.
 */
function backed(s: LiveTable, view: BotAiView, mind: BotMind, botId: string, on: string): boolean {
  const claims = s.table.claims;
  return (
    claims.some((c) => c.wolves.includes(on) || (c.by === on && claims.some((o) => o.by !== on && o.role === c.role))) ||
    Boolean(view.facts?.rounds.some((r) => r.votes.some((v) => v.voter === on && v.target === botId))) ||
    mind.suspects.some((x) => x.id === on && NONSENSE.includes(x.why))
  );
}

/** \"qua Kiệt đi\", \"vote Lan Anh di\": the line sends the vote to one of `others`. */
const sendsOn = (text: string, others: string[]): boolean => {
  const names = others.flatMap((n) => [n, n.split(' ').pop()!]).map((n) => escapeRe(n)).join('|');
  return Boolean(names) && new RegExp(`(?<![\\p{L}])(?:qua|sang|vote|treo|dồn)\\s+(?:${names})(?:\\s+\\p{L}+)?\\s+(?:đi|di|nha|nhé|nhe)(?![\\p{L}])`, 'iu').test(text);
};

/** Heard out: the model sorts what was said, the code decides, then the model writes the one line that says so. */
/** A person's answer is typed out no later than this after they asked: a slow model already made them wait. */
const ANSWER_BY_MS = 6500;
/** How long after answering a person this bot's re-think adds no second answer and moves only with a line. */
const ANSWERED_MS = 20_000;

async function rethink(room: BotRoom, job: TableJob): Promise<void> {
  if (!job.args?.length) return;
  const answered = () => room.live((s) => room.now() - (s.table.askedWhy?.[job.botId] ?? -Infinity) < ANSWERED_MS) ?? false;
  const prep = room.live((s) => {
    // it takes some seconds: on a short clock, one asked at the very end is only a call thrown away
    const left = s.endsAt - room.now();
    if (s.phase !== 'day_voting' || (left > 0 && left < RETHINK_MIN_MS)) return null;
    // left out of today's asks: only a person arguing is still worth a call
    if (leftOut(s.table, s.day, job.botId) && !job.args!.some((a) => a.plea || s.seats.some((p) => !p.bot && plainName(p.name) === a.from))) return null;
    const current = s.votes.find((v) => v.voterId === job.botId)?.targetId;
    const v = current ? s.view('vote', job.botId) : null;
    if (!v || !current) return null;
    // asked while the ballot was on somebody else, their words say nothing about where it is now
    const on = plainName(s.seats.find((p) => p.id === current)?.name ?? '');
    const args = job.args!.filter((a) => a.rally || a.from === on);
    if (!args.length) return null;
    dressView(v, s, job.botId);
    delete v.wolfTalk;
    const mind = mindOf(s.minds, job.botId);
    if (mind.vote?.target !== current) recordVote(s.minds, job.botId, s.day, current, { secret: v.self.roleId !== 'villager', names: (id) => nameIn(s, id), en: s.en });
    v.revote = { current };
    v.args = args;
    // everybody pointing at the same seat, with the reason each holds
    v.hear = s.votes
      .filter((x) => x.targetId === current && s.seats.some((p) => p.id === x.voterId && p.bot && p.alive))
      .map((x) => {
        const held = mindOf(s.minds, x.voterId).vote;
        return { id: x.voterId, why: held?.target === current ? held.why : '' };
      });
    return { view: v, args, current, table: s.table, key: `${s.day}:${current}:${args.map((a) => `${a.from}:${a.text}`).join('|')}` };
  });
  if (!prep) return;
  const { view, args, current } = prep;
  const answer = current === ABSTAIN ? null : await heardOnce(room, prep.table, prep.key, view);
  const d = answer?.kind === 'hear' ? answer : null;
  const texts = args.map((a) => a.text);
  const last = args[args.length - 1];

  const plan = room.live((s) => {
    const mind = mindOf(s.minds, job.botId);
    const vote = mind.vote!;
    const persona = personaIn(s, job.botId);
    // drawn before any role, pack or love is looked at, both every time: who hesitates out loud tells nothing
    const [hesitates, pause] = [room.rng() < TORN[persona.lay], 3000 + room.rng() * 2000];
    const seats = s.seats.map((p) => ({ id: p.id, name: p.name, isAlive: p.alive }));
    // "vote Huy đi" / "bỏ trắng đi": where the speaker asks the ballot to go
    const wish = packVoteWish(texts, seats).target;
    const skip = texts.some((t) => SKIP_RALLY.test(t));
    const may = (id?: string): id is string =>
      Boolean(id) && id !== current && id !== job.botId && s.seats.some((p) => p.id === id && p.alive) && !mind.eased?.includes(id!) &&
      !covered(view).includes(id!) && view.lover !== id && !view.seen?.some((x) => x.id === id && !x.wolf) && !view.holdout?.includes(id!);
    // its own check, or a claim proven by a death, is proof; a lone Seer claim holds until somebody breaks it
    const proof = (mind.suspects.find((x) => x.id === current)?.level ?? 0) >= 5 || saidWolves(view).includes(current) || view.seen?.some((x) => x.id === current && x.wolf);
    const nailed = Boolean(nailedBy(s.table.claims, mind, job.botId, current));
    // a ballot for nobody only goes somewhere when somebody is asking it to
    const accused = plainName(s.seats.find((p) => p.id === current)?.name ?? '');
    // (no answer from the model, out of calls or too slow: these two can still be read off the line by code)
    const pleads = (!d || d.loai === 'hoi' || d.loai === 'chui') && args.some((a) => a.from === accused && saysInnocent(a.text));
    // \"sao vote t? qua Kiệt đi\" reads as a question, and it sends the vote somewhere else
    const others = s.seats.filter((p) => p.alive && p.id !== current).map((p) => plainName(p.name));
    const redirects = (!d || d.loai === 'hoi') && args.some((a) => a.from === accused && sendsOn(a.text, others));
    const kind = current === ABSTAIN ? (wish ? 'ly' : undefined) : redirects ? 'ly' : pleads ? 'xin' : d?.loai;
    const aimed = d?.trung.length ? d.trung.includes(job.botId) : undefined;
    // under a rally a bot moves once: asked again, the ones that could not go there would be the ones still moving
    // said by a person, at some length, with the vote about to close
    const short = Boolean(s.endsAt) && s.endsAt - room.now() < SHORT_VOTE_MS && args.some((a) => a.plea || (a.text.trim().split(/\s+/).length >= 4 && s.seats.some((p) => !p.bot && plainName(p.name) === a.from)));
    const doubted = vote.doubt;
    const hunch = current !== ABSTAIN && !backed(s, view, mind, job.botId, current);
    const moved = !proof && !nailed && !(wish && mind.eased?.length) && sway(vote, texts, kind, persona.lay, () => room.rng(), aimed, short, last.from, hunch ? 'hunch' : 'fact');
    // nearly let go: the doubt grew and stopped just short (of something that happened, very short)
    const near = !moved && current !== ABSTAIN && vote.doubt !== doubted && vote.hold !== undefined && vote.hold - (vote.doubt ?? 0) < (hunch ? 0.4 : 0.05);
    let target = current;
    if (moved) {
      if (wish) mind.weighed = [...new Set([...(mind.weighed ?? []), wish])];
      // Won over, but not always to the seat asked for: more readily to one it already doubts, less to one it trusts.
      // Both numbers are drawn before asking whether that seat can be reached: a packmate, a lover or a cleared seat
      // goes to the next one in its head instead, so who does not come along tells the village little.
      const lean = !wish ? 0 : mind.suspects.some((x) => x.id === wish) ? 0.6 : mind.trusts.includes(wish) ? 0.3 : 0.5;
      // a rally onto somebody who has just answered back pulls a third as hard
      const along = room.rng() < (s.table.answered?.[wish ?? ''] ? lean / 3 : lean);
      const drift = room.rng() < 0.5;
      const next = [...mind.suspects, ...mind.hunches].find((x) => x.id !== wish && may(x.id));
      if (wish && along && may(wish)) target = wish;
      else if (!skip && next && (along || drift)) target = next.id;
      else target = ABSTAIN;
    }
    const voters = (view.hear ?? []).map((h) => ({ id: h.id, sure: mindOf(s.minds, h.id).vote?.sure ?? 2 })).sort((a, b) => b.sure - a.sure || a.id.localeCompare(b.id));
    const held = target === ABSTAIN || target === current ? '' : ([...mind.suspects, ...mind.hunches].find((x) => x.id === target)?.why ?? '');
    const reason = held && looksIn(held).some((k) => s.table.used?.includes(k)) ? '' : held;
    let act: SayTask['act'] | undefined;
    // the next bot to let go waits its turn
    let wait = 0;
    if (target !== current) {
      const now = room.now();
      // (near the close there is no room to keep them far apart)
      let at = Math.max(now, (s.table.pulledAt ?? -Infinity) + (s.endsAt && s.endsAt - now < 20_000 ? PULL_GAP_MS / 3 : PULL_GAP_MS));
      if (s.endsAt) at = Math.max(now, Math.min(at, s.endsAt - 2000));
      s.table.pulledAt = at;
      wait = at - now;
    }
    // somebody who nearly let go always says so; who is about to let go may or may not
    const wavers = (target !== current ? hesitates : near) && (s.table.wavered?.length ?? 0) < TORN_A_VOTE && !s.table.wavered?.includes(job.botId);
    const time = !s.endsAt || s.endsAt - room.now() - wait >= TORN_MIN_MS;
    // one that stays needs no room for a second line
    const torn = wavers && (time || target === current);
    const mixed = wavers && !time && target !== current;
    if (torn || mixed) s.table.wavered = [...(s.table.wavered ?? []), job.botId];
    if (target !== current) act = target === ABSTAIN ? 'drop' : 'move';
    else if (torn) act = 'torn';
    // a ballot for nobody that stays there has nothing to hold on to: a line about it named the one just spared
    else if (current === ABSTAIN) act = undefined;
    // a question put to somebody else by name is theirs to answer
    else if (d?.loai === 'hoi') {
      // asked by name: that one gives its reason (when it leads; otherwise its reply is already queued), nobody in its place
      const called = askedSeats(last.text, s.seats).filter((a) => a.seat.bot && a.seat.alive).map((a) => a.seat.id);
      const mine = called.length ? Boolean(job.lead) && called.includes(job.botId) : voters[0]?.id === job.botId && !namedSeats(last.text, s.seats.map((p) => p.name)).seats.some((i) => s.seats[i].bot && !voters.some((v) => v.id === s.seats[i].id));
      act = mine ? 'why' : undefined;
    }
    else if (!job.lead) act = undefined;
    else if (d?.loai === 'chui') act = 'snap';
    else if (d?.loai === 'lac') act = room.rng() < 0.5 ? 'banter' : undefined;
    else act = 'keep';
    // the person has just been told why: a line that keeps the ballot would be a second answer, and costs a call
    if (target === current && room.now() - (s.table.askedWhy?.[job.botId] ?? -Infinity) < ANSWERED_MS) act = undefined;
    // pushed for the reason once more: it is not read out again, whoever does the asking
    const pushing = (act === 'why' || act === 'keep') && (PRESSES.test(last.text) || asks(last.text)) ? last.from : undefined;
    const told = pushing ? toldBefore(s.table, job.botId, pushing, !PRESSES.test(last.text)) : [];
    if (act === 'why' && told.length) act = 'keep';
    const full = (id: string) => plainName(s.seats.find((p) => p.id === id)?.name ?? '');
    // what made it let go: a call to hang somebody else (taken or not), a call to skip, or the one it pointed at
    const called = wish && wish !== ABSTAIN && wish !== current && wish !== job.botId ? wish : undefined;
    const end: SayTask['end'] = moved ? { how: called ? (target === called ? 'follow' : 'own') : wish === ABSTAIN || skip ? 'skip' : 'self', ...(called ? { z: full(called) } : {}), way: (s.table.ends = (s.table.ends ?? 0) + 1) } : undefined;
    const say: SayTask | undefined = act && {
      act,
      from: last.from,
      y: d?.y ?? '',
      cur: current === ABSTAIN ? '' : full(current),
      ...(act === 'move' ? { to: full(target) } : {}),
      ...(end ? { end } : {}),
      ...((act === 'move' ? reason : vote.why) ? { why: act === 'move' ? reason : vote.why } : {}),
      // the first time somebody presses, the reason is said again even if the table has heard it
      ...(vote.told && !(pushing && !told.length) ? { told: true } : {}),
      ...(torn && target !== current ? { torn: true } : {}),
      ...(mixed ? { mixed: true } : {}),
      ...(told.length ? { again: { n: told.length, said: told.slice(-2), how: pushedOf(s.seats.find((p) => p.id === job.botId)?.name ?? '') } } : {}),
    };
    let ask: BotAiView | undefined;
    if (say) {
      const v = s.view('chat', job.botId);
      if (v) {
        dressView(v, s, job.botId);
        v.say = say;
        ask = v;
      }
    }
    return { target, say, ask, wait, reason, pause, pushing, told, held: vote.why };
  });
  if (!plan) return;

  const moved = plan.target !== current;
  // the sentence is written while the ballot waits its turn: a slow model cannot lose a decided vote
  const written2 = plan.ask ? askSoon(room, plan.ask, 'rethink') : Promise.resolve(null);
  if (plan.wait) {
    const wait = room.pace?.(plan.wait) ?? plan.wait;
    if (wait) await room.sleep(wait);
  }
  let done = false;
  const move = (s: LiveTable): boolean => {
    if (done) return true;
    const mind = mindOf(s.minds, job.botId);
    if (moved) {
      if (s.phase !== 'day_voting' || !cast(s, job.botId, plan.target)) return false;
      done = true;
      if (plan.target === ABSTAIN) s.table.stood = [...(s.table.stood ?? []), job.botId];
      mind.eased = [...new Set([...(mind.eased ?? []), current])];
      mind.suspects = mind.suspects.map((x) => (x.id === current ? { ...x, level: Math.min(x.level, 2) } : x));
      s.table.switched = [...s.table.switched, { day: s.day, by: job.botId, from: current, to: plan.target }].slice(-30);
      const who = plan.target === ABSTAIN ? (s.en ? 'nobody' : 'trắng') : nameIn(s, plan.target);
      // no words of theirs are kept: a planted line would be read out later as this bot's own reason
      const heard = s.en ? `heard ${last.from} out and changed` : `nghe ${last.from} nói xong đổi ý`;
      mind.vote = { target: plan.target, why: plan.reason || heard, sure: 2, ...(mind.vote?.lines ? { lines: mind.vote.lines } : {}) };
      noteVote(mind, s.day, who, `${s.en ? 'changed:' : 'đổi vì'} ${mind.vote.why}`, s.en);
      // the same sentence for any role: what a bot with a secret really thinks only comes from its own private turn
      addThought(s.minds, { playerId: job.botId, day: s.day, when: 'revote', think: wolfSide(view) ? '' : heard, ...(plan.target === ABSTAIN ? {} : { aboutId: plan.target }) });
    }
    return true;
  };
  // the clock does not wait for a slow model: the ballot is in before the last two seconds, line or no line
  const inTime = <T>(p: Promise<T>): Promise<T | null> => {
    const left = room.live((s) => (s.endsAt ? s.endsAt - room.now() : Infinity)) ?? 0;
    return moved && Number.isFinite(left) ? Promise.race([p, room.sleep(Math.max(0, left - 4000)).then(() => null)]) : p;
  };
  let answer2 = await inTime(written2);

  // whether a written line may be said, and if not, why
  const judge = (answer: BotAiDecision | null, redone = false) =>
    room.live((s) => {
      // the line and the new ballot go out together: what it says of its ballot is held against that one
      const r = ready(s, job.botId, room.now(), moved ? plan.target : undefined);
      const raw = answer?.kind === 'chat' ? said(answer) : undefined;
      if (!raw || !plan.say) return { r, line: undefined, fault: 'none', loose: false, rough: undefined };
      const names = s.seats.map((p) => plainName(p.name));
      const vi = ownSelf(raw.vi, r.persona.xung);
      const closing: Closing = {
        rules: r.rules, texts, from: last.from, seats: s.seats.map((p) => ({ id: p.id, name: p.name })), act: plan.say.act, why: plan.say.why,
        cur: plan.say.cur, to: moved ? nameIn(s, plan.target) : '', target: plan.target, moved, conceded: s.table.conceded ?? 0, en: s.en,
      };
      const rules: LineRules = { ...r.rules, recent: r.rules.recent.filter((x) => !texts.includes(x)), answering: names, ...(plan.say.act === 'why' ? { said: undefined, looks: undefined } : {}) };
      // pushed for it again: the same point turned round is not an answer. A second draft is not held to that:
      // as written it still beats a ready-made line.
      const stale = (line: string, points: string[]) => !redone && plan.told.length > 0 && restates(line, points, names);
      const fault = closingFault(vi, raw.vi, closing) ?? (stale(vi, plan.held ? [...plan.told, plan.held] : plan.told) ? 'stale' : null);
      if (fault) dropped.on?.(names[s.seats.findIndex((p) => p.id === job.botId)] ?? '', fault, raw.vi);
      // letting go without a word of what was just heard: worth one rewrite, not worth silence
      const loose = !fault && moved && Boolean(plan.say.y) && !touches(vi, plan.say.y, names);
      // only its manner is wrong: the clauses already heard are cut when enough is left, nothing else may be off.
      // Giving a reason again is normal: that one is said whole.
      let rough: BotSay | undefined;
      if (fault && MANNER.has(fault) && !copies(raw.vi, texts)) {
        const rest = unworn(vi, rules);
        const kept = rest.split(/\s+/).length >= 3 && !copies(rest, texts) && !bareStock(rest, names) ? rest : vi;
        const fine =
          !lineFault(kept, { ...rules, recent: [], said: undefined, looks: undefined }) &&
          !(moved && (againstBallot(kept, plan.target === ABSTAIN ? 'left' : 'moved', nameIn(s, plan.target)) || !fitsBallot(kept, plan.target, s.seats.map((p) => ({ id: p.id, name: p.name })), [last.from, plan.say.cur], plan.say.cur, s.en) || driftsOff(kept, plan.target, plan.say.cur, s.seats, s.en)));
        if (fine && !stale(kept, plan.told)) rough = { ...raw, vi: kept };
      }
      return { r, line: fault ? undefined : { ...raw, vi }, fault, loose, rough };
    });
  if (!plan.say) {
    room.live(move);
    return;
  }
  let checked = judge(answer2);
  if (!checked) return;
  const doubt = answer2?.kind === 'chat' ? answer2.torn : undefined;
  if ((checked.loose || (moved && checked.fault && answer2)) && plan.ask && answer2?.kind === 'chat') {
    answer2 = await inTime(askSoon(room, { ...plan.ask, redo: answer2.vi ?? answer2.en ?? '' }, 'rethink'));
    const again = judge(answer2, true);
    if (again?.line || (moved && again?.rough && !checked.line)) checked = again;
  }
  // the doubt is heard first, then a few seconds, then the ballot and the closing line together
  let voiced = false;
  // asked while there was time; said only if there still is
  if (plan.say.torn && doubt && (room.live((s) => (s.endsAt ? s.endsAt - room.now() : Infinity)) ?? 0) >= TORN_MIN_MS) {
    const first = room.live((s) => {
      const r = ready(s, job.botId, room.now());
      const raw = said(doubt);
      if (!raw) return null;
      const vi = ownSelf(raw.vi, r.persona.xung);
      const names = s.seats.map((p) => plainName(p.name));
      // no verdict in it yet: it lets nobody off and names no new seat
      // somebody torn may grant the point, in the words that are banned from a closing line
      const rest = vi.replace(CONCEDE, ' ');
      const fine = !(rest !== vi && (s.table.conceded ?? 0) >= GRANTS_A_DAY) && !lineFault(rest, { ...r.rules, recent: r.rules.recent.filter((x) => !texts.includes(x)), answering: names }) && !copies(vi, texts) && !bareStock(rest, names) && !saysBlank(rest) && !againstBallot(rest, 'keeps');
      if (fine && rest !== vi) s.table.conceded = (s.table.conceded ?? 0) + 1;
      return fine ? { ...raw, vi } : null;
    });
    voiced = Boolean(first) && (await send(room, job.botId, first!, `${RETHINK_LINE}torn`, { when: 'revote' }));
    if (voiced) {
      const time = room.live((s) => (s.endsAt ? s.endsAt - room.now() - 4000 : Infinity)) ?? 0;
      const wait = Math.max(0, Math.min(room.pace?.(plan.pause) ?? plan.pause, time));
      if (wait) await room.sleep(wait);
    }
  }
  const readyMade = (s: LiveTable, intent: Intent, about?: string, why?: string) => {
    const r = checked.r;
    const draw = (used: string[]) => scriptedLine(intent, { persona: r.persona, name: about, why: why ? { vi: why, en: why } : undefined, recent: r.rules.recent, rng: () => room.rng(), used });
    const l = draw(s.table.used ?? []);
    if (l && clean(l.vi, r.rules)) return l;
    // a ballot that moves always has a word with it, heard before or not (without its mark, or send refuses it)
    const again = moved ? draw([]) : null;
    return again && { vi: again.vi, en: again.en };
  };
  const line = room.live((s) => {
    const mind = mindOf(s.minds, job.botId);
    if (!plan.say) return null;
    if (mind.vote && (plan.say.act === 'why' || plan.say.act === 'keep')) mind.vote.told = true;
    if (checked.line) return checked.line;
    if (moved && checked.rough) return checked.rough;
    const r = checked.r;
    const canned = (intent: Intent, about?: string, why?: string) => readyMade(s, intent, about, why);
    if (plan.told.length && (plan.say.act === 'why' || plan.say.act === 'keep')) return canned(pressIntent(plan.told.length, pushedOf(s.seats.find((p) => p.id === job.botId)?.name ?? '')));
    switch (plan.say.act) {
      case 'drop':
        return canned('blank');
      case 'move':
        return canned('switch', nameIn(s, plan.target));
      case 'why':
        return (plan.say.why ? canned('why', undefined, plan.say.why) : null) ?? canned('whyRandom');
      case 'keep':
        return canned('keep');
      case 'snap':
        return canned('ack');
      // doubt has no ready-made words
      case 'torn':
        return null;
      default:
        return canned('smalltalk');
    }
  });
  const own = Boolean(line && (line === checked.line || line === checked.rough));
  const head = `${RETHINK_LINE}${moved ? 'moved' : 'said'}${own ? '' : '_can'}`;
  // an answer to the person is being written from the ballot held now: that one is said before this one moves
  for (let i = 0; i < 40 && answered() && room.live((s) => s.table.busy[job.botId] !== undefined); i++) await room.sleep(250);
  // a phase about to close gets the ballot first for somebody who has wavered aloud: typing must not cost the move.
  // Anybody else moves only with its line, a moment apart from the last one, or keeps the ballot it had.
  if (moved && voiced && !answered() && (room.live((s) => (s.endsAt ? s.endsAt - room.now() : Infinity)) ?? 0) < 6000) room.live(move);
  // it has just told the person why: a line that keeps the ballot would be a second answer
  if (!moved && answered()) return void room.live(move);
  let crowded = false;
  const post = (l: BotSay, idHead: string) =>
    send(room, job.botId, l, idHead, { when: 'revote', apart: moved && !voiced, crowded: () => (crowded = true), along: (s) => (move(s), moved && (s.table.movedAt = room.now()), (s.table.stood = [...new Set([...(s.table.stood ?? []), job.botId])])) });
  if (line && (await post(line, head))) {
    if (plan.pushing) room.live((s) => noteTold(s.table, job.botId, plan.pushing!, s.en ? line.en || line.vi : line.vi, plan.told));
    return;
  }
  // refused for being somebody else's very words, say: a ready-made one goes with the ballot instead
  if (moved && !crowded) {
    const other = room.live((s) => (plan.target === ABSTAIN ? readyMade(s, 'blank') : readyMade(s, 'switch', nameIn(s, plan.target))));
    if (other && (await post(other, `${RETHINK_LINE}moved_can`))) return;
  }
  // only a lack of room keeps a ballot nobody has wavered about where it was
  if (!moved || (voiced && !answered())) room.live(move);
}

export async function runTableJob(room: BotRoom, job: TableJob): Promise<void> {
  try {
    await (job.kind === 'think' ? think(room, job) : job.kind === 'talk' ? talk(room, job) : job.kind === 'pile' ? pile(room, job) : job.kind === 'claim' ? plead(room, job) : rethink(room, job));
  } finally {
    room.live((s) => tableDone(s.table, job.botId, job.kind));
  }
}
