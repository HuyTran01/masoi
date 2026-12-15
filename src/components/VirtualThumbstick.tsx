import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ChevronsUp, CornerDownLeft, RotateCcw } from 'lucide-react';
import { Language } from '../types/game';

interface VirtualThumbstickProps {
  lang: Language;
  isAlive: boolean;
  isDockCollapsed: boolean;
  showLivingActions: boolean;
  onMoveVector: (vec: { x: number; z: number }) => void;
  onJump: () => void;
  onReturnToSeat: () => void;
  onGhostVerticalRate: (rate: -1 | 0 | 1) => void;
}

const MAX_RADIUS = 26;
// Mirrors App.tsx: phones reserve bottom space only on the Netlify host (free-tier badge).
const RESERVE_NETLIFY_BADGE =
  typeof window !== 'undefined' && window.location.hostname.endsWith('netlify.app');
const DEADZONE = 0.08;

/**
 * Football-style 360-degree analog virtual thumbstick for mobile/touch (< lg).
 * Zero-lag DOM transform updates on the inner puck while emitting normalized XZ vectors.
 */
export const VirtualThumbstick: React.FC<VirtualThumbstickProps> = ({
  lang,
  isAlive,
  isDockCollapsed,
  showLivingActions,
  onMoveVector,
  onJump,
  onReturnToSeat,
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
  const btnBase =
    'rounded-full flex items-center justify-center border shadow-lg cursor-pointer touch-none select-none transition-transform active:scale-90';
  const bottomCls = RESERVE_NETLIFY_BADGE
    ? isDockCollapsed ? 'bottom-[124px] sm:bottom-20' : 'bottom-[216px] sm:bottom-36'
    : isDockCollapsed ? 'bottom-[58px] sm:bottom-20' : 'bottom-[150px] sm:bottom-36';
  const showRightPad = !isAlive || showLivingActions;

  return (
  <>
    <div
      data-testid="virtual-dpad"
      className={`lg:hidden fixed left-3 ${bottomCls} mb-[env(safe-area-inset-bottom)] z-30 pointer-events-auto touch-none select-none`}
    >
      {/* 360° Football-Style Analog Joystick Ring */}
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
        className={`relative w-[84px] h-[84px] rounded-full border-2 flex items-center justify-center transition-opacity shadow-[0_6px_20px_rgba(0,0,0,0.45)] cursor-grab active:cursor-grabbing ${
          isActive
            ? isAlive
              ? 'opacity-100 bg-[#18100a]/70 border-[#f5b82e]/90'
              : 'opacity-100 bg-[#0b1b24]/75 border-cyan-300/90'
            : isAlive
            ? 'opacity-80 hover:opacity-100 bg-[#100c09]/55 border-[#f2b84b]/70'
            : 'opacity-80 hover:opacity-100 bg-[#08151d]/55 border-cyan-400/60'
        } ${isSprinting ? (isAlive ? 'ring-2 ring-[#f5b82e]/40' : 'ring-2 ring-cyan-300/40') : ''}`}
      >
        {/* Subtle cardinal dots */}
        <span className="absolute top-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#f5c879]/60 pointer-events-none" />
        <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#f5c879]/40 pointer-events-none" />
        <span className="absolute left-1.5 top-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-[#f5c879]/40 pointer-events-none" />
        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-[#f5c879]/40 pointer-events-none" />

        {/* Forward test target inside upper quadrant of the ring */}
        <div
          data-testid="dpad-up-btn"
          aria-hidden="true"
          className="absolute top-1.5 left-1/2 -translate-x-1/2 w-7 h-5 pointer-events-none"
        />

        {/* Tactile inner puck */}
        <div
          ref={puckRef}
          className={`w-9 h-9 rounded-full border shadow-md pointer-events-none ${
            isActive ? 'transition-none scale-105' : 'transition-transform duration-150'
          } ${
            isAlive
              ? 'bg-gradient-to-br from-[#fde68a] via-[#f59e0b] to-[#b45309] border-[#fff7ed]/80'
              : 'bg-gradient-to-br from-[#a5f3fc] via-[#22d3ee] to-[#0e7490] border-[#ecfeff]/80'
          }`}
        />
      </div>

    </div>

    {/* Right-thumb action pad (football-game layout): big primary button + small secondary, usable while the left thumb steers */}
    {showRightPad && (
      <div
        data-testid="virtual-action-pad"
        className={`lg:hidden fixed right-3 ${bottomCls} mb-[env(safe-area-inset-bottom)] z-30 pointer-events-auto touch-none select-none flex items-end gap-2`}
      >
        {isAlive ? (
          <>
            <button
              type="button"
              data-compact-touch
              data-testid="dpad-return-seat-btn"
              {...tapProps(onReturnToSeat)}
              aria-label={lang === 'vi' ? 'Về ghế' : 'Return to Seat'}
              title={lang === 'vi' ? 'Về ghế' : 'Return to Seat'}
              className={`${btnBase} w-12 h-12 mb-10 bg-[#2b1a0d]/85 border-[#f5b82e]/80 text-[#fde68a] active:bg-[#b84b10] active:text-white`}
            >
              <CornerDownLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-compact-touch
              data-testid="dpad-jump-btn"
              {...tapProps(onJump)}
              aria-label={lang === 'vi' ? 'Nhảy' : 'Jump'}
              title={lang === 'vi' ? 'Nhảy' : 'Jump'}
              className={`${btnBase} w-16 h-16 bg-[#12291c]/80 border-2 border-emerald-400/75 text-emerald-200 active:bg-emerald-500 active:text-slate-950`}
            >
              <ChevronsUp className="w-7 h-7" />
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
              className={`${btnBase} w-12 h-12 mb-10 bg-[#1f142b]/85 border-purple-400/65 text-purple-200 active:bg-purple-500 active:text-white`}
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-compact-touch
                data-testid="dpad-fly-up-btn"
                {...holdRateProps(1)}
                aria-label={lang === 'vi' ? 'Bay lên' : 'Fly up'}
                title={lang === 'vi' ? 'Bay lên' : 'Fly up'}
                className={`${btnBase} w-14 h-14 bg-[#0a1f2b]/80 border-2 border-cyan-400/70 text-cyan-200 active:bg-cyan-400 active:text-slate-950`}
              >
                <ChevronUp className="w-6 h-6" />
              </button>
              <button
                type="button"
                data-compact-touch
                data-testid="dpad-fly-down-btn"
                {...holdRateProps(-1)}
                aria-label={lang === 'vi' ? 'Bay xuống' : 'Fly down'}
                title={lang === 'vi' ? 'Bay xuống' : 'Fly down'}
                className={`${btnBase} w-14 h-14 bg-[#0a1f2b]/80 border-2 border-cyan-400/70 text-cyan-200 active:bg-cyan-400 active:text-slate-950`}
              >
                <ChevronDown className="w-6 h-6" />
              </button>
            </div>
          </>
        )}
      </div>
    )}
  </>
  );
};
