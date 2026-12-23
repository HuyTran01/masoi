import React, { useState } from 'react';
import { CircleDashed, Crown, Gavel, HelpCircle, Send, ShieldCheck, Skull } from 'lucide-react';
import { Language, Phase, Player, RoleId } from '../types/game';
import { ROLES } from '../game/roles';
import {
  AgrouNotebookState,
  DeductionTrustLevel,
  PlayerNotebookNote,
} from '../game/agrouMechanics';
import { PlayerPortrait } from './PlayerPortrait';
import { RoleEmblem } from './icons/RoleEmblems';
import { Sheet } from './ui/Sheet';
import { Button } from './ui/Button';
import { DrawerTabs } from './RoleListModal';
import { tagMe } from '../utils/tagMe';

interface AgrouNotebookDrawerProps {
  isOpen: boolean;
  lang: Language;
  players: Player[];
  meId: string;
  isAlive?: boolean;
  isWolf?: boolean;
  phase?: Phase;
  selectedTargetId?: string | null;
  mayorId: string | null;
  notebook: AgrouNotebookState;
  onUpdatePlayerNote: (playerId: string, patch: Partial<PlayerNotebookNote>) => void;
  onUpdateFreeText: (text: string) => void;
  onShareSummaryToChat: () => void;
  onVotePlayer?: (playerId: string) => void;
  /** Present when the match's role list can be shown: adds the second tab. */
  onShowRoles?: () => void;
  onClose: () => void;
}

const TEXT = {
  vi: {
    close: 'Đóng sổ tay',
    private: 'Chỉ mình bạn thấy',
    alive: 'còn sống',
    mayor: 'Thị Trưởng',
    trust: { trusted: 'Tin', suspicious: 'Nghi', wolf_lock: 'Sói' },
    role: 'Vai?',
    vote: 'Bỏ phiếu cho',
    voted: 'Đã bầu',
    guess: (name: string) => `Đoán vai của ${name}`,
    unknown: 'Chưa rõ vai',
    memo: 'Ghi chú nhanh...',
    notes: 'Ghi chép của bạn',
    notesHint: 'VD: Đêm 1 không ai chết, chắc Bảo Vệ đỡ...',
    log: 'Nhật ký ván',
    shareVillage: 'Gửi vào chat Làng',
    sharePack: 'Gửi vào kênh Sói',
    ghostLocked: 'Hồn ma không gửi được vào làng',
    nightLocked: 'Ban đêm chat làng đóng',
  },
  en: {
    close: 'Close notebook',
    private: 'Only you can see this',
    alive: 'alive',
    mayor: 'Mayor',
    trust: { trusted: 'Trust', suspicious: 'Unsure', wolf_lock: 'Wolf' },
    role: 'Role?',
    vote: 'Vote for',
    voted: 'Voted',
    guess: (name: string) => `Guess ${name}'s role`,
    unknown: 'Unknown role',
    memo: 'Quick clue...',
    notes: 'Your notes',
    notesHint: 'e.g. Quiet night 1, the Bodyguard probably blocked...',
    log: 'Match log',
    shareVillage: 'Send to village chat',
    sharePack: 'Send to the pack',
    ghostLocked: 'Ghosts cannot write to the village',
    nightLocked: 'Village chat is closed at night',
  },
} as const;

/** One tap per suspicion level; the three differ by shape, then colour. */
const TRUST: { level: Exclude<DeductionTrustLevel, 'unknown'>; icon: React.ReactNode; on: string }[] = [
  { level: 'trusted', icon: <ShieldCheck className="w-5 h-5" aria-hidden />, on: 'bg-calm text-bg' },
  { level: 'suspicious', icon: <HelpCircle className="w-5 h-5" aria-hidden />, on: 'bg-accent text-bg' },
  { level: 'wolf_lock', icon: <RoleEmblem roleId="werewolf" size={24} />, on: 'bg-danger text-bg' },
];

const ROLE_IDS = Object.keys(ROLES) as RoleId[];
const CELL = 'shrink-0 w-11 h-11 grid place-items-center rounded-cut border-2 cursor-pointer';

export const AgrouNotebookDrawer: React.FC<AgrouNotebookDrawerProps> = ({
  isOpen,
  lang,
  players,
  meId,
  isAlive = true,
  isWolf = false,
  phase,
  selectedTargetId = null,
  mayorId,
  notebook,
  onUpdatePlayerNote,
  onUpdateFreeText,
  onShareSummaryToChat,
  onVotePlayer,
  onShowRoles,
  onClose,
}) => {
  const [openRow, setOpenRow] = useState<string | null>(null);
  if (!isOpen) return null;
  const t = TEXT[lang] || TEXT.en;

  // Share goes to the channel the button names: village by day, the pack for a living wolf at night.
  const isGhostShareLocked = !isAlive && phase !== 'game_over';
  const isNightShareLocked = phase === 'night' && isAlive && !isWolf;
  const canShare = !isGhostShareLocked && !isNightShareLocked;
  const toPack = phase === 'night' && isAlive && isWolf;

  return (
    <div className="relative z-[55]">
      <Sheet
        title={<DrawerTabs lang={lang} active="notebook" onShowRoles={onShowRoles} />}
        closeLabel={t.close}
        onClose={onClose}
        modal={phase === 'game_over'}
        data-testid="agrou-notebook-drawer"
        footer={
          <>
            {!canShare && (
              <p
                data-testid={isGhostShareLocked ? 'notebook-ghost-share-notice' : 'notebook-night-share-notice'}
                className="text-caption font-bold text-fg-muted text-center pb-1"
              >
                {isGhostShareLocked ? t.ghostLocked : t.nightLocked}
              </p>
            )}
            <Button
              data-testid="notebook-share-chat-btn"
              disabled={!canShare}
              onClick={() => canShare && onShareSummaryToChat()}
              className="w-full !min-h-11"
            >
              <Send className="w-4 h-4" aria-hidden />
              {toPack ? t.sharePack : t.shareVillage}
            </Button>
          </>
        }
      >
        <div className="h-[calc(70dvh-9rem)] [@media(max-height:500px)]:h-auto sm:h-auto space-y-3">
          <div className="flex items-end justify-between gap-2 text-caption text-fg-muted">
            <span>
              {t.private} · {players.filter((p) => p.isAlive).length}/{players.length} {t.alive}
            </span>
            {/* Column legend: the icons are learnt once. */}
            <span className="flex gap-1 text-[12px] font-bold shrink-0">
              {TRUST.map((tr) => (
                <span key={tr.level} className="w-11 text-center">
                  {t.trust[tr.level]}
                </span>
              ))}
              <span className="w-11 text-center">{t.role}</span>
            </span>
          </div>

          <ul className="space-y-1">
            {players.map((p, idx) => {
              const entry = notebook.playerNotes[p.id] || { guessedRole: 'unknown' as const, trust: 'unknown' as const, memo: '' };
              const isMe = p.id === meId;
              const open = openRow === p.id;
              const guess = entry.guessedRole === 'unknown' ? null : entry.guessedRole;
              return (
                <li key={p.id} data-testid={`notebook-row-${p.id}`} className="border-b border-edge pb-1">
                  <div className="flex items-center gap-1 min-h-14">
                    <PlayerPortrait seat={idx} avatar={p} alive={p.isAlive} size={40} className="shrink-0 rounded-cut border-2 border-ink" />
                    <div className="flex-1 min-w-0 pl-1" title={p.name}>
                      <p className={`text-[0.875rem] font-bold leading-tight line-clamp-2 break-words ${p.isAlive ? '' : 'line-through text-fg-muted'}`}>
                        {isMe ? tagMe(p.name, p.name, lang) : p.name}
                      </p>
                      <p className="flex items-center gap-1 text-[12px] text-fg-muted">
                        <span className="tabular-nums">{idx + 1}</span>
                        {p.id === mayorId && <Crown className="w-3.5 h-3.5 text-accent" aria-label={t.mayor} />}
                        {!p.isAlive && <Skull className="w-3.5 h-3.5" aria-hidden />}
                        {entry.memo && <span className="truncate">{entry.memo}</span>}
                      </p>
                    </div>
                    {phase === 'day_voting' && isAlive && p.isAlive && !isMe && onVotePlayer && (
                      <button
                        type="button"
                        data-testid={`notebook-vote-${p.id}`}
                        aria-pressed={selectedTargetId === p.id}
                        aria-label={`${selectedTargetId === p.id ? t.voted : t.vote} ${p.name}`}
                        onClick={() => onVotePlayer(p.id)}
                        className={`${CELL} ${selectedTargetId === p.id ? 'bg-son text-ivory border-ivory' : 'border-ink bg-surface-2'}`}
                      >
                        <Gavel className="w-5 h-5" aria-hidden />
                      </button>
                    )}
                    {!isMe && (
                      <>
                        {TRUST.map((tr) => {
                          const active = entry.trust === tr.level;
                          return (
                            <button
                              key={tr.level}
                              type="button"
                              data-testid={`notebook-trust-${p.id}-${tr.level}`}
                              aria-pressed={active}
                              aria-label={`${p.name}: ${t.trust[tr.level]}`}
                              title={t.trust[tr.level]}
                              onClick={() => onUpdatePlayerNote(p.id, { trust: active ? 'unknown' : tr.level })}
                              className={`${CELL} ${active ? `${tr.on} border-ink` : 'border-edge bg-surface-2 text-fg-muted'}`}
                            >
                              <span className={active ? 'contents' : 'grayscale opacity-80'}>{tr.icon}</span>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          data-testid={`notebook-role-select-${p.id}`}
                          aria-expanded={open}
                          aria-label={`${t.guess(p.name)}${guess ? `: ${ROLES[guess].name[lang]}` : ''}`}
                          title={guess ? ROLES[guess].name[lang] : t.unknown}
                          onClick={() => setOpenRow(open ? null : p.id)}
                          className={`${CELL} ${open ? 'border-accent' : 'border-transparent'}`}
                        >
                          {guess ? <RoleEmblem roleId={guess} size={28} /> : <CircleDashed className="w-6 h-6 text-fg-muted" aria-hidden />}
                        </button>
                      </>
                    )}
                  </div>
                  {open && !isMe && (
                    <div className="space-y-1.5 py-1">
                      <div role="group" aria-label={t.guess(p.name)} className="flex flex-wrap gap-1">
                        {ROLE_IDS.map((id) => (
                          <button
                            key={id}
                            type="button"
                            data-testid={`notebook-guess-${p.id}-${id}`}
                            aria-pressed={guess === id}
                            aria-label={ROLES[id].name[lang]}
                            title={ROLES[id].name[lang]}
                            onClick={() => onUpdatePlayerNote(p.id, { guessedRole: guess === id ? 'unknown' : id })}
                            className={`${CELL} ${guess === id ? 'border-accent bg-surface-2' : 'border-edge'}`}
                          >
                            <RoleEmblem roleId={id} size={28} />
                          </button>
                        ))}
                      </div>
                      {guess && <p className="text-caption font-bold">{ROLES[guess].name[lang]}</p>}
                      <input
                        type="text"
                        value={entry.memo}
                        aria-label={`${p.name}: ${t.memo}`}
                        onChange={(e) => onUpdatePlayerNote(p.id, { memo: e.target.value })}
                        placeholder={t.memo}
                        className="w-full h-11 rounded-cut border-2 border-fg-muted bg-bg text-fg text-base px-3"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <label className="block space-y-1">
            <span className="text-caption font-bold text-fg-muted">{t.notes}</span>
            <textarea
              data-testid="notebook-freetext-input"
              rows={3}
              value={notebook.freeText}
              onChange={(e) => onUpdateFreeText(e.target.value)}
              placeholder={t.notesHint}
              className="w-full rounded-cut border-2 border-fg-muted bg-bg text-fg text-base px-3 py-2 resize-none"
            />
          </label>

          {notebook.timeline.length > 0 && (
            <details>
              <summary className="min-h-11 flex items-center text-caption font-bold text-accent cursor-pointer">
                {t.log} ({notebook.timeline.length})
              </summary>
              <ul className="space-y-1 text-[0.875rem] leading-snug">
                {notebook.timeline.map((ev) => (
                  <li key={ev.id} className="border-l-4 border-edge pl-2">
                    <b>{ev.phaseLabel}</b> · {tagMe(ev.text.replace(/^(\p{Extended_Pictographic}\uFE0F?\s*)+/u, ''), players.find((p) => p.id === meId)?.name, lang, players.map((p) => p.name))}
                    {ev.detail && <p data-testid="notebook-log-detail" className="text-caption text-fg-muted whitespace-pre-line">{ev.detail}</p>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Sheet>
    </div>
  );
};
