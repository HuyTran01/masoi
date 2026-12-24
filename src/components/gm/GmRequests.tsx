import { Check, CheckCheck, X } from 'lucide-react';
import type { Language } from '../../types/game';
import type { GMHostRequest } from '../../server/gmRooms';
import { Button, IconButton } from '../ui/Button';
import { ScrollCue } from '../ui/ScrollCue';

interface GmRequestsProps {
  lang: Language;
  requests: GMHostRequest[];
  onDecide: (ids: string[], accept: boolean) => void;
}

/** Who is asking to be let in: in the flow of the setup screen, never over it. One tap each way. */
export function GmRequests({ lang, requests, onDecide }: GmRequestsProps) {
  if (!requests.length) return null;
  const vi = lang === 'vi';
  // "Accept all" leaves out phones that stopped waiting: a closed tab must not be handed a seat unasked.
  const here = requests.filter((r) => !r.away);
  return (
    <section data-testid="gm-requests" aria-label={vi ? 'Đang xin vào' : 'Asking to join'} className="w-full max-w-md mx-auto space-y-1">
      {/* Three whole rows, two on a phone held sideways; more scroll under the arrow. */}
      <div className="flex flex-col max-h-[13rem] [@media(max-height:500px)]:max-h-[9.5rem]">
      <ScrollCue>
      <ul className="space-y-1">
        {requests.map((r) => (
          <li key={r.id} data-testid="gm-request-row" className="ui-panel !p-1 flex items-center gap-2">
            <span aria-hidden className={`w-8 text-center text-xl shrink-0 ${r.away ? 'opacity-40' : ''}`}>{r.avatar}</span>
            <span className="flex-1 min-w-0 text-left leading-tight">
              <span className="block font-bold truncate">{r.name}</span>
              {r.away && <span className="block text-caption text-fg-muted">{vi ? 'đã rời màn hình' : 'left the screen'}</span>}
            </span>
            <IconButton label={vi ? `Nhận ${r.name}` : `Let ${r.name} in`} data-testid="gm-request-accept" onClick={() => onDecide([r.id], true)}>
              <Check className="w-6 h-6 text-calm" strokeWidth={3} aria-hidden />
            </IconButton>
            <IconButton label={vi ? `Từ chối ${r.name}` : `Turn ${r.name} down`} data-testid="gm-request-decline" onClick={() => onDecide([r.id], false)}>
              <X className="w-6 h-6 text-danger" strokeWidth={3} aria-hidden />
            </IconButton>
          </li>
        ))}
      </ul>
      </ScrollCue>
      </div>
      {here.length > 1 && (
        <Button data-testid="gm-request-accept-all" onClick={() => onDecide(here.map((r) => r.id), true)} className="w-full">
          <CheckCheck className="w-5 h-5" aria-hidden />
          {vi ? `Nhận hết (${here.length})` : `Let all in (${here.length})`}
        </Button>
      )}
    </section>
  );
}
