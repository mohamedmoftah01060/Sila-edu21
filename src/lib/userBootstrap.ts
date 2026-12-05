import type { ProfileSetupStatus } from '../types/sila';

function clampUtf8(value: string, maxChars: number): string {
  return Array.from(value.trim()).slice(0, maxChars).join('');
}

export function parseProfileSetupStatus(raw: unknown): ProfileSetupStatus | undefined {
  return raw === 'pending' || raw === 'skipped' || raw === 'completed' ? raw : undefined;
}

export function resolveEffectiveProfileSetupStatus(
  profile:
    | {
        role?: unknown;
        profile_setup_status?: unknown;
        disclaimer_accepted?: unknown;
      }
    | null
    | undefined
): ProfileSetupStatus {
  if (!profile) return 'pending';
  if (profile.role === 'super_admin') return 'completed';
  const explicit = parseProfileSetupStatus(profile.profile_setup_status);
  if (explicit) return explicit;
  return profile.disclaimer_accepted ? 'completed' : 'pending';
}

export function resolveSafeFullName(params: {
  displayName?: string | null;
  username?: string | null;
  email?: string | null;
  isOwner?: boolean;
}): string {
  const fromDisplay = clampUtf8(params.displayName || '', 120);
  if (Array.from(fromDisplay).length >= 2) {
    return fromDisplay;
  }

  const fromUsername = clampUtf8((params.username || '').replace(/^@+/, ''), 120);
  if (Array.from(fromUsername).length >= 2) {
    return fromUsername;
  }

  const emailLocal = clampUtf8(((params.email || '').split('@')[0] || '').trim(), 120);
  if (Array.from(emailLocal).length >= 2) {
    return emailLocal;
  }

  return params.isOwner ? 'Sila edu Super Admin' : 'Sila edu User';
}

export function normalizeUsernameValue(raw?: string | null): string {
  return String(raw || '').trim().toLowerCase().replace(/^@+/, '');
}

export function isValidUsernameValue(username: string): boolean {
  return /^[a-z0-9._]{3,30}$/.test(username) && /[a-z0-9]/.test(username);
}

export function normalizeBootUsername(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const normalized = normalizeUsernameValue(raw);
  return isValidUsernameValue(normalized) ? normalized : undefined;
}

export function resolveSafeTimezone(rawTimezone?: string | null): string {
  const cleaned = clampUtf8(rawTimezone || '', 80);
  if (Array.from(cleaned).length >= 2) return cleaned;
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const clamped = clampUtf8(detected || '', 80);
    if (Array.from(clamped).length >= 2) return clamped;
  } catch {
    // Ignore Intl errors in restricted environments
  }
  return 'UTC';
}

export interface InitialUserDocBuildInput<TTimestamp> {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  username?: string | null;
  timezone?: string | null;
  emailVerified: boolean;
  agreedLegal?: boolean;
  isOwner?: boolean;
  includeLastLoginAt?: boolean;
  nowToken: TTimestamp;
}

export function buildInitialUserDocPayload<TTimestamp>(
  input: InitialUserDocBuildInput<TTimestamp>
): Record<string, unknown> {
  const isOwner = Boolean(input.isOwner && input.emailVerified);
  const validUsername = normalizeBootUsername(input.username);
  const fullName = resolveSafeFullName({
    displayName: input.displayName,
    username: validUsername,
    email: input.email,
    isOwner,
  });
  const legalAccepted = Boolean(input.agreedLegal || isOwner);

  const payload: Record<string, unknown> = {
    uid: input.uid,
    role: isOwner ? 'super_admin' : 'student',
    full_name: fullName,
    displayName: fullName,
    avatar_url: clampUtf8(input.photoURL || '', 2000),
    country: isOwner ? 'Egypt' : '',
    city: isOwner ? 'Cairo' : '',
    timezone: resolveSafeTimezone(input.timezone),
    bio: isOwner ? 'Platform Owner & Super Administrator' : '',
    experiences: '',
    certificates: '',
    academy_licenses: '',
    working_days: [],
    working_hours: '',
    is_verified: isOwner,
    email_verified: Boolean(input.emailVerified),
    disclaimer_accepted: legalAccepted,
    terms_accepted: legalAccepted,
    privacy_accepted: legalAccepted,
    profile_setup_status: isOwner ? 'completed' : 'pending',
    subscription_status: isOwner ? 'active' : 'none',
    ...(isOwner ? { subscription_plan: 'annual' } : {}),
    account_status: 'active',
    is_deleted: false,
    academy_branches: [],
    academy_staff: [],
    ...(input.includeLastLoginAt === false ? {} : { last_login_at: input.nowToken }),
    created_at: input.nowToken,
    updated_at: input.nowToken,
  };

  if (validUsername) {
    payload.username = validUsername;
    payload.usernameNormalized = validUsername;
  }

  return payload;
}

export function buildInitialPrivateInfoPayload<TTimestamp>(params: {
  uid: string;
  email?: string | null;
  phone?: string | null;
  username?: string | null;
  nowToken: TTimestamp;
}): Record<string, unknown> {
  const validUsername = normalizeBootUsername(params.username);
  const payload: Record<string, unknown> = {
    uid: params.uid,
    email: clampUtf8(params.email || '', 200),
    phone: clampUtf8(params.phone || '', 40),
    last_login_at: params.nowToken,
    updated_at: params.nowToken,
  };
  if (validUsername) {
    payload.username = validUsername;
  }
  return payload;
}

export function parseOptionalFirestoreDate(value: unknown): Date | undefined {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value;
  }
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      const parsed = (value as { toDate: () => Date }).toDate();
      return parsed instanceof Date && !Number.isNaN(parsed.getTime()) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  if (
    typeof value === 'object' &&
    'seconds' in value &&
    typeof (value as { seconds?: unknown }).seconds === 'number'
  ) {
    const secs = (value as { seconds: number }).seconds;
    const ns =
      'nanoseconds' in value && typeof (value as { nanoseconds?: unknown }).nanoseconds === 'number'
        ? (value as { nanoseconds: number }).nanoseconds
        : 0;
    const parsed = new Date(secs * 1000 + Math.floor(ns / 1_000_000));
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }
  return undefined;
}

function safeTimeMs(value?: Date | null): number {
  if (!(value instanceof Date)) return 0;
  const ms = value.getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function getAdminUserSortTimestampMs(user: {
  last_login_at?: Date | null;
  created_at?: Date | null;
  updated_at?: Date | null;
}): number {
  const createdMs = safeTimeMs(user.created_at);
  if (createdMs > 0) return createdMs;
  const lastLoginMs = safeTimeMs(user.last_login_at);
  if (lastLoginMs > 0) return lastLoginMs;
  return safeTimeMs(user.updated_at);
}

export function sortUsersForAdmin<
  T extends {
    uid: string;
    last_login_at?: Date | null;
    created_at?: Date | null;
    updated_at?: Date | null;
  }
>(users: T[]): T[] {
  return [...users].sort((a, b) => {
    const createdDiff = safeTimeMs(b.created_at) - safeTimeMs(a.created_at);
    if (createdDiff !== 0) return createdDiff;
    const loginDiff = safeTimeMs(b.last_login_at) - safeTimeMs(a.last_login_at);
    if (loginDiff !== 0) return loginDiff;
    const updatedDiff = safeTimeMs(b.updated_at) - safeTimeMs(a.updated_at);
    if (updatedDiff !== 0) return updatedDiff;
    return a.uid.localeCompare(b.uid);
  });
}

export const REQUIRED_USER_DOC_KEYS = [
  'uid',
  'role',
  'full_name',
  'country',
  'city',
  'timezone',
  'is_verified',
  'disclaimer_accepted',
  'subscription_status',
  'created_at',
  'updated_at',
] as const;

export function hasAllRequiredUserDocKeys(existingData: Record<string, unknown>): boolean {
  return REQUIRED_USER_DOC_KEYS.every(
    (key) => existingData[key] !== undefined && existingData[key] !== null
  );
}

export const BRANCH3_ALLOWED_USER_PATCH_KEYS = new Set<string>([
  'role',
  'full_name',
  'displayName',
  'username',
  'usernameNormalized',
  'avatar_url',
  'country',
  'city',
  'timezone',
  'bio',
  'gender',
  'experiences',
  'certificates',
  'certificates_attachments',
  'academy_licenses',
  'academy_licenses_attachments',
  'intro_video',
  'working_days',
  'working_hours',
  'disclaimer_accepted',
  'terms_accepted',
  'privacy_accepted',
  'profile_setup_status',
  'academy_branches',
  'academy_staff',
  'email_verified',
  'last_login_at',
  'updated_at',
]);

export function filterBranch3AllowedUserPatch(
  patch: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!BRANCH3_ALLOWED_USER_PATCH_KEYS.has(key)) continue;
    if (key === 'disclaimer_accepted' && value !== true) continue;
    safe[key] = value;
  }
  return safe;
}

const VALID_SUBSCRIPTION_STATUSES = new Set<string>([
  'none',
  'pending_approval',
  'active',
  'expired',
  'rejected',
]);

export function buildLegacyUserRepairPatch<TTimestamp>(params: {
  uid: string;
  existingData: Record<string, unknown>;
  displayName?: string | null;
  email?: string | null;
  username?: string | null;
  agreedLegal?: boolean;
  isOwner?: boolean;
  nowToken: TTimestamp;
}): Record<string, unknown> {
  const { existingData } = params;
  const patch: Record<string, unknown> = {};

  if (!existingData.uid) patch.uid = params.uid;
  if (!existingData.role) patch.role = params.isOwner ? 'super_admin' : 'student';

  const existingFullName =
    typeof existingData.full_name === 'string' ? existingData.full_name : '';
  const existingName =
    existingFullName.trim().length >= 2
      ? existingFullName
      : typeof existingData.displayName === 'string' && existingData.displayName.trim().length >= 2
      ? existingData.displayName
      : typeof existingData.name === 'string'
      ? existingData.name
      : '';
  if (Array.from(existingFullName.trim()).length < 2) {
    patch.full_name = resolveSafeFullName({
      displayName: params.displayName ?? existingName,
      username:
        (typeof existingData.username === 'string' ? existingData.username : undefined) ??
        params.username,
      email: params.email,
      isOwner: Boolean(params.isOwner),
    });
  }
  const resolvedNameForDisplay =
    typeof patch.full_name === 'string'
      ? patch.full_name
      : existingName.trim();
  const existingDisplayName =
    typeof existingData.displayName === 'string' ? existingData.displayName.trim() : '';
  if (
    Array.from(existingDisplayName).length < 2 &&
    Array.from(resolvedNameForDisplay).length >= 2
  ) {
    patch.displayName = clampUtf8(resolvedNameForDisplay, 120);
  }
  if (typeof existingData.username === 'string' && !existingData.usernameNormalized) {
    const normalizedExisting = normalizeBootUsername(existingData.username);
    if (normalizedExisting && normalizedExisting === existingData.username) {
      patch.usernameNormalized = normalizedExisting;
    }
  }

  if (typeof existingData.country !== 'string') patch.country = '';
  if (typeof existingData.city !== 'string') patch.city = '';
  if (typeof existingData.timezone !== 'string' || existingData.timezone.trim().length < 2) {
    patch.timezone = resolveSafeTimezone();
  }
  if (typeof existingData.is_verified !== 'boolean') patch.is_verified = false;
  if (typeof existingData.disclaimer_accepted !== 'boolean') {
    patch.disclaimer_accepted = Boolean(params.agreedLegal);
  }
  if (
    typeof existingData.subscription_status !== 'string' ||
    !VALID_SUBSCRIPTION_STATUSES.has(existingData.subscription_status)
  ) {
    patch.subscription_status = 'none';
  }
  if (!existingData.account_status) {
    const legacyStatus = existingData.status;
    patch.account_status =
      legacyStatus === 'suspended' || legacyStatus === 'banned' ? legacyStatus : 'active';
  }
  if (typeof existingData.is_deleted !== 'boolean') patch.is_deleted = false;
  if (!existingData.created_at) {
    patch.created_at = params.nowToken;
  }

  return patch;
}

export interface OrphanUserCandidate {
  uid: string;
  inferredName?: string;
}

export function collectOrphanUserCandidates(params: {
  existingUserIds: Iterable<string>;
  candidates: Array<{ uid?: string | null; name?: string | null }>;
  explicitTargetUid?: string | null;
}): OrphanUserCandidate[] {
  const existingSet = new Set<string>();
  for (const id of params.existingUserIds) {
    const clean = String(id || '').trim();
    if (clean) existingSet.add(clean);
  }

  const missingMap = new Map<string, string | undefined>();
  const register = (rawUid?: string | null, rawName?: string | null) => {
    const uid = String(rawUid || '').trim();
    if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid) || existingSet.has(uid)) return;
    const candidateName = String(rawName || '').trim();
    const prevName = missingMap.get(uid);
    if (!prevName && Array.from(candidateName).length >= 2) {
      missingMap.set(uid, clampUtf8(candidateName, 120));
    } else if (!missingMap.has(uid)) {
      missingMap.set(uid, undefined);
    }
  };

  for (const item of params.candidates) {
    register(item.uid, item.name);
  }
  if (params.explicitTargetUid) {
    register(params.explicitTargetUid, undefined);
  }

  return Array.from(missingMap.entries()).map(([uid, inferredName]) => ({
    uid,
    inferredName,
  }));
}

