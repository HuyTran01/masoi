import type { Language } from '../types/game';

/** Seats and portraits say "You" while news, chat and notes use the guest name: mark that name as yours. */
export function tagMe(text: string, myName: string | undefined, lang: Language): string {
  if (!myName) return text;
  const name = myName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, 'gu'), `$& ${lang === 'vi' ? '(bạn)' : '(you)'}`);
}
