import {
  getLocalizedPlanLabel,
  getLocalizedRoleLabel,
  getLocalizedStatusLabel,
  getTranslation,
  TranslationKey,
} from '../i18n/translations';
import {
  ChatThread,
  ClassEnrollment,
  CourseGroup,
  Listing,
  ListingStatus,
  MeetingRoom,
  SoftDeleteOptionsConfig,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  UserProfile,
} from '../types/sila';
import { evaluateAccountRestriction } from './accountStatus';
import { normalizeAppLanguage } from './languages';
import { isListingExpired } from './listingQuotas';

export interface ReasonValidationResult {
  valid: boolean;
  cleanReason: string;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
}

export function formatUserRecoveryError(
  result: { errorKey?: TranslationKey; errorAr?: string; errorEn?: string },
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (result.errorKey) {
    return getTranslation(safeLang, result.errorKey);
  }
  return safeLang === 'ar'
    ? result.errorAr || result.errorEn || ''
    : result.errorEn || result.errorAr || '';
}

export function validateAdminActionReason(rawReason: string): ReasonValidationResult {
  const trimmed = String(rawReason || '').trim();
  const codePoints = Array.from(trimmed);
  if (codePoints.length < 3) {
    return {
      valid: false,
      cleanReason: trimmed,
      errorKey: 'adminReasonErrTooShort',
      errorAr: 'يرجى كتابة سبب واضح للإجراء (3 أحرف على الأقل) لتوثيقه في سجل التدقيق.',
      errorEn: 'Please provide an action reason (at least 3 characters) for the audit log.',
    };
  }
  const clamped = codePoints.slice(0, 600).join('');
  return {
    valid: true,
    cleanReason: clamped,
  };
}

export interface ChatPartyPatchResult {
  role: 'student' | 'provider';
  otherPartyId: string;
  otherPartyName: string;
  patch: { student_hidden: boolean } | { provider_hidden: boolean };
  sharedPartyPreserved: true;
}

/**
 * Builds a single-party recovery patch for a shared chat thread.
 * Strictly modifies ONLY the target user's visibility field so the other
 * party's hidden/cleared state and shared agreement terms are never overwritten.
 */
export function buildChatPartyRecoveryPatch(
  chat: ChatThread,
  targetUid: string
): ChatPartyPatchResult | null {
  if (!targetUid) return null;
  if (chat.student_id === targetUid) {
    if (!chat.student_hidden) return null;
    return {
      role: 'student',
      otherPartyId: chat.provider_id,
      otherPartyName: chat.provider_name,
      patch: { student_hidden: false },
      sharedPartyPreserved: true,
    };
  }
  if (chat.provider_id === targetUid) {
    if (!chat.provider_hidden) return null;
    return {
      role: 'provider',
      otherPartyId: chat.student_id,
      otherPartyName: chat.student_name,
      patch: { provider_hidden: false },
      sharedPartyPreserved: true,
    };
  }
  return null;
}

/**
 * Builds a single-party soft-hide patch for a shared chat thread.
 * Never deletes the shared document or modifies the other party's view.
 */
export function buildChatPartySoftHidePatch(
  chat: ChatThread,
  targetUid: string
): ChatPartyPatchResult | null {
  if (!targetUid) return null;
  if (chat.student_id === targetUid) {
    if (chat.student_hidden) return null;
    return {
      role: 'student',
      otherPartyId: chat.provider_id,
      otherPartyName: chat.provider_name,
      patch: { student_hidden: true },
      sharedPartyPreserved: true,
    };
  }
  if (chat.provider_id === targetUid) {
    if (chat.provider_hidden) return null;
    return {
      role: 'provider',
      otherPartyId: chat.student_id,
      otherPartyName: chat.student_name,
      patch: { provider_hidden: true },
      sharedPartyPreserved: true,
    };
  }
  return null;
}

export interface EnrollmentPartyPatchResult {
  role: 'student' | 'provider';
  otherPartyId: string;
  otherPartyName: string;
  patch: Record<string, boolean>;
  clearGlobalSoftDelete: boolean;
  sharedPartyPreserved: true;
}

/**
 * Builds a single-party hide/recover patch for a shared ClassEnrollment record.
 * Never modifies payment_status, attendance_status, scheduled_time, or the
 * other participant's visibility flag.
 */
export function buildEnrollmentPartyPatch(
  enrollment: ClassEnrollment,
  targetUid: string,
  mode: 'hide' | 'recover'
): EnrollmentPartyPatchResult | null {
  if (!targetUid) return null;
  const isStudent = enrollment.student_id === targetUid;
  const isProvider = enrollment.provider_id === targetUid;
  if (!isStudent && !isProvider) return null;

  const role: 'student' | 'provider' = isStudent ? 'student' : 'provider';
  const otherPartyId = isStudent ? enrollment.provider_id : enrollment.student_id;
  const otherPartyName = isStudent ? enrollment.provider_name : enrollment.student_name;

  if (mode === 'hide') {
    if (isStudent && enrollment.student_hidden) return null;
    if (isProvider && enrollment.provider_hidden) return null;
    return {
      role,
      otherPartyId,
      otherPartyName,
      patch: isStudent ? { student_hidden: true } : { provider_hidden: true },
      clearGlobalSoftDelete: false,
      sharedPartyPreserved: true,
    };
  }

  const patch: Record<string, boolean> = {};
  if (isStudent && enrollment.student_hidden) {
    patch.student_hidden = false;
  }
  if (isProvider && enrollment.provider_hidden) {
    patch.provider_hidden = false;
  }
  const clearGlobalSoftDelete = Boolean(enrollment.is_deleted);
  if (clearGlobalSoftDelete) {
    patch.is_deleted = false;
  }

  if (Object.keys(patch).length === 0) return null;

  return {
    role,
    otherPartyId,
    otherPartyName,
    patch,
    clearGlobalSoftDelete,
    sharedPartyPreserved: true,
  };
}

export type RecoverySafeguardFlag =
  | 'expired_sub'
  | 'expired_listing'
  | 'moderated_listing'
  | 'restricted_owner';

export interface SafeSubscriptionRecoveryResult {
  restoredStatus: SubscriptionRecord['status'];
  expired: boolean;
  wasExpiredSafeguardTriggered: boolean;
}

export function isSubscriptionExpiredAt(
  sub: Pick<
    SubscriptionRecord,
    'status' | 'is_deleted' | 'pre_delete_status' | 'end_date' | 'start_date' | 'duration_days'
  >,
  nowMs = Date.now()
): boolean {
  const effectiveStatus = sub.is_deleted && sub.pre_delete_status ? sub.pre_delete_status : sub.status;
  if (effectiveStatus === 'expired') return true;
  if (sub.end_date instanceof Date && !Number.isNaN(sub.end_date.getTime())) {
    return sub.end_date.getTime() <= nowMs;
  }
  if (
    sub.start_date instanceof Date &&
    !Number.isNaN(sub.start_date.getTime()) &&
    sub.duration_days !== undefined &&
    sub.duration_days > 0
  ) {
    return sub.start_date.getTime() + sub.duration_days * 86_400_000 <= nowMs;
  }
  return false;
}

/**
 * Ensures soft-deleted subscriptions whose validity window already elapsed
 * NEVER recover as 'active'. Preserves accurate dates/metadata while enforcing 'expired'.
 */
export function resolveSafeSubscriptionRecovery(
  sub: Pick<
    SubscriptionRecord,
    'status' | 'is_deleted' | 'pre_delete_status' | 'end_date' | 'start_date' | 'duration_days'
  >,
  nowMs = Date.now()
): SafeSubscriptionRecoveryResult {
  const baseStatus: SubscriptionRecord['status'] =
    sub.pre_delete_status === 'active' ||
    sub.pre_delete_status === 'pending_approval' ||
    sub.pre_delete_status === 'expired' ||
    sub.pre_delete_status === 'rejected'
      ? sub.pre_delete_status
      : sub.status === 'active' ||
          sub.status === 'pending_approval' ||
          sub.status === 'expired' ||
          sub.status === 'rejected'
        ? sub.status
        : 'expired';

  const endPassed =
    sub.end_date instanceof Date &&
    !Number.isNaN(sub.end_date.getTime()) &&
    sub.end_date.getTime() <= nowMs;
  const derivedExpired = isSubscriptionExpiredAt(sub, nowMs);

  if (
    derivedExpired &&
    (baseStatus === 'active' || (baseStatus === 'pending_approval' && endPassed))
  ) {
    return {
      restoredStatus: 'expired',
      expired: true,
      wasExpiredSafeguardTriggered: true,
    };
  }

  return {
    restoredStatus: baseStatus,
    expired: derivedExpired,
    wasExpiredSafeguardTriggered: false,
  };
}

export interface ReconciledUserSubscriptionState {
  subscription_status: SubscriptionStatus;
  subscription_plan: SubscriptionPlan;
  active_subscription_id?: string;
  changed: boolean;
  expiredSafeguardApplied: boolean;
}

/**
 * Computes the authoritative user-level subscription_status / subscription_plan
 * from remaining non-deleted subscriptions so expired or deleted subscriptions
 * can never leave stale 'active' entitlements on a subscriber's profile.
 */
export function reconcileUserSubscriptionProfilePatch(params: {
  user: Pick<
    UserProfile,
    'uid' | 'subscription_status' | 'subscription_plan' | 'listing_credits' | 'active_subscription_id'
  >;
  subscriptions: SubscriptionRecord[];
  excludingSubId?: string;
  nowMs?: number;
}): ReconciledUserSubscriptionState {
  const nowMs = params.nowMs ?? Date.now();
  const ownedActiveSubs = params.subscriptions.filter(
    (s) =>
      s.user_id === params.user.uid &&
      !s.is_deleted &&
      s.id !== params.excludingSubId
  );

  const unexpiredActive = ownedActiveSubs
    .filter((s) => s.status === 'active' && !isSubscriptionExpiredAt(s, nowMs))
    .sort((a, b) => {
      if (a.plan_type === 'annual' && b.plan_type !== 'annual') return -1;
      if (b.plan_type === 'annual' && a.plan_type !== 'annual') return 1;
      const aEnd = a.end_date ? a.end_date.getTime() : 0;
      const bEnd = b.end_date ? b.end_date.getTime() : 0;
      return bEnd - aEnd;
    });

  if (unexpiredActive.length > 0) {
    const best = unexpiredActive[0];
    const changed =
      params.user.subscription_status !== 'active' ||
      params.user.subscription_plan !== best.plan_type ||
      params.user.active_subscription_id !== best.id;
    return {
      subscription_status: 'active',
      subscription_plan: best.plan_type,
      active_subscription_id: best.id,
      changed,
      expiredSafeguardApplied: false,
    };
  }

  // Check if the referenced active_subscription_id (or all owned subs) is expired
  const hasExpiredSub = ownedActiveSubs.some(
    (s) => s.status === 'expired' || isSubscriptionExpiredAt(s, nowMs)
  );
  const hasRemainingCredits =
    params.user.subscription_plan !== 'annual' && Number(params.user.listing_credits ?? 0) >= 1;

  // If the user still holds unused per-listing credits without an expired annual dependency, keep active credits
  const referencedSub = params.user.active_subscription_id
    ? ownedActiveSubs.find((s) => s.id === params.user.active_subscription_id)
    : undefined;
  const referencedSubExpired = Boolean(
    referencedSub && (referencedSub.status === 'expired' || isSubscriptionExpiredAt(referencedSub, nowMs))
  );

  if (
    hasRemainingCredits &&
    params.user.subscription_status === 'active' &&
    !referencedSubExpired &&
    !params.excludingSubId
  ) {
    return {
      subscription_status: 'active',
      subscription_plan: params.user.subscription_plan,
      active_subscription_id: params.user.active_subscription_id,
      changed: false,
      expiredSafeguardApplied: false,
    };
  }

  if (
    hasRemainingCredits &&
    params.user.subscription_status === 'active' &&
    params.excludingSubId &&
    params.user.active_subscription_id !== params.excludingSubId &&
    !referencedSubExpired
  ) {
    return {
      subscription_status: 'active',
      subscription_plan: params.user.subscription_plan,
      active_subscription_id: params.user.active_subscription_id,
      changed: false,
      expiredSafeguardApplied: false,
    };
  }

  let nextStatus: SubscriptionStatus = 'none';
  let nextPlan: SubscriptionPlan = params.user.subscription_plan || 'none';
  if (hasExpiredSub || (params.user.subscription_status === 'active' && ownedActiveSubs.length === 0)) {
    nextStatus = ownedActiveSubs.length === 0 && !params.excludingSubId && params.user.subscription_status !== 'active'
      ? params.user.subscription_status
      : hasExpiredSub || params.user.subscription_status === 'active'
        ? 'expired'
        : 'none';
  } else if (ownedActiveSubs.some((s) => s.status === 'pending_approval')) {
    nextStatus = 'pending_approval';
  } else if (ownedActiveSubs.some((s) => s.status === 'rejected')) {
    nextStatus = 'rejected';
  } else {
    nextStatus = 'none';
    nextPlan = 'none';
  }

  const expiredSafeguardApplied =
    params.user.subscription_status === 'active' &&
    (nextStatus as SubscriptionStatus) !== 'active';

  return {
    subscription_status: nextStatus,
    subscription_plan: nextPlan,
    active_subscription_id: undefined,
    changed:
      params.user.subscription_status !== nextStatus ||
      params.user.subscription_plan !== nextPlan ||
      Boolean(params.user.active_subscription_id),
    expiredSafeguardApplied,
  };
}

export interface SubscriptionSafeguardCheck {
  allowed: boolean;
  errorKey?: TranslationKey;
  errorAr?: string;
  errorEn?: string;
}

/**
 * Prevents approving or reactivating a subscription that is soft-deleted, already expired,
 * has a past end_date, or belongs to a soft-deleted or restricted (suspended/banned) owner.
 */
export function validateSubscriptionApprovalGuard(
  sub: Pick<
    SubscriptionRecord,
    'status' | 'is_deleted' | 'pre_delete_status' | 'end_date' | 'start_date' | 'duration_days'
  > | null | undefined,
  ownerProfile?: Pick<
    UserProfile,
    'role' | 'account_status' | 'suspended_until' | 'moderation_reason' | 'is_deleted' | 'delete_reason'
  > | null,
  nowMs = Date.now()
): SubscriptionSafeguardCheck {
  if (!sub) {
    return {
      allowed: false,
      errorKey: 'subGuardErrNotFound',
      errorAr: 'سجل الاشتراك غير موجود.',
      errorEn: 'Subscription record not found.',
    };
  }
  if (sub.is_deleted) {
    return {
      allowed: false,
      errorKey: 'subGuardErrSoftDeleted',
      errorAr: 'لا يمكن اعتماد اشتراك محذوف ناعماً قبل استرجاعه من أداة التدقيق.',
      errorEn: 'Cannot approve a soft-deleted subscription before recovering it.',
    };
  }
  if (sub.status === 'expired') {
    return {
      allowed: false,
      errorKey: 'subGuardErrExpired',
      errorAr:
        'حماية الاشتراك: لا يمكن إعادة تنشيط اشتراك منتهي الصلاحية. يجب تقديم طلب اشتراك جديد.',
      errorEn:
        'Subscription safeguard: Expired subscriptions cannot be reactivated; a new subscription request is required.',
    };
  }
  if (sub.status === 'active') {
    return {
      allowed: false,
      errorKey: 'subGuardErrAlreadyActive',
      errorAr: 'هذا الاشتراك نشط بالفعل.',
      errorEn: 'This subscription is already active.',
    };
  }

  const endDateElapsed =
    sub.end_date instanceof Date &&
    !Number.isNaN(sub.end_date.getTime()) &&
    sub.end_date.getTime() <= nowMs;
  if (endDateElapsed || (sub.status !== 'pending_approval' && isSubscriptionExpiredAt(sub, nowMs))) {
    return {
      allowed: false,
      errorKey: 'subGuardErrElapsed',
      errorAr: 'حماية الاشتراك: انتهت مدة صلاحية هذا الاشتراك بالفعل ولا يمكن اعتماده.',
      errorEn: 'Subscription safeguard: Subscription validity window has already elapsed.',
    };
  }

  if (ownerProfile) {
    if (ownerProfile.is_deleted) {
      return {
        allowed: false,
        errorKey: 'subGuardErrOwnerDeleted',
        errorAr: 'لا يمكن اعتماد اشتراك لحساب محذوف ناعماً قبل استرجاعه.',
        errorEn: 'Cannot approve a subscription for a soft-deleted account before recovery.',
      };
    }
    if (evaluateAccountRestriction(ownerProfile, new Date(nowMs)).restricted) {
      return {
        allowed: false,
        errorKey: 'subGuardErrOwnerRestricted',
        errorAr: 'لا يمكن اعتماد اشتراك لحساب موقوف أو محظور حالياً.',
        errorEn: 'Cannot approve a subscription while the subscriber account is suspended or banned.',
      };
    }
  }

  return { allowed: true };
}

/**
 * Prevents setting subscription_status='active' manually when the subscriber is deleted/restricted
 * or holds expired monthly/annual subscription history without an unexpired active subscription record.
 */
export function validateUserPlanActivationGuard(params: {
  targetUser: Pick<
    UserProfile,
    | 'uid'
    | 'role'
    | 'account_status'
    | 'suspended_until'
    | 'moderation_reason'
    | 'is_deleted'
    | 'delete_reason'
    | 'subscription_status'
  >;
  nextStatus: SubscriptionStatus;
  nextPlan: SubscriptionPlan;
  subscriptions?: SubscriptionRecord[];
  nowMs?: number;
}): SubscriptionSafeguardCheck {
  const nowMs = params.nowMs ?? Date.now();
  if (params.nextStatus !== 'active') {
    return { allowed: true };
  }

  if (params.targetUser.is_deleted) {
    return {
      allowed: false,
      errorKey: 'planGuardErrOwnerDeleted',
      errorAr: 'لا يمكن تفعيل الاشتراك لحساب محذوف ناعماً قبل استرجاعه.',
      errorEn: 'Cannot activate subscription status for a soft-deleted account before recovery.',
    };
  }
  if (evaluateAccountRestriction(params.targetUser, new Date(nowMs)).restricted) {
    return {
      allowed: false,
      errorKey: 'planGuardErrOwnerRestricted',
      errorAr: 'لا يمكن تفعيل الاشتراك لحساب موقوف أو محظور حالياً.',
      errorEn: 'Cannot activate subscription status while the account is suspended or banned.',
    };
  }

  if (params.nextPlan === 'monthly' || params.nextPlan === 'annual') {
    const ownedSubs = (params.subscriptions || []).filter(
      (s) => s.user_id === params.targetUser.uid && !s.is_deleted
    );
    const hasUnexpiredActive = ownedSubs.some(
      (s) => s.status === 'active' && !isSubscriptionExpiredAt(s, nowMs)
    );
    const hasExpiredHistory =
      params.targetUser.subscription_status === 'expired' ||
      ownedSubs.some((s) => s.status === 'expired' || isSubscriptionExpiredAt(s, nowMs));

    if (!hasUnexpiredActive && hasExpiredHistory) {
      return {
        allowed: false,
        errorKey: 'planGuardErrExpiredHistory',
        errorAr:
          'حماية الاشتراكات: لا يمكن إعادة تفعيل باقة شهرية/سنوية منتهية يدوياً بدون سجل اشتراك سارٍ ونشط.',
        errorEn:
          'Subscription safeguard: Cannot reactivate an expired monthly/annual subscription manually without an active unexpired subscription record.',
      };
    }
  }

  return { allowed: true };
}


export interface SafeListingRecoveryResult {
  restoredStatus: ListingStatus;
  expired: boolean;
  ownerRestricted: boolean;
  blockedAutoActivate: boolean;
  reasonCode: 'active' | 'moderated' | 'expired' | 'restricted_owner' | 'preserved_non_active';
}

/**
 * Determines the safe status when recovering a soft-deleted listing so that:
 * - Inappropriate ('moderated') ads stay 'moderated'
 * - Outdated (expired) ads restore as 'closed', never 'active'
 * - Previously 'paused'/'closed' ads preserve their non-active status
 * - Ads owned by suspended/banned/deleted users cannot auto-publish ('paused')
 */
export function resolveSafeListingRecovery(
  listing: Pick<Listing, 'status' | 'pre_delete_status' | 'expires_at'>,
  ownerProfile?: Pick<
    UserProfile,
    'role' | 'account_status' | 'suspended_until' | 'moderation_reason' | 'is_deleted' | 'delete_reason'
  > | null,
  nowMs = Date.now()
): SafeListingRecoveryResult {
  const expired = isListingExpired(listing, nowMs);
  const ownerRestricted = Boolean(
    ownerProfile && evaluateAccountRestriction(ownerProfile, new Date(nowMs)).restricted
  );
  const wasModerated =
    listing.status === 'moderated' || listing.pre_delete_status === 'moderated';

  if (wasModerated) {
    return {
      restoredStatus: 'moderated',
      expired,
      ownerRestricted,
      blockedAutoActivate: true,
      reasonCode: 'moderated',
    };
  }

  if (expired) {
    return {
      restoredStatus: 'closed',
      expired: true,
      ownerRestricted,
      blockedAutoActivate: true,
      reasonCode: 'expired',
    };
  }

  if (listing.pre_delete_status === 'paused' || listing.pre_delete_status === 'closed') {
    return {
      restoredStatus: listing.pre_delete_status,
      expired: false,
      ownerRestricted,
      blockedAutoActivate: false,
      reasonCode: 'preserved_non_active',
    };
  }

  if (ownerRestricted) {
    return {
      restoredStatus: 'paused',
      expired: false,
      ownerRestricted: true,
      blockedAutoActivate: true,
      reasonCode: 'restricted_owner',
    };
  }

  return {
    restoredStatus: 'active',
    expired: false,
    ownerRestricted: false,
    blockedAutoActivate: false,
    reasonCode: 'active',
  };
}

export function validateListingStatusTransition(params: {
  listing: Pick<Listing, 'status' | 'is_deleted' | 'expires_at'>;
  nextStatus: ListingStatus;
  ownerProfile?: Pick<
    UserProfile,
    'role' | 'account_status' | 'suspended_until' | 'moderation_reason' | 'is_deleted' | 'delete_reason'
  > | null;
  isAdminActor?: boolean;
  nowMs?: number;
}): { allowed: boolean; errorKey?: TranslationKey; errorAr?: string; errorEn?: string } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.listing.is_deleted) {
    return {
      allowed: false,
      errorKey: 'listingTransErrSoftDeleted',
      errorAr: 'لا يمكن تغيير حالة إعلان محذوف ناعماً قبل استرجاعه من أداة التدقيق.',
      errorEn: 'Cannot change status of a soft-deleted listing before recovering it.',
    };
  }
  if (params.nextStatus === 'active') {
    if (!params.isAdminActor && params.listing.status === 'moderated') {
      return {
        allowed: false,
        errorKey: 'listingTransErrModerated',
        errorAr: 'هذا الإعلان موقوف إدارياً ولا يمكن إعادة تفعيله تلقائياً.',
        errorEn: 'This listing was moderated by an admin and cannot be reactivated by the owner.',
      };
    }
    if (isListingExpired(params.listing, nowMs)) {
      return {
        allowed: false,
        errorKey: 'listingTransErrExpired',
        errorAr: 'لا يمكن تفعيل إعلان منتهي الصلاحية قبل تجديد مدته.',
        errorEn: 'Cannot activate an expired listing before extending or renewing its duration.',
      };
    }
    if (
      params.ownerProfile &&
      evaluateAccountRestriction(params.ownerProfile, new Date(nowMs)).restricted
    ) {
      return {
        allowed: false,
        errorKey: 'listingTransErrOwnerRestricted',
        errorAr: 'لا يمكن نشر إعلان بحالة نشط لأن حساب صاحبه موقوف أو محظور أو مؤرشف.',
        errorEn: 'Cannot activate a listing while its owner account is suspended, banned, or soft-deleted.',
      };
    }
  }
  return { allowed: true };
}

export function parseRecoverableDate(val: unknown): Date | undefined {
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? undefined : val;
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }
  if (val && typeof val === 'object') {
    const maybe = val as { toDate?: () => Date; seconds?: number };
    if (typeof maybe.toDate === 'function') {
      try {
        const d = maybe.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d : undefined;
      } catch {
        return undefined;
      }
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      const d = new Date(maybe.seconds * 1000);
      return Number.isNaN(d.getTime()) ? undefined : d;
    }
  }
  return undefined;
}

export function resolveSubscriptionExpiryDate(
  sub: Pick<SubscriptionRecord, 'end_date' | 'start_date' | 'duration_days'>
): Date | undefined {
  const end = parseRecoverableDate(sub.end_date);
  if (end) return end;
  const start = parseRecoverableDate(sub.start_date);
  if (start && sub.duration_days !== undefined && sub.duration_days > 0) {
    return new Date(start.getTime() + sub.duration_days * 86_400_000);
  }
  return undefined;
}

export interface RecoverablePreviewItem {
  collection:
    | 'users'
    | 'subscriptions'
    | 'listings'
    | 'chats'
    | 'classes_enrollments'
    | 'course_groups'
    | 'meeting_rooms';
  docId: string;
  label: string;
  currentStatus: string;
  targetStatus: string;
  isExpired?: boolean;
  deletedAt?: Date;
  updatedAt?: Date;
  expiryDate?: Date;
  isSharedRecord: boolean;
  otherPartyLabel?: string;
  safeguardFlag?: RecoverySafeguardFlag;
  safeguardNoteKey?: TranslationKey;
  safeguardNoteAr?: string;
  safeguardNoteEn?: string;
  actionSummaryKey?: TranslationKey;
  actionSummaryParams?: Record<string, string | number>;
  actionSummaryAr: string;
  actionSummaryEn: string;
}

export function formatRecoverableSafeguardNote(
  item: {
    safeguardNoteKey?: TranslationKey;
    safeguardNoteAr?: string;
    safeguardNoteEn?: string;
  },
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (item.safeguardNoteKey) {
    return getTranslation(safeLang, item.safeguardNoteKey);
  }
  return safeLang === 'ar'
    ? item.safeguardNoteAr || item.safeguardNoteEn || ''
    : item.safeguardNoteEn || item.safeguardNoteAr || '';
}

export function formatRecoverableActionSummary(
  item: Pick<
    RecoverablePreviewItem,
    'actionSummaryKey' | 'actionSummaryParams' | 'actionSummaryAr' | 'actionSummaryEn'
  >,
  lang: string
): string {
  const safeLang = normalizeAppLanguage(lang, 'en');
  if (item.actionSummaryKey) {
    const rawParams = item.actionSummaryParams ?? {};
    const localizedParams: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(rawParams)) {
      if (k === 'status' && typeof v === 'string') {
        localizedParams[k] = getLocalizedStatusLabel(v, safeLang);
      } else if (k === 'plan' && typeof v === 'string') {
        localizedParams[k] = getLocalizedPlanLabel(v, safeLang);
      } else if (k === 'role' && typeof v === 'string') {
        localizedParams[k] = getLocalizedRoleLabel(v, safeLang);
      } else {
        localizedParams[k] = v;
      }
    }
    return getTranslation(safeLang, item.actionSummaryKey, localizedParams);
  }
  return safeLang === 'ar' ? item.actionSummaryAr : item.actionSummaryEn;
}

export function makeRecoverableItemKey(
  item: Pick<RecoverablePreviewItem, 'collection' | 'docId'>
): string {
  return `${item.collection}:${item.docId}`;
}

export function toggleRecoverableSelection(
  selectedKeys: ReadonlySet<string>,
  key: string
): Set<string> {
  const next = new Set(selectedKeys);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

export function selectAllRecoverableItems(
  items: readonly Pick<RecoverablePreviewItem, 'collection' | 'docId'>[]
): Set<string> {
  return new Set(items.map((item) => makeRecoverableItemKey(item)));
}

export function filterSelectedRecoverableItems(
  items: readonly RecoverablePreviewItem[],
  selectedKeys: ReadonlySet<string> | readonly string[]
): RecoverablePreviewItem[] {
  const keySet = selectedKeys instanceof Set ? selectedKeys : new Set(selectedKeys);
  return items.filter((item) => keySet.has(makeRecoverableItemKey(item)));
}

export interface SingleUserInspectionSummary {
  targetUid: string;
  userExists: boolean;
  isSoftDeletedUser: boolean;
  isRestrictedUser: boolean;
  userSubscriptionsCount: number;
  softDeletedSubscriptions: SubscriptionRecord[];
  expiredSubscriptionsCount: number;
  ownedListingsCount: number;
  softDeletedListings: Listing[];
  userChatsCount: number;
  hiddenChatsForUser: Array<{
    chat: ChatThread;
    recovery: ChatPartyPatchResult;
  }>;
  userEnrollmentsCount: number;
  recoverableEnrollments: Array<{
    enrollment: ClassEnrollment;
    recovery: EnrollmentPartyPatchResult;
  }>;
  ownedGroupsCount: number;
  softDeletedGroups: CourseGroup[];
  ownedMeetingRoomsCount: number;
  softDeletedMeetingRooms: MeetingRoom[];
  recoverableItems: RecoverablePreviewItem[];
}

export function buildSingleUserInspectionSummary(params: {
  targetUid: string;
  user: UserProfile | null;
  subscriptions?: SubscriptionRecord[];
  listings: Listing[];
  chats: ChatThread[];
  enrollments: ClassEnrollment[];
  courseGroups: CourseGroup[];
  meetingRooms: MeetingRoom[];
  nowMs?: number;
}): SingleUserInspectionSummary {
  const {
    targetUid,
    user,
    subscriptions = [],
    listings,
    chats,
    enrollments,
    courseGroups,
    meetingRooms,
    nowMs = Date.now(),
  } = params;
  const uid = targetUid.trim();

  const userSubscriptions = subscriptions.filter((s) => s.user_id === uid);
  const softDeletedSubscriptions = userSubscriptions.filter((s) => Boolean(s.is_deleted));
  const expiredSubscriptionsCount = userSubscriptions.filter((s) =>
    isSubscriptionExpiredAt(s, nowMs)
  ).length;

  const ownedListings = listings.filter((l) => l.creator_id === uid);
  const softDeletedListings = ownedListings.filter((l) => Boolean(l.is_deleted));

  const userChats = chats.filter((c) => c.student_id === uid || c.provider_id === uid);
  const hiddenChatsForUser: Array<{ chat: ChatThread; recovery: ChatPartyPatchResult }> = [];
  userChats.forEach((chat) => {
    const recovery = buildChatPartyRecoveryPatch(chat, uid);
    if (recovery) {
      hiddenChatsForUser.push({ chat, recovery });
    }
  });

  const userEnrollments = enrollments.filter((e) => e.student_id === uid || e.provider_id === uid);
  const recoverableEnrollments: Array<{
    enrollment: ClassEnrollment;
    recovery: EnrollmentPartyPatchResult;
  }> = [];
  userEnrollments.forEach((enrollment) => {
    const recovery = buildEnrollmentPartyPatch(enrollment, uid, 'recover');
    if (recovery) {
      recoverableEnrollments.push({ enrollment, recovery });
    }
  });

  const ownedGroups = courseGroups.filter((g) => g.provider_id === uid);
  const softDeletedGroups = ownedGroups.filter((g) => Boolean(g.is_deleted));

  const ownedMeetingRooms = meetingRooms.filter((r) => r.sender_id === uid);
  const softDeletedMeetingRooms = ownedMeetingRooms.filter((r) => Boolean(r.is_deleted));

  const recoverableItems: RecoverablePreviewItem[] = [];

  if (user && user.is_deleted) {
    const restoredStatus = resolveUserRestoreAccountStatus(user);
    recoverableItems.push({
      collection: 'users',
      docId: user.uid,
      label: user.full_name || user.uid,
      currentStatus: 'deleted',
      targetStatus: restoredStatus,
      deletedAt: parseRecoverableDate(user.deleted_at),
      updatedAt: parseRecoverableDate(user.updated_at),
      isSharedRecord: false,
      actionSummaryKey: 'recoveryActionRestoreUser',
      actionSummaryParams: { status: restoredStatus },
      actionSummaryAr: `استرجاع ملف الحساب المؤرشف إلى (${restoredStatus}) مع الإبقاء على @اسم المستخدم ومطابقة حالة الاشتراكات المنتهية.`,
      actionSummaryEn: `Restore soft-deleted user profile to (${restoredStatus}) while preserving @username and reconciling any expired subscriptions.`,
    });
  }

  softDeletedSubscriptions.forEach((sub) => {
    const safeSub = resolveSafeSubscriptionRecovery(sub, nowMs);
    const expiryDate = resolveSubscriptionExpiryDate(sub);
    recoverableItems.push({
      collection: 'subscriptions',
      docId: sub.id,
      label: `${sub.plan_type} (${sub.price_amount} ${sub.currency || 'EGP'})`,
      currentStatus: sub.status,
      targetStatus: safeSub.restoredStatus,
      isExpired: safeSub.expired,
      deletedAt: parseRecoverableDate(sub.deleted_at),
      updatedAt: parseRecoverableDate(sub.updated_at),
      expiryDate,
      isSharedRecord: false,
      ...(safeSub.wasExpiredSafeguardTriggered
        ? {
            safeguardFlag: 'expired_sub' as const,
            safeguardNoteKey: 'safeguardNoteExpiredSub' as const,
            safeguardNoteAr: 'حماية الانتهاء: انتهت مدة هذا الاشتراك وسيُسترجع كـ expired ولن يُفعّل تلقائياً.',
            safeguardNoteEn: 'Expiry safeguard: subscription window elapsed; restores as expired (never active).',
          }
        : {}),
      actionSummaryKey: safeSub.wasExpiredSafeguardTriggered
        ? 'recoveryActionRestoreSubSafe'
        : 'recoveryActionRestoreSub',
      actionSummaryParams: { plan: sub.plan_type, status: safeSub.restoredStatus },
      actionSummaryAr: safeSub.wasExpiredSafeguardTriggered
        ? `استرجاع سجل الاشتراك (${sub.plan_type}) بالحالة المحمية (expired) مع الحفاظ على التواريخ والمرجع دون تفعيله.`
        : `استرجاع سجل الاشتراك (${sub.plan_type}) بالحالة (${safeSub.restoredStatus}) مع الحفاظ على تواريخه الدقيقة.`,
      actionSummaryEn: safeSub.wasExpiredSafeguardTriggered
        ? `Restore subscription (${sub.plan_type}) with safeguarded status (expired), preserving dates/reference without reactivating.`
        : `Restore subscription (${sub.plan_type}) to (${safeSub.restoredStatus}) preserving accurate dates.`,
    });
  });

  softDeletedListings.forEach((lst) => {
    const safeLst = resolveSafeListingRecovery(lst, user, nowMs);
    const expiryDate = parseRecoverableDate(lst.expires_at);
    const safeguardFlag: RecoverySafeguardFlag | undefined =
      safeLst.reasonCode === 'moderated'
        ? 'moderated_listing'
        : safeLst.reasonCode === 'expired'
          ? 'expired_listing'
          : safeLst.reasonCode === 'restricted_owner'
            ? 'restricted_owner'
            : undefined;
    const safeguardNoteKey: TranslationKey | undefined =
      safeLst.reasonCode === 'moderated'
        ? 'safeguardNoteModeratedListing'
        : safeLst.reasonCode === 'expired'
          ? 'safeguardNoteExpiredListing'
          : safeLst.reasonCode === 'restricted_owner'
            ? 'safeguardNoteRestrictedOwner'
            : undefined;
    const safeguardNoteAr =
      safeLst.reasonCode === 'moderated'
        ? 'حماية المخالفة: الإعلان محجوب إدارياً (moderated) ولن يظهر تلقائياً في السوق.'
        : safeLst.reasonCode === 'expired'
          ? 'حماية الانتهاء: الإعلان منتهي الصلاحية وسيُسترجع مغلقاً (closed) ولن يظهر تلقائياً.'
          : safeLst.reasonCode === 'restricted_owner'
            ? 'حماية الحساب: صاحب الإعلان موقوف/محظور/مؤرشف؛ سيُسترجع موقوفاً مؤقتاً (paused).'
            : undefined;
    const safeguardNoteEn =
      safeLst.reasonCode === 'moderated'
        ? 'Moderation safeguard: inappropriate listing remains moderated and hidden from marketplace.'
        : safeLst.reasonCode === 'expired'
          ? 'Expiry safeguard: outdated listing restores as closed and will not auto-publish.'
          : safeLst.reasonCode === 'restricted_owner'
            ? 'Account safeguard: owner is restricted/deleted; listing restores as paused.'
            : undefined;

    recoverableItems.push({
      collection: 'listings',
      docId: lst.id,
      label: lst.title,
      currentStatus: lst.status,
      targetStatus: safeLst.restoredStatus,
      isExpired: safeLst.expired,
      deletedAt: parseRecoverableDate(lst.deleted_at),
      updatedAt: parseRecoverableDate(lst.updated_at),
      expiryDate,
      isSharedRecord: false,
      ...(safeguardFlag
        ? { safeguardFlag, safeguardNoteKey, safeguardNoteAr, safeguardNoteEn }
        : {}),
      actionSummaryKey: 'recoveryActionRestoreListing',
      actionSummaryParams: { title: lst.title, status: safeLst.restoredStatus },
      actionSummaryAr: `استرجاع الإعلان "${lst.title}" إلى الحالة (${safeLst.restoredStatus}).`,
      actionSummaryEn: `Restore listing "${lst.title}" to status (${safeLst.restoredStatus}).`,
    });
  });

  hiddenChatsForUser.forEach(({ chat, recovery }) => {
    const clearedAt =
      recovery.role === 'student'
        ? parseRecoverableDate(chat.student_cleared_at)
        : parseRecoverableDate(chat.provider_cleared_at);
    recoverableItems.push({
      collection: 'chats',
      docId: chat.id,
      label: chat.listing_title,
      currentStatus: 'hidden',
      targetStatus: 'visible',
      deletedAt: clearedAt,
      updatedAt: parseRecoverableDate(chat.updated_at),
      isSharedRecord: true,
      otherPartyLabel: recovery.otherPartyName,
      actionSummaryKey: 'recoveryActionShowChat',
      actionSummaryParams: {
        role: recovery.role === 'student' ? 'student' : 'instructor',
        otherParty: recovery.otherPartyName,
      },
      actionSummaryAr: `إظهار المحادثة "${chat.listing_title}" لطرف واحد فقط (${recovery.role === 'student' ? 'الطالب' : 'مقدم الخدمة'}) دون المساس ببيانات ${recovery.otherPartyName}.`,
      actionSummaryEn: `Restore chat visibility for ${recovery.role} only without modifying ${recovery.otherPartyName}'s flags or terms.`,
    });
  });

  recoverableEnrollments.forEach(({ enrollment, recovery }) => {
    recoverableItems.push({
      collection: 'classes_enrollments',
      docId: enrollment.id,
      label: enrollment.listing_title,
      currentStatus: enrollment.is_deleted ? 'deleted' : 'hidden',
      targetStatus: 'visible',
      deletedAt: parseRecoverableDate(enrollment.deleted_at),
      updatedAt: parseRecoverableDate(enrollment.updated_at),
      isSharedRecord: true,
      otherPartyLabel: recovery.otherPartyName,
      actionSummaryKey: 'recoveryActionRestoreEnrollment',
      actionSummaryParams: { otherParty: recovery.otherPartyName },
      actionSummaryAr: `استعادة عرض الحجز "${enrollment.listing_title}" دون تعديل حالة الدفع/الحضور أو بيانات ${recovery.otherPartyName}.`,
      actionSummaryEn: `Restore enrollment visibility without altering payment/attendance state or ${recovery.otherPartyName}'s view.`,
    });
  });

  softDeletedGroups.forEach((grp) => {
    recoverableItems.push({
      collection: 'course_groups',
      docId: grp.id,
      label: grp.title,
      currentStatus: 'deleted',
      targetStatus: 'active',
      deletedAt: parseRecoverableDate(grp.deleted_at),
      updatedAt: parseRecoverableDate(grp.updated_at),
      isSharedRecord: false,
      actionSummaryKey: 'recoveryActionRestoreGroup',
      actionSummaryParams: { title: grp.title },
      actionSummaryAr: `استرجاع مجموعة الدورة "${grp.title}" المملوكة للمستخدم.`,
      actionSummaryEn: `Restore owned course group "${grp.title}".`,
    });
  });

  softDeletedMeetingRooms.forEach((room) => {
    recoverableItems.push({
      collection: 'meeting_rooms',
      docId: room.id,
      label: room.title,
      currentStatus: 'deleted',
      targetStatus: 'active',
      deletedAt: parseRecoverableDate(room.deleted_at),
      updatedAt: parseRecoverableDate(room.updated_at),
      isSharedRecord: false,
      actionSummaryKey: 'recoveryActionRestoreRoom',
      actionSummaryParams: { title: room.title },
      actionSummaryAr: `استرجاع قاعة الاجتماع "${room.title}" المرسلة من المستخدم.`,
      actionSummaryEn: `Restore owned meeting room "${room.title}".`,
    });
  });

  return {
    targetUid: uid,
    userExists: Boolean(user),
    isSoftDeletedUser: Boolean(user?.is_deleted),
    isRestrictedUser: Boolean(
      user && evaluateAccountRestriction(user, new Date(nowMs)).restricted
    ),
    userSubscriptionsCount: userSubscriptions.length,
    softDeletedSubscriptions,
    expiredSubscriptionsCount,
    ownedListingsCount: ownedListings.length,
    softDeletedListings,
    userChatsCount: userChats.length,
    hiddenChatsForUser,
    userEnrollmentsCount: userEnrollments.length,
    recoverableEnrollments,
    ownedGroupsCount: ownedGroups.length,
    softDeletedGroups,
    ownedMeetingRoomsCount: ownedMeetingRooms.length,
    softDeletedMeetingRooms,
    recoverableItems,
  };
}

export function sanitizeAuditSnapshot(
  raw: Record<string, unknown> | undefined
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string | number | boolean> = {};
  const entries = Object.entries(raw);
  for (const [key, val] of entries) {
    if (Object.keys(result).length >= 25) break;
    const cleanKey = String(key).slice(0, 64);
    if (!cleanKey) continue;
    if (typeof val === 'string') {
      result[cleanKey] = Array.from(val).slice(0, 240).join('');
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      result[cleanKey] = val;
    } else if (typeof val === 'boolean') {
      result[cleanKey] = val;
    } else if (val instanceof Date && !Number.isNaN(val.getTime())) {
      result[cleanKey] = val.toISOString();
    }
  }
  return result;
}

export interface SingleUserBackupPreview {
  valid: boolean;
  error?: string;
  targetUid: string;
  backupScope: 'user' | 'platform';
  envelopeOwnerUid: string;
  uidMatched: boolean;
  profileMatched: boolean;
  profileName?: string;
  ownedSubscriptions: Record<string, unknown>[];
  ownedListings: Record<string, unknown>[];
  ownedCourseGroups: Record<string, unknown>[];
  childrenProfiles: Record<string, unknown>[];
  excludedForeignRecordsCount: number;
  skippedSharedRecordsCount: number;
}

export function extractSingleUserBackupPreview(
  rawEnvelope: unknown,
  targetUid: string
): SingleUserBackupPreview {
  const uid = targetUid.trim();
  const emptyFail = (error: string): SingleUserBackupPreview => ({
    valid: false,
    error,
    targetUid: uid,
    backupScope: 'user',
    envelopeOwnerUid: '',
    uidMatched: false,
    profileMatched: false,
    ownedSubscriptions: [],
    ownedListings: [],
    ownedCourseGroups: [],
    childrenProfiles: [],
    excludedForeignRecordsCount: 0,
    skippedSharedRecordsCount: 0,
  });

  if (!uid) {
    return emptyFail('Target userId is required.');
  }
  if (!rawEnvelope || typeof rawEnvelope !== 'object') {
    return emptyFail('Invalid backup JSON structure.');
  }

  const env = rawEnvelope as Record<string, unknown>;
  const scope = env.backup_scope === 'platform' ? 'platform' : env.backup_scope === 'user' ? 'user' : null;
  if (!scope || !env.data || typeof env.data !== 'object') {
    return emptyFail('Unrecognized backup envelope format.');
  }

  const envelopeOwnerUid = typeof env.owner_uid === 'string' ? env.owner_uid.trim() : '';
  const data = env.data as Record<string, unknown>;

  let profileMatched = false;
  let profileName: string | undefined;
  let excludedForeign = 0;
  let skippedShared = 0;

  if (scope === 'user') {
    const accountProfile = data.account_profile as Record<string, unknown> | undefined;
    const profUid =
      accountProfile && typeof accountProfile.uid === 'string'
        ? accountProfile.uid.trim()
        : envelopeOwnerUid;
    if (accountProfile && profUid === uid) {
      profileMatched = true;
      profileName = typeof accountProfile.full_name === 'string' ? accountProfile.full_name : undefined;
    } else if (accountProfile) {
      excludedForeign += 1;
    }
  } else {
    const allUsers = Array.isArray(data.users) ? (data.users as Record<string, unknown>[]) : [];
    for (const u of allUsers) {
      if (u && typeof u === 'object' && String(u.uid || '').trim() === uid) {
        profileMatched = true;
        profileName = typeof u.full_name === 'string' ? u.full_name : undefined;
      } else {
        excludedForeign += 1;
      }
    }
  }

  const rawSubs = Array.isArray(data.subscriptions)
    ? (data.subscriptions as Record<string, unknown>[])
    : [];
  const ownedSubscriptions: Record<string, unknown>[] = [];
  for (const sub of rawSubs) {
    if (!sub || typeof sub !== 'object') continue;
    const subUid =
      typeof sub.user_id === 'string' ? sub.user_id.trim() : scope === 'user' ? envelopeOwnerUid : '';
    if (subUid === uid) {
      ownedSubscriptions.push(sub);
    } else {
      excludedForeign += 1;
    }
  }

  const rawListings = Array.isArray(data.listings) ? (data.listings as Record<string, unknown>[]) : [];
  const ownedListings: Record<string, unknown>[] = [];
  for (const item of rawListings) {
    if (!item || typeof item !== 'object') continue;
    const creatorId = typeof item.creator_id === 'string' ? item.creator_id.trim() : '';
    if (creatorId === uid) {
      ownedListings.push(item);
    } else {
      excludedForeign += 1;
    }
  }

  const rawGroups = Array.isArray(data.course_groups)
    ? (data.course_groups as Record<string, unknown>[])
    : [];
  const ownedCourseGroups: Record<string, unknown>[] = [];
  for (const grp of rawGroups) {
    if (!grp || typeof grp !== 'object') continue;
    const provId = typeof grp.provider_id === 'string' ? grp.provider_id.trim() : '';
    if (provId === uid) {
      ownedCourseGroups.push(grp);
    } else {
      excludedForeign += 1;
    }
  }

  const rawChildren = Array.isArray(data.children_profiles)
    ? (data.children_profiles as Record<string, unknown>[])
    : [];
  const childrenProfiles: Record<string, unknown>[] = [];
  for (const child of rawChildren) {
    if (!child || typeof child !== 'object') continue;
    const parentId = typeof child.parent_id === 'string' ? child.parent_id.trim() : envelopeOwnerUid;
    if (parentId === uid) {
      childrenProfiles.push(child);
    } else {
      excludedForeign += 1;
    }
  }

  // Shared collections are intentionally counted as skipped so backup replay never overwrites another party's state
  const sharedKeys = ['chats', 'enrollments', 'classes_enrollments', 'reviews', 'marketplace_ratings'];
  for (const k of sharedKeys) {
    const arr = data[k];
    if (Array.isArray(arr)) {
      skippedShared += arr.length;
    }
  }

  return {
    valid: true,
    targetUid: uid,
    backupScope: scope,
    envelopeOwnerUid,
    uidMatched:
      envelopeOwnerUid === uid ||
      profileMatched ||
      ownedSubscriptions.length > 0 ||
      ownedListings.length > 0 ||
      ownedCourseGroups.length > 0,
    profileMatched,
    profileName,
    ownedSubscriptions,
    ownedListings,
    ownedCourseGroups,
    childrenProfiles,
    excludedForeignRecordsCount: excludedForeign,
    skippedSharedRecordsCount: skippedShared,
  };
}

export interface BackupSelectablePreviewItem {
  key: string;
  rawId?: string;
  category: 'profile' | 'child' | 'listing' | 'course_group' | 'subscription';
  restorable: boolean;
  label: string;
  currentStatus: string;
  targetStatus: string;
  isExpired?: boolean;
  deletedAt?: Date;
  updatedAt?: Date;
  expiryDate?: Date;
  safeguardNoteKey?: TranslationKey;
  safeguardNoteAr?: string;
  safeguardNoteEn?: string;
}

export function getBackupRecordSelectionKey(
  category: 'child' | 'listing' | 'course_group' | 'subscription',
  raw: Record<string, unknown>,
  index: number
): string {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `idx_${index}`;
  return `${category}:${id}`;
}

export function buildBackupPreviewEntries(
  preview: SingleUserBackupPreview,
  ownerProfile?: Pick<
    UserProfile,
    'role' | 'account_status' | 'suspended_until' | 'moderation_reason' | 'is_deleted' | 'delete_reason'
  > | null,
  nowMs = Date.now()
): BackupSelectablePreviewItem[] {
  if (!preview.valid) return [];
  const entries: BackupSelectablePreviewItem[] = [];

  if (preview.profileMatched) {
    entries.push({
      key: `profile:${preview.targetUid}`,
      rawId: preview.targetUid,
      category: 'profile',
      restorable: true,
      label: preview.profileName || preview.targetUid,
      currentStatus: 'backup_snapshot',
      targetStatus: 'profile_fields_updated',
    });
  }

  preview.ownedSubscriptions.forEach((raw, idx) => {
    const end = parseRecoverableDate(raw.end_date);
    const start = parseRecoverableDate(raw.start_date);
    const durationDays = typeof raw.duration_days === 'number' ? raw.duration_days : undefined;
    const expiryDate = resolveSubscriptionExpiryDate({
      end_date: end,
      start_date: start,
      duration_days: durationDays,
    });
    const rawStatus =
      raw.status === 'active' ||
      raw.status === 'pending_approval' ||
      raw.status === 'expired' ||
      raw.status === 'rejected'
        ? raw.status
        : 'expired';
    const preDeleteStatus =
      raw.pre_delete_status === 'active' ||
      raw.pre_delete_status === 'pending_approval' ||
      raw.pre_delete_status === 'expired' ||
      raw.pre_delete_status === 'rejected'
        ? raw.pre_delete_status
        : undefined;
    const safeSub = resolveSafeSubscriptionRecovery(
      {
        status: rawStatus,
        is_deleted: raw.is_deleted === true,
        pre_delete_status: preDeleteStatus,
        end_date: end,
        start_date: start,
        duration_days: durationDays,
      },
      nowMs
    );
    const rawId = typeof raw.id === 'string' ? raw.id : undefined;
    entries.push({
      key: getBackupRecordSelectionKey('subscription', raw, idx),
      rawId,
      category: 'subscription',
      restorable: false,
      label: `${String(raw.plan_type || 'subscription')} (${String(raw.price_amount ?? 0)} ${String(raw.currency || 'EGP')})`,
      currentStatus: raw.is_deleted === true ? `deleted (${rawStatus})` : rawStatus,
      targetStatus: safeSub.restoredStatus,
      isExpired: safeSub.expired,
      deletedAt: parseRecoverableDate(raw.deleted_at),
      updatedAt: parseRecoverableDate(raw.updated_at),
      expiryDate,
      safeguardNoteKey: 'safeguardNoteBackupSub',
      safeguardNoteAr: 'سجل اشتراك للمعاينة والتدقيق فقط (لا يُعاد إنشاء الفواتير تلقائياً من JSON).',
      safeguardNoteEn: 'Audit inspection only — financial subscription records are never recreated blindly from JSON.',
    });
  });

  preview.ownedListings.forEach((raw, idx) => {
    const rawStatus: ListingStatus =
      raw.status === 'active' ||
      raw.status === 'paused' ||
      raw.status === 'closed' ||
      raw.status === 'moderated'
        ? raw.status
        : 'active';
    const preDeleteStatus: ListingStatus | undefined =
      raw.pre_delete_status === 'active' ||
      raw.pre_delete_status === 'paused' ||
      raw.pre_delete_status === 'closed' ||
      raw.pre_delete_status === 'moderated'
        ? raw.pre_delete_status
        : undefined;
    const expiryDate = parseRecoverableDate(raw.expires_at);
    const safeLst = resolveSafeListingRecovery(
      {
        status: rawStatus,
        pre_delete_status: preDeleteStatus,
        expires_at: expiryDate,
      },
      ownerProfile,
      nowMs
    );
    const isDeletedInBackup = raw.is_deleted === true;
    const rawId = typeof raw.id === 'string' ? raw.id : undefined;
    entries.push({
      key: getBackupRecordSelectionKey('listing', raw, idx),
      rawId,
      category: 'listing',
      restorable: !isDeletedInBackup,
      label: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : rawId || `Ad #${idx + 1}`,
      currentStatus: isDeletedInBackup ? 'deleted_in_backup' : rawStatus,
      targetStatus: isDeletedInBackup ? 'skipped (is_deleted)' : safeLst.restoredStatus,
      isExpired: safeLst.expired,
      deletedAt: parseRecoverableDate(raw.deleted_at),
      updatedAt: parseRecoverableDate(raw.updated_at),
      expiryDate,
      ...(safeLst.blockedAutoActivate
        ? {
            safeguardNoteKey:
              safeLst.reasonCode === 'expired'
                ? 'safeguardNoteBackupLstExpired'
                : safeLst.reasonCode === 'moderated'
                  ? 'safeguardNoteBackupLstModerated'
                  : 'safeguardNoteBackupLstRestricted',
            safeguardNoteAr:
              safeLst.reasonCode === 'expired'
                ? 'منتهي المدة: سيُستعاد مغلقاً (closed) ولن يُنشر تلقائياً.'
                : safeLst.reasonCode === 'moderated'
                  ? 'محجوب إدارياً: سيبقى moderated ولن يُنشر تلقائياً.'
                  : 'الحساب مقيد: سيُستعاد موقوفاً (paused).',
            safeguardNoteEn:
              safeLst.reasonCode === 'expired'
                ? 'Expired ad: replays as closed (never auto-published).'
                : safeLst.reasonCode === 'moderated'
                  ? 'Moderated ad: remains moderated.'
                  : 'Restricted owner: replays as paused.',
          }
        : {}),
    });
  });

  preview.ownedCourseGroups.forEach((raw, idx) => {
    const rawId = typeof raw.id === 'string' ? raw.id : undefined;
    const isDeletedInBackup = raw.is_deleted === true;
    entries.push({
      key: getBackupRecordSelectionKey('course_group', raw, idx),
      rawId,
      category: 'course_group',
      restorable: !isDeletedInBackup,
      label: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : rawId || `Group #${idx + 1}`,
      currentStatus: isDeletedInBackup ? 'deleted' : 'active',
      targetStatus: 'active',
      deletedAt: parseRecoverableDate(raw.deleted_at),
      updatedAt: parseRecoverableDate(raw.updated_at),
    });
  });

  preview.childrenProfiles.forEach((raw, idx) => {
    const rawId = typeof raw.id === 'string' ? raw.id : undefined;
    const name = typeof raw.full_name === 'string' && raw.full_name.trim() ? raw.full_name.trim() : `Child #${idx + 1}`;
    const grade = typeof raw.grade_level === 'string' ? raw.grade_level : '';
    entries.push({
      key: getBackupRecordSelectionKey('child', raw, idx),
      rawId,
      category: 'child',
      restorable: true,
      label: grade ? `${name} (${grade})` : name,
      currentStatus: 'backup_snapshot',
      targetStatus: 'active',
      updatedAt: parseRecoverableDate(raw.updated_at) || parseRecoverableDate(raw.created_at),
    });
  });

  return entries;
}

export function filterActiveSubscriptions(subs: SubscriptionRecord[]): SubscriptionRecord[] {
  return subs.filter((s) => !s.is_deleted);
}

export function filterActiveNonDeletedListings(
  listings: Listing[],
  restrictedCreatorIds?: Set<string>
): Listing[] {
  return listings.filter((l) => {
    if (l.is_deleted) return false;
    if (restrictedCreatorIds && restrictedCreatorIds.has(l.creator_id)) return false;
    return true;
  });
}

export function filterVisibleEnrollmentsForUser(
  enrollments: ClassEnrollment[],
  uid: string | null | undefined
): ClassEnrollment[] {
  if (!uid) return [];
  return enrollments.filter((e) => {
    if (e.is_deleted) return false;
    if (e.student_id === uid && e.student_hidden) return false;
    if (e.provider_id === uid && e.provider_hidden) return false;
    return true;
  });
}

export function filterActiveCourseGroups(groups: CourseGroup[]): CourseGroup[] {
  return groups.filter((g) => !g.is_deleted);
}

export function filterActiveMeetingRooms(rooms: MeetingRoom[]): MeetingRoom[] {
  return rooms.filter((r) => !r.is_deleted);
}

export function resolveUserRestoreAccountStatus(
  user: Pick<UserProfile, 'pre_delete_account_status' | 'account_status'>
): 'active' | 'suspended' | 'banned' {
  if (
    user.pre_delete_account_status === 'suspended' ||
    user.pre_delete_account_status === 'banned' ||
    user.pre_delete_account_status === 'active'
  ) {
    return user.pre_delete_account_status;
  }
  if (user.account_status === 'suspended' || user.account_status === 'banned') {
    return user.account_status;
  }
  return 'active';
}

export const SOFT_DELETE_DEFAULTS_STORAGE_KEY = 'sila_admin_soft_delete_defaults_v1';
export const SOFT_DELETE_DEFAULTS_EVENT = 'sila:soft-delete-defaults-changed';

export const DEFAULT_SOFT_DELETE_OPTIONS: SoftDeleteOptionsConfig = {
  softDeleteOwnedSubscriptions: true,
  softDeleteOwnedListings: true,
  softDeleteOwnedGroups: false,
  softDeleteOwnedRooms: false,
  hideSharedChatsForUser: false,
  hideSharedEnrollmentsForUser: false,
};

export function normalizeSoftDeleteOptions(raw: unknown): SoftDeleteOptionsConfig {
  const src =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    softDeleteOwnedSubscriptions:
      typeof src.softDeleteOwnedSubscriptions === 'boolean'
        ? src.softDeleteOwnedSubscriptions
        : DEFAULT_SOFT_DELETE_OPTIONS.softDeleteOwnedSubscriptions,
    softDeleteOwnedListings:
      typeof src.softDeleteOwnedListings === 'boolean'
        ? src.softDeleteOwnedListings
        : DEFAULT_SOFT_DELETE_OPTIONS.softDeleteOwnedListings,
    softDeleteOwnedGroups:
      typeof src.softDeleteOwnedGroups === 'boolean'
        ? src.softDeleteOwnedGroups
        : DEFAULT_SOFT_DELETE_OPTIONS.softDeleteOwnedGroups,
    softDeleteOwnedRooms:
      typeof src.softDeleteOwnedRooms === 'boolean'
        ? src.softDeleteOwnedRooms
        : DEFAULT_SOFT_DELETE_OPTIONS.softDeleteOwnedRooms,
    hideSharedChatsForUser:
      typeof src.hideSharedChatsForUser === 'boolean'
        ? src.hideSharedChatsForUser
        : DEFAULT_SOFT_DELETE_OPTIONS.hideSharedChatsForUser,
    hideSharedEnrollmentsForUser:
      typeof src.hideSharedEnrollmentsForUser === 'boolean'
        ? src.hideSharedEnrollmentsForUser
        : DEFAULT_SOFT_DELETE_OPTIONS.hideSharedEnrollmentsForUser,
  };
}

export function areSoftDeleteOptionsEqual(
  a: Partial<SoftDeleteOptionsConfig> | null | undefined,
  b: Partial<SoftDeleteOptionsConfig> | null | undefined
): boolean {
  const na = normalizeSoftDeleteOptions(a);
  const nb = normalizeSoftDeleteOptions(b);
  return (
    na.softDeleteOwnedSubscriptions === nb.softDeleteOwnedSubscriptions &&
    na.softDeleteOwnedListings === nb.softDeleteOwnedListings &&
    na.softDeleteOwnedGroups === nb.softDeleteOwnedGroups &&
    na.softDeleteOwnedRooms === nb.softDeleteOwnedRooms &&
    na.hideSharedChatsForUser === nb.hideSharedChatsForUser &&
    na.hideSharedEnrollmentsForUser === nb.hideSharedEnrollmentsForUser
  );
}

export function readCachedSoftDeleteOptions(): SoftDeleteOptionsConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_SOFT_DELETE_OPTIONS };
  }
  try {
    const raw = window.localStorage.getItem(SOFT_DELETE_DEFAULTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOFT_DELETE_OPTIONS };
    return normalizeSoftDeleteOptions(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SOFT_DELETE_OPTIONS };
  }
}

export function writeCachedSoftDeleteOptions(
  opts: Partial<SoftDeleteOptionsConfig>,
  options?: { emitEvent?: boolean }
): SoftDeleteOptionsConfig {
  const normalized = normalizeSoftDeleteOptions(opts);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        SOFT_DELETE_DEFAULTS_STORAGE_KEY,
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
    if (options?.emitEvent !== false) {
      try {
        window.dispatchEvent(
          new CustomEvent<SoftDeleteOptionsConfig>(SOFT_DELETE_DEFAULTS_EVENT, {
            detail: normalized,
          })
        );
      } catch {
        // Ignore CustomEvent restriction in non-DOM runtimes
      }
    }
  }
  return normalized;
}


