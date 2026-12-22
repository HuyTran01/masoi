import * as THREE from 'three';
import type { RefObject } from 'react';
import {
  clampFpvPitch,
  computeDragEdgePanRate,
  isDirectLookCameraPreset,
  shouldApplyCameraLook,
} from '../../../game/fpvCamera';
import { getBiomeMaxWalkRadius } from '../vietnamMapsMath';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import { MAX_SEATS } from '../scene/types';
import type { Frame } from '../scene/types';
import type { SceneState } from '../scene/useSceneState';

/** Pointer, 360° drag + edge-pan, pointer lock, wheel and keyboard. Registers its listeners on creation. */
export function createInputControls(
  stateRef: RefObject<SceneState>,
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  seats: AgrouSeatVisual[],
  clickables: THREE.Object3D[]
) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const groundHitPoint = new THREE.Vector3();
  let lastHoverTime = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let lastDragClientX = 0;
  let isPointerDown = false;
  let activePointerId: number | null = null;
  let activePointerButton = 0;
  let dragDistance = 0;
  let pointerLockAcquiredAt = 0;

  const getIdleCursor = () => {
    const st = stateRef.current;
    const canTitleOrbit = st.isTitleScreen && Boolean(st.allowTitleOrbit);
    if (st.isTitleScreen) return canTitleOrbit ? 'grab' : '';
    if (st.isUiOverlayOpen) return '';
    return isDirectLookCameraPreset(st.cameraPreset) ? 'crosshair' : 'grab';
  };

  const resetActiveInputs = () => {
    stateRef.current.keysPressed.clear();
    isPointerDown = false;
    activePointerId = null;
    activePointerButton = 0;
    dragDistance = 0;
    stateRef.current.isDraggingOrbit = false;
    renderer.domElement.style.cursor = '';
  };

  const getRayHitTarget = (
    clientX: number,
    clientY: number
  ): { playerId: string | null; isCampfire: boolean; isOwnSeat: boolean } => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return { playerId: null, isCampfire: false, isOwnSeat: false };
    }
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(clickables, false);
    for (const hit of hits) {
      if (hit.object.userData.isCampfire) {
        if (stateRef.current.phase === 'day_voting' && !stateRef.current.isTitleScreen) {
          return { playerId: null, isCampfire: true, isOwnSeat: false };
        }
        continue;
      }
      const seatIdx = hit.object.userData.seatIndex;
      const seat = seats[seatIdx];
      if (!seat || !seat.playerId) continue;
      if (hit.object.userData.isGhostHitbox) {
        if (seat.ghostGroup.visible) {
          return { playerId: seat.playerId, isCampfire: false, isOwnSeat: false };
        }
        continue;
      }
      if (seat.group.visible) {
        return { playerId: seat.playerId, isCampfire: false, isOwnSeat: false };
      }
    }
    // Screen-space fallback for grazing/crowded circles (e.g. 20p seats #6 and #13):
    // if the ray barely grazes the cylinder edge, pick the nearest visible seat within 28px of the click.
    const st = stateRef.current;
    if (!st.isTitleScreen) {
      const clickX = clientX - rect.left;
      const clickY = clientY - rect.top;
      const fallbackMaxPx = st.players.length >= 14 ? 32 : 24;
      let bestFallbackId: string | null = null;
      let bestDistSq = fallbackMaxPx * fallbackMaxPx;
      let bestDepth = Infinity;
      const tmpScreen = new THREE.Vector3();
      for (let i = 0; i < MAX_SEATS; i++) {
        const seat = seats[i];
        if (!seat || !seat.playerId) continue;
        if (!seat.group.visible && !seat.ghostGroup.visible) continue;
        // Project seat torso/chest height (~0.95m above ground)
        if (seat.group.visible) {
          tmpScreen.set(seat.currentPos.x, seat.currentPos.y + 0.95, seat.currentPos.z);
        } else {
          tmpScreen.copy(seat.ghostPos);
        }
        tmpScreen.project(camera);
        if (tmpScreen.z < -1 || tmpScreen.z > 1) continue;
        const sx = (tmpScreen.x + 1) * 0.5 * rect.width;
        const sy = (-tmpScreen.y + 1) * 0.5 * rect.height;
        const dx = clickX - sx;
        const dy = clickY - sy;
        const dSq = dx * dx + dy * dy;
        if (dSq <= fallbackMaxPx * fallbackMaxPx) {
          if (tmpScreen.z < bestDepth - 0.004 || (Math.abs(tmpScreen.z - bestDepth) <= 0.004 && dSq < bestDistSq)) {
            bestDistSq = dSq;
            bestDepth = tmpScreen.z;
            bestFallbackId = seat.playerId;
          }
        }
      }
      if (bestFallbackId) {
        return { playerId: bestFallbackId, isCampfire: false, isOwnSeat: false };
      }
    }
    // Fallback stone-ring campfire check during day_voting so clicking the fire rocks also abstains
    if (
      st.phase === 'day_voting' &&
      !st.isTitleScreen &&
      raycaster.ray.intersectPlane(groundPlane, groundHitPoint) &&
      Math.hypot(groundHitPoint.x, groundHitPoint.z) < 1.45
    ) {
      return { playerId: null, isCampfire: true, isOwnSeat: false };
    }
    // Check clickable own empty wooden stool when player is standing/roaming!
    if (st.isUserRoaming && !st.isTitleScreen) {
      const myIdx = st.players.findIndex((p) => p.id === st.userPlayerId && p.isAlive);
      if (myIdx !== -1 && seats[myIdx] && seats[myIdx].seatAnchorGroup.visible) {
        const stoolHits = raycaster.intersectObject(seats[myIdx].stoolHitbox, false);
        if (stoolHits.length > 0) {
          return { playerId: null, isCampfire: false, isOwnSeat: true };
        }
      }
    }
    return { playerId: null, isCampfire: false, isOwnSeat: false };
  };

  const releaseCanvasPointerLock = () => {
    try {
      if (document.pointerLockElement === renderer.domElement && typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      }
    } catch {
      // Ignore
    }
  };

  const onPointerLockChange = () => {
    const locked = document.pointerLockElement === renderer.domElement;
    stateRef.current.isPointerLocked = locked;
    if (locked) {
      pointerLockAcquiredAt = performance.now();
    }
    stateRef.current.onPointerLockChange?.(locked);
    stateRef.current.onFreeLookChange?.(locked);
  };

  const onPointerLockError = () => {
    stateRef.current.isPointerLocked = false;
    stateRef.current.onPointerLockChange?.(false);
    stateRef.current.onFreeLookChange?.(false);
  };

  const onContextMenu = (e: MouseEvent) => {
    // Allow smooth right-click drag camera rotation on 3D canvas without blocking inputs/modals
    e.preventDefault();
  };

  const onPointerDown = (e: PointerEvent) => {
    const st = stateRef.current;
    const canTitleOrbit = st.isTitleScreen && Boolean(st.allowTitleOrbit);
    if (st.isTitleScreen ? !canTitleOrbit : st.isUiOverlayOpen) return;
    const isPointerLocked = document.pointerLockElement === renderer.domElement;
    // Restrict both left-click and right-click drag initiation to the 3D canvas
    if (!isPointerLocked && e.target !== renderer.domElement) return;
    // Ignore secondary touches while a drag is already active
    if (isPointerDown && activePointerId !== null && e.pointerId !== activePointerId) {
      return;
    }
    const isRightClick = e.button === 2;
    isPointerDown = true;
    activePointerId = e.pointerId;
    activePointerButton = e.button;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    lastDragClientX = e.clientX;
    dragDistance = 0;
    if (isRightClick) {
      // Right-click immediately engages pure camera look drag (never accidental walk/select)
      st.isDraggingOrbit = true;
      if (canTitleOrbit) st.hasUserDraggedTitle = true;
      renderer.domElement.style.cursor = 'grabbing';
    }
  };

  const onPointerLeaveCanvas = () => {
    if (!isPointerDown) {
      stateRef.current.hoveredPlayerId = null;
      stateRef.current.hoveredCampfire = false;
      stateRef.current.hoveredOwnSeat = false;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (isPointerDown && activePointerId !== null && e.pointerId !== activePointerId) {
      return;
    }
    const st = stateRef.current;
    const mePlayer = st.players.find((p) => p.id === st.userPlayerId);
    const isBlindfoldedNow =
      st.phase === 'night' && Boolean(mePlayer?.isAlive) && !st.isPlayerAwakeAtNight;
    const isDirectLook = isDirectLookCameraPreset(st.cameraPreset);
    const isPointerLocked = document.pointerLockElement === renderer.domElement;
    st.isPointerLocked = isPointerLocked;

    const canTitleOrbit = st.isTitleScreen && Boolean(st.allowTitleOrbit);
    if (
      (st.isTitleScreen && !canTitleOrbit) ||
      (!st.isTitleScreen && (st.isUiOverlayOpen || isBlindfoldedNow || Boolean(st.deathCinematic)))
    ) {
      if (isPointerDown) {
        isPointerDown = false;
        activePointerId = null;
        st.isDraggingOrbit = false;
        renderer.domElement.style.cursor = '';
      }
      return;
    }

    const isDraggingCanvas = isPointerDown && (activePointerButton === 2 || dragDistance > 4);
    const canRotateNow = shouldApplyCameraLook({
      isTitleScreen: st.isTitleScreen,
      allowTitleOrbit: canTitleOrbit,
      isNightBlindfolded: isBlindfoldedNow,
      hasDeathCinematic: Boolean(st.deathCinematic),
      isUiOverlayOpen: st.isUiOverlayOpen,
      isPointerLocked,
      isDraggingCanvas: isPointerDown,
    });

    if (isPointerLocked && !st.isTitleScreen) {
      // TRUE INFINITE 360° POINTER LOCK LOOK (zero screen-edge limits, menus paused until Esc/Alt)
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      const spikeLimit = performance.now() - pointerLockAcquiredAt < 120 ? 45 : 220;
      if (Math.abs(dx) < spikeLimit && Math.abs(dy) < spikeLimit && (dx !== 0 || dy !== 0)) {
        if (isDirectLook) {
          st.fpvYaw -= dx * 0.0042;
          st.fpvPitch = clampFpvPitch(
            st.fpvPitch - dy * 0.0034,
            st.cameraPreset === 'third_person' ? -0.58 : -0.68,
            st.cameraPreset === 'third_person' ? 0.56 : 0.68
          );
        } else {
          st.azimuthAngle -= dx * 0.0055;
          st.polarAngle = Math.max(0.18, Math.min(1.25, st.polarAngle + dy * 0.0042));
        }
      }
    } else if (canRotateNow && isPointerDown) {
      // MENU-SAFE DRAG-TO-LOOK (Hold Right-Click or Left-Click drag on canvas; passive hover NEVER spins camera!)
      const dx = e.clientX - lastDragX;
      const dy = e.clientY - lastDragY;
      dragDistance += Math.hypot(dx, dy);
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      lastDragClientX = e.clientX;

      if (activePointerButton === 2 || dragDistance > 4) {
        st.isDraggingOrbit = true;
        if (canTitleOrbit) st.hasUserDraggedTitle = true;
        renderer.domElement.style.cursor = 'grabbing';
        if (isDirectLook && !st.isTitleScreen) {
          st.fpvYaw -= dx * 0.0058;
          st.fpvPitch = clampFpvPitch(
            st.fpvPitch - dy * 0.0045,
            st.cameraPreset === 'third_person' ? -0.58 : -0.68,
            st.cameraPreset === 'third_person' ? 0.56 : 0.68
          );
        } else {
          st.azimuthAngle -= dx * 0.0068;
          st.polarAngle = Math.max(0.18, Math.min(1.25, st.polarAngle + dy * 0.0052));
        }
      }
    }

    if (st.isTitleScreen) {
      renderer.domElement.style.cursor = st.isDraggingOrbit ? 'grabbing' : canTitleOrbit ? 'grab' : '';
      return;
    }

    // Skip hover raycast & head-gaze tracking when pointer is over HUD/menus (not canvas)
    if (!isPointerLocked && e.target !== renderer.domElement) {
      return;
    }

    const now = performance.now();
    if (now - lastHoverTime < 38) return;
    lastHoverTime = now;
    const hit = isPointerLocked
      ? isDirectLook
        ? { playerId: st.aimedPlayerId, isCampfire: st.aimedCampfire, isOwnSeat: st.aimedOwnSeat }
        : (() => {
            const rect = renderer.domElement.getBoundingClientRect();
            return getRayHitTarget(rect.left + rect.width / 2, rect.top + rect.height / 2);
          })()
      : getRayHitTarget(e.clientX, e.clientY);
    st.hoveredPlayerId = hit.playerId;
    st.hoveredCampfire = hit.isCampfire;
    st.hoveredOwnSeat = hit.isOwnSeat;

    // Update 3D Mouse Look Target for Head/Gaze Tracking only while hovering canvas
    if (!isPointerLocked && !isDraggingCanvas) {
      if (hit.playerId) {
        const hoveredSeat = seats.find((s) => s.playerId === hit.playerId);
        const hoveredPlayer = st.players.find((p) => p.id === hit.playerId);
        if (hoveredSeat) {
          const gazeBase =
            hoveredPlayer && !hoveredPlayer.isAlive && hoveredSeat.ghostGroup.visible
              ? hoveredSeat.ghostPos
              : hoveredSeat.currentPos;
          st.mouseWorldLookPoint.set(
            gazeBase.x,
            gazeBase.y + (hoveredPlayer && !hoveredPlayer.isAlive ? 1.05 : 1.48),
            gazeBase.z
          );
          st.hasMouseLook = true;
        }
      } else {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          if (raycaster.ray.intersectPlane(groundPlane, groundHitPoint)) {
            st.mouseWorldLookPoint.set(groundHitPoint.x, 1.35, groundHitPoint.z);
            st.hasMouseLook = true;
          }
        }
      }
    }

    renderer.domElement.style.cursor =
      st.isDraggingOrbit
        ? 'grabbing'
        : hit.playerId || hit.isCampfire || hit.isOwnSeat
        ? 'pointer'
        : isDirectLook
        ? 'crosshair'
        : 'grab';
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isPointerDown || (activePointerId !== null && e.pointerId !== activePointerId)) {
      return;
    }
    const wasRightClick = activePointerButton === 2;
    const wasClick = !wasRightClick && dragDistance < 9;
    isPointerDown = false;
    activePointerId = null;
    activePointerButton = 0;
    dragDistance = 0;
    stateRef.current.isDraggingOrbit = false;
    renderer.domElement.style.cursor = getIdleCursor();

    const st = stateRef.current;
    if (!wasClick || st.isTitleScreen || st.isUiOverlayOpen) return;
    const isPointerLocked = document.pointerLockElement === renderer.domElement;
    if (!isPointerLocked && e.target !== renderer.domElement) return;

    const isDirectLook = isDirectLookCameraPreset(st.cameraPreset);
    const hit = isPointerLocked
      ? isDirectLook
        ? { playerId: null, isCampfire: false, isOwnSeat: false }
        : (() => {
            const rect = renderer.domElement.getBoundingClientRect();
            return getRayHitTarget(rect.left + rect.width / 2, rect.top + rect.height / 2);
          })()
      : getRayHitTarget(e.clientX, e.clientY);

    if (hit.isOwnSeat || (isPointerLocked && isDirectLook && st.aimedOwnSeat && st.isUserRoaming)) {
      st.isUserRoaming = false;
      st.dashTargetPos = null;
      st.crouchToggled = false;
      if (isDirectLook) st.resetDirectLookAnchor = true;
      st.onReturnToSeat?.();
      return;
    }

    if (
      (hit.isCampfire || (isPointerLocked && isDirectLook && st.aimedCampfire)) &&
      st.phase === 'day_voting'
    ) {
      if (st.onSelectCampfire) {
        st.onSelectCampfire();
      } else {
        st.onVoteCampfireAbstain?.();
      }
      return;
    }

    // Only fall back to center crosshair aim when Pointer Lock is engaged (never override unlocked cursor clicks)
    const pid = hit.playerId || (isPointerLocked && isDirectLook ? st.aimedPlayerId : null);
    if (pid) {
      st.onSelectPlayer(pid);
    } else if (!isPointerLocked && st.phase === 'day_discussion') {
      const me = st.players.find((p) => p.id === st.userPlayerId);
      if (me) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        if (raycaster.ray.intersectPlane(groundPlane, groundHitPoint)) {
          const clampedR = Math.max(
            !me.isAlive ? 0.5 : 2.1,
            Math.min(getBiomeMaxWalkRadius(st.mapBiome || 'san_dinh'), Math.hypot(groundHitPoint.x, groundHitPoint.z))
          );
          const ang = Math.atan2(groundHitPoint.z, groundHitPoint.x);
          st.dashTargetPos = new THREE.Vector3(
            Math.cos(ang) * clampedR,
            0,
            Math.sin(ang) * clampedR
          );
          st.isUserRoaming = true;
        }
      }
    }
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    resetActiveInputs();
  };

  const onWindowBlur = () => {
    resetActiveInputs();
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      resetActiveInputs();
    }
  };

  const onWheel = (e: WheelEvent) => {
    const st = stateRef.current;
    const canTitleOrbit = st.isTitleScreen && Boolean(st.allowTitleOrbit);
    if (st.isTitleScreen ? !canTitleOrbit : st.isUiOverlayOpen) return;
    if (canTitleOrbit) st.hasUserDraggedTitle = true;
    st.cameraDist = Math.max(0.75, Math.min(1.35, st.cameraDist + e.deltaY * 0.0008));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const targetEl = e.target as HTMLElement | null;
    const tag = targetEl?.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      targetEl?.isContentEditable
    ) {
      return;
    }
    // Ignore browser/OS shortcut combos (Cmd+A, Ctrl+S, Ctrl+W, Alt+*) while still allowing standalone Ctrl crouch
    if (
      e.metaKey ||
      e.altKey ||
      (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight')
    ) {
      return;
    }
    // Space on a focused control presses that control only; it must not also jump.
    if (e.code === 'Space' && (e.target as Element | null)?.closest?.('button, a, [role="button"], [role="dialog"]')) return;
    const st = stateRef.current;
    if (
      [
        'KeyW',
        'KeyA',
        'KeyS',
        'KeyD',
        'KeyQ',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'ShiftLeft',
        'ShiftRight',
        'ControlLeft',
        'ControlRight',
        'Space',
      ].includes(e.code)
    ) {
      st.keysPressed.add(e.code);
    }
    if (e.code === 'Space' && !st.isTitleScreen && !st.isUiOverlayOpen) {
      e.preventDefault();
      const me = st.players.find((p) => p.id === st.userPlayerId);
      if (me?.isAlive && st.phase === 'day_discussion') {
        st.jumpQueued = true;
        st.isUserRoaming = true;
      }
    }
    if (e.code === 'KeyX' && !st.isTitleScreen && !st.isUiOverlayOpen) {
      const meIdx = st.players.findIndex((p) => p.id === st.userPlayerId);
      const me = meIdx !== -1 ? st.players[meIdx] : null;
      if (me && !me.isAlive && seats[meIdx]) {
        // Optional smooth glide back above own tombstone for ghosts
        st.dashTargetPos = new THREE.Vector3(seats[meIdx].homePos.x, 0, seats[meIdx].homePos.z);
      } else {
        // Return cleanly to sit back down on own wooden stool
        st.isUserRoaming = false;
        st.dashTargetPos = null;
        st.crouchToggled = false;
        if (isDirectLookCameraPreset(st.cameraPreset)) {
          st.resetDirectLookAnchor = true;
        }
      }
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    stateRef.current.keysPressed.delete(e.code);
  };

  const domElem = renderer.domElement;
  window.addEventListener('pointerdown', onPointerDown);
  domElem.addEventListener('pointerleave', onPointerLeaveCanvas);
  domElem.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);
  domElem.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  /** Clear any lingering drag/cursor state if a blocking overlay opens mid-drag. */
  const cancelDragIfBlocked = (st: SceneState, canTitleOrbit: boolean) => {
    if (
      (st.isTitleScreen ? !canTitleOrbit : st.isUiOverlayOpen) &&
      (isPointerDown || st.isDraggingOrbit)
    ) {
      isPointerDown = false;
      activePointerId = null;
      activePointerButton = 0;
      dragDistance = 0;
      st.isDraggingOrbit = false;
      renderer.domElement.style.cursor = '';
    }
  };

  /** Continuous screen-edge turn while dragging near the left/right viewport border. */
  const applyEdgePan = ({ st, dt, canTitleOrbit, isNightBlindfolded, activeDeathCinematic, isDirectLook }: Pick<Frame, 'st' | 'dt' | 'canTitleOrbit' | 'isNightBlindfolded' | 'activeDeathCinematic' | 'isDirectLook'>) => {
    if (
      st.isDraggingOrbit &&
      isPointerDown &&
      !st.isPointerLocked &&
      (canTitleOrbit || (!st.isUiOverlayOpen && !st.isTitleScreen)) &&
      !isNightBlindfolded &&
      !activeDeathCinematic
    ) {
      const rect = renderer.domElement.getBoundingClientRect();
      const edgeRate = computeDragEdgePanRate({
        clientX: lastDragClientX,
        viewportLeft: rect.left,
        viewportWidth: rect.width,
      });
      if (Math.abs(edgeRate) > 0.001) {
        if (isDirectLook && !st.isTitleScreen) {
          st.fpvYaw += edgeRate * dt;
        } else {
          st.azimuthAngle += edgeRate * dt;
        }
      }
    }
  };

  const dispose = () => {
    window.removeEventListener('pointerdown', onPointerDown);
    domElem.removeEventListener('pointerleave', onPointerLeaveCanvas);
    domElem.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
    document.removeEventListener('pointerlockerror', onPointerLockError);
    releaseCanvasPointerLock();
    domElem.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };

  return { cancelDragIfBlocked, applyEdgePan, releaseCanvasPointerLock, dispose };
}
