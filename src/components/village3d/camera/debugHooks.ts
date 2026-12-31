import * as THREE from 'three';
import type { RefObject } from 'react';
import type { AgrouMapBiome } from '../../../game/agrouMechanics';
import type { CameraViewPreset } from '../../../game/fpvCamera';
import { sampleTerrainHeight } from '../buildAgrouEnvironment';
import { botSaid, clearTyping, showTyping } from '../../../utils/botTyping';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { SceneState } from '../scene/useSceneState';

/** window.__VILLAGE_DEBUG__ (dev server only). */
export function installVillageDebugHooks(
  stateRef: RefObject<SceneState>,
  camera: THREE.PerspectiveCamera,
  seats: AgrouSeatVisual[],
  lotuses: ReadonlyMap<string, number>
) {
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__VILLAGE_DEBUG__ = {
    getState: () => {
      const st = stateRef.current;
      const myIdx = Math.max(0, st.players.findIndex((p) => p.id === st.userPlayerId));
      const mySeat = seats[myIdx];
      const visibleGhosts = seats
        .filter((s) => s.ghostGroup.visible && s.playerId)
        .map((s) => {
          return {
            playerId: s.playerId,
            hat: s.look.hat,
            cloakHex: `#${s.look.cloakColor.toString(16).padStart(6, '0')}`,
            pos: {
              x: Number(s.ghostPos.x.toFixed(2)),
              y: Number(s.ghostPos.y.toFixed(2)),
              z: Number(s.ghostPos.z.toFixed(2)),
            },
          };
        });
      return {
        cameraPreset: st.cameraPreset,
        fpvYaw: Number(st.fpvYaw.toFixed(4)),
        fpvPitch: Number(st.fpvPitch.toFixed(4)),
        azimuthAngle: Number(st.azimuthAngle.toFixed(4)),
        isUserRoaming: st.isUserRoaming,
        isUiOverlayOpen: st.isUiOverlayOpen,
        isPointerLocked: st.isPointerLocked,
        isDraggingOrbit: st.isDraggingOrbit,
        standFactor: mySeat ? Number(mySeat.standFactor.toFixed(3)) : 0,
        isSwimming: mySeat ? mySeat.isSwimming : false,
        swimBlend: mySeat ? Number(mySeat.swimBlend.toFixed(3)) : 0,
        waterDepth: mySeat ? Number(mySeat.waterDepth.toFixed(3)) : 0,
        isGrounded: mySeat ? mySeat.isGrounded : true,
        yOffset: mySeat ? Number(mySeat.yOffset.toFixed(3)) : 0,
        pos: mySeat
          ? {
              x: Number(mySeat.currentPos.x.toFixed(3)),
              y: Number(mySeat.currentPos.y.toFixed(3)),
              z: Number(mySeat.currentPos.z.toFixed(3)),
            }
          : null,
        activeBiome: st.mapBiome || 'san_dinh',
        bodyVisible: mySeat ? mySeat.bodyGroup.visible : false,
        myGhostVisible: mySeat ? mySeat.ghostGroup.visible : false,
        myGhostPos: mySeat
          ? {
              x: Number(mySeat.ghostPos.x.toFixed(3)),
              y: Number(mySeat.ghostPos.y.toFixed(3)),
              z: Number(mySeat.ghostPos.z.toFixed(3)),
            }
          : null,
        visibleGhosts,
        distFromStool: mySeat
          ? Number(
              Math.hypot(
                mySeat.currentPos.x - mySeat.homePos.x,
                mySeat.currentPos.z - mySeat.homePos.z
              ).toFixed(3)
            )
          : 0,
        camPos: {
          x: Number(camera.position.x.toFixed(2)),
          y: Number(camera.position.y.toFixed(2)),
          z: Number(camera.position.z.toFixed(2)),
        },
        deadSeatsAudit: seats
          .filter((s) => s.tombstoneGroup.visible)
          .map((s) => ({
            playerId: s.playerId,
            tombstoneVisible: s.tombstoneGroup.visible,
            bodyVisible: s.bodyGroup.visible,
            stoolVisible: s.stoolGroup.visible,
            ghostVisible: s.ghostGroup.visible,
          })),
      };
    },
    /** Screen boxes (CSS px) of the head and body of every living puppet in sight: e2e/overlap.ts. */
    /** A bot's line over its head (its dots when `text` is empty), as if the table had said it: e2e/talk-bubbles. */
    say: (playerId: string, text?: string) => {
      clearTyping(); // one speaker at a time, whatever the table is saying
      showTyping({ playerId, channel: 'main', ms: 6000 });
      if (text) botSaid(playerId, 'main', text);
    },
    getBodies: () => {
      const st = stateRef.current;
      const canvas = document.querySelector('[data-testid="village-3d-canvas"] canvas, canvas[data-testid="village-3d-canvas"]') ?? document.querySelector('canvas');
      const box = canvas!.getBoundingClientRect();
      const at = new THREE.Vector3();
      const head = new THREE.Vector3();
      return seats.flatMap((seat, i) => {
        const p = st.players.find((x) => x.id === seat.playerId);
        if (!p?.isAlive || !seat.group.visible || !seat.bodyGroup.visible) return [];
        seat.headGroup.getWorldPosition(head);
        const top = at.copy(head).setY(head.y + 0.2).project(camera).y;
        head.project(camera);
        if (head.z < -1 || head.z > 1) return [];
        const size = Math.abs(top - head.y) * box.height;
        const x = box.left + (head.x + 1) * 0.5 * box.width;
        const y = box.top + (-head.y + 1) * 0.5 * box.height;
        return [{
          id: p.id,
          seat: i + 1,
          head: { x: x - size / 2, y: y - size / 2, w: size, h: size },
          body: { x: x - size * 0.55, y: y + size / 2, w: size * 1.1, h: size * 1.3 },
        }];
      });
    },
    /** Wall-clock moment each lotus opens (0: already open on arrival). */
    getLanterns: () => [...lotuses].map(([id, at]) => ({ id, at: Number.isFinite(at) ? Math.round(performance.timeOrigin + at) : 0 })),
    setDebugScenario: (opts: {
      phase?: 'night' | 'day_discussion' | 'day_voting';
      deadIndices?: number[];
      biome?: AgrouMapBiome;
    } | null) => {
      const st = stateRef.current;
      st.debugScenarioOverride = opts;
      if (!opts) return;
      st.isTitleScreen = false;
      st.deathCinematic = null;
      if (opts.biome) st.mapBiome = opts.biome;
      if (opts.phase) {
        st.phase = opts.phase;
        st.isPlayerAwakeAtNight = true;
      }
      const deadSet = new Set(opts.deadIndices ?? [0, 3]);
      st.players = st.players.map((p, idx) => ({
        ...p,
        isAlive: !deadSet.has(idx),
      }));
    },
    setDebugPose: (opts: {
      x: number;
      z: number;
      y?: number;
      yaw?: number;
      pitch?: number;
      preset?: CameraViewPreset;
      jump?: boolean;
    }) => {
      const st = stateRef.current;
      const myIdx = Math.max(0, st.players.findIndex((p) => p.id === st.userPlayerId));
      const mySeat = seats[myIdx];
      if (!mySeat) return;
      st.isUserRoaming = true;
      st.dashTargetPos = null;
      mySeat.standFactor = 1;
      const biomeNow = st.mapBiome || 'san_dinh';
      const groundY = sampleTerrainHeight(opts.x, opts.z, biomeNow);
      const startY = typeof opts.y === 'number' ? opts.y : groundY;
      mySeat.currentPos.set(opts.x, startY, opts.z);
      mySeat.vy = 0;
      mySeat.yOffset = Math.max(0, startY - groundY);
      mySeat.isGrounded = startY <= groundY + 0.05;
      mySeat.isSwimming = false;
      if (opts.jump) {
        st.jumpQueued = true;
      }
      if (typeof opts.yaw === 'number') {
        st.fpvYaw = opts.yaw;
        st.azimuthAngle = opts.yaw;
      }
      if (typeof opts.pitch === 'number') {
        st.fpvPitch = opts.pitch;
      }
      if (opts.preset) {
        st.cameraPreset = opts.preset;
      }
      st.snapCameraImmediate = true;
    },
    };
  }
}
