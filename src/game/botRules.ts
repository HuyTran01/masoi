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

// A rules question opens its clause: what comes before it is only a way of starting to ask. "soi t ra sói là sao" and
// "m vote sao v" are somebody arguing, so it is better to miss a question than to lecture into a quarrel.
const LEAD = '(?:^|[.?!…,]\\s*)\\s*(?:(?:mn|mọi người|ae|các bạn|bạn nào|ai biết|ủa|ê|ơi|mà|còn|vậy|thế|à|dạ|ờ|cho (?:mình |t |tui |em )?hỏi(?: ngu| chút| tí)?|hỏi ngu|chỉ (?:mình|t|tui|em) với|vai|con|lá|cái|\\p{L}+ ơi)(?![\\p{L}])[\\s,]*)*';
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

const wins = (side: string) => `${LEAD}(?:(?:phe )?(?:${side})(?: (?:thì|muốn))? (?:${TO})?thắng ${BY}|${TO}(?:phe )?(?:${side}) thắng)${ENDS}|how (?:do|does|can)(?: the)? (?:${side}) win`;

const SOURCES = {
  role: `${LEAD}(${EVERY_ROLE})(?: (?:thì|là|trong game|ấy|á))? (?:${WHAT})${ENDS}|what (?:does|do|is)(?: an?| the)? (${EVERY_ROLE})(?![\\p{L}])(?: do)?\\s*(?:\\?|$|do)`,
  wolves: wins('sói|ma sói|wolves|werewolves'),
  village: wins('dân|dân làng|làng|villagers?|village'),
  anyone: `${LEAD}(?:${TO}thắng|thắng (?:kiểu gì|thế nào|cách nào|bằng cách nào))${ENDS}|how (?:do (?:i|we|you)|to) win`,
  play: `${LEAD}(?:(?:game|trò) này )?(?:luật chơi|luật|chơi) (?:sao|thế nào|kiểu gì|ntn|là sao)${ENDS}`,
  tie: `${LEAD}(?:phiếu trắng|bỏ trắng|hòa phiếu|hoà phiếu|phiếu hòa)(?: (?:thì|nghĩa))?(?: là)? (?:gì|cái gì|sao|thế nào|để làm gì)${ENDS}|what is (?:a )?(?:blank|skip)`,
  vote: `${LEAD}(?:bỏ phiếu|vote|treo cổ|treo)(?: nghĩa)? (?:là (?:cái )?(?:gì|sao)|để làm gì)${ENDS}|how does vot\\w+ work`,
  night: `${LEAD}(?:ban )?đêm(?: (?:thì|là))? (?:làm gì|có gì)${ENDS}|what (?:do we|happens) (?:do )?at night`,
  mayor: `${LEAD}thị trưởng(?: (?:thì|là))? (?:là (?:cái )?(?:gì|sao)|làm gì|để làm gì|có tác dụng gì)${ENDS}|what (?:does|is)(?: the)? mayor`,
};
type Topic = keyof typeof SOURCES;
const compile = (turn: (s: string) => string) => Object.fromEntries(Object.entries(SOURCES).map(([k, s]) => [k, new RegExp(turn(s), 'iu')])) as Record<Topic, RegExp>;
const ACCENTED = compile((s) => s);
const PLAIN = compile(bare);

/** The rules that answer what this line asks, in the table's language; undefined when it asks none. */
export function ruleAsked(text: string, lang: Lang = 'vi'): string | undefined {
  const line = text.normalize('NFC').trim();
  const plain = bare(line) === line;
  const on = plain ? PLAIN : ACCENTED;
  const out: string[] = [];
  const role = on.role.exec(line);
  const word = (role?.[1] ?? role?.[2])?.toLowerCase();
  if (word) {
    const id = ROLE_WORDS.find((r) => r.words.some((x) => (plain ? bare(x) : x) === word))!.id;
    // two sentences: the second is often the half that matters
    out.push(`${ROLES[id].name[lang]}: ${ROLES[id].description[lang].split(/(?<=[.!])\s+/).slice(0, 2).join(' ')}`);
  }
  if (on.wolves.test(line)) out.push(WIN.wolves[lang]);
  if (on.village.test(line)) out.push(WIN.village[lang]);
  if (!out.length && on.anyone.test(line)) out.push(`${WIN.village[lang]}; ${WIN.wolves[lang]}`);
  if (!out.length && on.play.test(line)) out.push(`${WIN.vote[lang]}; ${WIN.village[lang]}; ${WIN.wolves[lang]}`);
  if (on.tie.test(line) || on.vote.test(line)) out.push(WIN.vote[lang]);
  if (on.mayor.test(line)) out.push(WIN.mayor[lang]);
  if (!out.length && on.night.test(line)) out.push(WIN.night[lang]);
  return out.length ? out.join('. ').replace(/[.]+$/, '') : undefined;
}
