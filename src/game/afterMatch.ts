// After the match the table still talks: two or three bots react to the roles coming out, each to what happened to it.
// The code picks who and hands over the fact as ids; the model only finds the words. Shared by Solo and Online.
import { ABSTAIN, plainName, type BotAiDecision, type BotAiView } from './botAi.ts';
import { personaOf, honorific } from './botPersona.ts';
import type { MatchStory } from './matchStory.ts';
import { ROLES } from './roles.ts';
import { casualNames, falseAccount, readsOut, shortNames, styleLine, typingMs } from './botVoice.ts';
import type { Player, RoleId } from '../types/game.ts';

export type AfterHook =
  /** Hanged while not a Wolf; `by`: who voted for it. */
  | { t: 'hanged_wrong'; day: number; by: string[] }
  /** Stood by a Wolf. */
  | { t: 'trusted_wolf'; who: string }
  /** `since`: a Cursed bitten that night, a villager until then. */
  | { t: 'wolf_won'; since?: number }
  /** A Wolf the village hanged, or one still standing as the pack lost (day 0). */
  | { t: 'wolf_caught'; day: number; since?: number }
  /** Voted against a person. */
  | { t: 'dogged'; who: string; day: number }
  /** Voted for a Wolf that hanged that day. */
  | { t: 'caught_wolf'; who: string; day: number }
  /** Nothing of its own: only now learns who the Wolf was. */
  | { t: 'found_out'; who: string };

export interface AfterView {
  hook: AfterHook;
  winner: string;
  /** Every seat's role: the match is over. */
  roles: Record<string, RoleId>;
  /** Every ballot of the match as [day, voter, target or 'abstain']. */
  ballots?: Array<[number, string, string]>;
}

/** The ballots as the final board shows them. */
export const matchBallots = (story: MatchStory | null | undefined, players: ReadonlyArray<{ id: string }>): Array<[number, string, string]> =>
  (story?.ch ?? []).flatMap((c) => (c.k === 'day' ? (c.votes ?? []) : []).flatMap(([from, to]): Array<[number, string, string]> => (players[from] ? [[c.r, players[from].id, players[to]?.id ?? ABSTAIN]] : [])));

export interface AfterInput {
  players: ReadonlyArray<Pick<Player, 'id' | 'roleId' | 'isBot'>>;
  story?: MatchStory | null;
  winner: string;
  /** Whom each bot trusted when the match ended. */
  trusts: Record<string, readonly string[] | undefined>;
}

const wolf = (r: RoleId | undefined) => Boolean(r && ROLES[r]?.faction === 'werewolf');

const bounded = (words: string) => `(?<![\\p{L}])(?:${words})(?![\\p{L}])`;
const WRONGED = new RegExp(bounded('bị (?:treo |vote )?oan|oan (?:quá|ghê|nghen|nha|thiệt)|(?:t|tui|tao|mình|tớ) (?:là )?dân|i was innocent|i am innocent|wrongly'), 'iu');
const GLOATS = new RegExp(bounded('ráng chịu (?:đi|nha|nghen)|lêu lêu|lừa (?:được )?(?:cả làng|hết|tụi|mấy)|(?:t|tui|tao|mình|tớ|phe (?:mình|tui|t)) thắng|thắng rồi (?:nha|nè)|we won|i won|too easy|ez'), 'iu');
const NOT_REALLY = new RegExp(bounded('tưởng|suýt|không|k|ko|chưa|gần|định|đừng|sao|almost|never|not'), 'iu');

/** A line about the match just ended that the cards say is not so. */
export function afterFault(line: string, view: Pick<BotAiView, 'self' | 'players' | 'after'>): boolean {
  const a = view.after;
  if (!a) return false;
  const me = view.self.id;
  const full = view.players.map((p) => plainName(p.name));
  const short = shortNames(full);
  const who = new Map<string, string>();
  view.players.forEach((p, i) => [full[i], short.get(full[i])!].forEach((n) => who.set(n.normalize('NFC').toLowerCase(), p.id)));
  for (const self of ['t', 'tui', 'tao', 'mình', 'tớ', 'i', "i'm"]) who.set(self, me);
  const names = [...who.keys()].sort((x, y) => y.length - x.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const low = line.normalize('NFC').toLowerCase();
  // "X là Sói", "tui đâu phải dân": every side tied to a name has to be the side on the card
  const tied = new RegExp(`(?<![\\p{L}])(${names})(?:'s)?\\s+((?:(?:đúng|thật|cũng|chính|lại|đâu|was|is)\\s+)*)((?:không|k|ko|chẳng|not)\\s+(?:phải\\s+)?|phải\\s+)?(?:(?:là|làm)\\s+)?(?:(?:một|a|the|con)\\s+)?(sói|ma sói|wolf|werewolf|dân|villager)(?![\\p{L}])`, 'gu');
  for (const m of low.matchAll(tied)) {
    const before = low.slice(0, m.index).split(/[.!?…;,]/).pop()!;
    // what somebody thought at the time is not a claim about the card
    if (/(?<![\p{L}])(?:tưởng|nghĩ|nghi|ngờ|sợ|nếu|thought|if)(?![\p{L}])/u.test(before) || /^\s*(?:hả|à|\?)/u.test(low.slice(m.index! + m[0].length))) continue;
    const no = /không|chẳng|not|(?<![\p{L}])(?:k|ko)(?![\p{L}])/u.test(m[3] ?? '') || /đâu/u.test(m[2]);
    const saysWolf = /sói|wolf/u.test(m[4]);
    if (wolf(a.roles[who.get(m[1])!]) !== (saysWolf !== no)) return true;
  }
  const mine = a.roles[me];
  if (wolf(mine) && WRONGED.test(low)) return true;
  // the side that lost does not crow
  const won = a.winner === 'werewolves' ? wolf(mine) : a.winner === 'villagers' ? !wolf(mine) && mine !== 'tanner' : undefined;
  const crow = GLOATS.exec(low);
  // naming the winners before it is a loser's "well played", not crowing: "làng thắng rồi nè"
  const theirs = a.winner === 'werewolves' ? 'sói|wolves|werewolves' : 'dân|làng|villagers|village';
  return won === false && Boolean(crow) && !NOT_REALLY.test(low.slice(0, crow!.index)) && !new RegExp(bounded(theirs), 'u').test(low.slice(0, crow!.index));
}

/** Two or three bots with something of their own to say, the most telling first. */
export function pickReactors(i: AfterInput, rng: () => number = Math.random): Array<{ botId: string; hook: AfterHook }> {
  const { players, story, winner } = i;
  const bots = players.filter((p) => p.isBot);
  const days = (story?.ch ?? []).filter((c) => c.k === 'day');
  const hanged = days.flatMap((c) => c.ev.flatMap((e) => (e.t === 'lynch' && players[e.to] ? [{ day: c.r, id: players[e.to].id, by: (c.votes ?? []).filter(([, to]) => to === e.to).flatMap(([from]) => (players[from] ? [players[from].id] : [])) }] : [])));
  const votes = days.flatMap((c) => (c.votes ?? []).flatMap(([from, to]) => (players[from] && players[to] ? [{ day: c.r, from: players[from].id, to: players[to].id }] : [])));
  const roleOf = (id: string) => players.find((p) => p.id === id)?.roleId;
  const person = (id: string) => players.some((p) => p.id === id && !p.isBot);

  const hooks: Array<(p: (typeof bots)[number]) => AfterHook | null> = [
    (p) => {
      const h = !wolf(p.roleId) && p.roleId !== 'tanner' && hanged.find((x) => x.id === p.id);
      return h ? { t: 'hanged_wrong', day: h.day, by: h.by } : null;
    },
    (p) => {
      const who = !wolf(p.roleId) && i.trusts[p.id]?.find((id) => wolf(roleOf(id)));
      return who ? { t: 'trusted_wolf', who } : null;
    },
    (p) => {
      if (!wolf(p.roleId)) return null;
      const seat = players.indexOf(p);
      const since = story?.ch?.find((c) => c.ev.some((e) => e.t === 'bite' && e.to === seat && e.out === 'turn'))?.r;
      const turned = since ? { since } : {};
      return winner === 'werewolves' ? { t: 'wolf_won', ...turned } : winner === 'villagers' ? { t: 'wolf_caught', day: hanged.find((x) => x.id === p.id)?.day ?? 0, ...turned } : null;
    },
    (p) => {
      const v = votes.find((x) => x.from === p.id && person(x.to));
      return v ? { t: 'dogged', who: v.to, day: v.day } : null;
    },
    (p) => {
      const h = !wolf(p.roleId) && hanged.find((x) => wolf(roleOf(x.id)) && x.by.includes(p.id));
      return h ? { t: 'caught_wolf', who: h.id, day: h.day } : null;
    },
    (p) => {
      const found = !wolf(p.roleId) && players.find((x) => wolf(x.roleId));
      return found ? { t: 'found_out', who: found.id } : null;
    },
  ];
  const shuffled = bots.map((p) => ({ p, at: rng() })).sort((a, b) => a.at - b.at).map((x) => x.p);
  const out: Array<{ botId: string; hook: AfterHook }> = [];
  const take = (of: (typeof hooks)[number]) => {
    for (const p of shuffled) {
      const hook = !out.some((x) => x.botId === p.id) && of(p);
      if (hook) return void out.push({ botId: p.id, hook });
    }
  };
  // one of each kind first, so three bots do not say the same thing
  for (const of of hooks.slice(0, -1)) if (out.length < 3) take(of);
  // then another of a kind, or somebody who only now learns: two voices at least
  for (const of of hooks) if (out.length < 2) take(of);
  return out;
}

/** The view's after-match part from untrusted input (a Solo client): ids of this table and known codes only. */
export function cleanAfter(raw: unknown, ids: ReadonlySet<string>): AfterView | undefined {
  const a = raw as Partial<AfterView> | null | undefined;
  const h = a?.hook as Record<string, unknown> | undefined;
  if (!a || !h || !['villagers', 'werewolves', 'lovers', 'tanner', 'draw'].includes(String(a.winner))) return undefined;
  const id = (v: unknown) => (typeof v === 'string' && ids.has(v) ? v : null);
  const day = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 100 ? (v as number) : null);
  let hook: AfterHook | null = null;
  const since = day(h.since) ? { since: day(h.since)! } : {};
  if (h.t === 'wolf_won') hook = { t: 'wolf_won', ...since };
  else if ((h.t === 'trusted_wolf' || h.t === 'found_out') && id(h.who)) hook = { t: h.t, who: id(h.who)! };
  else if (h.t === 'wolf_caught' && day(h.day) !== null) hook = { t: 'wolf_caught', day: day(h.day)!, ...since };
  else if (h.t === 'hanged_wrong' && day(h.day) !== null && Array.isArray(h.by)) hook = { t: 'hanged_wrong', day: day(h.day)!, by: h.by.map(id).filter((x): x is string => Boolean(x)).slice(0, 8) };
  else if ((h.t === 'dogged' || h.t === 'caught_wolf') && id(h.who) && day(h.day) !== null) hook = { t: h.t, who: id(h.who)!, day: day(h.day)! };
  if (!hook) return undefined;
  const roles: Record<string, RoleId> = {};
  for (const [k, r] of Object.entries(a.roles && typeof a.roles === 'object' ? a.roles : {})) if (ids.has(k) && Object.prototype.hasOwnProperty.call(ROLES, String(r))) roles[k] = r as RoleId;
  const ballots = (Array.isArray(a.ballots) ? a.ballots : [])
    .filter((b): b is [number, string, string] => Array.isArray(b) && day(b[0]) !== null && ids.has(String(b[1])) && (ids.has(String(b[2])) || b[2] === ABSTAIN))
    .slice(-200);
  return { hook, winner: String(a.winner), roles, ...(ballots.length ? { ballots } : {}) };
}

export interface AfterRoom {
  /** This bot's after-match view as the table stands now; null once that match is no longer on screen. */
  view(botId: string): BotAiView | null;
  name(botId: string): string;
  ask(view: BotAiView): Promise<BotAiDecision | null>;
  typing(botId: string, ms: number): void;
  post(botId: string, line: { vi: string; en: string }): void;
  sleep(ms: number): Promise<void>;
  now(): number;
  rng(): number;
  /** Everything the people at the table have typed. */
  theirs?(): string[];
}

/** When each of the lines is due after the verdict: inside 3 to 15 seconds. */
const DUE = [3500, 7500, 11_500];
/** An answer later than this has missed the moment. */
const TOO_LATE_MS = 15_000;

/** Asks them all at once, so nobody waits on a model, then lets them speak one after another. No canned stand-ins. */
export async function runAfterTalk(room: AfterRoom, picks: ReadonlyArray<{ botId: string }>): Promise<void> {
  const start = room.now();
  const answers = picks.map((p) => {
    const view = room.view(p.botId);
    return view ? room.ask(view).catch(() => null) : Promise.resolve(null);
  });
  const said: string[] = [];
  for (let i = 0; i < picks.length; i++) {
    let d = await answers[i]; // the AI service has its own time limit
    if (room.now() - start > TOO_LATE_MS) return;
    const { botId } = picks[i];
    const view = room.view(botId);
    if (!view) return;
    const persona = personaOf(room.name(botId));
    const names = view.players.map((p) => p.name);
    const style = (x: BotAiDecision | null) => {
      const vi = x?.kind === 'chat' ? x.vi ?? x.en : undefined;
      return x?.kind === 'chat' && vi ? { vi: styleLine(casualNames(vi, names, honorific, view.lang === 'en'), persona, names), en: styleLine(casualNames(x.en ?? vi, names, undefined, true), persona, names) } : null;
    };
    let line = style(d);
    // against the cards: written again once, and if it is still not so, silence
    if (line && (afterFault(line.vi, view) || afterFault(line.en, view))) {
      d = await room.ask({ ...view, redo: line.vi }).catch(() => null);
      if (room.now() - start > TOO_LATE_MS) return;
      line = style(d);
      if (line && (afterFault(line.vi, view) || afterFault(line.en, view))) continue;
    }
    if (!line?.vi || said.includes(line.vi)) continue;
    const name = (id: string) => plainName(view.players.find((p) => p.id === id)?.name ?? '');
    const truth = { names: view.players.map((p) => plainName(p.name)), self: name(botId), claimed: view.players.map((p) => plainName(p.name)), seer: true, past: false, mine: name(view.after?.ballots?.filter((b) => b[1] === botId).pop()?.[2] ?? ''), voted: (view.after?.ballots ?? []).map(([, a, b]) => [name(a), name(b)] as [string, string]), to: said.length ? [name(picks[i - 1].botId)] : [] };
    if (view.after?.ballots && falseAccount(line.vi, truth)) continue;
    // nobody's mouth is borrowed after the match either
    const typed = room.theirs?.() ?? [];
    if (readsOut(line.vi, typed) || readsOut(line.en, typed)) continue;
    said.push(line.vi);
    const typing = typingMs(line.vi, persona);
    const early = start + DUE[Math.min(i, DUE.length - 1)] + room.rng() * 1000 - typing - room.now();
    if (early > 0) await room.sleep(early);
    if (!room.view(botId)) return;
    room.typing(botId, typing);
    await room.sleep(typing);
    if (!room.view(botId)) return;
    room.post(botId, line);
  }
}
