// The table's turn-taking, the same for Solo and Online: who speaks, when, and who thinks again. Pure: it takes what
// happened and hands back the jobs that are due (botRun.ts carries them out). Its state is plain data kept with the
// match, so a room that slept picks up where it was.
import { ASK_WHOM, shortNames } from './botVoice.ts';
import { oldTalkOnly, presentPart } from './oldFriends.ts';
import { namedSeats } from './autoGM.ts';
import { claimHead, mindOf, type BotMinds, type Claim } from './botMind.ts';
import { callsForBot, HOLD_MS } from './chatChannels.ts';
import type { IntentLog } from './botIntent.ts';
import { ABSTAIN, packVoteWish, parseClaim, type PublicFacts } from './botAi.ts';
import { personaOf } from './botPersona.ts';
import type { RoleId } from '../types/game.ts';

export type Why =
  | { t: 'open' }
  | { t: 'chat' }
  | { t: 'answer'; from: string; text: string; toMe: boolean; human?: boolean; says?: Says }
  | { t: 'nudge' }
  | { t: 'defend'; by: string[]; votes: number }
  | { t: 'hit'; from: string; prop: 'tomato' | 'egg' | 'rose' | 'water' }
  /** Somebody claimed a role: the accused answers, others react. */
  | { t: 'accused'; by: string; at: string }
  | { t: 'claim'; by: string; at: string }
  /** Said along with a ballot. */
  | { t: 'voted'; at: string; id: string; moved?: boolean; must?: boolean }
  /** The vote is closing: somebody calls the table onto one name. */
  | { t: 'rally'; at: string; id: string }
  /** A line the rule-based bots prepared (a Seer's claim): the model writes its own, this one stands in. */
  /** A claim the rule-based script wants made. `vi` names a caught Wolf or is empty; `about` is a seat found clean. */
  | { t: 'seed'; vi: string; en?: string; claim?: RoleId; about?: string };

export interface TableJob {
  at: number;
  botId: string;
  kind: 'think' | 'talk' | 'rethink' | 'pile';
  /** Pile: the names the vote is closing on; `calls` = the one about to call the first of them out. */
  targets?: string[];
  calls?: boolean;
  /** Pile: a second look near the end, for a ballot that waits to see where the village goes. */
  again?: boolean;
  why?: Why;
  /** The one voter that answers the person at once; the others think it over at their own pace. */
  lead?: boolean;
  /** An answer that waits for people to stop talking among themselves. */
  held?: boolean;
  /** Re-think: what was said, filled in when the job is handed out. */
  args?: Array<{ from: string; text: string }>;
}

export interface TableState {
  key: string;
  /** Who said it is new to the game: public, like a claim, and kept all match. */
  newbie?: string;
  /** The day a person was last asked whom they suspect. */
  asked?: number;
  /** The lesson has been given; ready-made lines and first-impression words already used this match. */
  taught?: boolean;
  used?: string[];
  /** A big table: today's bots the model is asked for, and (Solo) the calls this match has made (bigTable.ts). */
  picked?: Partial<Record<'vote' | 'think', { day: number; ids: string[] }>>;
  spent?: number;
  day: number;
  voting: boolean;
  /** Public lines already taken in (ids), newest last. */
  seen: string[];
  jobs: TableJob[];
  busy: Record<string, number>;
  /** Busy seats that owe an argument or a person an answer. */
  owed: Record<string, 'talk' | 'rethink'>;
  /** When people last talked among themselves (two or more of them at the table). */
  crosstalk: number;
  spoke: Record<string, number>;
  rethought: Record<string, number>;
  pend: Record<string, Array<{ from: string; text: string }>>;
  dayAt: number;
  lineAt: number;
  /** Bots whose morning thought is still out: they start nothing of their own, but a person is still answered. */
  musing?: Record<string, number>;
  nextTalk: number;
  /** Unprompted bot lines, and nudges, so far today. */
  own: number;
  nudges: number;
  /** The exchange running now: who has spoken in it, how many lines it may hold, when the last one came. */
  thread?: { by: string[]; size: number; at: number };
  /** Lines per player: whole match, and today. */
  total: Record<string, number>;
  today: Record<string, number>;
  /** A remark about somebody being quiet, or a demand for reasons, has been made today. */
  quiet: boolean;
  demanded: boolean;
  /** Body language seen lately ("Huy ném trứng Vy"). */
  acts: string[];
  /** Gestures already told of this match. */
  noted?: string[];
  /** What today's unprompted lines were drawn about, and how often each seat was their target this match. */
  intents: IntentLog;
  /** Lines about the night just gone, today. */
  night?: number;
  defended: string[];
  argued: Array<{ day: number; by: string; at: string }>;
  /** Who has spoken up for whom. */
  backed?: Array<{ day: number; by: string; at: string }>;
  /** Role claims, pinned for the whole match. */
  claims: Claim[];
  /** Bots that have already wavered out loud today, and those that have said aloud where their ballot stands. */
  wavered?: string[];
  stood?: string[];
  /** When the last bot let go of its ballot: the next waits a few seconds. */
  pulledAt?: number;
  /** A Wolf's lines whose private side was asked for, today. */
  asides?: Record<string, number>;
  /** When the vote opened, whether its last call has been made, and the names people pushed for. */
  voteAt: number;
  piled: boolean;
  /** Everybody has voted / the player wants it over: the last call comes early. */
  allIn: boolean;
  hurried: boolean;
  shout: Record<string, number>;
  /** Every (voter, target) seen on the board this match, to check what bots say happened. */
  cast: Array<[string, string]>;
  /** Whom a bot's claim line was written to name: the words themselves need not be readable. */
  claimAt: Record<string, string>;
  /** The day a canned "anybody there?" was last said. */
  nudged?: number;
  /** Today's share of lines, and whether the clock stood still, as of the last look (see tableNextAt). */
  cap: number;
  held: boolean;
  /** Idle lines spoken past the chatter share today. */
  spared?: { day: number; n: number };
  switched: Array<{ day: number; by: string; from: string; to: string }>;
}

export const newTable = (): TableState => ({
  key: '', day: 0, voting: false, seen: [], jobs: [], busy: {}, owed: {}, crosstalk: -1e15, spoke: {}, rethought: {}, pend: {},
  dayAt: 0, lineAt: 0, nextTalk: 0, own: 0, nudges: 0, total: {}, today: {}, quiet: false, demanded: false, acts: [], intents: { drawn: [], aimed: {} }, defended: [], argued: [], switched: [], wavered: [], stood: [],
  claims: [], asides: {}, voteAt: 0, piled: false, allIn: false, hurried: false, shout: {}, cast: [], claimAt: {}, cap: 0, held: false,
});

export interface Seat {
  id: string;
  name: string;
  alive: boolean;
  /** The server (or the tab) speaks for this seat. */
  bot: boolean;
}

export interface TableLine {
  id: string;
  senderId: string;
  text: string;
  at: number;
}

export interface TableCtx {
  now: number;
  /** Everybody at this table reads English: what the code writes is written so. */
  en?: boolean;
  matchKey: string;
  day: number;
  phase: string;
  /** When the running phase ends (0 = it has no clock). */
  endsAt: number;
  /** The clock stands still (Solo: the player has the chat or the notebook open) while the table keeps talking. */
  held?: boolean;
  seats: Seat[];
  /** Village channel only, no system lines, oldest first. */
  chat: TableLine[];
  /** Lines older than this belong to earlier days. */
  dayStartedAt: number;
  votes: Array<{ voterId: string; targetId: string }>;
  /** The bots' heads: a claim is written into them the moment it is heard. */
  minds: BotMinds;
  /** A bot Seer's real checks (undefined for any other role): its claim is read off these, not off its words. */
  checks?(botId: string): Array<{ id: string; wolf: boolean }> | undefined;
  rng(): number;
  /** A person-like delay before reacting, given how long it would be (tests shorten it). */
  pace?(ms: number): number;
}

const pause = (ctx: TableCtx, ms: number) => ctx.pace?.(ms) ?? ms;

/** A voter thinks again at most this often; the one answering a person may come back sooner. */
export const RETHINK_GAP_MS = 22_000;
const LEAD_GAP_MS = 8_000;
/** The voter answering a person is not the one to answer them again this soon: somebody else chips in. */
const LEAD_REST_MS = 14_000;
/** Nobody has typed for this long: somebody gets impatient (the answer itself takes a few seconds more). */
export const SILENCE_MS = 12_000;
// Lines a held day gets past its share, each only into a silence.
// ponytail: about six minutes of an open chat, then quiet: a walked-away player must not spend calls all night
const MORE_LINES = 24;
/** A job whose answer never came does not hold the seat for ever. */
const BUSY_MS = 30_000;
/** Lines of a rethink: the ids tell the table not to set everybody thinking again over them. */
export const RETHINK_LINE = 'bot_rv_';

const ACCUSES = /nghi|sói|soi|treo|vote|chốt|chot|gian|đáng ngờ|dang ngo|khả nghi|lạ|\?|sus|wolf|lynch|suspect/i;
const DEFENDS = /đừng|bênh|binh|tin|dân|ổn|oan|tha|đúng|có lý|leave|trust|innocent/iu;
export const SKIP_RALLY = /(?:bỏ|bo) (?:phiếu |phieu )?tr[ắa]ng|(?:đừng|dung|khỏi|khoi|không|khong|ko|k|hông|hong) treo(?![\p{L}\p{N}])(?=\s*(?:ai|nữa|nua|đi|di|nha|mn|$))|\bskip\b|\babstain\b|no lynch/iu;

const isDay = (phase: string) => phase === 'day_discussion' || phase === 'day_voting';

/** Mid-line or re-thinking a ballot. */
const talking = (t: TableState, id: string, now: number) => now - (t.busy[id] ?? -Infinity) < BUSY_MS;
const busy = (t: TableState, id: string, now: number) => talking(t, id, now) || now - (t.musing?.[id] ?? -Infinity) < BUSY_MS;
/** A thought and a line are held apart, so one finishing does not free the other. */
const hold = (t: TableState, j: TableJob, now: number) => {
  if (j.kind === 'think') (t.musing ??= {})[j.botId] = now;
  else t.busy[j.botId] = now;
};
/** Whether this job has to wait: an answer to a person waits only for a line or a ballot already under way. */
const waits = (t: TableState, j: TableJob, now: number) => (humanAnswer(j) ? talking : busy)(t, j.botId, now);

/** A bot holds one talk job at a time; a newer reason to speak replaces the older one. */
/** What a waiting line is worth: a newer one of less worth does not push it out. */
const worth = (w?: Why): number => (w?.t === 'answer' && w.human ? 3 : w?.t === 'accused' || w?.t === 'defend' ? 2 : w?.t === 'claim' || w?.t === 'rally' || w?.t === 'hit' ? 1 : 0);

function queue(t: TableState, job: TableJob): void {
  // a scripted claim has a place of its own: merged with anything else, the Seer never spoke
  const seed = (j: TableJob) => j.why?.t === 'seed';
  const i = t.jobs.findIndex((j) => j.botId === job.botId && j.kind === job.kind && seed(j) === seed(job));
  if (i < 0 || seed(job)) return void t.jobs.push(job);
  const old = t.jobs[i];
  if (worth(job.why) < worth(old.why)) return;
  t.jobs[i] = { ...job, at: Math.min(old.at, job.at), lead: old.lead || job.lead };
}

function namedIn(text: string, seats: Seat[]): Seat[] {
  const all = seats.map((s) => s.name);
  const found = namedSeats(text, all).seats.map((i) => seats[i]);
  const short = shortNames(all);
  // in the order the line says them: \"Vy, sao m vote Nam\" calls Vy first
  const low = text.normalize('NFC').toLowerCase();
  const at = (s: Seat) => {
    const i = [s.name, short.get(s.name)!].map((n) => low.indexOf(n.toLowerCase())).filter((x) => x >= 0);
    return i.length ? Math.min(...i) : low.length;
  };
  return found.sort((a, b) => at(a) - at(b));
}

function weight(t: TableState, ctx: TableCtx, s: Seat): number {
  const last = ctx.chat.slice(-3);
  const named = last.some((l) => l.senderId !== s.id && l.at > (t.spoke[s.id] ?? 0) && namedIn(l.text, ctx.seats).some((x) => x.id === s.id));
  return Math.max(0.05, personaOf(s.name).chat + 0.2 + (named ? 1.5 : 0) - 0.3 * (t.today[s.id] ?? 0));
}

function weighted<T>(list: T[], w: (x: T) => number, rng: () => number): T | undefined {
  const total = list.reduce((n, x) => n + w(x), 0);
  let at = rng() * total;
  for (const x of list) if ((at -= w(x)) <= 0) return x;
  return list[list.length - 1];
}

/** Bots that may be asked to speak now: alive, not mid-job, not just heard. */
const free = (t: TableState, ctx: TableCtx) =>
  ctx.seats.filter((s) => s.bot && s.alive && !busy(t, s.id, ctx.now) && ctx.now - (t.spoke[s.id] ?? 0) > 8000 && !t.jobs.some((j) => j.botId === s.id && j.kind === 'talk'));

const humanAnswer = (j: TableJob) => j.kind === 'talk' && j.why?.t === 'answer' && Boolean(j.why.human);

/** \"sao vote t\", \"ai vote tui\": the one to answer is one that did. */
const ASKS_VOTERS = /(?:sao|vì sao|vi sao|tại sao|tai sao|why)[^?.!]{0,30}(?:vote|phiếu|phieu|nghi|treo)|(?:ai|đứa nào|dua nao|who)[^?.!]{0,15}(?:vote|voted|phiếu|phieu)|(?:vote|bỏ phiếu|bo phieu) (?:t|tui|tôi|toi|mình|minh|tao|em|anh|me)\b/i;

/** The line starts by calling this seat, by its full name or the one friends use. */
function opensWith(text: string, name: string, all: string[]): boolean {
  const spoken = [name, shortNames(all).get(name) ?? name].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^\\s*(?:(?:ê|ơ|này|alo) )?(?:(?:ông|bà|anh|chị|bạn) )?(?:${spoken.join('|')})(?![\\p{L}])(?:\\s+ơi|\\s*[,:]|\\s+(?:sao|vì))`, 'iu').test(text);
}

function replies(t: TableState, ctx: TableCtx, from: Seat, text: string, count: number): void {
  let named = namedIn(text, ctx.seats).filter((s) => s.bot && s.alive && s.id !== from.id).slice(0, 3);
  // "Gia Bảo ơi sao vote Đức Anh": the one spoken to answers, not the one spoken about
  const to = named.find((s) => opensWith(text, s.name, ctx.seats.map((x) => x.name)));
  if (to) named = [to];
  if (!to && ASKS_VOTERS.test(text)) {
    const voters = ctx.seats.filter((s) => s.bot && s.alive && ctx.votes.some((v) => v.voterId === s.id && v.targetId === from.id));
    if (voters.length) {
      const asked = named.filter((s) => voters.includes(s));
      named = asked.length ? asked : [voters[Math.floor(ctx.rng() * voters.length) % voters.length]];
      count = 1;
    }
  }
  const another = namedIn(text, ctx.seats).some((s) => s.id !== from.id);
  let says = saysOf(text, another);
  // one lesson a match
  if (says === 'learn') {
    if (t.taught) says = undefined;
    t.taught = true;
  }
  if (isNewToIt(text, another)) t.newbie = from.id;
  // a newcomer asking to be taught gets the lesson and somebody ribbing them; a hello gets one or two back
  if (says === 'learn') count = 2;
  else if (says === 'greet') count = Math.min(count, 2);
  else if (says) count = 1;
  // People talking to each other are left alone until they fall silent, unless the line asks for a bot.
  const many = ctx.seats.filter((s) => !s.bot && s.alive).length > 1;
  const called = callsForBot(text, ctx.seats.filter((s) => s.bot && s.alive).map((s) => s.name));
  const held = many && !called;
  if (many) {
    t.crosstalk = ctx.now;
    count = 1;
    if (held && t.jobs.some((j) => humanAnswer(j) && !j.held)) return;
  }
  // one answer is owed per burst: the newest line wins over an answer not yet started
  t.jobs = t.jobs.filter((j) => !humanAnswer(j));
  const picked = many ? named.slice(0, 1) : [...named];
  let pool = ctx.seats.filter((s) => s.bot && s.alive && s.id !== from.id && !picked.includes(s));
  while (picked.length < Math.max(count, named.length ? 0 : 1) && pool.length) {
    const s = weighted(pool, (x) => weight(t, ctx, x) * (busy(t, x.id, ctx.now) || ctx.now - (t.spoke[x.id] ?? -Infinity) < 12_000 ? 0.1 : 1), ctx.rng)!;
    picked.push(s);
    pool = pool.filter((x) => x !== s);
  }
  picked.forEach((s, i) =>
    queue(t, {
      at: ctx.now + (held ? HOLD_MS : pause(ctx, 900 + ctx.rng() * 800)) + pause(ctx, i * (1800 + ctx.rng() * 2000)),
      botId: s.id,
      kind: 'talk',
      why: { t: 'answer', from: from.name, text, toMe: named.includes(s), human: true, ...(says ? { says: says === 'learn' && i > 0 ? ('tease' as const) : says } : {}) },
      ...(held ? { held } : {}),
    })
  );
}

function rethinkSoon(t: TableState, ctx: TableCtx, botId: string, lead: boolean, human: boolean): void {
  const gap = lead ? LEAD_GAP_MS : RETHINK_GAP_MS;
  // a short vote leaves no time for a long think
  const short = Boolean(ctx.endsAt) && ctx.endsAt - ctx.now < 30_000;
  const wait = pause(ctx, short ? 2500 + ctx.rng() * 1500 : lead ? 900 + ctx.rng() * 700 : 2500 + ctx.rng() * 5000);
  let at = Math.max(ctx.now + wait, (t.rethought[botId] ?? -Infinity) + gap);
  // every argument is weighed before the vote closes
  if (ctx.endsAt) at = Math.max(ctx.now + pause(ctx, 800), Math.min(at, ctx.endsAt - (lead ? 4000 : 6000)));
  const job = t.jobs.find((j) => j.botId === botId && j.kind === 'rethink');
  if (job) {
    job.at = Math.min(job.at, at);
    // one already due would answer a person in the same breath: it takes its few seconds like any other
    if (short && human) job.at = Math.max(job.at, ctx.now + wait);
    job.lead ||= lead;
  } else t.jobs.push({ at, botId, kind: 'rethink', ...(lead ? { lead } : {}) });
}

const nameAt = (ctx: TableCtx, id: string) => ctx.seats.find((s) => s.id === id)?.name ?? '?';

function headClaims(t: TableState, ctx: TableCtx): void {
  const living = ctx.seats.filter((s) => s.alive).map((s) => s.id);
  for (const s of ctx.seats) {
    if (s.bot && s.alive) claimHead(mindOf(ctx.minds, s.id), s.id, t.claims, { living, deaths: [], stubborn: personaOf(s.name).lay === 'stubborn', name: (id) => nameAt(ctx, id), seed: ctx.matchKey, en: ctx.en });
  }
}

/** Bots whose head now holds a solid reason move their ballot without waiting for the last call. */
function moveOnEvent(t: TableState, ctx: TableCtx, only?: string[]): void {
  for (const s of ctx.seats.filter((x) => !only || only.includes(x.id))) {
    if (!s.bot || !s.alive) continue;
    const top = mindOf(ctx.minds, s.id).suspects[0];
    if (top && top.level >= 4 && ctx.votes.find((v) => v.voterId === s.id)?.targetId !== top.id && !t.jobs.some((j) => j.botId === s.id && j.kind === 'pile'))
      t.jobs.push({ at: ctx.now + pause(ctx, 3000 + ctx.rng() * 6000), botId: s.id, kind: 'pile', targets: [top.id] });
  }
}

/** Pins what a line claims. True when it is news the whole table has to react to. */
function claimed(t: TableState, ctx: TableCtx, from: Seat, line: TableLine): boolean {
  const had = t.claims.find((c) => c.by === from.id);
  const fixed = line.id.startsWith('bot_claim') ? t.claimAt?.[from.id] : undefined;
  let said = fixed ? { role: 'seer' as const, wolves: [fixed], goods: [] } : parseClaim(line.text, from.id, ctx.seats, had?.role);
  const real = from.bot ? ctx.checks?.(from.id) : undefined;
  if (real && (said.role === 'seer' || had?.role === 'seer')) {
    // its own claim holds only what it really checked
    const wolf = (id: string) => real.some((x) => x.id === id && x.wolf);
    const named = said.wolves.length ? said.wolves : namedIn(line.text, ctx.seats).map((s) => s.id);
    said = { role: said.role, wolves: named.filter(wolf), goods: said.goods.filter((id) => real.some((x) => x.id === id && !x.wolf)) };
  }
  // the accused's own words go next to the accusation
  for (const c of t.claims) {
    if (c.wolves.includes(from.id) && c.replies.length < 2 && line.text.trim().split(/\s+/).length >= 3) c.replies.push({ id: from.id, text: line.text.slice(0, 100) });
  }
  const newRole = said.role && had?.role !== said.role ? said.role : undefined;
  const c: Claim | undefined = newRole ? { by: from.id, role: newRole, day: t.day, wolves: [], goods: [], replies: [] } : had;
  if (!c) return false;
  const fresh = said.wolves.filter((id) => !c.wolves.includes(id));
  c.wolves.push(...fresh);
  c.goods.push(...said.goods.filter((id) => !c.goods.includes(id)));
  if (newRole) t.claims = [...t.claims.filter((x) => x.by !== from.id), c].slice(-4);
  const counter = Boolean(newRole && t.claims.some((x) => x.by !== from.id && x.role === newRole));
  if (!fresh.length && !counter) return false;

  headClaims(t, ctx);
  const by = from.name;
  const at = fresh.length ? nameAt(ctx, fresh[0]) : by;
  const accused = ctx.seats.filter((s) => fresh.includes(s.id) && s.bot && s.alive);
  accused.forEach((s, i) => queue(t, { at: ctx.now + pause(ctx, 1200 + i * 1500), botId: s.id, kind: 'talk', why: { t: 'accused', by, at: s.name } }));
  let pool = ctx.seats.filter((s) => s.bot && s.alive && s.id !== from.id && !fresh.includes(s.id));
  for (let n = 0; n < 2 && pool.length; n++) {
    const s = weighted(pool, (x) => weight(t, ctx, x), ctx.rng)!;
    pool = pool.filter((x) => x !== s);
    queue(t, { at: ctx.now + pause(ctx, 3000 + n * 2500 + ctx.rng() * 2000), botId: s.id, kind: 'talk', why: { t: 'claim', by, at } });
  }
  if (t.voting) moveOnEvent(t, ctx);
  return true;
}

function heard(t: TableState, ctx: TableCtx, line: TableLine): void {
  const from = ctx.seats.find((s) => s.id === line.senderId);
  if (!from) return;
  if (from.bot && ASK_WHOM.test(line.text) && (line.id.startsWith('bot_reply') || namedIn(line.text, ctx.seats).some((s) => !s.bot))) t.asked = t.day;
  t.total[from.id] = (t.total[from.id] ?? 0) + 1;
  t.today[from.id] = (t.today[from.id] ?? 0) + 1;
  t.lineAt = Math.max(t.lineAt, line.at);
  t.spoke[from.id] = line.at;
  const named = namedIn(line.text, ctx.seats).filter((s) => s.id !== from.id);
  // an old match is no charge, no defence, no claim and no argument about today's ballot; it is still answered.
  // What else the line says counts as ever.
  const now = presentPart(line.text, t.day === 1);
  const old = oldTalkOnly(line.text, t.day === 1);
  const meant = namedIn(now, ctx.seats).filter((s) => s.id !== from.id);
  t.acts = t.acts.filter((a) => !GESTURES.some((g) => a.endsWith(g) && line.text.toLowerCase().includes(g)));
  if (!old && ACCUSES.test(now)) {
    for (const s of meant) t.argued.push({ day: t.day, by: from.id, at: s.id });
    t.argued = t.argued.slice(-30);
  }
  if (!old && (!ACCUSES.test(now) || DEFENDS.test(now))) for (const s of meant) t.backed = [...(t.backed ?? []), { day: t.day, by: from.id, at: s.id }].slice(-30);
  const human = !from.bot;
  const news = !old && !line.id.startsWith(RETHINK_LINE) && claimed(t, ctx, from, { ...line, text: now });
  const words = line.text.trim().split(/\s+/).length;

  // Voting: whoever is voting the speaker weighs what they said, a person's words or a bot's.
  // (a bot's grunt is not an argument)
  if (t.voting && !old && !line.id.startsWith(RETHINK_LINE) && (human || (words >= 3 && !line.id.includes('_can_')))) {
    const voting = (id: string) => ctx.votes.find((v) => v.voterId === id)?.targetId;
    const bots = ctx.seats.filter((s) => s.bot && s.alive && s.id !== from.id && voting(s.id));
    const voters = bots.filter((s) => voting(s.id) === from.id);
    // "vote Huy đi" / "bỏ trắng đi": whoever is half-hearted may come along
    const wish = packVoteWish([now], ctx.seats.map((s) => ({ id: s.id, name: s.name, isAlive: s.alive }))).target;
    if (wish && wish !== from.id) t.shout[wish] = (t.shout[wish] ?? 0) + 1;
    // "t bỏ Trang" at a table with a Trang is about her, not about skipping (the same for a Skip)
    const said = ctx.seats.reduce((s, p) => (/(^|\s)(trang|skip)$/i.test(p.name) ? s.replace(new RegExp(`${p.name.split(' ').pop()}(?![\\p{L}])`, 'giu'), ' ') : s), now);
    const rally = wish || SKIP_RALLY.test(said) ? bots.filter((s) => !voters.includes(s) && s.id !== wish && voting(s.id) !== (wish ?? ABSTAIN) && (mindOf(ctx.minds, s.id).vote?.sure ?? 2) <= 2).slice(0, 2) : [];
    const rested = voters.filter((s) => line.at - (t.spoke[s.id] ?? -Infinity) > LEAD_REST_MS);
    const lead = human ? (rested.find((s) => named.includes(s)) ?? [...rested].sort((a, b) => (t.rethought[a.id] ?? 0) - (t.rethought[b.id] ?? 0) || ctx.rng() - 0.5)[0]) : undefined;
    for (const s of [...voters, ...rally]) {
      (t.pend[s.id] ??= []).push({ from: from.name, text: now });
      t.pend[s.id] = t.pend[s.id].slice(-6);
      rethinkSoon(t, ctx, s.id, s === lead, human);
    }
    if (human) {
      // whoever answers for the vote has answered; a second voice only now and then
      const calledOther = named.some((s) => s.bot && s.alive && !voters.includes(s));
      if (!news && (!lead || calledOther || (!ASKS_VOTERS.test(line.text) && ctx.rng() < 0.3))) replies(t, ctx, from, line.text, 1);
      return;
    }
  }
  if (news) {
    // the claim is its own thread: the accused and two others already have their turn
    t.thread = { by: [from.id], size: 3, at: line.at };
    t.nextTalk = Math.max(t.nextTalk, ctx.now + 8000);
    return;
  }

  if (human) {
    const r = ctx.rng();
    // the person's thread goes first: whatever the bots were about to say to each other waits
    t.jobs = t.jobs.filter((j) => !(j.why?.t === 'answer' && !j.why.human));
    t.thread = { by: [from.id], size: 3, at: line.at };
    replies(t, ctx, from, line.text, r < 0.6 ? 1 : r < 0.88 ? 2 : 3);
    t.nextTalk = Math.max(t.nextTalk, ctx.now + 8000);
    return;
  }
  follow(t, ctx, from, line, named);
}

/** The opening line and two or three after it. */
const threadSize = (ctx: TableCtx) => 3 + Math.floor(ctx.rng() * 2);
/** What kind of thing a person just typed, where the kind changes how one answers. */
export type Says = 'greet' | 'learn' | 'tease' | 'rude' | 'clean' | 'ok';
// only about oneself: "Khôi chơi kiểu gì vậy" is an accusation, not somebody asking for the rules
const ME = '(?<![\\p{L}])(?:t|tui|tao|mình|em|tớ|tôi)(?![\\p{L}])';
const NO_IDEA = '(?:kb|k biết|ko biết|không biết|chưa biết|chả biết|đéo biết) chơi(?! thì)|biết chơi đâu';
const NEW_TO_IT = new RegExp(
  [
    `(?<![\\p{L}])(?:dạy|chỉ) ${ME} (?:chơi|với|cách|luật)`,
    `(?<![\\p{L}])dạy (?:chơi|t(?![\\p{L}]))`,
    `${ME} (?:(?:cũng|còn|là|vẫn|thì|có|người|gà) ){0,2}(?:mới chơi|lần đầu chơi|chơi lần đầu|${NO_IDEA})`,
    `${ME} (?:(?:phải|nên) )?chơi (?:sao|ntn|thế nào|kiểu gì|làm sao)(?! cũng)`,
    // no subject at the head of a clause is the speaker
    `(?:^|[,.!] ?)(?:${NO_IDEA})`,
    "how (?:do i|to) play|teach me|i(?: a|'?)m new|(?:my )?first (?:time|game) play",
  ].join('|'),
  'iu'
);
const NOT_A_PLEA = /(?<![\p{L}])(?:gian|nghi|vote|sói|wolf|sus)(?![\p{L}])/iu;
/** Somebody saying they are new or asking to be taught; a line about somebody else or about the hunt is neither. */
export const isNewToIt = (text: string, namesAnother = false): boolean => !namesAnother && !NOT_A_PLEA.test(text) && NEW_TO_IT.test(text.trim());
const SWEAR = '(?:loz|lồn|vl|vcl|vãi|đm|đkm|clm|cc|cặc|đéo|đếch|cmm|wtf|fuck\\w*|shit)';
const RUDE = new RegExp(`(?<![\\p{L}])${SWEAR}(?![\\p{L}])`, 'iu');
// "... t k phải sói loz bro": a word thrown in at the end is how they talk, not a jab at anybody
const TAIL = new RegExp(`(?:\\s+(?:${SWEAR}|bro|vậy|z|v)(?![\\p{L}])|[\\s.!?…=):(]|\\p{Extended_Pictographic})+$`, 'iu');
const PLEA = /(?<![\p{L}])oan(?![\p{L}])|sao (?:lại|cứ) (?:(?:vote|treo|nghi|chọn) )?(?:t|tui|tao|mình|em)(?![\p{L}])/iu;
const CLEAN = /(?<![\p{L}])(?:k|ko|không|hông|chả) phải (?:là )?sói|(?<![\p{L}])(?:t|tui|tao|mình|tớ|em|tôi) (?:là )?dân(?![\p{L}])|i(?:'| a)m (?:not (?:a )?wolf|(?:a |just a )?villager)/iu;
const HOW = /dạy|(?<![\p{L}])chỉ (?:t|tui|tao|mình|em)(?![\p{L}])|cách chơi|chơi (?:sao|ntn|thế nào|kiểu gì|làm sao)|(?:kb|k biết|ko biết|không biết|chưa biết|chả biết|đéo biết) chơi|biết chơi đâu|how|teach/iu;
export function saysOf(text: string, namesAnother = false): Says | undefined {
  const t = text.trim();
  if (PLEA.test(t) || (!t.includes('?') && CLEAN.test(t))) return 'clean';
  const body = t.replace(TAIL, '');
  if (RUDE.test(body || t)) return 'rude';
  if (isNewToIt(t, namesAnother) && HOW.test(t)) return 'learn';
  if (/^(?:hello|helo|hi+|chào|alo|yo|hey|hế lô)(?![\p{L}])/iu.test(t) && t.split(/\s+/).length <= 5) return 'greet';
  if (/^(?:ok|oke|okie|okay|ừ|uh|um|dạ|vâng)(?![\p{L}]).{0,8}$/iu.test(t)) return 'ok';
}

const asks = (text: string): boolean => /\?|(?<![\p{L}])(?:sao|hả)(?![\p{L}])/iu.test(text);
const GESTURES = ['cười', 'chỉ tay', 'hoảng', 'vỗ tay', 'vẫy', 'nhảy'];
/** No thread runs longer; chiming in stops earlier, at the size drawn for it. */
const THREAD_MAX = 5;
/** A thread that has been quiet this long is over. */
const THREAD_GAP_MS = 20_000;
/** How many threads the bots open by themselves in a day; each runs to its own size. */
export const openCap = (bots: number): number => Math.round(bots * 0.2) + 1;

/**
 * People talk in threads: a line opens one, and the next two to four belong to it. Whoever it names answers first;
 * with nobody named, or once they have, somebody else chips in, picked by what its head makes of the subject.
 */
function follow(t: TableState, ctx: TableCtx, from: Seat, line: TableLine, named: Seat[]): void {
  // the talk clock's lines open a thread others chip into; a stray line (a shout, a defence) starts one that only the
  // person it names answers, and an answer never restarts a full one
  const opens = /^bot_(open|chat|nudge)/.test(line.id);
  const answers = /^bot_(answer|reply)/.test(line.id);
  if (opens || !t.thread || line.at - t.thread.at > THREAD_GAP_MS || (!answers && t.thread.by.length >= THREAD_MAX)) t.thread = { by: [], size: opens ? threadSize(ctx) : 1, at: line.at };
  const th = t.thread;
  th.by.push(from.id);
  th.at = line.at;
  // a question put to somebody is answered even by a full thread
  if (th.by.length >= THREAD_MAX && !(named.length && asks(line.text))) return;
  // the exchange gets to run before anybody opens another
  if (th.by.length < th.size) t.nextTalk = Math.max(t.nextTalk, ctx.now + 7000);
  const bots = ctx.seats.filter((s) => s.bot && s.alive);
  // two people do not go at each other for more than four lines
  const tail = th.by.slice(-4);
  const worn = (id: string) => tail.length === 4 && tail.every((x) => x === from.id || x === id);
  const called = named.filter((s) => s.bot && s.alive && !worn(s.id));
  let next: Seat | undefined = called[0];
  // "m nghi t là sao?": nobody is named, but it is put to the one just answered
  if (!next && !named.length && /^bot_(answer|reply)/.test(line.id) && asks(line.text) && /(?<![\p{L}])(?:m|mày|ông|bà|bạn|cậu)(?![\p{L}])/iu.test(line.text))
    next = bots.find((s) => s.id === th.by[th.by.length - 2] && s.id !== from.id && !worn(s.id));
  const toMe = Boolean(next);
  if (!next) {
    // a vote announcement or a grunt that names nobody is left alone, as is a thread already waiting for a reply
    if (th.by.length >= th.size || line.id.startsWith(RETHINK_LINE) || (line.id.includes('_can_') && !named.length) || t.jobs.some((j) => j.why?.t === 'answer')) return;
    const about = named[0]?.id ?? from.id;
    const view = (id: string) => {
      const mind = ctx.minds.minds[id];
      return mind?.suspects.some((x) => x.id === about) || mind?.trusts.includes(about) ? 2.5 : 1;
    };
    const rest = free(t, ctx).filter((s) => s.id !== from.id && !th.by.includes(s.id));
    next = weighted(rest, (x) => weight(t, ctx, x) * view(x.id), ctx.rng)!;
    if (!next) return;
  }
  queue(t, { at: ctx.now + pause(ctx, 900 + ctx.rng() * 2100), botId: next.id, kind: 'talk', why: { t: 'answer', from: from.name, text: line.text, toMe } });
  t.nextTalk = Math.max(t.nextTalk, ctx.now + 9000);
}

/**
 * Takes in what has happened since the last look and plans what follows. True when the day ended with a person still
 * waiting for an answer: somebody has to say something anyway.
 */
export function tableSync(t: TableState, ctx: TableCtx): boolean {
  if (!isDay(ctx.phase)) {
    const unanswered = t.jobs.some(humanAnswer);
    t.jobs = [];
    t.pend = {};
    t.voting = false;
    return unanswered;
  }
  const key = `${ctx.matchKey}:${ctx.day}`;
  if (t.key !== key) {
    const newMatch = t.key.split(':')[0] !== ctx.matchKey;
    Object.assign(t, newTable(), newMatch ? {} : { total: t.total, argued: t.argued, backed: t.backed, switched: t.switched, seen: t.seen, claims: t.claims, cast: t.cast, claimAt: t.claimAt, newbie: t.newbie, taught: t.taught, used: t.used, spent: t.spent, intents: { drawn: [], aimed: t.intents?.aimed ?? {} } }, { key, day: ctx.day, dayAt: ctx.now, lineAt: ctx.now });
    ctx.seats.filter((s) => s.bot && s.alive).forEach((s, i) => t.jobs.push({ at: ctx.now + i * 120, botId: s.id, kind: 'think' }));
    t.nextTalk = ctx.now + 2500 + ctx.rng() * 2000;
  }
  if (ctx.phase === 'day_voting' && !t.voting) {
    t.voting = true;
    t.voteAt = ctx.now;
    t.piled = t.hurried = false;
    t.shout = {};
    t.pend = {};
    t.rethought = {};
    t.nextTalk = Math.max(t.nextTalk, ctx.now + 7000 + ctx.rng() * 4000);
    t.lineAt = ctx.now;
  }

  const fresh = ctx.votes.filter((v) => v.targetId && !t.cast.some(([a, b]) => a === v.voterId && b === v.targetId));
  t.cast.push(...fresh.map((v): [string, string] => [v.voterId, v.targetId]));
  t.cast = t.cast.slice(-120);

  const known = new Set(t.seen);
  for (const line of ctx.chat) {
    if (known.has(line.id) || line.at < ctx.dayStartedAt) continue;
    t.seen.push(line.id);
    heard(t, ctx, line);
  }
  t.seen = t.seen.slice(-200);
  // a ballot cast after the last call missed it: it still answers to what its bot holds as proof
  if (t.voting && t.piled && fresh.length) moveOnEvent(t, ctx, fresh.map((v) => v.voterId));

  if (t.voting) {
    const tally = new Map<string, string[]>();
    for (const v of ctx.votes) if (v.targetId !== ABSTAIN) tally.set(v.targetId, [...(tally.get(v.targetId) ?? []), v.voterId]);
    for (const [id, by] of tally) {
      const s = ctx.seats.find((x) => x.id === id && x.bot && x.alive);
      if (!s || by.length < 2 || t.defended.includes(id) || t.defended.length >= 2) continue;
      t.defended.push(id);
      queue(t, { at: ctx.now + pause(ctx, 1200 + ctx.rng() * 1500), botId: id, kind: 'talk', why: { t: 'defend', by: by.filter((x) => x !== id), votes: by.length } });
    }
  }

  t.allIn = t.voting && ctx.seats.every((s) => !s.alive || ctx.votes.some((v) => v.voterId === s.id && v.targetId));
  if (t.voting && !t.piled && (t.hurried || (t.allIn && ctx.now >= t.voteAt + pause(ctx, ALL_IN_MS)) || (ctx.endsAt && ctx.now >= lastCallAt(t, ctx.endsAt)))) lastCall(t, ctx);

  // The talk clock: opens a new thread when the last one has run out.
  const bots = ctx.seats.filter((s) => s.bot && s.alive);
  const cap = openCap(bots.length);
  t.cap = cap;
  t.held = Boolean(ctx.held);
  if (ctx.now - t.crosstalk < 2.5 * HOLD_MS) return false;
  const silent = ctx.now - t.lineAt > SILENCE_MS && !t.jobs.some((j) => j.kind === 'talk' && j.at - ctx.now < 3000) && !bots.some((s) => busy(t, s.id, ctx.now));
  if (ctx.now >= t.nextTalk || silent) {
    const pool = free(t, ctx);
    // A share of lines is for a day whose clock runs. While it stands still, each silence past that share gets one
    // more line, so the pace follows the time really gone by and not the day. Nobody gets impatient at a stopped clock.
    const quiet = ctx.now - t.lineAt > SILENCE_MS;
    const nudge = !ctx.held && quiet && ctx.now - t.dayAt > 20_000;
    const spare = ctx.held && silent && t.own >= cap && t.own < cap + MORE_LINES;
    if (pool.length && (nudge ? t.nudges < 4 : t.own < cap || spare)) {
      const s = weighted(pool, (x) => weight(t, ctx, x), ctx.rng)!;
      // a nudge opens a thread like any other line: it comes out of the same day's talk
      if (nudge) t.nudges++;
      t.own++;
      queue(t, { at: ctx.now, botId: s.id, kind: 'talk', why: nudge ? { t: 'nudge' } : t.own <= 2 && !t.voting ? { t: 'open' } : { t: 'chat' } });
      // on a held day, a line that comes to nothing is tried again shortly after, not a whole silence later
      t.lineAt = nudge ? ctx.now : ctx.held && silent ? ctx.now - SILENCE_MS + 2000 : t.lineAt;
    }
    // quicker while the day is young, never a burst
    t.nextTalk = ctx.now + (t.voting ? 8000 : 3500) + ctx.rng() * (t.voting ? 6000 : 4500);
  }
  return false;
}

const LAST_CALL_MS = 40_000;
/** With every ballot in, the table still takes this long to close ranks before the vote may close early. */
const ALL_IN_MS = 6000;
const lastCallAt = (t: TableState, endsAt: number) => endsAt - Math.min(LAST_CALL_MS, (endsAt - t.voteAt) * 0.6);

/** The names the vote is closing on: votes on them, shouts for them, a claimed Seer's finger. Most first. */
function frontRunners(t: TableState, ctx: TableCtx): string[] {
  const score = new Map<string, number>();
  const add = (id: string, n: number) => {
    if (id !== ABSTAIN && ctx.seats.some((s) => s.id === id && s.alive)) score.set(id, (score.get(id) ?? 0) + n);
  };
  for (const v of ctx.votes) add(v.targetId, 1);
  for (const [id, n] of Object.entries(t.shout)) add(id, Math.min(2, n) * 0.5);
  for (const c of t.claims) if (c.role === 'seer') c.wolves.forEach((id) => add(id, 2));
  return [...score].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 2).map(([id]) => id);
}

/** People close ranks before a vote ends: somebody calls a name, and each bot decides for itself (botRun's pile). */
function lastCall(t: TableState, ctx: TableCtx): void {
  t.piled = true;
  const targets = frontRunners(t, ctx);
  if (!targets.length) return;
  const bots = ctx.seats.filter((s) => s.bot && s.alive);
  // with every ballot in (or the player done waiting) they make up their minds in seconds: the vote may close
  const span = t.allIn || t.hurried ? 5000 : Math.max(1000, (ctx.endsAt || ctx.now + 12_000) - ctx.now - 6000);
  // whoever calls a name is voting it: one who already does, else one who moves there first
  const on = bots.filter((s) => ctx.votes.some((v) => v.voterId === s.id && v.targetId === targets[0]));
  const callers = on.length ? on : bots.filter((s) => s.id !== targets[0]);
  const caller = weighted(callers, (s) => personaOf(s.name).chat, ctx.rng);
  if (caller) {
    if (!on.length && !t.jobs.some((j) => j.botId === caller.id && j.kind === 'pile')) t.jobs.push({ at: ctx.now, botId: caller.id, kind: 'pile', targets, calls: true });
    queue(t, { at: ctx.now + pause(ctx, 500 + ctx.rng() * 1500), botId: caller.id, kind: 'talk', why: { t: 'rally', at: nameAt(ctx, targets[0]), id: targets[0] } });
  }
  for (const s of bots) {
    if (!t.jobs.some((j) => j.botId === s.id && j.kind === 'pile')) t.jobs.push({ at: ctx.now + pause(ctx, 2000 + ctx.rng() * span * 0.7), botId: s.id, kind: 'pile', targets });
  }
}

// `again` is a Wolf's second look at a packmate: a vote that stayed open for it would say so
const owes = (j: TableJob) => (j.kind === 'pile' && !j.again) || j.kind === 'rethink' || (j.kind === 'talk' && j.why?.t === 'answer' && Boolean(j.why.human));

/** One answer to a person at a time: this one waits for the one under way. */
const queued = (t: TableState, j: TableJob, now: number) =>
  humanAnswer(j) && !j.lead && Object.entries(t.owed).some(([id, k]) => k === 'talk' && talking(t, id, now));

/** The jobs whose time has come, each bot holding at most one. */
export function tableDue(t: TableState, now: number): TableJob[] {
  const out: TableJob[] = [];
  t.jobs.sort((a, b) => a.at - b.at);
  t.jobs = t.jobs.filter((j) => {
    if (j.at > now || waits(t, j, now)) return true;
    // one answer to a person at a time: what they type meanwhile joins the next one
    if (queued(t, j, now) && !out.some(humanAnswer)) return true;
    hold(t, j, now);
    if (owes(j)) t.owed[j.botId] = j.kind === 'talk' ? 'talk' : 'rethink';
    if (j.kind === 'rethink') {
      j.args = t.pend[j.botId] ?? [];
      delete t.pend[j.botId];
      t.rethought[j.botId] = now;
    }
    out.push(j);
    return false;
  });
  return out;
}

export function tableDone(t: TableState, botId: string, kind?: TableJob['kind']): void {
  if (kind === 'think' || !kind) delete t.musing?.[botId];
  if (kind === 'think') return;
  delete t.busy[botId];
  delete t.owed[botId];
}

/** A table with nothing due is not looked at more often than this. */
const MIN_WAKE_MS = 500;

/** When the table next has something to do, or null outside the day. */
export function tableNextAt(t: TableState, now: number, endsAt = 0): number | null {
  if (!t.key) return null;
  let at = t.nextTalk;
  // A silence is only worth waking for while it can still make somebody speak: nobody mid-turn (their turn coming
  // back wakes the table), and an impatience or a line left for it. Else its moment stays in the past for good.
  const speaks = t.held ? t.own < t.cap + MORE_LINES : t.nudges < 4 || (t.own < t.cap && now - t.dayAt <= 20_000);
  // (a bot still on its morning thought holds the silence too: no waking over and over until it is back)
  if (speaks && !Object.keys({ ...t.busy, ...t.musing }).some((id) => busy(t, id, now))) at = Math.min(at, t.lineAt + SILENCE_MS + 1);
  // real work is woken for when it is due, however soon
  let due = Infinity;
  for (const j of t.jobs) {
    if (waits(t, j, now) || queued(t, j, now)) at = Math.min(at, now + 1000);
    else due = Math.min(due, j.at);
  }
  if (t.voting && !t.piled) {
    for (const when of [endsAt ? lastCallAt(t, endsAt) : 0, t.allIn ? t.voteAt + ALL_IN_MS : 0]) if (when > now) due = Math.min(due, when);
  }
  return Math.max(Math.min(Math.max(at, now + MIN_WAKE_MS), due), now + 1);
}

/** Somebody still has an argument to weigh: the vote does not close early on them. */
export const tablePending = (t: TableState): boolean => t.jobs.some(owes) || Object.keys(t.owed).length > 0;

/** The player ends the vote: the last call now (on the next tableSync), and whatever waits is weighed now. */
export function tableHurry(t: TableState, now: number): void {
  t.jobs.filter(owes).forEach((j, i) => (j.at = Math.min(j.at, now + i * 500)));
}

/** Something the whole yard saw. */
export function tableNote(t: TableState, what: string): void {
  // a gesture is news once a match: the fourth tease about somebody pointing is a machine
  const gesture = GESTURES.find((g) => what.endsWith(g));
  if (gesture) {
    if (t.noted?.includes(gesture)) return;
    t.noted = [...(t.noted ?? []), gesture];
  }
  t.acts = [...t.acts, what].slice(-4);
}

export function tableAsk(t: TableState, botId: string, why: Why, at: number): void {
  queue(t, { at, botId, kind: 'talk', why });
}

/** Earlier days in a line each, from public record only. */
export function dayHistory(t: TableState, facts: PublicFacts | undefined, day: number, name: (id: string) => string, lang: 'vi' | 'en'): string[] {
  const vi = lang === 'vi';
  const out: string[] = [];
  for (let d = Math.max(1, day - 3); d < day; d++) {
    const parts: string[] = [];
    const night = (facts?.deaths ?? []).filter((x) => x.round === d && x.how === 'night').map((x) => name(x.id));
    if (night.length) parts.push(`${night.join(', ')} ${vi ? 'chết đêm' : 'died in the night'}`);
    const r = facts?.rounds.find((x) => x.round === d);
    if (r) {
      parts.push(`${vi ? 'phiếu' : 'votes'}: ${r.votes.map((v) => `${name(v.voter)}→${v.target === ABSTAIN ? (vi ? 'trắng' : 'skip') : name(v.target)}`).join(', ') || '-'}`);
      parts.push(r.lynched ? `${vi ? 'treo' : 'lynched'} ${name(r.lynched)}` : vi ? 'không treo ai' : 'nobody lynched');
    }
    const moved = t.switched.filter((x) => x.day === d).map((x) => `${name(x.by)} ${x.from === ABSTAIN ? (vi ? 'trắng' : 'skip') : name(x.from)}→${x.to === ABSTAIN ? (vi ? 'trắng' : 'skip') : name(x.to)}`);
    if (moved.length) parts.push(`${vi ? 'đổi phiếu' : 'changed vote'}: ${moved.join(', ')}`);
    const fought = [...new Set(t.argued.filter((x) => x.day === d).map((x) => `${name(x.by)}→${name(x.at)}`))].slice(-6);
    if (fought.length) parts.push(`${vi ? 'ai cà ai' : 'who went at whom'}: ${fought.join(', ')}`);
    if (parts.length) out.push(`${vi ? 'Ngày' : 'Day'} ${d}: ${parts.join('; ')}.`);
  }
  return out;
}
