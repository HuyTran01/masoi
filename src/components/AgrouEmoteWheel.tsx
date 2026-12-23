import React from 'react';
import { Apple, CircleAlert, Droplets, Egg, Flower2, Hand, Laugh, Music, PartyPopper, Pointer } from 'lucide-react';
import { Language, PropType } from '../types/game';
import { AGROU_EMOTES, AgrouEmoteId } from '../game/agrouMechanics';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import { Button } from './ui/Button';

interface AgrouEmoteWheelProps {
  lang: Language;
  isDayPhase: boolean;
  isAlive?: boolean;
  activePropTool: PropType | null;
  onTriggerEmote: (emote: AgrouEmoteId) => void;
  onSelectPropTool: (prop: PropType | null) => void;
  onClose?: () => void;
}

const EMOTE_ICON: Record<AgrouEmoteId, typeof Hand> = {
  wave: Hand,
  accuse: Pointer,
  clap: PartyPopper,
  laugh: Laugh,
  panic: CircleAlert,
  dance: Music,
};
const PROP_ICON: Record<PropType, typeof Hand> = { tomato: Apple, egg: Egg, rose: Flower2, water: Droplets };
const TILE = 'flex-col !gap-0.5 !px-0.5 !py-1 !min-h-14 !min-w-0 sm:max-lg:w-16 sm:max-lg:shrink-0 text-center';

export const AgrouEmoteWheel: React.FC<AgrouEmoteWheelProps> = ({
  lang,
  isDayPhase,
  isAlive = true,
  activePropTool,
  onTriggerEmote,
  onSelectPropTool,
  onClose,
}) => {
  const t = UI_TEXT[lang];

  return (
    <div data-testid="agrou-emote-props-popover" role="group" aria-label={t.emotesAndProps} className="ui-panel w-full p-1">
      {!isAlive ? (
        <p data-testid="emote-props-ghost-disabled" className="text-caption font-bold text-fg-muted">
          {{ vi: 'Hồn ma không dùng được biểu cảm hay đạo cụ.', en: 'Ghosts cannot use emotes or props.' }[lang]}
        </p>
      ) : (
        // Two rows on a phone, one scrolling row on wider screens: the village stays in sight while choosing.
        <div className="flex flex-col gap-1 sm:max-lg:flex-row sm:max-lg:overflow-x-auto">
          <div role="group" aria-label={t.emotes3dLabel} className="grid grid-cols-6 gap-1 sm:max-lg:flex">
            {AGROU_EMOTES.map((em) => {
              const Icon = EMOTE_ICON[em.id];
              return (
                <Button
                  key={em.id}
                  data-testid={`emote-btn-${em.id}`}
                  onClick={() => {
                    sound.playCardFlip();
                    onTriggerEmote(em.id);
                    onClose?.();
                  }}
                  className={TILE}
                >
                  <Icon className="w-5 h-5" aria-hidden />
                  <span className="text-[12px] leading-tight">{em.label[lang]}</span>
                </Button>
              );
            })}
          </div>

          {isDayPhase && (
            <div role="group" aria-label={t.funPropsLabel} className="grid grid-cols-4 gap-1 sm:max-lg:flex sm:max-lg:border-l-2 sm:max-lg:border-edge sm:max-lg:pl-1">
              {(Object.keys(PROP_ICON) as PropType[]).map((pType) => {
                const Icon = PROP_ICON[pType];
                const isActive = activePropTool === pType;
                const name = t.propButtons[pType].replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '');
                return (
                  <Button
                    key={pType}
                    data-testid={`prop-btn-${pType}`}
                    aria-label={name}
                    aria-pressed={isActive}
                    onClick={() => {
                      sound.playCardFlip();
                      onSelectPropTool(isActive ? null : pType);
                      onClose?.();
                    }}
                    className={TILE}
                  >
                    <Icon className="w-5 h-5" aria-hidden />
                    <span className="text-[12px] leading-tight">{name}</span>
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
