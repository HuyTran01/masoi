// What the narrator calls each seat: a recorded name, or the seat number. Built from public names and seats only,
// so every device at a table gets the same answer.
import { seatCall } from './narration';

export interface VoiceBank {
  /** Names that have their three recorded lines, spelled as they are read. */
  names: readonly string[];
  /** Syllables used in people's names (family, middle, given), space separated. */
  syllables: string;
  /** Typed without tone marks → the one spelling that holds at least 80% of the name data. */
  toneless: Readonly<Record<string, string>>;
}

// Old and new tone-mark placement are one spelling: òa/oà, úy/uý (only where the vowel pair ends the word).
const TONE: Array<[RegExp, string]> = Object.entries({
  òa: 'oà', óa: 'oá', ỏa: 'oả', õa: 'oã', ọa: 'oạ', òe: 'oè', óe: 'oé', ỏe: 'oẻ', õe: 'oẽ', ọe: 'oẹ',
  ùy: 'uỳ', úy: 'uý', ủy: 'uỷ', ũy: 'uỹ', ụy: 'uỵ',
}).map(([a, b]) => [new RegExp(`${a}(?![\\p{L}])`, 'gu'), b]);

/** The form two writings of one name share: no case, emoji, symbols, "(Bot)" or trailing number. */
export function nameKey(name: string): string {
  let s = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/\(bot\)/g, ' ')
    .replace(/[\p{Default_Ignorable_Code_Point}\uFE0F]/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(/[\s\d]+$/, '')
    .trim();
  for (const [from, to] of TONE) s = s.replace(from, to);
  return s;
}

export const toneless = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

const prepared = new WeakMap<VoiceBank, { names: Map<string, string>; syllables: Set<string>; plain: Set<string> }>();
function ready(bank: VoiceBank) {
  let p = prepared.get(bank);
  if (!p) {
    const syllables = new Set(bank.syllables.split(' ').map(nameKey));
    p = { names: new Map(bank.names.map((n) => [nameKey(n), n])), syllables, plain: new Set([...syllables].map(toneless)) };
    prepared.set(bank, p);
  }
  return p;
}

/** The recorded forms of one name, the one to use first; `longer` only tells two of a kind apart. */
function forms(name: string, bank: VoiceBank): { say?: string; longer?: string } {
  const { names, syllables, plain } = ready(bank);
  const key = nameKey(name);
  if (!key) return {};
  const unmarked = toneless(key) === key;
  // As typed, else (typed without marks) the spelling nearly everyone means.
  const find = (k: string) => names.get(k) ?? (toneless(k) === k ? names.get(nameKey(bank.toneless[k] ?? '')) : undefined);
  const whole = find(key);
  if (whole) return { say: whole };
  const words = key.split(' ');
  if (!words.every((w) => syllables.has(w) || (unmarked && plain.has(w)))) return {};
  const two = words.length > 2 ? find(words.slice(-2).join(' ')) : undefined;
  // "Văn" and "Thị" are fillers: "Nguyễn Văn Huy" is Huy.
  const filler = ['van', 'thi'].includes(toneless(words.at(-2) ?? ''));
  const last = words.length > 1 ? find(words.at(-1)!) : undefined;
  return two && !filler ? { say: two } : { say: last, longer: two };
}

/** One call name per seat (index 0 = seat 1). Two seats never sound alike. */
export function callNames(table: readonly string[], bank: VoiceBank): string[] {
  const all = table.map((n) => forms(n, bank));
  const count = (list: Array<string | undefined>) => list.reduce((m, s) => (s ? m.set(s, (m.get(s) ?? 0) + 1) : m), new Map<string, number>());
  const first = count(all.map((f) => f.say));
  const picked = all.map((f) => (f.say && first.get(f.say)! > 1 ? f.longer ?? f.say : f.say));
  const then = count(picked);
  return picked.map((s, i) => (s && then.get(s) === 1 ? s : seatCall(i + 1)));
}
