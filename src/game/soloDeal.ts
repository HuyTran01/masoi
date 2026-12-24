// How Solo ("Chơi với máy") deals. Online and the Moderator call generateBalancedRoster and never come here.
import { ALL_ROLE_IDS, assignPreferredRoleToDeck, generateBalancedRoster } from './rules';
import { applyStorylineRoleSetup } from './smartAI';
import type { RoleId, StorylineId } from '../types/game';

/**
 * Share of default deals that trade one Werewolf for the Traitor, by table size; sizes not listed are dealt as ever.
 * From scripted-bot matches only (24/12/2026, 3000 per size): tables where the Wolves won over 60% get the share
 * that brings them to 45-60%. From 17 to 19 seats even every match leaves them at 63-69% (one trade is the limit).
 * 7 is below the 8 seats from which generateBalancedRoster deals a Traitor; this trade brings it there too (owner
 * ok'd it). The Traitor weighs -6 like a Werewolf, so the balance score is unchanged.
 */
export const TRAITOR_SWAP_CHANCE: Readonly<Record<number, number>> = {
  7: 2 / 3, 8: 0.5, 9: 0.4, 11: 1, 12: 1, 13: 1, 14: 1, 15: 0.75, 16: 1, 17: 1, 18: 1, 19: 1, 20: 1,
};

const NO_TRAITOR = ALL_ROLE_IDS.filter((r) => r !== 'traitor');

/** The random deck of a match where the player chose nothing. */
export function dealSoloRoster(
  playerCount: number,
  rng: () => number = Math.random,
  chance: number = TRAITOR_SWAP_CHANCE[playerCount] ?? 0
): RoleId[] {
  if (!chance || rng() >= chance) return generateBalancedRoster(playerCount, undefined, rng);
  // Dealt without a Traitor first, so the trade never makes a second one. A Wolf Pup is left alone (it weighs -8).
  const deck = generateBalancedRoster(playerCount, undefined, rng, NO_TRAITOR);
  const i = deck.indexOf('werewolf');
  // No trade without a Werewolf to give up, or when it is the only wolf that can bite.
  if (i < 0 || deck.filter((r) => r === 'werewolf' || r === 'wolf_pup').length < 2) return deck;
  deck[i] = 'traitor';
  return deck;
}

/** Seat 0 is the player. A chosen role, storyline or role pool is dealt exactly as chosen, with no trade. */
export function dealSoloDeck(
  playerCount: number,
  role: RoleId | 'random',
  storyline: StorylineId,
  pool: RoleId[] | undefined,
  rng: () => number = Math.random
): RoleId[] {
  if (role === 'random' && storyline === 'random_dramatic' && !pool) return dealSoloRoster(playerCount, rng);
  const deck = assignPreferredRoleToDeck(generateBalancedRoster(playerCount, undefined, rng, pool), role);
  return applyStorylineRoleSetup(deck, storyline, playerCount, role);
}
