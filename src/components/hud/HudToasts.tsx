import { Camera, Ghost, View } from 'lucide-react';
import type { GMAnnouncementData } from '../../game/autoGM';
import type { CameraViewPreset } from '../../game/fpvCamera';
import { ROLES } from '../../game/roles';
import type { Language, NightDeathCinematicState, Phase, Player, PropType, RoleId } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import type { UseOnlineVoiceResult } from '../../utils/useOnlineVoice';

interface HudToastsProps {
  lang: Language;
  t: UITranslationSchema;
  shellState: string;
  phase: Phase;
  me: Player;
  actionWarningToast: string | null;
  nightDeathCinematic: NightDeathCinematicState | null;
  gmAnnouncement: GMAnnouncementData | null;
  onlineVoice: UseOnlineVoiceResult;
  activePropTool: PropType | null;
  setActivePropTool: (tool: PropType | null) => void;
  cameraModeToast: string | null;
  isNightBlindfolded: boolean;
  roleCalloutToast: { roleId: RoleId; quote: string } | null;
  showMyRoleModal: boolean;
  isDirectLookCam: boolean;
  cameraPreset: CameraViewPreset;
}

export function HudToasts({
  lang,
  t,
  shellState,
  phase,
  me,
  actionWarningToast,
  nightDeathCinematic,
  gmAnnouncement,
  onlineVoice,
  activePropTool,
  setActivePropTool,
  cameraModeToast,
  isNightBlindfolded,
  roleCalloutToast,
  showMyRoleModal,
  isDirectLookCam,
  cameraPreset,
}: HudToastsProps) {
  return (
    <>
      {/* Non-blocking Action Warning Toast (e.g. Bodyguard repeat target / Cupid incomplete) */}
      {actionWarningToast && !nightDeathCinematic && !gmAnnouncement && (
        <div
          data-testid="action-warning-toast"
          role="alert"
          className="pointer-events-none px-3 py-1 rounded-full bg-[#4a1814]/95 border border-[#f87171] text-[10px] sm:text-[11px] font-extrabold text-[#fee2e2] shadow-xl max-w-[92vw] text-center"
        >
          {actionWarningToast}
        </div>
      )}

      {shellState === 'playing' && onlineVoice.audioBlocked && (
        <button
          type="button"
          data-testid="voice-unlock-audio-btn"
          onClick={onlineVoice.unlockAudio}
          className="pointer-events-auto px-3 py-1 rounded-full bg-amber-500 hover:bg-amber-400 border border-amber-200 text-slate-950 text-[11px] font-extrabold shadow-xl cursor-pointer"
        >
          {lang === 'vi' ? '🔊 Chạm để nghe' : '🔊 Tap to hear'}
        </button>
      )}

      {/* Non-blocking Floating Armed Prop Pill (BUG-01) */}
      {activePropTool &&
        me.isAlive &&
        phase !== 'night' &&
        !nightDeathCinematic &&
        !gmAnnouncement && (
          <div
            data-testid="armed-prop-pill"
            className="pointer-events-none flex items-center justify-center max-w-[94vw]"
          >
            <div className="px-2.5 py-1 rounded-full bg-[#381d0c]/95 border border-[#f59e0b] text-[10px] sm:text-[11px] font-extrabold text-[#fef3c7] shadow-xl flex items-center gap-2">
              <span className="truncate">
                {t.holdingPropBanner(t.propButtons[activePropTool])}
              </span>
              <button
                type="button"
                data-testid="cancel-armed-prop-btn"
                onClick={() => setActivePropTool(null)}
                className="pointer-events-auto px-2 py-0.5 rounded-full bg-[#7c2d12] hover:bg-[#9a3412] border border-[#fdba74]/70 text-[#ffedd5] text-[10px] font-black cursor-pointer shrink-0"
              >
                × {t.dropPropBtn}
                <span className="hidden sm:inline"> / Esc</span>
              </button>
            </div>
          </div>
        )}

      {/* Camera Mode Cycle Toast Pill */}
      {cameraModeToast && !isNightBlindfolded && !nightDeathCinematic && !gmAnnouncement && (
        <div
          data-testid="camera-mode-toast"
          aria-live="polite"
          className="pointer-events-none px-3 py-1 rounded-full bg-[#1a110a]/92 border border-[#e89c3e]/75 text-[11px] font-extrabold text-[#fde7c3] shadow-lg flex items-center gap-1.5"
        >
          <Camera className="w-3.5 h-3.5 text-[#f5b82e]" />
          <span>{cameraModeToast}</span>
        </div>
      )}

      {/* Non-blocking Role Callout Audio/Quote Toast Pill */}
      {roleCalloutToast && !nightDeathCinematic && !gmAnnouncement && !showMyRoleModal && !isNightBlindfolded && (
        <div
          data-testid="role-callout-toast"
          aria-live="polite"
          className="pointer-events-none px-3 py-1.5 rounded-2xl bg-[#1a110a]/92 border border-[#e89c3e]/75 text-[10px] sm:text-[11px] font-bold text-[#fde7c3] shadow-lg max-w-[92vw] sm:max-w-md flex items-start gap-1.5"
        >
          <span className="text-[#f5b82e] font-extrabold shrink-0">
            {ROLES[roleCalloutToast.roleId].name[lang]}:
          </span>
          <span className="line-clamp-2">{roleCalloutToast.quote}</span>
        </div>
      )}

      {/* Ghost Soul Free-Flight Banner when User is Dead (merged into direct-look banner when in FPV/TPV) */}
      {!me.isAlive && !isDirectLookCam && !nightDeathCinematic && (
        <div
          data-testid="ghost-locked-banner"
          className="pointer-events-none px-2.5 py-0.5 rounded-full bg-cyan-950/95 border border-cyan-400/60 text-[10px] font-bold text-cyan-200 flex items-center gap-1.5 shadow-lg max-w-[94vw]"
        >
          <span className="truncate">{t.ghostFloatingBadge}</span>
        </div>
      )}

      {/* Direct-Look (First-Person or Behind-the-Back) Active Status Pill */}
      {isDirectLookCam && !isNightBlindfolded && !nightDeathCinematic && (
        <div
          data-testid="fpv-active-banner"
          className={`pointer-events-none px-2.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-lg max-w-[94vw] whitespace-nowrap border ${
            !me.isAlive
              ? 'bg-cyan-950/95 border-cyan-400/60 text-cyan-200'
              : 'bg-emerald-950/95 border-emerald-400/60 text-emerald-200'
          }`}
        >
          {!me.isAlive ? (
            <Ghost className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          ) : (
            <View className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
          <span className="truncate">
            {!me.isAlive
              ? t.ghostFloatingBadge
              : cameraPreset === 'third_person'
              ? t.behindCamShort
              : t.fpvShort}
          </span>
        </div>
      )}
    </>
  );
}
