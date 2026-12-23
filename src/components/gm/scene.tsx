import { moonRedness } from '../village3d/lightState';
import { carve, cloud, fill, lens } from '../art/kit';
import { RoleEmblem } from '../icons/RoleEmblems';
import type { Language, RoleId } from '../../types/game';
import { roleName } from './shared';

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

/** The moon walks an arc over the table, one stop per role. It knows the night's order and nothing else. */
export function MoonTrack({ steps, index, round, lang, onStep, flat }: { steps: { id: string; roleId: RoleId }[]; index: number; round: number; lang: Language; onStep: (i: number) => void; flat?: boolean }) {
  const n = steps.length;
  // `flat`: a long table needs the height, so the moon walks a straight line.
  const lift = (i: number) => (!flat && n > 1 ? Math.round(14 * ((2 * i) / (n - 1) - 1) ** 2) : 0);
  const red = Math.round(moonRedness(round) * 100);
  return (
    <nav aria-label={lang === 'vi' ? 'Các bước đêm' : 'Night steps'} className={`relative shrink-0 w-full max-w-md mx-auto [@media(max-height:500px)]:h-14 ${flat ? 'h-12' : 'h-16 mt-2 [@media(max-height:700px)]:mt-0'}`}>
      <svg aria-hidden viewBox="0 0 100 64" preserveAspectRatio="none" className={`absolute inset-0 w-full h-full ${flat ? 'hidden' : ''}`}>
        <path d="M4 40Q50 6 96 40" fill="none" stroke="var(--fg-muted)" strokeOpacity=".5" strokeWidth="1.5" strokeDasharray="1 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* the moon itself slides from stop to stop */}
      <svg
        aria-hidden
        viewBox="-36 -36 72 72"
        className={`absolute transition-[left,translate] duration-500 ease-carve ${flat ? 'top-0 w-12 h-12 -ml-6' : '-top-[9px] w-[72px] h-[72px] -ml-9'}`}
        style={{ left: `${((index + 0.5) / n) * 100}%`, translate: `0 ${lift(index)}px` }}
      >
        <circle r="34" fill="none" stroke="var(--moon)" strokeOpacity=".35" strokeWidth="2" />
        <circle r="28" fill={`color-mix(in srgb, #c4341f ${red}%, #fbe6b8)`} stroke="var(--color-ink)" strokeWidth="2" />
        {/* the banyan and the man under it */}
        <path d="M-25 6q4-12 12-9q-8 3-5 11zM8 -24q14 4 16 18q-6-9-15-8zM6 22q10 0 16-9q0 14-16 12z" fill="var(--color-hoe-lo)" opacity=".5" />
      </svg>
      <div className="relative flex">
        {steps.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-label={`${i + 1}. ${roleName(s.roleId, lang)}`}
            aria-current={i === index ? 'step' : undefined}
            onClick={() => onStep(i)}
            className={`flex-1 min-w-0 flex justify-center items-start cursor-pointer ${flat ? 'h-12' : 'h-14 pt-1.5'}`}
          >
            <span
              className={`relative grid place-items-center w-9 h-9 mt-0.5 rounded-full ${i === index ? '' : i < index ? 'bg-paper-2 border-2 border-ink opacity-60' : 'bg-paper-2 border-2 border-ink'}`}
              style={{ translate: `0 ${lift(i)}px` }}
            >
              <RoleEmblem role={s.roleId} size={i === index ? 30 : 26} />
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}
