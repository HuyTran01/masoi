import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ChevronsUp, CornerDownLeft, RotateCcw } from 'lucide-react';
import { Language } from '../types/game';

interface VirtualThumbstickProps {
  lang: Language;
  isAlive: boolean;
  showLivingActions: boolean;
  onMoveVector: (vec: { x: number; z: number }) => void;
  onJump: () => void;
  onReturnToSeat: () => void;
  /** Living players only see "return to seat" once they have left it. */
  isRoaming: boolean;
  onGhostVerticalRate: (rate: -1 | 0 | 1) => void;
}

const MAX_RADIUS = 28;
const DEADZONE = 0.08;

/**
 * Football-style 360-degree analog virtual thumbstick for mobile/touch (< lg).
 * Zero-lag DOM transform updates on the inner puck while emitting normalized XZ vectors.
 */
export const VirtualThumbstick: React.FC<VirtualThumbstickProps> = ({
  lang,
  isAlive,
  showLivingActions,
  onMoveVector,
  onJump,
  onReturnToSeat,
  isRoaming,
  onGhostVerticalRate,
}) => {
  const ringRef = useRef<HTMLDivElement>(null);
  const puckRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [isSprinting, setIsSprinting] = useState(false);

  const resetStick = useCallback(() => {
    activePointerIdRef.current = null;
    setIsActive(false);
    setIsSprinting(false);
    if (puckRef.current) {
      puckRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
    }
    onMoveVector({ x: 0, z: 0 });
  }, [onMoveVector]);

  const updateFromClientPos = useCallback(
    (clientX: number, clientY: number) => {
      const ring = ringRef.current;
      if (!ring) return;
      const rect = ring.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(MAX_RADIUS, dist);
      const ratio = clampedDist / MAX_RADIUS;
      const angle = Math.atan2(dy, dx);
      const px = Math.cos(angle) * clampedDist;
      const py = Math.sin(angle) * clampedDist;

      if (puckRef.current) {
        puckRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0px)`;
      }

      if (ratio < DEADZONE) {
        setIsSprinting(false);
        onMoveVector({ x: 0, z: 0 });
        return;
      }
      setIsSprinting(ratio > 0.88);
      onMoveVector({
        x: Number((px / MAX_RADIUS).toFixed(3)),
        z: Number((py / MAX_RADIUS).toFixed(3)),
      });
    },
    [onMoveVector]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) return;
      updateFromClientPos(e.clientX, e.clientY);
    };
    const onEnd = (e: PointerEvent) => {
      if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) return;
      resetStick();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', resetStick);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', resetStick);
    };
  }, [resetStick, updateFromClientPos]);

  const holdRateProps = (rate: -1 | 1) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      onGhostVerticalRate(rate);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      onGhostVerticalRate(0);
    },
    onPointerCancel: () => onGhostVerticalRate(0),
    onLostPointerCapture: () => onGhostVerticalRate(0),
    onPointerLeave: () => onGhostVerticalRate(0),
  });

  // Instant tap on touch (works while the other thumb holds the stick); keyboard Enter/Space still works via click.
  const tapProps = (run: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      run();
    },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (e.detail === 0) run();
    },
  });
  const btn =
    'ui-plaque shrink-0 flex items-center justify-center !rounded-full cursor-pointer touch-none select-none pointer-events-auto';
  const size = 'w-12 h-12';
  const showRightPad = !isAlive || showLivingActions;

  // Sits in the HUD column right above the bottom bar, so it can never cover the seats.
  return (
    <div className="lg:hidden flex w-full items-end justify-between gap-2 pointer-events-none">
      <div data-testid="virtual-dpad" className="pointer-events-auto touch-none select-none">
        {/* 360° analog stick */}
        <div
          ref={ringRef}
          role="application"
          aria-label={lang === 'vi' ? 'Cần điều hướng 360°' : '360° movement stick'}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            activePointerIdRef.current = e.pointerId;
            setIsActive(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore synthetic events
            }
            updateFromClientPos(e.clientX, e.clientY);
          }}
          // steps back while nobody is touching it
          className={`relative w-[92px] h-[92px] rounded-full border-[3px] flex items-center justify-center bg-indigo-950/55 cursor-grab active:cursor-grabbing transition-opacity duration-300 ${
            isAlive ? 'border-hoe' : 'border-celadon'
          } ${isActive ? 'opacity-100' : 'opacity-50'} ${isSprinting ? 'ring-4 ring-hoe/40' : ''}`}
        >
          {/* Forward test target inside upper quadrant of the ring */}
          <div data-testid="dpad-up-btn" aria-hidden="true" className="absolute top-1.5 left-1/2 -translate-x-1/2 w-7 h-5 pointer-events-none" />
          <span aria-hidden className="absolute top-1 text-ivory/80 pointer-events-none">
            <ChevronUp className="w-4 h-4" />
          </span>
          <div
            ref={puckRef}
            className={`w-10 h-10 rounded-full border-[3px] border-ink pointer-events-none ${isAlive ? 'bg-hoe' : 'bg-celadon'} ${
              isActive ? 'transition-none' : 'transition-transform duration-150'
            }`}
          />
        </div>
      </div>

      {/* Right thumb: jump / fly, usable while the left thumb steers */}
      {showRightPad && (
        <div data-testid="virtual-action-pad" className="flex items-end gap-2 touch-none select-none opacity-50 transition-opacity duration-300 active:opacity-100 focus-within:opacity-100">
          {isAlive ? (
            <>
              <button
                type="button"
                data-compact-touch
                data-testid="dpad-return-seat-btn"
                {...tapProps(onReturnToSeat)}
                aria-label={lang === 'vi' ? 'Về ghế' : 'Return to Seat'}
                title={lang === 'vi' ? 'Về ghế' : 'Return to Seat'}
                // hidden, not removed: the jump button must not move when it appears
                className={`${btn} ${size} ${isRoaming ? '' : 'invisible'}`}
              >
                <CornerDownLeft className="w-5 h-5" strokeWidth={2.5} />
              </button>
              <button
                type="button"
                data-compact-touch
                data-testid="dpad-jump-btn"
                {...tapProps(onJump)}
                aria-label={lang === 'vi' ? 'Nhảy' : 'Jump'}
                title={lang === 'vi' ? 'Nhảy' : 'Jump'}
                className={`${btn} w-14 h-14`}
              >
                <ChevronsUp className="w-7 h-7" strokeWidth={2.5} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-compact-touch
                data-testid="dpad-return-grave-btn"
                {...tapProps(onReturnToSeat)}
                aria-label={lang === 'vi' ? 'Về mộ' : 'Return to Grave'}
                title={lang === 'vi' ? 'Về mộ' : 'Return to Grave'}
                className={`${btn} ${size}`}
              >
                <RotateCcw className="w-5 h-5" strokeWidth={2.5} />
              </button>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  data-compact-touch
                  data-testid="dpad-fly-up-btn"
                  {...holdRateProps(1)}
                  aria-label={lang === 'vi' ? 'Bay lên' : 'Fly up'}
                  title={lang === 'vi' ? 'Bay lên' : 'Fly up'}
                  className={`${btn} ${size}`}
                >
                  <ChevronUp className="w-6 h-6" strokeWidth={2.5} />
                </button>
                <button
                  type="button"
                  data-compact-touch
                  data-testid="dpad-fly-down-btn"
                  {...holdRateProps(-1)}
                  aria-label={lang === 'vi' ? 'Bay xuống' : 'Fly down'}
                  title={lang === 'vi' ? 'Bay xuống' : 'Fly down'}
                  className={`${btn} ${size}`}
                >
                  <ChevronDown className="w-6 h-6" strokeWidth={2.5} />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
