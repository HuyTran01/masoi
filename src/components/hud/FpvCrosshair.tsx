/** The middle of the screen belongs to the village: only a small dot for mouse aim, gold over something a click does. */
export function FpvCrosshair({ can }: { can: boolean }) {
  return (
    <div data-testid="fpv-crosshair-hud" className="fixed inset-0 z-15 pointer-events-none flex items-center justify-center [@media(pointer:coarse)]:hidden">
      <span className={`w-1.5 h-1.5 rounded-full border border-ink ${can ? 'bg-hoe scale-150' : 'bg-ivory/70'}`} />
    </div>
  );
}
