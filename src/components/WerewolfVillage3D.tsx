import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Village2DFallback } from './Village2DFallback';
import { CAMPFIRE_ABSTAIN_ID, type AgrouMapBiome } from '../game/agrouMechanics';
import {
  computeCampfireCircleRadius,
} from '../game/fpvCamera';
import { createRemotePoseSmootherState } from '../game/remotePoseSmoothing';
import { sound } from '../utils/sound';
import { buildAgrouEnvironment } from './village3d/buildAgrouEnvironment';
import { buildAgrouAdventurerPool } from './village3d/buildAgrouAdventurer';
import { createNightActionDirector } from './village3d/nightActionDirector';
import { MAX_SEATS, type Frame, type SeatRig, type WerewolfVillage3DProps } from './village3d/scene/types';
import { useSceneState } from './village3d/scene/useSceneState';
import { createSceneLights, createSceneRenderer, updateSkyAndLights } from './village3d/scene/renderer';
import { createLightBlender, resolveLightState } from './village3d/lightState';
import { sampleTerrainHeight } from './village3d/buildAgrouEnvironment';
import { createMoon } from './village3d/moon';
import { dinhEaveTip } from './village3d/buildSanDinhMap';
import { createEnvReflections } from './village3d/envReflection';
import { didPlayerWin } from '../game/rules';
import { celebrate, stageWinners, stelePoint } from './village3d/camera/victory';
import { createDawnGlance } from './village3d/characters/dawnGlance';
import { isEmptySeat, takeSeat } from './village3d/characters/lobbySeat';
import { createCoverReader, createRingFramer } from './village3d/camera/framing';
import { createFpvRig } from './village3d/camera/fpvRig';
import { createInputControls } from './village3d/camera/inputControls';
import { installVillageDebugHooks } from './village3d/camera/debugHooks';
import { collectObstacles, readMoveInput } from './village3d/camera/moveInput';
import { moveSeat } from './village3d/camera/moveSeat';
import { broadcastLocalPose } from './village3d/camera/poseBroadcast';
import { createCameraRig } from './village3d/camera/cameraRig';
import { setupSeat } from './village3d/characters/setupSeat';
import { placeSeat } from './village3d/characters/placeSeat';
import { animateSeat } from './village3d/characters/animateSeat';
import { updateSeatRings, updateWolfMarkers } from './village3d/characters/seatMarkers';
import { updateGhostSeat } from './village3d/characters/ghostSeat';
import { createSurfaceVfx } from './village3d/effects/surfaceVfx';
import { createDeathVfx } from './village3d/effects/deathVfx';
import { createVerdictStrings } from './village3d/effects/verdictStrings';
import { cordLayout, createLotusString, farewellShot, type CordLayout } from './village3d/effects/lotusString';
import { createThrownProps } from './village3d/effects/thrownProps';
import { updateFootsteps } from './village3d/effects/footsteps';
import { Nameplates } from './village3d/labels/Nameplates';
import { projectLabels } from './village3d/labels/projectLabels';

const NO_PACK: string[] = [];

export const WerewolfVillage3D: React.FC<WerewolfVillage3DProps> = ({
  players,
  userPlayerId,
  phase,
  votingClosed,
  round = 1,
  lang,
  isTitleScreen,
  isPlayerAwakeAtNight,
  freeLook360,
  moveVector,
  thrownProps,
  selectedTargetId,
  secondaryTargetId,
  cupidLovers,
  votesMap,
  votes = [],
  activeSpeakers,
  packSpeakers = NO_PACK,
  revealAllRoles,
  cameraPreset,
  cameraPickSeq = 0,
  activePropTool = null,
  fpvLookTurnRate = 0,
  mapBiome = 'san_dinh',
  graphicsQuality = 'auto',
  mayorId = null,
  emoteEvents = [],
  deathCinematic = null,
  activeNightScene = null,
  wakingActorIds = [],
  returnToSeatTrigger = 0,
  returnToSeatSeq = 0,
  jumpTriggerSeq = 0,
  ghostVerticalRate = 0,
  allowTitleOrbit = false,
  gameWinner = null,
  farewell = false,
  verdictIds = null,
  isUiOverlayOpen = false,
  remotePlayerPosesRef,
  onLocalPlayerPose,
  onAimedPlayerChange,
  onAimedCampfireChange,
  onAimedOwnSeatChange,
  onRoamingStateChange,
  onReturnToSeat,
  onSelectPlayer,
  onVoteCampfireAbstain,
  onSelectCampfire,
  onFlatChange,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const canvasElemRef = useRef<HTMLCanvasElement | null>(null);
  const labelContainerRef = useRef<HTMLDivElement>(null);
  const farewellNamesRef = useRef<HTMLDivElement>(null);
  const labelElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const processedPropsRef = useRef<Set<string>>(new Set());
  const processedEmotesRef = useRef<Set<string>>(new Set());
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [sceneEpoch, setSceneEpoch] = useState(0); // bumped to rebuild after a lost WebGL context
  const lostAtRef = useRef(0);

  useEffect(() => onFlatChange?.(webglUnavailable), [webglUnavailable, onFlatChange]);

  const stateRef = useSceneState(
    {
      players, userPlayerId, phase, round, isTitleScreen, isPlayerAwakeAtNight, freeLook360, moveVector, thrownProps,
      selectedTargetId, secondaryTargetId, cupidLovers, votesMap, votes, activeSpeakers, packSpeakers, revealAllRoles,
      cameraPreset, cameraPickSeq, activePropTool, fpvLookTurnRate, mapBiome, mayorId, emoteEvents, deathCinematic,
      activeNightScene, wakingActorIds, returnToSeatTrigger, returnToSeatSeq, jumpTriggerSeq,
      ghostVerticalRate, allowTitleOrbit, gameWinner, farewell, verdictIds, isUiOverlayOpen, remotePlayerPosesRef, onLocalPlayerPose,
      onAimedPlayerChange, onAimedCampfireChange, onAimedOwnSeatChange,
      onRoamingStateChange, onReturnToSeat, onSelectPlayer, onVoteCampfireAbstain, onSelectCampfire,
    },
    canvasElemRef
  );

  useEffect(() => {
    if (webglUnavailable) return; // context lost: no loop, no listeners
    const container = mountRef.current;
    if (!container) return;
    const poseSeen = new Map<string, { updatedAt: number; seenAt: number }>();

    const initialBiome = stateRef.current.mapBiome || 'san_dinh';
    const world = createSceneRenderer(container, graphicsQuality, initialBiome, () => {
      // Safari takes the context of a page left in the background, again and again: flat only if it dies at once.
      // (Date.now: Safari's performance.now() stands still while the phone sleeps.)
      if (Date.now() - lostAtRef.current < 10_000) return setWebglUnavailable(true);
      lostAtRef.current = Date.now();
      window.setTimeout(() => setSceneEpoch((n) => n + 1), 1000);
    });
    if (!world) return;
    const { renderer, scene, camera, isSoftwareGl, isLowQuality } = world;
    canvasElemRef.current = renderer.domElement;

    const fpv = createFpvRig(camera);
    const lights = createSceneLights(scene, initialBiome, isSoftwareGl);

    // 5. Build Modular Agrou Environment, Night Action Director & Seated Adventurer Pool
    const clickables: THREE.Object3D[] = [];
    const envHandle = buildAgrouEnvironment(
      scene,
      clickables,
      initialBiome,
      isSoftwareGl,
      graphicsQuality === 'high' ? 'high' : isLowQuality ? 'low' : 'normal'
    );
    const adventurerPool = buildAgrouAdventurerPool(
      scene,
      clickables,
      MAX_SEATS,
      isSoftwareGl,
      graphicsQuality === 'high' ? 'high' : isLowQuality ? 'low' : 'normal'
    );
    const seats = adventurerPool.seats;
    const remoteSmoothers = Array.from({ length: MAX_SEATS }, () => ({
      living: createRemotePoseSmootherState(),
      ghost: createRemotePoseSmootherState(),
    }));
    const nightDirector = createNightActionDirector(scene);
    const rig: SeatRig = { seats, remoteSmoothers, poseSeen };

    const moon = createMoon(scene, isLowQuality);
    const titleMoonAnchor = dinhEaveTip().add(new THREE.Vector3(0, 2.6, 0));
    const blendLight = createLightBlender();
    let envBiome: AgrouMapBiome | null = null;
    let envRefl: ReturnType<typeof createEnvReflections> | null = null;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lastPhase = stateRef.current.phase;
    let prevPhase: typeof lastPhase | null = null;
    let phaseStartedAt = 0;
    const surfaceVfx = createSurfaceVfx(scene);
    const deathVfx = createDeathVfx(scene);
    const verdictStrings = createVerdictStrings(scene);
    const lotus = createLotusString(scene, (x, z) => sampleTerrainHeight(x, z, stateRef.current.mapBiome || 'san_dinh'), farewellNamesRef.current);
    let cord: CordLayout = { slots: [], cords: [], bottom: 0 };
    let cordKey = '';
    let farewellAt: number | null = null;
    const moonAt = new THREE.Vector3();
    const graveOf = (i: number, out: THREE.Vector3) => {
      const home = seats[i].homePos;
      const p = stelePoint(home);
      return out.set(p.x, home.y + 0.5, p.z);
    };
    const thrown = createThrownProps(scene, camera, seats, processedPropsRef);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const input = createInputControls(stateRef, renderer, camera, seats, clickables);
    const cameraRig = createCameraRig(camera, fpv);
    const ringFramer = createRingFramer();
    const dawnGlance = createDawnGlance(scene);
    const readCover = createCoverReader();
    installVillageDebugHooks(stateRef, camera, seats, lotus.born);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width: w, height: h } = entry.contentRect;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          renderer.render(scene, camera);
        }
      }
    });
    resizeObserver.observe(container);

    // 9. Software-WebGL Paced Loop & 60fps Simulation
    let lastFrameTime = performance.now();
    let frameId = 0;
    let elapsedTotal = 0;
    let lastLabelSync = 0;

    function afterDraw(cb: () => void) {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || gl.isContextLost?.() || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 90);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (gl.isContextLost?.()) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 85);
          }
        };
        frameId = window.setTimeout(poll, 8);
      } catch {
        frameId = window.setTimeout(cb, 90);
      }
    }

    function tick() {
      const nowPerf = performance.now();
      const rawDt = (nowPerf - lastFrameTime) / 1000;
      lastFrameTime = nowPerf;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      const st = stateRef.current;

      if (st.hitstop > 0) {
        st.hitstop = Math.max(0, st.hitstop - dt);
      }
      const simDt = st.hitstop > 0 ? dt * 0.15 : dt;
      elapsedTotal += simDt;

      st.trauma = reducedMotion ? 0 : Math.max(0, st.trauma - dt * 1.8);
      const shake = st.trauma * st.trauma;

      const activePlayers = st.players;
      const count = activePlayers.length;
      const me = activePlayers.find((p) => p.id === st.userPlayerId);
      const activeDeathCinematic = !st.isTitleScreen ? st.deathCinematic : null;
      const isNightBlindfolded =
        !st.isTitleScreen &&
        !activeDeathCinematic &&
        st.phase === 'night' &&
        Boolean(me?.isAlive) &&
        !st.isPlayerAwakeAtNight;

      const bite =
        st.activeNightScene?.kind === 'werewolf' && st.phase === 'night' && !st.isTitleScreen && !activeDeathCinematic && !isNightBlindfolded
          ? st.activeNightScene
          : null;

      const activeBiomeKey: AgrouMapBiome = st.mapBiome || 'san_dinh';
      // Title/Home scene is lit as a warm campfire dusk (night lighting) so the fire pit glows on the cast; in-match lighting is unchanged.
      const isDay =
        !activeDeathCinematic &&
        !st.isTitleScreen &&
        (st.phase === 'day_discussion' || st.phase === 'day_voting');
      const isVotingPhase = st.phase === 'day_voting' && !st.isTitleScreen;
      const isAbstaining = st.selectedTargetId === CAMPFIRE_ABSTAIN_ID;

      if (st.phase !== lastPhase) {
        prevPhase = lastPhase;
        lastPhase = st.phase;
        phaseStartedAt = elapsedTotal;
      }
      const light = blendLight(
        resolveLightState({
          phase: st.farewell === 'sky' ? 'night' : st.phase, // they leave into a night sky
          round: st.round ?? 1,
          isTitleScreen: st.isTitleScreen,
          isBlindfolded: isNightBlindfolded,
          isDeathCinematic: Boolean(activeDeathCinematic),
          mapBiome: activeBiomeKey,
          sincePhase: elapsedTotal - phaseStartedAt,
          prevPhase,
          reducedMotion,
        }),
        dt,
        reducedMotion
      );
      const ringRadius = computeCampfireCircleRadius(count);
      const victimIdx = activeDeathCinematic ? activePlayers.findIndex((p) => p.id === activeDeathCinematic.victimId) : -1;
      updateSkyAndLights(light, renderer, scene, lights, {
        low: isLowQuality,
        radius: ringRadius,
        victimPos: victimIdx >= 0 ? seats[victimIdx].homePos : null,
      });
      if (!isSoftwareGl) {
        if (envBiome !== activeBiomeKey) {
          envRefl?.dispose();
          envBiome = activeBiomeKey;
          envRefl = createEnvReflections(renderer, activeBiomeKey, isLowQuality);
        }
        scene.environment = envRefl!.textureFor(light.name);
      }

      // Update Procedural Agrou Environment (Terrain, Sky Dome, River, Redwoods, Campfire, Fireflies/Embers)
      envHandle.update({
        biomeKey: activeBiomeKey,
        isDay: light.isDay,
        light,
        ringRadius,
        reducedMotion,
        isNightBlindfolded,
        isTitleScreen: st.isTitleScreen,
        isVotingPhase,
        isAbstaining,
        hoveredCampfire: st.hoveredCampfire,
        elapsed: elapsedTotal,
        simDt,
        dt,
        isSoftwareGl,
        isPortrait: (container && container.clientHeight > 0 ? container.clientWidth / container.clientHeight : window.innerWidth / Math.max(1, window.innerHeight)) < 0.75,
      });

      // Trigger New 3D Agrou Campfire Emotes
      for (const emEv of st.emoteEvents) {
        if (!processedEmotesRef.current.has(emEv.id)) {
          processedEmotesRef.current.add(emEv.id);
          const seatIdx = activePlayers.findIndex((p) => p.id === emEv.playerId);
          if (seatIdx !== -1 && seats[seatIdx]) {
            seats[seatIdx].emoteType = emEv.emote;
            seats[seatIdx].emoteTimer = 3.6;
          }
        }
      }

      if (st.needsDawnReset) {
        st.needsDawnReset = false;
        nightDirector.hardResetSeats(seats);
      }

      thrown.update({ st, simDt, elapsedTotal, activePlayers, activeDeathCinematic });

      // Compute Latest Vote Lookup Map so Seated Adventurers Physically Point at Their Suspect!
      const latestVoteByVoter = new Map<string, string>();
      for (const v of st.votes) {
        if (v.voterId && v.targetId) latestVoteByVoter.set(v.voterId, v.targetId);
      }

      // Compute Dynamic Campfire Seating Circle Radius (expands cleanly for 10-20 players!)
      const radius = ringRadius;

      // Compute WASD / Mobile D-Pad, Sprint (Shift), Crouch (Ctrl), Jump (Space) & Responsive Camera Framing
      const viewportAspect =
        container && container.clientHeight > 0
          ? container.clientWidth / container.clientHeight
          : window.innerWidth / Math.max(1, window.innerHeight);
      const { framing, changed: framingChanged } = ringFramer({
        width: container!.clientWidth || window.innerWidth,
        height: container!.clientHeight || window.innerHeight,
        radius,
        seats: Math.max(4, count),
        biome: activeBiomeKey,
        preset: st.cameraPreset,
        title: st.isTitleScreen,
        cover: readCover(st.phase === 'day_voting' && !st.isTitleScreen, performance.now(), container!.clientHeight || window.innerHeight),
      });
      if (framingChanged || st.refitCamera) {
        st.refitCamera = false;
        st.polarAngle = framing.polar;
      }
      // The lotus string hangs where the default ring camera sees the sky over the far seats. The vote's own framing
      // is not used: the board hangs there, and the string waits underneath it.
      const isVoteView = st.phase === 'day_voting' && !st.isTitleScreen;
      const view = { w: container!.clientWidth || window.innerWidth, h: container!.clientHeight || window.innerHeight };
      const key = `${view.w}x${view.h}|${count}|${activeBiomeKey}|${framing.fov}`;
      if (!st.isTitleScreen && count > 0 && (cordKey !== key || (framingChanged && !isVoteView))) {
        cordKey = key;
        cord = cordLayout(
          count,
          {
            ...view,
            fov: framing.fov,
            pos: new THREE.Vector3(0, Math.max(0.8, Math.sin(framing.polar) * framing.dist), Math.cos(framing.polar) * framing.dist),
            look: new THREE.Vector3(0, framing.lookY, 0),
          },
          ringRadius
        );
      }
      farewellAt = st.farewell ? farewellAt ?? performance.now() : null;
      const toMoon = moonAt.subVectors(moon.disc.position, camera.position); // wherever this map hangs it
      const farewell = st.farewell === 'sky' && cord.slots.length
        ? farewellShot(cord, framing.fov, view.w / view.h, Math.atan2(toMoon.x, -toMoon.z))
        : null;

      const isStaged = Boolean(st.verdictIds?.length); // a public death is on stage: watch it from outside
      // the result shots are the game's too: seen through your own eyes, your puppet would be missing from them
      const playersView = !st.isTitleScreen && !activeDeathCinematic && !isStaged && !st.gameWinner && !st.farewell;
      const isFirstPerson = playersView && st.cameraPreset === 'first_person';
      const isThirdPerson = playersView && st.cameraPreset === 'third_person';
      const isDirectLook = isFirstPerson || isThirdPerson;
      const isUserGhost = !st.isTitleScreen && !activeDeathCinematic && !isStaged && Boolean(me && !me.isAlive);
      const canTitleOrbit = st.isTitleScreen && Boolean(st.allowTitleOrbit);

      input.cancelDragIfBlocked(st, canTitleOrbit);

      const move = readMoveInput(st, isUserGhost);
      const { isLivingSprinting, isCrouching, hasMoveInput } = move;
      const targetFov = isFirstPerson
        ? 62 + (isLivingSprinting && hasMoveInput && !isCrouching ? 5.5 : isCrouching ? -2.5 : 0)
        : isThirdPerson
        ? 56 + (isLivingSprinting && hasMoveInput && !isCrouching ? 4.5 : isCrouching ? -2.0 : 0)
        : activeDeathCinematic
        ? 40
        : framing.fov;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 10, dt);
        camera.updateProjectionMatrix();
      }

      // Release Pointer Lock cleanly when UI overlays, title screen, blindfold, or cinematics activate
      if (st.releasePointerLockFlag || st.isUiOverlayOpen || st.isTitleScreen || isNightBlindfolded || activeDeathCinematic) {
        st.releasePointerLockFlag = false;
        if (document.pointerLockElement === renderer.domElement) {
          input.releaseCanvasPointerLock();
        }
      }

      // Mobile touch turn buttons only (KeyE is strictly reserved for interact; KeyQ for Ghost descend)
      const turnInput = st.isUiOverlayOpen ? 0 : st.fpvLookTurnRate || 0;
      if (Math.abs(turnInput) > 0.01) {
        if (isDirectLook) {
          st.fpvYaw -= turnInput * 2.1 * dt;
        } else {
          st.azimuthAngle -= turnInput * 1.8 * dt;
        }
      }

      input.applyEdgePan({ st, dt, canTitleOrbit, isNightBlindfolded, activeDeathCinematic, isDirectLook });

      // Living actors only roam during Day Discussion; living night actors cast from stools while keeping 360° look (Ghosts keep free-flight 24/7!)
      const canUserRoamAlive =
        !st.isTitleScreen &&
        !st.isUiOverlayOpen &&
        !isNightBlindfolded &&
        !activeDeathCinematic &&
        Boolean(me?.isAlive) &&
        st.phase === 'day_discussion';

      const staticEnvObstacles = envHandle.getObstacles(activeBiomeKey);
      const mySeatNow = collectObstacles(st, seats, activePlayers, count, radius, staticEnvObstacles);

      const frame: Frame = {
        st, dt, simDt, elapsedTotal, shake, activePlayers, count, me, activeDeathCinematic, isNightBlindfolded, bite, farewell,
        activeBiomeKey, isDay, isVotingPhase, latestVoteByVoter, radius, viewportAspect, framing, reducedMotion,
        isFirstPerson, isThirdPerson, isDirectLook, isUserGhost, canTitleOrbit, targetFov, canUserRoamAlive,
        staticEnvObstacles, mySeatNow, ...move,
      };

      // Update Adventurers, Stationary Stools, Articulated Stand/Walk/Jump/Crouch, Head Tracking & Spectral Ghosts
      for (let i = 0; i < MAX_SEATS; i++) {
        const seat = seats[i];
        const slot = setupSeat(frame, i, seat);
        if (!slot) continue;
        const motion = moveSeat(frame, slot, rig);
        const placed = placeSeat(frame, slot, motion);
        updateFootsteps(frame, slot, motion, placed, surfaceVfx);
        const mood = animateSeat(frame, slot, placed, seats);
        const wolf = updateWolfMarkers(frame, slot, mood);
        updateGhostSeat(frame, slot, motion, wolf, rig);
        broadcastLocalPose(frame, slot, placed);
        updateSeatRings(frame, slot);
        takeSeat(seat, elapsedTotal, reducedMotion);
        if (st.gameWinner && slot.p.isAlive && didPlayerWin(slot.p, st.gameWinner)) celebrate(seat, elapsedTotal, i, reducedMotion);
      }
      const glancedAt = dawnGlance(st.phase, activePlayers, isNightBlindfolded || Boolean(activeDeathCinematic), elapsedTotal, seats, reducedMotion);

      // Run 3D Night Skill Micro-Cutscene Director (strictly non-lethal except hunter_shot!)
      const cameraAzimuths = cameraRig.stageBite(frame, rig);
      nightDirector.update({
        cameraAzimuths,
        sceneEvent: st.activeNightScene,
        cancelled: st.phase !== 'night' || st.isTitleScreen || Boolean(activeDeathCinematic) || isNightBlindfolded,
        now: performance.now(),
        seats,
        activePlayers,
        biomeKey: activeBiomeKey,
        dt,
        simDt,
        elapsed: elapsedTotal,
        onPlaySfx: (kind, pos) => {
          sound.playSkillCutsceneSfx(kind, pos);
        },
      });

      surfaceVfx.update(frame, rig);
      deathVfx.update(frame, rig);
      verdictStrings.update(st.verdictIds ?? null, activePlayers, seats);
      const fpvHeadRoll = cameraRig.update(frame, rig);
      cameraRig.apply(frame, fpvHeadRoll);
      moon.update(camera, light, dt, activeBiomeKey, reducedMotion, st.isTitleScreen && activeBiomeKey === 'san_dinh' ? titleMoonAnchor : null);

      // nothing left from play may sit between the camera and the lanterns as they leave
      if (st.farewell) seats.forEach((s) => (s.ghostGroup.visible = s.haloRing.visible = s.sealMesh.visible = false));
      if (st.gameWinner) stageWinners(seats, activePlayers, st.gameWinner, camera, lights.fxLight);
      camera.updateMatrixWorld(); // the lanterns are laid out on this frame's screen, not the last one's
      const covered = readCover(isVoteView, performance.now(), view.h).top > cord.bottom;
      const hung = lotus.update(activePlayers, {
        inMatch: !st.isTitleScreen && st.phase !== 'lobby',
        // a staged camera or the result shot can stand right behind the string
        hidden: covered || Boolean(bite || activeDeathCinematic || st.verdictIds?.length
          || (st.gameWinner && !st.farewell && camera.position.z < (cord.cords[0]?.[0].z ?? 0) + 4)),
        clear: !activeDeathCinematic && !isNightBlindfolded && !st.verdictIds?.length
          && !document.querySelector('[data-testid="gm-announcement-overlay"]'),
        now: performance.now(),
        reduced: reducedMotion,
        daylight: light.isDay ? 1 : light.name === 'voting' ? 0.7 : 0,
        farewell: farewellAt === null ? null : (performance.now() - farewellAt) / 1000,
        camera,
        layout: cord,
        grave: graveOf,
        moon: toMoon.subVectors(moon.disc.position, camera.position).normalize(),
        moonSize: ((moon.disc.geometry as THREE.CircleGeometry).parameters.radius * moon.disc.scale.x) / camera.position.distanceTo(moon.disc.position),
      });

      renderer.render(scene, camera);

      const nowMs = performance.now();
      cameraRig.syncAudioListener(frame, nowMs);

      // Project 3D seat positions to 2D floating HTML nameplates at ~15Hz
      if (nowMs - lastLabelSync > 65 && labelContainerRef.current && container) {
        lastLabelSync = nowMs;
        // the plates stay under the lanterns: half a lantern of margin around their centres
        const pad = 0.035 * container.clientHeight;
        const keepClear = hung && {
          x: hung.x * container.clientWidth - pad,
          y: hung.y * container.clientHeight - pad * 0.6,
          w: hung.w * container.clientWidth + pad * 2,
          h: hung.h * container.clientHeight + pad * 1.2,
        };
        projectLabels(frame, rig, camera, container, labelElsRef, glancedAt, keepClear);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      input.dispose();
      world.dispose();
      canvasElemRef.current = null;
      delete (window as unknown as Record<string, unknown>).__VILLAGE_DEBUG__;
      thrown.dispose();
      envHandle.dispose();
      adventurerPool.dispose();
      nightDirector.dispose();
      surfaceVfx.dispose();
      deathVfx.dispose();
      verdictStrings.dispose();
      lotus.dispose();
      lights.dirLight.shadow.map?.dispose();
      moon.dispose();
      dawnGlance.dispose();
      envRefl?.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // free the GL context now; browsers cap live contexts
      renderer.domElement.remove();
    };
  }, [webglUnavailable, sceneEpoch]);

  if (webglUnavailable) {
    return (
      <Village2DFallback
        players={players.filter((p) => !isEmptySeat(p.id))}
        userPlayerId={userPlayerId}
        phase={votingClosed && phase === 'day_voting' ? 'day_discussion' : phase}
        lang={lang}
        isTitleScreen={isTitleScreen}
        isPlayerAwakeAtNight={isPlayerAwakeAtNight}
        selectedTargetId={selectedTargetId}
        secondaryTargetId={secondaryTargetId}
        votesMap={votesMap}
        activeSpeakers={activeSpeakers}
        packSpeakers={packSpeakers}
        revealAllRoles={revealAllRoles}
        mapBiome={mapBiome}
        mayorId={mayorId}
        round={round}
        onSelectPlayer={onSelectPlayer}
        onVoteCampfireAbstain={onSelectCampfire ?? onVoteCampfireAbstain}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-0 overflow-hidden select-none bg-indigo-950">
      {/* Isolated WebGL Canvas Container */}
      <div
        ref={mountRef}
        data-testid="village-3d-canvas"
        className="w-full h-full touch-none"
      />

      {/* Agrou Cinematic Soft Edge Vignette (Zero backdrop-blur!) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-[5] transition-opacity duration-700"
        style={{
          // Night: deeper 4-corner vignette (pure CSS, no GPU cost); day keeps the light edge.
          background:
            phase === 'night' && !isTitleScreen
              ? 'radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 42%, rgba(6,5,12,0.45) 100%)'
              : 'radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 56%, rgba(8,10,14,0.28) 100%)',
        }}
      />

      {/* The names under the lanterns as they leave at the end. Above the seat plates: a focused plate never hides. */}
      <div ref={farewellNamesRef} data-testid="farewell-names" aria-live="polite" className="absolute inset-0 z-[11] pointer-events-none" />

      <Nameplates
        players={players}
        userPlayerId={userPlayerId}
        phase={phase}
        lang={lang}
        selectedTargetId={selectedTargetId}
        secondaryTargetId={secondaryTargetId}
        activeSpeakers={activeSpeakers}
        packSpeakers={packSpeakers}
        revealAllRoles={revealAllRoles}
        mayorId={mayorId}
        thrownProps={thrownProps}
        emoteEvents={emoteEvents}
        labelContainerRef={labelContainerRef}
        labelElsRef={labelElsRef}
        awake={isPlayerAwakeAtNight}
      />
    </div>
  );
};
