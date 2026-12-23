import { carve, cloud, fill, lens } from '../art/kit';

// The communal house at night, cut with the same knife as the role cards (art/kit). Colours come from the
// phase variables, so one drawing serves night, dawn, day and the blood moon.
const INK_LINE = 'stroke="var(--color-ink)" stroke-width="2.4" stroke-linejoin="round"';

const bamboo = (x: number, flip: 1 | -1) =>
  `<g transform="translate(${x} 0) scale(${flip} 1)">` +
  fill('M4 0H10L14 190H6Z', 'var(--surface-2)') +
  fill([22, 40, 66, 96, 128].map((y, i) => lens(10, y, 34 + (i % 2) * 12, i % 2 ? 42 : 14, 6) + lens(8, y + 8, 26, i % 2 ? 8 : 58, 5)).join(''), 'var(--surface-2)') +
  '</g>';

const SKY =
  carve('var(--surface)', 23, 34, 200) +
  cloud(70, 92, 0.5, 'var(--surface)') +
  cloud(322, 70, 0.62, 'var(--surface)', -1) +
  bamboo(0, 1) +
  bamboo(400, -1);

// The tiled eaves with their two upturned corners. Stretched to the header's height, so no line crosses the title.
const EAVES =
  `<g ${INK_LINE}>` +
  fill('M-20 -8H420V30Q402 38 408 22Q384 40 320 36H80Q16 40 -8 22Q-2 38 -20 30Z', 'var(--surface-2)', ' vector-effect="non-scaling-stroke"') +
  '</g>' +
  fill(Array.from({ length: 24 }, (_, i) => `M${i * 18 - 12} 36q9 14 18 0z`).join(''), 'var(--surface)');

export const GmEaves = () => (
  <svg aria-hidden viewBox="0 0 400 46" preserveAspectRatio="none" className="absolute inset-x-0 top-0 -z-10 w-full h-[calc(100%+8px)] pointer-events-none" dangerouslySetInnerHTML={{ __html: EAVES }} />
);

const GROUND =
  fill('M0 70Q70 28 150 62T300 52T400 66V140H0Z', 'var(--surface)') +
  fill(Array.from({ length: 30 }, (_, i) => lens((i * 61) % 390, 80 + ((i * 37) % 54), 30, -3 + (i % 3) * 3, 3)).join(''), 'var(--surface-2)');

/** Static backdrop: no 3D, nothing moves. Darkens towards the edges so the table is the lit thing. */
export const GmScene = () => (
  <div aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
    <svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMin slice" className="absolute inset-x-0 top-0 w-full h-52 [@media(max-height:500px)]:h-28" dangerouslySetInnerHTML={{ __html: SKY }} />
    <svg viewBox="0 0 400 140" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 w-full h-40" dangerouslySetInnerHTML={{ __html: GROUND }} />
    <div className="absolute inset-0 [[data-phase=night]_&]:bg-[radial-gradient(120%_80%_at_50%_45%,transparent_45%,rgb(3_4_14/.72))] [[data-phase=voting]_&]:bg-[radial-gradient(120%_80%_at_50%_45%,transparent_45%,rgb(14_2_4/.7))]" />
  </div>
);
