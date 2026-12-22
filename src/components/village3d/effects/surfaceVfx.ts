import * as THREE from 'three';
import type { Frame, SeatRig } from '../scene/types';

const _dummyObj = new THREE.Object3D();
const _vfxColor = new THREE.Color();

/** Pooled ground puffs, snow prints, frost breath, splashes and water ripple rings. */
export function createSurfaceVfx(scene: THREE.Scene) {
  const SURFACE_VFX_COUNT = 28;
  const surfaceVfxGeo = new THREE.DodecahedronGeometry(0.11, 0);
  const surfaceVfxMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const surfaceVfxInst = new THREE.InstancedMesh(surfaceVfxGeo, surfaceVfxMat, SURFACE_VFX_COUNT);
  surfaceVfxInst.frustumCulled = false;
  scene.add(surfaceVfxInst);

  type SurfaceVfxKind = 'dust' | 'snowprint' | 'frost' | 'splash';
  interface SurfaceVfxSlot {
    active: boolean;
    kind: SurfaceVfxKind;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    rotY: number;
    age: number;
    maxAge: number;
    baseScale: number;
  }
  const surfaceVfxSlots: SurfaceVfxSlot[] = Array.from({ length: SURFACE_VFX_COUNT }, () => ({
    active: false,
    kind: 'dust',
    x: 0,
    y: -50,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rotY: 0,
    age: 0,
    maxAge: 1,
    baseScale: 1,
  }));
  let surfaceVfxCursor = 0;

  const spawnSurfaceVfx = (
    kind: SurfaceVfxKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    rotY: number,
    maxAge: number,
    baseScale: number
  ) => {
    let chosenIdx = -1;
    for (let i = 0; i < SURFACE_VFX_COUNT; i++) {
      if (!surfaceVfxSlots[i].active) {
        chosenIdx = i;
        break;
      }
    }
    if (chosenIdx === -1) {
      chosenIdx = surfaceVfxCursor % SURFACE_VFX_COUNT;
      surfaceVfxCursor = (surfaceVfxCursor + 1) % SURFACE_VFX_COUNT;
    }
    const slot = surfaceVfxSlots[chosenIdx];
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.rotY = rotY;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.baseScale = baseScale;
  };

  // Pooled flat expanding river water ripple rings (y = -0.22m in 'autumn' stream)
  const RIPPLE_COUNT = 8;
  const rippleGeo = new THREE.RingGeometry(0.14, 0.24, 18);
  rippleGeo.rotateX(-Math.PI / 2);
  const waterRipples = Array.from({ length: RIPPLE_COUNT }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xdbf4ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    return { mesh, mat, active: false, age: 0, maxAge: 0.85 };
  });
  let rippleCursor = 0;
  const spawnWaterRipple = (x: number, z: number, waterY = -0.22) => {
    const r = waterRipples[rippleCursor % RIPPLE_COUNT];
    rippleCursor = (rippleCursor + 1) % RIPPLE_COUNT;
    r.active = true;
    r.age = 0;
    r.mesh.position.set(x, waterY + 0.03, z);
    r.mesh.scale.setScalar(1);
    r.mesh.visible = true;
    r.mat.opacity = 0.68;
  };

  let lastFrostBreathTime = 0;

  const update = (
    { simDt, elapsedTotal, activePlayers, count, activeBiomeKey, isNightBlindfolded, activeDeathCinematic }: Frame,
    { seats }: SeatRig
  ) => {
    // Frostpeak subtle frost-breath puffs every ~2.6s from living adventurers
    if (
      activeBiomeKey === 'frostpeak' &&
      !isNightBlindfolded &&
      !activeDeathCinematic &&
      elapsedTotal - lastFrostBreathTime > 2.6 &&
      count > 0
    ) {
      lastFrostBreathTime = elapsedTotal;
      const pickIdx = Math.floor(elapsedTotal) % count;
      const bPlayer = activePlayers[pickIdx];
      const bSeat = seats[pickIdx];
      if (bPlayer?.isAlive && bSeat?.group.visible) {
        const bYaw = bSeat.group.rotation.y + bSeat.bodyGroup.rotation.y + bSeat.torsoGroup.rotation.y;
        spawnSurfaceVfx(
          'frost',
          bSeat.currentPos.x + Math.sin(bYaw) * 0.28,
          bSeat.currentPos.y + (bSeat.standFactor > 0.5 ? 1.62 : 1.38),
          bSeat.currentPos.z + Math.cos(bYaw) * 0.28,
          Math.sin(bYaw) * 0.35,
          0.28,
          Math.cos(bYaw) * 0.35,
          bYaw,
          0.95,
          0.65
        );
      }
    }

    // Update Pooled Surface VFX (dust puffs, 8s snow footprints, frost breath, water splash droplets)
    let anySurfaceVfxActive = false;
    for (let i = 0; i < SURFACE_VFX_COUNT; i++) {
      const slot = surfaceVfxSlots[i];
      if (!slot.active) {
        _dummyObj.position.set(0, -50, 0);
        _dummyObj.scale.setScalar(0.0001);
        _dummyObj.updateMatrix();
        surfaceVfxInst.setMatrixAt(i, _dummyObj.matrix);
        continue;
      }
      slot.age += simDt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        _dummyObj.position.set(0, -50, 0);
        _dummyObj.scale.setScalar(0.0001);
        _dummyObj.updateMatrix();
        surfaceVfxInst.setMatrixAt(i, _dummyObj.matrix);
        continue;
      }
      anySurfaceVfxActive = true;
      const lifeT = slot.age / slot.maxAge;
      if (slot.kind === 'snowprint') {
        const fade = lifeT > 0.8 ? Math.max(0.01, (1 - lifeT) / 0.2) : 1;
        _dummyObj.position.set(slot.x, slot.y, slot.z);
        _dummyObj.rotation.set(0, slot.rotY, 0);
        _dummyObj.scale.set(0.95 * slot.baseScale * fade, 0.12 * fade, 1.55 * slot.baseScale * fade);
        _vfxColor.setHex(0x87a5be);
      } else if (slot.kind === 'splash') {
        slot.vy -= 9.5 * simDt;
        slot.x += slot.vx * simDt;
        slot.y = Math.max(-0.22, slot.y + slot.vy * simDt);
        slot.z += slot.vz * simDt;
        const sc = Math.max(0.05, (1 - lifeT) * slot.baseScale);
        _dummyObj.position.set(slot.x, slot.y, slot.z);
        _dummyObj.rotation.set(elapsedTotal * 4 + i, slot.rotY, 0);
        _dummyObj.scale.setScalar(sc);
        _vfxColor.setHex(0x7dd3fc);
      } else if (slot.kind === 'frost') {
        slot.x += slot.vx * simDt;
        slot.y += slot.vy * simDt;
        slot.z += slot.vz * simDt;
        const sc = (0.65 + lifeT * 1.25) * (1 - lifeT) * slot.baseScale;
        _dummyObj.position.set(slot.x, slot.y, slot.z);
        _dummyObj.rotation.set(0, slot.rotY + elapsedTotal, 0);
        _dummyObj.scale.setScalar(Math.max(0.02, sc));
        _vfxColor.setHex(0xe6f4ff);
      } else {
        // Dirt dust puff
        slot.x += slot.vx * simDt;
        slot.y += slot.vy * simDt;
        slot.z += slot.vz * simDt;
        slot.vy *= Math.max(0, 1 - 2.4 * simDt);
        const sc = (0.7 + lifeT * 1.15) * (1 - lifeT) * slot.baseScale;
        _dummyObj.position.set(slot.x, slot.y, slot.z);
        _dummyObj.rotation.set(elapsedTotal * 2, slot.rotY, 0);
        _dummyObj.scale.setScalar(Math.max(0.02, sc));
        _vfxColor.setHex(0xcab48e);
      }
      _dummyObj.updateMatrix();
      surfaceVfxInst.setMatrixAt(i, _dummyObj.matrix);
      surfaceVfxInst.setColorAt(i, _vfxColor);
    }
    surfaceVfxInst.visible = anySurfaceVfxActive;
    if (anySurfaceVfxActive) {
      surfaceVfxInst.instanceMatrix.needsUpdate = true;
      if (surfaceVfxInst.instanceColor) surfaceVfxInst.instanceColor.needsUpdate = true;
    }

    // Update Pooled Expanding River Water Ripple Rings
    for (let i = 0; i < waterRipples.length; i++) {
      const wr = waterRipples[i];
      if (!wr.active) continue;
      wr.age += simDt;
      if (wr.age >= wr.maxAge) {
        wr.active = false;
        wr.mesh.visible = false;
        wr.mat.opacity = 0;
      } else {
        const u = wr.age / wr.maxAge;
        wr.mesh.scale.setScalar(1 + u * 3.2);
        wr.mat.opacity = 0.65 * (1 - u) * (1 - u);
      }
    }
  };

  const dispose = () => {
    surfaceVfxGeo.dispose();
    surfaceVfxMat.dispose();
    rippleGeo.dispose();
    for (const wr of waterRipples) wr.mat.dispose();
  };

  return { spawnSurfaceVfx, spawnWaterRipple, update, dispose };
}

export type SurfaceVfx = ReturnType<typeof createSurfaceVfx>;
