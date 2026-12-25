/**
 * A Durable Object alarm that runs and still finds something overdue did nothing useful. A few of those are normal
 * (steps that follow each other at once); after that the wakes are spread out, so one room stuck in the past cannot
 * burn the day's request quota of every room.
 */
export const ALARM_FAST_WAKES = 5;

/** Count after an alarm ran: zero again as soon as the next due time lies ahead. */
export const countStuckWake = (stuck: number, nextAt: number | null, now: number): number =>
  nextAt !== null && nextAt <= now ? stuck + 1 : 0;

const ALARM_LOST_MS = 5000;

/** Soonest the next alarm may fire, in ms from now: 50, then 1 s, 2 s, 4 s ... up to a minute. */
export const alarmDelay = (stuck: number): number =>
  stuck <= ALARM_FAST_WAKES ? 50 : Math.min(60_000, 1000 * 2 ** (stuck - ALARM_FAST_WAKES - 1));

/**
 * The alarm to set for work due at `nextAt`, given the one standing: only a sooner time (or a first one) is worth its
 * storage row. An alarm that fires early sets the next one itself. One long overdue did not fire (`alarm()` threw and
 * Cloudflare is waiting to retry, still reporting the old time), so it counts as none.
 */
export const earlierAlarm = (current: number | null, nextAt: number | null, now: number, stuck: number): number | null => {
  if (nextAt === null) return null;
  const target = Math.max(now + alarmDelay(stuck), nextAt);
  return current === null || now - current > ALARM_LOST_MS || current - target > 500 ? target : null;
};
