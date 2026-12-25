import { useEffect, useRef, useState } from 'react';
import { announceAt, useSecondsLeft, type Countdown } from './countdown';

export interface MoonDialProps {
  /** Deadline in epoch ms (self-ticking) or a Countdown store. */
  source: number | Countdown;
  phase: 'night' | 'day' | 'voting';
  lang: 'vi' | 'en';
  /** Phase name on the face and in the accessible name, e.g. "ĐÊM 2". */
  label?: string;
  /** Length of the step in seconds; defaults to the first value seen for this step. */
  total?: number;
  paused?: boolean;
  /** No last-seconds drumbeat: a wait that runs out is nothing to hurry for. */
  calm?: boolean;
  /** Called once each time the count reaches zero. */
  onZero?: () => void;
  /** Diameter in px. Default: 118 desktop, 104 portrait phone, 78 short screens. */
  size?: number;
}

const TEXT = {
  vi: { night: 'ĐÊM', day: 'NGÀY', voting: 'BỎ PHIẾU', paused: 'TẠM DỪNG', left: (s: number) => `còn ${s} giây` },
  en: { night: 'NIGHT', day: 'DAY', voting: 'VOTE', paused: 'PAUSED', left: (s: number) => `${s} ${s === 1 ? 'second' : 'seconds'} left` },
};

const RESPONSIVE = 'w-[104px] h-[104px] sm:w-[118px] sm:h-[118px] [@media(max-height:500px)]:w-[78px] [@media(max-height:500px)]:h-[78px]';

const at = (radius: number, turn: number) => `${(Math.sin(turn * 2 * Math.PI) * radius).toFixed(2)} ${(-Math.cos(turn * 2 * Math.PI) * radius).toFixed(2)}`;

/** Moon clock: the dark disc swallows the night moon, the day drum loses rays, the blood moon loses nails. */
export function MoonDial({ source, phase, lang, label, total, paused = false, calm = false, onZero, size }: MoonDialProps) {
  const seconds = useSecondsLeft(source, paused);
  const t = TEXT[lang];
  const name = label ?? t[phase];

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

  const urgent = !calm && !paused && seconds > 0 && seconds <= 5;
  const say = announceAt(seconds, full);

  // Night: the dark disc keeps its right edge on the moon's and only grows (r 35 -> 53).
  const shade = 35 + 18 * (1 - left);
  const cx = phase === 'night' ? 53 - shade : 0;
  const ink = phase === 'day' ? (urgent ? 'fill-son' : 'fill-ink') : urgent && phase === 'night' ? 'fill-hoe' : 'fill-ivory';
  // Small dials drop the label: it would be unreadable.
  const showLabel = !urgent && (size === undefined || size >= 78);

  return (
    <span
      role="timer"
      aria-label={`${name}, ${t.left(seconds)}`}
      className={`relative inline-block shrink-0 ${size === undefined ? RESPONSIVE : ''}`}
      style={size === undefined ? undefined : { width: size, height: size }}
      data-testid="moon-dial"
    >
      {/* new phase, new face: it flips over */}
      <svg key={phase} viewBox="-60 -60 120 120" className="w-full h-full animate-dial-flip" aria-hidden>
        <circle r="58" className="fill-ink" />
        {phase === 'night' && (
          <>
            <circle r="53" className="fill-moon" />
            <path d="M-44-12a6 6 0 1 1 6 6M-45 12a5 5 0 1 0 5-5M-31 32a4 4 0 1 1 4 4" fill="none" className="stroke-hoe-lo" strokeWidth="1.8" />
            <circle cx={cx} r={shade} className="fill-indigo-950 stroke-ink" strokeWidth="3" />
          </>
        )}
        {phase === 'day' && (
          <>
            <circle r="54" className="fill-hoe" />
            {/* Dong Son drum: rays go out one by one */}
            {Array.from({ length: 24 }, (_, i) => (
              <path
                key={i}
                d={`M${at(42, (i - 0.42) / 24)}L${at(53, i / 24)}L${at(42, (i + 0.42) / 24)}Z`}
                className={i / 24 < left ? 'fill-son stroke-ink' : 'fill-hoe-lo/30'}
              />
            ))}
            <circle r="43" className="fill-ivory stroke-ink" strokeWidth="3" />
          </>
        )}
        {phase === 'voting' && (
          <>
            <circle r="54" className="fill-son-lo" />
            <circle cx="-5" cy="-4" r="46" className="fill-son" />
            {/* 20 turmeric nails on the rim */}
            {Array.from({ length: 20 }, (_, i) => {
              const [x, y] = at(50, i / 20).split(' ');
              return <circle key={i} cx={x} cy={y} r="3" className={i / 20 < left ? 'fill-hoe stroke-ink' : 'fill-ink/60'} />;
            })}
          </>
        )}
        {showLabel && (
          <text x={cx} y="-11" textAnchor="middle" fontSize="14" className={`font-title ${phase === 'day' ? 'fill-ink' : 'fill-ivory'}`}>
            {paused ? t.paused : name}
          </text>
        )}
        {paused ? (
          <path d={`M${cx - 10} 0h7v24h-7zM${cx + 3} 0h7v24h-7z`} className={ink} />
        ) : (
          <text
            key={urgent ? seconds : 'calm'}
            x={cx}
            y={urgent ? 19 : 27}
            textAnchor="middle"
            fontSize={urgent ? 56 : 40}
            className={`font-title tabular-nums ${ink} ${urgent ? 'animate-drumbeat [transform-box:fill-box] origin-center' : ''}`}
          >
            {seconds}
          </text>
        )}
      </svg>
      <span className="sr-only" aria-live="polite">
        {say === null ? '' : t.left(say)}
      </span>
    </span>
  );
}
