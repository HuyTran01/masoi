import { useEffect, useRef, useState } from 'react';
import { announceAt, useSecondsLeft, type Countdown } from './countdown';

export interface MoonDialProps {
  /** Deadline in epoch ms (self-ticking) or a Countdown store. */
  source: number | Countdown;
  phase: 'night' | 'day' | 'voting';
  lang: 'vi' | 'en';
  /** Length of the step in seconds; defaults to the first value seen for this phase. */
  total?: number;
  paused?: boolean;
  /** Called once each time the count reaches zero. */
  onZero?: () => void;
  size?: number;
}

/** Moon clock: the night moon wanes, the day sun is a bronze drum, the vote is a blood moon. */
export function MoonDial({ source, phase, lang, total, paused = false, onZero, size = 44 }: MoonDialProps) {
  const seconds = useSecondsLeft(source, paused);

  // Step length: restarts when the phase or deadline changes, or the count jumps up (a new night step).
  const stepKey = `${phase}:${typeof source === 'number' ? source : ''}`;
  const [seen, setSeen] = useState({ key: stepKey, max: seconds, last: seconds });
  if (seen.key !== stepKey || seen.last !== seconds) {
    const restart = seen.key !== stepKey || seconds > seen.last;
    setSeen({ key: stepKey, last: seconds, max: restart ? seconds : seen.max });
  }
  const full = total ?? Math.max(seen.max, 1);
  const left = Math.min(1, seconds / full);

  const before = useRef(seconds);
  useEffect(() => {
    if (before.current > 0 && seconds === 0) onZero?.();
    before.current = seconds;
  }, [seconds, onZero]);

  const urgent = seconds > 0 && seconds <= 5;
  const say = announceAt(seconds, full);

  return (
    <span className="relative inline-grid place-items-center shrink-0" style={{ width: size, height: size }} data-testid="moon-dial">
      <svg viewBox="-50 -50 100 100" className="absolute inset-0" aria-hidden>
        <circle r="48" className="fill-ink" />
        {phase === 'day' ? (
          <>
            <circle r="44" className="fill-hoe" />
            {/* bronze-drum rays: one goes dark as time passes */}
            {Array.from({ length: 16 }, (_, i) => (
              <path key={i} d="M-5-31L0-43L5-31Z" transform={`rotate(${i * 22.5})`} className={i / 16 < left ? 'fill-son' : 'fill-hoe-lo/40'} />
            ))}
            <circle r="30" className="fill-ivory stroke-ink" strokeWidth="3" />
          </>
        ) : (
          <>
            <circle r="44" className={phase === 'voting' ? 'fill-son' : 'fill-[#fbe6b8]'} />
            {/* the shadow slides over the disc: full moon at the start, thin crescent at the end */}
            <circle r="42" cx={8 + 30 * left} className="fill-indigo-950" />
          </>
        )}
      </svg>
      <span
        key={urgent ? seconds : 'calm'}
        role="timer"
        className={`relative font-title leading-none tabular-nums ${
          phase === 'day' ? (urgent ? 'text-son' : 'text-ink') : 'text-ivory [text-shadow:0_0_3px_#1b1512,0_0_3px_#1b1512]'
        } ${urgent ? 'animate-drumbeat' : ''}`}
        style={{ fontSize: size * (urgent ? 0.54 : 0.4) }}
      >
        {seconds}
      </span>
      <span className="sr-only" aria-live="polite">
        {say === null ? '' : lang === 'vi' ? `Còn ${say} giây` : `${say} seconds left`}
      </span>
    </span>
  );
}
