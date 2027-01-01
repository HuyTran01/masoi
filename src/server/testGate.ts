import './testClock.ts';
import type { RealtimeRoomManager } from './realtimeRooms.ts';

/** Every person presses on at once, for tests that are not about the gates themselves. */
export function passGate(mgr: RealtimeRoomManager, code: string): void {
  const m = mgr.getMatchState(code);
  const gate = m?.gate?.kind;
  if (!m || !gate) return;
  const at = m.gate!.hushUntil ?? m.phaseStartedAt; // a hushed gate opens when its hush ends
  for (const p of m.players) if (!p.isBot && p.isAlive) mgr.submitGateReady(code, p.id, gate, m.round, at);
  // Nobody left to press (every person is dead): a hushed gate still waits for its hush to end.
  const hush = mgr.getMatchState(code)?.gate?.hushUntil;
  if (hush !== undefined) mgr.tickRoom(code, hush);
}

const passing = new WeakSet<RealtimeRoomManager>();

/** startMatch with every gate of the match passed as soon as it opens: night 1 is running, and so on. */
export function startPast(mgr: RealtimeRoomManager, ...args: Parameters<RealtimeRoomManager['startMatch']>) {
  const res = mgr.startMatch(...args);
  if (!res.ok) return res;
  passGate(mgr, args[0]);
  if (!passing.has(mgr)) {
    passing.add(mgr);
    const tick = mgr.tickRoom.bind(mgr);
    mgr.tickRoom = (code, now) => {
      const out = tick(code, now);
      passGate(mgr, code);
      return out;
    };
  }
  return res;
}
