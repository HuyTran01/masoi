import { useState } from 'react';
import { ChevronLeft, Eye, EyeOff, Pause, Play, Undo2 } from 'lucide-react';
import type { Language, NightResult, Player } from '../../types/game';
import type { TranslationSchema } from '../../utils/i18n';
import { Button, IconButton } from '../ui/Button';
import { NumericDraftInput, PrimaryCta, READ_TEXT, UndoButton, calledName, nameList, roleName } from './shared';
import { Stage } from './Table';

export type DayStage = 'dawn' | 'talk' | 'vote';

/** Victims in seat order: names only, never causes or roles. */
const victimsInSeatOrder = (result: NightResult | null, players: Player[]) =>
  [...(result?.killedDetails ?? [])].sort(
    (a, b) => players.findIndex((p) => p.id === a.playerId) - players.findIndex((p) => p.id === b.playerId)
  );

export function dawnLine(lang: Language, result: NightResult | null, players: Player[]) {
  const names = nameList(lang, victimsInSeatOrder(result, players).map((d) => calledName(lang, players, d.playerId)));
  if (lang === 'vi') return names ? `Trời sáng rồi! Đêm qua ${names} đã chết.` : 'Trời sáng rồi! Đêm qua bình yên, không ai chết.';
  // In English the names open a sentence, so "seat 2" takes a capital.
  return names ? `Morning! ${names[0].toUpperCase()}${names.slice(1)} died last night.` : 'Morning! A quiet night, nobody died.';
}

/** `votes` is one seat id per seal stamped. The leader is whoever alone has the most. */
export function leadingVote(votes: string[]) {
  const count: Record<string, number> = {};
  for (const id of votes) count[id] = (count[id] ?? 0) + 1;
  const best = Math.max(0, ...Object.values(count));
  const top = Object.keys(count).filter((id) => count[id] === best);
  return { count, best, id: top.length === 1 ? top[0] : '', tie: top.length > 1 };
}

interface GmDayProps {
  lang: Language;
  t: TranslationSchema;
  stage: DayStage;
  onStage: (stage: DayStage) => void;
  players: Player[];
  result: NightResult | null;
  summary: string[];
  /** A private line of its own, whatever else the night left. */
  note?: string | null;
  seconds: number;
  running: boolean;
  onRunning: (running: boolean) => void;
  onSeconds: (seconds: number) => void;
  votes: string[];
  onVotes: (votes: string[]) => void;
  onLynch: () => void;
  onSkipLynch: () => void;
  undoCount: number;
  onUndo: () => void;
}

/** The sheet the moderator reads from. */
const Sheet = ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
  <div data-phase="day" className="ui-panel !bg-none !bg-paper px-3 py-2 text-center space-y-1 shadow-[0_6px_0_rgb(0_0_0/.45)]" {...rest}>
    {children}
  </div>
);

export function GmDay(props: GmDayProps) {
  const { lang, t, stage, players, result, seconds, votes } = props;
  const vi = lang === 'vi';
  const [showSecret, setShowSecret] = useState(false);
  const [started, setStarted] = useState(false);
  const victims = victimsInSeatOrder(result, players);
  const undo = props.undoCount > 0 && <UndoButton label={vi ? 'Hoàn tác' : 'Undo'} count={props.undoCount} onClick={props.onUndo} />;
  const back = (to: DayStage) => (
    <IconButton label={vi ? 'Quay lại' : 'Back'} onClick={() => props.onStage(to)} className="self-center">
      <ChevronLeft className="w-6 h-6" aria-hidden />
    </IconButton>
  );

  if (stage === 'dawn') {
    return (
      <Stage
        testId="gm-morning-resolution-card"
        players={players}
        lang={lang}
        // The sentence says who; the stamps show where they sit.
        state={(p) => (victims.some((v) => v.playerId === p.id) ? { marks: ['fallen'] } : {})}
        read={
          <>
            <Sheet data-testid="gm-public-deaths-announcement">
              <p className={READ_TEXT}>“{dawnLine(lang, result, players)}”</p>
            </Sheet>
            <div data-testid="gm-night-logic-explanation" className="empty:hidden">
              {showSecret && (
                <ul className="space-y-2 text-sm text-left">
                  {props.note && <li data-testid="gm-couple-note" className="ui-panel p-3 font-bold">{props.note}</li>}
                  {victims.length > 0 && <li className="ui-panel p-3 font-bold">{vi ? 'Khi đọc: chỉ tên. Không nói vì sao chết, không nói vai.' : 'Read names only. Never say why, never say the role.'}</li>}
                  {victims.map((v) => (
                    <li key={v.playerId} className="ui-panel p-3 first-letter:uppercase">
                      <strong>{calledName(lang, players, v.playerId)}</strong> · {roleName(v.roleId, lang)} · {v.causes.join(', ')}
                    </li>
                  ))}
                  {result?.logicExplanations?.length
                    ? result.logicExplanations.map((s, i) => (
                        <li key={`l${i}`} className="ui-panel p-3">
                          <strong className="block first-letter:uppercase">{s.title}</strong>
                          <span className="block text-fg-muted first-letter:uppercase">{s.detail}</span>
                        </li>
                      ))
                    : props.summary.map((m, i) => (
                        <li key={`s${i}`} className="ui-panel p-3 first-letter:uppercase">
                          {m}
                        </li>
                      ))}
                  {!victims.length && !result?.logicExplanations?.length && !props.summary.length && (
                    <li className="ui-panel p-3 text-fg-muted">{vi ? 'Đêm qua không có gì đặc biệt.' : 'Nothing special happened.'}</li>
                  )}
                </ul>
              )}
            </div>
          </>
        }
        footer={
          <>
            {undo}
            <IconButton
              label={vi ? 'Chi tiết riêng cho Quản trò' : 'Game Master-only details'}
              data-testid="gm-toggle-secret-log-btn"
              aria-expanded={showSecret}
              onClick={() => setShowSecret((v) => !v)}
              className="self-center"
            >
              {showSecret ? <EyeOff className="w-6 h-6" aria-hidden /> : <Eye className="w-6 h-6" aria-hidden />}
            </IconButton>
            <PrimaryCta data-testid="gm-to-talk-btn" onClick={() => props.onStage('talk')}>
              {vi ? 'Bàn luận' : 'Discuss'}
            </PrimaryCta>
          </>
        }
      />
    );
  }

  if (stage === 'talk') {
    const done = seconds === 0;
    // One raised button: start the clock first, move on to the vote once it has run.
    const counted = started || props.running || done;
    const clockLabel = props.running ? (vi ? 'Tạm dừng' : 'Pause') : counted ? (vi ? 'Đếm tiếp' : 'Resume') : vi ? 'Đếm giờ' : 'Start timer';
    return (
      <Stage
        players={players}
        lang={lang}
        read={
          <div className="ui-panel w-full max-w-md mx-auto flex items-center gap-1.5 !p-2">
            <Button onClick={() => props.onSeconds(Math.max(5, seconds - 15))} className="!px-2">
              −15
            </Button>
            <NumericDraftInput
              min={5}
              max={600}
              value={seconds}
              onCommit={props.onSeconds}
              aria-label={vi ? 'Số giây còn lại' : 'Seconds left'}
              className="flex-1 min-w-0 text-center bg-transparent font-title text-[3rem] leading-[1.15] tabular-nums text-accent rounded-cut"
            />
            <Button onClick={() => props.onSeconds(Math.min(600, seconds + 15))} className="!px-2">
              +15
            </Button>
            {/* Away from the vote button: a double tap on start must not open the vote. */}
            <IconButton
              label={clockLabel}
              data-testid="gm-timer-btn"
              variant={counted ? 'secondary' : 'primary'}
              disabled={done}
              onClick={() => {
                setStarted(true);
                props.onRunning(!props.running);
              }}
              className="!w-14 !h-14"
            >
              {props.running ? <Pause className="w-6 h-6" aria-hidden /> : <Play className="w-6 h-6" aria-hidden />}
            </IconButton>
          </div>
        }
        footer={
          <>
            {back('dawn')}
            <PrimaryCta data-testid="gm-to-vote-btn" variant={counted ? 'primary' : 'secondary'} onClick={() => props.onStage('vote')}>
              {vi ? 'Bỏ phiếu' : 'Vote'}
            </PrimaryCta>
          </>
        }
      />
    );
  }

  const lead = leadingVote(votes);
  const target = players.find((p) => p.id === lead.id);
  const targetName = calledName(lang, players, lead.id);
  return (
    <Stage
      players={players}
      lang={lang}
      state={(p) => ({ votes: lead.count[p.id] ?? 0, chosen: lead.id === p.id })}
      onPick={(p) => props.onVotes([...votes, p.id])}
      read={
        <Sheet>
          <p className={READ_TEXT}>{vi ? '“Đếm đến ba, cả làng chỉ tay vào người muốn treo cổ.”' : '“On three, everyone points at who should hang.”'}</p>
          {votes.length === 0 && <p className="border-t-2 border-dashed border-fg-muted/50 pt-1 font-bold text-accent">{vi ? 'Mỗi phiếu chạm một lần.' : 'Tap once per vote.'}</p>}
          {/* The seals and the button already show it; a screen reader still hears the count. */}
          <p role="status" className="sr-only">
            {target ? (vi ? `${targetName} dẫn đầu: ${lead.best} phiếu` : `${targetName} leads: ${lead.best}`) : lead.tie ? (vi ? `Hòa ${lead.best} phiếu` : `Tied at ${lead.best}`) : ''}
          </p>
        </Sheet>
      }
      footer={
        <>
          {back('talk')}
          {votes.length > 0 && (
            <IconButton label={vi ? 'Gỡ 1 phiếu' : 'Take 1 back'} data-testid="gm-unvote-btn" onClick={() => props.onVotes(votes.slice(0, -1))} className="self-center">
              <Undo2 className="w-6 h-6" aria-hidden />
            </IconButton>
          )}
          <Button data-testid="gm-skip-lynch-btn" aria-label={t.gmSkipLynchBtn} onClick={props.onSkipLynch} className="shrink-0 !px-2 !text-sm">
            {vi ? 'Không treo' : 'No one'}
          </Button>
          <PrimaryCta data-testid="gm-execute-lynch-btn" onClick={props.onLynch} disabled={!target} lockedLabel={lead.tie ? (vi ? 'Hòa phiếu' : 'Tied vote') : vi ? 'Treo cổ' : 'Execute'}>
            {vi ? `Treo cổ ${targetName}` : `Execute ${targetName}`}
          </PrimaryCta>
        </>
      }
    />
  );
}
