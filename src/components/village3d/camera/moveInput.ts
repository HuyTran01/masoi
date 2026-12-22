import { MAX_SEATS } from '../scene/types';
import type { Frame } from '../scene/types';
import type { EnvObstacle } from '../../../game/fpvCamera';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';

/** Static biome obstacles + seated villager/stool circles, rebuilt each frame (zero GC). */
export const _activeObstacles: EnvObstacle[] = [];
const _stoolObstaclePool: Array<{
  kind: 'circle';
  x: number;
  z: number;
  r: number;
  baseY: number;
  topY: number;
}> = Array.from({ length: MAX_SEATS }, () => ({
  kind: 'circle',
  x: 0,
  z: 0,
  r: 0.52,
  baseY: -0.2,
  topY: 0.54,
}));

/** WASD / D-pad / stick, sprint and crouch for this frame. */
export function readMoveInput(st: Frame['st'], isUserGhost: boolean) {
  const hasKeyMove =
    !st.isUiOverlayOpen &&
    (st.keysPressed.has('KeyW') ||
      st.keysPressed.has('KeyS') ||
      st.keysPressed.has('KeyA') ||
      st.keysPressed.has('KeyD') ||
      st.keysPressed.has('ArrowUp') ||
      st.keysPressed.has('ArrowDown') ||
      st.keysPressed.has('ArrowLeft') ||
      st.keysPressed.has('ArrowRight'));
  const stickMag = st.isUiOverlayOpen ? 0 : Math.min(1, Math.hypot(st.moveVector.x, st.moveVector.z));
  const isAnalogSprint = !hasKeyMove && stickMag > 0.88;
  const isSprinting =
    st.keysPressed.has('ShiftLeft') || st.keysPressed.has('ShiftRight');
  const isLivingSprinting = !isUserGhost && (isSprinting || isAnalogSprint);
  const isCrouching =
    !isUserGhost &&
    (st.keysPressed.has('ControlLeft') ||
      st.keysPressed.has('ControlRight') ||
      st.crouchToggled);

  let inputX = st.isUiOverlayOpen ? 0 : st.moveVector.x;
  let inputZ = st.isUiOverlayOpen ? 0 : st.moveVector.z;
  if (!st.isUiOverlayOpen) {
    if (st.keysPressed.has('KeyW') || st.keysPressed.has('ArrowUp')) inputZ -= 1;
    if (st.keysPressed.has('KeyS') || st.keysPressed.has('ArrowDown')) inputZ += 1;
    if (st.keysPressed.has('KeyA') || st.keysPressed.has('ArrowLeft')) inputX -= 1;
    if (st.keysPressed.has('KeyD') || st.keysPressed.has('ArrowRight')) inputX += 1;
  }

  const hasMoveInput = Math.hypot(inputX, inputZ) > 0.05;

  return { hasKeyMove, stickMag, isAnalogSprint, isSprinting, isLivingSprinting, isCrouching, inputX, inputZ, hasMoveInput };
}

export function collectObstacles(
  st: Frame['st'],
  seats: AgrouSeatVisual[],
  activePlayers: Frame['activePlayers'],
  count: number,
  radius: number,
  staticEnvObstacles: readonly EnvObstacle[]
) {
  _activeObstacles.length = 0;
  for (let oi = 0; oi < staticEnvObstacles.length; oi++) {
    _activeObstacles.push(staticEnvObstacles[oi]);
  }
  const mySeatIdxNow = activePlayers.findIndex((pl) => pl.id === st.userPlayerId);
  const mySeatNow = mySeatIdxNow !== -1 ? seats[mySeatIdxNow] : null;
  for (let sj = 0; sj < count && sj < MAX_SEATS; sj++) {
    const sAng = Math.PI / 2 + (sj / count) * Math.PI * 2;
    const sx = Math.cos(sAng) * radius;
    const sz = Math.sin(sAng) * radius;
    // Skip own stool within 0.65m so standing up / sitting back down glides smoothly
    if (
      sj === mySeatIdxNow &&
      mySeatNow &&
      Math.hypot(mySeatNow.currentPos.x - sx, mySeatNow.currentPos.z - sz) < 0.65
    ) {
      continue;
    }
    const sOb = _stoolObstaclePool[sj];
    sOb.x = sx;
    sOb.z = sz;
    _activeObstacles.push(sOb);
  }
  return mySeatNow;
}
