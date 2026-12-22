import React from 'react';
import { ROLES } from '../game/roles';
import type { Language, RoleId } from '../types/game';
import { UI_TEXT } from '../utils/i18n';
import { RoleEmblem } from './icons/RoleEmblems';
import { Sheet } from './ui/Sheet';

interface RoleListModalProps {
  lang: Language;
  /** Public composition of the match (one entry per dealt seat) or, before it is known, the enabled pool. Never per-player. */
  roleIds: RoleId[];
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

export const RoleListModal: React.FC<RoleListModalProps> = ({ lang, roleIds, onClose }) => {
  const t = UI_TEXT[lang];
  const counts = new Map<RoleId, number>();
  for (const id of roleIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const wolfTotal = countWolfSeats(roleIds);

  return (
    <Sheet title={t.rolesInPlay} closeLabel={t.closeAction} onClose={onClose} data-testid="role-list-modal">
        <p className="text-[11px] text-fg-muted mb-1">{t.rolesInPlayNote}</p>
        {wolfTotal > 0 && (
          <div
            data-testid="role-list-wolf-total"
            title={`${t.rolesWolfTotal}: ${wolfTotal}`}
            aria-label={`${t.rolesWolfTotal}: ${wolfTotal}`}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-black text-danger"
          >
            <RoleEmblem roleId="werewolf" className="w-4 h-4 shrink-0" />
            <span>{t.rolesWolfTotal}: <span className="font-mono text-accent">{wolfTotal}</span></span>
          </div>
        )}
        {FACTIONS.map((f) => {
          const rows = [...counts.keys()].filter((id) => ROLES[id]?.faction === f.key);
          if (rows.length === 0) return null;
          return (
            <section key={f.key} className="mb-2" data-testid={`role-list-${f.key}`}>
              <h3 className={`text-[11px] font-black uppercase tracking-wide border-b pb-0.5 mb-1 ${f.tone}`}>
                {t[f.label]}
              </h3>
              <ul className="space-y-1">
                {rows.map((id) => {
                  const r = ROLES[id];
                  const n = counts.get(id) ?? 1;
                  return (
                    <li key={id} className="flex items-start gap-2 min-w-0" data-testid={`role-list-item-${id}`}>
                      <RoleEmblem roleId={id} className="w-5 h-5 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-fg">
                          {r.name[lang] || r.name.en}
                          {n > 1 && <span className="ml-1 font-mono text-accent">×{n}</span>}
                        </div>
                        <div className="text-[11px] leading-snug text-fg-muted line-clamp-2" title={r.description[lang]}>
                          {firstSentence(r.description[lang] || r.description.en)}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
    </Sheet>
  );
};
