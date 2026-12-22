export interface RemotePoseSmootherState {
  initialized: boolean;
  lastSampleAt: number;
  lastRawX: number;
  lastRawY: number;
  lastRawZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  vx: number;
  vy: number;
  vz: number;
  sampleRecvAt: number;
}

export interface RemotePoseSampleInput {
  x: number;
  y: number;
  z: number;
  yaw: number;
  stance?: string;
  updatedAt: number;
}

export function createRemotePoseSmootherState(): RemotePoseSmootherState {
  return {
    initialized: false,
    lastSampleAt: 0,
    lastRawX: 0,
    lastRawY: 0,
    lastRawZ: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    sampleRecvAt: 0,
  };
}

export function resetRemotePoseSmootherState(state: RemotePoseSmootherState): void {
  state.initialized = false;
  state.lastSampleAt = 0;
  state.lastRawX = 0;
  state.lastRawY = 0;
  state.lastRawZ = 0;
  state.targetX = 0;
  state.targetY = 0;
  state.targetZ = 0;
  state.vx = 0;
  state.vy = 0;
  state.vz = 0;
  state.sampleRecvAt = 0;
}

export function stepRemotePoseSmoothing(params: {
  state: RemotePoseSmootherState;
  currentX: number;
  currentY: number;
  currentZ: number;
  currentYaw: number;
  sample: RemotePoseSampleInput;
  nowMs: number;
  dt: number;
  maxSpeed?: number;
  teleportDist?: number;
  maxExtrapSec?: number;
  dampLambda?: number;
  yawLambda?: number;
}): { x: number; y: number; z: number; yaw: number; snapped: boolean } {
  const {
    state,
    currentX,
    currentY,
    currentZ,
    currentYaw,
    sample,
    nowMs,
    dt,
    maxSpeed = 10.5,
    teleportDist = 5.0,
    maxExtrapSec = 0.11,
    dampLambda = 14,
    yawLambda = 14,
  } = params;

  const isNewSample =
    !state.initialized ||
    sample.updatedAt !== state.lastSampleAt ||
    Math.abs(sample.x - state.lastRawX) > 1e-4 ||
    Math.abs(sample.y - state.lastRawY) > 1e-4 ||
    Math.abs(sample.z - state.lastRawZ) > 1e-4;

  if (isNewSample) {
    const dtSample = Math.max(0.04, Math.min(0.35, (nowMs - state.sampleRecvAt) / 1000));

    if (
      state.initialized &&
      Math.hypot(sample.x - state.targetX, sample.z - state.targetZ) > teleportDist
    ) {
      state.vx = 0;
      state.vy = 0;
      state.vz = 0;
      state.lastSampleAt = sample.updatedAt;
      state.lastRawX = sample.x;
      state.lastRawY = sample.y;
      state.lastRawZ = sample.z;
      state.targetX = sample.x;
      state.targetY = sample.y;
      state.targetZ = sample.z;
      state.sampleRecvAt = nowMs;
      return { x: sample.x, y: sample.y, z: sample.z, yaw: sample.yaw, snapped: true };
    }

    if (!state.initialized) {
      state.vx = 0;
      state.vy = 0;
      state.vz = 0;
      state.lastSampleAt = sample.updatedAt;
      state.lastRawX = sample.x;
      state.lastRawY = sample.y;
      state.lastRawZ = sample.z;
      state.targetX = sample.x;
      state.targetY = sample.y;
      state.targetZ = sample.z;
      state.sampleRecvAt = nowMs;
      state.initialized = true;
      if (Math.hypot(sample.x - currentX, sample.z - currentZ) > teleportDist) {
        return { x: sample.x, y: sample.y, z: sample.z, yaw: sample.yaw, snapped: true };
      }
    } else {
      if (sample.stance === 'standing' || sample.stance === 'seated') {
        state.vx = 0;
        state.vy = 0;
        state.vz = 0;
      } else {
        let rawVx = (sample.x - state.targetX) / dtSample;
        let rawVy = (sample.y - state.targetY) / dtSample;
        let rawVz = (sample.z - state.targetZ) / dtSample;
        const horizSpeed = Math.hypot(rawVx, rawVz);
        if (horizSpeed > maxSpeed && horizSpeed > 1e-6) {
          const scale = maxSpeed / horizSpeed;
          rawVx *= scale;
          rawVz *= scale;
        }
        if (Math.abs(rawVy) > maxSpeed) {
          rawVy = Math.sign(rawVy) * maxSpeed;
        }
        state.vx = state.vx * 0.35 + rawVx * 0.65;
        state.vy = state.vy * 0.35 + rawVy * 0.65;
        state.vz = state.vz * 0.35 + rawVz * 0.65;
      }
      state.lastSampleAt = sample.updatedAt;
      state.lastRawX = sample.x;
      state.lastRawY = sample.y;
      state.lastRawZ = sample.z;
      state.targetX = sample.x;
      state.targetY = sample.y;
      state.targetZ = sample.z;
      state.sampleRecvAt = nowMs;
      state.initialized = true;
    }
  }

  const ageSec = Math.max(0, (nowMs - state.sampleRecvAt) / 1000);
  const extrap =
    ageSec <= maxExtrapSec ? ageSec : maxExtrapSec * Math.exp(-(ageSec - maxExtrapSec) * 10);
  const predX = state.targetX + state.vx * extrap;
  const predZ = state.targetZ + state.vz * extrap;
  const predY = state.targetY + state.vy * Math.min(extrap, 0.05);

  const clampedDt = Math.max(0, Math.min(0.1, dt));
  const alpha = 1 - Math.exp(-dampLambda * clampedDt);
  const yawAlpha = 1 - Math.exp(-yawLambda * clampedDt);

  const x = currentX + (predX - currentX) * alpha;
  const y = currentY + (predY - currentY) * alpha;
  const z = currentZ + (predZ - currentZ) * alpha;

  let yawDiff = (sample.yaw - currentYaw) % (Math.PI * 2);
  if (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  const yaw = currentYaw + yawDiff * yawAlpha;

  return { x, y, z, yaw, snapped: false };
}

/** How long an unchanged remote pose stays valid: the server keeps poses this long and clients must match. */
export const POSE_KEEP_MS = 5 * 60 * 1000;
