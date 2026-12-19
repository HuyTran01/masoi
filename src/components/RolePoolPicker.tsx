import { useMemo } from 'react';
import { Check, Dices, Scale } from 'lucide-react';
import { poolBalance } from '../game/poolBalance';
import { ROLES } from '../game/roles';
import { ALWAYS_ON_ROLES, ROLE_BALANCE, sanitizeRolePool } from '../game/rules';
import type { Language, RoleId } from '../types/game';

interface RolePoolPickerProps {
  value: RoleId[] | undefined;
  onChange: (next: RoleId[] | undefined) => void;
  lang: Language;
  disabled?: boolean;
  /** Table size: the balance hint runs the real dealer for this many players. */
  playerCount: number;
}

/** Toggle chips choosing which roles the random dealer may use (undefined = all). */
export default function RolePoolPicker({ value, onChange, lang, disabled, playerCount }: RolePoolPickerProps) {
  const vi = lang === 'vi';
  const isOn = (id: RoleId) => !value || value.includes(id);
  const toggle = (id: RoleId) => {
    const current = Object.keys(ROLES).filter((r) => isOn(r as RoleId)) as RoleId[];
    onChange(sanitizeRolePool(isOn(id) ? current.filter((r) => r !== id) : [...current, id]));
  };

  const FACTION_ORDER: Record<string, number> = { villager: 0, werewolf: 1, neutral: 2 };
  const roles = Object.values(ROLES).sort((a, b) => (FACTION_ORDER[a.faction] ?? 3) - (FACTION_ORDER[b.faction] ?? 3));
  const onRoles = roles.filter((r) => isOn(r.id));
  // The dealer always picks a roster within +-3, so the raw sum of all enabled weights means nothing; ask the dealer instead.
  const poolKey = value ? [...value].sort().join(',') : 'all';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const verdict = useMemo(() => poolBalance(playerCount, value), [playerCount, poolKey]);
  const tone = (f: string) =>
    f === 'werewolf'
      ? { dot: 'bg-blood-500', on: 'border-blood-500/70 text-parchment-100', check: 'text-blood-500' }
      : f === 'neutral'
      ? { dot: 'bg-mystic-400', on: 'border-mystic-400/70 text-parchment-100', check: 'text-mystic-400' }
      : { dot: 'bg-forest-500', on: 'border-forest-500/70 text-parchment-100', check: 'text-forest-500' };

  return (
    <div data-testid="role-pool-picker" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-parchment-100 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Dices className="w-4 h-4 text-gold-400 shrink-0" aria-hidden />
          {vi ? 'Bộ vai' : 'Role pool'}
          <span className="font-mono text-parchment-200 font-medium" data-testid="role-pool-summary">
            {onRoles.length}/{roles.length} {vi ? 'vai' : 'roles'}
            {/* Balanced pool: a quiet green scale. Too narrow to balance: warning scale + which side it favours. */}
            {verdict.status === 'balanced' ? (
              <span
                data-testid="role-pool-balance"
                data-balance="ok"
                title={vi ? 'Vai sẽ được chia cân bằng' : 'Roles will be dealt balanced'}
                aria-label={vi ? 'Vai sẽ được chia cân bằng' : 'Roles will be dealt balanced'}
                className="ml-2 inline-flex items-center text-forest-500"
              >
                <Scale className="w-3.5 h-3.5" aria-hidden />
              </span>
            ) : (
              <span
                data-testid="role-pool-balance"
                data-balance={verdict.status}
                title={
                  vi
                    ? `Bộ vai quá hẹp nên không chia cân bằng được: ván sẽ ${verdict.status === 'wolf' ? 'lợi cho Sói' : 'lợi cho Dân'}. Bật thêm vai để cân bằng.`
                    : `This role pool is too narrow to balance: games will favour the ${verdict.status === 'wolf' ? 'Wolves' : 'Village'}. Enable more roles.`
                }
                aria-label={vi ? (verdict.status === 'wolf' ? 'Lợi Sói' : 'Lợi Dân') : verdict.status === 'wolf' ? 'Wolf-sided' : 'Village-sided'}
                className={`ml-2 inline-flex items-center gap-0.5 font-bold ${verdict.status === 'wolf' ? 'text-blood-500' : 'text-amber-400'}`}
              >
                <Scale className="w-3.5 h-3.5" aria-hidden />
                {vi ? (verdict.status === 'wolf' ? 'Lợi Sói' : 'Lợi Dân') : verdict.status === 'wolf' ? 'Wolf-sided' : 'Village-sided'}
              </span>
            )}
          </span>
        </span>
        <button
          type="button"
          disabled={disabled || !value}
          onClick={() => onChange(undefined)}
          data-compact-touch
          className="text-xs px-2.5 py-1 whitespace-nowrap shrink-0 rounded-lg border border-wood-border-active text-gold-400 font-semibold disabled:opacity-40 cursor-pointer focus-visible:ring-2 focus-visible:ring-gold-400"
        >
          {vi ? 'Tất cả' : 'All'}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {roles.map((r) => {
          const locked = ALWAYS_ON_ROLES.includes(r.id);
          const on = isOn(r.id);
          const w = ROLE_BALANCE[r.id];
          const tn = tone(r.faction);
          const full = r.name[lang] || r.name.en;
          const label = full.replace(/\s*\(.*\)\s*$/, '');
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              disabled={disabled || locked}
              title={`${full} (${w > 0 ? '+' : ''}${w})${locked ? (vi ? ' · Luôn có' : ' · Always on') : ''}`}
              data-compact-touch
              onClick={() => toggle(r.id)}
              className={`px-2 py-1 [@media(pointer:coarse)]:min-h-[40px] rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer focus-visible:ring-2 focus-visible:ring-gold-400 disabled:cursor-default ${
                on ? `bg-wood-800 ${tn.on}` : 'bg-wood-950 border-wood-border text-parchment-muted opacity-60'
              }`}
            >
              {on ? (
                <Check className={`w-3.5 h-3.5 ${tn.check}`} aria-hidden />
              ) : (
                <span className={`w-2 h-2 rounded-full ${tn.dot} opacity-50`} aria-hidden />
              )}
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
