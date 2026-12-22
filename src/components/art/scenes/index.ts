// All 13 faces live in one bundle: loading art per role would reveal the role.
import { ROLES } from '../../../game/roles.ts';
import type { RoleId } from '../../../types/game.ts';
import { emblemMarkup } from '../emblems.ts';
import { card } from '../kit.ts';
import { seer } from './seer.ts';

// ponytail: placeholder scene (big emblem) until every final print exists.
const placeholder = (role: RoleId) => () =>
  card(ROLES[role].color, '', `<svg x="50" y="90" width="200" height="200" viewBox="0 0 40 40">${emblemMarkup(role)}</svg>`);

const SCENES: Partial<Record<RoleId, () => string>> = { seer };

const cache: Partial<Record<RoleId, string>> = {};

export const roleArtMarkup = (role: RoleId): string => {
  const id = ROLES[role] ? role : 'villager';
  return (cache[id] ??= (SCENES[id] ?? placeholder(id))());
};
