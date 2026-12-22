// 40x40 role marks: one solid silhouette per role in role colour + ink (paper = unprinted cut-outs).
import { ROLES } from '../../game/roles.ts';
import type { RoleId } from '../../types/game.ts';
import { INK as K, PAPER as P } from './ink.ts';

const path = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
/** Detail drawn on top of a filled shape: no outline, no halo. */
const flat = (d: string, fill: string) => path(d, fill, ' stroke="none"');
const line = (d: string, color: string, width: number) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
/** Stick-like part that still needs the halo. */
const rod = (d: string, color: string, width: number) => line(d, P, width + 3) + line(d, color, width);
const dot = (x: number, y: number, r: number, fill: string, extra = ' stroke="none"') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${extra}/>`;

const SHAPES: Record<RoleId, (m: string) => string> = {
  villager: (m) =>
    path('M5 39C5 32 12 29 20 29s15 3 15 10Z', m) +
    path('M9 14h22c0 12-5 19-11 19S9 26 9 14Z', P) +
    line('M13.500 21.500q2-2.500 4 0M22.500 21.500q2-2.500 4 0', K, 1.8) +
    line('M15 26q5 4.500 10 0', K, 2) +
    path('M20 2 38.500 15Q20 21 1.500 15Z', m),
  werewolf: (m) =>
    path('M5 38 8 28 3 27 8 21 7 3 16 12 23 2 24 14 29 16 39 14 38 21 28 23 37 27 34 31 24 30 26 38Z', m) +
    flat('M28.500 23.500l1.500 3.500 2-3.500ZM33 22.500l1 3 2-3Z', P) +
    flat('M16 16 25 19 19 21.500Z', K) +
    flat('M35 14.500 39 14 38.500 19Z', K),
  seer: (m) =>
    dot(20, 20, 17, m, '') +
    `<circle cx="20" cy="20" r="14" fill="none" stroke="${P}" stroke-width="1.800" stroke-dasharray="1.500 3.900"/>` +
    path('M5 20Q20 4 35 20Q20 36 5 20Z', P) +
    dot(20, 20, 6.5, m, '') +
    dot(20, 20, 3, K) +
    dot(22, 18, 1.5, P),
  bodyguard: (m) =>
    rod('M32 38V11', K, 3) +
    path('M32 1C37 6 36 10 32 13C28 10 27 6 32 1Z', P) +
    path('M28 13h8l-1 6-3-3-3 3Z', m) +
    dot(17, 23, 15, m, '') +
    dot(17, 23, 9.5, K) +
    dot(17, 23, 4, P) +
    [0, 60, 120, 180, 240, 300]
      .map((a) => dot(+(17 + 12.2 * Math.cos((a * Math.PI) / 180)).toFixed(1), +(23 + 12.2 * Math.sin((a * Math.PI) / 180)).toFixed(1), 1.5, P))
      .join(''),
  witch: (m) => {
    const gourd = 'M-1.800-13h3.600v4C5-8 5-3 2-1C10 0 10 16 0 16S-10 0-2-1C-5-3-5-8-1.800-9Z';
    const cork = 'M-2.800-18h5.600v5h-5.600Z';
    const left = ' transform="translate(14 22) rotate(27)"';
    const right = ' transform="translate(26 22) rotate(-27)"';
    return (
      path(cork, K, right) +
      path(gourd, P, right) +
      path(cork, K, left) +
      path(gourd, m, left) +
      line('M8 29q2 4 6 3', P, 2)
    );
  },
  hunter: (m) =>
    `<circle cx="17" cy="17" r="12" fill="none" stroke="${P}" stroke-width="6"/>` +
    rod('M17 1v9M17 24v9M1 17h9M24 17h9', m, 3) +
    `<circle cx="17" cy="17" r="12" fill="none" stroke="${m}" stroke-width="3"/>` +
    rod('M13 29 37 5', K, 3.6) +
    path('M1 31 11 27 15 22 20 27 14 32 10 39Z', m) +
    path('M13 25 24 14 27 17 17 28Z', m) +
    line('M19 29q4 1 4-4', K, 1.8),
  cupid: (m) =>
    rod('M8 3Q22 4 24 12Q34 20 24 28Q22 36 8 37', m, 4) +
    rod('M8 3 3 20l5 17', K, 1.4) +
    rod('M3 20h24', K, 2.6) +
    path('M2 16h4l4 4-4 4H2l4-4Z', m) +
    path('M39 20C35 27 29 29 27 25C25 23 25 21 27 20C25 19 25 17 27 15C29 11 35 13 39 20Z', m),
  wolf_pup: (m) =>
    path('M6 19 6 2 18 12Z', m) +
    path('M23 12 32 5 38 9 35 20Z', m) +
    path('M32 5 39 8 37 18 30 11Z', m) +
    path('M20 10C29 10 34 16 34 23L39 26 33 28 35 33 28 33C26 36 23 37 20 37S14 36 12 33L5 33 7 28 1 26 6 23C6 16 11 10 20 10Z', m) +
    flat('M12 27Q20 21 28 27Q26 35 20 35T12 27Z', P) +
    dot(13.5, 20.5, 3, K) +
    dot(26.5, 20.5, 3, K) +
    dot(14.5, 19.5, 1, P) +
    dot(27.5, 19.5, 1, P) +
    flat('M16.500 25h7L20 29Z', K) +
    path('M17.500 31h5v4q-2.500 4-5 0Z', K),
  tanner: (m) =>
    dot(20, 13, 10.5, P, '') +
    line('M14 11q2-3 4.500 0M21.500 11q2.500-3 4.500 0', K, 1.8) +
    flat('M13.500 15H26.500Q25 21 20 21T13.500 15Z', K) +
    path('M1 21H16Q20 25 24 21H39V36H1Z', m) +
    dot(7.5, 28, 4, P, '') +
    dot(32.5, 28, 4, P, '') +
    line('M13 31.500h14', K, 1.8),
  elder: (m) =>
    rod('M35 37V10C35 2 26 3 27 9', m, 3.5) +
    path('M5 15C5 2 25 2 25 15Z', P) +
    path('M3 14C3 0 27 0 27 14L23 9Q15 5 7 9Z', m) +
    path('M4 16Q15 12 26 16C27 28 19 31 15 39C11 31 3 28 4 16Z', P) +
    line('M9 12h3M18 12h3', K, 2.2) +
    line('M5 20q6 1 10-4q4 5 10 4', K, 2) +
    line('M11 25q1 5 4 9M19 25q-1 4-2.500 6', K, 1.4),
  doppelganger: (m) =>
    path('M18.500 3C8 3 3 11 3 20s5 17 15.500 17Z', K) +
    path('M21.500 3C32 3 37 11 37 20s-5 17-15.500 17Z', P) +
    line('M24 6c6 1 9.500 7 9.500 14s-3.500 13-9.500 14', m, 3.5) +
    flat('M7 17q4-5 8 0q-4 3-8 0ZM9 27q4 2 7 0q-1 6-7 0Z', P) +
    flat('M33 17q-4-5-8 0q4 3 8 0ZM31 27q-4 2-7 0q1 6 7 0Z', K),
  cursed: (m) =>
    path('M5 31 7 19 2 1 15 9Q20 7 25 9L38 1 33 19 35 31 29 27Q20 22 11 27Z', m) +
    flat('M5.500 6 12 11 8 15ZM34.500 6 28 11 32 15Z', K) +
    path('M4 39C4 32 11 31 16 30V27C12 25 11 22 11 18C11 14 15 11 20 11S29 14 29 18C29 22 28 25 24 27V30C29 31 36 32 36 39Z', K) +
    flat('M11.500 15.500 19 18Q19 23 15.500 23Q11.500 22.500 11.500 15.500ZM28.500 15.500 21 18Q21 23 24.500 23Q28.500 22.500 28.500 15.500Z', P) +
    flat('M14.500 19.500h2.500v2.500H14.500ZM23 19.500h2.500v2.500H23Z', K),
  traitor: (m) =>
    rod('M11 22 8 39', K, 3) +
    path('M2 4Q13-1 24 4C24 17 19 25 13 25S2 17 2 4Z', m) +
    flat('M5 10q3-5 6.500 0q-3.500-2-6.500 0ZM14.500 10q3.500-5 6.500 0q-3-2-6.500 0Z', P) +
    flat('M5 14Q13 18 21 14Q19 21 13 21T5 14Z', P) +
    path('M15 36 33 17 39 10 37 22 21 39Z', P) +
    path('M11 31 14 28 27 39 23 40Z', m) +
    rod('M16 36l-4 4', K, 3),
};

/** Inner markup of the emblem (viewBox 0 0 40 40), with a paper halo so it reads on dark lacquer. */
export const emblemMarkup = (role: RoleId): string => {
  const body = (SHAPES[role] ?? SHAPES.villager)((ROLES[role] ?? ROLES.villager).color);
  // scaled about the centre so the halo never touches the box edge
  return (
    `<g transform="translate(1.400 1.400) scale(.93)">` +
    `<g stroke="${P}" stroke-width="6.500" stroke-linejoin="round">${body}</g>` +
    `<g stroke="${K}" stroke-width="2.200" stroke-linejoin="round">${body}</g></g>`
  );
};
