// After the match the table still talks: two or three bots react to the roles coming out, each to what happened to it.
// The code picks who and hands over the fact as ids; the model only finds the words. Shared by Solo and Online.
import { brainOn } from './botBrain.ts';
import { escapeRe } from './escapeRe.ts';
import { ABSTAIN, LOW_WAIT_MS, plainName, type BotAiDecision, type BotAiView } from './botAi.ts';
import { personaOf, honorific } from './botPersona.ts';
import type { MatchStory } from './matchStory.ts';
import { ROLES } from './roles.ts';
import { casualNames, falseAccount, foul, inVoice, ownSelf, readsOut, shortNames, styleLine, typingMs, VOICE_OF, type Voice } from './botVoice.ts';
import type { Player, RoleId } from '../types/game.ts';

export type AfterHook =
  /** The Tanner got its rope and won alone; `by`: who fell for it. */
  | { t: 'tanner_won'; day: number; by: string[] }
  /** Hanged while not a Wolf; `by`: who voted for it. */
  | { t: 'hanged_wrong'; day: number; by: string[] }
  /** Stood by a Wolf. */
  | { t: 'trusted_wolf'; who: string }
  /** `since`: a Cursed bitten that night, a villager until then. */
  | { t: 'wolf_won'; since?: number; feat?: WolfFeat }
  /** A Wolf the village hanged (`by`: who voted for it), or one still standing as the pack lost (day 0). */
  | { t: 'wolf_caught'; day: number; since?: number; by?: string[] }
  /** Voted against a person. */
  | { t: 'dogged'; who: string; day: number }
  /** Voted for a Wolf that hanged that day. */
  | { t: 'caught_wolf'; who: string; day: number }
  /** Nothing of its own: only now learns who the Wolf was. */
  | { t: 'found_out'; who: string };

/** The one true thing a winning Wolf has to crow about. */
export type WolfFeat =
  /** The village hanged `who`, no Wolf, with this Wolf's own ballot. */
  | { k: 'hung'; day: number; who: string }
  /** `by` voted for this Wolf that day and it was not hanged. */
  | { k: 'dodged'; day: number; by: string[] }
  /** `by`, no Wolf, voted as this Wolf did, for `who`, no Wolf either. */
  | { k: 'backed'; day: number; by: string[]; who: string };

export interface AfterView {
  hook: AfterHook;
  winner: string;
  /** Every seat's role: the match is over. */
  roles: Record<string, RoleId>;
  /** Every ballot of the match as [day, voter, target or 'abstain']. */
  ballots?: Array<[number, string, string]>;
  /** Every day of the match as [day, who the village hanged, or '' for nobody]. */
  hangs?: Array<[number, string]>;
}

export const matchHangs = (story: MatchStory | null | undefined, players: ReadonlyArray<{ id: string }>): Array<[number, string]> =>
  (story?.ch ?? []).flatMap((c) => (c.k === 'day' ? [[c.r, c.ev.flatMap((e) => (e.t === 'lynch' && players[e.to] ? [players[e.to].id] : []))[0] ?? ''] as [number, string]] : []));

/** The ballots as the final board shows them. */
export const matchBallots = (story: MatchStory | null | undefined, players: ReadonlyArray<{ id: string }>): Array<[number, string, string]> =>
  (story?.ch ?? []).flatMap((c) => (c.k === 'day' ? (c.votes ?? []) : []).flatMap(([from, to]): Array<[number, string, string]> => (players[from] ? [[c.r, players[from].id, players[to]?.id ?? ABSTAIN]] : [])));

export interface AfterInput {
  players: ReadonlyArray<Pick<Player, 'id' | 'roleId' | 'isBot'>>;
  story?: MatchStory | null;
  winner: string;
  /** Whom each bot trusted when the match ended. */
  trusts: Record<string, readonly string[] | undefined>;
  /** Whom each bot had spoken against in chat. */
  accused?: Record<string, readonly string[] | undefined>;
}

const wolf = (r: RoleId | undefined) => Boolean(r && ROLES[r]?.faction === 'werewolf');
/** A Wolf one may call a Wolf: the Traitor is on that side but is no Wolf, and knows no pack. */
const biter = (r: RoleId | undefined) => wolf(r) && r !== 'traitor';

const bounded = (words: string) => `(?<![\\p{L}])(?:${words})(?![\\p{L}])`;
const WRONGED = new RegExp(bounded('bị (?:treo |vote )?oan|oan (?:quá|ghê|nghen|nha|thiệt)|(?:t|tui|tao|mình|tớ) (?:là )?dân|i was innocent|i am innocent|wrongly'), 'iu');
const GLOATS = new RegExp(bounded('ráng chịu (?:đi|nha|nghen)|lêu lêu|lừa (?:được )?(?:cả làng|hết|tụi|mấy)|(?:t|tui|tao|mình|tớ|phe (?:mình|tui|t)) thắng|thắng rồi (?:nha|nè)|we won|i won|too easy|ez'), 'iu');
/** The card and the winner only: what a loser may not say of itself. */
const INNOCENT = new RegExp(bounded('(?:t|tui|tao|mình|tớ) (?:là )?dân|i was innocent|i am innocent'), 'iu');
const OWN_WIN = new RegExp(bounded('(?:t|tui|tao|mình|tớ|phe (?:mình|tui|t)) thắng|we won|i won'), 'iu');
const NOT_REALLY = new RegExp(bounded('tưởng|suýt|không|k|ko|chưa|gần|định|đừng|sao|almost|never|not'), 'iu');

/** A line about the match just ended that the cards say is not so. */
export function afterFault(line: string, view: Pick<BotAiView, 'self' | 'players' | 'after'>): boolean {
  const a = view.after;
  if (!a) return false;
  // a bot's own head is held to what happened only: not to a tone, a manner or a guess at what was meant
  const brain = brainOn();
  const me = view.self.id;
  const full = view.players.map((p) => plainName(p.name));
  const short = shortNames(full);
  const who = new Map<string, string>();
  view.players.forEach((p, i) => [full[i], short.get(full[i])!].forEach((n) => who.set(n.normalize('NFC').toLowerCase(), p.id)));
  for (const self of ['t', 'tui', 'tao', 'mình', 'tớ', 'i', "i'm"]) who.set(self, me);
  const names = [...who.keys()].sort((x, y) => y.length - x.length).map((n) => escapeRe(n)).join('|');
  const low = line.normalize('NFC').toLowerCase();
  // "X là Sói", "tui đâu phải dân": every side tied to a name has to be the side on the card
  const tied = new RegExp(`(?<![\\p{L}])(${names})(?:'s)?\\s+((?:(?:đúng|thật|cũng|chính|lại|đâu|was|is)\\s+)*)((?:không|k|ko|chẳng|not)\\s+(?:phải\\s+)?|phải\\s+)?(?:(?:là|làm)\\s+)?(?:(?:một|a|the|con)\\s+)?(sói|ma sói|wolf|werewolf|dân|villager)(?![\\p{L}])`, 'gu');
  for (const m of low.matchAll(tied)) {
    const before = low.slice(0, m.index).split(/[.!?…;,]/).pop()!;
    // what somebody thought at the time is not a claim about the card
    if (/(?<![\p{L}])(?:tưởng|nghĩ|nghi|ngờ|sợ|nếu|thought|if)(?![\p{L}])/u.test(before) || /^\s*(?:hả|à|\?)/u.test(low.slice(m.index! + m[0].length))) continue;
    const no = /không|chẳng|not|(?<![\p{L}])(?:k|ko)(?![\p{L}])/u.test(m[3] ?? '') || /đâu/u.test(m[2]);
    const saysWolf = /sói|wolf/u.test(m[4]);
    const card = a.roles[who.get(m[1])!];
    if (card !== 'traitor' && wolf(card) !== (saysWolf !== no)) return true;
  }
  // the Seer the village hanged was the real one
  if (a.hook.t === 'wolf_won' && a.hook.feat && 'who' in a.hook.feat && a.roles[a.hook.feat.who] === 'seer' && /tiên tri (?:giả|dỏm)|fake seer/u.test(low)) return true;
  // the feeling is to be had, not named
  if (!brain && /hả hê/u.test(low)) return true;
  // a day number reads like the minutes of a meeting
  if (!brain && /(?<![\p{L}])(?:ngày|đêm|hôm|day|night) \d/u.test(low)) return true;
  const mine = a.roles[me];
  // "X bị treo oan" about somebody else is not a claim to have been wronged oneself
  const ownWrong = low.replace(new RegExp(`(?<![\\p{L}])(${names}) (?:(?:cũng|đã) )?bị (?:(?:treo|vote) )?oan`, 'gu'), (all, n) => (who.get(n) === me ? all : ' '));
  // a Wolf was caught fair and square: no wronged tone, no asking why they voted it
  if (!brain && wolf(mine) && /(?<![\p{L}])(?:oan(?![\p{L}])|sao(?![\p{L}])[^.!?]*(?<![\p{L}])(?:vote|treo|dồn) (?:t|tui|tao|mình|tớ|em)(?![\p{L}]))/u.test(ownWrong)) return true;
  // nobody stood up for anybody: "never suspected" is all the code knows
  if (!brain && a.hook.t === 'trusted_wolf' && /(?<![\p{L}])bênh(?![\p{L}])/u.test(low)) return true;
  // the Tanner wanted the rope: hanged is not wronged
  if ((wolf(mine) || (mine === 'tanner' && a.winner === 'tanner')) && (brain ? INNOCENT : WRONGED).test(ownWrong)) return true;
  // said of what happened: not a thought, a near miss, a question or a call to act
  const said = (source: string, wrong: (who: string) => boolean): boolean =>
    [...low.matchAll(new RegExp(`(?<![\\p{L}])(?:${source})(?![\\p{L}])`, 'gu'))].some((m) => {
      const before = low.slice(0, m.index).split(/[.!?…;,]/).pop()!;
      if (/(?<![\p{L}])(?:tưởng|nghĩ|nghi|ngờ|sợ|nếu|suýt|định|đòi|muốn|không|chưa|đừng|thought|if|almost|never|not|nobody)(?![\p{L}])/u.test(before)) return false;
      return !/^[^.!;,]*(?:\?|(?<![\p{L}])(?:hả|à|đi)(?![\p{L}]))/u.test(low.slice(m.index! + m[0].length)) && wrong(m.groups?.x ? who.get(m.groups.x)! : me);
    });
  // a Wolf was never the one fooled
  if (!brain && wolf(mine) && said("(?:t|tui|tao|mình|tớ|em|(?:tụi|bọn) (?:em|mình|tui|t)|phe (?:mình|tui|t)) (?:(?:đều|cũng|toàn) )?bị (?:\\p{L}+ )?(?:lừa|gạt)|(?:i|we) (?:all )?(?:got|were|was) (?:all |so |totally )?(?:fooled|tricked|played|duped)", () => true)) return true;
  const ME = '(?:t|tui|tao|mình|tớ|em|i|me)';
  const x = `(?<x>${names})`;
  // a Wolf does not call a vote on somebody of the village right
  if (!brain && wolf(mine) && said(`(?:vote|treo) ${x} (?:(?!không )[^.!?,]){0,12}?(?<!không )đúng`, (id) => !wolf(a.roles[id]))) return true;
  // nobody is sorry for having hanged or voted a Wolf
  if (said(`(?:vote|treo) (?:oan|nhầm) ${x}`, (id) => wolf(a.roles[id]))) return true;
  if (a.ballots) {
    const voted = (from: string, to: string) => a.ballots!.some(([, f, t]) => f === from && t === to);
    const link = '(?:(?:đã|có|cũng|lại|really|totally) )*';
    if (!brain && said(`${ME} ${link}(?:tin|trusted|believed) ${x}(?! (?:là|was))`, (id) => voted(me, id))) return true;
    if (!brain && said(`${x} ${link}(?:tin|trusted|believed) ${ME}(?! (?:là|was))`, (id) => voted(id, me))) return true;
    const vote = '(?:vote|voted)(?: (?:oan|nhầm|treo|for))*';
    if (said(`${ME} ${link}${vote} ${x}`, (id) => !voted(me, id))) return true;
    if (said(`${x} ${link}${vote} ${ME}`, (id) => !voted(id, me))) return true;
    if (said(`${ME} ${link}(?:(?:vote|bỏ|voted) )(?:phiếu )?(?:trắng|blank)`, () => !voted(me, ABSTAIN))) return true;
    // "vote t mà" with no voter named, and nobody ever did
    if (said(`(?:vote|voted|treo) ${ME}`, () => !a.ballots!.some((b) => b[2] === me))) return true;
    // "3 ngày liền", "hai lần", "hoài" beside a ballot: that many of one voter on one target
    const counted = /(?<![\p{L}\p{N}])(\d+|một|hai|ba|bốn|năm|two|three|four|five) (?:ngày(?! \d)|lần|hôm|days|times)(?![\p{L}])/u.exec(low);
    const forever = /(?<![\p{L}])(?:vote|treo|dí|dồn)(?![\p{L}])[^,.!?;…]*(?<![\p{L}])(?:hoài|suốt|mãi|miết)(?![\p{L}])/u.test(low);
    if (forever || (counted && /(?<![\p{L}])(?:vote|voted|treo|dí|dồn)(?![\p{L}])/u.test(low))) {
      const n = counted ? Number(counted[1]) || { một: 1, hai: 2, two: 2, ba: 3, three: 3, bốn: 4, four: 4, năm: 5, five: 5 }[counted[1]]! : 2;
      const by = new RegExp(`(?<![\\p{L}])(${names}) (?:đã )?(?:vote|voted|treo|dí|dồn)`, 'u').exec(low);
      const on = new RegExp(`(?<![\\p{L}])(?:vote|voted|treo|dí|dồn) (${names})(?![\\p{L}])`, 'u').exec(low);
      const pairs = new Map<string, number>();
      for (const [, from, to] of a.ballots)
        if (by || on ? (!by || from === who.get(by[1])) && (!on || to === who.get(on[1])) : from === me || to === me) pairs.set(`${from} ${to}`, (pairs.get(`${from} ${to}`) ?? 0) + 1);
      if (n > Math.max(0, ...pairs.values())) return true;
    }
  }
  if (a.hangs) {
    const hanged = new Set(a.hangs.map((h) => h[1]));
    // "the village believed X" of the one the village hanged
    if (!brain && said(`(?:làng|mọi người|mấy (?:ông|bà|bạn|người)(?: bà)?|tụi (?:nó|bây)|ai cũng|village|everyone|everybody|you all|you guys) (?:(?:đều|cũng|lại|cứ|toàn|all|really) )*(?:tin|trusted|believed) ${x}(?! (?:là (?:ma )?sói|was (?:a )?(?:were)?wolf))`, (id) => hanged.has(id))) return true;
    // "X was hanged" of somebody who never was
    const never = (id: string) => !hanged.has(id);
    if (said(`${x} (?:(?:cũng|đã|lại) )?bị (?:(?:cả )?làng |tụi \\p{L}+ )?(?:vote )?treo`, never) || said(`${x} (?:was|got) (?:wrongly )?(?:hanged|lynched)`, never)) return true;
    if (said(`(?:làng|village|${names}) (?:(?:đã|lại|cũng) )?(?:treo|hanged|lynched) (?:(?:nhầm|oan) )?${x}`, never)) return true;
  }
  if (brain) {
    // who won and who lost, said of a side
    const side = (names: string, did: string) => `(?:phe )?(?:${names}) (?:(?:đã|vừa|just) )?(?:${did})`;
    const WOLVES = 'sói|ma sói|wolves|werewolves';
    const VILLAGE = 'dân|dân làng|làng|village|villagers';
    const other = a.winner !== 'werewolves' && a.winner !== 'villagers';
    if (said(side(WOLVES, 'thắng|won|win'), () => a.winner !== 'werewolves')) return true;
    if (said(side(VILLAGE, 'thắng|won|win'), () => a.winner !== 'villagers')) return true;
    if (said(side(WOLVES, 'thua|lost'), () => !other && a.winner === 'werewolves')) return true;
    if (said(side(VILLAGE, 'thua|lost'), () => !other && a.winner === 'villagers')) return true;
    // somebody's card named outright (the two that change mid-match are left out)
    const cards = new Map(Object.values(ROLES).filter((r) => !['villager', 'werewolf', 'cursed', 'doppelganger'].includes(r.id)).map((r) => [r.name.vi.replace(/\s*\(.*\)/, '').toLowerCase(), r.id]));
    const called = new RegExp(`(?<![\\p{L}])(${names})\\s+(?:(?:đúng|thật|cũng|chính)\\s+)?là\\s+(${[...cards.keys()].join('|')})(?![\\p{L}])(?!\\s+(?:giả|dỏm))`, 'gu');
    for (const m of low.matchAll(called)) {
      const before = low.slice(0, m.index).split(/[.!?…;,]/).pop()!;
      if (/(?<![\p{L}])(?:tưởng|nghĩ|nghi|ngờ|sợ|nếu|nhận|khai|xưng|giả)(?![\p{L}])/u.test(before) || /^\s*(?:hả|à|\?)/u.test(low.slice(m.index! + m[0].length))) continue;
      const card = a.roles[who.get(m[1])!];
      if (card !== cards.get(m[2]) && card !== 'doppelganger') return true;
    }
  }
  // the side that lost does not crow
  const won = a.winner === 'werewolves' ? wolf(mine) : a.winner === 'villagers' ? !wolf(mine) && mine !== 'tanner' : undefined;
  const crow = (brain ? OWN_WIN : GLOATS).exec(low);
  // naming the winners before it is a loser's "well played", not crowing: "làng thắng rồi nè"
  const theirs = a.winner === 'werewolves' ? 'sói|wolves|werewolves' : 'dân|làng|villagers|village';
  return won === false && Boolean(crow) && !NOT_REALLY.test(low.slice(0, crow!.index)) && !new RegExp(bounded(theirs), 'u').test(low.slice(0, crow!.index));
}

/** Names somebody who is not in the speaker's own story: that is where lines got confused. */
export function strays(line: string, view: Pick<BotAiView, 'self' | 'players' | 'after'>): boolean {
  const h = view.after?.hook;
  if (!h) return false;
  const f = h.t === 'wolf_won' ? h.feat : undefined;
  const own = new Set([view.self.id, ...('who' in h ? [h.who] : []), ...('by' in h ? (h.by ?? []) : []), ...(f && 'who' in f ? [f.who] : []), ...(f && 'by' in f ? f.by : [])]);
  // tied by a ballot to the speaker or to the one the story is about: a true thing to bring up
  const core = [view.self.id, ...('who' in h ? [h.who] : []), ...(f && 'who' in f ? [f.who] : [])];
  for (const [, from, to] of h.t === 'wolf_won' ? (view.after!.ballots ?? []) : []) {
    if (core.includes(from)) own.add(to);
    if (core.includes(to)) own.add(from);
  }
  const full = view.players.map((p) => plainName(p.name));
  const short = shortNames(full);
  // longest first, so "Lan Anh" is not also read as somebody called "Anh"
  let rest = line.normalize('NFC');
  const forms = view.players.flatMap((p, i) => [full[i], short.get(full[i])!].filter((n) => n !== 'Anh').map((n) => ({ n: n.normalize('NFC'), id: p.id }))).sort((a, b) => b.n.length - a.n.length || Number(own.has(b.id)) - Number(own.has(a.id)));
  return forms.some(({ n, id }) => {
    const re = new RegExp(`(?<![\\p{L}])${escapeRe(n)}(?![\\p{L}])`, 'gu');
    if (!re.test(rest)) return false;
    // "Khôi ơi" is who the line is said to, not what it is about
    const hailed = new RegExp(`${re.source}\\s+ơi(?![\\p{L}])`, 'u').test(rest);
    rest = rest.replace(re, ' ');
    return !own.has(id) && !(hailed && h.t === 'caught_wolf');
  });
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

  /** `since`: ballots cast while it still played for the village are no Wolf's deed. */
  const featOf = (me: string, since: number): WolfFeat | null => {
    const mine = votes.filter((v) => v.from === me && v.day >= since);
    const fooled = hanged.filter((h) => !wolf(roleOf(h.id)) && mine.some((v) => v.day === h.day && v.to === h.id));
    const best = fooled.find((h) => roleOf(h.id) !== 'villager') ?? fooled[0];
    if (best) return { k: 'hung', day: best.day, who: best.id };
    const on = votes.find((v) => v.day >= since && v.to === me && !hanged.some((h) => h.day === v.day && h.id === me));
    if (on) return { k: 'dodged', day: on.day, by: votes.filter((v) => v.day === on.day && v.to === me).map((v) => v.from).slice(0, 8) };
    for (const m of mine) {
      const by = wolf(roleOf(m.to)) ? [] : votes.filter((v) => v.day === m.day && v.to === m.to && !wolf(roleOf(v.from))).map((v) => v.from);
      if (by.length) return { k: 'backed', day: m.day, by: by.slice(0, 8), who: m.to };
    }
    return null;
  };

  const hooks: Array<(p: (typeof bots)[number]) => AfterHook | null> = [
    // first, so the winner always has its say
    (p) => {
      const h = winner === 'tanner' && p.roleId === 'tanner' && hanged.find((x) => x.id === p.id);
      return h ? { t: 'tanner_won', day: h.day, by: h.by } : null;
    },
    (p) => {
      const h = !wolf(p.roleId) && p.roleId !== 'tanner' && hanged.find((x) => x.id === p.id);
      return h ? { t: 'hanged_wrong', day: h.day, by: h.by } : null;
    },
    (p) => {
      // a head's "trusts" outlives its deeds: not of somebody it voted, checked or spoke against
      const seat = players.indexOf(p);
      const against = (id: string) => votes.some((v) => v.from === p.id && v.to === id) || i.accused?.[p.id]?.includes(id) || (story?.ch ?? []).some((c) => c.ev.some((e) => e.t === 'seer' && e.by === seat && players[e.to]?.id === id));
      const who = !wolf(p.roleId) && i.trusts[p.id]?.find((id) => biter(roleOf(id)) && !against(id));
      return who ? { t: 'trusted_wolf', who } : null;
    },
    (p) => {
      if (!biter(p.roleId)) return null;
      const seat = players.indexOf(p);
      // turned by a bite, or the card it copied: a change in the night counts from that day, one by day from the next
      const turn = story?.ch?.find((c) => c.ev.some((e) => (e.t === 'bite' && e.to === seat && e.out === 'turn') || (e.t === 'heir' && e.by === seat && wolf(e.role))));
      const since = turn && turn.r + (turn.k === 'day' ? 1 : 0);
      const turned = since ? { since } : {};
      if (winner === 'villagers') {
        const end = hanged.find((x) => x.id === p.id);
        return { t: 'wolf_caught', day: end?.day ?? 0, ...(end?.by.length ? { by: end.by } : {}), ...turned };
      }
      if (winner !== 'werewolves') return null;
      // nothing true to crow about, and it keeps quiet rather than make something up
      const feat = featOf(p.id, since ?? 0);
      return feat ? { t: 'wolf_won', feat, ...turned } : null;
    },
    (p) => {
      // a Wolf going at a villager was playing its part: nothing to be sorry or surprised about
      const v = !wolf(p.roleId) && votes.find((x) => x.from === p.id && person(x.to) && roleOf(x.to) !== 'traitor');
      return v ? { t: 'dogged', who: v.to, day: v.day } : null;
    },
    (p) => {
      const h = !wolf(p.roleId) && hanged.find((x) => biter(roleOf(x.id)) && x.by.includes(p.id));
      return h ? { t: 'caught_wolf', who: h.id, day: h.day } : null;
    },
    (p) => {
      const found = !wolf(p.roleId) && players.find((x) => biter(x.roleId));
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
  const some = (v: unknown) => (Array.isArray(v) ? v.map(id).filter((x): x is string => Boolean(x)).slice(0, 8) : []);
  if (h.t === 'wolf_won') {
    const f = h.feat as Record<string, unknown> | undefined;
    const at = day(f?.day);
    const feat: WolfFeat | null =
      at === null ? null : f!.k === 'hung' && id(f!.who) ? { k: 'hung', day: at, who: id(f!.who)! } : f!.k === 'dodged' && some(f!.by).length ? { k: 'dodged', day: at, by: some(f!.by) } : f!.k === 'backed' && id(f!.who) && some(f!.by).length ? { k: 'backed', day: at, by: some(f!.by), who: id(f!.who)! } : null;
    hook = { t: 'wolf_won', ...since, ...(feat ? { feat } : {}) };
  }
  else if ((h.t === 'trusted_wolf' || h.t === 'found_out') && id(h.who)) hook = { t: h.t, who: id(h.who)! };
  else if (h.t === 'wolf_caught' && day(h.day) !== null) hook = { t: 'wolf_caught', day: day(h.day)!, ...(some(h.by).length ? { by: some(h.by) } : {}), ...since };
  else if (h.t === 'tanner_won' && day(h.day) !== null) hook = { t: 'tanner_won', day: day(h.day)!, by: some(h.by) };
  else if (h.t === 'hanged_wrong' && day(h.day) !== null && Array.isArray(h.by)) hook = { t: 'hanged_wrong', day: day(h.day)!, by: h.by.map(id).filter((x): x is string => Boolean(x)).slice(0, 8) };
  else if ((h.t === 'dogged' || h.t === 'caught_wolf') && id(h.who) && day(h.day) !== null) hook = { t: h.t, who: id(h.who)!, day: day(h.day)! };
  if (!hook) return undefined;
  const roles: Record<string, RoleId> = {};
  for (const [k, r] of Object.entries(a.roles && typeof a.roles === 'object' ? a.roles : {})) if (ids.has(k) && Object.prototype.hasOwnProperty.call(ROLES, String(r))) roles[k] = r as RoleId;
  const ballots = (Array.isArray(a.ballots) ? a.ballots : [])
    .filter((b): b is [number, string, string] => Array.isArray(b) && day(b[0]) !== null && ids.has(String(b[1])) && (ids.has(String(b[2])) || b[2] === ABSTAIN))
    .slice(-200);
  const hangs = (Array.isArray(a.hangs) ? a.hangs : [])
    .filter((x): x is [number, string] => Array.isArray(x) && day(x[0]) !== null && (x[1] === '' || ids.has(String(x[1]))))
    .slice(-60);
  return { hook, winner: String(a.winner), roles, ...(ballots.length ? { ballots } : {}), ...(hangs.length ? { hangs } : {}) };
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

const TANNER_LINES: Record<Voice, [string, string]> = {
  cut: ['{n} mắc bẫy. t muốn treo mà', '{n} fell for it. i wanted the rope'],
  nong: ['treo t đúng ý t luôn, cảm ơn {n}', 'you hanged me just as i wanted, thanks {n}'],
  mem: ['t muốn bị treo á, {n} giúp t thắng rồi', 'i wanted to hang, {n} you won it for me'],
  khia: ['cảm ơn {n} treo giùm nha, t thắng =))', 'thanks for the rope {n}, i win =))'],
  ky: ['t cố tình để bị treo, {n} mắc bẫy', 'i meant to be hanged, {n} took the bait'],
  nghi: ['sao, {n} treo t là t thắng đó, biết chưa', 'see, {n}, hanging me was my win'],
};

/** Said when the model cannot get its own story right: true by the hook alone. */
export function cannedAfter(view: Pick<BotAiView, 'self' | 'players' | 'after'>): { vi: string; en: string } {
  const h = view.after!.hook;
  const full = view.players.map((p) => plainName(p.name));
  const short = shortNames(full);
  const call = (id: string) => short.get(full[view.players.findIndex((p) => p.id === id)]) ?? '';
  const id = 'who' in h ? h.who : '';
  const x = call(id);
  const role = ROLES[view.after!.roles[id]]?.name;
  const two = (ids: string[]) => ids.slice(0, 2).map(call);
  switch (h.t) {
    case 'tanner_won': {
      const [vi, en] = TANNER_LINES[VOICE_OF[plainName(view.self.name)] ?? 'mem']!;
      return { vi: vi.replace('{n}', two(h.by).join(', ') || 'mn'), en: en.replace('{n}', two(h.by).join(', ') || 'you all') };
    }
    case 'hanged_wrong': return h.by.length ? { vi: `${two(h.by).join(' với ')} treo oan t rồi đó`, en: `${two(h.by).join(' and ')}, you hanged me for nothing` } : { vi: 'oan ghê, t đâu phải Sói', en: 'hanged for nothing, I was no wolf' };
    case 'trusted_wolf': return { vi: `t tin ${x} mới đau chứ`, en: `and I really trusted ${x}` };
    case 'wolf_won': {
      const f = h.feat;
      if (f?.k === 'hung') return { vi: `làng treo ${call(f.who)} mà t góp phiếu luôn =))`, en: `you hanged ${call(f.who)} and I helped =))` };
      if (f?.k === 'dodged') return { vi: 'bị vote mà t vẫn sống nhăn =))', en: 'voted and still standing =))' };
      if (f?.k === 'backed') return { vi: `${two(f.by)[0]} vote chung với t luôn mà =))`, en: `${two(f.by)[0]} voted right along with me =))` };
      return { vi: 'Sói thắng rồi nha =))', en: 'wolves win =))' };
    }
    case 'wolf_caught': return h.by?.length ? { vi: `thua, ${two(h.by).join(' với ')} vote trúng t`, en: `${two(h.by).join(' and ')} got me, fair` } : { vi: 'thua rồi, làng giỏi đó', en: 'fair, the village got us' };
    case 'dogged': return { vi: `ra ${x} là ${role?.vi.replace(/\s*\(.*\)/, '')}, giờ mới biết`, en: `so ${x} was the ${role?.en.replace(/\s*\(.*\)/, '')}, noted` };
    case 'caught_wolf': return { vi: `t vote ${x} đúng mà`, en: `called it on ${x}` };
    default: return { vi: `hóa ra ${x} là Sói, giấu kỹ ghê`, en: `so ${x} was the wolf all along` };
  }
}

/** When each of the lines is due after the verdict: inside 3 to 15 seconds. */
const DUE = [3500, 7500, 11_500];
/** An answer later than this has missed the moment. */
const TOO_LATE_MS = 15_000;

/** Asks them all at once, so nobody waits on a model, then lets them speak one after another. Canned only in place of a line the cards deny. */
export async function runAfterTalk(room: AfterRoom, picks: ReadonlyArray<{ botId: string }>): Promise<void> {
  const start = room.now();
  // (a head reasons over its line, and may be asked once more for it)
  const tooLate = brainOn() ? 2 * LOW_WAIT_MS + 5000 : TOO_LATE_MS;
  const answers = picks.map((p) => {
    const view = room.view(p.botId);
    return view ? room.ask(view).catch(() => null) : Promise.resolve(null);
  });
  const said: string[] = [];
  for (let i = 0; i < picks.length; i++) {
    let d = await answers[i]; // the AI service has its own time limit
    if (room.now() - start > tooLate) return;
    const { botId } = picks[i];
    const view = room.view(botId);
    if (!view) return;
    const persona = personaOf(room.name(botId));
    const names = view.players.map((p) => p.name);
    const style = (x: BotAiDecision | null) => {
      const vi = x?.kind === 'chat' ? x.vi ?? x.en : undefined;
      if (brainOn()) return x?.kind === 'chat' && vi ? { vi, en: x.en ?? vi } : null;
      return x?.kind === 'chat' && vi ? { vi: ownSelf(styleLine(casualNames(vi, names, honorific, view.lang === 'en'), persona, names), persona.xung), en: styleLine(casualNames(x.en ?? vi, names, undefined, true), persona, names) } : null;
    };
    let line = style(d);
    const stock = () => {
      const c = cannedAfter(view);
      return { vi: inVoice(c.vi, plainName(room.name(botId))), en: styleLine(c.en, persona, names) };
    };
    // against the cards: written again once. If it is still not so, a bot's own head says nothing (with the brain on
    // nothing ready-made goes under a bot's name); the old scripted table puts the ready-made line for this hook
    let canned = false;
    const wrong = (l: { vi: string; en: string }) => foul(l.vi) || foul(l.en) || afterFault(l.vi, view) || afterFault(l.en, view) || (!brainOn() && (strays(l.vi, view) || strays(l.en, view)));
    if (line && wrong(line)) {
      d = await room.ask({ ...view, redo: line.vi }).catch(() => null);
      if (room.now() - start > tooLate) return;
      line = style(d);
      if (!line || wrong(line)) {
        if (brainOn()) continue;
        line = stock();
        canned = true;
      }
    }
    // the old table tells the Tanner's win even when the model gives nothing
    if (!brainOn() && !line?.vi && view.after?.hook.t === 'tanner_won') {
      line = stock();
      canned = true;
    }
    if (!line?.vi || said.includes(line.vi)) continue;
    const name = (id: string) => plainName(view.players.find((p) => p.id === id)?.name ?? '');
    const truth = { names: view.players.map((p) => plainName(p.name)), self: name(botId), claimed: view.players.map((p) => plainName(p.name)), seer: true, past: false, voted: (view.after?.ballots ?? []).map(([, a, b]) => [name(a), name(b)] as [string, string]), to: said.length ? [name(picks[i - 1].botId)] : [] };
    if (!canned && view.after?.ballots && falseAccount(line.vi, truth)) continue;
    // nobody's mouth is borrowed after the match either
    const typed = room.theirs?.() ?? [];
    if (!canned && (readsOut(line.vi, typed) || readsOut(line.en, typed))) continue;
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
