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
};

const w = (words: string) => `(?<![\\p{L}])(?:${words})(?![\\p{L}])`;
const re = (source: string) => new RegExp(source, 'iu');
// asking what a thing is or does, never who holds it
const HOW = 'là (?:làm )?(?:cái )?(?:gì|sao)|làm (?:cái |được )?gì|để làm gì|có tác dụng gì|chức năng gì|(?:chơi|dùng) (?:sao|thế nào|kiểu gì|ntn)|hoạt động (?:sao|thế nào)|nghĩa là (?:gì|sao)';
// the question ends there: \"sói làm gì mà ác v\" is a complaint
const ENDS = '(?=\\s*(?:$|[?？,.!…]|(?:vậy|vay|z|v|zậy|dạ|thế|ạ|á|nha|mn|ta|đó|nè|hả|trong game)(?![\\p{L}])))';
const HOW_WIN = '(?:làm (?:sao|thế nào) (?:để )?)?thắng (?:kiểu gì|sao|thế nào|khi nào|cách nào|ntn|bằng cách nào)';

const ROLE_WORDS = (Object.keys(ROLES) as RoleId[]).map((id) => ({
  id,
  words: [ROLES[id].name.vi.replace(/\s*\(.*\)/, ''), ROLES[id].name.en.replace(/\s*\(.*\)/, ''), ...(id === 'werewolf' ? ['sói', 'wolf', 'wolves'] : []), ...(id === 'villager' ? ['dân'] : []), ...(id === 'cursed' ? ['bán sói'] : [])].map((x) => x.toLowerCase()),
}));
const EVERY_ROLE = ROLE_WORDS.flatMap((r) => r.words)
  .sort((a, b) => b.length - a.length)
  .join('|');

const ABOUT_ROLE = re(`${w(`(${EVERY_ROLE})`)}(?:\\s+(?:thì|là|trong game|ấy|á))?\\s+(?:${HOW})${ENDS}|what (?:does|do|is)(?: an?| the)? (${EVERY_ROLE})(?![\\p{L}])(?: do)?\\s*(?:\\?|$|do)`);
const WINNING = re(`${w('sói|wolf|ma sói')}[^,.?!]{0,20}${w(HOW_WIN)}${ENDS}|how (?:do|does|can)(?: the)? (?:were)?wol(?:f|ves) win`);
const VILLAGE_WINNING = re(`${w('dân|làng|phe dân')}[^,.?!]{0,20}${w(HOW_WIN)}${ENDS}|how (?:do|does|can)(?: the)? villag\\w+ win`);
const ANY_WINNING = re(`^[^,.?!]{0,20}${w(HOW_WIN)}${ENDS}|how (?:do (?:i|we|you)|to) win`);
const VOTING = re(`${w('bỏ phiếu|vote|treo(?: cổ)?|phiếu trắng|bỏ trắng')}(?:\\s+(?:thì|là|nghĩa))?\\s+(?:là (?:cái )?(?:gì|sao)|sao (?:vậy|z|v|á)|thế nào|kiểu gì|để làm gì)(?![\\p{L}])|how does vot\\w+ work|what is (?:a )?(?:blank|skip)`);
const NIGHT = re(`${w('đêm|ban đêm')}(?:\\s+(?:thì|là))?\\s+(?:làm gì|sao|thế nào)(?![\\p{L}])(?!\\s+(?:mà|không|ko))|what (?:do we|happens) (?:do )?at night`);

/** The rules that answer what this line asks, in the table's language; undefined when it asks none. */
export function ruleAsked(text: string, lang: Lang = 'vi'): string | undefined {
  const line = text.normalize('NFC');
  const out: string[] = [];
  const role = ABOUT_ROLE.exec(line);
  const word = (role?.[1] ?? role?.[2])?.toLowerCase();
  if (word) {
    const id = ROLE_WORDS.find((r) => r.words.includes(word))!.id;
    // the first sentence says what it does; the rest is fine print
    out.push(`${ROLES[id].name[lang]}: ${ROLES[id].description[lang].split(/(?<=[.!])\s+/)[0]}`);
  }
  if (WINNING.test(line)) out.push(WIN.wolves[lang]);
  if (VILLAGE_WINNING.test(line)) out.push(WIN.village[lang]);
  if (!out.length && ANY_WINNING.test(line)) out.push(`${WIN.village[lang]}; ${WIN.wolves[lang]}`);
  if (VOTING.test(line)) out.push(WIN.vote[lang]);
  if (!out.length && NIGHT.test(line)) out.push(WIN.night[lang]);
  return out.length ? out.join('. ').replace(/[.]+$/, '') : undefined;
}
