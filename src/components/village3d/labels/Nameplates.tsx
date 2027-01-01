import type { RefObject } from 'react';
import { Trophy } from 'lucide-react';
import { AGROU_EMOTES, type AgrouEmoteEvent } from '../../../game/agrouMechanics';
import { plainName } from '../../../game/botAi';
import { ROLES } from '../../../game/roles';
import type { PropType } from '../../../types/game';
import { UI_TEXT } from '../../../utils/i18n';
import { PROP_REACTION_META } from '../../../utils/sound';
import { useTyping } from '../../../utils/botTyping';
import { TypingDots } from '../../bots/ThoughtMark';
import { MAX_SEATS } from '../scene/types';
import type { WerewolfVillage3DProps } from '../scene/types';

const PROP_ICON: Record<PropType, string> = { tomato: '🍅', egg: '🥚', rose: '💐', water: '🪣' };

type NameplatesProps = Pick<
  WerewolfVillage3DProps,
  'players' | 'userPlayerId' | 'phase' | 'lang' | 'selectedTargetId' | 'secondaryTargetId' | 'activeSpeakers' | 'packSpeakers' | 'revealAllRoles' | 'thrownProps'
> & {
  mayorId: string | null;
  emoteEvents: AgrouEmoteEvent[];
  labelContainerRef: RefObject<HTMLDivElement | null>;
  labelElsRef: RefObject<(HTMLDivElement | null)[]>;
  /** False while eyes are shut at night: a mark over a head would tell the neighbour. */
  awake: boolean;
};

/** Floating HTML nameplates and emote / prop bubbles. */
export function Nameplates({
  players,
  userPlayerId,
  phase,
  lang,
  selectedTargetId,
  secondaryTargetId,
  activeSpeakers,
  packSpeakers,
  revealAllRoles,
  mayorId,
  thrownProps,
  emoteEvents,
  labelContainerRef,
  labelElsRef,
  awake,
}: NameplatesProps) {
  const me = players.find((p) => p.id === userPlayerId);
  const nowRender = Date.now();
  const t = UI_TEXT[lang];
  let bubbles = 0;
  // Bots typing, or just done: only channels this viewer reads. The result screen has its own bubbles.
  const talks = useTyping().filter(
    (x) =>
      phase !== 'game_over' &&
      (phase !== 'night' || awake) &&
      (x.channel === 'main' || (x.channel === 'wolf' ? Boolean(me?.isAlive && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup')) : me?.isAlive === false))
  );
  // two sentences at once at most: more than that covers the table
  const sentences = new Set(talks.filter((x) => x.said).slice(-2));

  return (
    <div
      ref={labelContainerRef}
      className="fixed inset-0 pointer-events-none overflow-hidden z-10"
    >
      {Array.from({ length: MAX_SEATS }).map((_, idx) => {
        const p = players[idx];
        if (!p) {
          return (
            <div
              key={idx}
              ref={(el) => {
                labelElsRef.current[idx] = el;
              }}
              style={{ display: 'none' }}
            />
          );
        }

        const isMe = p.id === userPlayerId;
        const isMayor = Boolean(mayorId && p.id === mayorId && p.isAlive);
        const isSelected = selectedTargetId === p.id || secondaryTargetId === p.id;
        const isSpeaking = activeSpeakers.includes(p.name) && p.isAlive;
        const isWolf = p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
        const showRole =
          revealAllRoles ||
          phase === 'game_over' ||
          isMe ||
          (me && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') && isWolf);

        const recentProp = [...thrownProps]
          .reverse()
          .find((ev) => ev.toId === p.id && nowRender - ev.timestamp < 5200);
        const propIcon = recentProp ? PROP_ICON[recentProp.propType] : null;
        const propReaction = recentProp ? PROP_REACTION_META[recentProp.propType] : null;

        const recentEmote = [...emoteEvents]
          .reverse()
          .find((ev) => ev.playerId === p.id && nowRender - ev.timestamp < 4200);
        const emoteMeta = recentEmote
          ? AGROU_EMOTES.find((e) => e.id === recentEmote.emote)
          : null;

        const talk = talks.find((x) => x.playerId === p.id);
        const said = talk && sentences.has(talk) ? talk.said : undefined;
        const typing = Boolean(talk && !talk.said);

        // One per seat. A line or its dots places itself clear of everything, so only the emote and prop marks are
        // counted: four at once.
        const bubble = (!propIcon && (typing || said)) || ((propIcon || emoteMeta) && bubbles++ < 4);
        const speech = !propIcon && (typing || Boolean(said));
        const ink = !p.isAlive ? 'text-[#8FBFAE]' : 'text-[#F2E6C9]';
        const tone = !p.isAlive
          ? 'bg-[#16211f]/85 border-[#8FBFAE]/50'
          : isSelected
          ? 'bg-[#5c1d16]/95 border-[#C8321F]'
          : isSpeaking && packSpeakers?.includes(p.name)
          ? 'bg-[#33220f]/95 border-[#C8321F]'
          : isMayor || isMe || isSpeaking
          ? 'bg-[#33220f]/95 border-[#E0A526]'
          : 'bg-[#1E1A17]/85 border-[#F2E6C9]/40';

        return (
          <div
            key={p.id}
            data-testid="player-nameplate"
            data-player-id={p.id}
            data-alive={p.isAlive}
            data-speaking={isSpeaking}
            data-mayor={isMayor}
            data-role={Boolean(showRole)}
            data-mode="name"
            ref={(el) => {
              labelElsRef.current[idx] = el;
            }}
            style={{ display: 'none', left: 0, top: 0 }}
            className="group absolute flex flex-col items-center transition-transform duration-[90ms] motion-reduce:transition-none motion-reduce:[&_*]:transition-none"
          >
            {/* Only a plate that stands away from its owner has one: light with a dark rim to show on brick and grass alike,
                and a dot at the head's end. */}
            <span data-leader aria-hidden className="absolute left-1/2 top-full -mt-px hidden h-0.5 origin-left bg-[#F2E6C9] shadow-[0_0_0_1px_#1E1A17] after:absolute after:-right-1 after:-top-0.5 after:h-1.5 after:w-1.5 after:rounded-full after:bg-[#F2E6C9] after:shadow-[0_0_0_1px_#1E1A17] after:content-['']" />
            {/* Icon only, right above its sender: a sentence covered the neighbour and it was unclear whose it was. */}
            {bubble && (
              // A line or its dots is born unseen: only a placement pass knows where it is clear, and it shows it. A new
              // sentence is a new node, so it never grows in the spot the dots or the last one were given.
              <div key={speech ? (said ?? '…') : 'mark'} data-bubble data-talk={speech || undefined} data-order={talk ? talks.indexOf(talk) : undefined} style={speech ? { visibility: 'hidden' } : undefined} className="absolute bottom-full flex flex-col items-center">
                {speech && (
                  // Speech: shell paper with an ink line, its tail down to its owner's plate.
                  <div
                    data-testid={typing ? 'character-typing-bubble' : 'character-speech-bubble'}
                    className={`relative rounded-[12px] border-2 border-ink bg-ivory text-ink shadow-lg ${typing ? 'px-2 py-1' : 'w-max max-w-[10rem] [@media(min-width:640px)_and_(min-height:500px)]:max-w-[13rem] px-2 py-0.5 text-[12px] font-bold leading-snug motion-safe:animate-toast-in'}`}
                  >
                    {typing ? <TypingDots /> : <span data-said className="line-clamp-3 [overflow-wrap:anywhere]">{said}</span>}
                    <span aria-hidden className="absolute -bottom-[6px] left-[calc(var(--tail,50%)-2px)] w-2.5 h-2.5 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-ink bg-ivory" />
                  </div>
                )}
                {emoteMeta && !propIcon && !typing && !said && (
                  <div
                    data-testid="character-emote-bubble"
                    role="img"
                    aria-label={`${p.name}: ${emoteMeta.bubble[lang]}`}
                    className="grid place-items-center w-8 h-8 rounded-full bg-[#F2E6C9] border border-[#1E1A17] shadow-lg text-xl leading-none"
                  >
                    {emoteMeta.icon}
                  </div>
                )}
                {propIcon && propReaction && (
                  <div
                    data-testid="character-prop-reaction"
                    data-emotion={propReaction.emotion}
                    role="img"
                    aria-label={`${p.name}: ${propReaction.badgeText[lang]}`}
                    className={`grid place-items-center w-8 h-8 rounded-full border-2 shadow-xl text-xl leading-none motion-safe:animate-bounce ${
                      propReaction.emotion === 'happy_dance' ? 'bg-[#4f1930] border-[#f472b6]' : 'bg-[#4f1814] border-[#f87171]'
                    }`}
                  >
                    {propIcon}
                  </div>
                )}
              </div>
            )}

            {/* A short upright phone leaves a strip above the result sheet: the winner's name and role share one line. */}
            <div
              className={`${isMe && phase !== 'game_over' ? 'invisible ' : ''}relative rounded-lg border text-center shadow-lg px-1.5 h-6 min-w-[28px] max-w-[112px] group-data-[mode=pill]:h-[22px] group-data-[mode=focus]:h-7 group-data-[mode=focus]:max-w-[150px] group-data-[mode=role]:h-auto group-data-[mode=role]:min-h-[42px] group-data-[mode=role]:py-0.5 group-data-[mode=role]:max-w-[150px] group-data-[mode=dead]:h-[22px] group-data-[mode=dead]:max-w-[100px] flex flex-col items-center justify-center group-data-[mode=pill]:px-0.5 ${tone} group-data-[winner=true]:!bg-[#33220f] group-data-[winner=true]:!border-[#E0A526] [@media(max-height:699px)_and_(orientation:portrait)]:group-data-[winner=true]:!min-h-0 [@media(max-height:699px)_and_(orientation:portrait)]:group-data-[winner=true]:!max-w-[280px] [@media(max-height:699px)_and_(orientation:portrait)]:group-data-[winner=true]:flex-row [@media(max-height:699px)_and_(orientation:portrait)]:group-data-[winner=true]:gap-1.5`}
            >
              <div className={`flex w-full min-w-0 items-center justify-center gap-1 group-data-[mode=pill]:gap-px text-xs group-data-[mode=focus]:text-[13px] group-data-[mode=role]:text-[13px] font-bold whitespace-nowrap leading-tight ${ink} group-data-[winner=true]:!text-[#F2E6C9] [@media(max-height:699px)_and_(orientation:portrait)]:group-data-[winner=true]:!w-auto`}>
                <Trophy className="hidden group-data-[winner=true]:block w-3 h-3 shrink-0 text-[#E0A526]" aria-hidden />
                {isMayor && <span title={t.mayorTooltip} className="group-data-[mode=pill]:hidden">👑</span>}
                <span className="text-[#E0A526] font-mono">{idx + 1}</span>
                {/* Who is talking, inside the plate right after the number so it cannot read as the neighbour's; it is all
                    that shows when the line has nowhere clear to go. Not tied to that: a plate whose width followed the
                    placement would chase it. A plate already lit as speaking has its own after the name. */}
                {talk && <span aria-hidden data-talk-mark className="group-data-[mode=pill]:text-[10px] [[data-speaking=true]:not([data-mode=pill])_&]:hidden">🔊</span>}
                <span data-name className={`min-w-0 truncate group-data-[mode=pill]:hidden ${!p.isAlive ? 'line-through group-data-[winner=true]:no-underline' : ''}`} title={p.name}>
                  {plainName(p.name)}
                </span>
                {isMe && <span className="hidden sm:inline group-data-[mode=pill]:!hidden text-[#f5c879]">{t.youSuffix}</span>}
                {/* a talker whose name had to give way still shows it: once, the talk mark above does it when there is one */}
                {isSpeaking && <span aria-hidden className={talk ? 'group-data-[mode=pill]:hidden' : 'group-data-[mode=pill]:text-[10px]'}>🔊</span>}
              </div>
              {showRole && (
                <div className="group-data-[mode=name]:hidden group-data-[mode=pill]:hidden text-[11px] font-mono text-[#fcd34d] font-semibold leading-tight whitespace-nowrap flex items-center gap-1">
                  <span className="truncate">{ROLES[p.roleId].name[lang]}</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
