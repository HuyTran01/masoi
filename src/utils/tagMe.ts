import { escapeRe } from '../game/escapeRe.ts';
import type { Language } from '../types/game';

/**
 * Seats and portraits say "You" while news, chat and notes use the guest name: mark that name as yours.
 * `everyone` is the table: longer names are read first, so "Đức Huy" is not marked for a player called "Huy".
 */
export function tagMe(text: string, myName: string | undefined, lang: Language, everyone: string[] = []): string {
  // A player already called "Bạn"/"You" needs no mark: "Bạn (bạn)" reads as a stutter.
  if (!myName || myName === 'Bạn' || myName === 'You') return text;
  // News sometimes drops a bot's "(Bot)", so both spellings of everyone count as a whole name.
  const names = [...new Set([myName, ...everyone.flatMap((n) => [n, n.replace(/\s*\([^)]*\)$/, '')])])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((n) => escapeRe(n));
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return text.replace(whole, (found) => (found === myName ? `${found} ${lang === 'vi' ? '(bạn)' : '(you)'}` : found));
}
