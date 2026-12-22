import type { RefObject } from 'react';
import { AGROU_EMOTES, CAMPFIRE_ABSTAIN_ID, type AgrouEmoteEvent } from '../../../game/agrouMechanics';
import { ROLES } from '../../../game/roles';
import type { PropType } from '../../../types/game';
import { UI_TEXT } from '../../../utils/i18n';
import { PROP_REACTION_META } from '../../../utils/sound';
import { MAX_SEATS } from '../scene/types';
import type { WerewolfVillage3DProps } from '../scene/types';

const PROP_STYLE_MAP: Record<PropType, { icon: string; bg: string }> = {
  tomato: {
    icon: '🍅',
    bg: 'bg-red-600 border-red-300 text-white',
  },
  egg: {
    icon: '🥚',
    bg: 'bg-lime-500 border-yellow-200 text-slate-950',
  },
  rose: {
    icon: '💐',
    bg: 'bg-pink-600 border-pink-300 text-white',
  },
  water: {
    icon: '🪣',
    bg: 'bg-sky-500 border-sky-200 text-slate-950',
  },
};

type NameplatesProps = Pick<
  WerewolfVillage3DProps,
  'players' | 'userPlayerId' | 'phase' | 'lang' | 'selectedTargetId' | 'secondaryTargetId' | 'activeSpeakers' | 'revealAllRoles' | 'votesMap' | 'thrownProps'
> & {
  mayorId: string | null;
  emoteEvents: AgrouEmoteEvent[];
  labelContainerRef: RefObject<HTMLDivElement | null>;
  labelElsRef: RefObject<(HTMLDivElement | null)[]>;
  campfireLabelRef: RefObject<HTMLDivElement | null>;
};

/** Floating HTML nameplates, emote / prop bubbles and the campfire abstain tag. */
export function Nameplates({
  players,
  userPlayerId,
  phase,
  lang,
  selectedTargetId,
  secondaryTargetId,
  activeSpeakers,
  revealAllRoles,
  mayorId,
  votesMap,
  thrownProps,
  emoteEvents,
  labelContainerRef,
  labelElsRef,
  campfireLabelRef,
}: NameplatesProps) {
  const me = players.find((p) => p.id === userPlayerId);
  const nowRender = Date.now();
  const t = UI_TEXT[lang];
  const abstainVotesCount = votesMap[CAMPFIRE_ABSTAIN_ID] || 0;
  let bubbles = 0;

  return (
    <div
      ref={labelContainerRef}
      className="fixed inset-0 pointer-events-none overflow-hidden z-10"
    >
      {/* Central Campfire Abstention Vote Indicator (Visible during Day Voting) */}
      <div
        ref={campfireLabelRef}
        style={{ display: 'none', left: 0, top: 0 }}
        className="absolute flex-col items-center pointer-events-none"
      >
        <div
          className={`px-2.5 py-1 rounded-xl border text-center shadow-lg ${
            selectedTargetId === CAMPFIRE_ABSTAIN_ID
              ? 'bg-[#1c3621]/95 border-[#6ee7b7] text-[#ecfdf5]'
              : 'bg-[#2a1c12]/92 border-[#e89c3e] text-[#fde7c3]'
          }`}
        >
          <div className="text-[10px] font-black whitespace-nowrap flex items-center gap-1">
            <span>🔥</span>
            <span>
              {t.campfireAbstainBanner}
            </span>
            {abstainVotesCount > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-[#e86f24] text-[#fff8ed] font-mono text-[9px]">
                {abstainVotesCount}
              </span>
            )}
          </div>
        </div>
      </div>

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
        const propStyle = recentProp ? PROP_STYLE_MAP[recentProp.propType] : null;
        const propReaction = recentProp ? PROP_REACTION_META[recentProp.propType] : null;

        const recentEmote = [...emoteEvents]
          .reverse()
          .find((ev) => ev.playerId === p.id && nowRender - ev.timestamp < 4200);
        const emoteMeta = recentEmote
          ? AGROU_EMOTES.find((e) => e.id === recentEmote.emote)
          : null;

        // At most four bubbles at once, one per seat.
        const bubble = (propStyle || emoteMeta) && bubbles++ < 4;
        const ink = !p.isAlive ? 'text-[#8FBFAE]' : 'text-[#F2E6C9]';
        const tone = !p.isAlive
          ? 'bg-[#16211f]/85 border-[#8FBFAE]/50'
          : isSelected
          ? 'bg-[#5c1d16]/95 border-[#C8321F]'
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
            className="group absolute flex flex-col items-center transition-transform duration-[90ms] motion-reduce:transition-none"
          >
            <span data-leader className="absolute left-1/2 top-full hidden h-px origin-left bg-[#1E1A17]" />
            {bubble && (
              <div data-bubble className="absolute bottom-full mb-0.5 flex flex-col items-center">
                {emoteMeta && !propStyle && (
                  <div
                    data-testid="character-emote-bubble"
                    className="px-2 py-0.5 rounded-xl bg-[#F2E6C9] border border-[#1E1A17] text-[#1E1A17] shadow-lg text-[11px] font-extrabold whitespace-nowrap"
                  >
                    {emoteMeta.bubble[lang]}
                  </div>
                )}
                {propStyle && propReaction && (
                  <div
                    data-testid="character-prop-reaction"
                    data-emotion={propReaction.emotion}
                    className={`px-2 py-0.5 rounded-xl border shadow-xl text-center motion-safe:animate-bounce ${
                      propReaction.emotion === 'happy_dance'
                        ? 'bg-[#4f1930] border-[#f472b6] text-[#fce7f3]'
                        : 'bg-[#4f1814] border-[#f87171] text-[#fee2e2]'
                    }`}
                  >
                    <span className="text-[11px] font-black uppercase tracking-wider whitespace-nowrap">
                      {propStyle.icon} {propReaction.badgeText[lang]}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div
              className={`${isMe ? 'invisible ' : ''}rounded-lg border text-center shadow-lg px-1.5 h-6 min-w-[28px] max-w-[112px] max-[479px]:max-w-[92px] group-data-[mode=pill]:h-[22px] group-data-[mode=focus]:h-7 group-data-[mode=focus]:max-w-[150px] group-data-[mode=role]:h-auto group-data-[mode=role]:min-h-[42px] group-data-[mode=role]:py-0.5 group-data-[mode=role]:max-w-[150px] group-data-[mode=dead]:h-[22px] group-data-[mode=dead]:max-w-[100px] flex flex-col items-center justify-center ${tone}`}
            >
              <div className={`flex w-full min-w-0 items-center justify-center gap-1 text-xs group-data-[mode=focus]:text-[13px] group-data-[mode=role]:text-[13px] font-bold whitespace-nowrap leading-tight ${ink}`}>
                {isMayor && <span title={t.mayorTooltip} className="group-data-[mode=pill]:hidden">👑</span>}
                <span className="text-[#E0A526] font-mono">{idx + 1}</span>
                <span className={`min-w-0 truncate group-data-[mode=pill]:hidden ${!p.isAlive ? 'line-through' : ''}`} title={p.name}>
                  {p.name}
                </span>
                {isMe && <span className="hidden sm:inline group-data-[mode=pill]:!hidden text-[#f5c879]">{t.youSuffix}</span>}
                {isSpeaking && <span aria-hidden className="group-data-[mode=pill]:hidden">🔊</span>}
              </div>
              {showRole && (
                <div className="group-data-[mode=name]:hidden group-data-[mode=pill]:hidden text-[11px] font-mono text-[#fcd34d] font-semibold leading-tight whitespace-nowrap flex items-center gap-1">
                  <span className="truncate">{ROLES[p.roleId].name[lang]}</span>
                  {isMe && p.roleId === 'elder' && p.isAlive && (
                    <span className="text-rose-300">❤️ {p.elderLives ?? 2}/2</span>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
