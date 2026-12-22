import React, { useRef, useState } from 'react';
import { Check, RotateCw } from 'lucide-react';
import { Language } from '../types/game';
import { AGROU_CLOAK_COLORS, AGROU_HATS, AGROU_TITLES, AgrouAvatarConfig } from '../game/agrouMechanics';
import { MENU_TEXT } from '../utils/i18nMenu';
import { sound } from '../utils/sound';
import { AvatarPreview3D } from './AvatarPreview3D';
import { RoleEmblem } from './icons/RoleEmblems';
import { PlayerPortrait } from './PlayerPortrait';
import { Tabs } from './menu/Tabs';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';

interface AgrouAvatarLockerModalProps {
  isOpen: boolean;
  lang: Language;
  config: AgrouAvatarConfig;
  playerName: string;
  onChange: (next: AgrouAvatarConfig) => void;
  onClose: () => void;
}

const YARD = [
  'radial-gradient(ellipse 60% 45% at 50% 62%, rgb(255 204 122 / .45), transparent 70%)',
  'repeating-linear-gradient(90deg, transparent 0 38px, rgb(27 21 18 / .18) 38px 40px) bottom / 100% 30% no-repeat',
  'repeating-linear-gradient(0deg, transparent 0 14px, rgb(27 21 18 / .18) 14px 16px) bottom / 100% 30% no-repeat',
  'linear-gradient(#26335c 0, #5a4a72 70%, #a9603f 70%, #6e3a2a 100%)',
].join(', ');

const CELL = 'ui-press relative min-h-[72px] min-w-0 rounded-cut border-2 flex flex-col items-center justify-center gap-1 px-1 py-1 text-xs leading-4 font-bold text-center cursor-pointer';
const cellClass = (on: boolean) => `${CELL} ${on ? 'border-accent ring-2 ring-accent bg-surface-2' : 'border-edge'}`;

/** Wardrobe: hat, cloak, title. The map is picked in solo setup and in the lobby rules. */
export const AgrouAvatarLockerModal: React.FC<AgrouAvatarLockerModalProps> = (props) =>
  props.isOpen ? <Locker {...props} /> : null;

// Mounted only while open, so the draft starts from the saved look every time.
function Locker({ lang, config, playerName, onChange, onClose }: AgrouAvatarLockerModalProps) {
  const m = MENU_TEXT[lang];
  const [tab, setTab] = useState<'hat' | 'cloak' | 'title'>('hat');
  const [hat, setHat] = useState(config.hat);
  const [cloak, setCloak] = useState(config.cloakColor);
  const [titleId, setTitleId] = useState(config.titleId);
  const [confirming, setConfirming] = useState(false);
  // Trying a hat on spins the puppet once. ponytail: a flat CSS turn of the canvas; a real 3D spin lives in AvatarPreview3D.
  const spinRef = useRef<HTMLDivElement>(null);
  const spin = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    spinRef.current?.animate?.([{ transform: 'perspective(700px) rotateY(0deg)' }, { transform: 'perspective(700px) rotateY(360deg)' }], { duration: 480, easing: 'cubic-bezier(.3,0,.1,1)' });
  };
  const dirty = hat !== config.hat || cloak !== config.cloakColor || titleId !== config.titleId;
  const titleText = (AGROU_TITLES.find((ti) => ti.id === titleId) || AGROU_TITLES[0]).label[lang];

  const pick = (apply: () => void) => () => {
    sound.playCardFlip();
    setConfirming(false);
    apply();
  };
  const close = () => {
    sound.playCardFlip();
    if (dirty) setConfirming(!confirming);
    else onClose();
  };
  const tick = <Check className="absolute top-1 right-1 w-4 h-4 text-accent" strokeWidth={3} aria-hidden />;

  return (
    <Sheet
      title={m.wardrobe}
      closeLabel={m.close}
      onClose={close}
      motif={<RoleEmblem roleId="villager" />}
      light
      data-testid="agrou-avatar-locker-modal"
      footer={
        confirming ? (
          <div className="flex items-center gap-2" role="alert">
            <span className="flex-1 text-body font-bold">{m.discardAsk}</span>
            <Button variant="danger" onClick={onClose}>
              {m.discard}
            </Button>
            <Button autoFocus onClick={() => setConfirming(false)}>
              {m.keepEditing}
            </Button>
          </div>
        ) : dirty ? (
          <Button
            variant="primary"
            data-cta
            data-testid="save-avatar-locker-btn"
            onClick={() => {
              sound.playCardFlip();
              onChange({ ...config, hat, cloakColor: cloak, titleId });
              onClose();
            }}
            className="w-full [@media(max-height:500px)]:!min-h-[48px]"
          >
            {m.save}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3 [@media(max-height:500px)]:space-y-0 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-[112px_1fr] [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:items-start">
        <div className="[@media(max-height:500px)]:sticky [@media(max-height:500px)]:top-0">
          {/* The puppet stands large in the village yard: dusk sky, brick courtyard and the temple roof, instead of the preview's dark backdrop */}
          <div className="relative h-[32dvh] min-h-[220px] sm:h-[min(40dvh,360px)] [@media(max-height:500px)]:!h-48 [@media(max-height:500px)]:!min-h-0 rounded-cut border-2 border-edge overflow-hidden">
            <div aria-hidden className="absolute inset-0" style={{ background: YARD }} />
            {/* Same temple silhouette as the village faction seal (art/ink.ts) */}
            <svg aria-hidden viewBox="7 11 40 38" preserveAspectRatio="xMidYMax meet" className="absolute inset-x-0 bottom-[30%] w-full h-[55%] fill-ink/45">
              <path d="M7 27C16 25 22 19 27 11C32 19 38 25 47 27L45 31 9 31ZM13 33h6v12h-6ZM24 33h6v12h-6ZM35 33h6v12h-6ZM9 45h36v4H9Z" />
            </svg>
            <div ref={spinRef} className="absolute inset-0 [&>[data-testid]]:!bg-none [&>[data-testid]]:!bg-transparent">
              <AvatarPreview3D hat={hat} cloakColor={cloak} mapBiome={config.mapBiome} lang={lang} />
            </div>
            <span className="pointer-events-none absolute top-1 left-1 w-8 h-8 grid place-items-center rounded-cut bg-bg/80 text-fg" title={m.drag}>
              <RotateCw className="w-4 h-4" aria-label={m.drag} />
            </span>
          </div>
          <p className="mt-1 text-center text-caption leading-5 truncate">
            <b>{playerName}</b>
            <span className="block text-accent truncate">{titleText}</span>
          </p>
        </div>

        <div className="min-w-0 space-y-2">
          <div className="sticky -top-2 z-10 bg-surface">
            <Tabs
              label={m.wardrobe}
              tabs={[
                ['hat', m.hats],
                ['cloak', m.cloak],
                ['title', m.titles],
              ]}
              active={tab}
              onSelect={setTab}
            />
          </div>
          <div role="tabpanel" className={`grid gap-2 p-0.5 ${tab === 'title' ? 'grid-cols-2 [@media(max-height:500px)]:grid-cols-1' : 'grid-cols-4 [@media(max-height:500px)]:grid-cols-2'}`}>
            {tab === 'hat' &&
              AGROU_HATS.map((h) => (
                <button key={h.id} type="button" data-testid={`locker-hat-${h.id}`} aria-pressed={hat === h.id} onClick={pick(() => { setHat(h.id); spin(); })} className={cellClass(hat === h.id)}>
                  {/* Crop to the hat: every face is the same, the hat is what differs */}
                  <span aria-hidden className="block h-12 w-[76px] max-w-full overflow-hidden">
                    <PlayerPortrait seat={0} avatar={{ hat: h.id, cloakColor: cloak }} size={88} className="max-w-none -ml-[6px] -mt-[2px]" />
                  </span>
                  {h.label[lang]}
                  {hat === h.id && tick}
                </button>
              ))}
            {tab === 'cloak' &&
              AGROU_CLOAK_COLORS.map((c) => (
                <button key={c.id} type="button" data-testid={`locker-cloak-${c.id}`} aria-pressed={cloak === c.hex} onClick={pick(() => setCloak(c.hex))} className={cellClass(cloak === c.hex)}>
                  <span className="w-8 h-8 rounded-full border-2 border-fg-muted" style={{ backgroundColor: c.cssHex }} />
                  {c.label[lang]}
                  {cloak === c.hex && tick}
                </button>
              ))}
            {tab === 'title' &&
              AGROU_TITLES.map((ti) => (
                <button key={ti.id} type="button" aria-pressed={titleId === ti.id} onClick={pick(() => setTitleId(ti.id))} className={`${cellClass(titleId === ti.id)} !min-h-[52px] !text-caption pr-5`}>
                  {ti.label[lang]}
                  {titleId === ti.id && tick}
                </button>
              ))}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
