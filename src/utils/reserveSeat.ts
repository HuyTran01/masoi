import { realtimeClient } from './realtimeClient';
import { serverText } from './serverText';

type JoinParams = Parameters<typeof realtimeClient.createOrJoinRoom>[0];

/**
 * Takes a seat in another room over HTTP while the current match is still untouched, so a full, closed or
 * started room costs nothing. Returns the refusal to show, or null once the seat is ours.
 */
export async function reserveSeat(params: JoinParams, offline: string): Promise<string | null> {
  const secret = realtimeClient.getPlayerSecret(params.code, params.user.id);
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(params.code)}/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(secret ? { 'x-room-player-secret': secret } : {}),
        ...(params.authToken ? { authorization: `Bearer ${params.authToken}` } : {}),
      },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!data?.ok) return data?.error ? serverText(data.error, params.lang) : offline;
    if (data.playerSecret) realtimeClient.setPlayerSecret(params.code, params.user.id, data.playerSecret);
    return null;
  } catch {
    return offline;
  }
}
