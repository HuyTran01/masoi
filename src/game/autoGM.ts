import { escapeRe } from './escapeRe.ts';
import { aboutOnly, parseClaim } from './claims.ts';
import { presentChat } from './oldFriends.ts';
import { NAME_LINES, NARRATION, survivorsLine } from './narration';
import {
  HunterShotRecord,
  Language,
  NightActions,
  NightDeathCinematicState,
  NightResult,
  NightSkillCutsceneEvent,
  Phase,
  Player,
  RoleId,
  VoteRecord,
} from '../types/game';
import { ROLES } from './roles';
import { UI_TEXT } from '../utils/i18n';
import {
  buildVoteTallyEntries,
  getDyingWolfVictimsForWitch,
  VoteTallyVoter,
  checkWinCondition,
  QUIET_DRAW_ROUNDS,
} from './rules';
import { CAMPFIRE_ABSTAIN_ID, doubleVoterId, tallyVotesWithMayor, voteSummary } from './agrouMechanics';
import { believedClaim, FOLLOW_CLAIM, FOLLOW_WAGON, pickPackPrey, type SeerClaim } from './seerTrust';
import {
  AIMatchBrain,
  computeSmartBotNightAction,
  computeSmartBotVotes,
  pickSmartBotHunterTargetWithBrain,
} from './smartAI';

const tr = <T,>(lang: Language, m: Record<Language, T>): T => m[lang] ?? m.en;
const BALLOTS = { vi: '🗳️ Chi tiết phiếu:', en: '🗳️ Votes:' };

export type NightStepKey =
  | 'doppelganger'
  | 'cupid'
  | 'bodyguard'
  | 'hunter'
  | 'werewolf'
  | 'witch'
  | 'seer';

export interface CustomTimerConfig {
  nightActionSec: number; // Human turn duration at night (default 20s, range 5..120s)
  botStepSec: number; // Bot-only step duration at night (default 4s, range 2..20s)
  dayDiscussSec: number; // Day discussion duration (default 35s, range 10..300s)
  dayVoteSec: number; // Day voting duration (default 25s, range 10..180s)
}

export const DEFAULT_TIMER_CONFIG: CustomTimerConfig = {
  nightActionSec: 20,
  botStepSec: 4,
  dayDiscussSec: 35,
  dayVoteSec: 25,
};

export const WOLF_PACK_BONUS_SEC = 15;

export interface AutoGMNightStep {
  key: NightStepKey;
  roleId: RoleId;
  stepIndex: number;
  totalSteps: number;
  title: Record<Language, string>;
  gmNarration: Record<Language, string>;
  playerInstruction: Record<Language, string>;
  humanDurationSec: number;
  botDurationSec: number;
  hasLivingActor: boolean;
  isHumanTurn: boolean;
}

const STEP_TRANSLATIONS: Record<
  NightStepKey,
  {
    roleId: RoleId;
    title: Record<Language, string>;
    gmNarration: Record<Language, string>;
    playerInstruction: Record<Language, string>;
  }
> = {
  doppelganger: {
    roleId: 'doppelganger',
    title: {
      vi: 'Nhân Bản Thức Dậy',
      en: 'Doppelgänger Wakes',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Nhân Bản thức dậy! Hãy chọn 1 người chơi làm hình mẫu kế thừa."',
      en: '🤖 Auto-GM: "Doppelgänger, wake up! Choose 1 player as your role model."',
    },
    playerInstruction: {
      vi: 'Chạm vào 1 người chơi khác (trong cảnh 3D hoặc thanh bên dưới) để chọn làm hình mẫu kế thừa khi họ chết.',
      en: 'Tap 1 other player to copy. When they die, you inherit their role.',
    },
  },
  cupid: {
    roleId: 'cupid',
    title: {
      vi: 'Thần Tình Yêu Cupid',
      en: 'Cupid Wakes',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Cupid thức dậy! Hãy bắn mũi tên ghép đôi 2 người thành Tình Nhân sinh tử."',
      en: '🤖 Auto-GM: "Cupid, wake up! Bind 2 players together as star-crossed Lovers."',
    },
    playerInstruction: {
      vi: 'Chọn lần lượt 2 người chơi (có thể chọn chính bạn) để ghép đôi Tình Nhân.',
      en: 'Select 2 players (can include yourself) to link as Lovers.',
    },
  },
  bodyguard: {
    roleId: 'bodyguard',
    title: {
      vi: 'Bảo Vệ Đặt Khiên',
      en: 'Bodyguard Shield',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Bảo Vệ thức dậy! Hãy chọn 1 người để đặt khiên che chở đêm nay (không trùng đêm trước)."',
      en: '🤖 Auto-GM: "Bodyguard, wake up! Choose 1 player to shield tonight (no consecutive repeats)."',
    },
    playerInstruction: {
      vi: 'Chạm vào 1 người chơi (kể cả chính bạn) để đặt khiên chống Sói cắn. Không được chọn người vừa bảo vệ đêm qua!',
      en: 'Tap 1 living player to shield from Werewolf bites. Cannot pick the player shielded last night!',
    },
  },
  hunter: {
    roleId: 'hunter',
    title: {
      vi: 'Thợ Săn Ghim Đạn',
      en: 'Hunter Night Aim',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Thợ Săn thức dậy! Hãy chọn ghim đạn vào 1 người chơi (hoặc chọn Không ghim)."',
      en: '🤖 Auto-GM: "Hunter, wake up! Mark 1 player with your bullet (or choose No Mark)."',
    },
    playerInstruction: {
      vi: 'Chọn 1 người chơi khác để ghim đạn (chỉ tự động bắn kéo theo nếu bạn chết trong đêm nay), hoặc bấm Không ghim.',
      en: 'Mark 1 player (auto-fires only if you die tonight), or choose No Mark.',
    },
  },
  werewolf: {
    roleId: 'werewolf',
    title: {
      vi: 'Đàn Ma Sói Săn Mồi',
      en: 'Werewolves Hunt',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Đàn Ma Sói thức dậy! Nhận diện đồng đội và thống nhất chọn con mồi đêm nay."',
      en: '🤖 Auto-GM: "Werewolves, wake up! Recognize your pack and choose tonight’s victim."',
    },
    playerInstruction: {
      vi: 'Chọn nạn nhân để cắn đêm nay (nếu Sói Con chết đêm trước, đàn Sói được chọn 2 nạn nhân!).',
      en: 'Select a victim to bite tonight (2 victims if Wolf Pup frenzy is active!).',
    },
  },
  witch: {
    roleId: 'witch',
    title: {
      vi: 'Phù Thủy Pha Thuốc',
      en: 'Witch’s Potions',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Phù Thủy thức dậy! Bạn có dùng Bình Cứu hay Bình Độc đêm nay không?"',
      en: '🤖 Auto-GM: "Witch, wake up! Will you use your Heal or Poison potion tonight?"',
    },
    playerInstruction: {
      vi: 'Xem nạn nhân bị Sói cắn để bấm nút dùng Bình Cứu (1 lần/ván), hoặc chạm vào 1 người để quăng Bình Độc (1 lần/ván).',
      en: 'Decide whether to Heal tonight’s wolf victim (1/game) or tap a player to Poison (1/game).',
    },
  },
  seer: {
    roleId: 'seer',
    title: {
      vi: 'Tiên Tri Soi Danh Tính',
      en: 'Seer Divination',
    },
    gmNarration: {
      vi: '🤖 Quản Trò Máy: "Tiên Tri thức dậy! Hãy chỉ định 1 người chơi để soi phe phái."',
      en: '🤖 Auto-GM: "Seer, wake up! Point to 1 player to reveal their alignment."',
    },
    playerInstruction: {
      vi: 'Chạm ghế 1 người còn sống, rồi bấm 🔮 Xác Nhận Soi để xem phe (🛡️ Dân Làng hoặc 🐺 Ma Sói).',
      en: 'Tap a living player\'s seat, then 🔮 Confirm Inspect to see their side (🛡️ Villager or 🐺 Werewolf).',
    },
  },
};

const STEP_SLEEP_LINE: Record<NightStepKey, Record<Language, string>> = {
  doppelganger: { vi: 'Nhân Bản đi ngủ.', en: 'Doppelgänger sleeps.' },
  cupid: { vi: 'Cupid đi ngủ.', en: 'Cupid sleeps.' },
  bodyguard: { vi: 'Bảo Vệ đi ngủ.', en: 'Bodyguard sleeps.' },
  hunter: { vi: 'Thợ Săn đi ngủ.', en: 'Hunter sleeps.' },
  werewolf: { vi: 'Ma Sói đi ngủ.', en: 'Werewolves sleep.' },
  witch: { vi: 'Phù Thủy đi ngủ.', en: 'Witch sleeps.' },
  seer: { vi: 'Tiên Tri đi ngủ.', en: 'Seer sleeps.' },
};

/**
 * Strips accidental raw Markdown emphasis asterisks from GM logs/narrations (BUG-20).
 */
export function stripMarkdownAsterisks(text: string): string {
  if (!text) return '';
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^\s*\*+\s*|\s*\*+\s*$/g, '')
    .trim();
}

/**
 * Checks whether a specific player is called to open their eyes during the current Auto-GM night step.
 */
export function isPlayerAwakeForNightStep(
  player: Player | undefined,
  stepKey: NightStepKey | null,
  round: number
): boolean {
  if (!player || !player.isAlive || !stepKey) return false;
  switch (stepKey) {
    case 'doppelganger':
      return round === 1 && player.roleId === 'doppelganger';
    case 'cupid':
      return round === 1 && player.roleId === 'cupid';
    case 'bodyguard':
      return player.roleId === 'bodyguard' && !player.hasUsedPower;
    case 'hunter':
      return player.roleId === 'hunter' && !player.hasUsedPower;
    case 'werewolf':
      return player.roleId === 'werewolf' || player.roleId === 'wolf_pup';
    case 'witch':
      return player.roleId === 'witch' && !player.hasUsedPower;
    case 'seer':
      return player.roleId === 'seer' && !player.hasUsedPower;
    default:
      return false;
  }
}

/**
 * Builds the sequential Night Call Schedule for the Automated Game Master ("Quản Trò Máy")
 * strictly following canonical Werewolf rules & wakeOrder (BUG-12):
 * Night 1: #5 Doppelgänger -> #10 Cupid -> #15 Bodyguard -> #18 Hunter -> #20/#22 Werewolves -> #30 Witch -> #40 Seer
 * Night 2+: #15 Bodyguard -> #18 Hunter -> #20/#22 Werewolves -> #30 Witch -> #40 Seer
 * Also attaches custom timer durations and whether the human player wakes up on each step.
 */
export function buildAutoGMNightSchedule(
  players: Player[],
  round: number,
  timerConfig: CustomTimerConfig = DEFAULT_TIMER_CONFIG,
  humanPlayerId?: string
): AutoGMNightStep[] {
  const keys: NightStepKey[] = [];
  const hasRoleInMatch = (roleId: RoleId) =>
    players.some((p) => p.roleId === roleId || p.targetRoleId === roleId);

  if (round === 1) {
    if (hasRoleInMatch('doppelganger')) keys.push('doppelganger');
    if (hasRoleInMatch('cupid')) keys.push('cupid');
  }

  // Canonical wake priority: #15 Bodyguard -> #18 Hunter -> #20/#22 Werewolves -> #30 Witch -> #40 Seer
  if (hasRoleInMatch('bodyguard')) keys.push('bodyguard');
  if (hasRoleInMatch('hunter')) keys.push('hunter');
  keys.push('werewolf');
  if (hasRoleInMatch('witch')) keys.push('witch');
  if (hasRoleInMatch('seer')) keys.push('seer');

  const humanPlayer = humanPlayerId
    ? players.find((p) => p.id === humanPlayerId)
    : players.find((p) => !p.isBot) || players[0];

  const uniformNightStepSec = Math.max(5, timerConfig.nightActionSec || 20);

  return keys.map((key, idx) => {
    const meta = STEP_TRANSLATIONS[key];
    const prevKey = idx > 0 ? keys[idx - 1] : null;
    const gmNarration: Record<Language, string> = prevKey
      ? {
          vi: meta.gmNarration.vi.replace('"', `"${STEP_SLEEP_LINE[prevKey].vi} `),
          en: meta.gmNarration.en.replace('"', `"${STEP_SLEEP_LINE[prevKey].en} `),
        }
      : meta.gmNarration;
    const hasLivingActor = players.some((p) => isPlayerAwakeForNightStep(p, key, round));
    const isHumanTurn = isPlayerAwakeForNightStep(humanPlayer, key, round);
    // Wolves need time to agree (and talk); the step always exists so this leaks nothing.
    const stepSec = key === 'werewolf' ? uniformNightStepSec + WOLF_PACK_BONUS_SEC : uniformNightStepSec;
    return {
      key,
      roleId: meta.roleId,
      stepIndex: idx,
      totalSteps: keys.length,
      title: meta.title,
      gmNarration,
      playerInstruction: meta.playerInstruction,
      humanDurationSec: stepSec,
      botDurationSec: stepSec,
      hasLivingActor,
      isHumanTurn,
    };
  });
}

/**
 * Finds the exact night step index where the human player is called to wake up and act,
 * or -1 if the human player is a passive night role (Villager, Hunter, Tanner, Elder, Cursed, Traitor) or dead.
 */
export function findHumanNightStepIndex(
  schedule: AutoGMNightStep[],
  humanPlayer: Player | undefined,
  round: number
): number {
  if (!humanPlayer || !humanPlayer.isAlive) return -1;
  return schedule.findIndex((step) => isPlayerAwakeForNightStep(humanPlayer, step.key, round));
}

/**
 * Explains clearly to the player WHY they wake up or don't wake up at night based on their role.
 */
export function getHumanRoleWakeGuidance(
  player: Player | undefined,
  round: number,
  lang: Language
): {
  wakesTonight: boolean;
  headline: string;
  subtext: string;
} {
  if (!player) {
    return { wakesTonight: false, headline: '', subtext: '' };
  }
  const roleName = ROLES[player.roleId].name[lang] || ROLES[player.roleId].name.vi;

  if (!player.isAlive) {
    return {
      wakesTonight: false,
      headline: tr(lang, {
        vi: `👻 Bạn đã tử trận (${roleName})`,
        en: `👻 You are a Ghost (${roleName})`,
      }),
      subtext: tr(lang, {
        vi: 'Hồn ma có thể tự do bay lượn quan sát làng nhưng không còn quyền năng ban đêm.',
        en: 'You can fly around the village and watch, but cannot use night powers.',
      }),
    };
  }

  if (player.hasUsedPower && (player.roleId === 'seer' || player.roleId === 'bodyguard' || player.roleId === 'witch')) {
    return {
      wakesTonight: false,
      headline: tr(lang, {
        vi: `⚠️ Quyền năng ${roleName} đã bị phong ấn!`,
        en: `⚠️ ${roleName} power is sealed!`,
      }),
      subtext: tr(lang, {
        vi: 'Do dân làng đã treo cổ nhầm Già Làng, toàn bộ chức năng đặc biệt bị vô hiệu hóa.',
        en: 'Because the village executed the Elder, special powers are sealed.',
      }),
    };
  }

  switch (player.roleId) {
    case 'doppelganger':
      return round === 1
        ? {
            wakesTonight: true,
            headline: tr(lang, {
              vi: `🪞 Vai của bạn (${roleName}) thức dậy ở Bước 1 Đêm Đầu!`,
              en: `🪞 Your role (${roleName}) wakes on Step 1 of Night 1!`,
            }),
            subtext: tr(lang, {
              vi: 'Hãy chọn 1 người chơi làm hình mẫu. Khi người đó chết, bạn sẽ kế thừa vai của họ.',
              en: 'Choose 1 role model. When they die, you inherit their role.',
            }),
          }
        : {
            wakesTonight: false,
            headline: tr(lang, {
              vi: `🪞 ${roleName} chỉ thức dậy vào Đêm 1 (Đang chờ hình mẫu tử trận)`,
              en: `🪞 ${roleName} only wakes on Night 1 (Waiting to inherit role)`,
            }),
            subtext: tr(lang, {
              vi: 'Khi người bạn chọn làm hình mẫu chết, bạn sẽ lập tức biến thành vai trò của họ.',
              en: 'Once your chosen model dies, you will transform into their role.',
            }),
          };
    case 'cupid':
      return round === 1
        ? {
            wakesTonight: true,
            headline: tr(lang, {
              vi: `💘 Vai của bạn (${roleName}) thức dậy ở Đêm Đầu Tiên!`,
              en: `💘 Your role (${roleName}) wakes on Night 1!`,
            }),
            subtext: tr(lang, {
              vi: 'Chọn 2 người chơi bất kỳ để ghép thành cặp Tình Nhân sinh tử.',
              en: 'Pick 2 players to bind together as star-crossed Lovers.',
            }),
          }
        : {
            wakesTonight: false,
            headline: tr(lang, {
              vi: `💘 ${roleName} đã ghép đôi xong ở Đêm 1 (Từ Đêm 2 ngủ như Dân Làng)`,
              en: `💘 ${roleName} already linked Lovers on Night 1 (Sleeps from Night 2+)`,
            }),
            subtext: tr(lang, {
              vi: 'Từ đêm thứ 2 trở đi, Cupid không thức dậy nữa mà suy luận ban ngày cùng Dân Làng.',
              en: 'From Night 2 onward, Cupid sleeps at night and helps the village by day.',
            }),
          };
    case 'werewolf':
    case 'wolf_pup':
      return {
        wakesTonight: true,
        headline: tr(lang, {
          vi: `🐺 Vai của bạn (${roleName}) thức dậy mỗi đêm ở lượt Ma Sói!`,
          en: `🐺 Your role (${roleName}) wakes every night on the Werewolf turn!`,
        }),
        subtext: tr(lang, {
          vi: 'Khi Quản Trò Máy gọi Ma Sói, bảng hành động sẽ mở để bạn chọn con mồi.',
          en: 'When Auto-GM calls Werewolves, your action console opens to choose a victim.',
        }),
      };
    case 'witch':
      return {
        wakesTonight: true,
        headline: tr(lang, {
          vi: `🧪 Vai của bạn (${roleName}) thức dậy ngay sau lượt Ma Sói!`,
          en: `🧪 Your role (${roleName}) wakes right after the Werewolves!`,
        }),
        subtext: tr(lang, {
          vi: 'Quản Trò Máy sẽ báo ai vừa bị Sói cắn để bạn chọn Cứu hoặc Đầu Độc.',
          en: 'Auto-GM will reveal who was bitten so you can Heal or Poison.',
        }),
      };
    case 'seer':
      return {
        wakesTonight: true,
        headline: tr(lang, {
          vi: `🔮 Vai của bạn (${roleName}) thức dậy mỗi đêm ở lượt Tiên Tri!`,
          en: `🔮 Your role (${roleName}) wakes every night on the Seer turn!`,
        }),
        subtext: tr(lang, {
          vi: 'Khi đến lượt Tiên Tri, hãy chọn 1 người chơi để biết chính xác họ là Sói hay Dân.',
          en: 'On the Seer turn, pick 1 player to reveal their true alignment.',
        }),
      };
    case 'bodyguard':
      return {
        wakesTonight: true,
        headline: tr(lang, {
          vi: `🛡️ Vai của bạn (${roleName}) thức dậy mỗi đêm ở lượt Bảo Vệ!`,
          en: `🛡️ Your role (${roleName}) wakes every night on the Bodyguard turn!`,
        }),
        subtext: tr(lang, {
          vi: 'Chọn 1 người để đặt khiên chống Sói cắn (không trùng người đêm trước).',
          en: 'Choose 1 player to shield from wolf bites (no consecutive repeats).',
        }),
      };
    case 'hunter':
      return player.hasUsedPower
        ? {
            wakesTonight: false,
            headline: tr(lang, {
              vi: `🎯 ${roleName} đã bị phong ấn quyền năng`,
              en: `🎯 ${roleName} power sealed`,
            }),
            subtext: tr(lang, {
              vi: 'Kỹ năng Thợ Săn đã bị phong ấn sau khi Già Làng bị treo cổ.',
              en: 'Your Hunter power is sealed due to the Elder lynch penalty.',
            }),
          }
        : {
            wakesTonight: true,
            headline: tr(lang, {
              vi: `🎯 Vai của bạn (${roleName}) thức dậy mỗi đêm ở lượt Thợ Săn!`,
              en: `🎯 Your role (${roleName}) wakes every night on the Hunter turn!`,
            }),
            subtext: tr(lang, {
              vi: 'Chọn ghim đạn vào 1 người (hoặc Không ghim). Nếu bạn chết trong đêm nay, phát đạn ghim sẽ tự động nổ súng (không kích hoạt nếu bị treo cổ ban ngày)!',
              en: 'Mark 1 player (or choose No Mark). If you die tonight, your gun auto-fires at them (does not fire if lynched by day)!',
            }),
          };
    case 'elder':
      return {
        wakesTonight: false,
        headline: tr(lang, {
          vi: 'Nội tại 2 mạng',
          en: '2 lives passive',
        }),
        subtext: tr(lang, {
          vi: `Bạn có ${player.elderLives ?? 2} mạng trước hàm răng Ma Sói và tự động chịu đòn mà không cần thức dậy.`,
          en: `You have ${player.elderLives ?? 2} lives against Werewolf bites automatically without waking.`,
        }),
      };
    case 'cursed':
      return {
        wakesTonight: false,
        headline: tr(lang, {
          vi: 'Hóa Sói khi bị cắn',
          en: 'Turns wolf if bitten',
        }),
        subtext: tr(lang, {
          vi: 'Hiện tại bạn thuộc phe Dân Làng. Nếu đêm nay bị Sói cắn, bạn không chết mà biến thành Ma Sói từ đêm sau!',
          en: 'Currently a Villager. If bitten by wolves, you survive and wake as a Werewolf next night!',
        }),
      };
    case 'tanner':
      return {
        wakesTonight: false,
        headline: tr(lang, {
          vi: 'Thắng khi bị treo cổ',
          en: 'Wins if executed',
        }),
        subtext: tr(lang, {
          vi: 'Ban đêm bạn ngủ. Khi trời sáng, hãy giả vờ khả nghi để lừa cả làng bỏ phiếu treo cổ mình!',
          en: 'Sleep through the night. By day, act suspicious so the village votes to execute you!',
        }),
      };
    case 'traitor':
      return {
        wakesTonight: false,
        headline: tr(lang, {
          vi: 'Gián điệp phe Sói',
          en: 'Wolf minion',
        }),
        subtext: tr(lang, {
          vi: 'Bạn thắng cùng phe Ma Sói và Tiên Tri soi bạn ra Dân Làng. Hãy bảo vệ Sói vào ban ngày!',
          en: 'You win with Werewolves and appear Good to the Seer. Defend the wolves during daytime!',
        }),
      };
    default:
      return {
        wakesTonight: false,
        headline: tr(lang, {
          vi: 'Không có kỹ năng đêm',
          en: 'No night skill',
        }),
        subtext: tr(lang, {
          vi: 'Dân Làng ngủ suốt đêm. Bạn có thể bấm "Tua Tới Sáng" ngay để bước vào Thảo Luận & Bỏ Phiếu!',
          en: 'Villagers sleep at night. Click "Skip to Dawn" anytime to start Day Discussion & Voting!',
        }),
      };
  }
}

/**
 * Solo, as the wolf call ends: bot packmates bite what the human Wolf left open (Online does the same in its engine).
 * The human's own picks stand; with no pick on the board, a victim he named in the pack channel tonight comes first.
 */
export function fillPackBites(
  players: Player[],
  humanId: string,
  bites: Pick<NightActions, 'wolfTargetId' | 'secondWolfTargetId'>,
  options: {
    frenzy: boolean;
    wishId?: string | null;
    /** Named in the pack channel tonight to be left alone. */
    spare?: readonly string[];
    /** Seer claims read from the chat text. */
    claimerIds?: readonly string[];
    /** The bots' own public claims: their wording does not match the chat pattern. */
    claims: ReadonlyArray<{ speakerId: string; claimedRole?: RoleId; unheard?: boolean }> | undefined;
    rng?: () => number;
  }
): { wolfTargetId: string | null; secondWolfTargetId: string | null } {
  const wolves = players.filter((p) => p.isAlive && (p.roleId === 'werewolf' || p.roleId === 'wolf_pup'));
  let first = bites.wolfTargetId ?? null;
  let second = bites.secondWolfTargetId ?? null;
  if (wolves.some((w) => w.id === humanId) && wolves.length > 1) {
    const claimers = [...(options.claimerIds ?? []), ...(options.claims ?? []).filter((c) => c.claimedRole === 'seer' && !c.unheard).map((c) => c.speakerId)];
    const open = options.spare?.length ? players.filter((p) => !options.spare!.includes(p.id)) : players;
    first ??= (options.wishId !== second ? options.wishId : null) || pickPackPrey(open, claimers, second, options.rng);
    if (options.frenzy) second ??= pickPackPrey(open, claimers, first, options.rng);
  }
  return { wolfTargetId: first, secondWolfTargetId: second };
}

/**
 * Computes rule-compliant AI Bot night decisions for a given night step.
 */
export function computeAutoGMBotNightStepAction(
  stepKey: NightStepKey,
  players: Player[],
  currentActions: NightActions,
  options: {
    round: number;
    wolfPupFrenzy: boolean;
    humanPlayerId: string;
    knownWolfIdsByBotSeer?: string[];
    checkedIdsByBotSeer?: string[];
    suspectedIds?: string[];
    /** Players who said out loud they are the Seer. */
    seerClaimerIds?: string[];
    brain?: AIMatchBrain | null;
  }
): Partial<NightActions> {
  if (options.brain) {
    return computeSmartBotNightAction(options.brain, stepKey, players, currentActions, {
      round: options.round,
      wolfPupFrenzy: options.wolfPupFrenzy,
      humanPlayerId: options.humanPlayerId,
    });
  }

  const alivePlayers = players.filter((p) => p.isAlive);
  const human = players.find((p) => p.id === options.humanPlayerId);

  if (stepKey === 'doppelganger' && options.round === 1) {
    const botDoppel = alivePlayers.find(
      (p) => p.roleId === 'doppelganger' && p.id !== options.humanPlayerId
    );
    if (botDoppel && !currentActions.doppelgangerTargetId) {
      const candidates = alivePlayers.filter((p) => p.id !== botDoppel.id);
      if (candidates.length > 0) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        return { doppelgangerTargetId: pick.id };
      }
    }
  }

  if (stepKey === 'cupid' && options.round === 1) {
    const botCupid = alivePlayers.find(
      (p) => p.roleId === 'cupid' && p.id !== options.humanPlayerId
    );
    if (
      botCupid &&
      (!currentActions.cupidLovers ||
        !currentActions.cupidLovers[0] ||
        !currentActions.cupidLovers[1])
    ) {
      const shuffled = [...alivePlayers];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      if (shuffled.length >= 2) {
        return { cupidLovers: [shuffled[0].id, shuffled[1].id] };
      }
    }
  }

  if (stepKey === 'werewolf') {
    const isHumanLivingWolf =
      human &&
      human.isAlive &&
      (human.roleId === 'werewolf' || human.roleId === 'wolf_pup');

    // When the human player is a living Werewolf, let the human player choose tonight's target directly
    if (isHumanLivingWolf) {
      return {};
    }

    const updates: Partial<NightActions> = {};
    if (!currentActions.wolfTargetId) {
      const primary = pickPackPrey(players, options.seerClaimerIds ?? []);
      if (primary) updates.wolfTargetId = primary;
    }
    if (options.wolfPupFrenzy && !currentActions.secondWolfTargetId) {
      const secondary = pickPackPrey(players, options.seerClaimerIds ?? [], updates.wolfTargetId || currentActions.wolfTargetId);
      if (secondary) updates.secondWolfTargetId = secondary;
    }
    return updates;
  }

  if (stepKey === 'witch') {
    const botWitch = alivePlayers.find(
      (p) => p.roleId === 'witch' && p.id !== options.humanPlayerId
    );
    if (botWitch && !botWitch.hasUsedPower) {
      const updates: Partial<NightActions> = {};
      const dyingVictims = getDyingWolfVictimsForWitch(
        players,
        currentActions,
        options.wolfPupFrenzy
      );

      // Inspect ALL dying wolf victims (including Wolf Pup frenzy Victim #2); prioritize self & Lover
      if (!botWitch.hasUsedHeal && dyingVictims.length > 0) {
        if (dyingVictims.includes(botWitch.id)) {
          updates.witchHealTargetId = botWitch.id;
        } else if (botWitch.loverId && dyingVictims.includes(botWitch.loverId)) {
          updates.witchHealTargetId = botWitch.loverId;
        } else if (Math.random() < (options.round <= 2 ? 0.6 : 0.55)) {
          updates.witchHealTargetId =
            dyingVictims[Math.floor(Math.random() * dyingVictims.length)];
        }
      }

      // Fair Bot Witch Poison: use public suspectedIds if available, else uniform random — NEVER peek at roleId
      if (!botWitch.hasUsedPoison && options.round >= 2 && Math.random() < 0.45) {
        const dyingSet = new Set(dyingVictims);
        const poisonCandidates = alivePlayers.filter(
          (p) =>
            p.id !== botWitch.id &&
            p.id !== botWitch.loverId &&
            !dyingSet.has(p.id)
        );
        if (poisonCandidates.length > 0) {
          const suspectedSet = new Set(options.suspectedIds || []);
          const suspectedPool = poisonCandidates.filter((p) => suspectedSet.has(p.id));
          const pickPool = suspectedPool.length > 0 ? suspectedPool : poisonCandidates;
          const pick = pickPool[Math.floor(Math.random() * pickPool.length)];
          updates.witchPoisonTargetId = pick.id;
        }
      }
      return updates;
    }
  }

  if (stepKey === 'seer') {
    const botSeer = alivePlayers.find(
      (p) => p.roleId === 'seer' && p.id !== options.humanPlayerId
    );
    if (botSeer && !botSeer.hasUsedPower && !currentActions.seerTargetId) {
      const alreadyChecked = new Set([
        ...(options.knownWolfIdsByBotSeer || []),
        ...(options.checkedIdsByBotSeer || []),
      ]);
      const candidates = alivePlayers.filter(
        (p) => p.id !== botSeer.id && !alreadyChecked.has(p.id)
      );
      const pool =
        candidates.length > 0
          ? candidates
          : alivePlayers.filter((p) => p.id !== botSeer.id);
      if (pool.length > 0) {
        const pick = pool[Math.floor(Math.random() * pool.length)];
        return { seerTargetId: pick.id };
      }
    }
  }

  if (stepKey === 'bodyguard') {
    const botGuard = alivePlayers.find(
      (p) => p.roleId === 'bodyguard' && p.id !== options.humanPlayerId
    );
    if (botGuard && !botGuard.hasUsedPower && !currentActions.guardTargetId) {
      // Strictly obey rule: cannot guard a player with protectedLastNight === true
      const validTargets = alivePlayers.filter((p) => !p.protectedLastNight);
      if (validTargets.length > 0) {
        const pick = validTargets[Math.floor(Math.random() * validTargets.length)];
        return { guardTargetId: pick.id };
      }
    }
  }

  if (stepKey === 'hunter') {
    const botHunter = alivePlayers.find(
      (p) => p.roleId === 'hunter' && !p.hasUsedPower && p.id !== options.humanPlayerId
    );
    if (botHunter && currentActions.hunterTargetId === undefined) {
      if (Math.random() < 0.15) {
        return { hunterTargetId: null };
      }
      // No knownWolfIdsByBotSeer: a hunter bot must not use the seer bot's private checks (no cross-role telepathy).
      const pick = pickSmartBotHunterTarget(players, botHunter, undefined, null);
      return { hunterTargetId: pick ? pick.id : null };
    }
  }

  return {};
}

export interface BotChatVoteSignals {
  suspectsByVoter: Record<string, string[]>;
  alliesByVoter: Record<string, string[]>;
  suspectsSilentVoters: string[];
  silentPlayerIds: string[];
  /** What living players who claimed out loud to be the Seer (true or not) said, oldest first. */
  seerClaims?: SeerClaim[];
}

/** A first-person Seer claim, matched on text with Vietnamese tones removed. */

/** Whole-word name match so short names ("An") do not hit inside other names ("Thanh"). */
export function mentionsPlayer(text: string, name: string): boolean {
  const esc = escapeRe(name.toLowerCase());
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, 'u').test(text.toLowerCase());
}

const unaccented = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

/**
 * Who a line names, as indexes into `names`, and the words left once those names are taken out. Full names claim
 * their words first, longest first, so "Đức Anh" is not also "Lan Anh" by her last word; then a lone given name
 * (3+ letters, unless `given` is false) counts. Words that fit two players name nobody. Names typed without accents
 * count: a one-word name only in a line with no accents at all ("bảo" / "bao giờ").
 */
const GAME_WORDS = /^(sói|soi|dân|dan)$/;

/** "An", "My", "Vy" are also pieces of other words: written small they are a name only where a person is meant. */
const BEFORE_NAME = /(?:(?<![\p{L}])(?:vote|treo|soi|nghi|tin|chọn|dồn|bỏ|ông|bà|anh|chị|bạn)\s+|@)$/u;
// "vy soi do": a name right before the word for Wolf is a person too
const AFTER_NAME = /^(?:\s+(?:ơi|à|sao|soi|sói)(?![\p{L}])|\s*,)/u;
const NOT_A_NAME = /^\s+(?:toàn|ủi|tâm|ninh|nhàn|lành|vui|phận|sinh|bài)(?![\p{L}])/u;

/** A verb aimed at a person; what may be said of one; and words too common to be a name typed without its marks. */
const AIMED = '(?<![\\p{L}\\p{N}])(?:soi|vote|treo|cắn|can|giết|giet|che|cứu|cuu|nghi|tin)';
const SAID_TO_BE = '\\s+(?:là\\s+(?:sói|dân)|không\\s+phải\\s+(?:là\\s+)?sói)(?![\\p{L}\\p{N}])';
const NOT_BARE = /^(?:ai|no|do|la|co|con|ma|da|gi|sao|ca|vay|nay|kia|roi|thi)$/;

export function namedSeats(text: string, names: string[], given = true): { seats: number[]; rest: string } {
  const typed = text.normalize('NFC');
  let rest = typed.toLowerCase();
  const plain = unaccented(rest) === rest;
  const seats: number[] = [];
  const claim = (entries: Array<[string, number]>) => {
    const owners = new Map<string, number[]>();
    for (const [word, seat] of entries) {
      for (const form of new Set([word, plain || word.includes(' ') ? unaccented(word) : word])) {
        owners.set(form, [...(owners.get(form) ?? []), seat]);
      }
    }
    for (const [form, who] of [...owners].sort((x, y) => y[0].length - x[0].length)) {
      const esc = escapeRe(form);
      const found = new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'gu');
      let hits = 0;
      rest = rest.replace(found, (hit: string, at: number) => {
        // somebody called "Sói" or "Dân" is meant only when written as a name: every village line says sói and dân
        if (GAME_WORDS.test(hit) && typed[at] === hit[0]) return hit;
        if (/^\p{L}{2}$/u.test(hit)) {
          const after = typed.slice(at + hit.length).toLowerCase();
          if (NOT_A_NAME.test(after) || (typed[at] === hit[0] && !BEFORE_NAME.test(typed.slice(0, at).toLowerCase()) && !AFTER_NAME.test(after))) return hit;
        }
        hits++;
        return ' '.repeat(hit.length); // same length: positions still match `text`
      });
      if (hits && who.length === 1) seats.push(who[0]);
    }
    if (plain) return;
    // a name typed without its marks in a line that has them ("t soi hoang là sói"): only where nothing but a person
    // fits, right after a verb aimed at one or right before what somebody is said to be
    const bare = new Map<string, Set<number>>();
    for (const [word, seat] of entries) {
      const flat = unaccented(word);
      if (flat !== word && !NOT_BARE.test(flat)) bare.set(flat, (bare.get(flat) ?? new Set()).add(seat));
    }
    for (const [form, who] of bare) {
      if (who.size !== 1) continue;
      rest = rest.replace(new RegExp(`(?<=${AIMED}\\s+)${escapeRe(form)}(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])${escapeRe(form)}(?=${SAID_TO_BE})`, 'gu'), (hit: string) => {
        seats.push(...who);
        return ' '.repeat(hit.length);
      });
    }
  };
  const full = names.map((n) => n.replace(/\s*\(bot\)\s*$/i, '').trim().normalize('NFC').toLowerCase());
  claim(full.flatMap((n, i): Array<[string, number]> => (n ? [[n, i]] : [])));
  // "TrầnVăn Huy" is also written "Trần Văn Huy" and, the way friends say it, "Văn Huy"
  claim(
    names.flatMap((n, i): Array<[string, number]> => {
      const spaced = n.replace(/\s*\(bot\)\s*$/i, '').trim().normalize('NFC').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
      const parts = spaced.toLowerCase().split(' ');
      return spaced.toLowerCase() !== full[i] && parts.length > 2 ? [[parts.join(' '), i], [parts.slice(-2).join(' '), i]] : [];
    })
  );
  if (given) {
    claim(
      full.flatMap((n, i): Array<[string, number]> => {
        const parts = n.split(/\s+/);
        const last = parts[parts.length - 1];
        return parts.length > 1 && last.length >= 2 ? [[last, i]] : [];
      })
    );
  }
  return { seats: [...new Set(seats)].sort((x, y) => x - y), rest };
}

/** \"Kiệt treo đi\": nothing after the verb but these, so the name it is about stands before it. */
const PARTICLES = new Set('ae oi truoc di nhe nha nao thoi luon ha do day nhi voi ngay chu gap nhanh le vay a'.split(' '));
// (word by word: one pattern over the whole line splits \"nhanhanha\" endless ways and never returns)
const onlyParticles = (rest: string) =>
  rest
    .replace(/(?<![a-z])(?:moi nguoi|anh em|ca nha)(?![a-z])/g, ' ')
    .split(/\s+/)
    // \"nhaaa\" is \"nha\"
    .every((word) => !word || PARTICLES.has(word) || PARTICLES.has(word.replace(/(.)\1+/g, '$1')));

/**
 * Who a line aims a verb at: the names after the last of `verbs` (a global pattern), because given names are also
 * everyday words ("bảo", "đang") and those stand before it. `rest` is the line without names, to read verbs from.
 */
export function aimedSeats(text: string, names: string[], verbs: RegExp, given = true): { seats: number[]; rest: string; verb: boolean } {
  const all = namedSeats(text, names, given);
  const last = [...all.rest.matchAll(verbs)].pop();
  if (!last) return { ...all, verb: false };
  const after = text.normalize('NFC').slice(last.index + last[0].length);
  // the verb stays in front as context: a two-letter name typed small is one only after such a word
  const hit = namedSeats(`vote${after}`, names, given).seats;
  return { rest: all.rest, verb: true, seats: hit.length ? hit : onlyParticles(unaccented(after)) ? all.seats : [] };
}

/**
 * Extracts per-bot suspicion & alliance signals from daytime chat logs (BUG-14)
 * so bots vote consistently with whom they accused/defended and avoid voting for allies who defended them.
 */
export function extractChatVoteSignals(
  messages: Array<{ id?: string; senderId: string; text: string; isSystem?: boolean; isGhost?: boolean; isWolf?: boolean }>,
  players: Player[]
): BotChatVoteSignals {
  const suspectsByVoter: Record<string, Set<string>> = {};
  const alliesByVoter: Record<string, Set<string>> = {};
  const suspectsSilent = new Set<string>();
  const speakers = new Set<string>();

  // Scope strictly to messages AFTER the latest Dawn system announcement
  const dawnPattern = /bình minh|trời đã sáng|sáng ngày|dawn|morning/i;
  let latestDawnIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.isSystem && (m.id?.startsWith('sys_dawn_') || dawnPattern.test(m.text || ''))) {
      latestDawnIdx = i;
      break;
    }
  }
  const scopedMessages = latestDawnIdx >= 0 ? messages.slice(latestDawnIdx + 1) : messages;

  const alivePlayers = players.filter((p) => p.isAlive);
  // over everybody, so a dead player's full name still claims its words
  const namedIn = (line: string) => namedSeats(aboutOnly(line, players), players.map((p) => p.name ?? '')).seats.map((i) => players[i]).filter((p) => p.isAlive);
  // people type without tones and in shorthand too ("khoi gian", "Kiệt dân mà", "đừng vote Kiệt")
  const accusePattern =
    /(nghi|sói|(?<!\p{L})gian|treo|chốt|chất vấn|đáng ngờ|(?<!\p{L})(?:la soi|ra soi|chot|dang ngo)(?!\p{L})|suspect|wolf|vote|lynch|loup|sospech|怪し)/iu;
  const explicitAccusePattern =
    /(treo|chốt|vote|lynch|chắc chắn là sói|chắc chắn.*sói|là ma sói|là sói|la soi|is a werewolf|is a wolf|definitely.*wolf)/i;
  const defendPattern =
    /(tin tưởng|bênh|đáng tin|(?:không|k|ko|hông|chẳng) phải (?:ma )?sói|người tốt|phe dân|(?<!\p{L})(?:dân|dan) (?:mà|ma|nha|đó|do|thiệt|thật)(?!\p{L})|(?:đừng|dung|k|ko|khỏi) (?:treo|vote)|(?<!\p{L})(?:t|tui|tao|mình|tớ) tin(?!\p{L})|trust|innocent|defend|vouch|clean|味方)/iu;
  const silentAccusePattern = /(im lặng|ít nói|không nói|silent|quiet|n'a rien dit|callado|黙って)/i;

  // what happened in an earlier match says nothing about this one
  const today = presentChat(messages);
  for (const msg of scopedMessages) {
    // The wolf pack channel is secret: scripted bots must never read it (no accusing the speaker).
    if (!msg || msg.isSystem || msg.isGhost || msg.isWolf || !msg.senderId || msg.senderId === 'sys') continue;
    speakers.add(msg.senderId);
    const text = (today.get(msg) || '').trim();
    const isSilentAccuse = silentAccusePattern.test(text);
    const questionOnly = /[?？]$/.test(text) && !explicitAccusePattern.test(text);
    // "X không phải sói" contains the accuse keyword "sói" but is a defense, so strip negations first.
    const accuseText = text.replace(/(không phải|chẳng phải|k phải|ko phải|not a|isn't a|is not a)\s+(ma\s+)?(sói|soi|wolf|werewolf)|(đừng|dung|k|ko|khỏi)\s+(có\s+)?(treo|vote)/gi, '');
    const isDefend = defendPattern.test(text) && !questionOnly;
    const isAccuse = accusePattern.test(accuseText) && !questionOnly;
    if (isSilentAccuse) {
      suspectsSilent.add(msg.senderId);
    }

    const named = namedIn(text).filter((t) => t.id !== msg.senderId);
    // Ambiguous: defends and accuses in one sentence about several players -> can't tell who is who.
    if (isDefend && isAccuse && named.length >= 2) continue;

    for (const target of named) {

      if (isDefend && !isAccuse && !isSilentAccuse) {
        if (!alliesByVoter[msg.senderId]) alliesByVoter[msg.senderId] = new Set();
        alliesByVoter[msg.senderId].add(target.id);
        // Reciprocal alliance: the defended player also treats their defender as an ally!
        if (!alliesByVoter[target.id]) alliesByVoter[target.id] = new Set();
        alliesByVoter[target.id].add(msg.senderId);
      } else if (isAccuse || isSilentAccuse) {
        if (!suspectsByVoter[msg.senderId]) suspectsByVoter[msg.senderId] = new Set();
        suspectsByVoter[msg.senderId].add(target.id);
      }
    }
  }

  const silentPlayerIds = alivePlayers
    .filter((p) => !speakers.has(p.id))
    .map((p) => p.id);

  const toRecordArray = (rec: Record<string, Set<string>>) => {
    const out: Record<string, string[]> = {};
    for (const [k, set] of Object.entries(rec)) {
      out[k] = Array.from(set);
    }
    return out;
  };

  // The claim counts for the rest of the match; only accusations are scoped to today.
  const claimed = new Set<string>();
  const said = messages.flatMap((m) => {
    if (!m || m.isSystem || m.isGhost || m.isWolf || !alivePlayers.some((p) => p.id === m.senderId)) return [];
    const c = parseClaim(today.get(m) || '', m.senderId!, players, claimed.has(m.senderId!) ? 'seer' : undefined);
    if (c.role === 'seer') claimed.add(m.senderId!);
    // the claim itself, then what the claimer says about wolves later
    return c.role === 'seer' || (c.wolves.length && claimed.has(m.senderId!)) ? [{ by: m.senderId!, wolves: c.wolves.filter((id) => alivePlayers.some((p) => p.id === id)) }] : [];
  });
  const seerClaims: SeerClaim[] = [...said, ...[...claimed].map((by) => ({ by, wolves: Array.from(suspectsByVoter[by] ?? []) }))];

  return {
    seerClaims,
    suspectsByVoter: toRecordArray(suspectsByVoter),
    alliesByVoter: toRecordArray(alliesByVoter),
    suspectsSilentVoters: Array.from(suspectsSilent),
    silentPlayerIds,
  };
}

/**
 * Generates intelligent, rule-aware AI Bot votes during Day Voting.
 * - Werewolves never vote against fellow Werewolves unless no other option exists.
 * - Players never vote against their Cupid Lover (`loverId`).
 * - Seer & Villagers prioritize known/suspected wolves.
 * - Honors chat-extracted suspicions and alliances so bots never contradict their own debate lines (BUG-14).
 */
export function computeSmartBotDayVotes(
  players: Player[],
  knownWolfIds: string[] = [],
  humanTargetId?: string | null,
  chatSignals?: BotChatVoteSignals | null,
  brain?: AIMatchBrain | null,
  voteContext?: { currentVotes?: VoteRecord[]; mayorId?: string | null; round?: number; /** Whom the Seer bot found clean: it never votes them. */ cleared?: string[]; /** Between two claimed Seers: whom a bot's head believes (see believedClaim). */ sideOf?: (botId: string) => string | null | undefined }
): VoteRecord[] {
  if (brain) {
    return computeSmartBotVotes(brain, players, {
      humanTargetId,
      chatSignals,
      currentVotes: voteContext?.currentVotes,
      mayorId: voteContext?.mayorId,
      round: voteContext?.round,
      sideOf: voteContext?.sideOf,
    });
  }

  const alive = players.filter((p) => p.isAlive);
  const aliveBots = alive.filter((p) => p.isBot);
  const knownSet = new Set(knownWolfIds);
  const seerClaims = chatSignals?.seerClaims ?? [];

  // one of several it suspects: the first in seat order is nearly always the player
  const anyOf = (list: Player[]) => list[Math.floor(Math.random() * list.length)];

  return aliveBots.map((bot) => {
    // its own checks rule the Seer; everyone else never votes the claimer their head believes, wagon or not
    const mine = bot.roleId === 'seer' ? undefined : voteContext?.sideOf?.(bot.id);
    const validOthers = alive.filter(
      (p) => p.id !== bot.id && p.id !== bot.loverId && p.id !== mine && !(bot.roleId === 'seer' && voteContext?.cleared?.includes(p.id))
    );
    const fallbackOthers = alive.filter((p) => p.id !== bot.id);
    const basePool = validOthers.length > 0 ? validOthers : fallbackOthers;

    if (basePool.length === 0) {
      return { voterId: bot.id, targetId: bot.id };
    }

    const isBotWolfTeam =
      bot.roleId === 'werewolf' ||
      bot.roleId === 'wolf_pup';
    const isBotTraitor = bot.roleId === 'traitor';

    const mySuspects = new Set(chatSignals?.suspectsByVoter[bot.id] || []);
    const myAllies = new Set(chatSignals?.alliesByVoter[bot.id] || []);

    // Filter out allies who defended this bot (or whom this bot defended) unless no other choices exist
    const nonAllyPool = basePool.filter((p) => !myAllies.has(p.id));
    const preferredPool = nonAllyPool.length > 0 ? nonAllyPool : basePool;

    if (isBotWolfTeam) {
      const nonWolfTargets = preferredPool.filter(
        (p) => p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup'
      );
      const wolfCandidatePool =
        nonWolfTargets.length > 0
          ? nonWolfTargets
          : basePool.filter((p) => p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup');

      if (wolfCandidatePool.length > 0) {
        // Stay consistent with whom this wolf publicly accused in chat
        const chatSuspectedTargets = wolfCandidatePool.filter((p) => mySuspects.has(p.id));
        if (chatSuspectedTargets.length > 0) {
          return { voterId: bot.id, targetId: anyOf(chatSuspectedTargets).id };
        }
        const pick =
          wolfCandidatePool[Math.floor(Math.random() * wolfCandidatePool.length)];
        return { voterId: bot.id, targetId: pick.id };
      }
    } else if (isBotTraitor) {
      // Traitor is Werewolf-aligned without night omniscience:
      // NEVER self-sabotage publicly suspected/known wolves; counter-vote outside knownSet!
      const traitorPool = preferredPool;
      const accusedOutside = traitorPool.filter((p) => mySuspects.has(p.id));
      if (accusedOutside.length > 0) {
        return { voterId: bot.id, targetId: anyOf(accusedOutside).id };
      }
      const pick = traitorPool[Math.floor(Math.random() * traitorPool.length)];
      return { voterId: bot.id, targetId: pick.id };
    } else {
      // 1. The Seer acts on its own results; everyone else only on what was claimed out loud.
      const side = bot.roleId === 'seer' ? null : believedClaim(seerClaims, Math.random, mine);
      const knownWolvesAlive = preferredPool.filter((p) => (bot.roleId === 'seer' ? knownSet.has(p.id) : side?.wolves.includes(p.id) || side?.liars?.includes(p.id)));
      if (knownWolvesAlive.length > 0 && (bot.roleId === 'seer' || side?.contested || Math.random() < FOLLOW_CLAIM)) {
        return { voterId: bot.id, targetId: knownWolvesAlive[Math.floor(Math.random() * knownWolvesAlive.length)].id };
      }

      // People follow a wagon (the ballots already cast): even one who argued with the claim can be swayed by the table.
      const heat = new Map<string, number>();
      for (const v of voteContext?.currentVotes ?? []) heat.set(v.targetId, (heat.get(v.targetId) ?? 0) + (v.voterId === voteContext?.mayorId ? 2 : 1));
      // ties broken by chance, or the lowest seat would always be the one dragged to the gallows
      const top = Math.max(0, ...preferredPool.map((p) => heat.get(p.id) ?? 0));
      const leaders = top > 0 ? preferredPool.filter((p) => heat.get(p.id) === top) : [];
      const wagon = leaders[Math.floor(Math.random() * leaders.length)];
      if (wagon && Math.random() < FOLLOW_WAGON) return { voterId: bot.id, targetId: wagon.id };

      // 2. Consistent with the player this bot explicitly accused in Day Discussion
      const accusedAlive = preferredPool.filter((p) => mySuspects.has(p.id));
      if (accusedAlive.length > 0) {
        return { voterId: bot.id, targetId: anyOf(accusedAlive).id };
      }

      // 4. Slight coordination with human player's vote if target is not an ally
      if (humanTargetId && !myAllies.has(humanTargetId) && Math.random() < 0.35) {
        const humanTarget = preferredPool.find((p) => p.id === humanTargetId);
        if (humanTarget) {
          return { voterId: bot.id, targetId: humanTarget.id };
        }
      }
    }

    const pick = preferredPool[Math.floor(Math.random() * preferredPool.length)];
    return { voterId: bot.id, targetId: pick.id };
  });
}

/**
 * Selects a fair, rule-aware revenge shot target for an AI Bot Hunter.
 * Never shoots dead players, self, or Cupid Lover (unless no other choice);
 * prioritizes confirmed wolves, then Hunter's own chat suspects, else random non-ally.
 */
export function pickSmartBotHunterTarget(
  players: Player[],
  hunter: Player,
  knownWolfIds?: string[],
  chatSignals?: BotChatVoteSignals | null,
  brain?: AIMatchBrain | null,
  options?: { lynchVoters?: string[] }
): Player | null {
  if (brain) {
    return pickSmartBotHunterTargetWithBrain(brain, players, hunter, {
      chatSignals,
      lynchVoters: options?.lynchVoters,
    });
  }

  const aliveOthers = players.filter((p) => p.isAlive && p.id !== hunter.id);
  if (aliveOthers.length === 0) return null;

  const nonLovers = aliveOthers.filter((p) => p.id !== hunter.loverId);
  const basePool = nonLovers.length > 0 ? nonLovers : aliveOthers;

  const knownSet = new Set(knownWolfIds || []);
  const knownTargets = basePool.filter((p) => knownSet.has(p.id));
  if (knownTargets.length > 0) {
    return knownTargets[Math.floor(Math.random() * knownTargets.length)];
  }

  const myAllies = new Set(chatSignals?.alliesByVoter[hunter.id] || []);
  const nonAllyPool = basePool.filter((p) => !myAllies.has(p.id));
  const preferredPool = nonAllyPool.length > 0 ? nonAllyPool : basePool;

  const mySuspects = new Set(chatSignals?.suspectsByVoter[hunter.id] || []);
  const suspectTargets = preferredPool.filter((p) => mySuspects.has(p.id));
  if (suspectTargets.length > 0) {
    return suspectTargets[Math.floor(Math.random() * suspectTargets.length)];
  }

  return preferredPool[Math.floor(Math.random() * preferredPool.length)];
}

/**
 * Generates contextual Day Discussion lines spoken by living AI bots moderated by Auto-GM.
 */
export function buildBotDayDiscussionLines(
  players: Player[],
  killedNames: string[],
  lang: Language,
  // ponytail: no longer read (a clean or suspect check is not said without a claim); callers still pass it by position
  _seerInspection?: { playerId: string; roleId: RoleId; isWerewolf: boolean } | null,
  round = 1,
  /** Wolves the bot Seer has found so far (its own results only). */
  seerWolfIds: string[] = []
): { senderId: string; senderName: string; text: string; /** The Seer's word; where the bots' table speaks, the answer to it is the table's own. */ claim?: true }[] {
  const aliveBots = players.filter((p) => p.isBot && p.isAlive);
  if (aliveBots.length === 0) return [];

  const pickOne = <T,>(items: readonly T[]): T =>
    items[Math.floor(Math.random() * items.length)];

  const lines: ReturnType<typeof buildBotDayDiscussionLines> = [];
  const shuffled = [...aliveBots];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  // The living bot Seer speaks only to claim a Wolf it holds: a vouch with no claim behind it is a sentence only the
  // Seer would say, and names it.
  const botSeer = aliveBots.find((p) => p.roleId === 'seer' && !p.hasUsedPower);
  // A Seer holding a living Wolf says who it is (worded so that parseClaim hears it), again each day while he stands.
  const caught = botSeer && players.find((p) => p.isAlive && seerWolfIds.includes(p.id));
  if (botSeer && caught) {
    const n = caught.name;
    lines.push({
      claim: true,
      senderId: botSeer.id,
      senderName: botSeer.name,
      text: pickOne(
        tr(lang, {
          vi: [
            `Tôi nói thật nhé, tôi là Tiên Tri. Tôi soi ${n} rồi, nó là Ma Sói đấy. Hôm nay treo ${n} đi!`,
            `Thôi khỏi giấu: tôi là Tiên Tri, ${n} là Ma Sói. Nghe tôi một lần, treo cổ ${n}.`,
            `Mọi người nghe này, mình là Tiên Tri. ${n} soi ra Sói, đừng để nó thoát hôm nay.`,
          ],
          en: [
            `Listen, I am the Seer. I checked ${n} and ${n} is a Werewolf. Vote ${n} today!`,
            `No point hiding it: I'm the Seer and ${n} is a Werewolf. Hear me once and hang ${n}.`,
            `Everyone, I am the Seer. ${n} came up Wolf, so don't let that one slip today.`,
          ],
        })
      ),
    });
  }

  // Whoever was just named answers for himself first.
  const otherBots = [...shuffled.filter((b) => b.id === caught?.id), ...shuffled.filter((b) => b.id !== botSeer?.id && b.id !== caught?.id)].slice(0, 2);
  otherBots.forEach((bot, idx) => {
    const isBitingWolf = bot.roleId === 'werewolf' || bot.roleId === 'wolf_pup';
    const rawOthers = players.filter((p) => p.isAlive && p.id !== bot.id);
    const safeSuspectPool = rawOthers.filter(
      (p) =>
        p.id !== bot.loverId &&
        (!isBitingWolf || (p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup'))
    );
    const suspectPool = safeSuspectPool.length > 0 ? safeSuspectPool : rawOthers;
    const randomSuspect =
      suspectPool.length > 0 ? pickOne(suspectPool).name : '...';

    let text = '';
    const S = randomSuspect;
    const killedList = killedNames.join(', ');
    if (bot.id === caught?.id) {
      text = pickOne(
        tr(lang, {
          vi: [
            'Ơ, tôi mà là Sói á? Mọi người đừng vội tin, bằng chứng đâu?',
            'Oan quá! Tự dưng chỉ vào tôi, ai biết người kia có phải Tiên Tri thật không?',
            'Không phải tôi nhé. Treo tôi hôm nay là mất một người của làng đấy.',
          ],
          en: [
            'Me, a Werewolf? Don’t buy it so fast. Where is the proof?',
            'That’s unfair! Out of nowhere it’s me? Who says that one is really the Seer?',
            'It isn’t me. Hang me today and the village loses one of its own.',
          ],
        })
      );
    } else if (bot.roleId === 'tanner') {
      text = pickOne(
        tr(lang, {
          vi: [
            'Khoan đã, sao mọi người cứ nhìn chằm chằm vào tôi vậy? Đêm qua tôi ngủ kỹ lắm, đừng đổ oan vô cớ!',
            'Bàn này đoán lung tung quá... tôi chỉ là dân thường thôi, ai nghi thì cứ thử bỏ phiếu đi!',
            'Đừng phí thời gian hỏi tôi nữa, tôi không biết gì đâu — muốn treo cổ ai thì quyết nhanh lên!',
          ],
          en: [
            'Hey, why is everyone staring at me? I slept through the night, stop pointing fingers for nothing!',
            'This village is guessing blindly... I have nothing to prove, suspect me if you want!',
            'Stop wasting time questioning me — pick someone and get it over with already!',
          ],
        })
      );
    } else if (idx === 0) {
      text =
        killedNames.length > 0
          ? pickOne(
              tr(lang, {
                vi: [
                  `Đêm qua ${killedList} đã ngã xuống rồi... Chúng ta hãy chia sẻ manh mối trước khi bỏ phiếu!`,
                  `Mất ${killedList} sớm thế này thật căng thẳng. Có ai để ý dấu hiệu nào bất thường không?`,
                  `${killedList} vừa rời cuộc chơi trong đêm. Mọi người đừng vội dồn phiếu, hãy nghe từng người phân tích đã!`,
                ],
                en: [
                  `We lost ${killedList} last night... Let’s share clues carefully before voting!`,
                  `Losing ${killedList} puts real pressure on the village. Did anyone spot anything unusual?`,
                  `${killedList} fell overnight. Let’s not rush — hear everyone out before locking votes!`,
                ],
              })
            )
          : pickOne(
              tr(lang, {
                vi: [
                  'Đêm qua bình yên, không ai tử trận! Chắc chắn Bảo Vệ đã che chở đúng người hoặc Phù Thủy đã dùng Bình Cứu.',
                  'Đêm qua làng không mất ai — tin tốt đấy, nhưng đừng chủ quan vì bầy Sói vẫn đang ẩn nấp!',
                  'Không có ai chết đêm qua! Có thể có phép cứu người, hoặc bầy Sói vừa va phải Già Làng hay Bán Sói rồi.',
                ],
                en: [
                  'A peaceful night — nobody died! Either the Bodyguard blocked the bite or the Witch used her Heal potion.',
                  'Everyone woke up alive — great news, though the Werewolves are still hiding among us!',
                  'Zero casualties overnight! Someone was saved, or the wolves ran into the Elder or Cursed.',
                ],
              })
            );
    } else if (round <= 1) {
      text = pickOne(
        tr(lang, {
          vi: [
            `Mới sáng ngày đầu tiên, mọi người thấy ai có phản ứng lạ không? ${S}, bạn nghi ngờ ai nhất?`,
            `Ngày 1 chưa có nhiều dữ kiện, mình muốn nghe góc nhìn của ${S} trước khi quyết định.`,
            `Vòng đầu cứ bình tĩnh thăm dò đã — ${S}, theo bạn hôm nay cả làng nên quan sát ai trước?`,
            `Mọi người quanh lửa trại lên tiếng cho sôi nổi nào! ${S}, trực giác của bạn hướng về ai?`,
          ],
          en: [
            `It’s Day 1 — does anyone have an early read? ${S}, who are you watching first?`,
            `Day 1 information is still thin, so I want to hear ${S}’s thoughts before deciding.`,
            `Let’s stay sharp on Round 1 — ${S}, who should we watch first?`,
            `Let’s get everyone talking around the campfire! ${S}, who gives you the strangest vibe?`,
          ],
        })
      );
    } else {
      text = pickOne(
        tr(lang, {
          vi: [
            `Nhìn lại nhịp bỏ phiếu vòng trước, biểu hiện của ${S} khá đáng ngờ, tôi đang nghi người này.`,
            `Càng về sau càng ít người, không thể sai lầm nữa — tôi muốn chất vấn ${S} giải thích rõ góc nhìn của mình.`,
          ],
          en: [
            `Looking back at yesterday’s pattern, I suspect ${S} is hiding something.`,
            `The circle is shrinking and we can’t afford a mistake — I suspect ${S} may be a wolf.`,
          ],
        })
      );
    }
    lines.push({
      senderId: bot.id,
      senderName: bot.name,
      text,
    });
  });

  return lines;
}

/**
 * Computes the exact initial countdown duration for a given Auto-GM night step.
 * Uses a strictly uniform duration across every step (living/dead, human/bot, ghost/alive)
 * so countdown length never leaks hidden role or liveness information.
 */
export function getStepInitialTimerSeconds(
  step: AutoGMNightStep | null,
  _myNightStepIdx = -1,
  currentStepIdxOrConfig: number | CustomTimerConfig = 0,
  _isGhostSpectator = false
): number {
  if (!step) {
    if (typeof currentStepIdxOrConfig === 'object' && currentStepIdxOrConfig) {
      return Math.max(5, currentStepIdxOrConfig.nightActionSec || 20);
    }
    return 20;
  }
  return step.humanDurationSec;
}

export interface PreparedNightStart {
  schedule: AutoGMNightStep[];
  initialStepIndex: number;
  initialTimerSec: number;
  preSimulatedActions: Partial<NightActions>;
  completedBotRoleIds: RoleId[];
}

/**
 * Prepares the start of a Night so that if the human player has an active waking turn tonight,
 * any preceding Bot-only steps in canonical wakeOrder (e.g. Cupid or Werewolves before Witch/Seer)
 * are simulated automatically and the Night opens directly at the human player's interactive turn!
 */
export function prepareNightStartForHuman(
  players: Player[],
  round: number,
  timerConfig: CustomTimerConfig = DEFAULT_TIMER_CONFIG,
  humanPlayerId?: string,
  options: {
    wolfPupFrenzy?: boolean;
    knownWolfIdsByBotSeer?: string[];
    checkedIdsByBotSeer?: string[];
    suspectedIds?: string[];
    brain?: AIMatchBrain | null;
  } = {}
): PreparedNightStart {
  const schedule = buildAutoGMNightSchedule(players, round, timerConfig, humanPlayerId);
  const humanPlayer = humanPlayerId
    ? players.find((p) => p.id === humanPlayerId)
    : players.find((p) => !p.isBot) || players[0];
  const myStepIdx = findHumanNightStepIndex(schedule, humanPlayer, round);
  const isGhostSpectator = Boolean(humanPlayer && !humanPlayer.isAlive);

  if (myStepIdx <= 0) {
    const firstStep = schedule[0] || null;
    return {
      schedule,
      initialStepIndex: 0,
      initialTimerSec: firstStep
        ? getStepInitialTimerSeconds(firstStep, myStepIdx, 0, isGhostSpectator)
        : timerConfig.nightActionSec,
      preSimulatedActions: {},
      completedBotRoleIds: [],
    };
  }

  const preSimulatedActions: Partial<NightActions> = {};
  const completedBotRoleIds: RoleId[] = [];
  const humanId = humanPlayer?.id || 'usr_me';

  for (let i = 0; i < myStepIdx; i++) {
    const step = schedule[i];
    if (!step) continue;
    completedBotRoleIds.push(step.roleId);
    const botAct = computeAutoGMBotNightStepAction(
      step.key,
      players,
      {
        wolfTargetId: preSimulatedActions.wolfTargetId || null,
        secondWolfTargetId: preSimulatedActions.secondWolfTargetId || null,
        guardTargetId: preSimulatedActions.guardTargetId || null,
        hunterTargetId:
          preSimulatedActions.hunterTargetId !== undefined
            ? preSimulatedActions.hunterTargetId
            : undefined,
        witchHealTargetId: preSimulatedActions.witchHealTargetId || null,
        witchPoisonTargetId: preSimulatedActions.witchPoisonTargetId || null,
        seerTargetId: preSimulatedActions.seerTargetId || null,
        cupidLovers: preSimulatedActions.cupidLovers || null,
        doppelgangerTargetId: preSimulatedActions.doppelgangerTargetId || null,
      },
      {
        round,
        wolfPupFrenzy: Boolean(options.wolfPupFrenzy),
        humanPlayerId: humanId,
        knownWolfIdsByBotSeer: options.knownWolfIdsByBotSeer || [],
        checkedIdsByBotSeer: options.checkedIdsByBotSeer || [],
        suspectedIds: options.suspectedIds || [],
        brain: options.brain,
      }
    );
    Object.assign(preSimulatedActions, botAct);
  }

  const humanStep = schedule[myStepIdx];
  return {
    schedule,
    initialStepIndex: myStepIdx,
    initialTimerSec: humanStep ? humanStep.humanDurationSec : timerConfig.nightActionSec,
    preSimulatedActions,
    completedBotRoleIds,
  };
}

/**
 * Maps a night step's confirmed actions into 3D NightSkillCutsceneEvent items
 * (including BOTH witch_heal and witch_poison when Witch uses both in one night).
 * Seer alignment (`seerIsWolf`) is strictly null unless `includeSeerAlignment === true`
 * (authorized ONLY for the Seer themselves after confirming, or dead Ghost spectators).
 */
export function buildNightSkillCutsceneForStep(params: {
  stepKey: NightStepKey;
  players: Player[];
  actions: NightActions;
  round: number;
  wolfPupFrenzy?: boolean;
  includeSeerAlignment?: boolean;
  lang?: Language;
}): NightSkillCutsceneEvent[] {
  const {
    stepKey,
    players,
    actions,
    round,
    wolfPupFrenzy = false,
    includeSeerAlignment = false,
    lang = 'vi',
  } = params;

  const wakingActors = players.filter((p) =>
    isPlayerAwakeForNightStep(p, stepKey, round)
  );
  if (wakingActors.length === 0) return [];
  const actorIds = wakingActors.map((p) => p.id);

  if (stepKey === 'doppelganger' && actions.doppelgangerTargetId) {
    return [
      {
        id: `cutscene_r${round}_doppelganger`,
        kind: 'doppelganger',
        actorIds,
        primaryTargetId: actions.doppelgangerTargetId,
        durationMs: 2200,
        label: tr(lang, {
          vi: '🪞 Nhân Bản Sao Chép',
          en: '🪞 Doppelgänger Copy',
        }),
      },
    ];
  }

  if (
    stepKey === 'cupid' &&
    actions.cupidLovers &&
    actions.cupidLovers[0] &&
    actions.cupidLovers[1] &&
    actions.cupidLovers[0] !== actions.cupidLovers[1]
  ) {
    return [
      {
        id: `cutscene_r${round}_cupid`,
        kind: 'cupid',
        actorIds,
        primaryTargetId: actions.cupidLovers[0],
        secondaryTargetId: actions.cupidLovers[1],
        durationMs: 2400,
        label: tr(lang, {
          vi: '💘 Mũi Tên Cupid',
          en: '💘 Cupid’s Arrow',
        }),
      },
    ];
  }

  if (stepKey === 'bodyguard' && actions.guardTargetId) {
    return [
      {
        id: `cutscene_r${round}_bodyguard`,
        kind: 'bodyguard',
        actorIds,
        primaryTargetId: actions.guardTargetId,
        durationMs: 2200,
        label: tr(lang, {
          vi: '🛡️ Khiên Bảo Vệ',
          en: '🛡️ Bodyguard Shield',
        }),
      },
    ];
  }

  if (stepKey === 'hunter' && actions.hunterTargetId) {
    return [
      {
        id: `cutscene_r${round}_hunter`,
        kind: 'hunter_shot',
        actorIds,
        primaryTargetId: actions.hunterTargetId,
        durationMs: 2200,
        label: lang === 'vi' ? '🎯 Thợ Săn Ghim Đạn' : '🎯 Hunter Night Aim',
      },
    ];
  }

  if (stepKey === 'werewolf' && actions.wolfTargetId) {
    const secondary =
      wolfPupFrenzy &&
      actions.secondWolfTargetId &&
      actions.secondWolfTargetId !== actions.wolfTargetId
        ? actions.secondWolfTargetId
        : null;
    return [
      {
        id: `cutscene_r${round}_werewolf`,
        kind: 'werewolf',
        actorIds,
        primaryTargetId: actions.wolfTargetId,
        secondaryTargetId: secondary,
        durationMs: 2300,
        label: tr(lang, {
          vi: '🐺 Đàn Sói Săn Mồi',
          en: '🐺 Werewolf Hunt',
        }),
      },
    ];
  }

  if (stepKey === 'witch') {
    const events: NightSkillCutsceneEvent[] = [];
    if (actions.witchHealTargetId) {
      events.push({
        id: `cutscene_r${round}_witch_heal`,
        kind: 'witch_heal',
        actorIds,
        primaryTargetId: actions.witchHealTargetId,
        durationMs: 2200,
        label: tr(lang, {
          vi: '💚 Bình Cứu Sống',
          en: '💚 Witch Heal Elixir',
        }),
      });
    }
    if (actions.witchPoisonTargetId) {
      events.push({
        id: `cutscene_r${round}_witch_poison`,
        kind: 'witch_poison',
        actorIds,
        primaryTargetId: actions.witchPoisonTargetId,
        durationMs: 2200,
        label: tr(lang, {
          vi: '🧪 Bình Độc Nửa Đêm',
          en: '🧪 Witch Poison',
        }),
      });
    }
    return events;
  }

  if (stepKey === 'seer' && actions.seerTargetId) {
    const target = players.find((p) => p.id === actions.seerTargetId);
    const seerIsWolf =
      includeSeerAlignment && target
        ? target.roleId === 'werewolf' || target.roleId === 'wolf_pup'
        : null;
    return [
      {
        id: `cutscene_r${round}_seer`,
        kind: 'seer',
        actorIds,
        primaryTargetId: actions.seerTargetId,
        seerIsWolf,
        durationMs: 2200,
        label: tr(lang, {
          vi: '🔮 Tiên Tri Soi Bài',
          en: '🔮 Seer Divination',
        }),
      },
    ];
  }

  return [];
}

export interface GMAnnouncementVictim {
  id: string;
  name: string;
  avatar: string;
  seatNumber: number;
  tag?: string;
}

export interface GMVoteTallyEntry {
  playerId: string;
  name: string;
  avatar: string;
  seatNumber: number;
  votes: number;
  voters?: VoteTallyVoter[];
}

export interface GMAnnouncementData {
  id: string;
  kind: 'dawn' | 'dusk';
  round: number;
  badge: string;
  headline: string;
  gmQuote: string;
  spokenNarration: string;
  chatMessageText: string;
  dayBarSummary: string;
  victims: GMAnnouncementVictim[];
  publicEvents: string[];
  privateNotice: string | null;
  voteBreakdown?: GMVoteTallyEntry[];
  /** Mayor whose ballot weighed x2 (may be dead by the time Dusk is shown); null when nobody's did. */
  votingMayorId?: string | null;
  aliveCount: number;
  totalCount: number;
  ctaLabel: string;
  isHumanDead: boolean;
}

function getSeatNumber(players: Player[], playerId: string): number {
  const idx = players.findIndex((p) => p.id === playerId);
  return idx >= 0 ? idx + 1 : 0;
}

function formatNameList(names: string[], lang: Language): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (lang === 'vi') {
    return `${names.slice(0, -1).join(', ')} và ${names[names.length - 1]}`;
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The dawn board right after a death film: what the film just told its victim is not said twice. */
export function withoutToldReason<T extends { privateNotice: string | null }>(board: T, told: string | null | undefined): T {
  if (!told || !board.privateNotice?.includes(told)) return board;
  return { ...board, privateNotice: board.privateNotice.replace(told, '').replace(/^\n+|\n+$/g, '') || null };
}

/**
 * Builds confidential, single-player GM whispers that ONLY the human player sees at Dawn
 * (mimicking a real-life Game Master silently tapping a player on the shoulder during the night).
 */
export function buildPrivateHumanNightNotice(params: {
  beforePlayers: Player[];
  afterPlayers: Player[];
  humanPlayerId: string;
  round: number;
  lang: Language;
}): string | null {
  const { beforePlayers, afterPlayers, humanPlayerId, round, lang } = params;
  const beforeMe = beforePlayers.find((p) => p.id === humanPlayerId);
  const afterMe = afterPlayers.find((p) => p.id === humanPlayerId);
  if (!beforeMe || !afterMe) return null;

  const notices: string[] = [];

  if (beforeMe.isAlive && !afterMe.isAlive) {
    notices.push(
      lang === 'vi'
        ? '👻 Bạn đã tử trận trong đêm qua! Từ giờ bạn trở thành Hồn Ma — hãy giữ im lặng ở kênh chung và quan sát ván đấu.'
        : '👻 You perished last night! You are now a Ghost — stay silent in public chat and watch the village.'
    );
  }

  if (beforeMe.roleId === 'cursed' && afterMe.roleId === 'werewolf') {
    notices.push(
      lang === 'vi'
        ? '🌓 Mật báo Quản Trò: Đêm qua Sói đã cắn bạn, nhưng dòng máu Bán Sói đã thức tỉnh! Bạn KHÔNG chết và từ Đêm sau sẽ thức dậy cùng đàn Ma Sói.'
        : '🌓 Secret GM note: Wolves bit you last night, awakening your Cursed blood! You survived and will wake with the Werewolf pack next night.'
    );
  }

  if (
    beforeMe.roleId === 'elder' &&
    afterMe.roleId === 'elder' &&
    afterMe.isAlive &&
    (beforeMe.elderLives ?? 2) > (afterMe.elderLives ?? 1)
  ) {
    notices.push(
      lang === 'vi'
        ? '👑 Mật báo Quản Trò: Đêm qua Ma Sói đã tấn công bạn, nhưng nội tại Già Làng đã cứu bạn một mạng! Bạn chỉ còn 1 mạng duy nhất.'
        : '👑 Secret GM note: Werewolves attacked you last night, but your Elder fortitude saved you! You now have 1 life remaining.'
    );
  }

  if (beforeMe.roleId === 'doppelganger' && afterMe.roleId !== 'doppelganger' && afterMe.isAlive) {
    const newRoleName = ROLES[afterMe.roleId].name[lang] || ROLES[afterMe.roleId].name.vi;
    notices.push(
      lang === 'vi'
        ? `🪞 Mật báo Quản Trò: Hình mẫu của bạn đã ngã xuống đêm qua — bạn chính thức kế thừa thân phận ${newRoleName}!`
        : `🪞 Secret GM note: Your role model died last night — you have officially inherited the ${newRoleName} role!`
    );
  }

  if (
    round === 1 &&
    !beforeMe.loverId &&
    afterMe.loverId &&
    afterMe.isAlive &&
    beforeMe.roleId !== 'cupid'
  ) {
    const partner = afterPlayers.find((p) => p.id === afterMe.loverId);
    if (partner) {
      const seat = getSeatNumber(afterPlayers, partner.id);
      notices.push(
        lang === 'vi'
          ? `💘 Mật báo Quản Trò: Đêm qua mũi tên Cupid đã ghép đôi bạn với ${partner.name} (#${seat}). Hai bạn cùng sống, cùng chết!`
          : `💘 Secret GM note: Cupid bound you as Lovers with ${partner.name} (#${seat}). You live and die together!`
      );
    }
  }

  return notices.length > 0 ? notices.join('\n') : null;
}

/** The last sentence of a spoken board, which sends the village on: a board that ends the match drops it. */
const NEXT_STEP_TAIL = / (?:Mời mọi người|Trời đã tối|Let the discussion|Begin your discussion|Close your eyes as)[^!]*\.$/;

/**
 * Builds an authentic, real-life Werewolf Game Master Morning/Dawn Announcement.
 * STRICT ZERO-LEAK RULE:
 * - Announces ONLY public facts: who died (names + seats), or that it was a peaceful night (0 deaths).
 * - NEVER leaks hidden night causes or roles (Werewolf bite, Bodyguard shield, Witch heal/poison,
 *   Seer inspection, Hunter revenge shot at night, Cursed awakening, Elder 2nd life, Cupid pair, Doppelganger copy).
 * - Even if a dying Hunter pulled someone down during the night, Dawn ONLY announces that those players died!
 */
export function buildDawnGMAnnouncement(params: {
  round: number;
  beforePlayers: Player[];
  afterPlayers: Player[];
  nightKilledIds: string[];
  hunterShots?: HunterShotRecord[];
  humanDeathReason?: string | null;
  humanPlayerId: string;
  lang: Language;
  /** Last round somebody was seen to die (0 = never); omitted where no quiet draw applies (the moderator's table). */
  lastDeathRound?: number;
}): GMAnnouncementData {
  const {
    round,
    beforePlayers,
    afterPlayers,
    nightKilledIds,
    hunterShots,
    humanDeathReason,
    humanPlayerId,
    lang,
  } = params;

  const uniqueVictimIds = new Set<string>(nightKilledIds);
  for (const shot of hunterShots || []) {
    uniqueVictimIds.add(shot.targetId);
  }
  // Also catch any player who transitioned from alive -> dead during dawn resolution (e.g., lover of Hunter's target)
  for (const bp of beforePlayers) {
    if (bp.isAlive) {
      const ap = afterPlayers.find((p) => p.id === bp.id);
      if (ap && !ap.isAlive) {
        uniqueVictimIds.add(bp.id);
      }
    }
  }

  const neutralNightDeathTag =
    lang === 'vi' ? '💀 Tử trận đêm qua' : '💀 Fallen last night';

  const victims: GMAnnouncementVictim[] = Array.from(uniqueVictimIds)
    .map((id) => {
      const p = afterPlayers.find((item) => item.id === id) || beforePlayers.find((item) => item.id === id);
      if (!p) return null;
      const seatNumber = getSeatNumber(afterPlayers, p.id);
      return {
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        seatNumber,
        tag: neutralNightDeathTag,
      };
    })
    .filter(Boolean) as GMAnnouncementVictim[];

  // Sort by seatNumber so listing order never leaks primary vs Hunter/Cupid/Witch secondary victims
  victims.sort((a, b) => a.seatNumber - b.seatNumber);

  const aliveCount = afterPlayers.filter((p) => p.isAlive).length;
  const totalCount = afterPlayers.length;
  const afterMe = afterPlayers.find((p) => p.id === humanPlayerId);
  const isHumanDead = Boolean(afterMe && !afterMe.isAlive);

  // STRICT ZERO-LEAK: Night Hunter shots are NEVER disclosed at Dawn — only the plain deaths are announced.
  const publicEvents: string[] = [];

  const victimNameList = formatNameList(
    victims.map((v) => v.name),
    lang
  );
  const victimLabelList = victims.map((v) => `${v.name} (#${v.seatNumber})`).join(', ');

  let badge = '';
  let headline = '';
  let gmQuote = '';
  let spokenNarration = '';
  let chatMessageText = '';
  let dayBarSummary = '';
  let ctaLabel = '';

  if (lang === 'vi') {
    badge = `☀️ QUẢN TRÒ CÔNG BỐ — SÁNG NGÀY ${round}`;
    ctaLabel = '☀️ Đã Rõ — Bắt Đầu Thảo Luận';
    if (victims.length === 0) {
      headline = 'Đêm qua là một đêm bình yên!';
      gmQuote =
        '“Trời đã sáng rồi! Mời cả làng mở mắt dậy. Tin vui cho ngôi làng: đêm qua là một đêm hoàn toàn bình yên, KHÔNG có ai thiệt mạng cả! Mời mọi người bắt đầu thảo luận.”';
      spokenNarration = [NARRATION.dawn, NARRATION.peaceful, survivorsLine(aliveCount), NARRATION.discuss].join(' ');
      chatMessageText = `☀️ [Sáng Ngày ${round}] Trời đã sáng! Đêm qua là một đêm bình yên — KHÔNG có ai tử trận (${aliveCount}/${totalCount} còn sống).`;
      dayBarSummary = 'Đêm qua bình yên — không có ai chết';
    } else if (victims.length === 1) {
      const v = victims[0];
      headline = `Đêm qua, ${v.name} (#${v.seatNumber}) đã thiệt mạng!`;
      gmQuote = `“Trời đã sáng rồi! Mời cả làng mở mắt dậy. Đêm qua thật đáng buồn... ${v.name} (#${v.seatNumber}) đã không qua khỏi! Ngôi làng hiện còn ${aliveCount}/${totalCount} người sống sót. Hãy suy luận tìm ra Ma Sói!”`;
      spokenNarration = [NARRATION.dawn, NAME_LINES.death(v.name), survivorsLine(aliveCount), NARRATION.discuss].join(' ');
      chatMessageText = `☀️ [Sáng Ngày ${round}] Trời đã sáng! Đêm qua ${v.name} (#${v.seatNumber}) đã tử trận (${aliveCount}/${totalCount} còn sống).`;
      dayBarSummary = `💀 Đêm qua: #${v.seatNumber} ${v.name} đã chết`;
    } else {
      headline = `Đêm qua có ${victims.length} người đã ngã xuống!`;
      gmQuote = `“Trời đã sáng rồi! Mời cả làng mở mắt dậy. Một đêm đẫm máu vừa trôi qua... Có tới ${victims.length} người đã thiệt mạng gồm: ${victimLabelList}! Ngôi làng chỉ còn ${aliveCount}/${totalCount} người sống sót.”`;
      const named = victims.map((v, i) => (i ? NAME_LINES.also(v.name) : NAME_LINES.death(v.name)));
      spokenNarration = [NARRATION.dawn, NARRATION.bloody, ...named, survivorsLine(aliveCount), NARRATION.discuss].join(' ');
      chatMessageText = `☀️ [Sáng Ngày ${round}] Trời đã sáng! Đêm qua có ${victims.length} người thiệt mạng: ${victimLabelList} (${aliveCount}/${totalCount} còn sống).`;
      dayBarSummary = `💀 Đêm qua (${victims.length} người chết): ${victimLabelList}`;
    }
  } else {
    badge = `☀️ GAME MASTER DAWN REPORT — DAY ${round}`;
    ctaLabel = '☀️ Got It — Start Discussion';
    if (victims.length === 0) {
      headline = 'It was a peaceful night — Nobody died!';
      gmQuote = `“Dawn has broken! Everyone, open your eyes. Good news for the village: last night was peaceful — nobody died! (${aliveCount}/${totalCount} alive). Let the discussion begin.”`;
      spokenNarration = `Dawn has broken! Everyone, open your eyes. Good news, last night was peaceful and nobody died. ${aliveCount} ${aliveCount === 1 ? 'villager remains' : 'villagers remain'} alive. Let the discussion begin.`;
      chatMessageText = `☀️ [Day ${round} Dawn] Dawn breaks! Last night was peaceful — 0 deaths (${aliveCount}/${totalCount} alive).`;
      dayBarSummary = 'Peaceful night — 0 deaths';
    } else if (victims.length === 1) {
      const v = victims[0];
      headline = `${v.name} (#${v.seatNumber}) perished last night!`;
      gmQuote = `“Dawn has broken! Everyone, open your eyes. Sadly, ${v.name} (#${v.seatNumber}) did not survive the night! ${aliveCount}/${totalCount} still alive. Discuss and find the Werewolves!”`;
      spokenNarration = `Dawn has broken! Everyone, open your eyes. Sadly, ${v.name} did not survive the night. ${aliveCount} ${aliveCount === 1 ? 'villager remains' : 'villagers remain'} alive. Begin your discussion.`;
      chatMessageText = `☀️ [Day ${round} Dawn] Dawn breaks! ${v.name} (#${v.seatNumber}) perished last night (${aliveCount}/${totalCount} alive).`;
      dayBarSummary = `💀 Last night: #${v.seatNumber} ${v.name} died`;
    } else {
      headline = `A bloody night — ${victims.length} villagers perished!`;
      gmQuote = `“Dawn has broken! Everyone, open your eyes. A grim night has passed — ${victims.length} villagers fell: ${victimLabelList}! Only ${aliveCount}/${totalCount} remain alive.”`;
      spokenNarration = `Dawn has broken! Everyone, open your eyes. A grim night has passed, and ${victims.length} villagers perished: ${victimNameList}. Only ${aliveCount} ${aliveCount === 1 ? 'villager remains' : 'villagers remain'} alive.`;
      chatMessageText = `☀️ [Day ${round} Dawn] Dawn breaks! ${victims.length} perished last night: ${victimLabelList} (${aliveCount}/${totalCount} alive).`;
      dayBarSummary = `💀 Last night (${victims.length} dead): ${victimLabelList}`;
    }
  }

  if (checkWinCondition(afterPlayers).isOver) spokenNarration = spokenNarration.replace(NEXT_STEP_TAIL, '');

  // Two quiet days behind and a quiet night: say what today decides (not on a dawn that already ends the match).
  if (params.lastDeathRound !== undefined && !victims.length && round - params.lastDeathRound >= QUIET_DRAW_ROUNDS && !checkWinCondition(afterPlayers).isOver) {
    const warning = tr(lang, { vi: NARRATION.quietDawn, en: 'If nobody dies today, the match is a draw.' });
    publicEvents.push(warning);
    spokenNarration = `${spokenNarration} ${warning}`;
  }

  if (publicEvents.length > 0) {
    chatMessageText = `${chatMessageText} ${publicEvents.join(' ')}`;
  }

  const basePrivateNotice = buildPrivateHumanNightNotice({
    beforePlayers,
    afterPlayers,
    humanPlayerId,
    round,
    lang,
  });
  const privateNotice =
    isHumanDead && humanDeathReason
      ? [
          humanDeathReason,
          tr(lang, {
            vi: '👻 Bạn đã thành Hồn Ma — toàn bộ vai trò trong làng đã được mở khóa để bạn theo dõi (chat & mic phòng chính bị khóa; dùng chat Hồn Ma).',
            en: '👻 You are now a Ghost — all village roles are unlocked for spectating (main-room chat & mic locked; use the Ghost chat).',
          }),
        ].join('\n')
      : basePrivateNotice;

  return {
    id: `gm_dawn_${round}_${Date.now()}`,
    kind: 'dawn',
    round,
    badge,
    headline,
    gmQuote,
    spokenNarration,
    chatMessageText,
    dayBarSummary,
    victims,
    publicEvents,
    privateNotice,
    aliveCount,
    totalCount,
    ctaLabel,
    isHumanDead,
  };
}

/**
 * Dusk rows as shown to players: the Mayor's ballot weighs x2 (same numbers as the headline) plus the Campfire abstain row.
 * `votes` in each row is already weighted: views must not add the Mayor's bonus again.
 */
export function enrichDuskAnnouncementVotes(
  announcement: GMAnnouncementData,
  allVotes: VoteRecord[],
  beforePlayers: Player[],
  currentMayorId: string | null,
  curLang: Language
): GMAnnouncementData {
  const tally = tallyVotesWithMayor(allVotes, currentMayorId);
  const playerVotesOnly = allVotes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID);
  const weightedEntries = buildVoteTallyEntries(beforePlayers, playerVotesOnly).map((entry) => ({
    ...entry,
    votes: tally.counts[entry.playerId] ?? entry.votes,
  }));
  if (tally.abstainCount > 0) {
    const abstainVoters = tally.abstainerIds
      .map((id) => {
        const idx = beforePlayers.findIndex((p) => p.id === id);
        if (idx < 0) return null;
        return {
          id: beforePlayers[idx].id,
          name: beforePlayers[idx].name,
          avatar: beforePlayers[idx].avatar,
          seatNumber: idx + 1,
        };
      })
      .filter(
        (v): v is { id: string; name: string; avatar: string; seatNumber: number } =>
          Boolean(v)
      );
    weightedEntries.push({
      playerId: CAMPFIRE_ABSTAIN_ID,
      name: UI_TEXT[curLang].campfireAbstain,
      avatar: '🔥',
      seatNumber: 0,
      votes: tally.abstainCount,
      voters: abstainVoters,
    });
  }
  weightedEntries.sort((a, b) => b.votes - a.votes || a.seatNumber - b.seatNumber);
  // The chat line was written before the blank row existed (Solo tallies only votes on people): write its detail again.
  const doubled = doubleVoterId(allVotes, announcement.votingMayorId ?? currentMayorId);
  let { chatMessageText } = announcement;
  if (tally.abstainCount > 0) {
    const events = announcement.publicEvents.length ? ` ${announcement.publicEvents.join(' ')}` : '';
    const sentence = chatMessageText.split(' 🗳️')[0];
    const detail = voteSummary(weightedEntries, doubled);
    chatMessageText = `${sentence.endsWith(events) ? sentence.slice(0, sentence.length - events.length) : sentence} ${tr(curLang, BALLOTS)} ${detail}.${events}`;
  }
  return { ...announcement, chatMessageText, voteBreakdown: weightedEntries, votingMayorId: doubled };
}

const votesEn = (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`;

/**
 * Builds an authentic, real-life Werewolf Game Master Dusk/Vote Verdict Announcement
 * right after Day Voting concludes and before the village falls asleep for the next Night.
 */
export function buildDuskGMAnnouncement(params: {
  round: number;
  beforePlayers: Player[];
  afterPlayers: Player[];
  lynchedVictim: Player | null;
  voteCounts: Record<string, number>;
  votes?: VoteRecord[];
  isTie: boolean;
  /** Blank votes matched or beat everyone, so nobody hangs: say that instead of "no verdict". */
  blankWins?: boolean;
  elderLynchedPenalty?: boolean;
  humanPlayerId: string;
  lang: Language;
  /** As at dawn. */
  lastDeathRound?: number;
}): GMAnnouncementData {
  const {
    round,
    beforePlayers,
    afterPlayers,
    lynchedVictim,
    voteCounts,
    votes,
    isTie,
    blankWins,
    elderLynchedPenalty,
    humanPlayerId,
    lang,
  } = params;

  const nextRound = round + 1;
  const aliveCount = afterPlayers.filter((p) => p.isAlive).length;
  const totalCount = afterPlayers.length;
  const afterMe = afterPlayers.find((p) => p.id === humanPlayerId);
  const isHumanDead = Boolean(afterMe && !afterMe.isAlive);

  const voteBreakdown: GMVoteTallyEntry[] =
    votes && votes.length > 0
      ? buildVoteTallyEntries(beforePlayers, votes)
      : Object.entries(voteCounts)
          .filter(([, count]) => count > 0)
          .map(([playerId, count]) => {
            const p = beforePlayers.find((item) => item.id === playerId);
            return {
              playerId,
              name: p?.name || playerId,
              avatar: p?.avatar || '👤',
              seatNumber: getSeatNumber(beforePlayers, playerId),
              votes: count,
              voters: [],
            };
          })
          .sort((a, b) => b.votes - a.votes || a.seatNumber - b.seatNumber);

  const victims: GMAnnouncementVictim[] = [];
  const publicEvents: string[] = [];

  for (const bp of beforePlayers) {
    if (!bp.isAlive) continue;
    const ap = afterPlayers.find((item) => item.id === bp.id);
    if (ap && !ap.isAlive) {
      const seatNumber = getSeatNumber(afterPlayers, ap.id);
      let tag: string;
      if (lynchedVictim && ap.id === lynchedVictim.id) {
        const vCnt = voteCounts[ap.id] || 0;
        tag =
          lang === 'vi'
            ? `⚖️ Bị treo cổ (${vCnt} phiếu)`
            : `⚖️ Executed (${votesEn(vCnt)})`;
      } else {
        // Strict Werewolf zero-leak rule: never announce Cupid/Lover as the cause of death publicly
        tag = lang === 'vi' ? '💀 Đã tử trận' : '💀 Eliminated';
      }
      victims.push({
        id: ap.id,
        name: ap.name,
        avatar: ap.avatar,
        seatNumber,
        tag,
      });
    }
  }

  if (elderLynchedPenalty) {
    publicEvents.push(
      tr(lang, {
        vi: '⚠️ Cảnh báo từ Quản Trò: Dân làng đã treo cổ nhầm Già Làng! Toàn bộ quyền năng đặc biệt của phe Dân Làng bị phong ấn!',
        en: '⚠️ GM Warning: The village executed the Elder! All Villager special powers are now sealed!',
      })
    );
  }

  let badge = '';
  let headline = '';
  let gmQuote = '';
  let spokenNarration = '';
  let chatMessageText = '';
  let ctaLabel = '';

  badge = tr(lang, {
    vi: `⚖️ QUẢN TRÒ CÔNG BỐ BIỂU QUYẾT — NGÀY ${round}`,
    en: `⚖️ GAME MASTER VOTE VERDICT — DAY ${round}`,
  });
  ctaLabel = tr(lang, {
    vi: `🌙 Đi Ngủ (Đêm ${nextRound})`,
    en: `🌙 Village Sleeps (Night ${nextRound})`,
  });
  if (isTie) {
    headline = tr(lang, {
      vi: 'Hòa phiếu — Không ai bị treo cổ hôm nay!',
      en: 'Tied Vote — Nobody was executed today!',
    });
    gmQuote = tr(lang, {
      vi: `“Hết giờ bỏ phiếu! Số phiếu bầu hòa nhau nên hôm nay KHÔNG có ai bị đưa lên giá treo cổ. Trời đã tối, mời cả làng nhắm mắt đi ngủ, bước vào Đêm thứ ${nextRound}!”`,
      en: `“Voting is closed! The vote is tied, so nobody is sent to the gallows today. Dusk falls — everyone close your eyes for Night ${nextRound}!”`,
    });
    spokenNarration = tr(lang, {
      vi: [NARRATION.voteOver, NARRATION.tie, NARRATION.sleep].join(' '),
      en: `Voting is closed! The vote is tied, so nobody is executed today. Close your eyes as Night ${nextRound} begins.`,
    });
    chatMessageText = tr(lang, {
      vi: `⚖️ [Hoàng Hôn Ngày ${round}] Biểu quyết hòa phiếu! Không ai bị treo cổ hôm nay. Chuẩn bị bước vào Đêm ${nextRound}.`,
      en: `⚖️ [Day ${round} Dusk] Vote tied! Nobody was executed today. Preparing for Night ${nextRound}.`,
    });
  } else if (!lynchedVictim) {
    headline = tr(lang, blankWins
      ? { vi: 'Không ai hơn phiếu trắng, không treo ai', en: 'Nobody beat the blank votes, no hanging' }
      : { vi: 'Không đủ phiếu — Không ai bị treo cổ hôm nay!', en: 'No verdict — Nobody was executed today!' });
    gmQuote = tr(lang, {
      vi: `“Hết giờ bỏ phiếu! Cả làng chưa thống nhất được kẻ nào đáng tội nên hôm nay KHÔNG có ai bị treo cổ. Trời đã tối, bước vào Đêm thứ ${nextRound}!”`,
      en: `“Voting is closed! The village could not agree on anyone, so nobody is sent to the gallows today. Dusk falls — everyone close your eyes for Night ${nextRound}!”`,
    });
    spokenNarration = tr(lang, {
      vi: [NARRATION.voteOver, NARRATION.noHanging, NARRATION.sleep].join(' '),
      en: `Voting is closed! Nobody is executed today. Close your eyes as Night ${nextRound} begins.`,
    });
    chatMessageText = tr(lang, {
      vi: `⚖️ [Hoàng Hôn Ngày ${round}] ${blankWins ? 'Không ai hơn phiếu trắng, không treo ai.' : 'Không đủ phiếu! Không ai bị treo cổ hôm nay.'} Chuẩn bị bước vào Đêm ${nextRound}.`,
      en: `⚖️ [Day ${round} Dusk] ${blankWins ? 'Nobody beat the blank votes, no hanging.' : 'No verdict! Nobody was executed today.'} Preparing for Night ${nextRound}.`,
    });
  } else {
    const seat = getSeatNumber(beforePlayers, lynchedVictim.id);
    const count = voteCounts[lynchedVictim.id] || 0;
    const name = lynchedVictim.name;
    headline = tr(lang, {
      vi: `${name} (#${seat}) bị treo cổ với ${count} phiếu!`,
      en: `${name} (#${seat}) was executed with ${votesEn(count)}!`,
    });
    gmQuote = tr(lang, {
      vi: `“Hết giờ bỏ phiếu! Với ${count} phiếu bầu cao nhất, cả làng đã quyết định đưa ${name} (#${seat}) lên giá treo cổ! Màn đêm thứ ${nextRound} đang buông xuống, mời mọi người đi ngủ.”`,
      en: `“Voting is closed! With ${votesEn(count)}, the village sends ${name} (#${seat}) to the gallows! ${aliveCount}/${totalCount} remain alive as Night ${nextRound} falls.”`,
    });
    spokenNarration = tr(lang, {
      vi: [NARRATION.voteOver, NAME_LINES.hanged(name), survivorsLine(aliveCount), NARRATION.sleep].join(' '),
      en: `Voting is closed! With ${votesEn(count)}, ${name} has been executed by the village. Close your eyes as Night ${nextRound} begins.`,
    });
    chatMessageText = tr(lang, {
      vi: `⚖️ [Hoàng Hôn Ngày ${round}] ${name} (#${seat}) nhận nhiều phiếu nhất (${count} phiếu) và bị treo cổ!`,
      en: `⚖️ [Day ${round} Dusk] ${name} (#${seat}) received the most votes (${count}) and was executed!`,
    });
  }

  if (checkWinCondition(afterPlayers, lynchedVictim?.id).isOver) spokenNarration = spokenNarration.replace(NEXT_STEP_TAIL, '');

  const quiet = params.lastDeathRound === undefined || victims.length ? 0 : round - params.lastDeathRound;
  if (quiet >= QUIET_DRAW_ROUNDS) {
    // No night follows: nothing may send the village to sleep.
    const end = tr(lang, { vi: NARRATION.draw, en: 'Three days and nights in a row without a death: the match is a draw.' });
    const nobody = tr(lang, { vi: 'Không ai bị treo cổ hôm nay.', en: 'Nobody was executed today.' });
    spokenNarration = `${tr(lang, { vi: NARRATION.voteOver, en: 'Voting is closed!' })} ${tr(lang, { vi: NARRATION.noHanging, en: nobody })} ${end}`;
    gmQuote = `“${spokenNarration}”`;
    chatMessageText = `⚖️ [${tr(lang, { vi: 'Hoàng Hôn Ngày', en: 'Dusk, Day' })} ${round}] ${nobody} ${end}`;
  } else if (quiet === QUIET_DRAW_ROUNDS - 1) {
    const warning = tr(lang, {
      vi: NARRATION.quietDusk,
      en: 'Two days and nights in a row without a death. One more and the match is a draw.',
    });
    publicEvents.push(warning);
    spokenNarration = `${spokenNarration} ${warning}`;
  }

  const doubled = doubleVoterId(votes ?? [], beforePlayers.find((p) => p.isMayor)?.id);
  const voterSummaryText = voteSummary(voteBreakdown, doubled);
  if (voterSummaryText) {
    chatMessageText = `${chatMessageText} ${tr(lang, BALLOTS)} ${voterSummaryText}.`;
  }

  if (publicEvents.length > 0) {
    chatMessageText = `${chatMessageText} ${publicEvents.join(' ')}`;
  }

  const beforeMe = beforePlayers.find((p) => p.id === humanPlayerId);
  let privateNotice: string | null = null;
  if (beforeMe?.isAlive && isHumanDead && lynchedVictim && lynchedVictim.id !== humanPlayerId) {
    // only the Lover link drags a second person down by day
    privateNotice = tr(lang, {
      vi: '👻 Tình nhân của bạn bị treo cổ, bạn chết theo. Từ giờ bạn là Hồn Ma — hãy giữ im lặng ở kênh chung và quan sát cuộc chơi.',
      en: '👻 Your Lover was executed and you died with them. You are now a Ghost — stay silent in public chat and watch the match.',
    });
  } else if (beforeMe?.isAlive && isHumanDead) {
    privateNotice =
      tr(lang, {
        vi: '👻 Bạn đã bị loại tại pháp trường! Từ giờ bạn là Hồn Ma — hãy giữ im lặng ở kênh chung và quan sát cuộc chơi.',
        en: '👻 You were eliminated at the gallows! You are now a Ghost — stay silent in public chat and watch the match.',
      });
  } else if (beforeMe?.roleId === 'doppelganger' && afterMe && afterMe.roleId !== 'doppelganger' && afterMe.isAlive) {
    const newRoleName = ROLES[afterMe.roleId].name[lang] || ROLES[afterMe.roleId].name.vi;
    privateNotice =
      tr(lang, {
        vi: `🪞 Mật báo Quản Trò: Hình mẫu của bạn vừa qua đời — bạn chính thức kế thừa thân phận ${newRoleName}!`,
        en: `🪞 Secret GM note: Your role model just died — you have inherited the ${newRoleName} role!`,
      });
  }

  return {
    id: `gm_dusk_${round}_${Date.now()}`,
    kind: 'dusk',
    round,
    badge,
    headline,
    gmQuote,
    spokenNarration,
    chatMessageText,
    // The notebook timeline reads this: everyone who fell today (a lover follows the hanged), never the cause.
    dayBarSummary: [
      headline,
      ...victims
        .filter((v) => v.id !== lynchedVictim?.id)
        .map((v) => tr(lang, { vi: `${v.name} (#${v.seatNumber}) cũng đã chết.`, en: `${v.name} (#${v.seatNumber}) died too.` })),
    ].join(' '),
    victims,
    publicEvents,
    privateNotice,
    voteBreakdown,
    votingMayorId: doubled,
    aliveCount,
    totalCount,
    ctaLabel,
    isHumanDead,
  };
}

/**
 * Determines whether the phase/step should automatically advance when the countdown timer reaches 0.
 * - Never auto-advance while a Game Master Announcement (Dawn/Dusk briefing) is on screen.
 * - At 0s during Night, ALWAYS auto-advance even when the human player is awake (unselected Hunter -> null, other roles skip).
 * - At 0s during Day Voting, auto-cast Campfire Abstain for any unvoted living player and tally votes cleanly.
 */
export function shouldAutoAdvanceOnTimerZero(params: {
  shellState: 'title' | 'playing' | 'paused' | 'gameover' | 'gm_host' | 'gm_player';
  phase: Phase;
  showOnboardingTour: boolean;
  isPlayerAwakeAtNight: boolean;
  isHumanAlive: boolean;
  hasHumanVoted: boolean;
  hasActiveGMAnnouncement?: boolean;
}): boolean {
  if (
    params.shellState !== 'playing' ||
    params.showOnboardingTour ||
    params.hasActiveGMAnnouncement ||
    params.phase === 'game_over' ||
    params.phase === 'lobby'
  ) {
    return false;
  }

  if (params.phase === 'night') {
    return true;
  }

  if (params.phase === 'day_voting') {
    return true;
  }

  return true;
}

/**
 * Resolves the Hunter's night target when a human Hunter's night step times out at 0s.
 * If the human Hunter did not pick a target (`undefined`), returns explicit `null` ("Không ghim")
 * so no bot fallback can mark on their behalf.
 */
export function resolveHunterTimeoutTarget(
  stepKey: NightStepKey | null | undefined,
  isHumanHunterAwake: boolean,
  currentHunterTargetId: string | null | undefined
): string | null | undefined {
  if (stepKey === 'hunter' && isHumanHunterAwake && currentHunterTargetId === undefined) {
    return null;
  }
  return currentHunterTargetId;
}

/**
 * Determines which end-of-night short-film cinematic (if any) may legally play ONLY AFTER
 * all night actions (Werewolf, Bodyguard, Witch Heal/Poison, Elder 2-lives, Cursed, Cupid, Hunter)
 * have been fully resolved.
 *
 * RULES & ANTI-LEAK GUARANTEES:
 * 1. NEVER called during the wolf target-selection step — only after night ends.
 * 2. If a Werewolf's chosen target was saved (Bodyguard, Witch Heal, Elder 1st life, Cursed conversion),
 *    NO kill cinematic triggers at all — prevents leaking wolf identity or that the target was bitten & saved!
 * 3. If the human player is a living Werewolf/Wolf Pup AND their bitten target ACTUALLY DIED from the wolf bite,
 *    plays the dramatic 'wolf_kill' short-film cinematic targeting that confirmed dead victim.
 * 4. If the human player themselves ACTUALLY DIED tonight, they are now a Ghost (Chat & Mic strictly locked),
 *    so there is NO need to hide the truth from them: reveal exact cause of death, killer name & role!
 * 5. If the human player is alive and NOT a Werewolf, returns `null` so living villagers deduce everything
 *    strictly during Day discussion without seeing how any bot died.
 */
export function determineEndOfNightCinematic(params: {
  beforeHuman: Player;
  beforePlayers?: Player[];
  afterPlayers: Player[];
  nightResult: NightResult;
  lang: Language;
}): NightDeathCinematicState | null {
  const { beforeHuman, beforePlayers = [], afterPlayers, nightResult, lang } = params;
  const afterHuman = afterPlayers.find((p) => p.id === beforeHuman.id);
  const humanDiedTonight = Boolean(beforeHuman.isAlive && afterHuman && !afterHuman.isAlive);

  // Case A: Human player themselves actually perished tonight -> Now a Ghost (Chat/Mic locked), so reveal FULL death cause & killer!
  if (humanDiedTonight) {
    const myDetail = (nightResult.killedDetails ?? []).find((d) => d.playerId === beforeHuman.id);

    if (myDetail) {
      const causeType = myDetail.causeType ?? 'werewolf';
      const killerName = myDetail.killerName ?? null;
      const linkedLoverName = myDetail.linkedLoverName ?? null;
      let reasonText = myDetail.logicExplanation;

      // First line: who did what. Second line (when the data names someone): the culprit, so it never reads as a victim list.
      const culprit = (label: Record<Language, string>, name: string | null) => (name ? `\n${tr(lang, label)}: ${name}` : '');
      if (causeType === 'witch_poison') {
        reasonText =
          tr(lang, { vi: 'Đêm qua, Phù Thủy đã hạ độc bạn.', en: 'Last night the Witch poisoned you.' }) +
          culprit({ vi: 'Thủ phạm', en: 'Culprit' }, killerName);
      } else if (causeType === 'cupid_lover') {
        reasonText =
          tr(lang, { vi: 'Người yêu của bạn chết đêm qua nên bạn chết theo.', en: 'Your lover died last night, so you died with them.' }) +
          culprit({ vi: 'Người yêu', en: 'Lover' }, linkedLoverName);
      } else if (causeType === 'hunter_shot') {
        reasonText =
          tr(lang, { vi: 'Đêm qua, Thợ Săn gục ngã và bắn bạn theo.', en: 'Last night the Hunter fell and shot you on the way down.' }) +
          culprit({ vi: 'Thủ phạm', en: 'Culprit' }, killerName);
      } else if (causeType === 'werewolf') {
        // The pack bites as one and the victim is now a ghost who sees everything: name the whole pack, never a single wolf.
        const pack = beforePlayers
          .filter((p) => p.isAlive && p.id !== beforeHuman.id && (p.roleId === 'werewolf' || p.roleId === 'wolf_pup'))
          .map((p) => p.name);
        reasonText =
          tr(lang, { vi: 'Đêm qua, bầy Sói đã cắn bạn.', en: 'Last night the wolf pack bit you.' }) +
          culprit({ vi: 'Thủ phạm', en: 'Culprit' }, pack.length > 0 ? pack.join(', ') : killerName);
      }

      return {
        mode: 'victim_death',
        revealKiller: true,
        victimId: beforeHuman.id,
        victimName: beforeHuman.name,
        causeType,
        killerId: myDetail.killerId ?? null,
        killerName,
        killerRoleId: myDetail.killerRoleId ?? null,
        linkedLoverId: myDetail.linkedLoverId ?? null,
        linkedLoverName,
        reasonText,
      };
    }

    const hunterShotOnHuman = (nightResult.hunterShots ?? []).find(
      (s) => s.targetId === beforeHuman.id
    );
    if (hunterShotOnHuman) {
      const hunterObj =
        beforePlayers.find((p) => p.id === hunterShotOnHuman.hunterId) ||
        afterPlayers.find((p) => p.id === hunterShotOnHuman.hunterId);
      const hunterName = hunterObj?.name || 'Thợ Săn';
      const hunterSeat = getSeatNumber(afterPlayers, hunterShotOnHuman.hunterId);
      return {
        mode: 'victim_death',
        revealKiller: true,
        victimId: beforeHuman.id,
        victimName: beforeHuman.name,
        causeType: 'hunter_shot',
        killerId: hunterObj?.id ?? hunterShotOnHuman.hunterId,
        killerName: hunterName,
        killerRoleId: 'hunter',
        linkedLoverId: null,
        linkedLoverName: null,
        reasonText: tr(lang, {
          vi: `Đêm qua, Thợ Săn gục ngã và bắn bạn theo.\nThủ phạm: ${hunterName} (#${hunterSeat})`,
          en: `Last night the Hunter fell and shot you on the way down.\nCulprit: ${hunterName} (#${hunterSeat})`,
        }),
      };
    }

    // No recorded cause: never guess a killer (the first living wolf is not necessarily the one who bit), stay neutral.
    return {
      mode: 'victim_death',
      revealKiller: false,
      victimId: beforeHuman.id,
      victimName: beforeHuman.name,
      causeType: 'unknown',
      killerId: null,
      killerName: null,
      killerRoleId: null,
      linkedLoverId: null,
      linkedLoverName: null,
      reasonText: tr(lang, {
        vi: 'Đêm qua, bạn đã chết trước khi trời sáng.',
        en: 'You died last night, before dawn.',
      }),
    };
  }

  // Case B: Living human Werewolf/Wolf Pup whose bitten target ACTUALLY DIED (NOT guarded/healed/elder/cursed!)
  const isHumanWolf =
    Boolean(afterHuman?.isAlive) &&
    (beforeHuman.roleId === 'werewolf' || beforeHuman.roleId === 'wolf_pup');

  if (isHumanWolf) {
    const confirmedWolfVictim = (nightResult.killedDetails ?? []).find((d) => {
      if (d.causeType !== 'werewolf') return false;
      const afterVictim = afterPlayers.find((p) => p.id === d.playerId);
      return Boolean(afterVictim && !afterVictim.isAlive);
    });

    if (confirmedWolfVictim) {
      return {
        mode: 'wolf_kill',
        revealKiller: true,
        victimId: confirmedWolfVictim.playerId,
        victimName: confirmedWolfVictim.name,
        causeType: 'werewolf',
        killerId: beforeHuman.id,
        killerName: beforeHuman.name,
        killerRoleId: beforeHuman.roleId,
        linkedLoverId: null,
        linkedLoverName: null,
        reasonText:
          lang === 'vi'
            ? `Đêm đã tàn — con mồi ${confirmedWolfVictim.name} không nhận được phép màu nào và đã gục ngã dưới nanh vuốt của bầy Sói!`
            : `As night ends, ${confirmedWolfVictim.name} got no miracle and fell to the wolves!`,
      };
    }
  }

  return null;
}




