import { useState } from 'react';
import { ChevronLeft, Eye, EyeOff, Pause, Play, Skull, Undo2 } from 'lucide-react';
import type { Language, NightResult, Player } from '../../types/game';
import type { TranslationSchema } from '../../utils/i18n';
import { Button } from '../ui/Button';
import { NumericDraftInput, PrimaryCta, READ_TEXT, UndoButton, calledName, nameList, roleName } from './shared';
import { Stage, useCrowded, useShape } from './Table';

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
  const crowded = useCrowded(players.length);
  // Upright phone: the middle of the ring has room to spare, the strip under it does not.
  const toggleInMiddle = useShape() === 'tall' && !crowded;
  const secretToggle = (
    <Button variant="ghost" data-testid="gm-toggle-secret-log-btn" aria-expanded={showSecret} onClick={() => setShowSecret((v) => !v)} className="!px-2 !text-sm">
      {showSecret ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
      {showSecret ? (vi ? 'Giấu chi tiết' : 'Hide details') : vi ? 'Chi tiết riêng cho Quản trò' : 'Moderator-only details'}
    </Button>
  );
  const victims = victimsInSeatOrder(result, players);
  const undo = props.undoCount > 0 && <UndoButton label={vi ? 'Hoàn tác' : 'Undo'} count={props.undoCount} onClick={props.onUndo} />;
  const back = (to: DayStage) => (
    <Button onClick={() => props.onStage(to)} className="shrink-0 flex-col !gap-0.5 !px-3 !text-caption">
      <ChevronLeft className="w-5 h-5" aria-hidden />
      {vi ? 'Quay lại' : 'Back'}
    </Button>
  );

  if (stage === 'dawn') {
    return (
      <Stage
        testId="gm-morning-resolution-card"
        players={players}
        lang={lang}
        state={(p) => (victims.some((v) => v.playerId === p.id) ? { marks: ['fallen'] } : {})}
        center={
          // On a long table the sentence takes the middle; the skull stamps already show who.
          !crowded && <div className="text-center space-y-1">
            <p className="font-title text-name text-balance">
              {victims.length === 0 ? (
                vi ? 'Đêm bình yên' : 'A quiet night'
              ) : (
                <>
                  <Skull className="w-8 h-8 mx-auto mb-1 text-danger" aria-hidden />
                  {vi ? `${victims.length} người đã mất` : `${victims.length} ${victims.length === 1 ? 'player' : 'players'} died`}
                </>
              )}
            </p>
            {toggleInMiddle && secretToggle}
          </div>
        }
        read={
          <>
            <Sheet data-testid="gm-public-deaths-announcement">
              <p className={READ_TEXT}>“{dawnLine(lang, result, players)}”</p>
              <p className="border-t-2 border-dashed border-fg-muted/50 pt-1 text-sm font-semibold text-fg-muted">
                {vi ? 'Chỉ đọc tên. Không nói vì sao chết, không nói vai.' : 'Names only. Never say why, never say the role.'}
              </p>
            </Sheet>
            <div data-testid="gm-night-logic-explanation" className="space-y-2 text-center">
              {!toggleInMiddle && secretToggle}
              {showSecret && (
                <ul className="space-y-2 text-sm text-left">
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
    const toggleClock = () => {
      setStarted(true);
      props.onRunning(!props.running);
    };
    const half = 'flex-1 basis-0 !px-2 min-h-[74px] [@media(max-height:760px)]:min-h-14 [@media(max-height:500px)]:!min-h-12 [@media(max-height:500px)]:!text-base';
    return (
      <Stage
        players={players}
        lang={lang}
        center={
          <div className="ui-panel w-full max-w-60 mx-auto flex flex-col items-center gap-1 !p-2 text-center">
            <h2 className="text-lead [@media(max-height:500px)]:sr-only">{vi ? 'Cả làng bàn luận' : 'The village talks'}</h2>
            <NumericDraftInput
              min={5}
              max={600}
              value={seconds}
              onCommit={props.onSeconds}
              aria-label={vi ? 'Số giây còn lại' : 'Seconds left'}
              className="w-full text-center bg-transparent font-title text-[4rem] leading-[1.15] [@media(max-height:500px)]:text-[2.75rem] tabular-nums text-accent rounded-cut"
            />
            <p className="text-sm font-bold -mt-1">{vi ? 'giây' : 'seconds'}</p>
            <div className="flex gap-1.5 w-full">
              <Button onClick={() => props.onSeconds(Math.max(5, seconds - 15))} className="flex-1 !px-1">
                −15
              </Button>
              <Button onClick={() => props.onSeconds(Math.min(600, seconds + 15))} className="flex-1 !px-1">
                +15
              </Button>
            </div>
          </div>
        }
        footer={
          <>
            {back('dawn')}
            {/* Each keeps its own slot, only the raised one swaps: a double tap on start must not open the vote. */}
            <Button data-testid="gm-timer-btn" variant={counted ? 'secondary' : 'primary'} disabled={done} onClick={toggleClock} className={half}>
              {props.running ? <Pause className="w-5 h-5" aria-hidden /> : <Play className="w-5 h-5" aria-hidden />}
              {props.running ? (vi ? 'Tạm dừng' : 'Pause') : counted ? (vi ? 'Đếm tiếp' : 'Resume') : vi ? 'Đếm giờ' : 'Start timer'}
            </Button>
            <Button data-testid="gm-to-vote-btn" variant={counted ? 'primary' : 'secondary'} onClick={() => props.onStage('vote')} className={half}>
              {vi ? 'Bỏ phiếu' : 'Vote'}
            </Button>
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
      center={
        <div className="space-y-2 text-center">
          <p role="status" className="font-title text-name leading-tight text-balance">
            {target ? (
              // The name keeps its own line; the count goes under it.
              <>
                <span className="block first-letter:uppercase">{targetName}</span>
                {vi ? `dẫn đầu: ${lead.best} phiếu` : `leads: ${lead.best}`}
              </>
            ) : lead.tie ? (
              vi ? `Hòa ${lead.best} phiếu` : `Tied at ${lead.best}`
            ) : vi ? (
              'Mỗi phiếu, chạm một lần'
            ) : (
              'Tap once per vote'
            )}
          </p>
          {votes.length > 0 && (
            <Button data-testid="gm-unvote-btn" onClick={() => props.onVotes(votes.slice(0, -1))} className="w-full !px-2 !text-sm">
              <Undo2 className="w-4 h-4" aria-hidden />
              {vi ? 'Gỡ 1 phiếu' : 'Take 1 back'}
            </Button>
          )}
          <Button data-testid="gm-skip-lynch-btn" onClick={props.onSkipLynch} className="w-full !px-2 !text-sm">
            {t.gmSkipLynchBtn}
          </Button>
        </div>
      }
      read={
        <Sheet>
          <p className={READ_TEXT}>{vi ? '“Đếm đến ba, cả làng chỉ tay vào người muốn treo cổ.”' : '“On three, everyone points at who should hang.”'}</p>
        </Sheet>
      }
      footer={
        <>
          {back('talk')}
          <PrimaryCta data-testid="gm-execute-lynch-btn" onClick={props.onLynch} disabled={!target} lockedLabel={lead.tie ? (vi ? 'Hòa phiếu' : 'Tied vote') : vi ? 'Chọn người bị treo' : 'Pick who hangs'}>
            {vi ? `Treo cổ ${targetName}` : `Execute ${targetName}`}
          </PrimaryCta>
        </>
      }
    />
  );
}
