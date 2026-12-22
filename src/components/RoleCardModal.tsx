import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Compass, EyeOff } from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { HUD } from '../utils/i18nHud';
import { ROLES } from '../game/roles';
import { sound } from '../utils/sound';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { CardBack } from './art/CardBack';
import { RoleArt } from './art/RoleArt';
import { FactionSeal } from './art/FactionSeal';
import { Button } from './ui/Button';

interface RoleCardModalProps {
  roleId: RoleId;
  playerName: string;
  isAlive: boolean;
  isMidMatch?: boolean;
  /** Elder only: bites left to survive. */
  elderLives?: number | null;
  lang: Language;
  onClose: () => void;
  onStartTour?: () => void;
}

/** One sentence per role: what to do. Short enough for two lines on the narrowest card (220px). */
export const ROLE_JOB: Record<RoleId, Record<Language, string>> = {
  villager: { vi: 'Tìm ra Sói rồi bỏ phiếu treo cổ.', en: 'Find the wolves and vote them out.' },
  werewolf: { vi: 'Mỗi đêm cùng bầy cắn một người.', en: 'Each night the pack bites one player.' },
  seer: { vi: 'Mỗi đêm soi xem một người có phải Sói.', en: 'Each night check one player for wolf.' },
  bodyguard: { vi: 'Mỗi đêm che một người khỏi Sói.', en: 'Each night shield one player from wolves.' },
  witch: { vi: 'Một bình cứu người, một bình độc.', en: 'One potion saves, one poisons.' },
  hunter: { vi: 'Chết trong đêm thì bắn người đã ghim.', en: 'Die at night and your mark is shot.' },
  cupid: { vi: 'Đêm đầu ghép hai người thành cặp đôi.', en: 'First night, bind two lovers.' },
  wolf_pup: { vi: 'Bạn chết thì đêm sau bầy cắn hai người.', en: 'When you die the pack bites twice.' },
  tanner: { vi: 'Lừa cả làng treo cổ bạn là bạn thắng.', en: 'Get yourself hanged and you win.' },
  elder: { vi: 'Sói phải cắn hai lần mới hạ được bạn.', en: 'Wolves must bite you twice.' },
  doppelganger: { vi: 'Đêm đầu chọn một người để thế vai.', en: 'First night, pick whose role to inherit.' },
  cursed: { vi: 'Bị Sói cắn thì bạn hóa Sói.', en: 'Bitten by wolves, you turn wolf.' },
  traitor: { vi: 'Che cho bầy Sói. Soi ra vẫn là Dân.', en: 'Cover the wolves. You read as villager.' },
};

const TEXT = {
  vi: {
    faceDownAria: 'Thẻ vai đang úp',
    tapToSee: 'Chạm lá bài để xem vai',
    tapToHide: 'Có người nhìn? Chạm lá bài để úp',
    dead: 'Đã ngã xuống',
    factions: { villager: 'Phe Dân', werewolf: 'Phe Sói', neutral: 'Phe riêng' },
    wakePassive: 'Không thức ban đêm',
    wakeNight1Only: 'Chỉ thức đêm đầu',
    wakeEveryNight: 'Thức mỗi đêm',
    tips: 'Mẹo chơi',
    hide: 'Úp thẻ',
    enter: 'Vào trận',
    close: 'Đóng',
    tour: 'Hướng dẫn chơi',
  },
  en: {
    faceDownAria: 'Face-down role card',
    tapToSee: 'Tap the card to see your role',
    tapToHide: 'Someone looking? Tap the card to hide',
    dead: 'Eliminated',
    factions: { villager: 'Village', werewolf: 'Wolves', neutral: 'On your own' },
    wakePassive: 'Sleeps every night',
    wakeNight1Only: 'Wakes the first night only',
    wakeEveryNight: 'Wakes every night',
    tips: 'Tips',
    hide: 'Hide card',
    enter: 'Play',
    close: 'Close',
    tour: 'How to play',
  },
} as const;

const FACTION_TONE = { villager: 'text-calm', werewolf: 'text-danger', neutral: 'text-accent' } as const;

/** The shared frame: 3:5, art 300x380 over a 300x120 paper block. Each screen adds only its height. */
export const CARD_FRAME = 'relative block shrink-0 aspect-[3/5] rounded-[5px] border-4 border-ink overflow-hidden transition-transform duration-200 ease-carve';
const CARD_BOX = `${CARD_FRAME} h-[clamp(18rem,100dvh-16rem,28rem)] [@media(max-height:500px)]:h-[min(366px,100dvh-1.5rem)] cursor-pointer`;

/** Face-up side of a role card; fills a `CARD_FRAME`. Never mount it on a face-down card. */
export const RoleCardFace: React.FC<{ roleId: RoleId; lang: Language; nameTestId?: string }> = ({ roleId, lang, nameTestId }) => {
  const t = TEXT[lang] || TEXT.en;
  const role = ROLES[roleId];
  // "Bán Sói (Kẻ Bị Nguyền)": the gloss takes its own line instead of being cut.
  const [, name, gloss] = /^(.*?)(\s*\(.*\))?$/.exec(role.name[lang] || role.name.vi)!;
  return (
    <span data-phase="day" className="absolute inset-0 flex flex-col bg-surface text-fg">
      <RoleArt role={roleId} className="block w-full aspect-[300/380] shrink-0" />
      <span className="flex-1 min-h-0 flex flex-col justify-center px-2.5 border-t-4 border-ink text-left">
        <span className="flex items-baseline justify-between gap-1.5 flex-wrap">
          <span data-testid={nameTestId} className="font-title text-[1.375rem] leading-[1.15] [@media(max-height:500px)]:text-[1.125rem]">
            {name}
          </span>
          <span className={`inline-flex items-center gap-1 text-caption font-bold whitespace-nowrap ${FACTION_TONE[role.faction]}`}>
            {/* The seal sits in the caption: on the picture it covered figures. */}
            <FactionSeal faction={role.faction} size={18} />
            {t.factions[role.faction]}
          </span>
        </span>
        {gloss && <span className="block text-caption font-bold leading-[1.2]">{gloss}</span>}
        <span className="block mt-0.5 text-[0.875rem] leading-[1.25] text-balance">{ROLE_JOB[roleId][lang]}</span>
      </span>
    </span>
  );
};

export const RoleCardModal: React.FC<RoleCardModalProps> = ({
  roleId,
  playerName,
  isAlive,
  isMidMatch = false,
  elderLives = null,
  lang,
  onClose,
  onStartTour,
}) => {
  // A new match deals the card face down; reopening it mid-match shows it at once.
  const [isUp, setIsUp] = useState(isMidMatch);
  const [turning, setTurning] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const t = TEXT[lang] || TEXT.en;
  const role = ROLES[roleId];

  let isFirstVisit = false;
  try {
    isFirstVisit = !localStorage.getItem('werewolf_3d_tour_done');
  } catch {
    isFirstVisit = false;
  }

  /** Covering is instant (someone is peeking); revealing turns the card. Same timing and sound for every role. */
  const flip = () => {
    if (turning) return;
    sound.playCardReveal();
    if (isUp) {
      setIsUp(false);
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setIsUp(true);
      return;
    }
    setTurning(true);
    timer.current = setTimeout(() => {
      setIsUp(true);
      setTurning(false);
    }, 200);
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-card-modal-title"
      data-testid="role-card-modal"
      data-phase="night"
      onClick={isMidMatch ? onClose : undefined}
      className={`fixed inset-0 z-50 flex overflow-y-auto p-3 pointer-events-auto text-fg ${isMidMatch ? 'bg-bg/[.92]' : 'bg-bg'}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="m-auto flex flex-col items-center gap-3 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-[auto_minmax(0,18rem)] [@media(max-height:500px)]:grid-rows-[1fr_auto_auto_1fr] [@media(max-height:500px)]:gap-x-6 [@media(max-height:500px)]:gap-y-2"
      >
        <header className="text-center [@media(max-height:500px)]:col-start-2 [@media(max-height:500px)]:row-start-2">
          <h2 id="role-card-modal-title" className="text-name text-fg">{playerName}</h2>
          {!isAlive && <p className="text-caption font-bold text-danger">{t.dead}</p>}
          <p className="text-caption text-fg-muted">{isUp ? t.tapToHide : t.tapToSee}</p>
          {/* only on a face-up card: the HUD button must not give the Elder away */}
          {isUp && elderLives !== null && (
            <p data-testid="role-card-elder-lives" className="text-caption font-bold text-accent first-letter:uppercase">{HUD[lang].elderLives(elderLives)}</p>
          )}
        </header>

        <button
          type="button"
          data-testid="role-card"
          data-face={isUp ? 'up' : 'down'}
          onClick={flip}
          aria-label={isUp ? undefined : t.faceDownAria}
          className={`${CARD_BOX} ${turning ? '[transform:rotateY(90deg)]' : ''} [@media(max-height:500px)]:col-start-1 [@media(max-height:500px)]:row-start-1 [@media(max-height:500px)]:row-span-4`}
        >
          {isUp ? (
            <RoleCardFace roleId={roleId} lang={lang} />
          ) : (
            <CardBack className="absolute inset-0 w-full h-full" />
          )}
        </button>

        <div className="flex flex-col items-center gap-1 w-[min(20rem,100%)] [@media(max-height:500px)]:col-start-2 [@media(max-height:500px)]:row-start-3 [@media(max-height:500px)]:w-full">
          {/* One primary per screen: it only turns vermilion once the card has been read. */}
          <Button
            variant={isUp && !isMidMatch ? 'primary' : 'secondary'}
            data-testid="role-card-enter-match-btn"
            onClick={onClose}
            disabled={!isUp && !isMidMatch}
            // Dealt face down: the card is the only thing to do. `invisible` keeps the layout still.
            className={`w-full ${isUp || isMidMatch ? '' : 'invisible'}`}
          >
            {isMidMatch ? t.close : t.enter}
          </Button>
          {isUp && (
            <>
              <Button variant="ghost" data-testid="role-card-hide-btn" onClick={flip} className="!min-h-11">
                <EyeOff className="w-4 h-4" aria-hidden />
                {t.hide}
              </Button>
              {/* Tips sit outside the card so the card never changes size. */}
              <details data-testid="role-card-tips" className="w-full group">
                <summary className="flex items-center justify-center gap-1.5 min-h-11 text-caption font-bold text-accent cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  {t.tips}
                  <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <div className="max-h-[30dvh] overflow-y-auto space-y-1.5 text-[0.875rem] leading-snug">
                  <p>{role.description[lang] || role.description.vi}</p>
                  <p className="text-fg-muted">{role.guideForNewbie[lang] || role.guideForNewbie.vi}</p>
                  <p className="text-fg-muted">
                    {role.wakeOrder === 0
                      ? t.wakePassive
                      : roleId === 'cupid' || roleId === 'doppelganger'
                        ? t.wakeNight1Only
                        : t.wakeEveryNight}
                  </p>
                  {isFirstVisit && onStartTour && (
                    <Button
                      variant="ghost"
                      data-testid="role-card-start-tour-btn"
                      onClick={() => {
                        sound.playCardFlip();
                        onStartTour();
                      }}
                      className="w-full"
                    >
                      <Compass className="w-4 h-4" aria-hidden />
                      {t.tour}
                    </Button>
                  )}
                </div>
              </details>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
