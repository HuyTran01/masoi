// All 13 faces live in one bundle: loading art per role would reveal the role.
import { ROLES } from '../../../game/roles.ts';
import type { RoleId } from '../../../types/game.ts';
import { emblemMarkup } from '../emblems.ts';
import { card } from '../ink.ts';

// ponytail: placeholder scene (big emblem) until the final prints replace it.
const placeholder = (role: RoleId) => `<svg x="90" y="150" width="320" height="320" viewBox="0 0 40 40">${emblemMarkup(role)}</svg>`;

const cache: Partial<Record<RoleId, string>> = {};

export const roleArtMarkup = (role: RoleId): string => {
  const id = ROLES[role] ? role : 'villager';
  return (cache[id] ??= card(id, placeholder(id)));
};
