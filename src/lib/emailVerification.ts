export interface EmailVerificationGateInput {
  hasUser: boolean;
  verificationChecked: boolean;
  emailVerified: boolean;
}

export interface EmailVerificationGateState {
  isAuthenticatedAndVerified: boolean;
  needsEmailVerification: boolean;
  isPendingVerificationGate: boolean;
}

export interface ActionCodeSettingsLike {
  url: string;
  handleCodeInApp: boolean;
}

const INVALIDATED_AUTH_ERROR_CODES = [
  'auth/user-not-found',
  'auth/user-token-expired',
  'auth/user-disabled',
  'auth/invalid-user-token',
  'auth/token-expired',
  'auth/session-expired',
] as const;

const CONTINUE_URI_ERROR_CODES = [
  'auth/unauthorized-continue-uri',
  'auth/invalid-continue-uri',
  'auth/missing-continue-uri',
  'auth/invalid-dynamic-link-domain',
] as const;

export function extractFirebaseAuthCode(err: unknown): string {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').trim()
      : '';
  if (rawCode.startsWith('auth/')) {
    return rawCode;
  }
  const message = err instanceof Error ? err.message : String(err || '');
  const match = message.match(/\b(auth\/[a-z0-9-]+)\b/i);
  return match?.[1] ? match[1].toLowerCase() : '';
}

export function extractAuthErrorCodeOrMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = err instanceof Error ? err.message : String(err || '');
  return `${code} ${message}`.toLowerCase();
}

export function isContinueUriAuthError(err: unknown): boolean {
  const code = extractFirebaseAuthCode(err);
  if (code && CONTINUE_URI_ERROR_CODES.includes(code as (typeof CONTINUE_URI_ERROR_CODES)[number])) {
    return true;
  }
  const normalized = extractAuthErrorCodeOrMessage(err);
  return CONTINUE_URI_ERROR_CODES.some((c) => normalized.includes(c));
}

const EPHEMERAL_PREVIEW_HOST_PATTERNS = [
  /\.run\.app$/i,
  /\.aistudio\.google\.com$/i,
  /\.googleusercontent\.com$/i,
  /\.webcontainer\.io$/i,
  /^\d{1,3}(?:\.\d{1,3}){3}$/,
] as const;

export function isEphemeralPreviewOrigin(origin?: string | null): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin.trim());
    if (parsed.hostname === '127.0.0.1') return false;
    return EPHEMERAL_PREVIEW_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname));
  } catch {
    return false;
  }
}

export function buildActionCodeSettings(options: {
  origin?: string | null;
  authDomain: string;
  isNative?: boolean;
  rejectedOrigins?: ReadonlySet<string> | null;
}): ActionCodeSettingsLike {
  const cleanAuthDomain = options.authDomain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const fallbackOrigin = `https://${cleanAuthDomain}`;

  if (!options.isNative && options.origin) {
    const rawOrigin = options.origin.trim();
    if (rawOrigin && rawOrigin.toLowerCase() !== 'null') {
      try {
        const parsed = new URL(rawOrigin);
        if (
          (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          Boolean(parsed.hostname) &&
          !isEphemeralPreviewOrigin(parsed.origin) &&
          !options.rejectedOrigins?.has(parsed.origin)
        ) {
          return {
            url: parsed.origin,
            handleCodeInApp: false,
          };
        }
      } catch {
        // Fall back to configured Firebase authDomain below
      }
    }
  }

  return {
    url: fallbackOrigin,
    handleCodeInApp: false,
  };
}

export function isTooManyRequestsAuthError(err: unknown): boolean {
  const code = extractFirebaseAuthCode(err);
  if (code === 'auth/too-many-requests') return true;
  return extractAuthErrorCodeOrMessage(err).includes('auth/too-many-requests');
}

export type EmailCooldownKind = 'sent' | 'rate_limited';

export interface EmailCooldownRecord {
  until: number;
  kind: EmailCooldownKind;
  strikes: number;
  updatedAt: number;
}

export const EMAIL_SENT_COOLDOWN_MS = 60_000;
const RATE_LIMIT_BACKOFF_STEPS_MS = [120_000, 300_000, 600_000, 900_000] as const;
const STRIKE_RETENTION_MS = 30 * 60_000;

export function computeRateLimitCooldownMs(strikes: number): number {
  const idx = Math.max(0, Math.min(RATE_LIMIT_BACKOFF_STEPS_MS.length - 1, Math.floor(strikes) - 1));
  return RATE_LIMIT_BACKOFF_STEPS_MS[idx];
}

export function buildEmailCooldownKeys(prefix: string, params: { uid?: string | null; email?: string | null }): string[] {
  const keys: string[] = [];
  const cleanUid = params.uid?.trim();
  const cleanEmail = params.email?.trim().toLowerCase();
  if (cleanUid) keys.push(`${prefix}uid_${cleanUid}`);
  if (cleanEmail) keys.push(`${prefix}email_${cleanEmail}`);
  return keys;
}

export type MinimalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readEmailCooldown(
  storages: Array<MinimalStorage | null | undefined>,
  keys: string[],
  now = Date.now()
): EmailCooldownRecord | null {
  if (keys.length === 0) return null;
  let bestActive: EmailCooldownRecord | null = null;
  let latestStrikes = 0;
  let latestUpdatedAt = 0;

  for (const storage of storages) {
    if (!storage) continue;
    for (const key of keys) {
      try {
        const raw = storage.getItem(key);
        if (!raw) continue;
        let parsed: Partial<EmailCooldownRecord> | null = null;
        if (raw.startsWith('{')) {
          parsed = JSON.parse(raw) as Partial<EmailCooldownRecord>;
        } else {
          const num = Number(raw);
          if (Number.isFinite(num) && num > 0) {
            parsed = { until: num, kind: 'sent', strikes: 0, updatedAt: num };
          }
        }
        const until = Number(parsed?.until || 0);
        const strikes = Number.isFinite(Number(parsed?.strikes)) ? Math.max(0, Number(parsed?.strikes)) : 0;
        const updatedAt = Number(parsed?.updatedAt || until || 0);
        const kind: EmailCooldownKind = parsed?.kind === 'rate_limited' ? 'rate_limited' : 'sent';

        if (until > now) {
          const candidate: EmailCooldownRecord = { until, kind, strikes, updatedAt };
          if (
            !bestActive ||
            candidate.until > bestActive.until ||
            (candidate.kind === 'rate_limited' && bestActive.kind !== 'rate_limited')
          ) {
            bestActive = candidate;
          }
        } else if (strikes > 0 && now - updatedAt <= STRIKE_RETENTION_MS) {
          if (updatedAt >= latestUpdatedAt) {
            latestUpdatedAt = updatedAt;
            latestStrikes = Math.max(latestStrikes, strikes);
          }
        } else {
          storage.removeItem(key);
        }
      } catch {
        // Ignore restricted or malformed storage
      }
    }
  }

  if (bestActive) return bestActive;
  if (latestStrikes > 0) {
    return { until: 0, kind: 'rate_limited', strikes: latestStrikes, updatedAt: latestUpdatedAt };
  }
  return null;
}

export function recordEmailCooldown(
  storages: Array<MinimalStorage | null | undefined>,
  keys: string[],
  kind: EmailCooldownKind,
  now = Date.now()
): EmailCooldownRecord {
  const existing = readEmailCooldown(storages, keys, now);
  const nextStrikes = kind === 'rate_limited' ? (existing?.strikes ?? 0) + 1 : 0;
  const durationMs =
    kind === 'rate_limited' ? computeRateLimitCooldownMs(nextStrikes) : EMAIL_SENT_COOLDOWN_MS;
  const record: EmailCooldownRecord = {
    until: now + durationMs,
    kind,
    strikes: nextStrikes,
    updatedAt: now,
  };
  const serialized = JSON.stringify(record);

  for (const storage of storages) {
    if (!storage) continue;
    for (const key of keys) {
      try {
        storage.setItem(key, serialized);
      } catch {
        // Ignore restricted storage
      }
    }
  }
  return record;
}

export function isDeletedOrInvalidAuthError(err: unknown): boolean {
  const normalized = extractAuthErrorCodeOrMessage(err);
  if (!normalized.trim()) return false;
  return INVALIDATED_AUTH_ERROR_CODES.some((code) => normalized.includes(code));
}

export function isTransientNetworkAuthError(err: unknown): boolean {
  const normalized = extractAuthErrorCodeOrMessage(err);
  return normalized.includes('auth/network-request-failed');
}

export function resolveEmailVerificationGateState(
  input: EmailVerificationGateInput
): EmailVerificationGateState {
  if (!input.hasUser) {
    return {
      isAuthenticatedAndVerified: false,
      needsEmailVerification: false,
      isPendingVerificationGate: false,
    };
  }

  const isAuthenticatedAndVerified = Boolean(input.verificationChecked && input.emailVerified);
  const needsEmailVerification = Boolean(input.verificationChecked && !input.emailVerified);
  const isPendingVerificationGate = Boolean(!input.verificationChecked || !input.emailVerified);

  return {
    isAuthenticatedAndVerified,
    needsEmailVerification,
    isPendingVerificationGate,
  };
}

export function clearStaleAuthStorageKeys(
  storage: Pick<Storage, 'removeItem'> | null | undefined
): void {
  if (!storage) return;
  const staleKeys = ['sila_pending_username'];
  for (const key of staleKeys) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
}
