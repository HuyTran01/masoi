import { Ghost, Loader2, Mic } from 'lucide-react';
import { HUD } from '../../utils/i18nHud';
import type { Language } from '../../types/game';
import { IconButton } from '../ui/Button';
import { RoleEmblem } from '../icons/RoleEmblems';
import type { VoicePlan } from '../../game/agrouMechanics';

/** Who the mic speaks to, on the corner of a mic button. The village, which is everyone's, carries no mark. */
export function MicAudienceMark({ audience }: { audience: VoicePlan['audience'] }) {
  if (audience !== 'wolf' && audience !== 'ghost') return null;
  return (
    <span data-testid="mic-audience" data-audience={audience} aria-hidden className="pointer-events-none absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border border-ink bg-surface">
      {audience === 'wolf' ? <RoleEmblem roleId="werewolf" size={16} /> : <Ghost className="h-3.5 w-3.5 text-calm" strokeWidth={2.5} />}
    </span>
  );
}

/**
 * Shown while the mic is open and the dock's own mic is covered (blindfold, announcement, film, result, modal).
 * One tap mutes. It carries the same mark as the dock's mic: an open mic always says who hears it.
 */
export function MicLiveButton({ lang, audience, connecting, onMute }: { lang: Language; audience: VoicePlan['audience']; connecting?: boolean; onMute: () => void }) {
  return (
    <IconButton
      label={HUD[lang].micOff}
      data-testid="hud-mic-live-btn"
      aria-pressed
      aria-busy={connecting || undefined}
      onClick={onMute}
      className="fixed left-2 top-[66px] z-[70] !w-11 !h-11 !min-w-[44px] !min-h-[44px] !p-0 pointer-events-auto mt-[env(safe-area-inset-top)]"
    >
      {connecting ? (
        <Loader2 className="w-6 h-6 motion-safe:animate-spin" strokeWidth={2.5} aria-hidden />
      ) : (
        <Mic className="w-6 h-6 motion-safe:animate-pulse" strokeWidth={2.5} aria-hidden />
      )}
      <MicAudienceMark audience={audience} />
    </IconButton>
  );
}
