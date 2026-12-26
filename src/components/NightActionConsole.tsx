import { useSecondsLeft, type Countdown } from './ui/countdown';
import React from 'react';
import { EyeOff, Lock } from 'lucide-react';
import { PotionGourd } from './hud/PotionGourd';
import { GhostNightSpectatorView, Language, Player } from '../types/game';
import { AutoGMNightStep } from '../game/autoGM';
import { ROLES } from '../game/roles';
import { witchCanPoison } from '../game/rules';
import { UI_TEXT } from '../utils/i18n';
import { HUD } from '../utils/i18nHud';
import { PlayerPortrait } from './PlayerPortrait';
import { FactionSeal } from './art/FactionSeal';
import { Button, IconButton } from './ui/Button';
import { useHud } from './hud/HudFrame';
import { RoleEmblem } from './icons/RoleEmblems';
import { HudBoard, HudTip, LOCKED_PRIMARY } from './hud/HudBoard';
import { dialLabel } from './hud/phaseName';
import { actionTargets, nbsp } from './hud/seatLogic';

interface NightActionConsoleProps {
  /** My own night scene is playing: its pill says what is happening. */
  scenePlaying?: boolean;
  lang: Language;
  me: Player;
  players: Player[];
  round: number;
  currentNightStep: AutoGMNightStep;
  isPlayerAwakeAtNight: boolean;
  countdown: Countdown;
  selectedTargetId: string | null;
  secondWolfTargetId: string | null;
  dyingWolfVictimIds: string[];
  witchHealTargetId: string | null;
  witchPoisonTargetId: string | null;
  seerInspectResult: string | null;
  cupidLovers: [string, string] | null;
  isOnlineWaitingConfirm?: boolean;
  isSeerInspectPending?: boolean;
  /** Solo with AI: the night is held for the bots' answers. Says nothing about who is still thinking. */
  waiting?: boolean;
  canAdvanceBotStep?: boolean;
  wolfPackPicks?: Record<string, { primary?: string; secondary?: string }> | null;
  ghostNightState?: GhostNightSpectatorView | null;
  wakingActors?: Player[];
  wolfPupFrenzy?: boolean;
  onSkipStepFast?: () => void;
  /** Only on the viewer's own turn: hide the screen from whoever sits beside. */
  onShutEyes?: () => void;
  onSelectWitchHealTarget: (victimId: string | null) => void;
  onConfirmSeerInspect?: () => void;
  onHunterNoMark?: () => void;
  onConfirmNightAction: () => void;
  onAdvanceBotStep: () => void;
  /** Online connection is down: nothing that reaches the server can be pressed. */
  offline?: boolean;
  /** Ghosts in Online have nothing to press but their own chat. */
  onOpenChat?: () => void;
}

const shortRole = (step: AutoGMNightStep, lang: Language) => ROLES[step.roleId].name[lang].replace(/\s*\(.*\)$/, '');

/** What the ghost is watching, in one short line. */
function ghostReadout(
  stepKey: AutoGMNightStep['key'],
  players: Player[],
  view: GhostNightSpectatorView | null | undefined,
  lang: Language
): string | null {
  if (!view) return null;
  const nameOf = (id: string | null | undefined) => {
    const p = players.find((x) => x.id === id);
    return p ? nbsp(p.name) : null; // a name never breaks across lines
  };
  const join = (ids: (string | null | undefined)[], sep = ', ') => ids.map(nameOf).filter(Boolean).join(sep);
  const a = view.liveActions || {};
  const arrow = (id: string | null | undefined) => (nameOf(id) ? `→ ${nameOf(id)}` : null);
  if (stepKey === 'doppelganger') return arrow(a.doppelgangerTargetId);
  if (stepKey === 'bodyguard') return arrow(a.guardTargetId);
  if (stepKey === 'hunter') return arrow(a.hunterTargetId);
  if (stepKey === 'cupid') return nameOf(a.cupidLovers?.[0]) && nameOf(a.cupidLovers?.[1]) ? `→ ${join(a.cupidLovers!, ' + ')}` : null;
  if (stepKey === 'werewolf') {
    if (nameOf(a.wolfTargetId)) return `→ ${join([a.wolfTargetId, a.secondWolfTargetId])}`;
    const picks = [...new Set(Object.values(view.wolfPackPicks || {}).flatMap((pick) => [pick.targetId, pick.secondTargetId]))];
    return join(picks) ? `→ ${join(picks)}` : null;
  }
  const h = HUD[lang];
  if (stepKey === 'witch') {
    const parts = [
      nameOf(a.witchHealTargetId) && `${h.witchHeals} → ${nameOf(a.witchHealTargetId)}`,
      nameOf(a.witchPoisonTargetId) && `${h.witchPoisons} → ${nameOf(a.witchPoisonTargetId)}`,
    ].filter(Boolean);
    if (parts.length) return parts.join(' · ');
    const dying = join(view.dyingWolfVictimIds || []);
    return dying ? `${UI_TEXT[lang].bittenPrefix} ${dying}` : null;
  }
  // seer
  const seen = view.seerInspectionTonight;
  const targetId = seen?.targetId ?? a.seerTargetId;
  const target = players.find((p) => p.id === targetId);
  if (!target) return null;
  const wolf = seen ? seen.isWerewolf : target.roleId === 'werewolf' || target.roleId === 'wolf_pup';
  return `→ ${target.name}: ${ROLES[wolf ? 'werewolf' : 'villager'].name[lang]}`;
}

interface Action {
  label: string;
  testId?: string;
  onClick?: () => void;
  busy?: boolean;
}

export const NightActionConsole: React.FC<NightActionConsoleProps> = ({
  lang,
  scenePlaying = false,
  me,
  players,
  round,
  currentNightStep,
  isPlayerAwakeAtNight,
  countdown,
  selectedTargetId,
  secondWolfTargetId,
  dyingWolfVictimIds,
  witchHealTargetId,
  witchPoisonTargetId,
  seerInspectResult,
  cupidLovers,
  isOnlineWaitingConfirm = false,
  isSeerInspectPending = false,
  waiting = false,
  canAdvanceBotStep = true,
  wolfPackPicks = null,
  ghostNightState = null,
  wakingActors,
  wolfPupFrenzy = false,
  onSkipStepFast,
  onSelectWitchHealTarget,
  onShutEyes,
  onConfirmSeerInspect,
  onHunterNoMark,
  onConfirmNightAction,
  onAdvanceBotStep,
  onOpenChat,
  offline = false,
}) => {
  const timerSeconds = useSecondsLeft(countdown);
  const t = UI_TEXT[lang];
  const h = HUD[lang];
  const { kind } = useHud();
  const phaseName = dialLabel('night', round, lang);
  const key = currentNightStep.key;
  const nameOf = (id: string | null | undefined) => {
    const p = players.find((x) => x.id === id);
    return !p ? '' : p.id === me.id ? h.you : nbsp(p.name);
  };
  const primaryCls = `w-full !px-2 ${kind === 'L' ? '!min-h-[66px] !text-name' : kind === 'P' ? '!min-h-[58px] !text-[19px] [@media(max-height:699px)]:!min-h-[52px]' : '!min-h-[50px] !text-[18px]'}`;
  const actionArea = '[grid-area:action] flex min-w-0 items-stretch justify-end gap-1.5 pointer-events-auto';

  if (!me.isAlive) {
    const actors =
      wakingActors && wakingActors.length > 0
        ? wakingActors
        : (ghostNightState?.wakingActorIds || []).map((id) => players.find((p) => p.id === id)).filter((p): p is Player => Boolean(p));
    const readout = ghostReadout(key, players, ghostNightState, lang);
    const hasLivingHolder = players.some(
      (p) => p.isAlive && (key === 'werewolf' ? p.roleId === 'werewolf' || p.roleId === 'wolf_pup' : p.roleId === currentNightStep.roleId)
    );
    return (
      <>
        {/* While a skill scene plays, its strip says the same thing: one box, not two. */}
        {!scenePlaying && (
          <HudBoard phaseName={phaseName} data-testid="ghost-night-spectator-card">
            <RoleEmblem roleId={currentNightStep.roleId} size={20} className="inline-block align-text-bottom mr-1" />
            {actors.length === 0 ? (
              <span data-testid="ghost-no-living-actor" data-ghost-reason={hasLivingHolder ? 'power_spent' : 'all_dead'}>
                {shortRole(currentNightStep, lang)}: {hasLivingHolder ? t.ghostActorPowerSpent : t.ghostActorAllDead}
              </span>
            ) : readout ? (
              shortRole(currentNightStep, lang)
            ) : (
              h.acting(shortRole(currentNightStep, lang))
            )}
            {readout && (
              <span data-testid="ghost-live-action-readout" className="text-accent"> {readout}</span>
            )}
          </HudBoard>
        )}
        <HudTip key="ghost" id="ghost" lang={lang} />
        <div className={actionArea}>
          {canAdvanceBotStep ? (
            <Button data-testid="auto-gm-next-step-btn" busy={waiting} onClick={onSkipStepFast || onAdvanceBotStep} className="flex-1">
              {waiting ? h.waitNight : h.keepWatching}
            </Button>
          ) : (
            onOpenChat && <Button onClick={onOpenChat} className="flex-1">{h.ghostChat}</Button>
          )}
        </div>
      </>
    );
  }

  // Not this seat's turn (only reachable behind the pause sheet or a film): the same line every sleeper reads.
  if (!isPlayerAwakeAtNight) {
    return <HudBoard phaseName={phaseName}>{offline ? h.offlineBoard : h.asleep(shortRole(currentNightStep, lang))}</HudBoard>;
  }

  const lovers = key === 'cupid' ? (cupidLovers || []).filter(Boolean) : [];
  const pair = new Set(lovers).size;
  const isWitch = key === 'witch';
  const sealed = Boolean(me.hasUsedPower) && (me.roleId === 'seer' || me.roleId === 'bodyguard' || me.roleId === 'witch');
  const confirmed = isOnlineWaitingConfirm;
  const acted = Boolean(witchHealTargetId || witchPoisonTargetId);
  const frenzy = key === 'werewolf' && wolfPupFrenzy;
  const healSpent = Boolean(me.hasUsedHeal) || Boolean(me.hasUsedPower);
  const poisonSpent = Boolean(me.hasUsedPoison) || Boolean(me.hasUsedPower);
  const dry = isWitch && healSpent && poisonSpent;
  const poisonBarred = !poisonSpent && !witchCanPoison(round, players.length);
  // First night of a small table with no one to cure: nothing to choose, only sleep (the step still runs its length).
  const idle = isWitch && poisonBarred && (healSpent || dyingWolfVictimIds.length === 0);

  const board = waiting
    ? h.waitNight
    : confirmed
    ? h.nightDone
    : timerSeconds === 0
    ? t.timeUpConfirmCue
    : seerInspectResult
    ? h.seerRead
    : key === 'cupid'
    ? pair < 2 ? h.pickTwoBind(pair) : h.picked
    : isWitch
    ? dry ? (me.hasUsedPower ? h.sealed : h.outOfPotions) : idle ? h.firstNight : acted ? h.picked : h.pickPotion
    : frenzy && !secondWolfTargetId
    ? h.pickTwoBite(selectedTargetId ? 1 : 0)
    : selectedTargetId
    ? h.picked
    : h.pick[key as keyof typeof h.pick];

  let primary: Action | null = null;
  let locked = '';
  let second: Action | null = null;
  const confirm = (label: string): Action => ({ label, testId: 'role-console-confirm-btn', onClick: onConfirmNightAction });

  if (seerInspectResult) primary = confirm(h.remembered);
  else if (key === 'seer' && selectedTargetId && onConfirmSeerInspect) {
    primary = { label: h.act.seer(nameOf(selectedTargetId)), testId: 'role-console-seer-confirm-btn', onClick: onConfirmSeerInspect, busy: isSeerInspectPending };
  } else if (key === 'cupid') {
    if (pair === 2) primary = confirm(h.bind(nameOf(lovers[0]), nameOf(lovers[1])));
    else locked = h.chooseTwo(pair);
  } else if (dry || idle) {
    primary = confirm(h.sleepOn);
  } else if (isWitch) {
    if (witchHealTargetId && witchPoisonTargetId) primary = confirm(h.healPoison(nameOf(witchHealTargetId), nameOf(witchPoisonTargetId)));
    else if (witchHealTargetId) primary = confirm(h.heal(nameOf(witchHealTargetId)));
    else if (witchPoisonTargetId) primary = confirm(h.poison(nameOf(witchPoisonTargetId)));
    else {
      locked = sealed ? h.sealed : h.choosePotion;
      second = confirm(h.noPotion);
    }
  } else if (selectedTargetId) {
    const names = actionTargets(key, selectedTargetId, secondWolfTargetId).map(nameOf).join(', ');
    primary = confirm(h.act[key as keyof typeof h.act](names));
    if (key === 'hunter' && onHunterNoMark) second = { label: h.noMark, testId: 'role-console-hunter-no-mark-btn', onClick: onHunterNoMark };
  } else {
    locked = sealed ? h.sealed : frenzy ? h.chooseTwo(secondWolfTargetId ? 1 : 0) : h.chooseOne;
    second = confirm(key === 'hunter' ? h.noMark : h.skip);
  }

  // Once the button says it ("Cắn X", "Đã nhớ") the board stops saying it; "choose one" is said by the board
  // alone, never by a locked button too. A count of picks (1/2) stays on the button.
  const quiet = !offline && (board === h.picked || board === h.seerRead);
  const lockedShown = offline || (locked !== h.chooseOne && locked !== h.choosePotion);

  const inspected = seerInspectResult ? players.find((p) => seerInspectResult.startsWith(`${p.name}: `)) : undefined;
  const isWolfResult = Boolean(seerInspectResult?.includes('🐺'));

  const dying = dyingWolfVictimIds.map((id) => players.find((p) => p.id === id)).filter((p): p is Player => Boolean(p));
  // Each bottle keeps its own colour in every state; chosen = a turmeric frame and a ✓.
  const chosenPotion = '!outline !outline-4 !outline-offset-0 !outline-accent';
  const potion = 'ui-panel !bg-none flex min-h-[48px] min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left text-caption font-semibold leading-tight [@media(max-height:699px)]:!min-h-[44px] [@media(max-height:699px)]:!py-0';

  const picks =
    (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') && key === 'werewolf' && wolfPackPicks
      ? Object.entries(wolfPackPicks)
          .filter(([wolfId, pick]) => wolfId !== me.id && (pick.primary || pick.secondary))
          .map(([wolfId, pick]) => `${nameOf(wolfId)} → ${[pick.primary, pick.secondary].filter(Boolean).map(nameOf).join(', ')}`)
      : [];

  return (
    <>
      {(offline || !scenePlaying) && (
        <HudBoard
          phaseName={phaseName}
          data-testid={confirmed || timerSeconds === 0 ? 'role-console-timeout-cue' : undefined}
          corner={onShutEyes && (
            <IconButton label={h.shutEyes} data-testid="night-shut-eyes-btn" onClick={onShutEyes} className="!w-11 !h-11 !min-w-[44px] !min-h-[44px] !p-0 shrink-0">
              <EyeOff className="w-5 h-5" strokeWidth={2.5} aria-hidden />
            </IconButton>
          )}
        >
          {offline ? h.offlineBoard : quiet ? null : board}
        </HudBoard>
      )}

      {!confirmed && !seerInspectResult && <HudTip key="night" id="night" lang={lang} />}

      {picks.length > 0 && (
        <span data-testid="role-console-wolf-pack-picks" className="sr-only">
          {t.packmatesPicked} {picks.join(' · ')}
        </span>
      )}

      {isWitch && !confirmed && (
        <div className="[grid-area:extra] flex w-full gap-1.5 justify-self-end pointer-events-auto">
          {healSpent || dying.length === 0 ? (
            <button type="button" data-testid="role-console-witch-heal-btn" disabled className={`${potion} text-fg-muted`}>
              <PotionGourd kind="cure" spent={healSpent} />
              <span>
                <b className="block">{h.healBottle}</b>
                {healSpent ? h.used : h.noVictim}
              </span>
            </button>
          ) : (
            dying.map((victim, i) => {
              const on = witchHealTargetId === victim.id;
              return (
                <button
                  key={victim.id}
                  type="button"
                  data-testid={i === 0 ? 'role-console-witch-heal-btn' : `role-console-witch-heal-btn-${victim.id}`}
                  aria-pressed={on}
                  disabled={offline || waiting}
                  onClick={() => onSelectWitchHealTarget(on ? null : victim.id)}
                  className={`${potion} !bg-son-lo !text-ivory cursor-pointer ${on ? chosenPotion : ''}`}
                >
                  <PotionGourd kind="cure" spent={false} />
                  <span className="min-w-0">
                    <b className="block">{h.healBottle}{on ? ' ✓' : ''}</b>
                    <span className="line-clamp-2">{t.bittenPrefix} {nameOf(victim.id)}</span>
                  </span>
                </button>
              );
            })
          )}
          <div data-testid="role-console-witch-poison-status" className={`${potion} ${poisonSpent || poisonBarred ? 'text-fg-muted' : '!bg-[#2a1530] !text-ivory'} ${witchPoisonTargetId ? chosenPotion : ''}`}>
            <PotionGourd kind="poison" spent={poisonSpent || poisonBarred} />
            <span className="min-w-0">
              <b className="block">{h.poisonBottle}{witchPoisonTargetId ? ' ✓' : ''}</b>
              <span className={poisonBarred ? undefined : 'line-clamp-2'}>
                {me.hasUsedPower ? h.sealed : me.hasUsedPoison ? h.used : poisonBarred ? h.firstNight : witchPoisonTargetId ? nameOf(witchPoisonTargetId) : h.tapSeat}
              </span>
            </span>
          </div>
        </div>
      )}

      {seerInspectResult && !confirmed && (
        <div
          aria-live="assertive"
          data-testid="role-console-seer-result"
          className="[grid-area:extra] ui-panel !bg-none pointer-events-auto flex w-full max-w-[360px] items-center gap-3 justify-self-end px-3 py-1 max-sm:justify-self-center"
        >
          {inspected && <PlayerPortrait seat={players.indexOf(inspected)} avatar={inspected} size={44} />}
          <FactionSeal faction={isWolfResult ? 'werewolf' : 'villager'} size={36} />
          <span className="min-w-0 flex-1 font-title text-name leading-tight">
            {inspected ? (isWolfResult ? h.isWolf(inspected.name) : h.notWolf(inspected.name)) : seerInspectResult}
          </span>
        </div>
      )}

      <div data-testid="active-night-role-console" className={actionArea}>
        {!confirmed && (
          <>
            {second && (
              <button
                type="button"
                data-testid={second.testId}
                onClick={second.onClick}
                disabled={offline || waiting}
                aria-busy={waiting || undefined}
                className="ui-plaque shrink-0 max-w-[96px] px-2 text-body font-bold leading-tight cursor-pointer"
              >
                {second.label}
              </button>
            )}
            {(primary || lockedShown) && <div data-tour-id="action" className="min-w-0 flex-1">
              <Button
                variant="primary"
                data-testid={primary?.testId}
                busy={primary?.busy || waiting}
                disabled={!primary || offline}
                lockedLabel={
                  <>
                    <Lock className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
                    <span className="leading-tight">{offline ? h.waitNet : locked}</span>
                  </>
                }
                onClick={primary?.onClick}
                className={`${primaryCls} ${!primary || offline ? LOCKED_PRIMARY : ''}`}
              >
                <span className="line-clamp-2 leading-tight">{primary?.label ?? locked}</span>
              </Button>
            </div>}
          </>
        )}
      </div>
    </>
  );
};
