import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AgrouEmoteId } from '../../game/agrouMechanics';
import {
  createSpectralGhostShaderMaterial,
  createStoneTexture,
  createWoodGrainTexture,
} from './stylizedAssets';
import {
  buildPuppetGeometry,
  buildWolfMaskGeometry,
  mergeParts,
  puppetKey,
  puppetStyle,
  type PuppetGeometry,
  type PuppetLevel,
  type PuppetStyle,
} from './puppet/puppetGeometry';
import { BUILDS, INK, type PuppetCosmetics } from './puppet/puppetSpec';
import { createFaceAtlas, createGroundRingTexture, createResponseMap, createSealTexture, createSteleTexture } from './puppet/puppetTextures';

export interface AgrouSeatVisual {
  group: THREE.Group;
  seatAnchorGroup: THREE.Group;
  stoolGroup: THREE.Group;
  bodyGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightHipPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  pointGlowMesh: THREE.Mesh;
  musketGroup: THREE.Group;
  musketSmoke: THREE.Group;
  ghostGroup: THREE.Group;
  ghostTorsoGroup: THREE.Group;
  ghostTailGroup: THREE.Group;
  ghostLeftArm: THREE.Group;
  ghostRightArm: THREE.Group;
  ghostMotesGroup: THREE.Group;
  ghostShaderMats: THREE.ShaderMaterial[];
  ghostEyeMat: THREE.MeshBasicMaterial;
  ghostWolfEarsGroup: THREE.Group;
  hitbox: THREE.Mesh;
  ghostHitbox: THREE.Mesh;
  stoolHitbox: THREE.Mesh;
  /** Transform proxy: the visible disc is one shared InstancedMesh. */
  shadowDisc: THREE.Object3D;
  haloRing: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  /** Seal stamped on the ground in front of the chosen target. */
  sealMesh: THREE.Mesh;
  sealT: number;
  setRingDashed: (dashed: boolean) => void;
  cloakMat: THREE.MeshStandardMaterial;
  baseCloakRoughness: number;
  eyeLeftMat: THREE.MeshBasicMaterial;
  eyeRightMat: THREE.MeshBasicMaterial;
  tombstoneGroup: THREE.Group;
  shieldRing: THREE.Mesh;
  loverHeart: THREE.Mesh;
  wolfEarsGroup: THREE.Group;
  eyes: THREE.Mesh[];
  claws: THREE.Mesh[];
  angerAuraGroup: THREE.Group;
  happyAuraGroup: THREE.Group;
  mayorCrownGroup: THREE.Group;
  koProgress: number;
  wobbleTimer: number;
  hitRecoilX: number;
  hitRecoilZ: number;
  hitRecoilTimer: number;
  throwAnimTimer: number;
  throwTargetYaw: number;
  wetTimer: number;
  reactionType: 'none' | 'tomato_splat' | 'egg_disgust' | 'water_shiver' | 'happy_dance';
  reactionTimer: number;
  emoteType: AgrouEmoteId | null;
  emoteTimer: number;
  standFactor: number; // 0 = seated on wooden stool, 1 = standing upright
  walkPhase: number;
  landingCompress: number;
  prevBodyYaw: number;
  nightCutsceneOverride: boolean;
  yOffset: number;
  vy: number;
  isGrounded: boolean;
  isSwimming: boolean;
  swimBlend: number;
  swimPhase: number;
  waterDepth: number;
  lastSwimRippleTime: number;
  crouchBlend: number;
  headLookYaw: number;
  headLookPitch: number;
  baseAngle: number;
  homePos: THREE.Vector3;
  currentPos: THREE.Vector3;
  ghostPos: THREE.Vector3;
  ghostVelocity: { x: number; z: number };
  ghostHoverHeight: number;
  ghostFacingYaw: number;
  ghostInitialized: boolean;
  ghostWanderTarget: { x: number; z: number };
  ghostWanderWaitTimer: number;
  worldPos: THREE.Vector3;
  /** The part of a drawn ghost's height that is its hover: the nameplate is laid out without it. */
  ghostBobY: number;
  playerId: string;
  /** Shape currently worn (seat look + wardrobe, never the role). */
  look: PuppetStyle;
  /** Swaps cached geometry when the wardrobe changes. Cheap to call every frame. */
  applyLook: (avatar?: PuppetCosmetics | null) => void;
  /** Fades the living body (public death). */
  setFade: (opacity: number) => void;
  /** Metres from the body pivot to the top of head or hat, for nameplates. */
  headTop: number;
  /** Seconds since this seat's public death; -1 while alive. */
  deathT: number;
  /** Died in public: strings, a hang and a swing before the fall. */
  hung: boolean;
  wasAlive: boolean;
  dustPuffs: THREE.Object3D;
  /** Current vote target and seconds since it changed (drives the pointing gesture). */
  voteTargetId: string | null;
  voteT: number;
}

/**
 * Applies smooth seated <-> standing <-> walking/sprinting <-> crouching <-> jumping leg & body articulation.
 * Shared by both the live 3D village and the Avatar Locker standing 3D preview.
 */
export function applyAdventurerBodyPose(
  seat: Pick<
    AgrouSeatVisual,
    'bodyGroup' | 'torsoGroup' | 'leftHipPivot' | 'leftKneePivot' | 'rightHipPivot' | 'rightKneePivot'
  >,
  params: {
    standFactor: number; // 0 = seated on stool, 1 = standing upright
    walkPhase: number;
    moveSpeedRatio: number; // 0 = idle, 1 = walk, 1.5 = sprint
    crouchBlend: number; // 0 = upright, 1 = crouched
    jumpHeight: number;
    landingCompress?: number; // 0..1 landing squash spring
    koProgress?: number;
    swimBlend?: number; // 0 = land/air, 1 = deep-water swimming
    swimPhase?: number;
  }
) {
  const sf = Math.max(0, Math.min(1, params.standFactor));
  const sw = Math.max(0, Math.min(1, params.swimBlend ?? 0)) * sf;
  const cb = Math.max(0, Math.min(1, params.crouchBlend)) * sf * (1 - sw);
  const lc = Math.max(0, Math.min(1, params.landingCompress ?? 0)) * sf * (1 - sw);
  const speedRatio = Math.max(0, Math.min(1.6, params.moveSpeedRatio)) * sf;
  const airborne = sw < 0.15 && params.jumpHeight > 0.04 ? Math.min(1, params.jumpHeight / 0.45) * sf : 0;

  // Vertical hip height: seated on stool (0.48) -> standing grounded (0.74) -> crouched (0.50) -> swimming buoyant bob
  const uprightY = THREE.MathUtils.lerp(0.48, 0.74, sf);
  const crouchedY = uprightY - cb * 0.24 - lc * 0.14;
  const strideBounce = speedRatio > 0.05 && airborne < 0.1 && sw < 0.2
    ? Math.abs(Math.sin(params.walkPhase)) * (0.045 * Math.min(1.3, speedRatio))
    : 0;
  const swimBob = sw > 0.01 ? Math.sin((params.swimPhase ?? 0) * 0.85) * 0.045 * sw : 0;
  seat.bodyGroup.position.y = crouchedY + strideBounce + swimBob + params.jumpHeight;

  // Base leg angles from seated -> standing -> crouched + landing knee squash
  const seatedHipX = -1.48;
  const seatedKneeX = 1.42;
  const standingHipX = -cb * 0.82 - lc * 0.34;
  const standingKneeX = cb * 1.36 + lc * 0.58;

  let baseHipX = THREE.MathUtils.lerp(seatedHipX, standingHipX, sf);
  let baseKneeX = THREE.MathUtils.lerp(seatedKneeX, standingKneeX, sf);

  // Airborne jump tuck
  if (airborne > 0.01) {
    baseHipX = THREE.MathUtils.lerp(baseHipX, -0.45, airborne);
    baseKneeX = THREE.MathUtils.lerp(baseKneeX, 0.82, airborne);
  }

  // Alternating walk/sprint stride cycle
  const strideAmp = speedRatio > 0.04 && airborne < 0.25 && sw < 0.3 ? Math.min(0.88, 0.56 * speedRatio) : 0;
  const leftSwing = Math.sin(params.walkPhase) * strideAmp;
  const rightSwing = -leftSwing;

  const leftWalkKnee = strideAmp > 0.01 ? Math.max(0, -Math.sin(params.walkPhase - 0.5)) * (0.72 * Math.min(1.2, speedRatio)) : 0;
  const rightWalkKnee = strideAmp > 0.01 ? Math.max(0, Math.sin(params.walkPhase - 0.5)) * (0.72 * Math.min(1.2, speedRatio)) : 0;

  let leftHipX = baseHipX + leftSwing;
  let rightHipX = baseHipX + rightSwing;
  let leftKneeX = Math.max(0, baseKneeX + leftWalkKnee);
  let rightKneeX = Math.max(0, baseKneeX + rightWalkKnee);

  // Rhythmic swimming flutter-kick (legs trail behind & kick smoothly in deep water!)
  if (sw > 0.01) {
    const sp = params.swimPhase ?? 0;
    const kickAmp = 0.28 + Math.min(0.45, speedRatio * 0.32);
    const swimLeftHip = 0.78 + Math.sin(sp * 2.1) * kickAmp;
    const swimRightHip = 0.78 - Math.sin(sp * 2.1) * kickAmp;
    const swimLeftKnee = 0.32 + Math.max(0, -Math.sin(sp * 2.1)) * 0.42;
    const swimRightKnee = 0.32 + Math.max(0, Math.sin(sp * 2.1)) * 0.42;
    leftHipX = THREE.MathUtils.lerp(leftHipX, swimLeftHip, sw);
    rightHipX = THREE.MathUtils.lerp(rightHipX, swimRightHip, sw);
    leftKneeX = THREE.MathUtils.lerp(leftKneeX, swimLeftKnee, sw);
    rightKneeX = THREE.MathUtils.lerp(rightKneeX, swimRightKnee, sw);
  }

  seat.leftHipPivot.rotation.x = leftHipX;
  seat.rightHipPivot.rotation.x = rightHipX;
  seat.leftKneePivot.rotation.x = Math.max(0, leftKneeX);
  seat.rightKneePivot.rotation.x = Math.max(0, rightKneeX);

  // Subtle outward splay only when seated
  const seatedSplay = (1 - sf) * 0.12;
  seat.leftHipPivot.rotation.y = -seatedSplay;
  seat.rightHipPivot.rotation.y = seatedSplay;

  // Forward stealth lean when crouching/sprinting, or horizontal breaststroke pitch when swimming!
  const sprintLean = speedRatio > 1.1 ? (speedRatio - 1.0) * 0.22 : 0;
  const landTorsoX = cb * 0.28 + sprintLean + lc * 0.14;
  const swimTorsoX = 0.62 + Math.min(0.32, speedRatio * 0.26);
  seat.torsoGroup.rotation.x = THREE.MathUtils.lerp(landTorsoX, swimTorsoX, sw);
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(15, 10, 6, 0.56)');
    grad.addColorStop(0.55, 'rgba(15, 10, 6, 0.28)');
    grad.addColorStop(1.0, 'rgba(15, 10, 6, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Top of hat above the head centre, per wardrobe id (metres). */
const HAT_TOP: Record<string, number> = { none: 0.44, witch: 0.62, knight: 0.5, straw: 0.46, antlers: 0.56, pirate: 0.45, crown: 0.45 };

/**
 * Inverted-hull ink line. Width is ~1.5 px on screen whatever the distance:
 * w = clamp(1.5 * viewDepth / focalPx, 0.008, 0.026).
 */
function createOutlineMaterial() {
  const uHalfH = { value: 400 };
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(INK), side: THREE.BackSide, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHalfH = uHalfH;
    shader.vertexShader = `uniform float uHalfH;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `float viewDepth = -(modelViewMatrix * vec4(position, 1.0)).z;
       vec3 transformed = position + normal * clamp(1.5 * viewDepth / (uHalfH * projectionMatrix[1][1]), 0.008, 0.026);`
    );
  };
  return { material, uHalfH };
}

export function buildAgrouAdventurerPool(
  scene: THREE.Object3D,
  clickables: THREE.Object3D[],
  maxSeats: number,
  isSoftwareGl: boolean,
  level: PuppetLevel = 'normal',
  /** Seat number of the first puppet (the wardrobe preview shows one specific seat). */
  firstSeat = 0
): { seats: AgrouSeatVisual[]; dispose: () => void } {
  const owned: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const castsShadow = !isSoftwareGl && level !== 'low';

  const atlas = keep(createFaceAtlas(level));
  const response = keep(createResponseMap());
  const baseRoughness = 1; // the response map sets roughness per finish
  const paintParams = {
    map: atlas,
    vertexColors: true,
    roughnessMap: response,
    metalnessMap: response,
    roughness: baseRoughness,
    metalness: 0.75,
  };
  // one lacquer material per seat (wetness, death fade), all sharing a shader program
  const lacquerMat = () =>
    keep(
      level === 'low'
        ? new THREE.MeshStandardMaterial(paintParams)
        : new THREE.MeshPhysicalMaterial({ ...paintParams, clearcoat: 0.65, clearcoatMap: response, clearcoatRoughness: 0.24, specularIntensity: 0.6 })
    );
  const outline = createOutlineMaterial();
  keep(outline.material);
  const _size = new THREE.Vector2();

  const geometries = new Map<string, PuppetGeometry>();
  const geometryFor = (style: PuppetStyle) => {
    const key = puppetKey(style, level);
    let g = geometries.get(key);
    if (!g) {
      g = buildPuppetGeometry(style, level);
      geometries.set(key, g);
    }
    return g;
  };
  const wolfMaskGeo = keep(buildWolfMaskGeometry(level));
  const emptyGeo = keep(new THREE.BufferGeometry());
  const eyeGeo = keep(new THREE.SphereGeometry(0.024, 8, 6));
  // three curved claws at the end of a sleeve (the killer in the bite film only)
  const clawGeo = keep(mergeGeometries([-1, 0, 1].map((x) =>
    new THREE.ConeGeometry(0.022, 0.2, 5).rotateX(Math.PI - 0.5).translate(x * 0.05, -0.69, 0.17)))!);
  const clawMat = keep(new THREE.MeshBasicMaterial({ color: 0xf5efdc }));

  // Shared stool + contact shadow: one draw call each for the whole circle.
  const woodTex = keep(createWoodGrainTexture());
  const stoolGeo = keep(
    mergeParts([
      new THREE.CylinderGeometry(0.34, 0.31, 0.088, level === 'low' ? 10 : 16).translate(0, 0.45, 0),
      ...[0.25, 0.75, 1.25, 1.75].map((k) => {
        const a = k * Math.PI;
        const leg = new THREE.CylinderGeometry(0.038, 0.028, 0.5, 6);
        leg.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.sin(a) * 0.22, 0, Math.cos(a) * 0.22)));
        return leg.translate(Math.cos(a) * 0.21, 0.23, Math.sin(a) * 0.21);
      }),
    ])
  );
  const stools = new THREE.InstancedMesh(
    stoolGeo,
    keep(new THREE.MeshStandardMaterial({ color: 0x7a3b26, map: woodTex, roughness: 0.6 })),
    maxSeats
  );
  stools.castShadow = castsShadow;
  stools.receiveShadow = true;
  const discs = new THREE.InstancedMesh(
    keep(new THREE.PlaneGeometry(1.48, 1.48)),
    keep(new THREE.MeshBasicMaterial({ map: keep(createSoftShadowTexture()), transparent: true, depthWrite: false })),
    maxSeats
  );
  stools.frustumCulled = discs.frustumCulled = false;
  scene.add(stools, discs);

  // Gravestone, incense and hunter's musket are shared geometry.
  const steleShape = new THREE.Shape();
  steleShape.moveTo(-0.17, 0);
  steleShape.lineTo(0.17, 0);
  steleShape.lineTo(0.17, 0.36);
  steleShape.quadraticCurveTo(0.16, 0.5, 0, 0.5);
  steleShape.quadraticCurveTo(-0.16, 0.5, -0.17, 0.36);
  steleShape.closePath();
  const steleSlab = new THREE.ExtrudeGeometry(steleShape, { depth: 0.09, bevelEnabled: false, curveSegments: 8 }).translate(0, 0.08, -0.045);
  const steleBase = new THREE.BoxGeometry(0.44, 0.08, 0.22).translate(0, 0.04, 0).toNonIndexed();
  const steleGeo = keep(mergeParts([steleSlab, steleBase]));
  const stoneMat = keep(new THREE.MeshStandardMaterial({ color: 0xaeaca0, map: keep(createStoneTexture()), roughness: 0.9 }));
  // The dark yard swallowed the grave: a candle-lit edge along the arch and a warm wash from the incense below.
  // In the stone's own shader (no light, no draw), the same for everyone who died.
  stoneMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStele;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStele = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStele;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float arch = 0.58 - 0.14 * pow(vStele.x / 0.17, 2.0); // top of the slab
        float edge = min(0.17 - abs(vStele.x), arch - vStele.y);
        float rim = (1.0 - smoothstep(0.012, 0.035, edge)) * step(0.09, vStele.y);
        float candle = 1.0 - smoothstep(0.0, 0.5, vStele.y);
        totalEmissiveRadiance += vec3(1.0, 0.58, 0.22) * (rim * 0.95 + candle * 0.16 + 0.03);`
      );
  };
  const steleFaceGeo = keep(new THREE.PlaneGeometry(0.26, 0.39));
  const steleFaceMats = Array.from({ length: maxSeats }, (_, i) =>
    keep(new THREE.MeshBasicMaterial({ map: keep(createSteleTexture(firstSeat + i + 1)), transparent: true, opacity: 0.85 }))
  );
  const bowlGeo = keep(
    new THREE.LatheGeometry(
      [[0, 0], [0.045, 0], [0.072, 0.05], [0.066, 0.075], [0.05, 0.062], [0, 0.062]].map(([r, y]) => new THREE.Vector2(r, y)),
      10
    )
  );
  const sticksGeo = keep(mergeParts([-1, 0, 1].map((k) => new THREE.CylinderGeometry(0.006, 0.006, 0.2, 4).rotateZ(-k * 0.16).translate(k * 0.033, 0.16, 0))));
  const embersGeo = keep(mergeParts([-1, 0, 1].map((k) => new THREE.SphereGeometry(0.011, 6, 4).translate(k * 0.05, 0.258, 0))));
  const stickMat = keep(new THREE.MeshStandardMaterial({ color: 0x8a5a2e, roughness: 0.8 }));
  const emberMat = keep(new THREE.MeshStandardMaterial({ color: 0xff6a2a, emissive: 0xff6a2a, emissiveIntensity: 1.6 }));
  const bowlMat = keep(new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.35, metalness: 0.7 }));
  const smokeGeo = keep(new THREE.PlaneGeometry(0.06, 0.5, 1, 8).translate(0, 0.52, 0));
  const smokePos = smokeGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < smokePos.count; i++) smokePos.setX(i, smokePos.getX(i) + Math.sin(smokePos.getY(i) * 13) * 0.035);
  const dustGeo = keep(
    mergeParts([0, 1, 2, 3, 4].map((k) => {
      const a = (k / 5) * Math.PI * 2;
      return new THREE.IcosahedronGeometry(0.09 + (k % 2) * 0.04, 1).translate(Math.cos(a) * 0.3, 0.06, Math.sin(a) * 0.18);
    }))
  );
  const dustMat = keep(new THREE.MeshBasicMaterial({ color: 0xa89878, transparent: true, opacity: 0.5, depthWrite: false }));
  // the ribbon thins out towards the top
  const smokeColors = new Float32Array(smokePos.count * 4);
  for (let i = 0; i < smokePos.count; i++) smokeColors.set([1, 1, 1, 1 - (smokePos.getY(i) - 0.27) / 0.5], i * 4);
  smokeGeo.setAttribute('color', new THREE.BufferAttribute(smokeColors, 4));
  const smokeMat = keep(new THREE.MeshBasicMaterial({ color: 0xe8e4da, vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));

  const musketGeo = keep(
    mergeParts([
      new THREE.BoxGeometry(0.08, 0.12, 0.85).translate(0, 0, 0.22),
      new THREE.CylinderGeometry(0.032, 0.04, 1.05, 8).rotateX(Math.PI / 2).translate(0, 0.06, 0.56),
      new THREE.CylinderGeometry(0.046, 0.046, 0.08, 8).rotateX(Math.PI / 2).translate(0, 0.055, 0.82),
    ])
  );
  const musketMat = keep(new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.45, metalness: 0.3 }));
  const puffGeo = keep(
    mergeParts([0, 1, 2, 3, 4].map((k) => new THREE.IcosahedronGeometry(0.14 + (k % 2) * 0.06, 1).translate((k - 2) * 0.07, ((k % 3) - 1) * 0.06, k * 0.07)))
  );
  const puffMat = keep(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.95, transparent: true, opacity: 0.82 }));

  const ringTex = keep(createGroundRingTexture(false));
  const dashTex = keep(createGroundRingTexture(true));
  const haloRingGeo = keep(new THREE.PlaneGeometry(1.7, 1.7));
  const sealGeo = keep(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2));
  const sealMat = keep(new THREE.MeshBasicMaterial({ map: keep(createSealTexture()), transparent: true, opacity: 0.9, depthWrite: false }));
  const shieldGeo = keep(new THREE.TorusGeometry(0.56, 0.022, 6, 20));
  const shieldMat = keep(new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.42 }));
  const heartGeo = keep(new THREE.OctahedronGeometry(0.14, 0));
  const heartMat = keep(new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
  const orbit = (geo: () => THREE.BufferGeometry, r: number) =>
    keep(mergeParts([0, 1, 2, 3].map((k) => geo().translate(Math.cos((k * Math.PI) / 2) * r, 0, Math.sin((k * Math.PI) / 2) * r))));
  const angerGeo = orbit(() => new THREE.ConeGeometry(0.06, 0.22, 4), 0.28);
  const happyGeo = orbit(() => new THREE.OctahedronGeometry(0.08, 0), 0.3);
  const angerMat = keep(new THREE.MeshBasicMaterial({ color: 0xc8321f }));
  const happyMat = keep(new THREE.MeshBasicMaterial({ color: 0xf472b6 }));
  const mayorGeo = keep(
    mergeParts([
      new THREE.CylinderGeometry(0.2, 0.17, 0.1, 6, 1, true),
      ...[0, 1, 2, 3, 4, 5].map((k) =>
        new THREE.ConeGeometry(0.045, 0.13, 4).translate(Math.cos((k * Math.PI) / 3) * 0.17, 0.1, Math.sin((k * Math.PI) / 3) * 0.17)
      ),
    ])
  );
  const mayorMat = keep(new THREE.MeshStandardMaterial({ color: 0xd9a441, emissive: 0x6b4a08, roughness: 0.3, metalness: 0.75, side: THREE.DoubleSide }));

  const tailGeo = keep(
    new THREE.LatheGeometry(
      [[0, -0.72], [0.03, -0.62], [0.09, -0.46], [0.19, -0.3], [0.25, -0.12], [0.24, 0.02], [0.17, 0.08]].map(([r, y]) => new THREE.Vector2(r, y)),
      level === 'low' ? 8 : 16
    )
  );
  const motesGeo = keep(
    mergeParts([0, 1, 2, 3].map((k) => new THREE.IcosahedronGeometry(0.036, 1).translate(Math.cos((k * Math.PI) / 2) * 0.52, k % 2 === 0 ? 0.18 : -0.14, Math.sin((k * Math.PI) / 2) * 0.52)))
  );
  const hitboxGeo = keep(new THREE.CylinderGeometry(0.56, 0.56, 1.85, 8));
  const ghostHitboxGeo = keep(new THREE.CylinderGeometry(0.58, 0.58, 1.85, 8));
  const stoolHitboxGeo = keep(new THREE.CylinderGeometry(0.54, 0.54, 0.9, 8));
  const hiddenMat = keep(new THREE.MeshBasicMaterial({ visible: false }));

  const seats: AgrouSeatVisual[] = [];

  for (let i = 0; i < maxSeats; i++) {
    const seatNumber = firstSeat + i;
    const group = new THREE.Group();
    group.visible = false;
    const cloakMat = lacquerMat();

    const skinned: Array<{ mesh: THREE.Mesh; part: keyof PuppetGeometry; line: THREE.Mesh | null }> = [];
    const body = (parent: THREE.Object3D, key: keyof PuppetGeometry) => {
      const mesh = new THREE.Mesh(emptyGeo, cloakMat);
      mesh.castShadow = castsShadow;
      // High: every joint is inked. Auto: head and torso only. Low: painted ring in the atlas.
      let line: THREE.Mesh | null = null;
      if (level === 'high' || (level === 'normal' && (key === 'head' || key === 'torso'))) {
        line = new THREE.Mesh(emptyGeo, outline.material);
        line.raycast = () => {};
        line.onBeforeRender = (renderer) => {
          outline.uHalfH.value = renderer.getSize(_size).y / 2;
        };
        mesh.add(line);
      }
      parent.add(mesh);
      skinned.push({ mesh, part: key, line });
      return mesh;
    };

    const shadowDisc = new THREE.Object3D();
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.016;
    group.add(shadowDisc);

    const haloMat = keep(
      new THREE.MeshBasicMaterial({ map: ringTex, color: 0xe0a526, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
    );
    const haloRing = new THREE.Mesh(haloRingGeo, haloMat);
    haloRing.rotation.x = -Math.PI / 2;
    haloRing.position.y = 0.024;
    haloRing.renderOrder = 2;
    group.add(haloRing);

    const sealMesh = new THREE.Mesh(sealGeo, sealMat);
    sealMesh.position.set(0, 0.03, 0.95);
    sealMesh.visible = false;
    group.add(sealMesh);
    const setRingDashed = (dashed: boolean) => {
      haloMat.map = dashed ? dashTex : ringTex;
    };

    // Stool and gravestone stay anchored at the home position.
    const seatAnchorGroup = new THREE.Group();
    seatAnchorGroup.visible = false;
    const stoolGroup = new THREE.Group();
    const stoolHitbox = new THREE.Mesh(stoolHitboxGeo, hiddenMat);
    stoolHitbox.position.y = 0.45;
    stoolHitbox.userData = { stoolSeatIndex: i };
    stoolGroup.add(stoolHitbox);
    seatAnchorGroup.add(stoolGroup);
    scene.add(seatAnchorGroup);

    const bodyGroup = new THREE.Group();
    bodyGroup.position.y = 0.48;
    group.add(bodyGroup);

    const leg = (side: -1 | 1) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(side * 0.145, 0.04, 0.02);
      bodyGroup.add(hipPivot);
      body(hipPivot, 'thigh');
      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.36, 0);
      hipPivot.add(kneePivot);
      body(kneePivot, 'shin');
      return { hipPivot, kneePivot };
    };
    const { hipPivot: leftHipPivot, kneePivot: leftKneePivot } = leg(-1);
    const { hipPivot: rightHipPivot, kneePivot: rightKneePivot } = leg(1);

    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.15, 0);
    bodyGroup.add(torsoGroup);
    body(torsoGroup, 'torso');

    const headGroup = new THREE.Group();
    torsoGroup.add(headGroup);
    body(headGroup, 'head');

    const leftArm = new THREE.Group();
    const rightArm = new THREE.Group();
    torsoGroup.add(leftArm, rightArm);
    body(leftArm, 'leftArm');
    body(rightArm, 'rightArm');

    // Eyes live in the face painting; these two only show when they must glow.
    const eyeLeftMat = keep(new THREE.MeshBasicMaterial({ color: 0x111827, visible: false, toneMapped: false }));
    const eyeRightMat = keep(eyeLeftMat.clone());
    const eyes: THREE.Mesh[] = [];
    for (const [x, m] of [[-0.085, eyeLeftMat], [0.085, eyeRightMat]] as const) {
      const eye = new THREE.Mesh(eyeGeo, m);
      eye.position.set(x, 0.045, 0.258);
      headGroup.add(eye);
      eyes.push(eye);
    }
    const claws = [leftArm, rightArm].map((arm) => {
      const claw = new THREE.Mesh(clawGeo, clawMat);
      claw.visible = false;
      arm.add(claw);
      return claw;
    });

    // index finger, shown only while pointing
    const pointGlowMesh = new THREE.Mesh(emptyGeo, cloakMat);
    pointGlowMesh.visible = false;
    rightArm.add(pointGlowMesh);
    skinned.push({ mesh: pointGlowMesh, part: 'finger', line: null });

    const musketGroup = new THREE.Group();
    musketGroup.position.set(0.18, 0.42, 0.34);
    musketGroup.visible = false;
    torsoGroup.add(musketGroup);
    musketGroup.add(new THREE.Mesh(musketGeo, musketMat));
    const musketSmoke = new THREE.Group();
    musketSmoke.position.set(0, 0.06, 1.18);
    musketSmoke.add(new THREE.Mesh(puffGeo, puffMat));
    musketGroup.add(musketSmoke);

    const mayorCrownGroup = new THREE.Group();
    mayorCrownGroup.position.y = 0.38;
    mayorCrownGroup.visible = false;
    mayorCrownGroup.add(new THREE.Mesh(mayorGeo, mayorMat));
    headGroup.add(mayorCrownGroup);

    const wolfEarsGroup = new THREE.Group();
    wolfEarsGroup.visible = false;
    wolfEarsGroup.add(new THREE.Mesh(wolfMaskGeo, lacquerMat()));
    headGroup.add(wolfEarsGroup);

    const shieldRing = new THREE.Mesh(shieldGeo, shieldMat);
    shieldRing.position.y = 0.72;
    shieldRing.visible = false;
    bodyGroup.add(shieldRing);

    const loverHeart = new THREE.Mesh(heartGeo, heartMat);
    loverHeart.position.set(0, 0.6, 0);
    loverHeart.visible = false;
    headGroup.add(loverHeart);

    const aura = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
      const g = new THREE.Group();
      g.position.y = y;
      g.visible = false;
      g.add(new THREE.Mesh(geo, mat));
      bodyGroup.add(g);
      return g;
    };
    const angerAuraGroup = aura(angerGeo, angerMat, 1.48);
    const happyAuraGroup = aura(happyGeo, happyMat, 1.52);

    const tombstoneGroup = new THREE.Group();
    tombstoneGroup.visible = false;
    const stele = new THREE.Group();
    stele.position.z = -0.55;
    stele.scale.setScalar(1.45); // tall enough to read above the stool
    const slab = new THREE.Mesh(steleGeo, stoneMat);
    slab.castShadow = castsShadow;
    stele.add(slab);
    for (const side of [1, -1]) {
      const carving = new THREE.Mesh(steleFaceGeo, steleFaceMats[i]);
      carving.position.set(0, 0.32, side * 0.047);
      carving.rotation.y = side === 1 ? 0 : Math.PI;
      stele.add(carving);
    }
    const incense = new THREE.Group();
    incense.position.set(0, 0, 0.46);
    incense.add(new THREE.Mesh(bowlGeo, bowlMat), new THREE.Mesh(sticksGeo, stickMat), new THREE.Mesh(embersGeo, emberMat));
    if (level !== 'low') incense.add(new THREE.Mesh(smokeGeo, smokeMat));
    const dustPuffs = new THREE.Mesh(dustGeo, dustMat);
    dustPuffs.position.z = -0.5;
    dustPuffs.visible = false;
    tombstoneGroup.add(stele, incense, dustPuffs);
    seatAnchorGroup.add(tombstoneGroup);

    // Jade spirit: the same puppet in the ghost shader, legs replaced by a lathe tail.
    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    ghostGroup.userData = { seatIndex: i, playerId: '' };
    const spirit = (opacity: number, depthWrite: boolean, additive = false) =>
      keep(createSpectralGhostShaderMaterial({ baseColor: 0x4e8a7a, rimColor: 0xcfefe2, opacity, rimPower: 2.2, depthWrite, additive }));
    const ghostBodyShaderMat = spirit(0.55, true);
    const ghostWispShaderMat = spirit(0.34, false, true);
    const ghostShaderMats = [ghostBodyShaderMat, ghostWispShaderMat];
    const ghostEyeMat = keep(new THREE.MeshBasicMaterial({ color: 0xd8f8ff, toneMapped: false }));

    const ghostTailGroup = new THREE.Group();
    ghostTailGroup.position.y = 0.52;
    ghostTailGroup.add(new THREE.Mesh(tailGeo, ghostBodyShaderMat));
    const ghostMotesGroup = new THREE.Group();
    ghostMotesGroup.position.y = 0.88;
    ghostMotesGroup.add(new THREE.Mesh(motesGeo, ghostWispShaderMat));
    const ghostTorsoGroup = new THREE.Group();
    ghostTorsoGroup.position.set(0, 0.52, 0);
    ghostGroup.add(ghostTailGroup, ghostMotesGroup, ghostTorsoGroup);

    const spiritPart = (parent: THREE.Object3D, key: keyof PuppetGeometry) => {
      const mesh = new THREE.Mesh(emptyGeo, ghostBodyShaderMat);
      parent.add(mesh);
      skinned.push({ mesh, part: key, line: null });
    };
    spiritPart(ghostTorsoGroup, 'torso');
    const ghostHeadGroup = new THREE.Group();
    ghostTorsoGroup.add(ghostHeadGroup);
    spiritPart(ghostHeadGroup, 'head');
    const ghostLeftArm = new THREE.Group();
    const ghostRightArm = new THREE.Group();
    ghostTorsoGroup.add(ghostLeftArm, ghostRightArm);
    spiritPart(ghostLeftArm, 'leftArm');
    spiritPart(ghostRightArm, 'rightArm');
    for (const x of [-0.085, 0.085]) {
      const eye = new THREE.Mesh(eyeGeo, ghostEyeMat);
      eye.position.set(x, 0.045, 0.258);
      ghostHeadGroup.add(eye);
    }
    const ghostWolfEarsGroup = new THREE.Group();
    ghostWolfEarsGroup.visible = false;
    ghostWolfEarsGroup.add(new THREE.Mesh(wolfMaskGeo, ghostBodyShaderMat));
    ghostHeadGroup.add(ghostWolfEarsGroup);

    const ghostHitbox = new THREE.Mesh(ghostHitboxGeo, hiddenMat);
    ghostHitbox.position.y = 0.85;
    ghostHitbox.userData = { seatIndex: i, isGhostHitbox: true, playerId: '' };
    ghostGroup.add(ghostHitbox);
    clickables.push(ghostHitbox);
    scene.add(ghostGroup);

    const hitbox = new THREE.Mesh(hitboxGeo, hiddenMat);
    hitbox.position.y = 0.95;
    hitbox.userData = { seatIndex: i, playerId: '' };
    group.add(hitbox);
    clickables.push(hitbox);
    scene.add(group);

    let wornKey = '';
    let faded = false;
    const applyLook = (avatar?: PuppetCosmetics | null) => {
      // A wolf mask (only ever shown to viewers allowed to see it) is worn bare-headed, so no hat pokes through.
      const masked = wolfEarsGroup.visible || ghostWolfEarsGroup.visible;
      let style = puppetStyle(seatNumber, masked ? { cloakColor: avatar?.cloakColor, hat: 'none' } : avatar);
      if (masked) style = { ...style, hair: -1 }; // the topknot hid the ears
      const key = puppetKey(style, level);
      if (key === wornKey) return;
      wornKey = key;
      const g = geometryFor(style);
      for (const s of skinned) {
        s.mesh.geometry = g[s.part];
        if (s.line) s.line.geometry = g[s.part];
      }
      const build = BUILDS[style.build];
      leftArm.position.set(-build.armX, build.shoulderY, 0.02);
      rightArm.position.set(build.armX, build.shoulderY, 0.02);
      ghostLeftArm.position.copy(leftArm.position);
      ghostRightArm.position.copy(rightArm.position);
      headGroup.position.set(0, build.headY, 0.02);
      ghostHeadGroup.position.copy(headGroup.position);
      seatVisual.look = style;
      seatVisual.headTop = 0.15 + build.headY + HAT_TOP[style.hat];
    };
    const setFade = (opacity: number) => {
      const next = opacity < 1;
      if (next !== faded) {
        faded = next;
        cloakMat.transparent = next;
        cloakMat.needsUpdate = true;
        for (const s of skinned) if (s.line) s.line.visible = !next;
      }
      cloakMat.opacity = opacity;
    };

    const seatVisual: AgrouSeatVisual = {
      group,
      seatAnchorGroup,
      stoolGroup,
      bodyGroup,
      torsoGroup,
      headGroup,
      leftHipPivot,
      leftKneePivot,
      rightHipPivot,
      rightKneePivot,
      leftArm,
      rightArm,
      pointGlowMesh,
      musketGroup,
      musketSmoke,
      ghostGroup,
      ghostTorsoGroup,
      ghostTailGroup,
      ghostLeftArm,
      ghostRightArm,
      ghostMotesGroup,
      ghostShaderMats,
      ghostEyeMat,
      ghostWolfEarsGroup,
      hitbox,
      ghostHitbox,
      stoolHitbox,
      shadowDisc,
      haloRing,
      haloMat,
      sealMesh,
      sealT: 0,
      setRingDashed,
      cloakMat,
      baseCloakRoughness: baseRoughness,
      eyeLeftMat,
      eyeRightMat,
      tombstoneGroup,
      shieldRing,
      loverHeart,
      wolfEarsGroup,
      eyes,
      claws,
      angerAuraGroup,
      happyAuraGroup,
      mayorCrownGroup,
      koProgress: 0,
      wobbleTimer: 0,
      hitRecoilX: 0,
      hitRecoilZ: 0,
      hitRecoilTimer: 0,
      throwAnimTimer: 0,
      throwTargetYaw: 0,
      wetTimer: 0,
      reactionType: 'none',
      reactionTimer: 0,
      emoteType: null,
      emoteTimer: 0,
      standFactor: 0,
      walkPhase: 0,
      landingCompress: 0,
      prevBodyYaw: 0,
      nightCutsceneOverride: false,
      yOffset: 0,
      vy: 0,
      isGrounded: true,
      isSwimming: false,
      swimBlend: 0,
      swimPhase: 0,
      waterDepth: 0,
      lastSwimRippleTime: 0,
      crouchBlend: 0,
      headLookYaw: 0,
      headLookPitch: 0,
      baseAngle: 0,
      homePos: new THREE.Vector3(),
      currentPos: new THREE.Vector3(),
      ghostPos: new THREE.Vector3(),
      ghostVelocity: { x: 0, z: 0 },
      ghostHoverHeight: 1.55,
      ghostFacingYaw: 0,
      ghostInitialized: false,
      ghostWanderTarget: { x: 0, z: 0 },
      ghostWanderWaitTimer: 0,
      worldPos: new THREE.Vector3(),
      ghostBobY: 0,
      playerId: '',
      look: puppetStyle(seatNumber),
      applyLook,
      setFade,
      headTop: 1.45,
      deathT: -1,
      hung: false,
      wasAlive: false,
      dustPuffs,
      voteTargetId: null,
      voteT: 0,
    };
    applyLook();

    // Initialize in seated pose by default
    applyAdventurerBodyPose(seatVisual, {
      standFactor: 0,
      walkPhase: 0,
      moveSpeedRatio: 0,
      crouchBlend: 0,
      jumpHeight: 0,
    });

    seats.push(seatVisual);
  }

  // Mirror the per-seat proxies into the two instanced meshes (matrices are current by render time).
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
  const sync = (mesh: THREE.InstancedMesh, proxy: (s: AgrouSeatVisual) => THREE.Object3D) => () => {
    seats.forEach((s, i) => {
      const o = proxy(s);
      mesh.setMatrixAt(i, shown(o) ? o.matrixWorld : hidden);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  stools.onBeforeRender = sync(stools, (s) => s.stoolGroup);
  discs.onBeforeRender = sync(discs, (s) => s.shadowDisc);
  for (let i = 0; i < maxSeats; i++) {
    stools.setMatrixAt(i, hidden);
    discs.setMatrixAt(i, hidden);
  }

  const dispose = () => {
    for (const g of geometries.values()) for (const geo of Object.values(g)) geo.dispose();
    geometries.clear();
    for (const x of owned) x.dispose();
    stools.dispose();
    discs.dispose();
  };

  return { seats, dispose };
}
