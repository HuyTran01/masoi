import { SkipForward } from 'lucide-react';
import { ROLES } from '../../game/roles';
import type { Language, NightSkillCutsceneEvent, RoleId } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { HUD } from '../../utils/i18nHud';
import { RoleEmblem } from '../icons/RoleEmblems';
import { IconButton } from '../ui/Button';

interface SkillCutscenePillProps {
  lang: Language;
  t: UITranslationSchema;
  activeNightScene: NightSkillCutsceneEvent;
  /** Who the skill goes to; empty when this viewer may not know. */
  targets: string;
  skipActiveSkillCutscene: () => void;
}

export function SkillCutscenePill({ lang, t, activeNightScene, targets, skipActiveSkillCutscene }: SkillCutscenePillProps) {
  const roleId = activeNightScene.kind.split('_')[0] as RoleId;
  const role = ROLES[roleId]?.name[lang].replace(/\s*\(.*\)$/, '') ?? '';
  // the Witch has two bottles: say which one this is
  const bottle = activeNightScene.kind === 'witch_heal' ? HUD[lang].witchHeals : activeNightScene.kind === 'witch_poison' ? HUD[lang].witchPoisons : '';
  const name = bottle ? `${role} ${bottle}` : role;
  return (
    <div data-testid="active-skill-cutscene-pill" className="ui-panel !bg-none pointer-events-auto flex items-center gap-2 py-0.5 pl-2 pr-0.5 max-w-[92vw] text-body font-bold">
      <RoleEmblem roleId={roleId} size={24} className="shrink-0" />
      <span className="truncate">
        {name}
        {targets && <span className="text-accent"> → {targets}</span>}
      </span>
      <IconButton label={t.skipCutsceneBtn.replace(/\s*⏭/, '')} data-testid="skip-skill-cutscene-btn" onClick={skipActiveSkillCutscene} className="shrink-0">
        <SkipForward className="w-5 h-5" strokeWidth={2.5} aria-hidden />
      </IconButton>
    </div>
  );
}
