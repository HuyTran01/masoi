import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { NightDeathCinematicState, NightSkillCutsceneEvent, PropType, VoteRecord } from '../../../types/game';
import type { AgrouEmoteEvent, AgrouMapBiome } from '../../../game/agrouMechanics';
import { computeCampfireCircleRadius, computeDefaultFpvYawFromSeatAngle, isDirectLookCameraPreset, seatAngle } from '../../../game/fpvCamera';
import type { RealtimePlayerPose } from '../../../server/realtimeRooms';
import type { WerewolfVillage3DProps } from './types';

export type SceneInputs = Omit<WerewolfVillage3DProps, 'lang' | 'graphicsQuality'> & {
  votes: VoteRecord[];
  activePropTool: PropType | null;
  fpvLookTurnRate: number;
  mapBiome: AgrouMapBiome;
  mayorId: string | null;
  emoteEvents: AgrouEmoteEvent[];
  deathCinematic: NightDeathCinematicState | null;
  activeNightScene: NightSkillCutsceneEvent | null;
  wakingActorIds: string[];
  returnToSeatTrigger: number;
  returnToSeatSeq: number;
  jumpTriggerSeq: number;
  ghostVerticalRate: number;
  allowTitleOrbit: boolean;
  isUiOverlayOpen: boolean;
};

function initialSceneState(input: SceneInputs) {
  const { players, userPlayerId, phase, round, isTitleScreen, isPlayerAwakeAtNight, freeLook360, moveVector,
    thrownProps, selectedTargetId, secondaryTargetId, cupidLovers, votesMap, votes, activeSpeakers,
    revealAllRoles, cameraPreset, activePropTool, fpvLookTurnRate, mapBiome, mayorId, emoteEvents,
    deathCinematic, activeNightScene, wakingActorIds, returnToSeatTrigger, returnToSeatSeq, jumpTriggerSeq,
    ghostVerticalRate, allowTitleOrbit, gameWinner, farewell, verdictIds, isUiOverlayOpen, remotePlayerPosesRef, onLocalPlayerPose,
    onPointerLockChange, onFreeLookChange, onAimedPlayerChange, onAimedCampfireChange, onAimedOwnSeatChange,
    onRoamingStateChange, onReturnToSeat, onSelectPlayer, onVoteCampfireAbstain, onSelectCampfire } = input;
  return {
    players,
    userPlayerId,
    phase,
    round,
    isTitleScreen,
    isPlayerAwakeAtNight,
    freeLook360,
    moveVector,
    thrownProps,
    selectedTargetId,
    secondaryTargetId,
    cupidLovers,
    votesMap,
    votes,
    activeSpeakers,
    revealAllRoles,
    cameraPreset,
    activePropTool,
    fpvLookTurnRate,
    mapBiome,
    mayorId,
    emoteEvents,
    deathCinematic,
    activeNightScene,
    wakingActorIds,
    needsDawnReset: false,
    returnToSeatTrigger,
    returnToSeatSeq,
    jumpTriggerSeq,
    ghostVerticalRate,
    allowTitleOrbit,
    gameWinner,
    farewell,
    verdictIds,
    isUiOverlayOpen,
    remotePlayerPosesRef,
    onLocalPlayerPose,
    lastPoseSentAt: 0,
    lastSentPose: null as Omit<RealtimePlayerPose, 'userId' | 'updatedAt'> | null,
    onPointerLockChange,
    onFreeLookChange,
    onAimedPlayerChange,
    onAimedCampfireChange,
    onAimedOwnSeatChange,
    onRoamingStateChange,
    onReturnToSeat,
    onSelectPlayer,
    onVoteCampfireAbstain,
    onSelectCampfire,
    hoveredPlayerId: null as string | null,
    hoveredCampfire: false,
    hoveredOwnSeat: false,
    aimedPlayerId: null as string | null,
    lastReportedAimedId: null as string | null,
    aimedCampfire: false,
    lastReportedAimedCampfire: false,
    aimedOwnSeat: false,
    lastReportedAimedOwnSeat: false,
    lastReportedRoaming: false,
    trauma: 0,
    hitstop: 0,
    // 360° Camera Orbit State (Lower cinematic Agrou angle!)
    azimuthAngle: 0,
    polarAngle: 0.279,
    cameraDist: 1, // zoom factor on the fitted ring distance
    refitCamera: false,
    isDraggingOrbit: false,
    hasUserDraggedTitle: false,
    isPointerLocked: false,
    releasePointerLockFlag: false,
    // First-Person & Third-Person Direct-Look State
    fpvYaw: Math.PI,
    fpvPitch: -0.04,
    fpvThrowSwingTimer: 0,
    snapCameraImmediate: false,
    resetDirectLookAnchor: true,
    // Open-World Roaming, Jump/Sprint/Crouch & Mouse Gaze Tracking
    userRoamX: 0,
    userRoamZ: 4,
    isUserRoaming: false,
    dashTargetPos: null as THREE.Vector3 | null,
    jumpQueued: false,
    crouchToggled: false,
    mouseWorldLookPoint: new THREE.Vector3(0, 1.35, 0),
    hasMouseLook: false,
    deathCinematicElapsed: 0,
    // Active Keyboard WASD + Movement Modifiers state
    keysPressed: new Set<string>(),
    debugScenarioOverride: null as {
      phase?: 'night' | 'day_discussion' | 'day_voting';
      deadIndices?: number[];
      biome?: AgrouMapBiome;
    } | null,
  };
}

export type SceneState = ReturnType<typeof initialSceneState>;

/** Mutable ref holding latest props so the 60Hz WebGL loop never tears down on React state changes. */
export function useSceneState(input: SceneInputs, canvasElemRef: RefObject<HTMLCanvasElement | null>) {
  const { players, userPlayerId, phase, round, isTitleScreen, isPlayerAwakeAtNight, freeLook360, moveVector,
    thrownProps, selectedTargetId, secondaryTargetId, cupidLovers, votesMap, votes, activeSpeakers,
    revealAllRoles, cameraPreset, activePropTool, fpvLookTurnRate, mapBiome, mayorId, emoteEvents,
    deathCinematic, activeNightScene, wakingActorIds, returnToSeatTrigger, returnToSeatSeq, jumpTriggerSeq,
    ghostVerticalRate, allowTitleOrbit, gameWinner, farewell, verdictIds, isUiOverlayOpen, remotePlayerPosesRef, onLocalPlayerPose,
    onPointerLockChange, onFreeLookChange, onAimedPlayerChange, onAimedCampfireChange, onAimedOwnSeatChange,
    onRoamingStateChange, onReturnToSeat, onSelectPlayer, onVoteCampfireAbstain, onSelectCampfire } = input;
  const stateRef = useRef<SceneState>(null as unknown as SceneState);
  stateRef.current ??= initialSceneState(input);

  useEffect(() => {
    const prevSelected = stateRef.current.selectedTargetId;
    const prevPhase = stateRef.current.phase;
    const prevPreset = stateRef.current.cameraPreset;
    const prevDeath = stateRef.current.deathCinematic;
    const prevReturnTrigger = stateRef.current.returnToSeatTrigger;
    const prevReturnSeq = stateRef.current.returnToSeatSeq;
    const prevJumpSeq = stateRef.current.jumpTriggerSeq;
    const prevFreeLook = stateRef.current.freeLook360;
    const prevUiOpen = stateRef.current.isUiOverlayOpen;
    const prevTitleScreen = stateRef.current.isTitleScreen;
    const prevAllowTitleOrbit = stateRef.current.allowTitleOrbit;
    const prevUserPlayerId = stateRef.current.userPlayerId;
    const dbg = stateRef.current.debugScenarioOverride;
    const deadSet = dbg ? new Set(dbg.deadIndices ?? [0, 3]) : null;
    stateRef.current = {
      ...stateRef.current,
      players: deadSet
        ? players.map((p, idx) => ({ ...p, isAlive: !deadSet.has(idx) }))
        : players,
      userPlayerId,
      // the night (and its blindfold) waits behind the dusk poster: the same on every machine
      phase: dbg?.phase ?? (verdictIds ? 'day_voting' : phase),
      round,
      isTitleScreen: dbg ? false : isTitleScreen,
      isPlayerAwakeAtNight: dbg || verdictIds ? true : isPlayerAwakeAtNight,
      freeLook360,
      moveVector,
      thrownProps,
      selectedTargetId,
      secondaryTargetId,
      cupidLovers,
      votesMap,
      votes,
      activeSpeakers,
      revealAllRoles,
      cameraPreset,
      activePropTool,
      fpvLookTurnRate,
      mapBiome: dbg?.biome ?? mapBiome,
      mayorId,
      emoteEvents,
      deathCinematic: dbg ? null : deathCinematic,
      activeNightScene,
      wakingActorIds,
      returnToSeatTrigger,
      returnToSeatSeq,
      jumpTriggerSeq,
      ghostVerticalRate,
      allowTitleOrbit,
      gameWinner,
      farewell,
      verdictIds,
      isUiOverlayOpen,
      remotePlayerPosesRef,
      onLocalPlayerPose,
      onPointerLockChange,
      onFreeLookChange,
      onAimedPlayerChange,
      onAimedCampfireChange,
      onAimedOwnSeatChange,
      onRoamingStateChange,
      onReturnToSeat,
      onSelectPlayer,
      onVoteCampfireAbstain,
      onSelectCampfire,
    };

    if (
      (!freeLook360 && prevFreeLook) ||
      (isUiOverlayOpen && !prevUiOpen) ||
      isTitleScreen ||
      Boolean(deathCinematic)
    ) {
      stateRef.current.releasePointerLockFlag = true;
    }

    const canTitleOrbitNow = isTitleScreen && Boolean(allowTitleOrbit);
    if (isUiOverlayOpen && !prevUiOpen && !canTitleOrbitNow) {
      stateRef.current.keysPressed.clear();
      stateRef.current.isDraggingOrbit = false;
      if (canvasElemRef.current) {
        canvasElemRef.current.style.cursor = '';
      }
    }

    if (!allowTitleOrbit && prevAllowTitleOrbit) {
      stateRef.current.hasUserDraggedTitle = false;
      stateRef.current.isDraggingOrbit = false;
      if (canvasElemRef.current) {
        canvasElemRef.current.style.cursor = '';
      }
    }

    if (prevTitleScreen && !isTitleScreen) {
      stateRef.current.hasUserDraggedTitle = false;
      stateRef.current.azimuthAngle = 0;
      stateRef.current.polarAngle = 0.36;
      stateRef.current.cameraDist = 1;
      stateRef.current.refitCamera = true;
    }

    if (deathCinematic && deathCinematic !== prevDeath) {
      stateRef.current.deathCinematicElapsed = 0;
      stateRef.current.trauma = Math.min(1, stateRef.current.trauma + 0.65);
    }

    if (cameraPreset !== prevPreset) {
      stateRef.current.snapCameraImmediate = true;
      if (cameraPreset === 'overhead') {
        stateRef.current.polarAngle = 1.12;
        stateRef.current.cameraDist = 1;
        stateRef.current.refitCamera = true;
      } else if (cameraPreset === 'dramatic') {
        stateRef.current.polarAngle = 0.192;
        stateRef.current.cameraDist = 1;
        stateRef.current.refitCamera = true;
      } else if (cameraPreset === 'campfire' || cameraPreset === 'orbit') {
        stateRef.current.polarAngle = 0.36;
        stateRef.current.cameraDist = 1;
        stateRef.current.refitCamera = true;
      }
    }

    if (
      jumpTriggerSeq > 0 &&
      jumpTriggerSeq !== prevJumpSeq &&
      !isTitleScreen &&
      !isUiOverlayOpen &&
      phase === 'day_discussion'
    ) {
      const meP = players.find((p) => p.id === userPlayerId);
      if (meP?.isAlive) {
        stateRef.current.jumpQueued = true;
        stateRef.current.isUserRoaming = true;
      }
    }

    const triggeredReturnSeq =
      returnToSeatSeq > 0 &&
      returnToSeatSeq !== prevReturnSeq &&
      !isTitleScreen &&
      !isUiOverlayOpen;
    if (returnToSeatTrigger !== prevReturnTrigger || triggeredReturnSeq) {
      const meIdx = players.findIndex((p) => p.id === userPlayerId);
      const meP = meIdx !== -1 ? players[meIdx] : null;
      if (triggeredReturnSeq && meP && !meP.isAlive) {
        const count = Math.max(1, players.length);
        const circleR = computeCampfireCircleRadius(count);
        const myAngle = seatAngle(meIdx, count);
        stateRef.current.dashTargetPos = new THREE.Vector3(
          Math.cos(myAngle) * circleR,
          0,
          Math.sin(myAngle) * circleR
        );
      } else {
        stateRef.current.isUserRoaming = false;
        stateRef.current.dashTargetPos = null;
        stateRef.current.crouchToggled = false;
        if (isDirectLookCameraPreset(cameraPreset)) {
          stateRef.current.resetDirectLookAnchor = true;
        }
      }
    }

    if (
      isDirectLookCameraPreset(cameraPreset) &&
      (!isDirectLookCameraPreset(prevPreset) ||
        userPlayerId !== prevUserPlayerId ||
        (prevTitleScreen && !isTitleScreen))
    ) {
      const meIdx = Math.max(0, players.findIndex((p) => p.id === userPlayerId));
      const count = Math.max(1, players.length);
      const myAngle = seatAngle(meIdx, count);
      stateRef.current.fpvYaw = computeDefaultFpvYawFromSeatAngle(myAngle);
      stateRef.current.fpvPitch = cameraPreset === 'third_person' ? -0.1 : -0.04;
      stateRef.current.resetDirectLookAnchor = true;
      stateRef.current.snapCameraImmediate = true;
    }

    if (phase !== prevPhase || isTitleScreen) {
      stateRef.current.isUserRoaming = false;
      stateRef.current.dashTargetPos = null;
      stateRef.current.crouchToggled = false;
      if (prevPhase === 'night' && phase === 'day_discussion') {
        stateRef.current.needsDawnReset = true;
      }
      if (phase !== prevPhase && isDirectLookCameraPreset(cameraPreset)) {
        stateRef.current.resetDirectLookAnchor = true;
      }
    }

    if (selectedTargetId && selectedTargetId !== prevSelected) {
      stateRef.current.trauma = Math.min(1, stateRef.current.trauma + 0.3);
      stateRef.current.hitstop = 0.035;
    }
    if (phase !== prevPhase) {
      stateRef.current.trauma = Math.min(1, stateRef.current.trauma + 0.38);
    }
  }, [
    players,
    userPlayerId,
    phase,
    round,
    isTitleScreen,
    isPlayerAwakeAtNight,
    freeLook360,
    moveVector,
    thrownProps,
    selectedTargetId,
    secondaryTargetId,
    cupidLovers,
    votesMap,
    votes,
    activeSpeakers,
    revealAllRoles,
    cameraPreset,
    activePropTool,
    fpvLookTurnRate,
    mapBiome,
    mayorId,
    emoteEvents,
    deathCinematic,
    activeNightScene,
    wakingActorIds,
    returnToSeatTrigger,
    returnToSeatSeq,
    jumpTriggerSeq,
    ghostVerticalRate,
    allowTitleOrbit,
    gameWinner,
    farewell,
    verdictIds,
    isUiOverlayOpen,
    remotePlayerPosesRef,
    onLocalPlayerPose,
    onPointerLockChange,
    onFreeLookChange,
    onAimedPlayerChange,
    onAimedCampfireChange,
    onAimedOwnSeatChange,
    onRoamingStateChange,
    onReturnToSeat,
    onSelectPlayer,
    onVoteCampfireAbstain,
    onSelectCampfire,
  ]);

  return stateRef;
}
