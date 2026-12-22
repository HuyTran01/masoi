import { CHAM, HOE, IVORY, PAPER, SON, frame } from './ink.ts';

const at = (deg: number, r: number) => [
  +(250 + Math.cos((deg * Math.PI) / 180) * r).toFixed(1),
  +(350 + Math.sin((deg * Math.PI) / 180) * r).toFixed(1),
];

// Cloud-wave scales on the top half; the bottom half is the same turned 180 degrees.
const waves = Array.from({ length: 5 }, (_, row) =>
  Array.from({ length: 7 }, (_, col) => {
    const x = 28 + col * 74 + (row % 2 ? 37 : 0);
    const y = 76 + row * 62;
    return `M${x - 38} ${y}a38 38 0 0 1 76 0M${x - 24} ${y}a24 24 0 0 1 48 0M${x - 10} ${y}a10 10 0 0 1 20 0`;
  }).join(''),
).join('');
const turned = (body: string) => `${body}<g transform="rotate(180 250 350)">${body}</g>`;

/** Communal-house roof seen head on: upturned eaves, ridge, two posts. */
const roof =
  `<path d="M165 338C186 336 197 323 201 304C214 312 230 314 250 314S286 312 299 304C303 323 314 336 335 338C326 348 314 349 303 345L197 345C186 349 174 348 165 338Z" fill="${CHAM}"/>` +
  `<path d="M213 303C225 298 236 296 250 280C264 296 275 298 287 303ZM210 345h14v-2h52v2h14v3h-80Z" fill="${CHAM}"/>`;

const dots = Array.from({ length: 12 }, (_, i) => {
  const [x, y] = at(i * 30 - 90, 150);
  return `<circle cx="${x}" cy="${y}" r="6" fill="${SON}" stroke="${PAPER}" stroke-width="2"/>`;
}).join('');

// Exactly the same picture upside down: no flecks or one-way detail.
export const backMarkup: string =
  `<rect width="500" height="700" rx="22" fill="${PAPER}"/>` +
  `<svg x="28" y="28" width="444" height="644" viewBox="28 28 444 644"><rect x="28" y="28" width="444" height="644" fill="${CHAM}"/>` +
  `<g fill="none" stroke="${PAPER}" stroke-width="3" opacity=".3">${turned(`<path d="${waves}"/>`)}</g></svg>` +
  `<circle cx="250" cy="350" r="128" fill="${CHAM}" stroke="${HOE}" stroke-width="4"/>` +
  `<circle cx="250" cy="350" r="112" fill="${IVORY}"/>` +
  turned(`<g transform="translate(0 -6)">${roof}</g>`) +
  `<path d="M160 350h180" stroke="${HOE}" stroke-width="5" stroke-linecap="round"/>` +
  dots +
  frame();
