import { ROLES } from '../../game/roles';
import type { Language, NightSkillCutsceneEvent, RoleId } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';

interface SkillCutscenePillProps {
  lang: Language;
  t: UITranslationSchema;
  activeNightScene: NightSkillCutsceneEvent;
  skipActiveSkillCutscene: () => void;
}

export function SkillCutscenePill({
  lang,
  t,
  activeNightScene,
  skipActiveSkillCutscene,
}: SkillCutscenePillProps) {
  return (
    <div
      data-testid="active-skill-cutscene-pill"
      className="pointer-events-auto flex items-center gap-2 px-3 py-1 rounded-full bg-[#1b1126]/95 border border-[#e89c3e] text-[11px] sm:text-xs font-extrabold text-[#fef3c7] shadow-2xl max-w-[92vw]"
    >
      <span className="truncate">{activeNightScene.label || ROLES[activeNightScene.kind.split('_')[0] as RoleId]?.name[lang] || ''}</span>
      <button
        type="button"
        data-testid="skip-skill-cutscene-btn"
        onClick={skipActiveSkillCutscene}
        className="px-2.5 py-0.5 rounded-full bg-[#b84b10] hover:bg-[#d15916] border border-[#fbc266]/70 text-white text-[10px] sm:text-[11px] font-black cursor-pointer shrink-0"
      >
        {t.skipCutsceneBtn}
      </button>
    </div>
  );
}
