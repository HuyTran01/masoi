import crypto from 'node:crypto';
import fs from 'node:fs';
import { runWithKeyLock, type StateStore } from './stateStore.ts';

export type ServerMapBiome =
  | 'san_dinh'
  | 'forest'
  | 'frostpeak'
  | 'autumn'
  | 'cau_vang'
  | 'ha_long'
  | 'son_doong'
  | 'hoi_an';

export interface AccountAvatarConfig {
  hat: string;
  cloakColor: number;
  titleId: string;
  mapBiome: ServerMapBiome;
}

export interface AccountStats {
  villageWins: number;
  wolfWins: number;
  thirdPartyWins: number;
  currentStreak: number;
  bestStreak: number;
  mvpCount: number;
  rolesPlayed: Record<string, number>;
}

export interface AccountPreferences {
  lang: 'vi' | 'en';
  cameraPreset?: 'campfire' | 'first_person' | 'third_person';
  soundMuted?: boolean;
}

export type AccountCustomFieldValue = string | number | boolean;

export interface DatabaseAccountRecord {
  id: string;
  username: string;
  passwordHash: string;
  /** Session tokens signed before this are dead: the password was changed or reset. */
  passwordChangedAt?: number;
  /** Equal to `passwordChangedAt` when sessions were closed without a new password (too many wrong ones). */
  sessionsClosedAt?: number;
  /** The owner locked the account: no sign-in, and every token is dead, until it is unlocked. */
  lockedAt?: number;
  /**
   * The owner's one-time code, while unused: signing in with it must set a new password. Kept apart from
   * `passwordHash` (locked meanwhile) so that a build which ignores these fields never takes the code for good.
   */
  passwordResetHash?: string;
  passwordResetExpiresAt?: number;
  displayName: string;
  avatar: string;
  region: 'VN' | 'SEA' | 'GLOBAL';
  elo: number;
  matchesPlayed: number;
  wins: number;
  schemaVersion?: number;
  bio?: string;
  avatarConfig?: AccountAvatarConfig;
  stats?: AccountStats;
  preferences?: AccountPreferences;
  customFields?: Record<string, AccountCustomFieldValue>;
  lastSeenAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface PublicAccountRecord {
  id: string;
  username: string;
  displayName: string;
  avatar: string;
  region: 'VN' | 'SEA' | 'GLOBAL';
  elo: number;
  matchesPlayed: number;
  wins: number;
  schemaVersion: number;
  bio: string;
  avatarConfig?: AccountAvatarConfig;
  stats: AccountStats;
  preferences: AccountPreferences;
  customFields?: Record<string, AccountCustomFieldValue>;
  lastSeenAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface EloAccountUpdateEntry {
  userId: string;
  delta: number;
  won: boolean;
  /** Neither a win nor a loss: the streak stays as it was. */
  draw?: boolean;
  faction?: 'villagers' | 'werewolves' | 'third_party';
  roleId?: string;
}

export interface AccountQueryOptions {
  q?: string;
  region?: 'VN' | 'SEA' | 'GLOBAL';
  sort?: 'elo' | 'wins' | 'recent';
  limit?: number;
  offset?: number;
  /** Leaderboard: only accounts with at least one ELO match (a brand new 1620 must not outrank real players). */
  playedOnly?: boolean;
}

/** Row-level accounts backend (Durable Object SQLite). When absent, accounts live in the `accounts/list` array. */
export interface AccountsStore {
  getById(id: string): Promise<DatabaseAccountRecord | null>;
  getByIds(ids: string[]): Promise<DatabaseAccountRecord[]>;
  getByUsername(username: string): Promise<DatabaseAccountRecord | null>;
  create(account: DatabaseAccountRecord): Promise<DatabaseAccountRecord | null>;
  updateById(
    id: string,
    updater: (current: DatabaseAccountRecord) => DatabaseAccountRecord
  ): Promise<DatabaseAccountRecord | null>;
  updateByUsername(
    username: string,
    updater: (current: DatabaseAccountRecord) => DatabaseAccountRecord
  ): Promise<DatabaseAccountRecord | null>;
  query(options: Required<Pick<AccountQueryOptions, 'limit' | 'offset'>> & AccountQueryOptions): Promise<{
    accounts: DatabaseAccountRecord[];
    total: number;
  }>;
  applyEloUpdates(updates: EloAccountUpdateEntry[], now: number): Promise<void>;
  listAll(): Promise<DatabaseAccountRecord[]>;
  deleteById(id: string): Promise<boolean>;
}

export interface SessionTokenPayload {
  userId: string;
  username: string;
  iat: number;
  exp: number;
}

export const ACCOUNT_SCHEMA_VERSION = 2;
const ALLOWED_BIOMES = new Set<string>([
  'san_dinh',
  'forest',
  'frostpeak',
  'autumn',
  'cau_vang',
  'ha_long',
  'son_doong',
  'hoi_an',
]);
const ALLOWED_HATS = new Set(['none', 'witch', 'crown', 'knight', 'straw', 'antlers', 'pirate']);
const ALLOWED_CAMERAS = new Set(['campfire', 'first_person', 'third_person']);

export function createDefaultAccountStats(): AccountStats {
  return {
    villageWins: 0,
    wolfWins: 0,
    thirdPartyWins: 0,
    currentStreak: 0,
    bestStreak: 0,
    mvpCount: 0,
    rolesPlayed: {},
  };
}

export function sanitizeAvatarConfig(raw: unknown): AccountAvatarConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const hat = typeof obj.hat === 'string' && ALLOWED_HATS.has(obj.hat) ? obj.hat : 'witch';
  const cloakColor =
    typeof obj.cloakColor === 'number' &&
    Number.isFinite(obj.cloakColor) &&
    obj.cloakColor >= 0 &&
    obj.cloakColor <= 0xffffff
      ? Math.round(obj.cloakColor)
      : 0xc83737;
  const titleId =
    typeof obj.titleId === 'string' && /^[a-z0-9_-]{1,40}$/i.test(obj.titleId)
      ? obj.titleId
      : 'campfire_sleuth';
  const mapBiome: ServerMapBiome =
    typeof obj.mapBiome === 'string' && ALLOWED_BIOMES.has(obj.mapBiome)
      ? (obj.mapBiome as ServerMapBiome)
      : 'san_dinh';
  return { hat, cloakColor, titleId, mapBiome };
}

export function sanitizePreferences(raw: unknown): AccountPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { lang: 'vi' };
  }
  const obj = raw as Record<string, unknown>;
  const out: AccountPreferences = {
    lang: obj.lang === 'en' ? 'en' : 'vi',
  };
  if (typeof obj.cameraPreset === 'string' && ALLOWED_CAMERAS.has(obj.cameraPreset)) {
    out.cameraPreset = obj.cameraPreset as 'campfire' | 'first_person' | 'third_person';
  }
  if (typeof obj.soundMuted === 'boolean') {
    out.soundMuted = obj.soundMuted;
  }
  return out;
}

export function sanitizeCustomFields(
  raw: unknown
): Record<string, AccountCustomFieldValue> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>);
  const out: Record<string, AccountCustomFieldValue> = {};
  let count = 0;
  for (const [k, v] of entries) {
    if (count >= 16) break;
    const cleanKey = k.trim();
    if (!/^[a-zA-Z0-9_.-]{1,32}$/.test(cleanKey)) continue;
    if (typeof v === 'string') {
      out[cleanKey] = v.trim().slice(0, 120);
      count++;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[cleanKey] = Math.max(-1_000_000, Math.min(1_000_000, v));
      count++;
    } else if (typeof v === 'boolean') {
      out[cleanKey] = v;
      count++;
    }
  }
  return count > 0 ? out : undefined;
}

export function normalizeAccountStats(raw: unknown): AccountStats {
  const base = createDefaultAccountStats();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const clampInt = (val: unknown, max = 100_000) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(max, Math.round(val))) : 0;
  const rolesPlayed: Record<string, number> = {};
  if (obj.rolesPlayed && typeof obj.rolesPlayed === 'object' && !Array.isArray(obj.rolesPlayed)) {
    let rCount = 0;
    for (const [rk, rv] of Object.entries(obj.rolesPlayed as Record<string, unknown>)) {
      if (rCount >= 24) break;
      if (/^[a-z0-9_]{1,32}$/i.test(rk)) {
        rolesPlayed[rk] = clampInt(rv);
        rCount++;
      }
    }
  }
  return {
    villageWins: clampInt(obj.villageWins),
    wolfWins: clampInt(obj.wolfWins),
    thirdPartyWins: clampInt(obj.thirdPartyWins),
    currentStreak: clampInt(obj.currentStreak, 500),
    bestStreak: clampInt(obj.bestStreak, 500),
    mvpCount: clampInt(obj.mvpCount),
    rolesPlayed,
  };
}

export function normalizeAccountRecord(acc: DatabaseAccountRecord): DatabaseAccountRecord {
  return {
    ...acc,
    schemaVersion: ACCOUNT_SCHEMA_VERSION,
    bio: typeof acc.bio === 'string' ? acc.bio.slice(0, 180) : '',
    avatarConfig: sanitizeAvatarConfig(acc.avatarConfig),
    stats: normalizeAccountStats(acc.stats),
    preferences: sanitizePreferences(acc.preferences),
    customFields: sanitizeCustomFields(acc.customFields),
    lastSeenAt: typeof acc.lastSeenAt === 'number' && Number.isFinite(acc.lastSeenAt) ? acc.lastSeenAt : acc.updatedAt,
  };
}

const SCRYPT_KEYLEN = 64;
const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
let ephemeralFallbackSecret: string | null = null;

function readAuthEnv(key: string): string | undefined {
  const netlifyEnv = (
    globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } }
  ).Netlify?.env;
  if (typeof netlifyEnv?.get === 'function') {
    const val = netlifyEnv.get(key);
    if (val !== undefined) return val;
  }
  return process.env[key];
}

function getSessionSecret(overrideSecret?: string): string {
  if (overrideSecret && overrideSecret.length >= 16) return overrideSecret;
  const envSecret = readAuthEnv('SESSION_SECRET');
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  ephemeralFallbackSecret ??= crypto.randomBytes(32).toString('hex');
  return ephemeralFallbackSecret;
}

const clusterSecretCache = new WeakMap<StateStore, string>();

/**
 * Resolves a stable HMAC session secret across cold-started serverless instances:
 * uses SESSION_SECRET env var when configured, otherwise persists a shared secret in StateStore.
 */
export async function resolveClusterSessionSecret(store: StateStore): Promise<string> {
  const envSecret = readAuthEnv('SESSION_SECRET');
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  const cached = clusterSecretCache.get(store);
  if (cached) return cached;

  const existing = await store.getJSON<{ secret: string }>('meta/session_secret');
  if (existing && typeof existing.secret === 'string' && existing.secret.length >= 16) {
    clusterSecretCache.set(store, existing.secret);
    return existing.secret;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  const created = await store.setJSONIfNew('meta/session_secret', {
    secret: generated,
    createdAt: Date.now(),
  });
  if (created) {
    clusterSecretCache.set(store, generated);
    return generated;
  }
  const winner = await store.getJSON<{ secret: string }>('meta/session_secret');
  const resolved = winner?.secret && winner.secret.length >= 16 ? winner.secret : generated;
  clusterSecretCache.set(store, resolved);
  return resolved;
}

function scryptAsync(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

/**
 * Hashes a plaintext password using scrypt with a unique 16-byte random salt.
 */
/** A `passwordHash` no password matches, on any build. */
export const LOCKED_PASSWORD = 'reset-pending';

export const validPassword = (p: string) => p.length >= 6 && p.length <= 128;

// The ones tried first. Short on purpose: repeats, runs and the account's own name are rules, not list entries.
const COMMON_PASSWORDS = new Set(
  (
    '1234567890 12345678910 123123 123321 1234512345 112233 121212 123123123 147258 147258369 159753 741852963 ' +
    'password password1 password123 passw0rd qwerty qwerty123 qwertyuiop asdfgh asdfghjkl zxcvbn zxcvbnm 1q2w3e 1q2w3e4r ' +
    '1qaz2wsx 123qwe qwe123 abc123 123abc abcd1234 a123456 a123456789 aa123456 123456a 123456aa 123456abc iloveyou admin123 ' +
    'matkhau matkhau1 matkhau123 anhyeuem anhyeuem123 emyeuanh emyeuanh123 yeuem123 anhnhoem vietnam vietnam123 ' +
    'khongbiet khongcopass 12345678a masoi1 masoi123 masoi3d werewolf werewolf1'
  ).split(' ')
);

/** Refused for a new password only: an account that already has one like this still signs in. */
export function weakPassword(password: string, username: string): boolean {
  const p = password.toLowerCase();
  const steps = Array.from({ length: p.length - 1 }, (_, i) => p.charCodeAt(i + 1) - p.charCodeAt(i));
  // one character over and over (step 0), or a run up or down (123456, fedcba)
  const patterned = steps.every((s) => s === steps[0] && Math.abs(s) <= 1);
  return patterned || COMMON_PASSWORDS.has(p) || (username.length >= 3 && p.includes(username.toLowerCase()));
}

/** A token signed before the account's last password change or reset is refused everywhere. */
export const tokenOutlived = (account: Pick<DatabaseAccountRecord, 'passwordChangedAt' | 'lockedAt'>, issuedAt: number) =>
  Boolean(account.lockedAt) || issuedAt < (account.passwordChangedAt ?? 0);

const RESET_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // nothing that reads like something else
/** The owner's one-time code: typed once on a phone, about 59 bits. */
export const createResetCode = () =>
  Array.from({ length: 12 }, () => RESET_ALPHABET[crypto.randomInt(RESET_ALPHABET.length)]).join('');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, SCRYPT_KEYLEN)).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function legacySha256Hash(password: string): string {
  return crypto
    .createHash('sha256')
    .update(`werewolf3d_salt_v1:${password}`)
    .digest('hex');
}

export function needsPasswordRehash(storedHash: string): boolean {
  return !storedHash.startsWith('scrypt:');
}

/**
 * Constant-time password verification supporting scrypt hashes and safe migration
 * from legacy SHA-256 hashes. No hardcoded bypasses exist.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;

  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length);
      if (expectedBuf.length !== derivedBuf.length) return false;
      return crypto.timingSafeEqual(expectedBuf, derivedBuf);
    } catch {
      return false;
    }
  }

  // Legacy SHA-256 hash support (exact hash match only, constant-time)
  try {
    const expectedBuf = Buffer.from(storedHash, 'hex');
    const actualBuf = Buffer.from(legacySha256Hash(password), 'hex');
    if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;

  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const derivedBuf = await scryptAsync(password, salt, expectedBuf.length);
      if (expectedBuf.length !== derivedBuf.length) return false;
      return crypto.timingSafeEqual(expectedBuf, derivedBuf);
    } catch {
      return false;
    }
  }

  // Legacy SHA-256 hash support (exact hash match only, constant-time)
  try {
    const expectedBuf = Buffer.from(storedHash, 'hex');
    const actualBuf = Buffer.from(legacySha256Hash(password), 'hex');
    if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

/**
 * Creates a signed HMAC-SHA256 Bearer token for authenticated API calls.
 */
export function signSessionToken(
  input: { userId: string; username: string },
  secret?: string,
  ttlMs: number = DEFAULT_SESSION_TTL_MS,
  /** When the account was read: a password change made after that must kill this token. */
  now: number = Date.now()
): string {
  const payload: SessionTokenPayload = {
    userId: input.userId,
    username: input.username.toLowerCase(),
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret(secret))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verifies a signed HMAC-SHA256 Bearer token and checks expiration.
 */
export function verifySessionToken(
  token: string,
  secret?: string
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret(secret))
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf-8')
    ) as SessionTokenPayload;
    if (
      !parsed ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}

export function getDefaultSeedAccounts(): DatabaseAccountRecord[] {
  // Opt-in only: Workers don't set NODE_ENV, so a NODE_ENV check would seed public-password accounts in prod.
  if (readAuthEnv('SEED_DEMO_ACCOUNTS') !== '1') return [];
  const now = Date.now();
  return [
    normalizeAccountRecord({
      id: 'acc_huy132001',
      username: 'huy132001',
      passwordHash: hashPassword('werewolf2026'),
      displayName: 'Huy Nguyễn',
      avatar: '🐺',
      region: 'VN',
      elo: 1680,
      matchesPlayed: 14,
      wins: 9,
      bio: 'Thám tử lửa trại kỳ cựu',
      createdAt: now - 86400000 * 5,
      updatedAt: now - 3600000,
    }),
    normalizeAccountRecord({
      id: 'acc_thosandem',
      username: 'thosandem',
      passwordHash: hashPassword('werewolf2026'),
      displayName: 'Thợ Săn Đêm',
      avatar: '🎯',
      region: 'VN',
      elo: 1620,
      matchesPlayed: 8,
      wins: 5,
      bio: 'Chuyên săn sói lúc nửa đêm',
      createdAt: now - 86400000 * 2,
      updatedAt: now - 1800000,
    }),
  ];
}

export function readAccountsDb(dbPath: string): DatabaseAccountRecord[] {
  try {
    if (fs.existsSync(dbPath)) {
      const raw = fs.readFileSync(dbPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item) => normalizeAccountRecord(item as DatabaseAccountRecord));
      }
    }
  } catch {
    // fall through to seed
  }
  const seeded = getDefaultSeedAccounts();
  writeAccountsDb(dbPath, seeded);
  return seeded;
}

export function writeAccountsDb(dbPath: string, accounts: DatabaseAccountRecord[]): void {
  try {
    const tmpPath = `${dbPath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(accounts, null, 2), 'utf-8');
    fs.renameSync(tmpPath, dbPath);
  } catch {
    try {
      fs.writeFileSync(dbPath, JSON.stringify(accounts, null, 2), 'utf-8');
    } catch {
      // ignore write error
    }
  }
}

export function toPublicAccount(acc: DatabaseAccountRecord): PublicAccountRecord {
  const norm = normalizeAccountRecord(acc);
  return {
    id: norm.id,
    username: norm.username,
    displayName: norm.displayName,
    avatar: norm.avatar,
    region: norm.region,
    elo: norm.elo,
    matchesPlayed: norm.matchesPlayed,
    wins: norm.wins,
    schemaVersion: norm.schemaVersion ?? ACCOUNT_SCHEMA_VERSION,
    bio: norm.bio ?? '',
    avatarConfig: norm.avatarConfig,
    stats: norm.stats ?? createDefaultAccountStats(),
    preferences: norm.preferences ?? { lang: 'vi' },
    customFields: norm.customFields,
    lastSeenAt: norm.lastSeenAt ?? norm.updatedAt,
    createdAt: norm.createdAt,
    updatedAt: norm.updatedAt,
  };
}

export const DEMO_ACCOUNT_IDS = ['acc_huy132001', 'acc_thosandem'];
// shortcut: hardcoded one-off purge of draft accounts; replace with an admin delete endpoint if needed again.
export const DRAFT_ACCOUNT_IDS = ['acc_cfguest1112_mx5ubguf', 'acc_cftest9754_mx5u98rr'];

export async function loadAccountsFromStore(store: StateStore): Promise<DatabaseAccountRecord[]> {
  if (store.accounts) return store.accounts.listAll();
  const existing = await store.getJSON<DatabaseAccountRecord[]>('accounts/list');
  if (Array.isArray(existing)) {
    // Purge public-password demo accounts seeded before seeding became opt-in, plus draft accounts.
    const dropDemo = readAuthEnv('SEED_DEMO_ACCOUNTS') !== '1';
    const kept = existing.filter(
      (a) => !DRAFT_ACCOUNT_IDS.includes(a.id) && !(dropDemo && DEMO_ACCOUNT_IDS.includes(a.id))
    );
    if (kept.length !== existing.length) await store.setJSON('accounts/list', kept);
    return kept.map(normalizeAccountRecord);
  }
  const seeded = getDefaultSeedAccounts();
  if (seeded.length > 0) {
    await store.setJSON('accounts/list', seeded);
  }
  return seeded;
}

export async function saveAccountsToStore(
  store: StateStore,
  accounts: DatabaseAccountRecord[]
): Promise<void> {
  await store.setJSON('accounts/list', accounts.map(normalizeAccountRecord));
}

export async function mutateAccountsLocked<T>(
  store: StateStore,
  mutator: (accounts: DatabaseAccountRecord[]) => Promise<{ accounts?: DatabaseAccountRecord[]; result: T }>
): Promise<T> {
  return runWithKeyLock(store, 'accounts/list', async () => {
    const accounts = await loadAccountsFromStore(store);
    const { accounts: nextAccounts, result } = await mutator(accounts);
    if (nextAccounts) {
      await saveAccountsToStore(store, nextAccounts);
    }
    return result;
  });
}

export async function findAccountById(store: StateStore, id: string): Promise<DatabaseAccountRecord | null> {
  if (store.accounts) return store.accounts.getById(id);
  return (await loadAccountsFromStore(store)).find((a) => a.id === id) ?? null;
}

export async function findAccountsByIds(store: StateStore, ids: string[]): Promise<DatabaseAccountRecord[]> {
  if (store.accounts) return store.accounts.getByIds(ids);
  const want = new Set(ids);
  return (await loadAccountsFromStore(store)).filter((a) => want.has(a.id));
}

export async function findAccountByUsername(
  store: StateStore,
  username: string
): Promise<DatabaseAccountRecord | null> {
  const u = username.toLowerCase();
  if (store.accounts) return store.accounts.getByUsername(u);
  return (await loadAccountsFromStore(store)).find((a) => a.username.toLowerCase() === u) ?? null;
}

/** Returns null when the username (case-insensitive) is already taken. */
export async function createAccountInStore(
  store: StateStore,
  account: DatabaseAccountRecord
): Promise<DatabaseAccountRecord | null> {
  if (store.accounts) return store.accounts.create(account);
  return mutateAccountsLocked(store, async (accounts) => {
    if (accounts.some((a) => a.username.toLowerCase() === account.username.toLowerCase())) {
      return { result: null as DatabaseAccountRecord | null };
    }
    return { accounts: [account, ...accounts], result: account as DatabaseAccountRecord | null };
  });
}

async function updateAccountWhere(
  store: StateStore,
  match: (a: DatabaseAccountRecord) => boolean,
  updater: (current: DatabaseAccountRecord) => DatabaseAccountRecord
): Promise<DatabaseAccountRecord | null> {
  return mutateAccountsLocked(store, async (accounts) => {
    const idx = accounts.findIndex(match);
    if (idx === -1) return { result: null as DatabaseAccountRecord | null };
    accounts[idx] = updater(accounts[idx]);
    return { accounts, result: accounts[idx] as DatabaseAccountRecord | null };
  });
}

export function updateAccountById(
  store: StateStore,
  id: string,
  updater: (current: DatabaseAccountRecord) => DatabaseAccountRecord
): Promise<DatabaseAccountRecord | null> {
  if (store.accounts) return store.accounts.updateById(id, updater);
  return updateAccountWhere(store, (a) => a.id === id, updater);
}

/** Every session signed before `at` is refused from now on: the same mechanism a password change uses. */
export function endAccountSessions(store: StateStore, id: string, at: number): Promise<DatabaseAccountRecord | null> {
  return updateAccountById(store, id, (account) => {
    account.passwordChangedAt = at;
    account.updatedAt = at;
    return account;
  });
}

export async function deleteAccountById(store: StateStore, id: string): Promise<boolean> {
  if (store.accounts) return store.accounts.deleteById(id);
  return mutateAccountsLocked(store, async (accounts) => {
    const next = accounts.filter((a) => a.id !== id);
    if (next.length === accounts.length) return { result: false };
    return { accounts: next, result: true };
  });
}

export async function queryPublicAccounts(
  store: StateStore,
  options: AccountQueryOptions = {}
): Promise<{ accounts: PublicAccountRecord[]; total: number; limit: number; offset: number; hasMore: boolean }> {
  const query = String(options.q || '').trim().toLowerCase();
  const region = options.region;
  const sort = options.sort || 'elo';
  const limit = Math.max(1, Math.min(200, Math.round(options.limit ?? 50)));
  const offset = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.round(options.offset ?? 0)));

  let page: DatabaseAccountRecord[];
  let total: number;
  if (store.accounts) {
    const res = await store.accounts.query({ q: query, region, sort, limit, offset, playedOnly: options.playedOnly });
    page = res.accounts;
    total = res.total;
  } else {
    let filtered = await loadAccountsFromStore(store);
    if (region) filtered = filtered.filter((a) => a.region === region);
    if (options.playedOnly) filtered = filtered.filter((a) => a.matchesPlayed > 0);
    if (query) {
      filtered = filtered.filter(
        (a) =>
          a.displayName.toLowerCase().includes(query) ||
          a.id.toLowerCase() === query
      );
    }
    filtered.sort((a, b) => {
      if (sort === 'wins') return b.wins - a.wins || b.elo - a.elo;
      if (sort === 'recent') return (b.lastSeenAt ?? b.updatedAt) - (a.lastSeenAt ?? a.updatedAt);
      return b.elo - a.elo || b.wins - a.wins;
    });
    total = filtered.length;
    page = filtered.slice(offset, offset + limit);
  }

  const accounts = page.map(toPublicAccount);
  return { accounts, total, limit, offset, hasMore: offset + accounts.length < total };
}

/** Pure ELO/stats math shared by every accounts backend. */
export function applyEloDeltaToAccount(
  acc: DatabaseAccountRecord,
  upd: EloAccountUpdateEntry,
  now: number
): DatabaseAccountRecord {
  const clampedDelta = Math.max(-80, Math.min(80, Math.round(upd.delta)));
  acc.elo = Math.max(0, Math.min(10000, acc.elo + clampedDelta));
  acc.matchesPlayed += 1;
  const stats = normalizeAccountStats(acc.stats);
  if (upd.won) {
    acc.wins = Math.min(acc.matchesPlayed, acc.wins + 1);
    stats.currentStreak += 1;
    if (stats.currentStreak > stats.bestStreak) {
      stats.bestStreak = stats.currentStreak;
    }
    if (upd.faction === 'werewolves') stats.wolfWins += 1;
    else if (upd.faction === 'third_party') stats.thirdPartyWins += 1;
    else stats.villageWins += 1;
  } else if (!upd.draw) {
    stats.currentStreak = 0;
  }
  if (upd.roleId && /^[a-z0-9_]{1,32}$/i.test(upd.roleId)) {
    stats.rolesPlayed[upd.roleId] = (stats.rolesPlayed[upd.roleId] || 0) + 1;
  }
  acc.stats = stats;
  acc.lastSeenAt = now;
  acc.updatedAt = now;
  return acc;
}

export async function applyOnlineMatchEloUpdates(
  store: StateStore,
  updates: EloAccountUpdateEntry[]
): Promise<void> {
  const accountUpdates = updates.filter((u) => u.userId.startsWith('acc_'));
  if (accountUpdates.length === 0) return;

  if (store.accounts) {
    await store.accounts.applyEloUpdates(accountUpdates, Date.now());
    return;
  }

  await mutateAccountsLocked(store, async (accounts) => {
    const byId = new Map(accountUpdates.map((u) => [u.userId, u]));
    let mutated = false;
    const now = Date.now();
    for (const acc of accounts) {
      const upd = byId.get(acc.id);
      if (!upd) continue;
      applyEloDeltaToAccount(acc, upd, now);
      mutated = true;
    }
    return { accounts: mutated ? accounts : undefined, result: undefined };
  });
}
