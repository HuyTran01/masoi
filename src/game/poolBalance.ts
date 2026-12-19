import { BALANCE_TOLERANCE, generateBalancedRoster, rosterBalance } from './rules';
import type { RoleId } from '../types/game';

export type PoolBalance = { status: 'balanced' } | { status: 'wolf' | 'village'; worst: number };

/**
 * Can the dealer produce a balanced roster from this role pool? Runs the real dealer `trials` times:
 * every deal within +-BALANCE_TOLERANCE -> balanced; otherwise the pool is too narrow and favours the side of the
 * worst deal (negative = wolves). Cheap (the dealer is pure and bounded), meant for a useMemo in the pool pickers.
 */
export function poolBalance(
  playerCount: number,
  pool: readonly RoleId[] | undefined,
  trials = 30,
  rng: () => number = Math.random
): PoolBalance {
  let worst = 0;
  for (let i = 0; i < trials; i++) {
    const b = rosterBalance(generateBalancedRoster(playerCount, undefined, rng, pool));
    if (Math.abs(b) > BALANCE_TOLERANCE && Math.abs(b) > Math.abs(worst)) worst = b;
  }
  return worst === 0 ? { status: 'balanced' } : { status: worst < 0 ? 'wolf' : 'village', worst };
}
