import React, { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { ROLES } from '../game/roles';
import { Faction, Language, RoleDefinition, RoleId } from '../types/game';
import { MENU_TEXT } from '../utils/i18nMenu';
import { FactionSeal, RoleArt } from './art';
import { Button } from './ui/Button';

interface RoleEncyclopediaViewProps {
  lang: Language;
}

/** Role guide: a grid of cards; tapping one opens the big card with its rules. */
export const RoleEncyclopediaView: React.FC<RoleEncyclopediaViewProps> = ({ lang }) => {
  const m = MENU_TEXT[lang];
  const [faction, setFaction] = useState<Faction | 'all'>('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<RoleId | null>(null);

  const text = (field: { [lang: string]: string }) => field[lang] || field.vi;
  const factionName = { villager: m.villageSide, werewolf: m.wolfSide, neutral: m.thirdSide };
  const wake = (role: RoleDefinition) =>
    role.wakeOrder === 0 ? m.sleeps : role.id === 'cupid' || role.id === 'doppelganger' ? m.firstNightOnly : m.wakesAtNight;
  const q = query.trim().toLowerCase();
  const roles = Object.values(ROLES).filter(
    (r) => (faction === 'all' || r.faction === faction) && (!q || text(r.name).toLowerCase().includes(q) || text(r.description).toLowerCase().includes(q))
  );

  if (openId) {
    const role = ROLES[openId];
    return (
      <article className="space-y-3 max-w-md mx-auto">
        <Button autoFocus onClick={() => setOpenId(null)}>
          <ChevronLeft className="w-5 h-5" strokeWidth={2.5} aria-hidden />
          {m.allRoles}
        </Button>
        <div className="w-[min(240px,70%)] mx-auto rounded-cut border-2 border-edge overflow-hidden [@media(max-height:500px)]:float-left [@media(max-height:500px)]:w-[110px] [@media(max-height:500px)]:mr-3">
          <RoleArt role={role.id} className="block w-full h-auto" label={text(role.name)} />
        </div>
        <h3 className="flex items-center justify-center gap-2 font-title text-title text-accent">
          <FactionSeal faction={role.faction} size={32} label={factionName[role.faction]} />
          {text(role.name)}
        </h3>
        <p className="text-caption text-fg-muted text-center">
          {factionName[role.faction]} · {wake(role)}
        </p>
        <p className="text-body">{text(role.description)}</p>
        <p className="text-body">
          <b className="block">{m.callout}</b>
          {text(role.instructions)}
        </p>
        <p className="text-body">
          <b className="block">{m.tip}</b>
          {text(role.guideForNewbie)}
        </p>
      </article>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          type="search"
          data-testid="role-encyclopedia-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={m.searchRole}
          aria-label={m.searchRole}
          className="flex-1 min-w-0 h-12 px-3 bg-bg border-2 border-fg-muted rounded-cut text-base text-fg placeholder:text-fg-muted"
        />
        <select
          value={faction}
          onChange={(e) => setFaction(e.target.value as Faction | 'all')}
          aria-label={m.side}
          className="h-12 px-2 bg-bg border-2 border-fg-muted rounded-cut text-base text-fg cursor-pointer"
        >
          <option value="all">{m.everySide}</option>
          {(Object.keys(factionName) as Faction[]).map((f) => (
            <option key={f} value={f}>
              {factionName[f]}
            </option>
          ))}
        </select>
      </div>
      {roles.length === 0 ? (
        <p className="text-body text-fg-muted text-center py-6">{m.noRole}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] [@media(max-height:500px)]:grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2 p-0.5">
          {roles.map((role) => (
            <li key={role.id}>
              <button type="button" onClick={() => setOpenId(role.id)} className="ui-press w-full h-full flex flex-col justify-start rounded-cut border-2 border-edge overflow-hidden bg-surface-2 text-left cursor-pointer">
                <RoleArt role={role.id} className="block w-full h-auto" />
                <span className="flex items-center gap-1.5 px-1.5 py-1">
                  <FactionSeal faction={role.faction} size={20} label={factionName[role.faction]} />
                  <span className="min-w-0 text-caption leading-5 font-bold">{text(role.name)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
