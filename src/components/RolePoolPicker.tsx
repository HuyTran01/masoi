import { useMemo } from 'react';
import { Check, Dices, Scale } from 'lucide-react';
import { poolBalance } from '../game/poolBalance';
import { ROLES } from '../game/roles';
import { ALWAYS_ON_ROLES, ROLE_BALANCE, dealableRoles, inRandomDeal, sanitizeRolePool } from '../game/rules';
import type { Language, RoleId } from '../types/game';

interface RolePoolPickerProps {
  value: RoleId[] | undefined;
  onChange: (next: RoleId[] | undefined) => void;
  lang: Language;
  disabled?: boolean;
  /** Table size: the balance hint runs the real dealer for this many players. */
  playerCount: number;
  /** Chơi với máy: its default deal differs at 7 seats. */
  solo?: boolean;
  /** Roles the chosen role or storyline puts in this match whatever the random deal does. */
  forced?: RoleId[];
}

/** Toggle chips choosing which roles the random dealer may use (undefined = all). */
export default function RolePoolPicker({ value, onChange, lang, disabled, playerCount, solo, forced }: RolePoolPickerProps) {
  const vi = lang === 'vi';
  const isOn = (id: RoleId) => !value || value.includes(id);
  const toggle = (id: RoleId) => {
    const current = Object.keys(ROLES).filter((r) => isOn(r as RoleId)) as RoleId[];
    onChange(sanitizeRolePool(isOn(id) ? current.filter((r) => r !== id) : [...current, id]));
  };

  const FACTION_ORDER: Record<string, number> = { villager: 0, werewolf: 1, neutral: 2 };
  const roles = Object.values(ROLES).sort((a, b) => (FACTION_ORDER[a.faction] ?? 3) - (FACTION_ORDER[b.faction] ?? 3));
  const onRoles = roles.filter((r) => isOn(r.id));
  const poolKey = value ? [...value].sort().join(',') : 'all';
  // Enabled, but never dealt at this table size.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dealable = useMemo(() => value && dealableRoles(playerCount, value), [playerCount, poolKey]);
  const skipped = onRoles.filter(
    (r) => !forced?.includes(r.id) &&
      (!inRandomDeal(playerCount, r.id, solo && !value) || (dealable && !dealable.has(r.id) && !ALWAYS_ON_ROLES.includes(r.id))),
  );
  // The dealer always picks a roster within +-3, so the raw sum of all enabled weights means nothing; ask the dealer instead.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const verdict = useMemo(() => poolBalance(playerCount, value), [playerCount, poolKey]);
  const tone = (f: string) =>
    f === 'werewolf'
      ? { dot: 'bg-danger', on: 'border-danger text-fg', check: 'text-danger' }
      : f === 'neutral'
      ? { dot: 'bg-accent', on: 'border-accent text-fg', check: 'text-accent' }
      : { dot: 'bg-calm', on: 'border-calm text-fg', check: 'text-calm' };

  return (
    <div data-testid="role-pool-picker" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-body font-bold text-fg inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Dices className="w-4 h-4 text-accent shrink-0" aria-hidden />
          {vi ? 'Bộ vai' : 'Role pool'}
          <span className="text-caption text-fg-muted font-normal" data-testid="role-pool-summary">
            {onRoles.length}/{roles.length} {vi ? 'vai' : 'roles'}
            {/* Balanced pool: a quiet green scale. Too narrow to balance: warning scale + which side it favours. */}
            {verdict.status === 'balanced' ? (
              <span
                data-testid="role-pool-balance"
                data-balance="ok"
                title={vi ? 'Vai sẽ được chia cân bằng' : 'Roles will be dealt balanced'}
                aria-label={vi ? 'Vai sẽ được chia cân bằng' : 'Roles will be dealt balanced'}
                className="ml-2 inline-flex items-center text-calm"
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
                className={`ml-2 inline-flex items-center gap-0.5 font-bold ${verdict.status === 'wolf' ? 'text-danger' : 'text-accent'}`}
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
          className="ui-link min-h-touch px-2 text-body whitespace-nowrap shrink-0 font-bold disabled:opacity-40 cursor-pointer"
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
              title={`${full} (${w > 0 ? '+' : ''}${w})${locked ? (vi ? ' · Luôn có' : ' · Always on') : ''}${skipped.includes(r) ? (vi ? ` · Không chia ngẫu nhiên ở bàn ${playerCount} người` : ` · Not dealt at random at ${playerCount} players`) : ''}`}
              onClick={() => toggle(r.id)}
              className={`min-h-touch px-3 rounded-cut border-2 text-caption font-bold inline-flex items-center gap-1 cursor-pointer disabled:cursor-default ${
                on ? `bg-surface-2 ${tn.on}` : 'border-edge text-fg-muted'
              }`}
            >
              {on ? (
                <Check className={`w-3.5 h-3.5 ${tn.check}`} aria-hidden />
              ) : (
                <span className={`w-2 h-2 rounded-full ${tn.dot} opacity-50`} aria-hidden />
              )}
              <span className={skipped.includes(r) ? 'line-through' : undefined}>{label}</span>
            </button>
          );
        })}
      </div>
      {skipped.length > 0 && (
        <p data-testid="role-pool-skipped" className="text-caption text-fg-muted">
          {vi ? `Bàn ${playerCount} người không chia ngẫu nhiên ` : `Not dealt at random at ${playerCount} players: `}
          {skipped.map((r) => r.name[lang].replace(/\s*\(.*\)\s*$/, '')).join(', ')}.
        </p>
      )}
    </div>
  );
}
