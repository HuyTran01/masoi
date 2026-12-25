import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AGROU_HATS, AgrouHatId, AgrouMapBiome } from '../game/agrouMechanics';
import { Language } from '../types/game';
import { PlayerPortrait } from './PlayerPortrait';
import { applyAdventurerBodyPose, buildAgrouAdventurerPool } from './village3d/buildAgrouAdventurer';

const BIOME_PREVIEW_THEMES: Record<
  AgrouMapBiome,
  {
    bgCss: string;
    hemiSky: number;
    hemiGround: number;
    keyColor: number;
    rimColor: number;
    pedestalColor: number;
  }
> = {
  forest: {
    bgCss: 'radial-gradient(circle at 50% 35%, #24402a 0%, #162419 60%, #0e140f 100%)',
    hemiSky: 0xffe6bd,
    hemiGround: 0x243b22,
    keyColor: 0xfff1d6,
    rimColor: 0xff8c3a,
    pedestalColor: 0x4d331f,
  },
  frostpeak: {
    bgCss: 'radial-gradient(circle at 50% 32%, #2b5984 0%, #162c47 60%, #0b1626 100%)',
    hemiSky: 0xdff2ff,
    hemiGround: 0x5d748f,
    keyColor: 0xe8f6ff,
    rimColor: 0x38bdf8,
    pedestalColor: 0x9bb7cf,
  },
  autumn: {
    bgCss: 'radial-gradient(circle at 50% 35%, #3c7a42 0%, #204526 60%, #112416 100%)',
    hemiSky: 0xd8f3ff,
    hemiGround: 0x4e7535,
    keyColor: 0xfff3c4,
    rimColor: 0xfacc15,
    pedestalColor: 0x638f3d,
  },
  cau_vang: {
    bgCss: 'radial-gradient(circle at 50% 35%, #4a82a6 0%, #264a5e 60%, #13242e 100%)',
    hemiSky: 0xe2f2ff,
    hemiGround: 0x446338,
    keyColor: 0xfff1c9,
    rimColor: 0xf5b82e,
    pedestalColor: 0x8f8a80,
  },
  ha_long: {
    bgCss: 'radial-gradient(circle at 50% 35%, #1d7a72 0%, #124a4a 60%, #0a2429 100%)',
    hemiSky: 0xdcf4f5,
    hemiGround: 0x24635c,
    keyColor: 0xffecc0,
    rimColor: 0x5eead4,
    pedestalColor: 0xb39f7e,
  },
  son_doong: {
    bgCss: 'radial-gradient(circle at 50% 25%, #395948 0%, #242d28 60%, #121412 100%)',
    hemiSky: 0xa6ccb8,
    hemiGround: 0x4b4032,
    keyColor: 0xfff3c4,
    rimColor: 0x6ee7b7,
    pedestalColor: 0x6e5f4e,
  },
  san_dinh: {
    bgCss: 'radial-gradient(circle at 50% 32%, #2c3a66 0%, #182450 60%, #0c1430 100%)',
    hemiSky: 0xffd7a3,
    hemiGround: 0x5a3a38,
    keyColor: 0xffcc7a,
    rimColor: 0xa9bfe8,
    pedestalColor: 0xb5654a,
  },
  hoi_an: {
    bgCss: 'radial-gradient(circle at 50% 32%, #7d4a30 0%, #3d2420 60%, #1a1118 100%)',
    hemiSky: 0xffd7a3,
    hemiGround: 0x5d442b,
    keyColor: 0xffcc7a,
    rimColor: 0xf97316,
    pedestalColor: 0x99856c,
  },
};

interface AvatarPreview3DProps {
  hat: AgrouHatId;
  cloakColor: number;
  mapBiome?: AgrouMapBiome;
  lang?: Language;
  /** 0-based seat whose build, hair and face are shown. */
  seat?: number;
}

const Fallback2DAvatarPreview: React.FC<{
  hat: AgrouHatId;
  cloakColor: number;
  mapBiome: AgrouMapBiome;
  lang: Language;
  seat: number;
}> = ({ hat, cloakColor, mapBiome, lang, seat }) => {
  const hatMeta = AGROU_HATS.find((h) => h.id === hat);
  const theme = BIOME_PREVIEW_THEMES[mapBiome] || BIOME_PREVIEW_THEMES.forest;

  return (
    <div
      data-testid="avatar-preview-2d-fallback"
      data-biome={mapBiome}
      className="w-full h-full flex flex-col items-center justify-center relative select-none rounded-xl overflow-hidden"
      style={{ background: theme.bgCss }}
    >
      <PlayerPortrait seat={seat} avatar={{ hat, cloakColor }} size={160} title={lang === 'vi' ? 'Xem trước nhân vật' : 'Adventurer Preview'} />
      {hatMeta && (
        <span className="mt-1 px-2.5 py-0.5 rounded-full bg-indigo-950/85 border border-hoe/70 text-xs font-bold text-ivory">
          {hatMeta.icon} {hatMeta.label[lang] || hatMeta.label.vi}
        </span>
      )}
    </div>
  );
};

export const AvatarPreview3D: React.FC<AvatarPreview3DProps> = ({
  hat,
  cloakColor,
  mapBiome = 'forest',
  lang = 'vi',
  seat = 0,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hatRef = useRef(hat);
  const cloakRef = useRef(cloakColor);
  const biomeRef = useRef<AgrouMapBiome>(mapBiome);
  const rebuildRef = useRef<(() => void) | null>(null);
  const rotRef = useRef({ yaw: 0, pitch: 0, dragging: false, interacted: false, lastX: 0, lastY: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [useFallback2D, setUseFallback2D] = useState(false);
  // A new hat spins the puppet one full turn.
  const spinRef = useRef(-Infinity);
  const shownHatRef = useRef(hat);
  useEffect(() => {
    if (shownHatRef.current === hat) return;
    shownHatRef.current = hat;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) spinRef.current = performance.now();
  }, [hat]);

  hatRef.current = hat;
  cloakRef.current = cloakColor;
  biomeRef.current = mapBiome;

  useEffect(() => {
    rebuildRef.current?.();
  }, [hat, cloakColor, mapBiome]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || useFallback2D) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      // preserveDrawingBuffer: a closing Sheet copies the last frame into the copy it slides out.
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      setUseFallback2D(true);
      return;
    }

    const w = container.clientWidth || 220;
    const h = container.clientHeight || 240;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setUseFallback2D(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 40);
    camera.position.set(0, 1.65, 4.4); // as close as the tallest hat allows
    camera.lookAt(0, 1.12, 0);

    const initTheme = BIOME_PREVIEW_THEMES[biomeRef.current] || BIOME_PREVIEW_THEMES.forest;
    const hemiLight = new THREE.HemisphereLight(initTheme.hemiSky, initTheme.hemiGround, 1.35);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(initTheme.keyColor, 1.75);
    keyLight.position.set(2.5, 4, 3);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(initTheme.rimColor, 1.5, 8);
    rimLight.position.set(-2, 1.6, -1.5);
    scene.add(rimLight);

    const pedestalMat = new THREE.MeshStandardMaterial({
      color: initTheme.pedestalColor,
      roughness: 0.9,
      flatShading: true,
    });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.18, 12), pedestalMat);
    pedestal.position.y = -0.09;
    scene.add(pedestal);

    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    // The very same puppet the village builds, standing on the pedestal.
    const pool = buildAgrouAdventurerPool(heroGroup, [], 1, false, 'high', seat);
    const puppet = pool.seats[0];
    puppet.group.visible = true;
    puppet.haloRing.visible = false;
    applyAdventurerBodyPose(puppet, { standFactor: 1, walkPhase: 0, moveSpeedRatio: 0, crouchBlend: 0, jumpHeight: 0 });
    puppet.leftArm.rotation.set(-0.12, 0, -0.1);
    puppet.rightArm.rotation.set(-0.12, 0, 0.1);

    const applyCosmetics = () => {
      const theme = BIOME_PREVIEW_THEMES[biomeRef.current] || BIOME_PREVIEW_THEMES.forest;
      hemiLight.color.setHex(theme.hemiSky);
      hemiLight.groundColor.setHex(theme.hemiGround);
      keyLight.color.setHex(theme.keyColor);
      rimLight.color.setHex(theme.rimColor);
      pedestalMat.color.setHex(theme.pedestalColor);
      // geometry is cached per outfit inside the pool, so switching hats allocates nothing twice
      puppet.applyLook({ hat: hatRef.current, cloakColor: cloakRef.current });
    };
    rebuildRef.current = applyCosmetics;
    applyCosmetics();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!renderer) return;
            const nw = container.clientWidth;
            const nh = container.clientHeight;
            if (nw > 0 && nh > 0) {
              camera.aspect = nw / nh;
              camera.updateProjectionMatrix();
              renderer.setSize(nw, nh);
            }
          })
        : null;
    resizeObserver?.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const rot = rotRef.current;
      if (rot.interacted) {
        heroGroup.rotation.y = rot.yaw;
        heroGroup.rotation.x = rot.pitch;
        heroGroup.position.y = rot.dragging ? 0 : Math.sin(t * 2.2) * 0.025;
      } else {
        const swayY = Math.sin(t * 0.75) * 0.65;
        heroGroup.rotation.y = swayY;
        heroGroup.rotation.x = 0;
        heroGroup.position.y = Math.sin(t * 2.2) * 0.03;
        rot.yaw = swayY;
      }
      const p = Math.min(1, (performance.now() - spinRef.current) / 600);
      if (p < 1) heroGroup.rotation.y += (p * p * (3 - 2 * p)) * Math.PI * 2;
      renderer?.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      rebuildRef.current = null;
      pool.dispose();
      pedestal.geometry.dispose();
      pedestalMat.dispose();
      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.dispose();
        const gl = renderer.getContext?.();
        gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.();
      }
      container.innerHTML = '';
    };
  }, [useFallback2D, seat]);

  if (useFallback2D) {
    return (
      <Fallback2DAvatarPreview hat={hat} cloakColor={cloakColor} mapBiome={mapBiome} lang={lang} seat={seat} />
    );
  }

  const activeTheme = BIOME_PREVIEW_THEMES[mapBiome] || BIOME_PREVIEW_THEMES.forest;

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rotRef.current.dragging) return;
    rotRef.current.dragging = false;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="avatar-preview-3d-canvas"
      data-biome={mapBiome}
      style={{ background: activeTheme.bgCss }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        rotRef.current.dragging = true;
        rotRef.current.interacted = true;
        rotRef.current.lastX = e.clientX;
        rotRef.current.lastY = e.clientY;
        setIsDragging(true);
      }}
      onPointerMove={(e) => {
        if (!rotRef.current.dragging) return;
        const dx = e.clientX - rotRef.current.lastX;
        const dy = e.clientY - rotRef.current.lastY;
        rotRef.current.yaw += dx * 0.014;
        rotRef.current.pitch = Math.max(-0.35, Math.min(0.35, rotRef.current.pitch + dy * 0.008));
        rotRef.current.lastX = e.clientX;
        rotRef.current.lastY = e.clientY;
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={`w-full h-full rounded-xl overflow-hidden touch-none select-none ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    />
  );
};
