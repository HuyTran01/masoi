import React, { useEffect, useRef, useState } from 'react';
import { useBack } from '../hooks/useBack';
import {
  Bot,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  History,
  Megaphone,
  Menu,
  Mail,
  HandHeart,
  Minus,
  Palette,
  Plus,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Language, RoleId, StorylineId } from '../types/game';
import { ROLES } from '../game/roles';
import { canPreferRole, dealtAtSize } from '../game/rules';
import { CustomTimerConfig, DEFAULT_TIMER_CONFIG } from '../game/autoGM';
import { STORYLINE_CATALOG, STORYLINE_LIST } from '../game/smartAI';
import { AGROU_TITLES, AGROU_BIOMES, AgrouAvatarConfig, AgrouMapBiome } from '../game/agrouMechanics';
import { RoleEmblem } from './icons/RoleEmblems';
import { UI_TEXT } from '../utils/i18n';
import { MENU_TEXT } from '../utils/i18nMenu';
import { sound } from '../utils/sound';
import RolePoolPicker from './RolePoolPicker';
import { AccountModalTab, UserProfileData } from './SocialLoginModal';
import { BIOME_DESCRIPTIONS, BiomeThumbSvg } from './BiomeThumbSvg';
import { PlayerPortrait } from './PlayerPortrait';
import { Logo } from './art';
import { Button, IconButton } from './ui/Button';
import { FactionSeal } from './art/FactionSeal';
import { ScrollCue } from './ui/ScrollCue';
import { Sheet } from './ui/Sheet';
import { lazyPanel } from './lazyPanel';

const FeedbackSheet = lazyPanel(() => import('./FeedbackSheet').then((m) => m.FeedbackSheet));
const DonateSheet = lazyPanel(() => import('./DonateSheet').then((m) => m.DonateSheet));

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
  onOpenLeaderboard: () => void;
  onOpenHistory: () => void;
  /** Where the moderator's table left through Home stands, e.g. "Night 2". */
  gmHeld?: string | null;
  /** The waiting room still held while Home is showing. */
  /** A room to go back to; `seats` only while a waiting-room chair is held. */
  roomSeat?: { code: string; seats?: string } | null;
  onlineFriendCount?: number;
  pendingFriendRequestCount?: number;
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
        e.target.select(); // typing "16" over "8" must not become "816"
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

const SOLO_BIOMES: AgrouMapBiome[] = ['san_dinh', 'cau_vang', 'ha_long', 'son_doong', 'hoi_an', 'forest', 'frostpeak', 'autumn'];

const MENU_ITEM = '!justify-start !gap-1.5 !px-2.5 max-[380px]:!px-1.5 max-[380px]:!gap-1 max-[380px]:tracking-tight max-[380px]:[&>svg]:!w-4 !min-h-[52px] [@media(max-height:500px)]:!min-h-[44px] [@media(max-height:500px)]:!px-1 [@media(max-height:500px)]:!gap-1 text-left'
  // the sheet is at its narrowest on small sideways phones (640-804px wide): slightly smaller words and icons, one line each
  + ' [@media(max-height:500px)_and_(min-width:640px)_and_(max-width:804px)]:!text-[14px] [@media(max-height:500px)_and_(min-width:640px)_and_(max-width:804px)]:tracking-tight [@media(max-height:500px)_and_(min-width:640px)_and_(max-width:804px)]:[&>svg]:!w-4'
  // Safari sets the same words a little wider: never break them
  + ' [@media(max-height:500px)_and_(min-width:640px)_and_(max-width:804px)]:whitespace-nowrap';

const PACES: { id: 'fast' | 'standard' | 'relaxed'; night: number; timers: CustomTimerConfig }[] = [
  { id: 'fast', night: 12, timers: { nightActionSec: 12, botStepSec: 3, dayDiscussSec: 20, dayVoteSec: 15 } },
  { id: 'standard', night: 20, timers: DEFAULT_TIMER_CONFIG },
  { id: 'relaxed', night: 35, timers: { nightActionSec: 35, botStepSec: 6, dayDiscussSec: 75, dayVoteSec: 45 } },
];

const LABEL = 'block text-body font-bold text-fg mb-1';
const FIELD = 'w-full min-w-0 h-12 appearance-none bg-bg border-2 border-fg-muted rounded-cut pl-3 pr-9 text-base text-fg cursor-pointer';
const NUMBER = 'h-12 bg-bg border-2 border-fg-muted rounded-cut text-center text-base font-bold text-fg [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
/** One cell of a single-choice row; the native radio stays in the tab order. */
const CHOICE = 'min-h-[46px] flex items-center justify-center px-2 text-body font-bold text-center cursor-pointer border-2 border-fg-muted -ml-0.5 first:ml-0 first:rounded-l-cut last:rounded-r-cut has-[:checked]:bg-accent has-[:checked]:text-bg has-[:checked]:border-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-offset-2';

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
  onOpenLeaderboard,
  onOpenHistory,
  gmHeld,
  roomSeat,
  onlineFriendCount = 0,
  pendingFriendRequestCount = 0,
  onOpenFriendsModal,
  onMinimizedChange,
  resumeBanner,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [extra, setExtra] = useState<'feedback' | 'donate' | null>(null);
  const onMinimizedChangeRef = useRef(onMinimizedChange);
  onMinimizedChangeRef.current = onMinimizedChange;
  const t = UI_TEXT[lang];
  const m = MENU_TEXT[lang];

  useEffect(() => () => onMinimizedChangeRef.current?.(false), []);

  // The settings drawer is non-modal, so Escape must also work after the player clicked the scene.
  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSettingsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  // A pick that this table size cannot seat falls back to random.
  useEffect(() => {
    if (preferredRole !== 'random' && !canPreferRole(villageSize, preferredRole)) onChangePreferredRole('random');
  }, [villageSize, preferredRole, onChangePreferredRole]);

  // A new Solo match (or the tour) overwrites the unfinished one, so ask first.
  const [askNewMatch, setAskNewMatch] = useState<(() => void) | null>(null);
  useBack(askNewMatch !== null, () => setAskNewMatch(null));
  const askedAt = useRef(0);
  const startOver = (start: () => void) => () => {
    if (!resumeBanner) return start();
    sound.playCardFlip();
    setSettingsOpen(false);
    askedAt.current = performance.now();
    setAskNewMatch(() => start);
  };
  const playBots = startOver(onStartAIPractice);
  const startTour = startOver(onStartOnboardingTour);

  const isLoggedIn = Boolean(currentUser.provider && currentUser.provider !== 'guest' && currentUser.handle);
  // Tapping your name shows the profile (a guest's name and its die are there); "sign in" is its own button.
  const openAccount = (tab: 'profile' | 'login') => {
    sound.playCardFlip();
    onOpenAccountModal(tab);
  };
  const fromMenu = (action: () => void) => () => {
    sound.playCardFlip();
    // The next screen returns focus to its opener; the menu item is about to unmount, so hand it the menu button.
    document.querySelector<HTMLElement>('[data-testid="title-menu-btn"]')?.focus();
    setMenuOpen(false);
    action();
  };
  const setSize = (size: number) => {
    sound.playCardFlip();
    onChangeVillageSize(size);
  };
  // Held down, a stepper keeps going: 8 to 16 is one press, not eight.
  const sizeRef = useRef(villageSize);
  sizeRef.current = villageSize;
  const held = useRef({ timer: 0, ran: false });
  const stopHold = () => window.clearTimeout(held.current.timer);
  useEffect(() => stopHold, []);
  const stepSize = (step: number) => {
    const next = Math.max(4, Math.min(20, sizeRef.current + step));
    if (next !== sizeRef.current) setSize((sizeRef.current = next));
  };
  const holdToStep = (step: number) => {
    const again = (ms: number) => {
      held.current.timer = window.setTimeout(() => {
        held.current.ran = true;
        stepSize(step);
        again(110);
      }, ms);
    };
    return {
      onPointerDown: () => {
        stopHold();
        held.current.ran = false;
        again(400);
      },
      onPointerUp: stopHold,
      onPointerLeave: stopHold,
      onPointerCancel: stopHold,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onClick: (e: React.MouseEvent) => {
        // the click that ends a hold is not one more step; a keyboard click has no hold before it
        if (!(held.current.ran && e.detail > 0)) stepSize(step);
        held.current.ran = false;
      },
    };
  };
  const paceName = { fast: t.presetFast, standard: t.presetStandard, relaxed: t.presetRelaxed };
  const equippedTitle = AGROU_TITLES.find((ti) => ti.id === avatarConfig.titleId)?.label[lang];
  if (isTitleMenuMinimized) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-[45] flex justify-center pointer-events-none pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button data-testid="toggle-title-menu-btn" onClick={onToggleMinimize} className="pointer-events-auto">
          <Menu className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          {m.showMenu}
        </Button>
      </div>
    );
  }

  return (
    <>
      <div
        data-testid="title-command-dock"
        className={`fixed inset-0 z-[45] pointer-events-none flex flex-col pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] sm:pt-[max(1rem,env(safe-area-inset-top))] sm:[@media(min-height:501px)]:pb-[max(3rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pt-2 [@media(max-height:500px)]:pb-2 ${
          typeof window !== 'undefined' && window.location.hostname.endsWith('netlify.app') ? '!pb-[72px]' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              data-testid="title-profile-btn"
              aria-label={`${t.changeProfile} ${currentUser.name}`}
              onClick={() => openAccount('profile')}
              className="pointer-events-auto !justify-start !px-2 !py-0 min-w-0 max-w-[260px] sm:max-w-[460px]"
            >
              <PlayerPortrait seat={0} avatar={avatarConfig} size={36} className="shrink-0" />
              <span className="min-w-0 text-left leading-tight">
                {/* Lowered to keep stacked marks off the gold line; the padding keeps their tips inside the clip box. */}
                <span className="-mt-[6px] block translate-y-[1.5px] truncate pt-[6px] text-body will-change-transform">{currentUser.name}</span>
                <span className="block translate-y-[0.75px] truncate text-[11px] font-normal will-change-transform">
                  ELO {currentUser.elo}
                  {isLoggedIn && equippedTitle && <span data-testid="title-player-title"> · {equippedTitle}</span>}
                </span>
              </span>
            </Button>
            {!isLoggedIn && (
              <Button data-testid="title-login-account-btn" onClick={() => openAccount('login')} className="pointer-events-auto shrink-0 self-stretch !py-0 !px-2 max-[390px]:w-[60px] !whitespace-normal !text-[11px] !leading-[13px] min-[390px]:!px-2.5 min-[390px]:!whitespace-nowrap min-[390px]:!text-xs min-[390px]:!leading-tight font-bold text-accent">
                {t.signIn}
              </Button>
            )}
          </div>
          <div className="title-corner flex items-center gap-2">
            <IconButton label={isMuted ? m.soundOn : m.soundOff} aria-pressed={isMuted} onClick={onToggleMute} className="pointer-events-auto">
              {isMuted ? <VolumeX className="w-6 h-6" strokeWidth={2.5} aria-hidden /> : <Volume2 className="w-6 h-6" strokeWidth={2.5} aria-hidden />}
            </IconButton>
            <IconButton
              label={m.menuNews(pendingFriendRequestCount, onlineFriendCount)}
              data-testid="title-menu-btn"
              aria-haspopup="dialog"
              onClick={() => {
                sound.playCardFlip();
                setSettingsOpen(false);
                setMenuOpen(true);
              }}
              className="pointer-events-auto"
            >
              <Menu className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              {/* Friend news without opening the menu: the request count, else a jade dot while a friend is online */}
              {pendingFriendRequestCount > 0 ? (
                <span className="absolute -top-2 -right-2 min-w-5 h-5 px-1 rounded-full bg-hoe text-ink text-xs font-bold leading-5">
                  {pendingFriendRequestCount}
                </span>
              ) : (
                onlineFriendCount > 0 && (
                  <span data-testid="title-friends-online-dot" className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-calm border-2 border-ink" />
                )
              )}
            </IconButton>
          </div>
        </div>

        <h1 className="title-logo self-center sm:self-start mt-2 sm:mt-10 sm:ml-6 w-[260px] max-w-[89vw] sm:w-[420px] [@media(max-height:500px)]:!mt-2 [@media(max-height:500px)]:!-ml-1 [@media(max-height:500px)]:!w-[250px] [@media(max-height:320px)]:hidden">
          <Logo className="block w-full h-auto" />
        </h1>

        <div className="mt-auto flex flex-col gap-2 w-full sm:w-[320px] sm:ml-8 [@media(max-height:500px)]:!w-[290px] [@media(max-height:500px)]:!ml-0 [@media(max-height:500px)]:gap-1.5">
          {resumeBanner && <div className="pointer-events-auto">{resumeBanner}</div>}
          {/* One thin line that belongs to "play vs bots": table size + map */}
          <button
            type="button"
            data-testid="toggle-match-settings-btn"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={() => {
              sound.playCardFlip();
              setSettingsOpen((v) => !v);
            }}
            className="pointer-events-auto ui-panel min-h-touch flex items-center justify-between gap-2 px-3 text-body cursor-pointer"
          >
            <span className="min-w-0 py-1 text-left leading-tight text-balance">{m.soloSummary(villageSize, AGROU_BIOMES[avatarConfig.mapBiome].name[lang])}</span>
            <span className="flex shrink-0 items-center gap-1">
              {/* The viewer's own forced pick, so it gives nothing away */}
              {preferredRole !== 'random' && (
                <span title={ROLES[preferredRole]?.name[lang]}>
                  <RoleEmblem role={preferredRole} size={28} />
                  <span className="sr-only">{ROLES[preferredRole]?.name[lang]}</span>
                </span>
              )}
              <ChevronRight className="w-5 h-5 text-accent" strokeWidth={2.5} aria-hidden />
            </span>
          </button>
          {askNewMatch && resumeBanner ? (
            <div role="alertdialog" aria-label={m.newMatchAsk} data-testid="new-match-confirm" className="pointer-events-auto ui-panel flex flex-wrap items-center gap-2 p-2">
              <span className="basis-full text-body font-bold">{m.newMatchAsk}</span>
              <Button autoFocus data-testid="new-match-keep-btn" onClick={() => setAskNewMatch(null)} className="flex-1">
                {m.keepMatch}
              </Button>
              <Button
                variant="danger"
                data-testid="new-match-start-btn"
                onClick={() => {
                  // "New match" appears where the finger just was: ignore the second half of a double tap.
                  if (performance.now() - askedAt.current < 400) return;
                  setAskNewMatch(null);
                  askNewMatch();
                }}
                className="flex-1"
              >
                {m.newMatch}
              </Button>
            </div>
          ) : (
            // With a match waiting, "rejoin" above is the seal button and this one steps back a row.
            <Button
              variant={settingsOpen || resumeBanner ? 'secondary' : 'primary'}
              data-cta
              data-testid="title-quick-play-ai-btn"
              onClick={playBots}
              className={`pointer-events-auto w-full [@media(max-height:500px)]:!min-h-[46px] ${
                resumeBanner ? '!min-h-[50px]' : '!min-h-[62px] sm:!min-h-[74px] [@media(max-height:500px)]:!min-h-[54px] !text-name'
              }`}
            >
              <Bot className={`${resumeBanner ? 'w-5 h-5' : 'w-7 h-7'} shrink-0`} strokeWidth={2.5} aria-hidden />
              {m.playBots}
            </Button>
          )}
          {/* Out of the way while the question is open, so it fits on a short screen */}
          <div className={askNewMatch && resumeBanner ? 'flex gap-2 [@media(max-height:500px)]:hidden' : 'flex gap-2'}>
            <Button
              data-cta
              data-testid="title-play-online-btn"
              aria-label={roomSeat?.seats ? m.backToRoomLabel(roomSeat.code, roomSeat.seats) : undefined}
              onClick={() => {
                sound.playCardFlip();
                onOpenLobbyModal('online');
              }}
              className="pointer-events-auto flex-[5] !min-h-[50px] !px-2 [@media(max-height:500px)]:!min-h-[46px]"
            >
              <Users className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
              {roomSeat ? m.backToRoom : m.playFriends}
              {/* Still holding a chair in a folded waiting room */}
              {roomSeat?.seats && (
                <span data-testid="title-room-seat" className="absolute -bottom-2 -right-1 h-5 px-1.5 rounded-full bg-calm border-2 border-ink text-ink text-xs font-bold leading-4">
                  {roomSeat.seats}
                </span>
              )}
            </Button>
            <Button
              data-cta
              data-testid="title-play-gm-btn"
              aria-label={gmHeld ? m.gmHeld(gmHeld) : undefined}
              onClick={() => {
                sound.playCardFlip();
                onOpenLobbyModal('gm');
              }}
              className="pointer-events-auto flex-[3] !min-w-fit whitespace-nowrap !min-h-[50px] !px-2 [@media(max-height:500px)]:!min-h-[46px]"
            >
              <Megaphone className="w-4 h-4 shrink-0 max-[359px]:hidden [@media(max-height:500px)]:hidden" aria-hidden />
              {m.gm}
              {/* A table is waiting */}
              {gmHeld && (
                <span data-testid="title-gm-held" className="absolute -bottom-2 -right-1 h-5 px-1.5 rounded-full bg-calm border-2 border-ink text-ink text-xs font-bold leading-4">
                  {gmHeld}
                </span>
              )}
            </Button>
          </div>
        </div>
      </div>

      {settingsOpen && (
        <Sheet
          modal={false}
          title={m.soloSettings}
          motif={<FactionSeal faction="villager" />}
          closeLabel={m.close}
          onClose={() => setSettingsOpen(false)}
          data-testid="title-match-settings-panel"
          footer={
            <Button variant="primary" data-cta data-testid="settings-start-btn" onClick={playBots} className="w-full !text-name [@media(max-height:500px)]:!min-h-[48px]">
              <Bot className="w-7 h-7 shrink-0" strokeWidth={2.5} aria-hidden />
              {m.playBots}
            </Button>
          }
        >
          {/* Phones: keep the sheet half-height so the chosen map shows behind it */}
          <div className="flex flex-col max-sm:h-[46dvh]">
          <ScrollCue className="space-y-4">
            <div>
              <span className={LABEL}>{m.playerCount}</span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex items-center gap-1">
                  <IconButton label={m.fewer} data-testid="custom-player-count-dec" disabled={villageSize <= 4} {...holdToStep(-1)} className="select-none touch-manipulation">
                    <Minus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
                  </IconButton>
                  <NumericDraftInput min={4} max={20} data-testid="custom-player-count-input" aria-label={m.playerCount} value={villageSize} onCommit={onChangeVillageSize} className={`w-14 ${NUMBER}`} />
                  <IconButton label={m.more} data-testid="custom-player-count-inc" disabled={villageSize >= 20} {...holdToStep(1)} className="select-none touch-manipulation">
                    <Plus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
                  </IconButton>
                </div>
              </div>
            </div>

            <div>
              <span className={LABEL}>{m.scene}</span>
              <div data-testid="title-biome-strip" className="grid grid-cols-2 [@media(max-height:500px)]:grid-cols-3 gap-2 p-0.5">
                {SOLO_BIOMES.map((id) => {
                  const active = avatarConfig.mapBiome === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`title-biome-btn-${id}`}
                      title={BIOME_DESCRIPTIONS[id][lang]}
                      aria-pressed={active}
                      onClick={() => {
                        sound.playCardFlip();
                        onChangeBiome(id);
                      }}
                      className={`relative rounded-cut border-2 overflow-hidden text-left cursor-pointer bg-surface-2 ${active ? 'border-accent ring-2 ring-accent' : 'border-edge'}`}
                    >
                      <BiomeThumbSvg biome={id} className="block w-full aspect-[2/1] [@media(max-height:500px)]:aspect-[4/1]" />
                      <span className="block px-2 py-0.5 text-caption leading-6 font-bold text-fg truncate [@media(max-height:500px)]:px-1 [@media(max-height:500px)]:text-xs [@media(max-height:500px)]:leading-4 [@media(max-height:500px)]:whitespace-normal">{AGROU_BIOMES[id].name[lang]}</span>
                      {active && (
                        <span className="absolute top-1 right-1 w-6 h-6 grid place-items-center rounded-cut bg-accent text-bg">
                          <Check className="w-4 h-4" strokeWidth={3} aria-hidden />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className={LABEL}>{m.pace}</span>
              <div role="radiogroup" aria-label={m.pace} className="flex">
                {PACES.map((pace) => (
                  <label key={pace.id} data-testid={`title-timer-preset-${pace.id}`} className={`${CHOICE} flex-auto whitespace-nowrap !px-0.5`}>
                    <input type="radio" name="solo-pace" className="sr-only" checked={timerConfig.nightActionSec === pace.night} onChange={() => onUpdateTimerConfig(pace.timers)} />
                    {paceName[pace.id]} {pace.night}s
                  </label>
                ))}
              </div>
            </div>

            <label className="block">
              <span className={LABEL}>{m.yourRole}</span>
              <span className="relative block">
                <select value={preferredRole} onChange={(e) => onChangePreferredRole(e.target.value as RoleId | 'random')} className={FIELD}>
                  <option value="random">{t.randomRoleShort}</option>
                  {Object.values(ROLES).map((r) => (
                    <option key={r.id} value={r.id} disabled={!canPreferRole(villageSize, r.id)}>
                      {/* One name per role here: no nickname in brackets. */}
                      {(r.name[lang] || r.name.en).replace(/\s*\(.*\)$/, '')}
                      {!canPreferRole(villageSize, r.id) && m.notAtTable(villageSize)}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-accent" />
              </span>
            </label>

            <details>
              <summary className="min-h-[44px] flex items-center gap-1 text-body font-bold text-fg cursor-pointer">
                <ChevronRight className="w-5 h-5 [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
                {m.extra}
              </summary>
              <div className="space-y-4 pt-1">
                {onChangeRolePool && <RolePoolPicker forced={[...(preferredRole !== 'random' && canPreferRole(villageSize, preferredRole) ? [preferredRole] : []), ...(STORYLINE_CATALOG[preferredStoryline].requiredRoles?.filter((r) => dealtAtSize(villageSize, r)) ?? [])]} solo={preferredRole === 'random' && preferredStoryline === 'random_dramatic'} value={rolePool} onChange={onChangeRolePool} lang={lang} playerCount={villageSize} />}
                {onChangePreferredStoryline && (
                  <label className="block">
                    <span className={LABEL}>{t.storylineLabel}</span>
                    <span className="relative block">
                      <select
                        data-testid="storyline-select"
                        value={preferredStoryline}
                        onChange={(e) => {
                          sound.playCardFlip();
                          onChangePreferredStoryline(e.target.value as StorylineId);
                        }}
                        className={FIELD}
                      >
                        {STORYLINE_LIST.map((st) => {
                          const off = st.requiredRoles?.some((r) => !dealtAtSize(villageSize, r));
                          return (
                            <option key={st.id} value={st.id} disabled={off}>
                              {st.label[lang] || st.label.vi}
                              {off && m.notAtTable(villageSize)}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-accent" />
                    </span>
                  </label>
                )}
                <div>
                  <span className={LABEL}>{t.phaseTimers} (s)</span>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-caption text-fg-muted">
                      {t.nightLabel}
                      <NumericDraftInput min={5} max={180} data-testid="title-custom-night-sec-input" value={timerConfig.nightActionSec} onCommit={(v) => onUpdateTimerConfig({ ...timerConfig, nightActionSec: v })} className={`w-full ${NUMBER}`} />
                    </label>
                    <label className="text-caption text-fg-muted">
                      {t.debateLabel}
                      <NumericDraftInput min={10} max={600} data-testid="title-custom-discuss-sec-input" value={timerConfig.dayDiscussSec} onCommit={(v) => onUpdateTimerConfig({ ...timerConfig, dayDiscussSec: v })} className={`w-full ${NUMBER}`} />
                    </label>
                  </div>
                </div>
              </div>
            </details>
          </ScrollCue>
          </div>
        </Sheet>
      )}

      {menuOpen && (
        <Sheet title={m.menu} closeLabel={m.close} onClose={() => setMenuOpen(false)} data-testid="guide-options-menu">
          <div className="grid grid-cols-2 gap-2 [&>*:last-child:nth-child(odd)]:col-span-2">
            {onOpenFriendsModal && (
              <Button data-testid="title-friends-btn" onClick={fromMenu(onOpenFriendsModal)} className={MENU_ITEM}>
                <Users className="w-5 h-5 shrink-0" aria-hidden />
                <span className="flex-1 text-left">
                  {m.friends}
                  {onlineFriendCount > 0 && <span className="font-normal"> · {onlineFriendCount}</span>}
                </span>
                {pendingFriendRequestCount > 0 && (
                  <span className="min-w-5 h-5 px-1 rounded-full bg-hoe text-ink text-xs font-bold leading-5">+{pendingFriendRequestCount}</span>
                )}
              </Button>
            )}
            <Button data-testid="open-avatar-locker-btn" onClick={fromMenu(onOpenAvatarLocker)} className={MENU_ITEM}>
              <Palette className="w-5 h-5 shrink-0" aria-hidden />
              {m.wardrobe}
            </Button>
            <Button data-testid="guide-option-tutorial-btn" onClick={fromMenu(startTour)} className={MENU_ITEM}>
              <Compass className="w-5 h-5 shrink-0" aria-hidden />
              {m.tutorial}
            </Button>
            <Button data-testid="guide-option-rules-btn" onClick={fromMenu(onOpenRulesEncyclopedia ?? startTour)} className={MENU_ITEM}>
              <BookOpen className="w-5 h-5 shrink-0" aria-hidden />
              {m.rules}
            </Button>
            <Button data-testid="menu-leaderboard-btn" onClick={fromMenu(onOpenLeaderboard)} className={MENU_ITEM}>
              <Trophy className="w-5 h-5 shrink-0" aria-hidden />
              {m.leaderboard}
            </Button>
            <Button data-testid="menu-history-btn" onClick={fromMenu(onOpenHistory)} className={MENU_ITEM}>
              <History className="w-5 h-5 shrink-0" aria-hidden />
              {m.history}
            </Button>
            <Button data-testid="menu-feedback-btn" onClick={fromMenu(() => setExtra('feedback'))} className={MENU_ITEM}>
              <Mail className="w-5 h-5 shrink-0" aria-hidden />
              {m.feedback}
            </Button>
            <Button data-testid="menu-donate-btn" onClick={fromMenu(() => setExtra('donate'))} className={MENU_ITEM}>
              <HandHeart className="w-5 h-5 shrink-0" aria-hidden />
              {m.donate}
            </Button>
            <Button data-testid="toggle-title-menu-btn" onClick={fromMenu(onToggleMinimize)} className={MENU_ITEM}>
              <Eye className="w-5 h-5 shrink-0" aria-hidden />
              {m.viewScene}
            </Button>
          </div>

          {onChangeGraphicsQuality && (
            <div data-testid="graphics-quality-group" className="mt-4">
              <span className={LABEL}>{m.graphics}</span>
              <div role="radiogroup" aria-label={m.graphics} className="grid grid-cols-3">
                {(['auto', 'low', 'high'] as const).map((q) => (
                  <label key={q} data-testid={`graphics-quality-${q}`} className={CHOICE}>
                    <input type="radio" name="graphics" className="sr-only" checked={graphicsQuality === q} onChange={() => onChangeGraphicsQuality(q)} />
                    {m[q]}
                  </label>
                ))}
              </div>
            </div>
          )}

          <label className="block mt-4 mb-2">
            <span className={LABEL}>{m.language}</span>
            <span className="relative block">
              <select value={lang} onChange={(e) => onChangeLanguage(e.target.value as Language)} name="language" data-testid="language-select" className={FIELD}>
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-accent" />
            </span>
          </label>
        </Sheet>
      )}

      <React.Suspense fallback={null}>
        {extra === 'feedback' && <FeedbackSheet lang={lang} where="home" onClose={() => setExtra(null)} />}
        {extra === 'donate' && <DonateSheet lang={lang} onClose={() => setExtra(null)} />}
      </React.Suspense>
    </>
  );
};
