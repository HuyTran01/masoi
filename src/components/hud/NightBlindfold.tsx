import { useSecondsLeft, type Countdown } from '../ui/countdown';
import { Eye, FastForward, Moon, Shuffle, SkipForward, Sun } from 'lucide-react';
import { type AutoGMNightStep, type getHumanRoleWakeGuidance, stripMarkdownAsterisks } from '../../game/autoGM';
import { ROLES } from '../../game/roles';
import type { GameMode, Language, RoleId } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { tr } from '../../utils/tr';

interface NightBlindfoldProps {
  lang: Language;
  t: UITranslationSchema;
  myRole: (typeof ROLES)[RoleId];
  myWakeGuidance: ReturnType<typeof getHumanRoleWakeGuidance>;
  myNightStepIdx: number;
  nightStepIndex: number;
  currentNightStep: AutoGMNightStep | null | undefined;
  gameMode: GameMode;
  preferredRole: RoleId | 'random';
  handleSwitchToActiveNightRole: () => void;
  countdown: Countdown;
  clearSkillCutscenes: () => void;
  handleAdvanceNightStep: () => void;
  handleJumpToMyNightTurn: () => void;
  hasClosedEyesTonight: boolean;
  setHasClosedEyesTonight: (closed: boolean) => void;
  handleAdvancePhaseFast: () => void;
}

export function NightBlindfold({
  lang,
  t,
  myRole,
  myWakeGuidance,
  myNightStepIdx,
  nightStepIndex,
  currentNightStep,
  gameMode,
  preferredRole,
  handleSwitchToActiveNightRole,
  countdown,
  clearSkillCutscenes,
  handleAdvanceNightStep,
  handleJumpToMyNightTurn,
  hasClosedEyesTonight,
  setHasClosedEyesTonight,
  handleAdvancePhaseFast,
}: NightBlindfoldProps) {
  const timerSeconds = useSecondsLeft(countdown);
  return (
    <div
      data-testid="night-blindfold-overlay"
      className="fixed inset-0 z-10 pointer-events-none flex flex-col items-center justify-end pb-4 sm:pb-6 px-3 transition-opacity duration-500"
      style={{
        background:
          'radial-gradient(circle at 50% 48%, rgba(0,0,0,0) 0%, rgba(1,2,6,0.22) 34%, rgba(1,1,4,0.82) 78%, rgba(0,0,2,0.95) 100%)',
      }}
    >
      {/* Compact bottom bar so the glowing campfire embers remain starkly visible in the dark center! */}
      <div className="max-w-xl w-full agrou-wood-panel !bg-[#120c08]/92 !border-[#6e4e31] rounded-2xl px-2.5 py-1.5 shadow-2xl space-y-1 pointer-events-auto">
        <div className="flex items-center gap-1.5 min-w-0">
          <Moon className="w-4 h-4 text-[#d2b3ff] shrink-0" aria-hidden />
          <span className="text-xs sm:text-sm font-black text-[#fce8c3] shrink-0">
            {t.sleepingTitle(myRole.name[lang])}
          </span>
          <span
            data-testid="blindfold-wake-guidance"
            className="text-[10px] sm:text-[11px] text-[#d6be9c] truncate"
            title={`${myWakeGuidance.headline} · ${t.blindfoldEmbersSub}`}
          >
            {'· '}
            {myNightStepIdx !== -1 && myNightStepIdx < nightStepIndex
              ? tr(lang, { vi: 'Xong lượt', en: 'Done' })
              : myWakeGuidance.headline.replace(/^[^\p{L}\p{N}]+/u, '')}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          {currentNightStep && (
            <div className="flex items-center gap-1 min-w-0" title={stripMarkdownAsterisks(currentNightStep.gmNarration[lang])}>
              <span className="text-[10px] font-mono font-extrabold text-amber-300 shrink-0">
                {currentNightStep.stepIndex + 1}/{currentNightStep.totalSteps}
              </span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold border bg-amber-500 text-slate-950 border-amber-300 truncate">
                {ROLES[currentNightStep.roleId].name[lang]}
              </span>
            </div>
          )}
        <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto">
          {!myWakeGuidance.wakesTonight && gameMode === 'ai_practice' && preferredRole === 'random' && (
            <button
              type="button"
              data-testid="blindfold-switch-active-role-btn"
              onClick={handleSwitchToActiveNightRole}
              title={tr(lang, { vi: 'Đổi sang vai có kỹ năng đêm', en: 'Swap to a night-skill role' })}
              className="px-2.5 py-1 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden />
              <span>{t.switchToNightRole}</span>
            </button>
          )}
          {gameMode === 'online' ? (
            <span className="px-2.5 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-slate-300 font-bold text-[11px]">
              {`${t.waitingNightTurn} ${Math.round(timerSeconds)}s`}
            </span>
          ) : (
            <>
              <button
                type="button"
                data-testid="blindfold-skip-step-btn"
                onClick={() => {
                  clearSkillCutscenes();
                  handleAdvanceNightStep();
                }}
                className="px-2.5 py-1 rounded-xl bg-[#b84b10] hover:bg-[#d15916] border border-[#fbc266]/70 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" aria-hidden />
                <span>{t.skipNightStepBtn}</span>
              </button>
              {myNightStepIdx > nightStepIndex ? (
                <button
                  type="button"
                  data-testid="blindfold-jump-my-turn-btn"
                  onClick={handleJumpToMyNightTurn}
                  title={t.jumpToMyTurn(myRole.name[lang])}
                  className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5 fill-white" aria-hidden />
                  <span>{t.jumpToMyTurn(myRole.name[lang])}</span>
                </button>
              ) : hasClosedEyesTonight && myNightStepIdx === nightStepIndex ? (
                <button
                  type="button"
                  data-testid="blindfold-open-eyes-btn"
                  onClick={() => setHasClosedEyesTonight(false)}
                  className="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden />
                  <span>{tr(lang, { vi: 'Mở mắt', en: 'Wake up' })}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="blindfold-skip-night-btn"
                  onClick={handleAdvancePhaseFast}
                  className="px-2.5 py-1 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                >
                  <Sun className="w-3.5 h-3.5" aria-hidden />
                  <span>{t.skipNightLongBtn}</span>
                </button>
              )}
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
