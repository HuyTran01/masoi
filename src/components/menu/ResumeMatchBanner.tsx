import type { Player } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';

interface ResumeMatchBannerProps {
  t: UITranslationSchema;
  round: number;
  players: Player[];
  handleResumeSavedMatch: () => void;
  handleDismissSavedMatch: () => void;
}

export function ResumeMatchBanner({
  t,
  round,
  players,
  handleResumeSavedMatch,
  handleDismissSavedMatch,
}: ResumeMatchBannerProps) {
  return (
    <div
      data-testid="resume-match-banner"
      className="flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-2xl agrou-wood-panel border-2 border-[#f4c062]/80 shadow-2xl"
    >
      <span className="text-xs font-bold text-[#ffebc2]">
        {`💾 ${t.roundStat} ${round} · ${players.filter((p) => p.isAlive).length}/${players.length} ${t.aliveStatus}`}
      </span>
      <button
        type="button"
        data-testid="resume-match-btn"
        onClick={handleResumeSavedMatch}
        className="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer shadow"
      >
        {t.resumeMatchBtn}
      </button>
      <button
        type="button"
        data-testid="dismiss-saved-match-btn"
        onClick={handleDismissSavedMatch}
        className="px-2.5 py-1 rounded-xl bg-[#2a1d14] hover:bg-[#3d2a1c] border border-[#6a4c32] text-[#d6be9c] text-xs font-bold cursor-pointer"
      >
        {t.dismissBtn}
      </button>
    </div>
  );
}
