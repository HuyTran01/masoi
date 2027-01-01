// What a bot may remember of the public game. A model's sentence is checked clause by clause before it is said or
// kept in a head: a false one kept once is handed back to the bot as fact for the rest of the match.
// Public record only, never a role, so what gets dropped cannot differ with the cards.
import { parseClaim } from './claims.ts';
import { escapeRe } from './escapeRe.ts';

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export interface Recall {
  /** Seat id to full name. */
  ids: Map<string, string>;
  /** The night, or day, each dead one went; round N by night is found at the dawn of day N. */
  died: Map<string, { round: number; how?: string }>;
  /** Full names, and how each is typed (short and full), lower case. */
  who: Map<string, string>;
  self: string;
  day: number;
  /** [voter, voted, day]; day 0 = seen on the board, day not kept. */
  ballots: Array<[string, string, number]>;
  /** Days whose ballots are all on record. */
  closed: number[];
  /** What each claimed Seer has told. */
  claims: Array<{ by: string; about: string[] }>;
  /** Who has moved a ballot, today or before. */
  moved: Set<string>;
  /** Who has changed target twice or more, within a day or from one day to the next. */
  often?: Set<string>;
  /** Village lines of today per seat, when known. */
  talked?: Map<string, number>;
  /** No ballot has been cast today (left unset where today's ballots are not handed in). */
  open?: boolean;
  /** Everybody this head has ever held something against, when known. */
  doubted?: Set<string>;
  /** Somebody was spared by a day that ended with nobody hanged. */
  tied: boolean;
  /** Village lines, oldest first. */
  said: Array<[string, string]>;
  /** What this seat itself typed and has on the board, by seat: a name can be shared. */
  mine: { said: string[]; voted: string[] };
}

const L = '(?<![\\p{L}\\p{N}])';
const R = '(?![\\p{L}\\p{N}])';
const SELF = 't|tao|tui|tôi|mình|tớ|i|me';
const HE = 'nó|ổng|bả|hắn|ông ấy|bà ấy|he|she';
/** A wish, a condition, a "not", or a time still to come: nothing is being told. */
const UNSAID = new RegExp(`${L}(?:đừng|khoan|nếu|lỡ|giả sử|chưa|không|k|ko|chẳng|chả|sẽ|định|tính|chắc|mai|muốn|phải|nên|để|hay là|sợ|kẻo|coi chừng|if|will|would|should|not|never|don'?t|didn'?t|won'?t|haven'?t)${R}`, 'u');
/** The words after it make it a question or a request. */
const ASKED = /^(?:\s+\p{L}+){0,2}?\s+(?:đi|coi|thử|hả|à|không|ko|chưa|đâu|nhé)(?![\p{L}])|\?/u;
const bare = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const only1 = (who: string[]) => (new Set(who).size === 1 ? who[0] : undefined);

/** A reason about somebody may leave them out: "vote t hôm qua", "đổi phiếu hoài", "chết đêm đó". */
const NO_SUBJECT = /^((?:(?:mà|rồi|với lại|còn|lại|cứ|cũng)\s+)*)(?=(?:(?:đã |từng )?voted? (?:t|tui|mình|tớ|me)(?![\p{L}])|(?:hôm qua|bữa qua|ngày \d+) (?:đã |cũng |lại )?(?:vote|bỏ phiếu cho)|(?:đã|từng) (?:vote|bỏ phiếu cho)|đổi phiếu (?:hoài|nữa|riết|liên tục|miết|mãi|qua lại)|(?:(?:đã|mới|vừa) )?(?:khai|nhận) (?:là )?tiên tri|(?:(?:đã|bị) )?(?:chết|cắn) (?:trong )?đêm))/u;

const QUIET = /(?<![\p{L}])(?:im (?:quá|re|ru|ỉm|lặng|thin thít)|ít nói|chả nói gì|chẳng nói gì)(?![\p{L}])/u;
/** Words after "X nói" that say something about the talk and quote nothing. */
const NO_QUOTE = /^(?:vậy|thế|gì|đúng|sai|sao|rồi|mà|đó|chưa|nhiều|ít|hay|thật|thiệt|đi|nghe|có|là|cũng|lại|tui|t|mình|em|ông|bà|nó|ai|dối|láo|xạo|dai|quá|gắt|hợp|chuyện|trước|xong|vài|linh|hết|luôn)$/u;

/** `about`: the seat a reason is held against, when the text is one. */
function lie(clause: string, before: string, r: Recall, about?: string): boolean {
  const low = clause.normalize('NFC').toLowerCase();
  const held = about ? r.ids.get(about) : undefined;
  if (!held) return says(low, before, r);
  const as = (full: string) => [...r.who].find(([, n]) => n === full)?.[0];
  const m = NO_SUBJECT.exec(low);
  if (!m) return says(low, before, r, held);
  const put = (full: string) => `${m[1]}${as(full)} ${low.slice(m[1].length)}`;
  // "hôm qua vote Nam" may as well be the speaker's own ballot
  const mine = /^(?:(?:hôm qua|bữa qua|ngày \d+|đã|từng) )+(?:vote|bỏ phiếu cho) (?!(?:t|tui|mình|tớ)(?![\p{L}]))/u.test(low.slice(m[1].length));
  return says(put(held), before, r, held) && (!mine || says(put(r.self), before, r, held));
}

/** The clause says something about the game that did not happen. `before`: the line up to it, for "nó", "ổng". */
function says(low: string, before: string, r: Recall, held?: string): boolean {
  const names = [...r.who.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  if (!names) return false;
  // "nó", "ổng": the one person named before it; two names and nobody can tell which
  const named = (upTo: string) => [...upTo.matchAll(new RegExp(`${L}(${names})${R}`, 'gu'))].map((m) => r.who.get(m[1])!);
  const he = (at: number) => {
    const seen = named(before + low.slice(0, at));
    return seen.length ? only1(seen) : held;
  };
  const whom = (word: string, at: number): string | undefined =>
    r.who.get(word) ?? (new RegExp(`^(?:${SELF})$`).test(word) ? r.self : new RegExp(`^(?:${HE})$`).test(word) ? he(at) : undefined);
  // a question said to have been asked: the asker has to have one, naming the other or right after them
  const asked = (by: string, to: string) => {
    // (of the last ten lines: a question of a day ago is not the one meant)
    const late = r.said.slice(-10);
    return late.some(([a, t], i) => a === by && /\?|(?<![\p{L}])(?:hả|à|sao|gì|không|ko|chưa|hở|ai)(?![\p{L}])/iu.test(t) && ([...r.who].some(([as, full]) => full === to && bare(t).includes(bare(as))) || late.slice(Math.max(0, i - 2), i).some(([b]) => b === to)));
  };
  const mineAsk = new RegExp(`${L}(?:${SELF}|em)\\s+(?:(?:vừa|mới|có|đang)\\s+)?hỏi\\s+(?:(?:ông|bà|anh|chị|bạn)\\s+)?(${names})\\s+(?:đó|mà|rồi|á)${R}`, 'u').exec(low);
  if (mineAsk && !UNSAID.test(low.slice(0, mineAsk.index)) && !asked(r.self, r.who.get(mineAsk[1])!)) return true;
  const askMe = new RegExp(`${L}(${names})\\s+hỏi\\s+(?:${SELF}|em)\\s+(?:hả|à)${R}`, 'u').exec(low);
  if (askMe && r.who.get(askMe[1]) !== r.self && !asked(r.who.get(askMe[1])!, r.self)) return true;
  // a question tells nothing
  if (/(?:\?|(?<![\p{L}])(?:hả|à))\s*(?:=\)+)?[.!)]*\s*$/u.test(low)) return false;
  const day = /(?<![\p{L}])(?:ngày|day) (\d+)(?![\p{L}\p{N}])/u.exec(low);
  const on = day ? Number(day[1]) : /(?<![\p{L}])(?:hôm qua|bữa qua|yesterday)(?![\p{L}])/u.test(low) ? r.day - 1 : undefined;
  const times = /(?<![\p{L}\p{N}])(hai|ba|bốn|\d+) (?:lần|ngày liền|times)(?![\p{L}])|(?<![\p{L}])(twice)(?![\p{L}])/u.exec(low);
  const n = times ? (times[2] ? 2 : ({ hai: 2, ba: 3, bốn: 4 } as Record<string, number>)[times[1]] ?? Number(times[1])) : 0;

  // ballots: "<who> [ngày N] vote <whom>"
  const vote = new RegExp(`${L}(${names}|${SELF}|${HE})${R}((?:\\s+(?:đã|mới|vừa|cũng|lại|từng|có|toàn|cứ|hôm qua|hôm nay|bữa qua|ngày \\d+|yesterday|also|already|just|even|only))*)\\s+(?:vote|voted|bầu|bỏ phiếu cho|bỏ phiếu treo)(?:\\s+(?:treo|cho|for))?\\s+(?:(?:ông|bà|anh|chị|bạn|thằng|con)\\s+)?(${names}|${SELF}|em)${R}`, 'gu');
  for (const m of low.matchAll(vote)) {
    const lead = low.slice(0, m.index);
    if (UNSAID.test(lead) || UNSAID.test(m[2]) || ASKED.test(low.slice(m.index + m[0].length))) continue;
    const by = whom(m[1], m.index);
    const at = m[3] === 'em' ? undefined : whom(m[3], m.index + m[0].length - m[3].length);
    if (!by || !at || by === at) continue;
    // of itself with no day or count: what it is about to do, which the ballot checks hold already
    if (by === r.self && on === undefined && !n && !/(?<![\p{L}])(?:đã|rồi)(?![\p{L}])/u.test(low)) continue;
    const hits = r.ballots.filter(([a, b]) => a === by && b === at);
    if (on !== undefined && (on < 1 || on > r.day)) return true;
    if (on !== undefined && r.closed.includes(on) ? !hits.some((h) => h[2] === on) : !hits.length) return true;
    // a ballot with no day kept may stand for any one day
    if (n && new Set(hits.map((h) => h[2] || -1)).size < n) return true;
  }
  // "vote t hôm qua": whoever is meant, nobody may have
  const atMe = new RegExp(`${L}vote (?:${SELF}) (?:hôm qua|bữa qua|ngày (\\d+))${R}`, 'u').exec(low);
  if (atMe && !UNSAID.test(low.slice(0, atMe.index))) {
    const d = atMe[1] ? Number(atMe[1]) : r.day - 1;
    if (d < 1 || d > r.day || (r.closed.includes(d) && !r.ballots.some((b) => b[1] === r.self && b[2] === d))) return true;
  }
  // a ballot moved by somebody who never moved one; "hoài", "qua lại mãi" take two moves
  const moved = new RegExp(`${L}(${names}|${HE})${R}(?:\\s+(?:đã|mới|lại|cứ|toàn|đừng))*\\s+đổi phiếu(?:\\s+((?:qua lại )?(?:hoài|riết|liên tục|miết|mãi|suốt)|nữa|qua lại))${R}`, 'u').exec(low);
  if (moved) {
    const by = whom(moved[1], moved.index);
    if (by && !(!/hoài|riết|liên tục|miết|mãi|suốt/.test(moved[2]) || !r.often ? r.moved : r.often).has(by)) return true;
  }
  // nobody has voted today, so nobody "is voting" or has "jumped over to" anybody
  if (r.open && new RegExp(`${L}(?:đang vote|(?:nhảy|quay|chuyển) qua (?:dí|vote))\\s+(?:(?:ông|bà|anh|chị)\\s+)?(?:${names}|${SELF})${R}`, 'u').test(low) && !UNSAID.test(low)) return true;
  // picking on the quiet is never kept as a reason, true or not; said aloud it has to be true
  const quiet = QUIET.exec(low);
  if (quiet && !UNSAID.test(low.slice(0, quiet.index))) {
    if (held && !new RegExp(`${L}(?:${SELF})\\s+(?:\\p{L}+\\s+)?im${R}`, 'u').test(low)) return true;
    const who = new RegExp(`${L}(${names})${R}(?:\\s+(?!(?:${names})${R})\\p{L}+){0,2}?\\s+$`, 'u').exec(low.slice(0, quiet.index));
    if (who && (r.talked?.get(r.who.get(who[1])!) ?? 0) >= 3) return true;
  }
  const loud = new RegExp(`${L}(${names})(?:\\s+(?:với|và)\\s+(${names}))?\\s+(?:là\\s+)?(?:đang\\s+)?nói nhiều nhất${R}`, 'u').exec(low);
  if (loud && r.talked && !UNSAID.test(low.slice(0, loud.index))) {
    const second = [...r.talked.values()].sort((a, b) => b - a)[1] ?? 1;
    if ([loud[1], loud[2]].some((x) => x && (r.talked!.get(r.who.get(x)!) ?? 0) < second)) return true;
  }
  // "t vẫn ngờ X" from a head that never held anything against X
  const still = new RegExp(`${L}(?:${SELF}|em)\\s+(?:(?:vẫn|vẫn còn)\\s+(?:ngờ|nghi)|từ đầu (?:đã )?(?:ngờ|nghi))\\s+(${names})${R}`, 'u').exec(low) ?? new RegExp(`${L}(${names})\\s+(?:${SELF})\\s+vẫn (?:ngờ|nghi)${R}`, 'u').exec(low);
  if (still && r.doubted && !UNSAID.test(low.slice(0, still.index))) {
    const x = r.who.get(still[1])!;
    if (!r.doubted.has(x) && !r.ballots.some((b) => b[0] === r.self && b[1] === x) && !r.said.some(([a, t]) => a === r.self && [...r.who].some(([as, full]) => full === x && bare(t).includes(bare(as))))) return true;
  }
  // "X nói đại" when the words are somebody else's and X only ever asked about them
  const lent = new RegExp(`${L}(${names})${R}\\s+(?:nói|bảo|kêu)\\s+(\\p{L}+)(?=\\s+(?:á|hả)${R}|\\s*[,.!]|\\s*$)`, 'u').exec(low);
  if (lent && !NO_QUOTE.test(lent[2]) && !r.who.has(lent[2]) && !UNSAID.test(low.slice(0, lent.index))) {
    const x = r.who.get(lent[1])!;
    const had = (t: string) => ` ${bare(t)} `.includes(` nói ${lent[2]} `);
    if (x !== r.self && r.said.some(([a, t]) => a !== x && had(t)) && !r.said.some(([a, t]) => a === x && had(t) && !/\?|(?<![\p{L}])(?:sao|hả)(?![\p{L}])/iu.test(t))) return true;
  }
  // "em rút vì …" told as something done, by one whose ballot never moved; said while moving it, it is left alone
  const pulled = new RegExp(`${L}(?:${SELF}|em)\\s+(?:(?:đã|mới|vừa|có)\\s+)?(?:rút(?: phiếu)?|đổi phiếu)\\s+(?:vì|tại|do)${R}`, 'u').exec(low);
  if (pulled && !r.moved.has(r.self) && !UNSAID.test(low.slice(0, pulled.index)) && /(?<![\p{L}])(?:đã|mới|vừa|hồi nãy|lúc nãy|chớ|chứ)(?![\p{L}])/u.test(low)) return true;
  // a death told of the living, of the hanged as a night, or on another night than it was
  const dead = new RegExp(`(?:${L}(${names}|${HE})${R}\\s+|(?<=(?<![\\p{L}])rồi ))(?:(?:đã|mới|cũng)\\s+)?(?:chết|bị cắn|bị sói cắn)\\s+(?:(?:ngay|luôn|trong)\\s+)?đêm(?:\\s+(đó|qua|hôm qua|ngày (\\d+)))?`, 'u').exec(low);
  if (dead && !UNSAID.test(low.slice(0, dead.index))) {
    // "… rồi chết đêm đó": the one the sentence has been about
    const by = dead[1] ? whom(dead[1], dead.index) : he(dead.index);
    const told = [...`${before}${low}`.matchAll(/(?<![\p{L}])ngày (\d+)(?![\p{L}\p{N}])/gu)].map((x) => Number(x[1])).pop();
    const n = dead[3] ? Number(dead[3]) : dead[2] === 'đó' ? told : undefined;
    const nights = n !== undefined ? [n, n + 1] : dead[2] === 'qua' || dead[2] === 'hôm qua' ? [r.day] : undefined;
    const d = by ? r.died.get(by) : undefined;
    if (by && (!d || d.how === 'lynch' || d.how === 'day' || (nights && !nights.includes(d.round)))) return true;
  }
  // a claim nobody made
  const claimed = new RegExp(`${L}(${names}|${HE})${R}(?:\\s+(?:đã|mới|vừa|cũng))*\\s+(?:khai|nhận|claimed|claims)(?:\\s+(?:là|to be|the|a))*\\s+(?:tiên tri|seer)${R}`, 'u').exec(low);
  if (claimed && !UNSAID.test(low.slice(0, claimed.index))) {
    const by = whom(claimed[1], claimed.index);
    if (by && by !== r.self && !r.claims.some((c) => c.by === by) && !r.said.some(([a, t]) => a === by && /(?<![\p{L}])(?:soi|tiên tri|seer|checked)(?![\p{L}])/iu.test(t))) return true;
  }
  // "ngày 5 vote Đăng": nobody at all voted Đăng that day
  const dated = new RegExp(`${L}(?:ngày|day) (\\d+)\\s+(?:(?:${names}|${SELF}|${HE})\\s+)?(?:vote|voted|bầu)\\s+(${names})${R}`, 'u').exec(low);
  if (dated && !UNSAID.test(low.slice(0, dated.index)) && r.closed.includes(Number(dated[1])) && !r.ballots.some((b) => b[1] === r.who.get(dated[2]) && b[2] === Number(dated[1]))) return true;

  // a check is told only by somebody who claimed Seer, and only of whom it named
  const soi = new RegExp(`${L}(${names}|${HE})${R}(?:\\s+(?:đã|mới|vừa|cũng|đêm qua|hôm qua))*\\s+(?:soi|checked)\\s+(?:(?:trúng|ra|thấy|được)${R}(?:\\s+(${names}|${SELF}))?|(${names}|${SELF}))${R}`, 'gu');
  for (const m of low.matchAll(soi)) {
    if (UNSAID.test(low.slice(0, m.index)) || /\?|(?<![\p{L}])(?:ai|đi|coi|thử|chưa|không|ko|hả)(?![\p{L}])/u.test(low.slice(m.index + m[0].length))) continue;
    // "soi tui hoài" is picking on somebody, not a night check
    if (/^\s+(?:hoài|kỹ|miết|suốt|mãi|dữ|quá|wài)(?![\p{L}])/u.test(low.slice(m.index + m[0].length))) continue;
    const by = whom(m[1], m.index);
    if (!by || by === r.self) continue;
    const claim = r.claims.find((c) => c.by === by);
    // "vote Lan Anh vì Đăng soi trúng đó": the result meant is the one about Lan Anh
    const meant = !m[2] && !m[3] && /^\s*(?:vì|tại|do)(?![\p{L}])/u.test(low) ? new RegExp(`vote (${names})\\s*$`, 'u').exec(before.trimEnd())?.[1] : undefined;
    const about = whom(m[2] ?? m[3] ?? meant ?? '', m.index + m[0].length);
    const other = about && about !== by ? about : undefined;
    // the claim reader misses some wordings: a line of theirs about checking that name counts too
    const typed = r.said.some(([a, t]) => a === by && /(?<![\p{L}])(?:soi|tiên tri|seer|checked)(?![\p{L}])/iu.test(t) && (!other || [...r.who].some(([as, full]) => full === other && bare(t).includes(bare(as)))));
    if (!typed && (!claim || (other && !claim.about.includes(other)))) return true;
  }

  // "hòa nữa", "hòa mãi" when no day has ended without a hanging
  if (!r.tied && /(?<![\p{L}])(?:(?:hòa|hoà)(?: phiếu)? (?:nữa|mãi|hoài|hoài luôn)|lại (?:hòa|hoà)|(?:tied|a tie) again)(?![\p{L}])/u.test(low)) return true;

  // words put in another mouth that only the speaker has typed, or its own words denied
  const mine = r.mine.said.map(bare);
  const theirs = (them: string) => r.said.filter(([a]) => a === them).map(([, t]) => bare(t));
  // the words in order, at most two others between
  // (walked by hand: as a pattern, one word typed over and over backtracked for seconds)
  const holds = (q: string) => (t: string) => {
    const [first, ...rest] = q.split(' ');
    const w = t.split(' ');
    let at = new Set(w.flatMap((x, i) => (x === first ? [i] : [])));
    for (const x of rest) at = new Set([...at].flatMap((i) => [i + 1, i + 2, i + 3]).filter((i) => w[i] === x));
    return at.size > 0;
  };
  const only = (words: string, them?: string) => {
    const q = bare(words);
    if (q.length < 8 || !q.includes(' ')) return false;
    // "m" could be anyone: then it is who typed the words first
    if (!them) return r.said.find(([, t]) => holds(q)(bare(t)))?.[0] === r.self;
    return mine.some(holds(q)) && !theirs(them).some(holds(q));
  };
  const put = new RegExp(`${L}câu (.+?) (?:đó|đấy|kia)\\s+(m|mày|ông|bà|bạn|${names})${R}(?:\\s+(?:mới|vừa))?\\s+(?:nói|bảo)`, 'u').exec(low);
  if (put && only(put[1], r.who.get(put[2]))) return true;
  const quote = new RegExp(`${L}(m|mày|${names})${R}(?:\\s+(?:đã|mới|vừa|just|already))?\\s+(?:nói|bảo|kêu|said|says)(?:\\s+(?:là|that))?\\s+(.+)`, 'u').exec(low);
  const quoted = quote?.[2].replace(/\s+(?:mà|đó|kìa|á|hả|cơ)$/u, '') ?? '';
  // four words or more, and not "nói y chang Linh", which compares and quotes nothing
  if (quote && !UNSAID.test(low.slice(0, quote.index)) && bare(quoted).split(' ').length >= 4 && !/^(?:y chang|giống|như|vậy|thế)(?![\p{L}])/u.test(quoted) && only(quoted, r.who.get(quote[1]))) return true;
  // its own words or today's ballot denied
  if (deniesSelf(low, { own: r.mine.said, voted: r.mine.voted, names: [...new Set(r.who.values())] })) return true;
  return false;
}

// ("rút vì" is one thing said, so no cut there)
const CLAUSES = /(?<=[.!?…;,])\s+|\s+(?=(?:mà|nhưng|but)(?![\p{L}]))|(?<!rút|phiếu|lý|tự)\s+(?=(?:vì|tại|do)(?![\p{L}]))/u;

/** The line says something that did not happen. */
export function misremembers(text: string, r: Recall, about?: string): boolean {
  let before = '';
  for (const clause of text.split(CLAUSES)) {
    if (lie(clause, before, r, about)) return true;
    before += `${clause.toLowerCase()} `;
  }
  return false;
}

/** The text with its false clauses left out; '' when nothing true is left. */
export function keepTrue(text: string, r: Recall, about?: string): string {
  let before = '';
  const kept: string[] = [];
  for (const clause of text.split(CLAUSES)) {
    if (!lie(clause, before, r, about)) kept.push(clause);
    before += `${clause.toLowerCase()} `;
  }
  if (kept.length === text.split(CLAUSES).length) return text;
  // no "mà" or "but" left hanging where the false half was
  return kept.filter((c) => !/^(?:mà|nhưng|but)[,;.!]?$/iu.test(c)).join(' ').replace(/^(?:mà|nhưng|but)\s+/iu, '').replace(/[,;]\s*$/, '').trim();
}

/** The public half of the table, as dressView last saw it. */
export interface Known {
  names: Array<[string, string]>;
  rounds: Array<{ d: number; v: Array<[string, string]>; out: string | null }>;
  died?: Array<[string, number, string | undefined]>;
  talked?: Array<[string, number]>;
}

/** "Đổi phiếu hoài" needs two changes: each move inside a day, and each day that opens on another name than the last one closed on. */
function changers(rounds: Known['rounds'], switched: Array<{ day: number; by: string; from: string; to: string }>, day: number, today: Array<{ voterId: string; targetId: string }>, name: (id: string) => string): Set<string> {
  const times = new Map<string, number>();
  const last = new Map<string, string>();
  const days = [...rounds, { d: day, v: today.map((v): [string, string] => [v.voterId, v.targetId]) }].sort((a, b) => a.d - b.d);
  for (const r of days) {
    for (const [by, to] of r.v) {
      const moves = switched.filter((m) => m.day === r.d && m.by === by);
      const first = name(moves[0]?.from ?? to);
      const changed = moves.length + (first && last.get(by) && last.get(by) !== first ? 1 : 0);
      times.set(by, (times.get(by) ?? 0) + changed);
      if (name(to)) last.set(by, name(to));
    }
  }
  return new Set([...times].filter(([, n]) => n >= 2).map(([by]) => name(by)));
}

export function recallOf(
  o: { known?: Known; switched?: Array<{ day: number; by: string; from: string; to: string }>; cast?: Array<[string, string]>; claims?: Array<{ by: string; role: string; wolves: string[]; goods: string[] }> },
  self: string,
  day: number,
  short: (names: string[]) => Map<string, string>,
  now: { votes?: Array<{ voterId: string; targetId: string }>; said?: Array<{ senderId: string; text: string }>; doubted?: string[] } = {}
): Recall | undefined {
  if (!o.known) return undefined;
  const id = new Map(o.known.names);
  const name = (x: string) => id.get(x) ?? '';
  const who = new Map<string, string>();
  for (const [full, s] of short([...id.values()])) for (const typed of [full, s]) who.set(typed.normalize('NFC').toLowerCase(), full);
  const ballots: Recall['ballots'] = [];
  const add = (a: string, b: string, d: number) => name(a) && name(b) && ballots.push([name(a), name(b), d]);
  for (const r of o.known.rounds) for (const [a, b] of r.v) add(a, b, r.d);
  for (const m of o.switched ?? []) {
    add(m.by, m.from, m.day);
    add(m.by, m.to, m.day);
  }
  for (const v of now.votes ?? []) add(v.voterId, v.targetId, day);
  // the board as it was watched, day unkept
  const dated = new Set(ballots.map(([a, b]) => `${a}>${b}`));
  for (const [a, b] of o.cast ?? []) if (!dated.has(`${name(a)}>${name(b)}`)) add(a, b, 0);
  return {
    ids: id,
    died: new Map((o.known.died ?? []).map(([x, round, how]) => [name(x), { round, how }])),
    who,
    self: name(self),
    day,
    ballots,
    moved: new Set((o.switched ?? []).map((m) => name(m.by))),
    often: changers(o.known.rounds.filter((r) => r.d < day), o.switched ?? [], day, now.votes ?? [], name),
    talked: o.known.talked && new Map(o.known.talked.map(([x, n]) => [name(x), n])),
    open: now.votes && !now.votes.length && !(o.switched ?? []).some((m) => m.day === day),
    doubted: now.doubted && new Set(now.doubted.map(name)),
    closed: o.known.rounds.map((r) => r.d).filter((d) => d < day),
    claims: (o.claims ?? []).filter((c) => c.role === 'seer').map((c) => ({ by: name(c.by), about: [...c.wolves, ...c.goods].map(name) })),
    tied: o.known.rounds.some((r) => r.d < day && !r.out),
    said: (now.said ?? []).map((c) => [name(c.senderId), c.text]),
    mine: {
      said: (now.said ?? []).filter((c) => c.senderId === self).map((c) => c.text),
      voted: (now.votes ?? []).filter((v) => v.voterId === self).map((v) => name(v.targetId)).filter(Boolean),
    },
  };
}

/** What one may deny having done at the table. */
const DEEDS = new Set(['nói', 'hỏi', 'nghi', 'kêu', 'bảo', 'vote']);
const I_SAY = new Set(['t', 'tui', 'tao', 'mình', 'em', 'tớ', 'tôi']);
const YOU = new Set(['m', 'mày', 'ông', 'bà', 'bạn', 'anh', 'chị', 'cậu', 'em']);
const LEAD_IN = new Set(['có', 'đâu', 'chưa', 'hề', 'đã', 'mới', 'mà', 'ơ', 'ủa', 'ê', 'thì', 'ừ', 'ờ', 'là', 'nè', 'á', 'nha']);
const EMPTY = new Set('gì ai đâu hết mà á ha nha nhé đó thế v vậy z hả hồi nào ta cả hề có chứ đã rồi oan'.split(' '));
const ACCUSING = /(?<!\p{L})(?:nghi(?! ai)|vote|treo|sói|sus|lạ|kỳ|láo|gắt|ngờ|mờ ám|đáng|giả|dồn|cà)(?!\p{L})/u;
const NEGATED = /(?<!\p{L})(?:đâu|không|k|ko|hông|chưa|chẳng|chả)(?!\p{L})/u;
const QUESTIONING = /\?|(?<!\p{L})(?:sao|hả|chưa|gì|ai|à|ta)(?!\p{L})/u;

/**
 * "t có nghi mày đâu" from a bot that did: the line it typed, or the ballot, that the denial goes against (null: the
 * denial stands, or there is none). `own`: what it typed today; `voted`: whom its ballot is on; `to`: who it answers.
 * ponytail: the speech verbs and the ballot only; "t có giả ngơ đâu" denies being something, which no record settles.
 */
export function deniesSelf(line: string, o: { own: string[]; voted: string[]; to?: string; names: string[] }): string | null {
  const low = (s: string) => s.normalize('NFC').toLowerCase();
  const tail = (n: string) => low(n).split(' ').pop()!;
  const ballot = (at?: string) => (at ? o.voted.find((v) => low(v) === low(at)) : o.voted[0]);
  // what it put in quote marks is somebody else's words, not its own claim
  // and a line telling somebody "m nói" that, is about their words
  const claimed = (x: string) => (/(?<!\p{L})(?:m|mày|ông|bà|bạn) (?:mới |vừa )?(?:nói|bảo|kêu) (?:mà|đó|á)(?!\p{L})/u.test(low(x)) ? '' : low(x).replace(/["“][^"“”]*["”]/g, ' '));
  for (const clause of low(line).split(/[,.!?…]+/)) {
    const w = words(clause);
    const never = w.indexOf('nào') > 0 && w[w.indexOf('nào') - 1] === 'hồi';
    const notYet = /(?<!\p{L})chưa (?:hề )?vote(?!\p{L})/u.test(clause);
    if (!w.includes('đâu') && !never && !notYet) continue;
    // "chứ đâu" and "đâu có sai" say yes, I did
    if (/(?<!\p{L})(?:chứ đâu|đâu (?:có )?(?:gì )?sai)(?!\p{L})/u.test(clause)) continue;
    for (let i = w.length - 1; i >= 0; i--) {
      if (!DEEDS.has(w[i])) continue;
      // whose deed: "chứ có …" and a bare start are the speaker's own; "ông có hỏi gì đâu" is not
      let j = i - 1;
      while (j >= 0 && LEAD_IN.has(w[j])) j--;
      if (j >= 0 && !I_SAY.has(w[j]) && !w.slice(j, i).includes('chứ') && w[j] !== 'chứ') continue;
      const after = w.slice(i + 1).filter((x) => !EMPTY.has(x));
      const named = o.names.find((n) => after.includes(tail(n)));
      const pointed = !named && after.some((x) => YOU.has(x) && !(x === 'em' && w[j] === 'em'));
      // "mày" with nobody to point it at: nothing can be told
      if (pointed && !o.to) return null;
      const at = named ?? (pointed ? o.to : undefined);
      if (w[i] === 'vote') {
        const cast = ballot(at);
        return cast && (at || !after.length || notYet) ? `vote ${cast}` : null;
      }
      if (notYet) return null;
      if (w[i] === 'hỏi') return o.own.find((x) => QUESTIONING.test(claimed(x)) && (!named || claimed(x).includes(tail(named)))) ?? null;
      if (w[i] === 'nghi') {
        const cast = ballot(at);
        if (cast && at) return `vote ${cast}`;
        const aimed = (x: string) => !at || words(x).includes(tail(at)) || (pointed && words(x).some((y) => YOU.has(y) && y !== 'em'));
        return o.own.find((x) => ACCUSING.test(claimed(x)) && !NEGATED.test(claimed(x)) && aimed(claimed(x))) ?? null;
      }
      const said = after.filter((x) => !YOU.has(x) && !I_SAY.has(x));
      return (said.length ? o.own.find((x) => !NEGATED.test(claimed(x)) && said.every((y) => words(claimed(x)).includes(y))) : undefined) ?? null;
    }
  }
  return null;
}
