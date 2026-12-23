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

const NO_COVER = { top: 0, bottom: 0 };

/**
 * What the HUD covers beyond the profile's margins: the vote board (`vote-prints`) hung over the sky, or the
 * rows of seats a big village gets on a phone (stacked when upright, a row of their own when sideways).
 */
export function createCoverReader() {
  let readAt = 0;
  let cover = NO_COVER;
  return (voting: boolean, now: number, height: number) => {
    if (now - readAt > 250) {
      readAt = now;
      const phone = window.innerWidth < window.innerHeight * 0.8 || window.innerHeight <= 500;
      if (voting && !phone) {
        // the desktop's hung prints; on a phone the vote sits in the dock rows below
        const board = document.querySelector('[data-testid="vote-prints"]:not([data-tour-id])')?.getBoundingClientRect();
        const dock = document.querySelector('[data-tour-id="bottom-dock"]')?.getBoundingClientRect();
        cover = board ? { top: Math.round(board.bottom), bottom: dock ? Math.round(height - dock.top) : 0 } : NO_COVER;
      } else {
        // What stays up over the lower village: the seats, the Witch's gourds, the walking stick. Not the dock:
        // an emote panel opening above must not move the camera.
        const tops = phone
          // sideways the stick sits in a corner, clear of the ring: counting it would shrink everyone
          ? Array.from(document.querySelectorAll(`[data-tour-id="seats"], [data-testid^="role-console-witch-"], [data-testid="role-console-seer-result"]${window.innerHeight > window.innerWidth ? ', [data-testid="virtual-dpad"]' : ''}`), (el) => el.getBoundingClientRect())
              .filter((r) => r.height > 0)
              .map((r) => r.top)
          : [];
        cover = tops.length ? { top: 0, bottom: Math.round(height - Math.min(...tops)) } : NO_COVER;
      }
    }
    return cover;
  };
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
    cover?: { top: number; bottom: number };
  }): { framing: RingFraming; changed: boolean } => {
    const kind = p.title ? 'title' : p.preset === 'overhead' || p.preset === 'dramatic' ? p.preset : 'ring';
    const cover = p.cover ?? NO_COVER;
    const next = `${p.width}|${p.height}|${p.radius}|${p.seats}|${p.biome}|${kind}|${cover.top}|${cover.bottom}`;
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
    // 30px for the nameplates above the far heads. Capped so the ring never shrinks to nothing.
    const under = cover.top ? Math.min(cover.top + 30, 0.55 * p.height) : 0;
    // Rows of seats and no vote board: the ring moves up into the sky, clear of the rows and, where there is
    // room, of the thumbstick that rides on them.
    const rows = kind !== 'title' && !cover.top && cover.bottom > 0;
    // Sideways the thumbstick sits in the corners, clear of the ring, and every pixel of a short screen counts.
    const sideways = p.width > p.height;
    const safe = {
      top: Math.max(profile.safe.top + extra.top, under),
      // 28px: your seat ring
      bottom: Math.max(bottom + extra.bottom, Math.min(cover.bottom && cover.bottom + (rows && sideways ? 12 : 28), (!rows ? 0.22 : sideways ? 0.56 : 0.5) * p.height)),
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
      topLimit:
        kind === 'overhead' ? safe.top
        : kind === 'title' ? (p.height < 560 ? 0.4 : 0.45) * p.height
        : rows ? (sideways ? 0.22 * p.height : Math.max(0.27 * p.height, profile.topLimit - Math.max(0, safe.bottom - profile.safe.bottom)))
        : Math.max(profile.topLimit, under),
      maxDist: p.biome === 'son_doong' ? 31 : 48,
    });
    framing = kind === 'dramatic' ? { ...fit, dist: fit.dist * 0.85 } : kind === 'title' ? { ...fit, dist: fit.dist * 1.05 } : fit;
    return { framing, changed: true };
  };
}
