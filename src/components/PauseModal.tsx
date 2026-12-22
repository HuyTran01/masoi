import React, { useState } from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { LobbyParticipant } from './RoomLobbyModal';
import { UserProfileData } from './SocialLoginModal';
import { CameraViewPreset, getNextCameraPreset } from '../game/fpvCamera';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimePlayerPose, RealtimeTimerConfig } from '../server/realtimeRooms';
import { DrawerTool, GameMode, Language, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { sound } from '../utils/sound';
import { tr } from '../utils/tr';
import { MENU_TEXT } from '../utils/i18nMenu';
import { Check, ChevronDown, ChevronRight, BookOpen, HelpCircle } from 'lucide-react';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';

export interface PauseModalProps {
  cameraPreset: CameraViewPreset;
  commitPauseTimerField: (field: 'nightActionSec' | 'dayDiscussSec' | 'dayVoteSec', min: number, max: number) => void;
  currentUser: UserProfileData;
  freeLook360: boolean;
  gameMode: GameMode;
  handleChangeLanguage: (nextLang: Language) => void;
  handleStartMatch: (customCount?: number | undefined, forcedRole?: "random" | RoleId | undefined, modeOverride?: GameMode | undefined, customRoomId?: string | undefined, customParticipants?: LobbyParticipant[] | undefined, serverMatchRoles?: Record<string, RoleId> | undefined, serverTimerConfig?: RealtimeTimerConfig | undefined, autoOpenRoleCard?: boolean, initialMatchView?: OnlinePlayerMatchView | undefined, initialServerNow?: number | undefined, initialChatMessages?: RealtimeChatMessage[] | undefined) => void;
  handleToggleFirstPerson: () => void;
  handleToggleFreeLook: (allowFromPause?: boolean) => void;
  handleToggleThirdPerson: () => void;
  isBgmMuted: boolean;
  isSfxMuted: boolean;
  lang: Language;
  pauseTimerDraft: { nightActionSec: string; dayDiscussSec: string; dayVoteSec: string; };
  remotePlayerPosesRef: RefObject<Record<string, RealtimePlayerPose>>;
  resetMatchUiState: () => void;
  /** Leaving drops the Solo snapshot, so a reload does not offer the abandoned match again. */
  clearSavedMatch: () => void;
  roomId: string;
  setActiveDrawer: Dispatch<SetStateAction<DrawerTool>>;
  setActiveOnlineRoomCode: (code: string | null) => void;
  setCameraPreset: Dispatch<SetStateAction<CameraViewPreset>>;
  setIsBgmMuted: Dispatch<SetStateAction<boolean>>;
  setIsSfxMuted: Dispatch<SetStateAction<boolean>>;
  setLobbyResetKey: Dispatch<SetStateAction<number>>;
  setOnlineMatchView: Dispatch<SetStateAction<OnlinePlayerMatchView | null>>;
  setPauseTimerDraft: Dispatch<SetStateAction<{ nightActionSec: string; dayDiscussSec: string; dayVoteSec: string; }>>;
  setShellState: Dispatch<SetStateAction<"gameover" | "gm_host" | "gm_player" | "paused" | "playing" | "title">>;
  setShowOnboardingTour: Dispatch<SetStateAction<boolean>>;
  setTimerSeconds: Dispatch<SetStateAction<number>>;
  /** Solo, random role that sleeps tonight: restart with a role that wakes. */
  onSwitchNightRole?: () => void;
  t: UITranslationSchema;
}

export function PauseModal({
  cameraPreset,
  commitPauseTimerField,
  currentUser,
  freeLook360,
  gameMode,
  handleChangeLanguage,
  handleStartMatch,
  handleToggleFirstPerson,
  handleToggleFreeLook,
  handleToggleThirdPerson,
  isBgmMuted,
  isSfxMuted,
  lang,
  pauseTimerDraft,
  remotePlayerPosesRef,
  resetMatchUiState,
  clearSavedMatch,
  roomId,
  setActiveDrawer,
  setActiveOnlineRoomCode,
  setCameraPreset,
  setIsBgmMuted,
  setIsSfxMuted,
  setLobbyResetKey,
  setOnlineMatchView,
  setPauseTimerDraft,
  setShellState,
  setShowOnboardingTour,
  setTimerSeconds,
  onSwitchNightRole,
  t,
}: PauseModalProps) {
  const m = MENU_TEXT[lang];
  const [confirm, setConfirm] = React.useState<'restart' | 'leave' | null>(null);
  const resume = () => setShellState('playing');
  const thenResume = (action: () => void) => () => {
    action();
    resume();
  };
  const leave = () => {
    if (gameMode === 'online' && roomId) {
      realtimeClient.leaveRoom(roomId, currentUser.id);
      setActiveOnlineRoomCode(null);
      remotePlayerPosesRef.current = {};
      setOnlineMatchView(null);
    }
    if (gameMode === 'ai_practice') clearSavedMatch();
    resetMatchUiState();
    setLobbyResetKey((k) => k + 1);
    setShellState('title');
  };
  const is360Active = freeLook360 || (cameraPreset !== 'first_person' && cameraPreset !== 'third_person');
  const LABEL = 'block text-body font-bold mb-1';

  // Same key as HudTip (hud/HudBoard.tsx). Turning tips back on also forgets which ones were seen.
  const [tipsOn, setTipsOn] = useState(() => {
    try {
      return localStorage.getItem('masoi_tips_off') !== '1';
    } catch {
      return true;
    }
  });
  const toggleTips = () => {
    try {
      if (tipsOn) localStorage.setItem('masoi_tips_off', '1');
      else {
        localStorage.removeItem('masoi_tips_off');
        localStorage.removeItem('masoi_tips_seen');
      }
    } catch {
      // storage blocked: the switch only changes this view
    }
    setTipsOn(!tipsOn);
  };

  /** Square tick + label; the whole row is the switch. */
  const soundSwitch = (testId: string, label: string, on: boolean, toggle: () => void) => (
    <button type="button" role="switch" aria-checked={on} data-testid={testId} onClick={toggle} className="w-full min-h-[48px] flex items-center justify-between gap-2 text-body cursor-pointer">
      {label}
      <span className={`w-7 h-7 shrink-0 grid place-items-center rounded-cut border-2 ${on ? 'bg-accent border-accent text-bg' : 'border-fg-muted'}`}>
        {on && <Check className="w-5 h-5" strokeWidth={3} aria-hidden />}
      </span>
    </button>
  );

  const timerField = (field: 'nightActionSec' | 'dayDiscussSec' | 'dayVoteSec', label: string, min: number, max: number) => (
    <label className="text-caption text-fg-muted">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        aria-label={`${t.phaseWaitTimersSec}: ${label}`}
        value={pauseTimerDraft[field]}
        onChange={(e) => setPauseTimerDraft((prev) => ({ ...prev, [field]: e.target.value }))}
        onBlur={() => commitPauseTimerField(field, min, max)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitPauseTimerField(field, min, max);
            e.currentTarget.blur();
          }
        }}
        className="w-full h-12 bg-bg border-2 border-fg-muted rounded-cut text-center text-base font-bold text-fg"
      />
    </label>
  );

  return (
    <Sheet
      title={t.pauseTitle}
      closeLabel={m.close}
      onClose={resume}
      data-testid="pause-modal"
      footer={
        confirm ? (
          <div className="flex items-center gap-2" role="alert">
            <span className="flex-1 text-body font-bold">{confirm === 'leave' ? m.leaveAsk : m.restartAsk}</span>
            <Button
              variant="danger"
              onClick={
                confirm === 'leave'
                  ? leave
                  : // true = reveal the new role card like a fresh start
                    () => handleStartMatch(undefined, undefined, undefined, undefined, undefined, undefined, undefined, true)
              }
            >
              {confirm === 'leave' ? m.leave : m.restart}
            </Button>
            <Button autoFocus onClick={() => setConfirm(null)}>
              {m.stay}
            </Button>
          </div>
        ) : (
          <Button variant="primary" data-cta data-testid="pause-resume-btn" onClick={resume} className="w-full [@media(max-height:500px)]:!min-h-[48px]">
            {t.resumeBtn}
          </Button>
        )
      }
    >
      <div className="space-y-3">
        {gameMode === 'online' && <p className="text-body text-danger font-bold">{m.stillRunning}</p>}

        <div className="grid grid-cols-2 gap-6">
          {soundSwitch('pause-toggle-bgm-btn', tr(lang, { vi: 'Nhạc nền', en: 'Music' }), !isBgmMuted, () => setIsBgmMuted(sound.toggleBgmMute()))}
          {soundSwitch('pause-toggle-sfx-btn', tr(lang, { vi: 'Hiệu ứng', en: 'Effects' }), !isSfxMuted, () => setIsSfxMuted(sound.toggleSfxMute()))}
          {soundSwitch('pause-toggle-tips-btn', tr(lang, { vi: 'Mẹo chơi', en: 'Tips' }), tipsOn, toggleTips)}
        </div>

        {onSwitchNightRole && (
          <Button data-testid="pause-switch-night-role-btn" onClick={onSwitchNightRole} className="w-full">
            {t.switchToNightRole}
          </Button>
        )}

        <div>
          <span className={LABEL}>{m.view}</span>
          <div className="grid grid-cols-2 gap-2">
            <Button data-testid="pause-toggle-fpv-btn" title={t.firstPersonShort} aria-pressed={cameraPreset === 'first_person'} onClick={thenResume(handleToggleFirstPerson)}>
              {m.firstPerson}
            </Button>
            <Button data-testid="pause-toggle-tpv-btn" title={t.behindCamBtn} aria-pressed={cameraPreset === 'third_person'} onClick={thenResume(handleToggleThirdPerson)}>
              {m.behind}
            </Button>
            <Button data-testid="toggle-freelook-btn" title={t.freeLookTooltip} aria-pressed={is360Active} onClick={thenResume(() => handleToggleFreeLook(true))}>
              360°
            </Button>
            <Button data-testid="switch-camera-preset-btn" title={t.switchCamera} onClick={thenResume(() => setCameraPreset((prev) => getNextCameraPreset(prev)))}>
              {m.nextCamera}
            </Button>
          </div>
        </div>

        {/* Phase timers (local matches only) */}
        {gameMode !== 'online' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <span className="text-body font-bold">{t.phaseWaitTimersSec}</span>
              <span className="flex gap-2">
                {([-10, 15] as const).map((delta) => {
                  const label = `${m.thisTurn} ${delta > 0 ? '+' : ''}${delta}s`;
                  return (
                    <Button
                      key={delta}
                      data-testid={delta < 0 ? 'hud-timer-minus-10' : 'hud-timer-plus-15'}
                      aria-label={label}
                      title={label}
                      onClick={() => setTimerSeconds((v) => Math.max(0, Math.min(600, v + delta)))}
                      className="!px-2 !text-caption"
                    >
                      {delta > 0 ? `+${delta}` : delta}s
                    </Button>
                  );
                })}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {timerField('nightActionSec', t.nightLabel, 5, 180)}
              {timerField('dayDiscussSec', t.debateLabel, 10, 600)}
              {timerField('dayVoteSec', t.voteLabel, 10, 300)}
            </div>
          </div>
        )}

        <label className="flex items-center justify-between gap-3">
          <span className="text-body font-bold">{m.language}</span>
          <span className="relative block flex-1 max-w-[200px]">
            <select
              value={lang}
              onChange={(e) => handleChangeLanguage(e.target.value as Language)}
              className="w-full h-12 appearance-none bg-bg border-2 border-fg-muted rounded-cut pl-3 pr-9 text-base text-fg cursor-pointer"
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-accent" />
          </span>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <Button data-testid="open-onboarding-tour-btn" className="!px-2 whitespace-nowrap" onClick={thenResume(() => setShowOnboardingTour(true))}>
            <HelpCircle className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
            {m.tutorial}
          </Button>
          <Button data-testid="pause-open-rules-btn" className="!px-2 whitespace-nowrap" onClick={thenResume(() => setActiveDrawer('encyclopedia'))}>
            <BookOpen className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
            {m.rules}
          </Button>
        </div>

        {/* Keyboard shortcuts: folded, hidden on touch screens */}
        <details className="[@media(pointer:coarse)]:hidden">
          <summary className="min-h-[44px] flex items-center gap-1 text-body font-bold cursor-pointer">
            <ChevronRight className="w-5 h-5 [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
            {m.shortcuts}
          </summary>
          <p className="text-caption text-fg-muted">
            {tr(lang, {
              vi: 'Esc chơi tiếp · WASD đi · Chuột xoay · Shift chạy · Space nhảy · X ghế · V/B góc · N sổ tay · H thu gọn · M âm thanh',
              en: 'Esc resume · WASD walk · Drag look · Shift sprint · Space jump · X sit · V/B camera · N notebook · H collapse · M sound',
            })}
          </p>
        </details>

        {/* Hidden while the footer asks to confirm, so there is only one button per action */}
        <div className={`gap-2 pt-2 border-t-2 border-edge ${confirm ? 'hidden' : 'flex'}`}>
          {gameMode !== 'online' && (
            <Button variant="danger" data-testid="pause-restart-btn" onClick={() => setConfirm('restart')} className="flex-1">
              {m.restart}
            </Button>
          )}
          <Button variant="danger" data-testid="pause-leave-btn" onClick={() => setConfirm('leave')} className="flex-1">
            {m.leave}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
