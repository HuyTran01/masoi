import * as THREE from 'three';
import type { RefObject } from 'react';
import type { PropType } from '../../../types/game';
import { sound } from '../../../utils/sound';
import type { AgrouSeatVisual } from '../buildAgrouAdventurer';
import type { Frame } from '../scene/types';

interface ActiveProjectile3D {
  id: string;
  group: THREE.Group;
  trailGroup: THREE.Group;
  trailParticles: THREE.Mesh[];
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  targetSeatIndex: number;
  propType: PropType;
  progress: number;
  flightDuration: number;
  apexHeight: number;
}

interface SplatParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rotSpeed: number;
  isFloatingGas?: boolean;
  isFlutterPetal?: boolean;
}

interface ActiveSplatEffect3D {
  group: THREE.Group;
  particles: SplatParticle[];
  puddleMesh: THREE.Group;
  bodySplatMesh: THREE.Group;
  attachedParent: THREE.Object3D | null;
  targetSeatIndex: number;
  age: number;
  maxAge: number;
  propType: PropType;
}

const _arcPos = new THREE.Vector3();
const _arcPrevPos = new THREE.Vector3();
const _velVec = new THREE.Vector3();

/** Thrown prop projectiles and their impact splats. */
export function createThrownProps(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  seats: AgrouSeatVisual[],
  processedPropsRef: RefObject<Set<string>>
) {
  const activeProjectiles: ActiveProjectile3D[] = [];
  const activeSplats: ActiveSplatEffect3D[] = [];

  const tomatoSkinMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 });
  const tomatoSeedMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.4 });
  const tomatoStemMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.65 });
  const eggShellMat = new THREE.MeshStandardMaterial({ color: 0xecfccb, roughness: 0.32 });
  const eggYolkMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    emissive: 0xa16207,
    emissiveIntensity: 0.35,
    roughness: 0.15,
  });
  const stinkGasMat = new THREE.MeshBasicMaterial({ color: 0x84cc16, transparent: true, opacity: 0.65 });
  const rosePetalMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 });
  const roseHeartMat = new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.9 });
  const roseWrapMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.6 });
  const waterLiquidMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.4,
    roughness: 0.12,
    transparent: true,
    opacity: 0.86,
  });
  const waterFoamMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const propGoldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.7, roughness: 0.3 });

  const unitSphereGeo = new THREE.SphereGeometry(1, 10, 10);
  const unitConeGeo = new THREE.ConeGeometry(1, 1, 7);
  const unitTorusGeo = new THREE.TorusGeometry(1, 0.14, 6, 16);
  const splatChunkGeo = new THREE.DodecahedronGeometry(0.085, 0);
  const heartPetalGeo = new THREE.OctahedronGeometry(0.075, 0);

  const createCompositePropGroup = (
    propType: PropType
  ): { group: THREE.Group; trailGroup: THREE.Group; trailParticles: THREE.Mesh[] } => {
    const g = new THREE.Group();
    const trailGroup = new THREE.Group();
    const trailParticles: THREE.Mesh[] = [];

    if (propType === 'tomato') {
      const body = new THREE.Mesh(unitSphereGeo, tomatoSkinMat);
      body.scale.set(0.26, 0.21, 0.26);
      g.add(body);
      for (let k = 0; k < 5; k++) {
        const leaf = new THREE.Mesh(unitConeGeo, tomatoStemMat);
        leaf.scale.set(0.045, 0.12, 0.045);
        const a = (k / 5) * Math.PI * 2;
        leaf.position.set(Math.cos(a) * 0.07, 0.21, Math.sin(a) * 0.07);
        leaf.rotation.z = -Math.cos(a) * 0.8;
        leaf.rotation.x = Math.sin(a) * 0.8;
        g.add(leaf);
      }
      for (let t = 0; t < 4; t++) {
        const drop = new THREE.Mesh(splatChunkGeo, tomatoSkinMat);
        drop.scale.setScalar(0.55 - t * 0.08);
        trailGroup.add(drop);
        trailParticles.push(drop);
      }
    } else if (propType === 'egg') {
      const eggBody = new THREE.Mesh(unitSphereGeo, eggShellMat);
      eggBody.scale.set(0.19, 0.27, 0.19);
      g.add(eggBody);
      const stinkRing = new THREE.Mesh(unitTorusGeo, stinkGasMat);
      stinkRing.scale.setScalar(0.28);
      stinkRing.rotation.x = Math.PI / 2;
      g.add(stinkRing);
      for (let t = 0; t < 4; t++) {
        const puff = new THREE.Mesh(splatChunkGeo, stinkGasMat);
        puff.scale.setScalar(0.75 - t * 0.1);
        trailGroup.add(puff);
        trailParticles.push(puff);
      }
    } else if (propType === 'rose') {
      const coneWrap = new THREE.Mesh(unitConeGeo, roseWrapMat);
      coneWrap.scale.set(0.18, 0.42, 0.18);
      coneWrap.rotation.x = Math.PI;
      coneWrap.position.y = -0.05;
      g.add(coneWrap);
      const ribbon = new THREE.Mesh(unitTorusGeo, propGoldMat);
      ribbon.scale.setScalar(0.11);
      ribbon.rotation.x = Math.PI / 2;
      ribbon.position.y = -0.08;
      g.add(ribbon);
      [
        [0, 0.2, 0],
        [-0.09, 0.17, 0.06],
        [0.09, 0.17, -0.06],
      ].forEach(([bx, by, bz]) => {
        const bud = new THREE.Mesh(splatChunkGeo, rosePetalMat);
        bud.scale.setScalar(1.35);
        bud.position.set(bx, by, bz);
        g.add(bud);
      });
      for (let t = 0; t < 4; t++) {
        const petal = new THREE.Mesh(t % 2 === 0 ? splatChunkGeo : heartPetalGeo, t % 2 === 0 ? rosePetalMat : roseHeartMat);
        petal.scale.set(0.75, 0.22, 0.75);
        trailGroup.add(petal);
        trailParticles.push(petal);
      }
    } else {
      // Splashing liquid water arc + translucent curved splash sheet (replaces vanishing iron bucket!)
      const splashSheet = new THREE.Mesh(unitSphereGeo, waterLiquidMat);
      splashSheet.scale.set(0.26, 0.14, 0.46);
      g.add(splashSheet);
      const foamCrest = new THREE.Mesh(unitSphereGeo, waterFoamMat);
      foamCrest.scale.set(0.32, 0.09, 0.28);
      foamCrest.position.set(0, 0.07, 0.14);
      g.add(foamCrest);
      for (let d = 0; d < 4; d++) {
        const lobe = new THREE.Mesh(splatChunkGeo, d % 2 === 0 ? waterLiquidMat : waterFoamMat);
        lobe.scale.set(0.85, 0.55, 1.35);
        lobe.position.set((d - 1.5) * 0.12, (d % 2) * 0.06, -0.14 - d * 0.06);
        g.add(lobe);
      }
      for (let t = 0; t < 5; t++) {
        const splash = new THREE.Mesh(splatChunkGeo, t % 2 === 0 ? waterLiquidMat : waterFoamMat);
        splash.scale.setScalar(0.85 - t * 0.11);
        trailGroup.add(splash);
        trailParticles.push(splash);
      }
    }
    return { group: g, trailGroup, trailParticles };
  };

  const spawnPropImpactEffect = (targetSeatIndex: number, propType: PropType) => {
    const seat = seats[targetSeatIndex];
    if (!seat) return;
    const effectGroup = new THREE.Group();
    effectGroup.position.copy(seat.currentPos);
    scene.add(effectGroup);

    const particles: SplatParticle[] = [];
    const particleCount = propType === 'rose' ? 16 : 14;
    for (let k = 0; k < particleCount; k++) {
      let pMat: THREE.Material = tomatoSkinMat;
      let pGeo: THREE.BufferGeometry = splatChunkGeo;
      if (propType === 'tomato') {
        pMat = k % 4 === 0 ? tomatoSeedMat : k % 5 === 0 ? tomatoStemMat : tomatoSkinMat;
      } else if (propType === 'egg') {
        pMat = k % 3 === 0 ? eggShellMat : k % 3 === 1 ? eggYolkMat : stinkGasMat;
      } else if (propType === 'rose') {
        pMat = k % 3 === 0 ? roseHeartMat : k % 5 === 0 ? tomatoStemMat : rosePetalMat;
        pGeo = k % 3 === 0 ? heartPetalGeo : splatChunkGeo;
      } else {
        pMat = k % 3 === 0 ? waterFoamMat : waterLiquidMat;
      }
      const m = new THREE.Mesh(pGeo, pMat);
      const angle = (k / particleCount) * Math.PI * 2 + Math.random() * 0.4;
      const speed = propType === 'rose' ? 0.45 + Math.random() * 0.65 : 1.3 + Math.random() * 2.1;
      m.position.set(
        propType === 'rose' ? Math.cos(angle) * 0.35 : 0,
        propType === 'rose' ? 1.55 + Math.random() * 0.45 : 1.25,
        propType === 'rose' ? Math.sin(angle) * 0.35 : 0.15
      );
      if (propType === 'rose') {
        m.scale.set(k % 3 === 0 ? 0.9 : 0.95, k % 3 === 0 ? 0.9 : 0.2, 0.95);
      } else {
        m.scale.setScalar(0.65 + Math.random() * 0.65);
      }
      effectGroup.add(m);
      particles.push({
        mesh: m,
        vx: Math.cos(angle) * speed,
        vy: propType === 'rose' ? 0.8 + Math.random() * 0.7 : 2.0 + Math.random() * 2.2,
        vz: Math.sin(angle) * speed,
        rotSpeed: propType === 'rose' ? (Math.random() - 0.5) * 4.5 : (Math.random() - 0.5) * 14,
        isFloatingGas: propType === 'egg' && k % 3 === 2,
        isFlutterPetal: propType === 'rose',
      });
    }

    const puddleGroup = new THREE.Group();
    puddleGroup.position.set(0, 0.04, 0.25);
    // Attach bodySplatGroup directly to seat.torsoGroup so pulp/yolk/droplets stick from every angle!
    const bodySplatGroup = new THREE.Group();
    bodySplatGroup.position.set(0, 0.28, 0.24);

    if (propType === 'tomato') {
      for (let b = 0; b < 5; b++) {
        const blob = new THREE.Mesh(unitSphereGeo, tomatoSkinMat);
        const r = 0.12 + (b % 3) * 0.06;
        blob.scale.set(r, 0.025, r);
        blob.position.set((Math.random() - 0.5) * 0.45, 0, (Math.random() - 0.5) * 0.45);
        puddleGroup.add(blob);
        const chestBlob = new THREE.Mesh(unitSphereGeo, b % 3 === 0 ? tomatoSeedMat : tomatoSkinMat);
        chestBlob.scale.set(0.085, 0.09, 0.032);
        chestBlob.position.set((Math.random() - 0.5) * 0.22, (Math.random() - 0.5) * 0.24, 0);
        bodySplatGroup.add(chestBlob);
      }
    } else if (propType === 'egg') {
      const eggWhite = new THREE.Mesh(unitSphereGeo, eggShellMat);
      eggWhite.scale.set(0.36, 0.02, 0.32);
      const eggYolk = new THREE.Mesh(unitSphereGeo, eggYolkMat);
      eggYolk.scale.set(0.15, 0.06, 0.15);
      eggYolk.position.y = 0.02;
      puddleGroup.add(eggWhite, eggYolk);
      const chestWhite = new THREE.Mesh(unitSphereGeo, eggShellMat);
      chestWhite.scale.set(0.16, 0.14, 0.03);
      const chestYolk = new THREE.Mesh(unitSphereGeo, eggYolkMat);
      chestYolk.scale.set(0.1, 0.1, 0.045);
      chestYolk.position.z = 0.015;
      bodySplatGroup.add(chestWhite, chestYolk);
    } else if (propType === 'rose') {
      for (let b = 0; b < 7; b++) {
        const a = (b / 7) * Math.PI * 2;
        const petal = new THREE.Mesh(splatChunkGeo, rosePetalMat);
        petal.scale.set(0.9, 0.18, 0.9);
        petal.position.set(Math.cos(a) * 0.42, 0.02, Math.sin(a) * 0.42);
        puddleGroup.add(petal);
      }
    } else {
      const waterPool = new THREE.Mesh(unitSphereGeo, waterLiquidMat);
      waterPool.scale.set(0.55, 0.02, 0.55);
      puddleGroup.add(waterPool);
      for (let d = 0; d < 6; d++) {
        const drop = new THREE.Mesh(unitSphereGeo, d % 2 === 0 ? waterLiquidMat : waterFoamMat);
        drop.scale.set(0.045, 0.065, 0.03);
        drop.position.set((Math.random() - 0.5) * 0.24, (Math.random() - 0.5) * 0.26, 0);
        bodySplatGroup.add(drop);
      }
    }

    effectGroup.add(puddleGroup);
    seat.torsoGroup.add(bodySplatGroup);
    activeSplats.push({
      group: effectGroup,
      particles,
      puddleMesh: puddleGroup,
      bodySplatMesh: bodySplatGroup,
      attachedParent: seat.torsoGroup,
      targetSeatIndex,
      age: 0,
      maxAge: 5.0,
      propType,
    });
  };

  // A death film, a public death or nightfall/dawn wipes everything thrown: nothing sticks into the next scene.
  let lastStage = '';
  const clear = () => {
    for (const proj of activeProjectiles.splice(0)) scene.remove(proj.group, proj.trailGroup);
    for (const splat of activeSplats.splice(0)) {
      splat.attachedParent?.remove(splat.bodySplatMesh);
      scene.remove(splat.group);
    }
    for (const seat of seats) seat.reactionTimer = seat.wetTimer = seat.wobbleTimer = seat.hitRecoilTimer = 0;
  };

  const update = ({ st, simDt, elapsedTotal, activePlayers, activeDeathCinematic }: Pick<Frame, 'st' | 'simDt' | 'elapsedTotal' | 'activePlayers' | 'activeDeathCinematic'>) => {
    const staged = Boolean(activeDeathCinematic || st.verdictIds);
    const stage = staged ? 'staged' : st.phase.startsWith('night') ? 'night' : 'day';
    if (stage !== lastStage) clear();
    lastStage = stage;

    // Spawn New Detailed Composite 3D Thrown Prop Projectiles (launched from right hand / FPV hand!)
    for (const propEv of st.thrownProps) {
      if (!processedPropsRef.current.has(propEv.id)) {
        processedPropsRef.current.add(propEv.id);
        // Nobody may throw at night, and a hidden page draws no frames: neither plays late, on this device alone.
        // (timestamp is when this device got it, so its own clock judges it.)
        if (stage === 'night' || Date.now() - propEv.timestamp > 4000) continue;
        if (staged) {
          // The bite film covers some screens only: unseen there, but it must sound like every other screen.
          // ponytail: no 3D panning and one flight time for all; good enough under a film.
          if (!st.verdictIds) {
            sound.playThrowWhoosh(propEv.propType);
            setTimeout(() => {
              sound.playPropSplat(propEv.propType);
              sound.playPropVictimReaction(propEv.propType);
            }, 450);
          }
          continue;
        }
        const fromIdx = activePlayers.findIndex((p) => p.id === propEv.fromId);
        const toIdx = activePlayers.findIndex((p) => p.id === propEv.toId);
        if (fromIdx !== -1 && toIdx !== -1 && seats[fromIdx] && seats[toIdx]) {
          seats[fromIdx].throwAnimTimer = 0.55;
          const isFromMe = propEv.fromId === st.userPlayerId;
          if (isFromMe) {
            st.fpvThrowSwingTimer = 0.52;
          }
          const { group: propGroup, trailGroup, trailParticles } = createCompositePropGroup(propEv.propType);
          let sPos: THREE.Vector3;
          if (isFromMe && st.cameraPreset === 'first_person') {
            const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
            const rgt = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
            sPos = camera.position.clone().addScaledVector(fwd, 0.72).addScaledVector(rgt, 0.24);
            sPos.y -= 0.14;
          } else {
            const handWorld = new THREE.Vector3();
            seats[fromIdx].rightArm.getWorldPosition(handWorld);
            sPos = handWorld.lengthSq() > 0.01
              ? handWorld.add(new THREE.Vector3(0, 0.12, 0))
              : seats[fromIdx].currentPos.clone().add(new THREE.Vector3(0, 1.45, 0));
          }
          const ePos = seats[toIdx].currentPos.clone().add(new THREE.Vector3(0, 1.32, 0));
          const horizDist = Math.max(1.0, Math.hypot(ePos.x - sPos.x, ePos.z - sPos.z));
          seats[fromIdx].throwTargetYaw = Math.atan2(
            ePos.x - seats[fromIdx].currentPos.x,
            ePos.z - seats[fromIdx].currentPos.z
          );
          const flightDuration = 0.26 + horizDist * 0.032;
          const apexHeight = Math.min(2.6, 0.45 + horizDist * 0.22);
          propGroup.position.copy(sPos);
          scene.add(propGroup);
          scene.add(trailGroup);
          sound.playThrowWhoosh(propEv.propType, { x: sPos.x, y: sPos.y, z: sPos.z });
          activeProjectiles.push({
            id: propEv.id,
            group: propGroup,
            trailGroup,
            trailParticles,
            startPos: sPos,
            endPos: ePos,
            targetSeatIndex: toIdx,
            propType: propEv.propType,
            progress: 0,
            flightDuration,
            apexHeight,
          });
        }
      }
    }

    // Animate Active Flying Projectiles (distance-scaled arc + world-space velocity trails!)
    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
      const proj = activeProjectiles[i];
      const prevP = proj.progress;
      proj.progress += simDt / proj.flightDuration;
      if (proj.progress >= 1) {
        scene.remove(proj.group);
        scene.remove(proj.trailGroup);
        const hitSeat = seats[proj.targetSeatIndex];
        const impactX = hitSeat ? hitSeat.currentPos.x : proj.endPos.x;
        const impactY = hitSeat ? hitSeat.currentPos.y + 1.25 : proj.endPos.y;
        const impactZ = hitSeat ? hitSeat.currentPos.z : proj.endPos.z;
        if (hitSeat) {
          const dx = proj.endPos.x - proj.startPos.x;
          const dz = proj.endPos.z - proj.startPos.z;
          const dLen = Math.hypot(dx, dz) || 1;
          hitSeat.hitRecoilX = dx / dLen;
          hitSeat.hitRecoilZ = dz / dLen;
          hitSeat.hitRecoilTimer = 0.24;
          hitSeat.wobbleTimer = 0.65;
          hitSeat.reactionType =
            proj.propType === 'rose'
              ? 'happy_dance'
              : proj.propType === 'egg'
              ? 'egg_disgust'
              : proj.propType === 'water'
              ? 'water_shiver'
              : 'tomato_splat';
          hitSeat.reactionTimer = 4.6;
          if (proj.propType === 'water') {
            hitSeat.wetTimer = 4.5;
          }
        }
        spawnPropImpactEffect(proj.targetSeatIndex, proj.propType);
        st.trauma = Math.min(1, st.trauma + (proj.propType === 'rose' ? 0.15 : 0.35));
        st.hitstop = 0.04;
        const impactPos = { x: impactX, y: impactY, z: impactZ };
        sound.playPropSplat(proj.propType, impactPos);
        sound.playPropVictimReaction(proj.propType, impactPos);
        activeProjectiles.splice(i, 1);
      } else {
        _arcPrevPos.lerpVectors(proj.startPos, proj.endPos, prevP);
        _arcPrevPos.y += Math.sin(prevP * Math.PI) * proj.apexHeight;
        _arcPos.lerpVectors(proj.startPos, proj.endPos, proj.progress);
        _arcPos.y += Math.sin(proj.progress * Math.PI) * proj.apexHeight;
        proj.group.position.copy(_arcPos);
        if (proj.propType === 'water') {
          // Orient liquid splash sheet cleanly along velocity vector
          _velVec.subVectors(_arcPos, _arcPrevPos);
          if (_velVec.lengthSq() > 1e-6) {
            proj.group.lookAt(_arcPos.x + _velVec.x, _arcPos.y + _velVec.y, _arcPos.z + _velVec.z);
          }
        } else {
          proj.group.rotation.x += simDt * 11;
          proj.group.rotation.z += simDt * 8;
        }
        // Trail particles follow smoothly behind along actual world flight trajectory
        for (let idx = 0; idx < proj.trailParticles.length; idx++) {
          const tp = proj.trailParticles[idx];
          const tLag = Math.max(0, proj.progress - (idx + 1) * 0.065);
          _arcPrevPos.lerpVectors(proj.startPos, proj.endPos, tLag);
          _arcPrevPos.y += Math.sin(tLag * Math.PI) * proj.apexHeight;
          tp.position.set(
            _arcPrevPos.x + Math.sin(elapsedTotal * 12 + idx * 1.9) * 0.04,
            _arcPrevPos.y + Math.cos(elapsedTotal * 10 + idx) * 0.03,
            _arcPrevPos.z + Math.cos(elapsedTotal * 12 + idx * 1.9) * 0.04
          );
          tp.rotation.set(elapsedTotal * 5 + idx, elapsedTotal * 4, 0);
        }
      }
    }

    // Animate Active Impact Splat Effects
    for (let i = activeSplats.length - 1; i >= 0; i--) {
      const splat = activeSplats[i];
      splat.age += simDt;
      const targetSeat = seats[splat.targetSeatIndex];
      if (targetSeat) {
        splat.group.position.copy(targetSeat.currentPos);
      }
      if (splat.age >= splat.maxAge) {
        splat.attachedParent?.remove(splat.bodySplatMesh);
        scene.remove(splat.group);
        activeSplats.splice(i, 1);
        continue;
      }
      for (const pt of splat.particles) {
        if (pt.isFloatingGas) {
          pt.mesh.position.y += 0.82 * simDt;
          pt.mesh.position.x += Math.sin(elapsedTotal * 5 + pt.vx) * 0.28 * simDt;
        } else if (pt.isFlutterPetal) {
          pt.vy = Math.max(-0.52, pt.vy - 1.9 * simDt);
          pt.mesh.position.x += (pt.vx * 0.28 + Math.sin(elapsedTotal * 4.5 + pt.vz) * 0.26) * simDt;
          pt.mesh.position.y = Math.max(0.06, pt.mesh.position.y + pt.vy * simDt);
          pt.mesh.position.z += (pt.vz * 0.28 + Math.cos(elapsedTotal * 4.0 + pt.vx) * 0.22) * simDt;
        } else {
          pt.vy -= 9.8 * simDt;
          pt.mesh.position.x += pt.vx * simDt;
          pt.mesh.position.y += pt.vy * simDt;
          pt.mesh.position.z += pt.vz * simDt;
          if (pt.mesh.position.y < 0.06) {
            pt.mesh.position.y = 0.06;
            pt.vx *= 0.4;
            pt.vz *= 0.4;
            pt.vy = 0;
          }
        }
        pt.mesh.rotation.x += pt.rotSpeed * simDt;
        pt.mesh.rotation.z += pt.rotSpeed * simDt;
      }
      const fadeRatio =
        splat.age > splat.maxAge - 1.2
          ? Math.max(0.01, (splat.maxAge - splat.age) / 1.2)
          : 1;
      splat.puddleMesh.scale.setScalar(fadeRatio);
      splat.bodySplatMesh.scale.setScalar(fadeRatio);
    }
  };

  const dispose = () => {
    for (const proj of activeProjectiles) {
      scene.remove(proj.group);
      scene.remove(proj.trailGroup);
    }
    for (const splat of activeSplats) {
      splat.attachedParent?.remove(splat.bodySplatMesh);
      scene.remove(splat.group);
    }
    tomatoSkinMat.dispose();
    tomatoSeedMat.dispose();
    tomatoStemMat.dispose();
    eggShellMat.dispose();
    eggYolkMat.dispose();
    stinkGasMat.dispose();
    rosePetalMat.dispose();
    roseHeartMat.dispose();
    roseWrapMat.dispose();
    waterLiquidMat.dispose();
    waterFoamMat.dispose();
    propGoldMat.dispose();
    unitSphereGeo.dispose();
    unitConeGeo.dispose();
    unitTorusGeo.dispose();
    splatChunkGeo.dispose();
    heartPetalGeo.dispose();
  };

  return { update, dispose };
}
