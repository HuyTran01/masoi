import React, { useEffect, useState } from 'react';
import { Check, Map, Palette, RotateCw, Sparkles, X } from 'lucide-react';
import { Language } from '../types/game';
import {
  AGROU_BIOMES,
  AGROU_CLOAK_COLORS,
  AGROU_HATS,
  AGROU_TITLES,
  AgrouAvatarConfig,
  AgrouHatId,
  AgrouMapBiome,
} from '../game/agrouMechanics';
import { sound } from '../utils/sound';
import { AvatarPreview3D } from './AvatarPreview3D';
import { BIOME_DESCRIPTIONS, BiomeThumbSvg } from './BiomeThumbSvg';

const LOCKER_TEXT = {
  vi: {
    lockerTitle: 'Tủ Đồ Nhân Vật & Bản Đồ 3D',
    lockerSubtitle: 'Xem trực tiếp nhân vật 3D đứng bên cạnh khi đổi mũ, áo choàng và bản đồ',
    lockerClose: 'Đóng Tủ Đồ',
    lockerDrag: 'Kéo để xoay 360°',
    lockerHats: '1. Mũ & Phụ Kiện Đầu 3D',
    lockerCloak: '2. Màu Áo Choàng',
    lockerMap: '3. Bản Đồ Lửa Trại 3D',
    lockerTitles: '4. Danh Hiệu Lửa Trại',
    lockerSave: 'Lưu & Quay Lại Lửa Trại',
  },
  en: {
    lockerTitle: '3D Character Locker & Maps',
    lockerSubtitle: 'Preview your standing 3D character live as you customize hat, cloak & map',
    lockerClose: 'Close Locker',
    lockerDrag: 'Drag to spin 360°',
    lockerHats: '1. 3D Headgear & Hats',
    lockerCloak: '2. Cloak Color',
    lockerMap: '3. 3D Campfire Map',
    lockerTitles: '4. Campfire Title',
    lockerSave: 'Save & Return to Campfire',
  },
} as const;

interface AgrouAvatarLockerModalProps {
  isOpen: boolean;
  lang: Language;
  config: AgrouAvatarConfig;
  playerName: string;
  onChange: (next: AgrouAvatarConfig) => void;
  onClose: () => void;
}

export const AgrouAvatarLockerModal: React.FC<AgrouAvatarLockerModalProps> = ({
  isOpen,
  lang,
  config,
  playerName,
  onChange,
  onClose,
}) => {
  const L = LOCKER_TEXT[lang];
  const [draftHat, setDraftHat] = useState<AgrouHatId>(config.hat);
  const [draftCloak, setDraftCloak] = useState<number>(config.cloakColor);
  const [draftBiome, setDraftBiome] = useState<AgrouMapBiome>(config.mapBiome);
  const [draftTitle, setDraftTitle] = useState<string>(config.titleId);

  useEffect(() => {
    if (!isOpen) return;
    setDraftHat(config.hat);
    setDraftCloak(config.cloakColor);
    setDraftBiome(config.mapBiome);
    setDraftTitle(config.titleId);
  }, [isOpen, config.hat, config.cloakColor, config.mapBiome, config.titleId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        sound.playCardFlip();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeTitle =
    AGROU_TITLES.find((t) => t.id === draftTitle)?.label[lang] ||
    AGROU_TITLES[0].label[lang];
  const activeHat = AGROU_HATS.find((h) => h.id === draftHat) || AGROU_HATS[0];
  const activeCloak =
    AGROU_CLOAK_COLORS.find((c) => c.hex === draftCloak) || AGROU_CLOAK_COLORS[0];

  const handleDiscardAndClose = () => {
    sound.playCardFlip();
    onClose();
  };

  const handleSaveAndClose = () => {
    sound.playCardFlip();
    onChange({
      hat: draftHat,
      cloakColor: draftCloak,
      mapBiome: draftBiome,
      titleId: draftTitle,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={L.lockerTitle}
      data-testid="agrou-avatar-locker-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDiscardAndClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 pointer-events-auto"
      style={{ backgroundColor: 'rgba(10, 7, 4, 0.72)' }}
    >
      <div className="agrou-wood-panel w-full max-w-4xl max-h-[92dvh] overflow-y-auto md:overflow-hidden rounded-2xl p-3.5 sm:p-5 pb-0 sm:pb-0 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-wood-border pb-2.5 mb-3 gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-parchment-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-gold-400 shrink-0" />
              <span>{L.lockerTitle}</span>
            </h2>
            <p className="text-xs text-parchment-200">
              {L.lockerSubtitle}
            </p>
          </div>
          <button
            type="button"
            data-testid="close-avatar-locker-btn"
            onClick={handleDiscardAndClose}
            aria-label={L.lockerClose}
            className="p-1.5 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2-Column Side-by-Side Layout: Left = Standing 3D Character Preview, Right = Controls */}
        <div className="grid grid-cols-1 md:grid-cols-[290px_1fr] lg:grid-cols-[330px_1fr] gap-3.5 sm:gap-4 items-stretch pb-3 md:min-h-0 md:flex-1">
          {/* LEFT COLUMN: Live Standing 3D Character Turntable */}
          <div className="flex flex-col gap-2 bg-wood-950 border border-wood-border rounded-2xl p-2">
            <div className="relative h-52 sm:h-64 md:h-full md:min-h-[340px] pb-1">
              <AvatarPreview3D
                hat={draftHat}
                cloakColor={draftCloak}
                mapBiome={draftBiome}
                playerName={playerName}
                lang={lang}
              />
              <div className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-[#160f09]/85 border border-[#8e6338]/70 text-xs font-bold text-[#fde7c3] flex items-center gap-1">
                <RotateCw className="w-3 h-3 text-gold-400" />
                <span>{L.lockerDrag}</span>
              </div>
              <div className="pointer-events-none absolute bottom-2 inset-x-2 px-2.5 py-1 rounded-xl bg-[#160f09]/90 border border-[#7c532e]/80 text-center">
                <div className="text-xs font-bold text-[#fff4de] truncate">{playerName}</div>
                <div className="text-xs font-bold text-gold-400 truncate">{activeTitle}</div>
              </div>
            </div>

            {/* Active Outfit Summary Pills */}
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <div className="px-2 py-1 rounded-xl bg-wood-800 border border-wood-border flex items-center gap-1.5 min-w-0">
                <span>{activeHat.icon}</span>
                <span className="font-bold text-parchment-100 truncate">{activeHat.label[lang]}</span>
              </div>
              <div className="px-2 py-1 rounded-xl bg-wood-800 border border-wood-border flex items-center gap-1.5 min-w-0">
                <span
                  className="w-3.5 h-3.5 rounded-full border border-[#f6ebd8]/60 shrink-0"
                  style={{ backgroundColor: activeCloak.cssHex }}
                />
                <span className="font-bold text-parchment-100 truncate">{activeCloak.label[lang]}</span>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Customization Controls */}
          <div className="relative md:min-h-0 md:overflow-y-auto md:pr-2 md:max-h-[calc(92dvh-190px)] space-y-2.5 [scrollbar-width:thin] [scrollbar-color:rgba(232,188,128,0.45)_transparent]">
            {/* 1. 3D Low-Poly Hat Selector */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-gold-400">
                {L.lockerHats}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {AGROU_HATS.map((hat) => {
                  const isSelected = draftHat === hat.id;
                  return (
                    <button
                      key={hat.id}
                      type="button"
                      data-testid={`locker-hat-${hat.id}`}
                      onClick={() => {
                        sound.playCardFlip();
                        setDraftHat(hat.id);
                      }}
                      className={`px-2 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                          : 'bg-wood-800 border-wood-border text-parchment-200 hover:border-wood-border-active'
                      }`}
                    >
                      <span>{hat.icon}</span>
                      <span className="truncate flex-1">{hat.label[lang]}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Medieval Cloak Color Swatches */}
            <div className="space-y-1.5 pt-2.5 border-t border-wood-border">
              <div className="flex items-center gap-1.5 text-xs font-bold text-gold-400">
                <Palette className="w-3.5 h-3.5" />
                <span>{L.lockerCloak}</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {AGROU_CLOAK_COLORS.map((swatch) => {
                  const isSelected = draftCloak === swatch.hex;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      data-testid={`locker-cloak-${swatch.id}`}
                      onClick={() => {
                        sound.playCardFlip();
                        setDraftCloak(swatch.hex);
                      }}
                      className={`relative p-1.5 rounded-xl border flex flex-col items-center gap-1 cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                          : 'bg-wood-800 border-wood-border text-parchment-200 hover:border-wood-border-active'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full border-2 border-[#f6ebd8]/60 shadow-inner"
                        style={{ backgroundColor: swatch.cssHex }}
                      />
                      <span className="text-xs font-medium line-clamp-2 max-w-full">
                        {swatch.label[lang]}
                      </span>
                      {isSelected && <Check className="absolute top-1 right-1 w-3 h-3 text-gold-400" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Map Biome Selector (Live 3D Preview) */}
            <div className="space-y-1.5 pt-2.5 border-t border-wood-border">
              <div className="flex items-center gap-1.5 text-xs font-bold text-gold-400">
                <Map className="w-3.5 h-3.5" />
                <span>{L.lockerMap}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(Object.keys(AGROU_BIOMES) as AgrouMapBiome[]).map((bKey) => {
                  const biome = AGROU_BIOMES[bKey];
                  const isSelected = draftBiome === bKey;
                  return (
                    <button
                      key={bKey}
                      type="button"
                      data-testid={`locker-biome-${bKey}`}
                      onClick={() => {
                        sound.playCardFlip();
                        setDraftBiome(bKey);
                      }}
                      className={`w-full text-left p-2 rounded-xl border transition-all flex sm:flex-col items-center sm:items-stretch justify-between gap-2 cursor-pointer ${
                        isSelected
                          ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                          : 'bg-wood-800 border-wood-border text-parchment-200 hover:border-wood-border-active'
                      }`}
                    >
                      <div className="flex sm:w-full items-center justify-between gap-2 shrink-0">
                        <BiomeThumbSvg
                          biome={bKey}
                          className="w-11 h-7 sm:w-12 sm:h-7 rounded-md border border-white/15 shrink-0"
                        />
                        {isSelected && <Check className="w-3.5 h-3.5 text-gold-400 shrink-0 hidden sm:block" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold leading-snug whitespace-normal break-words">
                          {biome.name[lang]}
                        </div>
                        <div className="text-xs text-parchment-muted leading-snug break-words mt-0.5 line-clamp-2 sm:hidden xl:block">
                          {BIOME_DESCRIPTIONS[bKey][lang]}
                        </div>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-gold-400 shrink-0 sm:hidden" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Campfire Title */}
            <div className="space-y-1.5 pt-2.5 border-t border-wood-border">
              <div className="text-xs font-bold text-gold-400">
                {L.lockerTitles}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {AGROU_TITLES.map((title) => {
                  const isSelected = draftTitle === title.id;
                  return (
                    <button
                      key={title.id}
                      type="button"
                      onClick={() => {
                        sound.playCardFlip();
                        setDraftTitle(title.id);
                      }}
                      className={`px-2 py-1.5 rounded-xl border text-xs font-semibold text-left truncate cursor-pointer flex items-center gap-1 ${
                        isSelected
                          ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                          : 'bg-wood-800 border-wood-border text-parchment-200 hover:border-wood-border-active'
                      }`}
                    >
                      <span className="truncate flex-1">{title.label[lang]}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            </div>
            <div aria-hidden className="pointer-events-none sticky bottom-0 -mt-6 h-8 bg-gradient-to-t from-wood-900 to-transparent hidden md:block" />
          </div>
        </div>

        {/* Sticky Save CTA Bar (Always reachable on mobile 390×844) */}
        <div className="sticky bottom-0 z-10 -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 py-3 bg-wood-900 border-t border-wood-border flex justify-end">
          <button
            type="button"
            data-testid="save-avatar-locker-btn"
            onClick={handleSaveAndClose}
            data-cta
            className="w-full sm:w-auto sm:min-w-[260px] px-6 py-2.5 rounded-xl bg-ember-600 hover:bg-ember-500 text-parchment-100 font-bold text-sm shadow-lg cursor-pointer transition-colors"
          >
            {L.lockerSave}
          </button>
        </div>
      </div>
    </div>
  );
};
