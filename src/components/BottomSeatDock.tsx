import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { AgrouEmoteWheel } from './AgrouEmoteWheel';
import { VoiceChatBar } from './VoiceChatBar';
import { AgrouEmoteEvent, AgrouEmoteId, AgrouNotebookState, CAMPFIRE_ABSTAIN_ID, isVoiceMicLockedAtNight } from '../game/agrouMechanics';
import { AutoGMNightStep } from '../game/autoGM';
import { ROLES } from '../game/roles';
import { ChatMessage, DrawerTool, GameMode, Language, NightDeathCinematicState, Phase, Player, PropType, RoleDefinition } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { sound } from '../utils/sound';
import { tr } from '../utils/tr';
import { UseOnlineVoiceResult } from '../utils/useOnlineVoice';
import { BookMarked, ChevronDown, ChevronUp, ChevronsLeft, ChevronsRight, Crosshair, Crown, Flame, Ghost, Heart, Loader2, MessageSquare, Mic, MicOff, Shield, Smartphone, SmilePlus } from 'lucide-react';
import { RoleEmblem } from './icons/RoleEmblems';

export interface BottomSeatDockProps {
  renderQuickFriend?: (userId: string) => React.ReactNode;
  activeDrawer: DrawerTool;
  activePropTool: PropType | null;
  activeSpeakers: string[];
  activeToolPopover: "none" | "props" | "voice";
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
  isNotebookOpen: boolean;
  isPlayerAwakeAtNight: boolean;
  lang: Language;
  mayorId: string | null;
  me: Player;
  messages: ChatMessage[];
  myRole: RoleDefinition;
  notebook: AgrouNotebookState;
  onlineVoice: UseOnlineVoiceResult;
  phase: Phase;
  players: Player[];
  roomId: string;
  round: number;
  scrollSeatStrip: (dir: 1 | -1) => void;
  seatStripEdges: { prev: boolean; next: boolean; };
  seatStripRef: RefObject<HTMLDivElement | null>;
  secondWolfTargetId: string | null;
  selectedTargetId: string | null;
  setActivePropTool: Dispatch<SetStateAction<PropType | null>>;
  setActiveToolPopover: Dispatch<SetStateAction<"none" | "props" | "voice">>;
  setIsDockCollapsed: Dispatch<SetStateAction<boolean>>;
  showOnboardingTour: boolean;
  suspectTags: Record<string, "trusted" | "wolf_suspect" | undefined>;
  t: UITranslationSchema;
  toggleDrawerPanel: (drawer: DrawerTool) => void;
  toggleNotebookPanel: () => void;
  toggleToolPopoverPanel: (popover: 'props' | 'voice') => void;
  updateSeatStripHint: () => void;
  votersByTargetLabels: Record<string, string[]>;
  votesMap: Record<string, number>;
}

export function BottomSeatDock({
  activeDrawer,
  activePropTool,
  activeSpeakers,
  activeToolPopover,
  renderQuickFriend,
  cupidLovers,
  currentNightStep,
  doppelgangerTargetId,
  gameMode,
  handleSelect3DPlayer,
  handleToggleMicSafe,
  handleTogglePlayerSuspectTag,
  handleTriggerEmote,
  handleTriggerUserSpeech,
  isDockCollapsed,
  isMicOn,
  isNotebookOpen,
  isPlayerAwakeAtNight,
  lang,
  mayorId,
  me,
  messages,
  myRole,
  notebook,
  onlineVoice,
  phase,
  players,
  roomId,
  round,
  scrollSeatStrip,
  seatStripEdges,
  seatStripRef,
  secondWolfTargetId,
  selectedTargetId,
  setActivePropTool,
  setActiveToolPopover,
  setIsDockCollapsed,
  showOnboardingTour,
  suspectTags,
  t,
  toggleDrawerPanel,
  toggleNotebookPanel,
  toggleToolPopoverPanel,
  updateSeatStripHint,
  votersByTargetLabels,
  votesMap,
}: BottomSeatDockProps) {
  return (
          <div className="mx-auto w-full max-w-[1220px] pointer-events-auto flex flex-col items-center">
            <button
              type="button"
              data-compact-touch
              data-testid="toggle-dock-collapse-btn"
              onClick={() => setIsDockCollapsed(!isDockCollapsed)}
              aria-label={isDockCollapsed ? t.expandDock : t.collapseDock}
              title={isDockCollapsed ? t.expandDock : t.collapseDock}
              className="relative h-6 min-h-[24px] px-10 sm:px-4 rounded-t-lg before:content-[''] before:absolute before:-top-3 before:-inset-x-3 before:bottom-0 bg-[#1e140d]/90 border-t border-x border-[#6a4a2f]/70 text-[#f2be6b] flex items-center justify-center cursor-pointer"
            >
              {isDockCollapsed && !showOnboardingTour ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {(!isDockCollapsed || showOnboardingTour) && (
              <div className="w-full space-y-1.5">
                {/* Agrou 3D Campfire Emote Wheel & Fun Props Popover */}
                {activeToolPopover === 'props' && (
                  <div className="w-full mb-1.5">
                    <AgrouEmoteWheel
                      lang={lang}
                      isDayPhase={phase !== 'night'}
                      isAlive={me.isAlive}
                      activePropTool={activePropTool}
                      onTriggerEmote={(emote) => handleTriggerEmote(emote, me.id)}
                      onSelectPropTool={setActivePropTool}
                      onClose={() => setActiveToolPopover('none')}
                    />
                  </div>
                )}

                {/* Collapsible Voice Popover */}
                {activeToolPopover === 'voice' && (
                  <div className="w-full mb-1.5">
                    <VoiceChatBar
                      players={players}
                      userPlayerId={me.id}
                      phase={phase}
                      isPlayerAwakeAtNight={isPlayerAwakeAtNight}
                      isMicOn={isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)}
                      isMicConnecting={onlineVoice.isMicConnecting}
                      onlineRoomCode={gameMode === 'online' ? roomId : null}
                      voicePeers={onlineVoice.voicePeers}
                      micLevel={onlineVoice.micLevel}
                      audioBlocked={onlineVoice.audioBlocked}
                      onUnlockAudio={onlineVoice.unlockAudio}
                      mutedPeerIds={onlineVoice.mutedPeerIds}
                      onTogglePeerMute={onlineVoice.togglePeerMute}
                      onToggleMic={handleToggleMicSafe}
                      activeSpeakers={activeSpeakers}
                      onTriggerUserSpeech={handleTriggerUserSpeech}
                      lang={lang}
                      compact={true}
                      onClose={() => setActiveToolPopover('none')}
                    />
                  </div>
                )}

                <div
                  data-tour-id="bottom-dock"
                  className="w-full agrou-wood-panel rounded-xl sm:rounded-2xl p-1 sm:p-2 space-y-1"
                >
                {(me.loverId ||
                  (me.roleId === 'cupid' && cupidLovers?.[0] && cupidLovers?.[1])) && (
                  <div className="flex flex-wrap items-center gap-1 text-xs min-w-0 pb-0.5">
                    {/* Cupid Lover Partner Badge (for Lovers OR Cupid's linked pair) */}
                    {me.loverId ? (
                      <span className="px-1.5 py-0.5 rounded-lg bg-pink-950 border border-pink-500/60 text-pink-200 font-bold text-[10px] whitespace-nowrap max-w-[42vw] sm:max-w-none truncate inline-flex items-center gap-1">
                        <Heart className="w-3 h-3 fill-current shrink-0" /> {players.find((p) => p.id === me.loverId)?.name || t.loverLabel}
                      </span>
                    ) : me.roleId === 'cupid' && cupidLovers?.[0] && cupidLovers?.[1] ? (
                      <span
                        data-testid="cupid-linked-pair-badge"
                        className="px-1.5 py-0.5 rounded-lg bg-pink-950 border border-pink-500/60 text-pink-200 font-bold text-[10px] whitespace-nowrap"
                      >
                        <Heart className="w-3 h-3 fill-current inline -mt-0.5 mr-1" />{players.find((p) => p.id === cupidLovers[0])?.name || '?'} &amp;{' '}
                        {players.find((p) => p.id === cupidLovers[1])?.name || '?'}
                      </span>
                    ) : null}
                  </div>
                )}
                {(() => {
                  const isDenseDock = players.length >= 10;
                  const denseCols = Math.min(10, Math.max(5, Math.ceil(players.length / 2)));
                  const DENSE_GRID_CLS: Record<number, string> = {
                    5: 'sm:grid sm:grid-cols-[repeat(5,minmax(76px,1fr))]',
                    6: 'sm:grid sm:grid-cols-[repeat(6,minmax(76px,1fr))]',
                    7: 'sm:grid sm:grid-cols-[repeat(7,minmax(76px,1fr))]',
                    8: 'sm:grid sm:grid-cols-[repeat(8,minmax(76px,1fr))]',
                    9: 'sm:grid sm:grid-cols-[repeat(9,minmax(76px,1fr))]',
                    10: 'sm:grid sm:grid-cols-[repeat(10,minmax(76px,1fr))]',
                  };
                  const selectedSeatIdx = selectedTargetId
                    ? players.findIndex((pl) => pl.id === selectedTargetId)
                    : -1;
                  const selectedSeatPlayer = selectedSeatIdx >= 0 ? players[selectedSeatIdx] : null;
                  // Night target hints use only what this client already knows (own role, own pack, alive flags).
                  const isMyNightPick = phase === 'night' && me.isAlive && isPlayerAwakeAtNight;
                  return (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 sm:gap-1.5">
                {/* Player Seat Strip (Uncrushed Portrait Medallions: 1-row <=10p, balanced 2-row grid >=11p on sm+, crisp 64px horizontal scroll on phones) */}
                <div className="relative order-2 sm:order-1 basis-full sm:basis-0 flex-1 min-w-0 max-sm:px-7">
                <div
                  ref={seatStripRef}
                  onScroll={updateSeatStripHint}
                  className={`w-full min-w-0 flex items-stretch gap-1.5 py-1 px-0.5 overflow-x-auto snap-x snap-proximity overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                    seatStripEdges.prev && seatStripEdges.next
                      ? '[mask-image:linear-gradient(to_right,transparent,#000_9%,#000_91%,transparent)]'
                      : seatStripEdges.next
                      ? '[mask-image:linear-gradient(to_right,#000_88%,transparent)]'
                      : seatStripEdges.prev
                      ? '[mask-image:linear-gradient(to_right,transparent,#000_12%)]'
                      : ''
                  } ${isDenseDock ? DENSE_GRID_CLS[denseCols] : ''}`}
                >
                  {players.map((p, idx) => {
                    const isDayVoting = phase === 'day_voting';
                    const cupidSelectedIds =
                      me.roleId === 'cupid' ? (cupidLovers || []).filter(Boolean) : [];
                    const isCupidSelectingNight1 =
                      phase === 'night' && me.roleId === 'cupid' && round === 1;
                    const isSelected = isDayVoting
                      ? selectedTargetId === p.id
                      : isCupidSelectingNight1
                      ? cupidSelectedIds.includes(p.id)
                      : selectedTargetId === p.id || secondWolfTargetId === p.id;
                    const vCount = votesMap[p.id] || 0;
                    const voterLabels = votersByTargetLabels[p.id] || [];
                    const isMyLover = me.loverId === p.id;
                    const isCupidPairedSeat =
                      me.roleId === 'cupid' &&
                      Boolean(
                        cupidLovers &&
                          cupidLovers[0] &&
                          cupidLovers[1] &&
                          (cupidLovers[0] === p.id || cupidLovers[1] === p.id)
                      );
                    const isLoverIndicator = isMyLover || isCupidPairedSeat;
                    const isMyDoppelModel =
                      me.roleId === 'doppelganger' &&
                      (doppelgangerTargetId === p.id || me.targetPlayerId === p.id);
                    const isMayorSeat = mayorId === p.id && p.isAlive;
                    const isMyWolfPackmate =
                      p.id !== me.id &&
                      (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') &&
                      (p.roleId === 'werewolf' || p.roleId === 'wolf_pup');
                    const isBodyguardRepeatTarget =
                      phase === 'night' &&
                      me.isAlive &&
                      me.roleId === 'bodyguard' &&
                      currentNightStep?.key === 'bodyguard' &&
                      Boolean(p.protectedLastNight);
                    const suspectTag = suspectTags[p.id];
                    const nbTrust = notebook.playerNotes[p.id]?.trust;
                    const effectiveTrust: 'trusted' | 'suspicious' | 'wolf_lock' | undefined =
                      nbTrust && nbTrust !== 'unknown'
                        ? nbTrust
                        : suspectTag === 'trusted'
                        ? 'trusted'
                        : suspectTag === 'wolf_suspect'
                        ? 'wolf_lock'
                        : undefined;
                    const isPropInvalidTarget =
                      Boolean(activePropTool) &&
                      (phase === 'day_discussion' || phase === 'day_voting') &&
                      (!me.isAlive || !p.isAlive || p.id === me.id);
                    const isVoteLockedOut =
                      (isDayVoting && (!me.isAlive || !p.isAlive || p.id === me.id)) ||
                      (phase === 'night' && (!me.isAlive || !p.isAlive)) || // Ghosts only spectate; dead seats are never night targets
                      (phase === 'night' && p.id === me.id && currentNightStep?.key === 'seer') ||
                      isPropInvalidTarget;

                    const isWolfStep = currentNightStep?.key === 'werewolf';
                    const isNightInvalid =
                      isMyNightPick &&
                      (!p.isAlive ||
                        (isWolfStep && isMyWolfPackmate) ||
                        (p.id === me.id && ['werewolf', 'seer', 'hunter'].includes(currentNightStep?.key ?? '')));
                    const isNightInvite = isMyNightPick && !isNightInvalid && !isVoteLockedOut && !isBodyguardRepeatTarget && !isSelected;

                    const seatTooltip = [
                      `#${idx + 1} ${p.name}`,
                      isBodyguardRepeatTarget
                        ? lang === 'vi'
                          ? '🛡️ Đã bảo vệ đêm qua (không thể chọn liên tiếp)'
                          : '🛡️ Protected last night (no consecutive repeat)'
                        : '',
                      isLoverIndicator ? `💘 ${t.loverLabel}` : '',
                      p.id === me.id || !me.isAlive ? ROLES[p.roleId].name[lang] : '',
                      isMyDoppelModel ? t.doppelModelLabel : '',
                      isMyWolfPackmate ? t.wolfAllyLabel : '',
                      vCount > 0 ? `${vCount} ${t.votesUnit}: ${voterLabels.join(', ')}` : '',
                    ]
                      .filter(Boolean)
                      .join(' — ');
                    const displaySeatName =
                      p.id === me.id && /^(Người Chơi|Player|Khách|Guest)\s*#?\d*$/i.test(p.name.trim())
                        ? tr(lang, { vi: 'Bạn', en: 'You' })
                        : p.name.trim();

                    const medallionRingCls = !p.isAlive
                      ? 'bg-[#131518] border-cyan-800/60 opacity-60'
                      : isSelected
                      ? isCupidSelectingNight1
                        ? 'bg-[#3d1228] border-[#f472b6] ring-2 ring-pink-400/70'
                        : isDayVoting
                        ? 'bg-[#421310] border-[#f4c062] ring-2 ring-[#f4c062]/80'
                        : 'bg-[#3b1411] border-[#e6786b] ring-2 ring-rose-400/60'
                      : effectiveTrust === 'wolf_lock'
                      ? 'bg-[#2c1110] border-[#ef4444]'
                      : effectiveTrust === 'suspicious'
                      ? 'bg-[#2a1d0b] border-[#f59e0b]'
                      : effectiveTrust === 'trusted'
                      ? 'bg-[#0e261a] border-[#34d399]'
                      : p.id === me.id
                      ? 'bg-[#281b10] border-[#f5b82e]'
                      : isMyDoppelModel
                      ? 'bg-[#291130] border-fuchsia-400/80'
                      : isLoverIndicator
                      ? 'bg-[#2f1021] border-pink-400/80'
                      : isMyWolfPackmate
                      ? 'bg-[#2e1010] border-rose-500/80'
                      : 'bg-[#16100b] border-[#6a4a2f]';

                    const microStatusNode = isBodyguardRepeatTarget ? (
                      <span
                        data-testid={`guard-repeat-badge-${p.id}`}
                        className="px-1 h-4 rounded-full bg-slate-800 border border-slate-500 text-slate-200 text-[8px] font-extrabold flex items-center justify-center leading-none whitespace-nowrap"
                        title={t.nightLabel}
                      >
                        <Shield className="w-2.5 h-2.5" />
                      </span>
                    ) : isLoverIndicator || (isCupidSelectingNight1 && isSelected) ? (
                      <span className="w-4 h-4 rounded-full bg-[#2f1021] border border-pink-400/70 text-[9px] flex items-center justify-center leading-none" title={t.loverLabel}><Heart className="w-2.5 h-2.5 text-pink-300 fill-current" /></span>
                    ) : isMyWolfPackmate ? (
                      <span className="w-4 h-4 rounded-full bg-[#2e1010] border border-rose-500/70 text-[9px] flex items-center justify-center leading-none" title={t.wolfAllyLabel}><RoleEmblem roleId="werewolf" className="w-2.5 h-2.5 text-rose-300" /></span>
                    ) : isMyDoppelModel ? (
                      <span className="w-4 h-4 rounded-full bg-[#291130] border border-fuchsia-400/70 text-[9px] flex items-center justify-center leading-none" title={t.doppelModelLabel}><RoleEmblem roleId="doppelganger" className="w-2.5 h-2.5 text-fuchsia-300" /></span>
                    ) : effectiveTrust === 'wolf_lock' ? (
                      <span className="w-4 h-4 rounded-full bg-rose-700 border border-rose-300/70 text-[8px] flex items-center justify-center leading-none" title={t.suspectLabel}><RoleEmblem roleId="werewolf" className="w-2.5 h-2.5 text-white" /></span>
                    ) : effectiveTrust === 'suspicious' ? (
                      <span className="w-4 h-4 rounded-full bg-amber-600 border border-amber-200/70 text-white text-[9px] font-black flex items-center justify-center leading-none" title={t.suspectLabel}>?</span>
                    ) : effectiveTrust === 'trusted' ? (
                      <span className="w-4 h-4 rounded-full bg-emerald-700 border border-emerald-300/70 text-white text-[9px] font-black flex items-center justify-center leading-none" title={t.trustedLabel}>✓</span>
                    ) : null;

                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`dock-player-${p.id}`}
                        aria-pressed={isSelected}
                        aria-disabled={isVoteLockedOut || isBodyguardRepeatTarget}
                        disabled={isVoteLockedOut}
                        title={seatTooltip}
                        onClick={() => handleSelect3DPlayer(p.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          handleTogglePlayerSuspectTag(p.id);
                        }}
                        className={`${
                          isDenseDock
                            ? 'max-sm:shrink-0 max-sm:w-[68px] snap-start sm:w-full sm:min-w-[72px]'
                            : 'shrink-0 snap-start w-[68px] sm:w-[78px] lg:flex-1 lg:min-w-[74px] lg:max-w-[104px]'
                        } relative px-1 py-1 rounded-xl border transition-all flex flex-col items-center justify-center gap-1 ${
                          isVoteLockedOut || isBodyguardRepeatTarget
                            ? 'opacity-45 cursor-not-allowed'
                            : isNightInvalid
                            ? 'opacity-50 cursor-pointer'
                            : 'cursor-pointer'
                        } ${isNightInvite ? 'ring-1 ring-[#f2b84b]/70 !border-[#f2b84b]/80 shadow-[0_0_10px_rgba(242,184,75,0.35)]' : ''} ${
                          !p.isAlive
                            ? 'bg-[#171310]/70 border-cyan-900/45 text-cyan-300/75'
                            : isBodyguardRepeatTarget
                            ? 'bg-[#1e1a18] border-slate-600/70 text-slate-400'
                            : isSelected
                            ? isCupidSelectingNight1
                              ? 'bg-[#7d1f4b]/85 border-[#f472b6] text-pink-50 shadow-lg'
                              : isDayVoting
                              ? 'bg-[#7a1e18]/90 border-[#f4c062] text-white shadow-lg'
                              : 'bg-[#631e19]/90 border-[#e6786b] text-rose-100 shadow-md'
                            : p.id === me.id
                            ? 'bg-[#332215]/95 border-[#e8a346]/80 text-[#fff1d4]'
                            : 'bg-[#21170f]/90 border-[#4f3825] text-[#f0e3cb] hover:border-[#b88248] hover:bg-[#2a1d13]'
                        }`}
                      >
                        {/* Top Circular Avatar Medallion */}
                        <div className={`relative w-8 h-8 sm:w-9 sm:h-9 rounded-full border flex items-center justify-center shrink-0 ${medallionRingCls}`}>
                          <span className="text-sm sm:text-base leading-none select-none">
                            {p.isAlive ? p.avatar : <Ghost className="w-4 h-4 text-cyan-300" />}
                          </span>
                          {/* Seat Number Pill */}
                          <span className="absolute -top-1 -left-1.5 px-1 min-w-[17px] h-[15px] rounded-full bg-[#1a110a] border border-[#7c5836] text-[9px] font-mono font-extrabold text-[#f5c879] flex items-center justify-center leading-none whitespace-nowrap">
                            {idx + 1}
                          </span>
                          {/* Vote Count Pill */}
                          {vCount > 0 && (
                            <span className="absolute -top-1 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#dc2626] ring-1 ring-[#1a110a] text-white text-[9px] font-mono font-black flex items-center justify-center leading-none">
                              {vCount}
                            </span>
                          )}
                          {/* Mayor Crown Badge (never hidden) */}
                          {isMayorSeat && (
                            <span
                              className={`absolute ${
                                vCount > 0 ? '-bottom-1 -right-1.5' : '-top-1 -right-1.5'
                              } w-4 h-4 rounded-full bg-[#331e09] border border-[#f5b82e] text-[#fbbf24] flex items-center justify-center`}
                              title={t.mayorBadge}
                            >
                              <Crown className="w-2.5 h-2.5" />
                            </span>
                          )}
                          {/* Quick add-friend (Online, real players only; hidden when it would collide with the mayor+votes badge) */}
                          {renderQuickFriend && gameMode === 'online' && !p.isBot && p.id !== me.id && !(isMayorSeat && vCount > 0) && (
                            <span className="absolute -bottom-1 -right-1.5 z-10">{renderQuickFriend(p.id)}</span>
                          )}
                          {/* Micro Status Badge */}
                          {microStatusNode && (
                            <span className="absolute -bottom-1 -left-1.5 z-10">
                              {microStatusNode}
                            </span>
                          )}
                        </div>

                        {/* Full-Width Single-Line Nameplate */}
                        <span className="w-full text-center text-[10.5px] sm:text-[11px] font-semibold leading-tight whitespace-nowrap overflow-hidden text-ellipsis px-0.5">
                          {displaySeatName}
                        </span>
                        {!me.isAlive && (
                          <span className="hidden xl:block w-full text-center text-[8.5px] font-mono text-cyan-200/80 leading-none truncate">
                            {ROLES[p.roleId].name[lang]}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {seatStripEdges.prev && (
                  <button
                    type="button"
                    data-compact-touch
                    data-testid="seat-strip-prev-btn"
                    onClick={() => scrollSeatStrip(-1)}
                    aria-label={lang === 'vi' ? 'Xem người chơi trước' : 'Previous players'}
                    title={lang === 'vi' ? 'Xem người chơi trước' : 'Previous players'}
                    className="absolute left-0 top-1/2 -translate-y-1/2 z-20 w-7 h-9 min-h-[36px] rounded-full bg-[#1a110a]/85 border border-[#6a4a2f]/70 flex items-center justify-center text-[#f5c879] opacity-75 hover:opacity-100 cursor-pointer shadow"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                {seatStripEdges.next && (
                  <button
                    type="button"
                    data-compact-touch
                    data-testid="seat-strip-next-btn"
                    onClick={() => scrollSeatStrip(1)}
                    aria-label={lang === 'vi' ? 'Xem thêm người chơi' : 'More players'}
                    title={lang === 'vi' ? 'Xem thêm người chơi' : 'More players'}
                    className="absolute right-0 top-1/2 -translate-y-1/2 z-20 w-7 h-9 min-h-[36px] rounded-full bg-[#1a110a]/85 border border-[#6a4a2f]/70 flex items-center justify-center text-[#f5c879] opacity-75 hover:opacity-100 cursor-pointer shadow animate-pulse"
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>
                )}
                </div>
                <div className="sm:hidden order-1 min-w-0 flex-1 flex items-center gap-1 px-1 text-[11px] font-bold truncate">
                  {selectedSeatPlayer ? (
                    <span className="truncate text-[#fde7c3]">
                      <Crosshair className="w-3 h-3 inline -mt-0.5 mr-1" />#{selectedSeatIdx + 1} {selectedSeatPlayer.name}
                    </span>
                  ) : phase === 'day_voting' && selectedTargetId === CAMPFIRE_ABSTAIN_ID ? (
                    <span className="truncate text-[#fde7c3]"><Flame className="w-3 h-3 inline -mt-0.5 mr-1" />{t.abstainShort}</span>
                  ) : (
                    <span className="truncate text-[#f5c879]">{myRole.name[lang]}</span>
                  )}
                </div>
                  {/* Tool Drawer & Popover Toggles */}
                  <div className="order-1 sm:order-2 ml-auto flex items-center gap-1 sm:border-l sm:border-[#5e422b]/60 sm:pl-2 shrink-0">
                    {/* Agrou Parchment Deduction Notebook Toggle [N] */}
                    <button
                      type="button"
                      data-testid="toggle-notebook-btn"
                      aria-label={t.notebookBtn} title={t.notebookBtn}
                      onClick={() => {
                        sound.playCardFlip();
                        toggleNotebookPanel();
                      }}
                      className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                        isNotebookOpen
                          ? 'bg-[#e8c682] border-[#f6e2b4] text-[#2c1a0d]'
                          : 'bg-[#362417] border-[#785334] text-[#f2d08f] hover:bg-[#493120]'
                      }`}
                    >
                      <BookMarked className="w-4 h-4" />
                    </button>

                    {phase !== 'night' && me.isAlive && (
                      <button
                        type="button"
                        data-testid="toggle-props-popover-btn"
                        aria-label={t.emotesAndProps} title={t.emotesAndProps}
                        onClick={() => toggleToolPopoverPanel('props')}
                        className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                          activeToolPopover === 'props' || activePropTool
                            ? 'bg-[#b84b10] hover:bg-[#9e3f0c] border-[#ffc389] text-white'
                            : 'bg-[#362417] border-[#69482e] text-[#f3ca82] hover:bg-[#493120]'
                        }`}
                      >
                        <SmilePlus className="w-4 h-4" />
                      </button>
                    )}

                    {(() => {
                      // Single mic control (one source of truth: App isMicOn via handleToggleMicSafe).
                      const locked = isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId);
                      const connecting = !locked && onlineVoice.isMicConnecting;
                      const on = isMicOn && !locked && !connecting;
                      const isWolfNight = me.isAlive && phase === 'night' && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup');
                      const channel = !me.isAlive ? 'ghost' : isWolfNight ? 'wolf' : 'living';
                      const connectingText = lang === 'vi' ? 'Đang kết nối mic...' : 'Connecting mic...';
                      const label = locked
                        ? lang === 'vi' ? 'Ban đêm tắt Mic người sống' : 'Living mic locked at night'
                        : connecting
                        ? connectingText
                        : !me.isAlive
                        ? lang === 'vi' ? 'Kênh Voice Hồn Ma (Riêng)' : 'Private Ghost Voice Channel'
                        : isWolfNight
                        ? lang === 'vi' ? 'Kênh Voice Bầy Sói (Riêng)' : 'Private Wolf Pack voice'
                        : t.toggleMic;
                      return (
                        <div className="relative shrink-0">
                          {connecting && (
                            <div
                              data-testid="mic-connecting-tooltip"
                              role="status"
                              aria-live="polite"
                              className="pointer-events-none absolute right-0 bottom-full mb-2 z-30 px-2.5 py-1 rounded-full bg-[#24170e]/95 border border-amber-400/70 text-amber-200 text-[11px] font-bold shadow-lg flex items-center gap-1.5 whitespace-nowrap max-w-[calc(100vw-2rem)]"
                            >
                              <Loader2 className="w-3 h-3 animate-spin text-amber-300 shrink-0" />
                              <span>{connectingText}</span>
                            </div>
                          )}
                          <button
                            type="button"
                            data-testid="hud-mic-toggle-btn"
                            data-voice-channel={channel}
                            aria-pressed={on}
                            aria-busy={connecting || undefined}
                            disabled={locked || connecting}
                            aria-label={label}
                            title={label}
                            onClick={(e) => {
                              e.currentTarget.blur();
                              if (!locked && !connecting) handleToggleMicSafe();
                            }}
                            className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 shrink-0 ${
                              locked
                                ? 'bg-[#1c130c] border-[#5c4028] text-[#a38b70] cursor-not-allowed'
                                : connecting
                                ? 'bg-amber-600/90 border-amber-300 text-amber-50 cursor-wait'
                                : on
                                ? !me.isAlive
                                  ? 'bg-cyan-500 border-cyan-200 text-slate-950 cursor-pointer'
                                  : 'bg-emerald-700 border-emerald-400 text-white cursor-pointer'
                                : !me.isAlive
                                ? 'bg-[#102636] border-cyan-500/55 text-cyan-200 hover:bg-[#17364c] cursor-pointer'
                                : 'bg-[#302016] border-[#61422a] text-emerald-300 hover:bg-[#422c1e] cursor-pointer'
                            }`}
                          >
                            {locked ? (
                              <MicOff className="w-4 h-4" />
                            ) : connecting ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Mic className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      );
                    })()}

                    <button
                      type="button"
                      aria-label={t.drawerChatTitle} title={t.drawerChatTitle}
                      onClick={() => toggleDrawerPanel('chat')}
                      className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                        activeDrawer === 'chat'
                          ? 'bg-[#b33228] border-[#f4a296] text-white'
                          : 'bg-[#302016] border-[#61422a] text-[#efe0c4] hover:bg-[#422c1e]'
                      }`}
                    >
                      <MessageSquare className="w-4 h-4 text-[#f2955e]" />
                      {messages.length > 0 && (
                        <span className="px-1 rounded-full bg-[#1b120b]/70 text-[9px] font-mono">
                          {messages.length > 99 ? '99+' : messages.length}
                        </span>
                      )}
                    </button>

                    {gameMode === 'gm' && (
                      <>
                        <button
                          type="button"
                          aria-label={t.drawerGMTitle} title={t.drawerGMTitle}
                          onClick={() => toggleDrawerPanel('gm')}
                          className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                            activeDrawer === 'gm'
                              ? 'bg-[#d9842c] border-[#f7cf86] text-[#211308]'
                              : 'bg-[#302016] border-[#61422a] text-[#f2be6b] hover:bg-[#422c1e]'
                          }`}
                        >
                          <Shield className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          aria-label={t.drawerCardsTitle} title={t.drawerCardsTitle}
                          onClick={() => toggleDrawerPanel('cards')}
                          className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                            activeDrawer === 'cards'
                              ? 'bg-purple-700 border-purple-400 text-white'
                              : 'bg-[#302016] border-[#61422a] text-purple-300 hover:bg-[#422c1e]'
                          }`}
                        >
                          <Smartphone className="w-4 h-4" />
                        </button>
                      </>
                    )}

                  </div>
                </div>
                  );
                })()}
              </div>
              </div>
            )}
          </div>
  );
}
