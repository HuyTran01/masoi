import { Camera, Ghost, Volume2, View, X } from 'lucide-react';
import type { GMAnnouncementData } from '../../game/autoGM';
import type { CameraViewPreset } from '../../game/fpvCamera';
import type { Language, NightDeathCinematicState, Phase, Player, PropType } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { HUD } from '../../utils/i18nHud';
import type { UseOnlineVoiceResult } from '../../utils/useOnlineVoice';
import { Button } from '../ui/Button';
import { Fade } from './Fade';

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
  isDirectLookCam: boolean;
  cameraPreset: CameraViewPreset;
}

const toast = 'ui-panel !bg-none flex items-center gap-2 max-w-[360px] px-3 py-1 text-body font-semibold leading-snug';

/** Short-lived notes under the board. What to do is the board's job, never repeated here. */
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
  isDirectLookCam,
  cameraPreset,
}: HudToastsProps) {
  const covered = Boolean(nightDeathCinematic || gmAnnouncement);
  return (
    <>
      <Fade>
        {actionWarningToast && !covered && (
          <div data-testid="action-warning-toast" role="alert" className={`${toast} !border-danger`}>
            {actionWarningToast}
          </div>
        )}
      </Fade>

      {shellState === 'playing' && onlineVoice.audioBlocked && (
        <Button data-testid="voice-unlock-audio-btn" onClick={onlineVoice.unlockAudio} className="pointer-events-auto">
          <Volume2 className="w-5 h-5" aria-hidden />
          {lang === 'vi' ? 'Chạm để nghe' : 'Tap to hear'}
        </Button>
      )}

      {activePropTool && me.isAlive && phase !== 'night' && !covered && (
        <div data-testid="armed-prop-pill" className="pointer-events-auto">
          <Button data-testid="cancel-armed-prop-btn" onClick={() => setActivePropTool(null)}>
            <X className="w-5 h-5" aria-hidden />
            {HUD[lang].stowProp}: {t.propButtons[activePropTool].replace(/^[^\p{L}]+/u, '')}
          </Button>
        </div>
      )}

      <Fade>
        {cameraModeToast && !isNightBlindfolded && !covered && (
          <div data-testid="camera-mode-toast" aria-live="polite" className={toast}>
            <Camera className="w-4 h-4 text-accent" aria-hidden />
            <span>{cameraModeToast}</span>
          </div>
        )}
      </Fade>

      {/* Persistent reminder that the camera is in a direct-look mode (V / Pause to leave). */}
      {isDirectLookCam && !cameraModeToast && !isNightBlindfolded && !nightDeathCinematic && (
        <div data-testid="fpv-active-banner" className={`${toast} !text-caption whitespace-nowrap`}>
          {me.isAlive ? <View className="w-4 h-4 text-accent" aria-hidden /> : <Ghost className="w-4 h-4 text-calm" aria-hidden />}
          <span>{cameraPreset === 'third_person' ? t.behindCamShort : t.fpvShort}</span>
        </div>
      )}
    </>
  );
}
