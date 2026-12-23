import { Shuffle } from 'lucide-react';
import { type AutoGMNightStep, type getHumanRoleWakeGuidance } from '../../game/autoGM';
import { ROLES } from '../../game/roles';
import type { GameMode, Language, RoleId } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { HUD } from '../../utils/i18nHud';
import { Button } from '../ui/Button';
import { BookMarked, MessageSquare } from 'lucide-react';
import { IconButton } from '../ui/Button';
import { useHud } from './HudFrame';
import { HudBoard, HudTip } from './HudBoard';
import { dialLabel } from './phaseName';

interface NightBlindfoldProps {
  lang: Language;
  t: UITranslationSchema;
  round: number;
  myWakeGuidance: ReturnType<typeof getHumanRoleWakeGuidance>;
  myNightStepIdx: number;
  nightStepIndex: number;
  currentNightStep: AutoGMNightStep | null | undefined;
  gameMode: GameMode;
  preferredRole: RoleId | 'random';
  handleSwitchToActiveNightRole: () => void;
  clearSkillCutscenes: () => void;
  handleAdvanceNightStep: () => void;
  handleJumpToMyNightTurn: () => void;
  handleAdvancePhaseFast: () => void;
  onOpenChat: () => void;
  onToggleNotebook: () => void;
  /** The role card is open on top: keep the dark, drop the board and buttons behind it. */
  covered?: boolean;
  offline?: boolean;
}

/**
 * The sleeping screen. Everyone without a turn sees exactly the same thing: no role name,
 * no "your turn comes at step N". The called role is public by the game's rules.
 */
export function NightBlindfold({
  lang,
  t,
  round,
  myWakeGuidance,
  myNightStepIdx,
  nightStepIndex,
  currentNightStep,
  gameMode,
  preferredRole,
  handleSwitchToActiveNightRole,
  clearSkillCutscenes,
  handleAdvanceNightStep,
  handleJumpToMyNightTurn,
  handleAdvancePhaseFast,
  onOpenChat,
  onToggleNotebook,
  covered = false,
  offline = false,
}: NightBlindfoldProps) {
  const h = HUD[lang];
  const { kind } = useHud();
  const solo = gameMode !== 'online';
  const role = currentNightStep ? ROLES[currentNightStep.roleId].name[lang].replace(/\s*\(.*\)$/, '') : undefined;
  const turnAhead = myNightStepIdx > nightStepIndex;
  // From the deck and the round only (dead roles are still called), so every screen reads the same.
  const step = currentNightStep ? `${currentNightStep.stepIndex + 1}/${currentNightStep.totalSteps}` : '';
  const wide = kind === 'P' ? 'flex-1 min-w-0' : 'w-[200px]';
  const tool = '!w-11 !h-11 !min-w-[44px] !min-h-[44px] !p-0 pointer-events-auto';
  return (
    <>
      <div
        data-testid="night-blindfold-overlay"
        className="fixed inset-0 z-10 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 52%, transparent 0%, color-mix(in srgb, var(--color-indigo-950) 30%, transparent) 30%, color-mix(in srgb, var(--color-indigo-950) 88%, transparent) 72%, var(--color-indigo-950) 100%)',
        }}
      />
      {!covered && <HudBoard phaseName={dialLabel('night', round, lang)}>{offline ? h.offlineBoard : (
        <>
          {h.asleep(role)}
          {step && <span data-testid="night-step-count" className="whitespace-nowrap tabular-nums text-fg-muted"> · {step}</span>}
        </>
      )}</HudBoard>}

      <div
        hidden={covered}
        className={`${covered ? '!hidden ' : ''}fixed z-20 inset-x-2 bottom-2 flex flex-col items-center gap-1.5 pointer-events-none mb-[env(safe-area-inset-bottom)]`}
      >
        {!covered && <HudTip key="sleep" id="sleep" lang={lang} />}
        {solo && !myWakeGuidance.wakesTonight && gameMode === 'ai_practice' && preferredRole === 'random' && (
          <button
            type="button"
            data-testid="blindfold-switch-active-role-btn"
            onClick={handleSwitchToActiveNightRole}
            className="ui-link pointer-events-auto flex items-center gap-1.5 rounded-cut bg-surface/90 px-3 text-body font-bold text-fg cursor-pointer"
          >
            <Shuffle className="w-4 h-4" aria-hidden />
            {t.switchToNightRole}
          </button>
        )}
        <div className={`flex w-full items-center gap-1.5 ${kind === 'P' ? '' : 'justify-center'}`}>
          <IconButton label={t.drawerChatTitle} onClick={onOpenChat} className={tool}>
            <MessageSquare className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
          <IconButton label={t.notebookBtn} data-testid="toggle-notebook-btn" onClick={onToggleNotebook} className={tool}>
            <BookMarked className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
          {/* The screen says "close your eyes": neither button shouts. */}
          {solo && (
            <>
              <Button
                data-testid="blindfold-skip-step-btn"
                onClick={() => {
                  clearSkillCutscenes();
                  handleAdvanceNightStep();
                }}
                className={`pointer-events-auto !px-2 leading-tight ${wide}`}
              >
                {h.passTurn}
              </Button>
              <Button
                data-testid={turnAhead ? 'blindfold-jump-my-turn-btn' : 'blindfold-skip-night-btn'}
                onClick={turnAhead ? handleJumpToMyNightTurn : handleAdvancePhaseFast}
                className={`pointer-events-auto !px-2 leading-tight ${wide}`}
              >
                {turnAhead ? h.myTurn : h.toDawn}
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
