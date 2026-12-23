import React from 'react';
import { Check, Lock } from 'lucide-react';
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
  dayVotedHumanCount?: number;
  /** Name of the prop in hand, when the player is about to throw something. */
  propName?: string | null;
  /** Solo: the player locked the vote, the bots are still finishing. */
  voteLocked?: boolean;
  onStartDayVoting: () => void;
  onResolveDayVoting: () => void;
  onVoteCampfireAbstain?: () => void;
  onReopenGMAnnouncement?: () => void;
  onOpenChat?: () => void;
  /** Online connection is down: nothing that reaches the server can be pressed. */
  offline?: boolean;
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
  dayVotedHumanCount = 0,
  propName = null,
  voteLocked = false,
  onStartDayVoting,
  onResolveDayVoting,
  onVoteCampfireAbstain,
  onReopenGMAnnouncement,
  onOpenChat,
  offline = false,
}) => {
  const t = UI_TEXT[lang];
  const h = HUD[lang];
  const { kind } = useHud();
  const phaseName = dialLabel(phase, round, lang);
  // The board says one thing at a time: last night's news for 4 s, then what to do now.
  const [newsTold, setNewsTold] = React.useState(false);
  React.useEffect(() => {
    setNewsTold(false);
    if (phase !== 'day_discussion') return;
    const id = window.setTimeout(() => setNewsTold(true), 4000);
    return () => window.clearTimeout(id);
  }, [phase, round]);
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

  if (phase === 'day_discussion') {
    const summary = (
      morningSummary || (eventBanner.includes(':') ? eventBanner.slice(eventBanner.indexOf(':') + 1).trim() : eventBanner)
    )
      .replace('💀', '')
      .trim();
    return (
      <>
        <HudBoard phaseName={phaseName} {...reopen}>
          {offline ? (
            h.offlineBoard
          ) : propName ? (
            h.throwAt(propName)
          ) : !me.isAlive ? (
            h.dead
          ) : isOnlineMode && isMyDayReady ? (
            h.dayReady(dayReadyCount, dayReadyRequired)
          ) : (
            <span data-testid="day-morning-summary-text">{!summary ? t.dayDiscussHint : newsTold ? h.talk : keepNames(summary, players.map((p) => p.name))}</span>
          )}
        </HudBoard>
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

  return (
    <>
      <HudBoard phaseName={phaseName} {...reopen}>
        {offline
          ? h.offlineBoard
          : propName
          ? h.throwAt(propName)
          : !me.isAlive
          ? h.deadShort
          : voteLocked
          ? h.voteLocked
          : voted
          ? isOnlineMode ? h.voteOnline : h.voteSolo
          : h.voteNone}
      </HudBoard>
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
            className={`ui-plaque min-w-0 max-w-[40%] px-2 text-body font-bold leading-tight cursor-pointer ${
              abstaining ? '!bg-[var(--plaque)] !text-[var(--plaque-fg)] !border-accent' : ''
            }`}
          >
            {h.blank}
            {blanks > 0 && <span className="tabular-nums"> ({blanks})</span>}
          </button>
        )}
        {isOnlineMode && dayReadyRequired > 0 && (
          <span data-testid="day-voting-progress-badge" className={`${note} ${kind === 'S' ? '' : 'order-first basis-full'}`}>
            {h.votedCount(dayVotedHumanCount, dayReadyRequired)}
          </span>
        )}
        {!me.isAlive && isOnlineMode && onOpenChat && <Button onClick={onOpenChat} className="flex-1">{h.ghostChat}</Button>}
        {canAdvancePhase &&
          (me.isAlive ? (
            <div className="relative min-w-[6.5rem] flex-1">
              {/* locking the vote seals the button too */}
              {voteLocked && (
                <Seal size={40} className="!absolute right-1 -top-7 z-10 animate-stamp-in pointer-events-none">
                  <Check className="w-6 h-6" strokeWidth={4} aria-hidden />
                </Seal>
              )}
              <Button
                variant="primary"
                data-testid="voting-console-confirm-btn"
                disabled={voteLocked || (!chosen && !abstaining)}
                lockedLabel={
                  voteLocked ? undefined : (
                    <>
                      <Lock className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
                      <span className="leading-tight">{h.chooseOne}</span>
                    </>
                  )
                }
                onClick={onResolveDayVoting}
                // Locked in = done, not greyed out or still working: it keeps its vermilion (the dial tells the wait).
                className={`${primaryCls} ${voteLocked ? '!text-ivory before:!bg-son after:!opacity-80' : !chosen && !abstaining ? LOCKED_PRIMARY : ''}`}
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
