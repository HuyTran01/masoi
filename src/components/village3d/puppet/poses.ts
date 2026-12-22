/**
 * Seated idle habits, one per seat number so twenty puppets do not sit like clones.
 * ANTI-LEAK: the seat number is the only input; night, role and targets never change a pose.
 */
export interface SeatPose {
  /** Arm rotations [x, z]; the left arm is at -x of the puppet. */
  left: readonly [number, number];
  right: readonly [number, number];
  /** Torso pitch (+ leans forward) and head pitch / roll. */
  lean: number;
  head: readonly [number, number];
  /** Right leg thrown across: [hip z, extra hip x]. */
  cross: readonly [number, number];
}

export const SEAT_POSES: readonly SeatPose[] = [
  // hands on knees
  { left: [-0.45, 0.12], right: [-0.45, -0.12], lean: 0.05, head: [0, 0], cross: [0, 0] },
  // one arm propped out to the side, head cocked
  { left: [-0.55, 0.1], right: [0.05, 0.38], lean: 0, head: [0, 0.22], cross: [0, 0] },
  // hands clasped low in front
  { left: [-0.62, 0.52], right: [-0.62, -0.52], lean: -0.04, head: [-0.08, -0.08], cross: [0, 0] },
  // leaning back on both hands
  { left: [0.62, -0.42], right: [0.62, 0.42], lean: -0.3, head: [0.22, 0.08], cross: [0, 0] },
  // one leg thrown across, hands in the lap
  { left: [-0.5, 0.4], right: [-0.5, -0.4], lean: -0.02, head: [0, 0.1], cross: [-0.75, -0.3] },
  // leaning in to warm both hands at the fire
  { left: [-1.4, -0.08], right: [-1.4, 0.08], lean: 0.24, head: [-0.18, 0], cross: [0, 0] },
];

export const seatPose = (seat: number) => SEAT_POSES[Math.max(0, Math.floor(seat) || 0) % SEAT_POSES.length];
