import type { UITranslationSchema } from '../../utils/i18n';

interface ReturnToSeatButtonProps {
  t: UITranslationSchema;
  handleReturnToSeat: () => void;
}

export function ReturnToSeatButton({
  t,
  handleReturnToSeat,
}: ReturnToSeatButtonProps) {
  return (
    <div className="mx-auto mb-2 pointer-events-auto hidden lg:flex justify-center">
      <button
        type="button"
        data-testid="return-to-seat-btn"
        onClick={handleReturnToSeat}
        className="px-4 py-2 rounded-2xl bg-[#382313]/95 hover:bg-[#b84b10] border-2 border-[#f5b82e] text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-2xl transition-all active:scale-95 cursor-pointer"
      >
        <span>🪑</span>
        <span>{t.sitBackBtn}</span>
      </button>
    </div>
  );
}
