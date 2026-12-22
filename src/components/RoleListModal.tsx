import React from 'react';
import { ROLES } from '../game/roles';
import type { Language, RoleId } from '../types/game';
import { UI_TEXT } from '../utils/i18n';
import { RoleEmblem } from './icons/RoleEmblems';
import { FactionSeal } from './art/FactionSeal';
import { Sheet } from './ui/Sheet';

/** "Notebook | Roles": one drawer, two tabs, so the two HUD buttons open the same place. */
export function DrawerTabs({ lang, active, onShowNotebook, onShowRoles }: {
  lang: Language;
  active: 'notebook' | 'roles';
  onShowNotebook?: () => void;
  onShowRoles?: () => void;
}) {
  const tabs = [
    { id: 'notebook' as const, label: lang === 'vi' ? 'Sổ tay' : 'Notebook', show: onShowNotebook },
    { id: 'roles' as const, label: lang === 'vi' ? 'Các vai' : 'Roles', show: onShowRoles },
  ].filter((tab) => tab.id === active || tab.show);
  return (
    <span role="tablist" className="flex gap-1 font-body">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === active}
          data-testid={`drawer-tab-${tab.id}`}
          onClick={tab.id === active ? undefined : tab.show}
          className={`min-h-11 px-3 rounded-cut border-b-4 text-[0.9375rem] font-bold whitespace-nowrap cursor-pointer ${
            tab.id === active ? 'bg-surface-2 border-accent text-fg' : 'border-transparent text-fg-muted'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </span>
  );
}

interface RoleListModalProps {
  lang: Language;
  /** Public composition of the match (one entry per dealt seat) or, before it is known, the enabled pool. Never per-player. */
  roleIds: RoleId[];
  /** Public head count (deaths are announced); never which roles died. */
  alive?: number;
  total?: number;
  onShowNotebook?: () => void;
  onClose: () => void;
}

const FACTIONS = [
  { key: 'villager', label: 'rolesFactionVillage', tone: 'text-calm border-calm' },
  { key: 'werewolf', label: 'rolesFactionWolf', tone: 'text-danger border-danger' },
  { key: 'neutral', label: 'rolesFactionThird', tone: 'text-accent border-accent' },
] as const;

/** First sentence only: one short line per role keeps the list scannable on a phone. */
function firstSentence(text: string): string {
  const m = text.match(/^.*?[.!?。](?=\s|$)/);
  return (m ? m[0] : text).trim();
}

/** Fixed for the whole match: counts the public deck only, never who is alive or who holds what. */
export function countWolfSeats(roleIds: RoleId[]): number {
  return roleIds.filter((id) => ROLES[id]?.faction === 'werewolf').length;
}

export const RoleListModal: React.FC<RoleListModalProps> = ({ lang, roleIds, alive, total, onShowNotebook, onClose }) => {
  const t = UI_TEXT[lang];
  const counts = new Map<RoleId, number>();
  for (const id of roleIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const wolfTotal = countWolfSeats(roleIds);

  return (
    <Sheet
      title={<DrawerTabs lang={lang} active="roles" onShowNotebook={onShowNotebook} />}
      closeLabel={t.closeAction}
      onClose={onClose}
      modal={false}
      data-testid="role-list-modal"
    >
      <div className="h-[calc(70dvh-5rem)] [@media(max-height:500px)]:h-auto sm:h-auto">
        {alive !== undefined && total !== undefined && (
          <p className="text-name font-title tabular-nums">
            {alive}/{total} {t.aliveSuffix}
          </p>
        )}
        <p className="text-caption text-fg-muted mb-2">{t.rolesInPlayNote}</p>
        {wolfTotal > 0 && (
          <p data-testid="role-list-wolf-total" className="mb-2 flex items-center gap-1.5 text-[0.875rem] font-bold text-danger">
            <RoleEmblem roleId="werewolf" size={20} />
            {t.rolesWolfTotal}: <span className="tabular-nums">{wolfTotal}</span>
          </p>
        )}
        {FACTIONS.map((f) => {
          const rows = [...counts.keys()].filter((id) => ROLES[id]?.faction === f.key);
          if (rows.length === 0) return null;
          return (
            <section key={f.key} className="mb-3" data-testid={`role-list-${f.key}`}>
              <h3 className={`flex items-center gap-1.5 text-caption font-bold font-body border-b-2 pb-0.5 mb-1.5 ${f.tone}`}>
                <FactionSeal faction={f.key} size={22} />
                {t[f.label]}
              </h3>
              <ul className="space-y-2">
                {rows.map((id) => {
                  const r = ROLES[id];
                  const n = counts.get(id) ?? 1;
                  return (
                    <li key={id} className="flex items-start gap-2.5 min-w-0" data-testid={`role-list-item-${id}`}>
                      <RoleEmblem roleId={id} size={40} className="shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[0.9375rem] font-bold">
                          {r.name[lang] || r.name.en}
                          {n > 1 && <span className="ml-1 text-accent tabular-nums">×{n}</span>}
                        </p>
                        <p className="text-caption text-fg-muted" title={r.description[lang]}>
                          {firstSentence(r.description[lang] || r.description.en)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </Sheet>
  );
};
