/** Every timing of the two dramatic moments (public death, wolf bite) and the flight into the ring. Seconds unless named ms. */
const phase01 = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

/** Public death (art bible "Chết công khai"): jerk, strings snap, the body hits the floor, lies, then fades; tombstone. */
export const DEATH = { jerk: 0.25, snap: 0.45, down: 0.9, fade: 1.1, gone: 1.5, steleFrom: 1.5, steleTo: 2 } as const;

/** The falling body (and its stool): joints go slack, `fall` 0..1 is upright..lying, `fade` only starts once it lies. */
export const deathPose = (t: number) => ({
  jerk: phase01(t, 0, DEATH.jerk),
  slack: phase01(t, DEATH.snap, DEATH.down - 0.15),
  fall: phase01(t, DEATH.snap, DEATH.down) ** 2, // gravity
  fade: phase01(t, DEATH.fade, DEATH.gone),
});

/** A public death also hangs and swings this long before the strings snap (a bite has no strings, no hang). */
export const HANG = 0.3;

/** Its clock: as `t`, but held at taut strings for `HANG`, so everything after the snap comes that much later. */
export const hungClock = (t: number) => (t <= DEATH.jerk ? t : Math.max(DEATH.jerk, t - HANG));

/** One pendulum swing while it hangs, -1..1; still before and after. */
export const hangSwing = (t: number) => Math.sin(phase01(t, DEATH.jerk, DEATH.snap + HANG) * 2 * Math.PI);

/** The dusk poster waits this long over a death, so the puppet is seen hanging and falling. */
export const VERDICT_HOLD_MS = 2100;

export const verdictHoldMs = (verdict: { kind: string; victims: readonly unknown[] } | null | undefined, reduced: boolean) =>
  !reduced && verdict?.kind === 'dusk' && verdict.victims.length > 0 ? VERDICT_HOLD_MS : 0;

/** The camera is on the seat before the strings have pulled tight, then holds still. */
export const STAGE_PUSH_MS = DEATH.jerk * 800;

/** The golden strings: pull taut (0 to .25s), hold, snap, their lower ends fly up and they are gone. */
export function strings(t: number) {
  if (t < 0) return { opacity: 0, lift: 0 };
  return { opacity: Math.min(phase01(t, 0, DEATH.jerk), 1 - phase01(t, DEATH.snap, DEATH.snap + 0.25)), lift: phase01(t, DEATH.snap, DEATH.snap + 0.25) * 3 };
}

/** The wolf bite film. `strike` is also when the victim's death clock starts. */
export const BITE = { strike: 0.9, clawsGone: 1.25, title: 1.25, howl: 2.4, end: 3.3, reducedEnd: 1.2 } as const;

/** Claw marks: only while the swing lands, faded out within 0.3s. */
export const clawOpacity = (t: number) => (t < BITE.strike + 0.05 || t >= BITE.clawsGone ? 0 : 1 - phase01(t, BITE.strike + 0.05, BITE.clawsGone));

/** The wolf: how far from the victim, and how far into the swing and the howl it is. The film ends on the howl. */
export function biteWolf(t: number, reduced = false) {
  if (reduced) return { dist: 1.15, swing: 0.4, howl: 0, walking: false };
  const run = phase01(t, 0, BITE.strike);
  return {
    // half a step back after the swipe, so the falling head never lands in the wolf
    dist: 2.0 - 0.85 * run * run + 0.4 * phase01(t, BITE.strike + 0.2, BITE.strike + 0.55),
    walking: t < BITE.strike * 0.95,
    swing: phase01(t, BITE.strike - 0.06, BITE.strike + 0.1),
    howl: phase01(t, BITE.howl, BITE.howl + 0.3),
  };
}

/** Flight from the title into the ring: fly, rest, then the role card; never later than `capMs`. */
export const FLIGHT = { ms: 900, restMs: 150, capMs: 1400 } as const;

/** Seconds of the farewell at the end of a match: in the sky with the moon, then the camera's way back down.
 * Here, not beside the lanterns: the HUD reads these and must not pull Three.js into the first load. */
export const FAREWELL = 3.2;
export const DESCENT = 0.9;
