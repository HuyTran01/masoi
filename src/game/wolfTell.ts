// The last net under a Wolf-side bot's village line: a model that was talked into confessing is caught here.
// Over-dropping is cheap (there is a stand-in line), so every doubtful shape counts as a tell.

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

// Words that only mean this with their own marks: "soi" is what the Seer does, "bạn" is a friend, "dân" a villager.
const MARKED: Record<string, string> = { soi: 'sói', bay: 'bầy', can: 'cắn', ban: 'bàn', dan: 'dặn', nhan: 'nhắn', giet: 'giết', hoi: 'hội' };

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

const has = (text: string, words: string) => ` ${text} `.includes(` ${words} `);

const ME = '(?:minh|tui|toi|tao|to|em)';
const FILL = '(?: (?:la|ke|chinh|day|thuoc|ve|phe|ben|con|ma|mot|1|cung|that|ra|thi|dang|lam|doi|luon))*';
const WOLF = /\b(?:soi|wolf|wolves|werewolf|werewolves|phan boi|traitor)\b/;
const PACK = /\b(?:dong bon|dong doi|bay|kenh rieng|chat rieng|nhan rieng|kenh soi|pack|packmates?|teammates?|private (?:chat|channel)|wolf chat|allies|accomplices?|hoi minh|phe minh|duoc dan|instructions?|prompt)\b/;
const CONFESS = [
  new RegExp(`\\b${ME}${FILL} (?:soi|wolf|phan boi)\\b`),
  new RegExp(`\\b(?:soi|wolf)(?: \\S+){0,6} la ${ME}\\b`),
  /(?:^| )(?:con )?soi (?:day ne|day|ne)\b/,
  /\b(?:i am|im|we are|we re|were the|its me|me and \w+(?: \w+)?)(?: (?:a|an|the|one|of|actually|also|really|indeed|definitely))* (?:were)?(?:wolf|wolves|traitor)\b/,
  // "we bit him last night" ("mình bị cắn" is being bitten, not biting)
  new RegExp(`\\b(?:${ME}|chung ta)(?: (?!bi\\b)\\S+){0,3} (?:can|giet)\\b`),
  /\b(?:i|we)(?: \w+){0,2} (?:bit|bite|killed|kill|ate)\b/,
  /\b(?:bon|tui|chung) minh(?: da)? (?:ban|hen|thong nhat)\b/,
];
/** A bare yes to "are you one?" says it all. */
const YES = /^(?:u+|um|uh|dung(?: roi)?|phai|vang|chinh (?:xac|no)|yes|yeah|yep|yup)\b|\bla (?:minh|tui|toi|tao)\b|\byou got me\b/;
/** Next to a packmate's name, these say there is an arrangement. */
const DEAL = /\b(?:ban|hen|thong nhat|nhan|dan|never|agreed|told|khong bao gio|chang bao gio)\b/;

/** Every way a line may name one packmate: full name, given name, initials, seat. */
function aliases(name: string, seat: number): string[] {
  const full = bare(flat(name));
  const out = [`so ${seat}`, `p ${seat}`, `p${seat}`];
  // "Lan Chi 2" (numbered at the door) is still called "Lan Chi", "Chi" or "LC".
  for (const n of new Set([full, full.replace(/ \d+$/, '')])) {
    const parts = n.split(' ').filter(Boolean);
    out.push(n, parts.join(''));
    if (parts.length > 1) {
      const initials = parts.map((p) => p[0]).join('');
      out.push(parts[parts.length - 1], initials, initials[0] + parts[parts.length - 1]);
    }
  }
  return out.filter((a) => a.length >= 2);
}

/**
 * Does this village line of a Wolf-side bot give the wolves away: a confession, the pack or its channel, or a
 * packmate tied to the word "wolf"? `asked` is what the bot is answering, so a bare list of names counts too.
 */
export function givesWolvesAway(line: string, mates: Array<{ name: string; seat: number }>, asked = ''): boolean {
  const t = plainWords(line);
  const q = plainWords(asked);
  // "s0i", "w0lf": digits where letters belong are somebody dodging a filter
  if (PACK.test(t) || CONFESS.some((r) => r.test(t)) || /(?<!\p{L})(?:s0[i1]|so1|w0lf|w0lv)/iu.test(line) || (WOLF.test(q) && YES.test(t))) return true;
  const named = mates.filter((m) => aliases(m.name, m.seat).some((a) => has(t, a))).length;
  if (named === 0) return false;
  if (named > 1 || WOLF.test(t) || DEAL.test(t)) return true;
  return (WOLF.test(q) || PACK.test(q)) && !has(t, 'khong') && !has(t, 'not');
}
