// Whom a person's line is put to, as against whom it only talks about. Pure text: it never sees a role.
// ponytail: word lists over clauses, checked on the 137 lines real matches hold; a line it cannot read names nobody,
// and the table then answers as before.
import { escapeRe } from './escapeRe.ts';
import { shortNames } from './botVoice.ts';

export interface Asked<S> {
  seat: S;
  /** The words of the line that are put to this seat. */
  part: string;
}

const w = (words: string) => `(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`;
const re = (source: string) => new RegExp(source, 'iu');
const ME = 't|tui|tao|mình|minh|tớ|em|me';
// "soi X", "nghi X", "sao lại X": the line is about X, it is not put to X
const ABOUT = re(`${w('soi|nghi|ngờ|ngo|vote|voting|voted|bầu|bau|treo|chốt|chot|dồn|don|dí|bênh|benh|tin|tha|bỏ|bo|chọn|chon|theo|chỉ|chi|thấy|thay|mặt|chuyển|chuyen|qua lại|của|cua|lại|why|kệ|on|about|suspect|trust|hang|lynch|defend|checked')}(?:\\s+(?:ông|bà|anh|chị|bạn|con|thằng|đứa|phiếu))?\\s*$`);
// "phước bảo my chỉ bậy": what somebody else is quoted as saying
const QUOTING = re(`${w('bảo|bao|nói|noi|kêu|keu|khai|said|says')}\\s*$`);
// "bảo làm gì lạ?": what did X do
const DID = re(`^\\s*làm (?:cái )?gì (?:lạ|đáng|sai|mờ)`);
// "khôi nghi bạn": said to somebody else, about Khôi
const AT_YOU = re(`^\\s*(?:nghi|ngờ|vote|dồn|dí|treo|chỉ|bênh)\\s+(?:bạn|m|mày|u|you)(?![\\p{L}])`);
// "bảo" written small is also "told": after a name or "còn", or before "t", it is that word
const TOLD_BEFORE = /(?:còn|lại|cứ|nó)\s+$/iu;
const TOLD_AFTER = /^\s+(?:t|tui|tao|mình|là|rằng)(?![\p{L}])/iu;
// "vy còn bảo tui nghe gì đâu": what Vy said, passed on
const HAD_SAID = re(`^\\s*(?:(?:còn|lại|cũng|mới|vừa|cứ)\\s+)?(?:bảo|kêu)\\s+(?:t|tui|tao|mình)(?![\\p{L}])`);
// "nãy kiệt bảo my là sói": a story about what was said
const EARLIER = /(?<![\p{L}])(?:nãy|hôm qua|bữa qua)\s+$/iu;
const SAID_THAT = /^\s+(?:bảo|kêu|nói)(?![\p{L}])/iu;
// "mọi người nghe Kiệt nói chưa": put to everybody
const TO_ALL = /^\s*(?:mọi người|mn|ae|cả làng|các bạn)(?![\p{L}])/iu;
// "…, ai thấy gì thì nói lẹ": what follows is for whoever
const OPEN = re(`^\\s*${w('ai (?:thấy|có|biết)|mọi người|mn|ae|cả làng|đứa nào')}`);
// "cho t hỏi Trâm"
const ASKING_THEM = re(`${w('hỏi|ask')}\\s*$`);
// "My, t nghi Phước, bà thấy sao": called first, asked further on
const YOU_LATER = re(`${w('bà|ông|m|mày|bạn|cậu')}\\s+(?:thấy|nghĩ|nói|sao|nghi)`);
// "nam oan t", "trâm nghi t": put to whoever is doing it
const AT_ME = re(`^\\s*(?:oan|cấn|can|nghi|ngờ|vote|dồn|dí|treo|chỉ)\\s+(?:${ME})(?![\\p{L}])`);
const CALLED = re(`^\\s*(?:ơi|oi)(?![\\p{L}])`);
// a request, or words that only fit somebody being spoken to
const REQUEST = re(
  `${w('khai')}[^,.!?]{0,20}${w('đi|coi|lẹ')}|${w('đi|di|coi|xem|nha|nhé|thử|đừng|pls|please|say|tell|explain')}(?=\\s*(?:$|[,.!?…=):]|\\p{Extended_Pictographic}|${w('chứ|chu|em|nè|k|ko|rồi|roi')}))|${w('nói|noi|giải thích|giai thich|trả lời|tra loi|đưa|dua')}[^,.!?]{0,30}${w('đi|di|coi|xem')}|${w('đừng|cho (?:t|tui|tao|mình) |giùm|giúp|say smth|u|ur|bạn|cậu')}`
);
const QUESTION = re(`[?？]|${w('sao|gì|đâu|nào|hả|ai|why|what|how')}|${w('không|ko|k|chưa|chua|v|z|vậy|thế|ta|đấy|đó|à')}[\\s.!…=):]*$`);
// the speaker back to talking of themself
const SELF = re(`^\\s*(?:(?:nên|mà|nhưng|còn|thì|chứ)\\s+)?(?:t|tui|tao|mình)(?![\\p{L}])`);
const JOIN = re(`^\\s*(?:với|và|voi|va|and|&|,)?\\s*$`);
// "còn X", "X nữa", "ông X": nothing but the call itself
const BARE = re(`^\\s*(?:(?:ê|ơ|alo|ok|oke|này|còn|mà|vậy|thế|giờ|rồi|ông|bà|anh|chị|bạn|với|và)\\s*)*(?:\\s*(?:nữa|thì sao|thì|cũng))?\\s*$`);

interface Mention<S> {
  seat: S;
  from: number;
  to: number;
}

const unaccented = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

/** Every place a seat is named, two-letter given names typed small included ("my giải thích đi"). */
function mentions<S extends { name: string }>(typed: string, seats: S[]): Array<Mention<S>> {
  let low = typed.toLowerCase();
  const plain = unaccented(low) === low;
  const all = seats.map((s) => s.name);
  const short = shortNames(all);
  const owners = new Map<string, S[]>();
  for (const s of seats) {
    const full = s.name.normalize('NFC').toLowerCase();
    const parts = full.split(/\s+/);
    const forms = new Set([full, short.get(s.name)!.toLowerCase(), ...(parts.length > 1 && parts[parts.length - 1].length >= 2 ? [parts[parts.length - 1]] : [])]);
    for (const f of forms) for (const form of new Set([f, plain || f.includes(' ') ? unaccented(f) : f])) owners.set(form, [...(owners.get(form) ?? []), s]);
  }
  const found: Array<Mention<S>> = [];
  for (const [form, who] of [...owners].sort((a, b) => b[0].length - a[0].length)) {
    const esc = escapeRe(form);
    low = low.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'gu'), (hit, at: number) => {
      // "anh" written small is the pronoun; a name two seats share names nobody
      if ((hit === 'anh' || hit === 'em') && typed[at] === hit[0]) return hit;
      if (hit === 'bảo' && typed[at] === hit[0] && (TOLD_BEFORE.test(typed.slice(0, at)) || TOLD_AFTER.test(typed.slice(at + hit.length)) || found.some((m) => m.to < at && !typed.slice(m.to, at).trim()))) return hit;
      if (who.length === 1) found.push({ seat: who[0], from: at, to: at + hit.length });
      return ' '.repeat(hit.length);
    });
  }
  return found.sort((a, b) => a.from - b.from);
}

/**
 * The seats a line is put to, the one to speak first leading: called outright, then asked for something, and of equals
 * the one asked last. Empty when it asks nobody by name.
 */
export function askedSeats<S extends { name: string }>(text: string, seats: S[]): Array<Asked<S>> {
  const typed = text.normalize('NFC');
  const named = mentions(typed, seats);
  if (!named.length) return [];
  const found = new Map<S, { score: number; at: number; parts: Set<number> }>();
  const sentences: Array<[number, number]> = [];
  for (const m of typed.matchAll(/[^.!?…;\n]+(?:[.!?…;\n]+|$)/gu)) sentences.push([m.index, m.index + m[0].length]);
  sentences.forEach(([start, end], n) => {
    const clauses: Array<[number, number]> = [];
    for (const m of typed.slice(start, end).matchAll(/[^,:]+(?:[,:]|$)/gu)) clauses.push([start + m.index, start + m.index + m[0].length]);
    // names said together ("huy với kiệt") are one, placed by the first and read on from the last
    const here = named.filter((m) => m.from >= start && m.to <= end);
    const groups: Array<{ who: S[]; from: number; to: number }> = [];
    for (const m of here) {
      const g = groups[groups.length - 1];
      if (g && JOIN.test(typed.slice(g.to, m.from))) g.who.push(m.seat), (g.to = m.to);
      else groups.push({ who: [m.seat], from: m.from, to: m.to });
    }
    const clauseOf = (at: number) => clauses.findIndex(([a, b]) => at >= a && at < b);
    const talkedOf = new Set<S>();
    const read = groups.map((g) => {
      const c = clauseOf(g.from);
      const before = typed.slice(clauses[c]?.[0] ?? start, g.from);
      const last = clauses[clauseOf(g.to - 1)];
      const after = typed.slice(g.to, last?.[1] ?? end).replace(/[,:]$/, '');
      const calledOut = CALLED.test(after) || AT_ME.test(after);
      // "… soi kiệt mà kiệt cãi liền": the one just talked of, still being talked of
      const again = g.who.every((s) => talkedOf.has(s)) && /(?<![\p{L}])(?:mà|thì)\s*$/iu.test(before);
      const about = !calledOut && (AT_YOU.test(after) || HAD_SAID.test(after) || TO_ALL.test(before) || (EARLIER.test(before) && SAID_THAT.test(after)) || ABOUT.test(before) || (QUOTING.test(before) && named.some((x) => x.to <= g.from && x.from >= start)) || DID.test(after) || again);
      if (about) g.who.forEach((s) => talkedOf.add(s));
      return { ...g, c: clauseOf(g.to - 1), before, after, calledOut, about };
    });
    for (const g of read) {
      if (g.about) continue;
      // what follows up to the next one spoken of in their own right, or the speaker turning to themself
      let stop = g.c + 1;
      while (stop < clauses.length && !read.some((o) => !o.about && o.from >= clauses[stop][0] && o.from < clauses[stop][1]) && !SELF.test(typed.slice(...clauses[stop])) && !OPEN.test(typed.slice(...clauses[stop]))) stop++;
      const window = typed.slice(g.to, clauses[stop - 1]?.[1] ?? end);
      // "nhìn … hả trâm": the name after the question it goes with
      const tail = QUESTION.test(g.before) && /^[\s\p{Extended_Pictographic}?!.…=):]*(?:$|vậy|v )/u.test(g.after);
      const rest = typed.slice(g.to, end);
      // "nói thật đi Kiệt": the request first, then whom it is for
      const called = REQUEST.test(g.before) && /^[\s\p{Extended_Pictographic}?!.…=):]*$/u.test(g.after);
      const later = BARE.test(g.before) && ((BARE.test(g.after) && REQUEST.test(rest)) || (/^\s*,/.test(rest) && YOU_LATER.test(rest)));
      const score = g.calledOut ? 3 : REQUEST.test(window) || ASKING_THEM.test(g.before) || called || later ? 2 : QUESTION.test(window) || tail ? 1 : 0;
      if (!score) continue;
      for (const [i, s] of g.who.entries()) {
        const had = found.get(s);
        found.set(s, { score: Math.max(score, had?.score ?? 0), at: g.from + i, parts: (had?.parts ?? new Set()).add(n) });
      }
    }
  });
  return [...found]
    .sort((a, b) => b[1].score - a[1].score || b[1].at - a[1].at)
    .map(([seat, f]) => ({ seat, part: [...f.parts].map((n) => typed.slice(...sentences[n]).trim()).join(' ') }));
}

// what may go with a name and still only call somebody, marks off
const CALLING = new Set('oi e alo nay ne o a ha hey yo hi ong ba anh chi ban em cau m may dau'.split(' '));
// the same, as typed with marks: "né", "bắn", "đau" and "may" only look like them with the marks off
const CALLING_MARKED = new Set('ơi oi ê e alo này nè ơ à ạ hả ha hey yo hi ông bà anh chị bạn em cậu m mày đâu'.split(' '));

/** "Kiệt", "Kiệt ơi", "ê Kiệt", "@Kiệt", "kiet oi": this name and a call, nothing asked or said about them. */
export function bareCall(text: string, name: string, names: string[]): boolean {
  const plain = (s: string) => unaccented(s.normalize('NFC').toLowerCase()).replace(/(\p{L})\1{2,}/gu, '$1').split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
  let rest = ` ${plain(text)} `;
  let called = false;
  for (const form of [name, shortNames(names).get(name) ?? name].map(plain))
    while (rest.includes(` ${form} `)) (rest = rest.replace(` ${form} `, ' ')), (called = true);
  if (!called || !rest.split(' ').every((w) => !w || CALLING.has(w))) return false;
  const low = text.normalize('NFC').toLowerCase().replace(/(\p{L})\1{2,}/gu, '$1');
  const named = new Set(plain(name).split(' '));
  return unaccented(low) === low || (low.match(/[\p{L}\p{N}]+/gu) ?? []).every((w) => named.has(unaccented(w)) || CALLING_MARKED.has(w));
}

/** A name in a line is not a question ("… dân hay sói đó Vy."): it has to ask, or tell them to speak up. */
export const ASKS_THEM = /[?？]|(?<![\p{L}])(?:sao|gì|nào|đâu|ai|hả|why|what|who)(?![\p{L}])|(?<![\p{L}])(?:không|ko|k|chưa|à|vậy|thế|v|z)[\s.!…=):]*$|(?<![\p{L}])(?:nói|giải thích|trả lời)[^,.!?]{0,20}(?<![\p{L}])(?:đi|coi)(?![\p{L}])/iu;
