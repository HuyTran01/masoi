/** Canvas textures of the puppets: face atlas, paint/brass response map, gravestone seat number. */
import * as THREE from 'three';
import { FACES, INK } from './puppetSpec';
import { CELL_BRASS, CELL_PAINT, type PuppetLevel } from './puppetGeometry';

const CELL_W = 512;
const CELL_H = 256;

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Deterministic wood grain strokes (same on every client). */
function grain(ctx: CanvasRenderingContext2D, x: number, y: number, alpha: number) {
  ctx.strokeStyle = `rgba(90, 52, 24, ${alpha})`;
  for (let i = 0; i < 26; i++) {
    const gx = x + ((i * 197) % CELL_W);
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.bezierCurveTo(gx + 9, y + 80, gx - 11, y + 160, gx + (i % 5) * 3, y + CELL_H);
    ctx.stroke();
  }
}

/** Hairline cracks in old lacquer (same on every client). */
function craquelure(ctx: CanvasRenderingContext2D, x: number, y: number, alpha: number) {
  ctx.strokeStyle = `rgba(30, 26, 23, ${alpha})`;
  ctx.lineWidth = 1.2;
  for (let i = 1; i <= 34; i++) {
    let px = x + ((i * 331) % CELL_W);
    let py = y + ((i * 149) % CELL_H);
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let k = 1; k <= 3; k++) {
      px += ((i * k * 53) % 23) - 11;
      py += ((i * k * 29) % 19) - 4;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

/** 4x4 atlas painting the shared FACES paths at 1:1 cell pixels; white elsewhere so vertex colours show. */
export function createFaceAtlas(level: PuppetLevel) {
  const k = level === 'low' ? 0.5 : 1;
  return canvasTexture(2048 * k, 1024 * k, (ctx) => {
    ctx.scale(k, k);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 2048, 1024);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let cell = 0; cell <= CELL_PAINT; cell++) {
      const x = (cell % 4) * CELL_W;
      const y = Math.floor(cell / 4) * CELL_H;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, CELL_W, CELL_H);
      ctx.clip();
      grain(ctx, x, y, cell === FACES.length ? 0.22 : cell === CELL_PAINT ? 0.2 : 0.09);
      craquelure(ctx, x, y, cell === CELL_PAINT ? 0.32 : 0.14);
      if (cell < FACES.length) {
        ctx.translate(x + CELL_W / 2, y);
        if (level === 'low') {
          ctx.strokeStyle = INK;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(0, 135, 88, 88, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        for (const m of FACES[cell]) {
          const path = new Path2D(m.d);
          ctx.globalAlpha = m.alpha ?? 1;
          if (m.fill) {
            ctx.fillStyle = m.fill;
            ctx.fill(path);
          }
          if (m.stroke) {
            ctx.strokeStyle = m.stroke;
            ctx.lineWidth = (m.width ?? 5) * 1.15;
            ctx.stroke(path);
          }
        }
      }
      ctx.restore();
    }
  });
}

/** R = clearcoat, G = roughness, B = metalness, per atlas cell. */
export function createResponseMap() {
  return canvasTexture(64, 64, (ctx) => {
    const fill = (cell: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect((cell % 4) * 16, Math.floor(cell / 4) * 16, 16, 16);
    };
    ctx.fillStyle = 'rgb(0, 190, 0)'; // faces and bare wood: matte, no lacquer
    ctx.fillRect(0, 0, 64, 64);
    fill(CELL_PAINT, 'rgb(255, 118, 0)');
    fill(CELL_BRASS, 'rgb(60, 70, 255)');
  }, false);
}

/** Brush ring on the ground: solid for "this seat matters", dashed for "can be picked". */
export function createGroundRingTexture(dashed: boolean) {
  return canvasTexture(256, 256, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = dashed ? 9 : 14;
    if (dashed) ctx.setLineDash([26, 30]);
    ctx.beginPath();
    ctx.arc(128, 128, 112, 0, Math.PI * 2);
    ctx.stroke();
    if (!dashed) {
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(128, 128, 94, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
}

/** Carved seal stamped in front of the chosen target. */
export function createSealTexture() {
  return canvasTexture(256, 256, (ctx) => {
    ctx.strokeStyle = ctx.fillStyle = '#C8321F';
    ctx.lineWidth = 18;
    ctx.strokeRect(30, 30, 196, 196);
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(128, 128, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(128, 46);
    ctx.lineTo(128, 210);
    ctx.moveTo(46, 128);
    ctx.lineTo(210, 128);
    ctx.stroke();
  });
}

/** Stele face: a carved ring and the seat number. ANTI-LEAK: never a name, role or cause. */
export function createSteleTexture(seatNumber: number) {
  return canvasTexture(128, 192, (ctx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(64, 92, 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '700 48px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(seatNumber), 64, 95);
  });
}
