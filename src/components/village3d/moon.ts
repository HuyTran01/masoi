/** The giant blood moon: a camera-anchored disc + halo, identical for every viewer (art bible 1.2). */
import * as THREE from 'three';
import type { LightState } from './lightState';

const DIST = 300;
const DEG = Math.PI / 180;
export const MOON_AZIMUTH = 10 * DEG;

export const moonDirection = (azimuth: number, elevation: number, out = new THREE.Vector3()) =>
  out.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.scale(size / 512, size / 512);
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** White disc with woodblock "seas", paper grain and an ink rim; tinted by the material color. */
const discTexture = (size: number) =>
  canvasTexture(size, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 512, 512);
    const seas = [
      [190, 170, 110, 80, 0.16], [300, 150, 62, 48, 0.12], [330, 270, 92, 70, 0.18], [200, 320, 66, 52, 0.14],
      [140, 250, 48, 62, 0.1], [285, 365, 56, 40, 0.13], [370, 190, 40, 46, 0.11],
    ];
    // Soft-edged "seas", not stickers. A gradient each: Safari has no ctx.filter to blur them with.
    for (const [x, y, rx, ry, a] of seas) {
      g.save();
      g.translate(x, y);
      g.rotate((x + y) % 3);
      g.scale(rx, ry);
      const soft = g.createRadialGradient(0, 0, 0, 0, 0, 1.2);
      soft.addColorStop(0.6, `rgba(92,52,36,${a})`);
      soft.addColorStop(1, 'rgba(92,52,36,0)');
      g.fillStyle = soft;
      g.fillRect(-1.2, -1.2, 2.4, 2.4);
      g.restore();
    }
    g.fillStyle = 'rgba(120,86,60,0.12)';
    for (let i = 0; i < 900; i++) g.fillRect((i * 197.3) % 512, (i * 331.7) % 512, 1 + (i % 2), 1 + (i % 2));
    g.strokeStyle = 'rgba(30,26,23,0.18)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(256, 256, 252, 0, Math.PI * 2);
    g.stroke();
  });

const haloTexture = () =>
  canvasTexture(256, (g) => {
    const grad = g.createRadialGradient(256, 256, 256 / 2.6, 256, 256, 256);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.4)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  });

/** A thin dark cloud that drifts across the title moon. */
function cloudTexture() {
  const c = document.createElement('canvas');
  [c.width, c.height] = [256, 64];
  const g = c.getContext('2d')!;
  for (const [x, y, rx, a] of [[70, 36, 62, 0.9], [128, 30, 80, 1], [190, 38, 58, 0.85], [150, 42, 70, 0.7]]) {
    g.setTransform(1, 0, 0, 0.32, 0, y);
    const grad = g.createRadialGradient(x, 0, 0, x, 0, rx);
    grad.addColorStop(0, `rgba(30,34,58,${a})`);
    grad.addColorStop(1, 'rgba(30,34,58,0)');
    g.fillStyle = grad;
    g.fillRect(x - rx, -rx, rx * 2, rx * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Maps whose far skyline fills the sky the camera sees: [azimuth, elevation, distance, size]. Hung between the near
 * scenery (which hides it) and that backdrop (which reads as night sky). Ha Long's azimuth matches the water streak.
 */
const MOON_SPOT: Record<string, readonly [number, number, number, number]> = {
  cau_vang: [12, 4, 65, 0.85],
  ha_long: [10, 4, 120, 0.85],
};

export function createMoon(scene: THREE.Scene, low: boolean) {
  const radius = DIST * Math.tan(5.5 * DEG);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(radius, low ? 32 : 64),
    new THREE.MeshBasicMaterial({ map: discTexture(low ? 256 : 512), fog: false, toneMapped: false, transparent: true, depthWrite: false })
  );
  const haloTex = haloTexture();
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 5.2, radius * 5.2),
    new THREE.MeshBasicMaterial({ map: haloTex, fog: false, toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  halo.renderOrder = -9;
  disc.renderOrder = -8;
  halo.frustumCulled = disc.frustumCulled = false;
  scene.add(halo, disc);

  // Title only, never on low quality (one draw call).
  const cloud = low
    ? null
    : new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 4.4, radius * 1.1),
        new THREE.MeshBasicMaterial({ map: cloudTexture(), fog: false, toneMapped: false, transparent: true, depthWrite: false })
      );
  if (cloud) {
    cloud.renderOrder = -7;
    cloud.frustumCulled = false;
    cloud.visible = false;
    scene.add(cloud);
  }
  let drift = 0.3;
  let hero = 0; // 1 on the title screen, fading out as we leave it
  let heroPoint = new THREE.Vector3();

  const dir = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  let wasNight = false;
  let rise = 1;

  /** `behind`: title-screen override that hangs the moon right behind that point (the roof wolf). */
  const update = (camera: THREE.Camera, light: LightState, dt: number, biome: string, reducedMotion: boolean, behind: THREE.Vector3 | null = null) => {
    const isNight = light.name === 'night';
    if (isNight && !wasNight && !reducedMotion) rise = 0;
    if (light.name !== 'blind') wasNight = isNight;
    rise = Math.min(1, rise + dt / 2.4);
    const e = rise * rise * (3 - 2 * rise);
    const cave = biome === 'son_doong';
    const spot = MOON_SPOT[biome];
    const [az, el, dist, base] = spot ?? [MOON_AZIMUTH / DEG, 6, DIST, cave ? 1.27 : 1];
    moonDirection(cave ? 0 : az * DEG, cave ? 34 * DEG : (el - 5 + 5 * e) * DEG, dir);
    // Leaving the title the moon glides back to its sky over the same 900ms as the camera flight.
    if (behind) [hero, heroPoint] = [1, behind];
    else hero = reducedMotion ? 0 : Math.max(0, hero - dt / 0.9);
    const k = hero * hero * (3 - 2 * hero);
    if (hero > 0) {
      dir.lerp(ndc.subVectors(heroPoint, camera.position).normalize(), k).normalize();
      if ((camera as THREE.PerspectiveCamera).aspect < 0.75) dir.y -= 0.016 * k; // phones: clear of the logo above
    }
    const visible = light.moon > 0.01;
    disc.visible = halo.visible = visible;
    if (cloud && (!visible || !behind)) cloud.visible = false;
    if (!visible) return;
    let size = base;
    if (spot && hero === 0) {
      // Keep the whole disc on screen, whatever the viewport: move it in, then (steep cameras) shrink it.
      const cam = camera as THREE.PerspectiveCamera;
      const ry = (radius * base) / DIST / Math.tan((cam.fov * DEG) / 2);
      const edge = 0.94 - ry / cam.aspect;
      const project = () => ndc.copy(camera.position).addScaledVector(dir, 100).project(camera);
      const p = project();
      const x = Math.max(-edge, Math.min(edge, p.x));
      const y = Math.min(p.y, 0.95 - ry);
      if (x !== p.x || y !== p.y) {
        dir.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
        dir.y = Math.max(dir.y, Math.sin(2 * DEG)); // never below the horizon
        dir.normalize();
        size *= Math.max(0.55, Math.min(1, (0.95 - project().y) / ry));
      }
    }
    disc.position.copy(camera.position).addScaledVector(dir, dist);
    halo.position.copy(disc.position);
    disc.quaternion.copy(camera.quaternion);
    halo.quaternion.copy(camera.quaternion);
    if (hero > 0) {
      // Title hero shot: shrink just enough that the whole disc stays on screen (phones are narrow/short).
      const cam = camera as THREE.PerspectiveCamera;
      const p = ndc.copy(heroPoint).project(cam);
      const ry = radius / DIST / Math.tan((cam.fov * DEG) / 2);
      // phones: the logo hangs just above, so the disc stays smaller there
      const fit = Math.max(0.8, Math.min(cam.aspect < 0.75 ? 0.84 : 1.35, (0.97 - p.y) / ry, ((0.98 - Math.abs(p.x)) * cam.aspect) / ry));
      size += (fit - size) * k;
    }
    disc.scale.setScalar((size * dist) / DIST); // same size on screen whatever the distance
    halo.scale.copy(disc.scale);
    if (cloud) {
      cloud.visible = Boolean(behind) && !reducedMotion;
      drift = (drift + dt / 28) % 1; // one pass every 28s
      cloud.position.copy(disc.position).add(ndc.set((drift - 0.5) * radius * 6, radius, 0).applyQuaternion(camera.quaternion));
      cloud.quaternion.copy(camera.quaternion);
      (cloud.material as THREE.MeshBasicMaterial).opacity = 0.25 * Math.sin(Math.PI * drift);
    }
    const dm = disc.material as THREE.MeshBasicMaterial;
    const hm = halo.material as THREE.MeshBasicMaterial;
    dm.color.copy(light.moonDisc);
    dm.opacity = light.moon;
    hm.color.copy(light.moonHalo);
    hm.opacity = (low ? 0.2 : 0.34) * light.moon;
  };

  const dispose = () => {
    for (const m of cloud ? [disc, halo, cloud] : [disc, halo]) {
      m.geometry.dispose();
      (m.material as THREE.MeshBasicMaterial).map?.dispose();
      (m.material as THREE.Material).dispose();
      scene.remove(m);
    }
  };
  return { update, dispose, disc };
}
