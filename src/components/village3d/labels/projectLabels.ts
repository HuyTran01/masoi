import * as THREE from 'three';
import type { RefObject } from 'react';
import { MAX_SEATS } from '../scene/types';
import type { Frame, SeatRig } from '../scene/types';

const _projVec = new THREE.Vector3();

/** Projects 3D seat positions onto the floating HTML nameplates. */
export function projectLabels(
  { st, activePlayers, isNightBlindfolded, isDirectLook, isVotingPhase }: Frame,
  { seats }: SeatRig,
  camera: THREE.PerspectiveCamera,
  container: HTMLDivElement,
  labelElsRef: RefObject<(HTMLDivElement | null)[]>,
  campfireLabelRef: RefObject<HTMLDivElement | null>
) {
  const cW = container.clientWidth;
  const cH = container.clientHeight;
  const isDenseCircle = activePlayers.length >= 10;
  const projectedLabels: Array<{
    el: HTMLDivElement;
    sx: number;
    sy: number;
    depth: number;
    scale: number;
    priority: number;
  }> = [];

  for (let i = 0; i < MAX_SEATS; i++) {
    const el = labelElsRef.current[i];
    const seat = seats[i];
    if (!el) continue;

    const isMeLabel = seat.playerId === st.userPlayerId;
    if (
      !seat.group.visible ||
      st.isTitleScreen ||
      isNightBlindfolded ||
      (isDirectLook && isMeLabel)
    ) {
      el.style.display = 'none';
      continue;
    }

    _projVec.copy(seat.worldPos).project(camera);
    if (_projVec.z >= -1 && _projVec.z <= 1) {
      const sx = (_projVec.x + 1) * 0.5 * cW;
      const sy = (-_projVec.y + 1) * 0.5 * cH;
      const camDist = camera.position.distanceTo(seat.worldPos);
      const scale = isDenseCircle
        ? Math.max(0.74, Math.min(1.0, 12.2 / Math.max(7.5, camDist)))
        : 1.0;
      const isSelectedSeat =
        seat.playerId === st.selectedTargetId || seat.playerId === st.secondaryTargetId;
      projectedLabels.push({
        el,
        sx,
        sy,
        depth: _projVec.z,
        scale,
        priority: isSelectedSeat ? 2 : isMeLabel ? 1 : 0,
      });
    } else {
      el.style.display = 'none';
    }
  }

  // Front-to-back vertical overlap de-collision pass so 14-20p distant nameplates stay readable
  // phones: de-collide labels from 8 players up (without shrinking them, unlike the dense-circle scale)
  if ((isDenseCircle || cW < 480) && projectedLabels.length > 1) {
    projectedLabels.sort((a, b) => (b.priority - a.priority) || (a.depth - b.depth));
    const placed: Array<{ sx: number; sy: number; w: number; h: number }> = [];
    for (const item of projectedLabels) {
      const boxW = Math.round(96 * item.scale);
      const boxH = Math.round(24 * item.scale);
      let adjY = item.sy;
      for (let pass = 0; pass < 3; pass++) {
        let collided = false;
        for (const other of placed) {
          if (
            Math.abs(item.sx - other.sx) < (boxW + other.w) * 0.48 &&
            Math.abs(adjY - other.sy) < (boxH + other.h) * 0.56
          ) {
            adjY = other.sy - (boxH + 3);
            collided = true;
            break;
          }
        }
        if (!collided) break;
      }
      item.sy = Math.max(44, Math.min(cH - 24, adjY));
      placed.push({ sx: item.sx, sy: item.sy, w: boxW, h: boxH });
    }
  }

  for (const item of projectedLabels) {
    item.el.style.display = 'flex';
    // keep nameplates fully on-screen (offsetWidth is read after display is set)
    const halfW = (item.el.offsetWidth * item.scale) / 2 + 4;
    item.sx = Math.max(halfW, Math.min(cW - halfW, item.sx));
    item.el.style.zIndex = String(item.priority > 0 ? 30 : Math.max(1, Math.round((1 - item.depth) * 20)));
    item.el.style.transform =
      item.scale < 0.99
        ? `translate3d(${Math.round(item.sx)}px, ${Math.round(item.sy)}px, 0) translate(-50%, -100%) scale(${item.scale.toFixed(2)})`
        : `translate3d(${Math.round(item.sx)}px, ${Math.round(item.sy)}px, 0) translate(-50%, -100%)`;
  }

  const cfEl = campfireLabelRef.current;
  if (cfEl) {
    if (isVotingPhase) {
      _projVec.set(0, 2.05, 0).project(camera);
      if (_projVec.z >= -1 && _projVec.z <= 1) {
        const sx = (_projVec.x + 1) * 0.5 * cW;
        const sy = (-_projVec.y + 1) * 0.5 * cH;
        cfEl.style.display = 'flex';
        cfEl.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
      } else {
        cfEl.style.display = 'none';
      }
    } else {
      cfEl.style.display = 'none';
    }
  }
}
