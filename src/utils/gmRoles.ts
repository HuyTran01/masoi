// Who holds what, for the moderator: which seats a night call lights, and the deck as counted roles.
import { ROLES } from '../game/roles';
import type { Language, NightActions, Player, RoleId } from '../types/game';

export const shortRoleName = (id: RoleId, lang: Language) => (ROLES[id].name[lang] || ROLES[id].name.vi).replace(/\s*\(.*\)$/, '');

/** Seats that open their eyes for this call. With nobody able, the dead or spent holders: the call is a fake one. */
export function calledSeats(role: RoleId, players: Player[]): Set<string> {
  const holders = players.filter((p) => (role === 'werewolf' ? p.roleId === 'werewolf' || p.roleId === 'wolf_pup' : p.roleId === role));
  const alive = holders.filter((p) => p.isAlive);
  const able = role === 'werewolf' ? alive : alive.filter((p) => !p.hasUsedPower);
  return new Set((able.length ? able : holders).map((p) => p.id));
}

const rank = (id: RoleId) => (ROLES[id].faction === 'werewolf' ? 0 : id === 'villager' ? 2 : 1);
/** Wolves first, plain villagers last. */
export const ROLE_ORDER = (Object.keys(ROLES) as RoleId[]).sort((a, b) => rank(a) - rank(b));

/** Never seat order: the list is shown to the whole village. */
export function roleCounts(deck: ReadonlyArray<RoleId | null | undefined>): Array<[RoleId, number]> {
  return ROLE_ORDER.map((id): [RoleId, number] => [id, deck.filter((r) => r === id).length])
    .filter(([, n]) => n > 0);
}

// ---- Real cards: the deck is chosen by count; who holds what is found out on the first night. ----

/** Called on Night 1 only to be seen: they have nothing to do at night. */
export const FIND_ONLY: RoleId[] = ['elder', 'cursed', 'tanner', 'traitor', 'wolf_pup'];

/** The suggested deck, bent to hold every card already known to be at a seat. Villagers give way first. */
export function fitDeck(cards: readonly RoleId[], known: readonly RoleId[]): RoleId[] {
  const rest = [...cards];
  for (const id of known) {
    const at = rest.indexOf(id);
    if (at >= 0) rest.splice(at, 1);
  }
  rest.sort((a, b) => rank(a) - rank(b));
  return [...known, ...rest].slice(0, cards.length);
}

/**
 * Two phones naming a card the suggested deck holds only once would quietly reshape the deck (see `fitDeck`):
 * say so instead. Seats typed by the moderator alone are deliberate and pass.
 */
export function claimClash(lang: Language, suggested: readonly RoleId[], seats: ReadonlyArray<{ roleId?: RoleId | null; roleSource?: string | null }>): string | null {
  for (const { roleId, roleSource } of seats) {
    if (roleSource !== 'self_input' || !roleId) continue;
    const n = seats.filter((s) => s.roleId === roleId).length;
    if (n > 1 && n > suggested.filter((id) => id === roleId).length)
      return lang === 'vi' ? `${n} người cùng nhận ${shortRoleName(roleId, lang)}` : `${n} players claim ${shortRoleName(roleId, lang)}`;
  }
  return null;
}

const DECKS = 'masoi_gm_decks';
const readDecks = (): Record<string, unknown> => {
  try {
    return (JSON.parse(localStorage.getItem(DECKS) || '{}') as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
};

/** The deck this device last started a real-card match with at this head count; null if none, or no longer usable. */
export function savedDeck(seats: number): RoleId[] | null {
  const deck = readDecks()[seats];
  const usable = Array.isArray(deck) && deck.length === seats && deck.every((id) => Object.hasOwn(ROLES, id)) && deck.some((id) => id === 'werewolf' || id === 'wolf_pup');
  return usable ? (deck as RoleId[]) : null;
}

export function rememberDeck(deck: readonly RoleId[]): void {
  try {
    localStorage.setItem(DECKS, JSON.stringify({ ...readDecks(), [deck.length]: deck }));
  } catch {
    /* private mode or a full disk: the suggestion still works */
  }
}

/** The night target a role may never aim at itself: dropped when that seat turns out to be the role's own. */
export function withoutSelfTarget(actions: NightActions, role: RoleId, id: string): NightActions {
  const key = ({ hunter: 'hunterTargetId', doppelganger: 'doppelgangerTargetId', witch: 'witchPoisonTargetId', seer: 'seerTargetId' } as const)[
    role as 'hunter' | 'doppelganger' | 'witch' | 'seer'
  ];
  return key && actions[key] === id ? { ...actions, [key]: null } : actions;
}

/** What stops the match, short enough for the start button, or null. */
export function deckProblem(lang: Language, deck: readonly RoleId[], known: readonly RoleId[], seats: number): string | null {
  const vi = lang === 'vi';
  const off = seats - deck.length;
  if (off) return vi ? `${off > 0 ? 'Thiếu' : 'Thừa'} ${Math.abs(off)} lá` : `${Math.abs(off)} card${Math.abs(off) > 1 ? 's' : ''} ${off > 0 ? 'short' : 'too many'}`;
  const count = (list: readonly RoleId[], id: RoleId) => list.filter((r) => r === id).length;
  const short = known.find((id) => count(known, id) > count(deck, id));
  if (short) {
    const name = shortRoleName(short, lang);
    const [named, have] = [count(known, short), count(deck, short)];
    if (named < 2) return vi ? `Thiếu lá ${name}` : `No ${name} card left`;
    return vi ? `${named} người nhận ${name}, ${have ? `chỉ có ${have} lá` : 'không có lá'}` : `${named} players claim ${name}, ${have || 'no'} card${have > 1 ? 's' : ''}`;
  }
  if (!deck.some((id) => id === 'werewolf' || id === 'wolf_pup')) return vi ? 'Chưa có lá Sói' : 'No Wolf card';
  return null;
}

/**
 * The moderator taps who opened their eyes for `role`. Only `blind` seats (no role when the match started) can be
 * set or cleared; tapping a set seat clears it; with a single card the role moves to the new seat.
 */
export function pointOut(players: Player[], blind: readonly string[], id: string, role: RoleId, need: number): Player[] {
  const tapped = players.find((p) => p.id === id);
  if (!tapped || !blind.includes(id)) return players;
  const set = (ids: Record<string, RoleId>) =>
    players.map((p) => (ids[p.id] ? { ...p, roleId: ids[p.id], elderLives: ids[p.id] === 'elder' ? 2 : undefined } : p));
  if (tapped.roleId === role) return set({ [id]: 'villager' });
  if (tapped.roleId !== 'villager') return players;
  const held = players.filter((p) => p.roleId === role);
  if (held.length < need) return set({ [id]: role });
  return need === 1 && blind.includes(held[0].id) ? set({ [held[0].id]: 'villager', [id]: role }) : players;
}

const plural = (name: string) => (/cursed$/i.test(name) ? name : /wolf$/i.test(name) ? name.replace(/f$/i, 'ves') : /(ch|s)$/i.test(name) ? `${name}es` : `${name}s`);

/** The sentence the moderator reads out. */
export function roleSentence(lang: Language, deck: ReadonlyArray<RoleId | null | undefined>): string {
  const list = roleCounts(deck)
    // No-break spaces: "2 Ma Sói" never splits across two lines of the sentence.
    .map(([id, n]) => `${n} ${lang === 'en' && n > 1 ? plural(shortRoleName(id, lang)) : shortRoleName(id, lang)}`.replace(/ /g, '\u00a0'))
    .join(', ');
  if (!list) return '';
  return lang === 'vi' ? `Ván này có ${list}.` : `This game has ${list}.`;
}
