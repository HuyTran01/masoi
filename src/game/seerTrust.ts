// How scripted villagers weigh Seer claims, shared by Solo (smartAI) and Online (autoGM). Public information only.

/** One thing a Seer claimer said out loud: who, and whom they called a Wolf. Lists are in the order they were said. */
export interface SeerClaim {
  by: string;
  wolves: string[];
}

/** How often a villager goes along with a lone claim; the others argue. (Between two claims, picking a side is the opinion.) */
export const FOLLOW_CLAIM = 0.4;
/** Online: how often a villager with no claim to follow joins the leading vote. */
export const FOLLOW_WAGON = 0.5;
const NAMED_DOUBT = 0.8;

/**
 * The claimer one villager sides with, and everybody that claimer accuses. Public reasons only: speaking first counts a
 * little, claiming after somebody had already named you a Wolf counts against you. Answering a claimer by naming him
 * does not (that is what a real Seer does with a liar). A weighted draw: every bot has its own opinion.
 */
export function believedClaim(said: SeerClaim[], rng: () => number = Math.random): (SeerClaim & { contested: boolean }) | null {
  const claimers = [...new Set(said.map((s) => s.by))];
  const weights = claimers.map((by, i) => {
    const named = said.slice(0, said.findIndex((s) => s.by === by)).some((s) => s.wolves.includes(by));
    return 1 + (i === 0 ? 0.15 : 0) - (named ? NAMED_DOUBT : 0);
  });
  let roll = rng() * weights.reduce((a, b) => a + b, 0);
  const by = claimers.find((_, i) => (roll -= weights[i]) < 0) ?? claimers[0];
  if (!by) return null;
  return { by, wolves: said.flatMap((s) => (s.by === by ? s.wolves : [])), contested: claimers.length > 1 };
}
