import { useEffect, useState } from 'react';
import { sound } from '../../utils/sound';

/** The narrator's line as one caption, only while the player has sound off (sound.onMutedLine). */
export function Subtitle() {
  const [line, setLine] = useState<{ text: string; bottom: number; at: number } | null>(null);
  useEffect(
    () =>
      sound.onMutedLine((text) => {
        // above whatever row of buttons is at the bottom right now
        const tops = [...document.querySelectorAll('[data-tour-id="bottom-dock"], [data-testid="gm-announcement-continue-btn"], [data-testid^="blindfold-"], [data-testid="toggle-notebook-btn"]')]
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.height > 0)
          .map((r) => r.top);
        const bottom = tops.length ? window.innerHeight - Math.min(...tops) + 8 : 16;
        setLine({ text, bottom: Math.min(bottom, window.innerHeight * 0.45), at: Date.now() });
      }),
    []
  );
  useEffect(() => {
    if (!line) return;
    // reading time, same range as the spoken line
    const id = window.setTimeout(() => setLine(null), Math.max(3500, Math.min(12000, line.text.length * 70)));
    return () => window.clearTimeout(id);
  }, [line]);
  if (!line) return null;
  return (
    <p
      key={line.at}
      role="status"
      data-testid="narrator-subtitle"
      className="fixed inset-x-3 z-[70] mx-auto w-fit max-w-[min(40rem,calc(100vw-1.5rem))] rounded-cut bg-ink/90 px-3 py-1.5 text-center text-[0.875rem] leading-snug text-ivory pointer-events-none animate-toast-in"
      style={{ bottom: line.bottom }}
    >
      {line.text}
    </p>
  );
}
