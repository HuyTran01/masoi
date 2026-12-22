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
}: NightBlindfoldProps) {
  const h = HUD[lang];
  const { kind } = useHud();
  const solo = gameMode !== 'online';
  const role = currentNightStep ? ROLES[currentNightStep.roleId].name[lang].replace(/\s*\(.*\)$/, '') : undefined;
  const turnAhead = myNightStepIdx > nightStepIndex;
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
      <HudBoard phaseName={dialLabel('night', round, lang)}>{h.asleep(role)}</HudBoard>

      <div
        className={`fixed z-20 inset-x-2 bottom-2 flex flex-col items-center gap-1.5 pointer-events-none mb-[env(safe-area-inset-bottom)]`}
      >
        <HudTip key="sleep" id="sleep" lang={lang} />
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
          {solo && (
            <>
              <button
                type="button"
                data-testid="blindfold-skip-step-btn"
                onClick={() => {
                  clearSkillCutscenes();
                  handleAdvanceNightStep();
                }}
                className="ui-link pointer-events-auto shrink-0 max-w-[104px] rounded-cut bg-surface/90 px-2 text-body font-bold leading-tight text-fg cursor-pointer"
              >
                {h.oneStep}
              </button>
              <Button
                variant="primary"
                data-testid={turnAhead ? 'blindfold-jump-my-turn-btn' : 'blindfold-skip-night-btn'}
                onClick={turnAhead ? handleJumpToMyNightTurn : handleAdvancePhaseFast}
                className={`pointer-events-auto !px-3 ${kind === 'P' ? 'flex-1 !min-h-[58px] !text-[19px]' : kind === 'S' ? 'w-[260px] !min-h-[50px] !text-[18px]' : 'w-[300px] !min-h-[56px]'}`}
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
