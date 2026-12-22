import { ROLES } from '../../game/roles';
import type { Language, NightSkillCutsceneEvent, RoleId } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { Button } from '../ui/Button';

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
    <div data-testid="active-skill-cutscene-pill" className="ui-panel !bg-none pointer-events-auto flex items-center gap-2 py-1 pl-3 pr-1 max-w-[92vw] text-body font-bold">
      <span className="truncate">{activeNightScene.label || ROLES[activeNightScene.kind.split('_')[0] as RoleId]?.name[lang] || ''}</span>
      <Button data-testid="skip-skill-cutscene-btn" onClick={skipActiveSkillCutscene} className="shrink-0">
        {t.skipCutsceneBtn}
      </Button>
    </div>
  );
}
