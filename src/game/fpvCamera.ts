import { Language, Phase, Player, PropType, RoleId } from '../types/game';

export type CameraViewPreset = 'campfire' | 'first_person' | 'third_person' | 'overhead';

/** The four views, in the order of the menu buttons and of the B key. */
export const CAMERA_VIEWS: readonly CameraViewPreset[] = ['campfire', 'first_person', 'third_person', 'overhead'];

export function isDirectLookCameraPreset(preset: CameraViewPreset): boolean {
  return preset === 'first_person' || preset === 'third_person';
}

export type CharacterStance = 'seated' | 'standing' | 'crouching';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface FpvPoseResult {
  eyePos: Vec3Like;
  lookTarget: Vec3Like;
  forward: Vec3Like;
  right: Vec3Like;
  headRoll: number;
}

export interface VerticalPhysicsState {
  yOffset: number;
  worldY: number;
  vy: number;
  isGrounded: boolean;
  isSwimming: boolean;
  isWading: boolean;
  waterDepth: number;
  speedMultiplier: number;
  crouchBlend: number;
  landedThisFrame: boolean;
  splashedThisFrame: boolean;
}

export interface ContextualInteractionPrompt {
  icon: string;
  actionLabel: string;
  targetName: string;
  detail: string;
  canInteract: boolean;
  tone: 'vote' | 'prop' | 'night' | 'info' | 'blocked';
}

/**
 * Dynamically scales the campfire seating circle radius based on player count so that
 * larger matches (10-20 players) expand gracefully without characters sitting cramped together.
 * Guarantees at least ~2.25m arc spacing between adjacent stools.
 */
export function computeCampfireCircleRadius(playerCount: number): number {
  const safeCount = Math.max(4, Math.min(24, Math.round(playerCount)));
  // Tight ring (4m up to 8 players) so faces stay large; seats stay more than 3m apart.
  const arcFloor = (safeCount * 3.1) / (2 * Math.PI);
  return Number(Math.max(4, Math.min(10.2, arcFloor)).toFixed(2));
}

/**
 * World angle of seat `i` of `n` on the ring (PI/2 = camera side). Turned half a step so no puppet sits dead
 * centre in front of the fire, then spread out at the two sides, where perspective stacks neighbours.
 * The test beside this file holds the face / fire occlusion limits for 4-20 seats.
 */
export function seatAngle(i: number, n: number): number {
  const t = ((i + 0.5) / Math.max(1, n)) * Math.PI * 2;
  return Math.PI / 2 + t - 0.15 * Math.sin(2 * t);
}

export interface ScreenSafeArea {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface RingFraming {
  dist: number;
  lookY: number;
  fov: number;
  polar: number;
}

/** Fov, pitch and HUD-free area per screen shape (art bible 1.3). */
export function ringCameraProfile(width: number, height: number) {
  const aspect = width / Math.max(1, height);
  if (aspect >= 1.2 && height < 560)
    return { fov: 42, polar: 0.34, safe: { top: 48, bottom: 72, left: 60, right: 60 }, topLimit: 0.287 * height };
  if (aspect >= 1.2)
    return { fov: 46, polar: 0.36, safe: { top: 76, bottom: 104, left: 24, right: 24 }, topLimit: 0.3625 * height };
  if (aspect < 0.75)
    return { fov: 54, polar: 0.419, safe: { top: 112, bottom: 168, left: 6, right: 6 }, topLimit: 0.355 * height };
  return { fov: 50, polar: 0.349, safe: { top: 84, bottom: 120, left: 16, right: 16 }, topLimit: 0.36 * height };
}

/** Screen position of a world point for a camera at pitch `polar`, distance `dist`, looking at (0, lookY, 0). */
export function projectFromRingCamera(
  point: Vec3Like,
  view: { width: number; height: number; fov: number; polar: number; dist: number; lookY: number }
): { x: number; y: number; depth: number } {
  const camY = Math.sin(view.polar) * view.dist;
  const camZ = Math.cos(view.polar) * view.dist;
  const len = Math.hypot(view.lookY - camY, camZ);
  const fy = (view.lookY - camY) / len;
  const fz = -camZ / len;
  const dy = point.y - camY;
  const dz = point.z - camZ;
  const depth = dy * fy + dz * fz;
  const up = -dy * fz + dz * fy;
  const focal = view.height / 2 / Math.tan((view.fov * Math.PI) / 360);
  return { x: view.width / 2 + (point.x * focal) / depth, y: view.height / 2 - (up * focal) / depth, depth };
}

/**
 * Closest camera (distance + look height) that keeps every seat between the HUD bars: the lowest
 * point sits on the bottom safe edge, the sides stay inside, the highest stays under `topLimit`.
 */
export function fitCameraToRing(params: {
  width: number;
  height: number;
  radius: number;
  seats: number;
  fov: number;
  polar: number;
  safe: ScreenSafeArea;
  topLimit: number;
  maxDist?: number;
  /** Ground each seat needs in front and behind (its stool and ring): it shows when the camera looks down. */
  depth?: number;
}): RingFraming {
  const { width, height, radius, seats, polar, safe, topLimit, maxDist = 48, depth = 0 } = params;
  const points: Vec3Like[] = [];
  for (let i = 0; i < Math.max(1, seats); i++) {
    const a = seatAngle(i, seats);
    for (const dx of [-0.42, 0.42])
      for (const dz of depth ? [-depth, depth] : [0])
        for (const y of [0, 1, 1.8, 2.15]) points.push({ x: Math.cos(a) * radius + dx, y, z: Math.sin(a) * radius + dz });
  }
  const measure = (dist: number, fov: number) => {
    let lo = -6;
    let hi = 30;
    let lookY = 0;
    let fits = false;
    for (let it = 0; it < 30; it++) {
      lookY = (lo + hi) / 2;
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      for (const point of points) {
        const s = projectFromRingCamera(point, { width, height, fov, polar, dist, lookY });
        left = Math.min(left, s.x);
        right = Math.max(right, s.x);
        top = Math.min(top, s.y);
        bottom = Math.max(bottom, s.y);
      }
      fits = left >= safe.left && right <= width - safe.right && top >= topLimit;
      // Looking higher pushes everything down the screen.
      if (bottom > height - safe.bottom) hi = lookY;
      else lo = lookY;
    }
    return { fits, lookY };
  };

  let fov = params.fov;
  let lo = 8;
  let hi = 70;
  for (let it = 0; it < 26; it++) {
    const mid = (lo + hi) / 2;
    if (measure(mid, fov).fits) hi = mid;
    else lo = mid;
  }
  let dist = hi;
  if (dist > maxDist) {
    // Map walls cap the distance: widen the lens instead.
    dist = maxDist;
    while (fov < 72 && !measure(dist, fov).fits) fov += 2;
  }
  return { dist, lookY: measure(dist, fov).lookY, fov, polar };
}

/**
 * Computes the default yaw angle (in radians) so that a player sitting at `seatAngle`
 * on the village circle initially looks straight inward toward the central campfire (0, 0, 0).
 */
export function computeDefaultFpvYawFromSeatAngle(seatAngle: number): number {
  const dirX = -Math.cos(seatAngle);
  const dirZ = -Math.sin(seatAngle);
  return Math.atan2(dirX, dirZ);
}

/**
 * Computes yaw facing inward from an arbitrary XZ position toward the campfire origin (0, 0),
 * falling back to `fallbackSeatAngle` if standing directly on the origin.
 */
export function computeFpvYawTowardOrigin(
  pos: { x: number; z: number },
  fallbackSeatAngle = Math.PI / 2
): number {
  if (Math.hypot(pos.x, pos.z) < 0.25) {
    return computeDefaultFpvYawFromSeatAngle(fallbackSeatAngle);
  }
  return Math.atan2(-pos.x, -pos.z);
}

/**
 * Computes the normalized 3D view ray from `eyePos` to `lookTarget`.
 * Matches actual rendered center-screen aim in both FPV and over-the-shoulder TPV.
 */
export function computeCameraViewRay(eyePos: Vec3Like, lookTarget: Vec3Like): Vec3Like {
  const dx = lookTarget.x - eyePos.x;
  const dy = lookTarget.y - eyePos.y;
  const dz = lookTarget.z - eyePos.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return { x: 0, y: 0, z: -1 };
  return { x: dx / len, y: dy / len, z: dz / len };
}

/**
 * Clamps vertical pitch in First-Person view to prevent neck-flipping.
 */
export function clampFpvPitch(pitch: number, minPitch = -0.68, maxPitch = 0.68): number {
  return Math.max(minPitch, Math.min(maxPitch, pitch));
}

/**
 * Pure 3D vertical movement kinematics for jumping (Space), gravity, ledge falling,
 * step-up onto obstacles, crouching (Ctrl), shallow wading, and deep-water swimming buoyancy!
 * Backward compatible when `worldY` / `supportY` / `waterSurfaceY` are omitted.
 */
export function stepCharacterVerticalPhysics(params: {
  yOffset: number;
  vy: number;
  isGrounded: boolean;
  crouchBlend: number;
  jumpRequested: boolean;
  isCrouching: boolean;
  canJump: boolean;
  dt: number;
  /** Current world-space foot Y (if omitted, defaults to supportY + yOffset). */
  worldY?: number;
  /** Highest solid ground or obstacle top directly beneath the player (default 0). */
  supportY?: number;
  /** World-space water surface Y at player's XZ, or null if dry land. */
  waterSurfaceY?: number | null;
  /** True while player holds Space in water to tread up / vault onto ledges/piers. */
  swimUpInput?: boolean;
  /** True while player was swimming on previous tick (for hysteresis). */
  wasSwimming?: boolean;
}): VerticalPhysicsState {
  const {
    jumpRequested,
    isCrouching,
    canJump,
    dt,
    supportY = 0,
    waterSurfaceY = null,
    swimUpInput = false,
    wasSwimming = false,
  } = params;
  const clampedDt = Math.max(0, Math.min(0.1, dt));
  let { vy, isGrounded, crouchBlend } = params;
  let worldY = params.worldY ?? supportY + params.yOffset;
  let landedThisFrame = false;
  let splashedThisFrame = false;

  const GRAVITY = -19.5;
  const JUMP_VELOCITY = 7.45; // ~1.42m jump peak — clears/lands on crates, planters, curbs & boulders
  const STEP_UP_MAX = 0.45;
  const SWIM_DEPTH_ENTER = 0.86;
  const SWIM_DEPTH_EXIT = 0.68;
  const WADE_DEPTH_MIN = 0.22;
  const SWIM_FLOAT_OFFSET = 1.06; // Chest & head cleanly above water surface while swimming

  const waterDepth =
    waterSurfaceY !== null && Number.isFinite(waterSurfaceY)
      ? Math.max(0, waterSurfaceY - supportY)
      : 0;

  // Determine whether character is currently buoyant/swimming in deep water
  const submersion =
    waterSurfaceY !== null && Number.isFinite(waterSurfaceY)
      ? waterSurfaceY - worldY
      : -10;

  let isSwimming = false;
  if (waterSurfaceY !== null && Number.isFinite(waterSurfaceY)) {
    if (wasSwimming) {
      isSwimming = waterDepth >= SWIM_DEPTH_EXIT && submersion > 0.34;
    } else {
      isSwimming = waterDepth >= SWIM_DEPTH_ENTER && submersion >= 0.78;
    }
  }

  if (isSwimming && !wasSwimming) {
    splashedThisFrame = true;
    // Dampen plunge velocity when hitting deep water
    vy *= 0.35;
  }

  if (isSwimming && waterSurfaceY !== null) {
    isGrounded = false;
    const floatFeetY = waterSurfaceY - SWIM_FLOAT_OFFSET;
    const isVaultingUp = canJump && (jumpRequested || (swimUpInput && vy >= 0));
    if (!isVaultingUp) {
      // Buoyancy spring smoothly holds chest & head at water surface
      const depthBelowFloat = floatFeetY - worldY;
      const buoyancyAccel = depthBelowFloat * 16.0 - vy * 5.2;
      vy += buoyancyAccel * clampedDt;
    }

    // Pressing Space while swimming gives a strong upward kick / vault to climb onto piers or banks!
    if ((jumpRequested || swimUpInput) && canJump) {
      if (jumpRequested) {
        vy = Math.max(vy, 7.8);
      } else {
        vy = Math.max(vy, Math.min(7.4, vy + 22.0 * clampedDt));
      }
    }

    worldY += vy * clampedDt;
    // Never sink beneath the seabed/riverbed
    if (worldY < supportY) {
      worldY = supportY;
      if (vy < 0) vy = 0;
    }
    // If the player vaulted high enough above water surface, exit swim cleanly into jump arc
    if (waterSurfaceY - worldY < 0.32 && vy > 2.0) {
      isSwimming = false;
    }
  } else {
    // Dry land, obstacles, or shallow wading
    if (isGrounded) {
      const diff = supportY - worldY;
      if (diff > 0 && diff <= STEP_UP_MAX) {
        // Smooth step-up onto curbs, low steps, pier ramps, or low rocks
        worldY = supportY;
        vy = 0;
      } else if (diff < -0.14) {
        // Stepped off a ledge, pier edge, crate, or bridge — fall naturally under gravity!
        isGrounded = false;
      } else if (Math.abs(diff) <= 0.14) {
        worldY = supportY;
      }
    }

    if (jumpRequested && isGrounded && canJump) {
      vy = JUMP_VELOCITY;
      isGrounded = false;
    }

    if (!isGrounded || worldY > supportY + 0.001 || vy > 0) {
      const prevY = worldY;
      vy += GRAVITY * clampedDt;
      worldY += vy * clampedDt;

      // Splash VFX when plunging into deep water from a jump/pier
      if (
        waterSurfaceY !== null &&
        prevY > waterSurfaceY - 0.15 &&
        worldY <= waterSurfaceY - 0.15 &&
        vy < -2.2
      ) {
        splashedThisFrame = true;
      }

      if (worldY <= supportY) {
        worldY = supportY;
        if (vy < -1.5) landedThisFrame = true;
        vy = 0;
        isGrounded = true;
      }
    }
  }

  const isWading = !isSwimming && waterSurfaceY !== null && waterDepth >= WADE_DEPTH_MIN && worldY <= waterSurfaceY;
  const targetCrouch = isCrouching && isGrounded && !isSwimming ? (isWading ? 0.22 : 1) : 0;
  const crouchLerp = 1 - Math.exp(-12 * clampedDt);
  crouchBlend += (targetCrouch - crouchBlend) * crouchLerp;
  if (Math.abs(crouchBlend - targetCrouch) < 0.002) {
    crouchBlend = targetCrouch;
  }

  const speedMultiplier = isSwimming ? 0.72 : isWading ? 0.68 : 1.0;
  const yOffset = Math.max(0, worldY - supportY);

  return {
    yOffset,
    worldY,
    vy,
    isGrounded,
    isSwimming,
    isWading,
    waterDepth,
    speedMultiplier,
    crouchBlend,
    landedThisFrame,
    splashedThisFrame,
  };
}

/**
 * Computes the First-Person eye position, forward/right basis vectors, head roll, and lookAt target
 * given the character's world position, stance (seated/standing/crouching), jump height, sprint state,
 * yaw, pitch, and walking/breathing bob parameters.
 */
export function computeFpvCameraPose(params: {
  charPos: Vec3Like;
  isGhost: boolean;
  yaw: number;
  pitch: number;
  elapsedSec: number;
  isMoving: boolean;
  stance?: CharacterStance;
  isSprinting?: boolean;
  jumpHeight?: number;
  crouchBlend?: number;
  groundY?: number;
  strafeInput?: number;
}): FpvPoseResult {
  const {
    charPos,
    isGhost,
    yaw,
    pitch,
    elapsedSec,
    isMoving,
    stance = 'seated',
    isSprinting = false,
    jumpHeight = 0,
    crouchBlend = stance === 'crouching' ? 1 : 0,
    groundY = 0,
    strafeInput = 0,
  } = params;
  const clampedPitch = clampFpvPitch(pitch);

  const cosPitch = Math.cos(clampedPitch);
  const sinPitch = Math.sin(clampedPitch);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);

  // Forward unit vector in 3D space
  const forward: Vec3Like = {
    x: sinYaw * cosPitch,
    y: sinPitch,
    z: cosYaw * cosPitch,
  };

  // Right unit vector on the horizontal XZ plane (Forward_XZ x Up)
  const right: Vec3Like = {
    x: -cosYaw,
    y: 0,
    z: sinYaw,
  };

  // Realistic human eye heights: seated on stool (~1.50m), standing (~1.82m), crouched (~1.30m)
  let baseEyeY: number;
  if (isGhost) {
    baseEyeY = charPos.y + 1.05;
  } else if (stance === 'seated') {
    baseEyeY = groundY + 1.54 + jumpHeight;
  } else {
    const standingEyeY = 1.82;
    const crouchedEyeY = 1.28;
    const blendedHeight = standingEyeY - (standingEyeY - crouchedEyeY) * Math.max(0, Math.min(1, crouchBlend));
    baseEyeY = groundY + blendedHeight + jumpHeight;
  }

  // Natural breathing & figure-8 walk/sprint stride bob (muted while airborne)
  const groundedFactor = jumpHeight > 0.04 ? 0.15 : 1;
  const bobFreq = !isMoving
    ? 2.1
    : isSprinting
    ? 13.8
    : crouchBlend > 0.5
    ? 7.2
    : 10.4;
  const bobAmpY = (!isMoving ? 0.011 : isSprinting ? 0.072 : crouchBlend > 0.5 ? 0.028 : 0.048) * groundedFactor;
  const bobAmpSide = (!isMoving ? 0.003 : isSprinting ? 0.036 : crouchBlend > 0.5 ? 0.014 : 0.022) * groundedFactor;

  const bobY = Math.sin(elapsedSec * bobFreq) * bobAmpY;
  const bobSide = Math.cos(elapsedSec * (bobFreq * 0.5)) * bobAmpSide;

  // Subtle camera roll from strafing + stride weight shift
  const strideRoll = isMoving ? Math.cos(elapsedSec * (bobFreq * 0.5)) * (isSprinting ? 0.018 : 0.01) * groundedFactor : 0;
  const headRoll = -strafeInput * 0.024 + strideRoll;

  // Offset eye slightly forward so it clears collar/hood geometry cleanly
  const forwardOffset = stance === 'seated' ? 0.15 : 0.17;
  const eyePos: Vec3Like = {
    x: charPos.x + sinYaw * forwardOffset + right.x * bobSide,
    y: baseEyeY + bobY,
    z: charPos.z + cosYaw * forwardOffset + right.z * bobSide,
  };

  const lookDist = 10;
  const lookTarget: Vec3Like = {
    x: eyePos.x + forward.x * lookDist,
    y: eyePos.y + forward.y * lookDist,
    z: eyePos.z + forward.z * lookDist,
  };

  return {
    eyePos,
    lookTarget,
    forward,
    right,
    headRoll,
  };
}

/**
 * Computes a behind-the-back (Third-Person Over-the-Shoulder) camera pose that shares
 * the exact yaw/pitch aiming convention of First-Person View so mouse-look, WASD movement,
 * and center crosshair targeting feel identical while keeping the player's own 3D body visible.
 */
export function computeThirdPersonCameraPose(params: {
  charPos: Vec3Like;
  yaw: number;
  pitch: number;
  isGhost: boolean;
  elapsedSec: number;
  isMoving: boolean;
  stance?: CharacterStance;
  isSprinting?: boolean;
  jumpHeight?: number;
  crouchBlend?: number;
  groundY?: number;
  strafeInput?: number;
  distance?: number;
  shoulderOffset?: number;
  minCameraY?: number;
}): FpvPoseResult {
  const {
    charPos,
    yaw,
    pitch,
    isGhost,
    elapsedSec,
    isMoving,
    stance = 'seated',
    isSprinting = false,
    jumpHeight = 0,
    crouchBlend = stance === 'crouching' ? 1 : 0,
    groundY = 0,
    strafeInput = 0,
    distance = 3.95,
    shoulderOffset = 0.72,
    minCameraY = groundY + 0.55,
  } = params;

  const clampedPitch = clampFpvPitch(pitch, -0.58, 0.56);
  const cosPitch = Math.cos(clampedPitch);
  const sinPitch = Math.sin(clampedPitch);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);

  const forward: Vec3Like = {
    x: sinYaw * cosPitch,
    y: sinPitch,
    z: cosYaw * cosPitch,
  };

  const right: Vec3Like = {
    x: -cosYaw,
    y: 0,
    z: sinYaw,
  };

  let pivotBaseY: number;
  if (isGhost) {
    pivotBaseY = charPos.y + 1.25;
  } else if (stance === 'seated') {
    pivotBaseY = groundY + 1.48 + jumpHeight;
  } else {
    const standingPivotY = 1.72;
    const crouchedPivotY = 1.24;
    const blended = standingPivotY - (standingPivotY - crouchedPivotY) * Math.max(0, Math.min(1, crouchBlend));
    pivotBaseY = groundY + blended + jumpHeight;
  }

  const groundedFactor = jumpHeight > 0.04 ? 0.2 : 1;
  const bobFreq = !isMoving ? 1.8 : isSprinting ? 12.6 : 9.4;
  const bobY = Math.sin(elapsedSec * bobFreq) * (!isMoving ? 0.008 : isSprinting ? 0.042 : 0.024) * groundedFactor;

  const pivotX = charPos.x + right.x * shoulderOffset;
  const pivotY = pivotBaseY + bobY;
  const pivotZ = charPos.z + right.z * shoulderOffset;

  const sprintZoomOut = isSprinting && isMoving ? 0.35 : 0;
  const effectiveDist = distance + sprintZoomOut;

  const rawCamX = pivotX - forward.x * effectiveDist;
  const rawCamY = pivotY - forward.y * effectiveDist + 0.64;
  const rawCamZ = pivotZ - forward.z * effectiveDist;

  const eyePos: Vec3Like = {
    x: rawCamX,
    y: Math.max(minCameraY, rawCamY),
    z: rawCamZ,
  };

  const lookDist = 18;
  const lookTarget: Vec3Like = {
    x: pivotX + forward.x * lookDist,
    y: pivotY + forward.y * lookDist,
    z: pivotZ + forward.z * lookDist,
  };

  const headRoll = -strafeInput * 0.014;

  return {
    eyePos,
    lookTarget,
    forward,
    right,
    headRoll,
  };
}

/**
 * Resolves central campfire collision with smooth tangential deflection so walking
 * straight into the fire pit slides cleanly around it instead of stalling dead,
 * while also clamping outer clearing radius.
 */
export function clampAndSlideCampfireCollision(params: {
  currentX: number;
  currentZ: number;
  moveWorldX: number;
  moveWorldZ: number;
  stepDist: number;
  minRadius?: number;
  maxRadius?: number;
}): { nextX: number; nextZ: number } {
  const {
    currentX,
    currentZ,
    moveWorldX,
    moveWorldZ,
    stepDist,
    minRadius = 1.85,
    maxRadius = 24.0,
  } = params;

  let nextX = currentX + moveWorldX * stepDist;
  let nextZ = currentZ + moveWorldZ * stepDist;

  const distFromCenter = Math.hypot(nextX, nextZ);
  if (distFromCenter < minRadius) {
    const currR = Math.hypot(currentX, currentZ);
    const radX = currR > 1e-4 ? currentX / currR : 0;
    const radZ = currR > 1e-4 ? currentZ / currR : 1;
    // Right-hand tangent around the fire when facing inward
    const tanX = radZ;
    const tanZ = -radX;
    const dotRad = moveWorldX * radX + moveWorldZ * radZ;
    const dotTan = moveWorldX * tanX + moveWorldZ * tanZ;

    if (dotRad < 0 && stepDist > 1e-5) {
      const side = Math.abs(dotTan) > 0.08 ? Math.sign(dotTan) : 1;
      const penetration = Math.max(0, minRadius - distFromCenter);
      const slideDist = Math.max(Math.abs(dotTan) * stepDist, penetration * 0.78);
      const surfX = radX * minRadius + tanX * side * slideDist;
      const surfZ = radZ * minRadius + tanZ * side * slideDist;
      const surfR = Math.hypot(surfX, surfZ);
      const scale = surfR > 1e-4 ? minRadius / surfR : 1;
      nextX = surfX * scale;
      nextZ = surfZ * scale;
    } else if (distFromCenter > 1e-4) {
      const scale = minRadius / distFromCenter;
      nextX *= scale;
      nextZ *= scale;
    } else {
      nextX = radX * minRadius;
      nextZ = radZ * minRadius;
    }
  } else if (distFromCenter > maxRadius) {
    const scale = maxRadius / distFromCenter;
    nextX *= scale;
    nextZ *= scale;
  }

  return { nextX, nextZ };
}

/**
 * Computes world-space XZ movement delta in First-Person mode from local input
 * (inputZ < 0 = W/Forward, inputZ > 0 = S/Backward, inputX > 0 = D/Right, inputX < 0 = A/Left).
 * Expanded default maxRadius (24m) supports open clearing + tent/forest perimeter exploration.
 */
export function computeFpvMovementStep(params: {
  yaw: number;
  inputX: number;
  inputZ: number;
  speed: number;
  dt: number;
  currentX: number;
  currentZ: number;
  maxRadius?: number;
  minRadius?: number;
}): { nextX: number; nextZ: number; moveWorldX: number; moveWorldZ: number } {
  const {
    yaw,
    inputX,
    inputZ,
    speed,
    dt,
    currentX,
    currentZ,
    maxRadius = 24.0,
    minRadius = 1.85,
  } = params;
  const forwardAmount = -inputZ; // W produces inputZ = -1 -> forwardAmount = +1
  const strafeAmount = inputX; // D produces inputX = +1 -> strafeAmount = +1

  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const rightX = -cosYaw;
  const rightZ = sinYaw;

  let moveWorldX = sinYaw * forwardAmount + rightX * strafeAmount;
  let moveWorldZ = cosYaw * forwardAmount + rightZ * strafeAmount;

  const mag = Math.hypot(moveWorldX, moveWorldZ);
  if (mag > 1e-5) {
    moveWorldX /= mag;
    moveWorldZ /= mag;
  }

  const { nextX, nextZ } = clampAndSlideCampfireCollision({
    currentX,
    currentZ,
    moveWorldX,
    moveWorldZ,
    stepDist: speed * dt,
    minRadius,
    maxRadius,
  });

  return { nextX, nextZ, moveWorldX, moveWorldZ };
}

/**
 * Finds the best target player seat within the First-Person center crosshair cone.
 */
export function findFpvCrosshairTarget(params: {
  eyePos: Vec3Like;
  forward: Vec3Like;
  candidates: Array<{ playerId: string; pos: Vec3Like; visible: boolean }>;
  selfPlayerId: string;
  minCosineThreshold?: number;
  maxDistance?: number;
}): string | null {
  const {
    eyePos,
    forward,
    candidates,
    selfPlayerId,
    minCosineThreshold = 0.955, // ~17 degrees cone
    maxDistance = 26,
  } = params;

  let bestId: string | null = null;
  let bestScore = -1;

  for (const c of candidates) {
    if (!c.visible || !c.playerId || c.playerId === selfPlayerId) continue;
    const dx = c.pos.x - eyePos.x;
    const dy = c.pos.y - eyePos.y;
    const dz = c.pos.z - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.3 || dist > maxDistance) continue;

    const invDist = 1 / dist;
    const dot = (dx * forward.x + dy * forward.y + dz * forward.z) * invDist;

    if (dot >= minCosineThreshold && dot > bestScore) {
      bestScore = dot;
      bestId = c.playerId;
    }
  }

  return bestId;
}

/**
 * Resolves the exact contextual interaction label when aiming at a player (or campfire) in First-Person View,
 * replacing vague "Interact" prompts with specific phase/role/tool actions.
 */
export function getContextualInteractionPrompt(params: {
  phase: Phase;
  me: Pick<Player, 'id' | 'roleId' | 'isAlive' | 'hasUsedPoison' | 'hasUsedPower'>;
  target: Pick<Player, 'id' | 'name' | 'isAlive'> | null;
  isCampfireTarget?: boolean;
  isOwnSeatTarget?: boolean;
  isUserRoaming?: boolean;
  activePropTool: PropType | null;
  currentNightStep: RoleId | null;
  isPlayerAwakeAtNight: boolean;
  lang: Language;
  /** Small table, first night: the Witch's poison stays in the bottle. */
  poisonBarred?: boolean;
}): ContextualInteractionPrompt | null {
  const {
    phase,
    me,
    target,
    isCampfireTarget = false,
    isOwnSeatTarget = false,
    isUserRoaming = false,
    activePropTool,
    currentNightStep,
    isPlayerAwakeAtNight,
    lang,
  } = params;
  const isVi = lang === 'vi';

  if (isOwnSeatTarget && isUserRoaming && me.isAlive) {
    return {
      icon: '🪑',
      actionLabel: isVi ? 'Ngồi lại vào ghế của bạn' : 'Sit back on your stool',
      targetName: isVi ? 'Ghế của bạn' : 'Your Stool',
      detail: isVi ? 'Nhấn [E], [X] hoặc chạm để ngồi xuống' : 'Press [E], [X] or tap to sit down',
      canInteract: true,
      tone: 'info',
    };
  }

  if (isCampfireTarget) {
    if (phase === 'day_voting' && me.isAlive) {
      return {
        icon: '🔥',
        actionLabel: isVi ? 'Bỏ phiếu trắng (Lửa Trại)' : 'Abstain Vote (Campfire)',
        targetName: isVi ? 'Lửa Trại' : 'Campfire',
        detail: isVi ? 'Nhấn [E] hoặc chạm để không treo cổ ai' : 'Press [E] or tap to abstain',
        canInteract: true,
        tone: 'vote',
      };
    }
    return null;
  }

  if (!target) return null;

  if (!me.isAlive) {
    return {
      icon: '👻',
      actionLabel: isVi ? `Quan sát ${target.name}` : `Spectating ${target.name}`,
      targetName: target.name,
      detail: isVi ? 'Hồn Ma chỉ có thể bay quan sát (chat & mic phòng chính đã khóa)' : 'Ghosts can only observe (main-room chat & mic locked)',
      canInteract: false,
      tone: 'blocked',
    };
  }

  // Throwing a held 3D prop takes top priority during daytime
  if (activePropTool && (phase === 'day_discussion' || phase === 'day_voting')) {
    const propLabels: Record<PropType, { icon: string; vi: string; en: string }> = {
      tomato: { icon: '🍅', vi: 'Ném Cà Chua vào', en: 'Throw Tomato at' },
      egg: { icon: '🥚', vi: 'Ném Trứng Thối vào', en: 'Throw Rotten Egg at' },
      rose: { icon: '💐', vi: 'Tặng Hoa Hồng cho', en: 'Toss Rose to' },
      water: { icon: '🪣', vi: 'Tạt Nước vào', en: 'Splash Water on' },
    };
    const p = propLabels[activePropTool];
    return {
      icon: p.icon,
      actionLabel: `${isVi ? p.vi : p.en} ${target.name}`,
      targetName: target.name,
      detail: isVi ? 'Nhấn [E] hoặc chạm để ném ngay' : 'Press [E] or tap to throw now',
      canInteract: true,
      tone: 'prop',
    };
  }

  if (!target.isAlive) {
    return {
      icon: '🪦',
      actionLabel: isVi ? `${target.name} đã tử vong` : `${target.name} is eliminated`,
      targetName: target.name,
      detail: isVi ? 'Không thể chọn mục tiêu đã chết' : 'Cannot target eliminated players',
      canInteract: false,
      tone: 'blocked',
    };
  }

  if (phase === 'day_voting') {
    return {
      icon: '⚖️',
      actionLabel: isVi ? `Chỉ tay bỏ phiếu treo cổ ${target.name}` : `Point & Vote to lynch ${target.name}`,
      targetName: target.name,
      detail: isVi ? 'Nhấn [E] hoặc chạm để dồn phiếu' : 'Press [E] or tap to cast your vote',
      canInteract: true,
      tone: 'vote',
    };
  }

  if (phase === 'night') {
    if (!isPlayerAwakeAtNight) {
      return null;
    }
    if (currentNightStep === 'hunter') {
      if (target.id === me.id) {
        return {
          icon: '🎯',
          actionLabel: isVi ? 'Không thể tự ghim chính mình' : 'Cannot mark yourself',
          targetName: target.name,
          detail: isVi ? 'Chọn người khác hoặc bấm Không ghim' : 'Pick another player or choose No Mark',
          canInteract: false,
          tone: 'blocked',
        };
      }
      return {
        icon: '🎯',
        actionLabel: isVi ? `Ghim đạn vào ${target.name}` : `Mark ${target.name} with Hunter bullet`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để ghim (kéo theo nếu bạn chết)' : 'Press [E] or tap to mark target',
        canInteract: true,
        tone: 'night',
      };
    }
    if (currentNightStep === 'werewolf') {
      return {
        icon: '🐺',
        actionLabel: isVi ? `Chọn cắn ${target.name}` : `Mark ${target.name} to bite`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để khóa con mồi' : 'Press [E] or tap to select prey',
        canInteract: true,
        tone: 'night',
      };
    }
    if (currentNightStep === 'seer') {
      return {
        icon: '🔮',
        actionLabel: isVi ? `Soi phe thật của ${target.name}` : `Inspect ${target.name}'s true aura`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để soi vai trò' : 'Press [E] or tap to divine role',
        canInteract: true,
        tone: 'night',
      };
    }
    if (currentNightStep === 'bodyguard') {
      return {
        icon: '🛡️',
        actionLabel: isVi ? `Bảo vệ ${target.name} đêm nay` : `Protect ${target.name} tonight`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để dựng khiên' : 'Press [E] or tap to shield target',
        canInteract: true,
        tone: 'night',
      };
    }
    if (currentNightStep === 'witch') {
      if (me.hasUsedPoison || me.hasUsedPower) {
        return {
          icon: '🧪',
          actionLabel: isVi ? 'Đã hết Bình Độc' : 'Poison Potion Depleted',
          targetName: target.name,
          detail: isVi ? 'Bạn đã sử dụng bình độc ở đêm trước' : 'Poison potion was already used',
          canInteract: false,
          tone: 'blocked',
        };
      }
      if (params.poisonBarred) {
        return {
          icon: '🧪',
          actionLabel: isVi ? 'Bình Độc đang khóa' : 'Poison is locked',
          targetName: target.name,
          detail: isVi ? 'Đêm đầu chưa dùng được' : 'Not on the first night',
          canInteract: false,
          tone: 'blocked',
        };
      }
      return {
        icon: '🧪',
        actionLabel: isVi ? `Ném Bình Độc hạ gục ${target.name}` : `Throw Poison Vial at ${target.name}`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để đầu độc' : 'Press [E] or tap to poison target',
        canInteract: true,
        tone: 'night',
      };
    }
    if (currentNightStep === 'cupid') {
      return {
        icon: '💘',
        actionLabel: isVi ? `Ghép đôi Tình Nhân: ${target.name}` : `Link Lover: ${target.name}`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để chọn ghép đôi' : 'Press [E] or tap to pair lover',
        canInteract: true,
        tone: 'night',
      };
    }
    if (currentNightStep === 'doppelganger') {
      return {
        icon: '🎭',
        actionLabel: isVi ? `Chọn hình mẫu sao chép: ${target.name}` : `Copy identity of ${target.name}`,
        targetName: target.name,
        detail: isVi ? 'Nhấn [E] hoặc chạm để liên kết Nhân Bản' : 'Press [E] or tap to link target',
        canInteract: true,
        tone: 'night',
      };
    }
  }

  // Day discussion: no centre-screen pill (it blocked the view); [E] select / [T] props keys still work.
  return null;
}

export function getNextCameraPreset(current: CameraViewPreset): CameraViewPreset {
  return CAMERA_VIEWS[(CAMERA_VIEWS.indexOf(current) + 1) % CAMERA_VIEWS.length];
}

export interface GhostFreeFlightResult {
  nextPos: Vec3Like;
  nextVelocity: { x: number; z: number };
  nextHoverHeight: number;
  nextFacingYaw: number;
  reachedDashTarget: boolean;
}

/** The spectral hover of a ghost. It is never sent: each screen adds its own, or a ghost at rest would send forever. */
export const ghostBob = (elapsedSec: number, phase: number) => Math.sin(elapsedSec * 2.8 + phase) * 0.24;
/** The hover of a ghost nobody steers. */
export const wanderBob = (elapsedSec: number, seatIndex: number) => Math.sin(elapsedSec * 2.6 + seatIndex * 1.37) * 0.28;

/**
 * Pure free-flight kinematics for a player's Ghost Soul.
 * Guarantees the ghost moves smoothly across the map and STAYS wherever the player stops
 * (smooth exponential deceleration + gentle bob in place — NEVER snapping back to an orbit).
 */
export function stepGhostFreeFlight(params: {
  currentPos: Vec3Like;
  velocity: { x: number; z: number };
  hoverHeight: number;
  facingYaw: number;
  cameraYaw: number;
  isDirectLook: boolean;
  inputX: number;
  inputZ: number;
  verticalInput: number; // +1 ascend (Space), -1 descend (Shift/Q), 0 maintain altitude
  isSprinting: boolean;
  dashTargetPos: { x: number; z: number } | null;
  groundY: number;
  elapsedSec: number;
  seatPhaseOffset?: number;
  dt: number;
  maxRadius?: number;
  minHoverAboveGround?: number;
  maxHoverAboveGround?: number;
}): GhostFreeFlightResult {
  const {
    currentPos,
    velocity,
    hoverHeight,
    facingYaw,
    cameraYaw,
    isDirectLook,
    inputX,
    inputZ,
    verticalInput,
    isSprinting,
    dashTargetPos,
    groundY,
    elapsedSec,
    seatPhaseOffset = 0,
    dt,
    maxRadius = 23.5,
    minHoverAboveGround = 0.85,
    maxHoverAboveGround = 6.2,
  } = params;

  const clampedDt = Math.max(0, Math.min(0.1, dt));
  const maxSpeed = isSprinting ? 11.4 : 7.2;
  let targetVx = 0;
  let targetVz = 0;
  let reachedDashTarget = false;
  let nextFacingYaw = facingYaw;

  const hasMoveInput = Math.hypot(inputX, inputZ) > 0.05;

  if (hasMoveInput) {
    let dirX = 0;
    let dirZ = 0;
    if (isDirectLook) {
      const forwardAmt = -inputZ;
      const strafeAmt = inputX;
      const sinY = Math.sin(cameraYaw);
      const cosY = Math.cos(cameraYaw);
      const rightX = -cosY;
      const rightZ = sinY;
      dirX = sinY * forwardAmt + rightX * strafeAmt;
      dirZ = cosY * forwardAmt + rightZ * strafeAmt;
    } else {
      const cosA = Math.cos(cameraYaw);
      const sinA = Math.sin(cameraYaw);
      dirX = inputX * cosA + inputZ * sinA;
      dirZ = -inputX * sinA + inputZ * cosA;
    }
    const mag = Math.hypot(dirX, dirZ) || 1;
    dirX /= mag;
    dirZ /= mag;
    targetVx = dirX * maxSpeed;
    targetVz = dirZ * maxSpeed;
    nextFacingYaw = Math.atan2(dirX, dirZ);
  } else if (dashTargetPos) {
    const dx = dashTargetPos.x - currentPos.x;
    const dz = dashTargetPos.z - currentPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.22) {
      const glideSpeed = Math.min(maxSpeed, Math.max(2.6, dist * 3.2));
      targetVx = (dx / dist) * glideSpeed;
      targetVz = (dz / dist) * glideSpeed;
      nextFacingYaw = Math.atan2(dx, dz);
    } else {
      reachedDashTarget = true;
    }
  } else if (isDirectLook) {
    // Gently align ghost facing with camera look yaw when hovering in third-person view
    const diff = Math.atan2(Math.sin(cameraYaw - facingYaw), Math.cos(cameraYaw - facingYaw));
    nextFacingYaw = facingYaw + diff * (1 - Math.exp(-7 * clampedDt));
  }

  // Smooth spectral acceleration & friction damping so ghost floats gently to a stop right where released
  const accelLambda = hasMoveInput || dashTargetPos ? 8.5 : 6.2;
  const blend = 1 - Math.exp(-accelLambda * clampedDt);
  let nextVx = velocity.x + (targetVx - velocity.x) * blend;
  let nextVz = velocity.z + (targetVz - velocity.z) * blend;
  if (!hasMoveInput && !dashTargetPos && Math.hypot(nextVx, nextVz) < 0.025) {
    nextVx = 0;
    nextVz = 0;
  }

  let nextX = currentPos.x + nextVx * clampedDt;
  let nextZ = currentPos.z + nextVz * clampedDt;

  // Clamp cleanly within expanded forest clearing radius (ghosts CAN float freely over the campfire!)
  const radialDist = Math.hypot(nextX, nextZ);
  if (radialDist > maxRadius && radialDist > 1e-4) {
    const scale = maxRadius / radialDist;
    nextX *= scale;
    nextZ *= scale;
  }

  // Smooth vertical altitude control (Space = ascend, Shift/Q = descend)
  const climbSpeed = 3.8;
  const nextHoverHeight = Math.max(
    minHoverAboveGround,
    Math.min(maxHoverAboveGround, hoverHeight + verticalInput * climbSpeed * clampedDt)
  );
  const spectralBob = ghostBob(elapsedSec, seatPhaseOffset);
  const nextY = groundY + nextHoverHeight + spectralBob;

  return {
    nextPos: { x: nextX, y: nextY, z: nextZ },
    nextVelocity: { x: nextVx, z: nextVz },
    nextHoverHeight,
    nextFacingYaw,
    reachedDashTarget,
  };
}

/**
 * Gentle autonomous waypoint-wandering helper for dead AI/bot ghosts so they drift
 * naturally around the village and hover near living players instead of orbiting in a rigid ring.
 */
export function computeBotGhostWanderStep(params: {
  currentPos: Vec3Like;
  wanderTarget: { x: number; z: number };
  waitTimer: number;
  facingYaw: number;
  groundY: number;
  elapsedSec: number;
  seatIndex: number;
  circleRadius: number;
  dt: number;
}): {
  nextPos: Vec3Like;
  nextWanderTarget: { x: number; z: number };
  nextWaitTimer: number;
  nextFacingYaw: number;
} {
  const {
    currentPos,
    wanderTarget,
    waitTimer,
    facingYaw,
    groundY,
    elapsedSec,
    seatIndex,
    circleRadius,
    dt,
  } = params;
  const clampedDt = Math.max(0, Math.min(0.1, dt));
  let nextTarget = wanderTarget;
  let nextWait = waitTimer;
  let nextX = currentPos.x;
  let nextZ = currentPos.z;
  let nextYaw = facingYaw;

  const dx = wanderTarget.x - currentPos.x;
  const dz = wanderTarget.z - currentPos.z;
  const dist = Math.hypot(dx, dz);

  if (dist < 0.45) {
    if (nextWait > 0) {
      nextWait = Math.max(0, nextWait - clampedDt);
      // Gently turn inward toward campfire while observing
      const toFireYaw = Math.atan2(-currentPos.x, -currentPos.z);
      const diff = Math.atan2(Math.sin(toFireYaw - facingYaw), Math.cos(toFireYaw - facingYaw));
      nextYaw = facingYaw + diff * (1 - Math.exp(-3.2 * clampedDt));
    } else {
      // Deterministic pseudo-random next waypoint around camp clearing & outer tents
      const seed = Math.sin((seatIndex + 1) * 12.9898 + Math.floor(elapsedSec * 10) * 78.233) * 43758.5453;
      const frac1 = seed - Math.floor(seed);
      const seed2 = Math.sin((seatIndex + 7) * 93.989 + Math.floor(elapsedSec * 7) * 41.123) * 24634.6345;
      const frac2 = seed2 - Math.floor(seed2);
      const nextAngle = frac1 * Math.PI * 2;
      const nextRadius = Math.max(2.6, circleRadius * 0.55) + frac2 * (circleRadius * 0.95 + 3.2);
      nextTarget = {
        x: Math.cos(nextAngle) * nextRadius,
        z: Math.sin(nextAngle) * nextRadius,
      };
      nextWait = 1.6 + frac2 * 2.8;
    }
  } else {
    const speed = 1.85;
    const step = Math.min(dist, speed * clampedDt);
    nextX += (dx / dist) * step;
    nextZ += (dz / dist) * step;
    const moveYaw = Math.atan2(dx, dz);
    const diff = Math.atan2(Math.sin(moveYaw - facingYaw), Math.cos(moveYaw - facingYaw));
    nextYaw = facingYaw + diff * (1 - Math.exp(-4.5 * clampedDt));
  }

  const nextY = groundY + 1.65 + wanderBob(elapsedSec, seatIndex);

  return {
    nextPos: { x: nextX, y: nextY, z: nextZ },
    nextWanderTarget: nextTarget,
    nextWaitTimer: nextWait,
    nextFacingYaw: nextYaw,
  };
}

/**
 * Computes continuous horizontal camera turn speed (rad/s) when the user is actively dragging
 * the mouse near the left or right viewport border, allowing effortless 360°+ rotation even
 * when Pointer Lock is not engaged and the cursor hits the edge of the screen.
 * Positive rate = turning left (increasing yaw), Negative rate = turning right (decreasing yaw).
 */
export function computeDragEdgePanRate(params: {
  clientX: number;
  viewportLeft: number;
  viewportWidth: number;
  edgeFraction?: number;
  maxTurnSpeed?: number;
}): number {
  const {
    clientX,
    viewportLeft,
    viewportWidth,
    edgeFraction = 0.11,
    maxTurnSpeed = 2.45,
  } = params;
  if (viewportWidth <= 0 || edgeFraction <= 0) return 0;

  const normX = Math.max(0, Math.min(1, (clientX - viewportLeft) / viewportWidth));
  if (normX < edgeFraction) {
    const t = (edgeFraction - normX) / edgeFraction; // 0..1 as cursor nears left edge
    return t * t * maxTurnSpeed;
  }
  if (normX > 1 - edgeFraction) {
    const t = (normX - (1 - edgeFraction)) / edgeFraction; // 0..1 as cursor nears right edge
    return -(t * t * maxTurnSpeed);
  }
  return 0;
}

/**
 * Decides whether mouse movement should rotate the 3D camera.
 * Guarantees:
 * - Zero camera rotation whenever a menu/modal/drawer/title/blindfold/cinematic is open.
 * - Zero camera rotation on passive cursor hover (moving mouse toward HUD buttons/menus).
 * - Smooth rotation ONLY when Pointer Lock is active (true infinite 360°) OR while actively dragging on canvas.
 */
export function shouldApplyCameraLook(params: {
  isTitleScreen: boolean;
  allowTitleOrbit?: boolean;
  isNightBlindfolded: boolean;
  hasDeathCinematic: boolean;
  isUiOverlayOpen: boolean;
  isPointerLocked: boolean;
  isDraggingCanvas: boolean;
}): boolean {
  const {
    isTitleScreen,
    allowTitleOrbit = false,
    isNightBlindfolded,
    hasDeathCinematic,
    isUiOverlayOpen,
    isPointerLocked,
    isDraggingCanvas,
  } = params;

  if (isTitleScreen) {
    return allowTitleOrbit && isDraggingCanvas;
  }
  if (isNightBlindfolded || hasDeathCinematic || isUiOverlayOpen) {
    return false;
  }
  return isPointerLocked || isDraggingCanvas;
}

export type EnvObstacle =
  | {
      kind: 'circle';
      x: number;
      z: number;
      r: number;
      /** Bottom elevation of solid obstacle in meters (default -10). */
      baseY?: number;
      /** Top elevation of solid obstacle in meters (default 100 = tall/impassable). */
      topY?: number;
    }
  | {
      kind: 'obb';
      x: number;
      z: number;
      hx: number;
      hz: number;
      rotY: number;
      /** Bottom elevation of solid obstacle in meters (default -10). */
      baseY?: number;
      /** Top elevation of solid obstacle in meters (default 100 = tall/impassable). */
      topY?: number;
    };

/**
 * Checks whether a horizontal point `(px, pz)` with radius `rPad` overlaps an obstacle's XZ footprint.
 */
function overlapsObstacleXZ(px: number, pz: number, rPad: number, ob: EnvObstacle): boolean {
  if (ob.kind === 'circle') {
    const dx = px - ob.x;
    const dz = pz - ob.z;
    const minDist = ob.r + rPad;
    return dx * dx + dz * dz < minDist * minDist;
  }
  const dx = px - ob.x;
  const dz = pz - ob.z;
  const cosR = Math.cos(ob.rotY);
  const sinR = Math.sin(ob.rotY);
  const lx = dx * cosR - dz * sinR;
  const lz = dx * sinR + dz * cosR;
  const clx = Math.max(-ob.hx, Math.min(ob.hx, lx));
  const clz = Math.max(-ob.hz, Math.min(ob.hz, lz));
  const rx = lx - clx;
  const rz = lz - clz;
  return rx * rx + rz * rz < rPad * rPad;
}

/**
 * Resolves 3D height-aware circle-vs-circle and circle-vs-OBB collisions:
 * - Solidly blocks walking through walls, buildings, trees, and rocks when feet are below `topY - stepHeight`.
 * - Allows jumping OVER low/medium obstacles (planters, curbs, logs, boulders, crates, boats)
 *   and landing/standing ON TOP of them by returning `supportY`!
 */
export function resolveObstacles3D(params: {
  x: number;
  z: number;
  feetY: number;
  playerRadius: number;
  playerHeight?: number;
  stepHeight?: number;
  ignoreVertical?: boolean;
  obstacles: readonly EnvObstacle[];
}): { x: number; z: number; collided: boolean; supportY: number | null } {
  const { feetY, obstacles, ignoreVertical = false } = params;
  const rPad = Math.max(0.05, params.playerRadius);
  const playerHeight = params.playerHeight ?? 1.72;
  const stepHeight = params.stepHeight ?? 0.44;
  let px = params.x;
  let pz = params.z;
  let collided = false;

  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      const baseY = ob.baseY ?? -10;
      const topY = ob.topY ?? 100;

      if (!ignoreVertical) {
        // Player is cleanly above or able to step onto the top of this obstacle -> no horizontal block!
        if (topY < 50 && feetY >= topY - stepHeight) {
          continue;
        }
        // Player passes cleanly underneath an elevated arch/lintel
        if (feetY + playerHeight <= baseY + 0.05) {
          continue;
        }
      }

      if (ob.kind === 'circle') {
        const dx = px - ob.x;
        const dz = pz - ob.z;
        const minDist = ob.r + rPad;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          collided = true;
          if (distSq < 1e-8) {
            px = ob.x + minDist;
          } else {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            px += (dx / dist) * push;
            pz += (dz / dist) * push;
          }
        }
      } else {
        const dx = px - ob.x;
        const dz = pz - ob.z;
        const cosR = Math.cos(ob.rotY);
        const sinR = Math.sin(ob.rotY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;

        const clx = Math.max(-ob.hx, Math.min(ob.hx, lx));
        const clz = Math.max(-ob.hz, Math.min(ob.hz, lz));
        const rx = lx - clx;
        const rz = lz - clz;
        const distSq = rx * rx + rz * rz;

        if (distSq < rPad * rPad) {
          collided = true;
          let pushLx = 0;
          let pushLz = 0;
          if (distSq > 1e-10) {
            const dist = Math.sqrt(distSq);
            const push = rPad - dist;
            pushLx = (rx / dist) * push;
            pushLz = (rz / dist) * push;
          } else {
            const penX = ob.hx - Math.abs(lx);
            const penZ = ob.hz - Math.abs(lz);
            if (penX <= penZ) {
              pushLx = (lx >= 0 ? 1 : -1) * (ob.hx + rPad) - lx;
            } else {
              pushLz = (lz >= 0 ? 1 : -1) * (ob.hz + rPad) - lz;
            }
          }
          px += pushLx * cosR + pushLz * sinR;
          pz += -pushLx * sinR + pushLz * cosR;
        }
      }
    }
  }

  // Compute walkable top support surface directly beneath resolved (px, pz)
  let supportY: number | null = null;
  const footPad = rPad * 0.68;
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    const topY = ob.topY ?? 100;
    if (topY >= 50) continue; // Infinite wall cannot be stood on
    if (feetY < topY - stepHeight) continue; // Only land/stand if feet are at or above step-up threshold
    if (overlapsObstacleXZ(px, pz, footPad, ob)) {
      supportY = supportY === null ? topY : Math.max(supportY, topY);
    }
  }

  return { x: px, z: pz, collided, supportY };
}

/**
 * Legacy 2D circle-vs-circle and circle-vs-OBB environment/stool collision resolver
 * (treats all obstacles as infinite height for backward compatibility).
 */
export function resolveObstaclesCollision(
  x: number,
  z: number,
  playerRadius: number,
  obstacles: readonly EnvObstacle[]
): { x: number; z: number } {
  const res = resolveObstacles3D({
    x,
    z,
    feetY: 0,
    playerRadius,
    stepHeight: 0,
    ignoreVertical: true,
    obstacles,
  });
  return { x: res.x, z: res.z };
}

/**
 * Clamps a Third-Person camera ray from `(pivotX, pivotZ)` to `(camX, camZ)` against tall static
 * environment obstacles (`topY > 1.35m`), returning a fraction `t` in `[minFraction, 1]` so the camera
 * smoothly pulls forward instead of clipping inside walls or tents while looking cleanly over low curbs/crates.
 */
export function clampCameraRayAgainstObstacles(
  pivotX: number,
  pivotZ: number,
  camX: number,
  camZ: number,
  obstacles: readonly EnvObstacle[],
  margin = 0.35,
  minFraction = 0.3
): number {
  const rdx = camX - pivotX;
  const rdz = camZ - pivotZ;
  const segLenSq = rdx * rdx + rdz * rdz;
  if (segLenSq < 1e-6) return 1;

  let bestT = 1;
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    // Ignore low jumpable props (curbs, planters, benches, rocks < 1.35m) so TPV camera glides cleanly over them
    if ((ob.topY ?? 100) < 1.35) continue;

    if (ob.kind === 'circle') {
      const fx = pivotX - ob.x;
      const fz = pivotZ - ob.z;
      const rr = ob.r + margin;
      const b = 2 * (fx * rdx + fz * rdz);
      const c = fx * fx + fz * fz - rr * rr;
      const disc = b * b - 4 * segLenSq * c;
      if (disc < 0) continue;
      const sqrtDisc = Math.sqrt(disc);
      const tHit = (-b - sqrtDisc) / (2 * segLenSq);
      const tExit = (-b + sqrtDisc) / (2 * segLenSq);
      if (tHit >= 0.02 && tHit < bestT) {
        bestT = tHit;
      } else if (c < 0 && tExit > 0.02 && b < 0) {
        // Ray starts inside expanded margin and points deeper toward obstacle center
        bestT = Math.min(bestT, minFraction);
      }
    } else {
      const cosR = Math.cos(ob.rotY);
      const sinR = Math.sin(ob.rotY);
      const ox = pivotX - ob.x;
      const oz = pivotZ - ob.z;
      const lx0 = ox * cosR - oz * sinR;
      const lz0 = ox * sinR + oz * cosR;
      const dlx = rdx * cosR - rdz * sinR;
      const dlz = rdx * sinR + rdz * cosR;
      const ex = ob.hx + margin;
      const ez = ob.hz + margin;

      let tMin = 0;
      let tMax = 1;
      if (Math.abs(dlx) < 1e-7) {
        if (lx0 < -ex || lx0 > ex) continue;
      } else {
        let t1 = (-ex - lx0) / dlx;
        let t2 = (ex - lx0) / dlx;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }
      if (Math.abs(dlz) < 1e-7) {
        if (lz0 < -ez || lz0 > ez) continue;
      } else {
        let t1 = (-ez - lz0) / dlz;
        let t2 = (ez - lz0) / dlz;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }
      if (tMin >= 0.02 && tMin < bestT) {
        bestT = tMin;
      } else if (tMin < 0.02 && tMax > 0.05) {
        // Pivot sits right beside an OBB wall and camera ray extends into it — pull in cleanly
        const midX = lx0 + dlx * 0.5;
        const midZ = lz0 + dlz * 0.5;
        if (Math.abs(midX) < ex && Math.abs(midZ) < ez) {
          bestT = Math.min(bestT, minFraction);
        }
      }
    }
  }

  return Math.max(minFraction, Math.min(1, bestT));
}

/**
 * Guarantees a camera point `(camX, camY, camZ)` never ends up inside any solid obstacle
 * whose vertical extent overlaps `camY`, pushing it cleanly toward the player's side when
 * `anchorX/anchorZ` are supplied so a wall never hides the character.
 */
export function pushCameraOutsideObstacles(
  camX: number,
  camY: number,
  camZ: number,
  obstacles: readonly EnvObstacle[],
  margin = 0.34,
  anchorX?: number,
  anchorZ?: number
): { x: number; z: number; pushed: boolean } {
  let px = camX;
  let pz = camZ;
  let pushed = false;

  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      const baseY = ob.baseY ?? -10;
      const topY = ob.topY ?? 100;
      if (topY < 1.15) continue;
      if (camY < baseY - 0.1 || camY > topY + 0.25) continue;

      if (ob.kind === 'circle') {
        const dx = px - ob.x;
        const dz = pz - ob.z;
        const minDist = ob.r + margin;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          pushed = true;
          // Prefer pushing toward the player anchor side if camera penetrated deep inside circle
          const dirX = anchorX !== undefined && distSq < (ob.r * 0.6) ** 2 ? anchorX - ob.x : dx;
          const dirZ = anchorZ !== undefined && distSq < (ob.r * 0.6) ** 2 ? anchorZ - ob.z : dz;
          const dirLen = Math.hypot(dirX, dirZ);
          if (dirLen < 1e-4) {
            px = ob.x + minDist;
          } else {
            px = ob.x + (dirX / dirLen) * minDist;
            pz = ob.z + (dirZ / dirLen) * minDist;
          }
        }
      } else {
        const dx = px - ob.x;
        const dz = pz - ob.z;
        const cosR = Math.cos(ob.rotY);
        const sinR = Math.sin(ob.rotY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        const ex = ob.hx + margin;
        const ez = ob.hz + margin;
        if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
          pushed = true;
          let pushLx = 0;
          let pushLz = 0;
          if (anchorX !== undefined && anchorZ !== undefined) {
            // Always eject to the face facing the player so camera stays between wall and player
            const adx = anchorX - ob.x;
            const adz = anchorZ - ob.z;
            const alx = adx * cosR - adz * sinR;
            const alz = adx * sinR + adz * cosR;
            const normX = Math.abs(alx) / Math.max(0.01, ob.hx);
            const normZ = Math.abs(alz) / Math.max(0.01, ob.hz);
            if (normX >= normZ) {
              pushLx = (alx >= 0 ? 1 : -1) * ex - lx;
            } else {
              pushLz = (alz >= 0 ? 1 : -1) * ez - lz;
            }
          } else {
            const penX = ex - Math.abs(lx);
            const penZ = ez - Math.abs(lz);
            if (penX <= penZ) {
              pushLx = (lx >= 0 ? 1 : -1) * ex - lx;
            } else {
              pushLz = (lz >= 0 ? 1 : -1) * ez - lz;
            }
          }
          px += pushLx * cosR + pushLz * sinR;
          pz += -pushLx * sinR + pushLz * cosR;
        }
      }
    }
  }

  return { x: px, z: pz, pushed };
}

/**
 * Pure helper computing river/bay wading & swimming drag across all water-bearing biomes.
 */
export function computeRiverWadingState(
  biome: 'san_dinh' | 'forest' | 'frostpeak' | 'autumn' | 'cau_vang' | 'ha_long' | 'son_doong' | 'hoi_an',
  groundY: number
): { isWading: boolean; speedMultiplier: number; maxCrouchBlend: number } {
  if ((biome === 'autumn' || biome === 'son_doong') && groundY < -0.26) {
    return { isWading: true, speedMultiplier: 0.62, maxCrouchBlend: 0.22 };
  }
  if (biome === 'ha_long' && groundY < -0.72) {
    return { isWading: true, speedMultiplier: 0.68, maxCrouchBlend: 0.15 };
  }
  if (biome === 'hoi_an' && groundY < -0.6) {
    return { isWading: true, speedMultiplier: 0.68, maxCrouchBlend: 0.15 };
  }
  return { isWading: false, speedMultiplier: 1.0, maxCrouchBlend: 1.0 };
}

