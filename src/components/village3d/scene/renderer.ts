import * as THREE from 'three';
import type { LightState } from '../lightState';
import { AGROU_BIOMES, type AgrouMapBiome } from '../../../game/agrouMechanics';
import type { WerewolfVillage3DProps } from './types';

/** 'auto' graphics. A phone held sideways is wider than 768 px and often has 8 cores, yet is still a phone. */
export function autoLowQuality(width: number, height: number, touch: boolean, cores: number | undefined) {
  return width < 768 || (touch && height <= 500) || (cores || 8) <= 4;
}

/** Renderer, scene and camera. Returns null when WebGL is unavailable (the caller shows the 2D fallback). */
export function createSceneRenderer(
  container: HTMLDivElement,
  graphicsQuality: NonNullable<WerewolfVillage3DProps['graphicsQuality']>,
  initialBiome: AgrouMapBiome,
  onContextLost: () => void
) {
  // 1. Detect software WebGL (SwiftShader / llvmpipe)
  const isSoftwareGl = (() => {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  })();

  // 2. Initialize Renderer, Scene, Camera (Graceful WebGL -> 2D Campfire fallback for BUG-04/BUG-06)
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: isSoftwareGl ? 'default' : 'high-performance',
    });
  } catch {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false });
    } catch (err) {
      console.warn('WebGLRenderer unavailable, switching to 2D Campfire mode:', err);
      onContextLost();
      return null;
    }
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const isLowQuality =
    graphicsQuality === 'low' ||
    (graphicsQuality === 'auto' &&
      autoLowQuality(window.innerWidth, window.innerHeight, window.matchMedia('(pointer: coarse)').matches, navigator.hardwareConcurrency));
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isLowQuality ? 1.25 : 2));
  renderer.shadowMap.enabled = !isSoftwareGl && !isLowQuality;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;
  renderer.setSize(width, height);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const onWebglContextLost = (e: Event) => {
    e.preventDefault();
    console.warn('WebGL context lost — activating 2D Campfire fallback');
    onContextLost();
  };
  renderer.domElement.addEventListener('webglcontextlost', onWebglContextLost, false);

  const scene = new THREE.Scene();
  const initialSky = AGROU_BIOMES[initialBiome].daySky;
  scene.background = new THREE.Color(initialSky);
  scene.fog = new THREE.FogExp2(initialSky, initialBiome === 'forest' ? 0.0042 : 0.003);

  const camera = new THREE.PerspectiveCamera(46, width / height, 0.12, 520);
  camera.position.set(0, 6.4, 15.2);
  camera.lookAt(0, 1.25, -1.2);
  scene.add(camera);

  const dispose = () => {
    renderer.domElement.removeEventListener('webglcontextlost', onWebglContextLost);
  };

  return { renderer, scene, camera, isSoftwareGl, isLowQuality, dispose };
}

export function createSceneLights(scene: THREE.Scene, initialBiome: AgrouMapBiome, isSoftwareGl: boolean) {
  const hemiLight = new THREE.HemisphereLight(
    AGROU_BIOMES[initialBiome].dayHemiSky,
    AGROU_BIOMES[initialBiome].dayHemiGround,
    1.28
  );
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(AGROU_BIOMES[initialBiome].daySunColor, 2.05);
  dirLight.position.set(18, 22, 12);
  if (!isSoftwareGl) {
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 80;
    dirLight.shadow.camera.left = -24;
    dirLight.shadow.camera.right = 24;
    dirLight.shadow.camera.top = 24;
    dirLight.shadow.camera.bottom = -24;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.radius = 3;
    dirLight.shadow.normalBias = 0.03;
  }
  scene.add(dirLight);

  // Warm golden rim backlight in daytime / cool lunar rim at night to separate silhouettes cleanly
  const rimLight = new THREE.DirectionalLight(0xffe0a8, 0.62);
  rimLight.position.set(-15, 13, -18);
  scene.add(rimLight);

  // One always-present effect light (death spotlight): toggling light count would recompile shaders mid-game.
  const fxLight = new THREE.PointLight(0xe8ddc8, 0, 14, 1.4);
  scene.add(fxLight);

  return { hemiLight, dirLight, rimLight, fxLight };
}

/** Applies the already-blended public light state to sky color, fog, lights and exposure. */
export function updateSkyAndLights(
  light: LightState,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  { hemiLight, dirLight, rimLight, fxLight }: ReturnType<typeof createSceneLights>,
  { low, radius, victimPos }: { low: boolean; radius: number; victimPos: THREE.Vector3 | null }
) {
  (scene.background as THREE.Color).copy(light.skyHorizon);
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.copy(light.skyHorizon);
    scene.fog.density = light.fog;
  }
  // Narrow screens show mostly ground and dusk sky: lift exposure so the median brightness holds.
  const canvas = renderer.domElement;
  const portrait = canvas.clientWidth < canvas.clientHeight * 0.75;
  renderer.toneMappingExposure = light.exposure * (portrait ? (light.isDay ? 1.05 : light.name === 'voting' ? 1.1 : 1.48) : 1);
  scene.environmentIntensity = light.env;

  hemiLight.color.copy(light.hemiSky);
  hemiLight.groundColor.copy(light.hemiGround);
  hemiLight.intensity = light.hemi * (low ? 1.15 : 1);
  dirLight.color.copy(light.sunColor);
  dirLight.intensity = light.sun;
  dirLight.position.set(light.sunX, light.sunY, light.sunZ);
  rimLight.color.copy(light.rimColor);
  rimLight.intensity = low ? 0 : light.rim;
  rimLight.position.set(light.rimX, light.rimY, light.rimZ);

  const half = radius + 5;
  const cam = dirLight.shadow.camera;
  if (cam.right !== half) {
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.updateProjectionMatrix();
  }

  if (victimPos) fxLight.position.set(victimPos.x, victimPos.y + 3.2, victimPos.z + 1.2);
  fxLight.intensity = victimPos && light.name === 'death' ? 14 : 0;
}
