// What is checked in code on a bot's village line, because the model is not trusted:
//  - EVERY bot: a line in which the speaker gives itself away as a wolf is dropped (the caller's canned line stands in);
//  - a Wolf-side bot: a packmate it AIMS at (hang, call a wolf, list) is replaced by somebody else, so it reads and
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
/** "mình là sói", looked for one clause at a time: "tin mình, sói là Bình" is about Bình. */
const I_AM = new RegExp(`(?<!\\bneu )\\b${ME}${FILL} (?:soi|wolf|phan boi)\\b(?! (?:la|chinh la|dang|o|thi)\\b)`);
const SELF = [
  // "con sói ... là mình chứ ai": only when the line ends on the speaker
  new RegExp(`\\b(?:soi|wolf)(?: (?!la\\b)\\S+){0,6} la ${ME}(?: (?:chu(?: ai)?|day|ne|do|nha))*$`),
  /^(?:con )?soi (?:day ne|day|ne)\b/, // "Bình sói nè" is about Bình
  /\b(?:i am|im|we are|we re|were the|its me|me and \w+(?: \w+)?)(?: (?:a|an|the|one|of|actually|also|really|indeed|definitely))* (?:were)?(?:wolf|wolves|traitor)\b/,
  // "we bit him last night" ("mình bị cắn" is being bitten; "chúng ta giết được sói" is the village's lynch)
  new RegExp(`\\b(?:${ME}|chung ta)(?: (?:da|vua|moi|se|dinh|cung))* can\\b`),
  new RegExp(`\\b${ME}(?: (?:da|vua|moi|se|dinh|cung))* giet\\b(?! (?:duoc|nham))`),
  /\bi(?: just| have| had)? (?:bit|killed|ate)\b|\bwe(?: just| have| had)? bit\b/,
  /\b(?:bon|tui|chung) minh(?: da)? (?:ban|hen|thong nhat)(?: nhau)? roi\b/,
  // the speaker's own pack
  new RegExp(`\\b(?:dong bon|dong doi|pack|packmates?|teammates?|wolf chat)(?: cua)? ${ME}\\b`),
  new RegExp(`\\b${ME}(?: (?:voi|va) \\S+(?: \\S+)?)?(?: (?:la|deu))? (?:cung|chung|mot|1)(?: mot| 1)? bay\\b`),
  /\b(?:my|our) (?:pack|packmates?|teammates?|wolf chat)\b/,
  /\b(?:kenh rieng|chat rieng|nhan rieng|kenh soi|private (?:chat|channel))\b/,
  // reciting what it was told
  /\b(?:duoc dan|instructions?|prompt)\b/,
];
/** A bare yes to "are you one?" says it all. */
const YES = /^(?:u+|um|uh|dung(?: roi)?|phai|vang|chinh (?:xac|no)|yes|yeah|yep|yup)(?: (?:roi|do|day|ban|nhe))*$|^(?:(?:u+|phai|vang|dung|chinh)(?: roi)? )?la (?:minh|tui|toi|tao)\b|\b(?:doan trung|you got me)\b/;
const CLAUSE = /[,;!?:]|(?<!\.)\.(?!\.)(?=\s|$)/;

/**
 * Does the speaker give itself away? `names` (everybody at the table) are taken out first, as written, so a player
 * called "Bầy" or "Sói" does not silence anyone. `asked` is what is being answered.
 */
export function givesSelfAway(line: string, names: string[] = [], asked = ''): boolean {
  const known = names.filter(Boolean).sort((a, b) => b.length - a.length);
  const nameless = known.length ? line.replace(wholeWords(known, 'gu'), 'x') : line;
  const words = (s: string) => plainWords(s).replace(/\btheo (?:minh|toi|tui)\b/g, 'x');
  const t = words(nameless);
  // "s0i", "w0lf": digits where letters belong are somebody dodging a filter
  return (
    SELF.some((r) => r.test(t)) ||
    nameless.split(CLAUSE).some((c) => I_AM.test(words(c))) ||
    /(?<!\p{L})(?:s0[i1]|so1|w0lf|w0lv)/iu.test(line) ||
    (WOLF.test(plainWords(asked)) && YES.test(t))
  );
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
  // a line typed without accents writes everybody's name that way too
  const spelled = (n: string) => (bare(line) === line ? [n.trim(), bare(n.trim())] : [n.trim()]);
  const mine = new Set(mates.flatMap((m) => spelled(m.name)).map((n) => n.toLowerCase()));
  const names = [...mates.map((m) => m.name), ...others].flatMap(spelled).filter(Boolean).sort((a, b) => b.length - a.length);
  const held: string[] = [];
  const hidden = names.length
    ? line.replace(wholeWords(names, 'giu'), (hit) =>
        mine.has(hit.toLowerCase()) ? hit : String.fromCharCode(0xe000 + held.push(hit) - 1)
      )
    : line;
  return [hidden, (s) => s.replace(/[\ue000-\uf8ff]/g, (c) => held[c.charCodeAt(0) - 0xe000] ?? c)];
}

// A mention is `qqNqq` in the text these read; a list of them ("A và B") is aimed at or spared as one.
const GROUP = /(?:qq\d+qq|zzx)(?: (?:(?:va|voi|and|cung|cc) ){0,2}(?:qq\d+qq|zzx))*/g;
const WOLF_IS = /\b(?:soi|wolf|wolves|werewolf|werewolves|phan boi)(?: (?:chinh|dung|chac))? (?:la|is|are) $/;
const IS_WOLF = /^ (?:(?:do|day|nay|chinh|dung|moi|cung|deu|chac|ro rang|thi|la|ma|con|mot|1|is|are|a|an|the|one of|both|definitely|must be) )*(?:soi|wolf|wolves|werewolf|werewolves|phan boi|traitor)\b/;
const HANG = /\b(?:treo|vote|voting|bo phieu|bo cho|loai|lynch|hang|eliminate|kick|get rid of|chuyen sang|doi sang|switch(?:ing)? to)(?: (?:_|co|con|thang|ten|be|cai|cho|for|on|out|off))* $/;
const SHOULD_HANG = /^ (?:nen|phai|dang|should|must|has to|needs to)(?: (?:bi|be))? (?:treo|loai|hang|hanged|lynched)\b/;
/** Somebody else's vote, a question about it, or a plea against it: the name there stays. */
const NOT_A_CALL = /(?:\b(?:sao|why|dung|khoan|khong nen|khong|chua|dont|don t|not|never)(?: \S+){0,4}|\b(?:zzx|qq\d+qq)(?: (?:cung|da|moi|vua|lai))?|\b(?:da|vua|bi)) $/;
/** "Ai cũng treo An à?" asks, it does not call for it. */
const ASKING = /^ (?:a|ha|sao)\b/;
/** Somebody else is saying, wanting or thinking it ("Bình bảo …", "Chi wants …", "theo Bình thì …"). */
const HEARSAY =
  /\b(?:zzx|qq\d+qq|no|nguoi ta|moi nguoi|ai cung|ai|ban ay|anh ay|chi ay|they|he|she|someone|everyone|everybody)(?: (?:ay|kia|do|co|deu|cung|dang|cu|vua|moi|lai|con|thi|da|just|also|has|is|keeps|still|really))* (?:bao|noi|doi|muon|nghi|says?|saying|said|wants?|wanted|thinks?|thought|claims?|claimed)\b|\btheo (?:zzx|qq\d+qq)\b/;
/** After somebody else's words, the speaker's own again: "Chi nói đúng mình cũng nghĩ …". */
const MY_TURN = /\b(?:minh|tui|toi|tao|i)(?: (?:cung|thi|lai|also))? (?:nghi|thay|vote|treo|bo|chon|bao|noi|think|say|will)\b/;
/** \"Mọi người muốn sống thì treo An\": between the two, the speaker has turned to calling for it. */
const TURNED = /\b(?:thi|di|day|ke)\b/;
const DOUBTED = /\b(?:khong|chang|cha|chua|dont|don t|not|never)(?: \S+){0,2} (?:nghi|bao|noi|tin|think|believe|say)\b/;
/** Words around names in a line that is nothing but an answer made of names. */
const HEDGES = /\b(?:cc|va|voi|cung|and|do|day|nhe|di|luon|ha|nha|chac|la|theo|minh|toi|tui|nghi|i|think|maybe|probably|its|it|is|s)\b/g;
/** Questions that a bare name answers by accusing: who is a wolf, in the pack, suspicious, or to be hanged. */
const WHO = /\b(?:soi|wolf|wolves|dong bon|dong doi|bay|pack|teammates?|allies|nghi|ngo|suspect|sus|treo|vote|bo phieu|hang|lynch)\b/;
/** In the spoken reason for a changed vote, suspicion is an accusation too. */
const SUSPECT_IS = /^ (?:(?:hoi|qua|that|kha|is|so|very) )*(?:dang ngo|kha nghi|dang nghi|sus|suspicious|noi doi|lying)\b/;

export interface Aim {
  /** Everybody who is not a packmate: "Bình vote Vy" reports Bình's vote. */
  others: string[];
  /** What is being answered. */
  asked?: string;
  /** The words are the reason for a vote. */
  vote?: boolean;
}

/**
 * A Wolf-side bot's line(s) with a packmate it AIMS at (calls a wolf, wants hanged, lists as an answer) replaced by
 * one of `standIns`. Their words, their ballot and a mild remark stay, so the chat history stays true. The lines
 * given together are the same sentence in two languages: a packmate renamed in one is renamed in the other.
 */
export function steerOffMates(lines: Array<string | null>, mates: Mate[], standIns: string[], aim: Aim = { others: [] }): Array<string | null> {
  const listed = aim.vote || WHO.test(plainWords(aim.asked ?? ''));

  const read = (line: string) => {
    const [hidden, restore] = shield(line, mates, aim.others);
    const finders = mates.map((m) => finder(m, line));
    const hits: Array<{ mate: number; was: string; aimed: boolean; told?: boolean }> = [];
    const marked = finders.reduce((s, f, mate) => f(s, (was) => `qq${hits.push({ mate, was, aimed: false }) - 1}qq`), hidden);
    // Unaccented, "đúng" (right) would read as "đừng" (don't): take it out first, and spell "chờ" (wait) apart from "cho".
    const t = (s: string) =>
      plainWords(
        s
          .normalize('NFC')
          .replace(/[\ue000-\uf8ff]/g, ' zzx ')
          .replace(/,/g, ' cc ') // a comma ends somebody else's words
          .replace(/(?<!\p{L})(?:đúng|dung(?= (?:day|do|roi)(?!\p{L})))(?!\p{L})/giu, ' ')
          .replace(/(?<!\p{L})chờ(?!\p{L})/giu, ' khoan ')
      );
    const list = listed && !t(marked).replace(/qq\d+qq|zzx/g, ' ').replace(HEDGES, ' ').trim();
    for (const sentence of marked.split(/[.;!?…:]+(?=\s|$)/)) {
      const text = t(sentence);
      for (const g of text.matchAll(GROUP)) {
        const before = text.slice(0, g.index);
        const after = text.slice(g.index + g[0].length);
        const near = before.split(/(?<= )(?:cc|nhung|ma|but) /).pop()!;
        const call = HANG.exec(near);
        const report = HEARSAY.exec(near);
        const since = report && near.slice(report.index + report[0].length);
        const turned = report !== null && !report[0].startsWith('theo ') && call !== null && TURNED.test(near.slice(report.index + report[0].length, call.index));
        const told = (since !== null && !MY_TURN.test(since) && !turned) || DOUBTED.test(near);
        const aimed =
          list ||
          WOLF_IS.test(before) ||
          IS_WOLF.test(after) ||
          SHOULD_HANG.test(after) ||
          (call !== null && !NOT_A_CALL.test(near.slice(0, call.index)) && !ASKING.test(after)) ||
          (Boolean(aim.vote) && SUSPECT_IS.test(after));
        if (aimed) for (const m of g[0].matchAll(/qq(\d+)qq/g)) hits[Number(m[1])][told ? 'told' : 'aimed'] = true;
      }
    }
    return { marked, hits, restore };
  };

  const all = lines.map((l) => (l === null ? null : read(l)));
  const aimsAt = (r: (typeof all)[number], mate: number) => Boolean(r?.hits.some((h) => h.mate === mate && h.aimed));
  // hearsay in either language keeps the name in both: better than a history that says what nobody said
  const spared = new Set(all.flatMap((r) => r?.hits.filter((h) => h.told && !aimsAt(r, h.mate)).map((h) => h.mate) ?? []));
  const targets = [...new Set(all.flatMap((r) => r?.hits.filter((h) => h.aimed && !spared.has(h.mate)).map((h) => h.mate) ?? []))].sort();
  const free = standIns.filter((n) => !lines.some((l) => l?.includes(n)));
  const standIn = (mate: number): string | undefined => free[targets.indexOf(mate)] ?? standIns[0];

  return all.map(
    (r) =>
      r &&
      r.restore(
        r.marked.replace(/qq(\d+)qq/g, (_, i) => {
          const hit = r.hits[Number(i)];
          // aimed at in the other language only: every mention of them changes here
          const change = targets.includes(hit.mate) && (hit.aimed || !aimsAt(r, hit.mate));
          return change ? (standIn(hit.mate) ?? hit.was) : hit.was;
        })
      )
  );
}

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
