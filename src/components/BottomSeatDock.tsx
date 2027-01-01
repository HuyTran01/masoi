import React, { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { useScrollFade } from './hud/useScrollFade';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { AgrouEmoteWheel } from './AgrouEmoteWheel';
import { AgrouEmoteEvent, AgrouEmoteId, AgrouNotebookState, CAMPFIRE_ABSTAIN_ID, doubleVoterId, isVoiceMicLockedAtNight, tallyVotesWithMayor, type VoicePlan } from '../game/agrouMechanics';
import { AutoGMNightStep } from '../game/autoGM';
import { ROLES } from '../game/roles';
import { buildVoteTallyEntries, drewThePair, witchCanPoison } from '../game/rules';
import { badgeLines } from '../game/chatChannels';
import { ChatMessage, DrawerTool, GameMode, Language, Phase, Player, PropType, VoteRecord } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { HUD } from '../utils/i18nHud';
import { HudBoard } from './hud/HudBoard';
import { dialLabel } from './hud/phaseName';
import { UseOnlineVoiceResult } from '../utils/useOnlineVoice';
import { Armchair, Crosshair, Eye, Footprints, Heart, Loader2, MessageSquare, Mic, MicOff, PawPrint, Plus, Shield, Skull, Smartphone, SmilePlus, VenetianMask, Volume2, VolumeX, X } from 'lucide-react';
import { RoleEmblem } from './icons/RoleEmblems';
import { IconButton } from './ui/Button';
import { MicAudienceMark } from './hud/MicLiveButton';
import { Seal } from './ui/Seal';
import { Sheet } from './ui/Sheet';
import { drawerWidth, useHud } from './hud/HudFrame';
import { Badge, SeatTile, type SeatBadge } from './hud/SeatTile';
import { chipSpec, printSpec, sealSlots, seatsNeedOwnRow, stackedDock, voteLeaders } from './hud/seatLogic';

export interface BottomSeatDockProps {
  renderQuickFriend?: (userId: string) => React.ReactNode;
  /** Small screens: get up and walk (undefined when nobody may move now). */
  onToggleWalk?: () => void;
  walking?: boolean;
  /** Desktop, standing up by day: sit back down. */
  onReturnToSeat?: () => void;
  /** Why the mic could not open, shown beside its button. */
  micNote?: string;
  /** Who the mic speaks to (see `voicePlan`). */
  voiceAudience: VoicePlan['audience'];
  activeDrawer: DrawerTool;
  /** The Witch's cure choice tonight (also holds a bot Witch's pick: read it only on my own Witch turn). */
  healTargetId: string | null;
  /** Any right-hand drawer (chat, notebook, role list, ...): the dock sizes itself for what is left. */
  drawer: 'chat' | 'wide' | null;
  activePropTool: PropType | null;
  activeSpeakers: string[];
  packSpeakers?: string[];
  /** Online: people who are out, as the server last told the village. */
  outs?: Record<string, 'left' | 'offline' | 'away'>;
  activeToolPopover: "none" | "props";
  cupidLovers: [string, string] | null;
  currentNightStep: AutoGMNightStep | null;
  doppelgangerTargetId: string | null;
  gameMode: GameMode;
  handleSelect3DPlayer: (targetId: string) => void;
  handleToggleMicSafe: () => void;
  handleTogglePlayerSuspectTag: (playerId: string, forcedTag?: 'wolf_suspect' | 'trusted') => void;
  handleTriggerEmote: (emote: AgrouEmoteId, actorId?: string, remoteEvent?: AgrouEmoteEvent) => void;
  handleTriggerUserSpeech: (transcript: string) => void;
  isDockCollapsed: boolean;
  isMicOn: boolean;
  isPlayerAwakeAtNight: boolean;
  lang: Language;
  mayorId: string | null;
  me: Player;
  messages: ChatMessage[];
  /** This night turn is decided (confirmed online, or the Seer already looked): seats are locked. */
  nightLocked: boolean;
  notebook: AgrouNotebookState;
  onlineVoice: UseOnlineVoiceResult;
  phase: Phase;
  players: Player[];
  roomId: string;
  round: number;
  seatStripRef: RefObject<HTMLDivElement | null>;
  secondWolfTargetId: string | null;
  selectedTargetId: string | null;
  setActivePropTool: Dispatch<SetStateAction<PropType | null>>;
  setActiveToolPopover: Dispatch<SetStateAction<"none" | "props">>;
  showOnboardingTour: boolean;
  suspectTags: Record<string, "trusted" | "wolf_suspect" | undefined>;
  t: UITranslationSchema;
  toggleDrawerPanel: (drawer: DrawerTool) => void;
  toggleToolPopoverPanel: (popover: 'props') => void;
  /** Online connection is down: nothing that reaches the server can be pressed. */
  offline: boolean;
  /** Solo: the vote is locked in, seats no longer take it back. */
  voteLocked: boolean;
  gateKind?: 'start' | 'night' | 'talk';
  votes: VoteRecord[];
  votesMap: Record<string, number>;
  /** Wolves only: packmates' picks this night. */
  wolfPackPicks: Record<string, { primary?: string; secondary?: string }> | null;
}

const NIGHT_SEAL: Record<string, typeof Eye> = {
  werewolf: PawPrint, seer: Eye, witch: Skull, bodyguard: Shield, hunter: Crosshair, cupid: Heart, doppelganger: VenetianMask,
};
const isWolf = (p: Player) => p.roleId === 'werewolf' || p.roleId === 'wolf_pup';

export function BottomSeatDock(props: BottomSeatDockProps) {
  const {
    activeDrawer, voiceAudience, micNote, outs, drawer, healTargetId, activePropTool, activeSpeakers, packSpeakers, activeToolPopover, renderQuickFriend, onToggleWalk, walking, onReturnToSeat, cupidLovers, currentNightStep,
    doppelgangerTargetId, gameMode, handleSelect3DPlayer, handleToggleMicSafe, handleTogglePlayerSuspectTag,
    handleTriggerEmote, handleTriggerUserSpeech, isDockCollapsed, isMicOn, isPlayerAwakeAtNight, lang,
    mayorId, me, messages, nightLocked, notebook, onlineVoice, phase, players, roomId, round, seatStripRef,
    secondWolfTargetId, selectedTargetId, setActivePropTool, setActiveToolPopover, showOnboardingTour, suspectTags, t,
    toggleDrawerPanel, toggleToolPopoverPanel, offline, voteLocked, gateKind, votes, votesMap, wolfPackPicks,
  } = props;
  const h = HUD[lang];
  const { w, h: vh, kind } = useHud();
  const [tallyOpen, setTallyOpen] = useState(false);

  // Chat badge counts unread lines of talk, not the whole log; pack lines are marked inside the chat only.
  const lines = badgeLines(messages, me);
  const [seen, setSeen] = useState(lines);
  useEffect(() => {
    if (activeDrawer === 'chat' || lines < seen) setSeen(lines);
  }, [activeDrawer, lines, seen]);
  const unread = Math.max(0, lines - seen);

  const night = phase === 'night';
  const voting = phase === 'day_voting';
  // Only the desktop hangs the prints over the village; on a phone they would cover it.
  const hung = voting && kind === 'L';
  const stepKey = currentNightStep?.key;
  const myNightPick = night && me.isAlive && isPlayerAwakeAtNight;
  const throwing = Boolean(activePropTool) && (phase === 'day_discussion' || voting);
  const picking = (myNightPick && !nightLocked) || throwing;
  const compact = kind !== 'L';

  const screenW = w - (drawer ? drawerWidth(w, vh, drawer === 'chat') : 0);
  const micLocked = isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId);
  // Phone vote row (art bible 7.9): Solo keeps only chat and notebook so "lock vote" fits beside them.
  const tightVote = voting && kind !== 'L' && gameMode !== 'online';
  const showEmotes = !night && me.isAlive && !tightVote;
  const showMic = !micLocked && !tightVote;
  // The chat drawer has its own voice bar, except on short screens where it hides it for the keyboard.
  const dockMic = showMic && (activeDrawer !== 'chat' || vh <= 450);
  // A browser that blocks audio until a tap: without this a listener hears nothing and is never told.
  const hearBtn = gameMode === 'online' && onlineVoice.audioBlocked && activeDrawer !== 'chat';
  const walkBtn = Boolean(onToggleWalk) && !me.isAlive;
  // The room the buttons beside the seats take (44px + 4 gap each), read off the row itself: a count kept by hand
  // missed a button twice.
  const toolsRef = useRef<HTMLDivElement>(null);
  const [toolsW, setToolsW] = useState(0);
  useLayoutEffect(() => {
    const row = [...(toolsRef.current?.children ?? [])] as HTMLElement[];
    setToolsW(row.reduce((sum, b) => sum + (b.offsetWidth ? b.offsetWidth + 4 : 0), 0));
  });
  // The bar's real width: on a notched phone held sideways it is narrower than the window.
  const [barW, setBarW] = useState(0);
  useLayoutEffect(() => {
    const bar = document.querySelector('[data-tour-id="bottom-dock"]');
    if (!bar) return;
    // content box: an open drawer's padding is already left out
    const watch = new ResizeObserver(([entry]) => setBarW(entry.contentRect.width));
    watch.observe(bar);
    return () => watch.disconnect();
  }, []);
  const inner = barW || screenW - 16;
  const beside = inner - 250 - toolsW - 16;
  // landscape phones: from 15 seats the two rows take the whole width (wide one-line cards) and the buttons go below
  const oneRow = players.length * 48 - 4;
  const ownRow = kind === 'S' && !stackedDock(kind, screenW) && oneRow > beside && (oneRow <= inner || players.length >= 15 || seatsNeedOwnRow(players.length, beside));
  const dockW = stackedDock(kind, screenW) || ownRow ? inner : kind === 'L' ? screenW - 276 - 40 : beside;

  const tally = tallyVotesWithMayor(votes, mayorId);
  const entries = buildVoteTallyEntries(players, votes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID));
  const leaders = voting ? voteLeaders(votesMap, CAMPFIRE_ABSTAIN_ID) : [];
  const chips = chipSpec(kind, players.length, dockW, picking || voting, window.innerHeight < 700);
  const prints = printSpec(kind, players.length, screenW);
  const showSeats = !isDockCollapsed || showOnboardingTour;

  // Small portrait row: keep whoever is speaking on screen.
  // Speakers arrive as names (Online and Solo alike).
  const speaker = players.find((p) => p.name === activeSpeakers[0])?.id;
  useEffect(() => {
    if (chips.cols || !speaker) return;
    seatStripRef.current?.querySelector(`[data-testid="dock-player-${speaker}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [speaker, chips.cols, seatStripRef]);
  useScrollFade(seatStripRef);

  // A phone that is voting, picking at night or haunting: every card says who it is (the plates are numbers there).
  const nameBand = kind !== 'L' && (voting || myNightPick || !me.isAlive);
  const seatView = (p: Player, idx: number) => {
    const isMe = p.id === me.id;
    const isCupidPick = night && me.roleId === 'cupid' && round === 1;
    const selected = isCupidPick
      ? Boolean(cupidLovers?.includes(p.id))
      : selectedTargetId === p.id || (night && secondWolfTargetId === p.id);
    const speaking = p.isAlive && activeSpeakers.includes(p.name);
    const out = p.isAlive ? outs?.[p.id] : undefined;
    const away = out === 'offline' || out === 'away';
    const cover = out === 'left' || out === 'away';
    const mayor = mayorId === p.id && p.isAlive;
    const lover = me.loverId === p.id || (drewThePair(me) && Boolean(cupidLovers?.[0] && cupidLovers?.[1] && cupidLovers.includes(p.id)));
    const packmate = !isMe && isWolf(me) && isWolf(p);
    const model = me.roleId === 'doppelganger' && (doppelgangerTargetId === p.id || me.targetPlayerId === p.id);
    const trust = notebook.playerNotes[p.id]?.trust;
    const tag = suspectTags[p.id];
    const mark: SeatBadge | undefined =
      trust && trust !== 'unknown'
        ? trust === 'trusted' ? 'trusted' : trust === 'suspicious' ? 'suspect' : 'wolf'
        : tag === 'trusted' ? 'trusted' : tag === 'wolf_suspect' ? 'wolf' : undefined;

    // Why this seat cannot be picked right now. Uses only what this viewer already knows.
    let reason: string | undefined;
    if (myNightPick) {
      if (me.hasUsedPower && (me.roleId === 'seer' || me.roleId === 'bodyguard' || me.roleId === 'witch')) reason = h.rSealed;
      else if (!p.isAlive) reason = h.rDead;
      else if (stepKey === 'werewolf' && packmate) reason = h.rPack;
      else if (isMe && stepKey && ['werewolf', 'seer', 'hunter', 'witch', 'doppelganger'].includes(stepKey)) reason = h.rSelf;
      else if (stepKey === 'bodyguard' && p.protectedLastNight) reason = h.rLastNight;
    } else if (throwing) {
      reason = !p.isAlive ? h.rDead : isMe ? h.rSelf : undefined;
    } else if (night && !p.isAlive && me.isAlive) {
      reason = h.rDead;
    }

    const disabled =
      offline ||
      Boolean(reason) ||
      // No poison left: seats cannot be tapped, and no label that would read as being about that player.
      (myNightPick && stepKey === 'witch' && (Boolean(me.hasUsedPoison) || !witchCanPoison(round, players.length))) ||
      (throwing && !me.isAlive) ||
      (night && (!me.isAlive || nightLocked)) ||
      (voting && !throwing && (!me.isAlive || !p.isAlive || isMe || voteLocked)) ||
      (!night && !p.isAlive);

    const name = isMe ? h.you : p.name.trim();
    const roleName = !me.isAlive ? ROLES[p.roleId].name[lang] : '';
    const badgeKind: SeatBadge | undefined = speaking ? 'speaking' : mayor ? 'mayor' : lover ? 'lover' : packmate ? 'packmate' : model ? 'model' : mark;
    const badgeTitle: Record<SeatBadge, string> = {
      speaking: h.speaking, mayor: h.mayor, lover: h.lover, packmate: h.packmate, model: h.model, suspect: h.suspect, wolf: h.suspect, trusted: h.trusted,
    };

    const count = votesMap[p.id] || 0;
    const voters = entries.find((e) => e.playerId === p.id)?.voters ?? [];
    const leading = leaders.includes(p.id);

    const label = [
      `#${idx + 1} ${p.name}`,
      isMe && h.isYou,
      !p.isAlive && h.rDead,
      away && h.away,
      cover && h.covered,
      gameMode === 'online' && p.isBot && 'Bot',
      selected && h.selected,
      reason && reason !== h.rDead && reason,
      speaking && h.speaking,
      mayor && h.mayor,
      lover && h.lover,
      packmate && h.packmate,
      model && h.model,
      mark && badgeTitle[mark],
      roleName,
      count > 0 && h.votes(count, voters.map((v) => v.name).join(', ')),
      leading && h.leading,
    ]
      .filter(Boolean)
      .join(' · ');

    const packPicks =
      stepKey === 'werewolf' && myNightPick && wolfPackPicks
        ? Object.entries(wolfPackPicks)
            .filter(([wolfId, pick]) => wolfId !== me.id && (pick.primary === p.id || pick.secondary === p.id))
            .map(([wolfId]) => players.findIndex((pl) => pl.id === wolfId) + 1)
        : [];

    let strip: React.ReactNode = null;
    let stripAt: 'left' | 'right' | 'full' = 'full';
    // On a named tile "Bạn" already says why you cannot pick yourself.
    // where the card names the seat, "you" and a struck-through name already say why it cannot be picked
    if (reason && reason !== h.rPack && !(voting && !throwing) && !(reason === h.rSelf && chips.named) && !(nameBand && (reason === h.rSelf || reason === h.rDead))) {
      strip = <span data-testid={reason === h.rLastNight ? `guard-repeat-badge-${p.id}` : undefined}>{reason}</span>;
    } else if (packPicks.length) {
      stripAt = 'right';
      // Packmates' seals on their target, only in a wolf's DOM.
      strip = (
        <span className="flex justify-center gap-0.5">
          {packPicks.map((n) => (
            <span key={n} data-pack-pick={n} className="min-w-[16px] rounded-cut border-2 border-current px-0.5 leading-[12px] tabular-nums">{n}</span>
          ))}
        </span>
      );
    } else if (!me.isAlive && phase !== 'day_voting') {
      strip = <RoleEmblem roleId={p.roleId} className="mx-auto w-4 h-4" />;
      stripAt = 'left';
    }

    // My seal: the cross of a vote, or what my night action does. Only my own screen ever draws it.
    const cured = myNightPick && stepKey === 'witch' && healTargetId === p.id;
    const SealIcon = cured
      ? Plus
      : myNightPick && stepKey && selected
      ? NIGHT_SEAL[stepKey]
      : voting && !throwing && me.isAlive && selected
      ? X
      : undefined;
    const locked = night ? myNightPick && nightLocked : voting && voteLocked;

    return {
      // paw and heart read as solid prints, the others as strokes
      seal: SealIcon ? (
        <SealIcon className="mx-auto h-[1.3em] w-[1.3em]" strokeWidth={3.5} fill={SealIcon === PawPrint || SealIcon === Heart ? 'currentColor' : 'none'} aria-hidden />
      ) : null,
      locked,
      name,
      label,
      isMe,
      away,
      cover,
      selected,
      disabled,
      dimmed: Boolean(reason) && p.isAlive,
      selectable: (picking || voting) && !disabled,
      badge: badgeKind ? <Badge kind={badgeKind} size={compact || (hung && prints.row) ? 18 : 24} title={badgeTitle[badgeKind]} pack={badgeKind === 'speaking' && packSpeakers?.includes(p.name)} /> : null,
      strip,
      stripAt,
      count,
      voters,
      leading,
    };
  };

  const tile = (p: Player, idx: number, print: boolean) => {
    const v = seatView(p, idx);
    const spec = print ? prints : chips;
    // Two lines of Vietnamese need 15px each, or the marks of one line run into the other. The portrait gives up the
    // room, so the card and the dock stay as tall as they were; whatever hangs on the portrait follows this size.
    const face = !print && nameBand && !chips.oneLine ? spec.face - 6 : spec.face;
    const row = print && Boolean(prints.row);
    const smallCount = compact || spec.w < 100; // 20-seat prints are narrow on desktop too
    // On the portrait's bottom-right corner; shrinks where the portrait leaves no room beside the face.
    const baseCount = smallCount ? (v.leading ? 30 : 26) : v.leading ? 42 : 34;
    const chipVote = voting && !print;
    const countSize = row ? (v.leading ? 22 : 20) : chipVote ? Math.max(16, Math.min(20, Math.floor(spec.w * 0.34))) :
      baseCount + 2 <= face * 0.45 ? baseCount : Math.min(baseCount, Math.max(20, Math.round((spec.w - face) / 2 + face * 0.26 - 2)));
    // my own big seal takes the left of the seal row on the print I chose
    const taken = (v.voters.some((x) => x.id === mayorId) ? 14 : 0) + (v.seal ? Math.max(30, Math.round(prints.w * 0.42)) : 0);
    // Row print: one line beside the face, the count then as many 18px seals as fit (none: the count says it all).
    const rowRoom = Math.max(0, Math.floor((prints.w - 56 - countSize) / 20));
    const shownInRow = v.voters.length <= rowRoom ? v.voters.length : Math.max(0, rowRoom - 1);
    const slots = row
      ? { shown: shownInRow, more: shownInRow ? v.voters.length - shownInRow : 0 }
      : sealSlots(v.voters.length, kind, prints.w - 2 - taken);
    // Own seal always first.
    const ordered = [...v.voters].sort((a, b) => Number(b.id === me.id) - Number(a.id === me.id));
    const sealSize = row ? 18 : !compact && v.voters.length <= 4 ? 28 : compact ? 20 : 24;
    const seal = (n: number) => (
      <Seal size={sealSize} className="[&>span]:!text-[12px]">{n}</Seal>
    );
    const count = voting && v.count > 0 && (
      // To look at only: a tap on it lands on the print (the seat's aria-label already says who voted).
      <span
        aria-hidden
        data-testid={`vote-count-${p.id}`}
        // ends at the chin line: off the name, the vote seals and the neighbour's number
        className={`pointer-events-none grid place-items-center rounded-full border-2 border-ink font-title tabular-nums leading-none ${row && v.leading ? 'bg-son text-ivory' : 'bg-hoe text-ink'} ${row ? 'shrink-0' : 'absolute right-0.5 z-10'}`}
        // phone: the bottom-right corner of the portrait; desktop print: the strip under it, or first on the vote line
        style={{ top: row ? undefined : chipVote ? face - countSize - 1 : face, width: countSize, height: countSize, fontSize: Math.round(countSize * 0.58) }}
      >
        {v.count}
      </span>
    );
    return (
      <SeatTile
        key={p.id}
        player={p}
        seat={idx}
        variant={print ? 'print' : 'chip'}
        row={row}
        width={spec.w}
        height={print ? prints.h : undefined}
        face={face}
        named={spec.named}
        // short phones: the smaller number pill lets the seal sit higher, so rows stay low
        compact={compact || (!print && window.innerHeight < 700)}
        // two rows and more: a lifted card would lie over the one above it and take its taps
        tight={!print && (chips.stacked || (chips.cols > 0 && chips.cols < players.length))}
        name={v.name}
        label={v.label}
        isMe={v.isMe}
        selected={v.selected}
        selectable={v.selectable}
        disabled={v.disabled}
        dimmed={v.dimmed}
        away={v.away}
        cover={v.cover}
        bot={gameMode === 'online' && p.isBot}
        badge={v.badge}
        strip={v.strip}
        seal={v.seal}
        nameBand={!print && nameBand}
        stripAt={v.stripAt}
        oneLine={!print && chips.oneLine}
        cornerTaken={chipVote && v.count > 0}
        locked={v.locked}
        faded={v.locked && !v.seal}
        dropDelay={Math.min(idx * 30, 280)}
        // Ghost, voting: the role mark sits beside the portrait so prints keep their height.
        side={print && !me.isAlive ? <RoleEmblem roleId={p.roleId} className="w-4 h-4" /> : null}
        seals={
          print && (v.voters.length > 0 || (row && count)) ? (
            <>
              {row && count}
              {ordered.slice(0, slots.shown).map((voter) => (
                <span
                  key={voter.id}
                  data-vote-seal={voter.seatNumber}
                  // room on the right for the chief's x2 tag, so both numbers read on their own
                  className={`relative inline-flex items-center leading-none ${voter.id === mayorId ? 'mr-3' : ''}`}
                >
                  <span className={`inline-block animate-stamp-in rounded-cut ${voter.id === me.id ? 'outline outline-[3px] -outline-offset-1 outline-hoe' : ''}`}>{seal(voter.seatNumber)}</span>
                  {/* the chief's vote counts twice */}
                  {voter.id === mayorId && (
                    <span data-mayor-seal className="absolute -right-3.5 top-0 z-[1] rounded-cut border border-ink bg-ivory px-px text-[12px] font-bold leading-[12px] text-ink">×2</span>
                  )}
                </span>
              ))}
              {slots.more > 0 && <span className="text-[12px] font-bold">+{slots.more}</span>}
            </>
          ) : null
        }
        onClick={() => handleSelect3DPlayer(p.id)}
        onContextMenu={() => handleTogglePlayerSuspectTag(p.id)}
      >
        {print && (
          <>
            {/* the string the print hangs from, and its peg (a bow when this seat leads) */}
            <span aria-hidden className="absolute -top-1 h-0.5 bg-hoe pointer-events-none" style={{ left: -prints.gap / 2, right: -prints.gap / 2 }} />
            {v.leading ? (
              <svg data-leading aria-hidden viewBox="0 0 32 16" className={`absolute left-1/2 -translate-x-1/2 w-8 pointer-events-none ${row ? '-top-2 h-3' : '-top-3 h-4'}`}>
                <path d="M16 8L3 1v13zM16 8l13-7v13z" className="fill-hoe stroke-ink" strokeWidth="2" strokeLinejoin="round" />
                <circle cx="16" cy="8" r="4" className="fill-son stroke-ink" strokeWidth="2" />
              </svg>
            ) : (
              <span aria-hidden className={`absolute left-1/2 -translate-x-1/2 w-2 rounded-cut border border-ink bg-wood pointer-events-none ${row ? '-top-[5px] h-2' : '-top-2 h-3'}`} />
            )}
          </>
        )}
        {!row && count}
        {spec.named && !voting && !picking && !v.isMe && gameMode === 'online' && (activeSpeakers.includes(p.name) || onlineVoice.mutedPeerIds[p.id]) && (
          <button
            type="button"
            data-testid={`voice-mute-seat-${p.id}`}
            aria-pressed={Boolean(onlineVoice.mutedPeerIds[p.id])}
            aria-label={`${onlineVoice.mutedPeerIds[p.id] ? (lang === 'vi' ? 'Bật tiếng' : 'Unmute') : lang === 'vi' ? 'Tắt tiếng' : 'Mute'} ${p.name}`}
            onClick={() => onlineVoice.togglePeerMute(p.id)}
            // Wide cards only: on a narrow one it sat on the face just as they spoke. The chat's list mutes there.
            className="absolute left-0 z-10 w-5 h-5 grid place-items-center rounded-cut border border-ink bg-ivory text-ink cursor-pointer before:absolute before:-inset-2"
            style={{ top: face - 20 }}
          >
            {onlineVoice.mutedPeerIds[p.id] ? <VolumeX className="w-3.5 h-3.5" aria-hidden /> : <Volume2 className="w-3.5 h-3.5" aria-hidden />}
          </button>
        )}
        {!print && spec.named && phase === 'day_discussion' && !picking && renderQuickFriend && gameMode === 'online' && !p.isBot && !v.isMe && (
          // Wide cards only: on a narrow one any tap near the middle sent a friend request. Bottom-right corner,
          // wholly inside the card and clear of the face; the hit area grows only inward, about 24px.
          <span className="absolute right-0 z-10 leading-[0] *:before:!-top-1 *:before:!-left-1" style={{ top: face - 20 }}>
            {renderQuickFriend(p.id)}
          </span>
        )}
      </SeatTile>
    );
  };

  const channel = voiceAudience === 'locked' ? 'living' : voiceAudience;
  const connecting = !micLocked && onlineVoice.isMicConnecting;
  const micOn = isMicOn && !micLocked && !connecting;
  const micLabel = connecting
    ? lang === 'vi' ? 'Đang kết nối mic...' : 'Connecting mic...'
    : micOn
    ? channel === 'wolf' ? `${h.micOff} (${lang === 'vi' ? 'Bầy Sói' : 'Wolf pack'})` : h.micOff
    : channel === 'ghost'
    ? lang === 'vi' ? 'Kênh Voice Hồn Ma (Riêng)' : 'Private Ghost Voice Channel'
    : channel === 'wolf'
    ? lang === 'vi' ? 'Kênh Voice Bầy Sói (Riêng)' : 'Private Wolf Pack voice'
    : t.toggleMic;
  const tool = 'relative !w-11 !h-11 !min-w-[44px] !min-h-[44px] !p-0';

  const abstainers = tally.abstainerIds.map((id) => players.find((p) => p.id === id)).filter((p): p is Player => Boolean(p));
  const voterName = (id: string, fallback: string) => `${id === me.id ? h.you : fallback}${id === doubleVoterId(votes, mayorId) ? ' (x2)' : ''}`;

  return (
    <>
      {activeToolPopover === 'props' && !offline && (
        <div className="[grid-area:extra] relative z-30 justify-self-center w-full min-w-0 max-w-md sm:max-lg:max-w-2xl lg:min-w-[18rem] pointer-events-auto">
          <AgrouEmoteWheel
            lang={lang}
            isDayPhase={!night}
            isAlive={me.isAlive}
            activePropTool={activePropTool}
            onTriggerEmote={(emote) => handleTriggerEmote(emote, me.id)}
            onSelectPropTool={setActivePropTool}
            onClose={() => setActiveToolPopover('none')}
            onWalk={walking ? undefined : onToggleWalk}
          />
        </div>
      )}
      {micNote && activeToolPopover === 'none' && (
        // hangs above the `extra` cell: the night console and the potions live in that cell and must stay clear
        <div className="[grid-area:extra] relative self-start h-0 z-30">
          <p role="alert" data-testid="mic-note" className={`absolute bottom-1 ${kind === 'L' ? 'right-0' : 'left-0'} ui-panel w-max max-w-[min(20rem,100%)] px-2 py-1 text-caption font-bold text-danger`}>
            {micNote}
          </p>
        </div>
      )}

      {showSeats && hung && (
        // Vote: the seats leave the dock and hang as prints above the circle.
        <div
          data-testid="vote-prints"
          className="fixed left-0 z-10 flex flex-col items-center pointer-events-none mt-[env(safe-area-inset-top)]"
          style={{ top: prints.row ? 193 : 198, right: w - screenW }}
        >
          <div className="grid" style={{ gridTemplateColumns: `repeat(${prints.cols}, ${prints.w}px)`, columnGap: prints.gap, rowGap: prints.row ? 7 : 14 }}>
            {players.map((p, idx) => tile(p, idx, true))}
          </div>
        </div>
      )}
      {showSeats && !hung && (
        <div className={`[grid-area:seats] min-w-0 ${chips.stacked ? '-mx-2' : ''}`} data-seats-own-row={ownRow ? (night ? 'night' : 'day') : undefined}
          // sideways from 15 players the seats stand over the near side of the 3D ring: the camera makes room
          data-seats-tall={(kind === 'S' && players.length >= 15) || undefined}>
          <div
            ref={seatStripRef}
            data-tour-id="seats"
            data-testid={voting ? 'vote-prints' : undefined}
            data-stacked={chips.stacked || undefined}
            className={
              chips.cols
                ? 'mx-auto grid w-fit max-w-full items-stretch py-1 [@media(max-height:699px)]:!gap-y-1 [@media(max-height:699px)]:py-0'
                : 'flex w-full overflow-x-auto overscroll-x-contain pt-2 pb-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [justify-content:safe_center]'
            }
            // stacked rows keep 6px between them for the number pill and badge that overhang a card's top
            style={chips.cols ? { gridTemplateColumns: `repeat(${chips.cols}, ${chips.w}px)`, columnGap: chips.gap, rowGap: chips.stacked ? 6 : chips.gap } : { gap: chips.gap }}
          >
            {players.map((p, idx) => <div key={p.id} className="flex shrink-0">{tile(p, idx, false)}</div>)}
          </div>
        </div>
      )}

      <div
        ref={toolsRef}
        className={`[grid-area:tools] flex items-center gap-1 pointer-events-auto ${kind === 'L' && !voting ? 'justify-end' : ''}`}
      >
        <IconButton label={t.drawerChatTitle} data-testid="hud-chat-btn" aria-pressed={activeDrawer === 'chat'} onClick={() => toggleDrawerPanel('chat')} className={tool}>
          <MessageSquare className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          {unread > 0 && (
            <span data-testid="chat-unread-badge" className="absolute -right-1 -top-1 min-w-[18px] rounded-full border border-ink bg-hoe px-1 text-[12px] leading-4 text-ink tabular-nums">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </IconButton>
        {onReturnToSeat && (
          <IconButton label={t.sitBackBtn} data-testid="return-to-seat-btn" onClick={onReturnToSeat} className={`${tool} max-lg:hidden`}>
            <Armchair className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
        )}
        {showEmotes && (
          <IconButton
            label={t.emotesAndProps}
            data-testid="toggle-props-popover-btn"
            aria-pressed={activeToolPopover === 'props' || Boolean(activePropTool)}
            disabled={offline}
            onClick={() => toggleToolPopoverPanel('props')}
            className={tool}
          >
            <SmilePlus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
        )}
        {hearBtn && (
          <IconButton label={lang === 'vi' ? 'Chạm để nghe' : 'Tap to hear'} data-testid="voice-bar-unlock-audio-btn" onClick={onlineVoice.unlockAudio} className={tool}>
            <Volume2 className="w-6 h-6 text-accent" strokeWidth={2.5} aria-hidden />
          </IconButton>
        )}
        {walkBtn && (
          <IconButton
            label={lang === 'vi' ? 'Bay quanh' : 'Fly around'}
            data-testid="walk-toggle-btn"
            aria-pressed={walking}
            onClick={onToggleWalk}
            className={`${tool} lg:hidden`}
          >
            <Footprints className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
        )}
        {/* Single mic control (one source of truth: App isMicOn). Living players have no mic at night, except the pack. */}
        {dockMic && (
          <IconButton
            label={micLabel}
            data-testid="hud-mic-toggle-btn"
            data-voice-channel={channel}
            aria-pressed={micOn}
            onClick={(e) => {
              e.currentTarget.blur();
              handleToggleMicSafe();
            }}
            className={tool}
          >
            {connecting ? (
              <Loader2 className="w-6 h-6 animate-spin" aria-hidden />
            ) : micOn ? (
              <Mic className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            ) : (
              <MicOff className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            )}
            <MicAudienceMark audience={voiceAudience} />
          </IconButton>
        )}
        {gameMode === 'gm' && (
          <>
            <IconButton label={t.drawerGMTitle} onClick={() => toggleDrawerPanel('gm')} className={tool}>
              <Shield className="w-6 h-6" aria-hidden />
            </IconButton>
            <IconButton label={t.drawerCardsTitle} onClick={() => toggleDrawerPanel('cards')} className={tool}>
              <Smartphone className="w-6 h-6" aria-hidden />
            </IconButton>
          </>
        )}
      </div>

      {voting && !offline && activeToolPopover === 'none' && (entries.length > 0 || tally.abstainCount > 0) && (
        <HudBoard phaseName={dialLabel(phase, round, lang, gateKind)} clickTestId="vote-tally-btn" clickLabel={h.whoVoted} onClick={() => setTallyOpen(true)}>
          {h.whoVoted} ›
        </HudBoard>
      )}

      {tallyOpen && voting && (
        <Sheet title={h.whoVoted} closeLabel={h.close} onClose={() => setTallyOpen(false)} data-testid="live-vote-details">
          <ul data-testid="live-vote-breakdown" className="space-y-2">
            {[...entries]
              .sort((a, b) => (votesMap[b.playerId] || 0) - (votesMap[a.playerId] || 0))
              .map((e) => (
                <li key={e.playerId} data-testid={`live-vote-row-${e.playerId}`} className="flex items-start gap-2 border-b-2 border-edge pb-2 last:border-b-0">
                  <span className="font-title text-name tabular-nums text-accent">{votesMap[e.playerId] || e.votes}</span>
                  <span className="min-w-0">
                    <b className="block">#{e.seatNumber} {e.playerId === me.id ? h.you : e.name}</b>
                    <span className="text-fg-muted">{e.voters.map((v) => `#${v.seatNumber} ${voterName(v.id, v.name)}`).join(', ')}</span>
                  </span>
                </li>
              ))}
            {tally.abstainCount > 0 && (
              <li data-testid="live-vote-row-campfire-abstain" className="flex items-start gap-2">
                <span className="font-title text-name tabular-nums text-accent">{tally.abstainCount}</span>
                <span className="min-w-0">
                  <b className="block">{h.blankOn}</b>
                  <span className="text-fg-muted">{abstainers.map((p) => voterName(p.id, p.name)).join(', ')}</span>
                </span>
              </li>
            )}
          </ul>
        </Sheet>
      )}
    </>
  );
}
