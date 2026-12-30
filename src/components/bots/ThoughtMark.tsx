/** The little thought cloud: on a bot's result card, the teaser line and the sheet's header. */
export function ThoughtMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        d="M7.5 15.5a4.2 4.2 0 0 1-.6-8.4 4.6 4.6 0 0 1 8-2.200 4.1 4.1 0 0 1 5.6 4.300 3.500 3.500 0 0 1-2.300 6.200 3.800 3.800 0 0 1-5.300.900 4.400 4.400 0 0 1-5.400-.800z"
        fill="var(--color-ivory)"
        stroke="var(--color-ink)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="5.6" cy="19" r="2" fill="var(--color-ivory)" stroke="var(--color-ink)" strokeWidth="1.5" />
      <circle cx="2.800" cy="22" r="1.200" fill="var(--color-ink)" />
      <g fill="var(--color-ink)">
        <circle cx="9" cy="10.500" r="1.200" />
        <circle cx="12.500" cy="10.500" r="1.200" />
        <circle cx="16" cy="10.500" r="1.200" />
      </g>
    </svg>
  );
}

/** Three dots that breathe; still for players who asked for less motion. */
export function TypingDots({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden className={`inline-flex items-center gap-0.5 ${className}`}>
      {[0, 180, 360].map((delay) => (
        <span key={delay} className="w-1.5 h-1.5 rounded-full bg-current motion-safe:animate-pulse" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  );
}
