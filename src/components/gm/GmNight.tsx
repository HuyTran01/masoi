import type { Dispatch, SetStateAction } from 'react';
import { ChevronLeft, Volume2 } from 'lucide-react';
import type { Language, NightActions, Player, RoleId } from '../../types/game';
import { getDyingWolfVictimsForWitch, witchCanPoison } from '../../game/rules';
import { RoleArt } from '../art/RoleArt';
import { Button, IconButton } from '../ui/Button';
import { FIND_ONLY, shortRoleName } from '../../utils/gmRoles';
import { PrimaryCta, READ_TEXT, UndoButton, calledName, roleName } from './shared';
import { Stage, type MarkKind, type SeatState } from './Table';

export interface NightStepDef {
  id: string;
  roleId: RoleId;
  /** The line read out loud. Public: it must not differ between a live and a fake call. */
  say: string;
  /** What the sentence does not already tell the moderator to do. Usually nothing. */
  note: string;
  /** The role is dead or spent: still call it, record nothing. */
  isFakeCallout?: boolean;
  /** Real cards, first night: the moderator points out this many holders before anything else. */
  find?: number;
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
  /** For the moderator alone, on every call of this night. */
  aside?: string;
  onPlayCallout: (roleId: RoleId) => void;
  /** Seats that had no role at the start; only these can be pointed out or cleared. */
  blind?: string[];
  onPointOut?: (id: string) => void;
  onResolve: () => void;
  round?: number;
  undoCount: number;
  onUndo: () => void;
}

/** First night with real cards, once the seats are known: whose choice the next tap records. */
const ASK: Partial<Record<RoleId, [string, string]>> = {
  doppelganger: ['Nhân Bản chọn ai? Chạm người đó.', 'Whom does the Doppelganger copy? Tap them.'],
  bodyguard: ['Bảo Vệ che chở ai? Chạm người đó.', 'Whom does the Bodyguard protect? Tap them.'],
  hunter: ['Thợ Săn ghim ai? Chạm người đó.', 'Whom does the Hunter mark? Tap them.'],
  werewolf: ['Sói cắn ai? Chạm người đó.', 'Whom do the Wolves bite? Tap them.'],
  seer: ['Tiên Tri soi ai? Chạm người đó.', 'Whom does the Seer inspect? Tap them.'],
};

/** What a call records, so "Fix" can drop it together with the seats. */
const TARGETS: Partial<Record<RoleId, (keyof NightActions)[]>> = {
  cupid: ['cupidLovers'],
  doppelganger: ['doppelgangerTargetId'],
  bodyguard: ['guardTargetId'],
  hunter: ['hunterTargetId'],
  werewolf: ['wolfTargetId', 'secondWolfTargetId', 'witchHealTargetId'],
  witch: ['witchHealTargetId', 'witchPoisonTargetId'],
  seer: ['seerTargetId'],
};

/** Height held under the sentence: the "who" line of the first night plus the hint, three lines for the Witch on a phone. */
const holdFor = (role: RoleId, need: number) =>
  role === 'witch'
    ? need ? 'min-h-[calc(3lh+6px)] max-sm:min-h-[calc(4lh+6px)]' : 'min-h-[calc(2lh+6px)] max-sm:min-h-[calc(3lh+6px)]'
    : need ? 'min-h-[calc(3lh+6px)]' : '';

export function GmNight({ lang, steps, index, onStep, players, actions, setActions, frenzy, sealed = false, aside, onPlayCallout, onResolve, round = 1, undoCount, onUndo, blind = [], onPointOut = () => {} }: GmNightProps) {
  const vi = lang === 'vi';
  const step = steps[index];
  const fake = Boolean(step.isFakeCallout);
  const next = steps[index + 1];
  // Linking is the one night choice that cannot be skipped, so Cupid's own call waits for it, while Cupid is still awake.
  // A dead or spent Cupid holds nothing up. Every other power may be passed, and its button says what is passed.
  const toLink =
    steps.some((s) => s.id === 'cupid' && !s.isFakeCallout) && players.some((p) => p.roleId === 'cupid' && p.isAlive && !p.hasUsedPower)
      ? 2 - (actions.cupidLovers?.filter(Boolean).length ?? 0)
      : 0;
  const unlinked = toLink > 0 && step.id === 'cupid';
  const linkLabel = vi ? `Chạm ${toLink < 2 ? 'thêm ' : ''}${toLink} người` : `Tap ${toLink} ${toLink < 2 ? 'more ' : ''}player${toLink > 1 ? 's' : ''}`;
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
  // First night with real cards: the eyes that just opened are tapped before the role acts.
  const need = step.find ?? 0;
  const holders = players.filter((p) => p.roleId === step.roleId);
  const missing = Math.max(0, need - holders.length);
  const passive = FIND_ONLY.includes(step.roleId);
  const finding = need > 0 && (missing > 0 || passive);
  const mine = (p: Player) => blind.includes(p.id) && p.roleId === step.roleId;
  const found = need > 0 && !missing && holders.some(mine);
  // "Fix": back to "who opened their eyes", dropping what was tapped since. A second tap on the right seat, the natural
  // reflex after a wrong one, would otherwise be read as this role's own choice.
  const redo = () => {
    holders.filter(mine).forEach((p) => onPointOut(p.id));
    setActions((prev) => ({ ...prev, ...Object.fromEntries((TARGETS[step.roleId] ?? []).map((key) => [key, null])) }));
  };
  const done = !fake && !finding && chosen;
  // Who opens their eyes on this call without being asked: typed earlier, or the Wolf Cub waking with the pack.
  const wakes = (p: Player) => p.roleId === step.roleId || (step.roleId === 'werewolf' && p.roleId === 'wolf_pup');
  const known = need > 0 && players.some((p) => wakes(p) && !mine(p));
  const lacking = vi ? `Chạm ${known ? 'thêm ' : ''}${missing} ghế` : `Tap ${missing} ${known ? 'more ' : ''}seat${missing > 1 ? 's' : ''}`;
  const nextLabel = done || passive
    ? next ? (vi ? 'Tiếp' : 'Next') : vi ? 'Trời sáng' : 'Morning'
    : next ? skip[vi ? 0 : 1] : `${skip[vi ? 0 : 1]}, ${vi ? 'trời sáng' : 'morning'}`;

  // Online never lets these pick themselves (the pack counts as itself); the Bodyguard and Cupid may. A seat
  // identified on this very call stays tappable, so a second tap can still take it back.
  const own = (p: Player) =>
    !fake && !(need > 0 && mine(p)) && (step.roleId === 'werewolf' ? p.roleId === 'werewolf' || p.roleId === 'wolf_pup' : p.roleId === step.roleId);

  // Under the sentence only what it does not say already; the table itself is the thing to tap.
  let task = step.note;
  let onPick: (p: Player) => void = () => {};
  let seat: (p: Player) => SeatState = () => ({});
  // A tapped seat takes this role's stamp. A fake call records nothing, so it never shows one.
  const stamp = (kind: MarkKind, is: (p: Player) => boolean, p: Player): SeatState => (!fake && is(p) ? { marks: [kind] } : {});

  switch (step.roleId) {
    case 'cupid':
      seat = (p) => stamp('love', () => Boolean(actions.cupidLovers?.includes(p.id)), p);
      onPick = (p) =>
        setActions((prev) => {
          const [a, b] = prev.cupidLovers ?? [];
          if (p.id === a || p.id === b) return { ...prev, cupidLovers: null };
          return { ...prev, cupidLovers: (a && !b ? [a, p.id] : [p.id, '']) as [string, string] };
        });
      break;
    case 'doppelganger':
      seat = (p) => ({ ...stamp('copy', () => actions.doppelgangerTargetId === p.id, p), locked: own(p) });
      onPick = (p) => toggle('doppelgangerTargetId', p.id);
      break;
    case 'werewolf':
      seat = (p) => ({ ...stamp('bite', () => actions.wolfTargetId === p.id || actions.secondWolfTargetId === p.id, p), locked: own(p) });
      onPick = (p) =>
        setActions((prev) => {
          let wolf = prev.wolfTargetId;
          let second = prev.secondWolfTargetId;
          if (wolf === p.id) {
            // With two bites the other one moves up: the button must never say "Bite nobody" while one still dies.
            wolf = second;
            second = null;
          } else if (second === p.id) second = null;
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
      const poisoned = players.find((p) => p.id === actions.witchPoisonTargetId);
      const healed = players.find((p) => p.id === actions.witchHealTargetId);
      // Only a Witch who can still heal may learn (or be shown) who was bitten.
      const bitten = (id: string) => !healUsed && dying.includes(id);
      if (witch)
        task =
          healUsed && poisonUsed
            ? vi ? 'Cả hai bình đã dùng: chờ vài giây.' : 'Both potions are used: wait a moment.'
            : [
                healUsed
                  ? vi ? 'Hết bình cứu.' : 'No heal left.'
                  : healed
                    ? `${vi ? 'Đã chọn cứu' : 'Heal chosen'}: ${calledName(lang, players, healed.id)}.`
                    : dying.length
                      ? vi ? 'Chỉ tay vào người bị cắn, chạm họ để cứu.' : 'Point at the victim; tap them to heal.'
                      : vi ? 'Không ai cần cứu.' : 'Nobody to heal.',
                poisonUsed
                  ? vi ? 'Hết bình độc.' : 'No poison left.'
                  : poisonBarred
                    ? vi ? 'Đêm đầu chưa dùng được bình độc.' : 'No poison on the first night.'
                    : poisoned
                      ? vi ? `Đã chọn độc: ${calledName(lang, players, poisoned.id)}. Chạm lại để bỏ.` : `Poison chosen: ${calledName(lang, players, poisoned.id)}. Tap again to undo.`
                      : vi ? 'Chạm người khác để đầu độc.' : 'Tap someone else to poison.',
              ].join(' ');
      seat = (p) => {
        // A fake call leaves every seat looking like a real one; taps are already muted.
        if (fake) return {};
        const marks: MarkKind[] = [];
        if (bitten(p.id)) marks.push('bite');
        if (actions.witchHealTargetId === p.id) marks.push('heal');
        if (actions.witchPoisonTargetId === p.id) marks.push('poison');
        // A bitten seat is stamped but not yet chosen.
        return {
          marks,
          // Her own seat opens only to heal herself.
          locked: !bitten(p.id) && (poisonUsed || poisonBarred || p.roleId === 'witch'),
          pressed: actions.witchHealTargetId === p.id || actions.witchPoisonTargetId === p.id,
        };
      };
      // Tapping the bitten seat heals, tapping anyone else poisons.
      onPick = (p) => {
        if (bitten(p.id)) {
          setActions((prev) => ({
            ...prev,
            witchHealTargetId: prev.witchHealTargetId === p.id ? null : p.id,
            witchPoisonTargetId: prev.witchPoisonTargetId === p.id ? null : prev.witchPoisonTargetId,
          }));
          return;
        }
        if (poisonUsed || poisonBarred) return;
        const id = actions.witchPoisonTargetId === p.id ? null : p.id;
        setActions((prev) => ({ ...prev, witchPoisonTargetId: id }));
      };
      break;
    }
    case 'seer': {
      const seen = fake ? undefined : players.find((p) => p.id === actions.seerTargetId);
      if (seen) {
        const name = calledName(lang, players, seen.id);
        const wolf = seen.roleId === 'werewolf' || seen.roleId === 'wolf_pup';
        task = wolf
          ? vi ? `Chỉ ngón cái xuống: ${name} là Sói.` : `Thumbs down: ${name} is a Wolf.`
          : vi ? `Giơ ngón cái lên: ${name} không phải Sói.` : `Thumbs up: ${name} is not a Wolf.`;
      }
      seat = (p) => ({ ...stamp('see', () => actions.seerTargetId === p.id, p), locked: own(p) });
      onPick = (p) => toggle('seerTargetId', p.id);
      break;
    }
    case 'bodyguard':
      seat = (p) => ({
        ...stamp('guard', () => actions.guardTargetId === p.id, p),
        ...(p.protectedLastNight ? { locked: true, note: vi ? 'Đêm trước' : 'Last night' } : {}),
      });
      // A heal chosen for a bite this shield now stops would sit there, and tapping it off would poison them.
      onPick = (p) =>
        setActions((prev) => {
          const guardTargetId = prev.guardTargetId === p.id ? null : p.id;
          return { ...prev, guardTargetId, witchHealTargetId: prev.witchHealTargetId === guardTargetId ? null : prev.witchHealTargetId };
        });
      break;
    case 'hunter':
      seat = (p) => ({ ...stamp('aim', () => actions.hunterTargetId === p.id, p), locked: own(p) });
      onPick = (p) => toggle('hunterTargetId', p.id);
      break;
  }

  if (finding) {
    // Holders typed before the match are not to be tapped, so they are not counted in what is asked.
    const ask = need - holders.filter((p) => !blind.includes(p.id)).length;
    const role = shortRoleName(step.roleId, lang);
    const tapThem = known
      ? vi ? `Chạm thêm ${ask} ghế vừa mở mắt.` : `Tap ${ask} more who opened their eyes.`
      : need === 1
        ? vi ? 'Chạm ghế vừa mở mắt.' : 'Tap who opened their eyes.'
        : vi ? `Chạm ${need} ghế vừa mở mắt.` : `Tap the ${need} who opened their eyes.`;
    task = !missing ? '' : `${vi ? `Ai là ${role}?` : `Who has the ${role} card?`} ${tapThem}`;
    onPick = (p) => onPointOut(p.id);
    // Lit: everyone whose eyes should be open now.
    seat = (p) => ({
      chosen: wakes(p),
      pressed: wakes(p),
      locked: wakes(p) ? !mine(p) : !blind.includes(p.id) || p.roleId !== 'villager' || (!missing && need > 1),
    });
  } else if (need) {
    // The line under the sentence stays, so the table does not jump as the taps change meaning.
    task ||= ASK[step.roleId]?.[vi ? 0 : 1] ?? '';
    // These never pick themselves, so tapping their own seat again takes it back.
    if (step.roleId === 'seer' || step.roleId === 'hunter' || step.roleId === 'doppelganger') {
      const act = onPick;
      onPick = (p) => (mine(p) ? onPointOut(p.id) : act(p));
    }
  }

  return (
    <Stage
      players={players}
      lang={lang}
      state={seat}
      onPick={onPick}
      mute={fake}
      center={
        // The card being called. The call is public, and a fake call draws the same card.
        <div
          data-phase="day"
          data-testid="gm-call-card"
          aria-hidden
          className="ui-panel !bg-none !bg-paper-2 !p-1 w-fit mx-auto shadow-[0_6px_0_rgb(0_0_0/.45)] [[data-phase=night]_&]:brightness-[.82]"
        >
          <div
            key={step.id}
            className={`relative aspect-[300/380] transition-[opacity,translate] duration-300 ease-carve starting:opacity-0 starting:translate-y-6 motion-reduce:transition-none ${
              players.length >= 16 ? 'h-24' : 'h-44 max-lg:[@media(max-height:760px)]:h-24'
            } lg:h-[clamp(9rem,30dvh,17rem)]`}
          >
            <RoleArt role={step.roleId} className="absolute inset-0 block w-full h-full" />
          </div>
        </div>
      }
      read={
        <>
          {/* The sheet the moderator reads from. */}
          <div data-phase="day" className="ui-panel !bg-none !bg-paper px-3 py-2 shadow-[0_6px_0_rgb(0_0_0/.45)]">
            <div className="flex items-center gap-2">
              <p className={`flex-1 min-w-0 text-center ${READ_TEXT}`}>“{step.say}”</p>
              <IconButton data-testid="gm-play-callout-btn" label={vi ? 'Phát tiếng gọi' : 'Play callout'} onClick={() => onPlayCallout(step.roleId)}>
                <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            </div>
            {/* Same look for a fake call: only the words differ, and only the moderator reads them. */}
            {/* The room these lines need is held before they appear, so the table stays put under the finger. */}
            <div className={`${holdFor(step.roleId, need)} flex flex-col items-center justify-center text-center text-base leading-snug font-bold border-t-2 border-dashed border-fg-muted/50 pt-1 mt-1 [&:not(:has(button,p:not(:empty)))]:hidden`}>
              {found && (
                <p className="flex items-center justify-center gap-1">
                  <span className="min-w-0 text-balance">
                    {shortRoleName(step.roleId, lang)}: {players.flatMap((p, i) => (wakes(p) ? [`${i + 1}. ${p.name}`] : [])).join(', ')}
                  </span>
                  <Button variant="ghost" data-testid="gm-redo-find-btn" onClick={redo} className="shrink-0 min-h-touch -my-2.5 !px-2 underline">
                    {vi ? 'Sửa' : 'Fix'}
                  </Button>
                </p>
              )}
              <p role="status" data-testid={fake ? 'gm-fake-callout-banner' : undefined} className="text-accent text-balance empty:hidden">
              {!fake ? (
                task
              ) : (
                <>
                  {vi ? 'Gọi giả' : 'Fake call'}
                  {/* The Elder was hanged: why the Village's calls are now empty. */}
                  {sealed && <span data-testid="gm-village-sealed">{vi ? ', phe Dân đã mất quyền' : ', the Village lost its powers'}</span>}
                  {vi ? ': chờ 5 đến 10 giây.' : ': wait 5 to 10 seconds.'}
                </>
              )}
              </p>
            </div>
            {aside && (
              <p role="status" data-testid="gm-heir-note" className="mt-1 text-center text-base leading-snug font-bold text-accent text-balance">
                {aside}
              </p>
            )}
          </div>
        </>
      }
      footer={
        <>
          {index > 0 ? (
            <IconButton label={vi ? 'Quay lại' : 'Back'} data-testid="gm-back-step-btn" onClick={() => onStep(index - 1)} className="self-center">
              <ChevronLeft className="w-6 h-6" aria-hidden />
            </IconButton>
          ) : (
            undoCount > 0 && <UndoButton label={vi ? 'Hoàn tác' : 'Undo'} count={undoCount} onClick={onUndo} />
          )}
          {next ? (
            <PrimaryCta data-testid="gm-next-step-btn" variant={done || (passive && !missing) ? 'primary' : 'secondary'} onClick={() => onStep(index + 1)} disabled={missing > 0 || unlinked} lockedLabel={missing > 0 ? lacking : linkLabel}>
              {nextLabel}
            </PrimaryCta>
          ) : (
            <PrimaryCta data-testid="gm-resolve-night-btn" variant={done || toLink > 0 ? 'primary' : 'secondary'} onClick={onResolve} disabled={toLink > 0 || missing > 0} lockedLabel={missing > 0 ? lacking : unlinked ? linkLabel : vi ? 'Chọn đủ 2 người' : 'Link 2 players'}>
              {nextLabel}
            </PrimaryCta>
          )}
        </>
      }
    />
  );
}
