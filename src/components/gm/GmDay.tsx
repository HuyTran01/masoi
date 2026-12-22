import { useState } from 'react';
import { ChevronLeft, Eye, EyeOff, Pause, Play, Skull } from 'lucide-react';
import type { Language, NightResult, Player } from '../../types/game';
import type { TranslationSchema } from '../../utils/i18n';
import { Button, IconButton } from '../ui/Button';
import { NumericDraftInput, PrimaryCta, READ_TEXT, ReadAloud, Screen, SeatGrid, Split, UndoButton, roleName } from './shared';

export type DayStage = 'dawn' | 'talk' | 'vote';

/** Victims in seat order: names only, never causes or roles. */
const victimsInSeatOrder = (result: NightResult | null, players: Player[]) =>
  [...(result?.killedDetails ?? [])].sort(
    (a, b) => players.findIndex((p) => p.id === a.playerId) - players.findIndex((p) => p.id === b.playerId)
  );

export function dawnLine(lang: Language, result: NightResult | null, players: Player[]) {
  const names = victimsInSeatOrder(result, players).map((d) => d.name).join(', ');
  if (lang === 'vi') return names ? `Trời sáng rồi! Đêm qua ${names} đã chết.` : 'Trời sáng rồi! Đêm qua bình yên, không ai chết.';
  return names ? `Morning! ${names} died last night.` : 'Morning! A quiet night, nobody died.';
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
  lynchId: string;
  onLynchPick: (id: string) => void;
  onLynch: () => void;
  onSkipLynch: () => void;
  undoCount: number;
  onUndo: () => void;
}

export function GmDay(props: GmDayProps) {
  const { lang, t, stage, players, result, seconds } = props;
  const vi = lang === 'vi';
  const [showSecret, setShowSecret] = useState(false);
  const [started, setStarted] = useState(false);
  const victims = victimsInSeatOrder(result, players);
  const target = players.find((p) => p.id === props.lynchId);
  const undo = props.undoCount > 0 && <UndoButton label={vi ? 'Hoàn tác' : 'Undo'} count={props.undoCount} onClick={props.onUndo} />;
  const back = (to: DayStage) => (
    <Button onClick={() => props.onStage(to)} className="shrink-0 flex-col !gap-0.5 !px-3 !text-caption">
      <ChevronLeft className="w-5 h-5" aria-hidden />
      {vi ? 'Quay lại' : 'Back'}
    </Button>
  );

  if (stage === 'dawn') {
    return (
      <Screen
        footer={
          <>
            {undo}
            <PrimaryCta data-testid="gm-to-talk-btn" onClick={() => props.onStage('talk')}>
              {vi ? 'Bàn luận' : 'Discuss'}
            </PrimaryCta>
          </>
        }
      >
        <div data-testid="gm-morning-resolution-card" className="space-y-3 mx-auto max-w-xl">
          <ReadAloud data-testid="gm-public-deaths-announcement">
            <p className={READ_TEXT}>“{dawnLine(lang, result, players)}”</p>
          </ReadAloud>
          {victims.length > 0 && (
            <ul className="space-y-2">
              {victims.map((v) => (
                <li key={v.playerId} className="ui-panel p-3 flex items-center gap-2 font-title text-name">
                  <Skull className="w-6 h-6 text-danger shrink-0" aria-hidden />
                  <span className="text-accent">#{players.findIndex((p) => p.id === v.playerId) + 1}</span>
                  <span className="break-words min-w-0">{v.name}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-fg-muted">{vi ? 'Chỉ đọc tên. Không nói vì sao chết, không nói vai.' : 'Names only. Never say why, never say the role.'}</p>

          <div data-testid="gm-night-logic-explanation" className="space-y-2">
            <Button variant="ghost" data-testid="gm-toggle-secret-log-btn" aria-expanded={showSecret} onClick={() => setShowSecret((v) => !v)} className="!px-0">
              {showSecret ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
              {showSecret ? (vi ? 'Giấu chi tiết' : 'Hide details') : vi ? 'Chi tiết riêng cho Quản trò' : 'Moderator-only details'}
            </Button>
            {showSecret && (
              <ul className="space-y-2 text-sm">
                {victims.map((v) => (
                  <li key={v.playerId} className="ui-panel p-3">
                    <strong>{v.name}</strong> · {roleName(v.roleId, lang)} · {v.causes.join(', ')}
                  </li>
                ))}
                {result?.logicExplanations?.length
                  ? result.logicExplanations.map((s, i) => (
                      <li key={`l${i}`} className="ui-panel p-3">
                        <strong className="block">{s.title}</strong>
                        <span className="text-fg-muted">{s.detail}</span>
                      </li>
                    ))
                  : props.summary.map((m, i) => (
                      <li key={`s${i}`} className="ui-panel p-3">
                        {m}
                      </li>
                    ))}
                {!victims.length && !result?.logicExplanations?.length && !props.summary.length && (
                  <li className="text-fg-muted">{vi ? 'Đêm qua không có gì đặc biệt.' : 'Nothing special happened.'}</li>
                )}
              </ul>
            )}
          </div>
        </div>
      </Screen>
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
    const clockLabel = (
      <>
        {props.running ? <Pause className="w-5 h-5" aria-hidden /> : <Play className="w-5 h-5" aria-hidden />}
        {props.running ? (vi ? 'Tạm dừng' : 'Pause') : counted ? (vi ? 'Đếm tiếp' : 'Resume') : vi ? 'Đếm giờ' : 'Start timer'}
      </>
    );
    const half = 'flex-1 basis-0 !px-2 min-h-[74px] [@media(max-height:500px)]:min-h-12';
    return (
      <Screen
        wide
        footer={
          <>
            {back('dawn')}
            {/* Each keeps its own slot, only the raised one swaps: a double tap on start must not open the vote. */}
            <Button data-testid="gm-timer-btn" variant={counted ? 'secondary' : 'primary'} disabled={done} onClick={toggleClock} className={half}>
              {clockLabel}
            </Button>
            <Button data-testid="gm-to-vote-btn" variant={counted ? 'primary' : 'secondary'} onClick={() => props.onStage('vote')} className={half}>
              {vi ? 'Bỏ phiếu' : 'Vote'}
            </Button>
          </>
        }
      >
        <Split
          read={
            <div className="ui-panel flex flex-col items-center gap-3 !p-4">
              <h2 className="text-name">{vi ? 'Cả làng bàn luận' : 'The village talks'}</h2>
              <NumericDraftInput
                min={5}
                max={600}
                value={seconds}
                onCommit={props.onSeconds}
                aria-label={vi ? 'Số giây còn lại' : 'Seconds left'}
                className="w-40 text-center bg-transparent font-title text-[4.5rem] leading-[1.15] tabular-nums text-accent rounded-cut"
              />
              <p className="text-base font-bold text-fg -mt-2">{vi ? 'giây' : 'seconds'}</p>
              <div className="flex gap-2 w-full">
                <Button onClick={() => props.onSeconds(Math.max(5, seconds - 15))} className="flex-1">
                  −15
                </Button>
                <Button onClick={() => props.onSeconds(Math.min(600, seconds + 15))} className="flex-1">
                  +15
                </Button>
              </div>
            </div>
          }
        >
          <SeatGrid players={players} lang={lang} />
        </Split>
      </Screen>
    );
  }

  return (
    <Screen
      wide
      footer={
        <>
          {back('talk')}
          <PrimaryCta data-testid="gm-execute-lynch-btn" onClick={props.onLynch} disabled={!target} lockedLabel={vi ? 'Chọn người bị treo' : 'Pick who hangs'}>
            {vi ? `Treo cổ ${target?.name}` : `Execute ${target?.name}`}
          </PrimaryCta>
        </>
      }
    >
      <Split
        read={
          <>
            <ReadAloud>
              <p className={READ_TEXT}>{vi ? '“Đếm đến ba, cả làng chỉ tay vào người muốn treo cổ.”' : '“On three, everyone points at who should hang.”'}</p>
            </ReadAloud>
            <Button data-testid="gm-skip-lynch-btn" onClick={props.onSkipLynch} className="w-full">
              {t.gmSkipLynchBtn}
            </Button>
          </>
        }
      >
        <SeatGrid players={players} lang={lang} isSelected={(p) => p.id === props.lynchId} onPick={(p) => props.onLynchPick(p.id === props.lynchId ? '' : p.id)} />
      </Split>
    </Screen>
  );
}
