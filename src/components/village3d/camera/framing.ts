/** Caches `fitCameraToRing` for the current screen, seat count, map and preset. */
import { fitCameraToRing, ringCameraProfile, type CameraViewPreset, type RingFraming, type ScreenSafeArea } from '../../../game/fpvCamera';

const TITLE_POLAR = (18 * Math.PI) / 180;
const DRAMATIC_POLAR = (11 * Math.PI) / 180;
const OVERHEAD_POLAR = 1.12;

/** Notch / home-indicator insets beyond what the profile's HUD margins already cover. */
function readExtraInsets(): ScreenSafeArea {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const css = getComputedStyle(probe);
  const px = (v: string, covered: number) => Math.max(0, (parseFloat(v) || 0) - covered);
  const out = { top: px(css.paddingTop, 47), bottom: px(css.paddingBottom, 34), left: px(css.paddingLeft, 47), right: px(css.paddingRight, 47) };
  probe.remove();
  return out;
}

export function createRingFramer() {
  let key = '';
  let insetKey = '';
  let extra: ScreenSafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
  let framing: RingFraming = { dist: 16, lookY: 1.1, fov: 46, polar: 0.279 };

  return (p: {
    width: number;
    height: number;
    radius: number;
    seats: number;
    biome: string;
    preset: CameraViewPreset;
    title: boolean;
  }): { framing: RingFraming; changed: boolean } => {
    const kind = p.title ? 'title' : p.preset === 'overhead' || p.preset === 'dramatic' ? p.preset : 'ring';
    const next = `${p.width}|${p.height}|${p.radius}|${p.seats}|${p.biome}|${kind}`;
    if (next === key) return { framing, changed: false };
    key = next;
    if (insetKey !== `${p.width}x${p.height}`) {
      insetKey = `${p.width}x${p.height}`;
      extra = readExtraInsets();
    }
    const profile = ringCameraProfile(p.width, p.height);
    // Title menu: logo and buttons sit in a left column on landscape (kept symmetric, the camera looks at the
    // fire) and in a bottom block on portrait.
    const landscape = p.width >= p.height * 1.2;
    const side = kind === 'title' && landscape ? (p.height < 560 ? 0.31 : 0.29) * p.width : 0;
    const bottom = kind !== 'title' ? profile.safe.bottom : landscape ? (p.height < 560 ? 12 : 30) : 0.23 * p.height;
    const safe = {
      top: profile.safe.top + extra.top,
      bottom: bottom + extra.bottom,
      left: Math.max(profile.safe.left, side) + extra.left,
      right: Math.max(profile.safe.right, side) + extra.right,
    };
    const fit = fitCameraToRing({
      width: p.width,
      height: p.height,
      radius: p.radius,
      seats: p.seats,
      safe,
      fov: kind === 'dramatic' ? 42 : profile.fov,
      polar: kind === 'title' ? TITLE_POLAR : kind === 'dramatic' ? DRAMATIC_POLAR : kind === 'overhead' ? OVERHEAD_POLAR : profile.polar,
      topLimit: kind === 'overhead' ? safe.top : kind === 'title' ? (p.height < 560 ? 0.4 : 0.45) * p.height : profile.topLimit,
      maxDist: p.biome === 'son_doong' ? 31 : 48,
    });
    framing = kind === 'dramatic' ? { ...fit, dist: fit.dist * 0.85 } : kind === 'title' ? { ...fit, dist: fit.dist * 1.05 } : fit;
    return { framing, changed: true };
  };
}
