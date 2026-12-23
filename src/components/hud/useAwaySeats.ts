import { useEffect, useRef, useState } from 'react';
import type { RealtimeRoomState } from '../../server/realtimeRooms';
import type { Player } from '../../types/game';
import { goneSeats } from './seatLogic';

/** A shorter drop (a reload, a tunnel) is not worth a mark that flickers. */
const AWAY_AFTER_MS = 10_000;

/** Seats of humans gone for 10 s or more, from the room state every member already receives. */
export function useAwaySeats(room: RealtimeRoomState | null, players: Player[]): string[] {
  const key = goneSeats(room?.participants, players).join();
  const since = useRef(new Map<string, number>());
  const [away, setAway] = useState<string[]>([]);
  useEffect(() => {
    const gone = key ? key.split(',') : [];
    for (const id of since.current.keys()) if (!gone.includes(id)) since.current.delete(id);
    for (const id of gone) if (!since.current.has(id)) since.current.set(id, Date.now());
    const update = () => setAway(gone.filter((id) => Date.now() - since.current.get(id)! >= AWAY_AFTER_MS));
    update();
    const timers = gone.map((id) => window.setTimeout(update, since.current.get(id)! + AWAY_AFTER_MS - Date.now()));
    return () => timers.forEach(clearTimeout);
  }, [key]);
  return away;
}
