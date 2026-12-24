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
// Invisible characters that are part of an emoji: the joiner between two pictures, the "show as emoji" selector and
// the letters of a regional flag.
const EMOJI_GLUE = String.raw`(?<=\p{Emoji})\uFE0F|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}]\uFE0F?)\u200D(?=\p{Extended_Pictographic})|(?<=\u{1F3F4}[\u{E0020}-\u{E007E}]{0,6})[\u{E0020}-\u{E007F}]`;
const HIDDEN = new RegExp(String.raw`(${EMOJI_GLUE})|[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]`, 'gu');
/**
 * What a player typed, as one plain line: no line breaks, invisible or control characters, and at most two marks on a
 * letter (all Vietnamese needs, typed either way).
 */
export const cleanText = (s: string): string =>
  s
    .replace(/[\s\u0085]+/gu, ' ')
    .replace(HIDDEN, (_, glue?: string) => glue ?? '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
/**
 * JSON.parse for client input. A client object like {"toString":1} makes String()/Number() throw, so those keys are dropped.
 */
export const parseClientJson = (raw: string): unknown =>
  JSON.parse(raw, (k, v) => (k === 'toString' || k === 'valueOf' ? undefined : v));
/** A display name somebody types for an account, as it will be kept, or null when it may not be used. */
export const displayNameFor = (raw: string): string | null => {
  const name = cleanText(raw);
  return name.length < 2 || name.length > 40 || isReservedName(raw) || isReservedName(name) ? null : name;
};
/** Joined names are never rejected mid-flow: a reserved one is swapped for a neutral label. */
export const safeName = (n: string, fallback = 'Người chơi'): string => {
  const clean = cleanText(n);
  return isReservedName(n) || isReservedName(clean) ? fallback : clean;
};
/** A face others see: an emoji, never words or direction marks (the name filter does not look here). */
export const faceOf = (avatar: unknown): string => {
  const face = cleanText(String(avatar || '')).slice(0, 16);
  return face && !/[\p{L}\p{N}]/u.test(face) ? face : '🐺';
};
