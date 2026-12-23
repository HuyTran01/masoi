import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { Language } from '../types/game';
import { MENU_TEXT } from '../utils/i18nMenu';
import { sound } from '../utils/sound';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useBack } from '../hooks/useBack';
import { Button } from './ui/Button';

interface OnboardingTourModalProps {
  isOpen: boolean;
  lang: Language;
  onComplete: () => void;
}

export type SpotlightZone = 'action-console' | 'bottom-dock' | 'top-left';

/** Three steps: clock + board, picking a player, role card + chat. */
export const STEP_ZONES: SpotlightZone[] = ['action-console', 'bottom-dock', 'top-left'];

/** What each step circles. Step one covers the clock and the board together. */
const TARGETS: Record<SpotlightZone, string> = {
  'action-console': '[data-testid="moon-dial"], [data-tour-id="action-console"]',
  'bottom-dock': '[data-tour-id="seats"], [data-tour-id="action"]',
  'top-left': '[data-tour-id="top-left"]',
};
/** Lit as well, as one box, but the card is not placed against it: chat and notebook beside the seats. */
const ALSO_LIT: Partial<Record<SpotlightZone, string>> = {
  'top-left': ':has(+ [data-testid="toggle-notebook-btn"]), [data-testid="toggle-notebook-btn"]',
};
/** Clock and turn board: never left half under the card. */
const CLOCK_AND_BOARD = '[data-testid="moon-dial"], [data-tour-id="action-console"]';
const visibleRects = (selector: string) =>
  Array.from(document.querySelectorAll(selector))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);

const union = (rects: DOMRect[]) => {
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  return { left, top, width: Math.max(...rects.map((r) => r.right)) - left, height: Math.max(...rects.map((r) => r.bottom)) - top };
};

export interface SpotlightLayoutResult {
  top: number;
  left: number;
  width: number;
  height: number;
  cardTop: number;
  cardMaxHeight: number;
  placement: 'bottom' | 'top';
}

/**
 * Pure, deterministic layout engine that guarantees the onboarding dialog card
 * NEVER overlaps the bright spotlight focus window on any desktop or mobile viewport,
 * while tightly hugging real DOM rects and framing the 3D campfire arena cleanly.
 */
export function computeNonOverlappingTourLayout(
  vw: number,
  vh: number,
  zone: SpotlightZone,
  targetRect: { top: number; left: number; width: number; height: number } | null,
  measuredCardHeight: number = 220
): SpotlightLayoutResult {
  const isMobile = vw < 640;
  const pad = isMobile ? 3 : 4;
  const safeMargin = isMobile ? 10 : 16;
  const gapBetweenSpotAndCard = vh <= 500 ? 12 : isMobile ? 22 : 28;

  let sTop = 10;
  let sLeft = 10;
  let sWidth = 260;
  let sHeight = 56;

  if (targetRect && targetRect.width > 0 && targetRect.height > 0) {
    const left = Math.max(4, Math.round(targetRect.left - pad));
    const top = Math.max(4, Math.round(targetRect.top - pad));
    const right = Math.min(vw - 4, Math.round(targetRect.left + targetRect.width + pad));
    const bottom = Math.min(vh - 4, Math.round(targetRect.top + targetRect.height + pad));
    sTop = top;
    sLeft = left;
    sWidth = Math.max(54, right - left);
    sHeight = Math.max(32, bottom - top);
  } else {
    // Fallback geometry when DOM target isn't mounted yet
    if (zone === 'top-left') {
      sWidth = isMobile ? 150 : 280;
      sTop = 8;
      sLeft = 8;
      sHeight = isMobile ? 46 : 54;
    } else if (zone === 'action-console') {
      sWidth = Math.min(vw - 20, 512);
      sTop = isMobile ? 64 : 74;
      sLeft = Math.round((vw - sWidth) / 2);
      sHeight = isMobile ? 76 : 86;
    } else {
      // bottom-dock
      sWidth = Math.min(vw - 16, 1040);
      sHeight = isMobile ? 96 : 112;
      sTop = Math.max(180, vh - sHeight - 10);
      sLeft = Math.round((vw - sWidth) / 2);
    }
  }

  const sBottom = sTop + sHeight;
  const extraTopClearance = zone === 'bottom-dock' ? 32 : 0;
  const topGap = gapBetweenSpotAndCard + extraTopClearance;
  const spaceAbove = sTop - safeMargin - topGap;
  const spaceBelow = vh - sBottom - safeMargin - gapBetweenSpotAndCard;

  // Decide whether the dialog card belongs below or above the spotlight cutout
  const preferTop = zone === 'bottom-dock' || (spaceBelow < 185 && spaceAbove > spaceBelow);

  if (preferTop) {
    const cardMaxHeight = Math.max(130, Math.min(340, spaceAbove));
    const effectiveH = Math.min(Math.max(measuredCardHeight, 210), cardMaxHeight);
    const idealTop = sTop - effectiveH - topGap;
    return {
      top: sTop,
      left: sLeft,
      width: sWidth,
      height: sHeight,
      cardTop: Math.max(safeMargin, Math.round(idealTop)),
      cardMaxHeight: Math.round(cardMaxHeight),
      placement: 'top',
    };
  } else {
    const cardMaxHeight = Math.max(130, Math.min(340, spaceBelow));
    const effectiveH = Math.min(Math.max(measuredCardHeight, 210), cardMaxHeight);
    // The card sits right under the thing it describes.
    const minAllowedTop = sBottom + gapBetweenSpotAndCard;
    const cardTop = Math.max(minAllowedTop, Math.min(minAllowedTop, vh - effectiveH - safeMargin));
    return {
      top: sTop,
      left: sLeft,
      width: sWidth,
      height: sHeight,
      cardTop: Math.round(cardTop),
      cardMaxHeight: Math.round(cardMaxHeight),
      placement: 'bottom',
    };
  }
}

export const OnboardingTourModal: React.FC<OnboardingTourModalProps> = ({
  isOpen,
  lang,
  onComplete,
}) => {
  const [stepIdx, setStepIdx] = useState<number>(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<SpotlightLayoutResult>(() =>
    computeNonOverlappingTourLayout(
      typeof window !== 'undefined' ? window.innerWidth : 1366,
      typeof window !== 'undefined' ? window.innerHeight : 860,
      'action-console',
      null,
      230
    )
  );

  const activeStepIdx = isOpen ? stepIdx : 0;
  const zone = STEP_ZONES[activeStepIdx] || 'action-console';

  // false while the thing described is not on screen (e.g. the seats while blindfolded): veil only, card centred.
  const [holes, setHoles] = useState<{ left: number; top: number; width: number; height: number }[]>([]);
  const hasTarget = holes.length > 0;

  // Which corner each thing sits in on this screen, for the text of the last step.
  const [corners, setCorners] = useState<{ cards: [boolean, boolean]; tools: [boolean, boolean] }>({ cards: [true, true], tools: [false, false] });
  const [clockCovered, setClockCovered] = useState(false);

  const measure = useCallback(() => {
    const rects = visibleRects(TARGETS[zone]);
    const lit = ALSO_LIT[zone] ? visibleRects(ALSO_LIT[zone]) : [];
    const clock = visibleRects(CLOCK_AND_BOARD);
    // The last step talks about the corners, so its card also stays below the clock and board.
    const around = zone === 'top-left' ? [...rects, ...clock] : rects;
    const next = computeNonOverlappingTourLayout(
      window.innerWidth,
      window.innerHeight,
      zone,
      rects.length ? union(around) : null,
      cardRef.current ? Math.max(170, Math.ceil(cardRef.current.getBoundingClientRect().height)) : 200
    );
    const boxes = [...rects, ...(lit.length ? [union(lit)] : [])];
    const nextHoles = boxes.map((r) => ({ left: r.left - 4, top: r.top - 4, width: r.width + 8, height: r.height + 8 }));
    setHoles((prev) => (JSON.stringify(prev) === JSON.stringify(nextHoles) ? prev : nextHoles));
    setLayout((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));

    if (rects.length && lit.length) {
      const corner = (r: { left: number; top: number; width: number; height: number }): [boolean, boolean] => [
        r.top + r.height / 2 < window.innerHeight / 2,
        r.left + r.width / 2 < window.innerWidth / 2,
      ];
      const nextCorners = { cards: corner(union(rects)), tools: corner(union(lit)) };
      setCorners((prev) => (JSON.stringify(prev) === JSON.stringify(nextCorners) ? prev : nextCorners));
    }
    const card = cardRef.current?.getBoundingClientRect();
    setClockCovered(
      Boolean(card) && clock.some((r) => r.left < card!.right && r.right > card!.left && r.top < card!.bottom && r.bottom > card!.top)
    );
  }, [zone]);

  useEffect(() => {
    if (!isOpen) {
      setStepIdx(0);
    }
  }, [isOpen]);

  // The HUD mounts and moves on its own (night, blindfold, phase changes): re-measure while open.
  useLayoutEffect(() => {
    if (!isOpen) return;
    measure();
    const timer = window.setInterval(measure, 300);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [isOpen, measure]);

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, dialogRef);
  useBack(isOpen, onComplete);

  if (!isOpen) return null;

  const m = MENU_TEXT[lang];
  const [title, text] = m.tour[activeStepIdx] || m.tour[0];
  const description = text.replace('{cards}', m.corner(...corners.cards)).replace('{tools}', m.corner(...corners.tools));
  const isLast = activeStepIdx === m.tour.length - 1;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 860;

  const cardPositionStyle: React.CSSProperties = !hasTarget
    ? { top: '50%', translate: '-50% -50%', maxHeight: '90dvh' }
    : layout.placement === 'top'
      ? {
          bottom: `${Math.max(12, viewportH - layout.top + (zone === 'bottom-dock' ? 40 : 20))}px`,
          maxHeight: `${layout.cardMaxHeight}px`,
        }
      : {
          top: `${layout.cardTop}px`,
          maxHeight: `${layout.cardMaxHeight}px`,
        };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 pointer-events-auto select-none overflow-hidden"
      data-testid="onboarding-tour-modal"
      data-active-zone={zone}
    >
      {/* HUD text the tour is not describing is hidden, so the card never sits on half a sentence (tips can mount late). */}
      <style>{`[data-testid="hud-tip"], [data-testid="player-nameplate"]${zone !== 'action-console' && clockCovered ? `, ${CLOCK_AND_BOARD}` : ''} { visibility: hidden !important; }`}</style>
      {/* Veil with one cut-out per thing being described (step one has two: clock and board) */}
      <div
        aria-hidden
        className="fixed inset-0 pointer-events-none bg-bg/60"
        style={{
          clipPath: `path(evenodd, "M0 0H${window.innerWidth}V${window.innerHeight}H0Z ${holes
            .map((h) => `M${h.left} ${h.top}h${h.width}v${h.height}h${-h.width}Z`)
            .join(' ')}")`,
        }}
      />
      {holes.map((h, i) => (
        <div
          key={i}
          data-testid="onboarding-spotlight-box"
          data-spotlight-zone={zone}
          style={h}
          className="fixed box-border pointer-events-none rounded-cut border-4 border-accent"
        />
      ))}

      <div
        ref={cardRef}
        data-testid="onboarding-dialog-card"
        style={cardPositionStyle}
        className="ui-panel fixed left-1/2 -translate-x-1/2 z-10 w-[min(360px,calc(100vw-16px))] p-3 space-y-2 overflow-y-auto"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-title text-name leading-8 text-accent">{title}</h3>
          <span className="shrink-0 text-caption text-fg-muted" aria-label={m.tourStep(activeStepIdx + 1, m.tour.length)}>
            {activeStepIdx + 1}/{m.tour.length}
          </span>
        </div>
        <p className="text-body">{description}</p>
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            data-testid="tour-skip-btn"
            onClick={() => {
              sound.playCardFlip();
              onComplete();
            }}
          >
            {m.tourSkip}
          </Button>
          <Button
            variant="primary"
            data-cta
            data-testid={isLast ? 'tour-finish-btn' : 'tour-next-btn'}
            onClick={() => {
              sound.playCardFlip();
              if (isLast) onComplete();
              else setStepIdx((n) => n + 1);
            }}
            className="!min-h-[48px] min-w-[140px]"
          >
            {isLast ? m.tourDone : m.tourNext}
          </Button>
        </div>
      </div>
    </div>
  );
};
