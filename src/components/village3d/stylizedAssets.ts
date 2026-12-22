import * as THREE from 'three';
import type { AgrouHatId } from '../../game/agrouMechanics';

// Deterministic hash for repeatable painterly procedural textures
function hash2d(x: number, y: number, seed = 1): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function hash2(x: number, y: number): number {
  return hash2d(x, y, 1);
}

/**
 * Seamless hand-painted earthy soil / meadow ground detail texture.
 * Multiplies cleanly with smooth per-vertex biome colors (dirt clearing -> mossy grass hills)
 * so both dirt and grass have rich organic mottling, pebbles, and tiny fallen leaves.
 */
export function createTerrainDetailTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Neutral bright warm base (multiplies cleanly with vertex colors without over-darkening)
    ctx.fillStyle = '#e8e2d6';
    ctx.fillRect(0, 0, size, size);

    // Broad organic painterly blotches (seamless via 3x3 wrap)
    const drawWrappedCircle = (cx: number, cy: number, r: number, color: string) => {
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const x = cx + ox * size;
          const y = cy + oy * size;
          if (x + r < 0 || x - r > size || y + r < 0 || y - r > size) continue;
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(232,226,214,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    for (let i = 0; i < 64; i++) {
      const x = hash2d(i, 1.3, 11) * size;
      const y = hash2d(i, 4.7, 11) * size;
      const r = 28 + hash2d(i, 8.2, 11) * 62;
      const darker = i % 2 === 0;
      drawWrappedCircle(
        x,
        y,
        r,
        darker ? 'rgba(130, 108, 84, 0.24)' : 'rgba(255, 248, 232, 0.22)'
      );
    }

    // Fine organic earth & leaf-litter grain
    for (let i = 0; i < 900; i++) {
      const x = hash2d(i, 2.1, 23) * size;
      const y = hash2d(i, 6.9, 23) * size;
      const w = 1.5 + hash2d(i, 3.4, 23) * 4.5;
      const h = 1.2 + hash2d(i, 9.1, 23) * 2.8;
      const ang = hash2d(i, 5.5, 23) * Math.PI * 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      const tone = hash2d(i, 7.7, 23);
      if (tone < 0.35) {
        ctx.fillStyle = 'rgba(92, 70, 48, 0.22)';
      } else if (tone < 0.65) {
        ctx.fillStyle = 'rgba(168, 134, 92, 0.20)';
      } else if (tone < 0.85) {
        ctx.fillStyle = 'rgba(246, 236, 212, 0.18)';
      } else {
        // Subtle tiny dried leaf / warm pebble accent
        ctx.fillStyle = 'rgba(186, 112, 54, 0.26)';
      }
      ctx.beginPath();
      ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

/**
 * Seamless grayscale bump map paired with terrain detail texture for gentle dappled soil/grass relief.
 */
export function createTerrainBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 420; i++) {
      const x = hash2d(i, 1.9, 41) * size;
      const y = hash2d(i, 5.2, 41) * size;
      const r = 3 + hash2d(i, 8.7, 41) * 14;
      const v = Math.floor(88 + hash2d(i, 3.1, 41) * 90);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.45)`);
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

/**
 * Seamless painterly tree bark & carved wood grain texture.
 */
export function createWoodGrainTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d8cfc4';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 54; i++) {
      const x = (i / 54) * size + (hash2d(i, 2.3, 7) - 0.5) * 4;
      const w = 1.5 + hash2d(i, 6.1, 7) * 5;
      const dark = hash2d(i, 9.4, 7) > 0.4;
      ctx.fillStyle = dark ? 'rgba(65, 42, 26, 0.28)' : 'rgba(248, 236, 218, 0.16)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(
        x + (hash2d(i, 1.1, 7) - 0.5) * 10,
        size * 0.35,
        x + (hash2d(i, 4.4, 7) - 0.5) * 10,
        size * 0.7,
        x,
        size
      );
      ctx.lineTo(x + w, size);
      ctx.lineTo(x + w, 0);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Seamless painterly stone texture for boulders, river rocks, and sculpted tombstones.
 */
export function createStoneTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#dcdcd8';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 160; i++) {
      const x = hash2d(i, 3.1, 19) * size;
      const y = hash2d(i, 7.2, 19) * size;
      const r = 6 + hash2d(i, 4.5, 19) * 26;
      const dark = i % 2 === 0;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, dark ? 'rgba(92, 98, 102, 0.22)' : 'rgba(255, 255, 250, 0.20)');
      g.addColorStop(1, 'rgba(220,220,216,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine weathered cracks
    ctx.strokeStyle = 'rgba(65, 70, 76, 0.28)';
    ctx.lineWidth = 1.2;
    for (let c = 0; c < 12; c++) {
      let cx = hash2d(c, 1.5, 29) * size;
      let cy = hash2d(c, 8.4, 29) * size;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 4; s++) {
        cx += (hash2d(c * 5 + s, 2.2, 29) - 0.5) * 26;
        cy += (hash2d(c * 5 + s, 6.7, 29) - 0.5) * 26;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Stylized flowing river water texture with luminous sky-blue base, soft caustics, and crisp white current streaks.
 */
export function createWaterRippleTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0.0, '#d2ecfa');
    bg.addColorStop(0.14, '#7ac2ea');
    bg.addColorStop(0.5, '#5daee2');
    bg.addColorStop(0.86, '#7ac2ea');
    bg.addColorStop(1.0, '#d2ecfa');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Subtle deeper aquatic bands
    for (let i = 0; i < 36; i++) {
      const y = 36 + hash2d(i, 3.7, 51) * (size - 72);
      const x = hash2d(i, 1.2, 51) * size;
      const len = 48 + hash2d(i, 7.1, 51) * 110;
      const h = 4 + hash2d(i, 9.5, 51) * 10;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(235, 248, 255, 0.42)' : 'rgba(56, 130, 184, 0.22)';
      ctx.beginPath();
      ctx.ellipse(x, y, len * 0.5, h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (x + len * 0.5 > size) {
        ctx.beginPath();
        ctx.ellipse(x - size, y, len * 0.5, h * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp horizontal glistening stream shimmer streaks
    ctx.lineCap = 'round';
    for (let i = 0; i < 42; i++) {
      const x = hash2d(i, 4.4, 67) * size;
      const y = 44 + hash2d(i, 8.9, 67) * (size - 88);
      const len = 26 + hash2d(i, 2.6, 67) * 74;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.lineWidth = 1.6 + hash2d(i, 5.1, 67) * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
      if (x + len > size) {
        ctx.beginPath();
        ctx.moveTo(x - size, y);
        ctx.lineTo(x + len - size, y);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(9, 1);
  return tex;
}

/**
 * Fluffy painterly campfire smoke puff texture (replaces blocky solid cubes).
 */
export function createSoftSmokeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const puffs = [
      { x: 128, y: 128, r: 92, a: 0.44 },
      { x: 96, y: 118, r: 64, a: 0.34 },
      { x: 156, y: 122, r: 60, a: 0.32 },
      { x: 124, y: 96, r: 58, a: 0.3 },
      { x: 132, y: 152, r: 54, a: 0.25 },
    ];
    for (const p of puffs) {
      const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.r);
      g.addColorStop(0.0, `rgba(255, 245, 232, ${p.a})`);
      g.addColorStop(0.55, `rgba(218, 206, 196, ${p.a * 0.55})`);
      g.addColorStop(1.0, 'rgba(180, 170, 165, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft glowing stylized campfire flame sprite texture (white-gold core -> vibrant amber -> soft orange halo).
 */
export function createStylizedFlameTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Outer soft orange glow
    const halo = ctx.createRadialGradient(128, 162, 12, 128, 148, 118);
    halo.addColorStop(0.0, 'rgba(255, 210, 96, 0.85)');
    halo.addColorStop(0.45, 'rgba(255, 118, 24, 0.45)');
    halo.addColorStop(1.0, 'rgba(255, 70, 10, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);

    // Organic flame teardrop silhouette
    const drawFlameLayer = (
      scaleX: number,
      scaleY: number,
      yBase: number,
      topCol: string,
      botCol: string
    ) => {
      ctx.save();
      ctx.translate(128, yBase);
      ctx.scale(scaleX, scaleY);
      const grad = ctx.createLinearGradient(0, -180, 0, 20);
      grad.addColorStop(0.0, topCol);
      grad.addColorStop(0.65, botCol);
      grad.addColorStop(1.0, 'rgba(255, 255, 235, 0.96)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -185);
      ctx.bezierCurveTo(36, -120, 72, -55, 58, 0);
      ctx.bezierCurveTo(44, 34, -44, 34, -58, 0);
      ctx.bezierCurveTo(-72, -55, -36, -120, 0, -185);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    drawFlameLayer(1.0, 1.0, 215, 'rgba(255, 92, 16, 0.0)', 'rgba(255, 134, 24, 0.95)');
    drawFlameLayer(0.68, 0.78, 215, 'rgba(255, 186, 40, 0.2)', 'rgba(255, 224, 92, 0.98)');
    drawFlameLayer(0.38, 0.48, 215, 'rgba(255, 248, 195, 0.5)', 'rgba(255, 255, 242, 1.0)');
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Luminous golden-amber ground ring texture (under living seated villagers like the reference image!).
 */
export function createGoldenGroundRingTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    // Soft warm golden ring glow (clean hollow center so it never washes out soil/boots)
    const glow = ctx.createRadialGradient(cx, cy, 70, cx, cy, 120);
    glow.addColorStop(0.0, 'rgba(255, 196, 62, 0.0)');
    glow.addColorStop(0.32, 'rgba(255, 186, 48, 0.14)');
    glow.addColorStop(0.55, 'rgba(255, 224, 120, 0.65)');
    glow.addColorStop(0.74, 'rgba(255, 168, 32, 0.24)');
    glow.addColorStop(1.0, 'rgba(255, 130, 14, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    // Crisp luminous golden ring contour
    ctx.strokeStyle = 'rgba(255, 238, 162, 0.92)';
    ctx.lineWidth = 6.2;
    ctx.shadowColor = '#f5a623';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 94, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-resolution luminous cyan arcane rune circle texture (for Tombstones & Floating Ghosts — signature detail from reference!).
 */
export function createArcaneRuneTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;

    // Subtle cyan floor aura (kept low-opacity in the center so rune lines stay razor-sharp!)
    const bgGlow = ctx.createRadialGradient(cx, cy, 85, cx, cy, 244);
    bgGlow.addColorStop(0.0, 'rgba(70, 210, 250, 0.04)');
    bgGlow.addColorStop(0.62, 'rgba(54, 198, 245, 0.12)');
    bgGlow.addColorStop(0.84, 'rgba(110, 232, 255, 0.24)');
    bgGlow.addColorStop(1.0, 'rgba(40, 190, 255, 0.0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(190, 246, 255, 0.94)';
    ctx.shadowColor = '#28d4f7';
    ctx.shadowBlur = 11;

    // Outer double ring
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 174, 0, Math.PI * 2);
    ctx.stroke();

    // Inner sacred hexagram / arcane star geometry
    ctx.lineWidth = 2.6;
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      for (let v = 0; v < 3; v++) {
        const ang = (v / 3) * Math.PI * 2 + (t === 0 ? -Math.PI / 2 : Math.PI / 2);
        const px = cx + Math.cos(ang) * 168;
        const py = cy + Math.sin(ang) * 168;
        if (v === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Small inner compass ring
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.stroke();

    // 24 Stylized glowing arcane runes around the outer band (drawn as clean geometric glyphs)
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const runeCount = 24;
    for (let i = 0; i < runeCount; i++) {
      const ang = (i / runeCount) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx + Math.cos(ang) * 199, cy + Math.sin(ang) * 199);
      ctx.rotate(ang + Math.PI / 2);
      const kind = i % 6;
      ctx.beginPath();
      if (kind === 0) {
        ctx.moveTo(0, -13);
        ctx.lineTo(0, 13);
        ctx.moveTo(-7, -6);
        ctx.lineTo(7, 2);
        ctx.moveTo(-6, 8);
        ctx.lineTo(6, 2);
      } else if (kind === 1) {
        ctx.moveTo(-7, -12);
        ctx.lineTo(7, -12);
        ctx.lineTo(-6, 12);
        ctx.lineTo(7, 12);
      } else if (kind === 2) {
        ctx.moveTo(0, -13);
        ctx.lineTo(8, 0);
        ctx.lineTo(0, 13);
        ctx.lineTo(-8, 0);
        ctx.closePath();
      } else if (kind === 3) {
        ctx.moveTo(-6, -12);
        ctx.lineTo(-6, 12);
        ctx.moveTo(-6, -6);
        ctx.lineTo(7, -10);
        ctx.moveTo(-6, 2);
        ctx.lineTo(7, 6);
      } else if (kind === 4) {
        ctx.moveTo(-7, 12);
        ctx.lineTo(0, -13);
        ctx.lineTo(7, 12);
        ctx.moveTo(-5, 3);
        ctx.lineTo(5, 3);
      } else {
        ctx.moveTo(-6, -11);
        ctx.lineTo(6, 11);
        ctx.moveTo(6, -11);
        ctx.lineTo(-6, 11);
        ctx.moveTo(0, -13);
        ctx.lineTo(0, 13);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Vertical fading cyan spectral mist ribbon texture (rises around tombstones and floating ghosts).
 */
export function createSpectralMistRibbonTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const vGrad = ctx.createLinearGradient(0, h, 0, 0);
    vGrad.addColorStop(0.0, 'rgba(130, 240, 255, 0.0)');
    vGrad.addColorStop(0.18, 'rgba(140, 244, 255, 0.72)');
    vGrad.addColorStop(0.55, 'rgba(110, 224, 255, 0.28)');
    vGrad.addColorStop(1.0, 'rgba(110, 224, 255, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);

    // Mask out vertical streaks
    ctx.globalCompositeOperation = 'destination-in';
    for (let s = 0; s < 5; s++) {
      const sx = (s + 0.5) * (w / 5);
      const sw = 12 + (s % 2) * 8;
      const sg = ctx.createLinearGradient(sx - sw, 0, sx + sw, 0);
      sg.addColorStop(0.0, 'rgba(0,0,0,0)');
      sg.addColorStop(0.5, 'rgba(0,0,0,1)');
      sg.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(sx - sw, 0, sw * 2, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Charming stylized storybook portrait plaque drawn onto the stone tombstone face (matches reference tombstone!).
 */
export function createTombstonePortraitTexture(
  skinHex: number,
  hairHex: number,
  cloakHex: number,
  hat: AgrouHatId
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const toCss = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;

    // Deep plum/slate portrait backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0, '#3a2d4c');
    bg.addColorStop(1, '#1e1829');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Subtle stone frame bevel
    ctx.strokeStyle = '#6c727a';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    // Shoulders / Cloak
    ctx.fillStyle = toCss(cloakHex);
    ctx.beginPath();
    ctx.ellipse(64, 118, 40, 28, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    // Hair back
    ctx.fillStyle = toCss(hairHex);
    ctx.beginPath();
    ctx.arc(64, 72, 26, 0, Math.PI * 2);
    ctx.fill();

    // Face
    ctx.fillStyle = toCss(skinHex);
    ctx.beginPath();
    ctx.arc(64, 74, 20, 0, Math.PI * 2);
    ctx.fill();

    // Eyes & gentle smile
    ctx.fillStyle = '#1b1d26';
    ctx.beginPath();
    ctx.arc(56, 73, 2.8, 0, Math.PI * 2);
    ctx.arc(72, 73, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6d4436';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(64, 80, 5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // Stylized hat silhouette matching player
    if (hat === 'witch' || hat === 'none') {
      ctx.fillStyle = '#522c7a';
      ctx.beginPath();
      ctx.ellipse(64, 58, 34, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(44, 57);
      ctx.lineTo(66, 20);
      ctx.lineTo(84, 57);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2b830';
      ctx.fillRect(46, 51, 36, 5);
    } else if (hat === 'crown') {
      ctx.fillStyle = '#f2b830';
      ctx.beginPath();
      ctx.moveTo(46, 56);
      ctx.lineTo(48, 36);
      ctx.lineTo(57, 46);
      ctx.lineTo(64, 32);
      ctx.lineTo(71, 46);
      ctx.lineTo(80, 36);
      ctx.lineTo(82, 56);
      ctx.closePath();
      ctx.fill();
    } else if (hat === 'knight') {
      ctx.fillStyle = '#8d99a6';
      ctx.beginPath();
      ctx.arc(64, 58, 22, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c83737';
      ctx.fillRect(60, 26, 8, 16);
    } else if (hat === 'straw') {
      ctx.fillStyle = '#e0b960';
      ctx.beginPath();
      ctx.ellipse(64, 58, 34, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(48, 42, 32, 16);
    } else {
      ctx.fillStyle = '#252930';
      ctx.beginPath();
      ctx.moveTo(36, 58);
      ctx.lineTo(64, 34);
      ctx.lineTo(92, 58);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Radiant Fresnel Rim-Lit Ethereal Ghost ShaderMaterial!
 * Produces the exact luminous glowing icy-cyan/white translucent spirit look from the reference image
 * identically on both real GPUs and SwiftShader software WebGL.
 */
export function createSpectralGhostShaderMaterial(options: {
  baseColor?: number;
  rimColor?: number;
  opacity?: number;
  rimPower?: number;
  depthWrite?: boolean;
  additive?: boolean;
}): THREE.ShaderMaterial {
  const {
    baseColor = 0x2f9fd4,
    rimColor = 0xbef5ff,
    opacity = 0.72,
    rimPower = 2.25,
    depthWrite = true,
    additive = false,
  } = options;

  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(baseColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
      uOpacity: { value: opacity },
      uRimPower: { value: rimPower },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPosition.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uRimPower;
      uniform float uTime;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, uRimPower);
        float topShade = 0.85 + 0.15 * clamp(N.y, -1.0, 1.0);
        float shimmer = 0.94 + 0.06 * sin(vLocalPos.y * 7.5 - uTime * 2.8);
        // Deep translucent azure-cyan interior with crisp luminous icy-cyan Fresnel rim (never overexposed!)
        vec3 coreCol = uBaseColor * 0.82 * topShade;
        vec3 rimCol = uRimColor * 1.08;
        vec3 col = mix(coreCol, rimCol, clamp(fresnel * 1.15, 0.0, 1.0)) * shimmer;
        float alpha = clamp(uOpacity * (0.48 + fresnel * 0.68), 0.22, 0.88);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: additive ? THREE.DoubleSide : THREE.FrontSide,
    toneMapped: false,
  });
}

/**
 * Authentic Vietnamese Yin-Yang (Ngói Âm Dương) curved clay roof tile texture with moss weathering
 * for Phố Cổ Hội An shophouses and Chùa Cầu pagoda roof.
 */
export function createYinYangRoofTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#5e2c1c';
    ctx.fillRect(0, 0, size, size);

    const cols = 12;
    const rows = 10;
    const cw = size / cols;
    const rh = size / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw;
        const y = r * rh;
        const seed = hash2(c * 3.1, r * 5.7);

        // Concave trough (dark weathered terracotta)
        const troughGrad = ctx.createLinearGradient(x, y, x + cw, y);
        troughGrad.addColorStop(0.0, '#441f14');
        troughGrad.addColorStop(0.45, '#7c3c27');
        troughGrad.addColorStop(0.75, '#994b30');
        troughGrad.addColorStop(1.0, '#3e1b11');
        ctx.fillStyle = troughGrad;
        ctx.fillRect(x, y, cw, rh);

        // Convex ridge lip & overlapping shadow
        ctx.fillStyle = 'rgba(22, 10, 6, 0.42)';
        ctx.fillRect(x, y + rh - 3, cw, 3);
        ctx.fillStyle = `rgba(190, 112, 74, ${0.14 + seed * 0.16})`;
        ctx.fillRect(x + cw * 0.55, y + 1, cw * 0.25, rh - 4);

        // Authentic aged green-olive moss flecks in tile crevices
        if (seed > 0.58) {
          ctx.fillStyle = `rgba(74, 104, 48, ${0.28 + (seed - 0.58) * 0.7})`;
          ctx.beginPath();
          ctx.ellipse(x + cw * 0.22, y + rh * 0.65, cw * 0.22, rh * 0.28, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Iconic Hoi An weathered mustard-yellow limewash plaster texture with subtle tropical rain patina.
 */
export function createHoiAnPlasterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const baseGrad = ctx.createLinearGradient(0, 0, 0, size);
    baseGrad.addColorStop(0, '#c89b38');
    baseGrad.addColorStop(0.18, '#dfb348');
    baseGrad.addColorStop(0.84, '#d9aa40');
    baseGrad.addColorStop(1.0, '#a67f2f');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle hand-troweled limewash mottling
    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 1.7) * size;
      const y = hash2(i, 4.3) * size;
      const r = 6 + hash2(i, 7.9) * 20;
      const light = i % 2 === 0;
      ctx.fillStyle = light ? 'rgba(255, 232, 160, 0.09)' : 'rgba(128, 86, 26, 0.08)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle historic rainwater patina streaks beneath roof eaves
    for (let s = 0; s < 26; s++) {
      const sx = hash2(s, 11.2) * size;
      const sw = 2 + hash2(s, 3.8) * 6;
      const sh = 42 + hash2(s, 9.1) * 110;
      const g = ctx.createLinearGradient(0, 0, 0, sh);
      g.addColorStop(0, 'rgba(72, 56, 30, 0.24)');
      g.addColorStop(1, 'rgba(72, 56, 30, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, sw, sh);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Stratified Vietnamese limestone karst texture (Ha Long Bay & Son Doong) with horizontal sedimentary
 * strata, dark vertical mineral rainwater streaks, and pale calcite veins.
 */
export function createLimestoneStrataTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#9aa19b';
    ctx.fillRect(0, 0, size, size);

    // Subtle organic horizontal sedimentary limestone bedding
    for (let y = 0; y < size; y += 5) {
      const v = hash2(y * 0.28, 2.7);
      const tone = Math.round(134 + v * 46);
      ctx.fillStyle = `rgba(${tone + 4}, ${tone + 5}, ${tone - 1}, 0.36)`;
      ctx.fillRect(0, y, size, 4 + (v > 0.6 ? 2 : 0));
      if (v > 0.78) {
        ctx.fillStyle = 'rgba(72, 76, 74, 0.16)';
        ctx.fillRect(0, y + 3, size, 1.5);
      }
    }

    // Soft natural weathering & subtle mineral water streaks (no harsh dark vertical stripes!)
    for (let s = 0; s < 28; s++) {
      const sx = hash2(s, 5.4) * size;
      const sw = 3 + hash2(s, 8.1) * 10;
      const sh = 65 + hash2(s, 1.9) * 125;
      const grad = ctx.createLinearGradient(0, 0, 0, sh);
      grad.addColorStop(0, 'rgba(64, 72, 70, 0.18)');
      grad.addColorStop(0.65, 'rgba(74, 82, 78, 0.09)');
      grad.addColorStop(1, 'rgba(74, 82, 78, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(sx, 0, sw, sh);
    }

    // Warm ochre calcite veins, pale rock grain & mossy crevices
    for (let m = 0; m < 180; m++) {
      const mx = hash2(m, 3.3) * size;
      const my = hash2(m, 6.7) * size;
      const mr = 4 + hash2(m, 9.5) * 16;
      ctx.fillStyle =
        m % 4 === 0
          ? 'rgba(76, 114, 58, 0.18)'
          : m % 2 === 0
          ? 'rgba(218, 214, 202, 0.14)'
          : 'rgba(148, 134, 110, 0.12)';
      ctx.beginPath();
      ctx.ellipse(mx, my, mr * 1.4, mr * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Weathered ancient mossy stone texture for Cầu Vàng's colossal sculpted hands:
 * warm pale-grey granite cracked with carved fissures and clinging highland moss.
 */
export function createWeatheredHandStoneTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#9b968a';
    ctx.fillRect(0, 0, size, size);

    // Subtle stone grain speckles
    for (let i = 0; i < 650; i++) {
      const x = hash2(i, 2.2) * size;
      const y = hash2(i, 8.6) * size;
      const r = 2 + hash2(i, 4.9) * 9;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 212, 198, 0.18)' : 'rgba(78, 74, 66, 0.16)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Carved aged rock fracture cracks (signature look of Ba Na Golden Bridge giant hands!)
    ctx.strokeStyle = 'rgba(46, 44, 38, 0.56)';
    ctx.lineWidth = 2.0;
    for (let c = 0; c < 18; c++) {
      let cx = hash2(c, 1.3) * size;
      let cy = hash2(c, 5.7) * size;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let seg = 0; seg < 6; seg++) {
        cx += (hash2(c * 7 + seg, 3.1) - 0.5) * 34;
        cy += (hash2(c * 7 + seg, 6.4) - 0.35) * 32;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    // Clinging highland moss & pale-green lichen patches in crevices
    for (let m = 0; m < 45; m++) {
      const mx = hash2(m, 9.2) * size;
      const my = hash2(m, 2.8) * size;
      const mr = 5 + hash2(m, 7.1) * 15;
      ctx.fillStyle = m % 2 === 0 ? 'rgba(72, 106, 52, 0.34)' : 'rgba(110, 134, 72, 0.24)';
      ctx.beginPath();
      ctx.ellipse(mx, my, mr * 1.2, mr * 0.75, hash2(m, 4.4) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Warm Hopea hardwood deck planks texture (used on Cầu Vàng walkway, Hạ Long piers & Chùa Cầu floor).
 */
export function createHopeaPlankTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#9c6c3b';
    ctx.fillRect(0, 0, size, size);

    const planks = 8;
    const ph = size / planks;
    for (let p = 0; p < planks; p++) {
      const py = p * ph;
      const tint = (hash2(p, 3.7) - 0.5) * 26;
      ctx.fillStyle = `rgb(${Math.round(162 + tint)}, ${Math.round(112 + tint * 0.75)}, ${Math.round(64 + tint * 0.5)})`;
      ctx.fillRect(0, py + 1, size, ph - 2);

      // Fine wood grain lines
      ctx.strokeStyle = 'rgba(72, 42, 18, 0.22)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        const gy = py + 3 + (g / 6) * (ph - 6);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.33, gy + 2, size * 0.66, gy - 2, size, gy);
        ctx.stroke();
      }

      // Plank seam shadow
      ctx.fillStyle = 'rgba(42, 24, 12, 0.65)';
      ctx.fillRect(0, py, size, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Ethereal soft-feathered sunbeam texture (zero sharp cylinder edge!) for Hang Sơn Đoòng doline god-rays.
 */
export function createSoftSunbeamTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const vGrad = ctx.createLinearGradient(0, 0, 0, h);
    vGrad.addColorStop(0.0, 'rgba(255, 248, 214, 0.0)');
    vGrad.addColorStop(0.14, 'rgba(255, 248, 214, 0.68)');
    vGrad.addColorStop(0.65, 'rgba(232, 250, 224, 0.36)');
    vGrad.addColorStop(1.0, 'rgba(220, 248, 228, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);

    // Multiply subtle vertical light shafts inside the beam
    for (let i = 0; i < 9; i++) {
      const sx = (i / 9) * w + 4;
      const sw = 6 + (i % 3) * 5;
      const g = ctx.createLinearGradient(sx, 0, sx + sw, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,252,230,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 20, sw, h - 40);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Authentic handcrafted Hoi An ribbed silk lantern texture with vertical bamboo frame ribs,
 * warm luminous silk center gradient, and ornamental golden trim bands.
 */
export function createSilkLanternTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm luminous interior silk vertical gradient
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0.0, '#c8b8a8');
    g.addColorStop(0.16, '#f6efe8');
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(0.84, '#f2e8df');
    g.addColorStop(1.0, '#baa898');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // Subtle horizontal silk weave sheen
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    for (let y = 0; y < size; y += 6) {
      ctx.fillRect(0, y, size, 2);
    }

    // Crisp vertical curved bamboo ribs (12 ribs around lantern circumference!)
    const ribs = 12;
    for (let r = 0; r < ribs; r++) {
      const rx = (r / ribs) * size;
      ctx.fillStyle = 'rgba(42, 22, 12, 0.56)';
      ctx.fillRect(rx, 0, 3.5, size);
      ctx.fillStyle = 'rgba(255, 232, 185, 0.25)';
      ctx.fillRect(rx + 4, 0, 2, size);
    }

    // Ornamental golden brocade collar bands at top & bottom of silk lantern
    ctx.fillStyle = 'rgba(184, 134, 42, 0.72)';
    ctx.fillRect(0, 14, size, 10);
    ctx.fillRect(0, size - 24, size, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Photorealistic Animated Water ShaderMaterial with multi-directional swells,
 * 6-octave capillary ripple normal perturbation, true Schlick Fresnel sky gradient reflection,
 * glistening directional sun glitter path, Beer-Lambert emerald/turquoise depth absorption,
 * animated underwater caustics, and lacy wave-crest foam.
 * Works identically on real GPUs and SwiftShader WebGL.
 */
export function createAnimatedWaterShaderMaterial(options: {
  shallowColor: number;
  deepColor: number;
  skyReflectColor: number;
  skyZenithColor?: number;
  sunColor?: number;
  opacity?: number;
  waveScale?: number;
  waveSpeed?: number;
  waveHeight?: number;
}): THREE.ShaderMaterial {
  const {
    shallowColor,
    deepColor,
    skyReflectColor,
    skyZenithColor = 0x2f74b8,
    sunColor = 0xfff3cf,
    opacity = 0.92,
    waveScale = 0.28,
    waveSpeed = 1.0,
    waveHeight = 0.065,
  } = options;

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color(shallowColor) },
      uDeepColor: { value: new THREE.Color(deepColor) },
      uSkyColor: { value: new THREE.Color(skyReflectColor) },
      uSkyZenithColor: { value: new THREE.Color(skyZenithColor) },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSunDir: { value: new THREE.Vector3(0.32, 0.36, -0.88).normalize() },
      uOpacity: { value: opacity },
      uWaveScale: { value: waveScale },
      uWaveSpeed: { value: waveSpeed },
      uWaveHeight: { value: waveHeight },
      uFogColor: { value: new THREE.Color(0xcce6f0) },
      uFogDensity: { value: 0.0038 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uWaveScale;
      uniform float uWaveSpeed;
      uniform float uWaveHeight;
      varying vec3 vWorldPos;
      varying float vWaveCrest;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float t = uTime * uWaveSpeed;
        float w1 = sin(wp.x * uWaveScale + t * 1.25 + wp.z * uWaveScale * 0.55);
        float w2 = cos(wp.z * uWaveScale * 1.18 - t * 0.98 + wp.x * uWaveScale * 0.42);
        float w3 = sin((wp.x * 0.85 - wp.z * 0.92) * uWaveScale * 1.85 + t * 1.65) * 0.48;
        float w4 = cos((wp.x * 0.52 + wp.z * 1.12) * uWaveScale * 2.6 - t * 2.15) * 0.25;
        // Gently calm huge waves far out near horizon to avoid distant shimmer artifacts
        float distFade = 1.0 / (1.0 + length(wp.xz) * 0.006);
        float disp = (w1 + w2 * 0.72 + w3 + w4) * uWaveHeight * distFade;
        wp.y += disp;
        vWorldPos = wp.xyz;
        vWaveCrest = (w1 + w2 * 0.75 + w3 + w4) * 0.32;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSkyZenithColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      uniform float uWaveScale;
      uniform float uWaveSpeed;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vWaveCrest;

      float hashW(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hashW(i), hashW(i + vec2(1.0, 0.0)), u.x),
          mix(hashW(i + vec2(0.0, 1.0)), hashW(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      // Multi-octave water wave height for crisp realistic normal derivation
      float waterHeight(vec2 p, float t) {
        float h = 0.0;
        h += vnoise(p * 0.24 + vec2(t * 0.28, -t * 0.19)) * 0.52;
        h += vnoise(p * 0.58 + vec2(-t * 0.42, t * 0.34)) * 0.28;
        h += vnoise(p * 1.35 + vec2(t * 0.65, t * 0.48)) * 0.14;
        h += vnoise(p * 2.95 + vec2(-t * 0.85, -t * 0.72)) * 0.06;
        return h;
      }

      void main() {
        float t = uTime * uWaveSpeed;
        vec2 p = vWorldPos.xz;
        float dist = length(cameraPosition - vWorldPos);

        // Distance-attenuated finite-difference normal from organic FBM ripples
        float eps = clamp(0.14 + dist * 0.0025, 0.14, 0.65);
        float hC = waterHeight(p, t);
        float hX = waterHeight(p + vec2(eps, 0.0), t);
        float hZ = waterHeight(p + vec2(0.0, eps), t);
        float rippleStrength = clamp(1.35 - dist * 0.0032, 0.48, 1.35);
        vec3 N = normalize(vec3((hC - hX) * 2.45 * rippleStrength, 1.0, (hC - hZ) * 2.45 * rippleStrength));

        // Add subtle broad swell tilt
        N = normalize(N + vec3(
          cos(p.x * uWaveScale * 1.4 + t * 1.2 + p.y * 0.25) * 0.06,
          0.0,
          sin(p.y * uWaveScale * 1.5 - t * 1.05 + p.x * 0.28) * 0.06
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);

        // True Schlick Fresnel (water IOR 1.333 -> F0 = 0.02)
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.03 + 0.97 * pow(1.0 - ndotv, 4.4);

        // Reflected sky gradient (horizon -> zenith)
        vec3 skyRefl = mix(uSkyColor, uSkyZenithColor, clamp(pow(max(R.y, 0.0), 0.62), 0.0, 1.0));

        // Underwater Beer-Lambert turquoise-emerald glow & shimmering caustics
        float caustic1 = vnoise(p * 0.82 + vec2(t * 0.45, -t * 0.38));
        float caustic2 = vnoise(p * 1.28 + vec2(-t * 0.52, t * 0.41));
        float causticNet = pow(clamp(1.0 - abs(caustic1 - caustic2) * 2.2, 0.0, 1.0), 3.0);

        // Subsurface sunlit emerald scattering through wave crests when facing sun
        float sss = pow(clamp(dot(V, -uSunDir + N * 0.45), 0.0, 1.0), 3.0) * max(0.0, vWaveCrest + 0.35);
        vec3 waterBody = mix(
          uDeepColor,
          uShallowColor,
          clamp(0.32 + vWaveCrest * 0.28 + causticNet * 0.36 + (1.0 - clamp(dist / 95.0, 0.0, 1.0)) * 0.16, 0.0, 1.0)
        );
        waterBody += uShallowColor * sss * 0.42;

        vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.88 + 0.08, 0.0, 0.94));

        // Crisp glistening sun glitter path across capillary ripples
        vec3 H = normalize(uSunDir + V);
        float ndoth = max(dot(N, H), 0.0);
        float specSheen = pow(ndoth, 28.0) * 0.34;
        float specGlint = pow(ndoth, 220.0) * 1.95;
        float sparkleMask = smoothstep(0.55, 0.88, hC);
        col += uSunColor * (specSheen + specGlint * (0.65 + sparkleMask * 0.85));

        // Subtle lacy whitecap foam on highest wave peaks
        float foamNoise = vnoise(p * 2.2 + vec2(t * 0.5, -t * 0.4));
        float foam = smoothstep(0.68, 0.96, vWaveCrest * 0.72 + foamNoise * 0.58) * (1.0 - clamp(dist / 120.0, 0.0, 1.0));
        col = mix(col, vec3(0.94, 0.98, 1.0), foam * 0.28);

        // Smooth atmospheric horizon blend matching scene FogExp2
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = clamp(uOpacity + fresnel * 0.14 + fogFactor * 0.12, 0.74, 1.0);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Photorealistic Procedural Atmospheric Sky Dome ShaderMaterial:
 * - True Rayleigh + Mie sunlit atmospheric gradient (deep azure zenith -> luminous sunlit horizon)
 * - Crisp glowing solar disc + golden-hour atmospheric Mie halo & horizon radiance
 * - Animated multi-octave FBM volumetric cumulus & cirrus clouds with sunlit golden-silver rims
 * - Starlit Milky Way night sky + luminous silver moon + softly moonlit drifting clouds
 */
export function createPhotorealSkyShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color(0x1f62b5) },
      uMidSkyColor: { value: new THREE.Color(0x6eb3e8) },
      uHorizonColor: { value: new THREE.Color(0xf4e4c8) },
      uSunColor: { value: new THREE.Color(0xfff1c4) },
      uCloudLitColor: { value: new THREE.Color(0xfff9ee) },
      uCloudShadowColor: { value: new THREE.Color(0x88a5c4) },
      uSunDir: { value: new THREE.Vector3(0.32, 0.34, -0.88).normalize() },
      uNightFactor: { value: 0.0 },
      uCloudCoverage: { value: 0.52 },
      uCloudSpeed: { value: 0.012 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uCloudLitColor;
      uniform vec3 uCloudShadowColor;
      uniform vec3 uSunDir;
      uniform float uNightFactor;
      uniform float uCloudCoverage;
      uniform float uCloudSpeed;

      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbmClouds(vec2 p) {
        float val = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          val += amp * noise2(p);
          p = rot * p * 2.05 + vec2(11.3, 7.1);
          amp *= 0.49;
        }
        return val;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;
        float yPos = max(y, 0.0);

        // 1. Physically-inspired Rayleigh atmospheric gradient
        float midT = smoothstep(0.0, 0.28, yPos);
        float zenT = smoothstep(0.18, 0.88, yPos);
        vec3 skyCol = mix(uHorizonColor, uMidSkyColor, midT);
        skyCol = mix(skyCol, uZenithColor, zenT);

        // Subtle lower-hemisphere ground haze below horizon
        if (y < 0.0) {
          skyCol = mix(uHorizonColor, uHorizonColor * 0.72, clamp(-y * 3.5, 0.0, 1.0));
        }

        // 2. Solar / Lunar disc & Mie atmospheric scattering glow
        vec3 sunDir = normalize(uSunDir);
        float sunDot = max(dot(dir, sunDir), 0.0);
        float dayWeight = 1.0 - uNightFactor;

        // Warm golden-hour Mie scattering glow around sun and along horizon toward sun
        float mieWide = pow(sunDot, 5.0) * 0.34 * (1.0 - smoothstep(0.0, 0.65, yPos) * 0.55);
        float mieCorona = pow(sunDot, 36.0) * 0.55;
        float sunDisc = smoothstep(0.9986, 0.9996, sunDot) * 2.4;
        skyCol += uSunColor * (mieWide + mieCorona + sunDisc) * dayWeight;

        // Night moon + silver halo + crisp twinkling starfield + soft Milky Way band
        if (uNightFactor > 0.02) {
          vec3 moonDir = normalize(vec3(-sunDir.x * 0.85, max(0.32, sunDir.y + 0.1), sunDir.z));
          float moonDot = max(dot(dir, moonDir), 0.0);
          float moonGlow = pow(moonDot, 22.0) * 0.42 + pow(moonDot, 180.0) * 0.65;
          float moonDisc = smoothstep(0.9982, 0.9992, moonDot) * 1.9;
          skyCol += vec3(0.84, 0.92, 1.0) * (moonGlow + moonDisc) * uNightFactor;

          if (y > 0.04) {
            // Crisp procedural starfield projected onto sky dome
            vec2 starUv = dir.xz / (y + 0.35) * 95.0;
            vec2 cell = floor(starUv);
            vec2 local = fract(starUv) - 0.5;
            float rnd = hash21(cell);
            if (rnd > 0.968) {
              float d = length(local);
              float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + rnd * 6.0) + rnd * 80.0);
              float star = smoothstep(0.18, 0.02, d) * twinkle * smoothstep(0.04, 0.25, y);
              vec3 starTint = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.94, 0.82), fract(rnd * 17.3));
              skyCol += starTint * star * 1.35 * uNightFactor;
            }
            // Subtle Milky Way nebula band arching across zenith
            float mwBand = exp(-pow((dir.x * 0.72 + dir.z * 0.55 - 0.15) * 3.8, 2.0)) * smoothstep(0.08, 0.45, y);
            float mwDust = fbmClouds(dir.xz * 4.5 + vec2(2.4, -1.7));
            skyCol += vec3(0.14, 0.18, 0.32) * mwBand * mwDust * 0.75 * uNightFactor;
          }
        }

        // 3. Multi-layer Volumetric Cumulus & High Cirrus Clouds projected on curved sky dome
        if (y > 0.01 && uCloudCoverage > 0.01) {
          float planeScale = 1.0 / (y + 0.11);
          vec2 uvCumulus = dir.xz * planeScale * 0.56 + vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.34);
          float c1 = fbmClouds(uvCumulus);
          float cDetail = fbmClouds(uvCumulus * 2.25 - vec2(uTime * uCloudSpeed * 0.55, 2.1));
          float field = c1 * 0.72 + cDetail * 0.36;
          float threshLow = 0.68 - uCloudCoverage * 0.38;
          float threshHigh = threshLow + 0.24;
          float density = smoothstep(threshLow, threshHigh, field);

          // Sample slightly toward sun for crisp 3D sunlit cloud tops vs cool volumetric undersides!
          vec2 sunStep = normalize(sunDir.xz + vec2(0.0001)) * 0.11;
          float cSun = fbmClouds(uvCumulus + sunStep);
          float lightReceive = clamp(0.56 + (c1 - cSun) * 3.1 + pow(sunDot, 3.0) * 0.42 + smoothstep(0.18, 0.65, y) * 0.14, 0.0, 1.0);

          vec3 cloudBase = mix(uCloudShadowColor, uCloudLitColor, lightReceive);
          // Warm golden-silver lining near sun direction
          float silverLining = pow(sunDot, 7.0) * (1.0 - density * 0.48) * dayWeight;
          cloudBase += uSunColor * silverLining * 0.68;

          // High wispy sunlit cirrus streaks
          vec2 uvCirrus = dir.xz * planeScale * 1.25 * vec2(1.0, 2.3) + vec2(uTime * uCloudSpeed * 0.5, 4.2);
          float cirrus = smoothstep(0.50, 0.80, fbmClouds(uvCirrus)) * 0.34 * smoothstep(0.08, 0.42, y);

          // Fade clouds softly into distant horizon haze while keeping rich cumulus right above mountains!
          float horizonFade = smoothstep(0.01, 0.11, y);
          float totalCloudAlpha = clamp((density * 0.92 + cirrus) * horizonFade, 0.0, 0.95);
          // At night clouds become dramatic silver-rimmed nocturnal silhouettes
          cloudBase = mix(cloudBase, mix(uZenithColor * 1.45, vec3(0.48, 0.58, 0.76), pow(sunDot, 2.0) * 0.35 + 0.25), uNightFactor * 0.82);
          skyCol = mix(skyCol, cloudBase, totalCloudAlpha);
        }

        gl_FragColor = vec4(skyCol, 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

/**
 * Animated Volumetric Sea-of-Clouds ShaderMaterial for Bà Nà Hills / Cầu Vàng mountain gorge:
 * Soft billowing multi-octave cloud billows with sunlit golden-white tops and feathered radial alpha.
 */
export function createVolumetricCloudSeaShaderMaterial(options?: {
  opacity?: number;
  speed?: number;
}): THREE.ShaderMaterial {
  const opacity = options?.opacity ?? 0.82;
  const speed = options?.speed ?? 0.025;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0xfffaf0) },
      uShadowColor: { value: new THREE.Color(0xaec8e0) },
      uSunTint: { value: new THREE.Color(0xffdfa8) },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBillow;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float t = uTime * (uSpeed * 18.0);
        float b = sin(wp.x * 0.045 + t) * cos(wp.z * 0.04 - t * 0.7) * 1.35
                + sin((wp.x - wp.z) * 0.075 + t * 1.2) * 0.65;
        wp.y += b;
        vBillow = b * 0.4 + 0.5;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uShadowColor;
      uniform vec3 uSunTint;
      uniform float uOpacity;
      uniform float uSpeed;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBillow;

      float hashC(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noiseC(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hashC(i), hashC(i + vec2(1.0, 0.0)), u.x),
          mix(hashC(i + vec2(0.0, 1.0)), hashC(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbmC(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noiseC(p);
          p = p * 2.02 + vec2(4.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 flow = vWorldPos.xz * 0.022 + vec2(uTime * uSpeed, uTime * uSpeed * 0.42);
        float n1 = fbmC(flow);
        float n2 = fbmC(flow * 2.1 - vec2(uTime * uSpeed * 0.7, 0.0));
        float cloud = smoothstep(0.28, 0.76, n1 * 0.72 + n2 * 0.34);

        // Soft circular edge fade so cloud sea plane never shows square corners
        float edgeDist = length((vUv - 0.5) * 2.0);
        float radialFade = 1.0 - smoothstep(0.62, 1.0, edgeDist);

        float lit = clamp(vBillow * 0.55 + n1 * 0.55, 0.0, 1.0);
        vec3 col = mix(uShadowColor, uTopColor, lit);
        col = mix(col, uSunTint, smoothstep(0.65, 1.0, lit) * 0.28);

        float alpha = cloud * radialFade * uOpacity;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Alpha-cutout Botanical Pine/Cypress Needle Bough Texture (256x256 SRGB):
 * Paints hundreds of layered organic evergreen needles branching off twigs with sunlit tips!
 */
export function createPineBoughTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size * 0.92;

    // Central woody branch stems radiating upward/outward
    ctx.strokeStyle = '#3b2b1e';
    ctx.lineCap = 'round';
    for (let b = -3; b <= 3; b++) {
      const ang = -Math.PI / 2 + b * 0.28;
      const len = size * (0.78 - Math.abs(b) * 0.08);
      const ex = cx + Math.cos(ang) * len;
      const ey = cy + Math.sin(ang) * len;
      ctx.lineWidth = 4 - Math.abs(b) * 0.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + Math.cos(ang) * len * 0.55, cy + Math.sin(ang) * len * 0.45, ex, ey);
      ctx.stroke();

      // Fan dense feathery pine needle tufts along each sub-branch
      const steps = 22;
      for (let s = 3; s <= steps; s++) {
        const t = s / steps;
        const bx = cx + Math.cos(ang) * len * t;
        const by = cy + Math.sin(ang) * len * t;
        for (let side of [-1, 1]) {
          for (let n = 0; n < 3; n++) {
            const na = ang + side * (0.35 + hash2(s + n * 7, b * 13) * 0.72);
            const nLen = (14 + hash2(s * 3, n + b) * 18) * (1.15 - t * 0.42);
            const nx = bx + Math.cos(na) * nLen;
            const ny = by + Math.sin(na) * nLen;
            const shade = hash2(s * 5 + n, b * 11);
            const r = Math.round(32 + t * 38 + shade * 24);
            const g = Math.round(78 + t * 58 + shade * 30);
            const bCol = Math.round(40 + t * 24 + shade * 14);
            ctx.strokeStyle = `rgb(${r},${g},${bCol})`;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(nx, ny);
            ctx.stroke();
          }
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Alpha-cutout Painterly Broadleaf Foliage Cluster Texture (256x256 SRGB):
 * Lush overlapping organic leaves with deep interior shadow & sunlit outer highlight leaves!
 */
export function createBroadleafClusterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;

    // 95 overlapping painterly botanical leaves forming an airy organic cluster silhouette
    for (let i = 0; i < 95; i++) {
      const ang = hash2(i, 1.7) * Math.PI * 2;
      const rad = Math.pow(hash2(i, 3.1), 0.62) * (size * 0.37);
      const lx = cx + Math.cos(ang) * rad;
      const ly = cy + Math.sin(ang) * rad;
      const rot = ang + (hash2(i, 5.4) - 0.5) * 1.4;
      const rx = 13 + hash2(i, 7.2) * 16;
      const ry = 7 + hash2(i, 9.8) * 9;

      // Top/outer leaves catch warm sunlight; lower/inner leaves stay cool shaded emerald
      const sunWeight = clamp01(0.55 - (ly - cy) / (size * 0.65) + (rad / (size * 0.42)) * 0.25);
      const tone = Math.round(135 + sunWeight * 115);
      const r = Math.min(255, Math.round(tone * 0.86));
      const g = Math.min(255, Math.round(tone * 1.0));
      const b = Math.min(255, Math.round(tone * 0.76));

      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.quadraticCurveTo(0, -ry, rx, 0);
      ctx.quadraticCurveTo(0, ry, -rx, 0);
      ctx.fill();
      // Subtle leaf midrib vein
      ctx.strokeStyle = `rgba(${Math.min(255, r + 28)},${Math.min(255, g + 28)},${Math.min(255, b + 16)},0.38)`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.7, 0);
      ctx.lineTo(rx * 0.75, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Alpha-cutout Pinnate Coconut Palm Frond Texture (256x256 SRGB):
 * Crisp curved central rachis with 36 individual slender drooping tropical leaflets!
 */
export function createPalmFrondTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;

    // Central rachis stem running bottom -> top
    ctx.strokeStyle = '#6c8d36';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, size * 0.98);
    ctx.lineTo(cx, size * 0.05);
    ctx.stroke();

    // Pairs of slender curved tropical palm leaflets
    const pairs = 24;
    for (let i = 1; i <= pairs; i++) {
      const t = i / (pairs + 1);
      const y = size * (0.94 - t * 0.87);
      const envelope = Math.sin(t * Math.PI);
      const leafLen = (24 + envelope * 94) * (0.9 + hash2(i, 2.1) * 0.16);

      for (const side of [-1, 1]) {
        const shade = hash2(i * 3, side + 4);
        const r = Math.round(52 + t * 44 + shade * 24);
        const g = Math.round(126 + t * 52 + shade * 28);
        const b = Math.round(42 + t * 18 + shade * 14);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath();
        ctx.moveTo(cx, y + 2);
        ctx.quadraticCurveTo(
          cx + side * leafLen * 0.58,
          y - 11 - envelope * 7,
          cx + side * leafLen,
          y - 22 + (1 - t) * 14
        );
        ctx.quadraticCurveTo(
          cx + side * leafLen * 0.52,
          y - 2 - envelope * 4,
          cx,
          y - 3
        );
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-detail Craggy Mountain Cliff & Alpine Strata Texture (512x512 SRGB):
 * Adds realistic geological ridges, rocky striations, and forest canopy grain to distant mountains.
 */
export function createCraggyMountainTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, 0, size, size);

    // Multi-scale organic mottled granite & forested slope grain (zero periodic stripes!)
    for (let i = 0; i < 1600; i++) {
      const gx = hash2(i, 1.3) * size;
      const gy = hash2(i, 4.7) * size;
      const rx = 4 + hash2(i, 7.1) * 20;
      const ry = 3 + hash2(i, 9.4) * 14;
      const rot = hash2(i, 2.8) * Math.PI;
      const shade = hash2(i, 5.9);
      ctx.fillStyle =
        shade > 0.55
          ? `rgba(250,252,255,${0.06 + (shade - 0.55) * 0.16})`
          : `rgba(82,92,98,${0.05 + (0.55 - shade) * 0.18})`;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Subtle rocky ridge fracture lines
    for (let i = 0; i < 65; i++) {
      const gx = hash2(i, 11.4) * size;
      const gy = hash2(i, 13.8) * size;
      const len = 18 + hash2(i, 16.2) * 42;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(65,72,78,0.12)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + (hash2(i, 12.7) - 0.5) * 26, gy + len);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  return tex;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}


