import React from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { LobbyParticipant } from './RoomLobbyModal';
import { CAMERA_VIEWS, CameraViewPreset, isDirectLookCameraPreset } from '../game/fpvCamera';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimeTimerConfig } from '../server/realtimeRooms';
import { DrawerTool, GameMode, Language, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { sound } from '../utils/sound';
import { tr } from '../utils/tr';
import { MENU_TEXT } from '../utils/i18nMenu';
import { Check, ChevronDown, ChevronRight, BookOpen, Copy, HelpCircle, Mail, Mouse } from 'lucide-react';
import { lazyPanel } from './lazyPanel';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';
import { useSecondsLeft, type Countdown } from './ui/countdown';

const FeedbackSheet = lazyPanel(() => import('./FeedbackSheet').then((m) => m.FeedbackSheet));

export interface PauseModalProps {
  cameraPreset: CameraViewPreset;
  commitPauseTimerField: (field: 'nightActionSec' | 'dayDiscussSec' | 'dayVoteSec', min: number, max: number) => void;
  /** No WebGL: no camera, so no view buttons. */
  flatVillage: boolean;
  gameMode: GameMode;
  handleChangeLanguage: (nextLang: Language) => void;
  handleStartMatch: (customCount?: number | undefined, forcedRole?: "random" | RoleId | undefined, modeOverride?: GameMode | undefined, customRoomId?: string | undefined, customParticipants?: LobbyParticipant[] | undefined, serverMatchRoles?: Record<string, RoleId> | undefined, serverTimerConfig?: RealtimeTimerConfig | undefined, autoOpenRoleCard?: boolean, initialMatchView?: OnlinePlayerMatchView | undefined, initialServerNow?: number | undefined, initialChatMessages?: RealtimeChatMessage[] | undefined) => void;
  chooseCamera: (view: CameraViewPreset) => void;
  lockMouseLook: () => void;
  isBgmMuted: boolean;
  isSfxMuted: boolean;
  lang: Language;
  leaveMatch: () => void;
  pauseTimerDraft: { nightActionSec: string; dayDiscussSec: string; dayVoteSec: string; };
  /** Leaving drops the Solo snapshot, so a reload does not offer the abandoned match again. */
  clearSavedMatch: () => void;
  setActiveDrawer: Dispatch<SetStateAction<DrawerTool>>;
  setIsBgmMuted: Dispatch<SetStateAction<boolean>>;
  setIsSfxMuted: Dispatch<SetStateAction<boolean>>;
  setPauseTimerDraft: Dispatch<SetStateAction<{ nightActionSec: string; dayDiscussSec: string; dayVoteSec: string; }>>;
  setShellState: Dispatch<SetStateAction<"gameover" | "gm_host" | "gm_player" | "paused" | "playing" | "title">>;
  setShowOnboardingTour: Dispatch<SetStateAction<boolean>>;
  setTimerSeconds: Dispatch<SetStateAction<number>>;
  /** Seconds left in this turn: the sheet covers the clock, so -10s / +15s show their effect here. */
  countdown: Countdown;
  /** Solo, random role that sleeps tonight: restart with a role that wakes. */
  onSwitchNightRole?: () => void;
  t: UITranslationSchema;
  /** Online: the code a dropped friend needs to come back. */
  roomCode?: string | null;
}

export function PauseModal({
  cameraPreset,
  commitPauseTimerField,
  flatVillage,
  gameMode,
  handleChangeLanguage,
  handleStartMatch,
  chooseCamera,
  lockMouseLook,
  isBgmMuted,
  isSfxMuted,
  lang,
  leaveMatch,
  pauseTimerDraft,
  clearSavedMatch,
  setActiveDrawer,
  setIsBgmMuted,
  setIsSfxMuted,
  setPauseTimerDraft,
  setShellState,
  setShowOnboardingTour,
  setTimerSeconds,
  onSwitchNightRole,
  t,
  roomCode,
  countdown,
}: PauseModalProps) {
  const secondsLeft = useSecondsLeft(countdown);
  const [copied, setCopied] = React.useState(false);
  const m = MENU_TEXT[lang];
  const [confirm, setConfirm] = React.useState<'restart' | 'leave' | null>(null);
  const [feedback, setFeedback] = React.useState(false);
  const resume = () => setShellState('playing');
  const thenResume = (action: () => void) => () => {
    action();
    resume();
  };
  const leave = () => {
    if (gameMode === 'ai_practice') clearSavedMatch();
    leaveMatch();
  };
  const canLockMouse = window.matchMedia('(pointer: fine)').matches && 'requestPointerLock' in Element.prototype;
  const LABEL = 'block text-body font-bold mb-1';
  const HELP = '!flex-col !gap-0.5 !px-1 !py-1 !text-caption leading-tight';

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

  // In place of the pause sheet, not over it: the Solo match stays paused while the player writes.
  if (feedback) {
    return (
      <React.Suspense fallback={null}>
        <FeedbackSheet lang={lang} where={gameMode === 'online' ? 'online' : 'solo'} onClose={() => setFeedback(false)} />
      </React.Suspense>
    );
  }

  return (
    <Sheet
      title={gameMode === 'online' ? t.settings : t.pauseTitle}
      closeLabel={m.close}
      onClose={resume}
      data-testid="pause-modal"
      footer={
        confirm ? (
          <div className="flex flex-wrap items-center justify-end gap-2" role="alert">
            {/* the Online consequence needs the whole width; its buttons go under it */}
            <span className={`text-body font-bold ${confirm === 'leave' && gameMode === 'online' ? 'basis-full' : 'flex-1'}`}>
              {confirm === 'restart' ? m.restartAsk : gameMode === 'online' ? m.leaveAskOnline : m.leaveAsk}
            </span>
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
      {roomCode && (
        <Button data-testid="pause-room-code" onClick={() => void navigator.clipboard?.writeText(roomCode).then(() => setCopied(true), () => {})} className="w-full mb-2">
          {lang === 'vi' ? 'Mã phòng' : 'Room code'} <b className="tabular-nums tracking-widest select-all">{roomCode}</b>
          {copied ? <Check className="w-5 h-5" aria-label={lang === 'vi' ? 'Đã chép' : 'Copied'} /> : <Copy className="w-5 h-5" aria-hidden />}
        </Button>
      )}
      <div className="space-y-3">
        {gameMode === 'online' && <p className="text-body text-danger font-bold">{m.stillRunning}</p>}

        <div className="grid grid-cols-2 gap-6">
          {soundSwitch('pause-toggle-bgm-btn', tr(lang, { vi: 'Nhạc nền', en: 'Music' }), !isBgmMuted, () => setIsBgmMuted(sound.toggleBgmMute()))}
          {soundSwitch('pause-toggle-sfx-btn', tr(lang, { vi: 'Hiệu ứng', en: 'Effects' }), !isSfxMuted, () => setIsSfxMuted(sound.toggleSfxMute()))}
        </div>

        {onSwitchNightRole && (
          <Button data-testid="pause-switch-night-role-btn" onClick={onSwitchNightRole} className="w-full">
            {t.switchToNightRole}
          </Button>
        )}

        {!flatVillage && (
          <div>
            <span className={LABEL}>{m.view}</span>
            <div className="grid grid-cols-2 gap-2">
              {CAMERA_VIEWS.map((view) => {
                const on = cameraPreset === view;
                // pressing the lit first-person or behind view again takes the mouse
                const locks = on && canLockMouse && isDirectLookCameraPreset(view);
                return (
                  <Button
                    key={view}
                    data-testid={`pause-view-${view}`}
                    // the lit one carries a tick: less padding, so its name stays on one line on a small phone
                    className="!px-1 !gap-1 whitespace-nowrap tracking-tight"
                    aria-pressed={on}
                    title={locks ? m.lockMouse : undefined}
                    onClick={thenResume(locks ? lockMouseLook : () => chooseCamera(view))}
                  >
                    {m.views[view]}
                    {locks && <Mouse className="w-4 h-4 shrink-0" aria-hidden />}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {/* Phase timers (local matches only) */}
        {gameMode !== 'online' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <span className="text-body font-bold">{t.phaseWaitTimersSec}</span>
              <span className="flex items-center gap-2">
                <span data-testid="pause-seconds-left" aria-live="polite" className="text-body font-bold tabular-nums text-accent">{secondsLeft}s</span>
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

        {/* One row, icon over word: a row of its own for feedback pushed Leave off a phone screen. */}
        <div className="grid grid-cols-3 gap-2">
          <Button data-testid="open-onboarding-tour-btn" className={HELP} onClick={thenResume(() => setShowOnboardingTour(true))}>
            <HelpCircle className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
            {m.tutorial}
          </Button>
          <Button data-testid="pause-open-rules-btn" className={HELP} onClick={thenResume(() => setActiveDrawer('encyclopedia'))}>
            <BookOpen className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
            {m.rules}
          </Button>
          <Button data-testid="pause-feedback-btn" className={HELP} onClick={() => setFeedback(true)}>
            <Mail className="w-5 h-5 shrink-0" strokeWidth={2.5} aria-hidden />
            {m.feedback}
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
              vi: 'Esc chơi tiếp · WASD đi · Chuột xoay · Shift chạy · Space nhảy · X ghế · B đổi góc · N sổ tay · H thu gọn · M âm thanh · Bấm lại Mắt mình / Sau lưng: khóa chuột',
              en: 'Esc resume · WASD walk · Drag look · Shift sprint · Space jump · X sit · B camera · N notebook · H collapse · M sound · Press First person / Behind again: mouse look',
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
