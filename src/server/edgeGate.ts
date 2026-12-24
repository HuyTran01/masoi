// What the Worker decides on its own, before a request reaches a Durable Object (and its daily quota).

export const MAX_API_BODY_BYTES = 100_000;

const API_AREA_RE = /^\/api\/(?:health|status|accounts|social|presence|matches|gm-rooms|rooms|ai|admin|feedback)(?:\/|$)/;

/** An /api request no server route could ever want: answered in the Worker. */
export function rejectEarly(pathname: string, contentLength: string | null): 404 | 413 | null {
  if (!API_AREA_RE.test(pathname)) return 404;
  return Number(contentLength) > MAX_API_BODY_BYTES ? 413 : null;
}

/** The message Cloudflare throws once a daily free allowance is gone ("Exceeded allowed ... free tier"). */
export const isDailyQuotaError = (message: string): boolean => /free tier|exceeded (?:allowed|the daily)|quota/i.test(message);
/** A passing limit: an overloaded or reset object. */
export const isBusyError = (message: string): boolean => /overload|exceeded|limit/i.test(message);
