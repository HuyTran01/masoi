import type { Dispatch, SetStateAction } from 'react';
import { Check, ChevronLeft, Volume2 } from 'lucide-react';
import type { Language, NightActions, Player, RoleId } from '../../types/game';
import { getDyingWolfVictimsForWitch } from '../../game/rules';
import { RoleArt } from '../art/RoleArt';
import { Button, IconButton } from '../ui/Button';
import { PRESSED, PrimaryCta, READ_TEXT, Screen, SeatGrid, Split, UndoButton, roleName } from './shared';

export interface NightStepDef {
  id: string;
  roleId: RoleId;
  /** The line read out loud. Public: it must not differ between a live and a fake call. */
  say: string;
  /** Instruction for the moderator only. */
  note: string;
  /** The role is dead or spent: still call it, record nothing. */
  isFakeCallout?: boolean;
}

interface GmNightProps {
  lang: Language;
  steps: NightStepDef[];
  index: number;
  onStep: (index: number) => void;
  players: Player[];
  actions: NightActions;
  setActions: Dispatch<SetStateAction<NightActions>>;
  frenzy: boolean;
  /** The Elder was hanged: the village's powers are gone for the rest of the match. */
  sealed?: boolean;
  onPlayCallout: (roleId: RoleId) => void;
  onToast: (msg: string) => void;
  onResolve: () => void;
  undoCount: number;
  onUndo: () => void;
}

export function GmNight({ lang, steps, index, onStep, players, actions, setActions, frenzy, sealed = false, onPlayCallout, onToast, onResolve, undoCount, onUndo }: GmNightProps) {
  const vi = lang === 'vi';
  const step = steps[index];
  const fake = Boolean(step.isFakeCallout);
  const next = steps[index + 1];
  const cupidMissing = steps.some((s) => s.id === 'cupid') && !(actions.cupidLovers?.[0] && actions.cupidLovers?.[1]);
  const nameOf = (id: string | null | undefined) => players.find((p) => p.id === id)?.name;
  const toggle = (key: 'doppelgangerTargetId' | 'seerTargetId' | 'guardTargetId' | 'hunterTargetId', id: string) =>
    setActions((prev) => ({ ...prev, [key]: prev[key] === id ? null : id }));

  const grid = (props: Omit<React.ComponentProps<typeof SeatGrid>, 'players' | 'lang' | 'disabled'>) => (
    <SeatGrid players={players} lang={lang} disabled={fake} {...props} />
  );

  const nextLabel = !next ? (vi ? 'Trời sáng' : 'Morning') : vi ? `Gọi ${roleName(next.roleId, lang)}` : `Call ${roleName(next.roleId, lang)}`;

  // What the moderator has to do, above the seats.
  let task = step.note;
  let answer: string | null = null;
  let controls: React.ReactNode = null;

  switch (step.roleId) {
    case 'cupid':
      answer = actions.cupidLovers?.[0]
        ? `${nameOf(actions.cupidLovers[0])} + ${nameOf(actions.cupidLovers[1]) ?? '…'}`
        : null;
      controls = grid({
        isSelected: (p) => Boolean(actions.cupidLovers?.includes(p.id)),
        onPick: (p) =>
          setActions((prev) => {
            const [a, b] = prev.cupidLovers ?? [];
            if (p.id === a || p.id === b) return { ...prev, cupidLovers: null };
            return { ...prev, cupidLovers: (a && !b ? [a, p.id] : [p.id, '']) as [string, string] };
          }),
      });
      break;
    case 'doppelganger':
      controls = grid({
        isSelected: (p) => actions.doppelgangerTargetId === p.id,
        onPick: (p) =>
          p.roleId === 'doppelganger'
            ? onToast(vi ? 'Nhân Bản không thể chọn chính mình.' : 'The Doppelganger cannot pick themselves.')
            : toggle('doppelgangerTargetId', p.id),
      });
      break;
    case 'werewolf':
      controls = grid({
        isSelected: (p) => actions.wolfTargetId === p.id || actions.secondWolfTargetId === p.id,
        onPick: (p) =>
          setActions((prev) => {
            let wolf = prev.wolfTargetId;
            let second = prev.secondWolfTargetId;
            if (wolf === p.id) wolf = null;
            else if (second === p.id) second = null;
            else if (!wolf) wolf = p.id;
            else if (frenzy && !second) second = p.id;
            else wolf = p.id;
            const keepHeal =
              prev.witchHealTargetId && (prev.witchHealTargetId === wolf || (frenzy && prev.witchHealTargetId === second))
                ? prev.witchHealTargetId
                : null;
            return { ...prev, wolfTargetId: wolf, secondWolfTargetId: second, witchHealTargetId: keepHeal };
          }),
      });
      break;
    case 'witch': {
      const witch = players.find((p) => p.roleId === 'witch' && p.isAlive && !p.hasUsedPower);
      const healUsed = fake || !witch || Boolean(witch.hasUsedHeal || witch.hasUsedPower);
      const poisonUsed = fake || !witch || Boolean(witch.hasUsedPoison || witch.hasUsedPower);
      // Same rule as Online: only someone who would really die can be healed (not shielded, not an Elder with a life left).
      const dying = getDyingWolfVictimsForWitch(players, actions, frenzy);
      const victims = [actions.wolfTargetId, frenzy ? actions.secondWolfTargetId : null]
        .map((id) => players.find((p) => p.id === id && dying.includes(p.id)))
        .filter((p): p is Player => Boolean(p));
      const bitten = victims.map((v) => v.name).join(vi ? ' và ' : ' and ');
      if (witch && healUsed && poisonUsed) {
        task = vi ? `Cả hai bình đã dùng: đọc lời gọi, đợi vài giây rồi bấm “${nextLabel}”.` : `Both potions are used: read the line, wait a moment, then tap “${nextLabel}”.`;
      } else if (!healUsed || !poisonUsed) {
        // Only a Witch who can still heal may learn (or be shown) who was bitten.
        const point = !healUsed && victims.length ? (vi ? 'Chỉ tay vào người bị cắn. ' : 'Point at the victim. ') : '';
        task = point + (vi ? `Không dùng bình nào cũng được: bấm “${nextLabel}”.` : `Using no potion is fine: tap “${nextLabel}”.`);
      }
      controls = (
        <div className="space-y-3">
          <div className="space-y-2">
            {healUsed ? (
              <p className="font-bold text-fg-muted">{vi ? 'Đã hết bình cứu' : 'Heal potion used'}</p>
            ) : victims.length === 0 ? (
              <p className="font-bold text-fg-muted">{vi ? 'Đêm nay không ai cần cứu' : 'Nobody to heal tonight'}</p>
            ) : (
              <p data-testid="gm-witch-bitten" className="font-title text-name">
                {vi ? `${bitten} bị cắn` : `${bitten} was bitten`}
              </p>
            )}
            {!healUsed &&
              victims.map((v) => (
                <Button
                  key={v.id}
                  aria-pressed={actions.witchHealTargetId === v.id}
                  onClick={() => {
                    const heal = actions.witchHealTargetId === v.id ? null : v.id;
                    if (heal && heal === actions.witchPoisonTargetId) {
                      onToast(vi ? 'Không thể vừa cứu vừa đầu độc một người.' : 'Cannot heal and poison the same player.');
                      return;
                    }
                    setActions((prev) => ({ ...prev, witchHealTargetId: heal }));
                  }}
                  className={`w-full min-h-14 ${PRESSED}`}
                >
                  {vi ? `Cứu ${v.name}` : `Heal ${v.name}`}
                </Button>
              ))}
          </div>
          <h3 className="text-lead text-fg">
            {poisonUsed ? (vi ? 'Đã hết bình độc' : 'Poison used') : vi ? 'Đầu độc ai? (bỏ trống nếu không)' : 'Poison who? (leave empty for none)'}
          </h3>
          <SeatGrid
            players={players}
            lang={lang}
            compact
            disabled={poisonUsed}
            isSelected={(p) => actions.witchPoisonTargetId === p.id}
            onPick={(p) => {
              const id = actions.witchPoisonTargetId === p.id ? null : p.id;
              if (id && id === actions.witchHealTargetId) {
                onToast(vi ? 'Không thể vừa cứu vừa đầu độc một người.' : 'Cannot heal and poison the same player.');
              } else if (id && p.roleId === 'witch') {
                onToast(vi ? 'Phù Thủy không thể tự đầu độc.' : 'The Witch cannot poison themselves.');
              } else setActions((prev) => ({ ...prev, witchPoisonTargetId: id }));
            }}
          />
        </div>
      );
      break;
    }
    case 'seer': {
      const seen = fake ? undefined : players.find((p) => p.id === actions.seerTargetId);
      if (seen) {
        const wolf = seen.roleId === 'werewolf' || seen.roleId === 'wolf_pup';
        answer = wolf
          ? vi ? `Chỉ ngón cái xuống: ${seen.name} là Sói` : `Thumbs down: ${seen.name} is a Wolf`
          : vi ? `Giơ ngón cái lên: ${seen.name} không phải Sói` : `Thumbs up: ${seen.name} is not a Wolf`;
      }
      controls = grid({ isSelected: (p) => actions.seerTargetId === p.id, onPick: (p) => toggle('seerTargetId', p.id) });
      break;
    }
    case 'bodyguard':
      controls = grid({
        isSelected: (p) => actions.guardTargetId === p.id,
        lockReason: (p) => (p.protectedLastNight ? (vi ? 'Đêm trước' : 'Last night') : null),
        onPick: (p) => toggle('guardTargetId', p.id),
      });
      break;
    case 'hunter':
      controls = (
        <div className="space-y-2">
          {grid({
            isSelected: (p) => actions.hunterTargetId === p.id,
            onPick: (p) =>
              p.roleId === 'hunter'
                ? onToast(vi ? 'Thợ Săn không thể ghim chính mình.' : 'The Hunter cannot mark themselves.')
                : toggle('hunterTargetId', p.id),
          })}
          <Button
            variant="ghost"
            data-testid="gm-hunter-no-mark-btn"
            disabled={fake}
            aria-pressed={!fake && !actions.hunterTargetId}
            onClick={() => setActions((prev) => ({ ...prev, hunterTargetId: null }))}
            className="w-full"
          >
            {!fake && !actions.hunterTargetId && <Check className="w-5 h-5" aria-hidden />}
            {vi ? 'Không ghim' : 'No mark'}
          </Button>
        </div>
      );
      break;
  }

  if (fake) {
    task = vi
      ? 'Gọi giả: vai này đã mất hoặc hết phép. Vẫn đọc to, chờ 5 đến 10 giây rồi gọi tiếp.'
      : 'Fake call: this role is gone or spent. Still read it, wait 5 to 10 seconds, then move on.';
  }

  return (
    <Screen
      wide
      footer={
        <>
          {index > 0 ? (
            <Button onClick={() => onStep(index - 1)} className="shrink-0 flex-col !gap-0.5 !px-3 !text-caption">
              <ChevronLeft className="w-5 h-5" aria-hidden />
              {vi ? 'Quay lại' : 'Back'}
            </Button>
          ) : (
            undoCount > 0 && <UndoButton label={vi ? 'Hoàn tác' : 'Undo'} count={undoCount} onClick={onUndo} />
          )}
          {next ? (
            <PrimaryCta data-testid="gm-next-step-btn" onClick={() => onStep(index + 1)}>
              {nextLabel}
            </PrimaryCta>
          ) : (
            <PrimaryCta data-testid="gm-resolve-night-btn" onClick={onResolve} disabled={cupidMissing} lockedLabel={vi ? 'Cupid chưa chọn đủ 2 người' : 'Cupid must link 2 players'}>
              {nextLabel}
            </PrimaryCta>
          )}
        </>
      }
    >
      <nav aria-label={vi ? 'Các bước đêm' : 'Night steps'} className="flex justify-center gap-1">
        {steps.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-label={`${i + 1}. ${roleName(s.roleId, lang)}`}
            aria-current={i === index ? 'step' : undefined}
            onClick={() => onStep(i)}
            className="flex-1 min-w-0 max-w-14 min-h-11 flex items-center cursor-pointer"
          >
            <span aria-hidden className={`block w-full h-2 rounded-full ${i === index ? 'bg-accent' : i < index ? 'bg-fg-muted' : 'bg-edge'}`} />
          </button>
        ))}
      </nav>
      <Split
        read={
          <>
            {/* The card being called. The call is public, and a fake call draws the same card. */}
            <div data-phase="day" data-testid="gm-call-card" className="relative ui-panel !p-0 !bg-none overflow-hidden text-center [@media(max-height:500px)]:flex [@media(max-height:500px)]:text-left">
              <div key={step.id} className="flex justify-center shrink-0 py-2 bg-surface-2 transition-[opacity,translate] duration-300 ease-carve starting:opacity-0 starting:translate-y-6 motion-reduce:transition-none [@media(max-height:500px)]:items-center">
                <RoleArt role={step.roleId} className="block aspect-[300/380] h-[clamp(9rem,28dvh,15rem)] lg:h-[clamp(12rem,42dvh,24rem)] [@media(max-height:500px)]:h-36" />
              </div>
              <div className="flex-1 min-w-0 p-3 space-y-1">
                <h2 className="text-name">{roleName(step.roleId, lang)}</h2>
                <p className={READ_TEXT}>“{step.say}”</p>
              </div>
              <IconButton data-testid="gm-play-callout-btn" label={vi ? 'Phát tiếng gọi' : 'Play callout'} onClick={() => onPlayCallout(step.roleId)} className="!absolute right-2 top-2">
                <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            </div>
            <p data-testid={fake ? 'gm-fake-callout-banner' : undefined} className={`text-sm font-bold ${fake ? 'ui-panel px-4 py-3' : 'text-fg-muted'}`}>
              {task}
            </p>
            {sealed && (
              <p data-testid="gm-village-sealed" className="text-sm font-bold text-accent">
                {vi ? 'Già Làng đã bị treo: phe Dân mất hết quyền năng.' : 'The Elder was hanged: the Village has lost every power.'}
              </p>
            )}
            {answer && (
              <p role="status" className="ui-panel p-3 font-title text-[1.625rem] leading-9 text-accent">
                {answer}
              </p>
            )}
          </>
        }
      >
        {controls}
      </Split>
    </Screen>
  );
}
