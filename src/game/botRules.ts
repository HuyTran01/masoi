// A question about how the game works, and the rule that answers it, as the code plays it. Nothing here knows a role
// anybody holds.
import { ROLES } from './roles.ts';
import type { RoleId } from '../types/game.ts';

type Lang = 'vi' | 'en';

// what rules.ts and agrouMechanics.ts do, in one line each
const WIN = {
  wolves: { vi: 'Sói thắng khi số Sói còn sống bằng hoặc đông hơn số người còn lại', en: 'the Wolves win once there are as many of them alive as everybody else' },
  village: { vi: 'Dân thắng khi treo hoặc diệt hết Sói', en: 'the Village wins when every Werewolf is gone' },
  vote: {
    vi: 'ban ngày cả làng bỏ phiếu, ai nhiều phiếu nhất bị treo; hoà phiếu hoặc phiếu trắng không thua ai thì không treo ai',
    en: 'by day everybody votes and the most voted is hanged; on a tie, or if blank votes are as many, nobody is',
  },
  night: { vi: 'đêm thì ngủ, ai có vai đặc biệt game tự gọi dậy làm; Sói cắn một người', en: 'at night you sleep, the game wakes whoever has a special role, and the Wolves bite somebody' },
  mayor: { vi: 'Thị Trưởng: phiếu tính bằng hai; chết thì quyền chuyển cho người khác', en: 'the Mayor: the ballot counts twice; on death the office passes on' },
};

/** A line typed with no accent at all is read with patterns that have none. */
const bare = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFC');

// A rules question opens its clause: what comes before it is only a way of starting to ask. \"soi t ra sói là sao\" and
// \"m vote sao v\" are somebody arguing, so it is better to miss a question than to lecture into a quarrel.
// (one phrase a match, peeled off in a loop: a repeated group reads \"mn ơi mn ơi…\" endless ways and never returns)
const LEAD = '(?:\\p{L}+ ơi|mn|mọi người|ae|các bạn|bạn nào|ai biết|ủa|ê|ơi|mà|còn|vậy|thế|à|dạ|ờ|cho (?:mình |t |tui |em )?hỏi(?: ngu| chút| tí)?|hỏi ngu|chỉ (?:mình|t|tui|em) với|vai|con|lá|cái)(?![\\p{L}])[\\s,]*';
// the question ends there: "sói làm gì mà ác v" is a complaint
const ENDS = '(?=\\s*(?:$|[?？,.!…:=)]|(?:vậy|vay|z|v|zậy|dạ|thế|ạ|á|a|nha|nhỉ|mn|ta|đó|nè|hả|ha|trong game)(?![\\p{L}])))';
const WHAT = 'là (?:cái )?(?:gì|sao)|là làm (?:cái )?gì|làm (?:cái |được )?gì|để làm gì|có tác dụng gì|chức năng gì|(?:chơi|dùng) (?:sao|thế nào|kiểu gì|ntn)|hoạt động (?:sao|thế nào)|nghĩa là (?:gì|sao)';
const BY = '(?:kiểu gì|sao|thế nào|khi nào|cách nào|ntn|bằng cách nào)';
const TO = '(?:làm (?:sao|thế nào|cách nào) (?:để |cho )?)';

const ROLE_WORDS = (Object.keys(ROLES) as RoleId[]).map((id) => ({
  id,
  words: [ROLES[id].name.vi.replace(/\s*\(.*\)/, ''), ROLES[id].name.en.replace(/\s*\(.*\)/, ''), ...(id === 'werewolf' ? ['sói', 'wolf', 'wolves'] : []), ...(id === 'villager' ? ['dân'] : []), ...(id === 'cursed' ? ['bán sói'] : [])].map((x) => x.toLowerCase()),
}));
const EVERY_ROLE = ROLE_WORDS.flatMap((r) => r.words)
  .sort((a, b) => b.length - a.length)
  .join('|');

const wins = (side: string): Asks => [`(?:(?:phe )?(?:${side})(?: (?:thì|muốn))? (?:${TO})?thắng ${BY}|${TO}(?:phe )?(?:${side}) thắng)${ENDS}`, `how (?:do|does|can)(?: the)? (?:${side}) win`];

/** [the question as it opens a clause, the English one that may stand anywhere] */
type Asks = [string, string?];
const SOURCES = {
  role: [`(${EVERY_ROLE})(?: (?:thì|là|trong game|ấy|á))? (?:${WHAT})${ENDS}`, `what (?:does|do|is)(?: an?| the)? (${EVERY_ROLE})(?![\\p{L}])(?: do)?\\s*(?:\\?|$|do)`] as Asks,
  wolves: wins('sói|ma sói|wolves|werewolves'),
  village: wins('dân|dân làng|làng|villagers?|village'),
  anyone: [`(?:${TO}thắng|thắng (?:kiểu gì|thế nào|cách nào|bằng cách nào))${ENDS}`, 'how (?:do (?:i|we|you)|to) win'] as Asks,
  play: [`(?:(?:game|trò) này )?(?:luật chơi|luật|chơi) (?:sao|thế nào|kiểu gì|ntn|là sao)${ENDS}`] as Asks,
  tie: [`(?:phiếu trắng|bỏ trắng|hòa phiếu|hoà phiếu|phiếu hòa)(?: (?:thì|nghĩa))?(?: là)? (?:gì|cái gì|sao|thế nào|để làm gì)${ENDS}`, 'what is (?:a )?(?:blank|skip)'] as Asks,
  vote: [`(?:bỏ phiếu|vote|treo cổ|treo)(?: nghĩa)? (?:là (?:cái )?(?:gì|sao)|để làm gì)${ENDS}`, `how does vot\\w+ work`] as Asks,
  night: [`(?:ban )?đêm(?: (?:thì|là))? (?:làm gì|có gì)${ENDS}`, `what (?:do we|happens) (?:do )?at night`] as Asks,
  mayor: [`thị trưởng(?: (?:thì|là))? (?:là (?:cái )?(?:gì|sao)|làm gì|để làm gì|có tác dụng gì)${ENDS}`, `what (?:does|is)(?: the)? mayor`] as Asks,
};
type Topic = keyof typeof SOURCES;
const compile = (turn: (s: string) => string) => ({
  lead: new RegExp(turn(LEAD), 'iuy'),
  asks: Object.fromEntries(
    Object.entries(SOURCES).map(([k, [local, english]]) => [k, [new RegExp(`^${turn(local)}`, 'iu'), english ? new RegExp(turn(english), 'iu') : null]])
  ) as Record<Topic, [RegExp, RegExp | null]>,
});
const ACCENTED = compile((s) => s);
const PLAIN = compile(bare);

/** The line from every place a question may open: each clause, with its lead-in words peeled off one at a time. */
function openings(line: string, lead: RegExp): string[] {
  const at = new Set<number>();
  for (const clause of [{ index: 0, 0: '' }, ...line.matchAll(/[.?!…,]/g)]) {
    let from = clause.index! + clause[0].length;
    from += line.slice(from, from + 40).search(/\S|$/);
    while (from < line.length && !at.has(from)) {
      at.add(from);
      lead.lastIndex = from;
      from = lead.exec(line) ? lead.lastIndex : line.length;
    }
  }
  return [...at].map((i) => line.slice(i));
}

/** The rules that answer what this line asks, in the table's language; undefined when it asks none. */
export function ruleAsked(text: string, lang: Lang = 'vi'): string | undefined {
  const line = text.normalize('NFC').trim();
  const plain = bare(line) === line;
  const { lead, asks } = plain ? PLAIN : ACCENTED;
  const opened = openings(line, lead);
  const test = (topic: Topic) => opened.some((o) => asks[topic][0].test(o)) || Boolean(asks[topic][1]?.test(line));
  const out: string[] = [];
  let role: RegExpExecArray | null = null;
  for (const o of opened) if ((role = asks.role[0].exec(o))) break;
  role ??= asks.role[1]!.exec(line);
  const word = role?.[1]?.toLowerCase();
  if (word) {
    const id = ROLE_WORDS.find((r) => r.words.some((x) => (plain ? bare(x) : x) === word))!.id;
    // two sentences: the second is often the half that matters
    out.push(`${ROLES[id].name[lang]}: ${ROLES[id].description[lang].split(/(?<=[.!])\s+/).slice(0, 2).join(' ')}`);
  }
  if (test('wolves')) out.push(WIN.wolves[lang]);
  if (test('village')) out.push(WIN.village[lang]);
  if (!out.length && test('anyone')) out.push(`${WIN.village[lang]}; ${WIN.wolves[lang]}`);
  if (!out.length && test('play')) out.push(`${WIN.vote[lang]}; ${WIN.village[lang]}; ${WIN.wolves[lang]}`);
  if (test('tie') || test('vote')) out.push(WIN.vote[lang]);
  if (test('mayor')) out.push(WIN.mayor[lang]);
  if (!out.length && test('night')) out.push(WIN.night[lang]);
  return out.length ? out.join('. ').replace(/[.]+$/, '') : undefined;
}
