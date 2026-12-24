import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, Minus, Plus, Shuffle, Smartphone, Trash2 } from 'lucide-react';
import type { Language, RoleId } from '../../types/game';
import { ROLES } from '../../game/roles';
import { BALANCE_TOLERANCE, ROLE_BALANCE, rosterBalance } from '../../game/rules';
import type { GMDeckMode, GMPlayerSeat } from '../../server/gmRooms';
import type { TranslationSchema } from '../../utils/i18n';
import { ROLE_ORDER } from '../../utils/gmRoles';
import { RoleEmblem } from '../icons/RoleEmblems';
import RolePoolPicker from '../RolePoolPicker';
import { Button, IconButton } from '../ui/Button';
import { NumericDraftInput, PrimaryCta, Qr, roleName } from './shared';
import { Stage } from './Table';
import { GmRequests } from './GmRequests';
import type { GMHostRequest } from '../../server/gmRooms';

export interface GmSetupProps {
  lang: Language;
  t: TranslationSchema;
  roomId: string;
  joinUrl: string;
  onZoomQr: () => void;
  /** Open the settings drawer on this seat (null: from the top). */
  onSettings: (seat: number | null) => void;
  seats: GMPlayerSeat[];
  deckMode: GMDeckMode;
  onDeckMode: (mode: GMDeckMode) => void;
  onCount: (n: number) => void;
  rolePool: RoleId[] | undefined;
  onRolePool: (pool: RoleId[] | undefined) => void;
  onShuffle: () => void;
  /** The roles in this match, never by seat (real cards: what the moderator counted). */
  deck: RoleId[];
  onDeck: (deck: RoleId[]) => void;
  onSuggest: () => void;
  /** Real cards: why the match cannot start yet. */
  problem: string | null;
  onAdd: (name: string) => void;
  onRemove: (index: number) => void;
  onRename: (index: number, name: string) => void;
  onRole: (index: number, role: RoleId | '') => void;
  onFreeSeat: (id: string) => void;
  duplicateNames: string[];
  warning: string;
  onStart: () => void;
  /** People from the public list waiting to be let in. */
  requests?: GMHostRequest[];
  onDecide?: (ids: string[], accept: boolean) => void;
}

const FIELD = 'min-h-12 w-full bg-bg border-2 border-fg-muted rounded-cut px-3 text-base text-fg';
const SUMMARY =
  'flex items-center gap-2 min-h-12 px-3 cursor-pointer font-bold list-none [&::-webkit-details-marker]:hidden';

/** The mat waiting for people: a seat lights up when a phone takes it, the QR lies in the middle. */
export function GmSetup(props: GmSetupProps) {
  const { lang, t, roomId, seats, deckMode, duplicateNames, warning } = props;
  const vi = lang === 'vi';
  const virtual = deckMode === 'virtual_deck';
  const joined = seats.filter((s) => Boolean(s.claimedByUserId)).length;
  const duplicates = new Set(duplicateNames.map((n) => n.toLowerCase()));

  return (
    <Stage
      testId="gm-setup-panel"
      // A long table needs wider side seats, or "10 · No role" wraps and the table outgrows the screen.
      sides={seats.length > 16 ? 17 : 14}
      plain
      players={seats.map((s) => ({ id: s.id, name: s.name, avatar: s.avatar, roleId: 'villager' as RoleId, isAlive: true }))}
      lang={lang}
      state={(_, i) => {
        const seat = seats[i];
        const lit = Boolean(seat.claimedByUserId);
        return {
          chosen: lit,
          dim: !lit,
          status: lit ? (vi ? 'đã vào bằng máy' : 'on their phone') : '',
          note: duplicates.has(seat.name.trim().toLowerCase()) ? (vi ? 'Trùng tên' : 'Same name') : null,
        };
      }}
      onPick={(p) => props.onSettings(seats.findIndex((s) => s.id === p.id))}
      center={
        // Real cards play without phones: joining is folded away until somebody wants it.
        <Joining folded={!virtual} label={vi ? 'Thêm máy người chơi' : 'Add a phone'}>
        <div data-phase="day" className="ui-panel !bg-none !bg-paper-2 w-fit max-w-full mx-auto flex flex-col items-center gap-1 !p-1.5 [@media(max-height:500px)]:gap-0 [@media(max-height:500px)]:!p-1 text-center shadow-[0_6px_0_rgb(0_0_0/.45)]">
          <p data-testid="gm-host-room-code" className="font-title text-title [@media(max-height:500px)]:text-name leading-tight [@media(max-height:500px)]:leading-tight tracking-[0.06em] text-accent">
            {roomId}
          </p>
          <button
            type="button"
            data-testid="gm-room-qr"
            onClick={props.onZoomQr}
            aria-label={`${t.gmZoomQr.replace(/^🔍\s*/, '')} (${roomId})`}
            className="max-w-full bg-ivory p-1.5 border-[3px] border-ink rounded-cut cursor-pointer"
          >
            <Qr url={props.joinUrl} label={`QR ${roomId}`} className={`block max-w-full aspect-square h-auto w-44 lg:w-60 [@media(max-height:500px)]:w-28 [@media(max-height:700px)_and_(min-height:501px)]:w-36 ${seats.length > 16 ? '[@media(min-height:701px)_and_(max-width:1023px)]:w-32' : ''}`} />
          </button>
        </div>
        </Joining>
      }
      read={
        <div className="text-center space-y-1.5">
          <GmRequests lang={lang} requests={props.requests ?? []} onDecide={(ids, accept) => props.onDecide?.(ids, accept)} />
          {/* With real cards nobody is waited for: no count until a phone is in. */}
          {(virtual || joined > 0) && (
            <p data-testid={virtual && joined < seats.length ? 'gm-phones-waiting' : undefined} role="status" className={`font-title ${seats.length > 16 ? 'text-lead lg:text-name' : 'text-name'}`}>
              <Smartphone className="w-5 h-5 inline -mt-1 mr-1.5" aria-hidden />
              {joined}/{seats.length} {vi ? 'máy đã vào' : 'phones joined'}
            </p>
          )}
          {duplicateNames.length > 0 && (
            <p role="alert" data-testid="gm-duplicate-names-warning" className="ui-panel p-2 font-bold text-sm">
              <AlertTriangle className="w-4 h-4 inline -mt-0.5 mr-1.5 text-accent" aria-hidden />
              {vi ? `Trùng tên: ${duplicateNames.join(', ')}. Đổi tên để gọi không nhầm.` : `Same name twice: ${duplicateNames.join(', ')}. Rename to avoid mix-ups.`}
            </p>
          )}
          {warning && (
            <p role="alert" className="ui-panel p-2 font-bold text-sm border-danger">
              <AlertTriangle className="w-4 h-4 inline -mt-0.5 mr-1.5 text-danger" aria-hidden />
              {warning}
            </p>
          )}
        </div>
      }
      footer={
        <PrimaryCta data-testid="gm-start-match-btn" onClick={props.onStart} disabled={Boolean(props.problem)} lockedLabel={props.problem}>
          {virtual ? (vi ? 'Chia bài, bắt đầu' : 'Deal and start') : vi ? 'Bắt đầu Đêm 1' : 'Start Night 1'}
        </PrimaryCta>
      }
    />
  );
}

/** The room code and QR: in the open when the app deals, behind one button otherwise. */
function Joining({ folded, label, children }: { folded: boolean; label: string; children: React.ReactNode }) {
  if (!folded) return <>{children}</>;
  return (
    <details className="w-fit max-w-full mx-auto space-y-2">
      <summary data-testid="gm-add-phones-btn" className="ui-plaque min-h-touch mx-auto flex w-fit list-none items-center gap-2 px-4 py-2 font-bold cursor-pointer [&::-webkit-details-marker]:hidden">
        <Smartphone className="w-5 h-5" aria-hidden />
        {label}
      </summary>
      {children}
    </details>
  );
}

/** Everything that is set once, in the drawer. `focusSeat`: opened by tapping that seat. */
export function GmSettings({ focusSeat, ...props }: GmSetupProps & { focusSeat: number | null }) {
  const { lang, t, seats, deckMode, duplicateNames, deck } = props;
  const vi = lang === 'vi';
  const virtual = deckMode === 'virtual_deck';
  const [newName, setNewName] = useState('');
  const assigned = seats.filter((s) => s.roleId).map((s) => s.roleId as RoleId);
  const score = rosterBalance(virtual ? assigned : deck);
  const verdict =
    Math.abs(score) <= BALANCE_TOLERANCE
      ? vi ? 'Cân bằng' : 'Balanced'
      : score > 0
        ? vi ? 'Lợi Dân' : 'Village-favored'
        : vi ? 'Lợi Sói' : 'Wolf-favored';
  const duplicates = new Set(duplicateNames.map((n) => n.toLowerCase()));

  const add = () => {
    props.onAdd(newName);
    setNewName('');
  };

  // After the drawer's own focus, put the cursor in the tapped seat's name.
  useEffect(() => {
    if (focusSeat === null) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-testid="gm-seat-card-${focusSeat + 1}"] input`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusSeat]);

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={vi ? 'Cách chia bài' : 'Deck'} className="grid grid-cols-2 border-2 border-edge rounded-cut overflow-hidden">
        {(
          [
            ['virtual_deck', 'gm-mode-virtual-deck-btn', vi ? 'Chia bài qua máy' : 'Deal to phones'],
            ['physical_cards', 'gm-mode-physical-cards-btn', vi ? 'Có bộ bài thật' : 'Real cards'],
          ] as const
        ).map(([mode, testId, label]) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={deckMode === mode}
            data-testid={testId}
            onClick={() => props.onDeckMode(mode)}
            className={`min-h-12 px-2 font-bold text-sm cursor-pointer ${deckMode === mode ? 'bg-accent text-bg' : 'bg-surface text-fg'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="ui-panel !p-0 divide-y-2 divide-edge">
      <div className="flex items-center justify-between gap-2 p-2 pl-4">
        <span className="font-bold">{vi ? 'Số người' : 'Players'}</span>
        <div className="flex items-center gap-2">
          <IconButton label={vi ? 'Bớt một người' : 'One player fewer'} data-testid="gm-custom-count-dec" onClick={() => props.onCount(seats.length - 1)} disabled={seats.length <= 4}>
            <Minus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
          <NumericDraftInput
            min={4}
            max={20}
            data-testid="gm-custom-count-input"
            aria-label={vi ? 'Số người chơi' : 'Number of players'}
            value={seats.length}
            onCommit={props.onCount}
            className="w-14 h-12 text-center bg-transparent font-title text-[1.625rem] text-fg rounded-cut"
          />
          <IconButton label={vi ? 'Thêm một người' : 'One more player'} data-testid="gm-custom-count-inc" onClick={() => props.onCount(seats.length + 1)} disabled={seats.length >= 20}>
            <Plus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
        </div>
      </div>

      {/* Real cards: count them; who holds which is found out on the first night. */}
      {!virtual && (
        <details open className="group">
          <summary data-testid="gm-deck-toggle" className={SUMMARY}>
            <span className="flex-1">
              {vi ? 'Bộ vai' : 'Deck'} <span className="tabular-nums" data-testid="gm-deck-total">{deck.length}/{seats.length}</span>
            </span>
            <span data-testid="gm-balance-score" aria-live="polite" className="text-sm text-fg-muted">
              {verdict} ({score > 0 ? '+' : ''}
              {score})
            </span>
            <ChevronDown className="w-5 h-5 group-open:rotate-180" aria-hidden />
          </summary>
          <div className="p-2 pt-0 space-y-2">
            <ul className="space-y-1">
              {ROLE_ORDER.map((id) => {
                const n = deck.filter((r) => r === id).length;
                const name = roleName(id, lang);
                return (
                  <li key={id} className={`flex items-center gap-2 ${n ? 'font-bold' : 'text-fg-muted'}`}>
                    <RoleEmblem roleId={id} size={32} className={`shrink-0 ${n ? '' : 'opacity-50'}`} />
                    <span className="flex-1 min-w-0">{name}</span>
                    <IconButton label={vi ? `Bớt ${name}` : `One ${name} fewer`} data-testid={`gm-deck-dec-${id}`} disabled={!n} className="disabled:opacity-30" onClick={() => props.onDeck(deck.filter((r, i) => r !== id || i !== deck.indexOf(id)))}>
                      <Minus className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                    </IconButton>
                    <span data-testid={`gm-deck-count-${id}`} className="w-6 text-center font-title text-name tabular-nums">{n}</span>
                    <IconButton label={vi ? `Thêm ${name}` : `One more ${name}`} data-testid={`gm-deck-inc-${id}`} disabled={deck.length >= 20} className="disabled:opacity-30" onClick={() => props.onDeck([...deck, id])}>
                      <Plus className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
            <Button data-testid="gm-deck-suggest-btn" onClick={props.onSuggest} className="w-full">
              <Shuffle className="w-5 h-5" aria-hidden />
              {vi ? `Gợi ý cho ${seats.length} người` : `Suggest for ${seats.length}`}
            </Button>
          </div>
        </details>
      )}

      {/* Optional with real cards: a role typed here, or on the player's phone, is not asked for again. */}
      <details key={deckMode} open={focusSeat !== null} className="group">
        <summary data-testid="gm-player-list-toggle" className={SUMMARY}>
          <span className="flex-1">{vi ? 'Tên & vai' : 'Names & roles'}</span>
          <ChevronDown className="w-5 h-5 group-open:rotate-180" aria-hidden />
        </summary>
        <div className="p-3 pt-0 space-y-3">
          <ul className="space-y-3">
            {seats.map((seat, i) => (
              <li key={seat.id} data-testid={`gm-seat-card-${i + 1}`} className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="w-7 shrink-0 text-sm font-bold text-accent tabular-nums">#{i + 1}</span>
                  <input
                    type="text"
                    value={seat.name}
                    onChange={(e) => props.onRename(i, e.target.value)}
                    aria-label={vi ? `Tên người chơi #${i + 1}` : `Player #${i + 1} name`}
                    className={`${FIELD} !w-auto flex-1 min-w-0 ${duplicates.has(seat.name.trim().toLowerCase()) ? '!border-danger' : ''}`}
                  />
                  <IconButton variant="danger" label={vi ? `Xóa ${seat.name}` : `Remove ${seat.name}`} onClick={() => props.onRemove(i)} disabled={seats.length <= 4} className="disabled:opacity-40">
                    <Trash2 className="w-5 h-5" aria-hidden />
                  </IconButton>
                </div>
                <div className="flex items-center gap-1.5 pl-[2.125rem]">
                  <select
                    value={seat.roleId || ''}
                    onChange={(e) => props.onRole(i, e.target.value as RoleId | '')}
                    aria-label={vi ? `Vai của ${seat.name}` : `Role of ${seat.name}`}
                    className={`${FIELD} !text-sm flex-1 min-w-0`}
                  >
                    <option value="">{vi ? 'Chưa có vai' : 'No role yet'}</option>
                    {Object.values(ROLES).map((r) => (
                      <option key={r.id} value={r.id}>
                        {roleName(r.id, lang)} ({ROLE_BALANCE[r.id] > 0 ? '+' : ''}
                        {ROLE_BALANCE[r.id]})
                      </option>
                    ))}
                  </select>
                  {seat.claimedByUserId && (
                    <Button variant="ghost" onClick={() => props.onFreeSeat(seat.id)} className="shrink-0 !px-1 !text-sm">
                      {vi ? 'Gỡ máy' : 'Free seat'}
                    </Button>
                  )}
                </div>
                {/* "Free seat" already says a phone holds it. */}
                {seat.roleSource === 'self_input' && <p className="pl-[2.125rem] text-xs text-calm font-bold">{vi ? 'tự nhập bài' : 'picked own card'}</p>}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder={vi ? 'Thêm người theo tên' : 'Add a player by name'}
              aria-label={vi ? 'Tên người muốn thêm' : 'Name to add'}
              className={`${FIELD} flex-1 min-w-0`}
            />
            <Button onClick={add}>{t.gmAddBtn}</Button>
          </div>
        </div>
      </details>

      {virtual && (
        <details className="group">
          <summary data-testid="gm-deck-toggle" className={SUMMARY}>
            <span className="flex-1">{vi ? 'Bộ vai' : 'Deck'}</span>
            <span data-testid="gm-balance-score" aria-live="polite" className="text-sm text-fg-muted">
              {verdict} ({score > 0 ? '+' : ''}
              {score})
            </span>
            <ChevronDown className="w-5 h-5 group-open:rotate-180" aria-hidden />
          </summary>
          <div className="p-3 pt-0 space-y-3">
            <RolePoolPicker value={props.rolePool} onChange={props.onRolePool} lang={lang} playerCount={seats.length} />
            <Button onClick={props.onShuffle} className="w-full">
              <Shuffle className="w-5 h-5" aria-hidden />
              {vi ? 'Chia lại ngẫu nhiên' : 'Reshuffle roles'}
            </Button>
          </div>
        </details>
      )}
      </div>
    </div>
  );
}
