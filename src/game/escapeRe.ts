/** Text as a pattern that matches only itself: a player may be called "C++" or "Tí (". */
export const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
