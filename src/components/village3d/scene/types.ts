import type * as THREE from 'three';
import type * as React from 'react';
import type { Language, NightDeathCinematicState, NightSkillCutsceneEvent, Phase, Player, PropType, ThrownPropEvent, VoteRecord } from '../../../types/game';
import type { AgrouEmoteEvent, AgrouMapBiome } from '../../../game/agrouMechanics';
import type { CameraViewPreset, EnvObstacle, RingFraming } from '../../../game/fpvCamera';
import type { RemotePoseSmootherState } from '../../../game/remotePoseSmoothing';
import type { RealtimePlayerPose } from '../../../server/realtimeRooms';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { SceneState } from './useSceneState';

export interface WerewolfVillage3DProps {
  players: Player[];
  userPlayerId: string;
  phase: Phase;
  /** The vote is over though the phase has not moved: the flat fallback offers no ballot. */
  votingClosed?: boolean;
  /** Public night/day number; drives the blood moon. */
  round?: number;
  lang: Language;
  isTitleScreen: boolean;
  isPlayerAwakeAtNight: boolean;
  freeLook360: boolean;
  moveVector: { x: number; z: number };
  thrownProps: ThrownPropEvent[];
  selectedTargetId: string | null;
  secondaryTargetId?: string | null;
  cupidLovers?: [string, string] | null;
  votesMap: Record<string, number>;
  votes?: VoteRecord[];
  activeSpeakers: string[];
  /** Those of the speakers heard on the pack's link: lit in the pack's colour (Wolves' machines only). */
  packSpeakers?: string[];
  revealAllRoles?: boolean;
  cameraPreset: CameraViewPreset;
  /** Counts the player's picks: the same view picked again resets the camera. */
  cameraPickSeq?: number;
  activePropTool?: PropType | null;
  fpvLookTurnRate?: number;
  mapBiome?: AgrouMapBiome;
  /** Read once when the WebGL renderer is created; the parent remounts the scene (key) to apply a change. */
  graphicsQuality?: 'auto' | 'low' | 'high';
  mayorId?: string | null;
  emoteEvents?: AgrouEmoteEvent[];
  deathCinematic?: NightDeathCinematicState | null;
  activeNightScene?: NightSkillCutsceneEvent | null;
  wakingActorIds?: string[];
  returnToSeatTrigger?: number;
  returnToSeatSeq?: number;
  jumpTriggerSeq?: number;
  ghostVerticalRate?: number;
  allowTitleOrbit?: boolean;
  /** A dusk poster is open: who it says just died (none if already seen). The scene stays in daylight until it closes. */
  verdictIds?: readonly string[] | null;
  /** Set on the result screen only: who won, so the camera can find them. */
  gameWinner?: string | null;
  /** The beat before the result: the open lotuses leave for the moon. */
  /** The beat after the last death: up with the lanterns, then the way down. */
  farewell?: 'sky' | 'down' | false;
  isUiOverlayOpen?: boolean;
  remotePlayerPosesRef?: React.MutableRefObject<Record<string, RealtimePlayerPose>>;
  onLocalPlayerPose?: (pose: Omit<RealtimePlayerPose, 'userId' | 'updatedAt'>) => void;
  onAimedPlayerChange?: (playerId: string | null) => void;
  onAimedCampfireChange?: (aimed: boolean) => void;
  onAimedOwnSeatChange?: (aimed: boolean) => void;
  onRoamingStateChange?: (isRoaming: boolean) => void;
  onReturnToSeat?: () => void;
  onSelectPlayer: (playerId: string) => void;
  onVoteCampfireAbstain?: () => void;
  onSelectCampfire?: () => void;
  /** No WebGL: the 2D village is up, so camera controls mean nothing. */
  onFlatChange?: (flat: boolean) => void;
}

export const MAX_SEATS = 20;

export interface RemoteSmootherPair {
  living: RemotePoseSmootherState;
  ghost: RemotePoseSmootherState;
}

/** Long-lived handles of one mounted scene. */
export interface SeatRig {
  seats: AgrouSeatVisual[];
  remoteSmoothers: RemoteSmootherPair[];
  poseSeen: Map<string, { updatedAt: number; seenAt: number }>;
}

/** Everything the frame loop derives once per frame and hands to each block. */
export interface Frame {
  st: SceneState;
  dt: number;
  simDt: number;
  elapsedTotal: number;
  shake: number;
  activePlayers: Player[];
  count: number;
  me: Player | undefined;
  activeDeathCinematic: NightDeathCinematicState | null;
  isNightBlindfolded: boolean;
  /** The wolf pack's night scene, while this viewer is shown it. */
  bite: NightSkillCutsceneEvent | null;
  /** The camera of the farewell, while it plays. */
  farewell: { pos: THREE.Vector3; look: THREE.Vector3 } | null;
  activeBiomeKey: AgrouMapBiome;
  isDay: boolean;
  isVotingPhase: boolean;
  latestVoteByVoter: Map<string, string>;
  radius: number;
  viewportAspect: number;
  framing: RingFraming;
  reducedMotion: boolean;
  isFirstPerson: boolean;
  isThirdPerson: boolean;
  isDirectLook: boolean;
  isUserGhost: boolean;
  canTitleOrbit: boolean;
  hasKeyMove: boolean;
  stickMag: number;
  isAnalogSprint: boolean;
  isSprinting: boolean;
  isLivingSprinting: boolean;
  isCrouching: boolean;
  inputX: number;
  inputZ: number;
  hasMoveInput: boolean;
  targetFov: number;
  canUserRoamAlive: boolean;
  staticEnvObstacles: readonly EnvObstacle[];
  mySeatNow: AgrouSeatVisual | null;
}

/** Per-seat values that stay fixed while one seat is processed. */
export interface SeatSlot {
  i: number;
  seat: AgrouSeatVisual;
  p: Player;
  isMe: boolean;
  angle: number;
  hx: number;
  hz: number;
  isDeathVictim: boolean;
  isDeathKiller: boolean;
  inwardX: number;
  inwardZ: number;
  prevPosX: number;
  prevPosZ: number;
  prevWalkPhase: number;
}

/** Result of the movement step, consumed by the animation, ghost and broadcast steps. */
export interface SeatMotion {
  moveSpeedRatio: number;
  landedThisFrame: boolean;
  splashedThisFrame: boolean;
  localSupportY: number;
  localWaterY: number | null;
  cinRenderPos: { x: number; y: number; z: number } | null;
  isRemoteRoaming: boolean;
  remotePose: RealtimePlayerPose | null;
}

