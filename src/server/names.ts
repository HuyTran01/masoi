// Display names that would pass for the game master (in chat or in a bot's prompt) are not allowed.
const RESERVED = /quản\s*trò|game\s*master|auto-?gm|\bgm\b|hệ\s*thống|\bsystem\b/i;
export const isReservedName = (n: string): boolean => RESERVED.test(n);
/** Joined names are never rejected mid-flow: a reserved one is swapped for a neutral label. */
export const safeName = (n: string, fallback = 'Người chơi'): string => (isReservedName(n) ? fallback : n);
