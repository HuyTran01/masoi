import React, { useEffect, useRef } from 'react';
import { Heart, IdCard, Menu, Users, WifiOff } from 'lucide-react';
import { MoonDial } from './ui/MoonDial';
import { IconButton } from './ui/Button';
import type { Countdown } from './ui/countdown';
import { Language, Phase } from '../types/game';
import { UI_TEXT } from '../utils/i18n';
import { HUD } from '../utils/i18nHud';
import { dialLabel } from './hud/phaseName';
import { drawerWidth, useHud } from './hud/HudFrame';

interface GameTopHudProps {
  lang: Language;
  phase: Phase;
  /** An open Online gate renames and recolours the clock. */
  gate?: 'start' | 'night' | 'talk';
  round: number;
  countdown: Countdown;
  paused: boolean;
  /** Online: the match runs on under the menu. */
  live?: boolean;
  aliveTotal: number;
  totalPlayers: number;
  /** Elder only: lives left. Never drawn on screen, only read out on the "my role" button. */
  myElderLives?: number | null;
  /** The right-hand drawer that is open, if any. */
  drawer?: 'chat' | 'wide' | null;
  /** Online only: the connection has been down for a moment. */
  offline?: boolean;
  /** Something else owns the screen: draw the clock alone, or nothing. */
  only?: 'clock' | 'none' | null;
  /** Distinct roles in this match (0 = unknown, hides the button). */
  roleKindCount?: number;
  onOpenRoleList?: () => void;
  onOpenNotebook?: () => void;
  onOpenRoleCard: () => void;
  onPause: () => void;
}

/** Moon dial in the middle; only "my role", "roles in play" and pause at the sides. */
export const GameTopHud: React.FC<GameTopHudProps> = ({
  lang,
  phase,
  gate,
  round,
  countdown,
  paused,
  live,
  aliveTotal,
  totalPlayers,
  myElderLives = null,
  roleKindCount = 0,
  offline = false,
  only = null,
  drawer = null,
  onOpenRoleList,
  onOpenNotebook,
  onOpenRoleCard,
  onPause,
}) => {
  // The role card unmounts this HUD, so there is no old button to give focus back to: focus the new one.
  const cardFromKeys = useRef(false);
  useEffect(() => {
    if (only || !cardFromKeys.current) return;
    cardFromKeys.current = false;
    document.querySelector<HTMLElement>('[data-testid="hud-my-role-btn"]')?.focus();
  }, [only]);
  const t = UI_TEXT[lang];
  const h = HUD[lang];
  const { w, h: height, kind } = useHud();
  const wide = kind === 'L';
  // Desktop: Pause steps left of an open drawer, as long as that keeps it clear of the clock.
  const taken = drawer && wide ? drawerWidth(w, height, drawer === 'chat') : 0;
  const shift = taken && w - taken - 68 > w / 2 + 70 ? taken : 0;
  // Never the role name: the person sitting next to you could read it.
  const myCard = `${h.myCard}${myElderLives === null ? '' : ` · ${h.elderLives(myElderLives)}`} [C]`;
  const square = '!w-11 !h-11 !min-w-[44px] !min-h-[44px] !p-0';

  const cards = (
    <>
      <IconButton
        label={myCard}
        data-testid="hud-my-role-btn"
        onClick={(e) => {
          if (e.detail) e.currentTarget.blur(); // pointer only: from the keyboard, closing gives focus back
          else cardFromKeys.current = true;
          onOpenRoleCard();
        }}
        className={wide ? '!h-12 !px-3 gap-2 !text-body' : square}
      >
        <IdCard className="w-6 h-6 shrink-0" strokeWidth={2.5} aria-hidden />
        {wide && <span aria-hidden>{h.myCard}</span>}
        {/* The Elder's lives, on their own screen only (the label says it too). */}
        {myElderLives !== null && (
          <span data-testid="hud-elder-lives" aria-hidden className="absolute -bottom-1.5 -right-1.5 flex items-center gap-px rounded-cut border border-ivory bg-ink px-0.5 text-[12px] leading-4 font-bold tabular-nums text-ivory">
            <Heart className="w-3 h-3 fill-current text-danger" />
            {myElderLives}
          </span>
        )}
      </IconButton>
      {!(onOpenRoleList && roleKindCount > 0) ? (
        // No role list to open (deck unknown): the alive count still shows, and opens the notebook.
        <IconButton label={h.aliveOf(aliveTotal, totalPlayers)} data-testid="hud-notebook-btn" onClick={onOpenNotebook} className={wide ? '!h-12 !px-3 !text-body' : square}>
          <span data-testid="hud-survivor-counter" className={`tabular-nums font-bold ${wide ? '' : 'text-[12px]'}`} aria-hidden>
            {aliveTotal}/{totalPlayers}
          </span>
        </IconButton>
      ) : (
        <IconButton
          label={`${t.rolesInPlay} · ${h.aliveOf(aliveTotal, totalPlayers)}`}
          data-testid="hud-role-list-btn"
          onClick={(e) => {
            if (e.detail) e.currentTarget.blur();
            onOpenRoleList();
          }}
          className={wide ? '!h-12 !px-3 gap-2 !text-body' : square}
        >
          <span className={`flex items-center ${wide ? 'gap-2' : 'flex-col leading-none'}`} aria-hidden>
            <Users className={`shrink-0 ${wide ? 'w-6 h-6' : 'w-5 h-5'}`} strokeWidth={2.5} />
            <span data-testid="hud-survivor-counter" className={`tabular-nums ${wide ? '' : 'text-[12px]'}`}>
              {aliveTotal}/{totalPlayers}
            </span>
          </span>
        </IconButton>
      )}
    </>
  );

  const pause = (
    <IconButton label={live ? t.settings : t.pauseGame} data-testid="hud-pause-btn" onClick={onPause} className={wide ? '!w-12 !h-12 !p-0' : square}>
      <Menu className="w-6 h-6" strokeWidth={2.5} aria-hidden />
    </IconButton>
  );

  const chip = offline && (
    <div
      role="status"
      data-testid="hud-reconnecting-chip"
      className="ui-panel fixed z-[65] flex items-center gap-1.5 whitespace-nowrap !border-danger px-2 py-1 text-caption font-bold mt-[env(safe-area-inset-top)]"
      style={kind === 'L' ? { right: 76, top: 22 } : { right: kind === 'P' ? 12 : 8, top: 60 }}
    >
      <WifiOff className="w-4 h-4" strokeWidth={2.5} aria-hidden />
      {h.reconnecting}
    </div>
  );
  if (only === 'none') return chip || null;

  return (
    <>
      {chip}
      <div
        className="fixed z-20 left-1/2 -translate-x-1/2 pointer-events-auto mt-[env(safe-area-inset-top)] leading-[0]"
        style={{ top: kind === 'S' ? 4 : kind === 'P' ? 10 : 12 }}
      >
        <MoonDial
          source={countdown}
          phase={gate ? (gate === 'start' ? 'night' : 'day') : phase === 'night' ? 'night' : phase === 'day_voting' ? 'voting' : 'day'}
          calm={Boolean(gate)}
          lang={lang}
          label={dialLabel(phase, round, lang, gate)}
          paused={paused}
          // Below 78px the face has no room for the phase name; the board carries it there.
          size={kind === 'S' ? 76 : undefined}
        />
      </div>

      {only === 'clock' ? null : kind === 'S' ? (
        // Short screens keep the left side for the board.
        <div className="fixed z-20 right-2 top-2 flex gap-1.5 mt-[env(safe-area-inset-top)] mr-[env(safe-area-inset-right)]">
          <div data-tour-id="top-left" className="flex gap-1.5 pointer-events-auto">{cards}</div>
          <div data-tour-id="top-right" className="pointer-events-auto">{pause}</div>
        </div>
      ) : (
        <>
          <div
            data-tour-id="top-left"
            className="fixed z-20 flex gap-1.5 pointer-events-auto mt-[env(safe-area-inset-top)] ml-[env(safe-area-inset-left)]"
            style={{ left: wide ? 20 : 12, top: wide ? 16 : 10 }}
          >
            {cards}
          </div>
          <div
            data-tour-id="top-right"
            className="fixed z-20 pointer-events-auto mt-[env(safe-area-inset-top)] mr-[env(safe-area-inset-right)]"
            style={{ right: (wide ? 20 : 12) + shift, top: wide ? 16 : 10 }}
          >
            {pause}
          </div>
        </>
      )}
    </>
  );
};
