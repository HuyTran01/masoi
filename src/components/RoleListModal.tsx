import React from 'react';
import { X } from 'lucide-react';
import { ROLES } from '../game/roles';
import type { Language, RoleId } from '../types/game';
import { UI_TEXT } from '../utils/i18n';
import { RoleEmblem } from './icons/RoleEmblems';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface RoleListModalProps {
  lang: Language;
  /** Public composition of the match (one entry per dealt seat) or, before it is known, the enabled pool. Never per-player. */
  roleIds: RoleId[];
  onClose: () => void;
}

const FACTIONS = [
  { key: 'villager', label: 'rolesFactionVillage', tone: 'text-emerald-300 border-emerald-500/50' },
  { key: 'werewolf', label: 'rolesFactionWolf', tone: 'text-red-300 border-red-500/50' },
  { key: 'neutral', label: 'rolesFactionThird', tone: 'text-purple-300 border-purple-500/50' },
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
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef);
  const t = UI_TEXT[lang];
  const counts = new Map<RoleId, number>();
  for (const id of roleIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const wolfTotal = countWolfSeats(roleIds);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.rolesInPlay}
      data-testid="role-list-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pointer-events-auto bg-black/70"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[85dvh] overflow-y-auto bg-[#18110d] border border-wood-border rounded-2xl p-3 sm:p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 className="text-sm sm:text-base font-extrabold text-[#f5b82e]">{t.rolesInPlay}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeAction}
            title={t.closeAction}
            className="p-2 min-w-[36px] min-h-[36px] rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 bg-[#1c130c] border border-[#6b4a2e] text-[#f6ebd8] cursor-pointer"
          >
            <X className="w-4 h-4 mx-auto" aria-hidden />
          </button>
        </div>
        <p className="text-[11px] text-parchment-muted mb-1">{t.rolesInPlayNote}</p>
        {wolfTotal > 0 && (
          <div
            data-testid="role-list-wolf-total"
            title={`${t.rolesWolfTotal}: ${wolfTotal}`}
            aria-label={`${t.rolesWolfTotal}: ${wolfTotal}`}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-black text-red-300"
          >
            <RoleEmblem roleId="werewolf" className="w-4 h-4 shrink-0" />
            <span>{t.rolesWolfTotal}: <span className="font-mono text-gold-400">{wolfTotal}</span></span>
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
                        <div className="text-xs font-bold text-parchment-100">
                          {r.name[lang] || r.name.en}
                          {n > 1 && <span className="ml-1 font-mono text-gold-400">×{n}</span>}
                        </div>
                        <div className="text-[11px] leading-snug text-parchment-200 line-clamp-2" title={r.description[lang]}>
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
      </div>
    </div>
  );
};
