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
        <Crosshair
          className={`w-6 h-6 ${
            fpvPrompt?.canInteract
              ? fpvPrompt.tone === 'vote'
                ? 'text-rose-400 drop-shadow-[0_0_8px_rgba(244,63,94,0.9)]'
                : fpvPrompt.tone === 'night'
                ? 'text-purple-400 drop-shadow-[0_0_8px_rgba(192,132,252,0.9)]'
                : fpvPrompt.tone === 'prop'
                ? 'text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                : 'text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.9)]'
              : 'text-sky-200/75'
          }`}
        />
        <span
          className={`absolute w-1.5 h-1.5 rounded-full ${
            fpvPrompt?.canInteract ? 'bg-amber-300' : 'bg-white/80'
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
          className={`mt-8 px-3.5 py-1.5 rounded-2xl border shadow-2xl flex flex-col items-center gap-0.5 transition-all max-w-[90vw] ${
            !fpvPrompt.canInteract
              ? 'pointer-events-none bg-[#090d18]/90 border-slate-600/80 text-slate-300 cursor-default'
              : fpvPrompt.tone === 'vote'
              ? 'pointer-events-auto bg-[#2a0c12]/95 border-rose-400 text-rose-100 hover:bg-rose-600 hover:text-white cursor-pointer'
              : fpvPrompt.tone === 'night'
              ? 'pointer-events-auto bg-[#1c102e]/95 border-purple-400 text-purple-100 hover:bg-purple-600 hover:text-white cursor-pointer'
              : fpvPrompt.tone === 'prop'
              ? 'pointer-events-auto bg-[#0c261b]/95 border-emerald-400 text-emerald-100 hover:bg-emerald-600 hover:text-white cursor-pointer'
              : 'pointer-events-auto bg-[#22150a]/95 border-amber-400 text-amber-100 hover:bg-amber-500 hover:text-slate-950 cursor-pointer'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <span>{fpvPrompt.icon}</span>
            <span>{fpvPrompt.actionLabel}</span>
          </div>
          <span className="hidden [@media(pointer:fine)]:block text-[10px] font-mono opacity-90">{fpvPrompt.detail}</span>
        </button>
      )}
    </div>
  );
}
