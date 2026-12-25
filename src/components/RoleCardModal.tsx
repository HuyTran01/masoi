import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Compass } from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { HUD } from '../utils/i18nHud';
import { ROLES } from '../game/roles';
import { sound } from '../utils/sound';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useBack } from '../hooks/useBack';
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
  /** At night, on a card the player opened: when their own turn comes. Never on the sleeping screen. */
  nightTurn?: string | null;
  lang: Language;
  onClose: () => void;
  onStartTour?: () => void;
  /** Solo only: nobody sits beside the player, so the faction may have its own sound. */
  privateSound?: boolean;
}

/** One sentence per role: what to do. Short enough for two lines on the narrowest card (220px). */
export const ROLE_JOB: Record<RoleId, Record<Language, string>> = {
  villager: { vi: 'Tìm ra Sói rồi bỏ phiếu treo cổ.', en: 'Find the wolves and vote them out.' },
  werewolf: { vi: 'Mỗi đêm cùng bầy cắn một người.', en: 'Each night the pack bites one player.' },
  seer: { vi: 'Mỗi đêm soi một người có phải Sói không.', en: 'Each night check one player for wolf.' },
  bodyguard: { vi: 'Mỗi đêm che một người khỏi Sói.', en: 'Each night shield one player from wolves.' },
  witch: { vi: 'Một bình cứu người, một bình độc.', en: 'One potion saves, one poisons.' },
  hunter: { vi: 'Chết trong đêm thì bắn người đã ghim.', en: 'Die at night and your mark is shot.' },
  cupid: { vi: 'Đêm đầu ghép hai người thành cặp đôi.', en: 'First night, bind two lovers.' },
  wolf_pup: { vi: 'Bạn chết thì đêm sau bầy cắn hai người.', en: 'When you die the pack bites twice.' },
  tanner: { vi: 'Lừa cả làng treo cổ bạn là bạn thắng.', en: 'Get yourself hanged and you win.' },
  elder: { vi: 'Sói phải cắn hai lần mới hạ được bạn.', en: 'Wolves must bite you twice.' },
  doppelganger: { vi: 'Đêm đầu chọn một người, họ chết thì thế vai.', en: 'Pick a player. When they die, take their role.' },
  cursed: { vi: 'Bị Sói cắn thì bạn hóa Sói.', en: 'Bitten by wolves, you turn wolf.' },
  traitor: { vi: 'Che cho bầy Sói dù không biết là ai. Soi ra là Dân.', en: "Cover wolves you can't see. You read as a villager." },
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
    enter: 'Play',
    close: 'Close',
    tour: 'How to play',
  },
} as const;

const FACTION_TONE = { villager: 'text-calm', werewolf: 'text-danger', neutral: 'text-accent' } as const;

/** The shared frame: 3:5, art 300x380 over a 300x120 paper block. Each screen adds only its height. */
export const CARD_FRAME = 'relative block shrink-0 aspect-[3/5] rounded-[5px] border-4 border-ink overflow-hidden transition-transform duration-200 ease-carve [container-type:inline-size]';
// The deal is the climax: as tall as the screen allows (about 80%), limited by the width on phones.
const CARD_BOX = `${CARD_FRAME} h-[min(80dvh,100dvh-10.5rem,166.6vw-2.5rem)] [@media(max-height:500px)]:h-[calc(100dvh-1.5rem)] cursor-pointer`;

/** The sân đình at night: flat shapes, the same for every role, nothing from the live 3D scene. */
const Courtyard = () => (
  <svg aria-hidden viewBox="0 0 1200 800" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 w-full h-full pointer-events-none">
    <circle cx="1040" cy="150" r="74" className="fill-son" opacity=".28" />
    <g className="fill-wood" opacity=".42">
      {/* roof with the upturned đao đình corners */}
      <path d="M150 292C190 334 244 334 300 324Q384 298 420 236Q600 190 780 236Q816 298 900 324C956 334 1010 334 1050 292C1046 338 1012 356 960 358H240C188 356 154 338 150 292Z" />
      <path d="M470 222Q600 160 730 222Z" />
      {[300, 430, 560, 640, 770, 900].map((x) => (
        <path key={x} d={`M${x - 13} 352h26v268h-26z`} />
      ))}
      <path d="M240 620h720v26H240z" />
    </g>
    <g className="stroke-wood" strokeWidth="3" opacity=".5">
      {[668, 704, 752].map((y) => (
        <path key={y} d={`M0 ${y}H1200`} />
      ))}
      {[-3, -2, -1, 0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${600 + i * 70} 646L${600 + i * 220} 800`} />
      ))}
    </g>
  </svg>
);

const EMBER = 'color-mix(in srgb, var(--color-hoe) 55%, var(--color-son))';
const FIRELIGHT = `radial-gradient(closest-side, ${EMBER} 48%, color-mix(in srgb, ${EMBER} 55%, transparent) 68%, color-mix(in srgb, ${EMBER} 18%, transparent) 85%, transparent)`;
/** Start points (% of the card box), just outside its two sides. */
const EMBERS = [[-6, 82], [-11, 58], [-4, 34], [-9, 12], [104, 76], [109, 49], [103, 27], [107, 6]] as const;

const FACTION_STING = { villager: () => sound.playPhaseMo(), werewolf: () => sound.playWolfHowl(), neutral: () => sound.playMysticChime() };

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
          <span data-testid={nameTestId} className="font-title text-[clamp(1.125rem,7cqw,1.875rem)] leading-[1.15]">
            {name}
          </span>
          <span className={`inline-flex items-center gap-1 text-[clamp(0.8125rem,4.6cqw,1.1875rem)] font-bold whitespace-nowrap ${FACTION_TONE[role.faction]}`}>
            {/* The seal sits in the caption: on the picture it covered figures. */}
            <FactionSeal faction={role.faction} size={18} />
            {t.factions[role.faction]}
          </span>
        </span>
        {gloss && <span className="block text-[clamp(0.8125rem,4.6cqw,1.1875rem)] font-bold leading-[1.2]">{gloss}</span>}
        <span className="block mt-0.5 text-[clamp(0.875rem,5.4cqw,1.375rem)] leading-[1.25] text-balance">{ROLE_JOB[roleId][lang]}</span>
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
  nightTurn = null,
  lang,
  onClose,
  onStartTour,
  privateSound = false,
}) => {
  // A new match deals the card face down; reopening it mid-match shows it at once.
  const [isUp, setIsUp] = useState(isMidMatch);
  const [turning, setTurning] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const cardRef = useRef<HTMLButtonElement>(null);
  const sweepRef = useRef<HTMLSpanElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const embersRef = useRef<HTMLSpanElement>(null);
  const sweep = useRef(false);
  const t = TEXT[lang] || TEXT.en;
  const role = ROLES[roleId];

  // Light crosses the face once, right after it turns up.
  useEffect(() => {
    if (!isUp || !sweep.current) return;
    sweep.current = false;
    // Firelight flares behind the card as the face lands, settles, then flickers a few beats (never an endless loop).
    Array.from(embersRef.current?.children ?? []).forEach((el, i) =>
      (el as HTMLElement).animate?.(
        [
          { transform: 'translate(0,0) scale(1)', opacity: 0 },
          { opacity: 1, offset: 0.15 },
          { transform: `translate(${i % 2 ? 14 : -14}px,${-110 - (i % 4) * 26}px) scale(.3)`, opacity: 0 },
        ],
        { duration: 1100 + (i % 3) * 260, delay: i * 70, easing: 'ease-out' },
      ),
    );
    glowRef.current?.animate?.(
      [{ transform: 'scale(.8)', opacity: 0.4 }, { transform: 'scale(1.18)', opacity: 1, offset: 0.3 }, { transform: 'scale(1)', opacity: 1 }],
      { duration: 900, easing: 'ease-out' },
    );
    glowRef.current?.animate?.(
      [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.04)', opacity: 0.85, offset: 0.35 }, { transform: 'scale(.98)', opacity: 0.7, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }],
      { delay: 900, duration: 760, iterations: 7 },
    );
    sweepRef.current?.animate?.(
      [
        { transform: 'translateX(-160%) skewX(-18deg)', opacity: 0.55 },
        { transform: 'translateX(420%) skewX(-18deg)', opacity: 0.2 },
      ],
      { duration: 620, easing: 'cubic-bezier(.3,0,.1,1)' },
    );
  }, [isUp]);

  let isFirstVisit = false;
  try {
    isFirstVisit = !localStorage.getItem('werewolf_3d_tour_done');
  } catch {
    isFirstVisit = false;
  }

  /** Covering is instant (someone is peeking); revealing lifts and turns the card. Same motion for every role. */
  const flip = () => {
    if (turning) return;
    sound.playCardReveal();
    if (isUp) {
      setIsUp(false);
      return;
    }
    if (privateSound) timers.current.push(setTimeout(FACTION_STING[role.faction], 420));
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setIsUp(true);
      return;
    }
    setTurning(true);
    const rest = 'perspective(1100px) translateY(0) scale(1) rotateY(0deg)';
    cardRef.current?.animate?.(
      [
        { transform: rest, easing: 'cubic-bezier(.3,0,.7,.4)' },
        { transform: 'perspective(1100px) translateY(-22px) scale(1.05) rotateY(90deg)', offset: 0.5, easing: 'cubic-bezier(.2,.6,.1,1)' },
        { transform: rest },
      ],
      { duration: 480 },
    );
    timers.current.push(
      setTimeout(() => {
        sweep.current = true;
        setIsUp(true);
        setTurning(false);
      }, 240),
    );
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef);
  useBack(true, onClose);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-card-modal-title"
      data-testid="role-card-modal"
      data-phase="night"
      onClick={isMidMatch ? onClose : undefined}
      className={`fixed inset-0 z-50 flex overflow-y-auto p-3 pointer-events-auto text-fg ${isMidMatch ? 'bg-bg/[.92]' : 'bg-bg transition-opacity duration-[260ms] starting:opacity-0 motion-reduce:transition-none'} overflow-x-hidden`}
    >
      {!isMidMatch && <Courtyard />}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative m-auto flex flex-col items-center gap-2 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-[auto_minmax(0,18rem)] [@media(max-height:500px)]:grid-rows-[1fr_auto_auto_1fr] [@media(max-height:500px)]:gap-x-6"
      >
        <header className="text-center [@media(max-height:500px)]:col-start-2 [@media(max-height:500px)]:row-start-2">
          <h2 id="role-card-modal-title" className="sr-only">{playerName}</h2>
          {!isAlive && <p className="text-caption font-bold text-danger">{t.dead}</p>}
          <p className={isUp ? 'text-body text-fg' : 'text-lead font-bold text-fg'}>{isUp ? t.tapToHide : t.tapToSee}</p>
          {isUp && nightTurn && <p data-testid="role-card-night-turn" className="text-caption font-bold text-accent">{nightTurn}</p>}
          {/* only on a face-up card: the HUD button must not give the Elder away */}
          {isUp && elderLives !== null && (
            <p data-testid="role-card-elder-lives" className="text-caption font-bold text-accent first-letter:uppercase">{HUD[lang].elderLives(elderLives)}</p>
          )}
        </header>

        {/* Dealt from above while the yard fades in (CSS only; clickable at once). Same for every role. */}
        <div className={`relative [@media(max-height:500px)]:col-start-1 [@media(max-height:500px)]:row-start-1 [@media(max-height:500px)]:row-span-4 ${isMidMatch ? '' : 'transition-transform duration-[260ms] ease-carve starting:-translate-y-8 motion-reduce:transition-none'}`}>
          {/* Firelight behind the card only: brightest at its edge, fading to nothing; the same for every role. */}
          <span
            ref={glowRef}
            aria-hidden
            data-testid="role-card-glow"
            style={{ background: FIRELIGHT }}
            className={`absolute -inset-x-[35%] -inset-y-[14%] pointer-events-none ${isUp ? 'opacity-100' : 'opacity-40'}`}
          />
          {/* Embers rise once when the card turns up. */}
          <span ref={embersRef} aria-hidden className="absolute inset-0 pointer-events-none">
            {EMBERS.map(([left, top]) => (
              <span key={`${left}-${top}`} style={{ left: `${left}%`, top: `${top}%` }} className="absolute w-1.5 h-1.5 rounded-full bg-hoe opacity-0" />
            ))}
          </span>
          <button
            ref={cardRef}
            type="button"
            data-testid="role-card"
            data-face={isUp ? 'up' : 'down'}
            onClick={flip}
            aria-label={isUp ? undefined : t.faceDownAria}
            className={`${CARD_BOX}`}
          >
            {isUp ? (
              <>
                <RoleCardFace roleId={roleId} lang={lang} />
                <span ref={sweepRef} aria-hidden className="absolute inset-y-0 left-0 w-1/3 bg-ivory opacity-0 pointer-events-none" />
              </>
            ) : (
              <CardBack className="absolute inset-0 w-full h-full" />
            )}
          </button>
        </div>

        <div className="flex flex-col items-center gap-1 mt-2 w-[min(20rem,100%)] [@media(max-height:500px)]:col-start-2 [@media(max-height:500px)]:row-start-3 [@media(max-height:500px)]:w-full">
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
