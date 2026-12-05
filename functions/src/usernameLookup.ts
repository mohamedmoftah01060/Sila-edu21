import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

export const USERNAME_LOOKUP_GENERIC_ERROR =
  'Invalid login credentials. Please check your username or email and try again.';

export const USERNAME_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const USERNAME_IP_MAX_ATTEMPTS = 20;
export const USERNAME_KEY_MAX_ATTEMPTS = 8;
export const USERNAME_AVAILABILITY_IP_MAX_ATTEMPTS = 40;

export function normalizeUsernameForLookup(raw?: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
}

export function isValidUsernameForLookup(username: string): boolean {
  return /^[a-z0-9._]{3,30}$/.test(username) && /[a-z0-9]/.test(username);
}

export function extractClientIpHash(params: {
  forwardedFor?: string | string[] | null;
  remoteAddress?: string | null;
}): string {
  const rawHeader = Array.isArray(params.forwardedFor)
    ? params.forwardedFor[0]
    : params.forwardedFor;
  const firstHop = String(rawHeader || '')
    .split(',')[0]
    .trim();
  const ip = firstHop || String(params.remoteAddress || '').trim() || 'unknown';
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

export interface RateLimitStore {
  consumeBucket(params: {
    bucketKey: string;
    maxAttempts: number;
    windowMs: number;
    nowMs: number;
  }): Promise<{ allowed: boolean; remaining: number }>;
}

export function createFirestoreRateLimitStore(db: Firestore): RateLimitStore {
  return {
    async consumeBucket({ bucketKey, maxAttempts, windowMs, nowMs }) {
      const ref = db.collection('_rate_limits').doc(bucketKey);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists ? snap.data() || {} : {};
        const windowStart =
          typeof data.window_start_ms === 'number' && Number.isFinite(data.window_start_ms)
            ? data.window_start_ms
            : 0;
        const prevCount =
          typeof data.count === 'number' && Number.isFinite(data.count) ? data.count : 0;

        const isFreshWindow = nowMs - windowStart >= windowMs || windowStart <= 0;
        const nextWindowStart = isFreshWindow ? nowMs : windowStart;
        const nextCount = isFreshWindow ? 1 : prevCount + 1;

        if (nextCount > maxAttempts) {
          tx.set(
            ref,
            {
              window_start_ms: nextWindowStart,
              count: prevCount,
              blocked_at_ms: nowMs,
            },
            { merge: true }
          );
          return { allowed: false, remaining: 0 };
        }

        tx.set(ref, {
          window_start_ms: nextWindowStart,
          count: nextCount,
          updated_at_ms: nowMs,
        });
        return { allowed: true, remaining: Math.max(0, maxAttempts - nextCount) };
      });
    },
  };
}

export type UsernameLookupErrorCode =
  | 'resource-exhausted'
  | 'invalid-argument';

export class UsernameLookupError extends Error {
  code: UsernameLookupErrorCode;

  constructor(code: UsernameLookupErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface UsernameLookupDataSource {
  getUsernameUid(username: string): Promise<string | null>;
  getPrivateEmail(uid: string): Promise<string | null>;
  getAuthEmail?(uid: string): Promise<string | null>;
}

export function createFirestoreUsernameDataSource(
  db: Firestore,
  authEmailLookup?: (uid: string) => Promise<string | null>
): UsernameLookupDataSource {
  return {
    async getUsernameUid(username: string) {
      const snap = await db.collection('usernames').doc(username).get();
      if (!snap.exists) return null;
      const uid = String(snap.data()?.uid || '').trim();
      return uid || null;
    },
    async getPrivateEmail(uid: string) {
      const privSnap = await db.collection('users').doc(uid).collection('private').doc('info').get();
      if (!privSnap.exists) return null;
      const email = String(privSnap.data()?.email || '').trim().toLowerCase();
      return email && email.includes('@') ? email : null;
    },
    ...(authEmailLookup ? { getAuthEmail: authEmailLookup } : {}),
  };
}

export async function resolveUsernameToEmailCore(params: {
  rawUsername: unknown;
  ipHash: string;
  rateLimiter: RateLimitStore;
  dataSource: UsernameLookupDataSource;
  nowMs?: number;
}): Promise<{ email: string }> {
  const nowMs = params.nowMs ?? Date.now();
  const cleanUsername = normalizeUsernameForLookup(params.rawUsername);

  const ipLimit = await params.rateLimiter.consumeBucket({
    bucketKey: `uname_login_ip_${params.ipHash}`,
    maxAttempts: USERNAME_IP_MAX_ATTEMPTS,
    windowMs: USERNAME_RATE_LIMIT_WINDOW_MS,
    nowMs,
  });
  if (!ipLimit.allowed) {
    throw new UsernameLookupError(
      'resource-exhausted',
      'Too many login attempts. Please wait a few minutes and try again.'
    );
  }

  if (!isValidUsernameForLookup(cleanUsername)) {
    throw new UsernameLookupError('invalid-argument', USERNAME_LOOKUP_GENERIC_ERROR);
  }

  const usernameHash = createHash('sha256').update(cleanUsername).digest('hex').slice(0, 32);
  const unameLimit = await params.rateLimiter.consumeBucket({
    bucketKey: `uname_login_key_${usernameHash}`,
    maxAttempts: USERNAME_KEY_MAX_ATTEMPTS,
    windowMs: USERNAME_RATE_LIMIT_WINDOW_MS,
    nowMs,
  });
  if (!unameLimit.allowed) {
    throw new UsernameLookupError(
      'resource-exhausted',
      'Too many login attempts. Please wait a few minutes and try again.'
    );
  }

  const uid = await params.dataSource.getUsernameUid(cleanUsername);
  if (!uid) {
    throw new UsernameLookupError('invalid-argument', USERNAME_LOOKUP_GENERIC_ERROR);
  }

  let email = await params.dataSource.getPrivateEmail(uid);
  if (!email && params.dataSource.getAuthEmail) {
    email = await params.dataSource.getAuthEmail(uid);
  }

  if (!email || !email.includes('@')) {
    throw new UsernameLookupError('invalid-argument', USERNAME_LOOKUP_GENERIC_ERROR);
  }

  return { email };
}

export async function checkUsernameAvailabilityCore(params: {
  rawUsername: unknown;
  ipHash: string;
  rateLimiter: RateLimitStore;
  dataSource: Pick<UsernameLookupDataSource, 'getUsernameUid'>;
  nowMs?: number;
}): Promise<{ available: boolean }> {
  const nowMs = params.nowMs ?? Date.now();
  const ipLimit = await params.rateLimiter.consumeBucket({
    bucketKey: `uname_avail_ip_${params.ipHash}`,
    maxAttempts: USERNAME_AVAILABILITY_IP_MAX_ATTEMPTS,
    windowMs: USERNAME_RATE_LIMIT_WINDOW_MS,
    nowMs,
  });
  if (!ipLimit.allowed) {
    throw new UsernameLookupError(
      'resource-exhausted',
      'Too many username checks. Please wait a few minutes and try again.'
    );
  }

  const cleanUsername = normalizeUsernameForLookup(params.rawUsername);
  if (!isValidUsernameForLookup(cleanUsername)) {
    return { available: false };
  }

  const existingUid = await params.dataSource.getUsernameUid(cleanUsername);
  return { available: !existingUid };
}
