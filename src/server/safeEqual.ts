import crypto from 'node:crypto';

/** Constant-time string compare (hashes both sides first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const k = crypto.randomBytes(16);
  const ha = crypto.createHmac('sha256', k).update(a).digest();
  const hb = crypto.createHmac('sha256', k).update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
