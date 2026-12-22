import { Crosshair } from 'lucide-react';
import type { getContextualInteractionPrompt } from '../../game/fpvCamera';
import type { Phase, Player } from '../../types/game';

interface FpvCrosshairProps {
  fpvPrompt: ReturnType<typeof getContextualInteractionPrompt> | null;
  aimedOwnSeat: boolean;
  isUserRoaming: boolean;
  handleReturnToSeat: () => void;
  aimedPlayer: Player | null;
  handleSelect3DPlayer: (playerId: string) => void;
  aimedCampfire: boolean;
  phase: Phase;
  handleVoteCampfireAbstain: () => void;
}

export function FpvCrosshair({
  fpvPrompt,
  aimedOwnSeat,
  isUserRoaming,
  handleReturnToSeat,
  aimedPlayer,
  handleSelect3DPlayer,
  aimedCampfire,
  phase,
  handleVoteCampfireAbstain,
}: FpvCrosshairProps) {
  return (
    <div
      data-testid="fpv-crosshair-hud"
      className="fixed inset-0 z-15 pointer-events-none flex flex-col items-center justify-center"
    >
      <div
        className={`relative flex items-center justify-center transition-transform duration-150 ${
          fpvPrompt?.canInteract ? 'scale-125' : 'scale-100 opacity-80'
        }`}
      >
        <Crosshair className={`w-6 h-6 ${fpvPrompt?.canInteract ? 'text-hoe' : 'text-ivory/75'}`} strokeWidth={2.5} />
        <span
          className={`absolute w-1.5 h-1.5 rounded-full ${
            fpvPrompt?.canInteract ? 'bg-hoe' : 'bg-ivory/80'
          }`}
        />
      </div>

      {fpvPrompt && (
        <button
          type="button"
          data-testid="fpv-interact-target-btn"
          disabled={!fpvPrompt.canInteract}
          onClick={() => {
            if (!fpvPrompt.canInteract) return;
            if (aimedOwnSeat && isUserRoaming) handleReturnToSeat();
            else if (aimedPlayer) handleSelect3DPlayer(aimedPlayer.id);
            else if (aimedCampfire && phase === 'day_voting') handleVoteCampfireAbstain();
          }}
          className={`ui-panel !bg-none mt-8 min-h-touch max-w-[90vw] px-3.5 py-1.5 flex flex-col items-center gap-0.5 ${
            fpvPrompt.canInteract ? 'pointer-events-auto !border-accent cursor-pointer' : 'pointer-events-none cursor-default'
          }`}
        >
          {/* the prompt text may carry an emoji marker; the crosshair already says "aim" */}
          <span className="text-body font-bold">{fpvPrompt.actionLabel}</span>
          <span className="hidden [@media(pointer:fine)]:block text-caption text-fg-muted">{fpvPrompt.detail}</span>
        </button>
      )}
    </div>
  );
}
