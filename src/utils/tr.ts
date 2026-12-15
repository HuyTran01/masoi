import type { Language } from '../types/game';

export const tr = (lang: Language, m: Record<Language, string>): string => m[lang] ?? m.en;
