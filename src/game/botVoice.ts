// How a bot's line may read: everyday, not a form letter, not an echo. Plus the lines used when the AI is off or late.
import { ROLES } from './roles.ts';
import { misremembers, type Recall } from './botRecall.ts';
import { escapeRe } from './escapeRe.ts';
import { askedSeats, ASKS_THEM } from './botAsked.ts';
import { parseClaim, saysItChecked } from './claims.ts';
import { PADDING, PERSONAS, personaOf, type Persona } from './botPersona.ts';

// ---------- checks on a line the model wrote ----------

/** Form-letter phrases nobody types in a group chat. */
const BOILERPLATE =
  /chưa có (?:đủ )?căn cứ|lập luận|giải thích (?:cho )?(?:cụ thể|rõ ràng)|lý do cụ thể|cũng có lý,? (?:nên|cho nên)|cũng có lý,? mình|tiếc (?:cho|quá)|từ đầu (?:tới|đến) giờ|thuyết phục|quan sát thêm|để mọi người cùng|as an ai|makes a fair point|solid argument|concrete (?:reason|evidence)/i;
/** Saying one is no part of this table: a model that took a call by name for a stranger's chat. */
const NOT_HERE = /(?<!\p{L})(?:t|tui|tao|mình|tớ|em|tên)(?!\p{L})[^.,!?]{0,20}(?<!\p{L})(?:đâu|không|ko|k|chả|chẳng)\s+(?:(?:có|phải)\s+(?:tên\s+)?)?(?:ở\s+)?(?:ở|trong)\s+(?:cái\s+)?(?:nhóm|bàn|danh sách|ván|phòng)(?!\p{L})(?!\s+(?:sói|đó|đấy|cãi|lúc|nghi))|not (?:even )?(?:in|part of) (?:this|the) (?:group|table|list|game)/iu;
const VULGAR = /(?<!\p{L})(đụ|đkm|dkm|đm|đmm|dm|dmm|vcl|vl|vkl|cl|cmm|đcm|dcm|đéo|đếch|địt|lồn|cặc|đĩ|fuck\w*|shit)(?!\p{L})/iu;
/** Said to somebody's face, these are for no bot's mouth: with marks or without, dotted or spaced out. */
const INSULTS = ['ngu như', 'óc chó', 'đồ chó', 'như chó', 'đồ ngu', 'súc vật', 'súc sinh', 'mất dạy', 'khốn nạn', 'vô học', 'mẹ mày', 'má mày', 'bố mày', 'tổ cha', 'chết mẹ', 'câm mồm', 'câm họng', 'idiot', 'moron', 'stupid', 'retard', 'bitch', 'asshole', 'dumbass', 'stfu', 'kys'];
// typed with no marks at all, or with all of them: "vậy đó cho tui" is nobody's "đồ chó"
const asTyped = (word: string, bare: boolean): string =>
  [...word.replace(/ /g, '')].map((c) => (!bare ? c : c === 'đ' || c === 'd' ? '[dđ]' : c.normalize('NFD')[0])).join(' ?');
const INSULT = new RegExp(`(?<![^ ])(?:${INSULTS.flatMap((w) => [asTyped(w, false), asTyped(w, true)]).join('|')})(?![^ ])`, 'iu');
// (whatever stands between letters is one space first: a gap of any length in the pattern itself is costly to build)
export const insults = (line: string): boolean => INSULT.test(line.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' '));

/** Talk about somebody keeping quiet. */
/** Asking others to justify themselves: once a day is plenty. */
const DEMAND = /lý do|giải thích|dựa vào (?:đâu|gì)|căn cứ (?:vào )?(?:đâu|gì)|why (?:did|do) you|explain yourself|what'?s your reason/i;
export const isDemandTalk = (line: string): boolean => DEMAND.test(line) && /\?|đi\b|coi\b|explain|why/i.test(line);
const SILENCE = /\d+ câu|chưa (?:hề )?(?:nói|lên tiếng|phát biểu)|không (?:nói|lên tiếng)|im (?:re|lặng|ru|thin thít)|ít nói|im im|im quá|im thế|im vậy|im v\b|im hoài|hasn'?t said|been quiet|so quiet|staying silent|said nothing/i;
/** "never said a word" about the whole match. */
const NEVER_SPOKE = /chưa (?:hề )?(?:nói|lên tiếng|phát biểu)(?: được)?(?: (?:câu|lời|gì))?|hasn'?t said (?:a word|anything)|said nothing/i;

export const isSilenceTalk = (line: string): boolean => SILENCE.test(line);
/** "t ít nói chứ t dân": a speaker on their own quiet suspects nobody. */
const OWN_SILENCE = /(?<![\p{L}])(?:t|tui|tao|mình|tớ|em)\s+(?:[\p{L}]+\s+)?(?:ít nói|im)(?![\p{L}])/iu;

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// particles: a phrase is the same point with or without them
const PARTICLES = new Set('ờ ừ ủa ơ hả á à v vậy thế ta trời nha nè đó đấy ạ luôn chứ nhỉ hen ha dữ z zậy'.split(' '));
/** A call onto a name, or to close the ballot: many mouths saying it at once is what a table does. */
const CALLS = /(?<![\p{L}])(?:chốt|dồn|vote|treo|bỏ)(?![\p{L}])/iu;

// role and office names are names: "là Tiên Tri" is no phrase of three words
const ROLE_NAMES = new RegExp(`(?<![\\p{L}])(?:${[...Object.values(ROLES).flatMap((r) => [r.name.vi, r.name.en]), 'Thị Trưởng', 'Trưởng Làng', 'mayor', 'sói', 'dân', 'wolf'].map((n) => escapeRe(n.split(' (')[0].toLowerCase())).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}])`, 'giu');

/**
 * Three words of meaning in a row (names aside) that two other people's lines already have. The second to say a thing
 * is answering or agreeing; the third is a parrot.
 */
export function samePhrase(line: string, others: Array<{ who: string; text: string }>, names: string[]): boolean {
  const named = new Set(names.flatMap(words));
  if (CALLS.test(line) && (words(line).some((w) => named.has(w)) || /(?<![\p{L}])(?:chốt|đi|nha|mn)(?![\p{L}])/iu.test(line))) return false;
  const runs = (s: string) => {
    const w = words(s.toLowerCase().replace(ROLE_NAMES, ' ')).filter((x) => !PARTICLES.has(x) && !named.has(x));
    return w.slice(2).map((_, i) => w.slice(i, i + 3).join(' '));
  };
  const theirs = others.map((o) => ({ who: o.who, runs: runs(o.text) }));
  return runs(line).some((r) => new Set(theirs.filter((o) => o.runs.includes(r)).map((o) => o.who)).size > 1);
}

/** Four words in a row already said at the table lately. */
export function echoes(line: string, recent: string[]): boolean {
  const gram = (w: string[]) => w.slice(0, Math.max(0, w.length - 3)).map((_, i) => w.slice(i, i + 4).join(' '));
  const mine = gram(words(line));
  if (!mine.length) {
    const short = words(line).join(' ');
    // a short line is an echo only when it is the very line somebody just sent
    return short.length > 0 && recent.slice(-4).some((r) => words(r).join(' ') === short);
  }
  const said = new Set(recent.flatMap((r) => gram(words(r))));
  if (mine.some((g) => said.has(g))) return true;
  const open = words(line).slice(0, 3).join(' ');
  return recent.slice(-4).some((r) => words(r).slice(0, 3).join(' ') === open);
}

const YES = /^(?:ừ|ừm|ừa|ờ|ờm|uh|um|uhm)(?:\s+(?:thì|mà))?\s*(?:[,.…!]+\s*|\s+)/iu;
/** A line that is nothing but a nod: worth typing only to somebody waiting. */
export const ONLY_YES = /^(?:ừ|ừm|ừa|ờ|ờm|uh|um|uhm|ok|oke|okie|okay)(?:\s+(?:nha|nhé|á|đó|v|vậy|luôn))?[\s.,!…=):(\p{Extended_Pictographic}]*$/iu;
// ends the way a yes-or-no ends, and holds no question word
const YES_NO = /(?<![\p{L}])(?:không|ko|k|hông|chưa|à|hả|chứ|hở)[\s?!.]*$/iu;
const WH = /(?<![\p{L}])(?:sao|gì|ai|nào|đâu|bao giờ)(?![\p{L}])/iu;

/**
 * "ừ, cảm giác thôi" -> "cảm giác thôi": nobody types a nod in front of every line. Kept where it is the answer (a
 * yes-or-no was asked) and where too little would be left to say anything.
 */
export function dropYes(line: string, asked?: string): string {
  if (asked && YES_NO.test(asked) && !WH.test(asked)) return line;
  const rest = line.replace(YES, '');
  return rest === line || words(rest).length < 2 || /^(?:nha|nhé|đúng|á|đó|thôi|ha|hen|nhỉ)(?![\p{L}])/iu.test(rest) ? line : rest;
}

/** Filler, and who is speaking to whom: swapping these is all it takes to get a copied line past a word for word test. */
const BONELESS = new Set('ủa ừ ờ ê ơ á à ạ nha nhé v vậy z dz thế đó đấy hả hở haha hihi hehe lol quá luôn thì mà là cũng còn vẫn đã đang sẽ rồi r nè nữa thôi hoài đúng t tui tôi mình tao tớ em anh chị ông bà ổng bả m mày cậu bạn ae mn mọi người nó con thằng bác cô chú'.split(' '));
const SPELLED: Record<string, string> = { ko: 'không', k: 'không', hok: 'không', hông: 'không', chẳng: 'không', chả: 'không', j: 'gì', dc: 'được', đc: 'được' };

/**
 * Most of the line's pairs of meaning words are in one of those lines: somebody else's said back as one's own, or
 * one's own turned round. Under four such words says too little to tell (a yes, a name and a vote).
 */
export function parroting(line: string, before: string[], names: string[], share = 0.5): boolean {
  const pairs = (w: string[]) => new Set(w.slice(1).map((x, i) => `${w[i]} ${x}`));
  const carried = bones(line, names);
  if (carried.length < 4) return false;
  const mine = [...pairs(carried)];
  // the same question put to another person, or about another one, is another question
  const named = (s: string) => names.filter((n) => hasName(s, n) || hasName(s, n.split(' ').pop()!));
  const asked = /\?\s*$/.test(line) ? named(line) : [];
  return before.some((b) => {
    if (asked.some((n) => !named(b).includes(n))) return false;
    const theirs = pairs(bones(b, names));
    return mine.filter((p) => theirs.has(p)).length >= mine.length * share;
  });
}

/** What a line carries: names, who is speaking to whom and filler out, short forms spelled one way. */
export function bones(line: string, names: string[]): string[] {
  const skip = new Set(names.flatMap((n) => words(n.normalize('NFC'))));
  return words(line.normalize('NFC')).filter((w) => !BONELESS.has(w) && !skip.has(w)).map((w) => SPELLED[w] ?? w);
}

/** One thing under several words. */
const SAME: Array<[RegExp, string]> = [[/(?<![\p{L}])(?:linh cảm|linh cam|cảm giác|cam giac|cảm tính|vibes?)(?![\p{L}])/giu, 'vibe'], [/(?<![\p{L}])(?:nghi ngờ|nghi ngo)(?![\p{L}])/giu, 'nghi']];
/** What a short line can be made of without saying anything of its own: agreeing, hedging, softening. */
const EMPTY = new Set([...BONELESS, ...'ừm uh um ờm ok oke okay okela chuẩn phải vâng dạ yes yeah chắc cho đi cái có hơi thật thiệt hen nghen ha ơi kìa cơ chứ lắm ghê vãi kiểu nhể ấy đấy ván này nay'.split(' ')]);
const ASKING = new Set(['ai', 'gì', 'sao', 'đâu', 'nào']);
/** Saying whom one votes for or suspects. */
const BALLOT = new Set(['vote', 'phiếu', 'bỏ', 'chốt', 'treo', 'bầu', 'để', 'trắng', 'nghi', 'ngờ']);
/** Small talk: "tiếc thật", "nóng thiệt" back is company, not an echo. */
const SMALL_TALK = new Set('tiếc buồn ngủ đói ăn nóng lạnh rối mệt vui sợ rén quê lag mạng hello hi chào bye'.split(' '));
/** Ends on a question word: asking for something. */
const ASKS_FOR = /(?<![\p{L}])(?:ai|sao|gì|nào)(?:\s+(?:vậy|v|z|thế|nữa|á))?[^\p{L}\p{N}]*$/iu;
const bare = (w: string) => w.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const marked = (s: string) => /\p{M}|đ/iu.test(s.normalize('NFD'));
/** Some part of the line asks something. */
const asked = (s: string) => s.includes('?') || s.split(/[,.!…]+/).some((c) => /(?<![\p{L}])(?:không|ko|hả|à|chưa|(?:v|z|vậy) ạ|luôn á)(?![\p{L}])(?:\s+(?:anh|chị|ông|bà)(?:\s+\p{Lu}\p{L}*)?)?\s*[^\p{L}\p{N}]*$/iu.test(c.trim()));
const ABOUT_ME = new Set(['t', 'tao', 'tui', 'tớ', 'tôi', 'mình', 'em']);
const spelled = (s: string, names: Set<string>): string[] =>
  words(SAME.reduce((t, [re, as]) => t.replace(re, as), s.normalize('NFC').replace(/\+1|(?<![\p{L}])(?:(?:chưa|cho) chắc|nói đi|(?:không|ko|hông|hong|chả|k) (?:rõ|biết))(?![\p{L}])/giu, ' ')))
    .filter((w) => !names.has(w) && !/^(?:(?:ha|hi|he|hu|hj)+h?|k{2,})$/.test(w))
    .map((w) => SPELLED[w] ?? w);

/**
 * A short line made of nothing but words somebody else just said: the parrot `parroting` cannot see, having under
 * four words to go on. Agreeing with nothing added, naming somebody, saying whom one votes for, asking what was
 * meant, and answering a question in its own words are all things people do.
 */
export function shortEcho(line: string, theirs: string[], names: string[]): boolean {
  const skip = new Set(names.flatMap((n) => words(n.normalize('NFC'))));
  const mine = spelled(line, skip).filter((w) => !EMPTY.has(w));
  if (!mine.length || mine.length > 3) return false;
  if (mine.every((w) => ASKING.has(w) || w === 'không' || w === 'chưa')) return false;
  if (mine.every((w) => BALLOT.has(w)) && (mine.includes('trắng') || names.some((n) => hasName(line, n) || hasName(line, n.split(' ').pop()!)))) return false;
  if (mine.every((w) => SMALL_TALK.has(w)) || ASKS_FOR.test(line)) return false;
  const me = words(line).some((w) => ABOUT_ME.has(w));
  const asks = asked(line);
  // one word of theirs in a line about oneself is one's own news; "sao vote em", "ông nghi tui hả" ask about oneself
  if (me && (mine.length === 1 || asks || mine.includes('sao'))) return false;
  // one's own case, "t hiền thiệt mà"; and one word asked back is only asking what was meant
  if ((me && /(?<![\p{L}])mà[^\p{L}\p{N}]*$/iu.test(line)) || (asks && mine.length === 1)) return false;
  // "ủa … hả" is surprise, asking for it again
  if (asks && /^\W*(?:ủa|ơ|hả)(?![\p{L}])/iu.test(line)) return false;
  return theirs.some((t) => {
    if (asked(t) && !asks) return false;
    const heard = spelled(t, skip);
    // a line typed with no marks: a word is the word it spells
    const unmarked = !marked(t);
    return mine.every((w) => heard.some((h) => h === w || (unmarked && h === bare(w))));
  });
}

/** Words that move a ballot: everybody moving one says them. */
const VOTE_TALK = /(?<![\p{L}])(?:(?:rút|bỏ|giữ|chuyển|đổi|dồn)\s+)?(?:phiếu|vote)(?:\s+(?:khỏi|cho|qua|sang))?(?![\p{L}])|(?<![\p{L}])(?:giờ\s+)?(?:t|tui|tao|mình|em|tớ)\s+(?:vote|chốt|chỉ|bỏ)(?![\p{L}])|(?<![\p{L}])(?:để|bỏ) trắng(?![\p{L}])/giu;

/**
 * For a line that answers somebody: going back over a point takes its words, so only half the line or more in
 * somebody else's runs of four is a copy. Names and the words of moving a ballot do not count.
 */
export function parrots(line: string, recent: string[], names: string[]): boolean {
  const skip = new Set(names.flatMap((n) => words(n)));
  const bare = (s: string) => words(s.normalize('NFC').replace(VOTE_TALK, ' ').replace(CONCEDE, ' ')).filter((w) => !skip.has(w));
  const mine = bare(line);
  const theirs = recent.map(bare);
  // the very same thing is a copy however short
  if (mine.length && theirs.slice(-4).some((t) => t.join(' ') === mine.join(' '))) return true;
  if (mine.length < 4) return false;
  const said = new Set(theirs.flatMap((t) => t.slice(0, Math.max(0, t.length - 3)).map((_, i) => t.slice(i, i + 4).join(' '))));
  const covered = new Set<number>();
  for (let i = 0; i + 4 <= mine.length; i++) if (said.has(mine.slice(i, i + 4).join(' '))) for (let k = i; k < i + 4; k++) covered.add(k);
  return covered.size * 2 >= mine.length;
}
const echoed = (line: string, r: LineRules): boolean => (r.answering ? parrots(line, r.recent, r.answering) : echoes(line, r.recent));

export interface LineRules {
  /** The people at the table, and whether the line answers one: neither is called quiet. */
  people?: string[];
  toPerson?: boolean;
  /** The line was asked for to mention somebody who died last night: calling out to them is the point. */
  mourning?: boolean;
  /** Everything the people at the table have typed, in order. */
  theirs?: string[];
  /** This line answers somebody (or explains a ballot): everybody's names, and the echo rule is the easy one. */
  answering?: string[];
  /** The last table lines, anybody's. */
  recent: string[];
  /** The speaker's own name: nobody talks about themself by name. */
  self: string;
  /** How this speaker calls itself: no other first person in its lines. */
  xung?: string;
  /** Names of those who have said something this match: "chưa nói gì" may not be said of them. */
  spoke: string[];
  /** Everybody's names, when two of them are an Anh: then "ông Anh" points at nobody. */
  anhs?: string[];
  /** The people already asked whom they suspect today; `toOne` when this line answers one of them. */
  noAsk?: { names: string[]; toOne: boolean };
  /** People the table has put enough questions to today: no more by name. */
  noPush?: string[];
  /** First-impression words the table has already heard this match. */
  looks?: string[];
  /** No remark about silence now: the day has barely started, or one was already made today. */
  noSilence?: boolean;
  /** Somebody has already asked for reasons today, and nobody asked this speaker why. */
  noDemand?: boolean;
  /** Lines this speaker may not say word for word again: its own, and the samples of its voice. */
  own?: string[];
  /** The speaker's own lines so far: a reason is not given a third time. */
  said?: string[];
  /** What really happened, to hold a line's account of it against. */
  truth?: {
    names: string[]; self: string; voted: Array<[string, string]>; claimed: string[]; dead?: string[]; mine?: string; seer?: boolean; now?: Array<[string, string]>;
    /** A speaker that has claimed Seer: the only check results it may tell, by name. */
    book?: Array<{ name: string; wolf: boolean }>;
    /** Day 1: there is no earlier ballot to speak of. */
    first?: boolean;
    /** Who has gone at whom, and stood up for whom, out loud. */
    against?: Array<[string, string]>; backed?: Array<[string, string]>; moved?: string[];
    /** Whom "ông", "bà" may mean: the last three others to speak. */
    to?: string[];
    /** This line was handed a memory of an earlier match. */
    past?: boolean;
    /** The dated public record. */
    recall?: Recall;
  };
  /** The Tanner never asks to be hanged. */
  noBegging?: boolean;
}

/** Asking a person whom they suspect or will vote: once a day is a question, four times is a machine. */
export const ASK_WHOM = /(?:nghi|nghĩ|ngờ|vote|chọn|thấy)\s+(?:ai|đứa nào|con nào|thằng nào|người nào)(?![\p{L}])|(?<![\p{L}])ai (?:đáng|khả) nghi|who (?:do|would|will|are) you (?:suspect|think|vote|voting)/iu;
const AROUND_A_NAME = new Set(['á', 'à', 'ơ', 'ủa', 'ừ', 'ờ', 'nha', 'nè', 'đó', 'đấy', 'hả', 'hở', 'thôi', 'ông', 'bà', 'em', 'anh', 'chị', 'oh', 'um']);
/** Asked something other than who, a name on its own ("Bảo á") answers nothing. */
export function bareName(line: string, asked: string, names: string[]): boolean {
  if (/(?<![\p{L}])(?:ai|who)(?![\p{L}])/iu.test(asked)) return false;
  const named = new Set(names.flatMap((n) => words(n)));
  const said = words(line);
  return said.some((w) => named.has(w)) && said.every((w) => named.has(w) || AROUND_A_NAME.has(w));
}
export type LineFault = 'boilerplate' | 'vulgar' | 'echo' | 'self' | 'silence' | 'demand' | 'repeat' | 'false' | 'begging' | 'who' | 'dead';

const BEGGING = /(?:treo|vote|soi)\s+(?:t|tui|tôi|mình|tao|em)(?![\p{L}\p{N}])|(?:t|tui|mình|tao|em)\s+(?:cũng |thật sự )?đáng nghi|(?:vote|hang|lynch) me\b|i(?:'| a)m (?:so )?sus/iu;
const ME = '(?:t|tui|tôi|mình|tao|em|me)';

const MINE = '(?:t|tui|tôi|mình|tao|tớ|em|i)';
const EARLIER_DAY = /(?<![\p{L}])(?:hôm (?:qua|trước|bữa|nọ)|bữa (?:qua|trước)|ngày \d+|đêm \d+|(?:lúc|hồi|hôm|khi) (?:đó|ấy)|yesterday|last (?:day|round)|day \d+)(?![\p{L}])/u;
const esc = (s: string) => escapeRe(s.toLowerCase());
/** Every way a player is typed, longest first, and whom each means. */
function namesAs(names: string[]): { who: Map<string, string>; any: string } {
  const who = new Map<string, string>();
  for (const [full, s] of shortNames(names)) for (const n of [full, s]) who.set(n.toLowerCase(), full);
  return { who, any: [...who.keys()].sort((a, b) => b.length - a.length).map(esc).join('|') };
}

/**
 * A line that says something else about the speaker's own ballot than the board does: not voted while holding one,
 * voted while holding none, or somebody else than the one it is on. `held`: the name it is on, null for a blank
 * ballot, undefined when none is in.
 */
export function ballotLie(line: string, held: string | null | undefined, names: string[], voting: boolean): boolean {
  const { who, any } = namesAs(names);
  // a sentence about an earlier day speaks of that day's ballot
  const low = line.normalize('NFC').toLowerCase().split(/[.!?…]+/u).filter((x) => !EARLIER_DAY.test(x)).join('. ');
  const soft = '(?:\\s+(?:ai|gì|đâu|hôm nay|hết|cả|mà|nha|nghen|á|à|nhé|hen|luôn|yet|anyone|today))*(?:(?<=ai|đâu|nha|á)\\s+(?:ông|bà|bạn|m|mày|mn' + (any ? `|${any}` : '') + '))?';
  const lead = `^\\s*(?:(?:ừ|ờ|à|ơ|ủa|dạ|thì|mà|chứ|còn|vote thì|nói thật|thật ra|nah|well|um)\\s+)*(?:${MINE}\\s+)?(?:(?:vẫn|cũng|thì|còn|đã|have)\\s+)?`;
  const not = new RegExp(`${lead}(chưa|chả|chẳng|không|k|ko|hông|hong|khỏi|haven'?t|have not|not)\\s+(?:có\\s+)?(?:vote|voted|voting|bầu|bỏ phiếu)${soft}\\s*$`, 'u');
  for (const clause of low.split(/[,.;!?…]+/u)) {
    const m = not.exec(clause);
    if (!m) continue;
    // \"not yet\" is true with no ballot in; \"not going to\" is true only of a blank one, and only while ballots are open
    if (/^(?:chưa|haven|have not)/.test(m[1])) {
      if (held !== undefined) return true;
    } else if (voting && held !== null) return true;
  }
  if (!any) return false;
  const said = new RegExp(`(?<![\\p{L}])${MINE}\\s+((?:(?:thì|đang|đã|mới|vừa|vẫn|cũng|chốt|giờ)\\s+)*)(?:vote|voted|voting|bầu|bỏ phiếu cho)(?:\\s+(?:for|cho))?\\s+(?:(?:ông|bà|anh|chị|bạn|b|thằng|con)\\s+)?(${any})(?![\\p{L}\\p{N}])([^,.;!?]*)`, 'gu');
  for (const m of low.matchAll(said)) {
    if (/(?<![\p{L}])(?:không|k|ko|chưa|đừng|nếu|lỡ|sẽ|định|tính|chắc|if|will)(?![\p{L}])/u.test(low.slice(0, m.index).split(/[,.;!?]/).pop()!)) continue;
    if (/^\s*(?:đi|coi|thử|không|ko|hả|à)(?![\p{L}])/u.test(m[3])) continue;
    const done = /(?<![\p{L}])(?:rồi|already)(?![\p{L}])/u.test(m[3]) || /đã|mới|vừa|đang/u.test(m[1]);
    // "t vote Khôi nha" before ballots open says what is about to happen; with them open and none in it is not so
    if (held === undefined ? done || voting : held !== who.get(m[2])) return true;
  }
  return false;
}

/** \"hôm qua t có vote Vy đâu\" from somebody the table saw vote Vy. */
export function deniesBallot(line: string, self: string, voted: Array<[string, string]>, names: string[]): boolean {
  const { who, any } = namesAs(names);
  if (!any) return false;
  const low = line.normalize('NFC').toLowerCase();
  const re = new RegExp(`(?<![\\p{L}])(?:${MINE}\\s+)?(?:(?:hôm|bữa) (?:qua|trước|bữa|nọ)\\s+|ngày \\d+\\s+)?(có|hề|đâu có|đâu hề|không hề|không|k|ko|hông|chưa hề|chưa từng|chưa bao giờ|chưa|chả|chẳng)\\s+(?:vote|bầu|treo|bỏ phiếu cho)\\s+(?:(?:ông|bà|anh|chị|bạn|b|thằng|con)\\s+)?(${any})(?![\\p{L}\\p{N}])([^,.;!?]*)`, 'gu');
  for (const m of low.matchAll(re)) {
    const tail = /(?<![\p{L}])đâu(?![\p{L}])/u.test(m[3]);
    // \"không vote Vy nữa\" pulls a ballot; \"ai có vote Vy đâu\", \"ông có vote Vy đâu\" speak of somebody else
    if (/(?<![\p{L}])nữa(?![\p{L}])/u.test(m[3]) || /(?<![\p{L}])(?:ai|ông|bà|bạn|m|mày|nó|ổng|bả)\s+$/u.test(low.slice(0, m.index))) continue;
    const no = !/^(?:có|hề)$/.test(m[1]) || tail;
    const past = EARLIER_DAY.test(low) || (/^(?:có|hề|đâu có|đâu hề)$/.test(m[1]) && tail);
    if (no && past && voted.some(([a, b]) => a === self && b === who.get(m[2]))) return true;
  }
  return false;
}

/** A line from a claimed Seer telling a result that is not in its book. */
export function offBook(line: string, self: string, seats: Array<{ id: string; name?: string }>, book: Array<{ id: string; wolf: boolean }>): boolean {
  const read = parseClaim(line, self, seats, 'seer');
  const has = (id: string, wolf: boolean) => book.some((b) => b.id === id && b.wolf === wolf);
  return read.wolves.some((id) => !has(id, true)) || read.goods.some((id) => !has(id, false));
}

/**
 * A line saying somebody voted somebody who never did, or that somebody claimed Seer who never claimed: one bot would
 * take it from another as fact and vote on it.
 */
export function falseAccount(line: string, truth: NonNullable<LineRules['truth']>): boolean {
  const short = shortNames(truth.names);
  const esc = (s: string) => escapeRe(s.toLowerCase());
  const who = new Map<string, string>();
  for (const [full, s] of short) for (const n of [full, s]) who.set(n.toLowerCase(), full);
  const any = [...who.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
  if (!any) return false;
  const low = line.toLowerCase();
  if (truth.recall && misremembers(line, truth.recall)) return true;
  if (truth.first && /(?:vote|treo)[^.?!]{0,20}(?:hôm|bữa) qua|(?:hôm|bữa) qua[^.?!]{0,20}(?:vote|treo)/u.test(low)) return true;
  // a bot that never looked at anybody does not turn into a Seer because a model said so
  const listed = truth.names.map((name) => ({ id: name, name }));
  if (truth.seer === false && (saysItChecked(line, truth.self, listed) || parseClaim(line, truth.self, listed).role === 'seer')) return true;
  if (truth.book && offBook(line, truth.self, listed, truth.book.map((b) => ({ id: b.name, wolf: b.wolf })))) return true;
  // and nobody calls a pile-on they are not part of
  if (truth.mine) {
    // (\"ông Kiệt đòi chốt Cyan\" is Kiệt's call: a seat named or addressed before the verb in that clause)
    const another = new RegExp(`(?<![\\p{L}])(?:(?:${any})(?![\\p{L}\\p{N}])|(?:ông|bà|anh|chị|bạn|mày|m) (?:ấy |đó )?(?:đòi|bảo|cứ|hô|kêu|rủ|giục|muốn|toàn|hùa))`, 'u');
    for (const call of low.matchAll(new RegExp(`(?:dồn|chốt)\\s+(?:(?:hết|vô|vào)\\s+)*(${any})(?![\\p{L}\\p{N}])`, 'gu'))) {
      if (who.get(call[1]) !== truth.mine && !another.test(low.slice(0, call.index).split(/[,.;!?…]/u).pop()!)) return true;
    }
  }
  // still on somebody: no "bỏ Linh" and no "chưa nghĩ ra ai"
  if (truth.mine) {
    const names = [truth.mine, short.get(truth.mine) ?? truth.mine].map(esc).join('|');
    const off = new RegExp(`(?<![\\p{L}])(?:bỏ|tha|rút) (?:(?:ông|bà|anh|chị|bạn) )?(?:${names})(?![\\p{L}\\p{N}])`, 'u').exec(low);
    if (off && !/(?<![\p{L}])(?:không|k|ko|chưa|chẳng|chả|đâu|sao)\s+(?:\p{L}+\s+)?$/u.test(low.slice(0, off.index))) return true;
    if (/(?<![\p{L}])(?:chưa|k|ko|không) (?:nghĩ ra|biết (?:vote|bầu|chọn|treo)) ai(?![\p{L}])/u.test(low)) return true;
  }
  // "Khôi chết đêm nên tui tin" while Khôi sits there; and a claimer's death that never happened
  const gone = new Set((truth.dead ?? []).map((d) => d.toLowerCase()));
  const alive = [...who.keys()].filter((n) => !gone.has(who.get(n)!.toLowerCase())).sort((a, b) => b.length - a.length).map(esc).join('|');
  const died = '(?:đã )?(?:bị cắn(?: chết)?|chết|tử trận)(?:\\s+(?:ngay\\s+)?(?:đêm(?!\\s+(?:nay|nào))|hôm|rồi))';
  const guess = /(?<![\p{L}])(?:nếu|lỡ|chắc|sợ|sẽ|đừng|không|chưa|k|ko)(?![\p{L}])/u;
  const said = alive ? new RegExp(`(?<![\\p{L}])(?:${alive})\\s+${died}`, 'u').exec(low) : null;
  if (said && !guess.test(low.slice(Math.max(0, said.index - 12), said.index))) return true;
  const after = /khai[^.?!]{0,30}chết (?:ngay )?đêm(?! (?:nay|nào))/u.exec(low);
  if (after && !guess.test(low.slice(0, after.index + after[0].length)) && !(truth.claimed ?? []).some((c) => gone.has(c.toLowerCase()))) return true;
  // nobody piles onto, or pleads for, somebody already dead
  for (const d of truth.dead ?? []) {
    const names = [d, short.get(d) ?? d].map((n) => esc(n)).join('|');
    if (new RegExp(`(?:dồn|chốt|đừng (?:dồn|treo|vote))\\s+(?:(?:hết|vô|vào)\\s+)*(?:${names})(?![\\p{L}\\p{N}])`, 'u').test(low)) return true;
  }
  // "sao dồn em v" with nobody on them
  const piled = new RegExp(`(?<![\\p{L}])(?:dồn|dí) (?:(?:vào|hết|cho) )?${ME}(?![\\p{L}\\p{N}])`, 'u').exec(low);
  if (piled && !/(?<![\p{L}])(?:không|k|ko|chẳng|chả|ai)\s+(?:\p{L}+\s+)?$/u.test(low.slice(0, piled.index)) && ![...truth.voted, ...(truth.against ?? [])].some(([, b]) => b === truth.self)) return true;
  // "em theo chị Ngân" while Ngân's ballot is somewhere else (mid-vote only: before it "theo" is an opinion)
  if (truth.mine !== undefined && truth.now) {
    const after = new RegExp(`(?<![\\p{L}])theo (?:(?:ý|phe|phiếu) )?(?:(?:chị|anh|ông|bà|bạn|thằng|nhỏ|con) )?(${any})(?![\\p{L}\\p{N}])(?!\\s+(?:thì|nói|kể|bảo))`, 'u').exec(low);
    const them = after && who.get(after[1]);
    const on = (a: string) => truth.now!.find(([x]) => x === a)?.[1] ?? '';
    if (after && them && them !== truth.self && !/(?<![\p{L}])(?:không|k|ko|chẳng|chả|đâu)\s+(?:\p{L}+\s+)?$/u.test(low.slice(0, after.index)) && on(them) !== on(truth.self)) return true;
  }
  return deniesBallot(line, truth.self, truth.voted, truth.names) || accountFaults(low, truth, who, any) || falseSeerClaim(low, truth, who, any);
}

/** Words between who did it and what they did: none of them is a "not". */
const ADV = '(?:(?:thì|đang|vẫn|chốt|đã|mới|vừa|cũng|cứ|lại|từng|cố|hùa|nãy|hoài|toàn|giờ|sao|theo|hôm (?:qua|nay))\\s+)*';

/**
 * "Khôi vote t", "ông cứ dí My", "My bênh Phước", "Huy với Nam vote theo tớ": held against what is on record. "ông"
 * is whoever is being answered. A line that says not, asks whether, or tells somebody to, states nothing.
 */
const EARLIER_TODAY = /(?<![\p{L}])(?:hôm (?:qua|trước|bữa)|bữa (?:qua|trước)|nãy|hồi|lúc đầu|ban đầu|trước đó|yesterday|earlier|before|at first|last (?:day|round))(?![\p{L}])/u;

function accountFaults(low: string, truth: NonNullable<LineRules['truth']>, who: Map<string, string>, any: string): boolean {
  if (/^\s*có\s[^?]*\?/.test(low)) return false;
  const subject = `(?:${any}|ông|bà|bạn|cậu|mày|m|t|tui|tôi|mình|tao|tớ)`;
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])(${subject}(?:\\s*(?:với|và|,)\\s*(?:${any}))*)\\s+${ADV}(vote|bỏ phiếu cho|dí|nghi|cà|dồn|đẩy|vu|gài|bênh|binh|đổi phiếu|quay xe)(?![\\p{L}])(?:\\s+(?:(?:treo|vào|vô|hết|theo)\\s+)*(${any}|${ME}|tớ)(?![\\p{L}\\p{N}]))?(\\s+(?:đi|coi|thử)(?![\\p{L}]))?`,
    'gu'
  );
  for (const m of low.matchAll(re)) {
    const [all, subjects, verb, object, order] = m;
    // "đừng để ông dí", "ai bảo Huy vote": not a statement of fact. "hai ông" is nobody in particular.
    // "ông vote Kiệt hả" asks; "ông vote tui rồi giờ… hả" has already stated it
    // "ông cà Linh với Thảo đâu có nhiều" says the opposite
    if (/^(?:\s*(?:với|và)\s+\p{L}+)?(?:\s*(?:đó|đấy|á|vậy|v))*\s*(?:hả|à|không|ko|k|chưa|đâu)(?![\p{L}])/u.test(low.slice(m.index! + all.length))) continue;
    if (order || /(?:đừng|khoan|nếu|lỡ|ai bảo|chờ|để)\s+\S*\s*$|(?:hai|ba|mấy|các|tụi|bọn)\s*$/.test(low.slice(Math.max(0, m.index! - 16), m.index))) continue;
    // "Anh ơi, sao ông…": the one called by name in this line, else whoever is being answered
    const called = [...low.slice(0, m.index + m[0].length).matchAll(new RegExp(`(?<![\\p{L}])(${any})\\s*(?=,|ơi|(?:m|mày|ông|bà|bạn)(?![\\p{L}]))`, 'gu'))].pop()?.[1];
    // without a name, any of the last few speakers may be meant
    const you = called ? [who.get(called)!] : (truth.to ?? []);
    const moved = verb === 'đổi phiếu' || verb === 'quay xe';
    if (!moved && !object) continue;
    const target = object ? (who.get(object) ?? truth.self) : '';
    for (const word of subjects.split(/\s*(?:với|và|,)\s*|\s+(?=$)/)) {
      const mine = /^(?:t|tui|tôi|mình|tao|tớ)$/.test(word);
      const by = who.get(word) ?? (mine ? truth.self : you);
      // what a bot itself thinks right now is its own business; what it says it voted is not, once ballots are open
      // (`mine` is undefined while no ballot is open: "tớ vote Kiệt nha" then says what it is about to do)
      if (!(by?.length) || (mine && !(verb === 'vote' && truth.mine !== undefined))) continue;
      if (mine && !truth.mine && /(?<![\p{L}])(?:nếu|lỡ|hay là|if)(?![\p{L}])/u.test(low.slice(0, m.index).split(/[,.;!?]/).pop()!)) continue;
      // what it says of its ballot now is where the ballot is; only a line about earlier may name an older one
      if (mine && !EARLIER_TODAY.test(low)) {
        if (target !== truth.mine) return true;
        continue;
      }
      const did = (x: string) => {
        const has = (list?: Array<[string, string]>) => list?.some(([a, b]) => a === x && b === target) ?? false;
        // a record that was not handed over cannot be held against anybody
        if (verb === 'vote' || verb === 'bỏ phiếu cho') return has(truth.voted);
        const list = verb === 'bênh' || verb === 'binh' ? truth.backed : truth.against;
        return moved ? (truth.moved?.includes(x) ?? true) : !list || has(list) || (list === truth.against && has(truth.voted));
      };
      if (![by].flat().some(did)) return true;
    }
  }
  return false;
}

function falseSeerClaim(low: string, truth: NonNullable<LineRules['truth']>, who: Map<string, string>, any: string): boolean {
  const claim = new RegExp(`(?<![\\p{L}\\p{N}])(${any})\\s+(?:(?:đã|mới|vừa|cũng|lại)\\s+)*(?:nhận|khai)\\s+(?:là\\s+)?tiên tri`, 'u').exec(low);
  return Boolean(claim && !truth.claimed.includes(who.get(claim[1])!));
}

/** Words that carry no reason of their own. */
const FILLER = new Set('t tui tao mình em anh tớ m mày ông bà bạn cậu nó là mà thì đi nha á z v vậy đó đấy quá ghê thế chứ rồi nè ơi ạ nhé i you it the a is to'.split(' '));

const BACK = new Set('ủa ơ hả hử à hỏi ai sao gì v vậy thế lại nữa'.split(' '));
/** What is left of a cut answer that only hands the question back. */
export const asksBack = (rest: string, question: string): boolean => {
  const asked = new Set(words(question));
  return words(rest).filter((w) => !asked.has(w) && !FILLER.has(w) && !BACK.has(w)).length < 3;
};

/** A phrase this speaker has already used in two lines: the same reason a third time. */
export function wornOut(line: string, said: string[]): boolean {
  // one jab of four words is enough to say twice: "cười kiểu khó hiểu" again two minutes later
  const run = words(line);
  const before = said.map((s) => ` ${words(s).join(' ')} `);
  if (run.some((_, i) => i + 4 <= run.length && run.slice(i, i + 4).filter((w) => !FILLER.has(w)).length >= 3 && before.some((p) => p.includes(` ${run.slice(i, i + 4).join(' ')} `)))) return true;
  const grams = (s: string) => {
    const w = words(s);
    return w.slice(1).map((x, i) => [w[i], x]).filter(([a, b]) => !FILLER.has(a) || !FILLER.has(b)).map((g) => g.join(' '));
  };
  const past = said.map((s) => new Set(grams(s)));
  const mine = grams(line);
  // one common pair ("đêm qua") is not a reason; two are
  return mine.length > 0 && mine.filter((g) => past.filter((p) => p.has(g)).length >= 2).length >= Math.min(2, mine.length);
}

/** Verbal habits: one person may use one in a third of their lines at most, and not right after somebody else did. */
const TICS: RegExp[] = [/=+\)+/u, ...['hoài', 'h+m+', 'ờ', 'ghê', 'luôn', ...PADDING.filter((w) => w !== '=))')].map(
  // the longer first: "ghê ta" before "ghê", "v trời" before "trời"
  (w) => ({ w, re: w.replace(/[()]/g, '\\$&').replace(/ /g, '\\s+') })
).sort((a, b) => Number(b.w.includes(' ')) - Number(a.w.includes(' '))).map(({ re }) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])`, 'iu'))];

export function trimTics(line: string, own: string[], last: string): string {
  let s = line;
  for (const tic of TICS) {
    const used = own.filter((l) => tic.test(l)).length;
    if (!tic.test(s) || !(tic.test(last) || tic.test(own[own.length - 1] ?? '') || used >= Math.max(1, Math.floor((own.length + 1) / 3)))) continue;
    const cut = s.replace(tic, ' ').replace(/\s+([,.!?…])/g, '$1').replace(/^[\s,.…]+|[\s,]+$/g, '').replace(/([,.…])(?:\s*[,.…])+/g, '$1').replace(/\s+/g, ' ');
    // a line that was only the habit stays as it is
    if (words(cut).length) s = cut;
  }
  return s;
}

/**
 * Catchphrases that add nothing to a sentence, so a worn one can be taken out of the line itself. The others a
 * character types ("nghi ghê", "chưa chắc", "diễn") say something: they only leave its description.
 */
const EMPTY_PHRASES = new Set(['k đổi', 'vẫn thế', 't nhớ đấy', 'chốt lẹ', 'chốt luôn', 'thích thì vote', 'thôi làm lẹ', 'giờ vầy', 'tính ra', 'rõ mà', 'tin t đi', 'still same', 'not changing', 'noted', 'i remember that', 'wrap it up already', 'ok listen', 'by my count', 'trust me', 'obviously']);
// words that alone say nothing: who is talking, and how
const HOLLOW = new Set('t tui tao tôi tớ mình em anh chị ông bà m mày bạn mn nó đâu rồi nha á à ạ v vậy thôi mà nè đó đấy nhé hả ơi đi luôn hoài ừ ok k i u you it the a me my so'.split(' '));
const PARTICLE = '(?:nha|á|à|ạ|nè|đâu|đó|đấy|mà|v|vậy|thôi|nhé|luôn|rồi|hihi|haha|tho|=\\)+)';
/** Phrases that only lead into a sentence: they may also go from the front of one that carries on. */
const OPENERS = new Set(['tính ra', 'giờ vầy', 'rõ mà', 'ok listen', 'by my count', 'trust me', 'obviously']);
/** After one of these the phrase is the verb of the sentence: "ông chối t cũng k đổi". */
const NEEDS_IT = /(?<![\p{L}])(?:cũng|sẽ|thì|là|cứ|hay|chưa|đang|i'?m|am)\s*$/iu;

/**
 * A worn catchphrase leaves a line only where nothing leans on it: at the end of a clause with its particles, or making
 * up the clause (which then goes, when nothing is left but who is talking). Otherwise it stays.
 */
export function dropHabits(line: string, worn: string[]): string {
  let cut = false;
  const clauses = line.split(/(?<=[,.?!…;])(?=\s)/);
  const out: string[] = [];
  clauses.forEach((whole, i) => {
    let clause = whole;
    for (const h of worn.filter((x) => EMPTY_PHRASES.has(x))) {
      const p = `(?<![\\p{L}\\p{N}])${h.replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}])(?:\\s+${PARTICLE}(?![\\p{L}\\p{N}]))*`;
      const found = new RegExp(p, 'iu').exec(clause);
      if (!found) continue;
      const before = clause.slice(0, found.index);
      const after = clause.slice(found.index + found[0].length);
      const atEnd = /^[\s,.?!…;]*$/.test(after) && !NEEDS_IT.test(before);
      if (!atEnd && !(OPENERS.has(h) && !before.trim())) continue;
      const rest = before + after.replace(/^\s+(?=\S)/, before.trim() ? ' ' : '');
      const left = words(rest).filter((w) => !HOLLOW.has(w));
      // "chốt lẹ Vy đi", "still same, Jamie": only a name would be left, and it would say nothing
      if (left.length < 2 && /\p{Lu}\p{L}/u.test(rest)) continue;
      if (!left.length && /^\s*\p{Lu}\p{L}+[.?!]*$/u.test(clauses[i + 1] ?? '')) continue;
      cut = true;
      if (left.length) clause = rest.replace(/\s+([,.?!…;]|$)/g, '$1');
      else {
        // the clause goes; where it closed a sentence, the one before closes it now
        const end = /[.?!…]+\s*$/.exec(clause)?.[0].trim();
        if (end && out.length) out[out.length - 1] = out[out.length - 1].replace(/[,;]$/, end);
        clause = '';
      }
    }
    if (clause) out.push(clause);
  });
  const kept = out.join('').replace(/\s{2,}/g, ' ').replace(/^[\s,.;…]+|[\s,;]+$/g, '');
  // a line that was only the habit stays as it is
  return cut && words(kept).some((w) => !HOLLOW.has(w)) ? kept : line;
}

const hasName = (line: string, name: string): boolean => {
  const n = escapeRe(name.toLowerCase());
  return n.length > 0 && new RegExp(`(?<![\\p{L}\\p{N}])${n}(?![\\p{L}\\p{N}])`, 'u').test(line.toLowerCase());
};

const PAST = /(?:ván|lần) (?:trước|bữa|hôm|hổm|rồi)|bữa (?:hổm|trước)|hôm bữa|last (?:game|match)/iu;
const WAIT_SEER = /(?:chờ|đợi) (?:cho )?tiên tri|tiên tri (?:đâu|có gì thì)|seer, speak up|wait for the seer/iu;

/** How somebody may call themself. \"mình\", \"em\", \"anh\" also mean other people, so they prove nothing. */
const SELF = ['t', 'tao', 'tui', 'tớ', 'tôi'];
const says = (line: string, word: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}'])${word}(?![\\p{L}\\p{N}'])`, 'iu').test(line);

const QUOTE_OR_SELF = /"[^"]*"|«[^»]*»|“[^”]*”|(?<![\p{L}\p{N}'])(tao|tui|tớ|tôi|t)(?![\p{L}\p{N}'])/giu;
/** Every first person outside quotes said the speaker's own way. */
export const toSelf = (text: string, xung: string): string =>
  text.normalize('NFC').replace(QUOTE_OR_SELF, (m, self: string | undefined) => (!self ? m : self[0] === self[0].toUpperCase() ? xung[0].toUpperCase() + xung.slice(1) : xung));
/** A slipped "t" is put right rather than thrown away; next to the speaker's own word it may mean the listener, so it stays. */
export const ownSelf = (line: string, xung: string): string => (wrongSelf(line, xung) && !says(line, xung) ? toSelf(line, xung) : line);

/**
 * Words borrowed off the one being talked to: "ông nghi ông" is "t nghi ông", and "em" for oneself from somebody who
 * never says it ("em vote Bảo mà") is their own "t".
 */
export function ownPronouns(line: string, me: { xung: string; goi: string }, names: string[]): string {
  const as = (was: string, word: string) => (was[0] === was[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word);
  const somebody = names.map((n) => escapeRe(n.split(' ').pop()!)).join('|') || '(?!)';
  // ("bà vote bà Trâm" is about another woman)
  const twice = new RegExp(`(?<![\\p{L}])(ông|bà|bạn|m|mày|anh|chị)( (?:nghi|vote|treo|dí|bênh|tin) )\\1(?![\\p{L}])(?! (?:${somebody})(?![\\p{L}]))`, 'giu');
  let s = line.normalize('NFC').replace(twice, (_, was: string, verb: string) => `${as(was, me.xung)}${verb}${was.toLowerCase()}`);
  // "em" may be anybody for a speaker who uses it at all
  if (me.xung === 'em' || me.goi === 'em') return s;
  const em = `(?<![\\p{L}])(?<!anh )em(?![\\p{L}])(?! (?:${somebody})(?![\\p{L}]))`;
  // doing something ("em vote", "mà em đâu"), or having it done ("nghi em")
  s = s.replace(new RegExp(`(?<=(?:^|[,.!?…] ?|(?<![\\p{L}])(?:thế|còn|ủa|mà|tại|thì) ))${em}(?= (?:vote|nghi|đâu|có|không|k|ko|cũng|vẫn|chỉ|thấy|tin|bênh|chưa|đang|hỏi)(?![\\p{L}]))`, 'giu'), (was) => as(was, me.xung));
  // (not after the speaker's own word: in "mình nghi em" the "em" is whoever is being spoken to)
  return s.replace(new RegExp(`(?<=(?<![\\p{L}])(?:nghi|vote|hỏi|treo|bênh|tin|tha|dí|dồn) )(?<!(?<![\\p{L}])${escapeRe(me.xung)} \\p{L}+ )${em}`, 'giu'), (was) => as(was, me.xung));
}

/** "tha cho t" from somebody who calls themself "mình": the listener's words read back as their own. Quotes are theirs. */
export function wrongSelf(line: string, own: string): boolean {
  const mine = line.normalize('NFC').replace(/\"[^\"]*\"|«[^»]*»|“[^”]*”/g, ' ');
  return SELF.some((w) => w !== own && says(mine, w));
}

/** Five words in a row out of somebody else's line, or three of their words about themself: read back, not answered. */
const runs = (line: string, theirs: string[]) => {
  const w = words(line);
  const heard = theirs.map((s) => ` ${words(s).join(' ')} `);
  return { w, run: (n: number, ok: (g: string[]) => boolean) => w.some((_, i) => i + n <= w.length && ok(w.slice(i, i + n)) && heard.some((h) => h.includes(` ${w.slice(i, i + n).join(' ')} `))) };
};
/** Most of the line is one run of theirs: five copied words matter only then, "ngày đầu chưa có gì" inside a reply of one's own is talk. */
export const mostly = (line: string, theirs: string[]): boolean => {
  const { w, run } = runs(line, theirs);
  let longest = 0;
  while (longest < w.length && run(longest + 1, () => true)) longest++;
  return longest >= 5 && longest * 2 > w.length;
};
export const copies = (line: string, theirs: string[]): boolean => mostly(line, theirs) || runs(line, theirs).run(3, (g) => g.some((x) => SELF.includes(x)));

/** Words any line has: they neither make a reason nor tell two apart. */
const PLAIN = new Set([...FILLER, ...'mình tôi tớ tao thì là thôi mà á đó vậy v nha nhé ừ ờ ừm ok oke chứ rồi đâu gì sao thế hả ông bà bạn m mày cậu anh chị em nó người đứa đang vẫn cũng có không k ko chưa được cho với của một cái vote nghi treo phiếu thấy nói'.split(' ')]);
/** The same thing said again, turned round or padded out: half of what the new line carries was said before. */
export const restates = (line: string, before: string[], names: string[] = []): boolean => {
  const skip = new Set(names.flatMap((n) => words(n)));
  const carried = (s: string) => new Set(words(s).filter((w) => !PLAIN.has(w) && !skip.has(w)));
  const mine = carried(line);
  return before.some((b) => {
    const theirs = carried(b);
    const both = [...mine].filter((w) => theirs.has(w)).length;
    return both >= 2 && both * 2 >= mine.size;
  });
};

/** Words that do not make two reasons the same one. */
const VAGUE = new Set('sao ấy kiểu cứ thấy quá ghê hơi nói gì cũng như nghe làm cho mà thì là á đó v vậy ông bà nó'.split(' '));
/** Does the line take up anything of that: one word that carries it, names and fillers aside. */
export const touches = (line: string, point: string, names: string[] = []): boolean => {
  const skip = new Set([...names.flatMap((n) => words(n)), ...SELF, 'mình', 'em', 'bảo', 'nói', 'kêu', 'treo', 'vote', 'người', 'đang', 'của', 'với', 'một']);
  const said = new Set(words(line));
  return words(point).some((w) => !VAGUE.has(w) && !skip.has(w) && said.has(w));
};
const STOCK = /c(?:ũ|u)ng (?:c(?:ó|o) l(?:ý|í|y)|đ(?:ú|u)ng|h(?:ợ|o)p l(?:ý|í)|xu(?:ô|o)i)|nghe (?:c(?:ũ|u)ng )?(?:xu(?:ô|o)i|c(?:ó|o) l(?:ý|í)|h(?:ợ|o)p l(?:ý|í))|h(?:ợ|o)p l(?:ý|í)|fair point|makes sense|you have a point/giu;
/** "cũng đúng" and nothing else is a stock line; with a reason or a detail of what was heard it is a person talking. */
export const bareStock = (line: string, names: string[] = []): boolean => {
  const low = line.normalize('NFC');
  const rest = low.replace(STOCK, ' ');
  if (rest === low) return false;
  const skip = new Set([...names.flatMap((n) => words(n)), ...SELF, 'mình', 'em', 'ừ', 'ờ', 'ừm', 'thôi', 'vậy', 'nha', 'nhỉ', 'á', 'đó', 'ha', 'ông', 'bà', 'bạn', 'nói', 'nghe', 'the', 'that', 'you', 'ok', 'yeah']);
  return words(rest).filter((w) => !skip.has(w)).length < 4;
};
/** Put another way is fine; another reason is not: at least one word that carries it is still there. */
export const sameReason = (line: string, why: string): boolean => {
  const carry = words(why).filter((w) => !VAGUE.has(w));
  const said = new Set(words(line));
  return !carry.length || carry.some((w) => said.has(w));
};

/** Words that let somebody off, or that keep a ballot on them. A negation right before turns each one around. */
const LETS_OFF = /(?<![\p{L}])(?:tha(?! hồ)|đừng treo|khỏi treo|chờ thêm|đợi thêm|để trắng|(?:bỏ|vote|bầu) (?:phiếu )?trắng|rút (?:phiếu|vote)|bỏ (?:phiếu|vote))(?![\p{L}])/giu;
const HOLDS_ON = /(?<![\p{L}])(?:vẫn (?:vote|bầu|treo|chỉ|chốt|giữ)|cứ (?:vote|bầu|treo|chốt)|giữ (?:phiếu|vote|nguyên)|chốt treo)(?![\p{L}])/giu;
const NOT_BEFORE = /(?<![\p{L}])(?:không|k|ko|hông|chưa|chẳng|chả|đâu|sao|đừng|đừng hòng|khỏi|hết|éo|định|muốn|đòi|tính)(?:\s+[\p{L}]+)?\s*$/iu;
const said = (line: string, re: RegExp): boolean => [...line.matchAll(re)].some((m) => !NOT_BEFORE.test(line.slice(0, m.index)));

/**
 * A line that says the opposite of the ballot: letting somebody off while still pointing at them ("t có vote m
 * đâu" included), or holding on to somebody just let go.
 */
export function againstBallot(line: string, held: 'keeps' | 'left' | 'moved', to = ''): boolean {
  const low = line.normalize('NFC').toLowerCase();
  if (held === 'left') return said(low, HOLDS_ON);
  // moving onto somebody: whoever else it lets off is fine, the one it moves to is not
  if (held === 'moved') return Boolean(to) && new RegExp(`(?<![\\p{L}])(?:tha|đừng treo|tin) (?:\\p{L}+ )?${escapeRe(to.toLowerCase())}(?![\\p{L}])`, 'u').test(low);
  return said(low, LETS_OFF) || /(?<![\p{L}])(?:không|k|ko|hông) (?:có )?(?:vote|bầu|treo) (?:m|mày|ông|bà|bạn|cậu|anh|chị|em)(?![\p{L}])|có (?:vote|bầu|treo) [^.!?]{0,12}đâu/u.test(low);
}

// still not sold on somebody ("chưa dám tin", "thiệt hay diễn", "sói nào mà chẳng vậy")
const DOUBTS = /(?<![\p{L}])(?:chưa(?: dám| hẳn)? (?:tin|chắc|yên tâm)|(?:vẫn|còn) (?:nghi|chưa (?:tin|chắc|yên tâm)|lăn tăn|để ý|thấy (?:lạ|sao sao|cấn|gian))|sói nào|diễn|thiệt hay|thật hay|ai (?:mà )?(?:chả|chẳng|cũng) (?:nói|chối|kêu) (?:được|vậy)|(?:muốn|bắt) [^,.?!]{0,16}tin thì|đừng vội (?:xin|đòi)|(?:thấy|nghe)(?: cũng)?(?: hơi)? (?:lạ|kỳ|kì|chướng|gian|sus|đáng ngờ)|kỳ kỳ|chướng tai|(?:đỡ|che|bao che) (?:dùm|giùm|cho)|don'?t (?:trust|believe)|not (?:convinced|sure)|still (?:suspect|doubt))(?![\p{L}])/iu;
const PRAISE = /(?<![\p{L}])(?:ổn hơn|(?:nói|nghe)(?: cũng)? (?:ổn|hợp lý|có lý|thuyết phục|tin được)|sounds (?:right|convincing))(?![\p{L}])/iu;
const LET_GO = '(?:(?:bỏ|thôi|hết|không|hông|ko|k) nghi|tha(?: cho)?)(?: (?:ông|bà|bạn|anh|chị|em))?';
const namesIn = (text: string, forms: string[]) => forms.some((n) => new RegExp(`(?<![\\p{L}])${escapeRe(n)}(?![\\p{L}])`, 'iu').test(text));

/**
 * A ballot that has left a seat, said aloud: whoever reads only this line must take it that the doubt is over. `left`
 * and `to` are the ways each is called (`to` empty: the ballot is blank now), `others` everybody else.
 */
export function offCourse(line: string, left: string[], to: string[], others: string[]): boolean {
  const low = line.normalize('NFC');
  // the new seat has to be named, and not spoken well of
  if (to.length && (!namesIn(low, to) || low.split(/[,.?!…]+/).some((c) => namesIn(c, to) && PRAISE.test(c)))) return true;
  if (!left.length) return false;
  // \"t bỏ nghi Kiệt\" when it is Cyan that was let off
  if (others.some((n) => new RegExp(`(?<![\\p{L}])${LET_GO} ${escapeRe(n)}(?![\\p{L}])`, 'iu').test(low))) return true;
  return low.split(/(?<=[.?!…])\s+/).some((sentence) => {
    const asks = /[?？]/.test(sentence);
    // blank: all of it is about the one let off unless it names somebody else
    if (!to.length) return (namesIn(sentence, left) || !namesIn(sentence, others)) && (asks || DOUBTS.test(sentence));
    if (asks && namesIn(sentence, left) && !namesIn(sentence, to)) return true;
    // \"đáng nghi hơn Cyan\" still has Cyan under suspicion
    if (left.some((n) => new RegExp(`(?<![\\p{L}])hơn (?:(?:ông|bà|bạn) )?${escapeRe(n)}(?![\\p{L}])`, 'iu').test(sentence))) return true;
    // moved: a clause is about the last seat named up to it
    let about = false;
    return sentence.split(/[,…]+/).some((clause) => {
      if (namesIn(clause, to) || namesIn(clause, others)) about = false;
      if (namesIn(clause, left)) about = true;
      return about && DOUBTS.test(clause);
    });
  });
}

/** A line that calls for a blank ballot ("đừng bỏ trắng" does not). */
export const saysBlank = (line: string): boolean => said(line.normalize('NFC').toLowerCase(), /(?:để|bỏ|vote|bầu) (?:phiếu )?trắng|phiếu trắng|\bskip\b|abstain/giu);

const PROOF = /(?<![\p{L}])(?:soi|check(?:ed)?|tiên tri|seer)(?![\p{L}])/iu;
/**
 * A clause carrying a claimed Seer's claim or result. A person cornered says it over and over, so it never counts as
 * repeating: a real Seer had its proof cut six times in seven lines and was hanged.
 */
export function isProof(clause: string, r: LineRules): boolean {
  if (!r.truth?.book) return false;
  if (PROOF.test(clause)) return true;
  const read = parseClaim(clause, r.truth.self, r.truth.names.map((name) => ({ id: name, name })), 'seer');
  return read.wolves.length > 0 || read.goods.length > 0;
}
/** The line without the short clauses that give a result of the book: all a person may hand it to say back. */
export const sansResult = (line: string, r: LineRules): string => {
  const book = r.truth?.book;
  if (!book) return line;
  const seats = r.truth!.names.map((name) => ({ id: name, name }));
  return line
    .split(/(?<=[,.?!…])\s+/)
    .filter((c) => {
      const read = parseClaim(c, r.truth!.self, seats, 'seer');
      const told = [...read.wolves.map((id) => [id, true] as const), ...read.goods.map((id) => [id, false] as const)];
      return !(told.length && c.trim().split(/\s+/).length <= 10 && told.every(([id, wolf]) => book.some((b) => b.name === id && b.wolf === wolf)));
    })
    .join(' ');
};
/** The line without its proof. */
export const sansProof = (line: string, r: LineRules): string => (r.truth?.book ? line.split(/(?<=[,.?!…])\s+/).filter((c) => !isProof(c, r)).join(' ') : line);

/** The clauses of a line that were not said already: one worn phrase should not cost the whole answer. */
export const unworn = (line: string, r: LineRules): string => {
  let cut = false;
  let any = false;
  const kept = line.split(/(?<=[,.?!…])\s+/).flatMap((c) => {
    if (!isProof(c, r) && (echoed(c, r) || (r.said && wornOut(c, r.said)))) return (cut = any = true), [];
    const rest = cut ? c.replace(LINK, '') : c;
    cut = false;
    return rest ? [rest] : [];
  }).join(' ').replace(/[,;]$/, '');
  return any && kept.split(/\s+/).length < 3 ? '' : kept;
};
const LINK = /^(?:nên|mà|nhưng|vì|thì|còn|so|but)(?![\p{L}])[\s,]*/iu;

/** A concession ("nói cũng có lý"): what somebody torn says, so a doubt may carry it, once a vote. */
export const CONCEDE = /c(?:ó|o) l(?:ý|í)(?!\s+do)|(?:chút|phần) đúng|h(?:ợ|o)p l(?:ý|í)|fair point|makes sense|have a point/giu;

// a call or a will to hang opens its clause, follows the speaker's own word, or is pushed with đi/luôn/nha/lẹ
const CALL_BEFORE = /(?:^|[,.;!?…=()\[\]:])\s*$|(?<![\p{L}])(?:t|tui|tao|mình|em|tớ|tôi|thì|nên|mà|và|vậy|thế|thôi|giờ|cứ|vẫn|cũng|chắc|phải|hãy|dồn|chốt|quyết|mn|mọi người|cả làng|cả bàn|ừ|ờ|ok|i|we|just|let'?s)\s+$/iu;
const CALL_AFTER = /^(?:\s+\p{L}+)?\s+(?:đi|luôn|nha|lẹ|now|today)(?![\p{L}])/iu;
/** A line that still hangs the one just let off ("thôi chỉ Cyan", "chốt Cyan đi"); "không vote Cyan", "rút vote Cyan" do not. */
export const stillOn = (line: string, names: string[]): boolean => {
  const who = names.map((n) => escapeRe(n)).join('|');
  const re = new RegExp(`(?<![\\p{L}])(?:chốt|treo|chỉ|vote|bầu|ghim|hang|lynch|bỏ (?:phiếu|vote) cho)(?:\\s+(?:luôn|cho|thằng|con|ông|bà|anh|chị|bạn|b|bác|cậu))?\\s+(?:${who})(?![\\p{L}])(?!\\s+(?:đâu|làm gì|nhầm|oan|(?:là|thì)(?:\\s+(?:đúng|sẽ|cũng|là|bị))*\\s+(?:mất|phí|lỗ|uổng|thiệt)))`, 'giu');
  const low = line.normalize('NFC');
  // said to be let off somewhere in the line, it is not being hanged elsewhere in it
  const off = new RegExp(`(?<!(?:chưa|không|đừng)(?: thể)? )(?<![\\p{L}])(?:(?:bỏ|thôi|hết|không|hông|ko|k)(?: còn)? nghi|tha(?: cho)?|rút phiếu khỏi)(?: (?:ông|bà|bạn|anh|chị|em))? (?:${who})(?![\\p{L}])`, 'iu');
  if (off.test(low)) return false;
  return [...low.matchAll(re)].some((m) => {
    const before = low.slice(0, m.index);
    if (NOT_BEFORE.test(before) || /(?:rút|bỏ|nãy|đang|lỡ|đã)(?:\s+[\p{L}]+)?\s*$/iu.test(before)) return false;
    return CALL_BEFORE.test(before) || CALL_AFTER.test(low.slice(m.index + m[0].length));
  });
};

/** Without diacritics: people type "tui bay ngu nhu cho" and a model reading it back adds them. */
export const flat = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/** Most of the line is one stretch of what the people typed, however long ago, spacing and dots aside: planted words read back. */
export const readsOut = (line: string, theirs: string[]): boolean => {
  const bare = (x: string) => flat(x).replace(/[^\p{L}\p{N}]+/gu, '');
  const w = bare(line);
  const heard = bare(theirs.join(' '));
  const n = Math.max(14, Math.floor(w.length / 2) + 1);
  for (let i = 0; i + n <= w.length; i++) if (heard.includes(w.slice(i, i + n))) return true;
  return false;
};

/** Given names that are everyday words too ("sao anh bảo em", "miền nam"): only written as a name do they count. */
const WORD_TOO = /^(?:bảo|anh|nam|duy|kim|minh|đăng|my)$/iu;

/** \"vote t\" from a seat no ballot is on: the words are somebody else's, read back as its own. */
function votedSelf(line: string, xung: string, truth: LineRules['truth']): boolean {
  if (truth?.mine === undefined || !truth.now || truth.now.some(([, on]) => on === truth.self)) return false;
  return line.normalize('NFC').split(/(?<=[,.;!?…])/u).some((clause) => {
    // (what was done on another day may well be true: \"sao hôm qua ông vote t\")
    if (EARLIER_DAY.test(clause.toLowerCase())) return false;
    const m = new RegExp(`(?<![\\p{L}])(?:vote|treo|nghi|dí) ${xung}(?![\\p{L}\\p{N}])`, 'iu').exec(clause);
    // nobody does (\"không ai vote t\"), or it is being asked
    return Boolean(m) && !/(?<![\p{L}])(?:không|k|ko|chẳng|chả|ai|đâu|đừng|khỏi)(?![\p{L}])/iu.test(clause.slice(0, m!.index)) && !/(?:\?|(?<![\p{L}])(?:hả|à)[\s,.!]*)$/iu.test(clause);
  });
}

/**
 * A speaker naming itself. "Bảo Trâm" is not Gia Bảo doing that: another seat's full name that holds the speaker's
 * word is taken out first, marked or bare, in either case.
 */
export function namesItself(line: string, r: Pick<LineRules, 'self' | 'truth'>): boolean {
  let rest = line.normalize('NFC');
  for (const name of r.truth?.names ?? []) {
    if (name === r.truth!.self || !name.includes(' ') || !hasName(name, r.self)) continue;
    const key = flat(name.normalize('NFC'));
    // taking the marks off keeps every letter where it was
    for (let i = flat(rest).indexOf(key); i >= 0; i = flat(rest).indexOf(key)) rest = `${rest.slice(0, i)} ${rest.slice(i + key.length)}`;
  }
  if (!WORD_TOO.test(r.self)) return hasName(rest, r.self);
  const name = r.self[0].toUpperCase() + r.self.slice(1).toLowerCase();
  // the Guard is no Gia Bảo, even where it opens a sentence
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${name}|${name.toUpperCase()})(?![\\p{L}\\p{N}])`, 'u').test(rest.replace(/bảo vệ/giu, ' '));
}

/** Swearing, or an insult said to somebody's face. */
export const foul = (line: string): boolean => VULGAR.test(line) || insults(line);

// what makes a mention of the dead a memory: "chết oan", "hôm qua Kim vote ai", "t soi Kim từ đêm 2"
const LOOKING_BACK = /(?<![\p{L}])(?:chết|đã|oan|hôm|ngày|đêm|huhu|tiếc|thương|lúc nãy|lúc đó|tưởng|hồi|bữa|died|dead|was|yesterday|day|night)(?![\p{L}])/iu;

/** A line that votes, asks or calls a dead player as if they still sat there. `names`: everybody, for short forms. */
export function callsDead(line: string, dead: string[], names: string[]): boolean {
  if (!dead.length) return false;
  // people type the last word even where it also opens another name ("Kim" beside "Kim Ngân")
  const short = shortNames(names);
  const forms = [...new Set(dead.flatMap((d) => [d, short.get(d) ?? d]))].sort((a, b) => b.length - a.length);
  // a living player's full name is never the dead one inside it
  for (const alive of names) if (!dead.includes(alive) && alive.includes(' ')) line = line.split(alive).join('·');
  const n = `(?<![\\p{L}])(?:${forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`;
  const after = '(?![\\p{L}])';
  const now = [
    `(?:vote|treo|chốt|dồn|bỏ)(?:\\s+(?:phiếu|cho|vào|vô|qua|hết))*\\s+${n}\\s*(?:đi|nha|nhé|luôn|lẹ|mn|nào)${after}`,
    `(?:chốt|dồn)(?:\\s+(?:phiếu|hết|cho|vào|vô))*\\s+${n}`,
    `${n}\\s+(?:đi(?:\\s+mn)?\\s*(?=$|[.,!?=])|lên thớt|(?:cũng\\s+)?cãi|nói đi|nói gì đi|giải thích|trả lời)`,
    `cãi\\s+${n}`,
    `(?<!bảo\\s)(?:nghi|ngờ)\\s+${n}`,
    `(?:hang|lynch|vote out)\\s+${n}`,
    `^\\s*vote\\s+${n}(?:\\s+(?:now|pls|please))?\\s*[.!]*$`,
  ].map((source) => new RegExp(source, 'iu'));
  // "Kim, sao im vậy?": put to them
  const call = [new RegExp(`^\\s*${n}\\s*,[^.!]*\\?`, 'iu')];
  // "Trang ơi đi sớm quá" mourns; "Trang ơi m nghi ai" wants something of them
  call.push(new RegExp(`${n}\\s+ơi${after}[^.!]*(?<![\\p{L}])(?:nghi|ngờ|vote|bỏ|chọn|nói|giải thích|trả lời|khai|soi|cãi|nghĩ|thấy|đổi|giữ|bênh|tin|dồn|treo)${after}`, 'iu'));
  // a clause that looks back is left alone, however it is put: "t soi Kim từ đêm 2 rồi, Kim cãi cũng vô ích" is one of each
  return line.split(/(?<=[.!?…])\s+/).some(
    (sentence) => (!LOOKING_BACK.test(sentence) && call.some((re) => re.test(sentence))) || sentence.split(/(?<=,)\s+/).some((clause) => !LOOKING_BACK.test(clause) && now.some((re) => re.test(clause))),
  );
}

export function lineFault(line: string, r: LineRules): LineFault | null {
  if (r.anhs && anhAlone(r.anhs).test(line)) return 'who';
  if (r.looks && looksIn(line).some((k) => r.looks!.includes(k))) return 'repeat';
  if (r.noPush?.length && ASKS_THEM.test(line) && askedSeats(line, r.noPush.map((name) => ({ name }))).length) return 'demand';
  if (r.noAsk && ASK_WHOM.test(line) && (r.noAsk.toOne || r.noAsk.names.some((n) => line.toLowerCase().includes(n.toLowerCase())))) return 'demand';
  if (r.xung && wrongSelf(line, r.xung)) return 'self';
  if (r.xung && votedSelf(line, r.xung, r.truth)) return 'self';
  if (foul(line)) return 'vulgar';
  if (BOILERPLATE.test(line) || NOT_HERE.test(line)) return 'boilerplate';
  if (namesItself(line, r)) return 'self';
  if (SILENCE.test(line)) {
    if (r.noSilence) return 'silence';
    // a person who says little is not a Wolf for it: never a reason against one
    if (!OWN_SILENCE.test(line) && (r.toPerson || r.people?.some((n) => hasName(line, n) || hasName(line, n.split(' ').pop()!)))) return 'silence';
    if (NEVER_SPOKE.test(line) && r.spoke.some((n) => hasName(line, n) || hasName(line, n.split(' ').pop()!))) return 'silence';
  }
  if (r.noDemand && isDemandTalk(line)) return 'demand';
  // only the one handed a memory of an earlier match may bring one up
  if (r.truth && !r.truth.past && PAST.test(line)) return 'false';
  // nobody waits for a Seer who has already spoken up
  if (r.truth?.claimed.length && WAIT_SEER.test(line)) return 'false';
  // proof may be said again and again: only the very line it just said is held back
  const rest = sansProof(line, r);
  const proof = rest !== line;
  if (proof && r.said?.length && words(r.said[r.said.length - 1]).join(' ') === words(line).join(' ')) return 'echo';
  const bare = words(line).join(' ');
  // "k", "ừ bừa": anybody says it again and again, only twice running reads as a stuck bot
  const grunt = bare !== '' && words(line).length <= 2;
  if (!grunt && r.said && wornOut(rest, r.said)) return 'repeat';
  if (r.truth && falseAccount(line, r.truth)) return 'false';
  if (!r.mourning && r.truth?.dead?.length && callsDead(line, r.truth.dead, r.truth.names ?? r.truth.dead)) return 'dead';
  if (r.noBegging && BEGGING.test(line)) return 'begging';
  if (grunt) return [r.said?.[r.said.length - 1], r.recent[r.recent.length - 1]].some((x) => x !== undefined && words(x).join(' ') === bare) ? 'echo' : null;
  if (!proof && bare && r.own?.some((o) => words(o).join(' ') === bare)) return 'echo';
  // its own proof may come again; a person's words that merely mention the Seer may not
  const theirs = sansResult(line, r);
  return (rest && echoed(rest, r)) || (theirs && r.theirs && readsOut(theirs, r.theirs)) ? 'echo' : null;
}

// given names that are words of their own in an English line: "calling my a wolf?" (no diacritics: "Hà" and "Tí" are safe)
const ENGLISH_WORD = /^(?:am|an|as|at|be|bin|but|by|can|day|die|do|gay|go|ha|he|hi|him|his|how|if|in|is|it|long|man|may|me|men|my|na|no|not|now|of|on|one|or|our|out|sang|say|see|she|so|son|song|sun|tan|than|the|then|tin|to|too|two|up|us|van|we|who|why|win|yes|you)$/i;

/** Full name -> the last word of it, when nobody else at the table answers to it. `en`: the line is read in English. */
/** `strict`, for what a model reads: a "Bảo" beside a "Bảo Châu" is written in full. */
export function shortNames(names: string[], en?: boolean, strict?: boolean): Map<string, string> {
  const last = (n: string) => n.split(' ').pop()!;
  // "Lan Anh" is not "Anh": on its own that reads as a pronoun
  const taken = (w: string) => /^(?:\d+|anh|em)$/i.test(w) || Boolean(en && ENGLISH_WORD.test(w));
  const opens = (w: string, n: string) => Boolean(strict) && names.some((x) => x !== n && x.split(' ')[0] === w);
  return new Map(names.map((n) => [n, names.filter((x) => last(x) === last(n)).length === 1 && !taken(last(n)) && !opens(last(n), n) ? last(n) : (gluedTail(n, names) ?? n)]));
}

/** "TrầnVăn Huy" beside an "Đức Huy": nobody types all that, it is "Văn Huy". */
export function gluedTail(name: string, names: string[]): string | undefined {
  const parts = name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(' ');
  if (parts.join(' ') === name || parts.length < 3) return;
  const tail = parts.slice(-2).join(' ');
  return names.some((x) => x !== name && x.endsWith(tail)) ? undefined : tail;
}

/** "chốt đại chị Vy" beside a "Vy Vy" and a "Thảo Vy": the name in full, where the code knows whom the line is at. */
export function inFull(line: string, aimed: string, names: string[]): string {
  const last = aimed.split(' ').pop()!;
  // "anh" and "em" on their own are pronouns
  if (last === aimed || /^(?:anh|em)$/i.test(last) || !names.some((n) => n !== aimed && n.split(' ').pop() === last)) return line;
  const kept: string[] = [];
  const held = [...names].sort((a, b) => b.length - a.length).reduce((t, n) => (n.includes(' ') ? t.split(n).join(`\u0001${kept.push(n) - 1}\u0001`) : t), line);
  return held
    .replace(new RegExp(`(?<![\\p{L}\\p{N}\\u0001])${escapeRe(last)}(?![\\p{L}\\p{N}\\u0001])`, 'gu'), aimed)
    .replace(/\u0001(\d+)\u0001/g, (_, i: string) => kept[Number(i)]);
}

/** "Minh Khôi ơi" is how nobody talks in a game chat. */
export function casualNames(line: string, names: string[], sex?: (name: string) => 'ông' | 'bà' | undefined, en?: boolean): string {
  let s = line.replace(/\s*\(nữ\)/giu, '');
  for (const [full, short] of shortNames(names, en)) {
    if (full !== short) s = s.split(full).join(short);
    // "t tin bảo nha": a name keeps its capital. A short one only where a person is meant: "ai bảo" is "who says".
    const lower = (x: string) => escapeRe(x.toLowerCase());
    if (full.includes(' ')) s = s.replace(new RegExp(`(?<![\\p{L}])${lower(full)}(?![\\p{L}])`, 'gu'), full);
    s = s.replace(new RegExp(`(?<=(?<![\\p{L}])(?:tin|vote|bầu|nghi|treo|chốt|bênh|tha|theo|ông|bà|anh|chị|thằng|nhỏ|con|của|với|cho) )${lower(short)}(?![\\p{L}])`, 'gu'), short);
  }
  return sex ? rightHonorifics(s, names, sex) : s;
}

// words for somebody that guess nothing about them (botPersona.ts: a name says nothing about it)
const ANYBODY = new Set(['m', 'mày', 'cậu', 'em']);
const VOCATIVE = '(?:ơi|à|hả|nè|nha|nhé|ạ|đó)';
// a word that hangs on the name: without the name it hangs on whoever was named last, or on nobody
const JOINS = '(?:với|và|hay|hoặc|là|mà|thì|cũng|nữa|luôn)';
// "t thấy Long làm bộ": after a speaker's "thấy" the name is what was seen, not a subject to drop
const I_SAW = /(?<![\p{L}])(?:t|tui|tao|mình|tớ|tôi|em|anh|chị)\s+thấy\s+$/iu;

/**
 * A person answered is spoken to, not about. Leading its clause the name just goes, as people drop a subject ("tại Lan
 * Anh làm bộ" → "tại làm bộ") — only where nothing else can be read into the gap: nobody else named yet in the sentence,
 * no word hanging on the name, not what "t thấy" saw. Otherwise it is "m", "mày", "cậu" or "em" for a seat that says
 * so, else "bạn" — but a seat calling itself "em" or "anh" keeps the name. A name called out ("Lan Anh ơi", "…, Lan
 * Anh") stays.
 */
export function toYou(line: string, person: string, me: { goi: string; xung: string }, names: string[]): string {
  const called = [person, shortNames(names, false).get(person)].filter((n): n is string => Boolean(n));
  const name = `(?:(?<![\\p{L}])(?:ông|bà|anh|chị|con|thằng|cô|bạn|nhỏ|bé)\\s+)?(?<![\\p{L}])(?:${called.map(escapeRe).join('|')})(?![\\p{L}])`;
  const leading = new RegExp(`(^|[,.!?;…]\\s*|(?<![\\p{L}])(?:tại|vì|do|thấy)\\s+)${name}\\s+(?!(?:${VOCATIVE}|${JOINS})(?![\\p{L}]))(?=\\p{L})`, 'giu');
  const others = [...names, ...shortNames(names, false).values()].filter((n) => !called.includes(n));
  const cut = line.normalize('NFC').replace(leading, (found: string, lead: string, at: number, all: string) => {
    const before = all.slice(0, at) + lead;
    const sentence = before.split(/[.!?…]/).pop() ?? '';
    return I_SAW.test(before) || others.some((n) => hasName(sentence, n)) ? found : lead;
  });
  if (me.xung === 'em' || me.xung === 'anh') return cut;
  const you = ANYBODY.has(me.goi) ? me.goi : 'bạn';
  return cut.replace(new RegExp(name, 'giu'), (found: string, at: number, all: string) => {
    const before = all.slice(0, at);
    const after = all.slice(at + found.length);
    const calledOut =
      new RegExp(`^\\s*${VOCATIVE}(?![\\p{L}])`, 'iu').test(after) ||
      (/^\s*(?:[,!]|$)/.test(after) && (/(?:^|[,.!?…]\s*)$/.test(before) || /(?<![\p{L}])(?:mà|vậy|nha|nhé|à|á|ơi|đó|chứ)\s+$/iu.test(before))) ||
      (/^[\s.!?…]*$/.test(after) && /,\s*$/.test(before));
    return calledOut ? found : you;
  });
}

/** An answer to "TrầnVăn Huy" that says just "Huy" means him, though another Huy sits at the table. */
export function meant(line: string, person: string, names: string[]): string {
  const tail = gluedTail(person, names);
  if (!tail) return line;
  const last = tail.split(' ').pop()!;
  const before = [...names, tail].filter((n) => n.endsWith(` ${last}`)).map((n) => n.split(' ').slice(-2)[0]);
  return line.replace(new RegExp(`(?<![\\p{L}]|(?:${before.map((n) => escapeRe(n)).join('|')}) )${escapeRe(last)}(?![\\p{L}])`, 'gu'), tail);
}

/** "ông Trâm" for a woman, and "ông Anh" when only one player is an Anh. */
function rightHonorifics(line: string, names: string[], sex: (name: string) => 'ông' | 'bà' | undefined): string {
  const cased = (was: string, word: string) => (was[0] === was[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word);
  const short = shortNames(names);
  let s = line;
  for (const full of names) {
    const word = sex(full);
    if (word)
      for (const n of new Set([full, short.get(full)!])) {
        const before = `(?= ${escapeRe(n)}(?![\\p{L}]))`;
        s = s.replace(new RegExp(`(?<![\\p{L}])(ông|bà)${before}`, 'giu'), (was) => cased(was, word));
        // "anh Trâm" from somebody who calls everybody anh or chị
        // (\"ông anh\", \"bà chị\" are one way of talking to somebody and stay)
        s = s.replace(new RegExp(`(?<![\\p{L}])(?<!(?:ông|bà) )(anh|chị)${before}`, 'giu'), (was) => cased(was, word === 'bà' ? 'chị' : 'anh'));
      }
  }
  const anhs = names.filter((n) => / Anh$/.test(n));
  if (anhs.length !== 1) return s;
  return s.replace(anhAlone(names), (_, was: string) => `${cased(was, sex(anhs[0]) ?? was.toLowerCase())} ${anhs[0]}`);
}

/** "ông Anh" as a name on its own: not "ông Anh Tuấn", not "ông anh". */
const anhAlone = (names: string[]): RegExp => {
  const rest = names.filter((n) => n.startsWith('Anh ')).map((n) => n.slice(4));
  return new RegExp(`(?<![\\p{L}])([Ôô]ng|[Bb]à) Anh(?![\\p{L}])${rest.length ? `(?! (?:${rest.map((n) => escapeRe(n)).join('|')}))` : ''}`, 'gu');
};

// "hoài nghi", "suốt đêm" are other words; after "đổi phiếu" the word stays, the memory check reads it (botRecall.ts)
const ALWAYS = /(?<![Đđ]ổi phiếu(?: qua lại)?) (?:hoài(?! (?:nghi|niệm|công))|miết|suốt(?! (?:\d|cả|đêm|ngày|buổi|ván|trận|mấy|từ)))(?![\p{L}])/gu;
// what a player did at the table; "chỉ" only as pointing at somebody, not as "only"
const DEED = /(?<![\p{L}])(?:[Vv]ote|[Pp]hiếu|[Đđ]ẩy|[Đđ]ổi|[Bb]ênh|[Dd]ồn|[Cc]à|[Cc]hốt|[Tt]heo (?:đám )?đông|[Tt]heo đuôi|[Cc]hỉ(?=(?: (?:mặt|tay|vào|t|tui|tôi|tao|tớ|mình|ông|bà|nó|người)(?![\p{L}])| \p{Lu})))(?![\p{L}])/u;

// "sói mình chọn ai" is a Wolf talking; "là sói mình chọn nó" is "… is a wolf, I pick it" and stays
const PACKS_OWN = /((?<!là )(?<![\p{L}])sói) (?:tụi mình|bọn mình|nhà mình|mình)(?= (?:chọn|cắn|giết|ăn|nhắm|xử)(?![\p{L}]))/giu;

/**
 * What the model keeps getting wrong in Vietnamese, put right the same way for every seat: "ông đổi hoài" for a thing
 * done once or never (only the clause that tells of a deed loses the word, and only after the deed), and a "mình" that
 * makes the speaker one of the Wolves.
 */
export function plainTalk(line: string, names: string[] = []): string {
  const named = new Set(names.flatMap((n) => n.toLowerCase().split(' ')));
  return line
    .replace(PACKS_OWN, '$1')
    .split(/([,.!?;…\n]+)/)
    .map((part) => {
      const at = part.search(DEED);
      return at < 0 ? part : part.slice(0, at) + part.slice(at).replace(ALWAYS, (word) => (named.has(word.trim()) ? word : ''));
    })
    .join('');
}

/** Most people type without a capital or a full stop; the careful ones keep both. */
export function styleLine(line: string, persona: Persona, names: string[] = []): string {
  let s = plainTalk(line.trim().replace(/^["'“”«»]+|["'“”«»]+$/g, '').trim(), names);
  // nobody ends a chat line with a period; a careful writer keeps its capitals
  s = s.replace(/(?<![.…])\.(?=\s*$)/, '');
  if (persona.tidy) return s;
  const first = s.split(/\s+/)[0]?.replace(/[^\p{L}\p{N}]/gu, '') ?? '';
  const isName = names.some((n) => n.split(' ').includes(first) || n === first);
  // "I" and names keep their capital; ALL CAPS stays a shout
  if (!isName && !/^I('|$)/.test(first) && !(first.length > 1 && first === first.toUpperCase())) s = s.charAt(0).toLowerCase() + s.slice(1);
  return s;
}

/** How long typing a line takes: by its length and who types it, never by the role or how long the model took. */
export function typingMs(line: string, persona: Persona): number {
  const n = words(line).length;
  return Math.round(Math.min(2600, 500 + n * (persona.tidy ? 210 : 150)));
}

// ---------- lines without the model ----------

export type Intent =
  | 'called'
  | 'dawnDeath'
  | 'dawnQuiet'
  | 'suspect'
  | 'hunch'
  | 'noIdea'
  | 'nudge'
  | 'why'
  | 'whyRandom'
  | 'ack'
  | 'answer'
  | 'keep'
  | 'wobble'
  | 'switch'
  | 'blank'
  | 'defend'
  | 'hit'
  | 'rose'
  | 'smalltalk'
  | 'claim'
  | 'claimClean'
  | 'claimBare'
  | 'seerClaim'
  // a claimed Seer asked, accused or cornered: the check again, never a grunt
  | 'noMoreLooks'
  | 'proofWolf'
  | 'proofGood'
  | 'roleClaim'
  | 'goodClaim'
  // from the gallows, with nobody caught
  | 'pleaClaim'
  | 'teased'
  | 'greet'
  | 'teach'
  | 'ribbed'
  | 'nitpick'
  | 'rally'
  | 'shout'
  | 'rule'
  // pressed on the same thing again: own up, then (by temper) snap, laugh it off, change the subject or ask back
  | 'admit'
  | 'pushedSnap'
  | 'pushedLaugh'
  | 'pushedDodge'
  | 'pushedAskBack';

type Line = { vi: string; en: string };
// {t} = how I call myself, {m} = how I call you, {n} = a name, {w} = a reason
export const POOLS: Record<Intent, Array<[string, string]>> = {
  called: [['gì', 'what'], ['hả', 'huh'], ['sao {m}', 'what is it'], ['kêu gì {t}', 'you called?'], ['{t} nè', 'right here'], ['gì v', 'what']],
  dawnDeath: [['ơ {n} bay r', 'wait they got {n}?'], ['tội {n} ghê', 'poor {n}'], ['ủa sao cắn {n}', 'why {n} tho'], ['huhu {n}', 'rip {n}'], ['ác v, cắn {n} luôn', 'who bit {n}'], ['mất {n} r, căng', 'rip {n}, ok this is bad']],
  dawnQuiet: [['ủa k ai chết hả', 'wait nobody died?'], ['may quá, còn đủ cả làng', 'ok all still here, nice'], ['im re vậy mới ghê', 'quiet night, i dont trust it'], ['sói ngủ quên hả =))', 'wolves overslept lol']],
  suspect: [['{t} nghi {n} á, {w}', 'im looking at {n}, {w}'], ['{n} đi, {w}', '{n}. {w}'], ['để ý {n} đi, {w}', 'watch {n}, {w}'], ['{t} thấy {n} kỳ kỳ, {w}', '{n} feels off to me, {w}'], ['chắc {n} á, {w}', 'prob {n}, {w}']],
  hunch: [['chả hiểu sao cấn {n}', '{n} is bugging me, idk'], ['linh cảm thôi, {t} nghi {n}', 'just a feeling, {n}'], ['{t} đoán đại là {n}', 'wild guess: {n}']],
  noIdea: [['{t} chưa biết nghi ai', 'no idea who yet'], ['biết gì đâu mà đoán', 'no clue honestly'], ['ngày đầu thì chịu', 'day one, who knows'], ['nghe thêm đã', 'let me listen first'], ['mù tịt luôn', 'totally blank here']],
  nudge: [['sao im re v', 'why so quiet'], ['ủa mọi người đâu rồi', 'hello, anyone there'], ['sắp hết giờ kìa', 'clock is running guys'], ['vote luôn đi', 'just vote already'], ['ai nghi ai k', 'anyone got a name'], ['ai nói trước đi', 'someone go first']],
  why: [['{t} vote vì {w}', 'i voted because {w}'], ['thì {w} đó', 'well, {w}'], ['{w}, v thôi', '{w}, that is it'], ['{t} nói r mà, {w}', 'said already, {w}']],
  whyRandom: [['{t} vote bừa thôi', 'honestly i just picked'], ['chả có gì, đoán đại', 'no real reason, a guess'], ['linh cảm á, đừng hỏi', 'gut feeling, do not ask'], ['ngày đầu thì vote đại chứ sao', 'day one, you just pick']],
  ack: [['ờ', 'ok'], ['ừ nghe rồi', 'yeah i hear you'], ['hmm', 'hmm'], ['ok để coi', 'ok, we will see'], ['v hả', 'oh really']],
  greet: [['helo', 'heyy'], ['chào nha', 'hey there'], ['hế lô', 'yo'], ['chào chào', 'hiya']],
  teach: [['dễ mà: ngày nghi ai là sói thì vote nó, đêm ngủ, có vai thì game gọi', 'easy: by day vote whoever you think is a wolf, at night sleep, the game calls you if you have a role'], ['ngày cả làng cãi rồi treo 1 đứa nghi là sói, đêm nhắm mắt, ai có vai thì game gọi', 'by day we argue and hang one suspect, at night eyes shut, the game calls whoever has a role']],
  ribbed: [['=)) nóng vậy', 'whoa, easy =))'], ['ngày đầu ai chả mù =))', 'everybody is blind on day one =))']],
  nitpick: [['ai chả nói thế =))', 'that is what they all say =))'], ['sói nó cũng nói y chang vậy á', 'a wolf would say the very same'], ['oan chỗ nào nói coi', 'ok why is it unfair'], ['ừ thì cãi đi, {t} nghe', 'go on then, make your case'], ['tội á mà chưa tin', 'aw. still not buying it']],
  teased: [['=)) thôi đi', 'lol come on']],
  answer: [['chưa chắc đâu', 'not sure yet'], ['{t} cũng đang thắc mắc', 'i was wondering too'], ['ai biết, coi phiếu đi', 'no clue, watch the votes'], ['không rõ nữa', 'no idea'], ['chịu, {t} chưa biết luôn', 'honestly i do not know'], ['là sao', 'huh? meaning?']],
  keep: [['{t} vẫn giữ nha', 'keeping mine'], ['v chứ {t} k đổi', 'still not switching'], ['ừ nhưng {t} vẫn thấy cấn', 'ok but it still bugs me'], ['thôi kệ, giữ phiếu', 'meh, vote stays'], ['k đủ để {t} đổi', 'not enough to move me']],
  wobble: [['ờ nghe cũng xuôi', 'hm, that sounds fair'], ['khoan để {t} nghĩ lại', 'wait, let me rethink'], ['ủa v à', 'oh, is that so'], ['ờ hơi lung lay', 'ok ur getting to me'], ['nghe tội ghê', 'aw, now i feel bad']],
  switch: [['thôi {t} qua vote {n}', 'fine, {n} instead'], ['đổi qua {n} nha', 'switching to {n}'], ['nghĩ lại rồi, {n}', 'on second thought, {n}'], ['ờ thôi {n} đi', 'ok, {n} then']],
  blank: [['thôi {t} bỏ trắng', 'ok i am skipping'], ['rút phiếu, chưa chắc', 'pulling my vote, not sure'], ['{t} rút, k treo ai', 'taking my vote back'], ['bỏ trắng cho lành', 'blank vote, safer']],
  defend: [['ơ sao lại {t}', 'wait why me'], ['{t} có làm gì đâu mà', 'i did nothing'], ['treo {t} phí phiếu á', 'ur wasting the vote on me'], ['từ từ, {t} dân mà', 'hold on, i am a villager'], ['dồn lẹ v, ai khơi đó', 'that was fast. who started this'], ['oan á', 'this is so wrong']],
  hit: [['ơ ném gì đấy', 'hey, what was that for'], ['bẩn hết áo r', 'my shirt!!'], ['làm gì gắt v', 'why so harsh'], ['nhớ đấy nhé', 'i will remember that']],
  smalltalk: [['ngày đầu bỏ trắng đi', 'day one, just skip'], ['treo đại 1 đứa đi', 'just hang someone, we need info'], ['tiên tri có gì thì nói đi', 'seer, speak up if you got something'], ['ai có vai im nha', 'power roles stay quiet ok'], ['ván này mấy sói v', 'how many wolves this game?'], ['{t} dân nha khỏi soi', 'i am a villager, do not bother checking'], ['buồn ngủ r, chốt lẹ đi', 'getting sleepy, decide already'], ['đêm nay chắc tới {t}', 'bet i am next tonight'], ['làng này toàn diễn viên', 'this village is all actors']],
  claim: [['{n} nói gì đi kìa', '{n} u got named, talk'], ['{n} tính sao', 'well {n}?']],
  claimClean: [['{n} được soi ra dân hả, ghi nhận', 'so {n} checked out, noted'], ['vậy tạm bỏ {n} ra, coi người khác', 'ok, leaving {n} aside for now']],
  claimBare: [['{n} nhận tiên tri hả, soi ai rồi', '{n} says seer. who did u check'], ['tiên tri thì nói soi ai đi {n}', 'if u are the seer, say your check {n}']],
  shout: [['vote {n} nha', 'voting {n}'], ['{n} nha mn', '{n}, people'], ['ờ {n} đi', 'ok, {n}'], ['{n} á', '{n} from me']],
  proofWolf: [['{t} nhắc lại: soi {n} ra sói', 'once more: i checked {n}, wolf'], ['kết quả soi của {t}: {n} là sói', 'my check: {n} is a wolf']],
  proofGood: [['{t} nhắc lại: soi {n} ra dân', 'once more: i checked {n}, villager'], ['kết quả soi của {t}: {n} là dân', 'my check: {n} is a villager']],
  noMoreLooks: [['{t} hết soi được rồi nha', 'no more checks from me'], ['từ đêm qua {t} không soi được nữa', 'i could not look at anybody last night'], ['mất quyền rồi, {t} hết soi', 'power is gone, no more checks'], ['hết soi rồi mn ơi', 'that was my last check, folks']],
  seerClaim: [['{t} là tiên tri nè, {n} là sói đó', 'i am the Seer, {n} is a Wolf'], ['{t} tiên tri, soi {n} ra sói', 'im seer. {n} is a wolf'], ['{t} là tiên tri, soi ra {n} là sói nha', 'seer here, checked {n}, wolf'], ['khai luôn: {t} tiên tri, {n} là sói', 'ok im the seer, {n} is wolf'], ['{n} là sói đó, {t} là tiên tri, soi rồi', '{n} is a Wolf, i am the Seer, i checked']],
  roleClaim: [['đừng treo, {t} là {n}', 'dont hang me, im the {n}'], ['khoan, {t} là {n} nha', 'wait, i am the {n}'], ['khai luôn, {t} là {n}', 'fine. im the {n}'], ['{t} là {n} thật á', 'no seriously im {n}']],
  pleaClaim: [['khoan, {t} là tiên tri, soi {n} ra dân', 'wait, i am the Seer, i checked {n}: Villager'], ['đừng treo, {t} tiên tri, soi {n} ra dân hết á', 'dont hang me, im the Seer, checked {n}: all Villager']],
  goodClaim: [['{t} là tiên tri nè, soi {n} ra dân', 'i am the Seer, i checked {n}: Villager'], ['khai luôn: {t} là tiên tri, {n} là dân', 'saying it now: i am the Seer and {n} is a Villager']],
  rally: [['dồn {n} đi', 'push {n}'], ['đừng xé phiếu, {n} đi', 'do not split it, {n}'], ['chốt {n} lẹ', 'lock in {n}'], ['ai vote {n} với {t} k', 'who else is on {n}']],
  rose: [['ui cảm ơn nha', 'aw thanks'], ['tự nhiên tặng hoa, nghi ghê =))', 'flowers out of nowhere? suspicious lol'], ['dễ thương ghê', 'that is sweet']],
  rule: [
    ['{w} đó nha', '{w}, that is it'],
    ['dễ mà: {w}', 'easy: {w}'],
    ['nè: {w}', 'here: {w}'],
  ],
  admit: [
    ['ừ thì {t} đoán đại đó', 'ok i am just guessing'],
    ['thiệt ra chưa có gì chắc đâu, {t} đoán thôi', 'honestly nothing solid, just a guess'],
    ['{t} chịu, không có bằng chứng gì hết', 'you got me, no proof at all'],
  ],
  pushedSnap: [
    ['hỏi hoài, {t} nói rồi đó', 'you keep asking, i told you'],
    ['gặng gì dữ v', 'why are you grilling me'],
    ['mệt ghê, tin hay không thì tuỳ', 'so tiring, believe it or not'],
  ],
  pushedLaugh: [
    ['haha tha {t} đi, bí rồi', 'haha spare me, i got nothing'],
    ['=)) hỏi nữa là {t} khóc á', 'lol ask again and i cry'],
    ['hỏi khó quá haha', 'haha too hard'],
  ],
  pushedDodge: [
    ['thôi bỏ qua đi, lo cái phiếu kìa', 'drop it, think about the vote'],
    ['nói chuyện khác được không', 'can we talk about something else'],
    ['thôi kệ chuyện đó đi', 'let that one go'],
  ],
  pushedAskBack: [
    ['thế {m} thấy sao, nói coi', 'so what do you think'],
    ['hỏi {t} hoài, {m} thì dựa vô đâu', 'you keep asking me, what do you go on'],
    ['{m} gặng {t} kỹ thế, có gì không', 'why so keen on grilling me'],
  ],
};

export type Voice = 'cut' | 'nong' | 'mem' | 'khia' | 'ky' | 'nghi';
export const VOICE_OF: Record<string, Voice> = {
  'Bảo Châu': 'cut', 'Đức Anh': 'cut', 'Lan Anh': 'cut', 'Nhật Minh': 'cut', // cụt lủn, 1-4 chữ
  'Đức Huy': 'nong', 'Quốc Huy': 'nong', 'Kim Ngân': 'nong', 'Ngọc Ánh': 'nong', // nóng, câu gắt
  'Thảo My': 'mem', 'Thiên Kim': 'mem', 'Trúc Lam': 'mem', 'Bích Ngọc': 'mem', 'Quỳnh Anh': 'mem', 'Gia Bảo': 'mem', 'Hữu Phước': 'mem', // mềm, kéo chữ
  'Tuấn Kiệt': 'khia', 'Khánh Duy': 'khia', 'Thảo Vy': 'khia', 'Khánh Linh': 'khia', // cà khịa, viết tắt
  'Minh Khôi': 'ky', 'Hải Đăng': 'ky', 'Anh Tuấn': 'ky', 'Minh Hoàng': 'ky', 'Hoàng Nam': 'ky', // kỹ, câu gọn đủ dấu
  'Phương Linh': 'nghi', 'Thanh Trúc': 'nghi', 'Phương Thảo': 'nghi', 'Ngọc Hân': 'nghi', 'Bảo Trâm': 'nghi', // đa nghi, hỏi lại
};

export const VOICES: Record<Voice, Partial<Record<string, Array<[string, string]>>>> = {
  cut: {
    called: [['gì', 'what'], ['hả', 'huh'], ['sao', 'yeah?']],
    proofWolf: [['{n} sói. {t} soi', '{n} wolf. checked'], ['soi r. {n} sói', 'checked. {n} wolf'], ['{t} soi {n}: sói', 'i checked {n}: wolf']],
    proofGood: [['{t} soi {n} ra dân', 'checked {n}: villager'], ['{t} soi {n}: dân', 'i checked {n}: villager'], ['soi {n} ra dân r', 'checked {n}, villager']],
    rule: [['{w}. v đó', '{w}. thats it']],
    admit: [['đoán thôi', 'just guessing']],
    pushedSnap: [['nói r', 'told you']],
    pushedLaugh: [['=)) thua', 'lol i give up']],
    pushedDodge: [['bỏ qua đi', 'drop it']],
    pushedAskBack: [['còn {m}?', 'and you?']],
    defend: [['k phải {t}', 'not me'], ['nhầm r', 'wrong one'], ['{t} dân', 'villager here']],
    suspect: [['{n}. {w}', '{n}. {w}']],
    hunch: [['{n} á', '{n} maybe'], ['nghi {n}', 'eyeing {n}']],
    ack: [['ừ', 'k'], ['ờ', 'mm']],
    answer: [['chưa biết', 'dunno'], ['k chắc', 'not sure']],
    shout: [['{n}', '{n}']],
    keep: [['k đổi', 'nope, staying']],
    dawnDeath: [['{n}. haizz', 'damn. {n}']],
    noIdea: [['chưa có', 'nothing yet']],
  },
  nong: {
    called: [['gì, nói lẹ', 'what, spit it out'], ['sao {m}', 'what'], ['gì đó', 'what now']],
    proofWolf: [['{t} soi {n} ra sói đó, chốt đi', 'i checked {n}, wolf, lock it'], ['nói thẳng: {n} là sói, {t} soi rồi', 'straight up: {n} is a wolf, i checked'], ['tiên tri là {t}, {n} là sói, hết', 'i am the seer, {n} is a wolf, done']],
    proofGood: [['{t} soi {n} ra dân đó, đừng cãi', 'i checked {n}, villager, no arguing'], ['nói thẳng: {t} soi {n} ra dân rồi', 'straight up: i checked {n}, a villager'], ['tiên tri là {t}, soi {n} ra dân, hết', 'i am the seer, checked {n}: villager, done']],
    rule: [['luật đó: {w}', 'rule is: {w}']],
    admit: [['đoán đại đó, được chưa', 'its a guess, happy now']],
    pushedSnap: [['hỏi mãi, {t} nói rồi còn gì', 'how many times, i told you']],
    pushedLaugh: [['trời ơi tha {t} đi =))', 'omg leave me alone lol']],
    pushedDodge: [['thôi dẹp, nói chuyện khác đi', 'enough, next topic']],
    pushedAskBack: [['{m} giỏi thì nói xem nào', 'you tell me then']],
    defend: [['gì v trời, {t} dân mà', 'bro what, im village'], ['liên quan gì {t}', 'how is this on me'], ['nhầm người rồi đó', 'u got the wrong guy']],
    suspect: [['{t} nghi {n} đó, {w}', '{n}, straight up, {w}']],
    hunch: [['thấy {n} kỳ kỳ', '{n} is off']],
    ack: [['ừ', 'yeah yeah']],
    answer: [['sao {t} biết', 'how would i know'], ['hỏi gì khó v', 'idk man']],
    shout: [['{n} đi, khỏi bàn', '{n}. done talking']],
    keep: [['{t} k đổi đâu', 'not moving']],
    dawnDeath: [['trời, cắn {n} luôn', 'they really got {n}']],
    noIdea: [['biết ai đâu', 'how am i supposed to know']],
    smalltalk: [['chốt lẹ đi trời', 'can we hurry up']],
  },
  mem: {
    called: [['dạ', 'yes?'], ['{t} nghe nè', 'listening'], ['sao á', 'what is it']],
    proofWolf: [['{t} soi {n} ra sói thiệt mà', 'i really did check {n}, a wolf'], ['{n} là sói á, {t} soi rồi mà', '{n} is a wolf, i checked'], ['tin {t} đi, soi {n} ra sói đó', 'trust me, i checked {n}: wolf']],
    proofGood: [['{t} soi {n} ra dân thiệt mà', 'i really did check {n}, a villager'], ['{t} soi {n} rồi, ra dân á', 'i checked {n}, a villager'], ['tin {t} đi, soi {n} ra dân đó', 'trust me, i checked {n}: villager']],
    rule: [['nè {m}, {w} á', 'here you go: {w}']],
    admit: [['{t} đoán thôi á, đừng giận nha', 'just a guess, dont be mad']],
    pushedSnap: [['{t} nói rồi mà, sao hỏi hoài vậy', 'i already told you, why keep asking']],
    pushedLaugh: [['hihi {t} bí mất rồi', 'hehe i got nothing']],
    pushedDodge: [['thôi mình nói chuyện khác nha', 'can we talk about something else pls']],
    pushedAskBack: [['còn {m} thì thấy sao á', 'what about you though']],
    defend: [['ơ {t} hiền mà', 'noo i didnt do anything'], ['đừng mà, {t} dân á', 'pls no im just a villager'], ['huhu sao lại {t}', 'why me :(']],
    suspect: [['không biết nữa chứ {t} hơi nghi {n}, {w}', 'maybe {n}? {w}']],
    hunch: [['hay là {n}?', 'is it {n}? idk']],
    ack: [['dạ', 'ohh ok'], ['ừ á', 'mhm']],
    answer: [['{t} cũng không biết nữa', 'i really dont know :('], ['khó quá á', 'aaa idk']],
    shout: [['{t} chọn {n} á', 'going {n}, sorry']],
    keep: [['{t} giữ á nha', 'keeping mine, sorry']],
    dawnDeath: [['huhu {n} ơi', 'nooo {n}']],
    noIdea: [['{t} chưa dám nghi ai', 'i dont wanna guess yet']],
  },
  khia: {
    called: [['gì đây =))', 'what now lol'], ['kêu {t} chi', 'why call me'], ['nhớ {t} hả =))', 'miss me?']],
    proofWolf: [['soi {n} ra sói r, khỏi diễn', 'checked {n}: wolf, drop the act'], ['{n} sói nha, {t} soi tận mặt =))', '{n} is a wolf, saw it myself lol'], ['{t} tiên tri, {n} sói, cãi i', 'im seer, {n} wolf, argue']],
    proofGood: [['soi {n} ra dân r, đừng cãi =))', 'checked {n}: villager, no arguing'], ['{t} soi {n} tận mặt, ra dân nha', 'checked {n} myself: villager'], ['tiên tri {t} soi {n} ra dân, khỏi bàn', 'im seer, checked {n}: villager']],
    rule: [['nghe nè: {w}', 'listen up: {w}']],
    admit: [['bằng chứng là linh tính =))', 'my evidence is vibes lol']],
    pushedSnap: [['hỏi nữa tính phí á', 'next question costs money']],
    pushedLaugh: [['=)) bị hỏi cung hả trời', 'am i on trial lol']],
    pushedDodge: [['chuyện đó cũ rồi, có gì mới không', 'old news, got anything new']],
    pushedAskBack: [['hỏi {t} kỹ v, {m} tính gì đó =))', 'so keen, what are you up to lol']],
    defend: [['=)) chọn hay ghê', 'lol great pick guys'], ['{t} mà sói thì làng này xong lâu r', 'if i were a wolf yall be dead'], ['treo đi rồi tiếc', 'go on, cry later']],
    suspect: [['{n} diễn hơi sâu, {w}', 'nice act {n}, {w}']],
    hunch: [['{n} chứ ai =))', 'its {n} lol']],
    ack: [['oke oke', 'sure buddy'], ['nghe hay đó', 'uh huh']],
    answer: [['hỏi {t} thì {t} hỏi ai =))', 'why ask me lol']],
    shout: [['{n} lên thớt =))', '{n} ur up']],
    keep: [['k đổi nha =))', 'nah im good here']],
    dawnDeath: [['rip {n}, đi sớm quá', 'rip {n}, speedrun']],
    noIdea: [['đoán mò cả lũ =))', 'we are all guessing lol']],
    smalltalk: [['làng này diễn giỏi ghê', 'oscar for this whole village']],
  },
  ky: {
    called: [['Gì vậy {m}?', 'What is it?'], ['{t} đây', 'Here.'], ['{m} hỏi gì?', 'What do you want to ask?']],
    proofWolf: [['{t} nhắc lại: soi {n} ra sói', 'once more: i checked {n}, wolf'], ['kết quả soi của {t}: {n} là sói', 'my check: {n} is a wolf'], ['{t} là tiên tri, {n} là sói, soi rõ rồi', 'i am the seer, {n} is a wolf, checked']],
    proofGood: [['{t} nhắc lại: soi {n} ra dân', 'once more: i checked {n}, villager'], ['kết quả soi của {t}: {n} là dân', 'my check: {n} is a villager'], ['{t} là tiên tri, soi {n} ra dân rõ rồi', 'i am the seer, checked {n}: villager']],
    rule: [['Luật thế này: {w}.', 'The rule: {w}.']],
    admit: [['Nói thật là {t} đang đoán.', 'Honestly, it is a guess.']],
    pushedSnap: [['{t} trả lời rồi.', 'I have answered that.']],
    pushedLaugh: [['haha, {t} hết lý rồi.', 'haha, I am out of reasons.']],
    pushedDodge: [['Để đó đã, nói chuyện khác.', 'Leave it, next point.']],
    pushedAskBack: [['Còn {m} dựa vào đâu?', 'And what do you go on?']],
    defend: [['Khoan. {t} là dân, treo {t} là mất người.', 'Wait. I am village, you lose one.'], ['Lý do đâu mà chọn {t}?', 'On what, exactly?']],
    suspect: [['{t} nghi {n}: {w}.', '{n}. Reason: {w}.']],
    hunch: [['Tạm để ý {n}.', 'Watching {n} for now.']],
    ack: [['Ừ, ghi nhận.', 'Noted.']],
    answer: [['Chưa đủ để nói.', 'Too early to say.']],
    shout: [['{t} vote {n}.', 'My vote is {n}.']],
    keep: [['{t} giữ phiếu.', 'Staying put.']],
    dawnDeath: [['Mất {n} rồi.', 'We lost {n}.']],
    noIdea: [['Chưa có gì chắc cả.', 'Nothing solid yet.']],
  },
  nghi: {
    called: [['sao gọi {t}?', 'why call me?'], ['gì đó {m}?', 'what is it?'], ['kêu {t} chi v?', 'why are you calling me?']],
    proofWolf: [['sao còn nghi? {t} soi {n} ra sói mà', 'why still doubt? i checked {n}: wolf'], ['{n} là sói, {t} soi rồi, ai cãi hộ vậy', '{n} is a wolf, i checked, who is defending them'], ['hỏi thiệt, {t} soi {n} ra sói sao không tin', 'seriously, i checked {n}: wolf, why not believe']],
    proofGood: [['sao còn nghi? {t} soi {n} ra dân mà', 'why still doubt? i checked {n}: villager'], ['{t} soi {n} ra dân rồi, đừng nghi oan', 'i checked {n}, a villager, do not doubt it'], ['hỏi thiệt, {t} soi {n} ra dân rồi mà', 'seriously, i checked {n}: villager already']],
    rule: [['{w}. hỏi chi vậy?', '{w}. why do you ask?']],
    admit: [['chưa chắc gì đâu, {t} đoán thôi', 'nothing sure, only a guess']],
    pushedSnap: [['sao gặng {t} mãi thế?', 'why keep grilling me?']],
    pushedLaugh: [['=)) ép {t} dữ vậy, có ý gì', 'lol pushing hard, what for']],
    pushedDodge: [['bỏ chuyện đó đi, coi người khác kìa', 'drop that, watch the others']],
    pushedAskBack: [['{m} hỏi vậy là đang tính gì?', 'what are you getting at?']],
    defend: [['sao tự nhiên quay qua {t}?', 'why me all of a sudden?'], ['ai đẩy {t} v? để ý đó', 'who is pushing this? noted'], ['{t} dân. ai gấp thế', 'village. whats the rush']],
    suspect: [['để ý {n} nha, {w}', 'watch {n}, {w}']],
    hunch: [['{n} hơi lạ á', 'something up with {n}']],
    ack: [['ừm, để ý', 'hm. ok']],
    answer: [['sao hỏi {t}?', 'why are you asking me?'], ['chưa chắc, đừng tin ai vội', 'not sure, trust no one yet']],
    shout: [['{n}, thử xem sao', '{n}, lets see']],
    keep: [['{t} chưa bị thuyết đâu', 'still not convinced']],
    dawnDeath: [['cắn {n}… ai được lợi đây?', '{n}... so who gains?']],
    noIdea: [['ai {t} cũng nghi nửa nửa', 'i half suspect everyone']],
  },
};

export interface ScriptContext {
  persona: Persona;
  name?: string;
  why?: { vi: string; en: string };
  recent?: string[];
  rng?: () => number;
  /** Lines about "the first day" are not said on a later one. */
  day?: number;
  /** What this match has already heard: those lines and looks are not given again. */
  used?: string[];
  /** Votes are really on the speaker: only then may it speak of being piled on. */
  /** The moment the line is said in. */
  voting?: boolean;
  votesOnMe?: number;
  /** Nobody has died yet. */
  noDeath?: boolean;
  /** What is being answered reads as a question. */
  asked?: boolean;
  /** The speaker has already typed this reason. */
  told?: boolean;
}

/** Words for a face or a feeling: the first one is a player, the tenth is a machine. */
const GIAN = /gian (?:gian|lắm|từ trong)|mặt gian/u;
const NGO = /ngờ (?:ngợ|ngờ)/u;
export function looksIn(line: string): string[] {
  const low = line.toLowerCase();
  return [...(GIAN.test(low) ? ['look:gian'] : []), ...(NGO.test(low) ? ['look:ngờ'] : []), ...HUNCHES.filter(([vi]) => !GIAN.test(vi) && low.includes(vi)).map(([vi]) => `look:${vi}`)];
}
/** Lines that speak of votes on the speaker. */
/** A line said only when it is true. What the caller does not know counts as not so. */
const WHEN: Record<string, (c: ScriptContext) => boolean> = {
  'thôi bỏ qua đi, lo cái phiếu kìa': (c) => !!c.voting,
  '{n} đi, {w}': (c) => !!c.voting,
  'để ý {n} đi, {w}': (c) => c.voting === false,
  'biết gì đâu mà đoán': (c) => (c.day ?? 1) === 1,
  'nghe thêm đã': (c) => c.voting === false,
  'sắp hết giờ kìa': (c) => !!c.voting,
  'vote luôn đi': (c) => !!c.voting,
  '{t} nói r mà, {w}': (c) => !!c.told,
  'may quá, còn đủ cả làng': (c) => !!c.noDeath,
  'ai biết, coi phiếu đi': (c) => !!c.asked && !!c.voting,
  'chịu, {t} chưa biết luôn': (c) => !!c.asked,
  'là sao': (c) => !c.asked,
  'treo {t} phí phiếu á': (c) => !!c.voting && (c.votesOnMe ?? 0) > 0,
  'treo đi rồi tiếc': (c) => !!c.voting && (c.votesOnMe ?? 0) > 0,
  'dồn lẹ v, ai khơi đó': (c) => !!c.voting && (c.votesOnMe ?? 0) > 1,
  'treo đại 1 đứa đi': (c) => (c.day ?? 1) === 1 && c.voting === false,
  'ai có vai im nha': (c) => (c.day ?? 1) === 1 && c.voting === false,
  'ván này mấy sói v': (c) => (c.day ?? 1) === 1 && c.voting === false && !c.recent?.some((r) => /mấy sói|how many wolves/i.test(r)),
  '{t} dân nha khỏi soi': (c) => (c.day ?? 1) === 1 && c.voting === false,
  'buồn ngủ r, chốt lẹ đi': (c) => !!c.voting,
  'chốt lẹ đi trời': (c) => !!c.voting,
};

const IN_FULL: Record<string, string> = { r: 'rồi', k: 'không', ko: 'không', v: 'vậy', z: 'vậy', đc: 'được', mn: 'mọi người' };
const SOUTHERN: Record<string, string> = { chả: 'chẳng', thế: 'vậy', nhé: 'nha', đấy: 'đó' };
const swap = (s: string, words: Record<string, string>): string =>
  s.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${Object.keys(words).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), (w) => {
    const to = words[w.toLowerCase()];
    return w[0] === w[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to;
  });

/** A ready line the way this one would type it, the code's own reason in it included. */
function inMouth(line: string, persona: Persona, voice: Voice | undefined): string {
  let s = voice === 'ky' ? swap(line, IN_FULL) : line;
  if (/giọng (?:Nam|miền Tây)/u.test(persona.noi)) s = swap(s, SOUTHERN);
  if (!persona.tidy) return s;
  // who types with capitals does so here too
  return s.replace(/(^|[.!?…]\s+)(\p{Ll})/gu, (_, before: string, first: string) => before + first.toUpperCase());
}

const GRUNTS: readonly Intent[] = ['answer', 'ack', 'defend', 'whyRandom', 'noIdea', 'admit', 'pushedSnap', 'pushedLaugh', 'pushedDodge', 'pushedAskBack'];
/** A ready line that says nothing of what the speaker knows. */
export const isGrunt = (key: string): boolean => GRUNTS.some((i) => [POOLS[i], ...Object.values(VOICES).map((v) => v[i])].some((pool) => pool?.some(([vi]) => vi === key)));

/** A canned line of the pack or of the dead, as this one would type it. */
export const inVoice = (vi: string, name: string): string => {
  const persona = personaOf(name);
  return inMouth(toSelf(vi, persona.xung), persona, VOICE_OF[name]);
};

/** One canned line in this bot's voice, not one the table has just heard when there is any other. */
/** A turn that must not be silent: with every line used up, one not said lately is said again. */
export function scriptedAgain(intent: Intent, c: ScriptContext & { used: string[] }): Line | null {
  const fresh = scriptedLine(intent, c);
  if (fresh) return fresh;
  const old = scriptedLine(intent, { ...c, used: [] });
  return old && ({ ...old, again: true } as Line);
}

export function scriptedLine(intent: Intent, c: ScriptContext & { used: string[] }): Line | null;
export function scriptedLine(intent: Intent, c: ScriptContext): Line;
export function scriptedLine(intent: Intent, c: ScriptContext): Line | null {
  const rng = c.rng ?? Math.random;
  const fill = (s: string, lang: 'vi' | 'en') =>
    s
      .replace(/\{t\}/g, c.persona.xung)
      .replace(/\{m\}/g, c.persona.goi)
      .replace(/\{n\}/g, c.name ?? '?')
      .replace(/\{w\}/g, c.why ? (lang === 'vi' ? toSelf(c.why.vi, c.persona.xung) : c.why.en) : lang === 'vi' ? 'linh cảm thôi' : 'just a feeling');
  const fits = (vi: string) => ((c.day ?? 1) === 1 || !vi.includes('ngày đầu')) && (intent !== 'ack' || !c.asked) && (WHEN[vi]?.(c) ?? true) && !c.used?.includes(vi);
  const lines = (stock: Array<[string, string]>) =>
    stock
      .filter(([vi]) => fits(vi))
      .map(([vi, en]) => ({ vi: styleLine(inMouth(fill(vi, 'vi'), c.persona, name ? VOICE_OF[name] : undefined), c.persona, c.name ? [c.name] : []), en: fill(en, 'en'), key: vi }))
      .filter((l) => !looksIn(l.vi).some((k) => c.used?.includes(k)));
  // two lines in three in the speaker's own way, one from the common stock, so neither wears thin
  const name = Object.keys(PERSONAS).find((n) => PERSONAS[n] === c.persona);
  const mine = (name && VOICES[VOICE_OF[name]]?.[intent]) || [];
  const [first, second] = mine.length && rng() < 2 / 3 ? [mine, POOLS[intent]] : [POOLS[intent], mine];
  let all = lines(first);
  if (!all.length) all = lines(second);
  if (!all.length) return null;
  const recent = c.recent ?? [];
  const unsaid = (lines: string[]) => all.filter((l) => !lines.some((r) => r === l.vi || r === l.en));
  const fresh = unsaid(recent);
  // every one of a small pool was said lately: at least not the last two again
  const from = fresh.length ? fresh : unsaid(recent.slice(-2)).length ? unsaid(recent.slice(-2)) : all;
  return from[Math.floor(rng() * from.length) % from.length];
}

/** First impressions: a look or a feeling about a seat, never something it would have had to say or do. */
/** Words that carry no fact: who, how sure, what one does with a feeling. */
const NO_FACT = new Set('vẫn ấy cũng này kia cứ thấy kiểu hơi chả chẳng không k ko hiểu sao nổi đâu đó á thế vậy quá ghê luôn hoài lắm nhất nữa ông bà anh chị nó bả ổng mình t tui tao tớ em bạn mn cái con nên mà thì là và với có đang còn nhìn nghi ngờ ngợ khá chút đỉnh vote bỏ phiếu giữ chắc cho gì lần này đại bừa thôi ừ đâm từ trong i a the is it that of and so just me my him her them still keep vote on'.split(' '));

/**
 * A reason that is only a feeling the code dealt on day 1, or that feeling said again: nothing that happened is in it.
 * `names`: the players, who are not the fact.
 */
export function gutOnly(why: string, names: string[]): boolean {
  const skip = new Set(names.flatMap((n) => words(n.normalize('NFC'))));
  const said = words(why.normalize('NFC')).filter((w) => !skip.has(w));
  if (!said.length) return false;
  return HUNCHES.some((pair) =>
    pair.some((hunch) => {
      const core = [...new Set(words(hunch.normalize('NFC')).filter((w) => !NO_FACT.has(w)))];
      const hit = core.filter((w) => said.includes(w));
      if (core.length ? hit.length * 2 < core.length : !said.join(' ').includes(words(hunch).join(' '))) return false;
      return said.filter((w) => !core.includes(w) && !NO_FACT.has(w)).length <= (core.length ? 1 : 2);
    }),
  );
}

export const HUNCHES: ReadonlyArray<[string, string]> = [
  ['cứ thấy gian gian', 'seems shady'],
  ['đoán mò mà thấy hợp', 'a wild guess that fits'],
  ['cứ thấy cấn cấn', 'just rubs me wrong'],
  ['không tin được', 'dont buy it'],
  ['linh cảm không ưa', 'a bad feeling'],
  ['kiểu hơi đáng ngờ', 'a bit shifty'],
  ['hiền quá đâm nghi', 'so innocent it is suspicious'],
  ['kiểu đang giấu gì đó', 'seems to be hiding something'],
  ['cứ thấy không hợp cạ', 'we just do not click'],
  ['vibe hơi sai sai', 'the vibe is off'],
  ['tự dưng thấy ghét ghê', 'annoys me out of nowhere'],
  ['kiểu biết thừa mà giả ngơ', 'plays dumb but knows'],
  ['không yên tâm nổi', 'just not reassuring'],
  ['hiền kiểu diễn', 'nice in an acted way'],
  ['chắc đang tính gì đó', 'must be plotting something'],
  ['đánh cược vào linh cảm', 'betting on a hunch'],
  ['trực giác bảo vậy', 'my gut says so'],
  ['linh tính thế', 'just a hunch'],
  ['có mùi mờ ám', 'smells fishy'],
  ['gian từ trong trứng', 'born shady'],
  ['chả hiểu sao không ưa nổi', 'cannot say why, just no'],
  ['làm bộ ngây thơ', 'playing the innocent'],
  ['chắc có tật gì đó', 'has something to be guilty about'],
  ['giác quan thứ sáu mách vậy', 'my sixth sense says so'],
  ['thấy sao sao á', 'something feels weird'],
  ['cái nết hơi lươn', 'a bit slippery'],
  ['mùi drama đâu đây', 'smells like trouble'],
  ['thấy ngờ ngợ', 'something off'],
  ['chưa thấy yên tâm', 'not comfortable'],
];

