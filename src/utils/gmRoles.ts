// Who holds what, for the moderator: which seats a night call lights, and the deck as counted roles.
import { ROLES } from '../game/roles';
import type { Language, Player, RoleId } from '../types/game';

export const shortRoleName = (id: RoleId, lang: Language) => (ROLES[id].name[lang] || ROLES[id].name.vi).replace(/\s*\(.*\)$/, '');

/** Seats that open their eyes for this call. With nobody able, the dead or spent holders: the call is a fake one. */
export function calledSeats(role: RoleId, players: Player[]): Set<string> {
  const holders = players.filter((p) => (role === 'werewolf' ? p.roleId === 'werewolf' || p.roleId === 'wolf_pup' : p.roleId === role));
  const alive = holders.filter((p) => p.isAlive);
  const able = role === 'werewolf' ? alive : alive.filter((p) => !p.hasUsedPower);
  return new Set((able.length ? able : holders).map((p) => p.id));
}

/** Wolves first, plain villagers last. Never seat order: the list is shown to the whole village. */
export function roleCounts(deck: ReadonlyArray<RoleId | null | undefined>): Array<[RoleId, number]> {
  const rank = (id: RoleId) => (ROLES[id].faction === 'werewolf' ? 0 : id === 'villager' ? 2 : 1);
  return (Object.keys(ROLES) as RoleId[])
    .sort((a, b) => rank(a) - rank(b))
    .map((id): [RoleId, number] => [id, deck.filter((r) => r === id).length])
    .filter(([, n]) => n > 0);
}

const plural = (name: string) => (/wolf$/i.test(name) ? name.replace(/f$/i, 'ves') : /(ch|s)$/i.test(name) ? `${name}es` : `${name}s`);

/** The sentence the moderator reads out. */
export function roleSentence(lang: Language, deck: ReadonlyArray<RoleId | null | undefined>): string {
  const list = roleCounts(deck)
    // No-break spaces: "2 Ma Sói" never splits across two lines of the sentence.
    .map(([id, n]) => `${n} ${lang === 'en' && n > 1 ? plural(shortRoleName(id, lang)) : shortRoleName(id, lang)}`.replace(/ /g, '\u00a0'))
    .join(', ');
  if (!list) return '';
  return lang === 'vi' ? `Ván này có ${list}.` : `This game has ${list}.`;
}
