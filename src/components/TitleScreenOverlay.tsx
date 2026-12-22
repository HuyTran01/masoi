import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  BookOpen,
  ChevronDown,
  Eye,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Drama,
  Gamepad2,
  Globe,
  HelpCircle,
  LogIn,
  Map,
  Menu,
  Minus,
  Palette,
  Plus,
  Shield,
  SlidersHorizontal,
  UserPlus,
  Timer,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Language, RoleId, StorylineId } from '../types/game';
import { getRoleBadge, ROLES } from '../game/roles';
import { canPreferRole } from '../game/rules';
import { CustomTimerConfig, DEFAULT_TIMER_CONFIG } from '../game/autoGM';
import { STORYLINE_LIST } from '../game/smartAI';
import {
  AGROU_BIOMES,
  AGROU_HATS,
  AGROU_TITLES,
  AgrouAvatarConfig,
  AgrouMapBiome,
} from '../game/agrouMechanics';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import RolePoolPicker from './RolePoolPicker';
import { AccountModalTab, UserProfileData } from './SocialLoginModal';
import { BIOME_DESCRIPTIONS, BiomeThumbSvg } from './BiomeThumbSvg';

export type GraphicsQuality = 'auto' | 'low' | 'high';

interface TitleScreenOverlayProps {
  lang: Language;
  isMuted: boolean;
  currentUser: UserProfileData;
  villageSize: number;
  preferredRole: RoleId | 'random';
  rolePool?: RoleId[];
  onChangeRolePool?: (next: RoleId[] | undefined) => void;
  preferredStoryline?: StorylineId;
  timerConfig: CustomTimerConfig;
  isTitleMenuMinimized: boolean;
  avatarConfig: AgrouAvatarConfig;
  onChangeBiome: (biome: AgrouMapBiome) => void;
  onOpenAvatarLocker: () => void;
  onToggleMinimize: () => void;
  onToggleMute: () => void;
  graphicsQuality?: GraphicsQuality;
  onChangeGraphicsQuality?: (q: GraphicsQuality) => void;
  onChangeLanguage: (lang: Language) => void;
  onChangeVillageSize: (size: number) => void;
  onChangePreferredRole: (role: RoleId | 'random') => void;
  onChangePreferredStoryline?: (id: StorylineId) => void;
  onUpdateTimerConfig: (next: CustomTimerConfig) => void;
  onOpenAccountModal: (tab: AccountModalTab) => void;
  onOpenLobbyModal: (mode: 'online' | 'gm') => void;
  onStartAIPractice: () => void;
  onStartOnboardingTour: () => void;
  onOpenRulesEncyclopedia?: () => void;
  onlineFriendCount?: number;
  pendingFriendRequestCount?: number;
  totalOnlineCount?: number;
  onOpenFriendsModal?: () => void;
  onMinimizedChange?: (minimized: boolean) => void;
  resumeBanner?: React.ReactNode;
}

interface NumericDraftInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max'
  > {
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
}

const NumericDraftInput: React.FC<NumericDraftInputProps> = ({
  value,
  min,
  max,
  onCommit,
  onBlur,
  onFocus,
  onKeyDown,
  ...rest
}) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState<boolean>(false);
  const skipNextBlurRef = useRef<boolean>(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft}
      onFocus={(e) => {
        skipNextBlurRef.current = false;
        setFocused(true);
        onFocus?.(e);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        setFocused(false);
        if (skipNextBlurRef.current) {
          skipNextBlurRef.current = false;
        } else {
          commit(e.currentTarget.value);
        }
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          skipNextBlurRef.current = true;
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          skipNextBlurRef.current = true;
          setDraft(String(value));
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
};

export const TitleScreenOverlay: React.FC<TitleScreenOverlayProps> = ({
  lang,
  isMuted,
  currentUser,
  villageSize,
  preferredRole,
  rolePool,
  onChangeRolePool,
  preferredStoryline = 'random_dramatic',
  timerConfig,
  isTitleMenuMinimized,
  avatarConfig,
  onChangeBiome,
  onOpenAvatarLocker,
  onToggleMinimize,
  onToggleMute,
  graphicsQuality = 'auto',
  onChangeGraphicsQuality,
  onChangeLanguage,
  onChangeVillageSize,
  onChangePreferredRole,
  onChangePreferredStoryline,
  onUpdateTimerConfig,
  onOpenAccountModal,
  onOpenLobbyModal,
  onStartAIPractice,
  onStartOnboardingTour,
  onOpenRulesEncyclopedia,
  onlineFriendCount = 0,
  pendingFriendRequestCount = 0,
  totalOnlineCount = 0,
  onOpenFriendsModal,
  onMinimizedChange,
  resumeBanner,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideMenuOpen, setGuideMenuOpen] = useState(false);
  const guideMenuRef = useRef<HTMLDivElement>(null);
  const biomeStripRef = useRef<HTMLDivElement>(null);
  const onMinimizedChangeRef = useRef(onMinimizedChange);
  onMinimizedChangeRef.current = onMinimizedChange;
  const t = UI_TEXT[lang];
  // Phones (portrait AND short landscape) use the compact top bar: icon menu, VI/EN select, so nothing overflows the width.
  const NARROW_QUERY = '(max-width: 639px), (max-height: 500px)';
  // Phones show VI/EN in the language select so the profile name keeps its room.
  const [isNarrow, setIsNarrow] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia?.(NARROW_QUERY).matches
  );
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW_QUERY);
    if (!mq) return;
    const on = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // Bring the selected map into view whenever the strip (re)appears or the selection changes.
  // Arrows dim at the ends of the strip (nothing left to scroll to that way).
  const [biomeEdges, setBiomeEdges] = useState({ start: true, end: false });
  const updateBiomeEdges = () => {
    const s = biomeStripRef.current;
    if (s) setBiomeEdges({ start: s.scrollLeft <= 2, end: s.scrollLeft + s.clientWidth >= s.scrollWidth - 2 });
  };
  useEffect(() => {
    const strip = biomeStripRef.current;
    const el = strip?.querySelector<HTMLElement>('[data-active-biome="true"]');
    if (strip && el) {
      // Position relative to the strip itself (offsetLeft is relative to the positioned wrapper, which includes the arrow gutters).
      const left = el.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
      // Centre the active chip (matches snap-center) so the neighbouring maps show on both sides.
      strip.scrollLeft = Math.max(0, left - (strip.clientWidth - el.offsetWidth) / 2);
    }
    updateBiomeEdges();
  }, [avatarConfig.mapBiome, isTitleMenuMinimized]);

  useEffect(() => {
    onMinimizedChangeRef.current?.(isTitleMenuMinimized);
  }, [isTitleMenuMinimized]);

  useEffect(() => {
    return () => {
      onMinimizedChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (!guideMenuOpen) return;
    const handlePointerDown = (e: Event) => {
      if (guideMenuRef.current && !guideMenuRef.current.contains(e.target as Node)) {
        setGuideMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGuideMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [guideMenuOpen]);

  const isLoggedIn = Boolean(
    currentUser.provider && currentUser.provider !== 'guest' && currentUser.handle
  );

  // A pick that this table size cannot seat falls back to random.
  useEffect(() => {
    if (preferredRole !== 'random' && !canPreferRole(villageSize, preferredRole)) onChangePreferredRole('random');
  }, [villageSize, preferredRole, onChangePreferredRole]);

  const selectedRoleLabel =
    preferredRole === 'random'
      ? t.randomRoleShort
      : ROLES[preferredRole]?.name[lang] || preferredRole;

  const timerPresetLabel =
    timerConfig.nightActionSec <= 15
      ? t.presetFast
      : timerConfig.nightActionSec >= 35
      ? t.presetRelaxed
      : t.presetStandard;

  const currentHatMeta = AGROU_HATS.find((h) => h.id === avatarConfig.hat);
  const currentTitleMeta = AGROU_TITLES.find((ti) => ti.id === avatarConfig.titleId);

  // shortcut: Netlify free-tier badge (~64px, bottom-right) can't be hidden; reserve space on phones. Remove if plan upgraded or host moved.
  const iconBtn =
    'min-h-[44px] min-w-[44px] sm:min-h-9 sm:h-9 sm:min-w-9 flex items-center justify-center rounded-xl agrou-wood-panel hover:border-wood-border-active text-parchment-100 cursor-pointer shrink-0';
  const menuItem =
    'w-full text-left px-3 py-2 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-sm font-semibold text-parchment-100 cursor-pointer flex items-center gap-2';
  const soundToggle = (
    <button
      type="button"
      onClick={onToggleMute}
      aria-label={t.toggleSound}
      aria-pressed={isMuted}
      title={t.toggleSound}
      className={iconBtn}
    >
      {isMuted ? <VolumeX className="w-4 h-4 text-parchment-muted" /> : <Volume2 className="w-4 h-4 text-gold-400" />}
    </button>
  );
  const languageSelect = (
    <span className="relative inline-flex items-center">
      <select
        value={lang}
        title={lang === 'vi' ? 'Tiếng Việt' : 'English'}
        onChange={(e) => onChangeLanguage(e.target.value as Language)}
        aria-label="Select Language"
        name="language"
        data-testid="language-select"
        className="agrou-wood-panel text-xs font-semibold rounded-full appearance-none pl-3 pr-8 min-h-[44px] sm:min-h-9 sm:h-9 text-parchment-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 cursor-pointer whitespace-nowrap"
      >
        <option value="vi">🇻🇳 {isNarrow ? 'VI' : 'Tiếng Việt'}</option>
        <option value="en">🇬🇧 {isNarrow ? 'EN' : 'English'}</option>
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-gold-400" />
    </span>
  );
  const loginBtn = (
    <button
      type="button"
      data-testid="title-login-account-btn"
      title={t.saveEloHint}
      onClick={() => {
        sound.playCardFlip();
        onOpenAccountModal(isLoggedIn ? 'profile' : 'login');
      }}
      className={`px-3 min-h-[44px] sm:min-h-0 sm:py-2 rounded-xl border text-xs font-semibold cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
        isLoggedIn
          ? 'bg-forest-500/15 border-forest-500/50 text-parchment-100'
          : 'agrou-wood-panel hover:border-wood-border-active text-parchment-100'
      }`}
    >
      <LogIn className="w-4 h-4 text-gold-400 shrink-0" aria-hidden />
      <span>{isLoggedIn && currentUser.handle ? `@${currentUser.handle}` : t.signIn}</span>
    </button>
  );
  const registerBtn = (
    <button
      type="button"
      data-testid="title-register-account-btn"
      onClick={() => {
        sound.playCardFlip();
        setGuideMenuOpen(false);
        onOpenAccountModal('register');
      }}
      className={
        isNarrow
          ? menuItem
          : 'px-3 py-2 rounded-xl border border-wood-border-active bg-[#1a120c]/92 text-gold-400 text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap hover:bg-gold-400/10'
      }
    >
      {isNarrow && <UserPlus className="w-4 h-4 text-gold-400" aria-hidden />}
      {t.createAccount}
    </button>
  );
  const guideItems = (
    <>
      <button
        type="button"
        data-testid="guide-option-rules-btn"
        onClick={() => {
          sound.playCardFlip();
          setGuideMenuOpen(false);
          if (onOpenRulesEncyclopedia) {
            onOpenRulesEncyclopedia();
          } else {
            onStartOnboardingTour();
          }
        }}
        className="w-full text-left px-3 py-2 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-sm font-semibold text-parchment-100 cursor-pointer"
      >
        <div className="flex items-center gap-2"><BookOpen className="w-4 h-4 text-gold-400 shrink-0" aria-hidden />{t.quickRulesTitle}</div>
        <div className="text-xs font-normal text-parchment-200 mt-0.5">{t.quickRulesDesc}</div>
      </button>
      <button
        type="button"
        data-testid="guide-option-tutorial-btn"
        onClick={() => {
          sound.playCardFlip();
          setGuideMenuOpen(false);
          onStartOnboardingTour();
        }}
        className="w-full text-left px-3 py-2 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-sm font-semibold text-parchment-100 cursor-pointer"
      >
        <div className="flex items-center gap-2"><Compass className="w-4 h-4 text-gold-400 shrink-0" aria-hidden />{t.playTutorialTitle}</div>
        <div className="text-xs font-normal text-parchment-200 mt-0.5">{t.playTutorialDesc}</div>
      </button>
      {onChangeGraphicsQuality && (
        <div
          data-testid="graphics-quality-group"
          role="group"
          aria-label={lang === 'vi' ? 'Đồ họa 3D' : '3D graphics'}
          className="px-1 pt-1"
        >
          <div className="text-xs font-semibold text-parchment-100 mb-1 flex items-center gap-1.5">
            <Gamepad2 className="w-4 h-4 text-gold-400" aria-hidden />
            {lang === 'vi' ? 'Đồ họa 3D' : '3D graphics'}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(['auto', 'low', 'high'] as const).map((q) => (
              <button
                key={q}
                type="button"
                data-testid={`graphics-quality-${q}`}
                aria-pressed={graphicsQuality === q}
                onClick={() => onChangeGraphicsQuality(q)}
                className={`px-1 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg text-xs font-semibold border cursor-pointer ${
                  graphicsQuality === q
                    ? 'bg-gold-400/15 text-gold-400 border-wood-border-active'
                    : 'bg-wood-800 text-parchment-100 border-wood-border hover:bg-wood-700'
                }`}
              >
                {q === 'auto'
                  ? lang === 'vi' ? 'Tự động' : 'Auto'
                  : q === 'low'
                  ? lang === 'vi' ? 'Nhẹ' : 'Low'
                  : lang === 'vi' ? 'Cao' : 'High'}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className={`fixed inset-0 z-[45] pointer-events-none flex flex-col justify-between gap-2 px-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-[max(0.625rem,env(safe-area-inset-bottom))] ${
      typeof window !== 'undefined' && window.location.hostname.endsWith('netlify.app') ? 'pb-[72px]' : ''
    } sm:px-4 sm:pt-[max(1rem,env(safe-area-inset-top))] sm:pb-[max(1rem,env(safe-area-inset-bottom))]`}>
      {/* Top Bar: profile + account | friends | quick menu (3 clusters on phones) */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 pointer-events-auto shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 sm:flex-none">
          <button
            type="button"
            data-testid="title-profile-btn"
            aria-label={`${t.changeProfile} ${currentUser.name}`}
            onClick={() => {
              sound.playCardFlip();
              onOpenAccountModal(isLoggedIn ? 'profile' : 'login');
            }}
            className="flex items-center gap-2 agrou-wood-panel hover:border-wood-border-active rounded-xl px-2.5 min-h-[44px] sm:min-h-0 sm:py-1.5 cursor-pointer transition-colors min-w-0 flex-1 sm:flex-none"
          >
            <span className="text-lg leading-none shrink-0">{currentHatMeta?.icon || currentUser.avatar}</span>
            <div className="text-left leading-tight min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-semibold text-parchment-100 truncate" title={currentUser.name}>
                {currentUser.name}
              </div>
              <div className="text-xs font-mono text-gold-400 whitespace-nowrap">
                ELO {currentUser.elo}
                {currentTitleMeta && (
                  <span className="hidden md:inline text-parchment-200 font-sans ml-1">· {currentTitleMeta.label[lang]}</span>
                )}
              </div>
            </div>
          </button>

          {(!isLoggedIn || !isNarrow) && loginBtn}
          {!isLoggedIn && !isNarrow && registerBtn}

          {!isNarrow && (
            <>
          {/* Agrou Locker & Map Selector Trigger */}
          <button
            type="button"
            data-testid="open-avatar-locker-btn"
            aria-label={t.lockerAndMaps}
            title={t.lockerAndMaps}
            onClick={() => {
              sound.playCardFlip();
              onOpenAvatarLocker();
            }}
            className="flex items-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-9 sm:h-9 justify-center px-2.5 sm:px-3 rounded-xl agrou-wood-panel hover:border-wood-border-active text-parchment-100 text-xs font-semibold cursor-pointer shrink-0"
          >
            <Palette className="w-4 h-4 text-gold-400 shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">{lang === 'vi' ? 'Tủ Đồ' : 'Wardrobe'}</span>
          </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Friends & Online Presence Trigger */}
          {onOpenFriendsModal && !isNarrow && (
            <button
              type="button"
              data-testid="title-friends-btn"
              aria-label={lang === 'vi' ? 'Bạn bè & Online' : 'Friends & Online'}
              onClick={() => {
                sound.playCardFlip();
                onOpenFriendsModal();
              }}
              className="relative flex items-center gap-1.5 px-2.5 min-h-[44px] sm:min-h-9 sm:h-9 rounded-xl agrou-wood-panel hover:border-wood-border-active text-parchment-100 text-xs font-semibold cursor-pointer shrink-0"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${onlineFriendCount > 0 ? 'bg-forest-500' : 'bg-parchment-muted'}`} />
              <Users className={`w-4 h-4 shrink-0 ${onlineFriendCount > 0 ? 'text-forest-500' : 'text-parchment-200'}`} />
              <span className="hidden md:inline whitespace-nowrap">{lang === 'vi' ? 'Bạn bè' : 'Friends'}</span>
              <span className={`text-xs font-sans tabular-nums whitespace-nowrap ${onlineFriendCount > 0 ? 'text-forest-500' : 'text-parchment-200'}`}>
                {onlineFriendCount > 0 ? onlineFriendCount : null}
              </span>
              {pendingFriendRequestCount > 0 && (
                <span className="px-1.5 rounded-full bg-blood-500 text-parchment-100 text-xs font-bold leading-tight">
                  +{pendingFriendRequestCount}
                </span>
              )}
            </button>
          )}

          {!isNarrow && soundToggle}

          <div className="relative shrink-0" ref={guideMenuRef}>
            <button
              type="button"
              data-testid={isNarrow ? 'title-menu-btn' : 'open-onboarding-tour-btn'}
              aria-expanded={guideMenuOpen}
              aria-haspopup="menu"
              title={isNarrow ? (lang === 'vi' ? 'Menu' : 'Menu') : t.newbieGuide}
              aria-label={isNarrow ? (lang === 'vi' ? 'Menu nhanh' : 'Quick menu') : t.newbieGuide}
              onClick={() => {
                sound.playCardFlip();
                setGuideMenuOpen((v) => !v);
              }}
              className={`${isNarrow ? iconBtn : 'px-3 sm:h-9 rounded-xl agrou-wood-panel hover:border-wood-border-active text-xs font-semibold text-parchment-100 flex items-center gap-1.5 cursor-pointer shrink-0'}`}
            >
              {isNarrow ? (
                <Menu className="w-5 h-5 text-gold-400" />
              ) : (
                <>
                  <HelpCircle className="w-4 h-4 text-gold-400 shrink-0" />
                  <span className="whitespace-nowrap">{t.newbieGuide}</span>
                </>
              )}
            </button>

            {guideMenuOpen && (
              <div
                data-testid="guide-options-menu"
                className="absolute right-0 mt-1.5 w-64 agrou-wood-panel rounded-2xl p-2 shadow-2xl space-y-1.5 z-50"
              >
                {isNarrow && onOpenFriendsModal && (
                  <button
                    type="button"
                    data-testid="title-friends-btn"
                    onClick={() => {
                      sound.playCardFlip();
                      setGuideMenuOpen(false);
                      onOpenFriendsModal();
                    }}
                    className={menuItem}
                  >
                    <span className={`w-2 h-2 rounded-full ${onlineFriendCount > 0 ? 'bg-forest-500' : 'bg-parchment-muted'}`} />
                    <span className="flex-1">{lang === 'vi' ? 'Bạn bè' : 'Friends'}</span>
                    <span className="text-xs tabular-nums text-parchment-200">{onlineFriendCount > 0 ? onlineFriendCount : ''}</span>
                    {pendingFriendRequestCount > 0 && (
                      <span className="px-1.5 rounded-full bg-blood-500 text-parchment-100 text-xs font-bold">+{pendingFriendRequestCount}</span>
                    )}
                  </button>
                )}
                {isNarrow && (
                  <button
                    type="button"
                    data-testid="open-avatar-locker-btn"
                    onClick={() => {
                      sound.playCardFlip();
                      setGuideMenuOpen(false);
                      onOpenAvatarLocker();
                    }}
                    className={menuItem}
                  >
                    <Palette className="w-4 h-4 text-gold-400" aria-hidden />
                    {lang === 'vi' ? 'Tủ Đồ' : 'Wardrobe'}
                  </button>
                )}
                {isNarrow && (
                  <div className="flex items-center gap-2">
                    {soundToggle}
                    <div className="flex-1">{languageSelect}</div>
                  </div>
                )}
                {guideItems}
                {isNarrow && !isLoggedIn && registerBtn}
              </div>
            )}
          </div>

          {!isNarrow && languageSelect}
        </div>
      </div>

      {/* Bottom-Docked Command Panel (compact so the 3D campfire circle stays fully visible) */}
      <div className="mt-auto mx-auto w-full max-w-3xl min-h-0 flex flex-col gap-2">
        {resumeBanner && (
          <div className="mx-auto max-w-full shrink-0 pointer-events-auto">{resumeBanner}</div>
        )}
        <div
          data-testid="title-command-dock"
          className="w-full min-h-0 flex flex-col max-h-[82dvh] sm:max-h-[78dvh] [@media(max-height:500px)]:max-h-[92dvh] pointer-events-auto agrou-wood-panel rounded-2xl p-3 sm:p-4 [@media(max-height:500px)]:p-2 gap-3 [@media(max-height:500px)]:gap-1.5"
        >
        {/* Header Row */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Agrou-Inspired Wolf & Campfire Crest */}
            <svg
              viewBox="0 0 80 80"
              className="w-9 h-9 sm:w-10 sm:h-10 shrink-0"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="agrouEmberGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fde047" />
                  <stop offset="50%" stopColor="#e86f24" />
                  <stop offset="100%" stopColor="#991b1b" />
                </linearGradient>
              </defs>
              <polygon
                points="40,5 70,22 70,58 40,75 10,58 10,22"
                fill="#22150d"
                stroke="#d9973b"
                strokeWidth="3.5"
              />
              <circle cx="40" cy="36" r="20" fill="url(#agrouEmberGrad)" opacity="0.92" />
              <path
                d="M24 58 L29 36 L34 23 L40 32 L46 23 L51 36 L57 44 L48 50 L50 61 L30 61 Z"
                fill="#24160e"
              />
              <circle cx="36" cy="39" r="2.2" fill="#fde047" />
              <circle cx="44" cy="39" r="2.2" fill="#fde047" />
            </svg>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-xl font-semibold tracking-tight text-parchment-100 leading-none">
                  {t.appTitle}
                </h1>
                <span className="text-xs font-semibold text-parchment-200">
                  {villageSize} {t.peopleUnit} · {selectedRoleLabel} · {timerPresetLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isTitleMenuMinimized && (
              <button
                type="button"
                data-testid="toggle-match-settings-btn"
                aria-expanded={settingsOpen}
                aria-label={t.matchSettings}
                onClick={() => {
                  sound.playCardFlip();
                  setSettingsOpen((v) => !v);
                }}
                className={`px-2.5 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  settingsOpen
                    ? 'bg-gold-400/15 text-gold-400 border-wood-border-active'
                    : 'bg-wood-800 hover:bg-wood-700 border-wood-border text-parchment-100'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'vi' ? 'Cài đặt' : 'Settings'}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="toggle-title-menu-btn"
              aria-label={isTitleMenuMinimized ? t.expandMenuBtn : lang === 'vi' ? 'Ngắm 3D' : 'View 3D'}
              title={isTitleMenuMinimized ? t.expandMenuBtn : lang === 'vi' ? 'Ngắm 3D' : 'View 3D'}
              onClick={onToggleMinimize}
              className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-xs font-bold text-gold-400 flex items-center gap-1 cursor-pointer"
            >
              {isTitleMenuMinimized ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>{t.expandMenuBtn}</span>
                </>
              ) : (
                <>
                  <Eye className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>

        {!isTitleMenuMinimized && (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-0.5 [@media(max-height:500px)]:pb-4 [@media(max-height:500px)]:[mask-image:linear-gradient(to_bottom,#000_calc(100%-14px),transparent)]" data-testid="title-dock-scroll">
            {/* Map selector: one horizontally scrolling row of thumbnails (hidden while Settings is open on short landscape phones: the settings need the room) */}
            <div className={`space-y-1.5 ${settingsOpen ? '[@media(max-height:500px)]:hidden' : ''}`}>
              <div className="relative">
              <button
                type="button"
                aria-label="Scroll maps left"
                data-testid="title-biome-prev"
                onClick={() => biomeStripRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
                className={`hidden sm:flex absolute left-0 top-0 bottom-1 z-10 w-8 items-center justify-start text-gold-400 cursor-pointer transition-opacity ${biomeEdges.start ? 'opacity-25 pointer-events-none' : ''}`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Scroll maps right"
                data-testid="title-biome-next"
                onClick={() => biomeStripRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
                className={`hidden sm:flex absolute right-0 top-0 bottom-1 z-10 w-8 items-center justify-end text-gold-400 cursor-pointer transition-opacity ${biomeEdges.end ? 'opacity-25 pointer-events-none' : ''}`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div
                ref={biomeStripRef}
                className="flex gap-1.5 overflow-x-auto snap-x snap-mandatory pb-1 px-0.5 sm:mx-10 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,transparent,#000_28px,#000_calc(100%-28px),transparent)]"
                data-testid="title-biome-strip"
                onScroll={updateBiomeEdges}
              >
                {(
                  ['san_dinh', 'cau_vang', 'ha_long', 'son_doong', 'hoi_an', 'forest', 'frostpeak', 'autumn'] as AgrouMapBiome[]
                ).map((bId) => {
                  const biome = AGROU_BIOMES[bId];
                  const active = avatarConfig.mapBiome === bId;
                  return (
                    <button
                      key={bId}
                      type="button"
                      data-testid={`title-biome-btn-${bId}`}
                      title={BIOME_DESCRIPTIONS[bId][lang]}
                      aria-label={AGROU_BIOMES[bId].name[lang]}
                      aria-pressed={active}
                      onClick={() => {
                        sound.playCardFlip();
                        onChangeBiome(bId);
                      }}
                      data-active-biome={active ? 'true' : undefined}
                      className={`snap-center shrink-0 min-h-[44px] px-2 rounded-xl border flex items-center gap-2 cursor-pointer transition-colors ${
                        active
                          ? 'bg-gold-400/15 text-parchment-100 border-wood-border-active'
                          : 'bg-wood-800 text-parchment-200 border-wood-border hover:border-wood-border-active'
                      }`}
                    >
                      <BiomeThumbSvg biome={bId} className="w-8 h-6 rounded border border-white/15 shrink-0" />
                      <span className="text-xs font-semibold whitespace-nowrap">{biome.name[lang]}</span>
                    </button>
                  );
                })}
              </div>
              </div>
            </div>

            {/* Collapsible Match Settings Drawer */}
            {settingsOpen && (
              <div
                data-testid="title-match-settings-panel"
                className="bg-wood-900 border border-wood-border rounded-xl p-3 space-y-3 [@media(max-height:500px)]:min-[640px]:space-y-0 [@media(max-height:500px)]:min-[640px]:grid [@media(max-height:500px)]:min-[640px]:grid-cols-2 [@media(max-height:500px)]:min-[640px]:gap-x-3 [@media(max-height:500px)]:min-[640px]:gap-y-2 [@media(max-height:500px)]:min-[640px]:items-start"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 [@media(max-height:500px)]:grid-cols-1 gap-2.5 [@media(max-height:500px)]:gap-2">
                  <div className="min-w-0">
                    <label className="text-xs font-bold uppercase tracking-wider text-gold-400 block mb-1">
                      {t.selectRoleLabel}
                    </label>
                    <div className="relative min-w-0 w-full">
                      <select
                        value={preferredRole}
                        onChange={(e) => onChangePreferredRole(e.target.value as RoleId | 'random')}
                        aria-label={t.selectRoleLabel}
                        className="w-full min-w-0 appearance-none bg-wood-800 border border-wood-border rounded-lg pl-2.5 pr-8 py-1.5 text-xs font-bold text-parchment-100 text-ellipsis cursor-pointer"
                      >
                        <option value="random">{t.randomBalancedRole}</option>
                        {Object.values(ROLES).map((r) => (
                          <option key={r.id} value={r.id} disabled={!canPreferRole(villageSize, r.id)}>
                            {`${r.name[lang] || r.name.en} (${getRoleBadge(r.id, lang)})`}
                            {!canPreferRole(villageSize, r.id) && (lang === 'vi' ? `, không có ở bàn ${villageSize} người` : `, not at ${villageSize} players`)}
                          </option>
                        ))}
                      </select>
                      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gold-400" />
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label className="text-xs font-bold uppercase tracking-wider text-gold-400 block mb-1">
                      {t.villageScaleLabel} ({villageSize} {t.peopleUnit})
                    </label>
                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                      {([6, 8, 10, 12] as const).map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => {
                            sound.playCardFlip();
                            onChangeVillageSize(cnt);
                          }}
                          className={`flex-1 min-w-[32px] py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                            villageSize === cnt
                              ? 'bg-gold-400/15 text-gold-400 border-wood-border-active'
                              : 'bg-wood-800 text-parchment-200 border-wood-border hover:border-wood-border-active'
                          }`}
                        >
                          {cnt}
                        </button>
                      ))}

                      <div className="flex items-center gap-0.5 bg-wood-800 border border-wood-border rounded-lg px-1 py-0.5 shrink-0">
                        <button
                          type="button"
                          data-testid="custom-player-count-dec"
                          disabled={villageSize <= 4}
                          onClick={() => onChangeVillageSize(Math.max(4, villageSize - 1))}
                          className="p-1 min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded bg-wood-700 hover:bg-wood-700 disabled:opacity-35 text-parchment-100 cursor-pointer"
                          aria-label={lang === 'vi' ? 'Giảm số người chơi' : 'Decrease player count'}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <NumericDraftInput
                          min={4}
                          max={20}
                          data-testid="custom-player-count-input"
                          aria-label={lang === 'vi' ? 'Số người chơi' : 'Player count'}
                          value={villageSize}
                          onCommit={onChangeVillageSize}
                          className="w-8 px-0 text-center bg-wood-900 border border-wood-border rounded py-1 text-xs font-mono font-semibold text-gold-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <button
                          type="button"
                          data-testid="custom-player-count-inc"
                          disabled={villageSize >= 20}
                          onClick={() => onChangeVillageSize(Math.min(20, villageSize + 1))}
                          className="p-1 min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded bg-wood-700 hover:bg-wood-700 disabled:opacity-35 text-parchment-100 cursor-pointer"
                          aria-label={lang === 'vi' ? 'Tăng số người chơi' : 'Increase player count'}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {onChangeRolePool && (
                  <div className="border-t border-wood-border pt-2.5 [@media(max-height:500px)]:min-[640px]:border-t-0 [@media(max-height:500px)]:min-[640px]:pt-0 [@media(max-height:500px)]:min-[640px]:col-start-2 [@media(max-height:500px)]:min-[640px]:row-start-1 [@media(max-height:500px)]:min-[640px]:row-span-4">
                    <RolePoolPicker value={rolePool} onChange={onChangeRolePool} lang={lang} playerCount={villageSize} />
                  </div>
                )}

                {/* AI Storyline Selector (8 Selectable Dramatic Storylines) */}
                {onChangePreferredStoryline && (
                  <div className="min-w-0 border-t border-wood-border pt-2.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-gold-400 block mb-1">
                      <Drama className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.storylineLabel}
                    </label>
                    <div className="relative min-w-0 w-full">
                      <select
                        data-testid="storyline-select"
                        aria-label={t.storylineLabel}
                        value={preferredStoryline}
                        onChange={(e) => {
                          sound.playCardFlip();
                          onChangePreferredStoryline(e.target.value as StorylineId);
                        }}
                        className="w-full min-w-0 appearance-none bg-wood-800 border border-wood-border rounded-lg pl-2.5 pr-8 py-1.5 text-xs font-bold text-parchment-100 text-ellipsis cursor-pointer"
                      >
                        {STORYLINE_LIST.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label[lang] || st.label.vi}
                          </option>
                        ))}
                      </select>
                      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gold-400" />
                    </div>
                  </div>
                )}

                {/* Phase Timers */}
                <div className="border-t border-wood-border pt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-gold-400">
                      <Timer className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.phaseTimers}
                    </span>
                    <button
                      type="button"
                      data-testid="title-timer-preset-fast"
                      onClick={() =>
                        onUpdateTimerConfig({
                          nightActionSec: 12,
                          botStepSec: 3,
                          dayDiscussSec: 20,
                          dayVoteSec: 15,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-xs font-bold border cursor-pointer ${
                        timerConfig.nightActionSec === 12
                          ? 'bg-gold-400/15 text-gold-400 border-wood-border-active'
                          : 'bg-wood-800 text-parchment-200 border-wood-border'
                      }`}
                    >
                      {lang === 'vi' ? `${t.presetFast} (12s/20s)` : t.presetFast}
                    </button>
                    <button
                      type="button"
                      data-testid="title-timer-preset-standard"
                      onClick={() => onUpdateTimerConfig(DEFAULT_TIMER_CONFIG)}
                      className={`px-2 py-0.5 rounded text-xs font-bold border cursor-pointer ${
                        timerConfig.nightActionSec === 20
                          ? 'bg-gold-400/15 text-gold-400 border-wood-border-active'
                          : 'bg-wood-800 text-parchment-200 border-wood-border'
                      }`}
                    >
                      {lang === 'vi' ? `${t.presetStandard} (20s/35s)` : t.presetStandard}
                    </button>
                    <button
                      type="button"
                      data-testid="title-timer-preset-relaxed"
                      onClick={() =>
                        onUpdateTimerConfig({
                          nightActionSec: 35,
                          botStepSec: 6,
                          dayDiscussSec: 75,
                          dayVoteSec: 45,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-xs font-bold border cursor-pointer ${
                        timerConfig.nightActionSec === 35
                          ? 'bg-gold-400/15 text-gold-400 border-wood-border-active'
                          : 'bg-wood-800 text-parchment-200 border-wood-border'
                      }`}
                    >
                      {lang === 'vi' ? `${t.presetRelaxed} (35s/75s)` : t.presetRelaxed}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-parchment-200">
                    <span>{t.nightLabel}</span>
                    <NumericDraftInput
                      min={5}
                      max={180}
                      data-testid="title-custom-night-sec-input"
                      aria-label={`${t.nightLabel} (s)`}
                      value={timerConfig.nightActionSec}
                      onCommit={(v) =>
                        onUpdateTimerConfig({
                          ...timerConfig,
                          nightActionSec: v,
                        })
                      }
                      className="w-11 bg-wood-800 border border-wood-border rounded px-1 py-0.5 text-center font-mono font-bold text-gold-400"
                    />
                    <span>{t.debateLabel}</span>
                    <NumericDraftInput
                      min={10}
                      max={600}
                      data-testid="title-custom-discuss-sec-input"
                      aria-label={`${t.debateLabel} (s)`}
                      value={timerConfig.dayDiscussSec}
                      onCommit={(v) =>
                        onUpdateTimerConfig({
                          ...timerConfig,
                          dayDiscussSec: v,
                        })
                      }
                      className="w-12 bg-wood-800 border border-wood-border rounded px-1 py-0.5 text-center font-mono font-bold text-gold-400"
                    />
                  </div>
                </div>
              </div>
            )}

            </div>

            {/* Sticky footer: one primary CTA (campfire ember) + 2 equal-weight secondary actions */}
            <div className="space-y-2 [@media(max-height:500px)]:space-y-0 [@media(max-height:500px)]:flex [@media(max-height:500px)]:gap-2 shrink-0 pt-1 [@media(max-height:500px)]:pt-0">
              <button
                type="button"
                data-start="true"
                data-cta
                data-testid="title-quick-play-ai-btn"
                onClick={onStartAIPractice}
                className="w-full [@media(max-height:500px)]:flex-[2] [@media(max-height:500px)]:min-h-[44px] min-h-[48px] py-2.5 [@media(max-height:500px)]:py-1.5 px-4 rounded-xl bg-ember-600 hover:bg-ember-500 text-parchment-100 font-bold text-sm sm:text-base shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Bot className="w-5 h-5 shrink-0" />
                <span>{t.playCampfireAi}</span>
              </button>

              <div className="grid grid-cols-2 gap-2 [@media(max-height:500px)]:flex-[2]">
                <button
                  type="button"
                  data-cta
                  data-testid="title-play-online-btn"
                  onClick={() => {
                    sound.playCardFlip();
                    onOpenLobbyModal('online');
                  }}
                  className="min-h-[44px] py-2 px-3 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Globe className="w-4 h-4 shrink-0 text-parchment-200" />
                  <span>{t.playOnline}</span>
                </button>

                <button
                  type="button"
                  data-cta
                  data-testid="title-play-gm-btn"
                  onClick={() => {
                    sound.playCardFlip();
                    onOpenLobbyModal('gm');
                  }}
                  className="min-h-[44px] py-2 px-3 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Shield className="w-4 h-4 shrink-0 text-parchment-200" />
                  <span>{t.gmAssistant}</span>
                </button>
              </div>
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
};
