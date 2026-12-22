/** The giant blood moon: a camera-anchored disc + halo, identical for every viewer (art bible 1.2). */
import * as THREE from 'three';
import type { LightState } from './lightState';

const DIST = 300;
const DEG = Math.PI / 180;
export const MOON_AZIMUTH = 10 * DEG;
export const MOON_ELEVATION = 6 * DEG;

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
    g.filter = 'blur(14px)'; // soft-edged "seas", not stickers
    for (const [x, y, rx, ry, a] of seas) {
      g.fillStyle = `rgba(92,52,36,${a})`;
      g.beginPath();
      g.ellipse(x, y, rx, ry, (x + y) % 3, 0, Math.PI * 2);
      g.fill();
    }
    g.filter = 'none';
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
    moonDirection(cave ? 0 : MOON_AZIMUTH, cave ? 34 * DEG : (1 + 5 * e) * DEG, dir);
    if (behind) dir.subVectors(behind, camera.position).normalize();
    const visible = light.moon > 0.01;
    disc.visible = halo.visible = visible;
    if (!visible) return;
    disc.position.copy(camera.position).addScaledVector(dir, DIST);
    halo.position.copy(disc.position);
    disc.quaternion.copy(camera.quaternion);
    halo.quaternion.copy(camera.quaternion);
    let size = cave ? 1.27 : 1;
    if (behind) {
      // Title hero shot: shrink just enough that the whole disc stays on screen (phones are narrow/short).
      const cam = camera as THREE.PerspectiveCamera;
      const p = ndc.copy(behind).project(cam);
      const ry = radius / DIST / Math.tan((cam.fov * DEG) / 2);
      size = Math.max(0.65, Math.min(1.1, (0.95 - p.y) / ry, ((0.96 - Math.abs(p.x)) * cam.aspect) / ry));
    }
    disc.scale.setScalar(size);
    halo.scale.copy(disc.scale);
    const dm = disc.material as THREE.MeshBasicMaterial;
    const hm = halo.material as THREE.MeshBasicMaterial;
    dm.color.copy(light.moonDisc);
    dm.opacity = light.moon;
    hm.color.copy(light.moonHalo);
    hm.opacity = (low ? 0.2 : 0.34) * light.moon;
  };

  const dispose = () => {
    for (const m of [disc, halo]) {
      m.geometry.dispose();
      (m.material as THREE.MeshBasicMaterial).map?.dispose();
      (m.material as THREE.Material).dispose();
      scene.remove(m);
    }
  };
  return { update, dispose, disc };
}
