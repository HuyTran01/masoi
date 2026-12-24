import { GOOGLE_CLIENT_ID } from '../config/google.ts';

export interface GoogleIdentity {
  sub: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  picture?: string;
}

type Jwks = { keys: Array<JsonWebKey & { kid?: string }> };

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const JWKS_TTL_MS = 60 * 60 * 1000;
let jwksCache: { at: number; jwks: Jwks } | null = null;

async function defaultFetchJwks(): Promise<Jwks> {
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  return (await res.json()) as Jwks;
}

const b64urlToBytes = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
};
const b64urlToJson = (s: string): Record<string, unknown> =>
  JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

/**
 * Verifies a Google Identity Services ID token (RS256) against Google's public keys using WebCrypto
 * (works on Cloudflare Workers and Node 20+). Returns null on any failure.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string = GOOGLE_CLIENT_ID,
  now: number = Date.now(),
  fetchJwks: () => Promise<Jwks> = defaultFetchJwks,
  /** Refuses a token issued longer ago than this. */
  maxAgeSec?: number
): Promise<GoogleIdentity | null> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [h, p, sig] = parts;
    const header = b64urlToJson(h);
    const payload = b64urlToJson(p);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

    let jwk = jwksCache && now - jwksCache.at < JWKS_TTL_MS ? jwksCache.jwks.keys.find((k) => k.kid === header.kid) : undefined;
    // An unknown key id is only worth asking about when the copy held is over a minute old: anybody can make one up.
    if (!jwk && !(jwksCache && now - jwksCache.at < 60_000)) {
      const jwks = await fetchJwks(); // unknown kid or stale cache: refetch once
      jwksCache = { at: now, jwks };
      jwk = jwks.keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) return null;

    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(sig), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;

    if (payload.aud !== clientId) return null;
    if (payload.iss !== 'accounts.google.com' && payload.iss !== 'https://accounts.google.com') return null;
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return null;
    if (payload.email_verified === false) return null;
    if (maxAgeSec !== undefined && !(typeof payload.iat === 'number' && now / 1000 - payload.iat <= maxAgeSec)) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;

    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      name: typeof payload.name === 'string' ? payload.name : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    };
  } catch {
    return null;
  }
}
