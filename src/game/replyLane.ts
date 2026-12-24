// One chat channel's turn to answer (Solo and Online): wait for a short quiet spell so a burst of lines gets one
// answer, to the newest, and never run two answers at once.

/** How long the typist must pause before a bot answers, and the longest a non-stop typist can hold the answer back. */
export const REPLY_QUIET_MS = 1500;
export const REPLY_MAX_WAIT_MS = 6000;

export interface ReplyLane {
  /**
   * `key` names the line being answered: pushing the same key again changes nothing, a new one replaces the waiting job.
   * maxWaitMs = Infinity: a newer line always restarts the wait.
   */
  push(key: string, job: () => unknown, quietMs?: number, maxWaitMs?: number): void;
  /** A job is waiting or running. */
  busy(): boolean;
}

export function createReplyLane(quietMs: number, later: (fn: () => void, ms: number) => void, maxWaitMs = REPLY_MAX_WAIT_MS): ReplyLane {
  let waiting: (() => unknown) | null = null;
  let running = false;
  let due = false;
  let lastKey = '';
  let since = 0;
  let turn = 0;
  const fire = () => {
    due = true;
    if (running || !waiting) return; // the running job calls back when it ends
    const job = waiting;
    waiting = null;
    since = 0;
    due = false;
    running = true;
    const done = () => {
      running = false;
      if (due) fire();
    };
    // Synchronous start; a job that throws or rejects must not leave the channel busy for ever.
    new Promise((resolve) => resolve(job())).then(done, (err) => {
      console.warn('chat reply failed:', err instanceof Error ? err.message : String(err));
      done();
    });
  };
  return {
    push(key, job, quiet = quietMs, cap = maxWaitMs) {
      if (key === lastKey) return;
      lastKey = key;
      waiting = job;
      due = false;
      since = cap === Infinity ? 0 : since || Date.now();
      const mine = ++turn;
      const wait = Math.min(quiet, since ? since + cap - Date.now() : quiet);
      if (wait <= 0) fire();
      else later(() => void (mine === turn && fire()), wait);
    },
    busy: () => running || waiting !== null,
  };
}
