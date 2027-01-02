// The table's turn-taking, the same for Solo and Online: who speaks, when, and who thinks again. Pure: it takes what
// happened and hands back the jobs that are due (botRun.ts carries them out). Its state is plain data kept with the
// match, so a room that slept picks up where it was.
import type { Known } from './botRecall.ts';
import { escapeRe } from './escapeRe.ts';
import { ASK_WHOM, shortNames } from './botVoice.ts';
import { askedSeats, ASKS_THEM, bareCall } from './botAsked.ts';
import { ruleAsked } from './botRules.ts';
import { oldTalkOnly, presentPart } from './oldFriends.ts';
import { namedSeats } from './autoGM.ts';
import { claimHead, mindOf, oneLine, VIEW_MAX, type BotMinds, type Claim } from './botMind.ts';
import { sparesSeer } from './seerTrust.ts';
import { callsForBot, HOLD_MS } from './chatChannels.ts';
import type { IntentLog } from './botIntent.ts';
import { ABSTAIN, packVoteWish, parseClaim, type PublicFacts } from './botAi.ts';
import { lookNights } from './claims.ts';
import { personaOf } from './botPersona.ts';
import type { RoleId } from '../types/game.ts';

export type Why =
  | { t: 'open' }
  | { t: 'chat' }
  | {
      t: 'answer';
      from: string;
      text: string;
      toMe: boolean;
      human?: boolean;
      says?: Says;
      /** The person's seat, and when this was first owed to them. */
      pid?: string;
      since?: number;
      /** `text` answers a question this bot put: what it asked, how the answer reads, and whose it is. */
      follow?: { q: string; about: string; last?: boolean };
      /** This bot was asked by name; `part` is what of the line was put to it, when the line says more than that. */
      asked?: boolean;
      part?: string;
    }
  | { t: 'nudge' }
  | { t: 'defend'; by: string[]; votes: number }
  | { t: 'hit'; from: string; prop: 'tomato' | 'egg' | 'rose' | 'water' }
  /** Somebody claimed a role: the accused answers, others react. */
  | { t: 'accused'; by: string; at: string }
  // clean: a Seer's first word that accuses nobody; `at` is whom it cleared, or the claimant itself when no check was told
  | { t: 'claim'; by: string; at: string; clean?: boolean }
  /** Said along with a ballot. */
  | { t: 'voted'; at: string; id: string; moved?: boolean; must?: boolean }
  /** The vote is closing: somebody calls the table onto one name. */
  | { t: 'rally'; at: string; id: string }
  /** A line the rule-based bots prepared (a Seer's claim): the model writes its own, this one stands in. */
  /** A claim the rule-based script wants made. `vi` names a caught Wolf or is empty; `about` is a seat found clean. */
  | { t: 'seed'; vi: string; en?: string; claim?: RoleId; about?: string; report?: boolean };

/** "đêm qua soi ai", "check ai ra gì", "who did you check": put to whoever says they are the Seer. */
export const ASKS_LOOK = /(?<![\p{L}])(?:soi|check)\s+(?:(?:được|đc|trúng)\s+)?(?:ai|đứa nào|con nào|thằng nào|người nào|gì)(?![\p{L}])|(?<![\p{L}])coi\s+(?:được|đc)\s+ai(?![\p{L}])|(?<![\p{L}])(?:(?:đêm|tối) qua|đêm \d+)[^.,!?;]*(?<![\p{L}])coi\s+(?:ai|đứa nào|con nào|thằng nào|người nào)(?![\p{L}])|(?<![\p{L}])coi\s+(?:ai|đứa nào|con nào|thằng nào|người nào)(?![\p{L}])[^.,!?;]*(?<![\p{L}])(?:(?:đêm|tối) qua|đêm \d+)(?![\p{L}\p{N}])|(?<![\p{L}])(?:soi|check)(?:ed)?\b[^.!?]{0,20}(?:ra (?:gì|sao)|thế nào|sao rồi)|(?<![\p{L}])(?:ai|gì)\b[^.!?]{0,12}(?:soi|check) (?:ai|được|ra)|who (?:did|have) (?:you|u) (?:check|inspect)|what did (?:you|u) (?:see|check|find)/iu;

export interface TableJob {
  at: number;
  botId: string;
  /** `claim`: this seat leads the gallows vote; botRun decides by its card whether it claims Seer. */
  kind: 'think' | 'talk' | 'rethink' | 'pile' | 'claim';
  /** Pile: the names the vote is closing on; `calls` = the one about to call the first of them out. */
  targets?: string[];
  calls?: boolean;
  /** Pile or claim: a second look near the end, for a ballot that waits to see where the village goes. */
  again?: boolean;
  why?: Why;
  /** The one voter that answers the person at once; the others think it over at their own pace. */
  lead?: boolean;
  /** An answer that waits for people to stop talking among themselves. */
  held?: boolean;
  /** Re-think: what was said, filled in when the job is handed out. */
  args?: Array<{ from: string; text: string; /** A call to move there or let off, from anybody. */ rally?: boolean; /** A claim from the gallows: weighed at once. */ plea?: boolean }>;
  /** `pile`: the last call pulled this one along to its first name (`targets` holds only that). */
  pulled?: boolean;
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
  /** Of `spent`: what a person was waiting for, paid from a purse of its own (soloTable.ts). */
  waited?: number;
  day: number;
  voting: boolean;
  /** Public lines already taken in (ids), newest last. */
  seen: string[];
  jobs: TableJob[];
  busy: Record<string, number>;
  /** Seats re-thinking a ballot, piling or pleading (`busy` is for lines). */
  weighing?: Record<string, number>;
  /** When a person last asked a bot voting them why: a re-think then speaks, and moves, only out loud (botRun.ts). */
  askedWhy?: Record<string, number>;
  /** Busy seats that owe an argument or a person an answer. */
  owed: Record<string, 'talk' | 'rethink'>;
  /** When people last talked among themselves (two or more of them at the table). */
  crosstalk: number;
  spoke: Record<string, number>;
  /** Per person: the bot answering them, and when its line went up. Today only. */
  talkingTo?: Record<string, { by: string; at?: number }>;
  rethought: Record<string, number>;
  pend: Record<string, NonNullable<TableJob['args']>>;
  /** The last line a person typed today while bots' ballots were on them. */
  answered?: Record<string, string>;
  dayAt: number;
  lineAt: number;
  /** Bots whose morning thought is still out: they start nothing of their own, but a person is still answered. */
  musing?: Record<string, number>;
  nextTalk: number;
  /** Unprompted bot lines, and nudges, so far today. */
  own: number;
  nudges: number;
  /** The exchange running now: who has spoken in it, how many lines it may hold, when the last one came. */
  thread?: { by: string[]; size: number; at: number; /** Started by a person's off-topic line: nobody picks it up. */ off?: boolean };
  /** How many off-topic lines people have typed today. */
  offTalk?: { day: number; n: number };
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
  /** Seats seen leading the vote today (`sure`: asked to claim by now). */
  cornered?: Record<string, { day: number; sure?: boolean }>;
  /** The day a seat began a claim from the table, the checks it tells with it, and a Wolf's one draw a day. */
  claiming?: Record<string, number>;
  claimGoods?: Record<string, string[]>;
  plea?: Record<string, number>;
  argued: Array<{ day: number; by: string; at: string }>;
  /** Who has spoken up for whom. */
  backed?: Array<{ day: number; by: string; at: string }>;
  /** Role claims, pinned for the whole match. */
  claims: Claim[];
  /** A question a bot has put to a seat and not heard back on, by that seat; and how often each person was asked today. */
  quiz?: Record<string, { by: string; q: string; at: number; day: number }>;
  quizzed?: Record<string, { day: number; n: number }>;
  /** What each bot has answered to each person or bot pushing it today. */
  told?: Record<string, { day: number; voting?: boolean; lines: string[] }>;
  /** Bots that have already wavered out loud today, and those that have said aloud where their ballot stands. */
  wavered?: string[];
  stood?: string[];
  /** When a ballot last moved with its line, and how many lines have granted the point today. */
  movedAt?: number;
  conceded?: number;
  /** Closing lines asked for so far: the next one is said another way. */
  ends?: number;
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
  /** The public half of the match as a head last saw it (botRecall.ts). */
  known?: Known;
  /** Whom a bot's claim line was written to name: the words themselves need not be readable. */
  claimAt: Record<string, string>;
  /** The first night the village's powers were gone (the Elder hanged): no claimed Seer has a look from then on. */
  sealedDay?: number;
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
  dayAt: 0, lineAt: 0, nextTalk: 0, own: 0, nudges: 0, total: {}, today: {}, quiet: false, demanded: false, acts: [], intents: { drawn: [], aimed: {} }, defended: [], argued: [], switched: [], wavered: [], stood: [], conceded: 0,
  claims: [], asides: {}, voteAt: 0, piled: false, allIn: false, hurried: false, shout: {}, cast: [], claimAt: {}, cap: 0, held: false,
});

/**
 * What a new day of the same match keeps. Everything else starts over: newTable() names no optional field, so laying
 * it over the old table alone left yesterday's in place (two lines about the first night silenced every later death).
 */
const CARRIED = ['total', 'argued', 'backed', 'switched', 'seen', 'claims', 'cast', 'claimAt', 'sealedDay', 'newbie', 'taught', 'used', 'spent', 'waited', 'noted', 'ends', 'known'] as const;

/** A table read back from storage has no call running for it: what it waited on went with the page or the server. */
export function tableReload(t: TableState): void {
  t.busy = {};
  t.weighing = {};
  t.owed = {};
  delete t.musing;
  // a claim still being written is written again
  delete t.claiming;
  delete t.cornered;
}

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
  /** The village's powers are gone. */
  sealed?: boolean;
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

const w = (words: string) => `(?<![\\p{L}])(?:${words})(?![\\p{L}])`;
// judging somebody: stands even when put as "sao nó gian vậy?"
const SHADY = new RegExp(w('lying|liar|hiền quá|hiền kiểu|có tật|đảo mắt|mắt đảo|gian|né|cấn|lạ|khả nghi|đáng ngờ|dang ngo|im quá|im re|im lặng|ít nói|giả vờ|giả nai|diễn sâu|đóng kịch|láo|xạo|nói dối|lươn|mờ ám|tỉnh bơ|sus|shady|guilty|quiet|playing the innocent'), 'iu');
const WOLFISH = new RegExp(w('sói|wolf|soi'), 'iu');
// going after somebody: a charge when the speaker does it or calls for it, a report when somebody else is its subject
const GOES_AT = new RegExp(w('nghi|ngờ|vote|voting|voted|bầu|bỏ phiếu|treo|chốt|chot|dồn|dí|cà(?! chua| khịa)|nghĩ lại rồi|đổi ý|đổi sang|chuyển sang|chuyển qua|đổi phiếu (?:qua|sang)|(?:t|tui|tao|mình|em) bỏ(?! qua| phiếu| trắng)|lynch|hang|suspect'), 'iu');
const NOT_SO = new RegExp(`${w("không|ko|k|chưa|chả|chẳng|hông|not|don't|dont|never|hết|isn't|isnt|ain't")}\\s+(?:\\p{L}+\\s+)?${w('nghi|vote|treo|dồn|chốt|dí|sus|suspect|wolf|sói|tin|trust')}`, 'iu');
// "dồn Anh hoài chi dữ vậy": asking them to stop, not joining in
const PILING = /(?<![\p{L}])(?:dồn|dí)(?![\p{L}])(?:\s+\p{L}+){0,2}?\s+(?:chi|dữ vậy|dữ dị|dữ nha|lẹ dữ)(?![\p{L}])/iu;
const STANDS_BY = new RegExp(`${w('đừng|bênh|binh|tin|dân|ra dan|la dan|villager|ổn|oan|tha|đúng(?! khi)|có lý|hiền|tốt|sạch|vô tội|leave|trust|innocent|clean')}|${w('không|ko|k|chưa|not')} (?:phải )?(?:là )?${w('sói|wolf')}|(?:isn't|isnt|ain't) (?:a )?(?:wolf)`, 'iu');
// "không phải dân", "not a villager": the word for clean, denied
const NOT_CLEAN = /(?<![\p{L}])(?:không|ko|k|chưa|not|isn't|isnt|ain't)\s+(?:phải\s+|phai\s+)?(?:là\s+|la\s+|a\s+)?(?:dân|dan|villager)(?![\p{L}])/iu;
// "không tin Kiệt", "đừng tin nó": distrust is a charge ("không tin Kiệt là sói" is not)
const DISTRUST = /(?<![\p{L}])(?:đừng|dung|không|ko|k|chưa|chả|don't|dont|never)\s+(?:\p{L}+\s+)?(?:tin|trust)(?![\p{L}])/iu;
// "t tin Huy là sói" stands by nobody
const CALLS_WOLF = /(?<![\p{L}])(?:là|is a|is the)\s+(?:ma )?(?:sói|wolf)(?![\p{L}])/iu;
// "ai chưa vote thì dồn vô Cyan đi": a call, not a question
const CALL = /(?<![\p{L}])thì\s+(?:dồn|vote|treo|chốt)(?![\p{L}])|(?<![\p{L}])(?:đi|di|nha|nhé)[\s,!.…)=]*$/iu;
// "sao m vote Kiệt", "ai tin Kiệt", "Kiệt dân hả?": asking, not saying
const YES_NO = new RegExp(`${w('hả|hở|à|chưa|không|ko|hông|hong')}[\\s)=:?!.…]*$`, 'iu');
const ASKING = new RegExp(`[?？]\\s*$|${w('ai|who')}[^?.!]{0,20}${w('vote|voted|nghi|treo|tin|trust|suspect')}|${w('sao|vì sao|tại sao|why')}[^?.!]{0,30}${w('vote|voted|phiếu|nghi|treo|dí|dồn|bênh|tin')}`, 'iu');
const ME_FIRST = new RegExp(`^(?:(?:treo|vào|vô)\\s+)?${w('t|tui|tôi|toi|mình|minh|tao|tớ|em|me')}`, 'iu');
const THAT_ONE = new RegExp(w('bả|ổng|ông|bà|nó|m|mày|u|you'), 'iu');

/**
 * Who a line holds something against, and whom it stands by, read clause by clause: only what it states. A question,
 * and another player's ballot or suspicion passed on, are neither.
 */
export function stances(text: string, seats: Seat[]): { against: Seat[]; backed: Seat[] } {
  const short = shortNames(seats.map((s) => s.name));
  const names = seats.flatMap((s) => [s.name, short.get(s.name)!]).map((n) => escapeRe(n.normalize('NFC')));
  // typed without tones "soi" is also the Seer's verb: in front of a name it is looking at somebody, not calling a wolf
  const bare = names.map((n) => n.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd'));
  const looks = new RegExp(`(?<!(?:ra|la|là)\\s)${w('soi')}(?=\\s+(?:(?:ra|thử|thu|được|duoc)\\s+)?${w([...names, ...bare].join('|'))})`, 'giu');
  // "Huy vote", "ông cứ dí": somebody else is the one doing it
  const other = new RegExp(`${w([...names, 'ông|bà|anh|chị|bạn|cậu|m|mày|nó|hắn|you|u|he|she|they'].join('|'))}\\s+(?:${w('đã|mới|vừa|cũng|cứ|lại|từng|sao|hôm qua|nãy|giờ|hoài|just|also|still|been|keeps?')}\\s+)*$`, 'iu');
  const against: Seat[] = [];
  const backed: Seat[] = [];
  const add = (list: Seat[], them: Seat[]) => them.forEach((s) => list.includes(s) || list.push(s));
  const clauses = text
    .normalize('NFC')
    // "nghĩ lại rồi, Kiệt": the name is what was switched to
    .replace(/(nghĩ lại rồi|đổi ý(?: rồi)?),\s*/giu, '$1 ')
    .split(/(?<=[.!?…;,\n])\s*|\s+(?=(?:mà|nhưng|but|nên|vì(?!\s+sao)|so|cause|because)(?![\p{L}]))/u)
    .filter((c) => c.trim());
  // "ê Lan Anh, …": whom the line is put to, and so whom its "bả", "m", "u" are
  const hail = (clauses[0] ?? '').split(/\s+/).length <= 4 && !GOES_AT.test(clauses[0] ?? '') && !SHADY.test(clauses[0] ?? '') ? namedIn(clauses[0] ?? '', seats) : [];
  // "… ông gian gian, Cyan ơi"
  const called = hail.length === 1 ? hail : namedIn(/([^,.;:!?…]+?)\s+ơi(?![\p{L}])/iu.exec(text.normalize('NFC'))?.[1] ?? '', seats);
  const addressed = called.length === 1 ? called : [];
  // the one being talked about, for the clauses that name nobody: "Kiệt kìa, gian lắm"
  let carried: Seat[] = [];
  for (const clause of clauses) {
    const here = namedIn(clause, seats);
    let them = here.length ? here : THAT_ONE.test(clause) && addressed.length ? addressed : carried;
    const asked = (ASKING.test(clause) && !CALL.test(clause)) || YES_NO.test(clause);
    const verb = GOES_AT.exec(clause);
    const after = verb ? clause.slice(verb.index + verb[0].length).trimStart() : '';
    // "vote Minh Khôi" is a name, not "vote me"
    const atMe = ME_FIRST.test(after) && !namedIn(after.split(/\s+/).slice(0, 2).join(' '), seats).some((x) => [x.name, short.get(x.name)!].some((n) => after.normalize('NFC').toLowerCase().startsWith(n.toLowerCase().split(' ')[0])));
    // a call to do it ("ông vote Kiệt đi") and a complaint ("Kiệt dí t hoài") are charges; the rest is a report
    const report = Boolean(verb && !atMe && other.test(clause.slice(0, verb.index)) && !new RegExp(`${w('đi|nha|nhé|coi|thử')}[\\s!.…]*$`, 'iu').test(clause) && !/^(?:u|m|mày)(?![\p{L}])/iu.test(after));
    // "Kim nghi tui": the one complained about is who does it, not anybody named after
    if (atMe) {
      const doer = namedIn(clause.slice(0, verb!.index), seats);
      them = doer.length ? doer : addressed.length ? addressed : carried;
    }
    const shady = SHADY.test(clause);
    const distrust = DISTRUST.test(clause) && !CALLS_WOLF.test(clause);
    const stands = !distrust && !CALLS_WOLF.test(clause) && !NOT_CLEAN.test(clause) && STANDS_BY.test(clause) && !shady && !NOT_SO.test(clause.replace(/(?:không|ko|k|chưa|not|isn't|isnt|ain't) (?:phải )?(?:là |a |the )?(?:sói|wolf)/giu, ''));
    const charges = distrust || !stands && !NOT_SO.test(clause.replace(/(?<![\p{L}])ai (?:còn )?chưa (?:vote|treo)(?![\p{L}])/iu, '')) && !(PILING.test(clause) && !atMe) && (asked ? shady && !YES_NO.test(clause) && !verb : shady || (WOLFISH.test(clause.replace(looks, 'check')) && !report) || (Boolean(verb) && !report && !/(?<![\p{L}])bị (?:treo|vote|dồn)/iu.test(clause)));
    if (charges) add(against, them);
    if (stands && !asked) add(backed, them);
    if (asked || charges) carried = [];
    else if (here.length) carried = [here[0]];
  }
  return { against, backed };
}
export const SKIP_RALLY = /(?:bỏ|bo) (?:phiếu |phieu )?tr[ắa]ng|(?:đừng|dung|khỏi|khoi|không|khong|ko|k|hông|hong) treo(?![\p{L}\p{N}])(?=\s*(?:ai|nữa|nua|đi|di|nha|mn|$))|\bskip\b|\babstain\b|no lynch/iu;

/** Pushing for a reason: why, what on, explain yourself. */
export const PRESSES = new RegExp(
  `${w('sao|vì sao|vi sao|tại sao|tai sao|why|how come')}[^?.!]{0,40}${w('vote|voted|nghi|nghĩ|treo|dí|dồn|chọn|chỉ|sus|suspect|accuse|hang')}|` +
    w('cụ thể|cu the|chỗ nào|cho nao|căn cứ|can cu|bằng chứng|chứng cứ|giải thích|giai thich|nói rõ|noi ro|lý do|ly do|dựa (?:vô|vào|đâu)|dua vao|dua vo|(?:lạ|sai|gian|cấn|né) (?:chỗ|gì|sao|đâu)|làm gì (?:lạ|sai|gian)|thấy gì|explain|proof|based on what|what did (?:i|he|she|they)'),
  'iu'
);

const EMPTY_WORDS = /(?<![\p{L}])(?:t|tao|tui|tớ|tôi|mình|em|m|mày|bạn|ông|bà|cậu|b|á|à|ạ|ơ|ủa|ê|hả|hở|hử|là|sao|gì|thế|vậy|v|z|cơ|chứ|đâu|nha|nhỉ|ta|what|huh|why|me|i|you|so)(?![\p{L}])/giu;
/** A question with nothing of its own (\"t á?\", \"là sao?\") can only be about what was just said to it. */
export const bareAsk = (text: string, name: string): boolean =>
  asks(text) && !/\p{L}/u.test(name.split(' ').reduce((s, part) => s.replace(new RegExp(`(?<![\\p{L}])${escapeRe(part)}(?![\\p{L}])`, 'giu'), ' '), text).replace(EMPTY_WORDS, ' '));

// \"t dan ma\", \"tui đâu phải sói\": read with the marks off, the model often takes these for a question or a sulk
const SAYS_INNOCENT = /(?<![a-z])(?:t|tui|tao|minh|to|em|toi)\s+(?:la\s+)?dan(?![a-z])|(?<![a-z])(?:k|ko|khong|hong|cha|dau)\s+phai\s+(?:la\s+)?soi(?![a-z])|i'?m (?:not (?:a |the )?wolf|(?:a |just a )?villager)/i;
export const saysInnocent = (text: string): boolean => SAYS_INNOCENT.test(text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd'));

const toldKey = (botId: string, from: string) => `${botId}<${from}`;
/**
 * What this bot has already answered to the one asking it, today, or in this phase only (`now`): a plain \"t á?\" pushes
 * on what was just said, not on this morning's. Asked the first time, its reason is just said.
 */
export function toldBefore(t: TableState, botId: string, from: string, now = false): string[] {
  const had = t.told?.[toldKey(botId, from)];
  return had && had.day === t.day && (!now || had.voting === t.voting) ? had.lines : [];
}
export function noteTold(t: TableState, botId: string, from: string, line: string, before: string[]): void {
  (t.told ??= {})[toldKey(botId, from)] = { day: t.day, voting: t.voting, lines: [...before, line].slice(-6) };
}

const isDay = (phase: string) => phase === 'day_discussion' || phase === 'day_voting';

/** Mid-line or re-thinking a ballot. */
const held = (at: number | undefined, now: number) => now - (at ?? -Infinity) < BUSY_MS;
/** Writing or typing a line. A ballot being re-thought is held apart: a person asking does not wait for it. */
const talking = (t: TableState, id: string, now: number) => held(t.busy[id], now);
const busy = (t: TableState, id: string, now: number) => talking(t, id, now) || held(t.weighing?.[id], now) || held(t.musing?.[id], now);
/** A thought and a line are held apart, so one finishing does not free the other. */
const writes = (kind: TableJob['kind']) => kind === 'talk' || kind === 'claim';
const hold = (t: TableState, j: TableJob, now: number) => {
  if (j.kind === 'think') (t.musing ??= {})[j.botId] = now;
  else if (writes(j.kind)) t.busy[j.botId] = now;
  else (t.weighing ??= {})[j.botId] = now;
};
/** Whether this job has to wait: an answer to a person waits only for a line already under way. */
const waits = (t: TableState, j: TableJob, now: number) =>
  j.kind !== 'claim' && ((humanAnswer(j) ? talking : busy)(t, j.botId, now) || (j.kind === 'rethink' && t.askedWhy?.[j.botId] !== undefined && t.jobs.some((x) => x.botId === j.botId && humanAnswer(x))));

/** A bot holds one talk job at a time; a newer reason to speak replaces the older one. */
/** What a waiting line is worth: a newer one of less worth does not push it out. */
const worth = (w?: Why): number => (w?.t === 'answer' && w.human ? 3 : w?.t === 'accused' || w?.t === 'defend' ? 2 : w?.t === 'claim' || w?.t === 'rally' || w?.t === 'hit' || (w?.t === 'answer' && w.asked) ? 1 : 0);

function queue(t: TableState, job: TableJob): void {
  // a scripted claim, word of a ballot that left what was said, and the one answer to a Seer who accused nobody each
  // have a place of their own: merged with anything else they were never said
  const seed = (j: TableJob) => j.why?.t === 'seed' || (j.why?.t === 'voted' && Boolean(j.why.must)) || (j.why?.t === 'claim' && Boolean(j.why.clean));
  // what two people are owed by the same bot stays two answers
  const other = (j: TableJob) => humanAnswer(j) && humanAnswer(job) && owedTo(j).pid !== owedTo(job).pid;
  const i = t.jobs.findIndex((j) => j.botId === job.botId && j.kind === job.kind && seed(j) === seed(job) && !other(j));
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

/** "sao …", "vote t chi vậy", "ai vote t": a question, where "mấy người vote t kìa" only says so. */
export const A_QUESTION = /\?|(?<![\p{L}])(?:sao|hả|ha|chi|ai|why|who|giải thích|giai thich|bằng chứng|bang chung|gì mà|gi ma)(?![\p{L}])/iu;
const OF_BALLOT = /(?<![\p{L}])(?:vote|voted|phiếu|phieu|nghi|treo)(?![\p{L}])/iu;
// the question itself, fillers and words for the ballot, typed with the marks or without
const ASK_FILLER = /(?<![\p{L}])(?:t|tao|tui|tớ|tôi|toi|mình|minh|em|m|mày|may|bạn|ban|ông|ong|bà|ba|cậu|cau|b|á|à|a|ạ|ơ|o|ủa|ua|ê|e|hả|ha|hở|hử|hu|là|la|sao|gì|gi|thế|vậy|vay|v|z|zậy|zay|cơ|co|chứ|chu|đâu|dau|nha|nhỉ|nhi|ta|đi|di|what|huh|why|who|me|i|you|so|vote|voted|nghi|treo|phiếu|phieu|chi|lại|lai|giải|giai|thích|thich|vì|vi|tại|tai|cũng|cung|ai|đứa|dua|nào|nao)(?![\p{L}])/giu;
// "không sao", "ai cũng…", "sao cũng được" and "vote nhanh ha" hold a question's words and ask nothing
const NOT_ASKING = /(?<![\p{L}])(?:(?:không|khong|ko|k|hông|hong|chả|cha|chẳng|chang|có|co)\s+sao|ai\s+(?:cũng|cung|chả)|sao\s+(?:cũng|cung|chả)\s+(?:được|duoc|đc|dc|vậy|vay|thế|the)|(?:vote|bỏ phiếu|bo phieu)\s+(?:nhanh|lẹ|le|mau|gấp|gap|đi|di)(?:\s+(?:lên|len|thôi|thoi))?\s+ha)(?![\p{L}])/giu;
const asksSomething = (text: string): boolean => A_QUESTION.test(text.normalize('NFC').replace(NOT_ASKING, ' '));
// "t vote đâu", "t có vote ông đâu", "t đâu có vote": a denial, something to weigh
const DENIES_VOTE = /(?<![\p{L}])(?:t|tui|tao|mình|minh|tớ|tôi|toi|em)\s+(?:(?:có|co|đã|da)\s+)?(?:(?:vote|bầu|bau)(?![\p{L}])[^,.?!]{0,20}(?<![\p{L}])(?:đâu|dau)|(?:đâu|dau)\s+(?:(?:có|co)\s+)?(?:vote|bầu|bau))(?![\p{L}])/iu;
/** "sao vote t", "ai vote t vậy": asked and nothing else, no word to weigh. `names`: who may be addressed. */
const bareWhy = (text: string, names: string[]): boolean =>
  asksSomething(text) && !DENIES_VOTE.test(text) && !/\p{L}/u.test(names.flatMap((n) => n.split(' ')).reduce((s, part) => s.replace(new RegExp(`(?<![\\p{L}])${escapeRe(part)}(?![\\p{L}])`, 'giu'), ' '), text.normalize('NFC')).replace(ASK_FILLER, ' '));
/** \"sao vote t\", \"ai vote tui\": the one to answer is one that did. */
const ASKS_VOTERS = /(?:sao|vì sao|vi sao|tại sao|tai sao|why)[^?.!]{0,30}(?:vote|phiếu|phieu|nghi|treo)|(?:ai|đứa nào|dua nao|who)[^?.!]{0,15}(?:vote|voted|phiếu|phieu)|(?:vote|bỏ phiếu|bo phieu) (?:t|tui|tôi|toi|mình|minh|tao|em|anh|me)\b/i;
/** Asked why the ballot is on them: "sao vote t", "vote t chi v", or a bare "giải thích đi". `names`: who is addressed. */
export const asksWhyVote = (text: string, names: string[]): boolean => asksSomething(text) && (ASKS_VOTERS.test(text) || bareWhy(text, names));

/** The line starts by calling this seat, by its full name or the one friends use. */
function opensWith(text: string, name: string, all: string[]): boolean {
  const spoken = [name, shortNames(all).get(name) ?? name].map((n) => escapeRe(n));
  return new RegExp(`^\\s*(?:(?:ê|ơ|này|alo) )?(?:(?:ông|bà|anh|chị|bạn) )?(?:${spoken.join('|')})(?![\\p{L}])(?:\\s+ơi|\\s*[,:]|\\s+(?:sao|vì))`, 'iu').test(text);
}

/** How many people can be owed an answer at once: a table full of people must not keep the bots talking non-stop. */
const OWED_PEOPLE = 3;

const owedTo = (j: TableJob) => j.why as Extract<Why, { t: 'answer' }>;

/** The bots a person's line puts something to, by name, the one to speak first leading. */
const askedBots = (text: string, seats: Seat[], from: Seat) => askedSeats(text, seats).filter((a) => a.seat.bot && a.seat.alive && a.seat.id !== from.id).slice(0, 3);

/** How long after a bot's answer a line with no name in it is still said to that bot. */
const FOLLOW_UP_MS = 25_000;
const TO_ALL = /(?<![\p{L}])(?:ai|mn|mọi người|cả làng|cả bàn|cả nhà|mấy (?:bạn|ông|bà|người|đứa)|các bạn|who|anyone|everyone|everybody|guys|yall)(?![\p{L}])/iu;
// thrown back at what was just heard
const COMEBACK = /^(?:ủa|ơ|hả|ờ|ừ|ồ|xạo|thiệt|thật|chắc|ghê|ok|oke|nói|thôi|vậy|rõ|giải thích|really|seriously|sure|why)(?![\p{L}])|(?<![\p{L}])(?:m|mày|ông|bà|bạn|cậu|you|u|nói thật|xạo|láo)(?![\p{L}])/iu;

/** A line that carries on with the one who answered: names nobody, is not for the table, asks or comes back at it. */
function goesOn(text: string, seats: Seat[], from: Seat): boolean {
  if (namedIn(text, seats).some((s) => s.id !== from.id) || TO_ALL.test(text) || ASKS_VOTERS.test(text) || ASKS_LOOK.test(text) || ruleAsked(text)) return false;
  const says = saysOf(text);
  return says !== 'greet' && says !== 'learn' && (asks(text) || COMEBACK.test(text));
}

/** Living bots whose ballot is on this seat. */
const votersOf = (ctx: TableCtx, id: string) => ctx.seats.filter((s) => s.bot && s.alive && ctx.votes.some((v) => v.voterId === s.id && v.targetId === id));

function replies(t: TableState, ctx: TableCtx, from: Seat, text: string, count: number): void {
  // what they typed and nobody has started answering: still one answer, to all of it
  const mine = t.jobs.filter((j) => humanAnswer(j) && owedTo(j).pid === from.id && !following(j, from.id));
  const reacting = new Set(t.jobs.filter((j) => following(j, from.id)).map((j) => j.botId));
  const before = mine.length ? owedTo(mine[0]) : undefined;
  const all = before ? [...before.text.split(' / '), text].slice(-VIEW_MAX.burst).join(' / ') : text;
  let asked = askedBots(text, ctx.seats, from).filter((a) => !reacting.has(a.seat.id)).map((a) => ({ seat: a.seat, part: a.part }));
  // a line that asks nobody does not take the question away from whoever an earlier one asked; "sao vote t" does
  if (!asked.length && !(ASKS_VOTERS.test(text) && votersOf(ctx, from.id).length))
    asked = mine.flatMap((j) => {
      const seat = owedTo(j).asked ? ctx.seats.find((s) => s.id === j.botId && s.alive) : undefined;
      return seat ? [{ seat, part: owedTo(j).part ?? owedTo(j).text }] : [];
    });
  // "linh cảm thôi á? nói thật đi", typed straight at whoever just answered: theirs, and drawn to somebody else it
  // read as two bots sharing one head (the one that just spoke is all but never drawn)
  const last = t.talkingTo?.[from.id];
  if (!asked.length && last?.at !== undefined && ctx.now - last.at <= FOLLOW_UP_MS && goesOn(text, ctx.seats, from)) {
    const seat = ctx.seats.find((s) => s.id === last.by && s.bot && s.alive);
    if (seat && !t.jobs.some((j) => humanAnswer(j) && j.botId === seat.id && owedTo(j).pid !== from.id)) asked = [{ seat, part: text }];
  }
  let named = asked.length ? asked.map((a) => a.seat) : namedIn(text, ctx.seats).filter((s) => s.bot && s.alive && s.id !== from.id && !reacting.has(s.id)).slice(0, 3);
  // "Khôi, t thấy m lạ": the one spoken to answers, not the one spoken about
  const to = asked.length ? asked[0].seat : named.find((s) => opensWith(text, s.name, ctx.seats.map((x) => x.name)));
  if (to && !asked.length) named = [to];
  // somebody's name on its own is a call to them: nobody else chimes in
  const call = named.length === 1 && bareCall(all, named[0].name, ctx.seats.map((x) => x.name));
  if (call) count = 1;
  const onThem = ctx.votes.filter((v) => v.targetId === from.id).map((v) => ctx.seats.find((s) => s.id === v.voterId)?.name ?? '');
  if (!to && (ASKS_VOTERS.test(text) || (t.voting && (bareAsk(text, '') || (asksSomething(text) && (OF_BALLOT.test(text) || bareWhy(text, onThem))))))) {
    const voters = votersOf(ctx, from.id);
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
  if (!asked.length) says ??= before?.says;
  if (isNewToIt(text, another)) t.newbie = from.id;
  // a newcomer asking to be taught gets the lesson and somebody ribbing them; a hello gets one or two back
  if (says === 'learn') count = 2;
  else if (says === 'greet') count = Math.min(count, 2);
  else if (says) count = 1;
  // People talking to each other are left alone until they fall silent, unless the line asks for a bot.
  const many = ctx.seats.filter((s) => !s.bot && s.alive).length > 1;
  const called = callsForBot(text, ctx.seats.filter((s) => s.bot && s.alive).map((s) => s.name));
  // (somebody asking how the game works is not people talking among themselves)
  const held = many && !called && says !== 'rule';
  if (many) {
    t.crosstalk = ctx.now;
    count = 1;
    if (held && t.jobs.some((j) => humanAnswer(j) && !j.held)) {
      for (const j of mine) owedTo(j).text = all;
      return;
    }
  }
  // one answer is owed per burst, per person: their newest line wins over their own answer not yet started. What
  // somebody else asked by name stays owed; their idle talk gives way.
  t.jobs = t.jobs.filter((j) => !humanAnswer(j) || following(j, from.id) || (owedTo(j).pid !== from.id && (owedTo(j).asked || !j.held)));
  for (;;) {
    const owed = t.jobs.filter(humanAnswer);
    if (new Set(owed.map((j) => owedTo(j).pid)).size < OWED_PEOPLE) break;
    const oldest = owed.sort((a, b) => Number(owedTo(a).asked ?? false) - Number(owedTo(b).asked ?? false) || (owedTo(a).since ?? 0) - (owedTo(b).since ?? 0))[0];
    t.jobs = t.jobs.filter((j) => !humanAnswer(j) || owedTo(j).pid !== owedTo(oldest).pid);
  }
  // asked whom they checked, naming no bot: whoever claimed Seer answers, not somebody drawn
  const seers = ASKS_LOOK.test(text) && !named.some((s) => s.bot) ? ctx.seats.filter((s) => s.bot && s.alive && t.claims.some((c) => c.by === s.id && c.role === 'seer')) : [];
  const picked = seers.length ? seers : many ? named.slice(0, 1) : [...named];
  // somebody already owing another person an answer is not drawn for this one too
  let pool = ctx.seats.filter((s) => s.bot && s.alive && s.id !== from.id && !picked.includes(s) && !t.jobs.some((j) => humanAnswer(j) && j.botId === s.id));
  // a line that asks somebody by name is theirs: nobody is drawn to chime in
  while (!asked.length && picked.length < Math.max(count, named.length ? 0 : 1) && pool.length) {
    const s = weighted(pool, (x) => weight(t, ctx, x) * (busy(t, x.id, ctx.now) || ctx.now - (t.spoke[x.id] ?? -Infinity) < 12_000 ? 0.1 : 1), ctx.rng)!;
    picked.push(s);
    pool = pool.filter((x) => x !== s);
  }
  picked.forEach((s, i) => {
    const part = asked.find((a) => a.seat.id === s.id)?.part;
    queue(t, {
      at: ctx.now + (held ? HOLD_MS : pause(ctx, 900 + ctx.rng() * 800)) + pause(ctx, i * (1800 + ctx.rng() * 2000)),
      botId: s.id,
      kind: 'talk',
      why: {
        t: 'answer', from: from.name, text: all, toMe: named.includes(s), human: true, pid: from.id, since: before?.since ?? ctx.now,
        ...(says ? { says: says === 'learn' && i > 0 ? ('tease' as const) : says } : {}),
        ...(part ? { asked: true, ...(part !== all.trim() ? { part } : {}) } : {}),
      },
      ...(held ? { held } : {}),
    });
  });
}

const ABOUT_GAME = new RegExp(w('sói|wolf|tiên tri|seer|bảo vệ|guard|phù thủy|witch|thợ săn|hunter|cupid|dân|villager|vai|role|vote|voting|phiếu|bầu|treo|chốt|nghi|sus|suspect|lynch|hang|cắn|bite|chết|die|died|dead|đêm|night|ngày|làng|village|ván|game|khai|claim|gian|tin|trắng|skip|tha|đúng rồi|đồng ý|theo (?:luôn|ông|bà)|nói (?:lẹ|đi)|hết giờ|im (?:hết|quá|re)|agree|quiet'), 'iu');
const ASKS_ANY = new RegExp(`[?？]|${w('ai|sao|hả|gì|nào|không|who|why|what|how|m|mày|ông|bà|bạn|cậu|you|u')}`, 'iu');
/** "trời mưa rồi", "abc": nobody named, nothing of the game in it, nobody asked anything. */
const offTopic = (text: string, seats: Seat[]): boolean => !ABOUT_GAME.test(text) && !ASKS_ANY.test(text) && !namedIn(text, seats).length && !saysOf(text) && !isNewToIt(text);

function rethinkSoon(t: TableState, ctx: TableCtx, botId: string, lead: boolean, human: boolean): void {
  // a person arguing is heard while there is still time to act on it
  const gap = lead || human ? LEAD_GAP_MS : RETHINK_GAP_MS;
  // a short vote leaves no time for a long think
  const short = Boolean(ctx.endsAt) && ctx.endsAt - ctx.now < 30_000;
  const wait = pause(ctx, human ? (lead ? 700 + ctx.rng() * 500 : 1200 + ctx.rng() * 1500) : short ? 2500 + ctx.rng() * 1500 : lead ? 900 + ctx.rng() * 700 : 2500 + ctx.rng() * 5000);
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

const CORNER_SHORT_MS = 20_000;
/**
 * A bot leading the gallows vote is asked to claim: at three votes (two at a table of eight or fewer), or at two once
 * under 20 s are left or every ballot is in; two votes with time to spare are a coin toss. Asked whatever its card is.
 */
function corner(t: TableState, ctx: TableCtx, id: string, votes: number): void {
  const had = t.cornered?.[id]?.day === t.day ? t.cornered[id] : undefined;
  if (had?.sure) return;
  const allIn = ctx.seats.every((s) => !s.alive || ctx.votes.some((v) => v.voterId === s.id && v.targetId));
  const short = Boolean(ctx.endsAt) && ctx.endsAt - ctx.now < CORNER_SHORT_MS;
  const sure = votes >= 3 || ctx.seats.length <= 8 || short || allIn || Boolean(t.hurried) || (!had && ctx.rng() < 0.5);
  (t.cornered ??= {})[id] = { day: t.day, sure };
  if (sure) t.jobs.push({ at: ctx.now, botId: id, kind: 'claim' });
  else if (!had && ctx.endsAt) t.jobs.push({ at: ctx.endsAt - CORNER_SHORT_MS + 1000, botId: id, kind: 'claim', again: true });
}

/** Pins what a line claims. True when it is news the whole table has to react to. */
function claimed(t: TableState, ctx: TableCtx, from: Seat, line: TableLine): boolean {
  const had = t.claims.find((c) => c.by === from.id);
  const fixed = line.id.startsWith('bot_claim') ? t.claimAt?.[from.id] : undefined;
  // a claim the table made for a bot says what its book says, however the model worded it
  const told = line.id.startsWith('bot_claim') ? t.claimGoods?.[from.id] : undefined;
  let said = fixed || told ? { role: 'seer' as const, wolves: fixed ? [fixed] : [], goods: told ?? [] } : parseClaim(line.text, from.id, ctx.seats, had?.role);
  const real = from.bot ? ctx.checks?.(from.id) : undefined;
  if (real && (said.role === 'seer' || had?.role === 'seer')) {
    // its own claim holds only what it really checked
    const wolf = (id: string) => real.some((x) => x.id === id && x.wolf);
    const named = said.wolves.length ? said.wolves : namedIn(line.text, ctx.seats).map((s) => s.id);
    said = { role: said.role, wolves: named.filter(wolf), goods: said.goods.filter((id) => real.some((x) => x.id === id && !x.wolf)) };
  }
  // what the claimer says after being spoken of is its side of it
  const named = namedIn(line.text, ctx.seats);
  for (const c of t.claims) if (c.by !== from.id && named.some((s) => s.id === c.by)) c.asked = true;
  // the accused's own words go next to the accusation
  for (const c of t.claims) {
    if (c.wolves.includes(from.id) && c.replies.length < VIEW_MAX.replies && line.text.trim().split(/\s+/).length >= 3) c.replies.push({ id: from.id, text: line.text.slice(0, VIEW_MAX.reply).trim() });
  }
  const newRole = said.role && had?.role !== said.role ? said.role : undefined;
  const c: Claim | undefined = newRole ? { by: from.id, role: newRole, day: t.day, wolves: [], goods: [], replies: [] } : had;
  if (!c) return false;
  if (said.role || said.wolves.length || said.goods.length) {
    const own = oneLine(line.text, VIEW_MAX.claimLine);
    c.lines = [...(c.lines ?? []).filter((x) => x !== own), own].slice(-VIEW_MAX.claimLines);
  } else if (c.asked && line.text.trim().split(/\s+/).length >= 3) {
    const own = oneLine(line.text, VIEW_MAX.claimLine);
    c.more = [...(c.more ?? []).filter((x) => x !== own), own].slice(-VIEW_MAX.claimLines);
  }
  const fresh = said.wolves.filter((id) => !c.wolves.includes(id));
  const cleared = said.goods.filter((id) => !c.goods.includes(id));
  c.wolves.push(...fresh);
  c.goods.push(...cleared);
  const looks = [...said.wolves, ...said.goods];
  const nights = t.day === 1 ? Object.fromEntries(looks.map((id) => [id, 1])) : lookNights(line.text, t.day, ctx.seats, [...c.wolves, ...c.goods]);
  if (Object.keys(nights).length) c.night = { ...c.night, ...nights };
  // when it was last said (a bite that night proves it), and on which day each later check was told
  if (t.day > c.day && (said.role || said.wolves.length || said.goods.length)) {
    c.said = t.day;
    for (const id of [...fresh, ...cleared]) (c.on ??= {})[id] = t.day;
  }
  if (newRole) t.claims = [...t.claims.filter((x) => x.by !== from.id), c].slice(-VIEW_MAX.claims);
  const counter = Boolean(newRole && t.claims.some((x) => x.by !== from.id && x.role === newRole));
  if (!fresh.length && !counter) {
    // a Seer's first word is answered by somebody even when it accuses nobody
    const s = newRole === 'seer' && weighted(ctx.seats.filter((s) => s.bot && s.alive && s.id !== from.id && !cleared.includes(s.id)), (x) => weight(t, ctx, x), ctx.rng);
    if (s) queue(t, { at: ctx.now + pause(ctx, 3000 + ctx.rng() * 2000), botId: s.id, kind: 'talk', why: { t: 'claim', by: from.name, at: cleared.length ? nameAt(ctx, cleared[0]) : from.name, clean: true } });
    return false;
  }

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

/** How a model reads an answer to its bot's question: fair enough, a dodge, or not adding up. */
export type Verdict = 'xuoi' | 'ne' | 'vo_ly';
/** How long an answer is still an answer. */
const QUIZ_MS = 30_000;
/** How many times in one day a person is pressed by the table's questions. */
export const QUIZ_CAP = 2;
/** A question answered is let go of or pushed once more this often. */
const REACTS = 0.6;
const YOU = /(?<![\p{L}])(?:m|mày|ông|bà|bạn|cậu|b|u|you)(?![\p{L}])/iu;
const quizzedToday = (t: TableState, id: string) => (t.quizzed?.[id]?.day === t.day ? t.quizzed[id].n : 0);
export const countQuiz = (t: TableState, id: string) => ((t.quizzed ??= {})[id] = { day: t.day, n: quizzedToday(t, id) + 1 });
/** People the table has asked enough for one day. */
export const askedOut = (t: TableState): string[] => Object.keys(t.quizzed ?? {}).filter((id) => quizzedToday(t, id) >= QUIZ_CAP);

const following = (j: TableJob, pid: string) => j.why?.t === 'answer' && Boolean(j.why.follow) && j.why.follow!.about === pid;

/**
 * A line that answers a bot's question gets that bot one more word on it: that bot's id, so nobody answers in its place.
 * A person's answer is everything they type until the asker speaks, so it waits for them as a reply to them would.
 */
function reaction(t: TableState, ctx: TableCtx, from: Seat, line: TableLine): string | undefined {
  if (line.id.startsWith(RETHINK_LINE) || line.id.startsWith('bot_claim') || ruleAsked(line.text)) return;
  const wait = () => ctx.now + pause(ctx, 2500 + ctx.rng() * 1500);
  const pending = !from.bot ? t.jobs.find((j) => following(j, from.id)) : undefined;
  // "sao vote t" is for whoever is voting them: not the answer to another bot's question, nor part of its follow-up
  const voters = !from.bot && asksSomething(line.text) && ASKS_VOTERS.test(line.text) ? votersOf(ctx, from.id) : [];
  const elsewhere = (id: string) => voters.length > 0 && ![...voters, ...namedIn(line.text, ctx.seats)].some((s) => s.id === id);
  if (pending && !elsewhere(pending.botId)) {
    const why = owedTo(pending);
    why.text = [...why.text.split(' / '), line.text].slice(-VIEW_MAX.burst).join(' / ');
    pending.at = Math.max(pending.at, wait());
    return pending.botId;
  }
  const q = t.quiz?.[from.id];
  if (!q || elsewhere(q.by)) return;
  // a question of their own, put to anybody (the asker too), is not their answer: it gets the ordinary reply
  if (ASKS_THEM.test(line.text) && askedSeats(line.text, ctx.seats.filter((s) => s.id !== from.id)).length) return;
  // somebody has answered this person since that was asked: "ý là sao?" carries on with them, and the question stays open
  const last = from.bot ? undefined : t.talkingTo?.[from.id];
  if (last?.at !== undefined && last.at > q.at && ctx.now - last.at <= FOLLOW_UP_MS && goesOn(line.text, ctx.seats, from)) return;
  delete t.quiz![from.id];
  const asker = ctx.seats.find((s) => s.id === q.by && s.bot && s.alive);
  // drawn whatever the answer is worth
  const goes = ctx.rng() < REACTS;
  if (!asker || !goes || q.day !== t.day || line.at - q.at > QUIZ_MS) return;
  queue(t, {
    at: from.bot ? ctx.now + pause(ctx, 1500 + ctx.rng() * 2000) : wait(),
    botId: asker.id,
    kind: 'talk',
    why: {
      t: 'answer', from: from.name, text: line.text, toMe: true,
      follow: { q: q.q, about: from.id, ...(!from.bot && quizzedToday(t, from.id) >= QUIZ_CAP ? { last: true } : {}) },
      ...(from.bot ? {} : { human: true, pid: from.id, since: ctx.now }),
    },
  });
  t.nextTalk = Math.max(t.nextTalk, ctx.now + 8000);
  return asker.id;
}

/** What a bot's line asks, and of whom: by name, or \"ông\" said straight back to the one before. One reaction each. */
function noteQuiz(t: TableState, ctx: TableCtx, from: Seat, line: TableLine): void {
  if (!from.bot || line.id.startsWith('bot_follow') || line.id.startsWith(RETHINK_LINE) || !ASKS_THEM.test(line.text)) return;
  const others = ctx.seats.filter((s) => s.alive && s.id !== from.id);
  let to: Seat | undefined = askedSeats(line.text, others)[0]?.seat;
  if (!to && /^bot_(answer|reply)/.test(line.id) && asks(line.text) && YOU.test(line.text)) {
    const before = [...ctx.chat].reverse().find((c) => c.at < line.at && c.senderId !== from.id);
    to = others.find((s) => s.id === before?.senderId);
  }
  if (!to) return;
  (t.quiz ??= {})[to.id] = { by: from.id, q: line.text, at: line.at, day: t.day };
  if (!to.bot) countQuiz(t, to.id);
}

function heard(t: TableState, ctx: TableCtx, line: TableLine): void {
  const from = ctx.seats.find((s) => s.id === line.senderId);
  if (!from) return;
  if (from.bot && ASK_WHOM.test(line.text) && (line.id.startsWith('bot_reply') || namedIn(line.text, ctx.seats).some((s) => !s.bot))) t.asked = t.day;
  t.total[from.id] = (t.total[from.id] ?? 0) + 1;
  t.today[from.id] = (t.today[from.id] ?? 0) + 1;
  t.lineAt = Math.max(t.lineAt, line.at);
  t.spoke[from.id] = line.at;
  if (from.bot && /^bot_(reply|follow)/.test(line.id)) for (const x of Object.values(t.talkingTo ?? {})) if (x.by === from.id) x.at ??= line.at;
  const named = namedIn(line.text, ctx.seats).filter((s) => s.id !== from.id);
  // an old match is no charge, no defence, no claim and no argument about today's ballot; it is still answered.
  // What else the line says counts as ever.
  const now = presentPart(line.text, t.day === 1);
  const old = oldTalkOnly(line.text, t.day === 1);
  const meant = stances(now, ctx.seats);
  t.acts = t.acts.filter((a) => !GESTURES.some((g) => a.endsWith(g) && line.text.toLowerCase().includes(g)));
  if (!old) {
    // "Nam chết rồi, chắc nó nói nhiều quá" is no charge: somebody was teased for going at a dead player
    for (const s of meant.against) if (s.id !== from.id && s.alive) t.argued.push({ day: t.day, by: from.id, at: s.id });
    t.argued = t.argued.slice(-30);
    for (const s of meant.backed) if (s.id !== from.id && s.alive) t.backed = [...(t.backed ?? []), { day: t.day, by: from.id, at: s.id }].slice(-30);
  }
  const human = !from.bot;
  const back = reaction(t, ctx, from, line);
  // somebody else the answer names still gets a say; the one who asked has its follow-up
  const others = back !== undefined && (human ? askedBots(line.text, ctx.seats, from).map((a) => a.seat) : named.filter((s) => s.bot)).some((s) => s.id !== back);
  noteQuiz(t, ctx, from, line);
  // a rules question argues nothing and accuses nobody: one bot answers it, and that is all
  if (human && ruleAsked(line.text)) {
    replies(t, ctx, from, line.text, 1);
    t.thread = { by: [from.id], size: 1, at: line.at, off: true };
    t.nextTalk = Math.max(t.nextTalk, ctx.now + 8000);
    return;
  }
  // the first of a day is banter like any other; from the second, one bot answers and nobody picks it up
  if (human && offTopic(line.text, ctx.seats)) t.offTalk = { day: t.day, n: (t.offTalk?.day === t.day ? t.offTalk.n : 0) + 1 };
  const aside = human && t.offTalk?.day === t.day && t.offTalk.n > 1 && offTopic(line.text, ctx.seats);
  const news = !old && !line.id.startsWith(RETHINK_LINE) && claimed(t, ctx, from, { ...line, text: now });
  const words = line.text.trim().split(/\s+/).length;

  // Voting: whoever is voting the speaker weighs what they said, a person's words or a bot's.
  // (a bot's grunt is not an argument)
  // somebody claiming Seer from the gallows is heard like a person doing it, ready-made line or not
  const plea = line.id.startsWith('bot_claim') && t.claiming?.[from.id] === t.day;
  if (t.voting && !old && !line.id.startsWith(RETHINK_LINE) && (human || plea || (words >= 3 && !line.id.includes('_can_')))) {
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
    // whoever is asked by name answers, not another voter in their place
    const asked = human ? askedBots(line.text, ctx.seats, from).map((a) => a.seat) : [];
    const lead = !human && !plea ? undefined : asked.length ? rested.find((s) => asked.includes(s)) : (rested.find((s) => named.includes(s)) ?? [...rested].sort((a, b) => (t.rethought[a.id] ?? 0) - (t.rethought[b.id] ?? 0) || ctx.rng() - 0.5)[0]);
    if (human && voters.length) (t.answered ??= {})[from.id] = now;
    // a person asking a voter why is answered like any question, not at the end of a re-think; one that argues too is
    // weighed after the answer, and a bare "sao vote t" has nothing to weigh
    const empty = bareWhy(line.text, voters.map((s) => s.name));
    const asksWhy = human && voters.length > 0 && asksSomething(line.text) && (ASKS_VOTERS.test(line.text) || (!wish && (empty || OF_BALLOT.test(line.text))));
    const bare = asksWhy && empty && !wish && !rally.length;
    for (const s of bare ? [] : [...voters, ...rally]) {
      (t.pend[s.id] ??= []).push({ from: from.name, text: now, ...(wish || SKIP_RALLY.test(said) ? { rally: true } : {}), ...(plea ? { plea } : {}) });
      t.pend[s.id] = t.pend[s.id].slice(-6);
      rethinkSoon(t, ctx, s.id, s === lead, human || plea);
    }
    if (human) {
      // whoever answers for the vote has answered; a second voice only now and then
      const calledOther = (asked.length ? asked : named).some((s) => s.bot && s.alive && !voters.includes(s));
      // a line read as news still put its question to somebody
      if (back ? others : news ? asked.length : asksWhy || !lead || calledOther || (!ASKS_VOTERS.test(line.text) && ctx.rng() < 0.3)) replies(t, ctx, from, line.text, 1);
      // one of them answers; none of them answers a second time from its re-think
      if (asksWhy && t.jobs.some((j) => humanAnswer(j) && owedTo(j).pid === from.id)) for (const s of voters) (t.askedWhy ??= {})[s.id] = ctx.now;
      if (aside) t.thread = { by: [from.id], size: 1, at: line.at, off: true };
      return;
    }
  }
  if (news) {
    // the claim is its own thread: the accused and two others already have their turn
    t.thread = { by: [from.id], size: 3, at: line.at };
    t.nextTalk = Math.max(t.nextTalk, ctx.now + 8000);
    // (a line read as news still put its question to somebody)
    if (human && askedBots(line.text, ctx.seats, from).length) replies(t, ctx, from, line.text, 1);
    return;
  }

  if (back && !others) return;

  if (human) {
    const r = ctx.rng();
    // the person's thread goes first: whatever the bots were about to say to each other waits
    t.jobs = t.jobs.filter((j) => !(j.why?.t === 'answer' && !j.why.human));
    t.thread = { by: [from.id], size: aside ? 1 : 3, at: line.at, ...(aside ? { off: true } : {}) };
    replies(t, ctx, from, line.text, aside || r < 0.6 ? 1 : r < 0.88 ? 2 : 3);
    t.nextTalk = Math.max(t.nextTalk, ctx.now + 8000);
    return;
  }
  follow(t, ctx, from, line, named);
}

/** The opening line and two or three after it. */
const threadSize = (ctx: TableCtx) => 3 + Math.floor(ctx.rng() * 2);
/** What kind of thing a person just typed, where the kind changes how one answers. */
export type Says = 'greet' | 'learn' | 'tease' | 'rude' | 'clean' | 'ok' | 'rule';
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
  // how the game works, whoever asks: answered by the rules, never a plea or a swear to take up
  if (ruleAsked(t)) return 'rule';
  if (PLEA.test(t) || (!t.includes('?') && CLEAN.test(t))) return 'clean';
  const body = t.replace(TAIL, '');
  if (RUDE.test(body || t)) return 'rude';
  if (isNewToIt(t, namesAnother) && HOW.test(t)) return 'learn';
  if (/^(?:hello|helo|hi+|chào|alo|yo|hey|hế lô)(?![\p{L}])/iu.test(t) && t.split(/\s+/).length <= 5) return 'greet';
  if (/^(?:ok|oke|okie|okay|ừ|uh|um|dạ|vâng)(?![\p{L}]).{0,8}$/iu.test(t)) return 'ok';
}

export const asks = (text: string): boolean => /\?|(?<![\p{L}])(?:sao|hả)(?![\p{L}])/iu.test(text);
const GESTURES = ['cười', 'chỉ tay', 'hoảng', 'vỗ tay', 'vẫy', 'nhảy'];
/** A bot saying it never did that. */
const DENIES = /(?<![\p{L}])(?:t|tui|tao|mình|tớ|em|anh|chị)\s+(?:(?:đâu\s+)?có\s+[^,.?!]{1,30}đâu|\p{L}+\s+hồi nào)(?![\p{L}])/iu;
/** No thread runs longer; chiming in stops earlier, at the size drawn for it. */
const THREAD_MAX = 5;
/** A thread that has been quiet this long is over. */
const THREAD_GAP_MS = 20_000;
/** How many threads the bots open by themselves in a day; each runs to its own size. */
export const openCap = (bots: number): number => Math.round(bots * 0.2) + 1;

/** A question or a demand, mark or no mark: silence there reads as dodging. */
const WANTS_ANSWER = /(?<![\p{L}])(?:sao|gì|ai|nào)(?![\p{L}])|(?<![\p{L}])(?:không|ko|hông|chưa|hả|à|v|vậy|z|đi|coi|xem)(?:\s+(?:đó|á|vậy|v|z|ta|nè|đấy|thế))?[\s.!)=]*$/iu;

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
  if (th.off && answers) return;
  // a question put to somebody is answered even by a full thread
  if (th.by.length >= THREAD_MAX && !(named.length && asks(line.text))) return;
  // the exchange gets to run before anybody opens another
  if (th.by.length < th.size) t.nextTalk = Math.max(t.nextTalk, ctx.now + 7000);
  const bots = ctx.seats.filter((s) => s.bot && s.alive);
  // two people do not go at each other for more than four lines
  // "t có nghi ông đâu": whoever it is said to may answer; a second bot only denies something back
  // (a real question beside the denial is still a question: "m nghi t là sao? t có làm gì đâu")
  if (from.bot && DENIES.test(line.text) && !asks(line.text.split(/(?<=[.?!,])\s+/).filter((s) => !/(?<![\p{L}])đâu(?![\p{L}])/iu.test(s)).join(' '))) return;
  const tail = th.by.slice(-4);
  const worn = (id: string) => tail.length === 4 && tail.every((x) => x === from.id || x === id);
  // the same reading a person's line gets: whom it is put to, not whom it only talks about
  const put = askedBots(line.text, ctx.seats, from).filter((a) => !worn(a.seat.id));
  const called = put.length ? put.map((a) => a.seat) : named.filter((s) => s.bot && s.alive && !worn(s.id));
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
  const part = put.find((a) => a.seat.id === next!.id)?.part;
  // named in passing and asked nothing: half the time people just let it go by
  if (toMe && !asks(line.text) && !WANTS_ANSWER.test(line.text) && ctx.rng() < 0.5) return;
  queue(t, { at: ctx.now + pause(ctx, 900 + ctx.rng() * 2100), botId: next.id, kind: 'talk', why: { t: 'answer', from: from.name, text: line.text, toMe, ...(part ? { asked: true, ...(part !== line.text.trim() ? { part } : {}) } : {}) } });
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
    // (a table not looked at yet belongs to this match: what was counted on it before its first day stays)
    const kept = newMatch && t.key ? {} : Object.fromEntries(CARRIED.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
    const intents = newMatch ? newTable().intents : { drawn: [], aimed: t.intents?.aimed ?? {}, angles: t.intents?.angles };
    for (const k of Object.keys(t)) delete (t as Partial<TableState>)[k as keyof TableState];
    Object.assign(t, newTable(), kept, { intents, key, day: ctx.day, dayAt: ctx.now, lineAt: ctx.now });
    ctx.seats.filter((s) => s.bot && s.alive).forEach((s, i) => t.jobs.push({ at: ctx.now + i * 120, botId: s.id, kind: 'think' }));
    t.nextTalk = ctx.now + 2500 + ctx.rng() * 2000;
    if (ctx.sealed && !newMatch) t.sealedDay ??= ctx.day;
    // whoever claimed Seer gives last night's result every morning, as a person would
    ctx.seats.filter((s) => s.bot && s.alive && t.claims.some((c) => c.by === s.id && c.role === 'seer'))
      .forEach((s, i) => tableAsk(t, s.id, { t: 'seed', vi: '', claim: 'seer', report: true }, ctx.now + 4000 + i * 2500 + ctx.rng() * 3000));
  }
  if (ctx.phase === 'day_voting' && !t.voting) {
    t.voting = true;
    t.voteAt = ctx.now;
    delete t.answered;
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
      if (s && by.length >= 2 && [...tally.values()].every((x) => x.length <= by.length)) corner(t, ctx, id, by.length);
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
const PULLS = 2;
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
  // ties by chance: an order by id or seat hands every one of them to the same people (an account sorts before every bot)
  const lot = new Map([...score.keys()].map((id) => [id, ctx.rng()]));
  return [...score].sort((a, b) => b[1] - a[1] || lot.get(a[0])! - lot.get(b[0])!).slice(0, 2).map(([id]) => id);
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
  const claimers = t.claims.filter((c) => c.role === 'seer').map((c) => c.by);
  const callers = (on.length ? on : bots.filter((s) => s.id !== targets[0])).filter((s) => {
    const mind = mindOf(ctx.minds, s.id);
    return !sparesSeer(claimers, targets[0], mind.side?.by, mind.suspects.some((x) => x.id === targets[0] && x.level >= 3));
  });
  const caller = weighted(callers, (s) => personaOf(s.name).chat, ctx.rng);
  if (caller) {
    if (!on.length && !t.jobs.some((j) => j.botId === caller.id && j.kind === 'pile')) t.jobs.push({ at: ctx.now, botId: caller.id, kind: 'pile', targets, calls: true });
    queue(t, { at: ctx.now + pause(ctx, 500 + ctx.rng() * 1500), botId: caller.id, kind: 'talk', why: { t: 'rally', at: nameAt(ctx, targets[0]), id: targets[0] } });
    // a call pulls along two who hold neither front runner and are not sure of their own
    const loose = bots.filter((s) => {
      const on = ctx.votes.find((v) => v.voterId === s.id)?.targetId;
      return s.id !== targets[0] && s.id !== caller.id && on && !targets.includes(on) && (mindOf(ctx.minds, s.id).vote?.sure ?? 2) <= 2 && !t.jobs.some((j) => j.botId === s.id && j.kind === 'pile');
    });
    for (let i = 0; i < PULLS && loose.length; i++) {
      const [s] = loose.splice(Math.floor(ctx.rng() * loose.length), 1);
      t.jobs.push({ at: ctx.now + pause(ctx, 1500 + ctx.rng() * 2500), botId: s.id, kind: 'pile', targets: [targets[0]], pulled: true });
    }
  }
  for (const s of bots) {
    if (!t.jobs.some((j) => j.botId === s.id && j.kind === 'pile')) t.jobs.push({ at: ctx.now + pause(ctx, 2000 + ctx.rng() * span * 0.7), botId: s.id, kind: 'pile', targets });
  }
}

// `again` is a Wolf's second look at a packmate: a vote that stayed open for it would say so
const owes = (j: TableJob) => ((j.kind === 'pile' || j.kind === 'claim') && !j.again) || j.kind === 'rethink' || (j.kind === 'talk' && j.why?.t === 'answer' && Boolean(j.why.human));

/** One answer to a person at a time: this one waits for the one under way. */
const queued = (t: TableState, j: TableJob, now: number) =>
  humanAnswer(j) && !j.lead && Object.entries(t.owed).some(([id, k]) => k === 'talk' && talking(t, id, now));

/** A seat asked by name answers before it says anything else: these are the seats with that answer due. */
const answeringFirst = (t: TableState, now: number) => new Set(t.jobs.filter((j) => j.at <= now && humanAnswer(j) && owedTo(j).asked).map((j) => j.botId));
const behind = (j: TableJob, first: Set<string>) => j.kind === 'talk' && !humanAnswer(j) && first.has(j.botId);

/** The jobs whose time has come, each bot holding at most one. */
export function tableDue(t: TableState, now: number): TableJob[] {
  const out: TableJob[] = [];
  t.jobs.sort((a, b) => a.at - b.at);
  const first = answeringFirst(t, now);
  t.jobs = t.jobs.filter((j) => {
    if (j.at > now || waits(t, j, now)) return true;
    if (behind(j, first)) return true;
    // one answer to a person at a time: what they type meanwhile joins the next one
    if (queued(t, j, now) && !out.some(humanAnswer)) return true;
    hold(t, j, now);
    if (humanAnswer(j) && owedTo(j).pid) (t.talkingTo ??= {})[owedTo(j).pid!] = { by: j.botId };
    if (owes(j)) t.owed[j.botId] = j.kind === 'talk' || j.kind === 'claim' ? 'talk' : 'rethink';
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
  if (!kind || writes(kind)) delete t.busy[botId];
  if (!kind || !writes(kind)) delete t.weighing?.[botId];
  if (!t.busy[botId] && !t.weighing?.[botId]) delete t.owed[botId];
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
  if (speaks && !Object.keys({ ...t.busy, ...t.weighing, ...t.musing }).some((id) => busy(t, id, now))) at = Math.min(at, t.lineAt + SILENCE_MS + 1);
  // real work is woken for when it is due, however soon
  let due = Infinity;
  const first = answeringFirst(t, now);
  for (const j of t.jobs) {
    if (waits(t, j, now) || queued(t, j, now) || behind(j, first)) at = Math.min(at, now + 1000);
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
  t.acts = [...t.acts, what].slice(-VIEW_MAX.acts);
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
    if (parts.length) out.push(oneLine(`${vi ? 'Ngày' : 'Day'} ${d}: ${parts.join('; ')}.`, VIEW_MAX.history));
  }
  return out;
}
