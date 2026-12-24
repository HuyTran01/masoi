import type { Language, Phase } from '../../types/game';
import type { OnlineGateView } from '../../server/onlineMatchEngine';

/** While an Online gate holds the table the server is still on the phase before: the gate names the moment. */
const GATE = {
  vi: { start: 'CHUẨN BỊ', night: 'HOÀNG HÔN', talk: 'BÌNH MINH' },
  en: { start: 'GET READY', night: 'DUSK', talk: 'DAWN' },
};

/** Short phase name, for the dial face and (on short screens) the board. */
export function dialLabel(phase: Phase, round: number, lang: Language, gate?: OnlineGateView['kind']): string {
  if (gate) return GATE[lang][gate];
  const vi = lang === 'vi';
  if (phase === 'night') return `${vi ? 'ĐÊM' : 'NIGHT'} ${round}`;
  if (phase === 'day_voting') return vi ? 'BỎ PHIẾU' : 'VOTE';
  return `${vi ? 'NGÀY' : 'DAY'} ${round}`;
}
