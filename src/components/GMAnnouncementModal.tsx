import React, { useEffect, useRef, useState } from 'react';
import { ChevronsDown, Crown, Moon, Sun, Volume2 } from 'lucide-react';
import { GMAnnouncementData } from '../game/autoGM';
import { CAMPFIRE_ABSTAIN_ID } from '../game/agrouMechanics';
import { Language, Player } from '../types/game';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { tagMe } from '../utils/tagMe';
import { UI_TEXT } from '../utils/i18n';
import { PlayerPortrait } from './PlayerPortrait';
import { Button, IconButton } from './ui/Button';
import { Seal } from './ui/Seal';

interface GMAnnouncementModalProps {
  announcement: GMAnnouncementData;
  lang: Language;
  isMuted: boolean;
  mayorId?: string | null;
  /** Portraits follow each seat's outfit. */
  players?: Player[];
  /** The reader's own name, so it can be marked in the news. */
  myName?: string;
  /** The match is decided: the button leads to the result screen. */
  isMatchOver?: boolean;
  /** A public death is still playing behind: the poster is laid out but unseen and untouchable. */
  held?: boolean;
  /** The table or the night waits for this reader's press: never fold by itself. */
  keepOpen?: boolean;
  onReplayVoice: () => void;
  onContinue: () => void;
}

const AUTO_COLLAPSE_MS = 8000;
/** After this a talking narrator or a resting pointer no longer holds the sheet: both can stick with nobody there. */
const HOLD_MAX_MS = 30_000;

const TEXT = {
  vi: {
    quiet: 'Đêm qua bình yên',
    one: (name: string) => `Đêm qua ${name} đã chết`,
    many: (n: number) => `Đêm qua ${n} người đã chết`,
    left: (alive: number, total: number) => `Còn ${alive} trong ${total} người`,
    discuss: 'Bàn chuyện',
    sleep: 'Vào đêm',
    next: 'Tiếp tục',
    result: 'Xem kết quả',
  },
  en: {
    quiet: 'A quiet night',
    one: (name: string) => `${name} died last night`,
    many: (n: number) => `${n} died last night`,
    left: (alive: number, total: number) => `${alive} of ${total} remain`,
    discuss: 'Talk it over',
    sleep: 'Go to sleep',
    next: 'Continue',
    result: 'See result',
  },
} as const;

/**
 * Dawn / dusk news as a poster from the bottom edge: the village stays visible, one big line, and it folds itself away
 * (reopened from the day bar). Public facts only; anything private is what `announcement.privateNotice` already holds.
 */
export const GMAnnouncementModal: React.FC<GMAnnouncementModalProps> = ({
  announcement,
  lang,
  isMuted,
  mayorId = null,
  players = [],
  myName,
  isMatchOver = false,
  held = false,
  keepOpen: waited = false,
  onReplayVoice,
  onContinue,
}) => {
  const t = UI_TEXT[lang];
  const tx = TEXT[lang] || TEXT.en;
  const isDawn = announcement.kind === 'dawn';
  const { victims } = announcement;
  const mine = (text: string) => tagMe(text, myName, lang, players.map((p) => p.name));
  const headline = !isDawn
    // the tally under it counts the votes: the title does not say the number again
    ? mine(announcement.headline).replace(announcement.voteBreakdown?.length ? / (với|with) \d+ (phiếu|votes?)/i : '', '')
    : victims.length === 0
      ? tx.quiet
      : victims.length === 1
        ? tx.one(mine(victims[0].name).replace(/ /g, '\u00a0')) // keep the name on one line
        : tx.many(victims.length);
  const cta = isMatchOver ? tx.result : announcement.isHumanDead ? tx.next : isDawn ? tx.discuss : tx.sleep;

  // Folds away by itself unless somebody waits for this press, the reader is on it, the narrator is still talking,
  // or there is a private message.
  const busy = useRef({ hover: false, focus: false });
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(!held, panelRef, { yieldToTyping: true });
  // Leaves as it came (art bible 5.4: in 260 ms, out 180 ms); a second tap jumps to the end.
  const leaving = useRef(false);
  const shownId = useRef(announcement.id);
  shownId.current = announcement.id;
  const leave = () => {
    const el = panelRef.current;
    if (leaving.current || !el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return onContinue();
    leaving.current = true;
    const out = el.animate([{ transform: 'translateY(110%)' }], { duration: 180, easing: 'cubic-bezier(.3,0,.1,1)', fill: 'forwards' });
    const id = announcement.id;
    out.onfinish = () => {
      // News that came while this one slid out (same node, or this node already gone) is not what was closed.
      if (el.isConnected && shownId.current === id) onContinue();
      // The same node may show the next announcement: let it slide in from a clean state.
      out.cancel();
      leaving.current = false;
    };
  };
  const onContinueRef = useRef(leave);
  onContinueRef.current = leave;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const checkMore = () => {
    const el = scrollRef.current;
    // only the bottom padding left (20 px) is not "more"
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 24);
  };
  useEffect(() => {
    checkMore();
    if (!scrollRef.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(checkMore);
    ro.observe(scrollRef.current);
    return () => ro.disconnect();
  }, [announcement.id]);

  const keepOpen = waited || Boolean(announcement.privateNotice);
  useEffect(() => {
    if (keepOpen || held) return;
    let idle = 0;
    let open = 0;
    const id = setInterval(() => {
      open += 500;
      const speaking = typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis.speaking;
      // A key pressed in it, or a tab nobody is looking at, still holds it.
      const waiting = busy.current.focus || document.hidden || (open < HOLD_MAX_MS && (busy.current.hover || speaking));
      idle = waiting ? Math.min(idle, AUTO_COLLAPSE_MS / 2) : idle + 500;
      if (idle >= AUTO_COLLAPSE_MS) {
        clearInterval(id);
        onContinueRef.current();
      }
    }, 500);
    return () => clearInterval(id);
  }, [announcement.id, keepOpen, held]);

  const portrait = (v: { id: string; seatNumber: number }, size: number) => (
    <PlayerPortrait seat={v.seatNumber - 1} avatar={players.find((p) => p.id === v.id)} alive={false} size={size} className="shrink-0 rounded-cut border-2 border-ink" />
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gm-announcement-headline"
      data-testid="gm-announcement-overlay"
      data-kind={announcement.kind}
      data-news
      className="fixed inset-0 z-45 flex items-end justify-center p-2 sm:p-4 [@media(max-height:500px)]:p-1.5 pointer-events-auto"
    >
      <div
        ref={panelRef}
        onPointerEnter={(e) => (busy.current.hover = e.pointerType === 'mouse')}
        onPointerLeave={() => (busy.current.hover = false)}
        // Not onFocus: the trap focuses a button by itself.
        onKeyDown={() => (busy.current.focus = true)}
        onBlur={() => (busy.current.focus = false)}
        className={`ui-panel ${held ? 'invisible' : 'animate-sheet-up'} flex flex-col w-full max-w-[35rem] ${isDawn ? 'max-h-[60dvh]' : 'max-h-[62dvh] [@media(max-height:699px)]:!max-h-[80dvh]'} [@media(max-height:500px)]:!max-h-[96dvh] [@media(max-height:500px)]:!max-w-[44rem] pb-[env(safe-area-inset-bottom)]`}
      >
        {/* the soft bottom edge says "there is more" when the tally does not fit */}
        <div ref={scrollRef} onScroll={checkMore} className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-5 space-y-2 [@media(max-height:500px)]:pt-2 [@media(max-height:500px)]:space-y-1 [mask-image:linear-gradient(to_bottom,#000_calc(100%-1.25rem),transparent)]">
          <div className="flex items-center gap-3">
            {victims.length === 1 ? (
              portrait(victims[0], 48)
            ) : isDawn ? (
              <Sun className="w-8 h-8 shrink-0 text-accent" aria-hidden />
            ) : (
              <Moon className="w-8 h-8 shrink-0 text-accent" aria-hidden />
            )}
            <div className="flex-1 min-w-0">
              <h2
                id="gm-announcement-headline"
                data-testid="gm-announcement-headline"
                className="font-title text-[1.375rem] sm:text-[1.625rem] leading-[1.15] text-balance"
              >
                {headline}
              </h2>
              <p className="text-caption text-fg-muted tabular-nums">{tx.left(announcement.aliveCount, announcement.totalCount)}</p>
            </div>
            <IconButton data-testid="gm-announcement-replay-voice-btn" label={t.replayVoice} onClick={onReplayVoice} disabled={isMuted}>
              <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            </IconButton>
          </div>

          {victims.length > 1 && (
            <ul data-testid="gm-announcement-victims" className="flex flex-wrap justify-center gap-3">
              {victims.map((v) => (
                <li key={v.id} data-testid={`gm-victim-card-${v.id}`} className="flex flex-col items-center w-16 text-center">
                  {portrait(v, 48)}
                  <span className="text-[12px] font-bold leading-tight break-words">{mine(v.name)}</span>
                </li>
              ))}
            </ul>
          )}

          {announcement.publicEvents.length > 0 && (
            <div data-testid="gm-announcement-public-events" className="space-y-1 border-l-4 border-accent pl-2">
              {announcement.publicEvents.map((ev, i) => (
                <p key={i} className="text-[0.875rem] font-bold leading-snug">
                  {mine(ev.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ''))}
                </p>
              ))}
            </div>
          )}

          {announcement.privateNotice && (
            <div data-testid="gm-announcement-private-notice" className={`rounded-cut border-2 px-3 py-2 ${announcement.isHumanDead ? 'border-calm' : 'border-accent'}`}>
              <p className="text-caption font-bold text-accent">{t.privateGmNotice}</p>
              <p className="text-[0.875rem] whitespace-pre-line leading-snug">
                {announcement.privateNotice.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/gmu, '')}
              </p>
            </div>
          )}

          {!isDawn && announcement.voteBreakdown && announcement.voteBreakdown.length > 0 && (
            <ul data-testid="gm-announcement-vote-tally" aria-label={t.voteLabel} className="divide-y divide-edge lg:grid lg:grid-cols-2 lg:gap-x-4 lg:[&>li:nth-child(even)]:border-l lg:[&>li:nth-child(even)]:border-edge lg:[&>li:nth-child(even)]:pl-4 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-x-4">
              {announcement.voteBreakdown.map((entry) => {
                const abstain = entry.playerId === CAMPFIRE_ABSTAIN_ID;
                const crownedId = announcement.votingMayorId === undefined ? mayorId : announcement.votingMayorId;
                return (
                  <li key={entry.playerId} data-testid={`gm-vote-tally-row-${entry.playerId}`} className="flex items-center gap-2 py-1.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-[0.875rem] font-bold leading-tight break-words">{abstain ? t.campfireAbstain : mine(entry.name)}</p>
                      {entry.voters && entry.voters.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                          {entry.voters.map((v) => {
                            const mayor = Boolean(crownedId && v.id === crownedId);
                            return (
                              <span key={v.id} className="inline-flex items-center" title={`${v.name}${mayor ? ' (x2)' : ''}`}>
                                <Seal size={24} label={`#${v.seatNumber} ${v.name}${mayor ? ' x2' : ''}`}>
                                  <span className="text-[12px]">{v.seatNumber}</span>
                                </Seal>
                                {mayor && (
                                  <span className="ml-0.5 inline-flex items-center text-[12px] font-bold text-accent">
                                    <Crown className="w-3.5 h-3.5" aria-hidden />x2
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 text-[0.875rem] font-bold tabular-nums">
                      {entry.votes} {t.votesUnit(entry.votes)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {more && (
          <ChevronsDown data-testid="gm-announcement-more" className="shrink-0 self-center w-5 h-5 text-accent" strokeWidth={3} aria-hidden />
        )}
        <div data-subtitle-slot className="shrink-0 px-4 pb-3 [@media(max-height:500px)]:pb-2 flex flex-wrap justify-center">
          <Button
            variant="primary"
            data-testid="gm-announcement-continue-btn"
            onClick={leave}
            className="w-full max-w-[20rem] [@media(max-height:500px)]:!min-h-11"
          >
            {cta}
          </Button>
        </div>
      </div>
    </div>
  );
};
