import React from 'react';
import { Check, Hourglass } from 'lucide-react';
import { Seal } from './ui/Seal';
import { Language, Phase, Player, VoteRecord } from '../types/game';
import { CAMPFIRE_ABSTAIN_ID, tallyVotesWithMayor } from '../game/agrouMechanics';
import { UI_TEXT } from '../utils/i18n';
import { HUD } from '../utils/i18nHud';
import { Button } from './ui/Button';
import { useHud } from './hud/HudFrame';
import { HudBoard, HudTip, LOCKED_PRIMARY } from './hud/HudBoard';
import { keepNames, nbsp } from './hud/seatLogic';
import { dialLabel } from './hud/phaseName';
import type { OnlineGateView } from '../server/onlineMatchEngine';
import { useSecondsLeft, type Countdown } from './ui/countdown';

/** Online: the phase's one button while the table waits for everyone to press on. */
export const GateButton: React.FC<{
  gate: OnlineGateView;
  /** The phase clock; during a gate it counts down to the gate's deadline. */
  countdown: Countdown;
  /** Seat numbers still reading (day gates only). */
  waitingSeats?: number[];
  lang: Language;
  onReady: () => void;
  offline?: boolean;
  className?: string;
}> = ({ gate, countdown, waitingSeats = [], lang, onReady, offline = false, className = '' }) => {
  const h = HUD[lang];
  const seconds = useSecondsLeft(countdown);
  return gate.mine === false ? (
    <Button variant="primary" data-testid="gate-ready-btn" disabled={offline} lockedLabel={h.waitNet} onClick={onReady} className={`!min-h-[50px] ${className}`}>
      <span className="leading-tight">{h.gateGo[gate.kind]} <span className="tabular-nums">· {seconds}s</span></span>
    </Button>
  ) : (
    <p role="status" data-testid="gate-waiting" className={`ui-panel !bg-none pointer-events-auto flex min-h-[50px] min-w-0 flex-col items-center justify-center px-3 text-center text-body font-bold leading-tight tabular-nums ${className}`}>
      {/* the seconds stay out of the spoken line: a live region would read every tick */}
      <span className="sr-only">{gate.ready === undefined ? h.gateAll : h.gateSaid(gate.ready, gate.total!)}</span>
      {/* one line at any width: a hushed gate shows no count, only the hourglass */}
      <span aria-hidden className="flex items-center gap-1 whitespace-nowrap">
        {gate.ready === undefined ? <Hourglass className="w-4 h-4" strokeWidth={3} /> : <Check className="w-4 h-4" strokeWidth={3} />}
        {gate.ready !== undefined && `${gate.ready}/${gate.total} · `}{seconds}s
      </span>
      {waitingSeats.length > 0 && <span data-testid="gate-waiting-seats" className="text-[12px] text-fg-muted">{h.gateLeft(waitingSeats.map((n) => `#${n}`).join(' '))}</span>}
    </p>
  );
};

interface DayActionBarProps {
  lang: Language;
  phase: Phase;
  round: number;
  eventBanner: string;
  morningSummary?: string | null;
  players: Player[];
  me: Player;
  votes: VoteRecord[];
  mayorId?: string | null;
  hasVoted: boolean;
  selectedTargetId: string | null;
  canAdvancePhase?: boolean;
  isOnlineMode?: boolean;
  dayReadyCount?: number;
  dayReadyRequired?: number;
  isMyDayReady?: boolean;
  onToggleDayReady?: () => void;
  /** Solo: the player locked the vote, the bots are still finishing. */
  voteLocked?: boolean;
  onStartDayVoting: () => void;
  onResolveDayVoting: () => void;
  onVoteCampfireAbstain?: () => void;
  onReopenGMAnnouncement?: () => void;
  onOpenChat?: () => void;
  /** Online connection is down: nothing that reaches the server can be pressed. */
  offline?: boolean;
  /** An open gate: it takes the place of every other button of the phase. */
  gateSlot?: React.ReactNode;
  gateKind?: OnlineGateView['kind'];
}

/** Day and vote: the board line plus the one button of the screen. */
export const DayActionBar: React.FC<DayActionBarProps> = ({
  lang,
  phase,
  round,
  eventBanner,
  morningSummary,
  players,
  me,
  votes,
  mayorId = null,
  hasVoted,
  selectedTargetId,
  canAdvancePhase = true,
  isOnlineMode = false,
  dayReadyCount = 0,
  dayReadyRequired = 0,
  isMyDayReady = false,
  onToggleDayReady,
  voteLocked = false,
  onStartDayVoting,
  onResolveDayVoting,
  onVoteCampfireAbstain,
  onReopenGMAnnouncement,
  onOpenChat,
  offline = false,
  gateSlot,
  gateKind,
}) => {
  const t = UI_TEXT[lang];
  const h = HUD[lang];
  const { kind } = useHud();
  const phaseName = dialLabel(phase, round, lang, gateKind);
  const primaryCls = `w-full !px-2 ${kind === 'L' ? '!min-h-[66px] !text-name' : kind === 'P' ? '!min-h-[58px] !text-[19px]' : '!min-h-[50px] !text-[18px]'}`;
  const actionArea = '[grid-area:action] flex min-w-0 items-stretch justify-end gap-1.5 pointer-events-auto';
  const note = 'ui-panel !bg-none grid place-items-center px-2 text-body font-bold tabular-nums whitespace-nowrap';
  // While voting the top of the screen holds the prints, so the tip goes above the buttons.
  const tip = (id: 'day' | 'vote' | 'ghost') => (
    <HudTip key={id} id={id} lang={lang} className={phase === 'day_voting' ? '[grid-area:extra] justify-self-center' : undefined} />
  );
  const reopen = onReopenGMAnnouncement
    ? { onClick: onReopenGMAnnouncement, clickLabel: t.briefing, clickTestId: 'reopen-gm-announcement-btn' }
    : {};

  if (phase === 'hunter_revenge') return <HudBoard phaseName={phaseName}>{offline ? h.offlineBoard : h.hunterWait}</HudBoard>;

  if (gateSlot) {
    return (
      <>
        {offline && <HudBoard phaseName={phaseName}>{h.offlineBoard}</HudBoard>}
        <div data-testid="gate-console" className={actionArea}>
          {!me.isAlive && onOpenChat && <Button onClick={onOpenChat} className="shrink-0">{h.ghostChat}</Button>}
          {gateSlot}
        </div>
      </>
    );
  }

  if (phase === 'day_discussion') {
    // No line about who died: the dawn board told it, the tombstones and the notebook keep it.
    return (
      <>
        {offline && <HudBoard phaseName={phaseName}>{h.offlineBoard}</HudBoard>}
        {tip(me.isAlive ? 'day' : 'ghost')}
        <div data-testid="day-discussion-console" className={actionArea}>
          {canAdvancePhase ? (
            me.isAlive ? (
              <Button variant="primary" data-testid="day-console-go-vote-btn" onClick={onStartDayVoting} className={primaryCls}>
                <span className="line-clamp-2 leading-tight">{h.toVote}</span>
              </Button>
            ) : (
              <Button data-testid="day-console-go-vote-btn" onClick={onStartDayVoting} className="flex-1">
                {h.toVoteGhost}
              </Button>
            )
          ) : me.isAlive && onToggleDayReady ? (
            isMyDayReady ? (
              <Button data-testid="day-ready-vote-btn" aria-pressed disabled={offline} onClick={onToggleDayReady} className="flex-1 !min-h-[50px]">
                {h.readied(dayReadyCount, dayReadyRequired)}
              </Button>
            ) : (
              <Button variant="primary" data-testid="day-ready-vote-btn" aria-pressed={false} disabled={offline} lockedLabel={h.waitNet} onClick={onToggleDayReady} className={`${primaryCls} ${offline ? LOCKED_PRIMARY : ''}`}>
                <span className="line-clamp-2 leading-tight">{h.ready(dayReadyCount, dayReadyRequired)}</span>
              </Button>
            )
          ) : (
            <>
              {dayReadyRequired > 0 && <span className={note}>{h.ready(dayReadyCount, dayReadyRequired)}</span>}
              {onOpenChat && <Button onClick={onOpenChat} className="flex-1">{h.ghostChat}</Button>}
            </>
          )}
        </div>
      </>
    );
  }

  if (phase !== 'day_voting') return null;

  const abstaining = selectedTargetId === CAMPFIRE_ABSTAIN_ID;
  const chosen = abstaining ? undefined : players.find((p) => p.id === selectedTargetId);
  const blanks = tallyVotesWithMayor(votes, mayorId).abstainCount;
  const voted = hasVoted && (abstaining || Boolean(chosen));
  // Before a pick the board says what to do; after it the button does. Never both, and never "choose one" twice.
  // once votes are in, this line is "who voted whom" (BottomSeatDock)
  const tallyLine = votes.length > 0;
  // Everyone who has a ballot, bots too: the same ballots the seat prints show, nothing about who is a person or online.
  const living = players.filter((p) => p.isAlive);
  const boardText = offline ? h.offlineBoard : !tallyLine && me.isAlive && !voted && !voteLocked && !chosen && !abstaining ? h.voteNone : null;

  return (
    <>
      {boardText && (
        <HudBoard phaseName={phaseName} {...reopen}>
          {boardText}
        </HudBoard>
      )}
      {tip(me.isAlive ? 'vote' : 'ghost')}
      {/* wraps instead of spilling left over the tool buttons (narrow phones, English labels) */}
      <div data-testid="active-day-voting-console" className={`${actionArea} flex-wrap`}>
        {me.isAlive && onVoteCampfireAbstain && (
          <button
            type="button"
            data-testid="vote-campfire-abstain-btn"
            aria-pressed={abstaining}
            title={t.campfireAbstain}
            disabled={voteLocked || offline}
            onClick={onVoteCampfireAbstain}
            // Chosen: a bright border and ✓ only, the red "lock" button stays the one thing that shouts.
            className={`ui-plaque shrink-0 whitespace-nowrap px-2 text-body font-bold leading-tight cursor-pointer ${
              abstaining ? '!bg-[var(--plaque)] !text-[var(--plaque-fg)] !border-accent' : ''
            }`}
          >
            {h.blank}
            {blanks > 0 && <span className="tabular-nums"> ({blanks})</span>}
          </button>
        )}
        {isOnlineMode && (
          <span data-testid="day-voting-progress-badge" className={`${note} ${kind === 'S' ? '' : 'order-first basis-full'}`}>
            {h.votedCount(living.filter((p) => votes.some((v) => v.voterId === p.id && v.targetId)).length, living.length)}
          </span>
        )}
        {!me.isAlive && isOnlineMode && onOpenChat && <Button onClick={onOpenChat} className="flex-1">{h.ghostChat}</Button>}
        {canAdvancePhase &&
          (me.isAlive ? (
            (voteLocked || chosen || abstaining) && <div className="relative min-w-[6.5rem] flex-1">
              {/* locking the vote seals the button too */}
              {voteLocked && (
                <Seal size={40} className="!absolute right-1 -top-7 z-10 animate-stamp-in pointer-events-none">
                  <Check className="w-6 h-6" strokeWidth={4} aria-hidden />
                </Seal>
              )}
              <Button
                variant="primary"
                data-testid="voting-console-confirm-btn"
                disabled={voteLocked}
                onClick={onResolveDayVoting}
                // Locked in = done, not greyed out or still working: it keeps its vermilion (the dial tells the wait).
                className={`${primaryCls} ${voteLocked ? '!text-ivory before:!bg-son after:!opacity-80' : ''}`}
              >
                <span className="line-clamp-2 leading-tight">
                  {voteLocked
                    ? chosen ? h.lockedVote(nbsp(chosen.name)) : h.lockedBlank
                    : chosen ? h.lockVote(nbsp(chosen.name)) : h.lockBlank}
                </span>
              </Button>
            </div>
          ) : (
            <Button data-testid="voting-console-confirm-btn" onClick={onResolveDayVoting} className="flex-1">
              {h.seeResult}
            </Button>
          ))}
      </div>
    </>
  );
};
