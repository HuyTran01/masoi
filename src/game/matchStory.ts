// The match told as a scroll: what happened each night and day (recorded where the match resolves them),
// and the pages + sentences built from it. Pure: no UI, no server.
// ANTI-LEAK: a MatchStory holds every secret of the match. It may only leave the server at phase game_over.
import type { Language, NightActions, NightResult, Player, RoleId, VoteRecord } from '../types/game.ts';
import { doubleVoterId } from './agrouMechanics.ts';
import { ROLES } from './roles.ts';
import { checkWinCondition } from './rules.ts';

/** Seat = index in the players array, which never changes during a match. */
type Seat = number;

export type StoryEvent =
  | { t: 'bite'; to: Seat; out: 'dead' | 'guard' | 'heal' | 'turn' | 'elder'; by?: Seat }
  | { t: 'guard'; by: Seat; to: Seat }
  | { t: 'poison'; by: Seat; to: Seat }
  | { t: 'seer'; by: Seat; to: Seat; wolf: boolean }
  | { t: 'cupid'; by?: Seat; a: Seat; b: Seat }
  | { t: 'copy'; by: Seat; to: Seat }
  | { t: 'heir'; by: Seat; role: RoleId; from?: Seat }
  | { t: 'shot'; by: Seat; to: Seat }
  | { t: 'grief'; to: Seat; with: Seat }
  | { t: 'frenzy'; by: Seat }
  | { t: 'lynch'; to: Seat; votes: number }
  /** `tied`: the two the vote could not split, when the table tallies votes without saying whose they were. */
  | { t: 'spared'; tie: boolean; tied?: [Seat, Seat] }
  /** Out of the game with no deed to tell: a death nothing above accounts for. */
  | { t: 'fell'; to: Seat }
  | { t: 'sealed' };

export interface StoryChapter {
  k: 'night' | 'day';
  r: number;
  ev: StoryEvent[];
  /** Every seat's role as this night/day began. */
  roles: RoleId[];
  /** Day only: [voter, target], target -1 = blank vote. */
  votes?: Array<[Seat, Seat]>;
  /** Day only: whose vote counted twice. */
  mayor?: Seat;
}

export interface MatchStory {
  v: 1;
  ch: StoryChapter[];
}

export const emptyStory = (): MatchStory => ({ v: 1, ch: [] });

/** The Doppelgängers who took a dead player's role, for the final board. The story only leaves the server at game over. */
export const heirIds = (story: MatchStory | null | undefined, players: readonly { id: string }[]): string[] =>
  story?.ch.flatMap((c) => c.ev.flatMap((e) => (e.t === 'heir' && players[e.by] ? [players[e.by].id] : []))) ?? [];

const isWolf = (r: RoleId) => r === 'werewolf' || r === 'wolf_pup';

/**
 * The first night or day after which the wolves had the numbers and the match still went on: only a couple from both
 * sides does that (checkWinCondition). Read from the story, so it can be told only once the story is, at game over.
 */
export function coupleHeld(
  story: MatchStory | null | undefined,
  players: readonly Pick<Player, 'id' | 'loverId'>[],
  /** The match is still running: the last chapter written is not the end. */
  running = false
): { k: 'night' | 'day'; r: number; a: Seat; b: Seat } | null {
  const a = players.findIndex((p) => p.loverId);
  const b = a < 0 ? -1 : players.findIndex((p) => p.id === players[a].loverId);
  if (!story || b < 0) return null;
  const dead = new Set<Seat>();
  // a match that ended on that very night or day did not go on
  for (const c of running ? story.ch : story.ch.slice(0, -1)) {
    const roles = [...c.roles];
    for (const e of c.ev) {
      if (e.t === 'bite' && e.out === 'turn') roles[e.to] = 'werewolf';
      if (e.t === 'heir') roles[e.by] = e.role;
      if (e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || e.t === 'fell' || (e.t === 'bite' && e.out === 'dead')) dead.add(e.to);
    }
    const table = roles.map((roleId, i) => ({ id: String(i), name: '', avatar: '', roleId, isAlive: !dead.has(i), loverId: i === a ? String(b) : i === b ? String(a) : undefined }));
    const wolves = table.filter((p) => p.isAlive && isWolf(p.roleId)).length;
    if (wolves && wolves >= table.filter((p) => p.isAlive).length - wolves && !checkWinCondition(table).isOver) return { k: c.k, r: c.r, a, b };
  }
  return null;
}

export const coupleHeldLine = (h: NonNullable<ReturnType<typeof coupleHeld>>, players: readonly { name: string }[], lang: Language): string =>
  lang === 'vi'
    ? `${h.k === 'night' ? 'Đêm' : 'Ngày'} ${h.r} Sói đã chiếm nửa làng, nhưng ${players[h.a].name} và ${players[h.b].name} là Tình Nhân khác phe nên ván chơi tiếp.`
    : `${h.k === 'night' ? 'Night' : 'Day'} ${h.r}: the wolves were half the village, but ${players[h.a].name} and ${players[h.b].name} were lovers from opposite sides, so the match went on.`;

/** Replaces a chapter already written for the same night/day, so a re-run resolution never doubles a page. */
const put = (story: MatchStory, ch: StoryChapter): MatchStory => ({
  v: 1,
  ch: [...story.ch.filter((c) => !(c.k === ch.k && c.r === ch.r)), ch],
});

/** Deaths, inheritances and the pup's legacy: the same for a night and a day. */
function aftermath(before: Player[], after: Player[], seat: (id?: string | null) => Seat): StoryEvent[] {
  const ev: StoryEvent[] = [];
  before.forEach((b, i) => {
    const a = after[i];
    if (!a) return;
    if (b.isAlive && !a.isAlive && b.roleId === 'wolf_pup') ev.push({ t: 'frenzy', by: i });
    if (b.roleId === 'doppelganger' && a.roleId !== 'doppelganger') {
      const from = seat(a.targetPlayerId);
      ev.push({ t: 'heir', by: i, role: a.roleId, ...(from >= 0 ? { from } : {}) });
    }
  });
  return ev;
}

/** Whoever died with no deed on record still gets a line, a neutral one. */
function unexplained(before: Player[], after: Player[], ev: StoryEvent[]): StoryEvent[] {
  const told = new Set(ev.flatMap((e) => (e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || (e.t === 'bite' && e.out === 'dead') ? [e.to] : [])));
  return before.flatMap((b, i): StoryEvent[] => (b.isAlive && after[i] && !after[i].isAlive && !told.has(i) ? [{ t: 'fell', to: i }] : []));
}

export function recordNight(
  story: MatchStory,
  n: { round: number; before: Player[]; after: Player[]; actions: NightActions; result: NightResult; frenzy?: boolean }
): MatchStory {
  const { round, before, after, actions, result } = n;
  const seat = (id?: string | null) => (id ? before.findIndex((p) => p.id === id) : -1);
  const living = (role: RoleId) => before.findIndex((p) => p.isAlive && p.roleId === role);
  const ev: StoryEvent[] = [];
  const witch = living('witch');
  const guard = living('bodyguard');
  const healed = witch >= 0 && after[witch].hasUsedHeal && !before[witch].hasUsedHeal;

  if (round === 1) {
    const doppel = living('doppelganger');
    const model = seat(actions.doppelgangerTargetId);
    if (doppel >= 0 && model >= 0 && after[doppel].targetPlayerId === before[model].id) ev.push({ t: 'copy', by: doppel, to: model });
    if (result.loversLinked) {
      const [a, b] = result.loversLinked.map(seat);
      const cupid = living('cupid');
      if (a >= 0 && b >= 0) ev.push({ t: 'cupid', ...(cupid >= 0 ? { by: cupid } : {}), a, b });
    }
  }

  const inspected = seat(result.seerInspection?.playerId);
  const seer = living('seer');
  if (result.seerInspection && seer >= 0 && inspected >= 0) {
    ev.push({ t: 'seer', by: seer, to: inspected, wolf: result.seerInspection.isWerewolf });
  }

  // Same targets resolveNightActions bites: the second only during a pup frenzy.
  const bitten = [actions.wolfTargetId, n.frenzy && actions.secondWolfTargetId !== actions.wolfTargetId ? actions.secondWolfTargetId : null]
    .map(seat)
    .filter((s) => s >= 0 && before[s].isAlive);
  for (const to of bitten) {
    const b = before[to];
    const a = after[to];
    if (a.protectedLastNight) ev.push({ t: 'bite', to, out: 'guard', ...(guard >= 0 ? { by: guard } : {}) });
    else if (b.roleId === 'cursed' && a.roleId === 'werewolf') ev.push({ t: 'bite', to, out: 'turn' });
    else if ((a.elderLives ?? 2) < (b.elderLives ?? 2)) ev.push({ t: 'bite', to, out: 'elder' });
    else if (healed && actions.witchHealTargetId === b.id) ev.push({ t: 'bite', to, out: 'heal', by: witch });
    else if (result.killedPlayerIds.includes(b.id)) ev.push({ t: 'bite', to, out: 'dead' });
  }
  const shielded = after.findIndex((p) => p.protectedLastNight);
  if (guard >= 0 && shielded >= 0 && !bitten.includes(shielded)) ev.push({ t: 'guard', by: guard, to: shielded });

  const poisoned = seat(actions.witchPoisonTargetId);
  if (witch >= 0 && poisoned >= 0 && after[witch].hasUsedPoison && !before[witch].hasUsedPoison) {
    ev.push({ t: 'poison', by: witch, to: poisoned });
  }
  for (const s of result.hunterShots ?? []) ev.push({ t: 'shot', by: seat(s.hunterId), to: seat(s.targetId) });
  for (const d of result.killedDetails ?? []) {
    if (d.causeType === 'cupid_lover') ev.push({ t: 'grief', to: seat(d.playerId), with: seat(d.killerId) });
  }
  ev.push(...unexplained(before, after, ev), ...aftermath(before, after, seat));
  return put(story, { k: 'night', r: round, ev, roles: before.map((p) => p.roleId) });
}

export function recordDay(
  story: MatchStory,
  d: {
    round: number;
    before: Player[];
    after: Player[];
    votes: VoteRecord[];
    lynchedId: string | null;
    /** Weighted tally (the mayor counts twice). */
    counts: Record<string, number>;
    isTie?: boolean;
    elderPenalty?: boolean;
    mayorId?: string | null;
  }
): MatchStory {
  const { round, before, after, lynchedId } = d;
  const seat = (id?: string | null) => (id ? before.findIndex((p) => p.id === id) : -1);
  const lynched = seat(lynchedId);
  const ev: StoryEvent[] = [];
  if (lynched >= 0 && !after[lynched].isAlive) {
    ev.push({ t: 'lynch', to: lynched, votes: d.counts[lynchedId!] ?? 0 });
    if (d.elderPenalty) ev.push({ t: 'sealed' });
    before.forEach((b, i) => {
      if (i !== lynched && b.isAlive && !after[i].isAlive && seat(b.loverId) >= 0) ev.push({ t: 'grief', to: i, with: seat(b.loverId) });
    });
  } else {
    const [a, b] = Object.entries(d.counts).sort((x, y) => y[1] - x[1]).map(([id]) => seat(id));
    ev.push({ t: 'spared', tie: Boolean(d.isTie), ...(d.isTie && !d.votes.length && a >= 0 && b >= 0 ? { tied: [a, b] as [Seat, Seat] } : {}) });
  }
  ev.push(...unexplained(before, after, ev), ...aftermath(before, after, seat));
  const votes = d.votes
    .map((v): [Seat, Seat] => [seat(v.voterId), seat(v.targetId)])
    .filter(([voter]) => voter >= 0);
  // An auto ballot is not the Mayor's own: the verdict board counts it once, so the scroll does too.
  const mayor = seat(doubleVoterId(d.votes, d.mayorId));
  return put(story, { k: 'day', r: round, ev, roles: before.map((p) => p.roleId), votes, ...(mayor >= 0 ? { mayor } : {}) });
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

export type SceneKind =
  | 'opening' | 'cast' | 'memorial' | 'quiet' | 'spared'
  | 'fell' | 'kill' | 'guard' | 'heal' | 'turn' | 'elder' | 'poison' | 'shot' | 'grief' | 'cupid' | 'copy' | 'seer' | 'heir' | 'lynch'
  | 'end_villagers' | 'end_werewolves' | 'end_lovers' | 'end_tanner' | 'end_draw' | 'end_quiet';

/** What one picture shows: the scene, the player it happens to and the one who does it. */
export interface StoryScene {
  scene: SceneKind;
  /** The one it happens to. */
  to?: Seat;
  /** The one who does it. */
  by?: Seat;
  /** Roles as of that night/day. */
  roles: RoleId[];
  /** Lynch only: who voted for the hanged one. */
  voters?: Seat[];
  /** Lynch only: the voter whose slip counts twice. */
  mayor?: Seat;
  /** Lynch: a wolf was hanged. Seer: a wolf was seen. */
  wolf?: boolean;
  /** Happens at night. */
  night?: boolean;
  /** Lynch only: which of the three compositions, and the one that ends the wolves. */
  variant?: number;
  climax?: boolean;
  /** "Ngày 2" on a small picture that belongs to another night or day than the print's title. */
  when?: string;
}

export interface StoryPage {
  key: string;
  title: string;
  lines: string[];
  verse?: [string, string];
  /** What the picture itself shows in print, for screen readers. */
  alt?: string;
  art: StoryScene;
  /** Up to two more events of the same print, each with its own small picture. */
  extras?: StoryScene[];
  /** Cast / memorial / ending: the seats in the picture. */
  seats?: Seat[];
}

export interface StoryAward {
  title: string;
  text: string;
}

export interface StoryPlayer {
  name: string;
  roleId: RoleId;
  isAlive: boolean;
}

export interface Scroll {
  pages: StoryPage[];
  awards: StoryAward[];
}

export const MIN_PAGES = 5;
export const MAX_PAGES = 12;

export const dealtRoles = (story: MatchStory, players: StoryPlayer[]): RoleId[] => story.ch[0]?.roles ?? players.map((p) => p.roleId);

/** Player names are foreign data: drop what XML forbids (it would break the saved picture) and cap the length. */
export function cleanName(name: string): string {
  const ok = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F\uFFFE\uFFFF\u202A-\u202E\u2066-\u2069]/g, ' ')
    .replace(/\p{Surrogate}/gu, '')
    .trim();
  const chars = [...ok];
  // Seat names run to 40 letters, plus "số 12 " for a doubled one: the captions print them whole.
  return chars.length > 48 ? `${chars.slice(0, 47).join('')}…` : ok;
}

/** Hand-written couplets: Vietnamese luc bat (6/8, the 6th syllables rhyme). No names inside. */
export const VERSES: Record<'vi' | 'en', Record<string, { open: [string, string]; end: [string, string] }>> = {
  vi: {
    villagers: {
      open: ['Trăng lên đỏ ối đầu đình,', 'Sói kia lẩn giữa dân mình, ai hay.'],
      end: ['Tiếng cồng vang khắp làng ta,', 'Sói tan, trời sáng, nhà nhà yên vui.'],
    },
    werewolves: {
      open: ['Đêm khuya gió lạnh qua thềm,', 'Sói kia khoác áo êm đềm ngồi chung.'],
      end: ['Đình làng vắng tiếng trống canh,', 'Sói tru dưới bóng trăng thanh cả bầy.'],
    },
    lovers: {
      open: ['Trăng non soi xuống bờ ao,', 'Ai đem chỉ đỏ buộc vào tơ duyên.'],
      end: ['Mặc cho Sói, mặc cho làng,', 'Đôi ta còn lại, đá vàng có nhau.'],
    },
    tanner: {
      open: ['Có người giả bộ gian gian,', 'Dụ cho cả xóm luận bàn nhầm ta.'],
      end: ['Dây kia vừa đứt giữa trời,', 'Hắn cười ha hả: cả đời chờ đây.'],
    },
    draw: {
      open: ['Làng kia một tối trăng lu,', 'Người người ngờ vực, mịt mù trước sau.'],
      end: ['Canh tàn tiếng trống im hơi,', 'Đình hoang, bếp lạnh, còn nơi không người.'],
    },
    quiet: {
      open: ['Làng kia một tối trăng lu,', 'Người người ngờ vực, mịt mù trước sau.'],
      end: ['Ba đêm lặng ngắt như tờ,', 'Sói rình, làng thức, đôi bờ cầm chân.'],
    },
  },
  en: {
    villagers: {
      open: ['The red moon climbs above the hall,', 'a wolf sits smiling among them all.'],
      end: ['The bronze gong rings from door to door,', 'the wolves are gone, we fear no more.'],
    },
    werewolves: {
      open: ['A cold wind slips beneath the door,', 'a wolf puts on the coat you wore.'],
      end: ['No drum is left to mark the night,', 'the pack sings on in pale moonlight.'],
    },
    lovers: {
      open: ['A young moon leans across the pond,', 'a crimson thread, a secret bond.'],
      end: ['Let wolves and village rage and part,', 'two are still here, one beating heart.'],
    },
    tanner: {
      open: ['One sly old soul had but one plan:', 'to fool the village, every man.'],
      end: ['The strings are cut, the Tanner drops,', 'and laughs a laugh that never stops.'],
    },
    draw: {
      open: ['The moon hung dim, the lanes were blind,', 'and no one knew another’s mind.'],
      end: ['The drum is still, the fire is grey,', 'and not a soul has seen the day.'],
    },
    quiet: {
      open: ['The moon hung dim, the lanes were blind,', 'and no one knew another’s mind.'],
      end: ['Three nights went by without a sound,', 'the wolf and village held their ground.'],
    },
  },
};

const RANK: Record<string, number> = {
  shot: 12, turn: 11, guard_bite: 10, dead: 9, fell: 8.5, heal: 8, poison: 7, elder: 6, lynch: 6, grief: 5.5, cupid: 5, heir: 4, seer: 2, copy: 1.5, watch: 1, spared: 1,
};

/** The pictures an event can become, most dramatic first. */
function sceneOf(e: StoryEvent, roles: RoleId[]): { rank: number; art: StoryScene } | null {
  const s = (scene: SceneKind, rank: number, to?: Seat, by?: Seat) => ({ rank, art: { scene, to, by, roles } });
  switch (e.t) {
    case 'bite':
      if (e.out === 'dead') return s('kill', RANK.dead, e.to);
      if (e.out === 'guard') return s('guard', RANK.guard_bite, e.to, e.by);
      if (e.out === 'heal') return s('heal', RANK.heal, e.to, e.by);
      return s(e.out, RANK[e.out], e.to);
    case 'shot': return s('shot', RANK.shot, e.to, e.by);
    case 'poison': return s('poison', RANK.poison, e.to, e.by);
    case 'lynch': return s('lynch', RANK.lynch, e.to);
    case 'fell': return s('fell', RANK.fell, e.to);
    case 'grief': return s('grief', RANK.grief, e.to, e.with);
    case 'cupid': return s('cupid', RANK.cupid, e.a, e.b);
    case 'copy': return s('copy', RANK.copy, e.to, e.by);
    case 'heir': return s('heir', RANK.heir, e.from, e.by);
    case 'seer': return s('seer', RANK.seer, e.to, e.by);
    case 'guard': return s('guard', RANK.watch, e.to, e.by);
    case 'spared': return s('spared', RANK.spared);
    default: return null;
  }
}

export function sentence(e: StoryEvent, ch: StoryChapter, names: string[], lang: Language): string {
  const tr = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const n = (s?: Seat) => (s === undefined || s < 0 ? '?' : names[s]);
  // "Cupid (Thần Tình Yêu)" -> "Cupid": the gloss is for the role card, not a sentence.
  const role = (s: Seat) => (ROLES[ch.roles[s]]?.name[lang] ?? '').replace(/\s*\(.*\)$/, '');
  /** "Tiên Tri Gia Bảo" / "Gia Bảo the Seer" */
  const who = (s?: Seat) => (s === undefined || s < 0 ? '?' : lang === 'en' ? `${n(s)} the ${role(s)}` : `${role(s)} ${n(s)}`);
  switch (e.t) {
    case 'bite':
      if (e.out === 'dead') return tr(`Sói vồ ${who(e.to)}.`, `The wolves took ${who(e.to)}.`);
      // Saving oneself must not name the same person twice.
      if (e.out === 'guard' && e.by === e.to) return tr(`Sói vồ ${who(e.to)}, nhưng tự che được cho mình.`, `The wolves leapt at ${who(e.to)}, who held them off.`);
      if (e.out === 'guard') return tr(`Sói vồ ${who(e.to)}, ${who(e.by)} đứng che.`, `The wolves leapt at ${who(e.to)}; ${who(e.by)} stood in the way.`);
      if (e.out === 'heal' && e.by === e.to) return tr(`Sói cắn ${who(e.to)}, nhưng tự cứu được mình.`, `The wolves bit ${who(e.to)}, who healed themself.`);
      if (e.out === 'heal') return tr(`Sói cắn ${who(e.to)}, ${who(e.by)} cứu sống.`, `The wolves bit ${who(e.to)}; ${who(e.by)} saved them.`);
      if (e.out === 'turn') return tr(`Sói cắn ${n(e.to)}: Bán Sói không chết mà hóa Sói.`, `The wolves bit ${n(e.to)}: the Cursed did not die but turned Wolf.`);
      return tr(`Sói cắn ${who(e.to)}, cụ còn trụ được.`, `The wolves bit ${who(e.to)}, who held on.`);
    case 'guard':
      if (e.by === e.to) return tr(`${who(e.by)} tự canh cho mình.`, `${who(e.by)} stood guard over themself.`);
      return tr(`${who(e.by)} canh cho ${n(e.to)}.`, `${who(e.by)} kept watch over ${n(e.to)}.`);
    case 'poison': return tr(`${who(e.by)} đầu độc ${who(e.to)}.`, `${who(e.by)} poisoned ${who(e.to)}.`);
    case 'seer':
      return e.wolf
        ? tr(`${who(e.by)} soi ${n(e.to)}: đúng là Sói.`, `${who(e.by)} looked at ${n(e.to)}: a Wolf.`)
        : tr(`${who(e.by)} soi ${n(e.to)}: không phải Sói.`, `${who(e.by)} looked at ${n(e.to)}: not a Wolf.`);
    case 'cupid':
      return e.by === undefined
        ? tr(`${n(e.a)} và ${n(e.b)} thành đôi.`, `${n(e.a)} and ${n(e.b)} fell in love.`)
        : e.by === e.a || e.by === e.b
        // A Cupid in their own match is named once.
        ? tr(`${who(e.by)} se duyên mình với ${n(e.by === e.a ? e.b : e.a)}.`, `${who(e.by)} tied their own thread to ${n(e.by === e.a ? e.b : e.a)}.`)
        : tr(`${who(e.by)} se duyên ${n(e.a)} với ${n(e.b)}.`, `${who(e.by)} tied ${n(e.a)} to ${n(e.b)}.`);
    case 'copy': return tr(`${who(e.by)} chọn noi theo ${n(e.to)}.`, `${who(e.by)} chose to follow ${n(e.to)}.`);
    case 'heir': {
      const r = ROLES[e.role].name[lang].replace(/\s*\(.*\)$/, '');
      return tr(`Nhân Bản ${n(e.by)} thừa kế vai ${r}.`, `The Doppelgänger ${n(e.by)} inherited the role of ${r}.`);
    }
    case 'shot': return tr(`${who(e.by)} gục xuống, đạn đã ghim hạ ${who(e.to)}.`, `${who(e.by)} fell, and the marked shot took ${who(e.to)}.`);
    case 'grief': return tr(`${who(e.to)} chết theo người yêu ${n(e.with)}.`, `${who(e.to)} died of grief for ${n(e.with)}.`);
    case 'frenzy': return tr('Sói Con chết, đêm sau bầy được cắn hai người.', 'The Wolf Pup died: the next night the pack may bite two.');
    case 'lynch': {
      const faction = ROLES[ch.roles[e.to]]?.faction;
      // A table that does not record votes has no number to print.
      const v = e.votes ? tr(`, ${e.votes} phiếu`, `, ${e.votes} ${e.votes === 1 ? 'vote' : 'votes'}`) : '';
      if (ch.roles[e.to] === 'tanner') return tr(`Làng treo ${who(e.to)}, đúng ý hắn${v}.`, `The village hanged ${who(e.to)}, just as planned${v}.`);
      if (faction === 'werewolf') return tr(`Làng treo trúng ${who(e.to)}${v}.`, `The village rightly hanged ${who(e.to)}${v}.`);
      return tr(`Làng treo nhầm ${who(e.to)}${v}.`, `The village wrongly hanged ${who(e.to)}${v}.`);
    }
    case 'fell': return tr(`${who(e.to)} đã rời cuộc chơi.`, `${who(e.to)} is out of the game.`);
    case 'spared':
      return e.tie ? tr('Phiếu hòa, không ai bị treo.', 'The vote was tied: nobody hanged.') : tr('Cả làng không treo ai.', 'The village hanged nobody.');
    case 'sealed': return tr('Treo oan cụ Già Làng, cả làng mất hết phép.', 'Hanging the Elder cost the village all its powers.');
  }
}

const WIN_LINE: Record<string, [string, string]> = {
  villagers: ['Dân làng thắng.', 'The village wins.'],
  werewolves: ['Phe Sói thắng.', 'The wolves win.'],
  lovers: ['Tình Nhân thắng.', 'The lovers win.'],
  tanner: ['Kẻ Chán Đời thắng.', 'The Tanner wins.'],
  draw: ['Hòa: cả làng không còn ai.', 'A draw: nobody survived.'],
  quiet: ['Hòa: ba ngày đêm liền không ai chết.', 'A draw: three days and nights in a row without a death.'],
};

/** Carved across the last picture: the one that gets sent to friends. */
const WIN_BANNER: Record<keyof typeof WIN_LINE, [string, string]> = {
  villagers: ['DÂN LÀNG THẮNG', 'THE VILLAGE WINS'],
  werewolves: ['SÓI THẮNG', 'THE WOLVES WIN'],
  lovers: ['TÌNH NHÂN THẮNG', 'THE LOVERS WIN'],
  tanner: ['CHÁN ĐỜI THẮNG', 'THE TANNER WINS'],
  draw: ['HÒA: KHÔNG CÒN AI', 'A DRAW: NO ONE LEFT'],
  quiet: ['HÒA: BA ĐÊM YÊN ẮNG', 'A DRAW: THREE QUIET NIGHTS'],
};

interface Draft {
  page: StoryPage;
  rank: number;
  chapters: StoryChapter[];
}

function chapterDraft(ch: StoryChapter, names: string[], lang: Language): Draft {
  const night = ch.k === 'night';
  const scenes = ch.ev
    .flatMap((e) => {
      const made = sceneOf(e, ch.roles);
      if (!made) return [];
      made.art.night = night;
      if (e.t === 'seer') made.art.wolf = e.wolf;
      if (e.t === 'lynch') {
        made.art.wolf = ROLES[ch.roles[e.to]]?.faction === 'werewolf';
        made.art.voters = (ch.votes ?? []).filter(([, t]) => t === e.to).map(([v]) => v);
        if (ch.mayor !== undefined && made.art.voters.includes(ch.mayor)) made.art.mayor = ch.mayor;
      }
      if (e.t === 'spared') {
        // A tie weighs the two most voted, whoever they are.
        const count = new Map<Seat, number>();
        for (const [, t] of ch.votes ?? []) if (t >= 0) count.set(t, (count.get(t) ?? 0) + 1);
        [made.art.to, made.art.by] = e.tied ?? [...count].sort((a, b) => b[1] - a[1]).map(([s]) => s);
      }
      return [made];
    })
    .sort((a, b) => b.rank - a.rank);
  // Choosing a model is never the big moment: it only ever takes a small picture.
  const lead = scenes.find((s) => s.art.scene !== 'copy');
  const main = lead ?? { rank: 0, art: { scene: 'quiet' as const, roles: ch.roles, night } };
  const extras = scenes.filter((s) => s !== lead).slice(0, 2).map((s) => s.art);
  const lines = ch.ev.map((e) => sentence(e, ch, names, lang));
  if (night && !ch.ev.some((e) => e.t === 'bite' || e.t === 'poison' || e.t === 'shot')) {
    lines.unshift(lang === 'en' ? 'A quiet night.' : 'Một đêm không ai ra đi.');
  }
  return {
    page: {
      key: `${ch.k}-${ch.r}`,
      title: night ? (lang === 'en' ? `Night ${ch.r}` : `Đêm ${ch.r}`) : lang === 'en' ? `Day ${ch.r}` : `Ngày ${ch.r}`,
      lines,
      art: main.art,
      extras: extras.length ? extras : undefined,
    },
    rank: main.rank,
    chapters: [ch],
  };
}

/** A long match: fold the quietest page into its neighbour. Every sentence stays in the text. */
function fold(drafts: Draft[], max: number): Draft[] {
  const list = [...drafts];
  while (list.length > max) {
    let i = 0;
    for (let k = 1; k < list.length; k++) {
      // least crowded first, then least dramatic
      const score = (d: Draft) => d.chapters.length * 100 + d.rank;
      if (score(list[k]) < score(list[i])) i = k;
    }
    const prev = list[i - 1];
    const next = list[i + 1];
    const j = !prev || (next && next.chapters.length < prev.chapters.length) ? i + 1 : i - 1;
    const [a, b] = i < j ? [list[i], list[j]] : [list[j], list[i]];
    const [top, low] = b.rank > a.rank ? [b, a] : [a, b];
    const head = (d: Draft) => (d.chapters.length === 1 ? d.page.lines.map((l, n) => (n ? l : `${d.page.title}: ${l}`)) : d.page.lines);
    // The quieter one's moments become small pictures, each saying when it happened.
    const moved = [low.page.art, ...(low.page.extras ?? [])].filter((x) => x.scene !== 'quiet').map((x) => ({ ...x, when: x.when ?? low.page.title }));
    const extras = [...moved.slice(0, 1), ...(top.page.extras ?? []), ...moved.slice(1)].slice(0, 2);
    list.splice(Math.min(i, j), 2, {
      rank: top.rank,
      chapters: [...a.chapters, ...b.chapters],
      page: {
        ...top.page,
        key: `${a.page.key}+${b.page.key}`,
        title: `${a.page.title.split(' – ')[0]} – ${b.page.title.split(' – ').pop()}`,
        lines: [...head(a), ...head(b)],
        extras: extras.length ? extras : undefined,
      },
    });
  }
  return list;
}

/** 1-3 praises computed from what really happened; nothing to praise, nothing shown. */
export function awardsOf(story: MatchStory, names: string[], lang: Language): StoryAward[] {
  const tr = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const tally = () => new Map<Seat, number>();
  const bump = (m: Map<Seat, number>, s: Seat) => m.set(s, (m.get(s) ?? 0) + 1);
  const hits = tally();
  const shields = tally();
  const heals = tally();
  const wolfPoison = tally();
  const wolfShot = tally();
  const found = tally();
  /** Villagers hanged with the most votes (two equals share it). */
  let wronged: Array<{ seat: Seat; votes: number; role: RoleId }> = [];
  for (const ch of story.ch) {
    for (const [voter, target] of ch.votes ?? []) {
      // Only a village voter earns it: a wolf voting out a packmate is theatre.
      if (target >= 0 && isWolf(ch.roles[target]) && ROLES[ch.roles[voter]].faction !== 'werewolf') bump(hits, voter);
    }
    for (const e of ch.ev) {
      if (e.t === 'bite' && e.out === 'guard' && e.by !== undefined) bump(shields, e.by);
      if (e.t === 'bite' && e.out === 'heal' && e.by !== undefined) bump(heals, e.by);
      if (e.t === 'poison' && isWolf(ch.roles[e.to])) bump(wolfPoison, e.by);
      if (e.t === 'shot' && isWolf(ch.roles[e.to])) bump(wolfShot, e.by);
      if (e.t === 'seer' && e.wolf) bump(found, e.by);
      if (e.t === 'lynch' && ROLES[ch.roles[e.to]].faction === 'villager' && e.votes >= 2 && e.votes >= (wronged[0]?.votes ?? 0)) {
        if (e.votes > (wronged[0]?.votes ?? 0)) wronged = [];
        wronged.push({ seat: e.to, votes: e.votes, role: ch.roles[e.to] });
      }
    }
  }
  const out: StoryAward[] = [];
  const praise = (m: Map<Seat, number>, min: number, title: string, text: (n: number) => string) => {
    const best = Math.max(0, ...m.values());
    const who = [...m].filter(([, v]) => v === best).map(([s]) => s);
    // Too many equals is not an award.
    if (best >= min && who.length <= 2) out.push({ title, text: `${who.map((s) => names[s]).join(tr(' và ', ' and '))}: ${text(best)}` });
  };
  praise(hits, 2, tr('Mắt tinh nhất', 'Sharpest eye'), (n) => tr(`bỏ phiếu trúng Sói ${n} lần`, `voted for a wolf ${n} times`));
  // Three or more equals would be a list, not an honour.
  if (wronged.length && wronged.length <= 2) {
    out.push({
      title: tr('Oan nhất', 'Most wronged'),
      text: wronged
        .map((w) => tr(`${names[w.seat]}: ${ROLES[w.role].name.vi} mà lãnh ${w.votes} phiếu treo`, `${names[w.seat]}: innocent ${ROLES[w.role].name.en}, hanged with ${w.votes} ${w.votes === 1 ? 'vote' : 'votes'}`))
        .join('. '),
    });
  }
  praise(shields, 1, tr('Lá chắn vàng', 'Golden shield'), (n) => tr(`đỡ cho làng ${n} lần`, `blocked the wolves ${n === 1 ? 'once' : `${n} times`}`));
  praise(heals, 1, tr('Mát tay', 'Healing hands'), () => tr('cứu một mạng khỏi nanh Sói', 'pulled someone out of the wolves’ jaws'));
  praise(wolfPoison, 1, tr('Thuốc đúng người', 'Right dose'), () => tr('đầu độc trúng Sói', 'poisoned a wolf'));
  praise(wolfShot, 1, tr('Phát súng để đời', 'Shot of a lifetime'), () => tr('ngã xuống vẫn hạ được Sói', 'took a wolf down while falling'));
  praise(found, 1, tr('Con mắt thứ ba', 'Third eye'), (n) => tr(`soi ra Sói ${n} lần`, `unmasked a wolf ${n === 1 ? 'once' : `${n} times`}`));
  return out.slice(0, 3);
}

/** `covered`: the viewer's seat, when a bot held it to the end and so their side's win is not theirs. */
export function buildScroll(story: MatchStory, players: StoryPlayer[], winner: string, lang: Language, covered = -1): Scroll {
  const tr = (vi: string, en: string) => (lang === 'en' ? en : vi);
  // A draw with someone still standing is the quiet one: nobody fell for three days and nights.
  const side = winner === 'draw' && players.some((p) => p.isAlive) ? 'quiet' : winner in WIN_LINE ? winner : 'draw';
  // A name never breaks across two lines of a caption.
  const names = players.map((p) => cleanName(p.name).replace(/ /g, '\u00a0'));
  const roles = players.map((p) => p.roleId);
  const chapters = [...story.ch].sort((a, b) => a.r - b.r || (a.k === 'night' ? -1 : 1));
  // The last chapter ended the match: there is no next night for a Wolf Pup's legacy to happen in.
  const end = chapters.at(-1);
  if (end) chapters[chapters.length - 1] = { ...end, ev: end.ev.filter((e) => e.t !== 'frenzy') };
  const all = players.map((_, i) => i);
  const fallen = all.filter((i) => !players[i].isAlive);
  const survivors = all.filter((i) => players[i].isAlive);
  const verses = VERSES[lang === 'en' ? 'en' : 'vi'][side];

  const opening: StoryPage = {
    key: 'opening',
    title: tr('Mở màn', 'Overture'),
    lines: [tr(`Làng có ${players.length} người, trăng vừa lên.`, `${players.length} players, and the moon is rising.`)],
    verse: verses.open,
    art: { scene: 'opening', roles },
  };
  // Past twelve faces the names no longer fit inside the picture: they move to the caption.
  const crowd = players.length > 12;
  // Roles as dealt: a Cursed who turned or a Doppelganger who inherited is still what the night captions first call them.
  const dealt = dealtRoles(story, players);
  const cast: StoryPage = {
    key: 'cast',
    title: tr('Người trong làng', 'The players'),
    lines: crowd
      ? [all.map((i) => `${i + 1}. ${names[i]}: ${ROLES[dealt[i]].name[lang]}`).join(' · ')]
      : [tr('Ai là ai trong làng.', 'Who was who.')],
    alt: crowd ? undefined : all.map((i) => `${names[i]}: ${ROLES[dealt[i]].name[lang]}`).join(', '),
    art: { scene: 'cast', roles: dealt },
    seats: all,
  };
  const winners = all.filter((i) => {
    const p = players[i];
    const last = story.ch.at(-1)?.ev.find((e) => e.t === 'lynch');
    if (side === 'villagers') return ROLES[p.roleId].faction === 'villager';
    if (side === 'werewolves') return ROLES[p.roleId].faction === 'werewolf';
    if (side === 'lovers') return p.isAlive;
    if (side === 'tanner') return p.roleId === 'tanner' && last?.t === 'lynch' && last.to === i;
    return false;
  });
  // A draw has no winners: its print lays down the last one to die who was not a wolf.
  const lastHuman = story.ch
    .flatMap((c) => c.ev)
    .flatMap((e) => (e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || e.t === 'fell' || (e.t === 'bite' && e.out === 'dead') ? [e.to] : []))
    .filter((i) => ROLES[players[i].roleId].faction !== 'werewolf')
    .at(-1);
  const lastVotes = chapters.filter((c) => c.k === 'day').at(-1);
  const ending: StoryPage = {
    key: 'ending',
    title: tr(...WIN_BANNER[side]),
    lines: [
      tr(...WIN_LINE[side]),
      survivors.length
        ? tr(`Còn sống: ${survivors.map((i) => names[i]).join(', ')}.`, `Still standing: ${survivors.map((i) => names[i]).join(', ')}.`)
        : tr('Không ai còn sống.', 'No one is left.'),
      ...(names[covered] ? [tr(`Máy chơi hộ ${names[covered]} tới hết ván: không tính thắng.`, `A bot held ${names[covered]}’s seat to the end: no win for them.`)] : []),
    ],
    verse: verses.end,
    // The Tanner's curtain shows the very people who did his bidding.
    art: { scene: `end_${side}` as SceneKind, roles, voters: side === 'tanner' ? (lastVotes?.votes ?? []).filter(([, t]) => t === winners[0]).map(([v]) => v) : undefined },
    seats: side === 'draw' ? (lastHuman === undefined ? [] : [lastHuman]) : side === 'quiet' ? survivors : winners,
  };

  // Opening + cast + ending leave nine pages for the nights and days.
  const body = fold(chapters.map((ch) => chapterDraft(ch, names, lang)), MAX_PAGES - 3).map((d) => d.page);
  // No two hangings in a row are printed from the same block; the one that ends the wolves is the climax.
  const hangings = body.filter((p) => p.art.scene === 'lynch');
  hangings.forEach((p, i) => (p.art.variant = i % 3));
  const last = hangings.at(-1);
  if (side === 'villagers' && last?.art.wolf && body.at(-1) === last) last.art.climax = true;
  const pages = [opening, cast, ...body];
  if (pages.length + 1 < MIN_PAGES) {
    pages.push({
      key: 'memorial',
      title: tr('Bia làng', 'The stones'),
      lines: [
        fallen.length
          ? tr(`Đã nằm xuống: ${fallen.map((i) => `${names[i]} (${ROLES[players[i].roleId].name.vi})`).join(', ')}.`, `Fallen: ${fallen.map((i) => `${names[i]} (${ROLES[players[i].roleId].name.en})`).join(', ')}.`)
          : tr('Chưa ai phải nằm xuống.', 'No one has fallen.'),
      ],
      art: { scene: 'memorial', roles },
      seats: fallen,
    });
  }
  pages.push(ending);
  return { pages, awards: awardsOf(story, names, lang) };
}
