/** Small painted "lacquer room" baked once per map so gloss paint reflects sky, moon and fire (art bible 1.1). */
import * as THREE from 'three';
import { resolveLightState, type LightName } from './lightState';
import type { AgrouMapBiome } from '../../game/agrouMechanics';

export function createEnvReflections(renderer: THREE.WebGLRenderer, biome: AgrouMapBiome, low: boolean) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const bake = (phase: 'day_discussion' | 'night' | 'day_voting') => {
    const s = resolveLightState({
      phase, round: 1, isTitleScreen: false, isBlindfolded: false, isDeathCinematic: false,
      mapBiome: biome, sincePhase: 99, prevPhase: null,
    });
    const room = new THREE.Scene();
    const skyGeo = new THREE.SphereGeometry(20, 16, 12);
    const p = skyGeo.attributes.position;
    const colors = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 20;
      if (y < 0) c.copy(s.hemiGround);
      else if (y < 0.3) c.lerpColors(s.skyHorizon, s.skyMid, y / 0.3);
      else c.lerpColors(s.skyMid, s.skyTop, (y - 0.3) / 0.7);
      c.toArray(colors, i * 3);
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
    const orb = (r: number, color: THREE.Color, gain: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(gain) }));
      m.position.set(x, y, z);
      return m;
    };
    const sunPos = new THREE.Vector3(s.sunX, s.sunY, s.sunZ).setLength(6);
    room.add(sky, orb(1.1, s.sunColor, 6, sunPos.x, sunPos.y, sunPos.z), orb(0.7, new THREE.Color(0xff8a2a), 4, 0, -1.2, 0));
    const target = pmrem.fromScene(room, 0.03);
    room.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    return target;
  };

  const nightRt = bake('night');
  const dayRt = low ? nightRt : bake('day_discussion');
  const voteRt = low ? nightRt : bake('day_voting');
  pmrem.dispose();

  return {
    textureFor: (name: LightName) =>
      (name === 'voting' ? voteRt : name === 'day' || name === 'dawn' || name === 'over' ? dayRt : nightRt).texture,
    // Dispose the render targets: disposing only their textures leaks the GPU objects on every map switch.
    dispose: () => new Set([nightRt, dayRt, voteRt]).forEach((t) => t.dispose()),
  };
}
