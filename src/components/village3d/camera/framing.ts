/** Caches `fitCameraToRing` for the current screen, seat count, map and preset. */
import { fitCameraToRing, projectFromRingCamera, ringCameraProfile, seatAngle, type CameraViewPreset, type RingFraming, type ScreenSafeArea } from '../../../game/fpvCamera';

const TITLE_POLAR = (18 * Math.PI) / 180;
const OVERHEAD_POLAR = 1.12;
const OVERHEAD_MIN_POLAR = 0.55;
/** Stool and ground ring, in front of and behind a seat. */
const SEAT_DEPTH = 0.7;

/**
 * "From above": as steep as the free area allows without shrinking the village much. A short screen with rows of
 * seats gets a flatter view rather than tiny puppets or far heads under the clock.
 */
export function fitOverhead(
  params: Omit<Parameters<typeof fitCameraToRing>[0], 'polar' | 'topLimit'>,
  minPolar = OVERHEAD_MIN_POLAR
): RingFraming {
  const { width, height, radius, seats, safe } = params;
  const at = (polar: number) => fitCameraToRing({ ...params, polar, topLimit: safe.top, depth: SEAT_DEPTH });
  // the fit gives up silently when no distance works: check the heads and feet ourselves
  const clear = (f: RingFraming) =>
    Array.from({ length: seats }, (_, i) => seatAngle(i, seats)).every((a) =>
      [-SEAT_DEPTH, SEAT_DEPTH].every((dz) =>
        [0, 2.15].every((y) => {
          const s = projectFromRingCamera({ x: Math.cos(a) * radius, y, z: Math.sin(a) * radius + dz }, { width, height, ...f });
          return s.y >= safe.top - 1 && s.y <= height - safe.bottom + 1;
        })
      )
    );
  const smallness = (f: RingFraming) => f.dist * Math.tan((f.fov * Math.PI) / 360);
  const limit = 1.4 * smallness(at(minPolar));
  let polar = OVERHEAD_POLAR;
  let fit = at(polar);
  while (polar > minPolar && (smallness(fit) > limit || !clear(fit))) fit = at((polar = Math.max(minPolar, polar - 0.08)));
  return fit;
}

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
/** The clock and the one line or button that hangs under it. */
const UNDER_CLOCK = '[data-testid="moon-dial"], [data-testid="hud-tip"], [data-testid="vote-tally-btn"]';

/**
 * What the HUD covers beyond the profile's margins: the vote board (`vote-prints`) hung over the sky, or the
 * rows of seats a big village gets on a phone (stacked when upright, a row of their own when sideways).
 */
export function createCoverReader() {
  let readAt = 0;
  let cover: { top: number; bottom: number; clock?: number } = NO_COVER;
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
      const clock = Math.max(0, ...Array.from(document.querySelectorAll(UNDER_CLOCK), (el) => el.getBoundingClientRect().bottom));
      cover = { ...cover, clock: Math.round(clock) };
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
    cover?: { top: number; bottom: number; clock?: number };
  }): { framing: RingFraming; changed: boolean } => {
    const kind = p.title ? 'title' : p.preset === 'overhead' ? 'overhead' : 'ring';
    const cover: { top: number; bottom: number; clock?: number } = p.cover ?? NO_COVER;
    const next = `${p.width}|${p.height}|${p.radius}|${p.seats}|${p.biome}|${kind}|${cover.top}|${cover.bottom}|${kind === 'overhead' ? cover.clock : 0}`;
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
    // From above the far seats stand high: they clear the whole board, however flat that makes the view.
    // A big village hangs two rows of prints, past the usual cap on a laptop: the default view then clears them
    // too. Gated on the screen's height, not the board's: prints grow as votes land and the camera must not jump
    // back. Under 760px there is no room to clear them at all.
    const tallBoard = p.seats >= 16 && cover.top > 0.55 * p.height && p.height >= 760;
    const cap = kind === 'overhead' ? 0.68 : tallBoard ? 0.7 : 0.55;
    const under = !cover.top ? 0 : Math.min(cover.top + (kind === 'overhead' ? 20 : 30), cap * p.height);
    // Rows of seats and no vote board: the ring moves up into the sky, clear of the rows and, where there is
    // room, of the thumbstick that rides on them.
    const rows = kind !== 'title' && !cover.top && cover.bottom > 0;
    // Sideways the thumbstick sits in the corners, clear of the ring, and every pixel of a short screen counts.
    const sideways = p.width > p.height;
    // Seen from above the far seats climb the screen: clear of the clock and their name plates. Upright, the side
    // seats step in far enough for their names on a small village.
    const overhead = kind === 'overhead';
    const sideRoom = overhead && !landscape && p.seats <= 10 ? 40 : 0;
    const safe = {
      top: Math.max(profile.safe.top + extra.top, under, overhead && cover.clock ? cover.clock + 24 : 0),
      // 28px: your seat ring
      bottom: Math.max(bottom + extra.bottom, Math.min(cover.bottom && cover.bottom + (rows && sideways ? 12 : 28), (!rows ? 0.22 : sideways ? 0.56 : 0.5) * p.height)),
      left: Math.max(profile.safe.left, side, sideRoom) + extra.left,
      right: Math.max(profile.safe.right, side, sideRoom) + extra.right,
    };
    const ring = {
      width: p.width,
      height: p.height,
      radius: p.radius,
      seats: p.seats,
      safe,
      fov: profile.fov,
      maxDist: p.biome === 'son_doong' ? 31 : 48,
    };
    const fit = overhead ? fitOverhead({ ...ring, safe }, cover.top ? profile.polar : undefined) : fitCameraToRing({
      ...ring,
      polar: kind === 'title' ? TITLE_POLAR : profile.polar,
      topLimit:
        kind === 'title' ? (p.height < 560 ? 0.4 : 0.45) * p.height
        : rows ? (sideways ? 0.22 * p.height : Math.max(0.27 * p.height, profile.topLimit - Math.max(0, safe.bottom - profile.safe.bottom)))
        : Math.max(profile.topLimit, under),
    });
    framing = kind === 'title' ? { ...fit, dist: fit.dist * 1.05 } : fit;
    return { framing, changed: true };
  };
}
