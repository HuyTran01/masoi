// What a village line claims: the speaker's own role, and whom a Seer says they checked. Reads how people really type
// ("t là tt, Kiệt sói", "khoi la soi", "Kiệt ơi, t soi Khôi ra sói"): one clause at a time, one target per wolf word.
import { escapeRe } from './escapeRe.ts';
import { namedSeats } from './autoGM.ts';
import { presentChat } from './oldFriends.ts';
import type { RoleId } from '../types/game.ts';

export interface ClaimRead {
  role?: RoleId;
  wolves: string[];
  goods: string[];
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/’/g, "'");
const WORD = (alt: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, 'u');

// ---------- "I am X" (read with tones removed and full names blanked) ----------

const ME = '(?:t|toi|tui|tao|tau|to|minh|mk|mik|em|anh|chi)';
const FILL = '(?:(?:moi|chinh|len|xin|cung|that|thiet|noi that|day|nay|thi)\\s+)*';
const ROLE = 'tien tri|seer|phu thuy|witch|bao ve|bodyguard|tho san|hunter|gia lang|elder|than tinh yeu|cupid';
/** Roles that need no "là": "t tiên tri nè". Not "bảo vệ", which is also a verb ("t bảo vệ Kiệt"). */
const BARE = 'tien tri|seer|phu thuy|witch|tho san|hunter';
const CLAIMS = [
  new RegExp(`\\b${ME}\\s+${FILL}(?:la|nhan(?:\\s+vai)?|khai(?:\\s+la)?)\\s+(?:vai\\s+)?(${ROLE}|tt)\\b`),
  new RegExp(`\\b${ME}\\s+${FILL}(${BARE})\\b`),
  new RegExp(`^\\s*(${BARE})\\s+(?:day|ne|nha|here)\\b`),
  new RegExp(`\\b(?:i am|i'm|im|claiming|stepping up as)\\s+(?:the\\s+|a\\s+)?(?:real\\s+)?(${ROLE})\\b`),
];
const ROLE_ID: Record<string, RoleId> = {
  'tien tri': 'seer', tt: 'seer', seer: 'seer', 'phu thuy': 'witch', witch: 'witch', 'bao ve': 'bodyguard', bodyguard: 'bodyguard',
  'tho san': 'hunter', hunter: 'hunter', 'gia lang': 'elder', elder: 'elder', 'than tinh yeu': 'cupid', cupid: 'cupid',
};
// Many given names read like "I" (Minh/mình, Anh/anh, Chi/chị, Em/em; Ánh with the tones gone), and a claim wrongly
// pinned on somebody is worse than one missed: in doubt the word is that person, not the speaker.
/** What "I" folds to (the words CLAIMS and I_CHECKED match), and the ways it is really spelled. */
const I_FOLDED = new Set(['t', 'toi', 'tui', 'tao', 'tau', 'to', 'minh', 'mk', 'mik', 'em', 'anh', 'chi']);
const I_SPELT = new Set(['t', 'toi', 'tôi', 'tui', 'tao', 'tau', 'to', 'tớ', 'minh', 'mình', 'mk', 'mik', 'em', 'anh', 'chi', 'chị']);
/** No name is spelled this way. */
const ONLY_I = new Set(['tôi', 'tớ', 'mình', 'chị']);
/** "I" only when a whole line is typed without tones. */
const TONELESS_I = new Set(['toi', 'to', 'minh', 'chi']);
/** What may stand between "I" and the role (FILL), folded: a name can fold to one (Cưng/cũng). */
const FILL_FOLDED = new Set(['moi', 'chinh', 'len', 'xin', 'cung', 'that', 'thiet', 'day', 'nay', 'thi']);
const CALLED = /(?<![\p{L}\p{N}])(?:với|voi|và|va|ê|e|tin|ông|ong|bà|ba|anh|chị|chi|bạn|ban|thằng|thang|con)\s+$/iu;
const TALKED_OF = /(?<![\p{L}\p{N}])(?:kìa|kia|hả|ha|rồi|roi|đó|do)(?![\p{L}\p{N}])/iu;
/** "Huy với em", "Kiệt và tui": two people. */
const JOINED = /(?<![\p{L}\p{N}])(?:với|voi|và|va|lẫn|and|&|\+)\s*$/u;

/** The line with every word that only looks like "I" struck out, same length. `players` are the seats at the table. */
export function selfOnly(text: string, senderId: string, players: Array<{ id: string; name?: string }>): string {
  const typed = text.normalize('NFC');
  const plain = fold(typed.toLowerCase()) === typed.toLowerCase();
  // your own name is still you
  const spelt = new Set(players.filter((p) => p.id !== senderId).flatMap((p) => (p.name ?? '').replace(/\s*\(bot\)\s*$/i, '').normalize('NFC').toLowerCase().split(/\s+/)));
  const names = new Set([...spelt].map(fold));
  return typed.replace(/[\p{L}\p{M}]+/gu, (word, at: number) => {
    const low = word.toLowerCase();
    const key = fold(low);
    if (!I_FOLDED.has(key)) return FILL_FOLDED.has(key) && word[0] !== low[0] && spelt.has(low) ? '§'.repeat(word.length) : word;
    const somebody =
      !I_SPELT.has(low) || // "ảnh", "tới", "Ánh": another word altogether
      (names.has(key) &&
        !ONLY_I.has(low) &&
        (word[0] !== low[0] || // written as a name
          (!plain && TONELESS_I.has(low)) ||
          CALLED.test(typed.slice(0, at)) ||
          TALKED_OF.test(typed.slice(at + word.length).split(/[.,!?;\n]/)[0])));
    return somebody ? '§'.repeat(word.length) : word;
  });
}

/** "t soi ..." said by somebody who never named a role is still a Seer speaking. Not "anh soi", "chị soi": those are "you". */
const I_CHECKED = /\b(?:(?:t|toi|tui|tao|tau|to|minh|mk|mik|em)\s+(?:(?:vua|moi|da|cung)\s+)*(?:soi|checked)|i (?:checked|inspected))\b/;

// ---------- clauses ----------

const CHECKS = /\b(?:soi|checked|check|inspected|vouch)\b/;
/** A clause that asks or supposes states nothing. */
const SUPPOSES = /^\s*(?:ai|neu|lo|gia su|if|who)\b/;
const ASKS = WORD('à|hả|hông|ko|không|k|chăng|ha');
/** Particles that may trail a question ("thiệt hả ạ", "sói hả anh"). */
const TAIL = /[\s,]+(?:ạ|á|a|vậy|vay|v|nhỉ|thế|anh|chị|em|ông|bà|mn)$/u;
function asks(sentence: string): boolean {
  if (sentence.trim().endsWith('?')) return true;
  let s = sentence.replace(/[.!…\s]+$/u, '');
  while (TAIL.test(s)) s = s.replace(TAIL, '');
  return new RegExp(`${ASKS.source}$`, 'u').test(s);
}

const WOLF = WORD('sói|wolf|werewolf');
/** Typed without tones, "soi" is the Seer's verb too: only "ra soi", "la soi", or a name then "soi" call a wolf. */
const PLAIN_WOLF = /(?<![\p{L}\p{N}])(?:(?:ra|la|ma|con)\s+soi|wolf|werewolf)(?![\p{L}\p{N}])/u;
const PLAIN_TAIL = /\s+soi(?:\s+(?:do|day|ne|nha|that|roi|luon|a))*\s*$/u;
const NOT = '(?:không|ko|k|hông|chẳng|chả|chưa|khong|hong|chang|cha|not|isn\'t|is not)';
const NOT_WOLF = new RegExp(`(?<![\\p{L}\\p{N}])${NOT}\\s+(?:phải\\s+|phai\\s+)?(?:là\\s+|la\\s+)?(?:(?:ma|con|a)\\s+)*(?:sói|soi|wolf|werewolf)(?![\\p{L}\\p{N}])`, 'u');
const GOOD = WORD('dân|dan|người tốt|nguoi tot|sạch|sach|villager|clean|good');
const NOT_GOOD = new RegExp(`(?<![\\p{L}\\p{N}])${NOT}\\s+(?:phải\\s+|phai\\s+)?(?:là\\s+|la\\s+)?(?:dân|dan|người tốt|good|clean)`, 'u');
const REPORTS = 'bảo|nói|kêu|nghi|tố|khai|bao|noi|keu|said|says|thinks';

/** Reads names out of a piece of a line, in the line's own tone-less or toned writing. */
function reader(players: Array<{ id: string; name?: string }>) {
  const names = players.map((p) => (p.name ?? '').replace(/\s*\(bot\)\s*$/i, '').trim().normalize('NFC').toLowerCase());
  const seats = (piece: string) => namedSeats(piece, names).seats;

  /** The name said last in `piece`, with whoever is joined to it ("Khôi với Kiệt"). */
  const last = (piece: string): number[] => {
    const words = piece.trim().split(/\s+/);
    for (let k = words.length - 1; k >= 0; k--) {
      const hit = seats(words.slice(k).join(' '));
      if (!hit.length) continue;
      // a longer suffix may complete the name ("anh" -> "đức anh")
      const joined = /^(?:với|voi|và|va|&|\+|lẫn|lan|and)$/u.test(words[k - 1] ?? '');
      return joined ? [...last(words.slice(0, k - 1).join(' ')), ...hit] : hit;
    }
    return [];
  };
  const first = (piece: string): number[] => {
    const words = piece.trim().split(/\s+/);
    for (let k = 1; k <= words.length; k++) {
      const hit = seats(words.slice(0, k).join(' '));
      if (hit.length) return hit;
    }
    return [];
  };
  const forms = names.flatMap((n) => [n, n.split(/\s+/).pop()!]).filter(Boolean);
  const any = [...new Set([...forms, ...forms.map(fold)])].sort((a, b) => b.length - a.length).map(escapeRe).join('|') || '(?!)';
  return { names, seats, last, first, any };
}

const anyName = (players: Array<{ name?: string }>) => reader(players as Array<{ id: string; name?: string }>).any;

/**
 * A line with only what is about somebody left in it: "Cyan ơi ..." calls Cyan, "Trâm bảo ..." quotes Trâm (and
 * "bảo" must not be read as Gia Bảo).
 */
export function aboutOnly(text: string, players: Array<{ name?: string }>): string {
  const names = anyName(players);
  // as typed: a capital is how a player called "Sói" is told from the word
  const line = text.normalize('NFC').replace(/@/g, ' ');
  const cut = line
    .replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${names})\\s+(?:ơi|oi)(?![\\p{L}\\p{N}])`, 'giu'), ' ')
    .replace(new RegExp(`(?<![\\p{L}\\p{N}])(${names})\\s+(?:bảo|nói|kêu)(?![\\p{L}\\p{N}])`, 'giu'), ' ');
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${names})(?![\\p{L}\\p{N}])`, 'iu').test(cut) ? cut : line;
}

const I = '(?:t|toi|tui|tao|tau|to|minh|mk|mik|em)';
const LOOK = '(?:soi|coi|check(?:ed)?)';
const SOMEONE = '(?:(?:duoc )?(?:ai|mot nguoi|1 nguoi|nguoi))';
// Hinting at a look without saying "soi": "đêm qua tui coi ai thì tui kể sau". "coi" and "check" alone are everyday
// words, so they count only about a night, as "coi ra rồi", or with "… thì tui biết rồi".
const I_HINT = new RegExp(
  [
    `\\b(?:dem|toi) qua\\b[^.,!?;]*\\b${I} (?:(?:vua|moi|da|cung|co) )*${LOOK} ${SOMEONE}\\b`,
    `\\b${I} (?:(?:vua|moi|da|cung|co) )*${LOOK} ${SOMEONE}\\b[^.,!?;]*\\b(?:dem|toi) qua\\b`,
    `\\b${I} (?:(?:vua|moi|da|cung) )*(?:coi|check) ra (?:roi|r)\\b`,
    `\\b${LOOK} ${SOMEONE} thi ${I} (?:biet (?:roi|r)|(?:se )?(?:ke|noi) sau)\\b`,
  ].join('|'),
);

/** "I looked": a check reported or hinted at in the first person, whether or not it names a result. */
export const saysItChecked = (line: string, senderId: string, players: Array<{ id: string; name?: string }>) => {
  if (asks(line)) return false;
  const mine = fold(selfOnly(line, senderId, players).toLowerCase());
  return I_CHECKED.test(mine) || I_HINT.test(mine);
};

/** The night one piece of a line speaks of, if it says: nothing later than the day it is said on. */
function nightIn(piece: string, day: number): number | undefined {
  const n = Number(/(?<![\p{L}\p{N}])đ[êe]m\s*(\d{1,2})(?![\p{L}\p{N}])/u.exec(piece)?.[1]);
  if (n >= 1 && n <= day) return n;
  if (/đêm\s+đầu(?![\p{L}])/u.test(piece)) return 1;
  // "qua t soi ...": last night, the one before this day
  return /(?<![\p{L}\p{N}])(?:(?:đêm|tối|hôm)\s+qua|qua(?=\s+(?:t|tui|tôi|tao|mình|em|mk)(?![\p{L}]))|hồi\s+đêm|đêm\s+nay)(?![\p{L}])/u.test(piece) ? day : undefined;
}

/** Which night each of these players was looked at, as far as the line itself says. */
export function lookNights(text: string, day: number, players: Array<{ id: string; name?: string }>, ids: string[]): Record<string, number> {
  const r = reader(players);
  const out: Record<string, number> = {};
  let night: number | undefined;
  // (a night said once holds for the names after it, until another is said)
  for (const piece of text.normalize('NFC').toLowerCase().split(/[,.;!?\n]|\s(?:rồi|còn)\s/u)) {
    night = nightIn(piece, day) ?? night;
    if (night) for (const i of r.seats(piece)) if (ids.includes(players[i].id)) out[players[i].id] = night;
  }
  return out;
}

export function parseClaim(text: string, senderId: string, players: Array<{ id: string; name?: string }>, held?: RoleId): ClaimRead {
  const out: ClaimRead = { wolves: [], goods: [] };
  // ponytail: a player called "Sói" or "Dân" is told from the word by the capital alone; lower-casing loses it, so mark it first
  players = players.map((p) => {
    const name = (p.name ?? '').replace(/\s*\(bot\)\s*$/i, '').trim();
    if (!/^(sói|soi|dân|dan)$/i.test(name)) return p;
    text = text.normalize('NFC').replace(new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, 'gu'), `${name}q`);
    return { ...p, name: `${name}q` };
  });
  const r = reader(players);
  const typed = text.normalize('NFC').replace(/@/g, ' ');
  // lower-casing also loses the capital that tells "Vy" or "An" from a word: an @ stands in for it (namedSeats, BEFORE_NAME)
  const short = players.flatMap((p) => {
    const words = (p.name ?? '').replace(/\s*\(bot\)\s*$/i, '').trim().normalize('NFC').split(/\s+/);
    const last = words.pop()!;
    // not inside the full name, which is matched whole
    return /^\p{L}{2}$/u.test(last) ? [`${words.length ? `(?<!${escapeRe(words.at(-1)!)}\\s)` : ''}${last[0].toUpperCase()}${last[1].toLowerCase()}`] : [];
  });
  const line = (short.length ? typed.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${short.join('|')})(?![\\p{L}\\p{N}])`, 'gu'), '@$&') : typed).toLowerCase();
  // the same line, for what the speaker says of themselves
  const mine = selfOnly(typed, senderId, players).toLowerCase();
  // names are often the one part typed with tones ("t la tien tri, soi Đức Anh ra soi"): they do not count
  const around = line.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${r.any})(?![\\p{L}\\p{N}])`, 'gu'), ' ');
  const plain = fold(around) === around;
  const SENTENCE = /[^.!?;\n]+[.!?;]*/g;
  // "Cyan ơi" speaks to somebody, it is not about them (unless no other name is there)
  const vocative = new RegExp(`(?<![\\p{L}\\p{N}])(?:${r.any})\\s+(?:ơi|oi)(?![\\p{L}\\p{N}])`, 'gu');
  const reported = new RegExp(`(?<![\\p{L}\\p{N}])(?:${r.any})\\s+(?:(?:cũng|đã|vừa|lại|cứ|mới)\\s+)*(?:${REPORTS})(?![\\p{L}\\p{N}])`, 'u');
  const blanked = (clause: string) =>
    r.names.reduce((s, n) => (n.includes(' ') ? s.split(n).join(' '.repeat(n.length)).split(fold(n)).join(' '.repeat(n.length)) : s), clause);

  // typed without tones, "ma" is "mà" (but), except in "ma soi"
  const but = plain ? /[,.!?;:\n]|\s(?:ma(?!\s+soi)|nhung|chu|but)\s/u : /[,.!?;:\n]|\s(?:mà|nhưng|chứ|but)\s/u;
  const own = mine.match(SENTENCE) ?? [];
  // each clause as typed, beside the same clause with the other people's "I" struck out
  const pairs = (line.match(SENTENCE) ?? []).flatMap((s, i) => {
    if (asks(s)) return [];
    const other = own[i].split(but);
    return s.split(but).map((c, j) => [c.trim(), other[j].trim()]).filter(([c]) => c);
  });
  if (!pairs.length) return out;
  const clauses = pairs.map(([c]) => c);
  for (const [clause, self] of pairs) {
    const said = fold(blanked(self));
    if (SUPPOSES.test(said) || asks(clause)) continue;
    const hit = CLAIMS.map((re) => re.exec(said)).find(Boolean);
    if (!hit) continue;
    // "Huy với em cùng nhận": never the speaker's own claim
    const before = self.slice(0, hit.index);
    const joined = JOINED.exec(before);
    // a name alone in front of the joiner, or "cùng" after it: "soi Kiệt và t là tiên tri" is still mine
    if (joined && (/\bcung\b/.test(hit[0]) || new RegExp(`^\\s*(?:${r.any})\\s*$`, 'u').test(before.slice(0, joined.index)))) continue;
    out.role = ROLE_ID[hit[1]];
    break;
  }
  const implied = !held && !out.role && I_CHECKED.test(fold(mine));
  if ((out.role ?? held) !== 'seer' && !implied) return out;

  const checking = out.role === 'seer' || CHECKS.test(fold(line));
  let checked: number[] = [];
  const add = (list: string[], seats: number[]) => {
    for (const i of seats) if (players[i].id !== senderId && !list.includes(players[i].id)) list.push(players[i].id);
  };
  for (const raw of clauses) {
    if (SUPPOSES.test(fold(raw)) || reported.test(raw) || asks(raw)) continue;
    const bare = raw.replace(vocative, ' ').trim();
    const clause = r.seats(bare).length ? bare : raw;
    const not = NOT_WOLF.exec(clause);
    if (not) {
      const who = r.last(clause.slice(0, not.index));
      if (checking) add(out.goods, who.length ? who : checked);
      continue;
    }
    let at = (plain ? PLAIN_WOLF : WOLF).exec(clause);
    if (!at && plain) {
      // "khoi soi": a name, then "soi" and nothing but particles
      const tail = PLAIN_TAIL.exec(clause);
      if (tail && r.last(clause.slice(0, tail.index)).length) at = tail;
    }
    if (at) {
      const before = r.last(clause.slice(0, at.index));
      const who = before.length ? before : r.first(clause.slice(at.index + at[0].length));
      // "t soi Khôi, sói đó": the name came with the check
      add(out.wolves, who.length ? who : checked);
      continue;
    }
    if (GOOD.test(clause) && !NOT_GOOD.test(clause) && checking) {
      const who = r.last(clause.slice(0, GOOD.exec(clause)!.index));
      add(out.goods, who.length ? who : checked);
      continue;
    }
    if (CHECKS.test(fold(clause))) checked = r.seats(clause);
  }
  // somebody who only said "t soi" and named nothing has claimed nothing yet
  if (implied && (out.wolves.length || out.goods.length)) out.role = 'seer';
  else if (implied) return { wolves: [], goods: [] };
  return out;
}

/**
 * Who has claimed which role, from everything ever said in the VILLAGE channel (pack and ghost chat are skipped here,
 * whatever the caller passes). The prompt's chat window is short, so a claim from yesterday would otherwise be lost.
 */
export function roleClaims(
  players: Array<{ id: string; name?: string }>,
  chat: Array<{ senderId: string; text?: string; isSystem?: boolean; isGhost?: boolean; isWolf?: boolean }>
): Array<{ by: string; role: RoleId; wolves: string[] }> {
  const claims = new Map<string, { role: RoleId; wolves: Set<string> }>();
  const today = presentChat(chat);
  for (const m of chat) {
    if (m.isSystem || m.isGhost || m.isWolf || !m.text || !players.some((p) => p.id === m.senderId)) continue;
    const c = parseClaim(today.get(m)!, m.senderId, players, claims.get(m.senderId)?.role);
    if (c.role && claims.get(m.senderId)?.role !== c.role) claims.set(m.senderId, { role: c.role, wolves: new Set() });
    for (const id of c.wolves) claims.get(m.senderId)?.wolves.add(id);
  }
  return [...claims].map(([by, c]) => ({ by, role: c.role, wolves: [...c.wolves] }));
}
