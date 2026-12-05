import { ClassEnrollment, UserProfile } from '../types/sila';

export interface TrustedCheckoutPostMessageResult {
  trustedOrigin: boolean;
  reference: string | null;
  isPaymentSuccessSignal: boolean;
}

/**
 * Validates window.postMessage payloads coming from an embedded payment gateway iframe.
 * Enforces strict origin equality against the admin-configured HTTPS checkout URL
 * and only extracts a verified reference string for form pre-fill — NEVER auto-activating
 * a subscription or granting verification client-side.
 */
export function parseTrustedCheckoutPostMessage(params: {
  eventOrigin: string;
  configuredCheckoutUrl?: string;
  data: unknown;
}): TrustedCheckoutPostMessageResult {
  const rawUrl = (params.configuredCheckoutUrl || '').trim();
  if (!rawUrl || !params.eventOrigin) {
    return { trustedOrigin: false, reference: null, isPaymentSuccessSignal: false };
  }

  let expectedOrigin: string;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return { trustedOrigin: false, reference: null, isPaymentSuccessSignal: false };
    }
    expectedOrigin = parsed.origin;
  } catch {
    return { trustedOrigin: false, reference: null, isPaymentSuccessSignal: false };
  }

  if (params.eventOrigin !== expectedOrigin) {
    return { trustedOrigin: false, reference: null, isPaymentSuccessSignal: false };
  }

  if (!params.data || typeof params.data !== 'object' || Array.isArray(params.data)) {
    return { trustedOrigin: true, reference: null, isPaymentSuccessSignal: false };
  }

  const payload = params.data as Record<string, unknown>;
  const rawStatus = typeof payload.status === 'string'
    ? payload.status
    : typeof payload.event === 'string'
    ? payload.event
    : '';
  const status = rawStatus.trim().toLowerCase();

  const candidateRef = [
    payload.transaction_reference,
    payload.tx_reference,
    payload.reference,
    payload.id,
  ].find((v) => typeof v === 'string' && v.trim().length >= 6 && v.trim().length <= 120);

  const reference =
    typeof candidateRef === 'string'
      ? candidateRef.trim().replace(/[\r\n\t]+/g, ' ')
      : null;

  const isPaymentSuccessSignal = Boolean(
    reference &&
      (status === 'paid' || status === 'success' || status === 'payment_success')
  );

  return {
    trustedOrigin: true,
    reference,
    isPaymentSuccessSignal,
  };
}

export const STANDARD_USER_ROLES: ReadonlyArray<Exclude<UserProfile['role'], 'super_admin'>> = [
  'student',
  'parent',
  'instructor',
  'academy',
];

export function getAvailableRoleChoices(params: {
  isSuperAdmin: boolean;
  profileRole?: UserProfile['role'] | null;
  isEmailVerified?: boolean;
}): Array<UserProfile['role']> {
  if (
    params.isSuperAdmin &&
    params.isEmailVerified !== false &&
    params.profileRole === 'super_admin'
  ) {
    return [...STANDARD_USER_ROLES, 'super_admin'];
  }
  return [...STANDARD_USER_ROLES];
}

export function sanitizeStandardRoleSelection(
  requestedRole: string | null | undefined,
  fallback: Exclude<UserProfile['role'], 'super_admin'> = 'student'
): Exclude<UserProfile['role'], 'super_admin'> {
  if (
    requestedRole === 'student' ||
    requestedRole === 'parent' ||
    requestedRole === 'instructor' ||
    requestedRole === 'academy'
  ) {
    return requestedRole;
  }
  return fallback;
}

export interface RoleSwitchEligibility {
  allowed: boolean;
  reasonCode?:
    | 'super_admin'
    | 'verified_badge'
    | 'active_or_pending_subscription'
    | 'has_listing_credits'
    | 'has_used_free_listings';
}

export function canUserSwitchStandardRole(
  profile: Pick<
    UserProfile,
    | 'role'
    | 'is_verified'
    | 'subscription_status'
    | 'active_subscription_id'
    | 'listing_credits'
    | 'free_listings_used'
  >
): RoleSwitchEligibility {
  if (profile.role === 'super_admin') {
    return { allowed: false, reasonCode: 'super_admin' };
  }
  return { allowed: true };
}

export function findQualifyingEnrollmentForRating(params: {
  enrollments: Pick<
    ClassEnrollment,
    | 'id'
    | 'student_id'
    | 'provider_id'
    | 'listing_id'
    | 'payment_status'
    | 'attendance_status'
    | 'sessions_consumed'
    | 'is_deleted'
  >[];
  raterUid: string;
  targetType: 'provider' | 'listing';
  providerId: string;
  listingId?: string;
}): Pick<
  ClassEnrollment,
  | 'id'
  | 'student_id'
  | 'provider_id'
  | 'listing_id'
  | 'payment_status'
  | 'attendance_status'
  | 'sessions_consumed'
  | 'is_deleted'
> | null {
  const { enrollments, raterUid, targetType, providerId, listingId } = params;
  if (!raterUid || !providerId) return null;
  if (targetType === 'listing' && !listingId) return null;

  return (
    enrollments.find((e) => {
      if (e.is_deleted) return false;
      if (e.student_id !== raterUid) return false;
      if (e.provider_id !== providerId) return false;
      if (e.payment_status !== 'approved') return false;
      if (targetType === 'listing' && e.listing_id !== listingId) return false;
      const attended =
        e.attendance_status === 'attended' ||
        e.attendance_status === 'completed' ||
        (e.sessions_consumed ?? 0) >= 1;
      return attended;
    }) ?? null
  );
}
