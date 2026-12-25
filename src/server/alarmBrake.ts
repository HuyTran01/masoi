/**
 * A Durable Object alarm that runs and still finds something overdue did nothing useful. A few of those are normal
 * (steps that follow each other at once); after that the wakes are spread out, so one room stuck in the past cannot
 * burn the day's request quota of every room.
 */
export const ALARM_FAST_WAKES = 5;

/** Count after an alarm ran: zero again as soon as the next due time lies ahead. */
export const countStuckWake = (stuck: number, nextAt: number | null, now: number): number =>
  nextAt !== null && nextAt <= now ? stuck + 1 : 0;

/** Soonest the next alarm may fire, in ms from now: 50, then 1 s, 2 s, 4 s ... up to a minute. */
export const alarmDelay = (stuck: number): number =>
  stuck <= ALARM_FAST_WAKES ? 50 : Math.min(60_000, 1000 * 2 ** (stuck - ALARM_FAST_WAKES - 1));

/**
 * Work a room did on its own (a bot's timer or model answer) ends in neither a socket event nor an alarm. The time to
 * set if it brought the next due time forward; null leaves the alarm, and its storage row, alone.
 */
export const earlierAlarm = (current: number | null, nextAt: number | null, now: number, stuck: number): number | null => {
  if (nextAt === null) return null;
  const target = Math.max(now + alarmDelay(stuck), nextAt);
  return current === null || current - target > 500 ? target : null;
};
