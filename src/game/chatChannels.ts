// Chat channel rules (pure, shared by Solo client, server and bots).
// main = day only · ghost = dead only · wolf = living wolves only, all match long.
import { aimedSeats, mentionsPlayer } from './autoGM.ts';
import { JOKE_RE, mentionsName } from './botAi.ts';
import type { Phase, Player, RoleId } from '../types/game.ts';

/** With two or more people in a channel, a line not meant for a bot waits this long for one of them to speak first. */
export const HOLD_MS = 8000;

// typed with or without tones
const CALLS_BOT = /[?？]|\b(sói|soi|ai|vote|bỏ phiếu|bo phieu|nghi|sao)\b/i;

/** Whether a line asks for a bot: it names one, or puts a question to the table. */
export const callsForBot = (text: string, botNames: string[]): boolean =>
  CALLS_BOT.test(text) || JOKE_RE.test(text) || botNames.some((n) => mentionsName(text, n));

/** A village line answered after dark gets a canned line: by then a wolf bot's prompt would carry the night's secrets. */
export const replyMayUseAi = (channel: ChatChannel, phase: Phase): boolean => phase !== 'game_over' && !(channel === 'main' && phase === 'night');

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
  text = text.replace(/(đừng|dung|chớ|(?:không|khong)(\s+n[êe]n)?|don'?t|do not|never)\s+(cắn|can|giết|giet|bite|kill)\s+[^,.;!?]*/gi, '');
  // full names only: "anh" in passing must not send the pack after somebody
  const { seats, verb } = aimedSeats(text, players.map((p) => p.name ?? ''), /(?<!\S)(?:cắn|can|giết|giet|bite|kill)(?!\S)/giu, false);
  // with no verb, a word counts only as the name is written: "tu tu da" (slowly now) is not Tú
  const written = (name: string) => mentionsPlayer(text.normalize('NFC'), name.replace(/\s*\(bot\)\s*$/i, '').trim().normalize('NFC'));
  return seats.map((i) => players[i]).find((p) => p.isAlive && !isPackRole(p.roleId) && (verb || written(p.name))) ?? null;
}

export type ChatChannel = 'main' | 'ghost' | 'wolf';
type ChatViewer = { isAlive: boolean; roleId?: RoleId };

/** Whether this channel takes words from this player right now. */
export function canWriteTo(channel: ChatChannel, me: ChatViewer, phase: Phase): boolean {
  if (channel === 'wolf') return phase !== 'game_over' && phase !== 'lobby' && canSeeWolfChat(me);
  if (channel === 'ghost') return !me.isAlive && phase !== 'game_over';
  return phase === 'game_over' || (me.isAlive && phase !== 'night');
}

/** The channel the input box is addressed to: the chosen tab, or the main room once that one has closed. */
export const openChannel = (tab: ChatChannel, me: ChatViewer, phase: Phase): ChatChannel =>
  tab !== 'main' && canWriteTo(tab, me, phase) ? tab : 'main';

/**
 * The tab the chat turns to when the phase changes. Nightfall takes a wolf to the pack. Dawn takes the box back to the
 * village, unless words for the pack are being typed: those stay where they are, never one Enter away from everybody.
 */
export const tabAtPhaseChange = (tab: ChatChannel, from: Phase, to: Phase, inPack: boolean, typing: boolean): ChatChannel => {
  if (to === 'night') return inPack ? 'wolf' : tab;
  return from === 'night' && tab === 'wolf' && !(inPack && typing) ? 'main' : tab;
};

/**
 * Unsent words belong to the channel they were typed in and to that match. They are read during render, so words for
 * the pack can never sit in the village box, not even for one frame.
 */
export interface ChatDrafts {
  match: string;
  text: Partial<Record<ChatChannel, string>>;
}
export const NO_DRAFTS: ChatDrafts = { match: '', text: {} };

export const readDraft = (d: ChatDrafts, match: string, channel: ChatChannel): string => (d.match === match ? d.text[channel] ?? '' : '');

export const writeDraft = (d: ChatDrafts, match: string, channel: ChatChannel, text: string): ChatDrafts => ({
  match,
  text: { ...(d.match === match ? d.text : {}), [channel]: text },
});

/** The newest pack line the viewer may read, '' for none: what the pack tab's dot goes by. */
export const lastPackLine = <T extends { id: string; senderId?: string; isWolf?: boolean; isNotice?: boolean }>(
  log: T[],
  me: (Parameters<typeof canSeeWolfChat>[0] & { id?: string }) | null | undefined,
): string =>
  // Not my own: it carries this device's clock, and a fast one would sort it last for good.
  (canSeeWolfChat(me) && log.filter((m) => m.isWolf && m.senderId !== me!.id && isTalk(m as never)).at(-1)?.id) || '';

/** Whether the waiting-room talk scrolls to its end: somebody reading older lines is left where they are. */
export const followsTalk = (
  now: { newest?: string; mine: boolean; unsent: number },
  /** `height`: how tall the talk was before these lines came in. */
  before: { open: boolean; newest?: string; unsent: number; height: number },
  box: { scrollTop: number; clientHeight: number },
): boolean =>
  !before.open || (now.mine && now.newest !== before.newest) || now.unsent > before.unsent || before.height - box.scrollTop - box.clientHeight <= 80;

/** A rematch keeps the unsent line for the village (public). Words for the pack or the ghosts stay with their match. */
export const carryDraft = (d: ChatDrafts, match: string): ChatDrafts =>
  d.text.main ? { match, text: { main: d.text.main } } : NO_DRAFTS;

/** A refused line gives its words back to its own channel only, and only to an empty box; a closed channel takes nothing. */
export function returnRefused(
  d: ChatDrafts,
  match: string,
  msg: { text: string; isWolf?: boolean; isGhost?: boolean },
  me: ChatViewer,
  phase: Phase
): ChatDrafts {
  const channel = channelOfMessage(msg);
  return canWriteTo(channel, me, phase) && !readDraft(d, match, channel) ? writeDraft(d, match, channel, msg.text) : d;
}

/** A line a player said, or a notice about one. Other GM and system lines stay in the log (bots read them), unshown. */
export const isTalk = (m: { isSystem?: boolean; isNotice?: boolean; senderId: string }): boolean => m.isNotice || (!m.isSystem && m.senderId !== 'sys');

/** Lines behind the number on the chat button. Never the pack's: it would tick on a Wolf's screen while the table is silent. */
export const badgeLines = (messages: Array<{ isSystem?: boolean; isNotice?: boolean; senderId: string; isWolf?: boolean; isGhost?: boolean }>, me: { isAlive: boolean }): number =>
  messages.filter((m) => isTalk(m) && !m.isWolf && (!m.isGhost || !me.isAlive)).length;

export interface ChatPeriod {
  kind: 'night' | 'day' | 'over';
  n: number;
}

/** The periods just before and after a GM line, read from its id; null when the line marks no change. */
function boundary(id: string): { before?: ChatPeriod; after: ChatPeriod } | null {
  if (id.startsWith('sys_rematch_')) return { after: { kind: 'night', n: 1 } };
  if (id.startsWith('sys_gameover_')) return { after: { kind: 'over', n: 0 } };
  const m = /^(sys_dawn|sys_dusk|lynch|tie)_.*_(\d{1,2})$/.exec(id);
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] === 'sys_dawn'
    ? { before: { kind: 'night', n }, after: { kind: 'day', n } }
    : { before: { kind: 'day', n }, after: { kind: 'night', n: n + 1 } };
}

/**
 * Which night or day each line was said in. The GM line before it says so; when the log has been trimmed past it,
 * the next one does; with neither, the match has only just begun.
 */
export function chatPeriods(all: { id: string }[]): Map<string, ChatPeriod> {
  const periods = new Map<string, ChatPeriod>();
  let now: ChatPeriod | undefined;
  let waiting: string[] = [];
  const settle = (p: ChatPeriod) => {
    for (const id of waiting) periods.set(id, p);
    waiting = [];
  };
  for (const msg of all) {
    const b = boundary(msg.id);
    if (b) {
      settle(b.before ?? { kind: 'night', n: 1 });
      now = b.after;
    } else if (now) periods.set(msg.id, now);
    else waiting.push(msg.id);
  }
  settle({ kind: 'night', n: 1 });
  return periods;
}

/** Who a chat tab may name as talking, out of everybody lit and those heard on the pack's own link (Online). */
export function tabSpeakers(tab: ChatChannel, online: boolean, lit: string[], pack: string[]): string[] {
  if (tab === 'wolf') return online ? pack : lit;
  return lit.filter((n) => !pack.includes(n));
}

/**
 * Who is speaking in a Solo match: only whoever really said something in the last 4 s, as this viewer may hear it,
 * plus the viewer on an open mic. At night that is the pack and only for a living wolf, so no light points at a role.
 */
export function soloSpeakers(
  messages: { senderId: string; timestamp: number; isSystem?: boolean; isWolf?: boolean; isGhost?: boolean }[],
  players: { id: string; name: string; isAlive: boolean }[],
  me: Player,
  phase: Phase,
  micOn: boolean,
  now: number
): string[] {
  const night = phase === 'night';
  const mine = micOn ? [me.isAlive ? me.name : `👻 ${me.name}`] : [];
  if (night && !(me.isAlive && canSeeWolfChat(me))) return [];
  const said = new Set(
    messages.filter((m) => isTalk(m) && !m.isGhost && Boolean(m.isWolf) === night && now - m.timestamp < 4000).map((m) => m.senderId)
  );
  const names = players.filter((p) => p.isAlive && said.has(p.id)).map((p) => p.name);
  return [...new Set([...names, ...mine])];
}

export const channelOfMessage = (m: { isWolf?: boolean; isGhost?: boolean }): ChatChannel => (m.isWolf ? 'wolf' : m.isGhost ? 'ghost' : 'main');

type Line = { vi: string; en: string };

/** A canned line that is not the one just said in this channel. */
function freshLine(pool: Line[], rng: () => number, avoid?: string): Line {
  const rest = pool.filter((l) => l.vi !== avoid && l.en !== avoid);
  const from = rest.length ? rest : pool;
  return from[Math.floor(rng() * from.length) % from.length];
}

const ASKS_TABLE = /\?|？|(^|\s)(ai|sao|gì|nào)(\s|$|[,.!])|who|why|what|how/i;

/** Scripted village answer (AI off / failed): says nothing about anybody's role. */
export function scriptedTableReply(humanText: string, avoid?: string, rng: () => number = Math.random): Line {
  return freshLine(
    ASKS_TABLE.test(humanText)
      ? [
          { vi: 'Mình chưa dám chắc, để nghe thêm một lượt đã.', en: 'I am not sure yet, let me hear one more round.' },
          { vi: 'Câu hỏi hay đấy. Còn bạn đang nghi ai?', en: 'Good question. Who do you suspect?' },
          { vi: 'Theo mình cứ nhìn vào phiếu của mọi người là rõ dần.', en: 'Watch how people vote and it will get clearer.' },
          { vi: 'Mình cũng đang thắc mắc chuyện đó đây.', en: 'I have been wondering about that too.' },
        ]
      : [
          { vi: 'Ừ, mình nghe đây. Bạn nói rõ thêm được không?', en: 'I hear you. Can you say a bit more?' },
          { vi: 'Ghi nhận nhé, để xem mọi người nghĩ sao.', en: 'Noted. Let us see what the others think.' },
          { vi: 'Cũng có lý, nhưng mình cần thêm chút nữa mới tin.', en: 'Fair enough, but I need a bit more to be convinced.' },
          { vi: 'Được, mình sẽ để ý chuyện đó.', en: 'Alright, I will keep an eye on that.' },
        ],
    rng,
    avoid
  );
}

/** After the match: everybody is back at one table and a bot still answers. */
export function scriptedAfterMatchReply(avoid?: string, rng: () => number = Math.random): Line {
  return freshLine(
    [
      { vi: 'Ván này căng thật, làm ván nữa không?', en: 'That was a tense one. Another round?' },
      { vi: 'Haha, giờ biết hết vai rồi mới thấy mình bị lừa.', en: 'Haha, now that the roles are out I see I was fooled.' },
      { vi: 'Chơi hay lắm, ván sau mình gỡ.', en: 'Well played, I will get you next time.' },
      { vi: 'Đúng đó, xem lại diễn biến thấy buồn cười ghê.', en: 'True, the replay of that is pretty funny.' },
    ],
    rng,
    avoid
  );
}

const ASKS = /giết|cắn|ai\b|\?|kill|bite|who/i;

/** Scripted pack reply (AI off / failed). `prey` = a victim the bot proposes when the teammate named none. */
export function scriptedWolfReply(
  humanText: string,
  players: Player[],
  prey: Player | null,
  rng: () => number = Math.random,
  avoid?: string
): Line {
  const pick = (a: Line[]) => freshLine(a, rng, avoid);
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
      { vi: `Tôi nghĩ nên cắn ${n}, nó có uy với dân, nói là dân nghe.`, en: `I think we bite ${n}; they seem influential with the village.` },
      { vi: `Cắn ${n} đi, nó ít bị nghi nhất nên chắc đang giữ vai quan trọng.`, en: `Bite ${n}: least suspected, so probably holding a key role.` },
    ]);
  }
  return pick([
    { vi: 'Ừ, tôi nghe đây, bạn chọn ai thì tôi theo.', en: 'Yeah, I am listening. I will go with your pick.' },
    { vi: 'Đừng chọn người đang bị dân nghi, cắn người được tin mới có lợi.', en: 'Do not pick someone the village already suspects; bite someone they trust.' },
    { vi: 'Ok, mình nghe. Chốt tên đi rồi cả bầy làm cho gọn.', en: 'Ok, I hear you. Name one and the pack goes for it.' },
  ]);
}

/** What the pack bot says by day (AI off / failed): about the vote and the table, never about the night's bite. */
export function scriptedPackDayReply(wish: { name: string; spare: boolean; agree: boolean } | null, avoid?: string, rng: () => number = Math.random): Line {
  const n = wish?.name ?? '';
  const pool: Line[] = !wish
    ? [
        { vi: 'Mình nghe đây. Chốt giúp một tên để bỏ phiếu cho gọn.', en: 'I am listening. Name one so we vote cleanly.' },
        { vi: 'Cứ bám theo ai dân đang nghi, mình đừng ra mặt trước.', en: 'Ride whoever the village suspects; let us not lead it.' },
        { vi: 'Đừng bỏ phiếu giống hệt nhau, dân để ý đó.', en: 'Do not vote in lockstep, people notice.' },
        { vi: 'Ừ, nói ngoài làng cẩn thận, đừng bênh nhau lộ liễu.', en: 'Yeah, careful out there, no obvious defending each other.' },
      ]
    : wish.spare
      ? wish.agree
        ? [
            { vi: `Ừ, tha ${n}. Mình tìm người khác.`, en: `Yes, leave ${n}. I will pick someone else.` },
            { vi: `Được, hôm nay không đụng ${n}.`, en: `Fine, we do not touch ${n} today.` },
          ]
        : [
            { vi: `Tha ${n} cũng được, nhưng dân dồn vào đó thì mình theo cho đỡ lộ.`, en: `Maybe, but if the village piles on ${n} I will go with them.` },
            { vi: `Mình chưa chắc nên giữ ${n} đâu, để xem thêm.`, en: `I am not sure ${n} is worth keeping, let us see.` },
          ]
      : wish.agree
        ? [
            { vi: `Ừ, dồn ${n} đi. Mình vote theo, nhưng đừng vote sát giờ nhau.`, en: `Yes, ${n}. I will vote with you, just not right after you.` },
            { vi: `Được, ${n} nhé. Mình nói bóng gió cho dân theo.`, en: `Ok, ${n}. I will nudge the village that way.` },
          ]
        : [
            { vi: `Khoan, đẩy ${n} lúc này dễ bị soi lại mình. Tính kỹ đã.`, en: `Wait, pushing ${n} now could turn eyes on us. Think first.` },
            { vi: `Mình ngại ${n}, dân chưa nghi mà mình đẩy là lộ.`, en: `Not keen on ${n}: nobody suspects them, pushing shows our hand.` },
          ];
  return freshLine(pool, rng, avoid);
}

/** A bot leading the vote with no line from the model still answers for itself. */
export function scriptedDefence(avoid?: string, rng: () => number = Math.random): Line {
  return freshLine(
    [
      { vi: 'Khoan đã, treo mình thì phí một phiếu. Xem lại ai đang im đi.', en: 'Wait, hanging me wastes the vote. Look at who has been quiet.' },
      { vi: 'Mình không làm gì mờ ám cả, mọi người nghĩ kỹ rồi hãy bỏ phiếu.', en: 'I have done nothing shady, think before you vote.' },
      { vi: 'Dồn vào mình nhanh quá đấy. Ai khởi xướng thì nên xem lại người đó.', en: 'You piled on me very fast. Look at whoever started it.' },
    ],
    rng,
    avoid
  );
}

/** A pack bot whose ballot is already in, asked for another name: it says it is keeping it. */
export function scriptedPackVoted(avoid?: string, rng: () => number = Math.random): Line {
  return freshLine(
    [
      { vi: 'Mình bỏ phiếu rồi, giờ đổi là dân để ý. Mình giữ nguyên.', en: 'I have voted; switching now would be noticed. I am keeping it.' },
      { vi: 'Phiếu mình bỏ rồi, để yên cho đỡ lộ.', en: 'My vote is in, better leave it so nobody looks at us.' },
    ],
    rng,
    avoid
  );
}

/** The pack bot's one opening line of the day. */
export function scriptedPackOpener(avoid?: string, rng: () => number = Math.random): Line {
  return freshLine(
    [
      { vi: 'Hôm nay mình dồn phiếu ai? Đừng bỏ sát nhau quá nhé.', en: 'Who do we put votes on today? Not too close together.' },
      { vi: 'Trời sáng rồi, nói ngoài làng cẩn thận. Có định đẩy ai không?', en: 'It is day, careful what you say out there. Pushing anyone?' },
      { vi: 'Dân đang nghi ai thì mình hùa nhẹ thôi, đừng ra mặt.', en: 'Whoever they suspect, we lean along quietly, no leading.' },
    ],
    rng,
    avoid
  );
}

/** Max bots answering ONE ghost message. */
export const GHOST_REPLIERS = 2;

/** Ghost channel is audible only to dead players of an active match. */
export const canSeeGhostChat = (v: { isAlive: boolean } | null | undefined): boolean => Boolean(v && !v.isAlive);

/** Drops ghost-channel messages unless the viewer is dead. */
export function filterGhostChat<T extends { isGhost?: boolean }>(msgs: T[], viewer: { isAlive: boolean } | null | undefined): T[] {
  return canSeeGhostChat(viewer) ? msgs : msgs.filter((m) => !m.isGhost);
}

/** Scripted ghost reply (AI off / failed): spectator banter, never addressed to the living. */
export function scriptedGhostReply(humanText: string, rng: () => number = Math.random, avoid?: string): Line {
  const pick = (a: Line[]) => freshLine(a, rng, avoid);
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

/** Whether anybody else (bot or person) can answer in this channel. Uses only the roles this viewer was sent. */
export const channelHasCompany = (channel: ChatChannel, meId: string, players: { id: string; isAlive: boolean; roleId?: RoleId }[], phase: Phase): boolean =>
  players.some((p) => p.id !== meId && (channel === 'wolf' ? canSeeWolfChat(p) : channel === 'ghost' ? !p.isAlive : phase === 'game_over' || p.isAlive));

/**
 * Lines from the server join the log by id. One marked unsent that comes back did arrive: the mark goes (`landed` hears
 * of it). The same list when nothing changed.
 */
export function joinChat<T extends { id: string; unsent?: boolean }>(log: T[], incoming: T[], landed?: (m: T) => void): T[] {
  const come = new Set(incoming.map((m) => m.id));
  const have = new Set(log.map((m) => m.id));
  const arrived = log.filter((m) => m.unsent && come.has(m.id));
  const fresh = incoming.filter((m) => !have.has(m.id));
  if (!arrived.length && !fresh.length) return log;
  arrived.forEach((m) => landed?.(m));
  return [...log.map((m) => (arrived.includes(m) ? { ...m, unsent: undefined } : m)), ...fresh];
}
