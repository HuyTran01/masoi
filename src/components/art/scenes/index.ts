// All 13 faces live in one bundle: loading art per role would reveal the role.
import type { RoleId } from '../../../types/game.ts';
import { bodyguard } from './bodyguard.ts';
import { cupid } from './cupid.ts';
import { cursed } from './cursed.ts';
import { doppelganger } from './doppelganger.ts';
import { elder } from './elder.ts';
import { hunter } from './hunter.ts';
import { seer } from './seer.ts';
import { tanner } from './tanner.ts';
import { traitor } from './traitor.ts';
import { villager } from './villager.ts';
import { werewolf } from './werewolf.ts';
import { witch } from './witch.ts';
import { wolf_pup } from './wolf_pup.ts';

const SCENES: Record<RoleId, () => string> = {
  villager, werewolf, seer, bodyguard, witch, hunter, cupid, wolf_pup, tanner, doppelganger, elder, cursed, traitor,
};

const cache: Partial<Record<RoleId, string>> = {};

export const roleArtMarkup = (role: RoleId): string => {
  const id = SCENES[role] ? role : 'villager';
  return (cache[id] ??= SCENES[id]());
};
