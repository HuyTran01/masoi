import { ROLES } from '../game/roles';
import { ALWAYS_ON_ROLES, ROLE_BALANCE, sanitizeRolePool } from '../game/rules';
import type { Language, RoleId } from '../types/game';

interface RolePoolPickerProps {
  value: RoleId[] | undefined;
  onChange: (next: RoleId[] | undefined) => void;
  lang: Language;
  disabled?: boolean;
}

/** Toggle chips choosing which roles the random dealer may use (undefined = all). */
export default function RolePoolPicker({ value, onChange, lang, disabled }: RolePoolPickerProps) {
  const vi = lang === 'vi';
  const isOn = (id: RoleId) => !value || value.includes(id);
  const toggle = (id: RoleId) => {
    const current = Object.keys(ROLES).filter((r) => isOn(r as RoleId)) as RoleId[];
    onChange(sanitizeRolePool(isOn(id) ? current.filter((r) => r !== id) : [...current, id]));
  };

  return (
    <div data-testid="role-pool-picker" className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
          {vi ? '🎲 Vai được phép bốc ngẫu nhiên' : '🎲 Roles in the random pool'}
        </span>
        <button
          type="button"
          disabled={disabled || !value}
          onClick={() => onChange(undefined)}
          data-compact-touch
          className="text-[10px] px-2 py-0.5 rounded border border-slate-600 text-slate-200 disabled:opacity-40 cursor-pointer focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          {vi ? 'Tất cả' : 'All'}
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {Object.values(ROLES).map((r) => {
          const locked = ALWAYS_ON_ROLES.includes(r.id);
          const on = isOn(r.id);
          const w = ROLE_BALANCE[r.id];
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              disabled={disabled || locked}
              title={locked ? (vi ? 'Luôn có' : 'Always on') : undefined}
              data-compact-touch
              onClick={() => toggle(r.id)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-default ${
                on
                  ? 'bg-amber-500/90 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-400 border-slate-700 line-through'
              }`}
            >
              {r.name[lang] || r.name.en} ({w > 0 ? '+' : ''}{w})
            </button>
          );
        })}
      </div>
    </div>
  );
}
