// Display names that would pass for the game master (in chat or in a bot's prompt) are not allowed.
const RESERVED = /quản[\s._-]*(trò|trị)|game[\s._-]*master|auto[\s._-]*gm|\bgm\b|hệ[\s._-]*thống|\bsystem\b|(?<![a-z])admin/i;
const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
/** Text-direction overrides: they rearrange the rest of the line they are shown in. */
const REORDERS = /[\u202A-\u202E\u2066-\u2069]/;
/** Latin with Cyrillic or Greek inside one word is how look-alike letters are slipped in. */
const mixed = (word: string) => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word);
/** Judged as it will be seen: composed, without invisible characters. Nothing left to see is refused too. */
export const isReservedName = (n: string): boolean => {
  const seen = n.normalize('NFKC').replace(UNSEEN, '').trim();
  return !seen || REORDERS.test(n) || RESERVED.test(seen) || seen.split(/\s+/).some(mixed);
};
/**
 * JSON.parse for client input. A client object like {"toString":1} makes String()/Number() throw, so those keys are dropped.
 */
export const parseClientJson = (raw: string): unknown =>
  JSON.parse(raw, (k, v) => (k === 'toString' || k === 'valueOf' ? undefined : v));
/** Joined names are never rejected mid-flow: a reserved one is swapped for a neutral label. */
export const safeName = (n: string, fallback = 'Người chơi'): string => (isReservedName(n) ? fallback : n);
