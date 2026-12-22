import { sound } from '../../../utils/sound';
import type { AgrouMapBiome } from '../../../game/agrouMechanics';
import { getRiverCenterZ } from '../buildAgrouEnvironment';
import { sampleWaterSurfaceY } from '../vietnamMapsMath';
import type { Frame, SeatMotion, SeatSlot } from '../scene/types';
import type { SeatPlacement } from '../characters/placeSeat';
import type { SurfaceVfx } from './surfaceVfx';

type FootstepSurface = 'dirt' | 'grass' | 'snow' | 'water';

function getFootstepSurface(
  biome: AgrouMapBiome,
  x: number,
  z: number,
  groundY: number
): FootstepSurface {
  const waterY = sampleWaterSurfaceY(x, z, biome, biome === 'autumn' ? getRiverCenterZ(x) : undefined);
  if (waterY !== null && groundY < waterY - 0.08) return 'water';
  const r = Math.hypot(x, z);
  if (biome === 'frostpeak' && r >= 11.4) return 'snow';
  if (biome === 'san_dinh' || biome === 'hoi_an' || biome === 'son_doong' || biome === 'ha_long') return 'dirt';
  if (biome === 'cau_vang') return r >= 12.2 && groundY > 0.25 && groundY < 1.25 ? 'grass' : 'dirt';
  if (biome !== 'frostpeak' && r >= 11.4) return 'grass';
  return 'dirt';
}

/** Local player's footsteps, swim ripples and landing puffs. */
export function updateFootsteps(
  frame: Frame,
  slot: SeatSlot,
  motion: SeatMotion,
  placed: SeatPlacement,
  { spawnSurfaceVfx, spawnWaterRipple }: SurfaceVfx
) {
  const { activeBiomeKey, elapsedTotal, isLivingSprinting, canUserRoamAlive } = frame;
  const { seat, isMe, prevWalkPhase } = slot;
  const { landedThisFrame, splashedThisFrame, localWaterY } = motion;
  const { groundY, actualHorizDist } = placed;

  if (isMe && canUserRoamAlive) {
    const surface = getFootstepSurface(activeBiomeKey, seat.currentPos.x, seat.currentPos.z, groundY);
    const waterSurfY = localWaterY ?? -0.22;
    const steppedHalfStride =
      seat.isGrounded &&
      !seat.isSwimming &&
      actualHorizDist > 0.002 &&
      Math.floor(prevWalkPhase / Math.PI) !== Math.floor(seat.walkPhase / Math.PI);
    const facingYaw = seat.group.rotation.y + seat.bodyGroup.rotation.y;

    // Swimming continuous water ripples & splash feedback!
    if (seat.isSwimming) {
      const rippleInterval = actualHorizDist > 0.004 ? 0.36 : 0.88;
      if (elapsedTotal - seat.lastSwimRippleTime >= rippleInterval) {
        seat.lastSwimRippleTime = elapsedTotal;
        spawnWaterRipple(seat.currentPos.x, seat.currentPos.z, waterSurfY);
        if (actualHorizDist > 0.004) {
          sound.playFootstep('water', isLivingSprinting, false);
          for (let d = 0; d < 2; d++) {
            const a = Math.random() * Math.PI * 2;
            spawnSurfaceVfx(
              'splash',
              seat.currentPos.x + Math.cos(a) * 0.25,
              waterSurfY + 0.05,
              seat.currentPos.z + Math.sin(a) * 0.25,
              Math.cos(a) * 1.15,
              1.35 + Math.random() * 0.7,
              Math.sin(a) * 1.15,
              a,
              0.45,
              0.72
            );
          }
        }
      }
    }

    if (splashedThisFrame) {
      sound.playFootstep('water', true, true);
      spawnWaterRipple(seat.currentPos.x, seat.currentPos.z, waterSurfY);
      for (let d = 0; d < 6; d++) {
        const a = (d / 6) * Math.PI * 2 + Math.random() * 0.3;
        spawnSurfaceVfx(
          'splash',
          seat.currentPos.x,
          waterSurfY + 0.06,
          seat.currentPos.z,
          Math.cos(a) * 1.9,
          2.4 + Math.random() * 0.9,
          Math.sin(a) * 1.9,
          a,
          0.55,
          0.95
        );
      }
    }

    if (steppedHalfStride) {
      sound.playFootstep(surface, isLivingSprinting, false);
      if (surface === 'water') {
        spawnWaterRipple(seat.currentPos.x, seat.currentPos.z, waterSurfY);
        for (let d = 0; d < 2; d++) {
          const a = Math.random() * Math.PI * 2;
          spawnSurfaceVfx(
            'splash',
            seat.currentPos.x,
            waterSurfY + 0.04,
            seat.currentPos.z,
            Math.cos(a) * 1.1,
            1.5 + Math.random() * 0.8,
            Math.sin(a) * 1.1,
            a,
            0.45,
            0.65
          );
        }
      } else if (surface === 'snow') {
        const footSide = Math.floor(seat.walkPhase / Math.PI) % 2 === 0 ? -0.14 : 0.14;
        spawnSurfaceVfx(
          'snowprint',
          seat.currentPos.x + Math.cos(facingYaw) * footSide,
          groundY + 0.025,
          seat.currentPos.z - Math.sin(facingYaw) * footSide,
          0,
          0,
          0,
          facingYaw,
          8.0,
          1.25
        );
      } else if (surface === 'dirt' && isLivingSprinting) {
        for (let d = 0; d < 2; d++) {
          spawnSurfaceVfx(
            'dust',
            seat.currentPos.x + (Math.random() - 0.5) * 0.25,
            groundY + 0.08,
            seat.currentPos.z + (Math.random() - 0.5) * 0.25,
            (Math.random() - 0.5) * 0.5,
            0.55 + Math.random() * 0.4,
            (Math.random() - 0.5) * 0.5,
            Math.random() * Math.PI,
            0.55,
            0.9
          );
        }
      }
    }

    if (landedThisFrame) {
      sound.playFootstep(surface, isLivingSprinting, true);
      if (surface === 'water') {
        spawnWaterRipple(seat.currentPos.x, seat.currentPos.z, waterSurfY);
        for (let d = 0; d < 4; d++) {
          const a = (d / 4) * Math.PI * 2 + Math.random() * 0.5;
          spawnSurfaceVfx(
            'splash',
            seat.currentPos.x,
            waterSurfY + 0.05,
            seat.currentPos.z,
            Math.cos(a) * 1.6,
            2.1 + Math.random() * 0.7,
            Math.sin(a) * 1.6,
            a,
            0.5,
            0.85
          );
        }
      } else {
        for (let d = 0; d < 4; d++) {
          const a = (d / 4) * Math.PI * 2 + Math.random() * 0.5;
          spawnSurfaceVfx(
            surface === 'snow' ? 'frost' : 'dust',
            seat.currentPos.x + Math.cos(a) * 0.15,
            groundY + 0.08,
            seat.currentPos.z + Math.sin(a) * 0.15,
            Math.cos(a) * 1.1,
            0.65 + Math.random() * 0.4,
            Math.sin(a) * 1.1,
            a,
            0.6,
            1.05
          );
        }
      }
    }
  }
}
