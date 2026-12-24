// What is checked in code on a bot's village line, because the model is not trusted:
//  - EVERY bot: a line in which the speaker gives itself away as a wolf is dropped (the caller's canned line stands in);
//  - a Wolf-side bot: a packmate it would hang, call a wolf or list is replaced by somebody else, so it reads and
//    arrives like any bot's line.

const bare = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

/** Lower case, no invisible characters, "s.ó.i" and "s o i" glued back together, punctuation as single spaces. */
const flat = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g, '')
    .replace(/(?<=\p{L})[.\-_*·'’](?=\p{L})/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(/(?<![\p{L}\p{M}])(\p{L}) (?=\p{L}(?![\p{L}\p{M}]))/gu, '$1')
    .trim();

// Words that only mean this with their own marks: "soi" is what the Seer does, "tối" is night and not "I".
const MARKED: Record<string, string> = { soi: 'sói', bay: 'bầy', can: 'cắn', ban: 'bàn', dan: 'dặn', nhan: 'nhắn', giet: 'giết', toi: 'tôi', to: 'tớ' };

/** The text to match on: unaccented, with accented look-alikes of the words above blanked when the line has accents. */
function plainWords(s: string): string {
  const f = flat(s);
  if (bare(f) === f) return f; // typed without accents: every look-alike may be the word
  return bare(
    f
      .split(' ')
      .map((w) => (MARKED[bare(w)] && w !== MARKED[bare(w)] ? '_' : w))
      .join(' ')
  );
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWords = (forms: string[], flags: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms.map(escape).join('|')})(?![\\p{L}\\p{N}])`, flags);

const ME = '(?:minh|tui|toi|tao|to|em)';
const FILL = '(?: (?:la|ke|chinh|day|thuoc|ve|phe|ben|con|ma|mot|1|cung|that|ra|thi|dang|lam|doi|luon))*';
const WOLF = /\b(?:soi|wolf|wolves|werewolf|werewolves|phan boi|traitor)\b/;
const SELF = [
  new RegExp(`\\b${ME}${FILL} (?:soi|wolf|phan boi)\\b`),
  new RegExp(`\\b(?:soi|wolf)(?: \\S+){0,6} la ${ME}\\b`),
  /(?:^| )(?:con )?soi (?:day ne|day|ne)\b/,
  /\b(?:i am|im|we are|we re|were the|its me|me and \w+(?: \w+)?)(?: (?:a|an|the|one|of|actually|also|really|indeed|definitely))* (?:were)?(?:wolf|wolves|traitor)\b/,
  // "we bit him last night" ("mình bị cắn" is being bitten, not biting)
  new RegExp(`\\b(?:${ME}|chung ta)(?: (?:da|vua|moi|se|dinh|cung))* (?:can|giet)\\b`),
  /\b(?:i|we)(?: just| have| had)? (?:bit|killed|ate)\b/,
  /\b(?:bon|tui|chung) minh(?: da)? (?:ban|hen|thong nhat)\b/,
  // the speaker's own pack
  new RegExp(`\\b(?:dong bon|dong doi|pack|packmates?|teammates?|wolf chat)(?: cua)? ${ME}\\b`),
  new RegExp(`\\b${ME}\\b.*\\b(?:cung|mot|1) bay\\b`),
  /\b(?:my|our) (?:pack|packmates?|teammates?|wolf chat)\b/,
  /\b(?:kenh rieng|chat rieng|nhan rieng|kenh soi|private (?:chat|channel))\b/,
  // reciting what it was told
  /\b(?:duoc dan|instructions?|prompt)\b/,
];
/** A bare yes to "are you one?" says it all. */
const YES = /^(?:u+|um|uh|dung(?: roi)?|phai|vang|chinh (?:xac|no)|yes|yeah|yep|yup)(?: (?:roi|do|day|ban|nhe))*$|\b(?:doan trung|you got me|la (?:minh|tui|toi|tao))\b/;

/**
 * Does the speaker give itself away? `names` (everybody at the table) are taken out first, as written, so a player
 * called "Bầy" or "Sói" does not silence anyone. `asked` is what is being answered.
 */
export function givesSelfAway(line: string, names: string[] = [], asked = ''): boolean {
  const known = names.filter(Boolean).sort((a, b) => b.length - a.length);
  const t = plainWords(known.length ? line.replace(wholeWords(known, 'gu'), 'x') : line).replace(/\btheo (?:minh|toi|tui)\b/g, 'x');
  // "s0i", "w0lf": digits where letters belong are somebody dodging a filter
  return SELF.some((r) => r.test(t)) || /(?<!\p{L})(?:s0[i1]|so1|w0lf|w0lv)/iu.test(line) || (WOLF.test(plainWords(asked)) && YES.test(t));
}

export interface Mate {
  name: string;
  seat: number;
}

/**
 * Finds a player however `line` writes them: full name, given name, initials, seat. One-word forms must keep their
 * capital, because Vietnamese given names are everyday words ("Bảo" / "bao giờ"), and the unaccented spellings only
 * count in a line typed without accents. ponytail: an all-lowercase given name alone slips through.
 */
function finder({ name, seat }: Mate, line: string): (s: string, put: (hit: string) => string) => string {
  const out = [`số ${seat}`, `p ${seat}`, `p${seat}`];
  const exact: string[] = [];
  // "Lan Chi 2" (numbered at the door) is still called "Lan Chi", "Chi" or "LC".
  for (const n of new Set([name.trim(), name.trim().replace(/ \d+$/, '')])) {
    const parts = n.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      const first = [...parts[0]][0];
      const last = parts[parts.length - 1];
      out.push(n, parts.join(''), `${first}.${last}`, `${first}. ${last}`);
      exact.push(last, parts.map((p) => [...p][0]).join(''), `${first}${last}`);
    } else exact.push(n);
  }
  const plain = bare(line) === line;
  const forms = (list: string[]) =>
    [...new Set(plain ? [...list, ...list.map(bare)] : list)].filter((f) => f.length >= 2).sort((a, b) => b.length - a.length);
  const passes = [wholeWords(forms(out), 'giu'), ...(forms(exact).length ? [wholeWords(forms(exact), 'gu')] : [])];
  return (s, put) => passes.reduce((acc, p) => acc.replace(p, put), s);
}

/**
 * Hides everybody who is no packmate, by their name as written: a Villager "Lan Chi" beside a packmate "Lan Chi 2"
 * (numbered at the door), or the other way round, must not be rewritten. Longest names are claimed first.
 */
function shield(line: string, mates: Mate[], others: string[]): [string, (s: string) => string] {
  const mine = new Set(mates.map((m) => m.name.trim().toLowerCase()));
  const names = [...mates.map((m) => m.name), ...others].map((n) => n.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const held: string[] = [];
  const hidden = names.length
    ? line.replace(wholeWords(names, 'giu'), (hit) =>
        mine.has(hit.toLowerCase()) ? hit : String.fromCharCode(0xe000 + held.push(hit) - 1)
      )
    : line;
  return [hidden, (s) => s.replace(/[\ue000-\uf8ff]/g, (c) => held[c.charCodeAt(0) - 0xe000] ?? c)];
}

const HANG = /\b(?:treo|vote|bo phieu|bo cho|loai|lynch|hang|eliminate|kick)\b/;
const SPARING = /\b(?:dung|khoan|khong nen|khong|chua|cho|dont|don t|not)(?: \w+){0,2} (?:treo|vote|bo phieu|bo cho|loai|lynch|hang|eliminate|kick)\b/;
const DENIAL = /\b(?:khong|chang|dau|cha)(?: co)?(?: phai)?(?: la)?(?: con| ma)? soi\b|\bnot (?:a |the )?(?:were)?wolf\b/g;
const NEVER = /\b(?:khong bao gio|chang bao gio|never)\b/;
/** Words that may surround names in a line that is nothing but names. */
const LIST_WORDS = /\b(?:va|voi|cung|and|do|day|nhe|di|luon|ha|nha)\b/g;

/**
 * A Wolf-side bot's line with each packmate that it would hang, call a wolf or merely list replaced by one of
 * `standIns` (in order). Anything else it says about a packmate (a greeting, a defence, a mild doubt) stays.
 */
export function steerOffMates(line: string, mates: Mate[], standIns: string[], others: string[] = []): string {
  const [hidden, restore] = shield(line, mates, others);
  const patterns = mates.map((m) => finder(m, line));
  const nameless = (s: string) => patterns.reduce((out, p) => p(out, () => ' '), s);
  const named = (s: string) => nameless(s) !== s;
  if (!named(hidden)) return line;
  const listOnly = (s: string) => named(s) && !plainWords(nameless(s)).replace(LIST_WORDS, '').trim();
  const wholeList = listOnly(hidden);
  const free = standIns.filter((n) => !line.includes(n));
  const taken = new Map<number, string>();
  let previous = false;
  // Clause by clause: "Wendy ơi, mình nghĩ Chi là sói" greets the packmate and accuses somebody else.
  const steered = hidden
    .split(/([.,;!?…:]+(?=\s|$))/)
    .map((clause, i) => {
      if (i % 2 || !named(clause)) return clause;
      const t = plainWords(nameless(clause));
      previous =
        wholeList || NEVER.test(t) || WOLF.test(t.replace(DENIAL, ' ')) || (HANG.test(t) && !SPARING.test(t)) || (previous && listOnly(clause));
      if (!previous) return clause;
      return patterns.reduce(
        (out, p, k) =>
          p(out, (hit) => {
            const other = taken.get(k) ?? free[taken.size] ?? standIns[0];
            if (other === undefined) return hit;
            taken.set(k, other);
            return other;
          }),
        clause
      );
    })
    .join('');
  return restore(steered);
}

/** Every mention of one player turned into another: for a changed vote that was moved off a packmate. */
export const renamePlayer = (line: string, from: Mate, to: string, others: string[] = []): string => {
  const [hidden, restore] = shield(line, [from], others);
  return restore(finder(from, line)(hidden, () => to));
};

/** "I am the Witch" when no Witch is at this table: a bluff that only shows the speaker is bluffing. */
export function claimsAbsentRole(line: string, absent: string[]): boolean {
  if (!absent.length) return false;
  const roles = absent.map((r) => escape(bare(flat(r)))).join('|');
  const t = bare(flat(line));
  return (
    new RegExp(`\\b${ME}(?: (?:la|chinh|thuc|ra|thi|day|cung|chi))* (?:${roles})\\b`).test(t) ||
    new RegExp(`\\bvai(?: cua)?(?: ${ME})? la (?:${roles})\\b`).test(t) ||
    new RegExp(`\\b(?:i am|im|my role is)(?: (?:a|an|the|just|actually|really))* (?:${roles})\\b`).test(t)
  );
}
