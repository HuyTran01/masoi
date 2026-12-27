import type {
  Language,
  Player,
  RoleId,
  NightActions,
  NightResult,
  HunterShotRecord,
  VoteRecord,
  RoleDefinition,
  NightVictimDetail,
  NightLogicStep,
} from '../types/game.ts';
import { ROLES } from './roles.ts';

/**
 * Helper to initialize role-specific state when Doppelganger inherits a dead target's role
 */
function applyDoppelgangerInheritance(
  doppel: Player,
  inheritedRole: RoleId,
  elderSealActive = false
): void {
  doppel.roleId = inheritedRole;
  if (inheritedRole === 'elder') {
    doppel.elderLives = 2;
  } else if (inheritedRole === 'witch') {
    doppel.hasUsedHeal = false;
    doppel.hasUsedPoison = false;
  } else if (inheritedRole === 'hunter') {
    doppel.hasUsedPower = false;
    doppel.hunterMarkId = undefined;
  }
  if (elderSealActive && ROLES[inheritedRole].faction === 'villager') {
    doppel.hasUsedPower = true;
    doppel.hasUsedHeal = true;
    doppel.hasUsedPoison = true;
  }
}

/**
 * Unbiased Fisher-Yates (Knuth) shuffle — returns a new shuffled array without mutating input.
 */
export function fisherYatesShuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

// Ultimate Werewolf-style balance weights: + favors village, - favors wolves.
export const ROLE_BALANCE: Record<RoleId, number> = {
  villager: 1, werewolf: -6, wolf_pup: -8, traitor: -6, seer: 7, bodyguard: 3, witch: 4,
  hunter: 3, cupid: -3, elder: 3, cursed: -3, doppelganger: -2, tanner: -2,
};
export const BALANCE_TOLERANCE = 3;
export const rosterBalance = (roles: readonly RoleId[]) =>
  roles.reduce((sum, r) => sum + ROLE_BALANCE[r], 0);

export const ALL_ROLE_IDS = Object.keys(ROLES) as RoleId[];
export const ALWAYS_ON_ROLES: RoleId[] = ['werewolf', 'villager'];

/** Validates a client-supplied role pool: unknown ids dropped, werewolf+villager forced on; undefined = every role. */
export function sanitizeRolePool(raw: unknown): RoleId[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const set = new Set<RoleId>(ALWAYS_ON_ROLES);
  for (const r of raw) if (typeof r === 'string' && r in ROLES) set.add(r as RoleId);
  return set.size === ALL_ROLE_IDS.length ? undefined : [...set];
}

/**
 * Rule: a roster is rejected if the Cursed, bitten on night 1 (turns into a werewolf, nobody dies),
 * already satisfies the werewolf win condition. Reuses checkWinCondition so faction counting stays in one place.
 */
export function rosterWolvesWinAfterCursedBite(deck: readonly RoleId[]): boolean {
  if (!deck.includes('cursed')) return false;
  const players = deck.map((r, i) => ({
    id: `r${i}`, name: `r${i}`, avatar: '', isAlive: true, roleId: r === 'cursed' ? ('werewolf' as RoleId) : r,
  })) as Player[];
  return checkWinCondition(players).winner === 'werewolves';
}

// Rooms of up to six seats ("small", counted at the start of the match) play with one biting wolf, without Cupid or
// the Hunter in the deal, and without the Witch's poison on the first night: any of these could end them on night 1.
const SMALL_TABLE = 6;

/** Is this role dealt (or allowed as a preference) at this table size? */
/** The Cupid who drew the pair knows it; a Doppelganger who took the role over later never saw it. */
export const drewThePair = (p: Pick<Player, 'roleId' | 'targetPlayerId'> | null | undefined): boolean =>
  p?.roleId === 'cupid' && !p.targetPlayerId;

export const dealtAtSize = (tableSize: number, role: RoleId) => tableSize > SMALL_TABLE || (role !== 'cupid' && role !== 'hunter');

/**
 * May a random deal hold this role at this size (every role allowed)? The thresholds of generateBalancedRoster;
 * canPreferRole drops the Cursed where one bite would end the match. `soloDefault`: Chơi với máy with the full role
 * set also trades a Wolf for the Traitor at 7 seats (soloDeal.ts).
 */
export const inRandomDeal = (tableSize: number, role: RoleId, soloDefault = false) =>
  canPreferRole(tableSize, role) &&
  (tableSize >= 7 || (role !== 'tanner' && role !== 'wolf_pup')) &&
  (tableSize >= 8 || role !== 'traitor' || (soloDefault && tableSize === 7));

/** The special roles the random dealer draws from at this size (before any role pool). */
const specialPool = (n: number): RoleId[] => [
  'bodyguard', 'witch', 'hunter', 'cupid', 'elder', 'cursed', 'doppelganger',
  ...(n >= 7 ? (['tanner'] as const) : []),
  ...(n >= 8 ? (['traitor'] as const) : []),
];

/**
 * Every role generateBalancedRoster can really hand out from this role pool: switching one role off can leave
 * others that no balanced deal can hold. All decks are tried (at most 1024).
 * ponytail: where a balanced deck is missing or too rare for the dealer's 300 tries to find every time, the deal has
 * no fixed answer, so every role in the pool is returned; the picker's "wolf-sided" scale speaks for that case.
 */
export function dealableRoles(n: number, allowedRoles: readonly RoleId[]): Set<RoleId> {
  const ok = (r: RoleId) => dealtAtSize(n, r) && allowedRoles.includes(r);
  const special = specialPool(n).filter(ok);
  const heads = n >= 7 && ok('wolf_pup') ? (['werewolf', 'wolf_pup'] as const) : (['werewolf'] as const);
  const found = new Set<RoleId>();
  let hit = 0; // chance that one try of the dealer draws a balanced deck
  const choose = (m: number, k: number): number => (k ? (choose(m - 1, k - 1) * m) / k : 1);
  for (const head of heads) {
    for (let mask = 0; mask < 1 << special.length; mask++) {
      const deck: RoleId[] = Array(Math.min(bitingWolfCount(n), n)).fill('werewolf');
      deck[0] = head;
      if (deck.length < n && ok('seer')) deck.push('seer');
      const slots = Math.min(n - deck.length, special.length);
      const picks = special.filter((_, i) => mask & (1 << i));
      if (picks.length > slots) continue;
      deck.push(...picks);
      while (deck.length < n) deck.push('villager');
      if (rosterWolvesWinAfterCursedBite(deck) || Math.abs(rosterBalance(deck)) > BALANCE_TOLERANCE) continue;
      deck.forEach((r) => found.add(r));
      // the dealer draws the count of specials first, then which ones
      hit += 1 / (heads.length * (slots + 1) * choose(special.length, picks.length));
    }
  }
  // 5% a try fails all 300 tries about twice in ten million deals
  return hit >= 0.05 ? found : new Set(allowedRoles.filter(ok));
}

/** `tableSize` is the number of seats at the start of the match, not the number still alive. */
export const witchCanPoison = (round: number, tableSize: number) => round > 1 || tableSize > SMALL_TABLE;

// shortcut: wolf count capped so village weights can offset it; revisit for >20 players
const bitingWolfCount = (n: number) => (n <= SMALL_TABLE ? 1 : n < 11 ? 2 : n < 17 ? 3 : 4);

/** May a player pick this role at this table size? Same night-1 check the dealer applies to random decks. */
export function canPreferRole(playerCount: number, role: RoleId): boolean {
  if (!dealtAtSize(playerCount, role)) return false;
  if (role !== 'cursed') return true;
  const wolves = Math.min(bitingWolfCount(playerCount), playerCount - 1);
  const friendliestDeck: RoleId[] = [...Array(wolves).fill('werewolf'), 'cursed', ...Array(Math.max(0, playerCount - wolves - 1)).fill('villager')];
  return !rosterWolvesWinAfterCursedBite(friendliestDeck);
}

/**
 * Random roster whose total balance weight is within BALANCE_TOLERANCE of 0 (best of 300 tries).
 * Biting-wolf count depends only on player count; every other role can appear.
 */
export function generateBalancedRoster(
  playerCount: number,
  customSelection?: RoleId[],
  rng: () => number = Math.random,
  allowedRoles?: readonly RoleId[]
): RoleId[] {
  const ok = (r: RoleId) => dealtAtSize(playerCount, r) && (!allowedRoles || allowedRoles.includes(r));
  if (customSelection && customSelection.length === playerCount) {
    return fisherYatesShuffle(customSelection, rng);
  }

  const n = playerCount;
  const wolves = bitingWolfCount(n);
  const allowedPool = specialPool(n).filter(ok);

  let best: RoleId[] = [];
  let bestAbs = Infinity;
  for (let attempt = 0; attempt < 300 && bestAbs > BALANCE_TOLERANCE; attempt++) {
    const deck: RoleId[] = Array(Math.min(wolves, n)).fill('werewolf');
    if (n >= 7 && ok('wolf_pup') && rng() < 0.5) deck[0] = 'wolf_pup';
    if (deck.length < n && ok('seer')) deck.push('seer');
    const slots = n - deck.length;
    const picks = fisherYatesShuffle(allowedPool, rng);
    const k = Math.floor(rng() * (Math.min(slots, picks.length) + 1));
    deck.push(...picks.slice(0, k));
    while (deck.length < n) deck.push('villager');
    if (rosterWolvesWinAfterCursedBite(deck)) continue; // never hand out a roster that can end on night 1
    const abs = Math.abs(rosterBalance(deck));
    if (abs < bestAbs) {
      best = deck;
      bestAbs = abs;
    }
  }
  if (best.length === 0) {
    // ponytail: every try rejected (practically impossible); k = 0 roster (wolves + seer + villagers) is always valid
    best = Array(Math.min(wolves, n)).fill('werewolf');
    if (best.length < n && ok('seer')) best.push('seer');
    while (best.length < n) best.push('villager');
  }
  return fisherYatesShuffle(best, rng);
}

/**
 * Safely assigns a preferred role to deck[0] (the human player) while preserving
 * the exact wolf-to-villager faction balance of the roster.
 */
function seatPreferredRole(
  deck: RoleId[],
  roleChoice: RoleId | 'random'
): RoleId[] {
  const result = [...deck];
  if (result.length === 0) return result;

  if (roleChoice === 'random') {
    return fisherYatesShuffle(result);
  }

  const existingIdx = result.indexOf(roleChoice);
  if (existingIdx !== -1) {
    const temp = result[0];
    result[0] = result[existingIdx];
    result[existingIdx] = temp;
    return result;
  }

  const isWolfRole = (r: RoleId) => r === 'werewolf' || r === 'wolf_pup';
  if (isWolfRole(roleChoice)) {
    const wolfIdx = result.findIndex(isWolfRole);
    const replaceIdx = wolfIdx !== -1 ? wolfIdx : 0;
    result[replaceIdx] = result[0];
    result[0] = roleChoice;
  } else {
    const villagerIdx = result.indexOf('villager');
    const nonWolfIdx =
      villagerIdx !== -1 ? villagerIdx : result.findIndex((r) => !isWolfRole(r));
    const replaceIdx = nonWolfIdx !== -1 ? nonWolfIdx : 0;
    result[replaceIdx] = result[0];
    result[0] = roleChoice;
  }

  return result;
}

export function assignPreferredRoleToDeck(
  deck: RoleId[],
  roleChoice: RoleId | 'random'
): RoleId[] {
  const choice = roleChoice !== 'random' && !dealtAtSize(deck.length, roleChoice) ? 'random' : roleChoice;
  const result = seatPreferredRole(deck, choice);
  // A forced pick that would let a night-1 bite end the game is ignored.
  return rosterWolvesWinAfterCursedBite(result) ? fisherYatesShuffle([...deck]) : result;
}

/**
 * Returns role definitions sorted by wake order for night calling
 */
export function getNightCallOrder(): RoleDefinition[] {
  return Object.values(ROLES)
    .filter((r) => r.wakeOrder > 0)
    .sort((a, b) => a.wakeOrder - b.wakeOrder);
}

/**
 * Returns ONLY the living wolf-bite targets that would genuinely die without Witch Heal
 * (excludes Bodyguard-shielded target when Guard isn't sealed & didn't repeat last night,
 * excludes Cursed who converts, and excludes Elder with >1 lives remaining).
 */
export function getDyingWolfVictimsForWitch(
  players: Player[],
  actions: Pick<NightActions, 'wolfTargetId' | 'secondWolfTargetId' | 'guardTargetId'>,
  wolfPupTriggered = false
): string[] {
  const livingGuard = players.find((p) => p.roleId === 'bodyguard' && p.isAlive);
  let guardedId: string | null = null;
  if (actions.guardTargetId && livingGuard && !livingGuard.hasUsedPower) {
    const guardedPlayer = players.find((p) => p.id === actions.guardTargetId && p.isAlive);
    if (guardedPlayer && !guardedPlayer.protectedLastNight) {
      guardedId = guardedPlayer.id;
    }
  }

  const wolfTargets: string[] = [];
  if (actions.wolfTargetId) wolfTargets.push(actions.wolfTargetId);
  if (
    wolfPupTriggered &&
    actions.secondWolfTargetId &&
    actions.secondWolfTargetId !== actions.wolfTargetId
  ) {
    wolfTargets.push(actions.secondWolfTargetId);
  }

  const dying: string[] = [];
  for (const wTargetId of wolfTargets) {
    const target = players.find((p) => p.id === wTargetId && p.isAlive);
    if (!target) continue;
    if (guardedId === wTargetId) continue;
    if (target.roleId === 'cursed') continue;
    if (target.roleId === 'elder' && (target.elderLives ?? 2) > 1) continue;
    dying.push(wTargetId);
  }
  return dying;
}

/** Sentences shown to people are written in the caller's language (Vietnamese when it does not say). */
const inLang = (lang: Language = 'vi') => (vi: string, en: string) => (lang === 'en' ? en : vi);

/**
 * Resolves all night actions with traditional werewolf logic + detailed causal explanation for GM
 */
export function resolveNightActions(
  players: Player[],
  actions: NightActions,
  options: { wolfPupTriggered?: boolean; roundNumber?: number; elderSealActive?: boolean; lang?: Language } = {}
): { updatedPlayers: Player[]; result: NightResult & { hunterShots: HunterShotRecord[] } } {
  const tr = inLang(options.lang);
  const previousProtectedIds = new Set(
    players.filter((p) => p.protectedLastNight).map((p) => p.id)
  );

  // Reset protectedLastNight for the new night
  const updated = players.map((p) => ({ ...p, protectedLastNight: false }));
  const killedPlayerIds = new Set<string>();
  const savedPlayerIds = new Set<string>();
  const summary: string[] = [];
  const logicExplanations: NightLogicStep[] = [];
  const victimCausesMap = new Map<string, string[]>();
  const victimLogicMap = new Map<string, string[]>();
  const victimMetaMap = new Map<
    string,
    {
      causeType: NightVictimDetail['causeType'];
      killerId?: string | null;
      killerName?: string | null;
      killerRoleId?: RoleId | null;
      linkedLoverId?: string | null;
      linkedLoverName?: string | null;
    }
  >();

  const addVictimReason = (
    id: string,
    shortCause: string,
    detailedReason: string,
    meta?: {
      causeType: NightVictimDetail['causeType'];
      killerId?: string | null;
      killerName?: string | null;
      killerRoleId?: RoleId | null;
      linkedLoverId?: string | null;
      linkedLoverName?: string | null;
    }
  ) => {
    const prevCauses = victimCausesMap.get(id) || [];
    if (!prevCauses.includes(shortCause)) prevCauses.push(shortCause);
    victimCausesMap.set(id, prevCauses);

    const prevReasons = victimLogicMap.get(id) || [];
    prevReasons.push(detailedReason);
    victimLogicMap.set(id, prevReasons);

    if (meta && !victimMetaMap.has(id)) {
      victimMetaMap.set(id, meta);
    }
  };

  let elderAttacked = false;
  let wolfPupTriggeredNextNight = false;
  const hunterShots: HunterShotRecord[] = [];

  // 1. Doppelganger link (night 1 only)
  if (actions.doppelgangerTargetId && (options.roundNumber ?? 1) === 1) {
    const doppel = updated.find((p) => p.roleId === 'doppelganger' && p.isAlive);
    const target = updated.find((p) => p.id === actions.doppelgangerTargetId);
    if (doppel && target && doppel.id !== target.id) {
      doppel.targetPlayerId = target.id;
      doppel.targetRoleId = target.roleId;
      summary.push(tr(`Nhân Bản đã chọn ${target.name} làm hình mẫu sao chép.`, `The Doppelgänger picked ${target.name} as the model to copy.`));
      logicExplanations.push({
        badge: tr('🪞 Nhân Bản', '🪞 Doppelgänger'),
        title: tr(`${doppel.name} chọn hình mẫu ${target.name}`, `${doppel.name} picks ${target.name} as their model`),
        detail: tr(`Nếu ${target.name} (${ROLES[target.roleId].name.vi}) chết ở bất kỳ vòng nào, ${doppel.name} sẽ lập tức nhận vai đó với bình thuốc, quyền năng mới.`, `If ${target.name} (${ROLES[target.roleId].name.en}) dies in any round, ${doppel.name} immediately takes that role with fresh potions and powers.`),
        category: 'info',
      });
    }
  }

  // 2. Cupid links lovers (night 1 only)
  let loversLinked: [string, string] | null = null;
  if (actions.cupidLovers && actions.cupidLovers.length === 2 && (options.roundNumber ?? 1) === 1) {
    const [p1Id, p2Id] = actions.cupidLovers;
    if (p1Id && p2Id && p1Id !== p2Id) {
      const p1 = updated.find((p) => p.id === p1Id);
      const p2 = updated.find((p) => p.id === p2Id);
      if (p1 && p2) {
        // Only one couple exists: a later pick replaces an earlier one, never adds to it.
        for (const p of updated) if (p.loverId) p.loverId = undefined;
        p1.loverId = p2Id;
        p2.loverId = p1Id;
        loversLinked = [p1Id, p2Id];
        summary.push(tr(`Cupid đã bắn mũi tên tình ái kết nối ${p1.name} và ${p2.name}.`, `Cupid's arrow linked ${p1.name} and ${p2.name}.`));
        logicExplanations.push({
          badge: tr('💘 Cupid Ghép Đôi', '💘 Cupid Pairing'),
          title: tr(`${p1.name} & ${p2.name} trở thành Tình Nhân`, `${p1.name} & ${p2.name} become Lovers`),
          detail: tr(`Hai người đã gắn kết sinh tử (${ROLES[p1.roleId].name.vi} + ${ROLES[p2.roleId].name.vi}). Nếu 1 trong 2 người chết (do Sói cắn, trúng độc, bị bắn hoặc bị treo cổ), người còn lại sẽ lập tức chết theo.`, `Their lives are now tied (${ROLES[p1.roleId].name.en} + ${ROLES[p2.roleId].name.en}). If either one dies (bitten, poisoned, shot or hanged), the other dies with them at once.`),
          category: 'info',
        });
      }
    }
  }

  // 3. Bodyguard protection (cannot guard the same person two nights in a row, and requires living bodyguard with active power)
  const livingGuard = updated.find((p) => p.roleId === 'bodyguard' && p.isAlive);
  let guardedId: string | null = null;
  if (
    actions.guardTargetId &&
    livingGuard && !livingGuard.hasUsedPower &&
    !previousProtectedIds.has(actions.guardTargetId)
  ) {
    const guardedPlayer = updated.find((p) => p.id === actions.guardTargetId && p.isAlive);
    if (guardedPlayer) {
      guardedId = guardedPlayer.id;
      guardedPlayer.protectedLastNight = true;
      logicExplanations.push({
        badge: tr('🛡️ Bảo Vệ', '🛡️ Bodyguard'),
        title: tr(`Bảo Vệ đặt khiên che chở cho ${guardedPlayer.name}`, `The Bodyguard shields ${guardedPlayer.name}`),
        detail: tr(`Nếu Đàn Sói cắn trúng ${guardedPlayer.name} đêm nay, khiên Bảo Vệ sẽ chặn toàn bộ sát thương vết cắn (nhưng không chặn được Bình Độc của Phù Thủy). Đêm sau Bảo Vệ không được bảo vệ lặp lại ${guardedPlayer.name}.`, `If the Werewolves bite ${guardedPlayer.name} tonight, the shield blocks the whole bite (but not the Witch's poison). The Bodyguard cannot protect ${guardedPlayer.name} again tomorrow night.`),
        category: 'info',
      });
    }
  } else if (actions.guardTargetId && previousProtectedIds.has(actions.guardTargetId)) {
    const repeatPlayer = updated.find((p) => p.id === actions.guardTargetId);
    if (repeatPlayer) {
      summary.push(tr(`Bảo Vệ không thể che chở ${repeatPlayer.name} 2 đêm liên tiếp!`, `The Bodyguard cannot protect ${repeatPlayer.name} two nights in a row!`));
      logicExplanations.push({
        badge: tr('⚠️ Luật Bảo Vệ', '⚠️ Bodyguard Rule'),
        title: tr(`Hủy khiên trên ${repeatPlayer.name} (Trùng 2 đêm liên tiếp)`, `Shield on ${repeatPlayer.name} cancelled (two nights in a row)`),
        detail: tr(`${repeatPlayer.name} đã được bảo vệ ở đêm ngay trước đó nên theo luật không thể nhận khiên 2 đêm liên tục.`, `${repeatPlayer.name} was protected the night before, so by the rules cannot be shielded two nights running.`),
        category: 'info',
      });
    }
  }

  // 3.4. Seer inspection runs on pre-resolution roles, so a Cursed bitten tonight still reads as Villager (Traitor appears as Villager; Werewolf and Wolf Pup appear as Werewolf)
  const livingSeer = updated.find((p) => p.roleId === 'seer' && p.isAlive);
  let seerInspection: NightResult['seerInspection'] = null;
  if (actions.seerTargetId && livingSeer && !livingSeer.hasUsedPower) {
    const target = updated.find((p) => p.id === actions.seerTargetId);
    if (target) {
      const isWerewolf = target.roleId === 'werewolf' || target.roleId === 'wolf_pup';
      seerInspection = {
        playerId: target.id,
        roleId: target.roleId,
        isWerewolf,
      };
      summary.push(tr(`Tiên Tri đã soi thấu ${target.name} thuộc ${isWerewolf ? 'Phe Ma Sói' : 'Phe Dân Làng'}.`, `The Seer saw that ${target.name} belongs to the ${isWerewolf ? 'Werewolves' : 'Village'}.`));
      const stealthNote =
        target.roleId === 'traitor'
          ? tr(' (Lưu ý cho Quản Trò: Kẻ Phản Bội tuy theo phe Sói nhưng khi Tiên Tri soi sẽ luôn hiện là Dân Làng 👍).', ' (GM note: the Traitor sides with the wolves but always reads as Villager 👍 to the Seer.)')
          : target.roleId === 'wolf_pup'
          ? tr(' (Lưu ý: Sói Con hiện kết quả là Ma Sói 👎).', ' (Note: the Wolf Pup reads as Werewolf 👎.)')
          : '';
      logicExplanations.push({
        badge: tr('🔮 Tiên Tri Soi', '🔮 Seer Check'),
        title: tr(`Tiên Tri soi ${target.name} → Kết quả báo: ${isWerewolf ? '👎 MA SÓI' : '👍 DÂN LÀNG'}`, `Seer checks ${target.name} → shown: ${isWerewolf ? '👎 WEREWOLF' : '👍 VILLAGER'}`),
        detail: tr(`Vai thật của ${target.name} là ${ROLES[target.roleId].name.vi}.${stealthNote}`, `The true role of ${target.name} is ${ROLES[target.roleId].name.en}.${stealthNote}`),
        category: 'info',
      });
    }
  }

  // 3.5. Hunter Night-Aim mark (wakeOrder 18 — overwrites previous night's mark, or clears on Không ghim)
  const livingHunters = updated.filter(
    (p) => p.roleId === 'hunter' && p.isAlive && !p.hasUsedPower
  );
  for (const hunter of livingHunters) {
    if (options.elderSealActive) {
      hunter.hasUsedPower = true;
      hunter.hunterMarkId = undefined;
      continue;
    }
    const markTarget =
      actions.hunterTargetId && actions.hunterTargetId !== hunter.id
        ? updated.find((p) => p.id === actions.hunterTargetId && p.isAlive)
        : undefined;
    if (markTarget) {
      hunter.hunterMarkId = markTarget.id;
      logicExplanations.push({
        badge: tr('🎯 Ghim Đạn Thợ Săn', '🎯 Hunter Mark'),
        title: tr(`Thợ Săn ${hunter.name} ghim đạn vào ${markTarget.name}`, `Hunter ${hunter.name} marks ${markTarget.name}`),
        detail: tr(`Nếu ${hunter.name} chết trong đêm nay, phát đạn ghim sẽ tự động bắn hạ ${markTarget.name} (xuyên qua cả Khiên Bảo Vệ và Bình Cứu Phù Thủy).`, `If ${hunter.name} dies tonight, the marked shot takes ${markTarget.name} down too (through both the Bodyguard's shield and the Witch's healing potion).`),
        category: 'info',
      });
    } else {
      hunter.hunterMarkId = undefined;
    }
  }

  // 4. Werewolves attack (supports 2 targets if Wolf Pup died previously, and allows self/fellow-wolf bite for mindgames)
  const wolfTargets: string[] = [];
  if (actions.wolfTargetId) wolfTargets.push(actions.wolfTargetId);
  if (
    options.wolfPupTriggered &&
    actions.secondWolfTargetId &&
    actions.secondWolfTargetId !== actions.wolfTargetId
  ) {
    wolfTargets.push(actions.secondWolfTargetId);
  }

  const victimsOfWolves: string[] = [];

  for (const wTargetId of wolfTargets) {
    const target = updated.find((p) => p.id === wTargetId && p.isAlive);
    if (!target) continue;

    if (guardedId === wTargetId) {
      savedPlayerIds.add(wTargetId);
      summary.push(tr(`Khiên của Bảo Vệ đã cứu ${target.name} thoát khỏi hàm răng Ma Sói!`, `The Bodyguard's shield saved ${target.name} from the wolves' jaws!`));
      logicExplanations.push({
        badge: tr('🛡️ Cứu Sống (Bảo Vệ)', '🛡️ Saved (Bodyguard)'),
        title: tr(`${target.name} bị Ma Sói cắn nhưng KHÔNG CHẾT`, `${target.name} is bitten but does NOT die`),
        detail: tr(`Đàn Ma Sói chọn cắn ${target.name}, nhưng trùng khớp với mục tiêu được Bảo Vệ che chở đêm qua → Vết cắn bị chặn đứng hoàn toàn.`, `The pack bit ${target.name}, who was under the Bodyguard's shield last night → the bite is blocked completely.`),
        category: 'saved',
      });
    } else if (target.roleId === 'cursed') {
      target.roleId = 'werewolf';
      savedPlayerIds.add(wTargetId);
      summary.push(tr(`${target.name} (Bán Sói) bị cắn nhưng không chết mà thức tỉnh thành Ma Sói!`, `${target.name} (Cursed) was bitten, did not die and wakes as a Werewolf!`));
      logicExplanations.push({
        badge: tr('🌓 Hóa Sói (Bán Sói)', '🌓 Turns Wolf (Cursed)'),
        title: tr(`${target.name} bị Sói cắn → Biến hình thành Ma Sói (Không chết)`, `${target.name} is bitten → becomes a Werewolf (does not die)`),
        detail: tr(`${target.name} giữ vai Bán Sói (Kẻ Bị Nguyền). Khi bị Ma Sói cắn và không có Bảo Vệ đỡ, nội tại Bán Sói kích hoạt: người này KHÔNG CHẾT mà âm thầm gia nhập phe Ma Sói từ đêm sau (Quản trò nhớ gọi dậy cùng đàn Sói).`, `${target.name} is the Cursed. Bitten without a shield, the curse takes hold: they do NOT die and quietly join the Werewolves from next night (wake them with the pack).`),
        category: 'special',
      });
    } else if (target.roleId === 'elder' && (target.elderLives ?? 2) > 1) {
      target.elderLives = (target.elderLives ?? 2) - 1;
      elderAttacked = true;
      savedPlayerIds.add(wTargetId);
      summary.push(tr(`Già Làng ${target.name} kiên cường chống đỡ phát cắn đầu tiên của bầy sói!`, `Elder ${target.name} holds out against the pack's first bite!`));
      logicExplanations.push({
        badge: tr('👑 Nội Tại Già Làng', '👑 Elder Power'),
        title: tr(`Già Làng ${target.name} chịu vết cắn đầu tiên → Còn 1 mạng (Không chết)`, `Elder ${target.name} takes the first bite → 1 life left (does not die)`),
        detail: tr(`${target.name} là Già Làng (bắt đầu với 2 mạng trước Ma Sói). Bị Sói cắn đêm qua và không có Bảo Vệ đỡ nên mất 1 mạng nội tại, hiện còn 1 mạng và vẫn sống sót khi trời sáng.`, `${target.name} is the Elder (2 lives against the wolves). Bitten last night without a shield, they lose one life and are still alive in the morning.`),
        category: 'saved',
      });
    } else {
      victimsOfWolves.push(wTargetId);
    }
  }

  // 5. Witch Heal potion (1 use per game)
  const witchPlayer = updated.find((p) => p.roleId === 'witch' && p.isAlive);
  if (
    actions.witchHealTargetId &&
    victimsOfWolves.includes(actions.witchHealTargetId) &&
    witchPlayer && !witchPlayer.hasUsedHeal && !witchPlayer.hasUsedPower
  ) {
    const savedPlayer = updated.find((p) => p.id === actions.witchHealTargetId);
    if (savedPlayer) {
      savedPlayerIds.add(actions.witchHealTargetId);
      const idx = victimsOfWolves.indexOf(actions.witchHealTargetId);
      if (idx !== -1) victimsOfWolves.splice(idx, 1);
      witchPlayer.hasUsedHeal = true;
      summary.push(tr(`Phù Thủy đã trao bình thuốc Cứu Sống cho ${savedPlayer.name}!`, `The Witch used the healing potion on ${savedPlayer.name}!`));
      logicExplanations.push({
        badge: tr('💚 Cứu Sống (Phù Thủy)', '💚 Saved (Witch)'),
        title: tr(`${savedPlayer.name} bị Ma Sói cắn nhưng được Phù Thủy cứu sống`, `${savedPlayer.name} is bitten but saved by the Witch`),
        detail: tr(`${savedPlayer.name} bị Đàn Sói cắn trúng (không có Bảo Vệ đỡ), nhưng Phù Thủy đã quyết định tung Bình Cứu Sống (1 lần/ván) → ${savedPlayer.name} sống sót an toàn.`, `${savedPlayer.name} was bitten (no shield), but the Witch used the healing potion (once per match) → ${savedPlayer.name} survives.`),
        category: 'saved',
      });
    }
  }

  // from the table as the night began: the Cursed it just turned has bitten nobody
  const alphaWolf =
    players.find((p) => p.isAlive && p.roleId === 'werewolf') ||
    players.find((p) => p.isAlive && p.roleId === 'wolf_pup') ||
    null;

  for (const vId of victimsOfWolves) {
    killedPlayerIds.add(vId);
    const victimObj = updated.find((p) => p.id === vId);
    if (victimObj) {
      const wasElderSecondBite = victimObj.roleId === 'elder';
      const detailText = wasElderSecondBite
        ? tr(`Già Làng ${victimObj.name} đã mất mạng đầu tiên từ trước, đêm qua tiếp tục bị Đàn Ma Sói cắn lần thứ 2 mà không có Bảo Vệ che chở hay Bình Cứu của Phù Thủy → Tử vong.`, `Elder ${victimObj.name} had already lost one life and was bitten a second time last night, with no shield and no healing potion → dies.`)
        : tr(`${victimObj.name} (${ROLES[victimObj.roleId].name.vi}) bị Đàn Ma Sói chọn cắn đêm qua. Không được Bảo Vệ che chở và Phù Thủy không dùng Bình Cứu → Tử vong vì vết cắn Ma Sói.`, `${victimObj.name} (${ROLES[victimObj.roleId].name.en}) was chosen by the pack last night. No shield and no healing potion → dies of the wolf bite.`);
      const attacker =
        players.find((p) => p.isAlive && (p.roleId === 'werewolf' || p.roleId === 'wolf_pup') && p.id !== vId) ||
        alphaWolf;
      addVictimReason(vId, tr('🐺 Bị Ma Sói cắn', '🐺 Bitten by Werewolves'), detailText, {
        causeType: 'werewolf',
        killerId: attacker?.id ?? null,
        killerName: attacker?.name ?? null,
        killerRoleId: attacker?.roleId ?? 'werewolf',
      });
      logicExplanations.push({
        badge: tr('🐺 Ma Sói Cắn Chết', '🐺 Wolf Kill'),
        title: tr(`${victimObj.name} tử vong do bị Ma Sói cắn`, `${victimObj.name} is killed by the Werewolves`),
        detail: detailText,
        category: 'death',
      });
    }
  }

  // 6. Witch Poison potion (1 use per game; bypasses Bodyguard shield and Elder 2-lives)
  if (
    actions.witchPoisonTargetId &&
    witchCanPoison(options.roundNumber ?? 1, players.length) &&
    witchPlayer && !witchPlayer.hasUsedPoison && !witchPlayer.hasUsedPower
  ) {
    const poisoned = updated.find((p) => p.id === actions.witchPoisonTargetId && p.isAlive);
    if (poisoned) {
      killedPlayerIds.add(actions.witchPoisonTargetId);
      witchPlayer.hasUsedPoison = true;
      summary.push(tr(`Bình độc kịch độc của Phù Thủy đã hạ gục ${poisoned.name}.`, `The Witch's deadly poison took ${poisoned.name}.`));
      const wasAlsoGuarded = guardedId === poisoned.id;
      const poisonDetail = wasAlsoGuarded
        ? tr(`${poisoned.name} (${ROLES[poisoned.roleId].name.vi}) bị Phù Thủy quăng Bình Độc. Dù người này có Khiên Bảo Vệ đêm qua, độc dược của Phù Thủy xuyên qua mọi lớp bảo vệ → Tử vong.`, `${poisoned.name} (${ROLES[poisoned.roleId].name.en}) was hit by the Witch's poison. The Bodyguard's shield does not stop poison → dies.`)
        : tr(`${poisoned.name} (${ROLES[poisoned.roleId].name.vi}) bị Phù Thủy chỉ định ném Bình Độc (độc xuyên mọi bảo vệ) → Tử vong ngay trong đêm.`, `${poisoned.name} (${ROLES[poisoned.roleId].name.en}) was hit by the Witch's poison (it beats every protection) → dies this night.`);
      addVictimReason(poisoned.id, tr('🧪 Trúng Bình Độc Phù Thủy', '🧪 Poisoned by the Witch'), poisonDetail, {
        causeType: 'witch_poison',
        killerId: witchPlayer?.id ?? null,
        killerName: witchPlayer?.name ?? null,
        killerRoleId: 'witch',
      });
      logicExplanations.push({
        badge: tr('🧪 Phù Thủy Đầu Độc', '🧪 Witch Poison'),
        title: tr(`${poisoned.name} tử vong do trúng Bình Độc của Phù Thủy`, `${poisoned.name} dies of the Witch's poison`),
        detail: poisonDetail,
        category: 'death',
      });
    }
  }

  // 8. Apply deaths and process cascade effects (Wolf Pup frenzy, Doppelganger, Lovers, Hunter)
  const toProcess = Array.from(killedPlayerIds);
  const fallen: Player[] = [];
  while (toProcess.length > 0) {
    const victimId = toProcess.shift()!;
    const victim = updated.find((p) => p.id === victimId);
    if (victim && victim.isAlive) {
      victim.isAlive = false;
      fallen.push(victim);

      if (victim.roleId === 'wolf_pup') {
        wolfPupTriggeredNextNight = true;
        summary.push(tr(`Sói Con (${victim.name}) đã tử mạng! Đêm tới bầy Sói sẽ cuồng nộ cắn 2 người!`, `The Wolf Pup (${victim.name}) has died! Next night the enraged pack bites 2 people!`));
        logicExplanations.push({
          badge: tr('🔥 Di Chúc Sói Con', '🔥 Wolf Pup Legacy'),
          title: tr(`Sói Con ${victim.name} chết → Đêm tới Đàn Sói được cắn 2 người!`, `Wolf Pup ${victim.name} dies → the pack bites 2 next night!`),
          detail: tr(`Vì ${victim.name} giữ vai Sói Con và đã thiệt mạng, nội tại Cuồng Nộ được kích hoạt: vào Đêm kế tiếp, Quản Trò cho Đàn Sói chọn cắn tới 2 nạn nhân.`, `${victim.name} was the Wolf Pup, so the pack is enraged: next night the Game Master lets them choose up to 2 victims.`),
          category: 'special',
        });
      }

      if (victim.roleId === 'hunter' && !victim.hasUsedPower) {
        victim.hasUsedPower = true;
        if (victim.hunterMarkId) {
          const mark = updated.find((p) => p.id === victim.hunterMarkId);
          if (mark && mark.isAlive && !killedPlayerIds.has(mark.id)) {
            killedPlayerIds.add(mark.id);
            toProcess.push(mark.id);
            hunterShots.push({ hunterId: victim.id, targetId: mark.id });
            summary.push(tr(`Thợ Săn ${victim.name} tử trận đã kéo theo ${mark.name} bằng phát đạn đã ghim!`, `Hunter ${victim.name} died and took ${mark.name} with the marked shot!`));
            const shotDetail = tr(`${mark.name} (${ROLES[mark.roleId].name.vi}) bị Thợ Săn ${victim.name} ghim đạn ban đêm bắn hạ theo cùng (xuyên qua cả Khiên Bảo Vệ và Bình Cứu Phù Thủy) → Tử vong.`, `${mark.name} (${ROLES[mark.roleId].name.en}) was shot by the mark Hunter ${victim.name} set at night (through both the shield and the healing potion) → dies.`);
            addVictimReason(mark.id, tr('🎯 Trúng đạn Thợ Săn', '🎯 Shot by the Hunter'), shotDetail, {
              causeType: 'hunter_shot',
              killerId: victim.id,
              killerName: victim.name,
              killerRoleId: 'hunter',
            });
            logicExplanations.push({
              badge: tr('🎯 Phát Đạn Thợ Săn', '🎯 Hunter Shot'),
              title: tr(`Thợ Săn ${victim.name} chết → ${mark.name} trúng đạn ghim theo cùng`, `Hunter ${victim.name} dies → ${mark.name} is hit by the marked shot`),
              detail: shotDetail,
              category: 'death',
            });
          }
        }
      }

      // Check Lover suicide chain
      if (victim.loverId) {
        const lover = updated.find((p) => p.id === victim.loverId);
        if (lover && lover.isAlive && !killedPlayerIds.has(lover.id)) {
          killedPlayerIds.add(lover.id);
          toProcess.push(lover.id);
          summary.push(tr(`💔 Tình nhân ${lover.name} không chịu nổi nỗi đau mất ${victim.name} nên đã quyên sinh!`, `💔 ${lover.name} could not bear losing ${victim.name} and died of a broken heart!`));
          const loverReason = tr(`${lover.name} (${ROLES[lover.roleId].name.vi}) không bị Sói cắn hay trúng độc trực tiếp, nhưng vì được Cupid ghép đôi Tình Nhân với ${victim.name} (đã tử vong đêm qua) nên chết theo.`, `${lover.name} (${ROLES[lover.roleId].name.en}) was not bitten or poisoned, but Cupid paired them with ${victim.name} (who died last night), so they die too.`);
          addVictimReason(lover.id, tr(`💔 Quyên sinh theo Tình Nhân (${victim.name})`, `💔 Died with their Lover (${victim.name})`), loverReason, {
            causeType: 'cupid_lover',
            killerId: victim.id,
            killerName: victim.name,
            killerRoleId: 'cupid',
            linkedLoverId: victim.id,
            linkedLoverName: victim.name,
          });
          logicExplanations.push({
            badge: tr('💔 Tình Nhân Quyên Sinh', '💔 Lover Follows'),
            title: tr(`${lover.name} chết dây chuyền theo Tình Nhân ${victim.name}`, `${lover.name} dies after their Lover ${victim.name}`),
            detail: loverReason,
            category: 'death',
          });
        }
      }
    }
  }

  // A Doppelganger takes a role only once the whole chain of deaths is over: one dragged down with its model (its
  // Lover, or a later shot) is dead and inherits nothing.
  for (const victim of fallen) {
    const doppel = updated.find(
      (p) =>
        p.roleId === 'doppelganger' &&
        p.isAlive &&
        (p.targetPlayerId === victim.id || (!p.targetPlayerId && p.targetRoleId === victim.roleId))
    );
    if (doppel && victim.roleId !== 'doppelganger') {
      applyDoppelgangerInheritance(doppel, victim.roleId, Boolean(options.elderSealActive));
      summary.push(tr(`Nhân Bản ${doppel.name} đã kế thừa hoàn toàn thân phận ${ROLES[victim.roleId].name.vi}!`, `Doppelgänger ${doppel.name} has fully taken over the ${ROLES[victim.roleId].name.en} identity!`));
      logicExplanations.push({
        badge: tr('🪞 Kế Thừa Nhân Bản', '🪞 Doppelgänger Inherits'),
        title: tr(`Nhân Bản ${doppel.name} hóa thành ${ROLES[victim.roleId].name.vi}`, `Doppelgänger ${doppel.name} becomes the ${ROLES[victim.roleId].name.en}`),
        detail: tr(`Do hình mẫu ${victim.name} đã chết đêm qua, ${doppel.name} chính thức nhận vai ${ROLES[victim.roleId].name.vi} (với đầy đủ bình thuốc/quyền năng mới) từ vòng này.`, `Their model ${victim.name} died last night, so ${doppel.name} takes the ${ROLES[victim.roleId].name.en} role (with fresh potions and powers) from this round.`),
        category: 'special',
      });
    }
  }

  // If nobody died and no special save/attack happened, add a clear explanation for GM
  if (killedPlayerIds.size === 0 && savedPlayerIds.size === 0) {
    logicExplanations.push({
      badge: tr('🌙 Đêm Bình Yên', '🌙 Quiet Night'),
      title: tr('Không có nạn nhân nào thiệt mạng trong đêm qua', 'Nobody died last night'),
      detail: tr('Đàn Ma Sói chưa chọn mục tiêu hoặc không có đòn tấn công chí mạng nào xảy ra trong đêm.', 'The Werewolves chose no target, or no deadly attack happened during the night.'),
      category: 'saved',
    });
  }

  const killedDetails: NightVictimDetail[] = Array.from(killedPlayerIds)
    .map((id) => {
      const p = updated.find((item) => item.id === id);
      if (!p) return null;
      const causes = victimCausesMap.get(id) || [tr('🐺 Tử vong trong đêm', '🐺 Died in the night')];
      const reasons = victimLogicMap.get(id) || [tr('Thiệt mạng trong đêm qua.', 'Died last night.')];
      const meta = victimMetaMap.get(id);
      return {
        playerId: p.id,
        name: p.name,
        roleId: p.roleId,
        causes,
        logicExplanation: reasons.join(' + '),
        causeType: meta?.causeType ?? 'unknown',
        killerId: meta?.killerId ?? null,
        killerName: meta?.killerName ?? null,
        killerRoleId: meta?.killerRoleId ?? null,
        linkedLoverId: meta?.linkedLoverId ?? null,
        linkedLoverName: meta?.linkedLoverName ?? null,
      };
    })
    .filter(Boolean) as NightVictimDetail[];

  return {
    updatedPlayers: updated,
    result: {
      killedPlayerIds: Array.from(killedPlayerIds),
      savedPlayerIds: Array.from(savedPlayerIds),
      seerInspection,
      loversLinked,
      wolfPupTriggeredNextNight,
      elderAttacked,
      hunterShots,
      summary,
      killedDetails,
      logicExplanations,
    },
  };
}

/**
 * Applies Day Lynch execution with full cascade logic (Lovers, Wolf Pup, Doppelganger, Hunter Night-Aim mark, Elder Penalty)
 */
export function applyDayLynch(
  players: Player[],
  lynchedId: string,
  options: { elderSealActive?: boolean; lang?: Language } = {}
): {
  updatedPlayers: Player[];
  wolfPupTriggeredNextNight: boolean;
  hunterShots: HunterShotRecord[];
  elderLynchedPenalty: boolean;
  cascadeMessages: string[];
} {
  const tr = inLang(options.lang);
  const updated = players.map((p) => ({ ...p }));
  const cascadeMessages: string[] = [];
  let wolfPupTriggeredNextNight = false;
  const hunterShots: HunterShotRecord[] = [];
  let elderLynchedPenalty = false;

  const toKill = [lynchedId];
  const processed = new Set<string>();

  const fallen: Player[] = [];
  while (toKill.length > 0) {
    const id = toKill.shift()!;
    if (processed.has(id)) continue;
    processed.add(id);

    const victim = updated.find((p) => p.id === id);
    if (!victim || !victim.isAlive) continue;

    victim.isAlive = false;
    fallen.push(victim);
    if (id === lynchedId) victim.lynched = true;

    // If the village directly lynched the Elder, all Villager special powers are sealed!
    if (id === lynchedId && victim.roleId === 'elder') {
      elderLynchedPenalty = true;
      for (const p of updated) {
        if (ROLES[p.roleId].faction === 'villager') {
          p.hasUsedPower = true;
          p.hasUsedHeal = true;
          p.hasUsedPoison = true;
          if (p.roleId === 'hunter') p.hunterMarkId = undefined;
        }
      }
      cascadeMessages.push(
        tr(`⚠️ Già Làng ${victim.name} bị dân làng treo cổ oan! Toàn bộ quyền năng của Phe Dân Làng bị phong ấn!`, `⚠️ The village wrongly hanged Elder ${victim.name}! Every power of the Village is sealed!`)
      );
    }

    if (victim.roleId === 'wolf_pup') {
      wolfPupTriggeredNextNight = true;
      cascadeMessages.push(tr(`Sói Con ${victim.name} bị treo cổ! Đêm tới đàn Sói được cắn 2 mục tiêu!`, `Wolf Pup ${victim.name} was hanged! Next night the pack bites 2 targets!`));
    }

    if (victim.roleId === 'hunter') {
      // Hunter's gun only triggers on night death; daytime execution/cascade clears the mark without firing.
      victim.hunterMarkId = undefined;
    }

    if (victim.loverId) {
      const lover = updated.find((p) => p.id === victim.loverId);
      if (lover && lover.isAlive && !processed.has(lover.id)) {
        toKill.push(lover.id);
        cascadeMessages.push(tr(`💔 Tình nhân ${lover.name} đã tự vẫn theo ${victim.name} tại pháp trường!`, `💔 ${lover.name} followed ${victim.name} to the grave at the gallows!`));
      }
    }
  }

  // As by night: only a Doppelganger still standing when the hanging is over takes the role.
  for (const victim of fallen) {
    const doppel = updated.find(
      (p) =>
        p.roleId === 'doppelganger' &&
        p.isAlive &&
        (p.targetPlayerId === victim.id || (!p.targetPlayerId && p.targetRoleId === victim.roleId))
    );
    if (doppel && victim.roleId !== 'doppelganger') {
      applyDoppelgangerInheritance(
        doppel,
        victim.roleId,
        Boolean(options.elderSealActive || elderLynchedPenalty)
      );
      cascadeMessages.push(tr(`Nhân Bản ${doppel.name} đã thức tỉnh thành ${ROLES[victim.roleId].name.vi}!`, `Doppelgänger ${doppel.name} has awakened as the ${ROLES[victim.roleId].name.en}!`));
    }
  }

  return {
    updatedPlayers: updated,
    wolfPupTriggeredNextNight,
    hunterShots,
    elderLynchedPenalty,
    cascadeMessages,
  };
}

/**
 * Enforce single-vote invariant for daytime voting:
 * Each voter may hold at most ONE active vote at any time.
 * Passing targetId = null clears the voter's vote.
 */
export function castSingleDayVote(
  votes: VoteRecord[],
  voterId: string,
  targetId: string | null,
  auto = false
): VoteRecord[] {
  const withoutVoter = votes.filter((v) => v.voterId !== voterId);
  if (!targetId) {
    return withoutVoter;
  }
  return [...withoutVoter, { voterId, targetId, ...(auto && { auto: true as const }) }];
}

export interface VoteTallyVoter {
  id: string;
  name: string;
  avatar: string;
  seatNumber: number;
}

export interface VoteTallyEntry {
  playerId: string;
  name: string;
  avatar: string;
  seatNumber: number;
  votes: number;
  voters: VoteTallyVoter[];
}

/**
 * Deduplicate votes by voterId (last vote wins) and aggregate both vote count
 * and the exact list of voters who voted for each target.
 */
export function buildVoteTallyEntries(
  players: Player[],
  votes: VoteRecord[]
): VoteTallyEntry[] {
  const latestVoteByVoter = new Map<string, string>();
  for (const v of votes) {
    if (!v.voterId || !v.targetId) continue;
    latestVoteByVoter.set(v.voterId, v.targetId);
  }

  const votersByTarget = new Map<string, VoteTallyVoter[]>();
  for (const [voterId, targetId] of latestVoteByVoter.entries()) {
    const voterIdx = players.findIndex((p) => p.id === voterId);
    const voter = voterIdx >= 0 ? players[voterIdx] : null;
    const voterInfo: VoteTallyVoter = {
      id: voterId,
      name: voter?.name || voterId,
      avatar: voter?.avatar || '👤',
      seatNumber: voterIdx >= 0 ? voterIdx + 1 : 0,
    };
    const list = votersByTarget.get(targetId) || [];
    list.push(voterInfo);
    votersByTarget.set(targetId, list);
  }

  const entries: VoteTallyEntry[] = [];
  for (const [targetId, voters] of votersByTarget.entries()) {
    const targetIdx = players.findIndex((p) => p.id === targetId);
    const target = targetIdx >= 0 ? players[targetIdx] : null;
    voters.sort((a, b) => a.seatNumber - b.seatNumber);
    entries.push({
      playerId: targetId,
      name: target?.name || targetId,
      avatar: target?.avatar || '👤',
      seatNumber: targetIdx >= 0 ? targetIdx + 1 : 0,
      votes: voters.length,
      voters,
    });
  }

  return entries.sort((a, b) => b.votes - a.votes || a.seatNumber - b.seatNumber);
}

/**
 * Tally day votes transparently (deduplicated per voter so no player can vote twice)
 */
export function tallyVotes(votes: VoteRecord[]): {
  targetId: string | null;
  isTie: boolean;
  counts: Record<string, number>;
} {
  const latestVoteByVoter = new Map<string, string>();
  for (const v of votes) {
    if (!v.voterId || !v.targetId) continue;
    latestVoteByVoter.set(v.voterId, v.targetId);
  }

  const counts: Record<string, number> = {};
  for (const targetId of latestVoteByVoter.values()) {
    counts[targetId] = (counts[targetId] || 0) + 1;
  }

  let maxVotes = 0;
  let candidates: string[] = [];

  for (const [id, count] of Object.entries(counts)) {
    if (count > maxVotes) {
      maxVotes = count;
      candidates = [id];
    } else if (count === maxVotes) {
      candidates.push(id);
    }
  }

  if (maxVotes === 0 || candidates.length === 0) {
    return { targetId: null, isTie: false, counts };
  }

  if (candidates.length > 1) {
    return { targetId: null, isTie: true, counts };
  }

  return { targetId: candidates[0], isTie: false, counts };
}

/**
 * Separates living player counts into 3 explicit factions for Practice Mode HUD (BUG-10):
 * - wolves: living biting Werewolves (werewolf, wolf_pup)
 * - villagers: living Villager-faction players
 * - thirdParty: living Neutral / Third-Party / Traitor players (tanner, doppelganger, traitor)
 */
export function computeFactionAliveCounts(players: Player[]): {
  wolves: number;
  villagers: number;
  thirdParty: number;
  hasThirdPartyInMatch: boolean;
} {
  let wolves = 0;
  let villagers = 0;
  let thirdParty = 0;
  let hasThirdPartyInMatch = false;

  for (const p of players) {
    const isBitingWolf = p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
    const isThirdParty = ROLES[p.roleId].faction === 'neutral' || p.roleId === 'traitor';
    if (isThirdParty) {
      hasThirdPartyInMatch = true;
    }
    if (!p.isAlive) continue;
    if (isBitingWolf) {
      wolves++;
    } else if (isThirdParty) {
      thirdParty++;
    } else {
      villagers++;
    }
  }

  return { wolves, villagers, thirdParty, hasThirdPartyInMatch };
}

/** This many days-and-nights in a row without a death end the match in a draw. */
export const QUIET_DRAW_ROUNDS = 3;

/**
 * Check win conditions for all factions
 * Note: Traitor ('traitor') is allied with Werewolves but cannot bite at night;
 * if all actual Werewolves ('werewolf' | 'wolf_pup') die, Villagers win!
 * BUG-08: Never declare game over while a Hunter revenge shot or death cascade is still pending.
 */
export function checkWinCondition(
  players: Player[],
  lastLynchedPlayerId?: string,
  /** `quietRounds`: days-and-nights in a row with nobody seen to die. Only the dusk of a match run by the game passes it. */
  options?: { hasPendingDeathCascade?: boolean; lang?: Language; quietRounds?: number }
): {
  isOver: boolean;
  winner: 'villagers' | 'werewolves' | 'lovers' | 'tanner' | 'draw' | null;
  reason: string;
} {
  const tr = inLang(options?.lang);
  if (options?.hasPendingDeathCascade) {
    return {
      isOver: false,
      winner: null,
      reason: '',
    };
  }

  if (lastLynchedPlayerId) {
    const lynched = players.find((p) => p.id === lastLynchedPlayerId);
    if (lynched && lynched.roleId === 'tanner') {
      return {
        isOver: true,
        winner: 'tanner',
        reason: tr(`Kẻ Chán Đời (${lynched.name}) đã lừa cả làng treo cổ mình thành công và giành chiến thắng tuyệt đối!`, `The Tanner (${lynched.name}) fooled the whole village into hanging them and wins alone!`),
      };
    }
  }

  const alivePlayers = players.filter((p) => p.isAlive);

  if (alivePlayers.length === 0) {
    return {
      isOver: true,
      winner: 'draw',
      reason: tr('Không còn ai sống sót trong ngôi làng. Trận đấu khép lại với kết quả Hòa!', 'Nobody survived. The match ends in a draw!'),
    };
  }

  // Lovers win if they are the final 2 survivors and belong to different factions (or neutral)
  if (alivePlayers.length === 2 && alivePlayers[0].loverId === alivePlayers[1].id) {
    const r1 = ROLES[alivePlayers[0].roleId];
    const r2 = ROLES[alivePlayers[1].roleId];
    if (r1.faction !== r2.faction) {
      return {
        isOver: true,
        winner: 'lovers',
        reason: tr(`Cặp đôi Tình Nhân khác phe (${alivePlayers[0].name} & ${alivePlayers[1].name}) đã vượt qua định kiến và chiến thắng!`, `The cross-faction Lovers (${alivePlayers[0].name} & ${alivePlayers[1].name}) beat the odds and win!`),
      };
    }
  }

  // Real biting Werewolves ('werewolf' or 'wolf_pup')
  const bitingWolves = alivePlayers.filter(
    (p) => p.roleId === 'werewolf' || p.roleId === 'wolf_pup'
  );
  const nonBitingPlayers = alivePlayers.filter(
    (p) => p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup'
  );

  // If all actual Werewolves are eliminated, Villagers win (even if Traitor is still alive)
  if (bitingWolves.length === 0) {
    return {
      isOver: true,
      winner: 'villagers',
      reason: tr('Toàn bộ Ma Sói đã bị tiêu diệt! Bình minh thực sự đã trở lại với Phe Dân Làng!', 'Every Werewolf is gone! A true dawn returns to the Village!'),
    };
  }

  // If biting Werewolves reach numerical parity with non-biting players, Werewolves win —
  // unless a living cross-faction Lover pair still has an outsider to eliminate (e.g., Wolf A + Villager B Lovers vs Wolf C)
  if (bitingWolves.length >= nonBitingPlayers.length) {
    const hasCrossFactionLoversWithOutsider =
      alivePlayers.length > 2 &&
      alivePlayers.some((p) => {
        if (!p.loverId) return false;
        const partner = alivePlayers.find((o) => o.id === p.loverId);
        const isBiting = (r: RoleId) => r === 'werewolf' || r === 'wolf_pup';
        return Boolean(
          partner &&
            ROLES[p.roleId].faction !== ROLES[partner.roleId].faction &&
            (isBiting(p.roleId) || isBiting(partner.roleId))
        );
      });

    if (!hasCrossFactionLoversWithOutsider) {
      return {
        isOver: true,
        winner: 'werewolves',
        reason: tr(`Bầy Ma Sói đã làm chủ hoàn toàn ngôi làng (${bitingWolves.length} Sói, ${nonBitingPlayers.length} người khác). Phe Ma Sói thắng!`, `The Werewolves now control the village (${bitingWolves.length} ${bitingWolves.length === 1 ? 'wolf' : 'wolves'}, ${nonBitingPlayers.length} ${nonBitingPlayers.length === 1 ? 'other' : 'others'}). The Werewolves win!`),
      };
    }
  }

  // Looked at last: every other win comes first.
  if ((options?.quietRounds ?? 0) >= QUIET_DRAW_ROUNDS) {
    return {
      isOver: true,
      winner: 'draw',
      reason: tr('Hòa: ba ngày đêm liền không ai chết', 'Draw: three days and nights in a row without a death'),
    };
  }

  return {
    isOver: false,
    winner: null,
    reason: '',
  };
}

/** Whether a player (alive or dead) won under the match's final winner. */
export function didPlayerWin(
  player: Pick<Player, 'roleId' | 'isAlive' | 'loverId' | 'lynched'>,
  winner: string | null | undefined
): boolean {
  if (!winner || winner === 'draw') return false;
  // Only the hanged Tanner: a second one (the Doppelganger's inheritance) takes no share.
  if (winner === 'tanner') return player.roleId === 'tanner' && Boolean(player.lynched);
  if (winner === 'lovers') return Boolean(player.isAlive && player.loverId);
  if (winner === 'villagers') return ROLES[player.roleId].faction === 'villager';
  if (winner === 'werewolves') return ROLES[player.roleId].faction === 'werewolf';
  return false;
}

/** Personal win/loss pill label for GameOverModal (VI/EN), including Traitor winning with Werewolves. */
export function getPersonalGameOverResult(
  player: Pick<Player, 'roleId' | 'isAlive' | 'loverId' | 'lynched'>,
  winner: string | null | undefined,
  lang: Language,
  wonOverride?: boolean
): { won: boolean; isDraw: boolean; label: string } {
  if (winner === 'draw') {
    return {
      won: false,
      isDraw: true,
      label: lang === 'vi' ? '🤝 Hòa' : '🤝 Draw',
    };
  }
  const won = wonOverride ?? didPlayerWin(player, winner);
  if (won) {
    if (player.roleId === 'traitor' && winner === 'werewolves') {
      return {
        won: true,
        isDraw: false,
        label: lang === 'vi' ? '🏆 Bạn thắng cùng phe Sói!' : '🏆 You won with the Werewolves!',
      };
    }
    return {
      won: true,
      isDraw: false,
      label: lang === 'vi' ? '🏆 Bạn thắng!' : '🏆 You won!',
    };
  }
  return {
    won: false,
    isDraw: false,
    label: lang === 'vi' ? '💀 Bạn thua' : '💀 You lost',
  };
}
