import React from 'react';
import { Apple, CircleAlert, Droplets, Egg, Flower2, Footprints, Hand, Laugh, Music, PartyPopper, Pointer, X } from 'lucide-react';
import { Language, PropType } from '../types/game';
import { AGROU_EMOTES, AgrouEmoteId } from '../game/agrouMechanics';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import { Button, IconButton } from './ui/Button';

interface AgrouEmoteWheelProps {
  lang: Language;
  isDayPhase: boolean;
  isAlive?: boolean;
  activePropTool: PropType | null;
  onTriggerEmote: (emote: AgrouEmoteId) => void;
  onSelectPropTool: (prop: PropType | null) => void;
  onClose?: () => void;
  /** Small screens: get up from the stool (absent when nobody may move now). */
  onWalk?: () => void;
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
const TILE = 'flex-col !gap-0.5 !px-1 !py-1 !min-h-14 text-center';

export const AgrouEmoteWheel: React.FC<AgrouEmoteWheelProps> = ({
  lang,
  isDayPhase,
  isAlive = true,
  activePropTool,
  onTriggerEmote,
  onSelectPropTool,
  onClose,
  onWalk,
}) => {
  const t = UI_TEXT[lang];

  return (
    <div data-testid="agrou-emote-props-popover" className="ui-panel w-full p-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.875rem] font-bold text-accent">{t.emotesAndProps}</span>
        {onClose && (
          <IconButton data-testid="close-emote-props-popover-btn" label={t.closeEsc} onClick={onClose} className="!min-h-11 !min-w-11 w-11">
            <X className="w-5 h-5" aria-hidden />
          </IconButton>
        )}
      </div>

      {!isAlive ? (
        <p data-testid="emote-props-ghost-disabled" className="text-caption font-bold text-fg-muted">
          {{ vi: 'Hồn ma không dùng được biểu cảm hay đạo cụ.', en: 'Ghosts cannot use emotes or props.' }[lang]}
        </p>
      ) : (
        <>
          {onWalk && (
            <Button data-testid="walk-toggle-btn" onClick={() => { onWalk(); onClose?.(); }} className="w-full lg:hidden">
              <Footprints className="w-5 h-5" aria-hidden />
              {lang === 'vi' ? 'Đi lại' : 'Walk'}
            </Button>
          )}

          <div role="group" aria-label={t.emotes3dLabel} className="grid grid-cols-3 sm:grid-cols-6 gap-1">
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
            <div role="group" aria-label={t.funPropsLabel} className="grid grid-cols-4 gap-1 border-t-2 border-edge pt-2">
              {(Object.keys(PROP_ICON) as PropType[]).map((pType) => {
                const Icon = PROP_ICON[pType];
                const isActive = activePropTool === pType;
                return (
                  <Button
                    key={pType}
                    data-testid={`prop-btn-${pType}`}
                    aria-label={t.propButtons[pType].replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}
                    aria-pressed={isActive}
                    onClick={() => {
                      sound.playCardFlip();
                      onSelectPropTool(isActive ? null : pType);
                      onClose?.();
                    }}
                    className={TILE}
                  >
                    <Icon className="w-5 h-5" aria-hidden />
                    <span className="text-[12px] leading-tight">{t.propButtons[pType].replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}</span>
                  </Button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
