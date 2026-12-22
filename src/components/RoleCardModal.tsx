import React, { useState } from 'react';
import { ChevronDown, Eye, EyeOff, Play, X, Sparkles, Compass, Layers } from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { ROLES } from '../game/roles';
import { sound } from '../utils/sound';
import { RoleEmblem } from './icons/RoleEmblems';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface RoleCardModalProps {
  roleId: RoleId;
  playerName: string;
  isAlive: boolean;
  isMidMatch?: boolean;
  lang: Language;
  onClose: () => void;
  onStartTour?: () => void;
}

const ROLE_CARD_TEXT: Record<
  Language,
  {
    headerBadge: string;
    alive: string;
    dead: string;
    closeAria: string;
    factionWolf: string;
    factionNeutral: string;
    factionVillager: string;
    sealTitle: string;
    sealDesc: string;
    revealBtn: string;
    wakePassive: string;
    wakeNight1Only: string;
    wakeEveryNight: string;
    tipsTitle: string;
    hideBtn: string;
    enterBtn: string;
    closeCardBtn: string;
    tourBtn: string;
  }
> = {
  vi: {
    headerBadge: 'Thẻ bài',
    alive: 'Đang Sống',
    dead: 'Đã Ngã Xuống',
    closeAria: 'Đóng Thẻ Vai Trò',
    factionWolf: 'Ma Sói',
    factionNeutral: 'Thứ 3',
    factionVillager: 'Phe Dân',
    sealTitle: 'Thẻ đang úp',
    sealDesc: 'Bấm để lật',
    revealBtn: 'Lật thẻ',
    wakePassive: 'Nội tại',
    wakeNight1Only: 'Chỉ Đêm 1',
    wakeEveryNight: 'Thức mỗi đêm',
    tipsTitle: 'Mẹo chơi',
    hideBtn: 'Úp thẻ',
    enterBtn: 'Vào trận',
    closeCardBtn: 'Đóng',
    tourBtn: 'Hướng dẫn',
  },
  en: {
    headerBadge: 'Role card',
    alive: 'Alive',
    dead: 'Eliminated',
    closeAria: 'Close Role Card',
    factionWolf: 'Werewolf',
    factionNeutral: 'Third party',
    factionVillager: 'Villager',
    sealTitle: 'Card hidden',
    sealDesc: 'Tap to reveal',
    revealBtn: 'Reveal',
    wakePassive: 'Passive',
    wakeNight1Only: 'Night 1 only',
    wakeEveryNight: 'Wakes every night',
    tipsTitle: 'Tips',
    hideBtn: 'Hide Card',
    enterBtn: 'Play',
    closeCardBtn: 'Close',
    tourBtn: 'Guide',
  },
};

export const RoleCardModal: React.FC<RoleCardModalProps> = ({
  roleId,
  playerName,
  isAlive,
  isMidMatch = false,
  lang,
  onClose,
  onStartTour,
}) => {
  const [isRevealed, setIsRevealed] = useState(true);
  const role = ROLES[roleId];
  const ct = ROLE_CARD_TEXT[lang] || ROLE_CARD_TEXT.en;

  let isFirstVisit = false;
  try {
    isFirstVisit = !localStorage.getItem('werewolf_3d_tour_done');
  } catch {
    isFirstVisit = false;
  }

  const handleToggleReveal = () => {
    sound.playCardReveal();
    setIsRevealed(!isRevealed);
  };

  const aura =
    role.faction === 'werewolf'
      ? { ring: 'border-red-700/70', glow: 'shadow-[0_0_48px_8px_rgba(185,28,28,0.45)]', emblem: 'text-red-400 border-red-600/70 bg-red-950/60', chip: 'text-red-300 border-red-700 bg-red-950/70', wash: 'from-red-950/70' }
      : role.faction === 'neutral'
      ? { ring: 'border-purple-600/70', glow: 'shadow-[0_0_48px_8px_rgba(147,51,234,0.4)]', emblem: 'text-purple-300 border-purple-500/70 bg-purple-950/60', chip: 'text-purple-300 border-purple-700 bg-purple-950/70', wash: 'from-purple-950/70' }
      : { ring: 'border-amber-500/70', glow: 'shadow-[0_0_48px_8px_rgba(245,158,11,0.35)]', emblem: 'text-amber-300 border-amber-500/70 bg-amber-950/50', chip: 'text-amber-300 border-amber-700 bg-amber-950/70', wash: 'from-amber-950/60' };

  const factionLabel =
    role.faction === 'werewolf'
      ? ct.factionWolf
      : role.faction === 'neutral'
      ? ct.factionNeutral
      : ct.factionVillager;

  const dialogRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef);
  // A face-down card must look identical for every role: neighbours can see the screen.
  const frame = isRevealed ? aura : { ring: 'border-wood-border', glow: '', wash: 'from-wood-900' };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-card-modal-title"
      data-testid="role-card-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex p-4 overflow-y-auto pointer-events-auto bg-[#0a0705]"
    >
      <button
        type="button"
        onClick={onClose}
        className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-wood-800/90 hover:bg-wood-700 border border-wood-border text-parchment-200 hover:text-white transition-colors cursor-pointer z-10"
        aria-label={ct.closeAria}
      >
        <X className="w-5 h-5" />
      </button>

      <div onClick={(e) => e.stopPropagation()} className="m-auto w-full max-w-sm flex flex-col items-center gap-4 text-parchment-100 [@media(max-height:500px)]:max-w-2xl [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-[300px_1fr] [@media(max-height:500px)]:gap-x-6 [@media(max-height:500px)]:gap-y-2 [@media(max-height:500px)]:items-center [@media(max-height:500px)]:py-2">
        <div className="text-center [@media(max-height:500px)]:col-span-2">
          <h3 id="role-card-modal-title" className="text-xl font-extrabold text-parchment-100 tracking-wide mt-0.5">
            {playerName}
          </h3>
          {!isAlive && (
            <span className="inline-block mt-1 text-[11px] font-bold px-2.5 py-0.5 rounded border border-rose-800 bg-rose-950 text-rose-300">
              {ct.dead}
            </span>
          )}
        </div>

        {/* Tarot card: one frame, faction aura */}
        <div
          className={`relative w-full max-w-[300px] min-h-[300px] [@media(max-height:500px)]:min-h-0 [@media(max-height:500px)]:col-start-1 [@media(max-height:500px)]:row-start-2 rounded-[1.75rem] border-2 ${frame.ring} ${frame.glow} bg-gradient-to-b ${frame.wash} to-wood-950 flex flex-col items-center justify-center p-4 text-center`}
        >
          <div className="absolute inset-2 rounded-[1.25rem] border border-white/10 pointer-events-none" />
          {!isRevealed ? (
            <div className="flex flex-col items-center justify-center space-y-4 py-8">
              <div className="w-24 h-24 rounded-full bg-wood-900 border-2 border-gold-400/60 flex items-center justify-center shadow-lg text-gold-400">
                <Layers className="w-10 h-10" />
              </div>
              <div>
                <h4 className="font-bold text-lg text-parchment-100 tracking-widest uppercase">{ct.sealTitle}</h4>
                <p className="text-xs text-parchment-200 mt-1 max-w-[220px]">{ct.sealDesc}</p>
              </div>
              <button
                type="button"
                onClick={handleToggleReveal}
                className="mt-2 px-5 min-h-[44px] rounded-xl bg-ember-600 hover:bg-ember-500 text-white text-xs font-bold shadow-lg flex items-center gap-2 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                {ct.revealBtn}
              </button>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center">
              <div className={`w-24 h-24 [@media(max-height:500px)]:w-14 [@media(max-height:500px)]:h-14 rounded-full border-2 flex items-center justify-center mb-3 [@media(max-height:500px)]:mb-1.5 ${aura.emblem}`}>
                <RoleEmblem roleId={role.id} className="w-14 h-14 [@media(max-height:500px)]:w-9 [@media(max-height:500px)]:h-9" strokeWidth={1.5} />
              </div>
              <h4 className="font-extrabold text-2xl text-parchment-100 tracking-wide">{role.name[lang] || role.name.vi}</h4>
              <div className={`mt-1.5 px-3 py-0.5 rounded text-xs font-bold border ${aura.chip}`}>{factionLabel}</div>
              <span className="mt-1 text-[11px] font-semibold text-parchment-muted">
                {role.wakeOrder === 0
                  ? ct.wakePassive
                  : roleId === 'cupid' || roleId === 'doppelganger'
                  ? ct.wakeNight1Only
                  : ct.wakeEveryNight}
              </span>
              <p className="mt-3 text-xs text-parchment-100 leading-relaxed px-1 text-balance">
                {role.description[lang] || role.description.vi}
              </p>
              <details data-testid="role-card-tips" className="mt-3 w-full bg-black/30 border border-wood-border rounded-xl px-3 py-1.5 text-left group">
                <summary className="flex items-center gap-1.5 min-h-[32px] text-gold-400 font-bold text-xs cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <Sparkles className="w-4 h-4" aria-hidden />
                  <span>{ct.tipsTitle}</span>
                  <ChevronDown className="ml-auto w-5 h-5 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mt-1 text-[11px] text-parchment-200 leading-normal">{role.guideForNewbie[lang] || role.guideForNewbie.vi}</p>
              </details>
            </div>
          )}
        </div>

        {/* Actions live outside the card; on short landscape phones the card and the actions sit side by side so nothing covers the description. */}
        {isRevealed && (
          <div className="w-full max-w-[300px] flex flex-col items-center gap-1 [@media(max-height:500px)]:col-start-2 [@media(max-height:500px)]:row-start-2 [@media(max-height:500px)]:self-center">
            <button
              type="button"
              data-testid="role-card-enter-match-btn"
              onClick={onClose}
              className="w-full min-h-[48px] rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm font-extrabold shadow-lg cursor-pointer"
            >
              <span className="inline-flex items-center justify-center gap-1.5"><Play className="w-4 h-4 fill-current" aria-hidden />{isMidMatch ? ct.closeCardBtn : ct.enterBtn}</span>
            </button>
            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={handleToggleReveal}
                className="min-h-[44px] px-2 text-xs font-semibold text-parchment-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
                {ct.hideBtn}
              </button>
              {isFirstVisit && onStartTour && (
                <button
                  type="button"
                  data-testid="role-card-start-tour-btn"
                  onClick={() => {
                    sound.playCardFlip();
                    onStartTour();
                  }}
                  className="min-h-[44px] px-2 text-xs font-semibold text-parchment-200 hover:text-white underline underline-offset-4 flex items-center gap-1.5 cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" />
                  {ct.tourBtn}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
