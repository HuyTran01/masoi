// The one card back, 300x500: upper half drawn once and turned 180 degrees, so a card has no way up.
import { CUT, DET, HOE, INK, OUT, carve, circle, cloud, fill, line } from './kit.ts';

const NIGHT = '#141f4a';

/** Dong Son bronze-drum disc: 12-point star, 6 flying birds, tick ring. All even, so it turns onto itself. */
const drum = (x: number, y: number, r: number) => {
  const at = (q: number, a: number) => `${+(x + Math.cos(a) * q).toFixed(1)} ${+(y + Math.sin(a) * q).toFixed(1)}`;
  const T = Math.PI * 2;
  let star = '';
  let tick = '';
  let birds = '';
  for (let k = 0; k < 12; k++) star += `${k ? 'L' : 'M'}${at(r * 0.42, (k / 12) * T)}L${at(r * 0.17, ((k + 0.5) / 12) * T)}`;
  for (let k = 0; k < 36; k++) tick += `M${at(r * 0.82, (k / 36) * T)}L${at(r * 0.92, (k / 36) * T)}`;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * T;
    const o = r * 0.63;
    birds += `M${at(o, a - 0.34)}L${at(o + r * 0.07, a - 0.08)}L${at(o + r * 0.15, a - 0.2)}L${at(o + r * 0.1, a + 0.06)}L${at(o + r * 0.02, a + 0.34)}L${at(o - r * 0.05, a + 0.06)}L${at(o - r * 0.13, a - 0.14)}L${at(o - r * 0.05, a - 0.06)}Z`;
  }
  return (
    circle(x, y, r, HOE, OUT) +
    circle(x, y, r * 0.78, 'none', CUT) +
    circle(x, y, r * 0.47, 'none', CUT) +
    line(tick, CUT) +
    fill(birds + star + 'Z', NIGHT)
  );
};

const half =
  `<svg x="21" y="21" width="258" height="229" viewBox="21 21 258 229">${carve('#3a5096', 19, 36, 230)}</svg>` +
  cloud(84, 110, 0.56, '#4a62a8') +
  cloud(216, 110, 0.56, '#4a62a8', -1) +
  cloud(150, 68, 0.46, '#4a62a8');

export const backMarkup: string =
  `<g stroke="${INK}" stroke-width="0" stroke-linecap="round" stroke-linejoin="round">` +
  fill('M0 0H300V500H0Z', NIGHT) +
  line('M6 6H294V494H6Z', OUT) +
  line('M14 14H286V486H14Z', DET, HOE) +
  line('M21 21H279V479H21Z', CUT, HOE) +
  half +
  `<g transform="rotate(180 150 250)">${half}</g>` +
  drum(150, 250, 96) +
  '</g>';
