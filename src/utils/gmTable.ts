// What Home needs to know about a moderator's table. It loads with the app, so it imports types and the name pool only:
// the Game Master screens themselves stay in their lazy chunk.
import { isVillageName } from '../game/villageNames';
import type { DayStage } from '../components/gm/GmDay';
import type { GMDeckMode, GMPlayerSeat } from '../server/gmRooms';
import type { MatchStory } from '../game/matchStory';
import type { Language, NightActions, NightResult, Player, RoleId } from '../types/game';

/** The room tapped in the lobby's list, handed to the card screen. */
export const GM_PICK_KEY = 'werewolf_gm_pick';

/** Tells one listed room from another now that the list names no code. */
export const gmRoomOwner = (room: { hostName?: string; openMin?: number }, vi: boolean) =>
  room.hostName || (vi ? `Phòng mở ${room.openMin ?? 0} phút` : `Open ${room.openMin ?? 0} min`);

/** All 20 seats a moderator's table can have are taken: nothing to ask for. */
export const isFullGmRoom = (room: { claimedCount: number }) => room.claimedCount >= 20;

export interface GMUndoSnapshot {
  label: string;
  players: Player[];
  roundNumber: number;
  currentPhase: 'night' | 'day';
  nightStep: number;
  wolfPupFrenzy: boolean;
  elderSealActive: boolean;
  nightActions: NightActions;
  lastNightSummary: string[];
  lastNightResult: NightResult | null;
  timerSeconds: number;
  clockRan?: boolean;
  /** Absent in snapshots stored by an older build. */
  story?: MatchStory;
  heirTold?: string;
}

export const GM_GAME_KEY = (code: string) => `gm_host_game_${code}`;

export interface GMStoredGame {
  players: Player[];
  seats: GMPlayerSeat[];
  roundNumber: number;
  currentPhase: 'night' | 'day';
  isGameStarted: boolean;
  deckMode?: GMDeckMode;
  nightActions: NightActions;
  undoStack: GMUndoSnapshot[];
  gameResult: { isOver: boolean; winner: string | null; reason: string; mvp?: string } | null;
  // Optional: games stored by an older build do not have them.
  nightStep?: number;
  wolfPupFrenzy?: boolean;
  elderSealActive?: boolean;
  lastNightSummary?: string[];
  lastNightResult?: NightResult | null;
  dayStage?: DayStage;
  lynchCascadeBanner?: string | null;
  timerSeconds?: number;
  timerRunning?: boolean;
  discussSec?: number;
  votes?: string[];
  story?: MatchStory;
  /** History row of the running game. */
  gameId?: string;
  rolesView?: 'intro' | 'lookup' | null;
  /** Real cards: the roles in the box, never by seat. */
  deck?: RoleId[];
  /** The moderator changed the suggested deck. */
  deckEdited?: boolean;
  /** Seats that had no role when the match started: Night 1 finds them out. */
  blind?: string[];
  heirTold?: string;
  rolePool?: RoleId[];
  /** The moderator covered the screen. */
  covered?: boolean;
  /** "New match" was pressed and the server has not answered for it. */
  resetOwed?: boolean;
  /** Every seat id this table has had. */
  knownSeats?: string[];
  clockRan?: boolean;
}

export function loadStoredGMGame(code: string): GMStoredGame | null {
  try {
    const raw = sessionStorage.getItem(GM_GAME_KEY(code));
    const g = raw ? (JSON.parse(raw) as GMStoredGame) : null;
    return Array.isArray(g?.seats) && Array.isArray(g.players) ? g : null;
  } catch {
    return null;
  }
}

/** The short mark Home shows for a table worth going back to, or null when nothing would be lost. */
export function heldGMTable(code: string, lang: Language): string | null {
  const g = loadStoredGMGame(code);
  if (!g) return null;
  if (g.isGameStarted) return `${g.currentPhase === 'night' ? (lang === 'vi' ? 'Đêm' : 'Night') : lang === 'vi' ? 'Ngày' : 'Day'} ${g.roundNumber}`;
  const joined = g.seats.filter((s) => s.claimedByUserId).length;
  const typed = g.seats.some((s) => !isVillageName(s.name));
  return joined || typed ? `${joined}/${g.seats.length}` : null;
}
