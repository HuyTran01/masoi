import React from 'react';
import { Dices } from 'lucide-react';

/** The die inside a name box: one tap draws another village name. The box's parent is `relative`, its right padding 3rem. */
export const RollNameButton: React.FC<{ lang: 'vi' | 'en'; onRoll: () => void }> = ({ lang, onRoll }) => (
  <button
    type="button"
    data-testid="roll-name-btn"
    onClick={onRoll}
    aria-label={lang === 'vi' ? 'Bốc tên khác' : 'Draw another name'}
    className="absolute right-0 top-0 w-12 h-12 grid place-items-center text-fg-muted cursor-pointer"
  >
    <Dices className="w-5 h-5" aria-hidden />
  </button>
);
