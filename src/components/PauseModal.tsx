import React from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { LobbyParticipant } from './RoomLobbyModal';
import { UserProfileData } from './SocialLoginModal';
import { CameraViewPreset, getNextCameraPreset } from '../game/fpvCamera';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimePlayerPose, RealtimeTimerConfig } from '../server/realtimeRooms';
import { DrawerTool, GameMode, Language, Player, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { sound } from '../utils/sound';
import { tr } from '../utils/tr';
import { ChevronDown, Keyboard, BookOpen, Camera, Compass, HelpCircle, History, Music, Timer, Trophy, UserRound, View, Volume2, VolumeX } from 'lucide-react';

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
  players: Player[];
  remotePlayerPosesRef: RefObject<Record<string, RealtimePlayerPose>>;
  resetMatchUiState: () => void;
  roomId: string;
  round: number;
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
  players,
  remotePlayerPosesRef,
  resetMatchUiState,
  roomId,
  round,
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
  t,
}: PauseModalProps) {
  return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.pauseTitle}
          onClick={() => setShellState('playing')}
          onKeyDown={(e) => {
            // keep Tab inside the dialog: wrap around at both ends
            if (e.key !== 'Tab') return;
            const items = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>('button, select, input, [href], [tabindex]:not([tabindex="-1"])')
            ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
            if (items.length === 0) return;
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (e.shiftKey && (active === first || !e.currentTarget.contains(active))) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && (active === last || !e.currentTarget.contains(active))) {
              e.preventDefault();
              first.focus();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 [@media(max-height:500px)]:p-1.5 pointer-events-auto"
          style={{ backgroundColor: 'rgba(12, 8, 5, 0.88)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md md:max-w-3xl [@media(max-height:500px)]:max-w-5xl max-h-[92dvh] [@media(max-height:500px)]:max-h-[98dvh] flex flex-col bg-wood-900 border border-wood-border rounded-2xl text-center shadow-2xl overflow-hidden"
          >
            {/* Scrolling body; the actions below sit OUTSIDE it so nothing is ever covered by them. */}
            <div
              className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 [@media(max-height:500px)]:p-2 space-y-3 md:space-y-0 md:grid md:grid-cols-2 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:min-[640px]:grid-cols-3 [@media(max-height:500px)]:space-y-0 md:gap-3 [@media(max-height:500px)]:gap-2"
              // Scroll cue: shadows appear at an edge only while more content is hidden there (background-attachment: local trick).
              style={{
                background:
                  'linear-gradient(var(--color-wood-900) 30%, transparent) top / 100% 36px no-repeat local, linear-gradient(transparent, var(--color-wood-900) 70%) bottom / 100% 36px no-repeat local, radial-gradient(farthest-side at 50% 0, rgba(0,0,0,.65), transparent) top / 100% 12px no-repeat scroll, radial-gradient(farthest-side at 50% 100%, rgba(0,0,0,.65), transparent) bottom / 100% 12px no-repeat scroll',
              }}
            >
            <h3 className="md:col-span-2 [@media(max-height:500px)]:sr-only text-xl sm:text-2xl font-bold text-parchment-100 tracking-wide">
              {t.pauseTitle}
            </h3>

            <div className="md:col-span-2 [@media(max-height:500px)]:col-span-full grid grid-cols-3 gap-2 bg-wood-950 border border-wood-border rounded-xl p-3 [@media(max-height:500px)]:p-1.5">
              <div>
                <span className="text-xs font-bold uppercase text-parchment-200 block">
                  {t.roundStat}
                </span>
                <span
                  className="text-lg font-bold text-gold-400 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {round}
                </span>
              </div>
              <div>
                <span className="text-xs font-bold uppercase text-parchment-200 block">
                  {t.aliveStat}
                </span>
                <span
                  className="text-lg font-bold text-forest-500 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {players.filter((p) => p.isAlive).length}
                </span>
              </div>
              <div>
                <span className="text-xs font-bold uppercase text-parchment-200 block">
                  {t.eloStat}
                </span>
                <span
                  className="text-lg font-bold text-spirit-400 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {currentUser.elo}
                </span>
              </div>
            </div>

            {(() => {
              const card =
                'min-h-[48px] sm:min-h-[52px] rounded-xl border flex flex-col items-center justify-center gap-1 text-xs font-bold leading-tight text-center px-1 cursor-pointer transition-colors';
              const is360Active = freeLook360 || (cameraPreset !== 'first_person' && cameraPreset !== 'third_person');
              const ACTIVE = 'bg-gold-400/15 border-wood-border-active text-gold-400';
              const idle = 'bg-wood-900 border-wood-border text-parchment-100 hover:border-wood-border-active';
              const head = (vi: string, en: string) => (
                <div className="text-xs font-extrabold uppercase tracking-wider text-parchment-200 text-left">
                  {tr(lang, { vi, en })}
                </div>
              );
              const onOff = (muted: boolean) =>
                muted ? tr(lang, { vi: 'Tắt', en: 'Off' }) : tr(lang, { vi: 'Bật', en: 'On' });
              return (
                <div className="space-y-3 [@media(max-height:500px)]:contents">
                  <section className="space-y-1.5">
                    {head('Góc nhìn', 'View')}
                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        data-testid="pause-toggle-fpv-btn"
                        title={t.firstPersonShort}
                        aria-pressed={cameraPreset === 'first_person'}
                        onClick={() => {
                          handleToggleFirstPerson();
                          setShellState('playing');
                        }}
                        className={`${card} ${cameraPreset === 'first_person' ? ACTIVE : idle}`}
                      >
                        <View className="w-4 h-4" />
                        <span>{tr(lang, { vi: 'Góc 1', en: 'First' })}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="pause-toggle-tpv-btn"
                        title={t.behindCamBtn}
                        aria-pressed={cameraPreset === 'third_person'}
                        onClick={() => {
                          handleToggleThirdPerson();
                          setShellState('playing');
                        }}
                        className={`${card} ${cameraPreset === 'third_person' ? ACTIVE : idle}`}
                      >
                        <UserRound className="w-4 h-4" />
                        <span>{tr(lang, { vi: 'Sau lưng', en: 'Behind' })}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="switch-camera-preset-btn"
                        title={t.switchCamera}
                        onClick={() => {
                          setCameraPreset((prev) => getNextCameraPreset(prev));
                          setShellState('playing');
                        }}
                        className={`${card} ${idle}`}
                      >
                        <Camera className="w-4 h-4" />
                        <span>{tr(lang, { vi: 'Đổi cam', en: 'Camera' })}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="toggle-freelook-btn"
                        title={t.freeLookTooltip}
                        aria-pressed={is360Active}
                        onClick={() => {
                          handleToggleFreeLook(true);
                          setShellState('playing');
                        }}
                        className={`${card} ${is360Active ? ACTIVE : idle}`}
                      >
                        <Compass className="w-4 h-4" />
                        <span>360°</span>
                      </button>
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Công cụ', 'Tools')}
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { id: 'open-onboarding-tour-btn', Icon: HelpCircle, label: tr(lang, { vi: 'Hướng dẫn', en: 'Guide' }), run: () => { setShowOnboardingTour(true); setShellState('playing'); } },
                        { id: 'pause-open-rules-btn', Icon: BookOpen, label: tr(lang, { vi: 'Luật', en: 'Rules' }), run: () => { setActiveDrawer('encyclopedia'); setShellState('playing'); } },
                        { id: 'pause-open-leaderboard-btn', Icon: Trophy, label: tr(lang, { vi: 'BXH', en: 'Ranks' }), run: () => { setActiveDrawer('leaderboard'); setShellState('playing'); } },
                        { id: 'pause-open-history-btn', Icon: History, label: tr(lang, { vi: 'Lịch sử', en: 'History' }), run: () => { setActiveDrawer('history'); setShellState('playing'); } },
                      ].map((b) => (
                        <button key={b.id} type="button" data-testid={b.id} onClick={b.run} className={`${card} ${idle}`}>
                          <b.Icon className="w-4 h-4" aria-hidden />
                          <span>{b.label}</span>
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Âm thanh', 'Sound')}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="pause-toggle-bgm-btn"
                        title={t.bgmToggleLabel}
                        aria-pressed={isBgmMuted}
                        onClick={() => {
                          const m = sound.toggleBgmMute();
                          setIsBgmMuted(m);
                        }}
                        className={`${card} ${isBgmMuted ? 'bg-wood-900 border-wood-border text-parchment-200' : 'bg-forest-500/15 border-forest-500/50 text-parchment-100'}`}
                      >
                        <span className="inline-flex items-center gap-1"><Music className="w-4 h-4" aria-hidden />{tr(lang, { vi: 'Nhạc nền', en: 'Music' })}</span>
                        <span className="text-xs opacity-80">{onOff(isBgmMuted)}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="pause-toggle-sfx-btn"
                        title={t.sfxToggleLabel}
                        aria-pressed={isSfxMuted}
                        onClick={() => {
                          const m = sound.toggleSfxMute();
                          setIsSfxMuted(m);
                        }}
                        className={`${card} ${isSfxMuted ? 'bg-wood-900 border-wood-border text-parchment-200' : 'bg-forest-500/15 border-forest-500/50 text-parchment-100'}`}
                      >
                        <span className="inline-flex items-center gap-1">{isSfxMuted ? <VolumeX className="w-4 h-4" aria-hidden /> : <Volume2 className="w-4 h-4" aria-hidden />}{tr(lang, { vi: 'Hiệu ứng', en: 'Effects' })}</span>
                        <span className="text-xs opacity-80">{onOff(isSfxMuted)}</span>
                      </button>
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Ngôn ngữ', 'Language')}
                    <select
                      value={lang}
                      onChange={(e) => handleChangeLanguage(e.target.value as Language)}
                      aria-label={lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
                      className="w-full min-h-[44px] sm:min-h-[40px] py-2 bg-wood-900 border border-wood-border text-xs font-bold rounded-xl pl-3 pr-8 text-parchment-100 cursor-pointer"
                    >
                      <option value="vi">🇻🇳 Tiếng Việt</option>
                      <option value="en">🇬🇧 English</option>
                    </select>
                  </section>
                </div>
              );
            })()}

            <div className="space-y-3 [@media(max-height:500px)]:contents">

            <details className="group hidden md:block [@media(max-height:500px)]:!hidden w-full rounded-xl border border-wood-border bg-wood-900/60 px-3 text-xs text-parchment-200 leading-snug">
              <summary className="cursor-pointer select-none flex items-center gap-1.5 min-h-[36px] list-none [&::-webkit-details-marker]:hidden">
                <Keyboard className="w-3.5 h-3.5" aria-hidden />
                <span className="flex-1">{tr(lang, { vi: 'Phím tắt', en: 'Shortcuts' })}</span>
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="pb-2">
                {tr(lang, {
                  vi: 'WASD đi · Chuột xoay · Shift chạy · Space nhảy · X ghế · V/B góc · N sổ tay · H thu gọn · M âm thanh',
                  en: 'WASD walk · Drag look · Shift sprint · Space jump · X sit · V/B camera · N notebook · H collapse · M sound',
                })}
              </p>
            </details>

            {/* Phase Timers inside Pause Modal (Local AI Practice only) */}
            {gameMode !== 'online' && (
            <div className="bg-wood-950 border border-wood-border rounded-xl p-3 [@media(max-height:500px)]:p-2 text-left space-y-2 [@media(max-height:500px)]:col-span-full [@media(max-height:500px)]:min-[640px]:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wider text-gold-400 inline-flex items-center gap-1.5">
                  <Timer className="w-4 h-4" aria-hidden />{t.phaseWaitTimersSec}
                </div>
                <div className="flex items-center gap-1.5">
                  {([-10, 15] as const).map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      data-testid={delta < 0 ? 'hud-timer-minus-10' : 'hud-timer-plus-15'}
                      title={`${lang === 'vi' ? 'Thời gian lượt hiện tại' : 'Current phase time'} ${delta > 0 ? '+' : ''}${delta}s`}
                      aria-label={`${lang === 'vi' ? 'Thời gian lượt hiện tại' : 'Current phase time'} ${delta > 0 ? '+' : ''}${delta}s`}
                      onClick={() => setTimerSeconds((v) => Math.max(0, Math.min(600, v + delta)))}
                      className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-wood-900 border border-wood-border hover:border-wood-border-active text-xs font-mono font-bold text-parchment-100 cursor-pointer"
                    >
                      {delta > 0 ? '+' : ''}
                      {delta}s
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs text-parchment-200 block mb-0.5">
                    {t.nightLabel}
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    aria-label={`${t.phaseWaitTimersSec}: ${t.nightLabel}`}
                    value={pauseTimerDraft.nightActionSec}
                    onChange={(e) =>
                      setPauseTimerDraft((prev) => ({ ...prev, nightActionSec: e.target.value }))
                    }
                    onBlur={() => commitPauseTimerField('nightActionSec', 5, 180)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPauseTimerField('nightActionSec', 5, 180);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-wood-900 border border-wood-border rounded-lg px-2 py-1 text-xs font-mono font-bold text-gold-400 text-center"
                  />
                </div>
                <div>
                  <label className="text-xs text-parchment-200 block mb-0.5">
                    {t.debateLabel}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={600}
                    aria-label={`${t.phaseWaitTimersSec}: ${t.debateLabel}`}
                    value={pauseTimerDraft.dayDiscussSec}
                    onChange={(e) =>
                      setPauseTimerDraft((prev) => ({ ...prev, dayDiscussSec: e.target.value }))
                    }
                    onBlur={() => commitPauseTimerField('dayDiscussSec', 10, 600)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPauseTimerField('dayDiscussSec', 10, 600);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-wood-900 border border-wood-border rounded-lg px-2 py-1 text-xs font-mono font-bold text-gold-400 text-center"
                  />
                </div>
                <div>
                  <label className="text-xs text-parchment-200 block mb-0.5">
                    {t.voteLabel}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    aria-label={`${t.phaseWaitTimersSec}: ${t.voteLabel}`}
                    value={pauseTimerDraft.dayVoteSec}
                    onChange={(e) =>
                      setPauseTimerDraft((prev) => ({ ...prev, dayVoteSec: e.target.value }))
                    }
                    onBlur={() => commitPauseTimerField('dayVoteSec', 10, 300)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPauseTimerField('dayVoteSec', 10, 300);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-wood-900 border border-wood-border rounded-lg px-2 py-1 text-xs font-mono font-bold text-gold-400 text-center"
                  />
                </div>
              </div>
            </div>
            )}

            </div>
            </div>
            <div className="shrink-0 grid grid-cols-2 [@media(max-height:500px)]:grid-cols-3 gap-2 px-4 sm:px-5 py-3 [@media(max-height:500px)]:py-1.5 border-t border-wood-border [&>*:first-child]:col-span-2 [@media(max-height:500px)]:[&>*:first-child]:col-span-1 [&>*:last-child:nth-child(2)]:col-span-2 [@media(max-height:500px)]:[&>*:last-child:nth-child(2)]:col-span-2">
              <button
                type="button"
                onClick={() => setShellState('playing')}
                data-cta
                className="w-full min-h-[44px] [@media(max-height:500px)]:min-h-[36px] py-3 [@media(max-height:500px)]:py-1.5 rounded-xl bg-ember-600 hover:bg-ember-500 text-parchment-100 font-bold text-sm cursor-pointer"
              >
                {t.resumeBtn}<span className="hidden [@media(pointer:fine)]:inline"> [Esc]</span>
              </button>
              {gameMode !== 'online' && (
                <button
                  type="button"
                  onClick={() => handleStartMatch(undefined, undefined, undefined, undefined, undefined, undefined, undefined, true)} // true = reveal the new role card like a fresh start
                  data-cta
                  className="w-full min-h-[44px] [@media(max-height:500px)]:min-h-[36px] py-3 [@media(max-height:500px)]:py-1.5 rounded-xl bg-transparent border border-blood-500/70 hover:bg-blood-500/15 text-blood-500 font-semibold text-sm cursor-pointer"
                >
                  {t.restartMatchBtn}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (gameMode === 'online' && roomId) {
                    realtimeClient.leaveRoom(roomId, currentUser.id);
                    setActiveOnlineRoomCode(null);
                    remotePlayerPosesRef.current = {};
                    setOnlineMatchView(null);
                  }
                  resetMatchUiState();
                  setLobbyResetKey((k) => k + 1);
                  setShellState('title');
                }}
                className="w-full min-h-[44px] [@media(max-height:500px)]:min-h-[36px] py-2.5 [@media(max-height:500px)]:py-1.5 rounded-xl bg-wood-800 hover:bg-wood-700 text-parchment-200 font-semibold text-sm cursor-pointer"
              >
                {t.backToTitleBtn}
              </button>
            </div>
          </div>
        </div>
  );
}
