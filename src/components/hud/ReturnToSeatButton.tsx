import { Armchair } from 'lucide-react';
import type { UITranslationSchema } from '../../utils/i18n';
import { Button } from '../ui/Button';

interface ReturnToSeatButtonProps {
  t: UITranslationSchema;
  handleReturnToSeat: () => void;
}

export function ReturnToSeatButton({
  t,
  handleReturnToSeat,
}: ReturnToSeatButtonProps) {
  return (
    <div className="mx-auto pointer-events-auto hidden lg:flex justify-center">
      <Button data-testid="return-to-seat-btn" onClick={handleReturnToSeat}>
        <Armchair className="w-5 h-5" aria-hidden />
        <span>{t.sitBackBtn}</span>
      </Button>
    </div>
  );
}
