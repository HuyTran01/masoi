import type { Dispatch, SetStateAction } from 'react';
import { ChevronLeft, Volume2 } from 'lucide-react';
import type { Language, NightActions, Player, RoleId } from '../../types/game';
import { getDyingWolfVictimsForWitch, witchCanPoison } from '../../game/rules';
import { RoleArt } from '../art/RoleArt';
import { Button, IconButton } from '../ui/Button';
import { MoonTrack } from './scene';
import { PrimaryCta, READ_TEXT, UndoButton, calledName, nameList, roleName } from './shared';
import { Stage, useCrowded, useDense, type MarkKind, type SeatState } from './Table';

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
  round?: number;
  undoCount: number;
  onUndo: () => void;
}

export function GmNight({ lang, steps, index, onStep, players, actions, setActions, frenzy, sealed = false, onPlayCallout, onToast, onResolve, round = 1, undoCount, onUndo }: GmNightProps) {
  const vi = lang === 'vi';
  const step = steps[index];
  const fake = Boolean(step.isFakeCallout);
  const next = steps[index + 1];
  const cupidMissing = steps.some((s) => s.id === 'cupid') && !(actions.cupidLovers?.[0] && actions.cupidLovers?.[1]);
  const nameOf = (id: string | null | undefined) => players.find((p) => p.id === id)?.name;
  const toggle = (key: 'doppelgangerTargetId' | 'seerTargetId' | 'guardTargetId' | 'hunterTargetId', id: string) =>
    setActions((prev) => ({ ...prev, [key]: prev[key] === id ? null : id }));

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

  // What the moderator has to do, under the sentence.
  let task = step.note;
  let answer: string | null = null;
  let potions: React.ReactNode = null;
  /** The Witch's second move, on its own line. */
  let hint: string | null = null;
  const crowded = useCrowded(players.length);
  const dense = useDense(players.length);
  let onPick: (p: Player) => void = () => {};
  let seat: (p: Player) => SeatState = () => ({});
  // A tapped seat takes this role's stamp. A fake call records nothing, so it never shows one.
  const stamp = (kind: MarkKind, is: (p: Player) => boolean, p: Player): SeatState => (!fake && is(p) ? { marks: [kind] } : {});

  switch (step.roleId) {
    case 'cupid':
      answer = actions.cupidLovers?.[0]
        ? `${nameOf(actions.cupidLovers[0])} + ${nameOf(actions.cupidLovers[1]) ?? '…'}`
        : null;
      seat = (p) => stamp('love', () => Boolean(actions.cupidLovers?.includes(p.id)), p);
      onPick = (p) =>
        setActions((prev) => {
          const [a, b] = prev.cupidLovers ?? [];
          if (p.id === a || p.id === b) return { ...prev, cupidLovers: null };
          return { ...prev, cupidLovers: (a && !b ? [a, p.id] : [p.id, '']) as [string, string] };
        });
      break;
    case 'doppelganger':
      seat = (p) => stamp('copy', () => actions.doppelgangerTargetId === p.id, p);
      onPick = (p) =>
        p.roleId === 'doppelganger'
          ? onToast(vi ? 'Nhân Bản không thể chọn chính mình.' : 'The Doppelganger cannot pick themselves.')
          : toggle('doppelgangerTargetId', p.id);
      break;
    case 'werewolf':
      seat = (p) => stamp('bite', () => actions.wolfTargetId === p.id || actions.secondWolfTargetId === p.id, p);
      onPick = (p) =>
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
        });
      break;
    case 'witch': {
      const witch = players.find((p) => p.roleId === 'witch' && p.isAlive && !p.hasUsedPower);
      const healUsed = fake || !witch || Boolean(witch.hasUsedHeal || witch.hasUsedPower);
      const poisonUsed = fake || !witch || Boolean(witch.hasUsedPoison || witch.hasUsedPower);
      // A small table keeps the poison locked on its first night.
      const poisonBarred = !poisonUsed && !witchCanPoison(round, players.length);
      // Same rule as Online: only someone who would really die can be healed (not shielded, not an Elder with a life left).
      const dying = getDyingWolfVictimsForWitch(players, actions, frenzy);
      const victims = [actions.wolfTargetId, frenzy ? actions.secondWolfTargetId : null]
        .map((id) => players.find((p) => p.id === id && dying.includes(p.id)))
        .filter((p): p is Player => Boolean(p));
      const bitten = nameList(lang, victims.map((v) => calledName(lang, players, v.id)));
      if (witch && healUsed && poisonUsed) {
        task = vi ? 'Cả hai bình đã dùng: đọc lời gọi, đợi vài giây rồi gọi tiếp.' : 'Both potions are used: read the line, wait a moment, then move on.';
      } else if (!healUsed || !poisonUsed) {
        // Only a Witch who can still heal may learn (or be shown) who was bitten.
        const point = !healUsed && victims.length ? (vi ? 'Chỉ tay vào người bị cắn. ' : 'Point at the victim. ') : '';
        task = point + (vi ? 'Không dùng bình nào cũng được.' : 'Using no potion is fine.');
      }
      seat = (p) => {
        // A fake call leaves every seat looking like a real one; taps are already muted.
        if (fake) return {};
        const marks: MarkKind[] = [];
        // The bite stamp follows the name above the heal button: a Witch who cannot heal shows neither.
        if (!healUsed && dying.includes(p.id)) marks.push('bite');
        if (actions.witchHealTargetId === p.id) marks.push('heal');
        if (actions.witchPoisonTargetId === p.id) marks.push('poison');
        // The button poisons, so that is all "pressed" means here; a bitten seat is not yet chosen.
        return { marks, locked: poisonUsed || poisonBarred, pressed: actions.witchPoisonTargetId === p.id };
      };
      onPick = (p) => {
        if (poisonUsed || poisonBarred) return;
        const id = actions.witchPoisonTargetId === p.id ? null : p.id;
        if (id && id === actions.witchHealTargetId) {
          onToast(vi ? 'Không thể vừa cứu vừa đầu độc một người.' : 'Cannot heal and poison the same player.');
        } else if (id && p.roleId === 'witch') {
          onToast(vi ? 'Phù Thủy không thể tự đầu độc.' : 'The Witch cannot poison themselves.');
        } else setActions((prev) => ({ ...prev, witchPoisonTargetId: id }));
      };
      // A long table has no height for a note that only says both potions are out; the hint below the line says it.
      potions = crowded && healUsed && poisonUsed ? null : (
        <div className="space-y-1 lg:space-y-3 text-center">
          {healUsed ? (
            <p className="text-sm font-bold text-fg-muted">{vi ? 'Đã hết bình cứu' : 'Heal potion used'}</p>
          ) : victims.length === 0 ? (
            <p className="text-sm font-bold text-fg-muted">{vi ? 'Không ai cần cứu' : 'Nobody to heal'}</p>
          ) : (
            <p data-testid="gm-witch-bitten" className="font-title text-lead lg:text-name leading-tight lg:leading-tight first-letter:uppercase">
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
                // The words change instead of growing a tick: "✓ Cứu" reads as done and as to-do at once.
                className="w-full min-h-12 lg:min-h-14 !px-2 aria-pressed:!bg-celadon aria-pressed:!text-ink aria-pressed:before:!content-none"
              >
                {/* The name is right above; only a second victim needs telling apart. */}
                <span>
                  {actions.witchHealTargetId === v.id ? (vi ? 'Đã cứu' : 'Healed') : vi ? 'Cứu' : 'Heal'}
                  <span className={victims.length > 1 ? '' : 'sr-only'}> {calledName(lang, players, v.id)}</span>
                </span>
              </Button>
            ))}
        </div>
      );
      // Once a seat is poisoned the line names it, as the heal side does above.
      const poisoned = fake ? undefined : players.find((p) => p.id === actions.witchPoisonTargetId);
      if (witch && !(healUsed && poisonUsed))
        hint = poisonUsed
          ? vi ? 'Đã hết bình độc' : 'Poison is used'
          : poisonBarred
          ? vi ? 'Đêm đầu chưa dùng được bình độc' : 'No poison on the first night'
          : poisoned
            ? `${vi ? 'Đầu độc' : 'Poisoning'} ${calledName(lang, players, poisoned.id)}`
            : vi ? 'Chạm ghế để đầu độc' : 'Tap a seat to poison';
      break;
    }
    case 'seer': {
      const seen = fake ? undefined : players.find((p) => p.id === actions.seerTargetId);
      if (seen) {
        const name = calledName(lang, players, seen.id);
        const wolf = seen.roleId === 'werewolf' || seen.roleId === 'wolf_pup';
        answer = wolf
          ? vi ? `Chỉ ngón cái xuống: ${name} là Sói` : `Thumbs down: ${name} is a Wolf`
          : vi ? `Giơ ngón cái lên: ${name} không phải Sói` : `Thumbs up: ${name} is not a Wolf`;
      }
      seat = (p) => stamp('see', () => actions.seerTargetId === p.id, p);
      onPick = (p) => toggle('seerTargetId', p.id);
      break;
    }
    case 'bodyguard':
      seat = (p) => ({
        ...stamp('guard', () => actions.guardTargetId === p.id, p),
        ...(p.protectedLastNight ? { locked: true, note: vi ? 'Đêm trước' : 'Last night' } : {}),
      });
      onPick = (p) => toggle('guardTargetId', p.id);
      break;
    case 'hunter':
      seat = (p) => stamp('aim', () => actions.hunterTargetId === p.id, p);
      onPick = (p) =>
        p.roleId === 'hunter'
          ? onToast(vi ? 'Thợ Săn không thể ghim chính mình.' : 'The Hunter cannot mark themselves.')
          : toggle('hunterTargetId', p.id);
      break;
  }

  if (fake) {
    task = crowded
      ? vi ? 'Gọi giả: đọc to, chờ 5 đến 10 giây.' : 'Fake call: read it, wait 5 to 10 seconds.'
      : vi
        ? 'Gọi giả: vai này đã mất hoặc hết phép. Vẫn đọc to, chờ 5 đến 10 giây rồi gọi tiếp.'
        : 'Fake call: this role is gone or spent. Still read it, wait 5 to 10 seconds, then move on.';
  }

  return (
    <Stage
      players={players}
      lang={lang}
      state={seat}
      onPick={onPick}
      mute={fake}
      sky={<MoonTrack steps={steps} index={index} round={round} lang={lang} onStep={onStep} flat={dense} />}
      center={
        // A long table has no room for the card; the role's name is in the header.
        crowded ? (
          potions
        ) : (
        <>
          {/* The card being called. The call is public, and a fake call draws the same card. */}
          <div
            data-phase="day"
            data-testid="gm-call-card"
            className="ui-panel !bg-none !bg-paper-2 !p-1 flex flex-col text-center w-full max-w-44 lg:max-w-60 mx-auto grow lg:grow-0 shadow-[0_6px_0_rgb(0_0_0/.45)] [[data-phase=night]_&]:brightness-[.82]"
          >
            <div
              key={step.id}
              className={`relative grow basis-0 lg:grow-0 lg:basis-auto [@media(max-height:500px)]:min-h-10 transition-[opacity,translate] duration-300 ease-carve starting:opacity-0 starting:translate-y-6 motion-reduce:transition-none ${potions ? 'lg:h-[clamp(8rem,18dvh,14rem)] min-h-14 [@media(max-height:760px)]:min-h-10' : 'lg:h-[clamp(9rem,30dvh,17rem)] min-h-24 [@media(max-height:760px)]:min-h-14'}`}
            >
              <RoleArt role={step.roleId} className="absolute inset-0 block w-full h-full" />
            </div>
            <h2 className="text-name leading-tight whitespace-nowrap [@media(max-height:500px)]:text-lead">{roleName(step.roleId, lang)}</h2>
          </div>
          {potions}
        </>
        )
      }
      read={
        <>
          {/* The sheet the moderator reads from: the line big, the hand signals under the cut. */}
          <div data-phase="day" className={`ui-panel !bg-none !bg-paper py-2 text-center space-y-1 shadow-[0_6px_0_rgb(0_0_0/.45)] ${crowded ? 'px-1.5' : 'px-3'}`}>
            <p className={READ_TEXT}>“{step.say}”</p>
            {hint && <p className="text-lead lg:text-name leading-snug lg:leading-snug font-bold text-accent">{hint}</p>}
            <div className="flex flex-wrap items-center justify-center gap-x-2 border-t-2 border-dashed border-fg-muted/50 pt-1.5">
              {/* Same look for a fake call: only the words differ, and only the moderator reads them. */}
              <p data-testid={fake ? 'gm-fake-callout-banner' : undefined} className={`flex-1 ${crowded ? 'min-w-24' : 'min-w-36'} text-sm font-bold text-fg`}>
                {task}
              </p>
              <IconButton data-testid="gm-play-callout-btn" label={vi ? 'Phát tiếng gọi' : 'Play callout'} onClick={() => onPlayCallout(step.roleId)}>
                <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            </div>
          </div>
          {answer && (
            <p role="status" className="ui-panel p-2 text-center font-title text-name text-accent">
              {answer}
            </p>
          )}
          {sealed && (
            <p data-testid="gm-village-sealed" className="px-2 text-center text-sm font-bold text-accent">
              {vi ? 'Già Làng đã bị treo: phe Dân mất hết quyền năng.' : 'The Elder was hanged: the Village has lost every power.'}
            </p>
          )}
        </>
      }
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
    />
  );
}
