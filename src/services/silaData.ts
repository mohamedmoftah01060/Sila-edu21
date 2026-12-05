import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  type DocumentData,
  increment,
  limit,
  limitToLast,
  orderBy,
  query,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
} from '../lib/firestoreReadAudit';
import {
  createTtlMemoryCache,
  PROVIDER_LISTINGS_CACHE_TTL_MS,
  PUBLIC_USER_PROFILE_CACHE_TTL_MS,
  readDocCacheFirst,
  readQueryCacheFirst,
} from '../lib/firestoreCacheFirst';
import type { User as FirebaseUser } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  buildInitialPrivateInfoPayload,
  buildInitialUserDocPayload,
  buildLegacyUserRepairPatch,
  collectOrphanUserCandidates,
  filterBranch3AllowedUserPatch,
  hasAllRequiredUserDocKeys,
  isValidUsernameValue,
  normalizeBootUsername,
  normalizeUsernameValue,
  parseOptionalFirestoreDate,
  parseProfileSetupStatus,
  sortUsersForAdmin,
} from '../lib/userBootstrap';
import {
  decryptMeetingRoomUrl,
  decryptMeetingUrl,
  encryptMeetingRoomUrl,
  encryptMeetingUrl,
} from '../lib/crypto';
import { canUserSwitchStandardRole, findQualifyingEnrollmentForRating } from '../lib/securityValidation';
import { isListingExpired, resolvePaidListingDuration } from '../lib/listingQuotas';
import { MARKETPLACE_PAGE_SIZE } from '../lib/ratings';
import {
  buildMarketplaceListingQueryPlan,
  type ListingQueryPhase,
  type MarketplaceFilterState,
} from '../lib/marketplaceQuery';
import { normalizeTeachingLanguageKey } from '../lib/teachingLanguages';
import {
  MAX_LISTING_PRICE_SANITY,
  normalizeCurrencyCode,
  validateCustomPriceOffer,
  validateListingPricing,
} from '../lib/pricing';
import { normalizePaymentReceivingGroups } from '../lib/paymentMethodsByCountry';
import {
  ALL_FEATURE_FLAG_KEYS,
  DEFAULT_FEATURE_FLAGS_CONFIG,
  DEFAULT_REMOTE_VARIABLES_CONFIG,
  getSafeRemoteHttpUrl,
  getSafeRemoteNumber,
  normalizeFeatureFlagRule,
  normalizeFeatureFlagsConfig,
  normalizeRemoteVariablesConfig,
  REMOTE_LIMIT_BOUNDS,
} from '../lib/remoteConfig';
import { clampUtf8Bytes, encodeScheduleMetaIntoNotes } from '../lib/scheduleMeta';
import {
  buildChatPartyRecoveryPatch,
  buildChatPartySoftHidePatch,
  buildEnrollmentPartyPatch,
  buildSingleUserInspectionSummary,
  DEFAULT_SOFT_DELETE_OPTIONS,
  normalizeSoftDeleteOptions,
  readCachedSoftDeleteOptions,
  reconcileUserSubscriptionProfilePatch,
  resolveSafeListingRecovery,
  resolveSafeSubscriptionRecovery,
  resolveUserRestoreAccountStatus,
  sanitizeAuditSnapshot,
  SingleUserInspectionSummary,
  SOFT_DELETE_DEFAULTS_EVENT,
  SOFT_DELETE_DEFAULTS_STORAGE_KEY,
  validateAdminActionReason,
  validateListingStatusTransition,
  validateSubscriptionApprovalGuard,
  validateUserPlanActivationGuard,
  writeCachedSoftDeleteOptions,
} from '../lib/userRecovery';
import {
  buildListingEditPreview,
  buildSubscriberProfileEditPreview,
  ListingEditDraft,
  PrivateContactSummary,
  SubscriberProfileEditDraft,
} from '../lib/subscribersDirectory';
import { formatDateTime, formatReminderLeadTime, generateDocId, toDate } from '../lib/utils';
import { formatDateTimeWithTimeZone, toUtcIsoString } from '../lib/timezone';
import { formatScheduleDays, normalizeScheduleDays } from '../lib/weekdays';
import {
  buildDeterministicPointEventId,
  canUserToggleLeaderboard,
  formatMonthKey,
  getPointsForAction,
  isOnTimeAttendance,
} from '../lib/groupLeaderboard';
import {
  sortSupportTickets,
  validateSupportTicketInput,
  validateSupportTicketReply,
} from '../lib/supportTickets';
import {
  buildNotificationDeviceCloudPayload,
  NotificationPermState,
} from '../lib/notificationPolicy';
import {
  DEFAULT_ATTENDANCE_WINDOW_MINUTES,
  normalizePackageTotal,
  shouldAutoRecordAttendance,
} from '../lib/classroomManagement';
import {
  classifyTeacherIdentifierInput,
  generateAcademyJoinCode,
  isValidAcademyJoinCodeFormat,
  normalizeAcademyJoinCode,
} from '../lib/academyManagement';
import {
  computeLinkCodeExpiresAt,
  generateSixDigitParentLinkCode,
  isParentLinkCodeUsable,
  isValidSixDigitParentLinkCode,
  normalizeSixDigitParentLinkCode,
} from '../lib/parentStudentLink';
import {
  computeNextScheduledDate,
  normalizeWeekdaysList,
  parseTimeHHMM,
  postponeSingleSessionOccurrence,
} from '../lib/weeklySchedule';
import {
  formatLocalDateKey,
  validateAndNormalizeStudentEvaluation,
  validateMeetingUrl,
} from '../lib/sessionMonitoring';
import {
  buildGroupAttendanceLogId,
  buildSessionQualityFeedbackId,
  canSubstituteActOnGroupDate,
  normalizeTrialAssessment,
} from '../lib/studentProgress';
import {
  buildMeetingLinkSystemNoticeText,
  canUserManageGroupChat,
  canUserSendGroupChatMessage,
  GROUP_CHAT_REALTIME_LIMIT,
  resolveGroupChatSenderRole,
  sortGroupMessagesChronologically,
  validateGroupChatMessageText,
} from '../lib/groupChat';
import {
  buildGroupInvitePreviewPayload,
  canManageGroupInvite,
  generateGroupInviteCode,
  isGroupInviteUsable,
  normalizeGroupInviteCode,
  parseGroupInviteDoc,
} from '../lib/groupInvites';
import {
  AcademyTeacher,
  AcademyTeacherInviteStatus,
  AcademyTeacherStatus,
  AccountStatus,
  ActivityLog,
  AdminAuditActionType,
  AdminAuditLog,
  AppNotification,
  AppReleaseConfig,
  BillingLedgerStatus,
  ChatThread,
  ChildProfile,
  ClassEnrollment,
  ContactLinksConfig,
  CourseGroup,
  CourseGroupAttendanceLog,
  CourseGroupMessage,
  CourseGroupMessageSenderRole,
  EnrollmentType,
  EvaluationAttendanceStatus,
  EvaluationPerformanceRating,
  FeatureFlagKey,
  FeatureFlagRule,
  GroupInvitePreview,
  GroupPointActionType,
  GroupPointEvent,
  HomeworkGradeStatus,
  LessonAttendanceLog,
  LessonAttendanceValue,
  Listing,
  ListingSector,
  ListingStatus,
  ListingTier,
  ListingType,
  MarketplaceRating,
  MarketplaceRatingTargetType,
  MeetingRoom,
  MeetingRoomTargetType,
  NotificationType,
  PaidListingDurationUnit,
  ParentStudentLink,
  ParentStudentLinkCode,
  ParentStudentLinkCodeRole,
  PaymentMethod,
  PaymentReceivingGroup,
  PlatformFeatureFlagsConfig,
  PricingModel,
  ProfileAttachment,
  ProfileSetupStatus,
  RemoteVariablesConfig,
  RenewalRequestStatus,
  ReviewRecord,
  ScheduledSessionItem,
  ScheduledSessionStatus,
  SessionFormat,
  SessionLinkStatus,
  SessionQualityFeedback,
  SessionQualityFeedbackSourceType,
  SoftDeleteOptionsConfig,
  StudentEvaluationRecord,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionSettings,
  SubscriptionStatus,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketStatus,
  TeacherAcademicNote,
  TeacherStudentDossier,
  TrialFollowupStatus,
  TrialStatus,
  UserGender,
  UserProfile,
  UserRole,
  WeeklyScheduleConfig,
} from '../types/sila';

export { DEFAULT_FEATURE_FLAGS_CONFIG, DEFAULT_REMOTE_VARIABLES_CONFIG };

export const DEFAULT_SUBSCRIPTION_SETTINGS: SubscriptionSettings = {
  subscriptions_enabled: true,
  auto_unlock_enabled: false,
  free_listings_enabled: false,
  free_listings_limit: 1,
  paid_listing_duration_unit: 'both',
  currency: 'EGP',
  monthly_price: 50,
  monthly_duration_days: 30,
  annual_price: 2400,
  annual_duration_days: 365,
  allowed_payment_methods: ['vodafone_cash', 'instapay', 'bank_transfer'],
  collection_mode: 'account',
  collection_payment_url: '',
  collection_account: '01000000000',
  collection_recipient: 'Sila edu Platform',
  collection_instructions:
    'Complete your subscription transfer and submit your transaction reference for administrative review.',
};

export const DEFAULT_APP_RELEASE_CONFIG: AppReleaseConfig = {
  latest_version: '1.1.0',
  min_supported_version: '1.0.0',
  force_update: false,
  release_notes_ar: 'تحسينات في تسجيل الدخول، الدفع المباشر داخل التطبيق، وتجربة الهاتف.',
  release_notes_en: 'Improvements to authentication, in-app checkout, and mobile layout.',
  android_update_url: '',
  web_reload_recommended: true,
};

export const DEFAULT_CONTACT_LINKS_CONFIG: ContactLinksConfig = {
  facebook_url: '',
  instagram_url: '',
  x_url: '',
  youtube_url: '',
  tiktok_url: '',
  linkedin_url: '',
  telegram_url: '',
  whatsapp_url: '',
  support_email: '',
};

export function getSmartPaymentCode(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
  return `SILA-${clean || 'USER'}`;
}

export function buildPaymentClaimId(paymentMethod: PaymentMethod, txRef: string): string {
  const normalizedRef = txRef
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
  return `${paymentMethod}_${normalizedRef}`.slice(0, 120);
}

function sliceCodePoints(val: string, max: number): string {
  if (max <= 0) return '';
  const codePoints = Array.from(val);
  if (codePoints.length <= max) return val;
  return codePoints.slice(0, max).join('');
}

function clampStr(val: string, max: number): string {
  return sliceCodePoints(val.trim(), max);
}

function assertMaxLength(
  val: string,
  max: number,
  labelAr: string,
  labelEn: string
): string {
  const trimmed = val.trim();
  const len = Array.from(trimmed).length;
  if (len > max) {
    throw new Error(
      `${labelAr} يتجاوز الحد الأقصى المسموح (${max} حرفاً). النص الحالي: ${len} حرفاً. / ${labelEn} exceeds the maximum length of ${max} characters.`
    );
  }
  return trimmed;
}

function snippetStr(val: string, max: number): string {
  const trimmed = val.trim();
  const codePoints = Array.from(trimmed);
  if (codePoints.length <= max) return trimmed;
  return `${codePoints.slice(0, Math.max(1, max - 1)).join('')}…`;
}

function sanitizeAttachmentUrl(val: string, maxLen: number): string {
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    if (trimmed.length > maxLen) {
      throw new Error(
        'حجم الملف أو الصورة المرفقة يتجاوز الحد المسموح به للحفظ المباشر. / Attachment exceeds maximum allowed size.'
      );
    }
    return trimmed;
  }
  return sliceCodePoints(trimmed, Math.min(2000, maxLen));
}

export function parseProfileAttachments(raw: unknown): ProfileAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: ProfileAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const contentType = typeof obj.content_type === 'string' ? obj.content_type.trim() : '';
    if (!url || !name) continue;
    result.push({
      url,
      name: clampStr(name, 160),
      content_type: clampStr(contentType || 'application/octet-stream', 120),
    });
    if (result.length >= 10) break;
  }
  return result;
}

export function parseSingleProfileAttachment(raw: unknown): ProfileAttachment | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const parsed = parseProfileAttachments([raw]);
  return parsed[0];
}

function sanitizeProfileAttachments(items: ProfileAttachment[]): ProfileAttachment[] {
  const clean: ProfileAttachment[] = [];
  let totalChars = 0;
  for (const item of items.slice(0, 10)) {
    const url = sanitizeAttachmentUrl(item.url || '', 240000);
    const name = clampStr(item.name || 'attachment', 160) || 'attachment';
    const contentType = clampStr(item.content_type || 'application/octet-stream', 120) || 'application/octet-stream';
    if (!url) continue;
    totalChars += url.length + name.length + contentType.length;
    if (totalChars > 650000) {
      throw new Error(
        'إجمالي حجم المرفقات المحفوظة مباشرة كبير جداً؛ يرجى تقليل عدد الملفات المرفقة أو اختيار ملفات أصغر. / Total inline attachments size exceeds the document limit; please remove some files or use smaller files.'
      );
    }
    clean.push({
      url,
      name,
      content_type: contentType,
    });
  }
  return clean;
}

function ensureMinName(val: string | undefined, fallback: string): string {
  const clean = clampStr(val || '', 120);
  return Array.from(clean).length >= 2 ? clean : fallback;
}

function shortListingTitle(val: string | undefined, fallback = 'Course'): string {
  const firstLine = (val || '')
    .split('\n')
    .map((s) => s.trim())
    .find(Boolean);
  return clampStr(firstLine || val || fallback, 80) || fallback;
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code.includes('permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

async function runInChunks<T>(
  items: T[],
  chunkSize: number,
  worker: (item: T) => Promise<unknown>
): Promise<void> {
  if (items.length === 0) return;
  const size = Math.max(1, chunkSize);
  for (let i = 0; i < items.length; i += size) {
    const slice = items.slice(i, i + size);
    await Promise.all(slice.map((item) => worker(item)));
  }
}

export async function createNotification(params: {
  recipient_id: string;
  sender_id: string;
  sender_name: string;
  type: NotificationType;
  title: string;
  body: string;
  target_section: AppNotification['target_section'];
  related_id?: string;
  allowSelf?: boolean;
  customId?: string;
}): Promise<boolean> {
  if (!params.recipient_id) return false;
  if (!auth.currentUser || !auth.currentUser.emailVerified) return false;
  if (!params.allowSelf && params.recipient_id === params.sender_id) return false;
  const rawId = params.customId ? params.customId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) : '';
  const id = rawId.length >= 1 ? rawId : generateDocId('ntf');
  if (rawId) {
    try {
      const existingSnap = await getDoc(doc(db, 'notifications', id));
      if (existingSnap.exists()) {
        return false;
      }
    } catch {
      // Missing doc or unreadable pre-check: proceed safely to setDoc
    }
  }
  const buildPayload = (type: NotificationType): Record<string, unknown> => {
    const payload: Record<string, unknown> = {
      recipient_id: params.recipient_id,
      sender_id: params.sender_id,
      sender_name: ensureMinName(params.sender_name, 'Sila edu User'),
      type,
      title: clampStr(params.title || 'New Alert', 160),
      body: clampStr(params.body || 'You have a new update on Sila edu.', 500),
      target_section: params.target_section,
      is_read: false,
      created_at: serverTimestamp(),
    };
    if (params.related_id) {
      payload.related_id = clampStr(params.related_id, 128);
    }
    return payload;
  };
  try {
    await setDoc(doc(db, 'notifications', id), buildPayload(params.type));
    return true;
  } catch (err) {
    if (params.type === 'class_reminder' && isPermissionDeniedError(err)) {
      try {
        await setDoc(doc(db, 'notifications', id), buildPayload('general'));
        return true;
      } catch (fallbackErr) {
        console.warn('Notification fallback dispatch skipped:', fallbackErr);
        return false;
      }
    }
    // Notifications must never break primary marketplace/chat operations
    console.warn('Notification dispatch skipped:', err);
    return false;
  }
}

export interface BulkRelationshipNotifRecipient {
  recipientId: string;
  type: NotificationType;
  title: string;
  body: string;
  targetSection?: AppNotification['target_section'];
  relatedId?: string;
  customId?: string;
}

export async function dispatchBulkRelationshipNotifications(params: {
  sourceType: 'course_group' | 'meeting_room' | 'listing_expiry' | 'group_invite_teacher';
  sourceId: string;
  previousRoomId?: string;
  senderId: string;
  senderName: string;
  recipients: BulkRelationshipNotifRecipient[];
}): Promise<number> {
  if (!auth.currentUser || !auth.currentUser.emailVerified || params.recipients.length === 0) {
    return 0;
  }

  try {
    const callable = httpsCallable<
      {
        sourceType: string;
        sourceId: string;
        previousRoomId?: string;
        senderName: string;
        recipients: Array<{
          recipientId: string;
          type: NotificationType;
          title: string;
          body: string;
          targetSection: AppNotification['target_section'];
          relatedId?: string;
          customId?: string;
        }>;
      },
      { sentCount: number }
    >(functions, 'sendBulkRelationshipNotifications');

    const res = await callable({
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      previousRoomId: params.previousRoomId,
      senderName: ensureMinName(params.senderName, 'Sila edu User'),
      recipients: params.recipients.map((item) => ({
        recipientId: item.recipientId,
        type: item.type,
        title: clampStr(item.title || 'New Alert', 160),
        body: clampStr(item.body || 'You have a new update on Sila edu.', 500),
        targetSection: item.targetSection || 'classroom',
        relatedId: item.relatedId,
        customId: item.customId,
      })),
    });
    return Number(res.data?.sentCount ?? 0) || 0;
  } catch (err) {
    const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    const isUndeployed = code.includes('not-found') || code.includes('unimplemented');
    if (isUndeployed && params.sourceType !== 'listing_expiry' && params.sourceType !== 'group_invite_teacher') {
      await runInChunks(params.recipients, 25, (item) =>
        createNotification({
          recipient_id: item.recipientId,
          sender_id: params.senderId,
          sender_name: params.senderName,
          type: item.type,
          title: item.title,
          body: item.body,
          target_section: item.targetSection || 'classroom',
          related_id: item.relatedId || params.sourceId,
          customId: item.customId,
        })
      );
      return params.recipients.length;
    }
    console.warn('Bulk relationship notification dispatch skipped:', err);
    return 0;
  }
}

export async function dispatchListingExpiryNotification(params: {
  recipientId: string;
  senderName: string;
  listingId: string;
  title: string;
  body: string;
  customId: string;
}): Promise<boolean> {
  const sent = await dispatchBulkRelationshipNotifications({
    sourceType: 'listing_expiry',
    sourceId: params.listingId,
    senderId: params.recipientId,
    senderName: params.senderName,
    recipients: [
      {
        recipientId: params.recipientId,
        type: 'subscription_update',
        title: params.title,
        body: params.body,
        targetSection: 'mypage',
        relatedId: params.listingId,
        customId: params.customId,
      },
    ],
  });
  return sent > 0;
}

// TRANSITIONAL (Phase 7 Item 8): fallback for bootstrap owner until custom claims are rolled out
const isTransitionalOwnerEmail = (email?: string | null): boolean =>
  Boolean(email && email.trim().toLowerCase() === 'moftahm7174@gmail.com');

export async function recordUserLoginTimestamp(
  uid: string,
  options?: { emailVerified?: boolean; email?: string | null; throwOnError?: boolean }
): Promise<void> {
  if (!uid) return;
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) return;
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, privateSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(privateRef),
      ]);

      if (userSnap.exists()) {
        const userPatch: Record<string, unknown> = {
          last_login_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        };
        if (options?.emailVerified !== undefined) {
          userPatch.email_verified = Boolean(options.emailVerified);
        }
        tx.set(userRef, userPatch, { merge: true });
      } else {
        const resolvedVerified =
          options?.emailVerified !== undefined
            ? Boolean(options.emailVerified)
            : Boolean(currentUser.emailVerified);
        const resolvedEmail = options?.email ?? currentUser.email ?? '';
        let hasClaimAdmin = false;
        try {
          const tokenRes = await currentUser.getIdTokenResult();
          hasClaimAdmin = Boolean(
            tokenRes?.claims?.admin === true || tokenRes?.claims?.role === 'super_admin'
          );
        } catch {
          hasClaimAdmin = false;
        }
        const isOwner = Boolean(
          resolvedVerified && (hasClaimAdmin || isTransitionalOwnerEmail(resolvedEmail))
        );
        tx.set(
          userRef,
          buildInitialUserDocPayload({
            uid,
            email: resolvedEmail,
            displayName: currentUser.displayName,
            photoURL: currentUser.photoURL,
            emailVerified: resolvedVerified,
            agreedLegal: false,
            isOwner,
            nowToken: serverTimestamp(),
          }),
          { merge: true }
        );
      }

      if (privateSnap.exists()) {
        const privatePatch: Record<string, unknown> = {
          last_login_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        };
        if (options?.email && !String(privateSnap.data()?.email || '').trim()) {
          privatePatch.email = options.email.trim().slice(0, 200);
        }
        tx.set(privateRef, privatePatch, { merge: true });
      } else {
        tx.set(
          privateRef,
          buildInitialPrivateInfoPayload({
            uid,
            email: options?.email ?? currentUser.email ?? '',
            phone: '',
            nowToken: serverTimestamp(),
          }),
          { merge: true }
        );
      }
    });
  } catch (err) {
    console.error(`Failed to record login timestamp for users/${uid}:`, err);
    if (options?.throwOnError) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }
}

export async function ensureUserFirestoreRecord(params: {
  user: FirebaseUser;
  preferredUsername?: string;
  fullName?: string;
  agreedLegal?: boolean;
  isNewRegistration?: boolean;
  isOwnerEmail?: boolean;
}): Promise<{ created: boolean }> {
  const { user } = params;
  if (!user?.uid) {
    throw new Error('Cannot sync Firestore record without an authenticated user UID.');
  }
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  const candidateUsername = normalizeBootUsername(params.preferredUsername);
  const usernameRef = candidateUsername ? doc(db, 'usernames', candidateUsername) : null;
  const resolvedDisplayName = params.fullName?.trim() || user.displayName;

  let created = false;

  try {
    const userSnap = await getDoc(userRef);

    if (!userSnap.exists()) {
      created = true;
      let claimedUsername: string | undefined;

      if (usernameRef && candidateUsername) {
        try {
          const usernameSnap = await getDoc(usernameRef);
          if (!usernameSnap.exists() || usernameSnap.data()?.uid === user.uid) {
            await setDoc(usernameRef, {
              uid: user.uid,
              username: candidateUsername,
              usernameNormalized: candidateUsername,
              created_at:
                usernameSnap.exists() && usernameSnap.data()?.created_at
                  ? usernameSnap.data().created_at
                  : serverTimestamp(),
              updated_at: serverTimestamp(),
            });
            claimedUsername = candidateUsername;
          }
        } catch (unameErr) {
          console.warn('Non-fatal username claim warning during bootstrap:', unameErr);
        }
      }

      const userDocPayload = buildInitialUserDocPayload({
        uid: user.uid,
        email: user.email,
        displayName: resolvedDisplayName,
        photoURL: user.photoURL,
        username: claimedUsername,
        emailVerified: Boolean(user.emailVerified),
        agreedLegal: params.agreedLegal,
        isOwner: Boolean(params.isOwnerEmail),
        nowToken: serverTimestamp(),
      });
      await setDoc(userRef, userDocPayload, { merge: true });

      const privateSnap = await getDoc(privateRef);
      const existingPrivateData = privateSnap.exists() ? privateSnap.data() : null;
      await setDoc(
        privateRef,
        buildInitialPrivateInfoPayload({
          uid: user.uid,
          email: user.email || String(existingPrivateData?.email || ''),
          phone: String(existingPrivateData?.phone || ''),
          username:
            claimedUsername ??
            normalizeBootUsername(String(existingPrivateData?.username || '')),
          nowToken: serverTimestamp(),
        }),
        { merge: true }
      );
    } else {
      const existingData = (userSnap.data() || {}) as Record<string, unknown>;
      const repair = buildSafeUserRepairUpdates({
        uid: user.uid,
        existingData,
        displayName: resolvedDisplayName,
        email: user.email,
        username: candidateUsername,
        agreedLegal: params.agreedLegal,
        isOwner: Boolean(params.isOwnerEmail),
        includeOptionalDisplayName: true,
      });
      const userPatch: Record<string, unknown> = {
        ...repair.patch,
        email_verified: Boolean(user.emailVerified),
        last_login_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };

      await setDoc(userRef, userPatch, { merge: true });

      const existingUname =
        normalizeBootUsername(String(existingData.username || '')) || candidateUsername;
      if (existingUname) {
        try {
          const existingUnameRef = doc(db, 'usernames', existingUname);
          const existingUnameSnap = await getDoc(existingUnameRef);
          if (!existingUnameSnap.exists()) {
            await setDoc(existingUnameRef, {
              uid: user.uid,
              username: existingUname,
              usernameNormalized: existingUname,
              created_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
          } else if (existingUnameSnap.data()?.uid === user.uid) {
            const uData = existingUnameSnap.data() || {};
            const needsUnameSync =
              uData.usernameNormalized !== existingUname || 'email' in uData;
            if (needsUnameSync) {
              await updateDoc(existingUnameRef, {
                usernameNormalized: existingUname,
                ...( 'email' in uData ? { email: deleteField() } : {} ),
                updated_at: serverTimestamp(),
              });
            }
          }
        } catch (unameSyncErr) {
          console.warn('Non-fatal username lookup backfill warning:', unameSyncErr);
        }
      }

      const privateSnap = await getDoc(privateRef);
      if (privateSnap.exists()) {
        const existingPrivateData = privateSnap.data();
        const privatePatch: Record<string, unknown> = {
          last_login_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        };
        if (user.email && !String(existingPrivateData?.email || '').trim()) {
          privatePatch.email = user.email.trim().slice(0, 200);
        }
        await setDoc(privateRef, privatePatch, { merge: true });
      } else {
        await setDoc(
          privateRef,
          buildInitialPrivateInfoPayload({
            uid: user.uid,
            email: user.email || '',
            phone: '',
            username: normalizeBootUsername(String(existingData.username || '')),
            nowToken: serverTimestamp(),
          }),
          { merge: true }
        );
      }
    }
  } catch (error) {
    console.error(`Failed to sync Firestore user record (${path}):`, error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  try {
    if (user.email && user.emailVerified) {
      await syncUserEmailLookup(user.uid, user.email);
    }
    if (created || params.isNewRegistration) {
      await logUserActivity(
        user.uid,
        'account_created',
        'New account registered and synced to Firestore',
        { email_verified: Boolean(user.emailVerified) }
      );
    } else {
      await logUserActivity(
        user.uid,
        'user_signed_in',
        'User signed in and updated login timestamp',
        { email_verified: Boolean(user.emailVerified) }
      );
    }
  } catch (nonFatalErr) {
    console.warn('Non-fatal post-auth activity/lookup sync warning:', nonFatalErr);
  }

  return { created };
}

export async function updateNotificationsLastCheckedAt(uid: string): Promise<void> {
  if (!uid) return;
  try {
    await setDoc(
      doc(db, 'users', uid, 'private', 'info'),
      {
        notifications_last_checked_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal if private info is not provisioned yet
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  if (!notificationId) return;
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      is_read: true,
      read_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function dismissNotification(notificationId: string): Promise<void> {
  if (!notificationId) return;
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      is_dismissed: true,
      is_read: true,
      dismissed_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function archivePreCutoffNotifications(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(ids)).filter(Boolean);
  if (uniqueIds.length === 0) return;
  const CHUNK = 400;
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      uniqueIds.slice(i, i + CHUNK).forEach((id) => {
        batch.update(doc(db, 'notifications', id), {
          is_read: true,
          is_dismissed: true,
          dismissed_at: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (error) {
    console.warn('Non-fatal pre-cutoff notification archive skipped:', error);
  }
}

export async function markAllNotificationsRead(
  items: AppNotification[],
  uid?: string
): Promise<void> {
  const unread = items.filter((n) => !n.is_read);
  try {
    if (unread.length > 0) {
      const CHUNK = 400;
      for (let i = 0; i < unread.length; i += CHUNK) {
        const batch = writeBatch(db);
        unread.slice(i, i + CHUNK).forEach((n) => {
          batch.update(doc(db, 'notifications', n.id), {
            is_read: true,
            read_at: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    }
    if (uid) {
      await updateNotificationsLastCheckedAt(uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

const publicUserProfileCache = createTtlMemoryCache<UserProfile | null>({
  ttlMs: PUBLIC_USER_PROFILE_CACHE_TTL_MS,
  maxEntries: 300,
});

export function clearPublicUserProfileCache(uid?: string): void {
  if (uid) {
    publicUserProfileCache.delete(uid);
  } else {
    publicUserProfileCache.clear();
  }
}

function mapPublicUserProfileSnap(snap: {
  id: string;
  exists: () => boolean;
  data: () => Record<string, unknown> | undefined;
}): UserProfile | null {
  if (!snap.exists()) return null;
  const d = snap.data() || {};
  return {
    uid: String(d.uid || snap.id),
    role: (d.role || 'instructor') as UserRole,
    full_name: String(d.full_name || 'Sila edu User'),
    username: d.username ? String(d.username) : undefined,
    avatar_url: d.avatar_url ? String(d.avatar_url) : undefined,
    country: String(d.country || ''),
    city: String(d.city || ''),
    timezone: String(d.timezone || ''),
    bio: d.bio ? String(d.bio) : undefined,
    gender: d.gender as UserGender | undefined,
    experiences: d.experiences ? String(d.experiences) : undefined,
    certificates: d.certificates ? String(d.certificates) : undefined,
    certificates_attachments: parseProfileAttachments(d.certificates_attachments),
    academy_licenses: d.academy_licenses ? String(d.academy_licenses) : undefined,
    academy_licenses_attachments: parseProfileAttachments(d.academy_licenses_attachments),
    intro_video: parseSingleProfileAttachment(d.intro_video),
    payment_info: undefined,
    working_days: Array.isArray(d.working_days) ? d.working_days.map(String) : [],
    working_hours: d.working_hours ? String(d.working_hours) : undefined,
    is_verified: Boolean(d.is_verified),
    email_verified: d.email_verified !== undefined ? Boolean(d.email_verified) : undefined,
    disclaimer_accepted: Boolean(d.disclaimer_accepted),
    terms_accepted: d.terms_accepted !== undefined ? Boolean(d.terms_accepted) : undefined,
    privacy_accepted: d.privacy_accepted !== undefined ? Boolean(d.privacy_accepted) : undefined,
    profile_setup_status: parseProfileSetupStatus(d.profile_setup_status),
    subscription_status: (d.subscription_status || 'none') as UserProfile['subscription_status'],
    subscription_plan: (d.subscription_plan || 'none') as UserProfile['subscription_plan'],
    listing_credits: d.listing_credits !== undefined ? Number(d.listing_credits) : undefined,
    free_listings_used:
      d.free_listings_used !== undefined ? Number(d.free_listings_used) : undefined,
    free_listings_override:
      d.free_listings_override !== undefined ? Number(d.free_listings_override) : undefined,
    active_subscription_id: d.active_subscription_id
      ? String(d.active_subscription_id)
      : undefined,
    academy_branches: Array.isArray(d.academy_branches) ? (d.academy_branches as UserProfile['academy_branches']) : [],
    academy_staff: Array.isArray(d.academy_staff) ? (d.academy_staff as UserProfile['academy_staff']) : [],
    account_status:
      d.account_status === 'suspended' || d.account_status === 'banned'
        ? d.account_status
        : 'active',
    is_deleted: d.is_deleted !== undefined ? Boolean(d.is_deleted) : undefined,
    rating_avg:
      typeof d.rating_avg === 'number' && Number.isFinite(d.rating_avg)
        ? d.rating_avg
        : undefined,
    rating_count:
      typeof d.rating_count === 'number' && Number.isFinite(d.rating_count)
        ? d.rating_count
        : undefined,
    last_login_at: d.last_login_at ? toDate(d.last_login_at) : undefined,
    created_at: toDate(d.created_at),
    updated_at: toDate(d.updated_at),
  };
}

export async function fetchPublicUserProfile(
  uid: string,
  options?: { bypassCache?: boolean }
): Promise<UserProfile | null> {
  if (!uid) return null;
  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  try {
    const res = await readDocCacheFirst({
      key: uid,
      memCache: publicUserProfileCache,
      getFromCache: () => getDocFromCache(userRef),
      getFromServer: () => getDoc(userRef),
      mapSnap: (snap) =>
        mapPublicUserProfileSnap({
          id: snap.id,
          exists: () => snap.exists(),
          data: () => snap.data() as Record<string, unknown> | undefined,
        }),
      bypassCache: options?.bypassCache,
    });
    if (!res.value) {
      publicUserProfileCache.delete(uid);
    }
    return res.value;
  } catch (error) {
    console.warn('Could not fetch public user profile:', path, error);
    return null;
  }
}

export async function fetchProviderPaymentInfo(providerUid: string): Promise<string> {
  if (!providerUid) return '';
  try {
    const snap = await getDoc(doc(db, 'users', providerUid, 'payment', 'info'));
    if (snap.exists()) {
      const val = snap.data()?.payment_info;
      return typeof val === 'string' ? val : '';
    }
    return '';
  } catch {
    return '';
  }
}

async function ensurePaymentAccessFromRelation(params: {
  providerId: string;
  studentId: string;
  sourceType: 'chat' | 'enrollment';
  sourceId: string;
}): Promise<void> {
  const providerId = String(params.providerId || '').trim();
  const studentId = String(params.studentId || '').trim();
  const sourceId = String(params.sourceId || '').trim();
  if (!providerId || !studentId || !sourceId || providerId === studentId) return;
  try {
    await setDoc(
      doc(db, 'users', providerId, 'payment_access', studentId),
      {
        provider_id: providerId,
        student_id: studentId,
        source_type: params.sourceType,
        source_id: sourceId,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal: rules or Cloud Function trigger handle provisioning without blocking callers
  }
}

export async function saveUserPaymentInfo(uid: string, paymentInfo: string): Promise<void> {
  assertAuthenticatedUserOwner(uid);
  await ensureFreshVerifiedToken();
  const cleanVal = assertMaxLength(paymentInfo, 1500, 'بيانات الدفع', 'Payment details');
  const path = `users/${uid}/payment/info`;
  try {
    await setDoc(doc(db, 'users', uid, 'payment', 'info'), {
      uid,
      payment_info: cleanVal,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserModerationInfo(uid: string): Promise<{
  suspended_until?: Date;
  moderation_reason?: string;
  moderated_at?: Date;
  moderated_by?: string;
  deleted_at?: Date;
  deleted_by?: string;
  delete_reason?: string;
  pre_delete_account_status?: AccountStatus;
}> {
  if (!uid) return {};
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'moderation'));
    if (!snap.exists()) return {};
    const d = snap.data();
    return {
      suspended_until: d.suspended_until ? toDate(d.suspended_until) : undefined,
      moderation_reason: d.moderation_reason ? String(d.moderation_reason) : undefined,
      moderated_at: d.moderated_at ? toDate(d.moderated_at) : undefined,
      moderated_by: d.moderated_by ? String(d.moderated_by) : undefined,
      deleted_at: d.deleted_at ? toDate(d.deleted_at) : undefined,
      deleted_by: d.deleted_by ? String(d.deleted_by) : undefined,
      delete_reason: d.delete_reason ? String(d.delete_reason) : undefined,
      pre_delete_account_status:
        d.pre_delete_account_status === 'active' ||
        d.pre_delete_account_status === 'suspended' ||
        d.pre_delete_account_status === 'banned'
          ? d.pre_delete_account_status
          : undefined,
    };
  } catch {
    return {};
  }
}

export async function logUserActivity(
  userId: string,
  actionType: string,
  summary: string,
  metadata: Record<string, string | number | boolean> = {}
): Promise<void> {
  const id = generateDocId('log');
  const path = `user_activity_logs/${id}`;
  try {
    await setDoc(doc(db, 'user_activity_logs', id), {
      user_id: userId,
      action_type: clampStr(actionType, 80),
      summary: clampStr(summary, 300),
      metadata,
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function tryLogUserActivity(
  userId: string,
  actionType: string,
  summary: string,
  metadata: Record<string, string | number | boolean> = {}
): Promise<void> {
  try {
    await logUserActivity(userId, actionType, summary, metadata);
  } catch (err) {
    console.warn('Activity log skipped:', err);
  }
}

export async function createListing(params: {
  creator: UserProfile;
  listing_type: ListingType;
  sector: ListingSector;
  title: string;
  description: string;
  session_format: SessionFormat;
  pricing_model: PricingModel;
  price: number;
  currency: string;
  max_capacity: number;
  schedule_days: string[];
  total_duration: string;
  teaching_languages?: string[];
  contact_info?: string;
  payment_info?: string;
  payment_receiving_groups?: PaymentReceivingGroup[];
  consumeListingCredit?: boolean;
  consumeFreeListing?: boolean;
  listing_tier?: ListingTier;
  duration_days?: number;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const cleanTitle = assertMaxLength(params.title, 2000, 'التخصص', 'Specialty');
  const cleanDescription = assertMaxLength(
    params.description,
    15000,
    'وصف الإعلان والمنهج',
    'Listing description'
  );
  const pricingCheck = validateListingPricing({
    rawPrice: params.price,
    rawCurrency: params.currency,
    listingType: params.listing_type,
    actorRole: params.creator.role,
  });
  if (!pricingCheck.valid) {
    throw new Error(`${pricingCheck.errorAr || ''} / ${pricingCheck.errorEn || 'Invalid pricing.'}`);
  }
  const cleanCurrency = pricingCheck.currency;
  const cleanDuration = clampStr(params.total_duration, 80);
  const cleanCreatorName = clampStr(params.creator.full_name || 'Sila edu User', 120);

  if (cleanTitle.length < 2) {
    throw new Error('يرجى إدخال التخصص المطلوب بوضوح (حرفان على الأقل).');
  }
  if (cleanDescription.length < 5) {
    throw new Error('يرجى إدخال وصف كافٍ للإعلان (5 أحرف على الأقل).');
  }
  if (cleanDuration.length < 1) {
    throw new Error('يرجى تحديد المدة الإجمالية للدورة أو الجلسات.');
  }
  if (cleanCreatorName.length < 2) {
    throw new Error('يرجى استكمال الاسم الكامل في الملف الشخصي أولاً.');
  }

  let authoritativePlan = params.creator.subscription_plan;
  let authoritativeCredits = params.creator.listing_credits;
  let authoritativeFreeUsed = Math.max(0, Math.round(Number(params.creator.free_listings_used ?? 0)));

  if (
    (params.consumeListingCredit || params.consumeFreeListing) &&
    params.listing_type === 'offer'
  ) {
    try {
      const freshUserSnap = await getDoc(doc(db, 'users', params.creator.uid));
      if (freshUserSnap.exists()) {
        const freshData = freshUserSnap.data();
        if (typeof freshData.subscription_plan === 'string') {
          authoritativePlan = freshData.subscription_plan as UserProfile['subscription_plan'];
        }
        if (freshData.listing_credits !== undefined) {
          authoritativeCredits = Number(freshData.listing_credits);
        }
        if (freshData.free_listings_used !== undefined) {
          authoritativeFreeUsed = Math.max(0, Math.round(Number(freshData.free_listings_used)));
        }
      }
    } catch {
      // Fallback to in-memory profile if offline/cached
    }
  }

  const shouldDecrementCredit =
    Boolean(params.consumeListingCredit) &&
    params.listing_type === 'offer' &&
    authoritativePlan !== 'annual' &&
    authoritativeCredits !== undefined;

  if (shouldDecrementCredit && (authoritativeCredits ?? 0) < 1) {
    throw new Error(
      'رصيد نشر الإعلانات قد نفد. اختر باقة الإعلان الواحد أو الباقة السنوية للمتابعة.'
    );
  }

  const shouldConsumeFree =
    !shouldDecrementCredit &&
    Boolean(params.consumeFreeListing) &&
    params.listing_type === 'offer';

  // Ensure Firestore auth token has synced email_verified claim after recent verification
  if (auth.currentUser) {
    try {
      const tokenRes = await auth.currentUser.getIdTokenResult();
      if (auth.currentUser.emailVerified && !tokenRes.claims.email_verified) {
        await auth.currentUser.getIdToken(true);
      }
    } catch {
      // Proceed with existing token if offline/transient error
    }
  }

  const resolvedScheduleDays = normalizeScheduleDays(
    params.schedule_days.map((d) => clampStr(d, 30)).filter(Boolean)
  ).slice(0, 7);

  const resolvedLanguages = Array.isArray(params.teaching_languages)
    ? Array.from(
        new Set(
          params.teaching_languages
            .map((l) => {
              const clamped = clampStr(l, 40);
              return clamped ? normalizeTeachingLanguageKey(clamped) || clamped : '';
            })
            .filter(Boolean)
        )
      ).slice(0, 10)
    : [];

  const resolvedPaymentReceivingGroups =
    params.listing_type === 'offer'
      ? normalizePaymentReceivingGroups(params.payment_receiving_groups)
      : [];

  const id = generateDocId('lst');
  const path = `listings/${id}`;
  const listingPayload: Record<string, unknown> = {
    creator_id: params.creator.uid,
    creator_name: ensureMinName(cleanCreatorName, 'Sila edu Provider'),
    creator_role: params.creator.role,
    creator_verified: Boolean(params.creator.is_verified),
    listing_type: params.listing_type,
    sector: params.sector,
    title: cleanTitle,
    description: cleanDescription,
    session_format: params.session_format,
    pricing_model: params.pricing_model,
    price: pricingCheck.price,
    currency: cleanCurrency,
    current_participants: 0,
    max_capacity: Math.max(1, Math.min(500, Number(params.max_capacity) || 1)),
    schedule_days: resolvedScheduleDays.length > 0 ? resolvedScheduleDays : ['Flexible'],
    total_duration: cleanDuration,
    teaching_languages: resolvedLanguages,
    payment_receiving_groups: resolvedPaymentReceivingGroups,
    status: 'active',
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (params.creator.avatar_url) {
    const cleanAvatar = sanitizeAttachmentUrl(params.creator.avatar_url, 250000);
    if (cleanAvatar) {
      listingPayload.creator_avatar_url = cleanAvatar;
    }
  }
  if (params.creator.bio) {
    listingPayload.creator_bio = clampStr(params.creator.bio, 3000);
  }
  if (params.creator.experiences) {
    listingPayload.creator_experiences = clampStr(params.creator.experiences, 2000);
  }
  if (params.creator.certificates) {
    listingPayload.creator_certificates = clampStr(params.creator.certificates, 2000);
  }
  if (params.creator.academy_licenses) {
    listingPayload.creator_licenses = clampStr(params.creator.academy_licenses, 2000);
  }
  if (params.creator.gender) {
    listingPayload.creator_gender = params.creator.gender;
  }

  if (shouldConsumeFree) {
    listingPayload.listing_tier = 'free';
  } else if (
    (params.listing_tier === 'monthly' || params.listing_tier === 'annual') &&
    params.duration_days
  ) {
    const cleanDays = Math.max(1, Math.min(3650, Math.round(Number(params.duration_days) || 30)));
    listingPayload.listing_tier = params.listing_tier;
    listingPayload.duration_days = cleanDays;
    listingPayload.expires_at = Timestamp.fromDate(new Date(Date.now() + cleanDays * 86400000));
  } else if (params.listing_tier === 'free') {
    listingPayload.listing_tier = 'free';
  }

  try {
    if (shouldDecrementCredit || shouldConsumeFree) {
      const publishOfferCallable = httpsCallable<
        Record<string, unknown>,
        { ok: boolean; listingId: string }
      >(functions, 'publishOrRenewOfferWithCredit');
      const result = await publishOfferCallable({
        mode: 'create',
        listingId: id,
        listing: {
          sector: params.sector,
          title: cleanTitle,
          description: cleanDescription,
          session_format: params.session_format,
          pricing_model: params.pricing_model,
          price: pricingCheck.price,
          currency: cleanCurrency,
          max_capacity: Math.max(1, Math.min(500, Number(params.max_capacity) || 1)),
          schedule_days: resolvedScheduleDays.length > 0 ? resolvedScheduleDays : ['Flexible'],
          total_duration: cleanDuration,
          teaching_languages: resolvedLanguages,
          payment_receiving_groups: resolvedPaymentReceivingGroups,
          listing_tier: shouldConsumeFree ? 'free' : params.listing_tier,
        },
      });
      const createdId = result.data?.listingId || id;
      await logUserActivity(params.creator.uid, 'listing_created', `Published "${cleanTitle}"`, {
        listing_id: createdId,
        listing_type: params.listing_type,
        sector: params.sector,
      });
      return createdId;
    }

    await setDoc(doc(db, 'listings', id), listingPayload);

    await logUserActivity(params.creator.uid, 'listing_created', `Published "${cleanTitle}"`, {
      listing_id: id,
      listing_type: params.listing_type,
      sector: params.sector,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateListing(
  listingId: string,
  params: {
    editorUid: string;
    sector: ListingSector;
    title: string;
    description: string;
    session_format: SessionFormat;
    pricing_model: PricingModel;
    price: number;
    currency: string;
    max_capacity: number;
    schedule_days: string[];
    total_duration: string;
    teaching_languages?: string[];
    contact_info?: string;
    payment_info?: string;
    payment_receiving_groups?: PaymentReceivingGroup[];
  }
): Promise<void> {
  const cleanTitle = assertMaxLength(params.title, 2000, 'التخصص', 'Specialty');
  const cleanDescription = assertMaxLength(
    params.description,
    15000,
    'وصف الإعلان والمنهج',
    'Listing description'
  );
  const cleanCurrency = normalizeCurrencyCode(params.currency) || 'EGP';
  const cleanPrice = Math.max(
    0,
    Math.min(MAX_LISTING_PRICE_SANITY, Math.round((Number(params.price) || 0) * 100) / 100)
  );
  const cleanDuration = clampStr(params.total_duration, 80);

  if (cleanTitle.length < 2) {
    throw new Error('يرجى إدخال التخصص المطلوب بوضوح (حرفان على الأقل).');
  }
  if (cleanDescription.length < 5) {
    throw new Error('يرجى إدخال وصف كافٍ للإعلان (5 أحرف على الأقل).');
  }
  if (cleanDuration.length < 1) {
    throw new Error('يرجى تحديد المدة الإجمالية للدورة أو الجلسات.');
  }

  await ensureFreshVerifiedToken();

  const resolvedScheduleDays = normalizeScheduleDays(
    params.schedule_days.map((d) => clampStr(d, 30)).filter(Boolean)
  ).slice(0, 7);

  const resolvedLanguages = Array.isArray(params.teaching_languages)
    ? Array.from(
        new Set(
          params.teaching_languages
            .map((l) => {
              const clamped = clampStr(l, 40);
              return clamped ? normalizeTeachingLanguageKey(clamped) || clamped : '';
            })
            .filter(Boolean)
        )
      ).slice(0, 10)
    : [];

  const path = `listings/${listingId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      sector: params.sector,
      title: cleanTitle,
      description: cleanDescription,
      session_format: params.session_format,
      pricing_model: params.pricing_model,
      price: cleanPrice,
      currency: cleanCurrency,
      max_capacity: Math.max(1, Math.min(500, Number(params.max_capacity) || 1)),
      schedule_days: resolvedScheduleDays.length > 0 ? resolvedScheduleDays : ['Flexible'],
      total_duration: cleanDuration,
      teaching_languages: resolvedLanguages,
      updated_at: serverTimestamp(),
    };
    if (params.payment_receiving_groups !== undefined) {
      updatePayload.payment_receiving_groups = normalizePaymentReceivingGroups(
        params.payment_receiving_groups
      );
    }

    await updateDoc(doc(db, 'listings', listingId), updatePayload);

    await logUserActivity(params.editorUid, 'listing_updated', `Updated "${cleanTitle}"`, {
      listing_id: listingId,
      sector: params.sector,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateListingStatus(
  listingId: string,
  status: ListingStatus,
  adminAudit?: { adminUid: string; reason: string }
): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `listings/${listingId}`;
  try {
    let resolvedAdminUid = '';
    let cleanAuditReason = '';
    if (adminAudit) {
      resolvedAdminUid = await resolveAuthenticatedAdminUid(adminAudit.adminUid);
      const reasonCheck = validateAdminActionReason(adminAudit.reason);
      if (!reasonCheck.valid) {
        throw new Error(reasonCheck.errorEn || 'Valid audit reason (min 3 chars) is required.');
      }
      cleanAuditReason = reasonCheck.cleanReason;
    }

    const snap = await getDoc(doc(db, 'listings', listingId));
    if (!snap.exists()) {
      throw new Error('الإعلان غير موجود. / Listing not found.');
    }
    const data = snap.data();
    const prevStatus = (data.status || 'active') as ListingStatus;
    const creatorId = String(data.creator_id || '');
    const listingTitle = String(data.title || listingId);
    const expiresAt = data.expires_at ? toDate(data.expires_at) : undefined;
    const isDeleted = Boolean(data.is_deleted);

    const ownerProfile =
      status === 'active' || adminAudit
        ? await fetchPublicUserProfile(creatorId).catch(() => null)
        : null;

    const transitionCheck = validateListingStatusTransition({
      listing: {
        status: prevStatus,
        is_deleted: isDeleted,
        expires_at: expiresAt,
      },
      nextStatus: status,
      ownerProfile,
      isAdminActor: Boolean(adminAudit),
    });
    if (!transitionCheck.allowed) {
      throw new Error(
        `${transitionCheck.errorAr || 'لا يمكن تطبيق هذه الحالة على الإعلان.'} / ${transitionCheck.errorEn || 'Listing status transition blocked.'}`
      );
    }

    await updateDoc(doc(db, 'listings', listingId), {
      status,
      updated_at: serverTimestamp(),
    });

    if (adminAudit) {
      await writeAdminAuditLog({
        adminUid: resolvedAdminUid,
        actionType: status === 'moderated' ? 'listing_moderated' : 'listing_restore',
        targetUserId: creatorId,
        targetCollection: 'listings',
        targetDocId: listingId,
        reason: cleanAuditReason,
        summary: `Changed listing "${listingTitle}" status from ${prevStatus} to ${status}`,
        sharedPartyPreserved: true,
        beforeSnapshot: {
          status: prevStatus,
          is_deleted: isDeleted,
          listing_tier: String(data.listing_tier || ''),
        },
        afterSnapshot: {
          status,
          is_deleted: isDeleted,
        },
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeListing(
  listingId: string,
  options?: { actorUid?: string; reason?: string; currentStatus?: ListingStatus }
): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `listings/${listingId}`;
  try {
    const actorUid = options?.actorUid || auth.currentUser?.uid || '';
    if (!actorUid) {
      throw new Error('يجب تسجيل الدخول لحذف الإعلان. / Authentication is required to remove a listing.');
    }
    const snap = await getDoc(doc(db, 'listings', listingId));
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.is_deleted) return;

    const prevStatus = (options?.currentStatus || data.status || 'active') as ListingStatus;
    const isAdminActor = await isCurrentAuthSuperAdmin();
    if (prevStatus === 'moderated' && !isAdminActor) {
      throw new Error(
        'لا يمكن حذف إعلان محجوب إدارياً إلا بواسطة المشرف العام. / Only Super Admin can remove moderated listings.'
      );
    }

    const cleanReason = options?.reason ? clampStr(options.reason.trim(), 600) : '';
    const patch: Record<string, unknown> = {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      pre_delete_status: prevStatus,
      status: 'closed',
      updated_at: serverTimestamp(),
    };
    if (cleanReason) {
      patch.delete_reason = cleanReason;
    }
    await updateDoc(doc(db, 'listings', listingId), patch);

    if (isAdminActor) {
      await writeAdminAuditLog({
        adminUid: actorUid,
        actionType: 'listing_soft_delete',
        targetUserId: String(data.creator_id || actorUid),
        targetCollection: 'listings',
        targetDocId: listingId,
        reason: cleanReason || 'Listing soft-deleted by Super Admin',
        summary: `Soft-deleted listing "${String(data.title || listingId)}" (${listingId})`,
        sharedPartyPreserved: true,
        beforeSnapshot: {
          status: prevStatus,
          is_deleted: false,
        },
        afterSnapshot: {
          status: 'closed',
          pre_delete_status: prevStatus,
          is_deleted: true,
        },
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function isCurrentAuthSuperAdmin(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  try {
    const tokenRes = await user.getIdTokenResult();
    if (tokenRes?.claims?.admin === true || tokenRes?.claims?.role === 'super_admin') {
      return true;
    }
  } catch {
    // Fall through to admins/{uid} / transitional email check
  }
  if (isTransitionalOwnerEmail(user.email)) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

export async function renewPaidListing(params: {
  listing: Listing;
  owner: UserProfile;
  settings: SubscriptionSettings;
}): Promise<{ expiresAt: Date; durationDays: number; tier: 'monthly' | 'annual' }> {
  const { listing, owner, settings } = params;
  if (listing.creator_id !== owner.uid) {
    throw new Error('Only the listing owner can renew this listing.');
  }
  if (listing.status === 'moderated') {
    throw new Error('Moderated listings cannot be renewed.');
  }
  if (listing.listing_type !== 'offer') {
    throw new Error('Only offer listings require paid renewal.');
  }

  await ensureFreshVerifiedToken();

  let authoritativeRole = owner.role;
  let authoritativeStatus = owner.subscription_status;
  let authoritativePlan = owner.subscription_plan;
  let authoritativeCredits = owner.listing_credits;

  try {
    const freshSnap = await getDoc(doc(db, 'users', owner.uid));
    if (freshSnap.exists()) {
      const freshData = freshSnap.data();
      if (typeof freshData.role === 'string') {
        authoritativeRole = freshData.role as UserRole;
      }
      if (typeof freshData.subscription_status === 'string') {
        authoritativeStatus = freshData.subscription_status as UserProfile['subscription_status'];
      }
      if (typeof freshData.subscription_plan === 'string') {
        authoritativePlan = freshData.subscription_plan as UserProfile['subscription_plan'];
      }
      authoritativeCredits =
        freshData.listing_credits !== undefined ? Number(freshData.listing_credits) : undefined;
    }
  } catch {
    // Fallback to in-memory profile
  }

  const isOwnerAdmin = authoritativeRole === 'super_admin' || owner.role === 'super_admin';
  const hasAnnual = authoritativeStatus === 'active' && authoritativePlan === 'annual';
  const hasLegacyMonthly =
    authoritativeStatus === 'active' &&
    (authoritativePlan === 'per_listing' || authoritativePlan === 'monthly') &&
    authoritativeCredits === undefined;
  const hasCredit = authoritativeCredits !== undefined && authoritativeCredits >= 1;
  const needsCreditDecrement =
    settings.subscriptions_enabled && !isOwnerAdmin && !hasAnnual && !hasLegacyMonthly;

  if (needsCreditDecrement && !hasCredit) {
    throw new Error('NO_RENEWAL_CREDIT');
  }

  const resolved = resolvePaidListingDuration(settings, authoritativePlan);
  const cleanDays = Math.max(1, Math.min(3650, Math.round(resolved.durationDays || 30)));
  const nowMs = Date.now();
  const baseMs =
    listing.expires_at && listing.expires_at.getTime() > nowMs
      ? listing.expires_at.getTime()
      : nowMs;
  const nextExpiresAt = new Date(baseMs + cleanDays * 86400000);

  const path = `listings/${listing.id}`;
  try {
    let resolvedExpiresAt = nextExpiresAt;
    let resolvedDays = cleanDays;
    let resolvedTier: 'monthly' | 'annual' = resolved.tier;

    if (needsCreditDecrement) {
      const renewOfferCallable = httpsCallable<
        Record<string, unknown>,
        {
          ok: boolean;
          listingTier: 'monthly' | 'annual';
          durationDays: number;
          expiresAtIso: string | null;
        }
      >(functions, 'publishOrRenewOfferWithCredit');
      const result = await renewOfferCallable({
        mode: 'renew',
        listingId: listing.id,
      });
      if (result.data?.durationDays) {
        resolvedDays = result.data.durationDays;
      }
      if (result.data?.listingTier === 'monthly' || result.data?.listingTier === 'annual') {
        resolvedTier = result.data.listingTier;
      }
      if (result.data?.expiresAtIso) {
        const parsed = new Date(result.data.expiresAtIso);
        if (!Number.isNaN(parsed.getTime())) {
          resolvedExpiresAt = parsed;
        }
      }
    } else {
      await updateDoc(doc(db, 'listings', listing.id), {
        listing_tier: resolved.tier,
        duration_days: cleanDays,
        expires_at: Timestamp.fromDate(nextExpiresAt),
        status: 'active',
        updated_at: serverTimestamp(),
      });
    }

    await logUserActivity(owner.uid, 'listing_renewed', `Renewed "${clampStr(listing.title, 120)}"`, {
      listing_id: listing.id,
      duration_days: resolvedDays,
      tier: resolvedTier,
    });

    return {
      expiresAt: resolvedExpiresAt,
      durationDays: resolvedDays,
      tier: resolvedTier,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function resolveAuthenticatedAdminUid(fallbackUid: string): Promise<string> {
  await ensureFreshVerifiedToken();
  const user = auth.currentUser;
  if (user) {
    return user.uid;
  }
  return fallbackUid;
}

export async function ensureDefaultSubscriptionSettings(adminUid: string): Promise<void> {
  const ref = doc(db, 'platform_settings', 'subscriptions');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(ref, {
      ...DEFAULT_SUBSCRIPTION_SETTINGS,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_settings/subscriptions');
  }
}

export async function saveSubscriptionSettings(
  adminUid: string,
  settings: SubscriptionSettings
): Promise<void> {
  const path = 'platform_settings/subscriptions';
  const allowedMethods = settings.allowed_payment_methods.filter((m) =>
    ['vodafone_cash', 'instapay', 'bank_transfer'].includes(m)
  );
  const resolvedMethods: PaymentMethod[] =
    allowedMethods.length > 0 ? allowedMethods.slice(0, 3) : ['vodafone_cash'];

  const collectionMode = settings.collection_mode === 'link' ? 'link' : 'account';
  const paymentUrl = clampStr(settings.collection_payment_url || '', 1500);
  let collectionAccount = clampStr(settings.collection_account || '', 120);
  let collectionRecipient = clampStr(settings.collection_recipient || '', 120);

  if (collectionMode === 'link') {
    if (!/^https?:\/\/.+/i.test(paymentUrl)) {
      throw new Error('أدخل رابط بوابة دفع أو تحويل صالح يبدأ بـ https://');
    }
    if (collectionAccount.length < 2) collectionAccount = 'checkout_link';
    if (collectionRecipient.length < 2) collectionRecipient = 'Platform Checkout';
  } else if (collectionAccount.length < 2 || collectionRecipient.length < 2) {
    throw new Error('أدخل بيانات حساب التحويل واسم المستلم.');
  }

  const resolvedDurationUnit: PaidListingDurationUnit =
    settings.paid_listing_duration_unit === 'monthly' ||
    settings.paid_listing_duration_unit === 'annual'
      ? settings.paid_listing_duration_unit
      : 'both';
  const resolvedFreeLimit = Math.max(
    0,
    Math.min(1000, Math.round(Number(settings.free_listings_limit ?? 0)))
  );

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'subscriptions'), {
      subscriptions_enabled: Boolean(settings.subscriptions_enabled),
      auto_unlock_enabled: false,
      free_listings_enabled: Boolean(settings.free_listings_enabled),
      free_listings_limit: resolvedFreeLimit,
      paid_listing_duration_unit: resolvedDurationUnit,
      currency: clampStr(settings.currency || 'EGP', 12).toUpperCase(),
      monthly_price: Math.max(0, Math.min(1000000, Number(settings.monthly_price) || 0)),
      monthly_duration_days: Math.max(
        1,
        Math.min(3650, Math.round(Number(settings.monthly_duration_days) || 30))
      ),
      annual_price: Math.max(0, Math.min(1000000, Number(settings.annual_price) || 0)),
      annual_duration_days: Math.max(
        1,
        Math.min(3650, Math.round(Number(settings.annual_duration_days) || 365))
      ),
      allowed_payment_methods: resolvedMethods,
      collection_mode: collectionMode,
      collection_payment_url: paymentUrl,
      collection_account: collectionAccount,
      collection_recipient: collectionRecipient,
      collection_instructions: clampStr(settings.collection_instructions || '', 600),
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'subscription_settings_updated',
        `Updated subscription settings (${settings.subscriptions_enabled ? 'Enabled' : 'Disabled'})`,
        {
          subscriptions_enabled: Boolean(settings.subscriptions_enabled),
          auto_unlock_enabled: false,
          free_listings_enabled: Boolean(settings.free_listings_enabled),
          free_listings_limit: resolvedFreeLimit,
          paid_listing_duration_unit: resolvedDurationUnit,
          collection_mode: collectionMode,
          monthly_price: Number(settings.monthly_price) || 0,
          annual_price: Number(settings.annual_price) || 0,
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after subscription settings update:', logErr);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSubscriptionSettingPatch(
  adminUid: string,
  baseSettings: SubscriptionSettings,
  patch: Partial<SubscriptionSettings>
): Promise<SubscriptionSettings> {
  const path = 'platform_settings/subscriptions';
  let current: SubscriptionSettings = { ...DEFAULT_SUBSCRIPTION_SETTINGS, ...baseSettings };

  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'subscriptions'));
    if (snap.exists()) {
      const d = snap.data();
      current = {
        subscriptions_enabled: Boolean(d.subscriptions_enabled),
        auto_unlock_enabled: false,
        free_listings_enabled:
          d.free_listings_enabled !== undefined ? Boolean(d.free_listings_enabled) : false,
        free_listings_limit:
          d.free_listings_limit !== undefined ? Number(d.free_listings_limit) : 1,
        paid_listing_duration_unit:
          d.paid_listing_duration_unit === 'monthly' || d.paid_listing_duration_unit === 'annual'
            ? d.paid_listing_duration_unit
            : 'both',
        currency: String(d.currency || 'EGP'),
        monthly_price: Number(d.monthly_price ?? 50),
        monthly_duration_days: Number(d.monthly_duration_days ?? 30),
        annual_price: Number(d.annual_price ?? 2400),
        annual_duration_days: Number(d.annual_duration_days ?? 365),
        allowed_payment_methods: Array.isArray(d.allowed_payment_methods)
          ? (d.allowed_payment_methods as PaymentMethod[])
          : ['vodafone_cash'],
        collection_mode: d.collection_mode === 'link' ? 'link' : 'account',
        collection_payment_url: d.collection_payment_url
          ? String(d.collection_payment_url)
          : '',
        collection_account: String(d.collection_account || DEFAULT_SUBSCRIPTION_SETTINGS.collection_account),
        collection_recipient: String(d.collection_recipient || DEFAULT_SUBSCRIPTION_SETTINGS.collection_recipient),
        collection_instructions: String(d.collection_instructions || ''),
      };
    }
  } catch {
    // Fall back to baseSettings if offline
  }

  const merged: SubscriptionSettings = {
    ...current,
    ...patch,
    auto_unlock_enabled: false,
  };

  if ('free_listings_limit' in patch) {
    const n = Number(patch.free_listings_limit);
    if (Number.isNaN(n) || n < 0 || n > 1000) {
      throw new Error('يرجى إدخال عدد صحيح للإعلانات المجانية (من 0 إلى 1000).');
    }
  }
  if ('monthly_price' in patch) {
    const n = Number(patch.monthly_price);
    if (Number.isNaN(n) || n < 0 || n > 1000000) {
      throw new Error('يرجى إدخال سعر صحيح للإعلان الواحد (0 أو أكثر).');
    }
  }
  if ('annual_price' in patch) {
    const n = Number(patch.annual_price);
    if (Number.isNaN(n) || n < 0 || n > 1000000) {
      throw new Error('يرجى إدخال قيمة صحيحة للباقة السنوية (0 أو أكثر).');
    }
  }
  if ('monthly_duration_days' in patch) {
    const n = Number(patch.monthly_duration_days);
    if (Number.isNaN(n) || n < 1 || n > 3650) {
      throw new Error('يرجى إدخال مدة صلاحية صحيحة (يوم واحد على الأقل).');
    }
  }
  if ('annual_duration_days' in patch) {
    const n = Number(patch.annual_duration_days);
    if (Number.isNaN(n) || n < 1 || n > 3650) {
      throw new Error('يرجى إدخال مدة صحيحة للباقة السنوية (يوم واحد على الأقل).');
    }
  }
  if ('currency' in patch) {
    const cur = clampStr(String(patch.currency || ''), 12).toUpperCase();
    if (cur.length < 2) {
      throw new Error('يرجى إدخال رمز عملة صحيح (حرفان على الأقل مثل EGP أو USD).');
    }
  }

  const collectionMode = merged.collection_mode === 'link' ? 'link' : 'account';
  const paymentUrl = clampStr(merged.collection_payment_url || '', 1500);
  let collectionAccount = clampStr(merged.collection_account || '', 120);
  let collectionRecipient = clampStr(merged.collection_recipient || '', 120);

  if (
    'collection_mode' in patch ||
    'collection_payment_url' in patch ||
    'collection_account' in patch ||
    'collection_recipient' in patch
  ) {
    if (collectionMode === 'link') {
      if (!/^https?:\/\/.+/i.test(paymentUrl)) {
        throw new Error('أدخل رابط بوابة دفع أو تحويل صالح يبدأ بـ https://');
      }
    } else if (collectionAccount.length < 2 || collectionRecipient.length < 2) {
      throw new Error('أدخل بيانات حساب التحويل واسم المستلم.');
    }
  }

  if (collectionAccount.length < 2) {
    collectionAccount =
      collectionMode === 'link' ? 'checkout_link' : DEFAULT_SUBSCRIPTION_SETTINGS.collection_account;
  }
  if (collectionRecipient.length < 2) {
    collectionRecipient =
      collectionMode === 'link'
        ? 'Platform Checkout'
        : DEFAULT_SUBSCRIPTION_SETTINGS.collection_recipient;
  }

  const allowedMethods = merged.allowed_payment_methods.filter((m) =>
    ['vodafone_cash', 'instapay', 'bank_transfer'].includes(m)
  );
  const resolvedMethods: PaymentMethod[] =
    allowedMethods.length > 0 ? allowedMethods.slice(0, 3) : ['vodafone_cash'];

  const resolvedDurationUnit: PaidListingDurationUnit =
    merged.paid_listing_duration_unit === 'monthly' || merged.paid_listing_duration_unit === 'annual'
      ? merged.paid_listing_duration_unit
      : 'both';
  const resolvedFreeLimit = Math.max(
    0,
    Math.min(1000, Math.round(Number(merged.free_listings_limit ?? 0)))
  );
  const resolvedCurrency = clampStr(merged.currency || 'EGP', 12).toUpperCase();
  const normalizedCurrency = resolvedCurrency.length >= 2 ? resolvedCurrency : 'EGP';

  const saved: SubscriptionSettings = {
    subscriptions_enabled: Boolean(merged.subscriptions_enabled),
    auto_unlock_enabled: false,
    free_listings_enabled: Boolean(merged.free_listings_enabled),
    free_listings_limit: resolvedFreeLimit,
    paid_listing_duration_unit: resolvedDurationUnit,
    currency: normalizedCurrency,
    monthly_price: Math.max(0, Math.min(1000000, Number(merged.monthly_price) || 0)),
    monthly_duration_days: Math.max(
      1,
      Math.min(3650, Math.round(Number(merged.monthly_duration_days) || 30))
    ),
    annual_price: Math.max(0, Math.min(1000000, Number(merged.annual_price) || 0)),
    annual_duration_days: Math.max(
      1,
      Math.min(3650, Math.round(Number(merged.annual_duration_days) || 365))
    ),
    allowed_payment_methods: resolvedMethods,
    collection_mode: collectionMode,
    collection_payment_url: paymentUrl,
    collection_account: collectionAccount,
    collection_recipient: collectionRecipient,
    collection_instructions: clampStr(merged.collection_instructions || '', 600),
  };

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'subscriptions'), {
      ...saved,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'subscription_setting_updated',
        `Updated setting(s): ${Object.keys(patch).join(', ')}`,
        {
          changed_keys: Object.keys(patch).join(','),
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after setting patch:', logErr);
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const SEMVER_REGEX = /^v?\d+\.\d+(\.\d+)?$/;

export async function ensureDefaultAppReleaseConfig(adminUid: string): Promise<void> {
  const ref = doc(db, 'platform_settings', 'app_release');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(ref, {
      ...DEFAULT_APP_RELEASE_CONFIG,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_settings/app_release');
  }
}

export async function saveAppReleaseConfig(
  adminUid: string,
  config: AppReleaseConfig
): Promise<void> {
  const path = 'platform_settings/app_release';
  const latestVersion = clampStr(config.latest_version, 30).replace(/^v/i, '');
  const minSupportedVersion = clampStr(config.min_supported_version, 30).replace(/^v/i, '');
  const androidUpdateUrl = clampStr(config.android_update_url || '', 1500);

  if (!SEMVER_REGEX.test(latestVersion)) {
    throw new Error('أدخل رقم إصدار صحيح مثل 1.2.0');
  }
  if (!SEMVER_REGEX.test(minSupportedVersion)) {
    throw new Error('أدخل أقل إصدار مدعوم صحيح مثل 1.0.0');
  }
  if (androidUpdateUrl && !/^https?:\/\/.+/i.test(androidUpdateUrl)) {
    throw new Error('أدخل رابط تحديث أندرويد صحيح يبدأ بـ https:// أو اتركه فارغاً');
  }

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'app_release'), {
      latest_version: latestVersion,
      min_supported_version: minSupportedVersion,
      force_update: Boolean(config.force_update),
      release_notes_ar: clampStr(config.release_notes_ar || '', 1000),
      release_notes_en: clampStr(config.release_notes_en || '', 1000),
      critical_reason_ar: clampStr(config.critical_reason_ar || '', 500),
      critical_reason_en: clampStr(config.critical_reason_en || '', 500),
      android_update_url: androidUpdateUrl,
      web_reload_recommended: Boolean(config.web_reload_recommended),
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'app_release_published',
        `Published app release v${latestVersion} (force: ${Boolean(config.force_update)})`,
        {
          latest_version: latestVersion,
          min_supported_version: minSupportedVersion,
          force_update: Boolean(config.force_update),
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after app release save:', logErr);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAppReleaseConfigPatch(
  adminUid: string,
  baseConfig: AppReleaseConfig,
  patch: Partial<AppReleaseConfig>
): Promise<AppReleaseConfig> {
  const path = 'platform_settings/app_release';
  let current: AppReleaseConfig = { ...DEFAULT_APP_RELEASE_CONFIG, ...baseConfig };

  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'app_release'));
    if (snap.exists()) {
      const d = snap.data();
      current = {
        latest_version: String(d.latest_version || DEFAULT_APP_RELEASE_CONFIG.latest_version),
        min_supported_version: String(
          d.min_supported_version || DEFAULT_APP_RELEASE_CONFIG.min_supported_version
        ),
        force_update: Boolean(d.force_update),
        release_notes_ar: String(d.release_notes_ar || ''),
        release_notes_en: String(d.release_notes_en || ''),
        critical_reason_ar: d.critical_reason_ar ? String(d.critical_reason_ar) : '',
        critical_reason_en: d.critical_reason_en ? String(d.critical_reason_en) : '',
        android_update_url: String(d.android_update_url || ''),
        web_reload_recommended:
          d.web_reload_recommended !== undefined ? Boolean(d.web_reload_recommended) : true,
      };
    }
  } catch {
    // Fall back to baseConfig if offline
  }

  const merged: AppReleaseConfig = {
    ...current,
    ...patch,
  };

  const latestVersion = clampStr(merged.latest_version || '', 30).replace(/^v/i, '');
  const minSupportedVersion = clampStr(merged.min_supported_version || '', 30).replace(/^v/i, '');
  const androidUpdateUrl = clampStr(merged.android_update_url || '', 1500);

  if ('latest_version' in patch && !SEMVER_REGEX.test(latestVersion)) {
    throw new Error('أدخل رقم إصدار صحيح مثل 1.2.0');
  }
  if ('min_supported_version' in patch && !SEMVER_REGEX.test(minSupportedVersion)) {
    throw new Error('أدخل أقل إصدار مدعوم صحيح مثل 1.0.0');
  }
  if ('android_update_url' in patch && androidUpdateUrl && !/^https?:\/\/.+/i.test(androidUpdateUrl)) {
    throw new Error('أدخل رابط تحديث أندرويد صحيح يبدأ بـ https:// أو اتركه فارغاً');
  }

  const safeLatest = SEMVER_REGEX.test(latestVersion)
    ? latestVersion
    : DEFAULT_APP_RELEASE_CONFIG.latest_version;
  const safeMin = SEMVER_REGEX.test(minSupportedVersion)
    ? minSupportedVersion
    : DEFAULT_APP_RELEASE_CONFIG.min_supported_version;

  const saved: AppReleaseConfig = {
    latest_version: safeLatest,
    min_supported_version: safeMin,
    force_update: Boolean(merged.force_update),
    release_notes_ar: clampStr(merged.release_notes_ar || '', 1000),
    release_notes_en: clampStr(merged.release_notes_en || '', 1000),
    critical_reason_ar: clampStr(merged.critical_reason_ar || '', 500),
    critical_reason_en: clampStr(merged.critical_reason_en || '', 500),
    android_update_url: androidUpdateUrl,
    web_reload_recommended: Boolean(merged.web_reload_recommended),
  };

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'app_release'), {
      ...saved,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'app_release_setting_updated',
        `Updated release setting(s): ${Object.keys(patch).join(', ')}`,
        {
          changed_keys: Object.keys(patch).join(','),
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after release setting patch:', logErr);
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export type ContactLinkFieldKey = keyof Omit<ContactLinksConfig, 'updated_by' | 'updated_at'>;

export function normalizeContactFieldValue(key: ContactLinkFieldKey, raw: string): string {
  const trimmed = clampStr(raw || '', key === 'support_email' ? 200 : 500);
  if (!trimmed) return '';

  if (key === 'support_email') {
    const lower = trimmed.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lower)) {
      throw new Error('يرجى إدخال بريد إلكتروني صحيح للدعم الفني أو تركه فارغاً.');
    }
    return lower;
  }

  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    throw new Error('الرابط غير صالح. يجب استخدام رابط صفحة يبدأ بـ https://');
  }

  if (key === 'whatsapp_url') {
    if (/^\+?[0-9\s\-()]{6,22}$/.test(trimmed)) {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length >= 6) {
        return `https://wa.me/${digits}`;
      }
    }
  }

  if (key === 'telegram_url' && /^@[a-zA-Z0-9_]{3,64}$/.test(trimmed)) {
    return `https://t.me/${trimmed.slice(1)}`;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('invalid protocol');
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      throw new Error('invalid host');
    }
    return clampStr(parsed.toString(), 500);
  } catch {
    throw new Error('يرجى إدخال رابط صفحة صحيح يبدأ بـ https:// أو ترك الحقل فارغاً.');
  }
}

export async function saveContactLinksPatch(
  adminUid: string,
  baseConfig: ContactLinksConfig,
  patch: Partial<Omit<ContactLinksConfig, 'updated_by' | 'updated_at'>>
): Promise<ContactLinksConfig> {
  const path = 'platform_settings/contact_links';
  let current: ContactLinksConfig = { ...DEFAULT_CONTACT_LINKS_CONFIG, ...baseConfig };

  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'contact_links'));
    if (snap.exists()) {
      const d = snap.data();
      current = {
        facebook_url: String(d.facebook_url || ''),
        instagram_url: String(d.instagram_url || ''),
        x_url: String(d.x_url || ''),
        youtube_url: String(d.youtube_url || ''),
        tiktok_url: String(d.tiktok_url || ''),
        linkedin_url: String(d.linkedin_url || ''),
        telegram_url: String(d.telegram_url || ''),
        whatsapp_url: String(d.whatsapp_url || ''),
        support_email: String(d.support_email || ''),
      };
    }
  } catch {
    // Fall back to baseConfig if offline
  }

  const merged: ContactLinksConfig = {
    ...current,
    ...patch,
  };

  const keys: ContactLinkFieldKey[] = [
    'facebook_url',
    'instagram_url',
    'x_url',
    'youtube_url',
    'tiktok_url',
    'linkedin_url',
    'telegram_url',
    'whatsapp_url',
    'support_email',
  ];

  const saved: ContactLinksConfig = { ...DEFAULT_CONTACT_LINKS_CONFIG };
  for (const k of keys) {
    const val = merged[k] || '';
    if (k in patch) {
      saved[k] = normalizeContactFieldValue(k, val);
    } else {
      try {
        saved[k] = normalizeContactFieldValue(k, val);
      } catch {
        saved[k] = '';
      }
    }
  }

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'contact_links'), {
      ...saved,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'contact_links_updated',
        `Updated Contact Us social link(s): ${Object.keys(patch).join(', ')}`,
        {
          changed_keys: Object.keys(patch).join(','),
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after contact links update:', logErr);
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureDefaultFeatureFlagsConfig(adminUid: string): Promise<void> {
  const ref = doc(db, 'platform_settings', 'feature_flags');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(ref, {
      flags: DEFAULT_FEATURE_FLAGS_CONFIG.flags,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Skipping default feature_flags bootstrap:', error);
  }
}

function serializeFeatureFlagsForFirestore(
  config: PlatformFeatureFlagsConfig
): Record<FeatureFlagKey, FeatureFlagRule> {
  const normalized = normalizeFeatureFlagsConfig(config);
  const cleanFlags = {} as Record<FeatureFlagKey, FeatureFlagRule>;
  for (const key of ALL_FEATURE_FLAG_KEYS) {
    const rule = normalized.flags[key];
    const entry: FeatureFlagRule = {
      enabled: Boolean(rule.enabled),
      rollout_percentage: getSafeRemoteNumber(rule.rollout_percentage, 100, 0, 100),
    };
    if (rule.disabled_message_ar?.trim()) {
      entry.disabled_message_ar = clampStr(rule.disabled_message_ar, 400);
    }
    if (rule.disabled_message_en?.trim()) {
      entry.disabled_message_en = clampStr(rule.disabled_message_en, 400);
    }
    cleanFlags[key] = entry;
  }
  return cleanFlags;
}

export async function saveFeatureFlagPatch(
  adminUid: string,
  baseConfig: PlatformFeatureFlagsConfig,
  flagKey: FeatureFlagKey,
  patch: Partial<FeatureFlagRule>
): Promise<PlatformFeatureFlagsConfig> {
  const path = 'platform_settings/feature_flags';
  let current = normalizeFeatureFlagsConfig(baseConfig);

  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'feature_flags'));
    if (snap.exists()) {
      current = normalizeFeatureFlagsConfig(snap.data());
    }
  } catch {
    // Fall back to baseConfig if offline
  }

  const nextRule = normalizeFeatureFlagRule({
    ...current.flags[flagKey],
    ...patch,
  });

  const nextConfig: PlatformFeatureFlagsConfig = {
    flags: {
      ...current.flags,
      [flagKey]: nextRule,
    },
  };
  const cleanFlags = serializeFeatureFlagsForFirestore(nextConfig);

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'feature_flags'), {
      flags: cleanFlags,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'feature_flag_updated',
        `Updated feature flag "${flagKey}" (enabled: ${nextRule.enabled}, rollout: ${nextRule.rollout_percentage}%)`,
        {
          flag_key: flagKey,
          enabled: nextRule.enabled,
          rollout_percentage: nextRule.rollout_percentage,
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after feature flag update:', logErr);
    }
    return {
      flags: cleanFlags,
      updated_by: resolvedUid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAllFeatureFlags(
  adminUid: string,
  config: PlatformFeatureFlagsConfig
): Promise<PlatformFeatureFlagsConfig> {
  const path = 'platform_settings/feature_flags';
  const cleanFlags = serializeFeatureFlagsForFirestore(config);
  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'feature_flags'), {
      flags: cleanFlags,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'feature_flags_restored',
        'Saved full feature flags configuration',
        { flag_count: ALL_FEATURE_FLAG_KEYS.length }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after saving feature flags:', logErr);
    }
    return {
      flags: cleanFlags,
      updated_by: resolvedUid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureDefaultRemoteVariablesConfig(adminUid: string): Promise<void> {
  const ref = doc(db, 'platform_settings', 'remote_variables');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(ref, {
      ...DEFAULT_REMOTE_VARIABLES_CONFIG,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Skipping default remote_variables bootstrap:', error);
  }
}

function validateOptionalAdminUrl(raw: string | undefined, labelAr: string, labelEn: string): string {
  const trimmed = clampStr(raw || '', 1000);
  if (!trimmed) return '';
  const safe = getSafeRemoteHttpUrl(trimmed, 1000);
  if (!safe) {
    throw new Error(
      `${labelAr}: يرجى إدخال رابط صحيح يبدأ بـ https:// أو تركه فارغاً. / ${labelEn}: Enter a valid https:// URL or leave empty.`
    );
  }
  return safe;
}

export async function saveRemoteVariablesPatch(
  adminUid: string,
  baseConfig: RemoteVariablesConfig,
  patch: Partial<RemoteVariablesConfig>
): Promise<RemoteVariablesConfig> {
  const path = 'platform_settings/remote_variables';
  let current = normalizeRemoteVariablesConfig(baseConfig);

  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'remote_variables'));
    if (snap.exists()) {
      current = normalizeRemoteVariablesConfig(snap.data());
    }
  } catch {
    // Fall back to baseConfig if offline
  }

  if ('announcement_link_url' in patch) {
    patch = {
      ...patch,
      announcement_link_url: validateOptionalAdminUrl(
        patch.announcement_link_url,
        'رابط التنبيه',
        'Announcement link'
      ),
    };
  }
  if ('help_center_url' in patch) {
    patch = {
      ...patch,
      help_center_url: validateOptionalAdminUrl(
        patch.help_center_url,
        'رابط مركز المساعدة',
        'Help center URL'
      ),
    };
  }
  if ('community_url' in patch) {
    patch = {
      ...patch,
      community_url: validateOptionalAdminUrl(
        patch.community_url,
        'رابط المجتمع',
        'Community URL'
      ),
    };
  }

  const merged = normalizeRemoteVariablesConfig({
    ...current,
    ...patch,
  });

  const payload = {
    announcement_enabled: Boolean(merged.announcement_enabled),
    announcement_tone: merged.announcement_tone,
    announcement_text_ar: clampStr(merged.announcement_text_ar, 500),
    announcement_text_en: clampStr(merged.announcement_text_en, 500),
    announcement_link_url: merged.announcement_link_url,
    announcement_link_label_ar: clampStr(merged.announcement_link_label_ar, 80),
    announcement_link_label_en: clampStr(merged.announcement_link_label_en, 80),
    max_active_listings_per_user: getSafeRemoteNumber(
      merged.max_active_listings_per_user,
      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.fallback,
      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.min,
      REMOTE_LIMIT_BOUNDS.max_active_listings_per_user.max
    ),
    max_listing_price: getSafeRemoteNumber(
      merged.max_listing_price,
      REMOTE_LIMIT_BOUNDS.max_listing_price.fallback,
      REMOTE_LIMIT_BOUNDS.max_listing_price.min,
      REMOTE_LIMIT_BOUNDS.max_listing_price.max
    ),
    max_comments_per_listing: getSafeRemoteNumber(
      merged.max_comments_per_listing,
      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.min,
      REMOTE_LIMIT_BOUNDS.max_comments_per_listing.max
    ),
    max_group_members: getSafeRemoteNumber(
      merged.max_group_members,
      REMOTE_LIMIT_BOUNDS.max_group_members.fallback,
      REMOTE_LIMIT_BOUNDS.max_group_members.min,
      REMOTE_LIMIT_BOUNDS.max_group_members.max
    ),
    max_attachment_mb: getSafeRemoteNumber(
      merged.max_attachment_mb,
      REMOTE_LIMIT_BOUNDS.max_attachment_mb.fallback,
      REMOTE_LIMIT_BOUNDS.max_attachment_mb.min,
      REMOTE_LIMIT_BOUNDS.max_attachment_mb.max
    ),
    help_center_url: merged.help_center_url,
    community_url: merged.community_url,
    marketplace_notice_ar: clampStr(merged.marketplace_notice_ar, 400),
    marketplace_notice_en: clampStr(merged.marketplace_notice_en, 400),
  };

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'remote_variables'), {
      ...payload,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'remote_variables_updated',
        `Updated remote variable(s): ${Object.keys(patch).join(', ')}`,
        {
          changed_keys: Object.keys(patch).join(','),
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after remote variables update:', logErr);
    }
    return {
      ...payload,
      updated_by: resolvedUid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface SaveSoftDeleteDefaultsResult {
  options: SoftDeleteOptionsConfig;
  syncedToCloud: boolean;
}

export async function fetchSoftDeleteDefaults(): Promise<SoftDeleteOptionsConfig> {
  const cached = readCachedSoftDeleteOptions();
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'soft_delete_defaults'));
    if (!snap.exists()) return cached;
    const raw = snap.data();
    const normalized = normalizeSoftDeleteOptions(raw);
    writeCachedSoftDeleteOptions(normalized, { emitEvent: false });
    return {
      ...normalized,
      updated_by: typeof raw.updated_by === 'string' ? raw.updated_by : undefined,
      updated_at: raw.updated_at ? toDate(raw.updated_at) : undefined,
    };
  } catch {
    return cached;
  }
}

export async function saveSoftDeleteDefaults(
  adminUid: string,
  nextOpts: Partial<SoftDeleteOptionsConfig>
): Promise<SaveSoftDeleteDefaultsResult> {
  const clean = writeCachedSoftDeleteOptions(nextOpts, { emitEvent: true });

  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
    await setDoc(doc(db, 'platform_settings', 'soft_delete_defaults'), {
      softDeleteOwnedSubscriptions: clean.softDeleteOwnedSubscriptions,
      softDeleteOwnedListings: clean.softDeleteOwnedListings,
      softDeleteOwnedGroups: clean.softDeleteOwnedGroups,
      softDeleteOwnedRooms: clean.softDeleteOwnedRooms,
      hideSharedChatsForUser: clean.hideSharedChatsForUser,
      hideSharedEnrollmentsForUser: clean.hideSharedEnrollmentsForUser,
      updated_by: resolvedUid,
      updated_at: serverTimestamp(),
    });
    try {
      await logUserActivity(
        resolvedUid,
        'soft_delete_defaults_updated',
        'Updated default soft-delete account scope settings',
        {
          subs: clean.softDeleteOwnedSubscriptions,
          listings: clean.softDeleteOwnedListings,
          groups: clean.softDeleteOwnedGroups,
          rooms: clean.softDeleteOwnedRooms,
          hide_chats: clean.hideSharedChatsForUser,
          hide_enrollments: clean.hideSharedEnrollmentsForUser,
        }
      );
    } catch (logErr) {
      console.warn('Activity log skipped after soft-delete defaults update:', logErr);
    }
    return {
      options: {
        ...clean,
        updated_by: resolvedUid,
      },
      syncedToCloud: true,
    };
  } catch (error) {
    console.warn('Soft-delete defaults saved locally; cloud sync deferred:', error);
    return {
      options: clean,
      syncedToCloud: false,
    };
  }
}

export function subscribeSoftDeleteDefaults(
  onChange: (opts: SoftDeleteOptionsConfig) => void
): () => void {
  onChange(readCachedSoftDeleteOptions());

  const handleLocalEvent = (event: Event) => {
    const detail = (event as CustomEvent<SoftDeleteOptionsConfig>).detail;
    onChange(detail ? normalizeSoftDeleteOptions(detail) : readCachedSoftDeleteOptions());
  };

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key === SOFT_DELETE_DEFAULTS_STORAGE_KEY) {
      onChange(readCachedSoftDeleteOptions());
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(SOFT_DELETE_DEFAULTS_EVENT, handleLocalEvent);
    window.addEventListener('storage', handleStorageEvent);
  }

  let unsubSnapshot: () => void = () => {};
  try {
    unsubSnapshot = onSnapshot(
      doc(db, 'platform_settings', 'soft_delete_defaults'),
      (snap) => {
        if (!snap.exists()) {
          onChange(readCachedSoftDeleteOptions() ?? DEFAULT_SOFT_DELETE_OPTIONS);
          return;
        }
        const raw = snap.data();
        const normalized = writeCachedSoftDeleteOptions(raw, { emitEvent: false });
        onChange({
          ...normalized,
          updated_by: typeof raw.updated_by === 'string' ? raw.updated_by : undefined,
          updated_at: raw.updated_at ? toDate(raw.updated_at) : undefined,
        });
      },
      (err) => {
        console.warn('Soft-delete defaults listener using cached defaults:', err);
      }
    );
  } catch {
    // Non-fatal fallback to local cache
  }

  return () => {
    unsubSnapshot();
    if (typeof window !== 'undefined') {
      window.removeEventListener(SOFT_DELETE_DEFAULTS_EVENT, handleLocalEvent);
      window.removeEventListener('storage', handleStorageEvent);
    }
  };
}

export async function verifyAndActivateSmartSubscription(params: {
  user: UserProfile;
  plan_type: 'per_listing' | 'monthly' | 'annual';
  payment_method: PaymentMethod;
  payer_identifier: string;
  transaction_reference: string;
  paid_amount: number;
  settings: SubscriptionSettings;
}): Promise<{ id: string; autoActivated: boolean; endDate: Date }> {
  await ensureFreshVerifiedToken();
  if (!params.settings.subscriptions_enabled) {
    throw new Error('Subscriptions are currently disabled by administration; service access is open.');
  }
  if (!params.settings.allowed_payment_methods.includes(params.payment_method)) {
    throw new Error('Selected payment channel is not currently enabled by administration.');
  }

  const payerIdentifier = clampStr(params.payer_identifier, 120);
  const txReference = clampStr(params.transaction_reference, 100);
  if (payerIdentifier.length < 3) {
    throw new Error('Enter the paying phone number, wallet, or account identifier (min 3 chars).');
  }
  if (txReference.length < 6) {
    throw new Error('Enter a valid transfer / operation reference number (min 6 chars).');
  }

  const expectedPrice =
    params.plan_type === 'annual' ? params.settings.annual_price : params.settings.monthly_price;
  const durationDays =
    params.plan_type === 'annual'
      ? params.settings.annual_duration_days
      : params.settings.monthly_duration_days;

  if (Math.abs(Number(params.paid_amount) - expectedPrice) > 0.01) {
    throw new Error(
      `Amount mismatch: expected ${expectedPrice} ${params.settings.currency} for this plan.`
    );
  }

  const claimId = buildPaymentClaimId(params.payment_method, txReference);
  if (!claimId || claimId.length < 8) {
    throw new Error('Invalid transaction reference format.');
  }

  const existingClaimSnap = await getDoc(doc(db, 'verified_payments', claimId));
  if (existingClaimSnap.exists()) {
    throw new Error(
      'This transfer reference has already been verified and linked to a subscription.'
    );
  }

  const subId = generateDocId('sub');
  const userRole = params.user.role === 'academy' ? 'academy' : 'instructor';
  const smartCode = getSmartPaymentCode(params.user.uid);
  const now = new Date();
  const endDate = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

  const batch = writeBatch(db);

  batch.set(doc(db, 'verified_payments', claimId), {
    tx_key: claimId,
    user_id: params.user.uid,
    user_name: clampStr(params.user.full_name, 120),
    payer_identifier: payerIdentifier,
    transaction_reference: txReference,
    smart_payment_code: smartCode,
    payment_method: params.payment_method,
    amount: expectedPrice,
    currency: clampStr(params.settings.currency || 'EGP', 12),
    plan_type: params.plan_type,
    duration_days: durationDays,
    created_at: serverTimestamp(),
  });

  const subscriptionPayload: Record<string, unknown> = {
    user_id: params.user.uid,
    user_name: clampStr(params.user.full_name, 120),
    user_role: userRole,
    plan_type: params.plan_type,
    status: 'pending_approval',
    price_amount: expectedPrice,
    currency: clampStr(params.settings.currency || 'EGP', 12),
    duration_days: durationDays,
    payment_method: params.payment_method,
    payer_identifier: payerIdentifier,
    transaction_reference: txReference,
    smart_payment_code: smartCode,
    claim_id: claimId,
    verification_mode: 'manual_admin',
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  batch.set(doc(db, 'subscriptions', subId), subscriptionPayload);

  const preserveExistingActive =
    params.user.subscription_status === 'active' &&
    (params.user.subscription_plan === 'annual' ||
      params.user.listing_credits === undefined ||
      params.user.listing_credits >= 1);
  batch.set(
    doc(db, 'users', params.user.uid),
    {
      ...(!preserveExistingActive ? { subscription_status: 'pending_approval' } : {}),
      active_subscription_id: subId,
      updated_at: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await batch.commit();
    await logUserActivity(
      params.user.uid,
      'subscription_submitted',
      `Submitted ${params.plan_type} payment reference (${txReference})`,
      {
        subscription_id: subId,
        plan_type: params.plan_type,
        amount: expectedPrice,
        duration_days: durationDays,
        auto_activated: false,
      }
    );
    return { id: subId, autoActivated: false, endDate };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subId}`);
  }
}

export async function adminApproveSubscription(
  subscription: SubscriptionRecord,
  adminUid: string,
  settings?: SubscriptionSettings,
  reason?: string
): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
  const reasonCheck = validateAdminActionReason(reason || '');
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'السبب مطلوب لتوثيق الاعتماد.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
    );
  }
  if (subscription.is_deleted) {
    throw new Error(
      'لا يمكن اعتماد اشتراك محذوف ناعماً قبل استرجاعه من أداة التدقيق. / Cannot approve a soft-deleted subscription before recovering it.'
    );
  }

  let existingUserData: Record<string, unknown> | null = null;
  try {
    const userSnap = await getDoc(doc(db, 'users', subscription.user_id));
    if (userSnap.exists()) {
      existingUserData = userSnap.data();
    }
  } catch {
    existingUserData = null;
  }

  const ownerCheckProfile = existingUserData
    ? {
        role: (existingUserData.role || 'student') as UserRole,
        account_status: (existingUserData.account_status || 'active') as AccountStatus,
        suspended_until: existingUserData.suspended_until
          ? toDate(existingUserData.suspended_until)
          : undefined,
        moderation_reason: existingUserData.moderation_reason
          ? String(existingUserData.moderation_reason)
          : undefined,
        is_deleted: Boolean(existingUserData.is_deleted),
        delete_reason: existingUserData.delete_reason
          ? String(existingUserData.delete_reason)
          : undefined,
      }
    : null;

  const approvalGuard = validateSubscriptionApprovalGuard(subscription, ownerCheckProfile);
  if (!approvalGuard.allowed) {
    throw new Error(
      `${approvalGuard.errorAr || 'لا يمكن اعتماد هذا الاشتراك.'} / ${approvalGuard.errorEn || 'Subscription approval blocked.'}`
    );
  }

  const now = new Date();
  const durationDays =
    subscription.duration_days ||
    (subscription.plan_type === 'annual'
      ? settings?.annual_duration_days || 365
      : settings?.monthly_duration_days || 30);
  const endDate = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

  const keepAnnualPlan =
    existingUserData?.subscription_status === 'active' &&
    existingUserData?.subscription_plan === 'annual';

  try {
    // User activation & listing_credits grant are executed atomically server-side by the
    // `onSubscriptionStatusApproved` Cloud Function trigger upon updating the subscription doc.
    await updateDoc(doc(db, 'subscriptions', subscription.id), {
      status: 'active',
      duration_days: durationDays,
      start_date: Timestamp.fromDate(now),
      end_date: Timestamp.fromDate(endDate),
      updated_at: serverTimestamp(),
    });
    await tryLogUserActivity(
      resolvedUid,
      'subscription_approved',
      `Approved ${subscription.plan_type} subscription (${durationDays}d) for ${subscription.user_name}`,
      { subscription_id: subscription.id, target_user: subscription.user_id }
    );
    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'subscription_approved',
      targetUserId: subscription.user_id,
      targetCollection: 'subscriptions',
      targetDocId: subscription.id,
      reason: reasonCheck.cleanReason,
      summary: `Approved ${subscription.plan_type} subscription (${durationDays}d) for ${subscription.user_name}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        status: subscription.status,
        plan_type: subscription.plan_type,
        user_subscription_status: String(existingUserData?.subscription_status || 'none'),
        user_listing_credits: Number(existingUserData?.listing_credits ?? 0),
      },
      afterSnapshot: {
        status: 'active',
        duration_days: durationDays,
        end_date: endDate.toISOString(),
        user_subscription_status: 'active',
        user_subscription_plan: keepAnnualPlan ? 'annual' : subscription.plan_type,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subscription.id}`);
  }
}

export async function adminRejectSubscription(
  subscription: SubscriptionRecord,
  adminUid?: string,
  reason?: string
): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(adminUid || auth.currentUser?.uid || '');
  const reasonCheck = validateAdminActionReason(reason || '');
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'السبب مطلوب لتوثيق الرفض.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
    );
  }
  if (subscription.is_deleted) {
    throw new Error(
      'لا يمكن تعديل اشتراك محذوف ناعماً قبل استرجاعه. / Cannot reject a soft-deleted subscription before recovering it.'
    );
  }

  let existingUserData: Record<string, unknown> | null = null;
  try {
    const userSnap = await getDoc(doc(db, 'users', subscription.user_id));
    if (userSnap.exists()) {
      existingUserData = userSnap.data();
    }
  } catch {
    existingUserData = null;
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'subscriptions', subscription.id), {
    status: 'rejected',
    updated_at: serverTimestamp(),
  });

  const isTargetActiveSub =
    !existingUserData?.active_subscription_id ||
    existingUserData.active_subscription_id === subscription.id;
  const hasRemainingCredits = Number(existingUserData?.listing_credits ?? 0) >= 1;
  const isAlreadyActiveAnnual =
    existingUserData?.subscription_status === 'active' &&
    existingUserData?.subscription_plan === 'annual' &&
    subscription.plan_type !== 'annual';

  const nextUserSubStatus =
    isTargetActiveSub && !hasRemainingCredits && !isAlreadyActiveAnnual
      ? 'rejected'
      : String(existingUserData?.subscription_status || 'none');

  if (isTargetActiveSub && !hasRemainingCredits && !isAlreadyActiveAnnual) {
    batch.set(
      doc(db, 'users', subscription.user_id),
      {
        subscription_status: 'rejected',
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  }

  try {
    await batch.commit();
    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'subscription_rejected',
      targetUserId: subscription.user_id,
      targetCollection: 'subscriptions',
      targetDocId: subscription.id,
      reason: reasonCheck.cleanReason,
      summary: `Rejected ${subscription.plan_type} subscription for ${subscription.user_name}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        status: subscription.status,
        plan_type: subscription.plan_type,
        user_subscription_status: String(existingUserData?.subscription_status || 'none'),
      },
      afterSnapshot: {
        status: 'rejected',
        user_subscription_status: nextUserSubStatus,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subscription.id}`);
  }
}

export async function adminExpireSubscription(
  subscription: SubscriptionRecord,
  adminUid: string,
  reason?: string
): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(adminUid);
  const reasonCheck = validateAdminActionReason(reason || '');
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'السبب مطلوب لتوثيق إنهاء الاشتراك.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
    );
  }
  if (subscription.is_deleted) {
    throw new Error(
      'هذا الاشتراك محذوف ناعماً بالفعل. / This subscription is already soft-deleted.'
    );
  }

  let existingUserData: Record<string, unknown> | null = null;
  try {
    const userSnap = await getDoc(doc(db, 'users', subscription.user_id));
    if (userSnap.exists()) {
      existingUserData = userSnap.data();
    }
  } catch {
    existingUserData = null;
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'subscriptions', subscription.id), {
    status: 'expired',
    updated_at: serverTimestamp(),
  });

  const isTargetActiveSub =
    !existingUserData?.active_subscription_id ||
    existingUserData.active_subscription_id === subscription.id;
  const hasRemainingCredits =
    subscription.plan_type !== 'annual' && Number(existingUserData?.listing_credits ?? 0) >= 1;

  const nextUserSubStatus =
    isTargetActiveSub && !hasRemainingCredits
      ? 'expired'
      : String(existingUserData?.subscription_status || 'none');

  if (isTargetActiveSub && !hasRemainingCredits) {
    batch.set(
      doc(db, 'users', subscription.user_id),
      {
        subscription_status: 'expired',
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  }

  try {
    await batch.commit();
    await tryLogUserActivity(
      resolvedUid,
      'subscription_expired',
      `Marked ${subscription.user_name}'s subscription as expired`,
      { subscription_id: subscription.id, target_user: subscription.user_id }
    );
    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'subscription_expired',
      targetUserId: subscription.user_id,
      targetCollection: 'subscriptions',
      targetDocId: subscription.id,
      reason: reasonCheck.cleanReason,
      summary: `Expired ${subscription.plan_type} subscription (${subscription.id}) for ${subscription.user_name}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        status: subscription.status,
        plan_type: subscription.plan_type,
        user_subscription_status: String(existingUserData?.subscription_status || 'none'),
      },
      afterSnapshot: {
        status: 'expired',
        user_subscription_status: nextUserSubStatus,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subscription.id}`);
  }
}

export async function adminVerifyUser(
  userId: string,
  verified: boolean,
  reason?: string,
  adminUid?: string
): Promise<void> {
  const path = `users/${userId}`;
  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid || auth.currentUser?.uid || '');
    const reasonCheck = validateAdminActionReason(reason || '');
    if (!reasonCheck.valid) {
      throw new Error(
        `${reasonCheck.errorAr || 'السبب مطلوب لتعديل التوثيق.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
      );
    }

    const userSnap = await getDoc(doc(db, 'users', userId));
    const beforeData = userSnap.exists() ? userSnap.data() : {};
    const prevVerified = Boolean(beforeData?.is_verified);

    await setDoc(
      doc(db, 'users', userId),
      {
        is_verified: verified,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'user_verification_updated',
      targetUserId: userId,
      targetCollection: 'users',
      targetDocId: userId,
      reason: reasonCheck.cleanReason,
      summary: `${verified ? 'Verified' : 'Unverified'} user ${String(beforeData?.full_name || userId)}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        is_verified: prevVerified,
        account_status: String(beforeData?.account_status || 'active'),
      },
      afterSnapshot: {
        is_verified: verified,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function assertAuthenticatedUserOwner(targetUid: string): FirebaseUser {
  const currentUser = auth.currentUser;
  if (!currentUser || !targetUid || currentUser.uid !== targetUid) {
    throw Object.assign(
      new Error('يرجى تسجيل الدخول أولاً لإتمام هذه العملية. / Please sign in first to continue.'),
      { code: 'auth/requires-recent-login' }
    );
  }
  return currentUser;
}

async function ensureFreshVerifiedToken(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(
      new Error('Authentication required. / يجب تسجيل الدخول أولاً.'),
      { code: 'auth/requires-recent-login' }
    );
  }
  if (!user.emailVerified) {
    try {
      await user.reload();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (
        code === 'auth/user-not-found' ||
        code === 'auth/user-disabled' ||
        code === 'auth/user-token-expired' ||
        code === 'auth/invalid-user-token'
      ) {
        throw err;
      }
    }
  }
  const activeUser = auth.currentUser;
  if (!activeUser || !activeUser.emailVerified) {
    throw Object.assign(
      new Error(
        'يرجى تأكيد بريدك الإلكتروني أولاً قبل استخدام خدمات التطبيق. / Please verify your email address before using app services.'
      ),
      { code: 'auth/email-not-verified' }
    );
  }
  try {
    const tokenRes = await activeUser.getIdTokenResult();
    if (!tokenRes.claims.email_verified) {
      await activeUser.getIdToken(true);
      const refreshedTokenRes = await activeUser.getIdTokenResult();
      if (!refreshedTokenRes.claims.email_verified) {
        throw Object.assign(
          new Error(
            'يرجى تأكيد بريدك الإلكتروني أولاً قبل استخدام خدمات التطبيق. / Please verify your email address before using app services.'
          ),
          { code: 'auth/email-not-verified' }
        );
      }
    }
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (
      code === 'auth/email-not-verified' ||
      code === 'auth/user-not-found' ||
      code === 'auth/user-disabled' ||
      code === 'auth/user-token-expired' ||
      code === 'auth/invalid-user-token'
    ) {
      throw err;
    }
    if (!activeUser.emailVerified) {
      throw Object.assign(
        new Error(
          'يرجى تأكيد بريدك الإلكتروني أولاً قبل استخدام خدمات التطبيق. / Please verify your email address before using app services.'
        ),
        { code: 'auth/email-not-verified' }
      );
    }
  }
}

export async function startOrOpenChat(params: {
  listing: Listing;
  currentUser: UserProfile;
}): Promise<string> {
  if (params.listing.creator_id === params.currentUser.uid) {
    throw new Error('لا يمكنك فتح محادثة خاصة مع نفسك على إعلانك. / Cannot start a private chat with yourself.');
  }

  await ensureFreshVerifiedToken();

  const isOffer = params.listing.listing_type === 'offer';
  const student_id = isOffer ? params.currentUser.uid : params.listing.creator_id;
  const student_name = ensureMinName(
    isOffer ? params.currentUser.full_name : params.listing.creator_name,
    'Student'
  );
  const provider_id = isOffer ? params.listing.creator_id : params.currentUser.uid;
  const provider_name = ensureMinName(
    isOffer ? params.listing.creator_name : params.currentUser.full_name,
    'Provider'
  );
  const listingTitle = shortListingTitle(params.listing.title, 'Course');

  // For offers: unique per student_id. For requests: unique per (student_id, provider_id) so multiple instructors don't collide!
  const legacyChatId = `chat_${params.listing.id}_${student_id}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);

  if (!isOffer) {
    try {
      const legacySnap = await getDoc(doc(db, 'chats', legacyChatId));
      if (legacySnap.exists() && legacySnap.data()?.provider_id === provider_id) {
        const legacyData = legacySnap.data();
        if (legacyData.student_id === params.currentUser.uid && legacyData.student_hidden) {
          await updateDoc(doc(db, 'chats', legacyChatId), {
            student_hidden: false,
            student_last_read_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });
        } else if (legacyData.provider_id === params.currentUser.uid && legacyData.provider_hidden) {
          await updateDoc(doc(db, 'chats', legacyChatId), {
            provider_hidden: false,
            provider_last_read_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });
        }
        await ensurePaymentAccessFromRelation({
          providerId: provider_id,
          studentId: student_id,
          sourceType: 'chat',
          sourceId: legacyChatId,
        });
        return legacyChatId;
      }
    } catch {
      // Ignore permission denied if legacy doc belongs to another provider
    }
  }

  const rawChatId = isOffer
    ? legacyChatId
    : `chat_${params.listing.id}_${student_id}_${provider_id}`;
  const chatId = rawChatId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const path = `chats/${chatId}`;

  // Check existence; if getDoc hits permission-denied on un-updated rules when doc doesn't exist yet, fall through to setDoc
  try {
    const existingSnap = await getDoc(doc(db, 'chats', chatId));
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (existingData.student_id === params.currentUser.uid && existingData.student_hidden) {
        await updateDoc(doc(db, 'chats', chatId), {
          student_hidden: false,
          student_last_read_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } else if (existingData.provider_id === params.currentUser.uid && existingData.provider_hidden) {
        await updateDoc(doc(db, 'chats', chatId), {
          provider_hidden: false,
          provider_last_read_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      await ensurePaymentAccessFromRelation({
        providerId: provider_id,
        studentId: student_id,
        sourceType: 'chat',
        sourceId: chatId,
      });
      return chatId;
    }
  } catch (getErr) {
    const msg = getErr instanceof Error ? getErr.message.toLowerCase() : '';
    if (!msg.includes('permission') && !msg.includes('insufficient')) {
      handleFirestoreError(getErr, OperationType.GET, path);
    }
  }

  try {
    const callerReadField =
      student_id === params.currentUser.uid
        ? 'student_last_read_at'
        : provider_id === params.currentUser.uid
        ? 'provider_last_read_at'
        : null;
    await setDoc(doc(db, 'chats', chatId), {
      listing_id: params.listing.id,
      listing_title: clampStr(listingTitle, 160),
      student_id,
      student_name: clampStr(student_name, 120),
      provider_id,
      provider_name: clampStr(provider_name, 120),
      agreement_status: 'negotiating',
      agreed_price: Math.max(0, Math.min(MAX_LISTING_PRICE_SANITY, Number(params.listing.price) || 0)),
      agreed_currency: normalizeCurrencyCode(params.listing.currency) || 'EGP',
      agreed_sessions_count: 4,
      last_message: 'Negotiation opened',
      last_message_sender_id: params.currentUser.uid,
      last_message_at: serverTimestamp(),
      ...(callerReadField ? { [callerReadField]: serverTimestamp() } : {}),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    void logUserActivity(
      params.currentUser.uid,
      'chat_started',
      `Opened chat for "${listingTitle}"`,
      {
        chat_id: chatId,
        listing_id: params.listing.id,
      }
    );

    const recipientId = student_id === params.currentUser.uid ? provider_id : student_id;
    await createNotification({
      recipient_id: recipientId,
      sender_id: params.currentUser.uid,
      sender_name: ensureMinName(params.currentUser.full_name, 'Sila User'),
      type: 'new_chat',
      title: `محادثة جديدة حول: ${listingTitle}`,
      body: `${ensureMinName(params.currentUser.full_name, 'مستخدم')} بدأ دردشة خاصة معك بخصوص "${listingTitle}"`,
      target_section: 'workspace',
      related_id: chatId,
    });

    await ensurePaymentAccessFromRelation({
      providerId: provider_id,
      studentId: student_id,
      sourceType: 'chat',
      sourceId: chatId,
    });

    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function sendChatMessage(params: {
  chatId: string;
  sender: UserProfile;
  content: string;
  message_type: 'text' | 'receipt' | 'proposal';
  attachment_url?: string;
  attachment_name?: string;
  attachment_type?: string;
  offer_price?: number;
  offer_currency?: string;
  offer_sessions_count?: number;
  recipientId?: string;
  listingTitle?: string;
  senderRoleInChat?: 'student' | 'provider';
}): Promise<void> {
  await ensureFreshVerifiedToken();

  const msgId = generateDocId('msg');
  const msgPath = `chats/${params.chatId}/messages/${msgId}`;
  const batch = writeBatch(db);
  const senderName = ensureMinName(params.sender.full_name, 'Sila edu User');
  const fallbackLabel = params.attachment_name
    ? `📎 ${clampStr(params.attachment_name, 140)}`
    : params.attachment_url
    ? '📎 مرفق / Attachment'
    : '';
  const safeContent = assertMaxLength(
    params.content || fallbackLabel,
    5000,
    'نص الرسالة',
    'Message text'
  );

  const payload: Record<string, unknown> = {
    sender_id: params.sender.uid,
    sender_name: senderName,
    content: safeContent,
    message_type: params.message_type,
    is_read: false,
    created_at: serverTimestamp(),
  };
  if (params.attachment_url) {
    payload.attachment_url = sanitizeAttachmentUrl(params.attachment_url, 750000);
  }
  if (params.attachment_name) {
    payload.attachment_name = clampStr(params.attachment_name, 160);
  }
  if (params.attachment_type) {
    payload.attachment_type = clampStr(params.attachment_type, 120);
  }
  if (params.offer_price !== undefined && Number.isFinite(params.offer_price)) {
    payload.offer_price = Math.max(0, Math.min(MAX_LISTING_PRICE_SANITY, params.offer_price));
  }
  if (params.offer_currency) {
    payload.offer_currency = normalizeCurrencyCode(params.offer_currency) || 'EGP';
  }
  if (params.offer_sessions_count !== undefined && Number.isFinite(params.offer_sessions_count)) {
    payload.offer_sessions_count = Math.max(1, Math.min(200, Math.round(params.offer_sessions_count)));
  }

  const chatUpdate: Record<string, unknown> = {
    last_message: snippetStr(safeContent || fallbackLabel || 'Attachment', 500),
    last_message_sender_id: params.sender.uid,
    last_message_at: serverTimestamp(),
    student_hidden: false,
    provider_hidden: false,
    updated_at: serverTimestamp(),
  };
  if (params.senderRoleInChat === 'student') {
    chatUpdate.student_last_read_at = serverTimestamp();
  } else if (params.senderRoleInChat === 'provider') {
    chatUpdate.provider_last_read_at = serverTimestamp();
  }

  batch.set(doc(db, 'chats', params.chatId, 'messages', msgId), payload);
  batch.update(doc(db, 'chats', params.chatId), chatUpdate);

  try {
    await batch.commit();
    if (params.recipientId && params.recipientId !== params.sender.uid) {
      await createNotification({
        recipient_id: params.recipientId,
        sender_id: params.sender.uid,
        sender_name: senderName,
        type: 'new_message',
        title: params.listingTitle ? `رسالة جديدة: ${params.listingTitle}` : 'رسالة خاصة جديدة',
        body: snippetStr(safeContent, 480),
        target_section: 'workspace',
        related_id: params.chatId,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, msgPath);
  }
}

export async function editChatMessage(params: {
  chatId: string;
  messageId: string;
  content: string;
  hasAttachment?: boolean;
  isLatestMessage?: boolean;
}): Promise<void> {
  await ensureFreshVerifiedToken();

  const msgPath = `chats/${params.chatId}/messages/${params.messageId}`;
  const trimmed = params.content.trim();
  if (!trimmed && !params.hasAttachment) {
    throw new Error('Message text cannot be empty.');
  }
  const safeContent = trimmed
    ? assertMaxLength(trimmed, 5000, 'نص الرسالة', 'Message text')
    : '';

  try {
    await updateDoc(doc(db, 'chats', params.chatId, 'messages', params.messageId), {
      content: safeContent,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }

  if (params.isLatestMessage) {
    try {
      await updateDoc(doc(db, 'chats', params.chatId), {
        last_message: snippetStr(safeContent || 'Attachment', 500),
        updated_at: serverTimestamp(),
      });
    } catch (snippetErr) {
      console.warn('Non-fatal chat snippet update failed after message edit:', snippetErr);
    }
  }
}

export async function deleteChatMessage(params: {
  chatId: string;
  messageId: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();

  const msgPath = `chats/${params.chatId}/messages/${params.messageId}`;
  try {
    await deleteDoc(doc(db, 'chats', params.chatId, 'messages', params.messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgPath);
  }

  try {
    const latestSnap = await getDocs(
      query(
        collection(db, 'chats', params.chatId, 'messages'),
        orderBy('created_at', 'desc'),
        limit(5)
      )
    );
    const remaining = latestSnap.docs.filter((d) => d.id !== params.messageId);
    const nextLatest = remaining[0]?.data();
    const nextSnippet = nextLatest
      ? snippetStr(
          String(nextLatest.content || nextLatest.attachment_name || 'Attachment'),
          500
        )
      : '';

    await updateDoc(doc(db, 'chats', params.chatId), {
      last_message: nextSnippet,
      updated_at: serverTimestamp(),
    });
  } catch (snippetErr) {
    console.warn('Non-fatal chat snippet update failed after message delete:', snippetErr);
  }
}

export async function deleteChatForParticipant(chatId: string, actorUid: string): Promise<void> {
  await ensureFreshVerifiedToken();

  const path = `chats/${chatId}`;
  try {
    const chatRef = doc(db, 'chats', chatId);
    const chatSnap = await getDoc(chatRef);
    if (!chatSnap.exists()) return;
    const data = chatSnap.data();
    const isStudent = data.student_id === actorUid;
    const isProvider = data.provider_id === actorUid;

    if (!isStudent && !isProvider) {
      throw new Error('Unauthorized chat deletion attempt.');
    }

    const otherHidden = isStudent ? Boolean(data.provider_hidden) : Boolean(data.student_hidden);
    if (!otherHidden) {
      await updateDoc(
        chatRef,
        isStudent
          ? {
              student_hidden: true,
              student_cleared_at: serverTimestamp(),
              student_last_read_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            }
          : {
              provider_hidden: true,
              provider_cleared_at: serverTimestamp(),
              provider_last_read_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            }
      );
      return;
    }

    // Both participants have now deleted the chat: purge all messages and the chat document
    const msgsSnap = await getDocs(collection(db, 'chats', chatId, 'messages'));
    const msgDocs = msgsSnap.docs;

    if (msgDocs.length <= 499) {
      const batch = writeBatch(db);
      msgDocs.forEach((d) => batch.delete(d.ref));
      batch.delete(chatRef);
      await batch.commit();
      return;
    }

    const ownDocs = msgDocs.filter((d) => d.data().sender_id === actorUid);
    const otherDocs = msgDocs.filter((d) => d.data().sender_id !== actorUid);
    const CHUNK = 400;
    for (let i = 0; i < ownDocs.length; i += CHUNK) {
      const batch = writeBatch(db);
      ownDocs.slice(i, i + CHUNK).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }

    if (otherDocs.length <= 499) {
      const finalBatch = writeBatch(db);
      otherDocs.forEach((d) => finalBatch.delete(d.ref));
      finalBatch.delete(chatRef);
      await finalBatch.commit();
    } else {
      await updateDoc(
        chatRef,
        isStudent
          ? {
              student_hidden: true,
              student_cleared_at: serverTimestamp(),
              student_last_read_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            }
          : {
              provider_hidden: true,
              provider_cleared_at: serverTimestamp(),
              provider_last_read_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            }
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function markChatAsRead(params: {
  chatId: string;
  isStudent: boolean;
  readerUid: string;
  unreadMessageIds?: string[];
}): Promise<void> {
  if (!params.chatId || !params.readerUid) return;
  const readField = params.isStudent ? 'student_last_read_at' : 'provider_last_read_at';
  try {
    await updateDoc(doc(db, 'chats', params.chatId), {
      [readField]: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Non-fatal chat read timestamp update failed:', error);
  }

  const msgIds = Array.from(new Set(params.unreadMessageIds ?? [])).filter(Boolean);
  if (msgIds.length === 0) return;
  const CHUNK = 400;
  for (let i = 0; i < msgIds.length; i += CHUNK) {
    const slice = msgIds.slice(i, i + CHUNK);
    try {
      const batch = writeBatch(db);
      slice.forEach((msgId) => {
        batch.update(doc(db, 'chats', params.chatId, 'messages', msgId), {
          is_read: true,
          read_at: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch {
      await Promise.allSettled(
        slice.map((msgId) =>
          updateDoc(doc(db, 'chats', params.chatId, 'messages', msgId), {
            is_read: true,
            read_at: serverTimestamp(),
          })
        )
      );
    }
  }
}

export async function deleteChatPermanently(chatId: string): Promise<void> {
  await ensureFreshVerifiedToken();

  const path = `chats/${chatId}`;
  try {
    const msgsSnap = await getDocs(collection(db, 'chats', chatId, 'messages'));
    const msgDocs = msgsSnap.docs;
    const CHUNK = 400;

    if (msgDocs.length === 0) {
      await deleteDoc(doc(db, 'chats', chatId));
      return;
    }

    for (let i = 0; i < msgDocs.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = msgDocs.slice(i, i + CHUNK);
      slice.forEach((d) => batch.delete(d.ref));
      if (i + CHUNK >= msgDocs.length) {
        batch.delete(doc(db, 'chats', chatId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendCustomPriceOffer(params: {
  chat: ChatThread;
  provider: UserProfile;
  agreed_price: number | string;
  agreed_currency: string;
  agreed_sessions_count: number | string;
  note?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();

  const check = validateCustomPriceOffer({
    actorUid: params.provider.uid,
    providerId: params.chat.provider_id,
    rawPrice: params.agreed_price,
    rawCurrency: params.agreed_currency,
    rawSessionsCount: params.agreed_sessions_count,
  });
  if (!check.valid) {
    throw new Error(`${check.errorAr || ''} / ${check.errorEn || 'Unauthorized custom offer.'}`);
  }

  const path = `chats/${params.chat.id}`;
  const msgId = generateDocId('msg');
  const cleanNote = clampStr(params.note || '', 1000);
  const summaryMsg = clampStr(
    `عرض سعر مخصص: ${check.price} ${check.currency} · ${check.sessionsCount} حصص`,
    500
  );
  const messageContent = cleanNote
    ? `${summaryMsg}\n${cleanNote}`
    : `Special rate offer: ${check.price} ${check.currency} · ${check.sessionsCount} session(s)`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', params.chat.id, 'messages', msgId), {
    sender_id: params.provider.uid,
    sender_name: ensureMinName(params.provider.full_name, 'Provider'),
    content: messageContent,
    message_type: 'proposal',
    offer_price: check.price,
    offer_currency: check.currency,
    offer_sessions_count: check.sessionsCount,
    is_read: false,
    created_at: serverTimestamp(),
  });
  batch.update(doc(db, 'chats', params.chat.id), {
    agreement_status: 'negotiating',
    agreed_price: check.price,
    agreed_currency: check.currency,
    agreed_sessions_count: check.sessionsCount,
    last_message: summaryMsg,
    last_message_sender_id: params.provider.uid,
    last_message_at: serverTimestamp(),
    provider_last_read_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  try {
    await batch.commit();
    if (params.chat.student_id && params.chat.student_id !== params.provider.uid) {
      await createNotification({
        recipient_id: params.chat.student_id,
        sender_id: params.provider.uid,
        sender_name: ensureMinName(params.provider.full_name, 'Provider'),
        type: 'new_message',
        title: params.chat.listing_title
          ? `عرض سعر مخصص جديد: ${params.chat.listing_title}`
          : 'عرض سعر مخصص جديد',
        body: summaryMsg,
        target_section: 'workspace',
        related_id: params.chat.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acceptChatOffer(params: {
  chat: ChatThread;
  student: UserProfile;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.chat.student_id !== params.student.uid) {
    throw new Error('فقط الطالب المسجل في المحادثة يمكنه قبول عرض السعر. / Only the student in this chat can accept the offer.');
  }

  const path = `chats/${params.chat.id}`;
  const currency = normalizeCurrencyCode(params.chat.agreed_currency) || 'EGP';
  const summaryMsg = clampStr(
    `تم قبول العرض: ${params.chat.agreed_price} ${currency} · ${params.chat.agreed_sessions_count} حصص`,
    500
  );

  try {
    await updateDoc(doc(db, 'chats', params.chat.id), {
      agreement_status: 'agreed',
      last_message: summaryMsg,
      last_message_sender_id: params.student.uid,
      last_message_at: serverTimestamp(),
      student_last_read_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    if (params.chat.provider_id && params.chat.provider_id !== params.student.uid) {
      await createNotification({
        recipient_id: params.chat.provider_id,
        sender_id: params.student.uid,
        sender_name: ensureMinName(params.student.full_name, 'Student'),
        type: 'new_message',
        title: params.chat.listing_title
          ? `قبل الطالب عرض السعر: ${params.chat.listing_title}`
          : 'قبل الطالب عرض السعر المخصص',
        body: summaryMsg,
        target_section: 'workspace',
        related_id: params.chat.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function lockChatAgreement(params: {
  chatId: string;
  agreed_price: number;
  agreed_currency?: string;
  agreed_sessions_count: number;
  sender?: UserProfile;
  senderRoleInChat?: 'student' | 'provider';
  recipientId?: string;
  listingTitle?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();

  const path = `chats/${params.chatId}`;
  const safePrice = Math.max(0, Math.min(MAX_LISTING_PRICE_SANITY, Number(params.agreed_price) || 0));
  const safeCurrency = normalizeCurrencyCode(params.agreed_currency) || 'EGP';
  const safeSessions = Math.max(
    1,
    Math.min(200, Math.round(Number(params.agreed_sessions_count) || 1))
  );
  const summaryMsg = clampStr(`Terms agreed: ${safePrice} ${safeCurrency} · ${safeSessions} sessions`, 500);

  try {
    const updatePayload: Record<string, unknown> = {
      agreement_status: 'agreed',
      agreed_price: safePrice,
      agreed_currency: safeCurrency,
      agreed_sessions_count: safeSessions,
      last_message: summaryMsg,
      last_message_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (params.sender?.uid) {
      updatePayload.last_message_sender_id = params.sender.uid;
    }
    if (params.senderRoleInChat === 'student') {
      updatePayload.student_last_read_at = serverTimestamp();
    } else if (params.senderRoleInChat === 'provider') {
      updatePayload.provider_last_read_at = serverTimestamp();
    }
    await updateDoc(doc(db, 'chats', params.chatId), updatePayload);
    if (params.sender && params.recipientId && params.recipientId !== params.sender.uid) {
      await createNotification({
        recipient_id: params.recipientId,
        sender_id: params.sender.uid,
        sender_name: ensureMinName(params.sender.full_name, 'Sila edu User'),
        type: 'new_message',
        title: params.listingTitle
          ? `تم تثبيت شروط الاتفاق: ${params.listingTitle}`
          : 'تم تثبيت شروط الاتفاق في المحادثة',
        body: summaryMsg,
        target_section: 'workspace',
        related_id: params.chatId,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createEnrollmentFromBooking(params: {
  listing_id: string;
  listing_title: string;
  student: UserProfile;
  provider_id: string;
  provider_name: string;
  scheduled_time: Date;
  duration_minutes: number;
  payment_receipt_url: string;
  package_total_sessions?: number;
  chatId?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  if (params.listing_id !== 'group_invite_trial') {
    const listingSnap = await getDoc(doc(db, 'listings', params.listing_id));
    if (!listingSnap.exists()) {
      throw new Error('الإعلان غير موجود. / Listing not found.');
    }
    const listingData = listingSnap.data();
    if (
      listingData.status !== 'active' ||
      Boolean(listingData.is_deleted) ||
      listingData.listing_type !== 'offer' ||
      String(listingData.creator_id || '') !== params.provider_id
    ) {
      throw new Error(
        'هذا الإعلان غير متاح للحجز حالياً. / This listing is not currently open for booking.'
      );
    }
    const curParticipants = Number(listingData.current_participants ?? 0) || 0;
    const maxCap = Number(listingData.max_capacity ?? 1) || 1;
    if (curParticipants >= maxCap) {
      throw new Error(
        'اكتمل العدد الأقصى للمشاركين في هذا الإعلان. / This listing has reached maximum capacity.'
      );
    }
  }
  const id = generateDocId('enr');
  const path = `classes_enrollments/${id}`;
  const cleanListingTitle = shortListingTitle(params.listing_title, 'Course');
  const packageTotal = normalizePackageTotal(params.package_total_sessions);
  const batch = writeBatch(db);

  batch.set(doc(db, 'classes_enrollments', id), {
    listing_id: params.listing_id,
    listing_title: clampStr(params.listing_title, 160),
    student_id: params.student.uid,
    student_name: clampStr(params.student.full_name, 120),
    provider_id: params.provider_id,
    provider_name: clampStr(params.provider_name, 120),
    scheduled_time: Timestamp.fromDate(params.scheduled_time),
    duration_minutes: Math.max(15, Math.min(480, params.duration_minutes)),
    payment_status: 'pending_approval',
    attendance_status: 'scheduled',
    payment_receipt_url: sanitizeAttachmentUrl(params.payment_receipt_url, 750000),
    has_meeting_link: false,
    package_total_sessions: packageTotal,
    sessions_consumed: 0,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  if (params.chatId) {
    batch.update(doc(db, 'chats', params.chatId), {
      agreement_status: 'enrolled',
      last_message: 'Enrollment submitted with payment receipt',
      last_message_sender_id: params.student.uid,
      last_message_at: serverTimestamp(),
      student_last_read_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await ensurePaymentAccessFromRelation({
      providerId: params.provider_id,
      studentId: params.student.uid,
      sourceType: 'enrollment',
      sourceId: id,
    });
    await logUserActivity(params.student.uid, 'receipt_uploaded', `Submitted enrollment for "${params.listing_title}"`, {
      enrollment_id: id,
    });
    await createNotification({
      recipient_id: params.provider_id,
      sender_id: params.student.uid,
      sender_name: ensureMinName(params.student.full_name, 'Student'),
      type: 'new_enrollment',
      title: `طلب اشتراك وحجز جديد: ${cleanListingTitle}`,
      body: `${ensureMinName(params.student.full_name, 'طالب')} قام برفع إيصال التحويل والتسجيل معك.`,
      target_section: 'classroom',
      related_id: id,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function approveEnrollmentPayment(enrollment: ClassEnrollment): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `classes_enrollments/${enrollment.id}`;
  try {
    await updateDoc(doc(db, 'classes_enrollments', enrollment.id), {
      payment_status: 'approved',
      updated_at: serverTimestamp(),
    });
    await logUserActivity(
      enrollment.provider_id,
      'enrollment_approved',
      `Approved payment receipt for ${enrollment.student_name}`,
      { enrollment_id: enrollment.id }
    );
    await createNotification({
      recipient_id: enrollment.student_id,
      sender_id: enrollment.provider_id,
      sender_name: ensureMinName(enrollment.provider_name, 'Provider'),
      type: 'payment_approved',
      title: `تم اعتماد دفعك في: ${enrollment.listing_title}`,
      body: `وافق ${enrollment.provider_name} على إيصال الدفع الخاص بك. يمكنك الآن الدخول للفصل المحمي.`,
      target_section: 'classroom',
      related_id: enrollment.id,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markEnrollmentCompleted(enrollment: ClassEnrollment): Promise<void> {
  const path = `classes_enrollments/${enrollment.id}`;
  try {
    await updateDoc(doc(db, 'classes_enrollments', enrollment.id), {
      attendance_status: 'completed',
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateClassEnrollmentSchedule(params: {
  enrollment: ClassEnrollment;
  provider: UserProfile;
  scheduled_time: Date;
  duration_minutes: number;
  alerts_enabled: boolean;
  reminder_minutes_before: number;
  notifyStudent?: boolean;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.provider.uid) {
    throw new Error('فقط مقدم الخدمة يمكنه تعديل موعد هذا الفصل. / Only the provider can edit this schedule.');
  }
  if (Number.isNaN(params.scheduled_time.getTime())) {
    throw new Error('يرجى تحديد تاريخ وتوقيت صحيح للفصل. / Please choose a valid date and time.');
  }

  const cleanDuration = Math.max(15, Math.min(480, Math.round(Number(params.duration_minutes) || 60)));
  const cleanLead = Math.max(0, Math.min(10080, Math.round(Number(params.reminder_minutes_before) ?? 30)));
  const alertsEnabled = Boolean(params.alerts_enabled);
  const path = `classes_enrollments/${params.enrollment.id}`;

  try {
    try {
      await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), {
        scheduled_time: Timestamp.fromDate(params.scheduled_time),
        duration_minutes: cleanDuration,
        alerts_enabled: alertsEnabled,
        reminder_minutes_before: cleanLead,
        updated_at: serverTimestamp(),
      });
    } catch (innerError) {
      if (!isPermissionDeniedError(innerError)) {
        throw innerError;
      }
      await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), {
        scheduled_time: Timestamp.fromDate(params.scheduled_time),
        duration_minutes: cleanDuration,
        updated_at: serverTimestamp(),
      });
    }

    if (params.notifyStudent !== false && alertsEnabled) {
      const providerName = ensureMinName(params.provider.full_name, params.enrollment.provider_name || 'Provider');
      const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
      const whenAr = formatDateTime(params.scheduled_time, 'ar');
      await createNotification({
        recipient_id: params.enrollment.student_id,
        sender_id: params.provider.uid,
        sender_name: providerName,
        type: 'class_reminder',
        title: `تحديث موعد الفصل: ${shortTitle}`,
        body: `حدّد ${providerName} الموعد الجديد في ${whenAr} (${cleanDuration} دقيقة · تنبيه ${formatReminderLeadTime(cleanLead, 'ar')}).`,
        target_section: 'classroom',
        related_id: params.enrollment.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStudentEnrollmentAlerts(params: {
  enrollment: ClassEnrollment;
  alerts_enabled: boolean;
  reminder_minutes_before: number;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const cleanLead = Math.max(0, Math.min(10080, Math.round(Number(params.reminder_minutes_before) ?? 30)));
  const path = `classes_enrollments/${params.enrollment.id}`;
  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), {
      alerts_enabled: Boolean(params.alerts_enabled),
      reminder_minutes_before: cleanLead,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendEnrollmentAlertNow(params: {
  enrollment: ClassEnrollment;
  sender: UserProfile;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isTeacherSide =
    params.sender.uid === params.enrollment.provider_id ||
    (Boolean(params.enrollment.assigned_teacher_uid) &&
      params.sender.uid === params.enrollment.assigned_teacher_uid);
  const recipientId = isTeacherSide
    ? params.enrollment.student_id
    : params.enrollment.provider_id;
  if (!recipientId || recipientId === params.sender.uid) return;
  const senderName = ensureMinName(params.sender.full_name, 'Sila edu User');
  const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
  const isAr = params.lang === 'ar';
  const whenStr = formatDateTime(params.enrollment.scheduled_time, isAr ? 'ar' : 'en');
  await createNotification({
    recipient_id: recipientId,
    sender_id: params.sender.uid,
    sender_name: senderName,
    type: 'class_reminder',
    title: isAr ? `تذكير بموعد الفصل: ${shortTitle}` : `Class Reminder: ${shortTitle}`,
    body: isAr
      ? `تذكير من ${senderName}: موعد الفصل في ${whenStr} (${params.enrollment.duration_minutes} دقيقة).`
      : `Reminder from ${senderName}: session scheduled for ${whenStr} (${params.enrollment.duration_minutes} mins).`,
    target_section: 'classroom',
    related_id: params.enrollment.id,
  });
}

export async function saveEncryptedMeetingLink(
  enrollment: ClassEnrollment,
  rawUrl: string,
  options?: {
    sender?: UserProfile | null;
    lang?: string;
    notifyStudent?: boolean;
    sessionId?: string;
  }
): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = options?.lang === 'ar';
  const validation = validateMeetingUrl(rawUrl);
  if (!validation.valid) {
    throw new Error(isAr ? validation.errorAr || 'رابط الجلسة غير صالح.' : validation.errorEn || 'Invalid meeting URL.');
  }
  const actorUid = options?.sender?.uid || auth.currentUser?.uid || '';
  if (!actorUid) {
    throw new Error('Authentication required to save session link.');
  }
  const vaultPath = `classes_enrollments/${enrollment.id}/vault/meeting`;
  try {
    const { encrypted_meeting_url, iv, vault_key } = await encryptMeetingUrl(
      validation.normalizedUrl,
      enrollment.id,
      enrollment.provider_id
    );
    const batch = writeBatch(db);
    batch.set(doc(db, 'classes_enrollments', enrollment.id, 'vault', 'meeting'), {
      encrypted_meeting_url,
      iv,
      vault_key,
      provider_id: enrollment.provider_id,
      updated_at: serverTimestamp(),
    });
    const enrollmentPatch: Record<string, unknown> = {
      has_meeting_link: true,
      link_status: 'link_uploaded' as SessionLinkStatus,
      link_uploaded_at: serverTimestamp(),
      link_uploaded_by_uid: actorUid,
      updated_at: serverTimestamp(),
    };
    if (Array.isArray(enrollment.scheduled_sessions) && enrollment.scheduled_sessions.length > 0) {
      const targetId =
        options?.sessionId ||
        enrollment.scheduled_sessions.find(
          (s) => s.status !== 'completed' && s.status !== 'cancelled'
        )?.id ||
        enrollment.scheduled_sessions[0].id;
      const nowDate = new Date();
      const updatedSessions = enrollment.scheduled_sessions.map((s) =>
        s.id === targetId
          ? {
              ...s,
              link_status: 'link_uploaded' as SessionLinkStatus,
              link_uploaded_at: nowDate,
              link_uploaded_by_uid: actorUid,
            }
          : s
      );
      enrollmentPatch.scheduled_sessions = serializeScheduledSessionsForFirestore(
        updatedSessions,
        enrollment.duration_minutes || 60
      );
    }
    batch.update(doc(db, 'classes_enrollments', enrollment.id), enrollmentPatch);
    await batch.commit();

    if (options?.notifyStudent !== false && enrollment.student_id && enrollment.student_id !== actorUid) {
      const senderName = ensureMinName(
        options?.sender?.full_name || enrollment.assigned_teacher_name || enrollment.provider_name,
        'Teacher'
      );
      const shortTitle = shortListingTitle(enrollment.listing_title, 'Class');
      const recipients = new Set<string>([enrollment.student_id]);
      (enrollment.linked_parent_ids || []).forEach((pid) => {
        if (pid) recipients.add(pid);
      });
      await Promise.allSettled(
        Array.from(recipients)
          .filter((uid) => Boolean(uid) && uid !== actorUid)
          .map((recipientId) =>
            createNotification({
              recipient_id: recipientId,
              sender_id: actorUid,
              sender_name: senderName,
              type: 'class_reminder',
              title: isAr ? `تم رفع رابط الحصة: ${shortTitle}` : `Session Link Ready: ${shortTitle}`,
              body: isAr
                ? `رفع ${senderName} رابط الحصة المباشرة ويمكنك الآن الضغط على «انضمام للجلسة».`
                : `${senderName} uploaded the live session link. You can now click "Join Session".`,
              target_section: 'classroom',
              related_id: enrollment.id,
            })
          )
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, vaultPath);
  }
}

export async function unlockAndDecryptMeetingLink(
  enrollment: ClassEnrollment
): Promise<string | null> {
  const vaultPath = `classes_enrollments/${enrollment.id}/vault/meeting`;
  try {
    const snap = await getDoc(doc(db, 'classes_enrollments', enrollment.id, 'vault', 'meeting'));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      encrypted_meeting_url: string;
      iv: string;
      provider_id: string;
      vault_key?: string;
    };
    return decryptMeetingUrl(
      data.encrypted_meeting_url,
      data.iv,
      enrollment.id,
      data.provider_id,
      data.vault_key
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, vaultPath);
  }
}

export async function submitVerifiedReview(params: {
  enrollment: ClassEnrollment;
  student: UserProfile;
  rating_teaching: number;
  rating_punctuality: number;
  rating_material: number;
  comment: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const id = generateDocId('rev');
  const path = `reviews/${id}`;
  const avgStars = (
    (Math.max(1, Math.min(5, Math.round(params.rating_teaching))) +
      Math.max(1, Math.min(5, Math.round(params.rating_punctuality))) +
      Math.max(1, Math.min(5, Math.round(params.rating_material)))) /
    3
  ).toFixed(1);
  const cleanComment = assertMaxLength(
    params.comment,
    3000,
    'تعليق التقييم',
    'Review comment'
  );
  try {
    await setDoc(doc(db, 'reviews', id), {
      provider_id: params.enrollment.provider_id,
      student_id: params.student.uid,
      student_name: clampStr(params.student.full_name, 120),
      enrollment_id: params.enrollment.id,
      listing_id: params.enrollment.listing_id,
      rating_teaching: Math.max(1, Math.min(5, Math.round(params.rating_teaching))),
      rating_punctuality: Math.max(1, Math.min(5, Math.round(params.rating_punctuality))),
      rating_material: Math.max(1, Math.min(5, Math.round(params.rating_material))),
      comment: cleanComment,
      created_at: serverTimestamp(),
    });
    await logUserActivity(
      params.student.uid,
      'review_submitted',
      `Submitted verified review for ${params.enrollment.provider_name}`,
      { review_id: id, provider_id: params.enrollment.provider_id }
    );
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateVerifiedReview(params: {
  reviewId: string;
  rating_teaching: number;
  rating_punctuality: number;
  rating_material: number;
  comment: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `reviews/${params.reviewId}`;
  const cleanComment = assertMaxLength(
    params.comment,
    3000,
    'تعليق التقييم',
    'Review comment'
  );
  if (Array.from(cleanComment).length < 3) {
    throw new Error('Review comment must be at least 3 characters.');
  }
  const cleanTeaching = Math.max(1, Math.min(5, Math.round(params.rating_teaching)));
  const cleanPunctuality = Math.max(1, Math.min(5, Math.round(params.rating_punctuality)));
  const cleanMaterial = Math.max(1, Math.min(5, Math.round(params.rating_material)));
  try {
    const revRef = doc(db, 'reviews', params.reviewId);
    await updateDoc(revRef, {
      rating_teaching: cleanTeaching,
      rating_punctuality: cleanPunctuality,
      rating_material: cleanMaterial,
      comment: cleanComment,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVerifiedReview(reviewId: string): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `reviews/${reviewId}`;
  try {
    await deleteDoc(doc(db, 'reviews', reviewId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addChildProfile(params: {
  parentId: string;
  full_name: string;
  age: number;
  grade_level: string;
  learning_goals: string;
}): Promise<void> {
  assertAuthenticatedUserOwner(params.parentId);
  await ensureFreshVerifiedToken();
  const id = generateDocId('chd');
  const path = `users/${params.parentId}/children/${id}`;
  try {
    await setDoc(doc(db, 'users', params.parentId, 'children', id), {
      parent_id: params.parentId,
      full_name: clampStr(params.full_name, 100),
      age: Math.max(3, Math.min(25, Number(params.age) || 10)),
      grade_level: clampStr(params.grade_level, 80),
      learning_goals: clampStr(params.learning_goals, 500),
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChildProfile(params: {
  parentId: string;
  childId: string;
  full_name: string;
  age: number;
  grade_level: string;
  learning_goals?: string;
}): Promise<void> {
  assertAuthenticatedUserOwner(params.parentId);
  await ensureFreshVerifiedToken();
  const path = `users/${params.parentId}/children/${params.childId}`;
  const cleanName = clampStr(params.full_name, 100);
  if (cleanName.length < 2) {
    throw new Error('Child name must be at least 2 characters.');
  }
  try {
    await setDoc(
      doc(db, 'users', params.parentId, 'children', params.childId),
      {
        full_name: cleanName,
        age: Math.max(3, Math.min(25, Number(params.age) || 10)),
        grade_level: clampStr(params.grade_level, 80),
        learning_goals: clampStr(params.learning_goals ?? '', 500),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChildProfile(parentId: string, childId: string): Promise<void> {
  assertAuthenticatedUserOwner(parentId);
  await ensureFreshVerifiedToken();
  const path = `users/${parentId}/children/${childId}`;
  try {
    await deleteDoc(doc(db, 'users', parentId, 'children', childId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserChildren(parentId: string): Promise<ChildProfile[]> {
  assertAuthenticatedUserOwner(parentId);
  await ensureFreshVerifiedToken();
  const path = `users/${parentId}/children`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', parentId, 'children'), where('parent_id', '==', parentId))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        parent_id: String(data.parent_id),
        full_name: String(data.full_name),
        age: Number(data.age),
        grade_level: String(data.grade_level),
        learning_goals: data.learning_goals ? String(data.learning_goals) : '',
        created_at: toDate(data.created_at),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserActivityLogs(
  userId: string,
  maxLogs = 200
): Promise<ActivityLog[]> {
  const path = 'user_activity_logs';
  const safeLimit = Math.max(1, Math.min(500, Math.round(maxLogs) || 200));
  try {
    const snap = await getDocs(
      query(
        collection(db, 'user_activity_logs'),
        where('user_id', '==', userId),
        limit(safeLimit)
      )
    );
    const logs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        user_id: String(data.user_id),
        action_type: String(data.action_type),
        summary: String(data.summary),
        metadata: (data.metadata ?? {}) as Record<string, string | number | boolean>,
        created_at: toDate(data.created_at),
      };
    });
    logs.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    return logs.slice(0, safeLimit);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMoreAdminActivityLogs(
  beforeDate: Date,
  maxLogs = 200
): Promise<{ logs: ActivityLog[]; hasMore: boolean }> {
  const path = 'user_activity_logs';
  const safeLimit = Math.max(1, Math.min(500, Math.round(maxLogs) || 200));
  try {
    const snap = await getDocs(
      query(
        collection(db, 'user_activity_logs'),
        orderBy('created_at', 'desc'),
        startAfter(Timestamp.fromDate(beforeDate)),
        limit(safeLimit)
      )
    );
    const logs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        user_id: String(data.user_id),
        action_type: String(data.action_type),
        summary: String(data.summary),
        metadata: (data.metadata ?? {}) as Record<string, string | number | boolean>,
        created_at: toDate(data.created_at),
      };
    });
    return {
      logs,
      hasMore: snap.docs.length >= safeLimit,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function syncUserListingsPublicSnapshot(
  uid: string,
  listingSyncUpdates: Record<string, unknown>,
  explicitCurrentRole?: UserRole
): Promise<void> {
  if (Object.keys(listingSyncUpdates).length === 0) return;
  try {
    let resolvedRole: UserRole | undefined = explicitCurrentRole;
    if (!resolvedRole) {
      const userSnap = await getDoc(doc(db, 'users', uid));
      if (userSnap.exists()) {
        resolvedRole = (userSnap.data()?.role || 'student') as UserRole;
      }
    }
    const canUpdateOfferListings =
      resolvedRole === 'instructor' || resolvedRole === 'academy';

    const myListingsSnap = await getDocs(
      query(collection(db, 'listings'), where('creator_id', '==', uid), limit(400))
    );
    if (myListingsSnap.empty) return;
    const eligibleDocs = myListingsSnap.docs.filter((d) => {
      const data = d.data();
      if (data.status === 'moderated' || data.is_deleted) return false;
      if (data.listing_type === 'offer' && !canUpdateOfferListings) return false;
      return true;
    });
    for (let i = 0; i < eligibleDocs.length; i += 400) {
      const chunk = eligibleDocs.slice(i, i + 400);
      const syncBatch = writeBatch(db);
      chunk.forEach((d) => {
        syncBatch.update(d.ref, {
          ...listingSyncUpdates,
          updated_at: serverTimestamp(),
        });
      });
      try {
        await syncBatch.commit();
      } catch {
        await Promise.allSettled(
          chunk.map((d) =>
            updateDoc(d.ref, {
              ...listingSyncUpdates,
              updated_at: serverTimestamp(),
            })
          )
        );
      }
    }
  } catch (syncErr) {
    console.warn('Listing profile snapshot sync skipped:', syncErr);
  }
}

const ALLOWED_USER_SCHEMA_KEYS = new Set<string>([
  'uid',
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
  'payment_info',
  'working_days',
  'working_hours',
  'is_verified',
  'email_verified',
  'disclaimer_accepted',
  'terms_accepted',
  'privacy_accepted',
  'profile_setup_status',
  'subscription_status',
  'subscription_plan',
  'listing_credits',
  'free_listings_used',
  'free_listings_override',
  'active_subscription_id',
  'academy_branches',
  'academy_staff',
  'account_status',
  'suspended_until',
  'moderation_reason',
  'moderated_at',
  'moderated_by',
  'is_deleted',
  'deleted_at',
  'deleted_by',
  'delete_reason',
  'pre_delete_account_status',
  'last_login_at',
  'created_at',
  'updated_at',
]);

function buildSafeUserRepairUpdates(params: {
  uid: string;
  existingData: Record<string, unknown>;
  displayName?: string | null;
  email?: string | null;
  username?: string | null;
  agreedLegal?: boolean;
  isOwner?: boolean;
  includeOptionalDisplayName?: boolean;
}): { mode: 'branch1' | 'branch3'; patch: Record<string, unknown> } {
  const { existingData } = params;
  const legacyRepair = buildLegacyUserRepairPatch({
    uid: params.uid,
    existingData,
    displayName: params.displayName,
    email: params.email,
    username: params.username,
    agreedLegal: params.agreedLegal,
    isOwner: params.isOwner,
    nowToken: serverTimestamp(),
  });

  if (!params.includeOptionalDisplayName && existingData.displayName === undefined) {
    delete legacyRepair.displayName;
  }

  const schemaCleanups: Record<string, unknown> = {};
  if ('username' in existingData) {
    const rawUsername = existingData.username;
    if (typeof rawUsername !== 'string' || !isValidUsernameValue(rawUsername)) {
      schemaCleanups.username = deleteField();
      if ('usernameNormalized' in existingData) {
        schemaCleanups.usernameNormalized = deleteField();
      }
      delete legacyRepair.usernameNormalized;
    } else if (
      'usernameNormalized' in existingData &&
      existingData.usernameNormalized !== rawUsername
    ) {
      schemaCleanups.usernameNormalized = rawUsername;
    }
  } else if ('usernameNormalized' in existingData) {
    schemaCleanups.usernameNormalized = deleteField();
  }

  if (
    'gender' in existingData &&
    existingData.gender !== 'male' &&
    existingData.gender !== 'female' &&
    existingData.gender !== 'prefer_not_to_say'
  ) {
    schemaCleanups.gender = deleteField();
  }

  const protectedServerFields = new Set([
    'uid',
    'role',
    'subscription_plan',
    'subscription_status',
    'listing_credits',
    'free_listings_used',
    'free_listings_override',
    'active_subscription_id',
  ]);
  for (const [k, v] of Object.entries(existingData)) {
    if (v === null && ALLOWED_USER_SCHEMA_KEYS.has(k) && !protectedServerFields.has(k)) {
      schemaCleanups[k] = deleteField();
    }
  }

  const unknownKeyDeletes: Record<string, unknown> = {};
  for (const key of Object.keys(existingData)) {
    if (!ALLOWED_USER_SCHEMA_KEYS.has(key)) {
      unknownKeyDeletes[key] = deleteField();
    }
  }

  if (!hasAllRequiredUserDocKeys(existingData) || Object.keys(unknownKeyDeletes).length > 0) {
    return {
      mode: 'branch1',
      patch: {
        ...legacyRepair,
        ...schemaCleanups,
        ...unknownKeyDeletes,
      },
    };
  }

  const branch3Safe = filterBranch3AllowedUserPatch({
    ...legacyRepair,
    ...schemaCleanups,
  });
  return {
    mode: 'branch3',
    patch: branch3Safe,
  };
}

export async function updateUserProfileFields(
  uid: string,
  updates: {
    role?: Exclude<UserRole, 'super_admin'>;
    full_name?: string;
    avatar_url?: string;
    bio?: string;
    gender?: UserGender;
    country?: string;
    city?: string;
    timezone?: string;
    experiences?: string;
    certificates?: string;
    certificates_attachments?: ProfileAttachment[];
    academy_licenses?: string;
    academy_licenses_attachments?: ProfileAttachment[];
    intro_video?: ProfileAttachment | null;
    payment_info?: string;
    working_days?: string[];
    working_hours?: string;
    academy_branches?: string[];
    academy_staff?: string[];
    profile_setup_status?: ProfileSetupStatus;
    disclaimer_accepted?: boolean;
    terms_accepted?: boolean;
    privacy_accepted?: boolean;
  }
): Promise<void> {
  const activeUser = assertAuthenticatedUserOwner(uid);
  await ensureFreshVerifiedToken();
  const path = `users/${uid}`;

  const clean: Record<string, unknown> = { updated_at: serverTimestamp() };
  const listingSyncUpdates: Record<string, unknown> = {};
  if (updates.full_name !== undefined) {
    const v = ensureMinName(updates.full_name, 'Sila edu User');
    clean.full_name = v;
    clean.displayName = v;
    listingSyncUpdates.creator_name = v;
  }
  if (updates.avatar_url !== undefined) {
    const v = sanitizeAttachmentUrl(updates.avatar_url, 250000);
    clean.avatar_url = v;
    listingSyncUpdates.creator_avatar_url = v;
  }
  if (updates.country !== undefined) {
    clean.country = clampStr(updates.country, 80);
  }
  if (updates.city !== undefined) {
    clean.city = clampStr(updates.city, 80);
  }
  if (updates.timezone !== undefined) {
    const v = clampStr(updates.timezone, 80) || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo';
    clean.timezone = Array.from(v).length >= 2 ? v : 'Africa/Cairo';
  }
  if (updates.bio !== undefined) {
    const v = assertMaxLength(updates.bio, 3000, 'النبذة الشخصية', 'Bio');
    clean.bio = v;
    listingSyncUpdates.creator_bio = v;
  }
  if (updates.gender !== undefined) {
    clean.gender = updates.gender;
    listingSyncUpdates.creator_gender = updates.gender;
  }
  if (updates.experiences !== undefined) {
    const v = assertMaxLength(updates.experiences, 2000, 'الخبرات', 'Experiences');
    clean.experiences = v;
    listingSyncUpdates.creator_experiences = v;
  }
  if (updates.certificates !== undefined) {
    const v = assertMaxLength(updates.certificates, 2000, 'الشهادات', 'Certificates');
    clean.certificates = v;
    listingSyncUpdates.creator_certificates = v;
  }
  if (updates.certificates_attachments !== undefined) {
    clean.certificates_attachments = sanitizeProfileAttachments(updates.certificates_attachments);
  }
  if (updates.academy_licenses !== undefined) {
    const v = assertMaxLength(updates.academy_licenses, 2000, 'التراخيص', 'Licenses');
    clean.academy_licenses = v;
    listingSyncUpdates.creator_licenses = v;
  }
  if (updates.academy_licenses_attachments !== undefined) {
    clean.academy_licenses_attachments = sanitizeProfileAttachments(
      updates.academy_licenses_attachments
    );
  }
  if (updates.intro_video !== undefined) {
    if (updates.intro_video === null) {
      clean.intro_video = deleteField();
    } else {
      const sanitized = sanitizeProfileAttachments([updates.intro_video]);
      if (sanitized[0]) {
        clean.intro_video = sanitized[0];
      }
    }
  }
  if (updates.working_days !== undefined) {
    clean.working_days = normalizeScheduleDays(
      updates.working_days.map((d) => clampStr(d, 30)).filter(Boolean)
    ).slice(0, 7);
  }
  if (updates.working_hours !== undefined) {
    clean.working_hours = clampStr(updates.working_hours, 160);
  }
  if (updates.academy_branches !== undefined) {
    clean.academy_branches = updates.academy_branches.slice(0, 10).map((b) => clampStr(b, 120));
  }
  if (updates.academy_staff !== undefined) {
    clean.academy_staff = updates.academy_staff.slice(0, 20).map((s) => clampStr(s, 120));
  }
  if (updates.profile_setup_status !== undefined) {
    const parsedSetupStatus = parseProfileSetupStatus(updates.profile_setup_status);
    if (parsedSetupStatus) {
      clean.profile_setup_status = parsedSetupStatus;
    }
  }
  if (updates.disclaimer_accepted === true) {
    clean.disclaimer_accepted = true;
  }
  if (updates.terms_accepted !== undefined) {
    clean.terms_accepted = Boolean(updates.terms_accepted);
  }
  if (updates.privacy_accepted !== undefined) {
    clean.privacy_accepted = Boolean(updates.privacy_accepted);
  }
  try {
    let userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      await ensureUserFirestoreRecord({
        user: activeUser,
        isNewRegistration: false,
      });
      userSnap = await getDoc(doc(db, 'users', uid));
    }
    const existingData = userSnap.exists()
      ? ((userSnap.data() || {}) as Record<string, unknown>)
      : null;

    if (updates.role !== undefined) {
      const validStandardRoles: Array<Exclude<UserRole, 'super_admin'>> = [
        'student',
        'parent',
        'instructor',
        'academy',
      ];
      if (validStandardRoles.includes(updates.role)) {
        const currentRole = existingData?.role;
        if (currentRole !== 'super_admin') {
          clean.role = updates.role;
          listingSyncUpdates.creator_role = updates.role;
        }
      }
    }

    if (updates.payment_info !== undefined) {
      await saveUserPaymentInfo(uid, updates.payment_info);
    }

    if (existingData) {
      const repair = buildSafeUserRepairUpdates({
        uid,
        existingData,
        displayName: activeUser.displayName,
        email: activeUser.email,
      });
      if (repair.mode === 'branch1' && Object.keys(repair.patch).length > 0) {
        await setDoc(
          doc(db, 'users', uid),
          {
            ...repair.patch,
            last_login_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        for (const [k, v] of Object.entries(repair.patch)) {
          if (clean[k] === undefined) {
            clean[k] = v;
          }
        }
      }
    }
    if (Object.keys(clean).length > 1) {
      await setDoc(doc(db, 'users', uid), clean, { merge: true });
    }
    clearPublicUserProfileCache(uid);
    clearDirectoryProvidersCache();
    await tryLogUserActivity(uid, 'profile_updated', 'Updated profile settings');
    await syncUserListingsPublicSnapshot(
      uid,
      listingSyncUpdates,
      typeof clean.role === 'string' ? (clean.role as UserRole) : undefined
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function skipProfileOnboarding(uid: string): Promise<void> {
  const activeUser = assertAuthenticatedUserOwner(uid);
  await ensureFreshVerifiedToken();
  const path = `users/${uid}`;
  try {
    let userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      await ensureUserFirestoreRecord({
        user: activeUser,
        isNewRegistration: false,
      });
      userSnap = await getDoc(doc(db, 'users', uid));
    }
    const updatePayload: Record<string, unknown> = {
      profile_setup_status: 'skipped',
      updated_at: serverTimestamp(),
    };
    if (userSnap.exists()) {
      const repair = buildSafeUserRepairUpdates({
        uid,
        existingData: (userSnap.data() || {}) as Record<string, unknown>,
        displayName: activeUser.displayName,
        email: activeUser.email,
      });
      if (repair.mode === 'branch1' && Object.keys(repair.patch).length > 0) {
        await setDoc(
          doc(db, 'users', uid),
          {
            ...repair.patch,
            last_login_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        Object.assign(updatePayload, repair.patch);
      }
    }
    await setDoc(doc(db, 'users', uid), updatePayload, { merge: true });
    await tryLogUserActivity(uid, 'profile_setup_skipped', 'Skipped initial profile setup for now');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function switchStandardRole(uid: string, nextRole: Exclude<UserRole, 'super_admin'>): Promise<void> {
  const activeUser = assertAuthenticatedUserOwner(uid);
  await ensureFreshVerifiedToken();
  const path = `users/${uid}`;
  try {
    let userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      await ensureUserFirestoreRecord({
        user: activeUser,
        isNewRegistration: false,
      });
      userSnap = await getDoc(doc(db, 'users', uid));
    }
    const updatePayload: Record<string, unknown> = {
      role: nextRole,
      updated_at: serverTimestamp(),
    };
    if (userSnap.exists()) {
      const d = (userSnap.data() || {}) as Record<string, unknown>;
      const eligibility = canUserSwitchStandardRole({
        role: (d.role || 'student') as UserRole,
        subscription_status: (d.subscription_status || 'none') as UserProfile['subscription_status'],
        active_subscription_id: d.active_subscription_id ? String(d.active_subscription_id) : undefined,
        listing_credits: d.listing_credits !== undefined ? Number(d.listing_credits) : undefined,
        free_listings_used: d.free_listings_used !== undefined ? Number(d.free_listings_used) : undefined,
        is_verified: Boolean(d.is_verified),
      });
      if (!eligibility.allowed) {
        throw new Error(
          'لا يمكن تبديل صلاحية المشرف العام بهذه الأداة. / Super Admin role cannot be switched here.'
        );
      }
      const repair = buildSafeUserRepairUpdates({
        uid,
        existingData: d,
        displayName: activeUser.displayName,
        email: activeUser.email,
      });
      if (repair.mode === 'branch1' && Object.keys(repair.patch).length > 0) {
        await setDoc(
          doc(db, 'users', uid),
          {
            ...repair.patch,
            last_login_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        Object.assign(updatePayload, repair.patch);
      }
    }
    await setDoc(doc(db, 'users', uid), updatePayload, { merge: true });
    await tryLogUserActivity(uid, 'role_switched', `Switched role to ${nextRole}`, { role: nextRole });
    await syncUserListingsPublicSnapshot(uid, { creator_role: nextRole }, nextRole);
  } catch (error) {
    if (error instanceof Error && error.message.includes('Super Admin role cannot be switched')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function normalizeUsername(raw: string): string {
  return normalizeUsernameValue(raw);
}

export function isValidUsernameFormat(username: string): boolean {
  return isValidUsernameValue(username);
}

export function generateRecoveryCode(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const sixDigits = String(bytes[0] % 1000000).padStart(6, '0');
  return `SILA-${sixDigits}`;
}

export function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = sliceCodePoints(local, Math.min(2, Array.from(local).length));
  return `${visible}***@${domain}`;
}

export async function isUsernameTaken(
  normalizedUsername: string,
  currentUid?: string
): Promise<boolean> {
  const username = normalizeUsername(normalizedUsername);
  if (!isValidUsernameFormat(username)) return false;

  const snap = await getDoc(doc(db, 'usernames', username));
  if (snap.exists()) {
    const data = snap.data() as { uid?: string };
    if (!currentUid || data.uid !== currentUid) {
      return true;
    }
  }

  if (auth.currentUser) {
    try {
      let isAdminCaller = await isCurrentAuthSuperAdmin();

      if (isAdminCaller) {
        const usersSnap = await getDocs(
          query(
            collection(db, 'users'),
            where('usernameNormalized', '==', username),
            limit(5)
          )
        );
        if (usersSnap.docs.some((d) => d.id !== currentUid)) {
          return true;
        }
      }
    } catch {
      // Fall back to atomic usernames/{username} check if listing is restricted
    }
  }

  return false;
}

export async function assertUsernameAvailable(
  rawUsername: string,
  currentUid?: string
): Promise<string> {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsernameFormat(username)) {
    throw new Error(
      'Username must be 3–30 lowercase letters, numbers, (_) or (.) with no spaces.'
    );
  }
  const taken = await isUsernameTaken(username, currentUid);
  if (taken) {
    throw new Error('This username is already taken. Please choose another.');
  }
  return username;
}

export async function checkUsernameAvailable(
  rawUsername: string,
  currentUid?: string
): Promise<boolean> {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsernameFormat(username)) return false;
  if (!auth.currentUser) {
    try {
      const checkCallable = httpsCallable<{ username: string }, { available: boolean }>(
        functions,
        'checkUsernameAvailability'
      );
      const res = await checkCallable({ username });
      return Boolean(res.data?.available);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `usernames/${username}`);
    }
  }
  const path = `usernames/${username}`;
  try {
    return !(await isUsernameTaken(username, currentUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function resolveIdentifierToEmail(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (!trimmed) {
    throw new Error(
      'يرجى إدخال البريد الإلكتروني أو اسم المستخدم. / Please enter your email or username.'
    );
  }

  const emailCandidate =
    trimmed.startsWith('@') && trimmed.slice(1).includes('@')
      ? trimmed.slice(1).trim()
      : trimmed;

  if (emailCandidate.includes('@') && !emailCandidate.startsWith('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCandidate)) {
      throw new Error('Invalid username or email format.');
    }
    return emailCandidate;
  }

  const cleanUsername = normalizeUsername(trimmed);
  if (!isValidUsernameFormat(cleanUsername)) {
    throw new Error('Invalid username or email format.');
  }

  try {
    const resolveCallable = httpsCallable<{ username: string }, { email: string }>(
      functions,
      'resolveUsernameToEmail'
    );
    const result = await resolveCallable({ username: cleanUsername });
    const linkedEmail = String(result.data?.email || '').trim();
    if (!linkedEmail || !linkedEmail.includes('@')) {
      throw new Error('Invalid login credentials. Please check your username or email and try again.');
    }
    return linkedEmail;
  } catch (err) {
    const msg =
      err instanceof Error && err.message
        ? err.message
        : 'Invalid login credentials. Please check your username or email and try again.';
    throw new Error(msg);
  }
}

export async function claimOrUpdateUsernameAndRecovery(params: {
  uid: string;
  email: string;
  phone: string;
  newUsername: string;
  previousUsername?: string;
  recoveryCode: string;
}): Promise<string> {
  assertAuthenticatedUserOwner(params.uid);
  await ensureFreshVerifiedToken();
  const username = await assertUsernameAvailable(params.newUsername, params.uid);
  const cleanCode = clampStr(params.recoveryCode, 32);
  if (cleanCode.length < 4) {
    throw new Error('Recovery code must be at least 4 characters.');
  }

  const targetRef = doc(db, 'usernames', username);
  const userRef = doc(db, 'users', params.uid);
  const privateRef = doc(db, 'users', params.uid, 'private', 'info');

  try {
    await runTransaction(db, async (tx) => {
      const [existingSnap, userSnap] = await Promise.all([
        tx.get(targetRef),
        tx.get(userRef),
      ]);

      if (existingSnap.exists() && existingSnap.data()?.uid !== params.uid) {
        throw new Error('This username is already taken. Please choose another.');
      }

      const candidatePrevSet = new Set<string>();
      const storedPrev = userSnap.exists()
        ? normalizeUsername(String(userSnap.data()?.username || ''))
        : '';
      if (storedPrev && storedPrev !== username && isValidUsernameFormat(storedPrev)) {
        candidatePrevSet.add(storedPrev);
      }
      const paramPrev = params.previousUsername ? normalizeUsername(params.previousUsername) : '';
      if (paramPrev && paramPrev !== username && isValidUsernameFormat(paramPrev)) {
        candidatePrevSet.add(paramPrev);
      }

      const prevRefsToDelete: ReturnType<typeof doc>[] = [];
      for (const prevName of candidatePrevSet) {
        const prevRef = doc(db, 'usernames', prevName);
        const prevSnap = await tx.get(prevRef);
        if (prevSnap.exists() && prevSnap.data()?.uid === params.uid) {
          prevRefsToDelete.push(prevRef);
        }
      }

      for (const prevRef of prevRefsToDelete) {
        tx.delete(prevRef);
      }

      tx.set(targetRef, {
        uid: params.uid,
        username,
        usernameNormalized: username,
        created_at:
          existingSnap.exists() && existingSnap.data()?.created_at
            ? existingSnap.data().created_at
            : serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      if (userSnap.exists()) {
        tx.set(
          userRef,
          {
            username,
            usernameNormalized: username,
            terms_accepted: true,
            privacy_accepted: true,
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        const activeAuthUser = auth.currentUser;
        tx.set(
          userRef,
          {
            ...buildInitialUserDocPayload({
              uid: params.uid,
              email: params.email || activeAuthUser?.email,
              displayName: activeAuthUser?.displayName,
              photoURL: activeAuthUser?.photoURL,
              username,
              emailVerified: Boolean(activeAuthUser?.emailVerified),
              agreedLegal: true,
              isOwner: Boolean(
                activeAuthUser?.emailVerified &&
                  (isTransitionalOwnerEmail(params.email || activeAuthUser?.email) ||
                    (await isCurrentAuthSuperAdmin()))
              ),
              nowToken: serverTimestamp(),
            }),
            terms_accepted: true,
            privacy_accepted: true,
          },
          { merge: true }
        );
      }

      tx.set(
        privateRef,
        {
          uid: params.uid,
          email: params.email.trim().slice(0, 200),
          phone: clampStr(params.phone, 40),
          username,
          usernameNormalized: username,
          recovery_code: cleanCode,
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );
    });

    await logUserActivity(params.uid, 'credentials_updated', `Saved @${username} & recovery code`, {
      username,
    });
    return username;
  } catch (error) {
    if (error instanceof Error && error.message.includes('This username is already taken')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `usernames/${username}`);
  }
}

export async function updatePrivateRecoveryCode(params: {
  uid: string;
  email: string;
  phone: string;
  username?: string;
  recoveryCode: string;
}): Promise<void> {
  assertAuthenticatedUserOwner(params.uid);
  await ensureFreshVerifiedToken();
  const cleanCode = clampStr(params.recoveryCode, 32);
  if (cleanCode.length < 4) {
    throw new Error('Recovery code must be at least 4 characters.');
  }
  const path = `users/${params.uid}/private/info`;
  try {
    const payload: Record<string, unknown> = {
      uid: params.uid,
      email: params.email.trim().slice(0, 200),
      phone: clampStr(params.phone, 40),
      recovery_code: cleanCode,
      updated_at: serverTimestamp(),
    };
    if (params.username && isValidUsernameFormat(normalizeUsername(params.username))) {
      payload.username = normalizeUsername(params.username);
    }
    await setDoc(doc(db, 'users', params.uid, 'private', 'info'), payload);
    await logUserActivity(params.uid, 'recovery_code_updated', 'Updated personal recovery reference code');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminUpdateUserRole(
  uid: string,
  nextRole: UserRole,
  reason?: string,
  adminUid?: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid || auth.currentUser?.uid || '');
    if (uid === resolvedUid && nextRole !== 'super_admin') {
      throw new Error('لا يمكن خفض صلاحية حساب الأدمن الحالي. / Cannot demote current Super Admin.');
    }
    const reasonCheck = validateAdminActionReason(reason || '');
    if (!reasonCheck.valid) {
      throw new Error(
        `${reasonCheck.errorAr || 'السبب مطلوب لتغيير الدور.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
      );
    }

    const userSnap = await getDoc(doc(db, 'users', uid));
    const beforeData = userSnap.exists() ? userSnap.data() : {};
    const prevRole = String(beforeData?.role || 'student');

    await setDoc(
      doc(db, 'users', uid),
      {
        role: nextRole,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'user_role_updated',
      targetUserId: uid,
      targetCollection: 'users',
      targetDocId: uid,
      reason: reasonCheck.cleanReason,
      summary: `Changed role for ${String(beforeData?.full_name || uid)} from ${prevRole} to ${nextRole}`,
      sharedPartyPreserved: true,
      beforeSnapshot: { role: prevRole },
      afterSnapshot: { role: nextRole },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateUserQuota(
  uid: string,
  updates: {
    free_listings_override?: number;
    free_listings_used?: number;
    listing_credits?: number;
  },
  reason?: string,
  adminUid?: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid || auth.currentUser?.uid || '');
    const reasonCheck = validateAdminActionReason(reason || '');
    if (!reasonCheck.valid) {
      throw new Error(
        `${reasonCheck.errorAr || 'السبب مطلوب لتعديل الحصة.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
      );
    }

    const userSnap = await getDoc(doc(db, 'users', uid));
    const beforeData = userSnap.exists() ? userSnap.data() : {};

    const payload: Record<string, unknown> = {
      updated_at: serverTimestamp(),
    };
    const afterSnap: Record<string, unknown> = {};
    if (updates.free_listings_override !== undefined) {
      const cleanOverride = Math.max(
        -1,
        Math.min(1000, Math.round(Number(updates.free_listings_override)))
      );
      payload.free_listings_override = cleanOverride;
      afterSnap.free_listings_override = cleanOverride;
    }
    if (updates.free_listings_used !== undefined) {
      const cleanUsed = Math.max(
        0,
        Math.min(10000, Math.round(Number(updates.free_listings_used)))
      );
      payload.free_listings_used = cleanUsed;
      afterSnap.free_listings_used = cleanUsed;
    }
    if (updates.listing_credits !== undefined) {
      const cleanCredits = Math.max(0, Math.min(1000, Math.round(Number(updates.listing_credits))));
      payload.listing_credits = cleanCredits;
      afterSnap.listing_credits = cleanCredits;
      if (cleanCredits > 0) {
        payload.subscription_status = 'active';
        afterSnap.subscription_status = 'active';
        if (!beforeData?.subscription_plan || beforeData?.subscription_plan === 'none') {
          payload.subscription_plan = 'per_listing';
          afterSnap.subscription_plan = 'per_listing';
        }
      }
    }

    await setDoc(doc(db, 'users', uid), payload, { merge: true });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'user_quota_updated',
      targetUserId: uid,
      targetCollection: 'users',
      targetDocId: uid,
      reason: reasonCheck.cleanReason,
      summary: `Updated quota/credits for ${String(beforeData?.full_name || uid)}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        free_listings_override: Number(beforeData?.free_listings_override ?? -1),
        free_listings_used: Number(beforeData?.free_listings_used ?? 0),
        listing_credits: Number(beforeData?.listing_credits ?? 0),
        subscription_status: String(beforeData?.subscription_status || 'none'),
      },
      afterSnapshot: afterSnap,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminModerateUserAccount(params: {
  adminUid: string;
  targetUser: UserProfile;
  status: AccountStatus;
  reason: string;
  suspendedUntil?: Date | null;
  moderateActiveListings?: boolean;
}): Promise<{
  moderatedListingsCount: number;
  expiredListingsClosedCount: number;
  expiredSubsReconciled: boolean;
}> {
  const path = `users/${params.targetUser.uid}`;
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  if (params.targetUser.uid === resolvedUid || params.targetUser.role === 'super_admin') {
    throw new Error('لا يمكن تعليق أو حظر حساب الأدمن الرئيسي. / Cannot suspend or ban Super Admin.');
  }

  const reasonCheck = validateAdminActionReason(params.reason || '');
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'يرجى إدخال سبب الإجراء.'} / ${reasonCheck.errorEn || 'Please enter a moderation reason (at least 3 chars).'}`
    );
  }

  const userPayload: Record<string, unknown> = {
    account_status: params.status,
    suspended_until: deleteField(),
    moderation_reason: deleteField(),
    moderated_at: deleteField(),
    moderated_by: deleteField(),
    updated_at: serverTimestamp(),
  };

  const privateModerationPayload: Record<string, unknown> = {
    uid: params.targetUser.uid,
    moderated_at: serverTimestamp(),
    moderated_by: resolvedUid,
    updated_at: serverTimestamp(),
  };

  let expiredSubsReconciled = false;
  let nextSubStatus = params.targetUser.subscription_status;
  let nextSubPlan = params.targetUser.subscription_plan;

  if (params.status === 'active') {
    privateModerationPayload.suspended_until = deleteField();
    privateModerationPayload.moderation_reason = deleteField();

    const userSubs = await fetchUserSubscriptions(params.targetUser.uid);
    const reconciled = reconcileUserSubscriptionProfilePatch({
      user: params.targetUser,
      subscriptions: userSubs,
    });
    if (reconciled.changed) {
      userPayload.subscription_status = reconciled.subscription_status;
      userPayload.subscription_plan = reconciled.subscription_plan;
      userPayload.active_subscription_id = reconciled.active_subscription_id
        ? reconciled.active_subscription_id
        : deleteField();
      nextSubStatus = reconciled.subscription_status;
      nextSubPlan = reconciled.subscription_plan;
      expiredSubsReconciled = reconciled.expiredSafeguardApplied;
    }
  } else if (params.status === 'suspended') {
    privateModerationPayload.moderation_reason = reasonCheck.cleanReason;
    if (params.suspendedUntil && !Number.isNaN(params.suspendedUntil.getTime())) {
      privateModerationPayload.suspended_until = Timestamp.fromDate(params.suspendedUntil);
    } else {
      privateModerationPayload.suspended_until = deleteField();
    }
  } else {
    privateModerationPayload.moderation_reason = reasonCheck.cleanReason;
    privateModerationPayload.suspended_until = deleteField();
  }

  let moderatedListingsCount = 0;
  let expiredListingsClosedCount = 0;

  try {
    const modBatch = writeBatch(db);
    modBatch.set(doc(db, 'users', params.targetUser.uid), userPayload, { merge: true });
    modBatch.set(
      doc(db, 'users', params.targetUser.uid, 'private', 'moderation'),
      privateModerationPayload,
      { merge: true }
    );
    await modBatch.commit();

    const listingsSnap = await getDocs(
      query(collection(db, 'listings'), where('creator_id', '==', params.targetUser.uid))
    );
    const nowMs = Date.now();
    const adUpdates: Array<{ id: string; nextStatus: 'closed' | 'moderated' }> = [];

    for (const docSnap of listingsSnap.docs) {
      const data = docSnap.data();
      if (data?.is_deleted) continue;
      const curStatus = (data?.status || 'active') as ListingStatus;
      const expiresAt = data?.expires_at ? toDate(data.expires_at) : undefined;
      const isExpired = isListingExpired({ expires_at: expiresAt }, nowMs);

      if (isExpired && (curStatus === 'active' || curStatus === 'paused')) {
        adUpdates.push({ id: docSnap.id, nextStatus: 'closed' });
        expiredListingsClosedCount += 1;
      } else if (
        !isExpired &&
        params.moderateActiveListings &&
        (params.status === 'suspended' || params.status === 'banned') &&
        curStatus === 'active'
      ) {
        adUpdates.push({ id: docSnap.id, nextStatus: 'moderated' });
        moderatedListingsCount += 1;
      }
    }

    for (let i = 0; i < adUpdates.length; i += 350) {
      const chunk = adUpdates.slice(i, i + 350);
      const batch = writeBatch(db);
      chunk.forEach((item) => {
        batch.update(doc(db, 'listings', item.id), {
          status: item.nextStatus,
          updated_at: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    await tryLogUserActivity(
      resolvedUid,
      'account_moderated',
      `Set account_status=${params.status} for ${params.targetUser.full_name}`,
      {
        target_uid: params.targetUser.uid,
        account_status: params.status,
        moderated_listings: moderatedListingsCount,
        expired_listings_closed: expiredListingsClosedCount,
      }
    );

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'account_moderated',
      targetUserId: params.targetUser.uid,
      targetCollection: 'users',
      targetDocId: params.targetUser.uid,
      reason: reasonCheck.cleanReason,
      summary: `Set account_status=${params.status} for ${params.targetUser.full_name} (moderatedListings=${moderatedListingsCount}, expiredClosed=${expiredListingsClosedCount}, subsReconciled=${expiredSubsReconciled})`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        account_status: params.targetUser.account_status || 'active',
        is_deleted: Boolean(params.targetUser.is_deleted),
        subscription_status: params.targetUser.subscription_status,
        subscription_plan: params.targetUser.subscription_plan,
      },
      afterSnapshot: {
        account_status: params.status,
        subscription_status: nextSubStatus,
        subscription_plan: nextSubPlan,
        moderated_listings: moderatedListingsCount,
        expired_listings_closed: expiredListingsClosedCount,
        expired_subs_reconciled: expiredSubsReconciled,
      },
    });

    return {
      moderatedListingsCount,
      expiredListingsClosedCount,
      expiredSubsReconciled,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateUserPlanAndPermissions(params: {
  adminUid: string;
  targetUser: UserProfile;
  role: UserRole;
  is_verified: boolean;
  subscription_status: SubscriptionStatus;
  subscription_plan: SubscriptionPlan;
  listing_credits: number;
  free_listings_override: number;
  reason: string;
}): Promise<void> {
  const path = `users/${params.targetUser.uid}`;
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  if (params.targetUser.uid === resolvedUid && params.role !== 'super_admin') {
    throw new Error('لا يمكن خفض صلاحية حساب الأدمن الحالي. / Cannot demote current Super Admin.');
  }
  const reasonCheck = validateAdminActionReason(params.reason || '');
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'السبب مطلوب لتوثيق التعديل.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
    );
  }

  if (
    params.subscription_status === 'active' &&
    (params.targetUser.subscription_status !== 'active' ||
      params.targetUser.subscription_plan !== params.subscription_plan)
  ) {
    const userSubs = await fetchUserSubscriptions(params.targetUser.uid);
    const guard = validateUserPlanActivationGuard({
      targetUser: params.targetUser,
      nextStatus: params.subscription_status,
      nextPlan: params.subscription_plan,
      subscriptions: userSubs,
    });
    if (!guard.allowed) {
      throw new Error(
        `${guard.errorAr || 'لا يمكن تفعيل الباقة.'} / ${guard.errorEn || 'Plan activation safeguard triggered.'}`
      );
    }
  }

  const cleanCredits = Math.max(0, Math.min(1000, Math.round(Number(params.listing_credits) || 0)));
  const cleanOverride = Math.max(
    -1,
    Math.min(1000, Math.round(Number(params.free_listings_override)))
  );
  const resolvedOverride = Number.isNaN(cleanOverride) ? -1 : cleanOverride;

  try {
    await setDoc(
      doc(db, 'users', params.targetUser.uid),
      {
        role: params.role,
        is_verified: Boolean(params.is_verified),
        subscription_status: params.subscription_status,
        subscription_plan: params.subscription_plan,
        listing_credits: cleanCredits,
        free_listings_override: resolvedOverride,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );

    await tryLogUserActivity(
      resolvedUid,
      'user_permissions_updated',
      `Updated role/plan for ${params.targetUser.full_name} (${params.role}, ${params.subscription_status}/${params.subscription_plan})`,
      {
        target_uid: params.targetUser.uid,
        role: params.role,
        is_verified: Boolean(params.is_verified),
        subscription_status: params.subscription_status,
        subscription_plan: params.subscription_plan,
        listing_credits: cleanCredits,
      }
    );

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'user_permissions_updated',
      targetUserId: params.targetUser.uid,
      targetCollection: 'users',
      targetDocId: params.targetUser.uid,
      reason: reasonCheck.cleanReason,
      summary: `Updated plan & permissions for ${params.targetUser.full_name} (${params.role}, ${params.subscription_status}/${params.subscription_plan})`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        role: params.targetUser.role,
        is_verified: Boolean(params.targetUser.is_verified),
        subscription_status: params.targetUser.subscription_status,
        subscription_plan: params.targetUser.subscription_plan,
        listing_credits: Number(params.targetUser.listing_credits ?? 0),
        free_listings_override: Number(params.targetUser.free_listings_override ?? -1),
      },
      afterSnapshot: {
        role: params.role,
        is_verified: Boolean(params.is_verified),
        subscription_status: params.subscription_status,
        subscription_plan: params.subscription_plan,
        listing_credits: cleanCredits,
        free_listings_override: resolvedOverride,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSendTargetedNotifications(params: {
  adminUid: string;
  senderName: string;
  recipientIds: string[];
  title: string;
  body: string;
  targetSection?: AppNotification['target_section'];
}): Promise<{ sentCount: number }> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const cleanTitle = clampStr((params.title || '').trim(), 160);
  const cleanBody = clampStr((params.body || '').trim(), 1500);
  const cleanSender = ensureMinName(params.senderName || 'Sila edu Admin', 'Sila edu Admin');
  const uniqueIds = Array.from(
    new Set(params.recipientIds.map((id) => id.trim()).filter((id) => id.length >= 1))
  );

  if (cleanTitle.length < 2 || cleanBody.length < 2) {
    throw new Error(
      'يرجى إدخال عنوان ونص واضح للإشعار. / Please enter a notification title and message.'
    );
  }
  if (uniqueIds.length === 0) {
    throw new Error('لا يوجد مستلمون مطابقون لهذا التحديد. / No matching recipients selected.');
  }

  const targetSection: AppNotification['target_section'] = params.targetSection || 'marketplace';

  try {
    const adminNotifyCallable = httpsCallable<
      {
        recipientIds: string[];
        senderName: string;
        title: string;
        body: string;
        targetSection: AppNotification['target_section'];
      },
      { sentCount: number }
    >(functions, 'sendAdminTargetedNotifications');
    const result = await adminNotifyCallable({
      recipientIds: uniqueIds,
      senderName: cleanSender,
      title: cleanTitle,
      body: cleanBody,
      targetSection,
    });
    const sentCount = Number(result.data?.sentCount ?? uniqueIds.length) || 0;

    await tryLogUserActivity(
      resolvedUid,
      'admin_targeted_notification_sent',
      `Sent admin notice "${cleanTitle}" to ${sentCount} user(s)`,
      {
        recipients_count: sentCount,
        target_section: targetSection,
      }
    );

    return { sentCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'notifications');
  }
}

export async function adminUpdateListingDuration(
  listingId: string,
  tier: ListingTier,
  durationDays?: number,
  reason?: string,
  adminUid?: string
): Promise<void> {
  const path = `listings/${listingId}`;
  try {
    const resolvedUid = await resolveAuthenticatedAdminUid(adminUid || auth.currentUser?.uid || '');
    const reasonCheck = validateAdminActionReason(reason || '');
    if (!reasonCheck.valid) {
      throw new Error(
        `${reasonCheck.errorAr || 'السبب مطلوب لتعديل مدة الإعلان.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
      );
    }

    const snap = await getDoc(doc(db, 'listings', listingId));
    if (!snap.exists()) {
      throw new Error('الإعلان غير موجود. / Listing not found.');
    }
    const beforeData = snap.data();
    const creatorId = String(beforeData?.creator_id || '');
    const listingTitle = String(beforeData?.title || listingId);
    const beforeExpiresAt = beforeData?.expires_at ? toDate(beforeData.expires_at) : undefined;

    if (tier === 'free') {
      await updateDoc(doc(db, 'listings', listingId), {
        listing_tier: 'free',
        duration_days: deleteField(),
        expires_at: deleteField(),
        updated_at: serverTimestamp(),
      });
      await writeAdminAuditLog({
        adminUid: resolvedUid,
        actionType: 'listing_duration_updated',
        targetUserId: creatorId,
        targetCollection: 'listings',
        targetDocId: listingId,
        reason: reasonCheck.cleanReason,
        summary: `Updated listing "${listingTitle}" tier/duration to free`,
        sharedPartyPreserved: true,
        beforeSnapshot: {
          listing_tier: String(beforeData?.listing_tier || ''),
          duration_days: Number(beforeData?.duration_days ?? 0),
          expires_at: beforeExpiresAt ? beforeExpiresAt.toISOString() : '',
        },
        afterSnapshot: {
          listing_tier: 'free',
          duration_days: 0,
        },
      });
      return;
    }

    const cleanDays = Math.max(
      1,
      Math.min(3650, Math.round(Number(durationDays) || (tier === 'annual' ? 365 : 30)))
    );
    const nextExpiresAt = new Date(Date.now() + cleanDays * 86400000);
    await updateDoc(doc(db, 'listings', listingId), {
      listing_tier: tier,
      duration_days: cleanDays,
      expires_at: Timestamp.fromDate(nextExpiresAt),
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'listing_duration_updated',
      targetUserId: creatorId,
      targetCollection: 'listings',
      targetDocId: listingId,
      reason: reasonCheck.cleanReason,
      summary: `Extended listing "${listingTitle}" to ${tier} (${cleanDays}d)`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        listing_tier: String(beforeData?.listing_tier || ''),
        duration_days: Number(beforeData?.duration_days ?? 0),
        expires_at: beforeExpiresAt ? beforeExpiresAt.toISOString() : '',
      },
      afterSnapshot: {
        listing_tier: tier,
        duration_days: cleanDays,
        expires_at: nextExpiresAt.toISOString(),
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminFetchUserPrivateInfo(uid: string): Promise<{
  email: string;
  phone: string;
  username?: string;
  recovery_code?: string;
  last_login_at?: Date;
} | null> {
  const path = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      email: String(d.email || ''),
      phone: String(d.phone || ''),
      username: d.username ? String(d.username) : undefined,
      recovery_code: d.recovery_code ? String(d.recovery_code) : undefined,
      last_login_at: d.last_login_at ? toDate(d.last_login_at) : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function adminDeleteUser(
  uid: string,
  _username?: string,
  _reason?: string
): Promise<void> {
  void uid;
  throw new Error(
    'الحذف الدائم للحسابات معطل لحماية البيانات؛ استخدم الأرشفة الناعمة الموثقة (adminSoftDeleteUser). / Permanent account deletion is disabled; use audited soft delete instead.'
  );
}

export async function adminDeleteReview(
  reviewId: string,
  adminAudit?: { adminUid: string; reason: string }
): Promise<void> {
  const path = `reviews/${reviewId}`;
  try {
    let resolvedAdminUid = '';
    let cleanAuditReason = '';
    if (adminAudit) {
      resolvedAdminUid = await resolveAuthenticatedAdminUid(adminAudit.adminUid);
      const reasonCheck = validateAdminActionReason(adminAudit.reason);
      if (!reasonCheck.valid) {
        throw new Error(reasonCheck.errorEn || 'Valid audit reason is required.');
      }
      cleanAuditReason = reasonCheck.cleanReason;
    }
    const snap = await getDoc(doc(db, 'reviews', reviewId));
    const beforeData = snap.exists() ? snap.data() : {};
    await deleteDoc(doc(db, 'reviews', reviewId));
    if (adminAudit) {
      await writeAdminAuditLog({
        adminUid: resolvedAdminUid,
        actionType: 'review_deleted',
        targetUserId: String(beforeData?.provider_id || beforeData?.student_id || 'unknown'),
        targetCollection: 'reviews',
        targetDocId: reviewId,
        reason: cleanAuditReason,
        summary: `Deleted classroom review (${reviewId})`,
        sharedPartyPreserved: true,
        beforeSnapshot: {
          student_id: String(beforeData?.student_id || ''),
          provider_id: String(beforeData?.provider_id || ''),
          listing_id: String(beforeData?.listing_id || ''),
        },
        afterSnapshot: { deleted: true },
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminDeleteEnrollment(
  enrollmentId: string,
  options?: { actorUid?: string; reason?: string }
): Promise<void> {
  const path = `classes_enrollments/${enrollmentId}`;
  try {
    const actorUid = options?.actorUid || auth.currentUser?.uid || '';
    if (!actorUid) {
      throw new Error('Authentication required to archive enrollment.');
    }
    const cleanReason = options?.reason ? clampStr(options.reason.trim(), 600) : '';
    const patch: Record<string, unknown> = {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    };
    if (cleanReason) {
      patch.delete_reason = cleanReason;
    }
    await updateDoc(doc(db, 'classes_enrollments', enrollmentId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteChat(chatId: string): Promise<void> {
  await deleteChatPermanently(chatId);
}

export async function addListingComment(params: {
  listing: Listing;
  author: UserProfile;
  content: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const id = generateDocId('cmt');
  const path = `listings/${params.listing.id}/comments/${id}`;
  const cleanContent = assertMaxLength(params.content, 3000, 'التعليق', 'Comment');
  if (!cleanContent) {
    throw new Error('Comment cannot be empty.');
  }
  const listingTitle = shortListingTitle(params.listing.title, 'Listing');
  try {
    const payload: Record<string, unknown> = {
      listing_id: params.listing.id,
      listing_creator_id: params.listing.creator_id,
      author_id: params.author.uid,
      author_name: ensureMinName(params.author.full_name, 'Sila edu User'),
      content: cleanContent,
      created_at: serverTimestamp(),
    };
    if (params.author.username) {
      payload.author_username = clampStr(params.author.username, 30);
    }
    await setDoc(doc(db, 'listings', params.listing.id, 'comments', id), payload);
    await logUserActivity(
      params.author.uid,
      'listing_comment_added',
      `Commented on "${listingTitle}"`,
      { listing_id: params.listing.id }
    );
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateListingComment(params: {
  listingId: string;
  commentId: string;
  content: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `listings/${params.listingId}/comments/${params.commentId}`;
  const cleanContent = assertMaxLength(params.content, 3000, 'التعليق', 'Comment');
  if (!cleanContent) {
    throw new Error('Comment cannot be empty.');
  }
  try {
    await updateDoc(doc(db, 'listings', params.listingId, 'comments', params.commentId), {
      content: cleanContent,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteListingComment(listingId: string, commentId: string): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `listings/${listingId}/comments/${commentId}`;
  try {
    await deleteDoc(doc(db, 'listings', listingId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createCourseGroup(params: {
  provider: UserProfile;
  listing?: Listing | null;
  assignedTeacher?: AcademyTeacher | null;
  title: string;
  member_ids: string[];
  member_names: string[];
  working_days: string[];
  working_hours: string;
  next_session_at?: Date | null;
  duration_minutes?: number;
  alerts_enabled?: boolean;
  reminder_minutes_before?: number;
  showLeaderboard?: boolean;
  notes?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const cleanTitle = clampStr(params.title, 160);
  const cleanHours = clampStr(params.working_hours, 160);

  const memberMap = new Map<string, string>();
  params.member_ids.forEach((rawId, idx) => {
    const uid = String(rawId || '').trim();
    if (!uid || uid === params.provider.uid) return;
    if (!memberMap.has(uid)) {
      memberMap.set(uid, ensureMinName(params.member_names[idx], 'Student'));
    }
  });
  const memberIds = Array.from(memberMap.keys());
  const memberNames = Array.from(memberMap.values());

  const workingDays = normalizeScheduleDays(
    params.working_days.map((d) => clampStr(d, 30)).filter(Boolean)
  ).slice(0, 7);

  if (cleanTitle.length < 2) {
    throw new Error('يرجى إدخال اسم المجموعة (حرفان على الأقل).');
  }
  if (memberIds.length < 1) {
    throw new Error('يرجى اختيار مشترك واحد على الأقل لإضافته إلى المجموعة.');
  }
  if (workingDays.length < 1 || !cleanHours) {
    throw new Error('يرجى تحديد أيام العمل وتوقيت المجموعة.');
  }

  const id = generateDocId('grp');
  const path = `course_groups/${id}`;
  const providerName = ensureMinName(params.provider.full_name, 'Provider');
  const alertsEnabled = params.alerts_enabled !== false;
  const leadMinutes = Math.max(0, Math.min(10080, Math.round(Number(params.reminder_minutes_before ?? 30))));
  const hasValidNextSession = Boolean(params.next_session_at && !Number.isNaN(params.next_session_at.getTime()));
  const cleanDuration =
    params.duration_minutes !== undefined
      ? Math.max(15, Math.min(480, Math.round(Number(params.duration_minutes) || 60)))
      : undefined;
  const inviteCode = await allocateUniqueGroupInviteCode();

  const payload: Record<string, unknown> = {
    provider_id: params.provider.uid,
    provider_name: providerName,
    title: cleanTitle,
    member_ids: memberIds,
    member_names: memberNames,
    working_days: workingDays,
    working_hours: cleanHours,
    has_meeting_link: false,
    link_status: 'pending_link' as SessionLinkStatus,
    showLeaderboard: params.showLeaderboard !== false,
    inviteCode,
    isInviteActive: true,
    inviteUsesCount: 0,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (params.assignedTeacher) {
    payload.assigned_teacher_id = params.assignedTeacher.id;
    payload.assigned_teacher_name = clampStr(ensureMinName(params.assignedTeacher.teacher_name, 'Teacher'), 480);
    if (params.assignedTeacher.teacher_uid) {
      payload.assigned_teacher_uid = params.assignedTeacher.teacher_uid;
    }
  }
  if (cleanDuration !== undefined) {
    payload.duration_minutes = cleanDuration;
  }

  if (!alertsEnabled) {
    payload.alerts_enabled = false;
  }
  if (leadMinutes !== 30) {
    payload.reminder_minutes_before = leadMinutes;
  }

  if (params.listing) {
    payload.listing_id = params.listing.id;
    payload.listing_title = clampStr(params.listing.title, 160);
  }
  if (hasValidNextSession && params.next_session_at) {
    payload.next_session_at = Timestamp.fromDate(params.next_session_at);
    const utcIso = toUtcIsoString(params.next_session_at);
    if (utcIso) payload.next_session_utc_iso = utcIso;
  }
  if (params.notes?.trim()) {
    payload.notes = assertMaxLength(
      params.notes,
      3000,
      'ملاحظات المجموعة',
      'Group notes'
    );
  }

  const buildLegacyPayload = (): Record<string, unknown> => {
    const legacy: Record<string, unknown> = {
      provider_id: params.provider.uid,
      provider_name: clampUtf8Bytes(providerName, 120) || 'Provider',
      title: clampUtf8Bytes(cleanTitle, 160) || 'Group',
      member_ids: memberIds,
      member_names: memberNames.map((n) => clampUtf8Bytes(n, 120) || 'Student'),
      working_days: workingDays.map((d) => clampUtf8Bytes(d, 40) || d).filter(Boolean),
      working_hours: clampUtf8Bytes(cleanHours, 160) || cleanHours,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (params.listing) {
      legacy.listing_id = params.listing.id;
      legacy.listing_title = clampUtf8Bytes(params.listing.title, 160);
    }
    const legacyNotes = encodeScheduleMetaIntoNotes(params.notes || '', {
      scheduledAt: hasValidNextSession ? params.next_session_at : null,
      alertsEnabled,
      reminderMinutesBefore: leadMinutes,
      maxTotalBytes: 2800,
    });
    if (legacyNotes) {
      legacy.notes = legacyNotes;
    }
    return legacy;
  };

  try {
    try {
      await setDoc(doc(db, 'course_groups', id), payload);
      try {
        const invitePayload = buildGroupInvitePreviewPayload({
          code: inviteCode,
          groupId: id,
          providerId: params.provider.uid,
          providerName,
          teacherUid: params.assignedTeacher?.teacher_uid,
          teacherName: params.assignedTeacher?.teacher_name,
          title: cleanTitle,
          listing: params.listing || null,
          workingDays,
          workingHours: cleanHours,
          nextSessionAt: hasValidNextSession ? params.next_session_at : null,
          durationMinutes: cleanDuration,
          isActive: true,
          usesCount: 0,
        });
        await setDoc(doc(db, 'group_invites', inviteCode), {
          ...invitePayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal if invite preview index creation fails
      }
    } catch (innerError) {
      if (!isPermissionDeniedError(innerError)) {
        throw innerError;
      }
      await setDoc(doc(db, 'course_groups', id), buildLegacyPayload());
    }
    void tryLogUserActivity(
      params.provider.uid,
      'course_group_created',
      `Created course group "${cleanTitle}" (${memberIds.length} students)`,
      { group_id: id }
    );

    const groupBulkRecipients: BulkRelationshipNotifRecipient[] = [];
    if (alertsEnabled) {
      const nextSessionInfo =
        hasValidNextSession && params.next_session_at
          ? ` — الجلسة القادمة: ${formatDateTime(params.next_session_at, 'ar')}`
          : '';
      const arDays = formatScheduleDays(workingDays, 'ar', '، ');
      memberIds.forEach((studentId) => {
        groupBulkRecipients.push({
          recipientId: studentId,
          type: 'group_added',
          title: `تمت إضافتك إلى مجموعة كورس: ${cleanTitle}`,
          body: `${providerName} أضافك للمجموعة أيام (${arDays}) — التوقيت: ${cleanHours}${nextSessionInfo}`,
          targetSection: 'classroom',
          relatedId: id,
        });
      });
    }

    if (params.assignedTeacher?.teacher_uid && params.assignedTeacher.teacher_uid !== params.provider.uid) {
      const arDays = formatScheduleDays(workingDays, 'ar', '، ');
      groupBulkRecipients.push({
        recipientId: params.assignedTeacher.teacher_uid,
        type: 'group_added',
        title: `تعيين مجموعة جديدة: ${cleanTitle}`,
        body: `أسندت إليك ${providerName} مجموعة «${cleanTitle}» (${memberIds.length} طلاب · ${arDays}).`,
        targetSection: 'classroom',
        relatedId: id,
      });
    }

    if (groupBulkRecipients.length > 0) {
      await dispatchBulkRelationshipNotifications({
        sourceType: 'course_group',
        sourceId: id,
        senderId: params.provider.uid,
        senderName: providerName,
        recipients: groupBulkRecipients,
      });
    }

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCourseGroup(params: {
  group: CourseGroup;
  provider: UserProfile;
  listing?: Listing | null;
  assignedTeacher?: AcademyTeacher | null;
  title: string;
  member_ids: string[];
  member_names: string[];
  working_days: string[];
  working_hours: string;
  next_session_at?: Date | null;
  duration_minutes?: number;
  alerts_enabled: boolean;
  reminder_minutes_before: number;
  showLeaderboard?: boolean;
  notes?: string;
  notifyMembers?: boolean;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `course_groups/${params.group.id}`;
  const cleanTitle = clampStr(params.title, 160);
  const cleanHours = clampStr(params.working_hours, 160);

  const memberMap = new Map<string, string>();
  params.member_ids.forEach((rawId, idx) => {
    const uid = String(rawId || '').trim();
    if (!uid || uid === params.provider.uid) return;
    if (!memberMap.has(uid)) {
      memberMap.set(uid, ensureMinName(params.member_names[idx], 'Student'));
    }
  });
  const memberIds = Array.from(memberMap.keys());
  const memberNames = Array.from(memberMap.values());

  const workingDays = normalizeScheduleDays(
    params.working_days.map((d) => clampStr(d, 30)).filter(Boolean)
  ).slice(0, 7);

  if (cleanTitle.length < 2 || memberIds.length < 1 || workingDays.length < 1 || !cleanHours) {
    throw new Error('يرجى استكمال اسم المجموعة والمشتركين وأيام وتوقيت العمل.');
  }

  const alertsEnabled = Boolean(params.alerts_enabled);
  const leadMinutes = Math.max(0, Math.min(10080, Math.round(Number(params.reminder_minutes_before ?? 30))));
  const hasValidNextSession = Boolean(params.next_session_at && !Number.isNaN(params.next_session_at.getTime()));
  const cleanNotes = assertMaxLength(
    params.notes || '',
    3000,
    'ملاحظات المجموعة',
    'Group notes'
  );
  const cleanDuration =
    params.duration_minutes !== undefined
      ? Math.max(15, Math.min(480, Math.round(Number(params.duration_minutes) || 60)))
      : undefined;

  const payload: Record<string, unknown> = {
    title: cleanTitle,
    member_ids: memberIds,
    member_names: memberNames,
    working_days: workingDays,
    working_hours: cleanHours,
    updated_at: serverTimestamp(),
  };
  if (params.showLeaderboard !== undefined) {
    payload.showLeaderboard = Boolean(params.showLeaderboard);
  }

  if (params.assignedTeacher !== undefined) {
    if (params.assignedTeacher) {
      payload.assigned_teacher_id = params.assignedTeacher.id;
      payload.assigned_teacher_name = clampStr(ensureMinName(params.assignedTeacher.teacher_name, 'Teacher'), 480);
      if (params.assignedTeacher.teacher_uid) {
        payload.assigned_teacher_uid = params.assignedTeacher.teacher_uid;
      } else if (params.group.assigned_teacher_uid !== undefined) {
        payload.assigned_teacher_uid = deleteField();
      }
    } else {
      if (params.group.assigned_teacher_id !== undefined) payload.assigned_teacher_id = deleteField();
      if (params.group.assigned_teacher_uid !== undefined) payload.assigned_teacher_uid = deleteField();
      if (params.group.assigned_teacher_name !== undefined) payload.assigned_teacher_name = deleteField();
    }
  }
  if (cleanDuration !== undefined) {
    payload.duration_minutes = cleanDuration;
  }

  if (!alertsEnabled || params.group.alerts_enabled === false) {
    payload.alerts_enabled = alertsEnabled;
  }
  if (
    leadMinutes !== 30 ||
    (params.group.reminder_minutes_before !== undefined && params.group.reminder_minutes_before !== 30)
  ) {
    payload.reminder_minutes_before = leadMinutes;
  }
  if (cleanNotes) {
    payload.notes = cleanNotes;
  } else if (params.group.notes !== undefined) {
    payload.notes = deleteField();
  }
  if (params.listing) {
    payload.listing_id = params.listing.id;
    payload.listing_title = clampStr(params.listing.title, 160);
  } else if (params.group.listing_id !== undefined || params.group.listing_title !== undefined) {
    payload.listing_id = deleteField();
    payload.listing_title = deleteField();
  }
  if (hasValidNextSession && params.next_session_at) {
    payload.next_session_at = Timestamp.fromDate(params.next_session_at);
    const utcIso = toUtcIsoString(params.next_session_at);
    if (utcIso) payload.next_session_utc_iso = utcIso;
  } else {
    if (params.group.next_session_at !== undefined) {
      payload.next_session_at = deleteField();
    }
    if (params.group.next_session_utc_iso !== undefined) {
      payload.next_session_utc_iso = deleteField();
    }
  }

  const buildLegacyUpdatePayload = (): Record<string, unknown> => {
    const legacy: Record<string, unknown> = {
      title: clampUtf8Bytes(cleanTitle, 160) || 'Group',
      member_ids: memberIds,
      member_names: memberNames.map((n) => clampUtf8Bytes(n, 120) || 'Student'),
      working_days: workingDays.map((d) => clampUtf8Bytes(d, 40) || d).filter(Boolean),
      working_hours: clampUtf8Bytes(cleanHours, 160) || cleanHours,
      updated_at: serverTimestamp(),
    };
    if (params.listing) {
      legacy.listing_id = params.listing.id;
      legacy.listing_title = clampUtf8Bytes(params.listing.title, 160);
    } else if (params.group.listing_id !== undefined || params.group.listing_title !== undefined) {
      legacy.listing_id = deleteField();
      legacy.listing_title = deleteField();
    }
    const legacyNotes = encodeScheduleMetaIntoNotes(cleanNotes, {
      scheduledAt: hasValidNextSession ? params.next_session_at : null,
      alertsEnabled,
      reminderMinutesBefore: leadMinutes,
      maxTotalBytes: 2800,
    });
    const hadAnyNotesOrMeta =
      params.group.notes !== undefined ||
      params.group.next_session_at !== undefined ||
      params.group.alerts_enabled === false ||
      (params.group.reminder_minutes_before !== undefined &&
        params.group.reminder_minutes_before !== 30);
    if (legacyNotes) {
      legacy.notes = legacyNotes;
    } else if (hadAnyNotesOrMeta) {
      legacy.notes = deleteField();
    }
    return legacy;
  };

  try {
    try {
      await updateDoc(doc(db, 'course_groups', params.group.id), payload);
    } catch (innerError) {
      if (!isPermissionDeniedError(innerError)) {
        throw innerError;
      }
      await updateDoc(doc(db, 'course_groups', params.group.id), buildLegacyUpdatePayload());
    }

    const existingInviteCode = normalizeGroupInviteCode(params.group.inviteCode);
    if (existingInviteCode) {
      try {
        const inviteRef = doc(db, 'group_invites', existingInviteCode);
        const inviteSnap = await getDoc(inviteRef);
        const resolvedTeacherUid =
          params.assignedTeacher !== undefined
            ? params.assignedTeacher?.teacher_uid
            : params.group.assigned_teacher_uid;
        const resolvedTeacherName =
          params.assignedTeacher !== undefined
            ? params.assignedTeacher?.teacher_name
            : params.group.assigned_teacher_name;
        const resolvedListing =
          params.listing !== undefined
            ? params.listing
            : params.group.listing_id
            ? await resolveListingPricingForInvite(null, params.group.listing_id)
            : null;
        const invitePayload = buildGroupInvitePreviewPayload({
          code: existingInviteCode,
          groupId: params.group.id,
          providerId: params.group.provider_id,
          providerName: ensureMinName(params.provider.full_name, params.group.provider_name || 'Provider'),
          teacherUid: resolvedTeacherUid,
          teacherName: resolvedTeacherName,
          title: cleanTitle,
          listing: resolvedListing,
          listingId: params.listing ? params.listing.id : undefined,
          listingTitle: params.listing ? params.listing.title : undefined,
          workingDays,
          workingHours: cleanHours,
          nextSessionAt: hasValidNextSession ? params.next_session_at : null,
          durationMinutes: cleanDuration,
          isActive: params.group.isInviteActive !== false,
          usesCount: params.group.inviteUsesCount ?? 0,
        });
        if (inviteSnap.exists()) {
          const prevInvite = inviteSnap.data();
          const updatePatch: Record<string, unknown> = {
            ...invitePayload,
            updatedAt: serverTimestamp(),
          };
          if (!resolvedTeacherUid && prevInvite?.teacherUid !== undefined) {
            updatePatch.teacherUid = deleteField();
          }
          if (!resolvedTeacherName && prevInvite?.teacherName !== undefined) {
            updatePatch.teacherName = deleteField();
          }
          if (!resolvedListing) {
            if (prevInvite?.listingId !== undefined) updatePatch.listingId = deleteField();
            if (prevInvite?.listingTitle !== undefined) updatePatch.listingTitle = deleteField();
            if (prevInvite?.price !== undefined) updatePatch.price = deleteField();
            if (prevInvite?.currency !== undefined) updatePatch.currency = deleteField();
            if (prevInvite?.pricingModel !== undefined) updatePatch.pricingModel = deleteField();
          }
          await updateDoc(inviteRef, updatePatch);
        } else {
          await setDoc(inviteRef, {
            ...invitePayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-fatal if invite preview sync fails
      }
    }

    const prevSet = new Set(params.group.member_ids);
    const nextSet = new Set(memberIds);
    const addedIds = memberIds.filter((id) => !prevSet.has(id));
    const removedIds = params.group.member_ids.filter((id) => !nextSet.has(id));
    const keptIds = memberIds.filter((id) => prevSet.has(id));

    const providerName = ensureMinName(params.provider.full_name, 'Provider');
    const nextSessionInfo =
      hasValidNextSession && params.next_session_at
        ? ` — الموعد القادم: ${formatDateTime(params.next_session_at, 'ar')}`
        : '';

    const groupUpdateRecipients: BulkRelationshipNotifRecipient[] = [];

    if (alertsEnabled) {
      addedIds.forEach((uid) => {
        groupUpdateRecipients.push({
          recipientId: uid,
          type: 'group_added',
          title: `تمت إضافتك إلى مجموعة: ${cleanTitle}`,
          body: `${providerName} أضافك للمجموعة (${workingDays.join('، ')} · ${cleanHours}${nextSessionInfo}).`,
          targetSection: 'classroom',
          relatedId: params.group.id,
        });
      });

      if (params.notifyMembers !== false) {
        keptIds.forEach((uid) => {
          groupUpdateRecipients.push({
            recipientId: uid,
            type: 'class_reminder',
            title: `تحديث موعد/تفاصيل المجموعة: ${cleanTitle}`,
            body: `حدّث ${providerName} جدول المجموعة: ${workingDays.join('، ')} · ${cleanHours}${nextSessionInfo}.`,
            targetSection: 'classroom',
            relatedId: params.group.id,
          });
        });
      }
    }

    removedIds.forEach((uid) => {
      groupUpdateRecipients.push({
        recipientId: uid,
        type: 'general',
        title: `تحديث عضوية المجموعة: ${cleanTitle}`,
        body: `تمت إزالتك من قائمة أعضاء مجموعة "${cleanTitle}" بواسطة ${providerName}.`,
        targetSection: 'classroom',
        relatedId: params.group.id,
      });
    });

    if (
      params.assignedTeacher?.teacher_uid &&
      params.assignedTeacher.teacher_uid !== params.provider.uid &&
      params.assignedTeacher.teacher_uid !== params.group.assigned_teacher_uid
    ) {
      groupUpdateRecipients.push({
        recipientId: params.assignedTeacher.teacher_uid,
        type: 'group_added',
        title: `تعيين مجموعة: ${cleanTitle}`,
        body: `أسندت إليك ${providerName} مجموعة «${cleanTitle}» (${memberIds.length} طلاب · ${workingDays.join('، ')}).`,
        targetSection: 'classroom',
        relatedId: params.group.id,
      });
    }

    if (groupUpdateRecipients.length > 0) {
      await dispatchBulkRelationshipNotifications({
        sourceType: 'course_group',
        sourceId: params.group.id,
        senderId: params.provider.uid,
        senderName: providerName,
        recipients: groupUpdateRecipients,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendCourseGroupAlertNow(params: {
  group: CourseGroup;
  sender: UserProfile;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const senderName = ensureMinName(params.sender.full_name, 'Provider');
  const isAr = params.lang === 'ar';
  const nextStr = params.group.next_session_at
    ? formatDateTime(params.group.next_session_at, isAr ? 'ar' : 'en')
    : '';
  const body = isAr
    ? `تذكير من ${senderName} لمجموعة "${params.group.title}": ${formatScheduleDays(params.group.working_days, 'ar', '، ')} · ${params.group.working_hours}${nextStr ? ` — الموعد القادم: ${nextStr}` : ''}.`
    : `Reminder from ${senderName} for "${params.group.title}": ${formatScheduleDays(params.group.working_days, 'en', ', ')} · ${params.group.working_hours}${nextStr ? ` — Next session: ${nextStr}` : ''}.`;

  const targetUids = params.group.member_ids.filter((uid) => uid && uid !== params.sender.uid);
  if (targetUids.length === 0) return;
  await dispatchBulkRelationshipNotifications({
    sourceType: 'course_group',
    sourceId: params.group.id,
    senderId: params.sender.uid,
    senderName,
    recipients: targetUids.map((uid) => ({
      recipientId: uid,
      type: 'class_reminder',
      title: isAr ? `تنبيه مجموعة: ${params.group.title}` : `Group Reminder: ${params.group.title}`,
      body,
      targetSection: 'classroom',
      relatedId: params.group.id,
    })),
  });
}

export async function deleteCourseGroup(
  groupId: string,
  options?: { actorUid?: string; reason?: string; inviteCode?: string }
): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `course_groups/${groupId}`;
  try {
    const actorUid = options?.actorUid || auth.currentUser?.uid || '';
    if (!actorUid) {
      throw new Error('Authentication required to remove course group.');
    }
    let inviteCode = normalizeGroupInviteCode(options?.inviteCode);
    if (!inviteCode) {
      try {
        const snap = await getDoc(doc(db, 'course_groups', groupId));
        inviteCode = normalizeGroupInviteCode(
          snap.exists() ? String(snap.data()?.inviteCode || '') : null
        );
      } catch {
        inviteCode = null;
      }
    }
    const cleanReason = options?.reason ? clampStr(options.reason.trim(), 600) : '';
    const patch: Record<string, unknown> = {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    };
    if (cleanReason) {
      patch.delete_reason = cleanReason;
    }
    await updateDoc(doc(db, 'course_groups', groupId), patch);
    if (inviteCode) {
      try {
        await updateDoc(doc(db, 'group_invites', inviteCode), {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if invite preview does not exist
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export type CourseGroupRecord = CourseGroup;

export async function lookupUserByUsername(rawUsername: string): Promise<{
  uid: string;
  full_name: string;
  username?: string;
  role?: UserRole;
} | null> {
  const clean = normalizeUsername(rawUsername);
  if (!isValidUsernameFormat(clean)) {
    throw new Error(
      'اسم المستخدم غير صالح (3–30 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو . بدون مسافات). / Invalid @username format.'
    );
  }
  const snap = await getDoc(doc(db, 'usernames', clean));
  if (!snap.exists()) return null;
  const uid = String(snap.data()?.uid || '');
  if (!uid) return null;
  const publicUser = await fetchPublicUserProfile(uid);
  if (!publicUser || publicUser.is_deleted) return null;
  if (publicUser.username && normalizeUsername(publicUser.username) !== clean) {
    return null;
  }
  return {
    uid: publicUser.uid,
    full_name: publicUser.full_name,
    username: publicUser.username || clean,
    role: publicUser.role,
  };
}

export interface UsernameLookupResult {
  uid: string;
  full_name: string;
  username?: string;
  role?: UserRole;
}

export async function lookupUsersByUsernamesBatch(rawInput: string): Promise<{
  found: UsernameLookupResult[];
  notFound: string[];
  invalid: string[];
}> {
  const tokens = rawInput
    .split(/[\s,;،\n\r]+/)
    .map((t) => normalizeUsername(t))
    .filter(Boolean);

  const uniqueTokens = Array.from(new Set(tokens));
  const validTokens: string[] = [];
  const invalid: string[] = [];

  for (const token of uniqueTokens) {
    if (isValidUsernameFormat(token)) {
      validTokens.push(token);
    } else {
      invalid.push(token);
    }
  }

  const foundMap = new Map<string, UsernameLookupResult>();
  const notFound: string[] = [];

  for (let i = 0; i < validTokens.length; i += 20) {
    const chunk = validTokens.slice(i, i + 20);
    const results = await Promise.all(
      chunk.map(async (uname) => {
        try {
          const snap = await getDoc(doc(db, 'usernames', uname));
          if (!snap.exists()) return { uname, user: null };
          const uid = String(snap.data()?.uid || '');
          if (!uid) return { uname, user: null };
          const publicUser = await fetchPublicUserProfile(uid);
          if (!publicUser || publicUser.is_deleted) return { uname, user: null };
          if (publicUser.username && normalizeUsername(publicUser.username) !== uname) {
            return { uname, user: null };
          }
          return {
            uname,
            user: {
              uid: publicUser.uid,
              full_name: publicUser.full_name,
              username: publicUser.username || uname,
              role: publicUser.role,
            } as UsernameLookupResult,
          };
        } catch {
          return { uname, user: null };
        }
      })
    );
    for (const res of results) {
      if (res.user) {
        if (!foundMap.has(res.user.uid)) {
          foundMap.set(res.user.uid, res.user);
        }
      } else {
        notFound.push(res.uname);
      }
    }
  }

  return {
    found: Array.from(foundMap.values()),
    notFound,
    invalid,
  };
}

export async function sha256EmailHash(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('Secure WebCrypto SHA-256 is unavailable in this environment.');
}

export async function syncUserEmailLookup(uid: string, email?: string | null): Promise<void> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!uid || !cleanEmail || !cleanEmail.includes('@')) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) return;
  try {
    const emailHash = await sha256EmailHash(cleanEmail);
    if (!/^[a-f0-9]{64}$/.test(emailHash)) return;
    const lookupRef = doc(db, 'email_lookup', emailHash);
    try {
      const existingSnap = await getDoc(lookupRef);
      if (existingSnap.exists()) {
        return;
      }
    } catch {
      // Non-academies receive permission-denied on non-existent docs; proceed to create if missing.
    }
    await setDoc(lookupRef, {
      uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not sync email lookup index:', error);
  }
}

export async function lookupUserByEmail(rawEmail: string): Promise<{
  uid: string;
  full_name: string;
  username?: string;
  role?: UserRole;
  emailHash: string;
} | null> {
  await ensureFreshVerifiedToken();
  const cleanEmail = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('صيغة البريد الإلكتروني غير صالحة. / Invalid email address format.');
  }
  const emailHash = await sha256EmailHash(cleanEmail);
  const snap = await getDoc(doc(db, 'email_lookup', emailHash));
  if (!snap.exists()) return null;
  const uid = String(snap.data()?.uid || '');
  if (!uid) return null;
  const publicUser = await fetchPublicUserProfile(uid);
  if (!publicUser || publicUser.is_deleted) return null;
  return {
    uid: publicUser.uid,
    full_name: publicUser.full_name,
    username: publicUser.username,
    role: publicUser.role,
    emailHash,
  };
}

export interface ResolvedTeacherIdentifierResult {
  kind: 'empty' | 'email' | 'username' | 'uid';
  normalizedInput: string;
  emailHash?: string;
  user: {
    uid: string;
    full_name: string;
    username?: string;
    role?: UserRole;
  } | null;
}

export async function resolveTeacherAccountIdentifier(
  rawIdentifier: string
): Promise<ResolvedTeacherIdentifierResult> {
  await ensureFreshVerifiedToken();
  const classified = classifyTeacherIdentifierInput(rawIdentifier);
  if (classified.kind === 'empty') {
    return { kind: 'empty', normalizedInput: '', user: null };
  }
  if (classified.kind === 'invalid') {
    throw new Error(
      'المعرّف غير صالح. أدخل البريد الإلكتروني أو @username أو معرّف المستخدم (UID). / Invalid identifier. Enter an email, @username, or user ID (UID).'
    );
  }
  if (classified.kind === 'email') {
    const found = await lookupUserByEmail(classified.normalized);
    const emailHash = found?.emailHash || (await sha256EmailHash(classified.normalized));
    return {
      kind: 'email',
      normalizedInput: classified.normalized,
      emailHash,
      user: found
        ? {
            uid: found.uid,
            full_name: found.full_name,
            username: found.username,
            role: found.role,
          }
        : null,
    };
  }
  if (classified.kind === 'username') {
    const foundByUsername = await lookupUserByUsername(classified.normalized);
    if (foundByUsername) {
      return {
        kind: 'username',
        normalizedInput: classified.normalized,
        user: foundByUsername,
      };
    }
    if (!rawIdentifier.trim().startsWith('@') && classified.normalized.length >= 20) {
      const publicUser = await fetchPublicUserProfile(rawIdentifier.trim());
      if (publicUser && !publicUser.is_deleted) {
        return {
          kind: 'uid',
          normalizedInput: publicUser.uid,
          user: {
            uid: publicUser.uid,
            full_name: publicUser.full_name,
            username: publicUser.username,
            role: publicUser.role,
          },
        };
      }
    }
    return {
      kind: 'username',
      normalizedInput: classified.normalized,
      user: null,
    };
  }
  const publicUser = await fetchPublicUserProfile(classified.normalized);
  return {
    kind: 'uid',
    normalizedInput: classified.normalized,
    user:
      publicUser && !publicUser.is_deleted
        ? {
            uid: publicUser.uid,
            full_name: publicUser.full_name,
            username: publicUser.username,
            role: publicUser.role,
          }
        : null,
  };
}

export const DIRECTORY_PROVIDERS_PAGE_SIZE = 20;
export const DIRECTORY_PROVIDERS_CACHE_TTL_MS = 90_000;

let directoryProvidersFirstPageCache: {
  fetchedAt: number;
  result: PaginatedQueryResult<UserProfile>;
} | null = null;

const directoryProvidersPageCache = createTtlMemoryCache<PaginatedQueryResult<UserProfile>>({
  ttlMs: DIRECTORY_PROVIDERS_CACHE_TTL_MS,
  maxEntries: 50,
});

export function clearDirectoryProvidersCache(): void {
  directoryProvidersFirstPageCache = null;
  directoryProvidersPageCache.clear();
}

function mapDirectoryProviderDoc(
  id: string,
  data: Record<string, unknown>
): UserProfile {
  return {
    uid: String(data.uid || id),
    role: (data.role || 'instructor') as UserRole,
    full_name: String(data.full_name || data.displayName || ''),
    displayName: data.displayName ? String(data.displayName) : undefined,
    username: data.username ? String(data.username) : undefined,
    usernameNormalized: data.usernameNormalized ? String(data.usernameNormalized) : undefined,
    avatar_url: data.avatar_url ? String(data.avatar_url) : undefined,
    country: String(data.country || ''),
    city: String(data.city || ''),
    timezone: String(data.timezone || ''),
    is_verified: Boolean(data.is_verified),
    rating_avg:
      typeof data.rating_avg === 'number' && Number.isFinite(data.rating_avg)
        ? data.rating_avg
        : undefined,
    rating_count:
      typeof data.rating_count === 'number' && Number.isFinite(data.rating_count)
        ? data.rating_count
        : undefined,
    disclaimer_accepted: Boolean(data.disclaimer_accepted),
    profile_setup_status: parseProfileSetupStatus(data.profile_setup_status),
    subscription_status: (data.subscription_status || 'none') as UserProfile['subscription_status'],
    subscription_plan: (data.subscription_plan || 'none') as UserProfile['subscription_plan'],
    is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export async function fetchDirectoryProvidersPage(params?: {
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
  bypassCache?: boolean;
}): Promise<PaginatedQueryResult<UserProfile>> {
  const pageSize = Math.max(1, Math.min(50, params?.pageSize ?? DIRECTORY_PROVIDERS_PAGE_SIZE));
  const isFirstPage = !params?.cursor;

  if (
    isFirstPage &&
    !params?.bypassCache &&
    pageSize === DIRECTORY_PROVIDERS_PAGE_SIZE &&
    directoryProvidersFirstPageCache &&
    Date.now() - directoryProvidersFirstPageCache.fetchedAt < DIRECTORY_PROVIDERS_CACHE_TTL_MS
  ) {
    return directoryProvidersFirstPageCache.result;
  }

  try {
    const constraints = [
      where('role', 'in', ['instructor', 'academy']),
      orderBy('created_at', 'desc'),
      ...(params?.cursor ? [startAfter(params.cursor)] : []),
      limit(pageSize),
    ];
    const dirQuery = query(collection(db, 'users'), ...constraints);
    const cacheKey = `${pageSize}:${params?.cursor?.id || 'first'}`;
    const res = await readQueryCacheFirst({
      key: cacheKey,
      memCache: directoryProvidersPageCache,
      getFromCache: () => getDocsFromCache(dirQuery),
      getFromServer: () => getDocs(dirQuery),
      bypassCache: params?.bypassCache,
      mapSnap: (snap) => ({
        items: snap.docs
          .map((d) => mapDirectoryProviderDoc(d.id, d.data() as Record<string, unknown>))
          .filter((u) => !u.is_deleted),
        lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
        hasMore: snap.docs.length >= pageSize,
      }),
    });

    if (isFirstPage && pageSize === DIRECTORY_PROVIDERS_PAGE_SIZE) {
      directoryProvidersFirstPageCache = {
        fetchedAt: Date.now(),
        result: res.value,
      };
    }

    return res.value;
  } catch {
    return { items: [], lastDoc: null, hasMore: false };
  }
}

export async function fetchDirectoryProviders(): Promise<UserProfile[]> {
  const page = await fetchDirectoryProvidersPage({
    pageSize: DIRECTORY_PROVIDERS_PAGE_SIZE,
  });
  return page.items;
}

export async function createMeetingRoom(params: {
  sender: UserProfile;
  title: string;
  target_type: MeetingRoomTargetType;
  recipient_ids: string[];
  recipient_names: string[];
  meetingUrl: string;
  group?: CourseGroup | null;
  scheduled_at?: Date | null;
  duration_minutes?: number;
  alerts_enabled?: boolean;
  reminder_minutes_before?: number;
  notes?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();

  const cleanTitle = clampStr(params.title, 160);
  if (cleanTitle.length < 2) {
    throw new Error('يرجى إدخال عنوان مكان الاجتماع (حرفان على الأقل). / Please enter a meeting title.');
  }

  // Deduplicate recipients and exclude self
  const uniqueMap = new Map<string, string>();
  params.recipient_ids.forEach((rawId, idx) => {
    const uid = String(rawId || '').trim();
    if (!uid || uid === params.sender.uid) return;
    if (!uniqueMap.has(uid)) {
      uniqueMap.set(uid, ensureMinName(params.recipient_names[idx] || 'User', 'User'));
    }
  });

  const finalIds = Array.from(uniqueMap.keys());
  const finalNames = Array.from(uniqueMap.values());

  if (finalIds.length < 1) {
    throw new Error(
      'يرجى اختيار مستلم واحد على الأقل (غير حسابك). / Please select at least one recipient.'
    );
  }
  const resolvedTargetType: MeetingRoomTargetType =
    finalIds.length > 1 ? 'group' : params.target_type;

  const roomId = generateDocId('mtg');
  const roomPath = `meeting_rooms/${roomId}`;
  const { encrypted_url, iv, vault_key } = await encryptMeetingRoomUrl(
    params.meetingUrl,
    roomId,
    params.sender.uid
  );

  const alertsEnabled = params.alerts_enabled !== false;
  const leadMinutes = Math.max(0, Math.min(10080, Math.round(Number(params.reminder_minutes_before ?? 30))));
  const cleanDuration = Math.max(15, Math.min(480, Math.round(Number(params.duration_minutes ?? 60))));
  const hasValidSchedule = Boolean(params.scheduled_at && !Number.isNaN(params.scheduled_at.getTime()));

  const senderName = ensureMinName(params.sender.full_name, 'Sila edu User');
  const payload: Record<string, unknown> = {
    title: cleanTitle,
    sender_id: params.sender.uid,
    sender_name: senderName,
    target_type: resolvedTargetType,
    recipient_ids: finalIds,
    recipient_names: finalNames,
    has_link: true,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (cleanDuration !== 60 || hasValidSchedule) {
    payload.duration_minutes = cleanDuration;
  }
  if (!alertsEnabled) {
    payload.alerts_enabled = false;
  }
  if (leadMinutes !== 30) {
    payload.reminder_minutes_before = leadMinutes;
  }

  if (params.group) {
    payload.group_id = params.group.id;
    payload.group_title = clampStr(params.group.title, 160);
  }
  if (hasValidSchedule && params.scheduled_at) {
    payload.scheduled_at = Timestamp.fromDate(params.scheduled_at);
  }
  if (params.notes?.trim()) {
    payload.notes = assertMaxLength(
      params.notes,
      3000,
      'ملاحظات الاجتماع',
      'Meeting notes'
    );
  }

  const vaultPayload = {
    encrypted_url,
    iv,
    vault_key,
    sender_id: params.sender.uid,
    updated_at: serverTimestamp(),
  };

  const buildLegacyRoomPayload = (): Record<string, unknown> => {
    const legacy: Record<string, unknown> = {
      title: clampUtf8Bytes(cleanTitle, 160) || 'Meeting',
      sender_id: params.sender.uid,
      sender_name: clampUtf8Bytes(senderName, 120) || 'Sila edu User',
      target_type: resolvedTargetType,
      recipient_ids: finalIds,
      recipient_names: finalNames.map((n) => clampUtf8Bytes(n, 120) || 'User'),
      has_link: true,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (params.group) {
      legacy.group_id = params.group.id;
      legacy.group_title = clampUtf8Bytes(params.group.title, 160);
    }
    const legacyNotes = encodeScheduleMetaIntoNotes(params.notes || '', {
      scheduledAt: hasValidSchedule ? params.scheduled_at : null,
      durationMinutes: cleanDuration,
      alertsEnabled,
      reminderMinutesBefore: leadMinutes,
      maxTotalBytes: 2800,
    });
    if (legacyNotes) {
      legacy.notes = legacyNotes;
    }
    return legacy;
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'meeting_rooms', roomId), payload);
  batch.set(doc(db, 'meeting_rooms', roomId, 'vault', 'link'), vaultPayload);

  try {
    try {
      await batch.commit();
    } catch (innerError) {
      if (!isPermissionDeniedError(innerError)) {
        throw innerError;
      }
      const legacyBatch = writeBatch(db);
      legacyBatch.set(doc(db, 'meeting_rooms', roomId), buildLegacyRoomPayload());
      legacyBatch.set(doc(db, 'meeting_rooms', roomId, 'vault', 'link'), vaultPayload);
      await legacyBatch.commit();
    }
    void tryLogUserActivity(
      params.sender.uid,
      'meeting_room_created',
      `Created protected meeting room "${cleanTitle}" (${finalIds.length} recipient(s))`,
      { room_id: roomId }
    );

    if (alertsEnabled && finalIds.length > 0) {
      const scheduleSnippet =
        hasValidSchedule && params.scheduled_at
          ? ` — الموعد: ${formatDateTime(params.scheduled_at, 'ar')} (${cleanDuration} دقيقة)`
          : '';
      await dispatchBulkRelationshipNotifications({
        sourceType: 'meeting_room',
        sourceId: roomId,
        senderId: params.sender.uid,
        senderName,
        recipients: finalIds.map((recipientId) => ({
          recipientId,
          type: hasValidSchedule ? 'class_reminder' : 'general',
          title: `دعوة فصل / اجتماع جديدة: ${cleanTitle}`,
          body: `${senderName} أرسل لك رابط فصل محمي${scheduleSnippet} — اضغط «انضم» للدخول.`,
          targetSection: 'classroom',
          relatedId: roomId,
        })),
      });
    }

    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, roomPath);
  }
}

export async function updateMeetingRoom(params: {
  room: MeetingRoom;
  sender: UserProfile;
  title: string;
  target_type: MeetingRoomTargetType;
  recipient_ids: string[];
  recipient_names: string[];
  group?: CourseGroup | null;
  clearGroup?: boolean;
  scheduled_at?: Date | null;
  duration_minutes: number;
  alerts_enabled: boolean;
  reminder_minutes_before: number;
  notes?: string;
  newMeetingUrl?: string;
  notifyRecipients?: boolean;
}): Promise<void> {
  if (params.room.sender_id !== params.sender.uid) {
    throw new Error('فقط منشئ الفصل يمكنه تعديله. / Only the creator can update this room.');
  }
  await ensureFreshVerifiedToken();

  const cleanTitle = clampStr(params.title, 160);
  if (cleanTitle.length < 2) {
    throw new Error('يرجى إدخال عنوان مكان الاجتماع (حرفان على الأقل). / Please enter a meeting title.');
  }

  const uniqueMap = new Map<string, string>();
  params.recipient_ids.forEach((rawId, idx) => {
    const uid = String(rawId || '').trim();
    if (!uid || uid === params.sender.uid) return;
    if (!uniqueMap.has(uid)) {
      uniqueMap.set(uid, ensureMinName(params.recipient_names[idx] || 'User', 'User'));
    }
  });

  const finalIds = Array.from(uniqueMap.keys());
  const finalNames = Array.from(uniqueMap.values());
  if (finalIds.length < 1) {
    throw new Error('يرجى إبقاء مستلم واحد على الأقل. / Please keep at least one recipient.');
  }

  const resolvedTargetType: MeetingRoomTargetType =
    finalIds.length > 1 ? 'group' : params.target_type;
  const alertsEnabled = Boolean(params.alerts_enabled);
  const leadMinutes = Math.max(0, Math.min(10080, Math.round(Number(params.reminder_minutes_before ?? 30))));
  const cleanDuration = Math.max(15, Math.min(480, Math.round(Number(params.duration_minutes ?? 60))));
  const hasValidSchedule = Boolean(params.scheduled_at && !Number.isNaN(params.scheduled_at.getTime()));
  const cleanNotes = assertMaxLength(
    params.notes || '',
    3000,
    'ملاحظات الاجتماع',
    'Meeting notes'
  );

  const roomUpdates: Record<string, unknown> = {
    title: cleanTitle,
    target_type: resolvedTargetType,
    recipient_ids: finalIds,
    recipient_names: finalNames,
    updated_at: serverTimestamp(),
  };

  if (cleanDuration !== 60 || params.room.duration_minutes !== undefined) {
    roomUpdates.duration_minutes = cleanDuration;
  }
  if (!alertsEnabled || params.room.alerts_enabled === false) {
    roomUpdates.alerts_enabled = alertsEnabled;
  }
  if (
    leadMinutes !== 30 ||
    (params.room.reminder_minutes_before !== undefined && params.room.reminder_minutes_before !== 30)
  ) {
    roomUpdates.reminder_minutes_before = leadMinutes;
  }
  if (cleanNotes) {
    roomUpdates.notes = cleanNotes;
  } else if (params.room.notes !== undefined) {
    roomUpdates.notes = deleteField();
  }
  if (hasValidSchedule && params.scheduled_at) {
    roomUpdates.scheduled_at = Timestamp.fromDate(params.scheduled_at);
  } else if (params.room.scheduled_at !== undefined) {
    roomUpdates.scheduled_at = deleteField();
  }

  if (params.group) {
    roomUpdates.group_id = params.group.id;
    roomUpdates.group_title = clampStr(params.group.title, 160);
  } else if (params.clearGroup && (params.room.group_id !== undefined || params.room.group_title !== undefined)) {
    roomUpdates.group_id = deleteField();
    roomUpdates.group_title = deleteField();
  }

  const newUrlTrimmed = params.newMeetingUrl?.trim() || '';
  const encryptedNewVault = newUrlTrimmed
    ? await encryptMeetingRoomUrl(newUrlTrimmed, params.room.id, params.room.sender_id)
    : null;

  const batch = writeBatch(db);
  if (encryptedNewVault) {
    batch.set(doc(db, 'meeting_rooms', params.room.id, 'vault', 'link'), {
      encrypted_url: encryptedNewVault.encrypted_url,
      iv: encryptedNewVault.iv,
      vault_key: encryptedNewVault.vault_key,
      sender_id: params.room.sender_id,
      updated_at: serverTimestamp(),
    });
    roomUpdates.has_link = true;
  }

  batch.update(doc(db, 'meeting_rooms', params.room.id), roomUpdates);

  const buildLegacyRoomUpdates = (): Record<string, unknown> => {
    const legacy: Record<string, unknown> = {
      title: clampUtf8Bytes(cleanTitle, 160) || 'Meeting',
      target_type: resolvedTargetType,
      recipient_ids: finalIds,
      recipient_names: finalNames.map((n) => clampUtf8Bytes(n, 120) || 'User'),
      updated_at: serverTimestamp(),
    };
    if (encryptedNewVault) {
      legacy.has_link = true;
    }
    if (params.group) {
      legacy.group_id = params.group.id;
      legacy.group_title = clampUtf8Bytes(params.group.title, 160);
    } else if (
      params.clearGroup &&
      (params.room.group_id !== undefined || params.room.group_title !== undefined)
    ) {
      legacy.group_id = deleteField();
      legacy.group_title = deleteField();
    }
    const legacyNotes = encodeScheduleMetaIntoNotes(cleanNotes, {
      scheduledAt: hasValidSchedule ? params.scheduled_at : null,
      durationMinutes: cleanDuration,
      alertsEnabled,
      reminderMinutesBefore: leadMinutes,
      maxTotalBytes: 2800,
    });
    const hadAnyNotesOrMeta =
      params.room.notes !== undefined ||
      params.room.scheduled_at !== undefined ||
      params.room.duration_minutes !== undefined ||
      params.room.alerts_enabled === false ||
      (params.room.reminder_minutes_before !== undefined &&
        params.room.reminder_minutes_before !== 30);
    if (legacyNotes) {
      legacy.notes = legacyNotes;
    } else if (hadAnyNotesOrMeta) {
      legacy.notes = deleteField();
    }
    return legacy;
  };

  const roomPath = `meeting_rooms/${params.room.id}`;
  let activeRoomId = params.room.id;
  try {
    try {
      await batch.commit();
    } catch (innerError) {
      if (!isPermissionDeniedError(innerError)) {
        throw innerError;
      }
      try {
        const legacyBatch = writeBatch(db);
        if (encryptedNewVault) {
          legacyBatch.set(doc(db, 'meeting_rooms', params.room.id, 'vault', 'link'), {
            encrypted_url: encryptedNewVault.encrypted_url,
            iv: encryptedNewVault.iv,
            vault_key: encryptedNewVault.vault_key,
            sender_id: params.room.sender_id,
            updated_at: serverTimestamp(),
          });
        }
        legacyBatch.update(doc(db, 'meeting_rooms', params.room.id), buildLegacyRoomUpdates());
        await legacyBatch.commit();
      } catch (legacyUpdateErr) {
        if (!isPermissionDeniedError(legacyUpdateErr)) {
          throw legacyUpdateErr;
        }
        // Older live Firestore rules only allow updating has_link/updated_at on meeting_rooms.
        // Recreate with the updated members/schedule/link and remove the previous room doc.
        const resolvedUrl = newUrlTrimmed || (await unlockAndDecryptMeetingRoomLink(params.room));
        if (!resolvedUrl) {
          throw legacyUpdateErr;
        }
        const senderName = ensureMinName(params.sender.full_name, 'Sila edu User');
        const newRoomId = generateDocId('mtg');
        const { encrypted_url, iv, vault_key } = await encryptMeetingRoomUrl(
          resolvedUrl,
          newRoomId,
          params.sender.uid
        );
        const recreateBatch = writeBatch(db);
        const recreatePayload: Record<string, unknown> = {
          title: clampUtf8Bytes(cleanTitle, 160) || 'Meeting',
          sender_id: params.sender.uid,
          sender_name: clampUtf8Bytes(senderName, 120) || 'Sila edu User',
          target_type: resolvedTargetType,
          recipient_ids: finalIds,
          recipient_names: finalNames.map((n) => clampUtf8Bytes(n, 120) || 'User'),
          has_link: true,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        };
        if (params.group) {
          recreatePayload.group_id = params.group.id;
          recreatePayload.group_title = clampUtf8Bytes(params.group.title, 160);
        } else if (!params.clearGroup && params.room.group_id) {
          recreatePayload.group_id = params.room.group_id;
          if (params.room.group_title) {
            recreatePayload.group_title = clampUtf8Bytes(params.room.group_title, 160);
          }
        }
        const recreatedNotes = encodeScheduleMetaIntoNotes(cleanNotes, {
          scheduledAt: hasValidSchedule ? params.scheduled_at : null,
          durationMinutes: cleanDuration,
          alertsEnabled,
          reminderMinutesBefore: leadMinutes,
          maxTotalBytes: 2800,
        });
        if (recreatedNotes) {
          recreatePayload.notes = recreatedNotes;
        }
        recreateBatch.set(doc(db, 'meeting_rooms', newRoomId), recreatePayload);
        recreateBatch.set(doc(db, 'meeting_rooms', newRoomId, 'vault', 'link'), {
          encrypted_url,
          iv,
          vault_key,
          sender_id: params.sender.uid,
          updated_at: serverTimestamp(),
        });
        await recreateBatch.commit();
        activeRoomId = newRoomId;
        try {
          await updateDoc(doc(db, 'meeting_rooms', params.room.id), {
            is_deleted: true,
            deleted_at: serverTimestamp(),
            deleted_by: params.sender.uid,
            delete_reason: 'Migrated to updated meeting room record',
            updated_at: serverTimestamp(),
          });
        } catch (cleanupErr) {
          console.warn('Old meeting room cleanup skipped after migration:', cleanupErr);
        }
      }
    }

    const prevSet = new Set(params.room.recipient_ids);
    const nextSet = new Set(finalIds);
    const addedIds = finalIds.filter((id) => !prevSet.has(id));
    const removedIds = params.room.recipient_ids.filter((id) => !nextSet.has(id));
    const keptIds = finalIds.filter((id) => prevSet.has(id));

    const senderName = ensureMinName(params.sender.full_name, 'Sila edu User');
    const scheduleSnippet =
      hasValidSchedule && params.scheduled_at
        ? ` — الموعد: ${formatDateTime(params.scheduled_at, 'ar')} (${cleanDuration} دقيقة)`
        : '';

    const roomUpdateRecipients: BulkRelationshipNotifRecipient[] = [];

    if (alertsEnabled) {
      addedIds.forEach((uid) => {
        roomUpdateRecipients.push({
          recipientId: uid,
          type: 'class_reminder',
          title: `تمت إضافتك إلى فصل / اجتماع: ${cleanTitle}`,
          body: `${senderName} أضافك إلى "${cleanTitle}"${scheduleSnippet}.`,
          targetSection: 'classroom',
          relatedId: activeRoomId,
        });
      });

      if (params.notifyRecipients !== false) {
        keptIds.forEach((uid) => {
          roomUpdateRecipients.push({
            recipientId: uid,
            type: 'class_reminder',
            title: `تحديث موعد / تفاصيل الفصل: ${cleanTitle}`,
            body: `حدّث ${senderName} بيانات "${cleanTitle}"${scheduleSnippet}.`,
            targetSection: 'classroom',
            relatedId: activeRoomId,
          });
        });
      }
    }

    removedIds.forEach((uid) => {
      roomUpdateRecipients.push({
        recipientId: uid,
        type: 'general',
        title: `تحديث قائمة الفصل: ${cleanTitle}`,
        body: `تمت إزالتك من قائمة المشاركين في "${cleanTitle}".`,
        targetSection: 'classroom',
        relatedId: activeRoomId,
      });
    });

    if (roomUpdateRecipients.length > 0) {
      await dispatchBulkRelationshipNotifications({
        sourceType: 'meeting_room',
        sourceId: activeRoomId,
        previousRoomId: activeRoomId !== params.room.id ? params.room.id : undefined,
        senderId: params.sender.uid,
        senderName,
        recipients: roomUpdateRecipients,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, roomPath);
  }
}

export async function sendMeetingRoomAlertNow(params: {
  room: MeetingRoom;
  sender: UserProfile;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const senderName = ensureMinName(params.sender.full_name, 'Sila edu User');
  const isAr = params.lang === 'ar';
  const scheduleStr = params.room.scheduled_at
    ? formatDateTime(params.room.scheduled_at, isAr ? 'ar' : 'en')
    : '';
  const body = isAr
    ? `تذكير من ${senderName} بخصوص "${params.room.title}"${scheduleStr ? ` — الموعد: ${scheduleStr}` : ''}. اضغط «انضم» عند البدء.`
    : `Reminder from ${senderName} for "${params.room.title}"${scheduleStr ? ` — Scheduled: ${scheduleStr}` : ''}. Click Join when starting.`;

  const targetUids = params.room.recipient_ids.filter((uid) => uid && uid !== params.sender.uid);
  if (targetUids.length === 0) return;
  await dispatchBulkRelationshipNotifications({
    sourceType: 'meeting_room',
    sourceId: params.room.id,
    senderId: params.sender.uid,
    senderName,
    recipients: targetUids.map((uid) => ({
      recipientId: uid,
      type: 'class_reminder',
      title: isAr ? `تنبيه فصل: ${params.room.title}` : `Class Reminder: ${params.room.title}`,
      body,
      targetSection: 'classroom',
      relatedId: params.room.id,
    })),
  });
}

export async function updateMeetingRoomLink(
  room: MeetingRoom,
  senderUid: string,
  rawUrl: string
): Promise<void> {
  if (room.sender_id !== senderUid) {
    throw new Error('فقط منشئ الاجتماع يمكنه تعديل الرابط. / Only the sender can update the link.');
  }
  await ensureFreshVerifiedToken();

  const validation = validateMeetingUrl(rawUrl);
  if (!validation.valid) {
    throw new Error(validation.errorAr || validation.errorEn || 'Invalid meeting link.');
  }

  const { encrypted_url, iv, vault_key } = await encryptMeetingRoomUrl(
    validation.normalizedUrl,
    room.id,
    room.sender_id
  );
  const path = `meeting_rooms/${room.id}/vault/link`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'meeting_rooms', room.id, 'vault', 'link'), {
    encrypted_url,
    iv,
    vault_key,
    sender_id: room.sender_id,
    updated_at: serverTimestamp(),
  });
  batch.update(doc(db, 'meeting_rooms', room.id), {
    has_link: true,
    updated_at: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMeetingRoom(
  roomId: string,
  options?: { actorUid?: string; reason?: string }
): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `meeting_rooms/${roomId}`;
  try {
    const actorUid = options?.actorUid || auth.currentUser?.uid || '';
    if (!actorUid) {
      throw new Error('Authentication required to remove meeting room.');
    }
    const cleanReason = options?.reason ? clampStr(options.reason.trim(), 600) : '';
    const patch: Record<string, unknown> = {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    };
    if (cleanReason) {
      patch.delete_reason = cleanReason;
    }
    await updateDoc(doc(db, 'meeting_rooms', roomId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function unlockAndDecryptMeetingRoomLink(room: MeetingRoom): Promise<string | null> {
  await ensureFreshVerifiedToken();
  const path = `meeting_rooms/${room.id}/vault/link`;
  try {
    const snap = await getDoc(doc(db, 'meeting_rooms', room.id, 'vault', 'link'));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      encrypted_url: string;
      iv: string;
      sender_id: string;
      vault_key?: string;
    };
    return decryptMeetingRoomUrl(data.encrypted_url, data.iv, room.id, data.sender_id, data.vault_key);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertMarketplaceRating(params: {
  targetType: MarketplaceRatingTargetType;
  providerId: string;
  listingId?: string;
  listingTitle?: string;
  enrollmentId?: string;
  rater: UserProfile;
  stars: number;
  comment?: string;
}): Promise<string> {
  if (params.providerId === params.rater.uid) {
    throw new Error('لا يمكنك تقييم حسابك أو إعلانك الشخصي. / You cannot rate your own profile or listing.');
  }
  if (params.targetType === 'listing' && !params.listingId) {
    throw new Error('معرّف الإعلان مطلوب للتقييم. / Listing ID is required.');
  }

  await ensureFreshVerifiedToken();

  const ratingId =
    params.targetType === 'listing'
      ? `lst_${params.listingId}_${params.rater.uid}`
      : `prov_${params.providerId}_${params.rater.uid}`;

  const cleanStars = Math.max(1, Math.min(5, Math.round(Number(params.stars) || 5)));
  const rawName = clampStr(params.rater.full_name || 'User', 120);
  const raterName = rawName.length >= 2 ? rawName : `${rawName || 'Sila edu'} User`;
  const cleanComment = assertMaxLength(
    params.comment || '',
    3000,
    'تعليق التقييم',
    'Rating comment'
  );
  const ratingRef = doc(db, 'marketplace_ratings', ratingId);
  const path = `marketplace_ratings/${ratingId}`;

  try {
    const existingSnap = await getDoc(ratingRef);
    const shortListing = shortListingTitle(params.listingTitle, 'Listing');
    if (existingSnap.exists()) {
      await updateDoc(ratingRef, {
        stars: cleanStars,
        comment: cleanComment,
        rater_name: raterName,
        updated_at: serverTimestamp(),
      });
    } else {
      let resolvedEnrollmentId = params.enrollmentId?.trim() || '';
      if (!resolvedEnrollmentId) {
        const studentEnrSnap = await getDocs(
          query(
            collection(db, 'classes_enrollments'),
            where('student_id', '==', params.rater.uid)
          )
        );
        const studentEnrollments: ClassEnrollment[] = studentEnrSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            listing_id: String(data.listing_id || ''),
            listing_title: String(data.listing_title || ''),
            student_id: String(data.student_id || ''),
            student_name: String(data.student_name || ''),
            provider_id: String(data.provider_id || ''),
            provider_name: String(data.provider_name || ''),
            scheduled_time: toDate(data.scheduled_time),
            duration_minutes: Number(data.duration_minutes || 60),
            payment_status: (data.payment_status || 'pending_approval') as ClassEnrollment['payment_status'],
            attendance_status: (data.attendance_status || 'scheduled') as ClassEnrollment['attendance_status'],
            has_meeting_link: Boolean(data.has_meeting_link),
            created_at: toDate(data.created_at),
            updated_at: toDate(data.updated_at),
          };
        });
        const matched = findQualifyingEnrollmentForRating({
          enrollments: studentEnrollments,
          raterUid: params.rater.uid,
          providerId: params.providerId,
          targetType: params.targetType,
          listingId: params.listingId,
        });
        resolvedEnrollmentId = matched?.id || '';
      }
      if (!resolvedEnrollmentId) {
        throw new Error(
          'يمكن التقييم فقط بعد التسجيل والموافقة وحضور أو إتمام حصة واحدة على الأقل. / Ratings require an approved enrollment where you have attended or completed at least one session.'
        );
      }

      const payload: Record<string, unknown> = {
        target_type: params.targetType,
        provider_id: params.providerId,
        rater_id: params.rater.uid,
        rater_name: raterName,
        enrollment_id: resolvedEnrollmentId,
        stars: cleanStars,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (params.targetType === 'listing' && params.listingId) {
        payload.listing_id = params.listingId;
      }
      if (cleanComment) {
        payload.comment = cleanComment;
      }
      await setDoc(ratingRef, payload);

      void logUserActivity(
        params.rater.uid,
        'marketplace_rating_submitted',
        `Rated ${params.targetType} (${cleanStars}★)`,
        {
          rating_id: ratingId,
          target_type: params.targetType,
          provider_id: params.providerId,
          stars: cleanStars,
        }
      );
    }

    return ratingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMarketplaceRating(
  ratingId: string,
  adminAudit?: { adminUid: string; reason: string }
): Promise<void> {
  await ensureFreshVerifiedToken();
  const path = `marketplace_ratings/${ratingId}`;
  try {
    let resolvedAdminUid = '';
    let cleanAuditReason = '';
    if (adminAudit) {
      resolvedAdminUid = await resolveAuthenticatedAdminUid(adminAudit.adminUid);
      const reasonCheck = validateAdminActionReason(adminAudit.reason);
      if (!reasonCheck.valid) {
        throw new Error(reasonCheck.errorEn || 'Valid audit reason is required.');
      }
      cleanAuditReason = reasonCheck.cleanReason;
    }
    const ratingRef = doc(db, 'marketplace_ratings', ratingId);
    const snap = adminAudit ? await getDoc(ratingRef).catch(() => null) : null;
    const beforeData = snap && snap.exists() ? snap.data() : {};
    await deleteDoc(ratingRef);
    if (adminAudit) {
      await writeAdminAuditLog({
        adminUid: resolvedAdminUid,
        actionType: 'marketplace_rating_deleted',
        targetUserId: String(beforeData?.provider_id || beforeData?.rater_id || 'unknown'),
        targetCollection: 'marketplace_ratings',
        targetDocId: ratingId,
        reason: cleanAuditReason,
        summary: `Deleted marketplace rating (${ratingId})`,
        sharedPartyPreserved: true,
        beforeSnapshot: {
          rater_id: String(beforeData?.rater_id || ''),
          provider_id: String(beforeData?.provider_id || ''),
          stars: Number(beforeData?.stars ?? 0),
        },
        afterSnapshot: { deleted: true },
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveNotificationDeviceState(params: {
  uid: string;
  deviceId: string;
  platform: 'web' | 'pwa' | 'android';
  permissionStatus: NotificationPermState;
  backgroundEnabled: boolean;
  fcmToken?: string;
}): Promise<void> {
  if (!params.uid || !params.deviceId) return;
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !auth.currentUser.emailVerified) {
    return;
  }
  try {
    const cleanPayload = buildNotificationDeviceCloudPayload(params);
    if (!cleanPayload) return;
    await setDoc(
      doc(db, 'users', params.uid, 'notification_devices', cleanPayload.device_id),
      {
        ...cleanPayload,
        updated_at: serverTimestamp(),
      },
      {
        merge: true,
      }
    );
  } catch {
    // Non-blocking: FCM and standard background sync continue even if device sync fails transiently
  }
}

// ============================================================================
// Phase 3: Single-User Data Inspection, Soft Delete, Recovery & Audit Trail
// ============================================================================

export interface AdminUserInspectionResult {
  targetUid: string;
  user: UserProfile | null;
  privateInfo: {
    email: string;
    phone: string;
    username?: string;
    recovery_code?: string;
  } | null;
  children: ChildProfile[];
  subscriptions: SubscriptionRecord[];
  listings: Listing[];
  chats: ChatThread[];
  enrollments: ClassEnrollment[];
  courseGroups: CourseGroup[];
  meetingRooms: MeetingRoom[];
  summary: SingleUserInspectionSummary;
}

export async function writeAdminAuditLog(params: {
  adminUid: string;
  actionType: AdminAuditActionType | string;
  targetUserId: string;
  targetCollection: string;
  targetDocId: string;
  reason: string;
  summary: string;
  sharedPartyPreserved: boolean;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
}): Promise<string> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(reasonCheck.errorEn || 'Action reason must be at least 3 characters.');
  }

  const logId = generateDocId('aud');
  const path = `admin_audit_logs/${logId}`;
  const cleanBefore = sanitizeAuditSnapshot(params.beforeSnapshot);
  const cleanAfter = sanitizeAuditSnapshot(params.afterSnapshot);

  const payload: Record<string, unknown> = {
    actor_uid: resolvedUid,
    action_type: clampStr(params.actionType, 120) || 'admin_action',
    target_user_id: clampStr(params.targetUserId, 128) || 'unknown',
    target_collection: clampStr(params.targetCollection, 120) || 'users',
    target_doc_id: clampStr(params.targetDocId, 128) || 'unknown',
    reason: reasonCheck.cleanReason,
    summary: clampStr(params.summary.trim() || reasonCheck.cleanReason, 1200),
    shared_party_preserved: Boolean(params.sharedPartyPreserved),
    created_at: serverTimestamp(),
  };

  if (auth.currentUser?.email) {
    payload.actor_email = clampStr(auth.currentUser.email, 320);
  }
  if (Object.keys(cleanBefore).length > 0) {
    payload.before_snapshot = cleanBefore;
  }
  if (Object.keys(cleanAfter).length > 0) {
    payload.after_snapshot = cleanAfter;
  }

  try {
    await setDoc(doc(db, 'admin_audit_logs', logId), payload);
    return logId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAdminAuditLogs(maxLogs: number = 150): Promise<AdminAuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'admin_audit_logs'), orderBy('created_at', 'desc'), limit(maxLogs))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actor_uid: String(data.actor_uid || ''),
        actor_email: data.actor_email ? String(data.actor_email) : undefined,
        action_type: String(data.action_type || ''),
        target_user_id: String(data.target_user_id || ''),
        target_collection: String(data.target_collection || ''),
        target_doc_id: String(data.target_doc_id || ''),
        reason: String(data.reason || ''),
        summary: String(data.summary || ''),
        shared_party_preserved: Boolean(data.shared_party_preserved),
        before_snapshot:
          data.before_snapshot && typeof data.before_snapshot === 'object'
            ? (data.before_snapshot as Record<string, string | number | boolean>)
            : undefined,
        after_snapshot:
          data.after_snapshot && typeof data.after_snapshot === 'object'
            ? (data.after_snapshot as Record<string, string | number | boolean>)
            : undefined,
        created_at: toDate(data.created_at),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_audit_logs');
  }
}

function parseSubscriptionDoc(
  id: string,
  data: Record<string, unknown>,
  fallbackUid = ''
): SubscriptionRecord {
  const preDelRaw = data.pre_delete_status;
  const preDeleteStatus: SubscriptionStatus | undefined =
    preDelRaw === 'active' ||
    preDelRaw === 'pending_approval' ||
    preDelRaw === 'expired' ||
    preDelRaw === 'rejected'
      ? preDelRaw
      : undefined;

  return {
    id,
    user_id: String(data.user_id || fallbackUid),
    user_name: String(data.user_name || ''),
    user_role: (data.user_role === 'academy' ? 'academy' : 'instructor') as SubscriptionRecord['user_role'],
    plan_type: (data.plan_type || 'monthly') as SubscriptionRecord['plan_type'],
    status: (data.status || 'pending_approval') as SubscriptionRecord['status'],
    price_amount: Number(data.price_amount || 0),
    currency: data.currency ? String(data.currency) : undefined,
    duration_days: data.duration_days !== undefined ? Number(data.duration_days) : undefined,
    payment_method: (data.payment_method || 'vodafone_cash') as SubscriptionRecord['payment_method'],
    payer_identifier: data.payer_identifier ? String(data.payer_identifier) : undefined,
    transaction_reference: data.transaction_reference ? String(data.transaction_reference) : undefined,
    smart_payment_code: data.smart_payment_code ? String(data.smart_payment_code) : undefined,
    claim_id: data.claim_id ? String(data.claim_id) : undefined,
    verification_mode: data.verification_mode as SubscriptionRecord['verification_mode'] | undefined,
    payment_receipt_url: data.payment_receipt_url ? String(data.payment_receipt_url) : undefined,
    start_date: data.start_date ? toDate(data.start_date) : undefined,
    end_date: data.end_date ? toDate(data.end_date) : undefined,
    is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
    deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
    deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
    delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
    pre_delete_status: preDeleteStatus,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

async function fetchUserSubscriptions(uid: string): Promise<SubscriptionRecord[]> {
  const snap = await getDocs(query(collection(db, 'subscriptions'), where('user_id', '==', uid)));
  return snap.docs
    .map((d) => parseSubscriptionDoc(d.id, d.data() as Record<string, unknown>, uid))
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

export async function adminInspectUserByUid(targetUid: string): Promise<AdminUserInspectionResult> {
  const uid = String(targetUid || '').trim();
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) {
    throw new Error('معرّف المستخدم (UID) غير صالح. / Invalid User ID (UID) format.');
  }
  await resolveAuthenticatedAdminUid(auth.currentUser?.uid || '');

  try {
    const [
      rawUser,
      moderationInfo,
      privateInfo,
      childrenSnap,
      subsSnap,
      listingsSnap,
      studentChatsSnap,
      providerChatsSnap,
      studentEnrSnap,
      providerEnrSnap,
      groupsSnap,
      roomsSnap,
    ] = await Promise.all([
      fetchPublicUserProfile(uid),
      fetchUserModerationInfo(uid),
      adminFetchUserPrivateInfo(uid).catch(() => null),
      getDocs(collection(db, 'users', uid, 'children')).catch(() => null),
      getDocs(query(collection(db, 'subscriptions'), where('user_id', '==', uid))),
      getDocs(query(collection(db, 'listings'), where('creator_id', '==', uid))),
      getDocs(query(collection(db, 'chats'), where('student_id', '==', uid))),
      getDocs(query(collection(db, 'chats'), where('provider_id', '==', uid))),
      getDocs(query(collection(db, 'classes_enrollments'), where('student_id', '==', uid))),
      getDocs(query(collection(db, 'classes_enrollments'), where('provider_id', '==', uid))),
      getDocs(query(collection(db, 'course_groups'), where('provider_id', '==', uid))),
      getDocs(query(collection(db, 'meeting_rooms'), where('sender_id', '==', uid))),
    ]);
    const user = rawUser ? { ...rawUser, ...moderationInfo } : null;

    const children: ChildProfile[] = childrenSnap
      ? childrenSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            parent_id: String(data.parent_id || uid),
            full_name: String(data.full_name || ''),
            age: Number(data.age || 0),
            grade_level: String(data.grade_level || ''),
            learning_goals: data.learning_goals ? String(data.learning_goals) : undefined,
            created_at: toDate(data.created_at),
          };
        })
      : [];

    const subscriptions: SubscriptionRecord[] = subsSnap.docs
      .map((d) => parseSubscriptionDoc(d.id, d.data() as Record<string, unknown>, uid))
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

    const listings: Listing[] = listingsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          creator_id: String(data.creator_id || uid),
          creator_name: String(data.creator_name || ''),
          creator_role: (data.creator_role || 'instructor') as Listing['creator_role'],
          creator_verified: Boolean(data.creator_verified),
          creator_avatar_url: data.creator_avatar_url ? String(data.creator_avatar_url) : undefined,
          listing_type: (data.listing_type || 'offer') as Listing['listing_type'],
          sector: (data.sector || 'academic') as Listing['sector'],
          title: String(data.title || ''),
          description: String(data.description || ''),
          session_format: (data.session_format || '1_on_1') as Listing['session_format'],
          pricing_model: (data.pricing_model || 'per_session') as Listing['pricing_model'],
          price: Number(data.price ?? 0) || 0,
          currency: String(data.currency || 'EGP'),
          current_participants: Number(data.current_participants ?? 0) || 0,
          max_capacity: Number(data.max_capacity ?? 1) || 1,
          schedule_days: Array.isArray(data.schedule_days) ? data.schedule_days.map(String) : [],
          total_duration: String(data.total_duration || ''),
          teaching_languages: Array.isArray(data.teaching_languages)
            ? data.teaching_languages.map(String)
            : [],
          contact_info: data.contact_info ? String(data.contact_info) : undefined,
          listing_tier: data.listing_tier as ListingTier | undefined,
          duration_days: data.duration_days !== undefined ? Number(data.duration_days) : undefined,
          expires_at: data.expires_at ? toDate(data.expires_at) : undefined,
          status: (data.status || 'active') as ListingStatus,
          is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
          deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
          deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
          delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
          pre_delete_status: data.pre_delete_status as ListingStatus | undefined,
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        };
      })
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

    const chatMap = new Map<string, ChatThread>();
    [...studentChatsSnap.docs, ...providerChatsSnap.docs].forEach((d) => {
      const data = d.data();
      chatMap.set(d.id, {
        id: d.id,
        listing_id: String(data.listing_id || ''),
        listing_title: String(data.listing_title || ''),
        student_id: String(data.student_id || ''),
        student_name: String(data.student_name || ''),
        provider_id: String(data.provider_id || ''),
        provider_name: String(data.provider_name || ''),
        agreement_status: (data.agreement_status || 'negotiating') as ChatThread['agreement_status'],
        agreed_price: Number(data.agreed_price || 0),
        agreed_sessions_count: Number(data.agreed_sessions_count || 1),
        last_message: String(data.last_message || ''),
        last_message_sender_id: data.last_message_sender_id
          ? String(data.last_message_sender_id)
          : undefined,
        last_message_at: data.last_message_at ? toDate(data.last_message_at) : undefined,
        student_last_read_at: data.student_last_read_at
          ? toDate(data.student_last_read_at)
          : undefined,
        provider_last_read_at: data.provider_last_read_at
          ? toDate(data.provider_last_read_at)
          : undefined,
        student_hidden: Boolean(data.student_hidden),
        provider_hidden: Boolean(data.provider_hidden),
        student_cleared_at: data.student_cleared_at ? toDate(data.student_cleared_at) : undefined,
        provider_cleared_at: data.provider_cleared_at ? toDate(data.provider_cleared_at) : undefined,
        created_at: toDate(data.created_at),
        updated_at: toDate(data.updated_at),
      });
    });
    const chats = Array.from(chatMap.values()).sort(
      (a, b) => b.updated_at.getTime() - a.updated_at.getTime()
    );

    const enrMap = new Map<string, ClassEnrollment>();
    [...studentEnrSnap.docs, ...providerEnrSnap.docs].forEach((d) => {
      const data = d.data();
      enrMap.set(d.id, {
        id: d.id,
        listing_id: String(data.listing_id || ''),
        listing_title: String(data.listing_title || ''),
        student_id: String(data.student_id || ''),
        student_name: String(data.student_name || ''),
        provider_id: String(data.provider_id || ''),
        provider_name: String(data.provider_name || ''),
        scheduled_time: toDate(data.scheduled_time),
        duration_minutes: Number(data.duration_minutes || 60),
        payment_status: (data.payment_status || 'pending_approval') as ClassEnrollment['payment_status'],
        attendance_status: (data.attendance_status || 'scheduled') as ClassEnrollment['attendance_status'],
        payment_receipt_url: data.payment_receipt_url ? String(data.payment_receipt_url) : undefined,
        has_meeting_link: Boolean(data.has_meeting_link),
        alerts_enabled: data.alerts_enabled !== undefined ? Boolean(data.alerts_enabled) : true,
        reminder_minutes_before:
          data.reminder_minutes_before !== undefined ? Number(data.reminder_minutes_before) : 30,
        student_hidden: data.student_hidden !== undefined ? Boolean(data.student_hidden) : undefined,
        provider_hidden: data.provider_hidden !== undefined ? Boolean(data.provider_hidden) : undefined,
        is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
        deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
        deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
        delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
        created_at: toDate(data.created_at),
        updated_at: toDate(data.updated_at),
      });
    });
    const enrollments = Array.from(enrMap.values()).sort(
      (a, b) => b.scheduled_time.getTime() - a.scheduled_time.getTime()
    );

    const courseGroups: CourseGroup[] = groupsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          provider_id: String(data.provider_id || uid),
          provider_name: String(data.provider_name || ''),
          listing_id: data.listing_id ? String(data.listing_id) : undefined,
          listing_title: data.listing_title ? String(data.listing_title) : undefined,
          title: String(data.title || ''),
          member_ids: Array.isArray(data.member_ids) ? data.member_ids.map(String) : [],
          member_names: Array.isArray(data.member_names) ? data.member_names.map(String) : [],
          working_days: Array.isArray(data.working_days) ? data.working_days.map(String) : [],
          working_hours: String(data.working_hours || ''),
          next_session_at: data.next_session_at ? toDate(data.next_session_at) : undefined,
          alerts_enabled: data.alerts_enabled !== undefined ? Boolean(data.alerts_enabled) : true,
          reminder_minutes_before:
            data.reminder_minutes_before !== undefined ? Number(data.reminder_minutes_before) : 30,
          notes: data.notes ? String(data.notes) : undefined,
          isChatMuted: data.isChatMuted !== undefined ? Boolean(data.isChatMuted) : false,
          is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
          deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
          deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
          delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        };
      })
      .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());

    const meetingRooms: MeetingRoom[] = roomsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ''),
          sender_id: String(data.sender_id || uid),
          sender_name: String(data.sender_name || ''),
          target_type: (data.target_type === 'group' ? 'group' : 'individual') as MeetingRoomTargetType,
          recipient_ids: Array.isArray(data.recipient_ids) ? data.recipient_ids.map(String) : [],
          recipient_names: Array.isArray(data.recipient_names) ? data.recipient_names.map(String) : [],
          group_id: data.group_id ? String(data.group_id) : undefined,
          group_title: data.group_title ? String(data.group_title) : undefined,
          scheduled_at: data.scheduled_at ? toDate(data.scheduled_at) : undefined,
          duration_minutes: data.duration_minutes !== undefined ? Number(data.duration_minutes) : undefined,
          alerts_enabled: data.alerts_enabled !== undefined ? Boolean(data.alerts_enabled) : true,
          reminder_minutes_before:
            data.reminder_minutes_before !== undefined ? Number(data.reminder_minutes_before) : 30,
          notes: data.notes ? String(data.notes) : undefined,
          has_link: Boolean(data.has_link),
          is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
          deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
          deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
          delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        };
      })
      .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());

    const summary = buildSingleUserInspectionSummary({
      targetUid: uid,
      user,
      subscriptions,
      listings,
      chats,
      enrollments,
      courseGroups,
      meetingRooms,
    });

    return {
      targetUid: uid,
      user,
      privateInfo,
      children,
      subscriptions,
      listings,
      chats,
      enrollments,
      courseGroups,
      meetingRooms,
      summary,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function adminSoftDeleteUser(params: {
  adminUid: string;
  targetUser: UserProfile;
  reason: string;
  softDeleteOwnedSubscriptions?: boolean;
  softDeleteOwnedListings?: boolean;
  softDeleteOwnedGroups?: boolean;
  softDeleteOwnedRooms?: boolean;
  hideSharedChatsForUser?: boolean;
  hideSharedEnrollmentsForUser?: boolean;
}): Promise<{
  softDeletedSubscriptions: number;
  softDeletedListings: number;
  softDeletedGroups: number;
  softDeletedRooms: number;
  hiddenChats: number;
  hiddenEnrollments: number;
}> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  if (params.targetUser.uid === resolvedUid || params.targetUser.role === 'super_admin') {
    throw new Error('لا يمكن حذف أو أرشفة حساب الأدمن الرئيسي. / Cannot soft-delete Super Admin.');
  }
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(reasonCheck.errorEn || 'Reason is required.');
  }

  const targetUid = params.targetUser.uid;
  const prevStatus: AccountStatus =
    params.targetUser.account_status === 'suspended' || params.targetUser.account_status === 'banned'
      ? params.targetUser.account_status
      : 'active';

  try {
    let softDeletedSubscriptions = 0;
    let softDeletedListings = 0;
    let softDeletedGroups = 0;
    let softDeletedRooms = 0;
    let hiddenChats = 0;
    let hiddenEnrollments = 0;

    const userUpdatePayload: Record<string, unknown> = {
      is_deleted: true,
      deleted_at: deleteField(),
      deleted_by: deleteField(),
      delete_reason: deleteField(),
      pre_delete_account_status: deleteField(),
      updated_at: serverTimestamp(),
    };
    if (params.targetUser.subscription_status === 'active') {
      userUpdatePayload.subscription_status = 'expired';
      userUpdatePayload.active_subscription_id = deleteField();
    }

    if (params.softDeleteOwnedSubscriptions) {
      const userSubs = await fetchUserSubscriptions(targetUid);
      const targets = userSubs.filter((s) => !s.is_deleted);
      for (const s of targets) {
        const prevSubStatus = s.pre_delete_status || s.status;
        await updateDoc(doc(db, 'subscriptions', s.id), {
          is_deleted: true,
          deleted_at: serverTimestamp(),
          deleted_by: resolvedUid,
          delete_reason: reasonCheck.cleanReason,
          pre_delete_status: prevSubStatus,
          status: 'expired',
          updated_at: serverTimestamp(),
        });
        softDeletedSubscriptions += 1;
      }
    }

    const delBatch = writeBatch(db);
    delBatch.set(doc(db, 'users', targetUid), userUpdatePayload, { merge: true });
    delBatch.set(
      doc(db, 'users', targetUid, 'private', 'moderation'),
      {
        uid: targetUid,
        deleted_at: serverTimestamp(),
        deleted_by: resolvedUid,
        delete_reason: reasonCheck.cleanReason,
        pre_delete_account_status: prevStatus,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
    await delBatch.commit();

    if (params.softDeleteOwnedListings) {
      const snap = await getDocs(
        query(collection(db, 'listings'), where('creator_id', '==', targetUid))
      );
      const targets = snap.docs.filter((d) => !d.data()?.is_deleted);
      for (const d of targets) {
        const prev = (d.data()?.status || 'active') as ListingStatus;
        await updateDoc(doc(db, 'listings', d.id), {
          is_deleted: true,
          deleted_at: serverTimestamp(),
          deleted_by: resolvedUid,
          delete_reason: reasonCheck.cleanReason,
          pre_delete_status: prev,
          status: 'closed',
          updated_at: serverTimestamp(),
        });
        softDeletedListings += 1;
      }
    }

    if (params.softDeleteOwnedGroups) {
      const snap = await getDocs(
        query(collection(db, 'course_groups'), where('provider_id', '==', targetUid))
      );
      const targets = snap.docs.filter((d) => !d.data()?.is_deleted);
      for (const d of targets) {
        await updateDoc(doc(db, 'course_groups', d.id), {
          is_deleted: true,
          deleted_at: serverTimestamp(),
          deleted_by: resolvedUid,
          delete_reason: reasonCheck.cleanReason,
          updated_at: serverTimestamp(),
        });
        softDeletedGroups += 1;
      }
    }

    if (params.softDeleteOwnedRooms) {
      const snap = await getDocs(
        query(collection(db, 'meeting_rooms'), where('sender_id', '==', targetUid))
      );
      const targets = snap.docs.filter((d) => !d.data()?.is_deleted);
      for (const d of targets) {
        await updateDoc(doc(db, 'meeting_rooms', d.id), {
          is_deleted: true,
          deleted_at: serverTimestamp(),
          deleted_by: resolvedUid,
          delete_reason: reasonCheck.cleanReason,
          updated_at: serverTimestamp(),
        });
        softDeletedRooms += 1;
      }
    }

    if (params.hideSharedChatsForUser) {
      const [sSnap, pSnap] = await Promise.all([
        getDocs(query(collection(db, 'chats'), where('student_id', '==', targetUid))),
        getDocs(query(collection(db, 'chats'), where('provider_id', '==', targetUid))),
      ]);
      const seen = new Set<string>();
      for (const d of [...sSnap.docs, ...pSnap.docs]) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        const data = d.data();
        const chatObj: ChatThread = {
          id: d.id,
          listing_id: String(data.listing_id || ''),
          listing_title: String(data.listing_title || ''),
          student_id: String(data.student_id || ''),
          student_name: String(data.student_name || ''),
          provider_id: String(data.provider_id || ''),
          provider_name: String(data.provider_name || ''),
          agreement_status: (data.agreement_status || 'negotiating') as ChatThread['agreement_status'],
          agreed_price: Number(data.agreed_price || 0),
          agreed_sessions_count: Number(data.agreed_sessions_count || 1),
          last_message: String(data.last_message || ''),
          student_hidden: Boolean(data.student_hidden),
          provider_hidden: Boolean(data.provider_hidden),
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        };
        const hideRes = buildChatPartySoftHidePatch(chatObj, targetUid);
        if (hideRes) {
          await updateDoc(doc(db, 'chats', d.id), {
            ...hideRes.patch,
            updated_at: serverTimestamp(),
          });
          hiddenChats += 1;
        }
      }
    }

    if (params.hideSharedEnrollmentsForUser) {
      const [sSnap, pSnap] = await Promise.all([
        getDocs(query(collection(db, 'classes_enrollments'), where('student_id', '==', targetUid))),
        getDocs(query(collection(db, 'classes_enrollments'), where('provider_id', '==', targetUid))),
      ]);
      const seen = new Set<string>();
      for (const d of [...sSnap.docs, ...pSnap.docs]) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        const data = d.data();
        const enrObj: ClassEnrollment = {
          id: d.id,
          listing_id: String(data.listing_id || ''),
          listing_title: String(data.listing_title || ''),
          student_id: String(data.student_id || ''),
          student_name: String(data.student_name || ''),
          provider_id: String(data.provider_id || ''),
          provider_name: String(data.provider_name || ''),
          scheduled_time: toDate(data.scheduled_time),
          duration_minutes: Number(data.duration_minutes || 60),
          payment_status: (data.payment_status || 'pending_approval') as ClassEnrollment['payment_status'],
          attendance_status: (data.attendance_status || 'scheduled') as ClassEnrollment['attendance_status'],
          has_meeting_link: Boolean(data.has_meeting_link),
          student_hidden: Boolean(data.student_hidden),
          provider_hidden: Boolean(data.provider_hidden),
          is_deleted: Boolean(data.is_deleted),
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        };
        const hideRes = buildEnrollmentPartyPatch(enrObj, targetUid, 'hide');
        if (hideRes) {
          await updateDoc(doc(db, 'classes_enrollments', d.id), {
            ...hideRes.patch,
            updated_at: serverTimestamp(),
          });
          hiddenEnrollments += 1;
        }
      }
    }

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'user_soft_delete',
      targetUserId: targetUid,
      targetCollection: 'users',
      targetDocId: targetUid,
      reason: reasonCheck.cleanReason,
      summary: `Soft-deleted user ${params.targetUser.full_name} (${targetUid}); subs=${softDeletedSubscriptions}, listings=${softDeletedListings}, groups=${softDeletedGroups}, rooms=${softDeletedRooms}, hiddenChats=${hiddenChats}, hiddenEnrollments=${hiddenEnrollments}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        is_deleted: Boolean(params.targetUser.is_deleted),
        account_status: prevStatus,
        subscription_status: params.targetUser.subscription_status,
        subscription_plan: params.targetUser.subscription_plan,
      },
      afterSnapshot: {
        is_deleted: true,
        pre_delete_account_status: prevStatus,
        softDeletedSubscriptions,
        softDeletedListings,
        softDeletedGroups,
        softDeletedRooms,
        hiddenChats,
        hiddenEnrollments,
      },
    });

    return {
      softDeletedSubscriptions,
      softDeletedListings,
      softDeletedGroups,
      softDeletedRooms,
      hiddenChats,
      hiddenEnrollments,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminRecoverUserAccount(params: {
  adminUid: string;
  targetUser: UserProfile;
  reason: string;
}): Promise<{
  restoredAccountStatus: AccountStatus;
  expiredSafeguardApplied: boolean;
  expiredListingsClosedCount: number;
}> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(reasonCheck.errorEn || 'Reason is required.');
  }

  const targetUid = params.targetUser.uid;

  try {
    const [moderationInfo, userSubs, listingsSnap] = await Promise.all([
      fetchUserModerationInfo(targetUid),
      fetchUserSubscriptions(targetUid),
      getDocs(query(collection(db, 'listings'), where('creator_id', '==', targetUid))),
    ]);
    const hydratedTargetUser: UserProfile = {
      ...params.targetUser,
      ...moderationInfo,
    };
    const restoredAccountStatus = resolveUserRestoreAccountStatus(hydratedTargetUser);
    const reconciled = reconcileUserSubscriptionProfilePatch({
      user: hydratedTargetUser,
      subscriptions: userSubs,
    });

    const restorePayload: Record<string, unknown> = {
      account_status: restoredAccountStatus,
      is_deleted: deleteField(),
      deleted_at: deleteField(),
      deleted_by: deleteField(),
      delete_reason: deleteField(),
      pre_delete_account_status: deleteField(),
      updated_at: serverTimestamp(),
    };
    if (reconciled.changed) {
      restorePayload.subscription_status = reconciled.subscription_status;
      restorePayload.subscription_plan = reconciled.subscription_plan;
      restorePayload.active_subscription_id = reconciled.active_subscription_id
        ? reconciled.active_subscription_id
        : deleteField();
    }

    const restoreBatch = writeBatch(db);
    restoreBatch.set(doc(db, 'users', targetUid), restorePayload, { merge: true });
    restoreBatch.set(
      doc(db, 'users', targetUid, 'private', 'moderation'),
      {
        uid: targetUid,
        deleted_at: deleteField(),
        deleted_by: deleteField(),
        delete_reason: deleteField(),
        pre_delete_account_status: deleteField(),
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
    await restoreBatch.commit();

    // Close any non-deleted expired listings so outdated ads never remain active on recovery
    let expiredListingsClosedCount = 0;
    const nowMs = Date.now();
    const expiredListingIds = listingsSnap.docs
      .filter((docSnap) => {
        const d = docSnap.data();
        if (d?.is_deleted) return false;
        const status = (d?.status || 'active') as ListingStatus;
        if (status !== 'active' && status !== 'paused') return false;
        const expiresAt = d?.expires_at ? toDate(d.expires_at) : undefined;
        return isListingExpired({ expires_at: expiresAt }, nowMs);
      })
      .map((docSnap) => docSnap.id);

    for (let i = 0; i < expiredListingIds.length; i += 350) {
      const chunk = expiredListingIds.slice(i, i + 350);
      const batch = writeBatch(db);
      chunk.forEach((id) => {
        batch.update(doc(db, 'listings', id), {
          status: 'closed',
          updated_at: serverTimestamp(),
        });
      });
      await batch.commit();
      expiredListingsClosedCount += chunk.length;
    }

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'user_restore',
      targetUserId: targetUid,
      targetCollection: 'users',
      targetDocId: targetUid,
      reason: reasonCheck.cleanReason,
      summary: `Recovered user ${params.targetUser.full_name} (${targetUid}) -> account_status=${restoredAccountStatus}, sub_status=${reconciled.subscription_status}, expiredListingsClosed=${expiredListingsClosedCount}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        is_deleted: Boolean(params.targetUser.is_deleted),
        account_status: params.targetUser.account_status || 'active',
        subscription_status: params.targetUser.subscription_status,
        subscription_plan: params.targetUser.subscription_plan,
      },
      afterSnapshot: {
        is_deleted: false,
        account_status: restoredAccountStatus,
        subscription_status: reconciled.subscription_status,
        subscription_plan: reconciled.subscription_plan,
        expired_safeguard_applied: reconciled.expiredSafeguardApplied,
        expired_listings_closed: expiredListingsClosedCount,
      },
    });

    return {
      restoredAccountStatus,
      expiredSafeguardApplied: reconciled.expiredSafeguardApplied,
      expiredListingsClosedCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminSoftDeleteSubscription(params: {
  adminUid: string;
  targetUid: string;
  subscription: SubscriptionRecord;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(reasonCheck.errorEn || 'Valid audit reason required.');
  }
  if (params.subscription.user_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مالك سجل الاشتراك. / Subscription user_id mismatch for targetUid.'
    );
  }
  if (params.subscription.is_deleted) {
    throw new Error('سجل الاشتراك محذوف ناعماً بالفعل. / Subscription is already soft-deleted.');
  }

  const prevStatus = params.subscription.status;
  try {
    await updateDoc(doc(db, 'subscriptions', params.subscription.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: resolvedUid,
      delete_reason: reasonCheck.cleanReason,
      pre_delete_status: params.subscription.pre_delete_status || prevStatus,
      status: 'expired',
      updated_at: serverTimestamp(),
    });

    const [ownerProfile, userSubs] = await Promise.all([
      fetchPublicUserProfile(params.targetUid).catch(() => null),
      fetchUserSubscriptions(params.targetUid),
    ]);

    let nextUserSubStatus = ownerProfile?.subscription_status || 'none';
    if (ownerProfile) {
      const reconciled = reconcileUserSubscriptionProfilePatch({
        user: ownerProfile,
        subscriptions: userSubs,
        excludingSubId: params.subscription.id,
      });
      nextUserSubStatus = reconciled.subscription_status;
      if (reconciled.changed) {
        await setDoc(
          doc(db, 'users', params.targetUid),
          {
            subscription_status: reconciled.subscription_status,
            subscription_plan: reconciled.subscription_plan,
            active_subscription_id: reconciled.active_subscription_id
              ? reconciled.active_subscription_id
              : deleteField(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'subscription_soft_delete',
      targetUserId: params.targetUid,
      targetCollection: 'subscriptions',
      targetDocId: params.subscription.id,
      reason: reasonCheck.cleanReason,
      summary: `Soft-deleted subscription (${params.subscription.id}, ${params.subscription.plan_type}) for ${params.subscription.user_name}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        status: prevStatus,
        plan_type: params.subscription.plan_type,
        is_deleted: false,
        user_subscription_status: ownerProfile?.subscription_status || 'unknown',
      },
      afterSnapshot: {
        status: 'expired',
        pre_delete_status: prevStatus,
        is_deleted: true,
        user_subscription_status: nextUserSubStatus,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subscriptions/${params.subscription.id}`);
  }
}

export async function adminRecoverSubscription(params: {
  adminUid: string;
  targetUid: string;
  subscription: SubscriptionRecord;
  reason: string;
}): Promise<{ restoredStatus: SubscriptionStatus; wasExpiredSafeguardTriggered: boolean }> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(reasonCheck.errorEn || 'Valid audit reason required.');
  }
  if (params.subscription.user_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مالك سجل الاشتراك. / Subscription user_id mismatch for targetUid.'
    );
  }

  const safe = resolveSafeSubscriptionRecovery(params.subscription);

  try {
    await updateDoc(doc(db, 'subscriptions', params.subscription.id), {
      status: safe.restoredStatus,
      is_deleted: deleteField(),
      deleted_at: deleteField(),
      deleted_by: deleteField(),
      delete_reason: deleteField(),
      pre_delete_status: deleteField(),
      updated_at: serverTimestamp(),
    });

    const [ownerProfile, userSubs] = await Promise.all([
      fetchPublicUserProfile(params.targetUid).catch(() => null),
      fetchUserSubscriptions(params.targetUid),
    ]);

    let nextUserSubStatus = ownerProfile?.subscription_status || 'none';
    if (ownerProfile) {
      const updatedList = userSubs.map((s) =>
        s.id === params.subscription.id
          ? {
              ...s,
              status: safe.restoredStatus,
              is_deleted: false,
              pre_delete_status: undefined,
            }
          : s
      );
      const reconciled = reconcileUserSubscriptionProfilePatch({
        user: ownerProfile,
        subscriptions: updatedList,
      });
      nextUserSubStatus = reconciled.subscription_status;
      if (reconciled.changed) {
        await setDoc(
          doc(db, 'users', params.targetUid),
          {
            subscription_status: reconciled.subscription_status,
            subscription_plan: reconciled.subscription_plan,
            active_subscription_id: reconciled.active_subscription_id
              ? reconciled.active_subscription_id
              : deleteField(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'subscription_restore',
      targetUserId: params.targetUid,
      targetCollection: 'subscriptions',
      targetDocId: params.subscription.id,
      reason: reasonCheck.cleanReason,
      summary: `Recovered subscription (${params.subscription.id}, ${params.subscription.plan_type}) -> ${safe.restoredStatus}${safe.wasExpiredSafeguardTriggered ? ' [expired safeguard applied]' : ''}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        status: params.subscription.status,
        pre_delete_status: params.subscription.pre_delete_status || '',
        is_deleted: Boolean(params.subscription.is_deleted),
        user_subscription_status: ownerProfile?.subscription_status || 'unknown',
      },
      afterSnapshot: {
        status: safe.restoredStatus,
        is_deleted: false,
        was_expired_safeguard_triggered: safe.wasExpiredSafeguardTriggered,
        user_subscription_status: nextUserSubStatus,
      },
    });

    return {
      restoredStatus: safe.restoredStatus,
      wasExpiredSafeguardTriggered: safe.wasExpiredSafeguardTriggered,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subscriptions/${params.subscription.id}`);
  }
}

export async function adminSoftDeleteListing(params: {
  adminUid: string;
  targetUid?: string;
  listing: Listing;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');
  if (params.targetUid && params.listing.creator_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مالك الإعلان. / Listing creator_id mismatch for targetUid.'
    );
  }

  const prevStatus = params.listing.pre_delete_status || params.listing.status || 'active';
  try {
    await updateDoc(doc(db, 'listings', params.listing.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: resolvedUid,
      delete_reason: reasonCheck.cleanReason,
      pre_delete_status: prevStatus,
      status: 'closed',
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'listing_soft_delete',
      targetUserId: params.listing.creator_id,
      targetCollection: 'listings',
      targetDocId: params.listing.id,
      reason: reasonCheck.cleanReason,
      summary: `Soft-deleted listing "${params.listing.title}" (${params.listing.id})`,
      sharedPartyPreserved: true,
      beforeSnapshot: { status: prevStatus, is_deleted: Boolean(params.listing.is_deleted) },
      afterSnapshot: { status: 'closed', is_deleted: true, pre_delete_status: prevStatus },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `listings/${params.listing.id}`);
  }
}

export async function adminRecoverListing(params: {
  adminUid: string;
  targetUid?: string;
  listing: Listing;
  reason: string;
}): Promise<{ restoredStatus: ListingStatus; reasonCode: string }> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');
  if (params.targetUid && params.listing.creator_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مالك الإعلان. / Listing creator_id mismatch for targetUid.'
    );
  }

  const ownerProfile = await fetchPublicUserProfile(params.listing.creator_id).catch(() => null);
  const safe = resolveSafeListingRecovery(params.listing, ownerProfile);

  try {
    await updateDoc(doc(db, 'listings', params.listing.id), {
      status: safe.restoredStatus,
      is_deleted: deleteField(),
      deleted_at: deleteField(),
      deleted_by: deleteField(),
      delete_reason: deleteField(),
      pre_delete_status: deleteField(),
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'listing_restore',
      targetUserId: params.listing.creator_id,
      targetCollection: 'listings',
      targetDocId: params.listing.id,
      reason: reasonCheck.cleanReason,
      summary: `Recovered listing "${params.listing.title}" (${params.listing.id}) -> ${safe.restoredStatus} [${safe.reasonCode}]`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        status: params.listing.status,
        pre_delete_status: params.listing.pre_delete_status || '',
        is_deleted: Boolean(params.listing.is_deleted),
      },
      afterSnapshot: {
        status: safe.restoredStatus,
        is_deleted: false,
        safeguard_reason_code: safe.reasonCode,
        blocked_auto_activate: safe.blockedAutoActivate,
      },
    });

    return {
      restoredStatus: safe.restoredStatus,
      reasonCode: safe.reasonCode,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `listings/${params.listing.id}`);
  }
}

export async function adminSoftDeleteCourseGroup(params: {
  adminUid: string;
  targetUid?: string;
  group: CourseGroup;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');
  if (params.targetUid && params.group.provider_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مالك مجموعة الدورة. / CourseGroup provider_id mismatch for targetUid.'
    );
  }

  try {
    await updateDoc(doc(db, 'course_groups', params.group.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: resolvedUid,
      delete_reason: reasonCheck.cleanReason,
      updated_at: serverTimestamp(),
    });

    const softInviteCode = normalizeGroupInviteCode(params.group.inviteCode);
    if (softInviteCode) {
      try {
        await updateDoc(doc(db, 'group_invites', softInviteCode), {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if invite doc missing
      }
    }

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'group_soft_delete',
      targetUserId: params.group.provider_id,
      targetCollection: 'course_groups',
      targetDocId: params.group.id,
      reason: reasonCheck.cleanReason,
      summary: `Soft-deleted course group "${params.group.title}" (${params.group.id})`,
      sharedPartyPreserved: true,
      beforeSnapshot: { is_deleted: Boolean(params.group.is_deleted) },
      afterSnapshot: { is_deleted: true },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `course_groups/${params.group.id}`);
  }
}

export async function adminRecoverCourseGroup(params: {
  adminUid: string;
  targetUid?: string;
  group: CourseGroup;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');
  if (params.targetUid && params.group.provider_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مالك مجموعة الدورة. / CourseGroup provider_id mismatch for targetUid.'
    );
  }

  try {
    await updateDoc(doc(db, 'course_groups', params.group.id), {
      is_deleted: deleteField(),
      deleted_at: deleteField(),
      deleted_by: deleteField(),
      delete_reason: deleteField(),
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'group_restore',
      targetUserId: params.group.provider_id,
      targetCollection: 'course_groups',
      targetDocId: params.group.id,
      reason: reasonCheck.cleanReason,
      summary: `Recovered course group "${params.group.title}" (${params.group.id})`,
      sharedPartyPreserved: true,
      beforeSnapshot: { is_deleted: Boolean(params.group.is_deleted) },
      afterSnapshot: { is_deleted: false },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `course_groups/${params.group.id}`);
  }
}

export async function adminSoftDeleteMeetingRoom(params: {
  adminUid: string;
  targetUid?: string;
  room: MeetingRoom;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');
  if (params.targetUid && params.room.sender_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مرسل قاعة الاجتماع. / MeetingRoom sender_id mismatch for targetUid.'
    );
  }

  try {
    await updateDoc(doc(db, 'meeting_rooms', params.room.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: resolvedUid,
      delete_reason: reasonCheck.cleanReason,
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'meeting_room_soft_delete',
      targetUserId: params.room.sender_id,
      targetCollection: 'meeting_rooms',
      targetDocId: params.room.id,
      reason: reasonCheck.cleanReason,
      summary: `Soft-deleted meeting room "${params.room.title}" (${params.room.id})`,
      sharedPartyPreserved: true,
      beforeSnapshot: { is_deleted: Boolean(params.room.is_deleted) },
      afterSnapshot: { is_deleted: true },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `meeting_rooms/${params.room.id}`);
  }
}

export async function adminRecoverMeetingRoom(params: {
  adminUid: string;
  targetUid?: string;
  room: MeetingRoom;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');
  if (params.targetUid && params.room.sender_id !== params.targetUid) {
    throw new Error(
      'معرّف المستخدم لا يطابق مرسل قاعة الاجتماع. / MeetingRoom sender_id mismatch for targetUid.'
    );
  }

  try {
    await updateDoc(doc(db, 'meeting_rooms', params.room.id), {
      is_deleted: deleteField(),
      deleted_at: deleteField(),
      deleted_by: deleteField(),
      delete_reason: deleteField(),
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'meeting_room_restore',
      targetUserId: params.room.sender_id,
      targetCollection: 'meeting_rooms',
      targetDocId: params.room.id,
      reason: reasonCheck.cleanReason,
      summary: `Recovered meeting room "${params.room.title}" (${params.room.id})`,
      sharedPartyPreserved: true,
      beforeSnapshot: { is_deleted: Boolean(params.room.is_deleted) },
      afterSnapshot: { is_deleted: false },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `meeting_rooms/${params.room.id}`);
  }
}

export async function adminSoftHideChatForParty(params: {
  adminUid: string;
  chat: ChatThread;
  targetUid: string;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');

  const patchRes = buildChatPartySoftHidePatch(params.chat, params.targetUid);
  if (!patchRes) {
    throw new Error('المحادثة مخفية بالفعل لهذا الطرف أو المعرّف لا ينتمي إليها.');
  }

  try {
    await updateDoc(doc(db, 'chats', params.chat.id), {
      ...patchRes.patch,
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'chat_party_hide',
      targetUserId: params.targetUid,
      targetCollection: 'chats',
      targetDocId: params.chat.id,
      reason: reasonCheck.cleanReason,
      summary: `Soft-hid chat "${params.chat.listing_title}" for ${patchRes.role} only; preserved ${patchRes.otherPartyName}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        role: patchRes.role,
        student_hidden: Boolean(params.chat.student_hidden),
        provider_hidden: Boolean(params.chat.provider_hidden),
      },
      afterSnapshot: patchRes.patch,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${params.chat.id}`);
  }
}

export async function adminRecoverChatForParty(params: {
  adminUid: string;
  chat: ChatThread;
  targetUid: string;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');

  const patchRes = buildChatPartyRecoveryPatch(params.chat, params.targetUid);
  if (!patchRes) {
    throw new Error('المحادثة ظاهرة بالفعل لهذا الطرف أو المعرّف لا ينتمي إليها.');
  }

  try {
    await updateDoc(doc(db, 'chats', params.chat.id), {
      ...patchRes.patch,
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'chat_party_restore',
      targetUserId: params.targetUid,
      targetCollection: 'chats',
      targetDocId: params.chat.id,
      reason: reasonCheck.cleanReason,
      summary: `Restored chat "${params.chat.listing_title}" for ${patchRes.role} only; preserved ${patchRes.otherPartyName}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        role: patchRes.role,
        student_hidden: Boolean(params.chat.student_hidden),
        provider_hidden: Boolean(params.chat.provider_hidden),
      },
      afterSnapshot: patchRes.patch,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${params.chat.id}`);
  }
}

export async function adminSoftHideEnrollmentForParty(params: {
  adminUid: string;
  enrollment: ClassEnrollment;
  targetUid: string;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');

  const patchRes = buildEnrollmentPartyPatch(params.enrollment, params.targetUid, 'hide');
  if (!patchRes) {
    throw new Error('الحجز مخفي بالفعل لهذا الطرف أو المعرّف لا ينتمي إليه.');
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), {
      ...patchRes.patch,
      updated_at: serverTimestamp(),
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'enrollment_party_hide',
      targetUserId: params.targetUid,
      targetCollection: 'classes_enrollments',
      targetDocId: params.enrollment.id,
      reason: reasonCheck.cleanReason,
      summary: `Soft-hid enrollment "${params.enrollment.listing_title}" for ${patchRes.role} only; preserved ${patchRes.otherPartyName}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        role: patchRes.role,
        student_hidden: Boolean(params.enrollment.student_hidden),
        provider_hidden: Boolean(params.enrollment.provider_hidden),
      },
      afterSnapshot: patchRes.patch,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes_enrollments/${params.enrollment.id}`);
  }
}

export async function adminRecoverEnrollmentForUser(params: {
  adminUid: string;
  enrollment: ClassEnrollment;
  targetUid: string;
  reason: string;
}): Promise<void> {
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) throw new Error(reasonCheck.errorEn || 'Reason required.');

  const patchRes = buildEnrollmentPartyPatch(params.enrollment, params.targetUid, 'recover');
  if (!patchRes) {
    throw new Error('لا توجد حالة إخفاء لاستعادتها لهذا الطرف.');
  }

  const updatePayload: Record<string, unknown> = {
    ...patchRes.patch,
    updated_at: serverTimestamp(),
  };
  if (patchRes.clearGlobalSoftDelete) {
    updatePayload.is_deleted = deleteField();
    updatePayload.deleted_at = deleteField();
    updatePayload.deleted_by = deleteField();
    updatePayload.delete_reason = deleteField();
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), updatePayload);

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'enrollment_restore',
      targetUserId: params.targetUid,
      targetCollection: 'classes_enrollments',
      targetDocId: params.enrollment.id,
      reason: reasonCheck.cleanReason,
      summary: `Restored enrollment "${params.enrollment.listing_title}" visibility for ${patchRes.role}; preserved payment/attendance & ${patchRes.otherPartyName}`,
      sharedPartyPreserved: true,
      beforeSnapshot: {
        role: patchRes.role,
        student_hidden: Boolean(params.enrollment.student_hidden),
        provider_hidden: Boolean(params.enrollment.provider_hidden),
        is_deleted: Boolean(params.enrollment.is_deleted),
      },
      afterSnapshot: patchRes.patch,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes_enrollments/${params.enrollment.id}`);
  }
}

export async function adminFetchAllUsersPrivateInfoMap(
  uids: string[]
): Promise<Record<string, PrivateContactSummary | null>> {
  await resolveAuthenticatedAdminUid(auth.currentUser?.uid || '');
  const uniqueUids = Array.from(new Set(uids.map((id) => String(id || '').trim()).filter(Boolean)));
  const result: Record<string, PrivateContactSummary | null> = {};

  for (let i = 0; i < uniqueUids.length; i += 15) {
    const chunk = uniqueUids.slice(i, i + 15);
    await Promise.all(
      chunk.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
          if (!snap.exists()) {
            result[uid] = null;
            return;
          }
          const d = snap.data();
          result[uid] = {
            email: String(d.email || ''),
            phone: String(d.phone || ''),
            username: d.username ? String(d.username) : undefined,
            recovery_code: d.recovery_code ? String(d.recovery_code) : undefined,
          };
        } catch {
          result[uid] = null;
        }
      })
    );
  }

  return result;
}

export async function adminUpdateSubscriberProfile(params: {
  adminUid: string;
  targetUser: UserProfile;
  draft: SubscriberProfileEditDraft;
  reason: string;
}): Promise<void> {
  const path = `users/${params.targetUser.uid}`;
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'السبب مطلوب لتوثيق التعديل.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
    );
  }

  const userSubs = await fetchUserSubscriptions(params.targetUser.uid);
  const preview = buildSubscriberProfileEditPreview({
    currentUser: params.targetUser,
    draft: params.draft,
    actingAdminUid: resolvedUid,
    subscriptions: userSubs,
  });
  if (!preview.valid) {
    throw new Error(`${preview.errorAr || ''} / ${preview.errorEn || 'Invalid subscriber update.'}`);
  }

  const s = preview.sanitized;
  const payload: Record<string, unknown> = {
    full_name: s.full_name,
    displayName: s.full_name,
    country: s.country,
    city: s.city,
    role: s.role,
    is_verified: s.is_verified,
    subscription_status: s.subscription_status,
    subscription_plan: s.subscription_plan,
    listing_credits: s.listing_credits,
    free_listings_override: s.free_listings_override,
    free_listings_used: s.free_listings_used,
    updated_at: serverTimestamp(),
  };
  if (s.bio) {
    payload.bio = s.bio;
  } else if (params.targetUser.bio) {
    payload.bio = deleteField();
  }

  try {
    await setDoc(doc(db, 'users', params.targetUser.uid), payload, { merge: true });

    await tryLogUserActivity(
      resolvedUid,
      'subscriber_profile_updated',
      `Updated subscriber profile for ${s.full_name} (${params.targetUser.uid})`,
      {
        target_uid: params.targetUser.uid,
        changed_fields: preview.diffs.map((d) => d.field).join(','),
      }
    );

    const beforeSnap: Record<string, unknown> = {};
    const afterSnap: Record<string, unknown> = {};
    preview.diffs.forEach((d) => {
      beforeSnap[d.field] = d.before;
      afterSnap[d.field] = d.after;
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'subscriber_profile_updated',
      targetUserId: params.targetUser.uid,
      targetCollection: 'users',
      targetDocId: params.targetUser.uid,
      reason: reasonCheck.cleanReason,
      summary: `Updated subscriber ${s.full_name} (${preview.diffs.map((d) => d.field).join(', ')})`,
      sharedPartyPreserved: true,
      beforeSnapshot: beforeSnap,
      afterSnapshot: afterSnap,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateListingDetails(params: {
  adminUid: string;
  listing: Listing;
  draft: ListingEditDraft;
  ownerProfile?: UserProfile | null;
  reason: string;
}): Promise<void> {
  const path = `listings/${params.listing.id}`;
  const resolvedUid = await resolveAuthenticatedAdminUid(params.adminUid);
  const reasonCheck = validateAdminActionReason(params.reason);
  if (!reasonCheck.valid) {
    throw new Error(
      `${reasonCheck.errorAr || 'السبب مطلوب لتعديل الإعلان.'} / ${reasonCheck.errorEn || 'Valid audit reason is required.'}`
    );
  }

  const owner =
    params.ownerProfile !== undefined
      ? params.ownerProfile
      : await fetchPublicUserProfile(params.listing.creator_id).catch(() => null);

  const preview = buildListingEditPreview({
    listing: params.listing,
    draft: params.draft,
    ownerProfile: owner,
  });
  if (!preview.valid) {
    throw new Error(`${preview.errorAr || ''} / ${preview.errorEn || 'Invalid listing update.'}`);
  }

  const s = preview.sanitized;
  try {
    await updateDoc(doc(db, 'listings', params.listing.id), {
      title: s.title,
      description: s.description,
      status: s.status,
      updated_at: serverTimestamp(),
    });

    const beforeSnap: Record<string, unknown> = {};
    const afterSnap: Record<string, unknown> = {};
    preview.diffs.forEach((d) => {
      beforeSnap[d.field] = d.before;
      afterSnap[d.field] = d.after;
    });

    await writeAdminAuditLog({
      adminUid: resolvedUid,
      actionType: 'listing_updated',
      targetUserId: params.listing.creator_id,
      targetCollection: 'listings',
      targetDocId: params.listing.id,
      reason: reasonCheck.cleanReason,
      summary: `Updated listing "${s.title}" (${preview.diffs.map((d) => d.field).join(', ')})`,
      sharedPartyPreserved: true,
      beforeSnapshot: beforeSnap,
      afterSnapshot: afterSnap,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =====================================================================
// Private Classroom & Academy Management: Attendance, Packages, Follow-ups, Dossier
// =====================================================================

export function isEnrollmentAuthorizedTeacher(
  enrollment: Pick<ClassEnrollment, 'provider_id' | 'assigned_teacher_uid' | 'substitute_teacher_uid'>,
  uid?: string | null
): boolean {
  if (!uid) return false;
  return (
    enrollment.provider_id === uid ||
    (Boolean(enrollment.assigned_teacher_uid) && enrollment.assigned_teacher_uid === uid) ||
    (Boolean(enrollment.substitute_teacher_uid) && enrollment.substitute_teacher_uid === uid)
  );
}

function isActingAsSubstituteOnEnrollment(
  enrollment: Pick<ClassEnrollment, 'provider_id' | 'assigned_teacher_uid' | 'substitute_teacher_uid'>,
  uid?: string | null
): boolean {
  if (!uid) return false;
  return (
    enrollment.provider_id !== uid &&
    enrollment.assigned_teacher_uid !== uid &&
    Boolean(enrollment.substitute_teacher_uid) &&
    enrollment.substitute_teacher_uid === uid
  );
}

export function parseWeeklySchedule(raw: unknown): WeeklyScheduleConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const weekdays = Array.isArray(obj.weekdays)
    ? normalizeWeekdaysList(obj.weekdays.map(Number))
    : [];
  const time = typeof obj.time === 'string' ? obj.time.trim() : '';
  const startDate = typeof obj.start_date === 'string' ? obj.start_date.trim() : '';
  if (!time || !startDate) return undefined;
  return {
    enabled: Boolean(obj.enabled),
    weekdays,
    time,
    duration_minutes: Math.max(15, Math.min(480, Math.round(Number(obj.duration_minutes) || 60))),
    start_date: startDate,
  };
}

export function parseScheduledSessions(raw: unknown): ScheduledSessionItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: ScheduledSessionItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const scheduledAt = toDate(obj.scheduled_at);
    if (Number.isNaN(scheduledAt.getTime())) continue;
    const statusRaw = String(obj.status || 'scheduled');
    const status: ScheduledSessionStatus =
      statusRaw === 'postponed' || statusRaw === 'completed' || statusRaw === 'cancelled'
        ? statusRaw
        : 'scheduled';
    const item: ScheduledSessionItem = {
      id: String(obj.id || `ses_${items.length + 1}`),
      session_number: Math.max(1, Math.round(Number(obj.session_number) || items.length + 1)),
      scheduled_at: scheduledAt,
      duration_minutes: Math.max(15, Math.min(480, Math.round(Number(obj.duration_minutes) || 60))),
      status,
    };
    if (obj.original_at) {
      const orig = toDate(obj.original_at);
      if (!Number.isNaN(orig.getTime())) {
        item.original_at = orig;
      }
    }
    if (typeof obj.note === 'string' && obj.note.trim()) {
      item.note = obj.note.trim();
    }
    if (obj.link_status === 'link_uploaded' || obj.link_status === 'pending_link') {
      item.link_status = obj.link_status;
    }
    if (obj.link_uploaded_at) {
      const uploadedAt = toDate(obj.link_uploaded_at);
      if (!Number.isNaN(uploadedAt.getTime())) {
        item.link_uploaded_at = uploadedAt;
      }
    }
    if (typeof obj.link_uploaded_by_uid === 'string' && obj.link_uploaded_by_uid.trim()) {
      item.link_uploaded_by_uid = obj.link_uploaded_by_uid.trim();
    }
    items.push(item);
  }
  return items.sort((a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime());
}

export function parseLessonLog(id: string, data: Record<string, unknown>): LessonAttendanceLog {
  const gradeStatusRaw = data.homework_grade_status ? String(data.homework_grade_status) : '';
  const gradeStatus: HomeworkGradeStatus | undefined =
    gradeStatusRaw === 'pending' || gradeStatusRaw === 'graded' || gradeStatusRaw === 'needs_revision'
      ? gradeStatusRaw
      : undefined;

  return {
    id,
    enrollment_id: String(data.enrollment_id || ''),
    listing_id: String(data.listing_id || ''),
    provider_id: String(data.provider_id || ''),
    student_id: String(data.student_id || ''),
    assigned_teacher_uid: data.assigned_teacher_uid ? String(data.assigned_teacher_uid) : undefined,
    teacher_id: data.teacher_id ? String(data.teacher_id) : undefined,
    teacher_name: data.teacher_name ? String(data.teacher_name) : undefined,
    recorded_by_uid: data.recorded_by_uid ? String(data.recorded_by_uid) : undefined,
    recorded_by_name: data.recorded_by_name ? String(data.recorded_by_name) : undefined,
    is_trial_session: data.is_trial_session !== undefined ? Boolean(data.is_trial_session) : undefined,
    is_substitute: data.is_substitute !== undefined ? Boolean(data.is_substitute) : undefined,
    original_teacher_uid: data.original_teacher_uid ? String(data.original_teacher_uid) : undefined,
    session_number: Math.max(1, Number(data.session_number) || 1),
    source: data.source === 'manual_teacher' ? 'manual_teacher' : 'auto_join',
    attendance:
      data.attendance === 'absent' || data.attendance === 'excused' ? data.attendance : 'present',
    joined_at: toDate(data.joined_at),
    lesson_summary: data.lesson_summary ? String(data.lesson_summary) : undefined,
    student_rating:
      data.student_rating !== undefined ? Number(data.student_rating) : undefined,
    teacher_feedback: data.teacher_feedback ? String(data.teacher_feedback) : undefined,
    homework_title: data.homework_title ? String(data.homework_title) : undefined,
    homework_instructions: data.homework_instructions
      ? String(data.homework_instructions)
      : undefined,
    homework_due_at: data.homework_due_at ? toDate(data.homework_due_at) : undefined,
    homework_attachment_url: data.homework_attachment_url
      ? String(data.homework_attachment_url)
      : undefined,
    homework_attachment_name: data.homework_attachment_name
      ? String(data.homework_attachment_name)
      : undefined,
    homework_attachment_type: data.homework_attachment_type
      ? String(data.homework_attachment_type)
      : undefined,
    homework_submission_notes: data.homework_submission_notes
      ? String(data.homework_submission_notes)
      : undefined,
    homework_submission_url: data.homework_submission_url
      ? String(data.homework_submission_url)
      : undefined,
    homework_submission_name: data.homework_submission_name
      ? String(data.homework_submission_name)
      : undefined,
    homework_submission_type: data.homework_submission_type
      ? String(data.homework_submission_type)
      : undefined,
    homework_submitted_at: data.homework_submitted_at
      ? toDate(data.homework_submitted_at)
      : undefined,
    homework_submitted_by_uid: data.homework_submitted_by_uid
      ? String(data.homework_submitted_by_uid)
      : undefined,
    homework_grade_status: gradeStatus,
    homework_score:
      data.homework_score !== undefined ? Number(data.homework_score) : undefined,
    homework_max_score:
      data.homework_max_score !== undefined ? Number(data.homework_max_score) : undefined,
    homework_grade_feedback: data.homework_grade_feedback
      ? String(data.homework_grade_feedback)
      : undefined,
    homework_graded_at: data.homework_graded_at ? toDate(data.homework_graded_at) : undefined,
    homework_graded_by_uid: data.homework_graded_by_uid
      ? String(data.homework_graded_by_uid)
      : undefined,
    homework_graded_by_name: data.homework_graded_by_name
      ? String(data.homework_graded_by_name)
      : undefined,
    follow_up_updated_at: data.follow_up_updated_at
      ? toDate(data.follow_up_updated_at)
      : undefined,
    linked_parent_ids: Array.isArray(data.linked_parent_ids)
      ? data.linked_parent_ids.map(String)
      : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export function subscribeEnrollmentLessonLogs(
  enrollmentId: string,
  onLogs: (logs: LessonAttendanceLog[]) => void,
  onError?: (err: unknown) => void,
  options?: { assignedTeacherUid?: string }
): () => void {
  const path = `classes_enrollments/${enrollmentId}/lesson_logs`;
  const logsRef = collection(db, 'classes_enrollments', enrollmentId, 'lesson_logs');
  const q = options?.assignedTeacherUid
    ? query(logsRef, where('assigned_teacher_uid', '==', options.assignedTeacherUid))
    : query(logsRef, orderBy('session_number', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => parseLessonLog(d.id, d.data() as Record<string, unknown>));
      items.sort((a, b) => b.session_number - a.session_number || b.joined_at.getTime() - a.joined_at.getTime());
      onLogs(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Lesson logs listener error:', path, error);
      }
    }
  );
}

export async function fetchEnrollmentLessonLogs(
  enrollmentId: string,
  options?: { assignedTeacherUid?: string }
): Promise<LessonAttendanceLog[]> {
  const path = `classes_enrollments/${enrollmentId}/lesson_logs`;
  try {
    const logsRef = collection(db, 'classes_enrollments', enrollmentId, 'lesson_logs');
    const q = options?.assignedTeacherUid
      ? query(logsRef, where('assigned_teacher_uid', '==', options.assignedTeacherUid))
      : logsRef;
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => parseLessonLog(d.id, d.data() as Record<string, unknown>));
    items.sort((a, b) => b.session_number - a.session_number || b.joined_at.getTime() - a.joined_at.getTime());
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeTeacherStudentDossier(
  enrollmentId: string,
  onDossier: (dossier: TeacherStudentDossier | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `classes_enrollments/${enrollmentId}/teacher_dossier/private`;
  return onSnapshot(
    doc(db, 'classes_enrollments', enrollmentId, 'teacher_dossier', 'private'),
    (snap) => {
      if (!snap.exists()) {
        onDossier(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      onDossier({
        enrollment_id: String(data.enrollment_id || enrollmentId),
        provider_id: String(data.provider_id || ''),
        student_id: String(data.student_id || ''),
        payment_ledger_status:
          data.payment_ledger_status === 'paid' || data.payment_ledger_status === 'partial'
            ? data.payment_ledger_status
            : 'unpaid',
        agreed_fee: Number(data.agreed_fee) || 0,
        paid_amount: Number(data.paid_amount) || 0,
        currency: String(data.currency || 'EGP'),
        payment_notes: data.payment_notes ? String(data.payment_notes) : undefined,
        private_academic_notes: data.private_academic_notes
          ? String(data.private_academic_notes)
          : undefined,
        academy_admin_notes: data.academy_admin_notes
          ? String(data.academy_admin_notes)
          : undefined,
        next_focus_topic: data.next_focus_topic ? String(data.next_focus_topic) : undefined,
        updated_at: toDate(data.updated_at),
      });
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Teacher dossier listener error:', path, error);
      }
    }
  );
}

export function subscribeTeacherAcademicNote(
  enrollmentId: string,
  onNote: (note: TeacherAcademicNote | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `classes_enrollments/${enrollmentId}/teacher_dossier/teacher_notes`;
  return onSnapshot(
    doc(db, 'classes_enrollments', enrollmentId, 'teacher_dossier', 'teacher_notes'),
    (snap) => {
      if (!snap.exists()) {
        onNote(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      onNote({
        enrollment_id: String(data.enrollment_id || enrollmentId),
        provider_id: String(data.provider_id || ''),
        student_id: String(data.student_id || ''),
        assigned_teacher_uid: data.assigned_teacher_uid
          ? String(data.assigned_teacher_uid)
          : undefined,
        author_uid: String(data.author_uid || ''),
        author_name: String(data.author_name || ''),
        private_academic_notes: data.private_academic_notes
          ? String(data.private_academic_notes)
          : undefined,
        next_focus_topic: data.next_focus_topic ? String(data.next_focus_topic) : undefined,
        updated_at: toDate(data.updated_at),
      });
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Teacher academic notes listener error:', path, error);
      }
    }
  );
}

export async function fetchTeacherStudentDossier(
  enrollmentId: string
): Promise<TeacherStudentDossier | null> {
  const path = `classes_enrollments/${enrollmentId}/teacher_dossier/private`;
  try {
    const snap = await getDoc(
      doc(db, 'classes_enrollments', enrollmentId, 'teacher_dossier', 'private')
    );
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      enrollment_id: String(data.enrollment_id || enrollmentId),
      provider_id: String(data.provider_id || ''),
      student_id: String(data.student_id || ''),
      payment_ledger_status:
        data.payment_ledger_status === 'paid' || data.payment_ledger_status === 'partial'
          ? data.payment_ledger_status
          : 'unpaid',
      agreed_fee: Number(data.agreed_fee) || 0,
      paid_amount: Number(data.paid_amount) || 0,
      currency: String(data.currency || 'EGP'),
      payment_notes: data.payment_notes ? String(data.payment_notes) : undefined,
      private_academic_notes: data.private_academic_notes
        ? String(data.private_academic_notes)
        : undefined,
      academy_admin_notes: data.academy_admin_notes
        ? String(data.academy_admin_notes)
        : undefined,
      next_focus_topic: data.next_focus_topic ? String(data.next_focus_topic) : undefined,
      updated_at: toDate(data.updated_at),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchTeacherAcademicNote(
  enrollmentId: string
): Promise<TeacherAcademicNote | null> {
  const path = `classes_enrollments/${enrollmentId}/teacher_dossier/teacher_notes`;
  try {
    const snap = await getDoc(
      doc(db, 'classes_enrollments', enrollmentId, 'teacher_dossier', 'teacher_notes')
    );
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      enrollment_id: String(data.enrollment_id || enrollmentId),
      provider_id: String(data.provider_id || ''),
      student_id: String(data.student_id || ''),
      assigned_teacher_uid: data.assigned_teacher_uid
        ? String(data.assigned_teacher_uid)
        : undefined,
      author_uid: String(data.author_uid || ''),
      author_name: String(data.author_name || ''),
      private_academic_notes: data.private_academic_notes
        ? String(data.private_academic_notes)
        : undefined,
      next_focus_topic: data.next_focus_topic ? String(data.next_focus_topic) : undefined,
      updated_at: toDate(data.updated_at),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTeacherAcademicNote(params: {
  enrollment: ClassEnrollment;
  author: UserProfile;
  privateAcademicNotes?: string;
  nextFocusTopic?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.author.uid)) {
    throw new Error('غير مصرح بالوصول إلى ملاحظات المدرس الأكاديمية. / Unauthorized access to teacher academic notes.');
  }

  const cleanNotes = assertMaxLength(
    (params.privateAcademicNotes || '').trim(),
    6000,
    'الملاحظات الأكاديمية الخاصة',
    'Private academic notes'
  );
  const cleanNextFocus = assertMaxLength(
    (params.nextFocusTopic || '').trim(),
    600,
    'محور الحصة القادمة',
    'Next focus topic'
  );

  const payload: Record<string, unknown> = {
    enrollment_id: params.enrollment.id,
    provider_id: params.enrollment.provider_id,
    student_id: params.enrollment.student_id,
    author_uid: params.author.uid,
    author_name: clampStr(ensureMinName(params.author.full_name, 'Teacher'), 480),
    updated_at: serverTimestamp(),
  };
  if (params.enrollment.assigned_teacher_uid) {
    payload.assigned_teacher_uid = params.enrollment.assigned_teacher_uid;
  }
  if (cleanNotes) payload.private_academic_notes = cleanNotes;
  if (cleanNextFocus) payload.next_focus_topic = cleanNextFocus;

  const path = `classes_enrollments/${params.enrollment.id}/teacher_dossier/teacher_notes`;
  try {
    await setDoc(doc(db, 'classes_enrollments', params.enrollment.id, 'teacher_dossier', 'teacher_notes'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordStudentAutoAttendance(params: {
  enrollment: ClassEnrollment;
  studentUid: string;
}): Promise<{ recorded: boolean; sessionNumber: number }> {
  const { enrollment, studentUid } = params;
  if (
    enrollment.student_id !== studentUid ||
    enrollment.payment_status !== 'approved' ||
    (enrollment.attendance_status !== 'scheduled' && enrollment.attendance_status !== 'attended')
  ) {
    return { recorded: false, sessionNumber: enrollment.sessions_consumed || 0 };
  }

  await ensureFreshVerifiedToken();
  const path = `classes_enrollments/${enrollment.id}/lesson_logs`;

  try {
    const existingSnap = await getDocs(
      collection(db, 'classes_enrollments', enrollment.id, 'lesson_logs')
    );
    const existingLogs = existingSnap.docs.map((d) =>
      parseLessonLog(d.id, d.data() as Record<string, unknown>)
    );

    const nowMs = Date.now();
    const decision = shouldAutoRecordAttendance(
      existingLogs,
      nowMs,
      DEFAULT_ATTENDANCE_WINDOW_MINUTES
    );

    if (!decision.shouldRecord) {
      return {
        recorded: false,
        sessionNumber: decision.recentLog?.session_number || existingLogs.length,
      };
    }

    const logRef = doc(
      db,
      'classes_enrollments',
      enrollment.id,
      'lesson_logs',
      decision.deterministicLogId
    );

    const logPayload: Record<string, unknown> = {
      enrollment_id: enrollment.id,
      listing_id: enrollment.listing_id,
      provider_id: enrollment.provider_id,
      student_id: enrollment.student_id,
      session_number: Math.min(200, decision.nextSessionNumber),
      source: 'auto_join',
      attendance: 'present',
      joined_at: serverTimestamp(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (enrollment.assigned_teacher_uid) {
      logPayload.assigned_teacher_uid = enrollment.assigned_teacher_uid;
    }
    if (enrollment.enrollment_type === 'trial') {
      logPayload.is_trial_session = true;
    }

    await setDoc(logRef, logPayload);
    void tryLogUserActivity(
      studentUid,
      'classroom_auto_attendance',
      `Auto-recorded session #${decision.nextSessionNumber} for "${enrollment.listing_title}"`,
      { enrollment_id: enrollment.id, session_number: decision.nextSessionNumber }
    );

    return { recorded: true, sessionNumber: decision.nextSessionNumber };
  } catch (error) {
    console.warn('Auto attendance warning:', path, error);
    return { recorded: false, sessionNumber: enrollment.sessions_consumed || 0 };
  }
}

export async function updateEnrollmentPackageTotal(params: {
  enrollment: ClassEnrollment;
  providerUid: string;
  packageTotalSessions: number;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.providerUid) {
    throw new Error('فقط المعلم أو إدارة الأكاديمية يمكنه تعديل عدد حصص الباقة. / Only the instructor or academy admin can update package sessions.');
  }
  const cleanTotal = normalizePackageTotal(params.packageTotalSessions);
  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    package_total_sessions: cleanTotal,
    updated_at: serverTimestamp(),
  };
  if (
    params.enrollment.renewal_request_status === 'pending' &&
    cleanTotal >= (params.enrollment.package_total_sessions || 1)
  ) {
    patch.renewal_request_status = 'renewed' as RenewalRequestStatus;
  }
  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordManualSessionAttendance(params: {
  enrollment: ClassEnrollment;
  provider: UserProfile;
  attendance: LessonAttendanceValue;
  sessionDate?: Date;
  currentLogs: LessonAttendanceLog[];
}): Promise<string> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.provider.uid)) {
    throw new Error('فقط المعلم المسؤول يمكنه تسجيل الحضور يدوياً. / Only the authorized instructor can record manual attendance.');
  }
  if (params.enrollment.payment_status !== 'approved') {
    throw new Error('يرجى اعتماد إيصال الدفع أولاً قبل تسجيل الحضور. / Approve payment receipt before recording sessions.');
  }

  const maxSessionNum = params.currentLogs.reduce(
    (max, l) => (l.session_number > max ? l.session_number : max),
    0
  );
  const nextSessionNumber = Math.min(200, maxSessionNum + 1);
  const presentBefore = params.currentLogs.filter((l) => l.attendance === 'present').length;
  const nextConsumed = Math.min(
    200,
    presentBefore + (params.attendance === 'present' ? 1 : 0)
  );
  const logId = generateDocId('log');
  const joinedAt =
    params.sessionDate && !Number.isNaN(params.sessionDate.getTime())
      ? params.sessionDate
      : new Date();
  const path = `classes_enrollments/${params.enrollment.id}/lesson_logs/${logId}`;

  const isSub = isActingAsSubstituteOnEnrollment(params.enrollment, params.provider.uid);
  const logPayload: Record<string, unknown> = {
    enrollment_id: params.enrollment.id,
    listing_id: params.enrollment.listing_id,
    provider_id: params.enrollment.provider_id,
    student_id: params.enrollment.student_id,
    recorded_by_uid: params.provider.uid,
    recorded_by_name: clampStr(ensureMinName(params.provider.full_name, 'Teacher'), 480),
    session_number: nextSessionNumber,
    source: 'manual_teacher',
    attendance: params.attendance,
    joined_at: Timestamp.fromDate(joinedAt),
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (params.enrollment.assigned_teacher_uid) {
    logPayload.assigned_teacher_uid = params.enrollment.assigned_teacher_uid;
  }
  if (params.enrollment.assigned_teacher_id) {
    logPayload.teacher_id = params.enrollment.assigned_teacher_id;
  }
  if (params.enrollment.assigned_teacher_name) {
    logPayload.teacher_name = clampStr(params.enrollment.assigned_teacher_name, 480);
  } else if (params.provider.uid !== params.enrollment.provider_id) {
    logPayload.teacher_name = clampStr(ensureMinName(params.provider.full_name, 'Teacher'), 480);
  }
  if (params.enrollment.enrollment_type === 'trial') {
    logPayload.is_trial_session = true;
  }
  if (isSub) {
    logPayload.is_substitute = true;
    if (params.enrollment.assigned_teacher_uid) {
      logPayload.original_teacher_uid = params.enrollment.assigned_teacher_uid;
    }
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'classes_enrollments', params.enrollment.id, 'lesson_logs', logId), logPayload);

  if (params.enrollment.attendance_status !== 'completed') {
    const enrPatch: Record<string, unknown> = {
      sessions_consumed: nextConsumed,
      updated_at: serverTimestamp(),
    };
    if (params.attendance === 'present') {
      enrPatch.attendance_status = 'attended';
      enrPatch.last_attended_at = serverTimestamp();
      if (!isSub && params.enrollment.enrollment_type === 'trial' && params.enrollment.trial_status === 'scheduled') {
        enrPatch.trial_status = 'completed';
      }
    }
    batch.update(doc(db, 'classes_enrollments', params.enrollment.id), enrPatch);
  }

  try {
    await batch.commit();
    return logId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateLessonLogAttendance(params: {
  enrollment: ClassEnrollment;
  providerUid: string;
  log: LessonAttendanceLog;
  attendance: LessonAttendanceValue;
  currentLogs: LessonAttendanceLog[];
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.providerUid)) {
    throw new Error('فقط المعلم المسؤول يمكنه تعديل حالة الحضور. / Only the authorized instructor can update attendance.');
  }
  const path = `classes_enrollments/${params.enrollment.id}/lesson_logs/${params.log.id}`;
  const updatedLogs = params.currentLogs.map((l) =>
    l.id === params.log.id ? { ...l, attendance: params.attendance } : l
  );
  const presentCount = Math.min(
    200,
    updatedLogs.filter((l) => l.attendance === 'present').length
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'classes_enrollments', params.enrollment.id, 'lesson_logs', params.log.id), {
    attendance: params.attendance,
    updated_at: serverTimestamp(),
  });
  if (params.enrollment.attendance_status !== 'completed') {
    batch.update(doc(db, 'classes_enrollments', params.enrollment.id), {
      sessions_consumed: presentCount,
      updated_at: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveLessonFollowUp(params: {
  enrollment: ClassEnrollment;
  provider: UserProfile;
  targetLog?: LessonAttendanceLog | null;
  currentLogs: LessonAttendanceLog[];
  lessonSummary: string;
  studentRating?: number;
  teacherFeedback?: string;
  homeworkTitle?: string;
  homeworkInstructions?: string;
  homeworkDueAt?: Date | null;
  homeworkAttachment?: { url: string; name: string; contentType: string } | null;
  clearHomeworkAttachment?: boolean;
  notifyStudent?: boolean;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.provider.uid)) {
    throw new Error('فقط المعلم المسؤول يمكنه حفظ متابعة الحصة. / Only the authorized instructor can save lesson follow-up.');
  }
  if (params.enrollment.payment_status !== 'approved') {
    throw new Error('يرجى اعتماد إيصال الدفع أولاً. / Approve payment receipt before saving lesson follow-up.');
  }

  const cleanSummary = assertMaxLength(
    params.lessonSummary.trim(),
    4000,
    'ملخص الدرس',
    'Lesson summary'
  );
  const cleanFeedback = assertMaxLength(
    (params.teacherFeedback || '').trim(),
    2000,
    'تقييم وملاحظات الحصة',
    'Teacher feedback'
  );
  const cleanHwTitle = assertMaxLength(
    (params.homeworkTitle || '').trim(),
    320,
    'عنوان الواجب',
    'Homework title'
  );
  const cleanHwInstructions = assertMaxLength(
    (params.homeworkInstructions || '').trim(),
    4000,
    'تفاصيل الواجب',
    'Homework instructions'
  );
  const cleanRating =
    params.studentRating !== undefined && Number.isFinite(params.studentRating)
      ? Math.max(1, Math.min(5, Math.round(params.studentRating)))
      : undefined;

  const isUpdatingExisting = Boolean(params.targetLog);
  const logId = params.targetLog ? params.targetLog.id : generateDocId('log');
  const path = `classes_enrollments/${params.enrollment.id}/lesson_logs/${logId}`;
  const logRef = doc(db, 'classes_enrollments', params.enrollment.id, 'lesson_logs', logId);

  const followUpFields: Record<string, unknown> = {
    recorded_by_uid: params.provider.uid,
    recorded_by_name: clampStr(ensureMinName(params.provider.full_name, 'Teacher'), 480),
    follow_up_updated_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (cleanSummary) {
    followUpFields.lesson_summary = cleanSummary;
  } else if (isUpdatingExisting && params.targetLog?.lesson_summary !== undefined) {
    followUpFields.lesson_summary = deleteField();
  }
  if (cleanRating !== undefined) {
    followUpFields.student_rating = cleanRating;
  } else if (isUpdatingExisting && params.targetLog?.student_rating !== undefined) {
    followUpFields.student_rating = deleteField();
  }
  if (cleanFeedback) {
    followUpFields.teacher_feedback = cleanFeedback;
  } else if (isUpdatingExisting && params.targetLog?.teacher_feedback !== undefined) {
    followUpFields.teacher_feedback = deleteField();
  }
  if (cleanHwTitle) {
    followUpFields.homework_title = cleanHwTitle;
  } else if (isUpdatingExisting && params.targetLog?.homework_title !== undefined) {
    followUpFields.homework_title = deleteField();
  }
  if (cleanHwInstructions) {
    followUpFields.homework_instructions = cleanHwInstructions;
  } else if (isUpdatingExisting && params.targetLog?.homework_instructions !== undefined) {
    followUpFields.homework_instructions = deleteField();
  }
  if (params.homeworkDueAt && !Number.isNaN(params.homeworkDueAt.getTime())) {
    followUpFields.homework_due_at = Timestamp.fromDate(params.homeworkDueAt);
  } else if (isUpdatingExisting && params.targetLog?.homework_due_at !== undefined) {
    followUpFields.homework_due_at = deleteField();
  }

  if (params.homeworkAttachment?.url) {
    followUpFields.homework_attachment_url = sanitizeAttachmentUrl(
      params.homeworkAttachment.url,
      750000
    );
    followUpFields.homework_attachment_name = clampStr(
      params.homeworkAttachment.name || 'homework',
      480
    );
    followUpFields.homework_attachment_type = clampStr(
      params.homeworkAttachment.contentType || 'application/octet-stream',
      160
    );
  } else if (params.clearHomeworkAttachment && isUpdatingExisting) {
    if (params.targetLog?.homework_attachment_url !== undefined) {
      followUpFields.homework_attachment_url = deleteField();
    }
    if (params.targetLog?.homework_attachment_name !== undefined) {
      followUpFields.homework_attachment_name = deleteField();
    }
    if (params.targetLog?.homework_attachment_type !== undefined) {
      followUpFields.homework_attachment_type = deleteField();
    }
  }

  const isSub = isActingAsSubstituteOnEnrollment(params.enrollment, params.provider.uid);
  if (isSub) {
    followUpFields.is_substitute = true;
  }

  const batch = writeBatch(db);
  if (isUpdatingExisting) {
    batch.update(logRef, followUpFields);
  } else {
    const maxSessionNum = params.currentLogs.reduce(
      (max, l) => (l.session_number > max ? l.session_number : max),
      0
    );
    const nextSessionNumber = Math.min(200, maxSessionNum + 1);
    const presentBefore = params.currentLogs.filter((l) => l.attendance === 'present').length;
    const nextConsumed = Math.min(200, presentBefore + 1);

    const createPayload: Record<string, unknown> = {
      enrollment_id: params.enrollment.id,
      listing_id: params.enrollment.listing_id,
      provider_id: params.enrollment.provider_id,
      student_id: params.enrollment.student_id,
      recorded_by_uid: params.provider.uid,
      recorded_by_name: clampStr(ensureMinName(params.provider.full_name, 'Teacher'), 480),
      session_number: nextSessionNumber,
      source: 'manual_teacher',
      attendance: 'present',
      joined_at: serverTimestamp(),
      follow_up_updated_at: serverTimestamp(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (params.enrollment.assigned_teacher_uid) {
      createPayload.assigned_teacher_uid = params.enrollment.assigned_teacher_uid;
    }
    if (params.enrollment.assigned_teacher_id) {
      createPayload.teacher_id = params.enrollment.assigned_teacher_id;
    }
    if (params.enrollment.assigned_teacher_name) {
      createPayload.teacher_name = clampStr(params.enrollment.assigned_teacher_name, 480);
    } else if (params.provider.uid !== params.enrollment.provider_id) {
      createPayload.teacher_name = clampStr(ensureMinName(params.provider.full_name, 'Teacher'), 480);
    }
    if (params.enrollment.enrollment_type === 'trial') {
      createPayload.is_trial_session = true;
    }
    if (isSub) {
      createPayload.is_substitute = true;
      if (params.enrollment.assigned_teacher_uid) {
        createPayload.original_teacher_uid = params.enrollment.assigned_teacher_uid;
      }
    }
    if (cleanSummary) createPayload.lesson_summary = cleanSummary;
    if (cleanRating !== undefined) createPayload.student_rating = cleanRating;
    if (cleanFeedback) createPayload.teacher_feedback = cleanFeedback;
    if (cleanHwTitle) createPayload.homework_title = cleanHwTitle;
    if (cleanHwInstructions) createPayload.homework_instructions = cleanHwInstructions;
    if (params.homeworkDueAt && !Number.isNaN(params.homeworkDueAt.getTime())) {
      createPayload.homework_due_at = Timestamp.fromDate(params.homeworkDueAt);
    }
    if (params.homeworkAttachment?.url) {
      createPayload.homework_attachment_url = sanitizeAttachmentUrl(
        params.homeworkAttachment.url,
        750000
      );
      createPayload.homework_attachment_name = clampStr(
        params.homeworkAttachment.name || 'homework',
        480
      );
      createPayload.homework_attachment_type = clampStr(
        params.homeworkAttachment.contentType || 'application/octet-stream',
        160
      );
    }

    batch.set(logRef, createPayload);
    if (params.enrollment.attendance_status !== 'completed') {
      const enrPatch: Record<string, unknown> = {
        attendance_status: 'attended',
        sessions_consumed: nextConsumed,
        last_attended_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (!isSub && params.enrollment.enrollment_type === 'trial' && params.enrollment.trial_status === 'scheduled') {
        enrPatch.trial_status = 'completed';
      }
      batch.update(doc(db, 'classes_enrollments', params.enrollment.id), enrPatch);
    }
  }

  try {
    await batch.commit();
    if (params.notifyStudent !== false) {
      const senderName = ensureMinName(
        params.provider.full_name,
        params.enrollment.assigned_teacher_name || params.enrollment.provider_name
      );
      const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
      await createNotification({
        recipient_id: params.enrollment.student_id,
        sender_id: params.provider.uid,
        sender_name: senderName,
        type: 'general',
        title: `متابعة ما بعد الحصة والواجب: ${shortTitle}`,
        body: cleanHwTitle
          ? `أضاف ${senderName} ملخص الدرس والواجب «${cleanHwTitle}» في فصلك.`
          : `أضاف ${senderName} ملخص الدرس وتقييم الحصة في فصلك.`,
        target_section: 'classroom',
        related_id: params.enrollment.id,
      });
    }
    return logId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTeacherStudentDossier(params: {
  enrollment: ClassEnrollment;
  providerUid: string;
  paymentLedgerStatus: BillingLedgerStatus;
  agreedFee: number;
  paidAmount: number;
  currency: string;
  paymentNotes?: string;
  privateAcademicNotes?: string;
  academyAdminNotes?: string;
  nextFocusTopic?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.providerUid) {
    throw new Error('غير مصرح بالوصول إلى ملف الطالب الخاص. / Unauthorized access to private student dossier.');
  }

  const agreedFee = Math.max(0, Math.min(10000000, Number(params.agreedFee) || 0));
  const paidAmount = Math.max(0, Math.min(10000000, Number(params.paidAmount) || 0));
  const cleanCurrency = clampStr((params.currency || 'EGP').trim() || 'EGP', 16);
  const cleanPaymentNotes = assertMaxLength(
    (params.paymentNotes || '').trim(),
    1500,
    'ملاحظات السداد',
    'Payment notes'
  );
  const cleanPrivateNotes = assertMaxLength(
    (params.privateAcademicNotes || '').trim(),
    6000,
    'الملاحظات الأكاديمية الخاصة',
    'Private academic notes'
  );
  const cleanAcademyNotes = assertMaxLength(
    (params.academyAdminNotes || '').trim(),
    6000,
    'ملاحظات إدارة الأكاديمية',
    'Academy admin notes'
  );
  const cleanNextFocus = assertMaxLength(
    (params.nextFocusTopic || '').trim(),
    600,
    'محور الحصة القادمة',
    'Next focus topic'
  );

  const payload: Record<string, unknown> = {
    enrollment_id: params.enrollment.id,
    provider_id: params.enrollment.provider_id,
    student_id: params.enrollment.student_id,
    payment_ledger_status: params.paymentLedgerStatus,
    agreed_fee: Math.round(agreedFee * 100) / 100,
    paid_amount: Math.round(paidAmount * 100) / 100,
    currency: cleanCurrency,
    updated_at: serverTimestamp(),
  };
  if (cleanPaymentNotes) payload.payment_notes = cleanPaymentNotes;
  if (cleanPrivateNotes) payload.private_academic_notes = cleanPrivateNotes;
  if (cleanAcademyNotes) payload.academy_admin_notes = cleanAcademyNotes;
  if (cleanNextFocus) payload.next_focus_topic = cleanNextFocus;

  const path = `classes_enrollments/${params.enrollment.id}/teacher_dossier/private`;
  try {
    await setDoc(doc(db, 'classes_enrollments', params.enrollment.id, 'teacher_dossier', 'private'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =====================================================================
// Academy Management: Teachers Roster, Direct/Trial Enrollments & Conversion
// =====================================================================

export function parseAcademyTeacher(id: string, data: Record<string, unknown>): AcademyTeacher {
  const inviteStatusRaw = String(data.invite_status || '');
  const inviteStatus: AcademyTeacherInviteStatus =
    inviteStatusRaw === 'linked' || inviteStatusRaw === 'invited' || inviteStatusRaw === 'unlinked'
      ? inviteStatusRaw
      : data.teacher_uid
        ? 'linked'
        : 'unlinked';

  return {
    id,
    academy_id: String(data.academy_id || ''),
    academy_name: String(data.academy_name || ''),
    teacher_name: String(data.teacher_name || ''),
    specialty: String(data.specialty || ''),
    branch_name: data.branch_name ? String(data.branch_name) : undefined,
    teacher_uid: data.teacher_uid ? String(data.teacher_uid) : undefined,
    teacher_username: data.teacher_username ? String(data.teacher_username) : undefined,
    join_code: data.join_code ? String(data.join_code) : undefined,
    invite_status: inviteStatus,
    invited_uid: data.invited_uid ? String(data.invited_uid) : undefined,
    invited_email_hash: data.invited_email_hash ? String(data.invited_email_hash) : undefined,
    joined_at: data.joined_at ? toDate(data.joined_at) : undefined,
    status: data.status === 'inactive' ? 'inactive' : 'active',
    private_notes: data.private_notes ? String(data.private_notes) : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export function subscribeAcademyTeachers(
  academyUid: string,
  onTeachers: (teachers: AcademyTeacher[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'academy_teachers';
  const q = query(collection(db, 'academy_teachers'), where('academy_id', '==', academyUid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        parseAcademyTeacher(d.id, d.data() as Record<string, unknown>)
      );
      items.sort((a, b) => a.teacher_name.localeCompare(b.teacher_name));
      onTeachers(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Academy teachers listener warning:', path, error);
      }
    }
  );
}

export function subscribeTeacherAcademyMemberships(
  teacherUid: string,
  onMemberships: (memberships: AcademyTeacher[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!teacherUid) {
    onMemberships([]);
    return () => {};
  }
  const linkedMap = new Map<string, AcademyTeacher>();
  const invitedMap = new Map<string, AcademyTeacher>();

  const emitMerged = () => {
    const merged = new Map<string, AcademyTeacher>();
    invitedMap.forEach((v, k) => merged.set(k, v));
    linkedMap.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort((a, b) =>
      a.academy_name.localeCompare(b.academy_name)
    );
    onMemberships(list);
  };

  const unsubLinked = onSnapshot(
    query(collection(db, 'academy_teachers'), where('teacher_uid', '==', teacherUid)),
    (snap) => {
      linkedMap.clear();
      snap.docs.forEach((d) => {
        linkedMap.set(d.id, parseAcademyTeacher(d.id, d.data() as Record<string, unknown>));
      });
      emitMerged();
    },
    (error) => {
      if (onError) onError(error);
      else console.warn('Teacher linked academy memberships warning:', error);
    }
  );

  const unsubInvited = onSnapshot(
    query(collection(db, 'academy_teachers'), where('invited_uid', '==', teacherUid)),
    (snap) => {
      invitedMap.clear();
      snap.docs.forEach((d) => {
        invitedMap.set(d.id, parseAcademyTeacher(d.id, d.data() as Record<string, unknown>));
      });
      emitMerged();
    },
    (error) => {
      if (onError) onError(error);
      else console.warn('Teacher invited academy memberships warning:', error);
    }
  );

  return () => {
    unsubLinked();
    unsubInvited();
  };
}

export async function fetchTeacherAcademyMemberships(
  teacherUid: string
): Promise<AcademyTeacher[]> {
  if (!teacherUid) return [];
  const [linkedSnap, invitedSnap] = await Promise.all([
    getDocs(query(collection(db, 'academy_teachers'), where('teacher_uid', '==', teacherUid))),
    getDocs(query(collection(db, 'academy_teachers'), where('invited_uid', '==', teacherUid))),
  ]);
  const merged = new Map<string, AcademyTeacher>();
  invitedSnap.docs.forEach((d) => {
    merged.set(d.id, parseAcademyTeacher(d.id, d.data() as Record<string, unknown>));
  });
  linkedSnap.docs.forEach((d) => {
    merged.set(d.id, parseAcademyTeacher(d.id, d.data() as Record<string, unknown>));
  });
  return Array.from(merged.values()).sort((a, b) =>
    a.academy_name.localeCompare(b.academy_name)
  );
}

async function allocateUniqueAcademyJoinCode(): Promise<string> {
  for (let i = 0; i < 6; i += 1) {
    const candidate = generateAcademyJoinCode();
    try {
      const snap = await getDoc(doc(db, 'academy_invite_codes', candidate));
      if (!snap.exists()) return candidate;
    } catch {
      return candidate;
    }
  }
  return generateAcademyJoinCode();
}

export async function createAcademyTeacher(params: {
  academy: UserProfile;
  teacherName: string;
  specialty: string;
  branchName?: string;
  teacherUsername?: string;
  teacherIdentifier?: string;
  linkMode?: 'direct' | 'invite';
  status?: AcademyTeacherStatus;
  privateNotes?: string;
}): Promise<AcademyTeacher> {
  await ensureFreshVerifiedToken();
  if (params.academy.role !== 'academy') {
    throw new Error('هذه الميزة متاحة لحسابات الأكاديميات فقط. / This feature is available for academy accounts only.');
  }

  const cleanName = assertMaxLength(params.teacherName.trim(), 480, 'اسم المدرس', 'Teacher name');
  if (Array.from(cleanName).length < 2) {
    throw new Error('يجب أن لا يقل اسم المدرس عن حرفين. / Teacher name must be at least 2 characters.');
  }
  const cleanSpecialty = assertMaxLength(params.specialty.trim(), 320, 'التخصص', 'Specialty');
  if (!cleanSpecialty) {
    throw new Error('يرجى إدخال التخصص الدراسي للمدرس. / Please enter the teacher specialty.');
  }
  const cleanBranch = assertMaxLength((params.branchName || '').trim(), 320, 'الفرع', 'Branch name');
  const cleanNotes = assertMaxLength((params.privateNotes || '').trim(), 3000, 'ملاحظات الإدارة', 'Private notes');
  const nextStatus: AcademyTeacherStatus = params.status === 'inactive' ? 'inactive' : 'active';

  const rawIdentifier = (params.teacherIdentifier ?? params.teacherUsername ?? '').trim();
  const effectiveMode: 'direct' | 'invite' = params.linkMode || (rawIdentifier ? 'direct' : 'invite');

  let resolvedUid: string | undefined;
  let resolvedUsername: string | undefined;
  let invitedUid: string | undefined;
  let invitedEmailHash: string | undefined;
  let inviteStatus: AcademyTeacherInviteStatus = effectiveMode === 'invite' ? 'invited' : 'unlinked';

  if (rawIdentifier) {
    const resolved = await resolveTeacherAccountIdentifier(rawIdentifier);
    if (resolved.user) {
      if (resolved.user.uid === params.academy.uid) {
        throw new Error('لا يمكن ربط حساب الأكاديمية نفسه كمدرس فرعي. / Cannot link the academy account itself as an assigned teacher.');
      }
      if (effectiveMode === 'direct') {
        resolvedUid = resolved.user.uid;
        resolvedUsername = resolved.user.username;
        inviteStatus = 'linked';
      } else {
        invitedUid = resolved.user.uid;
        if (resolved.emailHash) invitedEmailHash = resolved.emailHash;
        inviteStatus = 'invited';
      }
    } else if (effectiveMode === 'invite' && resolved.kind === 'email' && resolved.emailHash) {
      invitedEmailHash = resolved.emailHash;
      inviteStatus = 'invited';
    } else {
      throw new Error(
        `لم يتم العثور على حساب منصة مطابق لـ (${rawIdentifier}). يمكنك مسح الحقل لإصدار كود دعوة عام يرسله للمدرس. / No platform account matched "${rawIdentifier}". Leave empty to generate a join code instead.`
      );
    }
  }

  const id = generateDocId('tch');
  const joinCode = await allocateUniqueAcademyJoinCode();
  const path = `academy_teachers/${id}`;
  const academyName = clampStr(ensureMinName(params.academy.full_name, 'Academy'), 480);

  const payload: Record<string, unknown> = {
    academy_id: params.academy.uid,
    academy_name: academyName,
    teacher_name: cleanName,
    specialty: cleanSpecialty,
    join_code: joinCode,
    invite_status: inviteStatus,
    status: nextStatus,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (cleanBranch) payload.branch_name = cleanBranch;
  if (resolvedUid) {
    payload.teacher_uid = resolvedUid;
    payload.joined_at = serverTimestamp();
  }
  if (resolvedUsername && isValidUsernameFormat(resolvedUsername)) {
    payload.teacher_username = resolvedUsername;
  }
  if (invitedUid) payload.invited_uid = invitedUid;
  if (invitedEmailHash) payload.invited_email_hash = invitedEmailHash;
  if (cleanNotes) payload.private_notes = cleanNotes;

  const inviteCodePayload: Record<string, unknown> = {
    code: joinCode,
    teacher_doc_id: id,
    academy_id: params.academy.uid,
    academy_name: academyName,
    specialty: cleanSpecialty,
    status: nextStatus,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'academy_teachers', id), payload);
    batch.set(doc(db, 'academy_invite_codes', joinCode), inviteCodePayload);
    await batch.commit();

    if (inviteStatus === 'linked' && resolvedUid) {
      void createNotification({
        recipient_id: resolvedUid,
        sender_id: params.academy.uid,
        sender_name: academyName,
        type: 'group_added',
        title: `انضممت كمدرس في ${academyName}`,
        body: `ربطت ${academyName} حسابك ضمن طاقم المدرسين (${cleanSpecialty}). ستظهر حصصك المسندة في الفصل الدراسي.`,
        target_section: 'classroom',
        related_id: id,
      });
    } else if (inviteStatus === 'invited' && invitedUid) {
      void createNotification({
        recipient_id: invitedUid,
        sender_id: params.academy.uid,
        sender_name: academyName,
        type: 'group_added',
        title: `دعوة انضمام من ${academyName}`,
        body: `دعتك ${academyName} للانضمام كمدرس (${cleanSpecialty}). كود الانضمام: ${joinCode}`,
        target_section: 'classroom',
        related_id: id,
      });
    }

    const now = new Date();
    return {
      id,
      academy_id: params.academy.uid,
      academy_name: academyName,
      teacher_name: cleanName,
      specialty: cleanSpecialty,
      branch_name: cleanBranch || undefined,
      teacher_uid: resolvedUid,
      teacher_username: resolvedUsername,
      join_code: joinCode,
      invite_status: inviteStatus,
      invited_uid: invitedUid,
      invited_email_hash: invitedEmailHash,
      joined_at: resolvedUid ? now : undefined,
      status: nextStatus,
      private_notes: cleanNotes || undefined,
      created_at: now,
      updated_at: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncLinkedTeacherToEnrollments(
  academyUid: string,
  teacher: Pick<AcademyTeacher, 'id' | 'teacher_uid' | 'teacher_name'>,
  candidateEnrollments?: ClassEnrollment[]
): Promise<number> {
  if (!teacher.teacher_uid) return 0;
  await ensureFreshVerifiedToken();
  let enrollmentsToSyncIds: string[] = [];
  if (candidateEnrollments) {
    enrollmentsToSyncIds = candidateEnrollments
      .filter(
        (enr) =>
          enr.provider_id === academyUid &&
          !enr.is_deleted &&
          enr.assigned_teacher_id === teacher.id &&
          enr.assigned_teacher_uid !== teacher.teacher_uid
      )
      .map((enr) => enr.id);
  } else {
    const snap = await getDocs(
      query(
        collection(db, 'classes_enrollments'),
        where('provider_id', '==', academyUid),
        where('assigned_teacher_id', '==', teacher.id)
      )
    );
    enrollmentsToSyncIds = snap.docs
      .filter((d) => {
        const data = d.data() as Record<string, unknown>;
        return !data.is_deleted && data.assigned_teacher_uid !== teacher.teacher_uid;
      })
      .map((d) => d.id);
  }

  if (enrollmentsToSyncIds.length === 0) return 0;

  let synced = 0;
  for (const enrId of enrollmentsToSyncIds) {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'classes_enrollments', enrId), {
        assigned_teacher_uid: teacher.teacher_uid,
        assigned_teacher_name: clampStr(teacher.teacher_name, 480),
        updated_at: serverTimestamp(),
      });

      const logsSnap = await getDocs(
        collection(db, 'classes_enrollments', enrId, 'lesson_logs')
      );
      logsSnap.docs.forEach((logDoc) => {
        const logData = logDoc.data() as Record<string, unknown>;
        if (logData.assigned_teacher_uid !== teacher.teacher_uid) {
          batch.update(logDoc.ref, {
            assigned_teacher_uid: teacher.teacher_uid,
            updated_at: serverTimestamp(),
          });
        }
      });

      const notesRef = doc(
        db,
        'classes_enrollments',
        enrId,
        'teacher_dossier',
        'teacher_notes'
      );
      const notesSnap = await getDoc(notesRef);
      if (notesSnap.exists()) {
        const notesData = notesSnap.data() as Record<string, unknown>;
        if (notesData.assigned_teacher_uid !== teacher.teacher_uid) {
          batch.update(notesRef, {
            assigned_teacher_uid: teacher.teacher_uid,
            updated_at: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      synced += 1;
    } catch (err) {
      console.warn('Could not sync linked teacher uid to enrollment:', enrId, err);
    }
  }
  return synced;
}

export async function syncLinkedTeacherToCourseGroups(
  academyUid: string,
  teacher: Pick<AcademyTeacher, 'id' | 'teacher_uid' | 'teacher_name'>,
  candidateGroups?: CourseGroup[]
): Promise<number> {
  if (!teacher.teacher_uid) return 0;
  await ensureFreshVerifiedToken();
  let groupIdsToSync: string[] = [];
  if (candidateGroups) {
    groupIdsToSync = candidateGroups
      .filter(
        (grp) =>
          grp.provider_id === academyUid &&
          !grp.is_deleted &&
          grp.assigned_teacher_id === teacher.id &&
          grp.assigned_teacher_uid !== teacher.teacher_uid
      )
      .map((grp) => grp.id);
  } else {
    const snap = await getDocs(
      query(
        collection(db, 'course_groups'),
        where('provider_id', '==', academyUid),
        where('assigned_teacher_id', '==', teacher.id)
      )
    );
    groupIdsToSync = snap.docs
      .filter((d) => {
        const data = d.data() as Record<string, unknown>;
        return !data.is_deleted && data.assigned_teacher_uid !== teacher.teacher_uid;
      })
      .map((d) => d.id);
  }

  if (groupIdsToSync.length === 0) return 0;

  let synced = 0;
  for (const grpId of groupIdsToSync) {
    try {
      await updateDoc(doc(db, 'course_groups', grpId), {
        assigned_teacher_uid: teacher.teacher_uid,
        assigned_teacher_name: clampStr(teacher.teacher_name, 480),
        updated_at: serverTimestamp(),
      });
      synced += 1;
    } catch (err) {
      console.warn('Could not sync linked teacher uid to course group:', grpId, err);
    }
  }
  return synced;
}

export async function updateAcademyTeacher(params: {
  existingTeacher: AcademyTeacher;
  academy: UserProfile;
  teacherName: string;
  specialty: string;
  branchName?: string;
  teacherUsername?: string;
  teacherIdentifier?: string;
  linkMode?: 'direct' | 'invite';
  status: AcademyTeacherStatus;
  privateNotes?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.existingTeacher.academy_id !== params.academy.uid) {
    throw new Error('غير مصرح بتعديل بيانات هذا المدرس. / Unauthorized to modify this teacher.');
  }

  const cleanName = assertMaxLength(params.teacherName.trim(), 480, 'اسم المدرس', 'Teacher name');
  if (Array.from(cleanName).length < 2) {
    throw new Error('يجب أن لا يقل اسم المدرس عن حرفين. / Teacher name must be at least 2 characters.');
  }
  const cleanSpecialty = assertMaxLength(params.specialty.trim(), 320, 'التخصص', 'Specialty');
  if (!cleanSpecialty) {
    throw new Error('يرجى إدخال التخصص الدراسي للمدرس. / Please enter the teacher specialty.');
  }
  const cleanBranch = assertMaxLength((params.branchName || '').trim(), 320, 'الفرع', 'Branch name');
  const cleanNotes = assertMaxLength((params.privateNotes || '').trim(), 3000, 'ملاحظات الإدارة', 'Private notes');
  const nextStatus: AcademyTeacherStatus = params.status === 'inactive' ? 'inactive' : 'active';
  const academyName = clampStr(
    ensureMinName(params.academy.full_name, params.existingTeacher.academy_name),
    480
  );

  const rawIdentifier = (params.teacherIdentifier ?? params.teacherUsername ?? '').trim();
  const effectiveMode: 'direct' | 'invite' =
    params.linkMode || (params.existingTeacher.teacher_uid ? 'direct' : rawIdentifier ? 'direct' : 'invite');

  let resolvedUid: string | undefined;
  let resolvedUsername: string | undefined;
  let invitedUid: string | undefined;
  let invitedEmailHash: string | undefined;
  let inviteStatus: AcademyTeacherInviteStatus = params.existingTeacher.invite_status || 'unlinked';

  if (rawIdentifier) {
    const cleanNorm = normalizeUsername(rawIdentifier);
    if (
      params.existingTeacher.teacher_uid &&
      (rawIdentifier === params.existingTeacher.teacher_uid ||
        (params.existingTeacher.teacher_username && cleanNorm === params.existingTeacher.teacher_username))
    ) {
      resolvedUid = params.existingTeacher.teacher_uid;
      resolvedUsername = params.existingTeacher.teacher_username;
      inviteStatus = 'linked';
    } else if (
      params.existingTeacher.invited_uid &&
      rawIdentifier === params.existingTeacher.invited_uid &&
      effectiveMode === 'invite'
    ) {
      invitedUid = params.existingTeacher.invited_uid;
      invitedEmailHash = params.existingTeacher.invited_email_hash;
      inviteStatus = 'invited';
    } else {
      const resolved = await resolveTeacherAccountIdentifier(rawIdentifier);
      if (resolved.user) {
        if (resolved.user.uid === params.academy.uid) {
          throw new Error('لا يمكن ربط حساب الأكاديمية نفسه كمدرس فرعي. / Cannot link the academy account itself as an assigned teacher.');
        }
        if (effectiveMode === 'direct') {
          resolvedUid = resolved.user.uid;
          resolvedUsername = resolved.user.username;
          inviteStatus = 'linked';
        } else {
          invitedUid = resolved.user.uid;
          if (resolved.emailHash) invitedEmailHash = resolved.emailHash;
          inviteStatus = 'invited';
        }
      } else if (effectiveMode === 'invite' && resolved.kind === 'email' && resolved.emailHash) {
        invitedEmailHash = resolved.emailHash;
        inviteStatus = 'invited';
      } else {
        throw new Error(
          `لم يتم العثور على حساب منصة مطابق لـ (${rawIdentifier}). / No platform account matched "${rawIdentifier}".`
        );
      }
    }
  } else {
    inviteStatus = effectiveMode === 'invite' ? 'invited' : 'unlinked';
  }

  const joinCode =
    params.existingTeacher.join_code && isValidAcademyJoinCodeFormat(params.existingTeacher.join_code)
      ? params.existingTeacher.join_code
      : await allocateUniqueAcademyJoinCode();

  const path = `academy_teachers/${params.existingTeacher.id}`;
  const patch: Record<string, unknown> = {
    academy_name: academyName,
    teacher_name: cleanName,
    specialty: cleanSpecialty,
    join_code: joinCode,
    invite_status: inviteStatus,
    status: nextStatus,
    updated_at: serverTimestamp(),
  };

  if (cleanBranch) {
    patch.branch_name = cleanBranch;
  } else if (params.existingTeacher.branch_name !== undefined) {
    patch.branch_name = deleteField();
  }

  if (resolvedUid) {
    patch.teacher_uid = resolvedUid;
    if (!params.existingTeacher.joined_at) {
      patch.joined_at = serverTimestamp();
    }
    if (resolvedUsername && isValidUsernameFormat(resolvedUsername)) {
      patch.teacher_username = resolvedUsername;
    } else if (params.existingTeacher.teacher_username !== undefined) {
      patch.teacher_username = deleteField();
    }
  } else {
    if (params.existingTeacher.teacher_uid !== undefined) {
      patch.teacher_uid = deleteField();
    }
    if (params.existingTeacher.teacher_username !== undefined) {
      patch.teacher_username = deleteField();
    }
  }

  if (invitedUid) {
    patch.invited_uid = invitedUid;
  } else if (params.existingTeacher.invited_uid !== undefined) {
    patch.invited_uid = deleteField();
  }

  if (invitedEmailHash) {
    patch.invited_email_hash = invitedEmailHash;
  } else if (params.existingTeacher.invited_email_hash !== undefined) {
    patch.invited_email_hash = deleteField();
  }

  if (cleanNotes) {
    patch.private_notes = cleanNotes;
  } else if (params.existingTeacher.private_notes !== undefined) {
    patch.private_notes = deleteField();
  }

  try {
    const codeRef = doc(db, 'academy_invite_codes', joinCode);
    const codeSnap = await getDoc(codeRef);
    const batch = writeBatch(db);
    batch.update(doc(db, 'academy_teachers', params.existingTeacher.id), patch);
    if (codeSnap.exists()) {
      batch.update(codeRef, {
        academy_name: academyName,
        specialty: cleanSpecialty,
        status: nextStatus,
        updated_at: serverTimestamp(),
      });
    } else {
      batch.set(codeRef, {
        code: joinCode,
        teacher_doc_id: params.existingTeacher.id,
        academy_id: params.academy.uid,
        academy_name: academyName,
        specialty: cleanSpecialty,
        status: nextStatus,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await batch.commit();

    if (resolvedUid && resolvedUid !== params.existingTeacher.teacher_uid) {
      void syncLinkedTeacherToEnrollments(params.academy.uid, {
        id: params.existingTeacher.id,
        teacher_uid: resolvedUid,
        teacher_name: cleanName,
      });
      void createNotification({
        recipient_id: resolvedUid,
        sender_id: params.academy.uid,
        sender_name: academyName,
        type: 'group_added',
        title: `انضممت كمدرس في ${academyName}`,
        body: `ربطت ${academyName} حسابك ضمن طاقم المدرسين (${cleanSpecialty}).`,
        target_section: 'classroom',
        related_id: params.existingTeacher.id,
      });
    } else if (invitedUid && invitedUid !== params.existingTeacher.invited_uid) {
      void createNotification({
        recipient_id: invitedUid,
        sender_id: params.academy.uid,
        sender_name: academyName,
        type: 'group_added',
        title: `دعوة انضمام من ${academyName}`,
        body: `دعتك ${academyName} للانضمام كمدرس (${cleanSpecialty}). كود الانضمام: ${joinCode}`,
        target_section: 'classroom',
        related_id: params.existingTeacher.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAcademyTeacher(
  teacherOrId: string | Pick<AcademyTeacher, 'id' | 'join_code'>
): Promise<void> {
  await ensureFreshVerifiedToken();
  const teacherId = typeof teacherOrId === 'string' ? teacherOrId : teacherOrId.id;
  const knownCode = typeof teacherOrId === 'string' ? undefined : teacherOrId.join_code;
  const path = `academy_teachers/${teacherId}`;
  try {
    let joinCode = knownCode;
    if (!joinCode) {
      const snap = await getDoc(doc(db, 'academy_teachers', teacherId));
      if (snap.exists()) {
        const data = snap.data() as { join_code?: unknown };
        if (typeof data.join_code === 'string') joinCode = data.join_code;
      }
    }
    const batch = writeBatch(db);
    batch.delete(doc(db, 'academy_teachers', teacherId));
    if (joinCode && isValidAcademyJoinCodeFormat(joinCode)) {
      batch.delete(doc(db, 'academy_invite_codes', joinCode));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function acceptAcademyTeacherInvite(params: {
  teacherDoc: AcademyTeacher;
  teacherProfile: UserProfile;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.teacherDoc.academy_id === params.teacherProfile.uid) {
    throw new Error('لا يمكن قبول دعوة الأكاديمية الخاصة بك. / Cannot accept your own academy invite.');
  }
  if (params.teacherDoc.status === 'inactive') {
    throw new Error('هذا الملف متوقف حالياً من قِبل الأكاديمية. / This teacher slot is currently paused by the academy.');
  }
  if (params.teacherDoc.teacher_uid && params.teacherDoc.teacher_uid !== params.teacherProfile.uid) {
    throw new Error('تم ربط هذا السجل بحساب مدرس آخر بالفعل. / This teacher slot is already linked to another account.');
  }

  const path = `academy_teachers/${params.teacherDoc.id}`;
  const patch: Record<string, unknown> = {
    teacher_uid: params.teacherProfile.uid,
    invite_status: 'linked',
    joined_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (params.teacherProfile.username && isValidUsernameFormat(params.teacherProfile.username)) {
    patch.teacher_username = normalizeUsername(params.teacherProfile.username);
  }
  if (params.teacherDoc.invited_uid && params.teacherDoc.invited_uid === params.teacherProfile.uid) {
    patch.invited_uid = params.teacherProfile.uid;
  }

  try {
    await updateDoc(doc(db, 'academy_teachers', params.teacherDoc.id), patch);
    const teacherDisplayName = ensureMinName(params.teacherProfile.full_name, params.teacherDoc.teacher_name);

    void createNotification({
      recipient_id: params.teacherDoc.academy_id,
      sender_id: params.teacherProfile.uid,
      sender_name: teacherDisplayName,
      type: 'group_added',
      title: `انضم المدرس: ${teacherDisplayName}`,
      body: `قبل ${teacherDisplayName} دعوة الانضمام للأكاديمية في تخصص (${params.teacherDoc.specialty}).`,
      target_section: 'classroom',
      related_id: params.teacherDoc.id,
    });

    void createNotification({
      recipient_id: params.teacherProfile.uid,
      sender_id: params.teacherProfile.uid,
      sender_name: ensureMinName(params.teacherDoc.academy_name, 'Academy'),
      type: 'group_added',
      allowSelf: true,
      title: `انضممت إلى ${params.teacherDoc.academy_name}`,
      body: `تم ربط حسابك كمدرس (${params.teacherDoc.specialty}) لدى ${params.teacherDoc.academy_name}.`,
      target_section: 'classroom',
      related_id: params.teacherDoc.id,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function redeemAcademyJoinCode(params: {
  code: string;
  teacherProfile: UserProfile;
}): Promise<AcademyTeacher> {
  await ensureFreshVerifiedToken();
  const normalized = normalizeAcademyJoinCode(params.code);
  if (!isValidAcademyJoinCodeFormat(normalized)) {
    throw new Error('صيغة كود الانضمام غير صحيحة (مثال: SILA-XXXXXX). / Invalid join code format (e.g. SILA-XXXXXX).');
  }

  const codePath = `academy_invite_codes/${normalized}`;
  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'academy_invite_codes', normalized));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, codePath);
  }
  if (!codeSnap.exists()) {
    throw new Error('كود الانضمام غير موجود أو منتهي الصلاحية. / Join code was not found or is no longer valid.');
  }
  const codeData = codeSnap.data() as {
    teacher_doc_id?: string;
    academy_id?: string;
    status?: string;
  };
  if (codeData.academy_id === params.teacherProfile.uid) {
    throw new Error('لا يمكنك استخدام كود دعوة منشأ من نفس حساب الأكاديمية. / You cannot redeem an invite code created by your own academy.');
  }
  if (codeData.status === 'inactive') {
    throw new Error('هذا الكود متوقف حالياً من قِبل الأكاديمية. / This invite code is currently paused by the academy.');
  }
  const teacherDocId = String(codeData.teacher_doc_id || '');
  if (!teacherDocId) {
    throw new Error('بيانات كود الانضمام غير مكتملة. / Incomplete invite code record.');
  }

  const teacherPath = `academy_teachers/${teacherDocId}`;
  const patch: Record<string, unknown> = {
    teacher_uid: params.teacherProfile.uid,
    invite_status: 'linked',
    joined_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (params.teacherProfile.username && isValidUsernameFormat(params.teacherProfile.username)) {
    patch.teacher_username = normalizeUsername(params.teacherProfile.username);
  }

  try {
    await updateDoc(doc(db, 'academy_teachers', teacherDocId), patch);
    const updatedSnap = await getDoc(doc(db, 'academy_teachers', teacherDocId));
    if (!updatedSnap.exists()) {
      throw new Error('تعذر تحميل ملف المدرس بعد الربط. / Could not load teacher record after linking.');
    }
    const linkedTeacher = parseAcademyTeacher(
      updatedSnap.id,
      updatedSnap.data() as Record<string, unknown>
    );

    const teacherDisplayName = ensureMinName(
      params.teacherProfile.full_name,
      linkedTeacher.teacher_name
    );
    void createNotification({
      recipient_id: linkedTeacher.academy_id,
      sender_id: params.teacherProfile.uid,
      sender_name: teacherDisplayName,
      type: 'group_added',
      title: `انضم المدرس بكود الدعوة: ${teacherDisplayName}`,
      body: `انضم ${teacherDisplayName} إلى ${linkedTeacher.academy_name} عبر كود الانضمام (${normalized}).`,
      target_section: 'classroom',
      related_id: linkedTeacher.id,
    });

    void createNotification({
      recipient_id: params.teacherProfile.uid,
      sender_id: params.teacherProfile.uid,
      sender_name: ensureMinName(linkedTeacher.academy_name, 'Academy'),
      type: 'group_added',
      allowSelf: true,
      title: `انضممت إلى ${linkedTeacher.academy_name}`,
      body: `تم تفعيل عضويتك كمدرس (${linkedTeacher.specialty}) لدى ${linkedTeacher.academy_name}.`,
      target_section: 'classroom',
      related_id: linkedTeacher.id,
    });

    return linkedTeacher;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, teacherPath);
  }
}

export async function startOrOpenAcademyTeacherChat(params: {
  academyUid: string;
  academyName: string;
  teacherUid: string;
  teacherName: string;
  currentUser: UserProfile;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  if (!params.academyUid || !params.teacherUid || params.academyUid === params.teacherUid) {
    throw new Error('لا يمكن فتح قناة محادثة بين نفس الحساب. / Cannot open a chat channel with the same account.');
  }

  const chatId = `acad_tch_${params.academyUid}_${params.teacherUid}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  const path = `chats/${chatId}`;

  try {
    const existingSnap = await getDoc(doc(db, 'chats', chatId));
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (existingData.student_id === params.currentUser.uid && existingData.student_hidden) {
        await updateDoc(doc(db, 'chats', chatId), {
          student_hidden: false,
          student_last_read_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } else if (existingData.provider_id === params.currentUser.uid && existingData.provider_hidden) {
        await updateDoc(doc(db, 'chats', chatId), {
          provider_hidden: false,
          provider_last_read_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      return chatId;
    }
  } catch (getErr) {
    const msg = getErr instanceof Error ? getErr.message.toLowerCase() : '';
    if (!msg.includes('permission') && !msg.includes('insufficient')) {
      handleFirestoreError(getErr, OperationType.GET, path);
    }
  }

  try {
    const isTeacherCaller = params.currentUser.uid === params.teacherUid;
    await setDoc(doc(db, 'chats', chatId), {
      listing_id: 'academy_teacher_chat',
      listing_title: 'تواصل الأكاديمية والمدرس / Academy–Teacher Channel',
      student_id: params.teacherUid,
      student_name: clampStr(ensureMinName(params.teacherName, 'Teacher'), 120),
      provider_id: params.academyUid,
      provider_name: clampStr(ensureMinName(params.academyName, 'Academy'), 120),
      agreement_status: 'negotiating',
      agreed_price: 0,
      agreed_sessions_count: 1,
      last_message: 'تم فتح قناة تواصل الأكاديمية والمدرس / Channel opened',
      last_message_sender_id: params.currentUser.uid,
      last_message_at: serverTimestamp(),
      ...(isTeacherCaller
        ? { student_last_read_at: serverTimestamp() }
        : { provider_last_read_at: serverTimestamp() }),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createDirectAcademyEnrollment(params: {
  academy: UserProfile;
  studentUid: string;
  studentName: string;
  listingId?: string;
  listingTitle: string;
  enrollmentType: EnrollmentType;
  packageTotalSessions: number;
  scheduledTime: Date;
  durationMinutes: number;
  assignedTeacher?: AcademyTeacher | null;
  agreedFee?: number;
  currency?: string;
  initialMeetingUrl?: string;
  weeklySchedule?: WeeklyScheduleConfig;
  scheduledSessions?: ScheduledSessionItem[];
}): Promise<string> {
  await ensureFreshVerifiedToken();
  if (params.studentUid === params.academy.uid) {
    throw new Error('لا يمكن تسجيل حساب الأكاديمية كطالب. / Cannot enroll the academy account itself as a student.');
  }
  if (Number.isNaN(params.scheduledTime.getTime())) {
    throw new Error('يرجى تحديد تاريخ وتوقيت صحيح للحصة. / Please choose a valid session date and time.');
  }

  const id = generateDocId('enr');
  const path = `classes_enrollments/${id}`;
  const cleanListingId = params.listingId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.listingId)
    ? params.listingId
    : 'academy_direct';
  const cleanTitle = clampStr(ensureMinName(params.listingTitle, 'حصة أكاديمية'), 640);
  const cleanStudentName = clampStr(ensureMinName(params.studentName, 'Student'), 480);
  const cleanAcademyName = clampStr(ensureMinName(params.academy.full_name, 'Academy'), 480);
  const cleanDuration = Math.max(15, Math.min(480, Math.round(Number(params.durationMinutes) || 60)));
  const isTrial = params.enrollmentType === 'trial';
  const totalSessions = isTrial ? 1 : normalizePackageTotal(params.packageTotalSessions);

  const payload: Record<string, unknown> = {
    listing_id: cleanListingId,
    listing_title: cleanTitle,
    student_id: params.studentUid,
    student_name: cleanStudentName,
    provider_id: params.academy.uid,
    provider_name: cleanAcademyName,
    enrollment_type: isTrial ? 'trial' : 'package',
    trial_status: isTrial ? 'scheduled' : 'none',
    scheduled_time: Timestamp.fromDate(params.scheduledTime),
    duration_minutes: cleanDuration,
    payment_status: 'approved',
    attendance_status: 'scheduled',
    has_meeting_link: false,
    package_total_sessions: totalSessions,
    sessions_consumed: 0,
    alerts_enabled: true,
    reminder_minutes_before: 30,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (params.weeklySchedule && params.weeklySchedule.weekdays.length > 0 && parseTimeHHMM(params.weeklySchedule.time)) {
    payload.weekly_schedule = {
      enabled: Boolean(params.weeklySchedule.enabled),
      weekdays: normalizeWeekdaysList(params.weeklySchedule.weekdays),
      time: clampStr(params.weeklySchedule.time.trim(), 10),
      duration_minutes: cleanDuration,
      start_date: clampStr(params.weeklySchedule.start_date.trim(), 20),
    };
  }
  if (Array.isArray(params.scheduledSessions) && params.scheduledSessions.length > 0) {
    payload.scheduled_sessions = params.scheduledSessions.slice(0, 200).map((s, idx) => ({
      id: clampStr(s.id || `ses_${idx + 1}`, 64),
      session_number: Math.max(1, Math.min(200, Math.round(s.session_number || idx + 1))),
      scheduled_at: Timestamp.fromDate(s.scheduled_at),
      duration_minutes: Math.max(15, Math.min(480, Math.round(s.duration_minutes || cleanDuration))),
      status: s.status || 'scheduled',
      ...(s.original_at ? { original_at: Timestamp.fromDate(s.original_at) } : {}),
      ...(s.note ? { note: clampStr(s.note, 300) } : {}),
    }));
  }

  if (params.assignedTeacher) {
    payload.assigned_teacher_id = params.assignedTeacher.id;
    payload.assigned_teacher_name = clampStr(params.assignedTeacher.teacher_name, 480);
    if (params.assignedTeacher.teacher_uid) {
      payload.assigned_teacher_uid = params.assignedTeacher.teacher_uid;
    }
  }

  try {
    await setDoc(doc(db, 'classes_enrollments', id), payload);

    const enrollmentStub: ClassEnrollment = {
      id,
      listing_id: cleanListingId,
      listing_title: cleanTitle,
      student_id: params.studentUid,
      student_name: cleanStudentName,
      provider_id: params.academy.uid,
      provider_name: cleanAcademyName,
      assigned_teacher_id: params.assignedTeacher?.id,
      assigned_teacher_uid: params.assignedTeacher?.teacher_uid,
      assigned_teacher_name: params.assignedTeacher?.teacher_name,
      enrollment_type: isTrial ? 'trial' : 'package',
      trial_status: isTrial ? 'scheduled' : 'none',
      scheduled_time: params.scheduledTime,
      duration_minutes: cleanDuration,
      payment_status: 'approved',
      attendance_status: 'scheduled',
      has_meeting_link: false,
      package_total_sessions: totalSessions,
      sessions_consumed: 0,
      weekly_schedule: params.weeklySchedule,
      scheduled_sessions: params.scheduledSessions,
      created_at: new Date(),
      updated_at: new Date(),
    };

    if (params.initialMeetingUrl && params.initialMeetingUrl.trim()) {
      await saveEncryptedMeetingLink(enrollmentStub, params.initialMeetingUrl.trim(), {
        sender: params.academy,
        notifyStudent: false,
      });
    }

    if (params.agreedFee !== undefined && params.agreedFee > 0) {
      await saveTeacherStudentDossier({
        enrollment: enrollmentStub,
        providerUid: params.academy.uid,
        paymentLedgerStatus: isTrial ? 'paid' : 'unpaid',
        agreedFee: params.agreedFee,
        paidAmount: 0,
        currency: params.currency || 'EGP',
      });
    }

    await createNotification({
      recipient_id: params.studentUid,
      sender_id: params.academy.uid,
      sender_name: cleanAcademyName,
      type: 'new_enrollment',
      title: isTrial
        ? `تم جدولة حصة تجريبية: ${shortListingTitle(cleanTitle, 'Class')}`
        : `تم تسجيلك في فصل: ${shortListingTitle(cleanTitle, 'Class')}`,
      body: params.assignedTeacher
        ? `أضافتك ${cleanAcademyName} مع المدرس ${params.assignedTeacher.teacher_name} في ${formatDateTime(params.scheduledTime, 'ar')}.`
        : `أضافتك ${cleanAcademyName} إلى الفصل في ${formatDateTime(params.scheduledTime, 'ar')}.`,
      target_section: 'classroom',
      related_id: id,
    });

    if (params.assignedTeacher?.teacher_uid && params.assignedTeacher.teacher_uid !== params.academy.uid) {
      await createNotification({
        recipient_id: params.assignedTeacher.teacher_uid,
        sender_id: params.academy.uid,
        sender_name: cleanAcademyName,
        type: 'new_enrollment',
        title: `تعيين طالب جديد: ${cleanStudentName}`,
        body: `أسندت إليك ${cleanAcademyName} ${isTrial ? 'حصة تجريبية' : 'فصل باقة'} (${shortListingTitle(cleanTitle, 'Class')}) للطالب ${cleanStudentName}.`,
        target_section: 'classroom',
        related_id: id,
      });
    }

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function assignTeacherToEnrollment(params: {
  enrollment: ClassEnrollment;
  academy: UserProfile;
  teacher: AcademyTeacher | null;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.academy.uid) {
    throw new Error('فقط إدارة الأكاديمية يمكنها تعيين المدرس. / Only academy administration can assign teachers.');
  }

  const path = `classes_enrollments/${params.enrollment.id}`;
  const enrPatch: Record<string, unknown> = {
    updated_at: serverTimestamp(),
  };

  if (params.teacher) {
    enrPatch.assigned_teacher_id = params.teacher.id;
    enrPatch.assigned_teacher_name = clampStr(params.teacher.teacher_name, 480);
    if (params.teacher.teacher_uid) {
      enrPatch.assigned_teacher_uid = params.teacher.teacher_uid;
    } else if (params.enrollment.assigned_teacher_uid !== undefined) {
      enrPatch.assigned_teacher_uid = deleteField();
    }
  } else {
    if (params.enrollment.assigned_teacher_id !== undefined) {
      enrPatch.assigned_teacher_id = deleteField();
    }
    if (params.enrollment.assigned_teacher_uid !== undefined) {
      enrPatch.assigned_teacher_uid = deleteField();
    }
    if (params.enrollment.assigned_teacher_name !== undefined) {
      enrPatch.assigned_teacher_name = deleteField();
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'classes_enrollments', params.enrollment.id), enrPatch);

    // Sync assigned_teacher_uid onto existing logs so the newly assigned teacher can view session continuity,
    // while intentionally preserving historical teacher_id and teacher_name for accurate per-teacher counts.
    const logsSnap = await getDocs(
      collection(db, 'classes_enrollments', params.enrollment.id, 'lesson_logs')
    );
    logsSnap.docs.forEach((logDoc) => {
      const data = logDoc.data() as Record<string, unknown>;
      if (params.teacher?.teacher_uid) {
        if (data.assigned_teacher_uid !== params.teacher.teacher_uid) {
          batch.update(logDoc.ref, {
            assigned_teacher_uid: params.teacher.teacher_uid,
            updated_at: serverTimestamp(),
          });
        }
      } else if (data.assigned_teacher_uid !== undefined) {
        batch.update(logDoc.ref, {
          assigned_teacher_uid: deleteField(),
          updated_at: serverTimestamp(),
        });
      }
    });

    // Also sync assigned_teacher_uid on existing teacher_notes dossier doc if it exists
    const notesRef = doc(
      db,
      'classes_enrollments',
      params.enrollment.id,
      'teacher_dossier',
      'teacher_notes'
    );
    const notesSnap = await getDoc(notesRef);
    if (notesSnap.exists()) {
      const notesData = notesSnap.data() as Record<string, unknown>;
      if (params.teacher?.teacher_uid) {
        if (notesData.assigned_teacher_uid !== params.teacher.teacher_uid) {
          batch.update(notesRef, {
            assigned_teacher_uid: params.teacher.teacher_uid,
            updated_at: serverTimestamp(),
          });
        }
      } else if (notesData.assigned_teacher_uid !== undefined) {
        batch.update(notesRef, {
          assigned_teacher_uid: deleteField(),
          updated_at: serverTimestamp(),
        });
      }
    }

    await batch.commit();

    if (
      params.teacher?.teacher_uid &&
      params.teacher.teacher_uid !== params.academy.uid &&
      params.teacher.teacher_uid !== params.enrollment.assigned_teacher_uid
    ) {
      const cleanAcademyName = ensureMinName(params.academy.full_name, 'Academy');
      void createNotification({
        recipient_id: params.teacher.teacher_uid,
        sender_id: params.academy.uid,
        sender_name: cleanAcademyName,
        type: 'general',
        title: `تعيين فصل جديد: ${params.enrollment.student_name}`,
        body: `أسندت إليك ${cleanAcademyName} متابعة الطالب ${params.enrollment.student_name} في «${shortListingTitle(params.enrollment.listing_title, 'Class')}».`,
        target_section: 'classroom',
        related_id: params.enrollment.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateEnrollmentTrialStatus(params: {
  enrollment: ClassEnrollment;
  actorUid: string;
  trialStatus: TrialStatus;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.actorUid)) {
    throw new Error('غير مصرح بتحديث حالة الحصة التجريبية. / Unauthorized to update trial status.');
  }
  if (params.enrollment.provider_id !== params.actorUid && !['scheduled', 'completed'].includes(params.trialStatus)) {
    throw new Error('فقط إدارة الأكاديمية يمكنها تغيير هذه الحالة. / Only academy administration can set this trial status.');
  }
  const path = `classes_enrollments/${params.enrollment.id}`;
  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), {
      trial_status: params.trialStatus,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function convertTrialEnrollmentToPackage(params: {
  enrollment: ClassEnrollment;
  academy: UserProfile;
  packageTotalSessions: number;
  agreedFee?: number;
  paidAmount?: number;
  currency?: string;
  assignedTeacher?: AcademyTeacher | null;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.academy.uid) {
    throw new Error('فقط إدارة الأكاديمية يمكنها تحويل الحصة التجريبية إلى باقة. / Only academy administration can convert a trial to a package.');
  }

  const cleanTotal = normalizePackageTotal(params.packageTotalSessions);
  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    enrollment_type: 'package' as EnrollmentType,
    trial_status: 'converted' as TrialStatus,
    trial_converted_at: serverTimestamp(),
    package_total_sessions: cleanTotal,
    payment_status: 'approved',
    attendance_status:
      (params.enrollment.sessions_consumed || 0) > 0 ? 'attended' : 'scheduled',
    updated_at: serverTimestamp(),
  };
  if (params.enrollment.renewal_request_status === 'pending') {
    patch.renewal_request_status = 'renewed' as RenewalRequestStatus;
  }

  if (params.assignedTeacher) {
    patch.assigned_teacher_id = params.assignedTeacher.id;
    patch.assigned_teacher_name = clampStr(params.assignedTeacher.teacher_name, 480);
    if (params.assignedTeacher.teacher_uid) {
      patch.assigned_teacher_uid = params.assignedTeacher.teacher_uid;
    } else if (params.enrollment.assigned_teacher_uid !== undefined) {
      patch.assigned_teacher_uid = deleteField();
    }
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);

    if (params.agreedFee !== undefined && params.agreedFee >= 0) {
      const paid = Math.max(0, Number(params.paidAmount) || 0);
      const fee = Math.max(0, Number(params.agreedFee) || 0);
      const ledgerStatus: BillingLedgerStatus =
        fee > 0 && paid >= fee ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      await saveTeacherStudentDossier({
        enrollment: params.enrollment,
        providerUid: params.academy.uid,
        paymentLedgerStatus: ledgerStatus,
        agreedFee: fee,
        paidAmount: paid,
        currency: params.currency || 'EGP',
      });
    }

    const cleanAcademyName = ensureMinName(params.academy.full_name, 'Academy');
    void createNotification({
      recipient_id: params.enrollment.student_id,
      sender_id: params.academy.uid,
      sender_name: cleanAcademyName,
      type: 'payment_approved',
      title: `تم تفعيل باقة الحصص: ${shortListingTitle(params.enrollment.listing_title, 'Course')}`,
      body: `تم تحويل حصتك التجريبية لدى ${cleanAcademyName} إلى باقة من ${cleanTotal} حصة.`,
      target_section: 'classroom',
      related_id: params.enrollment.id,
    });

    if (
      params.assignedTeacher?.teacher_uid &&
      params.assignedTeacher.teacher_uid !== params.academy.uid &&
      params.assignedTeacher.teacher_uid !== params.enrollment.assigned_teacher_uid
    ) {
      void createNotification({
        recipient_id: params.assignedTeacher.teacher_uid,
        sender_id: params.academy.uid,
        sender_name: cleanAcademyName,
        type: 'new_enrollment',
        title: `تعيين باقة فصل جديد: ${params.enrollment.student_name}`,
        body: `أسندت إليك ${cleanAcademyName} متابعة باقة الطالب ${params.enrollment.student_name} (${cleanTotal} حصة) في «${shortListingTitle(params.enrollment.listing_title, 'Class')}».`,
        target_section: 'classroom',
        related_id: params.enrollment.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================
// Parent–Student Account Linking & Monitoring (6-digit 24h codes)
// ============================================================

export function parseParentStudentLinkCode(
  id: string,
  data: Record<string, unknown>
): ParentStudentLinkCode {
  const rawRole = String(data.created_by_role || 'student');
  const createdByRole: ParentStudentLinkCodeRole =
    rawRole === 'instructor' ||
    rawRole === 'academy' ||
    rawRole === 'assigned_teacher'
      ? rawRole
      : 'student';
  return {
    code: String(data.code || id),
    student_uid: String(data.student_uid || ''),
    student_name: String(data.student_name || 'Student'),
    created_by_uid: String(data.created_by_uid || ''),
    created_by_role: createdByRole,
    provider_id: data.provider_id ? String(data.provider_id) : undefined,
    enrollment_id: data.enrollment_id ? String(data.enrollment_id) : undefined,
    enrollment_ids: Array.isArray(data.enrollment_ids)
      ? data.enrollment_ids.map(String)
      : undefined,
    status:
      data.status === 'used' || data.status === 'revoked' ? data.status : 'active',
    used_by_parent_uid: data.used_by_parent_uid
      ? String(data.used_by_parent_uid)
      : undefined,
    used_at: data.used_at ? toDate(data.used_at) : undefined,
    expires_at: toDate(data.expires_at),
    created_at: toDate(data.created_at),
  };
}

export function parseParentStudentLink(
  id: string,
  data: Record<string, unknown>
): ParentStudentLink {
  return {
    id,
    parent_uid: String(data.parent_uid || ''),
    parent_name: String(data.parent_name || 'Parent'),
    student_uid: String(data.student_uid || ''),
    student_name: String(data.student_name || 'Student'),
    link_code: String(data.link_code || ''),
    linked_by_uid: String(data.linked_by_uid || ''),
    status: data.status === 'revoked' ? 'revoked' : 'active',
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export async function generateParentStudentLinkCode(params: {
  studentUid: string;
  studentName: string;
  actorProfile: UserProfile;
  enrollment?: ClassEnrollment;
  enrollmentIds?: string[];
}): Promise<ParentStudentLinkCode> {
  await ensureFreshVerifiedToken();

  const isSelfStudent = params.studentUid === params.actorProfile.uid;
  let createdByRole: ParentStudentLinkCodeRole = 'student';
  if (!isSelfStudent) {
    if (!params.enrollment || params.enrollment.student_id !== params.studentUid) {
      throw new Error(
        'غير مصرح بتوليد كود ربط لهذا الطالب. / Unauthorized to generate a parent link code for this student.'
      );
    }
    if (params.enrollment.provider_id === params.actorProfile.uid) {
      createdByRole = params.actorProfile.role === 'academy' ? 'academy' : 'instructor';
    } else if (params.enrollment.assigned_teacher_uid === params.actorProfile.uid) {
      createdByRole = 'assigned_teacher';
    } else {
      throw new Error(
        'فقط الطالب أو المعلم أو الأكاديمية المسؤولة يمكنها توليد كود الربط. / Only the student or authorized teacher/academy can generate a link code.'
      );
    }
  }

  let selectedCode = '';
  let lastPermissionErr: unknown = null;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = generateSixDigitParentLinkCode();
    try {
      const existingSnap = await getDoc(doc(db, 'parent_student_link_codes', candidate));
      if (!existingSnap.exists()) {
        selectedCode = candidate;
        break;
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        lastPermissionErr = err;
        continue;
      }
      throw err;
    }
  }
  if (!selectedCode) {
    if (lastPermissionErr) {
      handleFirestoreError(lastPermissionErr, OperationType.GET, 'parent_student_link_codes');
    }
    throw new Error(
      'تعذر توليد كود ربط فريد حالياً، يرجى المحاولة مرة أخرى. / Could not allocate a unique link code right now. Please try again.'
    );
  }

  const now = new Date();
  const expiresAt = computeLinkCodeExpiresAt(now);
  const cleanStudentName = clampStr(ensureMinName(params.studentName, 'Student'), 480);

  const attachedEnrollmentIds = Array.from(
    new Set(
      [
        params.enrollment?.id,
        ...(params.enrollmentIds || []),
      ].filter((id): id is string => Boolean(id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)))
    )
  ).slice(0, 50);

  const payload: Record<string, unknown> = {
    code: selectedCode,
    student_uid: params.studentUid,
    student_name: cleanStudentName,
    created_by_uid: params.actorProfile.uid,
    created_by_role: createdByRole,
    status: 'active',
    expires_at: Timestamp.fromDate(expiresAt),
    created_at: serverTimestamp(),
  };
  if (params.enrollment?.provider_id) {
    payload.provider_id = params.enrollment.provider_id;
  }
  if (params.enrollment?.id) {
    payload.enrollment_id = params.enrollment.id;
  } else if (attachedEnrollmentIds.length > 0 && isSelfStudent) {
    payload.enrollment_id = attachedEnrollmentIds[0];
  }
  if (attachedEnrollmentIds.length > 0) {
    payload.enrollment_ids = attachedEnrollmentIds;
  }

  const path = `parent_student_link_codes/${selectedCode}`;
  try {
    await setDoc(doc(db, 'parent_student_link_codes', selectedCode), payload);
    return {
      code: selectedCode,
      student_uid: params.studentUid,
      student_name: cleanStudentName,
      created_by_uid: params.actorProfile.uid,
      created_by_role: createdByRole,
      provider_id: params.enrollment?.provider_id,
      enrollment_id: payload.enrollment_id ? String(payload.enrollment_id) : undefined,
      enrollment_ids: attachedEnrollmentIds.length > 0 ? attachedEnrollmentIds : undefined,
      status: 'active',
      expires_at: expiresAt,
      created_at: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeParentStudentLinkCode(code: string): Promise<void> {
  await ensureFreshVerifiedToken();
  const clean = normalizeSixDigitParentLinkCode(code);
  if (!isValidSixDigitParentLinkCode(clean)) return;
  const path = `parent_student_link_codes/${clean}`;
  try {
    await updateDoc(doc(db, 'parent_student_link_codes', clean), {
      status: 'revoked',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeStudentParentLinkCodes(
  studentUid: string,
  onCodes: (codes: ParentStudentLinkCode[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!studentUid) {
    onCodes([]);
    return () => undefined;
  }
  const q = query(
    collection(db, 'parent_student_link_codes'),
    where('student_uid', '==', studentUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseParentStudentLinkCode(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
      onCodes(list);
    },
    (error) => {
      if (onError) onError(error);
      else console.warn('Student parent link codes listener error:', error);
    }
  );
}

export function subscribeCreatorParentLinkCodes(
  creatorUid: string,
  onCodes: (codes: ParentStudentLinkCode[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!creatorUid) {
    onCodes([]);
    return () => undefined;
  }
  const q = query(
    collection(db, 'parent_student_link_codes'),
    where('created_by_uid', '==', creatorUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseParentStudentLinkCode(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
      onCodes(list);
    },
    (error) => {
      if (onError) onError(error);
      else console.warn('Creator parent link codes listener error:', error);
    }
  );
}

export async function fetchStudentParentLinkCodes(
  studentUid: string
): Promise<ParentStudentLinkCode[]> {
  if (!studentUid) return [];
  const q = query(
    collection(db, 'parent_student_link_codes'),
    where('student_uid', '==', studentUid)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => parseParentStudentLinkCode(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'parent_student_link_codes');
  }
}

export async function fetchCreatorParentLinkCodes(
  creatorUid: string
): Promise<ParentStudentLinkCode[]> {
  if (!creatorUid) return [];
  const q = query(
    collection(db, 'parent_student_link_codes'),
    where('created_by_uid', '==', creatorUid)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => parseParentStudentLinkCode(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'parent_student_link_codes');
  }
}

export function subscribeParentLinkedStudents(
  parentUid: string,
  onLinks: (links: ParentStudentLink[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!parentUid) {
    onLinks([]);
    return () => undefined;
  }
  const q = query(
    collection(db, 'parent_student_links'),
    where('parent_uid', '==', parentUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseParentStudentLink(d.id, d.data() as Record<string, unknown>))
        .filter((l) => l.status === 'active')
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());
      onLinks(list);
    },
    (error) => {
      if (onError) onError(error);
      else console.warn('Parent linked students listener error:', error);
    }
  );
}

export function subscribeStudentLinkedParents(
  studentUid: string,
  onLinks: (links: ParentStudentLink[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!studentUid) {
    onLinks([]);
    return () => undefined;
  }
  const q = query(
    collection(db, 'parent_student_links'),
    where('student_uid', '==', studentUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseParentStudentLink(d.id, d.data() as Record<string, unknown>))
        .filter((l) => l.status === 'active')
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());
      onLinks(list);
    },
    (error) => {
      if (onError) onError(error);
      else console.warn('Student linked parents listener error:', error);
    }
  );
}

export async function redeemParentLinkCode(params: {
  rawCode: string;
  parentProfile: UserProfile;
}): Promise<ParentStudentLink> {
  await ensureFreshVerifiedToken();
  if (params.parentProfile.role !== 'parent') {
    throw new Error(
      'ربط الطلاب متاح لحسابات أولياء الأمور فقط. / Only Parent accounts can redeem a student link code.'
    );
  }
  const code = normalizeSixDigitParentLinkCode(params.rawCode);
  if (!isValidSixDigitParentLinkCode(code)) {
    throw new Error(
      'يرجى إدخال كود ربط مكون من 6 أرقام صحيحة. / Please enter a valid 6-digit link code.'
    );
  }

  const codePath = `parent_student_link_codes/${code}`;
  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'parent_student_link_codes', code));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'كود الربط غير صحيح أو تم استخدامه أو انتهت صلاحيته. / Invalid, used, or expired 6-digit code.'
      );
    }
    handleFirestoreError(error, OperationType.GET, codePath);
  }
  if (!codeSnap.exists()) {
    throw new Error(
      'كود الربط غير صحيح أو انتهت صلاحيته. / Invalid or expired 6-digit link code.'
    );
  }

  const codeData = parseParentStudentLinkCode(
    codeSnap.id,
    codeSnap.data() as Record<string, unknown>
  );
  if (!isParentLinkCodeUsable(codeData)) {
    throw new Error(
      'انتهت صلاحية هذا الكود أو تم استخدامه مسبقاً. اطلب توليد كود جديد. / This link code has expired or was already used.'
    );
  }
  if (codeData.student_uid === params.parentProfile.uid) {
    throw new Error(
      'لا يمكنك ربط حسابك بنفسك. أدخل كوداً من حساب الطالب أو المدرس. / You cannot link your own account as a child.'
    );
  }

  const linkId = `${params.parentProfile.uid}_${codeData.student_uid}`;
  const linkRef = doc(db, 'parent_student_links', linkId);
  let existingLinkSnap;
  try {
    existingLinkSnap = await getDoc(linkRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `parent_student_links/${linkId}`);
  }

  if (existingLinkSnap.exists() && existingLinkSnap.data()?.status === 'active') {
    throw new Error(
      'هذا الطالب مرتبط بحسابك بالفعل. / This student is already linked to your account.'
    );
  }

  const parentDisplayName = clampStr(
    ensureMinName(params.parentProfile.full_name, 'Parent'),
    480
  );
  const studentDisplayName = clampStr(
    ensureMinName(codeData.student_name, 'Student'),
    480
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'parent_student_link_codes', code), {
    status: 'used',
    used_by_parent_uid: params.parentProfile.uid,
    used_at: serverTimestamp(),
  });
  if (existingLinkSnap.exists()) {
    batch.update(linkRef, {
      link_code: code,
      parent_name: parentDisplayName,
      student_name: studentDisplayName,
      linked_by_uid: params.parentProfile.uid,
      status: 'active',
      updated_at: serverTimestamp(),
    });
  } else {
    batch.set(linkRef, {
      parent_uid: params.parentProfile.uid,
      parent_name: parentDisplayName,
      student_uid: codeData.student_uid,
      student_name: studentDisplayName,
      link_code: code,
      linked_by_uid: params.parentProfile.uid,
      status: 'active',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `parent_student_links/${linkId}`);
  }

  // Sync linked_parent_ids on attached enrollments AFTER link doc is committed
  const enrollmentIdsToSync = Array.from(
    new Set(
      [codeData.enrollment_id, ...(codeData.enrollment_ids || [])].filter(
        (id): id is string => Boolean(id && /^[a-zA-Z0-9_-]{1,128}$/.test(id))
      )
    )
  );
  await Promise.all(
    enrollmentIdsToSync.map(async (enrId) => {
      try {
        await updateDoc(doc(db, 'classes_enrollments', enrId), {
          linked_parent_ids: arrayUnion(params.parentProfile.uid),
          updated_at: serverTimestamp(),
        });
      } catch (syncErr) {
        console.warn('Non-fatal parent enrollment sync skipped:', enrId, syncErr);
      }
    })
  );

  // Send real-time confirmation notifications to BOTH Student and Parent
  void createNotification({
    recipient_id: codeData.student_uid,
    sender_id: params.parentProfile.uid,
    sender_name: parentDisplayName,
    type: 'group_added',
    title: `تم ربط حساب ولي الأمر: ${parentDisplayName}`,
    body: `تم ربط حساب ولي الأمر (${parentDisplayName}) بحسابك بنجاح لمتابعة الحضور والباقات والتقارير والواجبات.`,
    target_section: 'classroom',
    related_id: linkId,
  });

  void createNotification({
    recipient_id: params.parentProfile.uid,
    sender_id: params.parentProfile.uid,
    sender_name: studentDisplayName,
    type: 'group_added',
    allowSelf: true,
    title: `تم ربط حساب الطالب بنجاح: ${studentDisplayName}`,
    body: `يمكنك الآن متابعة سجل حضور ${studentDisplayName} وعداد الباقات والتقارير والواجبات من تبويب ولي الأمر.`,
    target_section: 'classroom',
    related_id: linkId,
  });

  const now = new Date();
  return {
    id: linkId,
    parent_uid: params.parentProfile.uid,
    parent_name: parentDisplayName,
    student_uid: codeData.student_uid,
    student_name: studentDisplayName,
    link_code: code,
    linked_by_uid: params.parentProfile.uid,
    status: 'active',
    created_at: existingLinkSnap.exists()
      ? toDate(existingLinkSnap.data()?.created_at)
      : now,
    updated_at: now,
  };
}

export async function unlinkParentStudent(params: {
  parentUid: string;
  studentUid: string;
  enrollments: ClassEnrollment[];
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const linkId = `${params.parentUid}_${params.studentUid}`;
  const matchingEnrollments = params.enrollments.filter(
    (e) =>
      e.student_id === params.studentUid &&
      Array.isArray(e.linked_parent_ids) &&
      e.linked_parent_ids.includes(params.parentUid)
  );

  // Remove parent UID from enrollments first while isLinkedParentOf is still true
  await Promise.all(
    matchingEnrollments.map(async (e) => {
      try {
        await updateDoc(doc(db, 'classes_enrollments', e.id), {
          linked_parent_ids: arrayRemove(params.parentUid),
          updated_at: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Non-fatal linked_parent_ids cleanup warning:', e.id, err);
      }
    })
  );

  const path = `parent_student_links/${linkId}`;
  try {
    await updateDoc(doc(db, 'parent_student_links', linkId), {
      status: 'revoked',
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncStudentLinkedParentsOnEnrollments(params: {
  studentUid: string;
  activeParentIds: string[];
  enrollments: ClassEnrollment[];
}): Promise<void> {
  const desired = Array.from(new Set(params.activeParentIds.filter(Boolean))).slice(0, 10);
  const desiredSorted = [...desired].sort().join(',');
  const ownEnrollments = params.enrollments.filter(
    (e) => e.student_id === params.studentUid && !e.is_deleted
  );
  await Promise.all(
    ownEnrollments.map(async (enr) => {
      const current = Array.from(new Set((enr.linked_parent_ids || []).filter(Boolean)));
      const currentSorted = [...current].sort().join(',');
      if (currentSorted === desiredSorted) return;
      try {
        await updateDoc(doc(db, 'classes_enrollments', enr.id), {
          linked_parent_ids: desired,
          updated_at: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Non-fatal enrollment parent sync skipped:', enr.id, err);
      }
    })
  );
}

// =====================================================================
// Advanced Daily Workflow: Weekly Schedule, Homework Grading, Renewal Alerts
// =====================================================================

function serializeScheduledSessionsForFirestore(
  sessions: ScheduledSessionItem[],
  fallbackDuration = 60
): Array<Record<string, unknown>> {
  return sessions.slice(0, 200).map((s, idx) => {
    const obj: Record<string, unknown> = {
      id: clampStr(s.id || `ses_${idx + 1}`, 64),
      session_number: Math.max(1, Math.min(200, Math.round(s.session_number || idx + 1))),
      scheduled_at: Timestamp.fromDate(s.scheduled_at),
      duration_minutes: Math.max(
        15,
        Math.min(480, Math.round(Number(s.duration_minutes) || fallbackDuration))
      ),
      status:
        s.status === 'postponed' || s.status === 'completed' || s.status === 'cancelled'
          ? s.status
          : 'scheduled',
    };
    if (s.original_at && !Number.isNaN(s.original_at.getTime())) {
      obj.original_at = Timestamp.fromDate(s.original_at);
    }
    if (s.note && s.note.trim()) {
      obj.note = clampStr(s.note.trim(), 300);
    }
    if (s.link_status === 'link_uploaded' || s.link_status === 'pending_link') {
      obj.link_status = s.link_status;
    }
    if (s.link_uploaded_at && !Number.isNaN(s.link_uploaded_at.getTime())) {
      obj.link_uploaded_at = Timestamp.fromDate(s.link_uploaded_at);
    }
    if (s.link_uploaded_by_uid && s.link_uploaded_by_uid.trim()) {
      obj.link_uploaded_by_uid = clampStr(s.link_uploaded_by_uid.trim(), 128);
    }
    return obj;
  });
}

export async function saveEnrollmentWeeklySchedule(params: {
  enrollment: ClassEnrollment;
  actorProfile: UserProfile;
  weeklySchedule: WeeklyScheduleConfig;
  scheduledSessions: ScheduledSessionItem[];
  notifyParticipants?: boolean;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.actorProfile.uid) {
    throw new Error('فقط المعلم أو إدارة الأكاديمية يمكنه حفظ الجدول الأسبوعي. / Only the instructor or academy admin can save the weekly schedule.');
  }

  const cleanWeekdays = normalizeWeekdaysList(params.weeklySchedule.weekdays);
  if (cleanWeekdays.length === 0 || !parseTimeHHMM(params.weeklySchedule.time)) {
    throw new Error('يرجى اختيار يوم واحد على الأقل وتوقيت صحيح. / Select at least one weekday and valid time.');
  }
  const cleanDuration = Math.max(
    15,
    Math.min(480, Math.round(Number(params.weeklySchedule.duration_minutes) || 60))
  );
  const cleanConfig: WeeklyScheduleConfig = {
    enabled: Boolean(params.weeklySchedule.enabled),
    weekdays: cleanWeekdays,
    time: clampStr(params.weeklySchedule.time.trim(), 10),
    duration_minutes: cleanDuration,
    start_date: clampStr(params.weeklySchedule.start_date.trim(), 20),
  };

  const nextTime = computeNextScheduledDate(params.scheduledSessions);
  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    weekly_schedule: cleanConfig,
    scheduled_sessions: serializeScheduledSessionsForFirestore(
      params.scheduledSessions,
      cleanDuration
    ),
    duration_minutes: cleanDuration,
    updated_at: serverTimestamp(),
  };
  if (nextTime && !Number.isNaN(nextTime.getTime())) {
    patch.scheduled_time = Timestamp.fromDate(nextTime);
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);

    if (params.notifyParticipants !== false && nextTime) {
      const senderName = ensureMinName(
        params.actorProfile.full_name,
        params.enrollment.provider_name
      );
      const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
      const nextStr = formatDateTime(nextTime, 'ar');
      const recipients = new Set<string>([
        params.enrollment.student_id,
        ...(params.enrollment.linked_parent_ids || []),
      ]);
      if (
        params.enrollment.assigned_teacher_uid &&
        params.enrollment.assigned_teacher_uid !== params.actorProfile.uid
      ) {
        recipients.add(params.enrollment.assigned_teacher_uid);
      }
      await Promise.allSettled(
        Array.from(recipients)
          .filter(Boolean)
          .map((recipientId) =>
            createNotification({
              recipient_id: recipientId,
              sender_id: params.actorProfile.uid,
              sender_name: senderName,
              type: 'class_reminder',
              title: `الجدول الأسبوعي الثابت: ${shortTitle}`,
              body: `تم اعتماد جدول الحصص الأسبوعي (${params.scheduledSessions.length} حصص) — أقرب حصة في ${nextStr}.`,
              target_section: 'classroom',
              related_id: params.enrollment.id,
            })
          )
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function postponeSingleEnrollmentSession(params: {
  enrollment: ClassEnrollment;
  actorProfile: UserProfile;
  sessionId: string;
  newDateTime: Date;
  note?: string;
  notifyParticipants?: boolean;
}): Promise<ScheduledSessionItem[]> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.actorProfile.uid)) {
    throw new Error('غير مصرح بتأجيل الحصة. / Unauthorized to postpone this session.');
  }
  if (Number.isNaN(params.newDateTime.getTime())) {
    throw new Error('يرجى اختيار تاريخ وتوقيت صحيح للحصة المؤجلة. / Please select a valid new date and time.');
  }

  const baseSessions: ScheduledSessionItem[] =
    Array.isArray(params.enrollment.scheduled_sessions) &&
    params.enrollment.scheduled_sessions.length > 0
      ? params.enrollment.scheduled_sessions
      : [
          {
            id: 'ses_1',
            session_number: 1,
            scheduled_at: params.enrollment.scheduled_time,
            duration_minutes: params.enrollment.duration_minutes || 60,
            status: 'scheduled',
          },
        ];

  const { updatedSessions, updatedSession, nextScheduledTime } = postponeSingleSessionOccurrence({
    sessions: baseSessions,
    sessionId: params.sessionId,
    newDateTime: params.newDateTime,
    note: params.note,
  });

  if (!updatedSession) {
    throw new Error('تعذر العثور على الحصة المطلوب تأجيلها. / Target session not found.');
  }

  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    scheduled_sessions: serializeScheduledSessionsForFirestore(
      updatedSessions,
      params.enrollment.duration_minutes || 60
    ),
    scheduled_time: Timestamp.fromDate(nextScheduledTime || params.newDateTime),
    updated_at: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);

    if (params.notifyParticipants !== false) {
      const senderName = ensureMinName(
        params.actorProfile.full_name,
        params.enrollment.assigned_teacher_name || params.enrollment.provider_name
      );
      const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
      const newStr = formatDateTime(params.newDateTime, 'ar');
      const recipients = new Set<string>([
        params.enrollment.student_id,
        ...(params.enrollment.linked_parent_ids || []),
      ]);
      if (params.enrollment.provider_id !== params.actorProfile.uid) {
        recipients.add(params.enrollment.provider_id);
      }
      if (
        params.enrollment.assigned_teacher_uid &&
        params.enrollment.assigned_teacher_uid !== params.actorProfile.uid
      ) {
        recipients.add(params.enrollment.assigned_teacher_uid);
      }
      await Promise.allSettled(
        Array.from(recipients)
          .filter(Boolean)
          .map((recipientId) =>
            createNotification({
              recipient_id: recipientId,
              sender_id: params.actorProfile.uid,
              sender_name: senderName,
              type: 'class_reminder',
              title: `تأجيل حصة مفردة #${updatedSession.session_number}: ${shortTitle}`,
              body: `تم تأجيل الحصة #${updatedSession.session_number} إلى ${newStr} مع بقاء باقي الجدول الأسبوعي ثابتاً.${params.note?.trim() ? ` (${params.note.trim()})` : ''}`,
              target_section: 'classroom',
              related_id: params.enrollment.id,
            })
          )
      );
    }

    return updatedSessions;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitStudentHomework(params: {
  enrollment: ClassEnrollment;
  log: LessonAttendanceLog;
  student: UserProfile;
  submissionNotes: string;
  attachment?: { url: string; name: string; contentType: string } | null;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.student_id !== params.student.uid) {
    throw new Error('فقط الطالب المسجل يمكنه رفع حل الواجب. / Only the enrolled student can submit homework.');
  }
  if (params.enrollment.payment_status !== 'approved') {
    throw new Error('يرجى انتظار اعتماد التسجيل قبل رفع الواجب. / Enrollment must be approved before submitting homework.');
  }

  const cleanNotes = assertMaxLength(
    params.submissionNotes.trim(),
    4000,
    'ملاحظات حل الواجب',
    'Homework submission notes'
  );
  const hasExistingFile = Boolean(params.log.homework_submission_url);
  if (!cleanNotes && !params.attachment?.url && !hasExistingFile) {
    throw new Error('أضف إجابة نصية أو ملف حل الواجب قبل الإرسال. / Please provide answer notes or upload a file.');
  }

  const path = `classes_enrollments/${params.enrollment.id}/lesson_logs/${params.log.id}`;
  const patch: Record<string, unknown> = {
    homework_submitted_at: serverTimestamp(),
    homework_submitted_by_uid: params.student.uid,
    homework_grade_status: 'pending' as HomeworkGradeStatus,
    updated_at: serverTimestamp(),
  };

  if (cleanNotes) {
    patch.homework_submission_notes = cleanNotes;
  } else if (params.log.homework_submission_notes !== undefined) {
    patch.homework_submission_notes = deleteField();
  }

  if (params.attachment?.url) {
    patch.homework_submission_url = sanitizeAttachmentUrl(params.attachment.url, 750000);
    patch.homework_submission_name = clampStr(params.attachment.name || 'homework_solution', 480);
    patch.homework_submission_type = clampStr(
      params.attachment.contentType || 'application/octet-stream',
      160
    );
  }

  try {
    await updateDoc(
      doc(db, 'classes_enrollments', params.enrollment.id, 'lesson_logs', params.log.id),
      patch
    );

    const senderName = ensureMinName(params.student.full_name, params.enrollment.student_name);
    const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
    const recipients = new Set<string>([params.enrollment.provider_id]);
    if (params.enrollment.assigned_teacher_uid) {
      recipients.add(params.enrollment.assigned_teacher_uid);
    }

    await Promise.allSettled(
      Array.from(recipients)
        .filter((uid) => Boolean(uid) && uid !== params.student.uid)
        .map((recipientId) =>
          createNotification({
            recipient_id: recipientId,
            sender_id: params.student.uid,
            sender_name: senderName,
            type: 'general',
            title: `تم تسليم واجب الحصة #${params.log.session_number}: ${senderName}`,
            body: `رفع الطالب ${senderName} حل الواجب${params.log.homework_title ? ` «${params.log.homework_title}»` : ''} في مادة ${shortTitle} وبانتظار تقييمك.`,
            target_section: 'classroom',
            related_id: params.enrollment.id,
          })
        )
    );

    try {
      await syncHomeworkPointsForStudent({
        studentId: params.student.uid,
        studentName: senderName,
        providerId: params.enrollment.provider_id,
        referenceKey: params.log.id,
      });
    } catch (ptErr) {
      console.warn('Homework completion points sync skipped:', ptErr);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function gradeStudentHomework(params: {
  enrollment: ClassEnrollment;
  log: LessonAttendanceLog;
  grader: UserProfile;
  gradeStatus: HomeworkGradeStatus;
  score?: number | null;
  maxScore?: number | null;
  feedback?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.grader.uid)) {
    throw new Error('فقط المعلم المسؤول يمكنه تقييم الواجب. / Only the authorized instructor can grade homework.');
  }

  const cleanFeedback = assertMaxLength(
    (params.feedback || '').trim(),
    2000,
    'ملاحظات تقييم الواجب',
    'Homework grade feedback'
  );
  const graderName = clampStr(
    ensureMinName(
      params.grader.full_name,
      params.enrollment.assigned_teacher_name || params.enrollment.provider_name
    ),
    480
  );

  const path = `classes_enrollments/${params.enrollment.id}/lesson_logs/${params.log.id}`;
  const patch: Record<string, unknown> = {
    homework_grade_status: params.gradeStatus,
    homework_graded_at: serverTimestamp(),
    homework_graded_by_uid: params.grader.uid,
    homework_graded_by_name: graderName,
    updated_at: serverTimestamp(),
  };

  if (params.score !== undefined && params.score !== null && Number.isFinite(Number(params.score))) {
    const cleanMax =
      params.maxScore !== undefined && params.maxScore !== null && Number.isFinite(Number(params.maxScore))
        ? Math.max(1, Math.min(1000, Number(params.maxScore)))
        : 10;
    const cleanScore = Math.max(0, Math.min(cleanMax, Number(params.score)));
    patch.homework_score = cleanScore;
    patch.homework_max_score = cleanMax;
  } else {
    if (params.log.homework_score !== undefined) {
      patch.homework_score = deleteField();
    }
    if (params.log.homework_max_score !== undefined) {
      patch.homework_max_score = deleteField();
    }
  }

  if (cleanFeedback) {
    patch.homework_grade_feedback = cleanFeedback;
  } else if (params.log.homework_grade_feedback !== undefined) {
    patch.homework_grade_feedback = deleteField();
  }

  try {
    await updateDoc(
      doc(db, 'classes_enrollments', params.enrollment.id, 'lesson_logs', params.log.id),
      patch
    );

    const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
    const statusLabelAr =
      params.gradeStatus === 'graded'
        ? 'تم التقييم بنجاح'
        : params.gradeStatus === 'needs_revision'
        ? 'يحتاج مراجعة وتصحيح'
        : 'قيد المراجعة';
    const scoreSummary =
      typeof patch.homework_score === 'number' && typeof patch.homework_max_score === 'number'
        ? ` — الدرجة: ${patch.homework_score}/${patch.homework_max_score}`
        : '';

    const recipients = new Set<string>([
      params.enrollment.student_id,
      ...(params.enrollment.linked_parent_ids || []),
    ]);

    await Promise.allSettled(
      Array.from(recipients)
        .filter((uid) => Boolean(uid) && uid !== params.grader.uid)
        .map((recipientId) =>
          createNotification({
            recipient_id: recipientId,
            sender_id: params.grader.uid,
            sender_name: graderName,
            type: 'general',
            title: `نتيجة تقييم الواجب #${params.log.session_number}: ${shortTitle}`,
            body: `قيّم ${graderName} واجب الطالب ${params.enrollment.student_name}${params.log.homework_title ? ` («${params.log.homework_title}»)` : ''}: ${statusLabelAr}${scoreSummary}.${cleanFeedback ? ` ملاحظة: ${cleanFeedback}` : ''}`,
            target_section: 'classroom',
            related_id: params.enrollment.id,
          })
        )
    );

    try {
      await syncHomeworkPointsForStudent({
        studentId: params.enrollment.student_id,
        studentName: params.enrollment.student_name,
        providerId: params.enrollment.provider_id,
        referenceKey: params.log.id,
        remove: params.gradeStatus === 'needs_revision',
        awardedByUid: params.grader.uid,
      });
    } catch (ptErr) {
      console.warn('Homework grade points sync skipped:', ptErr);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function requestEnrollmentPackageRenewal(params: {
  enrollment: ClassEnrollment;
  requester: UserProfile;
  note?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isStudent = params.requester.uid === params.enrollment.student_id;
  const isLinkedParent = Boolean(
    params.enrollment.linked_parent_ids?.includes(params.requester.uid)
  );
  if (!isStudent && !isLinkedParent) {
    throw new Error('غير مصرح بطلب تجديد هذه الباقة. / Unauthorized to request renewal for this package.');
  }

  const cleanNote = assertMaxLength(
    (params.note || '').trim(),
    1000,
    'ملاحظة طلب التجديد',
    'Renewal request note'
  );
  const requesterName = clampStr(
    ensureMinName(params.requester.full_name, isStudent ? params.enrollment.student_name : 'Parent'),
    480
  );
  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    renewal_requested_at: serverTimestamp(),
    renewal_requested_by_uid: params.requester.uid,
    renewal_requested_by_name: requesterName,
    renewal_request_status: 'pending' as RenewalRequestStatus,
    updated_at: serverTimestamp(),
  };
  if (cleanNote) {
    patch.renewal_request_note = cleanNote;
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);

    const shortTitle = shortListingTitle(params.enrollment.listing_title, 'Class');
    const recipients = new Set<string>([params.enrollment.provider_id]);
    if (params.enrollment.assigned_teacher_uid) {
      recipients.add(params.enrollment.assigned_teacher_uid);
    }

    await Promise.allSettled(
      Array.from(recipients)
        .filter((uid) => Boolean(uid) && uid !== params.requester.uid)
        .map((recipientId) =>
          createNotification({
            recipient_id: recipientId,
            sender_id: params.requester.uid,
            sender_name: requesterName,
            type: 'general',
            title: `طلب تجديد الباقة: ${params.enrollment.student_name}`,
            body: `أرسل ${requesterName} طلب تجديد باقة «${shortTitle}» للطالب ${params.enrollment.student_name}.${cleanNote ? ` ملاحظة: ${cleanNote}` : ''}`,
            target_section: 'classroom',
            related_id: params.enrollment.id,
          })
        )
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCourseGroupEncryptedMeetingLink(params: {
  group: CourseGroup;
  sender: UserProfile;
  rawUrl: string;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  const validation = validateMeetingUrl(params.rawUrl);
  if (!validation.valid) {
    throw new Error(isAr ? validation.errorAr || 'رابط الجلسة غير صالح.' : validation.errorEn || 'Invalid meeting URL.');
  }

  const isSubOnly =
    params.group.provider_id !== params.sender.uid &&
    params.group.assigned_teacher_uid !== params.sender.uid &&
    params.group.substitute_teacher_uid === params.sender.uid;
  if (isSubOnly) {
    const todayKey = formatLocalDateKey(new Date());
    const targetDate = params.group.next_session_at
      ? formatLocalDateKey(params.group.next_session_at)
      : todayKey;
    if (
      !canSubstituteActOnGroupDate(params.group, params.sender.uid, targetDate) &&
      !canSubstituteActOnGroupDate(params.group, params.sender.uid, todayKey)
    ) {
      throw new Error(
        isAr
          ? `صلاحية المعلم البديل متاحة فقط لحصة تاريخ ${params.group.substitute_session_date || ''}.`
          : `Substitute access is scoped strictly to session date ${params.group.substitute_session_date || ''}.`
      );
    }
  }

  const vaultPath = `course_groups/${params.group.id}/vault/meeting`;
  try {
    const isUpdate = Boolean(params.group.has_meeting_link);
    const { encrypted_meeting_url, iv, vault_key } = await encryptMeetingUrl(
      validation.normalizedUrl,
      `grp::${params.group.id}`,
      params.group.provider_id
    );
    const batch = writeBatch(db);
    batch.set(doc(db, 'course_groups', params.group.id, 'vault', 'meeting'), {
      encrypted_meeting_url,
      iv,
      vault_key,
      provider_id: params.group.provider_id,
      updated_at: serverTimestamp(),
    });
    batch.update(doc(db, 'course_groups', params.group.id), {
      has_meeting_link: true,
      link_status: 'link_uploaded' as SessionLinkStatus,
      link_uploaded_at: serverTimestamp(),
      link_uploaded_by_uid: params.sender.uid,
      updated_at: serverTimestamp(),
    });
    await batch.commit();

    const senderName = ensureMinName(params.sender.full_name, params.group.provider_name || 'Teacher');
    const shortTitle = shortListingTitle(params.group.title, 'Group');

    // Automatically post a highlighted system notice in the Group Chat
    const systemRole: CourseGroupMessageSenderRole =
      resolveGroupChatSenderRole(params.group, params.sender.uid) === 'academy'
        ? 'academy'
        : 'teacher';
    const systemText = buildMeetingLinkSystemNoticeText({
      senderName,
      groupTitle: shortTitle,
      isUpdate,
      lang: isAr ? 'ar' : 'en',
    });
    const sysMsgId = generateDocId('gmsg');
    try {
      await setDoc(doc(db, 'course_groups', params.group.id, 'messages', sysMsgId), {
        id: sysMsgId,
        groupId: params.group.id,
        senderId: params.sender.uid,
        senderName,
        senderRole: systemRole,
        text: systemText,
        isPinned: false,
        isSystemNotice: true,
        createdAt: serverTimestamp(),
      });
    } catch (chatNoticeErr) {
      console.warn('Group chat meeting-link system notice skipped:', chatNoticeErr);
    }

    const recipients = params.group.member_ids.filter(
      (uid) => Boolean(uid) && uid !== params.sender.uid
    );
    if (recipients.length > 0) {
      await dispatchBulkRelationshipNotifications({
        sourceType: 'course_group',
        sourceId: params.group.id,
        senderId: params.sender.uid,
        senderName,
        recipients: recipients.map((studentUid) => ({
          recipientId: studentUid,
          type: 'class_reminder',
          title: isAr ? `تم رفع رابط حصة المجموعة: ${shortTitle}` : `Group Session Link Ready: ${shortTitle}`,
          body: isAr
            ? `رفع ${senderName} رابط حصة مجموعة «${shortTitle}» ويمكنك الآن الضغط على «انضمام للجلسة».`
            : `${senderName} uploaded the live session link for "${shortTitle}". You can now click "Join Session".`,
          targetSection: 'classroom',
          relatedId: params.group.id,
        })),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, vaultPath);
  }
}

export async function unlockAndDecryptCourseGroupLink(
  group: CourseGroup
): Promise<string | null> {
  const vaultPath = `course_groups/${group.id}/vault/meeting`;
  try {
    const snap = await getDoc(doc(db, 'course_groups', group.id, 'vault', 'meeting'));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      encrypted_meeting_url: string;
      iv: string;
      provider_id: string;
      vault_key?: string;
    };
    return decryptMeetingUrl(
      data.encrypted_meeting_url,
      data.iv,
      `grp::${group.id}`,
      data.provider_id,
      data.vault_key
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, vaultPath);
  }
}

export function parseStudentEvaluationDoc(d: {
  id: string;
  data: () => Record<string, unknown>;
}): StudentEvaluationRecord {
  const data = d.data();
  const attendanceRaw = String(data.attendance_status || 'present');
  const attendance_status: EvaluationAttendanceStatus =
    attendanceRaw === 'absent' || attendanceRaw === 'late' ? attendanceRaw : 'present';
  const perfRaw = String(data.performance_rating || 'good');
  const performance_rating: EvaluationPerformanceRating =
    perfRaw === 'excellent' || perfRaw === 'needs_followup' ? perfRaw : 'good';

  return {
    id: d.id,
    academy_id: String(data.academy_id || ''),
    provider_id: String(data.provider_id || ''),
    group_id: String(data.group_id || ''),
    group_title: String(data.group_title || ''),
    teacher_uid: String(data.teacher_uid || ''),
    teacher_name: String(data.teacher_name || ''),
    student_id: String(data.student_id || ''),
    student_name: String(data.student_name || ''),
    session_date: String(data.session_date || ''),
    attendance_status,
    performance_rating,
    numeric_score:
      typeof data.numeric_score === 'number' && !Number.isNaN(data.numeric_score)
        ? Number(data.numeric_score)
        : undefined,
    notes: data.notes ? String(data.notes) : undefined,
    homework_completed:
      data.homework_completed !== undefined ? Boolean(data.homework_completed) : undefined,
    is_substitute: data.is_substitute !== undefined ? Boolean(data.is_substitute) : undefined,
    original_teacher_uid: data.original_teacher_uid
      ? String(data.original_teacher_uid)
      : undefined,
    joined_at: data.joined_at ? toDate(data.joined_at) : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export async function saveStudentEvaluation(params: {
  group: CourseGroup;
  teacherProfile: UserProfile;
  studentId: string;
  studentName: string;
  sessionDate: string;
  attendanceStatus: EvaluationAttendanceStatus;
  performanceRating: EvaluationPerformanceRating;
  numericScore?: number | null;
  notes?: string;
  homeworkCompleted?: boolean;
  joinedAt?: Date | null;
  existingEvaluation?: StudentEvaluationRecord | null;
}): Promise<string> {
  await ensureFreshVerifiedToken();

  const normalized = validateAndNormalizeStudentEvaluation({
    sessionDate: params.sessionDate,
    attendanceStatus: params.attendanceStatus,
    performanceRating: params.performanceRating,
    numericScore: params.numericScore,
    notes: params.notes,
  });

  if (!normalized.valid) {
    throw new Error(
      normalized.errorEn || normalized.errorAr || 'Invalid student evaluation fields.'
    );
  }

  if (!params.group.member_ids.includes(params.studentId)) {
    throw new Error('هذا الطالب غير مسجل في المجموعة المحددة. / Student is not enrolled in this group.');
  }

  const isSubOnly =
    params.group.provider_id !== params.teacherProfile.uid &&
    params.group.assigned_teacher_uid !== params.teacherProfile.uid &&
    params.group.substitute_teacher_uid === params.teacherProfile.uid;

  if (isSubOnly && !canSubstituteActOnGroupDate(params.group, params.teacherProfile.uid, normalized.sessionDate)) {
    throw new Error(
      `يمكن للمعلم البديل تقييم حصة تاريخ ${params.group.substitute_session_date || ''} فقط. / Substitute teacher can only evaluate session date ${params.group.substitute_session_date || ''}.`
    );
  }

  const evaluationId = params.existingEvaluation?.id || generateDocId('eval');
  const path = `student_evaluations/${evaluationId}`;
  const cleanGroupTitle = clampStr(ensureMinName(params.group.title, 'Group'), 640);
  const cleanTeacherName = clampStr(ensureMinName(params.teacherProfile.full_name, 'Teacher'), 480);
  const cleanStudentName = clampStr(ensureMinName(params.studentName, 'Student'), 480);

  try {
    if (params.existingEvaluation) {
      const updatePatch: Record<string, unknown> = {
        group_title: cleanGroupTitle,
        teacher_name: cleanTeacherName,
        student_name: cleanStudentName,
        session_date: normalized.sessionDate,
        attendance_status: normalized.attendanceStatus,
        performance_rating: normalized.performanceRating,
        updated_at: serverTimestamp(),
      };
      if (normalized.numericScore !== undefined) {
        updatePatch.numeric_score = normalized.numericScore;
      } else if (params.existingEvaluation.numeric_score !== undefined) {
        updatePatch.numeric_score = deleteField();
      }
      if (normalized.notes) {
        updatePatch.notes = normalized.notes;
      } else if (params.existingEvaluation.notes !== undefined) {
        updatePatch.notes = deleteField();
      }
      if (params.homeworkCompleted !== undefined) {
        updatePatch.homework_completed = Boolean(params.homeworkCompleted);
      }
      if (params.joinedAt && !Number.isNaN(params.joinedAt.getTime())) {
        updatePatch.joined_at = Timestamp.fromDate(params.joinedAt);
      }
      await updateDoc(doc(db, 'student_evaluations', evaluationId), updatePatch);
    } else {
      const createPayload: Record<string, unknown> = {
        academy_id: params.group.provider_id,
        provider_id: params.group.provider_id,
        group_id: params.group.id,
        group_title: cleanGroupTitle,
        teacher_uid: params.teacherProfile.uid,
        teacher_name: cleanTeacherName,
        student_id: params.studentId,
        student_name: cleanStudentName,
        session_date: normalized.sessionDate,
        attendance_status: normalized.attendanceStatus,
        performance_rating: normalized.performanceRating,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (normalized.numericScore !== undefined) {
        createPayload.numeric_score = normalized.numericScore;
      }
      if (normalized.notes) {
        createPayload.notes = normalized.notes;
      }
      if (params.homeworkCompleted !== undefined) {
        createPayload.homework_completed = Boolean(params.homeworkCompleted);
      }
      if (isSubOnly) {
        createPayload.is_substitute = true;
        if (params.group.assigned_teacher_uid) {
          createPayload.original_teacher_uid = params.group.assigned_teacher_uid;
        }
      }
      if (params.joinedAt && !Number.isNaN(params.joinedAt.getTime())) {
        createPayload.joined_at = Timestamp.fromDate(params.joinedAt);
      }
      await setDoc(doc(db, 'student_evaluations', evaluationId), createPayload);
    }

    try {
      const parsedEvalDate = new Date(`${normalized.sessionDate}T12:00:00Z`);
      const monthDate = Number.isNaN(parsedEvalDate.getTime()) ? new Date() : parsedEvalDate;
      if (normalized.attendanceStatus === 'present') {
        await awardGroupStudentPoints({
          group: params.group,
          studentId: params.studentId,
          studentName: cleanStudentName,
          action: 'attendance',
          referenceKey: normalized.sessionDate,
          sessionDate: normalized.sessionDate,
          monthDate,
          awardedByUid: params.teacherProfile.uid,
          overwriteIfStaff: true,
        });
      } else {
        await removeGroupStudentPointEvent({
          groupId: params.group.id,
          action: 'attendance',
          referenceKey: normalized.sessionDate,
          studentId: params.studentId,
        });
      }

      if (normalized.performanceRating === 'excellent') {
        await awardGroupStudentPoints({
          group: params.group,
          studentId: params.studentId,
          studentName: cleanStudentName,
          action: 'excellent_eval',
          referenceKey: normalized.sessionDate,
          sessionDate: normalized.sessionDate,
          monthDate,
          awardedByUid: params.teacherProfile.uid,
          overwriteIfStaff: true,
        });
      } else {
        await removeGroupStudentPointEvent({
          groupId: params.group.id,
          action: 'excellent_eval',
          referenceKey: normalized.sessionDate,
          studentId: params.studentId,
        });
      }

      if (params.homeworkCompleted === true) {
        await awardGroupStudentPoints({
          group: params.group,
          studentId: params.studentId,
          studentName: cleanStudentName,
          action: 'homework',
          referenceKey: `eval_${normalized.sessionDate}`,
          sessionDate: normalized.sessionDate,
          monthDate,
          awardedByUid: params.teacherProfile.uid,
          overwriteIfStaff: true,
        });
      } else if (params.homeworkCompleted === false) {
        await removeGroupStudentPointEvent({
          groupId: params.group.id,
          action: 'homework',
          referenceKey: `eval_${normalized.sessionDate}`,
          studentId: params.studentId,
        });
      }
    } catch (ptErr) {
      console.warn('Evaluation points sync skipped:', ptErr);
    }

    return evaluationId;
  } catch (error) {
    handleFirestoreError(
      error,
      params.existingEvaluation ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export function subscribeTeacherStudentEvaluations(
  teacherUid: string,
  onData: (records: StudentEvaluationRecord[]) => void
): () => void {
  if (!teacherUid) {
    onData([]);
    return () => {};
  }
  const ownMap = new Map<string, StudentEvaluationRecord>();
  const origMap = new Map<string, StudentEvaluationRecord>();
  const emit = () => {
    const merged = new Map<string, StudentEvaluationRecord>();
    origMap.forEach((v, k) => merged.set(k, v));
    ownMap.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values()).sort(
      (a, b) =>
        b.session_date.localeCompare(a.session_date) ||
        b.updated_at.getTime() - a.updated_at.getTime()
    );
    onData(list);
  };

  const unsubOwn = onSnapshot(
    query(collection(db, 'student_evaluations'), where('teacher_uid', '==', teacherUid)),
    (snap) => {
      ownMap.clear();
      snap.docs.forEach((d) => ownMap.set(d.id, parseStudentEvaluationDoc(d)));
      emit();
    },
    (err) => {
      console.warn('Teacher student evaluations listener skipped:', err);
    }
  );

  const unsubOriginal = onSnapshot(
    query(collection(db, 'student_evaluations'), where('original_teacher_uid', '==', teacherUid)),
    (snap) => {
      origMap.clear();
      snap.docs.forEach((d) => origMap.set(d.id, parseStudentEvaluationDoc(d)));
      emit();
    },
    (err) => {
      console.warn('Original-teacher evaluations listener skipped:', err);
    }
  );

  return () => {
    unsubOwn();
    unsubOriginal();
  };
}

export function subscribeAcademyStudentEvaluations(
  academyUid: string,
  onData: (records: StudentEvaluationRecord[]) => void
): () => void {
  if (!academyUid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'student_evaluations'),
    where('academy_id', '==', academyUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseStudentEvaluationDoc(d))
        .sort((a, b) => b.session_date.localeCompare(a.session_date));
      onData(list);
    },
    (err) => {
      console.warn('Academy student evaluations listener skipped:', err);
    }
  );
}

export function subscribeStudentEvaluations(
  studentUid: string,
  onData: (records: StudentEvaluationRecord[]) => void
): () => void {
  if (!studentUid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'student_evaluations'),
    where('student_id', '==', studentUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseStudentEvaluationDoc(d))
        .sort(
          (a, b) =>
            b.session_date.localeCompare(a.session_date) ||
            b.updated_at.getTime() - a.updated_at.getTime()
        );
      onData(list);
    },
    (err) => {
      console.warn('Student evaluations listener skipped:', err);
    }
  );
}

export async function fetchTeacherStudentEvaluations(
  teacherUid: string
): Promise<StudentEvaluationRecord[]> {
  if (!teacherUid) return [];
  const [ownSnap, origSnap] = await Promise.all([
    getDocs(query(collection(db, 'student_evaluations'), where('teacher_uid', '==', teacherUid))),
    getDocs(query(collection(db, 'student_evaluations'), where('original_teacher_uid', '==', teacherUid))),
  ]);
  const merged = new Map<string, StudentEvaluationRecord>();
  origSnap.docs.forEach((d) => merged.set(d.id, parseStudentEvaluationDoc(d)));
  ownSnap.docs.forEach((d) => merged.set(d.id, parseStudentEvaluationDoc(d)));
  return Array.from(merged.values()).sort(
    (a, b) =>
      b.session_date.localeCompare(a.session_date) ||
      b.updated_at.getTime() - a.updated_at.getTime()
  );
}

export async function fetchAcademyStudentEvaluations(
  academyUid: string
): Promise<StudentEvaluationRecord[]> {
  if (!academyUid) return [];
  const snap = await getDocs(
    query(collection(db, 'student_evaluations'), where('academy_id', '==', academyUid))
  );
  return snap.docs
    .map((d) => parseStudentEvaluationDoc(d))
    .sort((a, b) => b.session_date.localeCompare(a.session_date));
}

export async function fetchStudentEvaluations(
  studentUid: string
): Promise<StudentEvaluationRecord[]> {
  if (!studentUid) return [];
  const snap = await getDocs(
    query(collection(db, 'student_evaluations'), where('student_id', '==', studentUid))
  );
  return snap.docs
    .map((d) => parseStudentEvaluationDoc(d))
    .sort(
      (a, b) =>
        b.session_date.localeCompare(a.session_date) ||
        b.updated_at.getTime() - a.updated_at.getTime()
    );
}

// =====================================================================
// Feature 2, 3, 4, 5, 6 Extensions:
// Substitute Assignment, Trial Assessment, Group Auto-Attendance,
// Completed Session Decrement, and Academy-Only Silent Feedback
// =====================================================================

export async function assignSubstituteToCourseGroup(params: {
  group: CourseGroup;
  academy: UserProfile;
  substituteTeacher: AcademyTeacher | null;
  sessionDate?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.group.provider_id !== params.academy.uid) {
    throw new Error('فقط إدارة الأكاديمية يمكنها تعيين معلم بديل. / Only academy admin can assign a substitute teacher.');
  }

  const path = `course_groups/${params.group.id}`;
  const patch: Record<string, unknown> = {
    updated_at: serverTimestamp(),
  };

  if (params.substituteTeacher) {
    if (!params.substituteTeacher.teacher_uid) {
      throw new Error('يجب ربط حساب المعلم البديل بحساب مستخدم فعلي أولاً. / Substitute teacher must have a linked user account.');
    }
    const cleanDate = clampStr(
      params.sessionDate ||
        (params.group.next_session_at
          ? formatLocalDateKey(params.group.next_session_at)
          : formatLocalDateKey(new Date())),
      20
    );
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new Error('تاريخ حصة المعلم البديل غير صالح. / Invalid substitute session date (YYYY-MM-DD).');
    }
    patch.substitute_teacher_id = params.substituteTeacher.id;
    patch.substitute_teacher_uid = params.substituteTeacher.teacher_uid;
    patch.substitute_teacher_name = clampStr(params.substituteTeacher.teacher_name, 480);
    patch.substitute_session_date = cleanDate;
  } else {
    if (params.group.substitute_teacher_id !== undefined) patch.substitute_teacher_id = deleteField();
    if (params.group.substitute_teacher_uid !== undefined) patch.substitute_teacher_uid = deleteField();
    if (params.group.substitute_teacher_name !== undefined) patch.substitute_teacher_name = deleteField();
    if (params.group.substitute_session_date !== undefined) patch.substitute_session_date = deleteField();
  }

  try {
    await updateDoc(doc(db, 'course_groups', params.group.id), patch);

    if (
      params.substituteTeacher?.teacher_uid &&
      params.substituteTeacher.teacher_uid !== params.academy.uid
    ) {
      const cleanAcademyName = ensureMinName(params.academy.full_name, 'Academy');
      void createNotification({
        recipient_id: params.substituteTeacher.teacher_uid,
        sender_id: params.academy.uid,
        sender_name: cleanAcademyName,
        type: 'general',
        title: `تعيين معلم بديل لحصة واحدة: ${shortListingTitle(params.group.title, 'Group')}`,
        body: `أسندت إليك ${cleanAcademyName} تغطية مجموعة «${shortListingTitle(params.group.title, 'Group')}» كمعلم بديل لتاريخ ${String(patch.substitute_session_date)} فقط.`,
        target_section: 'classroom',
        related_id: params.group.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignSubstituteToEnrollment(params: {
  enrollment: ClassEnrollment;
  academy: UserProfile;
  substituteTeacher: AcademyTeacher | null;
  sessionId?: string;
  sessionDate?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  if (params.enrollment.provider_id !== params.academy.uid) {
    throw new Error('فقط إدارة الأكاديمية يمكنها تعيين معلم بديل. / Only academy admin can assign a substitute teacher.');
  }

  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    updated_at: serverTimestamp(),
  };

  if (params.substituteTeacher) {
    if (!params.substituteTeacher.teacher_uid) {
      throw new Error('يجب ربط حساب المعلم البديل بحساب مستخدم فعلي أولاً. / Substitute teacher must have a linked user account.');
    }
    const cleanDate = clampStr(
      params.sessionDate || formatLocalDateKey(params.enrollment.scheduled_time),
      20
    );
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new Error('تاريخ حصة المعلم البديل غير صالح. / Invalid substitute session date (YYYY-MM-DD).');
    }
    patch.substitute_teacher_id = params.substituteTeacher.id;
    patch.substitute_teacher_uid = params.substituteTeacher.teacher_uid;
    patch.substitute_teacher_name = clampStr(params.substituteTeacher.teacher_name, 480);
    patch.substitute_session_date = cleanDate;
    if (params.sessionId) {
      patch.substitute_session_id = clampStr(params.sessionId, 128);
    } else if (params.enrollment.substitute_session_id !== undefined) {
      patch.substitute_session_id = deleteField();
    }
  } else {
    if (params.enrollment.substitute_teacher_id !== undefined) patch.substitute_teacher_id = deleteField();
    if (params.enrollment.substitute_teacher_uid !== undefined) patch.substitute_teacher_uid = deleteField();
    if (params.enrollment.substitute_teacher_name !== undefined) patch.substitute_teacher_name = deleteField();
    if (params.enrollment.substitute_session_id !== undefined) patch.substitute_session_id = deleteField();
    if (params.enrollment.substitute_session_date !== undefined) patch.substitute_session_date = deleteField();
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);

    if (
      params.substituteTeacher?.teacher_uid &&
      params.substituteTeacher.teacher_uid !== params.academy.uid
    ) {
      const cleanAcademyName = ensureMinName(params.academy.full_name, 'Academy');
      void createNotification({
        recipient_id: params.substituteTeacher.teacher_uid,
        sender_id: params.academy.uid,
        sender_name: cleanAcademyName,
        type: 'general',
        title: `تعيين معلم بديل: ${params.enrollment.student_name}`,
        body: `أسندت إليك ${cleanAcademyName} تغطية حصة واحدة للطالب ${params.enrollment.student_name} بتاريخ ${String(patch.substitute_session_date)}.`,
        target_section: 'classroom',
        related_id: params.enrollment.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveEnrollmentTrialAssessment(params: {
  enrollment: ClassEnrollment;
  actor: UserProfile;
  recommendedLevel: string;
  suggestedPackage: string;
  followupStatus: TrialFollowupStatus;
  notes?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isOwner = params.enrollment.provider_id === params.actor.uid;
  const isAssigned =
    Boolean(params.enrollment.assigned_teacher_uid) &&
    params.enrollment.assigned_teacher_uid === params.actor.uid;
  if (!isOwner && !isAssigned) {
    throw new Error('غير مصرح بتسجيل تقييم الحصة التجريبية. / Unauthorized to save trial assessment.');
  }

  const normalized = normalizeTrialAssessment({
    recommendedLevel: params.recommendedLevel,
    suggestedPackage: params.suggestedPackage,
    followupStatus: params.followupStatus,
    notes: params.notes,
  });
  if (!normalized.valid) {
    throw new Error(normalized.errorEn || normalized.errorAr || 'Invalid trial assessment.');
  }

  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    trial_status:
      params.enrollment.trial_status === 'converted'
        ? ('converted' as TrialStatus)
        : ('completed' as TrialStatus),
    trial_recommended_level: normalized.recommendedLevel,
    trial_suggested_package: normalized.suggestedPackage,
    trial_followup_status: normalized.followupStatus,
    trial_assessed_at: serverTimestamp(),
    trial_assessed_by_uid: params.actor.uid,
    updated_at: serverTimestamp(),
  };

  if (normalized.notes) {
    patch.trial_assessment_notes = normalized.notes;
  } else if (params.enrollment.trial_assessment_notes !== undefined) {
    patch.trial_assessment_notes = deleteField();
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markEnrollmentScheduledSessionCompleted(params: {
  enrollment: ClassEnrollment;
  actorUid: string;
  sessionId: string;
}): Promise<ScheduledSessionItem[]> {
  await ensureFreshVerifiedToken();
  if (!isEnrollmentAuthorizedTeacher(params.enrollment, params.actorUid)) {
    throw new Error('غير مصرح بإنهاء الحصة. / Unauthorized to complete this session.');
  }
  const baseSessions = Array.isArray(params.enrollment.scheduled_sessions)
    ? params.enrollment.scheduled_sessions
    : [];
  const target = baseSessions.find((s) => s.id === params.sessionId);
  if (!target) {
    throw new Error('الحصة المحددة غير موجودة. / Scheduled session not found.');
  }
  if (target.status === 'completed') {
    return baseSessions;
  }

  const isSub = isActingAsSubstituteOnEnrollment(params.enrollment, params.actorUid);
  const updatedSessions = baseSessions.map((s) =>
    s.id === params.sessionId ? { ...s, status: 'completed' as ScheduledSessionStatus } : s
  );
  const nextTime = computeNextScheduledDate(updatedSessions);
  const currentConsumed = Math.max(0, Math.round(Number(params.enrollment.sessions_consumed) || 0));
  const nextConsumed = Math.min(200, currentConsumed + 1);

  const path = `classes_enrollments/${params.enrollment.id}`;
  const patch: Record<string, unknown> = {
    scheduled_sessions: serializeScheduledSessionsForFirestore(
      updatedSessions,
      params.enrollment.duration_minutes || 60
    ),
    sessions_consumed: nextConsumed,
    attendance_status: 'attended',
    last_attended_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (!isSub && nextTime && !Number.isNaN(nextTime.getTime())) {
    patch.scheduled_time = Timestamp.fromDate(nextTime);
  }

  try {
    await updateDoc(doc(db, 'classes_enrollments', params.enrollment.id), patch);
    return updatedSessions;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordCourseGroupAutoAttendance(params: {
  group: CourseGroup;
  student: UserProfile;
  sessionDateKey?: string;
}): Promise<{ recorded: boolean; logId: string }> {
  if (!params.group.member_ids.includes(params.student.uid)) {
    return { recorded: false, logId: '' };
  }
  await ensureFreshVerifiedToken();
  const dateKey = clampStr(
    params.sessionDateKey || formatLocalDateKey(new Date()),
    20
  );
  const logId = buildGroupAttendanceLogId(params.group.id, params.student.uid, dateKey);
  const logRef = doc(db, 'course_groups', params.group.id, 'attendance_logs', logId);
  try {
    const existingSnap = await getDoc(logRef);
    if (existingSnap.exists()) {
      return { recorded: false, logId };
    }
  } catch {
    // Proceed to create
  }

  const path = `course_groups/${params.group.id}/attendance_logs/${logId}`;
  try {
    await setDoc(logRef, {
      group_id: params.group.id,
      provider_id: params.group.provider_id,
      student_id: params.student.uid,
      student_name: clampStr(ensureMinName(params.student.full_name, 'Student'), 480),
      session_date: dateKey,
      source: 'auto_join',
      joined_at: serverTimestamp(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    if (isOnTimeAttendance(new Date(), params.group.next_session_at)) {
      try {
        await awardGroupStudentPoints({
          group: params.group,
          studentId: params.student.uid,
          studentName: clampStr(ensureMinName(params.student.full_name, 'Student'), 480),
          action: 'attendance',
          referenceKey: dateKey,
          sessionDate: dateKey,
        });
      } catch (ptErr) {
        console.warn('Auto attendance point award skipped:', ptErr);
      }
    }
    return { recorded: true, logId };
  } catch (error) {
    console.warn('Course group auto attendance skipped:', path, error);
    return { recorded: false, logId };
  }
}

export function subscribeCourseGroupAttendanceLogs(
  groupId: string,
  onData: (logs: CourseGroupAttendanceLog[]) => void
): () => void {
  if (!groupId) {
    onData([]);
    return () => {};
  }
  const q = collection(db, 'course_groups', groupId, 'attendance_logs');
  return onSnapshot(
    q,
    (snap) => {
      const items: CourseGroupAttendanceLog[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          group_id: String(data.group_id || groupId),
          provider_id: String(data.provider_id || ''),
          student_id: String(data.student_id || ''),
          student_name: String(data.student_name || ''),
          session_date: String(data.session_date || ''),
          source: 'auto_join',
          joined_at: toDate(data.joined_at),
          created_at: toDate(data.created_at),
          updated_at: toDate(data.updated_at),
        };
      });
      items.sort((a, b) => b.joined_at.getTime() - a.joined_at.getTime());
      onData(items);
    },
    (err) => {
      console.warn('Course group attendance logs listener skipped:', err);
    }
  );
}

export function parseSessionQualityFeedbackDoc(d: {
  id: string;
  data: () => Record<string, unknown>;
}): SessionQualityFeedback {
  const data = d.data();
  const sourceRaw = String(data.source_type || 'enrollment');
  const source_type: SessionQualityFeedbackSourceType =
    sourceRaw === 'course_group' ? 'course_group' : 'enrollment';
  return {
    id: d.id,
    academy_id: String(data.academy_id || ''),
    provider_id: String(data.provider_id || ''),
    source_type,
    source_id: String(data.source_id || ''),
    source_title: String(data.source_title || ''),
    session_date: String(data.session_date || ''),
    teacher_id: data.teacher_id ? String(data.teacher_id) : undefined,
    teacher_uid: data.teacher_uid ? String(data.teacher_uid) : undefined,
    teacher_name: data.teacher_name ? String(data.teacher_name) : undefined,
    student_id: String(data.student_id || ''),
    rating: Math.min(5, Math.max(1, Math.round(Number(data.rating) || 5))),
    comment: data.comment ? String(data.comment) : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export async function submitSessionQualityFeedback(params: {
  academyId: string;
  sourceType: SessionQualityFeedbackSourceType;
  sourceId: string;
  sourceTitle: string;
  sessionDate: string;
  studentId: string;
  rating: number;
  comment?: string;
  teacherId?: string;
  teacherUid?: string;
  teacherName?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const cleanRating = Math.min(5, Math.max(1, Math.round(Number(params.rating) || 0)));
  if (cleanRating < 1 || cleanRating > 5) {
    throw new Error('يرجى اختيار تقييم من 1 إلى 5 نجوم. / Please choose a 1–5 star rating.');
  }
  const cleanComment = assertMaxLength(
    (params.comment || '').trim(),
    1000,
    'تعليق الجودة',
    'Quality feedback comment'
  );
  const feedbackId = buildSessionQualityFeedbackId(
    params.sourceType,
    params.sourceId,
    params.studentId,
    params.sessionDate
  );
  const path = `session_quality_feedback/${feedbackId}`;
  const payload: Record<string, unknown> = {
    academy_id: params.academyId,
    provider_id: params.academyId,
    source_type: params.sourceType,
    source_id: params.sourceId,
    source_title: clampStr(ensureMinName(params.sourceTitle, 'Session'), 640),
    session_date: clampStr(params.sessionDate, 20),
    student_id: params.studentId,
    rating: cleanRating,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (params.teacherId) payload.teacher_id = clampStr(params.teacherId, 128);
  if (params.teacherUid) payload.teacher_uid = clampStr(params.teacherUid, 128);
  if (params.teacherName) payload.teacher_name = clampStr(params.teacherName, 480);
  if (cleanComment) payload.comment = cleanComment;

  try {
    await setDoc(doc(db, 'session_quality_feedback', feedbackId), payload);
    return feedbackId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeStudentSessionQualityFeedback(
  studentUid: string,
  onData: (records: SessionQualityFeedback[]) => void
): () => void {
  if (!studentUid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'session_quality_feedback'),
    where('student_id', '==', studentUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseSessionQualityFeedbackDoc(d))
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
      onData(list);
    },
    (err) => {
      console.warn('Student quality feedback listener skipped:', err);
    }
  );
}

export function subscribeAcademySessionQualityFeedback(
  academyUid: string,
  onData: (records: SessionQualityFeedback[]) => void
): () => void {
  if (!academyUid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'session_quality_feedback'),
    where('academy_id', '==', academyUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseSessionQualityFeedbackDoc(d))
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
      onData(list);
    },
    (err) => {
      console.warn('Academy quality feedback listener skipped:', err);
    }
  );
}

// ============================================================================
// COURSE GROUP CHAT (SCOPED REAL-TIME MESSAGING & ANNOUNCEMENTS)
// ============================================================================

export function subscribeCourseGroupMessages(
  groupId: string,
  onData: (messages: CourseGroupMessage[]) => void,
  options?: {
    limitCount?: number;
    onError?: (error: unknown) => void;
  }
): () => void {
  if (!groupId) {
    onData([]);
    return () => {};
  }
  const safeLimit = Math.max(10, Math.min(200, options?.limitCount ?? GROUP_CHAT_REALTIME_LIMIT));
  const q = query(
    collection(db, 'course_groups', groupId, 'messages'),
    orderBy('createdAt', 'asc'),
    limitToLast(safeLimit)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CourseGroupMessage[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const roleRaw = String(data.senderRole || 'student');
        const senderRole: CourseGroupMessageSenderRole =
          roleRaw === 'academy' || roleRaw === 'teacher' ? roleRaw : 'student';
        return {
          id: String(data.id || d.id),
          groupId: String(data.groupId || groupId),
          senderId: String(data.senderId || ''),
          senderName: String(data.senderName || 'User'),
          senderRole,
          text: String(data.text || ''),
          isPinned: Boolean(data.isPinned),
          isSystemNotice: Boolean(data.isSystemNotice),
          createdAt: data.createdAt ? toDate(data.createdAt) : new Date(),
        };
      });
      onData(sortGroupMessagesChronologically(items));
    },
    (err) => {
      console.warn('Course group chat listener skipped:', err);
      if (options?.onError) {
        options.onError(err);
      }
    }
  );
}

export async function sendCourseGroupMessage(params: {
  group: CourseGroup;
  sender: UserProfile;
  text: string;
  isSystemNotice?: boolean;
  lang?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (!canUserSendGroupChatMessage(params.group, params.sender.uid)) {
    throw new Error(
      isAr
        ? 'المحادثة متاحة للقراءة فقط أو غير متاحة لهذا الحساب.'
        : 'Group chat is currently read-only or unavailable for this account.'
    );
  }

  const senderRole = resolveGroupChatSenderRole(params.group, params.sender.uid);
  if (!senderRole) {
    throw new Error(
      isAr ? 'غير مصرح لك بالإرسال في هذه المجموعة.' : 'You are not authorized to post in this group.'
    );
  }

  const check = validateGroupChatMessageText(params.text);
  if (!check.valid) {
    throw new Error((isAr ? check.errorAr : check.errorEn) || 'Invalid message.');
  }

  const id = generateDocId('gmsg');
  const path = `course_groups/${params.group.id}/messages/${id}`;
  const isSystem = Boolean(params.isSystemNotice) && senderRole !== 'student';
  const senderName = clampStr(ensureMinName(params.sender.full_name, 'Member'), 480);

  try {
    await setDoc(doc(db, 'course_groups', params.group.id, 'messages', id), {
      id,
      groupId: params.group.id,
      senderId: params.sender.uid,
      senderName,
      senderRole,
      text: check.cleanText,
      isPinned: false,
      isSystemNotice: isSystem,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleCourseGroupMessagePin(params: {
  group: CourseGroup;
  message: CourseGroupMessage;
  actor: UserProfile;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (!canUserManageGroupChat(params.group, params.actor.uid)) {
    throw new Error(
      isAr
        ? 'فقط المعلم المسؤول أو الأكاديمية يمكنهما تثبيت الرسائل.'
        : 'Only the assigned teacher or academy admin can pin or unpin messages.'
    );
  }
  const path = `course_groups/${params.group.id}/messages/${params.message.id}`;
  try {
    await updateDoc(doc(db, 'course_groups', params.group.id, 'messages', params.message.id), {
      isPinned: !params.message.isPinned,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCourseGroupMessage(params: {
  group: CourseGroup;
  messageId: string;
  actor: UserProfile;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (!canUserManageGroupChat(params.group, params.actor.uid)) {
    throw new Error(
      isAr
        ? 'فقط المعلم المسؤول أو الأكاديمية يمكنهما حذف الرسائل.'
        : 'Only the assigned teacher or academy admin can delete messages.'
    );
  }
  const path = `course_groups/${params.group.id}/messages/${params.messageId}`;
  try {
    await deleteDoc(doc(db, 'course_groups', params.group.id, 'messages', params.messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleCourseGroupChatMute(params: {
  group: CourseGroup;
  actor: UserProfile;
  isChatMuted: boolean;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (!canUserManageGroupChat(params.group, params.actor.uid)) {
    throw new Error(
      isAr
        ? 'فقط المعلم المسؤول أو الأكاديمية يمكنهما تغيير وضع القراءة فقط.'
        : 'Only the assigned teacher or academy admin can toggle read-only chat mode.'
    );
  }
  const path = `course_groups/${params.group.id}`;
  try {
    await updateDoc(doc(db, 'course_groups', params.group.id), {
      isChatMuted: Boolean(params.isChatMuted),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// STUDENT MOTIVATION POINTS & GROUP LEADERBOARD
// ============================================================================

export async function toggleCourseGroupLeaderboard(params: {
  group: CourseGroup;
  actor: UserProfile;
  showLeaderboard: boolean;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (!canUserToggleLeaderboard(params.group, params.actor.uid, params.actor.role === 'super_admin')) {
    throw new Error(
      isAr
        ? 'فقط المعلم المسؤول أو الأكاديمية يمكنهما إظهار أو إخفاء لوحة الشرف.'
        : 'Only the assigned teacher or academy admin can toggle the group leaderboard.'
    );
  }
  const path = `course_groups/${params.group.id}`;
  try {
    await updateDoc(doc(db, 'course_groups', params.group.id), {
      showLeaderboard: Boolean(params.showLeaderboard),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeGroupMonthlyPointEvents(
  groupId: string,
  monthKey: string,
  onData: (events: GroupPointEvent[]) => void
): () => void {
  if (!groupId || !monthKey) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'course_groups', groupId, 'point_events'),
    where('monthKey', '==', monthKey)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: GroupPointEvent[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const actionRaw = String(data.action || 'attendance');
        const action: GroupPointActionType =
          actionRaw === 'homework' || actionRaw === 'excellent_eval' ? actionRaw : 'attendance';
        return {
          id: String(data.id || d.id),
          groupId: String(data.groupId || groupId),
          providerId: String(data.providerId || ''),
          studentId: String(data.studentId || ''),
          studentName: String(data.studentName || 'Student'),
          action,
          points: Number(data.points) || 0,
          monthKey: String(data.monthKey || monthKey),
          sessionDate: data.sessionDate ? String(data.sessionDate) : undefined,
          awardedByUid: data.awardedByUid ? String(data.awardedByUid) : undefined,
          createdAt: data.createdAt ? toDate(data.createdAt) : new Date(),
        };
      });
      items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      onData(items);
    },
    (err) => {
      console.warn('Group leaderboard point events listener skipped:', err);
      onData([]);
    }
  );
}

export async function fetchGroupMonthlyPointEvents(
  groupId: string,
  monthKey: string
): Promise<GroupPointEvent[]> {
  if (!groupId || !monthKey) return [];
  try {
    const q = query(
      collection(db, 'course_groups', groupId, 'point_events'),
      where('monthKey', '==', monthKey)
    );
    const snap = await getDocs(q);
    const items: GroupPointEvent[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const actionRaw = String(data.action || 'attendance');
      const action: GroupPointActionType =
        actionRaw === 'homework' || actionRaw === 'excellent_eval' ? actionRaw : 'attendance';
      return {
        id: String(data.id || d.id),
        groupId: String(data.groupId || groupId),
        providerId: String(data.providerId || ''),
        studentId: String(data.studentId || ''),
        studentName: String(data.studentName || 'Student'),
        action,
        points: Number(data.points) || 0,
        monthKey: String(data.monthKey || monthKey),
        sessionDate: data.sessionDate ? String(data.sessionDate) : undefined,
        awardedByUid: data.awardedByUid ? String(data.awardedByUid) : undefined,
        createdAt: data.createdAt ? toDate(data.createdAt) : new Date(),
      };
    });
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return items;
  } catch (err) {
    console.warn('Group leaderboard point events fetch skipped:', err);
    return [];
  }
}

export async function awardGroupStudentPoints(params: {
  group: Pick<CourseGroup, 'id' | 'provider_id' | 'member_ids'>;
  studentId: string;
  studentName: string;
  action: GroupPointActionType;
  referenceKey: string;
  sessionDate?: string;
  monthDate?: Date;
  awardedByUid?: string;
  overwriteIfStaff?: boolean;
}): Promise<string> {
  if (!params.group?.id || !params.studentId || !params.group.member_ids.includes(params.studentId)) {
    return '';
  }
  await ensureFreshVerifiedToken();
  const points = getPointsForAction(params.action);
  if (points <= 0) return '';

  const eventId = buildDeterministicPointEventId(
    params.action,
    params.referenceKey,
    params.studentId
  );
  const eventRef = doc(db, 'course_groups', params.group.id, 'point_events', eventId);

  try {
    const existingSnap = await getDoc(eventRef);
    if (existingSnap.exists()) {
      if (!params.overwriteIfStaff) {
        return eventId;
      }
      const existingData = existingSnap.data() as Record<string, unknown>;
      if (Number(existingData.points) === points && String(existingData.action) === params.action) {
        return eventId;
      }
      await deleteDoc(eventRef);
    }
  } catch {
    // Proceed cleanly to create
  }

  const monthKey = formatMonthKey(params.monthDate || new Date());
  const payload: Record<string, unknown> = {
    id: eventId,
    groupId: params.group.id,
    providerId: params.group.provider_id,
    studentId: params.studentId,
    studentName: clampStr(ensureMinName(params.studentName, 'Student'), 480),
    action: params.action,
    points,
    monthKey,
    createdAt: serverTimestamp(),
  };
  if (params.sessionDate) {
    payload.sessionDate = clampStr(params.sessionDate, 20);
  }
  if (params.awardedByUid) {
    payload.awardedByUid = clampStr(params.awardedByUid, 128);
  }

  await setDoc(eventRef, payload);
  return eventId;
}

export async function removeGroupStudentPointEvent(params: {
  groupId: string;
  action: GroupPointActionType;
  referenceKey: string;
  studentId: string;
}): Promise<void> {
  if (!params.groupId || !params.studentId || !params.referenceKey) return;
  const eventId = buildDeterministicPointEventId(
    params.action,
    params.referenceKey,
    params.studentId
  );
  try {
    await deleteDoc(doc(db, 'course_groups', params.groupId, 'point_events', eventId));
  } catch {
    // Ignore when event does not exist or actor is non-staff
  }
}

export async function syncHomeworkPointsForStudent(params: {
  studentId: string;
  studentName: string;
  providerId: string;
  referenceKey: string;
  remove?: boolean;
  awardedByUid?: string;
}): Promise<void> {
  if (!params.studentId || !params.providerId || !params.referenceKey) return;
  await ensureFreshVerifiedToken();
  const q = query(
    collection(db, 'course_groups'),
    where('provider_id', '==', params.providerId),
    where('member_ids', 'array-contains', params.studentId)
  );
  const snap = await getDocs(q);
  if (snap.empty) return;
  const activeGroups = snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        is_deleted: Boolean(data.is_deleted),
        provider_id: String(data.provider_id || params.providerId),
        member_ids: Array.isArray(data.member_ids) ? data.member_ids.map(String) : [],
      };
    })
    .filter((g) => !g.is_deleted);

  await Promise.allSettled(
    activeGroups.map((g) => {
      if (params.remove) {
        return removeGroupStudentPointEvent({
          groupId: g.id,
          action: 'homework',
          referenceKey: params.referenceKey,
          studentId: params.studentId,
        });
      }
      return awardGroupStudentPoints({
        group: {
          id: g.id,
          provider_id: g.provider_id,
          member_ids: g.member_ids,
        },
        studentId: params.studentId,
        studentName: params.studentName,
        action: 'homework',
        referenceKey: params.referenceKey,
        awardedByUid: params.awardedByUid,
        overwriteIfStaff: Boolean(params.awardedByUid),
      });
    })
  );
}

// ============================================================================
// STUDENT ADMINISTRATIVE SUPPORT TICKETS (DIRECT WITH ACADEMY ADMIN)
// ============================================================================

function parseSupportTicketDoc(d: {
  id: string;
  data: () => Record<string, unknown>;
}): SupportTicket {
  const data = d.data();
  const catRaw = String(data.category || 'other');
  const category: SupportTicketCategory =
    catRaw === 'technical_issue' || catRaw === 'schedule_change' || catRaw === 'package_renewal'
      ? catRaw
      : 'other';
  const status: SupportTicketStatus = String(data.status) === 'resolved' ? 'resolved' : 'open';
  return {
    id: String(data.id || d.id),
    studentId: String(data.studentId || ''),
    studentName: String(data.studentName || 'Student'),
    academyId: String(data.academyId || ''),
    academyName: String(data.academyName || 'Academy'),
    groupId: data.groupId ? String(data.groupId) : undefined,
    groupTitle: data.groupTitle ? String(data.groupTitle) : undefined,
    category,
    subject: String(data.subject || ''),
    message: String(data.message || ''),
    status,
    adminReply: data.adminReply ? String(data.adminReply) : undefined,
    repliedByUid: data.repliedByUid ? String(data.repliedByUid) : undefined,
    repliedAt: data.repliedAt ? toDate(data.repliedAt) : undefined,
    resolvedAt: data.resolvedAt ? toDate(data.resolvedAt) : undefined,
    createdAt: data.createdAt ? toDate(data.createdAt) : new Date(),
    updatedAt: data.updatedAt ? toDate(data.updatedAt) : new Date(),
  };
}

export function subscribeStudentSupportTickets(
  studentUid: string,
  onData: (tickets: SupportTicket[]) => void
): () => void {
  if (!studentUid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'support_tickets'),
    where('studentId', '==', studentUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => parseSupportTicketDoc(d));
      onData(sortSupportTickets(items));
    },
    (err) => {
      console.warn('Student support tickets listener skipped:', err);
      onData([]);
    }
  );
}

export function subscribeAcademySupportTickets(
  academyUid: string,
  onData: (tickets: SupportTicket[]) => void
): () => void {
  if (!academyUid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'support_tickets'),
    where('academyId', '==', academyUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => parseSupportTicketDoc(d));
      onData(sortSupportTickets(items));
    },
    (err) => {
      console.warn('Academy support tickets listener skipped:', err);
      onData([]);
    }
  );
}

export async function createSupportTicket(params: {
  student: UserProfile;
  academyId: string;
  academyName: string;
  groupId?: string;
  groupTitle?: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
  lang?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  const validation = validateSupportTicketInput({
    academyId: params.academyId,
    category: params.category,
    subject: params.subject,
    message: params.message,
  });
  if (!validation.ok) {
    const errMap: Record<typeof validation.errorCode, { ar: string; en: string }> = {
      missing_academy: {
        ar: 'يرجى اختيار الأكاديمية المستهدفة.',
        en: 'Please select an academy.',
      },
      invalid_category: {
        ar: 'يرجى اختيار نوع الطلب.',
        en: 'Please select a valid category.',
      },
      empty_subject: {
        ar: 'يرجى كتابة عنوان مختصر للطلب.',
        en: 'Please enter a short subject.',
      },
      empty_message: {
        ar: 'يرجى كتابة تفاصيل الطلب (3 أحرف على الأقل).',
        en: 'Please provide request details (at least 3 characters).',
      },
    };
    const msg = errMap[validation.errorCode];
    throw new Error(isAr ? msg.ar : msg.en);
  }

  const id = generateDocId('tkt');
  const path = `support_tickets/${id}`;
  const studentName = clampStr(ensureMinName(params.student.full_name, 'Student'), 480);
  const academyName = clampStr(ensureMinName(params.academyName, 'Academy'), 480);

  const payload: Record<string, unknown> = {
    id,
    studentId: params.student.uid,
    studentName,
    academyId: clampStr(params.academyId, 128),
    academyName,
    category: validation.category,
    subject: validation.subject,
    message: validation.message,
    status: 'open' as SupportTicketStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.groupId) {
    payload.groupId = clampStr(params.groupId, 128);
  }
  if (params.groupTitle) {
    payload.groupTitle = clampStr(params.groupTitle, 640);
  }

  try {
    await setDoc(doc(db, 'support_tickets', id), payload);
    if (params.academyId !== params.student.uid) {
      void createNotification({
        recipient_id: params.academyId,
        sender_id: params.student.uid,
        sender_name: studentName,
        type: 'general',
        title: `استفسار إداري جديد من ${studentName}`,
        body: `${validation.subject}${params.groupTitle ? ` (${params.groupTitle})` : ''} — ${formatDateTimeWithTimeZone(new Date(), 'ar')}`,
        target_section: 'classroom',
        related_id: id,
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function replySupportTicket(params: {
  ticket: SupportTicket;
  admin: UserProfile;
  replyText: string;
  resolveNow?: boolean;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (params.ticket.academyId !== params.admin.uid && params.admin.role !== 'super_admin') {
    throw new Error(
      isAr
        ? 'فقط إدارة الأكاديمية يمكنها الرد على هذا الطلب.'
        : 'Only the Academy Admin can reply to this inquiry.'
    );
  }
  const validation = validateSupportTicketReply(params.replyText);
  if (!validation.ok) {
    throw new Error(isAr ? 'يرجى كتابة نص الرد أولاً.' : 'Please enter a reply message.');
  }

  const nextStatus: SupportTicketStatus = params.resolveNow ? 'resolved' : params.ticket.status;
  const patch: Record<string, unknown> = {
    adminReply: validation.reply,
    repliedByUid: params.admin.uid,
    repliedAt: serverTimestamp(),
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };
  if (params.resolveNow) {
    patch.resolvedAt = serverTimestamp();
  }

  const path = `support_tickets/${params.ticket.id}`;
  try {
    await updateDoc(doc(db, 'support_tickets', params.ticket.id), patch);
    if (params.ticket.studentId && params.ticket.studentId !== params.admin.uid) {
      void createNotification({
        recipient_id: params.ticket.studentId,
        sender_id: params.admin.uid,
        sender_name: ensureMinName(params.admin.full_name, params.ticket.academyName),
        type: 'general',
        title: `رد إدارة الأكاديمية على طلبك: ${params.ticket.subject}`,
        body: validation.reply,
        target_section: 'classroom',
        related_id: params.ticket.id,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSupportTicketStatus(params: {
  ticket: SupportTicket;
  admin: UserProfile;
  status: SupportTicketStatus;
  lang?: string;
}): Promise<void> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';
  if (params.ticket.academyId !== params.admin.uid && params.admin.role !== 'super_admin') {
    throw new Error(
      isAr
        ? 'فقط إدارة الأكاديمية يمكنها تحديث حالة الطلب.'
        : 'Only the Academy Admin can update this ticket status.'
    );
  }
  const patch: Record<string, unknown> = {
    status: params.status,
    updatedAt: serverTimestamp(),
  };
  if (params.status === 'resolved') {
    patch.resolvedAt = serverTimestamp();
  } else if (params.ticket.resolvedAt !== undefined) {
    patch.resolvedAt = deleteField();
  }
  const path = `support_tickets/${params.ticket.id}`;
  try {
    await updateDoc(doc(db, 'support_tickets', params.ticket.id), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Smart Invite Links & Group Join Codes
// ============================================================================

async function allocateUniqueGroupInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateGroupInviteCode(10);
    try {
      const existing = await getDoc(doc(db, 'group_invites', candidate));
      if (!existing.exists()) {
        return candidate;
      }
    } catch {
      return candidate;
    }
  }
  return generateGroupInviteCode(10);
}

async function resolveListingPricingForInvite(
  listing?: Listing | null,
  listingId?: string
): Promise<Pick<Listing, 'id' | 'title' | 'price' | 'currency' | 'pricing_model'> | null> {
  if (listing) {
    return {
      id: listing.id,
      title: listing.title,
      price: listing.price,
      currency: listing.currency,
      pricing_model: listing.pricing_model,
    };
  }
  if (!listingId) return null;
  try {
    const snap = await getDoc(doc(db, 'listings', listingId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: snap.id,
      title: String(d.title || ''),
      price: Number(d.price ?? 0),
      currency: String(d.currency || 'EGP'),
      pricing_model: (d.pricing_model as PricingModel) || 'monthly',
    };
  } catch {
    return null;
  }
}

async function buildGroupInviteDocFromGroup(params: {
  code: string;
  group: CourseGroup;
  listing?: Listing | null;
  isActive: boolean;
}): Promise<Record<string, unknown>> {
  const resolvedListing = await resolveListingPricingForInvite(
    params.listing,
    params.group.listing_id
  );
  return buildGroupInvitePreviewPayload({
    code: params.code,
    groupId: params.group.id,
    providerId: params.group.provider_id,
    providerName: params.group.provider_name,
    teacherUid: params.group.assigned_teacher_uid,
    teacherName: params.group.assigned_teacher_name,
    title: params.group.title,
    listing: resolvedListing,
    listingId: params.group.listing_id,
    listingTitle: params.group.listing_title,
    workingDays: params.group.working_days,
    workingHours: params.group.working_hours,
    nextSessionAt: params.group.next_session_at ?? null,
    nextSessionUtcIso: params.group.next_session_utc_iso,
    durationMinutes: params.group.duration_minutes,
    isActive: params.isActive,
    usesCount: params.group.inviteUsesCount ?? 0,
  });
}

export async function ensureCourseGroupInviteCode(params: {
  group: CourseGroup;
  listing?: Listing | null;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const actorUid = auth.currentUser?.uid || '';
  if (!canManageGroupInvite(params.group, actorUid)) {
    throw new Error(
      'فقط إدارة الأكاديمية أو المعلم المعين يمكنه إدارة كود الدعوة. / Only the Academy Admin or assigned teacher can manage invite codes.'
    );
  }

  const existingCode = normalizeGroupInviteCode(params.group.inviteCode);
  const code = existingCode || (await allocateUniqueGroupInviteCode());
  const path = `course_groups/${params.group.id}`;

  try {
    if (!existingCode || params.group.isInviteActive === false) {
      await updateDoc(doc(db, 'course_groups', params.group.id), {
        inviteCode: code,
        isInviteActive: true,
        updated_at: serverTimestamp(),
      });
    }

    const inviteRef = doc(db, 'group_invites', code);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      const invitePayload = await buildGroupInviteDocFromGroup({
        code,
        group: params.group,
        listing: params.listing,
        isActive: true,
      });
      await setDoc(inviteRef, {
        ...invitePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (inviteSnap.data()?.isActive === false) {
      await updateDoc(inviteRef, {
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    }

    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleCourseGroupInviteActive(params: {
  group: CourseGroup;
  isActive: boolean;
  listing?: Listing | null;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const actorUid = auth.currentUser?.uid || '';
  if (!canManageGroupInvite(params.group, actorUid)) {
    throw new Error(
      'فقط إدارة الأكاديمية أو المعلم المعين يمكنه تعديل حالة رابط الدعوة. / Only the Academy Admin or assigned teacher can toggle invite links.'
    );
  }

  const existingCode = normalizeGroupInviteCode(params.group.inviteCode);
  if (!existingCode) {
    if (!params.isActive) return '';
    return ensureCourseGroupInviteCode({
      group: params.group,
      listing: params.listing,
    });
  }

  const path = `course_groups/${params.group.id}`;
  try {
    await updateDoc(doc(db, 'course_groups', params.group.id), {
      isInviteActive: params.isActive,
      updated_at: serverTimestamp(),
    });

    const inviteRef = doc(db, 'group_invites', existingCode);
    const inviteSnap = await getDoc(inviteRef);
    if (inviteSnap.exists()) {
      await updateDoc(inviteRef, {
        isActive: params.isActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      const invitePayload = await buildGroupInviteDocFromGroup({
        code: existingCode,
        group: params.group,
        listing: params.listing,
        isActive: params.isActive,
      });
      await setDoc(inviteRef, {
        ...invitePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return existingCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function regenerateCourseGroupInviteCode(params: {
  group: CourseGroup;
  listing?: Listing | null;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const actorUid = auth.currentUser?.uid || '';
  if (!canManageGroupInvite(params.group, actorUid)) {
    throw new Error(
      'فقط إدارة الأكاديمية أو المعلم المعين يمكنه تجديد كود الدعوة. / Only the Academy Admin or assigned teacher can regenerate invite codes.'
    );
  }

  const oldCode = normalizeGroupInviteCode(params.group.inviteCode);
  let newCode = await allocateUniqueGroupInviteCode();
  if (oldCode && newCode === oldCode) {
    newCode = generateGroupInviteCode(10);
  }

  const path = `course_groups/${params.group.id}`;
  try {
    const invitePayload = await buildGroupInviteDocFromGroup({
      code: newCode,
      group: params.group,
      listing: params.listing,
      isActive: true,
    });
    await setDoc(doc(db, 'group_invites', newCode), {
      ...invitePayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'course_groups', params.group.id), {
      inviteCode: newCode,
      isInviteActive: true,
      updated_at: serverTimestamp(),
    });

    if (oldCode && oldCode !== newCode) {
      try {
        await deleteDoc(doc(db, 'group_invites', oldCode));
      } catch {
        // Non-fatal if legacy invite doc was already deleted
      }
    }

    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export type GroupInviteLookupStatus =
  | 'valid'
  | 'disabled'
  | 'not_found'
  | 'invalid_format';

export async function lookupGroupInvitePreview(
  rawCodeOrUrl: string
): Promise<{ status: GroupInviteLookupStatus; invite: GroupInvitePreview | null }> {
  await ensureFreshVerifiedToken();
  const code = normalizeGroupInviteCode(rawCodeOrUrl);
  if (!code) {
    return { status: 'invalid_format', invite: null };
  }

  const path = `group_invites/${code}`;
  try {
    const snap = await getDoc(doc(db, 'group_invites', code));
    if (!snap.exists()) {
      return { status: 'not_found', invite: null };
    }
    const invite = parseGroupInviteDoc(snap.id, snap.data() as Record<string, unknown>);
    return {
      status: invite.isActive ? 'valid' : 'disabled',
      invite,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function incrementGroupInviteUsage(params: {
  code: string;
  groupId: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) return;
  const code = normalizeGroupInviteCode(params.code);
  if (!code || !params.groupId) return;
  try {
    await Promise.allSettled([
      updateDoc(doc(db, 'group_invites', code), {
        usesCount: increment(1),
        updatedAt: serverTimestamp(),
      }),
      updateDoc(doc(db, 'course_groups', params.groupId), {
        inviteUsesCount: increment(1),
        updated_at: serverTimestamp(),
      }),
    ]);
  } catch {
    // Usage tracking is non-blocking
  }
}

export async function bookFreeTrialFromGroupInvite(params: {
  invite: GroupInvitePreview;
  student: UserProfile;
  note?: string;
  lang?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';

  if (!isGroupInviteUsable(params.invite)) {
    throw new Error(
      isAr
        ? 'رابط الدعوة هذا معطّل أو غير صالح.'
        : 'This invite link is disabled or invalid.'
    );
  }
  if (params.student.uid === params.invite.providerId) {
    throw new Error(
      isAr
        ? 'هذا الرابط خاص بمجموعتك أو أكاديميتك الحالية.'
        : 'This invite belongs to your own academy or group.'
    );
  }

  let effectiveListingId = 'group_invite_trial';
  if (params.invite.listingId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.invite.listingId)) {
    try {
      const listingSnap = await getDoc(doc(db, 'listings', params.invite.listingId));
      if (listingSnap.exists()) {
        effectiveListingId = params.invite.listingId;
      }
    } catch {
      effectiveListingId = 'group_invite_trial';
    }
  }

  const nowMs = Date.now();
  const scheduledTime =
    params.invite.nextSessionAt && params.invite.nextSessionAt.getTime() > nowMs
      ? params.invite.nextSessionAt
      : new Date(nowMs + 24 * 60 * 60 * 1000);
  const cleanDuration = Math.max(
    15,
    Math.min(480, Math.round(Number(params.invite.durationMinutes ?? 60) || 60))
  );
  const id = generateDocId('enr');
  const path = `classes_enrollments/${id}`;
  const studentName = clampStr(ensureMinName(params.student.full_name, 'Student'), 480);
  const providerName = clampStr(ensureMinName(params.invite.providerName, 'Academy'), 480);
  const cleanTitle = clampStr(
    ensureMinName(params.invite.listingTitle || params.invite.title, 'Free Trial Session'),
    640
  );
  const cleanNote = params.note ? clampStr(params.note.trim(), 500) : '';

  const payload: Record<string, unknown> = {
    listing_id: effectiveListingId,
    listing_title: cleanTitle,
    student_id: params.student.uid,
    student_name: studentName,
    provider_id: params.invite.providerId,
    provider_name: providerName,
    enrollment_type: 'trial' as EnrollmentType,
    trial_status: 'scheduled' as TrialStatus,
    scheduled_time: Timestamp.fromDate(scheduledTime),
    duration_minutes: cleanDuration,
    payment_status: 'pending_approval',
    attendance_status: 'scheduled',
    has_meeting_link: false,
    package_total_sessions: 1,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'classes_enrollments', id), payload);
    await ensurePaymentAccessFromRelation({
      providerId: params.invite.providerId,
      studentId: params.student.uid,
      sourceType: 'enrollment',
      sourceId: id,
    });

    void incrementGroupInviteUsage({
      code: params.invite.code,
      groupId: params.invite.groupId,
    });

    void tryLogUserActivity(
      params.student.uid,
      'group_invite_trial_booked',
      `Requested free trial via invite ${params.invite.code} for "${params.invite.title}"`,
      {
        enrollment_id: id,
        group_id: params.invite.groupId,
        invite_code: params.invite.code,
      }
    );

    const noteSuffix = cleanNote ? ` — ملاحظة الطالب: ${cleanNote}` : '';
    await createNotification({
      recipient_id: params.invite.providerId,
      sender_id: params.student.uid,
      sender_name: studentName,
      type: 'new_enrollment',
      title: `طلب حصة تجريبية عبر رابط الدعوة (${params.invite.code})`,
      body: `حجز ${studentName} حصة تجريبية مجانية لمجموعة «${params.invite.title}» في ${formatDateTimeWithTimeZone(scheduledTime, 'ar')}.${noteSuffix}`,
      target_section: 'classroom',
      related_id: id,
    });

    if (
      params.invite.teacherUid &&
      params.invite.teacherUid !== params.invite.providerId &&
      params.invite.teacherUid !== params.student.uid
    ) {
      void dispatchBulkRelationshipNotifications({
        sourceType: 'group_invite_teacher',
        sourceId: params.invite.groupId,
        senderId: params.student.uid,
        senderName: studentName,
        recipients: [
          {
            recipientId: params.invite.teacherUid,
            type: 'new_enrollment',
            title: `طلب حصة تجريبية لمجموعتك (${params.invite.title})`,
            body: `أرسل ${studentName} طلب حصة تجريبية مجانية عبر كود الدعوة ${params.invite.code}.${noteSuffix}`,
            targetSection: 'classroom',
            relatedId: id,
          },
        ],
      });
    }

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function requestJoinGroupFromInvite(params: {
  invite: GroupInvitePreview;
  student: UserProfile;
  note?: string;
  lang?: string;
}): Promise<string> {
  await ensureFreshVerifiedToken();
  const isAr = params.lang === 'ar';

  if (!isGroupInviteUsable(params.invite)) {
    throw new Error(
      isAr
        ? 'رابط الدعوة هذا معطّل أو غير صالح.'
        : 'This invite link is disabled or invalid.'
    );
  }
  if (params.student.uid === params.invite.providerId) {
    throw new Error(
      isAr
        ? 'هذا الرابط خاص بمجموعتك أو أكاديميتك الحالية.'
        : 'This invite belongs to your own academy or group.'
    );
  }

  const chatId = `chat_grpjoin_${params.invite.groupId}_${params.student.uid}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  const path = `chats/${chatId}`;
  const studentName = clampStr(ensureMinName(params.student.full_name, 'Student'), 120);
  const providerName = clampStr(ensureMinName(params.invite.providerName, 'Academy'), 120);
  const listingTitle = clampStr(
    ensureMinName(params.invite.title || params.invite.listingTitle, 'Course Group'),
    160
  );

  let chatExists = false;
  try {
    const existingSnap = await getDoc(doc(db, 'chats', chatId));
    if (existingSnap.exists()) {
      chatExists = true;
      const existingData = existingSnap.data();
      if (existingData?.student_hidden) {
        await updateDoc(doc(db, 'chats', chatId), {
          student_hidden: false,
          student_last_read_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
    }
  } catch (getErr) {
    const msg = getErr instanceof Error ? getErr.message.toLowerCase() : '';
    if (!msg.includes('permission') && !msg.includes('insufficient')) {
      handleFirestoreError(getErr, OperationType.GET, path);
    }
  }

  if (!chatExists) {
    let effectiveListingId = 'group_invite_join';
    if (params.invite.listingId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.invite.listingId)) {
      try {
        const listingSnap = await getDoc(doc(db, 'listings', params.invite.listingId));
        if (listingSnap.exists()) {
          effectiveListingId = params.invite.listingId;
        }
      } catch {
        effectiveListingId = 'group_invite_join';
      }
    }

    try {
      await setDoc(doc(db, 'chats', chatId), {
        listing_id: effectiveListingId,
        listing_title: listingTitle,
        student_id: params.student.uid,
        student_name: studentName,
        provider_id: params.invite.providerId,
        provider_name: providerName,
        agreement_status: 'negotiating',
        agreed_price: Math.max(0, Math.min(MAX_LISTING_PRICE_SANITY, Number(params.invite.price ?? 0) || 0)),
        agreed_currency: normalizeCurrencyCode(params.invite.currency) || 'EGP',
        agreed_sessions_count: 4,
        last_message: `طلب انضمام للمجموعة (${params.invite.code})`,
        last_message_sender_id: params.student.uid,
        last_message_at: serverTimestamp(),
        student_last_read_at: serverTimestamp(),
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  await ensurePaymentAccessFromRelation({
    providerId: params.invite.providerId,
    studentId: params.student.uid,
    sourceType: 'chat',
    sourceId: chatId,
  });

  const cleanNote = params.note ? clampStr(params.note.trim(), 800) : '';
  const scheduleLine = `${params.invite.workingDays.join(', ')} · ${params.invite.workingHours}`;
  const requestText = [
    `📩 طلب انضمام إلى مجموعة: ${params.invite.title} (كود الدعوة: ${params.invite.code})`,
    `📩 Join Request for group: ${params.invite.title} (Invite Code: ${params.invite.code})`,
    `🗓️ ${scheduleLine}`,
    ...(cleanNote ? [`💬 ${cleanNote}`] : []),
  ].join('\n');

  await sendChatMessage({
    chatId,
    sender: params.student,
    content: requestText,
    message_type: 'text',
    recipientId: params.invite.providerId,
    listingTitle,
    senderRoleInChat: 'student',
  });

  if (!chatExists) {
    void incrementGroupInviteUsage({
      code: params.invite.code,
      groupId: params.invite.groupId,
    });
  }

  void tryLogUserActivity(
    params.student.uid,
    'group_invite_join_requested',
    `Requested to join "${params.invite.title}" via invite ${params.invite.code}`,
    {
      chat_id: chatId,
      group_id: params.invite.groupId,
      invite_code: params.invite.code,
    }
  );

  if (
    params.invite.teacherUid &&
    params.invite.teacherUid !== params.invite.providerId &&
    params.invite.teacherUid !== params.student.uid
  ) {
    void dispatchBulkRelationshipNotifications({
      sourceType: 'group_invite_teacher',
      sourceId: params.invite.groupId,
      senderId: params.student.uid,
      senderName: studentName,
      recipients: [
        {
          recipientId: params.invite.teacherUid,
          type: 'new_chat',
          title: `طلب انضمام لمجموعة: ${params.invite.title}`,
          body: `أرسل ${studentName} طلب انضمام عبر رابط الدعوة (${params.invite.code}).`,
          targetSection: 'workspace',
          relatedId: chatId,
        },
      ],
    });
  }

  return chatId;
}

export function mapFirestoreUserDoc(docId: string, data: Record<string, unknown>): UserProfile {
  const rawStatus = data.account_status ?? data.status;
  const resolvedStatus: AccountStatus =
    rawStatus === 'suspended' || rawStatus === 'banned' ? rawStatus : 'active';

  return {
    uid: String(data.uid || docId),
    role: (data.role || 'student') as UserRole,
    full_name: String(data.full_name || data.displayName || data.name || ''),
    displayName: data.displayName ? String(data.displayName) : undefined,
    username: data.username ? String(data.username) : undefined,
    usernameNormalized: data.usernameNormalized ? String(data.usernameNormalized) : undefined,
    avatar_url: data.avatar_url ? String(data.avatar_url) : undefined,
    country: String(data.country || ''),
    city: String(data.city || ''),
    timezone: String(data.timezone || ''),
    bio: data.bio ? String(data.bio) : undefined,
    gender: data.gender as UserGender | undefined,
    experiences: data.experiences ? String(data.experiences) : undefined,
    certificates: data.certificates ? String(data.certificates) : undefined,
    certificates_attachments: parseProfileAttachments(data.certificates_attachments),
    academy_licenses: data.academy_licenses ? String(data.academy_licenses) : undefined,
    academy_licenses_attachments: parseProfileAttachments(data.academy_licenses_attachments),
    intro_video: parseSingleProfileAttachment(data.intro_video),
    payment_info: data.payment_info ? String(data.payment_info) : undefined,
    working_days: Array.isArray(data.working_days) ? data.working_days.map(String) : [],
    working_hours: data.working_hours ? String(data.working_hours) : undefined,
    is_verified: Boolean(data.is_verified),
    email_verified:
      data.email_verified !== undefined ? Boolean(data.email_verified) : undefined,
    rating_avg:
      typeof data.rating_avg === 'number' && Number.isFinite(data.rating_avg)
        ? data.rating_avg
        : undefined,
    rating_count:
      typeof data.rating_count === 'number' && Number.isFinite(data.rating_count)
        ? data.rating_count
        : undefined,
    disclaimer_accepted: Boolean(data.disclaimer_accepted),
    terms_accepted: data.terms_accepted !== undefined ? Boolean(data.terms_accepted) : undefined,
    privacy_accepted: data.privacy_accepted !== undefined ? Boolean(data.privacy_accepted) : undefined,
    profile_setup_status: parseProfileSetupStatus(data.profile_setup_status),
    subscription_status: (data.subscription_status || 'none') as UserProfile['subscription_status'],
    subscription_plan: (data.subscription_plan || 'none') as UserProfile['subscription_plan'],
    listing_credits:
      data.listing_credits !== undefined ? Number(data.listing_credits) : undefined,
    free_listings_used:
      data.free_listings_used !== undefined ? Number(data.free_listings_used) : undefined,
    free_listings_override:
      data.free_listings_override !== undefined
        ? Number(data.free_listings_override)
        : undefined,
    active_subscription_id: data.active_subscription_id
      ? String(data.active_subscription_id)
      : undefined,
    academy_branches: Array.isArray(data.academy_branches)
      ? (data.academy_branches as UserProfile['academy_branches'])
      : [],
    academy_staff: Array.isArray(data.academy_staff)
      ? (data.academy_staff as UserProfile['academy_staff'])
      : [],
    account_status: resolvedStatus,
    suspended_until: parseOptionalFirestoreDate(data.suspended_until),
    moderation_reason: data.moderation_reason ? String(data.moderation_reason) : undefined,
    moderated_at: parseOptionalFirestoreDate(data.moderated_at),
    moderated_by: data.moderated_by ? String(data.moderated_by) : undefined,
    is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
    deleted_at: parseOptionalFirestoreDate(data.deleted_at),
    deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
    delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
    pre_delete_account_status:
      data.pre_delete_account_status === 'active' ||
      data.pre_delete_account_status === 'suspended' ||
      data.pre_delete_account_status === 'banned'
        ? data.pre_delete_account_status
        : undefined,
    last_login_at: parseOptionalFirestoreDate(data.last_login_at ?? data.lastLoginAt),
    created_at: parseOptionalFirestoreDate(data.created_at ?? data.createdAt) ?? new Date(0),
    updated_at: parseOptionalFirestoreDate(data.updated_at ?? data.updatedAt) ?? new Date(0),
  };
}

export interface AdminUsersSyncResult {
  serverTotalCount: number;
  createdMissingUids: string[];
  repairedLegacyUids: string[];
  targetUid?: string;
  targetUidStatus?: 'created' | 'repaired' | 'already_exists';
  freshUsers: UserProfile[];
}

export async function adminSyncAndAuditUsers(params?: {
  targetUid?: string;
}): Promise<AdminUsersSyncResult> {
  const adminUid = await resolveAuthenticatedAdminUid(auth.currentUser?.uid || '');
  const cleanTargetUid = String(params?.targetUid || '').trim();
  if (cleanTargetUid && !/^[a-zA-Z0-9_-]{3,128}$/.test(cleanTargetUid)) {
    throw new Error(
      'صيغة معرّف المستخدم (UID) غير صالحة. / Invalid Firebase Auth UID format.'
    );
  }

  let initialUsersSnap;
  try {
    initialUsersSnap = await getDocsFromServer(collection(db, 'users'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  const existingIds = new Set<string>(initialUsersSnap.docs.map((d) => d.id));
  const existedTargetInitially = cleanTargetUid ? existingIds.has(cleanTargetUid) : false;

  const [logsSnap, listingsSnap, subsSnap, enrSnap, chatsSnap] = await Promise.all([
    getDocsFromServer(query(collection(db, 'user_activity_logs'), limit(500))).catch(() => null),
    getDocsFromServer(collection(db, 'listings')).catch(() => null),
    getDocsFromServer(collection(db, 'subscriptions')).catch(() => null),
    getDocsFromServer(collection(db, 'classes_enrollments')).catch(() => null),
    getDocsFromServer(collection(db, 'chats')).catch(() => null),
  ]);

  const candidates: Array<{ uid?: string | null; name?: string | null }> = [];
  logsSnap?.docs.forEach((d) => {
    const data = d.data();
    candidates.push({ uid: String(data.user_id || '') });
  });
  listingsSnap?.docs.forEach((d) => {
    const data = d.data();
    candidates.push({
      uid: String(data.creator_id || ''),
      name: data.creator_name ? String(data.creator_name) : undefined,
    });
  });
  subsSnap?.docs.forEach((d) => {
    const data = d.data();
    candidates.push({
      uid: String(data.user_id || ''),
      name: data.user_name ? String(data.user_name) : undefined,
    });
  });
  enrSnap?.docs.forEach((d) => {
    const data = d.data();
    candidates.push({
      uid: String(data.student_id || ''),
      name: data.student_name ? String(data.student_name) : undefined,
    });
    candidates.push({
      uid: String(data.provider_id || ''),
      name: data.provider_name ? String(data.provider_name) : undefined,
    });
  });
  chatsSnap?.docs.forEach((d) => {
    const data = d.data();
    candidates.push({
      uid: String(data.student_id || ''),
      name: data.student_name ? String(data.student_name) : undefined,
    });
    candidates.push({
      uid: String(data.provider_id || ''),
      name: data.provider_name ? String(data.provider_name) : undefined,
    });
  });

  const orphanCandidates = collectOrphanUserCandidates({
    existingUserIds: existingIds,
    candidates,
    explicitTargetUid: cleanTargetUid || undefined,
  });

  const createdMissingUids: string[] = [];
  const repairedLegacyUids: string[] = [];

  for (const orphan of orphanCandidates) {
    const userPayload = buildInitialUserDocPayload({
      uid: orphan.uid,
      displayName: orphan.inferredName,
      emailVerified: false,
      agreedLegal: false,
      isOwner: false,
      includeLastLoginAt: false,
      nowToken: serverTimestamp(),
    });
    await setDoc(doc(db, 'users', orphan.uid), userPayload, { merge: true });
    createdMissingUids.push(orphan.uid);
  }

  for (const d of initialUsersSnap.docs) {
    const raw = (d.data() || {}) as Record<string, unknown>;
    const repairPatch = buildLegacyUserRepairPatch({
      uid: d.id,
      existingData: raw,
      nowToken: serverTimestamp(),
    });
    if (Object.keys(repairPatch).length > 0) {
      await setDoc(
        doc(db, 'users', d.id),
        {
          ...repairPatch,
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );
      repairedLegacyUids.push(d.id);
    }

    const normUname = normalizeBootUsername(String(raw.username || ''));
    if (normUname) {
      try {
        const unameRef = doc(db, 'usernames', normUname);
        const unameSnap = await getDoc(unameRef);
        if (!unameSnap.exists()) {
          await setDoc(unameRef, {
            uid: d.id,
            username: normUname,
            usernameNormalized: normUname,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });
        } else if (unameSnap.data()?.uid === d.id) {
          const uData = unameSnap.data() || {};
          const needsBackfill = uData.usernameNormalized !== normUname || 'email' in uData;
          if (needsBackfill) {
            await updateDoc(unameRef, {
              usernameNormalized: normUname,
              ...('email' in uData ? { email: deleteField() } : {}),
              updated_at: serverTimestamp(),
            });
          }
        }
      } catch {
        // Non-fatal username index backfill warning during admin sync
      }
    }
  }

  if (createdMissingUids.length > 0 || repairedLegacyUids.length > 0) {
    await writeAdminAuditLog({
      adminUid,
      actionType: 'admin_users_sync_audit',
      targetUserId: cleanTargetUid || createdMissingUids[0] || repairedLegacyUids[0] || adminUid,
      targetCollection: 'users',
      targetDocId: cleanTargetUid || 'batch_sync',
      reason: 'Admin ran manual Users Sync & Orphan Account Scan',
      summary: `Created ${createdMissingUids.length} missing user doc(s), repaired ${repairedLegacyUids.length} legacy doc(s)`,
      sharedPartyPreserved: true,
      afterSnapshot: {
        created_count: createdMissingUids.length,
        repaired_count: repairedLegacyUids.length,
        ...(cleanTargetUid ? { target_uid: cleanTargetUid } : {}),
      },
    }).catch((err) => console.warn('Non-fatal audit log warning during users sync:', err));
  }

  const finalUsersSnap = await getDocsFromServer(collection(db, 'users'));
  const freshUsers = sortUsersForAdmin(
    finalUsersSnap.docs.map((d) => mapFirestoreUserDoc(d.id, d.data() as Record<string, unknown>))
  );

  let targetUidStatus: AdminUsersSyncResult['targetUidStatus'];
  if (cleanTargetUid) {
    if (createdMissingUids.includes(cleanTargetUid)) {
      targetUidStatus = 'created';
    } else if (repairedLegacyUids.includes(cleanTargetUid)) {
      targetUidStatus = 'repaired';
    } else if (existedTargetInitially || freshUsers.some((u) => u.uid === cleanTargetUid)) {
      targetUidStatus = 'already_exists';
    }
  }

  return {
    serverTotalCount: freshUsers.length,
    createdMissingUids,
    repairedLegacyUids,
    ...(cleanTargetUid ? { targetUid: cleanTargetUid, targetUidStatus } : {}),
    freshUsers,
  };
}

// ============================================================================
// Phase 2: Bounded Marketplace Pagination & Server-Side Filter/Sort Queries
// Rating aggregates (rating_avg / rating_count) are read-only on client and
// maintained exclusively server-side via Cloud Functions (Admin SDK).
// ============================================================================

export function parseListingDocData(id: string, data: Record<string, unknown>): Listing {
  return {
    id,
    creator_id: String(data.creator_id || ''),
    creator_name: String(data.creator_name || ''),
    creator_role: (data.creator_role || 'instructor') as Listing['creator_role'],
    creator_verified: Boolean(data.creator_verified),
    creator_avatar_url: data.creator_avatar_url ? String(data.creator_avatar_url) : undefined,
    creator_bio: data.creator_bio ? String(data.creator_bio) : undefined,
    creator_experiences: data.creator_experiences ? String(data.creator_experiences) : undefined,
    creator_certificates: data.creator_certificates ? String(data.creator_certificates) : undefined,
    creator_licenses: data.creator_licenses ? String(data.creator_licenses) : undefined,
    creator_gender: data.creator_gender as UserGender | undefined,
    payment_info: data.payment_info ? String(data.payment_info) : undefined,
    payment_receiving_groups: normalizePaymentReceivingGroups(data.payment_receiving_groups),
    listing_type: (data.listing_type || 'offer') as Listing['listing_type'],
    sector: (data.sector || 'academic') as Listing['sector'],
    title: String(data.title || ''),
    description: String(data.description || ''),
    session_format: (data.session_format || '1_on_1') as Listing['session_format'],
    pricing_model: (data.pricing_model || 'per_session') as Listing['pricing_model'],
    price: Number(data.price ?? 0) || 0,
    currency: String(data.currency || 'EGP'),
    current_participants: Number(data.current_participants ?? 0) || 0,
    max_capacity: Number(data.max_capacity ?? 1) || 1,
    schedule_days: Array.isArray(data.schedule_days) ? data.schedule_days.map(String) : [],
    total_duration: String(data.total_duration || ''),
    teaching_languages: Array.isArray(data.teaching_languages)
      ? data.teaching_languages.map(String)
      : [],
    contact_info: data.contact_info ? String(data.contact_info) : undefined,
    listing_tier:
      data.listing_tier === 'free' ||
      data.listing_tier === 'monthly' ||
      data.listing_tier === 'annual'
        ? (data.listing_tier as ListingTier)
        : undefined,
    duration_days: data.duration_days !== undefined ? Number(data.duration_days) : undefined,
    expires_at: data.expires_at ? toDate(data.expires_at) : undefined,
    status: (data.status || 'active') as Listing['status'],
    is_deleted: data.is_deleted !== undefined ? Boolean(data.is_deleted) : undefined,
    deleted_at: data.deleted_at ? toDate(data.deleted_at) : undefined,
    deleted_by: data.deleted_by ? String(data.deleted_by) : undefined,
    delete_reason: data.delete_reason ? String(data.delete_reason) : undefined,
    pre_delete_status:
      data.pre_delete_status === 'active' ||
      data.pre_delete_status === 'paused' ||
      data.pre_delete_status === 'closed' ||
      data.pre_delete_status === 'moderated'
        ? (data.pre_delete_status as Listing['status'])
        : undefined,
    rating_avg:
      typeof data.rating_avg === 'number' && Number.isFinite(data.rating_avg)
        ? data.rating_avg
        : undefined,
    rating_count:
      typeof data.rating_count === 'number' && Number.isFinite(data.rating_count)
        ? data.rating_count
        : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export function parseReviewDocData(id: string, data: Record<string, unknown>): ReviewRecord {
  return {
    id,
    provider_id: String(data.provider_id || ''),
    student_id: String(data.student_id || ''),
    student_name: String(data.student_name || ''),
    enrollment_id: String(data.enrollment_id || ''),
    listing_id: String(data.listing_id || ''),
    rating_teaching: Number(data.rating_teaching ?? 0),
    rating_punctuality: Number(data.rating_punctuality ?? 0),
    rating_material: Number(data.rating_material ?? 0),
    comment: String(data.comment || ''),
    created_at: toDate(data.created_at),
    updated_at: data.updated_at ? toDate(data.updated_at) : undefined,
  };
}

export function parseMarketplaceRatingDocData(
  id: string,
  data: Record<string, unknown>
): MarketplaceRating {
  return {
    id,
    target_type: (data.target_type === 'listing' ? 'listing' : 'provider') as
      | 'listing'
      | 'provider',
    provider_id: String(data.provider_id || ''),
    listing_id: data.listing_id ? String(data.listing_id) : undefined,
    rater_id: String(data.rater_id || ''),
    rater_name: String(data.rater_name || ''),
    stars: Number(data.stars ?? 0),
    comment: data.comment ? String(data.comment) : undefined,
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

export interface PaginatedQueryResult<T> {
  items: T[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export function buildFirestoreListingsQuery(params: {
  filters?: Partial<MarketplaceFilterState>;
  isAdminView?: boolean;
  phase?: ListingQueryPhase;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): {
  queryRef: Query<DocumentData>;
  phase: ListingQueryPhase;
  pageSize: number;
} {
  const plan = buildMarketplaceListingQueryPlan(params.filters, {
    isAdminView: params.isAdminView,
    phase: params.phase,
    pageSize: params.pageSize,
  });
  const constraints: QueryConstraint[] = [];
  for (const clause of plan.whereClauses) {
    constraints.push(where(clause.field, clause.op, clause.value));
  }
  for (const order of plan.orderByClauses) {
    constraints.push(orderBy(order.field, order.direction));
  }
  if (params.cursor) {
    constraints.push(startAfter(params.cursor));
  }
  constraints.push(limit(plan.limitCount));
  return {
    queryRef: query(collection(db, 'listings'), ...constraints),
    phase: plan.phase,
    pageSize: plan.limitCount,
  };
}

export async function fetchFilteredListingsPage(params: {
  filters?: Partial<MarketplaceFilterState>;
  isAdminView?: boolean;
  phase?: ListingQueryPhase;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<PaginatedQueryResult<Listing>> {
  const { queryRef, pageSize } = buildFirestoreListingsQuery(params);
  const snap = await getDocs(queryRef);
  return {
    items: snap.docs.map((d) => parseListingDocData(d.id, d.data() as Record<string, unknown>)),
    lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length >= pageSize,
  };
}

const providerActiveListingsCache = createTtlMemoryCache<Listing[]>({
  ttlMs: PROVIDER_LISTINGS_CACHE_TTL_MS,
  maxEntries: 150,
});

export function clearProviderActiveListingsCache(): void {
  providerActiveListingsCache.clear();
}

export async function fetchProviderActiveListings(
  providerUid: string,
  pageSize: number = MARKETPLACE_PAGE_SIZE,
  options?: { bypassCache?: boolean }
): Promise<Listing[]> {
  if (!providerUid) return [];
  const safeLimit = Math.max(1, Math.min(50, pageSize));
  const listingsQuery = query(
    collection(db, 'listings'),
    where('creator_id', '==', providerUid),
    where('status', '==', 'active'),
    orderBy('created_at', 'desc'),
    limit(safeLimit)
  );
  try {
    const res = await readQueryCacheFirst({
      key: `${providerUid}:${safeLimit}`,
      memCache: providerActiveListingsCache,
      getFromCache: () => getDocsFromCache(listingsQuery),
      getFromServer: () => getDocs(listingsQuery),
      bypassCache: options?.bypassCache,
      mapSnap: (snap) =>
        snap.docs.map((d) => parseListingDocData(d.id, d.data() as Record<string, unknown>)),
    });
    return res.value;
  } catch (err) {
    console.warn('Provider active listings fetch warning:', err);
    return [];
  }
}

export async function fetchListingsPage(params: {
  isAdmin?: boolean;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<PaginatedQueryResult<Listing>> {
  const pageSize = Math.max(1, Math.min(50, params.pageSize ?? MARKETPLACE_PAGE_SIZE));
  const constraints = [
    ...(!params.isAdmin ? [where('status', '==', 'active')] : []),
    orderBy('created_at', 'desc'),
    ...(params.cursor ? [startAfter(params.cursor)] : []),
    limit(pageSize),
  ];
  const snap = await getDocs(query(collection(db, 'listings'), ...constraints));
  return {
    items: snap.docs.map((d) => parseListingDocData(d.id, d.data() as Record<string, unknown>)),
    lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length >= pageSize,
  };
}

export async function fetchReviewsPage(params: {
  isAdmin?: boolean;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<PaginatedQueryResult<ReviewRecord>> {
  const pageSize = Math.max(1, Math.min(50, params.pageSize ?? MARKETPLACE_PAGE_SIZE));
  const constraints = [
    ...(!params.isAdmin ? [where('rating_teaching', 'in', [1, 2, 3, 4, 5])] : []),
    orderBy('created_at', 'desc'),
    ...(params.cursor ? [startAfter(params.cursor)] : []),
    limit(pageSize),
  ];
  const snap = await getDocs(query(collection(db, 'reviews'), ...constraints));
  return {
    items: snap.docs.map((d) => parseReviewDocData(d.id, d.data() as Record<string, unknown>)),
    lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length >= pageSize,
  };
}

export async function fetchMarketplaceRatingsPage(params: {
  isAdmin?: boolean;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  pageSize?: number;
}): Promise<PaginatedQueryResult<MarketplaceRating>> {
  const pageSize = Math.max(1, Math.min(50, params.pageSize ?? MARKETPLACE_PAGE_SIZE));
  const constraints = [
    ...(!params.isAdmin ? [where('target_type', 'in', ['provider', 'listing'])] : []),
    orderBy('created_at', 'desc'),
    ...(params.cursor ? [startAfter(params.cursor)] : []),
    limit(pageSize),
  ];
  const snap = await getDocs(query(collection(db, 'marketplace_ratings'), ...constraints));
  return {
    items: snap.docs.map((d) =>
      parseMarketplaceRatingDocData(d.id, d.data() as Record<string, unknown>)
    ),
    lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length >= pageSize,
  };
}















