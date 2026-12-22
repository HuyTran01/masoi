import type { Language, Phase } from '../../types/game';

/** Short phase name, for the dial face and (on short screens) the board. */
export function dialLabel(phase: Phase, round: number, lang: Language): string {
  const vi = lang === 'vi';
  if (phase === 'night') return `${vi ? 'ĐÊM' : 'NIGHT'} ${round}`;
  if (phase === 'day_voting') return vi ? 'BỎ PHIẾU' : 'VOTE';
  return `${vi ? 'NGÀY' : 'DAY'} ${round}`;
}
