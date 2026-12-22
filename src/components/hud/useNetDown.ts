import { useEffect, useState } from 'react';
import { realtimeClient } from '../../utils/realtimeClient';

/** Shorter drops than this are not worth a flash on screen. */
const GRACE_MS = 1500;

/** True once an online match has been without a connection for a moment; false again as soon as it is back. */
export function useNetDown(active: boolean): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!active) return;
    let socket = 'connected';
    let roomDown = false;
    let timer: number | undefined;
    const check = () => {
      // navigator.onLine covers a dead network that has not closed the socket yet.
      if (socket === 'connected' && !roomDown && navigator.onLine) {
        window.clearTimeout(timer);
        timer = undefined;
        setDown(false);
      } else {
        timer ??= window.setTimeout(() => setDown(true), GRACE_MS);
      }
    };
    const unsubscribe = realtimeClient.subscribeStatus((s) => {
      socket = s;
      check();
    });
    const unsubscribeRoom = realtimeClient.subscribeRoomDown((d) => {
      roomDown = d;
      check();
    });
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
      unsubscribeRoom();
      window.removeEventListener('online', check);
      window.removeEventListener('offline', check);
      setDown(false);
    };
  }, [active]);
  return active && down;
}
