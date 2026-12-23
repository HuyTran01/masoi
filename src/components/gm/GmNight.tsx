import type { Dispatch, SetStateAction } from 'react';
import { ChevronLeft, Volume2 } from 'lucide-react';
import type { Language, NightActions, Player, RoleId } from '../../types/game';
import { getDyingWolfVictimsForWitch, witchCanPoison } from '../../game/rules';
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
  round: number;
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

export function GmNight({ lang, steps, index, onStep, players, round, actions, setActions, frenzy, sealed = false, onPlayCallout, onToast, onResolve, undoCount, onUndo }: GmNightProps) {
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

  // Until this step has a choice on record the button is quiet and says what moving on will skip.
  // A fake call never has one, so it looks exactly like a real call nobody has answered yet.
  const [chosen, skip] = (
    {
      cupid: [Boolean(actions.cupidLovers?.[0] && actions.cupidLovers?.[1]), ['Chưa ghép đôi', 'No Lovers yet']],
      doppelganger: [Boolean(actions.doppelgangerTargetId), ['Không chọn ai', 'Pick nobody']],
      bodyguard: [Boolean(actions.guardTargetId), ['Không bảo vệ ai', 'Guard nobody']],
      hunter: [Boolean(actions.hunterTargetId), ['Không ghim ai', 'Mark nobody']],
      werewolf: [
        Boolean(actions.wolfTargetId && (!frenzy || actions.secondWolfTargetId)),
        actions.wolfTargetId ? ['Mới cắn 1 người', 'Only 1 bite'] : ['Không cắn ai', 'Bite nobody'],
      ],
      witch: [Boolean(actions.witchHealTargetId || actions.witchPoisonTargetId), ['Không dùng bình', 'No potion']],
      seer: [Boolean(actions.seerTargetId), ['Không soi ai', 'Inspect nobody']],
    } as Partial<Record<RoleId, [boolean, [string, string]]>>
  )[step.roleId] ?? [true, ['', '']];
  const done = !fake && chosen;
  const then = !next ? (vi ? 'trời sáng' : 'morning') : vi ? `gọi ${roleName(next.roleId, lang)}` : `call ${roleName(next.roleId, lang)}`;
  const nextLabel = done ? then[0].toUpperCase() + then.slice(1) : `${skip[vi ? 0 : 1]}, ${then}`;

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
      const poisonBarred = !poisonUsed && !witchCanPoison(round, players.length);
      // Same rule as Online: only someone who would really die can be healed (not shielded, not an Elder with a life left).
      const dying = getDyingWolfVictimsForWitch(players, actions, frenzy);
      const victims = [actions.wolfTargetId, frenzy ? actions.secondWolfTargetId : null]
        .map((id) => players.find((p) => p.id === id && dying.includes(p.id)))
        .filter((p): p is Player => Boolean(p));
      const bitten = victims.map((v) => v.name).join(vi ? ' và ' : ' and ');
      if (witch && healUsed && poisonUsed) {
        task = vi ? 'Cả hai bình đã dùng: đọc lời gọi, đợi vài giây rồi gọi tiếp.' : 'Both potions are used: read the line, wait a moment, then move on.';
      } else if (!healUsed || !poisonUsed) {
        // Only a Witch who can still heal may learn (or be shown) who was bitten.
        const point = !healUsed && victims.length ? (vi ? 'Chỉ tay vào người bị cắn. ' : 'Point at the victim. ') : '';
        task = point + (vi ? 'Không dùng bình nào cũng được.' : 'Using no potion is fine.');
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
            {poisonUsed ? (vi ? 'Đã hết bình độc' : 'Poison used') : poisonBarred ? (vi ? 'Bình độc: Đêm đầu chưa dùng được' : 'Poison: Not on the first night') : vi ? 'Đầu độc ai? (bỏ trống nếu không)' : 'Poison who? (leave empty for none)'}
          </h3>
          <SeatGrid
            players={players}
            lang={lang}
            compact
            disabled={poisonUsed || poisonBarred}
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
      controls = grid({
        isSelected: (p) => actions.hunterTargetId === p.id,
        onPick: (p) =>
          p.roleId === 'hunter'
            ? onToast(vi ? 'Thợ Săn không thể ghim chính mình.' : 'The Hunter cannot mark themselves.')
            : toggle('hunterTargetId', p.id),
      });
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
      fill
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
            <PrimaryCta data-testid="gm-next-step-btn" variant={done ? 'primary' : 'secondary'} onClick={() => onStep(index + 1)}>
              {nextLabel}
            </PrimaryCta>
          ) : (
            <PrimaryCta data-testid="gm-resolve-night-btn" variant={done || cupidMissing ? 'primary' : 'secondary'} onClick={onResolve} disabled={cupidMissing} lockedLabel={vi ? 'Cupid chưa chọn đủ 2 người' : 'Cupid must link 2 players'}>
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
            <span aria-hidden className={`block w-full h-2 rounded-full ${i === index ? 'bg-accent' : i < index ? 'bg-fg-muted' : 'bg-fg-muted/50'}`} />
          </button>
        ))}
      </nav>
      <Split
        grow={step.roleId !== 'witch'}
        read={
          <>
            {/* The card being called. The call is public, and a fake call draws the same card.
                Its art takes the height the seats leave; the Witch has the most controls, so hers lies down. */}
            <div
              data-phase="day"
              data-testid="gm-call-card"
              className={`relative ui-panel !p-0 !bg-none overflow-hidden flex flex-col justify-center text-center [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:text-left ${step.roleId === 'witch' ? 'max-lg:flex-row max-lg:text-left' : 'grow lg:grow-0'}`}
            >
              <div
                key={step.id}
                className={`relative bg-surface-2 transition-[opacity,translate] duration-300 ease-carve starting:opacity-0 starting:translate-y-6 motion-reduce:transition-none lg:flex-none lg:h-[clamp(13rem,42dvh,25rem)] [@media(max-height:500px)]:flex-none [@media(max-height:500px)]:w-32 [@media(max-height:500px)]:h-auto [@media(max-height:500px)]:min-h-36 ${
                  step.roleId === 'witch' ? 'shrink-0 max-lg:w-24 max-lg:min-h-28' : 'flex-1 basis-0 min-h-24 max-h-72 lg:max-h-none'
                }`}
              >
                <RoleArt role={step.roleId} className="absolute inset-1.5 block w-[calc(100%-0.75rem)] h-[calc(100%-0.75rem)]" />
              </div>
              {/* flex-1 only where the card lies down: in a column it would take half the art's spare height. */}
              <div className={`min-w-0 p-3 space-y-1 [@media(max-height:500px)]:flex-1 ${step.roleId === 'witch' ? 'max-lg:flex-1' : ''}`}>
                <h2 className={`text-name ${step.roleId === 'witch' ? 'pr-12' : ''}`}>{roleName(step.roleId, lang)}</h2>
                <p className={READ_TEXT}>“{step.say}”</p>
              </div>
              <IconButton data-testid="gm-play-callout-btn" label={vi ? 'Phát tiếng gọi' : 'Play callout'} onClick={() => onPlayCallout(step.roleId)} className="!absolute right-2 top-2">
                <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            </div>
            <p data-testid={fake ? 'gm-fake-callout-banner' : undefined} className={`text-base font-bold ${fake ? 'ui-panel px-4 py-3' : 'text-fg'}`}>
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
