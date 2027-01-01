// What scripted bots do about Seer claims, shared by Solo (smartAI) and Online (autoGM). Public information only.

/** One thing a Seer claimer said out loud: who, and whom they called a Wolf. Lists are in the order they were said. */
export interface SeerClaim {
  by: string;
  wolves: string[];
}

/** How often a villager goes along with a lone claim; the others argue. (Between two claims, picking a side is the opinion.) */
export const FOLLOW_CLAIM = 0.4;
/** Online: how often a villager with no claim to follow joins the leading vote. */
export const FOLLOW_WAGON = 0.5;
const NAMED_DOUBT = 0.35;
/** Between two claims, how often somebody believes neither. */
const NEITHER = 0.1;

/**
 * The claimer one villager sides with, everybody that claimer accuses and the claimers it takes for liars. Public reasons
 * only: speaking first counts a little, claiming after somebody had already named you a Wolf counts a little against you. Answering a claimer by naming him
 * does not (that is what a real Seer does with a liar). A weighted draw: every bot has its own opinion.
 *
 * `mine`: the side its head has already picked (botMind.ts `side`), null for neither. Only an undecided head is drawn
 * for: a second draw sent ballots onto the very claimer the bot had just said it believed.
 */
export function believedClaim(said: SeerClaim[], rng: () => number = Math.random, mine?: string | null): (SeerClaim & { contested: boolean; liars?: string[] }) | null {
  if (mine === null) return null;
  const claimers = [...new Set(said.map((s) => s.by))];
  const weights = claimers.map((by, i) => {
    const named = said.slice(0, said.findIndex((s) => s.by === by)).some((s) => s.wolves.includes(by));
    return 1 + (i === 0 ? 0.15 : 0) - (named ? NAMED_DOUBT : 0);
  });
  const contested = claimers.length > 1 || Boolean(mine && claimers.some((c) => c !== mine));
  let roll = (rng() * weights.reduce((a, b) => a + b, 0)) / (contested ? 1 - NEITHER : 1);
  const by = mine ?? claimers.find((_, i) => (roll -= weights[i]) < 0) ?? (contested ? undefined : claimers[0]);
  if (!by) return null;
  return { by, wolves: said.flatMap((s) => (s.by === by ? s.wolves : [])), contested, ...(contested ? { liars: claimers.filter((c) => c !== by) } : {}) };
}

/**
 * The bite of a scripted pack, in both modes: usually somebody who claimed Seer (any of them, by chance; not always,
 * the Bodyguard may be waiting there), else anybody. Wolf lovers are spared while there is another choice.
 * `taken` is the first bite when this is the second one.
 */
export function pickPackPrey(
  players: Array<{ id: string; roleId: string; isAlive: boolean; loverId?: string | null }>,
  claimerIds: readonly string[],
  taken?: string | null,
  rng: () => number = Math.random
): string | null {
  const isWolf = (p: { roleId: string }) => p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
  const alive = players.filter((p) => p.isAlive);
  const lovers = new Set(alive.filter(isWolf).map((w) => w.loverId));
  const prey = alive.filter((p) => !isWolf(p));
  const spared = prey.filter((p) => !lovers.has(p.id));
  const pool = (spared.length ? spared : prey).filter((p) => p.id !== taken);
  const claimers = pool.filter((p) => claimerIds.includes(p.id));
  const from = claimers.length && rng() < 0.75 ? claimers : pool;
  return from[Math.floor(rng() * from.length)]?.id ?? null;
}

/**
 * Whether going with a crowd, or calling for one, must leave this seat alone: it claims to be the Seer and this voter
 * holds nothing against it. Between two claimers, the one the voter does not believe is fair. Never read off a role.
 * The scripted ballots (autoGM.ts, smartAI.ts) do not use it: measured there, villagers spared the claimer and Wolves
 * did not, so a ballot on the claimer gave a Wolf away.
 */
export function sparesSeer(claimers: string[], id: string, believed: string | null | undefined, doubted: boolean): boolean {
  return claimers.includes(id) && !doubted && !(new Set(claimers).size > 1 && Boolean(believed) && believed !== id);
}
