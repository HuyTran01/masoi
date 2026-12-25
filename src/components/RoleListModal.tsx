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
    { id: 'notebook' as const, label: lang === 'vi' ? 'Nhật ký' : 'Log', show: onShowNotebook },
    { id: 'roles' as const, label: lang === 'vi' ? 'Vai trong ván' : 'Roles', show: onShowRoles },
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
          className={`min-h-11 px-3 sm:max-[720px]:px-1.5 rounded-cut border-b-4 text-[0.9375rem] font-bold whitespace-nowrap cursor-pointer ${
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
  onShowNotebook?: () => void;
  onClose: () => void;
}

const FACTIONS = [
  { key: 'villager', label: 'rolesFactionVillage', tone: 'text-calm border-calm' },
  { key: 'werewolf', label: 'rolesFactionWolf', tone: 'text-danger border-danger' },
  { key: 'neutral', label: 'rolesFactionThird', tone: 'text-accent border-accent' },
] as const;

/** Fixed for the whole match: counts the public deck only, never who is alive or who holds what. */
export function countWolfSeats(roleIds: RoleId[]): number {
  return roleIds.filter((id) => ROLES[id]?.faction === 'werewolf').length;
}

export const RoleListModal: React.FC<RoleListModalProps> = ({ lang, roleIds, onShowNotebook, onClose }) => {
  const t = UI_TEXT[lang];
  const counts = new Map<RoleId, number>();
  for (const id of roleIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const wolfTotal = countWolfSeats(roleIds);

  return (
    <div className="relative z-[55] [:root:has([data-news])_&]:z-[39] max-sm:[&_[role=dialog]]:!max-h-[60dvh] sm:[&_[role=dialog]]:!w-[max(17rem,min(22rem,50vw-4rem))] sm:[@media(max-height:500px)]:[&_[role=dialog]]:!w-[min(22rem,50vw-2.75rem)]">
    <Sheet
      title={<DrawerTabs lang={lang} active="roles" onShowNotebook={onShowNotebook} />}
      closeLabel={t.closeAction}
      onClose={onClose}
      modal={false}
      data-testid="role-list-modal"
    >
      <div className="h-[calc(60dvh-5rem)] [@media(max-height:500px)]:h-auto sm:h-auto">
        {FACTIONS.map((f) => {
          const rows = [...counts.keys()].filter((id) => ROLES[id]?.faction === f.key);
          if (rows.length === 0) return null;
          return (
            <section key={f.key} className="mb-3" data-testid={`role-list-${f.key}`}>
              <h3 className={`flex items-center gap-1.5 text-caption font-bold font-body border-b-2 pb-0.5 mb-1.5 ${f.tone}`}>
                <FactionSeal faction={f.key} size={22} />
                {t[f.label]}
                {f.key === 'werewolf' && (
                  <span data-testid="role-list-wolf-total" className="tabular-nums" aria-label={`${t.rolesWolfTotal}: ${wolfTotal}`}>
                    · {wolfTotal}
                  </span>
                )}
              </h3>
              <ul>
                {rows.map((id) => {
                  const r = ROLES[id];
                  const n = counts.get(id) ?? 1;
                  return (
                    // Name and count at a glance; what the role does is one tap away.
                    <li key={id} className="min-w-0" data-testid={`role-list-item-${id}`}>
                      <details>
                        <summary className="min-h-12 flex items-center gap-2.5 cursor-pointer">
                          <RoleEmblem roleId={id} size={36} className="shrink-0" />
                          <span className="text-[0.9375rem] font-bold">
                            {r.name[lang] || r.name.en}
                            {n > 1 && <span className="ml-1 text-accent tabular-nums">×{n}</span>}
                          </span>
                        </summary>
                        <p className="text-caption text-fg-muted pb-2 pl-[2.875rem]">{r.description[lang] || r.description.en}</p>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </Sheet>
    </div>
  );
};
