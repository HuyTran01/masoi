import type { RefObject } from 'react';
import { AGROU_EMOTES, CAMPFIRE_ABSTAIN_ID, type AgrouEmoteEvent } from '../../../game/agrouMechanics';
import { ROLES } from '../../../game/roles';
import type { NightDeathCinematicState, PropType } from '../../../types/game';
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
  deathCinematic: NightDeathCinematicState | null;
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
  deathCinematic,
  labelContainerRef,
  labelElsRef,
  campfireLabelRef,
}: NameplatesProps) {
  const me = players.find((p) => p.id === userPlayerId);
  const nowRender = Date.now();
  const t = UI_TEXT[lang];
  const abstainVotesCount = votesMap[CAMPFIRE_ABSTAIN_ID] || 0;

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

        // Crowded rooms (>12): idle labels collapse to a short pill so they don't hide characters behind.
        const isCompactPlate = players.length > 12 && !isMe && !isSelected && !isSpeaking && !isMayor && !showRole;
        const plateName = isCompactPlate && p.name.length > 7 ? `${p.name.slice(0, 6)}…` : p.name;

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

        return (
          <div
            key={p.id}
            data-testid="player-nameplate"
            data-player-id={p.id}
            ref={(el) => {
              labelElsRef.current[idx] = el;
            }}
            style={{ display: 'none', left: 0, top: 0 }}
            className="absolute flex flex-col items-center gap-0.5 transition-opacity duration-150"
          >
            {/* Agrou Campfire Comic Emote Bubble */}
            {emoteMeta && !propStyle && (
              <div
                data-testid="character-emote-bubble"
                className="px-2 py-0.5 rounded-xl bg-[#f5ead4] border border-[#8d6134] text-[#2c1a0e] shadow-lg text-[10px] font-extrabold whitespace-nowrap"
              >
                {emoteMeta.bubble[lang]}
              </div>
            )}

            {/* Thrown Prop Impact + Character Emotional Reaction Badge */}
            {propStyle && propReaction && (
              <div
                data-testid="character-prop-reaction"
                data-emotion={propReaction.emotion}
                className={`px-2 py-0.5 rounded-xl border shadow-xl flex items-center justify-center text-center animate-bounce ${
                  propReaction.emotion === 'happy_dance'
                    ? 'bg-[#4f1930] border-[#f472b6] text-[#fce7f3]'
                    : 'bg-[#4f1814] border-[#f87171] text-[#fee2e2]'
                }`}
              >
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-amber-200 whitespace-nowrap">
                  {propStyle.icon} {propReaction.badgeText[lang]}
                </span>
              </div>
            )}

            {/* Ghost Soul Indicator if dead (hidden while death cinematic is playing) */}
            {!p.isAlive && !deathCinematic && (
              <div className="px-2 py-0.5 rounded-lg bg-[#102d3f]/92 border border-[#72e6ff]/70 text-[#d8f8ff] font-bold text-[8px] sm:text-[9px] shadow-md leading-none">
                {t.ghostFloatingBadge}
              </div>
            )}

            {/* Warm Storybook Wood Nameplate */}
            <div
              className={`px-2.5 py-0.5 rounded-xl border text-center shadow-lg ${
                !p.isAlive
                  ? 'bg-[#191614]/90 border-[#72e6ff]/50 text-[#c6f5ff]/90'
                  : isSelected
                  ? phase === 'day_voting'
                    ? 'bg-[#362312]/95 border-[#ffd15c] text-[#fef3c7] scale-105'
                    : 'bg-[#5c1d16]/95 border-[#f97316] text-[#fff7ed] scale-105'
                  : isMayor
                  ? 'bg-[#332111]/95 border-[#ffd15c] text-[#fef3c7]'
                  : isMe
                  ? 'bg-[#33220f]/95 border-[#f5b82e] text-[#fff1d4]'
                  : 'bg-[#221710]/92 border-[#b5874c]/65 text-[#f7ecd9]'
              }`}
            >
              <div className="flex items-center gap-0.5 sm:gap-1 text-[9px] sm:text-[11px] font-bold whitespace-nowrap leading-tight">
                {isMayor && <span title="Mayor">👑</span>}
                <span className="text-[#f5b82e] font-mono">#{idx + 1}</span>
                <span className="max-w-[120px] sm:max-w-none truncate">{plateName}</span>
                {isMe && <span className="text-[#f5c879] hidden sm:inline">{t.youSuffix}</span>}
                {isSpeaking && <span className="text-[#4ade80]">🔊</span>}
              </div>
              {showRole && (
                <div className="text-[8px] sm:text-[9px] font-mono text-[#fcd34d] font-semibold leading-tight flex items-center justify-center gap-1">
                  <span>{ROLES[p.roleId].name[lang]}</span>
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
