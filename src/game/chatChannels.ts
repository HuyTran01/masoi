// Chat channel rules (pure, shared by Solo client, server and bots).
// main = day only · ghost = dead only · wolf = living wolves only, all match long.
import { JOKE_RE, mentionsName, plainName, readWish, type PackWish, type WishWords } from './botAi.ts';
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

const BITE_VERB = 'cắn|can|giết|giet|thịt|thit|xử|bite|kill';
const BITE_AIM = `${BITE_VERB}|chọn|chon|chốt|chot`;
const BITE_SPARE = `tha|đừng|dung|chớ|khoan|né|chừa|để yên|bỏ qua|giữ|trừ(?!\\s+khử)|don'?t|do not|never|spare|(?:không|khong|k|ko) n[êe]n|(?:k|ko|không|khong|hông|hong|khỏi)(?=\\s+(?:${BITE_AIM}|đụng)(?!\\p{L}))|ne(?=\\s+(?:\\S+\\s+){0,2}ra(?!\\p{L}))|(?<!why )(?:not(?=\\s+(?:bite|kill))|shouldn'?t)`;
const word = (list: string, flags: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, flags);
const BITE_WORDS: WishWords = { verbs: word(`${BITE_AIM}|${BITE_SPARE}|đụng`, 'giu'), spare: word(BITE_SPARE, 'iu'), aim: word(BITE_AIM, 'iu'), bareName: true };

/**
 * What living non-wolves the pack channel asked to bite and to leave alone, latest word winning. A given name is
 * enough after a command word; without one only a name written out on its own counts, so a remark is no order.
 */
export function packBiteWish(lines: string[], players: Player[]): PackWish {
  return readWish(lines, players.map((p) => ({ id: p.id, name: p.name ?? '', isAlive: p.isAlive && !isPackRole(p.roleId) })), BITE_WORDS);
}

/** The living non-wolf one line proposes as the victim, else null. */
export function namedPrey(text: string, players: Player[]): Player | null {
  const { target } = packBiteWish([text], players);
  return players.find((p) => p.id === target) ?? null;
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

// the last line was typed in somebody's own mouth: its own word for "I", words in full, capitals and stops
const core = (s: string) =>
  s.toLowerCase().replace(/(?<![\p{L}])(?:t|tui|tớ|tôi|mình|em|anh|chị|r|rồi|k|ko|không|v|z|vậy|đc|được|mn|mọi người)(?![\p{L}])/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** A canned line that is not the one just said in this channel. */
function freshLine(pool: Line[], rng: () => number, avoid?: string): Line {
  const rest = pool.filter((l) => core(l.vi) !== core(avoid ?? '') && l.en !== avoid);
  const from = rest.length ? rest : pool;
  return from[Math.floor(rng() * from.length) % from.length];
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
      { vi: `ok cắn ${n}`, en: `ok bite ${n}` },
      { vi: `ừ cắn ${n} đi, nó đang được tin`, en: `yeah bite ${n}, they trust that one` },
      { vi: `${n} hả, oke cắn ${n}`, en: `${n}? fine, bite ${n}` },
    ]);
  }
  const spare = packBiteWish([humanText], players).spare;
  const left = players.find((p) => p.id === spare[0]);
  if (left) {
    const n = plainName(left.name);
    return pick([
      { vi: `oke tha ${n}`, en: `ok spare ${n}` },
      { vi: `ừ k đụng ${n}`, en: `fine, spare ${n}` },
    ]);
  }
  if (prey && ASKS.test(humanText)) {
    const n = prey.name;
    return pick([
      { vi: `cắn ${n} đi, làng nghe nó lắm`, en: `bite ${n}, the village listens to them` },
      { vi: `cắn ${n} đi, chưa ai nghi nó`, en: `bite ${n}, nobody suspects them` },
    ]);
  }
  return pick([
    { vi: 'chọn đi, t theo', en: 'u pick, im in' },
    { vi: 'ai giờ, chốt đi', en: 'who then' },
  ]);
}

/** What the pack bot says by day (AI off / failed): about the vote and the table, never about the night's bite. */
export function scriptedPackDayReply(wish: { name: string; spare: boolean; agree: boolean } | null, avoid?: string, rng: () => number = Math.random): Line {
  const n = wish?.name ?? '';
  const pool: Line[] = !wish
    ? [
        { vi: 'vote ai nói đi', en: 'who are we voting' },
        { vi: 'làng nghi ai mình hùa', en: 'just follow the village' },
        { vi: 'đừng vote y chang nha', en: 'dont vote identical' },
        { vi: 'đừng bênh nhau lộ quá', en: 'no obvious defending' },
      ]
    : wish.spare
      ? wish.agree
        ? [
            { vi: `oke k vote ${n}`, en: `ok I won't vote ${n}` },
            { vi: `ừ k đụng ${n}`, en: `sure, spare ${n}` },
          ]
        : [
            { vi: `giữ ${n} cũng được, mà làng dồn thì t theo nha`, en: `maybe, but if they pile on ${n} I will go with them` },
            { vi: `giữ ${n} làm chi ta`, en: `why keep ${n} though, not sure` },
          ]
      : wish.agree
        ? [
            { vi: `oke vote ${n}, lệch nhau ra`, en: `ok I vote ${n}, stagger it` },
            { vi: `vote ${n} đi, t mớm cho làng`, en: `ok I vote ${n}, ill nudge them` },
          ]
        : [
            { vi: `khoan, k vote ${n} đâu, đẩy dễ lộ`, en: `wait, I won't vote ${n}, that looks bad on us` },
            { vi: `k vote ${n} đâu, chưa ai nghi, đẩy kỳ lắm`, en: `I won't vote ${n}, nobody suspects them` },
          ];
  return freshLine(pool, rng, avoid);
}

/** A pack bot whose ballot is already in and is asked for another name says where it is, nothing more. */
export function scriptedPackVoted(ballot: string | null): Line {
  return ballot ? { vi: `t vote ${ballot} r`, en: `already voted, I vote ${ballot}` } : { vi: 't bỏ trắng r', en: 'already voted, I abstain' };
}

/** The pack bot's one opening line of the day. */
export function scriptedPackOpener(avoid?: string, rng: () => number = Math.random): Line {
  return freshLine(
    [
      { vi: 'nay vote ai', en: 'who today' },
      { vi: 'định đẩy ai k', en: 'pushing anyone?' },
      { vi: 'hùa nhẹ thôi nha', en: 'keep it low' },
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
      { vi: 'coi tiếp đi, hay đó', en: 'keep watching lol' },
      { vi: 't thấy hết r, đoán đi =))', en: 'i can see it all, guess' },
      { vi: 'nhìn họ vote mà đau tim', en: 'watching them vote is pain' },
    ]);
  }
  return pick([
    { vi: 'ngồi coi cũng vui', en: 'dead but entertained' },
    { vi: 'dưới kia đánh dở ghê', en: 'they are so bad at this' },
    { vi: 'chờ coi treo nhầm ai nữa', en: 'who do they misfire on next' },
    { vi: 'chết cũng sướng, khỏi lo', en: 'no more worrying, nice' },
    { vi: 'biết ai lừa chắc sốc', en: 'they would be so shocked' },
    { vi: 'nhìn họ vote mà đau tim', en: 'watching them vote is pain' },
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
