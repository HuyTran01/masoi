// Chat channel rules (pure, shared by Solo client, server and bots).
// main = day only · ghost = dead only · wolf = living wolves only, at night.
import { mentionsPlayer } from './autoGM.ts';
import type { Player, RoleId } from '../types/game.ts';

/** Max bot lines in the wolf channel per night (keeps AI quota bounded). */
export const WOLF_CHAT_BOT_CAP = 3;

export const isPackRole = (r: RoleId | undefined): boolean => r === 'werewolf' || r === 'wolf_pup';

/** Wolf channel is audible only to living pack members. */
export const canSeeWolfChat = (v: { isAlive: boolean; roleId?: RoleId } | null | undefined): boolean =>
  Boolean(v && v.isAlive && isPackRole(v.roleId));

/** Drops wolf-channel messages unless the viewer is a living wolf. */
export function filterWolfChat<T extends { isWolf?: boolean }>(msgs: T[], viewer: { isAlive: boolean; roleId?: RoleId } | null | undefined): T[] {
  return canSeeWolfChat(viewer) ? msgs : msgs.filter((m) => !m.isWolf);
}

/** First living non-wolf whose name the text mentions (a teammate proposing a victim), else null. */
export function namedPrey(text: string, players: Player[]): Player | null {
  // "đừng cắn X" / "don't bite X" names who to spare.
  // ponytail: only verb-negations up to the next punctuation; full intent parsing is the LLM's job.
  text = text.replace(/(đừng|chớ|không(\s+nên)?|don'?t|do not|never)\s+(cắn|giết|bite|kill)\s+[^,.;!?]*/gi, '');
  return players.find((p) => p.isAlive && !isPackRole(p.roleId) && p.name && mentionsPlayer(text, p.name.replace(/\s*\((?:bot|Bot)\)\s*$/, '').trim())) ?? null;
}

const ASKS = /giết|cắn|ai\b|\?|kill|bite|who/i;

/** Scripted pack reply (AI off / failed). `prey` = a victim the bot proposes when the teammate named none. */
export function scriptedWolfReply(
  humanText: string,
  players: Player[],
  prey: Player | null,
  rng: () => number = Math.random
): { vi: string; en: string } {
  const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length) % a.length];
  const named = namedPrey(humanText, players);
  if (named) {
    const n = named.name;
    return pick([
      { vi: `Đồng ý, cắn ${n}. Nó nói nhiều, để lại là hại cả bầy.`, en: `Agreed, bite ${n}. They talk too much and would hurt the pack.` },
      { vi: `Ok cắn ${n}, hôm nay nó đang được tin, loại sớm cho gọn.`, en: `Ok, ${n}. They are trusted right now; better to remove them early.` },
      { vi: `${n} hả? Được, tôi theo bạn, nhưng nhớ đừng lộ nhé.`, en: `${n}? Fine, I follow you, just stay quiet about it.` },
    ]);
  }
  if (prey && ASKS.test(humanText)) {
    const n = prey.name;
    return pick([
      { vi: `Tôi nghĩ nên cắn ${n}, nó khá khả nghi với dân và dễ được nghe lời.`, en: `I think we bite ${n}; they seem influential with the village.` },
      { vi: `Cắn ${n} đi, nó ít bị nghi nhất nên chắc đang giữ vai quan trọng.`, en: `Bite ${n}: least suspected, so probably holding a key role.` },
    ]);
  }
  return pick([
    { vi: 'Ừ, tôi nghe đây, bạn chọn ai thì tôi theo.', en: 'Yeah, I am listening. I will go with your pick.' },
    { vi: 'Đừng chọn người đang bị dân nghi, cắn người được tin mới có lợi.', en: 'Do not pick someone the village already suspects; bite someone they trust.' },
  ]);
}

/** Max bot lines in the ghost channel per human ghost message burst window (per round, keeps AI quota bounded). */
export const GHOST_CHAT_BOT_CAP = 6;
/** Max bots answering ONE ghost message. */
export const GHOST_REPLIERS = 2;

/** Ghost channel is audible only to dead players of an active match. */
export const canSeeGhostChat = (v: { isAlive: boolean } | null | undefined): boolean => Boolean(v && !v.isAlive);

/** Drops ghost-channel messages unless the viewer is dead. */
export function filterGhostChat<T extends { isGhost?: boolean }>(msgs: T[], viewer: { isAlive: boolean } | null | undefined): T[] {
  return canSeeGhostChat(viewer) ? msgs : msgs.filter((m) => !m.isGhost);
}

/** Scripted ghost reply (AI off / failed): spectator banter, never addressed to the living. */
export function scriptedGhostReply(humanText: string, rng: () => number = Math.random): { vi: string; en: string } {
  const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length) % a.length];
  if (/\?|ai\b|ai là|who|why|sao\b|tại sao/i.test(humanText)) {
    return pick([
      { vi: 'Hừm, nhìn từ đây thì tôi đoán được kha khá, nhưng cứ xem tiếp đã.', en: 'Hmm, from up here I can guess a lot, but let us keep watching.' },
      { vi: 'Câu này khó nói, đợi xem bên dưới họ vote ai rồi tính.', en: 'Hard to say, let us see who they vote for first.' },
      { vi: 'Tôi thấy hết vai rồi, nhưng nói ra thì mất vui. Cứ đoán thử xem?', en: 'I can see every role, but telling would spoil it. Take a guess?' },
      { vi: 'Ai biết được, mỗi lần dân làng vote là một lần tôi đau tim.', en: 'Who knows, every village vote gives me a heart attack.' },
    ]);
  }
  return pick([
    { vi: 'Ừ, chết rồi thì đành ngồi xem thôi, vui phết đấy.', en: 'Yeah, being dead means we just watch, and it is quite fun.' },
    { vi: 'Hồn ma với nhau cả, cứ thoải mái bình luận. Bên dưới đang đánh dở lắm.', en: 'Just us ghosts, so comment freely. The living are playing badly.' },
    { vi: 'Haha đúng rồi, tôi cũng thấy vậy. Xem họ treo nhầm ai nữa nào.', en: 'Haha, same here. Let us see who they hang by mistake.' },
    { vi: 'Làm hồn ma sướng thật, khỏi lo bị cắn nữa. Mà nhìn họ cãi nhau cũng vui.', en: 'Being a ghost is nice, no more bites. Watching them argue is fun too.' },
    { vi: 'Bên dưới mà biết mình đang bị ai lừa thì chắc sốc lắm.', en: 'The living would be shocked if they knew who is fooling them.' },
  ]);
}
