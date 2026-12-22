import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AGROU_BIOMES, type AgrouMapBiome } from '../../../game/agrouMechanics';
import type { WerewolfVillage3DProps } from './types';
import type { Frame } from './types';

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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const isLowQuality =
    graphicsQuality === 'low' ||
    (graphicsQuality === 'auto' && (window.innerWidth < 768 || (navigator.hardwareConcurrency || 8) <= 4));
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

  // Subtle Studio Environment Reflection Map (kept low so matte snow, canvas tents & stone never glare!)
  if (!isSoftwareGl) {
    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.16;
      pmremGenerator.dispose();
    } catch {
      // Skip reflection env map safely if unsupported
    }
  }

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
    dirLight.shadow.camera.far = 68;
    dirLight.shadow.camera.left = -24;
    dirLight.shadow.camera.right = 24;
    dirLight.shadow.camera.top = 24;
    dirLight.shadow.camera.bottom = -24;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.radius = 3;
  }
  scene.add(dirLight);

  // Warm golden rim backlight in daytime / cool lunar rim at night to separate silhouettes cleanly
  const rimLight = new THREE.DirectionalLight(0xffe0a8, 0.62);
  rimLight.position.set(-15, 13, -18);
  scene.add(rimLight);

  return { hemiLight, dirLight, rimLight };
}

const _scratchColor = new THREE.Color();

/** Biome- and phase-aware sky, fog and light interpolation. */
export function updateSkyAndLights(
  { dt, activeDeathCinematic, isNightBlindfolded, activeBiomeKey, isDay }: Pick<Frame, 'dt' | 'activeDeathCinematic' | 'isNightBlindfolded' | 'activeBiomeKey' | 'isDay'>,
  scene: THREE.Scene,
  { hemiLight, dirLight, rimLight }: ReturnType<typeof createSceneLights>,
  isSoftwareGl: boolean
) {
  const biome = AGROU_BIOMES[activeBiomeKey];
  const targetBgHex = activeDeathCinematic
    ? 0x050308
    : isDay
    ? biome.daySky
    : isNightBlindfolded
    ? 0x010103
    : biome.nightSky;
  const bgLerp = isSoftwareGl ? 0.85 : 1 - Math.exp(-6.0 * dt);
  _scratchColor.setHex(targetBgHex);
  (scene.background as THREE.Color).lerp(_scratchColor, bgLerp);

  if (scene.fog instanceof THREE.FogExp2) {
    const targetFogDensity = isNightBlindfolded
      ? 0.115
      : activeDeathCinematic
      ? 0.085
      : isDay
      ? activeBiomeKey === 'forest'
        ? 0.0042
        : activeBiomeKey === 'frostpeak'
        ? 0.0034
        : activeBiomeKey === 'son_doong'
        ? 0.0048
        : activeBiomeKey === 'hoi_an'
        ? 0.0032
        : activeBiomeKey === 'cau_vang'
        ? 0.0026
        : activeBiomeKey === 'ha_long'
        ? 0.0028
        : 0.0034
      : activeBiomeKey === 'forest'
      ? 0.012
      : activeBiomeKey === 'son_doong'
      ? 0.011
      : activeBiomeKey === 'hoi_an'
      ? 0.0085
      : 0.0095;
    scene.fog.color.copy(scene.background as THREE.Color);
    scene.fog.density = isSoftwareGl
      ? targetFogDensity
      : THREE.MathUtils.damp(scene.fog.density, targetFogDensity, 6, dt);
  }

  hemiLight.color.setHex(isDay ? biome.dayHemiSky : biome.nightHemiSky);
  hemiLight.groundColor.setHex(isDay ? biome.dayHemiGround : biome.nightHemiGround);
  const targetHemi = isDay
    ? activeBiomeKey === 'frostpeak'
      ? 0.86
      : activeBiomeKey === 'son_doong'
      ? 0.85
      : activeBiomeKey === 'forest'
      ? 0.94
      : activeBiomeKey === 'hoi_an'
      ? 0.96
      : 1.05
    : isNightBlindfolded
    ? 0.015
    : activeDeathCinematic
    ? 0.14
    : activeBiomeKey === 'hoi_an'
    ? 0.5
    : 0.44;
  const targetDir = isDay
    ? activeBiomeKey === 'frostpeak'
      ? 1.48
      : activeBiomeKey === 'son_doong'
      ? 1.35
      : activeBiomeKey === 'hoi_an'
      ? 1.58
      : activeBiomeKey === 'forest'
      ? 1.56
      : 1.75
    : isNightBlindfolded
    ? 0.0
    : activeDeathCinematic
    ? 0.18
    : 0.58;
  // Slightly brighter, warmer daylight to separate day from night.
  const hemiGoal = isDay ? targetHemi * 1.06 : targetHemi;
  hemiLight.intensity = isSoftwareGl
    ? hemiGoal
    : THREE.MathUtils.damp(hemiLight.intensity, hemiGoal, 5.5, dt);
  dirLight.intensity = isSoftwareGl
    ? targetDir
    : THREE.MathUtils.damp(dirLight.intensity, targetDir, 5.5, dt);
  dirLight.color.setHex(isDay ? biome.daySunColor : biome.nightMoonLight);
  rimLight.color.setHex(isDay ? 0xffe0a8 : 0x7ea6cf);
  rimLight.intensity = isDay ? 0.62 : isNightBlindfolded ? 0.0 : activeDeathCinematic ? 0.22 : 0.36;
}
