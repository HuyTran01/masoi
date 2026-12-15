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
import { Camera, Compass, UserRound, View } from 'lucide-react';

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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(5, 8, 17, 0.88)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md md:max-w-3xl max-h-[92dvh] overflow-y-auto bg-[#0d1322] border-2 border-amber-600/50 rounded-2xl p-4 sm:p-5 text-center space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3 shadow-2xl"
          >
            <h3 className="md:col-span-2 text-xl sm:text-2xl font-black text-amber-200 tracking-wide">
              {t.pauseTitle}
            </h3>

            <div className="md:col-span-2 grid grid-cols-3 gap-2 bg-[#070a14] border border-slate-800 rounded-xl p-3">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.roundStat}
                </span>
                <span
                  className="text-lg font-black text-amber-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {round}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.aliveStat}
                </span>
                <span
                  className="text-lg font-black text-emerald-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {players.filter((p) => p.isAlive).length}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.eloStat}
                </span>
                <span
                  className="text-lg font-black text-sky-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {currentUser.elo}
                </span>
              </div>
            </div>

            {(() => {
              const card =
                'min-h-[48px] sm:min-h-[52px] rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-bold leading-tight text-center px-1 cursor-pointer transition-colors';
              const idle = 'bg-slate-900 border-slate-700 text-slate-200 hover:border-amber-400';
              const head = (vi: string, en: string) => (
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 text-left">
                  {tr(lang, { vi, en })}
                </div>
              );
              const onOff = (muted: boolean) =>
                muted ? tr(lang, { vi: 'Tắt', en: 'Off' }) : tr(lang, { vi: 'Bật', en: 'On' });
              return (
                <div className="space-y-3">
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
                        className={`${card} ${cameraPreset === 'first_person' ? 'bg-emerald-600 border-emerald-300 text-white' : idle}`}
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
                        className={`${card} ${cameraPreset === 'third_person' ? 'bg-amber-600 border-amber-300 text-white' : idle}`}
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
                        aria-pressed={freeLook360}
                        onClick={() => {
                          handleToggleFreeLook(true);
                          setShellState('playing');
                        }}
                        className={`${card} ${freeLook360 ? 'bg-sky-700 border-sky-300 text-white' : idle}`}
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
                        { id: 'open-onboarding-tour-btn', icon: '❓', label: tr(lang, { vi: 'Hướng dẫn', en: 'Guide' }), run: () => { setShowOnboardingTour(true); setShellState('playing'); } },
                        { id: 'pause-open-rules-btn', icon: '📖', label: tr(lang, { vi: 'Luật', en: 'Rules' }), run: () => { setActiveDrawer('encyclopedia'); setShellState('playing'); } },
                        { id: 'pause-open-leaderboard-btn', icon: '🏆', label: tr(lang, { vi: 'BXH', en: 'Ranks' }), run: () => { setActiveDrawer('leaderboard'); setShellState('playing'); } },
                        { id: 'pause-open-history-btn', icon: '📜', label: tr(lang, { vi: 'Lịch sử', en: 'History' }), run: () => { setActiveDrawer('history'); setShellState('playing'); } },
                      ].map((b) => (
                        <button key={b.id} type="button" data-testid={b.id} onClick={b.run} className={`${card} ${idle}`}>
                          <span aria-hidden>{b.icon}</span>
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
                        className={`${card} ${isBgmMuted ? 'bg-slate-900 border-slate-700 text-slate-400' : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'}`}
                      >
                        <span>🎵 {tr(lang, { vi: 'Nhạc nền', en: 'Music' })}</span>
                        <span className="text-[10px] opacity-80">{onOff(isBgmMuted)}</span>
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
                        className={`${card} ${isSfxMuted ? 'bg-slate-900 border-slate-700 text-slate-400' : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'}`}
                      >
                        <span>🔊 {tr(lang, { vi: 'Hiệu ứng', en: 'Effects' })}</span>
                        <span className="text-[10px] opacity-80">{onOff(isSfxMuted)}</span>
                      </button>
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Ngôn ngữ', 'Language')}
                    <select
                      value={lang}
                      onChange={(e) => handleChangeLanguage(e.target.value as Language)}
                      aria-label={lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
                      className="w-full min-h-[40px] py-2 bg-slate-900 border border-slate-700 text-xs font-bold rounded-xl px-3 text-amber-100 cursor-pointer"
                    >
                      <option value="vi">🇻🇳 Tiếng Việt</option>
                      <option value="en">🇬🇧 English</option>
                    </select>
                  </section>
                </div>
              );
            })()}

            <div className="space-y-3">

            <p className="hidden md:block text-[10px] text-slate-400 leading-snug">
              {tr(lang, {
                vi: 'WASD đi · Kéo chuột xoay · Shift chạy · Space nhảy · X về ghế · V/B góc nhìn · N sổ tay · H thu gọn · M âm thanh',
                en: 'WASD walk · Drag look · Shift sprint · Space jump · X sit · V/B camera · N notebook · H collapse · M sound',
              })}
            </p>

            {/* Phase Timers inside Pause Modal (Local AI Practice only) */}
            {gameMode !== 'online' && (
            <div className="bg-[#070a14] border border-slate-800 rounded-xl p-3 text-left space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
                  ⏱️ {t.phaseWaitTimersSec}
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
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-amber-400 text-[11px] font-mono font-bold text-amber-100 cursor-pointer"
                    >
                      {delta > 0 ? '+' : ''}
                      {delta}s
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">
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
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300 text-center"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">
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
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300 text-center"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">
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
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300 text-center"
                  />
                </div>
              </div>
            </div>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setShellState('playing')}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                {t.resumeBtn}<span className="hidden [@media(pointer:fine)]:inline"> [Esc / P]</span>
              </button>
              {gameMode !== 'online' && (
                <button
                  type="button"
                  onClick={() => handleStartMatch()}
                  className="w-full py-3 rounded-xl bg-rose-700 hover:bg-rose-600 text-white font-bold text-xs cursor-pointer"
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
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs cursor-pointer"
              >
                {t.backToTitleBtn}
              </button>
            </div>
            </div>
          </div>
        </div>
  );
}
