// The money must reach the owner: pin the picture, the string inside it and the number shown beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DONATE_ACCOUNT, DONATE_QR_STRING } from '../config/donate.ts';

/** EMVCo tag-length-value. */
const tlv = (s: string) => {
  const out: Record<string, string> = {};
  for (let i = 0; i < s.length; ) {
    const n = Number(s.slice(i + 2, i + 4));
    out[s.slice(i, i + 2)] = s.slice(i + 4, i + 4 + n);
    i += 4 + n;
  }
  return out;
};
const crc16 = (s: string) => {
  let c = 0xffff;
  for (const b of Buffer.from(s)) {
    c ^= b << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).padStart(4, '0');
};

test('the QR picture is the one the owner sent', () => {
  const png = readFileSync(new URL('../assets/donate-qr-techcombank.png', import.meta.url));
  assert.equal(crypto.createHash('sha256').update(png).digest('hex'), '1ff222d71dad293e592163d70487ef5a5ea643741adbe1acdbbd3b867c6ed8e2');
});

test('the number on screen is the number inside the QR string', () => {
  assert.equal(crc16(DONATE_QR_STRING.slice(0, -4)), DONATE_QR_STRING.slice(-4), 'check code');
  const beneficiary = tlv(tlv(tlv(DONATE_QR_STRING)['38'])['01']);
  assert.equal(beneficiary['00'], '970407', 'Techcombank');
  assert.equal(beneficiary['01'], DONATE_ACCOUNT);
  assert.equal(tlv(DONATE_QR_STRING)['54'], undefined, 'no amount is preset');
});

test('the sheet takes both from that one place and loads nothing from outside', () => {
  const src = readFileSync(new URL('./DonateSheet.tsx', import.meta.url), 'utf8');
  assert.match(src, /import qrUrl from '\.\.\/assets\/donate-qr-techcombank\.png'/);
  assert.match(src, />\{DONATE_ACCOUNT\}</);
  assert.match(src, /writeText\(DONATE_ACCOUNT\)/);
  assert.doesNotMatch(src, /https?:|\d{8,}/);
});
